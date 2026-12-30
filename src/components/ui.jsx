import { useEffect, useRef, useState } from 'react'
import { Infinity as LoopMark, X, AlertCircle } from 'lucide-react'
import { STATUS } from '../data.js'

// Tracks a CSS media query without keeping two copies of the page in the DOM.
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false))
  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia(query)
    const onChange = () => setMatches(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return matches
}

const clamp01 = (n) => Math.max(0, Math.min(1, n))
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3)
const prefersReduced = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Returns [ref, progress]. Progress runs linearly from 0 to 1 once the element
// scrolls into view. With reduced motion it starts at 1 (final state).
function useReveal(duration) {
  const ref = useRef(null)
  const [progress, setProgress] = useState(() => (prefersReduced() ? 1 : 0))

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (prefersReduced()) {
      setProgress(1)
      return
    }
    let raf = 0
    let start = 0
    const tick = (now) => {
      if (!start) start = now
      const t = clamp01((now - start) / (duration * 1000))
      setProgress(t)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect()
          raf = requestAnimationFrame(tick)
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -30px 0px' },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [duration])

  return [ref, progress]
}

const toneBg = {
  sage: 'bg-sagesoft text-sage',
  amber: 'bg-ambersoft text-amber',
  blue: 'bg-bluesoft text-blue',
  danger: 'bg-dangersoft text-danger',
  clay: 'bg-[var(--amber-soft)] text-clay',
}

export function Logo({ className = '', compact = false }) {
  return (
    <a href="#/" className={'inline-flex items-center gap-2 ' + className} aria-label="The Loop home">
      <LoopMark className="h-7 w-7 -rotate-6 text-clay" strokeWidth={2.4} />
      {!compact && <span className="font-serif text-[22px] font-bold tracking-tight text-ink">THE LOOP.</span>}
    </a>
  )
}

export function Badge({ tone = 'sage', children, dot = true, className = '' }) {
  return (
    <span className={'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ' + toneBg[tone] + ' ' + className}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

export function StatusBadge({ status, className = '', short = false }) {
  const s = STATUS[status] || STATUS.filed
  return (
    <Badge tone={s.tone} className={className}>
      {short ? s.label : s.home}
    </Badge>
  )
}

// Rubber-stamp look for activity cards: tilted ink frame, slightly worn print.
const STAMP_INK = {
  resolved: { color: 'var(--sage)', tilt: '-5deg' },
  verified: { color: 'var(--sage)', tilt: '-4deg' },
  in_progress: { color: 'var(--amber)', tilt: '2.4deg' },
  disputed: { color: 'var(--danger)', tilt: '-3.5deg' },
  filed: { color: 'var(--muted)', tilt: '2deg' },
  assigned: { color: 'var(--muted)', tilt: '-2deg' },
}

export function CountUp({ value, suffix = '', duration = 1.2, decimals = 0, className = '' }) {
  const [ref, p] = useReveal(duration)
  const shown = value * easeOutCubic(p)
  return (
    <span ref={ref} className={'tabular-nums ' + className}>
      {shown.toFixed(decimals)}
      {suffix}
    </span>
  )
}

// Score bar that fills left to right when it scrolls into view.
export function ScoreBar({ value, max = 100, className = '' }) {
  const [ref, p] = useReveal(1.1)
  const width = Math.max(0, Math.min(100, (value / max) * 100)) * easeInOutCubic(p)
  return (
    <div ref={ref} className={'h-1.5 flex-1 overflow-hidden rounded-full bg-surface2 ' + className}>
      <div className="h-full rounded-full bg-gradient-to-r from-[#e2b486] to-[#b06a2f]" style={{ width: width + '%' }} />
    </div>
  )
}

export function StatusStamp({ status, className = '' }) {
  const s = STATUS[status] || STATUS.filed
  const ink = STAMP_INK[status] || STAMP_INK.filed
  return (
    <span
      className={'stamp inline-flex items-center justify-center rounded-[7px] border-2 px-3 py-1 text-[11px] font-bold uppercase leading-none tracking-[0.16em] whitespace-nowrap ' + className}
      style={{ color: ink.color, borderColor: ink.color, transform: `rotate(${ink.tilt})` }}
    >
      {s.label}
    </span>
  )
}

export function SectionLabel({ children, className = '' }) {
  return (
    <div className={'flex items-center gap-3 ' + className}>
      <span className="h-px w-6 bg-clay" />
      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">{children}</span>
    </div>
  )
}

export function Btn({ variant = 'dark', className = '', as = 'button', children, ...rest }) {
  const styles = {
    dark: 'bg-brand text-brandink hover:opacity-90',
    outline: 'border border-line bg-transparent text-ink hover:bg-surface2',
    light: 'bg-surface text-ink border border-line hover:bg-surface2',
    clay: 'bg-[#f0c79d] text-[#4a2a12] hover:bg-[#eab984]',
    green: 'bg-sage text-white hover:opacity-90',
    red: 'border border-danger/40 bg-dangersoft text-danger hover:bg-danger hover:text-white',
  }[variant]
  const Tag = as
  return (
    <Tag
      className={'inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ' + styles + ' ' + className}
      {...rest}
    >
      {children}
    </Tag>
  )
}

export function Donut({ value, size = 128, stroke = 14, label }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const target = Math.max(0, Math.min(100, value))
  const [ref, p] = useReveal(1.5)
  const shown = target * easeInOutCubic(p)
  const off = c * (1 - shown / 100)
  return (
    <div ref={ref} className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="donutGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e7b47e" />
            <stop offset="55%" stopColor="#c17b3b" />
            <stop offset="100%" stopColor="#7c4a22" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface2)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#donutGrad)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={off}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-serif text-3xl font-bold tabular-nums text-ink">{Math.round(shown)}%</span>
        {label && <span className="text-[11px] text-muted">{label}</span>}
      </div>
    </div>
  )
}

export function TrendChart({ data, height = 150 }) {
  const W = 340
  const H = height
  const padX = 18
  const padTop = 34
  const padBottom = 24
  const vals = data.map((d) => d.v)
  const min = Math.min(...vals) - 4
  const max = Math.max(...vals) + 2
  const x = (i) => padX + (i * (W - padX * 2)) / Math.max(1, data.length - 1)
  const y = (v) => padTop + (1 - (v - min) / (max - min || 1)) * (H - padTop - padBottom)
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.v).toFixed(1)}`).join(' ')
  const area = line + ` L${x(data.length - 1).toFixed(1)},${H - padBottom} L${x(0).toFixed(1)},${H - padBottom} Z`
  const last = data.length - 1
  const lx = x(last)
  const ly = y(data[last].v)
  const bubbleW = 46
  const bubbleX = Math.min(W - bubbleW - 4, Math.max(4, lx - bubbleW / 2))
  const bubbleY = ly - 30
  const [ref, p] = useReveal(2)
  const elapsed = p * 2000
  const lineP = easeInOutCubic(clamp01(elapsed / 1400))
  const fillP = easeOutCubic(clamp01((elapsed - 900) / 500))
  const hiP = easeOutCubic(clamp01((elapsed - 1480) / 500))
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Monthly verified closure trend">
      <defs>
        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c17b3b" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#c17b3b" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2].map((i) => (
        <line key={i} x1={padX} x2={W - padX} y1={padTop + 10 + i * ((H - padTop - padBottom - 10) / 2)} y2={padTop + 10 + i * ((H - padTop - padBottom - 10) / 2)} stroke="var(--line)" strokeDasharray="3 5" strokeWidth="1" />
      ))}
      <path d={area} fill="url(#trendFill)" opacity={fillP} />
      <path
        d={line}
        fill="none"
        stroke="#b06a2f"
        strokeWidth="2.4"
        strokeLinejoin="round"
        strokeLinecap="round"
        pathLength="1"
        strokeDasharray="1"
        strokeDashoffset={1 - lineP}
      />
      {data.map((d, i) => (
        <text key={'label-' + d.m} x={x(i)} y={H - 6} textAnchor="middle" className="fill-[var(--muted)]" fontSize="10.5" fontWeight="500">
          {d.m}
        </text>
      ))}
      {data.map((d, i) => {
        if (i === last) return null
        const f = i / Math.max(1, data.length - 1)
        const local = easeOutCubic(clamp01((lineP - f) / 0.12))
        return (
          <circle
            key={d.m}
            cx={x(i)}
            cy={y(d.v)}
            r={3 * (0.5 + 0.5 * local)}
            fill="var(--bg)"
            stroke="#b06a2f"
            strokeWidth="2"
            opacity={local}
          />
        )
      })}
      <g opacity={hiP}>
        <circle cx={lx} cy={ly} r={4.5 * (0.6 + 0.4 * hiP)} fill="#b06a2f" stroke="#b06a2f" strokeWidth="2" />
        <g transform={`translate(${bubbleX}, ${bubbleY + (1 - hiP) * 5})`}>
          <rect width={bubbleW} height="22" rx="6" fill="#3a2114" />
          <text x={bubbleW / 2} y="15" textAnchor="middle" fill="#fff" fontSize="11.5" fontWeight="700">
            {data[last].v}%
          </text>
        </g>
      </g>
    </svg>
  )
}

// Short, friendly inline hint shown under a field.
export function FieldError({ children, className = '' }) {
  if (!children) return null
  return (
    <p role="alert" className={'mt-1.5 flex items-start gap-1.5 text-xs leading-snug text-danger ' + className}>
      <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

export function Sheet({ open, onClose, title, children, wide = false }) {
  // Keep the latest close handler without restarting the key and scroll effects.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const panelRef = useRef(null)
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement
    const onKey = (e) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      if (previous instanceof HTMLElement) previous.focus?.()
    }
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={'relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-surface p-6 shadow-soft outline-none animate-rise sm:rounded-3xl ' + (wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h3 className="font-serif text-2xl font-semibold text-ink">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-2 text-muted hover:bg-surface2 hover:text-ink">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

