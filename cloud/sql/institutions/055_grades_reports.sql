-- noema-api: early warnings, progress reports for families, normalisation and the portfolio (plan S1-GRD, docs/adr/091),
-- on the gradebook of 022_gradebook.sql. The school's grade rules (the warnings' thresholds and who may normalise, for the
-- school or a unit of its tree); the reviews of early warnings (the warnings themselves are worked out by the API when
-- asked and never stored; the learner and the family never read them); progress reports (draft, in review, approved,
-- sent: once sent, read by the learner and the guardians they went to, never changed); normalisation runs and their
-- adjusted marks, kept apart from the grade entries, which never change (a run in force or reverted, never deleted); a
-- learner's portfolio: the pieces they choose, each shown to whom they choose, and the staff's comments on them.
-- The API's role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql from
-- src/contracts/authz.ts). A sent report reaches its learner and guardians through the notifications of 010_notify.sql
-- (kind grades.report).
-- Runs after 052 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 052.

-- ── the school's grade rules ───────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.grade_rules (
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  -- null: the school's; else a unit's own (the nearest unit up the tree that has its own wins)
  unit_id     text,
  scope       text not null check (scope in ('school', 'unit')),
  -- WarningThresholds (src/contracts/grades.ts)
  warnings    jsonb not null check (jsonb_typeof(warnings) = 'object'),
  normalisers text not null check (normalisers in ('managers', 'assessors', 'teachers')),
  set_by      text not null,
  set_at      bigint not null,
  revision    integer not null default 1 check (revision >= 1),
  check ((scope = 'school') = (unit_id is null)),
  foreign key (tenant_id, unit_id) references inst.org_units (tenant_id, id) on delete cascade
);
create unique index if not exists grade_rules_one on inst.grade_rules (tenant_id, coalesce(unit_id, ''));

-- ── reviews of early warnings ──────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.warning_reviews (
  id          text primary key check (id ~ '^wr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null references inst.tenants (id) on delete cascade,
  class_id    text not null,
  learner_id  text not null,
  -- the signals the person saw ([{kind, key, params, refs}])
  signals     jsonb not null check (jsonb_typeof(signals) = 'array' and jsonb_array_length(signals) between 1 and 6),
  decision    text not null check (decision in ('act', 'seen', 'not_a_concern')),
  action      text check (action is null or action in ('talk_with_learner', 'contact_family', 'refer_support', 'adjust_teaching', 'other')),
  note        text not null default '' check (char_length(note) <= 1000),
  reviewed_by text not null,
  reviewed_at bigint not null,
  check ((decision = 'act') = (action is not null))
);
create index if not exists warning_reviews_class on inst.warning_reviews (tenant_id, class_id, learner_id, reviewed_at desc);

-- ── progress reports ───────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.progress_reports (
  id           text primary key check (id ~ '^pr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  class_id     text not null,
  learner_id   text not null,
  period_label text not null check (char_length(period_label) between 1 and 80),
  period_from  bigint not null,
  period_to    bigint not null,
  -- ReportFacts (src/contracts/grades.ts), taken when made (or refreshed while not sent)
  facts        jsonb not null check (jsonb_typeof(facts) = 'object'),
  comment      text not null default '' check (char_length(comment) <= 4000),
  ai_drafted   boolean not null default false,
  status       text not null check (status in ('draft', 'in_review', 'approved', 'sent')),
  -- the guardians it went to (set when sent)
  recipients   text[] not null default '{}',
  created_by   text not null,
  created_at   bigint not null,
  updated_by   text not null,
  updated_at   bigint not null,
  approved_by  text,
  approved_at  bigint,
  sent_by      text,
  sent_at      bigint,
  revision     integer not null default 1 check (revision >= 1),
  check (period_to > period_from and period_to - period_from <= 400::bigint * 86400000),
  check ((status in ('approved', 'sent')) = (approved_at is not null)),
  check ((status = 'sent') = (sent_at is not null)),
  unique (tenant_id, class_id, learner_id, period_from, period_to)
);
create index if not exists progress_reports_learner on inst.progress_reports (tenant_id, learner_id, period_from);

-- a sent report never changes; the AI's mark never comes off (a person's edits keep it); only the tables' owner (an
-- erasure anonymising names) is not checked
create or replace function inst.progress_report_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.progress_reports'::regclass) then
    return new;
  end if;
  if old.status = 'sent' then
    raise exception 'a sent report never changes' using errcode = '23514', constraint = 'report_sent';
  end if;
  if old.ai_drafted and not new.ai_drafted then
    raise exception 'the mark of an AI draft stays' using errcode = '23514', constraint = 'report_ai_mark';
  end if;
  if new.id <> old.id or new.tenant_id <> old.tenant_id or new.class_id <> old.class_id or new.learner_id <> old.learner_id
     or new.period_from <> old.period_from or new.period_to <> old.period_to or new.created_by <> old.created_by then
    raise exception 'a report keeps its learner, class and period' using errcode = '23514', constraint = 'report_same';
  end if;
  return new;
