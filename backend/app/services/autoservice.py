"""Xizmatlar (avtoservis, sartaroshxona, go'zallik saloni, klinika...): ish oynalari, bo'sh vaqt hisobi, bron holatlari, xabarlar va fon vazifalari.

Holatlar (`shop_visits.status`):
  pending     — servis javobini kutmoqda (muddat: respond_by)
  proposed    — servis boshqa vaqt taklif qildi, mijoz javobini kutmoqda (yangi vaqt band qilib turiladi)
  confirmed   — tasdiqlandi
  in_progress — bajarilmoqda (mijoz boksda / ustada)
  completed   — yakunlandi (xizmat haqi shu yerda, navbatsiz mijozdan olinmaydi)
  rejected | cancelled | no_show

Bitta joyga (boks, usta, kreslo, xona) kesishgan ikki faol yozuv tushmasligini bazadagi EXCLUDE cheklovi kafolatlaydi;
bu yerdagi hisob faqat ko'rsatish va boks tanlash uchun.
"""
import json
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal

import asyncpg
from fastapi import HTTPException

from app.log import log
from app.services import market as mk
from app.services.balance import get_setting, money
from app.utils import LOCAL_TZ, row_to_dict, rows_to_list

ACTIVE = ("pending", "proposed", "confirmed", "in_progress")
STATUS_NAMES = {
    "pending": "Servis javobini kutmoqda", "proposed": "Boshqa vaqt taklif qilindi", "confirmed": "Tasdiqlandi",
    "in_progress": "Bajarilmoqda", "completed": "Yakunlandi", "rejected": "Rad etildi",
    "cancelled": "Bekor qilindi", "no_show": "Mijoz kelmadi",
}
CAR_CLASSES = {"sedan": "Yengil", "suv": "Krossover / jip", "minivan": "Mikroavtobus", "truck": "Yuk mashinasi"}

SLOT_MIN = 15            # vaqt qadami
LEAD_MIN = 10            # eng yaqin bron — kamida shuncha daqiqadan keyin
HORIZON_DAYS = 30
CONFIRM_MIN = 30         # servis javobi uchun (ish vaqtida hisoblanadi)
PROPOSE_HOURS = 2        # mijoz taklifga javobi uchun
CANCEL_BEFORE = timedelta(hours=1)
UNDO = timedelta(minutes=10)  # yaqin vaqtga olingan bronni adashib bosgan bo'lsa — qaytarish
MAX_ACTIVE = 3           # bir mijozning bir vaqtdagi faol bronlari
NO_SHOW_LIMIT = 3
REOPEN = timedelta(days=2)  # adashib qo'yilgan «Kelmadi» shu muddatda yakunlashga o'zgartiriladi
EVENING = (18, 21)      # ertangi bron haqida eslatma shu soatlarda boradi

