import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import 'leaflet.heat'
import type { Journey, Ping } from './api'

// Default Leaflet icon assets break under bundlers; we draw our own anyway.
delete (L.Icon.Default.prototype as any)._getIconUrl

type Props = {
  journeys: Journey[]
  selected: Journey | null
  selectedPings: Ping[] | null
  heatmap: [number, number, number][] | null
  showHeatmap: boolean
  showRoutes: boolean
  onSelect: (j: Journey) => void
}

const VEHICLE_COLOR = {
  ebike: '#19f0ff',
  scooter: '#ffd62f',
} as const

const RED = '#ff2f4a'
const PINK = '#ff3da6'

export default function Map(props: Props) {
  const { journeys, selected, selectedPings, heatmap, showHeatmap, showRoutes, onSelect } = props
  const mapEl = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const heatLayerRef = useRef<any>(null)
  const selectionLayerRef = useRef<L.LayerGroup | null>(null)
  const animRef = useRef<number | null>(null)

  // init map once
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return
    const map = L.map(mapEl.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([51.512, -0.119], 13)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; OpenStreetMap contributors &mdash; STREETS OF RAGE Mobility Lab',
    }).addTo(map)
    mapRef.current = map
    routeLayerRef.current = L.layerGroup().addTo(map)
    selectionLayerRef.current = L.layerGroup().addTo(map)
    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  // draw all routes as polylines from journey start->end (light bg) plus
  // colored start/end blips so the city feels alive even before a route
  // is selected.
  const journeyBlips = useMemo(() => journeys, [journeys])

  useEffect(() => {
    const map = mapRef.current
    const layer = routeLayerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    if (!showRoutes) return
    journeyBlips.forEach((j) => {
      const color = VEHICLE_COLOR[j.vehicle_type] ?? PINK
      L.circleMarker([j.start_lat, j.start_lon], {
        radius: 4,
        color,
        weight: 1,
        fillColor: color,
        fillOpacity: 0.85,
      })
        .bindPopup(
          `<b style="color:${color}">${j.journey_id}</b><br/>` +
            `${j.full_name ?? j.user_id}<br/>` +
            `${(j.distance_m / 1000).toFixed(2)} km &middot; ${Math.round(
              j.duration_s / 60,
            )} min<br/>` +
            `<span style="color:#9b8fb5">${j.vehicle_type}</span>`,
        )
        .on('click', () => onSelect(j))
        .addTo(layer)
      // faint straight-line from start to end as a "fleet thread"
      L.polyline(
        [
          [j.start_lat, j.start_lon],
          [j.end_lat, j.end_lon],
        ],
        { color, weight: 1, opacity: 0.15 },
      ).addTo(layer)
    })
  }, [journeyBlips, showRoutes, onSelect])

  // heatmap
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (heatLayerRef.current) {
      map.removeLayer(heatLayerRef.current)
      heatLayerRef.current = null
    }
    if (!showHeatmap || !heatmap) return
    const layer = (L as any)
      .heatLayer(heatmap, {
        radius: 22,
        blur: 18,
        minOpacity: 0.35,
        maxZoom: 17,
        gradient: {
          0.0: '#5b1a8a',
          0.3: '#ff3da6',
          0.6: '#ff2f4a',
          0.85: '#ffd62f',
          1.0: '#ffffff',
        },
      })
      .addTo(map)
    heatLayerRef.current = layer
  }, [heatmap, showHeatmap])

  // selected journey: thick neon polyline + animated player
  useEffect(() => {
    const map = mapRef.current
    const layer = selectionLayerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    if (animRef.current) {
      window.clearInterval(animRef.current)
      animRef.current = null
    }
    if (!selected || !selectedPings || selectedPings.length < 2) return

    const coords = selectedPings.map((p) => [p.lat, p.lon] as [number, number])
    const color = VEHICLE_COLOR[selected.vehicle_type] ?? PINK

    // outer glow (red) + inner core
    L.polyline(coords, {
      color: RED,
      weight: 10,
      opacity: 0.35,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer)
    L.polyline(coords, {
      color,
      weight: 3.5,
      opacity: 1,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer)

    // start/end markers
    const startIcon = L.divIcon({
      className: '',
      html: `<div style="
        font-family:'Press Start 2P',monospace; font-size:8px;
        color:#fff; background:${color}; padding:3px 5px;
        border:1px solid #000; box-shadow:0 0 10px ${color}, 2px 2px 0 #000;
      ">START</div>`,
      iconAnchor: [22, -4],
    })
    const endIcon = L.divIcon({
      className: '',
      html: `<div style="
        font-family:'Press Start 2P',monospace; font-size:8px;
        color:#000; background:${RED}; padding:3px 5px;
        border:1px solid #000; box-shadow:0 0 10px ${RED}, 2px 2px 0 #000;
      ">END</div>`,
      iconAnchor: [22, -4],
    })
    L.marker(coords[0], { icon: startIcon }).addTo(layer)
    L.marker(coords[coords.length - 1], { icon: endIcon }).addTo(layer)

    // animated rider — a glowing pixel sprite that walks the route
    const sprite = L.divIcon({
      className: '',
      html: `<div class="player"></div>`,
      iconAnchor: [8, 8],
    })
    const rider = L.marker(coords[0], { icon: sprite }).addTo(layer)

    map.fitBounds(L.latLngBounds(coords), { padding: [40, 40], maxZoom: 16 })

    let i = 0
    const interval = window.setInterval(() => {
      i = (i + 1) % coords.length
      rider.setLatLng(coords[i])
    }, 80)
    animRef.current = interval as unknown as number
    return () => {
      window.clearInterval(interval)
      animRef.current = null
    }
  }, [selected, selectedPings])

  return <div ref={mapEl} className="map" />
}
