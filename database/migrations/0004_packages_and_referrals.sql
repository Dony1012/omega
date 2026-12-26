ALTER TABLE investment_plans
  ADD COLUMN IF NOT EXISTS package_key text,
  ADD COLUMN IF NOT EXISTS required_amount numeric(38, 18),
  ADD COLUMN IF NOT EXISTS approved_benefits text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fees text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS terms text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS benefit_status text NOT NULL DEFAULT 'owner_review'
    CHECK (benefit_status IN ('owner_review', 'approved')),
  ADD COLUMN IF NOT EXISTS package_published boolean NOT NULL DEFAULT false;

ALTER TABLE investment_plans DROP CONSTRAINT IF EXISTS investment_plans_package_key_check;
ALTER TABLE investment_plans
  ADD CONSTRAINT investment_plans_package_key_check
  CHECK (package_key IS NULL OR package_key IN ('starter', 'premium', 'elite'));

CREATE UNIQUE INDEX IF NOT EXISTS investment_plans_package_key_uidx
  ON investment_plans(package_key) WHERE package_key IS NOT NULL;

ALTER TABLE referral_relationships
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'qualified', 'rejected')),
  ADD COLUMN IF NOT EXISTS qualified_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_reason text;

INSERT INTO investment_plans(
  name, description, maturity_days, currency, status, package_key, required_amount,
  approved_benefits, fees, terms, benefit_status, package_published
)
VALUES
  ('Starter', 'A fixed $20 participation package. Package benefits and fees require owner approval.', 14, 'USD', 'draft',
   'starter', 20, 'Owner approval required. No return or insurance benefit is currently published.',
   'Owner approval required.', 'The 14-day maturity period is an existing platform lock setting, not a promised return. Payment services remain disabled.',
   'owner_review', false),
  ('Premium', 'A fixed $100 participation package. Package benefits and fees require owner approval.', 14, 'USD', 'draft',
   'premium', 100, 'Owner approval required. No return or insurance benefit is currently published.',
   'Owner approval required.', 'The 14-day maturity period is an existing platform lock setting, not a promised return. Payment services remain disabled.',
   'owner_review', false),
  ('Elite', 'A fixed $500 participation package. Package benefits and fees require owner approval.', 14, 'USD', 'draft',
   'elite', 500, 'Owner approval required. No return or insurance benefit is currently published.',
   'Owner approval required.', 'The 14-day maturity period is an existing platform lock setting, not a promised return. Payment services remain disabled.',
   'owner_review', false)
WHERE NOT EXISTS (SELECT 1 FROM investment_plans p WHERE p.package_key = 'starter')
  AND NOT EXISTS (SELECT 1 FROM investment_plans p WHERE p.package_key = 'premium')
  AND NOT EXISTS (SELECT 1 FROM investment_plans p WHERE p.package_key = 'elite');

CREATE TABLE IF NOT EXISTS referral_rewards (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reward_key text NOT NULL UNIQUE CHECK (reward_key IN ('rolex', 'car', 'dubai_trip')),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  qualification_target integer,
  qualification_terms text NOT NULL DEFAULT '',
  campaign_status text NOT NULL DEFAULT 'draft'
    CHECK (campaign_status IN ('draft', 'pending_approval', 'published', 'suspended')),
  availability text NOT NULL DEFAULT 'Not available',
  claim_instructions text NOT NULL DEFAULT '',
  terms text NOT NULL DEFAULT '',
  image_url text,
  owner_approved boolean NOT NULL DEFAULT false,
  legal_reviewed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (qualification_target IS NULL OR qualification_target > 0),
  CHECK (campaign_status <> 'published' OR (owner_approved AND legal_reviewed))
);

INSERT INTO referral_rewards(reward_key, name, description, qualification_target, qualification_terms, campaign_status, availability, claim_instructions, terms)
VALUES
  ('rolex', 'Rolex reward', 'A Rolex wristwatch reward is proposed for this campaign.', 20,
   '20 eligible and verified referrals. No recruiting-based investment compensation is active.', 'draft',
   'Not available pending owner and legal approval',
   'No claim process is active until the campaign is published.',
   'Campaign terms, eligibility, tax treatment, fulfilment details, and any substitution policy require approval.'),
  ('car', 'Car reward', 'A configurable car reward category.', NULL,
   'Qualification threshold is not established.', 'draft',
   'Not available',
   'No claim process is active until the threshold and category are approved.',
   'Approved vehicle category, value, taxes, insurance, transfer, and eligibility terms must be documented before publication.'),
  ('dubai_trip', 'Dubai all-expenses-paid trip', 'A company-sponsored Dubai trip is proposed as a campaign reward.', NULL,
   'Qualification threshold is not established.', 'draft',
   'Not available',
   'No claim process is active until eligibility and travel terms are approved.',
   'List every covered expense, exclusions, travel dates, travel companion policy, visa responsibility, insurance, and cancellation terms before publication.')
ON CONFLICT (reward_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS referral_reward_claims (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  reward_key text NOT NULL REFERENCES referral_rewards(reward_key) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'fulfilled', 'acknowledged')),
  qualification_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_reason text,
  fulfilled_at timestamptz,
  fulfilment_reference text,
  acknowledgement text,
  UNIQUE(user_id, reward_key)
);

CREATE TABLE IF NOT EXISTS referral_reward_audit (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  claim_id text REFERENCES referral_reward_claims(id) ON DELETE RESTRICT,
  actor_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  target_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  action text NOT NULL,
  reason text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION prevent_stage4_referral_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Referral reward audit records are append-only.';
END;
$$;
CREATE TRIGGER referral_reward_audit_append_only BEFORE UPDATE OR DELETE ON referral_reward_audit
FOR EACH ROW EXECUTE FUNCTION prevent_stage4_referral_audit_mutation();

