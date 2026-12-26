import { useState, type FormEvent } from 'react'
import { apiRequest } from '../lib/api'

export function TwoFactorSettings({
  enabled,
  adminRequired = false,
  onEnabled,
  onDisabled,
}: {
  enabled: boolean
  adminRequired?: boolean
  onEnabled?: () => void
  onDisabled?: () => void
}) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [totpUri, setTotpUri] = useState('')
  const [backupCodes, setBackupCodes] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  async function beginSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setMessage('')
    try {
      const setup = await apiRequest<{ totpURI: string; backupCodes: string[] }>('/api/auth/two-factor/enable', {
        method: 'POST',
        body: JSON.stringify({ password, method: 'totp', issuer: 'Omega Empire' }),
      })
      setTotpUri(setup.totpURI)
      setBackupCodes(setup.backupCodes)
      setMessage('Add this key to an authenticator app, then enter its current code to confirm setup.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Two-factor setup could not be started.')
    } finally {
      setPending(false)
    }
  }

  async function verifySetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setMessage('')
    try {
      await apiRequest('/api/auth/two-factor/verify-totp', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim(), trustDevice: false }),
      })
      setTotpUri('')
      setBackupCodes([])
      setPassword('')
      setCode('')
      setMessage('Two-factor authentication is enabled.')
      onEnabled?.()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The authenticator code could not be verified.')
    } finally {
      setPending(false)
    }
  }

  async function disable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setMessage('')
    try {
      await apiRequest('/api/auth/two-factor/disable', {
        method: 'POST',
        body: JSON.stringify({ password }),
      })
      setPassword('')
      setMessage('Two-factor authentication is disabled.')
      onDisabled?.()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Two-factor authentication could not be disabled.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="dashboard-card">
      <h3>{adminRequired ? 'Mandatory administrator 2FA' : 'Two-factor authentication'}</h3>
      <p>{enabled
        ? 'An authenticator app is enabled for this account. Keep your backup codes private.'
        : 'Protect sign-in with a time-based code from an authenticator app.'}</p>
      {!enabled && !totpUri && (
        <form className="auth-form" onSubmit={(event) => void beginSetup(event)}>
          <label className="auth-field"><span>Confirm your password</span>
            <input type="password" autoComplete="current-password" required value={password}
              onChange={(event) => setPassword(event.target.value)} />
          </label>
          <button className="button button-gold auth-submit" type="submit" disabled={pending}>
            {pending ? 'Starting…' : 'Set up authenticator'}
          </button>
        </form>
      )}
      {!enabled && totpUri && (
        <>
          <p>Authenticator setup key: <code>{new URL(totpUri).searchParams.get('secret')}</code></p>
          {backupCodes.length > 0 && <div className="two-factor-backup-codes">
            <strong>Save these one-time backup codes now. They will not be shown again.</strong>
            <code>{backupCodes.join('  ·  ')}</code>
          </div>}
          <form className="auth-form" onSubmit={(event) => void verifySetup(event)}>
            <label className="auth-field"><span>Current authenticator code</span>
              <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" required
                value={code} onChange={(event) => setCode(event.target.value)} />
            </label>
            <button className="button button-gold auth-submit" type="submit" disabled={pending}>
              {pending ? 'Verifying…' : 'Confirm 2FA'}
            </button>
          </form>
        </>
      )}
      {enabled && !adminRequired && (
        <form className="auth-form" onSubmit={(event) => void disable(event)}>
          <label className="auth-field"><span>Confirm password to disable 2FA</span>
            <input type="password" autoComplete="current-password" required value={password}
              onChange={(event) => setPassword(event.target.value)} />
          </label>
          <button className="button auth-submit" type="submit" disabled={pending}>
            {pending ? 'Updating…' : 'Disable 2FA'}
          </button>
        </form>
      )}
      {message && <p className="form-notice" role="status">{message}</p>}
    </section>
  )
}
