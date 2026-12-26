import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowDownCircle, ArrowRight, ArrowUpCircle, Bell, Briefcase, CircleHelp, FileText,
  Home, LogOut, ShieldCheck, TrendingUp, UserRound, Users, Wallet,
} from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { PaymentCenter } from '../components/PaymentCenter'
import { loadDashboardData, type DashboardData } from '../lib/dashboardData'
import { activateFundedInvestment } from '../lib/investmentApi'
import { investmentCountdown } from '../lib/investmentMath'
import { apiRequest } from '../lib/api'
import { IdentityVerificationSection } from '../components/IdentityVerificationSection'
import { SecurityCenter } from '../components/SecurityCenter'

const sections = [
  { id: 'overview', label: 'Overview', icon: Home },
  { id: 'portfolio', label: 'My Portfolio', icon: Wallet },
  { id: 'opportunities', label: 'Investment Opportunities', icon: TrendingUp },
  { id: 'investments', label: 'My Investments', icon: Briefcase },
  { id: 'deposits', label: 'Deposits', icon: ArrowDownCircle },
  { id: 'withdrawals', label: 'Withdrawals', icon: ArrowUpCircle },
  { id: 'transactions', label: 'Transactions', icon: FileText },
  { id: 'referrals', label: 'Referral Program', icon: Users },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'profile', label: 'Profile & Settings', icon: UserRound },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'identity', label: 'Identity verification', icon: ShieldCheck },
  { id: 'support', label: 'Support', icon: CircleHelp },
] as const

type DashboardSection = typeof sections[number]['id']

function formatCurrency(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
}

function formatDate(value: string | null) {
  if (!value) return '—'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function useMaturityClock(serverTimestamp: string | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const serverTime = serverTimestamp ? Date.parse(serverTimestamp) : Number.NaN
    const clientTime = Date.now()
    const timer = window.setInterval(() => {
      setNow(Number.isFinite(serverTime) ? serverTime + Date.now() - clientTime : Date.now())
    }, 1_000)
    return () => window.clearInterval(timer)
  }, [serverTimestamp])
  return now
}

function EmptyState({ children }: { children: string }) {
  return <div className="dashboard-empty">{children}</div>
}

function StatusTag({ value }: { value: string }) {
  return <span className={`dashboard-status dashboard-status-${value}`}>{value.replaceAll('_', ' ')}</span>
}

