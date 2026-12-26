import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { apiRequest } from '../lib/api'

interface KycStatus {
  application: {
    id: string
    status: string
    submitted_at: string | null
    reviewed_at: string | null
    review_reason: string | null
    legal_data: {
      legalName: string
      dateOfBirth: string
      governmentIdType: string
      address: {
        addressLine1: string
        addressLine2: string
        city: string
        region: string
        postalCode: string
        country: string
      }
      additionalInformation: string
    } | null
  } | null
  documents: Array<{ id: string; document_type: string; content_type: string; byte_length: number; uploaded_at: string }>
  encryptionConfigured: boolean
}

const emptyFields = {
  legalName: '',
  dateOfBirth: '',
  governmentIdType: 'passport',
  addressLine1: '',
  addressLine2: '',
  city: '',
  region: '',
  postalCode: '',
  country: '',
  additionalInformation: '',
}

export function IdentityVerificationSection() {
  const [data, setData] = useState<KycStatus | null>(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [fields, setFields] = useState(emptyFields)
  const [files, setFiles] = useState<Record<string, File | null>>({
    identity_front: null,
    identity_back: null,
    proof_of_address: null,
  })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => apiRequest<KycStatus>('/api/kyc/status'), [])
  const applyStatus = useCallback((status: KycStatus) => {
    setData(status)
    const legalData = status.application?.legal_data
    if (legalData) {
      setFields({
        legalName: legalData.legalName,
        dateOfBirth: legalData.dateOfBirth,
        governmentIdType: legalData.governmentIdType,
        addressLine1: legalData.address.addressLine1,
        addressLine2: legalData.address.addressLine2,
        city: legalData.address.city,
        region: legalData.address.region,
        postalCode: legalData.address.postalCode,
        country: legalData.address.country,
        additionalInformation: legalData.additionalInformation,
      })
    }
  }, [])

  useEffect(() => {
    let active = true
    void load().then((status) => {
      if (active) applyStatus(status)
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Identity verification status could not be loaded.')
    })
    return () => { active = false }
  }, [applyStatus, load])

  const status = data?.application?.status ?? 'not_started'
  const editable = ['not_started', 'draft', 'additional_info_required', 'rejected'].includes(status)
  const updateField = (key: keyof typeof emptyFields) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      setFields((current) => ({ ...current, [key]: event.target.value }))
    }

  async function saveAndUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest('/api/kyc/application', {
        method: 'PUT',
        body: JSON.stringify(fields),
      })
      for (const [documentType, file] of Object.entries(files)) {
        if (!file) continue
        if (file.size > 5 * 1024 * 1024) throw new Error('Each document must be no larger than 5 MB.')
        const response = await fetch('/api/kyc/documents', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Document-Type': documentType,
            'X-Document-Content-Type': file.type,
          },
          body: file,
        })
        if (!response.ok) {
          const payload = await response.json() as { error?: string; message?: string }
          throw new Error(payload.error ?? payload.message ?? `Document upload failed (${response.status}).`)
        }
      }
      setFiles({ identity_front: null, identity_back: null, proof_of_address: null })
      setMessage('Encrypted identity information and selected documents were saved.')
      applyStatus(await load())
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Identity information could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function submitApplication() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest('/api/kyc/submit', { method: 'POST', body: JSON.stringify({}) })
      setMessage('Your application was submitted for human compliance review.')
      applyStatus(await load())
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'The application could not be submitted.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="dashboard-card">
      <h2>Identity verification</h2>
      <p>Identity details are encrypted before storage. Documents are private and can only be accessed by authorized compliance reviewers. Submission is not an approval.</p>
      {!data?.encryptionConfigured && <p className="form-notice" role="alert">KYC is unavailable until the server-side encryption key is configured.</p>}
      <div className="dashboard-details">
        <div><strong>Application status</strong><span>{status.replaceAll('_', ' ')}</span></div>
        {data?.application?.submitted_at && <div><strong>Submitted</strong><span>{new Date(data.application.submitted_at).toLocaleString()}</span></div>}
        {data?.application?.review_reason && <div><strong>Reviewer message</strong><span>{data.application.review_reason}</span></div>}
      </div>
      {data?.documents.length ? <ul className="dashboard-notifications">
        {data.documents.map((document) => <li key={document.id}>
          <div><strong>{document.document_type.replaceAll('_', ' ')}</strong>
            <p>{document.content_type} · {(document.byte_length / 1024).toFixed(0)} KB · uploaded {new Date(document.uploaded_at).toLocaleString()}</p>
          </div>
        </li>)}
      </ul> : <p>No identity documents have been uploaded.</p>}
      {editable && (
        <form className="investment-activation-form" onSubmit={(event) => void saveAndUpload(event)}>
          <label><span>Legal name</span><input required maxLength={150} value={fields.legalName} onChange={updateField('legalName')} /></label>
          <label><span>Date of birth</span><input type="date" required max={today} value={fields.dateOfBirth} onChange={updateField('dateOfBirth')} /></label>
          <label><span>Government ID type</span><select value={fields.governmentIdType} onChange={updateField('governmentIdType')}>
            <option value="passport">Passport</option><option value="national_id">National ID</option>
            <option value="drivers_license">Driver's license</option><option value="other">Other</option>
          </select></label>
          <label><span>Residential address</span><input required maxLength={200} value={fields.addressLine1} onChange={updateField('addressLine1')} /></label>
          <label><span>Address line 2</span><input maxLength={200} value={fields.addressLine2} onChange={updateField('addressLine2')} /></label>
          <label><span>City</span><input required maxLength={100} value={fields.city} onChange={updateField('city')} /></label>
          <label><span>State / region</span><input maxLength={100} value={fields.region} onChange={updateField('region')} /></label>
          <label><span>Postal code</span><input maxLength={32} value={fields.postalCode} onChange={updateField('postalCode')} /></label>
          <label><span>Country code (ISO 3166-1 alpha-2)</span><input required minLength={2} maxLength={2} pattern="[A-Za-z]{2}" value={fields.country} onChange={updateField('country')} /></label>
          <label><span>Additional information (optional)</span><textarea rows={3} maxLength={2000} value={fields.additionalInformation} onChange={updateField('additionalInformation')} /></label>
          {(['identity_front', 'identity_back', 'proof_of_address'] as const).map((documentType) => (
            <label key={documentType}><span>{documentType.replaceAll('_', ' ')} (JPEG, PNG, or PDF · max 5 MB)</span>
              <input type="file" accept="image/jpeg,image/png,application/pdf"
                onChange={(event) => setFiles((current) => ({ ...current, [documentType]: event.target.files?.[0] ?? null }))} />
            </label>
          ))}
          {error && <p className="payment-center-error" role="alert">{error}</p>}
          {message && <p className="form-notice" role="status">{message}</p>}
          <button className="button button-gold dashboard-action-link" disabled={busy || !data?.encryptionConfigured} type="submit">
            {busy ? 'Saving securely…' : 'Save encrypted details and upload'}
          </button>
        </form>
      )}
      {editable && data?.application && (
        <button className="button dashboard-secondary-link" type="button" disabled={busy || !data.documents.some((item) => item.document_type === 'identity_front')}
          onClick={() => void submitApplication()}>
          Submit for human review
        </button>
      )}
      {error && !editable && <p className="payment-center-error" role="alert">{error}</p>}
      {message && !editable && <p className="form-notice" role="status">{message}</p>}
    </section>
  )
}
