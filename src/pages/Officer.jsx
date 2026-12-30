import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Briefcase, AlertTriangle, ShieldCheck, Hourglass, Check, CalendarDays, Building2, User, FileText, ShieldAlert, RefreshCw, Download } from 'lucide-react'
import { useApp, fmtDate, timeAgo, slaInfo } from '../store.jsx'
import { navigate } from '../router.js'
import { StatusBadge, SectionLabel, FieldError } from '../components/ui.jsx'
import { CATEGORIES } from '../data.js'
import {
  LIMITS, useActionGuard, cleanInput, cleanLine, looksUnsafe,
  validateRemark,
} from '../security.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'filed', label: 'New' },
  { id: 'active', label: 'In progress' },
  { id: 'resolved', label: 'Awaiting citizen' },
  { id: 'disputed', label: 'Disputed' },
  { id: 'verified', label: 'Closed' },
]

const STATUS_MAP = {
  FILED: 'filed',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'resolved',
  DISPUTED: 'disputed',
  VERIFIED_RESOLVED: 'verified',
}

const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]))
const CATEGORY_IMAGE = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.image]))
const categoryLabel = (id) => CATEGORY_LABEL[id] || 'Uncategorised'
const titleCase = (v) => (v ? v[0] + v.slice(1).toLowerCase() : 'Medium')

