import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, Droplets, Zap, Trash2, Car, MoreHorizontal, CloudUpload, Camera, Check, X, FileText,
  ShieldCheck, Copy, CalendarClock, Building2, MapPin, LocateFixed, Loader2, RotateCcw,
} from 'lucide-react'
import { CATEGORIES, OFFICERS } from '../data.js'
import { useApp, fmtDate } from '../store.jsx'
import { navigate } from '../router.js'
import { Btn, FieldError } from '../components/ui.jsx'
import {
  ACCEPT_ATTR, FILE_HINT, LIMITS, useActionGuard, checkFiles, cleanInput, cleanLine,
  validateDescription, validateTitle, validateAddress,
} from '../security.js'

const STEP_LABELS = ['Details', 'Location', 'Evidence', 'Review', 'Submit']
const ICONS = { water: Droplets, electricity: Zap, garbage: Trash2, traffic: Car, other: MoreHorizontal }

const fileMeta = (f) => ({
  size: f.size > 1024 * 1024 ? (f.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1024)) + ' KB',
})

/* Live camera capture for phone and tablet. Uses the rear camera when present. */
function CameraSheet({ open, onClose, onCapture, onFallbackFiles }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const fallbackRef = useRef(null)
  const [err, setErr] = useState('')
  const [ready, setReady] = useState(false)

  // Keep onClose fresh without restarting the camera when the parent renders.
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let timedOut = false
    setErr('')
    setReady(false)
    const timer = setTimeout(() => {
      if (streamRef.current || cancelled) return
      timedOut = true
      setErr('The camera did not start. Check the camera permission for this site, or use the camera app button below.')
    }, 7000)

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErr('This browser cannot open the camera directly. Use the camera app button below.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        })
        if (cancelled || timedOut) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        clearTimeout(timer)
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
        setReady(true)
      } catch (e) {
        clearTimeout(timer)
        if (timedOut) return
        setErr(
          e?.name === 'NotAllowedError'
            ? 'Camera permission is blocked. Allow camera access for this site, or use the camera app button below.'
            : e?.name === 'NotFoundError'
              ? 'No camera was found on this device. Use the camera app button below.'
              : 'The camera could not start on this device. Use the camera app button below.'
        )
      }
    }
    start()

    const onKey = (e) => e.key === 'Escape' && closeRef.current()
    window.addEventListener('keydown', onKey)
    return () => {
      cancelled = true
      clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [open])

  if (!open) return null

  const snap = () => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(v.videoWidth * scale)
    canvas.height = Math.round(v.videoHeight * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
    onCapture(canvas.toDataURL('image/jpeg', 0.72), { w: canvas.width, h: canvas.height })
  }

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-[#0f0c0a] text-white" role="dialog" aria-modal="true" aria-label="Take a photo">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <p className="font-serif text-xl font-semibold">Take a photo</p>
        <button onClick={onClose} aria-label="Close camera" className="grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative mx-auto flex w-full max-w-[720px] flex-1 flex-col px-5">
        <div className="relative flex-1 overflow-hidden rounded-[26px] border border-white/10 bg-black">
          <video ref={videoRef} playsInline muted autoPlay className={'h-full w-full object-cover ' + (ready ? '' : 'opacity-0')} />
          {!ready && !err && (
            <div className="absolute inset-0 grid place-items-center text-center text-white/70">
              <div>
                <Loader2 className="mx-auto h-8 w-8 animate-spin" />
                <p className="mt-3 text-sm">Starting camera...</p>
              </div>
            </div>
          )}
          {err && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
              <Camera className="h-9 w-9 text-[#e8a552]" />
              <p className="text-sm leading-relaxed text-white/80">{err}</p>
              <button
                onClick={() => fallbackRef.current?.click()}
                className="mt-1 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#e8a552] px-6 text-sm font-bold text-[#1c120a]"
              >
                <Camera className="h-4 w-4" /> Open device camera
              </button>
            </div>
          )}
          <input
            ref={fallbackRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label="Open device camera"
            className="hidden"
            onChange={(e) => {
              onFallbackFiles(e.target.files)
              e.target.value = ''
              onClose()
            }}
          />
        </div>
        <p className="py-3 text-center text-xs text-white/60">Frame the problem clearly. The photo is attached to your grievance.</p>
      </div>

      <div className="flex items-center justify-center gap-8 px-5 pb-8 pt-2">
        <button onClick={onClose} aria-label="Cancel" className="grid h-12 w-12 place-items-center rounded-full bg-white/10 hover:bg-white/20">
          <X className="h-5 w-5" />
        </button>
        <button
          onClick={snap}
          disabled={!ready}
          aria-label="Capture photo"
          className="grid h-[76px] w-[76px] place-items-center rounded-full border-4 border-white/80 bg-white/15 transition active:scale-95 disabled:opacity-35"
        >
          <span className="h-[56px] w-[56px] rounded-full bg-white" />
        </button>
        <span className="h-12 w-12" aria-hidden="true" />
      </div>
    </div>
  )
}

