import asyncio
import asyncpg
from app.log import log
from app.services.matching_service import find_drivers_expanding
from app.services.bot_retry import with_retry
from app.services.notification_service import send_to_passenger

async def create_order(conn: asyncpg.Connection, passenger_id: int, pickup: dict, dropoff: dict,
                       distance_km: float, duration_min: int, price: float, payment_method: str,
                       tariff: dict | None = None, comment: str | None = None) -> dict:
    row = await conn.fetchrow(
        """INSERT INTO orders(
               passenger_id, pickup_address, pickup_lat, pickup_lng, pickup_location,
               dropoff_address, dropoff_lat, dropoff_lng, dropoff_location,
               distance_km, duration_min, estimated_price, payment_method, status, tariff_id, comment
           ) VALUES(
               $1, $2, $3, $4, ST_MakePoint($5, $6)::geography,
               $7, $8, $9, ST_MakePoint($10, $11)::geography,
               $12, $13, $14, $15, 'searching', $16, $17
           ) RETURNING *""",
        passenger_id,
        pickup["address"], pickup["lat"], pickup["lng"],
        pickup["lng"], pickup["lat"],
        dropoff["address"], dropoff["lat"], dropoff["lng"],
        dropoff["lng"], dropoff["lat"],
        distance_km, duration_min, price, payment_method, tariff["id"] if tariff else None,
        (comment or "").strip() or None,
    )
    order = dict(row)
    from app.tasks import spawn
    spawn(_dispatch(conn, order), name=f"dispatch:{order['id']}")
    return order


# Har bir buyurtma uchun "joriy haydovchi javob berdi / buyurtma o'zgardi" signali (bitta jarayon ichida)
_offer_events: dict[int, asyncio.Event] = {}


def _wake(order_id: int) -> None:
    ev = _offer_events.get(order_id)
    if ev:
        ev.set()


def _order_payload(order: dict, passenger) -> dict:
    from app.config import settings
    return {
        "order_id": order["id"],
        "pickup": {"address": order["pickup_address"], "lat": float(order["pickup_lat"]), "lng": float(order["pickup_lng"])},
        "dropoff": {"address": order["dropoff_address"], "lat": float(order["dropoff_lat"]), "lng": float(order["dropoff_lng"])},
        "distance_km": float(order["distance_km"] or 0),
        "duration_min": order["duration_min"] or 0,
        "price": float(order["estimated_price"]),
        "payment_method": order.get("payment_method") or "cash",
        "passenger_rating": float(passenger["rating"]) if passenger else 5.0,
        "timeout": settings.offer_timeout_sec,
        "comment": order.get("comment") or "",
    }


async def _dispatch(conn: asyncpg.Connection, order: dict):
    """Buyurtmani yaqin haydovchilarga KETMA-KET taklif qiladi (PLAN-ANDROID B7).

    Eng yaqiniga `offer_timeout_sec` soniya; rad etsa yoki javob bermasa — keyingisiga. Shunda ilovadagi
    to'liq ekranli "qo'ng'iroq" hammani birdan bezovta qilmaydi va qabul qilish poygasi bo'lmaydi.
    """
    from app.config import settings
    from app.database import pool
    from app.services import push
    from app.socket_manager import sio

    await asyncio.sleep(0)
    order_id = order["id"]
    async with pool.acquire() as c:
        tariff = await c.fetchrow("SELECT name, level, seats FROM tariffs WHERE id=$1", order["tariff_id"])             if order.get("tariff_id") else None
        drivers = await find_drivers_expanding(
            c, order["pickup_lat"], order["pickup_lng"], order["passenger_id"],
            tariff["level"] if tariff else 1, tariff["seats"] if tariff else 1)
        passenger = await c.fetchrow("SELECT * FROM users WHERE id=$1", order["passenger_id"])
    order_data = {**_order_payload(order, passenger), "tariff_name": tariff["name"] if tariff else None}
    ev = _offer_events.setdefault(order_id, asyncio.Event())
    try:
        for driver in drivers[: settings.max_offer_drivers]:
            async with pool.acquire() as c:
                if await c.fetchval("SELECT status FROM orders WHERE id=$1", order_id) != "searching":
                    return
                # Mashinasi/hujjatlari tasdiqlanmagan yoki balansi yetmaydigan haydovchiga taklif yuborilmaydi
                from app.services.balance import taxi_blockers
                drow = await c.fetchrow("SELECT * FROM drivers WHERE id=$1", driver["id"])
                if not drow or await taxi_blockers(c, drow):
                    continue
                offered = await c.fetchval(
                    """INSERT INTO order_offers(order_id, driver_id, distance_km)
                       SELECT $1, d.id, $3 FROM drivers d
                       WHERE d.id=$2 AND d.is_online AND NOT d.is_on_ride AND d.status='approved'
                       ON CONFLICT (order_id, driver_id) DO NOTHING RETURNING id""",
                    order_id, driver["id"], round(float(driver["distance_km"] or 0), 2),
                )
                user_id = await c.fetchval("SELECT user_id FROM drivers WHERE id=$1", driver["id"])
            if not offered:
                continue  # shu orada band bo'ldi yoki oflayn
            ev.clear()
            payload = {**order_data, "distance_to_pickup_km": round(float(driver["distance_km"] or 0), 2)}
            await sio.emit("new_order", payload, room=f"driver:{driver['id']}")
            if user_id:
                push.fire(user_id, {"type": "new_order", **payload}, urgent=True, ttl=settings.offer_timeout_sec,
                          app="driver")
            from app.tasks import spawn
            spawn(_notify_driver_bot(driver, order_data), name="notify_driver_bot")
            try:
                await asyncio.wait_for(ev.wait(), settings.offer_timeout_sec)
            except asyncio.TimeoutError:
                pass
            async with pool.acquire() as c:
                expired = await c.fetchval(
                    """UPDATE order_offers SET status='expired', answered_at=NOW()
                       WHERE order_id=$1 AND driver_id=$2 AND status='offered' RETURNING id""",
                    order_id, driver["id"])
            if expired:
                await sio.emit("new_order_timeout", {"order_id": order_id}, room=f"driver:{driver['id']}")
        async with pool.acquire() as c:
            changed = await c.fetchval(
                "UPDATE orders SET status='no_drivers' WHERE id=$1 AND status='searching' RETURNING id", order_id)
        if changed:
            await sio.emit("no_drivers_found", {"order_id": order_id}, room=f"passenger:{order['passenger_id']}")
            push.client_taxi(order["passenger_id"], "no_drivers_found", order_id)
    finally:
        _offer_events.pop(order_id, None)


