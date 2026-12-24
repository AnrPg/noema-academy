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

-- the scopes with answers the worker has not analysed yet (S2-14: the worker no longer scans every shared answer on
-- every pass). A new raw answer marks its class's scope and its tenant's (the trigger below) with a fresh number from a
-- sequence; reading a scope's answers notes the number it saw (`read_seq`), and saving the analysis clears the mark only
-- if no answer came since (`seq = read_seq`), so an answer committed late, whatever its time, is analysed on the next
-- pass. Nobody but the worker's functions reads or writes it. No row names a learner.
create sequence if not exists inst.item_stats_dirty_seq;
do $$ begin
  if to_regclass('inst.item_stats_dirty') is null then
    create table inst.item_stats_dirty (
      tenant_id  text not null references inst.tenants (id) on delete cascade,
      -- '' for the whole tenant
      class_key  text not null,
      subject    text not null check (char_length(subject) between 1 and 120),
      seq        bigint not null,
      read_seq   bigint,
      at         bigint not null,
      primary key (tenant_id, class_key, subject)
    );
    -- once, when the table is made: the scopes with answers newer than their analysis, as the scan before it found them
    insert into inst.item_stats_dirty (tenant_id, class_key, subject, seq, at)
    select s.tenant_id, s.class_key, s.subject, nextval('inst.item_stats_dirty_seq'), s.last
      from (select e.tenant_id, coalesce(e.class_id, '') as class_key, e.subject, max(e.received_at) as last
              from inst.shared_events e
             where e.type = 'answer.given' and e.detail = 'raw' and e.subject is not null and e.item is not null
               and e.class_id is not null
             group by e.tenant_id, e.class_id, e.subject
            union all
            select e.tenant_id, '', e.subject, max(e.received_at)
              from inst.shared_events e
             where e.type = 'answer.given' and e.detail = 'raw' and e.subject is not null and e.item is not null
             group by e.tenant_id, e.subject) s
      left join inst.item_stats_scopes c
        on c.tenant_id = s.tenant_id and coalesce(c.class_id, '') = s.class_key and c.subject = s.subject
     where c.tenant_id is null or s.last > c.through;
  end if;
end $$;
alter table inst.item_stats_dirty enable row level security;

create or replace function inst.item_stats_mark() returns trigger
  language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if new.type = 'answer.given' and new.detail = 'raw' and new.subject is not null and new.item is not null then
    insert into inst.item_stats_dirty as d (tenant_id, class_key, subject, seq, at)
    select new.tenant_id, k, new.subject, nextval('inst.item_stats_dirty_seq'), new.received_at
      from unnest(case when new.class_id is null then array[''] else array[new.class_id, ''] end) k
    on conflict (tenant_id, class_key, subject)
      do update set seq = excluded.seq, at = least(d.at, excluded.at);
  end if;
  return null;
end $$;
revoke all on function inst.item_stats_mark() from public;
drop trigger if exists item_stats_mark on inst.shared_events;
create trigger item_stats_mark after insert on inst.shared_events for each row execute function inst.item_stats_mark();

-- the worker's own functions: never a person's (they read every learner's shared answers to count them)
create or replace function inst.item_stats_due(p_limit integer)
returns table (tenant_id text, class_id text, subject text)
language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  return query
    with due as (
      select d.tenant_id, nullif(d.class_key, '') as class_id, d.subject, d.at from inst.item_stats_dirty d
      union all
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
  -- the mark this read covers: saving clears it only if no answer came since (it waits for an answer being written)
  update inst.item_stats_dirty d set read_seq = d.seq
   where d.tenant_id = p_tenant and d.class_key = coalesce(p_class, '') and d.subject = p_subject;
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
  delete from inst.item_stats_dirty d
   where d.tenant_id = p_tenant and d.class_key = coalesce(p_class, '') and d.subject = p_subject and d.seq = d.read_seq;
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
    execute 'revoke all on inst.item_stats_dirty from noema_app';
    execute 'grant execute on function inst.item_stats_due(integer) to noema_app';
    execute 'grant execute on function inst.item_stats_answers(text, text, text) to noema_app';
    execute 'grant execute on function inst.item_stats_current(text, text, text) to noema_app';
    execute 'grant execute on function inst.item_stats_save(text, text, text, jsonb, jsonb) to noema_app';
  end if;
end $$;
