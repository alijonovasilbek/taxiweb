"""Admin xaritasi: ijrochilar hozir qayerda (taksi, po'putchi, yuk, texnika) va haydovchining kunlik yo'li."""
from datetime import date, datetime, timedelta
from typing import Literal

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import get_admin_user
from app.catalog import VEHICLE_CATEGORIES
from app.config import settings
from app.database import get_db

router = APIRouter(prefix="/admin", tags=["admin-map"])

STALE_MIN = 5          # shuncha daqiqa joylashuv kelmasa — "aloqa yo'q"
TAXI_WINDOW_H = 12     # oflayn haydovchi shuncha soatdan keyin xaritadan yo'qoladi
RIDE = ("accepted", "driver_arrived", "in_progress")

Kind = Literal["all", "taxi", "carpool", "cargo", "equipment"]


def _vehicle_kind(category: str) -> str:
    services = VEHICLE_CATEGORIES.get(category, {}).get("services", [])
    if "equipment" in services:
        return "equipment"
    if "cargo" in services:
        return "cargo"
    if "carpool" in services:
        return "carpool"
    return "taxi"


@router.get("/map-config")
async def map_config(_=Depends(get_admin_user)):
    return {"yandex_key": settings.yandex_maps_api_key, "stale_min": STALE_MIN}


@router.get("/live-map")
async def live_map(kind: Kind = "all", _=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Xaritadagi ijrochilar. status: free (bo'sh), busy (buyurtmada), stale (aloqa yo'q), offline."""
    now = datetime.now()
    items: list[dict] = []

    if kind in ("all", "taxi", "carpool"):
        rows = await conn.fetch(
            f"""SELECT d.id, d.user_id, d.first_name, d.last_name, d.phone, d.car_model, d.car_color, d.car_number,
                       d.is_online, d.rating, d.last_location_update, d.mock_location_count, d.mock_location_at,
                       ST_Y(d.current_location::geometry) AS lat, ST_X(d.current_location::geometry) AS lng,
                       o.id AS order_id, o.status AS order_status, o.pickup_address, o.dropoff_address,
                       EXISTS(SELECT 1 FROM carpool_trips t WHERE t.driver_id=d.user_id
                                AND t.status IN ('active','full','departed')
                                AND t.departure_at < NOW() + INTERVAL '1 day') AS on_carpool
                FROM drivers d
                LEFT JOIN LATERAL (SELECT id, status, pickup_address, dropoff_address FROM orders
                                   WHERE driver_id=d.id AND status = ANY($1::text[])
                                   ORDER BY id DESC LIMIT 1) o ON TRUE
                WHERE d.status='approved' AND d.current_location IS NOT NULL
                  AND (d.is_online OR o.id IS NOT NULL OR d.last_location_update > NOW() - INTERVAL '{TAXI_WINDOW_H} hours')""",
            list(RIDE),
        )
        for r in rows:
            k = "carpool" if r["on_carpool"] and not r["order_id"] else "taxi"
            if kind != "all" and k != kind:
                continue
            upd = r["last_location_update"]
            if r["order_id"]:
                status = "busy"
            elif not r["is_online"]:
                status = "offline"
            elif upd is None or now - upd > timedelta(minutes=STALE_MIN):
                status = "stale"
            else:
                status = "free"
            items.append({
                "key": f"d{r['id']}", "kind": k, "driver_id": r["id"], "user_id": r["user_id"],
                "name": f"{r['first_name']} {r['last_name']}".strip(), "phone": r["phone"],
                "vehicle": " ".join(x for x in (r["car_model"], r["car_color"]) if x), "plate": r["car_number"],
                "lat": r["lat"], "lng": r["lng"], "status": status, "updated_at": upd, "rating": r["rating"],
                "mock_gps": r["mock_location_count"], "mock_gps_at": r["mock_location_at"],
                "order": {"id": r["order_id"], "status": r["order_status"], "from": r["pickup_address"],
                          "to": r["dropoff_address"]} if r["order_id"] else None,
            })

    if kind in ("all", "cargo", "equipment", "carpool"):
        rows = await conn.fetch(
            """SELECT v.id, v.owner_id, v.category, v.model, v.plate_number, v.is_available, v.location_address,
                      v.location_updated_at, ST_Y(v.location::geometry) AS lat, ST_X(v.location::geometry) AS lng,
                      u.first_name, u.last_name, u.phone
               FROM vehicles v JOIN users u ON u.id=v.owner_id
               WHERE v.status='approved' AND v.location IS NOT NULL
                 AND NOT EXISTS(SELECT 1 FROM drivers d WHERE d.vehicle_id=v.id)""")
        for r in rows:
            k = _vehicle_kind(r["category"])
            if k == "taxi" or (kind != "all" and k != kind):
                continue
            items.append({
                "key": f"v{r['id']}", "kind": k, "vehicle_id": r["id"], "user_id": r["owner_id"],
                "name": f"{r['first_name'] or ''} {r['last_name'] or ''}".strip(), "phone": r["phone"],
                "vehicle": f"{VEHICLE_CATEGORIES.get(r['category'], {}).get('name', r['category'])} · {r['model'] or ''}".strip(" ·"),
                "plate": r["plate_number"], "lat": r["lat"], "lng": r["lng"],
                "status": "free" if r["is_available"] else "offline", "updated_at": r["location_updated_at"],
                "address": r["location_address"], "order": None,
            })

    counts = {s: sum(1 for i in items if i["status"] == s) for s in ("free", "busy", "stale", "offline")}
    return {"items": items, "counts": counts, "stale_min": STALE_MIN}


@router.get("/drivers/{driver_id}/track")
async def driver_track(driver_id: int, day: date = Query(default_factory=date.today),
                       _=Depends(get_admin_user), conn: asyncpg.Connection = Depends(get_db)):
    """Haydovchining tanlangan kundagi yo'li (nuqtalar vaqt tartibida) va o'sha kungi safarlari."""
    if not await conn.fetchval("SELECT 1 FROM drivers WHERE id=$1", driver_id):
        raise HTTPException(404, "Haydovchi topilmadi")
    start = datetime.combine(day, datetime.min.time())
    end = start + timedelta(days=1)
    pts = await conn.fetch(
        """SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng, recorded_at, order_id
           FROM driver_location_history WHERE driver_id=$1 AND recorded_at >= $2 AND recorded_at < $3
           ORDER BY recorded_at LIMIT 20000""",
        driver_id, start, end,
    )
    orders = await conn.fetch(
        """SELECT id, status, pickup_address, dropoff_address, created_at, final_price, estimated_price
           FROM orders WHERE driver_id=$1 AND created_at >= $2 AND created_at < $3 ORDER BY id""",
        driver_id, start, end,
    )
    return {
        "points": [[p["lat"], p["lng"], p["recorded_at"].isoformat(), p["order_id"]] for p in pts],
        "orders": [dict(o) for o in orders],
    }
