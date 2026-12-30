import { verifyAccessToken } from '../auth/tokens.js'
import { findAuthenticatedSession } from '../auth/service.js'
import { sendAuthError } from '../auth/responses.js'
import { pool } from '../config/database.js'

export function authenticate(db = pool) {
  return async (req, res, next) => {
    const header = req.get('authorization') || ''
    const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(header)
    if (!match) return sendAuthError(res, 401, 'UNAUTHENTICATED', 'Authentication is required.', req.requestId)

    try {
      const claims = verifyAccessToken(match[1])
      if (typeof claims.sub !== 'string' || typeof claims.sid !== 'string' || typeof claims.role !== 'string') {
        return sendAuthError(res, 401, 'INVALID_TOKEN', 'The access token is invalid or expired.', req.requestId)
      }
      const user = await findAuthenticatedSession(claims.sid, claims.sub, db)
      if (!user || user.role !== claims.role) {
        return sendAuthError(res, 401, 'INVALID_SESSION', 'The session is no longer active.', req.requestId)
      }
      req.auth = { user, sessionId: claims.sid }
      return next()
    } catch (error) {
      if (error?.name === 'JsonWebTokenError' || error?.name === 'TokenExpiredError' || error?.name === 'NotBeforeError') {
        return sendAuthError(res, 401, 'INVALID_TOKEN', 'The access token is invalid or expired.', req.requestId)
      }
      return next(error)
    }
  }
}
