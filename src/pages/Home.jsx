import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Search, Check, Clock, BarChart3, Landmark, FileText, Users, Cog, ShieldCheck, CheckCircle2, Bell, Sun, Moon } from 'lucide-react'
import { useApp, timeAgo } from '../store.jsx'
import { navigate } from '../router.js'
import { CATEGORIES } from '../data.js'
import { CountUp, StatusStamp, SectionLabel, Logo, useMediaQuery } from '../components/ui.jsx'
import { usePublicTransparency } from '../hooks/usePublicTransparency.js'

const UI_STATUS = {
  FILED: 'filed',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'resolved',
  DISPUTED: 'disputed',
  VERIFIED_RESOLVED: 'verified',
}

const STEPS = [
  {
    n: '1. Report',
    label: 'Report',
    d: 'File a grievance and get a tracking ID.',
    icon: FileText,
    bg: '#f5e3d1',
    fg: '#5a3418',
    circle: 'bg-[#fce0cd] text-[#b54a28] dark:bg-[#3a2418] dark:text-[#f2a882]',
  },
  {
    n: '2. Assign',
    label: 'Assign',
    d: 'Department and officer are assigned.',
    icon: Users,
    bg: '#ece8fb',
    fg: '#3d3480',
    circle: 'bg-[#dfe9fb] text-[#3f62c9] dark:bg-[#1e2a44] dark:text-[#9db4f2]',
  },
  {
    n: '3. Act + Evidence',
    label: 'Act + Evidence',
    d: 'Officer completes work and uploads proof.',
    icon: Cog,
    bg: '#e2f1ea',
    fg: '#2c5f47',
    circle: 'bg-[#eae2f8] text-[#6b4bb8] dark:bg-[#2c2342] dark:text-[#c0a8f0]',
  },
  {
    n: '4. Verify',
    label: 'Verify',
    d: 'Citizen verifies the work.',
    icon: ShieldCheck,
    bg: '#fbe6dd',
    fg: '#7a3a24',
    circle: 'bg-[#fde7c2] text-[#ab741b] dark:bg-[#3a2b15] dark:text-[#f2c37a]',
  },
  {
    n: '5. Resolved',
    label: 'Resolved',
    d: 'Complaint officially closed.',
    icon: CheckCircle2,
    bg: '#e6f2dc',
    fg: '#3a6326',
    circle: 'bg-[#2f6d46] text-white',
  },
]

function liveStats(data) {
  const verifiedRate = data?.verifiedClosureRate?.rate
  const disputeRate = data?.disputeRate?.rate
  const hours = data?.averageHoursToFirstResolutionAttempt?.hours
  const departments = Array.isArray(data?.departments) ? data.departments.length : null
  const avg = typeof hours === 'number'
    ? hours < 24
      ? { value: hours, suffix: ' hrs', decimals: 1, label: 'Avg. First Response' }
      : { value: hours / 24, suffix: ' days', decimals: 1, label: 'Avg. First Response' }
    : { value: null, suffix: '', decimals: 0, label: 'Avg. First Response' }
  return [
    { value: typeof verifiedRate === 'number' ? verifiedRate : null, suffix: '%', decimals: 1, label: 'Verified Closures', icon: Check, tone: 'sage' },
    { ...avg, icon: Clock, tone: 'amber' },
    { value: typeof disputeRate === 'number' ? disputeRate : null, suffix: '%', decimals: 1, label: 'Disputes', icon: BarChart3, tone: 'blue' },
    { value: typeof departments === 'number' ? departments : null, suffix: '', decimals: 0, label: 'Departments Reporting', icon: Landmark, tone: 'clay' },
  ]
}

function StatValue({ stat }) {
  if (stat.value === null || stat.value === undefined) return <span className="text-muted">—</span>
  return <CountUp value={stat.value} suffix={stat.suffix} decimals={stat.decimals} />
}

