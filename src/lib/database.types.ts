export interface ProfileRow {
  id: string
  full_name: string
  phone: string | null
  referral_code: string
  account_status: string
  email_verified: boolean
  identity_verification_status: string
  created_at: string
  updated_at: string
}

export interface ReferralCounts {
  total: number
  qualified: number
  pending: number
  rejected: number
}

export interface PublishedReferralRewardRow {
  reward_key: 'rolex' | 'car' | 'dubai_trip'
  name: string
  description: string
  qualification_target: number | null
  qualification_terms: string
  availability: string
  claim_instructions: string
  terms: string
}

export interface CustomerRewardClaimRow {
  id: string
  reward_key: PublishedReferralRewardRow['reward_key']
  reward_name: string
  status: 'pending' | 'approved' | 'rejected' | 'fulfilled' | 'acknowledged'
  qualification_snapshot: Record<string, unknown>
  requested_at: string
  reviewed_at: string | null
  fulfilled_at: string | null
  fulfilment_reference: string | null
  acknowledgement: string | null
}

export interface InvestmentRecordRow {
  id: string
  user_id: string
  plan_id: string | null
  idempotency_key: string | null
  opportunity_name: string
  principal: number
  currency: string
  status: string
  lock_days: number
  activated_at: string | null
  maturity_at: string | null
  created_at: string
}

export interface DepositRecordRow {
  id: string
  user_id: string
  amount: number
  currency: string
  status: string
  provider_reference: string | null
  payment_provider: string | null
  payment_asset_id: string | null
  idempotency_key: string
  provider_transaction_id: string | null
  crypto_network: string | null
  crypto_asset_code: string | null
  crypto_transaction_hash: string | null
  checkout_url: string | null
  failure_reason: string | null
  verified_at: string | null
  created_at: string
  updated_at: string
}

export interface WithdrawalRecordRow {
  id: string
  user_id: string
  amount: number
  currency: string
  status: string
  idempotency_key: string
  provider_reference: string | null
  failure_reason: string | null
  payment_provider: string | null
  payment_asset_id: string | null
  payout_destination_id: string | null
  provider_transaction_id: string | null
  crypto_network: string | null
  crypto_asset_code: string | null
  crypto_transaction_hash: string | null
  verified_at: string | null
  requires_review: boolean
  review_status: string
  review_reason: string | null
  review_due_at: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface TransactionRecordRow {
  id: string
  user_id: string
  reference: string
  transaction_type: string
  amount: number
  currency: string
  status: string
  description: string
  created_at: string
}

export interface UserNotificationRow {
  id: string
  user_id: string
  title: string
  message: string
  notification_type: string
  is_read: boolean
  created_at: string
  read_at: string | null
}

export interface SecurityEventRow {
  id: string
  user_id: string
  event_type: string
  details: string
  created_at: string
}

export interface LedgerAccountRow {
  id: string
  owner_user_id: string | null
  account_type: string
  normal_side: string
  currency: string
  created_at: string
}

export interface LedgerTransactionRow {
  id: string
  reference: string
  description: string
  status: string
  created_at: string
  posted_at: string | null
}

export interface LedgerEntryRow {
  id: string
  ledger_transaction_id: string
  ledger_account_id: string
  direction: string
  amount: number
  currency: string
  created_at: string
}

export interface AccountBalanceRow {
  user_id: string
  currency: string
  available_balance: number
  invested_balance: number
  pending_withdrawal_balance: number
  total_balance: number
  total_earnings: number
}

export interface AdminMembershipRow {
  user_id: string
  role: 'super_admin' | 'admin' | 'support_admin' | 'finance_admin' | 'compliance_officer'
  read_only?: boolean
  is_active: boolean
  granted_by: string | null
  granted_at: string
  revoked_at: string | null
}

export interface InvestmentPlanRow {
  id: string
  name: string
  description: string
  maturity_days: number
  currency: string | null
  status: 'draft' | 'active' | 'archived'
  package_key: 'starter' | 'premium' | 'elite' | null
  required_amount: number | null
  approved_benefits: string
  fees: string
  terms: string
  benefit_status: 'owner_review' | 'approved'
  package_published: boolean
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface CustomerInvestmentPlanRow {
  id: string
  name: string
  description: string
  maturity_days: number
  currency: string
  package_key: 'starter' | 'premium' | 'elite' | null
  required_amount: string
  approved_benefits: string
  fees: string
  terms: string
  benefit_status: 'owner_review' | 'approved'
  package_published: boolean
}

export interface AdminInvestmentRow {
  investment_id: string
  user_id: string
  user_email: string | null
  user_name: string | null
  plan_id: string | null
  plan_name: string
  principal: string
  currency: string
  status: string
  lock_days: number
  activated_at: string | null
  maturity_at: string | null
  created_at: string
}

export interface InvestmentActivationRow {
  investment_id: string
  investment_status: string
  activation_timestamp: string
  maturity_timestamp: string
  newly_activated: boolean
}

export interface InvestmentNotificationEventRow {
  investment_id: string
  event_type: 'maturity_7_day' | 'maturity_1_day'
  created_at: string
}

export interface FinancialJobRunRow {
  id: string
  job_name: string
  status: 'started' | 'completed' | 'failed'
  started_at: string
  finished_at: string | null
  result: Json | null
  failure_reason: string | null
}

export interface AdminActivityRow {
  id: string
  actor_user_id: string | null
  actor_email: string | null
  action_type: string
  target_user_id: string | null
  details: Json
  created_at: string
}

export interface AdminOverviewRow {
  total_users: number
  registrations_last_30_days: number
  total_investments: number
  total_deposits: number
  total_withdrawals: number
  pending_deposits: number
  pending_withdrawals: number
  pending_requests: number
  platform_activity_24h: number
  recent_admin_activity: Array<{
    id: string
    actor_email: string | null
    action_type: string
    target_user_id: string | null
    created_at: string
  }>
}

export interface AdminUserRow {
  user_id: string
  email: string | null
  full_name: string | null
  phone: string | null
  account_status: string | null
  email_verified: boolean | null
  identity_verification_status: string | null
  created_at: string
}

export interface AdminPaymentRow {
  record_id: string
  record_type: 'deposit' | 'withdrawal'
  user_id: string
  user_email: string | null
  user_name: string | null
  amount: string
  currency: string
  status: string
  payment_provider: string | null
  provider_reference: string | null
  provider_transaction_id: string | null
  crypto_network: string | null
  crypto_asset_code: string | null
  crypto_transaction_hash: string | null
  failure_reason: string | null
  review_reason: string | null
  requires_review: boolean
  review_status: string
  review_due_at: string | null
  created_at: string
}

export interface PaymentAssetOptionRow {
  id: string
  provider: string
  flow: string
  method_type: string
  currency: string
  asset_code: string
  network: string | null
  decimals: number
  minimum_amount: string
  maximum_amount: string
}

export interface PayoutDestinationRow {
  id: string
  user_id: string
  payment_asset_id: string
  provider: string
  method_type: string
  display_name: string
  masked_details: string
  currency: string
  network: string | null
  asset_code: string
  status: string
  verified_at: string | null
  created_at: string
  updated_at: string
}

export interface WithdrawalReviewResultRow {
  withdrawal_id: string
  status: string
  review_status: string
}

export type AdminUserDetailRow = AdminUserRow

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]
