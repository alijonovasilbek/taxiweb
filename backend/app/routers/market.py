"""Chortoq Market API: mijoz (katalog, savat → bron, kuzatish), do'kon kabineti, kuryer (yetkazish).

TZ: TZ-MARKET.md. Umumiy mantiq — app/services/market.py.
"""
import hashlib
import hmac
import json
import os
import time
from datetime import time as dtime
from decimal import Decimal

import asyncpg
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from app.config import settings
from app.database import get_db
from app.deps import current_user
from app.security import rate_limit
from app.services import market as mk
from app.services.balance import active_package, buy_package, money, package_end
from app.services.files import PRIVATE_PREFIX, private_dir, save_private_document, save_public_image
from app.utils import row_to_dict, rows_to_list

router = APIRouter(prefix="/market", tags=["market"])

LOCAL_TIME = "(NOW() AT TIME ZONE 'Asia/Tashkent')::time"
SECTION_RE = "^(market|pharmacy|resort|auto)$"
LOCAL_DOW = "EXTRACT(ISODOW FROM NOW() AT TIME ZONE 'Asia/Tashkent')::int"
OPEN_SQL = f"""(m.is_open AND {LOCAL_DOW} = ANY(m.work_days) AND CASE WHEN m.work_from <= m.work_to
                 THEN {LOCAL_TIME} BETWEEN m.work_from AND m.work_to
                 ELSE {LOCAL_TIME} >= m.work_from OR {LOCAL_TIME} <= m.work_to END
                 AND NOT (m.break_from IS NOT NULL AND m.break_to IS NOT NULL
                          AND {LOCAL_TIME} >= m.break_from AND {LOCAL_TIME} < m.break_to))"""
# Kecha-kunduz ishlaydi: 00:00–23:59, haftada 7 kun, tanaffussiz
# Xizmatlar: hozir bo'sh turgan joylar (boks / usta) soni
FREE_POSTS_SQL = """(SELECT COUNT(*) FROM shop_posts sp WHERE sp.merchant_id=m.id AND sp.is_active
    AND sp.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM shop_visits v WHERE v.post_id=sp.id
        AND ((v.status='in_progress' AND v.starts_at <= NOW())
             OR (v.status IN ('pending','proposed','confirmed') AND v.starts_at <= NOW() AND v.ends_at > NOW()))))"""
ALWAYS_SQL = """(m.work_from = '00:00' AND m.work_to >= '23:59' AND cardinality(m.work_days) = 7
                 AND m.break_from IS NULL)"""
MERCHANT_PUBLIC = f"""m.id, m.name, m.description, m.phone, m.address, m.lat, m.lng, m.logo_url, m.cover_url, m.category_id,
    c.name AS category, c.icon AS category_icon, COALESCE(c.section, 'market') AS section, COALESCE(c.vehicle, false) AS vehicle, m.work_from, m.work_to, m.pickup, m.platform_delivery, m.own_delivery, m.own_delivery_fee,
    m.min_order, m.rating, m.rating_count, m.orders_done, m.work_days, m.break_from, m.break_to, m.license_no,
    m.amenities, m.check_in_time, m.check_out_time, (m.plan IS NOT NULL) AS has_plan,
    COALESCE((SELECT MIN(r.price) FROM resort_rooms r WHERE r.merchant_id=m.id AND r.is_active),
             (SELECT MIN(s.price) FROM shop_services s WHERE s.merchant_id=m.id AND s.is_active
                AND s.deleted_at IS NULL)) AS min_price,
    {ALWAYS_SQL} AS always_open, {OPEN_SQL} AS open_now"""


# ── Sxemalar ─────────────────────────────────────────────────────────────────

class Point(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class CartItem(BaseModel):
    product_id: int
    qty: Decimal = Field(gt=0, le=1000)
    note: str | None = Field(None, max_length=200)


class OrderIn(BaseModel):
    merchant_id: int
    items: list[CartItem] = Field(min_length=1, max_length=50)
    prescription: str | None = Field(None, max_length=200, description="POST /market/prescriptions javobidagi token")
    delivery_type: str = Field("pickup", pattern="^(pickup|platform|own)$")
    address: str | None = Field(None, max_length=255)
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)
    phone: str | None = Field(None, max_length=20)
    comment: str | None = Field(None, max_length=500)


class QuoteIn(BaseModel):
    merchant_id: int
    delivery_type: str = Field("platform", pattern="^(pickup|platform|own)$")
    lat: float | None = None
    lng: float | None = None


class ReasonIn(BaseModel):
    reason: str | None = Field(None, max_length=300)


class RateIn(BaseModel):
    merchant_stars: int | None = Field(None, ge=1, le=5)
    courier_stars: int | None = Field(None, ge=1, le=5)
    comment: str | None = Field(None, max_length=500)


class ShopIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    category_id: int | None = None
    description: str | None = Field(None, max_length=1000)
    phone: str | None = Field(None, max_length=20)
    address: str = Field(min_length=3, max_length=255)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    work_from: dtime = dtime(8, 0)
    work_to: dtime = dtime(21, 0)
    pickup: bool = True
    platform_delivery: bool = True
    own_delivery: bool = False
    own_delivery_fee: Decimal = Field(Decimal(0), ge=0, le=1_000_000)
    min_order: Decimal = Field(Decimal(0), ge=0, le=100_000_000)
    work_days: list[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5, 6, 7], min_length=1, max_length=7)
    break_from: dtime | None = None
    break_to: dtime | None = None
    license_no: str | None = Field(None, max_length=60)
    # Sanatoriya uchun
    amenities: list[str] = Field(default_factory=list, max_length=30)
    check_in_time: dtime = dtime(14, 0)
    check_out_time: dtime = dtime(12, 0)

    @field_validator("amenities")
    @classmethod
    def _amen(cls, v: list[str]) -> list[str]:
        return [a.strip()[:40] for a in v if a and a.strip()]

    @field_validator("name", "address")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @field_validator("work_days")
    @classmethod
    def _days(cls, v: list[int]) -> list[int]:
        if any(d < 1 or d > 7 for d in v):
            raise ValueError("Hafta kunlari 1 (Du) dan 7 (Ya) gacha")
        return sorted(set(v))

    @field_validator("license_no")
    @classmethod
    def _lic(cls, v: str | None) -> str | None:
        return (v or "").strip() or None


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    section: str | None = Field(None, max_length=60)
    description: str | None = Field(None, max_length=1000)
    price: Decimal = Field(ge=0, le=1_000_000_000)
    old_price: Decimal | None = Field(None, ge=0, le=1_000_000_000)
    unit: str = Field("dona", min_length=1, max_length=12)
    in_stock: bool = True
    is_active: bool = True
    sort_order: int = Field(0, ge=-10000, le=10000)
    stock_qty: Decimal | None = Field(None, ge=0, le=1_000_000, description="Qoldiq; bo'sh — cheklanmagan")
    rx_required: bool = False


class BulkIn(BaseModel):
    items: list[ProductIn] = Field(min_length=1, max_length=1000)
    update_existing: bool = True


class ConfirmItem(BaseModel):
    id: int
    qty: Decimal = Field(ge=0, le=1000)
    price: Decimal = Field(ge=0, le=1_000_000_000)
    substitute: str | None = Field(None, max_length=150, description="Mahsulot o'rniga taklif (analog)")


class ConfirmIn(BaseModel):
    items: list[ConfirmItem] | None = None
    note: str | None = Field(None, max_length=300)


class CodeIn(BaseModel):
    code: str = Field(pattern=r"^\d{4}$")


class StaffIn(BaseModel):
    login: str = Field(min_length=3, max_length=40, description="Login, telefon raqam yoki Telegram username")


class OpenIn(BaseModel):
    is_open: bool


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


# ── Yordamchilar ─────────────────────────────────────────────────────────────

def _file_sig(kind: str, fid: int, exp: int) -> str:
    key = (settings.jwt_secret + ":market-files").encode()
    return hmac.new(key, f"{kind}:{fid}:{exp}".encode(), hashlib.sha256).hexdigest()[:32]


def signed_file(kind: str, fid: int, ttl: int = 3600) -> str:
    """Yopiq fayl (retsept, litsenziya) uchun vaqtinchalik havola."""
    exp = int(time.time()) + ttl
    return f"/api/market/files/{kind}/{fid}?exp={exp}&sig={_file_sig(kind, fid, exp)}"


def _rx_token(user_id: int, name: str) -> str:
    key = (settings.jwt_secret + ":market-rx-upload").encode()
    return name + "." + hmac.new(key, f"{user_id}:{name}".encode(), hashlib.sha256).hexdigest()[:24]


def _rx_from_token(user_id: int, token: str | None) -> str | None:
    """Mijoz yuklagan retsept tokeni → 'private:<nom>' (boshqa birovning fayli bo'lsa — None)."""
    if not token or "." not in token:
        return None
    name = token.rpartition(".")[0]
    if os.path.basename(name) != name or not hmac.compare_digest(_rx_token(user_id, name), token):
        return None
    if not os.path.exists(os.path.join(private_dir(), name)):
        return None
    return PRIVATE_PREFIX + name


async def _section_of(conn, category_id: int | None) -> str:
    if not category_id:
        return "market"
    return await conn.fetchval("SELECT section FROM market_categories WHERE id=$1", category_id) or "market"


