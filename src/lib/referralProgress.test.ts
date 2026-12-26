import { describe, expect, it } from 'vitest'
import { getRewardProgress } from './referralProgress'

describe('referral progress', () => {
  it('clamps displayed progress at the configured target and rejects invalid targets', () => {
    expect(getRewardProgress(1, 20)).toEqual({ qualifiedCount: 1, target: 20, percentage: 5 })
    expect(getRewardProgress(2, 20).percentage).toBe(10)
    expect(getRewardProgress(24, 20).percentage).toBe(100)
    expect(() => getRewardProgress(0, 0)).toThrow(RangeError)
  })
})
