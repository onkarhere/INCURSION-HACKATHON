// Single Supabase Edge Function that serves the full The Loop API.
// Login and sessions use Supabase Auth; data uses Supabase Postgres; evidence uses Storage.
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import { pool } from './config/database.js'
import { ServiceError, fileGrievance, grievanceDetails, listMine, publicTracking } from './services/grievance.service.js'
import { assignGrievance } from './services/assignment.service.js'
import { ESCALATION_STATUSES, listEscalations, runOverdueCheck } from './services/escalation.service.js'
import { acceptResolution, disputeResolution } from './services/citizen-response.service.js'
import { officerDetails, officerQueue, recordOfficerAction, submitResolutionAttempt } from './services/officer.service.js'
import { uploadEvidence, getEvidence } from './services/evidence.service.js'
import { EvidenceFileError } from './services/evidence.storage.js'
import { listNotifications, markAllNotificationsRead, markNotificationRead } from './services/notification.service.js'
import { transparencySummary } from './services/transparency.service.js'
import { configuredDemoAccounts, demoPassword, publicDemoAccount } from './auth/demoAccounts.js'
import { authenticateRequest, logoutAuthToken, refreshAuthToken, sessionBundle, signInWithPassword } from './auth/session.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const STATUSES = new Set(['FILED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_CITIZEN_VERIFICATION', 'DISPUTED', 'VERIFIED_RESOLVED'])
const CATEGORIES = new Set(['roads', 'water', 'electricity', 'garbage', 'traffic', 'posters', 'other'])
const DISPUTE_REASONS = new Set(['WORK_NOT_DONE', 'PARTIALLY_FIXED', 'PROBLEM_RETURNED'])
const OFFICER_STATUSES = new Set(['ASSIGNED', 'IN_PROGRESS', 'AWAITING_CITIZEN_VERIFICATION', 'DISPUTED', 'VERIFIED_RESOLVED'])
const ALLOWED_ORIGINS = new Set((Deno.env.get('ALLOWED_ORIGINS') || 'https://the-loop-a47muv-preview.freebuff.site,http://127.0.0.1:5173,http://localhost:5173').split(',').map((value) => value.trim()).filter(Boolean))
function isAllowedOrigin(origin) {
  if (!origin) return false
  if (ALLOWED_ORIGINS.has(origin)) return true
  if (origin === '*') return true
  try {
    const url = new URL(origin)
    if (url.protocol === 'https:' && url.hostname.endsWith('.vercel.app')) return true
  } catch {}
  return false
}
const encoder = new TextEncoder()

const routes = []
const route = (method, pattern, handler) => {
  const regex = pattern.replace(/:([A-Za-z][A-Za-z0-9]*)/g, '(?<$1>[^/]+)')
  routes.push({ method, pattern: new RegExp(`^${regex}$`), handler })
}

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, isHttp: true })

function baseHeaders(origin, requestId) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Request-Id': requestId,
  }
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Credentials'] = 'true'
    headers['Vary'] = 'Origin'
  }
  return headers
}

const success = (ctx, data, status = 200) => Response.json({ data }, { status, headers: ctx.headers })
const failure = (ctx, status, code, message) => Response.json({ error: { code, message, details: [], requestId: ctx.requestId } }, { status, headers: ctx.headers })

function validObjectBody(body, expectedKeys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  return Object.keys(body).every((key) => expectedKeys.includes(key))
}

