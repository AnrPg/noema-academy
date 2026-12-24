-- noema-api: private tutoring, part 1 (plan T1-TUT, docs/adr/042): a tutor's clients and their notes, the tutor's
-- weekly availability and cancellation policy, and bookings. Two confirmed bookings of one tutor never overlap: an
-- exclusion constraint over the span (epoch ms, [start, end)) refuses the second, however close together they come.
-- Who reads and writes what comes from the generated policies (090_policies.sql): a tutor their own; a client's learner
-- and their guardian the client and its bookings, never the notes; the tenant's managers all but the notes. Members of
-- the tenant read a tutor's busy spans (not whose) through inst.tutor_busy, to book. Runs after 018_ai_draft.sql and
-- before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 018.

-- the exclusion constraint compares the tutor's id with "=" in a GiST index
do $$ begin
  if not exists (select 1 from pg_extension where extname = 'btree_gist') then
    if exists (select 1 from pg_namespace where nspname = 'extensions') then
      execute 'create extension btree_gist with schema extensions';
    else
      execute 'create extension btree_gist';
    end if;
  end if;
end $$;
-- (btree_gist's operator class is found by type, whatever the search_path: the session's path is left as it was)

create table if not exists inst.tutor_clients (
  id           text primary key check (id ~ '^ct_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  tutor_id     text not null,
  learner_id   text not null,
  name         text not null check (char_length(name) between 1 and 100),
  payer        text not null default 'learner' check (payer in ('learner', 'guardian')),
  guardian_id  text,
  created_at   bigint not null,
  check ((payer = 'guardian') = (guardian_id is not null)),
  unique (tenant_id, tutor_id, learner_id),
  unique (tenant_id, id)
);
create index if not exists tutor_clients_learner on inst.tutor_clients (tenant_id, learner_id);

create table if not exists inst.tutor_client_notes (
  id          text primary key check (id ~ '^cn_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null,
  client_id   text not null,
  tutor_id    text not null,
  text        text not null check (char_length(text) between 1 and 5000),
  written_at  bigint not null,
  foreign key (tenant_id, client_id) references inst.tutor_clients (tenant_id, id) on delete cascade
);
create index if not exists tutor_client_notes_client on inst.tutor_client_notes (client_id, written_at desc);

create table if not exists inst.tutor_availability (
  tenant_id            text not null references inst.tenants (id) on delete cascade,
  tutor_id             text not null,
  time_zone            text not null check (char_length(time_zone) between 1 and 64),
  -- [{day 1..7, start 'HH:MM', end 'HH:MM'}], wall-clock time in time_zone
  rules                jsonb not null default '[]' check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 50),
  lesson_minutes       integer not null check (lesson_minutes between 15 and 240),
  buffer_minutes       integer not null default 0 check (buffer_minutes between 0 and 120),
  notice_hours         integer not null default 0 check (notice_hours between 0 and 168),
  horizon_days         integer not null default 60 check (horizon_days between 1 and 365),
  free_cancel_hours    integer not null default 24 check (free_cancel_hours between 0 and 168),
  late_cancel_percent  integer not null default 100 check (late_cancel_percent between 0 and 100),
  set_at               bigint not null,
  primary key (tenant_id, tutor_id)
);

create table if not exists inst.tutor_bookings (
  id            text primary key check (id ~ '^bk_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  tutor_id      text not null,
  client_id     text not null,
  learner_id    text not null,
  starts_at     bigint not null,
  ends_at       bigint not null,
  status        text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  booked_by     text not null,
  booked_at     bigint not null,
  cancelled_by  text,
  cancelled_at  bigint,
  late          boolean not null default false,
  reason        text not null default '' check (char_length(reason) <= 500),
  check (ends_at > starts_at and ends_at - starts_at <= 4 * 3600000),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check (status = 'cancelled' or not late),
  foreign key (tenant_id, client_id) references inst.tutor_clients (tenant_id, id) on delete cascade
);
create index if not exists tutor_bookings_tutor on inst.tutor_bookings (tenant_id, tutor_id, starts_at);
create index if not exists tutor_bookings_learner on inst.tutor_bookings (tenant_id, learner_id, starts_at);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tutor_bookings_no_overlap') then
    alter table inst.tutor_bookings add constraint tutor_bookings_no_overlap
      exclude using gist (tutor_id with =, int8range(starts_at, ends_at) with &&) where (status = 'confirmed');
  end if;
end $$;

-- a client is a learner of the tenant; whoever pays as guardian is that learner's guardian there
create or replace function inst.tutor_client_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.memberships m where m.tenant_id = new.tenant_id and m.person_id = new.learner_id
                   and m.status = 'active' and 'learner' = any (m.roles)) then
    raise exception 'a client is a learner of the tenant' using errcode = '23514';
  end if;
  if new.guardian_id is not null and not exists (
       select 1 from inst.relations r where r.tenant_id = new.tenant_id and r.subject_id = new.guardian_id
          and r.relation = 'guardian_of' and r.object_id = new.learner_id) then
    raise exception 'the payer is the learner''s guardian' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tutor_client_check() from public;
drop trigger if exists tutor_client_check on inst.tutor_clients;
create trigger tutor_client_check before insert on inst.tutor_clients for each row execute function inst.tutor_client_check();

-- a note is on one of the tutor's own clients
create or replace function inst.tutor_note_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.tutor_clients c where c.id = new.client_id and c.tenant_id = new.tenant_id
                   and c.tutor_id = new.tutor_id) then
    raise exception 'a note is on the tutor''s own client' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function inst.tutor_note_check() from public;