function AccountTable({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="dashboard-table-wrap">
      <table className="dashboard-table">
        <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function ValueCards({ data }: { data: DashboardData }) {
  const currencies = data.balances
  const cards = [
    { label: 'Account balance', key: 'total_balance' as const },
    { label: 'Invested capital', key: 'invested_balance' as const },
    { label: 'Available balance', key: 'available_balance' as const },
    { label: 'Pending withdrawals', key: 'pending_withdrawal_balance' as const },
    { label: 'Total earnings', key: 'total_earnings' as const },
  ]

  return (
    <div className="dashboard-metrics">
      {cards.map((card) => (
        <article className="dashboard-metric" key={card.key}>
          <span>{card.label}</span>
          {currencies.length === 0
            ? <strong>—</strong>
            : currencies.map((balance) => <strong key={`${card.key}-${balance.currency}`}>{formatCurrency(balance[card.key], balance.currency)}</strong>)}
          <small>{currencies.length === 0 ? 'No posted ledger balance' : 'From posted ledger entries'}</small>
        </article>
      ))}
    </div>
  )
}

function InvestmentRows({ data, now }: { data: DashboardData; now: number }) {
  if (data.investments.length === 0) return <EmptyState>No investment records are available.</EmptyState>
  return (
    <AccountTable headers={['Opportunity', 'Principal', 'Status', 'Activated', 'Maturity', 'Eligibility']}>
      {data.investments.map((investment) => (
        <tr key={investment.id}>
          <td>{investment.opportunity_name}</td>
          <td>{formatCurrency(investment.principal, investment.currency)}</td>
          <td><StatusTag value={investment.status} /></td>
          <td>{formatDate(investment.activated_at)}</td>
          <td>{formatDate(investment.maturity_at)}</td>
          <td>{investmentCountdown(investment.maturity_at, investment.status, now)}</td>
        </tr>
      ))}
    </AccountTable>
  )
}

function WithdrawalRows({ data }: { data: DashboardData }) {
  if (data.withdrawals.length === 0) return <EmptyState>No withdrawal records are available.</EmptyState>
  return (
    <AccountTable headers={['Date', 'Amount', 'Status', 'Reason / reference']}>
      {data.withdrawals.map((withdrawal) => (
        <tr key={withdrawal.id}>
          <td>{formatDate(withdrawal.created_at)}</td>
          <td>{formatCurrency(withdrawal.amount, withdrawal.currency)}</td>
          <td><StatusTag value={withdrawal.status} /></td>
          <td>{withdrawal.failure_reason || withdrawal.provider_reference || '—'}</td>
        </tr>
      ))}
    </AccountTable>
  )
}

function TransactionRows({ data }: { data: DashboardData }) {
  if (data.transactions.length === 0) return <EmptyState>No transaction records are available.</EmptyState>
  return (
    <AccountTable headers={['Date', 'Type', 'Description', 'Amount', 'Status']}>
      {data.transactions.map((transaction) => (
        <tr key={transaction.id}>
          <td>{formatDate(transaction.created_at)}</td>
          <td>{transaction.transaction_type}</td>
          <td>{transaction.description || transaction.reference}</td>
          <td>{formatCurrency(transaction.amount, transaction.currency)}</td>
          <td><StatusTag value={transaction.status} /></td>
        </tr>
      ))}
    </AccountTable>
  )
}

function InvestmentOpportunities({
  data,
  onActivity,
}: {
  data: DashboardData
  onActivity: () => void
}) {
  const [planId, setPlanId] = useState('')
  const [amount, setAmount] = useState(() => data.investmentPlans[0]?.required_amount ?? '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const selectedPlanId = data.investmentPlans.some((plan) => plan.id === planId)
    ? planId
    : data.investmentPlans[0]?.id ?? ''
  const selectedPlan = data.investmentPlans.find((plan) => plan.id === selectedPlanId)
  const availableBalance = selectedPlan
    ? data.balances.find((balance) => balance.currency === selectedPlan.currency)?.available_balance ?? 0
    : 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedPlan) return
    setSaving(true)
    setMessage('')
    setError('')
    try {
      const result = await activateFundedInvestment({
        planId: selectedPlan.id,
        amount,
        idempotencyKey,
      })
      setMessage(`Investment ${result.investment_id} is active. Maturity: ${formatDate(result.maturity_timestamp)}. Returns are disabled until approved terms and funding are configured.`)
      setAmount('')
      setIdempotencyKey(crypto.randomUUID())
      onActivity()
    } catch (activationError) {
      setError(activationError instanceof Error ? activationError.message : 'Investment could not be activated.')
    } finally {
      setSaving(false)
    }

  }

  return (
    <section className="dashboard-card">
      <h2>Investment opportunities</h2>
      <p>Only administrator-enabled plans appear here. Investment principal is transferred from your verified available ledger balance. Return terms are not configured, so no return is projected or credited.</p>
      {data.investmentPlans.length === 0
        ? <EmptyState>No active investment plans are configured.</EmptyState>
        : (
          <div className="investment-opportunity-layout">
            <div className="investment-plan-list">
              {data.investmentPlans.map((plan) => (
                <article className={plan.id === selectedPlanId ? 'investment-plan-card selected' : 'investment-plan-card'} key={plan.id}>
                  <span>{plan.package_key ? `${plan.package_key} package` : 'Investment plan'} · {plan.maturity_days}-day term · {plan.currency}</span>
                  <h3>{plan.name}</h3>
                  <p>{plan.description || 'No plan description provided.'}</p>
                  {plan.required_amount && <strong>${plan.required_amount} required amount</strong>}
                  <small>Benefits: {plan.approved_benefits || 'Owner approval required.'}</small>
                  <small>Fees: {plan.fees || 'Owner approval required.'}</small>
                  <small>Available balance: {formatCurrency(data.balances.find((balance) => balance.currency === plan.currency)?.available_balance ?? 0, plan.currency)}</small>
                  <button className="dashboard-secondary-link" type="button" onClick={() => { setPlanId(plan.id); setAmount(plan.required_amount ?? ''); setIdempotencyKey(crypto.randomUUID()); setMessage(''); setError('') }}>
                    {plan.id === selectedPlanId ? 'Selected' : 'Select plan'}
                  </button>
                </article>
              ))}
            </div>
            <form className="investment-activation-form" onSubmit={(event) => void submit(event)}>
              <h3>Activate investment</h3>
              <label>
                <span>Investment plan</span>
                <select value={selectedPlanId} onChange={(event) => { const next = data.investmentPlans.find((plan) => plan.id === event.target.value); setPlanId(event.target.value); setAmount(next?.required_amount ?? ''); setIdempotencyKey(crypto.randomUUID()); setMessage(''); setError('') }}>
                  {data.investmentPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {plan.maturity_days} days</option>)}
                </select>
              </label>
              <label>
                <span>Amount ({selectedPlan?.currency ?? '—'})</span>
                <input type="number" inputMode="decimal" min="0.000000000000000001" step="any"
                  max={availableBalance} value={amount} onChange={(event) => { setAmount(event.target.value); setIdempotencyKey(crypto.randomUUID()) }}
                  required readOnly={Boolean(selectedPlan?.package_key)}
                  disabled={!selectedPlan || availableBalance <= 0} />
              </label>
              <small>Available: {selectedPlan ? formatCurrency(availableBalance, selectedPlan.currency) : '—'}</small>
              {message && <p className="investment-activation-message" role="status">{message}</p>}
              {error && <p className="payment-center-error" role="alert">{error}</p>}
              <button className="button button-gold dashboard-action-link" type="submit"
                disabled={saving || !selectedPlan || availableBalance <= 0 || !amount}>
                {saving ? 'Activating…' : 'Invest available funds'}
              </button>
            </form>
          </div>
        )}
    </section>
  )
}

