export function normalizeReferralCode(value: unknown): { code: string; valid: boolean } {
  const code = typeof value === 'string' ? value.trim() : ''
  return { code, valid: code.length <= 32 }
}

export function referralAttributionError(referrerId: string | null, newUserId: string) {
  if (!referrerId) return 'invalid_code'
  if (referrerId === newUserId) return 'self_referral'
  return null
}

export function canReviewReferral(status: string) {
  return status === 'pending'
}