drop trigger if exists tutor_note_check on inst.tutor_client_notes;
create trigger tutor_note_check before insert on inst.tutor_client_notes for each row execute function inst.tutor_note_check();

-- when the worker reminded of a booking (null: not yet)
alter table inst.tutor_bookings add column if not exists reminded_at bigint;
-- the share of the lesson charged for a late cancelling, fixed by the tutor's policy when it was cancelled (S2-17): a
-- later change of the policy never changes what the learner was shown
alter table inst.tutor_bookings add column if not exists charge_percent smallint not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tutor_bookings_charge_percent') then
    alter table inst.tutor_bookings add constraint tutor_bookings_charge_percent
      check (charge_percent between 0 and 100 and (late or charge_percent = 0));
  end if;
end $$;
create index if not exists tutor_bookings_due on inst.tutor_bookings (starts_at) where status = 'confirmed' and reminded_at is null;

-- a booking is of the client's tutor and learner, confirmed when made (docs/adr/044: the update check is its own
-- trigger, run as the caller)
create or replace function inst.tutor_booking_update_check() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(r.relowner) from pg_class r where r.oid = 'inst.tutor_bookings'::regclass) then
    return new;
  end if;
  if old.status <> 'confirmed' or new.status <> 'cancelled' or new.reminded_at is distinct from old.reminded_at then
    raise exception 'a booking is cancelled once' using errcode = '23514';
  end if;
  -- the learner's side cancels only before the lesson starts; afterwards only its tutor (a lesson not held, a no-show)
  if new.cancelled_by is distinct from old.tutor_id and (new.cancelled_at is null or new.cancelled_at >= old.starts_at) then
    raise exception 'a lesson that started is cancelled by its tutor alone' using errcode = '23514';
  end if;
  return new;
end $$;
create or replace function inst.tutor_booking_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare c inst.tutor_clients;
begin
  select * into c from inst.tutor_clients where id = new.client_id and tenant_id = new.tenant_id;
  if c.id is null or c.tutor_id <> new.tutor_id or c.learner_id <> new.learner_id then
    raise exception 'a booking is of the client''s tutor and learner' using errcode = '42501';
  end if;
  if new.status <> 'confirmed' or new.cancelled_at is not null or new.late or new.reminded_at is not null
     or new.charge_percent <> 0 then
    raise exception 'a booking is made confirmed' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tutor_booking_check() from public;
drop trigger if exists tutor_booking_check on inst.tutor_bookings;
create trigger tutor_booking_check before insert on inst.tutor_bookings
  for each row execute function inst.tutor_booking_check();
drop trigger if exists tutor_booking_update_check on inst.tutor_bookings;
create trigger tutor_booking_update_check before update on inst.tutor_bookings
  for each row execute function inst.tutor_booking_update_check();

-- a tutor's busy spans in [from, to), for any member of the tenant: when, never whose. A tutor who also teaches in
-- another tenant is busy there too (the exclusion constraint is per person, across tenants), so those spans count, as
-- times only; the tutor is a member of the asking tenant, so nobody reads the hours of a person outside it.
create or replace function inst.tutor_busy(p_tenant text, p_tutor text, p_from bigint, p_to bigint)
  returns table (starts_at bigint, ends_at bigint)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select b.starts_at, b.ends_at from inst.tutor_bookings b
   where inst.person_holds(p_tenant)
     and exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = p_tutor and m.status = 'active')
     and b.tutor_id = p_tutor and b.status = 'confirmed' and b.starts_at < p_to and b.ends_at > p_from
   order by b.starts_at
$$;
create index if not exists tutor_bookings_tutor_all on inst.tutor_bookings (tutor_id, starts_at) where status = 'confirmed';
revoke all on function inst.tutor_busy(text, text, bigint, bigint) from public;

alter table inst.tutor_clients enable row level security;
alter table inst.tutor_client_notes enable row level security;
alter table inst.tutor_availability enable row level security;
alter table inst.tutor_bookings enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.tutor_clients, inst.tutor_client_notes to noema_app';
    execute 'grant select, insert, update on inst.tutor_availability to noema_app';
    execute 'grant select, insert on inst.tutor_bookings to noema_app';
    execute 'revoke update on inst.tutor_bookings from noema_app';
    execute 'grant update (status, cancelled_by, cancelled_at, late, charge_percent, reason) on inst.tutor_bookings to noema_app';
    execute 'grant execute on function inst.tutor_busy(text, text, bigint, bigint) to noema_app';
  end if;
end $$;
