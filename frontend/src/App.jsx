import React, { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet'
import L from 'leaflet'
import { Client } from '@stomp/stompjs'

const API = (
  import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? 'http://localhost:8080' : '')
).replace(/\/$/, '')
const ENABLE_WS = import.meta.env.VITE_ENABLE_WS === 'true'
const ENV_ADMIN_KEY = import.meta.env.VITE_ADMIN_KEY || ''
const TRIP_STORAGE_KEY = 'ulc_active_trip'
const VIEWER_ID_KEY = 'ulc_viewer_id'
const VIEWER_NAME_KEY = 'ulc_viewer_name'
const ROUTE_STOPS = [
  'ULC Campus',
  'Vani Vihar',
  'Rasulgarh',
  'Kalpana Square',
  'Pipili Flyover',
  'Nimapada',
  'Astaranga',
  'Jahania',
]
const PICNIC_MEMBERS = [
  'Om',
  'Rabi Meher',
  'Sugyan',
  'Krishna',
  'Jyoti',
  'Ansuman Dhal',
  'Kapil',
  'Smruti Ranjan',
  'Pragyan Gamango',
  'Nigam Panda',
  'Diamond',
  'Archita',
  'Arpita',
  'Bishnupriya Maharana',
  'Shakuntala',
  'Smrutirekha',
  'Seemarani',
  'Tickechan',
  'Chandan Kumar',
  'Subhashree',
  'Smita Sahukar',
  'Rahul Sharma',
]
const PICNIC_FUND_SUMMARY = {
  totalCollection: '₹19,800',
  expensesTillNow: '₹3,000',
  expensesDetail: 'Traveller booking payment',
}
const DEFAULT_FALLBACK_MEMBERS = PICNIC_MEMBERS.map((name, idx) => ({
  id: `member-${idx + 1}`,
  studentName: name,
  pickupPoint: 'ULC Campus',
  status: 'WAITING',
  boardedAt: null,
}))
const EXPENSE_CATEGORIES = [
  { name: 'Transport', color: '#6e1123' },
  { name: 'Food & Refreshments', color: '#d4a23a' },
  { name: 'Tickets & Entry', color: '#0f2342' },
  { name: 'Supplies & Misc', color: '#146c37' },
  { name: 'Other', color: '#6b7280' },
]
const DEFAULT_FINANCE_STATE = {
  budget: {
    totalCollection: 19800,
    targetBudget: 19800,
    memberCount: 22,
    updatedAt: null,
  },
  expenses: [
    {
      id: 'default-1',
      title: 'Traveller booking payment',
      category: 'Transport',
      amount: 3000,
      status: 'PAID',
      spentAt: null,
    },
  ],
  memberNames: PICNIC_MEMBERS.map((name, idx) => ({
    id: `member-${idx + 1}`,
    name,
    foodPreference: 'UNSET',
    addedAt: null,
  })),
  foodSummary: {
    vegCount: 0,
    nonVegCount: 0,
    unsetCount: PICNIC_MEMBERS.length,
  },
  totals: {
    totalCollection: 19800,
    targetBudget: 19800,
    totalExpenses: 3000,
    paidExpenses: 3000,
    remainingFromCollection: 16800,
    remainingBudget: 16800,
    budgetUsedPct: 15.2,
  },
}

function formatInr(amount) {
  const n = Math.round(Number(amount) || 0)
  const abs = Math.abs(n).toLocaleString('en-IN')
  return n < 0 ? `-₹${abs}` : `₹${abs}`
}

function formatDateLabel(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
const JAHANIA_COORDS = [19.9794, 86.2693]
const DEFAULT_CENTER = [20.2961, 85.8245]

function getOrCreateViewerId() {
  try {
    let id = localStorage.getItem(VIEWER_ID_KEY)
    if (!id) {
      id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : 'v_' + Math.random().toString(36).slice(2) + Date.now().toString(36)
      localStorage.setItem(VIEWER_ID_KEY, id)
    }
    return id
  } catch {
    return 'v_' + Math.random().toString(36).slice(2)
  }
}

function getSavedViewerName() {
  try {
    return localStorage.getItem(VIEWER_NAME_KEY) || ''
  } catch {
    return ''
  }
}

const destinationIcon = L.divIcon({
  className: 'dest-marker-wrap',
  iconSize: [32, 32],
  iconAnchor: [16, 16],
  popupAnchor: [0, -16],
  html: '<div class="dest-badge" title="Destination">🏁</div>',
})

function haversineMeters(from, to) {
  if (!from || !to) return null
  const R = 6371000
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(to[0] - from[0])
  const dLon = toRad(to[1] - from[1])
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from[0])) * Math.cos(toRad(to[0])) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function formatDistance(meters) {
  if (meters == null) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

function formatDuration(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  const totalMin = Math.max(1, Math.round(seconds / 60))
  const hrs = Math.floor(totalMin / 60)
  const mins = totalMin % 60
  if (hrs === 0) return `${mins} min`
  if (mins === 0) return `${hrs} hr`
  return `${hrs} hr ${mins} min`
}

const BUS_SVG = `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
  <rect x="4" y="3" width="16" height="14" rx="3.2" fill="#f5c542" stroke="#fff8e7" stroke-width="1.2"/>
  <rect x="6" y="5.5" width="12" height="5.5" rx="1.2" fill="#0f2342"/>
  <circle cx="7.5" cy="14" r="1.2" fill="#6e1123"/>
  <circle cx="16.5" cy="14" r="1.2" fill="#6e1123"/>
  <rect x="6" y="17" width="3" height="2.4" rx="1" fill="#fff8e7"/>
  <rect x="15" y="17" width="3" height="2.4" rx="1" fill="#fff8e7"/>
</svg>`

function computeTrailHeading(trail) {
  if (!Array.isArray(trail) || trail.length < 2) return null
  const curr = trail[trail.length - 1]
  for (let i = trail.length - 2; i >= 0; i--) {
    const prev = trail[i]
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) >= 0.0001) {
      const toRad = (deg) => (deg * Math.PI) / 180
      const lat1 = toRad(prev[0])
      const lat2 = toRad(curr[0])
      const dLon = toRad(curr[1] - prev[1])
      const y = Math.sin(dLon) * Math.cos(lat2)
      const x =
        Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
      return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    }
  }
  return null
}

function createBusNavigationIcon(isLive, headingDeg) {
  const arrowHtml =
    headingDeg != null
      ? `<div class="bus-nav-arrow" style="transform:rotate(${Math.round(headingDeg)}deg)"></div>`
      : ''
  const haloHtml = isLive ? '<div class="bus-halo"></div>' : ''
  return L.divIcon({
    className: 'bus-marker-wrap',
    iconSize: [56, 56],
    iconAnchor: [28, 28],
    popupAnchor: [0, -24],
    html: `<div class="bus-marker">${haloHtml}${arrowHtml}<div class="bus-badge">${BUS_SVG}</div></div>`,
  })
}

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

function formatAgo(isoTime, nowMs) {
  if (!isoTime) return ''
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(isoTime).getTime()) / 1000))
  if (diffSec < 3) return 'Just now'
  if (diffSec < 60) return `${diffSec}s ago`
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return `${mins}m ago`
  return `${Math.floor(mins / 60)}h ago`
}

const FOOD_FREEZE_AT_MS = Date.parse('2026-12-11T18:30:00.000Z') // 12:00 AM IST tonight

function isMemberFoodLockedFront(member, foodPolicy, nowMs = Date.now()) {
  if (member?.foodLocked) return true
  const pref = member?.foodPreference
  const hasChoice = pref === 'VEG' || pref === 'NON_VEG'
  const pastFreeze = Boolean(foodPolicy?.freezePassed) || nowMs >= FOOD_FREEZE_AT_MS
  return hasChoice && pastFreeze
}

function formatFoodLabel(pref) {
  if (pref === 'VEG') return '🥗 Veg'
  if (pref === 'NON_VEG') return '🍗 Non-Veg'
  return 'Not chosen'
}

function foodBadgeClass(pref) {
  if (pref === 'VEG') return 'veg'
  if (pref === 'NON_VEG') return 'nonveg'
  return 'unset'
}

