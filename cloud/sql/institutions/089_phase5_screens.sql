-- noema-api: what the phase-5 screens (UI-5, docs/adr/100) need of programmes and LTI that 056 and 057 did not keep.
-- PROVISIONAL NUMBER (089): renumbered at merge to the next free number before 090_policies.sql.
--   · a course's kinds of work (lecture, lab, project, exam …), which the catalogue filters by;
--   · a programme's elective groups (key, name, the credits asked); a programme's courses already carry a semester and a
--     group in their jsonb (the API checks them);
--   · inst.section_offerings: what any active member reads of a section to choose it — the class's title, its weekly slots
--     and who teaches it — whatever the class's own row rules say (a learner not in the class yet);
--   · a course linked from a learning platform (inst.lti_contexts): whether its class list follows the platform by itself,
--     and the log of its last syncs (newest first, at most 20); inst.lti_roster_due, the worker's: the courses due a sync.
-- Idempotent: safe to run again. Needs 002 to 060.

alter table inst.courses add column if not exists components text[] not null default '{}';
alter table inst.courses drop constraint if exists courses_components_check;
alter table inst.courses add constraint courses_components_check check (
  components <@ array['lecture', 'tutorial', 'lab', 'seminar', 'project', 'fieldwork', 'coursework', 'exam', 'thesis']::text[]
);

alter table inst.programmes add column if not exists groups jsonb not null default '[]'::jsonb;
alter table inst.programmes drop constraint if exists programmes_groups_check;
alter table inst.programmes add constraint programmes_groups_check check (jsonb_typeof(groups) = 'array' and jsonb_array_length(groups) <= 40);

create or replace function inst.section_offerings(p_tenant text, p_classes text[])
  returns table (class_id text, title text, slots jsonb, teacher_ids text[])
  language sql stable security definer set search_path = inst, pg_temp as $$
  select s.class_id,
         c.title,
         coalesce((select jsonb_agg(jsonb_build_object('weekday', x->'weekday', 'starts', x->'starts', 'ends', x->'ends'))
                     from jsonb_array_elements(t.slots) x), '[]'::jsonb),
         coalesce(nullif(array(select distinct p from (
                    select x->>'teacherId' as p from jsonb_array_elements(coalesce(t.slots, '[]'::jsonb)) x
                    union select cs.person_id from inst.class_staff cs
                     where cs.tenant_id = s.tenant_id and cs.class_id = s.class_id and cs.role = 'coteacher') q
                    where p is not null), '{}'), array[c.created_by])
    from inst.course_sections s
    join inst.class_spaces c on c.tenant_id = s.tenant_id and c.id = s.class_id
    left join inst.timetables t on t.tenant_id = s.tenant_id and t.class_id = s.class_id
   where s.tenant_id = p_tenant and s.class_id = any (p_classes)
     and exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = inst.current_person()
                   and m.status = 'active')
$$;
revoke all on function inst.section_offerings(text, text[]) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.section_offerings(text, text[]) to noema_app';
  end if;
end $$;

alter table inst.lti_contexts add column if not exists roster_sync boolean not null default false;
alter table inst.lti_contexts add column if not exists roster_log jsonb not null default '[]'::jsonb;
alter table inst.lti_contexts drop constraint if exists lti_contexts_roster_log_check;
alter table inst.lti_contexts add constraint lti_contexts_roster_log_check check (
  jsonb_typeof(roster_log) = 'array' and jsonb_array_length(roster_log) <= 20
);

-- the worker: the courses whose class list follows the platform and was last synced before p_now - p_every (or never),
-- of active platforms of tenants whose switch is on, oldest first, with the manager the platform's launches act for
create or replace function inst.lti_roster_due(p_now bigint, p_every bigint, p_limit integer)
  returns table (tenant_id text, class_id text, registered_by text)
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select c.tenant_id, c.class_id, p.registered_by
      from inst.lti_contexts c
      join inst.lti_platforms p on p.id = c.platform_id and p.status = 'active'
     where c.roster_sync
       and coalesce((c.roster_log -> 0 ->> 'at')::bigint, 0) <= p_now - p_every
       and inst.lti_on(c.tenant_id)
     order by coalesce((c.roster_log -> 0 ->> 'at')::bigint, 0), c.class_id
     limit greatest(0, least(p_limit, 200));
end $$;
revoke all on function inst.lti_roster_due(bigint, bigint, integer) from public;

-- the worker's function belongs to noema_worker when it exists (028's rule, WORKER_FUNCTIONS), else to the shared noema_app
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_worker') then
    execute 'grant execute on function inst.lti_roster_due(bigint, bigint, integer) to noema_worker';
  elsif exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.lti_roster_due(bigint, bigint, integer) to noema_app';
  end if;
end $$;
