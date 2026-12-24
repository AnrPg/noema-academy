-- noema-api: what 038 needs before it runs, on a database built from release v2.0.0's files (phase-3 review S1R3-01,
-- S2-3-04; docs/adr/014 §Migrations). 038 calls inst.plan_review_operations(), which v2.0.0's 033_lesson_plans.sql does
-- not create: round 2 added it to 033 after v2.0.0 had shipped 033, and production and staging never run an applied file
-- again. This file creates it only where it is missing, with the final text (041_plan_archive.sql's, which redefines it
-- later anyway); where 033 or 041 already made it, it changes nothing.
-- The rule (docs/adr/014): a migration that a release shipped is never edited; a change goes into a new file with a higher
-- number, which redefines what it changes with `create or replace` (the newest file that defines a thing wins, and an older
-- file is never run again alone). This file is numbered 036 only so that it sorts before 038, the first file that needs it.
-- Runs after 035 and before 037. Idempotent: safe to run again. Needs 001 and 002.

do $$ begin
  if to_regprocedure('inst.plan_review_operations()') is null then
    create function inst.plan_review_operations() returns text[]
      language sql immutable set search_path = inst, pg_temp as $f$
  select array['plan.draft_with_ai', 'plan.create_lesson_plan', 'plan.update_lesson_plan', 'plan.set_pedagogy',
               'plan.apply_template', 'plan.declare_variant', 'plan.duplicate_lesson_plan'];
$f$;
  end if;
end $$;
