import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { pool } from '../db/pool.js'
import { runComplianceMonitoring } from './compliance.js'

async function notifyMaturityReminders(client: PoolClient) {
  const reminders = await client.query(
    `INSERT INTO investment_notification_events(investment_id, event_type)
     SELECT i.id,
       CASE WHEN i.maturity_at <= now() + interval '1 day'
         THEN 'maturity_1_day' ELSE 'maturity_7_day' END
     FROM investment_records i
     WHERE i.status = 'active'
       AND i.maturity_at > now()
       AND i.maturity_at <= now() + interval '7 days'
       AND NOT EXISTS (
         SELECT 1 FROM investment_notification_events e
         WHERE e.investment_id = i.id
           AND e.event_type = CASE WHEN i.maturity_at <= now() + interval '1 day'
             THEN 'maturity_1_day' ELSE 'maturity_7_day' END
       )
     ON CONFLICT (investment_id, event_type) DO NOTHING
     RETURNING investment_id, event_type`,
  )

  for (const reminder of reminders.rows) {
    const investment = await client.query(
      `SELECT user_id, opportunity_name, maturity_at
       FROM investment_records WHERE id = $1`,
      [reminder.investment_id],
    )
    if (!investment.rowCount) continue
    const days = reminder.event_type === 'maturity_1_day' ? '1 day' : '7 days'
    await client.query(
      `INSERT INTO user_notifications(user_id, title, message, notification_type)
       VALUES ($1, $2, $3, $4)`,
      [
        investment.rows[0].user_id,
        `Investment maturity in ${days}`,
        `${investment.rows[0].opportunity_name} is scheduled to mature at ${new Date(investment.rows[0].maturity_at).toISOString()}.`,
        reminder.event_type,
      ],
    )
  }
}

async function releaseOneMaturedInvestment() {
  if (!pool) throw new Error('DATABASE_URL is required for the financial worker.')
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const due = await client.query(
      `SELECT id, user_id, opportunity_name, principal, currency
       FROM investment_records
       WHERE status = 'active' AND maturity_at <= now()
       ORDER BY maturity_at, id
       LIMIT 1 FOR UPDATE SKIP LOCKED`,
    )
    if (!due.rowCount) {
      await client.query('COMMIT')
      return false
    }

    const investment = due.rows[0]
    const accounts = await client.query(
      `SELECT id, account_type
       FROM ledger_accounts
       WHERE owner_user_id = $1 AND currency = $2
         AND account_type IN ('available', 'invested')
       ORDER BY id FOR UPDATE`,
      [investment.user_id, investment.currency],
    )
    const available = accounts.rows.find((row) => row.account_type === 'available')
    const invested = accounts.rows.find((row) => row.account_type === 'invested')
    if (!available || !invested) {
      throw new Error(`Investment ${investment.id} has no matching customer ledger accounts.`)
    }

    const ledgerId = randomUUID()
    const reference = `MAT-${investment.id}`
    await client.query(
      `INSERT INTO ledger_transactions(id, reference, idempotency_key, description, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [ledgerId, reference, `investment-maturity:${investment.id}`, `Release matured principal for ${investment.opportunity_name}`],
    )
    await client.query(
      `INSERT INTO ledger_entries(ledger_transaction_id, ledger_account_id, direction, amount, currency)
       VALUES ($1, $2, 'debit', $3, $4), ($1, $5, 'credit', $3, $4)`,
      [ledgerId, invested.id, investment.principal, investment.currency, available.id],
    )
    await client.query(`UPDATE ledger_transactions SET status = 'posted' WHERE id = $1`, [ledgerId])
    await client.query(
      `UPDATE investment_records SET status = 'matured' WHERE id = $1 AND status = 'active'`,
      [investment.id],
    )
    await client.query(
      `INSERT INTO transaction_records(user_id, reference, transaction_type, amount, currency, status, description)
       VALUES ($1, $2, 'investment_maturity', $3, $4, 'completed', $5)`,
      [investment.user_id, reference, investment.principal, investment.currency, `Principal released for ${investment.opportunity_name}`],
    )
    await client.query(
      `INSERT INTO investment_notification_events(investment_id, event_type)
       VALUES ($1, 'matured') ON CONFLICT (investment_id, event_type) DO NOTHING`,
      [investment.id],
    )
    await client.query(
      `INSERT INTO user_notifications(user_id, title, message, notification_type)
       VALUES ($1, 'Investment matured', $2, 'investment_matured')`,
      [investment.user_id, `${investment.opportunity_name} matured. Verified principal is now available in your ledger balance.`],
    )
    await client.query('COMMIT')
    return true
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function runFinancialJob() {
  if (!pool) throw new Error('DATABASE_URL is required for the financial worker.')
  const migration = await pool.query(
    `SELECT count(*)::int AS applied FROM schema_migrations
     WHERE version IN ('0001_render_backend.sql', '0002_stage6_security_compliance.sql', '0003_stage7_launch_controls.sql', '0004_packages_and_referrals.sql')`,
  )
  if (Number(migration.rows[0].applied) !== 4) throw new Error('Run npm run db:migrate before running financial jobs.')
  const job = await pool.query(
    `INSERT INTO financial_job_runs(job_name, status)
     VALUES ('investment-maturity-and-reminders', 'started') RETURNING id`,
  )
  const jobId = job.rows[0].id as string
  let released = 0
  try {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await notifyMaturityReminders(client)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }

    while (await releaseOneMaturedInvestment()) released += 1
    const compliance = await runComplianceMonitoring()
    const result = { matured_investments_released: released, compliance }
    await pool.query(
      `UPDATE financial_job_runs SET status = 'completed', finished_at = now(), result = $2::jsonb WHERE id = $1`,
      [jobId, JSON.stringify(result)],
    )
    console.info('Financial job completed:', result)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown financial job failure.'
    await pool.query(
      `UPDATE financial_job_runs SET status = 'failed', finished_at = now(), failure_reason = $2 WHERE id = $1`,
      [jobId, reason],
    )
    throw error
  }
}

runFinancialJob().catch((error: unknown) => {
  console.error('Financial job failed:', error)
  process.exitCode = 1
}).finally(async () => {
  await pool?.end()
})
