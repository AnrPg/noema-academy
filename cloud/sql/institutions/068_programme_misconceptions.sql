-- The misconceptions that persist across a unit's classes (phase-4 review round 1, S3-04: the owner's B and C of
-- "School-wide learning", docs/adr/096 "Misconceptions and policies"). The worker of 059 works them out from the
-- person-approved diagnoses of the window (054: the codes a staff member tagged the distractors chosen with) and keeps,
-- per unit above the classes and code, counts only: the classes where it was seen of the unit's diagnosed classes, the
-- learners who showed it and those whose latest diagnosis still shows it. Held back like 059's cells (fewer than 5
-- learners seen, one teacher's classes alone, a difference with another unit's row): the reason only, no count.
-- Read by the tenant's managers and whoever's role in the unit or above it allows learning.overview (090's policy);
-- written only through the worker's functions.

create table if not exists inst.programme_misconceptions (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  unit_id    text not null,
  code       text not null check (code ~ '^[a-z0-9][a-z0-9_.-]{0,39}$'),
  classes    integer not null check (classes >= 0),
  of_classes integer not null check (of_classes >= classes),
  counted    integer not null check (counted >= 0),
  seen       integer not null check (seen between 0 and counted),
  still      integer not null check (still between 0 and seen),
  hidden     text check (hidden in ('few_learners', 'one_teacher', 'differencing')),
  check ((hidden is null and seen >= 5 and classes >= 1)
      or (hidden is not null and classes = 0 and of_classes = 0 and counted = 0 and seen = 0 and still = 0)),
  primary key (tenant_id, unit_id, code),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);

-- the misconception codes of the approved diagnoses inst.programme_diagnoses (059) reads, in its order and with its limit
-- (each code once per diagnosis): a function of its own, so that 059 keeps running again unchanged
create or replace function inst.programme_misconception_codes(p_tenant text, p_from bigint, p_to bigint, p_limit integer)
returns table (learner_id text, at bigint, codes jsonb)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select d.learner_id, d.finalised_at,
           coalesce((select jsonb_agg(distinct m ->> 'misconception')
                       from jsonb_array_elements(d.outcomes) o,
                            jsonb_array_elements(coalesce(o -> 'misconceptions', '[]'::jsonb)) m
                      where m ->> 'misconception' is not null), '[]')
      from inst.exam_diagnoses d
     where d.tenant_id = p_tenant and d.status = 'approved' and d.class_id is not null
       and d.finalised_at >= p_from and d.finalised_at < p_to
     order by d.finalised_at desc, d.learner_id, d.exam_id
     limit p_limit + 1;
end $$;

-- replace a tenant's misconception rows (a JSON array), in the transaction of inst.programme_save
create or replace function inst.programme_save_misconceptions(p_tenant text, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('inst.programme:' || p_tenant, 0));
  delete from inst.programme_misconceptions where tenant_id = p_tenant;
  insert into inst.programme_misconceptions (tenant_id, unit_id, code, classes, of_classes, counted, seen, still, hidden)
  select p_tenant, x."unitId", x.code, x.classes, x."ofClasses", x.counted, x.seen, x.still, x.hidden
    from jsonb_to_recordset(p_rows) as x("unitId" text, code text, classes integer, "ofClasses" integer, counted integer,
                                          seen integer, still integer, hidden text)
   where exists (select 1 from inst.org_units u where u.tenant_id = p_tenant and u.id = x."unitId");
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function inst.programme_misconception_codes(text, bigint, bigint, integer) from public;
revoke all on function inst.programme_save_misconceptions(text, jsonb) from public;

alter table inst.programme_misconceptions enable row level security;

do $$
declare
  f record;
begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select on inst.programme_misconceptions to noema_app';
    execute 'revoke insert, update, delete, truncate on inst.programme_misconceptions from noema_app';
    execute 'grant execute on function inst.programme_misconception_codes(text, bigint, bigint, integer), inst.programme_save_misconceptions(text, jsonb) to noema_app';
  end if;
  -- the worker's own role (028_iam.sql): once it exists, these are its alone
  if exists (select 1 from pg_roles where rolname = 'noema_worker') and exists (select 1 from pg_roles where rolname = 'noema_app') then
    for f in
      select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'inst' and p.proname = any (array['programme_misconception_codes', 'programme_save_misconceptions'])
    loop
      execute format('grant execute on function %s to noema_worker', f.sig);
      execute format('revoke execute on function %s from noema_app', f.sig);
    end loop;
  end if;
end $$;