# Servis birinchi ochilganda tanlash uchun tayyor xizmatlar: (nomi, narx turi, taxminiy narx, daqiqa)
TEMPLATES: dict[str, list[tuple[str, str, int | None, int]]] = {
    "Avtomoyka": [("Kuzovni yuvish", "fixed", 30000, 20), ("Kompleks yuvish (kuzov + salon)", "fixed", 60000, 45),
                  ("Motorni yuvish", "fixed", 50000, 30), ("Salonni kimyoviy tozalash", "from", 400000, 240)],
    "Ustaxona": [("Ko'rik", "inspect", None, 30), ("Yurish qismi ta'miri", "inspect", None, 120),
                 ("Tormoz kolodkasini almashtirish", "from", 80000, 60), ("Motor ta'miri", "inspect", None, 240)],
    "Shinomontaj": [("4 ta g'ildirakni almashtirish", "fixed", 120000, 45), ("Teshikni yamash", "fixed", 30000, 20),
                    ("Balansirovka (4 ta)", "fixed", 80000, 30)],
    "Avtoelektrik va diagnostika": [("Kompyuter diagnostikasi", "fixed", 80000, 30),
                                    ("Elektr tizimi ta'miri", "inspect", None, 60),
                                    ("Konditsionerga gaz quyish", "from", 200000, 45)],
    "Moy almashtirish": [("Motor moyini almashtirish (ishi)", "fixed", 40000, 30),
                         ("Korobka moyini almashtirish (ishi)", "from", 80000, 60)],
    "Kuzov va bo'yoq": [("Kuzov ko'rigi", "inspect", None, 30), ("Bitta detalni bo'yash", "from", 500000, 480)],
    "Gaz uskunasi (GBO)": [("Gaz uskunasini sozlash", "from", 80000, 45),
                           ("Gaz uskunasini o'rnatish", "inspect", None, 480)],
    "Detaling va tonirovka": [("Polirovka", "from", 600000, 360), ("Tonirovka", "from", 300000, 120)],
    "Sartaroshxona": [("Soch olish", "fixed", 50000, 30), ("Soqol olish", "fixed", 30000, 20),
                      ("Soch + soqol", "fixed", 70000, 45), ("Bolalar soch olishi", "fixed", 35000, 20)],
    "Go'zallik saloni": [("Ayollar soch turmagi", "from", 100000, 60), ("Soch bo'yash", "from", 250000, 120),
                         ("Kelinlar pardozi", "from", 800000, 180), ("Qosh va kiprik", "fixed", 60000, 30)],
    "Manikyur va pedikyur": [("Manikyur", "fixed", 80000, 60), ("Pedikyur", "fixed", 100000, 60),
                             ("Gel-lak qoplama", "fixed", 120000, 90)],
    "Kosmetolog": [("Yuzni tozalash", "fixed", 200000, 60), ("Konsultatsiya", "fixed", 50000, 30)],
    "Massaj": [("Klassik massaj (60 daqiqa)", "fixed", 150000, 60), ("Bel massaji", "fixed", 80000, 30),
               ("Bolalar massaji", "fixed", 70000, 30)],
    "Stomatologiya": [("Ko'rik va maslahat", "fixed", 50000, 30), ("Tish plombasi", "from", 250000, 60),
                      ("Tish tozalash", "fixed", 200000, 45), ("Tish olish", "from", 150000, 30)],
    "Klinika va shifokor": [("Shifokor ko'rigi", "fixed", 100000, 30), ("UZI", "from", 120000, 30),
                            ("Takroriy ko'rik", "fixed", 60000, 20)],
    "Fitnes va trener": [("Shaxsiy mashg'ulot", "fixed", 100000, 60), ("Bir martalik kirish", "fixed", 40000, 90)],
    "Telefon va kompyuter ta'miri": [("Diagnostika", "inspect", None, 30), ("Ekran almashtirish", "from", 300000, 60),
                                     ("Batareya almashtirish", "from", 150000, 40), ("Dastur o'rnatish", "fixed", 80000, 60)],
    "Maishiy texnika ta'miri": [("Ko'rik va diagnostika", "inspect", None, 30),
                                ("Kir yuvish mashinasi ta'miri", "inspect", None, 90),
                                ("Konditsioner tozalash", "from", 150000, 60)],
    "Tikuvchi va atelye": [("Shim qisqartirish", "fixed", 30000, 30), ("Kiyim moslash", "from", 50000, 60),
                           ("Buyurtma bo'yicha tikish", "inspect", None, 30)],
    "Foto studiya": [("Hujjat uchun rasm", "fixed", 30000, 15), ("Studiyada suratga olish (1 soat)", "from", 300000, 60)],
    "Repetitor va kurslar": [("Bir soatlik dars", "fixed", 100000, 60), ("Sinov darsi", "fixed", 0, 45)],
    "Veterinar": [("Ko'rik", "fixed", 80000, 30), ("Emlash", "from", 100000, 20), ("Jun olish", "from", 150000, 60)],
}

# Mashina bilan keladigan xizmatlarda — boks; qolganlarida — usta / kreslo / xona
POST_WORD = {True: "boks", False: "joy"}


def now_local() -> datetime:
    return datetime.now(LOCAL_TZ)


async def section_enabled(conn: asyncpg.Connection) -> bool:
    return await get_setting(conn, "auto_enabled", "1") != "0"


async def ensure_section(conn: asyncpg.Connection) -> None:
    if not await section_enabled(conn):
        raise HTTPException(503, "Xizmatlar bo'limi vaqtincha to'xtatilgan")


# ── Ish oynalari va bo'sh vaqt ───────────────────────────────────────────────

Window = tuple[datetime, datetime]


def _at(day: date, t: time) -> datetime:
    return datetime.combine(day, t.replace(second=0, microsecond=0), LOCAL_TZ)


