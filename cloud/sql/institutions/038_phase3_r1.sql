-- noema-api: the platform fixes of the phase-3 review, rounds 1 and 2 (docs/reviews: S1-02, S1-03, S1-09, S1-11, S1-13,
-- S1-17, S2-03, S1R2-01, S1R2-02, S1R2-12, S1R2-13, S2-R2-01, S2-R2-02 and the others named below). Runs after 037 and
-- before 090_policies.sql. Idempotent: safe to run again.
-- Needs 002 to 037.

-- ─── an AI draft's review (S1-02, S1-03, S1-11, S2-03; docs/adr/041, 061) ───────────────────────────────────────────
-- An AI draft carries a ref the server makes from its own id ('plan:<id>', 'assignment:<id>'), never the call's
-- correlation id, which the client chooses: its review item names that ref, and publishing or discarding the draft
-- settles only that item (the drafting operation's, at most one). A manager's rejection of the item stops the draft:
-- it is never published. Who and when are the database's: the session's person, its clock.

alter table inst.lesson_plans add column if not exists ai_rejected boolean not null default false;
-- a draft is published once, or discarded (never published; it stays as a record)
alter table inst.lesson_plans drop constraint if exists lesson_plans_status_check;
alter table inst.lesson_plans add constraint lesson_plans_status_check check (status in ('draft', 'published', 'discarded'));

-- refs made before this file: each draft gets its own, and the review item that named it (the drafting operation's,
-- requested by the plan's author) follows (as the owner, past the triggers)
update inst.oversight_items o set result_ref = 'plan:' || p.id
  from inst.lesson_plans p
 where o.tenant_id = p.tenant_id and o.kind = 'review' and o.operation = 'plan.draft_with_ai' and o.result_ref = p.ai_ref
   and o.requested_by = p.made_by and p.ai_ref <> 'plan:' || p.id;
update inst.lesson_plans set ai_ref = 'plan:' || id where ai_ref is not null and ai_ref <> 'plan:' || id;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lesson_plans_ai_ref_own') then
    alter table inst.lesson_plans add constraint lesson_plans_ai_ref_own check (ai_ref is null or ai_ref = 'plan:' || id);
  end if;
end $$;

update inst.oversight_items o set result_ref = 'assignment:' || a.id
  from inst.assignments a
 where o.tenant_id = a.tenant_id and o.kind = 'review' and o.operation = 'assign.draft_from_lesson'
   and o.result_ref = a.ai_draft_ref and a.ai_draft_ref <> 'assignment:' || a.id;
update inst.assignments set ai_draft_ref = 'assignment:' || id where ai_draft_ref is not null and ai_draft_ref <> 'assignment:' || id;
-- a review item of an AI draft that names no draft of its own requester (an old correlation ref no draft took, or an
-- item another member wrote) would stay pending for ever: it is closed as rejected, by this migration (phase-3 review
-- S1R2-13). The app is unreleased: no person decided these, and none is named.
update inst.oversight_items o set status = 'rejected', decided_by = 'service:migration-038', decided_at = now()
 where o.kind = 'review' and o.status = 'pending' and o.operation = 'plan.draft_with_ai'
   and not exists (select 1 from inst.lesson_plans p where p.tenant_id = o.tenant_id and o.result_ref = 'plan:' || p.id
                                                       and p.made_by = o.requested_by);
update inst.oversight_items o set status = 'rejected', decided_by = 'service:migration-038', decided_at = now()
 where o.kind = 'review' and o.status = 'pending' and o.operation = 'assign.draft_from_lesson'
   and not exists (select 1 from inst.assignments a where a.tenant_id = o.tenant_id and o.result_ref = 'assignment:' || a.id
                                                      and a.created_by = o.requested_by);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'assignments_ai_draft_own') then
    alter table inst.assignments add constraint assignments_ai_draft_own check (ai_draft_ref is null or ai_draft_ref = 'assignment:' || id);
  end if;
end $$;

-- a review item is the database's to date, and one of an AI draft names a draft its requester made (S1R2-02): a member who
-- writes an item naming another teacher's draft, or backdates one, would otherwise decide what publishing it, or a
-- manager's rejection, settles. The draft is committed before its review item is queued (the bus queues it after the
-- handler: operation-bus.ts), so the check finds it. The owner (a migration, a test's set-up) writes as it is.
create or replace function inst.ai_draft_made_by(p_tenant text, p_operation text, p_ref text, p_person text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  -- owner's rights: the draft may be another person's to read; only a yes or no about the caller's own draft is told
  select not (p_operation = any (inst.plan_review_operations()) and p_ref like 'plan:%')
     and p_operation <> 'assign.draft_from_lesson'
     or (p_person = inst.current_person() and case
    when p_operation = any (inst.plan_review_operations()) then exists (select 1 from inst.lesson_plans p
                                            where p.tenant_id = p_tenant and p_ref = 'plan:' || p.id and p.made_by = p_person)
    when p_operation = 'assign.draft_from_lesson' then exists (select 1 from inst.assignments a
                                                  where a.tenant_id = p_tenant and p_ref = 'assignment:' || a.id and a.created_by = p_person)
    else false end);
$$;
revoke all on function inst.ai_draft_made_by(text, text, text, text) from public;
create or replace function inst.oversight_item_insert() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.oversight_items'::regclass) then
    return new;
  end if;
  new.created_at := clock_timestamp();
  if new.kind = 'review' and not inst.ai_draft_made_by(new.tenant_id, new.operation, new.result_ref, new.requested_by) then
    raise exception 'a review item of an AI draft names a draft its requester made' using errcode = '23514', constraint = 'review_own_draft';
  end if;
  return new;
end $$;
revoke all on function inst.oversight_item_insert() from public;
drop trigger if exists oversight_item_insert on inst.oversight_items;
create trigger oversight_item_insert before insert on inst.oversight_items
  for each row execute function inst.oversight_item_insert();
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.ai_draft_made_by(text, text, text, text) to noema_app';
  end if;
end $$;

-- (the guard of a lesson plan is defined again in 041_plan_archive.sql, the assignment's settling in 018_ai_draft.sql:
-- every file runs again on every deploy, in order, so the newest definition of a function wins (docs/adr/014
-- §Migrations); a function is defined again only in a later file, never here)

-- a manager rejects an AI lesson plan's review item: the draft is marked, and never published (owner's rights); only
-- the item its maker's drafting call left (S1R2-02)
create or replace function inst.oversight_rejects_plan() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.lesson_plans set ai_rejected = true
   where tenant_id = new.tenant_id and ai_ref = new.result_ref and made_by = new.requested_by and status = 'draft';
  return null;
end $$;
revoke all on function inst.oversight_rejects_plan() from public;
drop trigger if exists oversight_rejects_plan on inst.oversight_items;
create trigger oversight_rejects_plan after update of status on inst.oversight_items
  for each row when (old.status = 'pending' and new.status = 'rejected' and new.kind = 'review'
                     and new.operation = any (inst.plan_review_operations()) and new.result_ref is not null)
  execute function inst.oversight_rejects_plan();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- the publishing time and the rejection are the database's: the API's role writes neither (S1-02)
    execute 'revoke update on inst.lesson_plans from noema_app';
    execute 'grant update (title, subject, release, minutes, outcomes, phases, pedagogy, status, ai_ref, updated_at, revision) on inst.lesson_plans to noema_app';
  end if;
end $$;

-- ─── a teacher's prediction (S1-17, S1R2-12, S2-R2-01, S2-R2-02; docs/adr/064) ─────────────────────────────────────────
-- made before the lesson (its `from` is at most five minutes before it is recorded: PREDICTION_SLACK_MS, and at most a
-- year ahead), recorded at the database's time (a direct insert cannot move it), compared over its own window
-- [from, to) (at most PREDICTION_WINDOW_MAX_MS long: 30 days; 7 by default), and a question of a lesson once per teacher
-- and class, also when two calls come at once
alter table inst.class_predictions add column if not exists to_ms bigint;
update inst.class_predictions set to_ms = from_ms + 604800000 where to_ms is null;
alter table inst.class_predictions alter column to_ms set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'class_predictions_before') then
    alter table inst.class_predictions add constraint class_predictions_before check (from_ms >= recorded_at - 300000) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'class_predictions_ahead') then
    alter table inst.class_predictions add constraint class_predictions_ahead check (from_ms <= recorded_at + 31622400000) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'class_predictions_window') then
    alter table inst.class_predictions add constraint class_predictions_window check (to_ms > from_ms and to_ms <= from_ms + 2592000000);
  end if;
