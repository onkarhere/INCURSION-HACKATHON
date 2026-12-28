import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Briefcase, AlertTriangle, ShieldCheck, Hourglass, Check, Upload, CalendarDays, Building2, User, FileText, ShieldAlert } from 'lucide-react'
import { useApp, fmtDate, timeAgo, slaInfo, derive } from '../store.jsx'
import { navigate } from '../router.js'
import { StatusBadge, SectionLabel, FieldError } from '../components/ui.jsx'
import {
  ACCEPT_ATTR, LIMITS, useActionGuard, checkFiles, cleanInput, cleanLine, looksUnsafe,
  validateOfficerName, validateRemark,
} from '../security.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'filed', label: 'New' },
  { id: 'active', label: 'In progress' },
  { id: 'resolved', label: 'Awaiting citizen' },
  { id: 'disputed', label: 'Disputed' },
  { id: 'verified', label: 'Closed' },
]

function matchFilter(g, f) {
  if (f === 'all') return true
  if (f === 'active') return g.status === 'assigned' || g.status === 'in_progress'
  return g.status === f
}

const ORDER = { disputed: 0, in_progress: 1, assigned: 2, filed: 3, resolved: 4, verified: 5 }

function sortForOfficer(list) {
  return [...list].sort((a, b) => {
    const oa = ORDER[a.status] ?? 9
    const ob = ORDER[b.status] ?? 9
    if (oa !== ob) return oa - ob
    const sa = slaInfo(a).overdue ? 0 : 1
    const sb = slaInfo(b).overdue ? 0 : 1
    if (sa !== sb) return sa - sb
    return new Date(b.lastUpdateAt) - new Date(a.lastUpdateAt)
  })
}

function Kpi({ icon: Icon, value, label, tone = 'clay', hint }) {
  const tones = {
    sage: 'bg-sagesoft text-sage',
    amber: 'bg-[var(--amber-soft)] text-amber',
    blue: 'bg-bluesoft text-blue',
    danger: 'bg-dangersoft text-danger',
    clay: 'bg-[var(--amber-soft)] text-clay',
  }
  return (
    <div className="flex items-center gap-3 rounded-[22px] border border-line bg-surface p-4 shadow-card lg:gap-4 lg:p-5">
      <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-full lg:h-11 lg:w-11 ' + tones[tone]}>
        <Icon className="h-[18px] w-[18px] lg:h-5 lg:w-5" strokeWidth={2.2} />
      </span>
      <div className="min-w-0">
        <p className="font-serif text-[24px] font-bold leading-none text-ink lg:text-[28px]">{value}</p>
        <p className="mt-1 text-[12px] leading-tight text-muted lg:text-[13px]">{label}</p>
        {hint && <p className="mt-0.5 hidden text-[11px] text-muted lg:block">{hint}</p>}
      </div>
    </div>
  )
}

