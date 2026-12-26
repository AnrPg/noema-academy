-- noema-api: each person's calendar feed (plan L4-ICS, docs/adr/083). One feed per person and tenant: the SHA-256 of its
-- secret token (the token itself is an HMAC the API works out again with its key and never stores), its version (a reset
-- adds one: a new address), what it holds, when a calendar app last fetched it and whether it was disconnected. A person
-- reads and keeps their own feed only (policies generated into 090_policies.sql from src/contracts/authz.ts); a calendar
-- app that fetches a feed is nobody, and is answered by inst.calendar_feed_use (security definer) alone: the live feed of
-- a token's hash, while its person is an active member and the tenant's switch `calendar` is on. The feed's contents are
-- then worked out as that person, under every table's own rules. Runs after 048 and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 002 to 048.

create table if not exists inst.calendar_feeds (
  id           text not null unique check (id ~ '^cf_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  person_id    text not null,
  version      integer not null check (version >= 1),
  token_hash   text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  kinds        text[] not null,
  created_at   bigint not null,
  updated_at   bigint not null,
  last_read_at bigint,
  revoked_at   bigint,
  primary key (tenant_id, person_id)
);

-- what a feed can hold (src/contracts/calendar.ts CALENDAR_KINDS): set on every run, so a database made before a kind was
-- added (S1-ASM's exams, S1-OFF's office hours) takes it
alter table inst.calendar_feeds drop constraint if exists calendar_feeds_kinds_check;
alter table inst.calendar_feeds add constraint calendar_feeds_kinds_check check (cardinality(kinds) between 1 and 10
  and kinds <@ array['lessons', 'syllabus', 'releases', 'assignments', 'school_calendar', 'exams', 'office_hours']::text[]);

-- nobody keeps a feed in their own name while their data in the tenant is being erased (042's inst.school_write_allowed)
drop trigger if exists calendar_feeds_erasing on inst.calendar_feeds;
create trigger calendar_feeds_erasing before insert or update on inst.calendar_feeds
  for each row execute function inst.school_write_allowed('person_id');

-- the tenant's feature switch (docs/adr/016): feature 'calendar', added to what the switches accept (every other stays)
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm', 'calendar']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

create or replace function inst.calendar_on(p_tenant text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select coalesce((select value <> 'false'::jsonb from inst.platform_settings where key = 'calendar.enabled'), true)
     and coalesce((select enabled from inst.feature_switches where tenant_id = p_tenant and feature = 'calendar'), true)
$$;

-- a calendar app's fetch: the live feed of this token hash (its person an active member, the switch on), its fetch noted
-- when it was never noted or longer ago than p_every ms (so a poll every few minutes writes at most once an hour)
create or replace function inst.calendar_feed_use(p_hash text, p_at bigint, p_every bigint) returns jsonb
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  f inst.calendar_feeds;
begin
  select c.* into f from inst.calendar_feeds c
    join inst.memberships m on m.tenant_id = c.tenant_id and m.person_id = c.person_id and m.status = 'active'
   where c.token_hash = p_hash and c.revoked_at is null and inst.calendar_on(c.tenant_id);
  if not found then return null; end if;
  if f.last_read_at is null or p_at - f.last_read_at >= p_every then
    update inst.calendar_feeds set last_read_at = p_at where id = f.id returning * into f;
  end if;
  return to_jsonb(f);
end $$;

alter table inst.calendar_feeds enable row level security;
revoke all on function inst.calendar_on(text), inst.calendar_feed_use(text, bigint, bigint) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.calendar_feeds to noema_app';
    execute 'revoke delete, truncate on inst.calendar_feeds from noema_app';
    execute 'grant execute on function inst.calendar_feed_use(text, bigint, bigint) to noema_app';
  end if;
end $$;
