"""Avtoservis: ish oynalari, bo'sh vaqt, ikki bron to'qnashmasligi, holatlar, navbatsiz mijoz, xizmat haqi, muddatlar."""
import asyncio
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from app.services import autoservice as av
from app.utils import LOCAL_TZ
from tests.test_authz import _me
from tests.test_balance_chat import _admin, _sql
from tests.test_market import SHOP, _shop
from tests.test_market_v2 import _cat
from tests.test_services_flow import client, h, login, loop, run  # noqa: F401

M = {"work_days": [1, 2, 3, 4, 5, 6, 7], "work_from": time(9), "work_to": time(18), "break_from": None, "break_to": None}
MON = date(2026, 12, 14)


def _t(day, hh, mm=0):
    return datetime.combine(day, time(hh, mm), LOCAL_TZ)


def _at(days: int, hh: int, mm: int = 0) -> str:
    return _t(av.now_local().date() + timedelta(days=days), hh, mm).isoformat()


def _day(days: int) -> str:
    return (av.now_local().date() + timedelta(days=days)).isoformat()


def _auto(client, owner, cat="Avtomoyka", **extra):
    return _shop(client, owner, category_id=_cat(client, owner, cat), name=f"Test {cat}", **extra)["id"]


def _service(client, owner, mid, name="Kuzov yuvish", price=30000, minutes=30, **extra):
    r = run(client.post(f"/api/auto/shops/{mid}/services", headers=h(owner), json={
        "name": name, "price": price, "duration_min": minutes, **extra}))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _book(client, who, mid, ids, at, **extra):
    return run(client.post("/api/auto/visits", headers=h(who), json={
        "merchant_id": mid, "service_ids": ids, "starts_at": at, "car_model": "Cobalt", "car_plate": "50 a 777 aa", **extra}))


def _slots(client, who, mid, ids, day, **extra):
    r = run(client.get(f"/api/auto/{mid}/slots", headers=h(who), params={
        "day": day, "service_ids": ",".join(map(str, ids)), **extra}))
    assert r.status_code == 200, r.text
    return r.json()


def _act(client, owner, mid, vid, action, body=None):
    return run(client.post(f"/api/auto/shops/{mid}/visits/{vid}/{action}", headers=h(owner), json=body or {}))


# ── Ish oynalari (bazasiz) ───────────────────────────────────────────────────

def test_windows_break_night_and_full_day():
    w = av.windows({**M, "break_from": time(13), "break_to": time(14)}, MON, MON)
    assert (_t(MON, 9), _t(MON, 13)) in w and (_t(MON, 14), _t(MON, 18)) in w
    assert not av.fits(w, _t(MON, 12, 45), _t(MON, 13, 15))  # tanaffusga kirib qoladi

    # Tungi ish yakshanba boshlanadi va dushanba 04:00 gacha; dushanba dam olish kuni
    night = {**M, "work_days": [7], "work_from": time(20), "work_to": time(4)}
    w = av.windows(night, MON, MON)
    assert w == [(_t(MON - timedelta(days=1), 20), _t(MON, 4))]

    # Tungi ishda yarim tundan keyingi tanaffus
    w = av.windows({**night, "break_from": time(1), "break_to": time(2)}, MON, MON)
    assert w == [(_t(MON - timedelta(days=1), 20), _t(MON, 1)), (_t(MON, 2), _t(MON, 4))]

    # Kecha-kunduz: yarim tundan o'tadigan ish ham sig'adi
    w = av.windows({**M, "work_from": time(0), "work_to": time(23, 59)}, MON, MON + timedelta(days=1))
    assert len(w) == 1 and av.fits(w, _t(MON, 23, 30), _t(MON + timedelta(days=1), 1))


def test_respond_deadline_waits_for_opening():
    now = _t(MON, 22)  # yopiq; ertaga 09:00 da ochiladi
    nxt = MON + timedelta(days=1)
    assert av.respond_by(M, _t(nxt, 15), now) == _t(nxt, 9, 30)
    assert av.respond_by(M, _t(nxt, 9), now) == _t(nxt, 9)  # bron vaqtidan kech emas
    assert av.respond_by(M, _t(nxt, 15), _t(MON, 10)) == _t(MON, 10, 30)


# ── Bron ─────────────────────────────────────────────────────────────────────