end $$;
revoke all on function inst.progress_report_guard() from public;
drop trigger if exists progress_report_guard on inst.progress_reports;
create trigger progress_report_guard before update on inst.progress_reports
  for each row execute function inst.progress_report_guard();

-- the guardians of a learner a report goes to: the members related guardian_of them, but those whose guardian link
-- (043_enrolment_life.sql) says they receive no reports. Owner's rights: the staff who write reports do not read the
-- links; they are told only this, and only who may write a report of the learner's (a teacher of a class they are in,
-- a manager) asks
create or replace function inst.report_recipients(p_tenant text, p_learner text) returns setof text
  language sql stable security definer set search_path = inst, pg_temp as $$
  select r.subject_id from inst.relations r
   where r.tenant_id = p_tenant and r.relation = 'guardian_of' and r.object_id = p_learner
     and exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = r.subject_id and m.status = 'active')
     and not exists (select 1 from inst.guardian_links g
                      where g.tenant_id = p_tenant and g.learner_id = p_learner and g.guardian_id = r.subject_id
                        and not g.receives_reports)
     and (inst.person_holds(p_tenant, array['owner', 'admin'])
          or exists (select 1 from inst.enrolments e where e.tenant_id = p_tenant and e.person_id = p_learner and e.until_ms is null
                       and inst.person_in_class(p_tenant, e.class_id, true)))
   order by 1
$$;
revoke all on function inst.report_recipients(text, text) from public;

