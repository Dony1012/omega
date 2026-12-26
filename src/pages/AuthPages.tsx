import { useState, type ChangeEvent, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, Crown, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { validateCredentials, validateRegistration } from '../lib/authValidation'
import { Brand } from '../components/Brand'

function AuthLayout({ children, title, description }: { children: ReactNode; title: string; description: string }) {
  return (
    <main className="auth-page">
      <div className="auth-topbar">
        <Brand />
        <Link className="auth-back-link" to="/"><ArrowLeft size={15} /> Back to website</Link>
      </div>
      <section className="auth-panel">
        <div className="auth-panel-mark"><Crown size={18} /><ShieldCheck size={18} /></div>
        <p className="auth-eyebrow">OMEGA EMPIRE ACCOUNT</p>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
        <p className="auth-privacy-note"><ShieldCheck size={14} /> Passwords are handled by the configured authentication provider.</p>
      </section>
    </main>
  )
}

function FormNotice({ message, kind = 'error' }: { message: string; kind?: 'error' | 'success' }) {
  if (!message) return null
  return <div className={`form-notice form-notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{message}</div>
}

function AuthInput({ label, type = 'text', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="auth-field">
      <span>{label}</span>
      <input type={type} {...props} />
    </label>
  )
}

function PasswordInput({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const [visible, setVisible] = useState(false)
  return (
    <label className="auth-field">
      <span>{label}</span>
      <span className="auth-password-control">
        <input type={visible ? 'text' : 'password'} {...props} />
        <button
          type="button"
          className="auth-password-toggle"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </span>
    </label>
  )
}

function usePending() {
  const [pending, setPending] = useState(false)
  return { pending, setPending }
}

export function LoginPage() {
  const { signIn, verifyTwoFactorCode, configured, initializationError } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { pending, setPending } = usePending()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [twoFactorRequired, setTwoFactorRequired] = useState(false)
  const [twoFactorCode, setTwoFactorCode] = useState('')
  const [message, setMessage] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    const validation = twoFactorRequired ? '' : validateCredentials(email, password)
    if (validation) {
      setMessage(validation)
      return
    }

    setPending(true)
    const result = twoFactorRequired
      ? await verifyTwoFactorCode(twoFactorCode)
      : await signIn(email, password)
    setPending(false)
    if (!result.ok) {
      setMessage(result.message)
      if (result.twoFactorRequired) setTwoFactorRequired(true)
      return
    }

    const state = location.state as { from?: { pathname?: string; search?: string } } | null
    const destination = state?.from?.pathname?.startsWith('/') && !state.from.pathname.startsWith('//')
      ? `${state.from.pathname}${state.from.search ?? ''}`
      : '/dashboard'
    navigate(destination, { replace: true })
  }

  return (
    <AuthLayout title="Welcome back" description="Sign in to securely view your account.">
      {!configured && <FormNotice message="Authentication is not live yet. Render PostgreSQL, Better Auth, email delivery, and the required environment variables must be configured first." />}
      {initializationError && <FormNotice message={initializationError} />}
      <form className="auth-form" onSubmit={submit}>
        {!twoFactorRequired && <>
          <AuthInput label="Email address" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          <PasswordInput label="Password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          <div className="auth-inline-link"><Link to="/forgot-password">Forgot password?</Link></div>
        </>}
        {twoFactorRequired && <AuthInput label="Authenticator code or backup code" autoComplete="one-time-code" required value={twoFactorCode} onChange={(event) => setTwoFactorCode(event.target.value)} />}
        <FormNotice message={message} />
        <button className="button button-gold auth-submit" disabled={pending || !configured} type="submit">
          {pending ? 'Verifying…' : twoFactorRequired ? 'Verify and sign in' : 'Sign in'} <ArrowRight size={16} />
        </button>
        {twoFactorRequired && <button className="auth-inline-link" type="button" onClick={() => { setTwoFactorRequired(false); setTwoFactorCode(''); setPassword(''); setMessage('') }}>Start over</button>}
      </form>
      {!twoFactorRequired && <p className="auth-switch">New to Omega Empire? <Link to="/register">Create an account</Link></p>}
    </AuthLayout>
  )
}

export function RegisterPage() {
  const { signUp, configured } = useAuth()
  const [searchParams] = useSearchParams()
  const { pending, setPending } = usePending()
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState(false)
  const [fields, setFields] = useState({ fullName: '', email: '', password: '', referralCode: searchParams.get('ref')?.trim().slice(0, 32) ?? '' })
  const update = (key: keyof typeof fields) => (event: ChangeEvent<HTMLInputElement>) => {
    setFields((current) => ({ ...current, [key]: event.target.value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setSuccess(false)
    const validation = validateRegistration(fields)
    if (validation) {
      setMessage(validation)
      return
    }

    setPending(true)
    const result = await signUp(fields)
    setPending(false)
    setMessage(result.message)
    setSuccess(result.ok)
  }

  return (
    <AuthLayout title="Create your account" description="Register to access your private account dashboard.">
      {!configured && <FormNotice message="Account registration is unavailable until the Render backend and email delivery are configured by the project owner." />}
      <form className="auth-form" onSubmit={submit}>
        <AuthInput label="Full name" autoComplete="name" maxLength={100} required value={fields.fullName} onChange={update('fullName')} />
        <AuthInput label="Email address" type="email" autoComplete="email" required value={fields.email} onChange={update('email')} />
        <PasswordInput label="Password" autoComplete="new-password" minLength={12} maxLength={128} required value={fields.password} onChange={update('password')} />
        <AuthInput label="Referral code (optional)" maxLength={32} value={fields.referralCode} onChange={update('referralCode')} />
        <p className="auth-hint">Use at least 12 characters. Email verification will be required when authentication is configured.</p>
        <FormNotice message={message} kind={success ? 'success' : 'error'} />
        <button className="button button-gold auth-submit" disabled={pending || !configured} type="submit">
          {pending ? 'Creating account…' : 'Create account'} <ArrowRight size={16} />
        </button>
      </form>
      <p className="auth-switch">Already registered? <Link to="/login">Sign in</Link></p>
    </AuthLayout>
  )
}

export function ForgotPasswordPage() {
  const { requestPasswordReset, configured } = useAuth()
  const { pending, setPending } = usePending()
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setMessage('Enter a valid email address.')
      setSuccess(false)
      return
    }
    setPending(true)
    const result = await requestPasswordReset(email)
    setPending(false)
    setMessage(result.message)
    setSuccess(result.ok)
  }

  return (
    <AuthLayout title="Reset your password" description="Enter your email and we will send a secure reset link if the account is eligible.">
      {!configured && <FormNotice message="Password reset is unavailable until Render authentication and email delivery are configured." />}
      <form className="auth-form" onSubmit={submit}>
        <AuthInput label="Email address" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <FormNotice message={message} kind={success ? 'success' : 'error'} />
        <button className="button button-gold auth-submit" disabled={pending || !configured} type="submit">
          {pending ? 'Sending…' : 'Send reset link'} <ArrowRight size={16} />
        </button>
      </form>
      <p className="auth-switch"><Link to="/login">Return to sign in</Link></p>
    </AuthLayout>
  )
}

export function ResetPasswordPage() {
  const { updatePassword, recoveryPending, user, configured } = useAuth()
  const { pending, setPending } = usePending()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')

  if (configured && !recoveryPending) {
    return (
      <AuthLayout title="Password reset link needed" description="Open the password reset link from your email to continue.">
        <FormNotice message="This page only accepts an active password-recovery session. Request a new link if yours has expired." />
        <Link className="button button-gold auth-submit auth-link-button" to="/forgot-password">Request a reset link <ArrowRight size={16} /></Link>
      </AuthLayout>
    )
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password.length < 12 || password.length > 128) {
      setMessage('Use a password between 12 and 128 characters.')
      return
    }
    if (password !== confirmPassword) {
      setMessage('The password and confirmation do not match.')
      return
    }
    setPending(true)
    const result = await updatePassword(password)
    setPending(false)
    setMessage(result.message)
    if (result.ok) navigate('/login', { replace: true })
  }

  return (
    <AuthLayout title="Choose a new password" description="Your password is securely updated by the authentication provider.">
      {!configured && <FormNotice message="Authentication is not configured yet." />}
      {user && !recoveryPending && <FormNotice message="Open a password recovery link from your email to continue." />}
      <form className="auth-form" onSubmit={submit}>
        <AuthInput label="New password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
        <AuthInput label="Confirm new password" type="password" autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        <FormNotice message={message} />
        <button className="button button-gold auth-submit" type="submit" disabled={pending || !configured || !recoveryPending}>
          {pending ? 'Updating…' : 'Update password'} <ArrowRight size={16} />
        </button>
      </form>
    </AuthLayout>
  )
}

export function VerifyEmailPage() {
  const { user, configured, resendVerification } = useAuth()
  const location = useLocation()
  const { pending, setPending } = usePending()
  const [email, setEmail] = useState(user?.email ?? '')
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState(false)
  const verified = Boolean(user?.emailVerified) || new URLSearchParams(location.search).get('verified') === 'true'

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    const result = await resendVerification(email)
    setPending(false)
    setMessage(result.message)
    setSuccess(result.ok)
  }

  return (
    <AuthLayout title={verified ? 'Email verified' : 'Verify your email'} description={verified ? 'Your account email is confirmed.' : 'Confirm your email address to secure your account and continue.'}>
      {verified ? (
        <div className="auth-confirmed">
          <CheckCircle2 size={26} />
          <p>Your email has been verified. Sign in to continue to your account.</p>
          <Link className="button button-gold auth-submit auth-link-button" to="/login">Sign in <ArrowRight size={16} /></Link>
        </div>
      ) : (
        <>
          {!configured && <FormNotice message="Email verification is unavailable until the Render backend and SMTP email delivery are configured." />}
          <form className="auth-form" onSubmit={resend}>
            <AuthInput label="Email address" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <FormNotice message={message} kind={success ? 'success' : 'error'} />
            <button className="button button-gold auth-submit" type="submit" disabled={pending || !configured}>
              {pending ? 'Sending…' : 'Send verification link'} <ArrowRight size={16} />
            </button>
          </form>
          <p className="auth-switch"><Link to="/login">Return to sign in</Link></p>
        </>
      )}
    </AuthLayout>
  )
}
