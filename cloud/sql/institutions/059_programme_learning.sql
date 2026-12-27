-- noema-api: the school's learning aggregates (plan LX-INST, docs/adr/096): per unit of the school and learning outcome,
-- how many of its classes teach, set work on and examine the outcome, and where the unit's learners stand on it week by
-- week over the term — counts only, worked out by the worker from the school's structure, the answers learners share
-- under their share contracts (009_share.sql) and the person-approved diagnoses of final exams (054_exam_diagnosis.sql).
-- A read model: only the worker writes it (the functions below, refused to a person); the tenant's managers read every
-- unit's rows, a person whose role in a unit (or above it) allows learning.overview that unit's and those below it
-- (generated policies, 090_policies.sql). No row names a learner, a class's results are never kept (only units above the
-- classes), and a cell under 5 learners, of one teacher's classes alone or giving a small group away by subtraction keeps
-- only its reason. Runs after the files numbered before it and before 090_policies.sql, with 006_retention.sql again.
-- Idempotent: safe to run again. Needs 002 to 055.

-- the tenant's latest run: its window (LocalDays of the tenant), what it found, when, and a refresh asked for since
create table if not exists inst.programme_runs (
  tenant_id    text primary key references inst.tenants (id) on delete cascade,
  from_day     date not null,
  to_day       date not null,
  weeks        integer not null check (weeks between 1 and 60),
  time_zone    text not null check (char_length(time_zone) between 1 and 64),
  term         boolean not null,
  units        integer not null check (units >= 0),
  outcomes     integer not null check (outcomes >= 0),
  shown        integer not null check (shown >= 0),
  hidden       integer not null check (hidden >= 0),
  cut          boolean not null default false,
  computed_at  bigint not null,
  requested_at bigint,
  check (to_day >= from_day)
);

-- the worker's record of a tenant whose run failed (phase-4 review S1-03): when, and how many times in a row; such a tenant
-- waits at least the gap between refreshes and goes after the others, so one that fails every time holds up no one. The
-- worker's alone (no policy: no person reads or writes it); a run that goes through clears it
create table if not exists inst.programme_failures (
  tenant_id text primary key references inst.tenants (id) on delete cascade,
  failed_at bigint not null,
  failures  integer not null check (failures >= 1)
);

-- how many classes of a unit cover an outcome, each way (a class unit: its own class, 0 or 1)
create table if not exists inst.programme_coverage (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  unit_id    text not null,
  outcome_id text not null,
  classes    integer not null check (classes >= 0),
  syllabus   integer not null check (syllabus between 0 and classes),
  planned    integer not null check (planned between 0 and classes),
  taught     integer not null check (taught between greatest(syllabus, planned) and least(classes, syllabus + planned)),
  assigned   integer not null check (assigned between 0 and classes),
  examined   integer not null check (examined between 0 and classes),
  primary key (tenant_id, unit_id, outcome_id),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);

-- a unit's results on an outcome ('' every outcome together) in a week of the window; a cell held back keeps its reason
create table if not exists inst.programme_cells (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  unit_id    text not null,
  outcome_id text not null,
  week       integer not null check (week between 1 and 60),
  n          integer not null check (n >= 0),
  counted    integer not null check (counted >= 0),
  mastered   integer not null check (mastered >= 0),
  developing integer not null check (developing >= 0),
  not_yet    integer not null check (not_yet >= 0),
  none       integer not null check (none >= 0),
  exams      integer not null check (exams >= 0),
  practice   integer not null check (practice >= 0),
  hidden     text check (hidden in ('few_learners', 'one_teacher', 'differencing')),
  -- a cell shown counts 5 learners or more; a cell held back counts nothing
  check ((hidden is null and n >= 5 and mastered + developing + not_yet + none = counted)
      or (hidden is not null and n = 0 and counted = 0 and mastered = 0 and developing = 0 and not_yet = 0 and none = 0)),
  primary key (tenant_id, unit_id, outcome_id, week),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);

