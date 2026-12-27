-- noema-api: a school's structure (plan S1-HIER, docs/adr/075, 076). The unit tree with its closure table, roles per unit
-- (inherited down, never up or sideways), the academic calendar of a unit, the tenant's branding and own domain, rooms and
-- resources with reservations that never overlap, and the co-teachers and assistants of a class. The API's role
-- (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts: rule unitMay = inst.person_may_in_unit). Runs after 041 and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 002 to 041 (019 brings btree_gist).

-- ── the unit tree ────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.org_units (
  id          text primary key check (id ~ '^ou_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  parent_id   text,
  kind        text not null check (kind in ('school', 'section', 'department', 'other', 'class')),
  name        text not null check (char_length(name) between 1 and 120),
  code        text check (code is null or char_length(code) between 1 and 32),
  class_id    text,
  status      text not null default 'active' check (status in ('active', 'archived')),
  created_by  text not null,
  created_at  bigint not null,
  archived_at bigint,
  updated_at  bigint not null,
  revision    integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  foreign key (tenant_id, parent_id) references inst.org_units (tenant_id, id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade,
  -- the root is the school itself, and only the root is; a class unit, and only one, names its class
  check ((kind = 'school') = (parent_id is null)),
  check ((kind = 'class') = (class_id is not null)),
  check ((status = 'archived') = (archived_at is not null)),
  check (parent_id is null or parent_id <> id)
);
create unique index if not exists org_units_root on inst.org_units (tenant_id) where parent_id is null;
create unique index if not exists org_units_class on inst.org_units (tenant_id, class_id) where class_id is not null;
create index if not exists org_units_parent on inst.org_units (tenant_id, parent_id);

-- the closure table: every (ancestor, descendant) pair with the steps between them, a unit to itself at depth 0. "Every
-- unit above Y" is where descendant = Y, "every unit below X" where ancestor = X: one keyed read each, at any depth
create table if not exists inst.org_unit_paths (
  tenant_id     text not null,
  ancestor_id   text not null,
  descendant_id text not null,
  depth         integer not null check (depth >= 0),
  primary key (ancestor_id, descendant_id),
  foreign key (tenant_id, ancestor_id) references inst.org_units (tenant_id, id) on delete cascade,
  foreign key (tenant_id, descendant_id) references inst.org_units (tenant_id, id) on delete cascade
);
create index if not exists org_unit_paths_up on inst.org_unit_paths (descendant_id, depth);

-- the tree's rules, whoever writes: units only in a tenant with units; the parent is active and no class; at most 12
-- below the root; an archived unit has no active units below it; a move never puts a unit under itself (moves and
-- inserts of a tenant's units take its tree's lock, so two concurrent moves cannot make a cycle between them)
create or replace function inst.org_unit_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  p inst.org_units;
  d integer;
begin
  if tg_op = 'INSERT' and not exists (select 1 from inst.tenants t where t.id = new.tenant_id and t.structure = 'units') then
    raise exception 'this tenant has one level' using errcode = '23514', constraint = 'no_units';
  end if;
  if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    -- one change of the tenant's tree at a time (review S2-10): "move A under B" and "move B under A" in two transactions
    -- would each pass the cycle check before the other commits; the second now waits, then reads the first's paths
    perform pg_advisory_xact_lock(hashtextextended('inst.org_tree:' || new.tenant_id, 0));
    select * into p from inst.org_units where tenant_id = new.tenant_id and id = new.parent_id;
    if not found or p.status <> 'active' then
      raise exception 'the parent unit is archived' using errcode = '23514', constraint = 'parent_archived';
    end if;
    if p.kind = 'class' then
      raise exception 'a class unit has no units below it' using errcode = '23514', constraint = 'parent_class';
    end if;
    if tg_op = 'UPDATE' and exists (select 1 from inst.org_unit_paths x where x.ancestor_id = new.id and x.descendant_id = new.parent_id) then
      raise exception 'a unit cannot move below itself' using errcode = '23514', constraint = 'cycle';
    end if;
    select coalesce(max(x.depth), 0) + 1 into d from inst.org_unit_paths x where x.descendant_id = new.parent_id;
    if tg_op = 'UPDATE' then
      d := d + coalesce((select max(x.depth) from inst.org_unit_paths x where x.ancestor_id = new.id), 0);
    end if;
    if d > 12 then
      raise exception 'too deep' using errcode = '23514', constraint = 'too_deep';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status = 'archived' and old.status = 'active' and exists (
       select 1 from inst.org_units c where c.tenant_id = new.tenant_id and c.parent_id = new.id and c.status = 'active') then
    raise exception 'archive the units below it first' using errcode = '23514', constraint = 'has_active_children';
  end if;
  return new;
end $$;
revoke all on function inst.org_unit_check() from public;
drop trigger if exists org_unit_check on inst.org_units;
create trigger org_unit_check before insert or update on inst.org_units for each row execute function inst.org_unit_check();

-- the closure table follows every insert and move (written as the database's owner: nobody writes it directly)
create or replace function inst.org_unit_paths_keep() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into inst.org_unit_paths (tenant_id, ancestor_id, descendant_id, depth)
      select new.tenant_id, x.ancestor_id, new.id, x.depth + 1 from inst.org_unit_paths x where x.descendant_id = new.parent_id
      union all select new.tenant_id, new.id, new.id, 0;
  elsif new.parent_id is distinct from old.parent_id then
    -- cut the subtree from its old ancestors, then hang it under the new parent's
    delete from inst.org_unit_paths x
     where x.descendant_id in (select s.descendant_id from inst.org_unit_paths s where s.ancestor_id = new.id)
       and x.ancestor_id not in (select s.descendant_id from inst.org_unit_paths s where s.ancestor_id = new.id);
    insert into inst.org_unit_paths (tenant_id, ancestor_id, descendant_id, depth)
      select new.tenant_id, up.ancestor_id, down.descendant_id, up.depth + down.depth + 1
        from inst.org_unit_paths up cross join inst.org_unit_paths down
       where up.descendant_id = new.parent_id and down.ancestor_id = new.id;
  end if;
  return null;
end $$;
revoke all on function inst.org_unit_paths_keep() from public;
drop trigger if exists org_unit_paths_keep on inst.org_units;
create trigger org_unit_paths_keep after insert or update of parent_id on inst.org_units
  for each row execute function inst.org_unit_paths_keep();

-- ── roles per unit ───────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.role_definitions (
  id         text primary key check (id ~ '^rl_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  actions    text[] not null check (cardinality(actions) between 1 and 8 and actions <@ array[
               'unit.manage', 'role.assign', 'calendar.manage', 'resource.manage', 'resource.reserve', 'class.staff',
               'learner.view', 'learner.assess']::text[]),
  created_by text not null,
  created_at bigint not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  unique (tenant_id, id)
);
create unique index if not exists role_definitions_name on inst.role_definitions (tenant_id, lower(name));

create table if not exists inst.unit_roles (
  id         text primary key check (id ~ '^ur_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null,
  unit_id    text not null,
  person_id  text not null,
  role       text not null check (role in ('admin', 'teacher', 'staff') or role ~ '^rl_[A-Za-z0-9_-]{6,64}$'),
  granted_by text not null,
  granted_at bigint not null,
  revoked_by text,
  revoked_at bigint,
  check ((revoked_at is null) = (revoked_by is null)),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);
-- a role is given once to a person in a unit while it holds
create unique index if not exists unit_roles_live on inst.unit_roles (tenant_id, unit_id, person_id, role) where revoked_at is null;
create index if not exists unit_roles_person on inst.unit_roles (tenant_id, person_id) where revoked_at is null;

-- a role is given to an active member, and a custom role is one of the tenant's
create or replace function inst.unit_role_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from inst.memberships m where m.tenant_id = new.tenant_id and m.person_id = new.person_id and m.status = 'active') then
      raise exception 'a role is given to a member' using errcode = '23514', constraint = 'role_not_member';
    end if;
    if new.role like 'rl\_%' and not exists (select 1 from inst.role_definitions d where d.tenant_id = new.tenant_id and d.id = new.role) then
      raise exception 'no such role' using errcode = '23514', constraint = 'role_unknown';
    end if;
  elsif new.unit_id <> old.unit_id or new.person_id <> old.person_id or new.role <> old.role then
    raise exception 'a given role only ends' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.unit_role_check() from public;
drop trigger if exists unit_role_check on inst.unit_roles;
create trigger unit_role_check before insert or update on inst.unit_roles for each row execute function inst.unit_role_check();

-- may the person do p_action in the unit? A manager of the tenant may; anyone else when a role given to them in that unit
-- or a unit above it allows it (a built-in role: inst.unit_builtin_allows, generated into 090_policies.sql; a custom
-- role: its actions). Never from a unit below or beside: the closure table has only the unit's ancestors for it
create or replace function inst.person_may_in_unit(p_tenant text, p_unit text, p_action text) returns boolean
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
begin
  if p_unit is null or not inst.person_holds(p_tenant) then return false; end if;
  if inst.person_holds(p_tenant, array['owner', 'admin']) then return true; end if;
  return exists (
    select 1 from inst.org_unit_paths x
      join inst.unit_roles r on r.tenant_id = x.tenant_id and r.unit_id = x.ancestor_id
      left join inst.role_definitions d on d.tenant_id = r.tenant_id and d.id = r.role
     where x.tenant_id = p_tenant and x.descendant_id = p_unit and r.person_id = inst.current_person() and r.revoked_at is null
       and (inst.unit_builtin_allows(r.role, p_action) or p_action = any (coalesce(d.actions, '{}'::text[]))));
end $$;
revoke all on function inst.person_may_in_unit(text, text, text) from public;

-- ── the academic calendar of a unit ──────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.calendars (
  tenant_id   text not null,
  unit_id     text not null,
  school_days smallint[] not null check (cardinality(school_days) between 1 and 7 and school_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  updated_by  text not null,
  updated_at  bigint not null,
  revision    integer not null default 1 check (revision >= 1),
  primary key (tenant_id, unit_id),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);

-- periods may overlap; a term has a state, and one term at a time is open in a calendar
create table if not exists inst.calendar_periods (
  id        text primary key check (id ~ '^cp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id text not null,
  unit_id   text not null,
  kind      text not null check (kind in ('term', 'holiday', 'exam_period', 'event')),
  name      text not null check (char_length(name) between 1 and 120),
  starts_on date not null,
  ends_on   date not null,
  colour    text not null check (colour ~ '^#[0-9a-fA-F]{6}$'),
  status    text check (status in ('planned', 'open', 'closed')),
  check (ends_on >= starts_on and ends_on - starts_on <= 400),
  check ((kind = 'term') = (status is not null)),
  foreign key (tenant_id, unit_id) references inst.calendars (tenant_id, unit_id) on delete cascade
);
create index if not exists calendar_periods_unit on inst.calendar_periods (tenant_id, unit_id, starts_on);
create unique index if not exists calendar_periods_open_term on inst.calendar_periods (tenant_id, unit_id) where status = 'open';

-- ── branding and the tenant's own domain ─────────────────────────────────────────────────────────────────────────────
create table if not exists inst.branding (
  tenant_id          text primary key references inst.tenants (id) on delete cascade,
  logo               text check (logo is null or char_length(logo) between 1 and 500),
  accent             text check (accent is null or accent ~ '^#[0-9a-fA-F]{6}$'),
  domain             text check (domain is null or (char_length(domain) <= 253 and domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')),
  domain_status      text not null default 'none' check (domain_status in ('none', 'pending', 'verified')),
  domain_token       text check (domain_token is null or domain_token ~ '^[A-Za-z0-9_-]{16,64}$'),
  domain_verified_at bigint,
  updated_by         text not null,
  updated_at         bigint not null,
  revision           integer not null default 1 check (revision >= 1),
  check ((domain is null) = (domain_status = 'none')),
  check ((domain is null) = (domain_token is null)),
  check ((domain_status = 'verified') = (domain_verified_at is not null))
);
-- a domain serves one tenant once verified
create unique index if not exists branding_domain on inst.branding (domain) where domain_status = 'verified';

-- ── rooms, resources and reservations ────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.resources (
  id         text primary key check (id ~ '^rs_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  unit_id    text,
  kind       text not null check (kind in ('room', 'lab', 'hall', 'equipment', 'other')),
  name       text not null check (char_length(name) between 1 and 120),
  capacity   integer check (capacity is null or capacity between 1 and 10000),
  campus     text check (campus is null or char_length(campus) between 1 and 80),
  building   text check (building is null or char_length(building) between 1 and 80),
  floor      text check (floor is null or char_length(floor) between 1 and 80),
  plan       text check (plan is null or char_length(plan) between 1 and 500),
  plan_x     double precision check (plan_x is null or plan_x between 0 and 1),
  plan_y     double precision check (plan_y is null or plan_y between 0 and 1),
  created_by text not null,
  created_at bigint not null,
  check ((plan_x is null) = (plan_y is null)),
  check (plan_x is null or plan is not null),
  unique (tenant_id, id),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id)
);
create index if not exists resources_tenant on inst.resources (tenant_id, campus, building, name);

create table if not exists inst.reservations (
  id           text primary key check (id ~ '^rv_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null,
  resource_id  text not null,
  -- the resource's unit, copied by the trigger below (the row rules ask about it)
  unit_id      text,
  starts_at    bigint not null,
  ends_at      bigint not null,
  title        text not null check (char_length(title) between 1 and 200),
  class_id     text,
  reserved_by  text not null,
  reserved_at  bigint not null,
  status       text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_by text,
  cancelled_at bigint,
  check (ends_at > starts_at and ends_at - starts_at <= 86400000),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((cancelled_at is null) = (cancelled_by is null)),
  foreign key (tenant_id, resource_id) references inst.resources (tenant_id, id) on delete cascade
);
create index if not exists reservations_resource on inst.reservations (resource_id, starts_at);
-- no double booking: two active reservations of one resource never share a moment ([start, end))
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'reservations_no_overlap') then
    alter table inst.reservations add constraint reservations_no_overlap
      exclude using gist (resource_id with =, int8range(starts_at, ends_at) with &&) where (status = 'active');
  end if;
end $$;

create or replace function inst.reservation_unit() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.unit_id := (select r.unit_id from inst.resources r where r.tenant_id = new.tenant_id and r.id = new.resource_id);
  elsif new.resource_id <> old.resource_id or new.starts_at <> old.starts_at or new.ends_at <> old.ends_at
        or new.unit_id is distinct from old.unit_id then
    raise exception 'a reservation is only cancelled' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.reservation_unit() from public;
drop trigger if exists reservation_unit on inst.reservations;
create trigger reservation_unit before insert or update on inst.reservations for each row execute function inst.reservation_unit();

-- ── a class's co-teachers and assistants ─────────────────────────────────────────────────────────────────────────────
create table if not exists inst.class_staff (
  tenant_id text not null,
  class_id  text not null,
  person_id text not null,
  role      text not null check (role in ('coteacher', 'assistant')),
  -- the class's own unit, copied by the trigger below (the row rules ask about it)
  unit_id   text,
  added_by  text not null,
  added_at  bigint not null,
  primary key (tenant_id, class_id, person_id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists class_staff_person on inst.class_staff (tenant_id, person_id);

-- a co-teacher teaches (teacher, admin or owner of the tenant), an assistant works there (also staff)
create or replace function inst.class_staff_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.memberships m where m.tenant_id = new.tenant_id and m.person_id = new.person_id
                   and m.status = 'active'
                   and m.roles && (case new.role when 'coteacher' then array['teacher', 'admin', 'owner']
                                                  else array['teacher', 'staff', 'admin', 'owner'] end)::text[]) then
    raise exception 'a class''s staff are staff of the tenant' using errcode = '23514', constraint = 'staff_not_member';
  end if;
  new.unit_id := (select u.id from inst.org_units u where u.tenant_id = new.tenant_id and u.class_id = new.class_id);
  return new;
end $$;
revoke all on function inst.class_staff_check() from public;
drop trigger if exists class_staff_check on inst.class_staff;
create trigger class_staff_check before insert on inst.class_staff for each row execute function inst.class_staff_check();

-- a class's teachers are now also its co-teachers, and its members its assistants (008's rule inClass, extended)
create or replace function inst.person_in_class(p_tenant text, p_class text, p_teacher boolean) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select p_class is not null and inst.person_holds(p_tenant) and exists (
    select 1 from inst.class_spaces c
     where c.id = p_class and c.tenant_id = p_tenant
       and (c.created_by = inst.current_person()
            or inst.person_related(p_tenant, 'co_teacher', c.created_by)
            or exists (select 1 from inst.enrolments e
                        where e.tenant_id = p_tenant and e.class_id = p_class and e.person_id = inst.current_person()
                          and e.until_ms is null and (not p_teacher or e.role = 'teacher'))
            or exists (select 1 from inst.class_staff s
                        where s.tenant_id = p_tenant and s.class_id = p_class and s.person_id = inst.current_person()
                          and (not p_teacher or s.role = 'coteacher'))))
$$;
revoke all on function inst.person_in_class(text, text, boolean) from public;

-- ── nobody writes in their own name while their data in the tenant is being erased (038's lock) ─────────────────────
create or replace function inst.school_write_allowed() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if inst.current_person() is not null and to_jsonb(new) ->> tg_argv[0] = inst.current_person()
     and not inst.class_write_allowed(new.tenant_id) then
    raise exception 'your data in this tenant is being erased' using errcode = '23514', constraint = 'erasing';
  end if;
  return new;
end $$;
revoke all on function inst.school_write_allowed() from public;
do $$
declare
  t record;
begin
  for t in select * from (values ('org_units', 'created_by'), ('role_definitions', 'created_by'), ('unit_roles', 'granted_by'),
                                  ('calendars', 'updated_by'), ('branding', 'updated_by'), ('resources', 'created_by'),
                                  ('reservations', 'reserved_by'), ('class_staff', 'added_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switch for all of this (docs/adr/016): feature 'school', added to what the switches accept now, so
-- that the features later files added (043 onwards) stay when the files run again
do $$
declare
  vals text[];
begin
  vals := array(select distinct x from unnest(array(
            select m[1] from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
             where c.conrelid = 'inst.feature_switches'::regclass and c.conname = 'feature_switches_feature_check') || array['tdev', 'plan', 'pedagogy', 'school']::text[]) as x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;

alter table inst.org_units enable row level security;
alter table inst.org_unit_paths enable row level security;
alter table inst.role_definitions enable row level security;
alter table inst.unit_roles enable row level security;
alter table inst.calendars enable row level security;
alter table inst.calendar_periods enable row level security;
alter table inst.branding enable row level security;
alter table inst.resources enable row level security;
alter table inst.reservations enable row level security;
alter table inst.class_staff enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.org_units, inst.role_definitions, inst.unit_roles, inst.calendars, inst.branding, inst.reservations to noema_app';
    execute 'grant select, insert, update, delete on inst.calendar_periods to noema_app';
    execute 'grant select on inst.org_unit_paths to noema_app';
    execute 'grant select, insert on inst.resources, inst.class_staff to noema_app';
    execute 'revoke delete, truncate on inst.org_units, inst.org_unit_paths, inst.role_definitions, inst.unit_roles, inst.calendars, inst.branding, inst.resources, inst.reservations, inst.class_staff from noema_app';
    execute 'grant execute on function inst.person_may_in_unit(text, text, text), inst.person_in_class(text, text, boolean) to noema_app';
  end if;
end $$;

-- has another tenant verified this domain? The answer only, never which tenant (a domain serves one tenant)
create or replace function inst.domain_taken(p_tenant text, p_domain text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant, array['owner', 'admin']) and exists (
    select 1 from inst.branding b where b.domain = lower(p_domain) and b.domain_status = 'verified' and b.tenant_id <> p_tenant)
$$;
revoke all on function inst.domain_taken(text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.domain_taken(text, text) to noema_app';
  end if;
end $$;
