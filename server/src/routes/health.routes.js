import { Router } from 'express'
import { env } from '../config/env.js'
import { checkDatabaseConnection } from '../config/database.js'

const router = Router()

router.get('/', async (req, res) => {
  try {
    const connected = await checkDatabaseConnection()
    if (!connected) throw new Error('Database connectivity check failed.')
    return res.status(200).json({
      data: {
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString(),
        ...(env.nodeEnv === 'production' ? {} : { environment: env.nodeEnv }),
      },
    })
  } catch {
    return res.status(503).json({
      data: {
        status: 'degraded',
        database: 'unavailable',
        timestamp: new Date().toISOString(),
        ...(env.nodeEnv === 'production' ? {} : { environment: env.nodeEnv }),
      },
    })
  }
})

export default router
