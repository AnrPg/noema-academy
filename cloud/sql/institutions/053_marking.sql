-- noema-api: marking a school's exams (plan S1-MARK, docs/adr/089). An exam's marking setup (blind or not, the markers by
-- question or by paper, a second marking of a sample, rubrics per item; finalised, released), its scripts (the anonymous
-- code of each learner's sitting — the only row that joins a code to a learner — and the result once final), the
-- responses (under a code, never a learner), every score given (never changed: a later one names the one it replaces),
-- appeals, the item analyses and the flags they raise on items' versions. Builds on 051_exams.sql (sittings, variants,
-- item versions). The API's role (noema_app) owns no table, so row-level security applies (policies generated into
-- 090_policies.sql from src/contracts/authz.ts). Runs after 051 and before 090_policies.sql. Idempotent: safe to run
-- again. Needs 002 to 051.

create table if not exists inst.exam_marking (
  tenant_id      text not null,
  exam_id        text not null,
  -- the exam's class and unit again: the row rules ask about them
  class_id       text,
  unit_id        text,
  blind          boolean not null default true,
  allocation     text not null default 'question' check (allocation in ('question', 'paper')),
  -- every marker (the pool and those of the cells' rules): who reads the setup besides the staff
  markers        text[] not null default '{}' check (cardinality(markers) <= 50),
  -- [{outcomeId, level, markers}]
  rules          jsonb not null default '[]' check (jsonb_typeof(rules) = 'array'),
  -- [{itemId, criteria}]
  rubrics        jsonb not null default '[]' check (jsonb_typeof(rubrics) = 'array'),
  -- {percent, threshold}
  second         jsonb check (second is null or jsonb_typeof(second) = 'object'),
  appeal_days    integer not null default 10 check (appeal_days between 1 and 60),
  status         text not null default 'marking' check (status in ('marking', 'finalised', 'released')),
  revealed_at    bigint,
  revealed_by    text,
  revealed_early boolean not null default false,
  revealed_reason text not null default '' check (char_length(revealed_reason) <= 2000),
  finalised_at   bigint,
  finalised_by   text,
  released_at    bigint,
  released_by    text,
  category       text,
  updated_by     text not null,
  updated_at     bigint not null,
  revision       integer not null default 1 check (revision >= 1),
  check ((revealed_at is null) = (revealed_by is null)),
  check (status = 'marking' or finalised_at is not null),
  check (status <> 'released' or released_at is not null),
  primary key (tenant_id, exam_id),
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);

create table if not exists inst.exam_scripts (
  tenant_id  text not null,
  exam_id    text not null,
  class_id   text,
  unit_id    text,
  learner_id text not null,
  code       text not null check (code ~ '^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$'),
  variant_id text references inst.exam_variants (id) on delete set null,
  status     text not null default 'marking' check (status in ('marking', 'final', 'released')),
  -- [{position, itemId, version, points, max}] once final
  items      jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  total      numeric,
  max        numeric,
  comparable boolean not null default true,
  -- the gradebook entries written for it (022's grade_entries), the latest last
  entries    text[] not null default '{}',
  released_at  bigint,
  appeal_until bigint,
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  check (status = 'marking' or (total is not null and max is not null)),
  check (status <> 'released' or (released_at is not null and appeal_until is not null)),
  primary key (tenant_id, exam_id, learner_id),
  unique (tenant_id, exam_id, code),
  foreign key (tenant_id, exam_id, learner_id) references inst.exam_sittings (tenant_id, exam_id, learner_id) on delete cascade
);
create index if not exists exam_scripts_learner on inst.exam_scripts (tenant_id, learner_id);

create table if not exists inst.exam_responses (
  tenant_id    text not null,
  exam_id      text not null,
  class_id     text,
  unit_id      text,
  code         text not null,
  position     integer not null check (position between 1 and 200),
  item_id      text not null,
  version      integer not null check (version >= 1),
  kind         text not null check (kind in ('choice', 'short', 'open', 'task')),
  outcome_id   text not null,
  level        text not null,
  max          numeric not null check (max >= 0),
  item_values  jsonb not null default '{}' check (jsonb_typeof(item_values) = 'object'),
  option_order jsonb not null default '[]' check (jsonb_typeof(option_order) = 'array'),
  -- {choices} or {text}; null: not answered
  answer       jsonb check (answer is null or jsonb_typeof(answer) = 'object'),
  markers      text[] not null default '{}' check (cardinality(markers) <= 50),
  second       boolean not null default false,
  recorded_by  text not null,
  recorded_at  bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  primary key (tenant_id, exam_id, code, position),
  foreign key (tenant_id, exam_id, code) references inst.exam_scripts (tenant_id, exam_id, code) on delete cascade
);
create index if not exists exam_responses_markers on inst.exam_responses using gin (markers);

create table if not exists inst.exam_scores (
  id         text primary key check (id ~ '^xk_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null,
  exam_id    text not null,
  class_id   text,
  unit_id    text,
  code       text not null,
  position   integer not null,
  round      text not null check (round in ('auto', 'first', 'second', 'moderation', 'appeal')),
  points     numeric not null check (points >= 0),
  levels     jsonb check (levels is null or jsonb_typeof(levels) = 'object'),
  note       text not null default '' check (char_length(note) <= 2000),
  replaces   text references inst.exam_scores (id) on delete cascade,
  reason     text not null default '' check (char_length(reason) <= 2000),
  markers    text[] not null default '{}',
  marked_by  text not null,
  marked_at  bigint not null,
  -- a mark that replaces another, an agreed mark and a regrade each say why
  check ((replaces is null and round not in ('moderation', 'appeal')) or char_length(btrim(reason)) > 0),
  foreign key (tenant_id, exam_id, code, position) references inst.exam_responses (tenant_id, exam_id, code, position) on delete cascade
);
create index if not exists exam_scores_response on inst.exam_scores (tenant_id, exam_id, code, position, marked_at);

-- a score names the response's markers as they stand (a marker sees only the responses given to them, and the exam's
-- staff every one): one cannot name oneself to mark a response that is not one's own
create or replace function inst.exam_score_markers() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from inst.exam_responses r
                  where r.tenant_id = new.tenant_id and r.exam_id = new.exam_id and r.code = new.code
                    and r.position = new.position and r.markers = new.markers) then
    raise exception 'a score names the markers of a response the person may read' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists exam_scores_markers on inst.exam_scores;
create trigger exam_scores_markers before insert on inst.exam_scores for each row execute function inst.exam_score_markers();

create table if not exists inst.exam_appeals (
  id          text primary key check (id ~ '^xa_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null,
  exam_id     text not null,
  class_id    text,
  unit_id     text,
  learner_id  text not null,
  position    integer not null,
  reason      text not null check (char_length(reason) between 1 and 2000),
  filed_by    text not null,
  filed_at    bigint not null,
  status      text not null default 'submitted' check (status in ('submitted', 'under_review', 'upheld', 'rejected')),
  reviewer_id text,
  same_marker boolean not null default false,
  before      numeric not null,
  after       numeric,
  score_id    text references inst.exam_scores (id) on delete set null,
  decision    text not null default '' check (char_length(decision) <= 2000),
  decided_by  text,
  decided_at  bigint,
  updated_by  text not null,
  updated_at  bigint not null,
  revision    integer not null default 1 check (revision >= 1),
  check (status in ('submitted') or reviewer_id is not null),
  check (status not in ('upheld', 'rejected') or (decided_by is not null and char_length(btrim(decision)) > 0)),
  foreign key (tenant_id, exam_id, learner_id) references inst.exam_scripts (tenant_id, exam_id, learner_id) on delete cascade
);
create index if not exists exam_appeals_exam on inst.exam_appeals (tenant_id, exam_id, status);
create index if not exists exam_appeals_learner on inst.exam_appeals (tenant_id, learner_id);

create table if not exists inst.exam_item_analyses (
  tenant_id   text not null,
  exam_id     text not null,
  class_id    text,
  unit_id     text,
  run         integer not null check (run >= 1),
  scripts     integer not null check (scripts >= 0),
  suppressed  boolean not null,
  -- ItemStat[] and VariantStat[] (figures in thousandths; none for a group under 5)
  items       jsonb not null check (jsonb_typeof(items) = 'array'),
  variants    jsonb not null check (jsonb_typeof(variants) = 'array'),
  computed_by text not null,
  computed_at bigint not null,
  primary key (tenant_id, exam_id, run),
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);

create table if not exists inst.exam_item_flags (
  tenant_id   text not null,
  item_id     text not null,
  version     integer not null,
  exam_id     text not null,
  flag        text not null check (flag in ('too_easy', 'too_hard', 'negative_discrimination', 'low_discrimination', 'distractor_unused')),
  value       integer not null,
  status      text not null default 'open' check (status in ('open', 'accepted', 'dismissed', 'cleared')),
  note        text not null default '' check (char_length(note) <= 2000),
  raised_by   text not null,
  raised_at   bigint not null,
  reviewed_by text,
  reviewed_at bigint,
  primary key (tenant_id, item_id, version, exam_id, flag),
  foreign key (tenant_id, item_id, version) references inst.exam_item_versions (tenant_id, item_id, version) on delete cascade,
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);

-- nobody writes in their own name while their data in the tenant is being erased (042's inst.school_write_allowed)
do $$
declare
  t record;
begin
  for t in select * from (values ('exam_marking', 'updated_by'), ('exam_scripts', 'updated_by'), ('exam_responses', 'recorded_by'),
                                  ('exam_scores', 'marked_by'), ('exam_appeals', 'filed_by'), ('exam_item_analyses', 'computed_by'),
                                  ('exam_item_flags', 'raised_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

alter table inst.exam_marking enable row level security;
alter table inst.exam_scripts enable row level security;
alter table inst.exam_responses enable row level security;
alter table inst.exam_scores enable row level security;
alter table inst.exam_appeals enable row level security;
alter table inst.exam_item_analyses enable row level security;
alter table inst.exam_item_flags enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.exam_marking, inst.exam_scripts, inst.exam_responses, inst.exam_appeals, inst.exam_item_flags to noema_app';
    execute 'grant select, insert on inst.exam_scores, inst.exam_item_analyses to noema_app';
    execute 'revoke delete, truncate on inst.exam_marking, inst.exam_scripts, inst.exam_responses, inst.exam_scores, inst.exam_appeals, inst.exam_item_analyses, inst.exam_item_flags from noema_app';
    execute 'revoke update on inst.exam_scores, inst.exam_item_analyses from noema_app';
  end if;
end $$;