def test_instant_booking_slots_car_price_and_conflict(client):
    owner, a, b = login(client, "Moykachi"), login(client, "Birinchi"), login(client, "Ikkinchi")
    mid = _auto(client, owner)
    wash = _service(client, owner, mid, prices={"suv": 45000}, car_classes=["sedan", "suv"])
    info = run(client.get(f"/api/auto/{mid}/services", headers=h(a))).json()
    assert info["bookable"] and info["instant"] and info["services"][0]["prices"] == {"suv": 45000}
    posts = run(client.get(f"/api/auto/shops/{mid}/posts", headers=h(owner))).json()
    assert [p["name"] for p in posts] == ["1-boks"] and posts[0]["all_services"]  # birinchi xizmat bilan ochildi

    s = _slots(client, a, mid, [wash], _day(2), car_class="suv")
    assert s["total"] == 45000 and s["price_fixed"] and len(s["slots"]) == 96 and all(x["free"] == 1 for x in s["slots"])
    assert run(client.get(f"/api/auto/{mid}/slots", headers=h(a), params={
        "day": _day(2), "service_ids": str(wash), "car_class": "truck"})).status_code == 422

    r = _book(client, a, mid, [wash], _at(2, 10), car_class="suv")
    assert r.status_code == 201, r.text
    v = r.json()
    assert v["status"] == "confirmed" and float(v["total"]) == 45000 and v["car_plate"] == "50 A 777 AA"
    assert v["starts_at"] == _at(2, 10) and v["can_cancel"] and "client_name" not in v

    busy = {x["label"]: x["free"] for x in _slots(client, b, mid, [wash], _day(2))["slots"]}
    assert busy["09:30"] == 1 and busy["09:45"] == 0 and busy["10:15"] == 0 and busy["10:30"] == 1
    assert _book(client, b, mid, [wash], _at(2, 10, 15)).status_code == 409
    assert _book(client, b, mid, [wash], _at(2, 10, 30)).status_code == 201
    assert _book(client, b, mid, [wash], _at(2, 11, 7)).status_code == 422    # 15 daqiqalik qadam emas
    assert _book(client, b, mid, [wash], _at(-1, 10)).status_code == 422      # o'tgan
    assert _book(client, b, mid, [wash], _at(40, 10)).status_code == 422      # juda uzoq
    assert _book(client, owner, mid, [wash], _at(3, 10)).status_code == 409   # o'z servisi
    # Begona ko'ra olmaydi; egasi telefon va mijozni ko'radi
    assert run(client.get(f"/api/auto/visits/{v['id']}", headers=h(b))).status_code == 404
    assert run(client.get(f"/api/auto/shops/{mid}/visits/{v['id']}", headers=h(b))).status_code == 403
    assert "client_phone" in run(client.get(f"/api/auto/shops/{mid}/visits/{v['id']}", headers=h(owner))).json()
    # Bekor qilinsa — vaqt bo'shaydi
    assert run(client.post(f"/api/auto/visits/{v['id']}/cancel", headers=h(a), json={})).json()["status"] == "cancelled"
    assert _book(client, b, mid, [wash], _at(2, 10)).status_code == 201


def test_parallel_bookings_never_overlap(client):
    owner = login(client, "Poyga egasi")
    mid = _auto(client, owner)
    wash = _service(client, owner, mid, minutes=60)
    run(client.post(f"/api/auto/shops/{mid}/posts", headers=h(owner), json={"name": "2-boks"}))
    people = [login(client, f"Poygachi {i}") for i in range(6)]

    async def all_at_once():
        return await asyncio.gather(*[client.post("/api/auto/visits", headers=h(p), json={
            "merchant_id": mid, "service_ids": [wash], "starts_at": _at(4, 12)}) for p in people])
    codes = sorted(r.status_code for r in run(all_at_once()))
    assert codes == [201, 201, 409, 409, 409, 409]  # ikki boks — roppa-rosa ikki bron
    assert run(_sql("SELECT COUNT(DISTINCT post_id) FROM shop_visits WHERE merchant_id=$1", mid)) == 2


def test_posts_by_service_closed_post_and_hours(client):
    owner, c = login(client, "Bokschi"), login(client, "Mijoz boks")
    mid = _auto(client, owner, work_from="09:00", work_to="18:00", break_from="13:00", break_to="14:00")
    wash, polish = _service(client, owner, mid), _service(client, owner, mid, name="Polirovka", minutes=120)
    pid = run(client.get(f"/api/auto/shops/{mid}/posts", headers=h(owner))).json()[0]["id"]
    put = lambda **kw: run(client.put(f"/api/auto/shops/{mid}/posts/{pid}", headers=h(owner), json={"name": "A", **kw}))  # noqa: E731
    assert put(service_ids=[wash]).status_code == 200
    assert put(service_ids=[999999]).status_code == 422
    sv = run(client.get(f"/api/auto/{mid}/services", headers=h(c))).json()["services"]
    assert {s["id"]: s["bookable"] for s in sv} == {wash: True, polish: False}
    assert _slots(client, c, mid, [polish], _day(2))["slots"] == []
    assert _book(client, c, mid, [wash, polish], _at(2, 10)).status_code == 409
    labels = [x["label"] for x in _slots(client, c, mid, [wash], _day(2))["slots"]]
    assert labels[0] == "09:00" and "12:30" in labels and "12:45" not in labels and labels[-1] == "17:30"
    assert _book(client, c, mid, [wash], _at(2, 12, 45)).status_code == 409  # tanaffusga tushadi
    assert _book(client, c, mid, [wash], _at(2, 9)).status_code == 201
    r = put(service_ids=[wash], is_active=False)
    assert r.json()["upcoming"] == 1
    assert _book(client, c, mid, [wash], _at(2, 15)).status_code == 409      # boks yopiq
    assert run(client.delete(f"/api/auto/shops/{mid}/posts/{pid}", headers=h(owner))).status_code == 409  # bron bor


