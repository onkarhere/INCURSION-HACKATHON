import { Component, lazy, Suspense, useState } from 'react'
import { Sun, Moon, Home as HomeIcon, Search, BarChart3, User, LogOut } from 'lucide-react'
import { useApp } from './store.jsx'
import { Logo, Sheet, Btn, FieldError } from './components/ui.jsx'
import { cleanInput, cleanLine, validateName, validatePhone, useActionGuard } from './security.js'
import { navigate, safeDecode, useRoute } from './router.js'
import Home from './pages/Home.jsx'

// Secondary pages load on demand, so the first screen ships less code.
const FileGrievance = lazy(() => import('./pages/FileGrievance.jsx'))
const Track = lazy(() => import('./pages/Track.jsx'))
const ComplaintDetails = lazy(() => import('./pages/ComplaintDetails.jsx'))
const Transparency = lazy(() => import('./pages/Transparency.jsx'))
const Profile = lazy(() => import('./pages/Profile.jsx'))
const Officer = lazy(() => import('./pages/Officer.jsx'))

function PageFallback() {
  return (
    <div className="grid min-h-[60vh] place-items-center text-sm text-muted" role="status" aria-live="polite">
      Loading...
    </div>
  )
}

// Catches render errors so one broken view does not blank the whole app.
class ErrorBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <p className="font-serif text-2xl font-semibold text-ink">Something went off track</p>
        <p className="mt-2 text-sm text-muted">Reload the page to return to The Loop.</p>
        <button onClick={() => location.reload()} className="mt-5 min-h-[48px] rounded-full bg-brand px-6 text-sm font-semibold text-brandink">
          Reload
        </button>
      </div>
    )
  }
}

const NAV = [
  { label: 'Home', to: '' },
  { label: 'File Grievance', to: 'file' },
  { label: 'Track', to: 'track' },
  { label: 'Transparency', to: 'transparency' },
  { label: 'Officer', to: 'officer' },
  { label: 'About', to: 'about' },
]

