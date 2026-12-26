# Omega Empire

Responsive React + TypeScript website with a Render-compatible Node.js backend. Existing public pages and the emerald-and-gold design are preserved. Private customer and administrator data is now accessed through same-origin server APIs; there is no Supabase runtime dependency.

## Local development

Requirements: Node.js 20.19+ and npm.

```sh
npm ci
Copy-Item .env.example .env
npm run dev
```

Set the local variables in `.env` before using authentication. `npm run dev` starts the Express server with Vite middleware on `http://localhost:5173`. Without a configured PostgreSQL database, Better Auth secret, application URLs, SMTP sender, and applied migration, auth and private APIs fail closed. Do not add secrets to `VITE_*` variables.

## Routes

- Public pages: `/`, `/about`, `/how-it-works`, `/investment-opportunities`, `/calculator`, `/referral-program`, `/faq`, `/contact`, `/terms`, `/privacy`, and `/risk-disclosure`.
- Account pages: `/login`, `/register`, `/forgot-password`, `/reset-password`, and `/verify-email`.
- `/dashboard` — Protected customer dashboard.
- `/admin/login` and `/admin` — Restricted admin console with server-side role checks.

## Render deployment

`render.yaml` defines the Node web service and a five-minute financial/compliance cron service. Review service plans and pricing before applying the Blueprint. It intentionally does not create a database automatically. Build installs include development tooling because the TypeScript server is launched with `tsx`.

