import { pool } from '../config/database.js'
import { env } from '../config/env.js'
import { hashPassword } from '../auth/passwords.js'

const roleChoices = new Set(['CITIZEN', 'OFFICER', 'ASSIGNER', 'OVERSIGHT'])
const email = process.env.SEED_USER_EMAIL?.trim().toLowerCase()
const role = process.env.SEED_USER_ROLE?.trim().toUpperCase()
const name = process.env.SEED_USER_NAME?.trim()
const password = process.env.SEED_USER_PASSWORD
const departmentCode = process.env.SEED_USER_DEPARTMENT_CODE?.trim().toUpperCase()

if (env.nodeEnv !== 'development') throw new Error('Synthetic user provisioning is available only in NODE_ENV=development.')
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !roleChoices.has(role)) {
  throw new Error('Set a valid SEED_USER_EMAIL and one SEED_USER_ROLE: CITIZEN, OFFICER, ASSIGNER, or OVERSIGHT.')
}
if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') < 12 || Buffer.byteLength(password, 'utf8') > 72) {
  throw new Error('Set SEED_USER_PASSWORD to a unique password between 12 and 72 UTF-8 bytes.')
}
if (['CITIZEN', 'OFFICER'].includes(role) && (!name || name.length > 200)) {
  throw new Error('Set SEED_USER_NAME for a CITIZEN or OFFICER account.')
}
if (role === 'OFFICER' && !departmentCode) {
  throw new Error('Set SEED_USER_DEPARTMENT_CODE for an OFFICER account.')
}

const client = await pool.connect()
try {
  await client.query('BEGIN')
  const duplicate = await client.query('SELECT 1 FROM users WHERE email = $1', [email])
  if (duplicate.rowCount) throw new Error('An account with that login identifier already exists; provisioning does not overwrite accounts.')

  let departmentId = null
  if (role === 'OFFICER') {
    const department = await client.query('SELECT id FROM departments WHERE code = $1 AND is_active', [departmentCode])
    if (!department.rowCount) throw new Error('The requested active department code does not exist; run db:seed first.')
    departmentId = department.rows[0].id
  }

  const passwordHash = await hashPassword(password)
  const inserted = await client.query(
    'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id',
    [email, passwordHash, role],
  )
  const userId = inserted.rows[0].id

  if (role === 'CITIZEN') {
    await client.query('INSERT INTO citizens (user_id, full_name) VALUES ($1, $2)', [userId, name])
  } else if (role === 'OFFICER') {
    await client.query('INSERT INTO officers (user_id, department_id, display_name) VALUES ($1, $2, $3)', [userId, departmentId, name])
  }

  await client.query('COMMIT')
  console.info(`Synthetic ${role} account provisioned. Password was stored only as a bcrypt hash.`)
} catch (error) {
  try { await client.query('ROLLBACK') } catch {}
  console.error(`[auth:provision] ${error.message}`)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
