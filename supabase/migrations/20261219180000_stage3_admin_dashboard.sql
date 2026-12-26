create table if not exists public.admin_memberships (
  user_id uuid primary key references auth.users (id) on delete restrict,
  role text not null check (role in ('super_admin', 'admin', 'support', 'finance', 'auditor')),
  is_active boolean not null default true,
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint admin_membership_revocation_consistent check (
    (is_active and revoked_at is null) or (not is_active and revoked_at is not null)
  )
);

create table if not exists public.investment_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  maturity_days smallint not null default 30 check (maturity_days = 30),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  action_type text not null,
  target_user_id uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_memberships_active_role_idx
  on public.admin_memberships (role) where is_active;
create index if not exists investment_plans_status_updated_idx
  on public.investment_plans (status, updated_at desc);
create index if not exists admin_activity_logs_created_idx
  on public.admin_activity_logs (created_at desc);
create index if not exists admin_activity_logs_target_idx
  on public.admin_activity_logs (target_user_id, created_at desc);

alter table public.admin_memberships enable row level security;
alter table public.investment_plans enable row level security;
alter table public.admin_activity_logs enable row level security;

revoke all on public.admin_memberships, public.investment_plans, public.admin_activity_logs
  from public, anon, authenticated;

create or replace function public.prevent_admin_activity_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Administrative activity logs are append-only.';
end;
$$;

create trigger admin_activity_logs_append_only
before update or delete on public.admin_activity_logs
for each row execute function public.prevent_admin_activity_mutation();

create or replace function public.audit_admin_membership_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  action_name text;
  actor_id uuid;
begin
  if tg_op = 'INSERT' then
    actor_id := coalesce(new.granted_by, auth.uid());
    action_name := 'admin_role_granted';
  elsif tg_op = 'DELETE' then
    actor_id := auth.uid();
    insert into public.admin_activity_logs (actor_user_id, action_type, target_user_id, details)
    values (
      actor_id,
      'admin_role_removed',
      old.user_id,
      jsonb_build_object('role', old.role, 'active', false)
    );
    return old;
  else
    actor_id := auth.uid();
    action_name := case
      when old.is_active and not new.is_active then 'admin_role_revoked'
      else 'admin_role_changed'
    end;
  end if;

  insert into public.admin_activity_logs (actor_user_id, action_type, target_user_id, details)
  values (
    actor_id,
    action_name,
    new.user_id,
    jsonb_build_object('role', new.role, 'active', new.is_active)
  );
  return new;
end;
$$;

create trigger admin_membership_audit
after insert or update or delete on public.admin_memberships
for each row execute function public.audit_admin_membership_change();

create or replace function public.audit_admin_sign_in()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.last_sign_in_at is distinct from old.last_sign_in_at
    and new.last_sign_in_at is not null
    and exists (
      select 1 from public.admin_memberships as m
      where m.user_id = new.id and m.is_active
    ) then
    insert into public.admin_activity_logs (actor_user_id, action_type)
    values (new.id, 'admin_signed_in');
  end if;
  return new;
end;
$$;

create trigger admin_sign_in_audit
after update of last_sign_in_at on auth.users
for each row execute function public.audit_admin_sign_in();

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

  select m.role into actor_role
  from public.admin_memberships as m
  where m.user_id = actor_id and m.is_active;

  if actor_role is null then
    raise exception using errcode = '42501', message = 'An active administrator role is required.';
  end if;

  allowed := case
    when actor_role in ('super_admin', 'admin') then true
    when required_permission = 'overview' then true
    when required_permission = 'users_read' then actor_role in ('support', 'auditor')
    when required_permission = 'payments_read' then actor_role in ('finance', 'auditor')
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

create or replace function public.admin_current_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.admin_memberships as m
  where m.user_id = (select auth.uid())
    and m.is_active
  limit 1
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
    (select count(*) from public.deposit_records where status = 'pending'),
    (select count(*) from public.withdrawal_records where status in ('locked', 'available', 'processing')),
    (select count(*) from public.transaction_records where created_at >= now() - interval '24 hours')
      + (select count(*) from public.deposit_records where created_at >= now() - interval '24 hours')
      + (select count(*) from public.withdrawal_records where created_at >= now() - interval '24 hours')
      + (select count(*) from public.admin_activity_logs where created_at >= now() - interval '24 hours');
end;
$$;

