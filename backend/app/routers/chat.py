"""Chat: buyurtma bo'yicha yo'lovchi ↔ haydovchi va qo'llab-quvvatlash (foydalanuvchi/haydovchi ↔ admin).

thread: 'order:<order_id>' yoki 'support:<user_id>'. Yangi xabar socket `chat_message` hodisasi bilan
qabul qiluvchining `user:{id}` xonasiga (adminlar — `admin` xonasiga) va FCM push bilan boradi.
"""
import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.auth import get_admin_user
from app.database import get_db
from app.deps import current_user

router = APIRouter(tags=["chat"])

ACTIVE = ("accepted", "driver_arrived", "in_progress")


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


def _out(r) -> dict:
    d = dict(r)
    d["created_at"] = d["created_at"].isoformat() if d.get("created_at") else None
    return d


async def _emit(thread: str, msg: dict, user_ids: list[int | None], admins: bool = False,
                title: str = "", push_body: str = "") -> None:
    from app.services import push
    from app.socket_manager import sio
    payload = {"thread": thread, "message": msg}
    for uid in {u for u in user_ids if u}:
        await sio.emit("chat_message", payload, room=f"user:{uid}")
        push.fire(uid, {"type": "chat", "thread": thread}, title=title, body=push_body[:200])
    if admins:
        await sio.emit("chat_message", payload, room="admin")


async def _messages(conn: asyncpg.Connection, thread: str, after: int, mark_from_roles: tuple[str, ...]) -> list[dict]:
    rows = await conn.fetch(
        "SELECT * FROM chat_messages WHERE thread=$1 AND id>$2 ORDER BY id LIMIT 500", thread, after)
    await conn.execute(
        "UPDATE chat_messages SET is_read=true WHERE thread=$1 AND NOT is_read AND sender_role = ANY($2::text[])",
        thread, list(mark_from_roles))
    return [_out(r) for r in rows]


# ── Buyurtma chati (yo'lovchi ↔ haydovchi) ────────────────────────────────────

async def _order_parties(conn: asyncpg.Connection, order_id: int, user: dict) -> tuple[asyncpg.Record, str, int | None]:
    """(buyurtma, mening rolim, ikkinchi tomon users.id)"""
    o = await conn.fetchrow(
        """SELECT o.*, COALESCE(d.user_id, du.id) AS driver_user_id
           FROM orders o LEFT JOIN drivers d ON d.id=o.driver_id LEFT JOIN users du ON du.telegram_id=d.telegram_id
           WHERE o.id=$1""", order_id)
    if not o or not o["driver_id"]:
        raise HTTPException(404, "Buyurtma topilmadi")
    if o["passenger_id"] == user["id"]:
        return o, "passenger", o["driver_user_id"]
    if o["driver_user_id"] == user["id"]:
        return o, "driver", o["passenger_id"]
    raise HTTPException(404, "Buyurtma topilmadi")


@router.get("/chat/order/{order_id}")
async def order_chat(order_id: int, after: int = Query(0, ge=0), user=Depends(current_user),
                     conn: asyncpg.Connection = Depends(get_db)):
    o, role, _ = await _order_parties(conn, order_id, user)
    other = "driver" if role == "passenger" else "passenger"
    items = await _messages(conn, f"order:{order_id}", after, (other,))
    return {"items": items, "me": role, "can_write": o["status"] in ACTIVE}


@router.post("/chat/order/{order_id}", status_code=201)
async def order_chat_send(order_id: int, body: MessageIn, user=Depends(current_user),
                          conn: asyncpg.Connection = Depends(get_db)):
    o, role, other_id = await _order_parties(conn, order_id, user)
    if o["status"] not in ACTIVE:
        raise HTTPException(409, "Safar yakunlangan — xabar yuborib bo'lmaydi")
    row = await conn.fetchrow(
        """INSERT INTO chat_messages(thread, sender_id, sender_role, text) VALUES($1,$2,$3,$4) RETURNING *""",
        f"order:{order_id}", user["id"], role, body.text.strip())
    msg = _out(row)
    title = "💬 Haydovchidan xabar" if role == "driver" else "💬 Yo'lovchidan xabar"
    await _emit(f"order:{order_id}", msg, [other_id], title=title, push_body=body.text)
    return msg


# ── Qo'llab-quvvatlash (foydalanuvchi ↔ admin) ────────────────────────────────