async function evidenceFile(entry) {
  if (entry.raw) return entry.raw
  if (typeof entry.preview === 'string' && entry.preview.startsWith('data:image/')) {
    const blob = await (await fetch(entry.preview)).blob()
    return new File([blob], entry.name || 'camera.jpg', { type: 'image/jpeg' })
  }
  return null
}

export default function FileGrievance({ onLogin }) {
  const { state, apiRequest } = useApp()
  const [step, setStep] = useState(0)
  const [categoryId, setCategoryId] = useState('')
  const [description, setDescription] = useState('')
  const [title, setTitle] = useState('')
  const [address, setAddress] = useState('')
  const [landmark, setLandmark] = useState('')
  const [city, setCity] = useState('Pune')
  const [coords, setCoords] = useState(null)
  const [geo, setGeo] = useState({ status: 'idle', message: '' })
  const [evidence, setEvidence] = useState([])
  const [cameraOpen, setCameraOpen] = useState(false)
  const [submitted, setSubmitted] = useState(null)
  const [uploadWarning, setUploadWarning] = useState('')
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef(null)
  const [pending, run] = useActionGuard()
  const [error, setError] = useState('')
  const [fileError, setFileError] = useState('')
  const fileRef = useRef(null)
  const idRef = useRef(0)
  const formRef = useRef(null)
  const [kbInset, setKbInset] = useState(0)

  useEffect(() => () => clearTimeout(copyTimer.current), [])

  // Keep the focused field above the on-screen keyboard on phones and tablets.
  // iOS shrinks only the visual viewport, so we scroll the page ourselves.
  useEffect(() => {
    const form = formRef.current
    const vv = window.visualViewport
    if (!form) return
    const compact = window.matchMedia('(max-width: 767px)')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const timers = new Set()
    let active = null
    let raf = 0

    const keyboardInset = () => {
      if (!vv) return 0
      return Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
    }

    const reveal = (smooth = true) => {
      if (!active || !active.isConnected || !compact.matches) return
      const r = active.getBoundingClientRect()
      const bandTop = vv ? vv.offsetTop : 0
      const bandBottom = vv ? vv.offsetTop + vv.height : window.innerHeight
      // Leave room for the sticky action bar while the keyboard is closed.
      const clearance = keyboardInset() > 120 ? 16 : 96
      const pad = 16
      if (r.top >= bandTop + pad && r.bottom <= bandBottom - clearance) return
      const target = bandTop + (bandBottom - bandTop - clearance) / 2
      const delta = r.top + r.height / 2 - target
      window.scrollBy({ top: delta, behavior: smooth && !reduce.matches ? 'smooth' : 'instant' })
    }

    const sync = () => {
      const inset = compact.matches ? keyboardInset() : 0
      setKbInset((prev) => (Math.abs(prev - inset) > 1 ? inset : prev))
    }

    const clearTimers = () => {
      timers.forEach(clearTimeout)
      timers.clear()
    }

    const isTextField = (el) =>
      !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['file', 'checkbox', 'radio', 'button', 'submit'].includes(el.type)))

    const onFocusIn = (e) => {
      if (!isTextField(e.target)) return
      active = e.target
      clearTimers()
      // The keyboard animates in, so check again as it opens.
      ;[50, 250, 450, 650].forEach((ms) => {
        const id = setTimeout(() => {
          timers.delete(id)
          reveal()
        }, ms)
        timers.add(id)
      })
    }

    const onFocusOut = () => {
      active = null
      clearTimers()
    }

    const onViewport = () => {
      sync()
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => reveal(false))
    }

    form.addEventListener('focusin', onFocusIn)
    form.addEventListener('focusout', onFocusOut)
    vv?.addEventListener('resize', onViewport)
    vv?.addEventListener('scroll', onViewport)
    compact.addEventListener('change', sync)
    window.addEventListener('orientationchange', onViewport)
    return () => {
      clearTimers()
      cancelAnimationFrame(raf)
      form.removeEventListener('focusin', onFocusIn)
      form.removeEventListener('focusout', onFocusOut)
      vv?.removeEventListener('resize', onViewport)
      vv?.removeEventListener('scroll', onViewport)
      compact.removeEventListener('change', sync)
      window.removeEventListener('orientationchange', onViewport)
    }
  }, [])

  const cat = CATEGORIES.find((c) => c.id === categoryId)
  const isCitizen = state.user.signedIn && state.user.role === 'citizen'
  const hasPlace = address.trim().length >= 5 || !!coords
  const canNext =
    step === 0 ? !!categoryId && description.trim().length >= 10 : step === 1 ? hasPlace : true

  // Check type, size and count before files are added to the list.
  const onFiles = (fileList, source = 'upload') => {
    const list = Array.from(fileList || [])
    if (!list.length) return
    const slots = Math.max(0, LIMITS.files - evidence.length)
    if (slots === 0) {
      setFileError('You can attach up to 4 files.')
      return
    }
    const { accepted, errors } = checkFiles(list, slots)
    setFileError(errors.slice(0, 2).join(' '))
    const added = accepted.map((f) => ({
      id: 'ev-' + Date.now() + '-' + ++idRef.current,
      name: cleanLine(f.name).slice(0, 80) || 'file',
      size: fileMeta(f).size,
      source,
      preview: null,
      raw: f,
    }))
    setEvidence((prev) => [...prev, ...added].slice(0, LIMITS.files))
    added.forEach(({ id, raw }) => {
      if (!raw.type.startsWith('image/') || raw.size >= 2500000) return
      const reader = new FileReader()
      reader.onload = () => {
        if (typeof reader.result !== 'string' || !reader.result.startsWith('data:image/')) return
        setEvidence((prev) => prev.map((e) => (e.id === id ? { ...e, preview: reader.result } : e)))
      }
      reader.readAsDataURL(raw)
    })
  }

  const onCapture = (dataUrl) => {
    const stamp = new Date()
    const name = 'camera-' + String(stamp.getHours()).padStart(2, '0') + String(stamp.getMinutes()).padStart(2, '0') + String(stamp.getSeconds()).padStart(2, '0') + '.jpg'
    const approx = Math.max(120, Math.round(dataUrl.length * 0.75 / 1024))
    setEvidence((prev) => [
      ...prev.slice(0, 3),
      { id: 'ev-' + Date.now(), name, size: approx >= 1024 ? (approx / 1024).toFixed(1) + ' MB' : approx + ' KB', source: 'camera', preview: dataUrl },
    ])
    setCameraOpen(false)
  }

  const shareLocation = () => {
    if (!navigator.geolocation) {
      setGeo({ status: 'error', message: 'Location is not supported in this browser. Type the address instead.' })
      return
    }
    setGeo({ status: 'loading', message: '' })
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords
        setCoords({ lat: +latitude.toFixed(6), lng: +longitude.toFixed(6), accuracy: Math.round(accuracy) })
        setGeo({ status: 'done', message: '' })
      },
      (e) => {
        const message =
          e.code === 1
            ? 'Location permission is blocked. Allow location access for this site, or type the address.'
            : e.code === 3
              ? 'Getting the location took too long. Try again, or type the address.'
              : 'Your location is not available right now. Try again, or type the address.'
        setGeo({ status: 'error', message })
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    )
  }

  const locationPayload = () => ({
    address: cleanLine(address),
    landmark: cleanLine(landmark),
    city: cleanLine(city) || 'Pune',
    coords: coords ? { lat: coords.lat, lng: coords.lng } : null,
  })

  // Validate once more before saving. One tap only: the guard ignores repeat clicks.
  const handleSubmit = () =>
    run(async () => {
      setError('')
      setUploadWarning('')
      if (!isCitizen) {
        setError('Sign in with a demo citizen account to file a grievance.')
        return false
      }
      if (!categoryId) {
        setError('Pick a category before you submit.')
        setStep(0)
        return false
      }
      const descErr = validateDescription(description)
      if (descErr) {
        setError(descErr)
        setStep(0)
        return false
      }
      const titleErr = validateTitle(title)
      if (titleErr) {
        setError(titleErr)
        setStep(3)
        return false
      }
      if (address.trim() && validateAddress(address)) {
        setError(validateAddress(address))
        setStep(1)
        return false
      }
      if (!hasPlace) {
        setError('Add an address or share your location to continue.')
        setStep(1)
        return false
      }
      const unsupported = evidence.find((e) => !/\.(jpe?g|png|pdf)$/i.test(e.name || ''))
      if (unsupported) {
        setError('Live evidence accepts JPG, PNG or PDF only. Remove "' + unsupported.name + '" and try again.')
        setStep(2)
        return false
      }
      const loc = locationPayload()
      const location = {
        ...(loc.address ? { address: loc.address } : {}),
        ...(loc.landmark ? { landmark: loc.landmark } : {}),
        ...(loc.city ? { city: loc.city } : {}),
        ...(coords ? { latitude: coords.lat, longitude: coords.lng } : {}),
      }
      try {
        const envelope = await apiRequest('/api/grievances', {
          method: 'POST',
          body: {
            category: categoryId,
            title: cleanLine(title) || (cat.label + ' Issue'),
            description: cleanInput(description).trim(),
            location,
            autoAssign: true,
          },
        })
        const data = envelope?.data
        if (!data?.trackingId) throw new Error('The server returned an incomplete response.')
        if (evidence.length) {
          const form = new FormData()
          for (const entry of evidence) {
            const file = await evidenceFile(entry)
            if (file) form.append('files', file)
          }
          if (form.has('files')) {
            try {
              await apiRequest('/api/grievances/' + encodeURIComponent(data.id) + '/evidence', { method: 'POST', body: form })
            } catch (uploadErr) {
              setUploadWarning('The grievance is filed, but evidence upload failed: ' + (uploadErr?.message || 'try again later.'))
            }
          }
        }
        setSubmitted(data.trackingId)
        setStep(4)
        return true
      } catch (err) {
        setError(err?.message || 'The grievance could not be submitted. Check the server and try again.')
        return false
      }
    })

  const back = () => {
    if (step === 0) {
      if (history.length > 1) history.back()
      else navigate('')
    } else setStep(step - 1)
  }

  const next = () => {
    if (!canNext) return
    setStep((s) => s + 1)
  }

  if (submitted) {
    const due = fmtDate(new Date(Date.now() + (cat?.slaDays || 7) * 86400000).toISOString())
    return (
      <div className="mx-auto mt-0 w-full max-w-[600px] px-5 pb-10 pt-10 md:mt-8 md:max-w-[720px] md:rounded-[32px] md:border md:border-line md:bg-surface md:p-8 md:shadow-card lg:mt-10 lg:p-10">
        <div className="animate-pop flex flex-col items-center text-center">
          <span className="grid h-20 w-20 place-items-center rounded-full bg-sagesoft text-sage">
            <Check className="h-10 w-10" strokeWidth={2.6} />
          </span>
          <h1 className="mt-5 font-serif text-3xl font-semibold text-ink">Grievance Submitted</h1>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">Your complaint is recorded. Keep this tracking ID to follow every step until you verify the resolution.</p>
          {uploadWarning && <p className="mt-3 max-w-sm text-xs leading-relaxed text-danger">{uploadWarning}</p>}

          <div className="mt-6 w-full rounded-3xl border border-dashed border-clay/50 bg-bg p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Tracking ID</p>
            <div className="mt-1 flex items-center justify-center gap-3">
              <span className="font-serif text-[28px] font-bold tracking-wide text-ink">{submitted}</span>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(submitted).catch(() => {})
                  setCopied(true)
                  clearTimeout(copyTimer.current)
                  copyTimer.current = setTimeout(() => setCopied(false), 1600)
                }}
                aria-label="Copy tracking ID"
                className="rounded-full p-2 text-muted hover:bg-surface2 hover:text-ink"
              >
                {copied ? <Check className="h-4 w-4 text-sage" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
            {copied && <p className="text-xs text-sage">Copied</p>}
          </div>

          <div className="mt-5 w-full space-y-3 rounded-3xl border border-line bg-bg p-5 text-left text-sm">
            <div className="flex items-start gap-3">
              <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
              <div>
                <p className="font-semibold text-ink">{cat.label} · {cat.dept}</p>
                <p className="text-xs text-muted">Officer {OFFICERS[cat.dept]} will be assigned next. The SLA clock starts on assignment.</p>
              </div>
            </div>
            {hasPlace && (
              <div className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
                <div>
                  <p className="font-semibold text-ink">{address.trim() || city.trim() || 'Shared location'}</p>
                  <p className="text-xs text-muted">
                    {[landmark.trim(), city.trim()].filter(Boolean).join(', ') || (coords ? `GPS ${coords.lat}, ${coords.lng}` : '')}
                  </p>
                </div>
              </div>
            )}
            <div className="flex items-start gap-3">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
              <div>
                <p className="font-semibold text-ink">Target deadline: {due}</p>
                <p className="text-xs text-muted">{cat.slaDays}-day SLA for {cat.label.toLowerCase()} complaints.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
              <div>
                <p className="font-semibold text-ink">Closure needs your confirmation</p>
                <p className="text-xs text-muted">The case closes as Verified Resolved only when you accept the resolution.</p>
              </div>
            </div>
          </div>

          <div className="mt-6 flex w-full flex-col gap-3 sm:flex-row">
            <Btn variant="dark" className="flex-1" onClick={() => navigate('track/' + submitted)}>
              Track Complaint <ArrowRight className="h-4 w-4" />
            </Btn>
            <Btn variant="outline" className="flex-1" onClick={() => navigate('')}>
              Back to Home
            </Btn>
          </div>
        </div>
      </div>
    )
  }

  const loc = locationPayload()
  const placeLine = [loc.address, loc.landmark, loc.city].filter(Boolean).join(', ')

  return (
    <div
      ref={formRef}
      style={kbInset > 120 ? { paddingBottom: kbInset + 32 } : undefined}
      className="mx-auto w-full max-w-[600px] px-5 pb-10 pt-5 md:mt-8 md:max-w-[720px] md:rounded-[32px] md:border md:border-line md:bg-surface md:p-8 md:shadow-card lg:mt-10 lg:p-10"
    >
      <div className="flex items-center gap-4">
        <button onClick={back} aria-label="Go back" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-[19px] font-semibold text-ink md:font-serif md:text-2xl md:font-semibold">File a Grievance</h1>
      </div>

      {!isCitizen && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-clay/40 bg-[var(--amber-soft)] px-4 py-3">
          <p className="text-[13px] leading-relaxed text-ink">Sign in with a demo citizen account to file a live grievance.</p>
          <button
            type="button"
            onClick={onLogin}
            className="min-h-[40px] rounded-full bg-brand px-4 text-[13px] font-semibold text-brandink hover:opacity-90"
          >
            Choose demo account
          </button>
        </div>
      )}

      {/* Stepper */}
      <ol className="mt-7 flex items-start justify-between px-0.5">
        {STEP_LABELS.map((label, i) => {
          const done = i < step
          const active = i === step
          return (
            <li key={label} className="relative flex flex-1 flex-col items-center">
              {i > 0 && <span className={'absolute right-1/2 top-[13px] h-[2px] w-full ' + (i <= step ? 'bg-clay' : 'bg-line')} style={{ zIndex: 0 }} />}
              <span
                className={
                  'relative z-10 grid h-7 w-7 place-items-center rounded-full text-[12px] font-bold transition ' +
                  (active ? 'bg-clay text-white shadow-[0_0_0_4px_var(--bg)]' : done ? 'bg-clay/20 text-clay' : 'border border-line bg-surface2 text-muted')
                }
              >
                {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className={'mt-2 text-[11.5px] font-medium md:text-[12.5px] ' + (active ? 'text-ink' : 'text-muted')}>{label}</span>
            </li>
          )
        })}
      </ol>

      {step === 0 && (
        <div className="animate-rise mt-8">
          <h2 className="font-serif text-[30px] font-semibold leading-tight text-ink">Tell us about the issue</h2>
          <p className="mt-1.5 text-[14px] text-muted">A short description helps us act faster.</p>

          <div className="mt-6 grid grid-cols-3 gap-3">
            {CATEGORIES.map((c) => {
              const selected = c.id === categoryId
              const Icon = ICONS[c.id]
              return (
                <button
                  key={c.id}
                  onClick={() => setCategoryId(c.id)}
                  aria-pressed={selected}
                  className={
                    'relative flex h-[116px] flex-col items-center justify-center gap-2 overflow-hidden rounded-[22px] border bg-surface text-[13.5px] font-semibold transition ' +
                    (selected ? 'border-clay ring-2 ring-clay/60' : 'border-line hover:border-clay/50 hover:bg-bg')
                  }
                >
                  {c.image ? (
                    <>
                      <img src={c.image} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                      <span className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                      <span className="relative mt-auto pb-2 text-[13px] text-white drop-shadow">{c.label}</span>
                    </>
                  ) : (
                    <>
                      <Icon className="h-7 w-7 text-ink" strokeWidth={1.9} />
                      <span className="px-2 text-center leading-tight text-ink">{c.label}</span>
                    </>
                  )}
                  {selected && (
                    <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-clay text-white shadow">
                      <Check className="h-3 w-3" strokeWidth={3.2} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="relative mt-5 rounded-[22px] border border-line bg-bg focus-within:border-clay">
            <textarea
              value={description}
              onChange={(e) => setDescription(cleanInput(e.target.value).slice(0, LIMITS.descriptionMax))}
              maxLength={LIMITS.descriptionMax}
              rows={4}
              placeholder="Describe your issue..."
              aria-label="Describe your issue"
              className="w-full resize-none rounded-[22px] bg-transparent px-4 pb-8 pt-4 text-base leading-relaxed text-ink outline-none placeholder:text-muted/70 md:text-[15px]"
            />
            <span className="pointer-events-none absolute bottom-3 right-4 text-[12px] text-muted">{description.length}/500</span>
          </div>
          {description.length > 0 && <FieldError>{validateDescription(description)}</FieldError>}
          {categoryId && (
            <p className="mt-3 flex items-center gap-2 text-xs text-muted">
              <Building2 className="h-3.5 w-3.5" /> Goes to {cat.dept} · {cat.slaDays}-day SLA
            </p>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="animate-rise mt-8">
          <h2 className="font-serif text-[30px] font-semibold leading-tight text-ink">Where is the problem?</h2>
          <p className="mt-1.5 text-[14px] text-muted">A photo alone cannot fix the place. Tell the officer where to go, or share your current location.</p>

          <button
            type="button"
            onClick={shareLocation}
            disabled={geo.status === 'loading'}
            className={
              'mt-6 flex w-full items-center gap-4 rounded-[22px] border p-4 text-left transition ' +
              (coords ? 'border-sage/50 bg-sagesoft' : 'border-clay/50 bg-[var(--amber-soft)] hover:border-clay')
            }
          >
            <span className={'grid h-12 w-12 shrink-0 place-items-center rounded-full ' + (coords ? 'bg-sage text-white' : 'bg-clay text-white')}>
              {geo.status === 'loading' ? <Loader2 className="h-5 w-5 animate-spin" /> : coords ? <Check className="h-5 w-5" strokeWidth={2.8} /> : <LocateFixed className="h-5 w-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">
                {geo.status === 'loading' ? 'Getting your location...' : coords ? 'Current location shared' : 'Use my current location'}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                {coords
                  ? `${coords.lat}, ${coords.lng} · accurate to about ${coords.accuracy} m`
                  : 'We add your GPS point to this complaint. Tap again to refresh.'}
              </span>
            </span>
            {coords && <RotateCcw className="h-4 w-4 shrink-0 text-sage" />}
          </button>
          {coords && (
            <button
              type="button"
              onClick={() => { setCoords(null); setGeo({ status: 'idle', message: '' }) }}
              className="mt-2 ml-1 inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-muted hover:text-danger"
            >
              <X className="h-3.5 w-3.5" /> Remove shared location
            </button>
          )}
          {geo.status === 'error' && <p className="mt-2 text-xs leading-relaxed text-danger">{geo.message}</p>}

          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="addr" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Address or area <span className="text-danger">*</span></label>
              <textarea
                id="addr"
                value={address}
                onChange={(e) => setAddress(cleanInput(e.target.value).slice(0, LIMITS.addressMax))}
                maxLength={LIMITS.addressMax}
                rows={3}
                placeholder="e.g. Market Junction, Ward 12 Main Road"
                className="mt-1.5 w-full resize-none rounded-[20px] border border-line bg-bg px-4 py-3 text-base leading-relaxed text-ink outline-none placeholder:text-muted/70 focus:border-clay md:text-[15px]"
              />
              {address.trim().length > 0 && <FieldError>{validateAddress(address)}</FieldError>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="landmark" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Landmark</label>
                <input
                  id="landmark"
                  value={landmark}
                  onChange={(e) => setLandmark(cleanInput(e.target.value).slice(0, LIMITS.landmark))}
                  maxLength={LIMITS.landmark}
                  placeholder="Near SBI ATM"
                  className="mt-1.5 h-12 w-full rounded-[18px] border border-line bg-bg px-4 text-base text-ink outline-none placeholder:text-muted/70 focus:border-clay md:text-[15px]"
                />
              </div>
              <div>
                <label htmlFor="city" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">City</label>
                <input
                  id="city"
                  value={city}
                  onChange={(e) => setCity(cleanInput(e.target.value).replace(/[^\p{L} .'-]/gu, '').slice(0, LIMITS.city))}
                  maxLength={LIMITS.city}
                  placeholder="Pune"
                  className="mt-1.5 h-12 w-full rounded-[18px] border border-line bg-bg px-4 text-base text-ink outline-none placeholder:text-muted/70 focus:border-clay md:text-[15px]"
                />
              </div>
            </div>
          </div>
          {!hasPlace && <p className="mt-3 text-xs text-muted">Add an address or share your location to continue.</p>}
        </div>
      )}

      {step === 2 && (
        <div className="animate-rise mt-8">
          <h2 className="font-serif text-[30px] font-semibold leading-tight text-ink">Add evidence</h2>
          <p className="mt-1.5 text-[14px] text-muted">Photos or videos help the officer act faster. This step is optional.</p>

          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-1">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-dashed border-line bg-bg px-4 py-7 text-center transition hover:border-clay/60 hover:bg-surface2 lg:min-h-0 lg:flex-row lg:justify-start lg:gap-4 lg:px-6 lg:py-5 lg:text-left"
            >
              <CloudUpload className="h-9 w-9 text-ink lg:h-8 lg:w-8" strokeWidth={1.6} />
              <span>
                <span className="block text-[15px] font-semibold text-ink">Upload files</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">{FILE_HINT}</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-dashed border-clay/60 bg-[var(--amber-soft)] px-4 py-7 text-center transition hover:border-clay lg:hidden"
            >
              <Camera className="h-9 w-9 text-clay" strokeWidth={1.7} />
              <span>
                <span className="block text-[15px] font-semibold text-ink">Take a photo</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">Open the camera and capture the problem now</span>
              </span>
            </button>
          </div>
          <input ref={fileRef} type="file" accept={ACCEPT_ATTR} multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
          <FieldError>{fileError}</FieldError>

          {evidence.length > 0 && (
            <ul className="mt-4 space-y-2">
              {evidence.map((f) => (
                <li key={f.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-3 py-2.5">
                  <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-bluesoft text-blue">
                    {f.preview ? <img src={f.preview} alt="" className="h-full w-full object-cover" /> : <FileText className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{f.name}</p>
                    <p className="text-xs text-muted">{f.size}{f.source === 'camera' ? ' · camera' : ''}</p>
                  </div>
                  <button onClick={() => setEvidence(evidence.filter((e) => e.id !== f.id))} aria-label={'Remove ' + f.name} className="rounded-full p-2 text-muted hover:bg-surface2 hover:text-danger">
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {evidence.length === 0 && <p className="mt-4 text-center text-xs text-muted">No files attached. You can continue without evidence.</p>}
        </div>
      )}

      {step === 3 && (
        <div className="animate-rise mt-8">
          <h2 className="font-serif text-[30px] font-semibold leading-tight text-ink">Review your grievance</h2>
          <p className="mt-1.5 text-[14px] text-muted">Check the details before you submit. You can still edit the title.</p>

          <div className="mt-6 space-y-4 rounded-[24px] border border-line bg-bg p-5">
            <div>
              <label htmlFor="title" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Issue title</label>
              <input
                id="title"
                value={title}
                onChange={(e) => { setTitle(cleanInput(e.target.value).slice(0, LIMITS.title)); setError('') }}
                maxLength={LIMITS.title}
                placeholder={cat.label + ' Issue'}
                className="mt-1.5 w-full rounded-xl border border-line bg-surface px-3 py-3 text-base font-semibold text-ink outline-none focus:border-clay md:text-[15px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <FieldError>{validateTitle(title)}</FieldError>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Category</p>
                <p className="mt-1 font-medium text-ink">{cat.label}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Department</p>
                <p className="mt-1 font-medium text-ink">{cat.dept}</p>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Description</p>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink">{description}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Location</p>
              <p className="mt-1 flex items-start gap-2 text-sm leading-relaxed text-ink">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
                <span>
                  {placeLine || 'No address added'}
                  {coords && <span className="mt-0.5 block text-xs text-muted">GPS {coords.lat}, {coords.lng}</span>}
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Evidence</p>
              {evidence.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {evidence.map((e) => (
                    <span key={e.id} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-xs text-ink">
                      {e.preview ? <img src={e.preview} alt="" className="h-7 w-7 rounded-full object-cover" /> : <FileText className="ml-2 h-4 w-4 text-blue" />}
                      <span className="max-w-[140px] truncate">{e.name}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-sm text-ink">None attached</p>
              )}
            </div>
            <div className="flex items-start gap-2 rounded-2xl bg-[var(--amber-soft)] p-3 text-xs leading-relaxed text-ink">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-clay" />
              <span>
                Target deadline: <strong>{fmtDate(new Date(Date.now() + cat.slaDays * 86400000).toISOString())}</strong> ({cat.slaDays} days). The SLA clock starts when an officer is assigned.
              </span>
            </div>
          </div>
          {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        </div>
      )}

      <div className="sticky bottom-[76px] z-20 -mx-5 mt-8 flex items-center gap-3 bg-bg/90 px-5 py-3 backdrop-blur lg:static lg:mx-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        {step > 0 && (
          <Btn variant="light" onClick={back} className="px-5">
            <ArrowLeft className="h-4 w-4" /> Back
          </Btn>
        )}
        {step < 3 && (
          <Btn variant="dark" onClick={next} disabled={!canNext} className="flex-1 lg:flex-none lg:min-w-[240px]">
            Next <ArrowRight className="h-4 w-4" />
          </Btn>
        )}
        {step === 3 && (
          <Btn variant="dark" onClick={handleSubmit} disabled={pending} aria-busy={pending} className="flex-1 lg:flex-none lg:min-w-[240px]">
            {pending ? 'Submitting...' : 'Submit Grievance'} {!pending && <ArrowRight className="h-4 w-4" />}
          </Btn>
        )}
      </div>
      <p className="mt-4 text-center text-xs text-muted lg:text-left">Step {step + 1} of 5 · Step 5 records your submission.</p>

      {cameraOpen && (
        <CameraSheet
          open={cameraOpen}
          onClose={() => setCameraOpen(false)}
          onCapture={onCapture}
          onFallbackFiles={(fl) => onFiles(fl, 'camera')}
        />
      )}
    </div>
  )
}
