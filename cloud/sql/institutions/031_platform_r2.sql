-- noema-api: the fixes of the phase-2 review (round 2, slice S1) that need the database: a tenant the platform founds
-- for a person, the last owner and the end of a membership serialised and complete, the people a member may name, a
-- device's push state, the audit chain's heads and append-only anchors, a retention sweep its indexes can drive, the
-- outsiders' refusals swept, and webhooks stopped only after sustained failure. Runs after 030_review_fixes.sql and
-- before 090_policies.sql (which grants the worker's functions to noema_worker last: R2-S1-08). Idempotent: safe to run
-- again.

-- ── a tenant the platform founds for a person (R2-S1-01) ─────────────────────────────────────────────────────────────
-- The platform's service (a subject 'service:<ref>') founds a school, a centre or a university for the person it names:
-- their owner membership is the tenant's first, and the service never becomes a member. Only right after it created the
-- tenant (person_founds: it created it and nobody belongs to it yet).
create or replace function inst.found_tenant_owner(p_tenant text, p_owner text, p_at bigint) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  me text := inst.current_person();
begin
  if me is null or me not like 'service:%' or p_owner is null or p_owner like 'service:%' or p_owner = me
     or char_length(p_owner) not between 1 and 200 or not inst.person_founds(p_tenant) then
    return false;
  end if;
  insert into inst.memberships (tenant_id, person_id, roles, status, created_at, updated_at)
    values (p_tenant, p_owner, array['owner', 'admin'], 'active', to_timestamp(p_at / 1000.0), to_timestamp(p_at / 1000.0));
  return true;
end $$;
revoke all on function inst.found_tenant_owner(text, text, bigint) from public;

-- ── the audit log's actor kind: person, agent or service (R2-S1-12) ──────────────────────────────────────────────────
-- The platform's service is no member of the tenants it founds, yet what it does there is the tenant's record: its
-- entries are written with actor_kind 'service' (as is anything the transaction names noema.via = 'service').
create or replace function inst.audit_append(p_tenant text, p_action text, p_target text, p_outcome text, p_reasons text[],
                                             p_correlation text, p_at bigint) returns setof inst.audit_log
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_person text := inst.current_person();
  v_via    text := current_setting('noema.via', true);
  v_kind   text := case when v_via in ('agent', 'service') then v_via else 'person' end;
begin
  if v_person is null or not exists (select 1 from inst.tenants where id = p_tenant) then return; end if;
  if v_person like 'service:%' then
    return query select * from inst.audit_write(p_tenant, v_person, 'service', p_action, p_target, p_outcome, p_reasons, p_correlation, p_at);
    return;
  end if;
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

-- ── the guard of a membership: the owner rules, and the last owner, serialised per tenant (R2-S1-02) ────────────────
-- As 028, and: a change that leaves the tenant without an active owner (an owner demoted, suspended or ended) is refused,
-- after taking the tenant's memberships lock (the lock accept_invitation and erase_step take), so two owners demoting
-- each other at once cannot both pass: the second sees the first's change. Its refusal names the rule last_owner.
create or replace function inst.membership_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare
  me text := inst.current_person();
  touches_owner boolean;
begin
  if tg_op = 'UPDATE' and old.status = 'active' and 'owner' = any (old.roles)
     and (new.status <> 'active' or not ('owner' = any (new.roles)) or new.tenant_id <> old.tenant_id or new.person_id <> old.person_id) then
    perform pg_advisory_xact_lock(hashtextextended('inst.memberships:' || old.tenant_id, 0));
    if not exists (select 1 from inst.memberships m
                    where m.tenant_id = old.tenant_id and m.person_id <> old.person_id
                      and m.status = 'active' and 'owner' = any (m.roles)) then
      raise exception 'the last owner keeps the role: hand the tenant over first'
        using errcode = '23514', constraint = 'last_owner';
    end if;
  end if;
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

-- ── the end of a membership, in one step (R2-S1-03) ─────────────────────────────────────────────────────────────────
-- A manager ends someone's membership (the guard keeps the owner rules): their relations in the tenant go, their current
-- enrolments end now, and so do the share contracts still open with them, so they leave every roster, board and
-- gradebook. false: no such membership, or the caller manages no tenant of that id.
create or replace function inst.end_membership(p_tenant text, p_person text, p_at bigint) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare n integer;
begin
  if inst.current_person() is null or not inst.person_holds(p_tenant, array['owner', 'admin']) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('inst.memberships:' || p_tenant, 0));
  update inst.memberships set status = 'ended', updated_at = to_timestamp(p_at / 1000.0)
   where tenant_id = p_tenant and person_id = p_person;
  get diagnostics n = row_count;
  if n <> 1 then return false; end if;
  delete from inst.relations where tenant_id = p_tenant and (subject_id = p_person or object_id = p_person);
  update inst.share_contracts set status = 'ended', ended_at = p_at, ended_by = inst.current_person()
   where tenant_id = p_tenant and person_id = p_person and status in ('proposed', 'accepted');
  update inst.enrolments set until_ms = p_at where tenant_id = p_tenant and person_id = p_person and until_ms is null;
  return true;
