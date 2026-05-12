export type Stats = {
  n_users: number
  n_journeys: number
  n_pings: number
  total_km: number
  avg_minutes: number
  n_ebike: number
  n_scooter: number
}

export type Journey = {
  journey_id: string
  user_id: string
  vehicle_id: string
  vehicle_type: 'ebike' | 'scooter'
  start_time: string
  end_time: string
  duration_s: number
  distance_m: number
  avg_speed_ms: number
  start_lat: number
  start_lon: number
  end_lat: number
  end_lon: number
  n_pings: number
  full_name: string | null
  home_borough: string | null
  subscription_tier: string | null
}

export type Ping = {
  t: string
  lat: number
  lon: number
  speed: number
  battery: number
}

export type Leader = {
  user_id: string
  full_name: string
  home_borough: string
  subscription_tier: string
  rides: number
  km: number
  minutes: number
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path)
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
  return (await r.json()) as T
}

export const api = {
  stats: () => get<Stats>('/api/stats'),
  journeys: () => get<Journey[]>('/api/journeys?limit=200'),
  pings: (jid: string) => get<Ping[]>(`/api/journeys/${encodeURIComponent(jid)}/pings`),
  heatmap: () => get<[number, number, number][]>('/api/heatmap?precision=4'),
  leaderboard: () => get<Leader[]>('/api/leaderboard'),
}
