import dotenv from 'dotenv'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })

const connectionString = process.env.DATABASE_URL?.trim()
const required = connectionString
  ? ['DATABASE_URL', 'FRONTEND_ORIGIN']
  : ['PGHOST', 'PGDATABASE', 'PGUSER', 'PGPASSWORD', 'FRONTEND_ORIGIN']
const missing = required.filter((key) => !process.env[key]?.trim())

if (missing.length) {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}. Copy server/.env.example to server/.env and set local values.`)
}

if (connectionString) {
  try {
    const parsed = new URL(connectionString)
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error('bad protocol')
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.')
  }
}

const port = Number(process.env.PORT ?? 3001)
const host = process.env.HOST?.trim() || '127.0.0.1'
const pgPort = Number(process.env.PGPORT ?? 5432)
const allowedEnvironments = new Set(['development', 'test', 'production'])
const nodeEnv = process.env.NODE_ENV ?? 'development'

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.')
}

if (!connectionString && (!Number.isInteger(pgPort) || pgPort < 1 || pgPort > 65535)) {
  throw new Error('PGPORT must be an integer between 1 and 65535.')
}

if (!allowedEnvironments.has(nodeEnv)) {
  throw new Error('NODE_ENV must be development, test, or production.')
}

let frontendOrigin
try {
  frontendOrigin = new URL(process.env.FRONTEND_ORIGIN).origin
} catch {
  throw new Error('FRONTEND_ORIGIN must be a valid absolute URL.')
}

const projectRoot=resolve(fileURLToPath(new URL('../../../',import.meta.url)))
const evidenceStorageDirectory=resolve(process.env.EVIDENCE_STORAGE_DIR?.trim()||join(tmpdir(),'close-the-loop-evidence'))
const storageRelative=relative(projectRoot,evidenceStorageDirectory)
if(storageRelative===''||(!isAbsolute(storageRelative)&&storageRelative!=='..'&&!storageRelative.startsWith(`..${sep}`))) {
  throw new Error('EVIDENCE_STORAGE_DIR must be outside the project directory.')
}

const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0)
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 10) {
  throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 10.')
}

const escalationCheckIntervalMs = Number(process.env.ESCALATION_CHECK_INTERVAL_MS ?? 300000)
if (!Number.isInteger(escalationCheckIntervalMs) || escalationCheckIntervalMs < 0) {
  throw new Error('ESCALATION_CHECK_INTERVAL_MS must be 0 (off) or a positive integer.')
}

export const env = Object.freeze({
  nodeEnv,
  port,
  host,
  trustProxyHops,
  frontendOrigin,
  evidenceStorageDirectory,
  escalationCheckIntervalMs,
  database: Object.freeze(connectionString ? {
    connectionString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    max: 10,
  } : {
    host: process.env.PGHOST,
    port: pgPort,
    database: process.env.PGDATABASE,
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    max: 10,
  }),
})

export function getAuthSecrets() {
  const jwtSecret = process.env.JWT_SECRET
  const refreshTokenPepper = process.env.REFRESH_TOKEN_PEPPER
  for (const [key, value] of [['JWT_SECRET', jwtSecret], ['REFRESH_TOKEN_PEPPER', refreshTokenPepper]]) {
    if (!value || Buffer.byteLength(value, 'utf8') < 32 || value.startsWith('replace-with-')) {
      throw new Error(`${key} must be configured with a unique random value of at least 32 bytes in server/.env.`)
    }
  }
  if (jwtSecret === refreshTokenPepper) throw new Error('JWT_SECRET and REFRESH_TOKEN_PEPPER must be different values.')
  return { jwtSecret, refreshTokenPepper }
}
