import { randomUUID } from 'node:crypto'
import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import { fromNodeHeaders } from 'better-auth/node'
import type { PoolClient } from 'pg'
import { auth } from './auth.js'
import { pool } from './db/pool.js'
import { environment, isBackendConfigured } from './env.js'
import { canAdminWrite, hasAdminPermission, isAdminMfaSessionValid, type AdminPermission } from './security.js'
import { evaluateLaunchGate } from './launchGate.js'
import {
  decryptPrivateData, detectDocumentMime, encryptPrivateData, parseEncryptionKey, privateFingerprint, sha256,
} from './privateData.js'
import { canReviewReferral } from './referralRegistration.js'
import { canRequestRewardClaim, nextRewardClaimStatus } from './referralRewards.js'

type AppUser = {
  id: string
  email: string
  sessionId: string
  sessionCreatedAt: Date
  role?: string
  readOnly?: boolean
}

const paymentDisabledMessage = 'Payment processing is disabled until approved providers, credentials, liquidity checks, and server-side verification are configured.'
let migrationsReady = false

export function areMigrationsReady() {
  return migrationsReady
}

export function setMigrationsReady(ready: boolean) {
  migrationsReady = ready
}

function fail(res: Response, status: number, message: string) {
  res.status(status).json({ error: message })
}

function backendReady(res: Response) {
  if (!pool || !auth || !isBackendConfigured() || !migrationsReady) {
    fail(res, 503, 'The Render authentication and database service is not fully configured.')
    return false
  }
  return true
}

function objectBody(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

async function sessionUser(req: Request): Promise<AppUser | null> {
  if (!auth) return null
  const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  if (!result?.user) return null
  return {
    id: result.user.id,
    email: result.user.email,
    sessionId: result.session.id,
    sessionCreatedAt: result.session.createdAt,
  }
}

async function consumeApiLimit(req: Request, res: Response, scope: string, maximum: number, windowSeconds: number) {
  if (!pool) return false
  const identifier = req.ip || req.socket.remoteAddress || 'unknown'
  const fingerprint = privateFingerprint(`${scope}:${identifier}`, environment.betterAuthSecret)
  const result = await pool.query(
    `INSERT INTO api_rate_limits(key_fingerprint, window_started_at, request_count)
     VALUES ($1, now(), 1)
     ON CONFLICT (key_fingerprint) DO UPDATE SET
       request_count = CASE
         WHEN api_rate_limits.window_started_at <= now() - ($2 * interval '1 second') THEN 1
         ELSE api_rate_limits.request_count + 1
       END,
       window_started_at = CASE
         WHEN api_rate_limits.window_started_at <= now() - ($2 * interval '1 second') THEN now()
         ELSE api_rate_limits.window_started_at
       END,
       updated_at = now()
     RETURNING request_count`,
    [fingerprint, windowSeconds],
  )
  if (Number(result.rows[0].request_count) > maximum) {
    res.setHeader('Retry-After', String(windowSeconds))
    fail(res, 429, 'Too many requests. Wait before trying again.')
    return false
  }
  return true
}

function requireSameOrigin(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next()
    return
  }
  const origin = req.get('origin')
  if (!origin) {
    fail(res, 403, 'A same-origin request is required for this operation.')
    return
  }
  try {
    if (new URL(origin).origin !== new URL(environment.appUrl).origin) {
      fail(res, 403, 'The request origin is not trusted.')
      return
    }
  } catch {
    fail(res, 403, 'The request origin is not trusted.')
    return
  }
  next()
}

async function requireCustomer(req: Request, res: Response): Promise<AppUser | null> {
  if (!backendReady(res)) return null
  if (!await consumeApiLimit(req, res, 'customer-api', 120, 60)) return null
  const user = await sessionUser(req)
  if (!user) {
    fail(res, 401, 'Sign in is required.')
    return null
  }
  const profile = await pool!.query(
    `SELECT account_status, email_verified FROM profiles WHERE id = $1`,
    [user.id],
  )
  if (!profile.rowCount || !profile.rows[0].email_verified) {
    fail(res, 403, 'Verify your email address before accessing account data.')
    return null
  }
  if (profile.rows[0].account_status !== 'active') {
    fail(res, 403, 'This account is restricted. Contact support for the recorded account status.')
    return null
  }
  return user
}

async function requireAdmin(
  req: Request,
  res: Response,
  permission: AdminPermission,
  write = false,
): Promise<AppUser | null> {
  if (!backendReady(res)) return null
  if (!await consumeApiLimit(req, res, `admin-api:${permission}`, 180, 60)) return null
  const user = await sessionUser(req)
  if (!user) {
    fail(res, 401, 'Administrator sign in is required.')
    return null
  }
  const result = await pool!.query(
    `SELECT m.role, m.read_only, u."emailVerified", u."twoFactorEnabled", p.account_status,
       (tf.session_id IS NOT NULL AND tf.verified_at > now() - interval '8 hours') AS two_factor_verified
     FROM admin_memberships m
     JOIN "user" u ON u.id = m.user_id
     JOIN profiles p ON p.id = m.user_id
     LEFT JOIN admin_two_factor_sessions tf ON tf.session_id = $2 AND tf.user_id = m.user_id
     WHERE m.user_id = $1 AND m.is_active = true`,
    [user.id, user.sessionId],
  )
  const membership = result.rows[0]
  if (!membership || !membership.emailVerified
    || !hasAdminPermission(membership.role, permission)) {
    fail(res, 403, 'An active administrator role with permission for this operation is required.')
    return null
  }
  if (membership.account_status !== 'active') {
    fail(res, 403, 'The administrator account is not active.')
    return null
  }
  if (!isAdminMfaSessionValid(
    membership.twoFactorEnabled,
    membership.two_factor_verified,
    user.sessionCreatedAt,
  )) {
    fail(res, 403, 'Administrator access requires a current, verified two-factor session.')
    return null
  }
  if (write && !canAdminWrite(membership.role, permission, membership.read_only)) {
    fail(res, 403, 'This administrator role is read-only for this operation.')
    return null
  }
  return { ...user, role: membership.role, readOnly: membership.read_only }
}

async function auditAdmin(
  client: PoolClient,
  actorId: string,
  action: string,
  targetUserId: string | null,
  details: Record<string, unknown>,
) {
  await client.query(
    `INSERT INTO admin_activity_logs(actor_user_id, action_type, target_user_id, details)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [actorId, action, targetUserId, JSON.stringify(details)],
  )
}

async function auditAdminRead(actorId: string, action: string, targetUserId: string | null, details: Record<string, unknown> = {}) {
  await pool!.query(
    `INSERT INTO admin_activity_logs(actor_user_id, action_type, target_user_id, details)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [actorId, action, targetUserId, JSON.stringify(details)],
  )
}

function numberColumns(rows: Record<string, unknown>[], columns: string[]) {
  return rows.map((row) => Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      columns.includes(key) && value !== null ? Number(value) : value,
    ]),
  ))
}

function getKycEncryptionKey(res: Response) {
  const key = parseEncryptionKey(environment.kycEncryptionKey)
  if (!key) {
    fail(res, 503, 'Identity verification is unavailable until the server-side KYC encryption key is configured.')
    return null
  }
  return key
}

function validDateOfBirth(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  const now = new Date()
  const earliest = new Date(Date.UTC(now.getUTCFullYear() - 120, now.getUTCMonth(), now.getUTCDate()))
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    && date <= now && date >= earliest
}

