-- noema-api: assignments, and each learner's variant and extension (plan A1-ASG, docs/adr/035). The API's role
-- (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql): a class's
-- teachers and the tenant's managers make and run its assignments; a learner reads those published to them, with their
-- own variant and extension. An assignment goes from draft to published, never back; once made, only its state and its
-- late policy change (column grants). Nothing is deleted through the API. Idempotent: safe to run again. Needs 002 to 010.

create table if not exists inst.assignments (
  id            text primary key check (id ~ '^as_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  class_id      text not null,
  title         text not null check (char_length(title) between 1 and 200),
  instructions  text not null default '' check (char_length(instructions) <= 10000),
  -- {kind: pack, packId, chapter, section, items} or {kind: bank, items}
  source        jsonb not null check (source ->> 'kind' in ('pack', 'bank') and jsonb_typeof(source -> 'items') = 'array'
                                      and jsonb_array_length(source -> 'items') <= 200),
  -- null: the whole class
  learners      text[] check (learners is null or cardinality(learners) between 1 and 500),
  due_at        bigint not null,
  -- {kind: accept} | {kind: penalty, perDay, max} | {kind: closed}
  late_policy   jsonb not null default '{"kind": "accept"}' check (late_policy ->> 'kind' in ('accept', 'penalty', 'closed')),
  points        integer check (points is null or points between 1 and 1000),
  status        text not null default 'draft' check (status in ('draft', 'published')),
  created_by    text not null,
  created_at    bigint not null,
  published_at  bigint,
  check ((status = 'draft') = (published_at is null)),
  -- the key a variant and an extension name their assignment by: assignment, class and tenant always go together
  unique (tenant_id, class_id, id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists assignments_class on inst.assignments (class_id, due_at desc);
create index if not exists assignments_tenant on inst.assignments (tenant_id, due_at desc);

create table if not exists inst.assignment_variants (
  tenant_id     text not null,
  class_id      text not null,
  assignment_id text not null,
  learner_id    text not null,
  -- other items for this learner (null: the assignment's own)
  items         text[] check (items is null or cardinality(items) between 1 and 200),
  extra_days    integer not null default 0 check (extra_days between 0 and 60),
  set_by        text not null,
  set_at        bigint not null,
  primary key (assignment_id, learner_id),
  foreign key (tenant_id, class_id, assignment_id) references inst.assignments (tenant_id, class_id, id) on delete cascade
);

-- excused: the assignment is not required of this learner; it leaves their pending work (docs/adr/046)
alter table inst.assignment_variants add column if not exists excused boolean not null default false;

create table if not exists inst.assignment_extensions (
  tenant_id     text not null,
  class_id      text not null,
  assignment_id text not null,
  learner_id    text not null,
  due_at        bigint not null,
  granted_by    text not null,
  granted_at    bigint not null,
  primary key (assignment_id, learner_id),
  foreign key (tenant_id, class_id, assignment_id) references inst.assignments (tenant_id, class_id, id) on delete cascade
);

-- draft → published only: a published assignment stays published, and its time is set once
create or replace function inst.assignment_state() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if old.status = 'published' and (new.status <> 'published' or new.published_at is distinct from old.published_at) then
    raise exception 'a published assignment stays as published' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists assignment_state on inst.assignments;
create trigger assignment_state before update on inst.assignments for each row execute function inst.assignment_state();

alter table inst.assignments enable row level security;
alter table inst.assignment_variants enable row level security;
alter table inst.assignment_extensions enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.assignments, inst.assignment_variants, inst.assignment_extensions to noema_app';
    execute 'revoke update on inst.assignments from noema_app';
    execute 'grant update (status, published_at, late_policy) on inst.assignments to noema_app';
    execute 'grant update (items, extra_days, excused, set_by, set_at) on inst.assignment_variants to noema_app';
    execute 'grant update (due_at, granted_by, granted_at) on inst.assignment_extensions to noema_app';
  end if;
end $$;
