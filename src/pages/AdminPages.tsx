import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  Activity, ArrowLeft, ArrowRight, BadgeDollarSign, BriefcaseBusiness, CircleUserRound, Download,
  FileClock, Gift, LayoutDashboard, LogOut, Search, ShieldCheck, UsersRound,
} from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useAdminRoute, type AdminRole } from '../admin/AdminContext'
import {
  getAdminOverview, getAdminUserDetail, listAdminActivity, listAdminPayments,
  listAdminInvestments, listAdminUserInvestments, listAdminUsers, listInvestmentPlans,
  saveInvestmentPlan, listAdminReferrals, reviewAdminReferral, listAdminRewards, saveAdminReward,
  listAdminRewardClaims, reviewAdminRewardClaim,
} from '../lib/adminApi'
import type { AdminReferralRow, AdminRewardClaimRow } from '../lib/adminApi'
import { toCsv } from '../lib/csv'
import { adminReferralsToCsv } from '../lib/referralCsv'
import type {
  AdminInvestmentRow, AdminPaymentRow, AdminUserDetailRow, InvestmentPlanRow, InvestmentRecordRow,
} from '../lib/database.types'
import { Brand } from '../components/Brand'
import { AdminComplianceSection } from './AdminComplianceSection'
import { AdminSecuritySection } from './AdminSecuritySection'

type AdminSection = 'overview' | 'users' | 'investments' | 'payments' | 'plans' | 'referrals' | 'rewards' | 'activity' | 'security' | 'compliance'

const accessBySection: Record<AdminSection, AdminRole[]> = {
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

const sectionInfo: Record<AdminSection, { label: string; icon: typeof LayoutDashboard }> = {
  overview: { label: 'Overview', icon: LayoutDashboard },
  users: { label: 'User management', icon: UsersRound },
  investments: { label: 'Investment monitoring', icon: BriefcaseBusiness },
  payments: { label: 'Transaction monitoring', icon: BadgeDollarSign },
  plans: { label: 'Investment plans', icon: BriefcaseBusiness },
  referrals: { label: 'Referral management', icon: UsersRound },
  rewards: { label: 'Rewards management', icon: Gift },
  activity: { label: 'Admin activity', icon: FileClock },
  security: { label: 'Security monitoring', icon: ShieldCheck },
  compliance: { label: 'Compliance & fraud', icon: Activity },
}

function useAdminResource<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string; complete: boolean }>(
    () => ({ key, data: null, error: '', complete: false }),
  )
  const current = state.key === key

  useEffect(() => {
    let active = true
    void load().then((data) => {
      if (active) setState({ key, data, error: '', complete: true })
    }).catch((error: unknown) => {
      if (active) {
        setState({
          key,
          data: null,
          error: error instanceof Error ? error.message : 'The requested admin data could not be loaded.',
          complete: true,
        })
      }
    })
    return () => { active = false }
  }, [key, load])

  return {
    data: current ? state.data : null,
    error: current ? state.error : '',
    loading: !current || !state.complete,
  }
}

function AdminNotice({ children, error = false }: { children: string; error?: boolean }) {
  return <div className={error ? 'admin-notice admin-notice-error' : 'admin-notice'} role={error ? 'alert' : 'status'}>{children}</div>
}

function LoadingOrError({ loading, error }: { loading: boolean; error: string }) {
  if (loading) return <div className="admin-panel admin-loading">Loading verified backend records…</div>
  if (error) return <AdminNotice error>{error}</AdminNotice>
  return null
}

export function AdminLoginPage() {
  const { signIn, verifyTwoFactorCode, configured } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [twoFactorRequired, setTwoFactorRequired] = useState(false)
  const [twoFactorCode, setTwoFactorCode] = useState('')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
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

    const state = location.state as { from?: { pathname?: string } } | null
    const destination = state?.from?.pathname?.startsWith('/admin') ? state.from.pathname : '/admin'
    navigate(destination, { replace: true })
  }

  return (
    <main className="admin-login-page">
      <header className="admin-login-topbar">
        <Brand />
        <Link to="/"><ArrowLeft size={15} /> Public website</Link>
      </header>
      <section className="admin-login-card">
        <div className="admin-login-icon"><ShieldCheck size={23} /></div>
        <p className="admin-eyebrow">RESTRICTED STAFF ACCESS</p>
        <h1>Administrator sign in</h1>
        <p className="admin-login-description">Sign in with an account that has an active administrator role. Admin permissions are checked by the database on every request.</p>
        {!configured && <AdminNotice error>Admin sign-in is unavailable until PostgreSQL, authentication, email delivery, and the required environment variables are configured. Apply migrations, verify the owner account, then provision it with npm run admin:provision.</AdminNotice>}
        <form className="admin-form" onSubmit={submit}>
          {!twoFactorRequired && <>
            <label><span>Email address</span><input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label><span>Password</span><input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          </>}
          {twoFactorRequired && <label><span>Authenticator code or backup code</span><input autoComplete="one-time-code" required value={twoFactorCode} onChange={(event) => setTwoFactorCode(event.target.value)} /></label>}
          {message && <AdminNotice error>{message}</AdminNotice>}
          <button className="admin-button admin-button-gold" type="submit" disabled={!configured || pending}>
            {pending ? 'Verifying…' : twoFactorRequired ? 'Verify and sign in' : 'Sign in to admin'} <ArrowRight size={16} />
          </button>
          {twoFactorRequired && <button className="admin-text-button" type="button" onClick={() => { setTwoFactorRequired(false); setTwoFactorCode(''); setPassword(''); setMessage('') }}>Start over</button>}
        </form>
        {!twoFactorRequired && <Link className="admin-reset-link" to="/forgot-password">Forgot password?</Link>}
        <p className="admin-login-disclaimer">Staff roles are assigned outside the application by an authorized project owner. Public account registration cannot grant admin access.</p>
      </section>
    </main>
  )
}

