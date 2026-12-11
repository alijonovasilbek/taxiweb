"""Admin: taksi buyurtmalari va haydovchilarni boshqarish.

Buyurtmalar: qidiruv/filtr, batafsil ko'rish, tahrirlash, bekor qilish, yakunlash, haydovchini qo'lda biriktirish.
Haydovchilar: qidiruv/filtr, ma'lumotlarini tahrirlash, transport biriktirish, blokdan chiqarish.
"""
from datetime import date
from typing import Literal

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.auth import get_admin_user
from app.catalog import categories_for_service
from app.database import get_db
from app.services import push
from app.services.order_service import close_offers, complete_order
from app.utils import row_to_dict, rows_to_list

router = APIRouter(prefix="/admin", tags=["admin-taxi"])

ACTIVE = ("searching", "accepted", "driver_arrived", "in_progress")
ON_RIDE = ("accepted", "driver_arrived", "in_progress")

_ORDER_COLS = """o.id, o.status, o.pickup_address, o.dropoff_address, o.distance_km, o.duration_min,
       o.estimated_price, o.final_price, o.payment_method, o.payment_status, o.created_at, o.accepted_at,
       o.arrived_at, o.started_at, o.completed_at, o.cancelled_at, o.cancel_reason, o.cancel_reason_code,
       o.cancelled_by, o.tariff_id, t.name AS tariff_name,
       o.passenger_id, TRIM(CONCAT(u.first_name, ' ', u.last_name)) AS passenger_name, u.phone AS passenger_phone,
       o.driver_id, TRIM(CONCAT(d.first_name, ' ', d.last_name)) AS driver_name, d.phone AS driver_phone,
       d.car_model, d.car_number, d.car_color"""
_ORDER_FROM = """FROM orders o
       LEFT JOIN users u ON u.id = o.passenger_id
       LEFT JOIN drivers d ON d.id = o.driver_id
       LEFT JOIN tariffs t ON t.id = o.tariff_id"""


class _Where:
    """Parametrli WHERE yig'uvchi: add("o.status = {}", v) — {} o'rniga $N qo'yiladi."""

    def __init__(self):
        self.cond: list[str] = []
        self.args: list = []

    def add(self, sql: str, *vals):
        idx = []
        for v in vals:
            self.args.append(v)
            idx.append(f"${len(self.args)}")
        self.cond.append(sql.format(*idx))

    def sql(self, skip: str | None = None) -> str:
        c = [x for x in self.cond if x != skip]
        return ("WHERE " + " AND ".join(c)) if c else ""


def _order_filters(q, tariff_id, date_from, date_to, driver_id) -> _Where:
    w = _Where()
    if q and q.strip():
        s = q.strip().lstrip("#")
        w.add("""(o.id::text = {0} OR o.pickup_address ILIKE '%%' || {0} || '%%' OR o.dropoff_address ILIKE '%%' || {0} || '%%'
                 OR u.first_name ILIKE '%%' || {0} || '%%' OR u.phone ILIKE '%%' || {0} || '%%'
                 OR d.first_name ILIKE '%%' || {0} || '%%' OR d.last_name ILIKE '%%' || {0} || '%%'
                 OR d.car_number ILIKE '%%' || {0} || '%%')""".replace("%%", "%"), s)
    if tariff_id == 0:
        w.add("o.tariff_id IS NULL")
    elif tariff_id:
        w.add("o.tariff_id = {}", tariff_id)
    if date_from:
        w.add("o.created_at >= {}::date", date_from)
    if date_to:
        w.add("o.created_at < {}::date + 1", date_to)
    if driver_id:
        w.add("o.driver_id = {}", driver_id)
    return w


