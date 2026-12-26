create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 100),
  phone text check (phone is null or char_length(phone) between 7 and 32),
  referral_code text not null unique default ('OE' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  account_status text not null default 'pending_email'
    check (account_status in ('pending_email', 'active', 'suspended', 'closed')),
  email_verified boolean not null default false,
  identity_verification_status text not null default 'not_started'
    check (identity_verification_status in ('not_started', 'pending', 'verified', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.referral_relationships (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references public.profiles (id) on delete restrict,
  referred_user_id uuid not null unique references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint referral_relationship_not_self check (referrer_user_id <> referred_user_id)
);

create table if not exists public.investment_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  opportunity_name text not null,
  principal numeric(38, 18) not null check (principal > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'active', 'matured', 'closed', 'cancelled')),
  activated_at timestamptz,
  maturity_at timestamptz,
  created_at timestamptz not null default now(),
  constraint investment_maturity_after_activation check (
    maturity_at is null or activated_at is null or maturity_at > activated_at
  ),
  constraint investment_active_dates_required check (
    status not in ('active', 'matured', 'closed') or (activated_at is not null and maturity_at is not null)
  ),
  constraint investment_maturity_is_30_days check (
    activated_at is null or maturity_at is null or maturity_at = activated_at + interval '30 days'
  )
);

create table if not exists public.deposit_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  amount numeric(38, 18) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'processing', 'completed', 'failed', 'cancelled')),
  provider_reference text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.withdrawal_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  amount numeric(38, 18) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('locked', 'available', 'processing', 'completed', 'failed', 'cancelled')),
  idempotency_key text not null unique default gen_random_uuid()::text,
  provider_reference text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint withdrawal_failure_reason_required check (
    status <> 'failed' or nullif(trim(failure_reason), '') is not null
  )
);

create table if not exists public.transaction_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  reference text not null unique,
  transaction_type text not null,
  amount numeric(38, 18) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  message text not null,
  notification_type text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint notification_read_at_consistent check (read_at is null or is_read)
);

create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event_type text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);

create or replace function public.prevent_audit_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Audit events are append-only.';
end;
$$;

create trigger security_events_append_only
before update or delete on public.security_events
for each row execute function public.prevent_audit_event_mutation();

create table if not exists public.ledger_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users (id) on delete restrict,
  account_type text not null check (account_type in ('available', 'invested', 'pending_withdrawal', 'earnings', 'system')),
  normal_side text not null check (normal_side in ('debit', 'credit')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  idempotency_key text not null unique,
  description text not null,
  status text not null check (status in ('pending', 'posted', 'reversed')),
  created_at timestamptz not null default now(),
  posted_at timestamptz
);

create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  ledger_transaction_id uuid not null references public.ledger_transactions (id) on delete restrict,
  ledger_account_id uuid not null references public.ledger_accounts (id) on delete restrict,
  direction text not null check (direction in ('debit', 'credit')),
  amount numeric(38, 18) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now()
);

create or replace function public.protect_investment_maturity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('active', 'matured', 'closed')
    and (new.activated_at is null or new.maturity_at is null
      or new.maturity_at <> new.activated_at + interval '30 days') then
    raise exception 'Active investments require an activation timestamp and a maturity timestamp exactly 30 days later.';
  end if;
  if tg_op = 'UPDATE' and old.activated_at is not null
    and (new.activated_at is distinct from old.activated_at
      or new.maturity_at is distinct from old.maturity_at) then
    raise exception 'Investment activation and maturity timestamps cannot be changed after activation.';
  end if;
  return new;
end;
$$;

create trigger investment_maturity_protected
before insert or update on public.investment_records
for each row execute function public.protect_investment_maturity();

create or replace function public.prevent_ledger_entry_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Posted ledger records are immutable; use a reversing ledger transaction.';
end;
$$;

create trigger ledger_accounts_immutable
before update or delete on public.ledger_accounts
for each row execute function public.prevent_ledger_entry_mutation();

create trigger ledger_entries_immutable
before update or delete on public.ledger_entries
for each row execute function public.prevent_ledger_entry_mutation();

create or replace function public.protect_ledger_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Ledger transactions cannot be deleted.';
  end if;
  if old.status in ('posted', 'reversed') then
    raise exception 'Posted ledger transactions are immutable; use a reversing transaction.';
  end if;
  if new.id <> old.id
    or new.reference <> old.reference
    or new.idempotency_key <> old.idempotency_key
    or new.description <> old.description
    or new.created_at <> old.created_at then
    raise exception 'Ledger transaction identity and description are immutable.';
  end if;
  return new;