end $$;
revoke all on function inst.end_membership(text, text, bigint) from public;

-- ── whom a member may name (R2-S2-09, R2-S1-03) ─────────────────────────────────────────────────────────────────────
-- As 028, and: the private tutor of a client record whose learner or guardian the person is, and a tutor's own clients'
-- learners and guardians; the co-members of the person's groups; the reviewers of their submitted work whose review is
-- not anonymous. Outside an owner's, admin's or staff member's view, only people whose membership is active.
create or replace function inst.visible_people(p_tenant text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  with me as (select inst.current_person() as id where inst.person_holds(p_tenant)),
  wide as (select 1 from me where inst.person_holds(p_tenant, array['owner', 'admin', 'staff'])),
  wards as (select x.object_id as id from inst.relations x, me
             where x.tenant_id = p_tenant and x.subject_id = me.id and x.relation = 'guardian_of'),
  their_classes as (select e.class_id from inst.enrolments e
                     where e.tenant_id = p_tenant and e.until_ms is null and e.class_id is not null
                       and e.person_id in (select id from me union select id from wards)),
  seen as (
    select id from me
    union select case when x.subject_id = me.id then x.object_id else x.subject_id end
            from inst.relations x, me where x.tenant_id = p_tenant and (x.subject_id = me.id or x.object_id = me.id)
    union select c.created_by from inst.class_spaces c where c.id in (select taught_classes from inst.taught_classes(p_tenant))
    union select e.person_id from inst.enrolments e
           where e.tenant_id = p_tenant and e.until_ms is null and e.class_id in (select taught_classes from inst.taught_classes(p_tenant))
    union select c.created_by from inst.class_spaces c where c.tenant_id = p_tenant and c.id in (select class_id from their_classes)
    union select e.person_id from inst.enrolments e
           where e.tenant_id = p_tenant and e.until_ms is null and e.role = 'teacher' and e.class_id in (select class_id from their_classes)
    union select t.tutor_id from inst.tutor_clients t, me
           where t.tenant_id = p_tenant and (t.learner_id = me.id or t.guardian_id = me.id)
    union select unnest(array[t.learner_id, t.guardian_id]) from inst.tutor_clients t, me
           where t.tenant_id = p_tenant and t.tutor_id = me.id
    union select unnest(g.members) from inst.assignment_groups g, me where g.tenant_id = p_tenant and me.id = any (g.members)
    union select r.reviewer_id from inst.peer_reviews r, me
           where r.tenant_id = p_tenant and r.status = 'submitted' and not r.anonymous and me.id = any (r.authors)
  )
  select m.person_id from inst.memberships m where m.tenant_id = p_tenant and exists (select 1 from wide)
  union select m.person_id from inst.memberships m
         where m.tenant_id = p_tenant and m.status = 'active' and m.person_id in (select id from seen where id is not null)
$$;
revoke all on function inst.visible_people(text) from public;

-- iam.list_members with a name search (R2-S3-03): as member_directory of 028, and p_q: only members whose display name
-- holds that text, in any case
create or replace function inst.member_directory(p_tenant text, p_role text, p_after_ms bigint, p_after_person text, p_limit integer,
                                                 p_q text)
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
     and (p_q is null or strpos(lower(coalesce(m.display_name, '')), lower(p_q)) > 0)
     and (p_after_ms is null or ((floor(extract(epoch from m.created_at) * 1000))::bigint, m.person_id) > (p_after_ms, p_after_person))
   order by 4, 1
   limit greatest(1, least(p_limit, 500))
$$;
revoke all on function inst.member_directory(text, text, bigint, text, integer, text) from public;

-- ── a device's push state (comm.get_push_state) ──────────────────────────────────────────────────────────────────────
-- Whether an endpoint gets pushes at all, and whether for the person asking: the person reads only their own rows, yet
-- the device's own endpoint (a secret only that browser holds) may tell them another account subscribed it last.
create or replace function inst.push_state(p_endpoint text) returns table (subscribed boolean, mine boolean)
  language sql stable security definer set search_path = pg_catalog, inst as $$
  select exists (select 1 from inst.push_subscriptions s where s.endpoint = p_endpoint),
         exists (select 1 from inst.push_subscriptions s where s.endpoint = p_endpoint and s.person_id = inst.current_person())
   where inst.current_person() is not null
$$;
revoke all on function inst.push_state(text) from public;

-- ── the audit chains' heads, and anchors that are never changed (R2-S1-14, R2-S1-04) ─────────────────────────────────
-- One row per tenant: its newest entry and its newest anchor, kept by inst.audit_write and inst.audit_anchor_put, so the
-- hourly anchoring reads the heads (not the whole log) and anchors the longest-waiting first.
create table if not exists inst.audit_heads (
  tenant_id    text primary key references inst.tenants (id) on delete cascade,
  seq          bigint not null check (seq > 0),
  hash         text not null check (hash ~ '^[0-9a-f]{64}$'),
  anchored_seq bigint not null default 0,
  anchored_at  bigint not null default 0
);
create index if not exists audit_heads_waiting on inst.audit_heads (anchored_at) where seq > anchored_seq;
revoke all on inst.audit_heads from public;
insert into inst.audit_heads (tenant_id, seq, hash, anchored_seq, anchored_at)
  select h.tenant_id, h.seq, h.hash, coalesce(a.seq, 0), coalesce(a.at_ms, 0)
    from (select distinct on (l.tenant_id) l.tenant_id, l.seq, l.hash from inst.audit_log l order by l.tenant_id, l.seq desc) h
    left join lateral (select x.seq, x.at_ms from inst.audit_anchors x where x.tenant_id = h.tenant_id order by x.seq desc limit 1) a on true
  on conflict (tenant_id) do nothing;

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
  insert into inst.audit_heads (tenant_id, seq, hash) values (p_tenant, v_seq, v_hash)
    on conflict (tenant_id) do update set seq = excluded.seq, hash = excluded.hash;
  return query insert into inst.audit_log (tenant_id, seq, at_ms, actor_id, actor_kind, action, target, outcome, reasons, correlation_id, prev_hash, hash)
    values (p_tenant, v_seq, p_at, p_actor, p_kind, p_action, p_target, p_outcome, coalesce(p_reasons, '{}'), p_correlation, v_prev, v_hash)
    returning *;
end $$;
revoke all on function inst.audit_write(text, text, text, text, text, text, text[], text, bigint) from public;

-- the worker's: the heads newer than their newest anchor, the longest-waiting first (no scan of the log)
create or replace function inst.audit_unanchored(p_limit integer)
  returns table (tenant_id text, seq bigint, hash text)
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select h.tenant_id, h.seq, h.hash from inst.audit_heads h
     where h.seq > h.anchored_seq
     order by h.anchored_at, h.tenant_id
     limit greatest(1, least(p_limit, 5000));
end $$;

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
  update inst.audit_heads set anchored_seq = greatest(anchored_seq, p_seq), anchored_at = p_at where tenant_id = p_tenant;
  return n = 1;
end $$;

-- a manager's (as the log's own policy): the tenant's anchors in order, for audit.verify_chain to check each of them and
-- that every entry was anchored in time (R2-S1-04)
create or replace function inst.audit_anchor_list(p_tenant text) returns setof inst.audit_anchors
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if not inst.person_holds(p_tenant, array['owner', 'admin']) then return; end if;
  return query select * from inst.audit_anchors a where a.tenant_id = p_tenant order by a.seq;
