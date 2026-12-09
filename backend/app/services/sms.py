"""SMS yuborish (Eskiz.uz) va bir martalik kirish kodlari (Redis'da, xeshlangan)."""
import json
import secrets

import httpx

from app.config import settings
from app.log import log

ESKIZ = "https://notify.eskiz.uz/api"
CODE_TTL = 300          # kod 5 daqiqa amal qiladi
RESEND_AFTER = 60       # bir raqamga qayta yuborish — 1 daqiqadan keyin
PER_HOUR = 5            # bir raqamga soatiga ko'pi bilan
MAX_TRIES = 5           # noto'g'ri kiritish — keyin kod bekor

_token: str | None = None


def enabled() -> bool:
    return settings.sms_provider == "eskiz" and bool(settings.eskiz_email and settings.eskiz_password)


async def _login(client: httpx.AsyncClient) -> str:
    global _token
    r = await client.post(f"{ESKIZ}/auth/login", data={"email": settings.eskiz_email, "password": settings.eskiz_password})
    r.raise_for_status()
    _token = r.json()["data"]["token"]
    return _token


async def send(phone: str, text: str) -> bool:
    """phone: +998901234567. Muvaffaqiyatsiz bo'lsa False (sababi logda, matn/kod logga yozilmaydi)."""
    if not enabled():
        return False
    async with httpx.AsyncClient(timeout=15) as client:
        token = _token or await _login(client)
        for attempt in range(2):
            r = await client.post(f"{ESKIZ}/message/sms/send", headers={"Authorization": f"Bearer {token}"},
                                  data={"mobile_phone": phone.lstrip("+"), "message": text, "from": settings.eskiz_from})
            if r.status_code == 401 and attempt == 0:
                token = await _login(client)  # token muddati o'tgan
                continue
            if r.is_success:
                return True
            log.warning("[sms] eskiz %s: %s", r.status_code, r.text[:200])
            return False
    return False


def _sha(v: str) -> str:
    import hashlib
    return hashlib.sha256(f"{settings.jwt_secret}:{v}".encode()).hexdigest()


async def issue_code(r, phone: str) -> str | None:
    """Yangi kod (5 xona). None — juda tez-tez so'ralgan."""
    if await r.exists(f"sms:cool:{phone}"):
        return None
    n = await r.incr(f"sms:hour:{phone}")
    if n == 1:
        await r.expire(f"sms:hour:{phone}", 3600)
    if n > PER_HOUR:
        return None
    code = f"{secrets.randbelow(100000):05d}"
    await r.set(f"sms:code:{phone}", json.dumps({"h": _sha(f"{phone}:{code}"), "t": 0}), ex=CODE_TTL)
    await r.set(f"sms:cool:{phone}", 1, ex=RESEND_AFTER)
    return code


async def check_code(r, phone: str, code: str) -> bool:
    key = f"sms:code:{phone}"
    raw = await r.get(key)
    if not raw:
        return False
    d = json.loads(raw)
    if secrets.compare_digest(d["h"], _sha(f"{phone}:{code}")):
        await r.delete(key)  # bir martalik
        return True
    d["t"] += 1
    if d["t"] >= MAX_TRIES:
        await r.delete(key)
    else:
        ttl = await r.ttl(key)
        await r.set(key, json.dumps(d), ex=max(ttl, 1))
    return False
