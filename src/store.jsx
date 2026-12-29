import { createContext, useContext, useEffect, useMemo, useReducer, useState } from 'react'
import { buildSeed, CATEGORIES, BASE_TREND, BASE_DEPTS, BASE_NOTIFICATIONS, OFFICERS } from './data.js'
import { maskPhone, cleanLine } from './security.js'
import { apiRequest, bootstrapSession, login as apiLogin, demoLogin as apiDemoLogin, logout as apiLogout,
  setAuthChangeHandler, setSessionExpiredHandler } from './api/client.js'

const KEY = 'the-loop-v1'

const DEFAULT_USER = { signedIn: false, name: 'Onkar Mukewar', citizenId: 'C-78432', phone: '+91 98••• ••210', role: 'citizen' }

function initialState() {
  return {
    grievances: buildSeed(),
    user: DEFAULT_USER,
    notifications: BASE_NOTIFICATIONS,
    depts: BASE_DEPTS,
    trend: BASE_TREND,
    theme: 'dark',
    themeSet: false,
  }
}

// Only keep saved records that have the fields the UI needs.
function cleanGrievances(list) {
  if (!Array.isArray(list)) return []
  return list.filter(
    (g) => g && typeof g === 'object' && typeof g.id === 'string' && typeof g.title === 'string' && Array.isArray(g.events),
  )
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return initialState()
    const s = JSON.parse(raw)
    if (!s || typeof s !== 'object') return initialState()
    const grievances = cleanGrievances(s.grievances)
    if (!grievances.length) return initialState()
    const base = initialState()
    const merged = { ...base, ...s, grievances }
    if (!Array.isArray(merged.notifications)) merged.notifications = base.notifications
    if (!Array.isArray(merged.depts) || !merged.depts.length) merged.depts = base.depts
    if (!Array.isArray(merged.trend) || !merged.trend.length) merged.trend = base.trend

    const savedUser = merged.user && typeof merged.user === 'object' ? merged.user : {}
    merged.user = { ...DEFAULT_USER, ...savedUser }
    merged.user.name = cleanLine(merged.user.name).slice(0, 60) || DEFAULT_USER.name
    merged.user.phone = cleanLine(merged.user.phone).slice(0, 24) || DEFAULT_USER.phone
    merged.user.signedIn = merged.user.signedIn === true
    if (!['citizen', 'officer'].includes(merged.user.role)) merged.user.role = 'citizen'

    // Dark mode is the default until the user picks a mode themselves.
    merged.themeSet = s.themeSet === true
    merged.theme = merged.themeSet && s.theme === 'light' ? 'light' : 'dark'
    return merged
  } catch {
    return initialState()
  }
}

function bumpTrend(trend, delta) {
  if (trend.some((t) => t.m === 'Dec')) {
    return trend.map((t) => (t.m === 'Dec' ? { ...t, v: Math.max(0, Math.min(100, t.v + delta)) } : t))
  }
  return [...trend, { m: 'Dec', v: Math.max(0, Math.min(100, 92 + delta)) }]
}

let nextId = 78901
function newTrackingId(existing) {
  let id
  do {
    nextId += Math.floor(Math.random() * 7) + 1
    id = 'GR-2026-' + (nextId % 100000)
  } while (existing.some((g) => g.id === id))
  return id
}

