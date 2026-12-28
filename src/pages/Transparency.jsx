import { useState } from 'react'
import { BarChart3, ArrowRight, TrendingUp, Clock, ShieldCheck, ShieldAlert, RotateCcw, Users } from 'lucide-react'
import { useApp, derive } from '../store.jsx'
import { Donut, TrendChart, SectionLabel } from '../components/ui.jsx'

const TABS = ['Overview', 'Departments', 'Trends']

function DeptRow({ d, max = 100, rank }) {
  return (
    <div className="flex items-center gap-3 py-3">
      {rank && <span className="w-4 text-xs font-semibold text-muted">{rank}</span>}
      <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface2 text-[11px] font-bold text-ink">
        {d.icon ? <img src={d.icon} alt="" className="h-full w-full object-cover" /> : d.name.slice(0, 3)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-sm font-semibold text-ink">{d.name}</p>
          <p className="font-serif text-[17px] font-bold text-ink">{d.score}%</p>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface2">
            <div className="h-full rounded-full bg-gradient-to-r from-[#e2b486] to-[#b06a2f] transition-all duration-700" style={{ width: (d.score / max) * 100 + '%' }} />
          </div>
          <span className="hidden w-40 truncate text-right text-[11px] text-muted sm:block">{d.full}</span>
        </div>
      </div>
    </div>
  )
}

export default function Transparency() {
  const { state } = useApp()
  const d = derive(state)
  const [tab, setTab] = useState('Overview')
  const depts = [...state.depts].sort((a, b) => b.score - a.score)
  const trend = d.trend
  const disputed = state.grievances.filter((g) => g.status === 'disputed').length
  const awaiting = state.grievances.filter((g) => g.status === 'resolved').length
  const active = d.active

  return (
    <div className="mx-auto w-full max-w-[1240px] px-5 pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
      <div className="md:rounded-[32px] md:border md:border-line md:bg-surface md:p-8 md:shadow-card lg:p-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[22px] font-bold text-ink lg:font-serif lg:text-[34px] lg:font-semibold">Transparency</h1>
          <p className="mt-1 hidden text-sm text-muted lg:block">Anonymised lifecycle records and department-level performance. No personal data is shown.</p>
        </div>
        <span className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface2 text-ink">
          <BarChart3 className="h-5 w-5" />
        </span>
      </div>

      {/* Tabs */}
      <div className="mt-5 inline-flex w-full rounded-full border border-line bg-surface2 p-1 sm:w-auto" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={'flex-1 rounded-full px-5 py-2.5 text-[13.5px] font-semibold transition sm:flex-none ' + (tab === t ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'Overview' && (
        <div className="animate-rise mt-5">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-[1.05fr_1fr] lg:gap-5">
            <div className="rounded-[26px] border border-line bg-surface p-6 shadow-card">
              <div className="flex items-center gap-6">
                <Donut value={d.verifiedRate} size={134} />
                <div className="space-y-4">
                  <div>
                    <p className="text-[15px] font-bold text-ink">Verified Closures</p>
                    <p className="text-[13px] font-semibold text-sage">+4% from last month</p>
                  </div>
                  <div>
                    <p className="font-serif text-[24px] font-bold leading-none text-ink">2.3 Days</p>
                    <p className="mt-1 text-[12.5px] text-muted">Avg. Resolution Time</p>
                  </div>
                </div>
              </div>
              <p className="mt-5 border-t border-line pt-4 text-[12.5px] leading-relaxed text-muted">
                A closure counts only after the citizen confirms the fix. Unanswered closures stay unverified and never count as verified.
              </p>
            </div>

            <div className="rounded-[26px] border border-line bg-surface p-5 shadow-card">
              <p className="text-[16px] font-bold text-ink">Monthly Trend</p>
              <p className="text-[12px] text-muted">Share of closures verified by citizens</p>
              <div className="mt-2">
                <TrendChart data={trend} height={176} />
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-[26px] border border-line bg-surface p-5 shadow-card md:mt-5 md:p-6">
            <div className="flex items-center justify-between">
              <p className="text-[16px] font-bold text-ink">Top Performing Departments</p>
              <button onClick={() => setTab('Departments')} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink hover:text-clay">
                View all <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2 divide-y divide-line">
              {depts.slice(0, 2).map((dep) => (
                <DeptRow key={dep.name} d={dep} />
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'Departments' && (
        <div className="animate-rise mt-5 space-y-4">
          <div className="rounded-[26px] border border-line bg-surface p-6 shadow-card">
            <div className="flex items-center justify-between">
              <p className="text-[16px] font-bold text-ink">Department Scorecard</p>
              <span className="text-xs text-muted">Verified closure rate</span>
            </div>
            <div className="mt-2 divide-y divide-line">
              {depts.map((dep, i) => (
                <DeptRow key={dep.name} d={dep} rank={i + 1} />
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-4">
            {[
              { label: 'Cases in the public view', value: d.total, icon: Users },
              { label: 'Awaiting citizen verification', value: awaiting, icon: ShieldCheck },
              { label: 'Disputed closures', value: disputed, icon: ShieldAlert },
            ].map((s) => {
              const Icon = s.icon
              return (
                <div key={s.label} className="rounded-[24px] border border-line bg-surface p-5 shadow-card">
                  <Icon className="h-5 w-5 text-clay" />
                  <p className="mt-3 font-serif text-3xl font-bold text-ink">{s.value}</p>
                  <p className="mt-1 text-[12.5px] leading-snug text-muted">{s.label}</p>
                </div>
              )
            })}
          </div>
          <p className="text-center text-xs text-muted">Synthetic records only · names, phone numbers and addresses are never shown here.</p>
        </div>
      )}

      {tab === 'Trends' && (
        <div className="animate-rise mt-5 space-y-4">
          <div className="rounded-[26px] border border-line bg-surface p-6 shadow-card">
            <SectionLabel>Verification rate</SectionLabel>
            <p className="mt-2 font-serif text-[36px] font-bold leading-none text-ink">
              {d.verifiedRate}% <span className="font-sans text-sm font-medium text-sage">verified closures</span>
            </p>
            <div className="mt-3">
              <TrendChart data={trend} height={200} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-4">
            {[
              { icon: TrendingUp, title: 'Rising verification', text: 'Citizen-confirmed closures grew from 81% in July to ' + d.verifiedRate + '% this month.' },
              { icon: Clock, title: 'Transfers do not reset the clock', text: 'The SLA deadline runs from filing. Hand-offs add history, not extra time.' },
              { icon: RotateCcw, title: 'Silence is never approval', text: awaiting + ' closure claim(s) are waiting for a citizen reply and stay unverified.' },
            ].map((c) => {
              const Icon = c.icon
              return (
                <div key={c.title} className="rounded-[24px] border border-line bg-surface p-5 shadow-card">
                  <Icon className="h-5 w-5 text-clay" />
                  <p className="mt-3 text-sm font-bold text-ink">{c.title}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">{c.text}</p>
                </div>
              )
            })}
          </div>
          <div className="rounded-[26px] border border-line bg-surface2 p-5 text-[13px] leading-relaxed text-muted">
            <strong className="text-ink">Pattern flags:</strong> rule-based checks surface repeat delays, unusual closures and excess transfers. Flags start a review; they never decide guilt. Active cases in public view: {active}.
          </div>
        </div>
      )}
      </div>
    </div>
  )
}