async function readJson(ctx) {
  const declared = Number(ctx.req.headers.get('content-length') || 0)
  if (declared > 1_000_000) throw fail(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.')
  const text = await ctx.req.text()
  if (encoder.encode(text).length > 1_000_000) throw fail(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.')
  if (!text) return {}
  try { return JSON.parse(text) } catch { throw fail(400, 'INVALID_JSON', 'The request body must be valid JSON.') }
}

async function currentUser(ctx) {
  if (ctx.user) return ctx.user
  const result = await authenticateRequest(ctx.req)
  if (result.error === 'UNAUTHENTICATED') throw fail(401, 'UNAUTHENTICATED', 'Authentication is required.')
  if (result.error === 'INVALID_TOKEN') throw fail(401, 'INVALID_TOKEN', 'The access token is invalid or expired.')
  if (result.error || !result.user) throw fail(401, 'INVALID_SESSION', 'The session is no longer active.')
  ctx.user = result.user
  return result.user
}

async function requireRole(ctx, ...roles) {
  const user = await currentUser(ctx)
  if (!roles.includes(user.role)) throw fail(403, 'FORBIDDEN', 'You are not allowed to perform this operation.')
  return user
}

async function grievanceAccess(ctx, grievanceId, { allowAssigner = false } = {}) {
  const user = await currentUser(ctx)
  if (typeof grievanceId !== 'string' || !UUID.test(grievanceId)) throw fail(404, 'NOT_FOUND', 'The requested grievance was not found.')
  const result = await pool.query('SELECT citizen_id, current_officer_id, status FROM grievances WHERE id = $1', [grievanceId])
  const grievance = result.rows[0]
  if (!grievance) throw fail(404, 'NOT_FOUND', 'The requested grievance was not found.')
  const owner = user.role === 'CITIZEN' && grievance.citizen_id === user.id
  const assignedOfficer = user.role === 'OFFICER' && grievance.current_officer_id === user.id
  const assigner = allowAssigner && user.role === 'ASSIGNER' && grievance.status !== 'VERIFIED_RESOLVED'
  if (!owner && !assignedOfficer && !assigner) throw fail(404, 'NOT_FOUND', 'The requested grievance was not found.')
  return grievance
}

function validFiling(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !['category', 'title', 'description', 'location', 'autoAssign'].includes(key))) return false
  if (body.autoAssign !== undefined && typeof body.autoAssign !== 'boolean') return false
  if (!CATEGORIES.has(body.category) || typeof body.title !== 'string' || body.title.trim().length < 1 || body.title.trim().length > 200
    || typeof body.description !== 'string' || body.description.trim().length < 10 || body.description.trim().length > 5000) return false
  const loc = body.location
  if (!loc || typeof loc !== 'object' || Array.isArray(loc) || Object.keys(loc).some((key) => !['address', 'landmark', 'city', 'latitude', 'longitude'].includes(key))) return false
  for (const key of ['address', 'landmark', 'city']) {
    if (loc[key] !== undefined && (typeof loc[key] !== 'string' || loc[key].trim().length > (key === 'address' ? 500 : 200))) return false
  }
  const lat = loc.latitude, lon = loc.longitude
  if ((lat === undefined) !== (lon === undefined)) return false
  if (lat !== undefined && (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180)) return false
  return Boolean((loc.address?.trim().length >= 5) || lat !== undefined)
}

function validEvidenceIds(value) {
  return value === undefined || (Array.isArray(value) && value.length <= 10 && value.every((id) => typeof id === 'string' && UUID.test(id)) && new Set(value).size === value.length)
}

