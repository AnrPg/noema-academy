-- noema-api: fixes of the phase-2 review, round 2, for the feature servers (slice S2) that need the database. Runs after
-- 031_platform_r2.sql and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 030.

-- R2-S2-02, R2-S2-15: the pending-work board's window bounds the rows it reads, not only the assignments. An assignment
-- is read when it is due in the window (its own due time, an extension's, or with a variant's extra days), when an
-- asked-again version is due in it, or when work handed in waits for its grade; of those, a row is returned when the
-- learner's own due time is in the window (or there is none) or their work waits for its grade. Work handed in and
-- graded long ago no longer keeps an assignment, and its roster, on every read. Same signature and columns as 023.
create or replace function inst.pending_work(p_tenant text, p_classes text[], p_learner text, p_since bigint default null)
  returns table (tenant_id text, class_id text, assignment_id text, title text, learner_id text, due_at bigint,
                 late_policy jsonb, submission_id text, group_id text, status text, version smallint,
                 submitted_at bigint, late boolean, graded_version smallint, excused boolean)
  language sql stable set search_path = inst, pg_temp as $$
  with a as (
    select x.id, x.tenant_id, x.class_id, x.title, x.learners, x.due_at, x.late_policy
      from inst.assignments x
     where x.tenant_id = p_tenant and x.status = 'published'
       and (p_classes is null or x.class_id = any (p_classes))
       and (p_learner is null or x.learners is null or p_learner = any (x.learners))
       and (p_since is null or x.due_at >= p_since
            or exists (select 1 from inst.assignment_extensions e where e.assignment_id = x.id and e.due_at >= p_since)
            or exists (select 1 from inst.assignment_variants v
                        where v.assignment_id = x.id and inst.local_days(x.due_at, v.extra_days, inst.tenant_zone(x.tenant_id)) >= p_since)
            or exists (select 1 from inst.submissions s
                        where s.assignment_id = x.id
                          and ((s.status = 'submitted'
                                and not exists (select 1 from inst.submission_grades gg
                                                 where gg.submission_id = s.id and gg.version >= s.version))
                               or (s.status <> 'submitted' and s.version > 1 and (s.due_at is null or s.due_at >= p_since)))))
  ), roster as (
    select a.id as aid, l as lid from a cross join lateral unnest(a.learners) l where a.learners is not null
    union
    select a.id, e.person_id from a join inst.enrolments e on e.tenant_id = a.tenant_id and e.class_id = a.class_id
     where a.learners is null and e.role = 'learner' and e.until_ms is null
    union
    select a.id, m from a join inst.submissions s on s.assignment_id = a.id
      cross join lateral unnest(coalesce(s.members, array[s.learner_id])) m
  ), w as (
    select a.tenant_id, a.class_id, a.id as assignment_id, a.title, r.lid as learner_id,
           case when s.version > 1 then case when s.due_at is null then null else greatest(s.due_at, x.due_at) end
                when x.due_at is not null then x.due_at
                else inst.local_days(a.due_at, coalesce(v.extra_days, 0), inst.tenant_zone(a.tenant_id)) end as due_at,
           a.late_policy, s.id as submission_id, s.group_id, coalesce(s.status, 'none') as status,
           coalesce(s.version, 0)::smallint as version, s.submitted_at, coalesce(s.late, false) as late,
           g.version::smallint as graded_version, coalesce(v.excused, false) as excused, a.due_at as a_due
      from roster r
      join a on a.id = r.aid
      left join lateral (
        select y.* from inst.submissions y
         where y.assignment_id = r.aid and (y.learner_id = r.lid or r.lid = any (y.members))
         order by (y.learner_id = r.lid) desc limit 1) s on true
      -- the newest graded version, by the index submission_grades_version
      left join lateral (
        select gg.version from inst.submission_grades gg where gg.submission_id = s.id order by gg.version desc limit 1) g on true
      left join inst.assignment_variants v on v.assignment_id = a.id and v.learner_id = r.lid
      left join inst.assignment_extensions x on x.assignment_id = a.id and x.learner_id = r.lid
     where p_learner is null or r.lid = p_learner
  )
  select w.tenant_id, w.class_id, w.assignment_id, w.title, w.learner_id, w.due_at, w.late_policy, w.submission_id,
         w.group_id, w.status, w.version, w.submitted_at, w.late, w.graded_version, w.excused
    from w
   where p_since is null or w.due_at is null or w.due_at >= p_since
      or (w.status = 'submitted' and coalesce(w.graded_version, 0) < w.version)
   order by w.class_id, w.a_due, w.assignment_id, w.learner_id