1. Create a Render Managed PostgreSQL database. Set `DATABASE_URL` on both services to the database's **internal** connection string (not its external URL).
2. Set `BETTER_AUTH_URL` and `APP_URL` to the exact public HTTPS origin of the web service. Set the same origin in Better Auth's trusted origins; the application config does this from `APP_URL`.
3. Configure `BETTER_AUTH_SECRET` with at least 32 random characters. The Blueprint generates it for the web service and shares it with the cron service for keyed security fingerprints; keep it private and rotate it using a planned session invalidation.
4. Configure SMTP for verification and password-reset emails: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`. These remain server-only.
5. Generate a separate random 32-byte key encoded as 64 hex characters and configure `KYC_ENCRYPTION_KEY` on the web service. Keep a recoverable, access-controlled backup separate from the database backup: encrypted KYC records cannot be decrypted without this exact key.
6. Apply the PostgreSQL migrations from the Render Shell or a trusted machine with the Render internal URL:

   ```sh
   npm run db:migrate
   ```

7. Confirm `/api/health` reports `configured: true`, `databaseAvailable: true`, and `migrationsApplied: true`. Until then, authentication and private APIs return unavailable responses.
8. Verify registration, email verification, login/logout, password reset, customer access isolation, admin authorization, profile updates, KYC document access, and migration behavior against test accounts before launch.

### Provision the first administrator

Use a local or staging database until the owner explicitly approves production access. The provisioning script requires an existing active customer account whose email has been verified, and it can run only once:

1. Configure `.env` using `.env.example`; keep the file private (it is gitignored).
2. Apply migrations with `npm run db:migrate`, then register and verify the owner's account using the local app.
3. Confirm `DATABASE_URL` points to the intended database, then set the exact verified account email and provision it:

   ```powershell
   $env:SUPER_ADMIN_EMAIL = 'owner@example.com'
   npm run admin:provision
   Remove-Item Env:\SUPER_ADMIN_EMAIL
   ```

4. Sign in at `/admin/login` and complete the required administrator two-factor enrollment. The script records the role grant in the append-only administrator activity log; it does not bypass sign-in or database role checks.

Required Render environment variables:

- `DATABASE_URL`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL`
- `APP_URL`
- `NODE_ENV=production`
- `PORT` (Render supplies this; the server binds to `0.0.0.0`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`
- `KYC_ENCRYPTION_KEY` (64 hex characters / 32 bytes; required for encrypted KYC submissions)

Optional: `PG_POOL_MAX` (defaults to 10). The cron service supports `AML_FAILED_PAYMENT_THRESHOLD` (default 3 per rolling 24 hours), `AML_WITHDRAWAL_VELOCITY_THRESHOLD` (default 5 per rolling 24 hours), `SECURITY_LOGIN_FAILURE_THRESHOLD` (default 8 per 15 minutes), `SECURITY_PROFILE_CHANGE_THRESHOLD` (default 3 per rolling 24 hours), and `FRAUD_SHARED_NETWORK_ACCOUNT_THRESHOLD` (default 4 distinct accounts per network fingerprint in seven days). These are configurable operational review signals, not legally approved limits; have compliance professionals assess them before use.

## Stage 7 production launch controls

Run `npm run preflight` only after migrations and owner-controlled infrastructure variables are available. It checks database connectivity and migrations and reports every external launch gate. Exit code `2` means the technical launch gate remains blocked.

Stage 7 additionally creates:

- `launch_readiness_checks` for the owner-controlled production checklist.
- `release_records` for append-only deployment and rollback records.
- `qa_evidence` for append-only test evidence.
- Server-side structured HTTP request IDs and request summaries.

Required owner-controlled launch variables:

- `INDEPENDENT_PENTEST_COMPLETED=true`
- `PAYMENT_APPROVALS_CONFIRMED=true`
- `REGULATORY_AUTHORIZATION_CONFIRMED=true`
- `KYC_AML_OPERATIONAL=true`
- `LEGAL_DOCS_PUBLISHED=true`
- `MONITORING_CONFIGURED=true`
- `BACKUP_RESTORE_TESTED=true`
- `LAUNCH_APPROVAL_CONFIRMED=true`

These variables are launch evidence flags, not approval substitutes. Keep them false by default. Live payments remain forcibly disabled in code until provider integration and independent approval are complete. The application never derives live payment capability from a frontend request.

### Render deployment and rollback

Use separate staging and production Render services and PostgreSQL databases. The web service runs on `0.0.0.0:${PORT}` and exposes `/api/health`. Configure database migrations before traffic is promoted:

```sh
npm run db:migrate
npm run preflight
```

Create a verified database backup immediately before each migration. Confirm `/api/health` reports the expected migration count and launch gate status. Do not promote a release if migrations, health, authentication, or preflight checks fail.

Rollback is application-level first: redeploy the previously verified commit and verify `/api/health` plus critical routes. Database rollbacks are intentionally not automatic. New additive migrations are designed for forward compatibility; never run a destructive database rollback or migration without a restored backup copy and a verified recovery runbook.

### Backup and recovery requirement

Configure Render Managed PostgreSQL backups/PITR and staging restore access. Before production launch, restore a recent database snapshot into a separate database, apply or verify migrations, run `npm run preflight`, verify ledger totals and customer/admin access, and document the exact recovery time and result. Back up `KYC_ENCRYPTION_KEY` separately. An independent penetration test and professional legal/compliance review are mandatory but cannot be performed or certified from this local workspace.

## Administrator provisioning

There is no administrator registration endpoint and public registration cannot set roles. The application never grants admin access based on an email address or frontend claim. To provision the first owner:

1. Configure Render PostgreSQL, Better Auth, application URLs, and SMTP, then apply migrations with `npm run db:migrate`.
2. Visit `/register` on the deployed site, create an account using an owner-controlled email, and verify it through the email link. Choose a unique password; the provisioning command never creates or changes passwords.
3. In the Render Shell for the web service, run this once using the exact verified account email:

   ```sh
   SUPER_ADMIN_EMAIL=owner@example.com npm run admin:provision
   ```

   The command uses Render's `DATABASE_URL`, checks that the account and profile are active and email-verified, serializes attempts with a PostgreSQL advisory lock, inserts the `super_admin` role into `admin_memberships`, and records an audit event. It refuses to run while an active `super_admin` exists.
4. Visit `/admin/login` and sign in with the account's email and password. On first access, set up and verify an authenticator app, save the one-time backup codes securely, then sign in again using an authenticator or backup code. The owner `super_admin` can access every admin console section.

On Windows PowerShell, when running from a trusted machine with the Render database connection in the environment:

```powershell
$env:SUPER_ADMIN_EMAIL = 'owner@example.com'
npm run admin:provision
Remove-Item Env:SUPER_ADMIN_EMAIL
```

The initial provisioning command is one-time and refuses to create another active `super_admin`. Do not provision administrators by changing a frontend request or storing credentials in source code.

Supported roles are `super_admin`, `admin`, `support_admin`, `finance_admin`, and `compliance_officer`. PostgreSQL membership is checked on every admin API operation. The API independently enforces role permissions; frontend route guards are only a UX layer. `read_only` memberships cannot write. Admin APIs require an active session verified with 2FA and enforce an eight-hour maximum admin session age.

After an eligible customer has verified email and enrolled 2FA, only an active 2FA-enabled super-admin can manage non-super-admin roles. Use the Render Shell, provide a reason, and never place credentials in source code:

```sh
ADMIN_ROLE_ACTION=grant \
ADMIN_ACTOR_EMAIL=owner@example.com \
ADMIN_TARGET_EMAIL=staff@example.com \
ADMIN_TARGET_ROLE=compliance_officer \
ADMIN_ROLE_REASON="Assigned compliance case review duties" \
npm run admin:role
```

Set `ADMIN_ROLE_ACTION=revoke` to revoke the specified active role. Supported target roles are `admin`, `support_admin`, `finance_admin`, and `compliance_officer`. The tool logs changes transactionally and revokes the target's active sessions; it refuses self-edits, unverified/inactive accounts, and attempts to change a super-admin.

## PostgreSQL and existing data

`database/migrations/0001_render_backend.sql` creates the Better Auth tables and Omega domain schema. The migration includes:

- Customer profiles, account status, email verification, referrals, and security events.
- Investment plans and records, investment maturity/reminder events, and financial job logs.
- Deposit, withdrawal, payout-destination, payment-asset, provider-event, and transaction-history records.
- Ledger accounts, immutable entries/posted transactions, a double-entry balance view, and append-only security/admin logs.
- Administrator memberships and role audit events.

`0002_stage6_security_compliance.sql` adds Better Auth 2FA state, MFA-verified admin sessions, encrypted KYC submissions/documents and review history, authentication telemetry, risk alerts/cases and history, regulatory-report records, retention-policy records, API rate-limit records, and financial audit snapshots. The migration runner tracks versions, takes a PostgreSQL advisory lock, and applies each migration transactionally. It does not drop existing tables. The migrations have **not** been applied to a Render database because no Render project or `DATABASE_URL` was provided.

`0003_stage7_launch_controls.sql` adds append-only production readiness, release, and QA evidence records.
`0004_packages_and_referrals.sql` adds fixed Starter/Premium/Elite package metadata, configurable benefits, fees and terms, referral qualification statuses, and Rolex/car/Dubai reward configuration and claim audit tables. No referral reward campaign is published until the database status, owner approval and legal review are complete.

The old `supabase/migrations/` files are retained only as historical schema references for a future owner-managed data export/import; they are not loaded by the production build or backend. The old Supabase Edge Functions and frontend client were removed. No Supabase credentials, project, or live data were available, so no existing records have been imported. Before production cutover, export and reconcile the existing profiles, roles, investments, ledger, deposits, withdrawals, transactions, and notifications into the Render schema. Preserve user IDs where possible. Supabase password hashes and sessions are not assumed compatible with Better Auth; plan a verified password-reset flow rather than copying unusable hashes. Map legacy roles deliberately (`support` to `support_admin`, `finance` to `finance_admin`, and `auditor` to `support_admin` with `read_only=true`) and verify access before cutover.

## Authentication and authorization

- Better Auth stores passwords using its authentication-provider hashing; no plaintext password is stored by this application.
- Sessions use HTTP-only, secure production cookies, a seven-day expiry, email verification, and database-backed rate limits. Better Auth validates trusted origins; mutating application APIs also require a same-origin `Origin`.
- Profile, dashboard, investment, and admin SQL uses parameterized queries. Customer queries take the user ID only from the verified server session, never from a browser-supplied ID.
- Admin roles are read from PostgreSQL on the server for each admin operation. No client-supplied role is trusted.
- TOTP and backup-code 2FA are available to customers and mandatory for admin API access. Admins cannot disable 2FA while their admin role is active. Store recovery codes securely; do not send them to support.
- Admin role grants require a separately provisioned active super-admin using the audited server-side role utility. There is no administrator registration endpoint.
- Auth event telemetry stores keyed IP/user-agent fingerprints rather than raw IP addresses. Session, login-history, KYC, and compliance endpoints are authenticated and role-scoped.
- Registration, login, reset, logout, and email verification are implemented, but they are not live until Render PostgreSQL, migrations, SMTP, URLs, and secrets are configured and tested.

## Stage 6 security and compliance controls

- KYC legal fields and JPEG, PNG, or PDF documents (5 MB each, up to 10 per application) are encrypted with AES-256-GCM before being stored in PostgreSQL. Documents are available only through authenticated, permission-checked, audited download routes; public object URLs are not used. Configure `KYC_ENCRYPTION_KEY` before accepting submissions. The application validates file signatures but does not provide antivirus/malware scanning; add an approved scanning service before accepting production documents.
- Compliance officers and super-admins can review KYC applications, request more information, approve, or reject with a reason. These are recorded review decisions, not automated identity verification.
- Scheduled rules create idempotent AML/fraud/security alerts and cases for repeated payment failures, high withdrawal request frequency, login failures, repeated profile changes, multiple accounts sharing a network fingerprint, new login networks, and duplicate provider references. These heuristic flags require human review; they do not automatically suspend accounts, determine criminality, or submit regulatory reports. Shared networks can be legitimate. Payment processing is disabled, so payment-related rules cannot be validated against live provider events.
- Compliance endpoints support account suspension/reactivation, case history, regulatory-report record keeping, and retention-policy records. These do not file reports or automatically purge data. Determine legal bases, reporting obligations, retention periods, and review thresholds with qualified counsel/compliance professionals.
- Append-only security, administrator, and financial audit events preserve event context without storing uploaded plaintext documents. API rate limiting and security headers are enforced by the server.
- Application authorization uses authenticated server-side ownership and role checks with parameterized SQL; there is no browser-to-database access. The current schema does not enable PostgreSQL row-level security. Configure a least-privilege Render database role and review all grants for the actual deployment before production.

### Backup, recovery, and key handling

Render Managed PostgreSQL backup availability and retention depend on the selected database plan and owner configuration; the application does not create independent backups. Configure an appropriate Render backup/PITR plan, then periodically restore a backup to a separate non-production database and verify migrations, ledger reconciliation, and account access. Keep `KYC_ENCRYPTION_KEY` backed up separately with restricted access: a database restore without its matching key makes historical KYC data unreadable. Plan key rotation with re-encryption of existing KYC rows; replacing the key alone will make stored KYC documents inaccessible. Do not claim disaster-recovery readiness until a controlled restore exercise succeeds.

## Financial functionality and limitations

- Financial figures shown in dashboards come from PostgreSQL records and the posted double-entry ledger. No frontend balance writes are allowed.
- Investment activation requires an active plan and sufficient ledger-available funds. Activation/maturity timestamps and the recorded term are set server-side and are immutable after activation.
- The Render cron service runs every five minutes. It deduplicates maturity reminders and releases matured principal through a balanced, idempotent ledger transaction. Investment returns remain disabled because no approved terms or verified funding source are configured.
- **Deposits and withdrawals are disabled.** Payment options return no enabled methods, and all payment, payout, recipient, and withdrawal-review actions fail closed. No payment confirmation is fabricated, and admins cannot change payment status or initiate a payout.
- Cryptocurrency processing, Paystack credentials/approval, provider verification/webhooks, liquidity controls, and live payout reconciliation are not configured.

## Verification commands

```sh
npm run build
npm run lint
npm test
```

These local checks do not prove a live Render database, email provider, migration, 2FA enrollment, KYC access restrictions, admin authorization deployment, database permissions, backups, or recovery. Payment webhook tests are inapplicable because payment processing remains disabled. Those checks require owner-controlled Render/SMTP configuration and must be performed before marking Stage 6 live or production-ready.

## Historical Supabase migration files

The SQL files under `supabase/migrations/` are not production migrations for Render and must not be applied to the Render database. They are retained for mapping legacy records during the separately controlled data migration.
