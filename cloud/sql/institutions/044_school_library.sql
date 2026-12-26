-- noema-api: the institution's library and course copies (plan S1-LIB, docs/adr/078). Library items (a lesson plan, an
-- assignment, a Roadmap, a whole course) shared in a unit of the school and below it, their content versions with the
-- approval workflow (draft → submitted → approved | returned, approved → published, the former published one superseded),
-- and the course copies made into classes for a term. The API's role (noema_app) owns no table, so row-level security
-- applies (policies generated into 090_policies.sql from src/contracts/authz.ts: rule unitMay with the unit action
-- library.approve = inst.person_may_in_unit). The triggers keep the workflow: a version is made as a draft, numbered one
-- past the item's last, one open version per item; its content never changes once sent; nobody decides on a version
-- they made (four eyes). Runs after 042 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 042.

-- ── the unit action library.approve (docs/adr/075's list grows by one; the built-in unit role admin holds it) ────────────
-- the check of a tenant's own roles is rebuilt from what it allows now, plus library.approve, so that another migration
-- adding its own action before or after this one keeps it
do $$
declare
  v text;
  vals text[];
begin
  select pg_get_constraintdef(c.oid) into v from pg_constraint c
   where c.conrelid = 'inst.role_definitions'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%actions%<@%';
  vals := array(select distinct m[1] from regexp_matches(coalesce(v, ''), '''([a-z_.]+)''', 'g') as m);
  if not 'library.approve' = any (vals) then vals := vals || 'library.approve'::text; end if;
  execute 'alter table inst.role_definitions drop constraint if exists role_definitions_actions_check';
  execute format('alter table inst.role_definitions add constraint role_definitions_actions_check check (cardinality(actions) between 1 and %s and actions <@ array[%s]::text[])',
                 cardinality(vals), (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;

-- ── library items ────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.library_items (
  id                text primary key check (id ~ '^li_[A-Za-z0-9_-]{6,64}$'),
  tenant_id         text not null references inst.tenants (id) on delete cascade,
  -- the unit it is shared in and below (null: the whole institution)
  unit_id           text,
  kind              text not null check (kind in ('lesson_plan', 'assignment', 'roadmap', 'course')),
  title             text not null check (char_length(title) between 1 and 120),
  summary           text check (summary is null or char_length(summary) between 1 and 2000),
  subject           text check (subject is null or subject ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  status            text not null default 'active' check (status in ('active', 'archived')),
  published_version integer check (published_version is null or published_version >= 1),
  created_by        text not null,
  created_at        bigint not null,
  updated_at        bigint not null,
  revision          integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id)
);
create index if not exists library_items_listed on inst.library_items (tenant_id, status, updated_at desc, id);
create index if not exists library_items_unit on inst.library_items (tenant_id, unit_id);

create table if not exists inst.library_versions (
  tenant_id     text not null,
  item_id       text not null,
  -- the item's unit, for the row rules (set by the trigger from the item)
  unit_id       text,
  version       integer not null check (version between 1 and 200),
  content       jsonb not null check (jsonb_typeof(content) = 'object' and content ->> 'kind' in ('lesson_plan', 'assignment', 'roadmap', 'course')),
  note          text check (note is null or char_length(note) between 1 and 2000),
  status        text not null default 'draft' check (status in ('draft', 'submitted', 'returned', 'approved', 'published', 'superseded')),
  made_by       text not null,
  made_at       bigint not null,
  submitted_at  bigint,
  decided_by    text,
  decided_at    bigint,
  decision_note text check (decision_note is null or char_length(decision_note) between 1 and 2000),
  published_by  text,
  published_at  bigint,
  primary key (item_id, version),
  check ((status = 'draft') = (submitted_at is null)),
  check ((status in ('draft', 'submitted')) = (decided_at is null) and (decided_at is null) = (decided_by is null)),
  check ((status in ('published', 'superseded')) = (published_at is not null) and (published_at is null) = (published_by is null)),
  check (status <> 'returned' or decision_note is not null),
  foreign key (tenant_id, item_id) references inst.library_items (tenant_id, id) on delete cascade
);
create index if not exists library_versions_queue on inst.library_versions (tenant_id, status, submitted_at);

-- one version on its way per item (a draft, a sent one or an approved one not yet published)
create unique index if not exists library_versions_open on inst.library_versions (item_id) where status in ('draft', 'submitted', 'approved');
-- one published version per item
create unique index if not exists library_versions_published on inst.library_versions (item_id) where status = 'published';

-- an item's state for its versions' trigger and for whoever makes a version: its unit, whether it is active, its last
-- version and the status of the version on its way (security definer: the person making a version may not read another
-- person's draft; the answer names no one)
drop function if exists inst.library_item_state(text, text);
create or replace function inst.library_item_state(p_tenant text, p_item text, out unit_id text, out active boolean, out last integer,
                                                   out open text)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select i.unit_id, i.status = 'active', coalesce((select max(v.version) from inst.library_versions v where v.item_id = i.id), 0),
         (select v.status from inst.library_versions v where v.item_id = i.id and v.status in ('draft', 'submitted', 'approved'))
    from inst.library_items i where i.tenant_id = p_tenant and i.id = p_item and inst.person_holds(p_tenant)
$$;
revoke all on function inst.library_item_state(text, text) from public;

-- the workflow of a version. Made as a draft, one past the item's last, in the item's unit, while the item is active.
-- Then: its maker changes the content and note of a draft, sends it (draft → submitted); someone else who may approve in
-- its unit approves it or returns it with a note (submitted → approved | returned); its maker or an approver publishes
-- an approved one (approved → published); a published one is superseded when the next is published. Who made it, when and
-- what it said once sent never change; the owner (erasure, 006) may anonymise
create or replace function inst.library_version_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare
  s record;
  me text := inst.current_person();
begin
  if tg_op = 'INSERT' then
    select * into s from inst.library_item_state(new.tenant_id, new.item_id);
    if s.active is null then
      raise exception 'no such library item' using errcode = '23503';
    end if;
    if not s.active then
      raise exception 'the item is archived' using errcode = '23514', constraint = 'item_archived';
    end if;
    if new.version <> s.last + 1 then
      raise exception 'a version is one past the item''s last' using errcode = '23514', constraint = 'version_open';
    end if;
    new.unit_id := s.unit_id;
    new.status := 'draft';
    new.submitted_at := null;
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
    new.published_by := null;
    new.published_at := null;
    return new;
  end if;
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.library_versions'::regclass) then
    return new;
  end if;
  if new.tenant_id is distinct from old.tenant_id or new.item_id is distinct from old.item_id or new.version <> old.version
     or new.unit_id is distinct from old.unit_id or new.made_by is distinct from old.made_by or new.made_at <> old.made_at then
    raise exception 'a version keeps its item, number, unit and maker' using errcode = '23514';
  end if;
  if old.status <> 'draft' and (new.content is distinct from old.content or new.note is distinct from old.note) then
    raise exception 'a version sent for approval never changes' using errcode = '23514', constraint = 'not_draft';
  end if;
  if new.status = old.status then
    if old.status <> 'draft' or me is distinct from old.made_by then
      raise exception 'only its maker changes a draft' using errcode = '23514', constraint = 'not_maker';
    end if;
    return new;
  end if;
  if old.status = 'draft' and new.status = 'submitted' then
    if me is distinct from old.made_by then
      raise exception 'its maker sends a draft' using errcode = '23514', constraint = 'not_maker';
    end if;
  elsif old.status = 'submitted' and new.status in ('approved', 'returned') then
    if me is null or me = old.made_by or new.decided_by is distinct from me then
      raise exception 'nobody decides on their own version' using errcode = '23514', constraint = 'own_submission';
    end if;
    if new.status = 'returned' and new.decision_note is null then
      raise exception 'a returned version says why' using errcode = '23514', constraint = 'note_required';
    end if;
  elsif old.status = 'approved' and new.status = 'published' then
    if new.published_by is distinct from me or new.decided_by is distinct from old.decided_by then
      raise exception 'publishing keeps the decision' using errcode = '23514';
    end if;
  else
    raise exception 'the workflow has no such step' using errcode = '23514', constraint = 'not_' || case
      when new.status in ('approved', 'returned') then 'submitted' when new.status = 'published' then 'approved' else 'draft' end;
  end if;
  return new;
end $$;
drop trigger if exists library_version_guard on inst.library_versions;
create trigger library_version_guard before insert or update on inst.library_versions
  for each row execute function inst.library_version_guard();

-- publishing a version supersedes the one published before and makes it the item's, before the row is written so that
-- the one-published-version index holds at every moment (security definer: the publisher need not be able to change the
-- former version or the item; the guard above has checked the step already)
create or replace function inst.library_version_published() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.status = 'published' and old.status = 'approved' then
    update inst.library_versions set status = 'superseded'
     where item_id = new.item_id and version <> new.version and status = 'published';
    update inst.library_items set published_version = new.version, updated_at = new.published_at, revision = revision + 1
     where tenant_id = new.tenant_id and id = new.item_id;
  end if;
  return new;
end $$;
revoke all on function inst.library_version_published() from public;
drop trigger if exists library_version_published on inst.library_versions;
-- (named after library_version_guard, so it runs after the guard: triggers of one kind fire in the order of their names)
create trigger library_version_published before update of status on inst.library_versions
  for each row execute function inst.library_version_published();

-- an item keeps who made it, its kind and unit; its published version moves only with the trigger above
create or replace function inst.library_item_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.published_version := null;
    new.status := 'active';
    new.revision := 1;
    return new;
  end if;
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.library_items'::regclass) then
    return new;
  end if;
  if new.tenant_id is distinct from old.tenant_id or new.kind <> old.kind or new.unit_id is distinct from old.unit_id
     or new.created_by is distinct from old.created_by or new.created_at <> old.created_at
     or new.published_version is distinct from old.published_version then
    raise exception 'an item keeps its kind, unit, maker and published version' using errcode = '23514';
  end if;
  if old.status = 'archived' then
    raise exception 'the item is archived' using errcode = '23514', constraint = 'item_archived';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'an item''s revision grows by one' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists library_item_guard on inst.library_items;
create trigger library_item_guard before insert or update on inst.library_items
  for each row execute function inst.library_item_guard();

-- ── course copies ────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.course_copies (
  id          text primary key check (id ~ '^cc_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  -- {kind: class, classId, termId} | {kind: library, itemId, version}
  source      jsonb not null check (source ->> 'kind' in ('class', 'library')),
  source_key  text not null check (char_length(source_key) between 1 and 200),
  to_class_id text not null,
  to_term_id  text not null check (to_term_id ~ '^cp_[A-Za-z0-9_-]{6,64}$'),
  -- the ids it made: {plans, assignments, roadmaps, rubrics} (never a learner)
  made        jsonb not null check (jsonb_typeof(made) = 'object'),
  copied_by   text not null,
  copied_at   bigint not null,
  foreign key (tenant_id, to_class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create unique index if not exists course_copies_once on inst.course_copies (tenant_id, source_key, to_class_id, to_term_id);
create index if not exists course_copies_class on inst.course_copies (tenant_id, to_class_id, copied_at desc);

-- nobody writes in their own name while their data in the tenant is being erased (the rule of 042)
do $$
declare
  t record;
begin
  for t in select * from (values ('library_items', 'created_by'), ('library_versions', 'made_by'), ('course_copies', 'copied_by')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switch for the library and course copies (docs/adr/016): feature 'library', added to what the
-- switches accept now, so that another migration adding its own feature keeps it
do $$
declare
  v text;
  vals text[];
begin
  select pg_get_constraintdef(c.oid) into v from pg_constraint c
   where c.conrelid = 'inst.feature_switches'::regclass and c.conname = 'feature_switches_feature_check';
  vals := array(select distinct m[1] from regexp_matches(coalesce(v, ''), '''([a-z_]+)''', 'g') as m);
  if not 'library' = any (vals) then vals := vals || 'library'::text; end if;
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;

alter table inst.library_items enable row level security;
alter table inst.library_versions enable row level security;
alter table inst.course_copies enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.library_items, inst.library_versions to noema_app';
    execute 'grant select, insert on inst.course_copies to noema_app';
    execute 'revoke delete, truncate on inst.library_items, inst.library_versions, inst.course_copies from noema_app';
    execute 'grant execute on function inst.library_item_state(text, text) to noema_app';
  end if;
end $$;
