-- noema-api: the platform fixes of the phase-3 review, round 1 (docs/reviews: S1-02, S1-03, S1-09, S1-11, S1-13, S1-17,
-- S2-03 and the others named below). Runs after 037 and before 090_policies.sql. Idempotent: safe to run again.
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
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'assignments_ai_draft_own') then
    alter table inst.assignments add constraint assignments_ai_draft_own check (ai_draft_ref is null or ai_draft_ref = 'assignment:' || id);
  end if;
end $$;

-- whether a manager rejected the review item of this draft (owner's rights: the item may be another person's to read;
-- only a yes or no about the draft's own ref is told)
create or replace function inst.ai_review_rejected(p_tenant text, p_operation text, p_ref text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.oversight_items o
                  where o.tenant_id = p_tenant and o.kind = 'review' and o.operation = p_operation
                    and o.result_ref = p_ref and o.status = 'rejected');
$$;
revoke all on function inst.ai_review_rejected(text, text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.ai_review_rejected(text, text, text) to noema_app';
  end if;
end $$;

-- a draft changes (its revision grows by one); it is published once, by the person who asks, at the database's time, or
-- discarded; then nothing changes. Who made it, when, where and what AI wrote into it stay (an AI ref, once set, is
-- never taken off; only its own ref is ever set); whether a manager rejected it is the oversight queue's to say.
create or replace function inst.lesson_plan_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.revision := 1;
    new.published_by := null;
    new.published_at := null;
    new.ai_rejected := false;
    return new;
  end if;
  -- the owner (erasure, 006_retention.sql; the oversight queue's rejection below) may anonymise or mark it
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.lesson_plans'::regclass) then
    return new;
  end if;
  if old.status <> 'draft' then
    raise exception 'a published or discarded lesson plan does not change' using errcode = '23514';
  end if;
  if new.id <> old.id or new.tenant_id <> old.tenant_id or new.made_by <> old.made_by or new.made_at <> old.made_at
     or new.class_id is distinct from old.class_id or new.reteach_id is distinct from old.reteach_id
     or (old.ai_ref is not null and new.ai_ref is distinct from old.ai_ref) or new.ai_rejected is distinct from old.ai_rejected then
    raise exception 'a lesson plan keeps who made it, when, where and what AI wrote into it' using errcode = '23514';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'a lesson plan''s revision grows by one' using errcode = '23514';
  end if;
  if new.status = 'published' then
    if old.ai_rejected then
      raise exception 'a manager rejected this AI draft: it is not published' using errcode = '23514', constraint = 'ai_draft_rejected';
    end if;
    new.published_by := inst.current_person();
    new.published_at := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    new.updated_at := new.published_at;
  else
    new.published_by := null;
    new.published_at := null;
  end if;
  return new;
end $$;

-- publishing an AI draft is the person's approval, discarding it their rejection: either settles the review item its
-- drafting call left, that one only (owner's rights: the item may be another person's to read)
create or replace function inst.lesson_plan_ai_settle() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items
     set status = case when new.status = 'published' then 'approved' else 'rejected' end,
         decided_by = inst.current_person(), decided_at = clock_timestamp()
   where id = (select o.id from inst.oversight_items o
                where o.tenant_id = new.tenant_id and o.kind = 'review' and o.operation = 'plan.draft_with_ai'
                  and o.status = 'pending' and o.result_ref = new.ai_ref
                order by o.created_at limit 1);
  return null;
end $$;
revoke all on function inst.lesson_plan_ai_settle() from public;
drop trigger if exists lesson_plan_ai_settle on inst.lesson_plans;
create trigger lesson_plan_ai_settle after update of status on inst.lesson_plans
  for each row when (old.status = 'draft' and new.status in ('published', 'discarded') and new.ai_ref is not null)
  execute function inst.lesson_plan_ai_settle();

-- a manager rejects an AI lesson plan's review item: the draft is marked, and never published (owner's rights)
create or replace function inst.oversight_rejects_plan() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.lesson_plans set ai_rejected = true
   where tenant_id = new.tenant_id and ai_ref = new.result_ref and status = 'draft';
  return null;
end $$;
revoke all on function inst.oversight_rejects_plan() from public;
drop trigger if exists oversight_rejects_plan on inst.oversight_items;
create trigger oversight_rejects_plan after update of status on inst.oversight_items
  for each row when (old.status = 'pending' and new.status = 'rejected' and new.kind = 'review'
                     and new.operation = 'plan.draft_with_ai' and new.result_ref is not null)
  execute function inst.oversight_rejects_plan();

-- an assignment drafted by an agent (018): made with no approval; the draft's ref never changes; publishing it names the
-- person who publishes it, and one whose review item a manager rejected is not published
create or replace function inst.assignment_ai_draft() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.approved_by := null;
    new.approved_at := null;
    return new;
  end if;
  -- the owner (erasure, 006_retention.sql) may anonymise who approved it
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.assignments'::regclass) then
    return new;
  end if;
  if new.ai_draft_ref is distinct from old.ai_draft_ref then
    raise exception 'an assignment''s draft ref does not change' using errcode = '23514';
  end if;
  if old.status = 'draft' and new.status = 'published' and new.ai_draft_ref is not null then
    if inst.ai_review_rejected(new.tenant_id, 'assign.draft_from_lesson', new.ai_draft_ref) then
      raise exception 'a manager rejected this AI draft: it is not published' using errcode = '23514', constraint = 'ai_draft_rejected';
    end if;
    new.approved_by := inst.current_person();
    new.approved_at := new.published_at;
  else
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  return new;
end $$;

create or replace function inst.assignment_ai_draft_settle() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items
     set status = 'approved', decided_by = new.approved_by, decided_at = clock_timestamp()
   where id = (select o.id from inst.oversight_items o
                where o.tenant_id = new.tenant_id and o.kind = 'review' and o.operation = 'assign.draft_from_lesson'
                  and o.status = 'pending' and o.result_ref = new.ai_draft_ref
                order by o.created_at limit 1);
  return null;
end $$;
revoke all on function inst.assignment_ai_draft_settle() from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- the publishing time and the rejection are the database's: the API's role writes neither (S1-02)
    execute 'revoke update on inst.lesson_plans from noema_app';
    execute 'grant update (title, subject, release, minutes, outcomes, phases, pedagogy, status, ai_ref, updated_at, revision) on inst.lesson_plans to noema_app';
  end if;
end $$;

-- ─── a teacher's prediction (S1-17; docs/adr/064) ──────────────────────────────────────────────────────────────────────
-- made before the lesson (its `from` is at most five minutes before it is recorded: PREDICTION_SLACK_MS), and a question
-- of a lesson once per teacher, also when two calls come at once
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'class_predictions_before') then
    alter table inst.class_predictions add constraint class_predictions_before check (from_ms >= recorded_at - 300000) not valid;
  end if;
end $$;
create unique index if not exists class_predictions_once on inst.class_predictions (tenant_id, made_by, lesson_ref, subject, coalesce(item, ''))
  where lesson_ref is not null;

-- ─── rows the API would never write (S1-09) ───────────────────────────────────────────────────────────────────────────
-- an outcome of a framework comes with the framework's import, in the same transaction (a manager's: 090), so a
-- framework's outcomes, their count and its hash never change once imported
create or replace function inst.learning_outcome_framework() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.framework_id is not null and not exists (
       select 1 from inst.outcome_frameworks f
        where f.tenant_id = new.tenant_id and f.id = new.framework_id and f.xmin::text = pg_current_xact_id()::text) then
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
-- a rehearsal, a run or a switch written while the person's data in the tenant is being erased would outlive the
-- erasure with their id: inst.class_write_allowed takes the lock the erasure steps take and says no while one is open
-- (the API refuses first, rule 'erasing'; the erasure's own update writes an id linked to nobody and passes)
create or replace function inst.tdev_write_allowed() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  -- the row carries the writer's id (a switch's set_by; the erasure step's anonymising update carries none)
  if inst.current_person() is not null
     and to_jsonb(new) ->> (case tg_table_name when 'tdev_switches' then 'set_by' else 'person_id' end) = inst.current_person()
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
drop trigger if exists tdev_switch_erasing on inst.tdev_switches;
create trigger tdev_switch_erasing before insert or update on inst.tdev_switches
  for each row execute function inst.tdev_write_allowed();

-- ─── the lists of lesson plans (S1-13) ────────────────────────────────────────────────────────────────────────────────
-- a tenant's plans by status and class, the newest change first: the learners' list (published plans of their classes)
-- and a class's list read this index instead of the whole table
create index if not exists lesson_plans_listed on inst.lesson_plans (tenant_id, status, class_id, updated_at desc);