export function registerApi(app: Express) {
  app.use('/api', requireSameOrigin)

  app.get('/api/health', async (_req, res) => {
    let databaseAvailable = false
    let migrationsApplied = false
    if (pool) {
      try {
        await pool.query('SELECT 1')
        databaseAvailable = true
      } catch {
        databaseAvailable = false
      }
      if (databaseAvailable) {
        try {
          const migration = await pool.query(
            `SELECT count(*)::int AS applied FROM schema_migrations
             WHERE version IN ('0001_render_backend.sql', '0002_stage6_security_compliance.sql', '0003_stage7_launch_controls.sql', '0004_packages_and_referrals.sql')`,
          )
          migrationsApplied = Number(migration.rows[0].applied) === 4
          setMigrationsReady(migrationsApplied)
        } catch {
          migrationsApplied = false
          setMigrationsReady(false)
        }
      }
    }
    res.json({
      configured: isBackendConfigured() && Boolean(auth) && databaseAvailable && migrationsApplied,
      databaseAvailable,
      migrationsApplied,
      paymentsEnabled: false,
      launchGate: evaluateLaunchGate({
        databaseAvailable,
        migrationsApplied,
        backendConfigured: isBackendConfigured() && Boolean(auth),
        independentPentestCompleted: environment.independentPentestCompleted,
        paymentApprovalsConfirmed: environment.paymentApprovalsConfirmed,
        regulatoryAuthorizationConfirmed: environment.regulatoryAuthorizationConfirmed,
        kycAmlOperational: environment.kycAmlOperational,
        legalDocumentsPublished: environment.legalDocumentsPublished,
        monitoringConfigured: environment.monitoringConfigured,
        backupRestoreTested: environment.backupRestoreTested,
        paymentsEnabled: false,
      }),
    })
  })

  app.get('/api/security/status', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const result = await pool!.query(
        `SELECT "twoFactorEnabled" AS two_factor_enabled FROM "user" WHERE id = $1`,
        [user.id],
      )
      res.json({ twoFactorEnabled: result.rows[0]?.two_factor_enabled === true })
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/security/sessions', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const result = await pool!.query(
        `SELECT id, "createdAt" AS created_at, "updatedAt" AS updated_at,
           "expiresAt" AS expires_at, "ipAddress" AS ip_address, "userAgent" AS user_agent
         FROM session WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 50`,
        [user.id],
      )
      res.json(result.rows.map((row) => ({
        ...row,
        current: row.id === user.sessionId,
        networkFingerprint: row.ip_address
          ? privateFingerprint(row.ip_address, environment.betterAuthSecret).slice(0, 12)
          : null,
        ip_address: undefined,
      })))
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/security/sessions/revoke-others', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const result = await pool!.query(
        `DELETE FROM session WHERE "userId" = $1 AND id <> $2`,
        [user.id, user.sessionId],
      )
      await pool!.query(
        `INSERT INTO security_events(user_id, event_type, details)
         VALUES ($1, 'sessions_revoked', 'Customer revoked other active sessions.')`,
        [user.id],
      )
      res.json({ revoked: result.rowCount ?? 0 })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/security/sessions/revoke-all', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const client = await pool!.connect()
      try {
        await client.query('BEGIN')
        const result = await client.query(`DELETE FROM session WHERE "userId" = $1`, [user.id])
        await client.query(
          `INSERT INTO auth_security_events(user_id, event_type, successful)
           VALUES ($1, 'sessions_revoked', true)`,
          [user.id],
        )
        await client.query(
          `INSERT INTO security_events(user_id, event_type, details)
           VALUES ($1, 'sessions_revoked', 'Customer revoked all active sessions.')`,
          [user.id],
        )
        await client.query('COMMIT')
        res.clearCookie('better-auth.session_token', { path: '/', httpOnly: true, secure: environment.production, sameSite: 'lax' })
        res.clearCookie('__Secure-better-auth.session_token', { path: '/', httpOnly: true, secure: true, sameSite: 'lax' })
        res.json({ revoked: result.rowCount ?? 0 })
      } catch (error) {
        await client.query('ROLLBACK')
        next(error)
      } finally {
        client.release()
      }
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/kyc/status', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const application = await pool!.query(
        `SELECT id, status, submitted_at, reviewed_at, review_reason, legal_data_ciphertext
         FROM kyc_applications WHERE user_id = $1`,
        [user.id],
      )
      if (!application.rowCount) {
        res.json({ application: null, documents: [], encryptionConfigured: Boolean(parseEncryptionKey(environment.kycEncryptionKey)) })
        return
      }
      const documents = await pool!.query(
        `SELECT id, document_type, content_type, byte_length, uploaded_at
         FROM kyc_documents WHERE application_id = $1 ORDER BY uploaded_at DESC`,
        [application.rows[0].id],
      )
      res.json({
        application: {
          ...application.rows[0],
          legal_data: parseEncryptionKey(environment.kycEncryptionKey)
            ? JSON.parse(decryptPrivateData(application.rows[0].legal_data_ciphertext, parseEncryptionKey(environment.kycEncryptionKey)!).toString('utf8'))
            : null,
          legal_data_ciphertext: undefined,
        },
        documents: documents.rows,
        encryptionConfigured: Boolean(parseEncryptionKey(environment.kycEncryptionKey)),
      })
    } catch (error) {
      next(error)
    }
  })

  app.put('/api/kyc/application', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const key = getKycEncryptionKey(res)
      if (!key) return
      const body = objectBody(req.body)
      const legalName = typeof body?.legalName === 'string' ? body.legalName.trim() : ''
      const dateOfBirth = body?.dateOfBirth
      const governmentIdType = typeof body?.governmentIdType === 'string' ? body.governmentIdType.trim() : ''
      const addressLine1 = typeof body?.addressLine1 === 'string' ? body.addressLine1.trim() : ''
      const addressLine2 = typeof body?.addressLine2 === 'string' ? body.addressLine2.trim() : ''
      const city = typeof body?.city === 'string' ? body.city.trim() : ''
      const region = typeof body?.region === 'string' ? body.region.trim() : ''
      const postalCode = typeof body?.postalCode === 'string' ? body.postalCode.trim() : ''
      const country = typeof body?.country === 'string' ? body.country.trim().toUpperCase() : ''
      const additionalInformation = typeof body?.additionalInformation === 'string'
        ? body.additionalInformation.trim()
        : ''
      if (legalName.length < 2 || legalName.length > 150 || !validDateOfBirth(dateOfBirth)
        || !['passport', 'national_id', 'drivers_license', 'other'].includes(governmentIdType)
        || addressLine1.length < 3 || addressLine1.length > 200 || addressLine2.length > 200
        || city.length < 2 || city.length > 100 || region.length > 100 || postalCode.length > 32
        || !/^[A-Z]{2}$/.test(country) || additionalInformation.length > 2000) {
        fail(res, 400, 'Enter a valid legal name, date of birth, government ID type, and residential address.')
        return
      }
      const encrypted = encryptPrivateData(Buffer.from(JSON.stringify({
        legalName,
        dateOfBirth,
        governmentIdType,
        address: { addressLine1, addressLine2, city, region, postalCode, country },
        additionalInformation,
      }), 'utf8'), key)
      const client = await pool!.connect()
      try {
        await client.query('BEGIN')
        const existing = await client.query(
          `SELECT id, status FROM kyc_applications WHERE user_id = $1 FOR UPDATE`,
          [user.id],
        )
        if (existing.rowCount && !['draft', 'additional_info_required', 'rejected'].includes(existing.rows[0].status)) {
          await client.query('ROLLBACK')
          fail(res, 409, 'This application is already under review or verified and cannot be edited.')
          return
        }
        const application = existing.rowCount
          ? await client.query(
            `UPDATE kyc_applications
             SET status = 'draft', legal_data_ciphertext = $2, submitted_at = NULL,
               reviewed_by = NULL, reviewed_at = NULL, review_reason = NULL, updated_at = now()
             WHERE id = $1 RETURNING id, status`,
            [existing.rows[0].id, encrypted],
          )
          : await client.query(
            `INSERT INTO kyc_applications(user_id, legal_data_ciphertext)
             VALUES ($1, $2) RETURNING id, status`,
            [user.id, encrypted],
          )
        await client.query(
          `INSERT INTO security_events(user_id, event_type, details)
           VALUES ($1, 'kyc_information_saved', 'Encrypted identity information saved to the private KYC workflow.')`,
          [user.id],
        )
        await client.query('COMMIT')
        res.json({ application: application.rows[0] })
      } catch (error) {
        await client.query('ROLLBACK')
        next(error)
      } finally {
        client.release()
      }
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/kyc/documents', express.raw({ type: 'application/octet-stream', limit: '5mb' }), async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const key = getKycEncryptionKey(res)
      if (!key) return
      if (!Buffer.isBuffer(req.body) || req.body.length < 1 || req.body.length > 5 * 1024 * 1024) {
        fail(res, 400, 'Upload a supported identity document no larger than 5 MB.')
        return
      }
      const mimeType = detectDocumentMime(req.body)
      const claimedType = req.get('x-document-content-type')
      const documentType = req.get('x-document-type')
      if (!mimeType || mimeType !== claimedType
        || !['identity_front', 'identity_back', 'proof_of_address', 'additional'].includes(String(documentType))) {
        fail(res, 415, 'Only valid JPEG, PNG, or PDF identity documents are accepted.')
        return
      }
      if (!await consumeApiLimit(req, res, `kyc-upload:${user.id}`, 10, 60 * 60)) return
      const encrypted = encryptPrivateData(req.body, key)
      const client = await pool!.connect()
      try {
        await client.query('BEGIN')
        const application = await client.query(
          `SELECT id, status FROM kyc_applications WHERE user_id = $1 FOR UPDATE`,
          [user.id],
        )
        if (!application.rowCount || !['draft', 'additional_info_required', 'rejected'].includes(application.rows[0].status)) {
          await client.query('ROLLBACK')
          fail(res, 409, 'Save or update your identity application before uploading documents.')
          return
        }
        const total = await client.query(
          `SELECT count(*)::int AS count FROM kyc_documents WHERE application_id = $1`,
          [application.rows[0].id],
        )
        if (Number(total.rows[0].count) >= 10) {
          await client.query('ROLLBACK')
          fail(res, 409, 'The application has reached the 10-document upload limit.')
          return
        }
        const document = await client.query(
          `INSERT INTO kyc_documents(application_id, document_type, content_type, byte_length, sha256, encrypted_content)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, document_type, content_type, byte_length, uploaded_at`,
          [application.rows[0].id, documentType, mimeType, req.body.length, sha256(req.body), encrypted],
        )
        await client.query(
          `INSERT INTO security_events(user_id, event_type, details)
           VALUES ($1, 'kyc_document_uploaded', 'Encrypted identity document uploaded to the private KYC workflow.')`,
          [user.id],
        )
        await client.query('COMMIT')
        res.status(201).json(document.rows[0])
      } catch (error) {
        await client.query('ROLLBACK')
        next(error)
      } finally {
        client.release()
      }
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/kyc/submit', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const client = await pool!.connect()
      try {
        await client.query('BEGIN')
        const application = await client.query(
          `SELECT id, status FROM kyc_applications WHERE user_id = $1 FOR UPDATE`,
          [user.id],
        )
        if (!application.rowCount || !['draft', 'additional_info_required', 'rejected'].includes(application.rows[0].status)) {
          await client.query('ROLLBACK')
          fail(res, 409, 'There is no editable identity application to submit.')
          return
        }
        const documents = await client.query(
          `SELECT count(*)::int AS count FROM kyc_documents
           WHERE application_id = $1 AND document_type = 'identity_front'`,
          [application.rows[0].id],
        )
        if (Number(documents.rows[0].count) < 1) {
          await client.query('ROLLBACK')
          fail(res, 400, 'Upload the front of a government-issued identity document before submission.')
          return
        }
        await client.query(
          `UPDATE kyc_applications SET status = 'submitted', submitted_at = now(),
             reviewed_by = NULL, reviewed_at = NULL, review_reason = NULL, updated_at = now()
           WHERE id = $1`,
          [application.rows[0].id],
        )
        await client.query(
          `UPDATE profiles SET identity_verification_status = 'pending', updated_at = now() WHERE id = $1`,
          [user.id],
        )
        await client.query(
          `INSERT INTO kyc_review_history(application_id, actor_user_id, previous_status, next_status, reason)
           VALUES ($1, $2, $3, 'submitted', 'Customer submitted identity application.')`,
          [application.rows[0].id, user.id, application.rows[0].status],
        )
        const fingerprint = `kyc-review:${application.rows[0].id}:${randomUUID()}`
        const alert = await client.query(
          `INSERT INTO risk_alerts(fingerprint, subject_user_id, alert_type, severity, summary, evidence)
           VALUES ($1, $2, 'kyc_review', 'low', 'Identity application requires compliance review.', '{}'::jsonb)
           ON CONFLICT (fingerprint) DO NOTHING RETURNING id`,
          [fingerprint, user.id],
        )
        if (alert.rowCount) {
          await client.query(
            `INSERT INTO compliance_cases(case_type, subject_user_id, risk_alert_id, severity, summary, evidence, opened_by)
             VALUES ('kyc', $1, $2, 'low', 'Review submitted identity application.', $3::jsonb, $1)`,
            [user.id, alert.rows[0].id, JSON.stringify({ application_id: application.rows[0].id })],
          )
        }
        await client.query(
          `INSERT INTO security_events(user_id, event_type, details)
           VALUES ($1, 'kyc_application_submitted', 'Identity application submitted for human review.')`,
          [user.id],
        )
        await client.query('COMMIT')
        res.json({ status: 'submitted' })
      } catch (error) {
        await client.query('ROLLBACK')
        next(error)
      } finally {
        client.release()
      }
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/dashboard', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const [profile, balances, investments, deposits, withdrawals, transactions, notifications, referralCounts, plans, referralRewards, rewardClaims, now] = await Promise.all([
        pool!.query(`SELECT id, full_name, phone, referral_code, account_status, email_verified,
          identity_verification_status, created_at, updated_at FROM profiles WHERE id = $1`, [user.id]),
        pool!.query(`SELECT user_id, currency, available_balance, invested_balance, pending_withdrawal_balance,
          total_balance, total_earnings FROM customer_account_balances WHERE user_id = $1`, [user.id]),
        pool!.query(`SELECT id, user_id, plan_id, idempotency_key, opportunity_name, principal, currency, status,
          lock_days, activated_at, maturity_at, created_at FROM investment_records
          WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500`, [user.id]),
        pool!.query(`SELECT id, user_id, amount, currency, status, provider_reference, payment_provider,
          payment_asset_id, idempotency_key, provider_transaction_id, crypto_network, crypto_asset_code,
          crypto_transaction_hash, checkout_url, failure_reason, verified_at, created_at, updated_at
          FROM deposit_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500`, [user.id]),
        pool!.query(`SELECT id, user_id, amount, currency, status, idempotency_key, provider_reference,
          failure_reason, payment_provider, payment_asset_id, payout_destination_id, provider_transaction_id,
          crypto_network, crypto_asset_code, crypto_transaction_hash, verified_at, requires_review,
          review_status, review_reason, review_due_at, reviewed_by, reviewed_at, created_at, updated_at
          FROM withdrawal_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500`, [user.id]),
        pool!.query(`SELECT id, user_id, reference, transaction_type, amount, currency, status, description, created_at
          FROM transaction_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500`, [user.id]),
        pool!.query(`SELECT id, user_id, title, message, notification_type, is_read, created_at, read_at
          FROM user_notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`, [user.id]),
        pool!.query(`SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'qualified')::int AS qualified,
            count(*) FILTER (WHERE status = 'pending')::int AS pending,
            count(*) FILTER (WHERE status = 'rejected')::int AS rejected
          FROM referral_relationships WHERE referrer_user_id = $1`, [user.id]),
        pool!.query(`SELECT id, name, description, maturity_days, currency, package_key, required_amount::text,
          approved_benefits, fees, terms, benefit_status, package_published
          FROM investment_plans
          WHERE status = 'active' AND package_published = true AND currency IS NOT NULL
          ORDER BY CASE package_key WHEN 'starter' THEN 1 WHEN 'premium' THEN 2 WHEN 'elite' THEN 3 ELSE 4 END`),
        pool!.query(`SELECT reward_key, name, description, qualification_target, qualification_terms,
            availability, claim_instructions, terms
          FROM referral_rewards
          WHERE campaign_status = 'published' AND owner_approved = true AND legal_reviewed = true
          ORDER BY CASE reward_key WHEN 'rolex' THEN 1 WHEN 'car' THEN 2 ELSE 3 END`),
        pool!.query(`SELECT c.id, c.reward_key, r.name AS reward_name, c.status,
            c.qualification_snapshot, c.requested_at, c.reviewed_at, c.fulfilled_at,
            c.fulfilment_reference, c.acknowledgement
          FROM referral_reward_claims c
          JOIN referral_rewards r ON r.reward_key = c.reward_key
          WHERE c.user_id = $1
          ORDER BY c.requested_at DESC LIMIT 100`, [user.id]),
        pool!.query('SELECT now() AS server_now'),
      ])
      res.json({
        profile: profile.rows[0] ?? null,
        balances: numberColumns(balances.rows, ['available_balance', 'invested_balance', 'pending_withdrawal_balance', 'total_balance', 'total_earnings']),
        investments: numberColumns(investments.rows, ['principal']),
        deposits: numberColumns(deposits.rows, ['amount']),
        withdrawals: numberColumns(withdrawals.rows, ['amount']),
        transactions: numberColumns(transactions.rows, ['amount']),
        notifications: notifications.rows,
        referralCounts: referralCounts.rows[0],
        referralRewards: referralRewards.rows,
        rewardClaims: rewardClaims.rows,
        investmentPlans: plans.rows,
        serverNow: now.rows[0].server_now,
      })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rewards/:rewardKey/claims', async (req, res, next) => {
    const user = await requireCustomer(req, res)
    if (!user) return
    if (!['rolex', 'car', 'dubai_trip'].includes(req.params.rewardKey)) {
      fail(res, 404, 'The reward category was not found.')
      return
    }

    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const reward = await client.query(
        `SELECT reward_key, campaign_status, owner_approved, legal_reviewed,
            qualification_target, qualification_terms
         FROM referral_rewards WHERE reward_key = $1 FOR SHARE`,
        [req.params.rewardKey],
      )
      if (!reward.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'The reward category was not found.')
        return
      }
      const qualified = await client.query(
        `SELECT count(*)::int AS qualified_count
         FROM referral_relationships WHERE referrer_user_id = $1 AND status = 'qualified'`,
        [user.id],
      )
      const qualifiedCount = qualified.rows[0].qualified_count
      const campaign = reward.rows[0]
      if (!canRequestRewardClaim({
        campaignStatus: campaign.campaign_status,
        ownerApproved: campaign.owner_approved,
        legalReviewed: campaign.legal_reviewed,
        qualificationTarget: campaign.qualification_target,
        qualifiedReferralCount: qualifiedCount,
      })) {
        await client.query('ROLLBACK')
        fail(res, 409, 'This reward is unpublished or its qualification requirements are not met.')
        return
      }

      const snapshot = {
        qualifiedReferralCount: qualifiedCount,
        qualificationTarget: campaign.qualification_target,
        qualificationTerms: campaign.qualification_terms,
      }
      const claim = await client.query(
        `INSERT INTO referral_reward_claims(user_id, reward_key, qualification_snapshot)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (user_id, reward_key) DO NOTHING
         RETURNING id, reward_key, status, qualification_snapshot, requested_at`,
        [user.id, req.params.rewardKey, JSON.stringify(snapshot)],
      )
      if (!claim.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 409, 'A claim for this reward has already been submitted.')
        return
      }
      await client.query(
        `INSERT INTO referral_reward_audit(
           claim_id, actor_user_id, target_user_id, action, details
         ) VALUES ($1, $2, $2, 'claim_requested', $3::jsonb)`,
        [claim.rows[0].id, user.id, JSON.stringify(snapshot)],
      )
      await client.query('COMMIT')
      res.status(201).json(claim.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.post('/api/reward-claims/:claimId/acknowledgement', async (req, res, next) => {
    const user = await requireCustomer(req, res)
    if (!user) return
    const body = objectBody(req.body)
    const acknowledgement = typeof body?.acknowledgement === 'string' ? body.acknowledgement.trim() : ''
    if (acknowledgement.length < 5 || acknowledgement.length > 1000) {
      fail(res, 400, 'Enter an acknowledgement between 5 and 1000 characters.')
      return
    }

    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const claim = await client.query(
        `SELECT id, reward_key, status FROM referral_reward_claims
         WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [req.params.claimId, user.id],
      )
      if (!claim.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'The reward claim was not found.')
        return
      }
      const nextStatus = nextRewardClaimStatus(claim.rows[0].status, 'acknowledge')
      if (!nextStatus) {
        await client.query('ROLLBACK')
        fail(res, 409, 'Only fulfilled reward claims can be acknowledged.')
        return
      }
      const updated = await client.query(
        `UPDATE referral_reward_claims SET status = $2, acknowledgement = $3
         WHERE id = $1 RETURNING id, reward_key, status, acknowledgement`,
        [claim.rows[0].id, nextStatus, acknowledgement],
      )
      await client.query(
        `INSERT INTO referral_reward_audit(
           claim_id, actor_user_id, target_user_id, action, details
         ) VALUES ($1, $2, $2, 'claim_acknowledged', $3::jsonb)`,
        [claim.rows[0].id, user.id, JSON.stringify({ reward_key: claim.rows[0].reward_key })],
      )
      await client.query('COMMIT')
      res.json(updated.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.put('/api/profile', async (req, res, next) => {
    const user = await requireCustomer(req, res)
    if (!user) return
    const body = objectBody(req.body)
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : ''
    const phone = typeof body?.phone === 'string' ? body.phone.trim() : ''
    const digits = phone.replace(/\D/g, '')
    if (fullName.length < 2 || fullName.length > 100 || (phone && (digits.length < 7 || digits.length > 15))) {
      fail(res, 400, 'Enter a valid full name and phone number.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `UPDATE "user" SET name = $2, phone = $3, "updatedAt" = now() WHERE id = $1`,
        [user.id, fullName, phone || null],
      )
      const profile = await client.query(
        `UPDATE profiles SET full_name = $2, phone = $3, updated_at = now()
         WHERE id = $1 RETURNING id, full_name, phone, referral_code, account_status,
         email_verified, identity_verification_status, created_at, updated_at`,
        [user.id, fullName, phone || null],
      )
      await client.query(
        `INSERT INTO security_events(user_id, event_type, details)
         VALUES ($1, 'profile_updated', 'Customer profile name or phone updated.')`,
        [user.id],
      )
      await client.query('COMMIT')
      res.json(profile.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/payments/options', async (req, res) => {
    const user = await requireCustomer(req, res)
    if (!user) return
    res.json({ deposits: [], withdrawals: [], payoutDestinations: [], providersEnabled: false })
  })

  app.post(['/api/payments/deposit', '/api/payments/recipient', '/api/payments/withdrawal', '/api/payments/process'], async (_req, res) => {
    fail(res, 503, paymentDisabledMessage)
  })

  app.post('/api/admin/withdrawals/:withdrawalId/review', async (req, res) => {
    const user = await requireAdmin(req, res, 'payments')
    if (!user) return
    fail(res, 503, paymentDisabledMessage)
  })

  app.get('/api/investment/plans', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const result = await pool!.query(
        `SELECT id, name, description, maturity_days, currency, package_key, required_amount::text,
          approved_benefits, fees, terms, benefit_status, package_published
         FROM investment_plans
         WHERE status = 'active' AND package_published = true AND currency IS NOT NULL
         ORDER BY CASE package_key WHEN 'starter' THEN 1 WHEN 'premium' THEN 2 WHEN 'elite' THEN 3 ELSE 4 END`,
      )
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/investment/server-time', async (req, res, next) => {
    try {
      const user = await requireCustomer(req, res)
      if (!user) return
      const result = await pool!.query('SELECT now() AS server_now')
      res.json({ serverNow: result.rows[0].server_now })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/investment/activate', async (req, res, next) => {
    const user = await requireCustomer(req, res)
    if (!user) return
    const body = objectBody(req.body)
    const planId = typeof body?.planId === 'string' ? body.planId : ''
    const amount = typeof body?.amount === 'string' ? body.amount : ''
    const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey : ''
    if (!planId || !/^\d{1,20}(?:\.\d{1,18})?$/.test(amount) || !idempotencyKey || idempotencyKey.length > 100) {
      fail(res, 400, 'A valid plan, positive decimal amount, and idempotency key are required.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT id FROM profiles WHERE id = $1 FOR UPDATE', [user.id])
      const duplicate = await client.query(
        `SELECT id, status, activated_at, maturity_at FROM investment_records WHERE idempotency_key = $1`,
        [idempotencyKey],
      )
      if (duplicate.rowCount) {
        const existing = await client.query('SELECT user_id FROM investment_records WHERE id = $1', [duplicate.rows[0].id])
        if (existing.rows[0].user_id !== user.id) {
          await client.query('ROLLBACK')
          fail(res, 409, 'This idempotency key has already been used.')
          return
        }
        await client.query('COMMIT')
        res.json({
          investment_id: duplicate.rows[0].id,
          investment_status: duplicate.rows[0].status,
          activation_timestamp: duplicate.rows[0].activated_at,
          maturity_timestamp: duplicate.rows[0].maturity_at,
          newly_activated: false,
        })
        return
      }
      const planResult = await client.query(
        `SELECT id, name, maturity_days, currency, package_key, required_amount::text
         FROM investment_plans
         WHERE id = $1 AND status = 'active' AND package_published = true
           AND currency IS NOT NULL FOR SHARE`,
        [planId],
      )
      if (!planResult.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'The selected investment plan is not available.')
        return
      }
      const plan = planResult.rows[0]
      if (plan.package_key && Number(amount) !== Number(plan.required_amount)) {
        await client.query('ROLLBACK')
        fail(res, 400, `The ${plan.name} package requires exactly ${plan.required_amount} ${plan.currency}.`)
        return
      }
      const accounts = await client.query(
        `SELECT id, account_type FROM ledger_accounts
         WHERE owner_user_id = $1 AND currency = $2 AND account_type IN ('available', 'invested')
         ORDER BY id FOR UPDATE`,
        [user.id, plan.currency],
      )
      const availableAccount = accounts.rows.find((row) => row.account_type === 'available')
      const investedAccount = accounts.rows.find((row) => row.account_type === 'invested')
      if (!availableAccount || !investedAccount) {
        await client.query('ROLLBACK')
        fail(res, 409, 'No verified available ledger funds exist for this currency.')
        return
      }
      const balance = await client.query(
        `SELECT available_balance, $3::numeric > available_balance AS amount_exceeds_balance
         FROM customer_account_balances WHERE user_id = $1 AND currency = $2`,
        [user.id, plan.currency, amount],
      )
      if (!balance.rowCount || balance.rows[0].amount_exceeds_balance || Number(amount) <= 0) {
        await client.query('ROLLBACK')
        fail(res, 409, 'The amount exceeds verified available ledger funds.')
        return
      }
      const now = await client.query('SELECT now() AS activated_at')
      const activatedAt = now.rows[0].activated_at as Date
      const maturityAt = new Date(activatedAt.getTime() + Number(plan.maturity_days) * 24 * 60 * 60 * 1000)
      const investmentId = randomUUID()
      const reference = `INV-${investmentId}`
      await client.query(
        `INSERT INTO investment_records
         (id, user_id, plan_id, idempotency_key, opportunity_name, principal, currency, status,
          lock_days, activated_at, maturity_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10)`,
        [investmentId, user.id, plan.id, idempotencyKey, plan.name, amount, plan.currency, plan.maturity_days, activatedAt, maturityAt],
      )
      const ledger = await client.query(
        `INSERT INTO ledger_transactions(reference, idempotency_key, description, status)
         VALUES ($1, $2, $3, 'pending') RETURNING id`,
        [reference, `investment-funding:${idempotencyKey}`, `Activate ${plan.name} investment`],
      )
      await client.query(
        `INSERT INTO ledger_entries(ledger_transaction_id, ledger_account_id, direction, amount, currency)
         VALUES ($1, $2, 'debit', $3, $4), ($1, $5, 'credit', $3, $4)`,
        [ledger.rows[0].id, availableAccount.id, amount, plan.currency, investedAccount.id],
      )
      await client.query(`UPDATE ledger_transactions SET status = 'posted' WHERE id = $1`, [ledger.rows[0].id])
      await client.query(
        `INSERT INTO transaction_records(user_id, reference, transaction_type, amount, currency, status, description)
         VALUES ($1, $2, 'investment', $3, $4, 'completed', $5)`,
        [user.id, reference, amount, plan.currency, `Investment activated: ${plan.name}`],
      )
      await client.query(
        `INSERT INTO investment_notification_events(investment_id, event_type) VALUES ($1, 'activation')`,
        [investmentId],
      )
      await client.query(
        `INSERT INTO user_notifications(user_id, title, message, notification_type)
         VALUES ($1, 'Investment activated', $2, 'investment_activated')`,
        [user.id, `${plan.name} investment activated. Maturity is recorded for ${maturityAt.toISOString()}.`],
      )
      await client.query('COMMIT')
      res.json({
        investment_id: investmentId,
        investment_status: 'active',
        activation_timestamp: activatedAt.toISOString(),
        maturity_timestamp: maturityAt.toISOString(),
        newly_activated: true,
      })
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/role', async (req, res, next) => {
    try {
      if (!backendReady(res)) return
      if (!await consumeApiLimit(req, res, 'admin-role', 60, 60)) return
      const user = await sessionUser(req)
      if (!user) {
        fail(res, 401, 'Administrator sign in is required.')
        return
      }
      const result = await pool!.query(
        `SELECT m.role, m.read_only, u."twoFactorEnabled",
           (tf.session_id IS NOT NULL AND tf.verified_at > now() - interval '8 hours') AS two_factor_verified
         FROM admin_memberships m
         JOIN "user" u ON u.id = m.user_id
         JOIN profiles p ON p.id = m.user_id AND p.account_status = 'active'
         LEFT JOIN admin_two_factor_sessions tf ON tf.session_id = $2 AND tf.user_id = m.user_id
         WHERE m.user_id = $1 AND m.is_active = true`,
        [user.id, user.sessionId],
      )
      res.json({
        role: result.rows[0]?.role ?? null,
        readOnly: result.rows[0]?.read_only ?? false,
        twoFactorEnabled: result.rows[0]?.twoFactorEnabled ?? false,
        twoFactorVerified: result.rows[0]?.two_factor_verified ?? false,
      })
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/security/sessions', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'security')
      if (!actor) return
      const result = await pool!.query(
        `SELECT s.id AS session_id, s."userId" AS user_id, u.email, u.name,
           s."createdAt" AS created_at, s."expiresAt" AS expires_at,
           s."ipAddress" AS ip_address, s."userAgent" AS user_agent,
           tf.verified_at
         FROM admin_two_factor_sessions tf
         JOIN session s ON s.id = tf.session_id
         JOIN "user" u ON u.id = tf.user_id
         JOIN admin_memberships m ON m.user_id = tf.user_id AND m.is_active = true
         WHERE s."expiresAt" > now()
         ORDER BY tf.verified_at DESC LIMIT 200`,
      )
      await auditAdminRead(actor.id, 'admin_viewed_active_admin_sessions', null)
      res.json(result.rows.map((row) => ({
        ...row,
        network_fingerprint: row.ip_address
          ? privateFingerprint(row.ip_address, environment.betterAuthSecret).slice(0, 12)
          : null,
        ip_address: undefined,
      })))
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/security/login-history', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'security')
      if (!actor) return
      const result = await pool!.query(
        `SELECT e.id, e.user_id, u.email, e.event_type, e.successful,
           e.ip_fingerprint, e.user_agent_fingerprint, e.created_at
         FROM auth_security_events e LEFT JOIN "user" u ON u.id = e.user_id
         ORDER BY e.created_at DESC LIMIT 200`,
      )
      await auditAdminRead(actor.id, 'admin_viewed_login_history', null)
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/compliance/kyc', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const result = await pool!.query(
        `SELECT a.id AS application_id, a.user_id, u.email, p.full_name, a.status,
           a.submitted_at, a.reviewed_at, a.review_reason, a.updated_at,
           (SELECT count(*)::int FROM kyc_documents d WHERE d.application_id = a.id) AS document_count
         FROM kyc_applications a
         JOIN "user" u ON u.id = a.user_id
         LEFT JOIN profiles p ON p.id = a.user_id
         ORDER BY a.submitted_at DESC NULLS LAST, a.updated_at DESC LIMIT 200`,
      )
      await auditAdminRead(actor.id, 'compliance_viewed_kyc_queue', null)
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/compliance/kyc/:applicationId', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const key = getKycEncryptionKey(res)
      if (!key) return
      const result = await pool!.query(
        `SELECT a.id AS application_id, a.user_id, u.email, p.full_name, a.status, a.legal_data_ciphertext,
           a.submitted_at, a.reviewed_at, a.review_reason, a.updated_at,
           (SELECT count(*)::int FROM kyc_documents d WHERE d.application_id = a.id) AS document_count
         FROM kyc_applications a
         JOIN "user" u ON u.id = a.user_id
         LEFT JOIN profiles p ON p.id = a.user_id
         WHERE a.id = $1`,
        [req.params.applicationId],
      )
      if (!result.rowCount) {
        fail(res, 404, 'KYC application was not found.')
        return
      }
      const documents = await pool!.query(
        `SELECT id, document_type, content_type, byte_length, uploaded_at
         FROM kyc_documents WHERE application_id = $1 ORDER BY uploaded_at DESC`,
        [req.params.applicationId],
      )
      await auditAdminRead(actor.id, 'compliance_accessed_encrypted_kyc_data', result.rows[0].user_id, {
        application_id: req.params.applicationId,
      })
      res.json({
        ...result.rows[0],
        legal_data: JSON.parse(decryptPrivateData(result.rows[0].legal_data_ciphertext, key).toString('utf8')),
        legal_data_ciphertext: undefined,
        documents: documents.rows,
      })
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/compliance/kyc-documents/:documentId', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const key = getKycEncryptionKey(res)
      if (!key) return
      const result = await pool!.query(
        `SELECT d.id, d.application_id, d.content_type, d.encrypted_content, a.user_id
         FROM kyc_documents d JOIN kyc_applications a ON a.id = d.application_id
         WHERE d.id = $1`,
        [req.params.documentId],
      )
      if (!result.rowCount) {
        fail(res, 404, 'Private identity document was not found.')
        return
      }
      const plaintext = decryptPrivateData(result.rows[0].encrypted_content, key)
      await auditAdminRead(actor.id, 'compliance_accessed_private_kyc_document', result.rows[0].user_id, {
        document_id: req.params.documentId,
        application_id: result.rows[0].application_id,
      })
      res.setHeader('Cache-Control', 'no-store, private')
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Disposition', `attachment; filename="identity-document.${result.rows[0].content_type === 'application/pdf' ? 'pdf' : result.rows[0].content_type === 'image/png' ? 'png' : 'jpg'}"`)
      res.type(result.rows[0].content_type).send(plaintext)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/compliance/kyc/:applicationId/review', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const nextStatus = body?.status
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (!['in_review', 'additional_info_required', 'verified', 'rejected'].includes(String(nextStatus))
      || reason.length < 5 || reason.length > 1000 || body?.confirmDecision !== 'REVIEW') {
      fail(res, 400, 'Choose a valid review outcome, provide a specific reason, and confirm the review.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const application = await client.query(
        `SELECT id, user_id, status FROM kyc_applications WHERE id = $1 FOR UPDATE`,
        [req.params.applicationId],
      )
      if (!application.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'KYC application was not found.')
        return
      }
      if (['verified', 'rejected'].includes(application.rows[0].status)) {
        await client.query('ROLLBACK')
        fail(res, 409, 'A final identity decision is recorded; open a new application to reconsider it.')
        return
      }
      if (!['submitted', 'in_review', 'additional_info_required'].includes(application.rows[0].status)) {
        await client.query('ROLLBACK')
        fail(res, 409, 'Only a submitted identity application can be reviewed.')
        return
      }
      if (nextStatus === 'verified') {
        const document = await client.query(
          `SELECT 1 FROM kyc_documents WHERE application_id = $1 AND document_type = 'identity_front' LIMIT 1`,
          [req.params.applicationId],
        )
        if (!document.rowCount) {
          await client.query('ROLLBACK')
          fail(res, 409, 'Approval requires a government-issued identity document.')
          return
        }
      }
      await client.query(
        `UPDATE kyc_applications SET status = $2, reviewed_by = $3, reviewed_at = now(),
           review_reason = $4, updated_at = now() WHERE id = $1`,
        [req.params.applicationId, nextStatus, actor.id, reason],
      )
      await client.query(
        `UPDATE profiles SET identity_verification_status = $2, updated_at = now() WHERE id = $1`,
        [application.rows[0].user_id, nextStatus === 'verified' ? 'verified' : nextStatus === 'rejected' ? 'rejected' : 'pending'],
      )
      await client.query(
        `INSERT INTO kyc_review_history(application_id, actor_user_id, previous_status, next_status, reason)
         VALUES ($1, $2, $3, $4, $5)`,
        [req.params.applicationId, actor.id, application.rows[0].status, nextStatus, reason],
      )
      await client.query(
        `INSERT INTO user_notifications(user_id, title, message, notification_type)
         VALUES ($1, 'Identity verification update', $2, 'kyc_review')`,
        [
          application.rows[0].user_id,
          `Your identity application status is ${String(nextStatus).replaceAll('_', ' ')}. Reviewer message: ${reason}`,
        ],
      )
      const caseResult = await client.query(
        `SELECT id, status FROM compliance_cases WHERE case_type = 'kyc'
         AND evidence->>'application_id' = $1 ORDER BY opened_at DESC LIMIT 1 FOR UPDATE`,
        [req.params.applicationId],
      )
      if (caseResult.rowCount) {
        const caseStatus = nextStatus === 'additional_info_required'
          ? 'awaiting_information'
          : nextStatus === 'verified' || nextStatus === 'rejected'
            ? 'closed'
            : 'under_review'
        await client.query(
          `UPDATE compliance_cases SET status = $2, updated_at = now(),
             closed_by = CASE WHEN $2 = 'closed' THEN $3 ELSE closed_by END,
             closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE closed_at END,
             closure_reason = CASE WHEN $2 = 'closed' THEN $4 ELSE closure_reason END
           WHERE id = $1`,
          [caseResult.rows[0].id, caseStatus, actor.id, reason],
        )
        await client.query(
          `INSERT INTO compliance_case_history(case_id, actor_user_id, action, reason)
           VALUES ($1, $2, $3, $4)`,
          [caseResult.rows[0].id, actor.id, `kyc_${String(nextStatus)}`, reason],
        )
      }
      await auditAdmin(client, actor.id, 'kyc_application_reviewed', application.rows[0].user_id, {
        application_id: req.params.applicationId,
        status: nextStatus,
        reason,
      })
      await client.query('COMMIT')
      res.json({ application_id: req.params.applicationId, status: nextStatus })
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/compliance/alerts', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const status = typeof req.query.status === 'string' ? req.query.status : 'open'
      const result = await pool!.query(
        `SELECT a.id, a.subject_user_id, u.email, p.full_name, a.alert_type, a.severity,
           a.status, a.summary, a.evidence, a.created_at, a.resolved_at, a.resolution_reason
         FROM risk_alerts a LEFT JOIN "user" u ON u.id = a.subject_user_id
         LEFT JOIN profiles p ON p.id = a.subject_user_id
         WHERE ($1 = '' OR a.status = $1)
         ORDER BY a.created_at DESC LIMIT 300`,
        [status],
      )
      await auditAdminRead(actor.id, 'compliance_viewed_risk_alerts', null, { status })
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/compliance/alerts/:alertId/resolve', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const status = body?.status
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (!['resolved', 'dismissed'].includes(String(status))
      || reason.length < 5 || reason.length > 1000 || body?.confirmDecision !== 'CONFIRM') {
      fail(res, 400, 'Choose a resolution, provide a specific reason, and confirm the action.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const alert = await client.query(
        `UPDATE risk_alerts SET status = $2, resolved_by = $3, resolved_at = now(), resolution_reason = $4
         WHERE id = $1 AND status IN ('open', 'assigned', 'under_review')
         RETURNING id, subject_user_id`,
        [req.params.alertId, status, actor.id, reason],
      )
      if (!alert.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'Open risk alert was not found.')
        return
      }
      await client.query(
        `INSERT INTO compliance_case_history(case_id, actor_user_id, action, reason)
         SELECT id, $2, $3, $4 FROM compliance_cases WHERE risk_alert_id = $1`,
        [req.params.alertId, actor.id, `alert_${String(status)}`, reason],
      )
      await auditAdmin(client, actor.id, 'risk_alert_resolved', alert.rows[0].subject_user_id, {
        alert_id: req.params.alertId,
        status,
        reason,
      })
      await client.query('COMMIT')
      res.json({ alert_id: req.params.alertId, status })
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.post('/api/admin/compliance/accounts/:userId/status', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const status = body?.status
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (!['active', 'suspended'].includes(String(status))
      || reason.length < 5 || reason.length > 1000 || body?.confirmDecision !== 'CONFIRM') {
      fail(res, 400, 'Choose active or suspended, provide a specific reason, and confirm the account action.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const current = await client.query(
        `SELECT p.id, p.account_status, m.role AS admin_role
         FROM profiles p LEFT JOIN admin_memberships m
           ON m.user_id = p.id AND m.is_active = true
         WHERE p.id = $1 FOR UPDATE OF p`,
        [req.params.userId],
      )
      if (!current.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'Customer profile was not found.')
        return
      }
      if (current.rows[0].account_status === 'closed') {
        await client.query('ROLLBACK')
        fail(res, 409, 'Closed accounts cannot be reactivated through this workflow.')
        return
      }
      if (req.params.userId === actor.id
        || (current.rows[0].admin_role && actor.role !== 'super_admin')) {
        await client.query('ROLLBACK')
        fail(res, 403, 'You cannot change your own account status or manage another administrator at this role level.')
        return
      }
      await client.query(
        `UPDATE profiles SET account_status = $2, updated_at = now() WHERE id = $1`,
        [req.params.userId, status],
      )
      if (status === 'suspended') {
        await client.query(`DELETE FROM session WHERE "userId" = $1`, [req.params.userId])
      }
      await client.query(
        `INSERT INTO security_events(user_id, event_type, details)
         VALUES ($1, 'account_status_changed', $2)`,
        [req.params.userId, `Account status changed to ${status} by authorized compliance review.`],
      )
      await auditAdmin(client, actor.id, status === 'suspended' ? 'customer_account_suspended' : 'customer_account_reactivated', req.params.userId, {
        previous_status: current.rows[0].account_status,
        status,
        reason,
        sessions_revoked: status === 'suspended',
      })
      await client.query('COMMIT')
      res.json({ user_id: req.params.userId, account_status: status })
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/compliance/cases', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const status = typeof req.query.status === 'string' ? req.query.status : ''
      const result = await pool!.query(
        `SELECT c.id, c.case_reference, c.case_type, c.subject_user_id, u.email,
           p.full_name, p.account_status, c.risk_alert_id, c.status, c.severity, c.summary, c.evidence,
           c.assigned_to, c.opened_at, c.updated_at, c.closed_at, c.closure_reason
         FROM compliance_cases c LEFT JOIN "user" u ON u.id = c.subject_user_id
         LEFT JOIN profiles p ON p.id = c.subject_user_id
         WHERE ($1 = '' OR c.status = $1)
         ORDER BY c.opened_at DESC LIMIT 300`,
        [status],
      )
      await auditAdminRead(actor.id, 'compliance_viewed_cases', null, { status: status || 'all' })
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/compliance/cases/:caseId/update', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const status = body?.status
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (!['assigned', 'under_review', 'awaiting_information', 'closed'].includes(String(status))
      || reason.length < 5 || reason.length > 1000 || body?.confirmDecision !== 'CONFIRM') {
      fail(res, 400, 'Choose a case status, provide a specific reason, and confirm the change.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const current = await client.query(
        `SELECT id, subject_user_id, status FROM compliance_cases WHERE id = $1 FOR UPDATE`,
        [req.params.caseId],
      )
      if (!current.rowCount || current.rows[0].status === 'closed') {
        await client.query('ROLLBACK')
        fail(res, 404, 'An open compliance case was not found.')
        return
      }
      await client.query(
        `UPDATE compliance_cases SET status = $2, assigned_to = $3, updated_at = now(),
           closed_by = CASE WHEN $2 = 'closed' THEN $3 ELSE NULL END,
           closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE NULL END,
           closure_reason = CASE WHEN $2 = 'closed' THEN $4 ELSE NULL END
         WHERE id = $1`,
        [req.params.caseId, status, actor.id, reason],
      )
      await client.query(
        `INSERT INTO compliance_case_history(case_id, actor_user_id, action, reason)
         VALUES ($1, $2, $3, $4)`,
        [req.params.caseId, actor.id, `case_${String(status)}`, reason],
      )
      await auditAdmin(client, actor.id, 'compliance_case_updated', current.rows[0].subject_user_id, {
        case_id: req.params.caseId,
        status,
        reason,
      })
      await client.query('COMMIT')
      res.json({ case_id: req.params.caseId, status })
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/compliance/reports', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const result = await pool!.query(
        `SELECT r.id, r.case_id, c.case_reference, r.report_type, r.jurisdiction, r.status,
           r.external_reference, r.approved_by, r.submitted_by, r.created_at, r.submitted_at, r.notes
         FROM regulatory_reports r LEFT JOIN compliance_cases c ON c.id = r.case_id
         ORDER BY r.created_at DESC LIMIT 300`,
      )
      await auditAdminRead(actor.id, 'compliance_viewed_reporting_register', null)
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/compliance/reports', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const caseId = typeof body?.caseId === 'string' && body.caseId ? body.caseId : null
    const reportType = typeof body?.reportType === 'string' ? body.reportType.trim() : ''
    const jurisdiction = typeof body?.jurisdiction === 'string' ? body.jurisdiction.trim().toUpperCase() : ''
    const status = body?.status
    const externalReference = typeof body?.externalReference === 'string' ? body.externalReference.trim() : ''
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : ''
    if (reportType.length < 2 || reportType.length > 100 || jurisdiction.length < 2 || jurisdiction.length > 20
      || !['draft', 'approved', 'submitted'].includes(String(status)) || notes.length > 2000
      || (status !== 'draft' && (notes.length < 5 || body?.confirmDecision !== 'CONFIRM'))
      || (status === 'submitted' && !externalReference)) {
      fail(res, 400, 'Enter report type, jurisdiction, status, and a regulator reference for reports already submitted.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        `INSERT INTO regulatory_reports(case_id, report_type, jurisdiction, status, external_reference,
           approved_by, submitted_by, submitted_at, notes)
         VALUES ($1, $2, $3, $4, NULLIF($5, ''),
           CASE WHEN $4 IN ('approved', 'submitted') THEN $6 ELSE NULL END,
           CASE WHEN $4 = 'submitted' THEN $6 ELSE NULL END,
           CASE WHEN $4 = 'submitted' THEN now() ELSE NULL END, $7)
         RETURNING id, case_id, report_type, jurisdiction, status, external_reference, created_at, submitted_at, notes`,
        [caseId, reportType, jurisdiction, status, externalReference, actor.id, notes],
      )
      await auditAdmin(client, actor.id, 'regulatory_report_recorded', null, {
        report_id: result.rows[0].id,
        case_id: caseId,
        report_type: reportType,
        jurisdiction,
        status,
        external_reference: externalReference || null,
      })
      await client.query('COMMIT')
      res.status(201).json(result.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/compliance/retention', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const result = await pool!.query(
        `SELECT id, data_category, jurisdiction, retention_days, legal_basis, status,
           approved_by, approved_at, created_by, created_at, updated_at
         FROM data_retention_policies ORDER BY updated_at DESC LIMIT 300`,
      )
      await auditAdminRead(actor.id, 'compliance_viewed_retention_register', null)
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/compliance/retention', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const category = typeof body?.dataCategory === 'string' ? body.dataCategory.trim() : ''
    const jurisdiction = typeof body?.jurisdiction === 'string' ? body.jurisdiction.trim().toUpperCase() : ''
    const retentionDays = body?.retentionDays === '' || body?.retentionDays == null
      ? null
      : Number(body.retentionDays)
    const legalBasis = typeof body?.legalBasis === 'string' ? body.legalBasis.trim() : ''
    const status = body?.status
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (category.length < 2 || category.length > 100 || jurisdiction.length < 2 || jurisdiction.length > 20
      || (retentionDays !== null && (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 36500))
      || legalBasis.length < 5 || legalBasis.length > 2000 || !['draft', 'approved'].includes(String(status))
      || (status === 'approved' && (reason.length < 5 || body?.confirmDecision !== 'CONFIRM'))) {
      fail(res, 400, 'Enter a category, jurisdiction, reviewed legal basis, valid retention days, and confirmation for approved policies.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        `INSERT INTO data_retention_policies(data_category, jurisdiction, retention_days, legal_basis,
           status, approved_by, approved_at, created_by)
         VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'approved' THEN $6 ELSE NULL END,
           CASE WHEN $5 = 'approved' THEN now() ELSE NULL END, $6)
         RETURNING id, data_category, jurisdiction, retention_days, legal_basis, status, approved_by, approved_at, created_by, created_at, updated_at`,
        [category, jurisdiction, retentionDays, legalBasis, status, actor.id],
      )
      await auditAdmin(client, actor.id, 'data_retention_policy_created', null, {
        policy_id: result.rows[0].id,
        data_category: category,
        jurisdiction,
        retention_days: retentionDays,
        status,
        reason,
      })
      await client.query('COMMIT')
      res.status(201).json(result.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.put('/api/admin/compliance/retention/:policyId', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const status = body?.status
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (!['draft', 'approved', 'suspended'].includes(String(status))
      || reason.length < 5 || reason.length > 1000 || body?.confirmDecision !== 'CONFIRM') {
      fail(res, 400, 'Provide a retention-policy status, reason, and confirmation.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        `UPDATE data_retention_policies
         SET status = $2,
           approved_by = CASE WHEN $2 = 'approved' THEN $3 ELSE NULL END,
           approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE NULL END,
           updated_at = now()
         WHERE id = $1
         RETURNING id, data_category, jurisdiction, retention_days, status`,
        [req.params.policyId, status, actor.id],
      )
      if (!result.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'Retention policy was not found.')
        return
      }
      await auditAdmin(client, actor.id, 'data_retention_policy_status_changed', null, {
        policy_id: req.params.policyId,
        status,
        reason,
      })
      await client.query('COMMIT')
      res.json(result.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/overview', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'overview')
      if (!user) return
      const result = await pool!.query(
        `SELECT
          (SELECT count(*)::int FROM "user") AS total_users,
          (SELECT count(*)::int FROM "user" WHERE "createdAt" >= now() - interval '30 days') AS registrations_last_30_days,
          (SELECT count(*)::int FROM investment_records) AS total_investments,
          (SELECT count(*)::int FROM deposit_records) AS total_deposits,
          (SELECT count(*)::int FROM withdrawal_records) AS total_withdrawals,
          (SELECT count(*)::int FROM deposit_records WHERE status IN ('pending', 'processing')) AS pending_deposits,
          (SELECT count(*)::int FROM withdrawal_records WHERE status IN ('pending', 'processing', 'pending_review')) AS pending_withdrawals,
          ((SELECT count(*) FROM deposit_records WHERE status IN ('pending', 'processing'))
           + (SELECT count(*) FROM withdrawal_records WHERE status IN ('pending', 'processing', 'pending_review')))::int AS pending_requests,
          ((SELECT count(*) FROM security_events WHERE created_at > now() - interval '24 hours')
           + (SELECT count(*) FROM admin_activity_logs WHERE created_at > now() - interval '24 hours'))::int AS platform_activity_24h,
          COALESCE((
            SELECT jsonb_agg(activity ORDER BY activity.created_at DESC)
            FROM (
              SELECT l.id, actor.email AS actor_email, l.action_type, l.target_user_id, l.created_at
              FROM admin_activity_logs l
              LEFT JOIN "user" actor ON actor.id = l.actor_user_id
              ORDER BY l.created_at DESC
              LIMIT 5
            ) activity
          ), '[]'::jsonb) AS recent_admin_activity`,
      )
      res.json(result.rows[0])
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/users', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'users')
      if (!user) return
      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : ''
      const offset = Math.max(0, Math.min(100_000, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0))
      const result = await pool!.query(
        `SELECT p.id AS user_id, u.email, p.full_name, p.phone, p.account_status, p.email_verified,
          p.identity_verification_status, p.created_at
         FROM profiles p JOIN "user" u ON u.id = p.id
         WHERE $1 = '' OR u.email ILIKE '%' || $1 || '%' OR p.full_name ILIKE '%' || $1 || '%'
         ORDER BY p.created_at DESC LIMIT 50 OFFSET $2`,
        [search, offset],
      )
      await auditAdminRead(user.id, 'admin_searched_users', null, { filtered: Boolean(search), offset })
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/users/:userId', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'users')
      if (!user) return
      const result = await pool!.query(
        `SELECT p.id AS user_id, u.email, p.full_name, p.phone, p.account_status, p.email_verified,
          p.identity_verification_status, p.created_at
         FROM profiles p JOIN "user" u ON u.id = p.id WHERE p.id = $1`,
        [req.params.userId],
      )
      if (!result.rowCount) {
        fail(res, 404, 'User record was not found.')
        return
      }
      await auditAdminRead(user.id, 'admin_viewed_user_profile', req.params.userId)
      res.json(result.rows[0])
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/users/:userId/investments', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'users')
      if (!user) return
      const result = await pool!.query(
        `SELECT id, user_id, plan_id, idempotency_key, opportunity_name, principal, currency, status,
          lock_days, activated_at, maturity_at, created_at
         FROM investment_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500`,
        [req.params.userId],
      )
      await auditAdminRead(user.id, 'admin_viewed_user_investments', req.params.userId)
      res.json(numberColumns(result.rows, ['principal']))
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/investments', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'investments')
      if (!user) return
      const status = typeof req.query.status === 'string' ? req.query.status : ''
      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : ''
      const result = await pool!.query(
        `SELECT i.id AS investment_id, i.user_id, u.email AS user_email, p.full_name AS user_name,
          i.plan_id, i.opportunity_name AS plan_name, i.principal::text AS principal, i.currency,
          i.status, i.lock_days, i.activated_at, i.maturity_at, i.created_at
         FROM investment_records i
         JOIN "user" u ON u.id = i.user_id
         LEFT JOIN profiles p ON p.id = i.user_id
         WHERE ($1 = '' OR i.status = $1)
           AND ($2 = '' OR u.email ILIKE '%' || $2 || '%' OR p.full_name ILIKE '%' || $2 || '%')
         ORDER BY i.created_at DESC LIMIT 500`,
        [status, search],
      )
      await auditAdminRead(user.id, 'admin_viewed_investments', null, {
        status: status || 'all',
        filtered: Boolean(search),
      })
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/payments', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'payments')
      if (!user) return
      const status = typeof req.query.status === 'string' ? req.query.status : ''
      const result = await pool!.query(
        `SELECT * FROM (
          SELECT d.id AS record_id, 'deposit'::text AS record_type, d.user_id, u.email AS user_email,
            p.full_name AS user_name, d.amount::text AS amount, d.currency, d.status, d.payment_provider,
            d.provider_reference, d.provider_transaction_id, d.crypto_network, d.crypto_asset_code,
            d.crypto_transaction_hash, d.failure_reason, NULL::text AS review_reason, false AS requires_review,
            'not_required'::text AS review_status, NULL::timestamptz AS review_due_at, d.created_at
          FROM deposit_records d JOIN "user" u ON u.id = d.user_id LEFT JOIN profiles p ON p.id = d.user_id
          UNION ALL
          SELECT w.id, 'withdrawal'::text, w.user_id, u.email, p.full_name, w.amount::text, w.currency,
            w.status, w.payment_provider, w.provider_reference, w.provider_transaction_id, w.crypto_network,
            w.crypto_asset_code, w.crypto_transaction_hash, w.failure_reason, w.review_reason,
            w.requires_review, w.review_status, w.review_due_at, w.created_at
          FROM withdrawal_records w JOIN "user" u ON u.id = w.user_id LEFT JOIN profiles p ON p.id = w.user_id
        ) records WHERE ($1 = '' OR status = $1) ORDER BY created_at DESC LIMIT 200`,
        [status],
      )
      await auditAdminRead(user.id, 'admin_viewed_payment_records', null, { status: status || 'all' })
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/referrals', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'referrals')
      if (!actor) return
      const result = await pool!.query(
        `SELECT r.id, r.referrer_user_id, ru.email AS referrer_email, pu.full_name AS referrer_name,
           r.referred_user_id, eu.email AS referred_email, qp.full_name AS referred_name,
           r.status, r.qualified_at, r.reviewed_at, r.review_reason, r.created_at
         FROM referral_relationships r
         JOIN "user" ru ON ru.id = r.referrer_user_id
         JOIN "user" eu ON eu.id = r.referred_user_id
         LEFT JOIN profiles pu ON pu.id = r.referrer_user_id
         LEFT JOIN profiles qp ON qp.id = r.referred_user_id
         ORDER BY r.created_at DESC LIMIT 500`,
      )
      await auditAdminRead(actor.id, 'admin_viewed_referrals', null)
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/referrals/:referralId/review', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'referrals', true)
    if (!actor) return
    const body = objectBody(req.body)
    const status = body?.status
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (!['qualified', 'rejected'].includes(String(status))
      || reason.length < 5 || reason.length > 1000) {
      fail(res, 400, 'Choose qualified or rejected and provide a recorded reason.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const referral = await client.query(
        `SELECT id, referrer_user_id, referred_user_id, status
         FROM referral_relationships WHERE id = $1 FOR UPDATE`,
        [req.params.referralId],
      )
      if (!referral.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'Referral record was not found.')
        return
      }
      if (!canReviewReferral(referral.rows[0].status)) {
        await client.query('ROLLBACK')
        fail(res, 409, 'Only pending referrals can be reviewed.')
        return
      }
      await client.query(
        `UPDATE referral_relationships SET status = $2,
           qualified_at = CASE WHEN $2 = 'qualified' THEN now() ELSE NULL END,
           reviewed_by = $3, reviewed_at = now(), review_reason = $4
         WHERE id = $1`,
        [req.params.referralId, status, actor.id, reason],
      )
      await auditAdmin(client, actor.id, status === 'qualified'
        ? 'referral_qualified' : 'referral_rejected', referral.rows[0].referred_user_id, {
        referral_id: req.params.referralId,
        referrer_user_id: referral.rows[0].referrer_user_id,
        status,
        reason,
      })
      await client.query('COMMIT')
      res.json({ id: req.params.referralId, status })
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/rewards', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'compliance')
      if (!actor) return
      const result = await pool!.query(
        `SELECT * FROM referral_rewards ORDER BY
          CASE reward_key WHEN 'rolex' THEN 1 WHEN 'car' THEN 2 ELSE 3 END`,
      )
      await auditAdminRead(actor.id, 'admin_viewed_referral_rewards', null)
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.put('/api/admin/rewards/:rewardKey', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'compliance', true)
    if (!actor) return
    const body = objectBody(req.body)
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const description = typeof body?.description === 'string' ? body.description.trim() : ''
    const qualificationTarget = body?.qualificationTarget == null ? null : Number(body.qualificationTarget)
    const qualificationTerms = typeof body?.qualificationTerms === 'string' ? body.qualificationTerms.trim() : ''
    const campaignStatus = body?.campaignStatus
    const availability = typeof body?.availability === 'string' ? body.availability.trim() : ''
    const claimInstructions = typeof body?.claimInstructions === 'string' ? body.claimInstructions.trim() : ''
    const terms = typeof body?.terms === 'string' ? body.terms.trim() : ''
    const ownerApproved = body?.ownerApproved === true
    const legalReviewed = body?.legalReviewed === true
    if (!['rolex', 'car', 'dubai_trip'].includes(req.params.rewardKey)
      || name.length < 2 || name.length > 150 || description.length > 2000
      || (qualificationTarget !== null && (!Number.isInteger(qualificationTarget) || qualificationTarget < 1))
      || qualificationTerms.length > 3000 || !['draft', 'pending_approval', 'published', 'suspended'].includes(String(campaignStatus))
      || availability.length > 300 || claimInstructions.length > 3000 || terms.length > 5000
      || (campaignStatus === 'published'
        && (!ownerApproved || !legalReviewed || qualificationTarget === null
          || qualificationTerms.length === 0 || terms.length === 0))) {
      fail(res, 400, 'Published rewards require owner and legal approval, a qualification target, and complete terms.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        `UPDATE referral_rewards SET name = $2, description = $3, qualification_target = $4,
           qualification_terms = $5, campaign_status = $6, availability = $7,
           claim_instructions = $8, terms = $9, owner_approved = $10, legal_reviewed = $11,
           updated_at = now()
         WHERE reward_key = $1
         RETURNING *`,
        [req.params.rewardKey, name, description, qualificationTarget, qualificationTerms,
         campaignStatus, availability, claimInstructions, terms, ownerApproved, legalReviewed],
      )
      if (!result.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'Reward category was not found.')
        return
      }
      await auditAdmin(client, actor.id, 'referral_reward_updated', null, {
        reward_key: req.params.rewardKey,
        campaign_status: campaignStatus,
        owner_approved: ownerApproved,
        legal_reviewed: legalReviewed,
      })
      await client.query('COMMIT')
      res.json(result.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/reward-claims', async (req, res, next) => {
    try {
      const actor = await requireAdmin(req, res, 'rewards')
      if (!actor) return
      const claims = await pool!.query(
        `SELECT c.id, c.user_id, u.email AS user_email, p.full_name AS user_name,
            c.reward_key, r.name AS reward_name, c.status, c.qualification_snapshot,
            c.requested_at, c.reviewed_at, c.review_reason, c.fulfilled_at,
            c.fulfilment_reference, c.acknowledgement
         FROM referral_reward_claims c
         JOIN "user" u ON u.id = c.user_id
         JOIN referral_rewards r ON r.reward_key = c.reward_key
         LEFT JOIN profiles p ON p.id = c.user_id
         ORDER BY c.requested_at DESC LIMIT 500`,
      )
      await auditAdminRead(actor.id, 'admin_viewed_referral_reward_claims', null)
      res.json(claims.rows)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/reward-claims/:claimId/review', async (req, res, next) => {
    const actor = await requireAdmin(req, res, 'rewards', true)
    if (!actor) return
    const body = objectBody(req.body)
    const action = body?.action
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    const fulfilmentReference = typeof body?.fulfilmentReference === 'string'
      ? body.fulfilmentReference.trim()
      : ''
    if ((action !== 'approve' && action !== 'reject' && action !== 'fulfill')
      || reason.length < 5 || reason.length > 1000
      || (action === 'fulfill' && (fulfilmentReference.length < 1 || fulfilmentReference.length > 300))) {
      fail(res, 400, 'Choose a valid claim action, provide a reason, and include a fulfilment reference when fulfilling.')
      return
    }

    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const claim = await client.query(
        `SELECT c.id, c.user_id, c.reward_key, c.status,
            r.campaign_status, r.owner_approved, r.legal_reviewed,
            r.qualification_target, r.qualification_terms
         FROM referral_reward_claims c
         JOIN referral_rewards r ON r.reward_key = c.reward_key
         WHERE c.id = $1
         FOR UPDATE OF c, r`,
        [req.params.claimId],
      )
      if (!claim.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'The reward claim was not found.')
        return
      }
      const current = claim.rows[0]
      const nextStatus = nextRewardClaimStatus(current.status, action)
      if (!nextStatus) {
        await client.query('ROLLBACK')
        fail(res, 409, 'That action is not allowed for the current claim status.')
        return
      }
      let qualifiedCount: number | null = null
      if (action === 'approve') {
        const qualified = await client.query(
          `SELECT count(*)::int AS qualified_count
           FROM referral_relationships WHERE referrer_user_id = $1 AND status = 'qualified'`,
          [current.user_id],
        )
        const currentQualifiedCount: number = qualified.rows[0].qualified_count
        qualifiedCount = currentQualifiedCount
        if (!canRequestRewardClaim({
          campaignStatus: current.campaign_status,
          ownerApproved: current.owner_approved,
          legalReviewed: current.legal_reviewed,
          qualificationTarget: current.qualification_target,
          qualifiedReferralCount: currentQualifiedCount,
        })) {
          await client.query('ROLLBACK')
          fail(res, 409, 'The campaign is not published or the customer no longer meets its eligibility requirements.')
          return
        }
      }

      const updated = await client.query(
        `UPDATE referral_reward_claims SET status = $2,
            reviewed_by = CASE WHEN $2 IN ('approved', 'rejected') THEN $3 ELSE reviewed_by END,
            reviewed_at = CASE WHEN $2 IN ('approved', 'rejected') THEN now() ELSE reviewed_at END,
            review_reason = CASE WHEN $2 IN ('approved', 'rejected') THEN $4 ELSE review_reason END,
            fulfilled_at = CASE WHEN $2 = 'fulfilled' THEN now() ELSE fulfilled_at END,
            fulfilment_reference = CASE WHEN $2 = 'fulfilled' THEN $5 ELSE fulfilment_reference END
         WHERE id = $1 RETURNING id, status`,
        [current.id, nextStatus, actor.id, reason, fulfilmentReference || null],
      )
      const auditDetails = {
        reward_key: current.reward_key,
        previous_status: current.status,
        status: nextStatus,
        reason,
        ...(qualifiedCount === null ? {} : { qualified_referral_count: qualifiedCount }),
        ...(fulfilmentReference ? { fulfilment_reference: fulfilmentReference } : {}),
      }
      await client.query(
        `INSERT INTO referral_reward_audit(
           claim_id, actor_user_id, target_user_id, action, reason, details
         ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [current.id, actor.id, current.user_id, `claim_${nextStatus}`, reason, JSON.stringify(auditDetails)],
      )
      await auditAdmin(client, actor.id, `referral_reward_claim_${nextStatus}`, current.user_id, {
        claim_id: current.id,
        reward_key: current.reward_key,
        previous_status: current.status,
        reason,
      })
      await client.query('COMMIT')
      res.json(updated.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/plans', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'plans')
      if (!user) return
      const result = await pool!.query(
        `SELECT id, name, description, maturity_days, currency, status, package_key, required_amount::text,
          approved_benefits, fees, terms, benefit_status, package_published,
          created_by, updated_by, created_at, updated_at
         FROM investment_plans ORDER BY updated_at DESC`,
      )
      await auditAdminRead(user.id, 'admin_viewed_investment_plans', null)
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })

  app.put('/api/admin/plans', async (req, res, next) => {
    const user = await requireAdmin(req, res, 'plans', true)
    if (!user) return
    const body = objectBody(req.body)
    const id = typeof body?.id === 'string' && body.id ? body.id : null
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const description = typeof body?.description === 'string' ? body.description.trim() : ''
    const status = body?.status
    const maturityDays = Number(body?.maturityDays)
    const currency = typeof body?.currency === 'string' ? body.currency.trim().toUpperCase() : null
    const packageKey = typeof body?.packageKey === 'string' ? body.packageKey : null
    const requiredAmount = body?.requiredAmount == null ? null : String(body.requiredAmount)
    const approvedBenefits = typeof body?.approvedBenefits === 'string' ? body.approvedBenefits.trim() : ''
    const fees = typeof body?.fees === 'string' ? body.fees.trim() : ''
    const terms = typeof body?.terms === 'string' ? body.terms.trim() : ''
    const benefitStatus = body?.benefitStatus
    const packagePublished = body?.packagePublished === true
    if (name.length < 2 || name.length > 100 || description.length > 1000
      || !Number.isInteger(maturityDays) || maturityDays < 1 || maturityDays > 3650
      || !['draft', 'active', 'archived'].includes(String(status))
      || (packageKey !== null && !['starter', 'premium', 'elite'].includes(packageKey))
      || !['owner_review', 'approved'].includes(String(benefitStatus))
      || (approvedBenefits.length > 2000 || fees.length > 1000 || terms.length > 3000)
      || (packagePublished && benefitStatus !== 'approved')
      || (packageKey !== null && (!/^\d{1,20}(?:\.\d{1,18})?$/.test(requiredAmount ?? '') || Number(requiredAmount) <= 0))
      || (currency !== null && !/^[A-Z]{3}$/.test(currency))) {
      fail(res, 400, 'The investment plan details are invalid.')
      return
    }
    const client = await pool!.connect()
    try {
      await client.query('BEGIN')
      const plan = id
        ? await client.query(
          `UPDATE investment_plans SET name = $2, description = $3, status = $4, maturity_days = $5,
             currency = $6, package_key = $8, required_amount = $9, approved_benefits = $10,
             fees = $11, terms = $12, benefit_status = $13, package_published = $14,
             updated_by = $7, updated_at = now()
           WHERE id = $1 RETURNING id, name, description, maturity_days, currency, status,
             package_key, required_amount::text, approved_benefits, fees, terms, benefit_status,
             package_published, created_by, updated_by, created_at, updated_at`,
          [id, name, description, status, maturityDays, currency, user.id, packageKey, requiredAmount,
           approvedBenefits, fees, terms, benefitStatus, packagePublished],
        )
        : await client.query(
          `INSERT INTO investment_plans(name, description, status, maturity_days, currency, package_key,
             required_amount, approved_benefits, fees, terms, benefit_status, package_published,
             created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
           RETURNING id, name, description, maturity_days, currency, status,
             package_key, required_amount::text, approved_benefits, fees, terms, benefit_status,
             package_published, created_by, updated_by, created_at, updated_at`,
          [name, description, status, maturityDays, currency, packageKey, requiredAmount,
           approvedBenefits, fees, terms, benefitStatus, packagePublished, user.id],
        )
      if (!plan.rowCount) {
        await client.query('ROLLBACK')
        fail(res, 404, 'The selected investment plan was not found.')
        return
      }
      await auditAdmin(client, user.id, id ? 'investment_plan_updated' : 'investment_plan_created', null, {
        plan_id: plan.rows[0].id,
        status,
        maturity_days: maturityDays,
        currency,
      })
      await client.query('COMMIT')
      res.json(plan.rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      next(error)
    } finally {
      client.release()
    }
  })

  app.get('/api/admin/activity', async (req, res, next) => {
    try {
      const user = await requireAdmin(req, res, 'activity')
      if (!user) return
      const result = await pool!.query(
        `SELECT l.id, l.actor_user_id, actor.email AS actor_email, l.action_type,
          l.target_user_id, l.details, l.created_at
         FROM admin_activity_logs l LEFT JOIN "user" actor ON actor.id = l.actor_user_id
         ORDER BY l.created_at DESC LIMIT 100`,
      )
      res.json(result.rows)
    } catch (error) {
      next(error)
    }
  })
}
