-- noema-api: the diagnosis after an exam's score is final (plan LX-EXAM, docs/adr/090). An exam's diagnosis map (the
-- misconceptions its choice items' distractors show, the outcomes its rubric's criteria show) and each learner's diagnosis
-- per learning outcome, made only from final results (S1-MARK's ScoreFinalised) and never changing a mark: a draft the
-- exam's staff read, until a person approves it; then the learner and their guardians read it too. The API's role
-- (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts). Runs after 051 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 051.

create table if not exists inst.exam_diagnosis_maps (
  tenant_id   text not null,
  exam_id     text not null,
  -- the exam's class and unit again: the row rules ask about them
  class_id    text,
  unit_id     text,
  -- [{itemId, version, option, misconception, subtype}]
  distractors jsonb not null default '[]' check (jsonb_typeof(distractors) = 'array' and jsonb_array_length(distractors) <= 500),
  -- [{criterion, outcomes}]
  criteria    jsonb not null default '[]' check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) <= 100),
  updated_by  text not null,
  updated_at  bigint not null,
  revision    integer not null default 1 check (revision >= 1),
  primary key (tenant_id, exam_id),
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);

create table if not exists inst.exam_diagnoses (
  tenant_id    text not null,
  exam_id      text not null,
  -- the learner's class (a unit's exam names it, so its teachers see their learners) and the exam's unit
  class_id     text,
  unit_id      text,
  learner_id   text not null,
  -- the finalisation it was made from: a regrade finalises again (round + 1) and the diagnosis is made again
  finalised_at bigint not null,
  round        integer not null check (round >= 1),
  comparable   boolean not null default true,
  -- [{outcomeId, independent, supported, state, misconceptions, nextStep}]
  outcomes     jsonb not null check (jsonb_typeof(outcomes) = 'array'),
  -- [{criterion, title, level, levelLabel, points, maxPoints, outcomes, supported, strength, nextStep}]
  criteria     jsonb not null default '[]' check (jsonb_typeof(criteria) = 'array'),
  status       text not null default 'draft' check (status in ('draft', 'approved')),
  note         text check (note is null or char_length(note) <= 2000),
  computed_by  text not null,
  computed_at  bigint not null,
  approved_by  text,
  approved_at  bigint,
  updated_by   text not null,
  updated_at   bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  -- approved by a person, with the time: both or neither
  check ((status = 'approved') = (approved_by is not null) and (approved_by is null) = (approved_at is null)),
  primary key (tenant_id, exam_id, learner_id),
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);
create index if not exists exam_diagnoses_learner on inst.exam_diagnoses (tenant_id, learner_id);

-- nobody writes in their own name while their data in the tenant is being erased (042's inst.school_write_allowed)
do $$
declare
  t record;
begin
  for t in select * from (values ('exam_diagnosis_maps', 'updated_by'), ('exam_diagnoses', 'updated_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switch (docs/adr/016): feature 'exam_diagnosis', and every feature of phase 4 so far, so that the
-- list is whole whatever order the files ran in (048's inst.check_values reads it)
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm', 'exams',
             'exam_diagnosis']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

alter table inst.exam_diagnosis_maps enable row level security;
alter table inst.exam_diagnoses enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.exam_diagnosis_maps, inst.exam_diagnoses to noema_app';
    execute 'revoke delete, truncate on inst.exam_diagnosis_maps, inst.exam_diagnoses from noema_app';
  end if;
end $$;
