import { pool } from '../server/db/pool.js'

async function provisionFirstSuperAdmin() {
  if (!pool) throw new Error('DATABASE_URL must point to the intended Render PostgreSQL database.')
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Set SUPER_ADMIN_EMAIL to the exact email of an existing verified customer account.')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock($1)', [72810462])
    const existingRoot = await client.query(
      `SELECT 1 FROM admin_memberships WHERE role = 'super_admin' AND is_active LIMIT 1 FOR UPDATE`,
    )
    if (existingRoot.rowCount) throw new Error('A super_admin is already provisioned; this script is one-time only.')

    const user = await client.query(
      `SELECT u.id, u.email
       FROM "user" u
       JOIN profiles p ON p.id = u.id
       WHERE lower(u.email) = $1
         AND u."emailVerified" = true
         AND p.email_verified = true
         AND p.account_status = 'active'
       FOR UPDATE OF u, p`,
      [email],
    )
    if (!user.rowCount) {
      throw new Error('No active, verified customer account exists for SUPER_ADMIN_EMAIL.')
    }

    await client.query(
      `INSERT INTO admin_memberships(user_id, role, is_active, granted_by)
       VALUES ($1, 'super_admin', true, $1)`,
      [user.rows[0].id],
    )
    await client.query(
      `INSERT INTO admin_activity_logs(actor_user_id, action_type, target_user_id, details)
       VALUES ($1, 'initial_super_admin_provisioned', $1, jsonb_build_object('email', $2))`,
      [user.rows[0].id, user.rows[0].email],
    )
    await client.query('COMMIT')
    console.info(`Provisioned the first super_admin for ${user.rows[0].email}.`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

provisionFirstSuperAdmin().catch((error: unknown) => {
  console.error('Super-admin provisioning failed:', error)
  process.exitCode = 1
})
