-- noema-api: a school's reports, its staff's workload, the anonymous course evaluation and the exports (plan S1-REP,
-- docs/adr/095). The reports are worked out by the API from the tables of earlier files (attendance of 047, the gradebook
-- of 022, the homework load of 050, the exams of 051 and 053, office hours of 052, meetings of 046); a report kept when
-- refreshed is a snapshot of numbers that already passed the minimum group of five (no learner named). The evaluation:
-- a school's questionnaires; a questionnaire opened for a class for a window; who answered (the ledger: a person and an
-- evaluation, no time) kept apart from the answers (no person, no time, a random id) and from the free text (no person,
-- shown to the class's teachers once a person approved it). Nobody reads the answers from the table: the database gives
-- them, through inst.evaluation_answer_rows, only once the evaluation is closed, at least five learners answered and the
-- reader is a teacher of the course or one who runs the school or the unit. An export keeps a receipt, never its content.
-- The API's role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts).
-- Runs after 055 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 055.

-- ── report snapshots (the read model) ──────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.report_snapshots (
  id           text primary key check (id ~ '^sn_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  kind         text not null check (kind in ('attendance', 'results', 'homework', 'exams', 'workload')),
  -- who reads it: reports about learners (learner.view in the unit), the staff's workload (unit.manage)
  audience     text not null check (audience in ('learners', 'staff')),
  -- null: the whole school (its managers only)
  unit_id      text,
  term_id      text not null,
  -- ReportTable (src/contracts/school-reports.ts): numbers that passed the minimum group, no learner named
  report       jsonb not null check (jsonb_typeof(report) = 'object'),
  refreshed_by text not null,
  refreshed_at bigint not null,
  check ((audience = 'staff') = (kind = 'workload')),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);
create unique index if not exists report_snapshots_one on inst.report_snapshots (tenant_id, kind, coalesce(unit_id, ''), term_id);

-- ── the questionnaires ─────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.evaluation_forms (
  id         text primary key check (id ~ '^evf_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  unit_id    text,
  scope      text not null check (scope in ('school', 'unit')),
  title      text not null check (char_length(title) between 1 and 120),
  -- [Question] (src/contracts/school-reports.ts)
  questions  jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 30),
  status     text not null check (status in ('active', 'retired')),
  created_by text not null,
  created_at bigint not null,
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  check ((scope = 'school') = (unit_id is null)),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);
create index if not exists evaluation_forms_tenant on inst.evaluation_forms (tenant_id, status);

-- ── a questionnaire opened for a class ─────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.evaluations (
  id            text primary key check (id ~ '^ev_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  form_id       text not null references inst.evaluation_forms (id) on delete cascade,
  form_revision integer not null check (form_revision >= 1),
  title         text not null check (char_length(title) between 1 and 120),
  questions     jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 30),
  class_id      text not null,
  unit_id       text,
  -- the class's teachers when it opened: whose course it evaluates
  teacher_ids   text[] not null default '{}',
  opens_at      bigint not null,
  closes_at     bigint not null,
  status        text not null check (status in ('open', 'closed')),
  opened_by     text not null,
  opened_at     bigint not null,
  closed_by     text,
  closed_at     bigint,
  revision      integer not null default 1 check (revision >= 1),
  -- the learners who answered, counted as each answers (the ledger's insert) and never taken back: an erasure removes a
  -- learner's line of the ledger but keeps their anonymous answer, so the guard below counts this, not the ledger
  -- (phase-4 review S1-07)
  answered      integer not null default 0 check (answered >= 0),
  check (closes_at > opens_at and closes_at - opens_at <= 60::bigint * 86400000),
  check ((status = 'closed') = (closed_at is not null))
);
create index if not exists evaluations_class on inst.evaluations (tenant_id, class_id, opens_at);
-- a database that ran this file before phase-4 review S1-07 gets the count of who answered
alter table inst.evaluations add column if not exists answered integer not null default 0 check (answered >= 0);

-- who answered: a person and an evaluation, nothing else (no time, no key of an answer)
create table if not exists inst.evaluation_ledger (
  evaluation_id text not null references inst.evaluations (id) on delete cascade,
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  class_id      text not null,
  person_id     text not null,
  primary key (evaluation_id, person_id)
);

-- the answers: no person, no time; a random id
create table if not exists inst.evaluation_answers (
  id            text primary key check (id ~ '^eva_[A-Za-z0-9_-]{6,64}$'),
  evaluation_id text not null references inst.evaluations (id) on delete cascade,
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  class_id      text not null,
  -- {questionId: point | [option, …]}
  answer        jsonb not null check (jsonb_typeof(answer) = 'object')
);
create index if not exists evaluation_answers_eval on inst.evaluation_answers (tenant_id, evaluation_id);

-- free text: no person, no time of writing; shown to the course's teachers once a person approved it
create table if not exists inst.evaluation_comments (
  id            text primary key check (id ~ '^evc_[A-Za-z0-9_-]{6,64}$'),
  evaluation_id text not null references inst.evaluations (id) on delete cascade,
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  class_id      text not null,
  unit_id       text,
  question_id   text not null check (question_id ~ '^q[0-9]{1,3}$'),
  body          text not null check (char_length(body) between 1 and 2000),
  status        text not null check (status in ('pending', 'approved', 'rejected')),
  reviewed_by   text,
  reviewed_at   bigint,
  check ((status = 'pending') = (reviewed_at is null and reviewed_by is null))
);
create index if not exists evaluation_comments_eval on inst.evaluation_comments (tenant_id, evaluation_id, status);

-- ── exports: the receipt, never the content ────────────────────────────────────────────────────────────────────────────
create table if not exists inst.report_exports (
  id           text primary key check (id ~ '^xp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  kind         text not null check (kind in ('report_csv', 'report_sheet', 'oneroster_results', 'xapi')),
  -- ids and codes only
  params       jsonb not null check (jsonb_typeof(params) = 'object'),
  snapshot_id  text,
  rows         integer not null check (rows >= 0),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  requested_by text not null,
  requested_at bigint not null
);
create index if not exists report_exports_tenant on inst.report_exports (tenant_id, requested_at desc);

-- ── the database's answers ─────────────────────────────────────────────────────────────────────────────────────────────
-- may the person read an evaluation's results: a teacher of the course it evaluates, a manager, or whoever may manage
-- the class's unit
create or replace function inst.evaluation_reader(p_tenant text, p_evaluation text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant) and exists (
    select 1 from inst.evaluations e
     where e.tenant_id = p_tenant and e.id = p_evaluation
       and (inst.current_person() = any (e.teacher_ids)
            or inst.person_holds(p_tenant, array['owner', 'admin'])
            or inst.person_may_in_unit(p_tenant, e.unit_id, 'unit.manage')))
$$;
revoke all on function inst.evaluation_reader(text, text) from public;

-- how many learners answered (no one named): for the class's teachers, whoever oversees it, its unit's managers
create or replace function inst.evaluation_answer_count(p_tenant text, p_evaluation text) returns integer
  language sql stable security definer set search_path = inst, pg_temp as $$
  select case when exists (
      select 1 from inst.evaluations e
       where e.tenant_id = p_tenant and e.id = p_evaluation
         and (inst.evaluation_reader(p_tenant, p_evaluation) or inst.person_in_class(p_tenant, e.class_id, true)
              or inst.person_oversees_class(p_tenant, e.class_id)))
    then (select count(*)::integer from inst.evaluation_answers a where a.tenant_id = p_tenant and a.evaluation_id = p_evaluation)
    else null end
$$;
revoke all on function inst.evaluation_answer_count(text, text) from public;

-- the results are shown: closed (by a person, or its window passed at p_now), at least five answers, a reader asks
create or replace function inst.evaluation_shown(p_tenant text, p_evaluation text, p_now bigint) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.evaluation_reader(p_tenant, p_evaluation) and exists (
    select 1 from inst.evaluations e
     where e.tenant_id = p_tenant and e.id = p_evaluation and (e.status = 'closed' or e.closes_at <= p_now)
       and (select count(*) from inst.evaluation_answers a where a.tenant_id = p_tenant and a.evaluation_id = e.id) >= 5)
$$;
revoke all on function inst.evaluation_shown(text, text, bigint) from public;

-- the answers of an evaluation whose results are shown (else none)
create or replace function inst.evaluation_answer_rows(p_tenant text, p_evaluation text, p_now bigint) returns setof jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select a.answer from inst.evaluation_answers a
   where a.tenant_id = p_tenant and a.evaluation_id = p_evaluation and inst.evaluation_shown(p_tenant, p_evaluation, p_now)
   order by a.id
$$;
revoke all on function inst.evaluation_answer_rows(text, text, bigint) from public;

-- the approved free text of an evaluation whose results are shown (else none)
create or replace function inst.evaluation_comment_rows(p_tenant text, p_evaluation text, p_now bigint)
  returns table (id text, question_id text, body text)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select c.id, c.question_id, c.body from inst.evaluation_comments c
   where c.tenant_id = p_tenant and c.evaluation_id = p_evaluation and c.status = 'approved'
     and inst.evaluation_shown(p_tenant, p_evaluation, p_now)
   order by c.question_id, c.id
$$;
revoke all on function inst.evaluation_comment_rows(text, text, bigint) from public;

-- an answer only while the evaluation is open, and never more answers (or texts per question) than learners who answered:
-- the evaluation's count of them (`answered`), one more with each line of the ledger, which an erasure does not take back
-- (phase-4 review S1-07: counting the ledger, an erased learner's kept answer refused every later learner)
create or replace function inst.evaluation_answer_guard() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  answered bigint;
begin
  if tg_table_name = 'evaluation_ledger' then
    update inst.evaluations e set answered = e.answered + 1
     where e.id = new.evaluation_id and e.tenant_id = new.tenant_id and e.class_id = new.class_id and e.status = 'open';
    if not found then
      raise exception 'the evaluation is not open' using errcode = '23514', constraint = 'evaluation_not_open';
    end if;
    return new;
  end if;
  select e.answered into answered from inst.evaluations e
   where e.id = new.evaluation_id and e.tenant_id = new.tenant_id and e.class_id = new.class_id and e.status = 'open' for share;
  if not found then
    raise exception 'the evaluation is not open' using errcode = '23514', constraint = 'evaluation_not_open';
  end if;
  if tg_table_name = 'evaluation_answers' then
    if (select count(*) from inst.evaluation_answers a where a.evaluation_id = new.evaluation_id) >= answered then
      raise exception 'one answer per learner' using errcode = '23514', constraint = 'evaluation_one_answer';
    end if;
  elsif (select count(*) from inst.evaluation_comments c
          where c.evaluation_id = new.evaluation_id and c.question_id = new.question_id) >= answered then
    raise exception 'one text per learner and question' using errcode = '23514', constraint = 'evaluation_one_answer';
  end if;
  return new;
end $$;
revoke all on function inst.evaluation_answer_guard() from public;
drop trigger if exists evaluation_ledger_guard on inst.evaluation_ledger;
create trigger evaluation_ledger_guard before insert on inst.evaluation_ledger
  for each row execute function inst.evaluation_answer_guard();
drop trigger if exists evaluation_answers_guard on inst.evaluation_answers;
create trigger evaluation_answers_guard before insert on inst.evaluation_answers
  for each row execute function inst.evaluation_answer_guard();
drop trigger if exists evaluation_comments_guard on inst.evaluation_comments;
create trigger evaluation_comments_guard before insert on inst.evaluation_comments
  for each row execute function inst.evaluation_answer_guard();

-- a text is reviewed once, its words never change; an evaluation keeps its class, form and questions
create or replace function inst.evaluation_change_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.evaluations'::regclass) then
    return new;
  end if;
  if tg_table_name = 'evaluation_comments' then
    if old.status <> 'pending' or new.body <> old.body or new.evaluation_id <> old.evaluation_id or new.question_id <> old.question_id then
      raise exception 'a text is reviewed once' using errcode = '23514', constraint = 'comment_reviewed';
    end if;
  elsif new.class_id <> old.class_id or new.form_id <> old.form_id or new.questions <> old.questions
        or new.teacher_ids <> old.teacher_ids or new.opens_at <> old.opens_at or old.status = 'closed'
        or new.answered <> old.answered then
    raise exception 'an evaluation keeps its class and questions; a closed one never changes'
      using errcode = '23514', constraint = 'evaluation_same';
  end if;
  return new;
end $$;
revoke all on function inst.evaluation_change_guard() from public;
drop trigger if exists evaluation_change_guard on inst.evaluations;
create trigger evaluation_change_guard before update on inst.evaluations
  for each row execute function inst.evaluation_change_guard();
drop trigger if exists evaluation_comment_change_guard on inst.evaluation_comments;
create trigger evaluation_comment_change_guard before update on inst.evaluation_comments
  for each row execute function inst.evaluation_change_guard();

-- a write in the name of a person whose data in the tenant is being erased is refused (042's check)
do $$
declare
  t record;
begin
  for t in select * from (values ('report_snapshots', 'refreshed_by'), ('evaluation_forms', 'updated_by'), ('evaluations', 'opened_by'),
                                  ('evaluation_ledger', 'person_id'), ('report_exports', 'requested_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- ── the lists other files check, extended with what this one adds (048's inst.check_values) ────────────────────────────
do $$
declare
  v text[];
begin
  -- the tenant's feature switches (docs/adr/016)
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['school_reports', 'course_evaluation', 'report_exports']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

alter table inst.report_snapshots enable row level security;
alter table inst.evaluation_forms enable row level security;
alter table inst.evaluations enable row level security;
alter table inst.evaluation_ledger enable row level security;
alter table inst.evaluation_answers enable row level security;
alter table inst.evaluation_comments enable row level security;
alter table inst.report_exports enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.report_snapshots, inst.evaluation_forms, inst.evaluations to noema_app';
    execute 'grant select, insert on inst.evaluation_ledger, inst.evaluation_answers, inst.evaluation_comments, inst.report_exports to noema_app';
    execute 'grant update (status, reviewed_by, reviewed_at) on inst.evaluation_comments to noema_app';
    execute 'revoke delete, truncate on inst.report_snapshots, inst.evaluation_forms, inst.evaluations, inst.evaluation_ledger, inst.evaluation_answers, inst.evaluation_comments, inst.report_exports from noema_app';
    execute 'revoke update on inst.evaluation_ledger, inst.evaluation_answers, inst.report_exports from noema_app';
    execute 'grant execute on function inst.evaluation_reader(text, text), inst.evaluation_answer_count(text, text), inst.evaluation_shown(text, text, bigint), inst.evaluation_answer_rows(text, text, bigint), inst.evaluation_comment_rows(text, text, bigint) to noema_app';
  end if;
end $$;
