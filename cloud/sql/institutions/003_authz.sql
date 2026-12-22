-- noema-api: relations between people, service principals and their grants (plan I1-AUTHZ, docs/adr/015).
-- The row-level security of these tables, and of the tenancy tables, is GENERATED from src/contracts/authz.ts into
-- 090_policies.sql: apply that file after this one. Idempotent: safe to run again. Needs 002_tenancy.sql.

-- subject —relation→ object inside a tenant (ReBAC): teacher_of (a teacher and a learner), guardian_of (a guardian and a
-- learner), co_teacher (a teacher who works with another teacher and sees that teacher's learners)
create table if not exists inst.relations (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  subject_id text not null,
  relation   text not null check (relation in ('teacher_of', 'guardian_of', 'co_teacher')),
  object_id  text not null check (object_id <> subject_id),
  created_by text not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, subject_id, relation, object_id)
);
create index if not exists relations_object on inst.relations (tenant_id, object_id, relation);

-- an identity of the tenant's own (a scheduled job, an agent of the institution) that works without a person signed in;
-- a sponsor answers for it, and it may do only what its grants say, until it expires or is disabled
create table if not exists inst.service_principals (
  id         text primary key check (id ~ '^sp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  name       text not null check (length(name) between 1 and 120),
  sponsor_id text not null,
  status     text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  revision   integer not null default 1,
  unique (tenant_id, id)
);

create table if not exists inst.grants (
  id           text primary key check (id ~ '^gr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  principal_id text not null,
  actions      text[] not null check (cardinality(actions) > 0),
  issued_by    text not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz,
  revoked_at   timestamptz,
  -- a grant belongs to the tenant of its principal (never one tenant's grant for another's principal)
  foreign key (tenant_id, principal_id) references inst.service_principals (tenant_id, id) on delete cascade
);
create index if not exists grants_principal on inst.grants (principal_id);

-- whether the person asking (with an active membership in the tenant) stands in `p_relation` to `p_object`
create or replace function inst.person_related(p_tenant text, p_relation text, p_object text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant) and exists (
    select 1 from inst.relations r
    where r.tenant_id = p_tenant and r.subject_id = inst.current_person() and r.relation = p_relation and r.object_id = p_object)
$$;
revoke all on function inst.person_related(text, text, text) from public;

alter table inst.relations enable row level security;
alter table inst.service_principals enable row level security;
alter table inst.grants enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, delete on inst.relations to noema_app';
    execute 'grant select, insert, update on inst.service_principals, inst.grants to noema_app';
    execute 'grant execute on function inst.person_related(text, text, text) to noema_app';
  end if;
end $$;