async def reject_offer(conn: asyncpg.Connection, order_id: int, driver_id: int) -> bool:
    """Haydovchi rad etdi — darhol keyingi haydovchiga o'tiladi."""
    done = await conn.fetchval(
        """UPDATE order_offers SET status='rejected', answered_at=NOW()
           WHERE order_id=$1 AND driver_id=$2 AND status='offered' RETURNING id""", order_id, driver_id)
    if done:
        _wake(order_id)
    return bool(done)


async def close_offers(conn: asyncpg.Connection, order_id: int) -> None:
    """Buyurtma bekor qilindi — ochiq taklif ekrani haydovchida yopilsin."""
    from app.socket_manager import sio
    rows = await conn.fetch(
        """UPDATE order_offers SET status='cancelled', answered_at=NOW()
           WHERE order_id=$1 AND status='offered' RETURNING driver_id""", order_id)
    for r in rows:
        await sio.emit("new_order_timeout", {"order_id": order_id}, room=f"driver:{r['driver_id']}")
    _wake(order_id)


async def _notify_driver_bot(driver: dict, order_data: dict):
    from app.services.notification_service import _bot
    from app.config import settings
    if not _bot:
        return
    try:
        pickup = order_data["pickup"]["address"]
        dropoff = order_data["dropoff"]["address"]
        dist = order_data["distance_km"]
        price = int(order_data["price"])
        text = (
            f"🚖 Yangi buyurtma!\n\n"
            f"📍 {pickup}\n"
            f"🏁 {dropoff}\n\n"
            f"📏 {dist} km · 💰 {price:,} so'm\n\n"
            + (f"💬 {order_data['comment']}\n\n" if order_data.get("comment") else "")
            + "Qabul qilish uchun ilovani oching 👇"
        )
        from aiogram.types import InlineKeyboardMarkup, InlineKeyboardButton
        kb = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text="Ilovani ochish", url=settings.driver_app_url)
        ]])
        await with_retry(
            lambda: _bot.send_message(driver["telegram_id"], text, reply_markup=kb),
            label="notify_driver_bot",
        )
    except Exception as e:
        log.warning(f"[bot] driver notify error: {e}")


async def accept_order(conn: asyncpg.Connection, order_id: int, driver_id: int):
    from app.socket_manager import sio
    from app.services.balance import taxi_blockers
    me = await conn.fetchrow("SELECT * FROM drivers WHERE id=$1", driver_id)
    if me:
        blockers = await taxi_blockers(conn, me)
        if blockers:
            raise ValueError("; ".join(blockers))
    async with conn.transaction():
        # Haydovchi tasdiqlangan, onlayn va bo'sh bo'lishi shart; band qilish ham shu yerda (qulf bilan)
        drv = await conn.fetchrow(
            """UPDATE drivers SET is_on_ride=true
               WHERE id=$1 AND status='approved' AND is_online AND NOT is_on_ride RETURNING id""", driver_id)
        if not drv:
            raise ValueError("Siz hozir buyurtma qabul qila olmaysiz (oflayn yoki band)")
        # Faqat shu haydovchiga taklif qilingan va muddati o'tmagan buyurtmani qabul qilish mumkin
        offer = await conn.fetchval(
            """UPDATE order_offers SET status='accepted', answered_at=NOW()
               WHERE order_id=$1 AND driver_id=$2 AND status='offered' RETURNING id""", order_id, driver_id)
        if not offer:
            raise ValueError("Bu buyurtma sizga taklif qilinmagan yoki muddati o'tgan")
        # Atomar: faqat birinchi qabul qilgan haydovchi oladi
        row = await conn.fetchrow(
            """UPDATE orders SET driver_id=$1, status='accepted', accepted_at=NOW()
               WHERE id=$2 AND status='searching' AND passenger_id <> COALESCE(
                   (SELECT user_id FROM drivers WHERE id=$1), -1)
               RETURNING *""", driver_id, order_id)
        if not row:
            raise ValueError("Bu buyurtma boshqa haydovchiga o'tib ketdi yoki bekor qilindi")  # tranzaksiya bekor → haydovchi band qilinmaydi
    _wake(order_id)

    driver = await conn.fetchrow("SELECT * FROM drivers WHERE id=$1", driver_id)
    await sio.emit(
        "order_accepted",
        {
            "order_id": order_id,
            "driver": {
                "name": f"{driver['first_name']} {driver['last_name']}",
                "phone": driver["phone"],
                "car_model": driver["car_model"],
                "car_number": driver["car_number"],
                "car_color": driver["car_color"],
                "rating": float(driver["rating"]),
            },
        },
        room=f"passenger:{row['passenger_id']}",
    )
    await send_to_passenger(row["passenger_id"], f"Haydovchi {driver['first_name']} buyurtmangizni qabul qildi!")
    from app.services import push
    push.client_taxi(row["passenger_id"], "order_accepted", order_id,
                     f"{driver['car_color']} {driver['car_model']} · {driver['car_number']} yo'lingizga chiqdi")


