-- noema-api: class spaces, their streams and the Roadmaps attached to them (plan C4-SPACE, docs/adr/018). The API's
-- role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql, rule
-- inClass = inst.person_in_class). Nothing is changed or deleted through the API: a post or an attachment stays as
-- made, and retention (006) removes data. Idempotent: safe to run again. Needs 002 to 007.

create table if not exists inst.class_spaces (
  id         text primary key check (id ~ '^cl_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 200),
  unit_id    text,
  created_by text not null,
  created_at bigint not null,
  -- the key a post and an attachment name their class by: the class and its tenant always go together
  unique (tenant_id, id)
);
create index if not exists class_spaces_tenant on inst.class_spaces (tenant_id, created_at);

create table if not exists inst.class_posts (
  id          text primary key,
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  class_id    text not null,
  author_id   text not null,
  body        text not null check (char_length(body) between 1 and 10000),
  attachments jsonb not null default '[]' check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10),
  pinned      boolean not null default false,
  created_at  bigint not null,
  -- the stream's order and cursor
  seq         bigint generated always as identity,
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists class_posts_stream on inst.class_posts (class_id, seq desc);

create table if not exists inst.class_roadmaps (
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  class_id    text not null,
  roadmap_id  text not null check (roadmap_id ~ '^c[a-z0-9]{2,30}$'),
  title       text not null check (char_length(title) between 1 and 200),
  attached_by text not null,
  attached_at bigint not null,
  primary key (class_id, roadmap_id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);

-- is the person (with an active membership) a member of the class, or (p_teacher) one of its teachers? Its teachers:
-- the person who made it, those enrolled in it as teachers, and its maker's co-teachers; its members: those and
-- everyone else enrolled in it whose enrolment has not ended. The rule `inClass` of the generated policies
create or replace function inst.person_in_class(p_tenant text, p_class text, p_teacher boolean) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select p_class is not null and inst.person_holds(p_tenant) and exists (
    select 1 from inst.class_spaces c
     where c.id = p_class and c.tenant_id = p_tenant
       and (c.created_by = inst.current_person()
            or inst.person_related(p_tenant, 'co_teacher', c.created_by)
            or exists (select 1 from inst.enrolments e
                        where e.tenant_id = p_tenant and e.class_id = p_class and e.person_id = inst.current_person()
                          and e.until_ms is null and (not p_teacher or e.role = 'teacher'))))
$$;
revoke all on function inst.person_in_class(text, text, boolean) from public;

-- may the person write in the tenant's classes now? Not while their erasure is requested or running: it takes the lock
-- erase_step takes for its enrolment and identity steps (006), so a write either commits before the step (and is
-- anonymised by it) or sees the request. Call it in the writing transaction, before the write. Writers take the lock
-- shared: they never wait for each other, only for an erasure step or a membership change, which take it exclusive
-- (006, 007, 031), so an erasure still waits for every open write and blocks new ones (phase-3 review S1R2-06)
create or replace function inst.class_write_allowed(p_tenant text) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('inst.memberships:' || p_tenant, 0));
  return inst.current_person() is not null and not exists (
    select 1 from inst.erasure_requests x where x.tenant_id = p_tenant and x.subject_id = inst.current_person()
       and x.status in ('requested', 'running'));
end $$;
revoke all on function inst.class_write_allowed(text) from public;

alter table inst.class_spaces enable row level security;
alter table inst.class_posts enable row level security;
alter table inst.class_roadmaps enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.class_spaces, inst.class_roadmaps to noema_app';
    execute 'revoke insert on inst.class_posts from noema_app';
    execute 'grant select on inst.class_posts to noema_app';
    -- the stream gives a post its place: seq is never written by the API
    execute 'grant insert (id, tenant_id, class_id, author_id, body, attachments, pinned, created_at) on inst.class_posts to noema_app';
    execute 'grant execute on function inst.person_in_class(text, text, boolean), inst.class_write_allowed(text) to noema_app';
  end if;
end $$;
