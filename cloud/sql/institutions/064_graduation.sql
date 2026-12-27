-- noema-api: graduation rules, the degree audit's versions, what-if scenarios and transcripts (plan U1-GRAD,
-- docs/adr/101, 102). A programme's rule is a tree kept as data (its draft is edited with a revision); publishing freezes
-- the draft as a numbered version for the intakes from a year on, with the evaluator that reads it. A learner keeps a few
-- what-if scenarios; a transcript is a signed snapshot of their record. Versions and transcripts are never changed or
-- deleted by the app (only its revocation's columns may be updated, once; the erasure of a person, 006, revokes it and
-- empties it, keeping its place in the status list). The audit
-- and what-if are computed, never stored. Row-level security is generated from src/contracts/authz.ts into 090. Runs
-- after 060 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 060.

-- ── a programme's rule and its draft ─────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.grad_rules (
  id           text primary key check (id ~ '^rl_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  programme_id text not null,
  -- the programme's unit (inst.grad_rule_unit), for the row rules
  unit_id      text,
  name         text not null check (char_length(name) between 1 and 200),
  -- the tree (checked by the API: src/features/credentials/domain/rules/tree.ts)
  draft        jsonb not null check (jsonb_typeof(draft) = 'object' and pg_column_size(draft) <= 262144),
  updated_by   text not null,
  updated_at   bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  unique (tenant_id, programme_id),
  foreign key (tenant_id, programme_id) references inst.programmes (tenant_id, id) on delete cascade
);

-- a version: frozen, one number and one intake year each per rule
create table if not exists inst.grad_rule_versions (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  rule_id      text not null,
  unit_id      text,
  version      integer not null check (version >= 1),
  intake_year  integer not null check (intake_year between 1950 and 2200),
  evaluator    integer not null check (evaluator >= 1),
  tree         jsonb not null check (jsonb_typeof(tree) = 'object' and pg_column_size(tree) <= 262144),
  digest       text not null check (digest ~ '^[0-9a-f]{64}$'),
  note         text not null default '' check (char_length(note) <= 500),
  published_by text not null,
  published_at bigint not null,
  primary key (tenant_id, rule_id, version),
  unique (tenant_id, rule_id, intake_year),
  foreign key (tenant_id, rule_id) references inst.grad_rules (tenant_id, id) on delete cascade
);

create or replace function inst.grad_rule_unit() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if tg_table_name = 'grad_rules' then
    new.unit_id := (select p.unit_id from inst.programmes p where p.tenant_id = new.tenant_id and p.id = new.programme_id);
  else
    new.unit_id := (select r.unit_id from inst.grad_rules r where r.tenant_id = new.tenant_id and r.id = new.rule_id);
  end if;
  return new;
end $$;
revoke all on function inst.grad_rule_unit() from public;
drop trigger if exists grad_rules_unit on inst.grad_rules;
create trigger grad_rules_unit before insert or update of programme_id on inst.grad_rules
  for each row execute function inst.grad_rule_unit();
drop trigger if exists grad_rule_versions_unit on inst.grad_rule_versions;
create trigger grad_rule_versions_unit before insert on inst.grad_rule_versions
  for each row execute function inst.grad_rule_unit();

-- ── a learner's what-if scenarios ────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.what_if_scenarios (
  id         text primary key check (id ~ '^ws_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  name       text not null check (char_length(name) between 1 and 120),
  -- { programmeId?, addProgrammes?, removeProgrammes?, planned?, grades? } (checked by the API)
  changes    jsonb not null check (jsonb_typeof(changes) = 'object' and pg_column_size(changes) <= 65536),
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  unique (tenant_id, id)
);
create index if not exists what_if_scenarios_person on inst.what_if_scenarios (tenant_id, person_id);

-- ── issued transcripts: a signed snapshot of the record, never changed ───────────────────────────────────────────────
create table if not exists inst.transcripts (
  id           text primary key check (id ~ '^tr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  person_id    text not null,
  programme_id text not null,
  -- the programme's unit (inst.transcript_unit), for the row rules
  unit_id      text,
  snapshot     jsonb not null check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) <= 1048576),
  digest       text not null check (digest ~ '^[0-9a-f]{64}$'),
  sig_alg      text not null check (sig_alg = 'EdDSA'),
  sig_kid      text not null check (char_length(sig_kid) between 1 and 64),
  sig_value    text not null check (sig_value ~ '^[A-Za-z0-9_-]{1,200}$'),
  pdf_digest   text not null check (pdf_digest ~ '^[0-9a-f]{64}$'),
  issued_by    text not null,
  issued_at    bigint not null,
  unique (tenant_id, id),
  foreign key (tenant_id, programme_id) references inst.programmes (tenant_id, id)
);
create index if not exists transcripts_person on inst.transcripts (tenant_id, person_id, issued_at desc);
create index if not exists transcripts_programme on inst.transcripts (tenant_id, programme_id, issued_at desc);

