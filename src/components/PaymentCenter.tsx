import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  addPaystackRecipient,
  getPaymentOptions,
  initializeDeposit,
  requestWithdrawal,
  type PaymentAssetOption,
  type PaymentOptions,
  type PayoutDestination,
} from '../lib/paymentApi'

interface PaymentCenterProps {
  flow: 'deposit' | 'withdrawal'
  onActivity: () => void
}

function messageFromError(error: unknown) {
  return error instanceof Error ? error.message : 'The payment operation could not be completed.'
}

function newIdempotencyKey() {
  if (!globalThis.crypto?.randomUUID) throw new Error('A secure browser context is required for payment requests.')
  return globalThis.crypto.randomUUID()
}

export function PaymentCenter({ flow, onActivity }: PaymentCenterProps) {
  const [options, setOptions] = useState<PaymentOptions | null>(null)
  const [loadingOptions, setLoadingOptions] = useState(true)
  const [loadingError, setLoadingError] = useState('')
  const [assetId, setAssetId] = useState('')
  const [destinationId, setDestinationId] = useState('')
  const [amount, setAmount] = useState('')
  const [accountName, setAccountName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [bankCode, setBankCode] = useState('')
  const [showRecipientForm, setShowRecipientForm] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState('')
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [requestPending, setRequestPending] = useState(false)

  useEffect(() => {
    let active = true
    void getPaymentOptions().then((result) => {
      if (!active) return
      setOptions(result)
      const availableAssets = flow === 'deposit' ? result.deposits : result.withdrawals
      setAssetId(availableAssets[0]?.id ?? '')
      setLoadingError('')
    }).catch((error: unknown) => {
      if (active) setLoadingError(messageFromError(error))
    }).finally(() => {
      if (active) setLoadingOptions(false)
    })
    return () => { active = false }
  }, [flow])

  const assets = useMemo(
    () => flow === 'deposit' ? options?.deposits ?? [] : options?.withdrawals ?? [],
    [flow, options],
  )
  const destinations = useMemo(
    () => (options?.payoutDestinations ?? []).filter((destination) => destination.payment_asset_id === assetId),
    [assetId, options],
  )
  const selectedDestinationId = destinations.some((destination) => destination.id === destinationId)
    ? destinationId
    : destinations[0]?.id ?? ''
  const selectedAsset = assets.find((asset) => asset.id === assetId)

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setErrorMessage('')
    if (!selectedAsset) {
      setErrorMessage('Select an enabled payment method.')
      return
    }

    setSubmitting(true)
    try {
      const key = idempotencyKey || newIdempotencyKey()
      setIdempotencyKey(key)
      if (flow === 'deposit') {
        const result = await initializeDeposit({ assetId: selectedAsset.id, amount, idempotencyKey: key })
        if (result.status === 'completed') {
          setMessage(`This deposit was already verified. Reference: ${result.reference}`)
          onActivity()
          return
        }
        if (!result.checkoutUrl) throw new Error('The payment provider returned no checkout page.')
        setMessage(`Opening secure Paystack checkout. Reference: ${result.reference}`)
        onActivity()
        window.location.assign(result.checkoutUrl)
        return
      }

      if (!selectedDestinationId) throw new Error('Add and select a verified bank account before requesting a withdrawal.')
      const result = await requestWithdrawal({
        assetId: selectedAsset.id,
        destinationId: selectedDestinationId,
        amount,
        idempotencyKey: key,
      })
      if (result.status === 'failed') {
        setErrorMessage(`${result.reason ?? 'The provider could not complete this request.'} Reference: ${result.reference}`)
        setIdempotencyKey(newIdempotencyKey())
      } else {
        setMessage(`${result.message ?? `Withdrawal status: ${result.status.replaceAll('_', ' ')}.`} Reference: ${result.reference}`)
        setRequestPending(['processing', 'pending_review'].includes(result.status))
        setIdempotencyKey(newIdempotencyKey())
      }
      onActivity()
    } catch (error) {
      setErrorMessage(messageFromError(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function submitRecipient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    setMessage('')
    if (!selectedAsset) {
      setErrorMessage('Select an enabled payout currency.')
      return
    }

    setSubmitting(true)
    try {
      const destination: PayoutDestination = await addPaystackRecipient({
        assetId: selectedAsset.id,
        accountName,
        accountNumber,
        bankCode,
      })
      setOptions((current) => current
        ? { ...current, payoutDestinations: [destination, ...current.payoutDestinations] }
        : current)
      setDestinationId(destination.id)
      setAccountName('')
      setAccountNumber('')
      setBankCode('')
      setShowRecipientForm(false)
      setMessage('Paystack verified the bank recipient. Only masked account details are stored.')
    } catch (error) {
      setErrorMessage(messageFromError(error))
    } finally {
      setSubmitting(false)
    }
  }

  if (loadingOptions) return <p className="payment-center-note">Checking approved payment methods…</p>
  if (loadingError) return <p className="payment-center-error" role="alert">{loadingError}</p>
  if (!options?.providersEnabled || assets.length === 0) {
    return (
      <div className="payment-center-note" role="status">
        No approved {flow === 'deposit' ? 'deposit' : 'withdrawal'} methods are enabled. Payment processing remains disabled until provider, market, and backend configuration is complete.
      </div>
    )
  }

  return (
    <div className="payment-center">
      <p className="payment-center-note">
        {flow === 'deposit'
          ? 'Deposits are credited only after server-side provider verification. Paystack may collect a separate processing fee.'
          : 'Only ledger-available funds can be requested. Investments remain locked until their recorded maturity date; payout completion requires provider confirmation.'}
      </p>
      <form className="payment-center-form" onSubmit={submitPayment}>
        <label>
          <span>{flow === 'deposit' ? 'Deposit method' : 'Payout currency'}</span>
          <select value={assetId} onChange={(event) => setAssetId(event.target.value)} required>
            {assets.map((asset: PaymentAssetOption) => (
              <option key={asset.id} value={asset.id}>{asset.asset_code} · {asset.currency}</option>
            ))}
          </select>
        </label>
        {flow === 'withdrawal' && (
          <label>
            <span>Verified bank account</span>
            <select value={selectedDestinationId} onChange={(event) => setDestinationId(event.target.value)} required>
              {destinations.length === 0 && <option value="">Add a verified bank account</option>}
              {destinations.map((destination) => (
                <option key={destination.id} value={destination.id}>
                  {destination.display_name} · {destination.masked_details}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span>Amount ({selectedAsset?.currency ?? ''})</span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder={`${selectedAsset?.minimum_amount ?? ''} – ${selectedAsset?.maximum_amount ?? ''}`}
            required
            disabled={requestPending}
          />
        </label>
        {message && <p className="payment-center-message" role="status">{message}</p>}
        {errorMessage && <p className="payment-center-error" role="alert">{errorMessage}</p>}
        <button className="button button-gold dashboard-action-link" type="submit"
          disabled={submitting || requestPending || (flow === 'withdrawal' && !selectedDestinationId)}>
          {submitting
            ? 'Submitting securely…'
            : flow === 'deposit'
              ? 'Continue to Paystack'
              : requestPending
                ? 'Withdrawal processing'
                : 'Request withdrawal'}
        </button>
      </form>

      {flow === 'withdrawal' && (
        <div className="payment-recipient-section">
          <button className="dashboard-secondary-link" type="button" onClick={() => setShowRecipientForm((visible) => !visible)}>
            {showRecipientForm ? 'Cancel bank account setup' : 'Add verified bank account'}
          </button>
          {showRecipientForm && (
            <form className="payment-center-form payment-recipient-form" onSubmit={submitRecipient}>
              <p>Bank account details are sent to Paystack for recipient verification. The full account number is not stored by Omega Empire.</p>
              <label><span>Account holder name</span><input value={accountName} maxLength={100} onChange={(event) => setAccountName(event.target.value)} required autoComplete="name" /></label>
              <label><span>Account number</span><input value={accountNumber} maxLength={34} onChange={(event) => setAccountNumber(event.target.value)} required inputMode="numeric" autoComplete="off" /></label>
              <label><span>Provider bank code</span><input value={bankCode} maxLength={16} onChange={(event) => setBankCode(event.target.value)} required autoComplete="off" /></label>
              <button className="button dashboard-secondary-link" type="submit" disabled={submitting}>
                {submitting ? 'Verifying…' : 'Verify and save recipient'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
