-- noema-api: the audit log with a hash chain per tenant, and the oversight queue (plan X1-AUD, docs/adr/023, 024).
-- The log is append-only: the API's role (noema_app) may only read it (row-level security: a tenant's managers) and
-- append through inst.audit_append, which numbers the entry, names the person asking as its actor and chains it to the
-- one before. Nobody updates or deletes an entry; tampering by the owner shows in audit.verify_chain. The policies are
-- generated into 090_policies.sql. Idempotent: safe to run again. Needs 002_tenancy.sql.

create table if not exists inst.audit_log (
  tenant_id      text not null,
  seq            bigint not null check (seq > 0),
  at_ms          bigint not null,
  actor_id       text not null,
  actor_kind     text not null check (actor_kind in ('person', 'service')),
  action         text not null,
  target         text,
  outcome        text not null check (outcome in ('ok', 'failed', 'denied', 'queued')),
  reasons        text[] not null default '{}',
  correlation_id text,
  prev_hash      text not null check (prev_hash ~ '^[0-9a-f]{64}$'),
  hash           text not null check (hash ~ '^[0-9a-f]{64}$'),
  primary key (tenant_id, seq)
);

-- append one entry at the end of the tenant's chain; null when nothing is written (no such tenant, or the person is not
-- an active member and the entry is not a refusal). The text hashed is the one of canonicalEntry() in src/contracts/audit.ts.
-- the text an entry's hash covers, as canonicalEntry() in src/contracts/audit.ts: each field as <UTF-8 byte length>:<text>,
-- a missing one as '-', the reasons as <count>[…] (so ['a,b'] and ['a','b'], or null and '', never give the same text)
create or replace function inst.audit_field(p_v text) returns text
  language sql immutable as $$ select case when p_v is null then '-' else octet_length(p_v)::text || ':' || p_v end $$;
create or replace function inst.audit_canonical(p_prev text, p_tenant text, p_seq bigint, p_at bigint, p_actor text, p_kind text,
                                                p_action text, p_target text, p_outcome text, p_reasons text[], p_correlation text)
  returns text language sql immutable set search_path = inst, pg_temp as $$
  select inst.audit_field(p_prev) || inst.audit_field(p_tenant) || inst.audit_field(p_seq::text) || inst.audit_field(p_at::text)
      || inst.audit_field(p_actor) || inst.audit_field(p_kind) || inst.audit_field(p_action) || inst.audit_field(p_target)
      || inst.audit_field(p_outcome)
      || coalesce(cardinality(p_reasons), 0)::text || '[' || coalesce((select string_agg(inst.audit_field(r), '' order by o)
                                                                         from unnest(p_reasons) with ordinality u(r, o)), '') || ']'
      || inst.audit_field(p_correlation)
$$;

create or replace function inst.audit_append(p_tenant text, p_action text, p_target text, p_outcome text, p_reasons text[],
                                             p_correlation text, p_at bigint) returns setof inst.audit_log
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_person text := inst.current_person();
  v_seq    bigint;
  v_prev   text;
  v_hash   text;
begin
  if v_person is null or not exists (select 1 from inst.tenants where id = p_tenant) then return; end if;
  if p_outcome <> 'denied' and not inst.person_holds(p_tenant) then return; end if;
  -- one appender per tenant at a time, so the chain has no forks
  perform pg_advisory_xact_lock(hashtextextended('inst.audit_log:' || p_tenant, 0));
  select l.seq, l.hash into v_seq, v_prev from inst.audit_log l where l.tenant_id = p_tenant order by l.seq desc limit 1;
  v_seq := coalesce(v_seq, 0) + 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_hash := encode(sha256(convert_to(inst.audit_canonical(v_prev, p_tenant, v_seq, p_at, v_person, 'person', p_action, p_target,
              p_outcome, coalesce(p_reasons, '{}'), p_correlation), 'UTF8')), 'hex');
  return query insert into inst.audit_log (tenant_id, seq, at_ms, actor_id, actor_kind, action, target, outcome, reasons, correlation_id, prev_hash, hash)
    values (p_tenant, v_seq, p_at, v_person, 'person', p_action, p_target, p_outcome, coalesce(p_reasons, '{}'), p_correlation, v_prev, v_hash)
    returning *;
end $$;
revoke all on function inst.audit_append(text, text, text, text, text[], text, bigint) from public;

-- calls that wait for a person (approve) and results that wait to be seen (review)
create table if not exists inst.oversight_items (
  id           text primary key,
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  kind         text not null check (kind in ('approve', 'review')),
  operation    text not null,
  input_hash   text not null check (input_hash ~ '^[0-9a-f]{64}$'),
  requested_by text not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'used')),
  decided_by   text,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  -- review: the result a person looks at (the run's correlation id)
  result_ref   text
);
create index if not exists oversight_items_open on inst.oversight_items (tenant_id, status, created_at);
-- one open approval per call (tenant, requester, operation, input)
create unique index if not exists oversight_items_one_open on inst.oversight_items (tenant_id, requested_by, operation, input_hash)
  where kind = 'approve' and status in ('pending', 'approved');

-- the requester uses their approved item once (managers decide through the generated policies)
create or replace function inst.oversight_use(p_id text) returns boolean
  language sql security definer set search_path = inst, pg_temp as $$
  with u as (update inst.oversight_items set status = 'used'
              where id = p_id and requested_by = inst.current_person() and status = 'approved' returning 1)
  select exists (select 1 from u)
$$;
revoke all on function inst.oversight_use(text) from public;

alter table inst.audit_log enable row level security;
alter table inst.oversight_items enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select on inst.audit_log to noema_app';
    execute 'revoke insert, update, delete, truncate on inst.audit_log from noema_app';
    execute 'grant select, insert, update on inst.oversight_items to noema_app';
    execute 'grant execute on function inst.audit_append(text, text, text, text, text[], text, bigint), inst.oversight_use(text) to noema_app';
  end if;
end $$;
