"""Ijrochi balansi: ko'rish, to'ldirish so'rovi (chek rasmi — ilovadan yoki botdan), admin tasdiqlashi,
xizmat haqlari (har buyurtma uchun, transport turi bo'yicha) va to'ldirish karta raqami sozlamasi."""
import hashlib
import hmac
import os
import time
from decimal import Decimal

import asyncpg
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.auth import get_admin_user
from app.config import settings
from app.database import get_db
from app.deps import current_user
from app.services.balance import (active_package, add_tx, buy_package, get_setting, money, package_end,
                                  provider_blockers, taxi_blockers)
from app.services.files import PRIVATE_PREFIX, private_dir, save_private_document

router = APIRouter(tags=["balance"])

RECEIPT_TTL = 30 * 60


def _sig(tid: int, exp: int) -> str:
    key = (settings.jwt_secret + ":receipt").encode()
    return hmac.new(key, f"{tid}:{exp}".encode(), hashlib.sha256).hexdigest()[:32]


def receipt_url(tid: int) -> str:
    exp = int(time.time()) + RECEIPT_TTL
    return f"/api/balance/receipt/{tid}?exp={exp}&sig={_sig(tid, exp)}"


def _topup_out(r) -> dict:
    d = dict(r)
    d["receipt"] = receipt_url(d["id"]) if d.get("receipt_url") else None
    d.pop("receipt_url", None)
    for k in ("amount", "approved_amount"):
        if d.get(k) is not None:
            d[k] = float(d[k])
    for k in ("created_at", "reviewed_at"):
        if d.get(k):
            d[k] = d[k].isoformat()
    return d


def _tx_out(r) -> dict:
    d = dict(r)
    d["amount"] = float(d["amount"])
    d["balance_after"] = float(d["balance_after"]) if d.get("balance_after") is not None else None
    d["created_at"] = d["created_at"].isoformat() if d.get("created_at") else None
    return d


async def card_info(conn: asyncpg.Connection) -> dict:
    return {"card_number": await get_setting(conn, "topup_card"),
            "card_owner": await get_setting(conn, "topup_card_owner"),
            "note": await get_setting(conn, "topup_note")}


async def create_topup(conn: asyncpg.Connection, user_id: int, amount: Decimal | None, receipt: str | None,
                       source: str, comment: str | None = None) -> asyncpg.Record:
    pending = await conn.fetchval("SELECT COUNT(*) FROM topup_requests WHERE user_id=$1 AND status='pending'", user_id)
    if pending >= 5:
        raise HTTPException(429, "Ko'rib chiqilmagan cheklaringiz ko'p — admin javobini kuting")
    row = await conn.fetchrow(
        """INSERT INTO topup_requests(user_id, amount, receipt_url, source, comment)
           VALUES($1,$2,$3,$4,$5) RETURNING *""", user_id, amount, receipt, source, comment)
    u = await conn.fetchrow("SELECT first_name, last_name, phone FROM users WHERE id=$1", user_id)
    from app.socket_manager import sio
    await sio.emit("topup_new", {"id": row["id"], "user_id": user_id, "amount": float(amount) if amount else None,
                                 "name": f"{u['first_name']} {u['last_name'] or ''}".strip()}, room="admin")
    # Adminlarga botda ham qisqa xabar
    from app.services.notify import _send_telegram
    from app.tasks import spawn
    text = (f"💳 Balansni to'ldirish so'rovi #{row['id']}\n{u['first_name']} {u['last_name'] or ''} · {u['phone'] or '—'}\n"
            f"Summa: {money(amount) if amount else 'ko‘rsatilmagan'}\nAdmin panel → Balans bo'limida tasdiqlang.")
    for aid in settings.admin_ids:
        spawn(_send_telegram(aid, text, None), name="topup_admin")
    return row


def _dt(v):
    return v.isoformat() if v else None


async def package_info(conn: asyncpg.Connection, user_id: int) -> dict:
    """To'lov turi: paketlar ro'yxati va haydovchining faol paketi (bo'lmasa — har buyurtma uchun to'laydi)."""
    plans = await conn.fetch("SELECT id, days, price FROM fee_plans WHERE is_active AND kind='taxi' ORDER BY days")
    act = await active_package(conn, user_id)
    end = await package_end(conn, user_id)
    return {
        "mode": "package" if act else "per_order",
        "package": {"id": act["id"], "days": act["days"], "starts_at": _dt(act["starts_at"]),
                    "ends_at": _dt(end or act["ends_at"])} if act else None,
        "plans": [{"id": p["id"], "days": p["days"], "price": float(p["price"]),
                   "per_day": round(float(p["price"]) / p["days"])} for p in plans],
    }


