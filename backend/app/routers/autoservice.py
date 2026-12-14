"""Xizmatlar API (avtoservis, sartaroshxona, go'zallik saloni, klinika...): mijoz (xizmatlar, bo'sh vaqt, bron,
mashinalar) va servis kabineti (jadval, xizmatlar, joylar — boks / usta / kreslo).

Mashina turi, raqami va mashina turiga qarab narx faqat `vehicle` kategoriyalarda (moyka, ustaxona...) ishlatiladi.

Servislar ro'yxati, sahifasi, sharhlar va sevimlilar — /market/merchants?section=auto. Mantiq — services/autoservice.py.
"""
import json
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Literal

import asyncpg
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field, field_validator, model_validator

from app.database import get_db
from app.deps import current_user
from app.security import rate_limit
from app.services import autoservice as av
from app.services import market as mk
from app.services.balance import money
from app.services.files import save_public_image
from app.utils import LOCAL_TZ, row_to_dict, rows_to_list

router = APIRouter(prefix="/auto", tags=["autoservice"])

CarClass = Literal["sedan", "suv", "minivan", "truck"]


def _plate(v: str | None) -> str | None:
    return " ".join((v or "").upper().split()) or None


def _local(v: datetime) -> datetime:
    """Mintaqasiz vaqt — Toshkent vaqti deb olinadi."""
    v = v.replace(tzinfo=LOCAL_TZ) if v.tzinfo is None else v.astimezone(LOCAL_TZ)
    return v.replace(second=0, microsecond=0)


# ── Sxemalar ─────────────────────────────────────────────────────────────────

class CarIn(BaseModel):
    model: str = Field(min_length=2, max_length=60)
    plate: str | None = Field(None, max_length=20)
    car_class: CarClass = "sedan"


class VisitIn(BaseModel):
    merchant_id: int
    service_ids: list[int] = Field(min_length=1, max_length=10)
    starts_at: datetime
    car_id: int | None = None
    car_class: CarClass | None = None  # mashinali xizmatda berilmasa — yengil
    car_model: str | None = Field(None, max_length=60)
    car_plate: str | None = Field(None, max_length=20)
    phone: str | None = Field(None, max_length=20)
    comment: str | None = Field(None, max_length=500)
    post_id: int | None = None  # mijoz tanlagan usta; berilmasa — birinchi bo'sh joy


class NoteIn(BaseModel):
    note: str | None = Field(None, max_length=300)


class RateIn(BaseModel):
    stars: int = Field(ge=1, le=5)
    comment: str | None = Field(None, max_length=500)


class ServiceIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(None, max_length=500)
    price_type: Literal["fixed", "from", "inspect"] = "fixed"
    price: Decimal | None = Field(None, ge=0, le=100_000_000)
    prices: dict[CarClass, Decimal] = Field(default_factory=dict)
    car_classes: list[CarClass] = Field(default_factory=lambda: list(av.CAR_CLASSES), min_length=1)
    duration_min: int = Field(ge=5, le=720)
    is_active: bool = True
    sort_order: int = Field(0, ge=0, le=10_000)

    @field_validator("prices")
    @classmethod
    def _prices(cls, v):
        if any(p < 0 or p > 100_000_000 for p in v.values()):
            raise ValueError("Narx noto'g'ri")
        return v

    @model_validator(mode="after")
    def _price(self):
        if self.price_type == "inspect":
            self.price, self.prices = None, {}
        elif self.price is None:
            raise ValueError("Narxini kiriting")
        return self


class PostIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    service_ids: list[int] = Field(default_factory=list, max_length=100)  # bo'sh — hamma xizmat
    is_active: bool = True
    note: str | None = Field(None, max_length=200)
    sort_order: int = Field(0, ge=0, le=10_000)
    about: str | None = Field(None, max_length=200)  # usta haqida — mijozga ko'rinadi


class WalkinIn(BaseModel):
    service_ids: list[int] = Field(min_length=1, max_length=10)
    car_class: CarClass | None = None
    car_model: str | None = Field(None, max_length=60)
    car_plate: str | None = Field(None, max_length=20)
    phone: str | None = Field(None, max_length=20)
    post_id: int | None = None


class RescheduleIn(BaseModel):
    starts_at: datetime
    post_id: int | None = None
    note: str | None = Field(None, max_length=300)


class ExtendIn(BaseModel):
    minutes: int = Field(ge=5, le=480)


class CompleteIn(BaseModel):
    final_total: Decimal | None = Field(None, ge=0, le=1_000_000_000)


class SettingsIn(BaseModel):
    auto_confirm: bool | None = None  # null — kategoriya bo'yicha


# ── Umumiy ───────────────────────────────────────────────────────────────────

async def _auto(conn, mid: int, approved: bool = True) -> asyncpg.Record:
    m = await conn.fetchrow(
        """SELECT m.*, c.name AS category, c.instant, c.vehicle FROM merchants m
           JOIN market_categories c ON c.id=m.category_id WHERE m.id=$1 AND c.section='auto'""", mid)
    if not m or (approved and m["status"] != "approved"):
        raise HTTPException(404, "Servis topilmadi")
    return m


def _car_class(m, car_class: str | None) -> str | None:
    """Mashinali xizmatda — mashina turi (berilmasa yengil), qolganlarida — None."""
    return (car_class or "sedan") if m["vehicle"] else None


async def _staff(conn, mid: int, user: dict) -> asyncpg.Record:
    m = await _auto(conn, mid, approved=False)
    if not await mk.my_role(conn, mid, user["id"]):
        raise HTTPException(403, "Bu servisni boshqarish huquqingiz yo'q")
    return m