end;
$$;

create trigger ledger_transactions_immutable
before update or delete on public.ledger_transactions
for each row execute function public.protect_ledger_transaction();

create or replace function public.assert_balanced_ledger_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'posted' and exists (
    select 1
    from public.ledger_entries as e
    join public.ledger_accounts as a on a.id = e.ledger_account_id
    where e.ledger_transaction_id = new.id
    group by e.currency
    having coalesce(sum(e.amount) filter (where e.direction = 'debit'), 0)
        <> coalesce(sum(e.amount) filter (where e.direction = 'credit'), 0)
      or bool_or(e.currency <> a.currency)
  ) then
    raise exception 'Ledger transaction entries must balance by currency and match their account currency.';
  end if;
  if new.status = 'posted' and not exists (
    select 1 from public.ledger_entries as e where e.ledger_transaction_id = new.id
  ) then
    raise exception 'A ledger transaction needs entries before it can be posted.';
  end if;
  return new;
end;
$$;

create constraint trigger ledger_transaction_balanced_before_commit
after insert or update on public.ledger_transactions
deferrable initially deferred
for each row execute function public.assert_balanced_ledger_transaction();

create index if not exists profiles_referral_code_idx on public.profiles (referral_code);
create index if not exists referral_relationships_referrer_idx on public.referral_relationships (referrer_user_id);
create index if not exists investment_records_user_created_idx on public.investment_records (user_id, created_at desc);
create index if not exists deposit_records_user_created_idx on public.deposit_records (user_id, created_at desc);
create index if not exists withdrawal_records_user_created_idx on public.withdrawal_records (user_id, created_at desc);
create index if not exists transaction_records_user_created_idx on public.transaction_records (user_id, created_at desc);
create index if not exists user_notifications_user_created_idx on public.user_notifications (user_id, created_at desc);
create index if not exists ledger_accounts_owner_currency_idx on public.ledger_accounts (owner_user_id, currency);
create index if not exists ledger_entries_account_transaction_idx on public.ledger_entries (ledger_account_id, ledger_transaction_id);

create or replace function public.sync_profile_from_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_referrer uuid;
  next_status text;
begin
  next_status := case when new.email_confirmed_at is null then 'pending_email' else 'active' end;

  insert into public.profiles (id, full_name, phone, email_verified, account_status)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'New user'),
    nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
    new.email_confirmed_at is not null,
    next_status
  )
  on conflict (id) do update
    set email_verified = excluded.email_verified,
        account_status = case
          when public.profiles.account_status in ('suspended', 'closed') then public.profiles.account_status
          else excluded.account_status
        end,
        updated_at = now();

  if tg_op = 'INSERT' then
    insert into public.security_events (user_id, event_type, details)
    values (new.id, 'account_created', 'Account profile created by authentication provider.');

    select p.id into resolved_referrer
    from public.profiles as p
    where p.referral_code = upper(trim(coalesce(new.raw_user_meta_data ->> 'referral_code', '')))
      and p.id <> new.id
    limit 1;

    if resolved_referrer is not null then
      insert into public.referral_relationships (referrer_user_id, referred_user_id)
      values (resolved_referrer, new.id)
      on conflict (referred_user_id) do nothing;
    end if;
  elsif old.email_confirmed_at is null and new.email_confirmed_at is not null then
    insert into public.security_events (user_id, event_type, details)
    values (new.id, 'email_verified', 'Email verification completed.');
  end if;

  if tg_op = 'UPDATE' and old.last_sign_in_at is distinct from new.last_sign_in_at
    and new.last_sign_in_at is not null then
    insert into public.security_events (user_id, event_type, details)
    values (new.id, 'sign_in', 'Authentication provider recorded a successful sign-in.');
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_profile_sync on auth.users;
create trigger on_auth_user_profile_sync
after insert or update of email_confirmed_at, last_sign_in_at on auth.users
for each row execute function public.sync_profile_from_auth_user();

create or replace function public.touch_profile_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_updated_at
before update on public.profiles
for each row execute function public.touch_profile_updated_at();

create or replace function public.audit_profile_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.full_name is distinct from new.full_name or old.phone is distinct from new.phone then
    insert into public.security_events (user_id, event_type, details)
    values (new.id, 'profile_updated', 'Account profile details updated.');
  end if;
  return new;
end;
$$;

create trigger profiles_change_audit
after update of full_name, phone on public.profiles
for each row execute function public.audit_profile_change();