def windows(m, first: date, last: date) -> list[Window]:
    """Servis ishlaydigan oraliqlar (tanaffus chiqarilgan, ulanganlari birlashtirilgan). Tungi ish (20:00–04:00)
    boshlangan kuniga tegishli: oldingi kunning davomi ham kirsin deb bir kun oldindan hisoblanadi."""
    out: list[Window] = []
    day = first - timedelta(days=1)
    while day <= last:
        if day.isoweekday() in m["work_days"]:
            a = _at(day, m["work_from"])
            # 23:59 — "yarim tungacha" degani
            b = _at(day + timedelta(days=1), time(0)) if m["work_to"] >= time(23, 59) else _at(day, m["work_to"])
            if b < a:
                b += timedelta(days=1)
            parts = [(a, b)]
            if m["break_from"] and m["break_to"]:
                for d in (day, day + timedelta(days=1)):
                    x, y = _at(d, m["break_from"]), _at(d, m["break_to"])
                    parts = [p for s, e in parts for p in ((s, min(e, x)), (max(s, y), e)) if p[0] < p[1]]
            out.extend(parts)
        day += timedelta(days=1)
    out.sort()
    merged: list[Window] = []
    for s, e in out:
        if merged and s <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(e, merged[-1][1]))
        else:
            merged.append((s, e))
    return merged


def fits(wins: list[Window], start: datetime, end: datetime) -> bool:
    return any(s <= start and end <= e for s, e in wins)


def respond_by(m, starts: datetime, now: datetime) -> datetime:
    """Servis javob muddati: hozir yopiq bo'lsa — ochilganidan boshlab, lekin bron vaqtidan kech emas."""
    base = now
    wins = windows(m, now.date(), now.date() + timedelta(days=8))
    if not any(s <= now < e for s, e in wins):
        base = next((s for s, _ in wins if s > now), now)
    return min(base + timedelta(minutes=CONFIRM_MIN), starts)


async def posts_for(conn: asyncpg.Connection, mid: int, service_ids: list[int]) -> list[asyncpg.Record]:
    """Tanlangan xizmatlarning HAMMASINI bajara oladigan faol joylar (avval ixtisoslashganlari)."""
    return await conn.fetch(
        """SELECT * FROM shop_posts WHERE merchant_id=$1 AND is_active AND deleted_at IS NULL
             AND (cardinality(service_ids)=0 OR service_ids @> $2::int[])
           ORDER BY (cardinality(service_ids)=0), sort_order, id""", mid, service_ids)


async def busy_ranges(conn: asyncpg.Connection, mid: int, start: datetime, end: datetime,
                      exclude: int | None = None) -> dict[int, list[Window]]:
    """{boks: band oraliqlar}. Cho'zilib ketgan ish (in_progress) hozirgacha band hisoblanadi."""
    rows = await conn.fetch(
        """SELECT post_id, starts_at, CASE WHEN status='in_progress' THEN GREATEST(ends_at, NOW()) ELSE ends_at END AS e
           FROM shop_visits WHERE merchant_id=$1 AND status = ANY($2::text[]) AND starts_at < $4
             AND (ends_at > $3 OR status='in_progress') AND ($5::int IS NULL OR id <> $5)""",
        mid, list(ACTIVE), start, end, exclude)
    out: dict[int, list[Window]] = {}
    for r in rows:
        out.setdefault(r["post_id"], []).append((r["starts_at"], r["e"]))
    return out


def is_free(busy: list[Window], start: datetime, end: datetime) -> bool:
    return all(e <= start or s >= end for s, e in busy)


async def client_busy(conn: asyncpg.Connection, client_id: int, start: datetime, end: datetime,
                      exclude: int | None = None) -> list[Window]:
    """Mijozning shu oraliqqa tushadigan faol bronlari (hamma servislarda): bir odam bir vaqtda ikki joyda bo'lolmaydi."""
    rows = await conn.fetch(
        """SELECT starts_at, CASE WHEN status='in_progress' THEN GREATEST(ends_at, NOW()) ELSE ends_at END AS e
           FROM shop_visits WHERE client_id=$1 AND status = ANY($2::text[]) AND starts_at < $4
             AND (ends_at > $3 OR status='in_progress') AND ($5::int IS NULL OR id <> $5)""",
        client_id, list(ACTIVE), start, end, exclude)
    return [(r["starts_at"], r["e"]) for r in rows]