def test_workshop_confirm_propose_complete_fee_rating(client):
    owner, c = login(client, "Usta"), login(client, "Mashina egasi")
    mid = _auto(client, owner, "Ustaxona")
    look = _service(client, owner, mid, name="Motor ta'miri", price=None, price_type="inspect", minutes=60)
    r = _book(client, c, mid, [look], _at(2, 10), comment="Motor qiziyapti")
    v = r.json()
    assert r.status_code == 201 and v["status"] == "pending" and v["respond_by"] and not v["price_fixed"]
    # Ko'chirish vaqtlari: bronning o'zi band hisoblanmaydi; begona ko'ra olmaydi
    move = lambda who: run(client.get(f"/api/auto/shops/{mid}/visits/{v['id']}/slots", headers=h(who), params={"day": _day(2)}))  # noqa: E731
    mv = move(owner).json()
    assert mv["duration_min"] == 60 and {x["label"]: x["free"] for x in mv["slots"]}["10:30"] == 1
    assert {x["label"]: x["free"] for x in _slots(client, c, mid, [look], _day(2))["slots"]}["10:30"] == 0
    assert move(c).status_code == 403
    # Boshqa vaqt taklifi: mijoz rozi bo'lguncha yangi vaqt band, eskisi bo'sh
    r = _act(client, owner, mid, v["id"], "reschedule", {"starts_at": _at(2, 15), "note": "Ertalab band"})
    assert r.status_code == 200 and r.json()["status"] == "proposed" and r.json()["orig_starts_at"] == _at(2, 10)
    free = {x["label"]: x["free"] for x in _slots(client, c, mid, [look], _day(2))["slots"]}
    assert free["10:00"] == 1 and free["15:00"] == 0
    assert _act(client, owner, mid, v["id"], "confirm").status_code == 409  # endi mijoz navbati
    r = run(client.post(f"/api/auto/visits/{v['id']}/accept", headers=h(c)))
    assert r.json()["status"] == "confirmed"
    assert _act(client, owner, mid, v["id"], "complete", {"final_total": 1}).status_code == 409  # vaqti kelmagan
    assert _act(client, owner, mid, v["id"], "no-show").status_code == 409
    assert _act(client, owner, mid, v["id"], "start").json()["status"] == "in_progress"
    assert _act(client, owner, mid, v["id"], "complete").status_code == 422  # narxi aniq emas — summa majburiy
    oid = _me(client, owner)["id"]
    before = run(_sql("SELECT balance FROM users WHERE id=$1", oid))
    r = _act(client, owner, mid, v["id"], "complete", {"final_total": 500000})
    assert r.status_code == 200 and float(r.json()["final_total"]) == 500000
    assert before - run(_sql("SELECT balance FROM users WHERE id=$1", oid)) == Decimal(15000)  # 3%
    assert _act(client, owner, mid, v["id"], "complete", {"final_total": 1}).status_code == 409
    rate = lambda n: run(client.post(f"/api/auto/visits/{v['id']}/rate", headers=h(c), json={"stars": n, "comment": "Zo'r"}))  # noqa: E731
    assert rate(5).status_code == 200 and rate(4).status_code == 409
    revs = run(client.get(f"/api/market/merchants/{mid}/reviews", headers=h(c))).json()
    assert revs[0]["stars"] == 5
    st = run(client.get(f"/api/auto/shops/{mid}/stats", headers=h(owner), params={"days": 1})).json()
    assert st["fee"] == 15000 and st["done"] == 1 and float(st["revenue"]) == 500000