function safeDisposition(filename) {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

let lastOverdueRun = 0
async function maybeRunOverdue() {
  if (Date.now() - lastOverdueRun < 60_000) return
  lastOverdueRun = Date.now()
  try {
    await runOverdueCheck(pool)
  } catch (error) {
    console.error('[api] Overdue check failed.', error?.code || error?.name || 'unknown')
  }
}

// ---------- Auth ----------
const demoLoginEnabled = () => Deno.env.get('ALLOW_DEMO_LOGIN') === 'true'

route('POST', '/auth/login', async (ctx) => {
  const body = await readJson(ctx)
  if (!validObjectBody(body, ['email', 'password'])
    || typeof body.email !== 'string' || body.email.trim().length > 254 || !EMAIL_PATTERN.test(body.email.trim())
    || typeof body.password !== 'string' || encoder.encode(body.password).length < 1 || encoder.encode(body.password).length > 72) {
    throw fail(400, 'VALIDATION_ERROR', 'Provide a valid email and password.')
  }
  const auth = await signInWithPassword(body.email.trim().toLowerCase(), body.password)
  if (!auth) throw fail(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  const bundle = await sessionBundle(auth)
  if (!bundle) {
    await logoutAuthToken(auth.access_token)
    throw fail(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  }
  return success(ctx, bundle)
})

route('GET', '/auth/demo-accounts', async (ctx) => {
  if (!demoLoginEnabled()) throw fail(404, 'NOT_FOUND', 'Demo accounts are not available.')
  return success(ctx, { accounts: configuredDemoAccounts().map(publicDemoAccount) })
})

route('POST', '/auth/demo-login', async (ctx) => {
  if (!demoLoginEnabled()) throw fail(404, 'NOT_FOUND', 'Demo accounts are not available.')
  const body = await readJson(ctx)
  if (!validObjectBody(body, ['account']) || typeof body.account !== 'string') throw fail(400, 'VALIDATION_ERROR', 'Provide a valid demo account key.')
  const account = configuredDemoAccounts().find((item) => item.key === body.account)
  if (!account) throw fail(401, 'DEMO_ACCOUNT_UNAVAILABLE', 'This demo account is not available.')
  const auth = await signInWithPassword(account.email, demoPassword(account))
  if (!auth) throw fail(401, 'DEMO_ACCOUNT_UNAVAILABLE', 'This demo account is not ready.')
  const bundle = await sessionBundle(auth)
  if (!bundle) throw fail(401, 'DEMO_ACCOUNT_UNAVAILABLE', 'This demo account is not ready.')
  return success(ctx, bundle)
})

route('POST', '/auth/refresh', async (ctx) => {
  const body = await readJson(ctx)
  if (!validObjectBody(body, ['refreshToken']) || typeof body.refreshToken !== 'string' || body.refreshToken.length < 1 || body.refreshToken.length > 4096) {
    throw fail(401, 'INVALID_SESSION', 'The refresh session is invalid or expired.')
  }
  const auth = await refreshAuthToken(body.refreshToken)
  if (!auth) throw fail(401, 'INVALID_SESSION', 'The refresh session is invalid or expired.')
  const bundle = await sessionBundle(auth)
  if (!bundle) throw fail(401, 'INVALID_SESSION', 'The refresh session is invalid or expired.')
  return success(ctx, bundle)
})

route('POST', '/auth/logout', async (ctx) => {
  let body = {}
  try { body = await readJson(ctx) } catch {}
  const header = ctx.req.headers.get('authorization') || ''
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(header)
  await logoutAuthToken(match?.[1])
  void body
  return success(ctx, { loggedOut: true })
})

route('GET', '/auth/me', async (ctx) => {
  const user = await currentUser(ctx)
  return success(ctx, { user })
})

// ---------- Grievances ----------
route('POST', '/grievances', async (ctx) => {
  const user = await requireRole(ctx, 'CITIZEN')
  const body = await readJson(ctx)
  if (!validFiling(body)) throw fail(400, 'VALIDATION_ERROR', 'Provide a valid category, title, description and location.')
  const data = await fileGrievance(user.id, { ...body, title: body.title.trim(), description: body.description.trim() }, pool, ctx.requestId)
  return success(ctx, data, 201)
})

route('GET', '/grievances/mine', async (ctx) => {
  const user = await requireRole(ctx, 'CITIZEN')
  const rawLimit = ctx.query.get('limit'), rawOffset = ctx.query.get('offset'), status = ctx.query.get('status') ?? undefined
  const limit = rawLimit === null ? 25 : Number(rawLimit)
  const offset = rawOffset === null ? 0 : Number(rawOffset)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10000 || (status && !STATUSES.has(status))) {
    throw fail(400, 'VALIDATION_ERROR', 'Pagination or status filter is invalid.')
  }
  return success(ctx, await listMine(user.id, { limit, offset, status }, pool))
})

route('GET', '/grievances/:grievanceId', async (ctx) => {
  await grievanceAccess(ctx, ctx.params.grievanceId, { allowAssigner: true })
  const data = await grievanceDetails(ctx.params.grievanceId, pool)
  if (!data) throw fail(404, 'NOT_FOUND', 'The requested grievance was not found.')
  if (ctx.user.role === 'CITIZEN') {
    data.assignments = data.assignments.map(({ department, assigned_at, ended_at }) => ({ department, assignedAt: assigned_at, endedAt: ended_at }))
  }
  return success(ctx, data)
})

route('POST', '/grievances/:id/verification', async (ctx) => {
  const user = await requireRole(ctx, 'CITIZEN')
  const body = await readJson(ctx)
  if (!UUID.test(ctx.params.id) || !validObjectBody(body, ['expectedVersion', 'rating', 'comment'])
    || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1
    || (body.rating !== undefined && (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5))
    || (body.comment !== undefined && (typeof body.comment !== 'string' || body.comment.trim().length < 1 || body.comment.trim().length > 1000))) {
    throw fail(400, 'VALIDATION_ERROR', 'Provide a valid expectedVersion and optional rating or comment.')
  }
  return success(ctx, await acceptResolution(ctx.params.id, user.id, { ...body, comment: body.comment?.trim() }, pool, ctx.requestId))
})

route('POST', '/grievances/:id/disputes', async (ctx) => {
  const user = await requireRole(ctx, 'CITIZEN')
  const body = await readJson(ctx)
  if (!UUID.test(ctx.params.id) || !validObjectBody(body, ['expectedVersion', 'reasonCode', 'explanation'])
    || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1 || !DISPUTE_REASONS.has(body.reasonCode)
    || (body.explanation !== undefined && (typeof body.explanation !== 'string' || body.explanation.trim().length < 1 || body.explanation.trim().length > 1000))) {
    throw fail(400, 'VALIDATION_ERROR', 'Provide a supported dispute reason and valid expectedVersion.')
  }
  return success(ctx, await disputeResolution(ctx.params.id, user.id, { ...body, explanation: body.explanation?.trim() }, pool, ctx.requestId))
})

// ---------- Assignments ----------
route('GET', '/assignments/unassigned', async (ctx) => {
  await requireRole(ctx, 'ASSIGNER')
  const result = await pool.query(`SELECT g.id,g.tracking_id,g.category,g.title,g.created_at,g.version,d.id AS department_id,d.name AS department
    FROM grievances g JOIN departments d ON d.id=g.target_department_id WHERE g.status='FILED' ORDER BY g.created_at LIMIT 100`)
  return success(ctx, { items: result.rows })
})

route('GET', '/assignments/officers', async (ctx) => {
  await requireRole(ctx, 'ASSIGNER')
  const departmentId = ctx.query.get('departmentId')
  if (typeof departmentId !== 'string' || !UUID.test(departmentId)) throw fail(400, 'VALIDATION_ERROR', 'A valid departmentId is required.')
  const result = await pool.query(`SELECT o.user_id AS id,o.display_name,o.department_id,d.name AS department
    FROM officers o JOIN users u ON u.id=o.user_id JOIN departments d ON d.id=o.department_id
    WHERE o.department_id=$1 AND o.is_active AND u.is_active AND u.role='OFFICER' ORDER BY o.display_name`, [departmentId])
  return success(ctx, { items: result.rows })
})

route('GET', '/assignments/departments', async (ctx) => {
  await requireRole(ctx, 'ASSIGNER')
  const result = await pool.query('SELECT id, code, name FROM departments WHERE is_active ORDER BY name')
  return success(ctx, { items: result.rows })
})

route('GET', '/assignments/cases', async (ctx) => {
  await requireRole(ctx, 'ASSIGNER')
  const result = await pool.query(`SELECT g.id,g.tracking_id,g.category,g.title,g.created_at,g.version,g.status,
    d.id AS department_id,d.name AS department,o.display_name AS officer
    FROM grievances g JOIN departments d ON d.id=COALESCE(g.department_id,g.target_department_id)
    LEFT JOIN officers o ON o.user_id=g.current_officer_id
    WHERE g.status IN ('ASSIGNED','IN_PROGRESS','AWAITING_CITIZEN_VERIFICATION','DISPUTED')
    ORDER BY g.updated_at DESC LIMIT 100`)
  return success(ctx, { items: result.rows })
})

route('GET', '/assignments/escalations', async (ctx) => {
  await requireRole(ctx, 'ASSIGNER')
  await maybeRunOverdue()
  const rawLimit = ctx.query.get('limit'), rawOffset = ctx.query.get('offset'), status = ctx.query.get('status') ?? undefined
  const limit = rawLimit === null ? 25 : Number(rawLimit)
  const offset = rawOffset === null ? 0 : Number(rawOffset)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10000 || (status && !ESCALATION_STATUSES.includes(status))) {
    throw fail(400, 'VALIDATION_ERROR', 'Pagination or status filter is invalid.')
  }
  return success(ctx, await listEscalations({ limit, offset, status }, pool))
})

route('POST', '/assignments/escalations/check', async (ctx) => {
  await requireRole(ctx, 'ASSIGNER')
  const result = await runOverdueCheck(pool)
  lastOverdueRun = Date.now()
  return success(ctx, result)
})

route('POST', '/assignments/:grievanceId/assign', async (ctx) => {
  const user = await requireRole(ctx, 'ASSIGNER')
  const body = await readJson(ctx)
  if (!UUID.test(ctx.params.grievanceId) || !body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !['officerId', 'departmentId', 'expectedVersion', 'handoffReason'].includes(key))
    || !UUID.test(body.officerId ?? '') || !UUID.test(body.departmentId ?? '')
    || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1
    || (body.handoffReason !== undefined && (typeof body.handoffReason !== 'string' || body.handoffReason.trim().length > 1000))) {
    throw fail(400, 'VALIDATION_ERROR', 'Provide a valid officer, department and expectedVersion.')
  }
  return success(ctx, await assignGrievance(ctx.params.grievanceId, user.id, body, pool, ctx.requestId))
})

