"""Admin panel — Chortoq Market: do'konlarni tasdiqlash, mahsulot moderatsiyasi, bronlar, kategoriyalar, sozlamalar."""
from datetime import time as dtime
from decimal import Decimal

import asyncpg
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from app.auth import get_admin_user
from app.database import get_db
from app.routers.market import _order_full, _shop_out, signed_file
from app.routers.resort import PlanIn
from app.services.files import save_public_image
from app.services import autoservice as av
from app.services import market as mk
from app.utils import row_to_dict, rows_to_list

router = APIRouter(prefix="/admin/market", tags=["admin-market"])


class ShopStatusIn(BaseModel):
    status: str = Field(pattern="^(approved|rejected|blocked|pending)$")
    note: str | None = Field(None, max_length=500)


class ProductModIn(BaseModel):
    is_active: bool


class BannerIn(BaseModel):
    section: str = Field("market", pattern="^(market|pharmacy|resort|auto)$")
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
    section: str = Field("market", pattern="^(market|pharmacy|resort|auto)$")
    vehicle: bool | None = None  # Xizmatlar: mashina bilan keladigan xizmat (moyka, ustaxona); berilmasa — o'zgarmaydi


class ResortIn(BaseModel):
    """Admin sanatoriyani o'zi qo'shadi: egasi — ro'yxatdan o'tgan foydalanuvchi (telefoni bo'yicha)."""
    owner_phone: str = Field(min_length=7, max_length=20)
    category_id: int
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(None, max_length=1000)
    phone: str | None = Field(None, max_length=20)
    address: str = Field(min_length=3, max_length=255)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class SettingsIn(BaseModel):
    fee_percent: Decimal = Field(ge=0, le=50)
    delivery_base: Decimal = Field(ge=0, le=1_000_000)
    delivery_per_km: Decimal = Field(ge=0, le=1_000_000)
    confirm_min: int = Field(ge=3, le=240)
    radius_km: Decimal = Field(ge=1, le=500)
    auto_enabled: bool | None = None  # Xizmatlar bo'limi; eski panel yubormasa — o'zgarmaydi
    courier_fee: Decimal = Field(ge=0, le=1_000_000)


class CancelIn(BaseModel):
    reason: str = Field(min_length=2, max_length=300)


