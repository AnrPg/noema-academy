-- noema-api / noema-worker: webhooks (plan P0-HOOK, docs/adr/034; Standard Webhooks). A tenant's managers subscribe an
-- endpoint to kinds of the tenant's events; the worker turns each event into one delivery per subscription that wants
-- it, sends it signed, tries again on its schedule, and sends it again on request (a replay: a new delivery, the same
-- webhook-id). The signing secret is kept for the worker alone: the API's role may write it, never read it. The API's
-- role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql).
-- Idempotent: safe to run again. Needs 002 to 006.

create table if not exists inst.webhook_subscriptions (
  id              text primary key check (id ~ '^wh_[A-Za-z0-9_-]{6,64}$'),
  tenant_id       text not null references inst.tenants (id) on delete cascade,
  url             text not null check (url ~ '^https://' and char_length(url) <= 2000),
  events          text[] not null check (cardinality(events) between 1 and 300),
  description     text not null default '' check (char_length(description) <= 200),
  secret          text not null check (secret ~ '^whsec_[A-Za-z0-9+/=]{32,88}$'),
  status          text not null default 'active' check (status in ('active', 'disabled')),
  created_by      text not null,
  created_at      bigint not null,
  disabled_at     bigint,
  disabled_reason text check (disabled_reason in ('unsubscribed', 'gone')),
  unique (tenant_id, id)
);
create index if not exists webhook_subscriptions_tenant on inst.webhook_subscriptions (tenant_id, created_at desc);

create table if not exists inst.webhook_deliveries (
  id              text primary key check (id ~ '^wd_[A-Za-z0-9_-]{6,80}$'),
  subscription_id text not null,
  tenant_id       text not null,
  event_id        text not null,
  event_type      text not null,
  body            text not null,
  replay          boolean not null default false,
  status          text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts        integer not null default 0,
  due_at          bigint not null,
  claimed_at      bigint,
  sent_at         bigint,
  last_status     integer,
  last_error      text check (char_length(last_error) <= 200),
  created_at      bigint not null,
  -- a delivery belongs to a subscription of its own tenant
  foreign key (tenant_id, subscription_id) references inst.webhook_subscriptions (tenant_id, id) on delete cascade
);
-- an event goes to a subscription once (a replay is another delivery)
create unique index if not exists webhook_deliveries_once on inst.webhook_deliveries (subscription_id, event_id) where not replay;
create index if not exists webhook_deliveries_due on inst.webhook_deliveries (status, due_at);
create index if not exists webhook_deliveries_sub on inst.webhook_deliveries (subscription_id, created_at desc);

-- the worker's functions read every tenant's subscriptions (their secrets too), so they refuse inside a person's unit of
-- work (the API names the person in every transaction; the worker never does)
create or replace function inst.webhook_worker_only() returns void
language plpgsql stable set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
end $$;

-- the worker: one delivery of an event per active subscription of its tenant that wants its kind
create or replace function inst.webhook_fanout(p_event jsonb, p_body text, p_now bigint) returns integer
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  n integer;
  t text := p_event ->> 'type';
  name text := array_to_string((string_to_array(p_event ->> 'type', '.'))[3:cardinality(string_to_array(p_event ->> 'type', '.')) - 1], '.');
begin
  perform inst.webhook_worker_only();
  if p_event ->> 'tenantid' is null then return 0; end if;
  -- an erasure under way of someone the body names: nothing leaves (the saga then deletes what was sent naming them)
  if exists (select 1 from inst.erasure_requests r
              where r.tenant_id = p_event ->> 'tenantid' and r.status in ('requested', 'running')
                and position(to_jsonb(r.subject_id)::text in p_body) > 0) then
    return 0;
  end if;
  insert into inst.webhook_deliveries (id, subscription_id, tenant_id, event_id, event_type, body, due_at, created_at)
  select 'wd_' || substr(encode(sha256(convert_to(s.id || ':' || (p_event ->> 'id'), 'UTF8')), 'hex'), 1, 32), s.id, s.tenant_id, p_event ->> 'id', t, p_body, p_now, p_now
    from inst.webhook_subscriptions s
   where s.tenant_id = p_event ->> 'tenantid' and s.status = 'active' and name = any (s.events)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- the worker: claim what is due (and what a stopped worker left claimed for 10 minutes), with the address and secret;
