-- noema-api: phase 4, review round 2, slice S2 (features). Three changes to earlier files' objects, each in its own part:
--  · human oversight (004, docs/adr/024 and 082, review S2-R2-05): an agent's message waits for a person who reads it — the
--    item keeps what its approver reads of the call (whom it goes to, and its text) while it is pending, and the person the
--    agent acted for may decide it too;
--  · the programme worker's diagnoses (059, 068, docs/adr/096, review S2-R2-08): the misconception codes come with each
--    diagnosis in one read, keyed by its exam, never paired by position across two reads;
--  · a learner's own due time (013, 050, docs/adr/086, review S2-R2-11): a wall time the clock passes twice is its first
--    passing whatever the zone's shift (30 minutes too), and the learners' load reads the tenant's zone once.
-- Runs after 069 and before 090_policies.sql (whose generated policy reads oversight_items.decider). Idempotent: safe to
-- run again. Needs 002 to 069.

-- ── oversight: what the approver reads, and who decides ──────────────────────────────────────────────────────────────
-- decider: who decides an item besides the tenant's managers ('requester': the person the agent acted for, for an
-- operation whose approver reads the call). copy: the call's input as its approver reads it, an approve item's only, kept
-- while the item is pending: erased once it is decided, or when its requester's data is erased (anonymised).
alter table inst.oversight_items add column if not exists decider text not null default 'manager';
alter table inst.oversight_items add column if not exists copy jsonb;
alter table inst.oversight_items drop constraint if exists oversight_items_decider;
alter table inst.oversight_items add constraint oversight_items_decider check (decider in ('manager', 'requester'));
alter table inst.oversight_items drop constraint if exists oversight_items_copy;
alter table inst.oversight_items add constraint oversight_items_copy
  check ((copy is null or (kind = 'approve' and jsonb_typeof(copy) = 'object' and octet_length(copy::text) <= 65536))
         and (decider = 'manager' or kind = 'approve'));

-- an item keeps what it is about; what its approver read goes once it is decided or its requester is anonymised
create or replace function inst.oversight_item_update() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id or new.kind is distinct from old.kind
     or new.operation is distinct from old.operation or new.input_hash is distinct from old.input_hash
     or new.decider is distinct from old.decider or new.created_at is distinct from old.created_at then
    raise exception 'an oversight item keeps what it is about' using errcode = '42501';
  end if;
  if new.copy is not null and new.copy is distinct from old.copy then
    raise exception 'what the approver reads is never rewritten' using errcode = '42501';
  end if;
  if new.status <> 'pending' or new.requested_by is distinct from old.requested_by then
    new.copy := null;
  end if;
  return new;
end $$;
revoke all on function inst.oversight_item_update() from public;
drop trigger if exists oversight_item_update on inst.oversight_items;
create trigger oversight_item_update before update on inst.oversight_items for each row execute function inst.oversight_item_update();

-- ── the programme worker's diagnoses, with their misconception codes ─────────────────────────────────────────────────
-- the diagnoses a person approved, of a learner's class, finalised in [p_from, p_to): the newest p_limit + 1, each with its
-- exam and the misconception codes its outcomes show (each once). One read, so a diagnosis approved meanwhile cannot shift
-- the codes onto another (review S2-R2-08); it replaces 059's programme_diagnoses and 068's programme_misconception_codes
drop function if exists inst.programme_diagnoses(text, bigint, bigint, integer);
drop function if exists inst.programme_misconception_codes(text, bigint, bigint, integer);
create or replace function inst.programme_coded_diagnoses(p_tenant text, p_from bigint, p_to bigint, p_limit integer)
returns table (class_id text, learner_id text, exam_id text, at bigint, outcomes jsonb, codes jsonb)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select d.class_id, d.learner_id, d.exam_id, d.finalised_at,
           coalesce((select jsonb_agg(jsonb_build_object('outcomeId', o ->> 'outcomeId', 'state', o ->> 'state'))
                       from jsonb_array_elements(d.outcomes) o), '[]'),
           coalesce((select jsonb_agg(distinct m ->> 'misconception')
                       from jsonb_array_elements(d.outcomes) o,
                            jsonb_array_elements(coalesce(o -> 'misconceptions', '[]'::jsonb)) m
                      where m ->> 'misconception' is not null), '[]')
      from inst.exam_diagnoses d
     where d.tenant_id = p_tenant and d.status = 'approved' and d.class_id is not null
       and d.finalised_at >= p_from and d.finalised_at < p_to
     order by d.finalised_at desc, d.learner_id, d.exam_id
     limit p_limit + 1;
