-- noema-api: single sign-on for a school's accounts, children's sign-in without a password, and roster import with
-- sources that keep in sync (plan S1-SSO, docs/adr/079). SSO connections (Google, Microsoft, SAML 2.0, OIDC) and the
-- e-mail domains a tenant proved it owns, SCIM tokens (kept as their SHA-256), classes' sign-in pages and children's cards
-- (a picture code and a QR secret, rotated by a reset, locked after wrong tries), roster sources with their runs
-- (preview → apply) and planned changes, the ExternalIdMap, and enrolments a roster makes (no invitation). The API's role
-- (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts). Callers who are nobody yet (an e-mail to route, a SCIM bearer, a child at a class's page) are
-- answered by the security-definer functions below and nothing else. Runs after 042 and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 002 to 042.

-- ── SSO connections and their verified domains ──────────────────────────────────────────────────────────────────────
create table if not exists inst.sso_connections (
  id           text primary key check (id ~ '^sso_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  kind         text not null check (kind in ('google', 'microsoft', 'saml', 'oidc')),
  name         text not null check (char_length(name) between 1 and 120),
  status       text not null check (status in ('active', 'disabled')),
  -- [{domain, token, verifiedAt}]
  domains      jsonb not null default '[]'::jsonb check (jsonb_typeof(domains) = 'array' and jsonb_array_length(domains) <= 20),
  -- the provider's settings (kind-specific; an OIDC client secret only sealed: docs/adr/079)
  settings     jsonb not null check (settings ->> 'kind' = kind),
  default_role text not null check (default_role in ('learner', 'teacher', 'staff')),
  last_test    jsonb,
  created_at   bigint not null,
  updated_by   text not null,
  updated_at   bigint not null,
  revision     integer not null default 1 check (revision >= 1),
  unique (tenant_id, id)
);
create index if not exists sso_connections_tenant on inst.sso_connections (tenant_id, created_at);

-- a verified domain routes to one connection of all tenants
create table if not exists inst.sso_domains (
  domain        text primary key check (domain ~ '^[a-z0-9.-]{4,253}$'),
  tenant_id     text not null,
  connection_id text not null,
  foreign key (tenant_id, connection_id) references inst.sso_connections (tenant_id, id) on delete cascade
);
create index if not exists sso_domains_connection on inst.sso_domains (connection_id);

create table if not exists inst.scim_tokens (
  id            text primary key check (id ~ '^scim_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  connection_id text not null,
  hash          text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  prefix        text not null check (char_length(prefix) between 4 and 16),
  created_by    text not null,
  created_at    bigint not null,
  last_used_at  bigint,
  revoked_at    bigint,
  foreign key (tenant_id, connection_id) references inst.sso_connections (tenant_id, id) on delete cascade
);
create index if not exists scim_tokens_connection on inst.scim_tokens (tenant_id, connection_id, created_at desc);

-- ── children's sign-in ──────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.class_sign_ins (
  tenant_id    text not null,
  class_id     text not null,
  code         text not null unique check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  created_by   text not null,
  created_at   bigint not null,
  failures     integer not null default 0 check (failures >= 0),
  window_start bigint not null,
  paused_until bigint,
  primary key (tenant_id, class_id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);

create table if not exists inst.child_credentials (
  tenant_id      text not null,
  class_id       text not null,
  person_id      text not null,
  card_name      text not null check (char_length(card_name) between 1 and 40),
  pictures       smallint[] not null check (cardinality(pictures) between 3 and 6 and 0 <= all (pictures) and 15 >= all (pictures)),
  qr_secret      text not null unique check (qr_secret ~ '^[A-Za-z0-9_-]{22}$'),
  version        integer not null default 1 check (version >= 1),
  status         text not null default 'active' check (status in ('active', 'revoked')),
  issued_by      text not null,
  issued_at      bigint not null,
  failures       integer not null default 0 check (failures >= 0),
  locked_until   bigint,
  last_sign_in_at bigint,
  primary key (tenant_id, class_id, person_id),
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);

-- one client's own wrong tries on a class's page (person_id null) and on one card (phase-4 review S1-19): `client` is a
-- hash of the address the tries come from. Past its budget (CHILD_LIMITS clientFailures, clientCardFailures) that client
-- alone waits, and its tries stop counting on the card and the page, so no single client locks a card or pauses a class.
-- Only inst.child_sign_in and inst.child_sign_in_unlock touch it; the retention sweep drops a row once its window and
-- its pause are over (sign_in_clients), the card's and the class's go with them
create table if not exists inst.child_sign_in_clients (
  tenant_id    text not null,
  class_id     text not null,
  client       text not null check (client ~ '^[0-9a-f]{32}$'),
  person_id    text,
  failures     integer not null default 0 check (failures >= 0),
  window_start bigint not null,
  paused_until bigint,
  unique nulls not distinct (tenant_id, class_id, client, person_id),
  foreign key (tenant_id, class_id) references inst.class_sign_ins (tenant_id, class_id) on delete cascade,
  foreign key (tenant_id, class_id, person_id) references inst.child_credentials (tenant_id, class_id, person_id) on delete cascade
);

-- ── roster sources, runs, changes and the ExternalIdMap ─────────────────────────────────────────────────────────────
create table if not exists inst.roster_sources (
  id             text primary key check (id ~ '^rsrc_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null references inst.tenants (id) on delete cascade,
  kind           text not null check (kind in ('csv', 'oneroster_csv', 'oneroster_rest', 'google_classroom', 'ms_sds', 'scim')),
  name           text not null check (char_length(name) between 1 and 120),
  settings       jsonb not null check (settings ->> 'kind' = kind),
  secret_sealed  text check (secret_sealed is null or secret_sealed ~ '^v[12]\.'),
  parent_unit_id text,
  every_hours    integer check (every_hours is null or every_hours between 1 and 168),
  auto_apply     boolean not null default false,
  status         text not null default 'active' check (status in ('active', 'paused')),
  connected_by   text not null,
  created_at     bigint not null,
  updated_at     bigint not null,
  last_sync_at   bigint,
  last_run_id    text,
  last_error     text check (last_error is null or char_length(last_error) <= 80),
  revision       integer not null default 1 check (revision >= 1),
  -- scheduled syncs that failed in a row (phase-4 review S1-03): reset by one that goes through or by a manager's change;
  -- each one doubles the wait before the next try (up to a day), and at ROSTER_LIMITS.maxSyncFailures the worker pauses
  -- the source (inst.roster_failed; phase-4 review S1-R2-04)
  failures       integer not null default 0 check (failures >= 0),
  -- the last try, whether it went through or not; last_sync_at is the last one that went through (S1-R2-04)
  last_tried_at  bigint,
  -- who paused it: a manager, or the worker after failures in a row (S1-R2-04); null while active
  paused_by      text check (paused_by is null or paused_by in ('manager', 'failures')),
  unique (tenant_id, id)
);
-- a database that ran this file before phase-4 reviews S1-03, S1-R2-04 and S1-R2-09 gets their columns and checks
alter table inst.roster_sources add column if not exists failures integer not null default 0 check (failures >= 0);
alter table inst.roster_sources add column if not exists last_tried_at bigint;
alter table inst.roster_sources add column if not exists paused_by text check (paused_by is null or paused_by in ('manager', 'failures'));
alter table inst.roster_sources drop constraint if exists roster_sources_secret_sealed_check;
alter table inst.roster_sources add constraint roster_sources_secret_sealed_check check (secret_sealed is null or secret_sealed ~ '^v[12]\.');

create table if not exists inst.roster_runs (
  id          text primary key check (id ~ '^rrun_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null,
  source_id   text not null,
  trigger     text not null check (trigger in ('upload', 'sync', 'scim')),
  status      text not null check (status in ('previewed', 'held', 'applied', 'discarded', 'failed')),
  -- the canonical roster it was planned from: dropped once applied or discarded (the changes stay)
  roster      jsonb,
  digest      text not null check (digest ~ '^[0-9a-f]{64}$'),
  counts      jsonb not null,
  problems    jsonb not null default '[]'::jsonb,
  held_for    text,
  created_by  text not null,
  created_at  bigint not null,
  applied_by  text,
  applied_at  bigint,
  unique (tenant_id, id),
  foreign key (tenant_id, source_id) references inst.roster_sources (tenant_id, id) on delete cascade,
  check ((status in ('previewed', 'held')) or roster is null)
);
create index if not exists roster_runs_source on inst.roster_runs (tenant_id, source_id, created_at desc);
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists roster_runs_created on inst.roster_runs (created_at);

create table if not exists inst.roster_changes (
  tenant_id   text not null,
  run_id      text not null,
  seq         integer not null,
  kind        text not null check (kind in ('person', 'class', 'enrolment', 'guardian')),
  action      text not null check (action in ('add', 'update', 'remove', 'restore', 'held')),
  external_id text not null,
  internal_id text,
  -- the person a change is about (a person's own id when the map has it), for erasure
  person_id   text,
  label       text not null,
  fields      jsonb,
  primary key (run_id, seq),
  foreign key (tenant_id, run_id) references inst.roster_runs (tenant_id, id) on delete cascade
);
-- a database that ran this file before phase-4 review S1-06 gets the action 'held'
alter table inst.roster_changes drop constraint if exists roster_changes_action_check;
alter table inst.roster_changes add constraint roster_changes_action_check check (action in ('add', 'update', 'remove', 'restore', 'held'));
create index if not exists roster_changes_person on inst.roster_changes (tenant_id, person_id) where person_id is not null;

create table if not exists inst.external_ids (
  tenant_id   text not null,
  source_id   text not null,
  kind        text not null check (kind in ('person', 'class', 'enrolment', 'guardian')),
  external_id text not null check (char_length(external_id) between 1 and 401),
  internal_id text not null,
  person_id   text,
  "values"    jsonb not null,
  state       text not null check (state in ('active', 'removed')),
  created     boolean not null default false,
  label       text not null,
  updated_at  bigint not null,
  primary key (tenant_id, source_id, kind, external_id),
  foreign key (tenant_id, source_id) references inst.roster_sources (tenant_id, id) on delete cascade
);
create index if not exists external_ids_person on inst.external_ids (tenant_id, person_id) where person_id is not null;
-- the retention sweep finds its rows through this index (phase-4 review S1-R2-08)
create index if not exists external_ids_removed on inst.external_ids (updated_at) where state = 'removed';
-- a SCIM change reads only the part of the map it touches: a person by address, an enrolment or a guardian link by
-- either of its two sides (phase-4 reviews S1-09, S1-R2-12)
create index if not exists external_ids_email on inst.external_ids (tenant_id, source_id, ("values"->>'email')) where kind = 'person';
create index if not exists external_ids_left on inst.external_ids (tenant_id, source_id, kind, split_part(external_id, '|', 1))
  where kind in ('enrolment', 'guardian');
create index if not exists external_ids_right on inst.external_ids (tenant_id, source_id, kind, split_part(external_id, '|', 2))
  where kind in ('enrolment', 'guardian');

-- ── enrolments a roster makes: no invitation (the managers' rows of src/contracts/authz.ts) ──────────────────────────
alter table inst.enrolments alter column invitation_id drop not null;

-- ── nobody writes in their own name while their data in the tenant is being erased (042's trigger) ──────────────────
do $$
declare
  t record;
begin
  for t in select * from (values ('sso_connections', 'updated_by'), ('scim_tokens', 'created_by'), ('class_sign_ins', 'created_by'),
                                  ('child_credentials', 'issued_by'), ('roster_sources', 'connected_by'), ('roster_runs', 'created_by'))
                    as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- the tenant's feature switch for all of this (docs/adr/016): feature 'sso', added to what the switches accept now, so
-- that another migration adding its own feature keeps it
do $$
declare
  v text;
  vals text[];
begin
  select pg_get_constraintdef(c.oid) into v from pg_constraint c
   where c.conrelid = 'inst.feature_switches'::regclass and c.conname = 'feature_switches_feature_check';
  vals := array(select distinct m[1] from regexp_matches(coalesce(v, ''), '''([a-z_]+)''', 'g') as m);
  if not 'sso' = any (vals) then vals := vals || 'sso'::text; end if;
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                 (select string_agg(quote_literal(x), ', ' order by x) from unnest(vals) as x));
end $$;

-- whether the switch `sso` is on for a tenant: the platform's level not off, the tenant's not off (src/contracts/features.ts
-- featureEnabled; the registry's default is on). The questions below answer nothing while it is off.
create or replace function inst.sso_on(p_tenant text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select coalesce((select value <> 'false'::jsonb from inst.platform_settings where key = 'sso.enabled'), true)
     and coalesce((select enabled from inst.feature_switches where tenant_id = p_tenant and feature = 'sso'), true)
$$;

-- the origin an https address sends to (scheme and host, the default port left out), as the server's URL reads it
create or replace function inst.url_origin(p_url text) returns text
  language sql immutable set search_path = inst, pg_temp as $$
  select regexp_replace(lower(substring(p_url from '^[A-Za-z][A-Za-z0-9+.-]*://[^/?#]+')), ':443$', '')
$$;
-- (a pure function of its text, for anyone: the triggers below run as the API's role)

-- a sealed secret goes only where it went (phase-4 review S1-04): settings that would send it to another party (OneRoster's
-- base or token address on another origin, Microsoft's directory, an OIDC issuer) keep it only if it is given again; the
-- API refuses first (secret_missing) or drops it (OIDC), this is the floor under it
create or replace function inst.secret_stays_put() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_table_name = 'roster_sources' then
    if new.secret_sealed is not null and new.secret_sealed is not distinct from old.secret_sealed
       and (inst.url_origin(new.settings ->> 'baseUrl') is distinct from inst.url_origin(old.settings ->> 'baseUrl')
         or inst.url_origin(new.settings ->> 'tokenUrl') is distinct from inst.url_origin(old.settings ->> 'tokenUrl')
         or lower(new.settings ->> 'directoryTenant') is distinct from lower(old.settings ->> 'directoryTenant')) then
      raise exception 'the secret goes only where it went' using errcode = '23514', constraint = 'secret_moved';
    end if;
  elsif new.settings ->> 'secretSealed' is not null
        and new.settings ->> 'secretSealed' is not distinct from old.settings ->> 'secretSealed'
        and new.settings ->> 'issuer' is distinct from old.settings ->> 'issuer' then
    raise exception 'the secret goes only where it went' using errcode = '23514', constraint = 'secret_moved';
  end if;
  return new;
end $$;
revoke all on function inst.secret_stays_put() from public;
drop trigger if exists roster_sources_secret_stays_put on inst.roster_sources;
create trigger roster_sources_secret_stays_put before update on inst.roster_sources
  for each row execute function inst.secret_stays_put();
drop trigger if exists sso_connections_secret_stays_put on inst.sso_connections;
create trigger sso_connections_secret_stays_put before update on inst.sso_connections
  for each row execute function inst.secret_stays_put();

-- ── a person the school took out stays out, whatever source lists them (phase-4 reviews S1-06, S1-R2-06) ──────────
-- When the school erases a person's data (006's erase_step) or a manager ends their membership by hand
-- (iam.remove_member), every source of the tenant forgets them: their entries go (the person, their enrolments, their
-- guardian links either way). The tenant keeps them on its suppression list instead, under keys that are a keyed hash
-- (HMAC-SHA-256) with the tenant's own random salt: 'e:' of each address a source or their account gave them, 's:' of
-- each source's id for them ('<source id>|<external id>'). The keys of one person share a random subject, and nothing
-- else is kept: no id, name or address. Every source's plan asks the list (inst.roster_held) of the people it brings,
-- so a source connected later holds them too: by their address, or by its own id once it held them. A person found
-- stays on the list ROSTER_LIMITS.suppressionDays more; a key nobody met for that long goes with the retention sweep.
-- A manager readmits a person (integ.readmit_roster_person): the whole subject goes.
create table if not exists inst.roster_salts (
  tenant_id text primary key references inst.tenants (id) on delete cascade,
  salt      bytea not null check (octet_length(salt) = 32)
);
create table if not exists inst.roster_suppressions (
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  key        text not null check (key ~ '^[es]:[0-9a-f]{64}$'),
  subject    text not null check (subject ~ '^[0-9a-f]{32}$'),
  expires_at bigint not null,
  primary key (tenant_id, key)
);
create index if not exists roster_suppressions_subject on inst.roster_suppressions (tenant_id, subject);
create index if not exists roster_suppressions_expiry on inst.roster_suppressions (expires_at);

-- the HMAC pads of the tenant's salt (inner, outer: RFC 2104 with a 32-byte key); a tenant with no salt yet gets one
-- when p_make, and else has none (null: nobody of the tenant was ever suppressed)
create or replace function inst.roster_pads(p_tenant text, p_make boolean) returns bytea[]
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  k bytea;
  i bytea := ''::bytea;
  o bytea := ''::bytea;
  b integer;
  v integer;
begin
  select s.salt into k from inst.roster_salts s where s.tenant_id = p_tenant;
  if k is null and p_make then
    insert into inst.roster_salts (tenant_id, salt)
    values (p_tenant, decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'))
    on conflict (tenant_id) do nothing;
    select s.salt into k from inst.roster_salts s where s.tenant_id = p_tenant;
  end if;
  if k is null then return null; end if;
  for b in 0..63 loop
    v := case when b < 32 then get_byte(k, b) else 0 end;
    i := i || set_byte('\x00'::bytea, 0, v # 54);
    o := o || set_byte('\x00'::bytea, 0, v # 92);
  end loop;
  return array[i, o];
end $$;

-- a key of the list: its kind ('e' an address, lower-case and trimmed; 's' a source's id) and the HMAC of the value
create or replace function inst.roster_hmac(p_pads bytea[], p_kind text, p_value text) returns text
  language sql immutable set search_path = inst, pg_temp as $$
  select p_kind || ':' || encode(sha256(p_pads[2] || sha256(p_pads[1] || convert_to(p_value, 'UTF8'))), 'hex')
$$;

-- the person's keys go on the list (joining a subject one of them is on already) and their entries go. The count of
-- entries that went.
create or replace function inst.roster_suppress_rows(p_tenant text, p_person text, p_now bigint) returns integer
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  n integer;
  v_pads bytea[];
  v_keys text[];
  v_mail text;
  v_subject text;
begin
  if to_regclass('auth.users') is not null then
    execute 'select lower(btrim(u.email)) from auth.users u where u.id::text = $1' into v_mail using p_person;
  end if;
  v_pads := inst.roster_pads(p_tenant, true);
  select coalesce(array_agg(distinct q.k), '{}') into v_keys from (
    select inst.roster_hmac(v_pads, 's', x.source_id || '|' || x.external_id) as k
      from inst.external_ids x
     where x.tenant_id = p_tenant and x.kind = 'person' and x.person_id = p_person
    union
    select inst.roster_hmac(v_pads, 'e', lower(btrim(x."values" ->> 'email')))
      from inst.external_ids x
     where x.tenant_id = p_tenant and x.kind = 'person' and x.person_id = p_person and btrim(coalesce(x."values" ->> 'email', '')) <> ''
    union
    select inst.roster_hmac(v_pads, 'e', v_mail) where coalesce(v_mail, '') <> ''
  ) q;
  if cardinality(v_keys) > 0 then
    -- one subject for all the person's keys, and for any subject one of them is on already
    select s.subject into v_subject from inst.roster_suppressions s where s.tenant_id = p_tenant and s.key = any (v_keys) limit 1;
    v_subject := coalesce(v_subject, replace(gen_random_uuid()::text, '-', ''));
    update inst.roster_suppressions s set subject = v_subject
     where s.tenant_id = p_tenant
       and s.subject in (select s2.subject from inst.roster_suppressions s2 where s2.tenant_id = p_tenant and s2.key = any (v_keys));
    insert into inst.roster_suppressions (tenant_id, key, subject, expires_at)
    select p_tenant, k, v_subject, p_now + 86400000::bigint * 180 from unnest(v_keys) k
    on conflict (tenant_id, key) do update set expires_at = greatest(roster_suppressions.expires_at, excluded.expires_at);
  end if;
  delete from inst.external_ids x
   where x.tenant_id = p_tenant
     and (x.person_id = p_person or (x.kind = 'guardian' and split_part(x.internal_id, '|', 1) = p_person));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function inst.roster_suppress_rows(text, text, bigint) from public;

-- the same as a manager of the tenant, once the membership ended (iam.remove_member, in its unit of work)
create or replace function inst.roster_suppress(p_tenant text, p_person text, p_now bigint) returns integer
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
begin
  if inst.current_person() is null or not inst.person_holds(p_tenant, array['owner', 'admin']) then return 0; end if;
  if not exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = p_person and m.status = 'ended') then
    return 0;
  end if;
  return inst.roster_suppress_rows(p_tenant, p_person, p_now);
end $$;
revoke all on function inst.roster_suppress(text, text, bigint) from public;

-- which of the people a source lists the school took out, asked by its plan as a manager: p_people is
-- [{"id": external id, "email": address or null}], the answer the ids found on the list. Each one found stays on it
-- ROSTER_LIMITS.suppressionDays more, and this source's id for them joins their subject, so that readmitting them by
-- this source's id lifts the hold.
create or replace function inst.roster_held(p_tenant text, p_source text, p_people jsonb, p_now bigint) returns text[]
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  v_pads bytea[];
  v_out text[];
begin
  if inst.current_person() is null or not inst.person_holds(p_tenant, array['owner', 'admin']) then return '{}'; end if;
  if not exists (select 1 from inst.roster_sources r where r.tenant_id = p_tenant and r.id = p_source) then return '{}'; end if;
  v_pads := inst.roster_pads(p_tenant, false);
  if v_pads is null or not exists (select 1 from inst.roster_suppressions s where s.tenant_id = p_tenant and s.expires_at > p_now) then
    return '{}';
  end if;
  with q as (
    select p ->> 'id' as id, inst.roster_hmac(v_pads, 's', p_source || '|' || (p ->> 'id')) as ks,
           case when btrim(coalesce(p ->> 'email', '')) = '' then null
                else inst.roster_hmac(v_pads, 'e', lower(btrim(p ->> 'email'))) end as ke
      from jsonb_array_elements(p_people) p
     where jsonb_typeof(p -> 'id') = 'string'
  ), found as (
    select q.id, q.ks, s.subject
      from q
      join lateral (select s.subject from inst.roster_suppressions s
                     where s.tenant_id = p_tenant and s.key in (q.ks, q.ke) and s.expires_at > p_now limit 1) s on true
  ), kept as (
    update inst.roster_suppressions s set expires_at = greatest(s.expires_at, p_now + 86400000::bigint * 180)
     where s.tenant_id = p_tenant and s.subject in (select f.subject from found f)
    returning 1
  ), bound as (
    insert into inst.roster_suppressions (tenant_id, key, subject, expires_at)
    select distinct on (f.ks) p_tenant, f.ks, f.subject, p_now + 86400000::bigint * 180 from found f
    on conflict (tenant_id, key) do nothing
    returning 1
  )
  select coalesce(array_agg(distinct f.id), '{}') into v_out from found f;
  return v_out;
end $$;
revoke all on function inst.roster_held(text, text, jsonb, bigint) from public;

-- a manager readmits a person a source holds: their whole subject leaves the list, so the next import adds them like
-- anyone new
create or replace function inst.roster_readmit(p_tenant text, p_source text, p_external_id text) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  n integer;
  v_pads bytea[];
begin
  if inst.current_person() is null or not inst.person_holds(p_tenant, array['owner', 'admin']) then return false; end if;
  v_pads := inst.roster_pads(p_tenant, false);
  if v_pads is null then return false; end if;
  delete from inst.roster_suppressions s
   where s.tenant_id = p_tenant
     and s.subject in (select s2.subject from inst.roster_suppressions s2
                        where s2.tenant_id = p_tenant and s2.key = inst.roster_hmac(v_pads, 's', p_source || '|' || p_external_id));
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function inst.roster_readmit(text, text, text) from public;

-- ── the questions of callers who are nobody yet ─────────────────────────────────────────────────────────────────────
-- which active connection a verified domain routes to (no tenant's name: its id, the kind and GoTrue's provider)
create or replace function inst.sso_route(p_domain text) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select jsonb_build_object('tenantId', c.tenant_id, 'connectionId', c.id, 'kind', c.kind,
                            'providerId', c.settings ->> 'providerId')
    from inst.sso_domains d join inst.sso_connections c on c.id = d.connection_id
   where d.domain = lower(p_domain) and c.status = 'active' and inst.sso_on(c.tenant_id)
$$;

-- the first of these domains another connection (of any tenant) holds, or null: a manager cannot see another tenant's rows
create or replace function inst.sso_domain_taken(p_domains text[], p_connection text) returns text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select d.domain from inst.sso_domains d where d.domain = any (p_domains) and d.connection_id <> p_connection
   order by d.domain limit 1
$$;

-- a SCIM bearer: the live token of an active connection with this hash, marked used now
create or replace function inst.scim_token_use(p_hash text, p_at bigint) returns jsonb
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  t inst.scim_tokens;
begin
  update inst.scim_tokens s set last_used_at = p_at
    from inst.sso_connections c
   where s.hash = p_hash and s.revoked_at is null and c.id = s.connection_id and c.status = 'active' and inst.sso_on(c.tenant_id)
  returning s.* into t;
  if not found then return null; end if;
  return to_jsonb(t);
end $$;

-- a card's reference on its class's page (src/contracts/sso.ts cardRef)
create or replace function inst.card_ref(p_person text, p_version integer) returns text
  language sql immutable set search_path = pg_catalog as $$
  select substr(encode(sha256(convert_to(p_person || ':' || p_version::text, 'UTF8')), 'hex'), 1, 16)
$$;

-- a class's page by its code: the class's title and its children's cards (a reference, the name on the card, locked?)
create or replace function inst.child_sign_in_page(p_code text, p_now bigint) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select jsonb_build_object(
           'tenantId', p.tenant_id, 'classId', p.class_id, 'classTitle', c.title,
           'pausedUntil', case when p.paused_until > p_now then p.paused_until end,
           'cards', coalesce((select jsonb_agg(jsonb_build_object('card', inst.card_ref(x.person_id, x.version),
                                                                   'cardName', x.card_name,
                                                                   'locked', coalesce(x.locked_until > p_now, false))
                                               order by x.card_name, x.person_id)
                                from inst.child_credentials x
                                join inst.memberships m on m.tenant_id = x.tenant_id and m.person_id = x.person_id and m.status = 'active'
                               where x.tenant_id = p.tenant_id and x.class_id = p.class_id and x.status = 'active'), '[]'::jsonb))
    from inst.class_sign_ins p join inst.class_spaces c on c.tenant_id = p.tenant_id and c.id = p.class_id
   where p.code = p_code and inst.sso_on(p.tenant_id)
$$;

-- a child signs in: with a card reference and a picture code, or with a QR secret. The check, the card's lock and the
-- class's pause in one statement; the numbers are CHILD_LIMITS of src/contracts/sso.ts. Answers {status, …}: ok | wrong |
-- locked | paused | not_found.
-- p_client is the hash of the address the try comes from (phase-4 review S1-19, S1-R2-03): within 10 minutes it may make
-- 4 wrong codes on one card and 29 wrong tries on the page; then that client alone waits 10 minutes (the card answers
-- locked to it, the page paused), and its tries stop counting. A card locks for everyone only when 3 different clients got
-- it wrong within 10 minutes (15 minutes, doubling with each lock in a row up to a day; a sign-in or a teacher's unlock
-- starts again), and the page pauses for everyone only after 30 wrong tries from at least 5 different clients: one client,
-- however patient, never locks a card or pauses a class. A lock or a pause tells the class's teachers
-- (sso.sign_in_held). child_credentials.failures counts the card's locks in a row.
-- the function before the client's hash (phase-4 review S1-19) goes: a call is never answered by the old rules
drop function if exists inst.child_sign_in(text, text, smallint[], text, bigint);
create or replace function inst.child_sign_in(p_code text, p_card text, p_pictures smallint[], p_qr text, p_client text,
                                              p_now bigint)
  returns jsonb
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  p inst.class_sign_ins;
  x inst.child_credentials;
  c inst.child_sign_in_clients;
  cc inst.child_sign_in_clients;
  n integer;
  v_clients integer;
  v_lock bigint;
  v_held text;
  v_person text;
  v_until bigint;
  v_page bigint;
begin
  select * into p from inst.class_sign_ins where code = p_code for update;
  if not found or not inst.sso_on(p.tenant_id) then return jsonb_build_object('status', 'not_found'); end if;
  if p.paused_until > p_now then return jsonb_build_object('status', 'paused', 'pausedUntil', p.paused_until); end if;
  -- the class's row is locked: the client's rows of this class change one try at a time
  select * into c from inst.child_sign_in_clients
   where tenant_id = p.tenant_id and class_id = p.class_id and client = p_client and person_id is null;
  if c.paused_until > p_now then return jsonb_build_object('status', 'paused', 'pausedUntil', c.paused_until); end if;
  select k.* into x from inst.child_credentials k
    join inst.memberships m on m.tenant_id = k.tenant_id and m.person_id = k.person_id and m.status = 'active'
   where k.tenant_id = p.tenant_id and k.class_id = p.class_id and k.status = 'active'
     and ((p_qr is not null and k.qr_secret = p_qr) or (p_qr is null and inst.card_ref(k.person_id, k.version) = p_card))
   for update of k;
  if found and p_qr is null then
    if x.locked_until > p_now then return jsonb_build_object('status', 'locked', 'lockedUntil', x.locked_until); end if;
    select * into cc from inst.child_sign_in_clients
     where tenant_id = p.tenant_id and class_id = p.class_id and client = p_client and person_id = x.person_id;
    if cc.paused_until > p_now then return jsonb_build_object('status', 'locked', 'lockedUntil', cc.paused_until); end if;
  end if;
  if x.person_id is not null and (p_qr is not null or x.pictures = p_pictures) then
    update inst.child_credentials set failures = 0, locked_until = null, last_sign_in_at = p_now
     where tenant_id = x.tenant_id and class_id = x.class_id and person_id = x.person_id;
    delete from inst.child_sign_in_clients
     where tenant_id = x.tenant_id and class_id = x.class_id and client = p_client and person_id = x.person_id;
    return jsonb_build_object('status', 'ok', 'tenantId', x.tenant_id, 'classId', x.class_id, 'personId', x.person_id);
  end if;
  v_lock := null;
  if x.person_id is not null then
    -- the client's own count on this card
    if cc.window_start is null then
      n := 1;
      insert into inst.child_sign_in_clients (tenant_id, class_id, client, person_id, failures, window_start)
      values (p.tenant_id, p.class_id, p_client, x.person_id, 1, p_now);
    else
      n := case when p_now - cc.window_start >= 600000 then 1 else cc.failures + 1 end;
      update inst.child_sign_in_clients
         set failures = n, window_start = case when n = 1 then p_now else window_start end,
             paused_until = case when n >= 4 then p_now + 600000 end
       where tenant_id = p.tenant_id and class_id = p.class_id and client = p_client and person_id = x.person_id;
    end if;
    if n >= 4 then v_lock := p_now + 600000; end if;
    -- the card locks for everyone when 3 different clients got it wrong within the window
    select count(*) into v_clients from inst.child_sign_in_clients
     where tenant_id = p.tenant_id and class_id = p.class_id and person_id = x.person_id
       and failures > 0 and p_now - window_start < 600000;
    if v_clients >= 3 then
      v_until := p_now + least(86400000::bigint, (900000 * power(2, least(x.failures, 20)))::bigint);
      update inst.child_credentials set failures = x.failures + 1, locked_until = v_until
       where tenant_id = x.tenant_id and class_id = x.class_id and person_id = x.person_id;
      -- the next lock needs new clients again (each client's own wait stays)
      update inst.child_sign_in_clients set failures = 0
       where tenant_id = p.tenant_id and class_id = p.class_id and person_id = x.person_id;
      v_lock := greatest(coalesce(v_lock, 0), v_until);
      v_held := 'card_locked';
      v_person := x.person_id;
    end if;
  end if;
  -- the client's own count on the page
  if c.window_start is null then
    insert into inst.child_sign_in_clients (tenant_id, class_id, client, person_id, failures, window_start)
    values (p.tenant_id, p.class_id, p_client, null, 1, p_now);
  else
    n := case when p_now - c.window_start >= 600000 then 1 else c.failures + 1 end;
    update inst.child_sign_in_clients
       set failures = n, window_start = case when n = 1 then p_now else window_start end,
           paused_until = case when n >= 29 then p_now + 600000 end
     where tenant_id = p.tenant_id and class_id = p.class_id and client = p_client and person_id is null;
  end if;
  if p_now - p.window_start >= 600000 then
    update inst.class_sign_ins set failures = 1, window_start = p_now, paused_until = null
     where tenant_id = p.tenant_id and class_id = p.class_id;
  else
    -- the page pauses for everyone after 30 wrong tries in the window from at least 5 different clients
    select count(*) into v_clients from inst.child_sign_in_clients
     where tenant_id = p.tenant_id and class_id = p.class_id and person_id is null
       and failures > 0 and p_now - window_start < 600000;
    v_page := case when p.failures + 1 >= 30 and v_clients >= 5 then p_now + 600000 end;
    update inst.class_sign_ins set failures = p.failures + 1, paused_until = coalesce(v_page, paused_until)
     where tenant_id = p.tenant_id and class_id = p.class_id;
    if v_page is not null and v_held is null then
      v_held := 'page_paused';
    end if;
  end if;
  -- the class's teachers are told (active members; one notification per lock or pause)
  if v_held is not null then
    insert into inst.notifications (id, person_id, tenant_id, kind, params, source, created_by, created_at)
    select 'nt_sh_' || md5(p.class_id || ':' || t.who || ':' || v_held || ':' || coalesce(v_person, '') || ':' || p_now::text),
           t.who, p.tenant_id, 'sso.sign_in_held',
           jsonb_strip_nulls(jsonb_build_object('event', v_held, 'classId', p.class_id, 'personId', v_person,
                                                'until', (case when v_held = 'card_locked' then v_until else v_page end)::text)),
           'signin:' || p.class_id || ':' || coalesce(v_person, '') || ':' || p_now::text, t.who, p_now
      from (select c2.created_by as who from inst.class_spaces c2 where c2.tenant_id = p.tenant_id and c2.id = p.class_id
            union select e.person_id from inst.enrolments e
                   where e.tenant_id = p.tenant_id and e.class_id = p.class_id and e.role = 'teacher' and e.until_ms is null
            union select s.person_id from inst.class_staff s
                   where s.tenant_id = p.tenant_id and s.class_id = p.class_id and s.role = 'coteacher') t
      join inst.memberships m on m.tenant_id = p.tenant_id and m.person_id = t.who and m.status = 'active'
    on conflict do nothing;
  end if;
  return jsonb_build_object('status', 'wrong', 'lockedUntil', v_lock);
end $$;

-- a teacher of the class or a manager lets the children in again in one action (phase-4 review S1-19): the card's
-- wrong codes and lock are cleared, so is every client's count on that card, and the class's page resumes for every
-- client. False: the class has no such active card
create or replace function inst.child_sign_in_unlock(p_tenant text, p_class text, p_person text, p_now bigint) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
begin
  if not (inst.person_in_class(p_tenant, p_class, true) or inst.person_holds(p_tenant, array['owner', 'admin'])) then
    raise exception 'a teacher of the class or a manager' using errcode = '42501';
  end if;
  update inst.child_credentials set failures = 0, locked_until = null
   where tenant_id = p_tenant and class_id = p_class and person_id = p_person and status = 'active';
  if not found then return false; end if;
  delete from inst.child_sign_in_clients
   where tenant_id = p_tenant and class_id = p_class and (person_id = p_person or person_id is null);
  update inst.class_sign_ins set failures = 0, window_start = p_now, paused_until = null
   where tenant_id = p_tenant and class_id = p_class;
  return true;
end $$;

-- the worker: the active sources whose next sync is due, and the manager whose rights it uses (never in a person's
-- unit of work: 011's inst.webhook_worker_only). Only those a sync could serve (phase-4 review S1-03): the tenant's switch
-- `sso` on, the manager who connected it still an active manager and not being erased — the others would fail every
-- time and, oldest first, keep every other tenant's sources waiting. A source left that way is not silent (S1-R2-04): it
-- says `manager_left`, once, and the tenant's managers are told (roster.attention); a manager's change binds it to them.
-- After failures in a row a source waits longer: its period doubled per failure, up to a day (never less than its period)
create or replace function inst.roster_wait_ms(p_every integer, p_failures integer) returns bigint
  language sql immutable set search_path = pg_catalog as $$
  select greatest(p_every::bigint * 3600000,
                  least(p_every::bigint * 3600000 * (2 ^ least(p_failures, 10))::bigint, 86400000::bigint))
$$;

create or replace function inst.roster_due(p_now bigint, p_limit integer)
  returns table (tenant_id text, source_id text, connected_by text)
  language plpgsql volatile security definer set search_path = pg_catalog, inst as $$
declare
  s inst.roster_sources;
begin
  perform inst.webhook_worker_only();
  for s in
    update inst.roster_sources r set last_error = 'manager_left', updated_at = p_now, revision = r.revision + 1
     where r.status = 'active' and r.every_hours is not null and r.last_error is distinct from 'manager_left'
       and inst.sso_on(r.tenant_id)
       and (not exists (select 1 from inst.memberships m
                         where m.tenant_id = r.tenant_id and m.person_id = r.connected_by and m.status = 'active'
                           and m.roles && array['owner', 'admin']::text[])
            or exists (select 1 from inst.erasure_requests x
                        where x.tenant_id = r.tenant_id and x.subject_id = r.connected_by and x.status in ('requested', 'running')))
    returning r.*
  loop
    perform inst.roster_tell(s, 'manager_left', p_now);
  end loop;
  return query
    select r.tenant_id, r.id, r.connected_by from inst.roster_sources r
     where r.status = 'active' and r.every_hours is not null
       and coalesce(greatest(r.last_sync_at, r.last_tried_at), 0) + inst.roster_wait_ms(r.every_hours, r.failures) <= p_now
       and inst.sso_on(r.tenant_id)
       and exists (select 1 from inst.memberships m
                    where m.tenant_id = r.tenant_id and m.person_id = r.connected_by and m.status = 'active'
                      and m.roles && array['owner', 'admin']::text[])
       and not exists (select 1 from inst.erasure_requests x
                        where x.tenant_id = r.tenant_id and x.subject_id = r.connected_by and x.status in ('requested', 'running'))
     order by coalesce(greatest(r.last_sync_at, r.last_tried_at), 0) + inst.roster_wait_ms(r.every_hours, r.failures), r.id
     limit greatest(1, least(p_limit, 100));
end $$;

-- the tenant's active managers (owners and admins, not being erased) are told what a source needs (S1-R2-04): reason
-- failing (its first scheduled sync that failed in a row), paused (failures in a row paused it) or manager_left
create or replace function inst.roster_tell(s inst.roster_sources, p_reason text, p_now bigint) returns void
  language sql volatile security definer set search_path = pg_catalog, inst as $$
  insert into inst.notifications (id, person_id, tenant_id, kind, params, source, created_by, created_at)
  select 'nt_ra_' || md5(s.id || ':' || m.person_id || ':' || p_reason || ':' || p_now::text), m.person_id, s.tenant_id,
         'roster.attention', jsonb_build_object('sourceId', s.id, 'reason', p_reason),
         'roster:' || s.id || ':' || p_reason || ':' || p_now::text, s.connected_by, p_now
    from inst.memberships m
   where m.tenant_id = s.tenant_id and m.status = 'active' and m.roles && array['owner', 'admin']::text[]
     and not exists (select 1 from inst.erasure_requests x
                      where x.tenant_id = m.tenant_id and x.subject_id = m.person_id and x.status in ('requested', 'running'))
  on conflict do nothing
$$;

-- the worker: a scheduled sync failed (any reason: the connector, the plan, the apply, a refusal). The try's time is kept
-- apart from the last sync that went through (S1-R2-04), with the reason; the next try waits longer (inst.roster_wait_ms),
-- and p_max failures in a row pause it (paused_by failures). The managers are told at the first failure in a row and at
-- the pause
create or replace function inst.roster_failed(p_tenant text, p_source text, p_now bigint, p_error text, p_max integer)
  returns void
  language plpgsql volatile security definer set search_path = pg_catalog, inst as $$
declare
  s inst.roster_sources;
begin
  perform inst.webhook_worker_only();
  update inst.roster_sources
     set last_tried_at = p_now, last_error = left(p_error, 80), failures = failures + 1,
         status = case when failures + 1 >= p_max then 'paused' else status end,
         paused_by = case when failures + 1 >= p_max then 'failures' else paused_by end,
         updated_at = p_now, revision = revision + 1
   where tenant_id = p_tenant and id = p_source
  returning * into s;
  if not found then return; end if;
  if s.status = 'paused' then perform inst.roster_tell(s, 'paused', p_now);
  elsif s.failures = 1 then perform inst.roster_tell(s, 'failing', p_now);
  end if;
end $$;

-- the names the sources give a class's current learners, for their cards: a teacher of the class or a manager (the map
-- itself stays the managers'); only the given and family name of the newest entry
create or replace function inst.roster_card_names(p_tenant text, p_class text)
  returns table (person_id text, given_name text, family_name text)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select distinct on (x.internal_id) x.internal_id, x."values"->>'givenName', x."values"->>'familyName'
    from inst.external_ids x
    join inst.enrolments e on e.tenant_id = x.tenant_id and e.person_id = x.internal_id
   where x.tenant_id = p_tenant and x.kind = 'person'
     and e.class_id = p_class and e.role = 'learner' and e.until_ms is null
     and (inst.person_in_class(p_tenant, p_class, true) or inst.person_holds(p_tenant, array['owner', 'admin']))
   order by x.internal_id, x.updated_at desc
$$;

revoke all on function inst.sso_on(text), inst.roster_card_names(text, text), inst.sso_domain_taken(text[], text), inst.sso_route(text), inst.scim_token_use(text, bigint), inst.card_ref(text, integer),
  inst.child_sign_in_page(text, bigint), inst.child_sign_in(text, text, smallint[], text, text, bigint),
  inst.child_sign_in_unlock(text, text, text, bigint), inst.roster_due(bigint, integer), inst.roster_failed(text, text, bigint, text, integer),
  inst.roster_tell(inst.roster_sources, text, bigint), inst.roster_wait_ms(integer, integer), inst.roster_pads(text, boolean),
  inst.roster_hmac(bytea[], text, text) from public;

alter table inst.sso_connections enable row level security;
alter table inst.sso_domains enable row level security;
alter table inst.scim_tokens enable row level security;
alter table inst.class_sign_ins enable row level security;
alter table inst.child_credentials enable row level security;
alter table inst.child_sign_in_clients enable row level security;
alter table inst.roster_sources enable row level security;
alter table inst.roster_runs enable row level security;
alter table inst.roster_changes enable row level security;
alter table inst.external_ids enable row level security;
alter table inst.roster_salts enable row level security;
alter table inst.roster_suppressions enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.sso_connections, inst.scim_tokens, inst.child_credentials, inst.roster_sources, inst.roster_runs, inst.external_ids to noema_app';
    execute 'grant select, insert, delete on inst.sso_domains, inst.roster_changes to noema_app';
    execute 'grant select, insert on inst.class_sign_ins to noema_app';
    execute 'grant insert, update on inst.enrolments to noema_app';
    execute 'revoke delete, truncate on inst.sso_connections, inst.scim_tokens, inst.child_credentials, inst.class_sign_ins, inst.roster_sources, inst.roster_runs, inst.external_ids from noema_app';
    execute 'grant execute on function inst.roster_card_names(text, text), inst.sso_domain_taken(text[], text), inst.sso_route(text), inst.scim_token_use(text, bigint), inst.card_ref(text, integer), inst.child_sign_in_page(text, bigint), inst.child_sign_in(text, text, smallint[], text, text, bigint), inst.child_sign_in_unlock(text, text, text, bigint), inst.roster_suppress(text, text, bigint), inst.roster_held(text, text, jsonb, bigint), inst.roster_readmit(text, text, text) to noema_app';
  end if;
end $$;

-- the worker's question belongs to noema_worker when it exists (028's rule), else to the shared noema_app
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_worker') then
    execute 'grant execute on function inst.roster_due(bigint, integer), inst.roster_failed(text, text, bigint, text, integer) to noema_worker';
  elsif exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.roster_due(bigint, integer), inst.roster_failed(text, text, bigint, text, integer) to noema_app';
  end if;
end $$;
