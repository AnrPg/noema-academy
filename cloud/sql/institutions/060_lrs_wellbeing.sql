-- noema-api / noema-worker: a school's learning record store and its wellbeing alerts (plan S1-LRS, docs/adr/097).
--
--  · The learning record store (LRS): a tenant's managers give the address of the school's LRS (xAPI 1.0.3 or 2.0), its
--    key and secret and what to send; the worker turns the learning events (a hand-in, attendance, a grade) into xAPI
--    statements, sends them and keeps a record of what was sent. The credentials and the key of the pseudonyms are sealed
--    by the server and written, never read back (column grants): only the worker's functions read them. A learner is a
--    pseudonym of the school by default (an HMAC of their id under the school's own key, made by the worker), or the
--    roster's id when the school asks. With the basis `consent` only learners whose `learning_data` consent is given are
--    sent; nobody an erasure is under way for.
--  · Wellbeing alerts: explainable patterns (a sudden drop in hand-ins or attendance, many late nights of work) raised as
--    drafts for two unit roles only — the school counsellor and the wellbeing alert reviewer. No manager, teacher, learner
--    or family reads an alert or its history (row rule wellbeingFor, inst.person_wellbeing_for_learner). Only the times of
--    hand-ins and the marks of attendance are read (inst.wellbeing_facts), never a piece of work or a message.
--
-- The API's role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql).
-- Idempotent: safe to run again. Needs 002 to 055.

-- ── the learning record store ─────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.lrs_configs (
  tenant_id     text primary key references inst.tenants (id) on delete cascade,
  endpoint      text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 500),
  version       text not null check (version in ('1.0.3', '2.0.0')),
  actor         text not null default 'pseudonym' check (actor in ('pseudonym', 'roster_id')),
  home_page     text not null check (home_page ~ '^https://' and char_length(home_page) <= 200),
  kinds         text[] not null check (cardinality(kinds) <= 3 and kinds <@ array['submitted', 'attended', 'scored']::text[]),
  basis         text not null default 'school' check (basis in ('school', 'consent')),
  status        text not null default 'active' check (status in ('active', 'paused')),
  key_hint      text not null check (char_length(key_hint) between 1 and 12),
  -- sealed by the server (fe1./sb1. envelopes of its secret box): written, never read back by the API's role
  credentials   text not null check (char_length(credentials) between 8 and 2000),
  pseudonym_key text not null check (char_length(pseudonym_key) between 8 and 2000),
  created_by    text not null,
  created_at    bigint not null,
  updated_by    text not null,
  updated_at    bigint not null,
  revision      integer not null default 1 check (revision >= 1),
  last_sent_at  bigint,
  last_error    text check (char_length(last_error) <= 200),
  last_error_at bigint
);

