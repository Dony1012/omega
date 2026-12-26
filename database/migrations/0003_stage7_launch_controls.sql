CREATE TABLE IF NOT EXISTS launch_readiness_checks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  check_key text NOT NULL UNIQUE CHECK (check_key IN (
    'infrastructure', 'database_migrations', 'authentication', 'authorization',
    'responsive_ui', 'payment_sandbox', 'investment_engine', 'ledger_reconciliation',
    'security_review', 'independent_pentest', 'kyc_aml_operations',
    'legal_documents', 'regulatory_authorization', 'payment_approvals',
    'monitoring', 'backup_restore', 'rollback_procedure'
  )),
  status text NOT NULL CHECK (status IN ('not_started', 'in_progress', 'passed', 'blocked', 'waived')),
  evidence text NOT NULL,
  reviewer text,
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'passed' AND NULLIF(btrim(evidence), '') IS NOT NULL
    AND NULLIF(btrim(reviewer), '') IS NOT NULL AND checked_at IS NOT NULL)
    OR status <> 'passed')
);

CREATE TABLE IF NOT EXISTS release_records (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  environment text NOT NULL CHECK (environment IN ('staging', 'production')),
  version text NOT NULL,
  git_commit text,
  migration_version text,
  status text NOT NULL CHECK (status IN ('preparing', 'deployed', 'verified', 'rolled_back', 'blocked')),
  notes text NOT NULL DEFAULT '',
  approved_by text,
  approved_at timestamptz,
  rollback_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS qa_evidence (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  category text NOT NULL,
  test_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('passed', 'failed', 'blocked', 'not_run')),
  evidence text NOT NULL DEFAULT '',
  environment text NOT NULL DEFAULT 'local',
  tester text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION prevent_stage7_qa_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Launch checks, release records, and QA evidence are append-only.';
END;
$$;

CREATE TRIGGER qa_evidence_append_only BEFORE UPDATE OR DELETE ON qa_evidence
FOR EACH ROW EXECUTE FUNCTION prevent_stage7_qa_mutation();
CREATE TRIGGER release_records_append_only BEFORE UPDATE OR DELETE ON release_records
FOR EACH ROW EXECUTE FUNCTION prevent_stage7_qa_mutation();

INSERT INTO launch_readiness_checks(check_key, status, evidence)
VALUES
  ('infrastructure', 'not_started', ''),
  ('database_migrations', 'not_started', ''),
  ('authentication', 'not_started', ''),
  ('authorization', 'not_started', ''),
  ('responsive_ui', 'not_started', ''),
  ('payment_sandbox', 'not_started', ''),
  ('investment_engine', 'not_started', ''),
  ('ledger_reconciliation', 'not_started', ''),
  ('security_review', 'not_started', ''),
  ('independent_pentest', 'not_started', ''),
  ('kyc_aml_operations', 'not_started', ''),
  ('legal_documents', 'not_started', ''),
  ('regulatory_authorization', 'not_started', ''),
  ('payment_approvals', 'not_started', ''),
  ('monitoring', 'not_started', ''),
  ('backup_restore', 'not_started', ''),
  ('rollback_procedure', 'not_started', '')
ON CONFLICT (check_key) DO NOTHING;
