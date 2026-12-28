import { useEffect, useState } from 'react'

export function navigate(to) {
  if (location.hash === '#/' + to) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    return
  }
  location.hash = '#/' + to
}

// Decode a route segment safely. Bad input falls back to an empty string.
export function safeDecode(value) {
  try {
    return decodeURIComponent(value || '')
  } catch {
    return ''
  }
}

export function useRoute() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onHash = () => {
      setHash(location.hash)
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return hash.replace(/^#\/?/, '')
}
