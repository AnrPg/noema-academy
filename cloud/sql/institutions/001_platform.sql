-- noema-api / noema-worker: the platform tables of the institutions' server (docs/adr/013, 017, 029; plan F1-DSP, P0-WRK).
-- Schema `inst` in the same self-hosted Supabase database (phase 2 decision Δ2). Needs the pgmq extension (in the
-- supabase/postgres image; on the cluster it must be listed in supautils.privileged_extensions) and pg_cron (preloaded).
-- Idempotent: safe to run again. Nothing here is reachable through PostgREST (no grants to anon or authenticated).

create schema if not exists inst;
create extension if not exists pgmq;
revoke all on schema inst from public, anon, authenticated;

-- the transactional outbox: written in the same transaction as the change it reports
create table if not exists inst.outbox (
  seq          bigserial primary key,
  event_id     text not null unique,
  type         text not null,
  source       text not null,
  tenant_id    text,
  event        jsonb not null,
  created_at   timestamptz not null default now(),
  dispatched_at timestamptz,
  queued       boolean not null default false
);
create index if not exists outbox_pending on inst.outbox (seq) where dispatched_at is null;
create index if not exists outbox_retention on inst.outbox (created_at) where dispatched_at is not null;

-- each consumer's inbox: the event ids it is handling (claimed_until, a lease: a dead worker's claim is taken over
-- once it runs out) or has handled (handled_at, set only after the handler succeeded; only those are duplicates)
create table if not exists inst.inbox (
  consumer      text not null,
  event_id      text not null,
  claimed_until timestamptz,
  handled_at    timestamptz,
  created_at    timestamptz not null default now(),
  primary key (consumer, event_id)
);

-- the server's jobs (operations of kind job)
create table if not exists inst.jobs (
  id               text primary key,
  operation        text not null,
  owner            text not null,
  tenant_id        text,
  input            jsonb not null,
  state            text not null check (state in ('queued', 'running', 'done', 'failed', 'cancelled')),
  progress         real not null default 0 check (progress between 0 and 1),
  checkpoint       jsonb,
  result           jsonb,
  error            jsonb,
  attempts         integer not null default 0,
  cancel_requested boolean not null default false,
  worker           text,
  lease_until      timestamptz,
  run_after        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists jobs_runnable on inst.jobs (created_at) where state in ('queued', 'running');
create index if not exists jobs_owner on inst.jobs (owner, created_at desc);

-- retention: the inbox keeps 30 days (a redelivery comes within minutes; the outbox purge is the worker's, by setting)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('noema-inbox-retention', '17 3 * * *', $c$delete from inst.inbox where created_at < now() - interval '30 days'$c$);
  end if;
end $$;