async def day_slots(conn: asyncpg.Connection, m, day: date, service_ids: list[int], minutes: int,
                    move_id: int | None = None, client_id: int | None = None, post_id: int | None = None) -> list[dict]:
    """Kunning hamma boshlanish vaqtlari: bo'sh bokslar soni bilan (0 — band). O'tgan vaqtlar chiqmaydi.
    move_id — servis ko'chirayotgan bron: o'zi band hisoblanmaydi, qabul yopiq bo'lsa ham vaqtlar chiqadi.
    client_id — bron qilayotgan mijoz: uning boshqa faol broniga to'g'ri kelgan vaqtlar band (free=0, mine=True).
    post_id — mijoz tanlagan usta: faqat uning bandligi hisoblanadi (free 0 yoki 1)."""
    now = now_local()
    if not (m["is_open"] or move_id) or day < now.date() or day > now.date() + timedelta(days=HORIZON_DAYS):
        return []
    posts = await posts_for(conn, m["id"], service_ids)
    if post_id:
        posts = [p for p in posts if p["id"] == post_id]
    if not posts:
        return []
    dur = timedelta(minutes=minutes)
    wins = windows(m, day, day + timedelta(days=1))
    t, stop = _at(day, time(0)), _at(day + timedelta(days=1), time(0))
    busy = await busy_ranges(conn, m["id"], t, stop + dur, exclude=move_id)
    own = await client_busy(conn, client_id, t, stop + dur) if client_id else []
    earliest = now + timedelta(minutes=LEAD_MIN)
    out = []
    while t < stop:
        if t >= earliest and fits(wins, t, t + dur):
            mine = not is_free(own, t, t + dur)
            out.append({"starts_at": t.isoformat(), "label": f"{t:%H:%M}", "mine": mine,
                        "free": 0 if mine else sum(is_free(busy.get(p["id"], []), t, t + dur) for p in posts)})
        t += timedelta(minutes=SLOT_MIN)
    return out


# ── Xizmatlar va narx ────────────────────────────────────────────────────────

def service_out(r) -> dict:
    d = row_to_dict(r, drop=("deleted_at",))
    d["prices"] = json.loads(d["prices"]) if isinstance(d["prices"], str) else (d["prices"] or {})
    d["price"] = float(d["price"]) if d["price"] is not None else None
    return d


def price_for(s: dict, car_class: str | None) -> Decimal | None:
    if s["price_type"] == "inspect":
        return None
    return Decimal(str(s["prices"].get(car_class, s["price"]) if car_class else s["price"]))


async def pick_services(conn: asyncpg.Connection, mid: int, ids: list[int], car_class: str | None) -> list[dict]:
    """Tanlangan xizmatlar (faol; mashinali xizmatda — shu mashina turiga mos). Har biriga `unit_price` qo'shiladi.
    car_class=None — mashinasiz xizmat (sartarosh, klinika...): mashina turi tekshirilmaydi, asosiy narx olinadi."""
    want = list(dict.fromkeys(ids))
    rows = [service_out(r) for r in await conn.fetch(
        """SELECT * FROM shop_services WHERE merchant_id=$1 AND id = ANY($2::int[]) AND is_active
             AND deleted_at IS NULL ORDER BY sort_order, id""", mid, want)]
    if len(rows) != len(want):
        raise HTTPException(404, "Tanlangan xizmat topilmadi yoki vaqtincha ko'rsatilmaydi")
    for s in rows:
        if car_class and car_class not in s["car_classes"]:
            raise HTTPException(422, f"«{s['name']}» bu turdagi mashinaga ko'rsatilmaydi")
        s["unit_price"] = price_for(s, car_class)
    if sum(s["duration_min"] for s in rows) > 720:
        raise HTTPException(422, "Bitta bron 12 soatdan oshmasin — xizmatlarni kamaytiring")
    return rows


async def insert_visit(conn: asyncpg.Connection, mid: int, services: list[dict], start: datetime, *,
                       status: str, posts: list, **f) -> asyncpg.Record | None:
    """Birinchi bo'sh boksga yozadi. Hammasi band bo'lsa — None. Poyga bo'lsa cheklov ishlab, keyingi boks sinaladi."""
    end = start + timedelta(minutes=sum(s["duration_min"] for s in services))
    total = sum(((s["unit_price"] or Decimal(0)) for s in services), Decimal(0))
    fixed = all(s["price_type"] == "fixed" for s in services)
    busy = await busy_ranges(conn, mid, start, end)
    for p in posts:
        if not is_free(busy.get(p["id"], []), start, end):
            continue
        try:
            async with conn.transaction():
                v = await conn.fetchrow(
                    """INSERT INTO shop_visits(merchant_id, post_id, client_id, source, car_class, car_model, car_plate,
                           starts_at, ends_at, respond_by, status, total, price_fixed, phone, comment, started_at, post_chosen)
                       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *""",
                    mid, p["id"], f.get("client_id"), f.get("source", "app"), f["car_class"], f.get("car_model"),
                    f.get("car_plate"), start, end, f.get("respond_by"), status, total, fixed, f.get("phone"),
                    f.get("comment"), start if status == "in_progress" else None, bool(f.get("post_chosen")))
                await conn.executemany(
                    """INSERT INTO shop_visit_items(visit_id, service_id, name, price_type, price, duration_min)
                       VALUES($1,$2,$3,$4,$5,$6)""",
                    [(v["id"], s["id"], s["name"], s["price_type"], s["unit_price"], s["duration_min"])
                     for s in services])
            return v
        except asyncpg.ExclusionViolationError:
            continue
    return None


