-- noema-api: the pending-work board (plan A1-BOARD, docs/adr/046), a read model of the assignments' own tables, read
-- when asked: no table of its own, nothing copied, so the board is as fresh as the work itself (a hand-in shows at the
-- next read). inst.pending_work runs as the caller (security invoker), so row-level security of 013–017 decides what it
-- returns: a class's teachers and the tenant's managers the class's work, a learner their own. inst.pending_ward_work
-- answers a guardian about their ward (the relation guardian_of) with where the work stands, never the work. Runs after
-- 022_gradebook.sql and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 016.

-- the board reads submissions by class and state, and the grades of a submission by version
create index if not exists submissions_class_status on inst.submissions (class_id, status);
create index if not exists submission_grades_version on inst.submission_grades (submission_id, version);

-- One row per published assignment and learner it addresses: the class's current learners (whole-class work), those it
-- names, and the authors of work already started (a group's one submission stands for each of its members). The
-- learner's own due time: an asked-again version's (null: none; a later extension counts), else an extension's, else the
-- assignment's plus the variant's extra days. graded_version: the newest version that has a grade (null: none). p_classes null: every class
-- the caller may read; p_learner null: every learner.
create or replace function inst.pending_work(p_tenant text, p_classes text[], p_learner text)
  returns table (tenant_id text, class_id text, assignment_id text, title text, learner_id text, due_at bigint,
                 late_policy jsonb, submission_id text, group_id text, status text, version smallint,
                 submitted_at bigint, late boolean, graded_version smallint)
  language sql stable set search_path = inst, pg_temp as $$
  with a as (
    select x.id, x.tenant_id, x.class_id, x.title, x.learners, x.due_at, x.late_policy
      from inst.assignments x
     where x.tenant_id = p_tenant and x.status = 'published'
       and (p_classes is null or x.class_id = any (p_classes))
       and (p_learner is null or x.learners is null or p_learner = any (x.learners))
  ), roster as (
    select a.id as aid, l as lid from a cross join lateral unnest(a.learners) l where a.learners is not null
    union
    select a.id, e.person_id from a join inst.enrolments e on e.tenant_id = a.tenant_id and e.class_id = a.class_id
     where a.learners is null and e.role = 'learner' and e.until_ms is null
    union
    select a.id, m from a join inst.submissions s on s.assignment_id = a.id
      cross join lateral unnest(coalesce(s.members, array[s.learner_id])) m
  )
  select a.tenant_id, a.class_id, a.id, a.title, r.lid,
         case when s.version > 1 then case when s.due_at is null then null else greatest(s.due_at, x.due_at) end
              when x.due_at is not null then x.due_at
              else a.due_at + coalesce(v.extra_days, 0)::bigint * 86400000 end,
         a.late_policy, s.id, s.group_id, coalesce(s.status, 'none'), coalesce(s.version, 0)::smallint, s.submitted_at,
         coalesce(s.late, false),
         (select max(g.version) from inst.submission_grades g where g.submission_id = s.id)::smallint
    from roster r
    join a on a.id = r.aid
    left join lateral (
      select y.* from inst.submissions y
       where y.assignment_id = r.aid and (y.learner_id = r.lid or r.lid = any (y.members))
       order by (y.learner_id = r.lid) desc limit 1) s on true
    left join inst.assignment_variants v on v.assignment_id = a.id and v.learner_id = r.lid
    left join inst.assignment_extensions x on x.assignment_id = a.id and x.learner_id = r.lid
   where p_learner is null or r.lid = p_learner
   order by a.class_id, a.due_at, a.id, r.lid
$$;
revoke all on function inst.pending_work(text, text[], text) from public;

-- A guardian's view of their ward's work (security definer: a guardian reads no assignment or submission otherwise):
-- the assignment, its due time and where the work stands; no submission or group id, never its text, files or grade.
-- Empty unless the caller is the learner's guardian in an active membership of the tenant.
create or replace function inst.pending_ward_work(p_tenant text, p_learner text)
  returns table (tenant_id text, class_id text, assignment_id text, title text, learner_id text, due_at bigint,
                 late_policy jsonb, submission_id text, group_id text, status text, version smallint,
                 submitted_at bigint, late boolean, graded_version smallint)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select w.tenant_id, w.class_id, w.assignment_id, w.title, w.learner_id, w.due_at, w.late_policy, null::text, null::text,
         w.status, w.version, w.submitted_at, w.late, w.graded_version
    from inst.pending_work(p_tenant, null, p_learner) w
   where p_learner is not null and inst.person_related(p_tenant, 'guardian_of', p_learner)
$$;
revoke all on function inst.pending_ward_work(text, text) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.pending_work(text, text[], text), inst.pending_ward_work(text, text) to noema_app';
  end if;
end $$;
