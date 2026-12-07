"""Admin panel — Chortoq Market: do'konlarni tasdiqlash, mahsulot moderatsiyasi, bronlar, kategoriyalar, sozlamalar."""
from decimal import Decimal

import asyncpg
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from app.auth import get_admin_user
from app.database import get_db
from app.routers.market import _order_full, _shop_out, signed_file
from app.services.files import save_public_image
from app.services import market as mk
from app.utils import row_to_dict, rows_to_list

router = APIRouter(prefix="/admin/market", tags=["admin-market"])


class ShopStatusIn(BaseModel):
    status: str = Field(pattern="^(approved|rejected|blocked|pending)$")
    note: str | None = Field(None, max_length=500)


class ProductModIn(BaseModel):
    is_active: bool


class BannerIn(BaseModel):
    section: str = Field("market", pattern="^(market|pharmacy)$")
    title: str = Field(min_length=2, max_length=80)
    subtitle: str | None = Field(None, max_length=160)
    merchant_id: int | None = None
    is_active: bool = True
    sort_order: int = 0


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    icon: str | None = Field(None, max_length=40)
    sort_order: int = 0
    is_active: bool = True
    section: str = Field("market", pattern="^(market|pharmacy)$")


class SettingsIn(BaseModel):
    fee_percent: Decimal = Field(ge=0, le=50)
    delivery_base: Decimal = Field(ge=0, le=1_000_000)
    delivery_per_km: Decimal = Field(ge=0, le=1_000_000)
    confirm_min: int = Field(ge=3, le=240)
    radius_km: Decimal = Field(ge=1, le=500)
    courier_fee: Decimal = Field(ge=0, le=1_000_000)


class CancelIn(BaseModel):
    reason: str = Field(min_length=2, max_length=300)