async def missed_count(conn: asyncpg.Connection, client_id: int) -> int:
    """Mijoz oxirgi 30 kunda necha marta kelmagan (hamma servislarda)."""
    return await conn.fetchval(
        """SELECT COUNT(*) FROM shop_visits WHERE client_id=$1 AND status='no_show'
             AND starts_at > NOW() - INTERVAL '30 days'""", client_id)


async def is_instant(conn: asyncpg.Connection, m, client_id: int) -> bool:
    """Darhol tasdiqlanadimi: egasining tanlovi yoki kategoriya; ko'p kelmagan mijozga — yo'q."""
    auto = m["auto_confirm"] if m["auto_confirm"] is not None else m["instant"]
    if not auto:
        return False
    return await missed_count(conn, client_id) < NO_SHOW_LIMIT


def since(days: int) -> datetime:
    """Hisobot boshi: bugun bilan birga oxirgi `days` kun."""
    return datetime.combine(now_local().date() - timedelta(days=days - 1), time(0), LOCAL_TZ)


# ── Ko'rinish va xabarlar ────────────────────────────────────────────────────

_TIMES = ("starts_at", "ends_at", "orig_starts_at", "respond_by", "started_at", "completed_at")


def visit_out(r) -> dict:
    d = row_to_dict(r, drop=("reminded", "close_reminded", "day_reminded", "answer_reminded"))
    for k in _TIMES:
        if d.get(k):
            d[k] = d[k].astimezone(LOCAL_TZ).isoformat()
    d["status_name"] = STATUS_NAMES.get(d["status"], d["status"])
    d["car_class_name"] = CAR_CLASSES.get(d["car_class"], d["car_class"]) if d.get("car_class") else None
    return d


async def visit_items(conn: asyncpg.Connection, ids: list[int]) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = {i: [] for i in ids}
    for r in rows_to_list(await conn.fetch(
            "SELECT * FROM shop_visit_items WHERE visit_id = ANY($1::int[]) ORDER BY id", ids)):
        out[r.pop("visit_id")].append(r)
    return out


async def visit_full(conn: asyncpg.Connection, vid: int, viewer: str = "client") -> dict:
    r = await conn.fetchrow(
        """SELECT v.*, p.name AS post_name, p.photo_url AS post_photo, m.name AS merchant_name, m.phone AS merchant_phone,
                  m.address AS merchant_address, m.lat, m.lng, m.logo_url,
                  u.first_name AS client_name, u.phone AS user_phone
           FROM shop_visits v JOIN shop_posts p ON p.id=v.post_id JOIN merchants m ON m.id=v.merchant_id
           LEFT JOIN users u ON u.id=v.client_id WHERE v.id=$1""", vid)
    if not r:
        raise HTTPException(404, "Bron topilmadi")
    d = visit_out(r)
    d["items"] = (await visit_items(conn, [vid]))[vid]
    user_phone = d.pop("user_phone", None)
    if viewer == "client":
        d.pop("client_name", None)
        d["can_cancel"] = can_cancel(r)
    else:
        d["client_phone"] = d["phone"] or user_phone
        d["client_missed"] = await missed_count(conn, r["client_id"]) if r["client_id"] else 0
        d["client_done"] = await conn.fetchval(
            "SELECT COUNT(*) FROM shop_visits WHERE client_id=$1 AND merchant_id=$2 AND status='completed'",
            r["client_id"], r["merchant_id"]) if r["client_id"] else 0
    return d


def when(v) -> str:
    return f"{v['starts_at'].astimezone(LOCAL_TZ):%d.%m %H:%M}"


def car_text(v) -> str:
    """Mashina (mashinasiz xizmatda — bo'sh qator)."""
    return " ".join(x for x in (v["car_model"] or CAR_CLASSES.get(v["car_class"] or "", ""), v["car_plate"]) if x)


def visit_lines(v, names: str = "") -> str:
    """Bron haqida xabar matni: mashina faqat mashinali xizmatda chiqadi."""
    car = car_text(v)
    return "\n".join(x for x in (f"🚗 {car}" if car else "", f"📋 {names}" if names else "") if x)


