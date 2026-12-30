// Supabase Auth (GoTrue) helpers for login, refresh, logout and token checks.
import { pool } from '../config/database.js'

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '')
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || SERVICE_KEY
const AUTH_BASE = `${SUPABASE_URL}/auth/v1`

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    displayName: row.full_name || row.officer_name || row.email,
    departmentId: row.department_id || null,
  }
}

export async function profileByEmail(email) {
  if (typeof email !== 'string' || !email) return null
  const result = await pool.query(
    `SELECT u.id, u.email, u.role, u.is_active,
       c.full_name, o.display_name AS officer_name, o.department_id
     FROM users u
     LEFT JOIN citizens c ON c.user_id = u.id
     LEFT JOIN officers o ON o.user_id = u.id
     WHERE lower(u.email) = lower($1)`,
    [email],
  )
  const row = result.rows[0]
  if (!row || !row.is_active) return null
  return publicUser(row)
}

function authHeaders(extra = {}) {
  return { apikey: ANON_KEY, 'Content-Type': 'application/json', ...extra }
}

export async function signInWithPassword(email, password) {
  const response = await fetch(`${AUTH_BASE}/token?grant_type=password`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email, password }),
  })
  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  return data?.access_token && data?.refresh_token && data?.user ? data : null
}

export async function refreshAuthToken(refreshToken) {
  const response = await fetch(`${AUTH_BASE}/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ refresh_token: refreshToken }),
  })
  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  return data?.access_token && data?.refresh_token && data?.user ? data : null
}

export async function logoutAuthToken(accessToken) {
  if (!accessToken) return
  await fetch(`${AUTH_BASE}/logout`, {
    method: 'POST',
    headers: authHeaders({ Authorization: `Bearer ${accessToken}` }),
  }).catch(() => {})
}

export async function sessionBundle(authData) {
  const profile = await profileByEmail(authData.user?.email)
  if (!profile) return null
  return {
    user: profile,
    accessToken: authData.access_token,
    expiresIn: typeof authData.expires_in === 'number' ? authData.expires_in : 3600,
    refreshToken: authData.refresh_token,
  }
}

// Resolve the app profile for the Bearer Supabase access token on a request.
export async function authenticateRequest(request) {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(header)
  if (!match) return { error: 'UNAUTHENTICATED' }
  let response
  try {
    response = await fetch(`${AUTH_BASE}/user`, {
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${match[1]}` },
    })
  } catch {
    return { error: 'INVALID_TOKEN' }
  }
  if (!response.ok) return { error: 'INVALID_TOKEN' }
  const authUser = await response.json().catch(() => null)
  if (!authUser?.email) return { error: 'INVALID_TOKEN' }
  const user = await profileByEmail(authUser.email)
  if (!user) return { error: 'INVALID_SESSION' }
  return { user, authUserId: authUser.id }
}

export async function createAuthUser(email, password, displayName) {
  const response = await fetch(`${AUTH_BASE}/admin/users`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { display_name: displayName } }),
  })
  return response.ok
}
