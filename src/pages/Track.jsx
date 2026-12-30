import { useEffect, useState } from 'react'
import { ArrowLeft, Search, ArrowRight, Check, MoreHorizontal, CalendarDays, FileText, ShieldAlert, ShieldCheck, Clock, MapPin } from 'lucide-react'
import { useApp, fmtDate, slaInfo, timeAgo } from '../store.jsx'
import { navigate } from '../router.js'
import { StatusStamp, Btn, SectionLabel, FieldError } from '../components/ui.jsx'
import { LIMITS, cleanInput, validateTrackingId } from '../security.js'
import { apiRequest } from '../api/client.js'

const STATUS_MAP = {
  FILED: 'filed',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'resolved',
  DISPUTED: 'disputed',
  VERIFIED_RESOLVED: 'verified',
}

function mapPublicGrievance(data) {
  return {
    id: data.trackingId,
    title: 'Grievance ' + data.trackingId,
    status: STATUS_MAP[data.status] || 'filed',
    dept: data.department,
    filedAt: data.filedAt,
    lastUpdateAt: data.updatedAt,
    slaDays: null,
    image: null,
    events: (data.events || []).map((event) => ({
      at: event.createdAt,
      title: event.title || 'Update',
      note: event.note || '',
      actor: 'System',
    })),
    verification: null,
    location: null,
    public: true,
  }
}

function SearchPanel({ go, recent, recentStatus, signedIn }) {
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const submit = (e) => {
    e.preventDefault()
    const problem = validateTrackingId(q)
    if (problem) {
      setErr(problem)
      return
    }
    setErr('')
    go(cleanInput(q).trim().toUpperCase())
  }
  const sorted = recent
  return (
    <>
      <div className="flex items-center gap-3">
        <a href="#/" aria-label="Go home" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2 md:hidden">
          <ArrowLeft className="h-5 w-5" />
        </a>
        <div>
          <h1 className="text-[19px] font-semibold text-ink md:font-serif md:text-[26px] md:font-semibold">Track Complaint</h1>
          <p className="mt-1 hidden text-[13px] leading-relaxed text-muted md:block">Enter a tracking ID to see every step and your verification options.</p>
        </div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-muted md:hidden">Enter your tracking ID to see every step, the SLA deadline and your verification options.</p>
      <form onSubmit={submit} className="mt-4 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(e) => {
              setQ(cleanInput(e.target.value).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, LIMITS.tracking))
              if (err) setErr('')
            }}
            maxLength={LIMITS.tracking}
            placeholder="e.g. GR-2026-78432"
            aria-label="Tracking ID"
            aria-invalid={!!err}
            className="h-12 w-full rounded-full border border-line bg-bg pl-11 pr-3 text-base font-medium uppercase tracking-wide text-ink outline-none placeholder:normal-case placeholder:text-[14px] placeholder:tracking-normal focus:border-clay md:h-11 md:text-sm"
          />
        </div>
        <Btn variant="dark" as="button" type="submit" className="h-12 min-w-[76px] px-5 md:h-11 md:px-6" disabled={!q.trim()}>
          Track
        </Btn>
      </form>
      <FieldError className="px-4">{err}</FieldError>

      <h2 className="mt-7 text-[11.5px] font-semibold uppercase tracking-[0.16em] text-muted md:mt-6">Your Recent Complaints</h2>
      {!signedIn && (
        <p className="mt-3 rounded-2xl border border-line bg-bg p-4 text-[13px] leading-relaxed text-muted">
          <a href="#/profile" className="font-semibold text-clay hover:underline">Sign in</a> to see your recent complaints.
        </p>
      )}
      {signedIn && recentStatus === 'loading' && sorted.length === 0 && <p className="mt-3 text-[13px] text-muted">Loading your complaints...</p>}
      {signedIn && recentStatus === 'error' && <p className="mt-3 text-[13px] text-danger">Your recent complaints could not be loaded.</p>}
      {signedIn && recentStatus === 'ready' && sorted.length === 0 && <p className="mt-3 text-[13px] text-muted">No complaints filed yet.</p>}
      {sorted.length > 0 && (
        <div className="no-scrollbar mt-3 space-y-2.5 md:max-h-[430px] md:overflow-y-auto md:pr-0.5 lg:max-h-[520px]">
          {sorted.map((g) => (
            <a key={g.id} href={'#/track/' + g.id} className={'flex items-center gap-3 rounded-2xl border p-3 transition hover:border-clay/50 ' + (g.featured ? 'border-clay/50 bg-[var(--amber-soft)]' : 'border-line bg-bg')}>
              <div className="h-11 w-12 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#d9b18a] to-[#8a5a34]">
                <img src={g.image || '/img/thumb-road.jpg'} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-ink">{g.title}</p>
                <p className="truncate text-[11.5px] text-muted">{g.id} · {timeAgo(g.lastUpdateAt)}</p>
              </div>
              <StatusStamp status={g.status} className="shrink-0 px-2 py-0.5 text-[9.5px] tracking-[0.12em]" />
            </a>
          ))}
        </div>
      )}
    </>
  )
}