// ---------- Officer workspace ----------
route('GET', '/officer/grievances', async (ctx) => {
  const user = await requireRole(ctx, 'OFFICER')
  const rawLimit = ctx.query.get('limit'), rawOffset = ctx.query.get('offset'), status = ctx.query.get('status') ?? undefined
  const limit = rawLimit === null ? 25 : Number(rawLimit)
  const offset = rawOffset === null ? 0 : Number(rawOffset)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10000 || (status && !OFFICER_STATUSES.has(status))) {
    throw fail(400, 'VALIDATION_ERROR', 'Pagination or status filter is invalid.')
  }
  return success(ctx, await officerQueue(user.id, { limit, offset, status }, pool))
})

route('GET', '/officer/grievances/:id', async (ctx) => {
  const user = await requireRole(ctx, 'OFFICER')
  if (!UUID.test(ctx.params.id)) throw fail(404, 'NOT_FOUND', 'The grievance was not found.')
  const data = await officerDetails(ctx.params.id, user.id, pool)
  if (!data) throw fail(404, 'NOT_FOUND', 'The grievance was not found.')
  return success(ctx, data)
})

route('POST', '/officer/grievances/:id/actions', async (ctx) => {
  const user = await requireRole(ctx, 'OFFICER')
  const body = await readJson(ctx)
  if (!UUID.test(ctx.params.id) || !body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !['actionType', 'note', 'evidenceIds', 'expectedVersion'].includes(key))
    || typeof body.actionType !== 'string' || body.actionType.trim().length < 1 || body.actionType.trim().length > 80
    || typeof body.note !== 'string' || body.note.trim().length < 1 || body.note.trim().length > 5000
    || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1 || !validEvidenceIds(body.evidenceIds)) {
    throw fail(400, 'VALIDATION_ERROR', 'Provide a valid action type, note and expectedVersion.')
  }
  const data = await recordOfficerAction(ctx.params.id, user.id, { ...body, actionType: body.actionType.trim(), note: body.note.trim() }, pool, ctx.requestId)
  return success(ctx, data, 201)
})