$$;
revoke all on function inst.pending_work(text, text[], text, bigint) from public;

-- R2-S2-04: columns added by earlier fixes that later logic reads as truth are filled once for the rows that existed
-- before them. Each backfill runs once, recorded in inst.schema_backfills, so running this file again never overwrites
-- a value written since (a late cancelling under a policy of 0 % keeps its 0).
create table if not exists inst.schema_backfills (
  name   text primary key check (name ~ '^[a-z0-9_]{1,80}$'),
  ran_at timestamptz not null default now(),
  rows   integer not null default 0
);
alter table inst.schema_backfills enable row level security;
revoke all on inst.schema_backfills from public;

do $$
declare n integer;
begin
  -- bookings cancelled late before charge_percent existed (S2-17): the share their tutor's policy charges now, the best
  -- record there is of what the learner was shown
  if not exists (select 1 from inst.schema_backfills where name = 'tutor_bookings_charge_percent') then
    update inst.tutor_bookings b set charge_percent = a.late_cancel_percent
      from inst.tutor_availability a
     where b.late and b.charge_percent = 0 and a.tenant_id = b.tenant_id and a.tutor_id = b.tutor_id
       and a.late_cancel_percent > 0;
    get diagnostics n = row_count;
    insert into inst.schema_backfills (name, rows) values ('tutor_bookings_charge_percent', n);
  end if;
  -- peer reviews assigned before peer_reviews.version existed (S2-11): the newest version handed in by the time the
  -- review was assigned (none found: version 1, as before)
  if not exists (select 1 from inst.schema_backfills where name = 'peer_reviews_version') then
    update inst.peer_reviews r set version = v.version
      from (select r2.id, max(h.version) as version
              from inst.peer_reviews r2
              join (select sv.submission_id, sv.version, coalesce(sv.received_at, sv.submitted_at) as at
                      from inst.submission_versions sv
                    union all
                    select s.id, s.version, coalesce(s.received_at, s.submitted_at)
                      from inst.submissions s where s.status = 'submitted') h
                on h.submission_id = r2.submission_id and h.at is not null and h.at <= r2.assigned_at
             group by r2.id) v
     where v.id = r.id and r.version = 1 and v.version > 1;
    get diagnostics n = row_count;
    insert into inst.schema_backfills (name, rows) values ('peer_reviews_version', n);
  end if;
end $$;

-- R2-S2-07: what an erasure keeps of an erased client's lessons and money (006_retention.sql: the charged bookings and
-- the ledger, anonymised) keeps no free text either. When a kept row's learner or tutor becomes `erased:<request>`,
-- the booking's cancellation reason goes, and a `manual` entry's reference (the tutor's own note, which may name the
-- payer) goes; a vendor's reference stays, as 006 already limits it to an opaque id.
create or replace function inst.erased_booking_text() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if (new.learner_id like 'erased:%' and new.learner_id is distinct from old.learner_id)
     or (new.tutor_id like 'erased:%' and new.tutor_id is distinct from old.tutor_id) then
    new.reason := '';
  end if;
  return new;