alter table public.profiles enable row level security;
alter table public.referral_relationships enable row level security;
alter table public.investment_records enable row level security;
alter table public.deposit_records enable row level security;
alter table public.withdrawal_records enable row level security;
alter table public.transaction_records enable row level security;
alter table public.user_notifications enable row level security;
alter table public.security_events enable row level security;
alter table public.ledger_accounts enable row level security;
alter table public.ledger_transactions enable row level security;
alter table public.ledger_entries enable row level security;

revoke all on public.profiles, public.referral_relationships, public.investment_records,
  public.deposit_records, public.withdrawal_records, public.transaction_records,
  public.user_notifications, public.security_events, public.ledger_accounts,
  public.ledger_transactions, public.ledger_entries from public, anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
grant select on public.referral_relationships, public.investment_records, public.deposit_records,
  public.withdrawal_records, public.transaction_records, public.security_events,
  public.ledger_accounts, public.ledger_transactions, public.ledger_entries to authenticated;
grant select on public.user_notifications to authenticated;
grant update (is_read, read_at) on public.user_notifications to authenticated;

create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "referrals_select_related" on public.referral_relationships
  for select to authenticated
  using (referrer_user_id = (select auth.uid()) or referred_user_id = (select auth.uid()));

create policy "investments_select_own" on public.investment_records
  for select to authenticated using (user_id = (select auth.uid()));
create policy "deposits_select_own" on public.deposit_records
  for select to authenticated using (user_id = (select auth.uid()));
create policy "withdrawals_select_own" on public.withdrawal_records
  for select to authenticated using (user_id = (select auth.uid()));
create policy "transactions_select_own" on public.transaction_records
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications_select_own" on public.user_notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications_update_read_own" on public.user_notifications
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "security_events_select_own" on public.security_events
  for select to authenticated using (user_id = (select auth.uid()));

create policy "ledger_accounts_select_own" on public.ledger_accounts
  for select to authenticated using (owner_user_id = (select auth.uid()));
create policy "ledger_transactions_select_own" on public.ledger_transactions
  for select to authenticated using (
    exists (
      select 1
      from public.ledger_entries as e
      join public.ledger_accounts as a on a.id = e.ledger_account_id
      where e.ledger_transaction_id = id
        and a.owner_user_id = (select auth.uid())
    )
  );
create policy "ledger_entries_select_own" on public.ledger_entries
  for select to authenticated using (
    exists (
      select 1 from public.ledger_accounts as a
      where a.id = ledger_account_id
        and a.owner_user_id = (select auth.uid())
    )
  );

create or replace view public.customer_account_balances
with (security_invoker = true)
as
select
  a.owner_user_id as user_id,
  a.currency,
  coalesce(sum(case
    when a.account_type = 'available' and t.status = 'posted' and e.direction = a.normal_side then e.amount
    when a.account_type = 'available' and t.status = 'posted' then -e.amount
    else 0
  end), 0)::numeric(38, 18) as available_balance,
  coalesce(sum(case
    when a.account_type = 'invested' and t.status = 'posted' and e.direction = a.normal_side then e.amount
    when a.account_type = 'invested' and t.status = 'posted' then -e.amount
    else 0
  end), 0)::numeric(38, 18) as invested_balance,
  coalesce(sum(case
    when a.account_type = 'pending_withdrawal' and t.status = 'posted' and e.direction = a.normal_side then e.amount
    when a.account_type = 'pending_withdrawal' and t.status = 'posted' then -e.amount
    else 0
  end), 0)::numeric(38, 18) as pending_withdrawal_balance,
  coalesce(sum(case
    when a.account_type in ('available', 'invested', 'pending_withdrawal', 'earnings')
      and t.status = 'posted' and e.direction = a.normal_side then e.amount
    when a.account_type in ('available', 'invested', 'pending_withdrawal', 'earnings')
      and t.status = 'posted' then -e.amount
    else 0
  end), 0)::numeric(38, 18) as total_balance,
  coalesce(sum(case
    when a.account_type = 'earnings' and t.status = 'posted' and e.direction = a.normal_side then e.amount
    when a.account_type = 'earnings' and t.status = 'posted' then -e.amount
    else 0
  end), 0)::numeric(38, 18) as total_earnings
from public.ledger_accounts as a
left join public.ledger_entries as e on e.ledger_account_id = a.id
left join public.ledger_transactions as t on t.id = e.ledger_transaction_id
where a.owner_user_id = (select auth.uid())
group by a.owner_user_id, a.currency;

grant select on public.customer_account_balances to authenticated;
