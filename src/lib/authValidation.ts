export interface RegistrationInput {
  fullName: string
  email: string
  password: string
  referralCode: string
}

export function validateRegistration(input: RegistrationInput): string | null {
  if (input.fullName.trim().length < 2 || input.fullName.trim().length > 100) {
    return 'Enter a name between 2 and 100 characters.'
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    return 'Enter a valid email address.'
  }
  if (input.password.length < 12 || input.password.length > 128) {
    return 'Use a password between 12 and 128 characters.'
  }
  if (input.referralCode.trim().length > 32) {
    return 'Referral codes can be up to 32 characters.'
  }
  return null
}

export function validateCredentials(email: string, password: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return 'Enter a valid email address.'
  }
  if (password.length === 0) {
    return 'Enter your password.'
  }
  return null
}
