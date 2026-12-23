-- noema-api: the gradebook (plan G1-BOOK, docs/adr/045): a class's categories, scale, mastery threshold and lock; a
-- tenant's own grading scales; grade entries, never changed (a correction is a new entry that replaces an earlier one).
-- The final grade is always worked out by the API from the entries, never stored. Triggers: an entry corrects an
-- entry of the same learner, class and category once; an entry dated before the class's lock needs a reason; the lock
-- never moves back. Who reads and writes comes from the generated policies (090_policies.sql). Runs after
-- 021_reports.sql and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 013.

create table if not exists inst.gradebooks (
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  class_id      text not null,
  categories    jsonb not null check (jsonb_typeof(categories) = 'array' and jsonb_array_length(categories) between 1 and 20),
  scale         text not null check (scale ~ '^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$'),
  mastery       integer not null default 8500 check (mastery between 7500 and 9500),
  locked_until  bigint,
  set_by        text not null,
  set_at        bigint not null,
  primary key (tenant_id, class_id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);

create table if not exists inst.grade_scales (
  id          text primary key check (id ~ '^gs_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  def         jsonb not null check (jsonb_typeof(def) = 'object' and def ->> 'kind' in ('bands', 'numeric')),
  created_by  text not null,
  created_at  bigint not null
);
create index if not exists grade_scales_tenant on inst.grade_scales (tenant_id, created_at);

create table if not exists inst.grade_entries (
  id             text primary key check (id ~ '^ge_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null,
  class_id       text not null,
  learner_id     text not null,
  category       text not null check (category ~ '^[a-z0-9_-]{1,40}$'),
  score          integer not null check (score between 0 and 10000),
  raw            text not null default '' check (char_length(raw) <= 40),
  outcomes       text[] not null default '{}' check (cardinality(outcomes) <= 20),
  assignment_id  text,
  taken_at       bigint not null,
  replaces       text unique references inst.grade_entries (id) on delete cascade,
  reason         text not null default '' check (char_length(reason) <= 500),
  recorded_by    text not null,
  recorded_at    bigint not null,
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists grade_entries_class on inst.grade_entries (class_id, learner_id, taken_at);

-- an entry: a correction replaces an entry of the same learner, class and category; before the lock, only with a reason
create or replace function inst.grade_entry_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare old_e inst.grade_entries; lock bigint;
begin
  if new.replaces is not null then
    select * into old_e from inst.grade_entries where id = new.replaces;
    if old_e.id is null or old_e.class_id <> new.class_id or old_e.learner_id <> new.learner_id
       or old_e.category <> new.category or old_e.tenant_id <> new.tenant_id then
      raise exception 'a correction replaces an entry of the same learner, class and category' using errcode = '23514';
    end if;
    if char_length(btrim(new.reason)) = 0 then
      raise exception 'a correction says why' using errcode = '23514';
    end if;
  end if;
  select g.locked_until into lock from inst.gradebooks g where g.tenant_id = new.tenant_id and g.class_id = new.class_id;
  if lock is not null and (new.taken_at < lock or (old_e.id is not null and old_e.taken_at < lock))
     and char_length(btrim(new.reason)) = 0 then
    raise exception 'the period is locked: say why' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.grade_entry_check() from public;
drop trigger if exists grade_entry_check on inst.grade_entries;
create trigger grade_entry_check before insert on inst.grade_entries for each row execute function inst.grade_entry_check();

-- a gradebook's lock never moves back (the owner, erasing, may change who set it). Security invoker: current_user is the
-- caller.
create or replace function inst.gradebook_lock_check() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(r.relowner) from pg_class r where r.oid = 'inst.gradebooks'::regclass) then
    return new;
  end if;
  if old.locked_until is not null and (new.locked_until is null or new.locked_until < old.locked_until) then
    raise exception 'a lock never moves back' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists gradebook_lock_check on inst.gradebooks;
create trigger gradebook_lock_check before update on inst.gradebooks for each row execute function inst.gradebook_lock_check();

alter table inst.gradebooks enable row level security;
alter table inst.grade_scales enable row level security;
alter table inst.grade_entries enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.gradebooks to noema_app';
    execute 'grant select, insert on inst.grade_scales, inst.grade_entries to noema_app';
    execute 'revoke update, delete on inst.grade_scales, inst.grade_entries from noema_app';
  end if;
end $$;