end $$;
revoke all on function inst.programme_coded_diagnoses(text, bigint, bigint, integer) from public;

-- ── a learner's own due time on the tenant's calendar ────────────────────────────────────────────────────────────────
-- as 013's, and as laterOnCalendar of src/contracts/assignments.ts: the wall time's candidates are read with the zone's
-- offsets a day before, at and a day after it, and the first that shows that wall time is kept — so a time the clock
-- passes twice is its first passing whatever the shift (an hour, or Lord Howe's 30 minutes); one the clock skips is read
-- with the offset before the jump
create or replace function inst.local_days(p_at bigint, p_days integer, p_zone text) returns bigint
  language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare
  w    timestamp;
  wu   timestamptz;
  d    interval;
  o    interval;
  c    timestamptz;
  best timestamptz;
begin
  if p_days = 0 then return p_at; end if;
  w := (to_timestamp(p_at / 1000.0) at time zone p_zone) + make_interval(days => p_days);
  wu := w at time zone 'UTC';
  foreach d in array array[interval '-1 day', interval '0', interval '1 day'] loop
    o := ((wu + d) at time zone p_zone) - ((wu + d) at time zone 'UTC');
    c := wu - o;
    if (c at time zone p_zone) = w and (best is null or c < best) then best := c; end if;
  end loop;
  if best is null then
    best := wu - (((wu - interval '1 day') at time zone p_zone) - ((wu - interval '1 day') at time zone 'UTC'));
  end if;
  return round(extract(epoch from best) * 1000)::bigint;
end $$;
revoke all on function inst.local_days(bigint, integer, text) from public;

-- as 050's, the tenant's zone read once for the call (not per row of the join)
create or replace function inst.learner_load(p_tenant text, p_learners text[], p_from bigint, p_to bigint)
  returns table (learner_id text, assignment_id text, class_id text, due_at bigint, minutes integer, work_kind text)
  language sql stable security definer set search_path = inst, pg_temp as $$
  with z as materialized (select inst.tenant_zone(p_tenant) as zone)
  select q.person, a.id, a.class_id, d.due, a.estimated_minutes::integer, a.work_kind
    from z
    cross join (select distinct unnest(p_learners) as person) q
    join inst.assignments a on a.tenant_id = p_tenant and a.status = 'published'
                           and (a.learners is null or q.person = any (a.learners))
    left join inst.assignment_variants v on v.assignment_id = a.id and v.learner_id = q.person
    left join inst.assignment_extensions x on x.assignment_id = a.id and x.learner_id = q.person
    cross join lateral (select coalesce(x.due_at, inst.local_days(a.due_at, coalesce(v.extra_days, 0), z.zone)) as due) d
   where cardinality(p_learners) <= 2000
     and not coalesce(v.excused, false) and d.due >= p_from and d.due < p_to
     and exists (select 1 from inst.enrolments e
                  where e.tenant_id = p_tenant and e.person_id = q.person and e.class_id = a.class_id
                    and e.role = 'learner' and e.until_ms is null)
     and ((q.person = inst.current_person() and inst.person_holds(p_tenant))
          or inst.person_may_for_learner(p_tenant, q.person, 'learner.view', true))
   order by q.person, d.due, a.id
$$;
revoke all on function inst.learner_load(text, text[], bigint, bigint) from public;

do $$
declare
  f record;
begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.local_days(bigint, integer, text), inst.learner_load(text, text[], bigint, bigint) to noema_app';
    execute 'grant execute on function inst.programme_coded_diagnoses(text, bigint, bigint, integer) to noema_app';
  end if;
  -- the worker's own role (028_iam.sql): once it exists, the worker's function is its alone
  if exists (select 1 from pg_roles where rolname = 'noema_worker') and exists (select 1 from pg_roles where rolname = 'noema_app') then
    for f in
      select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'inst' and p.proname = 'programme_coded_diagnoses'
    loop
      execute format('grant execute on function %s to noema_worker', f.sig);
      execute format('revoke execute on function %s from noema_app', f.sig);
    end loop;
  end if;
end $$;
