-- noema-api: the dead ends of a lesson plan (phase-3 review S3-05, docs/adr/060). A draft or a published plan may be
-- archived (out of the default lists, the counts and the coverage; unarchived again), and a draft that was never
-- published may be deleted (a published plan never changes, so it is only archived). Duplicating a plan is an insert
-- like any other (033's policy and trigger). Who archived or deleted a plan is in the audit log, not on the plan, so
-- the column holds no person's data. The guard of a plan (archiving changes nothing else; an archived plan does not
-- change) and the review operations (an agent's copy of a plan) are redefined here: every file runs again on every
-- deploy, in order, so the newest definition of a function wins (docs/adr/014 §Migrations), and the later files must not
-- define them again. A person asks the log whether they deleted a plan themselves (inst.audit_did, phase-3 review R4-09).
-- The rows' rules are the generated ones (090_policies.sql: lesson_plans_remove, a draft by those who may delete it, as
-- the use case decides: its author, a teacher of its class when the author is no longer one, a manager). Runs after 038
-- and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 033 and 038.

alter table inst.lesson_plans add column if not exists archived_at bigint;

-- the lists without archived plans (the default list reads non-archived plans by tenant, status, class, newest change)
create index if not exists lesson_plans_archived on inst.lesson_plans (tenant_id, updated_at desc) where archived_at is not null;

-- the guard of a plan, as 033 made it, with archiving: archiving or unarchiving changes nothing else, a discarded plan
-- is not archived, and an archived plan does not change until it is unarchived
create or replace function inst.lesson_plan_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.revision := 1;
    new.published_by := null;
    new.published_at := null;
    new.ai_rejected := false;
    new.archived_at := null;
    return new;
  end if;
  -- the owner (erasure, 006_retention.sql; the oversight queue's rejection below) may anonymise or mark it
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.lesson_plans'::regclass) then
    return new;
  end if;
  -- archiving or unarchiving a draft or a published plan (041_plan_archive.sql, phase-3 review S3-05) changes nothing else
  if new.archived_at is distinct from old.archived_at then
    if old.status not in ('draft', 'published') or (to_jsonb(new) - 'archived_at') <> (to_jsonb(old) - 'archived_at') then
      raise exception 'archiving a lesson plan changes nothing else, and a discarded plan is not archived' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.status <> 'draft' then
    raise exception 'a published or discarded lesson plan does not change' using errcode = '23514';
  end if;
  if old.archived_at is not null then
    raise exception 'an archived lesson plan does not change: unarchive it first' using errcode = '23514';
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

-- the operations whose review item names a lesson plan by its own ref (033), an agent's copy of a plan too
create or replace function inst.plan_review_operations() returns text[]
  language sql immutable set search_path = inst, pg_temp as $$
  select array['plan.draft_with_ai', 'plan.create_lesson_plan', 'plan.update_lesson_plan', 'plan.set_pedagogy',
               'plan.apply_template', 'plan.declare_variant', 'plan.duplicate_lesson_plan'];
$$;

-- only a draft is deleted: a published plan never changes, a discarded one stays as a record (docs/adr/061)
create or replace function inst.lesson_plan_delete_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  -- the owner (a tenant's erasure: on delete cascade) removes any plan
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.lesson_plans'::regclass) then
    return old;
  end if;
  if old.status <> 'draft' or old.published_at is not null then
    raise exception 'only a draft that was never published is deleted' using errcode = '23514';
  end if;
  return old;
end $$;
drop trigger if exists lesson_plan_delete_guard on inst.lesson_plans;
create trigger lesson_plan_delete_guard before delete on inst.lesson_plans
  for each row execute function inst.lesson_plan_delete_guard();

-- deleting an AI draft is its rejection, as discarding it is (033's inst.lesson_plan_ai_settle): the review items its
-- maker's agent calls left under the draft's own ref, those only, are settled as rejected by the person (owner's rights)
create or replace function inst.lesson_plan_ai_settle_delete() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items o
     set status = 'rejected', decided_by = inst.current_person(), decided_at = clock_timestamp()
   where o.tenant_id = old.tenant_id and o.kind = 'review' and o.operation = any (inst.plan_review_operations())
     and o.status = 'pending' and o.result_ref = old.ai_ref and o.requested_by = old.made_by;
  return null;
end $$;
revoke all on function inst.lesson_plan_ai_settle_delete() from public;
drop trigger if exists lesson_plan_ai_settle_delete on inst.lesson_plans;
create trigger lesson_plan_ai_settle_delete after delete on inst.lesson_plans
  for each row when (old.ai_ref is not null and old.status = 'draft')
  execute function inst.lesson_plan_ai_settle_delete();

-- whether the person asking did this action on this target in the tenant, and it succeeded: their own entry of the log,
-- whatever their role (a manager reads the whole log through its policy; anyone else only this). A retried delete of a
-- plan answers "already" only for a plan the person deleted; any other id they cannot read is not found (R4-09).
create or replace function inst.audit_did(p_tenant text, p_action text, p_target text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.audit_log l
                  where l.tenant_id = p_tenant and l.action = p_action and l.target = p_target and l.outcome = 'ok'
                    and l.actor_id = inst.current_person())
$$;
revoke all on function inst.audit_did(text, text, text) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant update (archived_at) on inst.lesson_plans to noema_app';
    execute 'grant delete on inst.lesson_plans to noema_app';
    execute 'grant execute on function inst.audit_did(text, text, text) to noema_app';
  end if;
end $$;
