import { pool } from '../server/db/pool.js'
import { environment, isBackendConfigured } from '../server/env.js'
import { evaluateLaunchGate } from '../server/launchGate.js'

if (!pool) {
  console.error('Preflight failed: DATABASE_URL is required.')
  process.exitCode = 1
} else {
  try {
    await pool.query('SELECT 1')
    const migration = await pool.query(
      `SELECT count(*)::int AS applied FROM schema_migrations
       WHERE version IN ('0001_render_backend.sql', '0002_stage6_security_compliance.sql', '0003_stage7_launch_controls.sql', '0004_packages_and_referrals.sql')`,
    )
    const migrationsApplied = Number(migration.rows[0].applied) === 4
    const gate = evaluateLaunchGate({
      databaseAvailable: true,
      migrationsApplied,
      backendConfigured: isBackendConfigured(),
      independentPentestCompleted: environment.independentPentestCompleted,
      paymentApprovalsConfirmed: environment.paymentApprovalsConfirmed,
      regulatoryAuthorizationConfirmed: environment.regulatoryAuthorizationConfirmed,
      kycAmlOperational: environment.kycAmlOperational,
      legalDocumentsPublished: environment.legalDocumentsPublished,
      monitoringConfigured: environment.monitoringConfigured,
      backupRestoreTested: environment.backupRestoreTested,
      paymentsEnabled: false,
    })
    console.info(JSON.stringify({
      environment: environment.nodeEnv,
      databaseAvailable: true,
      migrationsApplied,
      paymentsEnabled: false,
      ...gate,
    }, null, 2))
    if (!gate.readyForTechnicalLaunch) process.exitCode = 2
  } catch (error) {
    console.error('Preflight failed:', error)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}
