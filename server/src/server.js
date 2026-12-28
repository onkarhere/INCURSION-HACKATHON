import app from './app.js'
import { closeDatabasePool } from './config/database.js'
import { env } from './config/env.js'

const server = app.listen(env.port, () => {
  console.info(`[api] The Loop backend listening on port ${env.port} (${env.nodeEnv}).`)
})

let shuttingDown = false

async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.info(`[api] ${signal} received; shutting down.`)

  server.close(async (serverError) => {
    try {
      await closeDatabasePool()
    } catch {
      console.error('[db] Failed to close the PostgreSQL pool cleanly.')
      process.exitCode = 1
    }

    if (serverError) {
      console.error('[api] Failed to close the HTTP server cleanly.')
      process.exitCode = 1
    }
  })
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
