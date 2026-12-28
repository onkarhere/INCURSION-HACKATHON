import { pool } from '../config/database.js'

const departments = [
  ['PMC', 'Pune Municipal Corp.'],
  ['WSB', 'Water Supply Board'],
  ['MSEDCL', 'MSEDCL'],
  ['SWD', 'Solid Waste Dept.'],
  ['TP', 'Traffic Police'],
  ['GA', 'General Administration'],
]

const rules = [
  ['Roads default', 'roads', 168],
  ['Water default', 'water', 72],
  ['Electricity default', 'electricity', 48],
  ['Garbage default', 'garbage', 48],
  ['Traffic default', 'traffic', 120],
  ['Other default', 'other', 168],
]

const client = await pool.connect()
try {
  await client.query('BEGIN')
  for (const [code, name] of departments) {
    await client.query(
      'INSERT INTO departments (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING',
      [code, name],
    )
  }
  for (const [name, category, resolutionHours] of rules) {
    await client.query(
      `INSERT INTO sla_rules (name, category, resolution_hours, followup_hours)
       VALUES ($1, $2, $3, 48) ON CONFLICT (category) DO NOTHING`,
      [name, category, resolutionHours],
    )
  }
  await client.query('COMMIT')
  console.info('[db] Synthetic departments and SLA rules are present.')
} catch (error) {
  await client.query('ROLLBACK')
  console.error(`[db] Seed failed: ${error.message}`)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
