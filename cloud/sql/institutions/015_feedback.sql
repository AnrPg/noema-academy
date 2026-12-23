-- noema-api: feedback on submissions (plan A1-ASG, part 3, docs/adr/037): an assignment's rubric, the grades given with
-- it, and comments anchored in a submission. The API's role (noema_app) owns no table, so row-level security applies
-- (policies generated into 090_policies.sql): a class's teachers and the tenant's managers set the rubric, grade and
-- comment, in their own name; a learner reads their own grades and comments, and the class's rubrics. A rubric is fixed
-- once a submission was graded with it; grades and comments are only added (the newest grade counts). They go with
-- their submission (retention, erasure). Idempotent: safe to run again. Needs 002 to 014.

create table if not exists inst.assignment_rubrics (
  tenant_id     text not null,
  class_id      text not null,
  assignment_id text primary key,
  -- [{id, title, levels: [{id, label, points, description}]}]
  criteria      jsonb not null check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 30),
  set_by        text not null,
  set_at        bigint not null,
  foreign key (tenant_id, class_id, assignment_id) references inst.assignments (tenant_id, class_id, id) on delete cascade
);

create table if not exists inst.submission_grades (
  id            text primary key check (id ~ '^gr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  class_id      text not null,
  assignment_id text not null,
  submission_id text not null,
  learner_id    text not null,
  -- [{criterion, level, comment}]
  choices       jsonb not null check (jsonb_typeof(choices) = 'array' and jsonb_array_length(choices) between 1 and 30),
  comment       text not null default '' check (char_length(comment) <= 10000),
  points        numeric(8, 1) not null check (points >= 0),
  max_points    numeric(8, 1) not null check (max_points > 0 and points <= max_points),
  penalty       smallint not null default 0 check (penalty between 0 and 100),
  final         numeric(8, 1) not null check (final >= 0 and final <= points),
  graded_by     text not null,
  graded_at     bigint not null,
  -- the submission's version it grades (docs/adr/038)
  version       smallint not null default 1,
  foreign key (tenant_id, submission_id) references inst.submissions (tenant_id, id) on delete cascade
);
create index if not exists submission_grades_submission on inst.submission_grades (submission_id, graded_at desc);
create index if not exists submission_grades_assignment on inst.submission_grades (assignment_id, graded_at desc);

create table if not exists inst.submission_comments (
  id            text primary key check (id ~ '^cm_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  class_id      text not null,
  submission_id text not null,
  learner_id    text not null,
  -- {kind: text, start, end} | {kind: region, partId, page, x, y, w, h} | {kind: time, partId, startMs, endMs}
  anchor        jsonb not null check (anchor ->> 'kind' in ('text', 'region', 'time')),
  body          text not null check (char_length(body) between 1 and 5000),
  made_by       text not null,
  made_at       bigint not null,
  -- the submission's version it is on
  version       smallint not null default 1,
  foreign key (tenant_id, submission_id) references inst.submissions (tenant_id, id) on delete cascade
);
create index if not exists submission_comments_submission on inst.submission_comments (submission_id, made_at);
alter table inst.submission_grades add column if not exists version smallint not null default 1;
alter table inst.submission_comments add column if not exists version smallint not null default 1;

-- a rubric is fixed once a submission of its assignment was graded (definer: it only asks whether one exists)
create or replace function inst.rubric_open() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if exists (select 1 from inst.submission_grades g where g.assignment_id = new.assignment_id) then
    raise exception 'a rubric that graded work stays as it is' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.rubric_open() from public;
drop trigger if exists rubric_open on inst.assignment_rubrics;
create trigger rubric_open before insert or update of criteria on inst.assignment_rubrics for each row execute function inst.rubric_open();

-- a grade or a comment names its submission truly: the same class, learner (and assignment); a grade only of the version
-- handed in, a comment on that version or an earlier one
create or replace function inst.feedback_target() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_table_name = 'submission_grades' then
    if not exists (select 1 from inst.submissions s
                    where s.id = new.submission_id and s.tenant_id = new.tenant_id and s.class_id = new.class_id
                      and s.learner_id = new.learner_id and s.assignment_id = new.assignment_id and s.status = 'submitted'
                      and s.version = new.version) then
      raise exception 'no handed-in submission to grade' using errcode = '42501';
    end if;
  elsif not exists (select 1 from inst.submissions s
                     where s.id = new.submission_id and s.tenant_id = new.tenant_id and s.class_id = new.class_id
                       and s.learner_id = new.learner_id and new.version between 1 and s.version) then
    raise exception 'no such submission' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists feedback_target on inst.submission_grades;
create trigger feedback_target before insert on inst.submission_grades for each row execute function inst.feedback_target();
drop trigger if exists feedback_target on inst.submission_comments;
create trigger feedback_target before insert on inst.submission_comments for each row execute function inst.feedback_target();

alter table inst.assignment_rubrics enable row level security;
alter table inst.submission_grades enable row level security;
alter table inst.submission_comments enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.assignment_rubrics, inst.submission_grades, inst.submission_comments to noema_app';
    execute 'grant update (criteria, set_by, set_at) on inst.assignment_rubrics to noema_app';
  end if;
end $$;
