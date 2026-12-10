"""Fon xizmati: backend qayta yonganda ham ishonchli holat.

- Osilib qolgan buyurtmalar: 'searching' holatida 2 daqiqadan ortiq turganlar → 'no_drivers' (taymerlar xotirada
  bo'lgani uchun backend qayta yonsa yo'qoladi — bu ularni tiklaydi).
- Heartbeat: onlayn haydovchidan 90 soniya joylashuv kelmasa (telefon o'chdi, internet yo'q) → oflayn,
  shunda unga buyurtma yuborilmaydi. Safardagi haydovchiga tegilmaydi.
"""
import asyncio

from app.log import log

INTERVAL_SEC = 30
CLEANUP_EVERY = 120  # ≈ soatda bir marta
STALE_SEARCH = "3 minutes"  # ketma-ket takliflar: 6 haydovchi × 15 soniya + zaxira
DRIVER_SILENCE = "90 seconds"


async def run_once() -> dict:
    from app.database import pool
    from app.socket_manager import sio

    async with pool.acquire() as conn:
        stale = await conn.fetch(
            f"""UPDATE orders SET status='no_drivers'
                WHERE status='searching' AND created_at < NOW() - INTERVAL '{STALE_SEARCH}'
                RETURNING id, passenger_id"""
        )
        silent = await conn.fetch(
            f"""UPDATE drivers SET is_online=false
                WHERE is_online AND NOT is_on_ride
                  AND (last_location_update IS NULL OR last_location_update < NOW() - INTERVAL '{DRIVER_SILENCE}')
                RETURNING id"""
        )
        # Backend qayta yonib dispetcher to'xtagan bo'lsa — ochiq qolgan takliflar
        await conn.execute(
            """UPDATE order_offers SET status='expired', answered_at=NOW()
               WHERE status='offered' AND offered_at < NOW() - INTERVAL '2 minutes'""")
    for o in stale:
        await sio.emit("no_drivers_found", {"order_id": o["id"]}, room=f"passenger:{o['passenger_id']}")
        from app.services import push
        push.client_taxi(o["passenger_id"], "no_drivers_found", o["id"])
    for d in silent:
        await sio.emit("driver:offline_timeout", {"driver_id": d["id"]}, room=f"driver:{d['id']}")
    if stale or silent:
        log.info(f"[maintenance] eskirgan buyurtmalar: {len(stale)}, oflayn qilingan haydovchilar: {len(silent)}")
    await package_reminders()
    from app.services.market import expire_orders
    await expire_orders()
    from app.routers.resort import expire_bookings
    await expire_bookings()
    from app.services.autoservice import tick
    await tick()
    return {"orders": len(stale), "drivers": len(silent)}


async def package_reminders() -> None:
    """Paket tugashiga 1 kun qolganda va tugaganda haydovchiga bir martalik xabar (keyingi paket olingan bo'lsa — yo'q)."""
    from app.database import pool
    from app.services.notify import notify
    async with pool.acquire() as conn:
        soon = await conn.fetch(
            """UPDATE fee_subscriptions s SET notified_soon=true
               WHERE NOT notified_soon AND ends_at > NOW() AND ends_at <= NOW() + INTERVAL '1 day'
                 AND NOT EXISTS(SELECT 1 FROM fee_subscriptions n WHERE n.user_id=s.user_id AND n.kind=s.kind
                                AND n.ends_at > s.ends_at)
               RETURNING user_id, ends_at, kind""")
        ended = await conn.fetch(
            """UPDATE fee_subscriptions s SET notified_end=true
               WHERE NOT notified_end AND ends_at <= NOW()
                 AND NOT EXISTS(SELECT 1 FROM fee_subscriptions n WHERE n.user_id=s.user_id AND n.kind=s.kind
                                AND n.ends_at > s.ends_at)
               RETURNING user_id, kind""")
    for r in soon:
        where = "do'kon kabineti → Balans" if r["kind"] == "market" else "Profil → Balans → To'lov turi"
        await notify(r["user_id"], "balance", "⏳ Paket tugayapti",
                     f"{'Do‘kon paketingiz' if r['kind'] == 'market' else 'Paketingiz'} "
                     f"{r['ends_at'].astimezone().strftime('%d.%m %H:%M')} da tugaydi. Uzaytirish uchun: {where}.",
                     {}, event="balance_changed")
    for r in ended:
        if r["kind"] == "market":
            text = ("Endi har bir yakunlangan bron uchun foiz balansdan yechiladi. "
                    "Yangi paket: do'kon kabineti → Balans.")
        else:
            text = ("Endi har bir taksi buyurtmasi uchun xizmat haqi balansdan yechiladi. "
                    "Yangi paket: Profil → Balans → To'lov turi.")
        await notify(r["user_id"], "balance", "Paket tugadi", text, {}, event="balance_changed")


async def cleanup() -> None:
    """Yopilgan/eskirgan ilova sessiyalari va kirish kodlari (KAMCHILIKLAR-ANDROID.md #25)."""
    from app.database import pool
    async with pool.acquire() as conn:
        s = await conn.execute(
            """DELETE FROM app_sessions WHERE (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '30 days')
                                           OR expires_at < NOW() - INTERVAL '30 days'""")
        c = await conn.execute("DELETE FROM app_login_codes WHERE expires_at < NOW() - INTERVAL '1 day'")
        # Haydovchi yo'l tarixi 30 kun saqlanadi (admin xaritasi, nizolar uchun)
        h = await conn.execute("DELETE FROM driver_location_history WHERE recorded_at < NOW() - INTERVAL '30 days'")
    log.info(f"[maintenance] tozalash: sessiyalar {s}, kodlar {c}, joylashuv tarixi {h}")


async def loop() -> None:
    n = 0
    while True:
        try:
            await run_once()
            if n % CLEANUP_EVERY == 0:
                await cleanup()
        except Exception as e:
            log.warning(f"[maintenance] xato: {e}")
        n += 1
        await asyncio.sleep(INTERVAL_SEC)
