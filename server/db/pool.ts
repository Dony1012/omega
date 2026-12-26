import { Pool } from 'pg'
import { environment } from '../env.js'

export const pool = environment.databaseUrl
  ? new Pool({
    connectionString: environment.databaseUrl,
    max: Number.parseInt(process.env.PG_POOL_MAX ?? '10', 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  })
  : null

if (pool) {
  pool.on('error', (error) => {
    console.error('Unexpected PostgreSQL pool error:', error.message)
  })
}
