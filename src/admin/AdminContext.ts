import { useOutletContext } from 'react-router-dom'
import type { AdminMembershipRow } from '../lib/database.types'

export type AdminRole = AdminMembershipRow['role']

export interface AdminRouteContext {
  role: AdminRole
  readOnly: boolean
  twoFactorEnabled: boolean
  twoFactorVerified: boolean
}

export function useAdminRoute() {
  return useOutletContext<AdminRouteContext>()
}