end $$;
create or replace function inst.class_prediction_recorded() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  new.recorded_at := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  -- a window not named is the week from its start (PREDICTION_WINDOW_MS)
  if new.to_ms is null then new.to_ms := new.from_ms + 604800000; end if;
  return new;
end $$;
revoke all on function inst.class_prediction_recorded() from public;
drop trigger if exists class_prediction_recorded on inst.class_predictions;
create trigger class_prediction_recorded before insert on inst.class_predictions
  for each row execute function inst.class_prediction_recorded();
-- once per teacher and class (the same lesson taught to a morning and an evening group is predicted for each); repeats
-- the old read-then-write race let in go first, the earliest kept
drop index if exists inst.class_predictions_once;
delete from inst.class_predictions x
 using inst.class_predictions y
 where x.lesson_ref is not null and x.tenant_id = y.tenant_id and x.class_id = y.class_id and x.made_by = y.made_by
   and x.lesson_ref = y.lesson_ref and x.subject = y.subject and coalesce(x.item, '') = coalesce(y.item, '')
   and (x.recorded_at, x.id) > (y.recorded_at, y.id);
create unique index if not exists class_predictions_once_per_class
  on inst.class_predictions (tenant_id, class_id, made_by, lesson_ref, subject, coalesce(item, ''))
  where lesson_ref is not null;

