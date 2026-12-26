const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, '') ?? ''
const authUrl = process.env.BETTER_AUTH_URL?.trim().replace(/\/+$/, '') ?? ''
const smtpHost = process.env.SMTP_HOST?.trim() ?? ''
const smtpUser = process.env.SMTP_USER?.trim() ?? ''
const smtpPassword = process.env.SMTP_PASSWORD ?? ''
const smtpFrom = process.env.SMTP_FROM?.trim() ?? ''

export const environment = {
  appUrl,
  authUrl,
  databaseUrl: process.env.DATABASE_URL?.trim() ?? '',
  betterAuthSecret: process.env.BETTER_AUTH_SECRET ?? '',
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number.parseInt(process.env.PORT ?? (process.env.NODE_ENV === 'production' ? '10000' : '5173'), 10),
  smtpHost,
  smtpPort: Number.parseInt(process.env.SMTP_PORT ?? '587', 10),
  smtpUser,
  smtpPassword,
  smtpFrom,
  kycEncryptionKey: process.env.KYC_ENCRYPTION_KEY ?? '',
  production: process.env.NODE_ENV === 'production',
  paymentsEnabled: false,
  launchApprovalConfirmed:
    process.env.LAUNCH_APPROVAL_CONFIRMED === 'true'
    && process.env.PAYMENT_APPROVALS_CONFIRMED === 'true'
    && process.env.REGULATORY_AUTHORIZATION_CONFIRMED === 'true'
    && process.env.LEGAL_DOCS_PUBLISHED === 'true'
    && process.env.KYC_AML_OPERATIONAL === 'true'
    && process.env.MONITORING_CONFIGURED === 'true'
    && process.env.BACKUP_RESTORE_TESTED === 'true'
    && process.env.INDEPENDENT_PENTEST_COMPLETED === 'true',
  independentPentestCompleted: process.env.INDEPENDENT_PENTEST_COMPLETED === 'true',
  paymentApprovalsConfirmed: process.env.PAYMENT_APPROVALS_CONFIRMED === 'true',
  regulatoryAuthorizationConfirmed: process.env.REGULATORY_AUTHORIZATION_CONFIRMED === 'true',
  kycAmlOperational: process.env.KYC_AML_OPERATIONAL === 'true',
  legalDocumentsPublished: process.env.LEGAL_DOCS_PUBLISHED === 'true',
  monitoringConfigured: process.env.MONITORING_CONFIGURED === 'true',
  backupRestoreTested: process.env.BACKUP_RESTORE_TESTED === 'true',
}

export const hasEmailTransport = Boolean(
  environment.smtpHost && environment.smtpFrom
  && environment.smtpPort > 0
  && environment.smtpUser && environment.smtpPassword,
)

export function isBackendConfigured() {
  return Boolean(
    environment.databaseUrl
    && environment.betterAuthSecret.length >= 32
    && environment.appUrl
    && environment.authUrl
    && hasEmailTransport,
  )
}