function TrackDetail({ g }) {
  const sla = slaInfo(g)
  const isAwaiting = g.status === 'resolved'
  const lastIdx = g.events.length - 1
  const active = !['verified'].includes(g.status)

  return (
    <>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <a href="#/track" aria-label="Back to search" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2 md:hidden">
            <ArrowLeft className="h-5 w-5" />
          </a>
          <h1 className="text-[19px] font-semibold text-ink md:hidden">Track Complaint</h1>
          <div className="hidden md:block">
            <SectionLabel>Live status</SectionLabel>
          </div>
        </div>
        {!g.public && (
          <a href={'#/complaint/' + g.id} aria-label="Open complaint details" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2">
            <MoreHorizontal className="h-5 w-5" />
          </a>
        )}
      </div>

      {/* Summary card */}
      <a href={g.public ? '#/track' : '#/complaint/' + g.id} className="mt-5 flex items-center gap-4 rounded-[24px] border border-line bg-bg p-4 transition hover:border-clay/50 md:mt-4 md:p-5">
        <div className="h-[70px] w-[74px] shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[#d9b18a] to-[#8a5a34] md:h-[84px] md:w-[96px]">
          <img src={g.image || g.mobileImage || '/img/track-road.jpg'} alt="" decoding="async" className="h-full w-full object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <span className="block truncate whitespace-nowrap font-serif text-[15.5px] font-bold tracking-wide text-ink md:text-[17px]">{g.id}</span>
          <p className="mt-0.5 truncate text-[14px] font-medium text-ink md:text-[15px]">{g.title}</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <p className="min-w-0 truncate text-[12px] text-muted">Filed on {fmtDate(g.filedAt)}</p>
            <StatusStamp status={g.status} className="ml-auto shrink-0 px-1.5 py-0.5 text-[9px] tracking-[0.08em] md:px-3 md:py-1 md:text-[11px] md:tracking-[0.16em]" />
          </div>
        </div>
      </a>
      {g.location && (g.location.address || g.location.coords) && (
        <div className="mt-3 flex items-start gap-2 text-[12.5px] leading-relaxed text-muted">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
          <span>
            {[g.location.address, g.location.landmark, g.location.city].filter(Boolean).join(', ') || 'Shared GPS location'}
            {g.location.coords && <span className="block text-[11.5px]">GPS {g.location.coords.lat}, {g.location.coords.lng}</span>}
          </span>
        </div>
      )}

      {/* Timeline */}
      <ol className="relative mt-6 pl-1">
        {g.events.map((e, i) => {
          const isLast = i === lastIdx
          const highlighted = isLast && active
          const tone = g.status === 'disputed' ? 'danger' : 'clay'
          return (
            <li key={e.at + i} className={'relative flex gap-4 ' + (isLast ? 'pb-1' : 'pb-6')}>
              {!isLast && <span className="absolute left-[13px] top-7 h-[calc(100%-20px)] w-[2px] bg-line" />}
              <span className={'relative z-10 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-white ' + (highlighted ? (tone === 'danger' ? 'bg-danger' : 'bg-clay') : 'bg-sage')}>
                {highlighted ? <Clock className="h-3.5 w-3.5" strokeWidth={2.6} /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                {highlighted && <span className="absolute inset-0 -z-10 animate-ping rounded-full bg-clay/40" />}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[15px] font-semibold text-ink">{e.title}</p>
                    <p className="mt-0.5 text-[13px] text-muted">{fmtDate(e.at)}</p>
                  </div>
                  {e.title === 'Evidence Uploaded' && <div className="grid h-10 w-9 shrink-0 place-items-center rounded-xl bg-bluesoft text-blue"><FileText className="h-5 w-5" /></div>}
                </div>
                {(highlighted || e.note) && <p className={'mt-1 text-[13px] leading-relaxed ' + (highlighted ? 'text-ink' : 'text-muted')}>{e.note}</p>}
                {highlighted && isAwaiting && !g.public && (
                  <div className="mt-3 rounded-2xl bg-[var(--amber-soft)] p-4">
                    <p className="text-[13px] leading-relaxed text-ink">Your confirmation is required to close this grievance.</p>
                    <button onClick={() => navigate('complaint/' + g.id)} className="mt-3 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#f0c79d] px-5 text-sm font-semibold text-[#4a2a12] transition hover:bg-[#eab984] sm:w-auto">
                      Review &amp; Verify <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
                {highlighted && !isAwaiting && g.status !== 'disputed' && g.status !== 'verified' && (
                  <p className="mt-2 rounded-2xl bg-[var(--amber-soft)] p-3 text-[12.5px] leading-relaxed text-ink">
                    The department is working on this case. The timeline will update when the officer records an action.
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>

      <div className="mt-6 grid gap-4 lg:grid-cols-2 lg:items-start">
        {g.status === 'verified' && (
          <div className="flex items-start gap-3 rounded-[24px] border border-sage/30 bg-sagesoft p-5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sage" />
            <div>
              <p className="text-[15px] font-bold text-ink">Verified Resolved</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink/80">
                {g.verification?.at
                  ? 'You confirmed this resolution on ' + fmtDate(g.verification.at) + '. The case is closed and recorded for audit.'
                  : 'The citizen confirmed this resolution. The case is closed and recorded for audit.'}
              </p>
            </div>
          </div>
        )}
        {g.status === 'disputed' && (
          <div className="rounded-[24px] border border-danger/30 bg-dangersoft p-5">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
              <div>
                <p className="text-[15px] font-bold text-ink">Closure Disputed</p>
                <p className="mt-1 text-[13px] leading-relaxed text-ink/80">
                  {g.verification?.at
                    ? 'You rejected the closure on ' + fmtDate(g.verification.at) + '. The case is reopened and stays in the audit history.'
                    : 'The citizen disputed this closure. The case is reopened and stays in the audit history.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Deadline */}
        <div className={'flex items-center gap-4 rounded-[24px] border p-5 ' + (sla.overdue ? 'border-danger/30 bg-dangersoft' : 'border-line bg-bg')}>
          <span className={'grid h-11 w-11 shrink-0 place-items-center rounded-full ' + (sla.overdue ? 'bg-danger text-white' : 'bg-surface2 text-ink')}>
            <CalendarDays className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] text-muted">Estimated Deadline</p>
            <p className="text-[17px] font-bold text-ink">{g.status === 'verified' ? 'Closed' : sla.text}</p>
            <p className="text-[11px] text-muted">
              {g.slaDays != null
                ? 'Due ' + fmtDate(new Date(new Date(g.filedAt).getTime() + g.slaDays * 86400000).toISOString())
                : 'Deadline starts when the department assigns an officer.'}
            </p>
          </div>
        </div>
      </div>

      {!g.public && (
        <p className="mt-5 text-center text-xs text-muted">
          Transfer history, officer remarks and evidence are in <a href={'#/complaint/' + g.id} className="font-semibold text-clay hover:underline">Complaint Details</a>.
        </p>
      )}
    </>
  )
}

function EmptyDetail() {
  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center px-6 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay">
        <Search className="h-6 w-6" />
      </span>
      <p className="mt-4 font-serif text-2xl font-semibold text-ink">Track any grievance</p>
      <p className="mt-1 max-w-[340px] text-[13.5px] leading-relaxed text-muted">Search a tracking ID on the left or pick a recent complaint. You will see the full timeline, the SLA deadline and the citizen verification step.</p>
    </div>
  )
}

function NotFound({ id }) {
  return (
    <div className="animate-rise">
      <div className="flex items-center gap-3">
        <a href="#/track" aria-label="Back to search" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2 md:hidden">
          <ArrowLeft className="h-5 w-5" />
        </a>
        <h1 className="text-[19px] font-semibold text-ink md:hidden">Track Complaint</h1>
      </div>
      <div className="mt-5 rounded-[24px] border border-danger/30 bg-dangersoft p-6 text-center md:mt-0">
        <p className="font-serif text-xl font-semibold text-ink">No grievance found</p>
        <p className="mt-1 text-sm text-muted">No record matches “{id}”. Check the tracking ID and try again.</p>
        <Btn variant="dark" className="mt-4" onClick={() => navigate('track')}>
          Try another ID
        </Btn>
      </div>
    </div>
  )
}

export default function Track({ id }) {
  const { session, apiRequest } = useApp()
  const signedIn = session.user?.role === 'CITIZEN'
  const [live, setLive] = useState({ key: '', status: 'idle', data: null })
  const [recent, setRecent] = useState({ status: 'idle', items: [] })

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setLive({ key: id, status: 'loading', data: null })
    apiRequest('/api/public/grievances/' + encodeURIComponent(id), { authenticated: false, retryOnUnauthorized: false })
      .then((envelope) => {
        if (!cancelled) setLive({ key: id, status: 'ready', data: mapPublicGrievance(envelope.data) })
      })
      .catch(() => {
        if (!cancelled) setLive({ key: id, status: 'missing', data: null })
      })
    return () => { cancelled = true }
  }, [id, apiRequest])

  useEffect(() => {
    if (!signedIn) {
      setRecent({ status: 'idle', items: [] })
      return
    }
    let cancelled = false
    setRecent({ status: 'loading', items: [] })
    apiRequest('/api/grievances/mine?limit=10')
      .then((envelope) => {
        if (cancelled) return
        const items = (envelope?.data?.items || []).map((item) => ({
          id: item.trackingId,
          title: item.title,
          status: STATUS_MAP[item.status] || 'filed',
          lastUpdateAt: item.updatedAt || item.createdAt,
          image: null,
        }))
        setRecent({ status: 'ready', items })
      })
      .catch(() => {
        if (!cancelled) setRecent({ status: 'error', items: [] })
      })
    return () => { cancelled = true }
  }, [signedIn, apiRequest])

  const liveReady = live.key === id
  const g = liveReady ? live.data : null
  const showDetail = !!id

  return (
    <div className="mx-auto w-full max-w-[1200px] pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
      <div className="grid items-start gap-5 md:grid-cols-[300px_1fr] lg:grid-cols-[370px_1fr] lg:gap-6">
        <aside className={(showDetail ? 'hidden md:block ' : '') + 'min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:sticky md:top-[86px] md:p-6'}>
          <SearchPanel go={(v) => navigate('track/' + v)} recent={recent.items} recentStatus={recent.status} signedIn={signedIn} />
        </aside>
        <section className={(showDetail ? '' : 'hidden md:block ') + 'min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:p-7 lg:p-9'}>
          {g
            ? <div className="animate-rise"><TrackDetail g={g} /></div>
            : id && liveReady && live.status === 'loading'
              ? <div className="grid min-h-[320px] place-items-center text-sm text-muted" role="status">Looking up your tracking ID...</div>
              : id ? <NotFound id={id} /> : <EmptyDetail />}
        </section>
      </div>
    </div>
  )
}
