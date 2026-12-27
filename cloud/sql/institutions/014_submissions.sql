-- noema-api / noema-worker: submissions and their parts (plan A1-ASG, part 2, docs/adr/036). The API's role (noema_app)
-- owns no table, so row-level security applies (policies generated into 090_policies.sql): a learner starts and hands in
-- their own submission to an assignment they can see; a class's teachers and the tenant's managers read those of the
-- class. A part's bytes live in the file store (Supabase Storage, bucket `submissions`); when a part's row goes (an
-- erasure, the retention sweep) its path waits in inst.file_garbage until the worker removes the file. A teacher of the
-- class or a manager may ask for handed-in work again (docs/adr/038): what was handed in is kept as a row of
-- inst.submission_versions, and the submission opens as its next version, with its own parts. Idempotent: safe to run
-- again. Needs 002 to 013.

create table if not exists inst.submissions (
  id             text primary key check (id ~ '^sb_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null,
  class_id       text not null,
  assignment_id  text not null,
  learner_id     text not null,
  status         text not null default 'started' check (status in ('started', 'submitted')),
  started_at     bigint not null,
  client_key     text check (client_key is null or client_key ~ '^[A-Za-z0-9_-]{8,64}$'),
  text           text not null default '' check (char_length(text) <= 50000),
  results        jsonb not null default '[]' check (jsonb_typeof(results) = 'array' and jsonb_array_length(results) <= 200),
  received_at    bigint,
  device_at      bigint,
  submitted_at   bigint,
  time_source    text check (time_source is null or time_source in ('device', 'server')),
  offline        boolean not null default false,
  late           boolean not null default false,
  penalty        smallint not null default 0 check (penalty between 0 and 100),
  version        smallint not null default 1 check (version between 1 and 20),
  -- the due time of an asked-again version (null: the assignment's for version 1, none for a later one)
  due_at         bigint,
  check ((status = 'submitted') = (received_at is not null and submitted_at is not null and time_source is not null)),
  unique (assignment_id, learner_id),
  unique (tenant_id, id),
  foreign key (tenant_id, class_id, assignment_id) references inst.assignments (tenant_id, class_id, id) on delete cascade
);
create index if not exists submissions_tenant on inst.submissions (tenant_id, started_at);
alter table inst.submissions add column if not exists version smallint not null default 1 check (version between 1 and 20);
alter table inst.submissions add column if not exists due_at bigint;

create table if not exists inst.submission_parts (
  id             text primary key check (id ~ '^sp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null,
  class_id       text not null,
  submission_id  text not null,
  learner_id     text not null,
  kind           text not null check (kind in ('file', 'photo', 'audio')),
  name           text not null check (char_length(name) between 1 and 200),
  mime           text not null check (char_length(mime) between 3 and 120),
  size           bigint not null check (size between 1 and 262144000),
  path           text not null unique check (char_length(path) <= 600),
  status         text not null default 'pending' check (status in ('pending', 'uploaded')),
  created_at     bigint not null,
  uploaded_at    bigint,
  -- the submission's version it was sent with
  version        smallint not null default 1,
  foreign key (tenant_id, submission_id) references inst.submissions (tenant_id, id) on delete cascade
);
create index if not exists submission_parts_submission on inst.submission_parts (submission_id, created_at);
alter table inst.submission_parts add column if not exists version smallint not null default 1;

-- what was handed in before a teacher asked for the work again: a copy taken by the trigger, never typed in
create table if not exists inst.submission_versions (
  submission_id  text not null,
  version        smallint not null check (version between 1 and 19),
  tenant_id      text not null,
  class_id       text not null,
  learner_id     text not null,
  client_key     text,
  text           text not null default '',
  results        jsonb not null default '[]',
  received_at    bigint,
  device_at      bigint,
  submitted_at   bigint,
  time_source    text,
  offline        boolean not null default false,
  late           boolean not null default false,
  penalty        smallint not null default 0,
  due_at         bigint,
  -- who asked again, when, why (a word to the learner), and the due time of the next version (null: none)
  reopened_by    text not null,
  reopened_at    bigint not null,
  reason         text not null default '' check (char_length(reason) <= 2000),
  next_due_at    bigint,
  primary key (submission_id, version),
  foreign key (tenant_id, submission_id) references inst.submissions (tenant_id, id) on delete cascade
);

-- files to remove from the file store, once their rows are gone
create table if not exists inst.file_garbage (
  id     bigint generated always as identity primary key,
  bucket text not null,
  path   text not null,
  at     bigint not null
);

-- a submission is started only for an assignment the learner can see (row-level security of inst.assignments applies to
-- this check: published, to the whole class or to them), and only for themselves
create or replace function inst.submission_start_check() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.assignments a
                  where a.id = new.assignment_id and a.tenant_id = new.tenant_id and a.class_id = new.class_id
                    and a.status = 'published' and (a.learners is null or new.learner_id = any (a.learners))) then
    raise exception 'no such assignment for this learner' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists submission_start_check on inst.submissions;
create trigger submission_start_check before insert on inst.submissions for each row execute function inst.submission_start_check();

-- handed in once: a submitted one does not change, unless a teacher asked for it again (inst.submission_reopen, as the
-- tables' owner, opens the next version, or an erasure passes group work to another member); version and due time
-- change only that way. 016_groups.sql replaces the start and part checks below with group-aware ones.
create or replace function inst.submission_state() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare reopening boolean := current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.submissions'::regclass);
begin
  if reopening then
    -- an erasure: whose it is (group work, 016_groups.sql), the version as it is
    if new.version = old.version and new.status = old.status then
      return new;
    end if;
    if old.status <> 'submitted' or new.status <> 'started' or new.version <> old.version + 1 then
      raise exception 'only handed-in work opens as its next version' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.status = 'submitted' then
    raise exception 'a submission handed in stays as handed in' using errcode = '23514';
  end if;
  if new.version <> old.version or new.due_at is distinct from old.due_at then
    raise exception 'a version opens only when a teacher asks again' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists submission_state on inst.submissions;
create trigger submission_state before update on inst.submissions for each row execute function inst.submission_state();

-- a part is added to the learner's own submission while it is not handed in
create or replace function inst.submission_part_check() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.submissions s
                  where s.id = new.submission_id and s.tenant_id = new.tenant_id and s.class_id = new.class_id
                    and s.learner_id = new.learner_id and s.status = 'started' and s.version = new.version) then
    raise exception 'no open submission of this learner' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists submission_part_check on inst.submission_parts;
create trigger submission_part_check before insert on inst.submission_parts for each row execute function inst.submission_part_check();

-- a part's row gone: its file waits for the worker
create or replace function inst.submission_part_gone() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  insert into inst.file_garbage (bucket, path, at)
    values ('submissions', old.path, (extract(epoch from clock_timestamp()) * 1000)::bigint);
  return old;
end $$;
revoke all on function inst.submission_part_gone() from public;
drop trigger if exists submission_part_gone on inst.submission_parts;
create trigger submission_part_gone after delete on inst.submission_parts for each row execute function inst.submission_part_gone();

-- asking again: the row of the version handed in is copied from the submission (the caller names only the submission,
-- its version, who asks, when, why and the next due time), and the submission then opens as the next version (as the
-- tables' owner: the learner's row is not the teacher's to change otherwise)
create or replace function inst.submission_version_copy() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare s inst.submissions;
begin
  select * into s from inst.submissions where id = new.submission_id;
  if s.id is null or s.tenant_id <> new.tenant_id or s.class_id <> new.class_id or s.learner_id <> new.learner_id
     or s.status <> 'submitted' or s.version <> new.version then
    raise exception 'only the handed-in version is asked for again' using errcode = '42501';
  end if;
  new.client_key := s.client_key; new.text := s.text; new.results := s.results; new.received_at := s.received_at;
  new.device_at := s.device_at; new.submitted_at := s.submitted_at; new.time_source := s.time_source;
  new.offline := s.offline; new.late := s.late; new.penalty := s.penalty; new.due_at := s.due_at;
  return new;
end $$;
drop trigger if exists submission_version_copy on inst.submission_versions;
create trigger submission_version_copy before insert on inst.submission_versions for each row execute function inst.submission_version_copy();

create or replace function inst.submission_reopen() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.submissions
     set status = 'started', version = new.version + 1, due_at = new.next_due_at, client_key = null, text = '',
         results = '[]', received_at = null, device_at = null, submitted_at = null, time_source = null, offline = false,
         late = false, penalty = 0
   where id = new.submission_id;
  return null;
end $$;
revoke all on function inst.submission_reopen() from public;
drop trigger if exists submission_reopen on inst.submission_versions;
create trigger submission_reopen after insert on inst.submission_versions for each row execute function inst.submission_reopen();

-- the worker: files to remove, and done. A file waits until its time (`at`: an uploaded logo, until a day after its
-- upload's link ended); a logo a tenant's branding shows (042, 066) is struck off the list instead of removed (phase-4
-- review S1-R2-10)
create or replace function inst.take_file_garbage(p_limit integer)
returns table (id bigint, bucket text, path text)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  if to_regclass('inst.branding') is not null then
    execute 'delete from inst.file_garbage g where g.bucket = ''branding''
               and exists (select 1 from inst.branding b where b.logo = ''vault:branding/'' || g.path)';
  end if;
  return query select g.id, g.bucket, g.path from inst.file_garbage g
                where g.at <= (extract(epoch from clock_timestamp()) * 1000)::bigint
                order by g.id limit greatest(1, p_limit);
end $$;
create or replace function inst.file_garbage_done(p_ids bigint[]) returns integer
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  delete from inst.file_garbage where id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function inst.take_file_garbage(integer) from public;
revoke all on function inst.file_garbage_done(bigint[]) from public;

-- the private bucket of the parts, at most 250 MB a file (Supabase Storage; a database without it has no bucket here)
do $$ begin
  if to_regclass('storage.buckets') is not null then
    execute $q$insert into storage.buckets (id, name, public, file_size_limit)
                values ('submissions', 'submissions', false, 262144000)
                on conflict (id) do update set public = false, file_size_limit = 262144000$q$;
  end if;
end $$;

alter table inst.submissions enable row level security;
alter table inst.submission_parts enable row level security;
alter table inst.file_garbage enable row level security;
alter table inst.submission_versions enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.submissions, inst.submission_parts to noema_app';
    execute 'revoke update on inst.submissions, inst.submission_parts from noema_app';
    execute 'grant update (status, client_key, text, results, received_at, device_at, submitted_at, time_source, offline, late, penalty) on inst.submissions to noema_app';
    execute 'grant update (status, uploaded_at) on inst.submission_parts to noema_app';
    execute 'grant select, insert on inst.submission_versions to noema_app';
    execute 'revoke all on inst.file_garbage from noema_app';
    execute 'grant execute on function inst.take_file_garbage(integer), inst.file_garbage_done(bigint[]) to noema_app';
  end if;
end $$;
