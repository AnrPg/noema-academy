-- noema-api: the homework load across a learner's classes and the short oral check of authenticity (plan S1-ASG,
-- docs/adr/086). An assignment gets its teacher's estimate (minutes) and kind (homework or test); a school sets load
-- limits per unit of its tree (usually a year group: minutes and tests per day and per week) and a unit may only lower
-- them (the trigger below refuses a limit above one higher up, rule limit_raises); the load of a learner across every
-- class they are in is read through inst.learner_load (security definer: ids, due times and estimates, never a title,
-- only of learners the person may weigh); work published over a limit is recorded with who acknowledged it; a teacher
-- flags handed-in work for a short oral check, schedules the talk and records notes and their judgement after it — no
-- proctoring, camera, voice or AI detection. The API's role (noema_app) owns no table, so row-level security applies
-- (policies generated into 090_policies.sql from src/contracts/authz.ts). Erasure and export: 006_retention.sql and
-- 028_iam.sql. Runs after 048 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 048.

-- ── an assignment's estimate and kind ────────────────────────────────────────────────────────────────────────────────
alter table inst.assignments add column if not exists estimated_minutes smallint;
alter table inst.assignments add column if not exists work_kind text not null default 'homework';
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'inst.assignments'::regclass and conname = 'assignments_estimate') then
    alter table inst.assignments add constraint assignments_estimate
      check ((estimated_minutes is null or estimated_minutes between 1 and 600) and work_kind in ('homework', 'test'));
  end if;
end $$;

-- ── load limits per unit ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.load_limits (
  tenant_id        text not null,
  unit_id          text not null,
  -- school: the school's defaults (a manager); unit: the unit's own, only lower
  scope            text not null check (scope in ('school', 'unit')),
  minutes_per_day  smallint check (minutes_per_day between 0 and 1440),
  minutes_per_week smallint check (minutes_per_week between 0 and 10080),
  tests_per_day    smallint check (tests_per_day between 0 and 20),
  tests_per_week   smallint check (tests_per_week between 0 and 50),
  set_by           text not null,
  set_at           bigint not null,
  primary key (unit_id, scope),
  check (num_nonnulls(minutes_per_day, minutes_per_week, tests_per_day, tests_per_week) >= 1),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);
create index if not exists load_limits_tenant on inst.load_limits (tenant_id);

-- a unit's limit is never above one of the same measure on a unit above it (any scope), nor a unit's own above the
-- school's on the same unit; checked whenever a limit is given or changed (a school lowering its default later leaves a
-- unit's own higher one in place: what holds is always the lowest). Security invoker (as 047's): every member reads
-- every limit and the tree. The tables' owner (an erasure anonymising who set it) is not checked
create or replace function inst.load_limit_check() returns trigger
  language plpgsql security invoker set search_path = inst, pg_temp as $$
declare cap record;
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.load_limits'::regclass) then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.unit_id <> old.unit_id or new.tenant_id <> old.tenant_id or new.scope <> old.scope) then
    raise exception 'limits keep their unit and scope' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (new.minutes_per_day, new.minutes_per_week, new.tests_per_day, new.tests_per_week)
       is not distinct from (old.minutes_per_day, old.minutes_per_week, old.tests_per_day, old.tests_per_week) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('inst.load_limits:' || new.tenant_id, 0));
  select min(l.minutes_per_day) as mpd, min(l.minutes_per_week) as mpw, min(l.tests_per_day) as tpd, min(l.tests_per_week) as tpw
    into cap
    from inst.load_limits l
   where l.tenant_id = new.tenant_id
     and (l.unit_id in (select p.ancestor_id from inst.org_unit_paths p
                         where p.tenant_id = new.tenant_id and p.descendant_id = new.unit_id and p.depth >= 1)
          or (new.scope = 'unit' and l.unit_id = new.unit_id and l.scope = 'school'));
  if new.minutes_per_day > cap.mpd or new.minutes_per_week > cap.mpw
     or new.tests_per_day > cap.tpd or new.tests_per_week > cap.tpw then
    raise exception 'a unit only lowers the limits above it' using errcode = '23514', constraint = 'limit_raises';
  end if;
  return new;
end $$;
revoke all on function inst.load_limit_check() from public;
drop trigger if exists load_limit_check on inst.load_limits;
create trigger load_limit_check before insert or update on inst.load_limits for each row execute function inst.load_limit_check();

