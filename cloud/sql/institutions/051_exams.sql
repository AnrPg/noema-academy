-- noema-api: a school's exams (plan S1-ASM, docs/adr/085). The item bank (items kept by a unit or the whole school,
-- shared with other units, each with its versions — a version never changes), the exams of a term (a header every member
-- reads; the plan — blueprint, delivery, rubric, seed — only the exam's staff read), the variants drawn for an exam, its
-- sittings (one per learner: the variant, the minutes, a room of their own, the accommodations applied, sealed, and
-- whether the result is comparable) and the marks of its oral and practical sheets. An exam holds its rooms through
-- reservations of 042_school.sql (no double booking). The API's role (noema_app) owns no table, so row-level security
-- applies (policies generated into 090_policies.sql from src/contracts/authz.ts). Runs after 048 and before
-- 090_policies.sql. Idempotent: safe to run again. Needs 002 to 048.

-- ── the item bank ────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.exam_items (
  id          text primary key check (id ~ '^xi_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  -- null: the whole school; it reaches every class below the unit, and below each unit it is shared with
  unit_id     text,
  shared_with text[] not null default '{}' check (cardinality(shared_with) <= 50),
  family      text check (family is null or family ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  status      text not null default 'active' check (status in ('active', 'retired')),
  version     integer not null check (version >= 1),
  created_by  text not null,
  created_at  bigint not null,
  updated_by  text not null,
  updated_at  bigint not null,
  unique (tenant_id, id),
  foreign key (unit_id) references inst.org_units (id)
);
create index if not exists exam_items_unit on inst.exam_items (tenant_id, unit_id);
create index if not exists exam_items_shared on inst.exam_items using gin (shared_with);

create table if not exists inst.exam_item_versions (
  tenant_id  text not null,
  item_id    text not null,
  version    integer not null check (version >= 1),
  -- {kind, stem, options, key, points, outcomes, levels, difficulty, params, tags}
  content    jsonb not null check (jsonb_typeof(content) = 'object'),
  made_by    text not null,
  made_at    bigint not null,
  primary key (tenant_id, item_id, version),
  foreign key (tenant_id, item_id) references inst.exam_items (tenant_id, id) on delete cascade
);

-- ── exams ────────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.exams (
  id           text primary key check (id ~ '^ex_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  -- a period of kind term (042): checked by the application, as a calendar's periods are replaced when it is redefined
  term_id      text not null check (term_id ~ '^cp_[A-Za-z0-9_-]{6,64}$'),
  class_id     text,
  unit_id      text references inst.org_units (id),
  title        text not null check (char_length(title) between 1 and 200),
  kind         text not null check (kind in ('written', 'oral', 'practical')),
  measures     text[] not null default '{}',
  minutes      integer not null check (minutes between 1 and 600),
  day          date,
  starts       text check (starts is null or starts ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  starts_at    bigint,
  time_zone    text,
  rooms        text[] not null default '{}' check (cardinality(rooms) <= 20),
  reservations text[] not null default '{}',
  status       text not null default 'draft' check (status in ('draft', 'scheduled', 'cancelled')),
  created_by   text not null,
  created_at   bigint not null,
  updated_by   text not null,
  updated_at   bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  check (class_id is not null or unit_id is not null),
  check ((day is null) = (starts_at is null) and (day is null) = (starts is null) and (day is null) = (time_zone is null)),
  check (status <> 'scheduled' or day is not null),
  unique (tenant_id, id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists exams_term on inst.exams (tenant_id, term_id);
create index if not exists exams_class on inst.exams (tenant_id, class_id, starts_at);
create index if not exists exams_unit on inst.exams (tenant_id, unit_id, starts_at);
create index if not exists exams_start on inst.exams (tenant_id, starts_at);

create table if not exists inst.exam_plans (
  tenant_id  text not null,
  exam_id    text not null,
  -- the exam's class and unit again: the row rules ask about them
  class_id   text,
  unit_id    text,
  blueprint  jsonb check (blueprint is null or jsonb_typeof(blueprint) = 'object'),
  delivery   jsonb not null check (jsonb_typeof(delivery) = 'object'),
  rubric     jsonb not null default '[]' check (jsonb_typeof(rubric) = 'array'),
  seed       text not null check (char_length(seed) between 8 and 64),
  generation integer not null default 0 check (generation >= 0),
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  primary key (tenant_id, exam_id),
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);

create table if not exists inst.exam_variants (
  id           text primary key check (id ~ '^xv_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null,
  exam_id      text not null,
  class_id     text,
  unit_id      text,
  generation   integer not null check (generation >= 1),
  number       integer not null check (number >= 1),
  seed         text not null,
  -- [{itemId, version, outcomeId, level, difficulty, points, family, values, order}]
  items        jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 200),
  difficulty   integer not null,
  points       numeric not null,
  generated_by text not null,
  generated_at bigint not null,
  unique (tenant_id, exam_id, number),
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);

-- ── sittings and the marks of a sheet: S1-MARK hangs responses, marks and appeals on (exam_id, learner_id) ─────────────
create table if not exists inst.exam_sittings (
  tenant_id     text not null,
  exam_id       text not null,
  class_id      text,
  unit_id       text,
  learner_id    text not null,
  variant_id    text references inst.exam_variants (id) on delete set null,
  minutes       integer not null check (minutes between 1 and 1800),
  room_id       text,
  -- the accommodations applied (AppliedAccommodation[]), sealed with the student record's key (S1-ENR): never open here
  accommodations_sealed text,
  accommodated  boolean not null default false,
  comparable    boolean not null default true,
  pending       boolean not null default false,
  oral_check    boolean not null default false,
  status        text not null default 'planned' check (status in ('planned', 'started', 'done', 'absent')),
  oral_started_at bigint,
  updated_by    text not null,
  updated_at    bigint not null,
  revision      integer not null default 1 check (revision >= 1),
  primary key (tenant_id, exam_id, learner_id),
  foreign key (tenant_id, exam_id) references inst.exams (tenant_id, id) on delete cascade
);
create index if not exists exam_sittings_learner on inst.exam_sittings (tenant_id, learner_id);

create table if not exists inst.exam_marks (
  tenant_id   text not null,
  exam_id     text not null,
  class_id    text,
  unit_id     text,
  learner_id  text not null,
  sheet       text not null check (sheet in ('exam', 'check')),
  criterion   text not null check (criterion ~ '^[A-Za-z0-9_-]{1,40}$'),
  level       text not null check (level ~ '^[A-Za-z0-9_-]{1,40}$'),
  points      numeric not null,
  note        text not null default '' check (char_length(note) <= 2000),
  marked_by   text not null,
  marked_at   bigint not null,
  recorded_at bigint not null,
  primary key (tenant_id, exam_id, learner_id, sheet, criterion),
  foreign key (tenant_id, exam_id, learner_id) references inst.exam_sittings (tenant_id, exam_id, learner_id) on delete cascade
);

-- nobody writes in their own name while their data in the tenant is being erased (042's inst.school_write_allowed)
do $$
declare
  t record;
begin
  for t in select * from (values ('exam_items', 'created_by'), ('exam_item_versions', 'made_by'), ('exams', 'created_by'),
                                  ('exam_plans', 'updated_by'), ('exam_variants', 'generated_by'), ('exam_sittings', 'updated_by'),
                                  ('exam_marks', 'marked_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switch (docs/adr/016): feature 'exams', and every feature of phase 4 so far, so that the list is
-- whole whatever order the files ran in (048's inst.check_values reads it)
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm', 'exams']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

alter table inst.exam_items enable row level security;
alter table inst.exam_item_versions enable row level security;
alter table inst.exams enable row level security;
alter table inst.exam_plans enable row level security;
alter table inst.exam_variants enable row level security;
alter table inst.exam_sittings enable row level security;
alter table inst.exam_marks enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.exam_items, inst.exams, inst.exam_plans, inst.exam_sittings, inst.exam_marks to noema_app';
    execute 'grant select, insert on inst.exam_item_versions to noema_app';
    execute 'grant select, insert, delete on inst.exam_variants to noema_app';
    execute 'revoke delete, truncate on inst.exam_items, inst.exam_item_versions, inst.exams, inst.exam_plans, inst.exam_sittings, inst.exam_marks from noema_app';
    execute 'revoke update, truncate on inst.exam_item_versions, inst.exam_variants from noema_app';
  end if;
end $$;
