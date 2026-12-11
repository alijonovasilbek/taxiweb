"""Taksi: yagona akkaunt (Mini App ijrochi rejimi) orqali buyurtmani qabul qilish — boshidan oxirigacha."""
from app import database
from tests.test_services_flow import ADMIN_TG, CHORTOQ, client, h, login, loop, run, upload_docs  # noqa: F401


def test_taxi_flow_with_unified_account(client):
    admin = login(client, "Admin", "admin", ADMIN_TG)
    drv = login(client, "Taksichi")
    pas = login(client, "Yo'lovchi")

    # Hali haydovchi emas
    assert run(client.get("/api/orders/driver/active", headers=h(drv))).json()["driver"] is None

    v = run(client.post("/api/vehicles", headers=h(drv), json={
        "category": "sedan", "model": "Cobalt", "color": "Oq", "plate_number": f"50T{CHORTOQ['lat']:.0f}{id(drv) % 1000:03d}AA", "seats": 4,
    })).json()
    upload_docs(client, drv, v)
    assert run(client.put(f"/api/admin/vehicles/{v['id']}/approve", headers=h(admin))).status_code == 200

    # Tasdiqlangach `drivers` yozuvi avtomatik (taksi dispetcherligi uchun)
    st = run(client.get("/api/orders/driver/active", headers=h(drv))).json()
    assert st["driver"] and st["driver"]["status"] == "approved" and st["driver"]["car_model"] == "Cobalt"
    driver_id = st["driver"]["id"]

    # Onlayn + joylashuv (Mini App buni socket orqali qiladi)
    async def go_online():
        async with database.pool.acquire() as conn:
            await conn.execute(
                "UPDATE drivers SET is_online=true, is_on_ride=false, current_location=ST_MakePoint($2,$1)::geography, "
                "last_location_update=NOW() WHERE id=$3", CHORTOQ["lat"], CHORTOQ["lng"], driver_id)
    run(go_online())

    r = run(client.post("/api/orders", headers=h(pas), json={
        "pickup": {"address": "Chortoq markazi", **CHORTOQ},
        "dropoff": {"address": "Bozor", "lat": CHORTOQ["lat"] + 0.01, "lng": CHORTOQ["lng"] + 0.01},
        "payment_method": "click",
    }))
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["payment_method"] == "click"  # avval har doim "cash" bo'lib qolardi

    # Dispetcher eng yaqin haydovchiga taklif qiladi (B7); boshqa test haydovchilari yaqin bo'lsa ham shu haydovchiga
    from tests.test_authz import offer
    run(offer(order["id"], driver_id))

    # Haydovchi Mini App tokeni bilan qabul qiladi va bosqichma-bosqich yakunlaydi
    assert run(client.put(f"/api/orders/{order['id']}/accept", headers=h(drv))).status_code == 200
    active = run(client.get("/api/orders/driver/active", headers=h(drv))).json()["order"]
    assert active["id"] == order["id"] and active["passenger_name"] == "Yo'lovchi"
    for step in ("arrived", "start", "complete"):
        assert run(client.put(f"/api/orders/{order['id']}/{step}", headers=h(drv))).status_code == 200
    done = run(client.get(f"/api/orders/{order['id']}", headers=h(pas))).json()
    assert done["status"] == "completed" and done["driver_id"] == driver_id
    assert run(client.get("/api/orders/driver/active", headers=h(drv))).json()["order"] is None

    # Transport o'chirilsa — dispetcherlikdan chiqadi
    run(client.delete(f"/api/vehicles/{v['id']}", headers=h(drv)))
    assert run(client.get("/api/orders/driver/active", headers=h(drv))).json()["driver"]["status"] == "pending"


