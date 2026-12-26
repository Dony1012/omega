import { describe, expect, it } from 'vitest'
import { canReviewReferral, normalizeReferralCode, referralAttributionError } from './referralRegistration.js'

describe('referral registration validation', () => {
  it('trims optional codes and rejects values longer than the database field limit', () => {
    expect(normalizeReferralCode('  OE1234567890  ')).toEqual({ code: 'OE1234567890', valid: true })
    expect(normalizeReferralCode(undefined)).toEqual({ code: '', valid: true })
    expect(normalizeReferralCode('x'.repeat(33))).toEqual({ code: 'x'.repeat(33), valid: false })
  })

  it('rejects invalid and self-referral attribution while accepting another profile', () => {
    expect(referralAttributionError(null, 'new-user')).toBe('invalid_code')
    expect(referralAttributionError('new-user', 'new-user')).toBe('self_referral')
    expect(referralAttributionError('referrer', 'new-user')).toBeNull()
  })

  it('allows referral review only once while the relationship is pending', () => {
    expect(canReviewReferral('pending')).toBe(true)
    expect(canReviewReferral('qualified')).toBe(false)
    expect(canReviewReferral('rejected')).toBe(false)
  })
})