-- ─── rows the API would never write (S1-09) ───────────────────────────────────────────────────────────────────────────
-- an outcome of a framework comes with the framework's import, in the same transaction (a manager's: 090), so a
-- framework's outcomes, their count and its hash never change once imported. The framework's row carries the importing
-- transaction's id: xmin is a 32-bit xid, so it is compared with the current id cast to xid (the epoch dropped), never as
-- text with the 64-bit xid8, whose text agrees only while the cluster's epoch is 0 (phase-3 review S1R2-01). A framework
-- inserted inside a savepoint would carry the sub-transaction's id and fail this check: the adapters use none there.
create or replace function inst.learning_outcome_framework() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.framework_id is not null and not exists (
       select 1 from inst.outcome_frameworks f
        where f.tenant_id = new.tenant_id and f.id = new.framework_id and f.xmin = pg_current_xact_id()::xid) then
    raise exception 'an outcome of a framework comes with its import' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.learning_outcome_framework() from public;
drop trigger if exists learning_outcome_framework on inst.learning_outcomes;
create trigger learning_outcome_framework before insert on inst.learning_outcomes
  for each row execute function inst.learning_outcome_framework();

-- a run starts running, with no result, at revision 1 (it ends only through its update: 034); a run of a rehearsal is of its teacher's own rehearsal (the
-- foreign key alone would pass another teacher's: it does not see row-level security)
create or replace function inst.tdev_simulation_start() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if new.status <> 'running' or new.result is not null or new.completed_at is not null or new.revision <> 1 then
    raise exception 'a run starts running, with no result, at revision 1' using errcode = '23514';
  end if;
  if new.rehearsal_id is not null and not exists (
       select 1 from inst.tdev_rehearsals r
        where r.tenant_id = new.tenant_id and r.id = new.rehearsal_id and r.person_id = new.person_id) then
    raise exception 'a run of a rehearsal is of its teacher''s own rehearsal' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tdev_simulation_start() from public;
drop trigger if exists tdev_simulation_start on inst.tdev_simulations;
create trigger tdev_simulation_start before insert on inst.tdev_simulations
  for each row execute function inst.tdev_simulation_start();

-- ─── teacher development takes the erasure lock (S1-05) ───────────────────────────────────────────────────────────────
-- a rehearsal, a run or a feature switch (039) written while the person's data in the tenant is being erased would outlive the
-- erasure with their id: inst.class_write_allowed takes the lock the erasure steps take and says no while one is open
-- (the API refuses first, rule 'erasing'; the erasure's own update writes an id linked to nobody and passes)
create or replace function inst.tdev_write_allowed() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  -- the row carries the writer's id (a feature switch's set_by; the erasure step's anonymising update carries none)
  if inst.current_person() is not null
     and to_jsonb(new) ->> (case tg_table_name when 'feature_switches' then 'set_by' else 'person_id' end) = inst.current_person()
     and not inst.class_write_allowed(new.tenant_id) then
    raise exception 'your data in this tenant is being erased' using errcode = '23514', constraint = 'erasing';
  end if;
  return new;
end $$;
revoke all on function inst.tdev_write_allowed() from public;
drop trigger if exists tdev_rehearsal_erasing on inst.tdev_rehearsals;
create trigger tdev_rehearsal_erasing before insert on inst.tdev_rehearsals
  for each row execute function inst.tdev_write_allowed();
drop trigger if exists tdev_simulation_erasing on inst.tdev_simulations;
create trigger tdev_simulation_erasing before insert or update on inst.tdev_simulations
  for each row execute function inst.tdev_write_allowed();
-- (the feature switches take the same lock: 039_feature_switches.sql)

-- ─── the lists of lesson plans (S1-13) ────────────────────────────────────────────────────────────────────────────────
-- a tenant's plans by status and class, the newest change first: the learners' list (published plans of their classes)
-- and a class's list read this index instead of the whole table
create index if not exists lesson_plans_listed on inst.lesson_plans (tenant_id, status, class_id, updated_at desc);