-- ── normalisation ──────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.normalisation_runs (
  id            text primary key check (id ~ '^nr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  class_ids     text[] not null check (cardinality(class_ids) between 1 and 20),
  -- RunScope without its classes: {category, assignmentId, from, to}
  scope         jsonb not null check (jsonb_typeof(scope) = 'object'),
  method        text not null check (method in ('z', 't', 'percentile', 'curve', 'irt')),
  params        jsonb not null check (jsonb_typeof(params) = 'object'),
  summary       jsonb not null check (jsonb_typeof(summary) = 'object'),
  status        text not null check (status in ('active', 'reverted')),
  applied_by    text not null,
  applied_at    bigint not null,
  reverted_by   text,
  reverted_at   bigint,
  revert_reason text not null default '' check (char_length(revert_reason) <= 1000),
  check ((status = 'reverted') = (reverted_at is not null and reverted_by is not null))
);
create index if not exists normalisation_runs_tenant on inst.normalisation_runs (tenant_id, applied_at desc);
create index if not exists normalisation_runs_classes on inst.normalisation_runs using gin (class_ids);

create table if not exists inst.normalised_marks (
  run_id     text not null references inst.normalisation_runs (id) on delete cascade,
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  class_id   text not null,
  -- the grade entry adjusted: it is never changed (022_gradebook.sql grants no update)
  entry_id   text not null references inst.grade_entries (id) on delete cascade,
  learner_id text not null,
  raw        integer not null check (raw between 0 and 10000),
  adjusted   integer not null check (adjusted between 0 and 10000),
  value      double precision not null,
  status     text not null check (status in ('active', 'reverted')),
  applied_by text not null,
  primary key (run_id, entry_id)
);
-- at most one run in force adjusts an entry
create unique index if not exists normalised_marks_one on inst.normalised_marks (entry_id) where status = 'active';
create index if not exists normalised_marks_learner on inst.normalised_marks (tenant_id, learner_id);
create index if not exists normalised_marks_class on inst.normalised_marks (tenant_id, class_id);

-- a run is only reverted (once) and a mark only with its run; the raw score is the entry's
create or replace function inst.normalisation_guard() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = tg_relid) then
    return new;
  end if;
  if tg_table_name = 'normalised_marks' then
    if tg_op = 'INSERT' then
      if not exists (select 1 from inst.grade_entries e where e.id = new.entry_id and e.tenant_id = new.tenant_id
                       and e.class_id = new.class_id and e.learner_id = new.learner_id and e.score = new.raw) then
        raise exception 'a mark copies its entry''s raw score' using errcode = '23514', constraint = 'mark_raw';
      end if;
      return new;
    end if;
    if not (old.status = 'active' and new.status = 'reverted' and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status')) then
      raise exception 'a mark is only reverted' using errcode = '23514', constraint = 'mark_reverted';
    end if;
    return new;
  end if;
  if not (old.status = 'active' and new.status = 'reverted'
          and (to_jsonb(new) - 'status' - 'reverted_by' - 'reverted_at' - 'revert_reason')
            = (to_jsonb(old) - 'status' - 'reverted_by' - 'reverted_at' - 'revert_reason')) then
    raise exception 'a run is only reverted, once' using errcode = '23514', constraint = 'run_reverted';
  end if;
  return new;
end $$;
revoke all on function inst.normalisation_guard() from public;
drop trigger if exists normalisation_runs_guard on inst.normalisation_runs;
create trigger normalisation_runs_guard before update on inst.normalisation_runs
  for each row execute function inst.normalisation_guard();
drop trigger if exists normalised_marks_guard on inst.normalised_marks;
create trigger normalised_marks_guard before insert or update on inst.normalised_marks
  for each row execute function inst.normalisation_guard();

-- ── the portfolio ──────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists inst.portfolio_pieces (
  id         text primary key check (id ~ '^pf_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  learner_id text not null,
  kind       text not null check (kind in ('work', 'exam', 'project', 'evidence')),
  class_id   text,
  ref_id     text,
  title      text not null check (char_length(title) between 1 and 200),
  note       text not null default '' check (char_length(note) <= 2000),
  url        text check (url is null or (char_length(url) <= 2000 and url ~ '^https://')),
  outcomes   text[] not null default '{}' check (cardinality(outcomes) <= 20),
  taken_at   bigint not null,
  visibility text not null check (visibility in ('self', 'school', 'family')),
  starred    boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null,
  revision   integer not null default 1 check (revision >= 1),
  check ((kind in ('work', 'exam')) = (ref_id is not null))
);
create index if not exists portfolio_pieces_learner on inst.portfolio_pieces (tenant_id, learner_id, taken_at desc);

create table if not exists inst.portfolio_comments (
  id         text primary key check (id ~ '^pc_[A-Za-z0-9_-]{6,64}$'),
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  piece_id   text not null references inst.portfolio_pieces (id) on delete cascade,
  learner_id text not null,
  author_id  text not null,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at bigint not null
);
create index if not exists portfolio_comments_learner on inst.portfolio_comments (tenant_id, learner_id, created_at);

-- a comment is on a piece the author may read (its learner's, shown to the school or the family); its learner is the
-- piece's. Security invoker: the piece is read as the author
create or replace function inst.portfolio_comment_check() returns trigger
  language plpgsql security invoker set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.portfolio_pieces p where p.id = new.piece_id and p.tenant_id = new.tenant_id
                   and p.learner_id = new.learner_id and p.visibility <> 'self') then
    raise exception 'a comment is on a piece shown to the school' using errcode = '23514', constraint = 'piece_hidden';
  end if;
  return new;
end $$;
revoke all on function inst.portfolio_comment_check() from public;
drop trigger if exists portfolio_comment_check on inst.portfolio_comments;
create trigger portfolio_comment_check before insert on inst.portfolio_comments
  for each row execute function inst.portfolio_comment_check();

-- a write in the name of a person whose data in the tenant is being erased is refused (042's check)
do $$
declare
  t record;
begin
  for t in select * from (values ('grade_rules', 'set_by'), ('warning_reviews', 'reviewed_by'), ('progress_reports', 'created_by'),
                                  ('normalisation_runs', 'applied_by'), ('portfolio_pieces', 'learner_id'),
                                  ('portfolio_comments', 'author_id')) as x(tab, col) loop
    execute format('drop trigger if exists %I on inst.%I', t.tab || '_erasing', t.tab);
    execute format('create trigger %I before insert on inst.%I for each row execute function inst.school_write_allowed(%L)',
                   t.tab || '_erasing', t.tab, t.col);
  end loop;
end $$;

-- ── the lists other files check, extended with what this one adds (048's inst.check_values) ────────────────────────────
do $$
declare
  v text[];
begin
  -- the tenant's feature switches (docs/adr/016)
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['tdev', 'plan', 'pedagogy', 'school', 'enrolment', 'library', 'sso', 'schedule', 'lessons', 'comm',
             'early_warning', 'progress_reports', 'normalisation', 'portfolio']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- the kinds of notification (TH1-NOT): grades.report
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.notifications', 'notifications_kind_check')
    || array['grades.report']) x);
  execute 'alter table inst.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table inst.notifications add constraint notifications_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

-- a notification gets its deliveries from the person's own choices (010_notify.sql), now with the kind of this file:
-- before a person chooses, e-mail for a report sent to them too (DEFAULT_CHANNELS in src/contracts/notify.ts)
create or replace function inst.notification_plan() returns trigger
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  p inst.notify_prefs%rowtype;
  chans jsonb;
  c text;
begin
  select * into p from inst.notify_prefs where person_id = new.person_id;
  chans := coalesce(p.channels -> new.kind,
                    case when new.kind in ('share.proposed', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder', 'comm.announcement', 'comm.message', 'office.booked', 'office.cancelled', 'office.reminder', 'grades.report') then '["email"]'::jsonb else '[]'::jsonb end);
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

alter table inst.grade_rules enable row level security;
alter table inst.warning_reviews enable row level security;
alter table inst.progress_reports enable row level security;
alter table inst.normalisation_runs enable row level security;
alter table inst.normalised_marks enable row level security;
alter table inst.portfolio_pieces enable row level security;
alter table inst.portfolio_comments enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.grade_rules, inst.progress_reports to noema_app';
    execute 'grant select, insert on inst.warning_reviews, inst.portfolio_comments to noema_app';
    execute 'grant select, insert on inst.normalisation_runs, inst.normalised_marks to noema_app';
    execute 'grant update (status, reverted_by, reverted_at, revert_reason) on inst.normalisation_runs to noema_app';
    execute 'grant update (status) on inst.normalised_marks to noema_app';
    execute 'grant select, insert, update, delete on inst.portfolio_pieces to noema_app';
    execute 'revoke delete, truncate on inst.grade_rules, inst.warning_reviews, inst.progress_reports, inst.normalisation_runs, inst.normalised_marks, inst.portfolio_comments from noema_app';
    execute 'revoke update on inst.warning_reviews, inst.portfolio_comments from noema_app';
    execute 'grant execute on function inst.report_recipients(text, text) to noema_app';
  end if;
end $$;