# ── Ijrochi ───────────────────────────────────────────────────────────────────

@router.get("/balance")
async def my_balance(user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    bal = await conn.fetchval("SELECT balance FROM users WHERE id=$1", user["id"])
    txs = await conn.fetch("SELECT * FROM balance_tx WHERE user_id=$1 ORDER BY id DESC LIMIT 50", user["id"])
    tops = await conn.fetch(
        "SELECT * FROM topup_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 20", user["id"])
    fees = await conn.fetch("SELECT code, name, amount FROM service_fees ORDER BY sort_order, code")
    # Taksi haydovchisi bo'lsa — buyurtma olishga to'sqinliklar (mashina, hujjat, balans)
    drv = await conn.fetchrow("SELECT * FROM drivers WHERE telegram_id=$1", user["telegram_id"])
    blockers = await taxi_blockers(conn, drv) if drv else await provider_blockers(conn, user["id"], "taxi", True)
    return {
        "balance": float(bal or 0),
        "transactions": [_tx_out(r) for r in txs],
        "topups": [_topup_out(r) for r in tops],
        "fees": [{"code": f["code"], "name": f["name"], "amount": float(f["amount"])} for f in fees],
        "blockers": blockers,
        "bot_url": f"https://t.me/{settings.bot_username}?start=balans",
        **await card_info(conn),
        **await package_info(conn, user["id"]),
    }


@router.post("/balance/packages/{plan_id}/buy", status_code=201)
async def buy(plan_id: int, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    if not await conn.fetchval("SELECT 1 FROM drivers WHERE telegram_id=$1", user["telegram_id"]):
        raise HTTPException(403, "Paket faqat taksi haydovchilari uchun")
    try:
        sub = await buy_package(conn, user["id"], plan_id)
    except ValueError as e:
        raise HTTPException(400, str(e))
    from app.services.notify import notify
    await notify(user["id"], "balance", "✅ Paket faollashtirildi",
                 f"{sub['days']} kunlik paket. Amal qiladi: {sub['ends_at'].astimezone().strftime('%d.%m.%Y %H:%M')} gacha. "
                 "Bu muddatda taksi buyurtmalari uchun xizmat haqi yechilmaydi.", {}, event="balance_changed")
    return {"success": True, **await package_info(conn, user["id"]),
            "balance": float(await conn.fetchval("SELECT balance FROM users WHERE id=$1", user["id"]) or 0)}


@router.post("/balance/topups", status_code=201)
async def request_topup(amount: int = Form(..., ge=1000, le=100_000_000), comment: str | None = Form(None),
                        file: UploadFile = File(...), user=Depends(current_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    receipt = await save_private_document(file, f"receipt_{user['id']}")
    row = await create_topup(conn, user["id"], Decimal(amount), receipt, "app", (comment or "")[:500] or None)
    return _topup_out(row)


@router.get("/balance/receipt/{tid}")
async def receipt_file(tid: int, exp: int, sig: str, conn: asyncpg.Connection = Depends(get_db)):
    if exp < time.time() or not hmac.compare_digest(sig or "", _sig(tid, exp)):
        raise HTTPException(403, "Havola muddati o'tgan")
    url = await conn.fetchval("SELECT receipt_url FROM topup_requests WHERE id=$1", tid)
    if not url or not url.startswith(PRIVATE_PREFIX):
        raise HTTPException(404, "Chek topilmadi")
    path = os.path.join(private_dir(), os.path.basename(url[len(PRIVATE_PREFIX):]))
    if not os.path.exists(path):
        raise HTTPException(404, "Chek topilmadi")
    return FileResponse(path)


# ── Admin ─────────────────────────────────────────────────────────────────────

class ApproveIn(BaseModel):
    amount: int = Field(ge=1, le=100_000_000)


class RejectIn(BaseModel):
    reason: str = Field(min_length=1, max_length=300)


class AdjustIn(BaseModel):
    amount: int = Field(ge=-100_000_000, le=100_000_000)
    note: str = Field(min_length=1, max_length=300)


class FeeIn(BaseModel):
    amount: int = Field(ge=0, le=10_000_000)


class CardIn(BaseModel):
    card_number: str = Field("", max_length=40)
    card_owner: str = Field("", max_length=100)
    note: str = Field("", max_length=300)


@router.get("/admin/balance/topups")
async def admin_topups(status: str = Query("pending", pattern="^(pending|approved|rejected|all)$"),
                       page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                       admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    cond = "" if status == "all" else "WHERE t.status=$3"
    args = [limit, (page - 1) * limit] + ([] if status == "all" else [status])
    rows = await conn.fetch(
        f"""SELECT t.*, u.first_name, u.last_name, u.phone, u.balance AS user_balance
            FROM topup_requests t JOIN users u ON u.id=t.user_id {cond}
            ORDER BY t.id DESC LIMIT $1 OFFSET $2""", *args)
    total = await conn.fetchval(
        f"SELECT COUNT(*) FROM topup_requests t {cond.replace('$3', '$1')}", *([] if status == 'all' else [status]))
    pending = await conn.fetchval("SELECT COUNT(*) FROM topup_requests WHERE status='pending'")
    items = []
    for r in rows:
        d = _topup_out(r)
        d["user_balance"] = float(r["user_balance"] or 0)
        items.append(d)
    return {"items": items, "total": total, "pending": pending}


async def _notify_user(user_id: int, title: str, text: str, data: dict) -> None:
    from app.services.notify import notify
    await notify(user_id, "balance", title, text, data, event="balance_changed")


@router.post("/admin/balance/topups/{tid}/approve")
async def admin_approve(tid: int, body: ApproveIn, admin=Depends(get_admin_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    t = await conn.fetchrow(
        """UPDATE topup_requests SET status='approved', approved_amount=$2, reviewed_by=$3, reviewed_at=NOW()
           WHERE id=$1 AND status='pending' RETURNING *""", tid, Decimal(body.amount), admin.get("telegram_id"))
    if not t:
        raise HTTPException(409, "So'rov allaqachon ko'rib chiqilgan")
    after = await add_tx(conn, t["user_id"], Decimal(body.amount), "topup", ref_type="topup", ref_id=tid,
                         note="Chek bo'yicha to'ldirish", admin_tg=admin.get("telegram_id"))
    await _notify_user(t["user_id"], "✅ Balans to'ldirildi",
                       f"+{money(body.amount)}. Joriy balans: {money(after)}", {"balance": float(after or 0)})
    return {"success": True, "balance": float(after or 0)}


@router.post("/admin/balance/topups/{tid}/reject")
async def admin_reject(tid: int, body: RejectIn, admin=Depends(get_admin_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    t = await conn.fetchrow(
        """UPDATE topup_requests SET status='rejected', reject_reason=$2, reviewed_by=$3, reviewed_at=NOW()
           WHERE id=$1 AND status='pending' RETURNING *""", tid, body.reason, admin.get("telegram_id"))
    if not t:
        raise HTTPException(409, "So'rov allaqachon ko'rib chiqilgan")
    await _notify_user(t["user_id"], "❌ Chek rad etildi", f"Sabab: {body.reason}", {})
    return {"success": True}


@router.get("/admin/balance/users")
async def admin_balances(search: str | None = None, page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                         admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Ijrochilar (taksi haydovchisi yoki transport egasi) va ularning balansi."""
    where = """(EXISTS(SELECT 1 FROM drivers d WHERE d.telegram_id=u.telegram_id)
                OR EXISTS(SELECT 1 FROM vehicles v WHERE v.owner_id=u.id) OR u.balance <> 0)
               AND ($1::text IS NULL OR u.first_name ILIKE '%'||$1||'%' OR u.last_name ILIKE '%'||$1||'%'
                    OR u.phone ILIKE '%'||$1||'%')"""
    rows = await conn.fetch(
        f"""SELECT u.id, u.first_name, u.last_name, u.phone, u.balance,
                   EXISTS(SELECT 1 FROM drivers d WHERE d.telegram_id=u.telegram_id) AS is_driver,
                   (SELECT COUNT(*) FROM vehicles v WHERE v.owner_id=u.id) AS vehicles,
                   (SELECT MAX(created_at) FROM balance_tx b WHERE b.user_id=u.id) AS last_tx,
                   (SELECT MAX(ends_at) FROM fee_subscriptions f WHERE f.user_id=u.id AND f.kind='taxi'
                     AND f.ends_at > NOW()) AS package_until
            FROM users u WHERE {where} ORDER BY u.balance ASC, u.id DESC LIMIT $2 OFFSET $3""",
        search or None, limit, (page - 1) * limit)
    total = await conn.fetchval(f"SELECT COUNT(*) FROM users u WHERE {where}", search or None)
    return {"items": [{**dict(r), "balance": float(r["balance"] or 0),
                       "last_tx": r["last_tx"].isoformat() if r["last_tx"] else None,
                       "package_until": _dt(r["package_until"])} for r in rows], "total": total}


@router.get("/admin/balance/users/{user_id}")
async def admin_user_balance(user_id: int, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    u = await conn.fetchrow("SELECT id, first_name, last_name, phone, balance FROM users WHERE id=$1", user_id)
    if not u:
        raise HTTPException(404, "Foydalanuvchi topilmadi")
    txs = await conn.fetch("SELECT * FROM balance_tx WHERE user_id=$1 ORDER BY id DESC LIMIT 100", user_id)
    return {"user": {**dict(u), "balance": float(u["balance"] or 0)}, "transactions": [_tx_out(r) for r in txs]}


@router.post("/admin/balance/users/{user_id}/adjust")
async def admin_adjust(user_id: int, body: AdjustIn, admin=Depends(get_admin_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    if body.amount == 0:
        raise HTTPException(400, "Summa 0 bo'lmasin")
    if not await conn.fetchval("SELECT 1 FROM users WHERE id=$1", user_id):
        raise HTTPException(404, "Foydalanuvchi topilmadi")
    after = await add_tx(conn, user_id, Decimal(body.amount), "adjust", note=body.note, admin_tg=admin.get("telegram_id"))
    sign = "+" if body.amount > 0 else "−"
    await _notify_user(user_id, "💳 Balans o'zgardi", f"{sign}{money(abs(body.amount))} · {body.note}\nJoriy balans: {money(after)}",
                       {"balance": float(after or 0)})
    return {"success": True, "balance": float(after or 0)}


@router.get("/admin/fees")
async def admin_fees(admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch("SELECT code, name, amount FROM service_fees ORDER BY sort_order, code")
    return {"items": [{**dict(r), "amount": float(r["amount"])} for r in rows], **await card_info(conn)}


@router.put("/admin/fees/{code}")
async def admin_set_fee(code: str, body: FeeIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    ok = await conn.fetchval("UPDATE service_fees SET amount=$2, updated_at=NOW() WHERE code=$1 RETURNING code",
                             code, Decimal(body.amount))
    if not ok:
        raise HTTPException(404, "Topilmadi")
    return {"success": True}


class PlanIn(BaseModel):
    price: int = Field(ge=0, le=100_000_000)
    is_active: bool = True


@router.get("/admin/fee-plans")
async def admin_plans(admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """SELECT p.id, p.kind, p.days, p.price, p.is_active,
                  (SELECT COUNT(DISTINCT s.user_id) FROM fee_subscriptions s
                    WHERE s.plan_id=p.id AND s.ends_at > NOW()) AS active_users
           FROM fee_plans p ORDER BY p.kind DESC, p.days""")
    return {"items": [{**dict(r), "price": float(r["price"])} for r in rows]}


@router.put("/admin/fee-plans/{plan_id}")
async def admin_set_plan(plan_id: int, body: PlanIn, admin=Depends(get_admin_user),
                         conn: asyncpg.Connection = Depends(get_db)):
    ok = await conn.fetchval(
        "UPDATE fee_plans SET price=$2, is_active=$3, updated_at=NOW() WHERE id=$1 RETURNING id",
        plan_id, Decimal(body.price), body.is_active)
    if not ok:
        raise HTTPException(404, "Topilmadi")
    return {"success": True}


@router.put("/admin/topup-card")
async def admin_set_card(body: CardIn, admin=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    for k, v in (("topup_card", body.card_number), ("topup_card_owner", body.card_owner), ("topup_note", body.note)):
        await conn.execute("""INSERT INTO app_settings(key, value) VALUES($1,$2)
                              ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value""", k, v.strip())
    return {"success": True}
