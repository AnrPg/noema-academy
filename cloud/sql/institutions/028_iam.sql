-- noema-api: the fixes of the phase-2 review (round 1, slice S1) that need the database: the members' own display names
-- and the people directory (iam.list_members, iam.get_people), the guards of memberships, the worker's leases, the audit
-- log's actor kind, outsiders' refusals kept apart from a tenant's log, the audit anchors, the erasure gaps and the
-- worker-only functions behind their own role. Runs after 027_pedagogy.sql and before 090_policies.sql. Idempotent:
-- safe to run again.

-- ── the worker's periodic tasks (S1-19): one replica runs a task per period; the period's end outlives a rollout ──────
create table if not exists inst.worker_leases (
  task   text primary key check (task ~ '^[a-z][a-z0-9_.]{2,80}$'),
  holder text not null check (char_length(holder) between 1 and 200),
  until  timestamptz not null
);

-- ── the members' own names and the people directory (S1-04, S3-02) ────────────────────────────────────────────────
-- A member's name in a tenant, set by the member themselves (when they join, or later: iam.set_display_name); it goes
-- with the membership row when they are erased (006: the identity step deletes the row).
alter table inst.memberships add column if not exists display_name text
  check (display_name is null or (char_length(display_name) between 1 and 80 and display_name ~ '\S'));