end $$;
revoke all on function inst.audit_anchor_list(text) from public;

-- an anchor is never changed or removed while its tenant exists: whoever would hide a rewrite by deleting anchors must
-- first drop this trigger (a superuser's act; the worker's logged copy outside the database still shows them)
create or replace function inst.audit_anchor_keep() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from inst.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'an audit anchor is never changed' using errcode = '42501';
end $$;
drop trigger if exists audit_anchors_keep on inst.audit_anchors;
create trigger audit_anchors_keep before update or delete on inst.audit_anchors
  for each row execute function inst.audit_anchor_keep();

-- ── the retention sweep, driven by its indexes (R2-S1-05, R2-S1-06) ─────────────────────────────────────────────────
-- The oldest a row of a category can be and still be kept in some tenant: older than this, a row may be due. A bound the
-- same for every row (the per-tenant period is checked after it), so a btree on the row's time drives the scan.
create or replace function inst.retention_floor(p_now bigint, p_category text, p_default integer) returns bigint
  language sql stable security definer set search_path = inst, pg_temp as $$
  select p_now - 86400000::bigint * least(p_default, coalesce((select min(p.days) from inst.retention_policies p
                                                              where p.category = p_category), p_default))
$$;
revoke all on function inst.retention_floor(bigint, text, integer) from public;