def test_walkin_blocks_post_no_fee_extend_and_board(client):
    owner, c = login(client, "Navbatchi"), login(client, "Navbat mijoz")
    mid = _auto(client, owner)
    wash = _service(client, owner, mid, minutes=30)
    walk = lambda: run(client.post(f"/api/auto/shops/{mid}/walkin", headers=h(owner), json={"service_ids": [wash]}))  # noqa: E731
    assert run(client.post(f"/api/auto/shops/{mid}/walkin", headers=h(c), json={"service_ids": [wash]})).status_code == 403
    lst = lambda **kw: [m["id"] for m in run(client.get("/api/market/merchants", headers=h(c), params={"section": "auto", "limit": 100, **kw})).json()]  # noqa: E731
    assert mid in lst(free_now=True)
    r = walk()
    assert r.status_code == 201 and r.json()["status"] == "in_progress" and r.json()["source"] == "walkin"
    vid = r.json()["id"]
    assert mid not in lst(free_now=True) and mid in lst() and mid in lst(q="kuzov")
    assert walk().status_code == 409  # yagona boks band
    end = datetime.fromisoformat(r.json()["ends_at"])
    r = _act(client, owner, mid, vid, "extend", {"minutes": 15})
    assert datetime.fromisoformat(r.json()["ends_at"]) - end == timedelta(minutes=15)
    b = run(client.get(f"/api/auto/shops/{mid}/board", headers=h(owner))).json()
    assert len(b["posts"]) == 1 and b["windows"] and any(x["id"] == vid for x in b["visits"])
    # Cho'zilib ketgan ish: tugash vaqti o'tgan bo'lsa ham boks band
    run(_sql("UPDATE shop_visits SET starts_at=NOW()-INTERVAL '2 hours', ends_at=NOW()-INTERVAL '1 hour' WHERE id=$1", vid))
    assert walk().status_code == 409 and mid not in lst(free_now=True)
    oid = _me(client, owner)["id"]
    before = run(_sql("SELECT balance FROM users WHERE id=$1", oid))
    assert _act(client, owner, mid, vid, "complete").json()["status"] == "completed"
    assert run(_sql("SELECT balance FROM users WHERE id=$1", oid)) == before


def test_limits_no_show_cars_and_staff_setting(client):
    owner, c = login(client, "Limitchi"), login(client, "Limit mijoz")
    mid = _auto(client, owner)
    wash = _service(client, owner, mid)
    car = run(client.post("/api/auto/cars", headers=h(c), json={"model": "Tracker", "plate": "50b001bb", "car_class": "suv"})).json()
    assert run(client.put(f"/api/auto/cars/{car['id']}", headers=h(owner), json={"model": "Xx"})).status_code == 404
    ids = []
    for i in range(3):
        r = _book(client, c, mid, [wash], _at(5, 10 + i), car_id=car["id"])
        assert r.status_code == 201 and r.json()["car_model"] == "Tracker" and r.json()["car_class"] == "suv"
        ids.append(r.json()["id"])
    assert _book(client, c, mid, [wash], _at(5, 15)).status_code == 409  # 3 ta faol bron
    blockers = run(client.get("/api/users/me/delete-check", headers=h(c))).json()["blockers"]
    assert any("Xizmatlar" in b for b in blockers)
    # Uch marta kelmagan mijozga darhol tasdiq yo'q
    run(_sql("UPDATE shop_visits SET status='no_show', starts_at=starts_at-INTERVAL '7 days', "
             "ends_at=ends_at-INTERVAL '7 days' WHERE id=ANY($1::int[])", ids))
    assert _book(client, c, mid, [wash], _at(5, 10)).json()["status"] == "pending"
    # Egasi darhol tasdiqni o'chiradi; begona o'zgartira olmaydi
    url = f"/api/auto/shops/{mid}/settings"
    assert run(client.put(url, headers=h(c), json={"auto_confirm": False})).status_code == 403
    assert run(client.put(url, headers=h(owner), json={"auto_confirm": False})).status_code == 200
    d = login(client, "Yangi mijoz")
    assert _book(client, d, mid, [wash], _at(5, 12)).json()["status"] == "pending"


def test_tick_expires_reminds_and_autocloses(client):
    owner, c = login(client, "Unutgan usta"), login(client, "Kutgan mijoz")
    mid = _auto(client, owner, "Ustaxona")
    fix = _service(client, owner, mid, price=100000)
    late = _book(client, c, mid, [fix], _at(3, 10)).json()["id"]
    done = _book(client, c, mid, [fix], _at(3, 12)).json()["id"]
    soon = _book(client, c, mid, [fix], _at(3, 14)).json()["id"]
    for v in (done, soon):
        assert _act(client, owner, mid, v, "confirm").json()["status"] == "confirmed"
    run(_sql("UPDATE shop_visits SET respond_by=NOW()-INTERVAL '1 minute' WHERE id=$1", late))
    run(_sql("UPDATE shop_visits SET starts_at=NOW()-INTERVAL '27 hours', ends_at=NOW()-INTERVAL '26 hours' WHERE id=$1", done))
    run(_sql("UPDATE shop_visits SET starts_at=NOW()+INTERVAL '50 minutes', ends_at=NOW()+INTERVAL '80 minutes', "
             "created_at=NOW()-INTERVAL '1 day' WHERE id=$1", soon))
    oid = _me(client, owner)["id"]
    before = run(_sql("SELECT balance FROM users WHERE id=$1", oid))
    run(av.tick())
    run(av.tick())  # takror ishlasa ham bir marta yechiladi
    st = lambda v: run(_sql("SELECT status FROM shop_visits WHERE id=$1", v))  # noqa: E731
    assert (st(late), st(done), st(soon)) == ("rejected", "completed", "confirmed")
    assert before - run(_sql("SELECT balance FROM users WHERE id=$1", oid)) == Decimal(3000)
    cid = _me(client, c)["id"]
    n = run(_sql("SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND title LIKE '%yaqinlashdi%'", cid))
    assert n == 1
    # Boshlanishiga 1 soatdan kam: ilovadan bekor qilib bo'lmaydi
    assert run(client.post(f"/api/auto/visits/{soon}/cancel", headers=h(c), json={})).status_code == 409


