"""API endpoints for the Streets of Rage mobility dashboard."""

from __future__ import annotations

from cachetools import TTLCache, cached
from fastapi import APIRouter, HTTPException

from .sql import query

router = APIRouter(prefix="/api")

_cache = TTLCache(maxsize=128, ttl=60)


def _cache_key(*parts):
    return "::".join(str(p) for p in parts)


@router.get("/stats")
def stats():
    key = _cache_key("stats")
    if key in _cache:
        return _cache[key]
    rows = query(
        """
        SELECT
          (SELECT COUNT(*) FROM users) AS n_users,
          (SELECT COUNT(*) FROM journeys) AS n_journeys,
          (SELECT COUNT(*) FROM gps_pings) AS n_pings,
          (SELECT ROUND(SUM(distance_m)/1000, 1) FROM journeys) AS total_km,
          (SELECT ROUND(AVG(duration_s)/60, 1) FROM journeys) AS avg_minutes,
          (SELECT COUNT(*) FROM journeys WHERE vehicle_type = 'ebike') AS n_ebike,
          (SELECT COUNT(*) FROM journeys WHERE vehicle_type = 'scooter') AS n_scooter
        """
    )
    _cache[key] = rows[0]
    return rows[0]


@router.get("/journeys")
def list_journeys(limit: int = 200):
    key = _cache_key("journeys", limit)
    if key in _cache:
        return _cache[key]
    rows = query(
        f"""
        SELECT
          j.journey_id, j.user_id, j.vehicle_id, j.vehicle_type,
          j.start_time, j.end_time, j.duration_s, j.distance_m, j.avg_speed_ms,
          j.start_lat, j.start_lon, j.end_lat, j.end_lon, j.n_pings,
          u.full_name, u.home_borough, u.subscription_tier
        FROM journeys j
        LEFT JOIN users u USING (user_id)
        ORDER BY j.start_time DESC
        LIMIT {int(limit)}
        """
    )
    for r in rows:
        if r.get("start_time"):
            r["start_time"] = r["start_time"].isoformat()
        if r.get("end_time"):
            r["end_time"] = r["end_time"].isoformat()
    _cache[key] = rows
    return rows


@router.get("/journeys/{journey_id}/pings")
def journey_pings(journey_id: str):
    key = _cache_key("pings", journey_id)
    if key in _cache:
        return _cache[key]
    rows = query(
        """
        SELECT timestamp, latitude, longitude, speed_ms, battery_pct
        FROM gps_pings
        WHERE journey_id = :jid
        ORDER BY timestamp ASC
        """,
        {"jid": journey_id},
    )
    if not rows:
        raise HTTPException(404, f"journey {journey_id} not found")
    out = [
        {
            "t": r["timestamp"].isoformat() if r["timestamp"] else None,
            "lat": r["latitude"],
            "lon": r["longitude"],
            "speed": r["speed_ms"],
            "battery": r["battery_pct"],
        }
        for r in rows
    ]
    _cache[key] = out
    return out


@router.get("/heatmap")
def heatmap(precision: int = 4):
    """Binned ping density for heatmap rendering.

    precision is the number of decimal places used to bin lat/lon (4 ≈ 11m).
    """
    precision = max(2, min(6, int(precision)))
    key = _cache_key("heatmap", precision)
    if key in _cache:
        return _cache[key]
    rows = query(
        f"""
        SELECT
          ROUND(latitude,  {precision}) AS lat,
          ROUND(longitude, {precision}) AS lon,
          COUNT(*) AS weight
        FROM gps_pings
        GROUP BY 1, 2
        HAVING COUNT(*) > 1
        """
    )
    out = [[r["lat"], r["lon"], int(r["weight"])] for r in rows]
    _cache[key] = out
    return out


@router.get("/leaderboard")
def leaderboard():
    key = _cache_key("leaderboard")
    if key in _cache:
        return _cache[key]
    rows = query(
        """
        SELECT
          u.user_id, u.full_name, u.home_borough, u.subscription_tier,
          COUNT(j.journey_id) AS rides,
          ROUND(SUM(j.distance_m)/1000, 2) AS km,
          ROUND(SUM(j.duration_s)/60, 1) AS minutes
        FROM journeys j
        LEFT JOIN users u USING (user_id)
        GROUP BY u.user_id, u.full_name, u.home_borough, u.subscription_tier
        ORDER BY km DESC
        LIMIT 12
        """
    )
    _cache[key] = rows
    return rows
