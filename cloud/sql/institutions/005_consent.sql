-- noema-api: consents per purpose and text version, who is under the age of consent, requests to guardians, and the
-- tenant's DPA signatures (plan I1-CONS, docs/adr/023; GDPR art. 7, 8 and 28). The API's role (noema_app) owns no table,
-- so row-level security applies; the policies are generated into 090_policies.sql from src/contracts/authz.ts.
-- Idempotent: safe to run again. Needs 002_tenancy.sql and 003_authz.sql.

create table if not exists inst.consents (
  id           text primary key,
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  subject_id   text not null,
  purpose      text not null check (purpose in ('learning_data', 'ai_features', 'communications', 'media', 'research')),
  text_version text not null check (text_version ~ '^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  basis        text not null check (basis in ('self', 'guardian')),
  given_by     text not null,
  status       text not null default 'given' check (status in ('given', 'withdrawn')),
  given_at     bigint not null,
  withdrawn_by text,
  withdrawn_at bigint,
  check ((status = 'given') = (withdrawn_at is null))
);
create index if not exists consents_subject on inst.consents (tenant_id, subject_id, purpose, given_at);

create table if not exists inst.under_age (
  tenant_id text not null references inst.tenants (id) on delete cascade,
  person_id text not null,
  adult_on  date,
  marked_by text not null,
  marked_at bigint not null,
  primary key (tenant_id, person_id)
);

create table if not exists inst.guardian_requests (
  id           text primary key,
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  subject_id   text not null,
  guardian_id  text not null,
  purposes     text[] not null check (cardinality(purposes) > 0),
  requested_by text not null,
  requested_at bigint not null
);
create index if not exists guardian_requests_subject on inst.guardian_requests (tenant_id, subject_id);

create table if not exists inst.dpa_signatures (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  text_version text not null check (text_version ~ '^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  signed_by    text not null,
  signer_name  text not null check (length(signer_name) between 1 and 200),
  signer_role  text not null check (length(signer_role) between 1 and 200),
  signed_at    bigint not null,
  primary key (tenant_id, text_version)
);

-- the version of the data processing agreement in force (DPA_VERSION in src/contracts/consent.ts, docs/compliance/DPA.md):
-- a learner is admitted only once the tenant's owner signed it
create or replace function inst.dpa_version() returns text
  language sql immutable set search_path = inst, pg_temp as $$ select 'dpa@2026-12-23'::text $$;

-- is the learner's consent for a purpose in force (the newest for it is given)? A yes or no for any active member of the
-- tenant: the processing of an event asks it, and it tells nothing else about the learner (as allows() in memory)
create or replace function inst.consent_in_force(p_tenant text, p_subject text, p_purpose text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant) and coalesce((
    select c.status = 'given' from inst.consents c
     where c.tenant_id = p_tenant and c.subject_id = p_subject and c.purpose = p_purpose
     order by c.given_at desc, c.id desc limit 1), false)
$$;
revoke all on function inst.consent_in_force(text, text, text) from public;

-- is the person marked under the age of consent in the tenant? (the rule `marked` of the generated policies: a guardian
-- consents only for a marked learner; the day the mark lifts is checked by the API)
create or replace function inst.person_marked(p_tenant text, p_person text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.under_age u where u.tenant_id = p_tenant and u.person_id = p_person)
$$;
revoke all on function inst.person_marked(text, text) from public;

alter table inst.consents enable row level security;
alter table inst.under_age enable row level security;
alter table inst.guardian_requests enable row level security;
alter table inst.dpa_signatures enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- a withdrawal changes only the withdrawal columns: the consent's evidence (purpose, text, who, when) stays as given
    execute 'revoke update on inst.consents from noema_app';
    execute 'grant select, insert on inst.consents to noema_app';
    execute 'grant update (status, withdrawn_by, withdrawn_at) on inst.consents to noema_app';
    execute 'revoke update on inst.under_age from noema_app';
    execute 'grant select, insert, delete on inst.under_age to noema_app';
    execute 'grant update (adult_on, marked_by, marked_at) on inst.under_age to noema_app';
    execute 'grant select, insert on inst.guardian_requests, inst.dpa_signatures to noema_app';
    execute 'grant execute on function inst.consent_in_force(text, text, text), inst.person_marked(text, text) to noema_app';
  end if;
end $$;
