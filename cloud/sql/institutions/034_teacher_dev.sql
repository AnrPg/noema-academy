-- noema-api: teacher development (plans TD0-BASE and LX-TDX, docs/adr/062, 063). A teacher's rehearsals and their
-- simulations (one run of a scenario: its version, a seed and the teacher's actions; the state is folded again from
-- them, never stored), and the tenant's switch (setting tdev.enabled: off hides teacher development, the data stays).
-- A rehearsal or a run is its teacher's alone: no manager, no head teacher reads it (the generated policies,
-- 090_policies.sql). Nothing is deleted but by erasure (006_retention.sql). Runs after 032 and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 002.

create table if not exists inst.tdev_switches (
  tenant_id text primary key references inst.tenants (id) on delete cascade,
  enabled   boolean not null,
  set_by    text not null,
  set_at    bigint not null
);

create table if not exists inst.tdev_rehearsals (
  id         text primary key check (id ~ '^rh_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  person_id  text not null,
  title      text not null check (char_length(title) between 1 and 120),
  terms      text[] not null default '{}' check (cardinality(terms) <= 20),
  scenarios  text[] not null check (cardinality(scenarios) between 1 and 4),
  seed       bigint not null check (seed between 0 and 4294967295),
  created_at bigint not null,
  unique (tenant_id, id)
);
create index if not exists tdev_rehearsals_person on inst.tdev_rehearsals (tenant_id, person_id, created_at);

create table if not exists inst.tdev_simulations (
  id               text primary key check (id ~ '^sim_[A-Za-z0-9_-]{6,64}$'),
  tenant_id        text not null references inst.tenants (id) on delete cascade,
  person_id        text not null,
  rehearsal_id     text,
  scenario_id      text not null check (scenario_id ~ '^[a-z][a-z0-9-]{2,60}$'),
  scenario_version text not null check (scenario_version ~ '^\d+\.\d+\.\d+$'),
  engine           text not null check (engine in ('dialogue@1', 'diagnosis@1')),
  seed             bigint not null check (seed between 0 and 4294967295),
  actions          text[] not null default '{}' check (cardinality(actions) <= 40),
  status           text not null check (status in ('running', 'completed')),
  result           jsonb,
  started_at       bigint not null,
  updated_at       bigint not null,
  completed_at     bigint,
  revision         integer not null check (revision >= 1),
  check ((status = 'completed') = (result is not null and completed_at is not null)),
  foreign key (tenant_id, rehearsal_id) references inst.tdev_rehearsals (tenant_id, id) on delete cascade
);
create index if not exists tdev_simulations_person on inst.tdev_simulations (tenant_id, person_id, started_at);

-- a run keeps its teacher, scenario, engine and seed; it only grows (actions appended) and ends once; its revision
-- moves on by one with every save
create or replace function inst.tdev_simulation_forward() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if new.person_id <> old.person_id or new.tenant_id <> old.tenant_id or new.scenario_id <> old.scenario_id
     or new.scenario_version <> old.scenario_version or new.engine <> old.engine or new.seed <> old.seed
     or new.rehearsal_id is distinct from old.rehearsal_id or new.started_at <> old.started_at then
    raise exception 'a run keeps its teacher, scenario and seed' using errcode = '23514';
  end if;
  if old.status = 'completed' then
    raise exception 'a finished run does not change' using errcode = '23514';
  end if;
  if cardinality(new.actions) < cardinality(old.actions) or new.actions[1:cardinality(old.actions)] <> old.actions then
    raise exception 'a run only grows' using errcode = '23514';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'a save moves the revision on by one' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tdev_simulation_forward() from public;
drop trigger if exists tdev_simulation_forward on inst.tdev_simulations;
create trigger tdev_simulation_forward before update on inst.tdev_simulations for each row execute function inst.tdev_simulation_forward();

alter table inst.tdev_switches enable row level security;
alter table inst.tdev_rehearsals enable row level security;
alter table inst.tdev_simulations enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.tdev_switches to noema_app';
    execute 'grant select, insert on inst.tdev_rehearsals to noema_app';
    execute 'revoke update, delete on inst.tdev_rehearsals from noema_app';
    execute 'grant select, insert, update on inst.tdev_simulations to noema_app';
    execute 'revoke delete on inst.tdev_simulations, inst.tdev_switches from noema_app';
  end if;
end $$;
