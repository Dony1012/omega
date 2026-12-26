import { createContext } from 'react'

export interface AuthUser {
  id: string
  email: string
  name: string
  emailVerified: boolean
}

export interface AuthSession {
  id: string
  expiresAt: string
}

export interface AuthResult {
  ok: boolean
  message: string
  twoFactorRequired?: boolean
}

export interface RegisterDetails {
  fullName: string
  email: string
  password: string
  referralCode: string
}

export interface AuthContextValue {
  user: AuthUser | null
  session: AuthSession | null
  loading: boolean
  configured: boolean
  initializationError: string | null
  recoveryPending: boolean
  signIn: (email: string, password: string) => Promise<AuthResult>
  verifyTwoFactorCode: (code: string) => Promise<AuthResult>
  signUp: (details: RegisterDetails) => Promise<AuthResult>
  signOut: () => Promise<AuthResult>
  requestPasswordReset: (email: string) => Promise<AuthResult>
  updatePassword: (password: string) => Promise<AuthResult>
  resendVerification: (email: string) => Promise<AuthResult>
}

export const AuthContext = createContext<AuthContextValue | null>(null)