function HowItWorksPanel({ className = '' }) {
  return (
    <div
      className={
        'rounded-[34px] border border-[#f2e0cf] bg-[#fbf1e5] p-5 pb-7 shadow-[0_18px_40px_-24px_rgba(120,80,45,0.35)] dark:border-line dark:bg-surface2 sm:p-8 sm:pb-9 ' +
        className
      }
    >
      <div className="flex items-center justify-center gap-3">
        <span className="h-px w-7 bg-clay/60 sm:w-9" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#9a744f] dark:text-muted">How it works</span>
        <span className="h-px w-7 bg-clay/60 sm:w-9" />
      </div>
      <h2 className="mt-3 text-balance text-center font-serif text-[25px] font-semibold leading-[1.12] tracking-[-0.01em] text-ink sm:text-[32px]">
        One Platform. One Lifecycle.
      </h2>
      <p className="mx-auto mt-2 text-balance max-w-[380px] text-center text-[13.5px] leading-relaxed text-muted sm:text-[15px]">
        From complaint to resolution, in just a few steps.
      </p>

      <div className="relative mx-auto mt-7 max-w-[540px] sm:mt-9">
        <div className="absolute bottom-[30px] left-[29px] top-[30px] w-[2px] rounded-full bg-[#e2d0bd] dark:bg-line sm:left-[33px]" />
        <ol className="relative">
          {STEPS.map((s, i) => {
            const Icon = s.icon
            const last = i === STEPS.length - 1
            if (last) {
              return (
                <li
                  key={s.n}
                  className="relative z-10 -ml-3 mt-4 flex items-center gap-4 rounded-[24px] border border-[#d3e5c2] bg-[#e9f3dd] py-4 pl-3 pr-5 shadow-[0_12px_26px_-16px_rgba(47,109,70,0.45)] dark:border-sage/30 dark:bg-[#223227] sm:mt-5 sm:gap-5 sm:py-5 sm:pl-4 sm:pr-7"
                >
                  <span className={'grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full ' + s.circle}>
                    <Icon className="h-7 w-7" strokeWidth={2.6} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[16.5px] font-bold text-[#1f4a31] dark:text-[#d5ecd9] sm:text-[19px]">{s.label}</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#4f6d59] dark:text-muted sm:text-[14.5px]">{s.d}</p>
                  </div>
                </li>
              )
            }
            return (
              <li key={s.n} className="relative flex items-center gap-4 sm:gap-5 [&:not(:first-child)]:mt-3 sm:[&:not(:first-child)]:mt-4">
                <span className={'relative z-10 grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full ' + s.circle}>
                  <Icon className="h-6 w-6 sm:h-7 sm:w-7" strokeWidth={1.9} />
                </span>
                <div className="min-w-0 flex-1 rounded-[24px] bg-[#fffaf4] px-5 py-4 shadow-[0_10px_24px_-14px_rgba(120,80,45,0.3)] ring-1 ring-[#f1e0cf]/80 dark:bg-surface dark:ring-line">
                  <p className="text-[15.5px] font-bold text-ink sm:text-[18px]">{s.label}</p>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted sm:text-[14.5px]">{s.d}</p>
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

function activitySub(g) {
  if (g.status === 'verified') return 'Verified by Citizen'
  if (g.status === 'resolved') return 'Awaiting Citizen Verification'
  if (g.status === 'in_progress') return g.events?.[g.events.length - 1]?.title === 'Officer Responded' ? 'Officer Responded' : 'Action in progress'
  if (g.status === 'disputed') return 'Closure disputed by Citizen'
  return 'Awaiting department assignment'
}

function ActivityRow({ g, mobile = false }) {
  return (
    <a href={g.href || '#/complaint/' + g.id} className="group flex items-center gap-3 py-3.5 sm:gap-4">
      <div className="h-[46px] w-[64px] shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#d9b18a] to-[#8a5a34] sm:h-[52px] sm:w-[74px]">
        <img src={mobile ? (g.mobileImage || g.image || '/img/m-thumb-road.jpg') : g.image || '/img/thumb-road.jpg'} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition group-hover:scale-105" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold text-ink sm:text-[15px]">{g.title}</p>
        <p className="truncate text-[12px] text-muted sm:text-[13px]">{activitySub(g)}</p>
      </div>
      <div className="hidden shrink-0 sm:block">
        <StatusStamp status={g.status} />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:gap-1.5 sm:text-[13px]">
        <span className="text-[11px] text-muted">{timeAgo(g.lastUpdateAt)}</span>
        <StatusStamp status={g.status} className="px-2 py-0.5 text-[9.5px] tracking-[0.12em] sm:hidden" />
      </div>
    </a>
  )
}

function ActivityList({ items, mobile = false }) {
  return (
    <div className="divide-y divide-line">
      {items.map((g) => (
        <ActivityRow key={g.id} g={g} mobile={mobile} />
      ))}
    </div>
  )
}

function ActivityCard({ signedIn, status, items, mobile = false }) {
  if (items.length > 0) return <ActivityList items={items} mobile={mobile} />
  const text = !signedIn
    ? <><a href="#/profile" className="font-semibold text-clay hover:underline">Sign in</a> to see your recent complaints.</>
    : status === 'loading' ? 'Loading your recent complaints...'
    : status === 'error' ? 'Your recent complaints could not be loaded.'
    : 'No complaints filed yet.'
  return <p className="py-6 text-center text-[13px] leading-relaxed text-muted">{text}</p>
}

export default function Home({ onLogin }) {
  const { state, dispatch, session, apiRequest } = useApp()
  const signedIn = session.user?.role === 'CITIZEN'
  const [recent, setRecent] = useState({ status: 'idle', items: [] })
  const [unread, setUnread] = useState(0)
  const { data: transparency } = usePublicTransparency()
  const stats = useMemo(() => liveStats(transparency), [transparency])
  const dark = state.theme === 'dark'
  const isDesktop = useMediaQuery('(min-width: 768px)')

  useEffect(() => {
    const role = session.user?.role
    if (!role || !['CITIZEN', 'OFFICER', 'ASSIGNER'].includes(role)) {
      setUnread(0)
      return
    }
    let cancelled = false
    apiRequest('/api/notifications?limit=1')
      .then((envelope) => {
        if (!cancelled) setUnread(Number(envelope?.data?.unread) || 0)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [session.user?.id, session.user?.role, apiRequest])

  useEffect(() => {
    if (!signedIn) {
      setRecent({ status: 'idle', items: [] })
      return
    }
    let cancelled = false
    setRecent({ status: 'loading', items: [] })
    apiRequest('/api/grievances/mine?limit=3')
      .then((envelope) => {
        if (cancelled) return
        const items = (envelope?.data?.items || []).map((item) => ({
          id: item.id,
          title: item.title,
          status: UI_STATUS[item.status] || 'filed',
          lastUpdateAt: item.updatedAt || item.createdAt,
          events: [],
          image: CATEGORIES.find((category) => category.id === item.category)?.image || '/img/thumb-road.jpg',
          href: '#/complaint/' + item.id,
        }))
        setRecent({ status: 'ready', items })
      })
      .catch(() => {
        if (!cancelled) setRecent({ status: 'error', items: [] })
      })
    return () => { cancelled = true }
  }, [signedIn, apiRequest])

  // Render only the active layout. This halves the DOM and avoids hidden observers.
  if (!isDesktop) {
    return (
      <div className="relative overflow-hidden pb-6">
        <div className="absolute right-[-30px] top-0 h-[400px] w-[240px] overflow-hidden rounded-bl-[60px] sm:right-0 sm:w-[320px]">
          <img src="/img/hero-building.jpg" alt="" fetchpriority="high" decoding="async" className="h-full w-full object-cover object-[70%_center] [mask-image:linear-gradient(to_left,black_55%,transparent_100%)]" />
        </div>
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-gradient-to-b from-[#f7e7da]/80 via-[#f9ede2]/40 to-bg dark:from-[#1b1411]/95 dark:via-[#1b1411]/55 dark:to-bg" />

        <div className="relative flex items-center justify-between px-5 pt-5">
          <Logo />
          <div className="flex items-center gap-1">
            <button
              onClick={() => dispatch({ type: 'THEME', theme: dark ? 'light' : 'dark' })}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="grid h-10 w-10 place-items-center rounded-full text-ink active:bg-surface2"
            >
              {dark ? <Sun className="h-[21px] w-[21px]" /> : <Moon className="h-[21px] w-[21px]" />}
            </button>
            <a href="#/profile" aria-label="Notifications" className="relative rounded-full p-2 text-ink">
              <Bell className="h-[22px] w-[22px]" />
              {unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-danger" />}
            </a>
          </div>
        </div>

        <div className="relative px-5 pt-8">
          <h1 className="max-w-[290px] font-serif text-[34px] font-semibold leading-[1.08] tracking-tight text-ink">
            A grievance isn’t closed until the <em className="italic text-clay" style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}>citizen</em> says it is.
          </h1>
          <p className="mt-4 max-w-[250px] text-[14px] leading-relaxed text-muted">Track every step. Verify every resolution. Restore public trust.</p>
          <div className="mt-6 flex flex-col items-start gap-3">
            <button onClick={() => navigate('file')} className="inline-flex items-center gap-3 rounded-full bg-brand px-7 py-3.5 text-[15px] font-semibold text-brandink">
              File a Grievance <ArrowRight className="h-4 w-4" />
            </button>
            <button onClick={() => navigate('track')} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-7 py-3.5 text-[15px] font-semibold text-ink">
              Track Complaint
            </button>
          </div>
        </div>

        <div className="relative mx-4 mt-8 grid grid-cols-3 rounded-[26px] border border-line bg-surface/90 px-2 py-5 shadow-card backdrop-blur">
          {stats.slice(0, 3).map((s, i) => {
            const Icon = s.icon
            const iconBg = { sage: 'bg-sagesoft text-sage', amber: 'bg-[var(--amber-soft)] text-amber', blue: 'bg-bluesoft text-blue' }[s.tone]
            return (
              <div key={s.label} className={'flex flex-col items-center px-1 text-center ' + (i < 2 ? 'border-r border-line' : '')}>
                <span className={'mb-2 grid h-8 w-8 place-items-center rounded-full ' + iconBg}>
                  <Icon className="h-4 w-4" strokeWidth={2.4} />
                </span>
                <span className="font-serif text-[22px] font-bold leading-none text-ink">
                  <StatValue stat={s} />
                </span>
                <span className="mt-1.5 text-[11px] leading-tight text-muted">{s.label}</span>
              </div>
            )
          })}
        </div>

        <HowItWorksPanel className="relative mx-4 mt-7" />

        <div className="relative mx-4 mt-7 rounded-[26px] border border-line bg-surface/90 px-4 py-3 shadow-card backdrop-blur">
          <div className="flex items-center justify-between py-2">
            <span className="text-[15px] font-semibold text-ink">Recent Activity</span>
            <a href="#/track" className="inline-flex items-center gap-1 text-[13px] font-medium text-ink">
              View all <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
          <ActivityCard signedIn={signedIn} status={recent.status} items={recent.items} mobile />
        </div>
      </div>
    )
  }

  return (
    <div>
        <section className="relative">
          <div className="relative mx-auto max-w-[1536px] overflow-hidden">
            <div className="absolute inset-y-0 right-0 w-[64%] lg:w-[60%]">
              <img src="/img/hero-building.jpg" alt="Indian government building at sunrise" fetchpriority="high" decoding="async" className="h-full w-full object-cover object-[60%_center]" />
              <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/40 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-bg to-transparent" />
            </div>

            <div className="relative mx-auto max-w-[1280px] px-6 pb-32 pt-10 lg:px-8 lg:pb-36 lg:pt-16">
              <div className="max-w-[980px]">
                <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-4 py-2 text-[13px] font-medium text-ink backdrop-blur">
                  Civic Governance. Reimagined.
                </span>
                <h1 className="mt-6 font-serif text-[44px] font-semibold leading-[1.06] tracking-[-0.02em] text-ink lg:mt-7 lg:text-[62px] xl:text-[66px]">
                  A grievance isn’t closed
                  <br />
                  until the <em className="italic text-clay" style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}>citizen</em> says it is.
                </h1>
                <p className="mt-5 max-w-[440px] text-[17px] leading-relaxed text-muted lg:mt-6 lg:text-[19px]">
                  Track every step. Verify every resolution.
                  <br />
                  Restore public trust.
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3 lg:mt-8 lg:gap-4">
                  <button onClick={() => navigate('file')} className="inline-flex min-h-[50px] items-center gap-3 rounded-full bg-brand px-6 text-[14.5px] font-semibold text-brandink transition hover:opacity-90 lg:px-8 lg:text-[15px]">
                    File a Grievance <ArrowRight className="h-4 w-4" />
                  </button>
                  <button onClick={() => navigate('track')} className="inline-flex min-h-[50px] items-center gap-2.5 rounded-full border border-ink/25 bg-surface/60 px-6 text-[14.5px] font-semibold text-ink backdrop-blur transition hover:bg-surface lg:px-8 lg:text-[15px]">
                    <Search className="h-4 w-4" /> Track Your Complaint
                  </button>
                </div>
              </div>

              <div className="absolute bottom-[92px] right-8 hidden w-[290px] items-center gap-4 rounded-3xl border border-line bg-surface/90 p-5 shadow-soft backdrop-blur-md lg:flex">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sage text-white">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[15px] font-bold text-ink">Resolved ≠ Verified</p>
                  <p className="text-[12.5px] text-muted">Two statuses. One trusted system.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="relative z-10 mx-auto -mt-16 max-w-[1400px] px-6 lg:-mt-20">
          <div className="grid grid-cols-4 rounded-[30px] border border-line bg-surface px-2 py-6 shadow-soft lg:px-4 lg:py-7">
            {stats.map((s, i) => {
              const Icon = s.icon
              const iconBg = { sage: 'bg-sagesoft text-sage', amber: 'bg-[var(--amber-soft)] text-amber', blue: 'bg-bluesoft text-blue', clay: 'bg-[var(--amber-soft)] text-clay' }[s.tone]
              return (
                <div key={s.label} className={'flex min-w-0 flex-col items-center justify-center gap-2 px-2 text-center lg:flex-row lg:gap-4 lg:text-left ' + (i < 3 ? 'border-r border-line' : '')}>
                  <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-full lg:h-11 lg:w-11 ' + iconBg}>
                    <Icon className="h-[18px] w-[18px] lg:h-5 lg:w-5" strokeWidth={2.2} />
                  </span>
                  <div>
                    <p className="font-serif text-[24px] font-bold leading-none text-ink lg:text-[28px]">
                      <StatValue stat={s} />
                    </p>
                    <p className="mt-1.5 text-[12px] leading-tight text-muted lg:text-[13px]">{s.label}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section id="how-it-works" className="mx-auto max-w-[1280px] px-6 pb-16 pt-16 lg:px-8 lg:pt-24">
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[260px_1fr] lg:gap-10">
            <div>
              <SectionLabel>How it works</SectionLabel>
              <h2 className="mt-4 font-serif text-[32px] font-semibold leading-[1.1] text-ink lg:text-[38px]">
                One Platform.
                <br />
                One Lifecycle.
              </h2>
              <p className="mt-3 max-w-[420px] text-[15px] leading-relaxed text-muted lg:max-w-[230px] lg:text-[15px]">A transparent journey, from complaint to verified resolution.</p>
              <button onClick={() => navigate('transparency')} className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 text-[14px] font-semibold text-clay hover:underline lg:mt-4">
                Learn More <ArrowRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:flex lg:items-stretch lg:gap-2">
              {STEPS.map((s, i) => {
                const Icon = s.icon
                return (
                  <div key={s.n} className="flex items-center gap-2 lg:flex-1">
                    <div className="flex min-h-[150px] flex-1 flex-col justify-between rounded-3xl p-5 lg:h-[168px] lg:min-h-0" style={{ background: s.bg }}>
                      <Icon className="h-7 w-7 lg:h-8 lg:w-8" style={{ color: s.fg }} strokeWidth={1.8} />
                      <div>
                        <p className="text-[15px] font-bold" style={{ color: '#2e1b12' }}>{s.n}</p>
                        <p className="mt-1 text-[12.5px] leading-snug text-[#4c3628]">{s.d}</p>
                      </div>
                    </div>
                    {i < STEPS.length - 1 && <ArrowRight className="hidden h-4 w-4 shrink-0 text-muted lg:block" />}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-5 lg:mt-14 lg:grid-cols-[1.15fr_1fr] lg:gap-6">
            <div className="rounded-[28px] border border-line bg-surface p-5 shadow-card lg:p-7">
              <div className="flex items-center justify-between">
                <SectionLabel>Recent Activity</SectionLabel>
                <a href="#/track" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink hover:text-clay">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </div>
              <div className="mt-3">
                <ActivityCard signedIn={signedIn} status={recent.status} items={recent.items} />
              </div>
            </div>

            <a href="#/transparency" className="group relative flex min-h-[250px] flex-col justify-center overflow-hidden rounded-[28px] bg-[#2a1a12] p-7 text-white shadow-soft lg:min-h-0 lg:p-9">
              <img src="/img/india-map.jpg" alt="" loading="lazy" decoding="async" className="absolute inset-y-0 right-0 h-full w-[62%] object-cover opacity-90 transition duration-500 group-hover:scale-[1.03]" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#2a1a12] via-[#2a1a12]/85 to-transparent" />
              <div className="relative max-w-[340px]">
                <h3 className="font-serif text-[28px] font-medium leading-[1.12] text-[#fdf3e7] lg:text-[32px]">
                  A More Transparent
                  <br />&amp; Accountable India
                </h3>
                <p className="mt-3 text-[14px] leading-relaxed text-[#e2cdb9]">Together, let’s build a governance system that works for the people.</p>
                <span className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#f2d2ad] px-6 py-3 text-[14px] font-semibold text-[#3a2114]">
                  Explore Transparency <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </a>
          </div>
        </section>
    </div>
  )
}
