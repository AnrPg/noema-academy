-- noema-api: office hours, their bookings and the public profiles of the staff (plan S1-OFF, docs/adr/088). A member of
-- the staff's weekly windows (wall-clock times on their clock, cut into slots for a number of people, in a room of the
-- school or behind a link to an outside video call), exceptions, and the school's calendar kept by the API; the bookings
-- of their slots, made by a learner, a guardian (for themselves or a ward) or staff, under the rules of the school's
-- conversations (048_messaging.sql); the profiles: the person's settings, and the parts others may read, one row each.
-- The API's role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts: rule guardianSees = inst.person_guardian_sees). Reminders go through the notifications of
-- 010_notify.sql (kinds office.booked, office.cancelled, office.reminder).
-- Runs after 048 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 048 (019 brings btree_gist).

-- ── office hours ───────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.office_hours (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  staff_id     text not null,
  -- the unit whose calendar holds (null: the school's root)
  unit_id      text,
  time_zone    text not null check (char_length(time_zone) between 1 and 64),
  -- [{day, start, end, slotMinutes, capacity, place: {kind, resourceId, url}}]
  windows      jsonb not null default '[]'::jsonb check (jsonb_typeof(windows) = 'array' and jsonb_array_length(windows) <= 40),
  -- [{on, start, end}]
  exceptions   jsonb not null default '[]'::jsonb check (jsonb_typeof(exceptions) = 'array' and jsonb_array_length(exceptions) <= 200),
  notice_hours integer not null default 0 check (notice_hours between 0 and 336),
  horizon_days integer not null default 60 check (horizon_days between 1 and 180),
  published_at bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  primary key (tenant_id, staff_id)
);

-- ── bookings ───────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.office_bookings (
  id               text primary key check (id ~ '^ob_[A-Za-z0-9_-]{6,64}$'),
  tenant_id        text not null references inst.tenants (id) on delete cascade,
  staff_id         text not null,
  attendee_id      text not null check (attendee_id <> staff_id),
  booked_by        text not null,
  -- the attendee when a learner under 18 (their guardians read it unless they opted out), else null
  minor_id         text check (minor_id is null or minor_id = attendee_id),
  starts_at        bigint not null,
  ends_at          bigint not null,
  capacity         integer not null check (capacity between 1 and 50),
  place            jsonb not null,
  note             text not null default '' check (char_length(note) <= 500),
  status           text not null check (status in ('confirmed', 'cancelled')),
  booked_at        bigint not null,
  cancelled_by     text,
  cancelled_at     bigint,
  cause            text check (cause is null or cause in ('cancelled', 'rescheduled', 'withdrawn')),
  reason           text not null default '' check (char_length(reason) <= 500),
  rescheduled_from text,
  rescheduled_to   text,
  reminded_at      bigint,
  check (ends_at > starts_at and ends_at - starts_at <= 4 * 3600000),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((status = 'cancelled') = (cause is not null))
);
create index if not exists office_bookings_staff on inst.office_bookings (tenant_id, staff_id, starts_at);
create index if not exists office_bookings_attendee on inst.office_bookings (tenant_id, attendee_id, starts_at);
create index if not exists office_bookings_booker on inst.office_bookings (tenant_id, booked_by, starts_at);
create index if not exists office_bookings_due on inst.office_bookings (starts_at) where status = 'confirmed' and reminded_at is null;
do $$ begin
  -- a person is never in two confirmed bookings at once
  if not exists (select 1 from pg_constraint where conname = 'office_bookings_attendee_free') then
    alter table inst.office_bookings add constraint office_bookings_attendee_free
      exclude using gist (tenant_id with =, attendee_id with =, int8range(starts_at, ends_at) with &&) where (status = 'confirmed');
  end if;
  -- a one-person slot holds one confirmed booking (as a room's reservations, 042_school.sql)
  if not exists (select 1 from pg_constraint where conname = 'office_bookings_one_each') then
    alter table inst.office_bookings add constraint office_bookings_one_each
      exclude using gist (tenant_id with =, staff_id with =, int8range(starts_at, ends_at) with &&)
      where (status = 'confirmed' and capacity = 1);
  end if;
end $$;

-- ── profiles ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- the person's settings: every part's level and value (the person's alone)
create table if not exists inst.staff_profiles (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  person_id    text not null,
  levels       jsonb not null check (jsonb_typeof(levels) = 'object'),
  content      jsonb not null check (jsonb_typeof(content) = 'object'),
  -- the link's token while a part is public
  token        text unique check (token is null or token ~ '^pp_[A-Za-z0-9_-]{16,64}$'),
  published_at bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  primary key (tenant_id, person_id)
);
-- what others read: one row per part that is not off, with its audience
create table if not exists inst.staff_profile_parts (
  tenant_id text not null,
  person_id text not null,
  part      text not null check (part in ('name', 'role', 'photo', 'subjects', 'bio', 'officeHours', 'contact', 'email', 'phone',
                                          'qualifications', 'languages', 'classes')),
  level     text not null check (level in ('school', 'families', 'public')),
  value     jsonb,
  primary key (tenant_id, person_id, part),
  foreign key (tenant_id, person_id) references inst.staff_profiles (tenant_id, person_id) on delete cascade
);

-- ── row rules and the database's answers ───────────────────────────────────────────────────────────────────────────────
-- the person is a guardian of the learner (an active member) and did not opt out of reading the learner's conversations
-- with staff (048: guardian_messaging_rules.sees); a booking of a learner under 18 is read by them as a conversation is
create or replace function inst.person_guardian_sees(p_tenant text, p_ward text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select p_ward is not null and inst.person_related(p_tenant, 'guardian_of', p_ward)
     and not exists (select 1 from inst.guardian_messaging_rules g
                      where g.tenant_id = p_tenant and g.guardian_id = inst.current_person() and g.ward_id = p_ward and not g.sees)
$$;
revoke all on function inst.person_guardian_sees(text, text) from public;

-- how many confirmed bookings each span of a staff member's holds in [from, to): no names (any member asks, to book)
create or replace function inst.office_load(p_tenant text, p_staff text, p_from bigint, p_to bigint)
  returns table (starts_at bigint, ends_at bigint, taken integer)
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if not inst.person_holds(p_tenant) then raise exception 'not a member' using errcode = '42501'; end if;
  return query select b.starts_at, b.ends_at, count(*)::integer from inst.office_bookings b
                where b.tenant_id = p_tenant and b.staff_id = p_staff and b.status = 'confirmed'
                  and b.starts_at < p_to and b.ends_at > p_from
                group by b.starts_at, b.ends_at order by b.starts_at, b.ends_at;
end $$;
revoke all on function inst.office_load(text, text, bigint, bigint) from public;

-- before a booking: the staff member's slots are locked to the end of the unit of work (bookings of one staff member go one
-- at a time), and the answer is how many confirmed bookings overlap the span
create or replace function inst.office_hold(p_tenant text, p_staff text, p_from bigint, p_to bigint) returns integer
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
begin
  if not inst.person_holds(p_tenant) then raise exception 'not a member' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('office:' || p_tenant || ':' || p_staff, 0));
  return (select count(*)::integer from inst.office_bookings b
           where b.tenant_id = p_tenant and b.staff_id = p_staff and b.status = 'confirmed'
             and b.starts_at < p_to and b.ends_at > p_from);
end $$;
revoke all on function inst.office_hold(text, text, bigint, bigint) from public;

-- a booking is of an active member, by them or their guardian, and its slot takes no more than its capacity (under the
-- staff member's lock: a check, not a race)
create or replace function inst.office_booking_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' and (not exists (select 1 from inst.memberships m where m.tenant_id = new.tenant_id and m.person_id = new.attendee_id and m.status = 'active')
     or not exists (select 1 from inst.memberships m where m.tenant_id = new.tenant_id and m.person_id = new.staff_id and m.status = 'active'
                       and m.roles && array['owner', 'admin', 'staff', 'teacher'])) then
    raise exception 'a booking is of an active member with a member of the staff' using errcode = '23514';
  end if;
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status <> 'confirmed') then
    perform pg_advisory_xact_lock(hashtextextended('office:' || new.tenant_id || ':' || new.staff_id, 0));
    if (select count(*) from inst.office_bookings b
         where b.tenant_id = new.tenant_id and b.staff_id = new.staff_id and b.status = 'confirmed' and b.id <> new.id
           and b.starts_at < new.ends_at and b.ends_at > new.starts_at) >= new.capacity then
      raise exception 'the slot is full' using errcode = '23P01';
    end if;
  end if;
  return new;
end $$;
revoke all on function inst.office_booking_check() from public;
drop trigger if exists office_booking_check on inst.office_bookings;
create trigger office_booking_check before insert or update on inst.office_bookings
  for each row execute function inst.office_booking_check();

-- what the rules of conversations need to know about a ward of the person asking and a member of the staff, as if the
-- ward asked (PairFacts, 048's inst.comm_pair_facts): only for a guardian of the ward
create or replace function inst.office_ward_facts(p_tenant text, p_ward text, p_staff text, p_today date) returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare
  ward_roles text[];
  staff_roles text[];
  ward_minor boolean;
begin
  if not inst.person_related(p_tenant, 'guardian_of', p_ward) then
    raise exception 'not a guardian of the learner' using errcode = '42501';
  end if;
  select m.roles into ward_roles from inst.memberships m where m.tenant_id = p_tenant and m.person_id = p_ward and m.status = 'active';
  select m.roles into staff_roles from inst.memberships m where m.tenant_id = p_tenant and m.person_id = p_staff and m.status = 'active';
  ward_minor := inst.comm_minor(p_tenant, p_ward, p_today);
  return jsonb_build_object(
    'myRoles', to_jsonb(coalesce(ward_roles, '{}'::text[])),
    'otherRoles', to_jsonb(coalesce(staff_roles, '{}'::text[])),
    'iTeachOther', false,
    'otherTeachesMe', inst.comm_teaches(p_tenant, p_staff, p_ward),
    'shareClass', false,
    'iGuardOther', false,
    'otherGuardsMe', false,
    'iTeachOthersWard', false,
    'otherTeachesMyWard', false,
    'meMinor', ward_minor,
    'otherMinor', false,
    'guardians', coalesce((
      select jsonb_agg(jsonb_build_object(
               'guardianId', r.subject_id, 'wardId', r.object_id,
               'staffContact', coalesce(g.staff_contact, 'school'), 'peers', coalesce(g.peers, true), 'sees', coalesce(g.sees, true))
             order by r.subject_id)
        from inst.relations r
        join inst.memberships m on m.tenant_id = r.tenant_id and m.person_id = r.subject_id and m.status = 'active'
        left join inst.guardian_messaging_rules g
          on g.tenant_id = r.tenant_id and g.guardian_id = r.subject_id and g.ward_id = r.object_id
       where ward_minor and r.tenant_id = p_tenant and r.relation = 'guardian_of' and r.object_id = p_ward
    ), '[]'::jsonb));
end $$;
revoke all on function inst.office_ward_facts(text, text, text, date) from public;

-- a profile through its link, asked as nobody: its public parts, and its person's office hours when those are public
-- (days and times only: no room, no link to a call); nothing when no part is public or the switch `office` is off
create or replace function inst.office_public_profile(p_token text) returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare
  p inst.staff_profiles%rowtype;
  parts jsonb;
  hours jsonb := null;
begin
  select * into p from inst.staff_profiles where token = p_token;
  if p.tenant_id is null then return null; end if;
  if exists (select 1 from inst.feature_switches f where f.tenant_id = p.tenant_id and f.feature = 'office' and not f.enabled)
     or exists (select 1 from inst.platform_settings s where s.key = 'office.enabled' and s.value = 'false'::jsonb)
     or not exists (select 1 from inst.memberships m where m.tenant_id = p.tenant_id and m.person_id = p.person_id and m.status = 'active') then
    return null;
  end if;
  select jsonb_agg(jsonb_build_object('part', x.part, 'level', x.level, 'value', x.value) order by x.part) into parts
    from inst.staff_profile_parts x where x.tenant_id = p.tenant_id and x.person_id = p.person_id and x.level = 'public';
  if parts is null then return null; end if;
  if exists (select 1 from inst.staff_profile_parts x where x.tenant_id = p.tenant_id and x.person_id = p.person_id
               and x.part = 'officeHours' and x.level = 'public') then
    select jsonb_build_object(
             'timeZone', h.time_zone, 'noticeHours', h.notice_hours, 'horizonDays', h.horizon_days,
             'publishedAt', h.published_at, 'revision', h.revision,
             'windows', coalesce((select jsonb_agg(jsonb_build_object(
                                     'day', w -> 'day', 'start', w -> 'start', 'end', w -> 'end', 'slotMinutes', w -> 'slotMinutes',
                                     'capacity', w -> 'capacity',
                                     'place', jsonb_build_object('kind', w -> 'place' -> 'kind', 'resourceId', null, 'url', null)))
                                    from jsonb_array_elements(h.windows) w), '[]'::jsonb),
             'exceptions', h.exceptions)
      into hours from inst.office_hours h where h.tenant_id = p.tenant_id and h.staff_id = p.person_id;
  end if;
  return jsonb_build_object('tenantId', p.tenant_id, 'personId', p.person_id, 'parts', parts, 'officeHours', hours);
end $$;
revoke all on function inst.office_public_profile(text) from public;

-- the worker: remind of the confirmed bookings that start within `p_ahead` ms of `p_now`, once each, a batch at a time; the
-- attendee, whoever booked for them and the staff member are told (office.reminder), the staff member as the teller
create or replace function inst.office_remind(p_now bigint, p_ahead bigint, p_limit integer) returns integer
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare b record; n integer := 0; who text;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  for b in select k.id, k.tenant_id, k.staff_id, k.attendee_id, k.booked_by from inst.office_bookings k
            where k.status = 'confirmed' and k.reminded_at is null and k.starts_at > p_now and k.starts_at <= p_now + p_ahead
              and not exists (select 1 from inst.feature_switches f where f.tenant_id = k.tenant_id and f.feature = 'office' and not f.enabled)
            order by k.starts_at limit greatest(1, p_limit)
              for update of k skip locked loop
    foreach who in array array(select distinct x from unnest(array[b.attendee_id, b.booked_by, b.staff_id]) as x) loop
      insert into inst.notifications (id, person_id, tenant_id, kind, params, source, created_by, created_at)
      values ('nt_or_' || md5(b.id || ':' || who), who, b.tenant_id, 'office.reminder',
              jsonb_build_object('bookingId', b.id), b.id, b.staff_id, p_now)
      on conflict do nothing;
    end loop;
    update inst.office_bookings set reminded_at = p_now where id = b.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function inst.office_remind(bigint, bigint, integer) from public;

-- ── the lists other files check, extended with what this one adds (048's inst.check_values) ────────────────────────────
do $$
declare
  v text[];
begin
  -- the tenant's feature switch (docs/adr/016): feature 'office'
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm', 'office']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- the kinds of notification (TH1-NOT): office.booked, office.cancelled, office.reminder
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.notifications', 'notifications_kind_check')
    || array['office.booked', 'office.cancelled', 'office.reminder']) x);
  execute 'alter table inst.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table inst.notifications add constraint notifications_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

-- a notification gets its deliveries from the person's own choices (010_notify.sql), now with the kinds of this file:
-- before a person chooses, e-mail for a booking, a cancelling and a reminder too (DEFAULT_CHANNELS in src/contracts/notify.ts)
create or replace function inst.notification_plan() returns trigger
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  p inst.notify_prefs%rowtype;
  chans jsonb;
  c text;
begin
  select * into p from inst.notify_prefs where person_id = new.person_id;
  chans := coalesce(p.channels -> new.kind,
                    case when new.kind in ('share.proposed', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder', 'comm.announcement', 'comm.message', 'office.booked', 'office.cancelled', 'office.reminder') then '["email"]'::jsonb else '[]'::jsonb end);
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

alter table inst.office_hours enable row level security;
alter table inst.office_bookings enable row level security;
alter table inst.staff_profiles enable row level security;
alter table inst.staff_profile_parts enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.office_hours, inst.staff_profiles to noema_app';
    execute 'grant select, insert on inst.office_bookings to noema_app';
    execute 'grant update (status, cancelled_by, cancelled_at, cause, reason, rescheduled_to) on inst.office_bookings to noema_app';
    execute 'grant select, insert, delete on inst.staff_profile_parts to noema_app';
    execute 'revoke delete, truncate on inst.office_hours, inst.office_bookings, inst.staff_profiles from noema_app';
    execute 'grant execute on function inst.person_guardian_sees(text, text), inst.office_load(text, text, bigint, bigint), inst.office_hold(text, text, bigint, bigint), inst.office_ward_facts(text, text, text, date), inst.office_public_profile(text) to noema_app';
    execute 'grant execute on function inst.office_remind(bigint, bigint, integer) to noema_app';
  end if;
end $$;
