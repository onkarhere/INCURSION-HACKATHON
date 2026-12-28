import { pool } from '../config/database.js'
import { env } from '../config/env.js'
import { hashPassword } from '../auth/passwords.js'

const demoAccounts = [
  { role: 'CITIZEN', email: 'citizen.demo@the-loop.invalid', name: 'Demo Citizen', passwordKey: 'DEMO_CITIZEN_PASSWORD' },
  { role: 'OFFICER', email: 'officer.demo@the-loop.invalid', name: 'Demo Officer', departmentCode: 'PMC', passwordKey: 'DEMO_OFFICER_PASSWORD' },
  { role: 'ASSIGNER', email: 'assigner.demo@the-loop.invalid', passwordKey: 'DEMO_ASSIGNER_PASSWORD' },
  { role: 'OVERSIGHT', email: 'oversight.demo@the-loop.invalid', passwordKey: 'DEMO_OVERSIGHT_PASSWORD' },
]

if (env.nodeEnv !== 'development') throw new Error('Synthetic demo accounts can only be provisioned in NODE_ENV=development.')

const passwords = demoAccounts.map((account) => process.env[account.passwordKey])
if (passwords.some((password) => typeof password !== 'string' || Buffer.byteLength(password, 'utf8') < 12 || Buffer.byteLength(password, 'utf8') > 72)) {
  throw new Error('Set a unique 12–72 byte password for each DEMO_*_PASSWORD variable in the ignored server/.env file.')
}
if (new Set(passwords).size !== passwords.length) throw new Error('Each demo role must have a different password.')

const client = await pool.connect()
try {
  await client.query('BEGIN')
  const dept = await client.query('SELECT id FROM departments WHERE code = $1 AND is_active', ['PMC'])
  if (!dept.rowCount) throw new Error('The PMC department is missing or inactive; run db:seed first.')

  for (let index = 0; index < demoAccounts.length; index += 1) {
    const account = demoAccounts[index]
    const exists = await client.query('SELECT id, role FROM users WHERE email = $1', [account.email])
    if (exists.rowCount) {
      if (exists.rows[0].role !== account.role) throw new Error(`Existing synthetic account role mismatch for ${account.role}.`)
      continue
    }

    const passwordHash = await hashPassword(passwords[index])
    const inserted = await client.query(
      'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id',
      [account.email, passwordHash, account.role],
    )
    const userId = inserted.rows[0].id
    if (account.role === 'CITIZEN') {
      await client.query('INSERT INTO citizens (user_id, full_name) VALUES ($1, $2)', [userId, account.name])
    } else if (account.role === 'OFFICER') {
      await client.query(
        'INSERT INTO officers (user_id, department_id, display_name) VALUES ($1, $2, $3)',
        [userId, dept.rows[0].id, account.name],
      )
    }
  }

  await client.query('COMMIT')
  console.info('[auth:seed] Synthetic CITIZEN, OFFICER, ASSIGNER and OVERSIGHT accounts are present. Passwords were not printed.')
} catch (error) {
  try { await client.query('ROLLBACK') } catch {}
  console.error(`[auth:seed] ${error.message}`)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
