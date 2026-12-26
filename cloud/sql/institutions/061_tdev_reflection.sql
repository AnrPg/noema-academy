-- noema-api: reflection with data and the teacher's advisor (plan TD1-SIM, code Τ4, docs/adr/099). A teacher's
-- reflections after their lessons (two taps and an optional private note, on a lesson of a class and/or a lesson plan)
-- and their advisor's weekly suggestions (one technique per ISO week: a derived record with its rules' version, the
-- teacher's own records it rests on and, once due, its measured outcome). Both are their teacher's alone: no manager, no
-- head teacher, no admin reads them (the generated policies, 090_policies.sql). Nothing is deleted but by erasure
-- (006_retention.sql); the person's export has them (inst.export_parts, 028_iam.sql). Writes take the erasure lock like
-- the rest of teacher development (inst.tdev_write_allowed, 038_phase3_r1.sql). Runs after 038 and before
-- 090_policies.sql. Idempotent: safe to run again. Needs 002, 034 to 038.

create table if not exists inst.tdev_reflections (
  id         text primary key check (id ~ '^rf_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  class_id   text,
  lesson_id  text check (lesson_id is null or lesson_id ~ '^al_[A-Za-z0-9_-]{6,64}$'),
  plan_id    text check (plan_id is null or plan_id ~ '^lp_[A-Za-z0-9_-]{6,64}$'),
  taught_at  bigint not null,
  subject    text check (subject is null or char_length(subject) between 1 and 120),
  terms      text[] not null default '{}' check (cardinality(terms) <= 40),
  went       text not null check (went in ('as_planned', 'partly', 'not_as_planned')),
  next_time  text not null check (next_time in ('keep', 'adjust', 'change')),
  -- the teacher's private note: theirs alone, in their export, never in an event, an audit entry or a log
  note       text check (note is null or char_length(note) between 1 and 500),
  created_at bigint not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  check (lesson_id is not null or plan_id is not null),
  unique (tenant_id, id)
);
create index if not exists tdev_reflections_person on inst.tdev_reflections (tenant_id, person_id, taught_at);
-- one reflection per lesson per teacher; a plan taught without a lesson, one per plan
create unique index if not exists tdev_reflections_lesson on inst.tdev_reflections (tenant_id, person_id, lesson_id)
  where lesson_id is not null;
create unique index if not exists tdev_reflections_plan on inst.tdev_reflections (tenant_id, person_id, plan_id)
  where lesson_id is null;

-- recording again keeps the teacher, the class, the lesson, the plan and the first recording; the revision moves on by
-- one. The tables' owner (an erasure) is not checked
create or replace function inst.tdev_reflection_forward() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.tdev_reflections'::regclass) then
    return new;
  end if;
  if new.person_id <> old.person_id or new.tenant_id <> old.tenant_id or new.class_id is distinct from old.class_id
     or new.lesson_id is distinct from old.lesson_id or new.plan_id is distinct from old.plan_id
     or new.created_at <> old.created_at then
    raise exception 'a reflection keeps its teacher, lesson and plan' using errcode = '23514';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'a save moves the revision on by one' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tdev_reflection_forward() from public;
drop trigger if exists tdev_reflection_forward on inst.tdev_reflections;
create trigger tdev_reflection_forward before update on inst.tdev_reflections
  for each row execute function inst.tdev_reflection_forward();

create table if not exists inst.tdev_advisor_suggestions (
  id               text primary key check (id ~ '^adv_[A-Za-z0-9_-]{6,64}$'),
  tenant_id        text not null references inst.tenants (id) on delete cascade,
  person_id        text not null,
  week             text not null check (week ~ '^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$'),
  week_start       bigint not null,
  pattern          text not null check (pattern ~ '^[a-z][a-z_]{2,63}$'),
  term             text not null check (char_length(term) between 1 and 80),
  axis             text not null check (char_length(axis) between 1 and 80),
  scenario_id      text not null check (scenario_id ~ '^[a-z][a-z0-9-]{2,60}$'),
  evidence_size    integer not null check (evidence_size >= 1),
  evidence_classes integer not null check (evidence_classes >= 0),
  -- the teacher's own records it rests on: ids only, never a learner
  evidence_ids     text[] not null default '{}' check (cardinality(evidence_ids) <= 50),
  engine_version   text not null check (engine_version ~ '^advisor@\d+\.\d+\.\d+$'),
  -- the advisor's decision as the L2 framework records it (docs/adr/024): never a score, rank or grade of the teacher
  decision         jsonb not null check (jsonb_typeof(decision) = 'object'),
  outcome_value    smallint check (outcome_value in (0, 1)),
  outcome_at       bigint,
  created_at       bigint not null,
  check ((outcome_value is null) = (outcome_at is null)),
  unique (tenant_id, person_id, week)
);
create index if not exists tdev_advisor_suggestions_person on inst.tdev_advisor_suggestions (tenant_id, person_id, week_start);

-- a suggestion is a proposal kept as it was made: only its outcome is written, once
create or replace function inst.tdev_advice_forward() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.tdev_advisor_suggestions'::regclass) then
    return new;
  end if;
  if (to_jsonb(new) - 'outcome_value' - 'outcome_at') <> (to_jsonb(old) - 'outcome_value' - 'outcome_at') then
    raise exception 'a suggestion is kept as it was made' using errcode = '23514';
  end if;
  if old.outcome_value is not null then
    raise exception 'its outcome is written once' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tdev_advice_forward() from public;
drop trigger if exists tdev_advice_forward on inst.tdev_advisor_suggestions;
create trigger tdev_advice_forward before update on inst.tdev_advisor_suggestions
  for each row execute function inst.tdev_advice_forward();

-- the erasure lock (038): nothing of the person's is written while their data in the tenant is being erased
drop trigger if exists tdev_reflection_erasing on inst.tdev_reflections;
create trigger tdev_reflection_erasing before insert or update on inst.tdev_reflections
  for each row execute function inst.tdev_write_allowed();
drop trigger if exists tdev_advice_erasing on inst.tdev_advisor_suggestions;
create trigger tdev_advice_erasing before insert or update on inst.tdev_advisor_suggestions
  for each row execute function inst.tdev_write_allowed();

alter table inst.tdev_reflections enable row level security;
alter table inst.tdev_advisor_suggestions enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.tdev_reflections to noema_app';
    execute 'revoke delete on inst.tdev_reflections from noema_app';
    execute 'grant select, insert, update on inst.tdev_advisor_suggestions to noema_app';
    execute 'revoke delete on inst.tdev_advisor_suggestions from noema_app';
  end if;
end $$;