def _shop_out(row) -> dict:
    d = row_to_dict(row)
    d["license_file"] = bool(d.pop("license_url", None))
    return d


async def _shop_or_404(conn, mid: int) -> asyncpg.Record:
    m = await conn.fetchrow("SELECT * FROM merchants WHERE id=$1", mid)
    if not m:
        raise HTTPException(404, "Do'kon topilmadi")
    return m


async def _staff_shop(conn, mid: int, user: dict, owner_only: bool = False) -> tuple[asyncpg.Record, str]:
    m = await _shop_or_404(conn, mid)
    role = await mk.my_role(conn, mid, user["id"])
    if not role or (owner_only and role != "owner"):
        raise HTTPException(403, "Bu do'konni boshqarish huquqingiz yo'q")
    return m, role


async def _order_full(conn, oid: int, viewer: str) -> dict:
    o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1", oid)
    if not o:
        raise HTTPException(404, "Buyurtma topilmadi")
    d = row_to_dict(o)
    if viewer != "client":
        d.pop("code", None)  # olish kodi faqat mijozda — do'kon/kuryer uni mijozdan so'raydi
    d["status_name"] = mk.STATUS_NAMES[o["status"]]
    d["delivery_name"] = mk.DELIVERY_NAMES[o["delivery_type"]]
    d["items"] = rows_to_list(await conn.fetch("SELECT * FROM market_order_items WHERE order_id=$1 ORDER BY id", oid))
    d["events"] = rows_to_list(await conn.fetch(
        "SELECT status, actor, note, created_at FROM market_order_events WHERE order_id=$1 ORDER BY id", oid))
    d["merchant"] = row_to_dict(await conn.fetchrow(
        f"SELECT {MERCHANT_PUBLIC} FROM merchants m LEFT JOIN market_categories c ON c.id=m.category_id WHERE m.id=$1",
        o["merchant_id"]))
    if viewer != "client":
        d["client"] = row_to_dict(await conn.fetchrow(
            "SELECT id, first_name, last_name, phone FROM users WHERE id=$1", o["client_id"]))
        d["client"]["phone"] = o["phone"] or d["client"]["phone"]
    d["courier"] = None
    if o["courier_id"]:
        c = await conn.fetchrow(
            """SELECT u.id, u.first_name, u.last_name, u.phone, u.provider_rating AS rating,
                      v.model AS vehicle, v.plate_number AS plate, v.color
               FROM users u LEFT JOIN LATERAL (SELECT * FROM vehicles WHERE owner_id=u.id AND status='approved'
                                               ORDER BY updated_at DESC LIMIT 1) v ON true
               WHERE u.id=$1""", o["courier_id"])
        d["courier"] = {**row_to_dict(c), "lat": o["courier_lat"], "lng": o["courier_lng"]} if c else None
    d["rating"] = row_to_dict(await conn.fetchrow("SELECT * FROM market_ratings WHERE order_id=$1", oid))
    d["has_prescription"] = bool(o["prescription_url"])
    d["prescription_url"] = signed_file("rx", oid) if o["prescription_url"] and viewer != "courier" else None
    d["me"] = viewer
    return d


async def _viewer(conn, o: asyncpg.Record, user: dict) -> str | None:
    if o["client_id"] == user["id"]:
        return "client"
    if o["courier_id"] == user["id"]:
        return "courier"
    if await mk.my_role(conn, o["merchant_id"], user["id"]):
        return "merchant"
    return None


async def _after_change(conn, o: asyncpg.Record) -> None:
    await mk.emit_update(conn, o)


# ── Mijoz: katalog ───────────────────────────────────────────────────────────

@router.get("/categories")
async def categories(section: str = Query("market", pattern="^(market|pharmacy|resort|auto|all)$"),
                     conn: asyncpg.Connection = Depends(get_db)):
    """Bo'lim kategoriyalari; section=all — hammasi (do'kon kabinetidagi tanlov uchun)"""
    rows = await conn.fetch(
        """SELECT c.id, c.name, c.icon, c.section, c.vehicle, (SELECT COUNT(*) FROM merchants m WHERE m.category_id=c.id
                                          AND m.status='approved') AS shops
           FROM market_categories c WHERE c.is_active AND ($1='all' OR c.section=$1)
           ORDER BY c.section, c.sort_order, c.name""", section)
    return rows_to_list(rows)


