// Focused checks for HTTP security headers and error shape. Does not touch the database.
import assert from 'node:assert/strict'
import app from '../app.js'
import { closeDatabasePool } from '../config/database.js'

const server = app.listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
const { port } = server.address()
const base = `http://127.0.0.1:${port}`

try {
  const missing = await fetch(`${base}/api/does-not-exist`)
  assert.equal(missing.status, 404)
  assert.equal(missing.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(missing.headers.get('x-frame-options'), 'DENY')
  assert.equal(missing.headers.get('referrer-policy'), 'no-referrer')
  assert.match(missing.headers.get('permissions-policy') ?? '', /camera=\(\)/)
  assert.equal(missing.headers.get('cache-control'), 'no-store')
  assert.equal(missing.headers.get('x-powered-by'), null)
  assert.equal(missing.headers.get('strict-transport-security'), null)
  const requestId = missing.headers.get('x-request-id')
  assert.match(requestId ?? '', /^[0-9a-f-]{36}$/)
  const body = await missing.json()
  assert.equal(body.error.code, 'NOT_FOUND')
  assert.equal(body.error.requestId, requestId)
  assert.equal(typeof body.error.requestId, 'string')
  console.log('security header checks passed')
} finally {
  await new Promise((resolve) => server.close(resolve))
  await closeDatabasePool()
}
