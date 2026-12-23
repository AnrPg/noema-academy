-- noema-api: group work (plan A1-ASG, part 5, docs/adr/039). A class's teachers and the tenant's managers form an
-- assignment's groups, in their own name, until work on it has started; a learner is in at most one group of it. A group
-- hands in one submission: any member starts it (as its learner), sends parts and hands it in; `members` on the
-- submission and on its parts, versions, grades and comments (copied by a trigger) lets every member read them
-- (policies generated into 090_policies.sql). An erasure takes the person out of their groups; the group's work stays
-- with the others. Idempotent: safe to run again. Needs 002 to 015; replaces 014's start and part checks.

create table if not exists inst.assignment_groups (
  id            text primary key check (id ~ '^gp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  class_id      text not null,
  assignment_id text not null,
  -- shown as "Group <number>" in the reader's language when it has no name of its own
  number        smallint not null check (number between 1 and 250),
  name          text check (name is null or char_length(name) between 1 and 100),
  members       text[] not null check (cardinality(members) between 1 and 10),
  formed_by     text not null,
  formed_at     bigint not null,
  foreign key (tenant_id, class_id, assignment_id) references inst.assignments (tenant_id, class_id, id) on delete cascade
);
create unique index if not exists assignment_groups_number on inst.assignment_groups (assignment_id, number);

alter table inst.submissions add column if not exists group_id text;
alter table inst.submissions add column if not exists members text[];
create unique index if not exists submissions_group on inst.submissions (assignment_id, group_id) where group_id is not null;
alter table inst.submission_parts add column if not exists members text[];
alter table inst.submission_versions add column if not exists members text[];
alter table inst.submission_grades add column if not exists members text[];
alter table inst.submission_comments add column if not exists members text[];

-- groups change only before work started, a learner in one group (those who form them read the class's submissions and
-- groups); an erasure (as the tables' owner) takes a person out of a group at any time
create or replace function inst.group_change() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare a text := coalesce(new.assignment_id, old.assignment_id);
begin
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.assignment_groups'::regclass) then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('inst.assignment_groups:' || a, 0));
  if exists (select 1 from inst.submissions s where s.assignment_id = a) then
    raise exception 'the groups stay as they are once work started' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    if (select count(distinct m) from unnest(new.members) m) <> cardinality(new.members)
       or exists (select 1 from inst.assignment_groups g where g.assignment_id = a and g.id <> new.id and g.members && new.members) then
      raise exception 'a learner is in one group of an assignment' using errcode = '23505';
    end if;
    return new;
  end if;
  return old;
end $$;
drop trigger if exists group_change on inst.assignment_groups;
create trigger group_change before insert or delete on inst.assignment_groups for each row execute function inst.group_change();

-- a submission is started only for an assignment the learner can see, for themselves; in a group of it, only as the
-- group's (its members as formed), and one per group (the class reads its groups)
create or replace function inst.submission_start_check() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare g inst.assignment_groups;
begin
  if not exists (select 1 from inst.assignments a
                  where a.id = new.assignment_id and a.tenant_id = new.tenant_id and a.class_id = new.class_id
                    and a.status = 'published' and (a.learners is null or new.learner_id = any (a.learners))) then
    raise exception 'no such assignment for this learner' using errcode = '42501';
  end if;
  select * into g from inst.assignment_groups x where x.assignment_id = new.assignment_id and new.learner_id = any (x.members);
  if g.id is null then
    if new.group_id is not null or new.members is not null then
      raise exception 'not in a group of this assignment' using errcode = '42501';
    end if;
  elsif new.group_id is distinct from g.id or new.members is distinct from g.members then
    raise exception 'a group hands in as its group' using errcode = '42501';
  end if;
  return new;
end $$;

-- a part is added by the learner or a member of the group, to the open version
create or replace function inst.submission_part_check() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
declare m text[];
begin
  select s.members into m from inst.submissions s
   where s.id = new.submission_id and s.tenant_id = new.tenant_id and s.class_id = new.class_id
     and (s.learner_id = new.learner_id or new.learner_id = any (s.members)) and s.status = 'started' and s.version = new.version;
  if not found then
    raise exception 'no open submission of this learner' using errcode = '42501';
  end if;
  new.members := m;
  return new;
end $$;

-- versions, grades and comments are read by every member, as their submission
create or replace function inst.submission_members() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  select s.members into new.members from inst.submissions s where s.id = new.submission_id;
  return new;
end $$;
drop trigger if exists submission_members on inst.submission_versions;
create trigger submission_members before insert on inst.submission_versions for each row execute function inst.submission_members();
drop trigger if exists submission_members on inst.submission_grades;
create trigger submission_members before insert on inst.submission_grades for each row execute function inst.submission_members();
drop trigger if exists submission_members on inst.submission_comments;
create trigger submission_members before insert on inst.submission_comments for each row execute function inst.submission_members();

alter table inst.assignment_groups enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, delete on inst.assignment_groups to noema_app';
  end if;
end $$;
