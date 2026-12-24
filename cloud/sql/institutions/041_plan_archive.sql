-- noema-api: the dead ends of a lesson plan (phase-3 review S3-05, docs/adr/060). A draft or a published plan may be
-- archived (out of the default lists, the counts and the coverage; unarchived again), and a draft that was never
-- published may be deleted (a published plan never changes, so it is only archived). Duplicating a plan is an insert
-- like any other (033's policy and trigger). Who archived or deleted a plan is in the audit log, not on the plan, so
-- the column holds no person's data. The guard of a plan (archiving changes nothing else; an archived plan does not
-- change) is 033_lesson_plans.sql's, defined once there; the rows' rules are the generated ones (090_policies.sql:
-- lesson_plans_remove, a draft by those who may change it). Runs after 038 and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 033 and 038.

alter table inst.lesson_plans add column if not exists archived_at bigint;

-- the lists without archived plans (the default list reads non-archived plans by tenant, status, class, newest change)
create index if not exists lesson_plans_archived on inst.lesson_plans (tenant_id, updated_at desc) where archived_at is not null;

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

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant update (archived_at) on inst.lesson_plans to noema_app';
    execute 'grant delete on inst.lesson_plans to noema_app';
  end if;
end $$;
