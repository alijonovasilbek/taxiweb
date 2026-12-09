"""Sanatoriyalar: 3D reja (admin), xona turlari, bo'sh joy hisobi, bron jarayoni, xizmat haqi, baholash, muddat."""
from datetime import date, timedelta

from tests.test_authz import _me
from tests.test_balance_chat import _admin, _sql
from tests.test_market import SHOP, _shop
from tests.test_market_v2 import _cat
from tests.test_services_flow import client, h, login, loop, run  # noqa: F401

PLAN = {"w": 120, "d": 80, "objects": [
    {"id": "A", "type": "building", "x": -20, "z": 0, "w": 30, "d": 12, "floors": 3, "label": "A korpus"},
    {"id": "pool", "type": "pool", "x": 25, "z": 10, "w": 20, "d": 10},
    {"id": "t1", "type": "trees", "x": 0, "z": -30, "w": 40, "d": 10},
]}
ROOM = {"name": "Standart", "price": 300000, "capacity": 2, "quantity": 1, "building": "A", "amenities": ["Wi-Fi", " "]}


def _day(n: int) -> str:
    return (date.today() + timedelta(days=n)).isoformat()


def _resort(client, owner):
    return _shop(client, owner, category_id=_cat(client, owner, "Sanatoriya"), name="Test sanatoriya",
                 amenities=["Basseyn"], check_in_time="14:00")


def _room(client, owner, mid, **extra):
    r = run(client.post(f"/api/resorts/shops/{mid}/rooms", headers=h(owner), json={**ROOM, **extra}))
    assert r.status_code == 201, r.text
    return r.json()


def _book(client, who, room_id, cin, cout, guests=2, **extra):
    return run(client.post("/api/resorts/bookings", headers=h(who), json={
        "room_id": room_id, "check_in": _day(cin), "check_out": _day(cout), "guests": guests, **extra}))


def test_plan_is_admin_only_validated_and_public(client):
    owner = login(client, "Sanatoriyachi")
    res = _resort(client, owner)
    shop = _shop(client, login(client, "Oddiydokon"))
    mid = res["id"]
    url = f"/api/admin/market/merchants/{mid}/plan"
    assert run(client.put(url, headers=h(owner), json=PLAN)).status_code in (401, 403)
    bad = {**PLAN, "objects": [*PLAN["objects"], {**PLAN["objects"][0]}]}
    assert run(client.put(url, headers=_admin(), json=bad)).status_code == 422  # takroriy id
    bad = {**PLAN, "objects": [{**PLAN["objects"][0], "type": "raketa"}]}
    assert run(client.put(url, headers=_admin(), json=bad)).status_code == 422
    assert run(client.put(f"/api/admin/market/merchants/{shop['id']}/plan", headers=_admin(), json=PLAN)).status_code == 422
    r = run(client.put(url, headers=_admin(), json=PLAN))
    assert r.status_code == 200 and r.json()["objects"] == 3
    _room(client, owner, mid)
    pub = run(client.get(f"/api/resorts/{mid}/plan")).json()  # ochiq: token kerak emas
    assert [o["id"] for o in pub["plan"]["objects"]] == ["A", "pool", "t1"] and pub["rooms"][0]["building"] == "A"
    html = run(client.get(f"/api/resorts/{mid}/view")).text
    assert "Turar joy korpusi" in html and "/*__TYPES__*/" not in html
    assert run(client.get("/api/resorts/static/three.module.min.js")).status_code == 200
    assert run(client.get("/api/resorts/static/..%2F..%2Fconfig.py")).status_code == 404
    # Do'kon (sanatoriya emas) rejasi yo'q
    assert run(client.get(f"/api/resorts/{shop['id']}/plan")).status_code == 404
    lst = run(client.get("/api/market/merchants", params={"section": "resort"}, headers=h(owner))).json()
    me = next(m for m in lst if m["id"] == mid)
    assert me["has_plan"] is True and float(me["min_price"]) == 300000 and me["amenities"] == ["Basseyn"]