export default function App() {
  const isFoodRoute = location.pathname === '/food' || location.pathname.startsWith('/food/')
  const token = location.pathname.startsWith('/track/') ? location.pathname.split('/')[2] : null
  const [mode, setMode] = useState(isFoodRoute ? 'food' : token ? 'participant' : 'admin')
  const [tokenTab, setTokenTab] = useState('live')
  const [adminKey, setAdminKey] = useState(
    () => ENV_ADMIN_KEY || sessionStorage.getItem('ulc_admin_key') || ''
  )
  const [adminUnlocked, setAdminUnlocked] = useState(Boolean(ENV_ADMIN_KEY))
  const [adminPasswordDraft, setAdminPasswordDraft] = useState('')
  const [showAdminPassword, setShowAdminPassword] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [trip, setTrip] = useState(() => loadSavedTrip(Boolean(token)))
  const [previewTrip, setPreviewTrip] = useState(null)
  const [previewUnavailable, setPreviewUnavailable] = useState(false)
  const [position, setPosition] = useState(null)
  const [trail, setTrail] = useState([])
  const [speedKph, setSpeedKph] = useState(null)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [followBus, setFollowBus] = useState(true)
  const [isSharing, setIsSharing] = useState(false)
  const [wakeLockActive, setWakeLockActive] = useState(false)
  const [gpsStatus, setGpsStatus] = useState('')
  const [status, setStatus] = useState(() => loadSavedTrip(Boolean(token))?.status || 'Not started')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copiedBg, setCopiedBg] = useState(false)
  const [bgApp, setBgApp] = useState('traccar')
  const [viewerId] = useState(() => getOrCreateViewerId())
  const [viewerName, setViewerName] = useState(() => getSavedViewerName())
  const [viewerDraft, setViewerDraft] = useState(() => getSavedViewerName())
  const [viewersInfo, setViewersInfo] = useState({ total: 0, activeCount: 0, viewers: [] })
  const [messages, setMessages] = useState([])
  const [attendance, setAttendance] = useState([])
  const [msgDraft, setMsgDraft] = useState('')
  const [msgSending, setMsgSending] = useState(false)
  const msgSendingRef = useRef(false)
  const [attNameDraft, setAttNameDraft] = useState('')
  const [attStopDraft, setAttStopDraft] = useState('ULC Campus')
  const [attStatusDraft, setAttStatusDraft] = useState('WAITING')
  const [attSending, setAttSending] = useState(false)
  const attSendingRef = useRef(false)
  const [attBusyId, setAttBusyId] = useState(null)
  const skipLatestSyncRef = useRef(false)
  const [finance, setFinance] = useState(DEFAULT_FINANCE_STATE)
  const [budgetCollectionDraft, setBudgetCollectionDraft] = useState('19800')
  const [budgetTargetDraft, setBudgetTargetDraft] = useState('19800')
  const [budgetMembersDraft, setBudgetMembersDraft] = useState('22')
  const budgetDirtyRef = useRef(false)
  const [expTitleDraft, setExpTitleDraft] = useState('')
  const [expCategoryDraft, setExpCategoryDraft] = useState('Food & Refreshments')
  const [expAmountDraft, setExpAmountDraft] = useState('')
  const [expStatusDraft, setExpStatusDraft] = useState('PAID')
  const [memberNameDraft, setMemberNameDraft] = useState('')
  const [memberFeeDraft, setMemberFeeDraft] = useState('900')
  const [memberFoodDraft, setMemberFoodDraft] = useState('UNSET')
  const [copiedFood, setCopiedFood] = useState(false)
  const [financeBusy, setFinanceBusy] = useState(false)
  const financeBusyRef = useRef(false)
  const [overrideToken, setOverrideToken] = useState(null)
  const [newerLiveAvailable, setNewerLiveAvailable] = useState(false)

  const watchRef = useRef(null)
  const heartbeatRef = useRef(null)
  const wakeLockRef = useRef(null)
  const lastSentAtRef = useRef(0)
  const clientRef = useRef(null)
  const refreshParticipantRef = useRef(null)
  const lastRoutedRef = useRef({ point: null, at: 0 })
  const [roadRoute, setRoadRoute] = useState(null)

  const headers = { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey }

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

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

  async function acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockRef.current) {
        wakeLockRef.current = await navigator.wakeLock.request('screen')
        setWakeLockActive(true)
        wakeLockRef.current.addEventListener('release', () => {
          wakeLockRef.current = null
          setWakeLockActive(false)
        })
      }
    } catch {
      setWakeLockActive(false)
    }
  }

  function stopWatchers() {
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current)
      watchRef.current = null
    }
    if (heartbeatRef.current !== null) {
      clearInterval(heartbeatRef.current)
      heartbeatRef.current = null
    }
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {})
      wakeLockRef.current = null
    }
    setWakeLockActive(false)
    setIsSharing(false)
  }

  async function uploadPosition(tripId, coords) {
    const loc = {
      latitude: coords.latitude,
      longitude: coords.longitude,
      speedKph: coords.speed == null ? null : coords.speed * 3.6,
    }
    const nextPoint = [loc.latitude, loc.longitude]
    setPosition(nextPoint)
    setSpeedKph(loc.speedKph)
    setTrail((prev) => {
      const last = prev[prev.length - 1]
      if (last && last[0] === nextPoint[0] && last[1] === nextPoint[1]) return prev
      return [...prev.slice(-199), nextPoint]
    })
    try {
      const r = await fetch(`${API}/api/admin/trips/${tripId}/location`, {
        method: 'POST',
        headers,
        body: JSON.stringify(loc),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const saved = await r.json()
      const ts = saved?.recordedAt || new Date().toISOString()
      lastSentAtRef.current = Date.now()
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
        maximumAge: highAccuracy ? 5000 : 30000,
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
    if (heartbeatRef.current !== null) clearInterval(heartbeatRef.current)

    setIsSharing(true)
    acquireWakeLock()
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
        maximumAge: highAccuracy ? 2000 : 10000,
        timeout: 15000,
      }
    )

    // Keep sending heartbeats every 5s even if the bus stops at traffic or watchPosition throttles
    heartbeatRef.current = setInterval(() => {
      if (Date.now() - lastSentAtRef.current >= 5000) {
        requestSingleFix(tripId, highAccuracy)
      }
    }, 5000)
  }

  async function createTrip() {
    setBusy(true)
    setError('')
    skipLatestSyncRef.current = false
    try {
      const r = await fetch(`${API}/api/admin/trips`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: "1st Year Advocates' Picnic 2026",
          origin: 'University Law College, Bhubaneswar',
          destination: 'Jahania',
        }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const t = await r.json()
      saveTripState(t)
      setTrail([])
      setPosition(null)
    } catch (e) {
      setError('Could not create trip. Check backend, database and admin key. ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  async function startTrip(useBrowserGps = true) {
    if (!trip) return
    setError('')
    try {
      const r = await fetch(`${API}/api/admin/trips/${trip.id}/start`, { method: 'POST', headers })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const t = await r.json()
      saveTripState(t)
      if (useBrowserGps) {
        startGps(t.id)
      } else {
        setGpsStatus('Trip is LIVE — waiting for Traccar / OwnTracks updates…')
      }
    } catch (e) {
      setError(e.message)
    }
  }

  async function stopTrip() {
    stopWatchers()
    if (!trip) return
    const r = await fetch(`${API}/api/admin/trips/${trip.id}/stop`, { method: 'POST', headers })
    if (r.ok) {
      const t = await r.json()
      saveTripState(t)
      setGpsStatus('Tracking stopped')
    }
  }

  function resetTrip() {
    stopWatchers()
    skipLatestSyncRef.current = true
    saveTripState(null)
    setPosition(null)
    setTrail([])
    setSpeedKph(null)
    setLastUpdated(null)
    setGpsStatus('')
    setError('')
  }

  const activeToken =
    overrideToken ||
    token ||
    (mode === 'participant' ? (trip?.status === 'LIVE' ? trip.publicToken : 'active') : null)
  const requiresViewerName = Boolean(token || mode === 'participant')

  useEffect(() => {
    if (!activeToken) return
    if (requiresViewerName && !viewerName) return
    let active = true
    let inFlight = false
    let pollTimer = null
    let currentIntervalMs = 2000

    function applyLocation(locData, trailData) {
      if (Array.isArray(trailData)) {
        setTrail(trailData.map((pt) => [pt.latitude, pt.longitude]))
      } else if (locData) {
        const pt = [locData.latitude, locData.longitude]
        setTrail((prev) => {
          const last = prev[prev.length - 1]
          if (last && last[0] === pt[0] && last[1] === pt[1]) return prev
          return [...prev.slice(-199), pt]
        })
      }
      if (locData) {
        setPosition([locData.latitude, locData.longitude])
        setSpeedKph(locData.speedKph ?? null)
        if (locData.recordedAt) setLastUpdated(locData.recordedAt)
      }
    }

    async function fetchLatest() {
      if (inFlight || document.visibilityState === 'hidden') return null
      inFlight = true
      try {
        const encoded = encodeURIComponent(activeToken)
        const viewerQuery = viewerName
          ? `?viewerId=${encodeURIComponent(viewerId)}&viewerName=${encodeURIComponent(viewerName)}`
          : ''
        const liveRes = await fetch(`${API}/api/public/trips/${encoded}/live${viewerQuery}`, {
          cache: 'no-store',
        })

        let tripData
        let locData
        let trailData = null
        let hasNewerLive = false

        if (liveRes.ok) {
          const data = await liveRes.json()
          tripData = data.trip
          locData = data.location
          trailData = data.trail
          hasNewerLive = Boolean(data.newerLiveAvailable)
          if (Array.isArray(data.messages)) setMessages(data.messages)
          if (Array.isArray(data.attendance)) setAttendance(data.attendance)
        } else if (liveRes.status === 404 && activeToken !== 'active') {
          // Fallback for Spring Boot backend that doesn't implement /live
          const [tripRes, locRes] = await Promise.all([
            fetch(`${API}/api/public/trips/${encoded}`, { cache: 'no-store' }),
            fetch(`${API}/api/public/trips/${encoded}/location`, { cache: 'no-store' }),
          ])
          if (!tripRes.ok) throw new Error('Invalid tracking link')
          tripData = await tripRes.json()
          locData = locRes.ok ? await parseJsonSafe(locRes) : null
        } else if (liveRes.status === 404 && activeToken === 'active') {
          try {
            const msgRes = await fetch(`${API}/api/public/messages`, { cache: 'no-store' })
            if (msgRes.ok && active) {
              const msgData = await msgRes.json()
              if (Array.isArray(msgData.messages)) setMessages(msgData.messages)
            }
          } catch {}
          if (active) {
            setPreviewTrip(null)
            setPreviewUnavailable(true)
            setNewerLiveAvailable(false)
            setError('')
          }
          return null
        } else {
          throw new Error(readErrorMessage(liveRes, await liveRes.text()))
        }

        if (!active) return null
        if (token && !overrideToken) {
          setTrip(tripData)
        } else {
          setPreviewTrip(tripData)
          setPreviewUnavailable(false)
        }
        setNewerLiveAvailable(hasNewerLive)
        setStatus(tripData.status)
        applyLocation(locData, trailData)
        setError('')

        const desiredMs = tripData.status === 'LIVE' ? 2000 : 3000
        if (desiredMs !== currentIntervalMs) {
          currentIntervalMs = desiredMs
          if (pollTimer) clearInterval(pollTimer)
          pollTimer = setInterval(fetchLatest, currentIntervalMs)
        }
        return tripData
      } catch (e) {
        if (active) setError(e.message)
        return null
      } finally {
        inFlight = false
      }
    }

    refreshParticipantRef.current = fetchLatest

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        fetchLatest()
      }
    }

    async function init() {
      const tripData = await fetchLatest()
      if (!active) return

      if (tripData && ENABLE_WS) {
        const wsBase = API || location.origin
        const c = new Client({
          brokerURL: wsBase.replace(/^http/, 'ws') + '/ws',
          reconnectDelay: 5000,
          onConnect: () => {
            c.subscribe(`/topic/trips/${tripData.id}/location`, (msg) => {
              const d = JSON.parse(msg.body)
              applyLocation(d, null)
            })
          },
        })
        c.activate()
        clientRef.current = c
      }

      currentIntervalMs = tripData?.status === 'LIVE' ? 2000 : 3000
      pollTimer = setInterval(fetchLatest, currentIntervalMs)
      document.addEventListener('visibilitychange', handleVisibility)
      window.addEventListener('focus', handleVisibility)
      window.addEventListener('pageshow', handleVisibility)
    }

    init()
    return () => {
      active = false
      refreshParticipantRef.current = null
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleVisibility)
      window.removeEventListener('pageshow', handleVisibility)
      if (pollTimer) clearInterval(pollTimer)
      clientRef.current?.deactivate()
    }
  }, [activeToken, overrideToken, requiresViewerName, token, viewerId, viewerName])

  // Verify any saved session admin key against the backend before unlocking
  useEffect(() => {
    if (token || adminUnlocked || !adminKey) return
    let active = true
    fetch(`${API}/api/admin/auth`, {
      headers: { 'X-Admin-Key': adminKey },
      cache: 'no-store',
    })
      .then((res) => {
        if (!active) return
        if (res.ok) {
          setAdminUnlocked(true)
        } else if (res.status === 401) {
          updateAdminKey('')
          setAdminUnlocked(false)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [token, adminUnlocked, adminKey])

  // Sync Admin control room with the backend's active LIVE trip (or latest trip on unlock)
  useEffect(() => {
    if (token || mode !== 'admin' || !adminUnlocked || !adminKey || isSharing) return
    let active = true
    async function syncActiveAdminTrip() {
      if (document.visibilityState === 'hidden') return
      try {
        const endpoint =
          !trip && !skipLatestSyncRef.current
            ? `${API}/api/admin/trips/latest`
            : `${API}/api/admin/trips/active`
        const res = await fetch(endpoint, {
          headers: { 'X-Admin-Key': adminKey },
          cache: 'no-store',
        })
        if (!res.ok || !active) return
        const activeTrip = await res.json()
        if (
          active &&
          activeTrip &&
          (!trip || activeTrip.id > trip.id || (trip.id === activeTrip.id && trip.status !== activeTrip.status))
        ) {
          saveTripState(activeTrip)
        }
      } catch {
        // Ignore transient sync errors
      }
    }
    syncActiveAdminTrip()
    const id = setInterval(syncActiveAdminTrip, 5000)
    return () => {
      active = false
      clearInterval(id)
    }
  }, [token, mode, adminUnlocked, trip?.id, trip?.status, adminKey, isSharing])

  // Poll viewers, messages, comments, and boarding attendance for Admin control room
  useEffect(() => {
    if (token || !adminUnlocked || !adminKey) {
      setViewersInfo({ total: 0, activeCount: 0, viewers: [] })
      return
    }
    let active = true
    async function pollAdminExtras() {
      if (document.visibilityState === 'hidden') return
      try {
        if (!trip?.id) {
          setViewersInfo({ total: 0, activeCount: 0, viewers: [] })
          const msgRes = await fetch(`${API}/api/public/messages`, { cache: 'no-store' })
          if (msgRes.ok && active) {
            const msgData = await msgRes.json()
            if (Array.isArray(msgData.messages)) setMessages(msgData.messages)
          }
          return
        }
        const [vRes, dRes] = await Promise.all([
          fetch(`${API}/api/admin/trips/${trip.id}/viewers`, {
            headers: { 'X-Admin-Key': adminKey },
            cache: 'no-store',
          }),
          fetch(`${API}/api/admin/trips/${trip.id}/details`, {
            headers: { 'X-Admin-Key': adminKey },
            cache: 'no-store',
          }),
        ])
        if (vRes.ok && active) {
          const data = await vRes.json()
          if (active && Array.isArray(data.viewers)) setViewersInfo(data)
        }
        if (dRes.ok && active) {
          const details = await dRes.json()
          if (active && Array.isArray(details.messages)) setMessages(details.messages)
          if (active && Array.isArray(details.attendance)) setAttendance(details.attendance)
        }
      } catch {
        // Ignore transient admin polling errors
      }
    }
    pollAdminExtras()
    const id = setInterval(pollAdminExtras, 3000)
    const onWake = () => {
      if (document.visibilityState === 'visible') pollAdminExtras()
    }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)
    return () => {
      active = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
    }
  }, [token, mode, adminUnlocked, trip?.id, adminKey])

  useEffect(() => {
    if (token || !trip?.id || !isSharing) return
    function onVisible() {
      if (document.visibilityState === 'visible') {
        acquireWakeLock()
        requestSingleFix(trip.id)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [token, trip?.id, isSharing])

  // Sync incoming background-app (Traccar/OwnTracks) locations on the Admin map too
  useEffect(() => {
    if (token || mode !== 'admin' || !adminUnlocked || !trip?.publicToken || isSharing) return
    let active = true
    async function pollAdminLive() {
      if (document.visibilityState === 'hidden') return
      try {
        const res = await fetch(`${API}/api/public/trips/${encodeURIComponent(trip.publicToken)}/live`, {
          cache: 'no-store',
        })
        if (!res.ok || !active) return
        const data = await res.json()
        if (!active) return
        if (data.trip?.status && data.trip.status !== status) {
          setStatus(data.trip.status)
        }
        if (Array.isArray(data.trail)) {
          setTrail(data.trail.map((pt) => [pt.latitude, pt.longitude]))
        }
        if (data.location) {
          setPosition([data.location.latitude, data.location.longitude])
          setSpeedKph(data.location.speedKph ?? null)
          if (data.location.recordedAt) {
            setLastUpdated(data.location.recordedAt)
            setGpsStatus(
              `Live GPS synced at ${new Date(data.location.recordedAt).toLocaleTimeString()}`
            )
          }
        }
      } catch {
        // Ignore transient admin preview polling errors
      }
    }
    pollAdminLive()
    const id = setInterval(pollAdminLive, 3000)
    return () => {
      active = false
      clearInterval(id)
    }
  }, [token, mode, adminUnlocked, trip?.publicToken, status, isSharing])

  // Load and refresh picnic collection, budget, expenses (and members+fees in Admin)
  useEffect(() => {
    const viewingExpenses =
      (token && (tokenTab === 'expenses' || tokenTab === 'food')) ||
      (!token && (mode === 'expenses' || mode === 'food'))
    const viewingAdmin = !token && mode === 'admin' && adminUnlocked && Boolean(adminKey)
    if (!viewingExpenses && !viewingAdmin) return
    let active = true
    async function loadFinance() {
      if (document.visibilityState === 'hidden') return
      try {
        const res = viewingAdmin
          ? await fetch(`${API}/api/admin/finance`, {
              headers: { 'X-Admin-Key': adminKey },
              cache: 'no-store',
            })
          : await fetch(`${API}/api/public/finance`, { cache: 'no-store' })
        if (!res.ok || !active) return
        const data = await res.json()
        if (!active || !data?.budget) return
        setFinance(data)
        if (!budgetDirtyRef.current) {
          setBudgetCollectionDraft(String(data.budget.totalCollection ?? 19800))
          setBudgetTargetDraft(String(data.budget.targetBudget ?? 19800))
          setBudgetMembersDraft(String(data.budget.memberCount ?? 22))
        }
      } catch {
        // Ignore transient finance fetch errors
      }
    }
    loadFinance()
    const id = setInterval(loadFinance, 5000)
    return () => {
      active = false
      clearInterval(id)
    }
  }, [token, tokenTab, mode, adminUnlocked, adminKey])

  useEffect(
    () => () => {
      stopWatchers()
      clientRef.current?.deactivate()
    },
    []
  )

  const shareUrl = trip ? `${location.origin}/track/${trip.publicToken}` : ''
  const foodShareUrl = `${location.origin}/food`
  const apiOrigin = API || location.origin
  const bgUrl = trip && adminKey
    ? `${apiOrigin}/api/bg/${bgApp}/${trip.id}/${encodeURIComponent(adminKey)}`
    : ''
  const displayTrip = overrideToken ? previewTrip : token ? trip : mode === 'participant' ? previewTrip || trip : trip
  const destCoords = JAHANIA_COORDS
  const destLabel = displayTrip?.destination || 'Jahania'
  const center = position || DEFAULT_CENTER

  useEffect(() => {
    if (!position) {
      setRoadRoute(null)
      lastRoutedRef.current = { point: null, at: 0 }
      return
    }
    const prev = lastRoutedRef.current
    const moved = prev.point ? haversineMeters(prev.point, position) : Infinity
    const elapsed = Date.now() - prev.at
    if (prev.point && moved < 300 && elapsed < 30000) return

    const controller = new AbortController()
    lastRoutedRef.current = { point: position, at: Date.now() }

    fetch(
      `https://router.project-osrm.org/route/v1/driving/${position[1]},${position[0]};${destCoords[1]},${destCoords[0]}?overview=simplified&geometries=geojson`,
      { signal: controller.signal }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const route = data?.routes?.[0]
        if (!route) return
        const coords = Array.isArray(route.geometry?.coordinates)
          ? route.geometry.coordinates.map(([lon, lat]) => [lat, lon])
          : null
        setRoadRoute({
          distanceMeters: route.distance,
          durationSeconds: route.duration,
          routeLine: coords,
          isRoad: true,
        })
      })
      .catch(() => {})

    return () => controller.abort()
  }, [position?.[0], position?.[1], destCoords[0], destCoords[1]])

  const straightMeters = position ? haversineMeters(position, destCoords) : null
  const routeEstimate = roadRoute || {
    distanceMeters: straightMeters != null ? straightMeters * 1.25 : null,
    durationSeconds: null,
    routeLine: null,
    isRoad: false,
  }
  const stale =
    status === 'LIVE' &&
    lastUpdated &&
    nowMs - new Date(lastUpdated).getTime() > 30000

  function copyShareUrl() {
    if (!shareUrl) return
    navigator.clipboard.writeText(shareUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function unlockAdmin(e) {
    e.preventDefault()
    if (!adminPasswordDraft) return
    setAuthBusy(true)
    setError('')
    try {
      const r = await fetch(`${API}/api/admin/auth`, {
        headers: { 'X-Admin-Key': adminPasswordDraft },
        cache: 'no-store',
      })
      if (!r.ok) {
        throw new Error(readErrorMessage(r, await r.text()))
      }
      updateAdminKey(adminPasswordDraft)
      setAdminPasswordDraft('')
      setAdminUnlocked(true)
    } catch (err) {
      setError(err.message || 'Invalid admin password')
    } finally {
      setAuthBusy(false)
    }
  }

  function lockAdmin() {
    stopWatchers()
    updateAdminKey('')
    setAdminPasswordDraft('')
    setShowAdminPassword(false)
    setAdminUnlocked(false)
    setError('')
  }

  function copyBgUrl() {
    if (!bgUrl) return
    navigator.clipboard.writeText(bgUrl)
    setCopiedBg(true)
    setTimeout(() => setCopiedBg(false), 2000)
  }

  function copyFoodUrl() {
    navigator.clipboard.writeText(foodShareUrl)
    setCopiedFood(true)
    setTimeout(() => setCopiedFood(false), 2000)
  }

  function openFoodPage() {
    if (token) {
      setTokenTab('food')
    } else {
      setMode('food')
    }
    setError('')
  }

  async function postAdminMessage(e) {
    e.preventDefault()
    const body = msgDraft.trim()
    if (!body || msgSendingRef.current) return
    msgSendingRef.current = true
    setMsgSending(true)
    try {
      const endpoint = trip?.id
        ? `${API}/api/admin/trips/${trip.id}/messages`
        : `${API}/api/admin/messages`
      const r = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ body, authorName: 'Trip Admin' }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const created = await r.json()
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]))
      setMsgDraft('')
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      msgSendingRef.current = false
      setMsgSending(false)
    }
  }

  async function deleteMessage(msgId) {
    try {
      const r = await fetch(`${API}/api/admin/messages/${msgId}/delete`, {
        method: 'POST',
        headers,
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      setMessages((prev) => prev.filter((m) => m.id !== msgId))
    } catch (err) {
      setError(err.message)
    }
  }

  async function postParticipantComment(text) {
    const targetToken = activeToken || displayTrip?.publicToken
    const body = text.trim()
    if (!viewerName || !body) return false
    try {
      let r = null
      if (targetToken && targetToken !== 'active') {
        r = await fetch(
          `${API}/api/public/trips/${encodeURIComponent(targetToken)}/messages`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ authorName: viewerName, body }),
          }
        )
      }
      if (!r || r.status === 404) {
        r = await fetch(`${API}/api/public/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ authorName: viewerName, body }),
        })
      }
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const created = await r.json()
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]))
      setError('')
      return true
    } catch (err) {
      setError(err.message)
      return false
    }
  }

  async function addAttendance(e) {
    e.preventDefault()
    const studentName = attNameDraft.trim()
    const pickupPoint = attStopDraft.trim()
    if (!trip?.id || !studentName || !pickupPoint || attSendingRef.current) return
    attSendingRef.current = true
    setAttSending(true)
    try {
      const r = await fetch(`${API}/api/admin/trips/${trip.id}/attendance`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ studentName, pickupPoint, status: attStatusDraft }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const created = await r.json()
      setAttendance((prev) => (prev.some((a) => a.id === created.id) ? prev : [...prev, created]))
      setAttNameDraft('')
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      attSendingRef.current = false
      setAttSending(false)
    }
  }

  async function toggleAttendance(attId) {
    if (!trip?.id || attBusyId === attId) return
    setAttBusyId(attId)
    try {
      const r = await fetch(`${API}/api/admin/trips/${trip.id}/attendance/${attId}/toggle`, {
        method: 'POST',
        headers,
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const updated = await r.json()
      setAttendance((prev) => prev.map((a) => (a.id === attId ? updated : a)))
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setAttBusyId((prev) => (prev === attId ? null : prev))
    }
  }

  async function markAllAttendance(nextStatus) {
    if (!trip?.id || attSendingRef.current) return
    attSendingRef.current = true
    setAttSending(true)
    try {
      const r = await fetch(`${API}/api/admin/trips/${trip.id}/attendance/mark-all`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      if (Array.isArray(data.attendance)) setAttendance(data.attendance)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      attSendingRef.current = false
      setAttSending(false)
    }
  }

  async function deleteAttendance(attId) {
    if (!trip?.id || attBusyId === attId) return
    setAttBusyId(attId)
    try {
      const r = await fetch(`${API}/api/admin/trips/${trip.id}/attendance/${attId}/delete`, {
        method: 'POST',
        headers,
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      setAttendance((prev) => prev.filter((a) => a.id !== attId))
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setAttBusyId((prev) => (prev === attId ? null : prev))
    }
  }

  async function saveBudget(e) {
    e.preventDefault()
    if (financeBusyRef.current) return
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/admin/finance/budget`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          totalCollection: Number(budgetCollectionDraft),
          targetBudget: Number(budgetTargetDraft),
          memberCount: Number(budgetMembersDraft),
        }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const updated = await r.json()
      setFinance(updated)
      budgetDirtyRef.current = false
      setBudgetCollectionDraft(String(updated.budget.totalCollection))
      setBudgetTargetDraft(String(updated.budget.targetBudget))
      setBudgetMembersDraft(String(updated.budget.memberCount))
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  async function addExpense(e) {
    e.preventDefault()
    const title = expTitleDraft.trim()
    const amount = Number(expAmountDraft)
    if (!title || !Number.isFinite(amount) || amount <= 0 || financeBusyRef.current) return
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/admin/finance/expenses`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title,
          category: expCategoryDraft,
          amount,
          status: expStatusDraft,
        }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      if (data.finance) setFinance(data.finance)
      setExpTitleDraft('')
      setExpAmountDraft('')
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  async function deleteExpense(expId) {
    if (financeBusyRef.current) return
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/admin/finance/expenses/${expId}/delete`, {
        method: 'POST',
        headers,
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      if (data.finance) setFinance(data.finance)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  function applyUpdatedFinance(nextFinance) {
    if (!nextFinance) return
    setFinance(nextFinance)
    budgetDirtyRef.current = false
    if (nextFinance.budget) {
      setBudgetCollectionDraft(String(nextFinance.budget.totalCollection))
      setBudgetTargetDraft(String(nextFinance.budget.targetBudget))
      setBudgetMembersDraft(String(nextFinance.budget.memberCount))
    }
  }

  async function refreshCurrentTripDetails() {
    if (!trip?.id || !adminKey) return
    try {
      const dRes = await fetch(`${API}/api/admin/trips/${trip.id}/details`, {
        headers: { 'X-Admin-Key': adminKey },
        cache: 'no-store',
      })
      if (!dRes.ok) return
      const details = await dRes.json()
      if (Array.isArray(details.attendance)) setAttendance(details.attendance)
    } catch {}
  }

  async function addFinanceMember(e) {
    e.preventDefault()
    const name = memberNameDraft.trim()
    const feeAmount = memberFeeDraft === '' ? 0 : Number(memberFeeDraft)
    if (!name || !Number.isFinite(feeAmount) || feeAmount < 0 || financeBusyRef.current) return
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/admin/finance/members`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name, feeAmount, foodPreference: memberFoodDraft }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      applyUpdatedFinance(data.finance)
      setMemberNameDraft('')
      setMemberFeeDraft('900')
      setMemberFoodDraft('UNSET')
      setError('')
      await refreshCurrentTripDetails()
    } catch (err) {
      setError(err.message)
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  async function updateMemberFee(memberId, rawFee) {
    const feeAmount = Number(rawFee)
    if (!Number.isFinite(feeAmount) || feeAmount < 0 || financeBusyRef.current) return
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/admin/finance/members/${memberId}/fee`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ feeAmount }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      applyUpdatedFinance(data.finance)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  async function deleteFinanceMember(memberId) {
    if (financeBusyRef.current) return
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/admin/finance/members/${memberId}/delete`, {
        method: 'POST',
        headers,
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      applyUpdatedFinance(data.finance)
      setError('')
      await refreshCurrentTripDetails()
    } catch (err) {
      setError(err.message)
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  async function adminUpdateMemberFood(memberId, foodPreference) {
    if (financeBusyRef.current) return
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/admin/finance/members/${memberId}/food`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ foodPreference }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      applyUpdatedFinance(data.finance)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  async function publicUpdateMemberFood(memberId, foodPreference) {
    if (financeBusyRef.current) return false
    financeBusyRef.current = true
    setFinanceBusy(true)
    try {
      const r = await fetch(`${API}/api/public/members/${memberId}/food`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ foodPreference }),
      })
      if (!r.ok) throw new Error(readErrorMessage(r, await r.text()))
      const data = await r.json()
      if (data.finance) setFinance(data.finance)
      setError('')
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      financeBusyRef.current = false
      setFinanceBusy(false)
    }
  }

  return (
    <>
      <div className="page-bg" aria-hidden="true" />
      <main>
        <header className="hero">
          <div className="hero-bar">
            <div className="hero-title">
              <div className="eyebrow">Utkal University · University Law College</div>
              <div className="brand">⚖️ 1st Year Advocates&apos; Picnic 2026</div>
              <div className="sub">Live Bus Tracking · Stay connected with the convoy</div>
            </div>
            <span className="route-badge">ULC → Jahania</span>
          </div>
          <div className="gingham-strip" />
        </header>
      {token ? (
        <nav>
          <button
            className={tokenTab === 'live' ? 'active' : ''}
            onClick={() => {
              setTokenTab('live')
              setError('')
            }}
          >
            Live Bus
          </button>
          <button
            className={tokenTab === 'expenses' ? 'active' : ''}
            onClick={() => {
              setTokenTab('expenses')
              setError('')
            }}
          >
            Collection &amp; Members
          </button>
          <button
            className={tokenTab === 'food' ? 'active' : ''}
            onClick={openFoodPage}
          >
            Veg / Non-Veg
          </button>
        </nav>
      ) : (
        <nav>
          {isFoodRoute && (
            <button
              className="secondary"
              onClick={() => {
                history.replaceState(null, '', '/')
                setMode('participant')
                setError('')
              }}
            >
              ← Live Tracker
            </button>
          )}
          {!isFoodRoute && (
            <>
              <button
                className={mode === 'admin' ? 'active' : ''}
                onClick={() => {
                  setMode('admin')
                  setError('')
                }}
              >
                Admin
              </button>
              <button
                className={mode === 'participant' ? 'active' : ''}
                onClick={() => {
                  setMode('participant')
                  setError('')
                }}
              >
                Participant preview
              </button>
            </>
          )}
          <button
            className={mode === 'expenses' ? 'active' : ''}
            onClick={() => {
              setMode('expenses')
              setError('')
            }}
          >
            Collection &amp; Members
          </button>
          <button
            className={mode === 'food' ? 'active' : ''}
            onClick={openFoodPage}
          >
            Veg / Non-Veg
          </button>
        </nav>
      )}
      {error && <div className="error">{error}</div>}
      {token ? (
        tokenTab === 'food' ? (
          <FoodChoicePanel
            finance={finance}
            nowMs={nowMs}
            foodShareUrl={foodShareUrl}
            copiedFood={copiedFood}
            onCopyFoodUrl={copyFoodUrl}
            onSubmitFood={publicUpdateMemberFood}
            busy={financeBusy}
          />
        ) : tokenTab === 'expenses' ? (
          <CollectionExpensesPanel
            finance={finance}
            foodShareUrl={foodShareUrl}
            copiedFood={copiedFood}
            onCopyFoodUrl={copyFoodUrl}
            onOpenFoodPage={openFoodPage}
          />
        ) : !viewerName ? (
          <ViewerNamePrompt
            viewerDraft={viewerDraft}
            onChangeDraft={setViewerDraft}
            onSubmit={(cleaned) => setViewerName(cleaned)}
          />
        ) : (
          <ParticipantPanel
            trip={trip}
            status={status}
            viewerName={viewerName}
            onChangeViewer={() => {
              setViewerDraft(viewerName)
              setViewerName('')
            }}
            stale={stale}
            lastUpdated={lastUpdated}
            nowMs={nowMs}
            position={position}
            destLabel={destLabel}
            speedKph={speedKph}
            routeEstimate={routeEstimate}
            followBus={followBus}
            onToggleFollow={() => setFollowBus((v) => !v)}
            onStopFollow={() => setFollowBus(false)}
            onRefresh={() => refreshParticipantRef.current?.()}
            center={center}
            trail={trail}
            destCoords={destCoords}
            isPreview={false}
            messages={messages}
            attendance={attendance}
            onPostComment={postParticipantComment}
            newerLiveAvailable={newerLiveAvailable}
            onSwitchToActive={() => setOverrideToken('active')}
          />
        )
      ) : mode === 'food' ? (
        <FoodChoicePanel
          finance={finance}
          nowMs={nowMs}
          foodShareUrl={foodShareUrl}
          copiedFood={copiedFood}
          onCopyFoodUrl={copyFoodUrl}
          onSubmitFood={publicUpdateMemberFood}
          busy={financeBusy}
        />
      ) : mode === 'expenses' ? (
        <CollectionExpensesPanel
          finance={finance}
          foodShareUrl={foodShareUrl}
          copiedFood={copiedFood}
          onCopyFoodUrl={copyFoodUrl}
          onOpenFoodPage={openFoodPage}
        />
      ) : mode === 'admin' ? (
        !adminUnlocked ? (
          <section className="panel">
            <h1>🔒 Admin Access</h1>
            <p className="muted">Enter the admin password to open the trip control room.</p>
            <form className="inline-form" onSubmit={unlockAdmin}>
              <div className="password-wrap">
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  placeholder="Enter admin password"
                  value={adminPasswordDraft}
                  onChange={(e) => setAdminPasswordDraft(e.target.value)}
                  required
                  autoFocus
                />
                <button
                  type="button"
                  className="eye-btn"
                  aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                  title={showAdminPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowAdminPassword((v) => !v)}
                >
                  {showAdminPassword ? (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
              <button type="submit" className="primary-maroon" disabled={authBusy}>
                {authBusy ? 'Verifying…' : 'Unlock Admin'}
              </button>
            </form>
          </section>
        ) : (
        <section className="panel">
          <div className="msg-head">
            <h1>Admin control room</h1>
            {!ENV_ADMIN_KEY && (
              <button type="button" className="secondary mini-btn" onClick={lockAdmin}>
                Lock Admin
              </button>
            )}
          </div>
          <p className="muted">Create the trip, then start GPS sharing from this phone.</p>
          {!trip ? (
            <>
              <button className="primary-maroon" disabled={busy} onClick={createTrip}>
                {busy ? 'Creating…' : 'Create ULC → Jahania trip'}
              </button>
              <TripFeed
                messages={messages}
                nowMs={nowMs}
                isAdmin={true}
                draft={msgDraft}
                onDraftChange={setMsgDraft}
                onSubmit={postAdminMessage}
                onDelete={deleteMessage}
                sending={msgSending}
              />
            </>
          ) : (
            <>
              <div className="trip">
                <b>{trip.title}</b>
                <span>
                  {trip.origin} → {trip.destination}
                </span>
                <div className="telemetry">
                  <Status status={status} />
                  {isSharing && <span className="pill">Heartbeat every 5s</span>}
                  {wakeLockActive && <span className="pill">Screen Awake: On</span>}
                  {lastUpdated && (
                    <span className="pill">Sent {formatAgo(lastUpdated, nowMs)}</span>
                  )}
                </div>
              </div>
              <div className="actions">
                <button
                  className="primary-maroon"
                  disabled={status === 'LIVE'}
                  onClick={() => startTrip(true)}
                >
                  Start GPS tracking
                </button>
                {status !== 'LIVE' && (
                  <button className="secondary" onClick={() => startTrip(false)}>
                    Mark LIVE (background app)
                  </button>
                )}
                {status === 'LIVE' && (
                  <button className="secondary" onClick={() => startGps(trip.id)}>
                    {isSharing ? 'Send GPS now' : 'Resume browser GPS'}
                  </button>
                )}
                <button className="secondary" disabled={status !== 'LIVE'} onClick={stopTrip}>
                  Stop tracking
                </button>
                <button className="secondary" onClick={resetTrip}>
                  New trip
                </button>
              </div>
              {isSharing && (
                <p className="muted" style={{ marginTop: 10 }}>
                  ⚠️ Mobile browsers pause GPS if you press the lock button (Wake Lock only prevents auto-sleep while open). To lock your phone and put it in your pocket, use <b>Traccar Client</b> below.
                </p>
              )}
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
              <div className="share">
                <b>
                  Participants watching ({viewersInfo.activeCount} online · {viewersInfo.total}{' '}
                  total)
                </b>
                {viewersInfo.viewers.length === 0 ? (
                  <small>No participants have opened the tracking link yet.</small>
                ) : (
                  <div className="viewer-list">
                    {viewersInfo.viewers.map((v) => (
                      <span className="viewer-chip" key={v.viewerId}>
                        <span className={'viewer-dot' + (v.active ? ' online' : '')} />
                        <span>{v.name}</span>
                        <small>
                          {v.active ? 'Online' : formatAgo(v.lastSeenAt, nowMs)}
                        </small>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <TripStats
                position={position}
                destinationLabel={destLabel}
                speedKph={speedKph}
                routeEstimate={routeEstimate}
                nowMs={nowMs}
              />
              <div className="map-controls">
                <button
                  type="button"
                  className={followBus ? 'active' : 'secondary'}
                  onClick={() => setFollowBus((v) => !v)}
                >
                  {followBus ? 'Following bus' : 'Follow bus'}
                </button>
              </div>
              <BusMap
                position={position}
                center={center}
                trail={trail}
                plannedRoute={routeEstimate.routeLine}
                destinationCoords={destCoords}
                destinationLabel={destLabel}
                follow={followBus}
                onUserDrag={() => setFollowBus(false)}
                isLive={status === 'LIVE'}
                speedKph={speedKph}
              />
              <div className="coords-card">
                {position
                  ? `Your GPS: ${position[0].toFixed(5)}, ${position[1].toFixed(5)}${
                      gpsStatus ? ` · ${gpsStatus}` : ''
                    }`
                  : gpsStatus || 'GPS location will appear after tracking starts.'}
              </div>
              <TripFeed
                messages={messages}
                nowMs={nowMs}
                isAdmin={true}
                draft={msgDraft}
                onDraftChange={setMsgDraft}
                onSubmit={postAdminMessage}
                onDelete={deleteMessage}
                sending={msgSending}
              />
              <AttendanceBoard
                attendance={attendance}
                isAdmin={true}
                nameDraft={attNameDraft}
                onNameChange={setAttNameDraft}
                stopDraft={attStopDraft}
                onStopChange={setAttStopDraft}
                statusDraft={attStatusDraft}
                onStatusChange={setAttStatusDraft}
                onAdd={addAttendance}
                onToggle={toggleAttendance}
                onDelete={deleteAttendance}
                onMarkAll={markAllAttendance}
                sending={attSending}
                busyId={attBusyId}
              />
              {bgUrl && (
                <div className="share">
                  <b>Track with phone locked (Background GPS app)</b>
                  <div className="map-controls">
                    <button
                      type="button"
                      className={bgApp === 'traccar' ? 'active' : 'secondary'}
                      onClick={() => setBgApp('traccar')}
                    >
                      Traccar Client (iOS & Android)
                    </button>
                    <button
                      type="button"
                      className={bgApp === 'owntracks' ? 'active' : 'secondary'}
                      onClick={() => setBgApp('owntracks')}
                    >
                      OwnTracks HTTP
                    </button>
                  </div>
                  <input readOnly value={bgUrl} />
                  <button type="button" className="secondary" onClick={copyBgUrl}>
                    {copiedBg ? 'Copied URL!' : 'Copy Server URL'}
                  </button>
                  <small>
                    {bgApp === 'traccar'
                      ? '1. Tap "Mark LIVE (background app)" above. 2. Install Traccar Client (iOS/Android), paste this Server URL, allow Location "Always" (disable Battery Optimization on Android), set Distance/Interval to ~5s, and turn Service ON. You can now lock your phone.'
                      : '1. Tap "Mark LIVE (background app)" above. 2. In OwnTracks → Connection → Mode: HTTP, paste this URL and allow Location "Always". You can now lock your phone.'}
                  </small>
                </div>
              )}
            </>
          )}
          <FinanceTrackerPanel
            finance={finance}
            isAdmin={true}
            collectionDraft={budgetCollectionDraft}
            onCollectionChange={(val) => {
              budgetDirtyRef.current = true
              setBudgetCollectionDraft(val)
            }}
            targetDraft={budgetTargetDraft}
            onTargetChange={(val) => {
              budgetDirtyRef.current = true
              setBudgetTargetDraft(val)
            }}
            membersDraft={budgetMembersDraft}
            onMembersChange={(val) => {
              budgetDirtyRef.current = true
              setBudgetMembersDraft(val)
            }}
            onSaveBudget={saveBudget}
            expTitleDraft={expTitleDraft}
            onExpTitleChange={setExpTitleDraft}
            expCategoryDraft={expCategoryDraft}
            onExpCategoryChange={setExpCategoryDraft}
            expAmountDraft={expAmountDraft}
            onExpAmountChange={setExpAmountDraft}
            expStatusDraft={expStatusDraft}
            onExpStatusChange={setExpStatusDraft}
            onAddExpense={addExpense}
            onDeleteExpense={deleteExpense}
            memberNameDraft={memberNameDraft}
            onMemberNameChange={setMemberNameDraft}
            memberFeeDraft={memberFeeDraft}
            onMemberFeeChange={setMemberFeeDraft}
            memberFoodDraft={memberFoodDraft}
            onMemberFoodChange={setMemberFoodDraft}
            onAddMemberFee={addFinanceMember}
            onUpdateMemberFee={updateMemberFee}
            onUpdateMemberFood={adminUpdateMemberFood}
            onDeleteMemberFee={deleteFinanceMember}
            foodShareUrl={foodShareUrl}
            copiedFood={copiedFood}
            onCopyFoodUrl={copyFoodUrl}
            onOpenFoodPage={openFoodPage}
            busy={financeBusy}
          />
        </section>
        )
      ) : !viewerName ? (
        <ViewerNamePrompt
          viewerDraft={viewerDraft}
          onChangeDraft={setViewerDraft}
          onSubmit={(cleaned) => setViewerName(cleaned)}
        />
      ) : !displayTrip && previewUnavailable ? (
          <section className="panel">
            <h1>Participant view preview</h1>
            <p className="muted">
              No trip is currently LIVE yet. Start GPS tracking in the <b>Admin</b> tab (or open
              your shared <code>/track/...</code> link) and the live bus location will appear here
              automatically.
            </p>
            <FallbackCommentBox
              messages={messages}
              nowMs={nowMs}
              onPostComment={postParticipantComment}
            />
            <AttendanceBoard attendance={DEFAULT_FALLBACK_MEMBERS} isAdmin={false} />
          </section>
        ) : (
          <ParticipantPanel
            trip={displayTrip}
            status={displayTrip?.status || status}
            viewerName={viewerName}
            onChangeViewer={() => {
              setViewerDraft(viewerName)
              setViewerName('')
            }}
            stale={stale}
            lastUpdated={lastUpdated}
            nowMs={nowMs}
            position={position}
            destLabel={destLabel}
            speedKph={speedKph}
            routeEstimate={routeEstimate}
            followBus={followBus}
            onToggleFollow={() => setFollowBus((v) => !v)}
            onStopFollow={() => setFollowBus(false)}
            onRefresh={() => refreshParticipantRef.current?.()}
            center={center}
            trail={trail}
            destCoords={destCoords}
            isPreview={true}
            messages={messages}
            attendance={attendance}
            onPostComment={postParticipantComment}
            newerLiveAvailable={newerLiveAvailable}
            onSwitchToActive={() => setOverrideToken('active')}
          />
        )}
      <footer>
        ⚖️ Utkal University · University Law College · 1st Year Advocates&apos; Picnic 2026
      </footer>
      </main>
    </>
  )
}

function ViewerNamePrompt({ viewerDraft, onChangeDraft, onSubmit }) {
  return (
    <section className="panel">
      <h1>Join Live Bus Tracking</h1>
      <p className="muted">
        Enter your name so the picnic admin knows who is viewing the bus location.
      </p>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault()
          const cleaned = viewerDraft.trim()
          if (!cleaned) return
          try {
            localStorage.setItem(VIEWER_NAME_KEY, cleaned)
          } catch {}
          onSubmit(cleaned)
        }}
      >
        <input
          type="text"
          maxLength={80}
          placeholder="Your full name (e.g., Rahul · 1st Year)"
          value={viewerDraft}
          onChange={(e) => onChangeDraft(e.target.value)}
          required
          autoFocus
        />
        <button type="submit" className="primary-maroon">
          View Live Location
        </button>
      </form>
    </section>
  )
}

function ParticipantPanel({
  trip,
  status,
  viewerName,
  onChangeViewer,
  stale,
  lastUpdated,
  nowMs,
  position,
  destLabel,
  speedKph,
  routeEstimate,
  followBus,
  onToggleFollow,
  onStopFollow,
  onRefresh,
  center,
  trail,
  destCoords,
  isPreview,
  messages,
  attendance,
  onPostComment,
  newerLiveAvailable,
  onSwitchToActive,
}) {
  const [commentDraft, setCommentDraft] = useState('')
  const [commentSending, setCommentSending] = useState(false)
  const commentSendingRef = useRef(false)

  async function handleCommentSubmit(e) {
    e.preventDefault()
    if (!commentDraft.trim() || commentSendingRef.current) return
    commentSendingRef.current = true
    setCommentSending(true)
    try {
      const ok = await onPostComment?.(commentDraft)
      if (ok) setCommentDraft('')
    } finally {
      commentSendingRef.current = false
      setCommentSending(false)
    }
  }

  return (
    <section className="panel">
      <h1>{trip?.title || "1st Year Advocates' Picnic 2026"}</h1>
      <p className="route-line">
        {trip ? `${trip.origin} → ${trip.destination}` : 'Loading trip details…'}
      </p>
      {newerLiveAvailable && onSwitchToActive && (
        <div className="trip" style={{ marginTop: 10 }}>
          <b>A newer live trip is running!</b>
          <div className="actions">
            <button type="button" className="primary-maroon mini-btn" onClick={onSwitchToActive}>
              Switch to Live Bus
            </button>
          </div>
        </div>
      )}
      <div className="telemetry">
        <Status status={status} />
        {isPreview && <span className="pill">Participant Preview</span>}
        {viewerName && (
          <span className="pill">
            Viewing as: {viewerName}
            <button type="button" className="link-btn" onClick={onChangeViewer}>
              Change
            </button>
          </span>
        )}
        {status === 'LIVE' && (
          <span className="pill">{stale ? 'Signal delayed' : 'Auto-updating every 2s'}</span>
        )}
        {lastUpdated && <span className="pill">Updated {formatAgo(lastUpdated, nowMs)}</span>}
      </div>
      <TripStats
        position={position}
        destinationLabel={destLabel}
        speedKph={speedKph}
        routeEstimate={routeEstimate}
        nowMs={nowMs}
      />
      <div className="map-controls">
        <button
          type="button"
          className={followBus ? 'active' : 'secondary'}
          onClick={onToggleFollow}
        >
          {followBus ? 'Following bus' : 'Follow bus'}
        </button>
        <button type="button" className="secondary" onClick={onRefresh}>
          Refresh now
        </button>
        {position && (
          <a
            className="pill"
            href={`https://www.google.com/maps/search/?api=1&query=${position[0]},${position[1]}`}
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
          >
            Open in Google Maps ↗
          </a>
        )}
      </div>
      <BusMap
        position={position}
        center={center}
        trail={trail}
        plannedRoute={routeEstimate.routeLine}
        destinationCoords={destCoords}
        destinationLabel={destLabel}
        follow={followBus}
        onUserDrag={onStopFollow}
        isLive={status === 'LIVE'}
        speedKph={speedKph}
      />
      <div className="coords-card">
        {position
          ? `Latest GPS: ${position[0].toFixed(5)}, ${position[1].toFixed(5)}${
              lastUpdated ? ` · ${new Date(lastUpdated).toLocaleTimeString()}` : ''
            }`
          : status === 'LIVE'
            ? 'Trip is LIVE — waiting for the admin device to send its first GPS coordinate…'
            : 'Waiting for the bus GPS location…'}
      </div>
      {!isPreview && (
        <p className="muted">
          Keep this page open for live updates. Location may be delayed by network or phone settings.
        </p>
      )}
      <TripFeed
        messages={messages}
        nowMs={nowMs}
        isAdmin={false}
        draft={commentDraft}
        onDraftChange={setCommentDraft}
        onSubmit={handleCommentSubmit}
        sending={commentSending}
      />
      <AttendanceBoard attendance={attendance} isAdmin={false} />
    </section>
  )
}

function FallbackCommentBox({ messages, nowMs, onPostComment }) {
  const [commentDraft, setCommentDraft] = useState('')
  const [commentSending, setCommentSending] = useState(false)
  const commentSendingRef = useRef(false)

  async function handleCommentSubmit(e) {
    e.preventDefault()
    if (!commentDraft.trim() || commentSendingRef.current) return
    commentSendingRef.current = true
    setCommentSending(true)
    try {
      const ok = await onPostComment?.(commentDraft)
      if (ok) setCommentDraft('')
    } finally {
      commentSendingRef.current = false
      setCommentSending(false)
    }
  }

  return (
    <TripFeed
      messages={messages}
      nowMs={nowMs}
      isAdmin={false}
      draft={commentDraft}
      onDraftChange={setCommentDraft}
      onSubmit={handleCommentSubmit}
      sending={commentSending}
    />
  )
}

function TripFeed({ messages, nowMs, isAdmin, draft, onDraftChange, onSubmit, onDelete, sending }) {
  const orderedMessages = [...messages].reverse()
  return (
    <div className="share">
      <b>
        {isAdmin
          ? `Announcements & Visitor Comments (${messages.length})`
          : `Admin Updates & Comments (${messages.length})`}
      </b>
      <form className="inline-form" onSubmit={onSubmit}>
        <input
          type="text"
          maxLength={500}
          placeholder={
            isAdmin
              ? 'Write an announcement or reply to visitors…'
              : 'Write a comment or message for admin & visitors…'
          }
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          required
        />
        <button type="submit" className="primary-maroon" disabled={sending}>
          {sending ? 'Sending…' : isAdmin ? 'Send Update' : 'Post Comment'}
        </button>
      </form>
      {orderedMessages.length === 0 ? (
        <small>No announcements or comments yet.</small>
      ) : (
        <div className="feed-list">
          {orderedMessages.map((m) => (
            <div className={'msg-card' + (m.authorRole === 'admin' ? ' admin' : '')} key={m.id}>
              <div className="msg-head">
                <span className="msg-author">
                  <span>{m.authorName}</span>
                  <span className={'role-badge' + (m.authorRole === 'admin' ? ' admin' : '')}>
                    {m.authorRole === 'admin' ? 'Admin' : 'Visitor'}
                  </span>
                </span>
                <span className="muted">
                  {formatAgo(m.createdAt, nowMs)}
                  {isAdmin && (
                    <>
                      {' · '}
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onDelete?.(m.id)}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </span>
              </div>
              <div className="msg-body">{m.body}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function AttendanceBoard({
  attendance,
  isAdmin,
  nameDraft,
  onNameChange,
  stopDraft,
  onStopChange,
  statusDraft,
  onStatusChange,
  onAdd,
  onToggle,
  onDelete,
  onMarkAll,
  sending,
  busyId,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  const boardedCount = attendance.filter((a) => a.status === 'BOARDED').length
  const waitingCount = attendance.length - boardedCount

  const stopSummary = new Map()
  for (const row of attendance) {
    const entry = stopSummary.get(row.pickupPoint) || { boarded: 0, waiting: 0 }
    if (row.status === 'BOARDED') entry.boarded += 1
    else entry.waiting += 1
    stopSummary.set(row.pickupPoint, entry)
  }

  const query = searchQuery.trim().toLowerCase()
  const filteredMembers = attendance
    .map((member, idx) => ({ member, number: idx + 1 }))
    .filter(({ member }) => {
      if (statusFilter === 'BOARDED' && member.status !== 'BOARDED') return false
      if (statusFilter === 'WAITING' && member.status === 'BOARDED') return false
      if (!query) return true
      return (
        String(member.studentName || '').toLowerCase().includes(query) ||
        String(member.pickupPoint || '').toLowerCase().includes(query)
      )
    })

  return (
    <div className="share">
      <b>
        {isAdmin ? 'Member Display & Attendance Control' : 'Member Display & Boarding Board'} (
        {attendance.length} members · {boardedCount} boarded · {waitingCount} waiting)
      </b>
      {isAdmin && (
        <small>Add new members below or mark attendance (Boarded / Waiting).</small>
      )}
      {stopSummary.size > 0 && (
        <div className="telemetry">
          {Array.from(stopSummary.entries()).map(([stop, counts]) => (
            <span className="pill" key={stop}>
              {stop}: {counts.boarded > 0 ? `${counts.boarded} boarded` : ''}
              {counts.boarded > 0 && counts.waiting > 0 ? ' · ' : ''}
              {counts.waiting > 0 ? `${counts.waiting} waiting` : ''}
            </span>
          ))}
        </div>
      )}
      {isAdmin && (
        <form className="inline-form" onSubmit={onAdd}>
          <input
            type="text"
            maxLength={120}
            placeholder="New member name"
            value={nameDraft}
            onChange={(e) => onNameChange(e.target.value)}
            required
          />
          <input
            type="text"
            list="ulc-route-stops"
            maxLength={160}
            placeholder="Boarding stop (e.g., ULC Campus)"
            value={stopDraft}
            onChange={(e) => onStopChange(e.target.value)}
            required
          />
          <datalist id="ulc-route-stops">
            {ROUTE_STOPS.map((stop) => (
              <option value={stop} key={stop} />
            ))}
          </datalist>
          <select value={statusDraft} onChange={(e) => onStatusChange(e.target.value)}>
            <option value="WAITING">Waiting (To board)</option>
            <option value="BOARDED">Boarded (Present)</option>
          </select>
          <button type="submit" className="primary-maroon" disabled={sending}>
            {sending ? 'Adding…' : '+ Add Member'}
          </button>
        </form>
      )}
      {attendance.length > 0 && (
        <div className="att-toolbar">
          <input
            type="search"
            className="att-search"
            placeholder="Search member or stop…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <div className="att-filters">
            <button
              type="button"
              className={'mini-btn ' + (statusFilter === 'ALL' ? 'active' : 'secondary')}
              onClick={() => setStatusFilter('ALL')}
            >
              All ({attendance.length})
            </button>
            <button
              type="button"
              className={'mini-btn ' + (statusFilter === 'WAITING' ? 'active' : 'secondary')}
              onClick={() => setStatusFilter('WAITING')}
            >
              Waiting ({waitingCount})
            </button>
            <button
              type="button"
              className={'mini-btn ' + (statusFilter === 'BOARDED' ? 'active' : 'secondary')}
              onClick={() => setStatusFilter('BOARDED')}
            >
              Boarded ({boardedCount})
            </button>
            {isAdmin && waitingCount > 0 && (
              <button
                type="button"
                className="board-btn mini-btn"
                disabled={sending}
                onClick={() => onMarkAll?.('BOARDED')}
              >
                Mark All Boarded
              </button>
            )}
            {isAdmin && boardedCount > 0 && (
              <button
                type="button"
                className="secondary mini-btn"
                disabled={sending}
                onClick={() => onMarkAll?.('WAITING')}
              >
                Mark All Waiting
              </button>
            )}
          </div>
        </div>
      )}
      {attendance.length === 0 ? (
        <small>No boarding entries added yet.</small>
      ) : filteredMembers.length === 0 ? (
        <small>No members match the current search or filter.</small>
      ) : (
        <div className="attendance-list">
          {filteredMembers.map(({ member: a, number }) => (
            <div className="att-row" key={a.id}>
              <div className="att-info">
                <b>
                  {number}. {a.studentName}
                </b>
                <small>
                  Stop: {a.pickupPoint}
                  {a.boardedAt
                    ? ` · Boarded at ${new Date(a.boardedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </small>
              </div>
              <div className="att-actions">
                <span className={'att-badge ' + (a.status === 'BOARDED' ? 'boarded' : 'waiting')}>
                  {a.status === 'BOARDED' ? '● Boarded' : `● Waiting · ${a.pickupPoint}`}
                </span>
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      className={(a.status === 'BOARDED' ? 'secondary' : 'board-btn') + ' mini-btn'}
                      disabled={busyId === a.id || sending}
                      onClick={() => onToggle?.(a.id)}
                    >
                      {a.status === 'BOARDED' ? 'Mark Waiting' : '✓ Mark Boarded'}
                    </button>
                    <button
                      type="button"
                      className="link-btn"
                      disabled={busyId === a.id || sending}
                      onClick={() => onDelete?.(a.id)}
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function FinanceCharts({ finance }) {
  const totals = finance?.totals || DEFAULT_FINANCE_STATE.totals
  const expenses = finance?.expenses || []
  const cap = totals.targetBudget > 0 ? totals.targetBudget : totals.totalCollection
  const spent = totals.totalExpenses || 0
  const remaining = Math.max(0, cap - spent)
  const overBudget = spent > cap ? spent - cap : 0
  const rawPct = cap > 0 ? (spent / cap) * 100 : 0
  const clampedPct = Math.min(100, Math.max(0, rawPct))

  const radius = 52
  const circumference = 2 * Math.PI * radius
  const spentArc = (clampedPct / 100) * circumference

  const categoryTotals = new Map()
  for (const exp of expenses) {
    const cat = exp.category || 'Other'
    categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + (Number(exp.amount) || 0))
  }
  const bars = Array.from(categoryTotals.entries())
    .map(([name, amount]) => {
      const preset = EXPENSE_CATEGORIES.find((c) => c.name === name)
      return {
        name,
        amount,
        color: preset ? preset.color : '#6b7280',
        pct: spent > 0 ? Math.round((amount / spent) * 100) : 0,
      }
    })
    .sort((a, b) => b.amount - a.amount)

  const maxBar = Math.max(1, ...bars.map((b) => b.amount))
  const barRowHeight = 38
  const svgHeight = Math.max(64, bars.length * barRowHeight + 12)

  return (
    <div className="charts-grid" aria-label="Automatic budget and expense graphs">
      <div className="chart-card">
        <div className="chart-title">Budget Utilization Graph</div>
        <div className="donut-wrap">
          <svg
            className="donut-svg"
            viewBox="0 0 140 140"
            role="img"
            aria-label={`Budget utilization ${totals.budgetUsedPct}% used`}
          >
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="#dcfce7"
              strokeWidth="18"
            />
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke={overBudget > 0 ? '#dc2626' : '#6e1123'}
              strokeWidth="18"
              strokeDasharray={`${spentArc} ${circumference}`}
              strokeLinecap={clampedPct > 0 && clampedPct < 100 ? 'round' : 'butt'}
              transform="rotate(-90 70 70)"
            />
            <text
              x="70"
              y="66"
              textAnchor="middle"
              fill="#0f2342"
              fontSize="20"
              fontWeight="800"
              fontFamily="Playfair Display, Georgia, serif"
            >
              {Math.round(rawPct * 10) / 10}%
            </text>
            <text x="70" y="84" textAnchor="middle" fill="#6b5e4c" fontSize="11" fontWeight="700">
              {overBudget > 0 ? 'over budget' : 'budget used'}
            </text>
          </svg>
          <div className="donut-legend">
            <div className="legend-item">
              <span className="legend-left">
                <span className="legend-dot" style={{ background: overBudget > 0 ? '#dc2626' : '#6e1123' }} />
                Expenses
              </span>
              <b>{formatInr(spent)}</b>
            </div>
            <div className="legend-item">
              <span className="legend-left">
                <span className="legend-dot" style={{ background: '#146c37' }} />
                {overBudget > 0 ? 'Over Budget' : 'Remaining'}
              </span>
              <b>{formatInr(overBudget > 0 ? overBudget : remaining)}</b>
            </div>
            <div className="legend-item">
              <span className="legend-left">
                <span className="legend-dot" style={{ background: '#d4a23a' }} />
                Collection
              </span>
              <b>{formatInr(totals.totalCollection)}</b>
            </div>
          </div>
        </div>
      </div>

      <div className="chart-card">
        <div className="chart-title">Expenses by Category Graph</div>
        {bars.length === 0 ? (
          <small>Add an expense to generate the category breakdown graph.</small>
        ) : (
          <svg
            className="bar-chart-svg"
            viewBox={`0 0 360 ${svgHeight}`}
            role="img"
            aria-label="Expenses breakdown by category bar chart"
          >
            {bars.map((bar, idx) => {
              const y = idx * barRowHeight + 6
              const width = Math.max(8, Math.round((bar.amount / maxBar) * 200))
              return (
                <g key={bar.name} transform={`translate(0, ${y})`}>
                  <text x="0" y="13" fill="#0f2342" fontSize="11.5" fontWeight="700">
                    {bar.name}
                  </text>
                  <text x="358" y="13" textAnchor="end" fill="#6b5e4c" fontSize="11.5" fontWeight="700">
                    {formatInr(bar.amount)} ({bar.pct}%)
                  </text>
                  <rect x="0" y="19" width="358" height="10" rx="5" fill="#f3ebd8" />
                  <rect x="0" y="19" width={Math.min(358, Math.round((width / 200) * 358))} height="10" rx="5" fill={bar.color} />
                </g>
              )
            })}
          </svg>
        )}
      </div>
    </div>
  )
}

function AdminMembersFeeSection({
  members,
  nameDraft,
  onNameChange,
  feeDraft,
  onFeeChange,
  foodDraft,
  onFoodChange,
  onAddMember,
  onSaveFee,
  onSaveFood,
  onDeleteMember,
  foodShareUrl,
  copiedFood,
  onCopyFoodUrl,
  onOpenFoodPage,
  busy,
}) {
  const [memberSearch, setMemberSearch] = useState('')
  const [feeEdits, setFeeEdits] = useState({})

  const query = memberSearch.trim().toLowerCase()
  const visibleMembers = members
    .map((m, idx) => ({ member: m, number: idx + 1 }))
    .filter(({ member }) => !query || String(member.name || '').toLowerCase().includes(query))

  const totalFees = members.reduce((sum, m) => sum + (Number(m.feeAmount) || 0), 0)
  const vegCount = members.filter((m) => m.foodPreference === 'VEG').length
  const nonVegCount = members.filter((m) => m.foodPreference === 'NON_VEG').length

  return (
    <div className="share">
      <b>
        Admin Member, Fee &amp; Food Register ({members.length} members · {formatInr(totalFees)}{' '}
        collected · 🥗 {vegCount} Veg · 🍗 {nonVegCount} Non-Veg)
      </b>
      <small>
        Share the food choice link so members can choose Veg / Non-Veg themselves, or update fees
        and food choices directly below.
      </small>
      {foodShareUrl && (
        <div className="inline-form" style={{ marginTop: 6 }}>
          <input readOnly value={foodShareUrl} aria-label="Food choice link" />
          <button type="button" className="secondary" onClick={onCopyFoodUrl}>
            {copiedFood ? 'Copied Food Link!' : 'Copy Food Link'}
          </button>
          <button type="button" className="primary-maroon" onClick={onOpenFoodPage}>
            Open Food Choice Page
          </button>
        </div>
      )}
      <form className="inline-form" onSubmit={onAddMember}>
        <input
          type="text"
          maxLength={120}
          placeholder="Add member name (e.g., Suman Das)"
          value={nameDraft}
          onChange={(e) => onNameChange(e.target.value)}
          required
        />
        <input
          type="number"
          min="0"
          step="1"
          placeholder="Fee (₹)"
          value={feeDraft}
          onChange={(e) => onFeeChange(e.target.value)}
          required
        />
        <select value={foodDraft} onChange={(e) => onFoodChange(e.target.value)}>
          <option value="UNSET">Food: Not chosen</option>
          <option value="VEG">🥗 Veg</option>
          <option value="NON_VEG">🍗 Non-Veg</option>
        </select>
        <button type="submit" className="primary-maroon" disabled={busy}>
          {busy ? 'Saving…' : '+ Add Member & Fee'}
        </button>
      </form>
      {members.length > 0 && (
        <div className="att-toolbar">
          <input
            type="search"
            className="att-search"
            placeholder="Search member by name…"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
          />
        </div>
      )}
      {members.length === 0 ? (
        <small>No members in register yet.</small>
      ) : visibleMembers.length === 0 ? (
        <small>No members match your search.</small>
      ) : (
        <div className="attendance-list">
          {visibleMembers.map(({ member: m, number }) => {
            const draftVal =
              feeEdits[m.id] !== undefined ? feeEdits[m.id] : String(m.feeAmount ?? 0)
            const unchanged = Number(draftVal) === Number(m.feeAmount)
            const pref = m.foodPreference || 'UNSET'
            return (
              <div className="att-row" key={m.id}>
                <div className="att-info">
                  <b>
                    {number}. {m.name}
                  </b>
                  <small>Individual fee record (Admin only)</small>
                </div>
                <div className="att-actions">
                  <span className={'food-badge ' + foodBadgeClass(pref)}>
                    {formatFoodLabel(pref)}
                  </span>
                  <button
                    type="button"
                    className={'mini-btn food-choice-btn ' + (pref === 'VEG' ? 'veg-active' : 'secondary')}
                    disabled={busy}
                    onClick={() => onSaveFood?.(m.id, pref === 'VEG' ? 'UNSET' : 'VEG')}
                  >
                    Veg
                  </button>
                  <button
                    type="button"
                    className={'mini-btn food-choice-btn ' + (pref === 'NON_VEG' ? 'nonveg-active' : 'secondary')}
                    disabled={busy}
                    onClick={() => onSaveFood?.(m.id, pref === 'NON_VEG' ? 'UNSET' : 'NON_VEG')}
                  >
                    Non-Veg
                  </button>
                  <span className={'att-badge ' + (m.feeAmount > 0 ? 'boarded' : 'waiting')}>
                    {formatInr(m.feeAmount)} {m.feeAmount > 0 ? 'Paid' : 'Pending'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    className="fee-input"
                    aria-label={`Fee for ${m.name}`}
                    value={draftVal}
                    onChange={(e) =>
                      setFeeEdits((prev) => ({ ...prev, [m.id]: e.target.value }))
                    }
                  />
                  <button
                    type="button"
                    className="secondary mini-btn"
                    disabled={busy || unchanged || draftVal === '' || Number(draftVal) < 0}
                    onClick={async () => {
                      await onSaveFee?.(m.id, draftVal)
                      setFeeEdits((prev) => {
                        const next = { ...prev }
                        delete next[m.id]
                        return next
                      })
                    }}
                  >
                    Save Fee
                  </button>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={busy}
                    onClick={() => onDeleteMember?.(m.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function FinanceTrackerPanel({
  finance,
  isAdmin,
  collectionDraft,
  onCollectionChange,
  targetDraft,
  onTargetChange,
  membersDraft,
  onMembersChange,
  onSaveBudget,
  expTitleDraft,
  onExpTitleChange,
  expCategoryDraft,
  onExpCategoryChange,
  expAmountDraft,
  onExpAmountChange,
  expStatusDraft,
  onExpStatusChange,
  onAddExpense,
  onDeleteExpense,
  memberNameDraft,
  onMemberNameChange,
  memberFeeDraft,
  onMemberFeeChange,
  memberFoodDraft,
  onMemberFoodChange,
  onAddMemberFee,
  onUpdateMemberFee,
  onUpdateMemberFood,
  onDeleteMemberFee,
  foodShareUrl,
  copiedFood,
  onCopyFoodUrl,
  onOpenFoodPage,
  busy,
}) {
  const budget = finance?.budget || DEFAULT_FINANCE_STATE.budget
  const totals = finance?.totals || DEFAULT_FINANCE_STATE.totals
  const expenses = finance?.expenses || []
  const members = finance?.members || []
  const publicMembers = finance?.memberNames || DEFAULT_FINANCE_STATE.memberNames
  const foodSummary = finance?.foodSummary || {
    vegCount: publicMembers.filter((m) => m.foodPreference === 'VEG').length,
    nonVegCount: publicMembers.filter((m) => m.foodPreference === 'NON_VEG').length,
    unsetCount: publicMembers.filter((m) => !m.foodPreference || m.foodPreference === 'UNSET').length,
  }
  const collectionDateText = formatDateLabel(budget.updatedAt)

  return (
    <div className="share">
      <b>
        {isAdmin
          ? 'Collection, Budget & Expense Tracker (Auto-Graphs)'
          : 'Collection, Budget & Expenses Overview'}
      </b>
      <div className="finance-stats-4" aria-label="Picnic collection and expenses summary">
        <div className="stat-card">
          <span className="stat-label">Total Collection</span>
          <span className="stat-value">{formatInr(totals.totalCollection)}</span>
          <span className="stat-sub">
            {budget.memberCount} members
            {collectionDateText ? ` · Date: ${collectionDateText}` : ''}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Planned Budget</span>
          <span className="stat-value">{formatInr(totals.targetBudget)}</span>
          <span className="stat-sub">
            {totals.totalCollection >= totals.targetBudget
              ? 'Fully funded'
              : `${formatInr(totals.targetBudget - totals.totalCollection)} short`}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Expenses Till Now</span>
          <span className="stat-value">{formatInr(totals.totalExpenses)}</span>
          <span className="stat-sub">{totals.budgetUsedPct}% of budget used</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Remaining Balance</span>
          <span className="stat-value">{formatInr(totals.remainingFromCollection)}</span>
          <span className="stat-sub">from collected fund</span>
        </div>
      </div>

      <FinanceCharts finance={finance} />

      {isAdmin && (
        <>
          <form className="budget-form-grid" onSubmit={onSaveBudget}>
            <div className="budget-field">
              <label htmlFor="budget-collection-input">Total Collection (₹)</label>
              <input
                id="budget-collection-input"
                type="number"
                min="0"
                step="1"
                value={collectionDraft}
                onChange={(e) => onCollectionChange(e.target.value)}
                required
              />
            </div>
            <div className="budget-field">
              <label htmlFor="budget-target-input">Planned Budget (₹)</label>
              <input
                id="budget-target-input"
                type="number"
                min="0"
                step="1"
                value={targetDraft}
                onChange={(e) => onTargetChange(e.target.value)}
                required
              />
            </div>
            <div className="budget-field">
              <label htmlFor="budget-members-input">Members Count</label>
              <input
                id="budget-members-input"
                type="number"
                min="0"
                step="1"
                value={membersDraft}
                onChange={(e) => onMembersChange(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="secondary" disabled={busy}>
              Save Budget
            </button>
          </form>

          <form className="inline-form" onSubmit={onAddExpense}>
            <input
              type="text"
              maxLength={160}
              placeholder="Expense item (e.g., Snacks & Water)"
              value={expTitleDraft}
              onChange={(e) => onExpTitleChange(e.target.value)}
              required
            />
            <select value={expCategoryDraft} onChange={(e) => onExpCategoryChange(e.target.value)}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option value={c.name} key={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              step="1"
              placeholder="Amount (₹)"
              value={expAmountDraft}
              onChange={(e) => onExpAmountChange(e.target.value)}
              required
            />
            <select value={expStatusDraft} onChange={(e) => onExpStatusChange(e.target.value)}>
              <option value="PAID">Paid</option>
              <option value="PLANNED">Planned</option>
            </select>
            <button type="submit" className="primary-maroon" disabled={busy}>
              {busy ? 'Saving…' : '+ Add Expense'}
            </button>
          </form>
        </>
      )}

      <div className="attendance-list">
        {expenses.length === 0 ? (
          <small>No expenses recorded yet.</small>
        ) : (
          expenses.map((exp) => (
            <div className="att-row" key={exp.id}>
              <div className="att-info">
                <b>{exp.title}</b>
                <small>
                  Category: {exp.category}
                  {exp.spentAt ? ` · Date: ${formatDateLabel(exp.spentAt)}` : ''}
                </small>
              </div>
              <div className="att-actions">
                <span className={'att-badge ' + (exp.status === 'PAID' ? 'waiting' : 'boarded')}>
                  {formatInr(exp.amount)} · {exp.status === 'PAID' ? 'Paid' : 'Planned'}
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    className="link-btn"
                    disabled={busy}
                    onClick={() => onDeleteExpense?.(exp.id)}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {!isAdmin && (
        <div className="share" style={{ marginTop: 14, marginBottom: 0 }}>
          <b>
            Total Picnic Members ({publicMembers.length}) · 🥗 {foodSummary.vegCount} Veg · 🍗{' '}
            {foodSummary.nonVegCount} Non-Veg
          </b>
          <small>
            Share or open the food choice link below so each member can add their Veg / Non-Veg
            choice (individual payments stay private to Admin).
          </small>
          {foodShareUrl && (
            <div className="inline-form" style={{ marginTop: 6 }}>
              <input readOnly value={foodShareUrl} aria-label="Food choice link" />
              <button type="button" className="secondary" onClick={onCopyFoodUrl}>
                {copiedFood ? 'Copied Link!' : 'Copy Food Link'}
              </button>
              <a
                href="/food"
                className="pill"
                style={{
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  fontWeight: 700,
                }}
                onClick={(e) => {
                  e.preventDefault()
                  onOpenFoodPage?.()
                }}
              >
                Choose Veg / Non-Veg ↗
              </a>
            </div>
          )}
          <div className="members-name-grid">
            {publicMembers.map((m, idx) => (
              <div className="member-name-card" key={m.id}>
                <span className="member-name-left">
                  <span className="member-num">{idx + 1}</span>
                  <span>{m.name}</span>
                </span>
                <span className={'food-badge ' + foodBadgeClass(m.foodPreference)}>
                  {formatFoodLabel(m.foodPreference)}
                  {m.foodLocked ? ' 🔒' : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {isAdmin && (
        <AdminMembersFeeSection
          members={members}
          nameDraft={memberNameDraft}
          onNameChange={onMemberNameChange}
          feeDraft={memberFeeDraft}
          onFeeChange={onMemberFeeChange}
          foodDraft={memberFoodDraft}
          onFoodChange={onMemberFoodChange}
          onAddMember={onAddMemberFee}
          onSaveFee={onUpdateMemberFee}
          onSaveFood={onUpdateMemberFood}
          onDeleteMember={onDeleteMemberFee}
          foodShareUrl={foodShareUrl}
          copiedFood={copiedFood}
          onCopyFoodUrl={onCopyFoodUrl}
          onOpenFoodPage={onOpenFoodPage}
          busy={busy}
        />
      )}
    </div>
  )
}

function CollectionExpensesPanel({
  finance,
  foodShareUrl,
  copiedFood,
  onCopyFoodUrl,
  onOpenFoodPage,
}) {
  return (
    <section className="panel">
      <h1>Collection, Members &amp; Expenses</h1>
      <p className="muted">1st Year Advocates&apos; Picnic 2026 · Jahania, Astarang</p>
      <FinanceTrackerPanel
        finance={finance}
        isAdmin={false}
        foodShareUrl={foodShareUrl}
        copiedFood={copiedFood}
        onCopyFoodUrl={onCopyFoodUrl}
        onOpenFoodPage={onOpenFoodPage}
      />
    </section>
  )
}

function FoodChoicePanel({
  finance,
  nowMs,
  foodShareUrl,
  copiedFood,
  onCopyFoodUrl,
  onSubmitFood,
  busy,
}) {
  const publicMembers = finance?.memberNames || DEFAULT_FINANCE_STATE.memberNames
  const foodPolicy = finance?.foodPolicy
  const freezePassed = Boolean(foodPolicy?.freezePassed) || nowMs >= FOOD_FREEZE_AT_MS
  const foodSummary = finance?.foodSummary || {
    vegCount: publicMembers.filter((m) => m.foodPreference === 'VEG').length,
    nonVegCount: publicMembers.filter((m) => m.foodPreference === 'NON_VEG').length,
    unsetCount: publicMembers.filter((m) => !m.foodPreference || m.foodPreference === 'UNSET').length,
  }
  const [selectedId, setSelectedId] = useState('')
  const [selectedFood, setSelectedFood] = useState('VEG')
  const [savedNotice, setSavedNotice] = useState('')

  const numericMembers = publicMembers.filter((m) => typeof m.id === 'number')
  const firstEditable = numericMembers.find((m) => !isMemberFoodLockedFront(m, foodPolicy, nowMs))
  const effectiveId =
    selectedId || (firstEditable ? String(firstEditable.id) : numericMembers[0] ? String(numericMembers[0].id) : '')
  const selectedMember = numericMembers.find((m) => String(m.id) === effectiveId)
  const selectedLocked = selectedMember ? isMemberFoodLockedFront(selectedMember, foodPolicy, nowMs) : false

  async function handleSaveChoice(e) {
    e.preventDefault()
    if (!effectiveId || selectedLocked) return
    const ok = await onSubmitFood?.(effectiveId, selectedFood)
    if (ok) {
      const lockMsg = freezePassed ? ' (🔒 Frozen immediately)' : ''
      setSavedNotice(
        `Saved ${formatFoodLabel(selectedFood)} for ${selectedMember?.name || 'member'}!${lockMsg}`
      )
    }
  }

  return (
    <section className="panel">
      <h1>Picnic Food Choice (Veg / Non-Veg)</h1>
      <p className="muted">
        Select your name below and tap <b>Veg</b> or <b>Non-Veg</b> so we can arrange meals for
        everyone.
      </p>
      <div className="coords-card" style={{ marginTop: 10 }}>
        {freezePassed
          ? '🔒 Midnight deadline passed: previously submitted choices are frozen and cannot be edited. Any new choice submitted today freezes immediately.'
          : '⏳ Choices can be edited until 12:00 AM midnight tonight (11 Dec). After midnight, existing choices freeze and any new choice submitted tomorrow freezes immediately.'}
      </div>
      <div className="telemetry">
        <span className="pill">🥗 {foodSummary.vegCount} Veg</span>
        <span className="pill">🍗 {foodSummary.nonVegCount} Non-Veg</span>
        <span className="pill">⏳ {foodSummary.unsetCount} Pending</span>
      </div>
      <div className="share">
        <b>Share this link with picnic members</b>
        <div className="inline-form" style={{ marginTop: 6 }}>
          <input readOnly value={foodShareUrl} aria-label="Shareable food choice URL" />
          <button type="button" className="secondary" onClick={onCopyFoodUrl}>
            {copiedFood ? 'Copied Food Link!' : 'Copy Food Link'}
          </button>
        </div>
      </div>
      <div className="share">
        <b>Submit Your Choice</b>
        <form className="inline-form" onSubmit={handleSaveChoice}>
          <select
            aria-label="Select your member name"
            value={effectiveId}
            onChange={(e) => {
              setSelectedId(e.target.value)
              setSavedNotice('')
            }}
            required
          >
            {numericMembers.map((m, idx) => {
              const locked = isMemberFoodLockedFront(m, foodPolicy, nowMs)
              return (
                <option value={String(m.id)} key={m.id}>
                  {idx + 1}. {m.name} ({formatFoodLabel(m.foodPreference)}
                  {locked ? ' · 🔒 Locked' : ''})
                </option>
              )
            })}
          </select>
          <select
            aria-label="Select Veg or Non-Veg"
            value={selectedFood}
            onChange={(e) => setSelectedFood(e.target.value)}
            disabled={selectedLocked}
          >
            <option value="VEG">🥗 Veg</option>
            <option value="NON_VEG">🍗 Non-Veg</option>
          </select>
          <button
            type="submit"
            className="primary-maroon"
            disabled={busy || !effectiveId || selectedLocked}
          >
            {selectedLocked ? '🔒 Choice Locked' : busy ? 'Saving…' : 'Save My Choice'}
          </button>
        </form>
        {selectedLocked && (
          <small style={{ color: '#991b1b', fontWeight: 700 }}>
            🔒 {selectedMember?.name}&apos;s food choice is frozen and can no longer be edited.
          </small>
        )}
        {savedNotice && <small style={{ color: '#146c37', fontWeight: 700 }}>{savedNotice}</small>}
      </div>
      <div className="share">
        <b>Or tap Veg / Non-Veg directly next to your name ({numericMembers.length})</b>
        <div className="attendance-list">
          {numericMembers.map((m, idx) => {
            const pref = m.foodPreference || 'UNSET'
            const locked = isMemberFoodLockedFront(m, foodPolicy, nowMs)
            return (
              <div className="att-row" key={m.id}>
                <div className="att-info">
                  <b>
                    {idx + 1}. {m.name}
                  </b>
                  <small>
                    Current choice: {formatFoodLabel(pref)}
                    {locked ? ' · 🔒 Frozen' : ''}
                  </small>
                </div>
                <div className="att-actions">
                  <span className={'food-badge ' + foodBadgeClass(pref)}>
                    {formatFoodLabel(pref)}
                  </span>
                  {locked ? (
                    <span className="food-badge unset">🔒 Frozen</span>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={'mini-btn food-choice-btn ' + (pref === 'VEG' ? 'veg-active' : 'secondary')}
                        disabled={busy}
                        onClick={async () => {
                          const ok = await onSubmitFood?.(m.id, 'VEG')
                          if (ok) {
                            setSavedNotice(
                              `Saved 🥗 Veg for ${m.name}!${freezePassed ? ' (🔒 Frozen immediately)' : ''}`
                            )
                          }
                        }}
                      >
                        🥗 Veg
                      </button>
                      <button
                        type="button"
                        className={'mini-btn food-choice-btn ' + (pref === 'NON_VEG' ? 'nonveg-active' : 'secondary')}
                        disabled={busy}
                        onClick={async () => {
                          const ok = await onSubmitFood?.(m.id, 'NON_VEG')
                          if (ok) {
                            setSavedNotice(
                              `Saved 🍗 Non-Veg for ${m.name}!${freezePassed ? ' (🔒 Frozen immediately)' : ''}`
                            )
                          }
                        }}
                      >
                        🍗 Non-Veg
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function Status({ status }) {
  return (
    <span className={'status ' + (status === 'LIVE' ? 'live' : '')}>
      {status === 'LIVE' ? '● LIVE' : status || 'Loading'}
    </span>
  )
}

function RecenterMap({ center, hasPosition, follow, onUserDrag }) {
  const map = useMap()
  const didInitialZoomRef = useRef(false)
  const isDraggingRef = useRef(false)

  useEffect(() => {
    function handleDragStart() {
      isDraggingRef.current = true
      onUserDrag?.()
    }
    function handleDragEnd() {
      isDraggingRef.current = false
    }
    map.on('dragstart', handleDragStart)
    map.on('dragend', handleDragEnd)
    return () => {
      map.off('dragstart', handleDragStart)
      map.off('dragend', handleDragEnd)
    }
  }, [map, onUserDrag])

  useEffect(() => {
    if (!follow || isDraggingRef.current) return
    if (hasPosition && !didInitialZoomRef.current) {
      didInitialZoomRef.current = true
      map.setView(center, Math.max(map.getZoom(), 14), { animate: true })
    } else {
      map.panTo(center, { animate: true })
    }
  }, [map, center[0], center[1], hasPosition, follow])

  return null
}

function TripStats({ position, destinationLabel, speedKph, routeEstimate, nowMs }) {
  const hasPos = Boolean(position)
  const distMeters = routeEstimate?.distanceMeters
  const arrived = hasPos && distMeters != null && distMeters <= 150

  let speedLabel = '—'
  let speedSub = 'Waiting for GPS'
  if (hasPos) {
    if (speedKph != null && Number.isFinite(speedKph)) {
      const rounded = Math.round(speedKph)
      speedLabel = `${rounded} km/h`
      speedSub = rounded < 3 ? 'Stopped / idling' : 'Moving live'
    } else {
      speedLabel = '0 km/h'
      speedSub = 'Calculating speed…'
    }
  }

  let distLabel = '—'
  let distSub = `to ${destinationLabel}`
  if (hasPos && distMeters != null) {
    if (arrived) {
      distLabel = 'Arrived'
      distSub = `At ${destinationLabel}`
    } else {
      distLabel = formatDistance(distMeters)
      distSub = `${routeEstimate.isRoad ? 'By road' : 'Approx. road'} to ${destinationLabel}`
    }
  }

  let etaLabel = '—'
  let etaSub = 'Waiting for GPS'
  if (hasPos && distMeters != null) {
    if (arrived) {
      etaLabel = 'Arrived'
      etaSub = 'Reached destination'
    } else {
      let etaSeconds = null
      if (routeEstimate.isRoad && routeEstimate.durationSeconds > 0) {
        if (speedKph != null && Number.isFinite(speedKph) && speedKph >= 10) {
          const osrmKph = (distMeters / 1000) / (routeEstimate.durationSeconds / 3600)
          const blendedKph = 0.6 * speedKph + 0.4 * osrmKph
          etaSeconds = ((distMeters / 1000) / blendedKph) * 3600
        } else {
          etaSeconds = routeEstimate.durationSeconds
        }
      } else {
        const fallbackKph = speedKph != null && Number.isFinite(speedKph) && speedKph >= 10 ? speedKph : 40
        etaSeconds = ((distMeters / 1000) / fallbackKph) * 3600
      }
      etaLabel = formatDuration(etaSeconds)
      const arrivalTime = new Date(nowMs + etaSeconds * 1000).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
      etaSub = `Arrives ~${arrivalTime}`
    }
  }

  return (
    <div className="stats-grid">
      <div className="stat-card">
        <span className="stat-label">Bus Speed</span>
        <span className="stat-value">{speedLabel}</span>
        <span className="stat-sub">{speedSub}</span>
      </div>
      <div className="stat-card">
        <span className="stat-label">Distance Left</span>
        <span className="stat-value">{distLabel}</span>
        <span className="stat-sub">{distSub}</span>
      </div>
      <div className="stat-card">
        <span className="stat-label">Est. Arrival</span>
        <span className="stat-value">{etaLabel}</span>
        <span className="stat-sub">{etaSub}</span>
      </div>
    </div>
  )
}

function BusMap({
  position,
  center,
  trail,
  plannedRoute,
  destinationCoords,
  destinationLabel,
  follow,
  onUserDrag,
  isLive,
  speedKph,
}) {
  const headingDeg = useMemo(() => computeTrailHeading(trail), [trail])
  const busIcon = useMemo(
    () => createBusNavigationIcon(isLive, headingDeg),
    [isLive, headingDeg == null ? null : Math.round(headingDeg / 5) * 5]
  )

  return (
    <div className="map">
      <MapContainer center={center} zoom={position ? 14 : 12} scrollWheelZoom>
        <RecenterMap
          center={center}
          hasPosition={Boolean(position)}
          follow={follow}
          onUserDrag={onUserDrag}
        />
        <TileLayer
          attribution="&copy; OpenStreetMap contributors"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {plannedRoute && plannedRoute.length > 1 && (
          <Polyline
            positions={plannedRoute}
            pathOptions={{ color: '#0f2342', weight: 3, opacity: 0.55, dashArray: '8 8' }}
          />
        )}
        {trail && trail.length > 1 && (
          <Polyline positions={trail} pathOptions={{ color: '#6e1123', weight: 4, opacity: 0.85 }} />
        )}
        {destinationCoords && (
          <Marker position={destinationCoords} icon={destinationIcon}>
            <Popup>
              <b>{destinationLabel}</b>
              <div>Picnic Destination</div>
            </Popup>
          </Marker>
        )}
        {position && (
          <Marker position={position} icon={busIcon}>
            <Popup>
              <div>
                <b>ULC Picnic Bus</b>
                {speedKph != null && Number.isFinite(speedKph) && (
                  <div>Speed: {Math.round(speedKph)} km/h</div>
                )}
                <a
                  className="popup-nav"
                  href={`https://www.google.com/maps/search/?api=1&query=${position[0]},${position[1]}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open in Google Maps ↗
                </a>
              </div>
            </Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  )
}
