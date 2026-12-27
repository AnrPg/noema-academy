-- noema-api: a class at work (plan S1-CLS, docs/adr/081): its standing groups, its video links (a link to an outside
-- meeting app; no video is hosted), its live lessons (a session, its questions, the devices that joined and their answers,
-- one shared state with a version every change moves on) and its attendance (a sheet per lesson with a QR check-in, a mark
-- per learner, guardians' excuses). It also makes the tree the one place a class's unit is kept (inst.org_units.class_id;
-- class_spaces.unit_id goes) and lets the roles given in a unit reach the classes below it (inst.person_oversees_class,
-- the row rule `oversees`). The API's role (noema_app) owns no table, so row-level security applies (policies generated
-- into 090_policies.sql from src/contracts/authz.ts). Runs after 046 and before 090_policies.sql. Idempotent: safe to run
-- again. Needs 002 to 042.

-- ── one place for a class's unit: the tree ───────────────────────────────────────────────────────────────────────────
-- a class's unit is the unit of kind class that names it (042); 008's unused column goes
alter table inst.class_spaces drop column if exists unit_id;

-- is the school's switch on for the tenant (the platform's off wins; no row: on, as the registry's default)?
create or replace function inst.school_switched_on(p_tenant text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select coalesce((select p.value <> 'false'::jsonb from inst.platform_settings p where p.key = 'school.enabled'), true)
     and coalesce((select f.enabled from inst.feature_switches f where f.tenant_id = p_tenant and f.feature = 'school'), true)
$$;
revoke all on function inst.school_switched_on(text) from public;

-- does the person oversee the class: may they `learner.view` in its unit or a unit above it (a head of department, a
-- unit's teacher or admin, a manager)? Read-only: it lets them read the class, its members and its work, never teach it.
-- Roles given in units count only while the tenant's switch `school` is on (docs/adr/075)
create or replace function inst.person_oversees_class(p_tenant text, p_class text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select p_class is not null and inst.person_holds(p_tenant) and exists (
    select 1 from inst.org_units u
     where u.tenant_id = p_tenant and u.class_id = p_class
       and (inst.person_holds(p_tenant, array['owner', 'admin'])
            or (inst.school_switched_on(p_tenant) and inst.person_may_in_unit(p_tenant, u.id, 'learner.view'))))
$$;
revoke all on function inst.person_oversees_class(text, text) from public;

-- ── groups ───────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.class_groups (
  id           text primary key check (id ~ '^cg_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null,
  class_id     text not null,
  number       smallint not null check (number between 1 and 1000),
  name         text check (name is null or char_length(name) between 1 and 100),
  members      text[] not null check (cardinality(members) between 1 and 10),
  origin       text not null check (origin in ('teacher', 'proposal')),
  reason       jsonb check (reason is null or jsonb_typeof(reason) = 'object'),
  status       text not null default 'active' check (status in ('active', 'dissolved')),
  formed_by    text not null,
  formed_at    bigint not null,
  updated_by   text not null,
  updated_at   bigint not null,
  dissolved_at bigint,
  revision     integer not null default 1 check (revision >= 1),
  check ((status = 'dissolved') = (dissolved_at is not null)),
  check ((origin = 'proposal') = (reason is not null)),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists class_groups_class on inst.class_groups (tenant_id, class_id, number);
create index if not exists class_groups_members on inst.class_groups using gin (members);

-- a learner is in one active group of a class, once; a dissolved group stays dissolved (taken in the class's lock, so two
-- changes never both commit unseen by each other). The tables' owner (an erasure) is not checked. Security invoker (as
-- 022's): current_user is the writer, and whoever may write a class's groups reads them all
create or replace function inst.class_group_check() returns trigger
  language plpgsql security invoker set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.class_groups'::regclass) then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.class_id <> old.class_id or new.tenant_id <> old.tenant_id or new.formed_by <> old.formed_by
                           or new.origin <> old.origin or new.formed_at <> old.formed_at) then
    raise exception 'a group keeps its class and how it was formed' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and old.status = 'dissolved' then
    raise exception 'the group is dissolved' using errcode = '23514', constraint = 'group_dissolved';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('inst.class_groups:' || new.class_id, 0));
  if new.status = 'active' and (
       (select count(distinct m) from unnest(new.members) m) <> cardinality(new.members)
       or exists (select 1 from inst.class_groups g where g.class_id = new.class_id and g.id <> new.id and g.status = 'active'
                    and g.members && new.members)) then
    raise exception 'a learner is in one group of a class' using errcode = '23514', constraint = 'group_overlap';
  end if;
  return new;
end $$;
revoke all on function inst.class_group_check() from public;
drop trigger if exists class_group_check on inst.class_groups;
create trigger class_group_check before insert or update on inst.class_groups for each row execute function inst.class_group_check();

-- ── video links ──────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.class_video_links (
  id         text primary key check (id ~ '^vl_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null,
  class_id   text not null,
  url        text not null check (char_length(url) between 9 and 2000 and url ~ '^https://[^\s/@]+(/\S*)?$'),
  provider   text not null check (provider in ('zoom', 'meet', 'teams', 'webex', 'jitsi', 'bigbluebutton', 'whereby', 'other')),
  title      text check (title is null or char_length(title) between 1 and 120),
  starts_at  bigint,
  ends_at    bigint,
  status     text not null default 'active' check (status in ('active', 'removed')),
  added_by   text not null,
  added_at   bigint not null,
  removed_by text,
  removed_at bigint,
  check ((starts_at is null) = (ends_at is null)),
  check (ends_at is null or (ends_at > starts_at and ends_at - starts_at <= 43200000)),
  check ((status = 'removed') = (removed_at is not null)),
  check ((removed_at is null) = (removed_by is null)),
  unique (tenant_id, id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists class_video_links_class on inst.class_video_links (tenant_id, class_id, starts_at);
-- one standing link of a class at a time
create unique index if not exists class_video_links_standing on inst.class_video_links (class_id)
  where starts_at is null and status = 'active';

create or replace function inst.video_link_check() returns trigger
  language plpgsql security invoker set search_path = inst, pg_temp as $$
begin
  -- the tables' owner (an erasure anonymising who added or removed it) is not checked
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.class_video_links'::regclass) then
    return new;
  end if;
  if new.url <> old.url or new.class_id <> old.class_id or new.starts_at is distinct from old.starts_at
     or new.ends_at is distinct from old.ends_at or new.added_by <> old.added_by or old.status = 'removed' then
    raise exception 'a link is only removed' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.video_link_check() from public;
drop trigger if exists video_link_check on inst.class_video_links;
create trigger video_link_check before update on inst.class_video_links for each row execute function inst.video_link_check();

-- ── live lessons ─────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.live_sessions (
  id            text primary key check (id ~ '^lv_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  class_id      text not null,
  join_code     text not null check (join_code ~ '^[0-9]{6}$'),
  status        text not null default 'open' check (status in ('open', 'ended')),
  video_link_id text,
  started_by    text not null,
  started_at    bigint not null,
  ended_by      text,
  ended_at      bigint,
  -- the shared state's version: every change (a question, a join, an answer, a reveal, the end) moves it on
  version       bigint not null default 1 check (version >= 1),
  check ((status = 'ended') = (ended_at is not null)),
  check ((ended_at is null) = (ended_by is null)),
  unique (tenant_id, id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade,
  foreign key (tenant_id, video_link_id) references inst.class_video_links (tenant_id, id)
);
-- one open session a class; a join code names one open session of the tenant
create unique index if not exists live_sessions_open on inst.live_sessions (class_id) where status = 'open';
create unique index if not exists live_sessions_code on inst.live_sessions (tenant_id, join_code) where status = 'open';
create index if not exists live_sessions_class on inst.live_sessions (tenant_id, class_id, started_at);

create table if not exists inst.live_questions (
  id         text primary key check (id ~ '^lq_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null,
  class_id   text not null,
  session_id text not null,
  number     smallint not null check (number between 1 and 200),
  kind       text not null check (kind in ('choice', 'number', 'text')),
  prompt     text not null check (char_length(prompt) between 1 and 500),
  options    text[] not null default '{}',
  correct    text check (correct is null or char_length(correct) <= 40),
  tolerance  double precision check (tolerance is null or tolerance >= 0),
  state      text not null default 'open' check (state in ('open', 'closed', 'revealed')),
  asked_by   text not null,
  asked_at   bigint not null,
  closed_at  bigint,
  check ((kind = 'choice') = (cardinality(options) between 2 and 8)),
  check (kind = 'choice' or cardinality(options) = 0),
  check (kind <> 'text' or correct is null),
  check ((state = 'open') = (closed_at is null)),
  unique (session_id, number),
  foreign key (tenant_id, session_id) references inst.live_sessions (tenant_id, id) on delete cascade
);
create unique index if not exists live_questions_open on inst.live_questions (session_id) where state = 'open';

create table if not exists inst.live_participants (
  session_id text not null,
  tenant_id  text not null,
  class_id   text not null,
  learner_id text not null,
  joined_at  bigint not null,
  primary key (session_id, learner_id),
  foreign key (tenant_id, session_id) references inst.live_sessions (tenant_id, id) on delete cascade
);

create table if not exists inst.live_answers (
  question_id text not null references inst.live_questions (id) on delete cascade,
  session_id  text not null,
  tenant_id   text not null,
  class_id    text not null,
  learner_id  text not null,
  answer      text not null check (char_length(answer) between 1 and 140),
  answered_at bigint not null,
  primary key (question_id, learner_id)
);
create index if not exists live_answers_session on inst.live_answers (session_id);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists live_answers_answered on inst.live_answers (answered_at);

-- the version moves on (as the tables' owner: a learner's answer moves the session they may not change)
create or replace function inst.live_bump(p_session text) returns void
  language sql security definer set search_path = inst, pg_temp as $$
  update inst.live_sessions set version = version + 1 where id = p_session
$$;
revoke all on function inst.live_bump(text) from public;

-- a session only ends (its version moves on); once ended, its open question closes (after the change: the close moves
-- the version on again, in a statement of its own)
create or replace function inst.live_session_change() returns trigger
  language plpgsql security invoker set search_path = inst, pg_temp as $$
begin
  -- the tables' owner (an erasure anonymising who started or ended it) is not checked
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.live_sessions'::regclass) then
    return new;
  end if;
  if new.join_code <> old.join_code or new.class_id <> old.class_id or new.started_by <> old.started_by
     or new.started_at <> old.started_at or new.video_link_id is distinct from old.video_link_id then
    raise exception 'a live session only ends' using errcode = '23514';
  end if;
  if old.status = 'ended' then
    raise exception 'the live session has ended' using errcode = '23514', constraint = 'live_ended';
  end if;
  new.version := old.version + 1;
  return new;
end $$;
revoke all on function inst.live_session_change() from public;
drop trigger if exists live_session_change on inst.live_sessions;
create trigger live_session_change before update of status, ended_at, ended_by, join_code, class_id, started_by, started_at, video_link_id
  on inst.live_sessions for each row execute function inst.live_session_change();

create or replace function inst.live_session_ended() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.status = 'ended' then
    update inst.live_questions set state = 'closed', closed_at = new.ended_at where session_id = new.id and state = 'open';
  end if;
  return null;
end $$;
revoke all on function inst.live_session_ended() from public;
drop trigger if exists live_session_ended on inst.live_sessions;
create trigger live_session_ended after update of status on inst.live_sessions
  for each row execute function inst.live_session_ended();

-- a question is asked in an open session, one open at a time; it moves open → closed → revealed, never back
create or replace function inst.live_question_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare s inst.live_sessions;
begin
  select * into s from inst.live_sessions where id = new.session_id for update;
  if tg_op = 'INSERT' then
    if s.status <> 'open' then
      raise exception 'the live session has ended' using errcode = '23514', constraint = 'live_ended';
    end if;
    if new.class_id <> s.class_id or new.tenant_id <> s.tenant_id then
      raise exception 'a question of another class' using errcode = '23514';
    end if;
    if exists (select 1 from inst.live_questions q where q.session_id = new.session_id and q.state = 'open') then
      raise exception 'another question is open' using errcode = '23514', constraint = 'question_closed';
    end if;
  elsif new.prompt <> old.prompt or new.kind <> old.kind or new.options <> old.options or new.correct is distinct from old.correct
        or new.session_id <> old.session_id or new.number <> old.number
        or (old.state = 'closed' and new.state = 'open') or (old.state = 'revealed' and new.state <> 'revealed') then
    raise exception 'a question only moves on' using errcode = '23514', constraint = 'question_closed';
  end if;
  return new;
end $$;
revoke all on function inst.live_question_check() from public;
drop trigger if exists live_question_check on inst.live_questions;
create trigger live_question_check before insert or update on inst.live_questions for each row execute function inst.live_question_check();

-- a device joins an open session of its class, at most 30 a session (the session's row is locked: joins count in turn)
create or replace function inst.live_join_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare s inst.live_sessions;
begin
  select * into s from inst.live_sessions where id = new.session_id for update;
  -- joined already: the insert's on conflict leaves it as it is (a device joins once)
  if exists (select 1 from inst.live_participants p where p.session_id = new.session_id and p.learner_id = new.learner_id) then
    return new;
  end if;
  if s.status <> 'open' then
    raise exception 'the live session has ended' using errcode = '23514', constraint = 'live_ended';
  end if;
  if new.class_id <> s.class_id or new.tenant_id <> s.tenant_id then
    raise exception 'a session of another class' using errcode = '23514';
  end if;
  if (select count(*) from inst.live_participants p where p.session_id = new.session_id) >= 30 then
    raise exception 'the live session is full' using errcode = '23514', constraint = 'live_full';
  end if;
  return new;
end $$;
revoke all on function inst.live_join_check() from public;
drop trigger if exists live_join_check on inst.live_participants;
create trigger live_join_check before insert on inst.live_participants for each row execute function inst.live_join_check();

-- an answer goes to the open question of a session the learner joined; it may change while the question is open
create or replace function inst.live_answer_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare q inst.live_questions;
begin
  select * into q from inst.live_questions where id = new.question_id;
  if not found or q.state <> 'open' then
    raise exception 'the question is closed' using errcode = '23514', constraint = 'question_closed';
  end if;
  if new.session_id <> q.session_id or new.class_id <> q.class_id or new.tenant_id <> q.tenant_id
     or (tg_op = 'UPDATE' and new.learner_id <> old.learner_id) then
    raise exception 'an answer to another question' using errcode = '23514';
  end if;
  if not exists (select 1 from inst.live_participants p where p.session_id = new.session_id and p.learner_id = new.learner_id) then
    raise exception 'join the live session first' using errcode = '23514', constraint = 'live_not_joined';
  end if;
  return new;
end $$;
revoke all on function inst.live_answer_check() from public;
drop trigger if exists live_answer_check on inst.live_answers;
create trigger live_answer_check before insert or update on inst.live_answers for each row execute function inst.live_answer_check();

-- every question, join and answer moves the session's version on
create or replace function inst.live_moved() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  perform inst.live_bump(new.session_id);
  return null;
end $$;
revoke all on function inst.live_moved() from public;
do $$
declare t text;
begin
  foreach t in array array['live_questions', 'live_participants', 'live_answers'] loop
    execute format('drop trigger if exists live_moved on inst.%I', t);
    execute format('create trigger live_moved after insert or update on inst.%I for each row execute function inst.live_moved()', t);
  end loop;
end $$;

-- how many devices gave each answer: for those who run the class or oversee it, and for every member once it is revealed;
-- a text question gives only how many answered (the words stay with the teacher)
create or replace function inst.live_tally(p_question text) returns table (answer text, n bigint)
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare q inst.live_questions;
begin
  select * into q from inst.live_questions where id = p_question;
  if not found or not (inst.person_in_class(q.tenant_id, q.class_id, true) or inst.person_holds(q.tenant_id, array['owner', 'admin'])
                       or inst.person_oversees_class(q.tenant_id, q.class_id)
                       or (q.state = 'revealed' and inst.person_in_class(q.tenant_id, q.class_id, false))) then
    return;
  end if;
  if q.kind = 'text' then
    return query select ''::text, count(*) from inst.live_answers a where a.question_id = p_question;
  else
    return query select a.answer, count(*) from inst.live_answers a where a.question_id = p_question group by a.answer order by a.answer;
  end if;
end $$;
revoke all on function inst.live_tally(text) from public;

-- does the person learn in the class: an active member enrolled in it as a learner, the enrolment not ended? The rule
-- `learnsIn` of the generated policies (phase-4 review S1-16: a check-in, an evaluation's answer are a learner's alone)
create or replace function inst.person_learns_in(p_tenant text, p_class text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select p_class is not null and inst.person_holds(p_tenant) and exists (
    select 1 from inst.enrolments e
     where e.tenant_id = p_tenant and e.class_id = p_class and e.person_id = inst.current_person()
       and e.role = 'learner' and e.until_ms is null)
$$;
revoke all on function inst.person_learns_in(text, text) from public;

-- ── attendance ───────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.attendance_lessons (
  id                 text primary key check (id ~ '^al_[A-Za-z0-9_-]{6,64}$'),
  tenant_id          text not null,
  class_id           text not null,
  starts_at          bigint not null,
  title              text check (title is null or char_length(title) between 1 and 120),
  late_after_minutes smallint not null default 10 check (late_after_minutes between 0 and 240),
  check_in_until     bigint,
  -- the key of the QR codes: the server makes them, never shows it
  qr_secret          text not null check (qr_secret ~ '^[0-9a-f]{32,128}$'),
  opened_by          text not null,
  opened_at          bigint not null,
  revision           integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  unique (class_id, starts_at),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists attendance_lessons_class on inst.attendance_lessons (tenant_id, class_id, starts_at);

create table if not exists inst.attendance_records (
  lesson_id    text not null,
  tenant_id    text not null,
  class_id     text not null,
  learner_id   text not null,
  -- the lesson's start, copied by the trigger below (a guardian reads their child's marks without the class's lessons)
  lesson_at    bigint not null,
  mark         text not null check (mark in ('present', 'late', 'absent')),
  minutes_late smallint check (minutes_late is null or minutes_late between 0 and 600),
  note         text check (note is null or char_length(note) between 1 and 200),
  source       text not null check (source in ('teacher', 'qr')),
  marked_by    text not null,
  marked_at    bigint not null,
  primary key (lesson_id, learner_id),
  check (mark = 'late' or minutes_late is null),
  foreign key (tenant_id, lesson_id) references inst.attendance_lessons (tenant_id, id) on delete cascade
);
create index if not exists attendance_records_class on inst.attendance_records (tenant_id, class_id, lesson_at);
create index if not exists attendance_records_learner on inst.attendance_records (tenant_id, learner_id, lesson_at);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists attendance_records_at on inst.attendance_records (lesson_at);

-- a mark is of a learner of the lesson's class; a learner's own QR check-in only marks them present or late, and never
-- over a teacher's present or late (it turns an absence into late or present), and only while the check-in is open by the
-- server's clock (S1-R2-05)
create or replace function inst.attendance_record_check() returns trigger
  language plpgsql security invoker set search_path = inst, pg_temp as $$
declare l inst.attendance_lessons;
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.attendance_records'::regclass) then
    return new;
  end if;
  select * into l from inst.attendance_lessons where tenant_id = new.tenant_id and id = new.lesson_id;
  if l.class_id <> new.class_id or (tg_op = 'UPDATE' and (new.learner_id <> old.learner_id or new.lesson_id <> old.lesson_id)) then
    raise exception 'a mark of another lesson' using errcode = '23514';
  end if;
  new.lesson_at := l.starts_at;
  if not exists (select 1 from inst.enrolments e where e.tenant_id = new.tenant_id and e.class_id = new.class_id
                   and e.person_id = new.learner_id and e.role = 'learner') then
    raise exception 'not a learner of the class' using errcode = '23514', constraint = 'mark_learner';
  end if;
  if new.source = 'qr' then
    if new.learner_id <> inst.current_person() or new.mark = 'absent' then
      raise exception 'a check-in marks its learner present or late' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.mark <> 'absent' then
      raise exception 'checked in already' using errcode = '23514', constraint = 'check_in_closed';
    end if;
    -- the time of a check-in is never before the server's clock (phase-4 review S1-R2-05): a learner who writes the row
    -- themselves cannot back-date it into a window that has closed
    new.marked_at := greatest(new.marked_at, (extract(epoch from clock_timestamp()) * 1000)::bigint);
    if l.check_in_until is null or new.marked_at > l.check_in_until then
      raise exception 'the check-in is closed' using errcode = '23514', constraint = 'check_in_closed';
    end if;
  end if;
  return new;
end $$;
revoke all on function inst.attendance_record_check() from public;
drop trigger if exists attendance_record_check on inst.attendance_records;
create trigger attendance_record_check before insert or update on inst.attendance_records
  for each row execute function inst.attendance_record_check();

create table if not exists inst.absence_excuses (
  id         text primary key check (id ~ '^ax_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null,
  class_id   text not null,
  learner_id text not null,
  from_at    bigint not null,
  to_at      bigint not null,
  kind       text not null check (kind in ('illness', 'appointment', 'family', 'other')),
  note       text check (note is null or char_length(note) between 1 and 300),
  given_by   text not null,
  given_at   bigint not null,
  check (to_at > from_at and to_at - from_at <= 31 * 86400000::bigint),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists absence_excuses_class on inst.absence_excuses (tenant_id, class_id, learner_id, from_at);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists absence_excuses_to on inst.absence_excuses (to_at);

create or replace function inst.absence_excuse_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.enrolments e where e.tenant_id = new.tenant_id and e.class_id = new.class_id
                   and e.person_id = new.learner_id and e.role = 'learner') then
    raise exception 'not a learner of the class' using errcode = '23514', constraint = 'excuse_learner';
  end if;
  return new;
end $$;
revoke all on function inst.absence_excuse_check() from public;
drop trigger if exists absence_excuse_check on inst.absence_excuses;
create trigger absence_excuse_check before insert on inst.absence_excuses for each row execute function inst.absence_excuse_check();

-- ── nobody writes in their own name while their data in the tenant is being erased (042's trigger function) ─────────
do $$
declare
  t record;
begin
  for t in select * from (values ('class_groups', 'updated_by'), ('class_video_links', 'added_by'), ('live_sessions', 'started_by'),
                                  ('live_questions', 'asked_by'), ('live_participants', 'learner_id'), ('live_answers', 'learner_id'),
                                  ('attendance_lessons', 'opened_by'), ('attendance_records', 'marked_by'),
                                  ('absence_excuses', 'given_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switch for all of this (docs/adr/016): feature 'lessons', added to the features the check allows
-- already (whatever other migrations added before this one), so the order of the phase's migrations does not matter
do $$
declare v text[];
begin
  select coalesce(array_agg(m[1]), '{}') into v
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
   where c.conrelid = 'inst.feature_switches'::regclass and c.conname = 'feature_switches_feature_check';
  if not ('lessons' = any (v)) then
    alter table inst.feature_switches drop constraint if exists feature_switches_feature_check;
    execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                   (select string_agg(quote_literal(x), ', ' order by x) from unnest(v || array['lessons']) as x));
  end if;
end $$;

alter table inst.class_groups enable row level security;
alter table inst.class_video_links enable row level security;
alter table inst.live_sessions enable row level security;
alter table inst.live_questions enable row level security;
alter table inst.live_participants enable row level security;
alter table inst.live_answers enable row level security;
alter table inst.attendance_lessons enable row level security;
alter table inst.attendance_records enable row level security;
alter table inst.absence_excuses enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.class_groups, inst.class_video_links, inst.live_sessions, inst.live_questions, inst.live_answers, inst.attendance_lessons, inst.attendance_records to noema_app';
    execute 'grant select, insert on inst.live_participants, inst.absence_excuses to noema_app';
    execute 'revoke delete, truncate on inst.class_groups, inst.class_video_links, inst.live_sessions, inst.live_questions, inst.live_participants, inst.live_answers, inst.attendance_lessons, inst.attendance_records, inst.absence_excuses from noema_app';
    -- the version is the database's to move: the API never writes it
    execute 'revoke update on inst.live_sessions from noema_app';
    execute 'grant update (status, ended_by, ended_at) on inst.live_sessions to noema_app';
    execute 'grant execute on function inst.person_oversees_class(text, text), inst.person_learns_in(text, text), inst.school_switched_on(text), inst.live_tally(text) to noema_app';
  end if;
end $$;
