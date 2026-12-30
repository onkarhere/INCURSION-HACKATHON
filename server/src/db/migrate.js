import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { pool } from '../config/database.js'

const migrationsDirectory = fileURLToPath(new URL('../../migrations/', import.meta.url))
const advisoryLockKey = 638342890

export async function runMigrations(client) {
  await client.query('SELECT pg_advisory_lock($1)', [advisoryLockKey])
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        checksum char(64) NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    const files = (await readdir(migrationsDirectory))
      .filter((filename) => /^\d{3}_[a-z0-9_-]+\.sql$/.test(filename))
      .sort()

    for (const filename of files) {
      const sql = await readFile(new URL(`../../migrations/${filename}`, import.meta.url), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const existing = await client.query('SELECT checksum FROM schema_migrations WHERE filename = $1', [filename])

      if (existing.rowCount) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(`Applied migration checksum changed: ${filename}`)
        }
        continue
      }

      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [filename, checksum])
        await client.query('COMMIT')
        console.info(`[db] Applied ${filename}.`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
    return files.length
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [advisoryLockKey])
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const client = await pool.connect()
  try {
    await runMigrations(client)
    console.info('[db] Migrations are up to date.')
  } catch (error) {
    console.error(`[db] Migration failed: ${error.message}`)
    process.exitCode = 1
  } finally {
    client.release()
    await pool.end()
  }
}
