import { apiRequest } from './api'

export interface PaymentAssetOption {
  id: string
  provider: 'paystack'
  flow: 'deposit' | 'withdrawal'
  method_type: 'paystack' | 'bank'
  currency: string
  asset_code: string
  network: null
  decimals: number
  minimum_amount: string
  maximum_amount: string
}

export interface PayoutDestination {
  id: string
  payment_asset_id: string
  display_name: string
  masked_details: string
  currency: string
  asset_code: string
  created_at: string
}

export interface PaymentOptions {
  deposits: PaymentAssetOption[]
  withdrawals: PaymentAssetOption[]
  payoutDestinations: PayoutDestination[]
  providersEnabled: boolean
}

export interface PaymentResult {
  status: string
  reference: string
  message?: string
  reason?: string
  checkoutUrl?: string
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function parseAsset(value: unknown): PaymentAssetOption | null {
  const record = asRecord(value)
  if (!record
    || typeof record.id !== 'string'
    || (record.provider !== 'paystack')
    || (record.flow !== 'deposit' && record.flow !== 'withdrawal')
    || (record.method_type !== 'paystack' && record.method_type !== 'bank')
    || typeof record.currency !== 'string'
    || typeof record.asset_code !== 'string'
    || record.network !== null
    || typeof record.decimals !== 'number'
    || !Number.isInteger(record.decimals)
    || record.decimals < 0
    || record.decimals > 18
    || typeof record.minimum_amount !== 'string'
    || typeof record.maximum_amount !== 'string') {
    return null
  }
  return {
    id: record.id,
    provider: 'paystack',
    flow: record.flow,
    method_type: record.method_type,
    currency: record.currency,
    asset_code: record.asset_code,
    network: null,
    decimals: record.decimals,
    minimum_amount: record.minimum_amount,
    maximum_amount: record.maximum_amount,
  }
}

function parseDestination(value: unknown): PayoutDestination | null {
  const record = asRecord(value)
  if (!record || typeof record.id !== 'string' || typeof record.payment_asset_id !== 'string'
    || typeof record.display_name !== 'string' || typeof record.masked_details !== 'string'
    || typeof record.currency !== 'string' || typeof record.asset_code !== 'string'
    || typeof record.created_at !== 'string') {
    return null
  }
  return {
    id: record.id,
    payment_asset_id: record.payment_asset_id,
    display_name: record.display_name,
    masked_details: record.masked_details,
    currency: record.currency,
    asset_code: record.asset_code,
    created_at: record.created_at,
  }
}

function validateOptions(value: unknown): PaymentOptions {
  const record = asRecord(value)
  if (!record || !Array.isArray(record.deposits) || !Array.isArray(record.withdrawals)
    || !Array.isArray(record.payoutDestinations) || typeof record.providersEnabled !== 'boolean') {
    throw new Error('Payment backend returned invalid configuration data.')
  }
  const deposits = record.deposits.map(parseAsset)
  const withdrawals = record.withdrawals.map(parseAsset)
  const payoutDestinations = record.payoutDestinations.map(parseDestination)
  if (deposits.some((asset) => asset === null) || withdrawals.some((asset) => asset === null)
    || payoutDestinations.some((destination) => destination === null)) {
    throw new Error('Payment backend returned malformed payment options.')
  }
  return {
    deposits: deposits.filter((asset): asset is PaymentAssetOption => asset !== null),
    withdrawals: withdrawals.filter((asset): asset is PaymentAssetOption => asset !== null),
    payoutDestinations: payoutDestinations.filter((destination): destination is PayoutDestination => destination !== null),
    providersEnabled: record.providersEnabled,
  }
}

export async function getPaymentOptions(): Promise<PaymentOptions> {
  const data = await apiRequest<unknown>('/api/payments/options')
  return validateOptions(data)
}

function validateOperation(value: unknown): PaymentResult {
  const record = asRecord(value)
  if (!record || typeof record.status !== 'string' || typeof record.reference !== 'string') {
    throw new Error('Payment backend returned an invalid transaction result.')
  }
  return {
    status: record.status,
    reference: record.reference,
    ...(typeof record.message === 'string' ? { message: record.message } : {}),
    ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
    ...(typeof record.checkoutUrl === 'string' ? { checkoutUrl: record.checkoutUrl } : {}),
  }
}

export async function initializeDeposit(input: {
  assetId: string
  amount: string
  idempotencyKey: string
}): Promise<PaymentResult> {
  const data = await apiRequest<unknown>('/api/payments/deposit', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  const result = validateOperation(data)
  if (result.status !== 'completed'
    && (!result.checkoutUrl || !result.checkoutUrl.startsWith('https://checkout.paystack.com/'))) {
    throw new Error('Payment backend returned no valid checkout URL.')
  }
  return result
}

export async function addPaystackRecipient(input: {
  assetId: string
  accountName: string
  accountNumber: string
  bankCode: string
}): Promise<PayoutDestination> {
  const data = await apiRequest<unknown>('/api/payments/recipient', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  const record = asRecord(data)
  const destination = asRecord(record?.destination)
  const parsedDestination = parseDestination(destination)
  if (!parsedDestination) {
    throw new Error('Payout backend returned invalid verified bank-account data.')
  }
  return parsedDestination
}

export async function requestWithdrawal(input: {
  assetId: string
  destinationId: string
  amount: string
  idempotencyKey: string
}): Promise<PaymentResult> {
  const data = await apiRequest<unknown>('/api/payments/withdrawal', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return validateOperation(data)
}

export async function processWithdrawal(withdrawalId: string): Promise<PaymentResult> {
  const data = await apiRequest<unknown>('/api/payments/process', {
    method: 'POST',
    body: JSON.stringify({ withdrawalId }),
  })
  return validateOperation(data)
}
