import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PoolClient } from 'pg'
import { pool } from './pool.js'

async function applyMigrations() {
  if (!pool) throw new Error('DATABASE_URL is required before migrations can run.')
  const migrationDirectory = resolve(fileURLToPath(new URL('../../database/migrations/', import.meta.url)))
  const files = (await readdir(migrationDirectory))
    .filter((name) => /^\d+_[\w-]+\.sql$/.test(name))
    .sort()
  if (files.length === 0) throw new Error(`No SQL migrations found in ${migrationDirectory}.`)

  const client: PoolClient = await pool.connect()
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
    await client.query('SELECT pg_advisory_lock($1)', [72810461])
    for (const file of files) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file])
      if (applied.rowCount) continue
      const sql = await readFile(resolve(migrationDirectory, file), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [file])
        await client.query('COMMIT')
        console.info(`Applied database migration ${file}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [72810461])
    } finally {
      client.release()
      await pool.end()
    }
  }
}

applyMigrations().catch((error: unknown) => {
  console.error('Database migration failed:', error)
  process.exitCode = 1
})