@router.get("/summary")
async def summary(admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    row = await conn.fetchrow(
        """SELECT (SELECT COUNT(*) FROM merchants WHERE status='pending') AS shops_pending,
                  (SELECT COUNT(*) FROM merchants WHERE status='approved') AS shops_active,
                  (SELECT COUNT(*) FROM products WHERE is_active) AS products,
                  (SELECT COUNT(*) FROM market_orders WHERE status = ANY($1::text[])) AS orders_active,
                  (SELECT COUNT(*) FROM market_orders WHERE status='completed'
                     AND completed_at > NOW() - INTERVAL '1 day') AS completed_today,
                  (SELECT COALESCE(SUM(items_total),0) FROM market_orders WHERE status='completed'
                     AND completed_at > NOW() - INTERVAL '30 days') AS gmv_30d,
                  (SELECT COALESCE(-SUM(amount),0) FROM balance_tx WHERE ref_type IN ('market_shop','market_courier')
                     AND created_at > NOW() - INTERVAL '30 days') AS fees_30d""", list(mk.ACTIVE))
    return row_to_dict(row)


@router.get("/merchants")
async def merchants(status: str | None = None, q: str | None = None,
                    section: str | None = Query(None, pattern="^(market|pharmacy)$"), admin=Depends(get_admin_user),
                    conn: asyncpg.Connection = Depends(get_db)):
    args: list = []
    where = ["true"]
    if section:
        args.append(section)
        where.append(f"COALESCE(c.section, 'market')=${len(args)}")
    if status:
        args.append(status)
        where.append(f"m.status=${len(args)}")
    if q:
        args.append(f"%{q.lower()}%")
        where.append(f"(lower(m.name) LIKE ${len(args)} OR m.phone LIKE ${len(args)})")
    rows = await conn.fetch(
        f"""SELECT m.*, c.name AS category, COALESCE(c.section, 'market') AS section,
                   u.first_name AS owner_name, u.last_name AS owner_last, u.phone AS owner_phone, u.balance AS owner_balance,
                   (SELECT COUNT(*) FROM products p WHERE p.merchant_id=m.id) AS products,
                   (SELECT COUNT(*) FROM market_orders o WHERE o.merchant_id=m.id) AS orders
            FROM merchants m JOIN users u ON u.id=m.owner_id LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE {' AND '.join(where)}
            ORDER BY CASE m.status WHEN 'pending' THEN 0 ELSE 1 END, m.id DESC LIMIT 500""", *args)
    return [_shop_out(r) for r in rows]


@router.get("/merchants/{mid}")
async def merchant(mid: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await conn.fetchrow(
        """SELECT m.*, c.name AS category, COALESCE(c.section, 'market') AS section, u.first_name AS owner_name,
                  u.last_name AS owner_last, u.phone AS owner_phone
           FROM merchants m JOIN users u ON u.id=m.owner_id LEFT JOIN market_categories c ON c.id=m.category_id
           WHERE m.id=$1""", mid)
    if not m:
        raise HTTPException(404, "Do'kon topilmadi")
    d = _shop_out(m)
    d["license_link"] = signed_file("license", mid) if m["license_url"] else None
    d["products"] = rows_to_list(await conn.fetch(
        "SELECT * FROM products WHERE merchant_id=$1 ORDER BY section NULLS LAST, sort_order, name", mid))
    d["staff"] = rows_to_list(await conn.fetch(
        """SELECT s.user_id, s.role, u.first_name, u.last_name, u.phone FROM merchant_staff s
           JOIN users u ON u.id=s.user_id WHERE s.merchant_id=$1""", mid))
    return d


@router.put("/merchants/{mid}/status")
async def set_status(mid: int, body: ShopStatusIn, admin=Depends(get_admin_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    if body.status == "approved":
        cur = await conn.fetchrow(
            """SELECT m.license_no, COALESCE(c.section, 'market') AS section FROM merchants m
               LEFT JOIN market_categories c ON c.id=m.category_id WHERE m.id=$1""", mid)
        if cur and cur["section"] == "pharmacy" and not cur["license_no"]:
            raise HTTPException(422, "Dorixonani litsenziya raqamisiz tasdiqlab bo'lmaydi")
    m = await conn.fetchrow(
        "UPDATE merchants SET status=$2, admin_note=$3, updated_at=NOW() WHERE id=$1 RETURNING *",
        mid, body.status, body.note)
    if not m:
        raise HTTPException(404, "Do'kon topilmadi")
    texts = {
        "approved": ("✅ Do'koningiz tasdiqlandi", f"«{m['name']}» endi mijozlarga ko'rinadi. Mahsulotlarni qo'shing."),
        "rejected": ("❌ Do'kon arizasi rad etildi", f"«{m['name']}»: {body.note or 'sababini admin bilan aniqlang'}. "
                                                    "Ma'lumotlarni to'g'rilab qayta yuborishingiz mumkin."),
        "blocked": ("⛔ Do'kon bloklandi", f"«{m['name']}»: {body.note or 'administratorga murojaat qiling'}"),
    }
    if body.status in texts:
        from app.services.notify import notify
        title, text = texts[body.status]
        await notify(m["owner_id"], "market_shop", title, text, {"merchant_id": mid}, link="/merchant/")
    return row_to_dict(m)


@router.put("/products/{pid}")
async def moderate_product(pid: int, body: ProductModIn, admin=Depends(get_admin_user),
                           conn: asyncpg.Connection = Depends(get_db)):
    row = await conn.fetchrow("UPDATE products SET is_active=$2, updated_at=NOW() WHERE id=$1 RETURNING *",
                              pid, body.is_active)
    if not row:
        raise HTTPException(404, "Mahsulot topilmadi")
    return row_to_dict(row)


@router.get("/orders")
async def orders(status: str | None = None, merchant_id: int | None = None, limit: int = Query(100, le=500),
                 offset: int = Query(0, ge=0), section: str | None = Query(None, pattern="^(market|pharmacy)$"),
                 admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    args: list = [limit, offset]
    where = ["true"]
    if section:
        args.append(section)
        where.append(f"COALESCE(c.section, 'market')=${len(args)}")
    if status == "active":
        args.append(list(mk.ACTIVE))
        where.append(f"o.status = ANY(${len(args)}::text[])")
    elif status:
        args.append(status)
        where.append(f"o.status=${len(args)}")
    if merchant_id:
        args.append(merchant_id)
        where.append(f"o.merchant_id=${len(args)}")
    w = " AND ".join(where)
    rows = await conn.fetch(
        f"""SELECT o.id, o.status, o.delivery_type, o.items_total, o.delivery_fee, o.total, o.address, o.created_at,
                   o.cancelled_by, o.cancel_reason, m.name AS merchant_name, u.first_name AS client_name,
                   COALESCE(o.phone, u.phone) AS client_phone, cu.first_name AS courier_name,
                   COALESCE(c.section, 'market') AS section, COUNT(*) OVER() AS total_count
            FROM market_orders o JOIN merchants m ON m.id=o.merchant_id JOIN users u ON u.id=o.client_id
            LEFT JOIN users cu ON cu.id=o.courier_id LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE {w} ORDER BY o.id DESC LIMIT $1 OFFSET $2""", *args)
    total = rows[0]["total_count"] if rows else 0
    return {"items": [{**row_to_dict(r), "status_name": mk.STATUS_NAMES[r["status"]],
                       "delivery_name": mk.DELIVERY_NAMES[r["delivery_type"]]} for r in rows], "total": total}


@router.get("/orders/{oid}")
async def order(oid: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    d = await _order_full(conn, oid, "admin")
    return d


@router.post("/orders/{oid}/cancel")
async def cancel(oid: int, body: CancelIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    new = await mk.set_status(conn, oid, "cancelled", "admin", allowed=mk.ACTIVE, note=body.reason,
                              extra_sql=", cancelled_by='admin', cancel_reason=$1", extra_args=(body.reason,))
    if not new:
        raise HTTPException(409, "Buyurtma faol emas")
    await mk.notify_client(new, "❌ Bron bekor qilindi", f"Market #{oid}: {body.reason}")
    await mk.notify_merchant(conn, new, f"❌ Bron bekor qilindi #{oid}", f"Administrator: {body.reason}")
    await mk.emit_update(conn, new)
    return await _order_full(conn, oid, "admin")


@router.get("/categories")
async def categories(admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT c.*, (SELECT COUNT(*) FROM merchants m WHERE m.category_id=c.id) AS shops
           FROM market_categories c ORDER BY section, sort_order, name""")
    return rows_to_list(rows)


@router.post("/categories", status_code=201)
async def add_category(body: CategoryIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    try:
        row = await conn.fetchrow(
            "INSERT INTO market_categories(name, icon, sort_order, is_active, section) VALUES($1,$2,$3,$4,$5) RETURNING *",
            body.name.strip(), body.icon, body.sort_order, body.is_active, body.section)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Bunday kategoriya bor")
    return row_to_dict(row)


@router.put("/categories/{cid}")
async def update_category(cid: int, body: CategoryIn, admin=Depends(get_admin_user),
                          conn: asyncpg.Connection = Depends(get_db)):
    try:
        row = await conn.fetchrow(
            "UPDATE market_categories SET name=$2, icon=$3, sort_order=$4, is_active=$5, section=$6 WHERE id=$1 RETURNING *",
            cid, body.name.strip(), body.icon, body.sort_order, body.is_active, body.section)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Bunday kategoriya bor")
    if not row:
        raise HTTPException(404, "Kategoriya topilmadi")
    return row_to_dict(row)


@router.get("/settings")
async def get_settings(admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    return await mk.market_settings(conn)


@router.put("/settings")
async def put_settings(body: SettingsIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    pairs = {"market_fee_percent": body.fee_percent, "market_delivery_base": body.delivery_base,
             "market_delivery_per_km": body.delivery_per_km, "market_confirm_min": body.confirm_min,
             "market_radius_km": body.radius_km}
    async with conn.transaction():
        for k, v in pairs.items():
            await conn.execute(
                "INSERT INTO app_settings(key, value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
                k, str(v))
        await conn.execute("UPDATE service_fees SET amount=$1, updated_at=NOW() WHERE code='market_delivery'",
                           body.courier_fee)
    return await mk.market_settings(conn)


# ── Bannerlar (Market / Dorixonalar bosh sahifasi) ──────────────────────────

@router.get("/banners")
async def list_banners(admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT b.*, m.name AS merchant_name FROM market_banners b LEFT JOIN merchants m ON m.id=b.merchant_id
           ORDER BY b.section, b.sort_order, b.id DESC""")
    return rows_to_list(rows)


@router.post("/banners", status_code=201)
async def add_banner(body: BannerIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    row = await conn.fetchrow(
        """INSERT INTO market_banners(section, title, subtitle, merchant_id, is_active, sort_order)
           VALUES($1,$2,$3,$4,$5,$6) RETURNING *""",
        body.section, body.title.strip(), body.subtitle, body.merchant_id, body.is_active, body.sort_order)
    return row_to_dict(row)


@router.put("/banners/{bid}")
async def update_banner(bid: int, body: BannerIn, admin=Depends(get_admin_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    row = await conn.fetchrow(
        """UPDATE market_banners SET section=$2, title=$3, subtitle=$4, merchant_id=$5, is_active=$6, sort_order=$7
           WHERE id=$1 RETURNING *""",
        bid, body.section, body.title.strip(), body.subtitle, body.merchant_id, body.is_active, body.sort_order)
    if not row:
        raise HTTPException(404, "Banner topilmadi")
    return row_to_dict(row)


@router.post("/banners/{bid}/image")
async def banner_image(bid: int, file: UploadFile = File(...), admin=Depends(get_admin_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    url = await save_public_image(file, f"banner{bid}")
    if not await conn.fetchval("UPDATE market_banners SET image_url=$2 WHERE id=$1 RETURNING id", bid, url):
        raise HTTPException(404, "Banner topilmadi")
    return {"image_url": url}


@router.delete("/banners/{bid}")
async def delete_banner(bid: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    await conn.execute("DELETE FROM market_banners WHERE id=$1", bid)
    return {"success": True}
