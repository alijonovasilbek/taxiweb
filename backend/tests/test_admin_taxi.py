"""Admin panel: buyurtmani qidirish, tahrirlash, haydovchi biriktirish, yakunlash/bekor qilish; haydovchi va transport."""
import random

from app import database
from tests.test_services_flow import ADMIN_TG, CHORTOQ, client, h, login, loop, run, upload_docs  # noqa: F401

# Boshqa testlarning haydovchilaridan uzoqda — avtomatik dispetcher bizning buyurtmani ularga bermasin
SPOT = {"lat": CHORTOQ["lat"] + 1.4, "lng": CHORTOQ["lng"] - 1.1}


def _order(client, pas, addr="Admin test"):
    r = run(client.post("/api/orders", headers=h(pas), json={
        "pickup": {"address": addr, **SPOT},
        "dropoff": {"address": "Bozor", "lat": SPOT["lat"] + 0.01, "lng": SPOT["lng"] + 0.01},
        "payment_method": "cash"}))
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def _on_ride(driver_id):
    async with database.pool.acquire() as conn:
        return await conn.fetchval("SELECT is_on_ride FROM drivers WHERE id=$1", driver_id)


def test_admin_manages_taxi_orders_and_drivers(client):
    admin = login(client, "Admin", "admin", ADMIN_TG)
    drv = login(client, "Biriktiriluvchi")
    pas = login(client, "Mijoz")
    plate = f"40A{random.randint(100, 999)}{random.choice('ABCDEFGH')}B"
    v = run(client.post("/api/vehicles", headers=h(drv), json={
        "category": "sedan", "model": "Gentra", "color": "Kumush", "plate_number": plate, "seats": 4})).json()
    upload_docs(client, drv, v)
    assert run(client.put(f"/api/admin/vehicles/{v['id']}/approve", headers=h(admin))).status_code == 200
    driver_id = run(client.get("/api/orders/driver/active", headers=h(drv))).json()["driver"]["id"]

    oid = _order(client, pas)
    # Oddiy foydalanuvchi admin API'ga kira olmaydi
    assert run(client.get("/api/admin/orders", headers=h(pas))).status_code in (401, 403)

    # Qidiruv: #id va manzil bo'yicha; holatlar soni qaytadi
    r = run(client.get("/api/admin/orders", headers=h(admin), params={"q": f"#{oid}"})).json()
    assert [o["id"] for o in r["orders"]] == [oid] and r["orders"][0]["passenger_name"].startswith("Mijoz")
    assert r["counts"]["all"] == 1
    found = run(client.get("/api/admin/orders", headers=h(admin), params={"q": "admin TEST", "limit": 100})).json()
    assert oid in [o["id"] for o in found["orders"]]

    # Haydovchini qo'lda biriktirish
    cands = run(client.get(f"/api/admin/orders/{oid}/candidates", headers=h(admin))).json()
    assert driver_id in [c["id"] for c in cands]
    r = run(client.post(f"/api/admin/orders/{oid}/assign", headers=h(admin), json={"driver_id": driver_id}))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "accepted" and r.json()["driver_id"] == driver_id
    assert run(_on_ride(driver_id)) is True
    assert run(client.post(f"/api/admin/orders/{oid}/assign", headers=h(admin), json={"driver_id": driver_id})).status_code == 409
    # Haydovchi ilovasida faol safar sifatida ko'rinadi
    assert run(client.get("/api/orders/driver/active", headers=h(drv))).json()["order"]["id"] == oid

    # Tahrirlash: faqat yuborilgan maydonlar
    r = run(client.put(f"/api/admin/orders/{oid}", headers=h(admin), json={
        "pickup_address": "Yangi manzil", "estimated_price": 15000, "payment_method": "click"}))
    assert r.status_code == 200, r.text
    o = r.json()
    assert o["pickup_address"] == "Yangi manzil" and float(o["estimated_price"]) == 15000 and o["payment_method"] == "click"
    assert o["dropoff_address"] == "Bozor"
    assert run(client.put(f"/api/admin/orders/{oid}", headers=h(admin), json={"tariff_id": 999999})).status_code == 404
    assert run(client.put(f"/api/admin/orders/{oid}", headers=h(admin), json={"payment_method": "bitcoin"})).status_code == 422

    # Yakunlash: haydovchi bo'shaydi, qayta bekor qilib bo'lmaydi
    r = run(client.post(f"/api/admin/orders/{oid}/complete", headers=h(admin)))
    assert r.status_code == 200 and r.json()["status"] == "completed" and float(r.json()["final_price"]) == 15000
    assert run(_on_ride(driver_id)) is False
    assert run(client.post(f"/api/admin/orders/{oid}/cancel", headers=h(admin), json={})).status_code == 409
    detail = run(client.get(f"/api/admin/orders/{oid}", headers=h(admin))).json()
    assert "offers" in detail and detail["driver_name"].startswith("Biriktiriluvchi")

    # Bekor qilish (biriktirilgan haydovchi bo'shaydi), sabab — analitikada "admin"
    oid2 = _order(client, pas, "Ikkinchi")
    assert run(client.post(f"/api/admin/orders/{oid2}/assign", headers=h(admin), json={"driver_id": driver_id})).status_code == 200
    r = run(client.post(f"/api/admin/orders/{oid2}/cancel", headers=h(admin), json={"reason": "Mijoz qo'ng'iroq qildi"}))
    assert r.status_code == 200 and r.json()["status"] == "cancelled" and r.json()["cancelled_by"] == "admin"
    assert run(_on_ride(driver_id)) is False
    rep = run(client.get("/api/admin/reports/cancellations", headers=h(admin))).json()
    assert any(x["cancelled_by"] == "admin" and x["label"] == "Admin bekor qildi" for x in rep)

    # Haydovchi: qidiruv, tahrirlash
    r = run(client.get("/api/admin/drivers", headers=h(admin), params={"q": plate})).json()
    assert [d["id"] for d in r["drivers"]] == [driver_id] and r["drivers"][0]["completed_rides"] == 1
    r = run(client.put(f"/api/admin/drivers/{driver_id}", headers=h(admin), json={"car_color": "Qora", "phone": "+998901112233"}))
    assert r.status_code == 200 and r.json()["car_color"] == "Qora" and "password_hash" not in r.json()

    # Transport biriktirish: ma'lumotlar haydovchi kartasiga ko'chadi
    tv = run(client.get("/api/admin/taxi-vehicles", headers=h(admin), params={"q": plate})).json()
    assert [x["id"] for x in tv] == [v["id"]]
    r = run(client.put(f"/api/admin/drivers/{driver_id}/vehicle", headers=h(admin), json={"vehicle_id": v["id"]}))
    assert r.status_code == 200, r.text
    assert r.json()["vehicle_id"] == v["id"] and r.json()["car_number"] == plate and r.json()["car_model"] == "Gentra"
    assert run(client.get("/api/admin/taxi-vehicles", headers=h(admin), params={"q": plate})).json()[0]["driver_id"] == driver_id
    r = run(client.put(f"/api/admin/drivers/{driver_id}/vehicle", headers=h(admin), json={"vehicle_id": None}))
    assert r.status_code == 200 and r.json()["vehicle_id"] is None


def test_tariff_in_use_cannot_be_deleted(client):
    admin = login(client, "Admin", "admin", ADMIN_TG)
    tariffs = run(client.get("/api/admin/tariffs", headers=h(admin))).json()
    used = next(t for t in tariffs if t["code"] == "ekonom")
    r = run(client.delete(f"/api/admin/tariffs/{used['id']}", headers=h(admin)))
    assert r.status_code == 409 and "nofaol" in r.json()["detail"]

    r = run(client.post("/api/admin/tariffs", headers=h(admin), json={
        "name": f"Sinov {random.randint(1000, 9999)}", "base_fare": 1, "per_km_price": 1, "per_min_price": 1, "min_fare": 1,
        "night_multiplier": 1, "seats": 4, "level": 1, "sort_order": 99, "is_active": False}))
    assert r.status_code == 201, r.text
    assert run(client.delete(f"/api/admin/tariffs/{r.json()['id']}", headers=h(admin))).status_code == 200