def test_booking_availability_confirm_complete_fee_and_rating(client):
    owner, guest, other = login(client, "Mehmondo'st"), login(client, "Dam oluvchi"), login(client, "Ikkinchi")
    mid = _resort(client, owner)["id"]
    room = _room(client, owner, mid)
    assert _room(client, owner, mid, name="Lyuks")["amenities"] == ["Wi-Fi"]
    rooms = run(client.get(f"/api/resorts/{mid}/rooms", params={"check_in": _day(3), "check_out": _day(5)},
                           headers=h(guest))).json()
    std = next(r for r in rooms if r["id"] == room["id"])
    assert std["free"] == 1 and std["nights"] == 2 and std["total"] == 600000
    assert _book(client, guest, room["id"], 3, 5, guests=3).status_code == 422  # sig'imdan ko'p
    assert _book(client, guest, room["id"], -1, 2).status_code == 422          # o'tgan sana
    assert _book(client, guest, room["id"], 5, 3).status_code == 422           # teskari
    assert _book(client, owner, room["id"], 3, 5).status_code == 409           # o'z sanatoriyasi
    r = _book(client, guest, room["id"], 3, 5, comment="Kechroq kelamiz")
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["status"] == "pending" and float(b["total"]) == 600000 and "client_phone" not in b
    # Kesishgan sanaga ikkinchi bron — joy yo'q; kesishmaydigan — bo'ladi
    assert _book(client, other, room["id"], 4, 6).status_code == 409
    assert _book(client, other, room["id"], 5, 7).status_code == 201
    # Begona bronni ko'ra olmaydi; egasi mijoz telefonini ko'radi
    assert run(client.get(f"/api/resorts/bookings/{b['id']}", headers=h(other))).status_code == 404
    sb = run(client.get(f"/api/resorts/shops/{mid}/bookings/{b['id']}", headers=h(owner))).json()
    assert "client_phone" in sb
    assert run(client.get(f"/api/resorts/shops/{mid}/bookings", headers=h(other))).status_code == 403
    r = run(client.post(f"/api/resorts/shops/{mid}/bookings/{b['id']}/confirm", headers=h(owner), json={"note": "Kutamiz"}))
    assert r.status_code == 200 and r.json()["status"] == "confirmed"
    # Kelish kunidan oldin yakunlab bo'lmaydi
    assert run(client.post(f"/api/resorts/shops/{mid}/bookings/{b['id']}/complete", headers=h(owner))).status_code == 409
    run(_sql("UPDATE resort_bookings SET check_in=CURRENT_DATE - 2, check_out=CURRENT_DATE - 1 WHERE id=$1", b["id"]))
    owner_id = _me(client, owner)["id"]
    before = float(run(_sql("SELECT balance FROM users WHERE id=$1", owner_id)))
    r = run(client.post(f"/api/resorts/shops/{mid}/bookings/{b['id']}/complete", headers=h(owner)))
    assert r.status_code == 200 and r.json()["status"] == "completed"
    after = float(run(_sql("SELECT balance FROM users WHERE id=$1", owner_id)))
    assert before - after == 18000  # 600 000 ning 3 foizi
    assert run(client.post(f"/api/resorts/shops/{mid}/bookings/{b['id']}/complete", headers=h(owner))).status_code == 409
    r = run(client.post(f"/api/resorts/bookings/{b['id']}/rate", headers=h(guest), json={"stars": 5, "comment": "Zo'r"}))
    assert r.status_code == 200
    assert run(client.post(f"/api/resorts/bookings/{b['id']}/rate", headers=h(guest), json={"stars": 4})).status_code == 409
    revs = run(client.get(f"/api/market/merchants/{mid}/reviews", headers=h(other))).json()
    assert revs[0]["stars"] == 5 and revs[0]["comment"] == "Zo'r"
    my = run(client.get("/api/resorts/bookings/my", headers=h(guest))).json()
    assert my[0]["id"] == b["id"] and my[0]["rated"] is True


