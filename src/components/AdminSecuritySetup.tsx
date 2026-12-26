import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { TwoFactorSettings } from './TwoFactorSettings'

export function AdminSecuritySetup({ twoFactorEnabled = false }: { twoFactorEnabled?: boolean }) {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')

  async function returnToSignIn() {
    const result = await signOut()
    if (!result.ok) {
      setError(result.message)
      return
    }
    navigate('/admin/login', { replace: true })
  }

  return (
    <main className="admin-access-page">
      <section className="admin-access-card">
        <h1>{twoFactorEnabled ? 'Administrator verification required' : 'Secure administrator access'}</h1>
        {twoFactorEnabled
          ? <p>This session has not completed administrator two-factor verification. Sign out and sign in again using your authenticator code.</p>
          : <p>Administrator access is unavailable until an authenticator is configured and verified.</p>}
        {!twoFactorEnabled && <TwoFactorSettings
          enabled={false}
          adminRequired
          onEnabled={() => void returnToSignIn()}
        />}
        {error && <p role="alert">{error}</p>}
        <button className="admin-button admin-button-outline" type="button" onClick={() => void returnToSignIn()}>
          Sign out and continue
        </button>
        <Link to="/">Return to public website</Link>
      </section>
    </main>
  )
}