function SectionContent({
  section,
  data,
  now,
  userEmail,
  onProfileSaved,
  onActivity,
}: {
  section: DashboardSection
  data: DashboardData
  now: number
  userEmail: string
  onProfileSaved: (profile: DashboardData['profile']) => void
  onActivity: () => void
}) {
  if (section === 'overview') {
    return (
      <>
        <ValueCards data={data} />
        <div className="dashboard-content-grid">
          <section className="dashboard-card">
            <h2>Investment history</h2>
            <InvestmentRows data={{ ...data, investments: data.investments.slice(0, 4) }} now={now} />
          </section>
          <section className="dashboard-card">
            <h2>Recent transactions</h2>
            <TransactionRows data={{ ...data, transactions: data.transactions.slice(0, 5) }} />
          </section>
        </div>
        <section className="dashboard-card verification-card">
          <ShieldCheck size={19} />
          <div><h2>Account verification</h2><p>Email: {data.profile?.email_verified ? 'Verified' : 'Not verified'} · Identity: {data.profile?.identity_verification_status ?? 'Not available'}</p></div>
          {!data.profile?.email_verified && <Link to="/verify-email">Verify email <ArrowRight size={14} /></Link>}
        </section>
      </>
    )
  }

  if (section === 'portfolio') {
    return <><ValueCards data={data} /><section className="dashboard-card"><h2>Portfolio breakdown</h2><InvestmentRows data={data} now={now} /></section></>
  }
  if (section === 'opportunities') {
    return (
      <InvestmentOpportunities data={data} onActivity={onActivity} />
    )
  }
  if (section === 'investments') return <section className="dashboard-card"><h2>My investments</h2><InvestmentRows data={data} now={now} /></section>
  if (section === 'deposits') {
    return (
      <section className="dashboard-card">
        <h2>Deposits</h2>
        <PaymentCenter flow="deposit" onActivity={onActivity} />
        {data.deposits.length === 0 ? <EmptyState>No deposit records are available.</EmptyState> : (
          <AccountTable headers={['Date', 'Amount', 'Status', 'Reference']}>
            {data.deposits.map((deposit) => <tr key={deposit.id}><td>{formatDate(deposit.created_at)}</td><td>{formatCurrency(deposit.amount, deposit.currency)}</td><td><StatusTag value={deposit.status} /></td><td>{deposit.provider_reference || '—'}</td></tr>)}
          </AccountTable>
        )}
      </section>
    )
  }
  if (section === 'withdrawals') {
    return (
      <section className="dashboard-card">
        <h2>Withdrawals</h2>
        <PaymentCenter flow="withdrawal" onActivity={onActivity} />
        <WithdrawalRows data={data} />
      </section>
    )
  }
  if (section === 'transactions') return <section className="dashboard-card"><h2>Transactions</h2><TransactionRows data={data} /></section>
  if (section === 'referrals') {
    const qualified = data.referrals.filter((referral) => referral.status === 'qualified').length
    const pending = data.referrals.filter((referral) => referral.status === 'pending').length
    const rejected = data.referrals.filter((referral) => referral.status === 'rejected').length
    const referralLink = `${window.location.origin}/register?ref=${encodeURIComponent(data.profile?.referral_code ?? '')}`
    async function copyReferralLink() {
      try {
        await navigator.clipboard.writeText(referralLink)
      } catch {
        window.prompt('Copy your referral link:', referralLink)
      }
    }
    return (
      <>
        <section className="dashboard-card">
          <h2>Referral & rewards</h2>
          <p>This campaign is not active. Referral totals update only after a published eligibility rule and authorized verification are completed.</p>
          <div className="referral-code-box"><span>Your referral code</span><strong>{data.profile?.referral_code ?? '—'}</strong></div>
          <label className="dashboard-profile-form"><span>Unique referral link</span><input readOnly value={referralLink} /></label>
          <button className="button button-gold dashboard-action-link" type="button" onClick={() => void copyReferralLink()}>Copy referral link</button>
          <div className="dashboard-metrics referral-metrics">
            <article className="dashboard-metric"><span>Total referrals</span><strong>{data.referrals.length}</strong></article>
            <article className="dashboard-metric"><span>Qualified</span><strong>{qualified}</strong></article>
            <article className="dashboard-metric"><span>Pending</span><strong>{pending}</strong></article>
            <article className="dashboard-metric"><span>Rejected</span><strong>{rejected}</strong></article>
          </div>
        </section>
        <section className="dashboard-card">
          <h2>Rolex Reward Progress</h2>
          <p>{qualified} / 20 qualified referrals</p>
          <div className="referral-progress" role="progressbar" aria-label="Rolex referral reward progress" aria-valuemin={0} aria-valuemax={20} aria-valuenow={Math.min(qualified, 20)}>
            <span style={{ width: `${Math.min(100, (qualified / 20) * 100)}%` }} />
          </div>
          <div className="status-pill status-pill-muted"><i />Reward unavailable pending legal and owner approval</div>
        </section>
        <section className="dashboard-card">
          <h2>Available rewards</h2>
          <div className="investment-plan-list">
            <article className="investment-plan-card"><span>Rolex reward</span><h3>Rolex wristwatch</h3><p>Qualification target: 20 eligible and verified referrals. Campaign not published.</p></article>
            <article className="investment-plan-card"><span>Car reward</span><h3>Vehicle campaign</h3><p>Car category and qualification threshold require owner and legal approval.</p></article>
            <article className="investment-plan-card"><span>Dubai reward</span><h3>Company-sponsored Dubai trip</h3><p>Covered expenses and qualification criteria are not established.</p></article>
          </div>
        </section>
        <section className="dashboard-card">
          <h2>Claim and reward history</h2>
          <EmptyState>No approved reward claims or fulfilment records are available.</EmptyState>
        </section>
      </>
    )
  }
  if (section === 'notifications') {
    return (
      <section className="dashboard-card">
        <h2>Notifications</h2>
        {data.notifications.length === 0 ? <EmptyState>No notifications are available.</EmptyState> : (
          <ul className="dashboard-notifications">
            {data.notifications.map((notice) => <li key={notice.id}><div><strong>{notice.title}</strong><p>{notice.message}</p><small>{formatDate(notice.created_at)}</small></div><StatusTag value={notice.is_read ? 'read' : 'unread'} /></li>)}
          </ul>
        )}
      </section>
    )
  }
  if (section === 'profile') return <ProfileSettings data={data} email={userEmail} onProfileSaved={onProfileSaved} />
  if (section === 'security') {
    return (
      <SecurityCenter email={userEmail} />
    )
  }
  if (section === 'identity') return <IdentityVerificationSection />
  return (
    <section className="dashboard-card">
      <h2>Support</h2>
      <p>For assistance, contact the team through the public contact page. No support ticket has been submitted from this dashboard.</p>
      <Link className="button button-gold dashboard-action-link" to="/contact">Contact support <ArrowRight size={15} /></Link>
    </section>
  )
}

