import { apiRequest } from './api'
import type {
  AdminActivityRow,
  AdminInvestmentRow,
  AdminMembershipRow,
  AdminOverviewRow,
  AdminPaymentRow,
  AdminUserDetailRow,
  AdminUserRow,
  InvestmentPlanRow,
  InvestmentRecordRow,
} from './database.types'

export function getCurrentAdminMembership(): Promise<{
  role: AdminMembershipRow['role'] | null
  readOnly: boolean
  twoFactorEnabled: boolean
  twoFactorVerified: boolean
}> {
  return apiRequest('/api/admin/role')
}

export function getAdminOverview(): Promise<AdminOverviewRow> {
  return apiRequest<AdminOverviewRow>('/api/admin/overview')
}

export function listAdminUsers(search: string, offset = 0): Promise<AdminUserRow[]> {
  const params = new URLSearchParams({ search, offset: String(offset) })
  return apiRequest<AdminUserRow[]>(`/api/admin/users?${params}`)
}

export function getAdminUserDetail(userId: string): Promise<AdminUserDetailRow> {
  return apiRequest<AdminUserDetailRow>(`/api/admin/users/${encodeURIComponent(userId)}`)
}

export function listAdminUserInvestments(userId: string): Promise<InvestmentRecordRow[]> {
  return apiRequest<InvestmentRecordRow[]>(`/api/admin/users/${encodeURIComponent(userId)}/investments`)
}

export function listAdminInvestments(input: { status: string; search: string }): Promise<AdminInvestmentRow[]> {
  const params = new URLSearchParams(input)
  return apiRequest<AdminInvestmentRow[]>(`/api/admin/investments?${params}`)
}

export function listAdminPayments(status: string): Promise<AdminPaymentRow[]> {
  const params = new URLSearchParams({ status })
  return apiRequest<AdminPaymentRow[]>(`/api/admin/payments?${params}`)
}

export async function reviewAdminWithdrawal(input: {
  withdrawalId: string
  decision: 'approve' | 'reject'
  reason: string
}) {
  return apiRequest<{ withdrawal_id: string; status: string; review_status: string }>(
    `/api/admin/withdrawals/${encodeURIComponent(input.withdrawalId)}/review`,
    { method: 'POST', body: JSON.stringify({ decision: input.decision, reason: input.reason }) },
  )
}

export function listInvestmentPlans(): Promise<InvestmentPlanRow[]> {
  return apiRequest<InvestmentPlanRow[]>('/api/admin/plans')
}

export function listAdminReferrals(): Promise<Array<Record<string, unknown>>> {
  return apiRequest<Array<Record<string, unknown>>>('/api/admin/referrals')
}

export function reviewAdminReferral(referralId: string, status: 'qualified' | 'rejected', reason: string) {
  return apiRequest(`/api/admin/referrals/${encodeURIComponent(referralId)}/review`, {
    method: 'POST',
    body: JSON.stringify({ status, reason }),
  })
}

export interface ReferralRewardRow {
  reward_key: 'rolex' | 'car' | 'dubai_trip'
  name: string
  description: string
  qualification_target: number | null
  qualification_terms: string
  campaign_status: 'draft' | 'pending_approval' | 'published' | 'suspended'
  availability: string
  claim_instructions: string
  terms: string
  owner_approved: boolean
  legal_reviewed: boolean
}

export function listAdminRewards(): Promise<ReferralRewardRow[]> {
  return apiRequest<ReferralRewardRow[]>('/api/admin/rewards')
}

export function saveAdminReward(rewardKey: ReferralRewardRow['reward_key'], input: Omit<ReferralRewardRow, 'reward_key'>) {
  return apiRequest<ReferralRewardRow>(`/api/admin/rewards/${encodeURIComponent(rewardKey)}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: input.name,
      description: input.description,
      qualificationTarget: input.qualification_target,
      qualificationTerms: input.qualification_terms,
      campaignStatus: input.campaign_status,
      availability: input.availability,
      claimInstructions: input.claim_instructions,
      terms: input.terms,
      ownerApproved: input.owner_approved,
      legalReviewed: input.legal_reviewed,
    }),
  })
}

export function saveInvestmentPlan(input: {
  id: string | null
  name: string
  description: string
  status: InvestmentPlanRow['status']
  maturityDays: number
  currency: string | null
  packageKey: InvestmentPlanRow['package_key']
  requiredAmount: number | null
  approvedBenefits: string
  fees: string
  terms: string
  benefitStatus: InvestmentPlanRow['benefit_status']
  packagePublished: boolean
}): Promise<InvestmentPlanRow> {
  return apiRequest<InvestmentPlanRow>('/api/admin/plans', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export function listAdminActivity(): Promise<AdminActivityRow[]> {
  return apiRequest<AdminActivityRow[]>('/api/admin/activity')
}

export interface AdminSessionSecurityRow {
  session_id: string
  user_id: string
  email: string
  name: string
  created_at: string
  expires_at: string
  user_agent: string | null
  network_fingerprint: string | null
  verified_at: string
}

export interface AdminLoginHistoryRow {
  id: string
  user_id: string | null
  email: string | null
  event_type: string
  successful: boolean
  ip_fingerprint: string | null
  user_agent_fingerprint: string | null
  created_at: string
}

export function listAdminSessions() {
  return apiRequest<AdminSessionSecurityRow[]>('/api/admin/security/sessions')
}

export function listAdminLoginHistory() {
  return apiRequest<AdminLoginHistoryRow[]>('/api/admin/security/login-history')
}
