"""Ijrochi balansi va buyurtma olish huquqi.

- Har bir ijrochida (taksi haydovchisi, yuk/texnika egasi) `users.balance` bor. Admin chekni ko'rib to'ldiradi.
- Har bir bajarilgan buyurtma uchun xizmat haqi yechiladi: taksi — `service_fees['taxi']`,
  yuk/texnika — transport turi bo'yicha (`service_fees[vehicles.category]`). Bir buyurtma — bir marta.
- Buyurtma olish uchun: tasdiqlangan mashina, tasdiqlanmagan (kutilayotgan/rad etilgan) hujjat yo'q
  va balans kamida bitta buyurtma haqiga yetadi.
- Taksi haydovchisi o'zi tanlaydi: har buyurtma uchun to'lash yoki muddatli paket (10/20/30 kun, `fee_plans`).
  Paket faol bo'lsa taksi buyurtmalari uchun xizmat haqi yechilmaydi va balans talab qilinmaydi.
"""
from decimal import Decimal

import asyncpg

from app.log import log

DEFAULT_FEE = Decimal("1000")
PACKAGE_CODES = {"taxi"}  # paket qaysi xizmat haqlarini qoplaydi


def money(v) -> str:
    return f"{int(Decimal(v or 0)):,}".replace(",", " ") + " so'm"


async def fee_for(conn: asyncpg.Connection, code: str | None) -> Decimal:
    if not code:
        return DEFAULT_FEE
    v = await conn.fetchval("SELECT amount FROM service_fees WHERE code=$1", code)
    return Decimal(v) if v is not None else DEFAULT_FEE


async def get_setting(conn: asyncpg.Connection, key: str, default: str = "") -> str:
    v = await conn.fetchval("SELECT value FROM app_settings WHERE key=$1", key)
    return v if v is not None else default


async def add_tx(conn: asyncpg.Connection, user_id: int, amount: Decimal, kind: str, *, ref_type: str | None = None,
                 ref_id: int | None = None, note: str | None = None, admin_tg: int | None = None) -> Decimal | None:
    """Balansni o'zgartiradi va harakatni yozadi (atomar). Takroriy xizmat haqi — None (yechilmaydi)."""
    async with conn.transaction():
        try:
            tx_id = await conn.fetchval(
                """INSERT INTO balance_tx(user_id, amount, kind, ref_type, ref_id, note, admin_tg)
                   VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id""",
                user_id, amount, kind, ref_type, ref_id, note, admin_tg)
        except asyncpg.UniqueViolationError:
            return None
        after = await conn.fetchval(
            "UPDATE users SET balance=balance+$2 WHERE id=$1 RETURNING balance", user_id, amount)
        await conn.execute("UPDATE balance_tx SET balance_after=$2 WHERE id=$1", tx_id, after)
    return after


async def active_package(conn: asyncpg.Connection, user_id: int | None, kind: str = "taxi") -> asyncpg.Record | None:
    """Hozir amaldagi paket (bir nechta ketma-ket olingan bo'lsa — eng oxirgi tugaydigani).
    kind: 'taxi' — haydovchi paketi, 'market' — do'kon egasi paketi."""
    if not user_id:
        return None
    return await conn.fetchrow(
        """SELECT * FROM fee_subscriptions WHERE user_id=$1 AND kind=$2 AND starts_at <= NOW() AND ends_at > NOW()
           ORDER BY ends_at DESC LIMIT 1""", user_id, kind)


async def package_end(conn: asyncpg.Connection, user_id: int, kind: str = "taxi"):
    """Foydalanuvchining eng kech tugaydigan (faol yoki navbatdagi) paketi tugash vaqti."""
    return await conn.fetchval(
        "SELECT MAX(ends_at) FROM fee_subscriptions WHERE user_id=$1 AND kind=$2 AND ends_at > NOW()", user_id, kind)