create index if not exists oversight_items_settled on inst.oversight_items ((coalesce(decided_at, created_at)))
  where status in ('rejected', 'used');
create index if not exists guardian_requests_requested on inst.guardian_requests (requested_at);
create index if not exists erasure_requests_finished on inst.erasure_requests (finished_at) where status = 'done';

-- As inst.retention_sweep (006), with each category's rows found through its index, at most p_limit rows per category,
-- only the categories named (null: all), and the outsiders' refusals older than 90 days (security_events). Answers the
-- rows deleted per category run; the worker calls again only with the categories that reached the limit.
create or replace function inst.retention_sweep_batch(p_now bigint, p_limit integer, p_categories text[]) returns jsonb
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  out jsonb := '{}';
  n   bigint;
  m   bigint;
  run text[] := coalesce(p_categories, array['oversight_items', 'withdrawn_consents', 'guardian_requests', 'erasure_receipts',
                  'shared_learning', 'notifications', 'webhook_deliveries', 'submissions', 'grades', 'class_posts', 'tutor_ledger',
                  'oral_checks', 'wellbeing_alerts', 'lrs_statements', 'applications', 'roster_runs', 'messages', 'attendance',
                  'live_answers', 'office_bookings', 'ended_cards', 'sign_in_clients', 'roster_suppressions',
                  'wallet_offers', 'lti_scores', 'security_events']);
  lim integer := greatest(1, least(coalesce(p_limit, 5000), 50000));
  floor_ms bigint;
