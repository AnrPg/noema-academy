-- noema-api: the enrolment lifecycle, applications and the waitlist, the student record (plan S1-ENR, docs/adr/077).
-- Extends 007's enrolments (a state, the unit it counts in, the application it came from, the enrolment it continues) and
-- adds intakes, applications, the history of changes, the record's parts and guardians. Every sensitive value is kept
-- sealed by the API (FieldCipher, AES-256-GCM): these tables hold no names, needs or reasons in clear. Row-level security
-- is generated from src/contracts/authz.ts into 090 (rule learnerMay = inst.person_may_for_learner). Runs after 042 and
-- before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 042.

-- ── enrolments: the lifecycle's columns ──────────────────────────────────────────────────────────────────────────────
-- an enrolment made by a change of section or a transfer comes from no invitation
alter table inst.enrolments alter column invitation_id drop not null;
alter table inst.enrolments add column if not exists state text not null default 'active';
alter table inst.enrolments add column if not exists unit_id text;
alter table inst.enrolments add column if not exists application_id text;
alter table inst.enrolments add column if not exists previous_id text;
alter table inst.enrolments add column if not exists suspended_until bigint;
alter table inst.enrolments add column if not exists revision integer not null default 1;
alter table inst.enrolments add column if not exists updated_at bigint;
-- an enrolment that ended before the lifecycle existed (its membership ended) was withdrawn
update inst.enrolments set state = 'withdrawn' where until_ms is not null and state = 'active';
update inst.enrolments set updated_at = coalesce(until_ms, from_ms) where updated_at is null;
alter table inst.enrolments drop constraint if exists enrolments_state_check;
alter table inst.enrolments add constraint enrolments_state_check
  check (state in ('active', 'suspended', 'withdrawn', 'graduated', 'transferred', 'moved', 'archived'));
-- a running enrolment (active, suspended) has no end; an ended one has
alter table inst.enrolments drop constraint if exists enrolments_running_check;
alter table inst.enrolments add constraint enrolments_running_check check ((state in ('active', 'suspended')) = (until_ms is null));
alter table inst.enrolments drop constraint if exists enrolments_revision_check;
alter table inst.enrolments add constraint enrolments_revision_check check (revision >= 1);
create index if not exists enrolments_unit_running on inst.enrolments (tenant_id, unit_id) where until_ms is null;

