-- noema-api: content quality from mistakes (plan LX-QUAL, docs/adr/048): the statistics of each exercise and its options
-- per class and per tenant, worked out by the worker from the answers learners share (009_share.sql, raw answer.given
-- events). A read model: only the worker writes it (the functions below, refused to a person), a class's teachers and
-- the tenant's managers read it (generated policies, 090_policies.sql). No row names a learner: counts and shares only,
-- for exercises answered by five learners or more. Runs after the files numbered before it and before 090_policies.sql,
-- with 006_retention.sql again. Idempotent: safe to run again. Needs 002 to 009.

-- a scope's latest analysis: a class (class_id) or the whole tenant (class_id null), one subject
create table if not exists inst.item_stats_scopes (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  class_id     text,
  subject      text not null check (char_length(subject) between 1 and 120),
  learners     integer not null check (learners >= 0),
  answers      integer not null check (answers >= 0),
  hidden       integer not null check (hidden >= 0),
  rounds       integer not null check (rounds between 0 and 10),
  -- the newest shared answer read (received_at); -1: to be worked out again (an erasure took answers away)
  through      bigint not null,
  computed_at  bigint not null,
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create unique index if not exists item_stats_scopes_key on inst.item_stats_scopes (tenant_id, coalesce(class_id, ''), subject);

-- each exercise's statistics in a scope (basis points: 10 000 is 1)
create table if not exists inst.item_stats (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  class_id     text,
  subject      text not null check (char_length(subject) between 1 and 120),
  item         text not null check (char_length(item) between 1 and 200),
  n            integer not null check (n >= 5),
  p            integer not null check (p between 0 and 10000),
  d            integer not null check (d between -10000 and 10000),
  median_ms    integer check (median_ms is null or median_ms >= 0),
  helped       integer not null check (helped between 0 and 10000),
  options      jsonb not null default '[]' check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 50),
  flags        text[] not null default '{}' check (flags <@ array['unused', 'chosen_by_best', 'negative_discrimination', 'leak_suspect', 'help_first']),
  voided       boolean not null default false,
  computed_at  bigint not null,
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create unique index if not exists item_stats_key on inst.item_stats (tenant_id, coalesce(class_id, ''), subject, item);
create index if not exists item_stats_flagged on inst.item_stats (tenant_id, subject) where cardinality(flags) > 0;

-- the worker's own functions: never a person's (they read every learner's shared answers to count them)
create or replace function inst.item_stats_due(p_limit integer)
returns table (tenant_id text, class_id text, subject text)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    with s as (
      select e.tenant_id, e.class_id, e.subject, max(e.received_at) as last
        from inst.shared_events e
       where e.type = 'answer.given' and e.detail = 'raw' and e.subject is not null and e.item is not null and e.class_id is not null
       group by e.tenant_id, e.class_id, e.subject
      union all
      select e.tenant_id, null::text, e.subject, max(e.received_at)
        from inst.shared_events e
       where e.type = 'answer.given' and e.detail = 'raw' and e.subject is not null and e.item is not null
       group by e.tenant_id, e.subject
    ), due as (
      select s.tenant_id, s.class_id, s.subject, s.last as at
        from s left join inst.item_stats_scopes c
          on c.tenant_id = s.tenant_id and coalesce(c.class_id, '') = coalesce(s.class_id, '') and c.subject = s.subject
       where c.tenant_id is null or s.last > c.through
      union
      -- marked to be worked out again, with answers left or none
      select c.tenant_id, c.class_id, c.subject, -1 from inst.item_stats_scopes c where c.through < 0
    )
    select due.tenant_id, due.class_id, due.subject from due
     group by due.tenant_id, due.class_id, due.subject
     order by min(due.at), due.tenant_id, due.subject limit greatest(1, p_limit);
end $$;

create or replace function inst.item_stats_answers(p_tenant text, p_class text, p_subject text)
returns table (person_id text, item text, hlc text, data jsonb, received_at bigint)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    select e.person_id, e.item, e.hlc, e.data, e.received_at
      from inst.shared_events e
     where e.tenant_id = p_tenant and (p_class is null or e.class_id = p_class) and e.subject = p_subject
       and e.type = 'answer.given' and e.detail = 'raw' and e.item is not null
     order by e.hlc, e.event_id;
end $$;

create or replace function inst.item_stats_current(p_tenant text, p_class text, p_subject text)
returns setof inst.item_stats
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query select * from inst.item_stats s
    where s.tenant_id = p_tenant and coalesce(s.class_id, '') = coalesce(p_class, '') and s.subject = p_subject;
end $$;

-- replace a scope's analysis: its exercises (a JSON array of rows) and the scope's line
create or replace function inst.item_stats_save(p_tenant text, p_class text, p_subject text, p_scope jsonb, p_items jsonb)
returns integer
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare n integer;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  -- one worker at a time per scope
  perform pg_advisory_xact_lock(hashtextextended('inst.item_stats:' || p_tenant || ':' || coalesce(p_class, '') || ':' || p_subject, 0));
  delete from inst.item_stats s
   where s.tenant_id = p_tenant and coalesce(s.class_id, '') = coalesce(p_class, '') and s.subject = p_subject;
  insert into inst.item_stats (tenant_id, class_id, subject, item, n, p, d, median_ms, helped, options, flags, voided, computed_at)
  select p_tenant, p_class, p_subject, x.item, x.n, x.p, x.d, x.median_ms, x.helped, coalesce(x.options, '[]'),
         coalesce(x.flags, '{}'), coalesce(x.voided, false), (p_scope ->> 'computed_at')::bigint
    from jsonb_to_recordset(p_items) as x(item text, n integer, p integer, d integer, median_ms integer, helped integer,
                                          options jsonb, flags text[], voided boolean);
  get diagnostics n = row_count;
  delete from inst.item_stats_scopes c
   where c.tenant_id = p_tenant and coalesce(c.class_id, '') = coalesce(p_class, '') and c.subject = p_subject;
  insert into inst.item_stats_scopes (tenant_id, class_id, subject, learners, answers, hidden, rounds, through, computed_at)
  values (p_tenant, p_class, p_subject, (p_scope ->> 'learners')::integer, (p_scope ->> 'answers')::integer,
          (p_scope ->> 'hidden')::integer, (p_scope ->> 'rounds')::integer, (p_scope ->> 'through')::bigint,
          (p_scope ->> 'computed_at')::bigint);
  return n;
end $$;

revoke all on function inst.item_stats_due(integer) from public;
revoke all on function inst.item_stats_answers(text, text, text) from public;
revoke all on function inst.item_stats_current(text, text, text) from public;
revoke all on function inst.item_stats_save(text, text, text, jsonb, jsonb) from public;

alter table inst.item_stats_scopes enable row level security;
alter table inst.item_stats enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- read only: the worker writes through its functions
    execute 'grant select on inst.item_stats_scopes, inst.item_stats to noema_app';
    execute 'revoke insert, update, delete on inst.item_stats_scopes, inst.item_stats from noema_app';
    execute 'grant execute on function inst.item_stats_due(integer) to noema_app';
    execute 'grant execute on function inst.item_stats_answers(text, text, text) to noema_app';
    execute 'grant execute on function inst.item_stats_current(text, text, text) to noema_app';
    execute 'grant execute on function inst.item_stats_save(text, text, text, jsonb, jsonb) to noema_app';
  end if;
end $$;
