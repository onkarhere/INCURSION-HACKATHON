import test from 'node:test'
import assert from 'node:assert/strict'
import { apiRequest, parseRetryAfter } from './client.js'
import { createInFlightRequestDeduper } from './publicTracking.js'

test('concurrent public lookups for the same normalized tracking ID share one request', async () => {
  let resolveRequest
  let calls = 0
  const dedupe = createInFlightRequestDeduper(() => {
    calls += 1
    return new Promise((resolve) => { resolveRequest = resolve })
  })
  const first = dedupe(' gr-2026-123456 ')
  const second = dedupe('GR-2026-123456')
  assert.equal(first, second)
  await Promise.resolve()
  assert.equal(calls, 1)
  resolveRequest({ data: { trackingId: 'GR-2026-123456' } })
  assert.deepEqual(await Promise.all([first, second]), [
    { data: { trackingId: 'GR-2026-123456' } },
    { data: { trackingId: 'GR-2026-123456' } },
  ])
})

test('different tracking IDs do not share in-flight requests', async () => {
  const started = []
  const dedupe = createInFlightRequestDeduper((id) => new Promise((resolve) => started.push({ id, resolve })))
  const first = dedupe('GR-2026-123456')
  const second = dedupe('GR-2026-654321')
  await Promise.resolve()
  assert.deepEqual(started.map(({ id }) => id).sort(), ['GR-2026-123456', 'GR-2026-654321'])
  started.forEach(({ id, resolve }) => resolve(id))
  assert.deepEqual(await Promise.all([first, second]), ['GR-2026-123456', 'GR-2026-654321'])
})

test('failed public lookups are removed and a later request runs again', async () => {
  let calls = 0
  const dedupe = createInFlightRequestDeduper(() => {
    calls += 1
    if (calls === 1) throw new Error('simulated failure')
    return 'recovered'
  })
  await assert.rejects(dedupe('GR-2026-123456'), /simulated failure/)
  assert.equal(await dedupe('GR-2026-123456'), 'recovered')
  assert.equal(calls, 2)
})

test('Retry-After parses integer seconds and HTTP dates', () => {
  const now = Date.parse('Wed, 21 Oct 2015 07:27:00 GMT')
  assert.equal(parseRetryAfter('45', now), 45_000)
  assert.equal(parseRetryAfter('Wed, 21 Oct 2015 07:27:12 GMT', now), 12_000)
  assert.equal(parseRetryAfter('Wed, 21 Oct 2015 07:26:59 GMT', now), 0)
  assert.equal(parseRetryAfter('later', now), null)
  assert.equal(parseRetryAfter(null, now), null)
})

test('429 API errors preserve response headers and are not automatically retried', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Wait and retry.' } }), {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Retry-After': '30', RateLimit: 'limit=30, remaining=0, reset=900' },
    })
  }
  try {
    await assert.rejects(apiRequest('/api/public/grievances/GR-2026-123456', { authenticated: false }), (error) => {
      assert.equal(error.status, 429)
      assert.equal(error.retryAfter, '30')
      assert.equal(error.headers.get('ratelimit'), 'limit=30, remaining=0, reset=900')
      return true
    })
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})
