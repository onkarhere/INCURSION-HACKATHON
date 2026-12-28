import { pool } from '../config/database.js'
import { sendAuthError } from '../auth/responses.js'

export function requireRoles(...roles) {
  const allowed = new Set(roles)
  return (req, res, next) => {
    if (!req.auth?.user) return sendAuthError(res, 401, 'UNAUTHENTICATED', 'Authentication is required.', req.requestId)
    if (!allowed.has(req.auth.user.role)) return sendAuthError(res, 403, 'FORBIDDEN', 'You are not allowed to perform this operation.', req.requestId)
    return next()
  }
}

export function requireGrievanceAccess(db = pool, { param = 'grievanceId', allowAssigner = false, allowOversight = false, mutation = false } = {}) {
  return async (req, res, next) => {
    if (!req.auth?.user) return sendAuthError(res, 401, 'UNAUTHENTICATED', 'Authentication is required.', req.requestId)
    const grievanceId = req.params[param]
    if (typeof grievanceId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(grievanceId)) {
      return sendAuthError(res, 404, 'NOT_FOUND', 'The requested grievance was not found.', req.requestId)
    }
    try {
      const result = await db.query(
        'SELECT citizen_id, current_officer_id, status FROM grievances WHERE id = $1',
        [grievanceId],
      )
      const grievance = result.rows[0]
      if (!grievance) return sendAuthError(res, 404, 'NOT_FOUND', 'The requested grievance was not found.', req.requestId)

      const { id, role } = req.auth.user
      const owner = role === 'CITIZEN' && grievance.citizen_id === id
      const assignedOfficer = role === 'OFFICER' && grievance.current_officer_id === id
      const assigner = allowAssigner && role === 'ASSIGNER' && grievance.status !== 'VERIFIED_RESOLVED'
      const readOnlyRequest = req.method === 'GET' || req.method === 'HEAD'
      const oversight = allowOversight && !mutation && readOnlyRequest && role === 'OVERSIGHT'
      if (!owner && !assignedOfficer && !assigner && !oversight) {
        return sendAuthError(res, 404, 'NOT_FOUND', 'The requested grievance was not found.', req.requestId)
      }
      req.grievance = grievance
      return next()
    } catch (error) {
      return next(error)
    }
  }
}
