-- noema-api: learning outcomes and lesson plans (plan PD2-PLAN, docs/adr/060). A tenant's outcomes (defined one by one
-- or imported as a framework, once per name and version), their maps to items and to other outcomes, never changed; and
-- its lesson plans: phases, minutes, outcomes and the pedagogy per axis (catalogue terms, docs/adr/055). A plan changes
-- only while it is a draft; it is published once (the trigger names who published it) and then never changes. Who reads
-- and writes comes from the generated policies (090_policies.sql). Runs after 032 and before 090_policies.sql.
-- An AI draft is settled in the oversight queue by its publishing (PD2-AI, docs/adr/061).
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

-- whether a manager rejected its AI review (038_phase3_r1.sql sets it, as the owner)
alter table inst.lesson_plans add column if not exists ai_rejected boolean not null default false;

-- a draft changes (its revision grows by one); it is published once, by the person who asks, at the database's time, or
-- discarded; then nothing changes. Who made it, when, where and what AI wrote into it stay (an AI ref, once set, is
-- never taken off; only its own ref is ever set); whether a manager rejected it is the oversight queue's to say.
create or replace function inst.lesson_plan_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.revision := 1;
    new.published_by := null;
    new.published_at := null;
    new.ai_rejected := false;
    new.archived_at := null;
    return new;
  end if;
  -- the owner (erasure, 006_retention.sql; the oversight queue's rejection below) may anonymise or mark it
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.lesson_plans'::regclass) then
    return new;
  end if;
  -- archiving or unarchiving a draft or a published plan (041_plan_archive.sql, phase-3 review S3-05) changes nothing else
  if new.archived_at is distinct from old.archived_at then
    if old.status not in ('draft', 'published') or (to_jsonb(new) - 'archived_at') <> (to_jsonb(old) - 'archived_at') then
      raise exception 'archiving a lesson plan changes nothing else, and a discarded plan is not archived' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.status <> 'draft' then
    raise exception 'a published or discarded lesson plan does not change' using errcode = '23514';
  end if;
  if old.archived_at is not null then
    raise exception 'an archived lesson plan does not change: unarchive it first' using errcode = '23514';
  end if;
  if new.id <> old.id or new.tenant_id <> old.tenant_id or new.made_by <> old.made_by or new.made_at <> old.made_at
     or new.class_id is distinct from old.class_id or new.reteach_id is distinct from old.reteach_id
     or (old.ai_ref is not null and new.ai_ref is distinct from old.ai_ref) or new.ai_rejected is distinct from old.ai_rejected then
    raise exception 'a lesson plan keeps who made it, when, where and what AI wrote into it' using errcode = '23514';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'a lesson plan''s revision grows by one' using errcode = '23514';
  end if;
  if new.status = 'published' then
    if old.ai_rejected then
      raise exception 'a manager rejected this AI draft: it is not published' using errcode = '23514', constraint = 'ai_draft_rejected';
    end if;
    new.published_by := inst.current_person();
    new.published_at := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    new.updated_at := new.published_at;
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

-- the operations whose review item names a lesson plan by its own ref: an agent's drafting, making or changing a plan
-- (docs/adr/061, phase-3 review S1R2-08), an agent's copy of a plan too (phase-3 review S3-05)
create or replace function inst.plan_review_operations() returns text[]
  language sql immutable set search_path = inst, pg_temp as $$
  select array['plan.draft_with_ai', 'plan.create_lesson_plan', 'plan.update_lesson_plan', 'plan.set_pedagogy',
               'plan.apply_template', 'plan.declare_variant', 'plan.duplicate_lesson_plan'];
$$;

-- publishing an AI draft is the person's approval, discarding it their rejection: either settles the review items the
-- agent's calls for its maker left under the draft's own ref, those only (owner's rights: the item may be another
-- person's to read; one another member wrote naming the ref decides nothing: S1R2-02)
create or replace function inst.lesson_plan_ai_settle() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items o
     set status = case when new.status = 'published' then 'approved' else 'rejected' end,
         decided_by = inst.current_person(), decided_at = clock_timestamp()
   where o.tenant_id = new.tenant_id and o.kind = 'review' and o.operation = any (inst.plan_review_operations())
     and o.status = 'pending' and o.result_ref = new.ai_ref and o.requested_by = new.made_by;
  return null;
end $$;
revoke all on function inst.lesson_plan_ai_settle() from public;
drop trigger if exists lesson_plan_ai_settle on inst.lesson_plans;
create trigger lesson_plan_ai_settle after update of status on inst.lesson_plans
  for each row when (old.status = 'draft' and new.status in ('published', 'discarded') and new.ai_ref is not null)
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
