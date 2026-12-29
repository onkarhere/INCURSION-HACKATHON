import { pool } from '../config/database.js'
import { env } from '../config/env.js'
import { hashPassword } from '../auth/passwords.js'
import { DEMO_ACCOUNTS } from '../auth/demoAccounts.js'

const demoAccounts = DEMO_ACCOUNTS

if (env.nodeEnv !== 'development') throw new Error('Synthetic demo accounts can only be provisioned in NODE_ENV=development.')

const passwords = demoAccounts.map((account) => process.env[account.passwordKey])
if (passwords.some((password) => typeof password !== 'string' || Buffer.byteLength(password, 'utf8') < 12 || Buffer.byteLength(password, 'utf8') > 72)) {
  throw new Error('Set a unique 12–72 byte password for each DEMO_*_PASSWORD variable, including DEMO_CITIZEN2_PASSWORD and DEMO_MSEDCL_OFFICER_PASSWORD, in the ignored server/.env file.')
}
if (new Set(passwords).size !== passwords.length) throw new Error('Each demo account must have a different password.')

const client = await pool.connect()
try {
  await client.query('BEGIN')
  const departmentCodes = [...new Set(demoAccounts.filter((account) => account.departmentCode).map((account) => account.departmentCode))]
  const departmentResult = await client.query(
    'SELECT id, code FROM departments WHERE code = ANY($1::text[]) AND is_active',
    [departmentCodes],
  )
  const departments = new Map(departmentResult.rows.map((department) => [department.code, department.id]))
  for (const code of departmentCodes) {
    if (!departments.has(code)) throw new Error(`The ${code} department is missing or inactive; run db:seed first.`)
  }

  for (let index = 0; index < demoAccounts.length; index += 1) {
    const account = demoAccounts[index]
    const exists = await client.query(
      `SELECT u.id, u.role, u.is_active AS user_active, o.department_id, o.display_name, o.is_active AS officer_active, d.code AS department_code
       FROM users u LEFT JOIN officers o ON o.user_id = u.id LEFT JOIN departments d ON d.id = o.department_id
       WHERE u.email = $1`,
      [account.email],
    )
    if (exists.rowCount) {
      const existing = exists.rows[0]
      if (existing.role !== account.role) throw new Error(`Existing synthetic account role mismatch for ${account.role}.`)
      if (account.role === 'OFFICER') {
        if (!existing.department_id) throw new Error(`Existing synthetic officer profile is missing for ${account.email}.`)
        if (existing.department_code !== account.departmentCode) {
          throw new Error(`Existing synthetic officer ${account.email} belongs to ${existing.department_code || 'an inactive department'}, expected ${account.departmentCode}; no records were changed.`)
        }
        if (!existing.user_active || !existing.officer_active) throw new Error(`Existing synthetic officer ${account.email} is inactive; no records were changed.`)
        await client.query('UPDATE officers SET display_name = $2 WHERE user_id = $1 AND display_name IS DISTINCT FROM $2', [existing.id, account.name])
      } else if (account.role === 'CITIZEN') {
        await client.query('UPDATE citizens SET full_name = $2 WHERE user_id = $1 AND full_name IS DISTINCT FROM $2', [existing.id, account.name])
      }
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
        [userId, departments.get(account.departmentCode), account.name],
      )
    }
  }

  await client.query('COMMIT')
  console.info('[auth:seed] Synthetic demo accounts are present. Passwords were not printed.')
} catch (error) {
  try { await client.query('ROLLBACK') } catch {}
  console.error(`[auth:seed] ${error.message}`)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
