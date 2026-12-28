import cors from 'cors'
import express from 'express'
import { env } from './config/env.js'
import { errorHandler } from './middleware/errorHandler.js'
import { notFound } from './middleware/notFound.js'
import { requestLogger } from './middleware/requestLogger.js'
import healthRoutes from './routes/health.routes.js'

const app = express()

app.disable('x-powered-by')
app.use(cors({ origin: env.frontendOrigin }))
app.use(requestLogger)
app.use(express.json({ limit: '1mb' }))

app.use('/api/health', healthRoutes)
app.use(notFound)
app.use(errorHandler)

export default app
