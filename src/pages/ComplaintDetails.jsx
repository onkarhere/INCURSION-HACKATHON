import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, User, Building2, Clock, Check, ShieldCheck, ShieldAlert, Star, FastForward, FileText, MapPin, RotateCcw, Download } from 'lucide-react'
import { useApp, fmtDate, fmtTime } from '../store.jsx'
import { navigate } from '../router.js'
import { Sheet, FieldError } from '../components/ui.jsx'
import { LIMITS, cleanInput, validateReason, useActionGuard } from '../security.js'

const PRIORITY_STYLE = {
  High: { cls: 'bg-dangersoft text-danger', label: 'High Priority' },
  Medium: { cls: 'bg-ambersoft text-amber', label: 'Medium Priority' },
  Low: { cls: 'bg-bluesoft text-blue', label: 'Low Priority' },
}

function VerifySheet({ g, open, onClose, onDone }) {
  const { dispatch, apiRequest } = useApp()
  const [rating, setRating] = useState(5)
  const [note, setNote] = useState('')
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [busy, run] = useActionGuard()
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const confirm = () =>
    run(async () => {
      setError('')
      const text = cleanInput(note).trim()
      if (g.live) {
        try {
          const res = await apiRequest(`/api/grievances/${encodeURIComponent(g.id)}/verification`, {
            method: 'POST',
            body: { expectedVersion: g.version, rating, ...(text ? { comment: text } : {}) },
          })
          if (!res?.data) throw new Error('The server did not confirm your response.')
        } catch (err) {
          setError(err?.message || 'Your verification could not be saved. Try again.')
          return false
        }
        onDone?.()
      } else {
        dispatch({ type: 'VERIFY', payload: { id: g.id, note: text, rating } })
      }
      setDone(true)
      timer.current = setTimeout(() => {
        setDone(false)
        onClose()
      }, 1400)
      return true
    })

  return (
    <Sheet open={open} onClose={onClose} title="Confirm the fix">
      {done ? (
        <div className="animate-pop py-8 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-sagesoft text-sage">
            <Check className="h-8 w-8" strokeWidth={2.8} />
          </span>
          <p className="mt-4 font-serif text-2xl font-semibold text-ink">Verified Resolved</p>
          <p className="mt-1 text-sm text-muted">Your confirmation is recorded in the audit history.</p>
        </div>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-muted">
            You are confirming that the issue in <strong className="text-ink">{g.trackingId || g.id}</strong> is fixed. This closes the case as <strong className="text-ink">Verified Resolved</strong>.
          </p>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Rate the resolution</p>
          <div className="mt-2 flex gap-1.5" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} onClick={() => setRating(n)} aria-label={n + ' star'} aria-checked={rating === n} role="radio" className="grid h-11 w-11 place-items-center rounded-xl active:bg-surface2">
                <Star className={'h-8 w-8 ' + (n <= rating ? 'fill-amber text-amber' : 'text-line')} />
              </button>
            ))}
          </div>
          <label htmlFor="verify-note" className="mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">Comment (optional)</label>
          <textarea
            id="verify-note"
            rows={3}
            value={note}
            maxLength={LIMITS.reasonMax}
            onChange={(e) => setNote(cleanInput(e.target.value).slice(0, LIMITS.reasonMax))}
            placeholder="What was fixed?"
            className="mt-1.5 w-full resize-none rounded-2xl border border-line bg-bg px-4 py-3 text-base leading-relaxed text-ink outline-none focus:border-clay sm:text-sm"
          />
          {error && <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-dangersoft px-3 py-2 text-sm text-danger">{error}</p>}
          <button
            onClick={confirm}
            disabled={busy || done}
            aria-busy={busy}
            className="mt-5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-sage px-6 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" /> {busy ? 'Confirming...' : 'Confirm & Verify Resolution'}
          </button>
        </>
      )}
    </Sheet>
  )
}