def test_cancelled_order_is_not_revived_and_complete_counts_once(client):
    """Yo'lovchi bekor qilgan buyurtmani haydovchi tugmasi "tiriltirmaydi"; yakunlash ikki marta hisoblanmaydi."""
    import asyncio
    admin = login(client, "Admin", "admin", ADMIN_TG)
    drv, pas = login(client, "Taksichi 2"), login(client, "Yo'lovchi 2")
    v = run(client.post("/api/vehicles", headers=h(drv), json={
        "category": "sedan", "model": "Nexia", "color": "Qora", "plate_number": f"50T{id(drv) % 100000:05d}B", "seats": 4})).json()
    upload_docs(client, drv, v)
    assert run(client.put(f"/api/admin/vehicles/{v['id']}/approve", headers=h(admin))).status_code == 200
    driver_id = run(client.get("/api/orders/driver/active", headers=h(drv))).json()["driver"]["id"]

    async def sql(q, *a):
        async with database.pool.acquire() as conn:
            return await conn.fetchrow(q, *a)

    async def offered(order_id):
        """Taqsimlash buyurtmani shu haydovchiga o'zi taklif qilguncha kutamiz (qo'lda qo'shilgan taklif u bilan poyga qilardi)."""
        for _ in range(50):
            if await sql("SELECT 1 FROM order_offers WHERE order_id=$1 AND driver_id=$2 AND status='offered'", order_id, driver_id):
                return
            await asyncio.sleep(0.1)
        raise AssertionError("taklif kelmadi")

    def new_order():
        run(sql("UPDATE drivers SET is_online=false WHERE id<>$1", driver_id))
        run(sql("UPDATE drivers SET is_online=true, is_on_ride=false, current_location=ST_MakePoint($2,$1)::geography, "
                "last_location_update=NOW() WHERE id=$3", CHORTOQ["lat"], CHORTOQ["lng"], driver_id))
        r = run(client.post("/api/orders", headers=h(pas), json={
            "pickup": {"address": "Markaz", **CHORTOQ},
            "dropoff": {"address": "Bozor", "lat": CHORTOQ["lat"] + 0.01, "lng": CHORTOQ["lng"] + 0.01}}))
        assert r.status_code == 201, r.text
        run(offered(r.json()["id"]))
        ok = run(client.put(f"/api/orders/{r.json()['id']}/accept", headers=h(drv)))
        assert ok.status_code == 200, ok.text
        return r.json()["id"]

    def step(oid, name):
        return run(client.put(f"/api/orders/{oid}/{name}", headers=h(drv)))

    oid = new_order()
    assert run(client.put(f"/api/orders/{oid}/cancel", headers=h(pas), json={"reason_code": "changed_mind"})).status_code == 200
    for name in ("arrived", "start", "complete"):
        r = step(oid, name)
        assert r.status_code == 409 and "bekor" in r.json()["detail"]
    assert run(sql("SELECT status::text FROM orders WHERE id=$1", oid))[0] == "cancelled"

    oid = new_order()
    assert step(oid, "complete").status_code == 409  # safar hali boshlanmagan
    for name in ("arrived", "arrived", "start", "start"):
        assert step(oid, name).status_code == 200
    assert step(oid, "arrived").status_code == 409  # yo'lda turib "yetib keldim"ga qaytmaydi
    before = run(sql("SELECT total_rides, total_earnings FROM drivers WHERE id=$1", driver_id))
    assert step(oid, "complete").status_code == 200 and step(oid, "complete").status_code == 200
    after = run(sql("SELECT total_rides, total_earnings FROM drivers WHERE id=$1", driver_id))
    price = run(sql("SELECT final_price FROM orders WHERE id=$1", oid))[0]
    assert after[0] == before[0] + 1 and after[1] == before[1] + price
    run(client.delete(f"/api/vehicles/{v['id']}", headers=h(drv)))


def test_pay_methods_only_configured(client, monkeypatch):
    from app.config import settings
    for k in ("payme_merchant_id", "payme_secret_key", "payme_test_secret_key", "click_merchant_id", "click_service_id", "click_secret_key"):
        monkeypatch.setattr(settings, k, "")
    url = "/api/app/version?app=client"
    assert run(client.get(url)).json()["pay_methods"] == ["cash"]
    for k in ("click_merchant_id", "click_service_id", "click_secret_key"):
        monkeypatch.setattr(settings, k, "1")
    assert run(client.get(url)).json()["pay_methods"] == ["cash", "click"]
