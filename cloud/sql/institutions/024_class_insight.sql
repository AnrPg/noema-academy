-- noema-api: the class picture (plan LX-CLASS part 1, docs/adr/047). The picture itself (what the class knows, where it
-- gets stuck, who needs help, the wrong answers and misconceptions it picks) is worked out by the API every time from
-- inst.shared_events (009_share.sql) and never stored; this file keeps only the reteaching lessons a class's teachers
-- plan, never changed. Trigger: each learner of a plan is enrolled in its class as a learner when it is made. Who reads
-- and writes comes from the generated policies (090_policies.sql). Runs after 023 and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 002 to 009.

create table if not exists inst.class_reteach (
  id            text primary key check (id ~ '^rt_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  class_id      text not null,
  title         text not null check (char_length(title) between 1 and 120),
  subject       text check (subject ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  item          text check (item ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  choice        text check (char_length(choice) between 1 and 100),
  misconception text check (char_length(misconception) between 1 and 120),
  failure       text check (failure ~ '^[a-z][a-z0-9_]{0,63}$'),
  learners      text[] not null default '{}' check (cardinality(learners) <= 200),
  planned_for   bigint,
  made_by       text not null,
  made_at       bigint not null,
  -- a plan names what it teaches again
  check (subject is not null or item is not null or misconception is not null or failure is not null),
  -- a wrong answer is an item's
  check (choice is null or item is not null),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists class_reteach_class on inst.class_reteach (tenant_id, class_id, made_at);

-- a plan's learners are the class's learners (security definer: the check reads enrolments the planner may not see)
create or replace function inst.class_reteach_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if exists (select 1 from unnest(new.learners) as l(person_id)
              where not exists (select 1 from inst.enrolments e
                                 where e.tenant_id = new.tenant_id and e.class_id = new.class_id and e.person_id = l.person_id
                                   and e.role = 'learner' and (e.until_ms is null or e.until_ms > new.made_at))) then
    raise exception 'a plan is for the class''s learners' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.class_reteach_check() from public;
drop trigger if exists class_reteach_check on inst.class_reteach;
create trigger class_reteach_check before insert on inst.class_reteach for each row execute function inst.class_reteach_check();

alter table inst.class_reteach enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.class_reteach to noema_app';
    execute 'revoke update, delete on inst.class_reteach from noema_app';
  end if;
end $$;