function reducer(state, action) {
  switch (action.type) {
    case 'FILE': {
      const { categoryId, description, evidence, title } = action.payload
      // Only the citizen role can file a grievance.
      if (state.user.role === 'officer') return state
      const cat = CATEGORIES.find((c) => c.id === categoryId) || CATEGORIES.find((c) => c.id === 'other') || CATEGORIES[CATEGORIES.length - 1]
      const dept = cat.dept
      const officer = OFFICERS[dept]
      const now = new Date().toISOString()
      const id = action.payload.id && !state.grievances.some((g) => g.id === action.payload.id) ? action.payload.id : newTrackingId(state.grievances)
      const doc = {
        id,
        title: title || cat.label + ' Issue',
        categoryId: cat.id,
        description,
        location: action.payload.location || null,
        dept,
        officer,
        priority: categoryId === 'roads' || categoryId === 'traffic' || categoryId === 'electricity' ? 'High' : 'Medium',
        status: 'filed',
        filedAt: now,
        lastUpdateAt: now,
        slaDays: cat.slaDays,
        image: cat.image || null,
        events: [{ at: now, title: 'Complaint Filed', note: 'Grievance recorded and tracking ID issued. Awaiting department assignment.', actor: 'Citizen' }],
        resolution: null,
        verification: null,
        evidence: evidence || [],
      }
      return {
        ...state,
        grievances: [doc, ...state.grievances],
        notifications: [
          { id: 'n-' + Date.now(), text: id + ': Grievance filed. Department assignment starts the SLA clock.', at: 'filed', read: false },
          ...state.notifications,
        ],
      }
    }
    case 'SIMULATE_PROGRESS': {
      // Demo helper: move a filed / assigned / in_progress case one step forward.
      const g = state.grievances.find((x) => x.id === action.id)
      if (!g) return state
      const now = new Date().toISOString()
      let next
      if (g.status === 'filed') {
        next = {
          ...g,
          status: 'assigned',
          events: [...g.events, { at: now, title: 'Assigned to ' + g.dept, note: 'Officer ' + g.officer + ' assigned. SLA clock started.', actor: 'System' }],
        }
      } else if (g.status === 'assigned') {
        next = {
          ...g,
          status: 'in_progress',
          events: [...g.events, { at: now, title: 'Officer Responded', note: 'Site inspection scheduled and action plan recorded.', actor: g.officer }],
        }
      } else if (g.status === 'in_progress' || g.status === 'disputed') {
        next = {
          ...g,
          status: 'resolved',
          lastUpdateAt: now,
          events: [
            ...g.events,
            { at: now, title: 'Action + Evidence Recorded', note: 'Officer attached proof of action to the resolution claim.', actor: g.officer },
            { at: now, title: 'Awaiting Citizen Verification', note: 'Officer marked this case resolved. Your confirmation is required to close it.', actor: g.officer },
          ],
          resolution: {
            claimedAt: now,
            remark: g.status === 'disputed'
              ? 'Re-inspection done after dispute. Defective patch removed and the road re-laid.'
              : 'Work completed and verified on site by the assigned officer.',
            evidence: [{ name: 'site-photo.jpg', size: '980 KB' }],
          },
        }
      } else return state
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === g.id ? { ...next, lastUpdateAt: now } : x)),
      }
    }
    case 'OFFICER_ASSIGN': {
      if (state.user.role !== 'officer') return state
      const { id, officer } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || g.status !== 'filed') return state
      const now = new Date().toISOString()
      const updated = {
        ...g,
        status: 'assigned',
        officer: officer || g.officer,
        lastUpdateAt: now,
        events: [...g.events, { at: now, title: 'Assigned to ' + g.dept, note: 'Officer ' + (officer || g.officer) + ' assigned. SLA clock started.', actor: 'System' }],
      }
      return { ...state, grievances: state.grievances.map((x) => (x.id === id ? updated : x)) }
    }
    case 'OFFICER_ACT': {
      if (state.user.role !== 'officer') return state
      const { id, note, evidenceName } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || !['assigned', 'in_progress', 'disputed'].includes(g.status)) return state
      const now = new Date().toISOString()
      const added = []
      if (note && note.trim()) added.push({ at: now, title: 'Action Recorded', note: note.trim(), actor: g.officer })
      if (evidenceName) added.push({ at: now, title: 'Evidence Uploaded', note: 'File: ' + evidenceName + ' attached to the action log.', actor: g.officer })
      if (!added.length) return state
      const updated = {
        ...g,
        status: 'in_progress',
        lastUpdateAt: now,
        evidence: evidenceName ? [...(g.evidence || []), { name: evidenceName, size: '1.0 MB' }] : g.evidence || [],
        events: [...g.events, ...added],
      }
      return { ...state, grievances: state.grievances.map((x) => (x.id === id ? updated : x)) }
    }
    case 'OFFICER_RESOLVE': {
      if (state.user.role !== 'officer') return state
      const { id, remark, evidenceName } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || !['assigned', 'in_progress', 'disputed'].includes(g.status)) return state
      const now = new Date().toISOString()
      const files = [{ name: evidenceName || 'site-photo.jpg', size: '1.0 MB' }]
      const updated = {
        ...g,
        status: 'resolved',
        lastUpdateAt: now,
        resolution: { claimedAt: now, remark: remark.trim(), evidence: files },
        events: [
          ...g.events,
          { at: now, title: 'Action + Evidence Recorded', note: 'Officer attached proof of action to the resolution claim.', actor: g.officer },
          { at: now, title: 'Awaiting Citizen Verification', note: 'Officer marked this case resolved. Citizen confirmation is required to close it.', actor: g.officer },
        ],
      }
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === id ? updated : x)),
        notifications: [
          { id: 'n-' + Date.now(), text: 'Officer marked ' + g.id + ' as resolved. Citizen verification is pending.', at: 'resolved', read: false },
          ...state.notifications,
        ],
      }
    }
    case 'VERIFY': {
      // Only the citizen role can confirm a closure.
      if (state.user.role === 'officer') return state
      const { id, note, rating } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || g.status !== 'resolved') return state
      const now = new Date().toISOString()
      const updated = {
        ...g,
        status: 'verified',
        lastUpdateAt: now,
        events: [...g.events, { at: now, title: 'Citizen Verified', note: 'Citizen confirmed the fix. Case closed as Verified Resolved.', actor: 'Citizen' }],
        verification: { outcome: 'verified', at: now, note: note || 'Issue is fixed.', rating: rating || 5 },
      }
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === id ? updated : x)),
        trend: bumpTrend(state.trend, 1),
        depts: state.depts.map((d) => (d.full === g.dept || d.name === g.dept ? { ...d, score: Math.min(100, d.score + 1) } : d)),
      }
    }
    case 'DISPUTE': {
      if (state.user.role === 'officer') return state
      const { id, reason } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || g.status !== 'resolved') return state
      const now = new Date().toISOString()
      const updated = {
        ...g,
        status: 'disputed',
        lastUpdateAt: now,
        events: [
          ...g.events,
          { at: now, title: 'Citizen Disputed Closure', note: 'Citizen reported: "' + (reason || 'The issue is not fixed.') + '" Case reopened for review.', actor: 'Citizen' },
        ],
        verification: { outcome: 'disputed', at: now, note: reason || 'The issue is not fixed.', rating: 1 },
      }
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === id ? updated : x)),
        trend: bumpTrend(state.trend, -3),
        depts: state.depts.map((d) => (d.full === g.dept || d.name === g.dept ? { ...d, score: Math.max(50, d.score - 3) } : d)),
      }
    }
    case 'READ_NOTIFICATIONS':
      return { ...state, notifications: state.notifications.map((n) => ({ ...n, read: true })) }
    case 'SIGN_IN': {
      // Keep only what the UI needs. The phone number is stored masked.
      const name = cleanLine(action.payload?.name).slice(0, 60) || state.user.name
      const phone = maskPhone(action.payload?.phone) || state.user.phone
      const role = action.payload?.role === 'officer' ? 'officer' : 'citizen'
      return { ...state, user: { ...state.user, signedIn: true, name, phone, role } }
    }
    case 'SESSION_USER': {
      const account = action.payload
      if (!account) return { ...state, user: { ...DEFAULT_USER, signedIn: false, role: 'citizen' } }
      return {
        ...state,
        user: {
          ...state.user,
          signedIn: true,
          name: account.name || account.email || state.user.name,
          email: account.email || '',
          citizenId: account.citizenId || state.user.citizenId,
          phone: '',
          role: account.role || 'citizen',
        },
      }
    }
    case 'SIGN_OUT':
      return { ...state, user: { ...state.user, signedIn: false, role: 'citizen' } }
    case 'SET_ROLE':
      return { ...state, user: { ...state.user, role: action.role === 'officer' ? 'officer' : 'citizen' } }
    case 'THEME':
      return { ...state, theme: action.theme === 'light' ? 'light' : 'dark', themeSet: true }
    case 'RESET':
      return initialState()
    default:
      return state
  }
}