-- ── the worker's own functions: never a person's (they read every learner's shared answers and diagnoses) ───────────

-- the tenants due a run: a school structure, the switches school and programme_learning not off (the tenant's, then the
-- platform's: both default on), and no run, a run older than p_every, or a refresh asked for and a run older than p_gap;
-- a tenant whose last run failed waits p_gap after the failure and goes after those that did not fail (S1-03)
create or replace function inst.programme_due(p_now bigint, p_every bigint, p_gap bigint, p_limit integer)
returns table (tenant_id text)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select u.tenant_id from inst.org_units u
      left join inst.programme_runs r on r.tenant_id = u.tenant_id
      left join inst.programme_failures x on x.tenant_id = u.tenant_id
     where u.parent_id is null and u.status = 'active'
       and (x.tenant_id is null or x.failed_at <= p_now - p_gap)
       and not exists (select 1 from inst.feature_switches s
                        where s.tenant_id = u.tenant_id and s.feature in ('school', 'programme_learning') and not s.enabled)
       and not exists (select 1 from inst.platform_settings p
                        where p.key in ('school.enabled', 'programme_learning.enabled') and p.value = 'false'::jsonb)
       and (r.tenant_id is null or r.computed_at <= p_now - p_every
            or (r.requested_at is not null and r.computed_at <= p_now - p_gap))
     order by greatest(coalesce(r.computed_at, -1), coalesce(x.failed_at, -1)), u.tenant_id
     limit greatest(1, p_limit);
end $$;

-- a tenant's structure, as one JSON document (ProgrammeSources)
create or replace function inst.programme_sources(p_tenant text, p_max_outcomes integer)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  v_root text;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  select id into v_root from inst.org_units where tenant_id = p_tenant and parent_id is null and status = 'active' limit 1;
  return jsonb_build_object(
    'tenantId', p_tenant,
    'timeZone', coalesce((select time_zone from inst.org_settings where tenant_id = p_tenant), 'UTC'),
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'parentId', u.parent_id, 'kind', u.kind, 'classId', u.class_id) order by u.id)
                         from inst.org_units u where u.tenant_id = p_tenant and u.status = 'active'), '[]'),
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('classId', t.class_id, 'personId', t.person_id) order by t.class_id, t.person_id)
                            from (select c.id as class_id, c.created_by as person_id from inst.class_spaces c
                                   where c.tenant_id = p_tenant
                                  union
                                  select c.id, r.subject_id from inst.class_spaces c
                                    join inst.relations r on r.tenant_id = c.tenant_id and r.relation = 'co_teacher' and r.object_id = c.created_by
                                   where c.tenant_id = p_tenant
                                  union
                                  select e.class_id, e.person_id from inst.enrolments e
                                   where e.tenant_id = p_tenant and e.class_id is not null and e.role = 'teacher' and e.until_ms is null
                                  union
                                  select s.class_id, s.person_id from inst.class_staff s
                                   where s.tenant_id = p_tenant and s.role = 'coteacher') t), '[]'),
    'outcomes', coalesce((select jsonb_agg(jsonb_build_object('id', o.id) order by o.k1, o.k2, o.made_at, o.id)
                            from (select id, coalesce(framework_id, '') as k1, coalesce(code, '') as k2, made_at from inst.learning_outcomes
                                   where tenant_id = p_tenant
                                   order by coalesce(framework_id, ''), coalesce(code, ''), made_at, id
                                   limit p_max_outcomes + 1) o), '[]'),
    'maps', coalesce((select jsonb_agg(jsonb_build_object('outcomeId', m.outcome_id, 'subject', m.subject, 'item', m.item) order by m.id)
                        from inst.outcome_maps m where m.tenant_id = p_tenant and m.kind = 'item'), '[]'),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('classId', p.class_id, 'outcomes', to_jsonb(p.outcomes)) order by p.id)
                         from inst.lesson_plans p where p.tenant_id = p_tenant and p.status = 'published' and p.class_id is not null), '[]'),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object(
                               'classId', a.class_id, 'subject', a.source ->> 'packId', 'items', a.source -> 'items',
                               'whole', (a.source -> 'chapter' is null or a.source -> 'chapter' = 'null'::jsonb)
                                    and (a.source -> 'section' is null or a.source -> 'section' = 'null'::jsonb)
                                    and jsonb_array_length(a.source -> 'items') = 0) order by a.id)
                               from inst.assignments a
                              where a.tenant_id = p_tenant and a.status = 'published' and a.source ->> 'kind' = 'pack'), '[]'),
    'exams', coalesce((select jsonb_agg(jsonb_build_object(
                         'classId', e.class_id, 'unitId', e.unit_id,
                         'outcomes', coalesce((select jsonb_agg(distinct c ->> 'outcomeId')
                                                 from jsonb_array_elements(coalesce(p.blueprint -> 'cells', '[]')) c), '[]')) order by e.id)
                         from inst.exams e left join inst.exam_plans p on p.tenant_id = e.tenant_id and p.exam_id = e.id
                        where e.tenant_id = p_tenant and e.status <> 'cancelled'), '[]'),
    'syllabus', coalesce((select jsonb_agg(jsonb_build_object('classId', s.class_id, 'stepId', st ->> 'stepId') order by s.class_id, s.roadmap_id)
                            from inst.class_syllabi s, jsonb_array_elements(s.steps) st where s.tenant_id = p_tenant), '[]'),
    'voided', coalesce((select jsonb_agg(jsonb_build_object('classId', x.class_id, 'subject', x.subject, 'item', x.item))
                          from inst.item_stats x where x.tenant_id = p_tenant and x.voided), '[]'),
    'terms', coalesce((select jsonb_agg(jsonb_build_object('startsOn', p.starts_on::text, 'endsOn', p.ends_on::text, 'status', p.status) order by p.starts_on)
                         from inst.calendar_periods p where p.tenant_id = p_tenant and p.unit_id = v_root and p.kind = 'term'), '[]'));
