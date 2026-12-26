import { toCsv } from './csv'
import type { AdminReferralRow } from './adminApi'

export function adminReferralsToCsv(records: AdminReferralRow[]) {
  const headers = [
    'Referral ID', 'Referrer user ID', 'Referrer email', 'Referrer name',
    'Referred user ID', 'Referred email', 'Referred name', 'Status',
    'Qualified at', 'Reviewed at', 'Review reason', 'Created at',
  ]
  return toCsv(headers, records.map((record) => [
    record.id,
    record.referrer_user_id,
    record.referrer_email,
    record.referrer_name,
    record.referred_user_id,
    record.referred_email,
    record.referred_name,
    record.status,
    record.qualified_at,
    record.reviewed_at,
    record.review_reason,
    record.created_at,
  ]))
}