-- the classes of a tenant the person teaches (created them, co-teaches with their creator, or is enrolled as a teacher)
create or replace function inst.taught_classes(p_tenant text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select c.id from inst.class_spaces c
   where c.tenant_id = p_tenant and inst.person_holds(p_tenant)
     and (c.created_by = inst.current_person()
          or inst.person_related(p_tenant, 'co_teacher', c.created_by)
          or exists (select 1 from inst.enrolments e where e.tenant_id = p_tenant and e.class_id = c.id
                       and e.person_id = inst.current_person() and e.until_ms is null and e.role = 'teacher'))
$$;
revoke all on function inst.taught_classes(text) from public;

-- whom the person may see in a tenant (an active member only): everyone for an owner, admin or staff member; otherwise
-- themselves, the people they stand in a relation to (either way), the members of the classes they teach, and the
-- teachers of the classes they or their wards are in. The memory adapter keeps the same rule (visiblePeople).
create or replace function inst.visible_people(p_tenant text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  with me as (select inst.current_person() as id where inst.person_holds(p_tenant)),
  wide as (select 1 from me where inst.person_holds(p_tenant, array['owner', 'admin', 'staff'])),
  wards as (select x.object_id as id from inst.relations x, me
             where x.tenant_id = p_tenant and x.subject_id = me.id and x.relation = 'guardian_of'),
  their_classes as (select e.class_id from inst.enrolments e
                     where e.tenant_id = p_tenant and e.until_ms is null and e.class_id is not null
                       and e.person_id in (select id from me union select id from wards))
  select m.person_id from inst.memberships m where m.tenant_id = p_tenant and exists (select 1 from wide)
  union select id from me
  union select case when x.subject_id = me.id then x.object_id else x.subject_id end
          from inst.relations x, me where x.tenant_id = p_tenant and (x.subject_id = me.id or x.object_id = me.id)
  union select c.created_by from inst.class_spaces c where c.id in (select taught_classes from inst.taught_classes(p_tenant))
  union select e.person_id from inst.enrolments e
         where e.tenant_id = p_tenant and e.until_ms is null and e.class_id in (select taught_classes from inst.taught_classes(p_tenant))
  union select c.created_by from inst.class_spaces c where c.tenant_id = p_tenant and c.id in (select class_id from their_classes)
  union select e.person_id from inst.enrolments e
         where e.tenant_id = p_tenant and e.until_ms is null and e.role = 'teacher' and e.class_id in (select class_id from their_classes)
$$;
revoke all on function inst.visible_people(text) from public;

-- iam.list_members: the members the person may list (everyone for an owner, admin or staff member; the members of the
-- classes they teach for a teacher; otherwise only themselves), oldest first, a page after (at ms, person)
create or replace function inst.member_directory(p_tenant text, p_role text, p_after_ms bigint, p_after_person text, p_limit integer)
  returns table (person_id text, roles text[], status text, created_ms bigint, updated_ms bigint, display_name text)
  language sql stable security definer set search_path = inst, pg_temp as $$
  with may as (
    select m.person_id from inst.memberships m
     where m.tenant_id = p_tenant and inst.person_holds(p_tenant, array['owner', 'admin', 'staff'])
    union select inst.current_person() where inst.person_holds(p_tenant)
    union select c.created_by from inst.class_spaces c where c.id in (select taught_classes from inst.taught_classes(p_tenant))
    union select e.person_id from inst.enrolments e
           where e.tenant_id = p_tenant and e.until_ms is null and e.class_id in (select taught_classes from inst.taught_classes(p_tenant))
  )
  select m.person_id, m.roles, m.status, (floor(extract(epoch from m.created_at) * 1000))::bigint,
         (floor(extract(epoch from m.updated_at) * 1000))::bigint, m.display_name
    from inst.memberships m
   where m.tenant_id = p_tenant and m.person_id in (select person_id from may)
     and (p_role is null or p_role = any (m.roles))
     and (p_after_ms is null or ((floor(extract(epoch from m.created_at) * 1000))::bigint, m.person_id) > (p_after_ms, p_after_person))
   order by 4, 1
   limit greatest(1, least(p_limit, 500))
$$;
revoke all on function inst.member_directory(text, text, bigint, text, integer) from public;

-- iam.get_people: the names of the people the person may see (visible_people), of those asked for
create or replace function inst.people_names(p_tenant text, p_ids text[]) returns table (person_id text, display_name text)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select m.person_id, m.display_name from inst.memberships m
   where m.tenant_id = p_tenant and m.person_id = any (p_ids[1:200]) and m.display_name is not null
     and m.person_id in (select inst.visible_people(p_tenant))
   order by 1
$$;
revoke all on function inst.people_names(text, text[]) from public;

-- iam.set_display_name: only the member's own row (whatever their status: a name is theirs)
create or replace function inst.set_display_name(p_tenant text, p_name text, p_now bigint) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare n integer;
begin
  update inst.memberships set display_name = p_name, updated_at = to_timestamp(p_now / 1000.0)
   where tenant_id = p_tenant and person_id = inst.current_person();
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function inst.set_display_name(text, text, bigint) from public;

-- The guard of a membership (S1-20, S1-04): nobody but an owner gives or takes the role owner or ends an owner's
-- membership (a founder's own first membership aside), and nobody but the member names them (a name may only be cleared
-- by someone else). Nothing is checked when no person is named (the worker, a migration).
create or replace function inst.membership_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare
  me text := inst.current_person();
  touches_owner boolean;
begin
  if me is null then return new; end if;
  if tg_op = 'INSERT' then
    touches_owner := 'owner' = any (new.roles);
    if touches_owner and not inst.person_holds(new.tenant_id, array['owner']) and not inst.person_founds(new.tenant_id) then
      raise exception 'only an owner makes an owner' using errcode = '42501';
    end if;
    if new.display_name is not null and new.person_id <> me then
      raise exception 'a member names themselves' using errcode = '42501';
    end if;
    return new;
  end if;
  touches_owner := (new.roles is distinct from old.roles and ('owner' = any (old.roles) or 'owner' = any (new.roles)))
                   or (new.status is distinct from old.status and old.status = 'active' and 'owner' = any (old.roles));
  if touches_owner and not inst.person_holds(new.tenant_id, array['owner']) then
    raise exception 'only an owner gives, takes or ends the role owner' using errcode = '42501';
  end if;
  if new.display_name is distinct from old.display_name and new.display_name is not null and new.person_id <> me then
    raise exception 'a member names themselves' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists membership_guard on inst.memberships;
create trigger membership_guard before insert or update on inst.memberships
  for each row execute function inst.membership_guard();

-- ── the audit log: who or what acted, and outsiders kept out of a tenant's chain (S1-08, S1-10) ─────────────────────
-- actor_kind says whether a person acted themselves or an agent acted for them (the transaction's noema.via, set by the
-- API from the caller's token: docs/adr/024); it is part of the hashed text, as it always was.
alter table inst.audit_log drop constraint if exists audit_log_actor_kind_check;
alter table inst.audit_log add constraint audit_log_actor_kind_check check (actor_kind in ('person', 'agent', 'service'));

-- A refusal of someone who is no active member of the tenant is not the tenant's record: it is counted here, per tenant,
-- actor, action and hour, without the target they named (it could be any text). Platform operators read it; no API
-- role does. Swept after 90 days by inst.security_events_sweep.
create table if not exists inst.security_events (
  tenant_id text not null,
  actor_id  text not null,
  action    text not null check (char_length(action) <= 100),
  hour_ms   bigint not null,
  attempts  integer not null default 1 check (attempts > 0),
  primary key (tenant_id, actor_id, action, hour_ms)
);
create index if not exists security_events_hour on inst.security_events (hour_ms);

-- the chain's one writer (no grant to the API's role): the next entry of a tenant's chain, by the given actor
create or replace function inst.audit_write(p_tenant text, p_actor text, p_kind text, p_action text, p_target text,
                                            p_outcome text, p_reasons text[], p_correlation text, p_at bigint)
  returns setof inst.audit_log
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_seq    bigint;
  v_prev   text;
  v_hash   text;
begin
  -- one appender per tenant at a time, so the chain has no forks
  perform pg_advisory_xact_lock(hashtextextended('inst.audit_log:' || p_tenant, 0));
  select l.seq, l.hash into v_seq, v_prev from inst.audit_log l where l.tenant_id = p_tenant order by l.seq desc limit 1;
  v_seq := coalesce(v_seq, 0) + 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_hash := encode(sha256(convert_to(inst.audit_canonical(v_prev, p_tenant, v_seq, p_at, p_actor, p_kind, p_action, p_target,
              p_outcome, coalesce(p_reasons, '{}'), p_correlation), 'UTF8')), 'hex');
  return query insert into inst.audit_log (tenant_id, seq, at_ms, actor_id, actor_kind, action, target, outcome, reasons, correlation_id, prev_hash, hash)
    values (p_tenant, v_seq, p_at, p_actor, p_kind, p_action, p_target, p_outcome, coalesce(p_reasons, '{}'), p_correlation, v_prev, v_hash)
    returning *;
end $$;
revoke all on function inst.audit_write(text, text, text, text, text, text, text[], text, bigint) from public;

create or replace function inst.audit_append(p_tenant text, p_action text, p_target text, p_outcome text, p_reasons text[],
                                             p_correlation text, p_at bigint) returns setof inst.audit_log
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_person text := inst.current_person();
  v_kind   text := case when current_setting('noema.via', true) = 'agent' then 'agent' else 'person' end;
begin
  if v_person is null or not exists (select 1 from inst.tenants where id = p_tenant) then return; end if;
  if not inst.person_holds(p_tenant) then
    if p_outcome = 'denied' then
      insert into inst.security_events (tenant_id, actor_id, action, hour_ms)
        values (p_tenant, left(v_person, 200), left(p_action, 100), p_at - (p_at % 3600000))
        on conflict (tenant_id, actor_id, action, hour_ms) do update set attempts = inst.security_events.attempts + 1;
    end if;
    return;
  end if;
  return query select * from inst.audit_write(p_tenant, v_person, v_kind, p_action, p_target, p_outcome, p_reasons, p_correlation, p_at);
end $$;
revoke all on function inst.audit_append(text, text, text, text, text[], text, bigint) from public;

-- the end of an erasure is a fact about the request (phase-2 review S1-13): when the person who asked holds no
-- membership any more (a manager demoted or removed meanwhile), the saga records it as service:erasure, so the request
-- still closes. Only for an open request of the person the saga runs as.
create or replace function inst.erasure_audit(p_request text, p_correlation text, p_at bigint) returns boolean
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  r inst.erasure_requests;
begin
  select * into r from inst.erasure_requests where id = p_request;
  if not found or r.requested_by is distinct from inst.current_person() or r.status not in ('requested', 'running') then
    return false;
  end if;
  perform inst.audit_write(r.tenant_id, 'service:erasure', 'service', 'audit.erasure_completed', r.id, 'ok', '{}', p_correlation, p_at);
  return true;
end $$;
revoke all on function inst.erasure_audit(text, text, bigint) from public;

create or replace function inst.security_events_sweep(p_now bigint) returns bigint
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare n bigint;
begin
  delete from inst.security_events where hour_ms < p_now - 90::bigint * 86400000;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function inst.security_events_sweep(bigint) from public;

-- ── grants (the API's role owns no table; the functions above are its only way to these rows) ────────────────────
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.worker_leases to noema_app';
    execute 'grant execute on function inst.audit_append(text, text, text, text, text[], text, bigint), inst.security_events_sweep(bigint), inst.erasure_audit(text, text, bigint) to noema_app';
    execute 'grant execute on function inst.taught_classes(text), inst.visible_people(text), inst.member_directory(text, text, bigint, text, integer), inst.people_names(text, text[]), inst.set_display_name(text, text, bigint) to noema_app';
    -- memberships: the API changes roles and statuses (row-level security: managers; the guard: owners for the role owner)
    -- and names only through inst.set_display_name
    execute 'revoke update on inst.memberships from noema_app';
    execute 'grant update (roles, status, updated_at) on inst.memberships to noema_app';
  end if;
end $$;

-- ── export, every context (phase-2 review S1-12; EXPORT_PARTS in src/contracts/retention.ts) ────────────────────────
-- What the tenant holds about the subject, part by part, for the same callers as inst.export_subject (the subject, or a
-- guardian of a learner marked under age). A part is the rows that are about the subject; what would tell them about
-- someone else is left out: an anonymous reviewer, the other learners named by an assignment or a reteach group, and a
-- device's push keys.
-- The tutor_client_notes part is the notes the subject wrote as a tutor, never those written about them: a tutor's notes
-- are theirs alone (ADR 042, phase-2 review R2-S2-12).
create or replace function inst.export_parts(p_tenant text, p_subject text) returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare
  out  jsonb := '{}';
  part record;
  v    jsonb;
begin
  if inst.export_subject(p_tenant, p_subject) is null then return null; end if;
  for part in select * from (values
    ('notify_prefs',          'select to_jsonb(t) from inst.notify_prefs t where t.person_id = $2'),
    ('push_devices',          'select jsonb_build_object(''created_at'', t.created_at) from inst.push_subscriptions t where t.person_id = $2'),
    ('notifications',         'select to_jsonb(t) from inst.notifications t where t.tenant_id = $1 and t.person_id = $2'),
    ('enrolments',            'select to_jsonb(t) from inst.enrolments t where t.tenant_id = $1 and t.person_id = $2'),
    ('share_contracts',       'select to_jsonb(t) from inst.share_contracts t where t.tenant_id = $1 and t.person_id = $2'),
    ('shared_events',         'select to_jsonb(t) from inst.shared_events t where t.tenant_id = $1 and t.person_id = $2'),
    ('class_posts',           'select to_jsonb(t) from inst.class_posts t where t.tenant_id = $1 and t.author_id = $2'),
    ('assignments',           'select to_jsonb(t) || jsonb_build_object(''learners'', jsonb_build_array($2)) from inst.assignments t where t.tenant_id = $1 and $2 = any(coalesce(t.learners, ''{}''))'),
    ('assignment_variants',   'select to_jsonb(t) from inst.assignment_variants t where t.tenant_id = $1 and t.learner_id = $2'),
    ('assignment_extensions', 'select to_jsonb(t) from inst.assignment_extensions t where t.tenant_id = $1 and t.learner_id = $2'),
    ('assignment_groups',     'select to_jsonb(t) from inst.assignment_groups t where t.tenant_id = $1 and $2 = any(t.members)'),
    ('submissions',           'select to_jsonb(t) from inst.submissions t where t.tenant_id = $1 and (t.learner_id = $2 or $2 = any(coalesce(t.members, ''{}'')))'),
    ('submission_parts',      'select to_jsonb(t) from inst.submission_parts t where t.tenant_id = $1 and (t.learner_id = $2 or $2 = any(coalesce(t.members, ''{}'')))'),
    ('submission_versions',   'select to_jsonb(t) from inst.submission_versions t where t.tenant_id = $1 and (t.learner_id = $2 or $2 = any(coalesce(t.members, ''{}'')))'),
    ('submission_grades',     'select to_jsonb(t) from inst.submission_grades t where t.tenant_id = $1 and (t.learner_id = $2 or $2 = any(coalesce(t.members, ''{}'')))'),
    ('submission_comments',   'select to_jsonb(t) from inst.submission_comments t where t.tenant_id = $1 and (t.learner_id = $2 or $2 = any(coalesce(t.members, ''{}'')))'),
    ('peer_reviews_written',  'select to_jsonb(t) from inst.peer_reviews t where t.tenant_id = $1 and t.reviewer_id = $2'),
    ('peer_reviews_received', 'select case when t.anonymous then to_jsonb(t) - ''reviewer_id'' else to_jsonb(t) end from inst.peer_reviews t where t.tenant_id = $1 and $2 = any(t.authors) and t.status = ''submitted'''),
    ('tutor_clients',         'select to_jsonb(t) from inst.tutor_clients t where t.tenant_id = $1 and t.learner_id = $2'),
    ('tutor_client_notes',    'select to_jsonb(n) from inst.tutor_client_notes n where n.tenant_id = $1 and n.tutor_id = $2'),
    ('tutor_bookings',        'select to_jsonb(t) from inst.tutor_bookings t where t.tenant_id = $1 and t.learner_id = $2'),
    ('tutor_packages',        'select to_jsonb(t) from inst.tutor_packages t where t.tenant_id = $1 and t.learner_id = $2'),
    ('tutor_ledger',          'select to_jsonb(t) from inst.tutor_ledger t where t.tenant_id = $1 and t.learner_id = $2'),
    ('tutor_reports',         'select to_jsonb(t) from inst.tutor_reports t where t.tenant_id = $1 and t.learner_id = $2'),
    ('grade_entries',         'select to_jsonb(t) from inst.grade_entries t where t.tenant_id = $1 and t.learner_id = $2'),
    ('class_reteach',         'select to_jsonb(t) || jsonb_build_object(''learners'', jsonb_build_array($2)) from inst.class_reteach t where t.tenant_id = $1 and $2 = any(t.learners)'),
    ('tdev_rehearsals',       'select to_jsonb(t) from inst.tdev_rehearsals t where t.tenant_id = $1 and t.person_id = $2'),
    ('tdev_simulations',      'select to_jsonb(t) from inst.tdev_simulations t where t.tenant_id = $1 and t.person_id = $2'),
    ('tdev_studies',          'select to_jsonb(t) from inst.tdev_studies t where t.tenant_id = $1 and t.person_id = $2'),
    ('tdev_progress',         'select to_jsonb(t) from inst.tdev_progress t where t.tenant_id = $1 and t.person_id = $2'),
    ('tdev_progress_heads',   'select to_jsonb(t) from inst.tdev_progress_heads t where t.tenant_id = $1 and t.person_id = $2'),
    ('tdev_badges',           'select to_jsonb(t) from inst.tdev_badges t where t.tenant_id = $1 and t.person_id = $2'),
    ('tdev_observations',     'select to_jsonb(t) from inst.tdev_observations t where t.tenant_id = $1 and (t.person_id = $2 or t.observer_id = $2)'),
    ('tdev_practice_groups',  'select to_jsonb(t) from inst.tdev_practice_groups t where t.tenant_id = $1 and t.created_by = $2'),
    ('tdev_group_members',    'select to_jsonb(t) from inst.tdev_group_members t where t.tenant_id = $1 and t.person_id = $2'),
    ('class_predictions',     'select to_jsonb(t) from inst.class_predictions t where t.tenant_id = $1 and t.made_by = $2'),
    ('unit_roles',            'select to_jsonb(t) from inst.unit_roles t where t.tenant_id = $1 and t.person_id = $2'),
    ('class_staff',           'select to_jsonb(t) from inst.class_staff t where t.tenant_id = $1 and t.person_id = $2'),
    ('reservations',          'select to_jsonb(t) from inst.reservations t where t.tenant_id = $1 and t.reserved_by = $2'),
    ('enrolment_changes',     'select to_jsonb(t) from inst.enrolment_changes t where t.tenant_id = $1 and t.person_id = $2'),
    ('applications',          'select to_jsonb(t) from inst.applications t where t.tenant_id = $1 and (t.applicant_id = $2 or t.learner_id = $2)'),
    ('student_records',       'select to_jsonb(t) from inst.student_records t where t.tenant_id = $1 and t.person_id = $2'),
    ('accommodations',        'select to_jsonb(t) from inst.accommodations t where t.tenant_id = $1 and t.person_id = $2'),
    ('individual_plans',      'select to_jsonb(t) from inst.individual_plans t where t.tenant_id = $1 and t.person_id = $2'),
    ('guardian_links',        'select to_jsonb(t) from inst.guardian_links t where t.tenant_id = $1 and (t.learner_id = $2 or t.guardian_id = $2)'),
    ('child_credentials',     'select to_jsonb(t) - ''qr_secret'' - ''pictures'' from inst.child_credentials t where t.tenant_id = $1 and t.person_id = $2'),
    ('external_ids',          'select to_jsonb(t) from inst.external_ids t where t.tenant_id = $1 and t.person_id = $2'),
    ('class_groups',          'select to_jsonb(t) from inst.class_groups t where t.tenant_id = $1 and $2 = any(t.members)'),
    ('live_answers',          'select to_jsonb(t) from inst.live_answers t where t.tenant_id = $1 and t.learner_id = $2'),
    ('attendance_records',    'select to_jsonb(t) from inst.attendance_records t where t.tenant_id = $1 and t.learner_id = $2'),
    ('absence_excuses',       'select to_jsonb(t) from inst.absence_excuses t where t.tenant_id = $1 and (t.learner_id = $2 or t.given_by = $2)'),
    ('conversations',         'select to_jsonb(t) from inst.conversations t where t.tenant_id = $1 and (t.party_a = $2 or t.party_b = $2)'),
    ('conversation_messages', 'select to_jsonb(t) from inst.conversation_messages t where t.tenant_id = $1 and t.author_id = $2'),
    ('announcement_recipients', 'select to_jsonb(t) from inst.announcement_recipients t where t.tenant_id = $1 and t.person_id = $2'),
    ('guardian_messaging_rules', 'select to_jsonb(t) from inst.guardian_messaging_rules t where t.tenant_id = $1 and (t.guardian_id = $2 or t.ward_id = $2)'),
    ('oral_checks',           'select to_jsonb(t) from inst.oral_checks t where t.tenant_id = $1 and t.learner_id = $2'),
    ('exam_sittings',         'select to_jsonb(t) - ''accommodations_sealed'' from inst.exam_sittings t where t.tenant_id = $1 and t.learner_id = $2'),
    ('exam_marks',            'select to_jsonb(t) from inst.exam_marks t where t.tenant_id = $1 and t.learner_id = $2'),
    ('exam_scripts',          'select to_jsonb(t) from inst.exam_scripts t where t.tenant_id = $1 and t.learner_id = $2'),
    ('exam_responses',        'select to_jsonb(t) from inst.exam_responses t join inst.exam_scripts x on x.tenant_id = t.tenant_id and x.exam_id = t.exam_id and x.code = t.code where t.tenant_id = $1 and x.learner_id = $2'),
    ('exam_scores',           'select to_jsonb(t) from inst.exam_scores t join inst.exam_scripts x on x.tenant_id = t.tenant_id and x.exam_id = t.exam_id and x.code = t.code where t.tenant_id = $1 and x.learner_id = $2'),
    ('exam_appeals',          'select to_jsonb(t) from inst.exam_appeals t where t.tenant_id = $1 and t.learner_id = $2'),
    ('office_hours',          'select to_jsonb(t) from inst.office_hours t where t.tenant_id = $1 and t.staff_id = $2'),
    ('office_bookings',       'select to_jsonb(t) from inst.office_bookings t where t.tenant_id = $1 and (t.staff_id = $2 or t.attendee_id = $2 or t.booked_by = $2)'),
    ('staff_profiles',        'select to_jsonb(t) from inst.staff_profiles t where t.tenant_id = $1 and t.person_id = $2'),
    ('exam_diagnoses',        'select to_jsonb(t) from inst.exam_diagnoses t where t.tenant_id = $1 and t.learner_id = $2'),
    ('progress_reports',      'select to_jsonb(t) from inst.progress_reports t where t.tenant_id = $1 and t.learner_id = $2'),
    ('normalised_marks',      'select to_jsonb(t) from inst.normalised_marks t where t.tenant_id = $1 and t.learner_id = $2'),
    ('portfolio_pieces',      'select to_jsonb(t) from inst.portfolio_pieces t where t.tenant_id = $1 and t.learner_id = $2'),
    ('portfolio_comments',    'select to_jsonb(t) from inst.portfolio_comments t where t.tenant_id = $1 and (t.learner_id = $2 or t.author_id = $2)'),
    ('lti_accounts',          'select jsonb_build_object(''platform_id'', t.platform_id, ''sub'', t.sub, ''created_at'', t.created_at, ''last_launch_at'', t.last_launch_at) from inst.lti_users t where t.tenant_id = $1 and t.person_id = $2'),
    ('programme_members',     'select to_jsonb(t) from inst.programme_members t where t.tenant_id = $1 and t.person_id = $2'),
    ('what_if_scenarios',     'select to_jsonb(t) from inst.what_if_scenarios t where t.tenant_id = $1 and t.person_id = $2'),
    ('transcripts',           'select to_jsonb(t) from inst.transcripts t where t.tenant_id = $1 and t.person_id = $2'),
    ('credentials',           'select to_jsonb(t) - ''jwt'' from inst.credentials t where t.tenant_id = $1 and t.person_id = $2'),
    ('credential_awards',     'select to_jsonb(t) from inst.credential_awards t where t.tenant_id = $1 and t.person_id = $2'),
    ('evaluation_ledger',     'select to_jsonb(t) from inst.evaluation_ledger t where t.tenant_id = $1 and t.person_id = $2'),
    ('report_exports',        'select to_jsonb(t) from inst.report_exports t where t.tenant_id = $1 and t.requested_by = $2'),
    ('tdev_reflections',      'select to_jsonb(t) from inst.tdev_reflections t where t.tenant_id = $1 and t.person_id = $2'),
    ('tdev_advisor_suggestions', 'select to_jsonb(t) from inst.tdev_advisor_suggestions t where t.tenant_id = $1 and t.person_id = $2')
  ) as p(name, q) loop
    execute format('select coalesce(jsonb_agg(r), ''[]''::jsonb) from (%s) as x(r)', part.q) into v using p_tenant, p_subject;
    out := out || jsonb_build_object(part.name, v);
  end loop;
  return out;
end $$;
revoke all on function inst.export_parts(text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.export_parts(text, text) to noema_app';
  end if;
end $$;

-- ── row rules the policies cannot say (phase-2 review S1-20) ────────────────────────────────────────────────────────
-- A notification by someone who is not staff (the policy lets only enrol.joined through) tells only the one who invited
-- them, of their own enrolment. Nothing is checked without a person (the worker's reminders).
create or replace function inst.notification_origin() returns trigger
  language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is null or new.kind <> 'enrol.joined'
     or inst.person_holds(new.tenant_id, array['owner', 'admin', 'teacher']) then
    return new;
  end if;
  if not exists (select 1 from inst.enrolments e join inst.invitations i on i.id = e.invitation_id
                  where e.id = new.source and e.tenant_id = new.tenant_id and e.person_id = new.created_by
                    and i.created_by = new.person_id) then
    raise exception 'a member tells only the one who invited them that they joined' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function inst.notification_origin() from public;
drop trigger if exists notifications_origin on inst.notifications;
create trigger notifications_origin before insert on inst.notifications for each row execute function inst.notification_origin();

-- A shared event goes only under an accepted contract; a contract moves only forward (proposed → accepted, declined or
-- ended; accepted → ended), so a learner cannot open again what a teacher ended.
create or replace function inst.shared_event_open() returns trigger
  language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null
     and not exists (select 1 from inst.share_contracts c where c.id = new.contract_id and c.status = 'accepted') then
    raise exception 'a shared event goes only under an accepted contract' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function inst.shared_event_open() from public;
drop trigger if exists shared_events_open on inst.shared_events;
create trigger shared_events_open before insert on inst.shared_events for each row execute function inst.shared_event_open();

create or replace function inst.share_contract_forward() returns trigger
  language plpgsql set search_path = pg_catalog, inst as $$
begin
  if new.status is distinct from old.status and not (
       (old.status = 'proposed' and new.status in ('accepted', 'declined', 'ended'))
    or (old.status = 'accepted' and new.status = 'ended')) then
    raise exception 'a share contract moves only forward (% → %)', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists share_contracts_forward on inst.share_contracts;
create trigger share_contracts_forward before update on inst.share_contracts for each row
  execute function inst.share_contract_forward();

-- ── oversight: an approval whose run failed is given back (phase-2 review S1-25) ────────────────────────────────────
-- used → approved, for the person who used it, unless the same call has another open item by now
create or replace function inst.oversight_restore(p_id text) returns boolean
  language sql security definer set search_path = inst, pg_temp as $$
  with u as (update inst.oversight_items o set status = 'approved'
              where o.id = p_id and o.requested_by = inst.current_person() and o.status = 'used'
                and not exists (select 1 from inst.oversight_items x
                                 where x.id <> o.id and x.kind = 'approve' and x.tenant_id = o.tenant_id
                                   and x.requested_by = o.requested_by and x.operation = o.operation
                                   and x.input_hash = o.input_hash and x.status in ('pending', 'approved'))
              returning 1)
  select exists (select 1 from u)
$$;
revoke all on function inst.oversight_restore(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.oversight_restore(text) to noema_app';
  end if;
end $$;

-- ── webhooks: one try in flight per subscription; a subscription that fails for days stops (phase-2 review S1-26) ──
alter table inst.webhook_subscriptions add column if not exists failing_since bigint;
alter table inst.webhook_subscriptions drop constraint if exists webhook_subscriptions_disabled_reason_check;
alter table inst.webhook_subscriptions add constraint webhook_subscriptions_disabled_reason_check
  check (disabled_reason in ('unsubscribed', 'gone', 'failing'));
create index if not exists webhook_deliveries_due on inst.webhook_deliveries (status, due_at);

-- one slow endpoint holds up only its own deliveries: a subscription with a try in flight (claimed less than 10 minutes
-- ago) gets no other, and a claim takes at most one per subscription
create or replace function inst.claim_webhooks(p_now bigint, p_limit integer)
returns table (id text, subscription_id text, url text, secret text, event_id text, body text, attempts integer)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  perform inst.webhook_worker_only();
  update inst.webhook_deliveries d set status = 'cancelled', claimed_at = null
    from inst.webhook_subscriptions s
   where s.id = d.subscription_id and s.status = 'disabled' and d.status in ('pending', 'sending');
  return query
  with cand as (
    select distinct on (d.subscription_id) d.id, d.due_at from inst.webhook_deliveries d
     where ((d.status = 'pending' and d.due_at <= p_now) or (d.status = 'sending' and d.claimed_at < p_now - 600000))
       and not exists (select 1 from inst.webhook_deliveries x
                        where x.subscription_id = d.subscription_id and x.status = 'sending' and x.claimed_at >= p_now - 600000)
     order by d.subscription_id, d.due_at
  ), due as (
    select d.id from inst.webhook_deliveries d join cand c on c.id = d.id
     order by c.due_at
     limit greatest(1, least(p_limit, 100))
     for update of d skip locked
  ), claimed as (
    update inst.webhook_deliveries d set status = 'sending', claimed_at = p_now, attempts = d.attempts + 1
      from due where d.id = due.id
    returning d.id, d.subscription_id, d.event_id, d.body, d.attempts
  )
  select c.id, c.subscription_id, s.url, s.secret, c.event_id, c.body, c.attempts
    from claimed c join inst.webhook_subscriptions s on s.id = c.subscription_id;
end $$;

-- as before, and: a try that got through clears failing_since; one that did not starts it; after WEBHOOK_FAILING_DAYS
-- (src/contracts/webhooks.ts) of nothing getting through, the subscription stops (disabled_reason 'failing')
create or replace function inst.finish_webhook(p_id text, p_attempt integer, p_status text, p_at bigint, p_retry bigint,
                                               p_http integer, p_error text, p_gone boolean) returns boolean
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  n integer;
  sub text;
begin
  perform inst.webhook_worker_only();
  if p_status not in ('sent', 'failed', 'pending') then raise exception 'unknown status %', p_status; end if;
  update inst.webhook_deliveries
     set status = p_status,
         sent_at = case when p_status = 'sent' then p_at end,
         due_at = case when p_status = 'pending' then coalesce(p_retry, p_at) else due_at end,
         claimed_at = null,
         last_status = p_http,
         last_error = left(p_error, 200)
   where id = p_id and status = 'sending' and attempts = p_attempt
  returning subscription_id into sub;
  get diagnostics n = row_count;
  if n = 1 and p_gone then
    update inst.webhook_subscriptions set status = 'disabled', disabled_at = p_at, disabled_reason = 'gone'
     where id = sub and status = 'active';
  elsif n = 1 then
    update inst.webhook_subscriptions s
       set failing_since = case when p_status = 'sent' then null else coalesce(s.failing_since, p_at) end
     where s.id = sub and s.status = 'active';
    update inst.webhook_subscriptions s
       set status = 'disabled', disabled_at = p_at, disabled_reason = 'failing', failing_since = null
     where s.id = sub and s.status = 'active' and s.failing_since <= p_at - 5::bigint * 86400000;
  end if;
  return n = 1;
end $$;

-- ── notification deliveries: a deferred try gives its attempt back (phase-2 review S1-29) ──────────────────────────
create or replace function inst.finish_delivery(p_notification text, p_channel text, p_attempt integer, p_status text,
                                                p_at bigint, p_retry bigint, p_error text) returns boolean
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  if p_status not in ('sent', 'skipped', 'failed', 'pending') then raise exception 'unknown status %', p_status; end if;
  update inst.notification_deliveries
     set status = p_status,
         sent_at = case when p_status = 'sent' then p_at end,
         due_at = case when p_status = 'pending' then coalesce(p_retry, p_at) else due_at end,
         claimed_at = null,
         -- a try the pass deferred never started: it does not count towards the limit
         attempts = case when p_status = 'pending' and p_error = 'deferred' then attempts - 1 else attempts end,
         last_error = left(p_error, 200)
   where notification_id = p_notification and channel = p_channel and status = 'sending' and attempts = p_attempt;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- ── the DPA: each signature keeps the SHA-256 of the text signed (DPA_TEXT_SHA256; phase-2 review S1-30) ────────────
alter table inst.dpa_signatures add column if not exists text_sha256 text check (text_sha256 ~ '^[0-9a-f]{64}$');

-- ── the chains' anchors (phase-2 review S1-09) ──────────────────────────────────────────────────────────────────────
-- The worker signs each tenant's head hourly with NOEMA_AUDIT_ANCHOR_KEY, a key the database never sees, and keeps the
-- anchor here. Whoever rewrites a chain in the database (its owner too) recomputes every hash but cannot sign the new
-- head, so audit.verify_chain finds the anchored entry changed. No role but the definer functions below reaches the table.
create table if not exists inst.audit_anchors (
  tenant_id text not null references inst.tenants (id) on delete cascade,
  seq       bigint not null check (seq > 0),
  hash      text not null check (hash ~ '^[0-9a-f]{64}$'),
  at_ms     bigint not null,
  mac       text not null check (mac ~ '^[0-9a-f]{64}$'),
  primary key (tenant_id, seq)
);
revoke all on inst.audit_anchors from public;

-- the worker's: every tenant whose head is newer than its newest anchor
create or replace function inst.audit_unanchored(p_limit integer)
  returns table (tenant_id text, seq bigint, hash text)
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select h.tenant_id, h.seq, h.hash
      from (select distinct on (l.tenant_id) l.tenant_id, l.seq, l.hash from inst.audit_log l order by l.tenant_id, l.seq desc) h
     where not exists (select 1 from inst.audit_anchors a where a.tenant_id = h.tenant_id and a.seq >= h.seq)
     order by h.tenant_id
     limit greatest(1, least(p_limit, 5000));
end $$;
revoke all on function inst.audit_unanchored(integer) from public;

-- the worker's: keep a signed anchor of an entry that is in the chain with that hash
create or replace function inst.audit_anchor_put(p_tenant text, p_seq bigint, p_hash text, p_at bigint, p_mac text)
  returns boolean
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  if not exists (select 1 from inst.audit_log l where l.tenant_id = p_tenant and l.seq = p_seq and l.hash = p_hash) then
    return false;
  end if;
  insert into inst.audit_anchors (tenant_id, seq, hash, at_ms, mac) values (p_tenant, p_seq, p_hash, p_at, p_mac)
    on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function inst.audit_anchor_put(text, bigint, text, bigint, text) from public;

-- a manager's (as the log's own policy): the tenant's newest anchor
create or replace function inst.audit_anchor_latest(p_tenant text) returns setof inst.audit_anchors
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if not inst.person_holds(p_tenant, array['owner', 'admin']) then return; end if;
  return query select * from inst.audit_anchors a where a.tenant_id = p_tenant order by a.seq desc limit 1;
end $$;
revoke all on function inst.audit_anchor_latest(text) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.audit_unanchored(integer), inst.audit_anchor_put(text, bigint, text, bigint, text), inst.audit_anchor_latest(text) to noema_app';
  end if;
end $$;

-- ── the worker's own role (phase-2 review S2-25) ─────────────────────────────────────────────────────────────────────
-- The functions only the worker calls (they refuse inside a person's unit of work, or sweep every tenant) belong to the
-- login role noema_worker once it exists (the cluster makes it; the worker then connects as it). It is a member of
-- noema_app (the outbox, the queues, the jobs, the tables' policies), and the API's role keeps no execute grant on these,
-- so no API code path can call them. Without noema_worker nothing changes here: both processes still share noema_app.
-- Run after every file that grants them (this file follows 010–027; 090 grants none of them).
do $$
declare
  f record;
begin
  if exists (select 1 from pg_roles where rolname = 'noema_worker') and exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant noema_app to noema_worker';
    for f in
      select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'inst' and p.proname = any (array[
         'claim_deliveries', 'finish_delivery', 'webhook_fanout', 'claim_webhooks', 'finish_webhook', 'push_targets',
         'drop_push_subscription', 'take_file_garbage', 'file_garbage_done', 'tutor_remind', 'item_stats_due',
         'item_stats_answers', 'item_stats_current', 'item_stats_save', 'retention_sweep', 'security_events_sweep',
         'audit_unanchored', 'audit_anchor_put'])
    loop
      execute format('grant execute on function %s to noema_worker', f.sig);
      execute format('revoke execute on function %s from noema_app', f.sig);
    end loop;
  end if;
end $$;

-- ── the retention sweep's predicates (phase-2 review S1-27): each category finds its old rows by an index ────────────
create index if not exists notifications_created on inst.notifications (created_at);
create index if not exists webhook_deliveries_created on inst.webhook_deliveries (created_at);
create index if not exists submissions_received on inst.submissions ((coalesce(received_at, started_at)));
create index if not exists grade_entries_taken on inst.grade_entries (taken_at);
create index if not exists class_posts_created on inst.class_posts (created_at);
create index if not exists consents_withdrawn on inst.consents (withdrawn_at) where status = 'withdrawn';
