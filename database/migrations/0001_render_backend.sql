CREATE TABLE IF NOT EXISTS "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false,
  image text,
  phone text,
  "referralCode" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_email_lower_idx ON "user"(lower(email));

CREATE TABLE IF NOT EXISTS session (
  id text PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS session_user_id_idx ON session("userId");

CREATE TABLE IF NOT EXISTS account (
  id text PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("providerId", "accountId")
);
CREATE INDEX IF NOT EXISTS account_user_id_idx ON account("userId");

CREATE TABLE IF NOT EXISTS verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz DEFAULT now(),
  "updatedAt" timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verification_identifier_idx ON verification(identifier);

CREATE TABLE IF NOT EXISTS "rateLimit" (
  key text PRIMARY KEY,
  count integer NOT NULL,
  "lastRequest" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id text PRIMARY KEY REFERENCES "user"(id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 100),
  phone text CHECK (phone IS NULL OR char_length(phone) BETWEEN 7 AND 32),
  referral_code text NOT NULL UNIQUE DEFAULT ('OE' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  account_status text NOT NULL DEFAULT 'pending_email'
    CHECK (account_status IN ('pending_email', 'active', 'suspended', 'closed')),
  email_verified boolean NOT NULL DEFAULT false,
  identity_verification_status text NOT NULL DEFAULT 'not_started'
    CHECK (identity_verification_status IN ('not_started', 'pending', 'verified', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS referral_relationships (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  referrer_user_id text NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  referred_user_id text NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (referrer_user_id <> referred_user_id)
);

CREATE OR REPLACE FUNCTION create_omega_profile()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE referrer_id text;
BEGIN
  IF NEW."referralCode" IS NOT NULL AND btrim(NEW."referralCode") <> '' THEN
    SELECT id INTO referrer_id
      FROM profiles
      WHERE upper(referral_code) = upper(btrim(NEW."referralCode"))
      FOR SHARE;
    IF referrer_id IS NULL THEN
      RAISE EXCEPTION 'The referral code is not valid.' USING ERRCODE = '23514';
    END IF;
    IF referrer_id = NEW.id THEN
      RAISE EXCEPTION 'An account cannot refer itself.' USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO profiles (id, full_name, phone, email_verified, account_status)
  VALUES (
    NEW.id,
    btrim(NEW.name),
    NULLIF(btrim(NEW.phone), ''),
    NEW."emailVerified",
    CASE WHEN NEW."emailVerified" THEN 'active' ELSE 'pending_email' END
  );

  IF referrer_id IS NOT NULL THEN
    INSERT INTO referral_relationships (referrer_user_id, referred_user_id)
    VALUES (referrer_id, NEW.id);
  END IF;
  INSERT INTO security_events (user_id, event_type, details)
  VALUES (NEW.id, 'account_created', 'Customer account created.');
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS investment_plans (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  maturity_days smallint NOT NULL DEFAULT 14 CHECK (maturity_days BETWEEN 1 AND 3650),
  currency text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS investment_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  plan_id text REFERENCES investment_plans(id) ON DELETE SET NULL,
  idempotency_key text UNIQUE,
  opportunity_name text NOT NULL,
  principal numeric(38, 18) NOT NULL CHECK (principal > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL CHECK (status IN ('pending', 'active', 'matured', 'closed', 'cancelled')),
  lock_days smallint NOT NULL DEFAULT 14 CHECK (lock_days BETWEEN 1 AND 3650),
  activated_at timestamptz,
  maturity_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (maturity_at IS NULL OR activated_at IS NULL OR maturity_at > activated_at),
  CHECK (status NOT IN ('active', 'matured', 'closed') OR (activated_at IS NOT NULL AND maturity_at IS NOT NULL)),
  CHECK (activated_at IS NULL OR maturity_at IS NULL OR maturity_at = activated_at + lock_days * interval '1 day')
);
CREATE INDEX IF NOT EXISTS investment_records_user_created_idx ON investment_records(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS investment_records_status_maturity_idx ON investment_records(status, maturity_at);

CREATE OR REPLACE FUNCTION protect_investment_timestamps()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('active', 'matured', 'closed')
    AND (NEW.activated_at IS NULL OR NEW.maturity_at IS NULL
      OR NEW.maturity_at <> NEW.activated_at + NEW.lock_days * interval '1 day') THEN
    RAISE EXCEPTION 'Active investments require server-set activation and maturity timestamps.';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.activated_at IS NOT NULL
    AND (NEW.activated_at IS DISTINCT FROM OLD.activated_at
      OR NEW.maturity_at IS DISTINCT FROM OLD.maturity_at
      OR NEW.lock_days IS DISTINCT FROM OLD.lock_days) THEN
    RAISE EXCEPTION 'Recorded investment terms cannot be changed after activation.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER investment_timestamps_protected
BEFORE INSERT OR UPDATE ON investment_records
FOR EACH ROW EXECUTE FUNCTION protect_investment_timestamps();

CREATE TABLE IF NOT EXISTS investment_notification_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  investment_id text NOT NULL REFERENCES investment_records(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('activation', 'maturity_7_day', 'maturity_1_day', 'matured')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (investment_id, event_type)
);

CREATE TABLE IF NOT EXISTS deposit_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  amount numeric(38, 18) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'cancelled')),
  provider_reference text UNIQUE,
  payment_provider text,
  payment_asset_id text,
  idempotency_key text NOT NULL UNIQUE,
  provider_transaction_id text,
  crypto_network text,
  crypto_asset_code text,
  crypto_transaction_hash text,
  checkout_url text,
  failure_reason text,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deposit_records_user_created_idx ON deposit_records(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS withdrawal_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  amount numeric(38, 18) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL CHECK (status IN ('locked', 'available', 'processing', 'pending_review', 'completed', 'failed', 'cancelled')),
  idempotency_key text NOT NULL UNIQUE,
  provider_reference text UNIQUE,
  failure_reason text,
  payment_provider text,
  payment_asset_id text,
  payout_destination_id text,
  provider_transaction_id text,
  crypto_network text,
  crypto_asset_code text,
  crypto_transaction_hash text,
  verified_at timestamptz,
  requires_review boolean NOT NULL DEFAULT false,
  review_status text NOT NULL DEFAULT 'not_required' CHECK (review_status IN ('not_required', 'pending', 'approved', 'rejected', 'expired')),
  review_reason text,
  review_due_at timestamptz,
  reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'failed' OR NULLIF(btrim(failure_reason), '') IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS withdrawal_records_user_created_idx ON withdrawal_records(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_asset_configs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  provider text NOT NULL,
  flow text NOT NULL CHECK (flow IN ('deposit', 'withdrawal')),
  method_type text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  asset_code text NOT NULL,
  network text,
  decimals smallint NOT NULL CHECK (decimals BETWEEN 0 AND 18),
  minimum_amount numeric(38, 18) NOT NULL CHECK (minimum_amount > 0),
  maximum_amount numeric(38, 18) NOT NULL CHECK (maximum_amount >= minimum_amount),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payout_destinations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  payment_asset_id text NOT NULL REFERENCES payment_asset_configs(id) ON DELETE RESTRICT,
  provider text NOT NULL,
  method_type text NOT NULL,
  display_name text NOT NULL,
  masked_details text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  network text,
  asset_code text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'disabled', 'failed')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payout_destinations_user_idx ON payout_destinations(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_provider_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processing', 'processed', 'failed')),
  failure_reason text,
  UNIQUE (provider, provider_event_id)
);

CREATE TABLE IF NOT EXISTS transaction_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  reference text NOT NULL UNIQUE,
  transaction_type text NOT NULL,
  amount numeric(38, 18) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transaction_records_user_created_idx ON transaction_records(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_notifications (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  notification_type text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CHECK (read_at IS NULL OR is_read)
);
CREATE INDEX IF NOT EXISTS user_notifications_user_created_idx ON user_notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS security_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  details text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_events_user_created_idx ON security_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ledger_accounts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  owner_user_id text REFERENCES "user"(id) ON DELETE RESTRICT,
  account_type text NOT NULL CHECK (account_type IN ('available', 'invested', 'pending_withdrawal', 'earnings', 'system')),
  normal_side text NOT NULL CHECK (normal_side IN ('debit', 'credit')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, account_type, currency)
);

CREATE TABLE IF NOT EXISTS ledger_transactions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference text NOT NULL UNIQUE,
  idempotency_key text NOT NULL UNIQUE,
  description text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'posted', 'reversed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  ledger_transaction_id text NOT NULL REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
  ledger_account_id text NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount numeric(38, 18) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_entries_account_idx ON ledger_entries(ledger_account_id, created_at);
CREATE INDEX IF NOT EXISTS ledger_entries_transaction_idx ON ledger_entries(ledger_transaction_id);

CREATE OR REPLACE FUNCTION validate_ledger_entry_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE transaction_status text;
account_currency text;
BEGIN
  SELECT t.status, a.currency INTO transaction_status, account_currency
    FROM ledger_transactions t
    JOIN ledger_accounts a ON a.id = NEW.ledger_account_id
    WHERE t.id = NEW.ledger_transaction_id;
  IF transaction_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Ledger entries can only be added to a pending transaction.';
  END IF;
  IF NEW.currency <> account_currency THEN
    RAISE EXCEPTION 'Ledger entry currency must match its account currency.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ledger_entries_validate_insert
BEFORE INSERT ON ledger_entries
FOR EACH ROW EXECUTE FUNCTION validate_ledger_entry_insert();

CREATE OR REPLACE FUNCTION prevent_financial_record_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Financial ledger and security audit records are append-only.';
END;
$$;
CREATE TRIGGER ledger_accounts_append_only BEFORE UPDATE OR DELETE ON ledger_accounts
FOR EACH ROW EXECUTE FUNCTION prevent_financial_record_mutation();
CREATE TRIGGER ledger_entries_append_only BEFORE UPDATE OR DELETE ON ledger_entries
FOR EACH ROW EXECUTE FUNCTION prevent_financial_record_mutation();
CREATE TRIGGER security_events_append_only BEFORE UPDATE OR DELETE ON security_events
FOR EACH ROW EXECUTE FUNCTION prevent_financial_record_mutation();

CREATE OR REPLACE FUNCTION protect_ledger_transaction()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.posted_at IS NOT NULL THEN
      RAISE EXCEPTION 'New ledger transactions must begin pending.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR OLD.status IN ('posted', 'reversed') THEN
    RAISE EXCEPTION 'Posted ledger transactions are immutable; use a reversing transaction.';
  END IF;
  IF NEW.id <> OLD.id OR NEW.reference <> OLD.reference
    OR NEW.idempotency_key <> OLD.idempotency_key
    OR NEW.description <> OLD.description OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Ledger transaction identity is immutable.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ledger_transactions_append_only BEFORE INSERT OR UPDATE OR DELETE ON ledger_transactions
FOR EACH ROW EXECUTE FUNCTION protect_ledger_transaction();

CREATE OR REPLACE FUNCTION assert_balanced_ledger_transaction()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE transaction_id text;
is_balanced boolean;
BEGIN
  IF NEW.status = 'posted' AND OLD.status IS DISTINCT FROM 'posted' THEN
    transaction_id := NEW.id;
    SELECT count(*) >= 2
      AND NOT EXISTS (
        SELECT e.currency
        FROM ledger_entries e
        WHERE e.ledger_transaction_id = transaction_id
        GROUP BY e.currency
        HAVING count(*) < 2
          OR sum(CASE WHEN e.direction = 'debit' THEN e.amount ELSE -e.amount END) <> 0
      )
      INTO is_balanced
      FROM ledger_entries e
      WHERE e.ledger_transaction_id = transaction_id;
    IF NOT COALESCE(is_balanced, false) THEN
      RAISE EXCEPTION 'A ledger transaction must balance before posting.';
    END IF;
    NEW.posted_at := COALESCE(NEW.posted_at, now());
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ledger_transaction_balance_check BEFORE UPDATE OF status ON ledger_transactions
FOR EACH ROW EXECUTE FUNCTION assert_balanced_ledger_transaction();

CREATE OR REPLACE VIEW customer_account_balances AS
SELECT
  a.owner_user_id AS user_id,
  a.currency,
  sum(CASE WHEN a.account_type = 'available' THEN
    CASE WHEN e.direction = a.normal_side THEN e.amount ELSE -e.amount END ELSE 0 END) AS available_balance,
  sum(CASE WHEN a.account_type = 'invested' THEN
    CASE WHEN e.direction = a.normal_side THEN e.amount ELSE -e.amount END ELSE 0 END) AS invested_balance,
  sum(CASE WHEN a.account_type = 'pending_withdrawal' THEN
    CASE WHEN e.direction = a.normal_side THEN e.amount ELSE -e.amount END ELSE 0 END) AS pending_withdrawal_balance,
  sum(CASE WHEN a.account_type = 'available' OR a.account_type = 'invested' OR a.account_type = 'pending_withdrawal' THEN
    CASE WHEN e.direction = a.normal_side THEN e.amount ELSE -e.amount END ELSE 0 END) AS total_balance,
  sum(CASE WHEN a.account_type = 'earnings' THEN
    CASE WHEN e.direction = a.normal_side THEN e.amount ELSE -e.amount END ELSE 0 END) AS total_earnings
FROM ledger_accounts a
JOIN ledger_entries e ON e.ledger_account_id = a.id
JOIN ledger_transactions t ON t.id = e.ledger_transaction_id AND t.status = 'posted'
WHERE a.owner_user_id IS NOT NULL
GROUP BY a.owner_user_id, a.currency;

CREATE TABLE IF NOT EXISTS admin_memberships (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('super_admin', 'admin', 'support_admin', 'finance_admin')),
  is_active boolean NOT NULL DEFAULT true,
  read_only boolean NOT NULL DEFAULT false,
  granted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK ((is_active AND revoked_at IS NULL) OR (NOT is_active AND revoked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS admin_memberships_active_role_idx ON admin_memberships(role) WHERE is_active;

CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  actor_user_id text REFERENCES "user"(id) ON DELETE RESTRICT,
  action_type text NOT NULL,
  target_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_activity_logs_created_idx ON admin_activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_activity_logs_target_idx ON admin_activity_logs(target_user_id, created_at DESC);
CREATE TRIGGER admin_activity_logs_append_only BEFORE UPDATE OR DELETE ON admin_activity_logs
FOR EACH ROW EXECUTE FUNCTION prevent_financial_record_mutation();

CREATE OR REPLACE FUNCTION audit_admin_membership_change()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_user_id text;
target_role text;
role_active boolean;
action_name text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_user_id := NEW.user_id;
    target_role := NEW.role;
    role_active := NEW.is_active;
    action_name := 'admin_role_granted';
  ELSIF TG_OP = 'DELETE' THEN
    target_user_id := OLD.user_id;
    target_role := OLD.role;
    role_active := false;
    action_name := 'admin_role_removed';
  ELSE
    target_user_id := NEW.user_id;
    target_role := NEW.role;
    role_active := NEW.is_active;
    action_name := CASE WHEN OLD.is_active AND NOT NEW.is_active
      THEN 'admin_role_revoked' ELSE 'admin_role_changed' END;
  END IF;
  INSERT INTO admin_activity_logs (actor_user_id, action_type, target_user_id, details)
  VALUES (
    CASE WHEN TG_OP = 'INSERT' THEN NEW.granted_by ELSE NULL END,
    action_name,
    target_user_id,
    jsonb_build_object('role', target_role, 'active', role_active)
  );
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER admin_membership_audit AFTER INSERT OR UPDATE OR DELETE ON admin_memberships
FOR EACH ROW EXECUTE FUNCTION audit_admin_membership_change();

CREATE TABLE IF NOT EXISTS financial_job_runs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  job_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('started', 'completed', 'failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  result jsonb,
  failure_reason text
);

CREATE OR REPLACE FUNCTION sync_profile_email_verification()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."emailVerified" IS DISTINCT FROM OLD."emailVerified" THEN
    UPDATE profiles
      SET email_verified = NEW."emailVerified",
          account_status = CASE
            WHEN NEW."emailVerified" AND account_status = 'pending_email' THEN 'active'
            WHEN NOT NEW."emailVerified" AND account_status = 'active' THEN 'pending_email'
            ELSE account_status
          END,
          updated_at = now()
      WHERE id = NEW.id;
    IF NEW."emailVerified" THEN
      INSERT INTO security_events (user_id, event_type, details)
      VALUES (NEW.id, 'email_verified', 'Email address verified.');
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_profile_created ON "user";
CREATE TRIGGER user_profile_created AFTER INSERT ON "user"
FOR EACH ROW EXECUTE FUNCTION create_omega_profile();
DROP TRIGGER IF EXISTS user_email_verification_synced ON "user";
CREATE TRIGGER user_email_verification_synced AFTER UPDATE OF "emailVerified" ON "user"
FOR EACH ROW EXECUTE FUNCTION sync_profile_email_verification();

CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
