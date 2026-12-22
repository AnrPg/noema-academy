-- noema-api: tenants, memberships and each person's active membership (plan I1-TEN, docs/adr/014).
-- Row-level security keeps tenants apart: the API runs every query in a transaction that first sets
--   select set_config('noema.person', '<the signed-in person>', true);
-- and as a role that does not own these tables (noema_app), so the policies always apply. A person sees the tenants they
-- belong to, their own memberships, and — when they manage a tenant — that tenant's memberships. Nothing here is reachable
-- through PostgREST. Idempotent: safe to run again. Needs schema inst (001_platform.sql, or created here).
-- Since I1-AUTHZ the policies are generated from src/contracts/authz.ts into 090_policies.sql, which replaces the ones
-- written here (same names, same rules): apply 003_authz.sql and 090_policies.sql after this file.

create schema if not exists inst;
revoke all on schema inst from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on schema inst from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on schema inst from authenticated'; end if;
end $$;

create table if not exists inst.tenants (
  id          text primary key,
  kind        text not null check (kind in ('tutor', 'centre', 'school', 'university')),
  name        text not null check (length(name) between 1 and 120),
  country     text not null check (country ~ '^[A-Z]{2}$'),
  status      text not null default 'active' check (status in ('active', 'suspended')),
  enabled     boolean not null default true,
  max_members integer not null check (max_members > 0),
  structure   text not null check (structure in ('single', 'units')),
  created_by  text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  revision    integer not null default 1
);

create table if not exists inst.memberships (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  roles      text[] not null check (roles <@ array['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian']::text[] and cardinality(roles) > 0),
  status     text not null default 'active' check (status in ('active', 'invited', 'suspended', 'ended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, person_id)
);
create index if not exists memberships_person on inst.memberships (person_id, created_at desc);

-- the tenant each person works in now (iam.switch_membership)
create table if not exists inst.person_state (
  person_id     text primary key,
  active_tenant text references inst.tenants (id) on delete set null,
  updated_at    timestamptz not null default now()
);

-- who is asking (set by the API for its transaction); null when unset, so nothing is visible
create or replace function inst.current_person() returns text
  language sql stable as $$ select nullif(current_setting('noema.person', true), '') $$;

-- whether the person asking holds one of `roles` (null: any role) in an active membership of `tenant`. Security definer:
-- the policies below ask it without seeing memberships through their own policy (no recursion); it answers only for the
-- person asking.
-- (the parameters are named apart from the columns: in an SQL function a column wins over a parameter of its name)
create or replace function inst.person_holds(p_tenant text, p_roles text[] default null) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (
    select 1 from inst.memberships m
    where m.tenant_id = p_tenant and m.person_id = inst.current_person() and m.status = 'active'
      and (p_roles is null or m.roles && p_roles))
$$;

-- whether the tenant was created by the person asking and has no membership yet (the owner's first membership)
create or replace function inst.person_founds(p_tenant text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.tenants t where t.id = p_tenant and t.created_by = inst.current_person())
     and not exists (select 1 from inst.memberships m where m.tenant_id = p_tenant)
$$;
revoke all on function inst.person_holds(text, text[]), inst.person_founds(text) from public;

alter table inst.tenants enable row level security;
alter table inst.memberships enable row level security;
alter table inst.person_state enable row level security;

drop policy if exists tenants_read on inst.tenants;
create policy tenants_read on inst.tenants for select using (inst.person_holds(id) or (created_by = inst.current_person() and inst.person_founds(id)));
drop policy if exists tenants_create on inst.tenants;
create policy tenants_create on inst.tenants for insert with check (created_by = inst.current_person());
drop policy if exists tenants_change on inst.tenants;
create policy tenants_change on inst.tenants for update using (inst.person_holds(id, array['owner', 'admin'])) with check (inst.person_holds(id, array['owner', 'admin']));

drop policy if exists memberships_read on inst.memberships;
create policy memberships_read on inst.memberships for select
  using (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']));
drop policy if exists memberships_create on inst.memberships;
create policy memberships_create on inst.memberships for insert
  with check ((person_id = inst.current_person() and 'owner' = any (roles) and inst.person_founds(tenant_id))
              or inst.person_holds(tenant_id, array['owner', 'admin']));
drop policy if exists memberships_change on inst.memberships;
create policy memberships_change on inst.memberships for update
  using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

drop policy if exists person_state_own on inst.person_state;
create policy person_state_own on inst.person_state for all
  using (person_id = inst.current_person())
  with check (person_id = inst.current_person() and (active_tenant is null or inst.person_holds(active_tenant)));

-- the API's role (staging/production gitops create it): what it may do; row-level security decides which rows
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant usage on schema inst to noema_app';
    execute 'grant select, insert, update on inst.tenants, inst.memberships, inst.person_state to noema_app';
    execute 'grant execute on function inst.current_person(), inst.person_holds(text, text[]), inst.person_founds(text) to noema_app';
  end if;
end $$;