def test_reject_cancel_expiry_and_room_delete(client):
    owner, guest = login(client, "Oromgoh"), login(client, "Sayyoh")
    mid = _resort(client, owner)["id"]
    room = _room(client, owner, mid, quantity=2)
    b1 = _book(client, guest, room["id"], 10, 12).json()
    r = run(client.post(f"/api/resorts/shops/{mid}/bookings/{b1['id']}/reject", headers=h(owner), json={}))
    assert r.json()["status"] == "rejected" and r.json()["cancel_reason"]
    b2 = _book(client, guest, room["id"], 10, 12).json()
    run(client.post(f"/api/resorts/shops/{mid}/bookings/{b2['id']}/confirm", headers=h(owner), json={}))
    r = run(client.post(f"/api/resorts/bookings/{b2['id']}/cancel", headers=h(guest), json={"note": "Rejalar o'zgardi"}))
    assert r.json()["status"] == "cancelled"
    # Egasi tasdiqlangan bronni sababsiz bekor qila olmaydi
    b3 = _book(client, guest, room["id"], 10, 12).json()
    run(client.post(f"/api/resorts/shops/{mid}/bookings/{b3['id']}/confirm", headers=h(owner), json={}))
    assert run(client.post(f"/api/resorts/shops/{mid}/bookings/{b3['id']}/cancel", headers=h(owner),
                           json={})).status_code == 422
    # Javobsiz pending — 24 soatdan keyin avtomatik rad
    b4 = _book(client, guest, room["id"], 10, 12).json()
    run(_sql("UPDATE resort_bookings SET created_at=NOW() - INTERVAL '25 hours' WHERE id=$1", b4["id"]))
    from app.routers.resort import expire_bookings
    run(expire_bookings())
    assert run(_sql("SELECT status FROM resort_bookings WHERE id=$1", b4["id"])) == "rejected"
    # Bronlari bor xona turi o'chmaydi — yashiriladi
    r = run(client.delete(f"/api/resorts/shops/{mid}/rooms/{room['id']}", headers=h(owner))).json()
    assert r["hidden"] is True
    assert all(x["id"] != room["id"] for x in run(client.get(f"/api/resorts/{mid}/rooms", headers=h(guest))).json())


def test_admin_creates_resort_for_owner_by_phone(client):
    owner = login(client, "Telefonli")
    uid = _me(client, owner)["id"]
    phone = f"+99877{uid % 10_000_000:07d}"
    run(_sql("UPDATE users SET phone=$2 WHERE id=$1", uid, phone))
    cat = _cat(client, owner, "Dam olish maskani")
    body = {"owner_phone": phone[-9:], "category_id": cat, "name": "Admin qo'shgan maskan", "address": "Chortoq",
            "lat": SHOP["lat"], "lng": SHOP["lng"]}
    r = run(client.post("/api/admin/market/resorts", headers=_admin(), json=body))
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "approved" and r.json()["owner_id"] == uid
    assert run(client.post("/api/admin/market/resorts", headers=_admin(),
                           json={**body, "category_id": _cat(client, owner, "Oziq-ovqat")})).status_code == 422
    assert run(client.post("/api/admin/market/resorts", headers=_admin(),
                           json={**body, "owner_phone": "+998000000000"})).status_code == 404
    shops = run(client.get("/api/market/my-shops", headers=h(owner))).json()["shops"]
    assert shops[0]["section"] == "resort"