-- one statement of the send queue, and the record of what was sent (the statement itself is made by the worker: here only
-- what it says, by id). Its id is a UUID made from what it says, so the same event gives it once.
create table if not exists inst.lrs_statements (
  id          text not null check (id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  event_id    text not null,
  learner_id  text not null,
  class_id    text,
  kind        text not null check (kind in ('submitted', 'attended', 'scored')),
  object      text not null check (object in ('assignment', 'lesson', 'grade')),
  object_id   text not null,
  score       integer check (score is null or score between 0 and 10000),
  occurred_at bigint not null,
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts    integer not null default 0 check (attempts >= 0),
  due_at      bigint not null,
  claimed_at  bigint,
  sent_at     bigint,
  last_status integer,
  last_error  text check (char_length(last_error) <= 200),
  created_at  bigint not null,
  primary key (tenant_id, id),
  check ((kind = 'scored') = (score is not null))
);
create index if not exists lrs_statements_due on inst.lrs_statements (status, due_at);
create index if not exists lrs_statements_tenant on inst.lrs_statements (tenant_id, created_at desc);
create index if not exists lrs_statements_learner on inst.lrs_statements (tenant_id, learner_id);

-- ── wellbeing alerts ─────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.wellbeing_rules (
  tenant_id  text primary key references inst.tenants (id) on delete cascade,
  -- the school's root unit, where its counsellor sets them (null: set by a manager of a school without units)
  unit_id    text,
  thresholds jsonb not null check (jsonb_typeof(thresholds) = 'object'),
  set_by     text not null,
  set_at     bigint not null,
  revision   integer not null default 1 check (revision >= 1)
);

create table if not exists inst.wellbeing_alerts (
  id         text primary key check (id ~ '^wa_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  learner_id text not null,
  -- the signals: kind, the words' key, the measured numbers and the records they rest on (ids only)
  signals    jsonb not null check (jsonb_typeof(signals) = 'array' and jsonb_array_length(signals) between 1 and 3),
  origin     text not null check (origin in ('scan', 'agent')),
  raised_by  text not null,
  raised_at  bigint not null,
  status     text not null default 'new' check (status in ('new', 'acknowledged', 'escalated', 'contacted', 'dismissed')),
  updated_by text not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  unique (tenant_id, id)
);
create index if not exists wellbeing_alerts_learner on inst.wellbeing_alerts (tenant_id, learner_id, updated_at desc);
create index if not exists wellbeing_alerts_tenant on inst.wellbeing_alerts (tenant_id, updated_at desc);

create table if not exists inst.wellbeing_reviews (
  id          text primary key check (id ~ '^wv_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null,
  alert_id    text not null,
  learner_id  text not null,
  action      text not null check (action in ('acknowledge', 'dismiss', 'note', 'escalate', 'contact')),
  routed_to   text check (routed_to in ('counsellor', 'learner', 'guardians', 'teachers')),
  recipients  integer not null default 0 check (recipients between 0 and 1000),
  note        text not null default '' check (char_length(note) <= 2000),
  reviewed_by text not null,
  reviewed_at bigint not null,
  check ((action in ('escalate', 'contact')) = (routed_to is not null)),
  check (action <> 'contact' or routed_to <> 'counsellor'),
  foreign key (tenant_id, alert_id) references inst.wellbeing_alerts (tenant_id, id) on delete cascade
);
create index if not exists wellbeing_reviews_alert on inst.wellbeing_reviews (tenant_id, alert_id, reviewed_at);

-- an alert's history is of that alert's learner; an alert keeps its learner and its first raising
create or replace function inst.wellbeing_review_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.wellbeing_alerts a where a.tenant_id = new.tenant_id and a.id = new.alert_id and a.learner_id = new.learner_id) then
    raise exception 'a review is of the alert''s learner' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.wellbeing_review_check() from public;
drop trigger if exists wellbeing_review_check on inst.wellbeing_reviews;
create trigger wellbeing_review_check before insert on inst.wellbeing_reviews for each row execute function inst.wellbeing_review_check();

create or replace function inst.wellbeing_alert_keep() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if new.learner_id <> old.learner_id or new.tenant_id <> old.tenant_id or new.raised_by <> old.raised_by
     or new.raised_at <> old.raised_at or new.origin <> old.origin then
    raise exception 'an alert keeps its learner and how it was raised' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.wellbeing_alert_keep() from public;
drop trigger if exists wellbeing_alert_keep on inst.wellbeing_alerts;
create trigger wellbeing_alert_keep before update on inst.wellbeing_alerts for each row execute function inst.wellbeing_alert_keep();

-- ── the two wellbeing roles of a unit ────────────────────────────────────────────────────────────────────────────────
-- the built-in roles a unit gives: admin, teacher, staff (042) and now counsellor and wellbeing_reviewer
alter table inst.unit_roles drop constraint if exists unit_roles_role_check;
alter table inst.unit_roles add constraint unit_roles_role_check
  check (role in ('admin', 'teacher', 'staff', 'counsellor', 'wellbeing_reviewer') or role ~ '^rl_[A-Za-z0-9_-]{6,64}$');

-- a role the tenant defines never allows a wellbeing action (only the two built-in roles do)
create or replace function inst.role_definition_not_wellbeing() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if new.actions && array['wellbeing.review', 'wellbeing.counsel']::text[] then
    raise exception 'a defined role never allows a wellbeing action' using errcode = '23514', constraint = 'wellbeing_roles';
  end if;
  return new;
end $$;
revoke all on function inst.role_definition_not_wellbeing() from public;
drop trigger if exists role_definitions_not_wellbeing on inst.role_definitions;
create trigger role_definitions_not_wellbeing before insert or update on inst.role_definitions
  for each row execute function inst.role_definition_not_wellbeing();

-- nobody gives themselves a wellbeing role (phase-4 review S1-01): a manager who could would read every alert of the
-- school; the role is given by another person, and its holders (or the owners) are told (iam.assign_role)
create or replace function inst.unit_role_not_self_wellbeing() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if new.role in ('counsellor', 'wellbeing_reviewer') and new.person_id = new.granted_by then
    raise exception 'nobody gives themselves a wellbeing role' using errcode = '23514', constraint = 'wellbeing_self';
  end if;
  return new;
end $$;
revoke all on function inst.unit_role_not_self_wellbeing() from public;
drop trigger if exists unit_roles_not_self_wellbeing on inst.unit_roles;
create trigger unit_roles_not_self_wellbeing before insert on inst.unit_roles
  for each row execute function inst.unit_role_not_self_wellbeing();

-- the LRS's credentials go only where they went (phase-4 review S1-04): an endpoint on another origin keeps them only if
-- they are given again (integ.configure_lrs refuses first: credentials_needed)
create or replace function inst.lrs_credentials_stay_put() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if new.credentials is not distinct from old.credentials
     and inst.url_origin(new.endpoint) is distinct from inst.url_origin(old.endpoint) then
    raise exception 'the credentials go only where they went' using errcode = '23514', constraint = 'secret_moved';
  end if;
  return new;
end $$;
revoke all on function inst.lrs_credentials_stay_put() from public;
drop trigger if exists lrs_configs_credentials_stay_put on inst.lrs_configs;
create trigger lrs_configs_credentials_stay_put before update on inst.lrs_configs
  for each row execute function inst.lrs_credentials_stay_put();

-- who is told when a wellbeing role of p_person is given or ended (phase-4 review S1-01): the tenant's other counsellors
-- (active members holding the role in any unit), else its owners and admins (phase-4 review S1-R2-07); answered only to
-- whom may give or end roles in the unit, sorted
create or replace function inst.wellbeing_role_watchers(p_tenant text, p_unit text, p_person text) returns setof text
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if not inst.person_may_in_unit(p_tenant, p_unit, 'role.assign') then return; end if;
  return query
    with c as (select distinct r.person_id from inst.unit_roles r
                 join inst.memberships m on m.tenant_id = r.tenant_id and m.person_id = r.person_id and m.status = 'active'
                where r.tenant_id = p_tenant and r.role = 'counsellor' and r.revoked_at is null and r.person_id <> p_person)
    select c.person_id from c
    union
    select m.person_id from inst.memberships m
     where not exists (select 1 from c) and m.tenant_id = p_tenant and m.status = 'active' and m.roles && array['owner', 'admin']
       and m.person_id <> p_person
    order by 1;
end $$;
revoke all on function inst.wellbeing_role_watchers(text, text, text) from public;

-- the units a learner is enrolled in now: each running enrolment's unit (its class's, when the class is placed)
create or replace function inst.wellbeing_learner_units(p_tenant text, p_learner text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select distinct coalesce((select u.id from inst.org_units u where u.tenant_id = e.tenant_id and u.class_id = e.class_id limit 1), e.unit_id)
    from inst.enrolments e
   where e.tenant_id = p_tenant and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null
     and coalesce((select u.id from inst.org_units u where u.tenant_id = e.tenant_id and u.class_id = e.class_id limit 1), e.unit_id) is not null
$$;
revoke all on function inst.wellbeing_learner_units(text, text) from public;

-- rule wellbeingFor: the person holds a wellbeing role (counsellor or wellbeing_reviewer — never a manager's shortcut, nor a
-- defined role) allowing p_action, given in a unit at or above one of the learner's running enrolments
create or replace function inst.person_wellbeing_for_learner(p_tenant text, p_learner text, p_action text) returns boolean
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if p_learner is null or inst.current_person() is null or not inst.person_holds(p_tenant) then return false; end if;
  return exists (
    select 1 from inst.wellbeing_learner_units(p_tenant, p_learner) as lu(unit_id)
      join inst.org_unit_paths x on x.tenant_id = p_tenant and x.descendant_id = lu.unit_id
      join inst.unit_roles r on r.tenant_id = x.tenant_id and r.unit_id = x.ancestor_id
     where r.person_id = inst.current_person() and r.revoked_at is null
       and r.role in ('counsellor', 'wellbeing_reviewer') and inst.unit_builtin_allows(r.role, p_action));
end $$;
revoke all on function inst.person_wellbeing_for_learner(text, text, text) from public;

-- the learners a wellbeing role of the person reaches (for a scan), sorted
create or replace function inst.wellbeing_learners(p_tenant text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select distinct e.person_id from inst.enrolments e
   where e.tenant_id = p_tenant and e.role = 'learner' and e.until_ms is null
     and inst.person_wellbeing_for_learner(p_tenant, e.person_id, 'wellbeing.review')
   order by 1
$$;
revoke all on function inst.wellbeing_learners(text) from public;

-- what a scan reads of the learners the person's role reaches, in [p_from, p_to): the times of hand-ins and the marks of
-- attendance (an absence an excuse covers is `excused`), with the ids they rest on; never a piece of work, a note, a mark's
-- reason
create or replace function inst.wellbeing_facts(p_tenant text, p_learners text[], p_from bigint, p_to bigint) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'learnerId', l.id,
           'handIns', coalesce((select jsonb_agg(jsonb_build_object('at', s.submitted_at, 'ref', s.id) order by s.submitted_at)
                                  from inst.submissions s
                                 where s.tenant_id = p_tenant and s.learner_id = l.id and s.status = 'submitted'
                                   and s.submitted_at >= p_from and s.submitted_at < p_to), '[]'::jsonb),
           'lessons', coalesce((select jsonb_agg(jsonb_build_object(
                                   'at', a.lesson_at,
                                   'status', case when a.mark = 'absent' and exists (
                                                    select 1 from inst.absence_excuses x
                                                     where x.tenant_id = a.tenant_id and x.class_id = a.class_id and x.learner_id = a.learner_id
                                                       and x.from_at <= a.lesson_at and a.lesson_at < x.to_at)
                                                  then 'excused' else a.mark end,
                                   'ref', a.lesson_id) order by a.lesson_at)
                                  from inst.attendance_records a
                                 where a.tenant_id = p_tenant and a.learner_id = l.id
                                   and a.lesson_at >= p_from and a.lesson_at < p_to), '[]'::jsonb)) order by l.id), '[]'::jsonb)
    from (select distinct x as id from unnest(p_learners) as x) l
   where inst.person_wellbeing_for_learner(p_tenant, l.id, 'wellbeing.review')
