"""Chortoq Market: do'kon arizasi → admin tasdiqlashi → katalog → bron → tasdiqlash/o'zgartirish → olib ketish
yoki kuryer yetkazishi → xizmat haqlari, huquqlar va muddat tugashi."""
from app import database
from tests.test_authz import _me
from tests.test_balance_chat import _admin, _sql
from tests.test_services_flow import PNG, CHORTOQ, client, h, login, loop, run, taxi_vehicle  # noqa: F401

SHOP = {"name": "Test do'kon", "address": "Chortoq, markaz", "lat": CHORTOQ["lat"], "lng": CHORTOQ["lng"],
        "work_from": "00:00", "work_to": "23:59", "pickup": True, "platform_delivery": True}
HOME = {"address": "Chortoq, Navbahor 5", "lat": CHORTOQ["lat"] + 0.02, "lng": CHORTOQ["lng"] + 0.01}


def _shop(client, owner, approve=True, **extra):
    r = run(client.post("/api/market/shops", headers=h(owner), json={**SHOP, **extra}))
    assert r.status_code == 201, r.text
    shop = r.json()
    if approve:
        r = run(client.put(f"/api/admin/market/merchants/{shop['id']}/status", headers=_admin(),
                           json={"status": "approved"}))
        assert r.status_code == 200, r.text
    return shop


def _product(client, owner, mid, name="Non", price=4000, **extra):
    r = run(client.post(f"/api/market/shops/{mid}/products", headers=h(owner),
                        json={"name": name, "price": price, **extra}))
    assert r.status_code == 201, r.text
    return r.json()


def _code(oid):
    return run(_sql("SELECT code FROM market_orders WHERE id=$1", oid))


def test_shop_visible_only_after_approval_and_owner_rights(client):
    owner, other = login(client, "Do'kondor"), login(client, "Begona")
    shop = _shop(client, owner, approve=False)
    assert shop["status"] == "pending"
    ids = [m["id"] for m in run(client.get("/api/market/merchants", headers=h(other))).json()]
    assert shop["id"] not in ids
    # Begona odam mahsulot qo'sha olmaydi va bronlarni ko'ra olmaydi
    r = run(client.post(f"/api/market/shops/{shop['id']}/products", headers=h(other), json={"name": "x", "price": 1}))
    assert r.status_code == 403
    assert run(client.get(f"/api/market/shops/{shop['id']}/orders", headers=h(other))).status_code == 403
    run(client.put(f"/api/admin/market/merchants/{shop['id']}/status", headers=_admin(), json={"status": "approved"}))
    p = _product(client, owner, shop["id"], section="Non mahsulotlari")
    page = run(client.get(f"/api/market/merchants/{shop['id']}", headers=h(other))).json()
    assert page["open_now"] and [x["id"] for x in page["products"]] == [p["id"]]
    assert page["sections"] == ["Non mahsulotlari"]
    assert p["images"] == [] and page["products"][0]["images"] == []  # matn emas, ro'yxat
    found = run(client.get("/api/market/search", params={"q": "non"}, headers=h(other))).json()
    assert any(x["id"] == p["id"] for x in found)
    mine = run(client.get("/api/market/my-shops", headers=h(owner))).json()
    assert mine["shops"][0]["my_role"] == "owner"