function sizeLabel(bytes) {
  if (!Number.isFinite(bytes)) return ''
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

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

function queueToCase(item) {
  const slaDays = item.slaDeadlineAt
    ? Math.max(0.1, (new Date(item.slaDeadlineAt) - new Date(item.createdAt)) / 86400000)
    : null
  return {
    id: item.id,
    trackingId: item.trackingId,
    title: item.title,
    categoryId: item.category,
    dept: item.department,
    officer: '',
    priority: 'Medium',
    status: STATUS_MAP[item.status] || 'filed',
    filedAt: item.createdAt,
    lastUpdateAt: item.updatedAt,
    slaDays,
    version: item.version,
    image: CATEGORY_IMAGE[item.category],
    events: [],
    live: true,
  }
}

function detailsToCase(d, base) {
  const officerName = [...(d.assignments || [])].reverse().find((a) => !a.ended_at)?.officer || base.officer || ''
  const events = [{
    at: d.filedAt,
    title: 'Complaint Filed',
    note: 'Grievance recorded and tracking ID issued.',
    actor: 'Citizen',
  }]
  for (const a of d.assignments || []) {
    events.push(a.ended_at
      ? { at: a.ended_at, title: 'Case transferred', note: `Handed off from ${a.department}.`, actor: 'System' }
      : { at: a.assigned_at, title: `Assigned to ${a.department}`, note: `Officer ${a.officer} assigned. SLA clock started.`, actor: 'System' })
  }
  for (const a of d.actions || []) {
    events.push({ at: a.created_at, title: 'Action recorded', note: a.note, actor: officerName })
  }
  for (const r of d.resolutionAttempts || []) {
    events.push({ at: r.submitted_at, title: 'Resolution claimed', note: r.claim_text, actor: officerName })
  }
  for (const v of d.citizenVerifications || []) {
    events.push(v.outcome === 'ACCEPT'
      ? { at: v.responded_at, title: 'Citizen verified resolution', note: [v.note, v.rating ? `Rating ${v.rating}/5` : ''].filter(Boolean).join(' · '), actor: 'Citizen' }
      : { at: v.responded_at, title: 'Citizen disputed resolution', note: v.note || '', actor: 'Citizen' })
  }
  events.sort((a, b) => new Date(a.at) - new Date(b.at))

  const lastAttempt = (d.resolutionAttempts || [])[(d.resolutionAttempts || []).length - 1]
  const lastVerification = (d.citizenVerifications || [])[(d.citizenVerifications || []).length - 1]
  const slaDays = d.sla?.deadlineAt
    ? Math.max(0.1, (new Date(d.sla.deadlineAt) - new Date(d.filedAt)) / 86400000)
    : base.slaDays
  return {
    ...base,
    id: d.id || base.id,
    trackingId: d.trackingId || base.trackingId,
    title: d.title || base.title,
    description: d.description || '',
    categoryId: d.category || base.categoryId,
    dept: d.department || base.dept,
    officer: officerName,
    priority: titleCase(d.priority),
    status: STATUS_MAP[d.status] || base.status,
    filedAt: d.filedAt || base.filedAt,
    lastUpdateAt: d.updatedAt || base.lastUpdateAt,
    slaDays,
    version: d.version ?? base.version,
    events,
    evidence: (d.evidence || []).map((e) => ({ id: e.id, name: e.original_filename || e.filename || 'evidence', size: sizeLabel(Number(e.size_bytes ?? e.sizeBytes)) })),
    resolution: lastAttempt ? {
      claimedAt: lastAttempt.submitted_at,
      remark: lastAttempt.claim_text,
      evidence: (d.evidence || []).filter((e) => e.resolution_attempt_id === lastAttempt.id)
        .map((e) => ({ id: e.id, name: e.original_filename || e.filename || 'evidence', size: sizeLabel(Number(e.size_bytes ?? e.sizeBytes)) })),
    } : null,
    verification: lastVerification ? {
      outcome: lastVerification.outcome === 'ACCEPT' ? 'verified' : 'disputed',
      at: lastVerification.responded_at,
      note: lastVerification.note || '',
      rating: lastVerification.rating,
    } : null,
    live: true,
  }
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

function CasePanel({ g, onBack, onRefresh }) {
  const { dispatch, apiRequest } = useApp()
  const sla = slaInfo(g)
  const [note, setNote] = useState('')
  const [remark, setRemark] = useState('')
  const [actionFile, setActionFile] = useState(null)
  const [proofFile, setProofFile] = useState(null)
  const [flash, setFlash] = useState('')
  const [error, setError] = useState('')
  const [busy, run] = useActionGuard()
  const noteErr = note.trim() && looksUnsafe(note) ? 'Remove links or code from the action note.' : ''
  const remarkErr = validateRemark(remark)
  const displayId = g.trackingId || g.id

  const downloadEvidence = async (evidenceId, name) => {
    setError('')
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
    } catch (err) {
      setError(err?.message || 'The file could not be downloaded.')
    }
  }

  const checkLiveFile = (file) => {
    if (!file) return ''
    if (!/\.(jpe?g|png|pdf)$/i.test(file.name || '')) return 'Choose a JPG, PNG or PDF file.'
    if (file.size > 10 * 1024 * 1024) return 'The file must be 10 MB or smaller.'
    return ''
  }

  const uploadLiveFile = async (file) => {
    const form = new FormData()
    form.append('files', file)
    const res = await apiRequest(`/api/officer/grievances/${encodeURIComponent(g.id)}/evidence`, { method: 'POST', body: form })
    const id = res?.data?.items?.[0]?.id
    if (!id) throw new Error('The server did not confirm the file upload.')
    return id
  }

  const saveAction = () =>
    run(async () => {
      if (!note.trim()) return false
      if (looksUnsafe(note)) return false
      setError('')
      setFlash('')
      if (g.live) {
        const fileProblem = checkLiveFile(actionFile)
        if (fileProblem) { setError(fileProblem); return false }
        try {
          const evidenceIds = actionFile ? [await uploadLiveFile(actionFile)] : []
          const res = await apiRequest(`/api/officer/grievances/${encodeURIComponent(g.id)}/actions`, {
            method: 'POST',
            body: { actionType: 'SITE_VISIT', note: cleanInput(note).trim(), ...(evidenceIds.length ? { evidenceIds } : {}), expectedVersion: g.version },
          })
          if (!res?.data?.id) throw new Error('The server did not confirm the action record.')
        } catch (err) {
          setError(err?.message || 'The action could not be saved. Try again.')
          return false
        }
        setNote('')
        setActionFile(null)
        setFlash('Action saved to the case history.')
        await onRefresh?.()
        return true
      }
      dispatch({ type: 'OFFICER_ACT', payload: { id: g.id, note: cleanInput(note).trim(), evidenceName: '' } })
      setNote('')
      setFlash('Action saved to the case history.')
      return true
    })

  const claimResolved = () =>
    run(async () => {
      if (validateRemark(remark)) return false
      setError('')
      setFlash('')
      if (g.live) {
        const fileProblem = checkLiveFile(proofFile)
        if (fileProblem) { setError(fileProblem); return false }
        try {
          const evidenceIds = proofFile ? [await uploadLiveFile(proofFile)] : []
          const res = await apiRequest(`/api/officer/grievances/${encodeURIComponent(g.id)}/resolution-attempts`, {
            method: 'POST',
            body: { claimText: cleanInput(remark).trim(), ...(evidenceIds.length ? { evidenceIds } : {}), expectedVersion: g.version },
          })
          if (!res?.data?.id) throw new Error('The server did not confirm the resolution attempt.')
        } catch (err) {
          setError(err?.message || 'The closure claim could not be submitted. Try again.')
          return false
        }
        setRemark('')
        setProofFile(null)
        setFlash('Closure claim submitted. The citizen must now verify it.')
        await onRefresh?.()
        return true
      }
      dispatch({ type: 'OFFICER_RESOLVE', payload: { id: g.id, remark: cleanInput(remark).trim(), evidenceName: '' } })
      setRemark('')
      setFlash('Closure claim submitted. The citizen must now verify it.')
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
        <span className="font-serif text-[17px] font-bold tracking-wide text-clay lg:text-[19px]">{displayId}</span>
        <StatusBadge status={g.status} />
        <span className={'ml-auto rounded-full px-3 py-1 text-[11.5px] font-bold ' + (g.priority === 'High' ? 'bg-dangersoft text-danger' : g.priority === 'Medium' ? 'bg-[var(--amber-soft)] text-amber' : 'bg-bluesoft text-blue')}>{g.priority} priority</span>
      </div>
      <h2 className="mt-2 font-serif text-[26px] font-semibold leading-tight text-ink lg:text-[30px]">{g.title}</h2>
      {g.description && <p className="mt-2 text-[14.5px] leading-relaxed text-muted lg:text-[15px]">{g.description}</p>}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4">
          <User className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
          <div className="min-w-0">
            <p className="text-[11.5px] text-muted">Assigned officer</p>
            <p className="truncate text-sm font-semibold text-ink">{g.officer || 'You'}</p>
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
              {g.status === 'verified' ? 'Closed' : sla.text}{sla.due ? ' · due ' + fmtDate(new Date(sla.due).toISOString()) : ''}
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
      {error && (
        <div role="alert" className="mt-4 rounded-2xl border border-danger/20 bg-dangersoft px-4 py-3 text-sm text-danger">{error}</div>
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
            <label className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <span className="font-semibold text-ink">Photo or PDF (optional)</span>
              <input type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={(e) => setActionFile(e.target.files?.[0] || null)} className="min-w-0 flex-1 text-[12px]" />
            </label>
            <p className="mt-1 text-[11px] text-muted">JPG, PNG or PDF up to 10 MB. {actionFile ? 'Selected: ' + cleanLine(actionFile.name) : 'No file selected.'}</p>
            <button
              onClick={saveAction}
              disabled={busy || !note.trim() || !!noteErr}
              aria-busy={busy}
              className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-semibold text-brandink transition hover:opacity-90 disabled:opacity-40 sm:w-auto"
            >
              {busy ? 'Saving...' : 'Save action update'}
            </button>
          </div>

          <div className="mt-3 rounded-[24px] border border-dashed border-clay/50 bg-bg p-5">
            <p className="text-[15px] font-bold text-ink">Claim the case resolved</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">This records “Resolved – awaiting citizen verification”. The case closes only when the citizen confirms.</p>
            {g.status === 'disputed' && g.verification?.note && (
              <p className="mt-2 rounded-xl bg-dangersoft px-3 py-2 text-[12.5px] text-danger">Citizen dispute: “{g.verification.note}”</p>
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
            <label className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <span className="font-semibold text-ink">Proof photo or PDF (optional)</span>
              <input type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={(e) => setProofFile(e.target.files?.[0] || null)} className="min-w-0 flex-1 text-[12px]" />
            </label>
            <p className="mt-1 text-[11px] text-muted">JPG, PNG or PDF up to 10 MB. {proofFile ? 'Selected: ' + cleanLine(proofFile.name) : 'No file selected.'}</p>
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
                {g.resolution?.remark ? `Your claim: “${g.resolution.remark}”. ` : ''}You cannot close this case. The citizen must verify or dispute it. No reply keeps it unverified.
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
            <p className="mt-1 text-[13px] leading-relaxed text-ink/80">
              {g.verification?.note ? `“${g.verification.note}” · ` : ''}{g.verification?.at ? fmtDate(g.verification.at) : ''}{g.verification?.rating ? ` · rating ${g.verification.rating}/5` : ''}
            </p>
          </div>
        </div>
      )}

      {(g.evidence?.length > 0 || g.resolution?.evidence?.length > 0) && (
        <div className="mt-6">
          <p className="text-[14px] font-bold text-ink">Evidence on record</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[...(g.evidence || []), ...(g.resolution?.evidence || [])].filter((f, i, list) => list.findIndex((x) => x.id && x.id === f.id) === i).map((f, i) => (
              <span key={(f.id || f.name) + i} className="inline-flex items-center gap-2 rounded-full border border-line bg-bg px-3 py-2 text-[12.5px] font-medium text-ink">
                <FileText className="h-3.5 w-3.5 text-blue" /> {f.name}{f.size ? ` · ${f.size}` : ''}
                {f.id && <button type="button" onClick={() => { void downloadEvidence(f.id, f.name) }} aria-label={'Download ' + f.name} className="grid h-7 w-7 place-items-center rounded-full text-clay hover:bg-surface2"><Download className="h-3.5 w-3.5" /></button>}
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

export default function Officer({ id, onLogin }) {
  const { session, apiRequest } = useApp()
  const user = session.user
  const isOfficer = user?.role === 'OFFICER'
  const [filter, setFilter] = useState('all')
  const [reloadKey, setReloadKey] = useState(0)
  const [queue, setQueue] = useState({ loading: false, error: '', items: [] })
  const [detail, setDetail] = useState({ loading: false, error: '', data: null })

  useEffect(() => {
    if (!isOfficer) return
    let cancelled = false
    setQueue((q) => ({ ...q, loading: true, error: '' }))
    apiRequest('/api/officer/grievances?limit=100')
      .then((res) => {
        if (cancelled) return
        setQueue({ loading: false, error: '', items: res?.data?.items || [] })
      })
      .catch((err) => {
        if (cancelled) return
        setQueue({ loading: false, error: err?.message || 'Could not load your assigned cases.', items: [] })
      })
    return () => { cancelled = true }
  }, [isOfficer, reloadKey, apiRequest])

  useEffect(() => {
    if (!isOfficer || !id) { setDetail({ loading: false, error: '', data: null }); return }
    let cancelled = false
    setDetail((d) => ({ ...d, loading: true, error: '' }))
    apiRequest(`/api/officer/grievances/${encodeURIComponent(id)}`)
      .then((res) => {
        if (cancelled) return
        const base = queue.items.find((item) => item.id === id)
        const mapped = queueToCase(base || { id, trackingId: '', title: 'Case', category: 'other', department: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 1 })
        setDetail({ loading: false, error: '', data: detailsToCase(res?.data || {}, mapped) })
      })
      .catch((err) => {
        if (cancelled) return
        setDetail({ loading: false, error: err?.message || 'Could not load this case.', data: null })
      })
    return () => { cancelled = true }
  }, [isOfficer, id, reloadKey, apiRequest, queue.items])

  const cases = sortForOfficer(queue.items.map(queueToCase))
  const filtered = cases.filter((g) => matchFilter(g, filter))
  const sel = id ? detail.data : null
  const refresh = () => setReloadKey((n) => n + 1)

  const counts = {
    all: cases.length,
    filed: cases.filter((g) => g.status === 'filed').length,
    active: cases.filter((g) => g.status === 'assigned' || g.status === 'in_progress').length,
    resolved: cases.filter((g) => g.status === 'resolved').length,
    disputed: cases.filter((g) => g.status === 'disputed').length,
    verified: cases.filter((g) => g.status === 'verified').length,
  }
  const overdue = cases.filter((g) => !['verified', 'resolved'].includes(g.status) && slaInfo(g).overdue).length
  const initials = (user?.displayName || 'Officer').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  const deptName = cases.find((g) => g.dept)?.dept || 'Department officer'

  return (
    <div className="mx-auto w-full max-w-[1280px] px-5 pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
      <SectionLabel>Officer workspace</SectionLabel>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[30px] font-semibold leading-[1.08] tracking-tight text-ink md:text-[38px] lg:text-[44px]">Cases that need action.</h1>
          <p className="mt-2 max-w-[520px] text-[14px] leading-relaxed text-muted lg:text-[15px]">Manage assigned cases, record actions and evidence, and submit closure claims for citizen verification.</p>
        </div>
        {isOfficer && (
          <div className="flex items-center gap-3 rounded-full border border-line bg-surface py-2 pl-2 pr-4 shadow-card">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-brand font-serif text-sm font-bold text-brandink">{initials}</span>
            <div className="leading-tight">
              <p className="text-[13px] font-semibold text-ink">{user?.displayName || 'Officer'}</p>
              <p className="text-[11px] text-muted">{deptName}</p>
            </div>
          </div>
        )}
      </div>

      {!isOfficer ? (
        <div className="mt-7 flex min-h-[340px] flex-col items-center justify-center rounded-[28px] border border-line bg-surface px-6 py-12 text-center shadow-card">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay">
            <ShieldAlert className="h-6 w-6" />
          </span>
          <p className="mt-4 font-serif text-2xl font-semibold text-ink">Officer access only</p>
          <p className="mt-1 max-w-[400px] text-[13.5px] leading-relaxed text-muted">
            This workspace is for department officers. Sign in with a demo officer account to see the complaints sent to that department.
          </p>
          <button
            type="button"
            onClick={onLogin}
            className="mt-5 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-semibold text-brandink transition hover:opacity-90"
          >
            Pick a demo officer account <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <>
          <div className={(sel ? 'hidden md:grid ' : 'grid ') + 'mt-6 grid-cols-2 gap-3 md:mt-7 lg:grid-cols-4 lg:gap-4'}>
            <Kpi icon={Briefcase} value={counts.active} label="Open cases" tone="clay" hint="Assigned or in progress" />
            <Kpi icon={AlertTriangle} value={overdue} label="SLA overdue" tone={overdue ? 'danger' : 'sage'} hint="Open cases past the deadline" />
            <Kpi icon={Hourglass} value={counts.resolved} label="Awaiting citizen" tone="amber" hint="Closure claims not yet verified" />
            <Kpi icon={ShieldCheck} value={counts.verified} label="Verified closed" tone="sage" hint="Confirmed by the citizen" />
          </div>

          <div className="mt-6 grid items-start gap-5 md:grid-cols-[300px_1fr] lg:grid-cols-[370px_1fr] lg:gap-6">
            <aside className={(sel ? 'hidden md:block ' : '') + 'min-w-0 rounded-[28px] border border-line bg-surface p-4 shadow-card md:sticky md:top-[86px] lg:p-5'}>
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-bold text-ink">Assigned cases</p>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-surface2 px-2.5 py-1 text-[11.5px] font-semibold text-muted">{filtered.length}</span>
                  <button type="button" onClick={refresh} aria-label="Refresh assigned cases" disabled={queue.loading} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface2 disabled:opacity-50">
                    <RefreshCw className={'h-4 w-4 ' + (queue.loading ? 'animate-spin' : '')} />
                  </button>
                </div>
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
                {queue.loading && <p role="status" className="rounded-2xl bg-bg px-4 py-6 text-center text-[13px] text-muted">Loading assigned cases...</p>}
                {!queue.loading && queue.error && (
                  <div role="alert" className="rounded-2xl border border-danger/20 bg-dangersoft p-4">
                    <p className="text-[13px] text-danger">{queue.error}</p>
                    <button type="button" onClick={refresh} className="mt-3 rounded-full border border-danger/30 px-4 py-2 text-xs font-semibold text-danger">Try again</button>
                  </div>
                )}
                {!queue.loading && !queue.error && filtered.length === 0 && (
                  <p className="rounded-2xl bg-bg px-4 py-6 text-center text-[13px] leading-relaxed text-muted">
                    {cases.length ? 'No cases in this filter.' : 'No grievances are currently assigned to you.'}
                  </p>
                )}
                {!queue.loading && !queue.error && filtered.map((g) => {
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
                        <p className="truncate text-[11.5px] text-muted">{g.trackingId} · {categoryLabel(g.categoryId)} · {timeAgo(g.lastUpdateAt)}</p>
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

            <section className={(sel ? '' : 'hidden md:block ') + 'min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:p-6 lg:p-8'}>
              {id && detail.loading && !sel && (
                <p role="status" className="rounded-2xl bg-bg px-4 py-10 text-center text-[13px] text-muted">Loading case...</p>
              )}
              {id && detail.error && !sel && (
                <div role="alert" className="rounded-2xl border border-danger/20 bg-dangersoft p-4">
                  <p className="text-[13px] text-danger">{detail.error}</p>
                  <button type="button" onClick={refresh} className="mt-3 rounded-full border border-danger/30 px-4 py-2 text-xs font-semibold text-danger">Try again</button>
                </div>
              )}
              {sel ? (
                <CasePanel key={sel.id} g={sel} onBack={() => navigate('officer')} onRefresh={refresh} />
              ) : id ? null : (
                <div className="flex min-h-[320px] flex-col items-center justify-center px-6 text-center lg:min-h-[460px]">
                  <span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay">
                    <FileText className="h-6 w-6" />
                  </span>
                  <p className="mt-4 font-serif text-2xl font-semibold text-ink">Pick a case to start</p>
                  <p className="mt-1 max-w-[320px] text-[13.5px] leading-relaxed text-muted">Select a case from the list to record actions or submit a closure claim.</p>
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
