import { describe, expect, it } from 'vitest'
import { decimalToMinorUnits, minorUnitsToDecimal, verifyHmacSha512 } from './paymentMath'

describe('payment amount conversion', () => {
  it('converts decimal strings exactly without floating-point rounding', () => {
    expect(decimalToMinorUnits('123.45', 2)).toBe(12345n)
    expect(decimalToMinorUnits('0.000001', 6)).toBe(1n)
    expect(minorUnitsToDecimal(900719925474099312345n, 2)).toBe('9007199254740993123.45')
  })

  it('rejects zero, malformed values, invalid precision, and non-zero excess decimals', () => {
    expect(() => decimalToMinorUnits('0', 2)).toThrow(/greater than zero/)
    expect(() => decimalToMinorUnits('1.001', 2)).toThrow(/at most 2 decimal places/)
    expect(() => decimalToMinorUnits('1e3', 2)).toThrow(/decimal amount/)
    expect(() => decimalToMinorUnits('-1', 2)).toThrow(/decimal amount/)
  })

  it('allows only zeroes beyond the currency precision', () => {
    expect(decimalToMinorUnits('12.3400', 2)).toBe(1234n)
    expect(() => minorUnitsToDecimal(-1n, 2)).toThrow(/cannot be negative/)
  })

  it('verifies provider signatures against the exact raw webhook bytes', async () => {
    const body = new TextEncoder().encode('{"event":"charge.success"}')
    const signature = '0461a3cac3c8a72cfc5825722de2f96f28d12cb43ff68ba7e8cf8b981b964bd7b3243a7abf247a676d06a1cfb6f3871e6ba165738fbd109758d90292b2ea0793'

    await expect(verifyHmacSha512(body, 'test_secret', signature)).resolves.toBe(true)
    await expect(verifyHmacSha512(new TextEncoder().encode('{"event":"charge.failed"}'), 'test_secret', signature))
      .resolves.toBe(false)
    await expect(verifyHmacSha512(body, 'test_secret', 'invalid')).resolves.toBe(false)
  })
})