def test_admin_adds_lists_and_switches_section(client):
    owner, c = login(client, "Admin qo'shgan"), login(client, "Kalit mijoz")
    oid = _me(client, owner)["id"]
    run(_sql("UPDATE users SET phone='+998977770033' WHERE id=$1", oid))
    body = {**SHOP, "owner_phone": "+998977770033", "name": "Admin moyka"}
    assert run(client.post("/api/admin/market/autos", headers=_admin(), json={
        **body, "category_id": _cat(client, owner, "Sanatoriya")})).status_code == 422
    r = run(client.post("/api/admin/market/autos", headers=_admin(), json={
        **body, "category_id": _cat(client, owner, "Avtomoyka")}))
    assert r.status_code == 201, r.text
    mid = r.json()["id"]
    assert r.json()["status"] == "approved" and r.json()["work_from"].startswith("08:00")
    wash = _service(client, owner, mid)
    assert _book(client, c, mid, [wash], _at(2, 10)).status_code == 201
    r = run(client.get("/api/admin/market/auto-visits", headers=_admin(), params={"q": "admin moyka"})).json()
    assert r["total"] >= 1 and r["items"][0]["merchant_name"] == "Admin moyka" and r["items"][0]["services"]
    d = run(client.get(f"/api/admin/market/merchants/{mid}", headers=_admin())).json()
    assert [x["id"] for x in d["services"]] == [wash] and len(d["posts"]) == 1
    row = run(client.get("/api/admin/market/merchants", headers=_admin(), params={"section": "auto", "q": "admin moyka"})).json()[0]
    assert row["products"] == 1 and row["orders"] == 1
    s = run(client.get("/api/admin/market/settings", headers=_admin())).json()
    assert s["auto_enabled"] is True
    put = lambda **kw: run(client.put("/api/admin/market/settings", headers=_admin(), json={**s, **kw}))  # noqa: E731
    try:
        assert put(auto_enabled=False).json()["auto_enabled"] is False
        assert run(client.get("/api/auto/config")).json()["enabled"] is False
        assert _book(client, c, mid, [wash], _at(2, 12)).status_code == 503
    finally:
        assert put(auto_enabled=True).json()["auto_enabled"] is True
    assert _book(client, c, mid, [wash], _at(2, 12)).status_code == 201


def test_old_sections_do_not_show_autoservices(client):
    owner = login(client, "Bo'lim egasi")
    mid = _auto(client, owner)
    for section in ("market", "pharmacy", "resort"):
        rows = run(client.get("/api/market/merchants", headers=h(owner), params={"section": section, "limit": 100})).json()
        assert mid not in [m["id"] for m in rows]
    assert run(client.get(f"/api/resorts/{mid}/rooms", headers=h(owner))).status_code == 404


def _notes(client, who, like):
    uid = _me(client, who)["id"]
    return run(_sql("SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND title LIKE $2", uid, f"%{like}%"))


async def _with_conn(fn, *a):
    from app.database import pool
    async with pool.acquire() as conn:
        return await fn(conn, *a)


