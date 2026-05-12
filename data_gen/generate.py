"""Generate synthetic e-bike / scooter GPS trajectories around central London.

Routes are produced by snapping random origin/destination points to the OSMnx
walking+cycling network and shortest-path routing between them. Pings are
interpolated along each edge at ~3 second cadence with realistic speed/jitter.

Outputs three parquet files in ./out/:
  users.parquet
  journeys.parquet
  gps_pings.parquet
"""

from __future__ import annotations

import math
import random
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import osmnx as ox
import pandas as pd
from faker import Faker
from shapely.geometry import LineString

random.seed(42)
Faker.seed(42)
fake = Faker("en_GB")

N_JOURNEYS = 100
N_USERS = 60
OUT = Path(__file__).resolve().parent.parent / "out"
OUT.mkdir(parents=True, exist_ok=True)

# Central London bbox — Westminster / City / Soho / Shoreditch / Southwark / Camden.
NORTH, SOUTH, EAST, WEST = 51.545, 51.485, -0.075, -0.180

# Realistic micro-mobility cruising speeds (m/s).
VEHICLE_SPEEDS = {
    "ebike": (4.5, 6.5),       # ~16-23 km/h
    "scooter": (3.5, 5.5),     # ~12-20 km/h
}
PING_INTERVAL_S = 3

VEHICLE_FLEET_PREFIX = {"ebike": "EB", "scooter": "SC"}


def jitter(lat: float, lon: float, accuracy_m: float) -> tuple[float, float]:
    """Add gaussian noise scaled by accuracy_m to simulate GPS error."""
    # ~1 degree latitude = 111_320 m; longitude scales by cos(lat).
    dlat = random.gauss(0, accuracy_m) / 111_320
    dlon = random.gauss(0, accuracy_m) / (111_320 * math.cos(math.radians(lat)))
    return lat + dlat, lon + dlon


def build_users() -> pd.DataFrame:
    rows = []
    for i in range(N_USERS):
        rows.append(
            {
                "user_id": f"USR-{i+1:04d}",
                "full_name": fake.name(),
                "email": fake.email(),
                "signup_date": fake.date_between(start_date="-2y", end_date="-30d").isoformat(),
                "home_borough": random.choice(
                    [
                        "Westminster", "Camden", "Southwark", "Hackney",
                        "Islington", "Lambeth", "Tower Hamlets", "City of London",
                    ]
                ),
                "subscription_tier": random.choices(
                    ["pay_as_you_go", "monthly", "annual"], weights=[5, 3, 2]
                )[0],
                "age_band": random.choice(["18-24", "25-34", "35-44", "45-54", "55+"]),
            }
        )
    return pd.DataFrame(rows)


def sample_origin_destination(graph) -> tuple[int, int]:
    """Pick two graph nodes that are between 600m and 3500m apart (great-circle)."""
    nodes = list(graph.nodes(data=True))
    for _ in range(40):
        a = random.choice(nodes)
        b = random.choice(nodes)
        d = ox.distance.great_circle(a[1]["y"], a[1]["x"], b[1]["y"], b[1]["x"])
        if 600 <= d <= 3500:
            return a[0], b[0]
    return a[0], b[0]


def route_to_linestring(graph, route_nodes) -> LineString:
    """Concatenate edge geometries (or straight-line fallback) into one LineString."""
    coords: list[tuple[float, float]] = []
    for u, v in zip(route_nodes[:-1], route_nodes[1:]):
        data = graph.get_edge_data(u, v)
        if data is None:
            continue
        edge = data[0] if 0 in data else next(iter(data.values()))
        if "geometry" in edge:
            xs, ys = edge["geometry"].xy
            seg = list(zip(xs, ys))
        else:
            seg = [
                (graph.nodes[u]["x"], graph.nodes[u]["y"]),
                (graph.nodes[v]["x"], graph.nodes[v]["y"]),
            ]
        if coords and coords[-1] == seg[0]:
            seg = seg[1:]
        coords.extend(seg)
    return LineString(coords)


def interp_along_line(line: LineString, step_m: float):
    """Yield (lon, lat, cumulative_m) every step_m along a LineString in WGS84."""
    # Approximate metres per degree at central London latitude.
    lat0 = 51.51
    m_per_deg_lat = 111_320
    m_per_deg_lon = 111_320 * math.cos(math.radians(lat0))

    def seg_len_m(p, q):
        dx = (q[0] - p[0]) * m_per_deg_lon
        dy = (q[1] - p[1]) * m_per_deg_lat
        return math.hypot(dx, dy)

    pts = list(line.coords)
    if len(pts) < 2:
        return
    cum_segments = []
    total = 0.0
    for p, q in zip(pts[:-1], pts[1:]):
        d = seg_len_m(p, q)
        cum_segments.append((p, q, d, total))
        total += d

    t = 0.0
    while t <= total:
        # find the segment containing t
        for p, q, d, start in cum_segments:
            if d == 0:
                continue
            if start <= t <= start + d:
                frac = (t - start) / d
                lon = p[0] + (q[0] - p[0]) * frac
                lat = p[1] + (q[1] - p[1]) * frac
                yield lon, lat, t
                break
        t += step_m
    last = cum_segments[-1][1]
    yield last[0], last[1], total