end $$;
revoke all on function inst.erased_booking_text() from public;
drop trigger if exists tutor_bookings_erased_text on inst.tutor_bookings;
create trigger tutor_bookings_erased_text before update of learner_id, tutor_id on inst.tutor_bookings
  for each row execute function inst.erased_booking_text();

create or replace function inst.erased_ledger_text() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if ((new.learner_id like 'erased:%' and new.learner_id is distinct from old.learner_id)
      or (new.tutor_id like 'erased:%' and new.tutor_id is distinct from old.tutor_id))
     and new.provider = 'manual' then
    new.provider_ref := null;
  end if;
  return new;
end $$;
revoke all on function inst.erased_ledger_text() from public;
drop trigger if exists tutor_ledger_erased_text on inst.tutor_ledger;
create trigger tutor_ledger_erased_text before update of learner_id, tutor_id on inst.tutor_ledger
  for each row execute function inst.erased_ledger_text();

-- the reasons already kept on erased clients' bookings, and the manual references already kept on their entries
update inst.tutor_bookings set reason = '' where learner_id like 'erased:%' and reason <> '';
update inst.tutor_ledger set provider_ref = null where learner_id like 'erased:%' and provider = 'manual' and provider_ref is not null;

-- R2-S2-17: an exercise voided by an earlier analysis stays voided from pass to pass (S2-27), except when its scope is
-- worked out again from the start (through < 0: an erasure's recount, 006). The analysis kept is then handed back with
-- nothing voided, so an exercise whose evidence went with the erased answers is judged afresh. Same signature as 025.
create or replace function inst.item_stats_current(p_tenant text, p_class text, p_subject text)
returns setof inst.item_stats
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare recount boolean;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  select exists (select 1 from inst.item_stats_scopes c
                  where c.tenant_id = p_tenant and coalesce(c.class_id, '') = coalesce(p_class, '') and c.subject = p_subject
                    and c.through < 0) into recount;
  return query select s.tenant_id, s.class_id, s.subject, s.item, s.n, s.p, s.d, s.median_ms, s.helped, s.options, s.flags,
                      s.voided and not recount, s.computed_at
    from inst.item_stats s
    where s.tenant_id = p_tenant and coalesce(s.class_id, '') = coalesce(p_class, '') and s.subject = p_subject;
end $$;
revoke all on function inst.item_stats_current(text, text, text) from public;

-- R2-S2-11: the marks of the scopes with new answers, once per statement, not once per row. A device's sync inserts its
-- events in one statement; each scope it touches (the class's and the tenant's, per subject) is marked once, with one
-- number of the sequence, so a batch of 500 answers takes one lock per scope instead of a thousand upserts. The row
-- trigger of 025 is replaced; the marks mean the same.
create or replace function inst.item_stats_mark_batch() returns trigger
  language plpgsql security definer set search_path = pg_catalog, inst as $$
begin
  insert into inst.item_stats_dirty as d (tenant_id, class_key, subject, seq, at)
  select s.tenant_id, s.class_key, s.subject, nextval('inst.item_stats_dirty_seq'), s.at
    from (select f.tenant_id, k as class_key, f.subject, min(f.received_at) as at
            from fresh f
            cross join lateral unnest(case when f.class_id is null then array[''] else array[f.class_id, ''] end) k
           where f.type = 'answer.given' and f.detail = 'raw' and f.subject is not null and f.item is not null
           group by f.tenant_id, k, f.subject
           -- one order for every batch, so two batches never wait on each other's rows the other way round
           order by f.tenant_id, k, f.subject) s
  on conflict (tenant_id, class_key, subject)
    do update set seq = excluded.seq, at = least(d.at, excluded.at);
  return null;
end $$;
revoke all on function inst.item_stats_mark_batch() from public;
drop trigger if exists item_stats_mark on inst.shared_events;
drop trigger if exists item_stats_mark_batch on inst.shared_events;
create trigger item_stats_mark_batch after insert on inst.shared_events
  referencing new table as fresh for each statement execute function inst.item_stats_mark_batch();
