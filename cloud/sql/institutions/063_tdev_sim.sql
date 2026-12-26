-- noema-api: the advanced simulations of teacher training (plan TD1-SIM, docs/adr/098): a lesson with a virtual class
-- (engine classroom@1) and a practicum of 12 virtual weeks (engine practicum@1). A run of either is a row of
-- inst.tdev_simulations (034_teacher_dev.sql) like any other — its scenario, seed and actions; nothing of an engine's
-- state is stored — so this file only widens the list of engines the table accepts. The list is the union of what is
-- there and this file's, so the files may run in any order and again.
-- Runs after 034 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 048 (inst.check_values).

do $$
declare
  v text[];
begin
  -- the simulation engines (src/contracts/tdev.ts ENGINE_IDS)
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.tdev_simulations', 'tdev_simulations_engine_check')
    || array['dialogue@1', 'diagnosis@1', 'classroom@1', 'practicum@1']) x);
  execute 'alter table inst.tdev_simulations drop constraint if exists tdev_simulations_engine_check';
  execute format('alter table inst.tdev_simulations add constraint tdev_simulations_engine_check check (engine = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;
