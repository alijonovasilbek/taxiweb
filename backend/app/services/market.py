"""Chortoq Market — umumiy mantiq: buyurtma holatlari, yetkazish narxi, xizmat haqlari, bildirishnomalar.

Holatlar (`market_orders.status`):
  pending    — do'kon javobini kutmoqda (muddat: `market_confirm_min`)
  changed    — do'kon narx/sonni o'zgartirdi, mijoz roziligini kutmoqda (muddat ham shu)
  confirmed  — do'kon qabul qildi, tayyorlamoqda
  ready      — tayyor: mijoz olib ketadi yoki kuryer olib ketadi
  delivering — kuryer mahsulotni oldi, yo'lda
  completed  — mijoz oldi (4 xonali kod bilan tasdiqlanadi)
  cancelled  — bekor qilindi (cancelled_by: client | merchant | courier | system | admin)

Yetkazish: 'pickup' (mijoz o'zi), 'platform' (platforma kuryeri — transporti tasdiqlangan ijrochilar),
'own' (do'konning o'z kuryeri). Platforma kuryeri do'kon tasdiqlagach (confirmed/ready) buyurtmani oladi.
"""
import math
import secrets
from decimal import ROUND_HALF_UP, Decimal

import asyncpg

from app.log import log
from app.services.balance import add_tx, get_setting, money

from app.catalog import VEHICLE_CATEGORIES

# Yetkaza oladigan transport: yo'lovchi yoki yuk tashiydiganlar (maxsus texnika — yo'q)
DELIVERY_CATEGORIES = [c for c, v in VEHICLE_CATEGORIES.items() if set(v["services"]) & {"taxi", "carpool", "cargo"}]
COURIER_BUSY_LIMIT = 3  # bir kuryerda bir vaqtda nechta yetkazish
ACTIVE = ("pending", "changed", "confirmed", "ready", "delivering")
STATUS_NAMES = {
    "pending": "Do'kon javobini kutmoqda", "changed": "Do'kon o'zgartirish kiritdi", "confirmed": "Tayyorlanmoqda",
    "ready": "Tayyor", "delivering": "Yo'lda", "completed": "Yakunlandi", "cancelled": "Bekor qilindi",
}
DELIVERY_NAMES = {"pickup": "O'zi olib ketadi", "platform": "Kuryer yetkazadi", "own": "Do'kon yetkazadi"}
# Kim qaysi holatda bekor qila oladi
CLIENT_CANCEL = ("pending", "changed", "confirmed")
MERCHANT_CANCEL = ("pending", "changed", "confirmed", "ready")


def new_code() -> str:
    return f"{secrets.randbelow(10000):04d}"


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def road_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Yo'l masofasi taxmini (to'g'ri chiziq × 1.3) — tashqi servisga bog'liq bo'lmasin."""
    return round(haversine_km(lat1, lng1, lat2, lng2) * 1.3, 2)


async def setting_num(conn: asyncpg.Connection, key: str, default: str) -> Decimal:
    try:
        return Decimal(await get_setting(conn, key, default))
    except Exception:
        return Decimal(default)


async def market_settings(conn: asyncpg.Connection) -> dict:
    return {
        "fee_percent": float(await setting_num(conn, "market_fee_percent", "3")),
        "delivery_base": float(await setting_num(conn, "market_delivery_base", "7000")),
        "delivery_per_km": float(await setting_num(conn, "market_delivery_per_km", "1500")),
        "confirm_min": int(await setting_num(conn, "market_confirm_min", "15")),
        "radius_km": float(await setting_num(conn, "market_radius_km", "30")),
        "auto_enabled": await get_setting(conn, "auto_enabled", "1") != "0",
        "courier_fee": float(await conn.fetchval("SELECT amount FROM service_fees WHERE code='market_delivery'") or 0),
    }


async def delivery_fee(conn: asyncpg.Connection, merchant: asyncpg.Record | dict, delivery_type: str,
                       lat: float | None, lng: float | None) -> tuple[Decimal, float | None]:
    """(yetkazish narxi, masofa km). Platforma: asosiy narx + km uchun, 500 so'mga yaxlitlanadi."""
    if delivery_type == "pickup" or lat is None or lng is None:
        return Decimal(0), None
    km = road_km(merchant["lat"], merchant["lng"], lat, lng)
    if delivery_type == "own":
        return Decimal(merchant["own_delivery_fee"] or 0), km
    base = await setting_num(conn, "market_delivery_base", "7000")
    per_km = await setting_num(conn, "market_delivery_per_km", "1500")
    raw = base + per_km * Decimal(str(max(0.0, km - 1)))
    return (raw / 500).quantize(Decimal(1), rounding=ROUND_HALF_UP) * 500, km