def generate():
    print(f"[1/4] Downloading OSM cycling+driving network for central London ...")
    bbox = (NORTH, SOUTH, EAST, WEST)
    graph = ox.graph_from_bbox(*bbox, network_type="bike", simplify=True, retain_all=False)
    print(f"      graph: {len(graph.nodes)} nodes / {len(graph.edges)} edges")

    print(f"[2/4] Building users table ({N_USERS}) ...")
    users = build_users()
    user_ids = users["user_id"].tolist()

    print(f"[3/4] Routing {N_JOURNEYS} journeys ...")
    journey_rows = []
    ping_rows = []

    start_clock = datetime(2026, 5, 11, 7, 0, 0, tzinfo=timezone.utc)

    j = 0
    attempts = 0
    while j < N_JOURNEYS and attempts < N_JOURNEYS * 6:
        attempts += 1
        try:
            orig, dest = sample_origin_destination(graph)
            route = ox.shortest_path(graph, orig, dest, weight="length")
            if not route or len(route) < 2:
                continue
            line = route_to_linestring(graph, route)
            if line.length == 0:
                continue
        except Exception:
            continue

        vehicle_type = random.choices(["ebike", "scooter"], weights=[6, 4])[0]
        speed_lo, speed_hi = VEHICLE_SPEEDS[vehicle_type]
        cruise = random.uniform(speed_lo, speed_hi)
        step_m = cruise * PING_INTERVAL_S

        # Offset start time across the day; weight rush hours heavier.
        hour = random.choices(
            list(range(6, 23)),
            weights=[1, 3, 6, 8, 5, 3, 3, 4, 4, 4, 5, 6, 7, 8, 5, 3, 2],
        )[0]
        minute = random.randint(0, 59)
        t0 = start_clock + timedelta(days=random.randint(0, 13), hours=hour - 7, minutes=minute)

        jid = f"JRN-{j+1:05d}"
        uid = random.choice(user_ids)
        vid = f"{VEHICLE_FLEET_PREFIX[vehicle_type]}-{random.randint(1, 250):04d}"

        pings = list(interp_along_line(line, step_m))
        if len(pings) < 4:
            continue

        battery_start = random.uniform(55, 100)
        battery_drain = random.uniform(0.02, 0.05)  # %/ping

        for i, (lon, lat, dist_m) in enumerate(pings):
            ts = t0 + timedelta(seconds=i * PING_INTERVAL_S)
            speed_noise = random.gauss(0, 0.4)
            speed = max(0.0, cruise + speed_noise)
            acc = random.uniform(3, 12)
            jlat, jlon = jitter(lat, lon, acc * 0.3)
            ping_rows.append(
                {
                    "ping_id": f"PNG-{j+1:05d}-{i:04d}",
                    "journey_id": jid,
                    "user_id": uid,
                    "vehicle_id": vid,
                    "vehicle_type": vehicle_type,
                    "timestamp": ts.isoformat(),
                    "latitude": jlat,
                    "longitude": jlon,
                    "speed_ms": round(speed, 3),
                    "battery_pct": round(max(2.0, battery_start - i * battery_drain), 2),
                    "accuracy_m": round(acc, 2),
                }
            )

        duration_s = (len(pings) - 1) * PING_INTERVAL_S
        distance_m = line.length * 111_000  # rough, only used for stats display
        # Better distance: cumulative from last ping
        distance_m = pings[-1][2]

        journey_rows.append(
            {
                "journey_id": jid,
                "user_id": uid,
                "vehicle_id": vid,
                "vehicle_type": vehicle_type,
                "start_time": t0.isoformat(),
                "end_time": (t0 + timedelta(seconds=duration_s)).isoformat(),
                "duration_s": duration_s,
                "distance_m": round(distance_m, 2),
                "avg_speed_ms": round(distance_m / max(duration_s, 1), 3),
                "start_lat": pings[0][1],
                "start_lon": pings[0][0],
                "end_lat": pings[-1][1],
                "end_lon": pings[-1][0],
                "n_pings": len(pings),
            }
        )
        j += 1
        if j % 10 == 0:
            print(f"      routed {j}/{N_JOURNEYS}")

    if j < N_JOURNEYS:
        print(f"      WARNING: only routed {j} of {N_JOURNEYS} after {attempts} attempts")

    journeys = pd.DataFrame(journey_rows)
    pings = pd.DataFrame(ping_rows)

    print(f"[4/4] Writing parquet to {OUT} ...")
    users.to_parquet(OUT / "users.parquet", index=False)
    journeys.to_parquet(OUT / "journeys.parquet", index=False)
    pings.to_parquet(OUT / "gps_pings.parquet", index=False)
    print(f"      users: {len(users)} | journeys: {len(journeys)} | pings: {len(pings)}")


if __name__ == "__main__":
    generate()