-- ── work published over a limit ──────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.load_overrides (
  assignment_id text primary key,
  tenant_id     text not null,
  class_id      text not null,
  published_by  text not null,
  published_at  bigint not null,
  -- how many learners it took over a limit, on which days (the tenant's) and which measures: never who
  learners      integer not null check (learners >= 1),
  days          text[] not null check (cardinality(days) between 1 and 400),
  measures      text[] not null check (cardinality(measures) between 1 and 4
                                       and measures <@ array['minutesPerDay', 'minutesPerWeek', 'testsPerDay', 'testsPerWeek']),
  foreign key (tenant_id, class_id, assignment_id) references inst.assignments (tenant_id, class_id, id) on delete cascade
);
create index if not exists load_overrides_tenant on inst.load_overrides (tenant_id, published_at);

-- ── oral checks of authenticity ──────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.oral_checks (
  id             text primary key check (id ~ '^oc_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null,
  class_id       text not null,
  assignment_id  text not null,
  submission_id  text not null references inst.submissions (id) on delete cascade,
  learner_id     text not null,
  state          text not null default 'flagged' check (state in ('flagged', 'scheduled', 'done', 'cancelled')),
  reason         text not null check (char_length(reason) between 1 and 1000),
  requested_by   text not null,
  requested_at   bigint not null,
  scheduled_at   bigint,
  minutes        smallint check (minutes between 5 and 30),
  place          text check (place is null or char_length(place) between 1 and 120),
  scheduled_by   text,
  notes          text check (notes is null or char_length(notes) between 1 and 4000),
  outcome        text check (outcome in ('explained', 'partly', 'not_explained')),
  outcome_reason text check (outcome_reason is null or char_length(outcome_reason) between 1 and 1000),
  recorded_by    text,
  recorded_at    bigint,
  cancelled_by   text,
  cancelled_at   bigint,
  revision       integer not null default 1 check (revision >= 1),
  check ((scheduled_at is null) = (scheduled_by is null) and (scheduled_at is null) = (minutes is null)),
  check (state = 'flagged' or state = 'cancelled' or scheduled_at is not null),
  check ((state = 'done') = (recorded_at is not null) and (recorded_at is null) = (recorded_by is null)),
  check ((state = 'done') = (outcome is not null) and (outcome is null) = (outcome_reason is null) and (outcome is null) = (notes is null)),
  check ((state = 'cancelled') = (cancelled_at is not null) and (cancelled_at is null) = (cancelled_by is null)),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists oral_checks_class on inst.oral_checks (tenant_id, class_id, requested_at desc);
create index if not exists oral_checks_learner on inst.oral_checks (tenant_id, learner_id);
-- one open check per piece of work
create unique index if not exists oral_checks_open on inst.oral_checks (submission_id) where state in ('flagged', 'scheduled');

-- a check is of handed-in work of its class, assignment and learner; it starts flagged; its states move flagged →
-- scheduled (moved while scheduled) → done, or to cancelled, each in the name of whoever moves it; what it is about and
-- why it was asked never change; the revision grows by one. The tables' owner (an erasure anonymising who acted) is not
-- checked. Security invoker (as 047's): whoever may keep a check reads its class's submissions and checks
create or replace function inst.oral_check_check() returns trigger
  language plpgsql security invoker set search_path = inst, pg_temp as $$
declare me text := inst.current_person();
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.oral_checks'::regclass) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.state <> 'flagged' or new.revision <> 1 then
      raise exception 'a check starts flagged' using errcode = '23514', constraint = 'oral_check_state';
    end if;
    if not exists (select 1 from inst.submissions s
                    where s.id = new.submission_id and s.tenant_id = new.tenant_id and s.class_id = new.class_id
                      and s.assignment_id = new.assignment_id and s.learner_id = new.learner_id and s.status = 'submitted') then
      raise exception 'a check is of handed-in work' using errcode = '23514', constraint = 'not_handed_in';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('inst.oral_checks:' || new.submission_id, 0));
    if exists (select 1 from inst.oral_checks o where o.submission_id = new.submission_id and o.state in ('flagged', 'scheduled')) then
      raise exception 'an open check of this work exists' using errcode = '23514', constraint = 'oral_check_open';
    end if;
    return new;
  end if;
  if new.id <> old.id or new.tenant_id <> old.tenant_id or new.class_id <> old.class_id or new.assignment_id <> old.assignment_id
     or new.submission_id <> old.submission_id or new.learner_id <> old.learner_id or new.reason <> old.reason
     or new.requested_by <> old.requested_by or new.requested_at <> old.requested_at or new.revision <> old.revision + 1 then
    raise exception 'a check keeps what it is about' using errcode = '23514';
  end if;
  if not ((old.state in ('flagged', 'scheduled') and new.state in ('scheduled', 'cancelled'))
          or (old.state = 'scheduled' and new.state = 'done')) then
    raise exception 'not from that state' using errcode = '23514', constraint = 'oral_check_state';
  end if;
  if (new.state = 'scheduled' and new.scheduled_by is distinct from me)
     or (new.state = 'done' and (new.recorded_by is distinct from me or new.scheduled_at is distinct from old.scheduled_at))
     or (new.state = 'cancelled' and new.cancelled_by is distinct from me) then
    raise exception 'a change is made in one''s own name' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function inst.oral_check_check() from public;
drop trigger if exists oral_check_check on inst.oral_checks;
create trigger oral_check_check before insert or update on inst.oral_checks for each row execute function inst.oral_check_check();

-- ── the load of learners across their classes ────────────────────────────────────────────────────────────────────────
-- the published work due for each learner in [p_from, p_to) by their own due time (a variant's extra days, an
-- extension), in every class of the tenant they are in now; excused work left out. Only for the person themselves or a
-- learner they may `learner.view` (a manager, a role in a unit above the learner, a teacher of a class they are in now):
-- the others are left out. Ids, due times and estimates only
create or replace function inst.learner_load(p_tenant text, p_learners text[], p_from bigint, p_to bigint)
  returns table (learner_id text, assignment_id text, class_id text, due_at bigint, minutes integer, work_kind text)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select q.person, a.id, a.class_id, d.due, a.estimated_minutes::integer, a.work_kind
    from (select distinct unnest(p_learners) as person) q
    join inst.assignments a on a.tenant_id = p_tenant and a.status = 'published'
                           and (a.learners is null or q.person = any (a.learners))
    left join inst.assignment_variants v on v.assignment_id = a.id and v.learner_id = q.person
    left join inst.assignment_extensions x on x.assignment_id = a.id and x.learner_id = q.person
    cross join lateral (select coalesce(x.due_at, inst.local_days(a.due_at, coalesce(v.extra_days, 0), inst.tenant_zone(p_tenant))) as due) d
   where cardinality(p_learners) <= 2000
     and not coalesce(v.excused, false) and d.due >= p_from and d.due < p_to
     and exists (select 1 from inst.enrolments e
                  where e.tenant_id = p_tenant and e.person_id = q.person and e.class_id = a.class_id
                    and e.role = 'learner' and e.until_ms is null)
     and ((q.person = inst.current_person() and inst.person_holds(p_tenant))
          or inst.person_may_for_learner(p_tenant, q.person, 'learner.view', true))
   order by q.person, d.due, a.id
$$;
revoke all on function inst.learner_load(text, text[], bigint, bigint) from public;

-- ── nobody writes in their own name while their data in the tenant is being erased (042's trigger function) ─────────
do $$
declare
  t record;
begin
  for t in select * from (values ('load_limits', 'set_by'), ('load_overrides', 'published_by'), ('oral_checks', 'requested_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switches (docs/adr/016): 'workload' and 'oral_checks', added to what the check accepts (every
-- phase-4 feature, so that the list is whole whatever order the files ran in)
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm', 'workload', 'oral_checks']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

alter table inst.load_limits enable row level security;
alter table inst.load_overrides enable row level security;
alter table inst.oral_checks enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant update (estimated_minutes, work_kind) on inst.assignments to noema_app';
    execute 'grant select, insert, update, delete on inst.load_limits to noema_app';
    execute 'grant select, insert on inst.load_overrides to noema_app';
    execute 'grant select, insert on inst.oral_checks to noema_app';
    execute 'revoke truncate on inst.load_limits, inst.load_overrides, inst.oral_checks from noema_app';
    execute 'revoke update, delete on inst.load_overrides from noema_app';
    execute 'revoke delete on inst.oral_checks from noema_app';
    execute 'grant update (state, scheduled_at, minutes, place, scheduled_by, notes, outcome, outcome_reason, recorded_by, recorded_at, cancelled_by, cancelled_at, revision) on inst.oral_checks to noema_app';
    execute 'grant execute on function inst.learner_load(text, text[], bigint, bigint) to noema_app';
  end if;
end $$;