def _ids(raw: str) -> list[int]:
    try:
        ids = [int(x) for x in raw.split(",") if x.strip()]
    except ValueError:
        raise HTTPException(422, "Xizmatlar noto'g'ri ko'rsatilgan")
    if not 1 <= len(ids) <= 10:
        raise HTTPException(422, "1 tadan 10 tagacha xizmat tanlang")
    return ids


# ── Mijoz ────────────────────────────────────────────────────────────────────

@router.get("/config")
async def config(conn: asyncpg.Connection = Depends(get_db)):
    """Bo'lim yoqilganmi va mashina turlari (ochiq ma'lumot)."""
    return {"enabled": await av.section_enabled(conn), "horizon_days": av.HORIZON_DAYS,
            "car_classes": [{"code": k, "name": v} for k, v in av.CAR_CLASSES.items()]}


@router.get("/cars")
async def my_cars(user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    return rows_to_list(await conn.fetch(
        "SELECT id, model, plate, car_class FROM user_cars WHERE user_id=$1 ORDER BY id DESC", user["id"]))


@router.post("/cars", status_code=201)
async def add_car(body: CarIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    if await conn.fetchval("SELECT COUNT(*) FROM user_cars WHERE user_id=$1", user["id"]) >= 10:
        raise HTTPException(409, "Ko'pi bilan 10 ta mashina saqlash mumkin")
    return row_to_dict(await conn.fetchrow(
        """INSERT INTO user_cars(user_id, model, plate, car_class) VALUES($1,$2,$3,$4)
           RETURNING id, model, plate, car_class""", user["id"], body.model.strip(), _plate(body.plate), body.car_class))


@router.put("/cars/{cid}")
async def edit_car(cid: int, body: CarIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    r = await conn.fetchrow(
        """UPDATE user_cars SET model=$3, plate=$4, car_class=$5 WHERE id=$1 AND user_id=$2
           RETURNING id, model, plate, car_class""",
        cid, user["id"], body.model.strip(), _plate(body.plate), body.car_class)
    if not r:
        raise HTTPException(404, "Mashina topilmadi")
    return row_to_dict(r)


@router.delete("/cars/{cid}")
async def delete_car(cid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    if not await conn.fetchval("DELETE FROM user_cars WHERE id=$1 AND user_id=$2 RETURNING id", cid, user["id"]):
        raise HTTPException(404, "Mashina topilmadi")
    return {"success": True}


@router.get("/{mid}/services")
async def services(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Xizmatlar. bookable=false — servis hali boks kiritmagan, faqat telefon orqali."""
    m = await _auto(conn, mid)
    rows = await conn.fetch(
        """SELECT * FROM shop_services WHERE merchant_id=$1 AND is_active AND deleted_at IS NULL
           ORDER BY sort_order, id""", mid)
    posts = await av.posts_for(conn, mid, [])
    usable = {i for p in posts for i in p["service_ids"]}
    anywhere = any(not p["service_ids"] for p in posts)
    out = [{**av.service_out(r), "bookable": anywhere or r["id"] in usable} for r in rows]
    # Usta tanlash: mashinasiz servisda 2 va undan ko'p usta bo'lsa (boks tanlash mijozga kerak emas)
    masters = [] if m["vehicle"] or len(posts) < 2 else [
        {"id": p["id"], "name": p["name"], "about": p["about"], "photo_url": p["photo_url"], "service_ids": list(p["service_ids"])}
        for p in posts]
    return {"services": out, "bookable": any(s["bookable"] for s in out) and m["is_open"],
            "instant": await av.is_instant(conn, m, user["id"]), "vehicle": m["vehicle"], "masters": masters}


@router.get("/{mid}/slots")
async def slots(mid: int, day: date, service_ids: str = Query(max_length=120), car_class: CarClass | None = None,
                post_id: int | None = None, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await _auto(conn, mid)
    picked = await av.pick_services(conn, mid, _ids(service_ids), _car_class(m, car_class))
    minutes = sum(s["duration_min"] for s in picked)
    return {"day": day.isoformat(), "duration_min": minutes,
            "total": float(sum((s["unit_price"] or Decimal(0)) for s in picked)),
            "price_fixed": all(s["price_type"] == "fixed" for s in picked),
            "slots": await av.day_slots(conn, m, day, [s["id"] for s in picked], minutes, client_id=user["id"], post_id=post_id)}


@router.post("/visits", status_code=201, dependencies=[Depends(rate_limit("auto-book", 10, 600))])
async def create_visit(body: VisitIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await av.ensure_section(conn)
    m = await _auto(conn, body.merchant_id)
    if await mk.my_role(conn, m["id"], user["id"]):
        raise HTTPException(409, "O'z servisingizga bron qilib bo'lmaydi — «Navbatsiz mijoz» tugmasidan foydalaning")
    if not m["is_open"]:
        raise HTTPException(409, "Servis hozir bron qabul qilmayapti")
    car = {"car_class": _car_class(m, body.car_class), "car_model": (body.car_model or "").strip() or None,
           "car_plate": _plate(body.car_plate)}
    if not m["vehicle"]:
        car = {"car_class": None, "car_model": None, "car_plate": None}
    elif body.car_id:
        c = await conn.fetchrow("SELECT * FROM user_cars WHERE id=$1 AND user_id=$2", body.car_id, user["id"])
        if not c:
            raise HTTPException(404, "Mashina topilmadi")
        car = {"car_class": c["car_class"], "car_model": c["model"], "car_plate": c["plate"]}
    picked = await av.pick_services(conn, m["id"], body.service_ids, car["car_class"])
    start, now = _local(body.starts_at), av.now_local()
    end = start + timedelta(minutes=sum(s["duration_min"] for s in picked))
    if start < now:
        raise HTTPException(422, "Bu vaqt o'tib ketgan")
    if start.date() > now.date() + timedelta(days=av.HORIZON_DAYS):
        raise HTTPException(422, f"Bron {av.HORIZON_DAYS} kundan uzoqqa qabul qilinmaydi")
    if start.minute % av.SLOT_MIN:
        raise HTTPException(422, "Vaqtni ro'yxatdan tanlang")
    if not av.fits(av.windows(m, start.date(), end.date()), start, end):
        raise HTTPException(409, "Bu vaqtda servis ishlamaydi yoki ish vaqti yetmaydi")
    posts = await av.posts_for(conn, m["id"], [s["id"] for s in picked])
    if not posts:
        raise HTTPException(409, "Bu xizmatlarni birga bron qilib bo'lmaydi — alohida bron qiling")
    if body.post_id:
        posts = [p for p in posts if p["id"] == body.post_id]
        if not posts:
            raise HTTPException(409, "Bu usta tanlangan xizmatlarni qilmaydi yoki hozir ishlamayapti — boshqasini tanlang")
    async with conn.transaction():
        # Bir mijozning parallel so'rovlari limitni aylanib o'tmasin
        await conn.execute("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", user["id"])
        n = await conn.fetchval("SELECT COUNT(*) FROM shop_visits WHERE client_id=$1 AND status = ANY($2::text[])",
                                user["id"], list(av.ACTIVE))
        if n >= av.MAX_ACTIVE:
            raise HTTPException(409, f"Sizda {n} ta faol bron bor — avval ularni yakunlang yoki bekor qiling")
        if await av.client_busy(conn, user["id"], start, end):
            raise HTTPException(409, "Bu vaqtda sizda boshqa bron bor — boshqa vaqtni tanlang")
        instant = await av.is_instant(conn, m, user["id"])
        v = await av.insert_visit(
            conn, m["id"], picked, start, status="confirmed" if instant else "pending", posts=posts,
            client_id=user["id"], respond_by=None if instant else av.respond_by(m, start, now),
            phone=body.phone or user.get("phone"), comment=(body.comment or "").strip() or None,
            post_chosen=bool(body.post_id), **car)
        if not v:
            raise HTTPException(409, ("Bu ustada bu vaqt hozirgina band bo'ldi" if body.post_id else "Bu vaqt hozirgina band bo'ldi")
                                + " — boshqasini tanlang")
    await av.emit(conn, v)
    names = ", ".join(s["name"] for s in picked)
    price = money(v["total"]) if v["price_fixed"] else (f"{money(v['total'])} dan" if v["total"] else "ko'rikdan keyin")
    text = f"#{v['id']} · {av.when(v)}\n{av.visit_lines(v, names)}\n💰 {price}"
    if body.post_id:
        text += f"\n👤 Usta: {posts[0]['name']} (mijoz o'zi tanlagan)"
    if v["comment"]:
        text += f"\n💬 {v['comment']}"
    missed = await av.missed_count(conn, user["id"])
    if missed:
        text += f"\n⚠️ Mijoz 30 kunda {missed} marta bronga kelmagan"
    if instant:
        await av.notify_staff(conn, v, "📅 Yangi bron (tasdiqlangan)", text)
    else:
        carded = await av.send_bot_card(conn, v, f"📅 Yangi bron — tasdiqlang\n\n{text}")
        await av.notify_staff(conn, v, "📅 Yangi bron — tasdiqlang", text, telegram=not carded)
    return await av.visit_full(conn, v["id"])


@router.get("/visits/my")
async def my_visits(limit: int = Query(50, ge=1, le=100), user=Depends(current_user),
                    conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT v.id, v.merchant_id, v.status, v.starts_at, v.ends_at, v.total, v.final_total, v.price_fixed,
                  v.car_class, v.car_model, v.car_plate, v.created_at, (v.rating IS NOT NULL) AS rated,
                  m.name AS merchant_name, m.logo_url
           FROM shop_visits v JOIN merchants m ON m.id=v.merchant_id
           WHERE v.client_id=$1 ORDER BY (v.status = ANY($3::text[])) DESC, v.starts_at DESC LIMIT $2""",
        user["id"], limit, list(av.ACTIVE))
    items = await av.visit_items(conn, [r["id"] for r in rows])
    return [{**av.visit_out(r), "services": [i["name"] for i in items[r["id"]]]} for r in rows]


async def _mine(conn, vid: int, user: dict) -> asyncpg.Record:
    v = await conn.fetchrow("SELECT * FROM shop_visits WHERE id=$1 AND client_id=$2", vid, user["id"])
    if not v:
        raise HTTPException(404, "Bron topilmadi")
    return v


@router.get("/visits/{vid}")
async def visit_detail(vid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _mine(conn, vid, user)
    return await av.visit_full(conn, vid)


@router.post("/visits/{vid}/cancel")
async def client_cancel(vid: int, body: NoteIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    v = await _mine(conn, vid, user)
    if not av.can_cancel(v):
        raise HTTPException(409, "Bronni endi bekor qilib bo'lmaydi — servisga qo'ng'iroq qiling"
                            if v["status"] in av.ACTIVE else "Bu bron allaqachon yopilgan")
    v = await av.move(conn, v, "cancelled", (v["status"],), (body.note or "").strip() or "Mijoz bekor qildi", "client")
    await av.emit(conn, v)
    await av.notify_staff(conn, v, "❌ Mijoz bronni bekor qildi", f"#{vid} · {av.when(v)}: {v['cancel_reason']}")
    return await av.visit_full(conn, vid)


@router.post("/visits/{vid}/accept")
async def client_accept(vid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Servis taklif qilgan vaqtga rozilik."""
    v = await av.move(conn, await _mine(conn, vid, user), "confirmed", ("proposed",))
    await av.emit(conn, v)
    await av.notify_staff(conn, v, "✅ Mijoz yangi vaqtga rozi", f"#{vid} · {av.when(v)}")
    return await av.visit_full(conn, vid)


@router.post("/visits/{vid}/rate")
async def rate(vid: int, body: RateIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    v = await _mine(conn, vid, user)
    if v["status"] != "completed":
        raise HTTPException(409, "Faqat yakunlangan bronni baholash mumkin")
    async with conn.transaction():
        if not await conn.fetchval(
                """UPDATE shop_visits SET rating=$2, review=$3, updated_at=NOW() WHERE id=$1 AND rating IS NULL
                   RETURNING id""", vid, body.stars, (body.comment or "").strip() or None):
            raise HTTPException(409, "Allaqachon baholangan")
        await conn.execute(
            """UPDATE merchants SET rating=(rating*rating_count+$2)/(rating_count+1), rating_count=rating_count+1
               WHERE id=$1""", v["merchant_id"], body.stars)
    return {"success": True}


# ── Kabinet: xizmatlar ───────────────────────────────────────────────────────

@router.get("/shops/{mid}/services")
async def shop_services(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await _staff(conn, mid, user)
    rows = await conn.fetch(
        "SELECT * FROM shop_services WHERE merchant_id=$1 AND deleted_at IS NULL ORDER BY sort_order, id", mid)
    return {"services": [av.service_out(r) for r in rows],
            "templates": [{"name": n, "price_type": t, "price": p, "duration_min": d}
                          for n, t, p, d in av.TEMPLATES.get(m["category"], [])],
            "car_classes": [{"code": k, "name": v} for k, v in av.CAR_CLASSES.items()],
            "auto_confirm": m["auto_confirm"], "instant_default": m["instant"], "vehicle": m["vehicle"],
            "category": m["category"]}


def _service_args(b: ServiceIn, vehicle: bool) -> tuple:
    """Mashinasiz xizmatda mashina turlari bo'yicha narx va cheklov saqlanmaydi."""
    prices = {k: float(v) for k, v in b.prices.items()} if vehicle else {}
    classes = list(dict.fromkeys(b.car_classes)) if vehicle else list(av.CAR_CLASSES)
    return (b.name.strip(), b.description, b.price_type, b.price, json.dumps(prices), classes,
            b.duration_min, b.is_active, b.sort_order)


@router.post("/shops/{mid}/services", status_code=201)
async def add_service(mid: int, body: ServiceIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await _staff(conn, mid, user)
    if await conn.fetchval("SELECT COUNT(*) FROM shop_services WHERE merchant_id=$1 AND deleted_at IS NULL", mid) >= 100:
        raise HTTPException(409, "Xizmatlar soni 100 tadan oshmasin")
    async with conn.transaction():
        r = await conn.fetchrow(
            """INSERT INTO shop_services(merchant_id, name, description, price_type, price, prices, car_classes,
                   duration_min, is_active, sort_order) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10) RETURNING *""",
            mid, *_service_args(body, m["vehicle"]))
        # Joy (boks / usta) kiritilmaguncha bron qilib bo'lmaydi — birinchi xizmat bilan bittasi o'zi ochiladi
        await conn.execute(
            """INSERT INTO shop_posts(merchant_id, name) SELECT $1, $2
               WHERE NOT EXISTS(SELECT 1 FROM shop_posts WHERE merchant_id=$1)""",
            mid, f"1-{av.POST_WORD[m['vehicle']]}")
    return av.service_out(r)


@router.put("/shops/{mid}/services/{sid}")
async def edit_service(mid: int, sid: int, body: ServiceIn, user=Depends(current_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    m = await _staff(conn, mid, user)
    r = await conn.fetchrow(
        """UPDATE shop_services SET name=$3, description=$4, price_type=$5, price=$6, prices=$7::jsonb, car_classes=$8,
               duration_min=$9, is_active=$10, sort_order=$11
           WHERE id=$2 AND merchant_id=$1 AND deleted_at IS NULL RETURNING *""", mid, sid, *_service_args(body, m["vehicle"]))
    if not r:
        raise HTTPException(404, "Xizmat topilmadi")
    return av.service_out(r)


@router.delete("/shops/{mid}/services/{sid}")
async def delete_service(mid: int, sid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Mavjud bronlarga ta'sir qilmaydi (ularda nom va narx nusxasi bor)."""
    await _staff(conn, mid, user)
    if not await conn.fetchval(
            """UPDATE shop_services SET deleted_at=NOW() WHERE id=$2 AND merchant_id=$1 AND deleted_at IS NULL
               RETURNING id""", mid, sid):
        raise HTTPException(404, "Xizmat topilmadi")
    return {"success": True}


# ── Kabinet: joylar (boks / usta / kreslo) ─────────────────────────────────────────────────────────

async def _check_post_services(conn, mid: int, ids: list[int]) -> list[int]:
    ids = list(dict.fromkeys(ids))
    n = await conn.fetchval(
        "SELECT COUNT(*) FROM shop_services WHERE merchant_id=$1 AND id = ANY($2::int[]) AND deleted_at IS NULL", mid, ids)
    if n != len(ids):
        raise HTTPException(422, "Tanlangan xizmatlardan biri topilmadi")
    return ids


@router.get("/shops/{mid}/posts")
async def posts(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff(conn, mid, user)
    return rows_to_list(await conn.fetch(
        """SELECT id, name, is_active, note, sort_order, about, photo_url,
                  ARRAY(SELECT s.id FROM shop_services s WHERE s.id = ANY(p.service_ids) AND s.deleted_at IS NULL) AS service_ids,
                  cardinality(service_ids)=0 AS all_services
           FROM shop_posts p WHERE merchant_id=$1 AND deleted_at IS NULL ORDER BY sort_order, id""", mid))


@router.post("/shops/{mid}/posts", status_code=201)
async def add_post(mid: int, body: PostIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff(conn, mid, user)
    if await conn.fetchval("SELECT COUNT(*) FROM shop_posts WHERE merchant_id=$1 AND deleted_at IS NULL", mid) >= 30:
        raise HTTPException(409, "Joylar soni 30 tadan oshmasin")
    return row_to_dict(await conn.fetchrow(
        """INSERT INTO shop_posts(merchant_id, name, service_ids, is_active, note, sort_order, about)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id, name, service_ids, is_active, note, sort_order, about, photo_url""",
        mid, body.name.strip(), await _check_post_services(conn, mid, body.service_ids), body.is_active, body.note,
        body.sort_order, (body.about or "").strip() or None))


@router.put("/shops/{mid}/posts/{pid}")
async def edit_post(mid: int, pid: int, body: PostIn, user=Depends(current_user),
                    conn: asyncpg.Connection = Depends(get_db)):
    """Yopilsa (is_active=false) yangi bron tushmaydi; mavjud bronlar qoladi — soni `upcoming` da qaytadi."""
    await _staff(conn, mid, user)
    r = await conn.fetchrow(
        """UPDATE shop_posts SET name=$3, service_ids=$4, is_active=$5, note=$6, sort_order=$7, about=$8
           WHERE id=$2 AND merchant_id=$1 AND deleted_at IS NULL
           RETURNING id, name, service_ids, is_active, note, sort_order, about, photo_url""",
        mid, pid, body.name.strip(), await _check_post_services(conn, mid, body.service_ids), body.is_active, body.note,
        body.sort_order, (body.about or "").strip() or None)
    if not r:
        raise HTTPException(404, "Joy topilmadi")
    return {**row_to_dict(r), "upcoming": await _upcoming(conn, pid)}


@router.post("/shops/{mid}/posts/{pid}/photo")
async def post_photo(mid: int, pid: int, file: UploadFile = File(...), user=Depends(current_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    """Usta rasmi — mijoz bron qilishda ko'radi."""
    await _staff(conn, mid, user)
    if not await conn.fetchval("SELECT 1 FROM shop_posts WHERE id=$2 AND merchant_id=$1 AND deleted_at IS NULL", mid, pid):
        raise HTTPException(404, "Joy topilmadi")
    url = await save_public_image(file, f"master{pid}")
    await conn.execute("UPDATE shop_posts SET photo_url=$2 WHERE id=$1", pid, url)
    return {"photo_url": url}


@router.delete("/shops/{mid}/posts/{pid}/photo")
async def post_photo_delete(mid: int, pid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff(conn, mid, user)
    if not await conn.fetchval("UPDATE shop_posts SET photo_url=NULL WHERE id=$2 AND merchant_id=$1 AND deleted_at IS NULL "
                               "RETURNING id", mid, pid):
        raise HTTPException(404, "Joy topilmadi")
    return {"success": True}


async def _upcoming(conn, pid: int) -> int:
    return await conn.fetchval("SELECT COUNT(*) FROM shop_visits WHERE post_id=$1 AND status = ANY($2::text[])",
                               pid, list(av.ACTIVE))


@router.delete("/shops/{mid}/posts/{pid}")
async def delete_post(mid: int, pid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff(conn, mid, user)
    async with conn.transaction():
        # FOR UPDATE: shu payt tushayotgan bron (FK → KEY SHARE) bilan poyga bo'lmasin
        if not await conn.fetchval("SELECT id FROM shop_posts WHERE id=$2 AND merchant_id=$1 AND deleted_at IS NULL "
                                   "FOR UPDATE", mid, pid):
            raise HTTPException(404, "Joy topilmadi")
        n = await _upcoming(conn, pid)
        if n:
            raise HTTPException(409, f"Bu joyda {n} ta faol bron bor — avval ularni boshqa joyga o'tkazing")
        await conn.execute("UPDATE shop_posts SET deleted_at=NOW(), is_active=false WHERE id=$1", pid)
    return {"success": True}


@router.put("/shops/{mid}/settings")
async def shop_settings(mid: int, body: SettingsIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    m = await _staff(conn, mid, user)
    if await mk.my_role(conn, mid, user["id"]) != "owner":
        raise HTTPException(403, "Sozlamani faqat servis egasi o'zgartiradi")
    await conn.execute("UPDATE merchants SET auto_confirm=$2, updated_at=NOW() WHERE id=$1", mid, body.auto_confirm)
    return {"auto_confirm": body.auto_confirm, "instant_default": m["instant"]}


# ── Kabinet: jadval va bronlar ───────────────────────────────────────────────

_SHOP_VISITS = """SELECT v.*, p.name AS post_name, u.first_name AS client_name, COALESCE(v.phone, u.phone) AS client_phone
                  FROM shop_visits v JOIN shop_posts p ON p.id=v.post_id LEFT JOIN users u ON u.id=v.client_id"""


async def _visits_out(conn, rows) -> list[dict]:
    items = await av.visit_items(conn, [r["id"] for r in rows])
    return [{**av.visit_out(r), "services": [i["name"] for i in items[r["id"]]]} for r in rows]


@router.get("/shops/{mid}/board")
async def board(mid: int, day: date | None = None, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Kunlik jadval: bokslar, ish oraliqlari va shu kunga tegadigan bronlar."""
    m = await _staff(conn, mid, user)
    day = day or av.now_local().date()
    a = datetime.combine(day, time(0), LOCAL_TZ)
    b = a + timedelta(days=1)
    rows = await conn.fetch(
        _SHOP_VISITS + """ WHERE v.merchant_id=$1 AND v.starts_at < $3 AND v.ends_at > $2
             AND v.status NOT IN ('rejected','cancelled') ORDER BY v.starts_at""", mid, a, b)
    return {"day": day.isoformat(), "now": av.now_local().isoformat(), "is_open": m["is_open"],
            "windows": [{"from": max(s, a).isoformat(), "to": min(e, b).isoformat()}
                        for s, e in av.windows(m, day, day) if s < b and e > a],
            "posts": rows_to_list(await conn.fetch(
                """SELECT id, name, is_active, note FROM shop_posts p WHERE merchant_id=$1
                     AND (deleted_at IS NULL OR id = ANY($2::int[])) ORDER BY sort_order, id""",
                mid, [r["post_id"] for r in rows])),
            "visits": await _visits_out(conn, rows)}


@router.get("/shops/{mid}/visits")
async def shop_visits(mid: int, status: Literal["new", "active", "done", "all"] = "active",
                      days: int | None = Query(None, ge=1, le=365),
                      page: int = Query(1, ge=1), limit: int = Query(50, ge=1, le=100),
                      user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """days — faqat oxirgi shuncha kun (hisobotni Excel'ga yuklash uchun, /stats bilan bir xil oraliq)."""
    await _staff(conn, mid, user)
    since = av.since(days) if days else None
    st = {"new": ["pending"], "active": list(av.ACTIVE), "done": ["completed", "rejected", "cancelled", "no_show"],
          "all": list(av.STATUS_NAMES)}[status]
    order = "v.starts_at" if status in ("new", "active") else "v.starts_at DESC"
    rows = await conn.fetch(
        _SHOP_VISITS + f""" WHERE v.merchant_id=$1 AND v.status = ANY($2::text[])
              AND ($5::timestamptz IS NULL OR v.starts_at >= $5) ORDER BY {order}, v.id LIMIT $3 OFFSET $4""",
        mid, st, limit, (page - 1) * limit, since)
    total = await conn.fetchval(
        """SELECT COUNT(*) FROM shop_visits WHERE merchant_id=$1 AND status = ANY($2::text[])
             AND ($3::timestamptz IS NULL OR starts_at >= $3)""", mid, st, since)
    return {"items": await _visits_out(conn, rows), "total": total}


async def _shop_visit(conn, mid: int, vid: int, user: dict) -> asyncpg.Record:
    await _staff(conn, mid, user)
    v = await conn.fetchrow("SELECT * FROM shop_visits WHERE id=$1 AND merchant_id=$2", vid, mid)
    if not v:
        raise HTTPException(404, "Bron topilmadi")
    return v


async def _visit_services(conn, vid: int) -> list[int]:
    return [r["service_id"] for r in await conn.fetch(
        "SELECT service_id FROM shop_visit_items WHERE visit_id=$1 AND service_id IS NOT NULL", vid)]


@router.get("/shops/{mid}/visits/{vid}")
async def shop_visit(mid: int, vid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _shop_visit(conn, mid, vid, user)
    return await av.visit_full(conn, vid, "staff")


@router.get("/shops/{mid}/visits/{vid}/slots")
async def shop_move_slots(mid: int, vid: int, day: date, user=Depends(current_user),
                          conn: asyncpg.Connection = Depends(get_db)):
    """Bronni ko'chirish uchun shu kundagi vaqtlar (bronning o'zi band hisoblanmaydi)."""
    v = await _shop_visit(conn, mid, vid, user)
    m = await _auto(conn, mid, approved=False)
    ids = await _visit_services(conn, vid)
    minutes = int((v["ends_at"] - v["starts_at"]).total_seconds() // 60)
    return {"day": day.isoformat(), "duration_min": minutes,
            "slots": await av.day_slots(conn, m, day, ids, minutes, move_id=vid)}


@router.post("/shops/{mid}/walkin", status_code=201)
async def walkin(mid: int, body: WalkinIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Navbatsiz kelgan mijoz: hozirdan boshlab joy band bo'ladi. Xizmat haqi olinmaydi."""
    m = await _staff(conn, mid, user)
    car_class = _car_class(m, body.car_class)
    picked = await av.pick_services(conn, mid, body.service_ids, car_class)
    posts = await av.posts_for(conn, mid, [s["id"] for s in picked])
    if body.post_id:
        posts = [p for p in posts if p["id"] == body.post_id]
        if not posts:
            raise HTTPException(409, "Bu joyda tanlangan xizmat bajarilmaydi yoki u yopiq")
    v = await av.insert_visit(
        conn, mid, picked, av.now_local().replace(second=0, microsecond=0), status="in_progress", posts=posts,
        source="walkin", car_class=car_class, car_model=(body.car_model or "").strip() or None if car_class else None,
        car_plate=_plate(body.car_plate) if car_class else None, phone=body.phone)
    if not v:
        raise HTTPException(409, "Bo'sh joy yo'q yoki ish tugaguncha navbatdagi bron vaqti kelib qoladi")
    await av.emit(conn, v)
    return await av.visit_full(conn, v["id"], "staff")


@router.post("/shops/{mid}/visits/{vid}/confirm")
async def shop_confirm(mid: int, vid: int, body: NoteIn, user=Depends(current_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    await av.confirm(conn, await _shop_visit(conn, mid, vid, user), (body.note or "").strip() or None)
    return await av.visit_full(conn, vid, "staff")


@router.post("/shops/{mid}/visits/{vid}/reject")
async def shop_reject(mid: int, vid: int, body: NoteIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    await av.reject(conn, await _shop_visit(conn, mid, vid, user), (body.note or "").strip() or "Bu vaqtga joy yo'q")
    return await av.visit_full(conn, vid, "staff")


@router.post("/shops/{mid}/visits/{vid}/reschedule")
async def shop_reschedule(mid: int, vid: int, body: RescheduleIn, user=Depends(current_user),
                          conn: asyncpg.Connection = Depends(get_db)):
    """Joy yoki vaqtni o'zgartirish. Vaqt o'zgarsa — mijoz roziligi so'raladi (proposed); faqat joy — darhol."""
    v = await _shop_visit(conn, mid, vid, user)
    start, now = _local(body.starts_at), av.now_local()
    new_time = start != v["starts_at"]
    if new_time and v["status"] not in ("pending", "proposed", "confirmed"):
        raise HTTPException(409, "Bu bronning vaqtini o'zgartirib bo'lmaydi")
    if v["status"] not in av.ACTIVE:
        raise HTTPException(409, "Bu bron yopilgan")
    if new_time and start < now:
        raise HTTPException(422, "Bu vaqt o'tib ketgan")
    end = start + (v["ends_at"] - v["starts_at"])
    posts = await av.posts_for(conn, mid, await _visit_services(conn, vid))
    if body.post_id:
        posts = [p for p in posts if p["id"] == body.post_id]
    else:
        posts.sort(key=lambda p: p["id"] != v["post_id"])  # imkon bo'lsa — o'sha boksda
    busy = await av.busy_ranges(conn, mid, start, end, exclude=vid)
    p = next((p for p in posts if av.is_free(busy.get(p["id"], []), start, end)), None)
    if not p:
        raise HTTPException(409, "Bu vaqtda mos bo'sh joy yo'q")
    try:
        row = await conn.fetchrow(
            """UPDATE shop_visits SET post_id=$2, starts_at=$3, ends_at=$4, updated_at=NOW(),
                   merchant_note=COALESCE($5, merchant_note),
                   status = CASE WHEN $6 THEN 'proposed' ELSE status END,
                   orig_starts_at = CASE WHEN $6 THEN COALESCE(orig_starts_at, starts_at) ELSE orig_starts_at END,
                   respond_by = CASE WHEN $6 THEN $7::timestamptz ELSE respond_by END,
                   reminded = CASE WHEN $6 THEN false ELSE reminded END,
                   day_reminded = CASE WHEN $6 THEN false ELSE day_reminded END,
                   answer_reminded = CASE WHEN $6 THEN false ELSE answer_reminded END
               WHERE id=$1 AND status=$8 RETURNING *""",
            vid, p["id"], start, end, (body.note or "").strip() or None, new_time,
            min(now + timedelta(hours=av.PROPOSE_HOURS), start), v["status"])
    except asyncpg.ExclusionViolationError:
        raise HTTPException(409, "Bu vaqt hozirgina band bo'ldi")
    if not row:
        raise HTTPException(409, "Bron holati o'zgargan — sahifani yangilang")
    await av.emit(conn, row)
    if new_time:
        await av.notify_client(row, "🕐 Servis boshqa vaqt taklif qildi",
                               f"#{vid}: {av.when(v)} o'rniga {av.when(row)}. Rozimisiz? {body.note or ''}".strip())
    elif v["post_chosen"] and row["post_id"] != v["post_id"]:
        await av.notify_client(row, "👤 Ustangiz o'zgardi",
                               f"#{vid} ({av.when(row)}): sizni {p['name']} qabul qiladi. {body.note or ''}".strip())
    return await av.visit_full(conn, vid, "staff")


@router.post("/shops/{mid}/visits/{vid}/start")
async def shop_start(mid: int, vid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    v = await av.move(conn, await _shop_visit(conn, mid, vid, user), "in_progress", ("confirmed",))
    await av.emit(conn, v)
    return await av.visit_full(conn, vid, "staff")


@router.post("/shops/{mid}/visits/{vid}/extend")
async def shop_extend(mid: int, vid: int, body: ExtendIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    """Ish cho'zildi: tugash vaqti suriladi (navbatdagi bronga tegib qolsa — 409)."""
    await _shop_visit(conn, mid, vid, user)
    try:
        v = await conn.fetchrow(
            """UPDATE shop_visits SET ends_at=GREATEST(ends_at, date_trunc('minute', NOW())) + make_interval(mins => $2),
                   updated_at=NOW() WHERE id=$1 AND status='in_progress' RETURNING *""", vid, body.minutes)
    except asyncpg.ExclusionViolationError:
        raise HTTPException(409, "Navbatdagi bron vaqtiga tegib qoladi — avval uni boshqa joyga o'tkazing")
    if not v:
        raise HTTPException(409, "Faqat bajarilayotgan ishni cho'zish mumkin")
    await av.emit(conn, v)
    return await av.visit_full(conn, vid, "staff")


@router.post("/shops/{mid}/visits/{vid}/complete")
async def shop_complete(mid: int, vid: int, body: CompleteIn, user=Depends(current_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    """Yakunlash. Narxi aniq bo'lmagan xizmat bo'lsa — yakuniy summa majburiy."""
    v = await _shop_visit(conn, mid, vid, user)
    if v["status"] == "confirmed" and v["starts_at"] > av.now_local() + timedelta(hours=1):
        raise HTTPException(409, "Bron vaqti hali kelmagan")
    if v["status"] == "no_show" and av.now_local() - v["starts_at"] > av.REOPEN:
        raise HTTPException(409, "«Kelmadi» belgisini 2 kun ichida o'zgartirish mumkin")
    if not v["price_fixed"] and body.final_total is None:
        raise HTTPException(422, "Yakuniy summani kiriting")
    await av.complete(conn, v, body.final_total)
    return await av.visit_full(conn, vid, "staff")


@router.post("/shops/{mid}/visits/{vid}/no-show")
async def shop_no_show(mid: int, vid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    v = await _shop_visit(conn, mid, vid, user)
    if v["status"] == "confirmed" and av.now_local() < v["starts_at"] + timedelta(minutes=15):
        raise HTTPException(409, "Kelmadi deb belgilash uchun bron vaqtidan 15 daqiqa o'tsin")
    v = await av.move(conn, v, "no_show", ("confirmed",), "Mijoz kelmadi", "merchant")
    await av.emit(conn, v)
    if v["client_id"]:
        n = await av.missed_count(conn, v["client_id"])
        rule = ("Endi bronlaringiz darhol emas, servis tasdiqlagandan keyin kuchga kiradi." if n >= av.NO_SHOW_LIMIT else
                f"30 kunda {av.NO_SHOW_LIMIT} marta kelmasangiz, bronlaringiz darhol tasdiqlanmaydi (hozir {n}).")
        await av.notify_client(v, "Bronga kelmadingiz",
                               f"#{vid} · {av.when(v)}. Xato bo'lsa, servis bilan bog'laning. {rule}")
    return await av.visit_full(conn, vid, "staff")


@router.post("/shops/{mid}/visits/{vid}/cancel")
async def shop_cancel(mid: int, vid: int, body: NoteIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    reason = (body.note or "").strip()
    if not reason:
        raise HTTPException(422, "Bekor qilish sababini yozing")
    v = await av.move(conn, await _shop_visit(conn, mid, vid, user), "cancelled",
                      ("proposed", "confirmed", "in_progress"), reason, "merchant")
    await av.emit(conn, v)
    await av.notify_client(v, "❌ Bron bekor qilindi", f"#{vid} · {av.when(v)}: {reason}")
    return await av.visit_full(conn, vid, "staff")


@router.get("/shops/{mid}/stats")
async def stats(mid: int, days: int = Query(30, ge=1, le=365), user=Depends(current_user),
                conn: asyncpg.Connection = Depends(get_db)):
    """Hisobot: tushum, bronlar, kelmaganlar, eng ko'p xizmatlar (ilova va navbatsiz birga) va oldingi davr."""
    await _staff(conn, mid, user)
    since = av.since(days)
    s = await conn.fetchrow(
        """SELECT COUNT(*) FILTER (WHERE status='completed') AS done,
                  COUNT(*) FILTER (WHERE status='completed' AND source='walkin') AS walkins,
                  COUNT(*) FILTER (WHERE status='no_show') AS no_shows,
                  COUNT(*) FILTER (WHERE status IN ('cancelled','rejected')) AS cancelled,
                  COUNT(*) FILTER (WHERE status='rejected' AND cancelled_by='system') AS unanswered,
                  COALESCE(SUM(final_total) FILTER (WHERE status='completed'), 0) AS revenue
           FROM shop_visits WHERE merchant_id=$1 AND starts_at >= $2""", mid, since)
    # Oldingi davr — xuddi shu uzunlikda va shu soatgacha, aks holda tugamagan kun har doim "kam" ko'rinadi
    back = timedelta(days=days)
    prev = await conn.fetchrow(
        """SELECT COUNT(*) AS done, COALESCE(SUM(final_total), 0) AS revenue FROM shop_visits
           WHERE merchant_id=$1 AND status='completed' AND starts_at >= $2 AND starts_at < $3""",
        mid, since - back, av.now_local() - back)
    hours = await conn.fetch(
        """SELECT EXTRACT(HOUR FROM starts_at AT TIME ZONE 'Asia/Tashkent')::int AS hour, COUNT(*) AS n
           FROM shop_visits WHERE merchant_id=$1 AND status='completed' AND starts_at >= $2
           GROUP BY 1 ORDER BY n DESC, hour LIMIT 5""", mid, since)
    fee = await conn.fetchval(
        """SELECT COALESCE(-SUM(t.amount), 0) FROM balance_tx t JOIN shop_visits v ON v.id=t.ref_id
           WHERE t.ref_type='shop_visit' AND v.merchant_id=$1 AND v.starts_at >= $2""", mid, since)
    daily = await conn.fetch(
        """SELECT (starts_at AT TIME ZONE 'Asia/Tashkent')::date AS day, COUNT(*) AS visits, SUM(final_total) AS revenue
           FROM shop_visits WHERE merchant_id=$1 AND status='completed' AND starts_at >= $2 GROUP BY 1 ORDER BY 1""",
        mid, since)
    top = await conn.fetch(
        """SELECT i.name, COUNT(*) AS n FROM shop_visit_items i JOIN shop_visits v ON v.id=i.visit_id
           WHERE v.merchant_id=$1 AND v.status='completed' AND v.starts_at >= $2 GROUP BY i.name ORDER BY n DESC LIMIT 10""",
        mid, since)
    return {**row_to_dict(s), "prev": row_to_dict(prev), "hours": rows_to_list(hours), "fee": float(fee), "daily": rows_to_list(daily), "top": rows_to_list(top)}
