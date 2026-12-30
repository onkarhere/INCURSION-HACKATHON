import { apiRequest } from './client.js'

export function createInFlightRequestDeduper(request) {
  const inFlight = new Map()
  return (key, ...args) => {
    const normalizedKey = String(key || '').trim().toUpperCase()
    const existing = inFlight.get(normalizedKey)
    if (existing) return existing

    let pending
    pending = Promise.resolve()
      .then(() => request(normalizedKey, ...args))
      .then(
        (value) => {
          if (inFlight.get(normalizedKey) === pending) inFlight.delete(normalizedKey)
          return value
        },
        (error) => {
          if (inFlight.get(normalizedKey) === pending) inFlight.delete(normalizedKey)
          throw error
        },
      )
    inFlight.set(normalizedKey, pending)
    return pending
  }
}

export const getPublicTracking = createInFlightRequestDeduper((trackingId) =>
  apiRequest(`/api/public/grievances/${encodeURIComponent(trackingId)}`, { authenticated: false }),
)
