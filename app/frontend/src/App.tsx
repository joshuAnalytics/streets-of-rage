import { useEffect, useMemo, useState } from 'react'
import { api, type Journey, type Leader, type Ping, type Stats } from './api'
import Map from './Map'

export default function App() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [journeys, setJourneys] = useState<Journey[]>([])
  const [leaders, setLeaders] = useState<Leader[]>([])
  const [heatmap, setHeatmap] = useState<[number, number, number][] | null>(null)
  const [selected, setSelected] = useState<Journey | null>(null)
  const [pings, setPings] = useState<Ping[] | null>(null)
  const [showHeatmap, setShowHeatmap] = useState(true)
  const [showRoutes, setShowRoutes] = useState(true)
  const [vehicleFilter, setVehicleFilter] = useState<'all' | 'ebike' | 'scooter'>('all')
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([api.stats(), api.journeys(), api.leaderboard(), api.heatmap()])
      .then(([s, j, l, h]) => {
        setStats(s)
        setJourneys(j)
        setLeaders(l)
        setHeatmap(h)
      })
      .catch((e) => setErr(String(e)))
  }, [])

  useEffect(() => {
    if (!selected) return
    setPings(null)
    api
      .pings(selected.journey_id)
      .then(setPings)
      .catch((e) => setErr(String(e)))
  }, [selected])

  const filtered = useMemo(
    () =>
      vehicleFilter === 'all'
        ? journeys
        : journeys.filter((j) => j.vehicle_type === vehicleFilter),
    [journeys, vehicleFilter],
  )

  const ebikePct = stats ? Math.round((stats.n_ebike / stats.n_journeys) * 100) : 0
  const scooterPct = stats ? 100 - ebikePct : 0

  return (
    <div className="shell">
      <header className="header">
        <h1>
          STREETS <span className="of">OF</span> RAGE
        </h1>
        <div className="sub">MOBILITY DATA ANALYSIS</div>
        <div className="spacer" />
        <div className="insert-coin">PRESS START</div>
      </header>

      <aside className="left">
        <section className="panel">
          <h3>FLEET TELEMETRY</h3>
          {!stats && <div className="loading">DECODING...</div>}
          {stats && (
            <div className="stat-grid">
              <div className="stat">
                <div className="label">JOURNEYS</div>
                <div className="value">
                  {stats.n_journeys}
                  <span className="unit">runs</span>
                </div>
              </div>
              <div className="stat">
                <div className="label">PINGS</div>
                <div className="value">{stats.n_pings.toLocaleString()}</div>
              </div>
              <div className="stat">
                <div className="label">DISTANCE</div>
                <div className="value">
                  {stats.total_km}
                  <span className="unit">km</span>
                </div>
              </div>
              <div className="stat">
                <div className="label">AVG RIDE</div>
                <div className="value">
                  {stats.avg_minutes}
                  <span className="unit">min</span>
                </div>
              </div>
              <div className="stat">
                <div className="label">RIDERS</div>
                <div className="value">{stats.n_users}</div>
              </div>
              <div className="stat">
                <div className="label">FLEET</div>
                <div className="value">
                  {stats.n_ebike + stats.n_scooter}
                  <span className="unit">veh</span>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="panel">
          <h3>LAYERS</h3>
          <div className="toggles">
            <button
              className={`btn ${showRoutes ? 'on' : ''}`}
              onClick={() => setShowRoutes((v) => !v)}
            >
              ROUTES
            </button>
            <button
              className={`btn cyan ${showHeatmap ? 'on' : ''}`}
              onClick={() => setShowHeatmap((v) => !v)}
            >
              HOTSPOTS
            </button>
          </div>
        </section>

        <section className="panel">
          <h3>VEHICLE MIX</h3>
          {stats && (
            <>
              <div style={{ fontSize: 14 }}>
                <span style={{ color: 'var(--sor-cyan)' }}>■ E-BIKE</span> · {stats.n_ebike} ({ebikePct}%)
              </div>
              <div className="bar cyan" style={{ marginTop: 4 }}>
                <span style={{ width: `${ebikePct}%` }} />
              </div>
              <div style={{ fontSize: 14, marginTop: 10 }}>
                <span style={{ color: 'var(--sor-yellow)' }}>■ SCOOTER</span> · {stats.n_scooter} ({scooterPct}%)
              </div>
              <div className="bar" style={{ marginTop: 4 }}>
                <span style={{ width: `${scooterPct}%` }} />
              </div>
              <div className="split">
                <button
                  className={`btn ${vehicleFilter === 'all' ? 'on' : ''}`}
                  onClick={() => setVehicleFilter('all')}
                >
                  ALL
                </button>
                <button
                  className={`btn cyan ${vehicleFilter === 'ebike' ? 'on' : ''}`}
                  onClick={() => setVehicleFilter('ebike')}
                >
                  E-BIKE
                </button>
              </div>
              <div className="split">
                <button
                  className={`btn ${vehicleFilter === 'scooter' ? 'on' : ''}`}
                  onClick={() => setVehicleFilter('scooter')}
                >
                  SCOOTER
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setSelected(null)
                    setPings(null)
                  }}
                >
                  CLEAR
                </button>
              </div>
            </>
          )}
        </section>

        {err && (
          <section className="panel" style={{ borderColor: 'var(--sor-yellow)' }}>
            <h3 style={{ color: 'var(--sor-yellow)' }}>GAME OVER</h3>
            <div style={{ fontSize: 13 }}>{err}</div>
          </section>
        )}
      </aside>

      <div className="map-wrap">
        <Map
          journeys={filtered}
          selected={selected}
          selectedPings={pings}
          heatmap={heatmap}
          showHeatmap={showHeatmap}
          showRoutes={showRoutes}
          onSelect={setSelected}
        />
        <div className="hud tl">LONDON · ZONE 1</div>
        <div className="hud tr">{filtered.length} ROUTES LOADED</div>
        {selected && (
          <div className="hud br">
            ▶ {selected.journey_id} · {selected.vehicle_type.toUpperCase()} ·{' '}
            {(selected.distance_m / 1000).toFixed(2)}KM
          </div>
        )}
        <div className="hud bl">SCANLINE v1.0</div>
      </div>

      <aside className="right">
        <section className="panel">
          <h3>{selected ? 'SELECTED RUN' : 'RECENT JOURNEYS'}</h3>
          {selected ? (
            <div style={{ fontSize: 14 }}>
              <div>
                <span style={{ color: 'var(--sor-text-dim)' }}>RUN</span>{' '}
                <span style={{ color: 'var(--sor-pink)' }}>{selected.journey_id}</span>
              </div>
              <div>
                <span style={{ color: 'var(--sor-text-dim)' }}>RIDER</span>{' '}
                {selected.full_name ?? selected.user_id}
                {selected.home_borough && (
                  <span style={{ color: 'var(--sor-text-dim)' }}> · {selected.home_borough}</span>
                )}
              </div>
              <div>
                <span style={{ color: 'var(--sor-text-dim)' }}>VEHICLE</span>{' '}
                <span className={`vehicle-tag ${selected.vehicle_type}`} style={{ marginLeft: 4 }}>
                  {selected.vehicle_type.toUpperCase()}
                </span>{' '}
                {selected.vehicle_id}
              </div>
              <div>
                <span style={{ color: 'var(--sor-text-dim)' }}>DISTANCE</span>{' '}
                <span style={{ color: 'var(--sor-cyan)', fontFamily: 'Bebas Neue' }}>
                  {(selected.distance_m / 1000).toFixed(2)} KM
                </span>
              </div>
              <div>
                <span style={{ color: 'var(--sor-text-dim)' }}>DURATION</span>{' '}
                {Math.round(selected.duration_s / 60)} min {selected.duration_s % 60}s
              </div>
              <div>
                <span style={{ color: 'var(--sor-text-dim)' }}>AVG SPEED</span>{' '}
                {(selected.avg_speed_ms * 3.6).toFixed(1)} km/h
              </div>
              <div>
                <span style={{ color: 'var(--sor-text-dim)' }}>PINGS</span>{' '}
                {selected.n_pings}
              </div>
              <button
                className="btn"
                style={{ marginTop: 12, width: '100%' }}
                onClick={() => {
                  setSelected(null)
                  setPings(null)
                }}
              >
                BACK TO LIST
              </button>
            </div>
          ) : (
            <div className="journey-list">
              {filtered.slice(0, 80).map((j) => (
                <div
                  key={j.journey_id}
                  className="journey-row"
                  onClick={() => setSelected(j)}
                >
                  <span className={`vehicle-tag ${j.vehicle_type}`}>
                    {j.vehicle_type === 'ebike' ? 'BIKE' : 'SCTR'}
                  </span>
                  <div className="meta">
                    <div className="id">{j.journey_id}</div>
                    <div className="who">
                      {(j.full_name ?? j.user_id) + (j.home_borough ? ' · ' + j.home_borough : '')}
                    </div>
                  </div>
                  <span className="km">{(j.distance_m / 1000).toFixed(1)}km</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <h3>HIGH SCORES</h3>
          <div className="leaders">
            {leaders.length === 0 && <div className="loading">LOADING...</div>}
            {leaders.map((l, i) => (
              <div className="leader" key={l.user_id}>
                <span className="rank">{(i + 1).toString().padStart(2, '0')}</span>
                <span className="name">
                  {l.full_name}
                  <span className="borough">· {l.home_borough}</span>
                </span>
                <span className="km">{l.km} km</span>
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  )
}
