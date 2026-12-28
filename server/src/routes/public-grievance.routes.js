import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { sendAuthError, sendAuthSuccess } from '../auth/responses.js'
import { pool } from '../config/database.js'
import { publicTracking } from '../services/grievance.service.js'

export function createPublicGrievanceRouter(db = pool) {
  const router = Router()
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: (req,res) => sendAuthError(res,429,'RATE_LIMITED','Too many tracking requests. Try again later.',req.requestId) })
  router.get('/:trackingId', limiter, async (req,res,next) => {
    if (!/^GR-[0-9]{4}-[0-9]{5,}$/.test(req.params.trackingId)) return sendAuthError(res,404,'NOT_FOUND','The tracking record was not found.',req.requestId)
    try {
      const data = await publicTracking(req.params.trackingId,db)
      return data ? sendAuthSuccess(res,data) : sendAuthError(res,404,'NOT_FOUND','The tracking record was not found.',req.requestId)
    } catch (error) { return next(error) }
  })
  return router
}
