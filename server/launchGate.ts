export type LaunchGateInput = {
  databaseAvailable: boolean
  migrationsApplied: boolean
  backendConfigured: boolean
  independentPentestCompleted: boolean
  paymentApprovalsConfirmed: boolean
  regulatoryAuthorizationConfirmed: boolean
  kycAmlOperational: boolean
  legalDocumentsPublished: boolean
  monitoringConfigured: boolean
  backupRestoreTested: boolean
  paymentsEnabled: boolean
}

export function evaluateLaunchGate(input: LaunchGateInput) {
  const failedChecks = [
    !input.databaseAvailable && 'Database unavailable',
    !input.migrationsApplied && 'Required migrations not applied',
    !input.backendConfigured && 'Backend configuration incomplete',
    !input.independentPentestCompleted && 'Independent penetration test not completed',
    !input.paymentApprovalsConfirmed && 'Payment provider approvals not confirmed',
    !input.regulatoryAuthorizationConfirmed && 'Regulatory authorization not confirmed',
    !input.kycAmlOperational && 'KYC and AML procedures not operational',
    !input.legalDocumentsPublished && 'Legal documents not published',
    !input.monitoringConfigured && 'Production monitoring not configured',
    !input.backupRestoreTested && 'Backup restoration not tested',
  ].filter((check): check is string => Boolean(check))

  return {
    readyForTechnicalLaunch: failedChecks.length === 0,
    livePaymentsAllowed: input.paymentsEnabled
      && failedChecks.length === 0
      && input.paymentApprovalsConfirmed
      && input.regulatoryAuthorizationConfirmed,
    failedChecks,
  }
}
