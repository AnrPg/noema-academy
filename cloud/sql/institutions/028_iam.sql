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

create or replace function inst.audit_append(p_tenant text, p_action text, p_target text, p_outcome text, p_reasons text[],
                                             p_correlation text, p_at bigint) returns setof inst.audit_log
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_person text := inst.current_person();
  v_kind   text := case when current_setting('noema.via', true) = 'agent' then 'agent' else 'person' end;
  v_seq    bigint;
  v_prev   text;
  v_hash   text;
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
  -- one appender per tenant at a time, so the chain has no forks
  perform pg_advisory_xact_lock(hashtextextended('inst.audit_log:' || p_tenant, 0));
  select l.seq, l.hash into v_seq, v_prev from inst.audit_log l where l.tenant_id = p_tenant order by l.seq desc limit 1;
  v_seq := coalesce(v_seq, 0) + 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_hash := encode(sha256(convert_to(inst.audit_canonical(v_prev, p_tenant, v_seq, p_at, v_person, v_kind, p_action, p_target,
              p_outcome, coalesce(p_reasons, '{}'), p_correlation), 'UTF8')), 'hex');
  return query insert into inst.audit_log (tenant_id, seq, at_ms, actor_id, actor_kind, action, target, outcome, reasons, correlation_id, prev_hash, hash)
    values (p_tenant, v_seq, p_at, v_person, v_kind, p_action, p_target, p_outcome, coalesce(p_reasons, '{}'), p_correlation, v_prev, v_hash)
    returning *;
end $$;
revoke all on function inst.audit_append(text, text, text, text, text[], text, bigint) from public;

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
    execute 'grant execute on function inst.audit_append(text, text, text, text, text[], text, bigint), inst.security_events_sweep(bigint) to noema_app';
    execute 'grant execute on function inst.taught_classes(text), inst.visible_people(text), inst.member_directory(text, text, bigint, text, integer), inst.people_names(text, text[]), inst.set_display_name(text, text, bigint) to noema_app';
    -- memberships: the API changes roles and statuses (row-level security: managers; the guard: owners for the role owner)
    -- and names only through inst.set_display_name
    execute 'revoke update on inst.memberships from noema_app';
    execute 'grant update (roles, status, updated_at) on inst.memberships to noema_app';
  end if;
end $$;
