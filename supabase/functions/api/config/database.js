// PostgreSQL adapter for Supabase Edge Functions.
// Uses the Supabase Supavisor transaction pooler connection string in DATABASE_URL.
import postgres from 'npm:postgres'

const connectionString = Deno.env.get('DATABASE_URL')
if (!connectionString) throw new Error('DATABASE_URL secret is not configured for the api function.')

const sql = postgres(connectionString, {
  max: 20,
  prepare: false,
  idle_timeout: 20,
  connect_timeout: 10,
  ssl: 'require',
})

function normalize(result) {
  const rows = Array.from(result)
  return { rows, rowCount: typeof result.count === 'number' ? result.count : rows.length }
}

export const pool = {
  query(text, params = []) {
    return sql.unsafe(text, params).then(normalize)
  },
  async connect() {
    const reserved = await sql.reserve()
    let released = false
    return {
      query(text, params = []) {
        return reserved.unsafe(text, params).then(normalize)
      },
      release() {
        if (released) return
        released = true
        reserved.release()
      },
    }
  },
}
