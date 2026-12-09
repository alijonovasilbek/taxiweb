"""SMS bilan kirish: kod, yangi foydalanuvchi, mavjud (tasdiqlangan raqamli) foydalanuvchi, cheklovlar."""
import random

import pytest

from app import database
from app.config import settings
from tests.test_services_flow import client, h, login, loop, run  # noqa: F401

DEV = {"device_id": "test-device-sms-1", "device_name": "Pixel"}


@pytest.fixture
def sms_on(monkeypatch):
    from app.services import sms
    sent: list[tuple[str, str]] = []
    monkeypatch.setattr(settings, "sms_provider", "eskiz")
    monkeypatch.setattr(settings, "eskiz_email", "x@example.com")
    monkeypatch.setattr(settings, "eskiz_password", "x")

    async def fake_send(phone, text):
        sent.append((phone, text))
        return True
    monkeypatch.setattr(sms, "send", fake_send)
    return sent


def _phone():
    return f"+99890{random.randint(1000000, 9999999)}"


def _code(sent):
    return sent[-1][1].split("kodi: ")[1][:5]


def test_methods_off_by_default(client):
    assert run(client.get("/api/auth/app/methods")).json()["sms"] is False
    r = run(client.post("/api/auth/app/sms/start", json={"phone": _phone()}))
    assert r.status_code == 503


def test_sms_new_user_and_existing(client, sms_on):
    assert run(client.get("/api/auth/app/methods")).json()["sms"] is True
    phone = _phone()
    r = run(client.post("/api/auth/app/sms/start", json={"phone": phone[4:]}))  # 9 xonali ham qabul qilinadi
    assert r.status_code == 200 and r.json()["new_user"] is True and r.json()["phone"] == phone
    code = _code(sms_on)

    # Darhol qayta so'rash — 429
    assert run(client.post("/api/auth/app/sms/start", json={"phone": phone})).status_code == 429
    # Yangi foydalanuvchiga ism kerak
    r = run(client.post("/api/auth/app/sms/verify", json={"phone": phone, "code": code, **DEV}))
    assert r.status_code == 422 and r.json()["detail"] == "Ismingizni kiriting"
    # Noto'g'ri kod
    bad = "00000" if code != "00000" else "11111"
    assert run(client.post("/api/auth/app/sms/verify", json={"phone": phone, "code": bad, "first_name": "Vali", **DEV})).status_code == 401
    r = run(client.post("/api/auth/app/sms/verify", json={"phone": phone, "code": code, "first_name": "Vali", **DEV}))
    assert r.status_code == 200, r.text
    tok = r.json()["access_token"]
    me = run(client.get("/api/users/me", headers={"Authorization": f"Bearer {tok}"})).json()
    assert me["first_name"] == "Vali" and me["phone"] == phone and me["phone_verified"] is True
    # Kod bir martalik
    assert run(client.post("/api/auth/app/sms/verify", json={"phone": phone, "code": code, **DEV})).status_code == 401


def test_sms_logs_into_verified_account_only(client, sms_on):
    u = login(client, "Telegramli")
    uid = run(client.get("/api/users/me", headers=h(u))).json()["id"]
    phone = _phone()

    async def set_phone(verified):
        async with database.pool.acquire() as conn:
            await conn.execute("UPDATE users SET phone=$2, phone_verified=$3 WHERE id=$1", uid, phone, verified)

    # Tasdiqlanmagan raqam — boshqa birovning akkauntiga kirib bo'lmaydi (yangi akkaunt so'raladi)
    run(set_phone(False))
    assert run(client.post("/api/auth/app/sms/start", json={"phone": phone})).json()["new_user"] is True

    async def reset_cool():
        from app.redis_client import get_redis
        await get_redis().delete(f"sms:cool:{phone}")
    run(reset_cool())
    run(set_phone(True))
    r = run(client.post("/api/auth/app/sms/start", json={"phone": phone}))
    assert r.json()["new_user"] is False
    r = run(client.post("/api/auth/app/sms/verify", json={"phone": phone, "code": _code(sms_on), **DEV}))
    assert r.status_code == 200
    me = run(client.get("/api/users/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"})).json()
    assert me["id"] == uid
