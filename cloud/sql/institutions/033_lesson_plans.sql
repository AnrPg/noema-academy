-- noema-api: learning outcomes and lesson plans (plan PD2-PLAN, docs/adr/059). A tenant's outcomes (defined one by one
-- or imported as a framework, once per name and version), their maps to items and to other outcomes, never changed; and
-- its lesson plans: phases, minutes, outcomes and the pedagogy per axis (catalogue terms, docs/adr/055). A plan changes
-- only while it is a draft; it is published once (the trigger names who published it) and then never changes. Who reads
-- and writes comes from the generated policies (090_policies.sql). Runs after 032 and before 090_policies.sql.
-- An AI draft is settled in the oversight queue by its publishing (PD2-AI, docs/adr/060).
-- Idempotent: safe to run again. Needs 002 to 024.

create table if not exists inst.outcome_frameworks (
  id          text primary key check (id ~ '^fw_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  version     text not null check (version ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$'),
  source      text check (char_length(source) between 1 and 500),
  hash        text not null check (hash ~ '^[0-9a-f]{64}$'),
  outcomes    integer not null check (outcomes between 1 and 2000),
  imported_by text not null,
  imported_at bigint not null,
  unique (tenant_id, name, version),
  unique (tenant_id, id)
);

create table if not exists inst.learning_outcomes (
  id           text primary key check (id ~ '^lo_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  framework_id text,
  code         text check (code ~ '^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$'),
  text         text not null check (char_length(text) between 1 and 1000),
  lang         text check (lang in ('en', 'el', 'ru', 'de', 'fr')),
  subject      text check (subject ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  taxonomy     text check (taxonomy ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  levels       jsonb not null default '[]' check (jsonb_typeof(levels) = 'array' and jsonb_array_length(levels) <= 8),
  release      text,
  made_by      text not null,
  made_at      bigint not null,
  -- a level needs its taxonomy, and the release it was checked in
  check (taxonomy is not null or levels = '[]'::jsonb),
  check (taxonomy is null or release is not null),
  unique (tenant_id, id),
  foreign key (tenant_id, framework_id) references inst.outcome_frameworks (tenant_id, id) on delete cascade
);
create index if not exists learning_outcomes_tenant on inst.learning_outcomes (tenant_id, framework_id, code);
create unique index if not exists learning_outcomes_code on inst.learning_outcomes (tenant_id, framework_id, code) where framework_id is not null;

create table if not exists inst.outcome_maps (
  id         text primary key check (id ~ '^om_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null,
  outcome_id text not null,
  kind       text not null check (kind in ('item', 'outcome')),
  subject    text check (subject ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  item       text check (item ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  target     text,
  made_by    text not null,
  made_at    bigint not null,
  -- an item map names the item; an alignment names the other outcome, never itself
  check ((kind = 'item' and subject is not null and item is not null and target is null)
      or (kind = 'outcome' and target is not null and target <> outcome_id and subject is null and item is null)),
  foreign key (tenant_id, outcome_id) references inst.learning_outcomes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, target) references inst.learning_outcomes (tenant_id, id) on delete cascade
);
create index if not exists outcome_maps_outcome on inst.outcome_maps (tenant_id, outcome_id);
create index if not exists outcome_maps_target on inst.outcome_maps (tenant_id, target) where target is not null;
create unique index if not exists outcome_maps_once on inst.outcome_maps (tenant_id, outcome_id, kind, coalesce(subject, ''), coalesce(item, ''), coalesce(target, ''));

create table if not exists inst.lesson_plans (
  id           text primary key check (id ~ '^lp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  class_id     text,
  reteach_id   text,
  title        text not null check (char_length(title) between 1 and 120),
  subject      text check (subject ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  release      text not null check (release ~ '^(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})$'),
  minutes      integer not null check (minutes between 1 and 600),
  outcomes     text[] not null default '{}' check (cardinality(outcomes) <= 50),
  phases       jsonb not null default '[]' check (jsonb_typeof(phases) = 'array' and jsonb_array_length(phases) <= 20),
  pedagogy     jsonb not null check (jsonb_typeof(pedagogy) = 'object'),
  status       text not null default 'draft' check (status in ('draft', 'published')),
  ai_ref       text check (char_length(ai_ref) between 1 and 200),
  made_by      text not null,
  made_at      bigint not null,
  updated_at   bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  published_by text,
  published_at bigint,
  check ((status = 'published') = (published_by is not null) and (published_by is null) = (published_at is null)),
  check (reteach_id is null or class_id is not null),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists lesson_plans_tenant on inst.lesson_plans (tenant_id, class_id, updated_at);

-- a draft changes (its revision grows by one); it is published once, by the person who asks; then nothing changes. Who
-- made it, when, where and what AI wrote into it stay (an AI ref, once set, is never taken off).
create or replace function inst.lesson_plan_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.revision := 1;
    new.published_by := null;
    new.published_at := null;
    return new;
  end if;
  -- the owner (erasure, 006_retention.sql) may anonymise who made or published it
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.lesson_plans'::regclass) then
    return new;
  end if;
  if old.status = 'published' then
    raise exception 'a published lesson plan does not change' using errcode = '23514';
  end if;
  if new.id <> old.id or new.tenant_id <> old.tenant_id or new.made_by <> old.made_by or new.made_at <> old.made_at
     or new.class_id is distinct from old.class_id or new.reteach_id is distinct from old.reteach_id
     or (old.ai_ref is not null and new.ai_ref is distinct from old.ai_ref) then
    raise exception 'a lesson plan keeps who made it, when, where and what AI wrote into it' using errcode = '23514';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'a lesson plan''s revision grows by one' using errcode = '23514';
  end if;
  if new.status = 'published' then
    new.published_by := inst.current_person();
  else
    new.published_by := null;
    new.published_at := null;
  end if;
  return new;
end $$;
drop trigger if exists lesson_plan_guard on inst.lesson_plans;
create trigger lesson_plan_guard before insert or update on inst.lesson_plans
  for each row execute function inst.lesson_plan_guard();

-- a plan for a reteaching lesson is for that lesson's class (security definer: the planner may not read the lesson)
create or replace function inst.lesson_plan_reteach() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.reteach_id is not null and not exists (
       select 1 from inst.class_reteach r where r.id = new.reteach_id and r.tenant_id = new.tenant_id and r.class_id = new.class_id) then
    raise exception 'a plan for a reteaching lesson is for its class' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.lesson_plan_reteach() from public;
drop trigger if exists lesson_plan_reteach on inst.lesson_plans;
create trigger lesson_plan_reteach before insert on inst.lesson_plans
  for each row execute function inst.lesson_plan_reteach();

-- an AI draft (plan PD2-AI, docs/adr/060): publishing it is the person's approval, which settles the review item its
-- drafting call left in the oversight queue (owner's rights, as 018_ai_draft.sql: only the item that names this draft)
create or replace function inst.lesson_plan_ai_settle() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items
     set status = 'approved', decided_by = new.published_by, decided_at = to_timestamp(new.published_at / 1000.0)
   where tenant_id = new.tenant_id and kind = 'review' and status = 'pending' and result_ref = new.ai_ref;
  return null;
end $$;
revoke all on function inst.lesson_plan_ai_settle() from public;
drop trigger if exists lesson_plan_ai_settle on inst.lesson_plans;
create trigger lesson_plan_ai_settle after update of status on inst.lesson_plans
  for each row when (old.status = 'draft' and new.status = 'published' and new.ai_ref is not null and new.published_by is not null)
  execute function inst.lesson_plan_ai_settle();

alter table inst.outcome_frameworks enable row level security;
alter table inst.learning_outcomes enable row level security;
alter table inst.outcome_maps enable row level security;
alter table inst.lesson_plans enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.outcome_frameworks, inst.learning_outcomes, inst.outcome_maps to noema_app';
    execute 'revoke update, delete on inst.outcome_frameworks, inst.learning_outcomes, inst.outcome_maps from noema_app';
    execute 'grant select, insert on inst.lesson_plans to noema_app';
    execute 'grant update (title, subject, release, minutes, outcomes, phases, pedagogy, status, ai_ref, updated_at, revision, published_at) on inst.lesson_plans to noema_app';
    execute 'revoke delete on inst.lesson_plans from noema_app';
  end if;
end $$;
