import { pool } from '../db/pool.js'
import { environment } from '../env.js'
import { privateFingerprint } from '../privateData.js'

function configuredThreshold(name: string, fallback: number) {
  const value = process.env[name]
  if (value === undefined || value === '') return fallback
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 10000) {
    throw new Error(`${name} must be a whole number between 1 and 10000.`)
  }
  return Number(value)
}

const failedPaymentThreshold = configuredThreshold('AML_FAILED_PAYMENT_THRESHOLD', 3)
const withdrawalVelocityThreshold = configuredThreshold('AML_WITHDRAWAL_VELOCITY_THRESHOLD', 5)
const loginFailureThreshold = configuredThreshold('SECURITY_LOGIN_FAILURE_THRESHOLD', 8)
const profileChangeThreshold = configuredThreshold('SECURITY_PROFILE_CHANGE_THRESHOLD', 3)
const sharedNetworkAccountThreshold = configuredThreshold('FRAUD_SHARED_NETWORK_ACCOUNT_THRESHOLD', 4)

interface RiskSignal {
  fingerprint: string
  subjectUserId: string | null
  alertType: string
  caseType: string
  severity: string
  summary: string
  evidence: Record<string, unknown>
}

async function createRiskCase(signal: RiskSignal) {
  if (!pool) throw new Error('DATABASE_URL is required for compliance monitoring.')
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const alert = await client.query(
      `INSERT INTO risk_alerts(fingerprint, subject_user_id, alert_type, severity, summary, evidence)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (fingerprint) DO NOTHING RETURNING id`,
      [
        signal.fingerprint,
        signal.subjectUserId,
        signal.alertType,
        signal.severity,
        signal.summary,
        JSON.stringify(signal.evidence),
      ],
    )
    if (alert.rowCount) {
      await client.query(
        `INSERT INTO compliance_cases(case_type, subject_user_id, risk_alert_id, severity, summary, evidence)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          signal.caseType,
          signal.subjectUserId,
          alert.rows[0].id,
          signal.severity,
          signal.summary,
          JSON.stringify(signal.evidence),
        ],
      )
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function runComplianceMonitoring() {
  if (!pool) throw new Error('DATABASE_URL is required for compliance monitoring.')
  if (environment.betterAuthSecret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET must be configured for secure compliance fingerprints.')
  }
  const failedPayments = await pool.query(
    `SELECT user_id, count(*)::int AS event_count
     FROM (
       SELECT user_id FROM deposit_records WHERE status = 'failed' AND created_at > now() - interval '24 hours'
       UNION ALL
       SELECT user_id FROM withdrawal_records WHERE status = 'failed' AND created_at > now() - interval '24 hours'
     ) events
     GROUP BY user_id HAVING count(*) >= $1`,
    [failedPaymentThreshold],
  )
  for (const row of failedPayments.rows) {
    await createRiskCase({
      fingerprint: `failed-payments:${row.user_id}:${new Date().toISOString().slice(0, 10)}`,
      subjectUserId: row.user_id,
      alertType: 'repeated_failed_payments',
      caseType: 'aml',
      severity: 'medium',
      summary: 'Multiple failed payment attempts in a rolling 24-hour window require human review.',
      evidence: { failed_attempts_24h: Number(row.event_count) },
    })
  }

  const withdrawalVelocity = await pool.query(
    `SELECT user_id, count(*)::int AS event_count
     FROM withdrawal_records
     WHERE created_at > now() - interval '24 hours' AND status <> 'cancelled'
     GROUP BY user_id HAVING count(*) >= $1`,
    [withdrawalVelocityThreshold],
  )
  for (const row of withdrawalVelocity.rows) {
    await createRiskCase({
      fingerprint: `withdrawal-velocity:${row.user_id}:${new Date().toISOString().slice(0, 10)}`,
      subjectUserId: row.user_id,
      alertType: 'withdrawal_velocity',
      caseType: 'aml',
      severity: 'high',
      summary: 'Unusually frequent withdrawal requests in a rolling 24-hour window require human review.',
      evidence: { withdrawal_requests_24h: Number(row.event_count) },
    })
  }

  const repeatedLoginFailures = await pool.query(
    `SELECT ip_fingerprint, count(*)::int AS event_count
     FROM auth_security_events
     WHERE event_type = 'login_failure' AND created_at > now() - interval '15 minutes'
       AND ip_fingerprint IS NOT NULL
     GROUP BY ip_fingerprint HAVING count(*) >= $1`,
    [loginFailureThreshold],
  )
  for (const row of repeatedLoginFailures.rows) {
    await createRiskCase({
      fingerprint: `login-failures:${row.ip_fingerprint}:${Math.floor(Date.now() / (15 * 60 * 1000))}`,
      subjectUserId: null,
      alertType: 'repeated_login_failures',
      caseType: 'account_security',
      severity: 'high',
      summary: 'Repeated unsuccessful login attempts from one network fingerprint require human review.',
      evidence: { attempts_15m: Number(row.event_count), ip_fingerprint: row.ip_fingerprint },
    })
  }

  const sharedNetworkAccounts = await pool.query(
    `SELECT ip_fingerprint, count(DISTINCT user_id)::int AS account_count
     FROM auth_security_events
     WHERE event_type = 'login_success' AND created_at > now() - interval '7 days'
       AND ip_fingerprint IS NOT NULL AND user_id IS NOT NULL
     GROUP BY ip_fingerprint HAVING count(DISTINCT user_id) >= $1`,
    [sharedNetworkAccountThreshold],
  )
  for (const row of sharedNetworkAccounts.rows) {
    await createRiskCase({
      fingerprint: `shared-network:${row.ip_fingerprint}:${new Date().toISOString().slice(0, 10)}`,
      subjectUserId: null,
      alertType: 'shared_network_accounts',
      caseType: 'fraud',
      severity: 'medium',
      summary: 'Several accounts share a network fingerprint within seven days; human review is required to distinguish shared networks from coordinated activity.',
      evidence: {
        network_fingerprint: row.ip_fingerprint,
        account_count_7d: Number(row.account_count),
      },
    })
  }

  const profileChanges = await pool.query(
    `SELECT user_id, count(*)::int AS event_count
     FROM security_events
     WHERE event_type = 'profile_updated' AND created_at > now() - interval '24 hours'
     GROUP BY user_id HAVING count(*) >= $1`,
    [profileChangeThreshold],
  )
  for (const row of profileChanges.rows) {
    await createRiskCase({
      fingerprint: `profile-changes:${row.user_id}:${new Date().toISOString().slice(0, 10)}`,
      subjectUserId: row.user_id,
      alertType: 'account_detail_change',
      caseType: 'fraud',
      severity: 'medium',
      summary: 'Repeated account contact-detail changes require human review.',
      evidence: { profile_changes_24h: Number(row.event_count) },
    })
  }

  const duplicateReferences = await pool.query(
    `SELECT provider_reference, min(user_id) AS user_id, count(*)::int AS event_count
     FROM (
       SELECT provider_reference, user_id FROM deposit_records WHERE provider_reference IS NOT NULL
       UNION ALL
       SELECT provider_reference, user_id FROM withdrawal_records WHERE provider_reference IS NOT NULL
     ) refs
     GROUP BY provider_reference HAVING count(*) > 1`,
  )
  for (const row of duplicateReferences.rows) {
    await createRiskCase({
      fingerprint: `duplicate-reference:${privateFingerprint(row.provider_reference, environment.betterAuthSecret)}`,
      subjectUserId: row.user_id,
      alertType: 'duplicate_transaction_reference',
      caseType: 'fraud',
      severity: 'high',
      summary: 'A payment reference appears more than once across transaction records.',
      evidence: {
        reference_fingerprint: privateFingerprint(row.provider_reference, environment.betterAuthSecret),
        record_count: Number(row.event_count),
      },
    })
  }

  await pool.query(`DELETE FROM api_rate_limits WHERE updated_at < now() - interval '24 hours'`)
  return {
    failed_payment_subjects: failedPayments.rowCount ?? 0,
    withdrawal_velocity_subjects: withdrawalVelocity.rowCount ?? 0,
    repeated_login_networks: repeatedLoginFailures.rowCount ?? 0,
    shared_network_fingerprints: sharedNetworkAccounts.rowCount ?? 0,
    profile_change_subjects: profileChanges.rowCount ?? 0,
    duplicate_references: duplicateReferences.rowCount ?? 0,
  }
}
