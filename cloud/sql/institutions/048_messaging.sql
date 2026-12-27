-- noema-api: a school's announcements and conversations (plan TH1-COMM, docs/adr/082). Announcements to the school, a unit
-- (and every unit below it) or a class, sent now or scheduled, with who they reached; one conversation per pair of members,
-- its messages and each reader's mark; the school's rules for conversations and each guardian's for a ward. The API's role
-- (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts: rule inConversation = inst.person_in_conversation, announcedTo = inst.person_announced_to).
-- Delivery goes through the notifications of 010_notify.sql (kinds comm.announcement and comm.message).
-- Runs after 042 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 042.

-- ── announcements ──────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.announcements (
  id           text primary key check (id ~ '^an_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  scope        text not null check (scope in ('school', 'unit', 'class')),
  -- scope unit: the unit; scope school in a tenant with units: its root (so a role given there may announce)
  unit_id      text,
  class_id     text,
  audience     text[] not null check (cardinality(audience) between 1 and 3 and audience <@ array['staff', 'learners', 'guardians']::text[]),
  title        text not null check (char_length(title) between 1 and 200),
  body         text not null check (char_length(body) between 1 and 4000),
  status       text not null check (status in ('scheduled', 'published', 'cancelled', 'failed')),
  send_at      bigint not null,
  published_at bigint,
  cancelled_at bigint,
  recipients   integer not null default 0 check (recipients >= 0),
  created_by   text not null,
  created_at   bigint not null,
  updated_by   text not null,
  updated_at   bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  -- the worker's tries of a scheduled one that met a passing error (phase-4 review S1-13), and when it tries again
  attempts     smallint not null default 0 check (attempts >= 0),
  retry_at     bigint,
  check (scope <> 'unit' or unit_id is not null),
  check ((scope = 'class') = (class_id is not null)),
  check ((status = 'published') = (published_at is not null))
);
create index if not exists announcements_due on inst.announcements (send_at) where status = 'scheduled';
-- a database that ran this file before phase-4 review S1-13 gets the tries' columns (the files run on every deploy)
alter table inst.announcements add column if not exists attempts smallint not null default 0 check (attempts >= 0);
alter table inst.announcements add column if not exists retry_at bigint;
create index if not exists announcements_tenant on inst.announcements (tenant_id, send_at desc);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists announcements_settled on inst.announcements (updated_at) where status in ('published', 'cancelled', 'failed');

-- who an announcement reached, kept when it went (the people of that moment)
create table if not exists inst.announcement_recipients (
  announcement_id text not null references inst.announcements (id) on delete cascade,
  tenant_id       text not null references inst.tenants (id) on delete cascade,
  person_id       text not null,
  published_by    text not null,
  primary key (announcement_id, person_id)
);
create index if not exists announcement_recipients_person on inst.announcement_recipients (tenant_id, person_id);

-- ── conversations ──────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.conversations (
  id              text primary key check (id ~ '^cn_[A-Za-z0-9_-]{6,64}$'),
  tenant_id       text not null references inst.tenants (id) on delete cascade,
  -- the two people, in id order when it starts (an erasure anonymises one of them in place)
  party_a         text not null,
  party_b         text not null check (party_b <> party_a),
  -- between staff and a learner under 18: that learner (their guardians may read it), else null
  minor_id        text,
  class_id        text,
  created_by      text not null,
  created_at      bigint not null,
  last_message_at bigint not null,
  revision        integer not null default 1 check (revision >= 1),
  unique (tenant_id, party_a, party_b)
);
create index if not exists conversations_a on inst.conversations (tenant_id, party_a, last_message_at desc);
create index if not exists conversations_b on inst.conversations (tenant_id, party_b, last_message_at desc);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists conversations_last on inst.conversations (last_message_at);
create index if not exists conversations_minor on inst.conversations (tenant_id, minor_id) where minor_id is not null;

create table if not exists inst.conversation_messages (
  id              text primary key check (id ~ '^ms_[A-Za-z0-9_-]{6,64}$'),
  tenant_id       text not null references inst.tenants (id) on delete cascade,
  conversation_id text not null references inst.conversations (id) on delete cascade,
  author_id       text not null,
  body            text not null check (char_length(body) between 1 and 4000),
  created_at      bigint not null
);
create index if not exists conversation_messages_at on inst.conversation_messages (conversation_id, created_at desc, id desc);
create index if not exists conversation_messages_author on inst.conversation_messages (tenant_id, author_id, created_at desc);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists conversation_messages_created on inst.conversation_messages (created_at);

create table if not exists inst.conversation_reads (
  conversation_id text not null references inst.conversations (id) on delete cascade,
  tenant_id       text not null references inst.tenants (id) on delete cascade,
  person_id       text not null,
  read_at         bigint not null,
  primary key (conversation_id, person_id)
);

-- ── rules ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.messaging_rules (
  tenant_id                    text primary key references inst.tenants (id) on delete cascade,
  learners_may_message_learners boolean not null default false,
  learners_may_start           boolean not null default true,
  minor_contact                text not null default 'teachers' check (minor_contact in ('teachers', 'staff')),
  updated_by                   text not null,
  updated_at                   bigint not null,
  revision                     integer not null default 1 check (revision >= 1)
);

create table if not exists inst.guardian_messaging_rules (
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  guardian_id   text not null,
  ward_id       text not null,
  staff_contact text not null default 'school' check (staff_contact in ('school', 'teachers', 'none')),
  peers         boolean not null default true,
  sees          boolean not null default true,
  updated_at    bigint not null,
  primary key (tenant_id, guardian_id, ward_id)
);
create index if not exists guardian_messaging_rules_ward on inst.guardian_messaging_rules (tenant_id, ward_id);

-- ── the row rules' answers ────────────────────────────────────────────────────────────────────────────────────────────
-- one of the conversation's two (an active member), or (not p_party) a guardian of its learner under 18 who did not opt out
create or replace function inst.person_in_conversation(p_tenant text, p_conversation text, p_party boolean) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select p_conversation is not null and inst.person_holds(p_tenant) and exists (
    select 1 from inst.conversations c
     where c.id = p_conversation and c.tenant_id = p_tenant
       and (c.party_a = inst.current_person() or c.party_b = inst.current_person()
            or (not p_party and c.minor_id is not null
                and inst.person_related(p_tenant, 'guardian_of', c.minor_id)
                and not exists (select 1 from inst.guardian_messaging_rules g
                                 where g.tenant_id = p_tenant and g.guardian_id = inst.current_person()
                                   and g.ward_id = c.minor_id and not g.sees))))
$$;
revoke all on function inst.person_in_conversation(text, text, boolean) from public;

-- the announcement reached the person (an active member)
create or replace function inst.person_announced_to(p_tenant text, p_announcement text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant) and exists (
    select 1 from inst.announcement_recipients r
     where r.announcement_id = p_announcement and r.tenant_id = p_tenant and r.person_id = inst.current_person())
$$;
revoke all on function inst.person_announced_to(text, text) from public;

-- the person may send the announcement: it is scheduled or going now, and they made it, manage the tenant, may announce in
-- its unit (inherited down the tree) or teach its class (an active member)
create or replace function inst.person_sends_announcement(p_tenant text, p_announcement text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant) and exists (
    select 1 from inst.announcements a
     where a.id = p_announcement and a.tenant_id = p_tenant and a.status in ('scheduled', 'published')
       and (a.created_by = inst.current_person()
            or inst.person_holds(p_tenant, array['owner', 'admin'])
            or (a.unit_id is not null and inst.person_may_in_unit(p_tenant, a.unit_id, 'announcement.publish'))
            or (a.class_id is not null and inst.person_in_class(p_tenant, a.class_id, true))))
$$;
revoke all on function inst.person_sends_announcement(text, text) from public;

-- ── what the rules of a conversation need (security definer: the person may not read the other's enrolments) ──────────
-- the active members a class's teachers are: its creator, its teachers' enrolments, its co-teachers
create or replace function inst.comm_teachers(p_tenant text, p_class text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select c.created_by from inst.class_spaces c where c.id = p_class and c.tenant_id = p_tenant
  union select e.person_id from inst.enrolments e
         where e.tenant_id = p_tenant and e.class_id = p_class and e.role = 'teacher' and e.until_ms is null
  union select s.person_id from inst.class_staff s where s.tenant_id = p_tenant and s.class_id = p_class and s.role = 'coteacher'
$$;
revoke all on function inst.comm_teachers(text, text) from public;

-- does p_teacher teach p_learner (a teacher of a class the learner is in now, or teacher_of)?
create or replace function inst.comm_teaches(p_tenant text, p_teacher text, p_learner text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.relations r where r.tenant_id = p_tenant and r.subject_id = p_teacher
                    and r.relation = 'teacher_of' and r.object_id = p_learner)
      or exists (select 1 from inst.enrolments e
                  where e.tenant_id = p_tenant and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null
                    and e.class_id is not null and p_teacher in (select inst.comm_teachers(p_tenant, e.class_id)))
$$;
revoke all on function inst.comm_teaches(text, text, text) from public;

-- a learner under 18: a learner with no staff role, marked under age (until adult_on), or with an active guardian here
create or replace function inst.comm_minor(p_tenant text, p_person text, p_today date) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.memberships m
                  where m.tenant_id = p_tenant and m.person_id = p_person and m.status = 'active'
                    and 'learner' = any (m.roles) and not (m.roles && array['owner', 'admin', 'staff', 'teacher']))
     and (exists (select 1 from inst.under_age u where u.tenant_id = p_tenant and u.person_id = p_person
                     and (u.adult_on is null or u.adult_on > p_today))
          or exists (select 1 from inst.relations r join inst.memberships g
                        on g.tenant_id = r.tenant_id and g.person_id = r.subject_id and g.status = 'active'
                      where r.tenant_id = p_tenant and r.relation = 'guardian_of' and r.object_id = p_person))
$$;
revoke all on function inst.comm_minor(text, text, date) from public;

-- what the rules need about the person asking and another member (PairFacts in src/contracts/messaging.ts)
create or replace function inst.comm_pair_facts(p_tenant text, p_other text, p_today date) returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare
  me text := inst.current_person();
  my_roles text[];
  other_roles text[];
  me_minor boolean;
  other_minor boolean;
  my_classes text[];
begin
  select m.roles into my_roles from inst.memberships m where m.tenant_id = p_tenant and m.person_id = me and m.status = 'active';
  if my_roles is null then raise exception 'not a member' using errcode = '42501'; end if;
  select m.roles into other_roles from inst.memberships m where m.tenant_id = p_tenant and m.person_id = p_other and m.status = 'active';
  me_minor := inst.comm_minor(p_tenant, me, p_today);
  other_minor := inst.comm_minor(p_tenant, p_other, p_today);
  select coalesce(array_agg(e.class_id), '{}') into my_classes from inst.enrolments e
   where e.tenant_id = p_tenant and e.person_id = me and e.role = 'learner' and e.until_ms is null and e.class_id is not null;
  return jsonb_build_object(
    'myRoles', to_jsonb(my_roles),
    'otherRoles', to_jsonb(coalesce(other_roles, '{}'::text[])),
    'iTeachOther', inst.comm_teaches(p_tenant, me, p_other),
    'otherTeachesMe', inst.comm_teaches(p_tenant, p_other, me),
    'shareClass', exists (select 1 from inst.enrolments e
                           where e.tenant_id = p_tenant and e.person_id = p_other and e.role = 'learner' and e.until_ms is null
                             and e.class_id = any (my_classes)),
    'iGuardOther', exists (select 1 from inst.relations r where r.tenant_id = p_tenant and r.subject_id = me
                              and r.relation = 'guardian_of' and r.object_id = p_other),
    'otherGuardsMe', exists (select 1 from inst.relations r where r.tenant_id = p_tenant and r.subject_id = p_other
                                and r.relation = 'guardian_of' and r.object_id = me),
    'iTeachOthersWard', exists (select 1 from inst.relations r where r.tenant_id = p_tenant and r.subject_id = p_other
                                   and r.relation = 'guardian_of' and inst.comm_teaches(p_tenant, me, r.object_id)),
    'otherTeachesMyWard', exists (select 1 from inst.relations r where r.tenant_id = p_tenant and r.subject_id = me
                                     and r.relation = 'guardian_of' and inst.comm_teaches(p_tenant, p_other, r.object_id)),
    'meMinor', me_minor,
    'otherMinor', other_minor,
    'guardians', coalesce((
      select jsonb_agg(jsonb_build_object(
               'guardianId', r.subject_id, 'wardId', r.object_id,
               'staffContact', coalesce(g.staff_contact, 'school'), 'peers', coalesce(g.peers, true), 'sees', coalesce(g.sees, true))
             order by r.object_id, r.subject_id)
        from inst.relations r
        join inst.memberships m on m.tenant_id = r.tenant_id and m.person_id = r.subject_id and m.status = 'active'
        left join inst.guardian_messaging_rules g
          on g.tenant_id = r.tenant_id and g.guardian_id = r.subject_id and g.ward_id = r.object_id
       where r.tenant_id = p_tenant and r.relation = 'guardian_of'
         and r.object_id = any (array_remove(array[case when me_minor then me end, case when other_minor then p_other end], null))
    ), '[]'::jsonb));
end $$;
revoke all on function inst.comm_pair_facts(text, text, date) from public;

-- who an announcement to a scope reaches now (Audience in src/ports/messaging.ts): only for a person who may announce there
-- (a manager, a role allowing announcement.publish in the unit or above it, a teacher of the class; anyone else: null);
-- staff first, then
-- learners, then guardians, each person once; at most p_max + 1 in all
create or replace function inst.comm_audience(p_tenant text, p_scope text, p_unit text, p_class text, p_audience text[], p_max integer)
  returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare
  classes text[];
  units text[] := '{}';
  staff text[] := '{}';
  learners text[] := '{}';
  guardians text[] := '{}';
  in_scope text[];
  room integer := p_max + 1;
begin
  if not (inst.person_holds(p_tenant)
          and (inst.person_holds(p_tenant, array['owner', 'admin'])
               or inst.person_may_in_unit(p_tenant, p_unit, 'announcement.publish')
               or inst.person_in_class(p_tenant, p_class, true))) then
    -- null, not an error: the caller audits the refusal in the same transaction
    return null;
  end if;
  if p_scope = 'class' then
    classes := array_remove(array[p_class], null);
  elsif p_scope = 'unit' and p_unit is not null then
    select coalesce(array_agg(x.descendant_id), '{}') into units from inst.org_unit_paths x
     where x.tenant_id = p_tenant and x.ancestor_id = p_unit;
    select coalesce(array_agg(u.class_id), '{}') into classes from inst.org_units u
     where u.tenant_id = p_tenant and u.id = any (units) and u.class_id is not null;
  else
    select coalesce(array_agg(c.id), '{}') into classes from inst.class_spaces c where c.tenant_id = p_tenant;
  end if;
  if 'staff' = any (p_audience) then
    select coalesce(array_agg(p order by p), '{}') into staff from (
      select m.person_id as p from inst.memberships m
       where p_scope = 'school' and m.tenant_id = p_tenant and m.status = 'active'
         and m.roles && array['owner', 'admin', 'staff', 'teacher']
      union
      select t.p from unnest(case when p_scope = 'school' then '{}'::text[] else classes end) as k(c),
                      lateral inst.comm_teachers(p_tenant, k.c) as t(p)
      union
      select r.person_id from inst.unit_roles r where r.tenant_id = p_tenant and r.revoked_at is null and r.unit_id = any (units)
    ) s where exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = s.p and m.status = 'active');
    staff := staff[1:room];
  end if;
  select coalesce(array_agg(distinct p), '{}') into in_scope from (
    select m.person_id as p from inst.memberships m
     where p_scope = 'school' and m.tenant_id = p_tenant and m.status = 'active' and 'learner' = any (m.roles)
    union
    select e.person_id from inst.enrolments e
     where e.tenant_id = p_tenant and e.role = 'learner' and e.until_ms is null and e.class_id = any (classes)
       and exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = e.person_id and m.status = 'active')
  ) s;
  if 'learners' = any (p_audience) then
    select coalesce(array_agg(p order by p), '{}') into learners from unnest(in_scope) as p where not p = any (staff);
    learners := learners[1:greatest(0, room - cardinality(staff))];
  end if;
  if 'guardians' = any (p_audience) then
    select coalesce(array_agg(distinct r.subject_id order by r.subject_id), '{}') into guardians from inst.relations r
     where r.tenant_id = p_tenant and r.relation = 'guardian_of' and r.object_id = any (in_scope)
       and not r.subject_id = any (staff) and not r.subject_id = any (learners)
       and exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = r.subject_id and m.status = 'active');
    guardians := guardians[1:greatest(0, room - cardinality(staff) - cardinality(learners))];
  end if;
  return jsonb_build_object('staff', to_jsonb(staff), 'learners', to_jsonb(learners), 'guardians', to_jsonb(guardians));