async def staff_ids(conn: asyncpg.Connection, merchant_id: int) -> list[int]:
    rows = await conn.fetch(
        """SELECT owner_id AS uid FROM merchants WHERE id=$1
           UNION SELECT user_id FROM merchant_staff WHERE merchant_id=$1""", merchant_id)
    return [r["uid"] for r in rows]


async def my_role(conn: asyncpg.Connection, merchant_id: int, user_id: int) -> str | None:
    """'owner' | 'staff' | None — foydalanuvchining do'kondagi huquqi."""
    if await conn.fetchval("SELECT 1 FROM merchants WHERE id=$1 AND owner_id=$2", merchant_id, user_id):
        return "owner"
    return await conn.fetchval("SELECT role FROM merchant_staff WHERE merchant_id=$1 AND user_id=$2",
                               merchant_id, user_id)


async def add_event(conn: asyncpg.Connection, order_id: int, status: str, actor: str, note: str | None = None) -> None:
    await conn.execute("INSERT INTO market_order_events(order_id, status, actor, note) VALUES($1,$2,$3,$4)",
                       order_id, status, actor, (note or None) and note[:300])


async def set_status(conn: asyncpg.Connection, order_id: int, new: str, actor: str, *, allowed: tuple[str, ...],
                     note: str | None = None, extra_sql: str = "", extra_args: tuple = ()) -> asyncpg.Record | None:
    """Holatni atomar o'zgartiradi (faqat `allowed` holatlardan). Mos kelmasa — None."""
    ts = {"confirmed": "confirmed_at", "ready": "ready_at", "delivering": "picked_at", "completed": "completed_at"}
    ts_sql = f", {ts[new]}=NOW()" if new in ts else ""
    n = len(extra_args)
    row = await conn.fetchrow(
        f"""UPDATE market_orders SET status=${n + 2}, updated_at=NOW(){ts_sql}{extra_sql}
            WHERE id=${n + 1} AND status = ANY(${n + 3}::text[]) RETURNING *""",
        *extra_args, order_id, new, list(allowed))
    if row:
        await add_event(conn, order_id, new, actor, note)
    return row


async def recalc_totals(conn: asyncpg.Connection, order_id: int) -> asyncpg.Record:
    return await conn.fetchrow(
        """UPDATE market_orders o SET
               items_total = COALESCE((SELECT SUM(price*qty) FROM market_order_items WHERE order_id=o.id), 0),
               total = COALESCE((SELECT SUM(price*qty) FROM market_order_items WHERE order_id=o.id), 0) + o.delivery_fee
           WHERE id=$1 RETURNING *""", order_id)


