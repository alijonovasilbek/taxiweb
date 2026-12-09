"""Sanatoriyalar va dam olish maskanlari: 3D hudud rejasi, xona turlari, bo'sh joylar va bron.

Sanatoriya — Market'dagi `merchants` yozuvi, kategoriyasi section='resort' (egasi, xodimlari, admin tasdiqlashi,
balans va xizmat haqi do'konlarniki bilan bir xil). Hudud rejasini admin chizadi (PUT /admin/market/merchants/{id}/plan),
mijoz ilovasi uni /resorts/{id}/view sahifasida 3D'da ko'radi.

Bron holatlari: pending (sanatoriya javobini kutmoqda) → confirmed → completed; yoki rejected / cancelled.
Bo'sh xona: xona turining soni − sana oralig'i kesishgan pending+confirmed bronlardagi xonalar yig'indisi.
"""
import json
import os
import re
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

import asyncpg
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, Field, field_validator, model_validator

from app.database import get_db
from app.deps import current_user
from app.log import log
from app.security import rate_limit
from app.services import market as mk
from app.services.balance import money
from app.services.files import save_public_image
from app.utils import row_to_dict, rows_to_list

router = APIRouter(prefix="/resorts", tags=["resorts"])

STATIC = os.path.join(os.path.dirname(os.path.dirname(__file__)), "static")
TZ = timezone(timedelta(hours=5))  # Asia/Tashkent
ACTIVE = ("pending", "confirmed")
STATUS_NAMES = {"pending": "Sanatoriya javobini kutmoqda", "confirmed": "Tasdiqlandi", "completed": "Yakunlandi",
                "rejected": "Rad etildi", "cancelled": "Bekor qilindi"}

# Hudud rejasidagi obyekt turlari — admin muharriri ham, 3D ko'ruvchi ham shu ro'yxatdan foydalanadi.
# kind: qanday chiziladi (block — qavatli bino, flat — yer qoplamasi, qolganlari — maxsus model)
PLAN_TYPES: dict[str, dict] = {
    "building":   {"label": "Turar joy korpusi", "color": "#efe7da", "kind": "block", "w": 40, "d": 14, "floors": 3},
    "treatment":  {"label": "Davolash korpusi", "color": "#dbe9f4", "kind": "block", "w": 30, "d": 16, "floors": 2},
    "dining":     {"label": "Oshxona / restoran", "color": "#f4dcc4", "kind": "block", "w": 24, "d": 16, "floors": 1},
    "reception":  {"label": "Qabulxona", "color": "#e5def2", "kind": "block", "w": 16, "d": 12, "floors": 2},
    "other":      {"label": "Boshqa bino", "color": "#dcdcdc", "kind": "block", "w": 12, "d": 10, "floors": 1},
    "pool":       {"label": "Basseyn", "color": "#36a9e1", "kind": "pool", "w": 25, "d": 12},
    "road":       {"label": "Yo'l", "color": "#5b5e63", "kind": "flat", "w": 60, "d": 7},
    "path":       {"label": "Piyoda yo'lak", "color": "#d8c9ab", "kind": "flat", "w": 40, "d": 3},
    "green":      {"label": "Gazon / park", "color": "#86c06c", "kind": "flat", "w": 40, "d": 30},
    "trees":      {"label": "Daraxtlar", "color": "#3f8f45", "kind": "trees", "w": 20, "d": 20},
    "water":      {"label": "Ko'l / suv havzasi", "color": "#4aa3d8", "kind": "water", "w": 40, "d": 25},
    "beach":      {"label": "Plyaj", "color": "#ecd9a0", "kind": "flat", "w": 30, "d": 12},
    "parking":    {"label": "Avtoturargoh", "color": "#8a8d91", "kind": "parking", "w": 30, "d": 18},
    "sport":      {"label": "Sport maydoni", "color": "#cf7a45", "kind": "sport", "w": 28, "d": 15},
    "playground": {"label": "Bolalar maydonchasi", "color": "#f2c14e", "kind": "playground", "w": 14, "d": 14},
    "fountain":   {"label": "Favvora", "color": "#9fd3ee", "kind": "fountain", "w": 8, "d": 8, "shape": "circle"},
    "gazebo":     {"label": "Shiypon / besedka", "color": "#b58a5a", "kind": "gazebo", "w": 6, "d": 6},
    "gate":       {"label": "Kirish darvozasi", "color": "#7a6a5a", "kind": "gate", "w": 12, "d": 2},
}
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


# ── Sxemalar ─────────────────────────────────────────────────────────────────

