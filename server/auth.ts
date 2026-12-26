import { APIError, betterAuth } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'
import { twoFactor } from 'better-auth/plugins'
import { pool } from './db/pool.js'
import { environment, isBackendConfigured } from './env.js'
import { sendAccountEmail, sendSecurityNotice } from './email.js'
import { privateFingerprint } from './privateData.js'
import { normalizeReferralCode, referralAttributionError } from './referralRegistration.js'

const databasePool = pool

export const auth = databasePool && isBackendConfigured()
  ? betterAuth({
    appName: 'Omega Empire',
    baseURL: environment.authUrl,
    basePath: '/api/auth',
    secret: environment.betterAuthSecret,
    database: databasePool,
    trustedOrigins: [environment.appUrl, environment.authUrl],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendAccountEmail(user.email, 'Reset your Omega Empire password', url)
      },
      onPasswordReset: async ({ user }) => {
        await databasePool.query(
          `INSERT INTO auth_security_events(user_id, account_fingerprint, event_type, successful)
           VALUES ($1, $2, 'password_changed', true)`,
          [user.id, privateFingerprint(user.email.toLowerCase(), environment.betterAuthSecret)],
        )
        try {
          await sendSecurityNotice(
            user.email,
            'Omega Empire password changed',
            'Your password was changed. If you did not make this change, contact support immediately and secure your email account.',
          )
        } catch (error) {
          console.error(`Password was reset, but its security notice could not be delivered for user ${user.id}:`, error)
        }
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: false,
      sendVerificationEmail: async ({ user, url }) => {
        await sendAccountEmail(user.email, 'Verify your Omega Empire email', url)
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/email': { window: 60, max: 8 },
        '/sign-up/email': { window: 60 * 60, max: 5 },
        '/request-password-reset': { window: 60 * 60, max: 5 },
        '/send-verification-email': { window: 60 * 60, max: 5 },
        '/two-factor/verify-totp': { window: 60 * 5, max: 5 },
        '/two-factor/verify-backup-code': { window: 60 * 5, max: 5 },
        '/two-factor/enable': { window: 60 * 15, max: 5 },
      },
    },
    plugins: [
      twoFactor({
        issuer: 'Omega Empire',
        twoFactorCookieMaxAge: 5 * 60,
        trustDeviceMaxAge: 0,
        accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 15 * 60 },
      }),
    ],
    disabledPaths: ['/two-factor/send-otp', '/two-factor/verify-otp'],
    advanced: {
      useSecureCookies: environment.production,
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
      defaultCookieAttributes: {
        httpOnly: true,
        secure: environment.production,
        sameSite: 'lax',
        path: '/',
      },
    },
    user: {
      additionalFields: {
        phone: { type: 'string', required: false, input: true },
        referralCode: { type: 'string', required: false, input: true },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const name = typeof user.name === 'string' ? user.name.trim() : ''
            const phone = typeof user.phone === 'string' ? user.phone.trim() : ''
            const normalizedReferral = normalizeReferralCode(user.referralCode)
            const referralCode = normalizedReferral.code
            if (name.length < 2 || name.length > 100) {
              throw APIError.fromStatus('BAD_REQUEST', { message: 'Enter a name between 2 and 100 characters.' })
            }
            if (!normalizedReferral.valid) {
              throw APIError.fromStatus('BAD_REQUEST', { message: 'Referral codes can be up to 32 characters.' })
            }
            if (referralCode) {
              const referral = await databasePool.query(
                `SELECT id FROM profiles WHERE upper(referral_code) = upper($1)`,
                [referralCode],
              )
              const attributionError = referralAttributionError(referral.rows[0]?.id ?? null, user.id)
              if (attributionError === 'invalid_code') {
                throw APIError.fromStatus('BAD_REQUEST', { message: 'The referral code is not valid.' })
              }
              if (attributionError === 'self_referral') {
                throw APIError.fromStatus('BAD_REQUEST', { message: 'An account cannot refer itself.' })
              }
            }
            return { data: { ...user, name, ...(phone ? { phone } : {}), referralCode } }
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            const ipFingerprint = session.ipAddress
              ? privateFingerprint(session.ipAddress, environment.betterAuthSecret)
              : null
            const userAgentFingerprint = session.userAgent
              ? privateFingerprint(session.userAgent, environment.betterAuthSecret)
              : null
            const previousNetwork = await databasePool.query(
              `SELECT ip_fingerprint FROM auth_security_events
               WHERE user_id = $1 AND event_type = 'login_success'
               ORDER BY created_at DESC LIMIT 1`,
              [session.userId],
            )
            const account = await databasePool.query(
              `SELECT lower(email) AS email FROM "user" WHERE id = $1`,
              [session.userId],
            )
            const accountFingerprint = account.rows[0]
              ? privateFingerprint(account.rows[0].email, environment.betterAuthSecret)
              : null
            await databasePool.query(
              `INSERT INTO auth_security_events(user_id, account_fingerprint, ip_fingerprint, user_agent_fingerprint, event_type, successful)
               VALUES ($1, $2, $3, $4, 'login_success', true)`,
              [session.userId, accountFingerprint, ipFingerprint, userAgentFingerprint],
            )
            if (ipFingerprint && previousNetwork.rowCount
              && previousNetwork.rows[0].ip_fingerprint
              && previousNetwork.rows[0].ip_fingerprint !== ipFingerprint) {
              const fingerprint = `new-login-network:${session.userId}:${ipFingerprint}`
              const alert = await databasePool.query(
                `INSERT INTO risk_alerts(fingerprint, subject_user_id, alert_type, severity, summary, evidence)
                 VALUES ($1, $2, 'new_login_network', 'medium', 'Successful sign-in from a network not previously recorded for this account.', $3::jsonb)
                 ON CONFLICT (fingerprint) DO NOTHING RETURNING id`,
                [fingerprint, session.userId, JSON.stringify({ ip_fingerprint: ipFingerprint })],
              )
              if (alert.rowCount) {
                await databasePool.query(
                  `INSERT INTO compliance_cases(case_type, subject_user_id, risk_alert_id, severity, summary, evidence)
                   VALUES ('account_security', $1, $2, 'medium', 'Review a new sign-in network for possible account takeover.', $3::jsonb)`,
                  [session.userId, alert.rows[0].id, JSON.stringify({ signal: 'new_login_network' })],
                )
              }
              await databasePool.query(
                `INSERT INTO auth_security_events(user_id, ip_fingerprint, user_agent_fingerprint, event_type, successful)
                 VALUES ($1, $2, $3, 'new_login_network', true)`,
                [session.userId, ipFingerprint, userAgentFingerprint],
              )
            }
            await databasePool.query(
              `INSERT INTO security_events(user_id, event_type, details)
               VALUES ($1, 'session_created', 'Authenticated session created.')`,
              [session.userId],
            )
            await databasePool.query(
              `INSERT INTO admin_activity_logs(actor_user_id, action_type, target_user_id, details)
               SELECT $1, 'admin_signed_in', $1, '{}'::jsonb
               WHERE EXISTS (
                 SELECT 1 FROM admin_memberships WHERE user_id = $1 AND is_active = true
               )`,
              [session.userId],
            )
            const verifiedAdmin = await databasePool.query(
              `SELECT 1 FROM admin_memberships m
               JOIN "user" u ON u.id = m.user_id
               WHERE m.user_id = $1 AND m.is_active = true AND u."twoFactorEnabled" = true`,
              [session.userId],
            )
            if (verifiedAdmin.rowCount) {
              await databasePool.query(
                `INSERT INTO admin_two_factor_sessions(session_id, user_id)
                 VALUES ($1, $2) ON CONFLICT (session_id) DO UPDATE SET verified_at = now()`,
                [session.id, session.userId],
              )
            }
          },
        },
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/change-password' || !ctx.context.session) return
        const user = await databasePool.query(
          `SELECT id, email FROM "user" WHERE id = $1`,
          [ctx.context.session.user.id],
        )
        if (!user.rowCount) return
        await databasePool.query(
          `INSERT INTO auth_security_events(user_id, account_fingerprint, event_type, successful)
           VALUES ($1, $2, 'password_changed', true)`,
          [user.rows[0].id, privateFingerprint(user.rows[0].email.toLowerCase(), environment.betterAuthSecret)],
        )
        try {
          await sendSecurityNotice(
            user.rows[0].email,
            'Omega Empire password changed',
            'Your password was changed. If you did not make this change, sign out of all devices and contact support immediately.',
          )
        } catch (error) {
          console.error(`Password was changed, but its security notice could not be delivered for user ${user.rows[0].id}:`, error)
        }
      }),
    },
  })
  : null