# Safar bosqichlari: qaysi holatdan o'tish mumkin, vaqt ustuni, yo'lovchiga boradigan hodisa
_STEPS = {
    "driver_arrived": (("accepted",), "arrived_at", "driver_arrived"),
    "in_progress": (("accepted", "driver_arrived"), "started_at", "ride_started"),
}


async def advance_order(conn: asyncpg.Connection, order_id: int, driver_id: int, to: str) -> str | None:
    """"Yetib keldim" / "Boshlash". Yangi holatni qaytaradi (tugma ikki marta bosilsa ham — xato emas);
    buyurtma bekor qilingan yoki boshqa haydovchida bo'lsa — hozirgi holati yoki None, hech narsa o'zgarmaydi."""
    from app.services import push
    from app.socket_manager import sio
    allowed, column, event = _STEPS[to]
    passenger = await conn.fetchval(
        f"""UPDATE orders SET status=$3, {column}=NOW()
            WHERE id=$1 AND driver_id=$2 AND status::text = ANY($4::text[]) RETURNING passenger_id""",
        order_id, driver_id, to, list(allowed),
    )
    if passenger is None:
        return await conn.fetchval("SELECT status::text FROM orders WHERE id=$1 AND driver_id=$2", order_id, driver_id)
    await sio.emit(event, {"order_id": order_id}, room=f"passenger:{passenger}")
    push.client_taxi(passenger, event, order_id)
    return to


async def complete_order(conn: asyncpg.Connection, order_id: int, driver_id: int,
                         allowed: tuple[str, ...] = ("in_progress",)) -> str | None:
    """Safarni yakunlaydi; qaytaradi: buyurtmaning holati (None — bu haydovchiniki emas).
    Holat bitta so'rovda almashadi: ikki marta bosilsa daromad va xizmat haqi ikki marta yozilmaydi."""
    from app.socket_manager import sio
    row = await conn.fetchrow(
        """UPDATE orders SET status='completed', completed_at=NOW(), final_price=estimated_price,
                  payment_status=CASE WHEN payment_method='cash' OR payment_status='paid' THEN 'paid' ELSE 'pending' END
           WHERE id=$1 AND driver_id=$2 AND status::text = ANY($3::text[]) RETURNING *""",
        order_id, driver_id, list(allowed),
    )
    if not row:
        return await conn.fetchval("SELECT status::text FROM orders WHERE id=$1 AND driver_id=$2", order_id, driver_id)

    await conn.execute(
        """UPDATE drivers SET is_on_ride=false, total_rides=total_rides+1,
           total_earnings=total_earnings+$2 WHERE id=$1""",
        driver_id, float(row["estimated_price"]),
    )
    await conn.execute("UPDATE users SET total_rides=total_rides+1 WHERE id=$1", row["passenger_id"])
    # Xizmat haqi (har bir safar uchun) — haydovchi balansidan
    from app.services.balance import charge_order_fee
    drv_user = await conn.fetchval(
        "SELECT COALESCE(d.user_id, u.id) FROM drivers d LEFT JOIN users u ON u.telegram_id=d.telegram_id WHERE d.id=$1",
        driver_id)
    await charge_order_fee(conn, drv_user, "taxi", "order", order_id, f"Taksi safari #{order_id}")

    await sio.emit(
        "ride_completed",
        {"order_id": order_id, "final_price": float(row["estimated_price"])},
        room=f"passenger:{row['passenger_id']}",
    )
    from app.services import push
    push.client_taxi(row["passenger_id"], "ride_completed", order_id)
    await sio.emit(
        "ride_completed",
        {"order_id": order_id, "final_price": float(row["estimated_price"])},
        room=f"driver:{driver_id}",
    )
    return "completed"
