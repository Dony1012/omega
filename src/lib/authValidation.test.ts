import { describe, expect, it } from 'vitest'
import { validateCredentials, validateRegistration } from './authValidation'

const validRegistration = {
  fullName: 'Alex Morgan',
  email: 'alex@example.com',
  password: 'a-secure-password-2026',
  referralCode: '',
}

describe('registration validation', () => {
  it('rejects short passwords without requiring password confirmation', () => {
    expect(validateRegistration({ ...validRegistration, password: 'short' })).toMatch(/12 and 128/)
  })

  it('accepts a valid registration and optional referral code', () => {
    expect(validateRegistration({ ...validRegistration, referralCode: 'OE123ABC' })).toBeNull()
  })

  it('accepts registration without collecting a phone number', () => {
    expect(validateRegistration(validRegistration)).toBeNull()
  })

  it('rejects passwords that exceed the authentication provider limit', () => {
    expect(validateRegistration({ ...validRegistration, password: 'a'.repeat(129) })).toMatch(/12 and 128/)
  })
})

describe('credential validation', () => {
  it('rejects invalid email addresses and missing passwords', () => {
    expect(validateCredentials('not-an-email', 'password')).toMatch(/valid email/)
    expect(validateCredentials('alex@example.com', '')).toMatch(/password/)
  })
})
