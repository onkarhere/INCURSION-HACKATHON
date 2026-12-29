import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Building2, Clock3, FileText, MapPin, RefreshCw, UserRound } from 'lucide-react'
import { useApp } from '../store.jsx'
import { Btn, SectionLabel } from '../components/ui.jsx'
import { CATEGORIES } from '../data.js'

function displayDate(value) {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not recorded'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function categoryName(value) {
  return CATEGORIES.find((category) => category.id === String(value || '').toLowerCase())?.label || value || 'Uncategorised'
}

function messageFor(error, fallback) {
  if (error?.status === 403) return 'Your account is not authorised to use assignment tools.'
  if (error?.status === 404) return 'This grievance could not be found. Refresh the queue and select it again.'
  return error?.message || fallback
}

function normalizeQueueItem(item) {
  return {
    id: item.id,
    trackingId: item.tracking_id,
    category: item.category,
    title: item.title,
    createdAt: item.created_at,
    version: item.version,
    departmentId: item.department_id,
    department: item.department,
    status: item.status || 'FILED',
    officer: item.officer || '',
  }
}

function InfoLine({ icon: Icon, label, children }) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
        <div className="mt-0.5 text-sm leading-relaxed text-ink">{children}</div>
      </div>
    </div>
  )
}

export default function Assignments() {
  const { apiRequest, session } = useApp()
  const userId = session.user?.id
  const [items, setItems] = useState([])
  const [queueState, setQueueState] = useState({ loading: true, error: '' })
  const [queueRevision, setQueueRevision] = useState(0)
  const [queueMode, setQueueMode] = useState('unassigned')
  const [departments, setDepartments] = useState([])
  const [handoffReason, setHandoffReason] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [selectedDepartmentId, setSelectedDepartmentId] = useState('')
  const [detail, setDetail] = useState(null)
  const [detailState, setDetailState] = useState({ loading: false, error: '' })
  const [detailRevision, setDetailRevision] = useState(0)
  const [officers, setOfficers] = useState([])
  const [officerState, setOfficerState] = useState({ loading: false, error: '' })
  const [officerId, setOfficerId] = useState('')
  const [assignment, setAssignment] = useState(null)
  const [assignmentError, setAssignmentError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [escalations, setEscalations] = useState({ loading: true, error: '', items: [], total: 0 })
  const [checking, setChecking] = useState(false)
  const [checkMessage, setCheckMessage] = useState('')
  const [escalationRevision, setEscalationRevision] = useState(0)
  const submitLock = useRef(false)

  useEffect(() => {
    setItems([])
    setSelectedId('')
    setSelectedDepartmentId('')
    setDetail(null)
    setOfficers([])
    setOfficerId('')
    setAssignment(null)
    setAssignmentError('')
  }, [userId])

  useEffect(() => {
    if (session.user?.role !== 'ASSIGNER') return
    let active = true
    apiRequest('/api/assignments/departments')
      .then((response) => {
        if (active && Array.isArray(response?.data?.items)) setDepartments(response.data.items)
      })
      .catch(() => {})
    return () => { active = false }
  }, [apiRequest, session.user?.role, userId])

  useEffect(() => {
    let active = true
    setQueueState({ loading: true, error: '' })
    apiRequest(queueMode === 'unassigned' ? '/api/assignments/unassigned' : '/api/assignments/cases')
      .then((response) => {
        const rows = response?.data?.items
        if (!Array.isArray(rows)) throw new Error('The assignment queue response was invalid.')
        if (!active) return
        setItems(rows.map(normalizeQueueItem))
        setQueueState({ loading: false, error: '' })
      })
      .catch((error) => {
        if (!active) return
        setItems([])
        setQueueState({ loading: false, error: messageFor(error, 'Could not load the assignment cases.') })
      })
    return () => { active = false }
  }, [apiRequest, queueRevision, queueMode, userId])

  useEffect(() => {
    if (!selectedId) {
      setDetail(null)
      setDetailState({ loading: false, error: '' })
      return
    }
    let active = true
    setDetail(null)
    setDetailState({ loading: true, error: '' })
    setAssignmentError('')
    apiRequest(`/api/grievances/${encodeURIComponent(selectedId)}`)
      .then((response) => {
        if (!response?.data?.id) throw new Error('The grievance detail response was invalid.')
        if (!active) return
        setDetail(response.data)
        setDetailState({ loading: false, error: '' })
      })
      .catch((error) => {
        if (!active) return
        setDetail(null)
        setDetailState({ loading: false, error: messageFor(error, 'Could not load this grievance.') })
      })
    return () => { active = false }
  }, [apiRequest, selectedId, detailRevision, userId])

  useEffect(() => {
    if (!selectedId || !selectedDepartmentId) {
      setOfficers([])
      setOfficerId('')
      setOfficerState({ loading: false, error: '' })
      return
    }
    let active = true
    setOfficers([])
    setOfficerId('')
    setOfficerState({ loading: true, error: '' })
    apiRequest(`/api/assignments/officers?departmentId=${encodeURIComponent(selectedDepartmentId)}`)
      .then((response) => {
        const rows = response?.data?.items
        if (!Array.isArray(rows)) throw new Error('The officer list response was invalid.')
        if (!active) return
        setOfficers(rows)
        setOfficerState({ loading: false, error: '' })
      })
      .catch((error) => {
        if (!active) return
        setOfficers([])
        setOfficerState({ loading: false, error: messageFor(error, 'Could not load active officers for this department.') })
      })
    return () => { active = false }
  }, [apiRequest, selectedId, selectedDepartmentId, userId])

  useEffect(() => {
    if (session.user?.role !== 'ASSIGNER') return
    let active = true
    setEscalations((prev) => ({ ...prev, loading: true, error: '' }))
    apiRequest('/api/assignments/escalations?limit=25')
      .then((response) => {
        const data = response?.data
        if (!Array.isArray(data?.items)) throw new Error('The escalation list response was invalid.')
        if (!active) return
        setEscalations({ loading: false, error: '', items: data.items, total: data.total || data.items.length })
      })
      .catch((error) => {
        if (!active) return
        setEscalations({ loading: false, error: messageFor(error, 'Could not load escalations.'), items: [], total: 0 })
      })
    return () => { active = false }
  }, [apiRequest, escalationRevision, session.user?.role])

  const runCheck = async () => {
    if (checking) return
    setChecking(true)
    setCheckMessage('')
    try {
      const response = await apiRequest('/api/assignments/escalations/check', { method: 'POST' })
      const data = response?.data || {}
      setCheckMessage(`Overdue check done. New escalations: ${data.created ?? 0}. Closed: ${data.closed ?? 0}.`)
      setEscalationRevision((revision) => revision + 1)
    } catch (error) {
      setCheckMessage(messageFor(error, 'The overdue check could not be run.'))
    } finally {
      setChecking(false)
    }
  }

  const refreshQueue = () => setQueueRevision((revision) => revision + 1)
  const refreshDetail = () => setDetailRevision((revision) => revision + 1)
  const selectItem = (item) => {
    setSelectedId(item.id)
    setSelectedDepartmentId(item.departmentId)
    setOfficerId('')
    setHandoffReason('')
    setAssignment(null)
    setAssignmentError('')
  }

  const changeMode = (mode) => {
    if (mode === queueMode) return
    setQueueMode(mode)
    setItems([])
    setSelectedId('')
    setSelectedDepartmentId('')
    setOfficerId('')
    setHandoffReason('')
    setDetail(null)
    setAssignment(null)
    setAssignmentError('')
  }

  const submitAssignment = async (event) => {
    event.preventDefault()
    if (submitLock.current || !detail?.id || !Number.isInteger(detail.version) || !officerId || !selectedDepartmentId) return
    submitLock.current = true
    setSubmitting(true)
    setAssignment(null)
    setAssignmentError('')
    try {
      const isTransfer = detail.status !== 'FILED'
      if (isTransfer && handoffReason.trim().length < 3) {
        setAssignmentError('Add a short hand-off reason for the transfer.')
        return
      }
      const response = await apiRequest(`/api/assignments/${encodeURIComponent(detail.id)}/assign`, {
        method: 'POST',
        body: { officerId, departmentId: selectedDepartmentId, expectedVersion: detail.version, ...(isTransfer ? { handoffReason: handoffReason.trim() } : {}) },
      })
      const confirmed = response?.data
      if (!confirmed?.assignmentId || !Number.isInteger(confirmed.version)) {
        throw new Error('The server response did not confirm the assignment. Refresh the grievance before continuing.')
      }
      setHandoffReason('')
      setAssignment(confirmed)
      setQueueRevision((revision) => revision + 1)
      setDetailRevision((revision) => revision + 1)
    } catch (error) {
      if (error?.status === 409) {
        setAssignmentError('This grievance changed while you were assigning it. Its latest details have been loaded; review them and try again.')
        setQueueRevision((revision) => revision + 1)
        setDetailRevision((revision) => revision + 1)
      } else {
        setAssignmentError(messageFor(error, 'The assignment could not be saved. Check the connection and try again.'))
      }
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  const selected = items.find((item) => item.id === selectedId)
  const location = detail?.location
  const locationText = [location?.address, location?.landmark, location?.city].filter(Boolean).join(', ')
    || (Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude) ? `${location.latitude}, ${location.longitude}` : '')
  const selectedOfficer = officers.find((officer) => officer.id === officerId)

  return (
    <div className="mx-auto w-full max-w-[1280px] px-5 pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
      <SectionLabel>Assignment workspace</SectionLabel>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[30px] font-semibold leading-[1.08] tracking-tight text-ink md:text-[38px] lg:text-[44px]">Cases ready for assignment.</h1>
          <p className="mt-2 max-w-[580px] text-[14px] leading-relaxed text-muted lg:text-[15px]">Review filed grievances and assign each one to an active officer in its routed department.</p>
        </div>
        <Btn variant="outline" onClick={refreshQueue} disabled={queueState.loading} aria-label="Refresh unassigned grievances">
          <RefreshCw className={'h-4 w-4 ' + (queueState.loading ? 'animate-spin' : '')} /> Refresh queue
        </Btn>
      </div>

      <div className="mt-6 grid items-start gap-5 md:grid-cols-[320px_1fr] lg:grid-cols-[370px_1fr] lg:gap-6">
        <aside className="min-w-0 rounded-[28px] border border-line bg-surface p-4 shadow-card md:sticky md:top-[86px] lg:p-5">
          <div className="flex items-center justify-between">
            <p className="text-[15px] font-bold text-ink">{queueMode === 'unassigned' ? 'Unassigned grievances' : 'Active cases'}</p>
          </div>
          <div className="mt-3 inline-flex w-full rounded-full border border-line bg-surface2 p-1" role="tablist">
            {[['unassigned', 'Unassigned'], ['active', 'Active cases']].map(([mode, label]) => (
              <button key={mode} type="button" role="tab" aria-selected={queueMode === mode} onClick={() => changeMode(mode)}
                className={'flex-1 rounded-full px-3 py-2 text-[12px] font-semibold transition ' + (queueMode === mode ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}>
                {label}
              </button>
            ))}
          </div>
          {queueState.loading && <p className="mt-4 rounded-2xl bg-bg px-4 py-6 text-center text-sm text-muted" role="status">Loading the assignment queue…</p>}
          {!queueState.loading && queueState.error && (
            <div className="mt-4 rounded-2xl border border-danger/20 bg-dangersoft p-4" role="alert">
              <p className="text-sm text-danger">{queueState.error}</p>
              <Btn variant="outline" className="mt-3 px-4 py-2 text-xs" onClick={refreshQueue}>Try again</Btn>
            </div>
          )}
          {!queueState.loading && !queueState.error && items.length === 0 && (
            <p className="mt-4 rounded-2xl bg-bg px-4 py-6 text-center text-sm leading-relaxed text-muted">{queueMode === 'unassigned' ? 'There are no grievances waiting for initial assignment.' : 'There are no active cases to transfer.'}</p>
          )}
          {!queueState.loading && !queueState.error && items.length > 0 && (
            <div className="no-scrollbar mt-3 max-h-[620px] space-y-2 overflow-y-auto pr-0.5">
              {items.map((item) => (
                <button key={item.id} type="button" onClick={() => selectItem(item)} aria-pressed={selectedId === item.id}
                  className={'block w-full rounded-2xl border p-3 text-left transition ' + (selectedId === item.id ? 'border-clay bg-[var(--amber-soft)]' : 'border-line bg-bg hover:border-clay/50')}>
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface2 text-clay"><FileText className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-ink">{item.title}</span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-muted">{item.trackingId} · {categoryName(item.category)}</span>
                      <span className="mt-1.5 block truncate text-[11.5px] text-muted">{item.department}{item.officer ? ' · ' + item.officer : ''}{queueMode === 'active' ? ' · ' + item.status.replaceAll('_', ' ').toLowerCase() : ''}</span>
                      <span className="mt-1 block text-[11px] text-muted">Filed {displayDate(item.createdAt)}</span>
                    </span>
                    <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </aside>

        <section className="min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:p-6 lg:p-8">
          {!selectedId && <div className="flex min-h-[320px] flex-col items-center justify-center px-6 text-center lg:min-h-[460px]">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay"><FileText className="h-6 w-6" /></span>
            <p className="mt-4 font-serif text-2xl font-semibold text-ink">Select a grievance to review</p>
            <p className="mt-1 max-w-[340px] text-[13.5px] leading-relaxed text-muted">The full case record and eligible officers will load here.</p>
          </div>}
          {selectedId && detailState.loading && <p className="py-16 text-center text-sm text-muted" role="status">Loading grievance details…</p>}
          {selectedId && !detailState.loading && detailState.error && <div className="py-12 text-center" role="alert">
            <p className="text-sm text-danger">{detailState.error}</p>
            <Btn variant="outline" className="mt-4" onClick={refreshDetail}>Reload grievance</Btn>
          </div>}
          {selectedId && !detailState.loading && detail && (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-clay">{detail.trackingId}</p>
                  <h2 className="mt-1 font-serif text-[26px] font-semibold leading-tight text-ink lg:text-[30px]">{detail.title}</h2>
                </div>
                <span className="rounded-full bg-surface2 px-3 py-1.5 text-xs font-semibold text-muted">Version {detail.version}</span>
              </div>
              <div className="mt-5 grid gap-4 rounded-2xl border border-line bg-bg p-4 sm:grid-cols-2">
                <InfoLine icon={FileText} label="Category">{categoryName(detail.category)}</InfoLine>
                <InfoLine icon={Building2} label="Department">{detail.department || selected?.department || 'Not recorded'}</InfoLine>
                <InfoLine icon={Clock3} label="Filed">{displayDate(detail.filedAt)}</InfoLine>
                <InfoLine icon={MapPin} label="Location">{locationText || 'No location details provided'}</InfoLine>
              </div>
              <div className="mt-5">
                <h3 className="text-sm font-bold text-ink">Description</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted">{detail.description}</p>
              </div>
              {Array.isArray(detail.assignments) && detail.assignments.length > 0 && <div className="mt-5">
                <h3 className="text-sm font-bold text-ink">Assignment history</h3>
                <ol className="mt-2 space-y-2">
                  {detail.assignments.map((entry) => <li key={entry.id} className="rounded-2xl border border-line bg-bg px-4 py-3 text-sm">
                    <p className="font-semibold text-ink">{entry.department} · {entry.officer}</p>
                    <p className="mt-1 text-xs text-muted">Assigned {displayDate(entry.assigned_at)}{entry.ended_at ? ` · Ended ${displayDate(entry.ended_at)}` : ' · Current assignment'}</p>
                    {entry.handoff_reason && <p className="mt-1 text-xs text-muted">Hand-off: {entry.handoff_reason}</p>}
                  </li>)}
                </ol>
              </div>}

              {assignment && <div className="mt-5 rounded-2xl border border-sage/30 bg-sagesoft p-4" role="status">
                <p className="font-semibold text-sage">Assignment saved by the server.</p>
                <p className="mt-1 text-sm text-ink">{selectedOfficer?.display_name || 'Selected officer'} · {selectedOfficer?.department || detail.department}</p>
                <p className="mt-1 text-xs text-muted">Assignment {assignment.assignmentId} · SLA started {displayDate(assignment.slaStartedAt)} · Deadline {displayDate(assignment.slaDeadlineAt)}</p>
              </div>}
              {assignmentError && <div className="mt-4 flex gap-2 rounded-2xl border border-danger/20 bg-dangersoft p-4 text-sm text-danger" role="alert"><AlertTriangle className="h-4 w-4 shrink-0" />{assignmentError}</div>}

              <form onSubmit={submitAssignment} className="mt-6 rounded-[24px] border border-line bg-bg p-4 sm:p-5">
                <h3 className="text-[15px] font-bold text-ink">{detail.status === 'FILED' ? 'Assign to an officer' : 'Transfer to another officer'}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">Only active officers in the selected department are listed. The original deadline does not reset on transfer.</p>
                {detail.status !== 'FILED' && departments.length > 0 && <label className="mt-4 block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Department</span>
                  <select value={selectedDepartmentId} onChange={(event) => { setSelectedDepartmentId(event.target.value); setOfficerId('') }} disabled={submitting} className="min-h-12 w-full appearance-none rounded-2xl border border-line bg-surface px-4 text-sm text-ink outline-none focus:border-clay">
                    {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                  </select>
                </label>}
                {detail.status !== 'FILED' && <label className="mt-4 block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Hand-off reason</span>
                  <textarea value={handoffReason} onChange={(event) => setHandoffReason(event.target.value.slice(0, 1000))} rows={2} maxLength={1000} placeholder="Why is this case being transferred?" className="w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none focus:border-clay" />
                </label>}
                {officerState.loading && <p className="mt-4 text-sm text-muted" role="status">Loading active officers…</p>}
                {!officerState.loading && officerState.error && <p className="mt-4 text-sm text-danger" role="alert">{officerState.error}</p>}
                {!officerState.loading && !officerState.error && officers.length === 0 && <p className="mt-4 rounded-xl bg-surface px-4 py-3 text-sm text-muted">No active officers are available in this department.</p>}
                {!officerState.loading && !officerState.error && officers.length > 0 && <label className="mt-4 block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Officer</span>
                  <span className="relative block"><UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                    <select value={officerId} onChange={(event) => setOfficerId(event.target.value)} disabled={submitting} required className="min-h-12 w-full appearance-none rounded-2xl border border-line bg-surface pl-10 pr-4 text-sm text-ink outline-none focus:border-clay">
                      <option value="">Choose an active officer</option>
                      {officers.map((officer) => <option key={officer.id} value={officer.id}>{officer.display_name} · {officer.department}</option>)}
                    </select>
                  </span>
                </label>}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] leading-relaxed text-muted">Initial assignment starts the SLA using the server’s configured deadline.</p>
                  <Btn type="submit" disabled={submitting || !officerId || officerState.loading || !officers.some((officer) => officer.id === officerId) || (detail.status !== 'FILED' && handoffReason.trim().length < 3)}>
                    {submitting ? 'Saving…' : detail.status === 'FILED' ? 'Assign grievance' : 'Transfer case'}
                  </Btn>
                </div>
                {detail.status === 'AWAITING_CITIZEN_VERIFICATION' && <p className="mt-3 text-xs text-muted">Citizen verification is pending. A transfer changes the responsible officer without closing the case.</p>}
              </form>
            </div>
          )}
        </section>
      </div>

      <section className="mt-6 rounded-[28px] border border-line bg-surface p-5 shadow-card lg:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[15px] font-bold text-ink">Escalations</p>
            <p className="mt-1 text-xs text-muted">Overdue cases and disputed follow-ups that need attention.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Btn variant="outline" onClick={runCheck} disabled={checking}>
              {checking ? 'Checking...' : 'Run overdue check'}
            </Btn>
            <Btn variant="outline" onClick={() => setEscalationRevision((revision) => revision + 1)} disabled={escalations.loading} aria-label="Refresh escalations">
              <RefreshCw className={'h-4 w-4 ' + (escalations.loading ? 'animate-spin' : '')} /> Refresh
            </Btn>
          </div>
        </div>
        {checkMessage && <p className="mt-3 rounded-2xl border border-line bg-bg px-4 py-3 text-sm text-ink" role="status">{checkMessage}</p>}
        {escalations.loading && <p className="mt-4 rounded-2xl bg-bg px-4 py-6 text-center text-sm text-muted" role="status">Loading escalations...</p>}
        {!escalations.loading && escalations.error && (
          <div className="mt-4 rounded-2xl border border-danger/20 bg-dangersoft p-4" role="alert">
            <p className="text-sm text-danger">{escalations.error}</p>
          </div>
        )}
        {!escalations.loading && !escalations.error && escalations.items.length === 0 && (
          <p className="mt-4 rounded-2xl bg-bg px-4 py-6 text-center text-sm text-muted">No escalations recorded yet.</p>
        )}
        {!escalations.loading && !escalations.error && escalations.items.length > 0 && (
          <div className="mt-4 space-y-2">
            {escalations.items.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-bg p-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface2 text-clay"><AlertTriangle className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-ink">{item.title}</p>
                  <p className="truncate text-[11.5px] text-muted">{item.trackingId} · {categoryName(item.category)} · {item.department || 'Unassigned'}</p>
                  <p className="mt-0.5 text-[11px] text-muted">{item.kind === 'DISPUTE_FOLLOWUP' ? 'Dispute follow-up' : item.kind === 'VERIFICATION_REMINDER' ? 'Verification reminder' : 'Department deadline'} · Level {item.level} · Triggered {displayDate(item.triggeredAt)}</p>
                </div>
                <span className={'rounded-full px-3 py-1 text-[11.5px] font-semibold ' + (item.status === 'OPEN' ? 'bg-dangersoft text-danger' : item.status === 'ACKNOWLEDGED' ? 'bg-ambersoft text-amber' : 'bg-sagesoft text-sage')}>{item.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
