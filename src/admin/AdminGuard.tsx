import { useEffect, useState } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { getCurrentAdminMembership } from '../lib/adminApi'
import type { AdminRole, AdminRouteContext } from './AdminContext'
import { AdminSecuritySetup } from '../components/AdminSecuritySetup'

const adminRoles: readonly AdminRole[] = ['super_admin', 'admin', 'support_admin', 'finance_admin', 'compliance_officer']

function isAdminRole(value: string | null): value is AdminRole {
  return value !== null && adminRoles.includes(value as AdminRole)
}

export function AdminGuard() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const userId = user?.id ?? ''
  const [check, setCheck] = useState<{
    userId: string
    role: AdminRole | null
    readOnly: boolean
    twoFactorEnabled: boolean
    twoFactorVerified: boolean
    error: string
    complete: boolean
  }>(() => ({ userId, role: null, readOnly: false, twoFactorEnabled: false, twoFactorVerified: false, error: '', complete: false }))
  const currentCheck = check.userId === userId

  useEffect(() => {
    if (!userId) return
    let active = true
    void getCurrentAdminMembership().then((membership) => {
      if (active) {
        setCheck({
          userId,
          role: isAdminRole(membership.role) ? membership.role : null,
          readOnly: membership.readOnly,
          twoFactorEnabled: membership.twoFactorEnabled,
          twoFactorVerified: membership.twoFactorVerified,
          error: '',
          complete: true,
        })
      }
    }).catch((error: unknown) => {
      if (active) {
        setCheck({
          userId,
          role: null,
          readOnly: false,
          twoFactorEnabled: false,
          twoFactorVerified: false,
          error: error instanceof Error ? error.message : 'Administrator access could not be verified.',
          complete: true,
        })
      }
    })
    return () => { active = false }
  }, [userId])

  if (loading) return <main className="account-loading">Checking your secure session…</main>
  if (!user) return <Navigate to="/admin/login" replace state={{ from: location }} />
  if (!user.emailVerified) return <Navigate to="/verify-email" replace />
  if (!currentCheck || !check.complete) return <main className="account-loading">Verifying administrator role…</main>
  if (check.error) {
    return (
      <main className="admin-access-page">
        <section className="admin-access-card">
          <h1>Administrator access unavailable</h1>
          <p role="alert">{check.error}</p>
          <Link to="/admin/login">Return to admin sign in</Link>
        </section>
      </main>
    )
  }
  if (!check.role) {
    return (
      <main className="admin-access-page">
        <section className="admin-access-card">
          <h1>Administrator access required</h1>
          <p>Your authenticated account does not have an active administrator role.</p>
          <Link to="/dashboard">Return to customer dashboard</Link>
        </section>
      </main>
    )
  }
  if (!check.twoFactorEnabled) return <AdminSecuritySetup />
  if (!check.twoFactorVerified) return <AdminSecuritySetup twoFactorEnabled />

  return <Outlet context={{
    role: check.role,
    readOnly: check.readOnly,
    twoFactorEnabled: check.twoFactorEnabled,
    twoFactorVerified: check.twoFactorVerified,
  } satisfies AdminRouteContext} />
}
