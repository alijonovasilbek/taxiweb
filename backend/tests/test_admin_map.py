"""Admin xaritasi: onlayn haydovchi va yuk mashinasi xaritada, haydovchining kunlik yo'li, ruxsatlar."""
import random

from app import database
from app.services.driver_location import record_location
from tests.test_services_flow import ADMIN_TG, CHORTOQ, client, h, login, loop, run, upload_docs  # noqa: F401

SPOT = {"lat": CHORTOQ["lat"] - 1.2, "lng": CHORTOQ["lng"] + 1.3}


async def _go_online(driver_id: int):
    async with database.pool.acquire() as conn:
        await conn.execute("UPDATE drivers SET is_online=TRUE WHERE id=$1", driver_id)
        await record_location(conn, driver_id, [{"lat": SPOT["lat"], "lng": SPOT["lng"]}])
        await record_location(conn, driver_id, [{"lat": SPOT["lat"] + 0.001, "lng": SPOT["lng"]}])


async def _go_offline(driver_id: int):
    async with database.pool.acquire() as conn:
        await conn.execute("UPDATE drivers SET is_online=FALSE WHERE id=$1", driver_id)


def test_admin_live_map_and_track(client):
    admin = login(client, "Admin", "admin", ADMIN_TG)
    drv = login(client, "Xaritachi")
    cargo = login(client, "Yukchi")
    plate = f"41X{random.randint(100, 999)}{random.choice('ABCDEFGH')}C"
    v = run(client.post("/api/vehicles", headers=h(drv), json={
        "category": "sedan", "model": "Cobalt", "color": "Oq", "plate_number": plate, "seats": 4})).json()
    upload_docs(client, drv, v)
    assert run(client.put(f"/api/admin/vehicles/{v['id']}/approve", headers=h(admin))).status_code == 200
    driver_id = run(client.get("/api/orders/driver/active", headers=h(drv))).json()["driver"]["id"]
    run(_go_online(driver_id))

    # Yuk mashinasi (Damas) — egasi joylashuvini belgilagan
    cplate = f"41Y{random.randint(100, 999)}{random.choice('ABCDEFGH')}D"
    cv = run(client.post("/api/vehicles", headers=h(cargo), json={
        "category": "damas", "model": "Damas", "plate_number": cplate, "capacity_kg": 600})).json()
    upload_docs(client, cargo, cv)
    assert run(client.put(f"/api/admin/vehicles/{cv['id']}/approve", headers=h(admin))).status_code == 200
    r = run(client.put(f"/api/vehicles/{cv['id']}/availability", headers=h(cargo),
                       json={"is_available": True, "lat": SPOT["lat"], "lng": SPOT["lng"] + 0.01, "address": "Bozor"}))
    assert r.status_code == 200, r.text

    # Oddiy foydalanuvchi ko'ra olmaydi
    assert run(client.get("/api/admin/live-map", headers=h(drv))).status_code in (401, 403)

    m = run(client.get("/api/admin/live-map", headers=h(admin))).json()
    mine = {i["key"]: i for i in m["items"]}
    d = mine[f"d{driver_id}"]
    assert d["kind"] == "taxi" and d["status"] == "free" and d["plate"] == plate
    assert abs(d["lat"] - (SPOT["lat"] + 0.001)) < 1e-6
    c = mine[f"v{cv['id']}"]
    assert c["kind"] == "cargo" and c["status"] == "free"

    # Filtr: faqat yuk
    only = run(client.get("/api/admin/live-map", headers=h(admin), params={"kind": "cargo"})).json()["items"]
    assert all(i["kind"] == "cargo" for i in only) and f"v{cv['id']}" in {i["key"] for i in only}

    # Oflayn haydovchi xaritada "offline" bo'lib qoladi
    run(_go_offline(driver_id))
    m = run(client.get("/api/admin/live-map", headers=h(admin), params={"kind": "taxi"})).json()
    assert {i["key"]: i for i in m["items"]}[f"d{driver_id}"]["status"] == "offline"

    # Kunlik yo'l: safarsiz onlayn paytdagi nuqtalar ham yoziladi
    t = run(client.get(f"/api/admin/drivers/{driver_id}/track", headers=h(admin))).json()
    assert len(t["points"]) == 2 and t["points"][0][0] < t["points"][1][0]
    assert run(client.get("/api/admin/drivers/99999999/track", headers=h(admin))).status_code == 404
    cfg = run(client.get("/api/admin/map-config", headers=h(admin))).json()
    assert "yandex_key" in cfg