@router.get("/orders")
async def list_orders(q: str | None = None, status: str | None = None, tariff_id: int | None = None,
                      date_from: date | None = None, date_to: date | None = None, driver_id: int | None = None,
                      page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                      admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Buyurtmalar: qidiruv (#id, manzil, ism, telefon, davlat raqami), holat/tarif/sana bo'yicha filtr.
    `counts` — holatlar bo'yicha soni (holat filtrisiz), `revenue` — filtrdagi yakunlanganlar summasi."""
    w = _order_filters(q, tariff_id, date_from, date_to, driver_id)
    counts_rows = await conn.fetch(f"SELECT o.status, COUNT(*) AS n {_ORDER_FROM} {w.sql()} GROUP BY o.status", *w.args)
    counts = {r["status"]: r["n"] for r in counts_rows}
    counts["active"] = sum(counts.get(s, 0) for s in ACTIVE)
    counts["all"] = sum(r["n"] for r in counts_rows)
    revenue = await conn.fetchval(
        f"SELECT COALESCE(SUM(COALESCE(o.final_price, o.estimated_price)), 0) {_ORDER_FROM} {w.sql()}"
        + (" AND" if w.cond else " WHERE") + " o.status = 'completed'", *w.args)
    if status == "active":
        w.add("o.status = ANY({}::text[])", list(ACTIVE))
    elif status:
        w.add("o.status = {}", status)
    total = await conn.fetchval(f"SELECT COUNT(*) {_ORDER_FROM} {w.sql()}", *w.args)
    n = len(w.args)
    rows = await conn.fetch(
        f"SELECT {_ORDER_COLS} {_ORDER_FROM} {w.sql()} ORDER BY o.created_at DESC, o.id DESC LIMIT ${n + 1} OFFSET ${n + 2}",
        *w.args, limit, (page - 1) * limit)
    return {"orders": rows_to_list(rows), "total": total, "page": page, "limit": limit,
            "counts": counts, "revenue": float(revenue)}


async def _order(conn: asyncpg.Connection, order_id: int) -> dict:
    row = await conn.fetchrow(
        f"""SELECT {_ORDER_COLS}, o.pickup_lat, o.pickup_lng, o.dropoff_lat, o.dropoff_lng, o.passenger_rated,
                   o.driver_rated, u.telegram_username AS passenger_username, u.rating AS passenger_rating,
                   d.rating AS driver_rating {_ORDER_FROM} WHERE o.id = $1""", order_id)
    if not row:
        raise HTTPException(404, "Buyurtma topilmadi")
    return row_to_dict(row)


@router.get("/orders/{order_id}")
async def get_order(order_id: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Buyurtma tafsilotlari: kim, qayerdan-qayerga, takliflar tarixi (qaysi haydovchiga, javobi), baholar."""
    order = await _order(conn, order_id)
    offers = await conn.fetch(
        """SELECT oo.driver_id, oo.status, oo.distance_km, oo.offered_at, oo.answered_at,
                  TRIM(CONCAT(d.first_name, ' ', d.last_name)) AS driver_name, d.car_number
           FROM order_offers oo JOIN drivers d ON d.id = oo.driver_id WHERE oo.order_id = $1 ORDER BY oo.offered_at""",
        order_id)
    ratings = await conn.fetch(
        "SELECT rating, comment, rated_driver_id, rated_user_id, created_at FROM ratings WHERE order_id = $1", order_id)
    return {**order, "offers": rows_to_list(offers), "ratings": rows_to_list(ratings)}


class OrderEdit(BaseModel):
    pickup_address: str | None = Field(None, min_length=1, max_length=300)
    dropoff_address: str | None = Field(None, min_length=1, max_length=300)
    estimated_price: float | None = Field(None, ge=0, le=10_000_000)
    final_price: float | None = Field(None, ge=0, le=10_000_000)
    payment_method: Literal["cash", "payme", "click", "telegram"] | None = None
    payment_status: Literal["pending", "paid", "refunded", "failed"] | None = None
    tariff_id: int | None = None
    distance_km: float | None = Field(None, ge=0, le=2000)
    duration_min: int | None = Field(None, ge=0, le=6000)


@router.put("/orders/{order_id}")
async def edit_order(order_id: int, body: OrderEdit, admin=Depends(get_admin_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    """Buyurtmani tahrirlash: faqat yuborilgan maydonlar o'zgaradi (narx, to'lov, tarif, manzil matni)."""
    data = body.model_dump(exclude_unset=True)
    for k in ("pickup_address", "dropoff_address", "estimated_price", "payment_method", "payment_status"):
        if k in data and data[k] is None:
            raise HTTPException(422, f"{k} bo'sh bo'lishi mumkin emas")
    if data.get("tariff_id") is not None and not await conn.fetchval("SELECT 1 FROM tariffs WHERE id=$1", data["tariff_id"]):
        raise HTTPException(404, "Tarif topilmadi")
    if not data:
        return await _order(conn, order_id)
    sets = ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(data))
    done = await conn.fetchval(f"UPDATE orders SET {sets}, updated_at = NOW() WHERE id = $1 RETURNING id",
                               order_id, *data.values())
    if not done:
        raise HTTPException(404, "Buyurtma topilmadi")
    return await _order(conn, order_id)


class AdminCancel(BaseModel):
    reason: str = Field("Admin tomonidan bekor qilindi", min_length=1, max_length=200)


@router.post("/orders/{order_id}/cancel")
async def admin_cancel_order(order_id: int, body: AdminCancel, admin=Depends(get_admin_user),
                             conn: asyncpg.Connection = Depends(get_db)):
    """Faol buyurtmani bekor qilish: haydovchi bo'shaydi, yo'lovchi va haydovchiga xabar boradi."""
    from app.socket_manager import sio
    row = await conn.fetchrow(
        """UPDATE orders SET status='cancelled', cancelled_at=NOW(), cancel_reason=$2, cancel_reason_code='admin',
                  cancelled_by='admin', updated_at=NOW()
           WHERE id=$1 AND status = ANY($3::text[]) RETURNING driver_id, passenger_id""",
        order_id, body.reason.strip(), [*ACTIVE, "no_drivers"])
    if not row:
        raise HTTPException(409, "Bu buyurtmani bekor qilib bo'lmaydi (yakunlangan yoki bekor qilingan)")
    await close_offers(conn, order_id)
    payload = {"order_id": order_id, "reason": body.reason, "cancelled_by": "admin"}
    if row["driver_id"]:
        uid = await conn.fetchval("UPDATE drivers SET is_on_ride=false WHERE id=$1 RETURNING user_id", row["driver_id"])
        await sio.emit("order_cancelled", payload, room=f"driver:{row['driver_id']}")
        if uid:
            push.fire(uid, {"type": "order_cancelled", "order_id": order_id, "reason": body.reason},
                      title="Buyurtma bekor qilindi", body=body.reason, app="driver")
    await sio.emit("order_cancelled", payload, room=f"passenger:{row['passenger_id']}")
    push.client_taxi(row["passenger_id"], "order_cancelled", order_id, body.reason)
    return await _order(conn, order_id)


@router.post("/orders/{order_id}/complete")
async def admin_complete_order(order_id: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Haydovchi ilovada yakunlay olmagan safarni yakunlash (hisob-kitob odatdagidek)."""
    row = await conn.fetchrow("SELECT driver_id, status FROM orders WHERE id=$1", order_id)
    if not row:
        raise HTTPException(404, "Buyurtma topilmadi")
    if row["status"] not in ON_RIDE or not row["driver_id"]:
        raise HTTPException(409, "Faqat haydovchi qabul qilgan safarni yakunlash mumkin")
    await complete_order(conn, order_id, row["driver_id"], ON_RIDE)
    return await _order(conn, order_id)


@router.get("/orders/{order_id}/candidates")
async def assign_candidates(order_id: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Biriktirish uchun bo'sh haydovchilar: avval onlayn, keyin olib ketish joyiga yaqinlari."""
    rows = await conn.fetch(
        """SELECT d.id, TRIM(CONCAT(d.first_name, ' ', d.last_name)) AS name, d.phone, d.car_model, d.car_color,
                  d.car_number, d.is_online, d.rating, t.name AS tariff_name,
                  CASE WHEN d.current_location IS NULL OR o.pickup_location IS NULL THEN NULL
                       ELSE ROUND((ST_Distance(d.current_location, o.pickup_location) / 1000)::numeric, 1) END AS distance_km
           FROM orders o
           JOIN drivers d ON d.status = 'approved' AND NOT d.is_on_ride AND d.user_id IS DISTINCT FROM o.passenger_id
           LEFT JOIN tariffs t ON t.id = d.tariff_id
           WHERE o.id = $1
           ORDER BY d.is_online DESC, distance_km NULLS LAST, d.id LIMIT 50""", order_id)
    return rows_to_list(rows)


class AssignIn(BaseModel):
    driver_id: int


@router.post("/orders/{order_id}/assign")
async def assign_driver(order_id: int, body: AssignIn, admin=Depends(get_admin_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    """Qidiruvdagi (yoki haydovchi topilmagan) buyurtmaga haydovchini qo'lda biriktirish."""
    from app.socket_manager import sio
    async with conn.transaction():
        drv = await conn.fetchrow(
            """UPDATE drivers SET is_on_ride=true
               WHERE id=$1 AND status='approved' AND NOT is_on_ride
                 AND user_id IS DISTINCT FROM (SELECT passenger_id FROM orders WHERE id=$2)
               RETURNING *""", body.driver_id, order_id)
        if not drv:
            raise HTTPException(409, "Haydovchi band, tasdiqlanmagan yoki buyurtma egasining o'zi")
        row = await conn.fetchrow(
            """UPDATE orders SET driver_id=$1, status='accepted', accepted_at=NOW(), updated_at=NOW()
               WHERE id=$2 AND status IN ('searching','no_drivers') RETURNING *""", body.driver_id, order_id)
        if not row:
            raise HTTPException(409, "Buyurtma allaqachon qabul qilingan, yakunlangan yoki bekor qilingan")
    await close_offers(conn, order_id)  # boshqa haydovchilardagi taklif yopiladi, avtomatik qidiruv to'xtaydi

    await sio.emit("order_accepted", {"order_id": order_id, "driver": {
        "name": f"{drv['first_name']} {drv['last_name']}", "phone": drv["phone"], "car_model": drv["car_model"],
        "car_number": drv["car_number"], "car_color": drv["car_color"], "rating": float(drv["rating"] or 5)}},
        room=f"passenger:{row['passenger_id']}")
    push.client_taxi(row["passenger_id"], "order_accepted", order_id,
                     f"{drv['car_color']} {drv['car_model']} · {drv['car_number']} yo'lingizga chiqdi")
    # Haydovchi ilovasi "notification" hodisasida faol safarni qayta yuklaydi
    await sio.emit("notification", {"type": "order_assigned", "order_id": order_id}, room=f"driver:{drv['id']}")
    if drv["user_id"]:
        push.fire(drv["user_id"], {"type": "order_assigned", "order_id": order_id},
                  title="Sizga buyurtma biriktirildi", body=row["pickup_address"], app="driver", urgent=True)
    return await _order(conn, order_id)


# ---------------- Haydovchilar ----------------

@router.get("/drivers")
async def list_drivers(q: str | None = None, status: str | None = None, tariff_id: int | None = None,
                       online: bool | None = None, page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                       admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Haydovchilar: qidiruv (ism, telefon, raqam, login), holat/tarif/onlayn filtri, biriktirilgan transport."""
    w = _Where()
    if q and q.strip():
        w.add("""(d.first_name ILIKE '%' || {0} || '%' OR d.last_name ILIKE '%' || {0} || '%' OR d.phone ILIKE '%' || {0} || '%'
                 OR d.car_number ILIKE '%' || {0} || '%' OR d.driver_login ILIKE '%' || {0} || '%' OR d.id::text = {0})""",
              q.strip())
    if tariff_id == 0:
        w.add("d.tariff_id IS NULL")
    elif tariff_id:
        w.add("d.tariff_id = {}", tariff_id)
    if online is not None:
        w.add("d.is_online = {}", online)
    counts_rows = await conn.fetch(f"SELECT d.status, COUNT(*) AS n FROM drivers d {w.sql()} GROUP BY d.status", *w.args)
    counts = {r["status"]: r["n"] for r in counts_rows}
    counts["all"] = sum(counts.values())
    if status:
        w.add("d.status = {}", status)
    total = await conn.fetchval(f"SELECT COUNT(*) FROM drivers d {w.sql()}", *w.args)
    n = len(w.args)
    rows = await conn.fetch(
        f"""SELECT d.*, t.name AS tariff_name,
                   v.model AS vehicle_model, v.plate_number AS vehicle_plate, v.category AS vehicle_category,
                   v.photo_url AS vehicle_photo, v.seats AS vehicle_seats,
                   (SELECT COUNT(*) FROM orders o WHERE o.driver_id = d.id AND o.status = 'completed') AS completed_rides
            FROM drivers d LEFT JOIN tariffs t ON t.id = d.tariff_id LEFT JOIN vehicles v ON v.id = d.vehicle_id
            {w.sql()} ORDER BY d.is_online DESC, d.created_at DESC LIMIT ${n + 1} OFFSET ${n + 2}""",
        *w.args, limit, (page - 1) * limit)
    return {"drivers": rows_to_list(rows), "total": total, "page": page, "limit": limit, "counts": counts}


class DriverEdit(BaseModel):
    first_name: str | None = Field(None, min_length=1, max_length=100)
    last_name: str | None = Field(None, max_length=100)
    phone: str | None = Field(None, min_length=5, max_length=20)
    car_model: str | None = Field(None, min_length=1, max_length=100)
    car_color: str | None = Field(None, min_length=1, max_length=50)
    car_number: str | None = Field(None, min_length=2, max_length=20)
    car_year: int | None = Field(None, ge=1970, le=2100)
    tariff_id: int | None = None


@router.put("/drivers/{driver_id}")
async def edit_driver(driver_id: int, body: DriverEdit, admin=Depends(get_admin_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    data = body.model_dump(exclude_unset=True)
    for k in ("first_name", "phone", "car_model", "car_color", "car_number"):
        if k in data and data[k] is None:
            raise HTTPException(422, f"{k} bo'sh bo'lishi mumkin emas")
    if "last_name" in data:
        data["last_name"] = data["last_name"] or ""
    if data.get("car_number"):
        data["car_number"] = data["car_number"].strip().upper()
    if data.get("tariff_id") is not None and not await conn.fetchval("SELECT 1 FROM tariffs WHERE id=$1", data["tariff_id"]):
        raise HTTPException(404, "Tarif topilmadi")
    if not data:
        raise HTTPException(422, "O'zgarish yo'q")
    sets = ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(data))
    try:
        row = await conn.fetchrow(f"UPDATE drivers SET {sets}, updated_at = NOW() WHERE id = $1 RETURNING *",
                                  driver_id, *data.values())
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Bu davlat raqami boshqa haydovchida bor")
    if not row:
        raise HTTPException(404, "Haydovchi topilmadi")
    return row_to_dict(row)


@router.put("/drivers/{driver_id}/unblock")
async def unblock_driver(driver_id: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    done = await conn.fetchval("UPDATE drivers SET status='approved', updated_at=NOW() WHERE id=$1 RETURNING id", driver_id)
    if not done:
        raise HTTPException(404, "Haydovchi topilmadi")
    return {"success": True}


@router.get("/taxi-vehicles")
async def taxi_vehicles(q: str | None = None, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Taksiga biriktirsa bo'ladigan tasdiqlangan transportlar (yengil, miniven) va kimga biriktirilgani."""
    w = _Where()
    w.add("v.status = 'approved'")
    w.add("v.category = ANY({}::text[])", categories_for_service("taxi"))
    if q and q.strip():
        w.add("(v.model ILIKE '%' || {0} || '%' OR v.plate_number ILIKE '%' || {0} || '%' OR u.first_name ILIKE '%' || {0} || '%')",
              q.strip())
    rows = await conn.fetch(
        f"""SELECT v.id, v.category, v.model, v.color, v.year, v.seats, v.plate_number, v.photo_url,
                   TRIM(CONCAT(u.first_name, ' ', u.last_name)) AS owner_name, u.phone AS owner_phone,
                   d.id AS driver_id, TRIM(CONCAT(d.first_name, ' ', d.last_name)) AS driver_name
            FROM vehicles v JOIN users u ON u.id = v.owner_id LEFT JOIN drivers d ON d.vehicle_id = v.id
            {w.sql()} ORDER BY (d.id IS NULL) DESC, v.created_at DESC LIMIT 100""", *w.args)
    return rows_to_list(rows)


class VehicleAssign(BaseModel):
    vehicle_id: int | None = None


@router.put("/drivers/{driver_id}/vehicle")
async def assign_vehicle(driver_id: int, body: VehicleAssign, admin=Depends(get_admin_user),
                         conn: asyncpg.Connection = Depends(get_db)):
    """Haydovchiga transport biriktirish: model, rang, raqam, yil haydovchi kartasiga ko'chiriladi
    (mijoz ilovasida shular ko'rinadi). vehicle_id=null — biriktirishni olib tashlash (mashina ma'lumoti qoladi)."""
    if body.vehicle_id is None:
        row = await conn.fetchrow("UPDATE drivers SET vehicle_id=NULL, updated_at=NOW() WHERE id=$1 RETURNING *", driver_id)
        if not row:
            raise HTTPException(404, "Haydovchi topilmadi")
        return row_to_dict(row)
    v = await conn.fetchrow("SELECT * FROM vehicles WHERE id=$1", body.vehicle_id)
    if not v:
        raise HTTPException(404, "Transport topilmadi")
    if v["status"] != "approved":
        raise HTTPException(400, "Avval transportni tasdiqlang")
    if v["category"] not in categories_for_service("taxi"):
        raise HTTPException(400, "Bu turdagi transport taksiga to'g'ri kelmaydi")
    if not v["plate_number"]:
        raise HTTPException(400, "Transportning davlat raqami kiritilmagan")
    other = await conn.fetchval("SELECT TRIM(CONCAT(first_name, ' ', last_name)) FROM drivers WHERE vehicle_id=$1 AND id<>$2",
                                body.vehicle_id, driver_id)
    if other:
        raise HTTPException(409, f"Bu transport {other}ga biriktirilgan")
    try:
        row = await conn.fetchrow(
            """UPDATE drivers SET vehicle_id=$2, car_model=$3, car_color=COALESCE($4, car_color), car_number=$5,
                      car_year=COALESCE($6, car_year), updated_at=NOW()
               WHERE id=$1 RETURNING *""",
            driver_id, v["id"], v["model"], v["color"], v["plate_number"].strip().upper(), v["year"])
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "Bu davlat raqami boshqa haydovchida bor")
    if not row:
        raise HTTPException(404, "Haydovchi topilmadi")
    return row_to_dict(row)


@router.delete("/tariffs/{tariff_id}")
async def delete_tariff(tariff_id: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Tarifni o'chirish — faqat hech qayerda ishlatilmagan bo'lsa (aks holda o'chirib qo'yish taklif qilinadi)."""
    used = await conn.fetchrow(
        """SELECT (SELECT COUNT(*) FROM drivers WHERE tariff_id=$1) AS drivers,
                  (SELECT COUNT(*) FROM orders WHERE tariff_id=$1) AS orders""", tariff_id)
    if used["drivers"] or used["orders"]:
        raise HTTPException(409, f"Tarif ishlatilgan ({used['drivers']} haydovchi, {used['orders']} buyurtma) — "
                                 "o'chirish o'rniga nofaol qiling")
    if await conn.fetchval("SELECT COUNT(*) FROM tariffs WHERE is_active AND id<>$1", tariff_id) == 0:
        raise HTTPException(400, "Kamida bitta tarif faol bo'lishi kerak")
    done = await conn.fetchval("DELETE FROM tariffs WHERE id=$1 RETURNING id", tariff_id)
    if not done:
        raise HTTPException(404, "Tarif topilmadi")
    return {"success": True}