$$;
revoke all on function inst.wellbeing_facts(text, text[], bigint, bigint) from public;

-- the counsellors whose role reaches the learner (active members), answered only to whom a wellbeing role reaches them
create or replace function inst.wellbeing_counsellors(p_tenant text, p_learner text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select distinct r.person_id
    from inst.wellbeing_learner_units(p_tenant, p_learner) as lu(unit_id)
    join inst.org_unit_paths x on x.tenant_id = p_tenant and x.descendant_id = lu.unit_id
    join inst.unit_roles r on r.tenant_id = x.tenant_id and r.unit_id = x.ancestor_id
    join inst.memberships m on m.tenant_id = r.tenant_id and m.person_id = r.person_id and m.status = 'active'
   where r.role = 'counsellor' and r.revoked_at is null
     and inst.person_wellbeing_for_learner(p_tenant, p_learner, 'wellbeing.review')
   order by 1
$$;
revoke all on function inst.wellbeing_counsellors(text, text) from public;

-- whom a counsellor may invite to talk about the learner (active members): the learner; their guardians with parental
-- responsibility; the teachers of the classes they are in now. Answered only to a counsellor whose role reaches the learner
create or replace function inst.wellbeing_contacts(p_tenant text, p_learner text, p_who text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select distinct w.id from (
    select p_learner as id where p_who = 'learner'
    union
    select g.guardian_id from inst.guardian_links g
     where p_who = 'guardians' and g.tenant_id = p_tenant and g.learner_id = p_learner and g.guardian_id is not null and g.responsibility
    union
    select c.created_by from inst.enrolments e join inst.class_spaces c on c.tenant_id = e.tenant_id and c.id = e.class_id
     where p_who = 'teachers' and e.tenant_id = p_tenant and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null
    union
    select t.person_id from inst.enrolments e join inst.enrolments t on t.tenant_id = e.tenant_id and t.class_id = e.class_id
     where p_who = 'teachers' and e.tenant_id = p_tenant and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null
       and t.role = 'teacher' and t.until_ms is null
    union
    select s.person_id from inst.enrolments e join inst.class_staff s on s.tenant_id = e.tenant_id and s.class_id = e.class_id
     where p_who = 'teachers' and e.tenant_id = p_tenant and e.person_id = p_learner and e.role = 'learner' and e.until_ms is null
       and s.role = 'coteacher'
  ) w
  join inst.memberships m on m.tenant_id = p_tenant and m.person_id = w.id and m.status = 'active'
   where inst.person_wellbeing_for_learner(p_tenant, p_learner, 'wellbeing.counsel')
   order by 1
$$;
revoke all on function inst.wellbeing_contacts(text, text, text) from public;

-- ── the worker's send queue ──────────────────────────────────────────────────────────────────────────────────────────
-- a statement's id from its key: a UUID of version 8 over the key's SHA-256 (uuidOfHash in src/contracts/lrs.ts)
create or replace function inst.lrs_statement_id(p_key text) returns text
  language sql immutable set search_path = pg_catalog, inst as $$
  select substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-8' || substr(h, 14, 3) || '-'
         || to_hex((('x' || substr(h, 17, 1))::bit(4)::integer & 3) | 8) || substr(h, 18, 3) || '-' || substr(h, 21, 12)
    from (select encode(sha256(convert_to(p_key, 'UTF8')), 'hex') as h) x
$$;
revoke all on function inst.lrs_statement_id(text) from public;

-- the worker: the statements a learning event gives, for a school whose LRS is active, switched on and wants their kind;
-- never of a learner an erasure is under way for, nor (basis consent) of one without a given learning_data consent
create or replace function inst.lrs_enqueue(p_event jsonb, p_now bigint) returns integer
  language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  t   text := p_event ->> 'tenantid';
  d   jsonb := coalesce(p_event -> 'data', '{}'::jsonb);
  c   inst.lrs_configs;
  k   text;
  n   integer;
begin
  perform inst.webhook_worker_only();
  k := case p_event ->> 'type'
         when 'noema.assign.SubmissionReceived.v1' then 'submitted'
         when 'noema.class.AttendanceRecorded.v1' then 'attended'
         when 'noema.grade.GradeRecorded.v1' then 'scored' end;
  if t is null or k is null then return 0; end if;
  select * into c from inst.lrs_configs where tenant_id = t;
  if c.tenant_id is null or c.status <> 'active' or not (k = any (c.kinds)) then return 0; end if;
  if exists (select 1 from inst.feature_switches f where f.tenant_id = t and f.feature = 'lrs' and not f.enabled) then return 0; end if;
  insert into inst.lrs_statements (id, tenant_id, event_id, learner_id, class_id, kind, object, object_id, score, occurred_at, due_at, created_at)
  select inst.lrs_statement_id(t || '|' || k || '|' || x.object_id || '|' || x.learner_id || '|' || x.version::text),
         t, p_event ->> 'id', x.learner_id, x.class_id, k, x.object, x.object_id, x.score, x.occurred_at, p_now, p_now
    from (
      select s.learner_id, s.class_id, 'assignment' as object, s.assignment_id as object_id, null::integer as score,
             s.submitted_at as occurred_at, s.version::integer as version
        from inst.submissions s
       where k = 'submitted' and s.tenant_id = t and s.id = d ->> 'submissionId' and s.status = 'submitted'
      union all
      select a.learner_id, a.class_id, 'lesson', a.lesson_id, null::integer, a.lesson_at, 1
        from inst.attendance_records a
       where k = 'attended' and a.tenant_id = t and a.lesson_id = d ->> 'lessonId' and a.mark in ('present', 'late')
      union all
      select g.learner_id, g.class_id, 'grade', g.id, g.score, g.taken_at, 1
        from inst.grade_entries g
       where k = 'scored' and g.tenant_id = t and g.id = d ->> 'entryId'
    ) x
   where not exists (select 1 from inst.erasure_requests r
                      where r.tenant_id = t and r.subject_id = x.learner_id and r.status in ('requested', 'running'))
     and (c.basis = 'school' or exists (select 1 from inst.consents q
                                          where q.tenant_id = t and q.subject_id = x.learner_id and q.purpose = 'learning_data'
                                            and q.status = 'given'))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function inst.lrs_enqueue(jsonb, bigint) from public;

-- the worker: claim what is due (and what a stopped worker left claimed for 10 minutes) of the schools whose LRS is active,
-- with what sending needs: the sealed credentials and pseudonym key, and the roster's id of each learner
create or replace function inst.lrs_claim(p_now bigint, p_limit integer)
returns table (tenant_id text, endpoint text, version text, actor text, home_page text, credentials text, pseudonym_key text,
               statements jsonb)
  language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  perform inst.webhook_worker_only();
  return query
  with due as (
    select s.tenant_id, s.id from inst.lrs_statements s
      join inst.lrs_configs c on c.tenant_id = s.tenant_id and c.status = 'active'
     where (s.status = 'pending' and s.due_at <= p_now) or (s.status = 'sending' and s.claimed_at < p_now - 600000)
     order by s.due_at
     limit greatest(1, least(p_limit, 500))
     for update of s skip locked
  ), claimed as (
    update inst.lrs_statements s set status = 'sending', claimed_at = p_now, attempts = s.attempts + 1
      from due where s.tenant_id = due.tenant_id and s.id = due.id
    returning s.*
  )
  select c.tenant_id, c.endpoint, c.version, c.actor, c.home_page, c.credentials, c.pseudonym_key,
         jsonb_agg(jsonb_build_object(
           'id', x.id, 'tenantId', x.tenant_id, 'eventId', x.event_id, 'learnerId', x.learner_id, 'classId', x.class_id,
           'kind', x.kind, 'object', x.object, 'objectId', x.object_id, 'score', x.score, 'occurredAt', x.occurred_at,
           'status', x.status, 'attempts', x.attempts, 'dueAt', x.due_at, 'sentAt', x.sent_at, 'lastStatus', x.last_status,
           'lastError', x.last_error, 'createdAt', x.created_at,
           'rosterId', (select min(e.external_id) from inst.external_ids e
                         where e.tenant_id = x.tenant_id and e.kind = 'person' and e.internal_id = x.learner_id and e.state = 'active'))
           order by x.occurred_at, x.id)
    from claimed x join inst.lrs_configs c on c.tenant_id = x.tenant_id
   group by c.tenant_id, c.endpoint, c.version, c.actor, c.home_page, c.credentials, c.pseudonym_key;
end $$;
revoke all on function inst.lrs_claim(bigint, integer) from public;

-- the worker: what became of a try (sent, failed for good, or tried again at p_retry). Each id names its claim (attempt):
-- a stopped worker's late word changes nothing. The school's configuration keeps the last success or failure.
create or replace function inst.lrs_finish(p_tenant text, p_ids jsonb, p_status text, p_at bigint, p_retry bigint,
                                           p_http integer, p_error text) returns integer
  language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  perform inst.webhook_worker_only();
  if p_status not in ('sent', 'failed', 'pending') then raise exception 'unknown status %', p_status; end if;
  update inst.lrs_statements s
     set status = p_status,
         sent_at = case when p_status = 'sent' then p_at end,
         due_at = case when p_status = 'pending' then coalesce(p_retry, p_at) else s.due_at end,
         claimed_at = null,
         last_status = p_http,
         last_error = left(p_error, 200)
    from jsonb_to_recordset(p_ids) as i(id text, attempt integer)
   where s.tenant_id = p_tenant and s.id = i.id and s.status = 'sending' and s.attempts = i.attempt;
  get diagnostics n = row_count;
  if n > 0 then
    if p_status = 'sent' then
      update inst.lrs_configs set last_sent_at = p_at where tenant_id = p_tenant;
    else
      update inst.lrs_configs set last_error = left(coalesce(p_error, 'http_' || p_http::text), 200), last_error_at = p_at
       where tenant_id = p_tenant;
    end if;
  end if;
  return n;
end $$;
revoke all on function inst.lrs_finish(text, jsonb, text, bigint, bigint, integer, text) from public;

-- an xAPI export of a class (integ.export_xapi, S1-REP's exports): its learning facts over [p_from, p_to) as the queue would
-- make them — the kinds the school chose, no learner an erasure is under way for, on the basis of consent only learners
-- whose learning_data consent is given — each with the roster's id, the first p_limit in time; with the school's actor,
-- homePage and sealed pseudonym key (the server's key opens it; the credentials are never read). The tenant's managers
-- only: nothing for anyone else, nor for a school without an LRS.
create or replace function inst.lrs_export(p_tenant text, p_class text, p_from bigint, p_to bigint, p_limit integer)
returns table (actor text, home_page text, pseudonym_key text, facts jsonb)
  language plpgsql stable security definer set search_path = pg_catalog, inst as $$
declare
  c inst.lrs_configs;
begin
  if inst.current_person() is null or not inst.person_holds(p_tenant, array['owner', 'admin']) then return; end if;
  select * into c from inst.lrs_configs l where l.tenant_id = p_tenant;
  if c.tenant_id is null then return; end if;
  -- the switch lrs off: nothing (ADR 016, as inst.lrs_enqueue; phase-4 review S1-17). A paused LRS still exports: pausing
  -- stops the sending, not the school's own file
  if exists (select 1 from inst.feature_switches f where f.tenant_id = p_tenant and f.feature = 'lrs' and not f.enabled) then
    return;
  end if;
  return query
  select c.actor, c.home_page, c.pseudonym_key, coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', y.id, 'learnerId', y.learner_id, 'classId', y.class_id, 'kind', y.kind, 'object', y.object,
             'objectId', y.object_id, 'score', y.score, 'occurredAt', y.occurred_at,
             'rosterId', (select min(e.external_id) from inst.external_ids e
                           where e.tenant_id = p_tenant and e.kind = 'person' and e.internal_id = y.learner_id and e.state = 'active'))
             order by y.occurred_at, y.id)
      from (
        select inst.lrs_statement_id(p_tenant || '|' || x.kind || '|' || x.object_id || '|' || x.learner_id || '|' || x.version::text) as id,
               x.*
          from (
            select 'submitted' as kind, s.learner_id, s.class_id, 'assignment' as object, s.assignment_id as object_id,
                   null::integer as score, s.submitted_at as occurred_at, s.version::integer as version
              from inst.submissions s
             where 'submitted' = any (c.kinds) and s.tenant_id = p_tenant and s.class_id = p_class and s.status = 'submitted'
               and s.submitted_at >= p_from and s.submitted_at < p_to
            union all
            select 'attended', a.learner_id, a.class_id, 'lesson', a.lesson_id, null::integer, a.lesson_at, 1
              from inst.attendance_records a
             where 'attended' = any (c.kinds) and a.tenant_id = p_tenant and a.class_id = p_class and a.mark in ('present', 'late')
               and a.lesson_at >= p_from and a.lesson_at < p_to
            union all
            select 'scored', g.learner_id, g.class_id, 'grade', g.id, g.score, g.taken_at, 1
              from inst.grade_entries g
             where 'scored' = any (c.kinds) and g.tenant_id = p_tenant and g.class_id = p_class
               and g.taken_at >= p_from and g.taken_at < p_to
               and not exists (select 1 from inst.grade_entries r where r.tenant_id = p_tenant and r.replaces = g.id)
          ) x
         where not exists (select 1 from inst.erasure_requests r
                            where r.tenant_id = p_tenant and r.subject_id = x.learner_id and r.status in ('requested', 'running'))
           and (c.basis = 'school' or exists (select 1 from inst.consents q
                                                where q.tenant_id = p_tenant and q.subject_id = x.learner_id
                                                  and q.purpose = 'learning_data' and q.status = 'given'))
         order by x.occurred_at, 1
         limit greatest(0, p_limit)
      ) y), '[]'::jsonb);