function DisputeSheet({ g, open, onClose, onDone }) {
  const { dispatch, apiRequest } = useApp()
  const [reason, setReason] = useState('')
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [busy, run] = useActionGuard()
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const quick = ['Work is not done', 'Only partially fixed', 'Problem has returned']
  const reasonErr = validateReason(reason)

  const confirm = () =>
    run(async () => {
      if (validateReason(reason)) return false
      setError('')
      const text = cleanInput(reason).trim()
      if (g.live) {
        const reasonCode = /partial/i.test(text) ? 'PARTIALLY_FIXED' : /return/i.test(text) ? 'PROBLEM_RETURNED' : 'WORK_NOT_DONE'
        try {
          const res = await apiRequest(`/api/grievances/${encodeURIComponent(g.id)}/disputes`, {
            method: 'POST',
            body: { expectedVersion: g.version, reasonCode, explanation: text },
          })
          if (!res?.data) throw new Error('The server did not confirm your response.')
        } catch (err) {
          setError(err?.message || 'Your dispute could not be saved. Try again.')
          return false
        }
        onDone?.()
      } else {
        dispatch({ type: 'DISPUTE', payload: { id: g.id, reason: text } })
      }
      setDone(true)
      timer.current = setTimeout(() => {
        setDone(false)
        onClose()
      }, 1400)
      return true
    })

  return (
    <Sheet open={open} onClose={onClose} title="Dispute this closure">
      {done ? (
        <div className="animate-pop py-8 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-dangersoft text-danger">
            <RotateCcw className="h-8 w-8" strokeWidth={2.4} />
          </span>
          <p className="mt-4 font-serif text-2xl font-semibold text-ink">Case Reopened</p>
          <p className="mt-1 text-sm text-muted">Your dispute is recorded. The officer must act again before the case can close.</p>
        </div>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-muted">
            Rejecting the closure reopens <strong className="text-ink">{g.trackingId || g.id}</strong>. The dispute stays in the audit history and the case cannot become Verified Resolved until you accept a new fix.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {quick.map((q) => (
              <button key={q} onClick={() => setReason(q)} className="min-h-[40px] rounded-full border border-line bg-bg px-4 text-xs font-medium text-ink hover:border-clay">
                {q}
              </button>
            ))}
          </div>
          <label htmlFor="dispute-reason" className="mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">What is still wrong?</label>
          <textarea
            id="dispute-reason"
            rows={3}
            value={reason}
            maxLength={LIMITS.reasonMax}
            onChange={(e) => setReason(cleanInput(e.target.value).slice(0, LIMITS.reasonMax))}
            placeholder="Tell the review officer what is still wrong..."
            className="mt-1.5 w-full resize-none rounded-2xl border border-line bg-bg px-4 py-3 text-base leading-relaxed text-ink outline-none focus:border-clay sm:text-sm"
          />
          {reason.length > 0 && <FieldError>{reasonErr}</FieldError>}
          {error && <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-dangersoft px-3 py-2 text-sm text-danger">{error}</p>}
          <button
            onClick={confirm}
            disabled={busy || done || !!reasonErr}
            aria-busy={busy}
            className="mt-5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-danger px-6 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
          >
            <ShieldAlert className="h-4 w-4" /> {busy ? 'Reopening...' : 'Reopen Case'}
          </button>
          <p className="mt-3 text-center text-xs text-muted">Silence is never approval. No reply keeps the case unverified.</p>
        </>
      )}
    </Sheet>
  )
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const LIVE_STATUS = {
  FILED: 'filed', ASSIGNED: 'assigned', IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'resolved', DISPUTED: 'disputed', VERIFIED_RESOLVED: 'verified',
}
const niceEvent = (value = '') => value.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
const liveSize = (bytes) => {
  const value = Number(bytes) || 0
  if (value >= 1048576) return (value / 1048576).toFixed(1) + ' MB'
  return Math.max(1, Math.round(value / 1024)) + ' KB'
}

function liveToCase(d) {
  const attempts = d.resolutionAttempts || []
  const last = attempts[attempts.length - 1]
  const evidence = (d.evidence || []).map((e) => ({ id: e.id, name: e.filename || e.original_filename || 'evidence', size: liveSize(e.sizeBytes ?? e.size_bytes) }))
  const resolution = last ? {
    claimedAt: last.submittedAt,
    remark: last.claimText,
    evidence: (d.evidence || []).filter((e) => e.resolutionAttemptId === last.id).map((e) => ({ id: e.id, name: e.filename || 'evidence', size: liveSize(e.sizeBytes) })),
  } : null
  let verification = null
  if (last?.verification) {
    const v = last.verification
    verification = v.outcome === 'ACCEPT'
      ? { outcome: 'verified', at: v.respondedAt, note: v.note || 'No comment', rating: v.rating || 5 }
      : { outcome: 'disputed', at: v.respondedAt, note: last.dispute?.explanation || v.note || 'Closure disputed', rating: v.rating }
  }
  const loc = d.location || {}
  const hasCoords = loc.latitude !== null && loc.latitude !== undefined && loc.longitude !== null && loc.longitude !== undefined
  const activeAssignment = [...(d.assignments || [])].reverse().find((a) => !a.ended_at && !a.endedAt)
  return {
    id: d.id,
    trackingId: d.trackingId,
    title: d.title,
    categoryId: d.category,
    description: d.description,
    priority: d.priority ? d.priority[0] + d.priority.slice(1).toLowerCase() : 'Medium',
    status: LIVE_STATUS[d.status] || 'filed',
    filedAt: d.filedAt,
    lastUpdateAt: d.updatedAt,
    dept: d.department,
    officer: activeAssignment?.officer || 'Department officer',
    location: {
      address: loc.address || '',
      landmark: loc.landmark || '',
      city: loc.city || '',
      coords: hasCoords ? { lat: Number(loc.latitude), lng: Number(loc.longitude) } : null,
    },
    events: (d.timeline || []).map((e) => ({ at: e.createdAt, title: e.publicTitle || niceEvent(e.type), note: e.publicNote || '', actor: 'System' })),
    evidence,
    resolution,
    verification,
    version: d.version,
    live: true,
  }
}

export default function ComplaintDetails({ id }) {
  const { state, dispatch, session, apiRequest } = useApp()
  const isLiveId = UUID_RE.test(id || '')
  const [live, setLive] = useState({ loading: isLiveId, error: '', data: null })
  const [revision, setRevision] = useState(0)
  const [sheet, setSheet] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const [downloadError, setDownloadError] = useState('')

  const downloadEvidence = async (evidenceId, name) => {
    setDownloadError('')
    try {
      const blob = await apiRequest('/api/evidence/' + encodeURIComponent(evidenceId), { responseType: 'blob' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name || 'evidence'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setDownloadError(error?.message || 'The file could not be downloaded.')
    }
  }

  useEffect(() => {
    if (!isLiveId) return
    let active = true
    setLive((prev) => ({ ...prev, loading: !prev.data, error: '' }))
    apiRequest('/api/grievances/' + encodeURIComponent(id))
      .then((response) => {
        if (!active) return
        if (!response?.data?.id) throw new Error('The grievance response was invalid.')
        setLive({ loading: false, error: '', data: liveToCase(response.data) })
      })
      .catch((error) => {
        if (!active) return
        setLive({ loading: false, error: error?.status === 401 ? 'Sign in with the citizen account that filed this complaint.' : (error?.message || 'This grievance could not be loaded.'), data: null })
      })
    return () => { active = false }
  }, [id, isLiveId, apiRequest, revision])

  const g = isLiveId ? live.data : state.grievances.find((x) => x.id.toUpperCase() === (id || '').toUpperCase())

  if (isLiveId && live.loading && !g) {
    return (
      <div className="mx-auto max-w-[620px] px-5 pb-10 pt-10">
        <div className="rounded-3xl border border-line bg-surface p-8 text-center text-sm text-muted" role="status">Loading complaint details...</div>
      </div>
    )
  }

  if (isLiveId && live.error && !g) {
    return (
      <div className="mx-auto max-w-[620px] px-5 pb-10 pt-10">
        <div className="rounded-3xl border border-line bg-surface p-8 text-center">
          <p className="font-serif text-2xl font-semibold">Complaint not available</p>
          <p className="mt-2 text-sm text-muted">{live.error}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={() => setRevision((n) => n + 1)} className="min-h-[48px] rounded-full bg-brand px-6 text-sm font-semibold text-brandink">Try again</button>
            <button onClick={() => navigate('track')} className="min-h-[48px] rounded-full border border-line px-6 text-sm font-semibold text-ink">Search complaints</button>
          </div>
        </div>
      </div>
    )
  }

  if (!g) {
    return (
      <div className="complaint-details -mb-28 min-h-screen bg-bg px-5 pb-36 pt-10 text-ink md:mb-0 md:pb-10">
        <div className="mx-auto max-w-[620px]">
          <a href="#/track" className="inline-flex items-center gap-3 text-[19px] font-semibold">
            <ArrowLeft className="h-6 w-6" /> Complaint Details
          </a>
          <div className="mt-8 rounded-3xl border border-line bg-surface p-8 text-center">
            <p className="font-serif text-2xl font-semibold">Complaint not found</p>
            <p className="mt-2 text-sm text-muted">This tracking ID does not exist in the demo records.</p>
            <button onClick={() => navigate('track')} className="mt-5 min-h-[48px] rounded-full bg-brand px-6 text-sm font-semibold text-brandink">
              Search complaints
            </button>
          </div>
        </div>
      </div>
    )
  }

  const displayId = g.trackingId || g.id
  const canRespond = g.live ? session?.user?.role === 'CITIZEN' : state.user.role === 'citizen'
  const pr = PRIORITY_STYLE[g.priority] || PRIORITY_STYLE.Medium
  const events = showAll || g.events.length <= 4 ? g.events : g.events.slice(0, 4)
  const statusLabel = { filed: 'Filed – Awaiting Assignment', assigned: 'Assigned to Officer', in_progress: 'Work in Progress', resolved: 'Awaiting Citizen Verification', verified: 'Verified Resolved', disputed: 'Closure Disputed – Under Review' }[g.status]
  const statusColor = g.status === 'verified' ? 'var(--sage)' : g.status === 'disputed' ? 'var(--danger)' : 'var(--amber)'
  const evidenceFiles = g.resolution?.evidence?.length ? g.resolution.evidence : g.evidence || []

  return (
    <div className="complaint-details relative -mb-28 min-h-screen bg-bg pb-28 text-ink md:mb-0 md:pb-0">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-bg2 to-transparent" />
      <div className="relative mx-auto max-w-[1240px] px-5 pb-12 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
        <div className="flex items-center gap-3">
          <a href={'#/track/' + displayId} aria-label="Back to tracking" className="grid h-10 w-10 place-items-center rounded-full hover:bg-surface2">
            <ArrowLeft className="h-5 w-5" />
          </a>
          <h1 className="whitespace-nowrap text-[19px] font-semibold md:font-serif md:text-[28px] md:font-semibold">Complaint Details</h1>
          <span className="ml-auto whitespace-nowrap font-serif text-[13px] font-bold tracking-wide text-clay md:text-[16px]">{displayId}</span>
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-2 lg:grid-cols-[1.15fr_1fr] lg:gap-6">
          {/* Before / After */}
          <div className="order-1 grid grid-cols-2 gap-3 md:col-start-1 md:row-start-1">
            {[
              { label: 'Before', src: g.before },
              { label: 'After', src: g.after },
            ].map((b) => (
              <div key={b.label} className="relative aspect-[4/3] overflow-hidden rounded-[22px] border border-line bg-gradient-to-br from-bg2 to-surface2">
                {b.src ? (
                  <img src={b.src} alt={b.label + ' photo'} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center text-muted">
                    <div className="text-center">
                      <MapPin className="mx-auto h-6 w-6" />
                      <p className="mt-1 text-xs">No {b.label.toLowerCase()} photo yet</p>
                    </div>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-6 text-center">
                  <span className="text-[13px] font-semibold text-white">{b.label}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Title + description */}
          <div className="order-2 md:col-start-1 md:row-start-2">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-serif text-[26px] font-semibold leading-tight md:text-[30px] lg:text-[34px]">{g.title}</h2>
              <span className={'mt-1 shrink-0 rounded-full px-3 py-1 text-[11.5px] font-bold ' + pr.cls}>
                {pr.label}
              </span>
            </div>
            <p className="mt-1.5 text-[13.5px] text-muted">Filed on {fmtDate(g.filedAt)} · {g.categoryId.charAt(0).toUpperCase() + g.categoryId.slice(1)}</p>
            <p className="mt-3 text-[14.5px] leading-relaxed text-muted md:text-[15px]">{g.description}</p>
            {g.location && (g.location.address || g.location.coords) && (
              <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-line bg-surface px-4 py-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
                <div className="min-w-0 text-[13px] leading-relaxed text-muted">
                  <p className="font-semibold text-ink">{[g.location.address, g.location.landmark, g.location.city].filter(Boolean).join(', ') || 'Shared GPS location'}</p>
                  {g.location.coords && (
                    <a
                      href={'https://www.google.com/maps?q=' + g.location.coords.lat + ',' + g.location.coords.lng}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-clay hover:underline"
                    >
                      GPS {g.location.coords.lat}, {g.location.coords.lng} · Open in Maps
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Meta */}
          <div className="order-3 space-y-4 rounded-[24px] border border-line bg-surface p-5 md:col-start-2 md:row-start-1">
            <div className="flex items-start gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-clay">
                <User className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[12px] text-muted">Assigned Officer</p>
                <p className="text-[15px] font-semibold">{g.officer}</p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-clay">
                <Building2 className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[12px] text-muted">Department</p>
                <p className="text-[15px] font-semibold">{g.dept}</p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ambersoft text-clay">
                <Clock className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[12px] text-muted">Current Status</p>
                <p className="text-[15px] font-semibold" style={{ color: statusColor }}>{statusLabel}</p>
              </div>
            </div>
          </div>

          {/* Verification block */}
          <div className="order-4 md:col-start-2 md:row-start-2">
            {g.status === 'resolved' && (
              <div className="rounded-[24px] border border-amber bg-ambersoft p-5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-amber" />
                  <p className="text-[15px] font-bold text-ink">Was this really resolved?</p>
                </div>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                  <span className="font-semibold text-ink">Officer’s claim:</span> {g.resolution?.remark || 'Work completed.'}
                </p>
                <p className="mt-1 text-[12px] text-muted">Claimed on {fmtDate(g.resolution?.claimedAt || g.lastUpdateAt)}. The case stays unverified until you respond.</p>
                {!canRespond ? (
                  <p className="mt-4 rounded-2xl border border-line bg-surface px-4 py-3 text-[12.5px] leading-relaxed text-muted">
                    {session?.user?.role === 'CITIZEN' || state.user.role === 'citizen'
                      ? 'Only the citizen who filed this complaint can confirm or dispute this closure.'
                      : 'Sign in with the citizen account that filed this complaint to confirm or dispute this closure.'}
                  </p>
                ) : (
                  <div className="mt-4 grid gap-2.5 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
                    <button onClick={() => setSheet('verify')} className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-sage px-5 text-sm font-bold text-white transition hover:opacity-90">
                      <Check className="h-4 w-4" strokeWidth={3} /> Yes, it’s fixed
                    </button>
                    <button onClick={() => setSheet('dispute')} className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full border border-danger bg-transparent px-5 text-sm font-bold text-danger transition hover:bg-danger hover:text-white">
                      <ShieldAlert className="h-4 w-4" /> No, still not fixed
                    </button>
                  </div>
                )}
              </div>
            )}

            {g.status === 'verified' && (
              <div className="rounded-[24px] border border-sage bg-sagesoft p-5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-sage" />
                  <p className="text-[15px] font-bold">Verified Resolved</p>
                  <span className="ml-auto text-[12px] text-muted">{fmtDate(g.verification.at)}</span>
                </div>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">Citizen confirmed: “{g.verification.note}”</p>
                <div className="mt-2 flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} className={'h-4 w-4 ' + (n <= (g.verification.rating || 5) ? 'fill-amber text-amber' : 'text-line')} />
                  ))}
                </div>
                <p className="mt-2 text-[12px] text-muted">Officer claim and citizen verification are stored as separate records.</p>
              </div>
            )}

            {g.status === 'disputed' && (
              <div className="rounded-[24px] border border-danger bg-dangersoft p-5">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-danger" />
                  <p className="text-[15px] font-bold">Closure Disputed</p>
                  <span className="ml-auto text-[12px] text-muted">{fmtDate(g.verification.at)}</span>
                </div>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">Citizen disputed: “{g.verification?.note}”</p>
                <p className="mt-1 text-[12px] text-muted">The case is reopened. It cannot close until the officer acts again and the citizen confirms.</p>
                {!g.live && (
                  <button
                    onClick={() => dispatch({ type: 'SIMULATE_PROGRESS', id: g.id })}
                    className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-bold text-brandink transition hover:opacity-90 sm:w-auto"
                  >
                    <FastForward className="h-4 w-4" /> Simulate officer re-inspection (demo)
                  </button>
                )}
              </div>
            )}

            {(g.status === 'filed' || g.status === 'assigned' || g.status === 'in_progress') && (
              <div className="rounded-[24px] border border-line bg-surface p-5">
                <p className="text-[15px] font-bold">Not resolved yet</p>
                <p className="mt-1 text-[13.5px] leading-relaxed text-muted">This case is still open. No closure has been claimed, so there is nothing to verify.</p>
                {!g.live && (
                  <button
                    onClick={() => dispatch({ type: 'SIMULATE_PROGRESS', id: g.id })}
                    className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-bold text-brandink transition hover:opacity-90 sm:w-auto"
                  >
                    <FastForward className="h-4 w-4" /> Simulate officer update (demo)
                  </button>
                )}
                {state.user.role === 'officer' && (
                  <a href={'#/officer/' + g.id} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-clay">
                    Open in Officer Workspace <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Evidence + timeline */}
          <div className="order-5 md:col-start-1 md:row-start-3">
            {evidenceFiles.length > 0 && (
              <div>
                <p className="text-[15px] font-bold">Evidence on record</p>
                {downloadError && <p role="alert" className="mt-2 rounded-xl border border-danger/30 bg-dangersoft px-3 py-2 text-sm text-danger">{downloadError}</p>}
                <div className="mt-3 space-y-2">
                  {evidenceFiles.map((f, i) => (
                    <div key={f.name + i} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
                      <span className="grid h-9 w-9 place-items-center rounded-lg bg-bluesoft text-blue">
                        <FileText className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold">{f.name}</p>
                        <p className="text-[11.5px] text-muted">{f.size} · attached by {g.officer}</p>
                      </div>
                      {g.live && f.id && (
                        <button type="button" onClick={() => { void downloadEvidence(f.id, f.name) }} aria-label={'Download ' + f.name} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-clay hover:bg-surface2">
                          <Download className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-bold">Timeline</p>
                {g.events.length > 4 && (
                  <button onClick={() => setShowAll((v) => !v)} className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-medium text-clay">
                    {showAll ? 'Show less' : 'View all'} <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <ol className="mt-3">
                {events.map((e, i) => {
                  const isLast = i === events.length - 1
                  return (
                    <li key={e.at + i} className={'relative flex gap-4 ' + (isLast ? 'pb-1' : 'pb-5')}>
                      {!isLast && <span className="absolute left-[10px] top-6 h-full w-[2px] bg-line" />}
                      <span className="relative z-10 mt-1 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-2 border-clay bg-ambersoft">
                        <Check className="h-3 w-3 text-clay" strokeWidth={3} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium text-ink">{e.title}</p>
                        <p className="text-[12.5px] text-muted">{fmtTime(e.at)} · {e.actor || 'System'}</p>
                        {e.note && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{e.note}</p>}
                      </div>
                    </li>
                  )
                })}
              </ol>
              {!showAll && g.events.length > 4 && <p className="text-xs text-muted">{g.events.length - 4} earlier steps hidden.</p>}
            </div>
          </div>

          {/* Footer link */}
          <div className="order-6 md:col-start-2 md:row-start-3">
            <a href={'#/track/' + displayId} className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full border border-line px-5 text-sm font-semibold text-ink hover:bg-surface2">
              Track this complaint status <ArrowRight className="h-4 w-4" />
            </a>
            <p className="mt-3 text-center text-[12px] leading-relaxed text-muted md:text-left">
              Two statuses, never merged: <span className="text-clay">Resolved</span> is the officer’s claim. <span className="text-sage">Verified Resolved</span> is your confirmation.
            </p>
          </div>
        </div>
      </div>

      {sheet === 'verify' && <VerifySheet g={g} open onClose={() => setSheet(null)} onDone={() => setRevision((n) => n + 1)} />}
      {sheet === 'dispute' && <DisputeSheet g={g} open onClose={() => setSheet(null)} onDone={() => setRevision((n) => n + 1)} />}
    </div>
  )
}
