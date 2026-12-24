-- noema-api: the pedagogy catalogue (plan PD1-CAT, docs/adr/055). Platform-wide reference data, no tenant: the releases
-- of the catalogue (immutable: a version is written once, never updated or deleted) and the corrections people propose
-- (they change nothing; a person approves one into the next release). Like inst.jobs and inst.outbox these are platform
-- tables without row-level security: the API reads and writes them only through src/adapters/postgres/pedagogy.ts, and
-- the operations decide who may (reading: signed-in persons; importing: platform operators; proposing: signed-in persons,
-- who read back only their own proposals). Runs after 001 (any order among 002–026) and before or after 090_policies.sql.
-- Idempotent: safe to run again.

create table if not exists inst.pedagogy_releases (
  version      text primary key check (version ~ '^(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})$'),
  hash         text not null check (hash ~ '^[0-9a-f]{64}$'),
  body         jsonb not null,
  counts       jsonb not null,
  imported_at  bigint not null,
  imported_by  text not null check (char_length(imported_by) between 1 and 200)
);

create table if not exists inst.pedagogy_corrections (
  id           text primary key check (id ~ '^pc_[A-Za-z0-9_-]{6,64}$'),
  release      text not null references inst.pedagogy_releases (version),
  target       text not null check (target in ('axis', 'term', 'template', 'dimension')),
  target_id    text not null check (target_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  field        text not null check (field ~ '^[a-z_]{1,40}$'),
  proposed     text not null check (char_length(proposed) between 1 and 2000),
  reason       text not null check (char_length(reason) between 1 and 2000),
  lang         text check (lang in ('en', 'el', 'ru', 'de', 'fr')),
  proposed_by  text not null check (char_length(proposed_by) between 1 and 200),
  proposed_at  bigint not null,
  status       text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected'))
);
-- who approved or rejected a proposal, and when (S2-26: an import carries the decisions of its corrections)
alter table inst.pedagogy_corrections add column if not exists decided_by text check (decided_by is null or char_length(decided_by) between 1 and 200);
alter table inst.pedagogy_corrections add column if not exists decided_at bigint;
create index if not exists pedagogy_corrections_by on inst.pedagogy_corrections (proposed_by, proposed_at desc);
create index if not exists pedagogy_corrections_status on inst.pedagogy_corrections (status, proposed_at desc);

-- a release never changes: no update, no delete, whoever asks
create or replace function inst.pedagogy_release_frozen() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  raise exception 'a pedagogy catalogue release never changes' using errcode = '23514';
end $$;
drop trigger if exists pedagogy_release_frozen on inst.pedagogy_releases;
create trigger pedagogy_release_frozen before update or delete on inst.pedagogy_releases
  for each row execute function inst.pedagogy_release_frozen();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant usage on schema inst to noema_app';
    execute 'grant select, insert on inst.pedagogy_releases, inst.pedagogy_corrections to noema_app';
    -- a proposal's status moves only when a person approves or rejects it (pedagogy.import_release carries the
    -- decisions); nothing is deleted here
    execute 'grant update (status, decided_by, decided_at) on inst.pedagogy_corrections to noema_app';
    execute 'revoke delete on inst.pedagogy_releases, inst.pedagogy_corrections from noema_app';
  end if;
end $$;