end $$;

-- the raw answers shared with a class on items an outcome map names, given in [p_from, p_to): the newest p_limit + 1
create or replace function inst.programme_answers(p_tenant text, p_from bigint, p_to bigint, p_limit integer)
returns table (class_id text, person_id text, subject text, item text, at bigint, ok boolean)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select x.class_id, x.person_id, x.subject, x.item, x.at, x.ok from (
      select e.class_id, e.person_id, e.subject, e.item,
             case when e.hlc ~ '^[0-9]{15}-' then substr(e.hlc, 1, 15)::bigint else e.received_at end as at,
             coalesce((e.data ->> 'ok')::boolean, false) as ok
        from inst.shared_events e
       where e.tenant_id = p_tenant and e.type = 'answer.given' and e.detail = 'raw' and e.class_id is not null
         and e.subject is not null and e.item is not null
         and exists (select 1 from inst.outcome_maps m
                      where m.tenant_id = e.tenant_id and m.kind = 'item' and m.subject = e.subject and m.item = e.item)) x
     where x.at >= p_from and x.at < p_to
     order by x.at desc, x.person_id, x.item
     limit p_limit + 1;
end $$;

-- the diagnoses a person approved, of a learner's class, finalised in [p_from, p_to): the newest p_limit + 1
create or replace function inst.programme_diagnoses(p_tenant text, p_from bigint, p_to bigint, p_limit integer)
returns table (class_id text, learner_id text, at bigint, outcomes jsonb)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select d.class_id, d.learner_id, d.finalised_at,
           coalesce((select jsonb_agg(jsonb_build_object('outcomeId', o ->> 'outcomeId', 'state', o ->> 'state'))
                       from jsonb_array_elements(d.outcomes) o), '[]')
      from inst.exam_diagnoses d
     where d.tenant_id = p_tenant and d.status = 'approved' and d.class_id is not null
       and d.finalised_at >= p_from and d.finalised_at < p_to
     order by d.finalised_at desc, d.learner_id, d.exam_id
     limit p_limit + 1;
end $$;