route('POST', '/officer/grievances/:id/resolution-attempts', async (ctx) => {
  const user = await requireRole(ctx, 'OFFICER')
  const body = await readJson(ctx)
  if (!UUID.test(ctx.params.id) || !body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !['claimText', 'evidenceIds', 'expectedVersion'].includes(key))
    || typeof body.claimText !== 'string' || body.claimText.trim().length < 8 || body.claimText.trim().length > 5000
    || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1 || !validEvidenceIds(body.evidenceIds)) {
    throw fail(400, 'VALIDATION_ERROR', 'Provide valid resolution remarks and expectedVersion.')
  }
  const data = await submitResolutionAttempt(ctx.params.id, user.id, { ...body, claimText: body.claimText.trim() }, pool, ctx.requestId)
  return success(ctx, data, 201)
})

// ---------- Evidence (multipart upload, private download) ----------
async function parseEvidenceForm(ctx) {
  const contentType = ctx.req.headers.get('content-type') || ''
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) throw fail(400, 'INVALID_MULTIPART', 'The multipart request is invalid.')
  let form
  try { form = await ctx.req.formData() } catch { throw fail(400, 'INVALID_MULTIPART', 'The multipart request is invalid.') }
  const files = []
  const strings = []
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') {
      strings.push([key, value])
      continue
    }
    if (key !== 'files') throw fail(400, 'INVALID_MULTIPART', 'The multipart request is invalid.')
    if (files.length >= 4) throw fail(400, 'TOO_MANY_FILES', 'A request may contain at most four files.')
    const buffer = Buffer.from(await value.arrayBuffer())
    if (buffer.length > 10 * 1024 * 1024) throw fail(413, 'FILE_TOO_LARGE', 'Each evidence file must be 10 MB or smaller.')
    files.push({ buffer, originalname: value.name, mimetype: value.type })
  }
  return { files, strings }
}

