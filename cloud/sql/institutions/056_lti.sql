-- noema-api: LTI 1.3 Advantage (plan U1-LTI, docs/adr/092). The learning platforms a tenant registers (LtiPlatform) and
-- the deployments it answers for (LtiDeployment); the links of a platform's users to people and of its courses to
-- classes; the line items tying an assignment to the platform's gradebook column (LineItem); the verified launches that
-- wait for the app to take them (each launch's nonce once: a second launch with it is a replay); and the outbox of
-- scores the worker sends, with retry. A tenant's managers keep platforms and links (a launch acts for the manager who
-- registered its platform); a person reads their own launch and link; a class's teachers read its course link and line
-- items and queue its scores (policies generated into 090_policies.sql from src/contracts/authz.ts). A caller who is
-- nobody yet asks inst.lti_platform_find which platform a login names; the worker claims and finishes scores through
-- inst.lti_score_claim, inst.lti_score_finish and inst.lti_score_release (security definer). Runs after 055 and before 090_policies.sql.
-- Idempotent: safe to run again. Needs 002 to 055.

create table if not exists inst.lti_platforms (
  id             text not null unique check (id ~ '^lp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id      text not null references inst.tenants (id) on delete cascade,
  issuer         text not null check (char_length(issuer) between 1 and 2000),
  client_id      text not null check (char_length(client_id) between 1 and 255),
  auth_login_url text not null check (auth_login_url ~ '^https://'),
  auth_token_url text not null check (auth_token_url ~ '^https://'),
  jwks_url       text not null check (jwks_url ~ '^https://'),
  token_audience text check (token_audience is null or char_length(token_audience) between 1 and 2000),
  registered_by  text not null,
  status         text not null check (status in ('active', 'disabled')),
  revision       integer not null check (revision >= 1),
  created_at     bigint not null,
  updated_at     bigint not null,
  primary key (tenant_id, id),
  unique (issuer, client_id)
);

create table if not exists inst.lti_deployments (
  tenant_id     text not null,
  platform_id   text not null,
  deployment_id text not null check (deployment_id ~ '^[\x21-\x7e]{1,255}$'),
  created_at    bigint not null,
  primary key (platform_id, deployment_id),
  foreign key (tenant_id, platform_id) references inst.lti_platforms (tenant_id, id) on delete cascade
);

create table if not exists inst.lti_users (
  tenant_id      text not null,
  platform_id    text not null,
  sub            text not null check (sub ~ '^[\x21-\x7e]{1,255}$'),
  person_id      text not null,
  created_at     bigint not null,
  last_launch_at bigint not null,
  primary key (platform_id, sub),
  foreign key (tenant_id, platform_id) references inst.lti_platforms (tenant_id, id) on delete cascade
);
create index if not exists lti_users_person on inst.lti_users (tenant_id, person_id);

create table if not exists inst.lti_contexts (
  tenant_id       text not null,
  platform_id     text not null,
  context_id      text not null check (context_id ~ '^[\x21-\x7e]{1,255}$'),
  class_id        text not null,
  memberships_url text check (memberships_url is null or memberships_url ~ '^https://'),
  line_items_url  text check (line_items_url is null or line_items_url ~ '^https://'),
  ags_scopes      text[] not null default '{}',
  created_at      bigint not null,
  updated_at      bigint not null,
  primary key (platform_id, context_id),
  foreign key (tenant_id, platform_id) references inst.lti_platforms (tenant_id, id) on delete cascade
);
create index if not exists lti_contexts_class on inst.lti_contexts (tenant_id, class_id);

create table if not exists inst.lti_line_items (
  id            text not null unique check (id ~ '^lli_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  platform_id   text not null,
  class_id      text not null,
  context_id    text not null,
  assignment_id text not null,
  line_item_url text check (line_item_url is null or line_item_url ~ '^https://'),
  label         text not null check (char_length(label) between 1 and 200),
  score_maximum integer not null check (score_maximum between 1 and 100000),
  created_at    bigint not null,
  updated_at    bigint not null,
  primary key (tenant_id, id),
  unique (tenant_id, class_id, assignment_id),
  foreign key (tenant_id, platform_id) references inst.lti_platforms (tenant_id, id) on delete cascade
);

create table if not exists inst.lti_launches (
  id          text not null unique check (id ~ '^ll_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null,
  platform_id text not null,
  nonce       text not null check (char_length(nonce) between 16 and 200),
  person_id   text,
  -- LaunchFacts (src/contracts/lti.ts): what the verified id_token said, in the domain's words
  facts       jsonb not null check (jsonb_typeof(facts) = 'object'),
  created_at  bigint not null,
  expires_at  bigint not null,
  used_at     bigint,
  class_id    text,
  answered_at bigint,
  primary key (tenant_id, id),
  unique (platform_id, nonce),
  foreign key (tenant_id, platform_id) references inst.lti_platforms (tenant_id, id) on delete cascade
);
create index if not exists lti_launches_old on inst.lti_launches (tenant_id, created_at);

-- a launch's facts never change once verified (the app may update only used_at, class_id and answered_at: the grants
-- below), and only the tenant's managers (the platform's registrar takes it) set used_at and class_id; the person whose
-- launch it is sets only answered_at (phase-5 review S1-18)
create or replace function inst.lti_launch_kept() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user::text = 'noema_app'
     and (new.used_at is distinct from old.used_at or new.class_id is distinct from old.class_id)
     and not inst.person_holds(old.tenant_id, array['owner', 'admin']) then
    raise exception 'lti_launches: only the platform''s registrar takes a launch' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists lti_launches_kept on inst.lti_launches;
create trigger lti_launches_kept before update on inst.lti_launches for each row execute function inst.lti_launch_kept();

create table if not exists inst.lti_scores (
  id           text not null unique check (id ~ '^lsc_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null,
  platform_id  text not null,
  line_item_id text not null,
  class_id     text not null,
  learner_id   text not null,
  user_sub     text not null,
  score        integer not null check (score between 0 and 10000),
  entry_id     text not null,
  status       text not null check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts     integer not null default 0 check (attempts >= 0),
  next_at      bigint not null,
  http_status  integer,
  error        text check (error is null or char_length(error) <= 500),
  requested_by text not null,
  created_at   bigint not null,
  updated_at   bigint not null,
  primary key (tenant_id, id),
  foreign key (tenant_id, line_item_id) references inst.lti_line_items (tenant_id, id) on delete cascade
);
create index if not exists lti_scores_due on inst.lti_scores (next_at) where status in ('pending', 'sending');
create index if not exists lti_scores_line on inst.lti_scores (tenant_id, line_item_id, created_at desc);

-- nobody writes in their own name while their data in the tenant is being erased (042's trigger)
drop trigger if exists lti_platforms_erasing on inst.lti_platforms;
create trigger lti_platforms_erasing before insert or update on inst.lti_platforms
  for each row execute function inst.school_write_allowed('registered_by');
drop trigger if exists lti_scores_erasing on inst.lti_scores;
create trigger lti_scores_erasing before insert on inst.lti_scores
  for each row execute function inst.school_write_allowed('requested_by');

-- the tenant's feature switch (docs/adr/016): feature 'lti', added to what the switches accept (every other stays)
do $$
declare
  v text[];
begin
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['lti']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

create or replace function inst.lti_on(p_tenant text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select coalesce((select value <> 'false'::jsonb from inst.platform_settings where key = 'lti.enabled'), true)
     and coalesce((select enabled from inst.feature_switches where tenant_id = p_tenant and feature = 'lti'), true)
     and exists (select 1 from inst.tenants t where t.id = p_tenant and t.status = 'active' and t.enabled)
$$;

-- a login or a launch: the active platform of this issuer and client id, while its tenant's switch is on, with its
-- deployment ids (nothing else of the tenant)
create or replace function inst.lti_platform_find(p_issuer text, p_client text) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  -- a login may leave client_id out: then the issuer's only active platform (none when there are several)
  with m as (
    select p.* from inst.lti_platforms p
     where p.issuer = p_issuer and (p_client is null or p.client_id = p_client) and p.status = 'active' and inst.lti_on(p.tenant_id))
  select jsonb_build_object('platform', to_jsonb(p), 'deployments',
           coalesce((select jsonb_agg(d.deployment_id order by d.deployment_id) from inst.lti_deployments d where d.platform_id = p.id), '[]'::jsonb))
    from m p
   where (select count(*) from m) = 1
$$;

-- is this issuer and client id another platform's (any tenant's)? asked before a platform is kept, so a clash is a
-- refusal with its reason, not a failed statement
create or replace function inst.lti_issuer_taken(p_issuer text, p_client text, p_id text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.lti_platforms where issuer = p_issuer and client_id = p_client and id <> p_id)
$$;

-- the worker: the scores that are due (or claimed 10 minutes ago by a worker that stopped), of active platforms of
-- tenants whose switch is on, oldest first, each claimed for one more try, with what sending it needs
-- (phase-5 review S1-12) at most p_per of one platform per claim, so one platform's backlog does not fill it; p_platform
-- (phase-5 review 2 S1-R2-08): only that platform's, so a platform that answers is claimed again within the run
drop function if exists inst.lti_score_claim(bigint, integer);
drop function if exists inst.lti_score_claim(bigint, integer, integer);
create or replace function inst.lti_score_claim(p_now bigint, p_limit integer, p_per integer, p_platform text) returns setof jsonb
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  s inst.lti_scores;
begin
  for s in
    select x.* from inst.lti_scores x
     where x.id in (
       select d.id from (
         select y.id, row_number() over (partition by y.platform_id order by y.next_at, y.id) as k
           from inst.lti_scores y
           join inst.lti_platforms p on p.id = y.platform_id and p.status = 'active'
          where ((y.status = 'pending' and y.next_at <= p_now) or (y.status = 'sending' and y.updated_at <= p_now - 600000))
            and (p_platform is null or y.platform_id = p_platform)
            and inst.lti_on(y.tenant_id)) d
        where d.k <= greatest(0, p_per))
       and ((x.status = 'pending' and x.next_at <= p_now) or (x.status = 'sending' and x.updated_at <= p_now - 600000))
     order by x.next_at, x.id
     limit greatest(0, least(p_limit, 500))
     for update of x skip locked
  loop
    update inst.lti_scores set status = 'sending', attempts = attempts + 1, updated_at = p_now where id = s.id returning * into s;
    return next jsonb_build_object(
      'score', to_jsonb(s),
      'platform', (select to_jsonb(p) from inst.lti_platforms p where p.id = s.platform_id),
      'line_item', (select to_jsonb(l) from inst.lti_line_items l where l.tenant_id = s.tenant_id and l.id = s.line_item_id),
      'line_items_url', (select c.line_items_url from inst.lti_line_items l join inst.lti_contexts c on c.platform_id = l.platform_id and c.context_id = l.context_id
                          where l.tenant_id = s.tenant_id and l.id = s.line_item_id));
  end loop;
end $$;

-- a claimed score put back untried (its platform stopped answering in this run): pending at p_retry, the try not counted
create or replace function inst.lti_score_release(p_id text, p_attempt integer, p_at bigint, p_retry bigint) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
begin
  update inst.lti_scores set status = 'pending', attempts = attempts - 1, next_at = p_retry, updated_at = p_at
   where id = p_id and status = 'sending' and attempts = p_attempt;
  return found;
end $$;

-- what became of a claimed try (false: the claim is no longer this try's); a line item the platform made is kept
create or replace function inst.lti_score_finish(p_id text, p_attempt integer, p_status text, p_at bigint, p_retry bigint,
                                                 p_http integer, p_error text, p_line_item_url text) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  s inst.lti_scores;
begin
  if p_status not in ('pending', 'sent', 'failed') or (p_status = 'pending') <> (p_retry is not null) then return false; end if;
  update inst.lti_scores set status = p_status, next_at = coalesce(p_retry, next_at), http_status = p_http,
         error = left(p_error, 500), updated_at = p_at
   where id = p_id and status = 'sending' and attempts = p_attempt returning * into s;
  if not found then return false; end if;
  if p_line_item_url is not null and p_line_item_url ~ '^https://' then
    update inst.lti_line_items set line_item_url = p_line_item_url, updated_at = p_at
     where tenant_id = s.tenant_id and id = s.line_item_id and line_item_url is null;
  end if;
  return true;
end $$;

alter table inst.lti_platforms enable row level security;
alter table inst.lti_deployments enable row level security;
alter table inst.lti_users enable row level security;
alter table inst.lti_contexts enable row level security;
alter table inst.lti_line_items enable row level security;
alter table inst.lti_launches enable row level security;
alter table inst.lti_scores enable row level security;
revoke all on function inst.lti_on(text), inst.lti_platform_find(text, text), inst.lti_issuer_taken(text, text, text), inst.lti_score_claim(bigint, integer, integer, text),
  inst.lti_score_finish(text, integer, text, bigint, bigint, integer, text, text), inst.lti_score_release(text, integer, bigint, bigint) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.lti_platforms, inst.lti_users, inst.lti_contexts, inst.lti_line_items to noema_app';
    execute 'grant select, insert, delete on inst.lti_deployments to noema_app';
    execute 'grant select, insert, delete on inst.lti_launches to noema_app';
    execute 'revoke update on inst.lti_launches from noema_app';
    execute 'grant update (used_at, class_id, answered_at) on inst.lti_launches to noema_app';
    execute 'grant select, insert on inst.lti_scores to noema_app';
    execute 'revoke delete, truncate on inst.lti_platforms, inst.lti_users, inst.lti_contexts, inst.lti_line_items, inst.lti_scores from noema_app';
    execute 'revoke update on inst.lti_scores from noema_app';
    execute 'grant execute on function inst.lti_platform_find(text, text), inst.lti_issuer_taken(text, text, text) to noema_app';
  end if;
end $$;

-- the worker's functions belong to noema_worker when it exists (028's rule, WORKER_FUNCTIONS), else to the shared noema_app
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_worker') then
    execute 'grant execute on function inst.lti_score_claim(bigint, integer, integer, text), inst.lti_score_finish(text, integer, text, bigint, bigint, integer, text, text), inst.lti_score_release(text, integer, bigint, bigint) to noema_worker';
  elsif exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.lti_score_claim(bigint, integer, integer, text), inst.lti_score_finish(text, integer, text, bigint, bigint, integer, text, text), inst.lti_score_release(text, integer, bigint, bigint) to noema_app';
  end if;
end $$;
