alter table public.investment_records
  add column if not exists lock_days smallint;

update public.investment_records
set lock_days = case when activated_at is not null then 30 else 14 end
where lock_days is null;

alter table public.investment_records
  alter column lock_days set default 14,
  alter column lock_days set not null;

alter table public.investment_records
  drop constraint if exists investment_maturity_is_30_days;

alter table public.investment_records
  add constraint investment_maturity_matches_lock_days check (
    lock_days in (14, 30)
    and (activated_at is null or maturity_at is null
      or maturity_at = activated_at + make_interval(days => lock_days))
  );

alter table public.investment_plans
  alter column maturity_days set default 14,
  drop constraint if exists investment_plans_maturity_days_check;

alter table public.investment_plans
  add constraint investment_plans_maturity_days_check check (maturity_days in (14, 30));

create or replace function public.protect_investment_maturity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.lock_days not in (14, 30) then
    raise exception 'Investment lock period must be an approved 14- or 30-day term.';
  end if;
  if new.status in ('active', 'matured', 'closed')
    and (new.activated_at is null or new.maturity_at is null
      or new.maturity_at <> new.activated_at + make_interval(days => new.lock_days)) then
    raise exception 'Investment maturity must match its recorded lock period.';
  end if;
  if tg_op = 'UPDATE' and old.activated_at is not null
    and (new.activated_at is distinct from old.activated_at
      or new.maturity_at is distinct from old.maturity_at
      or new.lock_days is distinct from old.lock_days) then
    raise exception 'Investment activation, maturity, and lock period cannot change after activation.';
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' and new.status = 'matured'
    and now() < old.maturity_at then
    raise exception 'An investment cannot mature before its recorded maturity timestamp.';
  end if;
  return new;
end;
$$;

create table if not exists public.payment_asset_configs (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('paystack', 'crypto')),
  flow text not null check (flow in ('deposit', 'withdrawal')),
  method_type text not null check (method_type in ('paystack', 'bank', 'crypto')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  asset_code text not null check (asset_code ~ '^[A-Z0-9]{2,12}$'),
  network text,
  decimals smallint not null check (decimals between 0 and 18),
  minimum_amount numeric(38, 18) not null check (minimum_amount > 0),
  maximum_amount numeric(38, 18) not null check (maximum_amount >= minimum_amount),
  enabled boolean not null default false,
  requires_admin_review boolean not null default false,
  review_timeout_hours smallint not null default 24 check (review_timeout_hours between 1 and 72),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_asset_network_required check (
    (provider = 'crypto' and network is not null and char_length(network) between 2 and 64)
    or (provider = 'paystack' and network is null)
  )
);

create unique index if not exists payment_asset_configs_identity_idx
  on public.payment_asset_configs (
    provider, flow, method_type, currency, asset_code, coalesce(network, '')
  );
create index if not exists payment_asset_configs_enabled_idx
  on public.payment_asset_configs (provider, flow, enabled);

create table if not exists public.payout_destinations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  payment_asset_id uuid not null references public.payment_asset_configs (id) on delete restrict,
  provider text not null check (provider in ('paystack', 'crypto')),
  method_type text not null check (method_type in ('bank', 'crypto')),
  provider_method_reference text not null,
  display_name text not null,
  masked_details text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  network text,
  asset_code text not null check (asset_code ~ '^[A-Z0-9]{2,12}$'),
  status text not null default 'pending' check (status in ('pending', 'verified', 'disabled')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payout_destination_verification_consistent check (
    (status = 'verified' and verified_at is not null)
    or (status <> 'verified' and verified_at is null)
  ),
  constraint payout_destination_network_consistent check (
    (method_type = 'crypto' and network is not null)
    or (method_type = 'bank' and network is null)
  )
);

create unique index if not exists payout_destinations_provider_ref_idx
  on public.payout_destinations (provider, provider_method_reference);
create index if not exists payout_destinations_user_status_idx
  on public.payout_destinations (user_id, status, created_at desc);

alter table public.deposit_records
  add column if not exists payment_provider text,
  add column if not exists payment_asset_id uuid references public.payment_asset_configs (id),
  add column if not exists idempotency_key text,
  add column if not exists provider_transaction_id text,
  add column if not exists crypto_network text,
  add column if not exists crypto_asset_code text,
  add column if not exists crypto_transaction_hash text,
  add column if not exists checkout_url text,
  add column if not exists failure_reason text,
  add column if not exists verified_at timestamptz;

update public.deposit_records
set idempotency_key = gen_random_uuid()::text
where idempotency_key is null;

alter table public.deposit_records
  alter column idempotency_key set default gen_random_uuid()::text,
  alter column idempotency_key set not null;

create unique index if not exists deposit_records_idempotency_idx
  on public.deposit_records (idempotency_key);
create unique index if not exists deposit_records_provider_tx_idx
  on public.deposit_records (payment_provider, provider_transaction_id)
  where provider_transaction_id is not null;

alter table public.withdrawal_records
  add column if not exists payment_provider text,
  add column if not exists payment_asset_id uuid references public.payment_asset_configs (id),
  add column if not exists payout_destination_id uuid references public.payout_destinations (id),
  add column if not exists provider_transaction_id text,
  add column if not exists crypto_network text,
  add column if not exists crypto_asset_code text,
  add column if not exists crypto_transaction_hash text,
  add column if not exists verified_at timestamptz,
  add column if not exists requires_review boolean not null default false,
  add column if not exists review_status text not null default 'not_required',
  add column if not exists review_reason text,
  add column if not exists review_due_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users (id),
  add column if not exists reviewed_at timestamptz;

alter table public.withdrawal_records
  drop constraint if exists withdrawal_records_status_check;

alter table public.withdrawal_records
  add constraint withdrawal_records_status_check check (
    status in ('locked', 'available', 'pending_review', 'processing', 'completed', 'failed', 'reversed', 'cancelled')
  );

alter table public.withdrawal_records
  add constraint withdrawal_review_state_consistent check (
    (not requires_review and review_status = 'not_required')
    or (requires_review and review_status in ('pending', 'approved', 'rejected'))
  );

create unique index if not exists withdrawal_records_provider_tx_idx
  on public.withdrawal_records (payment_provider, provider_transaction_id)
  where provider_transaction_id is not null;
create index if not exists withdrawal_records_review_deadline_idx
  on public.withdrawal_records (review_due_at)
  where status = 'pending_review';

create table if not exists public.payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  provider_reference text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text,
  constraint payment_provider_event_unique unique (provider, provider_event_id)
);

create index if not exists payment_provider_events_reference_idx
  on public.payment_provider_events (provider, provider_reference, received_at desc);

