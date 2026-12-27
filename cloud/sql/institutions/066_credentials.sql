-- noema-api: certificates, verifiable credentials, micro-credentials, wallet offers and revocation (plan C1-CRED,
-- docs/adr/104, 105). A micro-credential is defined by the office (its criteria from learning outcomes and courses); an
-- award of one is logged (held for review, issued or declined); a credential is what was issued to a learner — an Open
-- Badges 3.0 credential signed by the institution's key, with its place in the institution's Bitstring Status List,
-- printed as a PDF when asked. A credential never changes but for its revocation, once. A wallet offer is OID4VCI 1.0's
-- pre-authorized code (kept as its SHA-256 only). Wallets, verifiers and the public check page are nobody: they reach
-- only the functions below (security definer), which answer what a stranger may know. Row-level security is generated
-- from src/contracts/authz.ts into 090. Runs after 064 and before 090_policies.sql. Idempotent: safe to run again.

-- ── micro-credentials: their definition ──────────────────────────────────────────────────────────────────────────────
create table if not exists inst.micro_credentials (
  id          text primary key check (id ~ '^mc_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  unit_id     text,
  name        text not null check (char_length(name) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  -- { kind: outcomes | course | roadmap, courseId?, roadmapId?, subjects? } and [ { kind: outcome | course, … } ] (checked by the API)
  source      jsonb not null check (jsonb_typeof(source) = 'object'),
  criteria    jsonb not null check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 40),
  award_mode  text not null check (award_mode in ('manual', 'review', 'auto')),
  ects        numeric(6, 1) check (ects is null or (ects > 0 and ects <= 720)),
  eqf_level   integer check (eqf_level is null or eqf_level between 1 and 8),
  language    text not null check (language in ('en', 'el', 'ru', 'de', 'fr')),
  formats     text[] not null check (formats <@ array['pdf', 'ob3', 'edc']::text[]),
  status      text not null default 'active' check (status in ('active', 'retired')),
  updated_by  text not null,
  updated_at  bigint not null,
  revision    integer not null default 1 check (revision >= 1),
  -- when the worker last swept it (auto, review: phase-5 review S1-05), its own mark
  swept_at    bigint,
  unique (tenant_id, id)
);
alter table inst.micro_credentials add column if not exists swept_at bigint;

-- ── issued credentials: frozen but for their revocation ──────────────────────────────────────────────────────────────
create table if not exists inst.credentials (
  id            text primary key check (id ~ '^cr_[A-Za-z0-9_-]{16,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  -- the issuing unit: the micro-credential's, the course's or the programme's (inst.credential_unit), else the one given
  unit_id       text,
  person_id     text not null,
  holder_name   text not null check (char_length(holder_name) <= 200),
  kind          text not null check (kind in ('certificate', 'micro')),
  micro_id      text,
  course_id     text,
  programme_id  text,
  achievement   jsonb not null check (jsonb_typeof(achievement) = 'object' and pg_column_size(achievement) <= 131072),
  language      text not null check (language in ('en', 'el', 'ru', 'de', 'fr')),
  formats       text[] not null check (formats <@ array['pdf', 'ob3', 'edc']::text[]),
  status_list   integer not null check (status_list >= 1),
  status_index  integer not null check (status_index between 0 and 131071),
  valid_from    bigint not null,
  valid_until   bigint,
  vc            jsonb not null check (jsonb_typeof(vc) = 'object' and pg_column_size(vc) <= 262144),
  jwt           text not null check (char_length(jwt) <= 524288),
  edc           jsonb check (edc is null or jsonb_typeof(edc) = 'object'),
  words         jsonb check (words is null or jsonb_typeof(words) = 'object'),
  pdf_digest    text check (pdf_digest is null or pdf_digest ~ '^[0-9a-f]{64}$'),
  kid           text not null check (char_length(kid) between 1 and 64),
  award_id      text,
  issued_by     text not null,
  issued_at     bigint not null,
  revoked_at    bigint,
  revoked_by    text,
  revoke_reason text check (revoke_reason is null or revoke_reason in ('issued_in_error', 'misconduct', 'replaced', 'withdrawn', 'other')),
  revoke_note   text not null default '' check (char_length(revoke_note) <= 500),
  unique (tenant_id, id),
  -- a place in the status list is never given twice (an erased holder's credential keeps its place, revoked)
  unique (tenant_id, status_list, status_index),
  check ((revoked_at is null) = (revoke_reason is null)),
  foreign key (tenant_id, micro_id) references inst.micro_credentials (tenant_id, id)
);
create index if not exists credentials_person on inst.credentials (person_id, issued_at desc);
create index if not exists credentials_tenant on inst.credentials (tenant_id, issued_at desc);
create index if not exists credentials_micro on inst.credentials (tenant_id, micro_id) where micro_id is not null;

create or replace function inst.credential_unit() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if new.micro_id is not null then
    new.unit_id := (select m.unit_id from inst.micro_credentials m where m.tenant_id = new.tenant_id and m.id = new.micro_id);
  elsif new.course_id is not null then
    new.unit_id := (select c.unit_id from inst.courses c where c.tenant_id = new.tenant_id and c.id = new.course_id);
  elsif new.programme_id is not null then
    new.unit_id := (select p.unit_id from inst.programmes p where p.tenant_id = new.tenant_id and p.id = new.programme_id);
  end if;
  return new;
end $$;
revoke all on function inst.credential_unit() from public;
drop trigger if exists credentials_unit on inst.credentials;
create trigger credentials_unit before insert on inst.credentials for each row execute function inst.credential_unit();

-- a credential changes only by its revocation, once: the app may update only the revocation's columns (the grants below),
-- and only while it is not revoked; the erasure of its holder (006, as the owner) is the one other change
create or replace function inst.credential_frozen() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user::text = 'noema_app' and old.revoked_at is not null then
    raise exception 'credentials: revoked already' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists credentials_frozen on inst.credentials;
create trigger credentials_frozen before update on inst.credentials for each row execute function inst.credential_frozen();

-- ── awards of micro-credentials: held for review, issued, declined ───────────────────────────────────────────────────
create table if not exists inst.credential_awards (
  id            text primary key check (id ~ '^aw_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  micro_id      text not null,
  unit_id       text,
  person_id     text not null,
  state         text not null check (state in ('held', 'issued', 'declined')),
  made_by       text not null check (made_by in ('person', 'auto')),
  -- the criteria weighed when it was made (checked by the API)
  results       jsonb not null check (jsonb_typeof(results) = 'array' and pg_column_size(results) <= 131072),
  credential_id text,
  note          text not null default '' check (char_length(note) <= 500),
  created_by    text not null,
  created_at    bigint not null,
  decided_by    text,
  decided_at    bigint,
  revision      integer not null default 1 check (revision >= 1),
  unique (tenant_id, id),
  foreign key (tenant_id, micro_id) references inst.micro_credentials (tenant_id, id) on delete cascade
);
create index if not exists credential_awards_micro on inst.credential_awards (tenant_id, micro_id, created_at desc);
create index if not exists credential_awards_person on inst.credential_awards (tenant_id, person_id);
-- one award waiting or issued per learner and micro-credential
create unique index if not exists credential_awards_open on inst.credential_awards (tenant_id, micro_id, person_id)
  where state in ('held', 'issued');

create or replace function inst.credential_award_unit() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  new.unit_id := (select m.unit_id from inst.micro_credentials m where m.tenant_id = new.tenant_id and m.id = new.micro_id);
  return new;
end $$;
revoke all on function inst.credential_award_unit() from public;
drop trigger if exists credential_awards_unit on inst.credential_awards;
create trigger credential_awards_unit before insert or update of micro_id on inst.credential_awards
  for each row execute function inst.credential_award_unit();

-- ── wallet offers (OID4VCI 1.0, pre-authorized code) ─────────────────────────────────────────────────────────────────
create table if not exists inst.credential_offers (
  id             text primary key check (id ~ '^of_[A-Za-z0-9_-]{16,64}$'),
  tenant_id      text not null references inst.tenants (id) on delete cascade,
  credential_id  text not null,
  person_id      text not null,
  code_hash      text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  tx_code_hash   text check (tx_code_hash is null or tx_code_hash ~ '^[0-9a-f]{64}$'),
  configurations text[] not null check (cardinality(configurations) >= 1
                   and configurations <@ array['OpenBadgeCredential_ldp_vc', 'OpenBadgeCredential_jwt_vc_json']::text[]),
  created_by     text not null,
  created_at     bigint not null,
  expires_at     bigint not null,
  state          text not null default 'offered' check (state in ('offered', 'token', 'issued')),
  token_at       bigint,
  issued_at      bigint,
  holder         text check (holder is null or char_length(holder) <= 4096),
  attempts       integer not null default 0 check (attempts >= 0),
  unique (tenant_id, id),
  foreign key (tenant_id, credential_id) references inst.credentials (tenant_id, id) on delete cascade
);
create index if not exists credential_offers_credential on inst.credential_offers (tenant_id, credential_id, created_at desc);

-- an offer is for its credential's holder, whoever makes it (phase-5 review S1-18: row-level security does not tie the
-- two columns; this does, for every role)
create or replace function inst.credential_offer_holder() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.credentials c where c.tenant_id = new.tenant_id and c.id = new.credential_id
                                                     and c.person_id = new.person_id) then
    raise exception 'credential_offers: an offer is for its credential''s holder' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function inst.credential_offer_holder() from public;
drop trigger if exists credential_offers_holder on inst.credential_offers;
create trigger credential_offers_holder before insert on inst.credential_offers for each row execute function inst.credential_offer_holder();

-- ── places in the status lists ───────────────────────────────────────────────────────────────────────────────────────

-- a free place in the institution's status lists for a credential or a transcript (phase-5 review S1-09, S1-14): counted
-- over every credential and transcript of the institution, whoever asks (row-level security would hide another unit's);
-- the first list under three quarters full, else a new one; the index at random (the Bitstring Status List's advice
-- against correlation). The place itself is held by an advisory lock of that one place to the end of the transaction:
-- another issue that draws the same place before this one is saved skips it, and once it is saved the row is seen; so
-- two issues never take one place, and an issue never waits for another (phase-5 review 2 S1-R2-12: a sweep that signs
-- and prints a page of credentials no longer holds up every other issue of the institution). Internal: no caller is
-- granted it; inst.cred_take_place asks it for a member, 066's fill below for the transcripts issued before places.
create or replace function inst.status_place_pick(p_tenant text, p_size integer) returns jsonb
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  v_list integer;
  v_index integer;
begin
  select u.list into v_list from (
      select status_list as list from inst.credentials where tenant_id = p_tenant
      union all select status_list from inst.transcripts where tenant_id = p_tenant and status_list is not null) u
    group by u.list having count(*) < p_size * 3 / 4 order by u.list limit 1;
  if v_list is null then
    select coalesce(max(u.list), 0) + 1 into v_list from (
      select status_list as list from inst.credentials where tenant_id = p_tenant
      union all select status_list from inst.transcripts where tenant_id = p_tenant) u;
  end if;
  for i in 1..64 loop
    v_index := (('x' || substr(md5(gen_random_uuid()::text), 1, 8))::bit(32)::bigint % p_size)::integer;
    if pg_try_advisory_xact_lock(hashtextextended('inst.status_place:' || p_tenant || ':' || v_list || ':' || v_index, 0))
       and not exists (select 1 from inst.credentials where tenant_id = p_tenant and status_list = v_list and status_index = v_index)
       and not exists (select 1 from inst.transcripts where tenant_id = p_tenant and status_list = v_list and status_index = v_index) then
      return jsonb_build_object('list', v_list, 'index', v_index);
    end if;
  end loop;
  raise exception 'status_place_pick: no free place found' using errcode = 'check_violation';
end $$;
revoke all on function inst.status_place_pick(text, integer) from public;

-- the same for the app: only a member of the institution asks; the answer names no credential
create or replace function inst.cred_take_place(p_tenant text, p_size integer) returns jsonb
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
begin
  if not inst.person_holds(p_tenant) then raise exception 'cred_take_place: not a member' using errcode = 'insufficient_privilege'; end if;
  return inst.status_place_pick(p_tenant, p_size);
end $$;
revoke all on function inst.cred_take_place(text, integer) from public;

-- the classes each of these learners is or was enrolled in as a learner, for any member of the institution (ids only, as
-- inst.learner_places): whether a caller teaches every class a learner's grades come from is one read for a page of
-- learners, not two per learner (phase-5 review 2 S1-R2-11)
create or replace function inst.cred_learner_classes(p_tenant text, p_people text[]) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select case when not inst.person_holds(p_tenant) then '{}'::jsonb else
    coalesce((select jsonb_object_agg(x.person_id, x.classes) from (
      select e.person_id, jsonb_agg(distinct e.class_id) as classes from inst.enrolments e
       where e.tenant_id = p_tenant and e.person_id = any (p_people) and e.role = 'learner' and e.class_id is not null
       group by e.person_id) x), '{}'::jsonb)
  end
$$;
revoke all on function inst.cred_learner_classes(text, text[]) from public;

-- the transcripts issued before they had places (a database that ran the first 064, phase-5 review 2 S1-R2-01): each is
-- given one, oldest first, and the two columns become not null. Runs once in effect: afterwards no row lacks a place.
do $$
declare
  r record;
  p jsonb;
begin
  for r in select t.id, t.tenant_id from inst.transcripts t where t.status_list is null or t.status_index is null
            order by t.tenant_id, t.issued_at, t.id for update loop
    p := inst.status_place_pick(r.tenant_id, 131072);
    update inst.transcripts set status_list = (p ->> 'list')::integer, status_index = (p ->> 'index')::integer where id = r.id;
  end loop;
  alter table inst.transcripts alter column status_list set not null, alter column status_index set not null;
end $$;

-- ── the automatic sweep (the worker's, phase-5 review S1-05) ─────────────────────────────────────────────────────────

-- the micro-credentials awarded automatically (auto, review), active, of active tenants, whose daily sweep is due,
-- claimed (marked swept now; another replica skips those locked), the oldest first; the worker then sweeps each as the
-- person who defined it last (the operation checks that they still may)
create or replace function inst.cred_sweep_claim(p_now bigint, p_every bigint, p_limit integer)
  returns table (tenant_id text, micro_id text, updated_by text)
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
#variable_conflict use_column
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    with due as (
      select m.id from inst.micro_credentials m
       where m.status = 'active' and m.award_mode in ('auto', 'review') and coalesce(m.swept_at, 0) <= p_now - p_every
         and exists (select 1 from inst.tenants t where t.id = m.tenant_id and t.status = 'active' and t.enabled)
       order by coalesce(m.swept_at, 0), m.id
       limit greatest(0, least(p_limit, 200))
       for update of m skip locked)
    update inst.micro_credentials m set swept_at = p_now from due where m.id = due.id
    returning m.tenant_id, m.id, m.updated_by;
end $$;
revoke all on function inst.cred_sweep_claim(bigint, bigint, integer) from public;

-- a tenant's micro-credentials awarded automatically, to sweep for the learners an event names
create or replace function inst.cred_sweep_micros(p_tenant text)
  returns table (tenant_id text, micro_id text, updated_by text)
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
#variable_conflict use_column
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select m.tenant_id, m.id, m.updated_by from inst.micro_credentials m
     where m.tenant_id = p_tenant and m.status = 'active' and m.award_mode in ('auto', 'review')
       and exists (select 1 from inst.tenants t where t.id = m.tenant_id and t.status = 'active' and t.enabled)
     order by m.id;
end $$;
revoke all on function inst.cred_sweep_micros(text) from public;

-- ── what nobody may ask (wallets, verifiers, the public check page) ──────────────────────────────────────────────────

-- the public check of a credential or a transcript by its code: what it is, who issued it, when, whether it was revoked
-- (and why), the holder's name only for the API to compare or reduce to initials, and what lets the API check the
-- signature again; nothing else of the learner
create or replace function inst.cred_public(p_id text) returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare
  c inst.credentials%rowtype;
  t inst.transcripts%rowtype;
  n text;
begin
  if p_id ~ '^cr_[A-Za-z0-9_-]{16,64}$' then
    select * into c from inst.credentials where id = p_id;
    if c.id is null then return null; end if;
    select name into n from inst.tenants where id = c.tenant_id;
    return jsonb_build_object('kind', 'credential', 'id', c.id, 'tenantId', c.tenant_id, 'issuer', n,
      'title', c.achievement ->> 'name', 'holderName', c.holder_name, 'issuedAt', c.issued_at, 'validFrom', c.valid_from,
      'validUntil', c.valid_until, 'revokedAt', c.revoked_at, 'revokeReason', c.revoke_reason, 'supersededBy', null, 'vc', c.vc,
      'transcript', null, 'pdfDigest', c.pdf_digest);
  elsif p_id ~ '^tr_[A-Za-z0-9_-]{6,64}$' and to_regclass('inst.transcripts') is not null then
    select * into t from inst.transcripts where id = p_id;
    if t.id is null then return null; end if;
    -- a transcript emptied by the erasure of its learner (006) answers only that it was revoked
    select name into n from inst.tenants where id = t.tenant_id;
    return jsonb_build_object('kind', 'transcript', 'id', t.id, 'tenantId', t.tenant_id,
      'issuer', coalesce(t.snapshot ->> 'institution', n),
      'title', coalesce((t.snapshot -> 'words' ->> 'title') || ' · ' || (t.snapshot -> 'programme' ->> 'name'), ''),
      'holderName', coalesce(t.snapshot ->> 'learnerName', ''), 'issuedAt', t.issued_at, 'validFrom', t.issued_at, 'validUntil', null,
      'revokedAt', t.revoked_at, 'revokeReason', t.revoke_reason, 'supersededBy', t.superseded_by, 'vc', null,
      'transcript', jsonb_build_object('digest', t.digest, 'kid', t.sig_kid, 'value', t.sig_value), 'pdfDigest', t.pdf_digest);
  end if;
  return null;
end $$;
revoke all on function inst.cred_public(text) from public;

-- the issuer's public name, for an institution that has issued a credential or a transcript (else nothing: no list of
-- institutions), with its time zone and country: the day its documents print, also for a holder who has left (phase-5
-- review S1-06)
create or replace function inst.cred_issuer(p_tenant text) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select jsonb_build_object('name', t.name, 'timeZone', (select s.time_zone from inst.org_settings s where s.tenant_id = t.id),
                            'country', t.country) from inst.tenants t
   where t.id = p_tenant and (exists (select 1 from inst.credentials c where c.tenant_id = t.id)
                              or exists (select 1 from inst.transcripts r where r.tenant_id = t.id));
$$;
revoke all on function inst.cred_issuer(text) from public;

-- the revoked indexes of a status list, credentials' and transcripts' (null: the institution has no such list); nothing
-- about whose
create or replace function inst.cred_revoked(p_tenant text, p_list integer) returns integer[]
  language sql stable security definer set search_path = inst, pg_temp as $$
  select case when exists (select 1 from inst.credentials c where c.tenant_id = p_tenant and c.status_list = p_list)
                 or exists (select 1 from inst.transcripts r where r.tenant_id = p_tenant and r.status_list = p_list)
    then coalesce((select array_agg(x.i order by x.i) from (
                      select c.status_index as i from inst.credentials c
                       where c.tenant_id = p_tenant and c.status_list = p_list and c.revoked_at is not null
                      union all select r.status_index from inst.transcripts r
                       where r.tenant_id = p_tenant and r.status_list = p_list and r.revoked_at is not null) x), '{}'::integer[])
    else null end;
$$;
revoke all on function inst.cred_revoked(text, integer) from public;

-- a wallet fetching an offer by its reference: the offer of a pre-authorized code (its SHA-256) while it waits, in time,
-- the credential not revoked: which institution, which configurations, whether a transaction code is asked; nothing else
create or replace function inst.cred_offer_peek(p_code_hash text, p_now bigint) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select jsonb_build_object('tenantId', o.tenant_id, 'configurations', to_jsonb(o.configurations),
                            'txCode', o.tx_code_hash is not null, 'expiresAt', o.expires_at)
    from inst.credential_offers o
   where o.code_hash = p_code_hash and o.state = 'offered' and o.expires_at > p_now
     and not exists (select 1 from inst.credentials c where c.tenant_id = o.tenant_id and c.id = o.credential_id and c.revoked_at is not null);
$$;
revoke all on function inst.cred_offer_peek(text, bigint) from public;

-- the token endpoint: a pre-authorized code (its SHA-256) for an access token, once, in time, the credential not revoked;
-- a wrong transaction code counts, and after five the offer stops answering
-- (phase-5 review S1-16: only at the issuer the offer is for; a code sent to another issuer's endpoint is not touched)
drop function if exists inst.cred_offer_take(text, text, bigint, integer);
create or replace function inst.cred_offer_take(p_tenant text, p_code_hash text, p_tx_hash text, p_now bigint, p_max_attempts integer) returns jsonb
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  o inst.credential_offers%rowtype;
begin
  select * into o from inst.credential_offers where code_hash = p_code_hash and tenant_id = p_tenant for update;
  if o.id is null or o.state <> 'offered' or o.expires_at <= p_now or o.attempts >= p_max_attempts
     or exists (select 1 from inst.credentials c where c.tenant_id = o.tenant_id and c.id = o.credential_id and c.revoked_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if o.tx_code_hash is not null and p_tx_hash is null then return jsonb_build_object('ok', false, 'reason', 'tx_needed'); end if;
  if o.tx_code_hash is null and p_tx_hash is not null then return jsonb_build_object('ok', false, 'reason', 'tx_unexpected'); end if;
  if o.tx_code_hash is not null and o.tx_code_hash <> p_tx_hash then
    update inst.credential_offers set attempts = attempts + 1 where id = o.id;
    return jsonb_build_object('ok', false, 'reason', 'tx_code');
  end if;
  update inst.credential_offers set state = 'token', token_at = p_now where id = o.id;
  return jsonb_build_object('ok', true, 'offerId', o.id, 'tenantId', o.tenant_id, 'configurations', to_jsonb(o.configurations));
end $$;
revoke all on function inst.cred_offer_take(text, text, text, bigint, integer) from public;

-- the credential endpoint: an offer whose token was given (within p_token_ttl) issues its copy to the holder's key, once
create or replace function inst.cred_offer_redeem(p_offer text, p_holder text, p_now bigint, p_token_ttl bigint) returns jsonb
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  o inst.credential_offers%rowtype;
  c inst.credentials%rowtype;
begin
  select * into o from inst.credential_offers where id = p_offer for update;
  if o.id is null or o.state <> 'token' or o.token_at + p_token_ttl <= p_now then return null; end if;
  select * into c from inst.credentials where tenant_id = o.tenant_id and id = o.credential_id;
  if c.id is null or c.revoked_at is not null then return null; end if;
  update inst.credential_offers set state = 'issued', issued_at = p_now, holder = p_holder where id = o.id;
  return jsonb_build_object('offerId', o.id, 'tenantId', o.tenant_id, 'credentialId', c.id, 'vc', c.vc,
                            'configurations', to_jsonb(o.configurations));
end $$;
revoke all on function inst.cred_offer_redeem(text, text, bigint, bigint) from public;

-- ── the switch `credentials` (039) and the kinds of notification (010) ───────────────────────────────────────────────
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['credentials']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.notifications', 'notifications_kind_check')
    || array['cred.issued', 'cred.revoked', 'integ.lti_platform']) x);
  execute 'alter table inst.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table inst.notifications add constraint notifications_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

-- a notification gets its deliveries from the person's own choices (010_notify.sql), now with this file's kinds (and LTI's notice of a platform registered, S1-13): before a
-- person chooses, e-mail for every kind DEFAULT_CHANNELS (src/contracts/notify.ts) sends by e-mail
create or replace function inst.notification_plan() returns trigger
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  p inst.notify_prefs%rowtype;
  chans jsonb;
  c text;
begin
  select * into p from inst.notify_prefs where person_id = new.person_id;
  chans := coalesce(p.channels -> new.kind,
                    case when new.kind in ('share.proposed', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder', 'comm.announcement', 'comm.message', 'office.booked', 'office.cancelled', 'office.reminder', 'grades.report', 'tdev.observation', 'wellbeing.escalated', 'wellbeing.contact', 'cred.issued', 'cred.revoked', 'integ.lti_platform') then '["email"]'::jsonb else '[]'::jsonb end);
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

alter table inst.micro_credentials enable row level security;
alter table inst.credentials enable row level security;
alter table inst.credential_awards enable row level security;
alter table inst.credential_offers enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.micro_credentials, inst.credential_awards to noema_app';
    execute 'revoke delete, truncate on inst.micro_credentials, inst.credential_awards from noema_app';
    execute 'grant select, insert on inst.credentials, inst.credential_offers to noema_app';
    execute 'grant update (revoked_at, revoked_by, revoke_reason, revoke_note) on inst.credentials to noema_app';
    execute 'revoke delete, truncate on inst.credentials, inst.credential_offers from noema_app';
    execute 'grant execute on function inst.cred_public(text), inst.cred_issuer(text), inst.cred_revoked(text, integer), '
         || 'inst.cred_offer_peek(text, bigint), inst.cred_offer_take(text, text, text, bigint, integer), inst.cred_take_place(text, integer), inst.cred_offer_redeem(text, text, bigint, bigint), '
         || 'inst.cred_learner_classes(text, text[]) to noema_app';
  end if;
end $$;

-- the worker's functions belong to noema_worker when it exists (028's rule, WORKER_FUNCTIONS), else to the shared noema_app
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_worker') then
    execute 'grant execute on function inst.cred_sweep_claim(bigint, bigint, integer), inst.cred_sweep_micros(text) to noema_worker';
  elsif exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.cred_sweep_claim(bigint, bigint, integer), inst.cred_sweep_micros(text) to noema_app';
  end if;
end $$;
