-- noema-api: pedagogy at run time with the teacher, and teacher predictions (plan LX-PED, docs/adr/027, docs/adr/064).
-- A tenant's draft bindings (a term of the pedagogy catalogue → the rule codes it makes the app follow, a priority, its
-- coverage) over the defaults of the policy «noema self-study»; the policies it publishes from them, never changed; and
-- the predictions a teacher makes for a class before a lesson, theirs alone. No learner's data: a binding and a policy
-- name terms and rules; a prediction names the class and what it is about. Who reads and writes comes from the generated
-- policies (090_policies.sql): every member reads the bindings and policies, the owner and admins save and publish; a
-- prediction is read by its teacher only. Runs after 034 and before 090_policies.sql. Idempotent: safe to run again.
-- Needs 002 and 008.

create table if not exists inst.pedagogy_bindings (
  tenant_id      text not null references inst.tenants (id) on delete cascade,
  term           text not null check (term ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(term) <= 80),
  rules          text[] not null default '{}' check (cardinality(rules) <= 20),
  priority       integer not null check (priority between 1 and 999),
  coverage       text not null check (coverage in ('executable', 'constraint', 'rationale', 'counterexample', 'pending')),
  pending_reason text check (char_length(pending_reason) between 1 and 300),
  saved_by       text not null,
  saved_at       bigint not null,
  revision       integer not null check (revision >= 1),
  primary key (tenant_id, term),
  -- a binding that acts names its rules; a pending one says why, and only a pending one
  check (coverage not in ('executable', 'constraint') or cardinality(rules) >= 1),
  check ((coverage = 'pending') = (pending_reason is not null)),
  -- the law's rules never run (AI Act art. 5(1)(f): no emotion inference; no proctoring, no public ranking)
  check (not (rules && array['infer_emotion', 'biometric_signals', 'camera_or_voice_mood', 'proctoring', 'public_ranking']))
);

-- a save moves the revision on by one: the API's compare-and-swap cannot be skipped by a direct update
create or replace function inst.pedagogy_bindings_revision() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' and new.revision <> 1 then
    raise exception 'a binding starts at revision 1' using errcode = '23514';
  end if;
  -- the erasure (006: inst.erase_step) anonymises who saved it, and changes nothing else
  if tg_op = 'UPDATE' and (new.tenant_id, new.term, new.rules, new.priority, new.coverage, new.pending_reason, new.saved_at, new.revision)
                          is not distinct from (old.tenant_id, old.term, old.rules, old.priority, old.coverage, old.pending_reason, old.saved_at, old.revision) then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.revision <> old.revision + 1 or new.tenant_id <> old.tenant_id or new.term <> old.term) then
    raise exception 'a save moves the revision on by one' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.pedagogy_bindings_revision() from public;
drop trigger if exists pedagogy_bindings_revision on inst.pedagogy_bindings;
create trigger pedagogy_bindings_revision before insert or update on inst.pedagogy_bindings
  for each row execute function inst.pedagogy_bindings_revision();

create table if not exists inst.pedagogy_policies (
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  id           text not null check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})$'),
  name         text not null check (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and name <> 'noema-self-study'),
  version      text not null,
  release      text not null check (release ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  bindings     jsonb not null check (jsonb_typeof(bindings) = 'array' and jsonb_array_length(bindings) <= 500),
  coverage     jsonb not null check (jsonb_typeof(coverage) = 'object'),
  complete     boolean not null,
  published_by text not null,
  published_at bigint not null,
  primary key (tenant_id, id),
  check (id = name || '@' || version)
);

create table if not exists inst.class_predictions (
  id           text primary key check (id ~ '^pr_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null,
  class_id     text not null,
  made_by      text not null,
  lesson_ref   text check (lesson_ref ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  subject      text not null check (subject ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  item         text check (item ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  predicted_bp integer not null check (predicted_bp between 0 and 10000),
  from_ms      bigint not null,
  recorded_at  bigint not null,
  foreign key (tenant_id, class_id) references inst.class_spaces (tenant_id, id) on delete cascade
);
create index if not exists class_predictions_mine on inst.class_predictions (tenant_id, made_by, recorded_at);

alter table inst.pedagogy_bindings enable row level security;
alter table inst.pedagogy_policies enable row level security;
alter table inst.class_predictions enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.pedagogy_bindings to noema_app';
    execute 'revoke delete on inst.pedagogy_bindings from noema_app';
    execute 'grant select, insert on inst.pedagogy_policies to noema_app';
    execute 'revoke update, delete on inst.pedagogy_policies from noema_app';
    execute 'grant select, insert on inst.class_predictions to noema_app';
    execute 'revoke update, delete on inst.class_predictions from noema_app';
  end if;
end $$;
