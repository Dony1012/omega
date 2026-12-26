export type AdminPermission = 'overview' | 'users' | 'investments' | 'payments' | 'plans' | 'referrals' | 'rewards' | 'activity' | 'security' | 'compliance'

const adminPermissions: Record<AdminPermission, readonly string[]> = {
  overview: ['super_admin', 'admin', 'support_admin', 'finance_admin', 'compliance_officer'],
  users: ['super_admin', 'admin', 'support_admin'],
  investments: ['super_admin', 'admin', 'support_admin'],
  payments: ['super_admin', 'admin', 'finance_admin'],
  plans: ['super_admin', 'admin'],
  referrals: ['super_admin', 'admin', 'support_admin', 'compliance_officer'],
  rewards: ['super_admin', 'compliance_officer'],
  activity: ['super_admin', 'admin'],
  security: ['super_admin', 'admin'],
  compliance: ['super_admin', 'compliance_officer'],
}

export function hasAdminPermission(role: string, permission: AdminPermission) {
  return adminPermissions[permission].includes(role)
}

export function canAdminWrite(role: string, permission: AdminPermission, readOnly: boolean) {
  if (readOnly) return false
  const writeRoles = permission === 'compliance' || permission === 'rewards'
    ? ['super_admin', 'compliance_officer']
    : permission === 'referrals'
      ? ['super_admin', 'admin', 'compliance_officer']
      : ['super_admin', 'admin']
  return writeRoles.includes(role)
}

export function stripSessionCredentials(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload
  const record = payload as Record<string, unknown>
  delete record.token
  if (record.session && typeof record.session === 'object' && !Array.isArray(record.session)) {
    delete (record.session as Record<string, unknown>).token
  }
  return record
}

export function isAdminMfaSessionValid(
  twoFactorEnabled: boolean,
  twoFactorVerified: boolean,
  sessionCreatedAt: Date,
  now = Date.now(),
) {
  const age = now - sessionCreatedAt.getTime()
  return twoFactorEnabled && twoFactorVerified && age >= 0 && age <= 8 * 60 * 60 * 1000
}