function ProfileSettings({
  data,
  email,
  onProfileSaved,
}: {
  data: DashboardData
  email: string
  onProfileSaved: (profile: DashboardData['profile']) => void
}) {
  const [fullName, setFullName] = useState(data.profile?.full_name ?? '')
  const [phone, setPhone] = useState(data.profile?.phone ?? '')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (fullName.trim().length < 2 || fullName.trim().length > 100) {
      setMessage('Enter a name between 2 and 100 characters.')
      return
    }
    if (phone.trim() && (phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15)) {
      setMessage('Enter a valid phone number, including the country code.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const profile = await apiRequest<NonNullable<DashboardData['profile']>>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName: fullName.trim(), phone: phone.trim() }),
      })
      onProfileSaved(profile)
      setMessage('Profile updated.')
    } catch (error) {
      setMessage(error instanceof Error ? `Profile could not be updated: ${error.message}` : 'Profile could not be updated.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="dashboard-card">
      <h2>Profile & settings</h2>
      <form className="dashboard-profile-form" onSubmit={save}>
        <label><span>Full name</span><input value={fullName} maxLength={100} required onChange={(event) => setFullName(event.target.value)} /></label>
        <label><span>Email address</span><input value={email} readOnly /></label>
        <label><span>Phone number</span><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
        <p className="dashboard-form-message" role="status">{message}</p>
        <button className="button button-gold dashboard-action-link" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
      </form>
    </section>
  )
}