def test_day_before_and_answer_reminders(client):
    owner, c = login(client, "Eslatma usta"), login(client, "Eslatma mijoz")
    wash_shop, shop = _auto(client, owner), _auto(client, login(client, "Eslatma usta 2"), "Ustaxona")
    wash = _service(client, owner, wash_shop)
    v = _book(client, c, wash_shop, [wash], _at(1, 10)).json()["id"]
    evening, noon = _t(av.now_local().date(), 19), _t(av.now_local().date(), 12)
    run(_sql("UPDATE shop_visits SET created_at=$2 WHERE id=$1", v, evening - timedelta(hours=1)))
    run(_with_conn(av.remind_tomorrow, evening))  # hozirgina olingan bron — eslatma ortiqcha
    assert _notes(client, c, "Ertaga bron bor") == 0
    run(_sql("UPDATE shop_visits SET created_at=$2 WHERE id=$1", v, evening - timedelta(days=1)))
    run(_with_conn(av.remind_tomorrow, noon))  # faqat kechqurun
    assert _notes(client, c, "Ertaga bron bor") == 0
    for _ in range(2):
        run(_with_conn(av.remind_tomorrow, evening))
    assert _notes(client, c, "Ertaga bron bor") == 1

    # Javob muddati: servisga bir marta; boshqa vaqt taklifidan keyin — mijozga bir marta
    run(_sql("UPDATE merchants SET owner_id=$2 WHERE id=$1", shop, _me(client, owner)["id"]))
    fix = _service(client, owner, shop, name="Ta'mir")
    p = _book(client, c, shop, [fix], _at(3, 10)).json()["id"]
    run(_with_conn(av.remind_answers))
    assert _notes(client, owner, "javobingizni kutyapti") == 0
    near = "UPDATE shop_visits SET respond_by=NOW()+INTERVAL '5 minutes', updated_at=NOW()-INTERVAL '25 minutes' WHERE id=$1"
    run(_sql(near, p))
    for _ in range(2):
        run(_with_conn(av.remind_answers))
    assert _notes(client, owner, "javobingizni kutyapti") == 1 and _notes(client, c, "taklifiga javob") == 0
    assert _act(client, owner, shop, p, "reschedule", {"starts_at": _at(3, 15)}).json()["status"] == "proposed"
    run(_sql(near, p))
    for _ in range(2):
        run(_with_conn(av.remind_answers))
    assert _notes(client, owner, "javobingizni kutyapti") == 1 and _notes(client, c, "taklifiga javob") == 1


def test_no_show_history_undo_and_reports(client):
    owner, c = login(client, "Hisobot usta"), login(client, "Kelmagan mijoz")
    mid = _auto(client, owner)
    wash = _service(client, owner, mid, price=50000)
    ids = [_book(client, c, mid, [wash], _at(4, 10 + i)).json()["id"] for i in range(2)]
    for i, v in enumerate(ids):
        run(_sql("UPDATE shop_visits SET starts_at=NOW()-make_interval(mins => $2), ends_at=NOW()-make_interval(mins => $2 - 10) "
                 "WHERE id=$1", v, 40 + 20 * i))
        r = _act(client, owner, mid, v, "no-show")
        assert r.status_code == 200 and r.json()["status"] == "no_show" and r.json()["client_missed"] == i + 1
    fresh = _book(client, c, mid, [wash], _at(4, 10)).json()["id"]
    get = lambda v, who=owner: run(client.get(f"/api/auto/shops/{mid}/visits/{v}", headers=h(who)))  # noqa: E731
    assert get(fresh).json()["client_missed"] == 2
    mine = run(client.get(f"/api/auto/visits/{fresh}", headers=h(c))).json()
    assert "client_missed" not in mine and "day_reminded" not in mine and "answer_reminded" not in mine
    text = run(_sql("SELECT message FROM notifications WHERE user_id=$1 AND type='auto_merchant' ORDER BY id DESC LIMIT 1",
                    _me(client, owner)["id"]))
    assert "2 marta bronga kelmagan" in text
    rep = lambda: run(client.get("/api/admin/market/auto-report", headers=_admin(), params={"days": 7})).json()  # noqa: E731
    row = lambda: next(x for x in rep()["shops"] if x["id"] == mid)  # noqa: E731
    cid = _me(client, c)["id"]
    assert row()["no_shows"] == 2 and next(x for x in rep()["clients"] if x["id"] == cid)["missed"] == 2

    # Adashib qo'yilgan «Kelmadi»: yakunlashga o'zgaradi, xizmat haqi olinadi; begona va eski bronda — yo'q
    oid = _me(client, owner)["id"]
    before = run(_sql("SELECT balance FROM users WHERE id=$1", oid))
    assert _act(client, c, mid, ids[0], "complete").status_code == 403
    r = _act(client, owner, mid, ids[0], "complete").json()
    assert r["status"] == "completed" and r["cancel_reason"] is None and r["client_missed"] == 1 and r["client_done"] == 1
    assert before - run(_sql("SELECT balance FROM users WHERE id=$1", oid)) == Decimal(1500)
    assert _act(client, owner, mid, ids[0], "complete").status_code == 409
    run(_sql("UPDATE shop_visits SET starts_at=starts_at-INTERVAL '3 days', ends_at=ends_at-INTERVAL '3 days' WHERE id=$1", ids[1]))
    assert _act(client, owner, mid, ids[1], "complete").status_code == 409

    x = row()
    assert (x["done"], x["no_shows"], x["unanswered"], x["zero"]) == (1, 1, 0, 0)
    assert float(x["revenue"]) == 50000 and float(x["fee"]) == 1500
    assert run(client.get("/api/admin/market/auto-report", headers=h(owner))).status_code in (401, 403)

    # Egasi hisoboti: oldingi davr va Excel uchun ro'yxat
    run(_sql("""INSERT INTO shop_visits(merchant_id, post_id, source, starts_at, ends_at, status, final_total)
                SELECT merchant_id, post_id, 'walkin', NOW()-INTERVAL '9 days', NOW()-INTERVAL '9 days'+INTERVAL '10 minutes',
                       'completed', 20000 FROM shop_visits WHERE id=$1""", ids[0]))
    st = run(client.get(f"/api/auto/shops/{mid}/stats", headers=h(owner), params={"days": 7})).json()
    assert float(st["revenue"]) == 50000 and float(st["prev"]["revenue"]) == 20000 and st["prev"]["done"] == 1
    assert st["hours"][0]["n"] == 1 and st["unanswered"] == 0
    done = lambda **kw: run(client.get(f"/api/auto/shops/{mid}/visits", headers=h(owner), params={"status": "done", **kw})).json()["total"]  # noqa: E731
    assert done(days=7) == 2 and done() == 3


