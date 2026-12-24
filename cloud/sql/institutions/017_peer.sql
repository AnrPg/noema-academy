-- noema-api: peer review (plan A1-ASG, part 6, docs/adr/040). A class's teachers and the tenant's managers assign
-- reviews of handed-in work, in their own name, to learners who are not among its authors (the work's learner or its
-- group's members, copied by a trigger); a reviewer reads the work through inst.peer_work (security definer: the
-- reviewer may not read the submission otherwise) and submits their review once; the authors read the reviews submitted
-- on their work (policies generated into 090_policies.sql; the API leaves out who wrote an anonymous one). A review is
-- the learner's opinion, never a grade. Reviews go with their submission. Idempotent: safe to run again. Needs 002 to 016.

create table if not exists inst.peer_reviews (
  id            text primary key check (id ~ '^pr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  class_id      text not null,
  assignment_id text not null,
  submission_id text not null,
  reviewer_id   text not null,
  authors       text[] not null default '{}',
  anonymous     boolean not null default true,
  status        text not null default 'assigned' check (status in ('assigned', 'submitted')),
  -- [{criterion, level, comment}]
  choices       jsonb not null default '[]' check (jsonb_typeof(choices) = 'array' and jsonb_array_length(choices) <= 30),
  comment       text not null default '' check (char_length(comment) <= 5000),
  assigned_by   text not null,
  assigned_at   bigint not null,
  submitted_at  bigint,
  check ((status = 'submitted') = (submitted_at is not null)),
  unique (submission_id, reviewer_id),
  foreign key (tenant_id, submission_id) references inst.submissions (tenant_id, id) on delete cascade
);
create index if not exists peer_reviews_assignment on inst.peer_reviews (assignment_id, submission_id);
-- the version of the work that was handed in when the review was assigned (S2-11): what the reviewer reads, even after
-- the teacher asks for the work again
alter table inst.peer_reviews add column if not exists version smallint not null default 1;
create index if not exists peer_reviews_reviewer on inst.peer_reviews (reviewer_id);

-- a review of handed-in work of the assignment, never by one of its authors (who are copied from the submission)
create or replace function inst.peer_review_target() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare s inst.submissions;
begin
  select * into s from inst.submissions where id = new.submission_id;
  if s.id is null or s.tenant_id <> new.tenant_id or s.class_id <> new.class_id or s.assignment_id <> new.assignment_id
     or s.status <> 'submitted' then
    raise exception 'only handed-in work is reviewed' using errcode = '42501';
  end if;
  new.authors := array_append(coalesce(array_remove(s.members, s.learner_id), '{}'), s.learner_id);
  new.version := s.version;
  if new.reviewer_id = any (new.authors) then
    raise exception 'nobody reviews their own work' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists peer_review_target on inst.peer_reviews;
create trigger peer_review_target before insert on inst.peer_reviews for each row execute function inst.peer_review_target();

-- submitted once, by the reviewer; nothing else changes
create or replace function inst.peer_review_submit() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if old.status <> 'assigned' or new.status <> 'submitted' then
    raise exception 'a review is submitted once' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists peer_review_submit on inst.peer_reviews;
create trigger peer_review_submit before update of status, choices, comment, submitted_at on inst.peer_reviews
  for each row execute function inst.peer_review_submit();

-- the work a reviewer was asked to review: the version handed in when the review was assigned (its text, results and
-- parts), read from inst.submission_versions once the teacher asked for the work again; never who wrote it
create or replace function inst.peer_work(p_review text) returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare r inst.peer_reviews; s inst.submissions; v inst.submission_versions; sub jsonb;
begin
  select x.* into r from inst.peer_reviews x
   where x.id = p_review and x.reviewer_id = inst.current_person() and inst.person_in_class(x.tenant_id, x.class_id, false);
  if r.id is null then
    return null;
  end if;
  select x.* into s from inst.submissions x where x.id = r.submission_id;
  if s.id is null then
    return null;
  end if;
  sub := to_jsonb(s) - 'members' - 'learner_id' - 'client_key';
  if s.version <> r.version then
    select x.* into v from inst.submission_versions x where x.submission_id = s.id and x.version = r.version;
    if v.submission_id is null then
      return null;
    end if;
    sub := sub || jsonb_build_object('status', 'submitted', 'text', v.text, 'results', v.results, 'received_at', v.received_at,
      'device_at', v.device_at, 'submitted_at', v.submitted_at, 'time_source', v.time_source, 'offline', v.offline,
      'late', v.late, 'penalty', v.penalty, 'version', v.version, 'due_at', v.due_at);
  end if;
  return jsonb_build_object(
    'submission', sub,
    'parts', coalesce((select jsonb_agg(to_jsonb(p) - 'members' - 'learner_id' order by p.created_at, p.id)
                         from inst.submission_parts p where p.submission_id = s.id and p.version = r.version), '[]'));
end $$;
revoke all on function inst.peer_work(text) from public;

-- the reviews submitted on the caller's own work (their own or their group's), for its authors (S2-22): the authors
-- read no peer_reviews row themselves, so who wrote an anonymous review never reaches them, whatever the API does
create or replace function inst.peer_feedback(p_assignment text)
  returns table (id text, tenant_id text, class_id text, assignment_id text, submission_id text, reviewer_id text,
                 authors text[], anonymous boolean, status text, choices jsonb, comment text, assigned_by text,
                 assigned_at bigint, submitted_at bigint, version smallint)
  language sql stable security definer set search_path = inst, pg_temp as $$
  select r.id, r.tenant_id, r.class_id, r.assignment_id, r.submission_id,
         case when r.anonymous then '' else r.reviewer_id end, '{}'::text[], r.anonymous, r.status, r.choices, r.comment,
         case when r.anonymous then '' else r.assigned_by end, r.assigned_at, r.submitted_at, r.version
    from inst.peer_reviews r
   where r.assignment_id = p_assignment and r.status = 'submitted' and inst.current_person() = any (r.authors)
     and inst.person_holds(r.tenant_id)
   order by r.submission_id, r.submitted_at, r.id
$$;
revoke all on function inst.peer_feedback(text) from public;

alter table inst.peer_reviews enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.peer_reviews to noema_app';
    execute 'revoke update on inst.peer_reviews from noema_app';
    execute 'grant update (status, choices, comment, submitted_at) on inst.peer_reviews to noema_app';
    execute 'grant execute on function inst.peer_work(text), inst.peer_feedback(text) to noema_app';
  end if;
end $$;
