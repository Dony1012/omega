import { useCallback, useEffect, useState } from 'react'
import { listAdminLoginHistory, listAdminSessions } from '../lib/adminApi'

function useSecurityResource<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    void load().then((result) => {
      if (active) setData(result)
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Security records could not be loaded.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [load])
  return { data, error, loading }
}

export function AdminSecuritySection() {
  const loadSessions = useCallback(() => listAdminSessions(), [])
  const loadEvents = useCallback(() => listAdminLoginHistory(), [])
  const sessions = useSecurityResource(loadSessions)
  const events = useSecurityResource(loadEvents)

  return (
    <div className="admin-compliance">
      <section className="admin-panel">
        <div className="admin-section-heading"><div><h2>Administrator sessions</h2>
          <p>Only active, two-factor-verified administrator sessions are listed. Session tokens and raw network addresses are not displayed.</p>
        </div></div>
        {sessions.loading ? <p>Loading admin sessions…</p> : sessions.error ? <p role="alert">{sessions.error}</p> : !sessions.data?.length
          ? <p className="admin-empty">No active administrator sessions.</p>
          : <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Administrator</th><th>Device</th><th>Network fingerprint</th><th>2FA verified</th><th>Expires</th></tr></thead>
            <tbody>{sessions.data.map((session) => <tr key={session.session_id}>
              <td><strong>{session.name}</strong><small>{session.email} · {session.user_id}</small></td>
              <td>{session.user_agent || 'Unknown browser'}</td>
              <td>{session.network_fingerprint || 'Unavailable'}</td>
              <td>{new Date(session.verified_at).toLocaleString()}</td>
              <td>{new Date(session.expires_at).toLocaleString()}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
      <section className="admin-panel">
        <div className="admin-section-heading"><div><h2>Login and security history</h2>
          <p>Only keyed fingerprints are retained for network identifiers.</p>
        </div></div>
        {events.loading ? <p>Loading security events…</p> : events.error ? <p role="alert">{events.error}</p> : !events.data?.length
          ? <p className="admin-empty">No authentication events have been recorded.</p>
          : <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Account</th><th>Event</th><th>Result</th><th>Network fingerprint</th><th>Date</th></tr></thead>
            <tbody>{events.data.map((event) => <tr key={event.id}>
              <td>{event.email || event.user_id || 'Unmatched login attempt'}</td>
              <td>{event.event_type.replaceAll('_', ' ')}</td>
              <td>{event.successful ? 'Successful' : 'Not successful'}</td>
              <td>{event.ip_fingerprint || 'Unavailable'}</td>
              <td>{new Date(event.created_at).toLocaleString()}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </div>
  )
}