def test_pickup_flow_with_changes_code_and_fee(client):
    owner, buyer = login(client, "Sotuvchi"), login(client, "Xaridor")
    shop = _shop(client, owner)
    bread = _product(client, owner, shop["id"], "Non", 4000)
    milk = _product(client, owner, shop["id"], "Sut", 12000, unit="litr")
    r = run(client.post("/api/market/orders", headers=h(buyer), json={
        "merchant_id": shop["id"], "delivery_type": "pickup",
        "items": [{"product_id": bread["id"], "qty": 3}, {"product_id": milk["id"], "qty": 2}]}))
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["status"] == "pending" and float(o["total"]) == 36000 and len(o["code"]) == 4
    # Kod faqat mijozda
    seen = run(client.get(f"/api/market/shops/{shop['id']}/orders/{o['id']}", headers=h(owner))).json()
    assert "code" not in seen and seen["client"]["first_name"] == "Xaridor"
    # Do'kon sutni 1 litr qoldiradi → mijoz roziligi kerak
    items = {i["name"]: i for i in seen["items"]}
    r = run(client.post(f"/api/market/shops/{shop['id']}/orders/{o['id']}/confirm", headers=h(owner), json={
        "items": [{"id": items["Sut"]["id"], "qty": 1, "price": 12000}], "note": "Sut 1 litr qoldi"}))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "changed" and float(r.json()["total"]) == 24000
    # Ko'paytirib bo'lmaydi
    r = run(client.post(f"/api/market/orders/{o['id']}/accept", headers=h(buyer)))
    assert r.status_code == 200 and r.json()["status"] == "confirmed"
    assert run(client.post(f"/api/market/shops/{shop['id']}/orders/{o['id']}/ready", headers=h(owner))).status_code == 200
    me = _me(client, owner)
    before = run(_sql("SELECT balance FROM users WHERE id=$1", me["id"]))
    r = run(client.post(f"/api/market/shops/{shop['id']}/orders/{o['id']}/complete", headers=h(owner),
                        json={"code": "0000" if _code(o["id"]) != "0000" else "1111"}))
    assert r.status_code == 400
    r = run(client.post(f"/api/market/shops/{shop['id']}/orders/{o['id']}/complete", headers=h(owner),
                        json={"code": _code(o["id"])}))
    assert r.status_code == 200 and r.json()["status"] == "completed"
    after = run(_sql("SELECT balance FROM users WHERE id=$1", me["id"]))
    assert before - after == 720  # 24 000 × 3%
    # Baho bir marta
    r = run(client.post(f"/api/market/orders/{o['id']}/rate", headers=h(buyer), json={"merchant_stars": 5}))
    assert r.status_code == 200
    assert run(client.post(f"/api/market/orders/{o['id']}/rate", headers=h(buyer),
                           json={"merchant_stars": 4})).status_code == 409
    assert float(run(_sql("SELECT rating FROM merchants WHERE id=$1", shop["id"]))) == 5


def test_platform_delivery_courier_flow(client):
    owner, buyer, courier = login(client, "Do'kon"), login(client, "Mijoz"), login(client, "Kuryer")
    shop = _shop(client, owner)
    p = _product(client, owner, shop["id"], "Guruch", 15000, unit="kg")
    q = run(client.post("/api/market/quote", headers=h(buyer), json={
        "merchant_id": shop["id"], "delivery_type": "platform", "lat": HOME["lat"], "lng": HOME["lng"]})).json()
    assert q["delivery_fee"] >= 7000 and q["distance_km"] > 0
    o = run(client.post("/api/market/orders", headers=h(buyer), json={
        "merchant_id": shop["id"], "delivery_type": "platform", **HOME,
        "items": [{"product_id": p["id"], "qty": 2}]})).json()
    assert float(o["delivery_fee"]) == q["delivery_fee"]
    cme = _me(client, courier)
    # Transporti yo'q — ola olmaydi
    run(client.post(f"/api/market/shops/{shop['id']}/orders/{o['id']}/confirm", headers=h(owner), json={}))
    r = run(client.post(f"/api/market/courier/orders/{o['id']}/take", headers=h(courier)))
    assert r.status_code == 403
    async def _vehicle():
        async with database.pool.acquire() as conn:
            await taxi_vehicle(conn, cme["id"], f"K{cme['telegram_id'] % 10**7}")
    run(_vehicle())
    avail = run(client.get("/api/market/courier/available", headers=h(courier))).json()
    assert any(x["id"] == o["id"] for x in avail["items"]) and avail["blockers"] == []
    r = run(client.post(f"/api/market/courier/orders/{o['id']}/take", headers=h(courier)))
    assert r.status_code == 200, r.text
    assert r.json()["courier"]["id"] == cme["id"]
    # Ikkinchi marta olib bo'lmaydi; mijoz kuryerni ko'radi
    assert run(client.post(f"/api/market/courier/orders/{o['id']}/take", headers=h(buyer))).status_code in (403, 409)
    run(client.post("/api/market/courier/location", headers=h(courier), json={"lat": 41.07, "lng": 71.82}))
    view = run(client.get(f"/api/market/orders/{o['id']}", headers=h(buyer))).json()
    assert view["courier"]["lat"] == 41.07
    # Chat: uch tomon
    assert run(client.post(f"/api/market/orders/{o['id']}/chat", headers=h(buyer), json={"text": "Salom"})).status_code == 201
    chat = run(client.get(f"/api/market/orders/{o['id']}/chat", headers=h(courier))).json()
    assert chat["me"] == "courier" and chat["items"][-1]["text"] == "Salom"
    # Do'kon platforma buyurtmasini o'zi yakunlay olmaydi
    r = run(client.post(f"/api/market/shops/{shop['id']}/orders/{o['id']}/complete", headers=h(owner),
                        json={"code": _code(o["id"])}))
    assert r.status_code == 409
    assert run(client.post(f"/api/market/courier/orders/{o['id']}/picked", headers=h(courier))).status_code == 200
    # Olgandan keyin voz kechib bo'lmaydi, mijoz bekor qila olmaydi
    assert run(client.post(f"/api/market/courier/orders/{o['id']}/release", headers=h(courier), json={})).status_code == 409
    assert run(client.post(f"/api/market/orders/{o['id']}/cancel", headers=h(buyer), json={})).status_code == 409
    cbefore = run(_sql("SELECT balance FROM users WHERE id=$1", cme["id"]))
    r = run(client.post(f"/api/market/courier/orders/{o['id']}/deliver", headers=h(courier),
                        json={"code": _code(o["id"])}))
    assert r.status_code == 200 and r.json()["status"] == "completed"
    fee = run(_sql("SELECT amount FROM service_fees WHERE code='market_delivery'"))
    assert cbefore - run(_sql("SELECT balance FROM users WHERE id=$1", cme["id"])) == fee


