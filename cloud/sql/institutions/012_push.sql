-- noema-api / noema-worker: Web Push subscriptions (plan TH1-NOT, docs/adr/033). Each of a person's devices gives the
-- app a push subscription: the browser's push service endpoint and the device's keys. A person reads, adds and removes
-- only their own; the worker reads them to send (security definer, never inside a person's unit of work) and drops one
-- the push service says is gone. A subscription belongs to the person, not to a tenant. Idempotent: safe to run again.
-- Needs 002 and 010.

create table if not exists inst.push_subscriptions (
  endpoint   text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  person_id  text not null,
  p256dh     text not null check (p256dh ~ '^[A-Za-z0-9_-]{86,88}={0,2}$'),
  auth       text not null check (auth ~ '^[A-Za-z0-9_-]{21,24}={0,2}$'),
  created_at bigint not null
);
create index if not exists push_subscriptions_person on inst.push_subscriptions (person_id, created_at desc);

-- a device subscribes for the person asking: the endpoint is the device's, so whoever had it before (another account on
-- the same browser) loses it; a person keeps their newest p_max devices
create or replace function inst.add_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_at bigint, p_max integer)
returns boolean
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  me text := inst.current_person();
begin
  if me is null then raise exception 'a person''s function' using errcode = '42501'; end if;
  -- one registration of a person at a time, so two at once cannot both stay under the limit
  perform pg_advisory_xact_lock(hashtextextended('inst.push_subscriptions:' || me, 0));
  insert into inst.push_subscriptions as s (endpoint, person_id, p256dh, auth, created_at)
       values (p_endpoint, me, p_p256dh, p_auth, p_at)
  on conflict (endpoint) do update
       set person_id = excluded.person_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at;
  delete from inst.push_subscriptions s
   where s.person_id = me
     and s.endpoint not in (select x.endpoint from inst.push_subscriptions x where x.person_id = me
                             order by x.created_at desc, x.endpoint limit greatest(1, p_max));
  return true;
end $$;

-- the worker: a person's devices, and dropping one the push service says is gone (404, 410)
create or replace function inst.push_targets(p_person text)
returns table (endpoint text, p256dh text, auth text)
language plpgsql stable security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query select s.endpoint, s.p256dh, s.auth from inst.push_subscriptions s where s.person_id = p_person
                order by s.created_at desc;
end $$;
create or replace function inst.drop_push_subscription(p_endpoint text) returns boolean
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  delete from inst.push_subscriptions where endpoint = p_endpoint;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function inst.add_push_subscription(text, text, text, bigint, integer) from public;
revoke all on function inst.push_targets(text) from public;
revoke all on function inst.drop_push_subscription(text) from public;

alter table inst.push_subscriptions enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, delete on inst.push_subscriptions to noema_app';
    execute 'grant execute on function inst.add_push_subscription(text, text, text, bigint, integer), inst.push_targets(text), inst.drop_push_subscription(text) to noema_app';
  end if;
end $$;