-- its place in the institution's Bitstring Status List, given with the credentials' (066: inst.cred_take_place), and its
-- revocation, once; a transcript replaced by a later one names it (phase-5 review S1-09). Added to the table, never inside
-- its create, so a database that has the first 064 gains them (phase-5 review 2 S1-R2-01; ADR 014 §Migrations); the
-- places of the transcripts issued before are given, and the two columns made not null, by 066 (its fill after inst.status_place_pick)
alter table inst.transcripts
  add column if not exists status_list   integer check (status_list >= 1),
  add column if not exists status_index  integer check (status_index between 0 and 131071),
  add column if not exists revoked_at    bigint,
  add column if not exists revoked_by    text,
  add column if not exists revoke_reason text check (revoke_reason is null or revoke_reason in ('issued_in_error', 'misconduct', 'replaced', 'withdrawn', 'other')),
  add column if not exists revoke_note   text not null default '' check (char_length(revoke_note) <= 500),
  add column if not exists superseded_by text check (superseded_by is null or superseded_by ~ '^tr_[A-Za-z0-9_-]{6,64}$');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'inst.transcripts'::regclass and conname = 'transcripts_status_place_key') then
    alter table inst.transcripts add constraint transcripts_status_place_key unique (tenant_id, status_list, status_index);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'inst.transcripts'::regclass and conname = 'transcripts_revoked_reason_check') then
    alter table inst.transcripts add constraint transcripts_revoked_reason_check check ((revoked_at is null) = (revoke_reason is null));
  end if;
end $$;

create or replace function inst.transcript_unit() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  new.unit_id := (select p.unit_id from inst.programmes p where p.tenant_id = new.tenant_id and p.id = new.programme_id);
  return new;
end $$;
revoke all on function inst.transcript_unit() from public;
drop trigger if exists transcripts_unit on inst.transcripts;
create trigger transcripts_unit before insert on inst.transcripts for each row execute function inst.transcript_unit();

-- a transcript changes only by its revocation, once (the grants below: the revocation's columns only); the erasure of
-- its learner (006, as the owner) is the one other change
create or replace function inst.transcript_frozen() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user::text = 'noema_app' and old.revoked_at is not null then
    raise exception 'transcripts: revoked already' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists transcripts_frozen on inst.transcripts;
create trigger transcripts_frozen before update on inst.transcripts for each row execute function inst.transcript_frozen();

-- a learner's grade entries in the classes named, for their record (a transcript, a degree audit): the learner, their
-- guardian and the office, its staff included (src/contracts/authz.ts RECORD_GRADE_READERS, TRANSCRIPT_OFFICE; ADR 102
-- "The office's staff issue"): the office issues transcripts though its staff read no gradebook (grade_entries' rule)
create or replace function inst.record_grades(p_tenant text, p_learner text, p_classes text[]) returns setof jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select jsonb_build_object('id', g.id, 'tenant_id', g.tenant_id, 'class_id', g.class_id, 'learner_id', g.learner_id,
           'category', g.category, 'score', g.score, 'raw', g.raw, 'outcomes', g.outcomes, 'assignment_id', g.assignment_id,
           'taken_at', g.taken_at, 'replaces', g.replaces, 'reason', g.reason, 'recorded_by', g.recorded_by,
           'recorded_at', g.recorded_at)
    from inst.grade_entries g
   where g.tenant_id = p_tenant and g.learner_id = p_learner and g.class_id = any (p_classes)
     and (p_learner = inst.current_person()
          or inst.person_holds(p_tenant, array['owner', 'admin', 'staff'])
          or inst.person_related(p_tenant, 'guardian_of', p_learner))
   order by g.class_id, g.taken_at, g.recorded_at, g.id
$$;
revoke all on function inst.record_grades(text, text, text[]) from public;

-- ── the switch `graduation` (039), added to what the switches accept now ─────────────────────────────────────────────
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['graduation']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

alter table inst.grad_rules enable row level security;
alter table inst.grad_rule_versions enable row level security;
alter table inst.what_if_scenarios enable row level security;
alter table inst.transcripts enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.grad_rules to noema_app';
    execute 'grant select, insert, update, delete on inst.what_if_scenarios to noema_app';
    execute 'grant select, insert on inst.grad_rule_versions, inst.transcripts to noema_app';
    execute 'grant update (revoked_at, revoked_by, revoke_reason, revoke_note, superseded_by) on inst.transcripts to noema_app';
    execute 'grant execute on function inst.record_grades(text, text, text[]) to noema_app';
  end if;
end $$;
