"""Po'puti o'rindiq sxemalari: haydovchi mashinasiga mos sxemani tanlaydi, mijoz aniq o'rindiqni bron qiladi.

Sxema — qatorlar ro'yxati; katak: "D" (haydovchi), o'rindiq kodi ("1", "2"...) yoki None (bo'sh joy/yo'lak).
Old o'rindiqlar (FRONT) uchun haydovchi alohida narx qo'yishi mumkin.
"""
from decimal import Decimal

LAYOUTS: dict[str, dict] = {
    "car4": {"name": "4 o'rinli (Cobalt, Nexia, Gentra)",
             "rows": [["D", None, "1"], ["2", "3", "4"]], "front": {"1"}},
    "van6": {"name": "6 o'rinli (miniven, Damas)",
             "rows": [["D", None, "1"], ["2", "3", "4"], ["5", None, "6"]], "front": {"1"}},
    "van7": {"name": "7 o'rinli (Orlando)",
             "rows": [["D", None, "1"], ["2", "3", "4"], ["5", "6", "7"]], "front": {"1"}},
    "bus15": {"name": "15 o'rinli (mikroavtobus)",
              "rows": [["D", "1", "2"], ["3", None, "4", "5"], ["6", None, "7", "8"], ["9", None, "10", "11"],
                       ["12", "13", "14", "15"]], "front": {"1", "2"}},
}

# Transport turi bo'yicha taklif qilinadigan sxema
DEFAULT_LAYOUT = {"sedan": "car4", "minivan": "van6", "damas": "van6", "bus": "bus15"}


def seat_codes(layout: str) -> list[str]:
    return [c for row in LAYOUTS[layout]["rows"] for c in row if c and c != "D"]


def auto_layout(category: str, seats_total: int) -> tuple[str, list[str], int]:
    """Transport turiga mos sxema: so'ralgan o'rinlardan ortig'i orqadan yopiladi; sxemadan ko'p bo'lsa — hammasi ochiq.

    Masalan yengil mashina, 3 o'rin → car4, 4-o'rindiq yopiq; 5 o'rin (haydovchi ham sanalgan) → car4, 4 o'rin.
    """
    layout = DEFAULT_LAYOUT[category]
    codes = seat_codes(layout)
    n = max(1, min(seats_total, len(codes)))
    return layout, codes[n:], n


def seat_price(trip, code: str) -> Decimal:
    front = trip["front_seat_price"]
    if front is not None and code in LAYOUTS[trip["seat_layout"]]["front"]:
        return Decimal(front)
    return Decimal(trip["price_per_seat"])


def layouts_public() -> list[dict]:
    return [{"code": k, "name": v["name"], "rows": v["rows"], "front": sorted(v["front"]), "seats": len(seat_codes(k))}
            for k, v in LAYOUTS.items()]


def seat_map(trip, taken: list, viewer_id: int | None, owner: bool) -> dict | None:
    """Mijoz va haydovchi uchun sxema. `taken` — (seat_code, booking_id, passenger_id, status, name) yozuvlari.

    Mijozga boshqa yo'lovchining ismi ko'rsatilmaydi — faqat "band"; haydovchi ismini ko'radi.
    """
    layout = trip["seat_layout"]
    if not layout or layout not in LAYOUTS:
        return None
    blocked = set(trip["blocked_seats"] or [])
    by_code = {t["seat_code"]: t for t in taken}
    rows, free = [], 0
    for row in LAYOUTS[layout]["rows"]:
        out = []
        for c in row:
            if c is None:
                out.append(None)
                continue
            if c == "D":
                out.append({"code": "D", "kind": "driver"})
                continue
            cell = {"code": c, "kind": "seat", "front": c in LAYOUTS[layout]["front"], "price": float(seat_price(trip, c))}
            t = by_code.get(c)
            if c in blocked:
                cell["status"] = "blocked"
            elif t is None:
                cell["status"] = "free"
                free += 1
            elif viewer_id is not None and t["passenger_id"] == viewer_id:
                cell["status"] = "mine"
            else:
                cell["status"] = "taken"
            if t is not None and owner:
                cell["passenger"] = t["name"]
                cell["booking_id"] = t["booking_id"]
                cell["booking_status"] = t["status"]
            out.append(cell)
        rows.append(out)
    return {"layout": layout, "name": LAYOUTS[layout]["name"], "rows": rows, "free": free,
            "front_price": float(trip["front_seat_price"]) if trip["front_seat_price"] is not None else None}