def test_general_service_without_car(client):
    """Sartaroshxona: mashina so'ralmaydi, mashina turi bo'yicha narx saqlanmaydi, joy — «1-joy»."""
    owner, c = login(client, "Sartarosh"), login(client, "Mijoz soch")
    cats = run(client.get("/api/market/categories", params={"section": "auto"}, headers=h(c))).json()
    assert {x["name"]: x["vehicle"] for x in cats}["Sartaroshxona"] is False
    assert {x["name"]: x["vehicle"] for x in cats}["Avtomoyka"] is True
    mid = _auto(client, owner, "Sartaroshxona")
    cut = _service(client, owner, mid, name="Soch olish", price=50000, prices={"suv": 90000}, car_classes=["truck"])
    info = run(client.get(f"/api/auto/{mid}/services", headers=h(c))).json()
    assert info["vehicle"] is False and info["services"][0]["prices"] == {}
    cab = run(client.get(f"/api/auto/shops/{mid}/services", headers=h(owner))).json()
    assert cab["vehicle"] is False and any(t["name"] == "Soch olish" for t in cab["templates"])
    assert [p["name"] for p in run(client.get(f"/api/auto/shops/{mid}/posts", headers=h(owner))).json()] == ["1-joy"]
    assert _slots(client, c, mid, [cut], _day(2), car_class="truck")["total"] == 50000
    r = _book(client, c, mid, [cut], _at(2, 11), car_class="suv")  # mashina ma'lumoti e'tiborga olinmaydi
    assert r.status_code == 201, r.text
    v = r.json()
    assert v["car_class"] is None and v["car_model"] is None and v["car_plate"] is None and float(v["total"]) == 50000
    page = run(client.get(f"/api/market/merchants/{mid}", headers=h(c))).json()
    assert page["vehicle"] is False
    w = run(client.post(f"/api/auto/shops/{mid}/walkin", headers=h(owner), json={"service_ids": [cut], "car_plate": "x"}))
    assert w.status_code == 201 and w.json()["car_class"] is None and w.json()["car_plate"] is None


def test_client_cannot_double_book_same_time(client):
    """2 joyli servisda vaqt boshqa mijozga ochiq qoladi, lekin bir mijoz o'zi bir vaqtga ikki bron qilolmaydi (boshqa servisda ham)."""
    owner, c, other = login(client, "Sartarosh 2"), login(client, "Mijoz ikki"), login(client, "Boshqa mijoz")
    mid = _auto(client, owner, "Sartaroshxona")
    cut = _service(client, owner, mid, name="Soch olish", price=50000, minutes=30)
    run(client.post(f"/api/auto/shops/{mid}/posts", headers=h(owner), json={"name": "2-joy"}))
    assert _book(client, c, mid, [cut], _at(2, 15, 30)).status_code == 201
    slot = lambda who, hh, mm: next(s for s in _slots(client, who, mid, [cut], _day(2))["slots"] if s["label"] == f"{hh:02d}:{mm:02d}")  # noqa: E731
    assert slot(c, 15, 30)["free"] == 0 and slot(c, 15, 30)["mine"] is True
    assert slot(c, 15, 15)["free"] == 0  # 15:15–15:45 ham ustma-ust
    assert slot(c, 16, 0)["free"] == 2 and slot(c, 15, 0)["free"] == 2
    assert slot(other, 15, 30)["free"] == 1 and slot(other, 15, 30)["mine"] is False
    r = _book(client, c, mid, [cut], _at(2, 15, 30))
    assert r.status_code == 409 and "boshqa bron" in r.json()["detail"]
    owner2 = login(client, "Boshqa sartarosh")
    mid2 = _auto(client, owner2, "Sartaroshxona")
    cut2 = _service(client, owner2, mid2, name="Soch olish", price=40000, minutes=30)
    assert _book(client, c, mid2, [cut2], _at(2, 15, 45)).status_code == 409
    assert _book(client, c, mid2, [cut2], _at(2, 16, 0)).status_code == 201
    assert _book(client, other, mid, [cut], _at(2, 15, 30)).status_code == 201
    assert slot(other, 15, 30)["free"] == 0