def test_validation_cancel_and_expire(client):
    owner, buyer = login(client, "Do'kon2"), login(client, "Mijoz2")
    shop = _shop(client, owner, platform_delivery=False, min_order=5000)
    p = _product(client, owner, shop["id"], "Shakar", 3000)
    off = _product(client, owner, shop["id"], "Tuz", 2000, in_stock=False)
    base = {"merchant_id": shop["id"], "items": [{"product_id": p["id"], "qty": 1}]}
    assert run(client.post("/api/market/orders", headers=h(buyer), json=base)).status_code == 422  # min_order
    assert run(client.post("/api/market/orders", headers=h(buyer), json={
        **base, "items": [{"product_id": off["id"], "qty": 3}]})).status_code == 409  # yo'q
    assert run(client.post("/api/market/orders", headers=h(buyer), json={
        **base, "delivery_type": "platform", **HOME, "items": [{"product_id": p["id"], "qty": 2}]})).status_code == 422
    # O'z do'koniga bron qilib bo'lmaydi
    assert run(client.post("/api/market/orders", headers=h(owner), json={
        **base, "items": [{"product_id": p["id"], "qty": 2}]})).status_code == 409
    o = run(client.post("/api/market/orders", headers=h(buyer), json={
        **base, "items": [{"product_id": p["id"], "qty": 2}]})).json()
    r = run(client.post(f"/api/market/orders/{o['id']}/cancel", headers=h(buyer), json={"reason": "Fikrim o'zgardi"}))
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    # Do'kon yopiq — bron yo'q
    run(client.put(f"/api/market/shops/{shop['id']}/open", headers=h(owner), json={"is_open": False}))
    assert run(client.post("/api/market/orders", headers=h(buyer), json={
        **base, "items": [{"product_id": p["id"], "qty": 2}]})).status_code == 409
    run(client.put(f"/api/market/shops/{shop['id']}/open", headers=h(owner), json={"is_open": True}))
    # Do'kon javob bermasa — muddat tugaydi
    o2 = run(client.post("/api/market/orders", headers=h(buyer), json={
        **base, "items": [{"product_id": p["id"], "qty": 2}]})).json()
    run(_sql("UPDATE market_orders SET updated_at=NOW() - INTERVAL '1 hour' WHERE id=$1 RETURNING id", o2["id"]))
    from app.services.market import expire_orders
    run(expire_orders())
    assert run(_sql("SELECT status FROM market_orders WHERE id=$1", o2["id"])) == "cancelled"
    assert run(_sql("SELECT cancelled_by FROM market_orders WHERE id=$1", o2["id"])) == "system"


def test_staff_and_admin(client):
    owner, worker = login(client, "Ega"), login(client, "Xodim")
    shop = _shop(client, owner)
    wme = _me(client, worker)
    run(_sql("UPDATE users SET login=$2 WHERE id=$1 RETURNING id", wme["id"], f"xodim{wme['id']}"))
    assert run(client.post(f"/api/market/shops/{shop['id']}/staff", headers=h(worker),
                           json={"login": "x" * 5})).status_code == 403
    r = run(client.post(f"/api/market/shops/{shop['id']}/staff", headers=h(owner), json={"login": f"xodim{wme['id']}"}))
    assert r.status_code == 201, r.text
    # Xodim mahsulot qo'sha oladi, lekin do'kon sozlamalarini o'zgartira olmaydi
    _product(client, worker, shop["id"], "Choy", 9000)
    assert run(client.put(f"/api/market/shops/{shop['id']}", headers=h(worker), json=SHOP)).status_code == 403
    adm = run(client.get("/api/admin/market/merchants", headers=_admin())).json()
    assert any(m["id"] == shop["id"] for m in adm)
    s = run(client.get("/api/admin/market/settings", headers=_admin())).json()
    r = run(client.put("/api/admin/market/settings", headers=_admin(), json={**s, "fee_percent": 3}))
    assert r.status_code == 200 and r.json()["fee_percent"] == 3
    assert run(client.get("/api/admin/market/summary", headers=_admin())).status_code == 200
    assert run(client.get("/api/admin/market/orders", headers=_admin(), params={"status": "active"})).status_code == 200
    # Bloklangan do'kon katalogda ko'rinmaydi
    run(client.put(f"/api/admin/market/merchants/{shop['id']}/status", headers=_admin(), json={"status": "blocked"}))
    assert run(client.get(f"/api/market/merchants/{shop['id']}", headers=h(worker))).status_code == 404


