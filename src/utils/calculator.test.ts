import { describe, expect, it } from 'vitest'
import { calculateScenario } from './calculator'

describe('calculateScenario', () => {
  it('calculates compound growth from a user-entered assumption', () => {
    expect(calculateScenario({ principal: 1_000, annualAssumptionPercent: 10, years: 2 })).toEqual({
      principal: 1_000,
      estimatedReturn: 210,
      estimatedTotal: 1_210,
    })
  })

  it('returns principal unchanged for a zero assumption', () => {
    expect(calculateScenario({ principal: 500, annualAssumptionPercent: 0, years: 5 })).toEqual({
      principal: 500,
      estimatedReturn: 0,
      estimatedTotal: 500,
    })
  })

  it('rejects invalid input rather than returning a misleading result', () => {
    expect(() => calculateScenario({ principal: -1, annualAssumptionPercent: 5, years: 1 })).toThrow(RangeError)
    expect(() => calculateScenario({ principal: 100, annualAssumptionPercent: 101, years: 1 })).toThrow(RangeError)
    expect(() => calculateScenario({ principal: 100, annualAssumptionPercent: 5, years: 0 })).toThrow(RangeError)
  })
})
