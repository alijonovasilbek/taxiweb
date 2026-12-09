"""Admin servisni o'chirsa (service_types.is_active=false): mijozlar ko'rmaydi, yangi buyurtma/so'rov ochilmaydi,
ijrochilar onlayn bo'la olmaydi va qabul qila olmaydi. Boshlangan safarlar yakunlanadi."""
import asyncpg
from fastapi import HTTPException

NAMES = {"taxi": "Taksi", "carpool": "Po'putchi", "cargo": "Yuk tashish", "equipment": "Maxsus texnika"}


async def is_enabled(conn: asyncpg.Connection, code: str) -> bool:
    # Katalogda yo'q kod — cheklanmaydi
    return await conn.fetchval("SELECT is_active FROM service_types WHERE code=$1", code) is not False


async def disabled_codes(conn: asyncpg.Connection) -> set[str]:
    return {r["code"] for r in await conn.fetch("SELECT code FROM service_types WHERE is_active IS FALSE")}


def stopped_text(code: str) -> str:
    return f"{NAMES.get(code, 'Bu')} xizmati vaqtincha to'xtatilgan"


async def ensure_enabled(conn: asyncpg.Connection, code: str) -> None:
    if not await is_enabled(conn, code):
        raise HTTPException(503, stopped_text(code))


async def stop_taxi(conn: asyncpg.Connection) -> dict:
    """Taksi o'chirildi: qidiruvdagi buyurtmalar bekor, bo'sh haydovchilar oflayn."""
    from app.services import push
    from app.services.order_service import close_offers
    from app.socket_manager import sio
    reason = "Taksi xizmati vaqtincha to'xtatildi"
    rows = await conn.fetch(
        """UPDATE orders SET status='cancelled', cancelled_at=NOW(), cancel_reason=$1, cancel_reason_code='admin',
                  cancelled_by='admin', updated_at=NOW()
           WHERE status='searching' RETURNING id, passenger_id""", reason)
    for r in rows:
        await close_offers(conn, r["id"])
        await sio.emit("order_cancelled", {"order_id": r["id"], "reason": reason, "cancelled_by": "admin"},
                       room=f"passenger:{r['passenger_id']}")
        push.client_taxi(r["passenger_id"], "order_cancelled", r["id"], reason)
    offline = await conn.fetchval(
        "WITH u AS (UPDATE drivers SET is_online=false WHERE is_online AND NOT COALESCE(is_on_ride,false) RETURNING 1) "
        "SELECT COUNT(*) FROM u")
    return {"cancelled_orders": len(rows), "drivers_offline": offline}