begin
  if inst.current_person() is not null and inst.current_person() not like 'service:%' then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  -- never later than the database's own clock: a caller's clock running ahead cannot shorten a period
  p_now := least(p_now, (extract(epoch from clock_timestamp()) * 1000)::bigint);
  if 'oversight_items' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'oversight_items', 730);
    delete from inst.oversight_items d where d.ctid in (
      select o.ctid from inst.oversight_items o
       where o.status in ('rejected', 'used') and coalesce(o.decided_at, o.created_at) < to_timestamp(floor_ms / 1000.0)
         and extract(epoch from coalesce(o.decided_at, o.created_at)) * 1000 <
             p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                   where p.tenant_id = o.tenant_id and p.category = 'oversight_items'), 730)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('oversight_items', n);
  end if;
  if 'withdrawn_consents' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'withdrawn_consents', 1825);
    delete from inst.consents d where d.ctid in (
      select c.ctid from inst.consents c
       where c.status = 'withdrawn' and c.withdrawn_at < floor_ms
         and c.withdrawn_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                  where p.tenant_id = c.tenant_id and p.category = 'withdrawn_consents'), 1825)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('withdrawn_consents', n);
  end if;
  if 'guardian_requests' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'guardian_requests', 365);
    delete from inst.guardian_requests d where d.ctid in (
      select g.ctid from inst.guardian_requests g
       where g.requested_at < floor_ms
         and g.requested_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                  where p.tenant_id = g.tenant_id and p.category = 'guardian_requests'), 365)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('guardian_requests', n);
  end if;
  if 'erasure_receipts' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'erasure_receipts', 3650);
    delete from inst.erasure_requests d where d.ctid in (
      select x.ctid from inst.erasure_requests x
       where x.status = 'done' and x.finished_at < floor_ms
         and x.finished_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                 where p.tenant_id = x.tenant_id and p.category = 'erasure_receipts'), 3650)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('erasure_receipts', n);
  end if;
  -- the events a share contract let through, once the contract has ended for long enough (as 006)
  if 'shared_learning' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'shared_learning', 365);
    delete from inst.shared_events d where d.ctid in (
      select s.ctid from inst.share_contracts c
        left join inst.enrolments e on e.id = c.enrolment_id and e.tenant_id = c.tenant_id
        join inst.shared_events s on s.contract_id = c.id
       where least(c.ended_at, c.until_ms, e.until_ms) < floor_ms
         and least(c.ended_at, c.until_ms, e.until_ms) < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                              where p.tenant_id = c.tenant_id and p.category = 'shared_learning'), 365)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('shared_learning', n);
  end if;
  if 'notifications' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'notifications', 180);
    delete from inst.notifications d where d.ctid in (
      select x.ctid from inst.notifications x
       where x.created_at < floor_ms
         and x.created_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                where p.tenant_id = x.tenant_id and p.category = 'notifications'), 180)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('notifications', n);
  end if;
  if 'webhook_deliveries' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'webhook_deliveries', 30);
    delete from inst.webhook_deliveries d where d.ctid in (
      select x.ctid from inst.webhook_deliveries x
       where x.created_at < floor_ms
         and x.created_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                where p.tenant_id = x.tenant_id and p.category = 'webhook_deliveries'), 30)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('webhook_deliveries', n);
  end if;
  -- submissions: their parts go with them, and the parts' files wait for the worker in inst.file_garbage (as 006)
  if 'submissions' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'submissions', 730);
    delete from inst.submissions d where d.ctid in (
      select x.ctid from inst.submissions x
       where coalesce(x.received_at, x.started_at) < floor_ms
         and coalesce(x.received_at, x.started_at) < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                where p.tenant_id = x.tenant_id and p.category = 'submissions'), 730)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('submissions', n);
  end if;
  if 'grades' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'grades', 3650);
    delete from inst.grade_entries d where d.ctid in (
      select x.ctid from inst.grade_entries x
       where x.taken_at < floor_ms
         and x.taken_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                              where p.tenant_id = x.tenant_id and p.category = 'grades'), 3650)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('grades', n);
  end if;
  if 'class_posts' = any (run) then
    floor_ms := inst.retention_floor(p_now, 'class_posts', 730);
    delete from inst.class_posts d where d.ctid in (
      select x.ctid from inst.class_posts x
       where x.created_at < floor_ms
         and x.created_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                where p.tenant_id = x.tenant_id and p.category = 'class_posts'), 730)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('class_posts', n);
  end if;
  -- an erased client kept for its money, once its newest entry is old enough (as 006: only erased clients, few rows)
  if 'tutor_ledger' = any (run) then
    delete from inst.tutor_clients d where d.ctid in (
      select c.ctid from inst.tutor_clients c
       where (c.learner_id like 'erased:%' or c.tutor_id like 'erased:%')
         and greatest(c.created_at,
                      coalesce((select max(l.recorded_at) from inst.tutor_ledger l where l.client_id = c.id), 0),
                      coalesce((select max(k.bought_at) from inst.tutor_packages k where k.client_id = c.id), 0))
             < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                   where p.tenant_id = c.tenant_id and p.category = 'tutor_ledger'), 2190)
       limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('tutor_ledger', n);
  end if;
  -- oral checks (050_workload.sql), closed ones, counted from the day they were closed (dynamic: the table comes later)
  if 'oral_checks' = any (run) and to_regclass('inst.oral_checks') is not null then
    execute 'delete from inst.oral_checks d where d.ctid in (
      select x.ctid from inst.oral_checks x
       where x.state in (''done'', ''cancelled'')
         and coalesce(x.recorded_at, x.cancelled_at, x.requested_at) < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                   where p.tenant_id = x.tenant_id and p.category = ''oral_checks''), 365)
       limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('oral_checks', n);
  end if;
  -- wellbeing alerts (060_lrs_wellbeing.sql), with their history, counted from their last change (dynamic: later table)
  if 'wellbeing_alerts' = any (run) and to_regclass('inst.wellbeing_alerts') is not null then
    execute 'delete from inst.wellbeing_alerts d where d.ctid in (
      select x.ctid from inst.wellbeing_alerts x
       where x.updated_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                   where p.tenant_id = x.tenant_id and p.category = ''wellbeing_alerts''), 90)
       limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('wellbeing_alerts', n);
  end if;
  -- the record of the learning record store (060_lrs_wellbeing.sql), what no longer waits, from its making
  if 'lrs_statements' = any (run) and to_regclass('inst.lrs_statements') is not null then
    execute 'delete from inst.lrs_statements d where d.ctid in (
      select x.ctid from inst.lrs_statements x
       where x.status in (''sent'', ''failed'', ''cancelled'')
         and x.created_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                   where p.tenant_id = x.tenant_id and p.category = ''lrs_statements''), 30)
       limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('lrs_statements', n);
  end if;
  -- phase 4's personal data (phase-4 review S1-08), each from the day its purpose ended, dynamic: the tables come later
  -- applications (043) declined or lapsed, one admission cycle after the decision
  if 'applications' = any (run) and to_regclass('inst.applications') is not null then
    execute 'delete from inst.applications d where d.ctid in (
      select x.ctid from inst.applications x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''applications''
       where x.status in (''declined'', ''lapsed'')
         and coalesce(x.decided_at, x.updated_at) < $3 and coalesce(x.decided_at, x.updated_at) < $1 - 86400000::bigint * coalesce(p.days, 365)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'applications', 365);
    get diagnostics n = row_count; out := out || jsonb_build_object('applications', n);
  end if;
  -- rosters (045): a preview past its week keeps no roster (discarded); a run no longer waiting goes with its changes, and
  -- an entry of the map the source removed goes, once old enough (a person back is added again: the same account)
  if 'roster_runs' = any (run) and to_regclass('inst.roster_runs') is not null then
    execute 'update inst.roster_runs d set status = ''discarded'', roster = null where d.ctid in (
      select x.ctid from inst.roster_runs x
       where x.status in (''previewed'', ''held'') and x.created_at < $1 - 604800000::bigint limit $2)' using p_now, lim;
    get diagnostics n = row_count; m := n;
    execute 'delete from inst.roster_runs d where d.ctid in (
      select x.ctid from inst.roster_runs x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''roster_runs''
       where x.status in (''applied'', ''discarded'', ''failed'')
         and x.created_at < $3 and x.created_at < $1 - 86400000::bigint * coalesce(p.days, 90)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'roster_runs', 90);
    get diagnostics n = row_count; m := m + n;
    execute 'delete from inst.external_ids d where d.ctid in (
      select x.ctid from inst.external_ids x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''roster_runs''
       where x.state = ''removed''
         and x.updated_at < $3 and x.updated_at < $1 - 86400000::bigint * coalesce(p.days, 90)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'roster_runs', 90);
    get diagnostics n = row_count; out := out || jsonb_build_object('roster_runs', m + n);
  end if;
  -- messages (048): a conversation's messages from their sending (a rolling window: ADR 082); an announcement sent,
  -- cancelled or failed (with its recipients) from its last change; a conversation from its last message
  if 'messages' = any (run) and to_regclass('inst.conversation_messages') is not null then
    execute 'delete from inst.conversation_messages d where d.ctid in (
      select x.ctid from inst.conversation_messages x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''messages''
       where x.created_at < $3 and x.created_at < $1 - 86400000::bigint * coalesce(p.days, 730)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'messages', 730);
    get diagnostics n = row_count; m := n;
    execute 'delete from inst.announcements d where d.ctid in (
      select x.ctid from inst.announcements x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''messages''
       where x.status in (''published'', ''cancelled'', ''failed'')
         and x.updated_at < $3 and x.updated_at < $1 - 86400000::bigint * coalesce(p.days, 730)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'messages', 730);
    get diagnostics n = row_count; m := m + n;
    -- a conversation whose last message is past the period goes, with its reads (phase-4 review S1-R2-08): no record of
    -- who wrote with whom outlives what they wrote
    execute 'delete from inst.conversations d where d.ctid in (
      select x.ctid from inst.conversations x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''messages''
       where x.last_message_at < $3 and x.last_message_at < $1 - 86400000::bigint * coalesce(p.days, 730)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'messages', 730);
    get diagnostics n = row_count; out := out || jsonb_build_object('messages', m + n);
  end if;
  -- attendance (047): marks from their lesson, excuses from their last day
  if 'attendance' = any (run) and to_regclass('inst.attendance_records') is not null then
    execute 'delete from inst.attendance_records d where d.ctid in (
      select x.ctid from inst.attendance_records x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''attendance''
       where x.lesson_at < $3 and x.lesson_at < $1 - 86400000::bigint * coalesce(p.days, 1825)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'attendance', 1825);
    get diagnostics n = row_count; m := n;
    execute 'delete from inst.absence_excuses d where d.ctid in (
      select x.ctid from inst.absence_excuses x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''attendance''
       where x.to_at < $3 and x.to_at < $1 - 86400000::bigint * coalesce(p.days, 1825)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'attendance', 1825);
    get diagnostics n = row_count; out := out || jsonb_build_object('attendance', m + n);
  end if;
  -- a live session's answers (047), from their answering
  if 'live_answers' = any (run) and to_regclass('inst.live_answers') is not null then
    execute 'delete from inst.live_answers d where d.ctid in (
      select x.ctid from inst.live_answers x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''live_answers''
       where x.answered_at < $3 and x.answered_at < $1 - 86400000::bigint * coalesce(p.days, 365)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'live_answers', 365);
    get diagnostics n = row_count; out := out || jsonb_build_object('live_answers', n);
  end if;
  -- office-hours bookings (052), from their end
  if 'office_bookings' = any (run) and to_regclass('inst.office_bookings') is not null then
    execute 'delete from inst.office_bookings d where d.ctid in (
      select x.ctid from inst.office_bookings x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''office_bookings''
       where x.ends_at < $3 and x.ends_at < $1 - 86400000::bigint * coalesce(p.days, 365)
       limit $2)' using p_now, lim, inst.retention_floor(p_now, 'office_bookings', 365);
    get diagnostics n = row_count; out := out || jsonb_build_object('office_bookings', n);
  end if;
  -- a child's sign-in card (045) whose membership ended 30 days ago or is gone: it signs nobody in any more
  if 'ended_cards' = any (run) and to_regclass('inst.child_credentials') is not null then
    execute 'delete from inst.child_credentials d where d.ctid in (
      select x.ctid from inst.child_credentials x
       where not exists (select 1 from inst.memberships m
                          where m.tenant_id = x.tenant_id and m.person_id = x.person_id
                            and (m.status <> ''ended'' or m.updated_at >= to_timestamp(($1 - 30::bigint * 86400000) / 1000.0)))
       limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('ended_cards', n);
  end if;
  -- one client's count of wrong tries on a child's sign-in (045, phase-4 review S1-19), once its window and its pause are over
  if 'sign_in_clients' = any (run) and to_regclass('inst.child_sign_in_clients') is not null then
    execute 'delete from inst.child_sign_in_clients d where d.ctid in (
      select x.ctid from inst.child_sign_in_clients x
       where greatest(x.window_start + 600000, coalesce(x.paused_until, 0)) < $1
       limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('sign_in_clients', n);
  end if;
  -- the tenant's roster suppression list (045): a key no source met for its lifetime (phase-4 review S1-R2-06)
  if 'roster_suppressions' = any (run) and to_regclass('inst.roster_suppressions') is not null then
    execute 'delete from inst.roster_suppressions d where d.ctid in (
      select x.ctid from inst.roster_suppressions x where x.expires_at <= $1 limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('roster_suppressions', n);
  end if;
  -- wallet offers (066_credentials.sql), with the wallet's key (its DID), counted from their redemption, else their end
  -- (phase-5 review S1-19)
  if 'wallet_offers' = any (run) and to_regclass('inst.credential_offers') is not null then
    execute 'delete from inst.credential_offers d where d.ctid in (
      select x.ctid from inst.credential_offers x
       where coalesce(x.issued_at, x.expires_at) < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                   where p.tenant_id = x.tenant_id and p.category = ''wallet_offers''), 30)
       limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('wallet_offers', n);
  end if;
  -- the grades sent to learning platforms (056_lti.sql), sent or failed, counted from then (phase-5 review S1-19)
  if 'lti_scores' = any (run) and to_regclass('inst.lti_scores') is not null then
    execute 'delete from inst.lti_scores d where d.ctid in (
      select x.ctid from inst.lti_scores x
       where x.status in (''sent'', ''failed'')
         and x.updated_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                   where p.tenant_id = x.tenant_id and p.category = ''lti_scores''), 365)
       limit $2)' using p_now, lim;
    get diagnostics n = row_count; out := out || jsonb_build_object('lti_scores', n);
  end if;
  -- the outsiders' refusals (028), after 90 days (R2-S1-06: ADR 023 promised it, nothing called it)
  if 'security_events' = any (run) then
    delete from inst.security_events d where d.ctid in (
      select x.ctid from inst.security_events x where x.hour_ms < p_now - 90::bigint * 86400000 limit lim);
    get diagnostics n = row_count; out := out || jsonb_build_object('security_events', n);
  end if;
  return out;