create table if not exists public.payout_processing_claims (
  withdrawal_id uuid primary key references public.withdrawal_records (id) on delete restrict,
  claim_token uuid not null,
  claimed_at timestamptz not null default now(),
  last_reconciled_at timestamptz
);

alter table public.payment_asset_configs enable row level security;
alter table public.payout_destinations enable row level security;
alter table public.payment_provider_events enable row level security;
alter table public.payout_processing_claims enable row level security;

revoke all on public.payment_asset_configs, public.payment_provider_events, public.payout_processing_claims
  from public, anon, authenticated;
revoke all on public.payout_destinations from public, anon, authenticated;
grant select (id, user_id, payment_asset_id, provider, method_type, display_name, masked_details,
  currency, network, asset_code, status, verified_at, created_at, updated_at)
  on public.payout_destinations to authenticated;

create policy "payout_destinations_select_own" on public.payout_destinations
  for select to authenticated using (user_id = (select auth.uid()));

alter table public.ledger_accounts
  drop constraint if exists ledger_accounts_account_type_check;
alter table public.ledger_accounts
  add constraint ledger_accounts_account_type_check check (
    account_type in ('available', 'invested', 'pending_withdrawal', 'earnings', 'system', 'payout_reserved')
  );

create or replace function public.get_payment_options(p_flow text)
returns table (
  id uuid,
  provider text,
  flow text,
  method_type text,
  currency text,
  asset_code text,
  network text,
  decimals smallint,
  minimum_amount text,
  maximum_amount text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'Authentication is required.';
  end if;
  if p_flow is null or p_flow not in ('deposit', 'withdrawal') then
    raise exception using errcode = '22023', message = 'Unsupported payment flow.';
  end if;

  return query
  select c.id, c.provider, c.flow, c.method_type, c.currency, c.asset_code, c.network,
    c.decimals, c.minimum_amount::text, c.maximum_amount::text
  from public.payment_asset_configs as c
  where c.enabled
    and c.provider = 'paystack'
    and c.flow = p_flow
    and (p_flow <> 'withdrawal' or c.method_type = 'bank')
  order by c.currency, c.asset_code;
end;
$$;

create or replace function public.save_paystack_payout_destination(
  p_user_id uuid,
  p_asset_id uuid,
  p_provider_method_reference text,
  p_display_name text,
  p_masked_details text
)
returns setof public.payout_destinations
language plpgsql
security definer
set search_path = ''
as $$
declare
  asset public.payment_asset_configs%rowtype;
  existing public.payout_destinations%rowtype;
  created public.payout_destinations%rowtype;
begin
  select * into asset from public.payment_asset_configs
  where id = p_asset_id and enabled and provider = 'paystack'
    and flow = 'withdrawal' and method_type = 'bank'
  for share;
  if not found then
    raise exception using errcode = '55000', message = 'This payout method is not enabled.';
  end if;
  if p_user_id is null or p_provider_method_reference !~ '^RCP_[A-Za-z0-9_-]{4,80}$'
    or char_length(trim(coalesce(p_display_name, ''))) not between 2 and 100
    or char_length(trim(coalesce(p_masked_details, ''))) not between 4 and 80 then
    raise exception using errcode = '22023', message = 'The provider returned invalid payout destination details.';
  end if;

  select * into existing from public.payout_destinations
  where provider = 'paystack' and provider_method_reference = p_provider_method_reference
  for update;
  if found then
    if existing.user_id <> p_user_id or existing.payment_asset_id <> p_asset_id then
      raise exception using errcode = '23505', message = 'Provider recipient is already linked to another account.';
    end if;
    return next existing;
    return;
  end if;

  insert into public.payout_destinations (
    user_id, payment_asset_id, provider, method_type, provider_method_reference,
    display_name, masked_details, currency, asset_code, status, verified_at
  )
  values (
    p_user_id, asset.id, 'paystack', 'bank', p_provider_method_reference,
    trim(p_display_name), trim(p_masked_details), asset.currency, asset.asset_code, 'verified', now()
  )
  returning * into created;
  return next created;
end;
$$;

create or replace function public.get_or_create_ledger_account(
  p_user_id uuid,
  p_account_type text,
  p_normal_side text,
  p_currency text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid;
  existing_normal_side text;
  account_count integer;
  lock_key text;
begin
  lock_key := coalesce(p_user_id::text, 'system') || ':' || p_account_type || ':' || p_currency;
  perform pg_advisory_xact_lock(hashtextextended(lock_key, 0));

  select count(*) into account_count
  from public.ledger_accounts as a
  where a.owner_user_id is not distinct from p_user_id
    and a.account_type = p_account_type
    and a.currency = p_currency;
  if account_count > 1 then
    raise exception using errcode = '55000', message = 'Duplicate ledger account buckets require reconciliation before processing.';
  end if;

  select a.id, a.normal_side into account_id, existing_normal_side
  from public.ledger_accounts as a
  where a.owner_user_id is not distinct from p_user_id
    and a.account_type = p_account_type
    and a.currency = p_currency
  for update;
  if account_id is not null then
    if existing_normal_side <> p_normal_side then
      raise exception using errcode = '55000', message = 'Ledger account normal side does not match the requested account type.';
    end if;
    return account_id;
  end if;

  if p_user_id is null then
    insert into public.ledger_accounts (owner_user_id, account_type, normal_side, currency)
    values (null, p_account_type, p_normal_side, p_currency)
    returning id into account_id;
  else
    insert into public.ledger_accounts (owner_user_id, account_type, normal_side, currency)
    values (p_user_id, p_account_type, p_normal_side, p_currency)
    returning id into account_id;
  end if;
  return account_id;
end;
$$;

create or replace function public.post_ledger_pair(
  p_debit_account_id uuid,
  p_credit_account_id uuid,
  p_amount numeric,
  p_currency text,
  p_reference text,
  p_idempotency_key text,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  transaction_id uuid;
begin
  if p_amount is null or p_amount <= 0
    or p_debit_account_id is null or p_credit_account_id is null
    or p_debit_account_id = p_credit_account_id then
    raise exception using errcode = '22023', message = 'Invalid ledger transfer.';
  end if;
  if not exists (
    select 1 from public.ledger_accounts as a
    where a.id = p_debit_account_id and a.currency = p_currency
  ) or not exists (
    select 1 from public.ledger_accounts as a
    where a.id = p_credit_account_id and a.currency = p_currency
  ) then
    raise exception using errcode = '22023', message = 'Ledger account currency mismatch.';
  end if;

  insert into public.ledger_transactions (reference, idempotency_key, description, status)
  values (p_reference, p_idempotency_key, p_description, 'pending')
  returning id into transaction_id;

  insert into public.ledger_entries (ledger_transaction_id, ledger_account_id, direction, amount, currency)
  values
    (transaction_id, p_debit_account_id, 'debit', p_amount, p_currency),
    (transaction_id, p_credit_account_id, 'credit', p_amount, p_currency);

  update public.ledger_transactions
  set status = 'posted', posted_at = now()
  where id = transaction_id;

  return transaction_id;
end;
$$;

create or replace function public.create_deposit_intent(
  p_user_id uuid,
  p_asset_id uuid,
  p_amount numeric,
  p_idempotency_key text
)
returns setof public.deposit_records
language plpgsql
security definer
set search_path = ''
as $$
declare
  asset public.payment_asset_configs%rowtype;
  existing public.deposit_records%rowtype;
  created public.deposit_records%rowtype;
begin
  if p_user_id is null or p_amount is null or p_amount <= 0
    or p_idempotency_key is null or trim(p_idempotency_key) = ''
    or char_length(p_idempotency_key) > 100 then
    raise exception using errcode = '22023', message = 'Invalid deposit request.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('deposit:' || p_idempotency_key, 0));
  select * into asset from public.payment_asset_configs
  where id = p_asset_id and enabled and provider = 'paystack' and flow = 'deposit'
  for share;
  if not found then
    raise exception using errcode = '55000', message = 'This deposit method is not enabled.';
  end if;
  if p_amount < asset.minimum_amount or p_amount > asset.maximum_amount then
    raise exception using errcode = '22023', message = 'Deposit amount is outside the configured limits.';
  end if;

  select * into existing from public.deposit_records
  where idempotency_key = p_idempotency_key
  for update;
  if found then
    if existing.user_id <> p_user_id or existing.payment_asset_id <> p_asset_id
      or existing.amount <> p_amount then
      raise exception using errcode = '23505', message = 'Idempotency key was already used for a different request.';
    end if;
    return next existing;
    return;
  end if;

  insert into public.deposit_records (
    user_id, amount, currency, status, provider_reference, payment_provider,
    payment_asset_id, idempotency_key
  )
  values (
    p_user_id, p_amount, asset.currency, 'pending',
    'OEDEP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)),
    asset.provider, asset.id, p_idempotency_key
  )
  returning * into created;
  return next created;
end;
$$;

create or replace function public.save_deposit_checkout_url(p_deposit_id uuid, p_checkout_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_checkout_url is null or p_checkout_url !~ '^https://checkout\.paystack\.com/' then
    raise exception using errcode = '22023', message = 'Invalid payment checkout URL.';
  end if;
  update public.deposit_records
  set checkout_url = p_checkout_url, status = 'processing', updated_at = now()
  where id = p_deposit_id and payment_provider = 'paystack'
    and status in ('pending', 'processing');
  if not found then
    raise exception using errcode = 'P0002', message = 'Pending deposit not found.';
  end if;
end;
$$;

create or replace function public.settle_paystack_deposit(
  p_reference text,
  p_provider_transaction_id text,
  p_verified_amount numeric,
  p_verified_currency text,
  p_provider_status text,
  p_failure_reason text default null
)
returns table (deposit_id uuid, final_status text, already_processed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  deposit public.deposit_records%rowtype;
  available_account uuid;
  cash_account uuid;
  existing_transaction uuid;
begin
  select d.* into deposit
  from public.deposit_records as d
  where d.provider_reference = p_reference and d.payment_provider = 'paystack'
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Deposit reference not found.';
  end if;

  if deposit.status = 'completed' then
    if deposit.provider_transaction_id is distinct from p_provider_transaction_id then
      raise exception using errcode = '23505', message = 'Deposit was completed with a different provider transaction.';
    end if;
    return query select deposit.id, deposit.status, true;
    return;
  end if;
  if deposit.status in ('failed', 'cancelled') then
    return query select deposit.id, deposit.status, true;
    return;
  end if;
  if p_provider_status is null or p_provider_status not in ('success', 'failed', 'processing') then
    raise exception using errcode = '22023', message = 'Unsupported verified provider status.';
  end if;

  if p_provider_status = 'processing' then
    update public.deposit_records
    set status = 'processing',
        provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id),
        updated_at = now()
    where id = deposit.id;
    return query select deposit.id, 'processing'::text, false;
    return;
  end if;

  if p_provider_status = 'failed' then
    update public.deposit_records
    set status = 'failed',
        provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id),
        failure_reason = left(coalesce(nullif(trim(p_failure_reason), ''), 'Provider verification reported an unsuccessful payment.'), 500),
        updated_at = now()
    where id = deposit.id;
    insert into public.transaction_records (
      user_id, reference, transaction_type, amount, currency, status, description
    )
    values (deposit.user_id, deposit.provider_reference, 'deposit', deposit.amount, deposit.currency,
      'failed', 'Provider-verified deposit failure.')
    on conflict (reference) do update set status = 'failed';
    insert into public.user_notifications (user_id, title, message, notification_type)
    values (deposit.user_id, 'Deposit not completed', 'Your deposit could not be verified. No funds were credited.', 'deposit_failed');
    return query select deposit.id, 'failed'::text, false;
    return;
  end if;

  if p_provider_transaction_id is null
    or p_verified_amount is distinct from deposit.amount
    or upper(coalesce(p_verified_currency, '')) <> deposit.currency then
    raise exception using errcode = '22023', message = 'Verified Paystack amount, currency, or transaction reference did not match the deposit.';
  end if;

  available_account := public.get_or_create_ledger_account(deposit.user_id, 'available', 'credit', deposit.currency);
  cash_account := public.get_or_create_ledger_account(null, 'system', 'debit', deposit.currency);
  perform 1 from public.ledger_accounts as a
  where a.id in (available_account, cash_account)
  order by a.id
  for update;

  select t.id into existing_transaction
  from public.ledger_transactions as t
  where t.idempotency_key = 'deposit:' || deposit.id::text;
  if existing_transaction is null then
    perform public.post_ledger_pair(
      cash_account, available_account, deposit.amount, deposit.currency,
      'OE-LEDGER-DEP-' || deposit.id::text, 'deposit:' || deposit.id::text,
      'Verified Paystack deposit'
    );
  end if;

  update public.deposit_records
  set status = 'completed',
      provider_transaction_id = p_provider_transaction_id,
      verified_at = now(),
      failure_reason = null,
      updated_at = now()
  where id = deposit.id;
  insert into public.transaction_records (
    user_id, reference, transaction_type, amount, currency, status, description
  )
  values (deposit.user_id, deposit.provider_reference, 'deposit', deposit.amount, deposit.currency,
    'completed', 'Paystack payment independently verified by the server.')
  on conflict (reference) do update set status = 'completed';
  insert into public.user_notifications (user_id, title, message, notification_type)
  values (
    deposit.user_id,
    'Deposit confirmed',
    'Your verified deposit is available in your account balance.',
    'deposit_completed'
  );
  return query select deposit.id, 'completed'::text, false;
end;
$$;

create or replace function public.reserve_paystack_withdrawal(
  p_user_id uuid,
  p_asset_id uuid,
  p_destination_id uuid,
  p_amount numeric,
  p_idempotency_key text
)
returns table (
  withdrawal_id uuid,
  provider_reference text,
  withdrawal_status text,
  review_status text,
  newly_created boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  asset public.payment_asset_configs%rowtype;
  destination public.payout_destinations%rowtype;
  existing public.withdrawal_records%rowtype;
  available_account uuid;
  pending_account uuid;
  cash_account uuid;
  reserved_account uuid;
  available_balance numeric;
  cash_balance numeric;
  created public.withdrawal_records%rowtype;
begin
  if p_user_id is null or p_amount is null or p_amount <= 0
    or p_idempotency_key is null or trim(p_idempotency_key) = ''
    or char_length(p_idempotency_key) > 100 then
    raise exception using errcode = '22023', message = 'Invalid withdrawal request.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('withdrawal:' || p_idempotency_key, 0));

  select * into asset from public.payment_asset_configs
  where id = p_asset_id and enabled and provider = 'paystack' and flow = 'withdrawal' and method_type = 'bank'
  for share;
  if not found then
    raise exception using errcode = '55000', message = 'This withdrawal method is not enabled.';
  end if;
  if p_amount < asset.minimum_amount or p_amount > asset.maximum_amount then
    raise exception using errcode = '22023', message = 'Withdrawal amount is outside the configured limits.';
  end if;

  select * into destination from public.payout_destinations as d
  where d.id = p_destination_id and d.user_id = p_user_id
    and d.payment_asset_id = asset.id and d.provider = 'paystack'
    and d.method_type = 'bank' and d.status = 'verified'
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'A verified payout destination is required.';
  end if;

  select * into existing from public.withdrawal_records
  where idempotency_key = p_idempotency_key
  for update;
  if found then
    if existing.user_id <> p_user_id or existing.payment_asset_id <> p_asset_id
      or existing.payout_destination_id <> p_destination_id or existing.amount <> p_amount then
      raise exception using errcode = '23505', message = 'Idempotency key was already used for a different withdrawal.';
    end if;
    return query select existing.id, existing.provider_reference, existing.status, existing.review_status, false;
    return;
  end if;

  select a.id into available_account from public.ledger_accounts as a
  where a.owner_user_id = p_user_id and a.account_type = 'available' and a.currency = asset.currency
  for update;
  if available_account is null then
    raise exception using errcode = '22023', message = 'Insufficient available balance.';
  end if;

  pending_account := public.get_or_create_ledger_account(p_user_id, 'pending_withdrawal', 'credit', asset.currency);
  cash_account := public.get_or_create_ledger_account(null, 'system', 'debit', asset.currency);
  reserved_account := public.get_or_create_ledger_account(null, 'payout_reserved', 'debit', asset.currency);
  perform 1 from public.ledger_accounts as a
  where a.id in (available_account, pending_account, cash_account, reserved_account)
  order by a.id
  for update;

  select coalesce(sum(case
    when t.status = 'posted' and e.direction = a.normal_side then e.amount
    when t.status = 'posted' then -e.amount
    else 0
  end), 0) into available_balance
  from public.ledger_accounts as a
  left join public.ledger_entries as e on e.ledger_account_id = a.id
  left join public.ledger_transactions as t on t.id = e.ledger_transaction_id
  where a.id = available_account;

  if available_balance < p_amount then
    raise exception using errcode = '22023', message = 'Insufficient available balance.';
  end if;

  select coalesce(sum(case
    when t.status = 'posted' and e.direction = a.normal_side then e.amount
    when t.status = 'posted' then -e.amount
    else 0
  end), 0) into cash_balance
  from public.ledger_accounts as a
  left join public.ledger_entries as e on e.ledger_account_id = a.id
  left join public.ledger_transactions as t on t.id = e.ledger_transaction_id
  where a.id = cash_account;
  if cash_balance < p_amount then
    raise exception using errcode = '22023', message = 'Platform liquidity is insufficient for this payout.';
  end if;

  insert into public.withdrawal_records (
    user_id, amount, currency, status, idempotency_key, provider_reference,
    payment_provider, payment_asset_id, payout_destination_id,
    requires_review, review_status, review_due_at
  )
  values (
    p_user_id, p_amount, asset.currency,
    case when asset.requires_admin_review then 'pending_review' else 'available' end,
    p_idempotency_key,
    'OEWDR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)),
    asset.provider, asset.id, destination.id,
    asset.requires_admin_review,
    case when asset.requires_admin_review then 'pending' else 'not_required' end,
    case when asset.requires_admin_review then now() + make_interval(hours => asset.review_timeout_hours) else null end
  )
  returning * into created;

  perform public.post_ledger_pair(
    available_account, pending_account, p_amount, asset.currency,
    'OE-LEDGER-WDR-RES-' || created.id::text, 'withdrawal-reserve:' || created.id::text,
    'Reserve funds for verified payout request'
  );
  perform public.post_ledger_pair(
    reserved_account, cash_account, p_amount, asset.currency,
    'OE-LEDGER-LIQ-RES-' || created.id::text, 'payout-liquidity-reserve:' || created.id::text,
    'Reserve platform liquidity for payout request'
  );
  insert into public.transaction_records (
    user_id, reference, transaction_type, amount, currency, status, description
  )
  values (p_user_id, created.provider_reference, 'withdrawal', p_amount, asset.currency,
    created.status, 'Withdrawal request reserved against available funds.');
  insert into public.user_notifications (user_id, title, message, notification_type)
  values (
    p_user_id,
    case when asset.requires_admin_review then 'Withdrawal review required' else 'Withdrawal processing started' end,
    case when asset.requires_admin_review
      then 'Your funds are reserved while a required review is completed before the recorded deadline.'
      else 'Your funds are reserved and the approved payout provider is processing your request.'
    end,
    case when asset.requires_admin_review then 'withdrawal_review_pending' else 'withdrawal_processing' end
  );
  return query select created.id, created.provider_reference, created.status, created.review_status, true;
end;
$$;

create or replace function public.get_paystack_withdrawal(p_withdrawal_id uuid)
returns table (
  id uuid,
  user_id uuid,
  amount text,
  currency text,
  status text,
  provider_reference text,
  provider_transaction_id text,
  payment_asset_id uuid,
  payout_destination_id uuid,
  provider_method_reference text
)
language sql
security definer
set search_path = ''
as $$
  select w.id, w.user_id, w.amount::text, w.currency, w.status, w.provider_reference,
    w.provider_transaction_id, w.payment_asset_id, w.payout_destination_id, d.provider_method_reference
  from public.withdrawal_records as w
  join public.payout_destinations as d on d.id = w.payout_destination_id
  where w.id = p_withdrawal_id and w.payment_provider = 'paystack'
$$;

create or replace function public.claim_paystack_transfer(p_withdrawal_id uuid, p_claim_token uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  withdrawal public.withdrawal_records%rowtype;
  claimed_id uuid;
begin
  if p_claim_token is null then
    raise exception using errcode = '22023', message = 'A payout processing claim token is required.';
  end if;
  select * into withdrawal
  from public.withdrawal_records as w
  where w.id = p_withdrawal_id and w.payment_provider = 'paystack'
  for update;
  if not found or withdrawal.status not in ('available', 'processing')
    or withdrawal.provider_transaction_id is not null
    or (withdrawal.requires_review and withdrawal.review_status <> 'approved') then
    return false;
  end if;

  insert into public.payout_processing_claims (withdrawal_id, claim_token, claimed_at, last_reconciled_at)
  values (withdrawal.id, p_claim_token, now(), now())
  on conflict (withdrawal_id) do update
  set claim_token = excluded.claim_token,
      claimed_at = excluded.claimed_at,
      last_reconciled_at = excluded.last_reconciled_at
  where public.payout_processing_claims.claimed_at <= now() - interval '5 minutes'
  returning withdrawal_id into claimed_id;
  if claimed_id is null then
    return false;
  end if;

  update public.withdrawal_records
  set status = 'processing', updated_at = now()
  where id = withdrawal.id and status = 'available';
  update public.transaction_records set status = 'processing'
  where reference = withdrawal.provider_reference;
  return true;
end;
$$;

create or replace function public.mark_paystack_withdrawal_reconciled(p_withdrawal_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payout_processing_claims
  set last_reconciled_at = now()
  where withdrawal_id = p_withdrawal_id
$$;

create or replace function public.list_reconcilable_paystack_withdrawals(p_limit integer default 50)
returns table (withdrawal_id uuid)
language sql
security definer
set search_path = ''
as $$
  select w.id
  from public.withdrawal_records as w
  left join public.payout_processing_claims as c on c.withdrawal_id = w.id
  where w.payment_provider = 'paystack'
    and (
      (w.status = 'available' and (not w.requires_review or w.review_status = 'approved'))
      or (
        w.status = 'processing'
        and coalesce(c.last_reconciled_at, c.claimed_at, w.updated_at) <= now() - interval '5 minutes'
      )
    )
  order by w.created_at
  limit greatest(1, least(coalesce(p_limit, 50), 100))
$$;

create or replace function public.set_paystack_withdrawal_processing(
  p_withdrawal_id uuid,
  p_provider_transaction_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  withdrawal public.withdrawal_records%rowtype;
begin
  select * into withdrawal from public.withdrawal_records
  where id = p_withdrawal_id and payment_provider = 'paystack'
  for update;
  if not found then
    raise exception using errcode = '55000', message = 'Withdrawal is not ready for provider processing.';
  end if;
  if withdrawal.status in ('completed', 'failed', 'reversed')
    and withdrawal.provider_transaction_id is not distinct from p_provider_transaction_id then
    return;
  end if;
  if withdrawal.status not in ('available', 'processing') then
    raise exception using errcode = '55000', message = 'Withdrawal is not ready for provider processing.';
  end if;
  if withdrawal.provider_transaction_id is not null
    and withdrawal.provider_transaction_id is distinct from p_provider_transaction_id then
    raise exception using errcode = '23505', message = 'Withdrawal already has a different provider transfer.';
  end if;
  update public.withdrawal_records
  set status = 'processing',
      provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id),
      updated_at = now()
  where id = p_withdrawal_id;
  update public.transaction_records set status = 'processing'
  where reference = withdrawal.provider_reference;
  if p_provider_transaction_id is not null and withdrawal.provider_transaction_id is null then
    insert into public.user_notifications (user_id, title, message, notification_type)
    values (withdrawal.user_id, 'Payout initiated', 'The payment provider accepted the payout request. Completion will be recorded only after provider confirmation.', 'withdrawal_processing');
  end if;
end;
$$;

create or replace function public.settle_paystack_withdrawal(
  p_reference text,
  p_provider_transaction_id text,
  p_verified_amount numeric,
  p_verified_currency text,
  p_provider_status text,
  p_failure_reason text default null
)
returns table (withdrawal_id uuid, final_status text, already_processed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  withdrawal public.withdrawal_records%rowtype;
  available_account uuid;
  pending_account uuid;
  cash_account uuid;
  reserved_account uuid;
  ledger_key text;
begin
  select w.* into withdrawal
  from public.withdrawal_records as w
  where w.provider_reference = p_reference and w.payment_provider = 'paystack'
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Withdrawal reference not found.';
  end if;
  if p_provider_status is null or p_provider_status not in ('success', 'failed', 'reversed') then
    raise exception using errcode = '22023', message = 'Unsupported verified transfer status.';
  end if;

  if withdrawal.status in ('completed', 'failed', 'reversed')
    and not (withdrawal.status = 'completed' and p_provider_status = 'reversed') then
    if withdrawal.provider_transaction_id is distinct from p_provider_transaction_id then
      raise exception using errcode = '23505', message = 'Withdrawal has a conflicting provider transfer.';
    end if;
    return query select withdrawal.id, withdrawal.status, true;
    return;
  end if;
  if withdrawal.status not in ('processing', 'available')
    and not (withdrawal.status = 'completed' and p_provider_status = 'reversed') then
    raise exception using errcode = '55000', message = 'Withdrawal is not being processed.';
  end if;
  if p_provider_status = 'success'
    and (p_provider_transaction_id is null or p_verified_amount is distinct from withdrawal.amount
      or upper(coalesce(p_verified_currency, '')) <> withdrawal.currency) then
    raise exception using errcode = '22023', message = 'Verified transfer amount, currency, or transaction reference did not match the withdrawal.';
  end if;

  available_account := public.get_or_create_ledger_account(withdrawal.user_id, 'available', 'credit', withdrawal.currency);
  pending_account := public.get_or_create_ledger_account(withdrawal.user_id, 'pending_withdrawal', 'credit', withdrawal.currency);
  cash_account := public.get_or_create_ledger_account(null, 'system', 'debit', withdrawal.currency);
  reserved_account := public.get_or_create_ledger_account(null, 'payout_reserved', 'debit', withdrawal.currency);
  perform 1 from public.ledger_accounts as a
  where a.id in (available_account, pending_account, cash_account, reserved_account)
  order by a.id
  for update;

  if p_provider_status = 'success' then
    ledger_key := 'withdrawal-settlement:' || withdrawal.id::text;
    perform public.post_ledger_pair(
      pending_account, reserved_account, withdrawal.amount, withdrawal.currency,
      'OE-LEDGER-WDR-SET-' || withdrawal.id::text, ledger_key,
      'Provider-verified withdrawal settlement'
    );
    update public.withdrawal_records
    set status = 'completed', provider_transaction_id = p_provider_transaction_id,
        verified_at = now(), updated_at = now()
    where id = withdrawal.id;
    update public.transaction_records set status = 'completed'
    where reference = withdrawal.provider_reference;
    insert into public.user_notifications (user_id, title, message, notification_type)
    values (withdrawal.user_id, 'Withdrawal completed', 'Your payout was confirmed by the payment provider.', 'withdrawal_completed');
    return query select withdrawal.id, 'completed'::text, false;
    return;
  end if;

  if p_provider_status = 'reversed' and withdrawal.status = 'completed' then
    perform public.post_ledger_pair(
      cash_account, available_account, withdrawal.amount, withdrawal.currency,
      'OE-LEDGER-WDR-REV-' || withdrawal.id::text, 'withdrawal-reversal:' || withdrawal.id::text,
      'Provider-confirmed withdrawal reversal'
    );
    update public.withdrawal_records
    set status = 'reversed', failure_reason = left(coalesce(nullif(trim(p_failure_reason), ''), 'Provider confirmed a transfer reversal.'), 500),
        updated_at = now()
    where id = withdrawal.id;
    update public.transaction_records set status = 'reversed'
    where reference = withdrawal.provider_reference;
    insert into public.user_notifications (user_id, title, message, notification_type)
    values (withdrawal.user_id, 'Withdrawal reversed', 'The provider reversed the payout and the funds were returned to your available balance.', 'withdrawal_reversed');
    return query select withdrawal.id, 'reversed'::text, false;
    return;
  end if;

  perform public.post_ledger_pair(
    pending_account, available_account, withdrawal.amount, withdrawal.currency,
    'OE-LEDGER-WDR-REF-' || withdrawal.id::text, 'withdrawal-refund:' || withdrawal.id::text,
    'Refund funds after provider payout failure'
  );
  perform public.post_ledger_pair(
    cash_account, reserved_account, withdrawal.amount, withdrawal.currency,
    'OE-LEDGER-LIQ-REF-' || withdrawal.id::text, 'payout-liquidity-refund:' || withdrawal.id::text,
    'Release reserved platform liquidity after provider payout failure'
  );
  update public.withdrawal_records
  set status = 'failed',
      provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id),
      failure_reason = left(coalesce(nullif(trim(p_failure_reason), ''), 'Provider verification reported an unsuccessful transfer.'), 500),
      updated_at = now()
  where id = withdrawal.id;
  update public.transaction_records set status = 'failed'
  where reference = withdrawal.provider_reference;
  insert into public.user_notifications (user_id, title, message, notification_type)
  values (withdrawal.user_id, 'Withdrawal failed', left(coalesce(nullif(trim(p_failure_reason), ''), 'The provider could not complete the payout. Funds were returned to your available balance.'), 500), 'withdrawal_failed');
  return query select withdrawal.id, 'failed'::text, false;
end;
$$;

create or replace function public.expire_withdrawal_reviews()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  withdrawal public.withdrawal_records%rowtype;
  available_account uuid;
  pending_account uuid;
  cash_account uuid;
  reserved_account uuid;
  expired_count integer := 0;
begin
  for withdrawal in
    select w.* from public.withdrawal_records as w
    where w.status = 'pending_review' and w.review_due_at <= now()
    order by w.review_due_at
    for update skip locked
  loop
    available_account := public.get_or_create_ledger_account(withdrawal.user_id, 'available', 'credit', withdrawal.currency);
    pending_account := public.get_or_create_ledger_account(withdrawal.user_id, 'pending_withdrawal', 'credit', withdrawal.currency);
    cash_account := public.get_or_create_ledger_account(null, 'system', 'debit', withdrawal.currency);
    reserved_account := public.get_or_create_ledger_account(null, 'payout_reserved', 'debit', withdrawal.currency);
    perform 1 from public.ledger_accounts as a
    where a.id in (available_account, pending_account, cash_account, reserved_account)
    order by a.id
    for update;
    perform public.post_ledger_pair(
      pending_account, available_account, withdrawal.amount, withdrawal.currency,
      'OE-LEDGER-WDR-EXP-' || withdrawal.id::text, 'withdrawal-review-expiry:' || withdrawal.id::text,
      'Refund funds after withdrawal review deadline'
    );
    perform public.post_ledger_pair(
      cash_account, reserved_account, withdrawal.amount, withdrawal.currency,
      'OE-LEDGER-LIQ-EXP-' || withdrawal.id::text, 'payout-liquidity-review-expiry:' || withdrawal.id::text,
      'Release reserved liquidity after withdrawal review deadline'
    );
    update public.withdrawal_records
    set status = 'failed', review_status = 'rejected',
        review_reason = 'The required review window expired without a decision.',
        failure_reason = 'The required review window expired without a decision.',
        reviewed_at = now(), updated_at = now()
    where id = withdrawal.id;
    update public.transaction_records set status = 'failed'
    where reference = withdrawal.provider_reference;
    insert into public.admin_activity_logs (action_type, target_user_id, details)
    values ('withdrawal_review_expired', withdrawal.user_id,
      jsonb_build_object('withdrawal_id', withdrawal.id));
    insert into public.user_notifications (user_id, title, message, notification_type)
    values (withdrawal.user_id, 'Withdrawal request expired', 'Your funds were returned because the required review was not completed in time.', 'withdrawal_review_expired');
    expired_count := expired_count + 1;
  end loop;
  return expired_count;
end;
$$;

create or replace function public.release_matured_investments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  investment public.investment_records%rowtype;
  invested_account uuid;
  available_account uuid;
  invested_balance numeric;
  released_count integer := 0;
begin
  for investment in
    select i.* from public.investment_records as i
    where i.status = 'active' and i.maturity_at <= now()
    order by i.maturity_at
    for update skip locked
  loop
    invested_account := public.get_or_create_ledger_account(investment.user_id, 'invested', 'credit', investment.currency);
    available_account := public.get_or_create_ledger_account(investment.user_id, 'available', 'credit', investment.currency);
    perform 1 from public.ledger_accounts as a
    where a.id in (invested_account, available_account)
    order by a.id
    for update;
    select coalesce(sum(case
      when t.status = 'posted' and e.direction = a.normal_side then e.amount
      when t.status = 'posted' then -e.amount
      else 0
    end), 0) into invested_balance
    from public.ledger_accounts as a
    left join public.ledger_entries as e on e.ledger_account_id = a.id
    left join public.ledger_transactions as t on t.id = e.ledger_transaction_id
    where a.id = invested_account;
    if invested_balance < investment.principal then
      raise exception using errcode = '55000',
        message = 'Maturity release stopped: invested ledger funds do not cover the recorded principal.';
    end if;
    perform public.post_ledger_pair(
      invested_account, available_account, investment.principal, investment.currency,
      'OE-LEDGER-MAT-' || investment.id::text, 'investment-maturity:' || investment.id::text,
      'Release principal at recorded investment maturity'
    );
    update public.investment_records set status = 'matured' where id = investment.id;
    insert into public.transaction_records (
      user_id, reference, transaction_type, amount, currency, status, description
    )
    values (investment.user_id, 'OE-MAT-' || investment.id::text, 'maturity_release',
      investment.principal, investment.currency, 'completed', 'Investment principal released at maturity.');
    insert into public.user_notifications (user_id, title, message, notification_type)
    values (investment.user_id, 'Investment matured', 'Your investment principal is now available in your account balance.', 'investment_matured');
    released_count := released_count + 1;
  end loop;
  return released_count;
end;
$$;

create or replace function public.admin_require_permission(required_permission text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  actor_role text;
  allowed boolean := false;
begin
  actor_id := (select auth.uid());
  if actor_id is null then
    raise exception using errcode = '42501', message = 'Administrator authentication is required.';
  end if;
  select m.role into actor_role from public.admin_memberships as m
  where m.user_id = actor_id and m.is_active;
  if actor_role is null then
    raise exception using errcode = '42501', message = 'An active administrator role is required.';
  end if;
  allowed := case
    when actor_role in ('super_admin', 'admin') then true
    when required_permission = 'overview' then true
    when required_permission = 'users_read' then actor_role in ('support', 'auditor')
    when required_permission = 'payments_read' then actor_role in ('finance', 'auditor')
    when required_permission = 'payments_review' then actor_role = 'finance'
    when required_permission = 'plans_read' then actor_role = 'auditor'
    when required_permission = 'plans_write' then false
    when required_permission = 'activity_read' then actor_role = 'auditor'
    else false
  end;
  if not allowed then
    raise exception using errcode = '42501', message = 'Your administrator role does not permit this operation.';
  end if;
  return actor_id;
end;
$$;

create or replace function public.admin_list_payment_records(p_status text default null, p_limit integer default 100)
returns table (
  record_id uuid,
  record_type text,
  user_id uuid,
  user_email text,
  user_name text,
  amount text,
  currency text,
  status text,
  payment_provider text,
  provider_reference text,
  provider_transaction_id text,
  crypto_network text,
  crypto_asset_code text,
  crypto_transaction_hash text,
  failure_reason text,
  review_reason text,
  requires_review boolean,
  review_status text,
  review_due_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
begin
  actor_id := public.admin_require_permission('payments_read');
  insert into public.admin_activity_logs (actor_user_id, action_type, details)
  values (actor_id, 'payment_records_viewed', jsonb_build_object('status_filter', p_status));

  return query
  select combined.record_id, combined.record_type, combined.user_id, combined.user_email,
    combined.user_name, combined.amount, combined.currency, combined.status,
    combined.payment_provider, combined.provider_reference, combined.provider_transaction_id,
    combined.crypto_network, combined.crypto_asset_code, combined.crypto_transaction_hash,
    combined.failure_reason, combined.review_reason, combined.requires_review, combined.review_status,
    combined.review_due_at, combined.created_at
  from (
    select d.id as record_id, 'deposit'::text as record_type, d.user_id,
      u.email::text as user_email, p.full_name as user_name, d.amount::text as amount,
      d.currency, d.status, d.payment_provider, d.provider_reference, d.provider_transaction_id,
      d.crypto_network, d.crypto_asset_code, d.crypto_transaction_hash, d.failure_reason,
      null::text as review_reason, false as requires_review, 'not_required'::text as review_status, null::timestamptz as review_due_at,
      d.created_at
    from public.deposit_records as d
    left join auth.users as u on u.id = d.user_id
    left join public.profiles as p on p.id = d.user_id
    where p_status is null or d.status = p_status
    union all
    select w.id as record_id, 'withdrawal'::text as record_type, w.user_id,
      u.email::text as user_email, p.full_name as user_name, w.amount::text as amount,
      w.currency, w.status, w.payment_provider, w.provider_reference, w.provider_transaction_id,
      w.crypto_network, w.crypto_asset_code, w.crypto_transaction_hash, w.failure_reason,
      w.review_reason, w.requires_review, w.review_status, w.review_due_at, w.created_at
    from public.withdrawal_records as w
    left join auth.users as u on u.id = w.user_id
    left join public.profiles as p on p.id = w.user_id
    where p_status is null or w.status = p_status
  ) as combined
  order by combined.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 200));
end;
$$;

create or replace function public.admin_overview()
returns table (
  registered_users bigint,
  investment_records bigint,
  pending_deposits bigint,
  pending_withdrawals bigint,
  platform_activity_24h bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
begin
  actor_id := public.admin_require_permission('overview');
  return query
  select
    (select count(*) from auth.users),
    (select count(*) from public.investment_records),
    (select count(*) from public.deposit_records where status in ('pending', 'processing')),
    (select count(*) from public.withdrawal_records where status in ('locked', 'available', 'pending_review', 'processing')),
    (select count(*) from public.transaction_records where created_at >= now() - interval '24 hours')
      + (select count(*) from public.deposit_records where created_at >= now() - interval '24 hours')
      + (select count(*) from public.withdrawal_records where created_at >= now() - interval '24 hours')
      + (select count(*) from public.admin_activity_logs where created_at >= now() - interval '24 hours');
end;
$$;

create or replace function public.review_paystack_withdrawal(
  p_withdrawal_id uuid,
  p_decision text,
  p_reason text
)
returns table (withdrawal_id uuid, status text, review_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  withdrawal public.withdrawal_records%rowtype;
  available_account uuid;
  pending_account uuid;
  cash_account uuid;
  reserved_account uuid;
begin
  actor_id := public.admin_require_permission('payments_review');
  if p_decision is null or p_decision not in ('approve', 'reject')
    or char_length(trim(coalesce(p_reason, ''))) < 8 then
    raise exception using errcode = '22023', message = 'A review decision and a reason of at least 8 characters are required.';
  end if;
  select * into withdrawal from public.withdrawal_records
  where id = p_withdrawal_id and payment_provider = 'paystack'
  for update;
  if not found or withdrawal.status <> 'pending_review' or not withdrawal.requires_review
    or withdrawal.review_status <> 'pending' then
    raise exception using errcode = '55000', message = 'This withdrawal is not awaiting review.';
  end if;
  if withdrawal.review_due_at is null or withdrawal.review_due_at <= now() then
    raise exception using errcode = '55000', message = 'The review window expired; this request cannot be approved.';
  end if;

  if p_decision = 'approve' then
    update public.withdrawal_records
    set status = 'available', review_status = 'approved', review_reason = left(trim(p_reason), 500),
        reviewed_by = actor_id, reviewed_at = now(), updated_at = now()
    where id = withdrawal.id;
    update public.transaction_records set status = 'available'
    where reference = withdrawal.provider_reference;
    insert into public.admin_activity_logs (actor_user_id, action_type, target_user_id, details)
    values (actor_id, 'withdrawal_review_approved', withdrawal.user_id,
      jsonb_build_object('withdrawal_id', withdrawal.id, 'reason', left(trim(p_reason), 500)));
    insert into public.user_notifications (user_id, title, message, notification_type)
    values (withdrawal.user_id, 'Withdrawal approved', 'Your payout request passed its required review and is being processed.', 'withdrawal_approved');
    return query select withdrawal.id, 'available'::text, 'approved'::text;
    return;
  end if;

  available_account := public.get_or_create_ledger_account(withdrawal.user_id, 'available', 'credit', withdrawal.currency);
  pending_account := public.get_or_create_ledger_account(withdrawal.user_id, 'pending_withdrawal', 'credit', withdrawal.currency);
  cash_account := public.get_or_create_ledger_account(null, 'system', 'debit', withdrawal.currency);
  reserved_account := public.get_or_create_ledger_account(null, 'payout_reserved', 'debit', withdrawal.currency);
  perform 1 from public.ledger_accounts as a
  where a.id in (available_account, pending_account, cash_account, reserved_account)
  order by a.id
  for update;
  perform public.post_ledger_pair(
    pending_account, available_account, withdrawal.amount, withdrawal.currency,
    'OE-LEDGER-WDR-REJ-' || withdrawal.id::text, 'withdrawal-review-refund:' || withdrawal.id::text,
    'Refund funds after administrator rejection'
  );
  perform public.post_ledger_pair(
    cash_account, reserved_account, withdrawal.amount, withdrawal.currency,
    'OE-LEDGER-LIQ-REJ-' || withdrawal.id::text, 'payout-liquidity-review-refund:' || withdrawal.id::text,
    'Release reserved liquidity after administrator rejection'
  );
  update public.withdrawal_records
  set status = 'failed', review_status = 'rejected', review_reason = left(trim(p_reason), 500),
      reviewed_by = actor_id, reviewed_at = now(), failure_reason = left(trim(p_reason), 500),
      updated_at = now()
  where id = withdrawal.id;
  update public.transaction_records set status = 'failed'
  where reference = withdrawal.provider_reference;
  insert into public.admin_activity_logs (actor_user_id, action_type, target_user_id, details)
  values (actor_id, 'withdrawal_review_rejected', withdrawal.user_id,
    jsonb_build_object('withdrawal_id', withdrawal.id, 'reason', left(trim(p_reason), 500)));
  insert into public.user_notifications (user_id, title, message, notification_type)
  values (withdrawal.user_id, 'Withdrawal rejected', left(trim(p_reason), 500), 'withdrawal_rejected');
  return query select withdrawal.id, 'failed'::text, 'rejected'::text;
end;
$$;

revoke all on public.payment_asset_configs, public.payout_destinations, public.payment_provider_events,
  public.payout_processing_claims
  from public, anon, authenticated;
grant all on public.payment_asset_configs, public.payout_destinations, public.payment_provider_events,
  public.payout_processing_claims
  to service_role;

revoke all on function public.get_payment_options(text) from public, anon;
revoke all on function public.save_paystack_payout_destination(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.get_or_create_ledger_account(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.post_ledger_pair(uuid, uuid, numeric, text, text, text, text) from public, anon, authenticated;
revoke all on function public.create_deposit_intent(uuid, uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.save_deposit_checkout_url(uuid, text) from public, anon, authenticated;
revoke all on function public.settle_paystack_deposit(text, text, numeric, text, text, text) from public, anon, authenticated;
revoke all on function public.reserve_paystack_withdrawal(uuid, uuid, uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.get_paystack_withdrawal(uuid) from public, anon, authenticated;
revoke all on function public.claim_paystack_transfer(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mark_paystack_withdrawal_reconciled(uuid) from public, anon, authenticated;
revoke all on function public.list_reconcilable_paystack_withdrawals(integer) from public, anon, authenticated;
revoke all on function public.set_paystack_withdrawal_processing(uuid, text) from public, anon, authenticated;
revoke all on function public.settle_paystack_withdrawal(text, text, numeric, text, text, text) from public, anon, authenticated;
revoke all on function public.review_paystack_withdrawal(uuid, text, text) from public, anon;
revoke all on function public.expire_withdrawal_reviews() from public, anon, authenticated;
revoke all on function public.release_matured_investments() from public, anon, authenticated;
revoke all on function public.admin_list_payment_records(text, integer) from public, anon;
revoke all on function public.admin_require_permission(text) from public, anon, authenticated;

grant execute on function public.get_payment_options(text) to authenticated;
grant execute on function public.save_paystack_payout_destination(uuid, uuid, text, text, text) to service_role;
grant execute on function public.create_deposit_intent(uuid, uuid, numeric, text) to service_role;
grant execute on function public.save_deposit_checkout_url(uuid, text) to service_role;
grant execute on function public.settle_paystack_deposit(text, text, numeric, text, text, text) to service_role;
grant execute on function public.reserve_paystack_withdrawal(uuid, uuid, uuid, numeric, text) to service_role;
grant execute on function public.get_paystack_withdrawal(uuid) to service_role;
grant execute on function public.claim_paystack_transfer(uuid, uuid) to service_role;
grant execute on function public.mark_paystack_withdrawal_reconciled(uuid) to service_role;
grant execute on function public.list_reconcilable_paystack_withdrawals(integer) to service_role;
grant execute on function public.set_paystack_withdrawal_processing(uuid, text) to service_role;
grant execute on function public.settle_paystack_withdrawal(text, text, numeric, text, text, text) to service_role;
grant execute on function public.expire_withdrawal_reviews() to service_role;
grant execute on function public.release_matured_investments() to service_role;
grant execute on function public.admin_list_payment_records(text, integer) to authenticated;
grant execute on function public.review_paystack_withdrawal(uuid, text, text) to authenticated;
grant select (id, user_id, payment_asset_id, provider, method_type, display_name, masked_details,
  currency, network, asset_code, status, verified_at, created_at, updated_at)
  on public.payout_destinations to authenticated;
