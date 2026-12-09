"""Admin servisni o'chirsa: yangi buyurtma ochilmaydi, qidiruvdagilar bekor, haydovchilar oflayn, ilovada bo'lim yo'q.
Xarita tanlash sahifasi (panellar uchun) ochiq."""
from app import database
from tests.test_services_flow import ADMIN_TG, CHORTOQ, client, h, login, loop, run, upload_docs  # noqa: F401


def _order_body():
    return {
        "pickup": {"address": "Chortoq markazi", **CHORTOQ},
        "dropoff": {"address": "Bozor", "lat": CHORTOQ["lat"] + 0.01, "lng": CHORTOQ["lng"] + 0.01},
        "payment_method": "cash",
    }


def test_admin_turns_taxi_off_and_on(client):
    admin = login(client, "Admin", "admin", ADMIN_TG)
    drv = login(client, "Switch haydovchi")
    pas = login(client, "Switch yo'lovchi")

    v = run(client.post("/api/vehicles", headers=h(drv), json={
        "category": "sedan", "model": "Nexia", "color": "Qora", "plate_number": f"50S{id(drv) % 1000:03d}WA", "seats": 4,
    })).json()
    upload_docs(client, drv, v)
    assert run(client.put(f"/api/admin/vehicles/{v['id']}/approve", headers=h(admin))).status_code == 200
    driver_id = run(client.get("/api/orders/driver/active", headers=h(drv))).json()["driver"]["id"]

    async def set_online():
        async with database.pool.acquire() as conn:
            await conn.execute(
                "UPDATE drivers SET is_online=true, is_on_ride=false, current_location=ST_MakePoint($2,$1)::geography, "
                "last_location_update=NOW() WHERE id=$3", CHORTOQ["lat"], CHORTOQ["lng"], driver_id)
    run(set_online())

    # Qidiruvdagi buyurtma (o'chirishdan oldin ochilgan)
    r = run(client.post("/api/orders", headers=h(pas), json=_order_body()))
    assert r.status_code == 201, r.text
    oid = r.json()["id"]
    assert run(client.get(f"/api/orders/{oid}", headers=h(pas))).json()["status"] == "searching"
    assert "taxi" in run(client.get("/api/provider/home", headers=h(drv))).json()["sections"]

    try:
        off = run(client.put("/api/admin/service-types/taxi", headers=h(admin), json={"is_active": False}))
        assert off.status_code == 200 and off.json()["is_active"] is False
        assert off.json()["stopped"]["cancelled_orders"] >= 1

        # Qidiruvdagi buyurtma bekor, haydovchi oflayn
        o = run(client.get(f"/api/orders/{oid}", headers=h(pas))).json()
        assert o["status"] == "cancelled" and o["cancelled_by"] == "admin"

        async def online():
            async with database.pool.acquire() as conn:
                return await conn.fetchval("SELECT is_online FROM drivers WHERE id=$1", driver_id)
        assert run(online()) is False

        # Mijozlar katalogda o'chiq ko'radi, yangi buyurtma ochilmaydi
        cat = run(client.get("/api/catalog")).json()
        assert next(s for s in cat["services"] if s["code"] == "taxi")["is_active"] is False
        r = run(client.post("/api/orders", headers=h(pas), json=_order_body()))
        assert r.status_code == 503 and "to'xtatilgan" in r.json()["detail"]

        # Haydovchi: onlayn bo'la olmaydi, ilovada taksi bo'limi yo'q
        r = run(client.put("/api/drivers/me/status", headers=h(drv), json={"is_online": True}))
        assert r.status_code == 503, r.text
        home = run(client.get("/api/provider/home", headers=h(drv))).json()
        assert "taxi" not in home["sections"] and home["stopped_services"] == ["taxi"]
    finally:
        on = run(client.put("/api/admin/service-types/taxi", headers=h(admin), json={"is_active": True}))
        assert on.status_code == 200 and on.json()["is_active"] is True

    home = run(client.get("/api/provider/home", headers=h(drv))).json()
    assert "taxi" in home["sections"] and home["stopped_services"] == []
    r = run(client.post("/api/orders", headers=h(pas), json=_order_body()))
    assert r.status_code == 201, r.text
    run(client.put(f"/api/orders/{r.json()['id']}/cancel", headers=h(pas), json={"reason": "test"}))


def test_map_pick_page(client):
    r = run(client.get("/api/maps/pick?lat=41.07&lng=71.82"))
    assert r.status_code == 200 and "chortoq-pick" in r.text and "41.07" in r.text
    r = run(client.get("/api/maps/pick"))
    assert r.status_code == 200 and "var start=[41.0694,71.8237], has=false" in r.text