def test_units_floor_plan_pick_auto_assign_and_move(client):
    owner, guest, other = login(client, "Qavatchi"), login(client, "Mehmon1"), login(client, "Mehmon2")
    mid = _resort(client, owner)["id"]
    room = _room(client, owner, mid, quantity=99)
    base = f"/api/resorts/shops/{mid}/units"
    r = run(client.post(f"{base}/bulk", headers=h(owner), json={"room_id": room["id"], "floor_from": 2, "floor_to": 3, "per_floor": 3}))
    assert r.status_code == 201 and r.json() == {"created": 6, "skipped": 0}
    # Takror — o'tkazib yuboriladi; xona turi soni faol xonalarga tenglandi
    assert run(client.post(f"{base}/bulk", headers=h(owner), json={"room_id": room["id"], "floor_from": 2, "floor_to": 2, "per_floor": 3})).json()["skipped"] == 3
    # Boshqa korpusda ham 201-xona bo'lishi mumkin (raqam korpus ichida noyob)
    lux = _room(client, owner, mid, name="Lyuks B", building="B")
    rb = run(client.post(f"{base}/bulk", headers=h(owner), json={"room_id": lux["id"], "floor_from": 2, "floor_to": 2, "per_floor": 1}))
    assert rb.json()["created"] == 1
    units = [u for u in run(client.get(base, headers=h(owner))).json()["units"] if u["building"] == "A"]
    assert sorted(u["number"] for u in units) == ["201", "202", "203", "301", "302", "303"]
    assert all(u["building"] == "A" for u in units)
    by = {u["number"]: u["id"] for u in units}
    # 303 — ta'mirda (yopiq)
    u303 = next(u for u in units if u["number"] == "303")
    run(client.put(f"{base}/{u303['id']}", headers=h(owner), json={"room_id": room["id"], "number": "303", "floor": 3, "is_active": False}))
    rooms = run(client.get(f"/api/resorts/{mid}/rooms", params={"check_in": _day(5), "check_out": _day(7)}, headers=h(guest))).json()
    assert next(x for x in rooms if x["id"] == room["id"])["quantity"] == 5
    # Mijoz aniq xonani tanlaydi
    b = _book(client, guest, room["id"], 5, 7, unit_ids=[by["302"]])
    assert b.status_code == 201, b.text
    assert [u["number"] for u in b.json()["units"]] == ["302"]
    # Shu xona band — ikkinchi mijoz ololmaydi; tanlamasa — tizim birinchi bo'sh xonani beradi
    assert _book(client, other, room["id"], 6, 8, unit_ids=[by["302"]]).status_code == 409
    auto = _book(client, other, room["id"], 6, 8).json()
    assert [u["number"] for u in auto["units"]] == ["201"]
    plan = run(client.get(f"/api/resorts/{mid}/units", params={"check_in": _day(6), "check_out": _day(7), "building": "A"})).json()
    st = {u["number"]: u["status"] for u in plan["units"]}
    assert st == {"301": "free", "302": "busy", "303": "closed", "201": "busy", "202": "free", "203": "free"}
    assert [u["floor"] for u in plan["units"]][0] == 3  # yuqori qavat birinchi
    # Egasi bronni boshqa xonaga o'tkazadi (band xonaga — yo'q)
    mv = f"/api/resorts/shops/{mid}/bookings/{auto['id']}/units"
    assert run(client.post(mv, headers=h(owner), json={"unit_ids": [by["302"]]})).status_code == 409
    r = run(client.post(mv, headers=h(owner), json={"unit_ids": [by["203"]]}))
    assert r.status_code == 200 and [u["number"] for u in r.json()["units"]] == ["203"]
    # Faol bronli xonani o'chirib bo'lmaydi; bekor qilingach — bo'shaydi
    assert run(client.delete(f"{base}/{by['302']}", headers=h(owner))).status_code == 409
    run(client.post(f"/api/resorts/bookings/{b.json()['id']}/cancel", headers=h(guest), json={}))
    assert run(client.delete(f"{base}/{by['302']}", headers=h(owner))).status_code == 200
    lst = run(client.get(f"/api/resorts/shops/{mid}/bookings", headers=h(owner))).json()
    assert next(x for x in lst if x["id"] == auto["id"])["unit_numbers"] == ["203"]