class PlanObject(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    type: str
    x: float = Field(ge=-3000, le=3000)
    z: float = Field(ge=-3000, le=3000)
    w: float = Field(ge=0.5, le=2000)
    d: float = Field(ge=0.5, le=2000)
    rot: float = Field(0, ge=-360, le=360)
    floors: int = Field(1, ge=0, le=30)
    shape: str = Field("rect", pattern="^(rect|circle)$")
    label: str | None = Field(None, max_length=60)
    info: str | None = Field(None, max_length=300)
    color: str | None = None

    @field_validator("type")
    @classmethod
    def _type(cls, v: str) -> str:
        if v not in PLAN_TYPES:
            raise ValueError("Noma'lum obyekt turi")
        return v

    @field_validator("color")
    @classmethod
    def _color(cls, v: str | None) -> str | None:
        if v and not HEX.match(v):
            raise ValueError("Rang #rrggbb ko'rinishida bo'lsin")
        return v or None


class PlanIn(BaseModel):
    w: float = Field(200, ge=20, le=3000)
    d: float = Field(150, ge=20, le=3000)
    north: float = Field(0, ge=-360, le=360, description="Shimol yo'nalishi (gradus), kompas uchun")
    objects: list[PlanObject] = Field(default_factory=list, max_length=400)

    @model_validator(mode="after")
    def _ids(self):
        ids = [o.id for o in self.objects]
        if len(ids) != len(set(ids)):
            raise ValueError("Obyekt identifikatorlari takrorlanmasin")
        return self


class RoomIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(None, max_length=1500)
    price: Decimal = Field(ge=0, le=100_000_000)
    capacity: int = Field(2, ge=1, le=20)
    quantity: int = Field(1, ge=0, le=1000)
    amenities: list[str] = Field(default_factory=list, max_length=20)
    building: str | None = Field(None, max_length=40)
    is_active: bool = True
    sort_order: int = 0

    @field_validator("amenities")
    @classmethod
    def _am(cls, v: list[str]) -> list[str]:
        return [a.strip()[:40] for a in v if a and a.strip()]


class BookingIn(BaseModel):
    room_id: int
    check_in: date
    check_out: date
    guests: int = Field(ge=1, le=20)
    rooms: int = Field(1, ge=1, le=10)
    phone: str | None = Field(None, max_length=20)
    comment: str | None = Field(None, max_length=500)
    # Qavat sxemasidan tanlangan aniq xonalar (bo'sh bo'lsa — tizim bo'sh xonani o'zi beradi)
    unit_ids: list[int] = Field(default_factory=list, max_length=10)


class UnitIn(BaseModel):
    room_id: int
    number: str = Field(min_length=1, max_length=12)
    floor: int = Field(1, ge=-3, le=60)
    building: str | None = Field(None, max_length=40)
    is_active: bool = True
    note: str | None = Field(None, max_length=200)


class UnitsBulkIn(BaseModel):
    """Bir yo'la xonalar: masalan 2–4-qavat, har qavatda 10 ta → 201…210, 301…310, 401…410."""
    room_id: int
    building: str | None = Field(None, max_length=40)
    floor_from: int = Field(ge=-3, le=60)
    floor_to: int = Field(ge=-3, le=60)
    per_floor: int = Field(ge=1, le=60)
    start: int = Field(1, ge=0, le=99)


class UnitsIn(BaseModel):
    unit_ids: list[int] = Field(min_length=1, max_length=10)


class NoteIn(BaseModel):
    note: str | None = Field(None, max_length=500)


class RateIn(BaseModel):
    stars: int = Field(ge=1, le=5)
    comment: str | None = Field(None, max_length=500)


# ── Yordamchilar ─────────────────────────────────────────────────────────────

def today() -> date:
    return datetime.now(TZ).date()


def plan_defaults() -> dict:
    return {"w": 200, "d": 150, "north": 0, "objects": []}


def _plan(raw) -> dict:
    if raw is None:
        return plan_defaults()
    return json.loads(raw) if isinstance(raw, str) else raw


async def _resort(conn, mid: int, approved: bool = True) -> asyncpg.Record:
    m = await conn.fetchrow(
        """SELECT m.*, c.name AS category FROM merchants m JOIN market_categories c ON c.id=m.category_id
           WHERE m.id=$1 AND c.section='resort'""", mid)
    if not m or (approved and m["status"] != "approved"):
        raise HTTPException(404, "Sanatoriya topilmadi")
    return m


async def _staff_resort(conn, mid: int, user: dict) -> asyncpg.Record:
    m = await _resort(conn, mid, approved=False)
    if not await mk.my_role(conn, mid, user["id"]):
        raise HTTPException(403, "Bu sanatoriyani boshqarish huquqingiz yo'q")
    return m


async def booked_rooms(conn, room_id: int, cin: date, cout: date, exclude: int | None = None) -> int:
    """Shu xona turidan sana oralig'i bilan kesishgan faol bronlardagi xonalar soni."""
    return int(await conn.fetchval(
        """SELECT COALESCE(SUM(rooms), 0) FROM resort_bookings
           WHERE room_id=$1 AND status = ANY($2::text[]) AND check_in < $4 AND check_out > $3
             AND ($5::int IS NULL OR id <> $5)""", room_id, list(ACTIVE), cin, cout, exclude))


async def busy_units(conn, mid: int, cin: date, cout: date, exclude: int | None = None) -> dict[int, int]:
    """Sana oralig'ida band xonalar: {xona_id: bron_id} (pending/confirmed, kesishgan)."""
    rows = await conn.fetch(
        """SELECT u AS unit_id, id FROM resort_bookings, unnest(unit_ids) AS u
           WHERE merchant_id=$1 AND status = ANY($2::text[]) AND check_in < $4 AND check_out > $3
             AND ($5::int IS NULL OR id <> $5)""", mid, list(ACTIVE), cin, cout, exclude)
    return {r["unit_id"]: r["id"] for r in rows}


async def free_units(conn, room, cin: date, cout: date, exclude: int | None = None) -> list[asyncpg.Record]:
    busy = await busy_units(conn, room["merchant_id"], cin, cout, exclude)
    rows = await conn.fetch(
        "SELECT * FROM resort_units WHERE room_id=$1 AND is_active ORDER BY floor, length(number), number", room["id"])
    return [u for u in rows if u["id"] not in busy]


async def has_units(conn, room_id: int) -> bool:
    return bool(await conn.fetchval("SELECT EXISTS(SELECT 1 FROM resort_units WHERE room_id=$1)", room_id))


async def sync_quantity(conn, room_id: int) -> None:
    """Xona turida alohida xonalar bo'lsa — soni = faol xonalar soni."""
    if await has_units(conn, room_id):
        await conn.execute(
            """UPDATE resort_rooms SET quantity=(SELECT COUNT(*) FROM resort_units WHERE room_id=$1 AND is_active)
               WHERE id=$1""", room_id)


def _check_dates(cin: date, cout: date) -> int:
    if cin < today():
        raise HTTPException(422, "Kelish sanasi o'tib ketgan")
    if cout <= cin:
        raise HTTPException(422, "Ketish sanasi kelish sanasidan keyin bo'lsin")
    nights = (cout - cin).days
    if nights > 60:
        raise HTTPException(422, "Bir bron 60 kechadan oshmasin")
    if cin > today() + timedelta(days=365):
        raise HTTPException(422, "Bron bir yildan uzoq oldinga qabul qilinmaydi")
    return nights


def _room_out(r) -> dict:
    d = row_to_dict(r)
    imgs = d.get("images")
    d["images"] = json.loads(imgs) if isinstance(imgs, str) else (imgs or [])
    return d


async def _booking_full(conn, bid: int, viewer: str = "client") -> dict:
    b = await conn.fetchrow(
        """SELECT b.*, r.name AS room_name, r.image_url AS room_image, r.capacity, r.building,
                  m.name AS merchant_name, m.phone AS merchant_phone, m.address AS merchant_address, m.lat, m.lng,
                  m.logo_url, m.check_in_time, m.check_out_time,
                  u.first_name AS client_name, u.last_name AS client_last, u.phone AS client_phone
           FROM resort_bookings b JOIN resort_rooms r ON r.id=b.room_id JOIN merchants m ON m.id=b.merchant_id
           JOIN users u ON u.id=b.client_id WHERE b.id=$1""", bid)
    if not b:
        raise HTTPException(404, "Bron topilmadi")
    d = row_to_dict(b)
    d["status_name"] = STATUS_NAMES.get(d["status"], d["status"])
    d["units"] = rows_to_list(await conn.fetch(
        """SELECT id, number, floor, building FROM resort_units WHERE id = ANY($1::int[])
           ORDER BY floor, number""", list(b["unit_ids"] or [])))
    if viewer == "client":
        for k in ("client_name", "client_last", "client_phone"):
            d.pop(k, None)
    else:
        d["client_phone"] = d["phone"] or d["client_phone"]
    return d


async def _emit(conn, b) -> None:
    from app.socket_manager import sio
    payload = {"id": b["id"], "status": b["status"], "merchant_id": b["merchant_id"]}
    for uid in {b["client_id"], *await mk.staff_ids(conn, b["merchant_id"])}:
        await sio.emit("resort_booking", payload, room=f"user:{uid}")
    await sio.emit("resort_booking", payload, room="admin")


async def _notify_staff(conn, b, title: str, text: str) -> None:
    from app.services.notify import notify
    for uid in await mk.staff_ids(conn, b["merchant_id"]):
        await notify(uid, "resort_merchant", title, text, {"resort_booking_id": b["id"]},
                     event="market_merchant", link=f"/merchant/bookings/{b['id']}")


async def _notify_client(b, title: str, text: str) -> None:
    from app.services.notify import notify
    await notify(b["client_id"], "resort_booking", title, text, {"resort_booking_id": b["id"]},
                 event="market_client", link=f"/resorts/bookings/{b['id']}")


def _dates(b) -> str:
    return f"{b['check_in']:%d.%m} – {b['check_out']:%d.%m.%Y}"


async def charge_fee(conn, b) -> None:
    """Yakunlangan bron: egasidan foiz (do'konlar bilan bir xil sozlama). Market paketi faol bo'lsa — yechilmaydi."""
    try:
        from app.services.balance import active_package, add_tx
        owner = await conn.fetchval("SELECT owner_id FROM merchants WHERE id=$1", b["merchant_id"])
        pct = Decimal(0) if await active_package(conn, owner, kind="market") else \
            await mk.setting_num(conn, "market_fee_percent", "3")
        fee = (Decimal(b["total"]) * pct / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        if owner and fee > 0:
            after = await add_tx(conn, owner, -fee, "fee", ref_type="resort_booking", ref_id=b["id"],
                                 note=f"Sanatoriya bron #{b['id']} — {pct}%")
            if after is not None:
                from app.socket_manager import sio
                await sio.emit("balance_changed", {"balance": float(after), "delta": float(-fee)}, room=f"user:{owner}")
    except Exception as e:  # pragma: no cover
        log.warning(f"[resort] fee #{b['id']}: {e}")


# ── 3D ko'ruvchi (ochiq: rejada shaxsiy ma'lumot yo'q) ───────────────────────

@router.get("/plan-types")
async def plan_types():
    return PLAN_TYPES


@router.get("/{mid}/plan")
async def resort_plan(mid: int, conn: asyncpg.Connection = Depends(get_db)):
    m = await _resort(conn, mid)
    rooms = rows_to_list(await conn.fetch(
        """SELECT id, name, price, capacity, building FROM resort_rooms
           WHERE merchant_id=$1 AND is_active ORDER BY sort_order, price""", mid))
    return {"id": m["id"], "name": m["name"], "plan": _plan(m["plan"]), "rooms": rooms}


@router.get("/{mid}/units")
async def resort_units(mid: int, check_in: date | None = None, check_out: date | None = None,
                       building: str | None = Query(None, max_length=40), conn: asyncpg.Connection = Depends(get_db)):
    """Qavat sxemasi: xonalar va sana oralig'idagi holati (free — bo'sh, busy — band, closed — yopiq).
    Ochiq (3D xarita sahifasi tokensiz ishlaydi); kim bron qilgani ko'rsatilmaydi."""
    await _resort(conn, mid)
    cin = check_in or today()
    cout = check_out or (cin + timedelta(days=1))
    if cout <= cin or (cout - cin).days > 60:
        raise HTTPException(422, "Sanalar noto'g'ri")
    busy = await busy_units(conn, mid, cin, cout)
    rows = await conn.fetch(
        """SELECT u.id, u.number, u.floor, COALESCE(u.building, r.building) AS building, u.is_active,
                  r.id AS room_id, r.name AS room_name, r.price, r.capacity
           FROM resort_units u JOIN resort_rooms r ON r.id=u.room_id
           WHERE u.merchant_id=$1 AND r.is_active AND ($2::text IS NULL OR COALESCE(u.building, r.building)=$2)
           ORDER BY u.floor DESC, length(u.number), u.number""", mid, building)
    units = []
    for u in rows:
        d = row_to_dict(u)
        d["status"] = "closed" if not u["is_active"] else "busy" if u["id"] in busy else "free"
        d.pop("is_active")
        units.append(d)
    return {"check_in": cin.isoformat(), "check_out": cout.isoformat(), "nights": (cout - cin).days, "units": units}


_VIEW_CACHE: dict[str, str] = {}


@router.get("/{mid}/view", include_in_schema=False)
async def resort_view(mid: int):
    """3D ko'ruvchi sahifa (ilovada WebView, Mini App'da iframe). Reja va three.js'ni sahifaning o'zi yuklaydi."""
    path = os.path.join(STATIC, "resort3d.html")
    mtime = str(os.path.getmtime(path))
    if _VIEW_CACHE.get("mtime") != mtime:  # fayl yangilansa — qayta o'qiladi
        with open(path, encoding="utf-8") as f:
            _VIEW_CACHE["html"] = f.read().replace("/*__TYPES__*/{}", json.dumps(PLAN_TYPES, ensure_ascii=False))
        _VIEW_CACHE["mtime"] = mtime
    return HTMLResponse(_VIEW_CACHE["html"], headers={"Cache-Control": "no-cache"})


@router.get("/static/{name}", include_in_schema=False)
async def resort_static(name: str):
    if name not in ("three.module.min.js", "OrbitControls.js"):
        raise HTTPException(404, "Topilmadi")
    return FileResponse(os.path.join(STATIC, "three", name), media_type="text/javascript",
                        headers={"Cache-Control": "public, max-age=604800"})


# ── Mijoz: xonalar va bron ───────────────────────────────────────────────────

@router.get("/{mid}/rooms")
async def resort_rooms(mid: int, check_in: date | None = None, check_out: date | None = None,
                       guests: int = Query(1, ge=1, le=20), user=Depends(current_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    """Xona turlari; sanalar berilsa — har biri uchun bo'sh xonalar soni va jami narx."""
    await _resort(conn, mid)
    rows = [_room_out(r) for r in await conn.fetch(
        "SELECT * FROM resort_rooms WHERE merchant_id=$1 AND is_active ORDER BY sort_order, price", mid)]
    nights = None
    if check_in and check_out:
        nights = _check_dates(check_in, check_out)
    for r in rows:
        r["fits"] = r["capacity"] >= guests
        if nights:
            r["free"] = max(0, r["quantity"] - await booked_rooms(conn, r["id"], check_in, check_out))
            if await has_units(conn, r["id"]):
                r["free"] = min(r["free"], len(await free_units(conn, r, check_in, check_out)))
            r["nights"] = nights
            r["total"] = float(Decimal(r["price"]) * nights)
    return rows


@router.post("/bookings", status_code=201, dependencies=[Depends(rate_limit("resort-book", 10, 600))])
async def create_booking(body: BookingIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    nights = _check_dates(body.check_in, body.check_out)
    async with conn.transaction():
        room = await conn.fetchrow("SELECT * FROM resort_rooms WHERE id=$1 AND is_active FOR UPDATE", body.room_id)
        if not room:
            raise HTTPException(404, "Xona topilmadi")
        m = await _resort(conn, room["merchant_id"])
        if m["owner_id"] == user["id"]:
            raise HTTPException(409, "O'z sanatoriyangizga bron qilib bo'lmaydi")
        if body.guests > room["capacity"] * body.rooms:
            raise HTTPException(422, f"Bu xonaga {room['capacity']} kishigacha joylashadi — xonalar sonini oshiring")
        free = room["quantity"] - await booked_rooms(conn, room["id"], body.check_in, body.check_out)
        if free < body.rooms:
            raise HTTPException(409, "Bu sanalarga bo'sh xona qolmadi" if free <= 0
                                else f"Bu sanalarga faqat {free} ta bo'sh xona bor")
        unit_ids: list[int] = []
        if await has_units(conn, room["id"]):
            fu = await free_units(conn, room, body.check_in, body.check_out)
            if body.unit_ids:
                want = list(dict.fromkeys(body.unit_ids))
                if len(want) != body.rooms:
                    raise HTTPException(422, "Tanlangan xonalar soni bron soniga teng bo'lsin")
                ok = {u["id"] for u in fu}
                if not set(want) <= ok:
                    raise HTTPException(409, "Tanlangan xona bu sanalarda band — boshqasini tanlang")
                unit_ids = want
            else:
                if len(fu) < body.rooms:
                    raise HTTPException(409, "Bu sanalarga bo'sh xona qolmadi")
                unit_ids = [u["id"] for u in fu[:body.rooms]]
        elif body.unit_ids:
            raise HTTPException(422, "Bu xona turida xona raqamlari kiritilmagan")
        total = Decimal(room["price"]) * nights * body.rooms
        b = await conn.fetchrow(
            """INSERT INTO resort_bookings(merchant_id, room_id, client_id, check_in, check_out, guests, rooms, nights,
                   price, total, phone, comment, unit_ids)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *""",
            m["id"], room["id"], user["id"], body.check_in, body.check_out, body.guests, body.rooms, nights,
            room["price"], total, body.phone or user.get("phone"), (body.comment or "").strip() or None, unit_ids)
    await _emit(conn, b)
    await _notify_staff(conn, b, "🏨 Yangi bron",
                        f"#{b['id']} · {room['name']} × {b['rooms']} · {_dates(b)} ({nights} kecha), "
                        f"{b['guests']} kishi · {money(total)}. "
                        "Kabinetda tasdiqlang.")
    return await _booking_full(conn, b["id"])


@router.get("/bookings/my")
async def my_bookings(limit: int = Query(50, le=100), user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT b.id, b.status, b.check_in, b.check_out, b.nights, b.guests, b.rooms, b.total, b.created_at,
                  (b.rating IS NOT NULL) AS rated, r.name AS room_name, r.image_url AS room_image, (SELECT array_agg(un.number ORDER BY un.number) FROM resort_units un WHERE un.id = ANY(b.unit_ids)) AS unit_numbers,
                  m.id AS merchant_id, m.name AS merchant_name, m.logo_url
           FROM resort_bookings b JOIN resort_rooms r ON r.id=b.room_id JOIN merchants m ON m.id=b.merchant_id
           WHERE b.client_id=$1 ORDER BY b.created_at DESC LIMIT $2""", user["id"], limit)
    out = rows_to_list(rows)
    for b in out:
        b["status_name"] = STATUS_NAMES.get(b["status"], b["status"])
    return out


async def _client_booking(conn, bid: int, user: dict) -> asyncpg.Record:
    b = await conn.fetchrow("SELECT * FROM resort_bookings WHERE id=$1", bid)
    if not b or b["client_id"] != user["id"]:
        raise HTTPException(404, "Bron topilmadi")
    return b


@router.get("/bookings/{bid}")
async def booking_detail(bid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    b = await conn.fetchrow("SELECT client_id, merchant_id FROM resort_bookings WHERE id=$1", bid)
    if not b:
        raise HTTPException(404, "Bron topilmadi")
    if b["client_id"] == user["id"]:
        return await _booking_full(conn, bid)
    if await mk.my_role(conn, b["merchant_id"], user["id"]):
        return await _booking_full(conn, bid, viewer="staff")
    raise HTTPException(404, "Bron topilmadi")


@router.post("/bookings/{bid}/cancel")
async def client_cancel(bid: int, body: NoteIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    b = await _client_booking(conn, bid, user)
    if b["status"] not in ACTIVE:
        raise HTTPException(409, "Bu bronni bekor qilib bo'lmaydi")
    if b["status"] == "confirmed" and b["check_in"] <= today():
        raise HTTPException(409, "Kelish kuni boshlangan — sanatoriya bilan bog'laning")
    b = await conn.fetchrow(
        """UPDATE resort_bookings SET status='cancelled', cancelled_by='client', cancel_reason=$2, updated_at=NOW()
           WHERE id=$1 RETURNING *""", bid, (body.note or "").strip() or "Mijoz bekor qildi")
    await _emit(conn, b)
    await _notify_staff(conn, b, "❌ Bron bekor qilindi", f"#{bid} · {_dates(b)}: mijoz bekor qildi")
    return await _booking_full(conn, bid)


@router.post("/bookings/{bid}/rate")
async def rate_booking(bid: int, body: RateIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    b = await _client_booking(conn, bid, user)
    if b["status"] != "completed":
        raise HTTPException(409, "Faqat yakunlangan bronni baholash mumkin")
    async with conn.transaction():
        ok = await conn.fetchval(
            """UPDATE resort_bookings SET rating=$2, review=$3, updated_at=NOW()
               WHERE id=$1 AND rating IS NULL RETURNING id""", bid, body.stars, (body.comment or "").strip() or None)
        if not ok:
            raise HTTPException(409, "Allaqachon baholangan")
        await conn.execute(
            """UPDATE merchants SET rating=(rating*rating_count+$2)/(rating_count+1), rating_count=rating_count+1
               WHERE id=$1""", b["merchant_id"], body.stars)
    return {"success": True}


# ── Sanatoriya kabineti: xonalar ─────────────────────────────────────────────

@router.get("/shops/{mid}/rooms")
async def shop_rooms(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    rows = await conn.fetch(
        f"""SELECT r.*, (SELECT COALESCE(SUM(b.rooms),0) FROM resort_bookings b WHERE b.room_id=r.id
                          AND b.status = ANY($2::text[]) AND b.check_in <= $3 AND b.check_out > $3) AS busy_today
            FROM resort_rooms r WHERE r.merchant_id=$1 ORDER BY r.sort_order, r.price""", mid, list(ACTIVE), today())
    return [_room_out(r) for r in rows]


@router.post("/shops/{mid}/rooms", status_code=201)
async def add_room(mid: int, body: RoomIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    if await conn.fetchval("SELECT COUNT(*) FROM resort_rooms WHERE merchant_id=$1", mid) >= 100:
        raise HTTPException(429, "Xona turlari 100 tadan oshmasin")
    d = body.model_dump()
    r = await conn.fetchrow(
        """INSERT INTO resort_rooms(merchant_id, name, description, price, capacity, quantity, amenities, building,
               is_active, sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *""",
        mid, d["name"].strip(), d["description"], d["price"], d["capacity"], d["quantity"], d["amenities"],
        d["building"], d["is_active"], d["sort_order"])
    return _room_out(r)


async def _room(conn, mid: int, rid: int) -> asyncpg.Record:
    r = await conn.fetchrow("SELECT * FROM resort_rooms WHERE id=$1 AND merchant_id=$2", rid, mid)
    if not r:
        raise HTTPException(404, "Xona topilmadi")
    return r


@router.put("/shops/{mid}/rooms/{rid}")
async def update_room(mid: int, rid: int, body: RoomIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    await _room(conn, mid, rid)
    d = body.model_dump()
    r = await conn.fetchrow(
        """UPDATE resort_rooms SET name=$3, description=$4, price=$5, capacity=$6, quantity=$7, amenities=$8,
               building=$9, is_active=$10, sort_order=$11 WHERE id=$1 AND merchant_id=$2 RETURNING *""",
        rid, mid, d["name"].strip(), d["description"], d["price"], d["capacity"], d["quantity"], d["amenities"],
        d["building"], d["is_active"], d["sort_order"])
    if await has_units(conn, rid):
        await sync_quantity(conn, rid)
        r = await conn.fetchrow("SELECT * FROM resort_rooms WHERE id=$1", rid)
    return _room_out(r)


@router.delete("/shops/{mid}/rooms/{rid}")
async def delete_room(mid: int, rid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Bronlari bor xona turi o'chirilmaydi — yashiriladi (tarix saqlansin)."""
    await _staff_resort(conn, mid, user)
    await _room(conn, mid, rid)
    if await conn.fetchval("SELECT EXISTS(SELECT 1 FROM resort_bookings WHERE room_id=$1)", rid):
        await conn.execute("UPDATE resort_rooms SET is_active=false WHERE id=$1", rid)
        return {"success": True, "hidden": True}
    await conn.execute("DELETE FROM resort_rooms WHERE id=$1", rid)
    return {"success": True, "hidden": False}


@router.post("/shops/{mid}/rooms/{rid}/images")
async def room_add_image(mid: int, rid: int, file: UploadFile = File(...), user=Depends(current_user),
                         conn: asyncpg.Connection = Depends(get_db)):
    """Rasm qo'shish: birinchisi asosiy rasm bo'ladi, qolganlari galereyada (8 tagacha)."""
    await _staff_resort(conn, mid, user)
    r = await _room(conn, mid, rid)
    imgs = _room_out(r)["images"]
    if len(imgs) + (1 if r["image_url"] else 0) >= 9:
        raise HTTPException(422, "Bitta xona turiga 9 tagacha rasm")
    url = await save_public_image(file, f"room{rid}")
    if not r["image_url"]:
        r = await conn.fetchrow("UPDATE resort_rooms SET image_url=$2 WHERE id=$1 RETURNING *", rid, url)
    else:
        r = await conn.fetchrow("UPDATE resort_rooms SET images=$2::jsonb WHERE id=$1 RETURNING *",
                                rid, json.dumps([*imgs, url]))
    return _room_out(r)


@router.delete("/shops/{mid}/rooms/{rid}/images")
async def room_del_image(mid: int, rid: int, url: str = Query(..., max_length=255), user=Depends(current_user),
                         conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    r = await _room(conn, mid, rid)
    imgs = _room_out(r)["images"]
    if r["image_url"] == url:  # asosiy rasm o'chsa — galereyadagi birinchisi asosiyga o'tadi
        r = await conn.fetchrow("UPDATE resort_rooms SET image_url=$2, images=$3::jsonb WHERE id=$1 RETURNING *",
                                rid, imgs[0] if imgs else None, json.dumps(imgs[1:]))
    elif url in imgs:
        r = await conn.fetchrow("UPDATE resort_rooms SET images=$2::jsonb WHERE id=$1 RETURNING *",
                                rid, json.dumps([i for i in imgs if i != url]))
    else:
        raise HTTPException(404, "Rasm topilmadi")
    return _room_out(r)


def _unit_number(floor: int, i: int) -> str:
    return f"{floor}{i:02d}" if floor > 0 else f"{'P' if floor == 0 else 'B' + str(-floor)}-{i:02d}"


@router.get("/shops/{mid}/units")
async def shop_units(mid: int, day: date | None = None, user=Depends(current_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    """Egasi uchun: barcha xonalar va tanlangan kundagi (yoki bugungi) bandlik — qaysi bron, kim."""
    await _staff_resort(conn, mid, user)
    d0 = day or today()
    busy = await busy_units(conn, mid, d0, d0 + timedelta(days=1))
    rows = await conn.fetch(
        """SELECT u.*, COALESCE(u.building, r.building) AS building, r.name AS room_name
           FROM resort_units u JOIN resort_rooms r ON r.id=u.room_id WHERE u.merchant_id=$1
           ORDER BY COALESCE(u.building, r.building) NULLS LAST, u.floor DESC, length(u.number), u.number""", mid)
    bids = list(set(busy.values()))
    info = {b["id"]: b for b in await conn.fetch(
        """SELECT b.id, b.status, b.check_in, b.check_out, u.first_name FROM resort_bookings b
           JOIN users u ON u.id=b.client_id WHERE b.id = ANY($1::int[])""", bids)}
    out = []
    for u in rows:
        d = row_to_dict(u)
        bid = busy.get(u["id"])
        d["status"] = "closed" if not u["is_active"] else "busy" if bid else "free"
        if bid and bid in info:
            b = info[bid]
            d["booking"] = {"id": bid, "status": b["status"], "check_in": b["check_in"].isoformat(),
                            "check_out": b["check_out"].isoformat(), "client_name": b["first_name"]}
        out.append(d)
    return {"day": d0.isoformat(), "units": out}


async def _unit_room(conn, mid: int, room_id: int) -> asyncpg.Record:
    return await _room(conn, mid, room_id)


@router.post("/shops/{mid}/units/bulk", status_code=201)
async def units_bulk(mid: int, body: UnitsBulkIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    room = await _unit_room(conn, mid, body.room_id)
    lo, hi = sorted((body.floor_from, body.floor_to))
    want = [(f, _unit_number(f, body.start + i)) for f in range(lo, hi + 1) for i in range(body.per_floor)]
    have = await conn.fetchval("SELECT COUNT(*) FROM resort_units WHERE merchant_id=$1", mid)
    if have + len(want) > 2000:
        raise HTTPException(422, "Bitta sanatoriyada 2000 tagacha xona")
    building = (body.building or room["building"] or None)
    created = 0
    async with conn.transaction():
        for floor, number in want:
            ok = await conn.fetchval(
                """INSERT INTO resort_units(merchant_id, room_id, building, floor, number) VALUES($1,$2,$3,$4,$5)
                   ON CONFLICT DO NOTHING RETURNING id""", mid, room["id"], building, floor, number)
            created += 1 if ok else 0
        await sync_quantity(conn, room["id"])
    return {"created": created, "skipped": len(want) - created}


@router.post("/shops/{mid}/units", status_code=201)
async def add_unit(mid: int, body: UnitIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    room = await _unit_room(conn, mid, body.room_id)
    try:
        u = await conn.fetchrow(
            """INSERT INTO resort_units(merchant_id, room_id, building, floor, number, is_active, note)
               VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *""", mid, room["id"], body.building or room["building"],
            body.floor, body.number.strip(), body.is_active, (body.note or "").strip() or None)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, f"Bu korpusda {body.number} raqamli xona allaqachon bor")
    await sync_quantity(conn, room["id"])
    return row_to_dict(u)


@router.put("/shops/{mid}/units/{uid}")
async def update_unit(mid: int, uid: int, body: UnitIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    old = await conn.fetchrow("SELECT * FROM resort_units WHERE id=$1 AND merchant_id=$2", uid, mid)
    if not old:
        raise HTTPException(404, "Xona topilmadi")
    room = await _unit_room(conn, mid, body.room_id)
    if room["id"] != old["room_id"] and await conn.fetchval(
            """SELECT EXISTS(SELECT 1 FROM resort_bookings WHERE $1 = ANY(unit_ids) AND status = ANY($2::text[]))""",
            uid, list(ACTIVE)):
        raise HTTPException(409, "Bu xonada faol bron bor — turini keyin o'zgartiring")
    try:
        u = await conn.fetchrow(
            """UPDATE resort_units SET room_id=$3, building=$4, floor=$5, number=$6, is_active=$7, note=$8
               WHERE id=$1 AND merchant_id=$2 RETURNING *""", uid, mid, room["id"], body.building or room["building"],
            body.floor, body.number.strip(), body.is_active, (body.note or "").strip() or None)
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, f"Bu korpusda {body.number} raqamli xona allaqachon bor")
    await sync_quantity(conn, old["room_id"])
    await sync_quantity(conn, room["id"])
    return row_to_dict(u)


@router.delete("/shops/{mid}/units/{uid}")
async def delete_unit(mid: int, uid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    u = await conn.fetchrow("SELECT * FROM resort_units WHERE id=$1 AND merchant_id=$2", uid, mid)
    if not u:
        raise HTTPException(404, "Xona topilmadi")
    if await conn.fetchval(
            """SELECT EXISTS(SELECT 1 FROM resort_bookings WHERE $1 = ANY(unit_ids) AND status = ANY($2::text[]))""",
            uid, list(ACTIVE)):
        raise HTTPException(409, "Bu xonada faol bron bor — avval bronni boshqa xonaga o'tkazing")
    await conn.execute("DELETE FROM resort_units WHERE id=$1", uid)
    await sync_quantity(conn, u["room_id"])
    return {"success": True}


@router.get("/shops/{mid}/plan")
async def shop_plan(mid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Egasi o'z rejasini ko'radi (tahrirlashni admin qiladi) — korpusni xona turiga bog'lash uchun."""
    m = await _staff_resort(conn, mid, user)
    return {"plan": _plan(m["plan"]), "types": PLAN_TYPES}


# ── Sanatoriya kabineti: bronlar ─────────────────────────────────────────────

@router.get("/shops/{mid}/bookings")
async def shop_bookings(mid: int, status: str = Query("active", pattern="^(active|done|all)$"),
                        user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _staff_resort(conn, mid, user)
    cond = {"active": "b.status = ANY($2::text[])", "done": "NOT (b.status = ANY($2::text[]))", "all": "$2::text[] IS NOT NULL"}
    rows = await conn.fetch(
        f"""SELECT b.*, r.name AS room_name, u.first_name AS client_name, u.last_name AS client_last, (SELECT array_agg(un.number ORDER BY un.number) FROM resort_units un WHERE un.id = ANY(b.unit_ids)) AS unit_numbers,
                   COALESCE(b.phone, u.phone) AS client_phone
            FROM resort_bookings b JOIN resort_rooms r ON r.id=b.room_id JOIN users u ON u.id=b.client_id
            WHERE b.merchant_id=$1 AND {cond[status]}
            ORDER BY CASE b.status WHEN 'pending' THEN 0 ELSE 1 END, b.check_in, b.id DESC LIMIT 300""",
        mid, list(ACTIVE))
    out = rows_to_list(rows)
    for b in out:
        b["status_name"] = STATUS_NAMES.get(b["status"], b["status"])
    return out


async def _shop_booking(conn, mid: int, bid: int, user: dict) -> asyncpg.Record:
    await _staff_resort(conn, mid, user)
    b = await conn.fetchrow("SELECT * FROM resort_bookings WHERE id=$1 AND merchant_id=$2", bid, mid)
    if not b:
        raise HTTPException(404, "Bron topilmadi")
    return b


@router.get("/shops/{mid}/bookings/{bid}")
async def shop_booking(mid: int, bid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    await _shop_booking(conn, mid, bid, user)
    return await _booking_full(conn, bid, viewer="staff")


async def _move(conn, b, new: str, allowed: tuple[str, ...], note: str | None = None, by: str | None = None):
    row = await conn.fetchrow(
        """UPDATE resort_bookings SET status=$2::varchar, updated_at=NOW(),
               merchant_note = CASE WHEN $2::varchar = 'confirmed' THEN COALESCE($3::text, merchant_note) ELSE merchant_note END,
               cancel_reason = CASE WHEN $2::varchar IN ('rejected','cancelled') THEN $3::text ELSE cancel_reason END,
               cancelled_by = CASE WHEN $2::varchar IN ('rejected','cancelled') THEN $4::varchar ELSE cancelled_by END
           WHERE id=$1 AND status = ANY($5::text[]) RETURNING *""", b["id"], new, note, by, list(allowed))
    if not row:
        raise HTTPException(409, "Bron holati o'zgargan — sahifani yangilang")
    await _emit(conn, row)
    return row


@router.post("/shops/{mid}/bookings/{bid}/units")
async def shop_booking_units(mid: int, bid: int, body: UnitsIn, user=Depends(current_user),
                             conn: asyncpg.Connection = Depends(get_db)):
    """Bronga xonalarni biriktirish yoki almashtirish (shu xona turidan, shu sanalarda bo'sh)."""
    async with conn.transaction():
        b = await _shop_booking(conn, mid, bid, user)
        if b["status"] not in ACTIVE:
            raise HTTPException(409, "Faqat faol bron xonasini o'zgartirish mumkin")
        room = await conn.fetchrow("SELECT * FROM resort_rooms WHERE id=$1 FOR UPDATE", b["room_id"])
        want = list(dict.fromkeys(body.unit_ids))
        if len(want) != b["rooms"]:
            raise HTTPException(422, f"Bronda {b['rooms']} ta xona — shuncha xona tanlang")
        ok = {u["id"] for u in await free_units(conn, room, b["check_in"], b["check_out"], exclude=bid)}
        if not set(want) <= ok:
            raise HTTPException(409, "Tanlangan xona bu sanalarda band yoki boshqa turga tegishli")
        await conn.execute("UPDATE resort_bookings SET unit_ids=$2, updated_at=NOW() WHERE id=$1", bid, want)
    return await _booking_full(conn, bid, viewer="staff")


@router.post("/shops/{mid}/bookings/{bid}/confirm")
async def shop_confirm(mid: int, bid: int, body: NoteIn, user=Depends(current_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    b = await _shop_booking(conn, mid, bid, user)
    b = await _move(conn, b, "confirmed", ("pending",), (body.note or "").strip() or None)
    m = await conn.fetchrow("SELECT name, check_in_time FROM merchants WHERE id=$1", mid)
    await _notify_client(b, "✅ Bron tasdiqlandi",
                         f"«{m['name']}»: {_dates(b)}. Joylashish {m['check_in_time']:%H:%M} dan. "
                         + (body.note or "To'lov joyida."))
    return await _booking_full(conn, bid, viewer="staff")


@router.post("/shops/{mid}/bookings/{bid}/reject")
async def shop_reject(mid: int, bid: int, body: NoteIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    b = await _shop_booking(conn, mid, bid, user)
    reason = (body.note or "").strip() or "Bu sanalarga joy yo'q"
    b = await _move(conn, b, "rejected", ("pending",), reason, "merchant")
    await _notify_client(b, "❌ Bron qabul qilinmadi", f"#{bid} · {_dates(b)}: {reason}")
    return await _booking_full(conn, bid, viewer="staff")


@router.post("/shops/{mid}/bookings/{bid}/cancel")
async def shop_cancel(mid: int, bid: int, body: NoteIn, user=Depends(current_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    """Tasdiqlangan bronni bekor qilish (masalan, mijoz kelmadi) — sababi majburiy."""
    if not (body.note or "").strip():
        raise HTTPException(422, "Bekor qilish sababini yozing")
    b = await _shop_booking(conn, mid, bid, user)
    b = await _move(conn, b, "cancelled", ("confirmed",), body.note.strip(), "merchant")
    await _notify_client(b, "❌ Bron bekor qilindi", f"#{bid} · {_dates(b)}: {body.note.strip()}")
    return await _booking_full(conn, bid, viewer="staff")


@router.post("/shops/{mid}/bookings/{bid}/complete")
async def shop_complete(mid: int, bid: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """Mehmon kelib, dam olib ketdi — bron yakunlanadi va xizmat haqi yechiladi. Kelish kunidan oldin mumkin emas."""
    b = await _shop_booking(conn, mid, bid, user)
    if b["status"] == "confirmed" and b["check_in"] > today():
        raise HTTPException(409, "Kelish sanasi hali kelmagan")
    async with conn.transaction():
        b = await _move(conn, b, "completed", ("confirmed",))
        await conn.execute("UPDATE merchants SET orders_done=orders_done+1 WHERE id=$1", mid)
        await charge_fee(conn, b)
    await _notify_client(b, "🌿 Dam olganingiz uchun rahmat!", f"#{bid}: sanatoriyani baholang — boshqalarga yordam bo'ladi.")
    return await _booking_full(conn, bid, viewer="staff")


# ── Fon vazifasi ─────────────────────────────────────────────────────────────

async def expire_bookings() -> None:
    """24 soatda javob berilmagan yoki kelish kuni o'tib ketgan pending bronlar — rad; ketish kunidan 2 kun o'tgan
    tasdiqlangan bronlar — avtomatik yakunlanadi (xizmat haqi bilan)."""
    from app.database import pool
    async with pool.acquire() as conn:
        expired = await conn.fetch(
            """UPDATE resort_bookings SET status='rejected', cancelled_by='system', updated_at=NOW(),
                      cancel_reason='Sanatoriya vaqtida javob bermadi'
               WHERE status='pending' AND (created_at < NOW() - INTERVAL '24 hours' OR check_in < $1)
               RETURNING *""", today())
        for b in expired:
            await _emit(conn, b)
            await _notify_client(b, "❌ Bron qabul qilinmadi", f"#{b['id']}: {b['cancel_reason']}")
            await _notify_staff(conn, b, "⏰ Bron muddati o'tdi", f"#{b['id']}: javob berilmagani uchun rad etildi")
        done = await conn.fetch(
            """UPDATE resort_bookings SET status='completed', updated_at=NOW()
               WHERE status='confirmed' AND check_out < $1 RETURNING *""", today() - timedelta(days=2))
        for b in done:
            await conn.execute("UPDATE merchants SET orders_done=orders_done+1 WHERE id=$1", b["merchant_id"])
            await charge_fee(conn, b)
            await _emit(conn, b)
    if expired or done:
        log.info(f"[resort] muddati o'tgan: {len(expired)}, avto-yakun: {len(done)}")