function Header({ route, onLogin, onAbout }) {
  const { state, dispatch } = useApp()
  const dark = state.theme === 'dark'
  return (
    <header className="sticky top-0 z-40 hidden border-b border-line/70 bg-bg/85 backdrop-blur-md md:block">
      <div className="mx-auto flex h-[66px] max-w-[1280px] items-center justify-between px-6 lg:h-[76px] lg:px-8">
        <Logo />
        <nav className="flex items-center gap-4 lg:gap-8" aria-label="Main">
          {NAV.map((n) => {
            const active = n.to === 'about' ? false : n.to === '' ? route === '' || route.startsWith('complaint') : route === n.to || (n.to === 'track' && route.startsWith('track')) || (n.to === 'officer' && route.startsWith('officer'))
            return (
              <a
                key={n.label}
                href={'#/' + n.to}
                onClick={(e) => {
                  if (n.to === 'about') {
                    e.preventDefault()
                    onAbout()
                  }
                }}
                className={'relative whitespace-nowrap py-2 text-[13.5px] font-medium transition lg:text-[15px] ' + (active ? 'text-ink' : 'text-muted hover:text-ink')}
              >
                {n.label}
                {active && <span className="absolute -bottom-0.5 left-1/2 h-[3px] w-7 -translate-x-1/2 rounded-full bg-clay lg:w-9" />}
              </a>
            )
          })}
        </nav>
        <div className="flex items-center gap-2 lg:gap-4">
          <button
            onClick={() => dispatch({ type: 'THEME', theme: dark ? 'light' : 'dark' })}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title="Toggle theme"
            className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2"
          >
            {dark ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
          </button>
          {state.user.signedIn ? (
            <a href="#/profile" aria-label="Open profile" className="flex items-center gap-2 rounded-full bg-brand py-1.5 pl-1.5 pr-1.5 text-sm font-semibold text-brandink hover:opacity-90 lg:pr-4">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-clay text-xs font-bold text-white">{state.user.name[0]}</span>
              <span className="hidden lg:inline">{state.user.name.split(' ')[0]}</span>
            </a>
          ) : (
            <button onClick={onLogin} className="h-10 rounded-full bg-brand px-5 text-sm font-semibold text-brandink transition hover:opacity-90 lg:px-7">
              Login
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

function MobileNav({ route }) {
  const tabs = [
    { label: 'Home', to: '', icon: HomeIcon, match: (r) => r === '' || r.startsWith('complaint') || r === 'file' },
    { label: 'Track', to: 'track', icon: Search, match: (r) => r.startsWith('track') || r.startsWith('officer') },
    { label: 'Transparency', to: 'transparency', icon: BarChart3, match: (r) => r.startsWith('transparency') },
    { label: 'Profile', to: 'profile', icon: User, match: (r) => r.startsWith('profile') },
  ]
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md md:hidden" aria-label="Main navigation">
      <div className="mx-auto grid max-w-md grid-cols-4 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2">
        {tabs.map((t) => {
          const active = t.match(route)
          const Icon = t.icon
          return (
            <a key={t.label} href={'#/' + t.to} className={'flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[11px] font-medium ' + (active ? 'text-clay' : 'text-muted')}>
              <span className={'grid h-8 w-12 place-items-center rounded-full ' + (active ? 'bg-[var(--amber-soft)]' : '')}>
                <Icon className="h-[21px] w-[21px]" strokeWidth={active ? 2.4 : 1.9} />
              </span>
              {t.label}
            </a>
          )
        })}
      </div>
    </nav>
  )
}

function LoginSheet({ open, onClose }) {
  const { dispatch } = useApp()
  const [name, setName] = useState('Onkar Mukewar')
  const [phone, setPhone] = useState('9876543210')
  const [role, setRole] = useState('citizen')
  const [touched, setTouched] = useState({})
  const [tried, setTried] = useState(false)
  const [busy, run] = useActionGuard()
  const nameErr = tried || touched.name ? validateName(name) : ''
  const phoneErr = tried || touched.phone ? validatePhone(phone) : ''

  const submit = () =>
    run(() => {
      if (validateName(name) || validatePhone(phone)) {
        setTried(true)
        return false
      }
      dispatch({ type: 'SIGN_IN', payload: { name: cleanLine(name), phone, role } })
      setTouched({})
      setTried(false)
      onClose()
      navigate(role === 'officer' ? 'officer' : 'profile')
      return true
    })

  return (
    <Sheet open={open} onClose={onClose} title="Welcome to The Loop">
      <p className="mb-5 text-sm text-muted">
        This is a prototype. Sign in with the demo account to file, track and verify grievances. Your number is shown masked.
      </p>
      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Full name</label>
      <input
        value={name}
        onChange={(e) => setName(cleanInput(e.target.value).slice(0, 60))}
        onBlur={() => setTouched((t) => ({ ...t, name: true }))}
        maxLength={60}
        autoComplete="name"
        aria-invalid={!!nameErr}
        className="w-full rounded-2xl border border-line bg-bg px-4 py-3 text-base text-ink outline-none focus:border-clay sm:text-sm"
      />
      <FieldError>{nameErr}</FieldError>
      <label className="mb-1 mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">Mobile number</label>
      <input
        value={phone}
        onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
        onBlur={() => setTouched((t) => ({ ...t, phone: true }))}
        inputMode="numeric"
        autoComplete="tel"
        aria-invalid={!!phoneErr}
        className="w-full rounded-2xl border border-line bg-bg px-4 py-3 text-base text-ink outline-none focus:border-clay sm:text-sm"
      />
      <FieldError>{phoneErr}</FieldError>
      <p className="mb-1 mt-5 block text-xs font-semibold uppercase tracking-wide text-muted">Sign in as</p>
      <div className="mb-6 inline-flex w-full rounded-full border border-line bg-bg p-1" role="radiogroup" aria-label="Account type">
        {[
          { id: 'citizen', label: 'Citizen' },
          { id: 'officer', label: 'Officer (demo)' },
        ].map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={role === r.id}
            onClick={() => setRole(r.id)}
            className={'flex-1 rounded-full px-4 py-2 text-[13px] font-semibold transition ' + (role === r.id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}
          >
            {r.label}
          </button>
        ))}
      </div>
      <Btn variant="dark" className="w-full" disabled={busy} onClick={submit}>
        {busy ? 'Signing in...' : role === 'officer' ? 'Continue as Officer' : 'Continue as Citizen'}
      </Btn>
      <p className="mt-3 text-center text-xs text-muted">Demo mode · no OTP · no real data is stored</p>
    </Sheet>
  )
}

export default function App() {
  const route = useRoute()
  const { state, dispatch } = useApp()
  const [loginOpen, setLoginOpen] = useState(false)

  const seg = route.split('/')
  const openLogin = () => setLoginOpen(true)
  let page
  if (route === '') page = <Home onLogin={openLogin} />
  else if (route === 'file') page = <FileGrievance />
  else if (seg[0] === 'track') page = <Track id={safeDecode(seg[1])} />
  else if (seg[0] === 'complaint') page = <ComplaintDetails id={safeDecode(seg[1])} />
  else if (route === 'transparency') page = <Transparency />
  else if (route === 'profile') page = <Profile onLogin={openLogin} />
  else if (seg[0] === 'officer') page = <Officer id={safeDecode(seg[1])} />
  else page = <Home onLogin={openLogin} />

  const onAbout = () => {
    if (route !== '') {
      navigate('')
      setTimeout(() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' }), 120)
    } else {
      document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })
    }
  }

  return (
    <div className="min-h-screen bg-bg text-ink">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-brand focus:px-5 focus:py-3 focus:text-sm focus:font-semibold focus:text-brandink"
      >
        Skip to content
      </a>
      <Header route={route} onLogin={openLogin} onAbout={onAbout} />
      <main id="main" tabIndex={-1} className="pb-28 outline-none md:pb-0">
        <ErrorBoundary key={route}>
          <Suspense fallback={<PageFallback />}>{page}</Suspense>
        </ErrorBoundary>
      </main>

      <footer className="hidden border-t border-line bg-bg2/60 md:block">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-7 text-[13px] text-muted lg:px-8 lg:text-sm">
          <div className="flex items-center gap-3">
            <Logo compact />
            <span>The Loop · Team Paradox · Incursion 2027 · Glass Wall GW-3</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#/transparency" className="hover:text-ink">Transparency</a>
            <a href="#/officer" className="hover:text-ink">Officer Workspace</a>
            <button onClick={() => dispatch({ type: 'SIGN_OUT' })} className="inline-flex items-center gap-1.5 hover:text-ink">
              <LogOut className="h-4 w-4" /> Reset session
            </button>
          </div>
        </div>
      </footer>

      <MobileNav route={route} />
      <LoginSheet open={loginOpen} onClose={() => setLoginOpen(false)} />
    </div>
  )
}
