ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS "twoFactorEnabled" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "twoFactor" (
  id text PRIMARY KEY,
  secret text NOT NULL,
  "backupCodes" text NOT NULL,
  "userId" text NOT NULL UNIQUE REFERENCES "user"(id) ON DELETE CASCADE,
  verified boolean NOT NULL DEFAULT false,
  "failedVerificationCount" integer NOT NULL DEFAULT 0,
  "lockedUntil" timestamptz
);
CREATE INDEX IF NOT EXISTS two_factor_user_idx ON "twoFactor"("userId");

ALTER TABLE admin_memberships
  DROP CONSTRAINT IF EXISTS admin_memberships_role_check;
ALTER TABLE admin_memberships
  ADD CONSTRAINT admin_memberships_role_check
  CHECK (role IN ('super_admin', 'admin', 'support_admin', 'finance_admin', 'compliance_officer'));

CREATE TABLE IF NOT EXISTS kyc_applications (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL UNIQUE REFERENCES "user"(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'in_review', 'additional_info_required', 'verified', 'rejected')),
  legal_data_ciphertext bytea NOT NULL,
  submitted_at timestamptz,
  reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kyc_applications_status_idx ON kyc_applications(status, submitted_at);

CREATE TABLE IF NOT EXISTS kyc_documents (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  application_id text NOT NULL REFERENCES kyc_applications(id) ON DELETE RESTRICT,
  document_type text NOT NULL CHECK (document_type IN ('identity_front', 'identity_back', 'proof_of_address', 'additional')),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'application/pdf')),
  byte_length integer NOT NULL CHECK (byte_length BETWEEN 1 AND 5242880),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  encrypted_content bytea NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kyc_documents_application_idx ON kyc_documents(application_id);
REVOKE ALL ON kyc_applications, kyc_documents FROM PUBLIC;