@router.get("/chat/support")
async def support_chat(after: int = Query(0, ge=0), user=Depends(current_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    return {"items": await _messages(conn, f"support:{user['id']}", after, ("admin",)), "me": "user",
            "can_write": True}


@router.post("/chat/support", status_code=201)
async def support_chat_send(body: MessageIn, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    row = await conn.fetchrow(
        "INSERT INTO chat_messages(thread, sender_id, sender_role, text) VALUES($1,$2,'user',$3) RETURNING *",
        f"support:{user['id']}", user["id"], body.text.strip())
    msg = {**_out(row), "user_name": f"{user['first_name']} {user.get('last_name') or ''}".strip()}
    await _emit(f"support:{user['id']}", msg, [], admins=True)
    return msg


@router.get("/chat/unread")
async def chat_unread(order_id: int | None = None, user=Depends(current_user), conn: asyncpg.Connection = Depends(get_db)):
    """O'qilmagan xabarlar: qo'llab-quvvatlash va (order_id berilsa) shu buyurtma chatida ikkinchi tomondan."""
    support = await conn.fetchval(
        "SELECT COUNT(*) FROM chat_messages WHERE thread=$1 AND sender_role='admin' AND NOT is_read",
        f"support:{user['id']}")
    order = 0
    if order_id:
        _, role, _ = await _order_parties(conn, order_id, user)
        order = await conn.fetchval(
            "SELECT COUNT(*) FROM chat_messages WHERE thread=$1 AND sender_role<>$2 AND NOT is_read",
            f"order:{order_id}", role)
    return {"support": support, "order": order}


# ── Admin panel ───────────────────────────────────────────────────────────────

@router.get("/admin/support/threads")
async def admin_threads(search: str | None = None, admin=Depends(get_admin_user),
                        conn: asyncpg.Connection = Depends(get_db)):
    rows = await conn.fetch(
        """WITH t AS (
               SELECT split_part(thread, ':', 2)::int AS user_id, MAX(id) AS last_id,
                      COUNT(*) FILTER (WHERE sender_role <> 'admin' AND NOT is_read) AS unread
               FROM chat_messages WHERE thread LIKE 'support:%' GROUP BY 1)
           SELECT t.user_id, t.unread, m.text AS last_text, m.sender_role AS last_role, m.created_at AS last_at,
                  u.first_name, u.last_name, u.phone, u.roles,
                  EXISTS(SELECT 1 FROM drivers d WHERE d.telegram_id=u.telegram_id) AS is_driver
           FROM t JOIN chat_messages m ON m.id=t.last_id JOIN users u ON u.id=t.user_id
           WHERE ($1::text IS NULL OR u.first_name ILIKE '%'||$1||'%' OR u.last_name ILIKE '%'||$1||'%'
                  OR u.phone ILIKE '%'||$1||'%')
           ORDER BY t.unread > 0 DESC, m.id DESC LIMIT 200""", search or None)
    return {"items": [{**dict(r), "last_at": r["last_at"].isoformat() if r["last_at"] else None} for r in rows],
            "unread": sum(r["unread"] for r in rows)}


@router.get("/admin/support/{user_id}")
async def admin_thread(user_id: int, after: int = Query(0, ge=0), admin=Depends(get_admin_user),
                       conn: asyncpg.Connection = Depends(get_db)):
    u = await conn.fetchrow(
        """SELECT id, first_name, last_name, phone, roles, balance, telegram_username,
                  EXISTS(SELECT 1 FROM drivers d WHERE d.telegram_id=users.telegram_id) AS is_driver
           FROM users WHERE id=$1""", user_id)
    if not u:
        raise HTTPException(404, "Foydalanuvchi topilmadi")
    items = await _messages(conn, f"support:{user_id}", after, ("user",))
    return {"user": {**dict(u), "balance": float(u["balance"] or 0)}, "items": items}


@router.post("/admin/support/{user_id}", status_code=201)
async def admin_reply(user_id: int, body: MessageIn, admin=Depends(get_admin_user),
                      conn: asyncpg.Connection = Depends(get_db)):
    if not await conn.fetchval("SELECT 1 FROM users WHERE id=$1", user_id):
        raise HTTPException(404, "Foydalanuvchi topilmadi")
    row = await conn.fetchrow(
        """INSERT INTO chat_messages(thread, sender_role, admin_tg, text) VALUES($1,'admin',$2,$3) RETURNING *""",
        f"support:{user_id}", admin.get("telegram_id"), body.text.strip())
    msg = _out(row)
    await _emit(f"support:{user_id}", msg, [user_id], admins=True, title="💬 Qo'llab-quvvatlash",
                push_body=body.text)
    return msg