async def emit(conn: asyncpg.Connection, v) -> None:
    from app.socket_manager import sio
    payload = {"id": v["id"], "status": v["status"], "merchant_id": v["merchant_id"]}
    for uid in {u for u in (v["client_id"], *await mk.staff_ids(conn, v["merchant_id"])) if u}:
        await sio.emit("auto_visit", payload, room=f"user:{uid}")
    await sio.emit("auto_visit", payload, room="admin")


async def notify_staff(conn: asyncpg.Connection, v, title: str, text: str, telegram: bool = True) -> None:
    from app.services.notify import notify
    for uid in await mk.staff_ids(conn, v["merchant_id"]):
        await notify(uid, "auto_merchant", title, text, {"auto_visit_id": v["id"]}, event="market_merchant",
                     link=f"/merchant/visits/{v['id']}?shop={v['merchant_id']}", telegram=telegram)


async def notify_client(v, title: str, text: str) -> None:
    if not v["client_id"]:
        return
    from app.services.notify import notify
    await notify(v["client_id"], "auto_visit", title, text, {"auto_visit_id": v["id"]}, event="market_client",
                 link=f"/auto/visits/{v['id']}")


async def send_bot_card(conn: asyncpg.Connection, v, text: str) -> bool:
    """Tasdiq kutayotgan bron — xodimlarga Telegram'da tugmalar bilan. Bot ishlamasa — False."""
    from app.services.notification_service import _bot
    if not _bot:
        return False
    from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup

    from app.services.bot_retry import with_retry
    from app.tasks import spawn
    kb = InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="✅ Tasdiqlash", callback_data=f"av:c:{v['id']}"),
        InlineKeyboardButton(text="❌ Rad etish", callback_data=f"av:r:{v['id']}")]])
    for r in await conn.fetch("SELECT telegram_id FROM users WHERE id = ANY($1::int[]) AND telegram_id > 0",
                              await mk.staff_ids(conn, v["merchant_id"])):
        tid = r["telegram_id"]
        spawn(with_retry(lambda tid=tid: _bot.send_message(tid, text, reply_markup=kb), label="auto_card"),
              name="auto_card")
    return True


async def bot_answer(tg_id: int, data: str) -> str:
    """Bot tugmasi: 'av:c:<id>' — tasdiqlash, 'av:r:<id>' — rad etish."""
    from app.database import pool
    try:
        _, action, raw = data.split(":")
        vid = int(raw)
    except ValueError:
        return "Noto'g'ri so'rov"
    async with pool.acquire() as conn:
        uid = await conn.fetchval("SELECT id FROM users WHERE telegram_id=$1 AND NOT is_blocked", tg_id)
        v = await conn.fetchrow("SELECT * FROM shop_visits WHERE id=$1", vid)
        if not uid or not v or not await mk.my_role(conn, v["merchant_id"], uid):
            return "Bu bron sizga tegishli emas"
        try:
            if action == "c":
                await confirm(conn, v)
                return f"✅ #{vid} tasdiqlandi."
            await reject(conn, v, "Servis qabul qila olmadi")
            return f"❌ #{vid} rad etildi."
        except HTTPException as e:
            return f"#{vid}: {e.detail}"


# ── Holat o'zgarishlari ──────────────────────────────────────────────────────

def can_cancel(v) -> bool:
    if v["status"] in ("pending", "proposed"):
        return True
    now = now_local()
    return v["status"] == "confirmed" and now < v["starts_at"] and (
        v["starts_at"] - now >= CANCEL_BEFORE or now - v["created_at"] <= UNDO)


async def move(conn: asyncpg.Connection, v, new: str, allowed: tuple[str, ...], reason: str | None = None,
               by: str | None = None) -> asyncpg.Record:
    """Holatni atomar o'zgartiradi (faqat `allowed` holatlardan)."""
    row = await conn.fetchrow(
        """UPDATE shop_visits SET status=$2::varchar, updated_at=NOW(),
               cancel_reason = COALESCE($3::text, cancel_reason), cancelled_by = COALESCE($4::varchar, cancelled_by),
               started_at = CASE WHEN $2::varchar='in_progress' THEN NOW() ELSE started_at END,
               completed_at = CASE WHEN $2::varchar='completed' THEN NOW() ELSE completed_at END
           WHERE id=$1 AND status = ANY($5::text[]) RETURNING *""", v["id"], new, reason, by, list(allowed))
    if not row:
        raise HTTPException(409, "Bron holati o'zgargan — sahifani yangilang")
    return row


