import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import { AuthContext, type AuthContextValue, type AuthResult, type AuthSession, type AuthUser } from './AuthContext'

interface SessionResponse {
  session: AuthSession
  user: AuthUser
}

interface BackendHealth {
  configured: boolean
}

function authErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The authentication provider could not complete the request.'
}

async function runAuthAction(action: () => Promise<AuthResult>): Promise<AuthResult> {
  try {
    return await action()
  } catch (error) {
    return { ok: false, message: authErrorMessage(error) }
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const location = useLocation()
  const [session, setSession] = useState<AuthSession | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [configured, setConfigured] = useState(false)
  const [initializationError, setInitializationError] = useState<string | null>(null)
  const recoveryPending = location.pathname === '/reset-password'
    && new URLSearchParams(location.search).has('token')

  const refreshSession = useCallback(async () => {
    const result = await apiRequest<SessionResponse | null>('/api/auth/get-session')
    setSession(result?.session ?? null)
    setUser(result?.user ?? null)
  }, [])

  useEffect(() => {
    let active = true
    void apiRequest<BackendHealth>('/api/health').then(async (health) => {
      if (!active) return
      setConfigured(health.configured)
      if (!health.configured) {
        setSession(null)
        setUser(null)
        setInitializationError('Render authentication is unavailable until the database, migrations, secret, application URLs, and email delivery are configured.')
        setLoading(false)
        return
      }
      const current = await apiRequest<SessionResponse | null>('/api/auth/get-session')
      if (!active) return
      setSession(current?.session ?? null)
      setUser(current?.user ?? null)
      setInitializationError(null)
      setLoading(false)
    }).catch((error: unknown) => {
      if (!active) return
      setSession(null)
      setUser(null)
      setConfigured(false)
      setInitializationError(`Unable to connect to the authentication service: ${authErrorMessage(error)}`)
      setLoading(false)
    })
    return () => { active = false }
  }, [])

  const value = useMemo<AuthContextValue>(() => ({
    user,
    session,
    loading,
    configured,
    initializationError,
    recoveryPending,
    signIn: (email, password) => runAuthAction(async () => {
      if (!configured) return { ok: false, message: 'Render authentication is not configured.' }
      const result = await apiRequest<{ twoFactorRedirect?: boolean }>('/api/auth/sign-in/email', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      })
      if (result.twoFactorRedirect) {
        return { ok: false, message: 'Enter your authenticator code to finish signing in.', twoFactorRequired: true }
      }
      await refreshSession()
      return { ok: true, message: 'Signed in.' }
    }),
    verifyTwoFactorCode: (code) => runAuthAction(async () => {
      if (!configured) return { ok: false, message: 'Render authentication is not configured.' }
      const backupCode = !/^\d{6,8}$/.test(code.trim())
      await apiRequest(
        backupCode ? '/api/auth/two-factor/verify-backup-code' : '/api/auth/two-factor/verify-totp',
        { method: 'POST', body: JSON.stringify({ code: code.trim(), trustDevice: false }) },
      )
      await refreshSession()
      return { ok: true, message: 'Two-factor verification complete.' }
    }),
    signUp: (details) => runAuthAction(async () => {
      if (!configured) return { ok: false, message: 'Render authentication is not configured.' }
      await apiRequest('/api/auth/sign-up/email', {
        method: 'POST',
        body: JSON.stringify({
          name: details.fullName.trim(),
          email: details.email.trim(),
          password: details.password,
          referralCode: details.referralCode.trim() || undefined,
          callbackURL: `${window.location.origin}/verify-email?verified=true`,
        }),
      })
      return { ok: true, message: 'Check your email for a verification link before signing in.' }
    }),
    signOut: () => runAuthAction(async () => {
      if (!configured) return { ok: false, message: 'Render authentication is not configured.' }
      await apiRequest('/api/auth/sign-out', { method: 'POST', body: JSON.stringify({}) })
      setSession(null)
      setUser(null)
      return { ok: true, message: 'Signed out.' }
    }),
    requestPasswordReset: (email) => runAuthAction(async () => {
      if (!configured) return { ok: false, message: 'Render authentication is not configured.' }
      await apiRequest('/api/auth/request-password-reset', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), redirectTo: `${window.location.origin}/reset-password` }),
      })
      return { ok: true, message: 'If an account exists for this address, password reset instructions will be sent.' }
    }),
    updatePassword: (password) => runAuthAction(async () => {
      if (!configured) return { ok: false, message: 'Render authentication is not configured.' }
      const token = new URLSearchParams(window.location.search).get('token')
      if (!token) return { ok: false, message: 'The password reset link is missing or expired. Request a new link.' }
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword: password, token }),
      })
      await refreshSession()
      return { ok: true, message: 'Password updated. You can now sign in.' }
    }),
    resendVerification: (email) => runAuthAction(async () => {
      if (!configured) return { ok: false, message: 'Render authentication is not configured.' }
      await apiRequest('/api/auth/send-verification-email', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), callbackURL: `${window.location.origin}/verify-email?verified=true` }),
      })
      return { ok: true, message: 'If the address needs verification, a link will be sent.' }
    }),
  }), [configured, initializationError, loading, recoveryPending, refreshSession, session, user])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
