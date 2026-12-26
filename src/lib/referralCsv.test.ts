import { describe, expect, it } from 'vitest'
import { adminReferralsToCsv } from './referralCsv'

describe('admin referral CSV export', () => {
  it('exports review details and neutralizes spreadsheet formulas in referral data', () => {
    const csv = adminReferralsToCsv([{
      id: 'referral-id',
      referrer_user_id: 'referrer-id',
      referrer_email: '=HYPERLINK("https://example.com")',
      referrer_name: null,
      referred_user_id: 'referred-id',
      referred_email: 'new@example.com',
      referred_name: 'New customer',
      status: 'rejected',
      qualified_at: null,
      reviewed_at: '2026-12-26T10:00:00.000Z',
      review_reason: 'Duplicate referral',
      created_at: '2026-12-25T10:00:00.000Z',
    }])

    expect(csv).toContain('"Referral ID","Referrer user ID","Referrer email"')
    expect(csv).toContain('"\'=HYPERLINK(""https://example.com"")"')
    expect(csv).toContain('"rejected"')
    expect(csv).toContain('"Duplicate referral"')
  })
})
