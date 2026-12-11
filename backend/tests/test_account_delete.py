"""Akkauntni o'chirish (Google Play) va o'zbekcha tekshiruv xatolari."""
from app import database
from tests.test_services_flow import CHORTOQ, client, h, login, loop, run  # noqa: F401


def test_delete_account_anonymizes_and_blocks(client):
    u = login(client, "O'chadigan")
    uid = run(client.get("/api/users/me", headers=h(u))).json()["id"]
    r = run(client.put("/api/users/me/places/home", headers=h(u), json={"address": "Uy", **CHORTOQ}))
    assert r.status_code in (200, 201), r.text

    # Faol taksi buyurtmasi bo'lsa — o'chirib bo'lmaydi
    o = run(client.post("/api/orders", headers=h(u), json={
        "pickup": {"address": "A", **CHORTOQ},
        "dropoff": {"address": "B", "lat": CHORTOQ["lat"] + 0.01, "lng": CHORTOQ["lng"] + 0.01}}))
    assert o.status_code == 201, o.text

    async def order_status(st):
        async with database.pool.acquire() as conn:
            await conn.execute("UPDATE orders SET status=$2 WHERE id=$1", o.json()["id"], st)
    run(order_status("accepted"))  # 'searching' fonda o'zi 'no_drivers' bo'lib qolishi mumkin
    chk = run(client.get("/api/users/me/delete-check", headers=h(u))).json()
    assert chk["blockers"] == ["Faol taksi buyurtmasi"]
    r = run(client.delete("/api/users/me", headers=h(u)))
    assert r.status_code == 409 and "Faol taksi buyurtmasi" in r.json()["detail"]
    run(order_status("cancelled"))

    assert run(client.get("/api/users/me/delete-check", headers=h(u))).json()["blockers"] == []
    assert run(client.delete("/api/users/me", headers=h(u))).status_code == 200

    async def row():
        async with database.pool.acquire() as conn:
            return dict(await conn.fetchrow("SELECT * FROM users WHERE id=$1", uid))
    r = run(row())
    assert r["first_name"] == "O'chirilgan foydalanuvchi" and r["phone"] is None and r["telegram_id"] < 0
    assert r["saved_places"] in ({}, "{}") and r["deleted_at"] is not None and r["is_blocked"]

    # Eski token endi ishlamaydi (ilova kirish ekraniga qaytadi)
    r = run(client.get("/api/users/me", headers=h(u)))
    assert r.status_code == 401


def test_validation_errors_are_uzbek(client):
    u = login(client, "Xato")
    r = run(client.post("/api/orders", headers=h(u), json={"pickup": {"address": "A", **CHORTOQ}}))
    assert r.status_code == 422
    d = r.json()["detail"]
    assert isinstance(d, list) and d[0]["msg"] == "Qayerga to'ldirilmagan"


def test_account_delete_page(client):
    r = run(client.get("/api/account-delete"))
    assert r.status_code == 200 and "Akkauntni o'chirish" in r.text and "@chortoqgotaxibot" in r.text
