-- noema-api: programmes, courses with their ECTS credits, sections and course registration (plan U1-PROG,
-- docs/adr/093), and the CASE identifiers of imported outcome frameworks (docs/adr/094). A section is a class of the
-- tenant offered as a section of a course; its seats are an intake of S1-ENR (043) and registering is an enrolment of
-- inst.enrolments in its class, so the waitlist, the history and the record stay S1-ENR's. A learner registers, waits for
-- a seat and drops through this file's functions (security definer), which lock the section's row and count its seats
-- under the lock: two learners for the last seat never both get it. Row-level security is generated from
-- src/contracts/authz.ts into 090. Runs after 055 and before 090_policies.sql. Idempotent: safe to run again.
-- Needs 002 to 055.

-- ── the course catalogue ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.courses (
  id            text primary key check (id ~ '^co_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  code          text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$'),
  title         text not null check (char_length(title) between 1 and 200),
  -- ECTS in halves, 0.5 to 60
  ects          numeric(4, 1) not null check (ects between 0.5 and 60 and ects * 2 = trunc(ects * 2)),
  prerequisites text[] not null default '{}' check (cardinality(prerequisites) <= 20),
  unit_id       text,
  status        text not null default 'active' check (status in ('active', 'retired')),
  updated_by    text not null,
  updated_at    bigint not null,
  revision      integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  unique (tenant_id, code),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id)
);

-- ── programmes of study ──────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.programmes (
  id            text primary key check (id ~ '^pg_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  code          text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$'),
  name          text not null check (char_length(name) between 1 and 200),
  unit_id       text,
  ects          numeric(5, 1) not null check (ects between 1 and 720 and ects * 2 = trunc(ects * 2)),
  max_term_ects numeric(4, 1) not null check (max_term_ects between 1 and 90 and max_term_ects * 2 = trunc(max_term_ects * 2)),
  -- [{ courseId, kind: compulsory | elective }], each course once (the API checks them against the catalogue)
  courses       jsonb not null default '[]'::jsonb check (jsonb_typeof(courses) = 'array' and jsonb_array_length(courses) <= 500),
  status        text not null default 'active' check (status in ('active', 'retired')),
  updated_by    text not null,
  updated_at    bigint not null,
  revision      integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  unique (tenant_id, code),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id)
);