route('POST', '/grievances/:id/evidence', async (ctx) => {
  const user = await requireRole(ctx, 'CITIZEN')
  const { files, strings } = await parseEvidenceForm(ctx)
  if (!UUID.test(ctx.params.id) || strings.length) throw fail(400, 'VALIDATION_ERROR', 'This upload accepts files only.')
  const data = await uploadEvidence({ grievanceId: ctx.params.id, actorId: user.id, role: 'CITIZEN', files }, pool, undefined, ctx.requestId)
  return success(ctx, { items: data }, 201)
})

route('POST', '/officer/grievances/:id/evidence', async (ctx) => {
  const user = await requireRole(ctx, 'OFFICER')
  const { files, strings } = await parseEvidenceForm(ctx)
  const fields = {}
  let fieldsValid = true
  for (const [key, value] of strings) {
    if (!['officerActionId', 'resolutionAttemptId'].includes(key) || key in fields || value.length > 256) fieldsValid = false
    fields[key] = value
  }
  for (const key of ['officerActionId', 'resolutionAttemptId']) {
    if (fields[key] !== undefined && !UUID.test(fields[key])) fieldsValid = false
  }
  if (!UUID.test(ctx.params.id) || !fieldsValid || (fields.officerActionId && fields.resolutionAttemptId)) {
    throw fail(400, 'VALIDATION_ERROR', 'Provide valid evidence association fields.')
  }
  const data = await uploadEvidence({
    grievanceId: ctx.params.id, actorId: user.id, role: 'OFFICER', files,
    officerActionId: fields.officerActionId ?? null, resolutionAttemptId: fields.resolutionAttemptId ?? null,
  }, pool, undefined, ctx.requestId)
  return success(ctx, { items: data }, 201)
})

route('GET', '/evidence/:id', async (ctx) => {
  const user = await currentUser(ctx)
  if (!UUID.test(ctx.params.id)) throw fail(404, 'NOT_FOUND', 'The evidence was not found.')
  const result = await getEvidence(ctx.params.id, user, pool, undefined)
  if (!result) throw fail(404, 'NOT_FOUND', 'The evidence was not found.')
  const headers = new Headers(ctx.headers)
  headers.delete('Content-Type')
  headers.set('Content-Type', result.metadata.mediaType)
  headers.set('Content-Length', String(result.metadata.sizeBytes))
  headers.set('Content-Disposition', safeDisposition(result.metadata.filename))
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Cache-Control', 'private, no-store')
  return new Response(result.buffer, { status: 200, headers })
})

// ---------- Notifications ----------
route('GET', '/notifications', async (ctx) => {
  const user = await currentUser(ctx)
  const rawLimit = ctx.query.get('limit'), rawOffset = ctx.query.get('offset')
  const limit = rawLimit === null ? 25 : Number(rawLimit)
  const offset = rawOffset === null ? 0 : Number(rawOffset)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10000) {
    throw fail(400, 'VALIDATION_ERROR', 'Pagination is invalid.')
  }
  await maybeRunOverdue()
  return success(ctx, await listNotifications(user.id, { limit, offset }, pool))
})

