-- noema-api: a class's schedule (plan D1-SYL, docs/adr/080). The syllabus (a Roadmap attached to a class, with its steps
-- in order and the day each is taught), the publication schedule (a Roadmap or a step opens to the class's learners at a
-- wall-clock time of the tenant's time zone, kept with the instant it stands for), the timetable of a class (weekly slots
-- with a teacher and a room) and its meetings (one per slot on each school day of the class's calendar). A meeting holds
-- its room through a reservation of 042_school.sql (no double booking); a teacher and a class are never in two active
-- meetings at once (exclusion constraints); a cancelled meeting gives its room back. The API's role (noema_app) owns no
-- table, so row-level security applies (policies generated into 090_policies.sql from src/contracts/authz.ts). Runs after
-- 042 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 042 (019 brings btree_gist).

-- ── the syllabus ─────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.class_syllabi (
  tenant_id  text not null,
  class_id   text not null,
  roadmap_id text not null,
  -- [{stepId, title, on}] in the Roadmap's order; on: YYYY-MM-DD or null
  steps      jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 500),
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  primary key (tenant_id, class_id, roadmap_id),
  -- a syllabus is a Roadmap attached to the class (008_classroom.sql), and goes with it
  foreign key (class_id, roadmap_id) references inst.class_roadmaps (class_id, roadmap_id) on delete cascade,
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);

-- ── the publication schedule ─────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.content_releases (
  tenant_id    text not null,
  class_id     text not null,
  roadmap_id   text not null,
  -- '' for the whole Roadmap
  step_id      text not null default '' check (step_id = '' or step_id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  opens_on     date not null,
  opens_time   text not null check (opens_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  time_zone    text not null check (char_length(time_zone) between 1 and 64),
  opens_at     bigint not null,
  scheduled_by text not null,
  scheduled_at bigint not null,
  primary key (tenant_id, class_id, roadmap_id, step_id),
  foreign key (tenant_id, class_id, roadmap_id) references inst.class_syllabi (tenant_id, class_id, roadmap_id) on delete cascade
);
create index if not exists content_releases_opens on inst.content_releases (tenant_id, class_id, opens_at);

-- ── the timetable and its meetings ───────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.timetables (
  tenant_id  text not null,
  class_id   text not null,
  time_zone  text not null check (char_length(time_zone) between 1 and 64),
  from_day   date not null,
  until_day  date not null,
  -- [{id, weekday, starts, ends, teacherId, resourceId}]
  slots      jsonb not null check (jsonb_typeof(slots) = 'array' and jsonb_array_length(slots) <= 40),
  set_by     text not null,
  set_at     bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  check (until_day >= from_day and until_day - from_day < 400),
  primary key (tenant_id, class_id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);

create table if not exists inst.meetings (
  id             text primary key check (id ~ '^mt_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null,
  class_id       text not null,
  slot_id        text not null check (slot_id ~ '^ts_[A-Za-z0-9_-]{6,64}$'),
  day            date not null,
  starts_at      bigint not null,
  ends_at        bigint not null,
  teacher_id     text not null,
  resource_id    text,
  reservation_id text references inst.reservations (id),
  status         text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_by   text,
  cancelled_at   bigint,
  check (ends_at > starts_at and ends_at - starts_at <= 86400000),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((cancelled_at is null) = (cancelled_by is null)),
  check ((resource_id is null) = (reservation_id is null)),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade,
  foreign key (tenant_id, resource_id) references inst.resources (tenant_id, id)
);
create index if not exists meetings_class on inst.meetings (tenant_id, class_id, starts_at);
create index if not exists meetings_teacher on inst.meetings (tenant_id, teacher_id, starts_at);
create index if not exists meetings_resource on inst.meetings (tenant_id, resource_id, starts_at);
-- nobody teaches two lessons at once, and a class has one lesson at a time
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'meetings_teacher_no_overlap') then
    alter table inst.meetings add constraint meetings_teacher_no_overlap
      exclude using gist (tenant_id with =, teacher_id with =, int8range(starts_at, ends_at) with &&) where (status = 'active');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'meetings_class_no_overlap') then
    alter table inst.meetings add constraint meetings_class_no_overlap
      exclude using gist (tenant_id with =, class_id with =, int8range(starts_at, ends_at) with &&) where (status = 'active');
  end if;
end $$;

-- a meeting is only cancelled (its teacher is anonymised by the erasure); cancelling it gives its room back: its
-- reservation is cancelled with it, by the same person (a security definer: the reservation may be another's)
create or replace function inst.meeting_change() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.id <> old.id or new.tenant_id <> old.tenant_id or new.class_id <> old.class_id or new.slot_id <> old.slot_id
     or new.day <> old.day or new.starts_at <> old.starts_at or new.ends_at <> old.ends_at
     or new.resource_id is distinct from old.resource_id or new.reservation_id is distinct from old.reservation_id
     or (new.teacher_id <> old.teacher_id and new.teacher_id not like 'erased:%')
     or (old.status = 'cancelled' and new.status = 'active') then
    raise exception 'a meeting is only cancelled' using errcode = '23514';
  end if;
  if old.status = 'active' and new.status = 'cancelled' and new.reservation_id is not null then
    update inst.reservations set status = 'cancelled', cancelled_by = new.cancelled_by, cancelled_at = new.cancelled_at
     where id = new.reservation_id and status = 'active';
  end if;
  return new;
end $$;
revoke all on function inst.meeting_change() from public;
drop trigger if exists meeting_change on inst.meetings;
create trigger meeting_change before update on inst.meetings for each row execute function inst.meeting_change();

-- nobody writes in their own name while their data in the tenant is being erased (042's inst.school_write_allowed)
do $$
declare
  t record;
begin
  for t in select * from (values ('class_syllabi', 'updated_by'), ('content_releases', 'scheduled_by'), ('timetables', 'set_by'))
                         as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switch for all of this (docs/adr/016): feature 'schedule', added to what the switches accept now,
-- so that another migration adding its own feature (043 enrolment, 044 library, 045 sso…) keeps it
do $$
declare
  v text;
  vals text[];
begin
  select pg_get_constraintdef(c.oid) into v from pg_constraint c
   where c.conrelid = 'inst.feature_switches'::regclass and c.conname = 'feature_switches_feature_check';
  vals := array(select distinct m[1] from regexp_matches(coalesce(v, ''), '''([a-z_]+)''', 'g') as m);
  if not 'schedule' = any (vals) then vals := vals || 'schedule'::text; end if;
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;

alter table inst.class_syllabi enable row level security;
alter table inst.content_releases enable row level security;
alter table inst.timetables enable row level security;
alter table inst.meetings enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.class_syllabi, inst.timetables, inst.meetings to noema_app';
    execute 'grant select, insert, update, delete on inst.content_releases to noema_app';
    execute 'revoke delete, truncate on inst.class_syllabi, inst.timetables, inst.meetings from noema_app';
  end if;
end $$;