-- who is admitted to a programme (unit_id: the programme's, for the row rules); one running admission per programme
create table if not exists inst.programme_members (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  programme_id text not null,
  person_id    text not null,
  unit_id      text,
  from_ms      bigint not null,
  until_ms     bigint,
  admitted_by  text not null,
  primary key (tenant_id, programme_id, person_id, from_ms),
  foreign key (tenant_id, programme_id) references inst.programmes (tenant_id, id) on delete cascade,
  check (until_ms is null or until_ms >= from_ms)
);
create unique index if not exists programme_members_running on inst.programme_members (tenant_id, programme_id, person_id) where until_ms is null;
create index if not exists programme_members_person on inst.programme_members (tenant_id, person_id);

create or replace function inst.programme_member_unit() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  new.unit_id := (select p.unit_id from inst.programmes p where p.tenant_id = new.tenant_id and p.id = new.programme_id);
  return new;
end $$;
revoke all on function inst.programme_member_unit() from public;
drop trigger if exists programme_members_unit on inst.programme_members;
create trigger programme_members_unit before insert on inst.programme_members for each row execute function inst.programme_member_unit();

-- ── sections: a class offered as a section of a course, its seats an intake (043), for a term of the calendar ─────────
create table if not exists inst.course_sections (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  class_id   text not null,
  course_id  text not null,
  intake_id  text not null,
  term_id    text,
  -- the class's unit in the tree (inst.class_unit_fill), for the row rules
  unit_id    text,
  offered_by text not null,
  offered_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  primary key (tenant_id, class_id),
  unique (tenant_id, intake_id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade,
  foreign key (tenant_id, course_id) references inst.courses (tenant_id, id),
  foreign key (tenant_id, intake_id) references inst.intakes (tenant_id, id)
);
create index if not exists course_sections_course on inst.course_sections (tenant_id, course_id);
drop trigger if exists course_sections_unit on inst.course_sections;
create trigger course_sections_unit before insert or update of class_id on inst.course_sections
  for each row execute function inst.class_unit_fill();

-- ── the settings of registration (docs/adr/016: enrolment.window, enrolment.capacity_policy, enrolment.overbook_percent)
create table if not exists inst.registration_settings (
  tenant_id text not null references inst.tenants (id) on delete cascade,
  key       text not null check (key in ('enrolment.window', 'enrolment.capacity_policy', 'enrolment.overbook_percent')),
  level     text not null check (level in ('tenant', 'programme', 'section')),
  target    text not null,
  value     jsonb,
  lock      boolean not null default false,
  set_by    text not null,
  set_at    bigint not null,
  primary key (tenant_id, key, level, target),
  check (level <> 'tenant' or target = tenant_id),
  check (level <> 'programme' or key = 'enrolment.window')
);

-- ── the CASE identifiers of an imported outcome framework (docs/adr/094) ──────────────────────────────────────────────
create table if not exists inst.case_links (
  tenant_id           text not null references inst.tenants (id) on delete cascade,
  framework_id        text not null,
  case_id             text not null check (char_length(case_id) between 1 and 200),
  kind                text not null check (kind in ('document', 'item', 'association')),
  outcome_id          text,
  parent_case_id      text check (parent_case_id is null or char_length(parent_case_id) between 1 and 200),
  type                text check (type is null or char_length(type) between 1 and 200),
  origin_case_id      text check (origin_case_id is null or char_length(origin_case_id) between 1 and 200),
  destination_case_id text check (destination_case_id is null or char_length(destination_case_id) between 1 and 200),
  changed_at          text check (changed_at is null or char_length(changed_at) <= 40),
  primary key (tenant_id, framework_id, case_id),
  foreign key (tenant_id, framework_id) references inst.outcome_frameworks (tenant_id, id) on delete cascade,
  check ((kind = 'item') = (outcome_id is not null)),
  check ((kind = 'association') = (origin_case_id is not null and destination_case_id is not null))
);
create index if not exists case_links_case on inst.case_links (tenant_id, case_id);

-- ── S1-ENR's tables, extended ────────────────────────────────────────────────────────────────────────────────────────
-- an enrolment of a section left within its drop period ends `dropped`; its history says `drop`
alter table inst.enrolments drop constraint if exists enrolments_state_check;
alter table inst.enrolments add constraint enrolments_state_check
  check (state in ('active', 'suspended', 'withdrawn', 'graduated', 'transferred', 'moved', 'dropped', 'archived'));
alter table inst.enrolment_changes drop constraint if exists enrolment_changes_action_check;
alter table inst.enrolment_changes add constraint enrolment_changes_action_check
  check (action in ('enrol', 'suspend', 'resume', 'withdraw', 'graduate', 'transfer', 'change_section', 'archive', 'drop'));
-- a learner of the tenant waiting for a seat of a full section is an application of kind registration
alter table inst.applications add column if not exists kind text not null default 'admission';
alter table inst.applications drop constraint if exists applications_kind_check;
alter table inst.applications add constraint applications_kind_check check (kind in ('admission', 'registration'));

-- ── registering ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- whether the person (the caller) may register `p_person` in the section `s`: the learner themselves, or the office, or
-- whoever may manage enrolments where the class counts; and `p_person` is an active learner of the tenant
create or replace function inst.section_writer(s inst.course_sections, p_person text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.current_person() is not null
     and exists (select 1 from inst.memberships m where m.tenant_id = s.tenant_id and m.person_id = p_person
                    and m.status = 'active' and 'learner' = any (m.roles))
     and (p_person = inst.current_person()
          or inst.person_holds(s.tenant_id, array['owner', 'admin', 'staff'])
          or (s.unit_id is not null and inst.person_may_in_unit(s.tenant_id, s.unit_id, 'enrolment.manage')))
$$;
revoke all on function inst.section_writer(inst.course_sections, text) from public;

-- register: lock the section's row, count its seats (running learner enrolments in its class and open offers of its
-- intake), write the enrolment if fewer than p_capacity are taken. Answers { status, taken }.
create or replace function inst.enrol_in_section(p_id text, p_tenant text, p_class text, p_person text, p_capacity integer, p_at bigint)
  returns jsonb
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  s inst.course_sections;
  n integer;
begin
  select * into s from inst.course_sections where tenant_id = p_tenant and class_id = p_class for update;
  if not found or not inst.section_writer(s, p_person) then
    return jsonb_build_object('status', 'refused', 'taken', 0);
  end if;
  if exists (select 1 from inst.enrolments e where e.tenant_id = p_tenant and e.class_id = p_class and e.person_id = p_person
               and e.role = 'learner' and e.until_ms is null) then
    return jsonb_build_object('status', 'already', 'taken', 0);
  end if;
  select count(*) into n from inst.enrolments e
   where e.tenant_id = p_tenant and e.class_id = p_class and e.role = 'learner' and e.until_ms is null;
  n := n + (select count(*) from inst.applications a where a.tenant_id = p_tenant and a.intake_id = s.intake_id
              and a.status = 'offered' and (a.offer_expires_at is null or a.offer_expires_at > p_at))::integer;
  -- a seat someone else waits for is theirs, in line, not a newcomer's (phase-5 review S1-08)
  n := n + (select count(*) from inst.applications a where a.tenant_id = p_tenant and a.intake_id = s.intake_id
              and a.kind = 'registration' and a.status in ('waitlisted', 'submitted') and a.applicant_id <> p_person)::integer;
  if n >= p_capacity then
    return jsonb_build_object('status', 'full', 'taken', n);
  end if;
  insert into inst.enrolments (id, tenant_id, person_id, invitation_id, role, class_id, from_ms, until_ms, state, revision, updated_at)
    values (p_id, p_tenant, p_person, null, 'learner', p_class, p_at, null, 'active', 1, p_at);
  return jsonb_build_object('status', 'enrolled', 'taken', n);
end $$;
revoke all on function inst.enrol_in_section(text, text, text, text, integer, bigint) from public;

-- how many learners wait in an intake's registration line (waitlisted or submitted), for any active member: a learner
-- reads none of the others' applications, yet a seat they wait for is not free (phase-5 review S1-08)
create or replace function inst.intake_waiting(p_tenant text, p_intake text) returns integer
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if not inst.person_holds(p_tenant) then return 0; end if;
  return (select count(*) from inst.applications a where a.tenant_id = p_tenant and a.intake_id = p_intake
           and a.kind = 'registration' and a.status in ('waitlisted', 'submitted'))::integer;
end $$;
revoke all on function inst.intake_waiting(text, text) from public;

-- a learner's registrations one at a time (phase-5 review S1-21): held until the transaction ends, taken before the
-- learner's running courses are read, so two registrations at once cannot both pass the term's ECTS limit or take two
-- sections of one course; any caller (it only makes their own transaction wait)
create or replace function inst.lock_registrations(p_tenant text, p_person text) returns void
  language sql volatile set search_path = inst, pg_temp as $$
  select pg_advisory_xact_lock(hashtextextended('inst.registrations:' || p_tenant || ':' || p_person, 0));
$$;
revoke all on function inst.lock_registrations(text, text) from public;

-- wait for a seat: the learner (the caller) joins the section's waitlist as an application of kind registration
create or replace function inst.join_section_waitlist(p_id text, p_tenant text, p_class text, p_details text, p_at bigint)
  returns text
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  s inst.course_sections;
  v_me text := inst.current_person();
begin
  select * into s from inst.course_sections where tenant_id = p_tenant and class_id = p_class for update;
  if not found or v_me is null or not inst.section_writer(s, v_me) then return 'refused'; end if;
  if exists (select 1 from inst.applications a where a.tenant_id = p_tenant and a.intake_id = s.intake_id and a.applicant_id = v_me
               and a.kind = 'registration' and a.status in ('submitted', 'waitlisted', 'offered')) then
    return 'already';
  end if;
  insert into inst.applications (id, tenant_id, intake_id, kind, applicant_id, unit_id, class_id, status, details_sealed,
                                 submitted_at, waitlisted_at, updated_by, updated_at)
    values (p_id, p_tenant, s.intake_id, 'registration', v_me, s.unit_id, s.class_id, 'waitlisted', p_details, p_at, p_at, v_me, p_at);
  return 'waitlisted';
end $$;
revoke all on function inst.join_section_waitlist(text, text, text, text, bigint) from public;

-- drop: a running learner enrolment of a section, at the revision read, ends `dropped` with its line of history (the
-- reason sealed by the API). The learner themselves, the office, or a role in the class's unit
create or replace function inst.drop_section(p_enrolment text, p_expected integer, p_at bigint, p_change text, p_reason text)
  returns boolean
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  e inst.enrolments;
  s inst.course_sections;
begin
  select * into e from inst.enrolments where id = p_enrolment for update;
  if not found or e.revision <> p_expected or e.role <> 'learner' or e.until_ms is not null then return false; end if;
  select * into s from inst.course_sections where tenant_id = e.tenant_id and class_id = e.class_id;
  if not found or not inst.section_writer(s, e.person_id) then return false; end if;
  update inst.enrolments set state = 'dropped', until_ms = p_at, suspended_until = null, revision = e.revision + 1, updated_at = p_at
   where id = e.id;
  insert into inst.enrolment_changes (id, tenant_id, enrolment_id, person_id, action, from_state, to_state, from_class_id, unit_id,
                                      reason_sealed, changed_by, changed_at)
    values (p_change, e.tenant_id, e.id, e.person_id, 'drop', e.state, 'dropped', e.class_id, e.unit_id, p_reason,
            inst.current_person(), p_at);
  return true;
end $$;
revoke all on function inst.drop_section(text, integer, bigint, text, text) from public;

-- ── the switch `programmes` (039), added to what the switches accept now ──────────────────────────────────────────────
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['programmes']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

alter table inst.courses enable row level security;
alter table inst.programmes enable row level security;
alter table inst.programme_members enable row level security;
alter table inst.course_sections enable row level security;
alter table inst.registration_settings enable row level security;
alter table inst.case_links enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.courses, inst.programmes, inst.course_sections, inst.registration_settings to noema_app';
    execute 'grant select, insert on inst.programme_members, inst.case_links to noema_app';
    execute 'grant update (until_ms) on inst.programme_members to noema_app';
    execute 'grant execute on function inst.enrol_in_section(text, text, text, text, integer, bigint), inst.join_section_waitlist(text, text, text, text, bigint), inst.drop_section(text, integer, bigint, text, text), inst.intake_waiting(text, text), inst.lock_registrations(text, text) to noema_app';
  end if;
end $$;