CREATE TABLE IF NOT EXISTS kyc_review_history (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  application_id text NOT NULL REFERENCES kyc_applications(id) ON DELETE RESTRICT,
  actor_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  previous_status text,
  next_status text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_security_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  account_fingerprint text,
  ip_fingerprint text,
  user_agent_fingerprint text,
  event_type text NOT NULL CHECK (event_type IN (
    'login_attempt', 'login_success', 'login_failure', 'new_login_network', 'password_changed',
    'two_factor_enabled', 'two_factor_disabled', 'sessions_revoked'
  )),
  successful boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_security_events_user_created_idx ON auth_security_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS auth_security_events_ip_created_idx ON auth_security_events(ip_fingerprint, created_at DESC);

CREATE TABLE IF NOT EXISTS risk_alerts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  fingerprint text NOT NULL UNIQUE,
  subject_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  alert_type text NOT NULL CHECK (alert_type IN (
    'new_login_network', 'repeated_login_failures', 'repeated_failed_payments', 'shared_network_accounts',
    'withdrawal_velocity', 'duplicate_transaction_reference', 'account_detail_change',
    'possible_account_takeover', 'kyc_review'
  )),
  severity text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'under_review', 'resolved', 'dismissed')),
  summary text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_by text REFERENCES "user"(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  resolution_reason text,
  CHECK ((status IN ('resolved', 'dismissed') AND resolved_at IS NOT NULL AND NULLIF(btrim(resolution_reason), '') IS NOT NULL)
    OR (status NOT IN ('resolved', 'dismissed') AND resolved_at IS NULL))
);
CREATE INDEX IF NOT EXISTS risk_alerts_status_created_idx ON risk_alerts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS risk_alerts_user_created_idx ON risk_alerts(subject_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS compliance_cases (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  case_reference text NOT NULL UNIQUE DEFAULT ('CMP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  case_type text NOT NULL CHECK (case_type IN ('kyc', 'aml', 'fraud', 'account_security')),
  subject_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  risk_alert_id text REFERENCES risk_alerts(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'under_review', 'awaiting_information', 'closed')),
  severity text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  summary text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  assigned_to text REFERENCES "user"(id) ON DELETE SET NULL,
  opened_by text REFERENCES "user"(id) ON DELETE SET NULL,
  closed_by text REFERENCES "user"(id) ON DELETE SET NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closure_reason text
);
CREATE INDEX IF NOT EXISTS compliance_cases_status_idx ON compliance_cases(status, severity, opened_at DESC);
CREATE INDEX IF NOT EXISTS compliance_cases_subject_idx ON compliance_cases(subject_user_id, opened_at DESC);

CREATE TABLE IF NOT EXISTS compliance_case_history (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  case_id text NOT NULL REFERENCES compliance_cases(id) ON DELETE RESTRICT,
  actor_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  action text NOT NULL,
  reason text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS regulatory_reports (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  case_id text REFERENCES compliance_cases(id) ON DELETE SET NULL,
  report_type text NOT NULL,
  jurisdiction text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft', 'approved', 'submitted', 'rejected')),
  external_reference text,
  approved_by text REFERENCES "user"(id) ON DELETE SET NULL,
  submitted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  notes text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS data_retention_policies (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  data_category text NOT NULL,
  jurisdiction text NOT NULL,
  retention_days integer CHECK (retention_days IS NULL OR retention_days BETWEEN 1 AND 36500),
  legal_basis text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'suspended')),
  approved_by text REFERENCES "user"(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
    OR (status <> 'approved' AND approved_at IS NULL))
);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  key_fingerprint text PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_two_factor_sessions (
  session_id text PRIMARY KEY REFERENCES session(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  verified_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS financial_audit_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  event_type text NOT NULL,
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS financial_audit_entity_idx ON financial_audit_events(entity_type, entity_id, created_at);

CREATE OR REPLACE FUNCTION prevent_stage6_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Security and compliance audit records are append-only.';
END;
$$;
CREATE TRIGGER kyc_review_history_append_only BEFORE UPDATE OR DELETE ON kyc_review_history
FOR EACH ROW EXECUTE FUNCTION prevent_stage6_audit_mutation();
CREATE TRIGGER kyc_documents_append_only BEFORE UPDATE OR DELETE ON kyc_documents
FOR EACH ROW EXECUTE FUNCTION prevent_stage6_audit_mutation();
CREATE TRIGGER compliance_case_history_append_only BEFORE UPDATE OR DELETE ON compliance_case_history
FOR EACH ROW EXECUTE FUNCTION prevent_stage6_audit_mutation();
CREATE TRIGGER financial_audit_events_append_only BEFORE UPDATE OR DELETE ON financial_audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_stage6_audit_mutation();
CREATE TRIGGER auth_security_events_append_only BEFORE UPDATE OR DELETE ON auth_security_events
FOR EACH ROW EXECUTE FUNCTION prevent_stage6_audit_mutation();

CREATE OR REPLACE FUNCTION record_financial_audit_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entity_data jsonb;
  entity_id_value text;
BEGIN
  entity_data := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  entity_id_value := entity_data ->> 'id';
  INSERT INTO financial_audit_events(entity_type, entity_id, event_type, details)
  VALUES (
    TG_TABLE_NAME,
    entity_id_value,
    lower(TG_OP),
    entity_data - ARRAY['checkout_url', 'encrypted_content', 'legal_data_ciphertext']
  );
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER investment_financial_audit AFTER INSERT OR UPDATE ON investment_records
FOR EACH ROW EXECUTE FUNCTION record_financial_audit_event();
CREATE TRIGGER deposit_financial_audit AFTER INSERT OR UPDATE ON deposit_records
FOR EACH ROW EXECUTE FUNCTION record_financial_audit_event();
CREATE TRIGGER withdrawal_financial_audit AFTER INSERT OR UPDATE ON withdrawal_records
FOR EACH ROW EXECUTE FUNCTION record_financial_audit_event();
CREATE TRIGGER transaction_record_financial_audit AFTER INSERT OR UPDATE ON transaction_records
FOR EACH ROW EXECUTE FUNCTION record_financial_audit_event();
CREATE TRIGGER ledger_transaction_financial_audit AFTER INSERT OR UPDATE ON ledger_transactions
FOR EACH ROW EXECUTE FUNCTION record_financial_audit_event();
CREATE TRIGGER ledger_entry_financial_audit AFTER INSERT ON ledger_entries
FOR EACH ROW EXECUTE FUNCTION record_financial_audit_event();

CREATE OR REPLACE FUNCTION audit_admin_membership_change()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_user_id text;
  target_role text;
  previous_role text;
  role_active boolean;
  action_name text;
  actor_id text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_user_id := NEW.user_id;
    target_role := NEW.role;
    role_active := NEW.is_active;
    actor_id := NEW.granted_by;
    action_name := 'admin_role_granted';
  ELSIF TG_OP = 'DELETE' THEN
    target_user_id := OLD.user_id;
    target_role := OLD.role;
    role_active := false;
    actor_id := OLD.granted_by;
    action_name := 'admin_role_removed';
  ELSE
    target_user_id := NEW.user_id;
    target_role := NEW.role;
    previous_role := OLD.role;
    role_active := NEW.is_active;
    actor_id := NEW.granted_by;
    action_name := CASE
      WHEN OLD.is_active AND NOT NEW.is_active THEN 'admin_role_revoked'
      WHEN OLD.role IS DISTINCT FROM NEW.role THEN 'admin_role_changed'
      ELSE 'admin_membership_updated'
    END;
  END IF;
  INSERT INTO admin_activity_logs (actor_user_id, action_type, target_user_id, details)
  VALUES (
    actor_id,
    action_name,
    target_user_id,
    jsonb_build_object('role', target_role, 'previous_role', previous_role, 'active', role_active)
  );
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
