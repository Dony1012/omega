import { apiRequest } from './api'
import type { CustomerRewardClaimRow, PublishedReferralRewardRow } from './database.types'

export async function requestRewardClaim(rewardKey: PublishedReferralRewardRow['reward_key']) {
  return apiRequest<Pick<CustomerRewardClaimRow, 'id' | 'reward_key' | 'status' | 'qualification_snapshot' | 'requested_at'>>(
    `/api/rewards/${encodeURIComponent(rewardKey)}/claims`,
    { method: 'POST', body: JSON.stringify({}) },
  )
}

export async function acknowledgeRewardClaim(claimId: string, acknowledgement: string) {
  return apiRequest<Pick<CustomerRewardClaimRow, 'id' | 'status' | 'acknowledgement'>>(
    `/api/reward-claims/${encodeURIComponent(claimId)}/acknowledgement`,
    { method: 'POST', body: JSON.stringify({ acknowledgement }) },
  )
}
