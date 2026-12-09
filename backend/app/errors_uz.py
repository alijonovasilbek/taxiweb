"""Pydantic tekshiruv xatolari (422) o'zbekcha: javob shakli o'sha-o'sha (detail — ro'yxat, har birida msg),
shuning uchun eski ilovalar ham `detail[0].msg` ni o'qib, endi o'zbekcha matn ko'rsatadi."""
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

FIELDS = {
    "phone": "Telefon", "owner_phone": "Egasining telefoni", "name": "Nomi", "first_name": "Ism", "last_name": "Familiya",
    "address": "Manzil", "lat": "Joylashuv", "lng": "Joylashuv", "pickup": "Qayerdan", "dropoff": "Qayerga",
    "from_point": "Qayerdan", "to_point": "Qayerga", "price": "Narx", "amount": "Summa", "description": "Tavsif",
    "title": "Sarlavha", "comment": "Izoh", "reason": "Sabab", "code": "Kod", "login": "Login", "password": "Parol",
    "username": "Login", "seats": "O'rinlar soni", "departure_at": "Jo'nash vaqti", "check_in": "Kelish sanasi",
    "check_out": "Ketish sanasi", "guests": "Mehmonlar soni", "quantity": "Soni", "rating": "Baho", "score": "Baho",
    "plate_number": "Davlat raqami", "model": "Model", "color": "Rang", "category": "Kategoriya",
    "category_id": "Kategoriya", "stock": "Zaxira", "text": "Matn", "number": "Raqam", "floor": "Qavat",
    "license_no": "Litsenziya raqami", "work_from": "Ish boshlanishi", "work_to": "Ish tugashi",
}


def _field(loc) -> str:
    for part in reversed(list(loc or [])):
        if isinstance(part, str) and part not in ("body", "query", "path"):
            return FIELDS.get(part, "")
    return ""


def uz_message(err: dict) -> str:
    t = err.get("type", "")
    ctx = err.get("ctx") or {}
    f = _field(err.get("loc"))
    p = f"{f}: " if f else ""
    if t == "missing":
        return f"{f} to'ldirilmagan" if f else "Majburiy maydon to'ldirilmagan"
    if t == "value_error":
        msg = str(ctx.get("error") or err.get("msg") or "")
        return msg.removeprefix("Value error, ") or "Qiymat noto'g'ri"
    if t in ("string_too_short", "too_short"):
        n = ctx.get("min_length")
        return f"{p}juda qisqa" + (f" (kamida {n} ta belgi)" if n and t == "string_too_short" else "")
    if t in ("string_too_long", "too_long"):
        n = ctx.get("max_length")
        return f"{p}juda uzun" + (f" (ko'pi bilan {n} ta belgi)" if n and t == "string_too_long" else "")
    if t in ("greater_than_equal", "greater_than"):
        return f"{p}{ctx.get('ge', ctx.get('gt'))} dan kichik bo'lmasin"
    if t in ("less_than_equal", "less_than"):
        return f"{p}{ctx.get('le', ctx.get('lt'))} dan katta bo'lmasin"
    if t in ("int_parsing", "int_type", "float_parsing", "float_type", "decimal_parsing", "int_from_float"):
        return f"{p}son kiriting"
    if t in ("string_type",):
        return f"{p}matn kiriting"
    if t in ("bool_parsing", "bool_type"):
        return f"{p}ha yoki yo'q bo'lishi kerak"
    if t in ("date_parsing", "date_type", "date_from_datetime_parsing"):
        return f"{p}sana noto'g'ri"
    if t in ("datetime_parsing", "datetime_type", "datetime_from_date_parsing"):
        return f"{p}sana yoki vaqt noto'g'ri"
    if t in ("time_parsing", "time_type"):
        return f"{p}vaqt noto'g'ri (SS:DD)"
    if t in ("literal_error", "enum"):
        return f"{p}ruxsat etilmagan qiymat"
    if t == "string_pattern_mismatch":
        return f"{p}ko'rinishi noto'g'ri"
    if t in ("json_invalid", "model_attributes_type", "dict_type", "model_type"):
        return "So'rov ma'lumotlari noto'g'ri"
    if t in ("list_type",):
        return f"{p}ro'yxat bo'lishi kerak"
    return f"{p}qiymat noto'g'ri" if p else "Ma'lumot noto'g'ri"


async def validation_handler(request: Request, exc: RequestValidationError):
    out = []
    for e in exc.errors():
        out.append({"type": e.get("type"), "loc": list(e.get("loc") or []), "msg": uz_message(e)})
    return JSONResponse({"detail": out}, status_code=422)
