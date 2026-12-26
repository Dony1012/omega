import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '../lib/api'
import { TwoFactorSettings } from './TwoFactorSettings'

interface SessionInfo {
  id: string
  created_at: string
  expires_at: string
  user_agent: string | null
  networkFingerprint: string | null
  current: boolean
}

export function SecurityCenter({ email }: { email: string }) {
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false)
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const [security, sessions] = await Promise.all([
      apiRequest<{ twoFactorEnabled: boolean }>('/api/security/status'),
      apiRequest<SessionInfo[]>('/api/security/sessions'),
    ])
    return { twoFactorEnabled: security.twoFactorEnabled, sessions }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const current = await load()
      setTwoFactorEnabled(current.twoFactorEnabled)
      setSessions(current.sessions)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Security details could not be loaded.')
    }
  }, [load])

  useEffect(() => {
    let active = true
    void load().then((current) => {
      if (!active) return
      setTwoFactorEnabled(current.twoFactorEnabled)
      setSessions(current.sessions)
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'Security details could not be loaded.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [load])

  async function revokeOthers() {
    try {
      const result = await apiRequest<{ revoked: number }>('/api/security/sessions/revoke-others', {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setMessage(`${result.revoked} other session(s) revoked.`)
      await refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Other sessions could not be revoked.')
    }
  }

  async function revokeAll() {
    if (!window.confirm('Sign out this account on every device, including this one?')) return
    try {
      await apiRequest('/api/security/sessions/revoke-all', { method: 'POST', body: JSON.stringify({}) })
      window.location.assign('/login')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'All sessions could not be revoked.')
    }
  }

  return (
    <>
      <section className="dashboard-card">
        <h2>Account security</h2>
        <dl className="dashboard-details">
          <div><dt>Sign-in email</dt><dd>{email}</dd></div>
          <div><dt>Active sessions</dt><dd>{loading ? 'Loading…' : sessions.length}</dd></div>
          <div><dt>Two-factor authentication</dt><dd>{twoFactorEnabled ? 'Enabled' : 'Not enabled'}</dd></div>
        </dl>
        {message && <p className="form-notice" role="status">{message}</p>}
        {!loading && sessions.length > 1 && <div className="dashboard-security-actions">
          <button className="button dashboard-secondary-link" type="button" onClick={() => void revokeOthers()}>Sign out other devices</button>
          <button className="button dashboard-secondary-link" type="button" onClick={() => void revokeAll()}>Sign out all devices</button>
        </div>}
      </section>
      <TwoFactorSettings
        enabled={twoFactorEnabled}
        onEnabled={() => { setTwoFactorEnabled(true); void refresh() }}
        onDisabled={() => { setTwoFactorEnabled(false); void refresh() }}
      />
      <section className="dashboard-card">
        <div className="dashboard-section-heading"><div><h3>Active sessions</h3><p>Session tokens are never displayed. Network fingerprints are one-way keyed identifiers.</p></div></div>
        {loading ? <p>Loading sessions…</p> : sessions.length === 0 ? <p>No active sessions were returned.</p> : (
          <ul className="dashboard-notifications">
            {sessions.map((session) => <li key={session.id}>
              <div><strong>{session.current ? 'This device' : 'Other device'}</strong>
                <p>{session.user_agent || 'Unknown browser'}{session.networkFingerprint ? ` · Network ${session.networkFingerprint}` : ''}</p>
                <small>Created {new Date(session.created_at).toLocaleString()} · Expires {new Date(session.expires_at).toLocaleString()}</small>
              </div>
            </li>)}
          </ul>
        )}
      </section>
    </>
  )
}