-- what waits for a stopped subscription is cancelled
create or replace function inst.claim_webhooks(p_now bigint, p_limit integer)
returns table (id text, subscription_id text, url text, secret text, event_id text, body text, attempts integer)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  perform inst.webhook_worker_only();
  update inst.webhook_deliveries d set status = 'cancelled', claimed_at = null
    from inst.webhook_subscriptions s
   where s.id = d.subscription_id and s.status = 'disabled' and d.status in ('pending', 'sending');
  return query
  with due as (
    select d.id from inst.webhook_deliveries d
     where (d.status = 'pending' and d.due_at <= p_now) or (d.status = 'sending' and d.claimed_at < p_now - 600000)
     order by d.due_at
     limit greatest(1, least(p_limit, 100))
     for update skip locked
  ), claimed as (
    update inst.webhook_deliveries d set status = 'sending', claimed_at = p_now, attempts = d.attempts + 1
      from due where d.id = due.id
    returning d.id, d.subscription_id, d.event_id, d.body, d.attempts
  )
  select c.id, c.subscription_id, s.url, s.secret, c.event_id, c.body, c.attempts
    from claimed c join inst.webhook_subscriptions s on s.id = c.subscription_id;
end $$;

-- the worker: what became of a try (sent, failed for good, or tried again at p_retry). p_attempt names the claim: once
-- a stopped worker's claim is taken over, its late word changes nothing. p_gone: the endpoint answered 410, the
-- subscription stops (Standard Webhooks).
create or replace function inst.finish_webhook(p_id text, p_attempt integer, p_status text, p_at bigint, p_retry bigint,
                                               p_http integer, p_error text, p_gone boolean) returns boolean
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  n integer;
  sub text;
begin
  perform inst.webhook_worker_only();
  if p_status not in ('sent', 'failed', 'pending') then raise exception 'unknown status %', p_status; end if;
  update inst.webhook_deliveries
     set status = p_status,
         sent_at = case when p_status = 'sent' then p_at end,
         due_at = case when p_status = 'pending' then coalesce(p_retry, p_at) else due_at end,
         claimed_at = null,
         last_status = p_http,
         last_error = left(p_error, 200)
   where id = p_id and status = 'sending' and attempts = p_attempt
  returning subscription_id into sub;
  get diagnostics n = row_count;
  if n = 1 and p_gone then
    update inst.webhook_subscriptions set status = 'disabled', disabled_at = p_at, disabled_reason = 'gone'
     where id = sub and status = 'active';
  end if;
  return n = 1;
end $$;
revoke all on function inst.webhook_worker_only() from public;
revoke all on function inst.webhook_fanout(jsonb, text, bigint) from public;
revoke all on function inst.claim_webhooks(bigint, integer) from public;
revoke all on function inst.finish_webhook(text, integer, text, bigint, bigint, integer, text, boolean) from public;

alter table inst.webhook_subscriptions enable row level security;
alter table inst.webhook_deliveries enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- the secret is written once, never read back
    execute 'revoke select, update on inst.webhook_subscriptions from noema_app';
    execute 'grant insert on inst.webhook_subscriptions to noema_app';
    execute 'grant select (id, tenant_id, url, events, description, status, created_by, created_at, disabled_at, disabled_reason) on inst.webhook_subscriptions to noema_app';
    execute 'grant update (status, disabled_at, disabled_reason) on inst.webhook_subscriptions to noema_app';
    execute 'grant select, insert on inst.webhook_deliveries to noema_app';
    execute 'grant execute on function inst.webhook_worker_only(), inst.webhook_fanout(jsonb, text, bigint), inst.claim_webhooks(bigint, integer), inst.finish_webhook(text, integer, text, bigint, bigint, integer, text, boolean) to noema_app';
  end if;
  -- the worker's queue of the events webhooks may want (pgmq.create needs the owner: created here, not by the worker)
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    perform pgmq.create('integrations_webhooks');
  end if;
end $$;
