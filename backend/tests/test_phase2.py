"""2-bosqich: yo'lovchining haydovchiga izohi va admin ro'yxatlarida qidiruv (q)."""
from app import database
from tests.test_services_flow import ADMIN_TG, CHORTOQ, client, h, login, loop, run, upload_docs  # noqa: F401


def test_order_comment_saved_and_in_offer(client):
    pas = login(client, "Izoh yo'lovchi")
    body = {
        "pickup": {"address": "Chortoq markazi", **CHORTOQ},
        "dropoff": {"address": "Bozor", "lat": CHORTOQ["lat"] + 0.01, "lng": CHORTOQ["lng"] + 0.01},
        "payment_method": "cash",
        "comment": "  3-podyezd oldida  ",
    }
    r = run(client.post("/api/orders", headers=h(pas), json=body))
    assert r.status_code == 201, r.text
    oid = r.json()["id"]
    assert r.json()["comment"] == "3-podyezd oldida"
    assert run(client.get(f"/api/orders/{oid}", headers=h(pas))).json()["comment"] == "3-podyezd oldida"

    from app.services.order_service import _order_payload
    assert _order_payload(r.json(), None)["comment"] == "3-podyezd oldida"
    run(client.put(f"/api/orders/{oid}/cancel", headers=h(pas), json={"reason": "sinov"}))

    # Juda uzun izoh — o'zbekcha 422
    body["comment"] = "x" * 201
    r = run(client.post("/api/orders", headers=h(pas), json=body))
    assert r.status_code == 422


def test_admin_search_vehicles_trips_requests_audit(client):
    admin = login(client, "Admin", "admin", ADMIN_TG)
    drv = login(client, "Qidiruv haydovchi")
    v = run(client.post("/api/vehicles", headers=h(drv), json={
        "category": "sedan", "model": "Qidiruvmobil", "color": "Oq", "plate_number": "50Q777QQ", "seats": 4,
    })).json()
    upload_docs(client, drv, v)

    r = run(client.get("/api/admin/vehicles", headers=h(admin), params={"q": "qidiruvmob"}))
    assert r.status_code == 200, r.text
    assert any(x["id"] == v["id"] for x in r.json()["vehicles"])
    assert r.json()["total"] >= 1
    # Raqam bo'shliq bilan yozilsa ham topiladi
    r = run(client.get("/api/admin/vehicles", headers=h(admin), params={"q": "50 Q 777"}))
    assert any(x["id"] == v["id"] for x in r.json()["vehicles"])
    r = run(client.get("/api/admin/vehicles", headers=h(admin), params={"q": "hechnarsayoq-zzz"}))
    assert r.json()["vehicles"] == [] and r.json()["total"] == 0

    for path, key in (("/api/admin/carpool/trips", "trips"), ("/api/admin/requests", "requests")):
        r = run(client.get(path, headers=h(admin), params={"q": "hechnarsayoq-zzz"}))
        assert r.status_code == 200, (path, r.text)
        assert r.json()[key] == [] and r.json()["total"] == 0
        assert run(client.get(path, headers=h(admin), params={"q": "#1"})).status_code == 200

    r = run(client.get("/api/admin/audit", headers=h(admin), params={"q": "vehicles"}))
    assert r.status_code == 200, r.text
