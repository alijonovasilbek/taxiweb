"""Akkauntni o'chirish. Butunlay DELETE qilinmaydi: boshqalarning tarixi (do'kon buyurtmalari, haydovchi safarlari,
hisobotlar) buzilmasin. Shaxsiy ma'lumotlar (ism, telefon, Telegram, login, joylashuv, hujjatlar, transport,
qurilmalar) o'chiriladi, akkaunt yopiladi. Shu Telegram bilan keyin kirsa — yangi, bo'sh akkaunt ochiladi."""
import asyncpg

DELETED_NAME = "O'chirilgan foydalanuvchi"


def _synthetic_tg(uid: int) -> int:
    # Telegram ID'lari musbat; manfiy — "Telegram'siz" (credentials.py ham shunday hisoblaydi), takrorlanmaydi
    return -(10**12 + uid)


async def blockers(conn: asyncpg.Connection, uid: int) -> list[str]:
    """O'chirishdan oldin yakunlanishi kerak bo'lgan ishlar (o'zbekcha, foydalanuvchiga ko'rsatiladi)."""
    out: list[str] = []
    q = [
        ("Faol taksi buyurtmasi", """SELECT 1 FROM orders o LEFT JOIN drivers d ON d.id=o.driver_id
            WHERE (o.passenger_id=$1 OR d.user_id=$1) AND o.status IN ('searching','accepted','driver_arrived','in_progress')"""),
        ("Faol so'rov yoki ish (yuk, texnika)", """SELECT 1 FROM service_requests WHERE
            (client_id=$1 AND status IN ('open','assigned','in_progress')) OR (provider_id=$1 AND status IN ('assigned','in_progress'))"""),
        ("Faol qatnov (po'putchi)", "SELECT 1 FROM carpool_trips WHERE driver_id=$1 AND status IN ('active','full','departed')"),
        ("Qatnovdagi bron", """SELECT 1 FROM carpool_bookings b JOIN carpool_trips t ON t.id=b.trip_id
            WHERE b.passenger_id=$1 AND b.status IN ('pending','confirmed') AND t.status IN ('active','full','departed')"""),
        ("Faol market buyurtmasi", """SELECT 1 FROM market_orders WHERE (client_id=$1 OR courier_id=$1)
            AND status IN ('pending','changed','confirmed','ready','delivering')"""),
        ("Sanatoriyadagi faol bron", "SELECT 1 FROM resort_bookings WHERE client_id=$1 AND status IN ('pending','confirmed')"),
        ("Xizmatlar bo'limidagi faol bron", """SELECT 1 FROM shop_visits WHERE client_id=$1
            AND status IN ('pending','proposed','confirmed','in_progress')"""),
        ("Sizga tegishli do'kon, dorixona, sanatoriya yoki avtoservis (avval administrator bilan bog'laning)",
         "SELECT 1 FROM merchants WHERE owner_id=$1 AND status IN ('pending','approved')"),
    ]
    for label, sql in q:
        if await conn.fetchval(f"SELECT EXISTS({sql})", uid):
            out.append(label)
    return out


async def delete_account(conn: asyncpg.Connection, uid: int) -> None:
    from app.services.app_auth import revoke_user
    from app.services.files import delete_private_document
    tg = _synthetic_tg(uid)
    docs = await conn.fetch("SELECT file_url FROM user_documents WHERE user_id=$1", uid)
    async with conn.transaction():
        await conn.execute("DELETE FROM user_documents WHERE user_id=$1", uid)
        await conn.execute(
            """UPDATE drivers SET telegram_id=$2, first_name=$3, last_name=NULL, phone=NULL, car_number=$4,
                      license_photo_url=NULL, car_doc_photo_url=NULL, driver_login=NULL, password_hash=NULL,
                      current_location=NULL, is_online=false, is_on_ride=false, status='blocked', vehicle_id=NULL,
                      updated_at=NOW()
               WHERE user_id=$1""", uid, tg, DELETED_NAME, f"DEL-{uid}")
        await conn.execute("DELETE FROM vehicles WHERE owner_id=$1", uid)
        await conn.execute(
            """UPDATE users SET telegram_id=$2, first_name=$3, last_name=NULL, telegram_username=NULL, phone=NULL,
                      phone_verified=false, avatar_url=NULL, bio=NULL, company_name=NULL, last_location=NULL,
                      saved_places='{}'::jsonb, preferences='{}'::jsonb, login=NULL, password_hash=NULL,
                      password_set_at=NULL, roles=ARRAY['client'], is_blocked=true, deleted_at=NOW(), updated_at=NOW()
               WHERE id=$1""", uid, tg, DELETED_NAME)
        for t in ("market_favorites", "availability", "app_login_codes", "merchant_staff", "user_cars"):
            await conn.execute(f"DELETE FROM {t} WHERE user_id=$1", uid)
        await conn.execute("UPDATE shop_visits SET car_model=NULL, car_plate=NULL, phone=NULL, comment=NULL "
                           "WHERE client_id=$1", uid)
        await revoke_user(conn, uid)
        await conn.execute("DELETE FROM devices WHERE user_id=$1", uid)
    for d in docs:
        delete_private_document(d["file_url"])