-- replace a tenant's run and its rows (JSON arrays); a refresh asked for while the run was worked out stays asked for
create or replace function inst.programme_save(p_tenant text, p_run jsonb, p_coverage jsonb, p_cells jsonb)
returns integer
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  -- one worker at a time per tenant
  perform pg_advisory_xact_lock(hashtextextended('inst.programme:' || p_tenant, 0));
  delete from inst.programme_cells where tenant_id = p_tenant;
  delete from inst.programme_coverage where tenant_id = p_tenant;
  insert into inst.programme_coverage (tenant_id, unit_id, outcome_id, classes, syllabus, planned, taught, assigned, examined)
  select p_tenant, x."unitId", x."outcomeId", x.classes, x.syllabus, x.planned, x.taught, x.assigned, x.examined
    from jsonb_to_recordset(p_coverage) as x("unitId" text, "outcomeId" text, classes integer, syllabus integer, planned integer,
                                              taught integer, assigned integer, examined integer)
   where exists (select 1 from inst.org_units u where u.tenant_id = p_tenant and u.id = x."unitId");
  insert into inst.programme_cells (tenant_id, unit_id, outcome_id, week, n, counted, mastered, developing, not_yet, none, exams, practice, hidden)
  select p_tenant, x."unitId", x."outcomeId", x.week, x.n, x.counted, x.mastered, x.developing, x."notYet", x.none, x.exams, x.practice, x.hidden
    from jsonb_to_recordset(p_cells) as x("unitId" text, "outcomeId" text, week integer, n integer, counted integer, mastered integer,
                                           developing integer, "notYet" integer, none integer, exams integer, practice integer, hidden text)
   where exists (select 1 from inst.org_units u where u.tenant_id = p_tenant and u.id = x."unitId");
  get diagnostics n = row_count;
  delete from inst.programme_failures where tenant_id = p_tenant;
  insert into inst.programme_runs as r (tenant_id, from_day, to_day, weeks, time_zone, term, units, outcomes, shown, hidden, cut, computed_at, requested_at)
  values (p_tenant, (p_run ->> 'from')::date, (p_run ->> 'to')::date, (p_run ->> 'weeks')::integer, p_run ->> 'timeZone',
          (p_run ->> 'term')::boolean, (p_run ->> 'units')::integer, (p_run ->> 'outcomes')::integer, (p_run ->> 'shown')::integer,
          (p_run ->> 'hidden')::integer, (p_run ->> 'cut')::boolean, (p_run ->> 'computedAt')::bigint, null)
  on conflict (tenant_id) do update set
    from_day = excluded.from_day, to_day = excluded.to_day, weeks = excluded.weeks, time_zone = excluded.time_zone,
    term = excluded.term, units = excluded.units, outcomes = excluded.outcomes, shown = excluded.shown,
    hidden = excluded.hidden, cut = excluded.cut, computed_at = excluded.computed_at,
    requested_at = case when r.requested_at is not null and r.requested_at > (p_run ->> 'startedAt')::bigint then r.requested_at end;
  return n;
end $$;

-- a tenant's run failed: when, one more in a row (S1-03)
create or replace function inst.programme_failed(p_tenant text, p_now bigint)
returns void
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  insert into inst.programme_failures as x (tenant_id, failed_at, failures) values (p_tenant, p_now, 1)
  on conflict (tenant_id) do update set failed_at = excluded.failed_at, failures = x.failures + 1;
end $$;

-- ── a person's: ask for a refresh (a manager, or whoever may overview the school's root unit) ────────────────────────
create or replace function inst.programme_request_refresh(p_tenant text, p_at bigint)
returns boolean
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  v_root text;
begin
  select id into v_root from inst.org_units where tenant_id = p_tenant and parent_id is null and status = 'active' limit 1;
  if not (inst.person_holds(p_tenant, array['owner', 'admin'])
          or (v_root is not null and inst.person_may_in_unit(p_tenant, v_root, 'learning.overview'))) then
    return false;
  end if;
  update inst.programme_runs set requested_at = coalesce(requested_at, p_at) where tenant_id = p_tenant;
  return true;
end $$;

