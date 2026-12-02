"""Po'putida o'rindiq tanlash: sxema, old o'rindiq narxi, yopilgan o'rindiq, bir o'rindiqqa ikki bron bo'lmasligi."""
import asyncio
import random
from datetime import datetime, timedelta

from tests.test_services_flow import (  # noqa: F401
    ADMIN_TG, CHORTOQ, NAMANGAN, _vehicle, client, h, login, loop, run,
)


def _trip(client, driver, car, **kw):
    dep = (datetime.now() + timedelta(days=1)).replace(hour=8, minute=0, second=0, microsecond=0)
    body = {"vehicle_id": car["id"], "from": {"address": "Chortoq", **CHORTOQ}, "to": {"address": "Namangan", **NAMANGAN},
            "departure_at": dep.isoformat(), "seats_total": 1, "price_per_seat": 20000, **kw}
    return run(client.post("/api/carpool/trips", headers=h(driver), json=body))


def _cells(seat_map):
    return {c["code"]: c for row in seat_map["rows"] for c in row if c and c["kind"] == "seat"}


def test_seat_selection_flow(client):
    admin = login(client, "Admin", "admin", ADMIN_TG)
    driver = login(client, "Sxemachi")
    p1, p2, p3 = login(client, "Ali"), login(client, "Vali"), login(client, "Soli")
    plate = f"50S{random.randint(100, 999)}{random.choice('ABCDEFGH')}A"
    car = _vehicle(client, driver, admin, category="sedan", model="Cobalt", plate_number=plate, seats=4)

    layouts = run(client.get("/api/carpool/seat-layouts", headers=h(driver))).json()
    assert {l["code"] for l in layouts["layouts"]} >= {"car4", "van6"} and layouts["default"]["sedan"] == "car4"

    # Noto'g'ri sxema / yopilgan o'rindiq / sxemasiz old narx
    assert _trip(client, driver, car, seat_layout="xxx").status_code == 400
    assert _trip(client, driver, car, seat_layout="car4", blocked_seats=["9"]).status_code == 400
    assert _trip(client, driver, car, front_seat_price=30000).status_code == 400

    # 4 o'rinli, old o'rindiq 30 000, 4-o'rindiq yopiq (yuk uchun) → 3 ta ochiq o'rin
    r = _trip(client, driver, car, seat_layout="car4", front_seat_price=30000, blocked_seats=["4"])
    assert r.status_code == 201, r.text
    trip = r.json()
    assert trip["seats_total"] == 3 and trip["seats_available"] == 3

    m = run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(p1))).json()["seat_map"]
    cells = _cells(m)
    assert cells["1"]["front"] and cells["1"]["price"] == 30000 and cells["2"]["price"] == 20000
    assert cells["4"]["status"] == "blocked" and m["free"] == 3

    # Tanlovsiz, yopilgan yoki mavjud bo'lmagan o'rindiq — rad
    book = lambda who, codes: run(client.post(f"/api/carpool/trips/{trip['id']}/book", headers=h(who), json={"seat_codes": codes}))
    assert book(p1, []).status_code == 400
    assert book(p1, ["4"]).status_code == 400
    assert book(p1, ["7"]).status_code == 400

    # Ali old o'rindiq + 2-o'rindiq: jami 50 000
    r = book(p1, ["2", "1"])
    assert r.status_code == 201, r.text
    assert r.json()["seat_codes"] == ["1", "2"] and float(r.json()["amount"]) == 50000 and r.json()["seats"] == 2

    # Vali shu o'rindiqni ololmaydi; mijozga Alining ismi ko'rinmaydi, o'zinikini "mine" ko'radi
    assert book(p2, ["1"]).status_code == 409
    cells = _cells(run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(p2))).json()["seat_map"])
    assert cells["1"]["status"] == "taken" and "passenger" not in cells["1"]
    cells = _cells(run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(p1))).json()["seat_map"])
    assert cells["1"]["status"] == "mine"
    # Haydovchi kim qayerda o'tirishini ko'radi
    owner = run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(driver))).json()
    oc = _cells(owner["seat_map"])
    assert oc["2"]["passenger"].startswith("Ali") and owner["bookings"][0]["seat_codes"] == ["1", "2"]

    # Bir vaqtda ikki kishi 3-o'rindiqni bossa — faqat bittasi oladi
    async def race():
        return await asyncio.gather(
            client.post(f"/api/carpool/trips/{trip['id']}/book", headers=h(p2), json={"seat_codes": ["3"]}),
            client.post(f"/api/carpool/trips/{trip['id']}/book", headers=h(p3), json={"seat_codes": ["3"]}),
        )
    codes = sorted(r.status_code for r in run(race()))
    assert codes == [201, 409], codes

    # Ali bekor qilsa 1 va 2 bo'shaydi; tasdiqlash o'rinlar sonini kamaytiradi
    ali = run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(p1))).json()["my_booking"]
    assert run(client.post(f"/api/carpool/bookings/{ali['id']}/cancel", headers=h(p1))).status_code == 200
    cells = _cells(run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(p2))).json()["seat_map"])
    assert cells["1"]["status"] == "free" and cells["2"]["status"] == "free"
    r = book(p1, ["1"])
    assert r.status_code == 201 and float(r.json()["amount"]) == 30000
    assert run(client.post(f"/api/carpool/bookings/{r.json()['id']}/confirm", headers=h(driver), json={})).status_code == 200
    assert run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(p1))).json()["seats_available"] == 2

    # Admin qatnov tafsilotida kim qayerda o'tirishini ko'radi
    adm = run(client.get(f"/api/admin/carpool/trips/{trip['id']}", headers=h(admin))).json()
    assert _cells(adm["seat_map"])["1"]["passenger"].startswith("Ali") and len(adm["bookings"]) >= 3

    # Qatnov bekor qilinsa barcha o'rindiqlar bo'shaydi
    assert run(client.put(f"/api/carpool/trips/{trip['id']}/status", headers=h(driver), json={"status": "cancelled"})).status_code == 200
    m = run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(driver))).json()["seat_map"]
    assert m["free"] == 3


def test_trip_without_layout_gets_default_and_old_app_books_by_count(client):
    """Sxemasiz so'rov (eski ilova): transport turiga mos sxema beriladi, o'rinlar soni bilan bron — o'rindiq avtomatik."""
    admin = login(client, "Admin", "admin", ADMIN_TG)
    driver = login(client, "Sxemasiz")
    p = login(client, "Oddiy")
    plate = f"50Q{random.randint(100, 999)}{random.choice('ABCDEFGH')}B"
    car = _vehicle(client, driver, admin, category="sedan", model="Nexia", plate_number=plate, seats=4)
    trip = _trip(client, driver, car, seats_total=3).json()
    assert trip["seat_layout"] == "car4" and trip["blocked_seats"] == ["4"] and trip["seats_total"] == 3
    r = run(client.post(f"/api/carpool/trips/{trip['id']}/book", headers=h(p), json={"seats": 2}))
    assert r.status_code == 201 and float(r.json()["amount"]) == 40000
    assert r.json()["seat_codes"] == ["2", "3"]  # orqadagilar birinchi
    m = run(client.get(f"/api/carpool/trips/{trip['id']}", headers=h(p))).json()["seat_map"]
    assert _cells(m)["2"]["status"] == "mine" and m["free"] == 1