-- ── intakes: the places a class or a unit offers, and whether families may apply ──────────────────────────────────────
create table if not exists inst.intakes (
  id          text primary key check (id ~ '^in_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  unit_id     text,
  class_id    text,
  places      integer not null check (places between 0 and 10000),
  open        boolean not null default false,
  offer_days  integer not null check (offer_days between 1 and 60),
  updated_by  text not null,
  updated_at  bigint not null,
  revision    integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  check (unit_id is not null or class_id is not null)
);
create index if not exists intakes_tenant on inst.intakes (tenant_id, name);

-- ── applications ─────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.applications (
  id               text primary key check (id ~ '^ap_[A-Za-z0-9_-]{6,64}$'),
  tenant_id        text not null references inst.tenants (id) on delete cascade,
  intake_id        text not null,
  applicant_id     text not null,
  unit_id          text,
  class_id         text,
  status           text not null check (status in ('submitted', 'waitlisted', 'offered', 'enrolled', 'declined', 'lapsed')),
  details_sealed   text not null check (details_sealed like 'fe1.%'),
  submitted_at     bigint not null,
  waitlisted_at    bigint,
  decided_by       text,
  decided_at       bigint,
  decision_sealed  text check (decision_sealed is null or decision_sealed like 'fe1.%'),
  invitation_id    text references inst.invitations (id) on delete set null,
  offer_code       text,
  offer_expires_at bigint,
  learner_id       text,
  enrolment_id     text,
  updated_by       text not null,
  updated_at       bigint not null,
  revision         integer not null default 1 check (revision >= 1),
  foreign key (tenant_id, intake_id) references inst.intakes (tenant_id, id) on delete cascade,
  check ((status = 'waitlisted') <= (waitlisted_at is not null)),
  check ((status = 'offered') <= (invitation_id is not null and offer_code is not null))
);
create index if not exists applications_intake on inst.applications (tenant_id, intake_id, status, waitlisted_at);
create index if not exists applications_applicant on inst.applications (applicant_id);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists applications_settled on inst.applications ((coalesce(decided_at, updated_at))) where status in ('declined', 'lapsed');
create unique index if not exists applications_invitation on inst.applications (invitation_id) where invitation_id is not null;

-- ── the history of an enrolment ──────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.enrolment_changes (
  id                 text primary key check (id ~ '^ec_[A-Za-z0-9_-]{6,64}$'),
  tenant_id          text not null references inst.tenants (id) on delete cascade,
  enrolment_id       text not null references inst.enrolments (id) on delete cascade,
  person_id          text not null,
  action             text not null check (action in ('enrol', 'suspend', 'resume', 'withdraw', 'graduate', 'transfer', 'change_section', 'archive')),
  from_state         text,
  to_state           text not null,
  from_class_id      text,
  to_class_id        text,
  next_enrolment_id  text,
  unit_id            text,
  destination        text check (destination is null or char_length(destination) between 1 and 200),
  reason_sealed      text not null check (reason_sealed like 'fe1.%'),
  changed_by         text not null,
  changed_at         bigint not null
);
create index if not exists enrolment_changes_person on inst.enrolment_changes (tenant_id, person_id, changed_at);

-- ── the student record: its parts, each with its own readers ─────────────────────────────────────────────────────────
create table if not exists inst.student_records (
  tenant_id      text not null references inst.tenants (id) on delete cascade,
  person_id      text not null,
  details_sealed text not null check (details_sealed like 'fe1.%'),
  updated_by     text not null,
  updated_at     bigint not null,
  revision       integer not null default 1 check (revision >= 1),
  primary key (tenant_id, person_id)
);
create table if not exists inst.accommodations (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  sealed     text not null check (sealed like 'fe1.%'),
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  primary key (tenant_id, person_id)
);
create table if not exists inst.individual_plans (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  sealed     text not null check (sealed like 'fe1.%'),
  audience   text not null default 'support' check (audience in ('support', 'teachers')),
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  primary key (tenant_id, person_id)
);
create table if not exists inst.guardian_links (
  id             text primary key check (id ~ '^gl_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null references inst.tenants (id) on delete cascade,
  learner_id     text not null,
  guardian_id    text,
  relationship   text not null check (relationship in ('parent', 'legal_guardian', 'carer', 'grandparent', 'sibling', 'other')),
  responsibility boolean not null default true,
  receives_reports boolean not null default true,
  emergency      boolean not null default false,
  priority       smallint not null default 1 check (priority between 1 and 9),
  contact_sealed text not null check (contact_sealed like 'fe1.%'),
  linked_by      text not null,
  linked_at      bigint not null,
  revision       integer not null default 1 check (revision >= 1),
  check (guardian_id is null or guardian_id <> learner_id)
);
create index if not exists guardian_links_learner on inst.guardian_links (tenant_id, learner_id);
create unique index if not exists guardian_links_member on inst.guardian_links (tenant_id, learner_id, guardian_id) where guardian_id is not null;

-- ── the unit an enrolment, an intake or an application counts in: its class's unit, else its own ────────────────────
create or replace function inst.class_unit_fill() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.class_id is not null then
    new.unit_id := coalesce((select u.id from inst.org_units u where u.tenant_id = new.tenant_id and u.class_id = new.class_id),
                            new.unit_id);
  end if;
  return new;
end $$;
revoke all on function inst.class_unit_fill() from public;
drop trigger if exists intakes_unit on inst.intakes;
create trigger intakes_unit before insert or update of class_id on inst.intakes for each row execute function inst.class_unit_fill();
drop trigger if exists applications_unit on inst.applications;
create trigger applications_unit before insert or update of class_id on inst.applications for each row execute function inst.class_unit_fill();

-- an enrolment: its class's unit; one that comes from an offered place (its application's invitation) also names the
-- application and, without a class, counts in the application's unit
create or replace function inst.enrolment_fill() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare a inst.applications;
begin
  if tg_op = 'INSERT' and new.invitation_id is not null then
    select * into a from inst.applications where invitation_id = new.invitation_id and status = 'offered';
    if found then
      new.application_id := a.id;
      new.unit_id := coalesce(new.unit_id, a.unit_id);
    end if;
  end if;
  if new.class_id is not null then
    new.unit_id := coalesce((select u.id from inst.org_units u where u.tenant_id = new.tenant_id and u.class_id = new.class_id),
                            new.unit_id);
  end if;
  new.updated_at := coalesce(new.updated_at, new.from_ms);
  return new;
end $$;
revoke all on function inst.enrolment_fill() from public;
drop trigger if exists enrolments_fill on inst.enrolments;
create trigger enrolments_fill before insert or update of class_id on inst.enrolments for each row execute function inst.enrolment_fill();

-- the family accepted the offer: the application is enrolled, and the enrolment starts its history
create or replace function inst.enrolment_from_offer() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.application_id is not null then
    update inst.applications set status = 'enrolled', learner_id = new.person_id, enrolment_id = new.id,
                                 updated_at = new.from_ms, revision = revision + 1
     where id = new.application_id and status = 'offered';
  end if;
  return new;
end $$;
revoke all on function inst.enrolment_from_offer() from public;
drop trigger if exists enrolments_offer on inst.enrolments;
create trigger enrolments_offer after insert on inst.enrolments for each row execute function inst.enrolment_from_offer();

-- a class placed in the tree later: what names it counts in its unit from then on
create or replace function inst.class_unit_placed() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.class_id is not null then
    update inst.enrolments set unit_id = new.id where tenant_id = new.tenant_id and class_id = new.class_id and unit_id is distinct from new.id;
    update inst.intakes set unit_id = new.id where tenant_id = new.tenant_id and class_id = new.class_id and unit_id is distinct from new.id;
    update inst.applications set unit_id = new.id where tenant_id = new.tenant_id and class_id = new.class_id and unit_id is distinct from new.id;
  end if;
  return new;
end $$;
revoke all on function inst.class_unit_placed() from public;
drop trigger if exists org_units_class_placed on inst.org_units;
create trigger org_units_class_placed after insert or update of class_id on inst.org_units for each row execute function inst.class_unit_placed();

-- ── who may act towards a learner (rule learnerMay) ──────────────────────────────────────────────────────────────────
-- a manager of the tenant; or a role given in a unit above one of the learner's running enrolments allows the action;
-- with p_teachers also a teacher of a class the learner is in now
create or replace function inst.person_may_for_learner(p_tenant text, p_learner text, p_action text, p_teachers boolean)
  returns boolean
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if p_learner is null or not inst.person_holds(p_tenant) then return false; end if;
  if inst.person_holds(p_tenant, array['owner', 'admin']) then return true; end if;
  return exists (
    select 1 from inst.enrolments e
     where e.tenant_id = p_tenant and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null
       and ((e.unit_id is not null and inst.person_may_in_unit(p_tenant, e.unit_id, p_action))
            or (p_teachers and e.class_id is not null and inst.person_in_class(p_tenant, e.class_id, true))));
end $$;
revoke all on function inst.person_may_for_learner(text, text, text, boolean) from public;

-- the classes and units a learner is enrolled in now (ids only; any member may ask)
create or replace function inst.learner_places(p_tenant text, p_learner text) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select case when not inst.person_holds(p_tenant) then jsonb_build_object('classIds', '[]'::jsonb, 'unitIds', '[]'::jsonb) else
    jsonb_build_object(
      'classIds', coalesce((select jsonb_agg(distinct e.class_id) from inst.enrolments e where e.tenant_id = p_tenant
                              and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null and e.class_id is not null), '[]'::jsonb),
      'unitIds', coalesce((select jsonb_agg(distinct e.unit_id) from inst.enrolments e where e.tenant_id = p_tenant
                             and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null and e.unit_id is not null), '[]'::jsonb))
  end
$$;
revoke all on function inst.learner_places(text, text) from public;

-- the places an intake has taken: running learner enrolments in its class (or, for a unit, in the unit and below it)
-- and offers still open. A count only, for any member (whoever decides may not see every enrolment it counts)
create or replace function inst.intake_taken(p_tenant text, p_intake text, p_now bigint) returns integer
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare i inst.intakes; n integer;
begin
  if not inst.person_holds(p_tenant) then return 0; end if;
  select * into i from inst.intakes where tenant_id = p_tenant and id = p_intake;
  if not found then return 0; end if;
  if i.class_id is not null then
    select count(*) into n from inst.enrolments e
     where e.tenant_id = p_tenant and e.class_id = i.class_id and e.role = 'learner' and e.until_ms is null;
  else
    select count(*) into n from inst.enrolments e
     where e.tenant_id = p_tenant and e.role = 'learner' and e.until_ms is null
       and e.unit_id in (select x.descendant_id from inst.org_unit_paths x where x.tenant_id = p_tenant and x.ancestor_id = i.unit_id);
  end if;
  return n + (select count(*) from inst.applications a where a.tenant_id = p_tenant and a.intake_id = p_intake
                and a.status = 'offered' and (a.offer_expires_at is null or a.offer_expires_at > p_now))::integer;
end $$;
revoke all on function inst.intake_taken(text, text, bigint) from public;

-- a family applies: anyone signed in, to an open intake of an active tenant whose switch `enrolment` is on (they are not
-- a member yet)
create or replace function inst.submit_application(p_id text, p_tenant text, p_intake text, p_details text, p_at bigint)
  returns text
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_person text := inst.current_person();
  i inst.intakes;
  t inst.tenants;
begin
  if v_person is null then return 'closed'; end if;
  select * into i from inst.intakes where tenant_id = p_tenant and id = p_intake;
  select * into t from inst.tenants where id = p_tenant;
  if i.id is null or t.id is null or not i.open or t.status <> 'active' or not t.enabled then return 'closed'; end if;
  -- the tenant's switch `enrolment` off (or the platform's): families cannot apply (the family cannot read the switch)
  if exists (select 1 from inst.feature_switches f where f.tenant_id = p_tenant and f.feature = 'enrolment' and not f.enabled)
     or exists (select 1 from inst.platform_settings p where p.key = 'enrolment.enabled' and p.value = 'false'::jsonb) then
    return 'closed';
  end if;
  insert into inst.applications (id, tenant_id, intake_id, applicant_id, unit_id, class_id, status, details_sealed,
                                 submitted_at, updated_by, updated_at)
    values (p_id, p_tenant, p_intake, v_person, i.unit_id, i.class_id, 'submitted', p_details, p_at, v_person, p_at);
  return 'ok';
