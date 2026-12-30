import app from './app.js'
import { checkDatabaseConnection, closeDatabasePool } from './config/database.js'
import { env } from './config/env.js'
import { runOverdueCheck } from './services/escalation.service.js'

let databaseReady = false
try {
  databaseReady = await checkDatabaseConnection()
} catch {
  // Do not log connection errors: driver messages may contain operational details.
}

if (!databaseReady) {
  console.error('[api] Startup failed: PostgreSQL connectivity check failed; HTTP server was not started.')
  try {
    await closeDatabasePool()
  } catch {
    console.error('[db] Failed to close the PostgreSQL pool after startup failure.')
  }
  process.exitCode = 1
} else {
  const server = app.listen(env.port, env.host, () => {
    console.info(`[api] The Loop backend listening on ${env.host}:${env.port} (${env.nodeEnv}).`)
  })

  let escalationTimer = null
  if (env.escalationCheckIntervalMs > 0) {
    const check = () => {
      runOverdueCheck().catch(() => {
        console.error('[escalation] Overdue check failed.')
      })
    }
    check()
    escalationTimer = setInterval(check, env.escalationCheckIntervalMs)
    escalationTimer.unref?.()
  }

  let shuttingDown = false

  async function shutdown(signal) {
    if (shuttingDown) return
    shuttingDown = true
    if (escalationTimer) clearInterval(escalationTimer)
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
}
