"""Market v2: dorixona litsenziyasi va qayta tekshiruv, kirill/lotin qidiruv, qoldiq, retsept, analog,
ish kunlari, sevimlilar, sharhlar, chegirmalar, ommaviy yuklash va do'kon paketi."""
from tests.test_authz import _me
from tests.test_balance_chat import _admin, _sql
from tests.test_market import SHOP, _code, _product, _shop
from tests.test_services_flow import PNG, client, h, login, loop, run  # noqa: F401


def _cat(client, auth, name):
    cats = run(client.get("/api/market/categories", params={"section": "all"}, headers=h(auth))).json()
    return next(c["id"] for c in cats if c["name"] == name)


def _order(client, buyer, mid, items, **extra):
    return run(client.post("/api/market/orders", headers=h(buyer), json={
        "merchant_id": mid, "delivery_type": "pickup", "items": items, **extra}))


def _finish(client, owner, mid, oid):
    for step in ("confirm", "ready"):
        r = run(client.post(f"/api/market/shops/{mid}/orders/{oid}/{step}", headers=h(owner),
                            json={} if step == "confirm" else None))
        assert r.status_code == 200, r.text
    r = run(client.post(f"/api/market/shops/{mid}/orders/{oid}/complete", headers=h(owner), json={"code": _code(oid)}))
    assert r.status_code == 200, r.text


def test_switching_to_pharmacy_needs_license_and_admin_review(client):
    owner = login(client, "Ayyor")
    shop = _shop(client, owner)
    pharm = _cat(client, owner, "Dorixona")
    body = {**SHOP, "category_id": pharm}
    assert run(client.put(f"/api/market/shops/{shop['id']}", headers=h(owner), json=body)).status_code == 422
    r = run(client.put(f"/api/market/shops/{shop['id']}", headers=h(owner), json={**body, "license_no": "L-77"}))
    assert r.status_code == 200 and r.json()["status"] == "pending"  # admin qayta tekshiradi
    assert "license_url" not in r.json()
    r = run(client.post(f"/api/market/shops/{shop['id']}/license", headers=h(owner),
                        files={"file": ("l.png", PNG, "image/png")}))
    assert r.status_code == 200
    d = run(client.get(f"/api/admin/market/merchants/{shop['id']}", headers=_admin())).json()
    assert d["license_no"] == "L-77" and d["license_link"].startswith("/api/market/files/license/")
    assert run(client.get(d["license_link"])).status_code == 200
    assert run(client.get(d["license_link"].replace("sig=", "sig=x"))).status_code == 403
    # Litsenziyasiz dorixonani admin ham tasdiqlay olmaydi
    run(_sql("UPDATE merchants SET license_no=NULL WHERE id=$1", shop["id"]))
    r = run(client.put(f"/api/admin/market/merchants/{shop['id']}/status", headers=_admin(), json={"status": "approved"}))
    assert r.status_code == 422


def test_cyrillic_search_stock_and_deals(client):
    owner, buyer = login(client, "Qoldiqchi"), login(client, "Qidiruvchi")
    shop = _shop(client, owner)
    p = _product(client, owner, shop["id"], "Shokolad Alpen", 10000, old_price=12000, stock_qty=3)
    found = run(client.get("/api/market/search", params={"q": "шоколад"}, headers=h(buyer))).json()
    assert [x["id"] for x in found] == [p["id"]]
    assert shop["id"] in [m["id"] for m in run(client.get("/api/market/merchants", params={"q": "ШОКОЛАД"},
                                                            headers=h(buyer))).json()]
    deals = run(client.get("/api/market/deals", headers=h(buyer))).json()
    assert p["id"] in [x["id"] for x in deals]
    r = _order(client, buyer, shop["id"], [{"product_id": p["id"], "qty": 5}])
    assert r.status_code == 409 and "qolgan" in r.json()["detail"]
    r = _order(client, buyer, shop["id"], [{"product_id": p["id"], "qty": 3}])
    assert r.status_code == 201
    _finish(client, owner, shop["id"], r.json()["id"])
    page = run(client.get(f"/api/market/merchants/{shop['id']}", headers=h(buyer))).json()
    item = next(x for x in page["products"] if x["id"] == p["id"])
    assert float(item["stock_qty"]) == 0 and item["in_stock"] is False


def test_prescription_required_and_private(client):
    owner, buyer, other = login(client, "Farmatsevt"), login(client, "Bemor2"), login(client, "Boshqa")
    shop = _shop(client, owner, category_id=_cat(client, owner, "Dorixona"), license_no="L-9")
    pill = _product(client, owner, shop["id"], "Antibiotik", 30000, rx_required=True)
    assert _order(client, buyer, shop["id"], [{"product_id": pill["id"], "qty": 1}]).status_code == 422
    tok = run(client.post("/api/market/prescriptions", headers=h(other),
                          files={"file": ("rx.png", PNG, "image/png")})).json()["token"]
    # Boshqa birovning retsepti ishlamaydi
    assert _order(client, buyer, shop["id"], [{"product_id": pill["id"], "qty": 1}],
                  prescription=tok).status_code == 422
    tok = run(client.post("/api/market/prescriptions", headers=h(buyer),
                          files={"file": ("rx.png", PNG, "image/png")})).json()["token"]
    r = _order(client, buyer, shop["id"], [{"product_id": pill["id"], "qty": 1}], prescription=tok)
    assert r.status_code == 201 and r.json()["has_prescription"]
    seen = run(client.get(f"/api/market/shops/{shop['id']}/orders/{r.json()['id']}", headers=h(owner))).json()
    assert seen["prescription_url"] and run(client.get(seen["prescription_url"])).status_code == 200


