import { describe, expect, it } from 'vitest'
import { canAdminWrite, hasAdminPermission, isAdminMfaSessionValid, stripSessionCredentials } from './security.js'

describe('stripSessionCredentials', () => {
  it('removes bearer credentials while retaining public session and user fields', () => {
    const response = stripSessionCredentials({
      token: 'sign-in-token',
      session: { id: 'session-id', token: 'session-token', expiresAt: '2026-01-01T00:00:00.000Z' },
      user: { id: 'user-id', email: 'user@example.com' },
    })

    expect(response).toEqual({
      session: { id: 'session-id', expiresAt: '2026-01-01T00:00:00.000Z' },
      user: { id: 'user-id', email: 'user@example.com' },
    })
  })

  describe('admin MFA session authorization', () => {
    const now = Date.now()

    it('requires enrolled MFA, a verified session, and an unexpired admin session', () => {
      expect(isAdminMfaSessionValid(false, false, new Date(now), now)).toBe(false)
      expect(isAdminMfaSessionValid(true, false, new Date(now), now)).toBe(false)
      expect(isAdminMfaSessionValid(true, true, new Date(now - 8 * 60 * 60 * 1000 - 1), now)).toBe(false)
      expect(isAdminMfaSessionValid(true, true, new Date(now + 1), now)).toBe(false)
      expect(isAdminMfaSessionValid(true, true, new Date(now), now)).toBe(true)
    })
  })

  describe('administrator permissions', () => {
    it('gives super administrators every section and denies customer roles', () => {
      const permissions = ['overview', 'users', 'investments', 'payments', 'plans', 'activity', 'security', 'compliance'] as const
      for (const permission of permissions) {
        expect(hasAdminPermission('super_admin', permission)).toBe(true)
        expect(hasAdminPermission('customer', permission)).toBe(false)
      }
    })

    it('does not widen role access for read-only support accounts', () => {
      expect(hasAdminPermission('support_admin', 'users')).toBe(true)
      expect(hasAdminPermission('support_admin', 'payments')).toBe(false)
      expect(hasAdminPermission('support_admin', 'compliance')).toBe(false)
      expect(canAdminWrite('support_admin', 'users', true)).toBe(false)
    })

    it('keeps compliance actions separate from financial permissions', () => {
      expect(hasAdminPermission('compliance_officer', 'compliance')).toBe(true)
      expect(hasAdminPermission('compliance_officer', 'payments')).toBe(false)
      expect(canAdminWrite('compliance_officer', 'compliance', false)).toBe(true)
      expect(canAdminWrite('finance_admin', 'payments', false)).toBe(false)
    })

    it('allows authorized compliance staff to manage referrals and rewards, but not read-only staff', () => {
      expect(hasAdminPermission('compliance_officer', 'referrals')).toBe(true)
      expect(canAdminWrite('compliance_officer', 'referrals', false)).toBe(true)
      expect(canAdminWrite('compliance_officer', 'rewards', false)).toBe(true)
      expect(canAdminWrite('support_admin', 'referrals', false)).toBe(false)
      expect(canAdminWrite('super_admin', 'rewards', true)).toBe(false)
    })
  })
})
