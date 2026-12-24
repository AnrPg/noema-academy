-- Teacher development, the screens (UI-3, docs/adr/062 §The screens): a rehearsal may rehearse one of the lesson plans
-- of docs/adr/060, phase by phase. The rehearsal keeps the plan's id (null: a lesson named by its title and terms
-- alone); the plan itself is read with the rights of whoever reads it (plan.get_lesson_plan), so a rehearsal never
-- shows a plan its teacher may no longer read. A rehearsal still never changes (034's policies: no update).
-- Runs after 034 and before 090_policies.sql. Idempotent: safe to run again.
alter table inst.tdev_rehearsals add column if not exists plan_id text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tdev_rehearsals_plan_id_check') then
    alter table inst.tdev_rehearsals
      add constraint tdev_rehearsals_plan_id_check check (plan_id is null or plan_id ~ '^lp_[A-Za-z0-9_-]{6,64}$');
  end if;
end $$;
