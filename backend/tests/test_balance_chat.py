"""Ijrochi balansi (xizmat haqi, buyurtma olishga to'sqinliklar, chek orqali to'ldirish) va chat."""
from app import database
from app.auth import create_token
from app.config import settings
from tests.test_authz import _make_driver, _me, _order, offer
from tests.test_services_flow import PNG, client, fund, h, login, loop, run  # noqa: F401


def _admin():
    tok = create_token({"telegram_id": settings.admin_ids[0], "role": "admin"},
                       settings.admin_jwt_secret or settings.jwt_secret, 10)
    return {"Authorization": f"Bearer {tok}"}


async def _sql(q, *a):
    async with database.pool.acquire() as conn:
        return await conn.fetchval(q, *a)


async def _verify_phone(uid):
    async with database.pool.acquire() as conn:
        await conn.execute("UPDATE users SET phone='+998901112233', phone_verified=true WHERE id=$1", uid)


def _ride(client, pas, drv):
    """Yo'lovchi buyurtma beradi, haydovchi qabul qiladi (safar faol)."""
    me = _me(client, drv)
    driver_id = run(_make_driver(me["id"], me["telegram_id"]))
    o = _order(client, pas)
    run(offer(o["id"], driver_id))
    run(_sql("UPDATE orders SET status='searching' WHERE id=$1 RETURNING id", o["id"]))
    r = run(client.put(f"/api/orders/{o['id']}/accept", headers=h(drv)))
    assert r.status_code == 200, r.text
    return o, me


def test_fee_charged_once_on_complete(client):
    pas, drv = login(client, "Yo'lovchi"), login(client, "Haydovchi")
    o, me = _ride(client, pas, drv)
    before = run(_sql("SELECT balance FROM users WHERE id=$1", me["id"]))
    for step in ("arrived", "start", "complete"):
        assert run(client.put(f"/api/orders/{o['id']}/{step}", headers=h(drv))).status_code == 200
    fee = run(_sql("SELECT amount FROM service_fees WHERE code='taxi'"))
    after = run(_sql("SELECT balance FROM users WHERE id=$1", me["id"]))
    assert before - after == fee
    # Takroriy yakunlash xizmat haqini ikkinchi marta yechmaydi
    run(client.put(f"/api/orders/{o['id']}/complete", headers=h(drv)))
    assert run(_sql("SELECT balance FROM users WHERE id=$1", me["id"])) == after
    assert run(_sql("SELECT COUNT(*) FROM balance_tx WHERE ref_type='order' AND ref_id=$1", o["id"])) == 1


def test_blockers_stop_going_online_and_accepting(client):
    drv = login(client, "Haydovchi")
    me = _me(client, drv)
    run(_make_driver(me["id"], me["telegram_id"], online=False))
    run(_verify_phone(me["id"]))
    # Balans yetmaydi — onlayn bo'lib bo'lmaydi
    run(fund(me["telegram_id"], 0))
    r = run(client.put("/api/drivers/me/status", headers=h(drv), json={"is_online": True}))
    assert r.status_code == 403 and "Balans" in r.json()["detail"]
    assert any("Balans" in b for b in run(client.get("/api/balance", headers=h(drv))).json()["blockers"])
    # Tasdiqlanmagan hujjat — ham to'sqinlik
    run(fund(me["telegram_id"]))
    run(_sql("INSERT INTO user_documents(user_id, doc_type, file_url) VALUES($1,'license','private:x.jpg') RETURNING id", me["id"]))
    r = run(client.put("/api/drivers/me/status", headers=h(drv), json={"is_online": True}))
    assert r.status_code == 403 and "Hujjat" in r.json()["detail"]
    run(_sql("UPDATE user_documents SET status='approved' WHERE user_id=$1 RETURNING id", me["id"]))
    # Mashina tasdiqlanmagan — to'sqinlik
    run(_sql("UPDATE vehicles SET status='pending' WHERE owner_id=$1 RETURNING id", me["id"]))
    r = run(client.put("/api/drivers/me/status", headers=h(drv), json={"is_online": True}))
    assert r.status_code == 403 and "Mashina" in r.json()["detail"]
    run(_sql("UPDATE vehicles SET status='approved' WHERE owner_id=$1 RETURNING id", me["id"]))
    assert run(client.put("/api/drivers/me/status", headers=h(drv), json={"is_online": True})).status_code == 200