end $$;
revoke all on function inst.lrs_export(text, text, bigint, bigint, integer) from public;

-- a write in the name of a person whose data in the tenant is being erased is refused (042's check)
do $$
declare
  t record;
begin
  for t in select * from (values ('lrs_configs', 'updated_by'), ('wellbeing_rules', 'set_by'), ('wellbeing_alerts', 'updated_by'),
                                  ('wellbeing_reviews', 'reviewed_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- ── the lists other files check, extended with what this one adds (048's inst.check_values) ────────────────────────────
do $$
declare
  v text[];
begin
  -- the tenant's feature switches (docs/adr/016): lrs, wellbeing_alerts
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm', 'calendar',
             'workload', 'oral_checks', 'exams', 'office', 'exam_diagnosis', 'early_warning', 'progress_reports', 'normalisation',
             'portfolio', 'school_reports', 'course_evaluation', 'report_exports', 'programme_learning', 'lrs', 'wellbeing_alerts']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- the kinds of notification (TH1-NOT): wellbeing.escalated, wellbeing.contact, wellbeing.role (a wellbeing role given or
  -- ended, phase-4 review S1-01)
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.notifications', 'notifications_kind_check')
    || array['wellbeing.escalated', 'wellbeing.contact', 'wellbeing.role']) x);
  execute 'alter table inst.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table inst.notifications add constraint notifications_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- the unit actions: the wellbeing ones are in the list (UNIT_ACTIONS), and a defined role is still refused them by the
  -- trigger above (only the built-in counsellor and wellbeing_reviewer hold them)
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.role_definitions', 'role_definitions_actions_check')
    || array['learning.overview', 'wellbeing.review', 'wellbeing.counsel']) x);
  execute 'alter table inst.role_definitions drop constraint if exists role_definitions_actions_check';
  execute format('alter table inst.role_definitions add constraint role_definitions_actions_check check (cardinality(actions) between 1 and %s and actions <@ array[%s]::text[])',
                 cardinality(v), (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

-- before a person chooses, the kinds of this file are e-mailed too: inst.notification_plan() is generated into
-- 090_policies.sql from DEFAULT_CHANNELS (src/contracts/notify.ts; phase-4 review S1-22)

alter table inst.lrs_configs enable row level security;
alter table inst.lrs_statements enable row level security;
alter table inst.wellbeing_rules enable row level security;
alter table inst.wellbeing_alerts enable row level security;
alter table inst.wellbeing_reviews enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- the credentials and the pseudonym key are written, never read back
    execute 'revoke select, update on inst.lrs_configs from noema_app';
    execute 'grant insert, delete on inst.lrs_configs to noema_app';
    execute 'grant select (tenant_id, endpoint, version, actor, home_page, kinds, basis, status, key_hint, created_by, created_at, updated_by, updated_at, revision, last_sent_at, last_error, last_error_at) on inst.lrs_configs to noema_app';
    execute 'grant update (endpoint, version, actor, home_page, kinds, basis, status, key_hint, credentials, pseudonym_key, updated_by, updated_at, revision, last_error, last_error_at) on inst.lrs_configs to noema_app';
    execute 'grant select on inst.lrs_statements to noema_app';
    execute 'grant update (status, attempts, due_at, claimed_at, last_error) on inst.lrs_statements to noema_app';
    execute 'grant select, insert, update on inst.wellbeing_rules, inst.wellbeing_alerts to noema_app';
    execute 'grant select, insert on inst.wellbeing_reviews to noema_app';
    execute 'revoke delete, truncate on inst.lrs_statements, inst.wellbeing_rules, inst.wellbeing_alerts, inst.wellbeing_reviews from noema_app';
    execute 'revoke update on inst.wellbeing_reviews from noema_app';
    execute 'grant execute on function inst.person_wellbeing_for_learner(text, text, text), inst.wellbeing_learners(text), inst.wellbeing_facts(text, text[], bigint, bigint), inst.wellbeing_counsellors(text, text), inst.wellbeing_contacts(text, text, text), inst.wellbeing_role_watchers(text, text, text) to noema_app';
    execute 'grant execute on function inst.lrs_enqueue(jsonb, bigint), inst.lrs_claim(bigint, integer), inst.lrs_finish(text, jsonb, text, bigint, bigint, integer, text) to noema_app';
    execute 'grant execute on function inst.lrs_export(text, text, bigint, bigint, integer) to noema_app';
  end if;
  -- the worker's queue of the learning events (pgmq.create needs the owner: created here, not by the worker)
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    perform pgmq.create('integrations_lrs');
  end if;
end $$;
