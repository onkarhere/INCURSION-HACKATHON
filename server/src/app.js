import cors from 'cors'
import express from 'express'
import { randomUUID } from 'node:crypto'
import { env } from './config/env.js'
import { errorHandler } from './middleware/errorHandler.js'
import { notFound } from './middleware/notFound.js'
import { requestLogger } from './middleware/requestLogger.js'
import { createAuthRouter } from './routes/auth.routes.js'
import healthRoutes from './routes/health.routes.js'
import { createGrievanceRouter, createAssignmentRouter } from './routes/grievance.routes.js'
import { createPublicGrievanceRouter } from './routes/public-grievance.routes.js'
import { createOfficerRouter } from './routes/officer.routes.js'
import { createCitizenResponseRouter } from './routes/citizen-response.routes.js'
import { createEvidenceRouter,createEvidenceRetrievalRouter } from './routes/evidence.routes.js'
import { createTransparencyRouter } from './routes/transparency.routes.js'
import { createNotificationRouter } from './routes/notifications.routes.js'

const app = express()

app.disable('x-powered-by')
if (env.trustProxyHops > 0) app.set('trust proxy', env.trustProxyHops)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (env.nodeEnv === 'production') res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains')
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store')
  next()
})
app.use(cors((req, callback) => {
  callback(null, {
    origin: env.frontendOrigin,
    credentials: req.path.startsWith('/api/auth/'),
    exposedHeaders: ['Retry-After'],
  })
}))
app.use((req, res, next) => {
  req.requestId = randomUUID()
  res.setHeader('X-Request-Id', req.requestId)
  next()
})
app.use(requestLogger)
app.use(express.json({ limit: '1mb' }))

app.use('/api/auth', createAuthRouter())
app.use('/api/grievances', createGrievanceRouter())
app.use('/api/grievances', createCitizenResponseRouter())
app.use('/api/assignments', createAssignmentRouter())
app.use('/api/public/grievances', createPublicGrievanceRouter())
app.use('/api/public/transparency', createTransparencyRouter())
app.use('/api/officer', createOfficerRouter())
app.use('/api/notifications', createNotificationRouter())
app.use('/api', createEvidenceRouter())
app.use('/api/evidence', createEvidenceRetrievalRouter())
app.use('/api/health', healthRoutes)
app.use(notFound)
app.use(errorHandler)

export default app