@router.get("/merchants")
async def merchants(category_id: int | None = None, q: str | None = Query(None, max_length=60),
                    lat: float | None = None, lng: float | None = None, limit: int = Query(50, le=100),
                    section: str = Query("market", pattern=SECTION_RE), open_now: bool = False,
                    always_open: bool = False, favorites: bool = False, free_now: bool = False,
                    user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    args: list = [section, user["id"]]
    where = ["m.status='approved'", "COALESCE(c.section, 'market')=$1"]
    if open_now:
        where.append(OPEN_SQL)
    if always_open:
        where.append(ALWAYS_SQL)
    if free_now:
        where.append(f"{OPEN_SQL} AND {FREE_POSTS_SQL} > 0")
    if favorites:
        where.append("EXISTS(SELECT 1 FROM market_favorites f WHERE f.merchant_id=m.id AND f.user_id=$2)")
    if category_id:
        args.append(category_id)
        where.append(f"m.category_id=${len(args)}")
    if q:
        args.append(q.strip())
        n = len(args)
        like = f"'%' || market_norm(${n}) || '%'"
        where.append(f"""(market_norm(m.name) LIKE {like} OR EXISTS(SELECT 1 FROM products p WHERE p.merchant_id=m.id
                          AND p.is_active AND market_norm(p.name) LIKE {like})
                      OR EXISTS(SELECT 1 FROM shop_services s WHERE s.merchant_id=m.id AND s.is_active
                          AND s.deleted_at IS NULL AND market_norm(s.name) LIKE {like}))""")
    extra = f"{FREE_POSTS_SQL} AS free_posts," if section == "auto" else ""
    rows = await conn.fetch(
        f"""SELECT {MERCHANT_PUBLIC}, {extra}
                   (SELECT COUNT(*) FROM products p WHERE p.merchant_id=m.id AND p.is_active) AS products,
                   EXISTS(SELECT 1 FROM market_favorites f WHERE f.merchant_id=m.id AND f.user_id=$2) AS is_fav
            FROM merchants m LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE {' AND '.join(where)}""", *args)
    out = rows_to_list(rows)
    radius = float(await mk.setting_num(conn, "market_radius_km", "30"))
    if lat is not None and lng is not None:
        for m in out:
            m["distance_km"] = round(mk.road_km(lat, lng, m["lat"], m["lng"]), 1)
        if section != "resort":  # sanatoriyalarga uzoqdan ham boriladi — radius bilan kesilmaydi
            out = [m for m in out if m["distance_km"] <= radius]
        out.sort(key=lambda m: (not m["open_now"], m["distance_km"]))
    else:
        out.sort(key=lambda m: (not m["open_now"], -float(m["rating"] or 0), m["name"]))
    return out[:limit]


@router.get("/merchants/{mid}")
async def merchant_page(mid: int, lat: float | None = None, lng: float | None = None,
                        user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await conn.fetchrow(
        f"""SELECT {MERCHANT_PUBLIC},
                   EXISTS(SELECT 1 FROM market_favorites f WHERE f.merchant_id=m.id AND f.user_id=$2) AS is_fav
            FROM merchants m LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE m.id=$1 AND m.status='approved'""", mid, user["id"])
    if not m:
        raise HTTPException(404, "Do'kon topilmadi")
    d = row_to_dict(m)
    if lat is not None and lng is not None:
        d["distance_km"] = round(mk.road_km(lat, lng, m["lat"], m["lng"]), 1)
    products = _products(await conn.fetch(
        """SELECT id, section, name, description, price, old_price, unit, image_url, images, rx_required, stock_qty,
                  (in_stock AND (stock_qty IS NULL OR stock_qty > 0)) AS in_stock FROM products
           WHERE merchant_id=$1 AND is_active
           ORDER BY (in_stock AND (stock_qty IS NULL OR stock_qty > 0)) DESC, section NULLS LAST, sort_order, name""",
        mid))
    d["products"] = products
    d["sections"] = sorted({p["section"] for p in products if p["section"]})
    return d


@router.get("/search")
async def search_products(q: str = Query(min_length=2, max_length=60), lat: float | None = None,
                          lng: float | None = None, section: str = Query("market", pattern=SECTION_RE),
                          user=Depends(current_user),
                          conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        f"""SELECT p.id, p.name, p.price, p.old_price, p.unit, p.image_url, p.rx_required, p.merchant_id,
                   (p.in_stock AND (p.stock_qty IS NULL OR p.stock_qty > 0)) AS in_stock,
                   m.name AS merchant_name, m.lat, m.lng, {OPEN_SQL} AS open_now
            FROM products p JOIN merchants m ON m.id=p.merchant_id LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE p.is_active AND m.status='approved' AND market_norm(p.name) LIKE '%' || market_norm($1) || '%'
                  AND COALESCE(c.section, 'market')=$2
            ORDER BY in_stock DESC, p.price LIMIT 60""", q.strip(), section)
    out = rows_to_list(rows)
    if lat is not None and lng is not None:
        radius = float(await mk.setting_num(conn, "market_radius_km", "30"))
        for p in out:
            p["distance_km"] = round(mk.road_km(lat, lng, p["lat"], p["lng"]), 1)
        out = [p for p in out if p["distance_km"] <= radius]
        out.sort(key=lambda p: (not p["in_stock"], p["distance_km"]))
    # Narx solishtirish: bir xil nomli mahsulot bir nechta joyda bo'lsa — eng arzoni belgilanadi
    groups: dict[str, list[dict]] = {}
    for p in out:
        if p["in_stock"]:
            groups.setdefault(p["name"].strip().lower(), []).append(p)
    for p in out:
        g = groups.get(p["name"].strip().lower(), [])
        p["cheapest"] = bool(p["in_stock"] and len(g) > 1 and float(p["price"]) == min(float(x["price"]) for x in g))
    return out


@router.get("/deals")
async def deals(section: str = Query("market", pattern=SECTION_RE), lat: float | None = None,
                lng: float | None = None, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Chegirmadagi mahsulotlar (eski narxi bor), hozir ochiq do'konlardan."""
    rows = await conn.fetch(
        f"""SELECT p.id, p.name, p.price, p.old_price, p.unit, p.image_url, p.merchant_id, m.name AS merchant_name,
                   m.lat, m.lng
            FROM products p JOIN merchants m ON m.id=p.merchant_id LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE p.is_active AND p.in_stock AND (p.stock_qty IS NULL OR p.stock_qty > 0) AND p.old_price > p.price
                  AND m.status='approved' AND {OPEN_SQL} AND COALESCE(c.section, 'market')=$1
            ORDER BY (p.old_price - p.price) / p.old_price DESC LIMIT 60""", section)
    out = rows_to_list(rows)
    if lat is not None and lng is not None:
        radius = float(await mk.setting_num(conn, "market_radius_km", "30"))
        for p in out:
            p["distance_km"] = round(mk.road_km(lat, lng, p["lat"], p["lng"]), 1)
        out = [p for p in out if p["distance_km"] <= radius]
    return out[:20]


@router.get("/banners")
async def banners(section: str = Query("market", pattern=SECTION_RE), conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT b.id, b.title, b.subtitle, b.image_url, b.merchant_id FROM market_banners b
           LEFT JOIN merchants m ON m.id=b.merchant_id
           WHERE b.is_active AND b.section=$1 AND (b.merchant_id IS NULL OR m.status='approved')
           ORDER BY b.sort_order, b.id DESC LIMIT 10""", section)
    return rows_to_list(rows)


@router.get("/merchants/{mid}/reviews")
async def reviews(mid: int, limit: int = Query(30, le=100), user=Depends(current_user),
                  conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT * FROM (
             SELECT r.merchant_stars AS stars, r.comment, r.created_at, u.first_name
             FROM market_ratings r JOIN market_orders o ON o.id=r.order_id JOIN users u ON u.id=o.client_id
             WHERE o.merchant_id=$1 AND r.merchant_stars IS NOT NULL
             UNION ALL
             SELECT b.rating, b.review, b.updated_at, u.first_name
             FROM resort_bookings b JOIN users u ON u.id=b.client_id WHERE b.merchant_id=$1 AND b.rating IS NOT NULL
             UNION ALL
             SELECT v.rating, v.review, v.updated_at, u.first_name
             FROM shop_visits v JOIN users u ON u.id=v.client_id WHERE v.merchant_id=$1 AND v.rating IS NOT NULL
           ) x ORDER BY created_at DESC LIMIT $2""", mid, limit)
    return rows_to_list(rows)


@router.post("/merchants/{mid}/favorite")
async def favorite(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _shop_or_404(conn, mid)
    await conn.execute("INSERT INTO market_favorites(user_id, merchant_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
                       user["id"], mid)
    return {"is_fav": True}


@router.delete("/merchants/{mid}/favorite")
async def unfavorite(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await conn.execute("DELETE FROM market_favorites WHERE user_id=$1 AND merchant_id=$2", user["id"], mid)
    return {"is_fav": False}


@router.post("/prescriptions", status_code=201, dependencies=[Depends(rate_limit("market-rx", 20, 3600))])
async def upload_prescription(file: UploadFile = File(...), user=Depends(current_user)):
    """Retsept rasmi (yopiq saqlanadi). Javobdagi token bron yuborishda `prescription` maydoniga beriladi."""
    url = await save_private_document(file, f"rx_{user['id']}")
    return {"token": _rx_token(user["id"], url[len(PRIVATE_PREFIX):])}


@router.get("/files/{kind}/{fid}")
async def private_file(kind: str, fid: int, exp: int, sig: str, conn: asyncpg.Connection = Depends(get_db)):
    """Imzoli vaqtinchalik havola: retsept (mijoz va do'kon ko'radi) yoki litsenziya (admin ko'radi)."""
    if kind not in ("rx", "license") or exp < time.time() or not hmac.compare_digest(sig or "",
                                                                                     _file_sig(kind, fid, exp)):
        raise HTTPException(403, "Havola muddati o'tgan")
    url = await conn.fetchval("SELECT prescription_url FROM market_orders WHERE id=$1" if kind == "rx"
                              else "SELECT license_url FROM merchants WHERE id=$1", fid)
    if not url or not url.startswith(PRIVATE_PREFIX):
        raise HTTPException(404, "Fayl topilmadi")
    path = os.path.join(private_dir(), os.path.basename(url[len(PRIVATE_PREFIX):]))
    if not os.path.exists(path):
        raise HTTPException(404, "Fayl topilmadi")
    return FileResponse(path)


@router.post("/quote")
async def quote(body: QuoteIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await conn.fetchrow("SELECT * FROM merchants WHERE id=$1 AND status='approved'", body.merchant_id)
    if not m:
        raise HTTPException(404, "Do'kon topilmadi")
    fee, km = await mk.delivery_fee(conn, m, body.delivery_type, body.lat, body.lng)
    return {"delivery_fee": float(fee), "distance_km": km}


# ── Mijoz: bron ──────────────────────────────────────────────────────────────

@router.post("/orders", status_code=201, dependencies=[Depends(rate_limit("market-order", 20, 600))])
async def create_order(body: OrderIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await conn.fetchrow(
        f"SELECT m.*, {OPEN_SQL} AS open_now FROM merchants m WHERE m.id=$1 AND m.status='approved'", body.merchant_id)
    if not m:
        raise HTTPException(404, "Do'kon topilmadi")
    if not m["open_now"]:
        raise HTTPException(409, "Do'kon hozir yopiq")
    if await mk.my_role(conn, m["id"], user["id"]):
        raise HTTPException(409, "O'z do'koningizga bron qilib bo'lmaydi")
    allowed = {"pickup": m["pickup"], "platform": m["platform_delivery"], "own": m["own_delivery"]}
    if not allowed[body.delivery_type]:
        raise HTTPException(422, "Bu do'konda tanlangan yetkazish usuli yo'q")
    if body.delivery_type != "pickup" and (body.lat is None or body.lng is None or not body.address):
        raise HTTPException(422, "Yetkazish uchun manzilni tanlang")
    active = await conn.fetchval(
        "SELECT COUNT(*) FROM market_orders WHERE client_id=$1 AND status = ANY($2::text[])", user["id"], list(mk.ACTIVE))
    if active >= 5:
        raise HTTPException(429, "Faol bronlaringiz ko'p — avvalgilari yakunlansin")
    ids = [i.product_id for i in body.items]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "Mahsulot takrorlangan")
    prods = {r["id"]: r for r in await conn.fetch(
        "SELECT * FROM products WHERE id = ANY($1::int[]) AND merchant_id=$2 AND is_active", ids, m["id"])}
    missing = [i for i in ids if i not in prods]
    if missing:
        raise HTTPException(409, "Ba'zi mahsulotlar endi mavjud emas — savatni yangilang")
    out_of_stock = [prods[i]["name"] for i in ids if not prods[i]["in_stock"]
                    or (prods[i]["stock_qty"] is not None and Decimal(prods[i]["stock_qty"]) <= 0)]
    if out_of_stock:
        raise HTTPException(409, f"Hozir yo'q: {', '.join(out_of_stock)}")
    short = [f"{prods[i.product_id]['name']} ({Decimal(prods[i.product_id]['stock_qty']).normalize():f} qolgan)"
             for i in body.items if prods[i.product_id]["stock_qty"] is not None
             and i.qty > Decimal(prods[i.product_id]["stock_qty"])]
    if short:
        raise HTTPException(409, f"Yetarli emas: {', '.join(short)}")
    rx = None
    if any(prods[i]["rx_required"] for i in ids):
        rx = _rx_from_token(user["id"], body.prescription)
        if not rx:
            raise HTTPException(422, "Retsept bilan beriladigan dori bor — retsept rasmini yuklang")
    items_total = sum(Decimal(prods[i.product_id]["price"]) * i.qty for i in body.items)
    if items_total < Decimal(m["min_order"] or 0):
        raise HTTPException(422, f"Minimal buyurtma: {money(m['min_order'])}")
    fee, km = await mk.delivery_fee(conn, m, body.delivery_type, body.lat, body.lng)
    radius = await mk.setting_num(conn, "market_radius_km", "30")
    if km is not None and Decimal(str(km)) > radius:
        raise HTTPException(422, f"Manzil juda uzoq ({km} km). Yetkazish {radius} km gacha")
    async with conn.transaction():
        o = await conn.fetchrow(
            """INSERT INTO market_orders(client_id, merchant_id, delivery_type, items_total, delivery_fee, total,
                   address, lat, lng, distance_km, phone, comment, code, prescription_url)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *""",
            user["id"], m["id"], body.delivery_type, items_total, fee, items_total + fee,
            body.address if body.delivery_type != "pickup" else None,
            body.lat if body.delivery_type != "pickup" else None, body.lng if body.delivery_type != "pickup" else None,
            km, body.phone or user.get("phone"), body.comment, mk.new_code(), rx)
        for i in body.items:
            p = prods[i.product_id]
            await conn.execute(
                """INSERT INTO market_order_items(order_id, product_id, name, unit, image_url, price, qty,
                       asked_price, asked_qty, note) VALUES($1,$2,$3,$4,$5,$6,$7,$6,$7,$8)""",
                o["id"], p["id"], p["name"], p["unit"], p["image_url"], p["price"], i.qty, i.note)
        await mk.add_event(conn, o["id"], "pending", "client")
    lines = "\n".join(f"• {prods[i.product_id]['name']} × {i.qty.normalize():f}" for i in body.items[:10])
    text = f"{lines}\n\n{mk.order_short(o)}"
    if o["comment"]:
        text += f"\n💬 {o['comment']}"
    if rx:
        text += "\n📄 Retsept ilova qilingan — kabinetda ko'ring"
    await mk.notify_merchant(conn, o, f"🛒 Yangi bron #{o['id']}", text + "\nTasdiqlang yoki rad eting.",
                             telegram=False)
    await mk.send_merchant_bot_card(conn, o, f"🛒 Yangi bron #{o['id']}\n\n{text}")
    await _after_change(conn, o)
    return await _order_full(conn, o["id"], "client")


@router.get("/orders/my")
async def my_orders(active: bool | None = None, limit: int = Query(30, le=100),
                    user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    cond = ""
    if active is True:
        cond = "AND o.status = ANY($3::text[])"
    elif active is False:
        cond = "AND NOT (o.status = ANY($3::text[]))"
    rows = await conn.fetch(
        f"""SELECT o.id, o.status, o.delivery_type, o.total, o.created_at, o.merchant_id, m.name AS merchant_name,
                   m.logo_url, (SELECT COUNT(*) FROM market_order_items WHERE order_id=o.id) AS items_count,
                   EXISTS(SELECT 1 FROM market_ratings r WHERE r.order_id=o.id) AS rated,
                   COALESCE(c.section, 'market') AS section
            FROM market_orders o JOIN merchants m ON m.id=o.merchant_id
            LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE o.client_id=$1 {cond} ORDER BY o.id DESC LIMIT $2""",
        user["id"], limit, *([list(mk.ACTIVE)] if cond else []))
    return [{**row_to_dict(r), "status_name": mk.STATUS_NAMES[r["status"]]} for r in rows]


@router.get("/orders/{oid}")
async def order_detail(oid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1", oid)
    viewer = await _viewer(conn, o, user) if o else None
    if not viewer:
        raise HTTPException(404, "Buyurtma topilmadi")
    return await _order_full(conn, oid, viewer)


async def _client_order(conn, oid: int, user: dict) -> asyncpg.Record:
    o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1 AND client_id=$2", oid, user["id"])
    if not o:
        raise HTTPException(404, "Buyurtma topilmadi")
    return o


@router.post("/orders/{oid}/accept")
async def accept_changes(oid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Do'kon o'zgartirgan narx/sonlarga mijoz rozi bo'ladi."""
    o = await _client_order(conn, oid, user)
    new = await mk.set_status(conn, oid, "confirmed", "client", allowed=("changed",), note="Mijoz rozi bo'ldi")
    if not new:
        raise HTTPException(409, "Bu bosqichda tasdiqlab bo'lmaydi")
    await mk.notify_merchant(conn, new, f"✅ Mijoz rozi bo'ldi #{oid}", "Mahsulotni tayyorlang.")
    await _on_confirmed(conn, new)
    await _after_change(conn, new)
    return await _order_full(conn, o["id"], "client")


@router.post("/orders/{oid}/cancel")
async def client_cancel(oid: int, body: ReasonIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _client_order(conn, oid, user)
    new = await mk.set_status(conn, oid, "cancelled", "client", allowed=mk.CLIENT_CANCEL, note=body.reason,
                              extra_sql=", cancelled_by='client', cancel_reason=$1",
                              extra_args=(body.reason or "Mijoz bekor qildi",))
    if not new:
        raise HTTPException(409, "Buyurtmani endi bekor qilib bo'lmaydi")
    await mk.notify_merchant(conn, new, f"❌ Mijoz bronni bekor qildi #{oid}", body.reason or "")
    if new["courier_id"]:
        await _notify_courier(new, "❌ Yetkazish bekor qilindi", f"Market #{oid}: mijoz bekor qildi")
    await _after_change(conn, new)
    return await _order_full(conn, oid, "client")


@router.post("/orders/{oid}/rate")
async def rate(oid: int, body: RateIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    o = await _client_order(conn, oid, user)
    if o["status"] != "completed":
        raise HTTPException(409, "Faqat yakunlangan buyurtmani baholash mumkin")
    if not body.merchant_stars and not body.courier_stars:
        raise HTTPException(422, "Baho tanlang")
    courier_stars = body.courier_stars if o["courier_id"] and o["delivery_type"] == "platform" else None
    async with conn.transaction():
        ok = await conn.fetchval(
            """INSERT INTO market_ratings(order_id, merchant_stars, courier_stars, comment) VALUES($1,$2,$3,$4)
               ON CONFLICT (order_id) DO NOTHING RETURNING order_id""",
            oid, body.merchant_stars, courier_stars, body.comment)
        if not ok:
            raise HTTPException(409, "Allaqachon baholangan")
        if body.merchant_stars:
            await conn.execute(
                """UPDATE merchants SET rating=(rating*rating_count+$2)/(rating_count+1), rating_count=rating_count+1
                   WHERE id=$1""", o["merchant_id"], body.merchant_stars)
        if courier_stars:
            await conn.execute(
                """UPDATE users SET provider_rating=(COALESCE(provider_rating,5)*COALESCE(provider_reviews,0)+$2)
                                     /(COALESCE(provider_reviews,0)+1),
                                   provider_reviews=COALESCE(provider_reviews,0)+1 WHERE id=$1""",
                o["courier_id"], courier_stars)
    return {"success": True}


# ── Chat (mijoz ↔ do'kon ↔ kuryer) ───────────────────────────────────────────

@router.get("/orders/{oid}/chat")
async def order_chat(oid: int, after: int = Query(0, ge=0), user=Depends(current_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    from app.routers.chat import _messages
    o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1", oid)
    viewer = await _viewer(conn, o, user) if o else None
    if not viewer:
        raise HTTPException(404, "Buyurtma topilmadi")
    others = tuple(r for r in ("client", "merchant", "courier") if r != viewer)
    items = await _messages(conn, f"market:{oid}", after, others)
    return {"items": items, "me": viewer, "can_write": o["status"] in mk.ACTIVE}


async def _chat_send(conn, oid: int, user: dict, text: str, file: UploadFile | None = None, kind: str = "image",
                     duration: int | None = None) -> dict:
    from app.routers.chat import MEDIA_LABEL, _duration, _emit, _out, _save_media
    o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1", oid)
    viewer = await _viewer(conn, o, user) if o else None
    if not viewer:
        raise HTTPException(404, "Buyurtma topilmadi")
    if o["status"] not in mk.ACTIVE:
        raise HTTPException(409, "Buyurtma yakunlangan — xabar yuborib bo'lmaydi")
    if not text and not file:
        raise HTTPException(422, "Xabar bo'sh")
    media = await _save_media(file, kind, f"chat_m{oid}") if file else None
    row = await conn.fetchrow(
        """INSERT INTO chat_messages(thread, sender_id, sender_role, text, image, media_kind, duration_sec)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *""",
        f"market:{oid}", user["id"], viewer, text, media, kind if media else None,
        _duration(duration) if media else None)
    msg = _out(row)
    targets = [o["client_id"], o["courier_id"], *await mk.staff_ids(conn, o["merchant_id"])]
    targets = [t for t in targets if t != user["id"]]
    title = {"client": "💬 Mijozdan xabar", "merchant": "💬 Do'kondan xabar", "courier": "💬 Kuryerdan xabar"}[viewer]
    await _emit(f"market:{oid}", msg, targets, title=f"{title} (#{oid})",
                push_body=text or MEDIA_LABEL.get(kind, ""))
    return msg


@router.post("/orders/{oid}/chat", status_code=201)
async def order_chat_send(oid: int, body: MessageIn, user=Depends(current_user),
                          conn: asyncpg.Connection = Depends(get_db)):
    from app.routers.chat import _clean
    return await _chat_send(conn, oid, user, _clean(body.text))


@router.post("/orders/{oid}/chat/media", status_code=201)
async def order_chat_media(oid: int, file: UploadFile = File(...), kind: str = Form(..., pattern="^(image|audio|video)$"),
                           duration: int | None = Form(None), text: str | None = Form(None),
                           user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    from app.routers.chat import _clean
    return await _chat_send(conn, oid, user, _clean(text), file, kind, duration)


# ── Do'kon kabineti ──────────────────────────────────────────────────────────

@router.get("/my-shops")
async def my_shops(user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        f"""SELECT m.*, c.name AS category, COALESCE(c.section, 'market') AS section, COALESCE(c.vehicle, false) AS vehicle,
                   {OPEN_SQL} AS open_now,
                   CASE WHEN m.owner_id=$1 THEN 'owner' ELSE 'staff' END AS my_role,
                   (SELECT COUNT(*) FROM market_orders o WHERE o.merchant_id=m.id AND o.status='pending') AS new_orders,
                   (SELECT COUNT(*) FROM market_orders o WHERE o.merchant_id=m.id
                      AND o.status = ANY($2::text[])) AS active_orders,
                   (SELECT COUNT(*) FROM resort_bookings b WHERE b.merchant_id=m.id AND b.status='pending') AS new_bookings,
                   (SELECT COUNT(*) FROM shop_visits v WHERE v.merchant_id=m.id AND v.status='pending') AS new_visits
            FROM merchants m LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE m.owner_id=$1 OR m.id IN (SELECT merchant_id FROM merchant_staff WHERE user_id=$1)
            ORDER BY m.id""", user["id"], list(mk.ACTIVE))
    u = await conn.fetchrow("SELECT id, first_name, last_name, phone, balance FROM users WHERE id=$1", user["id"])
    return {"shops": [_shop_out(r) for r in rows], "user": row_to_dict(u),
            "settings": {"fee_percent": float(await mk.setting_num(conn, "market_fee_percent", "3"))}}


@router.post("/shops", status_code=201, dependencies=[Depends(rate_limit("market-shop", 5, 3600))])
async def apply_shop(body: ShopIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Do'kon ochish arizasi — admin tasdiqlaguncha mijozlarga ko'rinmaydi."""
    n = await conn.fetchval("SELECT COUNT(*) FROM merchants WHERE owner_id=$1", user["id"])
    if n >= 3:
        raise HTTPException(429, "Bitta foydalanuvchi 3 tagacha do'kon ochishi mumkin")
    if not (body.pickup or body.platform_delivery or body.own_delivery):
        raise HTTPException(422, "Kamida bitta topshirish usulini tanlang")
    _check_break(body)
    if await _section_of(conn, body.category_id) == "pharmacy" and not body.license_no:
        raise HTTPException(422, "Dorixona uchun litsenziya raqami majburiy")
    d = body.model_dump()
    m = await conn.fetchrow(
        """INSERT INTO merchants(owner_id, category_id, name, description, phone, address, lat, lng, work_from, work_to,
               pickup, platform_delivery, own_delivery, own_delivery_fee, min_order, work_days, break_from, break_to,
               license_no, amenities, check_in_time, check_out_time)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING *""",
        user["id"], d["category_id"], d["name"], d["description"], d["phone"] or user.get("phone"), d["address"],
        d["lat"], d["lng"], d["work_from"], d["work_to"], d["pickup"], d["platform_delivery"], d["own_delivery"],
        d["own_delivery_fee"], d["min_order"], d["work_days"], d["break_from"], d["break_to"], d["license_no"],
        d["amenities"], d["check_in_time"], d["check_out_time"])
    await conn.execute("INSERT INTO merchant_staff(merchant_id, user_id, role) VALUES($1,$2,'owner') "
                       "ON CONFLICT DO NOTHING", m["id"], user["id"])
    from app.socket_manager import sio
    await sio.emit("market_shop_new", {"id": m["id"], "name": m["name"]}, room="admin")
    return _shop_out(m)


def _check_break(body: ShopIn) -> None:
    if (body.break_from is None) != (body.break_to is None):
        raise HTTPException(422, "Tanaffusning boshlanishi va tugashini kiriting")
    if body.break_from is not None and body.break_from >= body.break_to:
        raise HTTPException(422, "Tanaffus boshlanishi tugashidan oldin bo'lsin")


@router.get("/shops/{mid}")
async def shop_detail(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m, role = await _staff_shop(conn, mid, user)
    d = _shop_out(await conn.fetchrow(
        f"""SELECT m.*, c.name AS category, COALESCE(c.section, 'market') AS section, {OPEN_SQL} AS open_now
            FROM merchants m LEFT JOIN market_categories c ON c.id=m.category_id WHERE m.id=$1""", mid))
    d["my_role"] = role
    return d


@router.put("/shops/{mid}")
async def update_shop(mid: int, body: ShopIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m, _ = await _staff_shop(conn, mid, user, owner_only=True)
    if m["status"] == "blocked":
        raise HTTPException(403, "Do'kon bloklangan — administratorga murojaat qiling")
    if not (body.pickup or body.platform_delivery or body.own_delivery):
        raise HTTPException(422, "Kamida bitta topshirish usulini tanlang")
    _check_break(body)
    old_section, new_section = await _section_of(conn, m["category_id"]), await _section_of(conn, body.category_id)
    if new_section == "pharmacy" and not body.license_no:
        raise HTTPException(422, "Dorixona uchun litsenziya raqami majburiy")
    # Dorixonaga o'tish yoki litsenziyani almashtirish — admin qayta tekshiradi
    review = new_section == "pharmacy" and (old_section != "pharmacy" or body.license_no != m["license_no"])
    d = body.model_dump()
    row = await conn.fetchrow(
        """UPDATE merchants SET category_id=$2, name=$3, description=$4, phone=$5, address=$6, lat=$7, lng=$8,
               work_from=$9, work_to=$10, pickup=$11, platform_delivery=$12, own_delivery=$13, own_delivery_fee=$14,
               min_order=$15, work_days=$16, break_from=$17, break_to=$18, license_no=$19, updated_at=NOW(),
               status = CASE WHEN status='rejected' OR ($20 AND status='approved') THEN 'pending' ELSE status END,
               amenities=$21, check_in_time=$22, check_out_time=$23
           WHERE id=$1 RETURNING *""",
        mid, d["category_id"], d["name"], d["description"], d["phone"], d["address"], d["lat"], d["lng"],
        d["work_from"], d["work_to"], d["pickup"], d["platform_delivery"], d["own_delivery"], d["own_delivery_fee"],
        d["min_order"], d["work_days"], d["break_from"], d["break_to"], d["license_no"], review,
        d["amenities"], d["check_in_time"], d["check_out_time"])
    if review and m["status"] == "approved":
        from app.socket_manager import sio
        await sio.emit("market_shop_new", {"id": mid, "name": row["name"]}, room="admin")
    return _shop_out(row)


@router.post("/shops/{mid}/license")
async def shop_license(mid: int, file: UploadFile = File(...), user=Depends(current_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    """Litsenziya rasmi/PDF — yopiq saqlanadi, faqat admin ko'radi."""
    m, _ = await _staff_shop(conn, mid, user, owner_only=True)
    url = await save_private_document(file, f"license{mid}")
    from app.services.files import delete_private_document
    delete_private_document(m["license_url"])
    await conn.execute("UPDATE merchants SET license_url=$2, updated_at=NOW() WHERE id=$1", mid, url)
    return {"license_file": True}


@router.put("/shops/{mid}/open")
async def set_open(mid: int, body: OpenIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    await conn.execute("UPDATE merchants SET is_open=$2, updated_at=NOW() WHERE id=$1", mid, body.is_open)
    return {"is_open": body.is_open}


@router.post("/shops/{mid}/logo")
async def shop_logo(mid: int, file: UploadFile = File(...), user=Depends(current_user),
                    conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user, owner_only=True)
    url = await save_public_image(file, f"shop{mid}")
    await conn.execute("UPDATE merchants SET logo_url=$2, updated_at=NOW() WHERE id=$1", mid, url)
    return {"logo_url": url}


@router.post("/shops/{mid}/cover")
async def shop_cover(mid: int, file: UploadFile = File(...), user=Depends(current_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user, owner_only=True)
    url = await save_public_image(file, f"shopcover{mid}")
    await conn.execute("UPDATE merchants SET cover_url=$2, updated_at=NOW() WHERE id=$1", mid, url)
    return {"cover_url": url}


@router.delete("/shops/{mid}/cover")
async def shop_cover_delete(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user, owner_only=True)
    await conn.execute("UPDATE merchants SET cover_url=NULL, updated_at=NOW() WHERE id=$1", mid)
    return {"cover_url": None}


# Mahsulotlar

@router.get("/shops/{mid}/products")
async def shop_products(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    rows = await conn.fetch("SELECT * FROM products WHERE merchant_id=$1 ORDER BY section NULLS LAST, sort_order, name",
                            mid)
    return _products(rows)


@router.post("/shops/{mid}/products", status_code=201)
async def add_product(mid: int, body: ProductIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    if await conn.fetchval("SELECT COUNT(*) FROM products WHERE merchant_id=$1", mid) >= 2000:
        raise HTTPException(429, "Mahsulotlar soni chegarasi: 2000")
    d = body.model_dump()
    row = await conn.fetchrow(
        """INSERT INTO products(merchant_id, section, name, description, price, old_price, unit, in_stock, is_active,
               sort_order, stock_qty, rx_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *""",
        mid, (d["section"] or "").strip() or None, d["name"].strip(), d["description"], d["price"], d["old_price"],
        d["unit"].strip(), d["in_stock"], d["is_active"], d["sort_order"], d["stock_qty"], d["rx_required"])
    return _products([row])[0]


@router.post("/shops/{mid}/products/bulk")
async def bulk_products(mid: int, body: BulkIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Excel/CSV'dan ommaviy yuklash: nomi bo'yicha mavjud bo'lsa — yangilanadi, aks holda qo'shiladi."""
    await _staff_shop(conn, mid, user)
    existing = {r["k"]: r["id"] for r in await conn.fetch(
        "SELECT id, lower(trim(name)) AS k FROM products WHERE merchant_id=$1", mid)}
    count = len(existing)
    added = updated = skipped = 0
    async with conn.transaction():
        for it in body.items:
            d = it.model_dump()
            k = d["name"].strip().lower()
            vals = ((d["section"] or "").strip() or None, d["name"].strip(), d["description"], d["price"],
                    d["old_price"], d["unit"].strip(), d["in_stock"], d["stock_qty"], d["rx_required"])
            if k in existing:
                if not body.update_existing:
                    skipped += 1
                    continue
                await conn.execute(
                    """UPDATE products SET section=$2, name=$3, description=COALESCE($4, description), price=$5,
                           old_price=$6, unit=$7, in_stock=$8, stock_qty=$9, rx_required=$10, updated_at=NOW()
                       WHERE id=$1""", existing[k], *vals)
                updated += 1
            else:
                if count >= 2000:
                    skipped += 1
                    continue
                existing[k] = await conn.fetchval(
                    """INSERT INTO products(merchant_id, section, name, description, price, old_price, unit, in_stock,
                           stock_qty, rx_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id""", mid, *vals)
                count += 1
                added += 1
    return {"added": added, "updated": updated, "skipped": skipped}


async def _product(conn, mid: int, pid: int) -> asyncpg.Record:
    p = await conn.fetchrow("SELECT * FROM products WHERE id=$1 AND merchant_id=$2", pid, mid)
    if not p:
        raise HTTPException(404, "Mahsulot topilmadi")
    return p


@router.put("/shops/{mid}/products/{pid}")
async def update_product(mid: int, pid: int, body: ProductIn, user=Depends(current_user),
                         conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    await _product(conn, mid, pid)
    d = body.model_dump()
    row = await conn.fetchrow(
        """UPDATE products SET section=$3, name=$4, description=$5, price=$6, old_price=$7, unit=$8, in_stock=$9,
               is_active=$10, sort_order=$11, stock_qty=$12, rx_required=$13, updated_at=NOW()
           WHERE id=$1 AND merchant_id=$2 RETURNING *""",
        pid, mid, (d["section"] or "").strip() or None, d["name"].strip(), d["description"], d["price"],
        d["old_price"], d["unit"].strip(), d["in_stock"], d["is_active"], d["sort_order"], d["stock_qty"],
        d["rx_required"])
    return _products([row])[0]


@router.patch("/shops/{mid}/products/{pid}/stock")
async def product_stock(mid: int, pid: int, body: OpenIn, user=Depends(current_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    """Tez belgilash: bor / yo'q (is_open maydoni — bor-yo'qligi)."""
    await _staff_shop(conn, mid, user)
    await _product(conn, mid, pid)
    await conn.execute("UPDATE products SET in_stock=$2, updated_at=NOW() WHERE id=$1", pid, body.is_open)
    return {"in_stock": body.is_open}


@router.delete("/shops/{mid}/products/{pid}")
async def delete_product(mid: int, pid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    await _product(conn, mid, pid)
    await conn.execute("DELETE FROM products WHERE id=$1", pid)
    return {"success": True}


@router.post("/shops/{mid}/products/{pid}/image")
async def product_image(mid: int, pid: int, file: UploadFile = File(...), user=Depends(current_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    await _product(conn, mid, pid)
    url = await save_public_image(file, f"prod{mid}")
    await conn.execute("UPDATE products SET image_url=$2, updated_at=NOW() WHERE id=$1", pid, url)
    return {"image_url": url}


def _images(p) -> list[str]:
    v = p["images"]
    return list(json.loads(v) if isinstance(v, str) else (v or []))


def _products(rows) -> list[dict]:
    """asyncpg jsonb'ni matn qilib qaytaradi — ilova va kabinet `images`ni ro'yxat deb kutadi."""
    return [{**p, "images": _images(p)} for p in rows_to_list(rows)]


@router.post("/shops/{mid}/products/{pid}/images")
async def product_add_image(mid: int, pid: int, file: UploadFile = File(...), user=Depends(current_user),
                            conn: asyncpg.Connection = Depends(get_db)):
    """Qo'shimcha rasm (asosiysidan tashqari 5 tagacha)."""
    await _staff_shop(conn, mid, user)
    imgs = _images(await _product(conn, mid, pid))
    if len(imgs) >= 5:
        raise HTTPException(429, "Qo'shimcha rasmlar 5 tagacha")
    imgs.append(await save_public_image(file, f"prod{mid}"))
    await conn.execute("UPDATE products SET images=$2::jsonb, updated_at=NOW() WHERE id=$1", pid, json.dumps(imgs))
    return {"images": imgs}


@router.delete("/shops/{mid}/products/{pid}/images")
async def product_del_image(mid: int, pid: int, url: str = Query(..., max_length=255), user=Depends(current_user),
                            conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    imgs = [u for u in _images(await _product(conn, mid, pid)) if u != url]
    await conn.execute("UPDATE products SET images=$2::jsonb, updated_at=NOW() WHERE id=$1", pid, json.dumps(imgs))
    return {"images": imgs}


# Bronlar

@router.get("/shops/{mid}/orders")
async def shop_orders(mid: int, status: str = Query("active", pattern="^(active|done|all)$"),
                      limit: int = Query(50, le=200), offset: int = Query(0, ge=0),
                      user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    cond = {"active": "AND o.status = ANY($4::text[])", "done": "AND NOT (o.status = ANY($4::text[]))", "all": ""}[status]
    rows = await conn.fetch(
        f"""SELECT o.id, o.status, o.delivery_type, o.items_total, o.delivery_fee, o.total, o.address, o.created_at,
                   o.updated_at, o.courier_id, o.comment, u.first_name AS client_name,
                   COALESCE(o.phone, u.phone) AS client_phone,
                   (SELECT string_agg(name || ' × ' || trim(trailing '.' from trim(trailing '0' from qty::text)), ', '
                                      ORDER BY id) FROM market_order_items WHERE order_id=o.id) AS items_text
            FROM market_orders o JOIN users u ON u.id=o.client_id
            WHERE o.merchant_id=$1 {cond} ORDER BY o.id DESC LIMIT $2 OFFSET $3""",
        mid, limit, offset, *([list(mk.ACTIVE)] if cond else []))
    return [{**row_to_dict(r), "status_name": mk.STATUS_NAMES[r["status"]],
             "delivery_name": mk.DELIVERY_NAMES[r["delivery_type"]]} for r in rows]


async def _shop_order(conn, mid: int, oid: int, user: dict) -> asyncpg.Record:
    await _staff_shop(conn, mid, user)
    o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1 AND merchant_id=$2", oid, mid)
    if not o:
        raise HTTPException(404, "Buyurtma topilmadi")
    return o


@router.get("/shops/{mid}/orders/{oid}")
async def shop_order(mid: int, oid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _shop_order(conn, mid, oid, user)
    return await _order_full(conn, oid, "merchant")


async def _on_confirmed(conn, o: asyncpg.Record) -> None:
    if o["delivery_type"] == "platform" and not o["courier_id"]:
        shop = await conn.fetchrow("SELECT * FROM merchants WHERE id=$1", o["merchant_id"])
        await mk.notify_couriers(conn, o, shop)


async def merchant_confirm(conn, o: asyncpg.Record, body: ConfirmIn, actor_id: int | None = None) -> asyncpg.Record:
    """Do'kon tasdiqlaydi. Narx/son o'zgargan bo'lsa → 'changed' (mijoz roziligi kerak), aks holda 'confirmed'."""
    changed = False
    async with conn.transaction():
        if body.items:
            items = {r["id"]: r for r in await conn.fetch("SELECT * FROM market_order_items WHERE order_id=$1", o["id"])}
            for it in body.items:
                cur = items.get(it.id)
                if not cur:
                    raise HTTPException(422, "Noto'g'ri mahsulot")
                sub = (it.substitute or "").strip() or None
                if Decimal(cur["qty"]) != it.qty or Decimal(cur["price"]) != it.price or sub != cur["substitute"]:
                    if it.qty > Decimal(cur["asked_qty"]):
                        raise HTTPException(422, "Sonini mijoz so'raganidan ko'paytirib bo'lmaydi")
                    changed = True
                    await conn.execute("UPDATE market_order_items SET qty=$2, price=$3, substitute=$4 WHERE id=$1",
                                       it.id, it.qty, it.price, sub)
            totals = await mk.recalc_totals(conn, o["id"])
            if Decimal(totals["items_total"]) <= 0:
                raise HTTPException(422, "Hech narsa qolmadi — buyurtmani rad eting")
        new = await mk.set_status(conn, o["id"], "changed" if changed else "confirmed", "merchant",
                                  allowed=("pending",), note=body.note,
                                  extra_sql=", merchant_note=$1", extra_args=(body.note,))
        if not new:
            raise HTTPException(409, "Bron allaqachon ko'rib chiqilgan yoki bekor qilingan")
    if changed:
        await mk.notify_client(new, "✏️ Do'kon bronni o'zgartirdi",
                               f"Market #{new['id']}: yangi summa {money(new['total'])}. Rozi bo'lsangiz tasdiqlang."
                               + (f"\n{body.note}" if body.note else ""))
    else:
        await mk.notify_client(new, "✅ Do'kon bronni tasdiqladi",
                               f"Market #{new['id']}: mahsulot tayyorlanmoqda." +
                               (" Olib ketish uchun kodingiz ilovada." if new["delivery_type"] == "pickup" else ""))
        await _on_confirmed(conn, new)
    await _after_change(conn, new)
    return new


@router.post("/shops/{mid}/orders/{oid}/confirm")
async def shop_confirm(mid: int, oid: int, body: ConfirmIn, user=Depends(current_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    o = await _shop_order(conn, mid, oid, user)
    await merchant_confirm(conn, o, body, user["id"])
    return await _order_full(conn, oid, "merchant")


async def merchant_reject(conn, o: asyncpg.Record, reason: str | None) -> asyncpg.Record:
    reason = reason or "Do'kon rad etdi"
    new = await mk.set_status(conn, o["id"], "cancelled", "merchant", allowed=mk.MERCHANT_CANCEL, note=reason,
                              extra_sql=", cancelled_by='merchant', cancel_reason=$1", extra_args=(reason,))
    if not new:
        raise HTTPException(409, "Buyurtmani endi bekor qilib bo'lmaydi")
    await mk.notify_client(new, "❌ Do'kon bronni rad etdi", f"Market #{new['id']}: {reason}")
    if new["courier_id"]:
        await _notify_courier(new, "❌ Yetkazish bekor qilindi", f"Market #{new['id']}: do'kon bekor qildi")
    await _after_change(conn, new)
    return new


@router.post("/shops/{mid}/orders/{oid}/reject")
async def shop_reject(mid: int, oid: int, body: ReasonIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    o = await _shop_order(conn, mid, oid, user)
    await merchant_reject(conn, o, body.reason)
    return await _order_full(conn, oid, "merchant")


@router.post("/shops/{mid}/orders/{oid}/ready")
async def shop_ready(mid: int, oid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _shop_order(conn, mid, oid, user)
    new = await mk.set_status(conn, oid, "ready", "merchant", allowed=("confirmed",))
    if not new:
        raise HTTPException(409, "Avval bronni tasdiqlang")
    text = {"pickup": "Do'konga kelib olib ketishingiz mumkin. Kodni sotuvchiga ayting.",
            "platform": "Kuryer olib ketishini kutmoqda.", "own": "Do'kon kuryeri tez orada yo'lga chiqadi."}
    await mk.notify_client(new, "📦 Buyurtmangiz tayyor", f"Market #{oid}: {text[new['delivery_type']]}")
    if new["courier_id"]:
        await _notify_courier(new, "📦 Buyurtma tayyor", f"Market #{oid}: do'kondan olib keting")
    await _after_change(conn, new)
    return await _order_full(conn, oid, "merchant")


@router.post("/shops/{mid}/orders/{oid}/handover")
async def shop_handover(mid: int, oid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Do'konning o'z kuryeri yo'lga chiqdi."""
    o = await _shop_order(conn, mid, oid, user)
    if o["delivery_type"] != "own":
        raise HTTPException(409, "Faqat do'kon o'zi yetkazadigan buyurtmalar uchun")
    new = await mk.set_status(conn, oid, "delivering", "merchant", allowed=("confirmed", "ready"))
    if not new:
        raise HTTPException(409, "Bu bosqichda yo'lga chiqarib bo'lmaydi")
    await mk.notify_client(new, "🚗 Buyurtmangiz yo'lda", f"Market #{oid}: kuryerga kodingizni ayting.")
    await _after_change(conn, new)
    return await _order_full(conn, oid, "merchant")


async def _complete(conn, o: asyncpg.Record, code: str, actor: str, allowed: tuple[str, ...]) -> asyncpg.Record:
    if code != o["code"]:
        raise HTTPException(400, "Kod noto'g'ri — mijozdan ilovadagi 4 xonali kodni so'rang")
    new = await mk.set_status(conn, o["id"], "completed", actor, allowed=allowed)
    if not new:
        raise HTTPException(409, "Bu bosqichda yakunlab bo'lmaydi")
    await conn.execute("UPDATE merchants SET orders_done=orders_done+1 WHERE id=$1", new["merchant_id"])
    # Qoldig'i kuzatilayotgan mahsulotlar kamayadi (analog berilgan qatorlar bundan mustasno)
    await conn.execute(
        """UPDATE products p SET stock_qty = GREATEST(0, p.stock_qty - i.qty), updated_at=NOW()
           FROM market_order_items i WHERE i.order_id=$1 AND i.product_id=p.id AND p.stock_qty IS NOT NULL
                AND i.substitute IS NULL AND i.qty > 0""", new["id"])
    await mk.charge_fees(conn, new)
    await mk.notify_client(new, "🎉 Buyurtma topshirildi", f"Market #{new['id']}: xaridingiz uchun rahmat! "
                                                         "Do'konni baholang.")
    await _after_change(conn, new)
    return new


@router.post("/shops/{mid}/orders/{oid}/complete")
async def shop_complete(mid: int, oid: int, body: CodeIn, user=Depends(current_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    """Mijoz o'zi olib ketdi (yoki do'kon kuryeri topshirdi) — mijozning kodi bilan."""
    o = await _shop_order(conn, mid, oid, user)
    if o["delivery_type"] == "platform":
        raise HTTPException(409, "Bu buyurtmani platforma kuryeri topshiradi")
    allowed = ("confirmed", "ready") if o["delivery_type"] == "pickup" else ("confirmed", "ready", "delivering")
    await _complete(conn, o, body.code, "merchant", allowed)
    return await _order_full(conn, oid, "merchant")


@router.get("/shops/{mid}/stats")
async def shop_stats(mid: int, days: int = Query(30, ge=1, le=365), user=Depends(current_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    row = await conn.fetchrow(
        """SELECT COUNT(*) FILTER (WHERE status='completed') AS completed,
                  COUNT(*) FILTER (WHERE status='cancelled') AS cancelled,
                  COUNT(*) FILTER (WHERE status = ANY($3::text[])) AS active,
                  COALESCE(SUM(items_total) FILTER (WHERE status='completed'), 0) AS revenue
           FROM market_orders WHERE merchant_id=$1 AND created_at > NOW() - make_interval(days => $2)""",
        mid, days, list(mk.ACTIVE))
    fees = await conn.fetchval(
        """SELECT COALESCE(-SUM(t.amount), 0) FROM balance_tx t JOIN market_orders o ON o.id=t.ref_id
           WHERE t.ref_type='market_shop' AND o.merchant_id=$1 AND t.created_at > NOW() - make_interval(days => $2)""",
        mid, days)
    daily = await conn.fetch(
        """SELECT (created_at AT TIME ZONE 'Asia/Tashkent')::date AS day, COUNT(*) AS orders,
                  COALESCE(SUM(items_total), 0) AS revenue
           FROM market_orders WHERE merchant_id=$1 AND status='completed'
             AND created_at > NOW() - make_interval(days => $2) GROUP BY 1 ORDER BY 1""", mid, days)
    top = await conn.fetch(
        """SELECT i.name, SUM(i.qty) AS qty, SUM(i.qty*i.price) AS revenue FROM market_order_items i
           JOIN market_orders o ON o.id=i.order_id
           WHERE o.merchant_id=$1 AND o.status='completed' AND o.created_at > NOW() - make_interval(days => $2)
           GROUP BY i.name ORDER BY 3 DESC LIMIT 10""", mid, days)
    return {**row_to_dict(row), "fees": fees, "daily": rows_to_list(daily), "top": rows_to_list(top), "days": days}


# Xodimlar

@router.get("/shops/{mid}/staff")
async def shop_staff(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user)
    rows = await conn.fetch(
        """SELECT s.user_id, s.role, s.created_at, u.first_name, u.last_name, u.phone, u.login FROM merchant_staff s
           JOIN users u ON u.id=s.user_id WHERE s.merchant_id=$1 ORDER BY s.role, s.created_at""", mid)
    return rows_to_list(rows)


@router.post("/shops/{mid}/staff", status_code=201)
async def add_staff(mid: int, body: StaffIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_shop(conn, mid, user, owner_only=True)
    key = body.login.strip().lstrip("@").lower()
    digits = "".join(ch for ch in key if ch.isdigit())
    target = await conn.fetchrow(
        """SELECT id, first_name FROM users WHERE NOT is_blocked AND (lower(login)=$1 OR lower(telegram_username)=$1
              OR ($2 <> '' AND length($2) >= 9 AND regexp_replace(COALESCE(phone,''), '\\D', '', 'g') LIKE '%' || $2))
           LIMIT 1""", key, digits)
    if not target:
        raise HTTPException(404, "Foydalanuvchi topilmadi. U avval Chortoq ilovasi yoki botida ro'yxatdan o'tsin.")
    if await conn.fetchval("SELECT COUNT(*) FROM merchant_staff WHERE merchant_id=$1", mid) >= 20:
        raise HTTPException(429, "Xodimlar soni chegarasi: 20")
    await conn.execute("INSERT INTO merchant_staff(merchant_id, user_id, role) VALUES($1,$2,'staff') "
                       "ON CONFLICT DO NOTHING", mid, target["id"])
    shop = await conn.fetchval("SELECT name FROM merchants WHERE id=$1", mid)
    from app.services.notify import notify
    await notify(target["id"], "market_staff", "🏪 Siz do'kon xodimi bo'ldingiz",
                 f"«{shop}» do'koni bronlarini qabul qilishingiz mumkin.", {"merchant_id": mid}, link="/merchant/")
    return {"user_id": target["id"], "first_name": target["first_name"]}


@router.delete("/shops/{mid}/staff/{uid}")
async def remove_staff(mid: int, uid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m, _ = await _staff_shop(conn, mid, user, owner_only=True)
    if uid == m["owner_id"]:
        raise HTTPException(409, "Do'kon egasini o'chirib bo'lmaydi")
    await conn.execute("DELETE FROM merchant_staff WHERE merchant_id=$1 AND user_id=$2", mid, uid)
    return {"success": True}


# ── Kuryer (Chortoq Ijrochi ilovasi) ─────────────────────────────────────────

async def _notify_courier(o: asyncpg.Record, title: str, text: str) -> None:
    from app.services.notify import notify
    await notify(o["courier_id"], "market_delivery", title, text, {"market_order_id": o["id"]},
                 event="market_delivery", link="/deliveries", telegram=False)


COURIER_SELECT = """
SELECT o.id, o.status, o.delivery_fee, o.items_total, o.total, o.address, o.lat, o.lng, o.distance_km, o.comment,
       o.created_at, o.courier_id, m.id AS merchant_id, m.name AS merchant_name, m.address AS merchant_address,
       m.lat AS merchant_lat, m.lng AS merchant_lng, m.phone AS merchant_phone,
       (SELECT COUNT(*) FROM market_order_items WHERE order_id=o.id) AS items_count
FROM market_orders o JOIN merchants m ON m.id=o.merchant_id
"""


@router.get("/courier/available")
async def courier_available(lat: float | None = None, lng: float | None = None, user=Depends(current_user),
                            conn: asyncpg.Connection = Depends(get_db)):
    blockers = await mk.courier_blockers(conn, user["id"])
    rows = await conn.fetch(
        f"""{COURIER_SELECT} WHERE o.delivery_type='platform' AND o.courier_id IS NULL
               AND o.status IN ('confirmed','ready') AND o.client_id <> $1
            ORDER BY o.confirmed_at LIMIT 50""", user["id"])
    out = rows_to_list(rows)
    if lat is not None and lng is not None:
        for r in out:
            r["to_shop_km"] = round(mk.road_km(lat, lng, r["merchant_lat"], r["merchant_lng"]), 1)
        out = [r for r in out if r["to_shop_km"] <= 15]
        out.sort(key=lambda r: r["to_shop_km"])
    return {"items": out, "blockers": blockers,
            "fee": float(await conn.fetchval("SELECT amount FROM service_fees WHERE code='market_delivery'") or 0)}


@router.get("/courier/my")
async def courier_my(active: bool = True, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    cond = "o.status IN ('confirmed','ready','delivering')" if active else "o.status IN ('completed','cancelled')"
    rows = await conn.fetch(f"{COURIER_SELECT} WHERE o.courier_id=$1 AND {cond} ORDER BY o.id DESC LIMIT 50",
                            user["id"])
    return [{**row_to_dict(r), "status_name": mk.STATUS_NAMES[r["status"]]} for r in rows]


async def _courier_order(conn, oid: int, user: dict) -> asyncpg.Record:
    o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1 AND courier_id=$2", oid, user["id"])
    if not o:
        raise HTTPException(404, "Buyurtma topilmadi")
    return o


@router.post("/courier/orders/{oid}/take")
async def courier_take(oid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    blockers = await mk.courier_blockers(conn, user["id"])
    if blockers:
        raise HTTPException(403, blockers[0])
    busy = await conn.fetchval(
        "SELECT COUNT(*) FROM market_orders WHERE courier_id=$1 AND status IN ('confirmed','ready','delivering')",
        user["id"])
    if busy >= mk.COURIER_BUSY_LIMIT:
        raise HTTPException(409, f"Bir vaqtda {mk.COURIER_BUSY_LIMIT} tadan ortiq yetkazish olib bo'lmaydi")
    o = await conn.fetchrow(
        """UPDATE market_orders SET courier_id=$2, updated_at=NOW()
           WHERE id=$1 AND courier_id IS NULL AND delivery_type='platform' AND status IN ('confirmed','ready')
             AND client_id <> $2 RETURNING *""", oid, user["id"])
    if not o:
        raise HTTPException(409, "Bu yetkazishni boshqa kuryer oldi yoki bekor qilindi")
    await mk.add_event(conn, oid, o["status"], "courier", "Kuryer biriktirildi")
    name = user.get("first_name") or "Kuryer"
    await mk.notify_client(o, "🚗 Kuryer topildi", f"Market #{oid}: {name} buyurtmangizni yetkazadi.")
    await mk.notify_merchant(conn, o, f"🚗 Kuryer biriktirildi #{oid}", f"{name} — {user.get('phone') or ''}")
    await _after_change(conn, o)
    return await _order_full(conn, oid, "courier")


@router.post("/courier/orders/{oid}/release")
async def courier_release(oid: int, body: ReasonIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Kuryer mahsulotni olmasdan oldin voz kechadi — buyurtma boshqa kuryerlarga qaytadi."""
    await _courier_order(conn, oid, user)
    o = await conn.fetchrow(
        """UPDATE market_orders SET courier_id=NULL, courier_lat=NULL, courier_lng=NULL, updated_at=NOW()
           WHERE id=$1 AND courier_id=$2 AND status IN ('confirmed','ready') RETURNING *""", oid, user["id"])
    if not o:
        raise HTTPException(409, "Mahsulot olingan — endi voz kechib bo'lmaydi")
    await mk.add_event(conn, oid, o["status"], "courier", body.reason or "Kuryer voz kechdi")
    await mk.notify_merchant(conn, o, f"↩️ Kuryer voz kechdi #{oid}", "Yangi kuryer qidirilmoqda.")
    shop = await conn.fetchrow("SELECT * FROM merchants WHERE id=$1", o["merchant_id"])
    await mk.notify_couriers(conn, o, shop)
    await _after_change(conn, o)
    return {"success": True}


@router.post("/courier/orders/{oid}/picked")
async def courier_picked(oid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _courier_order(conn, oid, user)
    new = await mk.set_status(conn, oid, "delivering", "courier", allowed=("confirmed", "ready"))
    if not new:
        raise HTTPException(409, "Bu bosqichda bo'lmaydi")
    await mk.notify_client(new, "🚗 Buyurtmangiz yo'lda", f"Market #{oid}: kuryer do'kondan oldi. "
                                                        "Kelganda kodingizni ayting.")
    await _after_change(conn, new)
    return await _order_full(conn, oid, "courier")


@router.post("/courier/orders/{oid}/deliver")
async def courier_deliver(oid: int, body: CodeIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    o = await _courier_order(conn, oid, user)
    await _complete(conn, o, body.code, "courier", ("delivering",))
    return await _order_full(conn, oid, "courier")


@router.post("/courier/location")
async def courier_location(body: Point, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Faol yetkazishlarda kuryer joylashuvi — mijoz xaritada ko'radi."""
    rows = await conn.fetch(
        """UPDATE market_orders SET courier_lat=$2, courier_lng=$3
           WHERE courier_id=$1 AND status IN ('confirmed','ready','delivering') RETURNING id, client_id""",
        user["id"], body.lat, body.lng)
    from app.socket_manager import sio
    for r in rows:
        await sio.emit("market_courier", {"id": r["id"], "lat": body.lat, "lng": body.lng}, room=f"user:{r['client_id']}")
    return {"updated": len(rows)}


# ── Xizmat haqi paketi (do'kon egasi uchun): paket faol bo'lsa foiz yechilmaydi ────

@router.get("/packages")
async def market_packages(user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    plans = await conn.fetch("SELECT id, days, price FROM fee_plans WHERE kind='market' AND is_active ORDER BY days")
    act = await active_package(conn, user["id"], kind="market")
    end = await package_end(conn, user["id"], kind="market")
    return {"plans": rows_to_list(plans), "active": bool(act), "ends_at": end.isoformat() if end else None,
            "fee_percent": float(await mk.setting_num(conn, "market_fee_percent", "3"))}


@router.post("/packages/{plan_id}/buy", status_code=201)
async def market_package_buy(plan_id: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    if not await conn.fetchval("SELECT 1 FROM merchants WHERE owner_id=$1 AND status='approved'", user["id"]):
        raise HTTPException(403, "Paket faqat tasdiqlangan do'kon egasi uchun")
    try:
        await buy_package(conn, user["id"], plan_id, kind="market")
    except ValueError as e:
        raise HTTPException(409, str(e))
    return await market_packages(user, conn)