function MetricCard({
  label,
  value,
  icon: Icon,
  note = 'Live database value',
}: {
  label: string
  value: number | string
  icon: typeof UsersRound
  note?: string
}) {
  return (
    <article className="admin-metric">
      <div className="admin-metric-top"><span>{label}</span><Icon size={17} /></div>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  )
}

function OverviewSection() {
  const load = useCallback(() => getAdminOverview(), [])
  const { data, error, loading } = useAdminResource('overview', load)

  return (
    <section>
      <LoadingOrError loading={loading} error={error} />
      {data && (
        <>
          <div className="admin-metrics">
            <MetricCard label="Total users" value={data.total_users} icon={UsersRound} />
            <MetricCard label="New registrations" value={data.registrations_last_30_days} icon={CircleUserRound} note="Last 30 days" />
            <MetricCard label="Investments" value={data.total_investments} icon={BriefcaseBusiness} />
            <MetricCard label="Deposits" value={data.total_deposits} icon={BadgeDollarSign} />
            <MetricCard label="Withdrawals" value={data.total_withdrawals} icon={CircleUserRound} />
            <MetricCard label="Pending requests" value={data.pending_requests} icon={FileClock} />
            <MetricCard label="Pending deposits" value={data.pending_deposits} icon={BadgeDollarSign} />
            <MetricCard label="Pending withdrawals" value={data.pending_withdrawals} icon={CircleUserRound} />
            <MetricCard label="Platform activity · 24h" value={data.platform_activity_24h} icon={Activity} />
          </div>
          <section className="admin-panel">
            <div className="admin-section-heading">
              <div><h2>Recent administrator activity</h2><p>Latest audited actions across the admin console.</p></div>
            </div>
            {data.recent_admin_activity.length ? (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Action</th><th>Administrator</th><th>Target user</th><th>Date</th></tr></thead>
                  <tbody>{data.recent_admin_activity.map((item) => (
                    <tr key={item.id}>
                      <td><span className="admin-status">{item.action_type.replaceAll('_', ' ')}</span></td>
                      <td>{item.actor_email || 'System'}</td>
                      <td>{item.target_user_id || '—'}</td>
                      <td>{new Date(item.created_at).toLocaleString()}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p>No administrator activity has been recorded yet.</p>}
          </section>
          <section className="admin-panel admin-safety-panel">
            <ShieldCheck size={19} />
            <div><h2>Financial controls</h2><p>Provider confirmation is required for every payout. Administrators cannot adjust balances; any required review is time-limited and audited.</p></div>
          </section>
        </>
      )}
    </section>
  )
}

interface UserBundle {
  profile: AdminUserDetailRow
  investments: InvestmentRecordRow[]
}

function UsersSection() {
  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const usersLoad = useCallback(() => listAdminUsers(submittedSearch, offset), [submittedSearch, offset])
  const users = useAdminResource(`users:${submittedSearch}:${offset}`, usersLoad)
  const detailLoad = useCallback(async () => {
    if (!selectedId) return null
    const [profile, investments] = await Promise.all([
      getAdminUserDetail(selectedId),
      listAdminUserInvestments(selectedId),
    ])
    return { profile, investments } satisfies UserBundle
  }, [selectedId])
  const detail = useAdminResource(`user-detail:${selectedId || 'none'}`, detailLoad)

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setOffset(0)
    setSubmittedSearch(search.trim())
    setSelectedId('')
  }

  return (
    <section className="admin-panel">
      <div className="admin-section-heading"><div><h2>Users</h2><p>Search registered accounts and inspect their recorded investment history.</p></div></div>
      <form className="admin-search-form" onSubmit={submitSearch}>
        <label><Search size={16} /><input aria-label="Search users" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" /></label>
        <button className="admin-button admin-button-outline" type="submit">Search</button>
      </form>
      <LoadingOrError loading={users.loading} error={users.error} />
      {users.data && (
        <>
          {users.data.length === 0 ? <p className="admin-empty">No registered users match this search.</p> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>User</th><th>Account status</th><th>Email</th><th>Registered</th><th></th></tr></thead>
                <tbody>{users.data.map((item) => (
                  <tr key={item.user_id}>
                    <td><strong>{item.full_name || 'Name not recorded'}</strong><small>{item.user_id}</small></td>
                    <td><span className="admin-status">{item.account_status || 'Profile unavailable'}</span></td>
                    <td>{item.email || '—'}{item.email_verified && <small className="admin-verified">Email verified</small>}</td>
                    <td>{new Date(item.created_at).toLocaleDateString()}</td>
                    <td><button className="admin-text-button" type="button" onClick={() => setSelectedId(item.user_id)}>View profile</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <div className="admin-pagination">
            <span>Showing up to 50 records per page</span>
            <div><button className="admin-button admin-button-outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} type="button">Previous</button><button className="admin-button admin-button-outline" disabled={users.data.length < 50} onClick={() => setOffset(offset + 50)} type="button">Next</button></div>
          </div>
        </>
      )}
      {selectedId && (
        <section className="admin-user-detail">
          <div className="admin-section-heading"><div><h3>User profile & investment history</h3></div><button className="admin-text-button" onClick={() => setSelectedId('')} type="button">Close</button></div>
          <LoadingOrError loading={detail.loading} error={detail.error} />
          {detail.data && <UserDetail bundle={detail.data} />}
        </section>
      )}
    </section>
  )
}

function UserDetail({ bundle }: { bundle: UserBundle }) {
  const { profile, investments } = bundle
  return (
    <>
      <dl className="admin-user-fields">
        <div><dt>Name</dt><dd>{profile.full_name || 'Not recorded'}</dd></div>
        <div><dt>Email</dt><dd>{profile.email || 'Not recorded'} ({profile.email_verified ? 'verified' : 'unverified'})</dd></div>
        <div><dt>Phone</dt><dd>{profile.phone || 'Not recorded'}</dd></div>
        <div><dt>Account status</dt><dd>{profile.account_status || 'Profile unavailable'}</dd></div>
        <div><dt>Identity verification</dt><dd>{profile.identity_verification_status || 'Not recorded'}</dd></div>
      </dl>
      <h4>Investment history</h4>
      {investments.length === 0 ? <p className="admin-empty">No investment records found for this account.</p> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Opportunity</th><th>Principal</th><th>Status</th><th>Activation</th><th>Maturity</th></tr></thead>
            <tbody>{investments.map((investment) => (
              <tr key={investment.id}>
                <td>{investment.opportunity_name}</td>
                <td>{investment.principal} {investment.currency}</td>
                <td><span className="admin-status">{investment.status}</span></td>
                <td>{investment.activated_at ? new Date(investment.activated_at).toLocaleString() : '—'}</td>
                <td>{investment.maturity_at ? new Date(investment.maturity_at).toLocaleString() : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  )
}

function exportAdminPayments(records: AdminPaymentRow[]) {
  const headers = [
    'Type', 'User ID', 'User email', 'User name', 'Amount', 'Currency', 'Status',
    'Provider', 'Provider reference', 'Provider transaction ID', 'Crypto network',
    'Crypto asset', 'Crypto transaction hash', 'Failure reason', 'Review status', 'Review reason', 'Created at',
  ]
  const csv = toCsv(headers, records.map((record) => [
    record.record_type,
    record.user_id,
    record.user_email,
    record.user_name,
    record.amount,
    record.currency,
    record.status,
    record.payment_provider,
    record.provider_reference,
    record.provider_transaction_id,
    record.crypto_network,
    record.crypto_asset_code,
    record.crypto_transaction_hash,
    record.failure_reason,
    record.review_status,
    record.review_reason,
    record.created_at,
  ]))
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `omega-payment-records-${new Date().toISOString().slice(0, 10)}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

function exportAdminInvestments(records: AdminInvestmentRow[]) {
  const headers = [
    'Investment ID', 'User ID', 'User email', 'User name', 'Plan ID', 'Plan name',
    'Principal', 'Currency', 'Status', 'Term days', 'Activated at', 'Maturity at', 'Created at',
  ]
  const csv = toCsv(headers, records.map((record) => [
    record.investment_id,
    record.user_id,
    record.user_email,
    record.user_name,
    record.plan_id,
    record.plan_name,
    record.principal,
    record.currency,
    record.status,
    record.lock_days,
    record.activated_at,
    record.maturity_at,
    record.created_at,
  ]))
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `omega-investment-records-${new Date().toISOString().slice(0, 10)}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

function exportAdminReferrals(records: AdminReferralRow[]) {
  const csv = adminReferralsToCsv(records)
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `omega-referral-records-${new Date().toISOString().slice(0, 10)}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

function InvestmentsSection() {
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState('')
  const load = useCallback(
    () => listAdminInvestments({ status, search: submittedSearch }),
    [status, submittedSearch],
  )
  const investments = useAdminResource(`investments:${status}:${submittedSearch}`, load)

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmittedSearch(search.trim())
  }

  return (
    <section className="admin-panel">
      <div className="admin-section-heading">
        <div><h2>Investment records</h2><p>Search by user or investment ID and filter by recorded lifecycle status.</p></div>
        <button className="admin-button admin-button-outline" type="button" disabled={!investments.data?.length}
          onClick={() => investments.data && exportAdminInvestments(investments.data)}>
          <Download size={15} /> Export CSV
        </button>
      </div>
      <form className="admin-search-form" onSubmit={submitSearch}>
        <label><Search size={16} /><input aria-label="Search investments" value={search}
          onChange={(event) => setSearch(event.target.value)} placeholder="Search user, email, or investment ID" /></label>
        <button className="admin-button admin-button-gold" type="submit">Search</button>
      </form>
      <label className="admin-filter">Filter by investment status
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option><option value="active">Active</option>
          <option value="matured">Matured</option><option value="closed">Closed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </label>
      <LoadingOrError loading={investments.loading} error={investments.error} />
      {investments.data && (investments.data.length === 0 ? <p className="admin-empty">No investment records match these filters.</p> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>User</th><th>Plan</th><th>Principal</th><th>Status</th><th>Term</th><th>Activated</th><th>Maturity</th></tr></thead>
            <tbody>{investments.data.map((investment) => (
              <tr key={investment.investment_id}>
                <td><strong>{investment.user_name || investment.user_email || investment.user_id}</strong><small>{investment.user_email || investment.user_id}</small></td>
                <td><strong>{investment.plan_name}</strong><small>{investment.investment_id}</small></td>
                <td>{investment.principal} {investment.currency}</td>
                <td><span className={`admin-status admin-status-${investment.status}`}>{investment.status}</span></td>
                <td>{investment.lock_days} days</td>
                <td>{investment.activated_at ? new Date(investment.activated_at).toLocaleString() : '—'}</td>
                <td>{investment.maturity_at ? new Date(investment.maturity_at).toLocaleString() : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      <p className="admin-readonly-note">Returns are disabled because approved terms and a verified return-funding source are not configured. CSV exports only the currently loaded result set (maximum 500 records).</p>
    </section>
  )
}

function PaymentsSection({ role }: { role: AdminRole }) {
  const [status, setStatus] = useState('')
  const canReview = ['super_admin', 'admin', 'finance_admin'].includes(role)
  const load = useCallback(() => listAdminPayments(status), [status])
  const records = useAdminResource(`payments:${status}`, load)

  return (
    <section className="admin-panel">
      <div className="admin-section-heading">
        <div><h2>Transaction monitoring</h2><p>Recorded deposit and withdrawal history. Payment review and processing remain disabled until approved providers and backend verification are configured.</p></div>
        <button className="admin-button admin-button-outline" type="button" disabled={!records.data?.length} onClick={() => records.data && exportAdminPayments(records.data)}><Download size={15} /> Export CSV</button>
      </div>
      <label className="admin-filter">Filter by recorded status
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All statuses</option>
          {['pending', 'processing', 'locked', 'available', 'pending_review', 'completed', 'failed', 'reversed', 'cancelled'].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <LoadingOrError loading={records.loading} error={records.error} />
      {records.data && (records.data.length === 0 ? <p className="admin-empty">No payment records found.</p> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Type</th><th>User</th><th>Amount</th><th>Status</th><th>Provider / reference</th><th>Provider transaction</th><th>Crypto hash</th><th>Reason</th>{canReview && <th>Required review</th>}<th>Date</th></tr></thead>
            <tbody>{records.data.map((record) => (
              <tr key={`${record.record_type}-${record.record_id}`}>
                <td><span className="admin-status">{record.record_type}</span></td>
                <td>{record.user_name || record.user_email || record.user_id}<small>{record.user_email}</small></td>
                <td>{record.amount} {record.currency}</td>
                <td><span className={`admin-status admin-status-${record.status}`}>{record.status}</span></td>
                <td>{record.payment_provider || '—'}<small>{record.provider_reference || 'No reference'}</small></td>
                <td>{record.provider_transaction_id || '—'}{record.crypto_network && <small>{record.crypto_network} · {record.crypto_asset_code}</small>}</td>
                <td>{record.crypto_transaction_hash || '—'}</td>
                <td>{record.failure_reason || record.review_reason || '—'}</td>
                {canReview && <td>
                  {record.record_type === 'withdrawal' && record.status === 'pending_review' && record.review_status === 'pending'
                    ? <span>Review disabled until payments are configured.</span>
                    : record.review_status !== 'not_required' ? `${record.review_status}${record.review_due_at ? ` · deadline ${new Date(record.review_due_at).toLocaleString()}` : ''}` : '—'}
                </td>}
                <td>{new Date(record.created_at).toLocaleString()}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      <p className="admin-readonly-note">CSV contains only the currently loaded result set (maximum 200 records). Bank details are masked; full account numbers are never exported. No status can be changed or payout initiated from this dashboard.</p>
    </section>
  )
}

function PlansSection({ role }: { role: AdminRole }) {
  const canManage = role === 'super_admin' || role === 'admin'
  const [version, setVersion] = useState(0)
  const [planId, setPlanId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [maturityDays, setMaturityDays] = useState(14)
  const [currency, setCurrency] = useState('')
  const [status, setStatus] = useState<InvestmentPlanRow['status']>('draft')
  const [packageKey, setPackageKey] = useState<InvestmentPlanRow['package_key']>(null)
  const [requiredAmount, setRequiredAmount] = useState<number | null>(null)
  const [approvedBenefits, setApprovedBenefits] = useState('')
  const [fees, setFees] = useState('')
  const [terms, setTerms] = useState('')
  const [benefitStatus, setBenefitStatus] = useState<InvestmentPlanRow['benefit_status']>('owner_review')
  const [packagePublished, setPackagePublished] = useState(false)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => listInvestmentPlans(), [])
  const plans = useAdminResource(`plans:${version}`, load)

  function beginEdit(plan: InvestmentPlanRow) {
    setPlanId(plan.id)
    setName(plan.name)
    setDescription(plan.description)
    setMaturityDays(plan.maturity_days)
    setCurrency(plan.currency ?? '')
    setStatus(plan.status)
    setPackageKey(plan.package_key)
    setRequiredAmount(plan.required_amount)
    setApprovedBenefits(plan.approved_benefits)
    setFees(plan.fees)
    setTerms(plan.terms)
    setBenefitStatus(plan.benefit_status)
    setPackagePublished(plan.package_published)
    setMessage('')
  }

  function resetForm() {
    setPlanId(null)
    setName('')
    setDescription('')
    setMaturityDays(14)
    setCurrency('')
    setStatus('draft')
    setPackageKey(null)
    setRequiredAmount(null)
    setApprovedBenefits('')
    setFees('')
    setTerms('')
    setBenefitStatus('owner_review')
    setPackagePublished(false)
    setMessage('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canManage) return
    if (name.trim().length < 2 || name.trim().length > 100 || description.length > 1000
      || !Number.isInteger(maturityDays) || maturityDays < 1 || maturityDays > 3650
      || (currency.trim() && !/^[A-Za-z]{3}$/.test(currency.trim()))
      || (status === 'active' && !currency.trim())) {
      setMessage('Enter a valid plan name, a 1–3,650 day term, a three-letter currency, and a currency for active plans.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      await saveInvestmentPlan({
        id: planId,
        name: name.trim(),
        description: description.trim(),
        status,
        maturityDays,
        currency: currency.trim().toUpperCase() || null,
        packageKey,
        requiredAmount,
        approvedBenefits,
        fees,
        terms,
        benefitStatus,
        packagePublished,
      })
      setVersion((current) => current + 1)
      resetForm()
      setMessage('Plan saved and administrative action logged. Returns remain disabled.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The plan could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-plans-layout">
      <div className="admin-panel">
        <div className="admin-section-heading"><div><h2>Investment plans</h2><p>Active plans can accept verified available ledger funds. Return terms remain disabled until approved terms and return funding are configured.</p></div></div>
        <LoadingOrError loading={plans.loading} error={plans.error} />
        {plans.data && (plans.data.length === 0 ? <p className="admin-empty">No plan records are available.</p> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Plan</th><th>Term</th><th>Currency</th><th>Returns</th><th>Status</th>{canManage && <th></th>}</tr></thead>
              <tbody>{plans.data.map((plan) => (
                <tr key={plan.id}>
                  <td><strong>{plan.name}</strong><small>{plan.description || 'No description'}</small></td>
                  <td>{plan.maturity_days} days</td>
                  <td>{plan.currency ?? 'Not configured'}</td>
                  <td>Disabled</td>
                  <td><span className={`admin-status admin-status-${plan.status}`}>{plan.status}</span></td>
                  {canManage && <td><button className="admin-text-button" type="button" onClick={() => beginEdit(plan)}>Edit</button></td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ))}
      </div>
      {canManage && (
        <form className="admin-panel admin-plan-form" onSubmit={submit}>
          <h2>{planId ? 'Edit investment plan' : 'Add investment plan'}</h2>
          <p>Changing a plan affects new investments only. Existing activation and maturity timestamps are immutable. Returns remain disabled.</p>
          <label><span>Plan name</span><input required minLength={2} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label><span>Description</span><textarea rows={4} maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
          <label><span>Maturity term (days)</span><input type="number" min={1} max={3650} step={1} required value={maturityDays} onChange={(event) => setMaturityDays(Number(event.target.value))} /></label>
          <label><span>Currency</span><input aria-label="Plan currency" maxLength={3} minLength={3} value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} placeholder="e.g. NGN" /></label>
          <label><span>Package key</span><select value={packageKey ?? ''} onChange={(event) => {
            const next = event.target.value as '' | 'starter' | 'premium' | 'elite'
            setPackageKey(next || null)
            setRequiredAmount(next === 'starter' ? 20 : next === 'premium' ? 100 : next === 'elite' ? 500 : null)
          }}>
            <option value="">Custom plan (no fixed package)</option>
            <option value="starter">Starter — $20</option>
            <option value="premium">Premium — $100</option>
            <option value="elite">Elite — $500</option>
          </select></label>
          {packageKey && <label><span>Fixed participation amount</span><input type="number" min="0.000000000000000001" step="0.000000000000000001" required value={requiredAmount ?? ''}
            onChange={(event) => setRequiredAmount(event.target.value ? Number(event.target.value) : null)} /></label>}
          <label><span>Approved benefits</span><textarea rows={3} maxLength={2000} value={approvedBenefits}
            onChange={(event) => setApprovedBenefits(event.target.value)} placeholder="Leave blank until owner-approved benefits are documented." /></label>
          <label><span>Applicable fees</span><textarea rows={2} maxLength={1000} value={fees}
            onChange={(event) => setFees(event.target.value)} placeholder="Owner approval required." /></label>
          <label><span>Investment terms</span><textarea rows={4} maxLength={3000} value={terms}
            onChange={(event) => setTerms(event.target.value)} placeholder="Publish no unapproved return or guarantee." /></label>
          <label><span>Benefit review status</span><select value={benefitStatus} onChange={(event) => setBenefitStatus(event.target.value as InvestmentPlanRow['benefit_status'])}>
            <option value="owner_review">Owner review required</option>
            <option value="approved">Approved</option>
          </select></label>
          <label><span>Package publication</span><select value={packagePublished ? 'published' : 'not_published'} onChange={(event) => setPackagePublished(event.target.value === 'published')}>
            <option value="not_published">Not published</option>
            <option value="published" disabled={benefitStatus !== 'approved'}>Published after approval</option>
          </select></label>
          <label><span>Administrative status</span><select value={status} onChange={(event) => setStatus(event.target.value as InvestmentPlanRow['status'])}>
            <option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option>
          </select></label>
          {message && <AdminNotice error={message !== 'Plan saved and administrative action logged.'}>{message}</AdminNotice>}
          <div className="admin-form-actions"><button className="admin-button admin-button-gold" disabled={saving} type="submit">{saving ? 'Saving…' : planId ? 'Save plan' : 'Create plan'}</button>{planId && <button className="admin-button admin-button-outline" type="button" onClick={resetForm}>Cancel</button>}</div>
        </form>
      )}
      {!canManage && <div className="admin-panel"><AdminNotice>Plan changes require an admin or super-admin role.</AdminNotice></div>}
    </section>
  )
}

function ReferralsSection() {
  const { role, readOnly } = useAdminRoute()
  const load = useCallback(() => listAdminReferrals(), [])
  const [refreshVersion, setRefreshVersion] = useState(0)
  const referrals = useAdminResource(`admin-referrals:${refreshVersion}`, load)
  const [message, setMessage] = useState('')
  const canReview = !readOnly
    && (role === 'super_admin' || role === 'admin' || role === 'compliance_officer')

  async function review(id: string, status: 'qualified' | 'rejected') {
    const reason = window.prompt(`Enter a specific reason to mark this referral ${status}:`)?.trim() ?? ''
    if (reason.length < 5) return
    try {
      await reviewAdminReferral(id, status, reason)
      setMessage(`Referral marked ${status}.`)
      setRefreshVersion((version) => version + 1)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Referral could not be updated.')
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-section-heading"><div><h2>Referral management</h2><p>Referral qualification requires published campaign terms, a verified account, and an authorized human review.</p></div></div>
      {message && <AdminNotice>{message}</AdminNotice>}
      <LoadingOrError loading={referrals.loading} error={referrals.error} />
      <div className="admin-form-actions">
        <button className="admin-button admin-button-outline" type="button" disabled={!referrals.data?.length} onClick={() => referrals.data && exportAdminReferrals(referrals.data)}><Download size={15} /> Export CSV</button>
      </div>
      <p className="admin-readonly-note">Exports contain customer names and email addresses and include up to the 500 most recent referral records.</p>
      {referrals.data && (referrals.data.length === 0
        ? <p className="admin-empty">No referral relationships are recorded.</p>
        : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Referrer</th><th>Referred user</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>
          {referrals.data.map((item) => <tr key={String(item.id)}>
            <td><strong>{String(item.referrer_name ?? item.referrer_email ?? item.referrer_user_id)}</strong><small>{String(item.referrer_email ?? item.referrer_user_id)}</small></td>
            <td><strong>{String(item.referred_name ?? item.referred_email ?? item.referred_user_id)}</strong><small>{String(item.referred_email ?? item.referred_user_id)}</small></td>
            <td><span className={`admin-status admin-status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span></td>
            <td>{new Date(String(item.created_at)).toLocaleString()}</td>
            <td>{canReview && item.status === 'pending' && <div className="admin-form-actions"><button className="admin-text-button" type="button" onClick={() => void review(item.id, 'qualified')}>Qualify</button><button className="admin-text-button" type="button" onClick={() => void review(item.id, 'rejected')}>Reject</button></div>}</td>
          </tr>)}
        </tbody></table></div>)}
    </section>
  )
}

function RewardsSection() {
  const { role, readOnly } = useAdminRoute()
  const load = useCallback(() => listAdminRewards(), [])
  const rewards = useAdminResource('admin-rewards', load)
  const [message, setMessage] = useState('')
  const [savingKey, setSavingKey] = useState('')
  const canManage = !readOnly && (role === 'super_admin' || role === 'compliance_officer')

  async function saveReward(reward: Parameters<typeof saveAdminReward>[1] & { reward_key: 'rolex' | 'car' | 'dubai_trip' }) {
    setSavingKey(reward.reward_key)
    setMessage('')
    try {
      await saveAdminReward(reward.reward_key, reward)
      setMessage(`${reward.name} reward settings saved. Publication requires owner and legal approval.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Reward settings could not be saved.')
    } finally {
      setSavingKey('')
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-section-heading"><div><h2>Rewards management</h2><p>Rolex, car, and Dubai rewards remain unpublished until owner and legal approval are recorded.</p></div></div>
      {message && <AdminNotice>{message}</AdminNotice>}
      <LoadingOrError loading={rewards.loading} error={rewards.error} />
      {!canManage && <AdminNotice>Reward changes and claim decisions require a writable super-admin or compliance-officer role.</AdminNotice>}
      {rewards.data?.map((reward) => (
        <RewardEditor key={reward.reward_key} reward={reward} busy={savingKey === reward.reward_key} canManage={canManage} onSave={saveReward} />
      ))}
      <RewardClaimsSection canManage={canManage} />
    </section>
  )
}

function RewardClaimsSection({ canManage }: { canManage: boolean }) {
  const [refreshVersion, setRefreshVersion] = useState(0)
  const load = useCallback(() => listAdminRewardClaims(), [])
  const claims = useAdminResource(`admin-reward-claims:${refreshVersion}`, load)
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)

  async function reviewClaim(claim: AdminRewardClaimRow, action: 'approve' | 'reject' | 'fulfill') {
    const reasonInput = window.prompt(`Enter a specific reason to ${action} this ${claim.reward_name} claim:`)
    if (reasonInput === null) return
    const reason = reasonInput.trim()
    if (reason.length < 5 || reason.length > 1000) {
      setMessage('Enter a reason between 5 and 1000 characters.')
      setMessageIsError(true)
      return
    }
    const fulfilmentReferenceInput = action === 'fulfill'
      ? window.prompt('Enter the private fulfilment or tracking reference:')
      : ''
    if (fulfilmentReferenceInput === null) return
    const fulfilmentReference = fulfilmentReferenceInput?.trim() ?? ''
    if (action === 'fulfill' && (fulfilmentReference.length < 1 || fulfilmentReference.length > 300)) {
      setMessage('Enter a fulfilment reference between 1 and 300 characters.')
      setMessageIsError(true)
      return
    }
    setMessage('')
    setMessageIsError(false)
    try {
      await reviewAdminRewardClaim(claim.id, { action, reason, ...(action === 'fulfill' ? { fulfilmentReference } : {}) })
      setMessage(`Claim ${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'marked fulfilled'}.`)
      setMessageIsError(false)
      setRefreshVersion((version) => version + 1)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The reward claim could not be updated.')
      setMessageIsError(true)
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-section-heading"><div><h3>Reward claims</h3><p>Every decision and fulfilment action is transactionally recorded in the append-only audit log.</p></div></div>
      {message && <AdminNotice error={messageIsError}>{message}</AdminNotice>}
      <LoadingOrError loading={claims.loading} error={claims.error} />
      {claims.data && (claims.data.length === 0
        ? <p className="admin-empty">No reward claims have been submitted.</p>
        : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Customer</th><th>Reward</th><th>Status</th><th>Eligibility snapshot</th><th>Requested</th><th></th></tr></thead><tbody>
          {claims.data.map((claim) => {
            const qualifiedCount = claim.qualification_snapshot.qualifiedReferralCount
            const target = claim.qualification_snapshot.qualificationTarget
            return <tr key={claim.id}>
              <td><strong>{claim.user_name ?? claim.user_email}</strong><small>{claim.user_email}</small></td>
              <td>{claim.reward_name}</td>
              <td><span className={`admin-status admin-status-${claim.status}`}>{claim.status.replaceAll('_', ' ')}</span></td>
              <td>{typeof qualifiedCount === 'number' && typeof target === 'number' ? `${qualifiedCount} / ${target} qualified` : 'Unavailable'}</td>
              <td>{new Date(claim.requested_at).toLocaleString()}</td>
              <td>{canManage && <div className="admin-form-actions">
                {claim.status === 'pending' && <>
                  <button className="admin-text-button" type="button" onClick={() => void reviewClaim(claim, 'approve')}>Approve</button>
                  <button className="admin-text-button" type="button" onClick={() => void reviewClaim(claim, 'reject')}>Reject</button>
                </>}
                {claim.status === 'approved' && <button className="admin-text-button" type="button" onClick={() => void reviewClaim(claim, 'fulfill')}>Mark fulfilled</button>}
              </div>}</td>
            </tr>
          })}
        </tbody></table></div>)}
    </section>
  )
}

function RewardEditor({ reward, busy, canManage, onSave }: {
  reward: import('../lib/adminApi').ReferralRewardRow
  busy: boolean
  canManage: boolean
  onSave: (reward: import('../lib/adminApi').ReferralRewardRow) => void
}) {
  const [draft, setDraft] = useState(reward)
  return (
    <form className="admin-panel admin-plan-form" onSubmit={(event) => { event.preventDefault(); onSave(draft) }}>
      <h3>{draft.name}</h3>
      <label><span>Reward name</span><input required maxLength={150} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
      <label><span>Description</span><textarea rows={3} maxLength={2000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
      <label><span>Qualification target</span><input type="number" min={1} value={draft.qualification_target ?? ''} onChange={(event) => setDraft({ ...draft, qualification_target: event.target.value ? Number(event.target.value) : null })} /></label>
      <label><span>Qualification terms</span><textarea rows={4} maxLength={3000} value={draft.qualification_terms} onChange={(event) => setDraft({ ...draft, qualification_terms: event.target.value })} /></label>
      <label><span>Campaign status</span><select value={draft.campaign_status} onChange={(event) => setDraft({ ...draft, campaign_status: event.target.value as typeof draft.campaign_status })}>
        <option value="draft">Draft</option><option value="pending_approval">Pending approval</option><option value="published">Published</option><option value="suspended">Suspended</option>
      </select></label>
      <label><span>Availability</span><input maxLength={300} value={draft.availability} onChange={(event) => setDraft({ ...draft, availability: event.target.value })} /></label>
      <label><span>Claim instructions</span><textarea rows={3} maxLength={3000} value={draft.claim_instructions} onChange={(event) => setDraft({ ...draft, claim_instructions: event.target.value })} /></label>
      <label><span>Terms and covered expenses</span><textarea rows={5} maxLength={5000} value={draft.terms} onChange={(event) => setDraft({ ...draft, terms: event.target.value })} /></label>
      <label><span>Owner approved</span><select value={draft.owner_approved ? 'yes' : 'no'} onChange={(event) => setDraft({ ...draft, owner_approved: event.target.value === 'yes' })}><option value="no">No</option><option value="yes">Yes</option></select></label>
      <label><span>Legal reviewed</span><select value={draft.legal_reviewed ? 'yes' : 'no'} onChange={(event) => setDraft({ ...draft, legal_reviewed: event.target.value === 'yes' })}><option value="no">No</option><option value="yes">Yes</option></select></label>
      <button className="admin-button admin-button-gold" type="submit" disabled={busy || !canManage}>{busy ? 'Saving…' : 'Save reward configuration'}</button>
    </form>
  )
}

function ActivitySection() {
  const load = useCallback(() => listAdminActivity(), [])
  const activity = useAdminResource('admin-activity', load)

  return (
    <section className="admin-panel">
      <div className="admin-section-heading"><div><h2>Administrative activity</h2><p>Recent role changes, sensitive profile access, and plan management actions.</p></div></div>
      <LoadingOrError loading={activity.loading} error={activity.error} />
      {activity.data && (activity.data.length === 0 ? <p className="admin-empty">No administrative activity has been recorded.</p> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Action</th><th>Administrator</th><th>Target user</th><th>Details</th><th>Date</th></tr></thead>
            <tbody>{activity.data.map((item) => (
              <tr key={item.id}>
                <td><span className="admin-status">{item.action_type.replaceAll('_', ' ')}</span></td>
                <td>{item.actor_email || item.actor_user_id || 'System provisioning'}</td>
                <td>{item.target_user_id || '—'}</td>
                <td><code>{JSON.stringify(item.details)}</code></td>
                <td>{new Date(item.created_at).toLocaleString()}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
    </section>
  )
}

function SectionContent({ section, role }: { section: AdminSection; role: AdminRole }) {
  if (section === 'overview') return <OverviewSection />
  if (section === 'users') return <UsersSection />
  if (section === 'investments') return <InvestmentsSection />
  if (section === 'payments') return <PaymentsSection role={role} />
  if (section === 'plans') return <PlansSection role={role} />
  if (section === 'referrals') return <ReferralsSection />
  if (section === 'rewards') return <RewardsSection />
  if (section === 'security') return <AdminSecuritySection />
  if (section === 'compliance') return <AdminComplianceSection />
  return <ActivitySection />
}

export function AdminDashboardPage() {
  const { role, readOnly } = useAdminRoute()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [logoutError, setLogoutError] = useState('')
  const requestedSection = searchParams.get('section') as AdminSection | null
  const section: AdminSection = requestedSection && Object.hasOwn(accessBySection, requestedSection)
    ? requestedSection
    : 'overview'
  function hasSectionAccess(key: AdminSection) {
    return accessBySection[key].includes(role) || (readOnly && role === 'support_admin')
  }
  const visibleSections = Object.keys(sectionInfo)
    .filter((key): key is AdminSection => hasSectionAccess(key as AdminSection))

  async function logout() {
    setLogoutError('')
    const result = await signOut()
    if (result.ok) navigate('/admin/login', { replace: true })
    else setLogoutError(result.message)
  }

  function chooseSection(next: AdminSection) {
    setSearchParams(next === 'overview' ? {} : { section: next })
  }

  const currentSection = sectionInfo[visibleSections.includes(section) ? section : 'overview']

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Brand />
        <div className="admin-sidebar-caption">ADMIN CONSOLE</div>
        <div className="admin-user-summary"><span><ShieldCheck size={17} /></span><div><strong>{role.replace('_', ' ')}</strong><small>{user?.email}</small></div></div>
        <nav className="admin-nav" aria-label="Administrator navigation">
          {visibleSections.map((key) => {
            const id = key as AdminSection
            const Icon = sectionInfo[id].icon
            return <button key={id} type="button" onClick={() => chooseSection(id)} className={section === id ? 'admin-nav-item active' : 'admin-nav-item'} aria-current={section === id ? 'page' : undefined}><Icon size={16} /><span>{sectionInfo[id].label}</span></button>
          })}
        </nav>
        <Link className="admin-back-link" to="/">Return to public website</Link>
      </aside>
      <main className="admin-main">
        <header className="admin-header">
          <div><p className="admin-eyebrow">OMEGA EMPIRE · RESTRICTED</p><h1>{currentSection.label}</h1></div>
          <button className="admin-button admin-button-outline admin-logout" type="button" onClick={logout}><LogOut size={15} /> Sign out</button>
        </header>
        {logoutError && <AdminNotice error>{logoutError}</AdminNotice>}
        <div key={visibleSections.includes(section) ? section : 'overview'} className="admin-section-transition">
          <SectionContent section={visibleSections.includes(section) ? section : 'overview'} role={role} />
        </div>
        <footer className="admin-footer">Every admin operation is server-authorized and requires a current two-factor session. Compliance signals are for human review; balance editing and payment processing remain disabled.</footer>
      </main>
    </div>
  )
}
