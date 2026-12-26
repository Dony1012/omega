alter table public.investment_plans
  add column if not exists currency text;

alter table public.investment_plans
  drop constraint if exists investment_plans_maturity_days_check;

alter table public.investment_plans
  add constraint investment_plans_maturity_days_check check (maturity_days between 1 and 3650),
  add constraint investment_plans_currency_check check (
    currency is null or currency ~ '^[A-Z]{3}$'
  );

alter table public.investment_records
  add column if not exists plan_id uuid references public.investment_plans (id) on delete restrict,
  add column if not exists idempotency_key uuid;

alter table public.investment_records
  drop constraint if exists investment_maturity_matches_lock_days;

alter table public.investment_records
  add constraint investment_maturity_matches_lock_days check (
    lock_days between 1 and 3650
    and (activated_at is null or maturity_at is null
      or maturity_at = activated_at + make_interval(days => lock_days))
  );

create unique index if not exists investment_records_user_idempotency_idx
  on public.investment_records (user_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists investment_records_status_maturity_idx
  on public.investment_records (status, maturity_at);

create or replace function public.protect_investment_maturity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.lock_days not between 1 and 3650 then
    raise exception 'Investment term must be between 1 and 3650 days.';
  end if;
  if new.status in ('active', 'matured', 'closed')
    and (new.activated_at is null or new.maturity_at is null
      or new.maturity_at <> new.activated_at + make_interval(days => new.lock_days)) then
    raise exception 'Investment maturity must match its recorded lock period.';
  end if;
  if tg_op = 'UPDATE' and old.activated_at is not null
    and (new.activated_at is distinct from old.activated_at
      or new.maturity_at is distinct from old.maturity_at
      or new.lock_days is distinct from old.lock_days
      or new.plan_id is distinct from old.plan_id
      or new.opportunity_name is distinct from old.opportunity_name
      or new.principal is distinct from old.principal
      or new.currency is distinct from old.currency
      or new.idempotency_key is distinct from old.idempotency_key) then
    raise exception 'Activated investment terms and funding cannot be changed.';
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' and new.status = 'matured'
    and now() < old.maturity_at then
    raise exception 'An investment cannot mature before its recorded maturity timestamp.';
  end if;
  return new;
end;
$$;

create table if not exists public.investment_notification_events (
  investment_id uuid not null references public.investment_records (id) on delete restrict,
  event_type text not null check (event_type in ('maturity_7_day', 'maturity_1_day')),
  created_at timestamptz not null default now(),
  primary key (investment_id, event_type)
);

create table if not exists public.financial_job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  status text not null check (status in ('started', 'completed', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result jsonb,
  failure_reason text,
  constraint financial_job_run_finish_consistent check (
    (status = 'started' and finished_at is null)
    or (status <> 'started' and finished_at is not null)
  )
);

create index if not exists financial_job_runs_started_idx
  on public.financial_job_runs (started_at desc);

alter table public.investment_notification_events enable row level security;
alter table public.financial_job_runs enable row level security;
revoke all on public.investment_notification_events, public.financial_job_runs
  from public, anon, authenticated;
grant all on public.investment_notification_events, public.financial_job_runs to service_role;

create or replace function public.customer_list_investment_plans()
returns table (
  id uuid,
  name text,
  description text,
  maturity_days smallint,
  currency text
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

  return query
  select p.id, p.name, p.description, p.maturity_days, p.currency
  from public.investment_plans as p
  where p.status = 'active' and p.currency is not null
  order by p.name;
end;
$$;

create or replace function public.get_investment_server_time()
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'Authentication is required.';
  end if;
  return statement_timestamp();
end;
$$;

create or replace function public.activate_funded_investment(
  p_plan_id uuid,
  p_amount numeric,
  p_idempotency_key uuid
)
returns table (
  investment_id uuid,
  investment_status text,
  activation_timestamp timestamptz,
  maturity_timestamp timestamptz,
  newly_activated boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  profile public.profiles%rowtype;
  plan public.investment_plans%rowtype;
  existing public.investment_records%rowtype;
  available_account uuid;
  invested_account uuid;
  available_balance numeric;
  created public.investment_records%rowtype;
  activation_time timestamptz;
  investment_reference text;
begin
  actor_id := (select auth.uid());
  if actor_id is null or p_plan_id is null or p_idempotency_key is null
    or p_amount is null or p_amount <= 0 or p_amount <> trunc(p_amount, 18) then
    raise exception using errcode = '22023', message = 'A valid plan, positive amount, and idempotency key are required.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'investment:' || actor_id::text || ':' || p_idempotency_key::text, 0
  ));

  select * into existing from public.investment_records as i
  where i.user_id = actor_id and i.idempotency_key = p_idempotency_key
  for update;
  if found then
    if existing.plan_id is distinct from p_plan_id or existing.principal <> p_amount then
      raise exception using errcode = '23505', message = 'This idempotency key was already used for a different investment.';
    end if;
    return query select existing.id, existing.status, existing.activated_at, existing.maturity_at, false;
    return;
  end if;

  select * into profile from public.profiles as p where p.id = actor_id for share;
  if not found or profile.account_status <> 'active' or not profile.email_verified then
    raise exception using errcode = '42501', message = 'An active, email-verified account is required to invest.';
  end if;

  select * into plan from public.investment_plans as p
  where p.id = p_plan_id and p.status = 'active' and p.currency is not null
  for share;
  if not found then
    raise exception using errcode = '55000', message = 'This investment plan is not available.';
  end if;

  select a.id into available_account
  from public.ledger_accounts as a
  where a.owner_user_id = actor_id and a.account_type = 'available' and a.currency = plan.currency
  for update;
  if available_account is null then
    raise exception using errcode = '22023', message = 'Insufficient available balance for this investment currency.';
  end if;

  invested_account := public.get_or_create_ledger_account(actor_id, 'invested', 'credit', plan.currency);
  perform 1 from public.ledger_accounts as a
  where a.id in (available_account, invested_account)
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

  activation_time := statement_timestamp();
  insert into public.investment_records (
    user_id, plan_id, opportunity_name, principal, currency, status, lock_days,
    activated_at, maturity_at, idempotency_key
  )
  values (
    actor_id, plan.id, plan.name, p_amount, plan.currency, 'active', plan.maturity_days,
    activation_time, activation_time + make_interval(days => plan.maturity_days), p_idempotency_key
  )
  returning * into created;

  investment_reference := 'OE-INV-' || created.id::text;
  perform public.post_ledger_pair(
    available_account, invested_account, p_amount, plan.currency,
    'OE-LEDGER-INV-' || created.id::text,
    'investment-funding:' || created.id::text,
    'Allocate verified available funds to investment principal'
  );
  insert into public.transaction_records (
    user_id, reference, transaction_type, amount, currency, status, description
  )
  values (
    actor_id, investment_reference, 'investment', p_amount, plan.currency,
    'completed', 'Investment activated from verified available ledger funds.'
  );
  insert into public.user_notifications (user_id, title, message, notification_type)
  values (
    actor_id, 'Investment activated',
    'Your investment is active. Its term and maturity timestamp are recorded; no return is projected or credited because approved return terms are not configured.',
    'investment_activated'
  );

  return query select created.id, created.status, created.activated_at, created.maturity_at, true;
end;
$$;

create or replace function public.create_investment_maturity_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  investment public.investment_records%rowtype;
  event_name text;
  inserted_investment_id uuid;
  created_count integer := 0;
begin
  for investment in
    select i.* from public.investment_records as i
    where i.status = 'active'
      and i.maturity_at > statement_timestamp()
      and i.maturity_at <= statement_timestamp() + interval '7 days'
    order by i.maturity_at
    for update skip locked
  loop
    event_name := case
      when investment.maturity_at <= statement_timestamp() + interval '1 day' then 'maturity_1_day'
      else 'maturity_7_day'
    end;

    insert into public.investment_notification_events (investment_id, event_type)
    values (investment.id, event_name)
    on conflict do nothing
    returning investment_id into inserted_investment_id;

    if inserted_investment_id is not null then
      insert into public.user_notifications (user_id, title, message, notification_type)
      values (
        investment.user_id,
        case when event_name = 'maturity_1_day' then 'Investment matures in 24 hours' else 'Investment matures in 7 days' end,
        'Investment ' || investment.opportunity_name || ' is scheduled to mature at '
          || to_char(investment.maturity_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"')
          || '. Principal becomes available after the scheduled maturity job releases it.',
        'investment_' || event_name
      );
      created_count := created_count + 1;
    end if;
    inserted_investment_id := null;
  end loop;
  return created_count;
end;
$$;

create or replace function public.admin_list_investments(
  p_status text default null,
  p_search text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns table (
  investment_id uuid,
  user_id uuid,
  user_email text,
  user_name text,
  plan_id uuid,
  plan_name text,
  principal text,
  currency text,
  status text,
  lock_days smallint,
  activated_at timestamptz,
  maturity_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  search_text text := nullif(trim(coalesce(p_search, '')), '');
begin
  actor_id := public.admin_require_permission('users_read');
  if p_status is not null and p_status not in ('pending', 'active', 'matured', 'closed', 'cancelled') then
    raise exception using errcode = '22023', message = 'Unsupported investment status filter.';
  end if;
  if char_length(coalesce(search_text, '')) > 120 then
    raise exception using errcode = '22023', message = 'Investment search is too long.';
  end if;
  insert into public.admin_activity_logs (actor_user_id, action_type, details)
  values (actor_id, 'investment_records_viewed',
    jsonb_build_object('status_filter', p_status, 'search', search_text));

  return query
  select i.id, i.user_id, u.email::text, p.full_name, i.plan_id,
    i.opportunity_name, i.principal::text, i.currency, i.status, i.lock_days,
    i.activated_at, i.maturity_at, i.created_at
  from public.investment_records as i
  left join auth.users as u on u.id = i.user_id
  left join public.profiles as p on p.id = i.user_id
  where (p_status is null or i.status = p_status)
    and (search_text is null
      or u.email ilike '%' || search_text || '%'
      or p.full_name ilike '%' || search_text || '%'
      or i.id::text ilike '%' || search_text || '%')
  order by i.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 500))
  offset greatest(0, least(coalesce(p_offset, 0), 10000));
end;
$$;

create or replace function public.admin_save_investment_plan(
  p_plan_id uuid,
  p_name text,
  p_description text,
  p_status text,
  p_maturity_days smallint,
  p_currency text
)
returns setof public.investment_plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  saved_plan public.investment_plans%rowtype;
  action_name text;
  normalized_currency text := nullif(upper(trim(coalesce(p_currency, ''))), '');
begin
  actor_id := public.admin_require_permission('plans_write');
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 100
    or char_length(coalesce(p_description, '')) > 1000
    or p_status is null or p_status not in ('draft', 'active', 'archived')
    or p_maturity_days is null or p_maturity_days not between 1 and 3650
    or (normalized_currency is not null and normalized_currency !~ '^[A-Z]{3}$')
    or (p_status = 'active' and normalized_currency is null) then
    raise exception using errcode = '22023', message = 'Plan details, maturity term, currency, or status are invalid.';
  end if;

  if p_plan_id is null then
    insert into public.investment_plans (
      name, description, maturity_days, currency, status, created_by, updated_by
    )
    values (
      trim(p_name), trim(coalesce(p_description, '')), p_maturity_days,
      normalized_currency, p_status, actor_id, actor_id
    )
    returning * into saved_plan;
    action_name := 'investment_plan_created';
  else
    update public.investment_plans as p
    set name = trim(p_name),
        description = trim(coalesce(p_description, '')),
        maturity_days = p_maturity_days,
        currency = normalized_currency,
        status = p_status,
        updated_by = actor_id,
        updated_at = now()
    where p.id = p_plan_id
    returning * into saved_plan;
    if not found then
      raise exception using errcode = 'P0002', message = 'Investment plan not found.';
    end if;
    action_name := 'investment_plan_updated';
  end if;

  insert into public.admin_activity_logs (actor_user_id, action_type, details)
  values (
    actor_id, action_name,
    jsonb_build_object(
      'plan_id', saved_plan.id, 'plan_name', saved_plan.name,
      'status', saved_plan.status, 'maturity_days', saved_plan.maturity_days,
      'currency', saved_plan.currency, 'returns_enabled', false
    )
  );
  return next saved_plan;
end;
$$;

revoke all on function public.customer_list_investment_plans() from public, anon;
revoke all on function public.get_investment_server_time() from public, anon;
revoke all on function public.activate_funded_investment(uuid, numeric, uuid) from public, anon;
revoke all on function public.create_investment_maturity_reminders() from public, anon, authenticated;
revoke all on function public.admin_list_investments(text, text, integer, integer) from public, anon;
revoke all on function public.admin_save_investment_plan(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_save_investment_plan(uuid, text, text, text, smallint, text) from public, anon;

grant execute on function public.customer_list_investment_plans() to authenticated;
grant execute on function public.get_investment_server_time() to authenticated;
grant execute on function public.activate_funded_investment(uuid, numeric, uuid) to authenticated;
grant execute on function public.create_investment_maturity_reminders() to service_role;
grant execute on function public.admin_list_investments(text, text, integer, integer) to authenticated;
grant execute on function public.admin_save_investment_plan(uuid, text, text, text, smallint, text) to authenticated;