end $$;
revoke all on function inst.comm_audience(text, text, text, text, text[], integer) from public;

-- ── the worker's: scheduled announcements that are due, across tenants (never inside a person's unit of work) ─────────
-- (phase-4 review S1-03, S1-13): only of a tenant whose switch `comm` is on — one that is off keeps its announcements
-- waiting without holding up anyone else's — and, after a passing error, not before its next try
-- (its answer gained the number of tries: dropped first, as a function's result type cannot be replaced)
drop function if exists inst.comm_due_announcements(bigint, integer);
create or replace function inst.comm_due_announcements(p_now bigint, p_limit integer)
  returns table (tenant_id text, id text, created_by text, attempts integer)
  language plpgsql stable security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query select a.tenant_id, a.id, a.created_by, a.attempts::integer from inst.announcements a
                where a.status = 'scheduled' and coalesce(a.retry_at, a.send_at) <= p_now
                  and coalesce((select s.value <> 'false'::jsonb from inst.platform_settings s where s.key = 'comm.enabled'), true)
                  and coalesce((select f.enabled from inst.feature_switches f where f.tenant_id = a.tenant_id and f.feature = 'comm'), true)
                order by coalesce(a.retry_at, a.send_at), a.id limit greatest(1, least(p_limit, 500));
end $$;
revoke all on function inst.comm_due_announcements(bigint, integer) from public;

-- its author can no longer send it: it goes to nobody, marked failed
create or replace function inst.comm_announcement_failed(p_tenant text, p_id text, p_at bigint) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  update inst.announcements set status = 'failed', updated_at = p_at, revision = revision + 1
   where tenant_id = p_tenant and id = p_id and status = 'scheduled';
end $$;
revoke all on function inst.comm_announcement_failed(text, text, bigint) from public;

-- a passing error (a dropped connection, a serialisation failure): it stays scheduled and is tried again at p_retry
create or replace function inst.comm_announcement_retry(p_tenant text, p_id text, p_at bigint, p_retry bigint) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  update inst.announcements set attempts = attempts + 1, retry_at = p_retry, updated_at = p_at
   where tenant_id = p_tenant and id = p_id and status = 'scheduled';
end $$;
revoke all on function inst.comm_announcement_retry(text, text, bigint, bigint) from public;

-- ── the lists other files check, extended with what this one adds (whatever another migration added stays) ────────────
-- the quoted values of a check constraint: each 'value' of an ARRAY[...] list, or each element of an '{a,b}' array
-- literal (how a list written with %L::text[] reads back on the next run)
create or replace function inst.check_values(p_table regclass, p_constraint text) returns text[]
  language sql stable set search_path = pg_catalog as $$
  select coalesce(array_agg(distinct x), '{}')
    from pg_constraint c,
         regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m,
         unnest(case when m[1] ~ '^\{.*\}$' then string_to_array(btrim(m[1], '{}'), ',') else array[m[1]] end) as x
   where c.conrelid = p_table and c.conname = p_constraint and x <> ''
$$;
revoke all on function inst.check_values(regclass, text) from public;

do $$
declare
  v text[];
begin
  -- the tenant's feature switch (docs/adr/016): feature 'comm' — and every feature of phase 4, so that the list is whole
  -- whatever order the files ran in (each list is written as ARRAY[...], which every file's reading of it understands)
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- the kinds of notification (TH1-NOT): comm.announcement, comm.message; and 045's (this file defines check_values):
  -- sso.sign_in_held (a child's card locked or a class's page paused, phase-4 review S1-R2-03), roster.attention (a roster
  -- source failing, paused by its failures, or left without its manager, S1-R2-04), comm.announcement_missed (a scheduled
  -- announcement not sent, as it came due too late, S1-R2-14)
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.notifications', 'notifications_kind_check') || array['comm.announcement', 'comm.message', 'sso.sign_in_held', 'roster.attention', 'comm.announcement_missed']) x);
  execute 'alter table inst.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table inst.notifications add constraint notifications_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- the unit actions a tenant's own role may allow (S1-HIER): announcement.publish, and those of 043 and 044
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.role_definitions', 'role_definitions_actions_check')
    || array['enrolment.manage', 'record.support', 'library.approve', 'announcement.publish']) x);
  execute 'alter table inst.role_definitions drop constraint if exists role_definitions_actions_check';
  execute format('alter table inst.role_definitions add constraint role_definitions_actions_check check (cardinality(actions) between 1 and %s and actions <@ array[%s]::text[])',
                 cardinality(v), (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

-- before a person chooses, the kinds of this file are e-mailed too: inst.notification_plan() is generated into
-- 090_policies.sql from DEFAULT_CHANNELS (src/contracts/notify.ts; phase-4 review S1-22)

alter table inst.announcements enable row level security;
alter table inst.announcement_recipients enable row level security;
alter table inst.conversations enable row level security;
alter table inst.conversation_messages enable row level security;
alter table inst.conversation_reads enable row level security;
alter table inst.messaging_rules enable row level security;
alter table inst.guardian_messaging_rules enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.announcements, inst.conversations, inst.conversation_reads, inst.messaging_rules, inst.guardian_messaging_rules to noema_app';
    execute 'grant select, insert on inst.announcement_recipients, inst.conversation_messages to noema_app';
    execute 'revoke delete, truncate on inst.announcements, inst.announcement_recipients, inst.conversations, inst.conversation_messages, inst.conversation_reads, inst.messaging_rules, inst.guardian_messaging_rules from noema_app';
    execute 'grant execute on function inst.person_in_conversation(text, text, boolean), inst.person_announced_to(text, text), inst.person_sends_announcement(text, text), inst.comm_pair_facts(text, text, date), inst.comm_audience(text, text, text, text, text[], integer) to noema_app';
    execute 'grant execute on function inst.comm_due_announcements(bigint, integer), inst.comm_announcement_failed(text, text, bigint), inst.comm_announcement_retry(text, text, bigint, bigint) to noema_app';
  end if;
end $$;