async def charge_fees(conn: asyncpg.Connection, order: asyncpg.Record) -> None:
    """Yakunlangan buyurtma: do'kon egasidan foiz, platforma kuryeridan xizmat haqi. Bir marta (unikal indeks)."""
    try:
        owner = await conn.fetchval("SELECT owner_id FROM merchants WHERE id=$1", order["merchant_id"])
        from app.services.balance import active_package
        # Do'kon paketi faol bo'lsa — foiz yechilmaydi
        pct = Decimal(0) if await active_package(conn, owner, kind="market") else \
            await setting_num(conn, "market_fee_percent", "3")
        fee = (Decimal(order["items_total"]) * pct / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        from app.socket_manager import sio
        if owner and fee > 0:
            after = await add_tx(conn, owner, -fee, "fee", ref_type="market_shop", ref_id=order["id"],
                                 note=f"Market #{order['id']} — {pct}%")
            if after is not None:
                await sio.emit("balance_changed", {"balance": float(after), "delta": float(-fee)}, room=f"user:{owner}")
        if order["delivery_type"] == "platform" and order["courier_id"]:
            from app.services.balance import charge_order_fee
            await charge_order_fee(conn, order["courier_id"], "market_delivery", "market_courier", order["id"],
                                   f"Market yetkazish #{order['id']}")
    except Exception as e:  # pragma: no cover
        log.warning(f"[market] fee #{order['id']}: {e}")


async def courier_blockers(conn: asyncpg.Connection, user_id: int) -> list[str]:
    from app.services.balance import provider_blockers
    has_vehicle = bool(await conn.fetchval(
        "SELECT 1 FROM vehicles WHERE owner_id=$1 AND status='approved' AND category = ANY($2::text[]) LIMIT 1",
        user_id, DELIVERY_CATEGORIES))
    return await provider_blockers(conn, user_id, "market_delivery", has_vehicle)


# ── Bildirishnomalar ─────────────────────────────────────────────────────────

def order_short(o: asyncpg.Record | dict, shop: str = "") -> str:
    lines = [f"🛍 {shop}" if shop else "", f"💰 {money(o['total'])} · {DELIVERY_NAMES.get(o['delivery_type'], '')}"]
    if o.get("address") and o["delivery_type"] != "pickup":
        lines.append(f"📍 {o['address']}")
    return "\n".join(x for x in lines if x)


async def emit_update(conn: asyncpg.Connection, order: asyncpg.Record) -> None:
    """Hamma tomonga real vaqtda: mijoz, do'kon xodimlari, kuryer, admin."""
    from app.socket_manager import sio
    payload = {"id": order["id"], "status": order["status"], "merchant_id": order["merchant_id"],
               "courier_id": order["courier_id"]}
    users = {order["client_id"], order["courier_id"], *await staff_ids(conn, order["merchant_id"])}
    for uid in {u for u in users if u}:
        await sio.emit("market_order", payload, room=f"user:{uid}")
    await sio.emit("market_order", payload, room="admin")


async def notify_merchant(conn: asyncpg.Connection, order: asyncpg.Record, title: str, text: str,
                          telegram: bool = True) -> None:
    from app.services.notify import notify
    for uid in await staff_ids(conn, order["merchant_id"]):
        await notify(uid, "market_merchant", title, text, {"market_order_id": order["id"]},
                     event="market_merchant", link=f"/merchant/orders/{order['id']}", telegram=telegram)


async def send_merchant_bot_card(conn: asyncpg.Connection, order: asyncpg.Record, text: str) -> None:
    """Yangi bron — do'kon xodimlariga Telegram'da tasdiqlash/rad etish tugmalari bilan (bot ishlasa)."""
    from app.services.notification_service import _bot
    if not _bot:
        return
    from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo
    from app.config import settings
    from app.services.bot_retry import with_retry
    from app.tasks import spawn
    rows = [[InlineKeyboardButton(text="✅ Tasdiqlash", callback_data=f"mk:c:{order['id']}"),
             InlineKeyboardButton(text="❌ Rad etish", callback_data=f"mk:r:{order['id']}")]]
    base = settings.passenger_app_url.rstrip("/")
    if base.startswith("https://"):
        rows.append([InlineKeyboardButton(text="🏪 Kabinetda ochish",
                                          web_app=WebAppInfo(url=f"{base}/merchant/orders/{order['id']}"))])
    kb = InlineKeyboardMarkup(inline_keyboard=rows)
    tg_ids = await conn.fetch("SELECT telegram_id FROM users WHERE id = ANY($1::int[]) AND telegram_id IS NOT NULL",
                              await staff_ids(conn, order["merchant_id"]))
    for r in tg_ids:
        tid = r["telegram_id"]
        spawn(with_retry(lambda tid=tid: _bot.send_message(tid, text, reply_markup=kb), label="market_card"),
              name="market_card")


async def bot_answer(tg_id: int, data: str) -> str:
    """Bot tugmasi: 'mk:c:<id>' — tasdiqlash, 'mk:r:<id>' — rad etish. Javob matni qaytadi."""
    from app.database import pool
    from app.routers.market import ConfirmIn, merchant_confirm, merchant_reject
    from fastapi import HTTPException
    try:
        _, action, oid = data.split(":")
        oid = int(oid)
    except ValueError:
        return "Noto'g'ri so'rov"
    async with pool.acquire() as conn:
        uid = await conn.fetchval("SELECT id FROM users WHERE telegram_id=$1 AND NOT is_blocked", tg_id)
        o = await conn.fetchrow("SELECT * FROM market_orders WHERE id=$1", oid)
        if not uid or not o or not await my_role(conn, o["merchant_id"], uid):
            return "Bu bron sizga tegishli emas"
        try:
            if action == "c":
                await merchant_confirm(conn, o, ConfirmIn())
                return f"✅ #{oid} tasdiqlandi. Mahsulotni tayyorlang."
            await merchant_reject(conn, o, "Do'kon rad etdi")
            return f"❌ #{oid} rad etildi."
        except HTTPException as e:
            return f"#{oid}: {e.detail}"


async def notify_client(order: asyncpg.Record, title: str, text: str) -> None:
    from app.services.notify import notify
    await notify(order["client_id"], "market_order", title, text, {"market_order_id": order["id"]},
                 event="market_client", link=f"/market/orders/{order['id']}")


async def notify_couriers(conn: asyncpg.Connection, order: asyncpg.Record, shop: asyncpg.Record) -> int:
    """Do'kon yaqinidagi onlayn ijrochilarga yangi yetkazish haqida xabar (10 km, eng yaqin 15 tasi)."""
    from app.services.notify import notify
    rows = await conn.fetch(
        """WITH pt AS (SELECT ST_MakePoint($2::float8, $1::float8)::geography AS g)
           SELECT u.id FROM users u, pt
           WHERE NOT u.is_blocked AND u.id <> $3
             AND EXISTS(SELECT 1 FROM vehicles v WHERE v.owner_id=u.id AND v.status='approved'
                        AND v.category = ANY($4::text[]))
             AND (EXISTS(SELECT 1 FROM drivers d WHERE d.user_id=u.id AND d.is_online AND NOT d.is_on_ride
                         AND ST_DWithin(d.current_location, pt.g, 10000))
                  OR (u.last_location IS NOT NULL AND ST_DWithin(u.last_location, pt.g, 10000)))
           LIMIT 15""", shop["lat"], shop["lng"], order["client_id"], DELIVERY_CATEGORIES)
    text = f"🛍 {shop['name']} → {order['address'] or ''}\n💰 Yetkazish: {money(order['delivery_fee'])}"
    if order.get("distance_km"):
        text += f" · {order['distance_km']} km"
    for r in rows:
        await notify(r["id"], "market_delivery", "📦 Yangi yetkazish", text,
                     {"market_order_id": order["id"], "status": "new"},
                     event="market_delivery", link="/deliveries", telegram=False)
    return len(rows)


# ── Fon xizmati ──────────────────────────────────────────────────────────────

async def expire_orders() -> None:
    """Javobsiz bronlar: do'kon yoki mijoz belgilangan vaqtda javob bermasa — bekor; tayyor turgan, lekin kuryer
    olmagan yetkazishlar haqida do'konga bir marta eslatma; 24 soatda olib ketilmaganlar — bekor."""
    from app.database import pool
    async with pool.acquire() as conn:
        mins = int(await setting_num(conn, "market_confirm_min", "15"))
        expired = await conn.fetch(
            f"""UPDATE market_orders SET status='cancelled', cancelled_by='system', updated_at=NOW(),
                       cancel_reason = CASE status WHEN 'pending' THEN 'Do''kon vaqtida javob bermadi'
                                       ELSE 'Mijoz o''zgarishlarga vaqtida javob bermadi' END
                WHERE status IN ('pending','changed') AND updated_at < NOW() - make_interval(mins => $1)
                RETURNING *""", mins)
        stale = await conn.fetch(
            """UPDATE market_orders SET status='cancelled', cancelled_by='system', updated_at=NOW(),
                      cancel_reason='24 soat ichida olib ketilmadi'
               WHERE status IN ('confirmed','ready') AND courier_id IS NULL AND updated_at < NOW() - INTERVAL '24 hours'
               RETURNING *""")
        waiting = await conn.fetch(
            """UPDATE market_orders SET notified_courier_wait=true
               WHERE status IN ('confirmed','ready') AND delivery_type='platform' AND courier_id IS NULL
                 AND NOT notified_courier_wait AND confirmed_at < NOW() - INTERVAL '20 minutes'
               RETURNING *""")
        for o in [*expired, *stale]:
            await add_event(conn, o["id"], "cancelled", "system", o["cancel_reason"])
            await emit_update(conn, o)
            await notify_client(o, "❌ Bron bekor qilindi", f"Market #{o['id']}: {o['cancel_reason']}")
            await notify_merchant(conn, o, "❌ Bron bekor qilindi", f"#{o['id']}: {o['cancel_reason']}")
        for o in waiting:
            await notify_merchant(conn, o, "⏳ Kuryer topilmayapti",
                                  f"#{o['id']}: 20 daqiqada kuryer olmadi. O'zingiz yetkazishingiz yoki mijoz bilan "
                                  "bog'lanishingiz mumkin.")
    if expired or stale:
        log.info(f"[market] bekor qilingan bronlar: {len(expired) + len(stale)}")