const Ctx = createContext(null)

function roleForUi(role) {
  if (role === 'OFFICER') return 'officer'
  if (role === 'ASSIGNER') return 'assigner'
  if (role === 'OVERSIGHT') return 'oversight'
  return 'citizen'
}

export function AppProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, load)
  const [session, setSession] = useState({ status: 'loading', user: null })

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* storage full or blocked: prototype still works in memory */
    }
  }, [state])

  useEffect(() => {
    const dark = state.theme === 'dark'
    document.documentElement.classList.toggle('dark', dark)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1b1411' : '#fbf4ec')
  }, [state.theme])

  useEffect(() => {
    let cancelled = false
    const apply = (user) => {
      if (cancelled) return
      setSession({ status: 'ready', user: user || null })
    }
    bootstrapSession().then(apply).catch(() => apply(null))
    setSessionExpiredHandler(() => apply(null))
    const stop = setAuthChangeHandler((type) => {
      if (type === 'session-changed') {
        bootstrapSession().then(apply).catch(() => apply(null))
      } else {
        apply(null)
      }
    })
    return () => {
      cancelled = true
      try { stop?.() } catch {}
    }
  }, [])

  useEffect(() => {
    if (session.status !== 'ready') return
    if (!session.user) {
      dispatch({ type: 'SESSION_USER', payload: null })
      return
    }
    dispatch({
      type: 'SESSION_USER',
      payload: {
        name: session.user.displayName || session.user.email,
        email: session.user.email,
        role: roleForUi(session.user.role),
      },
    })
  }, [session])

  const signIn = async (email, password) => {
    const data = await apiLogin(email, password)
    setSession({ status: 'ready', user: data.user || null })
    return data.user
  }

  const signInDemo = async (account) => {
    const data = await apiDemoLogin(account)
    setSession({ status: 'ready', user: data.user || null })
    return data.user
  }

  const signOut = async () => {
    try { await apiLogout() } finally {
      setSession({ status: 'ready', user: null })
      dispatch({ type: 'SIGN_OUT' })
    }
  }

  const api = useMemo(() => ({ state, dispatch, session, signIn, signInDemo, signOut, apiRequest }), [state, session])
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useApp() {
  return useContext(Ctx)
}

