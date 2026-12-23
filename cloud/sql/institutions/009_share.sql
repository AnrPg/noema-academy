-- noema-api: the share contract per enrolment and the events it lets through (plan E1-SHARE, docs/adr/018). The API's
-- role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql). A contract
-- changes only its status columns; a shared event is never changed, and retention (006) removes it. Idempotent: safe to
-- run again. Needs 002 to 008.

create table if not exists inst.share_contracts (
  id            text primary key check (id ~ '^sc_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  enrolment_id  text not null,
  person_id     text not null,
  class_id      text,
  subjects      text[] not null check (cardinality(subjects) between 1 and 50),
  types         text[] not null check (cardinality(types) between 1 and 40),
  detail        text not null check (detail in ('raw', 'aggregate')),
  from_ms       bigint not null,
  until_ms      bigint check (until_ms is null or until_ms > from_ms),
  status        text not null default 'proposed' check (status in ('proposed', 'accepted', 'declined', 'ended')),
  proposed_by   text not null,
  proposed_at   bigint not null,
  accepted_at   bigint,
  ended_by      text,
  ended_at      bigint,
  check (status <> 'accepted' or (accepted_at is not null and ended_at is null)),
  check ((status in ('declined', 'ended')) = (ended_at is not null)),
  -- the key a shared event names its contract by: the contract, its tenant and its learner always go together
  unique (id, tenant_id, person_id)
);
-- a contract names its enrolment with the enrolment's tenant and learner
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'enrolments_id_tenant_person_key') then
    alter table inst.enrolments add constraint enrolments_id_tenant_person_key unique (id, tenant_id, person_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'share_contracts_enrolment_fkey') then
    alter table inst.share_contracts add constraint share_contracts_enrolment_fkey foreign key (enrolment_id, tenant_id, person_id)
      references inst.enrolments (id, tenant_id, person_id) on delete cascade;
  end if;
end $$;
create index if not exists share_contracts_enrolment on inst.share_contracts (tenant_id, enrolment_id);
create index if not exists share_contracts_person on inst.share_contracts (tenant_id, person_id);

create table if not exists inst.shared_events (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  contract_id  text not null,
  enrolment_id text not null,
  person_id    text not null,
  class_id     text,
  event_id     text not null check (char_length(event_id) between 1 and 200),
  type         text not null,
  subject      text,
  item         text,
  day          text not null check (day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  hlc          text not null,
  detail       text not null check (detail in ('raw', 'aggregate')),
  data         jsonb not null default '{}' check (jsonb_typeof(data) = 'object'),
  received_at  bigint not null,
  -- the same event sent twice is kept once
  primary key (contract_id, event_id),
  foreign key (contract_id, tenant_id, person_id) references inst.share_contracts (id, tenant_id, person_id) on delete cascade
);
create index if not exists shared_events_person on inst.shared_events (tenant_id, person_id, hlc);
create index if not exists shared_events_class on inst.shared_events (tenant_id, class_id, hlc);

alter table inst.share_contracts enable row level security;
alter table inst.shared_events enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- a proposal sets the terms once; afterwards only the status columns change
    execute 'revoke insert, update on inst.share_contracts from noema_app';
    execute 'grant select on inst.share_contracts to noema_app';
    execute 'grant insert (id, tenant_id, enrolment_id, person_id, class_id, subjects, types, detail, from_ms, until_ms, status, proposed_by, proposed_at) on inst.share_contracts to noema_app';
    execute 'grant update (status, accepted_at, ended_by, ended_at) on inst.share_contracts to noema_app';
    execute 'grant select, insert on inst.shared_events to noema_app';
  end if;
end $$;
