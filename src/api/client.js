const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '')

let accessToken = null
let refreshInFlight = null
let sessionExpiredHandler = null

export class ApiError extends Error {
  constructor({ status, code, message, details = [], requestId = null, headers = null }) {
    super(message || 'The request could not be completed.')
    this.name = 'ApiError'
    this.status = status
    this.code = code || 'REQUEST_FAILED'
    this.details = details
    this.requestId = requestId
    this.headers = headers
    this.retryAfter = headers?.get?.('retry-after') || null
    this.kind = status === 401 ? 'authentication'
      : status === 403 ? 'permission'
        : status === 400 || status === 422 ? 'validation'
          : status === 409 ? 'conflict'
            : status === 429 ? 'rate-limit'
              : status >= 500 ? 'server'
                : status === 0 ? 'network' : 'request'
  }
}

export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== 'string' || !value.trim()) return null
  const retryAfter = value.trim()
  if (/^\d+$/.test(retryAfter)) {
    const milliseconds = Number(retryAfter) * 1000
    return Number.isSafeInteger(Number(retryAfter)) && Number.isFinite(milliseconds) ? milliseconds : null
  }
  const retryAt = Date.parse(retryAfter)
  return Number.isNaN(retryAt) ? null : Math.max(0, retryAt - now)
}

export function setAccessToken(token) {
  accessToken = typeof token === 'string' && token ? token : null
}

export function setSessionExpiredHandler(handler) {
  sessionExpiredHandler = handler
}

async function parseResponse(response, responseType) {
  if (!response.ok) {
    let envelope
    try { envelope = await response.json() } catch { envelope = null }
    const error = envelope?.error || {}
    throw new ApiError({
      status: response.status,
      code: error.code,
      message: error.message,
      details: error.details,
      requestId: error.requestId || response.headers.get('x-request-id'),
      headers: response.headers,
    })
  }
  if (responseType === 'blob') return response.blob()
  if (responseType === 'arrayBuffer') return response.arrayBuffer()
  if (response.status === 204) return null
  return response.json()
}

async function send(path, options = {}) {
  const { body, headers: suppliedHeaders, credentials, responseType, ...fetchOptions } = options
  const headers = new Headers(suppliedHeaders || {})
  let requestBody = body
  if (body !== undefined && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) {
    headers.set('Content-Type', 'application/json')
    requestBody = JSON.stringify(body)
  }
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
      body: requestBody,
      ...(credentials ? { credentials } : {}),
    })
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'The server could not be reached. Check the connection and try again.' })
  }
  return parseResponse(response, responseType)
}

export function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const envelope = await send('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const data = envelope?.data
      if (!data?.accessToken || !data?.user) throw new ApiError({ status: 500, code: 'INVALID_AUTH_RESPONSE', message: 'The server returned an invalid session response.' })
      setAccessToken(data.accessToken)
      return data
    })().finally(() => { refreshInFlight = null })
  }
  return refreshInFlight
}

export async function apiRequest(path, options = {}) {
  const { authenticated = true, retryOnUnauthorized = true, ...requestOptions } = options
  let tokenUsed = null
  const sendAuthenticated = () => {
    const headers = new Headers(requestOptions.headers || {})
    tokenUsed = authenticated ? accessToken : null
    if (tokenUsed) headers.set('Authorization', `Bearer ${tokenUsed}`)
    return send(path, { ...requestOptions, headers })
  }
  try {
    return await sendAuthenticated()
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || !authenticated || !retryOnUnauthorized || !accessToken) throw error
    if (accessToken !== tokenUsed) return sendAuthenticated()
    try {
      await refreshSession()
    } catch (refreshError) {
      setAccessToken(null)
      sessionExpiredHandler?.()
      throw refreshError
    }
    try {
      return await sendAuthenticated()
    } catch (retryError) {
      if (retryError instanceof ApiError && retryError.status === 401) {
        setAccessToken(null)
        sessionExpiredHandler?.()
      }
      throw retryError
    }
  }
}

export async function login(email, password) {
  const envelope = await send('/api/auth/login', { method: 'POST', credentials: 'include', body: { email, password } })
  const data = envelope?.data
  if (!data?.accessToken || !data?.user) throw new ApiError({ status: 500, code: 'INVALID_AUTH_RESPONSE', message: 'The server returned an invalid login response.' })
  setAccessToken(data.accessToken)
  return data
}

export async function logout() {
  try {
    return await send('/api/auth/logout', { method: 'POST', credentials: 'include' })
  } finally {
    setAccessToken(null)
  }
}

let bootstrapInFlight = null
export function bootstrapSession() {
  if (!bootstrapInFlight) {
    bootstrapInFlight = (async () => {
      try {
        await refreshSession()
        const envelope = await apiRequest('/api/auth/me', { retryOnUnauthorized: false })
        return envelope?.data?.user || null
      } catch {
        setAccessToken(null)
        return null
      }
    })().finally(() => { bootstrapInFlight = null })
  }
  return bootstrapInFlight
}

export function apiBaseUrl() {
  return API_BASE_URL
}