end $$;
revoke all on function inst.submit_application(text, text, text, text, bigint) from public;

-- ── an enrolment ended by anything but the lifecycle (031's inst.end_membership: the end of a membership) ends as
-- withdrawn, at a new revision, so its state always says whether it runs (enrolments_running_check)
create or replace function inst.enrolment_ended_state() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if old.until_ms is null and new.until_ms is not null and new.state = old.state and new.state in ('active', 'suspended') then
    new.state := 'withdrawn';
    new.suspended_until := null;
    new.updated_at := new.until_ms;
    if new.revision = old.revision then new.revision := old.revision + 1; end if;
  end if;
  return new;
end $$;
revoke all on function inst.enrolment_ended_state() from public;
drop trigger if exists enrolments_ended_state on inst.enrolments;
create trigger enrolments_ended_state before update of until_ms on inst.enrolments for each row execute function inst.enrolment_ended_state();

-- ── the feature switch `enrolment` (039), added to what the switches accept now (the others' features stay) ─────────
do $$
declare
  vals text[];
begin
  vals := array(select distinct x from unnest(array(
            select m[1] from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
             where c.conrelid = 'inst.feature_switches'::regclass and c.conname = 'feature_switches_feature_check') || array['enrolment']::text[]) as x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;

-- ── the unit actions enrolment.manage and record.support (docs/adr/075's list grows by two): a tenant's own role may
-- allow them; the check is rebuilt from what it allows now, so another file's actions stay
do $$
declare
  vals text[];
begin
  vals := array(select distinct x from unnest(array(
            select m[1] from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
             where c.conrelid = 'inst.role_definitions'::regclass and c.conname = 'role_definitions_actions_check')
            || array['enrolment.manage', 'record.support']::text[]) as x);
  execute 'alter table inst.role_definitions drop constraint if exists role_definitions_actions_check';
  execute format('alter table inst.role_definitions add constraint role_definitions_actions_check check (cardinality(actions) between 1 and %s and actions <@ array[%s]::text[])',
                 cardinality(vals), (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;

-- ── nobody writes in their own name while their data in the tenant is being erased (042's trigger) ──────────────────
do $$
declare
  t record;
begin
  for t in select * from (values ('intakes', 'updated_by'), ('enrolment_changes', 'changed_by'), ('student_records', 'updated_by'),
                                  ('accommodations', 'updated_by'), ('individual_plans', 'updated_by'),
                                  ('guardian_links', 'linked_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

alter table inst.intakes enable row level security;
alter table inst.applications enable row level security;
alter table inst.enrolment_changes enable row level security;
alter table inst.student_records enable row level security;
alter table inst.accommodations enable row level security;
alter table inst.individual_plans enable row level security;
alter table inst.guardian_links enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- an enrolment changes only in its state; the lifecycle inserts the enrolment that continues one
    execute 'grant insert (id, tenant_id, person_id, invitation_id, role, class_id, from_ms, until_ms, state, unit_id, application_id, previous_id, suspended_until, revision, updated_at) on inst.enrolments to noema_app';
    execute 'grant update (until_ms, state, suspended_until, revision, updated_at) on inst.enrolments to noema_app';
    execute 'grant select, insert, update on inst.intakes to noema_app';
    -- an application is made only through inst.submit_application; a decision changes its status and offer
    execute 'grant select on inst.applications to noema_app';
    execute 'grant update (status, waitlisted_at, decided_by, decided_at, decision_sealed, invitation_id, offer_code, offer_expires_at, updated_by, updated_at, revision) on inst.applications to noema_app';
    execute 'grant select, insert on inst.enrolment_changes to noema_app';
    execute 'grant select, insert, update on inst.student_records, inst.accommodations, inst.individual_plans, inst.guardian_links to noema_app';
    execute 'grant execute on function inst.person_may_for_learner(text, text, text, boolean), inst.learner_places(text, text), inst.intake_taken(text, text, bigint), inst.submit_application(text, text, text, text, bigint) to noema_app';
  end if;
end $$;