export function DashboardPage() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedSection = searchParams.get('section') as DashboardSection | null
  const section: DashboardSection = sections.some((item) => item.id === requestedSection) && requestedSection
    ? requestedSection
    : 'overview'
  const userId = user?.id ?? ''
  const [loadState, setLoadState] = useState<{
    userId: string
    data: DashboardData | null
    loading: boolean
    error: string
  }>(() => ({ userId, data: null, loading: true, error: '' }))
  const [refreshVersion, setRefreshVersion] = useState(0)
  const isCurrentUserState = loadState.userId === userId
  const data = isCurrentUserState ? loadState.data : null
  const loading = !isCurrentUserState || loadState.loading
  const error = isCurrentUserState ? loadState.error : ''
  const [signOutError, setSignOutError] = useState('')
  const now = useMaturityClock(data?.serverNow ?? null)
  const activeSection = useMemo(() => sections.find((item) => item.id === section) ?? sections[0], [section])

  useEffect(() => {
    if (!userId) return
    let active = true
    void loadDashboardData(userId).then((result) => {
      if (active) setLoadState({ userId, data: result, loading: false, error: '' })
    }).catch((loadError: unknown) => {
      if (active) setLoadState({
        userId,
        data: null,
        loading: false,
        error: loadError instanceof Error ? loadError.message : 'Account data could not be loaded.',
      })
    })
    return () => { active = false }
  }, [userId, refreshVersion])

  async function logout() {
    setSignOutError('')
    const result = await signOut()
    if (result.ok) navigate('/login', { replace: true })
    else setSignOutError(result.message)
  }

  function chooseSection(next: DashboardSection) {
    setSearchParams(next === 'overview' ? {} : { section: next })
  }

  function updateProfile(profile: DashboardData['profile']) {
    setLoadState((current) => current.userId === userId && current.data
      ? { ...current, data: { ...current.data, profile } }
      : current)
  }

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <Link className="dashboard-brand" to="/"><span className="dashboard-brand-crown">Ω</span><span><strong>OMEGA</strong><strong>EMPIRE</strong></span></Link>
        <div className="dashboard-user"><span className="dashboard-user-avatar">{(data?.profile?.full_name ?? user?.email ?? 'U').slice(0, 1).toUpperCase()}</span><div><strong>{data?.profile?.full_name ?? 'Your account'}</strong><small>{user?.email}</small></div></div>
        <nav className="dashboard-nav" aria-label="Account navigation">
          {sections.map((item) => {
            const Icon = item.icon
            return <button key={item.id} className={section === item.id ? 'dashboard-nav-item active' : 'dashboard-nav-item'} type="button" onClick={() => chooseSection(item.id)} aria-current={section === item.id ? 'page' : undefined}><Icon size={16} /><span>{item.label}</span></button>
          })}
          <button className="dashboard-nav-item dashboard-logout" type="button" onClick={logout}><LogOut size={16} /><span>Logout</span></button>
        </nav>
        <Link className="dashboard-public-link" to="/">← Return to public website</Link>
      </aside>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div><span className="dashboard-eyebrow">CUSTOMER ACCOUNT</span><h1>{activeSection.label}</h1></div>
          <div className="dashboard-header-right"><span className="dashboard-secure-indicator"><i /> Secure session</span><button className="dashboard-header-logout" onClick={logout} type="button"><LogOut size={15} /> Sign out</button></div>
        </header>
        {signOutError && <p className="dashboard-error" role="alert">{signOutError}</p>}
        {loading ? <div className="dashboard-card dashboard-loading">Loading account records…</div>
          : error ? <div className="dashboard-error" role="alert">{error}</div>
            : data ? <div key={section} className="dashboard-section-transition"><SectionContent section={section} data={data} now={now} userEmail={user?.email ?? ''} onProfileSaved={updateProfile} onActivity={() => setRefreshVersion((version) => version + 1)} /></div> : null}
        <footer className="dashboard-footer">Financial figures are derived from posted ledger entries. Payment actions are available only when an approved provider and trusted backend configuration are enabled.</footer>
      </main>
    </div>
  )
}
