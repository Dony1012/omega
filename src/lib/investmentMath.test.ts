import { describe, expect, it } from 'vitest'
import { investmentCountdown } from './investmentMath'

describe('investment countdown', () => {
  it('uses the supplied server timestamp and rounds remaining time up to a minute', () => {
    const now = Date.parse('2030-01-01T00:00:00.000Z')
    const maturity = new Date(now + 2 * 86_400_000 + 3 * 3_600_000 + 4 * 60_000 + 1).toISOString()

    expect(investmentCountdown(maturity, 'active', now)).toBe('2d 3h 5m remaining')
  })

  it('distinguishes a matured investment from a release still awaiting the scheduled job', () => {
    const now = Date.parse('2030-01-01T00:00:00.000Z')
    const maturity = new Date(now).toISOString()

    expect(investmentCountdown(maturity, 'active', now)).toBe('Maturity reached · release pending')
    expect(investmentCountdown(maturity, 'matured', now)).toBe('Available')
  })

  it('reports absent or invalid maturity timestamps without inventing a countdown', () => {
    const now = Date.parse('2030-01-01T00:00:00.000Z')

    expect(investmentCountdown(null, 'active', now)).toBe('Maturity not recorded')
    expect(investmentCountdown('not-a-timestamp', 'active', now)).toBe('Maturity date unavailable')
  })
})
