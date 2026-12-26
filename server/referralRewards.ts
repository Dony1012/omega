export type RewardClaimStatus = 'pending' | 'approved' | 'rejected' | 'fulfilled' | 'acknowledged'
export type RewardClaimAction = 'approve' | 'reject' | 'fulfill' | 'acknowledge'

export interface RewardClaimEligibility {
  campaignStatus: string
  ownerApproved: boolean
  legalReviewed: boolean
  qualificationTarget: number | null
  qualifiedReferralCount: number
}

export function canRequestRewardClaim(reward: RewardClaimEligibility) {
  return reward.campaignStatus === 'published'
    && reward.ownerApproved
    && reward.legalReviewed
    && Number.isSafeInteger(reward.qualificationTarget)
    && reward.qualificationTarget !== null
    && reward.qualificationTarget > 0
    && Number.isSafeInteger(reward.qualifiedReferralCount)
    && reward.qualifiedReferralCount >= reward.qualificationTarget
}

export function nextRewardClaimStatus(
  current: RewardClaimStatus,
  action: RewardClaimAction,
): RewardClaimStatus | null {
  const transitions: Record<RewardClaimStatus, Partial<Record<RewardClaimAction, RewardClaimStatus>>> = {
    pending: { approve: 'approved', reject: 'rejected' },
    approved: { fulfill: 'fulfilled' },
    rejected: {},
    fulfilled: { acknowledge: 'acknowledged' },
    acknowledged: {},
  }
  return transitions[current][action] ?? null
}
