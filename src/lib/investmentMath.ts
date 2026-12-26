export function investmentCountdown(
  maturityAt: string | null,
  status: string,
  serverTimeMs: number,
): string {
  if (!maturityAt) return 'Maturity not recorded'
  const remaining = Date.parse(maturityAt) - serverTimeMs
  if (!Number.isFinite(remaining)) return 'Maturity date unavailable'
  if (remaining <= 0) return status === 'matured' ? 'Available' : 'Maturity reached · release pending'

  const totalMinutes = Math.ceil(remaining / 60_000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const minutes = totalMinutes % 60
  return `${days}d ${hours}h ${minutes}m remaining`
}