def test_topup_receipt_approve_and_reject(client):
    drv = login(client, "Ijrochi")
    me = _me(client, drv)
    run(fund(me["telegram_id"], 0))
    files = {"file": ("chek.png", PNG, "image/png")}
    r = run(client.post("/api/balance/topups", headers=h(drv), data={"amount": "30000"}, files=files))
    assert r.status_code == 201, r.text
    tid = r.json()["id"]
    adm = _admin()
    item = next(x for x in run(client.get("/api/admin/balance/topups", headers=adm)).json()["items"] if x["id"] == tid)
    assert run(client.get(item["receipt"])).status_code == 200
    # Imzosiz/buzilgan havola bilan chekni ko'rib bo'lmaydi
    assert run(client.get(f"/api/balance/receipt/{tid}?exp=9999999999&sig=x")).status_code == 403
    assert run(client.post(f"/api/admin/balance/topups/{tid}/approve", headers=adm, json={"amount": 25000})).status_code == 200
    assert run(client.get("/api/balance", headers=h(drv))).json()["balance"] == 25000
    # Ikkinchi marta tasdiqlab bo'lmaydi
    assert run(client.post(f"/api/admin/balance/topups/{tid}/approve", headers=adm, json={"amount": 25000})).status_code == 409
    r2 = run(client.post("/api/balance/topups", headers=h(drv), data={"amount": "1000"}, files=files)).json()
    assert run(client.post(f"/api/admin/balance/topups/{r2['id']}/reject", headers=adm, json={"reason": "Pul tushmagan"})).status_code == 200
    assert run(client.get("/api/balance", headers=h(drv))).json()["balance"] == 25000
    # Oddiy foydalanuvchi admin endpointlariga kira olmaydi
    assert run(client.get("/api/admin/balance/topups", headers=h(drv))).status_code in (401, 403)


def test_order_chat_only_for_participants(client):
    pas, drv, stranger = login(client, "Yo'lovchi"), login(client, "Haydovchi"), login(client, "Begona")
    o, _ = _ride(client, pas, drv)
    assert run(client.post(f"/api/chat/order/{o['id']}", headers=h(pas), json={"text": "Chiqyapman"})).status_code == 201
    assert run(client.get("/api/chat/unread", headers=h(drv), params={"order_id": o["id"]})).json()["order"] == 1
    assert run(client.get("/api/chat/unread", headers=h(pas), params={"order_id": o["id"]})).json()["order"] == 0
    got = run(client.get(f"/api/chat/order/{o['id']}", headers=h(drv))).json()
    assert run(client.get("/api/chat/unread", headers=h(drv), params={"order_id": o["id"]})).json()["order"] == 0
    assert got["me"] == "driver" and [m["text"] for m in got["items"]] == ["Chiqyapman"]
    assert run(client.post(f"/api/chat/order/{o['id']}", headers=h(drv), json={"text": "Yetib keldim"})).status_code == 201
    assert run(client.get(f"/api/chat/order/{o['id']}", headers=h(stranger))).status_code == 404
    # Rasm: faqat ishtirokchi yuboradi, havola imzoli; rasm bo'lmagan fayl qabul qilinmaydi
    img = run(client.post(f"/api/chat/order/{o['id']}/image", headers=h(pas), files={"file": ("a.png", PNG, "image/png")}))
    assert img.status_code == 201 and img.json()["image_url"]
    assert run(client.get(img.json()["image_url"])).status_code == 200
    assert run(client.post(f"/api/chat/order/{o['id']}/image", headers=h(stranger),
                           files={"file": ("a.png", PNG, "image/png")})).status_code == 404
    assert run(client.post(f"/api/chat/order/{o['id']}/image", headers=h(pas),
                           files={"file": ("a.txt", b"salom", "text/plain")})).status_code == 400
    run(_sql("DELETE FROM chat_messages WHERE id=$1 RETURNING id", img.json()["id"]))
    # Ovozli va video xabar: tur fayl mazmunidan (MP4/M4A konteyneri) tekshiriladi
    M4A = b"\x00\x00\x00\x1cftypM4A " + b"\x00" * 64
    au = run(client.post(f"/api/chat/order/{o['id']}/media", headers=h(drv), data={"kind": "audio", "duration": "7"},
                         files={"file": ("v.m4a", M4A, "audio/mp4")}))
    assert au.status_code == 201, au.text
    assert au.json()["media_kind"] == "audio" and au.json()["duration_sec"] == 7 and au.json()["image_url"] is None
    assert run(client.get(au.json()["media_url"])).status_code == 200
    vid = run(client.post(f"/api/chat/order/{o['id']}/media", headers=h(pas), data={"kind": "video"},
                          files={"file": ("v.mp4", M4A.replace(b"M4A ", b"isom"), "video/mp4")}))
    assert vid.status_code == 201 and vid.json()["media_kind"] == "video"
    assert run(client.post(f"/api/chat/order/{o['id']}/media", headers=h(pas), data={"kind": "audio"},
                           files={"file": ("x.m4a", PNG, "audio/mp4")})).status_code == 400
    run(_sql("DELETE FROM chat_messages WHERE id = ANY($1::int[]) RETURNING id", [au.json()["id"], vid.json()["id"]]))
    assert run(client.post(f"/api/chat/order/{o['id']}", headers=h(stranger), json={"text": "x"})).status_code == 404
    # Safar tugagach yozib bo'lmaydi, lekin o'qish mumkin
    run(_sql("UPDATE orders SET status='completed' WHERE id=$1 RETURNING id", o["id"]))
    assert run(client.post(f"/api/chat/order/{o['id']}", headers=h(pas), json={"text": "Rahmat"})).status_code == 409
    assert len(run(client.get(f"/api/chat/order/{o['id']}", headers=h(pas))).json()["items"]) == 2


