import { describe, expect, it } from 'vitest'
import { canRequestRewardClaim, nextRewardClaimStatus } from './referralRewards.js'

describe('reward claim eligibility', () => {
  const publishedReward = {
    campaignStatus: 'published',
    ownerApproved: true,
    legalReviewed: true,
    qualificationTarget: 20,
    qualifiedReferralCount: 20,
  }

  it('requires publication, both approvals, a target, and enough qualified referrals', () => {
    expect(canRequestRewardClaim(publishedReward)).toBe(true)
    expect(canRequestRewardClaim({ ...publishedReward, campaignStatus: 'suspended' })).toBe(false)
    expect(canRequestRewardClaim({ ...publishedReward, ownerApproved: false })).toBe(false)
    expect(canRequestRewardClaim({ ...publishedReward, legalReviewed: false })).toBe(false)
    expect(canRequestRewardClaim({ ...publishedReward, qualificationTarget: null })).toBe(false)
    expect(canRequestRewardClaim({ ...publishedReward, qualifiedReferralCount: 19 })).toBe(false)
  })
})

describe('reward claim transitions', () => {
  it('allows only the pending-review, fulfilment, and acknowledgement sequence', () => {
    expect(nextRewardClaimStatus('pending', 'approve')).toBe('approved')
    expect(nextRewardClaimStatus('pending', 'reject')).toBe('rejected')
    expect(nextRewardClaimStatus('approved', 'fulfill')).toBe('fulfilled')
    expect(nextRewardClaimStatus('fulfilled', 'acknowledge')).toBe('acknowledged')
  })

  it('keeps rejected and completed claims terminal and disallows skipping review', () => {
    expect(nextRewardClaimStatus('pending', 'fulfill')).toBeNull()
    expect(nextRewardClaimStatus('rejected', 'approve')).toBeNull()
    expect(nextRewardClaimStatus('acknowledged', 'fulfill')).toBeNull()
  })
})