def test_substitute_needs_client_consent(client):
    owner, buyer = login(client, "Analogchi"), login(client, "Mijoz9")
    shop = _shop(client, owner)
    p = _product(client, owner, shop["id"], "Nurofen", 25000)
    o = _order(client, buyer, shop["id"], [{"product_id": p["id"], "qty": 1}]).json()
    item = o["items"][0]
    r = run(client.post(f"/api/market/shops/{shop['id']}/orders/{o['id']}/confirm", headers=h(owner), json={
        "items": [{"id": item["id"], "qty": 1, "price": 18000, "substitute": "Ibuprofen 200 mg"}]}))
    assert r.status_code == 200 and r.json()["status"] == "changed"
    o = run(client.get(f"/api/market/orders/{o['id']}", headers=h(buyer))).json()
    assert o["items"][0]["substitute"] == "Ibuprofen 200 mg" and float(o["total"]) == 18000


def test_work_days_break_favorites_reviews(client):
    owner, buyer = login(client, "Dam"), login(client, "Sevuvchi")
    shop = _shop(client, owner)
    today = run(_sql("SELECT EXTRACT(ISODOW FROM NOW() AT TIME ZONE 'Asia/Tashkent')::int"))
    other_days = [d for d in range(1, 8) if d != today]
    r = run(client.put(f"/api/market/shops/{shop['id']}", headers=h(owner), json={**SHOP, "work_days": other_days}))
    assert r.status_code == 200
    page = run(client.get(f"/api/market/merchants/{shop['id']}", headers=h(buyer))).json()
    assert page["open_now"] is False and page["always_open"] is False
    bad = {**SHOP, "break_from": "13:00"}
    assert run(client.put(f"/api/market/shops/{shop['id']}", headers=h(owner), json=bad)).status_code == 422
    run(client.put(f"/api/market/shops/{shop['id']}", headers=h(owner), json=SHOP))
    opened = run(client.get("/api/market/merchants", params={"open_now": True}, headers=h(buyer))).json()
    assert shop["id"] in [m["id"] for m in opened]
    assert run(client.post(f"/api/market/merchants/{shop['id']}/favorite", headers=h(buyer))).json()["is_fav"]
    favs = run(client.get("/api/market/merchants", params={"favorites": True}, headers=h(buyer))).json()
    assert [m["id"] for m in favs] == [shop["id"]] and favs[0]["is_fav"]
    run(client.delete(f"/api/market/merchants/{shop['id']}/favorite", headers=h(buyer)))
    assert run(client.get("/api/market/merchants", params={"favorites": True}, headers=h(buyer))).json() == []
    p = _product(client, owner, shop["id"], "Choy", 5000)
    o = _order(client, buyer, shop["id"], [{"product_id": p["id"], "qty": 1}]).json()
    _finish(client, owner, shop["id"], o["id"])
    run(client.post(f"/api/market/orders/{o['id']}/rate", headers=h(buyer), json={"merchant_stars": 5, "comment": "Zo'r"}))
    rv = run(client.get(f"/api/market/merchants/{shop['id']}/reviews", headers=h(buyer))).json()
    assert rv[0]["comment"] == "Zo'r" and rv[0]["stars"] == 5 and rv[0]["first_name"] == "Sevuvchi"


def test_bulk_import_and_market_package(client):
    owner, buyer = login(client, "Ulgurji"), login(client, "Xaridor7")
    shop = _shop(client, owner)
    items = [{"name": "Un 1-nav", "price": 9000, "section": "Un"}, {"name": "Shakar", "price": 14000, "stock_qty": 10}]
    r = run(client.post(f"/api/market/shops/{shop['id']}/products/bulk", headers=h(owner), json={"items": items}))
    assert r.json() == {"added": 2, "updated": 0, "skipped": 0}
    r = run(client.post(f"/api/market/shops/{shop['id']}/products/bulk", headers=h(owner),
                        json={"items": [{"name": "shakar", "price": 15000}]}))
    assert r.json()["updated"] == 1
    prods = run(client.get(f"/api/market/shops/{shop['id']}/products", headers=h(owner))).json()
    assert sorted(float(p["price"]) for p in prods) == [9000, 15000]
    # Paket: balansdan olinadi, faol bo'lsa foiz yechilmaydi
    me = _me(client, owner)
    pk = run(client.get("/api/market/packages", headers=h(owner))).json()
    plan = pk["plans"][0]
    assert not pk["active"]
    run(_sql("UPDATE users SET balance=0 WHERE id=$1", me["id"]))
    assert run(client.post(f"/api/market/packages/{plan['id']}/buy", headers=h(owner))).status_code == 409
    run(_sql("UPDATE users SET balance=$2 WHERE id=$1", me["id"], 500000))
    r = run(client.post(f"/api/market/packages/{plan['id']}/buy", headers=h(owner)))
    assert r.status_code == 201 and r.json()["active"]
    # Taksi paketlari ro'yxatiga do'kon paketi aralashmaydi
    taxi = run(client.get("/api/balance", headers=h(owner))).json()
    assert all(p["id"] != plan["id"] for p in taxi.get("plans", []))
    before = run(_sql("SELECT balance FROM users WHERE id=$1", me["id"]))
    o = _order(client, buyer, shop["id"], [{"product_id": prods[0]["id"], "qty": 2}]).json()
    _finish(client, owner, shop["id"], o["id"])
    assert run(_sql("SELECT balance FROM users WHERE id=$1", me["id"])) == before