async def confirm(conn: asyncpg.Connection, v, note: str | None = None) -> asyncpg.Record:
    v = await move(conn, v, "confirmed", ("pending",))
    if note:
        v = await conn.fetchrow("UPDATE shop_visits SET merchant_note=$2 WHERE id=$1 RETURNING *", v["id"], note)
    await emit(conn, v)
    name = await conn.fetchval("SELECT name FROM merchants WHERE id=$1", v["merchant_id"])
    await notify_client(v, "✅ Bron tasdiqlandi", f"«{name}» sizni {when(v)} da kutadi. {note or ''}".strip())
    return v


async def reject(conn: asyncpg.Connection, v, reason: str) -> asyncpg.Record:
    v = await move(conn, v, "rejected", ("pending",), reason, "merchant")
    await emit(conn, v)
    await notify_client(v, "❌ Bron qabul qilinmadi", f"#{v['id']} · {when(v)}: {reason}")
    return v


async def charge_fee(conn: asyncpg.Connection, v) -> None:
    """Ilovadan kelgan bron: yakuniy summadan foiz (do'konlar bilan bir xil). Paket faol bo'lsa — yechilmaydi."""
    if v["source"] != "app":
        return
    from app.services.balance import active_package, add_tx
    owner = await conn.fetchval("SELECT owner_id FROM merchants WHERE id=$1", v["merchant_id"])
    pct = Decimal(0) if await active_package(conn, owner, kind="market") else \
        await mk.setting_num(conn, "market_fee_percent", "3")
    fee = (Decimal(v["final_total"]) * pct / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    if owner and fee > 0:
        after = await add_tx(conn, owner, -fee, "fee", ref_type="shop_visit", ref_id=v["id"],
                             note=f"Xizmat broni #{v['id']} — {pct}%")
        if after is not None:
            from app.socket_manager import sio
            await sio.emit("balance_changed", {"balance": float(after), "delta": float(-fee)}, room=f"user:{owner}")


async def complete(conn: asyncpg.Connection, v, final_total: Decimal | None) -> asyncpg.Record:
    """Yakunlash va xizmat haqi — bitta tranzaksiyada. «Kelmadi» adashib qo'yilgan bo'lsa, u ham yakunga o'zgaradi."""
    undo = v["status"] == "no_show"
    async with conn.transaction():
        v = await move(conn, v, "completed", ("no_show",) if undo else ("confirmed", "in_progress"))
        v = await conn.fetchrow(
            """UPDATE shop_visits SET final_total=COALESCE($2, total),
                   cancel_reason = CASE WHEN $3 THEN NULL ELSE cancel_reason END,
                   cancelled_by = CASE WHEN $3 THEN NULL ELSE cancelled_by END
               WHERE id=$1 RETURNING *""", v["id"], final_total, undo)
        await conn.execute("UPDATE merchants SET orders_done=orders_done+1 WHERE id=$1", v["merchant_id"])
        await charge_fee(conn, v)
    await emit(conn, v)
    if undo:
        await notify_client(v, "✅ «Kelmadi» belgisi olib tashlandi",
                            f"#{v['id']} · {when(v)}: bron yakunlangan deb tuzatildi. Servisni baholab qo'ying.")
    else:
        title = "🚗 Mashinangiz tayyor" if v["car_class"] else "✅ Xizmat ko'rsatildi"
        await notify_client(v, title, f"#{v['id']} · {money(v['final_total'])}. Servisni baholab qo'ying.")
    return v


# ── Fon vazifasi ─────────────────────────────────────────────────────────────

async def remind_answers(conn: asyncpg.Connection) -> None:
    """Javob muddati tugayapti: yangi bron — servisga 10 daqiqa, boshqa vaqt taklifi — mijozga 30 daqiqa qolganda."""
    for v in await conn.fetch(
            """UPDATE shop_visits SET answer_reminded=true WHERE NOT answer_reminded AND respond_by > NOW()
                 AND ((status='pending' AND respond_by <= NOW() + INTERVAL '10 minutes')
                   OR (status='proposed' AND respond_by <= NOW() + INTERVAL '30 minutes'))
                 AND updated_at < NOW() - INTERVAL '10 minutes' RETURNING *"""):
        until = f"{v['respond_by'].astimezone(LOCAL_TZ):%H:%M}"
        if v["status"] == "pending":
            car = f" · {car_text(v)}" if car_text(v) else ""
            text = f"#{v['id']} · {when(v)}{car}. {until} gacha javob bermasangiz, bron bekor bo'ladi."
            carded = await send_bot_card(conn, v, f"⏳ Bron javobingizni kutyapti\n\n{text}")
            await notify_staff(conn, v, "⏳ Bron javobingizni kutyapti", text, telegram=not carded)
        else:
            await notify_client(v, "⏳ Servis taklifiga javob bering",
                                f"#{v['id']}: yangi vaqt — {when(v)}. {until} gacha javob bermasangiz, bron bekor bo'ladi.")


async def remind_tomorrow(conn: asyncpg.Connection, now: datetime | None = None) -> None:
    """Kechqurun — ertangi bron haqida: kela olmasa, bekor qilishga ulgursin va vaqt bo'shasin."""
    now = now or now_local()
    if not EVENING[0] <= now.hour < EVENING[1]:
        return
    a = datetime.combine(now.date() + timedelta(days=1), time(0), LOCAL_TZ)
    for v in await conn.fetch(
            """UPDATE shop_visits v SET day_reminded=true FROM merchants m
               WHERE m.id=v.merchant_id AND v.status='confirmed' AND NOT v.day_reminded
                 AND v.starts_at >= $1 AND v.starts_at < $2 AND v.created_at < $3
               RETURNING v.*, m.name AS merchant_name, m.address AS merchant_address""",
            a, a + timedelta(days=1), now - timedelta(hours=3)):
        await notify_client(v, "📅 Ertaga bron bor",
                            f"«{v['merchant_name']}» · {when(v)} · {v['merchant_address']}. "
                            "Kela olmasangiz, oldindan bekor qiling.")


async def tick() -> None:
    """Javobsiz bronlar, eslatmalar va unutilgan yakunlar (har 30 soniyada)."""
    from app.database import pool
    async with pool.acquire() as conn:
        expired = await conn.fetch(
            """UPDATE shop_visits SET updated_at=NOW(), cancelled_by='system',
                      cancel_reason = CASE status WHEN 'pending' THEN 'Servis vaqtida javob bermadi'
                                      ELSE 'Taklif qilingan vaqtga javob berilmadi' END,
                      status = CASE status WHEN 'pending' THEN 'rejected' ELSE 'cancelled' END
               WHERE status IN ('pending','proposed') AND respond_by < NOW() RETURNING *""")
        for v in expired:
            await emit(conn, v)
            await notify_client(v, "❌ Bron bekor bo'ldi", f"#{v['id']} · {when(v)}: {v['cancel_reason']}")
            await notify_staff(conn, v, "⏰ Bron muddati o'tdi", f"#{v['id']} · {when(v)}: {v['cancel_reason']}")
        await remind_answers(conn)
        await remind_tomorrow(conn)
        soon = await conn.fetch(
            """UPDATE shop_visits v SET reminded=true FROM merchants m
               WHERE m.id=v.merchant_id AND v.status='confirmed' AND NOT v.reminded
                 AND v.starts_at > NOW() AND v.starts_at <= NOW() + INTERVAL '1 hour'
                 AND v.created_at < v.starts_at - INTERVAL '90 minutes'
               RETURNING v.*, m.name AS merchant_name, m.address AS merchant_address""")
        for v in soon:
            await notify_client(v, "⏰ Bron vaqti yaqinlashdi",
                                f"«{v['merchant_name']}» · {when(v)} · {v['merchant_address']}")
        # Egasi yakunlashni unutgan: avval eslatma, bir kundan keyin avtomatik yakun
        for v in await conn.fetch(
                """UPDATE shop_visits SET close_reminded=true WHERE status IN ('confirmed','in_progress')
                     AND NOT close_reminded AND ends_at < NOW() - INTERVAL '1 hour' RETURNING *"""):
            await notify_staff(conn, v, "📝 Bronni yoping",
                               f"#{v['id']} · {when(v)}: «Yakunlash» yoki «Kelmadi» ni belgilang. "
                               "Bir kun ichida belgilanmasa, avtomatik yakunlanadi.")
        stale = await conn.fetch(
            """SELECT * FROM shop_visits WHERE status IN ('confirmed','in_progress')
                 AND ends_at < NOW() - INTERVAL '25 hours'""")
        for v in stale:
            try:
                await complete(conn, v, None)
            except HTTPException:
                pass  # shu orada egasi o'zi yopgan
    if expired or stale:
        log.info(f"[auto] muddati o'tgan: {len(expired)}, avto-yakun: {len(stale)}")
