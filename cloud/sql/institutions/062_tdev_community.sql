-- noema-api: the teacher's progress and community (plan TD1-SIM, code Τ5, docs/adr/100). A teacher's study entries of
-- the pedagogy catalogue's units (raw data, with their runs of 034 and their published plans of 033), the progress records
-- folded from them (derived: the engine version, when, through when and from which rows; never changed, the latest per
-- unit is current and the older ones its history), the head that says where the fold stands, and the training badges
-- (an unsigned Open Badges 3.0 body: signing is C1-CRED's). Peer observations with the common rubric, read only by the
-- person observed and the observer. Practice groups per subject, open to the tenant's teaching staff.
-- The API's role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts). An observer is told through the notifications of 010_notify.sql (kind tdev.observation).
-- Nothing is deleted but by erasure (006_retention.sql), except leaving a group.
-- Runs after 060 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 038.

-- ── progress ───────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.tdev_studies (
  id         text primary key check (id ~ '^tst_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  unit       text not null check (unit ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  kind       text not null check (kind in ('learned', 'reviewed')),
  at         bigint not null
);
create index if not exists tdev_studies_person on inst.tdev_studies (tenant_id, person_id, at);

create table if not exists inst.tdev_progress (
  id          text primary key check (id ~ '^tpr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  person_id   text not null,
  -- a catalogue term, or '' for the overall record
  unit        text not null check (unit = '' or unit ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  engine      text not null check (char_length(engine) between 1 and 40),
  computed_at bigint not null,
  through     bigint not null,
  state       jsonb not null check (jsonb_typeof(state) = 'object'),
  sources     jsonb not null check (jsonb_typeof(sources) = 'object')
);
create index if not exists tdev_progress_current on inst.tdev_progress (tenant_id, person_id, unit, computed_at desc, id desc);

create table if not exists inst.tdev_progress_heads (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  person_id    text not null,
  engine       text not null check (char_length(engine) between 1 and 40),
  stamp        jsonb not null check (jsonb_typeof(stamp) = 'object'),
  refreshed_at bigint not null,
  primary key (tenant_id, person_id)
);

create table if not exists inst.tdev_badges (
  id         text primary key check (id ~ '^tbg_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  unit       text not null check (unit ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  criteria   text not null check (char_length(criteria) between 1 and 40),
  issued_at  bigint not null,
  record_id  text not null,
  credential jsonb not null check (jsonb_typeof(credential) = 'object'),
  constraint tdev_badges_once unique (tenant_id, person_id, unit, criteria)
);

-- ── peer observation ───────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.tdev_observations (
  id             text primary key check (id ~ '^tob_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null references inst.tenants (id) on delete cascade,
  -- the teacher observed, who asked
  person_id      text not null,
  observer_id    text not null,
  kind           text not null check (kind in ('peer', 'mentor')),
  -- the lesson observed: a class the person teaches and when the lesson starts (both or neither), with the class's
  -- title copied, as the plan's (the observer may read neither)
  class_id       text,
  lesson_at      bigint,
  class_title    text check (class_title is null or char_length(class_title) <= 200),
  plan_id        text check (plan_id is null or plan_id ~ '^lp_[A-Za-z0-9_-]{6,64}$'),
  plan_title     text check (plan_title is null or char_length(plan_title) <= 200),
  focus          text[] not null check (cardinality(focus) between 1 and 6),
  rubric         text not null,
  rubric_version text not null check (rubric_version ~ '^\d+\.\d+\.\d+$'),
  status         text not null check (status in ('requested', 'declined', 'submitted')),
  -- [{criterion, level 1…4, evidence}]: the observer's, once submitted
  notes          jsonb not null default '[]'::jsonb check (jsonb_typeof(notes) = 'array' and jsonb_array_length(notes) <= 6),
  comment        text check (comment is null or char_length(comment) <= 2000),
  requested_at   bigint not null,
  answered_at    bigint,
  revision       integer not null check (revision >= 1),
  check (person_id <> observer_id),
  check ((status = 'requested') = (answered_at is null)),
  check (status = 'submitted' or (jsonb_array_length(notes) = 0 and comment is null)),
  constraint tdev_observations_lesson check ((lesson_at is null) = (class_id is null))
);
-- UI-6: a lesson is named by its class and start, not by an attendance sheet (lesson_id, dropped with its check)
alter table inst.tdev_observations drop column if exists lesson_id;
alter table inst.tdev_observations add column if not exists class_title text
  check (class_title is null or char_length(class_title) <= 200);
alter table inst.tdev_observations add column if not exists plan_title text
  check (plan_title is null or char_length(plan_title) <= 200);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tdev_observations_lesson') then
    alter table inst.tdev_observations add constraint tdev_observations_lesson check ((lesson_at is null) = (class_id is null));
  end if;
end $$;
create index if not exists tdev_observations_person on inst.tdev_observations (tenant_id, person_id, requested_at);
create index if not exists tdev_observations_observer on inst.tdev_observations (tenant_id, observer_id, requested_at);

-- a request starts open at revision 1; an answer keeps who and what the observation is about and moves the revision by one
create or replace function inst.tdev_observation_rules() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'requested' or new.revision <> 1 or new.answered_at is not null then
      raise exception 'an observation starts as an open request' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.tenant_id <> old.tenant_id or new.person_id <> old.person_id or new.kind <> old.kind
     or new.class_id is distinct from old.class_id or new.lesson_at is distinct from old.lesson_at
     or new.class_title is distinct from old.class_title or new.plan_id is distinct from old.plan_id
     or new.plan_title is distinct from old.plan_title or new.focus <> old.focus
     or new.rubric <> old.rubric or new.rubric_version <> old.rubric_version or new.requested_at <> old.requested_at then
    raise exception 'an observation keeps who and what it is about' using errcode = '23514';
  end if;
  -- only the erasure's anonymising write changes the observer (to an id linked to nobody: 006_retention.sql)
  if new.observer_id <> old.observer_id and new.observer_id not like 'erased:%' then
    raise exception 'an observation keeps its observer' using errcode = '23514';
  end if;
  if new.observer_id = old.observer_id and new.revision <> old.revision + 1 then
    raise exception 'an answer moves the revision on by one' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tdev_observation_rules() from public;
drop trigger if exists tdev_observation_rules on inst.tdev_observations;
create trigger tdev_observation_rules before insert or update on inst.tdev_observations
  for each row execute function inst.tdev_observation_rules();

-- ── practice groups ────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.tdev_practice_groups (
  id          text primary key check (id ~ '^tpg_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  subject     text not null check (char_length(subject) between 1 and 80),
  subject_key text not null check (char_length(subject_key) between 1 and 80),
  created_by  text not null,
  created_at  bigint not null,
  unique (tenant_id, id),
  constraint tdev_practice_groups_subject unique (tenant_id, subject_key)
);

create table if not exists inst.tdev_group_members (
  tenant_id text not null,
  group_id  text not null,
  person_id text not null,
  joined_at bigint not null,
  primary key (group_id, person_id),
  foreign key (tenant_id, group_id) references inst.tdev_practice_groups (tenant_id, id) on delete cascade
);
create index if not exists tdev_group_members_person on inst.tdev_group_members (tenant_id, person_id);

-- ── colleagues ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The tenant's teaching staff (active owners, admins, teachers) among the people named, with their display names: a
-- teacher may not read another's membership, but needs a colleague's name to ask them to observe and to see who is in a
-- practice group. Answered only to an active member of the teaching staff.
create or replace function inst.tdev_colleagues(p_tenant text, p_people text[])
  returns table (person_id text, display_name text, roles text[])
  language sql stable security definer set search_path = inst, pg_temp as $$
  select m.person_id, m.display_name, m.roles
    from inst.memberships m
   where inst.person_holds(p_tenant, array['owner', 'admin', 'teacher'])
     and m.tenant_id = p_tenant and m.person_id = any (p_people) and m.status = 'active'
     and m.roles && array['owner', 'admin', 'teacher']
   order by m.person_id
$$;
revoke all on function inst.tdev_colleagues(text, text[]) from public;

-- The tenant's teaching staff whose name holds the text asked (any case), the person left out, by name: a teacher asks
-- someone outside their practice groups to observe (UI-6, "Someone else"). Answered only to the teaching staff.
create or replace function inst.tdev_find_colleagues(p_tenant text, p_q text, p_limit integer)
  returns table (person_id text, display_name text, roles text[])
  language sql stable security definer set search_path = inst, pg_temp as $$
  select m.person_id, m.display_name, m.roles
    from inst.memberships m
   where inst.person_holds(p_tenant, array['owner', 'admin', 'teacher'])
     and m.tenant_id = p_tenant and m.status = 'active' and m.person_id <> inst.current_person()
     and m.roles && array['owner', 'admin', 'teacher']
     and strpos(lower(coalesce(m.display_name, '')), lower(p_q)) > 0
   order by m.display_name, m.person_id
   limit least(greatest(p_limit, 0), 50)
$$;
revoke all on function inst.tdev_find_colleagues(text, text, integer) from public;

-- ── the erasure lock (as 038's inst.tdev_write_allowed) ────────────────────────────────────────────────────────────────
-- a row written in the person's name while their data in the tenant is being erased would outlive the erasure
create or replace function inst.tdev_community_write_allowed() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if inst.current_person() is not null
     and to_jsonb(new) ->> (case when tg_table_name = 'tdev_observations' and tg_op = 'UPDATE' then 'observer_id'
                                 when tg_table_name = 'tdev_practice_groups' then 'created_by' else 'person_id' end)
         = inst.current_person()
     and not inst.class_write_allowed(new.tenant_id) then
    raise exception 'your data in this tenant is being erased' using errcode = '23514', constraint = 'erasing';
  end if;
  return new;
end $$;
revoke all on function inst.tdev_community_write_allowed() from public;
do $$
declare t text;
begin
  foreach t in array array['tdev_studies', 'tdev_progress', 'tdev_progress_heads', 'tdev_badges', 'tdev_observations',
                           'tdev_practice_groups', 'tdev_group_members'] loop
    execute format('drop trigger if exists %I on inst.%I', t || '_erasing', t);
    execute format('create trigger %I before insert or update on inst.%I for each row execute function inst.tdev_community_write_allowed()',
                   t || '_erasing', t);
  end loop;
end $$;

-- ── the notification kind tdev.observation (TH1-NOT) ───────────────────────────────────────────────────────────────────
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.notifications', 'notifications_kind_check')
    || array['tdev.observation']) x);
  execute 'alter table inst.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table inst.notifications add constraint notifications_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

-- a notification gets its deliveries from the person's own choices (010_notify.sql), now with the kind of this file:
-- before a person chooses, e-mail for an observation asked of them or answered (DEFAULT_CHANNELS in src/contracts/notify.ts).
-- This is the last definition in file order, so its list holds every kind whose default is e-mail, those of 060 too;
-- src/contracts/notify-sql.test.ts checks that it equals DEFAULT_CHANNELS
create or replace function inst.notification_plan() returns trigger
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  p inst.notify_prefs%rowtype;
  chans jsonb;
  c text;
begin
  select * into p from inst.notify_prefs where person_id = new.person_id;
  chans := coalesce(p.channels -> new.kind,
                    case when new.kind in ('share.proposed', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder', 'comm.announcement', 'comm.message', 'office.booked', 'office.cancelled', 'office.reminder', 'grades.report', 'wellbeing.escalated', 'wellbeing.contact', 'tdev.observation') then '["email"]'::jsonb else '[]'::jsonb end);
  for c in select jsonb_array_elements_text(chans) loop
    if c in ('email', 'push') then
      insert into inst.notification_deliveries (notification_id, channel, person_id, due_at)
      values (new.id, c, new.person_id,
              inst.quiet_end(new.created_at, p.quiet_from, p.quiet_to, coalesce(p.time_zone, 'UTC')))
      on conflict do nothing;
    end if;
  end loop;
  return new;
end $$;
revoke all on function inst.notification_plan() from public;

alter table inst.tdev_studies enable row level security;
alter table inst.tdev_progress enable row level security;
alter table inst.tdev_progress_heads enable row level security;
alter table inst.tdev_badges enable row level security;
alter table inst.tdev_observations enable row level security;
alter table inst.tdev_practice_groups enable row level security;
alter table inst.tdev_group_members enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.tdev_studies, inst.tdev_progress, inst.tdev_badges, inst.tdev_practice_groups to noema_app';
    execute 'revoke update, delete, truncate on inst.tdev_studies, inst.tdev_progress, inst.tdev_badges, inst.tdev_practice_groups from noema_app';
    execute 'grant select, insert, update on inst.tdev_progress_heads to noema_app';
    execute 'revoke delete, truncate on inst.tdev_progress_heads from noema_app';
    execute 'grant select, insert on inst.tdev_observations to noema_app';
    execute 'grant update (status, notes, comment, answered_at, revision) on inst.tdev_observations to noema_app';
    execute 'revoke delete, truncate on inst.tdev_observations from noema_app';
    execute 'grant select, insert, delete on inst.tdev_group_members to noema_app';
    execute 'grant execute on function inst.tdev_colleagues(text, text[]) to noema_app';
    execute 'grant execute on function inst.tdev_find_colleagues(text, text, integer) to noema_app';
  end if;
end $$;