function CasePanel({ g, onBack }) {
  const { dispatch } = useApp()
  const sla = slaInfo(g)
  const [officer, setOfficer] = useState(g.officer)
  const [note, setNote] = useState('')
  const [evidence, setEvidence] = useState('')
  const [remark, setRemark] = useState('')
  const [proof, setProof] = useState('')
  const [flash, setFlash] = useState('')
  const [fileError, setFileError] = useState('')
  const [busy, run] = useActionGuard()
  const fileRef = useRef(null)
  const flashTimer = useRef(null)
  useEffect(() => () => clearTimeout(flashTimer.current), [])
  const officerErr = validateOfficerName(officer)
  const noteErr = note.trim() && looksUnsafe(note) ? 'Remove links or code from the action note.' : ''
  const remarkErr = validateRemark(remark)

  const say = (msg) => {
    setFlash(msg)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(''), 2200)
  }

  const assign = () =>
    run(() => {
      if (validateOfficerName(officer)) return false
      dispatch({ type: 'OFFICER_ASSIGN', payload: { id: g.id, officer: cleanLine(officer) } })
      say('Case assigned. The SLA clock is running.')
      return true
    })
  const saveAction = () =>
    run(() => {
      if (!note.trim() && !evidence.trim()) return false
      if (looksUnsafe(note)) return false
      dispatch({
        type: 'OFFICER_ACT',
        payload: { id: g.id, note: cleanInput(note).trim(), evidenceName: cleanLine(evidence) },
      })
      setNote('')
      setEvidence('')
      setFileError('')
      say('Action saved to the case history.')
      return true
    })
  const claimResolved = () =>
    run(() => {
      if (validateRemark(remark)) return false
      dispatch({ type: 'OFFICER_RESOLVE', payload: { id: g.id, remark: cleanInput(remark).trim(), evidenceName: cleanLine(proof) } })
      say('Closure claim submitted. The citizen must now verify it.')
      return true
    })

  const canAct = ['assigned', 'in_progress', 'disputed'].includes(g.status)
  const active = g.status !== 'verified'

  return (
    <div className="animate-rise">
      <div className="flex items-center gap-3 md:hidden">
        <button onClick={onBack} aria-label="Back to case list" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="text-[13px] font-semibold uppercase tracking-[0.14em] text-muted">Case file</span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 md:mt-0">
        <span className="font-serif text-[17px] font-bold tracking-wide text-clay lg:text-[19px]">{g.id}</span>
        <StatusBadge status={g.status} />
        <span className={'ml-auto rounded-full px-3 py-1 text-[11.5px] font-bold ' + (g.priority === 'High' ? 'bg-dangersoft text-danger' : g.priority === 'Medium' ? 'bg-[var(--amber-soft)] text-amber' : 'bg-bluesoft text-blue')}>{g.priority} priority</span>
      </div>
      <h2 className="mt-2 font-serif text-[26px] font-semibold leading-tight text-ink lg:text-[30px]">{g.title}</h2>
      <p className="mt-2 text-[14.5px] leading-relaxed text-muted lg:text-[15px]">{g.description}</p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4">
          <User className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
          <div className="min-w-0">
            <p className="text-[11.5px] text-muted">Assigned officer</p>
            <p className="truncate text-sm font-semibold text-ink">{g.officer}</p>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4">
          <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
          <div className="min-w-0">
            <p className="text-[11.5px] text-muted">Department</p>
            <p className="truncate text-sm font-semibold text-ink">{g.dept}</p>
          </div>
        </div>
        <div className={'flex items-start gap-3 rounded-2xl border p-4 sm:col-span-2 ' + (sla.overdue && active ? 'border-danger/30 bg-dangersoft' : 'border-line bg-bg')}>
          <CalendarDays className={'mt-0.5 h-4 w-4 shrink-0 ' + (sla.overdue && active ? 'text-danger' : 'text-clay')} />
          <div>
            <p className="text-[11.5px] text-muted">SLA deadline</p>
            <p className={'text-sm font-semibold ' + (sla.overdue && active ? 'text-danger' : 'text-ink')}>
              {g.status === 'verified' ? 'Closed' : sla.text} · due {fmtDate(new Date(new Date(g.filedAt).getTime() + g.slaDays * 86400000).toISOString())}
            </p>
            <p className="mt-0.5 text-[11.5px] text-muted">Transfers and hand-offs do not reset the clock.</p>
          </div>
        </div>
      </div>

      {flash && (
        <div className="animate-rise mt-4 flex items-center gap-2 rounded-2xl bg-sagesoft px-4 py-3 text-sm font-medium text-sage">
          <Check className="h-4 w-4" strokeWidth={2.8} /> {flash}
        </div>
      )}

      {/* ACTION AREA */}
      {g.status === 'filed' && (
        <div className="mt-5 rounded-[24px] border border-line bg-surface2 p-5">
          <p className="text-[15px] font-bold text-ink">Assign this case</p>
          <p className="mt-1 text-[13px] text-muted">Record the responsible officer. The SLA clock starts now.</p>
          <label htmlFor="assign-officer" className="mt-4 block text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Officer name</label>
          <input
            id="assign-officer"
            value={officer}
            onChange={(e) => setOfficer(cleanInput(e.target.value).slice(0, LIMITS.name))}
            maxLength={LIMITS.name}
            aria-invalid={!!officerErr}
            className="mt-1.5 w-full rounded-2xl border border-line bg-bg px-4 py-3 text-base text-ink outline-none focus:border-clay sm:text-sm"
          />
          {officer.trim().length > 0 && <FieldError>{officerErr}</FieldError>}
          <button
            onClick={assign}
            disabled={busy || !officer.trim() || !!officerErr}
            aria-busy={busy}
            className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-semibold text-brandink transition hover:opacity-90 disabled:opacity-40 sm:w-auto"
          >
            {busy ? 'Assigning...' : 'Assign & start SLA'} {!busy && <ArrowRight className="h-4 w-4" />}
          </button>
        </div>
      )}

      {canAct && (
        <>
          <div className="mt-5 rounded-[24px] border border-line bg-surface2 p-5">
            <p className="text-[15px] font-bold text-ink">{g.status === 'disputed' ? 'Re-inspect and act again' : 'Record an action'}</p>
            <p className="mt-1 text-[13px] text-muted">Every update is logged with the officer name and time.</p>
            <textarea
              value={note}
              onChange={(e) => setNote(cleanInput(e.target.value).slice(0, LIMITS.note))}
              maxLength={LIMITS.note}
              rows={3}
              placeholder="What did you do on site?"
              aria-label="Action note"
              className="mt-3 w-full resize-none rounded-2xl border border-line bg-bg px-4 py-3 text-base leading-relaxed text-ink outline-none focus:border-clay sm:text-sm"
            />
            {note.length > 0 && <FieldError>{noteErr}</FieldError>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={evidence}
                onChange={(e) => setEvidence(cleanInput(e.target.value).slice(0, 80))}
                maxLength={80}
                placeholder="Evidence file name (optional)"
                aria-label="Evidence file name"
                className="min-w-0 flex-1 rounded-full border border-line bg-bg px-4 py-2.5 text-base text-ink outline-none focus:border-clay sm:text-sm"
              />
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink hover:border-clay">
                <Upload className="h-4 w-4" /> Attach
              </button>
              <input
                ref={fileRef}
                type="file"
                accept={ACCEPT_ATTR}
                aria-label="Attach evidence file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) {
                    const { accepted, errors } = checkFiles([f], 1)
                    setFileError(errors[0] || '')
                    if (accepted[0]) setEvidence(cleanLine(accepted[0].name).slice(0, 80))
                  }
                  e.target.value = ''
                }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-muted">JPG, PNG, PDF or MP4 · up to 5 MB</p>
            <FieldError>{fileError}</FieldError>
            <button
              onClick={saveAction}
              disabled={busy || (!note.trim() && !evidence.trim()) || !!noteErr}
              aria-busy={busy}
              className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-semibold text-brandink transition hover:opacity-90 disabled:opacity-40 sm:w-auto"
            >
              {busy ? 'Saving...' : 'Save action update'}
            </button>
          </div>

          <div className="mt-3 rounded-[24px] border border-dashed border-clay/50 bg-bg p-5">
            <p className="text-[15px] font-bold text-ink">Claim the case resolved</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">This records “Resolved – awaiting citizen verification”. The case closes only when the citizen confirms.</p>
            {g.status === 'disputed' && (
              <p className="mt-2 rounded-xl bg-dangersoft px-3 py-2 text-[12.5px] text-danger">Citizen dispute: “{g.verification?.note}”</p>
            )}
            <textarea
              value={remark}
              onChange={(e) => setRemark(cleanInput(e.target.value).slice(0, LIMITS.remarkMax))}
              maxLength={LIMITS.remarkMax}
              rows={2}
              placeholder="Closure remark for the citizen (at least 8 characters)"
              aria-label="Closure remark"
              className="mt-3 w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-base leading-relaxed text-ink outline-none focus:border-clay sm:text-sm"
            />
            {remark.length > 0 && <FieldError>{remarkErr}</FieldError>}
            <input
              value={proof}
              onChange={(e) => setProof(cleanInput(e.target.value).slice(0, 80))}
              maxLength={80}
              placeholder="Proof photo file name (optional)"
              aria-label="Proof file name"
              className="mt-2 w-full rounded-full border border-line bg-surface px-4 py-2.5 text-base text-ink outline-none focus:border-clay sm:text-sm"
            />
            <button
              onClick={claimResolved}
              disabled={busy || !!remarkErr}
              aria-busy={busy}
              className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#f0c79d] px-6 text-sm font-semibold text-[#4a2a12] transition hover:bg-[#eab984] disabled:opacity-40 sm:w-auto"
            >
              <ShieldCheck className="h-4 w-4" /> {busy ? 'Submitting...' : 'Submit closure claim'}
            </button>
            <p className="mt-2 text-[11.5px] text-muted">Silence is never approval. No citizen reply keeps this case unverified.</p>
          </div>
        </>
      )}

      {g.status === 'resolved' && (
        <div className="mt-5 rounded-[24px] border border-[#e8b37c]/50 bg-[var(--amber-soft)] p-5">
          <div className="flex items-start gap-3">
            <Hourglass className="mt-0.5 h-5 w-5 shrink-0 text-clay" />
            <div>
              <p className="text-[15px] font-bold text-ink">Awaiting citizen verification</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink/80">
                Your claim: “{g.resolution?.remark}”. You cannot close this case. The citizen must verify or dispute it. No reply keeps it unverified.
              </p>
            </div>
          </div>
        </div>
      )}

      {g.status === 'verified' && (
        <div className="mt-5 flex items-start gap-3 rounded-[24px] border border-sage/30 bg-sagesoft p-5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sage" />
          <div>
            <p className="text-[15px] font-bold text-ink">Verified Resolved by citizen</p>
            <p className="mt-1 text-[13px] leading-relaxed text-ink/80">“{g.verification?.note}” · {fmtDate(g.verification?.at)} · rating {g.verification?.rating}/5</p>
          </div>
        </div>
      )}

      {/* Evidence + timeline */}
      {(g.evidence?.length > 0 || g.resolution?.evidence?.length > 0) && (
        <div className="mt-6">
          <p className="text-[14px] font-bold text-ink">Evidence on record</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[...(g.evidence || []), ...(g.resolution?.evidence || [])].map((f, i) => (
              <span key={f.name + i} className="inline-flex items-center gap-2 rounded-full border border-line bg-bg px-3 py-2 text-[12.5px] font-medium text-ink">
                <FileText className="h-3.5 w-3.5 text-blue" /> {f.name}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6">
        <p className="text-[14px] font-bold text-ink">Case history</p>
        <ol className="mt-3">
          {g.events.map((e, i) => {
            const isLast = i === g.events.length - 1
            return (
              <li key={e.at + i} className="relative flex gap-3.5 pb-4">
                {!isLast && <span className="absolute left-[10px] top-6 h-full w-[2px] bg-line" />}
                <span className={'relative z-10 mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full ' + (isLast && active ? 'bg-clay text-white' : 'bg-sagesoft text-sage')}>
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-ink">{e.title}</p>
                  <p className="text-[12px] text-muted">{fmtDate(e.at)} · {e.actor || 'System'}</p>
                  {e.note && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{e.note}</p>}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

export default function Officer({ id }) {
  const { state, dispatch } = useApp()
  const isOfficer = state.user.role === 'officer'
  const d = derive(state)
  const [filter, setFilter] = useState('all')
  const cases = sortForOfficer(state.grievances)
  const filtered = cases.filter((g) => matchFilter(g, filter))
  const sel = id ? state.grievances.find((g) => g.id.toUpperCase() === id.toUpperCase()) : null

  const overdue = state.grievances.filter((g) => !['verified', 'resolved'].includes(g.status) && slaInfo(g).overdue).length
  const newCount = state.grievances.filter((g) => g.status === 'filed').length

  const counts = {
    all: state.grievances.length,
    filed: newCount,
    active: state.grievances.filter((g) => g.status === 'assigned' || g.status === 'in_progress').length,
    resolved: d.awaiting.length,
    disputed: state.grievances.filter((g) => g.status === 'disputed').length,
    verified: d.verified,
  }

  return (
    <div className="mx-auto w-full max-w-[1280px] px-5 pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
      <SectionLabel>Officer workspace</SectionLabel>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[30px] font-semibold leading-[1.08] tracking-tight text-ink md:text-[38px] lg:text-[44px]">Cases that need action.</h1>
          <p className="mt-2 max-w-[520px] text-[14px] leading-relaxed text-muted lg:text-[15px]">Manage assigned cases, record actions and evidence, and submit closure claims for citizen verification.</p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-3 rounded-full border border-line bg-surface py-2 pl-2 pr-4 shadow-card">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-brand font-serif text-sm font-bold text-brandink">RS</span>
            <div className="leading-tight">
              <p className="text-[13px] font-semibold text-ink">Rahul Sharma</p>
              <p className="text-[11px] text-muted">Pune Municipal Corp.</p>
            </div>
          </div>
          {isOfficer ? (
            <button
              type="button"
              onClick={() => {
                dispatch({ type: 'SET_ROLE', role: 'citizen' })
                navigate('')
              }}
              className="text-[11.5px] font-medium text-muted hover:text-ink"
            >
              Exit officer mode
            </button>
          ) : (
            <span className="text-[11.5px] font-medium text-muted">Officer role required</span>
          )}
        </div>
      </div>

      {!isOfficer ? (
        <div className="mt-7 flex min-h-[340px] flex-col items-center justify-center rounded-[28px] border border-line bg-surface px-6 py-12 text-center shadow-card">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay">
            <ShieldAlert className="h-6 w-6" />
          </span>
          <p className="mt-4 font-serif text-2xl font-semibold text-ink">Officer access only</p>
          <p className="mt-1 max-w-[400px] text-[13.5px] leading-relaxed text-muted">
            This workspace is for department officers. Assigning cases, recording actions and submitting closure claims need the officer role. Citizens cannot change case records here.
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: 'SET_ROLE', role: 'officer' })}
            className="mt-5 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-semibold text-brandink transition hover:opacity-90"
          >
            Enter demo officer mode <ArrowRight className="h-4 w-4" />
          </button>
          <p className="mt-3 text-[11.5px] text-muted">Demo role switch · no real staff account is used</p>
        </div>
      ) : (
        <>
      <div className={(sel ? 'hidden md:grid ' : 'grid ') + 'mt-6 grid-cols-2 gap-3 md:mt-7 lg:grid-cols-4 lg:gap-4'}>
        <Kpi icon={Briefcase} value={d.active} label="Open cases" tone="clay" hint="Filed, assigned, in progress or disputed" />
        <Kpi icon={AlertTriangle} value={overdue} label="SLA overdue" tone={overdue ? 'danger' : 'sage'} hint="Open cases past the deadline" />
        <Kpi icon={Hourglass} value={d.awaiting.length} label="Awaiting citizen" tone="amber" hint="Closure claims not yet verified" />
        <Kpi icon={ShieldCheck} value={d.verified} label="Verified closed" tone="sage" hint="Confirmed by the citizen" />
      </div>

      <div className="mt-6 grid items-start gap-5 md:grid-cols-[300px_1fr] lg:grid-cols-[370px_1fr] lg:gap-6">
        {/* CASE LIST */}
        <aside className={(sel ? 'hidden md:block ' : '') + 'min-w-0 rounded-[28px] border border-line bg-surface p-4 shadow-card md:sticky md:top-[86px] lg:p-5'}>
          <div className="flex items-center justify-between">
            <p className="text-[15px] font-bold text-ink">Assigned cases</p>
            <span className="rounded-full bg-surface2 px-2.5 py-1 text-[11.5px] font-semibold text-muted">{filtered.length}</span>
          </div>
          <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                className={'inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold transition ' + (filter === f.id ? 'border-brand bg-brand text-brandink' : 'border-line bg-bg text-ink hover:border-clay')}
              >
                {f.label}
                <span className={'text-[11px] ' + (filter === f.id ? 'text-brandink/70' : 'text-muted')}>{counts[f.id]}</span>
              </button>
            ))}
          </div>

          <div className="no-scrollbar mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-0.5 md:max-h-[560px] lg:max-h-[620px]">
            {filtered.length === 0 && <p className="rounded-2xl bg-bg px-4 py-6 text-center text-[13px] text-muted">No cases in this filter.</p>}
            {filtered.map((g) => {
              const sla = slaInfo(g)
              const selected = sel && sel.id === g.id
              return (
                <a
                  key={g.id}
                  href={'#/officer/' + g.id}
                  className={'flex items-center gap-3 rounded-2xl border p-3 transition ' + (selected ? 'border-clay bg-[var(--amber-soft)]' : 'border-line bg-bg hover:border-clay/50')}
                >
                  <div className="h-11 w-12 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#d9b18a] to-[#8a5a34]">
                    <img src={g.image || '/img/thumb-road.jpg'} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-ink">{g.title}</p>
                    <p className="truncate text-[11.5px] text-muted">{g.id} · {timeAgo(g.lastUpdateAt)}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <StatusBadge status={g.status} short className="px-2 py-0.5 text-[10.5px]" />
                      {sla.overdue && g.status !== 'verified' && g.status !== 'resolved' && <span className="text-[10.5px] font-semibold text-danger">Overdue</span>}
                    </div>
                  </div>
                </a>
              )
            })}
          </div>
        </aside>

        {/* CASE DETAIL */}
        <section className={(sel ? '' : 'hidden md:block ') + 'min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:p-6 lg:p-8'}>
          {sel ? (
            <CasePanel key={sel.id} g={sel} onBack={() => navigate('officer')} />
          ) : (
            <div className="flex min-h-[320px] flex-col items-center justify-center px-6 text-center lg:min-h-[460px]">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay">
                <FileText className="h-6 w-6" />
              </span>
              <p className="mt-4 font-serif text-2xl font-semibold text-ink">Pick a case to start</p>
              <p className="mt-1 max-w-[320px] text-[13.5px] leading-relaxed text-muted">Select a case from the list to record actions, attach evidence or submit a closure claim.</p>
            </div>
          )}
        </section>
      </div>
        </>
      )}

      <p className="mt-5 text-center text-[11.5px] text-muted md:hidden">
        Looking for citizen pages? <a href="#/track" className="font-semibold text-clay">Open Track</a>
      </p>
    </div>
  )
}