create or replace function public.admin_list_users(p_search text default '', p_limit integer default 50, p_offset integer default 0)
returns table (
  user_id uuid,
  email text,
  full_name text,
  phone text,
  account_status text,
  email_verified boolean,
  identity_verification_status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
begin
  actor_id := public.admin_require_permission('users_read');
  insert into public.admin_activity_logs (actor_user_id, action_type, details)
  values (actor_id, 'user_directory_viewed', jsonb_build_object('search_used', coalesce(p_search, '') <> ''));

  return query
  select u.id, u.email::text, p.full_name, p.phone, p.account_status, p.email_verified,
    p.identity_verification_status, u.created_at
  from auth.users as u
  left join public.profiles as p on p.id = u.id
  where coalesce(p_search, '') = ''
    or coalesce(u.email, '') ilike '%' || trim(p_search) || '%'
    or coalesce(p.full_name, '') ilike '%' || trim(p_search) || '%'
  order by u.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(0, least(coalesce(p_offset, 0), 10000));
end;
$$;

create or replace function public.admin_get_user_detail(p_user_id uuid)
returns table (
  user_id uuid,
  email text,
  full_name text,
  phone text,
  account_status text,
  email_verified boolean,
  identity_verification_status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
begin
  actor_id := public.admin_require_permission('users_read');
  if not exists (select 1 from auth.users as u where u.id = p_user_id) then
    raise exception using errcode = 'P0002', message = 'User not found.';
  end if;

  insert into public.admin_activity_logs (actor_user_id, action_type, target_user_id)
  values (actor_id, 'user_profile_viewed', p_user_id);

  return query
  select u.id, u.email::text, p.full_name, p.phone, p.account_status, p.email_verified,
    p.identity_verification_status, u.created_at
  from auth.users as u
  left join public.profiles as p on p.id = u.id
  where u.id = p_user_id;
end;
$$;

create or replace function public.admin_list_user_investments(p_user_id uuid)
returns setof public.investment_records
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
begin
  actor_id := public.admin_require_permission('users_read');
  insert into public.admin_activity_logs (actor_user_id, action_type, target_user_id)
  values (actor_id, 'user_investment_history_viewed', p_user_id);

  return query
  select i.* from public.investment_records as i
  where i.user_id = p_user_id
  order by i.created_at desc;
end;
$$;

create or replace function public.admin_list_payments(p_status text default null, p_limit integer default 100)
returns table (
  record_id uuid,
  record_type text,
  user_id uuid,
  user_email text,
  user_name text,
  amount text,
  currency text,
  status text,
  provider_reference text,
  failure_reason text,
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
    combined.provider_reference, combined.failure_reason, combined.created_at
  from (
    select d.id as record_id, 'deposit'::text as record_type, d.user_id,
      u.email::text as user_email, p.full_name as user_name, d.amount::text as amount,
      d.currency, d.status, d.provider_reference, null::text as failure_reason, d.created_at
    from public.deposit_records as d
    left join auth.users as u on u.id = d.user_id
    left join public.profiles as p on p.id = d.user_id
    where p_status is null or d.status = p_status
    union all
    select w.id as record_id, 'withdrawal'::text as record_type, w.user_id,
      u.email::text as user_email, p.full_name as user_name, w.amount::text as amount,
      w.currency, w.status, w.provider_reference, w.failure_reason, w.created_at
    from public.withdrawal_records as w
    left join auth.users as u on u.id = w.user_id
    left join public.profiles as p on p.id = w.user_id
    where p_status is null or w.status = p_status
  ) as combined
  order by combined.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 200));
end;
$$;

create or replace function public.admin_list_investment_plans()
returns setof public.investment_plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
begin
  actor_id := public.admin_require_permission('plans_read');
  return query
  select p.* from public.investment_plans as p
  order by p.updated_at desc;
end;
$$;

create or replace function public.admin_save_investment_plan(
  p_plan_id uuid,
  p_name text,
  p_description text,
  p_status text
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
begin
  actor_id := public.admin_require_permission('plans_write');
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 100
    or char_length(coalesce(p_description, '')) > 1000
    or p_status is null or p_status not in ('draft', 'active', 'archived') then
    raise exception using errcode = '22023', message = 'Plan details are invalid.';
  end if;

  if p_plan_id is null then
    insert into public.investment_plans (name, description, status, created_by, updated_by)
    values (trim(p_name), trim(coalesce(p_description, '')), p_status, actor_id, actor_id)
    returning * into saved_plan;
    action_name := 'investment_plan_created';
  else
    update public.investment_plans as p
    set name = trim(p_name),
        description = trim(coalesce(p_description, '')),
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
    actor_id,
    action_name,
    jsonb_build_object('plan_id', saved_plan.id, 'plan_name', saved_plan.name, 'status', saved_plan.status)
  );
  return next saved_plan;
end;
$$;

create or replace function public.admin_list_activity(p_limit integer default 100)
returns table (
  id uuid,
  actor_user_id uuid,
  actor_email text,
  action_type text,
  target_user_id uuid,
  details jsonb,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
begin
  actor_id := public.admin_require_permission('activity_read');
  return query
  select l.id, l.actor_user_id, u.email::text, l.action_type, l.target_user_id, l.details, l.created_at
  from public.admin_activity_logs as l
  left join auth.users as u on u.id = l.actor_user_id
  order by l.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 200));
end;
$$;

revoke all on function public.admin_require_permission(text) from public, anon, authenticated;
revoke all on function public.prevent_admin_activity_mutation() from public, anon, authenticated;
revoke all on function public.audit_admin_membership_change() from public, anon, authenticated;
revoke all on function public.audit_admin_sign_in() from public, anon, authenticated;
revoke all on function public.admin_current_role() from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_list_users(text, integer, integer) from public, anon;
revoke all on function public.admin_get_user_detail(uuid) from public, anon;
revoke all on function public.admin_list_user_investments(uuid) from public, anon;
revoke all on function public.admin_list_payments(text, integer) from public, anon;
revoke all on function public.admin_list_investment_plans() from public, anon;
revoke all on function public.admin_save_investment_plan(uuid, text, text, text) from public, anon;
revoke all on function public.admin_list_activity(integer) from public, anon;

grant execute on function public.admin_current_role() to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_list_users(text, integer, integer) to authenticated;
grant execute on function public.admin_get_user_detail(uuid) to authenticated;
grant execute on function public.admin_list_user_investments(uuid) to authenticated;
grant execute on function public.admin_list_payments(text, integer) to authenticated;
grant execute on function public.admin_list_investment_plans() to authenticated;
grant execute on function public.admin_save_investment_plan(uuid, text, text, text) to authenticated;
grant execute on function public.admin_list_activity(integer) to authenticated;
