import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './useAuth'

export function RequireAuth() {
  const { loading, user } = useAuth()
  const location = useLocation()

  if (loading) {
    return <main className="account-loading" aria-live="polite">Checking your secure session…</main>
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  if (!user.emailVerified) {
    return <Navigate to="/verify-email" replace />
  }

  return <Outlet />
}