def test_client_picks_master(client):
    """Usta tanlash: ro'yxat (faqat mashinasiz, 2+ usta), shu ustaning bandligi, bron unga tushadi, servis o'tkazsa — xabar."""
    owner, c, c2 = login(client, "Sartarosh 3"), login(client, "Usta tanlovchi"), login(client, "Ikkinchi mijoz")
    mid = _auto(client, owner, "Sartaroshxona")
    cut = _service(client, owner, mid, name="Soch olish", price=50000, minutes=30)
    kids = _service(client, owner, mid, name="Bolalar soch olishi", price=30000, minutes=30)
    assert run(client.get(f"/api/auto/{mid}/services", headers=h(c))).json()["masters"] == []  # bitta usta — tanlash yo'q
    first = run(client.get(f"/api/auto/shops/{mid}/posts", headers=h(owner))).json()[0]
    r = run(client.put(f"/api/auto/shops/{mid}/posts/{first['id']}", headers=h(owner),
                       json={"name": "Bobur", "about": "8 yil tajriba", "service_ids": []}))
    assert r.status_code == 200 and r.json()["about"] == "8 yil tajriba"
    aziz = run(client.post(f"/api/auto/shops/{mid}/posts", headers=h(owner), json={"name": "Aziz", "service_ids": [cut]})).json()["id"]
    png = bytes([0x89]) + b"PNG" + bytes([13, 10, 26, 10]) + b"0" * 64
    r = run(client.post(f"/api/auto/shops/{mid}/posts/{aziz}/photo", headers=h(owner), files={"file": ("a.png", png, "image/png")}))
    assert r.status_code == 200, r.text
    info = run(client.get(f"/api/auto/{mid}/services", headers=h(c))).json()
    ms = {x["name"]: x for x in info["masters"]}
    assert set(ms) == {"Bobur", "Aziz"} and ms["Bobur"]["about"] == "8 yil tajriba" and ms["Aziz"]["photo_url"]
    assert ms["Aziz"]["service_ids"] == [cut]
    # Aziz bolalar soch olishini qilmaydi
    r = _book(client, c, mid, [kids], _at(2, 10), post_id=aziz)
    assert r.status_code == 409 and "usta" in r.json()["detail"]
    v = _book(client, c, mid, [cut], _at(2, 10), post_id=aziz)
    assert v.status_code == 201, v.text
    v = v.json()
    assert v["post_name"] == "Aziz" and v["post_chosen"] is True and v["post_photo"]
    slot = lambda who, post: next(s for s in _slots(client, who, mid, [cut], _day(2), **({"post_id": post} if post else {}))["slots"]  # noqa: E731
                                  if s["label"] == "10:00")
    assert slot(c2, aziz)["free"] == 0 and slot(c2, first["id"])["free"] == 1 and slot(c2, None)["free"] == 1
    assert _book(client, c2, mid, [cut], _at(2, 10), post_id=aziz).status_code == 409
    other = _book(client, c2, mid, [cut], _at(2, 10))  # "farqi yo'q" — bo'sh ustaga
    assert other.status_code == 201 and other.json()["post_name"] == "Bobur" and other.json()["post_chosen"] is False
    text = run(_sql("SELECT message FROM notifications WHERE user_id=$1 AND type='auto_merchant' ORDER BY id DESC LIMIT 1 OFFSET 1",
                    _me(client, owner)["id"]))
    assert "Usta: Aziz (mijoz o'zi tanlagan)" in text
    # Servis Azizning bronini (vaqt o'zgarmay) boshqa ustaga o'tkazsa — mijozga aytiladi
    run(client.post(f"/api/auto/shops/{mid}/visits/{other.json()['id']}/cancel", headers=h(owner), json={"note": "x"}))
    r = run(client.post(f"/api/auto/shops/{mid}/visits/{v['id']}/reschedule", headers=h(owner),
                        json={"starts_at": _at(2, 10), "post_id": first["id"]}))
    assert r.status_code == 200 and r.json()["post_name"] == "Bobur", r.text
    assert _notes(client, c, "Ustangiz o'zgardi") == 1
    # Avtoservisda bokslar mijozga tanlash uchun chiqmaydi
    wash_shop = _auto(client, login(client, "Moyka egasi"), "Avtomoyka")
    assert run(client.get(f"/api/auto/{wash_shop}/services", headers=h(c))).json()["masters"] == []
    assert run(client.delete(f"/api/auto/shops/{mid}/posts/{aziz}/photo", headers=h(owner))).status_code == 200
