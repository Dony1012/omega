import { pool } from '../server/db/pool.js'

const grantableRoles = ['admin', 'support_admin', 'finance_admin', 'compliance_officer'] as const
type GrantableRole = typeof grantableRoles[number]

async function manageAdminRole() {
  if (!pool) throw new Error('DATABASE_URL must point to the intended Render PostgreSQL database.')
  const action = process.env.ADMIN_ROLE_ACTION
  const actorEmail = process.env.ADMIN_ACTOR_EMAIL?.trim().toLowerCase()
  const targetEmail = process.env.ADMIN_TARGET_EMAIL?.trim().toLowerCase()
  const role = process.env.ADMIN_TARGET_ROLE as GrantableRole | undefined
  const reason = process.env.ADMIN_ROLE_REASON?.trim() ?? ''
  const readOnly = process.env.ADMIN_READ_ONLY === 'true'
  if (!['grant', 'revoke'].includes(String(action))
    || !actorEmail || !targetEmail || !role || !grantableRoles.includes(role)
    || reason.length < 5 || reason.length > 1000
    || (readOnly && role !== 'support_admin')) {
    throw new Error('Set ADMIN_ROLE_ACTION, ADMIN_ACTOR_EMAIL, ADMIN_TARGET_EMAIL, ADMIN_TARGET_ROLE, ADMIN_ROLE_REASON, and optional ADMIN_READ_ONLY=true for support_admin.')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock($1)', [72810463])
    const actor = await client.query(
      `SELECT u.id FROM "user" u
       JOIN profiles p ON p.id = u.id
       JOIN admin_memberships m ON m.user_id = u.id AND m.is_active = true
       WHERE lower(u.email) = $1 AND u."emailVerified" = true
         AND u."twoFactorEnabled" = true AND p.account_status = 'active'
         AND m.role = 'super_admin'
       FOR UPDATE`,
      [actorEmail],
    )
    if (!actor.rowCount) throw new Error('ADMIN_ACTOR_EMAIL must belong to an active, verified, two-factor-enabled super_admin.')
    const target = await client.query(
      `SELECT u.id, m.role AS existing_role FROM "user" u
       JOIN profiles p ON p.id = u.id
       LEFT JOIN admin_memberships m ON m.user_id = u.id AND m.is_active = true
       WHERE lower(u.email) = $1 AND u."emailVerified" = true
         AND u."twoFactorEnabled" = true AND p.account_status = 'active'
       FOR UPDATE`,
      [targetEmail],
    )
    if (!target.rowCount) throw new Error('ADMIN_TARGET_EMAIL must belong to an active, verified account with two-factor authentication enabled.')
    if (target.rows[0].id === actor.rows[0].id) throw new Error('The actor cannot change their own administrator role.')
    if (target.rows[0].existing_role === 'super_admin') throw new Error('This tool cannot change or revoke a super_admin.')

    if (action === 'grant') {
      await client.query(
        `INSERT INTO admin_memberships(user_id, role, is_active, read_only, granted_by, granted_at, revoked_at)
         VALUES ($1, $2, true, $3, $4, now(), NULL)
         ON CONFLICT (user_id) DO UPDATE SET
           role = EXCLUDED.role, is_active = true, read_only = EXCLUDED.read_only,
           granted_by = EXCLUDED.granted_by, granted_at = now(), revoked_at = NULL`,
        [target.rows[0].id, role, readOnly, actor.rows[0].id],
      )
    } else {
      const current = await client.query(
        `SELECT role FROM admin_memberships WHERE user_id = $1 AND is_active = true FOR UPDATE`,
        [target.rows[0].id],
      )
      if (!current.rowCount || current.rows[0].role !== role) {
        throw new Error('The target does not have the requested active role.')
      }
      await client.query(
        `UPDATE admin_memberships SET is_active = false, revoked_at = now(), granted_by = $2
         WHERE user_id = $1`,
        [target.rows[0].id, actor.rows[0].id],
      )
    }

    await client.query(`DELETE FROM session WHERE "userId" = $1`, [target.rows[0].id])
    await client.query(
      `INSERT INTO admin_activity_logs(actor_user_id, action_type, target_user_id, details)
       VALUES ($1, $2, $3, $4::jsonb)`,
      [
        actor.rows[0].id,
        action === 'grant' ? 'administrator_role_assigned' : 'administrator_role_revoked',
        target.rows[0].id,
        JSON.stringify({ role, read_only: readOnly, reason, target_sessions_revoked: true }),
      ],
    )
    await client.query('COMMIT')
    console.info(`${action === 'grant' ? 'Granted' : 'Revoked'} ${role} for ${targetEmail}.`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

manageAdminRole().catch((error: unknown) => {
  console.error('Administrator role management failed:', error)
  process.exitCode = 1
})