def test_bot_buttons_confirm_and_reject(client):
    owner, buyer, stranger = login(client, "Botdon"), login(client, "Botmijoz"), login(client, "Botbegona")
    shop = _shop(client, owner)
    p = _product(client, owner, shop["id"], "Olma", 10000, unit="kg")
    body = {"merchant_id": shop["id"], "items": [{"product_id": p["id"], "qty": 1}]}
    o1 = run(client.post("/api/market/orders", headers=h(buyer), json=body)).json()
    o2 = run(client.post("/api/market/orders", headers=h(buyer), json=body)).json()
    from app.services.market import bot_answer
    assert "tegishli emas" in run(bot_answer(_me(client, stranger)["telegram_id"], f"mk:c:{o1['id']}"))
    tg = _me(client, owner)["telegram_id"]
    assert run(bot_answer(tg, f"mk:c:{o1['id']}")).startswith("✅")
    assert run(_sql("SELECT status FROM market_orders WHERE id=$1", o1["id"])) == "confirmed"
    assert run(bot_answer(tg, f"mk:r:{o2['id']}")).startswith("❌")
    assert run(_sql("SELECT cancelled_by FROM market_orders WHERE id=$1", o2["id"])) == "merchant"
    # Takroriy bosish — xato emas, izoh qaytadi
    assert "allaqachon" in run(bot_answer(tg, f"mk:c:{o1['id']}"))


def test_pharmacy_section_is_separate_from_market(client):
    owner, buyer = login(client, "Dorixonachi"), login(client, "Bemor")
    cats = run(client.get("/api/market/categories", params={"section": "pharmacy"}, headers=h(buyer))).json()
    pharm_cat = next(c for c in cats if c["name"] == "Dorixona")
    assert all(c["section"] == "pharmacy" for c in cats)
    market_cats = run(client.get("/api/market/categories", headers=h(buyer))).json()
    assert pharm_cat["id"] not in [c["id"] for c in market_cats]
    r = run(client.post("/api/market/shops", headers=h(owner), json={**SHOP, "category_id": pharm_cat["id"]}))
    assert r.status_code == 422  # litsenziyasiz dorixona ochib bo'lmaydi
    pharmacy = _shop(client, owner, name="Test dorixona", category_id=pharm_cat["id"], license_no="L-001")
    shop = _shop(client, owner)
    pill = _product(client, owner, pharmacy["id"], "Paratsetamol", 3000)
    bread = _product(client, owner, shop["id"], "Paratsetamol noni", 3000)

    def ids(path, **params):
        return [x["id"] for x in run(client.get(f"/api/market/{path}", params=params, headers=h(buyer))).json()]
    assert pharmacy["id"] in ids("merchants", section="pharmacy") and shop["id"] not in ids("merchants", section="pharmacy")
    assert shop["id"] in ids("merchants") and pharmacy["id"] not in ids("merchants")
    assert ids("search", q="paratsetamol", section="pharmacy") == [pill["id"]]
    assert ids("search", q="paratsetamol") == [bread["id"]]
    page = run(client.get(f"/api/market/merchants/{pharmacy['id']}", headers=h(buyer))).json()
    assert page["section"] == "pharmacy"
    r = run(client.post("/api/market/orders", headers=h(buyer), json={
        "merchant_id": pharmacy["id"], "delivery_type": "pickup", "items": [{"product_id": pill["id"], "qty": 2}]}))
    assert r.status_code == 201, r.text
    mine = run(client.get("/api/market/orders/my", headers=h(buyer))).json()
    assert [o["section"] for o in mine if o["id"] == r.json()["id"]] == ["pharmacy"]
    assert run(client.get("/api/market/merchants", params={"section": "x"}, headers=h(buyer))).status_code == 422