@router.get("/summary")
async def summary(admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    row = await conn.fetchrow(
        """SELECT (SELECT COUNT(*) FROM merchants WHERE status='pending') AS shops_pending,
                  (SELECT COUNT(*) FROM merchants WHERE status='approved') AS shops_active,
                  (SELECT COUNT(*) FROM products WHERE is_active) AS products,
                  (SELECT COUNT(*) FROM market_orders WHERE status = ANY($1::text[]))
                    + (SELECT COUNT(*) FROM resort_bookings WHERE status IN ('pending','confirmed'))
                    + (SELECT COUNT(*) FROM shop_visits WHERE source='app' AND status = ANY($2::text[])) AS orders_active,
                  (SELECT COUNT(*) FROM market_orders WHERE status='completed'
                     AND completed_at > NOW() - INTERVAL '1 day')
                    + (SELECT COUNT(*) FROM resort_bookings WHERE status='completed'
                     AND updated_at > NOW() - INTERVAL '1 day')
                    + (SELECT COUNT(*) FROM shop_visits WHERE source='app' AND status='completed'
                     AND completed_at > NOW() - INTERVAL '1 day') AS completed_today,
                  (SELECT COALESCE(SUM(items_total),0) FROM market_orders WHERE status='completed'
                     AND completed_at > NOW() - INTERVAL '30 days')
                    + (SELECT COALESCE(SUM(total),0) FROM resort_bookings WHERE status='completed'
                     AND updated_at > NOW() - INTERVAL '30 days')
                    + (SELECT COALESCE(SUM(final_total),0) FROM shop_visits WHERE source='app' AND status='completed'
                     AND completed_at > NOW() - INTERVAL '30 days') AS gmv_30d,
                  (SELECT COALESCE(-SUM(amount),0) FROM balance_tx WHERE ref_type IN ('market_shop','market_courier','resort_booking','shop_visit')
                     AND created_at > NOW() - INTERVAL '30 days') AS fees_30d""", list(mk.ACTIVE),
        list(av.ACTIVE))
    # Bo'limlar kesimida (admin yon menyusidagi sonlar va har bo'lim sahifasi uchun)
    by = await conn.fetch(
        """SELECT COALESCE(c.section, 'market') AS section, m.status, COUNT(*) AS n
           FROM merchants m LEFT JOIN market_categories c ON c.id=m.category_id GROUP BY 1, 2""")
    sections = {s: {"pending": 0, "approved": 0} for s in ("market", "pharmacy", "resort", "auto")}
    for r in by:
        sections.setdefault(r["section"], {"pending": 0, "approved": 0})[r["status"]] = r["n"]
    return {**row_to_dict(row), "sections": sections}


@router.get("/merchants")
async def merchants(status: str | None = None, q: str | None = None,
                    section: str | None = Query(None, pattern="^(market|pharmacy|resort|auto)$"), admin=Depends(get_admin_user),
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
        f"""SELECT m.*, c.name AS category, COALESCE(c.section, 'market') AS section, COALESCE(c.vehicle, false) AS vehicle,
                   u.first_name AS owner_name, u.last_name AS owner_last, u.phone AS owner_phone, u.balance AS owner_balance,
                   (SELECT COUNT(*) FROM products p WHERE p.merchant_id=m.id)
                     + (SELECT COUNT(*) FROM shop_services s WHERE s.merchant_id=m.id AND s.deleted_at IS NULL) AS products,
                   (SELECT COUNT(*) FROM market_orders o WHERE o.merchant_id=m.id)
                     + (SELECT COUNT(*) FROM shop_visits v WHERE v.merchant_id=m.id AND v.source='app') AS orders
            FROM merchants m JOIN users u ON u.id=m.owner_id LEFT JOIN market_categories c ON c.id=m.category_id
            WHERE {' AND '.join(where)}
            ORDER BY CASE m.status WHEN 'pending' THEN 0 ELSE 1 END, m.id DESC LIMIT 500""", *args)
    return [_shop_out(r) for r in rows]


@router.get("/merchants/{mid}")
async def merchant(mid: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await conn.fetchrow(
        """SELECT m.*, c.name AS category, COALESCE(c.section, 'market') AS section, COALESCE(c.vehicle, false) AS vehicle, u.first_name AS owner_name,
                  u.last_name AS owner_last, u.phone AS owner_phone
           FROM merchants m JOIN users u ON u.id=m.owner_id LEFT JOIN market_categories c ON c.id=m.category_id
           WHERE m.id=$1""", mid)
    if not m:
        raise HTTPException(404, "Do'kon topilmadi")
    d = _shop_out(m)
    d["license_link"] = signed_file("license", mid) if m["license_url"] else None
    d["products"] = rows_to_list(await conn.fetch(
        "SELECT * FROM products WHERE merchant_id=$1 ORDER BY section NULLS LAST, sort_order, name", mid))
    if m["section"] == "auto":
        d["services"] = [av.service_out(r) for r in await conn.fetch(
            "SELECT * FROM shop_services WHERE merchant_id=$1 AND deleted_at IS NULL ORDER BY sort_order, id", mid)]
        d["posts"] = rows_to_list(await conn.fetch(
            """SELECT id, name, is_active, note FROM shop_posts WHERE merchant_id=$1 AND deleted_at IS NULL
               ORDER BY sort_order, id""", mid))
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
        "approved": ("✅ Do'koningiz tasdiqlandi", f"«{m['name']}» endi mijozlarga ko'rinadi. Kabinetda mahsulot yoki xizmatlarni kiriting."),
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
            """INSERT INTO market_categories(name, icon, sort_order, is_active, section, vehicle)
               VALUES($1,$2,$3,$4,$5,COALESCE($6, false)) RETURNING *""",
            body.name.strip(), body.icon, body.sort_order, body.is_active, body.section, body.vehicle)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Bunday kategoriya bor")
    return row_to_dict(row)


@router.put("/categories/{cid}")
async def update_category(cid: int, body: CategoryIn, admin=Depends(get_admin_user),
                          conn: asyncpg.Connection = Depends(get_db)):
    try:
        row = await conn.fetchrow(
            """UPDATE market_categories SET name=$2, icon=$3, sort_order=$4, is_active=$5, section=$6,
                   vehicle=COALESCE($7, vehicle) WHERE id=$1 RETURNING *""",
            cid, body.name.strip(), body.icon, body.sort_order, body.is_active, body.section, body.vehicle)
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
    if body.auto_enabled is not None:
        pairs["auto_enabled"] = 1 if body.auto_enabled else 0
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


# ── Sanatoriyalar: qo'shish, 3D reja, bronlar ────────────────────────────────

async def _create_place(conn, body: ResortIn, section: str, work: tuple[dtime, dtime], label: str, title: str,
                        hint: str) -> dict:
    """Admin joyni darhol tasdiqlangan holda qo'shadi (egasi telefoni bo'yicha topiladi)."""
    digits = "".join(ch for ch in body.owner_phone if ch.isdigit())[-9:]
    owner = await conn.fetchrow(
        "SELECT id FROM users WHERE right(regexp_replace(COALESCE(phone,''), '\\D', '', 'g'), 9)=$1 LIMIT 1", digits)
    if not owner:
        raise HTTPException(404, "Bu telefon raqamli foydalanuvchi topilmadi — egasi avval ilovada ro'yxatdan o'tsin")
    if await conn.fetchval("SELECT section FROM market_categories WHERE id=$1", body.category_id) != section:
        raise HTTPException(422, f"{label} kategoriyasini tanlang")
    m = await conn.fetchrow(
        """INSERT INTO merchants(owner_id, category_id, name, description, phone, address, lat, lng, work_from, work_to,
               pickup, platform_delivery, own_delivery, status)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,false,false,'approved') RETURNING *""",
        owner["id"], body.category_id, body.name.strip(), body.description, body.phone, body.address.strip(),
        body.lat, body.lng, *work)
    await conn.execute("INSERT INTO merchant_staff(merchant_id, user_id, role) VALUES($1,$2,'owner') "
                       "ON CONFLICT DO NOTHING", m["id"], owner["id"])
    from app.services.notify import notify
    await notify(owner["id"], "market_shop", title, f"«{m['name']}» Chortoq'da. {hint}",
                 {"merchant_id": m["id"]}, link="/merchant/")
    return _shop_out(m)


@router.post("/resorts", status_code=201)
async def create_resort(body: ResortIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    return await _create_place(conn, body, "resort", (dtime(0, 0), dtime(23, 59)), "Sanatoriya",
                               "🏨 Sanatoriyangiz qo'shildi", "Kabinetda xona turlari, narxlar va rasmlarni kiriting.")


@router.post("/autos", status_code=201)
async def create_auto(body: ResortIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    return await _create_place(conn, body, "auto", (dtime(8, 0), dtime(20, 0)), "Xizmatlar bo'limi",
                               "📅 Servisingiz qo'shildi",
                               "Kabinetda ish vaqti, xizmatlar, narxlar va joylarni (boks, usta) kiriting.")


@router.get("/auto-visits")
async def auto_visits(status: str | None = Query(None, max_length=12), q: str | None = Query(None, max_length=60),
                      page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                      admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Xizmat bronlari — kuzatish uchun (boshqaruv egasining kabinetida)."""
    args: list = []
    where = ["true"]
    if status:
        args.append(status)
        where.append(f"v.status=${len(args)}")
    if q and q.strip():
        args.append(f"%{q.strip().lstrip('#').lower()}%")
        n = len(args)
        where.append(f"""(lower(m.name) LIKE ${n} OR lower(u.first_name) LIKE ${n} OR COALESCE(v.phone, u.phone) LIKE ${n}
                          OR lower(v.car_plate) LIKE ${n} OR v.id::text LIKE ${n})""")
    base = f"""FROM shop_visits v JOIN merchants m ON m.id=v.merchant_id LEFT JOIN users u ON u.id=v.client_id
               WHERE {' AND '.join(where)}"""
    total = await conn.fetchval(f"SELECT COUNT(*) {base}", *args)
    rows = await conn.fetch(
        f"""SELECT v.*, m.name AS merchant_name, u.first_name AS client_name, COALESCE(v.phone, u.phone) AS client_phone
            {base} ORDER BY v.id DESC LIMIT ${len(args) + 1} OFFSET ${len(args) + 2}""", *args, limit, (page - 1) * limit)
    items = await av.visit_items(conn, [r["id"] for r in rows])
    return {"items": [{**av.visit_out(r), "services": [i["name"] for i in items[r["id"]]]} for r in rows], "total": total}


@router.get("/auto-report")
async def auto_report(days: int = Query(30, ge=1, le=365), admin=Depends(get_admin_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    """Xizmatlar hisoboti: jami, servislar kesimida va bronga kelmaydigan mijozlar.

    unanswered — servis vaqtida javob bermagani uchun bekor bo'lgan bronlar;
    zero — ilova broni 0 so'm bilan yopilgan (xizmat haqi hisoblanmaydi — servisdan so'rash kerak)."""
    since = av.since(days)
    rows = rows_to_list(await conn.fetch(
        """SELECT m.id, m.name, c.name AS category, m.status, m.rating, m.rating_count,
                  COUNT(v.id) FILTER (WHERE v.source='app') AS booked,
                  COUNT(v.id) FILTER (WHERE v.source='app' AND v.status='completed') AS done,
                  COUNT(v.id) FILTER (WHERE v.source='walkin' AND v.status='completed') AS walkins,
                  COUNT(v.id) FILTER (WHERE v.status='no_show') AS no_shows,
                  COUNT(v.id) FILTER (WHERE v.status='cancelled' OR (v.status='rejected' AND v.cancelled_by<>'system')) AS cancelled,
                  COUNT(v.id) FILTER (WHERE v.status='rejected' AND v.cancelled_by='system') AS unanswered,
                  COUNT(v.id) FILTER (WHERE v.source='app' AND v.status='completed' AND v.final_total=0) AS zero,
                  COALESCE(SUM(v.final_total) FILTER (WHERE v.source='app' AND v.status='completed'), 0) AS revenue,
                  COALESCE(-SUM(t.amount), 0) AS fee
           FROM merchants m JOIN market_categories c ON c.id=m.category_id
           LEFT JOIN shop_visits v ON v.merchant_id=m.id AND v.starts_at >= $1 AND v.starts_at <= NOW() + INTERVAL '31 days'
           LEFT JOIN (SELECT ref_id, SUM(amount) AS amount FROM balance_tx WHERE ref_type='shop_visit' GROUP BY ref_id) t
                  ON t.ref_id=v.id
           WHERE c.section='auto' GROUP BY m.id, c.name ORDER BY revenue DESC, booked DESC, m.name""", since))
    keys = ("booked", "done", "walkins", "no_shows", "cancelled", "unanswered", "zero", "revenue", "fee")
    clients = await conn.fetch(
        """SELECT u.id, u.first_name AS name, u.phone, COUNT(*) AS missed, MAX(v.starts_at) AS last_at,
                  (SELECT COUNT(*) FROM shop_visits d WHERE d.client_id=u.id AND d.status='completed') AS done
           FROM shop_visits v JOIN users u ON u.id=v.client_id
           WHERE v.status='no_show' AND v.starts_at > NOW() - INTERVAL '30 days'
           GROUP BY u.id HAVING COUNT(*) >= 2 ORDER BY missed DESC, last_at DESC LIMIT 50""")
    return {"days": days, "shops": rows, "total": {k: sum(float(r[k]) for r in rows) for k in keys},
            "clients": rows_to_list(clients), "no_show_limit": av.NO_SHOW_LIMIT}


@router.get("/merchants/{mid}/plan")
async def get_plan(mid: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    from app.routers.resort import PLAN_TYPES, _plan
    m = await conn.fetchrow("SELECT plan FROM merchants WHERE id=$1", mid)
    if not m:
        raise HTTPException(404, "Topilmadi")
    rooms = rows_to_list(await conn.fetch(
        "SELECT id, name, price, capacity, building FROM resort_rooms WHERE merchant_id=$1 ORDER BY sort_order", mid))
    return {"plan": _plan(m["plan"]), "types": PLAN_TYPES, "rooms": rooms}


@router.put("/merchants/{mid}/plan")
async def save_plan(mid: int, body: PlanIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    import json
    sec = await conn.fetchval(
        """SELECT c.section FROM merchants m JOIN market_categories c ON c.id=m.category_id WHERE m.id=$1""", mid)
    if sec != "resort":
        raise HTTPException(422, "Hudud rejasi faqat sanatoriya va dam olish maskanlari uchun")
    await conn.execute("UPDATE merchants SET plan=$2::jsonb, updated_at=NOW() WHERE id=$1", mid,
                       json.dumps(body.model_dump()))
    return {"success": True, "objects": len(body.objects)}


@router.get("/resort-bookings")
async def resort_bookings(status: str | None = Query(None, pattern="^(pending|confirmed|completed|rejected|cancelled)$"),
                          admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT b.*, r.name AS room_name, m.name AS merchant_name, u.first_name AS client_name, (SELECT array_agg(un.number ORDER BY un.number) FROM resort_units un WHERE un.id = ANY(b.unit_ids)) AS unit_numbers,
                  COALESCE(b.phone, u.phone) AS client_phone
           FROM resort_bookings b JOIN resort_rooms r ON r.id=b.room_id JOIN merchants m ON m.id=b.merchant_id
           JOIN users u ON u.id=b.client_id WHERE ($1::text IS NULL OR b.status=$1)
           ORDER BY b.id DESC LIMIT 300""", status)
    from app.routers.resort import STATUS_NAMES
    out = rows_to_list(rows)
    for b in out:
        b["status_name"] = STATUS_NAMES.get(b["status"], b["status"])
    return out
