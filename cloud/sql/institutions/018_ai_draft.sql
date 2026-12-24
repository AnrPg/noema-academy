-- noema-api: an assignment Claude drafts from a lesson (plan A1-ASG, docs/adr/041). It stays a draft; only a person of
-- the class publishes it, and publishing it is their approval: the trigger names them as its approver, and settles the
-- review item the drafting call left in the oversight queue (004_audit.sql). The API refuses an agent's or a service's
-- publish of such a draft before it reaches the database (the database does not know who the caller is). Runs after
-- 017_peer.sql and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 017.

alter table inst.assignments add column if not exists ai_draft_ref text check (ai_draft_ref is null or char_length(ai_draft_ref) between 1 and 200);
alter table inst.assignments add column if not exists approved_by  text;
alter table inst.assignments add column if not exists approved_at  bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'assignments_approval') then
    alter table inst.assignments add constraint assignments_approval check (
      (approved_by is null) = (approved_at is null)
      and (approved_by is null or (ai_draft_ref is not null and status = 'published')));
  end if;
end $$;

-- whether a manager rejected the review item of this draft (owner's rights: the item may be another person's to read;
-- only a yes or no about the draft's own ref is told, to a member of the tenant). Only the item its maker's drafting call
-- left counts: one another member wrote naming the same ref decides nothing (phase-3 review S1R2-02, S1R2-13)
drop function if exists inst.ai_review_rejected(text, text, text);
create or replace function inst.ai_review_rejected(p_tenant text, p_operation text, p_ref text, p_maker text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant) and exists (select 1 from inst.oversight_items o
                  where o.tenant_id = p_tenant and o.kind = 'review' and o.operation = p_operation
                    and o.result_ref = p_ref and o.requested_by = p_maker and o.status = 'rejected');
$$;
revoke all on function inst.ai_review_rejected(text, text, text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.ai_review_rejected(text, text, text, text) to noema_app';
  end if;
end $$;

-- an assignment drafted by an agent: made with no approval; the draft's ref never changes; publishing it names the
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
    if inst.ai_review_rejected(new.tenant_id, 'assign.draft_from_lesson', new.ai_draft_ref, new.created_by) then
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
drop trigger if exists assignment_ai_draft on inst.assignments;
create trigger assignment_ai_draft before insert or update on inst.assignments
  for each row execute function inst.assignment_ai_draft();

-- the review item of the drafting call is settled by the approval (owner's rights: the queue's rows are the managers'
-- to decide otherwise; this settles only the item that names this very draft)
create or replace function inst.assignment_ai_draft_settle() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items
     set status = 'approved', decided_by = new.approved_by, decided_at = clock_timestamp()
   where id = (select o.id from inst.oversight_items o
                where o.tenant_id = new.tenant_id and o.kind = 'review' and o.operation = 'assign.draft_from_lesson'
                  and o.status = 'pending' and o.result_ref = new.ai_draft_ref and o.requested_by = new.created_by
                order by o.created_at limit 1);
  return null;
end $$;
revoke all on function inst.assignment_ai_draft_settle() from public;
drop trigger if exists assignment_ai_draft_settle on inst.assignments;
create trigger assignment_ai_draft_settle after update of status on inst.assignments
  for each row when (old.status = 'draft' and new.status = 'published' and new.ai_draft_ref is not null and new.approved_by is not null)
  execute function inst.assignment_ai_draft_settle();