revoke all on function inst.programme_due(bigint, bigint, bigint, integer) from public;
revoke all on function inst.programme_sources(text, integer) from public;
revoke all on function inst.programme_answers(text, bigint, bigint, integer) from public;
revoke all on function inst.programme_diagnoses(text, bigint, bigint, integer) from public;
revoke all on function inst.programme_save(text, jsonb, jsonb, jsonb) from public;
revoke all on function inst.programme_request_refresh(text, bigint) from public;
revoke all on function inst.programme_failed(text, bigint) from public;

-- ── the lists other files check, extended with what this one adds (048's inst.check_values) ────────────────────────────
do $$
declare
  v text[];
begin
  -- the tenant's feature switch (docs/adr/016): feature 'programme_learning', with every feature of phase 4 so far
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm', 'exams',
             'exam_diagnosis', 'programme_learning']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- the unit actions a tenant's own role may allow (S1-HIER): learning.overview
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.role_definitions', 'role_definitions_actions_check')
    || array['enrolment.manage', 'record.support', 'library.approve', 'announcement.publish', 'learning.overview']) x);
  execute 'alter table inst.role_definitions drop constraint if exists role_definitions_actions_check';
  execute format('alter table inst.role_definitions add constraint role_definitions_actions_check check (cardinality(actions) between 1 and %s and actions <@ array[%s]::text[])',
                 cardinality(v), (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- S1-REP's kept reports (058): this file's tab `programme_learning`, read by whoever may overview the unit's learning
  -- (audience `learning`); added to what the checks hold, so that every kind stays whatever order the files run in
  if to_regclass('inst.report_snapshots') is not null then
    v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.report_snapshots', 'report_snapshots_kind_check')
      || array['attendance', 'results', 'homework', 'exams', 'workload', 'programme_learning']) x);
    execute 'alter table inst.report_snapshots drop constraint if exists report_snapshots_kind_check';
    execute format('alter table inst.report_snapshots add constraint report_snapshots_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
    v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.report_snapshots', 'report_snapshots_audience_check')
      || array['learners', 'staff', 'learning']) x);
    execute 'alter table inst.report_snapshots drop constraint if exists report_snapshots_audience_check';
    execute format('alter table inst.report_snapshots add constraint report_snapshots_audience_check check (audience = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
    execute 'alter table inst.report_snapshots drop constraint if exists report_snapshots_learning_audience';
    execute 'alter table inst.report_snapshots add constraint report_snapshots_learning_audience check ((audience = ''learning'') = (kind = ''programme_learning''))';
  end if;
end $$;

alter table inst.programme_runs enable row level security;
alter table inst.programme_coverage enable row level security;
alter table inst.programme_cells enable row level security;
alter table inst.programme_failures enable row level security;
revoke all on inst.programme_failures from public;

do $$
declare
  f record;
begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- read only: the worker writes through its functions
    execute 'grant select on inst.programme_runs, inst.programme_coverage, inst.programme_cells to noema_app';
    execute 'revoke insert, update, delete, truncate on inst.programme_runs, inst.programme_coverage, inst.programme_cells from noema_app';
    execute 'grant execute on function inst.programme_request_refresh(text, bigint) to noema_app';
    execute 'grant execute on function inst.programme_due(bigint, bigint, bigint, integer), inst.programme_sources(text, integer), inst.programme_answers(text, bigint, bigint, integer), inst.programme_diagnoses(text, bigint, bigint, integer), inst.programme_save(text, jsonb, jsonb, jsonb), inst.programme_failed(text, bigint) to noema_app';
  end if;
  -- the worker's own role (028_iam.sql, phase-2 review S2-25): once it exists, these are its alone
  if exists (select 1 from pg_roles where rolname = 'noema_worker') and exists (select 1 from pg_roles where rolname = 'noema_app') then
    for f in
      select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'inst' and p.proname = any (array['programme_due', 'programme_sources', 'programme_answers',
                                                            'programme_diagnoses', 'programme_save', 'programme_failed'])
    loop
      execute format('grant execute on function %s to noema_worker', f.sig);
      execute format('revoke execute on function %s from noema_app', f.sig);
    end loop;
  end if;
end $$;
