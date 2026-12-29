import { Router } from 'express'
import { pool } from '../config/database.js'
import { sendAuthError, sendAuthSuccess } from '../auth/responses.js'
import { authenticate } from '../middleware/authenticate.js'
import { listNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notification.service.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export function createNotificationRouter(db = pool) {
  const router = Router()
  router.use(authenticate(db))

  router.get('/', asyncRoute(async (req, res) => {
    const limit = req.query.limit === undefined ? 25 : Number(req.query.limit)
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset)
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10000) {
      return sendAuthError(res, 400, 'VALIDATION_ERROR', 'Pagination is invalid.', req.requestId)
    }
    return sendAuthSuccess(res, await listNotifications(req.auth.user.id, { limit, offset }, db))
  }))

  router.post('/read-all', asyncRoute(async (req, res) => {
    return sendAuthSuccess(res, await markAllNotificationsRead(req.auth.user.id, db))
  }))

  router.post('/:id/read', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.id)) {
      return sendAuthError(res, 400, 'VALIDATION_ERROR', 'Provide a valid notification id.', req.requestId)
    }
    const notification = await markNotificationRead(req.auth.user.id, req.params.id, db)
    if (!notification) {
      return sendAuthError(res, 404, 'NOT_FOUND', 'The notification was not found.', req.requestId)
    }
    return sendAuthSuccess(res, notification)
  }))

  return router
}
