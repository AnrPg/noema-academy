-- noema-api: notifications (plan TH1-NOT, docs/adr/033). A notification names its kind and the ids it is about; the app
-- and the e-mail say it in the person's language. Every notification reaches the app; e-mail (and, later, push) go out
-- through deliveries the worker sends, held until the person's quiet hours end (in their own time zone). The API's role
-- (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql). Idempotent: safe
-- to run again. Needs 002 to 006.

-- a person's choices: per kind, the channels besides the app; quiet hours (minutes after local midnight) and time zone;
-- the language of their e-mails
create table if not exists inst.notify_prefs (
  person_id   text primary key,
  channels    jsonb not null default '{}' check (jsonb_typeof(channels) = 'object'),
  quiet_from  smallint check (quiet_from between 0 and 1439),
  quiet_to    smallint check (quiet_to between 0 and 1439),
  time_zone   text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  locale      text not null default 'en' check (locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  updated_at  bigint not null,
  check ((quiet_from is null) = (quiet_to is null))
);

create table if not exists inst.notifications (
  id          text primary key check (id ~ '^nt_[A-Za-z0-9_-]{6,64}$'),
  person_id   text not null,
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  kind        text not null check (kind in ('share.proposed', 'share.ended', 'class.posted', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder')),
  params      jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  source      text not null check (char_length(source) between 1 and 200),
  created_by  text not null,
  created_at  bigint not null,
  read_at     bigint,
  -- one notification of a kind per person and cause: telling it again changes nothing
  unique (person_id, kind, source)
);
-- a database made before a kind was added gets the new list (the check is named by PostgreSQL); the kinds a later file
-- added (048: comm.*) stay, so that running the files again keeps the notifications they allowed
do $$
declare
  vals text[];
begin
  vals := array(select distinct x from unnest(array(
            select m[1] from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
             where c.conrelid = 'inst.notifications'::regclass and c.conname = 'notifications_kind_check') || array['share.proposed', 'share.ended', 'class.posted', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder']::text[]) as x);
  execute 'alter table inst.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table inst.notifications add constraint notifications_kind_check check (kind in (%s))',
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;
create index if not exists notifications_person on inst.notifications (person_id, created_at desc);

create table if not exists inst.notification_deliveries (
  notification_id text not null references inst.notifications (id) on delete cascade,
  channel     text not null check (channel in ('email', 'push')),
  person_id   text not null,
  due_at      bigint not null,
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts    integer not null default 0,
  claimed_at  bigint,
  sent_at     bigint,
  last_error  text check (char_length(last_error) <= 200),
  primary key (notification_id, channel)
);
create index if not exists notification_deliveries_due on inst.notification_deliveries (status, due_at);

-- when a delivery may go: now, or the end of the person's quiet hours (PostgreSQL knows the time zones' changes of the
-- clocks; the same rule as quietEnd in src/contracts/notify.ts)
create or replace function inst.quiet_end(p_now bigint, p_from smallint, p_to smallint, p_tz text) returns bigint
language plpgsql stable set search_path = pg_catalog as $$
declare
  t timestamp;  -- local wall time
  m integer;
  d date;
begin
  if p_from is null or p_to is null or p_from = p_to then return p_now; end if;
  t := to_timestamp(p_now / 1000.0) at time zone p_tz;
  m := extract(hour from t)::integer * 60 + extract(minute from t)::integer;
  if p_from < p_to then
    if m < p_from or m >= p_to then return p_now; end if;
    d := t::date;
  else
    if m < p_from and m >= p_to then return p_now; end if;
    d := case when m >= p_from then t::date + 1 else t::date end;
  end if;
  return (extract(epoch from ((d + make_interval(mins => p_to)) at time zone p_tz)) * 1000)::bigint;
end $$;

-- a notification goes only to a member of its tenant (whoever tells them is one too: the policies), and once per
-- person, kind and cause; one to someone who is not (any more) a member, or told already, is dropped without a word, so
-- telling never fails the teller's own change. Security definer: the teller may read neither the recipient's membership
-- nor their notifications (and so cannot use ON CONFLICT, which needs to read the row it meets).
create or replace function inst.notification_recipient() returns trigger
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if not exists (select 1 from inst.memberships m
                  where m.tenant_id = new.tenant_id and m.person_id = new.person_id and m.status = 'active') then
    return null;
  end if;
  -- two tellers of the same thing at once: one waits for the other, then finds it told
  perform pg_advisory_xact_lock(hashtextextended('inst.notifications:' || new.person_id || ':' || new.kind || ':' || new.source, 0));
  if exists (select 1 from inst.notifications n
              where n.person_id = new.person_id and n.kind = new.kind and n.source = new.source) then
    return null;
  end if;
  return new;
end $$;
revoke all on function inst.notification_recipient() from public;
drop trigger if exists notifications_recipient on inst.notifications;
create trigger notifications_recipient before insert on inst.notifications for each row
  execute function inst.notification_recipient();

-- a notification gets its deliveries from the person's own choices, which the one who tells them cannot read (security
-- definer)
create or replace function inst.notification_plan() returns trigger
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  p inst.notify_prefs%rowtype;
  chans jsonb;
  c text;
begin
  select * into p from inst.notify_prefs where person_id = new.person_id;
  chans := coalesce(p.channels -> new.kind,
                    case when new.kind in ('share.proposed', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder') then '["email"]'::jsonb else '[]'::jsonb end);
  for c in select jsonb_array_elements_text(chans) loop
    if c in ('email', 'push') then
      insert into inst.notification_deliveries (notification_id, channel, person_id, due_at)
      values (new.id, c, new.person_id,
              inst.quiet_end(new.created_at, p.quiet_from, p.quiet_to, coalesce(p.time_zone, 'UTC')))
      on conflict do nothing;
    end if;
  end loop;
  return new;
end $$;
revoke all on function inst.notification_plan() from public;
drop trigger if exists notifications_plan on inst.notifications;
create trigger notifications_plan after insert on inst.notifications for each row execute function inst.notification_plan();

-- the worker: claim the deliveries that are due (and those a worker that stopped left half way), with what the e-mail
-- needs: the kind, its ids, the person's language and address (auth.users, when Supabase Auth is there). The worker's
-- functions read and change every person's deliveries, so they refuse inside a person's unit of work (the API names
-- the person in every transaction; the worker never does). A delivery that comes due (or is retried) inside the
-- person's quiet hours as they are now waits for their end.
create or replace function inst.claim_deliveries(p_now bigint, p_limit integer)
returns table (notification_id text, channel text, person_id text, tenant_id text, kind text, params jsonb,
               attempts integer, locale text, email text)
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  has_auth boolean := to_regclass('auth.users') is not null;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  update inst.notification_deliveries d
     set due_at = q.until, status = 'pending', claimed_at = null
    from (select d2.notification_id, d2.channel,
                 inst.quiet_end(p_now, p.quiet_from, p.quiet_to, p.time_zone) as until
            from inst.notification_deliveries d2 join inst.notify_prefs p on p.person_id = d2.person_id
           where ((d2.status = 'pending' and d2.due_at <= p_now) or (d2.status = 'sending' and d2.claimed_at < p_now - 600000))
             and p.quiet_from is not null) q
   where d.notification_id = q.notification_id and d.channel = q.channel and q.until > p_now;
  return query
  with due as (
    select d.notification_id, d.channel from inst.notification_deliveries d
     where (d.status = 'pending' and d.due_at <= p_now) or (d.status = 'sending' and d.claimed_at < p_now - 600000)
     order by d.due_at
     limit greatest(1, least(p_limit, 100))
     for update skip locked
  ), claimed as (
    update inst.notification_deliveries d set status = 'sending', claimed_at = p_now, attempts = d.attempts + 1
      from due where d.notification_id = due.notification_id and d.channel = due.channel
    returning d.notification_id, d.channel, d.person_id, d.attempts
  )
  select c.notification_id, c.channel, c.person_id, n.tenant_id, n.kind, n.params, c.attempts,
         coalesce(p.locale, 'en'),
         case when has_auth and c.channel = 'email' then inst.person_email(c.person_id) end
    from claimed c join inst.notifications n on n.id = c.notification_id
    left join inst.notify_prefs p on p.person_id = c.person_id;
end $$;

create or replace function inst.person_email(p_person text) returns text
language plpgsql stable security definer set search_path = pg_catalog as $$
declare v text;
begin
  if to_regclass('auth.users') is null then return null; end if;
  execute 'select email from auth.users where id::text = $1' into v using p_person;
  return v;
end $$;
revoke all on function inst.person_email(text) from public;

-- the worker: what became of a delivery (sent, skipped, failed for good, or tried again at p_retry). p_attempt, the try
-- the worker claimed, names its claim: once a stopped worker's claim is taken over, its late word changes nothing.
drop function if exists inst.finish_delivery(text, text, text, bigint, bigint, text);
create or replace function inst.finish_delivery(p_notification text, p_channel text, p_attempt integer, p_status text,
                                                p_at bigint, p_retry bigint, p_error text) returns boolean
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  if p_status not in ('sent', 'skipped', 'failed', 'pending') then raise exception 'unknown status %', p_status; end if;
  update inst.notification_deliveries
     set status = p_status,
         sent_at = case when p_status = 'sent' then p_at end,
         due_at = case when p_status = 'pending' then coalesce(p_retry, p_at) else due_at end,
         claimed_at = null,
         last_error = left(p_error, 200)
   where notification_id = p_notification and channel = p_channel and status = 'sending' and attempts = p_attempt;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function inst.claim_deliveries(bigint, integer) from public;
revoke all on function inst.finish_delivery(text, text, integer, text, bigint, bigint, text) from public;

alter table inst.notify_prefs enable row level security;
alter table inst.notifications enable row level security;
alter table inst.notification_deliveries enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.notify_prefs to noema_app';
    execute 'revoke update on inst.notify_prefs from noema_app';
    execute 'grant update (channels, quiet_from, quiet_to, time_zone, locale, updated_at) on inst.notify_prefs to noema_app';
    execute 'grant select, insert on inst.notifications to noema_app';
    execute 'revoke update on inst.notifications from noema_app';
    -- a person marks theirs read; nothing else changes
    execute 'grant update (read_at) on inst.notifications to noema_app';
    execute 'grant select on inst.notification_deliveries to noema_app';
    execute 'grant execute on function inst.claim_deliveries(bigint, integer), inst.finish_delivery(text, text, integer, text, bigint, bigint, text), inst.quiet_end(bigint, smallint, smallint, text) to noema_app';
  end if;
end $$;