async def buy_package(conn: asyncpg.Connection, user_id: int, plan_id: int, kind: str = "taxi") -> asyncpg.Record:
    """Balansdan paket sotib olish. Faol paket bo'lsa — yangisi u tugagach boshlanadi (muddat uzayadi)."""
    from datetime import datetime, timedelta, timezone
    plan = await conn.fetchrow("SELECT * FROM fee_plans WHERE id=$1 AND is_active AND kind=$2", plan_id, kind)
    if not plan:
        raise ValueError("Paket topilmadi")
    price = Decimal(plan["price"])
    async with conn.transaction():
        # Bir vaqtda ikki marta bosilsa ham balans manfiy bo'lmasin
        bal = await conn.fetchval("SELECT balance FROM users WHERE id=$1 FOR UPDATE", user_id)
        if Decimal(bal or 0) < price:
            raise ValueError(f"Balans yetarli emas: {money(bal)}. Paket narxi {money(price)}")
        start = await package_end(conn, user_id, kind) or datetime.now(timezone.utc)
        sub = await conn.fetchrow(
            """INSERT INTO fee_subscriptions(user_id, plan_id, days, price, starts_at, ends_at, kind)
               VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *""",
            user_id, plan_id, plan["days"], price, start, start + timedelta(days=plan["days"]), kind)
        after = await add_tx(conn, user_id, -price, "package", ref_type="package", ref_id=sub["id"],
                             note=f"{plan['days']} kunlik {'do‘kon ' if kind == 'market' else ''}paket")
    from app.socket_manager import sio
    await sio.emit("balance_changed", {"balance": float(after or 0), "delta": float(-price)}, room=f"user:{user_id}")
    return sub


async def charge_order_fee(conn: asyncpg.Connection, user_id: int | None, code: str, ref_type: str, ref_id: int,
                           title: str) -> None:
    """Bajarilgan buyurtma uchun xizmat haqini yechadi va ijrochiga xabar beradi. Xato asosiy oqimni to'xtatmaydi."""
    if not user_id:
        return
    try:
        if code in PACKAGE_CODES and await active_package(conn, user_id):
            return  # paket faol — xizmat haqi yechilmaydi
        fee = await fee_for(conn, code)
        if fee <= 0:
            return
        after = await add_tx(conn, user_id, -fee, "fee", ref_type=ref_type, ref_id=ref_id, note=title)
        if after is None:
            return
        from app.socket_manager import sio
        await sio.emit("balance_changed", {"balance": float(after), "delta": float(-fee)}, room=f"user:{user_id}")
        if after < fee:
            from app.services.notify import notify
            await notify(user_id, "balance_low", "💳 Balans kam qoldi",
                         f"Balansingiz: {money(after)}. Yangi buyurtmalar olish uchun balansni to'ldiring.",
                         {"balance": float(after)}, event="balance_low")
    except Exception as e:  # pragma: no cover
        log.warning(f"[balance] fee {ref_type}:{ref_id}: {e}")


async def taxi_vehicle(conn: asyncpg.Connection, driver: asyncpg.Record | dict) -> asyncpg.Record | None:
    """Haydovchining tasdiqlangan taksi mashinasi: admin biriktirgani yoki o'zi qo'shib tasdiqlangani."""
    from app.services.taxi_driver import TAXI_CATEGORIES
    if driver.get("vehicle_id"):
        v = await conn.fetchrow("SELECT * FROM vehicles WHERE id=$1 AND status='approved'", driver["vehicle_id"])
        if v:
            return v
    if driver.get("user_id"):
        return await conn.fetchrow(
            """SELECT * FROM vehicles WHERE owner_id=$1 AND status='approved' AND category = ANY($2::text[])
               ORDER BY updated_at DESC LIMIT 1""", driver["user_id"], TAXI_CATEGORIES)
    return None


async def provider_blockers(conn: asyncpg.Connection, user_id: int | None, fee_code: str,
                            vehicle_ok: bool) -> list[str]:
    """Buyurtma olishga to'sqinliklar (bo'sh ro'yxat — hammasi joyida)."""
    out: list[str] = []
    if not vehicle_ok:
        out.append("Mashinangiz qo'shilmagan yoki hali tasdiqlanmagan")
    if not user_id:
        return out
    bad_docs = await conn.fetchval(
        "SELECT COUNT(*) FROM user_documents WHERE user_id=$1 AND status <> 'approved'", user_id)
    if bad_docs:
        out.append("Hujjatlaringiz hali tasdiqlanmagan")
    if fee_code in PACKAGE_CODES and await active_package(conn, user_id):
        return out
    fee = await fee_for(conn, fee_code)
    bal = Decimal(await conn.fetchval("SELECT balance FROM users WHERE id=$1", user_id) or 0)
    if bal < fee:
        out.append(f"Balansingiz yetarli emas: {money(bal)} (bir buyurtma uchun {money(fee)}). Balansni to'ldiring")
    return out


async def taxi_blockers(conn: asyncpg.Connection, driver: asyncpg.Record | dict) -> list[str]:
    driver = dict(driver)
    if not driver.get("user_id"):
        driver["user_id"] = await conn.fetchval("SELECT id FROM users WHERE telegram_id=$1", driver["telegram_id"])
    vehicle = await taxi_vehicle(conn, driver)
    return await provider_blockers(conn, driver["user_id"], "taxi", vehicle is not None)
