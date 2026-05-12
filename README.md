<p align="center">
  <img src="logo.png" alt="Streets of Rage — Mobility Data Analysis" width="280" />
</p>

<h1 align="center">Streets of Rage</h1>
<p align="center"><em>A neon-drenched spatial data pipeline + frontend for fleet GPS pings around central London, deployed as a Databricks App.</em></p>

<p align="center">
  <img src="docs/overview.png" alt="Heatmap overview" width="900" />
</p>

## What it is

A full-stack demo that generates realistic e-bike and scooter GPS trajectories around central London, lands them in Unity Catalog as Delta tables, and visualises them through a Sega-arcade themed React frontend backed by FastAPI. The whole thing ships as a single Databricks App.

The look is unapologetically [Streets of Rage](https://en.wikipedia.org/wiki/Streets_of_Rage) — brick reds, hot pinks, electric cyans, pixel headers, CRT scanlines on the map.

<p align="center">
  <img src="docs/journey-selected.png" alt="A selected route playing back along real streets" width="900" />
</p>

## Architecture

```
data_gen/   → osmnx routes 100 trajectories through London's cycling network
            → parquet files (users, journeys, gps_pings)

UC volume   → /Volumes/<catalog>/<schema>/raw_data/streets_of_rage/
UC tables   → <catalog>.<schema>.{users, journeys, gps_pings}

app/        → FastAPI backend reads via Databricks SQL connector
              React + Leaflet frontend with neon arcade aesthetic
              packaged + deployed as a Databricks App
```

## Data model

| table       | rows   | columns                                                                                   |
| ----------- | -----: | ----------------------------------------------------------------------------------------- |
| `users`     | 60     | user_id, full_name, email, signup_date, home_borough, subscription_tier, age_band         |
| `journeys`  | 100    | journey_id, user_id, vehicle_id, vehicle_type, start_time, end_time, distance, speed, ... |
| `gps_pings` | 18,514 | ping_id, journey_id, user_id, vehicle_id, vehicle_type, timestamp, lat/lon, speed, battery |

`journeys` and `gps_pings` both join to `users` via `user_id`, and to each other via `journey_id`.

Pings are interpolated every ~3 seconds along osmnx shortest-paths, with Gaussian GPS jitter, vehicle-appropriate speed envelopes, and rush-hour-weighted start times. Battery drains gradually over the ride.

## Repo layout

```
streets-of-rage/
├── data_gen/
│   ├── generate.py        # osmnx routing + ping interpolation → parquet
│   └── requirements.txt
├── out/                   # sample generated parquet (committed for convenience)
│   ├── users.parquet
│   ├── journeys.parquet
│   └── gps_pings.parquet
├── app/
│   ├── app.py             # FastAPI entrypoint
│   ├── app.yaml           # Databricks App manifest
│   ├── requirements.txt
│   ├── server/            # SQL helpers + API routes
│   └── frontend/          # React + Vite + Leaflet
└── docs/                  # screenshots
```

## Running it yourself

Prereqs: Python 3.11+, Node 20+, [uv](https://docs.astral.sh/uv/), Databricks CLI authed to your workspace.

### 1. Generate fresh GPS data

```bash
uv venv .venv-gen --python 3.11
source .venv-gen/bin/activate
uv pip install -r data_gen/requirements.txt
python data_gen/generate.py            # writes out/*.parquet
```

### 2. Land in Unity Catalog

Upload the parquet files to a UC volume and create Delta tables (any catalog/schema you control will do):

```sql
CREATE TABLE <catalog>.<schema>.users AS
  SELECT * FROM read_files('/Volumes/.../streets_of_rage/users.parquet', format=>'parquet');

CREATE TABLE <catalog>.<schema>.journeys AS
  SELECT journey_id, user_id, vehicle_id, vehicle_type,
         CAST(start_time AS TIMESTAMP) AS start_time,
         CAST(end_time   AS TIMESTAMP) AS end_time,
         duration_s, distance_m, avg_speed_ms,
         start_lat, start_lon, end_lat, end_lon, n_pings
  FROM read_files('/Volumes/.../streets_of_rage/journeys.parquet', format=>'parquet');

CREATE TABLE <catalog>.<schema>.gps_pings AS
  SELECT ping_id, journey_id, user_id, vehicle_id, vehicle_type,
         CAST(timestamp AS TIMESTAMP) AS timestamp,
         latitude, longitude, speed_ms, battery_pct, accuracy_m
  FROM read_files('/Volumes/.../streets_of_rage/gps_pings.parquet', format=>'parquet');
```

### 3. Run the app locally

```bash
cd app
uv venv .venv --python 3.11 && source .venv/bin/activate && uv pip install -r requirements.txt
cd frontend && npm install && npm run build && cd ..

export SOR_CATALOG=<your-catalog>
export SOR_SCHEMA=<your-schema>
export DATABRICKS_WAREHOUSE_ID=<your-warehouse-id>
export DATABRICKS_CONFIG_PROFILE=DEFAULT

python -m uvicorn app:app --port 8000
# in another shell, for hot-reload of the frontend:
cd frontend && npm run dev   # http://localhost:5173 (proxies /api → :8000)
```

### 4. Deploy as a Databricks App

```bash
# Update app/app.yaml with your warehouse id, catalog, schema.

databricks apps create streets-of-rage --description "Streets of Rage mobility data analysis"

# Grant the app's service principal access to the warehouse + tables (see app/app.yaml).
databricks sync app /Workspace/Users/<you>/streets-of-rage \
  --full --exclude node_modules --exclude .venv --exclude __pycache__ --exclude .git \
  --exclude frontend/src --exclude frontend/public --exclude frontend/node_modules \
  --exclude 'frontend/package*.json' --exclude 'frontend/tsconfig*.json' \
  --exclude frontend/vite.config.ts --exclude frontend/eslint.config.js \
  --exclude frontend/index.html --exclude frontend/README.md

databricks apps deploy streets-of-rage \
  --source-code-path /Workspace/Users/<you>/streets-of-rage
```

## API

| endpoint                        | returns                                  |
| ------------------------------- | ---------------------------------------- |
| `GET /api/health`               | `{status: "ok"}`                         |
| `GET /api/stats`                | fleet-wide counters + totals             |
| `GET /api/journeys?limit=200`   | journey list joined to users             |
| `GET /api/journeys/{id}/pings`  | ordered GPS trajectory for one journey   |
| `GET /api/heatmap?precision=4`  | binned ping density `[[lat, lon, w]…]`   |
| `GET /api/leaderboard`          | top 12 riders by total km                |

## Credits

- Routing: [osmnx](https://github.com/gboeing/osmnx) on OpenStreetMap data
- Map: [Leaflet](https://leafletjs.com/) + [leaflet.heat](https://github.com/Leaflet/Leaflet.heat)
- Visual inspiration: the original [Streets of Rage](https://en.wikipedia.org/wiki/Streets_of_Rage) arcade and Mega Drive series

## Licence

MIT