// ---------- shared helpers ----------

export function fmtDate(iso) {
  const d = new Date(iso)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  let h = d.getHours()
  const m = String(d.getMinutes()).padStart(2, '0')
  const ap = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  return `${d.getDate()} ${months[d.getMonth()]}, ${h}:${m} ${ap}`
}

export function fmtTime(iso) {
  const d = new Date(iso)
  let h = d.getHours()
  const m = String(d.getMinutes()).padStart(2, '0')
  const ap = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  return `${h}:${m} ${ap}`
}

export function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60000) return 'just now'
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return mins + 'm ago'
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return hrs + 'h ago'
  const days = Math.floor(hrs / 24)
  return days + 'd ago'
}

export function slaInfo(g) {
  if (g.slaDays == null) return { due: null, text: 'Awaiting assignment', overdue: false, done: g.status === 'verified' }
  const due = new Date(g.filedAt).getTime() + g.slaDays * 86400000
  const left = due - Date.now()
  if (g.status === 'verified') return { due, text: 'Closed on time', overdue: false, done: true }
  if (g.status === 'disputed') return { due, text: 'Review pending', overdue: true }
  if (left < 0) {
    const h = Math.floor(-left / 3600000)
    return { due, text: 'Overdue by ' + (h >= 24 ? Math.floor(h / 24) + ' days' : Math.max(1, h) + ' hours'), overdue: true }
  }
  const days = Math.ceil(left / 86400000)
  if (days <= 1) return { due, text: 'Due today', overdue: false, urgent: true }
  return { due, text: 'in ' + days + ' days', overdue: false }
}

export function derive(state) {
  const gs = state.grievances
  const verified = gs.filter((g) => g.status === 'verified').length
  const active = gs.filter((g) => g.status !== 'verified').length
  const awaiting = gs.filter((g) => g.status === 'resolved')
  const recent = [...gs].sort((a, b) => new Date(b.lastUpdateAt) - new Date(a.lastUpdateAt)).slice(0, 3)
  const unread = state.notifications.filter((n) => !n.read).length

  // Public verification rate: baseline 92, shifts with new citizen decisions.
  const trend = state.trend.some((t) => t.m === 'Dec') ? state.trend : [...state.trend, { m: 'Dec', v: 92 }]
  const verifiedRate = trend[trend.length - 1].v
  return { verified, active, awaiting, recent, unread, verifiedRate, trend, total: gs.length }
}
