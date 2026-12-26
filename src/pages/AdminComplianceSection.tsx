import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  changeCustomerAccountStatus, createDataRetentionPolicy, createRegulatoryReport, downloadKycDocument, getKycApplication, listComplianceAlerts,
  listComplianceCases, listKycApplications, listRegulatoryReports, resolveComplianceAlert,
  listDataRetentionPolicies, reviewKycApplication, updateComplianceCase, updateDataRetentionPolicy,
  type ComplianceAlert, type ComplianceCase, type KycApplicationDetail, type KycQueueItem,
  type DataRetentionPolicy, type RegulatoryReport,
} from '../lib/complianceApi'

type ComplianceTab = 'kyc' | 'alerts' | 'cases' | 'reports' | 'retention'

function ComplianceNotice({ message, error = false }: { message: string; error?: boolean }) {
  if (!message) return null
  return <div className={error ? 'admin-notice admin-notice-error' : 'admin-notice'} role={error ? 'alert' : 'status'}>{message}</div>
}

export function AdminComplianceSection() {
  const [tab, setTab] = useState<ComplianceTab>('kyc')
  const [kyc, setKyc] = useState<KycQueueItem[]>([])
  const [alerts, setAlerts] = useState<ComplianceAlert[]>([])
  const [cases, setCases] = useState<ComplianceCase[]>([])
  const [reports, setReports] = useState<RegulatoryReport[]>([])
  const [retentionPolicies, setRetentionPolicies] = useState<DataRetentionPolicy[]>([])
  const [selected, setSelected] = useState<KycApplicationDetail | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [decision, setDecision] = useState('in_review')
  const [reason, setReason] = useState('')
  const [caseStatus, setCaseStatus] = useState('under_review')
  const [report, setReport] = useState({
    caseId: '',
    reportType: '',
    jurisdiction: '',
    status: 'draft',
    externalReference: '',
    notes: '',
  })
  const [retention, setRetention] = useState({
    dataCategory: '',
    jurisdiction: '',
    retentionDays: '',
    legalBasis: '',
    status: 'draft' as 'draft' | 'approved',
    reason: '',
  })
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const loadRecords = useCallback(async () => {
    const [kycItems, riskAlerts, caseItems, reportItems, policies] = await Promise.all([
        listKycApplications(),
        listComplianceAlerts('open'),
        listComplianceCases(''),
        listRegulatoryReports(),
        listDataRetentionPolicies(),
    ])
    return { kycItems, riskAlerts, caseItems, reportItems, policies }
  }, [])

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const records = await loadRecords()
      setKyc(records.kycItems)
      setAlerts(records.riskAlerts)
      setCases(records.caseItems)
      setReports(records.reportItems)
      setRetentionPolicies(records.policies)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Compliance records could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [loadRecords])

  useEffect(() => {
    let active = true
    void loadRecords().then((records) => {
      if (!active) return
      setKyc(records.kycItems)
      setAlerts(records.riskAlerts)
      setCases(records.caseItems)
      setReports(records.reportItems)
      setRetentionPolicies(records.policies)
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Compliance records could not be loaded.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [loadRecords])

  async function selectApplication(applicationId: string) {
    setSelectedId(applicationId)
    setSelected(null)
    setMessage('')
    setError('')
    try {
      setSelected(await getKycApplication(applicationId))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Private KYC details could not be loaded.')
    }
  }

  async function downloadDocument(documentId: string) {
    try {
      const blob = await downloadKycDocument(documentId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'identity-document'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Private document could not be downloaded.')
    }
  }

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedId) return
    setBusy(true)
    setError('')
    try {
      await reviewKycApplication(selectedId, { status: decision, reason })
      setMessage(`KYC decision recorded: ${decision.replaceAll('_', ' ')}.`)
      setSelectedId('')
      setSelected(null)
      setReason('')
      await reload()
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'KYC review could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function resolveAlert(alertId: string, status: 'resolved' | 'dismissed') {
    const alertReason = window.prompt(`Enter a specific reason to ${status} this alert:`)?.trim() ?? ''
    if (alertReason.length < 5) return
    setBusy(true)
    setError('')
    try {
      await resolveComplianceAlert(alertId, { status, reason: alertReason })
      setMessage(`Risk alert ${status}.`)
      await reload()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Risk alert could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function updateCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = event.currentTarget.dataset.caseId
    if (!target) return
    setBusy(true)
    setError('')
    try {
      await updateComplianceCase(target, { status: caseStatus, reason })
      setMessage(`Compliance case updated: ${caseStatus.replaceAll('_', ' ')}.`)
      setReason('')
      await reload()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Compliance case could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function changeAccountStatus(item: ComplianceCase) {
    if (!item.subject_user_id || !['active', 'suspended'].includes(String(item.account_status))) return
    const status = item.account_status === 'active' ? 'suspended' : 'active'
    const reason = window.prompt(`Enter a specific reason to mark this account ${status}:`)?.trim() ?? ''
    if (reason.length < 5) return
    if (!window.confirm(`Confirm account status change to ${status}? ${status === 'suspended' ? 'All active sessions will be revoked.' : ''}`)) return
    setBusy(true)
    setError('')
    try {
      await changeCustomerAccountStatus(item.subject_user_id, { status, reason })
      setMessage(`Customer account marked ${status}.`)
      await reload()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Account status could not be changed.')
    } finally {
      setBusy(false)
    }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await createRegulatoryReport(report)
      setMessage('Reporting register entry saved. External filing is not performed by this application.')
      setReport({ caseId: '', reportType: '', jurisdiction: '', status: 'draft', externalReference: '', notes: '' })
      await reload()
    } catch (reportError) {
      setError(reportError instanceof Error ? reportError.message : 'Regulatory report record could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function submitRetentionPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await createDataRetentionPolicy({
        ...retention,
        jurisdiction: retention.jurisdiction.toUpperCase(),
        retentionDays: retention.retentionDays ? Number(retention.retentionDays) : null,
      })
      setMessage('Retention policy record saved. Automated deletion is not enabled.')
      setRetention({ dataCategory: '', jurisdiction: '', retentionDays: '', legalBasis: '', status: 'draft', reason: '' })
      await reload()
    } catch (policyError) {
      setError(policyError instanceof Error ? policyError.message : 'Retention policy could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function changeRetentionPolicy(policy: DataRetentionPolicy, status: string) {
    const reason = window.prompt(`Explain why this policy is being marked ${status}:`)?.trim() ?? ''
    if (reason.length < 5) return
    setBusy(true)
    setError('')
    try {
      await updateDataRetentionPolicy(policy.id, { status, reason })
      setMessage(`Retention policy marked ${status}.`)
      await reload()
    } catch (policyError) {
      setError(policyError instanceof Error ? policyError.message : 'Retention policy could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  const tabs: Array<{ id: ComplianceTab; label: string }> = [
    { id: 'kyc', label: `KYC (${kyc.length})` },
    { id: 'alerts', label: `Risk alerts (${alerts.length})` },
    { id: 'cases', label: `Cases (${cases.filter((item) => item.status !== 'closed').length})` },
    { id: 'reports', label: 'Reporting register' },
    { id: 'retention', label: 'Data retention' },
  ]

  return (
    <section className="admin-compliance">
      <div className="admin-panel">
        <div className="admin-section-heading">
          <div><h2>Compliance and fraud monitoring</h2>
            <p>Restricted to compliance officers and super administrators. Alerts require human assessment; they do not automatically block accounts or establish wrongdoing.</p>
          </div>
          <button className="admin-button admin-button-outline" type="button" onClick={() => void reload()} disabled={loading}>Refresh records</button>
        </div>
        <div className="admin-compliance-tabs" role="tablist" aria-label="Compliance sections">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id}
            className={tab === item.id ? 'admin-nav-item active' : 'admin-nav-item'} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </div>
        <ComplianceNotice message={error} error />
        <ComplianceNotice message={message} />
        {loading && <p className="admin-empty">Loading restricted compliance records…</p>}
      </div>

      {!loading && tab === 'kyc' && (
        <section className="admin-panel">
          <div className="admin-section-heading"><div><h3>Identity verification queue</h3><p>Document access is audited and streamed only after server-side role checks.</p></div></div>
          {kyc.length === 0 ? <p className="admin-empty">No KYC applications are recorded.</p> : (
            <div className="admin-table-wrap"><table className="admin-table">
              <thead><tr><th>Applicant</th><th>Status</th><th>Documents</th><th>Submitted</th><th></th></tr></thead>
              <tbody>{kyc.map((item) => <tr key={item.application_id}>
                <td><strong>{item.full_name || item.email}</strong><small>{item.email} · {item.user_id}</small></td>
                <td><span className={`admin-status admin-status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span></td>
                <td>{item.document_count}</td>
                <td>{item.submitted_at ? new Date(item.submitted_at).toLocaleString() : 'Not submitted'}</td>
                <td><button className="admin-text-button" type="button" onClick={() => void selectApplication(item.application_id)}>Review identity</button></td>
              </tr>)}</tbody>
            </table></div>
          )}
          {selectedId && <section className="admin-user-detail">
            <div className="admin-section-heading"><div><h3>Private identity details</h3><p>Access is recorded in the administrative audit log.</p></div>
              <button className="admin-text-button" type="button" onClick={() => { setSelectedId(''); setSelected(null) }}>Close</button>
            </div>
            {!selected && !error && <p>Loading encrypted KYC details…</p>}
            {selected && <>
              <dl className="admin-user-fields">
                <div><dt>Legal name</dt><dd>{selected.legal_data.legalName}</dd></div>
                <div><dt>Date of birth</dt><dd>{selected.legal_data.dateOfBirth}</dd></div>
                <div><dt>ID type</dt><dd>{selected.legal_data.governmentIdType.replaceAll('_', ' ')}</dd></div>
                <div><dt>Address</dt><dd>{Object.values(selected.legal_data.address).filter(Boolean).join(', ')}</dd></div>
                <div><dt>Additional information</dt><dd>{selected.legal_data.additionalInformation || '—'}</dd></div>
              </dl>
              {selected.documents.map((document) => <div className="admin-document-row" key={document.id}>
                <span>{document.document_type.replaceAll('_', ' ')} · {document.content_type} · {(document.byte_length / 1024).toFixed(0)} KB</span>
                <button className="admin-text-button" type="button" onClick={() => void downloadDocument(document.id)}>Download privately</button>
              </div>)}
              <form className="admin-plan-form" onSubmit={(event) => void submitReview(event)}>
                <label><span>Review outcome</span><select value={decision} onChange={(event) => setDecision(event.target.value)}>
                  <option value="in_review">Continue review</option>
                  <option value="additional_info_required">Request additional information</option>
                  <option value="verified">Approve verified identity</option>
                  <option value="rejected">Reject incomplete / invalid application</option>
                </select></label>
                <label><span>Specific reason / applicant message</span><textarea required minLength={5} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
                <p>Submitting this decision requires a current administrator session with two-factor authentication.</p>
                <button className="admin-button admin-button-gold" type="submit" disabled={busy}>Confirm KYC review</button>
              </form>
            </>}
          </section>}
        </section>
      )}

      {!loading && tab === 'alerts' && (
        <section className="admin-panel">
          <h3>Open AML and fraud alerts</h3>
          <p>Signals use transaction frequency and security events, not jurisdiction-specific monetary thresholds. Human review is required.</p>
          {alerts.length === 0 ? <p className="admin-empty">No open risk alerts.</p> : alerts.map((alert) => (
            <article className="admin-compliance-record" key={alert.id}>
              <div><span className={`admin-status admin-status-${alert.severity}`}>{alert.severity}</span>
                <span className="admin-status">{alert.alert_type.replaceAll('_', ' ')}</span>
                <h4>{alert.summary}</h4>
                <p>{alert.full_name || alert.email || 'Unidentified account'} · {new Date(alert.created_at).toLocaleString()}</p>
                <code>{JSON.stringify(alert.evidence)}</code>
              </div>
              <div className="admin-form-actions">
                <button className="admin-button admin-button-outline" type="button" disabled={busy} onClick={() => void resolveAlert(alert.id, 'dismissed')}>Dismiss with reason</button>
                <button className="admin-button admin-button-gold" type="button" disabled={busy} onClick={() => void resolveAlert(alert.id, 'resolved')}>Resolve with reason</button>
              </div>
            </article>
          ))}
        </section>
      )}

      {!loading && tab === 'cases' && (
        <section className="admin-panel">
          <h3>Compliance case management</h3>
          {cases.length === 0 ? <p className="admin-empty">No compliance cases are recorded.</p> : cases.map((item) => (
            <article className="admin-compliance-record" key={item.id}>
              <div><span className={`admin-status admin-status-${item.severity}`}>{item.severity}</span>
                <span className="admin-status">{item.case_type}</span>
                <h4>{item.case_reference} · {item.summary}</h4>
                <p>{item.full_name || item.email || item.subject_user_id || 'No identified subject'} · {item.status.replaceAll('_', ' ')}</p>
                <code>{JSON.stringify(item.evidence)}</code>
              </div>
              {item.status !== 'closed' && <form className="admin-form-actions" data-case-id={item.id} onSubmit={(event) => void updateCase(event)}>
                <select aria-label="Case status" value={caseStatus} onChange={(event) => setCaseStatus(event.target.value)}>
                  <option value="assigned">Assign to me</option><option value="under_review">Under review</option>
                  <option value="awaiting_information">Awaiting information</option><option value="closed">Close case</option>
                </select>
                <input aria-label="Case action reason" required minLength={5} maxLength={1000} placeholder="Reason" value={reason} onChange={(event) => setReason(event.target.value)} />
                <button className="admin-button admin-button-outline" type="submit" disabled={busy}>Save case update</button>
              </form>}
              {item.subject_user_id && ['active', 'suspended'].includes(String(item.account_status)) && <button className="admin-button admin-button-outline" type="button" disabled={busy}
                onClick={() => void changeAccountStatus(item)}>
                {item.account_status === 'active' ? 'Suspend customer with reason' : 'Reactivate customer with reason'}
              </button>}
              {item.closure_reason && <p>Closure reason: {item.closure_reason}</p>}
            </article>
          ))}
        </section>
      )}

      {!loading && tab === 'reports' && (
        <section className="admin-panel">
          <div className="admin-section-heading"><div><h3>Regulatory reporting register</h3>
            <p>Records actions taken outside this app; the platform does not determine legal duties or file reports with regulators.</p>
          </div></div>
          <form className="admin-plan-form" onSubmit={(event) => void submitReport(event)}>
            <label><span>Related case (optional)</span><select value={report.caseId} onChange={(event) => setReport((current) => ({ ...current, caseId: event.target.value }))}>
              <option value="">No case selected</option>{cases.map((item) => <option value={item.id} key={item.id}>{item.case_reference}</option>)}
            </select></label>
            <label><span>Report type</span><input required minLength={2} maxLength={100} value={report.reportType} onChange={(event) => setReport((current) => ({ ...current, reportType: event.target.value }))} /></label>
            <label><span>Jurisdiction code</span><input required minLength={2} maxLength={20} value={report.jurisdiction} onChange={(event) => setReport((current) => ({ ...current, jurisdiction: event.target.value.toUpperCase() }))} /></label>
            <label><span>Record status</span><select value={report.status} onChange={(event) => setReport((current) => ({ ...current, status: event.target.value }))}>
              <option value="draft">Draft</option><option value="approved">Approved internally</option><option value="submitted">Submitted externally</option>
            </select></label>
            {report.status === 'submitted' && <label><span>External submission reference</span><input required maxLength={200} value={report.externalReference} onChange={(event) => setReport((current) => ({ ...current, externalReference: event.target.value }))} /></label>}
            <label><span>Notes / confirmation reason</span><textarea rows={3} maxLength={2000}
              required={report.status !== 'draft'} minLength={report.status !== 'draft' ? 5 : undefined}
              value={report.notes} onChange={(event) => setReport((current) => ({ ...current, notes: event.target.value }))} /></label>
            <button className="admin-button admin-button-gold" type="submit" disabled={busy}>Record compliance action</button>
          </form>
          <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Type</th><th>Jurisdiction</th><th>Status</th><th>External reference</th><th>Recorded</th></tr></thead>
            <tbody>{reports.map((item) => <tr key={item.id}>
              <td>{item.report_type}<small>{item.case_reference || item.case_id || 'No case'}</small></td>
              <td>{item.jurisdiction}</td><td>{item.status}</td><td>{item.external_reference || '—'}</td>
              <td>{new Date(item.created_at).toLocaleString()}</td>
            </tr>)}</tbody>
          </table></div>
        </section>
      )}

      {!loading && tab === 'retention' && (
        <section className="admin-panel">
          <div className="admin-section-heading"><div><h3>Data retention policy register</h3>
            <p>Policy records are not legal advice. No records are automatically purged; approve jurisdiction-specific retention only after professional review.</p>
          </div></div>
          <form className="admin-plan-form" onSubmit={(event) => void submitRetentionPolicy(event)}>
            <label><span>Data category</span><input required minLength={2} maxLength={100} value={retention.dataCategory}
              onChange={(event) => setRetention((current) => ({ ...current, dataCategory: event.target.value }))} /></label>
            <label><span>Jurisdiction code</span><input required minLength={2} maxLength={20} value={retention.jurisdiction}
              onChange={(event) => setRetention((current) => ({ ...current, jurisdiction: event.target.value.toUpperCase() }))} /></label>
            <label><span>Retention days (leave blank if not yet established)</span><input type="number" min={1} max={36500}
              value={retention.retentionDays} onChange={(event) => setRetention((current) => ({ ...current, retentionDays: event.target.value }))} /></label>
            <label><span>Legal basis / review note</span><textarea required minLength={5} maxLength={2000} rows={3} value={retention.legalBasis}
              onChange={(event) => setRetention((current) => ({ ...current, legalBasis: event.target.value }))} /></label>
            <label><span>Policy status</span><select value={retention.status} onChange={(event) => setRetention((current) => ({ ...current, status: event.target.value as 'draft' | 'approved' }))}>
              <option value="draft">Draft</option><option value="approved">Approved after legal review</option>
            </select></label>
            {retention.status === 'approved' && <label><span>Approval reason</span><input required minLength={5} maxLength={1000} value={retention.reason}
              onChange={(event) => setRetention((current) => ({ ...current, reason: event.target.value }))} /></label>}
            <button className="admin-button admin-button-gold" type="submit" disabled={busy}>Record retention policy</button>
          </form>
          {retentionPolicies.length === 0 ? <p className="admin-empty">No data-retention policies are recorded.</p> : (
            <div className="admin-table-wrap"><table className="admin-table">
              <thead><tr><th>Category</th><th>Jurisdiction</th><th>Duration</th><th>Status</th><th>Legal basis</th><th></th></tr></thead>
              <tbody>{retentionPolicies.map((policy) => <tr key={policy.id}>
                <td>{policy.data_category}</td><td>{policy.jurisdiction}</td>
                <td>{policy.retention_days ? `${policy.retention_days} days` : 'Not set'}</td>
                <td>{policy.status}</td><td>{policy.legal_basis}</td>
                <td><button className="admin-text-button" type="button" disabled={busy}
                  onClick={() => void changeRetentionPolicy(policy, policy.status === 'approved' ? 'suspended' : 'approved')}>
                  {policy.status === 'approved' ? 'Suspend' : 'Approve / activate'}
                </button></td>
              </tr>)}</tbody>
            </table></div>
          )}
        </section>
      )}
    </section>
  )
}
