import { apiRequest } from './api'
import type { CustomerInvestmentPlanRow, InvestmentActivationRow } from './database.types'

export async function listCustomerInvestmentPlans(): Promise<CustomerInvestmentPlanRow[]> {
  return apiRequest<CustomerInvestmentPlanRow[]>('/api/investment/plans')
}

export async function getInvestmentServerTime(): Promise<string> {
  const data = await apiRequest<{ serverNow: string }>('/api/investment/server-time')
  if (typeof data.serverNow !== 'string' || !Number.isFinite(Date.parse(data.serverNow))) {
    throw new Error('Investment service returned an invalid server timestamp.')
  }
  return data.serverNow
}

export async function activateFundedInvestment(input: {
  planId: string
  amount: string
  idempotencyKey: string
}): Promise<InvestmentActivationRow> {
  const data = await apiRequest<InvestmentActivationRow>('/api/investment/activate', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  const result = data
  if (!result || typeof result.investment_id !== 'string'
    || typeof result.investment_status !== 'string'
    || typeof result.activation_timestamp !== 'string'
    || typeof result.maturity_timestamp !== 'string'
    || typeof result.newly_activated !== 'boolean') {
    throw new Error('Investment service returned an invalid activation record.')
  }
  return result
}
