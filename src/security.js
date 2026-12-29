import { useCallback, useEffect, useRef, useState } from 'react'

// Frontend-only safety checks. They keep the UI clean and block common mistakes.
// They support, and never replace, real server-side protection.

export const LIMITS = {
  name: 60,
  descriptionMin: 10,
  descriptionMax: 500,
  title: 70,
  addressMin: 5,
  addressMax: 200,
  landmark: 80,
  city: 40,
  note: 300,
  remarkMin: 8,
  remarkMax: 300,
  reasonMin: 5,
  reasonMax: 240,
  tracking: 16,
  files: 4,
  fileMB: 5,
}

// Keep in sync with the server allowlist in server/src/services/evidence.service.js.
const FILE_TYPES = ['image/jpeg', 'image/png', 'application/pdf']
export const ACCEPT_ATTR = FILE_TYPES.join(',')
export const FILE_HINT = 'JPG, PNG or PDF · up to 5 MB each · max 4 files'
const EXT_OK = /\.(jpe?g|png|pdf)$/i

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

// Remove control characters and angle brackets while the user types.
export function cleanInput(value) {
  return String(value ?? '').replace(CONTROL, '').replace(/[<>]/g, '')
}

// Single-line version: collapse extra spaces and trim.
export function cleanLine(value) {
  return cleanInput(value).replace(/\s+/g, ' ').trim()
}

const UNSAFE = /(javascript\s*:|data\s*:\s*html|on(error|load|click|mouseover)\s*=|<iframe|<svg|<script|eval\s*\(|document\.(cookie|write)|drop\s+table|union\s+select)/i

export function looksUnsafe(text) {
  return UNSAFE.test(String(text || ''))
}

export function validateName(value) {
  const s = cleanLine(value)
  if (s.length < 2) return 'Enter your full name.'
  if (s.length > LIMITS.name) return 'Keep the name under 60 characters.'
  if (looksUnsafe(s)) return 'Remove links or symbols from the name.'
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(s)) return 'Use letters, spaces and dots only.'
  return ''
}

export function validatePhone(value) {
  const d = String(value || '').replace(/\D/g, '')
  if (!d) return 'Enter your mobile number.'
  if (d.length !== 10) return 'Enter a valid 10-digit mobile number.'
  if (!/^[6-9]/.test(d)) return 'A mobile number starts with 6, 7, 8 or 9.'
  return ''
}

export function validateDescription(value) {
  const s = cleanInput(value).trim()
  if (s.length < LIMITS.descriptionMin) return 'Add a few more words (at least 10 characters).'
  if (s.length > LIMITS.descriptionMax) return 'Keep the description under 500 characters.'
  if (looksUnsafe(s)) return 'Please remove links or code from the description.'
  if (/(.)\1{9,}/.test(s) || s.replace(/[^\p{L}]/gu, '').length < 4) return 'Please write the problem in a few real words.'
  return ''
}

export function validateTitle(value) {
  const s = cleanLine(value)
  if (s.length > LIMITS.title) return 'Keep the title under 70 characters.'
  if (looksUnsafe(s)) return 'Remove links or code from the title.'
  return ''
}

export function validateAddress(value) {
  const s = cleanLine(value)
  if (s.length < LIMITS.addressMin) return 'Add a short address so the officer can find the place.'
  if (s.length > LIMITS.addressMax) return 'Keep the address under 200 characters.'
  if (looksUnsafe(s)) return 'Remove links or symbols from the address.'
  if (!/\p{L}/u.test(s)) return 'Add a street, area or landmark name.'
  return ''
}

export function validateOfficerName(value) {
  const s = cleanLine(value)
  if (s.length < 3) return 'Enter the officer name (at least 3 characters).'
  if (s.length > LIMITS.name) return 'Keep the name under 60 characters.'
  if (looksUnsafe(s)) return 'Remove links or symbols from the name.'
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(s)) return 'Use letters, spaces and dots only.'
  return ''
}

export function validateRemark(value) {
  const s = cleanInput(value).trim()
  if (s.length < LIMITS.remarkMin) return 'Add a short remark (at least 8 characters).'
  if (s.length > LIMITS.remarkMax) return 'Keep the remark under 300 characters.'
  if (looksUnsafe(s)) return 'Remove links or code from the remark.'
  return ''
}

export function validateReason(value) {
  const s = cleanInput(value).trim()
  if (s.length < LIMITS.reasonMin) return 'Add a short reason (at least 5 characters).'
  if (looksUnsafe(s)) return 'Remove links or code from the reason.'
  return ''
}

export function validateTrackingId(value) {
  const s = cleanLine(value).toUpperCase()
  if (!s) return 'Enter a tracking ID.'
  if (looksUnsafe(s)) return 'Use the format GR-2026-78432.'
  if (!/^GR-\d{4}-\d{5,8}$/.test(s)) return 'Use the full ID, like GR-2026-78432.'
  return ''
}

const shortName = (name) => cleanLine(name).slice(0, 36) || 'This file'

// Check type, size and count before a file is added.
export function checkFiles(fileList, slotsLeft = LIMITS.files) {
  const files = Array.from(fileList || [])
  const accepted = []
  const errors = []
  let slots = Math.max(0, slotsLeft)
  for (const f of files) {
    // Trust only the exact MIME types we render. An empty type may fall back to the extension.
    const typeOk = FILE_TYPES.includes(f.type) || (!f.type && EXT_OK.test(f.name || ''))
    if (!typeOk) {
      errors.push(`“${shortName(f.name)}” is not a JPG, PNG or PDF.`)
      continue
    }
    if (f.size > LIMITS.fileMB * 1024 * 1024) {
      errors.push(`“${shortName(f.name)}” is over 5 MB. Pick a smaller file.`)
      continue
    }
    if (slots <= 0) {
      errors.push('You can attach up to 4 files.')
      continue
    }
    slots -= 1
    accepted.push(f)
  }
  return { accepted, errors: [...new Set(errors)] }
}

export function maskPhone(value) {
  const d = String(value || '').replace(/\D/g, '')
  if (d.length < 4) return ''
  return '+91 ' + d.slice(0, 2) + '••• ••' + d.slice(-2)
}

// Button guard: ignores repeat clicks while the action runs, then for a short cooldown.
// Return `false` from the action to cancel the lock (for example on a validation error).
export function useActionGuard(cooldown = 900) {
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const timer = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  const run = useCallback(
    (action) => {
      if (locked.current) return false
      locked.current = true
      setBusy(true)
      const unlock = () => {
        timer.current = setTimeout(() => {
          locked.current = false
          setBusy(false)
        }, cooldown)
      }
      const cancel = () => {
        locked.current = false
        setBusy(false)
      }
      let result
      try {
        result = action()
      } catch (err) {
        cancel()
        throw err
      }
      if (result && typeof result.then === 'function') {
        return result.then(
          (value) => {
            if (value === false) cancel()
            else unlock()
            return value
          },
          (err) => {
            cancel()
            throw err
          },
        )
      }
      if (result === false) {
        cancel()
        return false
      }
      unlock()
      return true
    },
    [cooldown],
  )

  return [busy, run]
}
