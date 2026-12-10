import React, { useEffect, useRef, useState } from 'react'
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'
import { Client } from '@stomp/stompjs'

const API = (
  import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? 'http://localhost:8080' : '')
).replace(/\/$/, '')
const ENABLE_WS = import.meta.env.VITE_ENABLE_WS === 'true'
const ENV_ADMIN_KEY = import.meta.env.VITE_ADMIN_KEY || ''
const TRIP_STORAGE_KEY = 'ulc_active_trip'

const busIcon = new L.Icon({
  iconUrl: 'https://cdn.jsdelivr.net/gh/pointhi/leaflet-color-markers@master/img/marker-icon-red.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

async function parseJsonSafe(res) {
  const text = await res.text()
  return text ? JSON.parse(text) : null
}

function readErrorMessage(res, text) {
  if (!text) return `Request failed (${res.status})`
  try {
    const data = JSON.parse(text)
    return data.error || data.message || text
  } catch {
    return text
  }
}

function loadSavedTrip(isParticipantRoute) {
  if (isParticipantRoute) return null
  try {
    const raw = sessionStorage.getItem(TRIP_STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export default function App() {
  const token = location.pathname.startsWith('/track/') ? location.pathname.split('/')[2] : null
  const [mode, setMode] = useState(token ? 'participant' : 'admin')
  const [adminKey, setAdminKey] = useState(
    () => ENV_ADMIN_KEY || sessionStorage.getItem('ulc_admin_key') || ''
  )
  const [trip, setTrip] = useState(() => loadSavedTrip(Boolean(token)))
  const [position, setPosition] = useState(null)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [gpsStatus, setGpsStatus] = useState('')
  const [status, setStatus] = useState(() => loadSavedTrip(Boolean(token))?.status || 'Not started')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const watchRef = useRef(null)
  const clientRef = useRef(null)

  const headers = { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey }

  function saveTripState(nextTrip) {
    setTrip(nextTrip)
    if (nextTrip) {
      sessionStorage.setItem(TRIP_STORAGE_KEY, JSON.stringify(nextTrip))
      setStatus(nextTrip.status)
    } else {
      sessionStorage.removeItem(TRIP_STORAGE_KEY)
      setStatus('Not started')
    }
  }

  function updateAdminKey(value) {
    setAdminKey(value)
    if (value) {
      sessionStorage.setItem('ulc_admin_key', value)
    } else {
      sessionStorage.removeItem('ulc_admin_key')
    }
  }

  async function uploadPosition(tripId, coords) {
    const loc = {
      latitude: coords.latitude,
      longitude: coords.longitude,
      speedKph: coords.speed == null ? null : coords.speed * 3.6,
    }
    setPosition([loc.latitude, loc.longitude])
    try {
      const r = await fetch(`${API}/api/admin/trips/${tripId}/location`, {
        method: 'POST',
        headers,
        body: JSON.stringify(loc),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const saved = await r.json()
      const ts = saved?.recordedAt || new Date().toISOString()
      setLastUpdated(ts)
      setGpsStatus(`Live GPS sent at ${new Date(ts).toLocaleTimeString()}`)
      setError('')
    } catch (e) {
      setError('GPS captured but upload failed: ' + e.message)
      setGpsStatus('Upload failed')
    }
  }

  function requestSingleFix(tripId, highAccuracy = true) {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.')
      return
    }
    setGpsStatus(highAccuracy ? 'Requesting high-accuracy GPS…' : 'Trying standard location…')
    navigator.geolocation.getCurrentPosition(
      (p) => uploadPosition(tripId, p.coords),
      (e) => {
        if (highAccuracy && e.code !== 1) {
          requestSingleFix(tripId, false)
          return
        }
        setError('GPS error: ' + e.message)
        setGpsStatus('GPS unavailable')
      },
      {
        enableHighAccuracy: highAccuracy,
        maximumAge: highAccuracy ? 10000 : 60000,
        timeout: highAccuracy ? 8000 : 15000,
      }
    )
  }

  function startGps(tripId, highAccuracy = true) {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.')
      return
    }
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
    requestSingleFix(tripId, highAccuracy)
    watchRef.current = navigator.geolocation.watchPosition(
      (p) => uploadPosition(tripId, p.coords),
      (e) => {
        if (highAccuracy && e.code !== 1) {
          startGps(tripId, false)
          return
        }
        setError('GPS error: ' + e.message)
      },
      {
        enableHighAccuracy: highAccuracy,
        maximumAge: highAccuracy ? 3000 : 15000,
        timeout: 15000,
      }
    )
  }

  async function createTrip() {
    setBusy(true)
    setError('')
    try {
      const r = await fetch(`${API}/api/admin/trips`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: 'ULC Picnic 2026',
          origin: 'University Law College, Bhubaneswar',
          destination: 'Jahania',
        }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const t = await r.json()
      saveTripState(t)
    } catch (e) {
      setError('Could not create trip. Check backend, database and admin key. ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  async function startTrip() {
    if (!trip) return
    setError('')
    try {
      const r = await fetch(`${API}/api/admin/trips/${trip.id}/start`, { method: 'POST', headers })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const t = await r.json()
      saveTripState(t)
      startGps(t.id)
    } catch (e) {
      setError(e.message)
    }
  }

  async function stopTrip() {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
    watchRef.current = null
    if (!trip) return
    const r = await fetch(`${API}/api/admin/trips/${trip.id}/stop`, { method: 'POST', headers })
    if (r.ok) {
      const t = await r.json()
      saveTripState(t)
      setGpsStatus('Tracking stopped')
    }
  }

  function resetTrip() {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
    watchRef.current = null
    saveTripState(null)
    setPosition(null)
    setLastUpdated(null)
    setGpsStatus('')
    setError('')
  }

  useEffect(() => {
    if (!token) return
    let active = true
    let inFlight = false
    let pollTimer = null

    async function fetchLatest() {
      if (inFlight) return
      inFlight = true
      try {
        const [tripRes, locRes] = await Promise.all([
          fetch(`${API}/api/public/trips/${encodeURIComponent(token)}`, { cache: 'no-store' }),
          fetch(`${API}/api/public/trips/${encodeURIComponent(token)}/location`, {
            cache: 'no-store',
          }),
        ])
        if (!tripRes.ok) throw new Error('Invalid tracking link')
        const [tripData, locData] = await Promise.all([
          tripRes.json(),
          locRes.ok ? parseJsonSafe(locRes) : null,
        ])
        if (!active) return
        setTrip(tripData)
        setStatus(tripData.status)
        if (locData) {
          setPosition([locData.latitude, locData.longitude])
          if (locData.recordedAt) setLastUpdated(locData.recordedAt)
        }
        setError('')
        return tripData
      } catch (e) {
        if (active) setError(e.message)
        return null
      } finally {
        inFlight = false
      }
    }

    async function init() {
      const tripData = await fetchLatest()
      if (!active || !tripData) return

      if (ENABLE_WS) {
        const wsBase = API || location.origin
        const c = new Client({
          brokerURL: wsBase.replace(/^http/, 'ws') + '/ws',
          reconnectDelay: 5000,
          onConnect: () => {
            c.subscribe(`/topic/trips/${tripData.id}/location`, (msg) => {
              const d = JSON.parse(msg.body)
              setPosition([d.latitude, d.longitude])
              if (d.recordedAt) setLastUpdated(d.recordedAt)
            })
          },
        })
        c.activate()
        clientRef.current = c
      }

      pollTimer = setInterval(fetchLatest, 3000)
    }

    init()
    return () => {
      active = false
      if (pollTimer) clearInterval(pollTimer)
      clientRef.current?.deactivate()
    }
  }, [token])

  useEffect(
    () => () => {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
      clientRef.current?.deactivate()
    },
    []
  )

  const shareUrl = trip ? `${location.origin}/track/${trip.publicToken}` : ''
  const center = position || [20.2961, 85.8245]

  function copyShareUrl() {
    if (!shareUrl) return
    navigator.clipboard.writeText(shareUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <main>
      <header>
        <div className="brand">⚖️ ULC PICNIC 2026</div>
        <div className="sub">University Law College · Live Bus Tracking</div>
      </header>
      {!token && (
        <nav>
          <button className={mode === 'admin' ? 'active' : ''} onClick={() => setMode('admin')}>
            Admin
          </button>
          <button
            className={mode === 'participant' ? 'active' : ''}
            onClick={() => setMode('participant')}
          >
            Participant preview
          </button>
        </nav>
      )}
      {error && <div className="error">{error}</div>}
      {token ? (
        <section className="panel">
          <h1>{trip?.title || 'Picnic Bus Tracking'}</h1>
          <p>{trip ? `${trip.origin} → ${trip.destination}` : 'Loading trip details…'}</p>
          <Status status={status} />
          <Map position={position} center={center} />
          <p className="muted">
            {position
              ? `Latest GPS: ${position[0].toFixed(5)}, ${position[1].toFixed(5)}${
                  lastUpdated ? ` · Updated ${new Date(lastUpdated).toLocaleTimeString()}` : ''
                }`
              : status === 'LIVE'
                ? 'Trip is LIVE — waiting for the admin device to send its first GPS coordinate…'
                : 'Waiting for the bus GPS location…'}
          </p>
          <p className="muted">
            Keep this page open for live updates. Location may be delayed by network or phone settings.
          </p>
        </section>
      ) : mode === 'admin' ? (
        <section className="panel">
          <h1>Admin control room</h1>
          <p className="muted">Create the trip, then start GPS sharing from this phone.</p>
          {!ENV_ADMIN_KEY && (
            <div className="field">
              <label htmlFor="admin-key-input">Admin key</label>
              <input
                id="admin-key-input"
                type="password"
                placeholder="Enter admin key"
                value={adminKey}
                onChange={(e) => updateAdminKey(e.target.value)}
              />
            </div>
          )}
          {!trip ? (
            <button disabled={busy} onClick={createTrip}>
              {busy ? 'Creating…' : 'Create ULC → Jahania trip'}
            </button>
          ) : (
            <>
              <div className="trip">
                <b>{trip.title}</b>
                <span>
                  {trip.origin} → {trip.destination}
                </span>
                <Status status={status} />
              </div>
              <div className="actions">
                <button disabled={status === 'LIVE'} onClick={startTrip}>
                  Start GPS tracking
                </button>
                {status === 'LIVE' && (
                  <button className="secondary" onClick={() => startGps(trip.id)}>
                    Send GPS now
                  </button>
                )}
                <button className="secondary" disabled={status !== 'LIVE'} onClick={stopTrip}>
                  Stop tracking
                </button>
                <button className="secondary" onClick={resetTrip}>
                  New trip
                </button>
              </div>
              {shareUrl && (
                <div className="share">
                  <b>Participant link</b>
                  <input readOnly value={shareUrl} />
                  <button className="secondary" onClick={copyShareUrl}>
                    {copied ? 'Copied!' : 'Copy link'}
                  </button>
                  <small>Send this link to picnic participants.</small>
                </div>
              )}
              <Map position={position} center={center} />
              <p className="muted">
                {position
                  ? `Your GPS: ${position[0].toFixed(5)}, ${position[1].toFixed(5)}${
                      gpsStatus ? ` · ${gpsStatus}` : ''
                    }`
                  : gpsStatus || 'GPS location will appear after tracking starts.'}
              </p>
            </>
          )}
        </section>
      ) : (
        <section className="panel">
          <h1>Participant view preview</h1>
          <p>After creating a trip, open its participant link on another device.</p>
        </section>
      )}
      <footer>ULC Picnic · Live location is shared by the authorized trip admin.</footer>
    </main>
  )
}

function Status({ status }) {
  return (
    <span className={'status ' + (status === 'LIVE' ? 'live' : '')}>
      {status === 'LIVE' ? '● LIVE' : status || 'Loading'}
    </span>
  )
}

function RecenterMap({ center, hasPosition }) {
  const map = useMap()
  useEffect(() => {
    map.setView(center, hasPosition ? 14 : 12, { animate: true })
  }, [map, center[0], center[1], hasPosition])
  return null
}

function Map({ position, center }) {
  return (
    <div className="map">
      <MapContainer center={center} zoom={position ? 14 : 12} scrollWheelZoom>
        <RecenterMap center={center} hasPosition={Boolean(position)} />
        <TileLayer
          attribution="&copy; OpenStreetMap contributors"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {position && (
          <Marker position={position} icon={busIcon}>
            <Popup>ULC Picnic Bus</Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  )
}