route('POST', '/notifications/read-all', async (ctx) => {
  const user = await currentUser(ctx)
  return success(ctx, await markAllNotificationsRead(user.id, pool))
})

route('POST', '/notifications/:id/read', async (ctx) => {
  const user = await currentUser(ctx)
  if (!UUID.test(ctx.params.id)) throw fail(400, 'VALIDATION_ERROR', 'Provide a valid notification id.')
  const notification = await markNotificationRead(user.id, ctx.params.id, pool)
  if (!notification) throw fail(404, 'NOT_FOUND', 'The notification was not found.')
  return success(ctx, notification)
})

// ---------- Public tracking and transparency ----------
route('GET', '/public/grievances/:trackingId', async (ctx) => {
  if (!/^GR-[0-9]{4}-[0-9]{5,}$/.test(ctx.params.trackingId)) throw fail(404, 'NOT_FOUND', 'The tracking record was not found.')
  const data = await publicTracking(ctx.params.trackingId, pool)
  if (!data) throw fail(404, 'NOT_FOUND', 'The tracking record was not found.')
  return success(ctx, data)
})

route('GET', '/public/transparency', async (ctx) => {
  return success(ctx, await transparencySummary(pool))
})

route('GET', '/health', async (ctx) => {
  await maybeRunOverdue()
  try {
    await pool.query('SELECT 1')
    return success(ctx, { status: 'ok', database: 'connected', timestamp: new Date().toISOString() })
  } catch {
    return Response.json({ data: { status: 'degraded', database: 'unavailable', timestamp: new Date().toISOString() } }, { status: 503, headers: ctx.headers })
  }
})

function normalizePath(pathname) {
  let path = pathname
  const marker = '/functions/v1/api'
  const index = path.indexOf(marker)
  if (index >= 0) path = path.slice(index + marker.length) || '/'
  else if (path === '/api') path = '/'
  else if (path.startsWith('/api/')) path = path.slice(4)
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  return path || '/'
}

function matchRoute(method, path) {
  for (const item of routes) {
    if (item.method !== method) continue
    const match = item.pattern.exec(path)
    if (!match) continue
    const params = {}
    for (const [key, value] of Object.entries(match.groups || {})) {
      try { params[key] = decodeURIComponent(value) } catch { params[key] = value }
    }
    return { handler: item.handler, params }
  }
  return null
}

Deno.serve(async (request) => {
  const requestId = randomUUID()
  const origin = request.headers.get('origin')
  const headers = baseHeaders(origin, requestId)
  const url = new URL(request.url)
  const path = normalizePath(url.pathname)
  const ctx = { req: request, url, path, query: url.searchParams, params: {}, headers, requestId }

  if (request.method === 'OPTIONS') {
    const preflight = new Headers(headers)
    preflight.delete('Content-Type')
    preflight.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    preflight.set('Access-Control-Allow-Headers', 'authorization,content-type,apikey,x-client-info')
    preflight.set('Access-Control-Max-Age', '600')
    return new Response(null, { status: 204, headers: preflight })
  }

  if (origin && !isAllowedOrigin(origin) && !['GET', 'HEAD'].includes(request.method)) {
    return failure(ctx, 403, 'ORIGIN_NOT_ALLOWED', 'This request origin is not allowed.')
  }

  const matched = matchRoute(request.method, path)
  if (!matched) return failure(ctx, 404, 'NOT_FOUND', 'The requested endpoint was not found.')
  ctx.params = matched.params

  try {
    return await matched.handler(ctx)
  } catch (error) {
    if (error instanceof ServiceError || error instanceof EvidenceFileError || error?.isHttp) {
      return failure(ctx, error.status || 400, error.code || 'VALIDATION_ERROR', error.message || 'The request could not be completed.')
    }
    if (error?.code === 'ENOENT') return failure(ctx, 404, 'NOT_FOUND', 'The evidence file was not found.')
    console.error('[api] Unhandled request error.', { name: error?.name, code: error?.code })
    return failure(ctx, 500, 'INTERNAL_ERROR', 'The server could not complete the request.')
  }
})
