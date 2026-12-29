import { Router } from 'express'
import { sendAuthSuccess } from '../auth/responses.js'
import { pool } from '../config/database.js'
import { transparencySummary } from '../services/transparency.service.js'

export function createTransparencyRouter(db = pool) {
  const router = Router()
  router.get('/', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      return sendAuthSuccess(res, await transparencySummary(db))
    } catch (error) {
      return next(error)
    }
  })
  return router
}
