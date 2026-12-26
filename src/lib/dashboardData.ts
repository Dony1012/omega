import { apiRequest } from './api'
import type {
  AccountBalanceRow,
  CustomerInvestmentPlanRow,
  DepositRecordRow,
  InvestmentRecordRow,
  ProfileRow,
  CustomerRewardClaimRow,
  PublishedReferralRewardRow,
  ReferralCounts,
  TransactionRecordRow,
  UserNotificationRow,
  WithdrawalRecordRow,
} from './database.types'

export interface DashboardData {
  profile: ProfileRow | null
  balances: AccountBalanceRow[]
  investments: InvestmentRecordRow[]
  deposits: DepositRecordRow[]
  withdrawals: WithdrawalRecordRow[]
  transactions: TransactionRecordRow[]
  notifications: UserNotificationRow[]
  referralCounts: ReferralCounts
  referralRewards: PublishedReferralRewardRow[]
  rewardClaims: CustomerRewardClaimRow[]
  investmentPlans: CustomerInvestmentPlanRow[]
  serverNow: string
}

export async function loadDashboardData(_userId: string): Promise<DashboardData> {
  const data = await apiRequest<DashboardData>('/api/dashboard')
  if (typeof data.serverNow !== 'string' || !Number.isFinite(Date.parse(data.serverNow))) {
    throw new Error('Investment service returned an invalid server timestamp.')
  }
  return data
}