def test_support_chat_with_admin(client):
    u = login(client, "Mijoz")
    me = _me(client, u)
    assert run(client.post("/api/chat/support", headers=h(u), json={"text": "Yordam kerak"})).status_code == 201
    adm = _admin()
    threads = run(client.get("/api/admin/support/threads", headers=adm)).json()["items"]
    t = next(x for x in threads if x["user_id"] == me["id"])
    assert t["unread"] == 1
    assert run(client.post(f"/api/admin/support/{me['id']}", headers=adm, json={"text": "Qanday yordam?"})).status_code == 201
    assert run(client.get("/api/chat/unread", headers=h(u))).json()["support"] == 1
    items = run(client.get("/api/chat/support", headers=h(u))).json()["items"]
    assert [m["sender_role"] for m in items] == ["user", "admin"]
    assert run(client.get("/api/chat/unread", headers=h(u))).json()["support"] == 0
    # Admin suhbatni ochganda o'qilgan bo'ladi
    run(client.get(f"/api/admin/support/{me['id']}", headers=adm))
    t = next(x for x in run(client.get("/api/admin/support/threads", headers=adm)).json()["items"] if x["user_id"] == me["id"])
    assert t["unread"] == 0
    run(_sql("DELETE FROM chat_messages WHERE thread=$1 RETURNING id", f"support:{me['id']}"))


def test_package_no_fee_and_extends(client):
    """Haydovchi paket sotib oladi: balansdan narxi yechiladi, safar uchun xizmat haqi yechilmaydi,
    balans 0 bo'lsa ham onlayn bo'la oladi; ikkinchi paket muddatni uzaytiradi; pul yetmasa — 400."""
    pas, drv = login(client, "Yo'lovchi"), login(client, "Paketli")
    o, me = _ride(client, pas, drv)
    plans = run(client.get("/api/balance", headers=h(drv))).json()
    assert plans["mode"] == "per_order" and plans["package"] is None
    p10 = next(p for p in plans["plans"] if p["days"] == 10)
    run(fund(me["telegram_id"], 0))
    r = run(client.post(f"/api/balance/packages/{p10['id']}/buy", headers=h(drv)))
    assert r.status_code == 400 and "yetarli emas" in r.json()["detail"]
    run(fund(me["telegram_id"], int(p10["price"])))
    r = run(client.post(f"/api/balance/packages/{p10['id']}/buy", headers=h(drv)))
    assert r.status_code == 201, r.text
    assert r.json()["mode"] == "package" and r.json()["balance"] == 0
    end1 = r.json()["package"]["ends_at"]
    # Safar yakunlanadi — xizmat haqi yechilmaydi, balans 0 bo'lsa ham to'sqinlik yo'q
    for step in ("arrived", "start", "complete"):
        assert run(client.put(f"/api/orders/{o['id']}/{step}", headers=h(drv))).status_code == 200
    assert run(_sql("SELECT balance FROM users WHERE id=$1", me["id"])) == 0
    assert run(_sql("SELECT COUNT(*) FROM balance_tx WHERE ref_type='order' AND ref_id=$1", o["id"])) == 0
    assert run(client.get("/api/balance", headers=h(drv))).json()["blockers"] == []
    # Ikkinchi paket — muddat 10 kunga uzayadi
    run(fund(me["telegram_id"], int(p10["price"])))
    r = run(client.post(f"/api/balance/packages/{p10['id']}/buy", headers=h(drv)))
    from datetime import datetime
    end2 = r.json()["package"]["ends_at"]
    assert (datetime.fromisoformat(end2) - datetime.fromisoformat(end1)).days == 10
    # Paket tugadi — yana har buyurtma uchun
    run(_sql("UPDATE fee_subscriptions SET starts_at=NOW()-INTERVAL '30 days', ends_at=NOW()-INTERVAL '1 minute' WHERE user_id=$1 RETURNING id", me["id"]))
    assert run(client.get("/api/balance", headers=h(drv))).json()["mode"] == "per_order"


def test_package_only_for_drivers_and_admin_prices(client):
    usr = login(client, "Oddiy")
    plans = run(client.get("/api/admin/fee-plans", headers=_admin())).json()["items"]
    assert [p["days"] for p in plans][:3] == [10, 20, 30]
    pid = plans[0]["id"]
    assert run(client.post(f"/api/balance/packages/{pid}/buy", headers=h(usr))).status_code == 403
    old = int(plans[0]["price"])
    assert run(client.put(f"/api/admin/fee-plans/{pid}", headers=_admin(), json={"price": 45000})).status_code == 200
    assert run(client.get("/api/admin/fee-plans", headers=_admin())).json()["items"][0]["price"] == 45000
    run(client.put(f"/api/admin/fee-plans/{pid}", headers=_admin(), json={"price": old}))