end $$;
revoke all on function inst.retention_sweep_batch(bigint, integer, text[]) from public;

-- ── webhooks: stopped after sustained failure, not after two failures days apart (R2-S1-15) ─────────────────────────
-- A subscription stops (disabled_reason 'failing') only when nothing got through for WEBHOOK_FAILING_DAYS and at least
-- WEBHOOK_FAILING_TRIES tries in a row failed (src/contracts/webhooks.ts); a try that gets through clears both.
alter table inst.webhook_subscriptions add column if not exists failures integer not null default 0 check (failures >= 0);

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
       set failing_since = case when p_status = 'sent' then null else coalesce(s.failing_since, p_at) end,
           failures = case when p_status = 'sent' then 0 else s.failures + 1 end
     where s.id = sub and s.status = 'active';
    update inst.webhook_subscriptions s
       set status = 'disabled', disabled_at = p_at, disabled_reason = 'failing', failing_since = null
     where s.id = sub and s.status = 'active' and s.failing_since <= p_at - 5::bigint * 86400000 and s.failures >= 10;  -- WEBHOOK_FAILING_TRIES (src/contracts/webhooks.ts)
  end if;
  return n = 1;
end $$;

-- ── grants (the API's role) ──────────────────────────────────────────────────────────────────────────────────────────
-- The worker-only functions (retention_sweep_batch, audit_unanchored, audit_anchor_put, …) are granted to noema_worker
-- and taken from noema_app by 090_policies.sql, which always runs last (R2-S1-08); here only what the API calls.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.found_tenant_owner(text, text, bigint), inst.end_membership(text, text, bigint), inst.visible_people(text), inst.member_directory(text, text, bigint, text, integer, text), inst.push_state(text), inst.audit_anchor_list(text), inst.retention_floor(bigint, text, integer), inst.retention_sweep_batch(bigint, integer, text[]) to noema_app';
  end if;
end $$;
