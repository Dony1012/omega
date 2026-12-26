import { describe, expect, it } from 'vitest'
import { evaluateLaunchGate } from './launchGate.js'

const complete = {
  databaseAvailable: true,
  migrationsApplied: true,
  backendConfigured: true,
  independentPentestCompleted: true,
  paymentApprovalsConfirmed: true,
  regulatoryAuthorizationConfirmed: true,
  kycAmlOperational: true,
  legalDocumentsPublished: true,
  monitoringConfigured: true,
  backupRestoreTested: true,
  paymentsEnabled: true,
}

describe('production launch gate', () => {
  it('allows live payments only after every launch requirement is complete', () => {
    expect(evaluateLaunchGate(complete).livePaymentsAllowed).toBe(true)
  })

  it('fails closed when a critical external approval or test is missing', () => {
    const result = evaluateLaunchGate({
      ...complete,
      independentPentestCompleted: false,
      paymentsEnabled: false,
    })
    expect(result.readyForTechnicalLaunch).toBe(false)
    expect(result.livePaymentsAllowed).toBe(false)
    expect(result.failedChecks).toContain('Independent penetration test not completed')
  })
})
