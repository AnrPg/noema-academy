-- noema-api: a single-level organisation's settings (plan O1-ORG, docs/adr/049). One row per tenant — a private tutor's
-- practice or a small learning centre — with its clock, the language its messages default to, its currency, its usual
-- lesson, its free-cancellation notice, the day its week starts and what it teaches. A tenant without a row reads its
-- country's defaults (the API works them out), so nothing has to be saved before inviting learners. No person's data:
-- who changed the settings is in the audit log (004_audit.sql), never here. Who reads and writes comes from the
-- generated policies (090_policies.sql): every member of the tenant reads, its owner and admins save.
-- Runs after 025 and before 090_policies.sql. Idempotent: safe to run again. Needs 002.

create table if not exists inst.org_settings (
  tenant_id         text primary key references inst.tenants (id) on delete cascade,
  time_zone         text not null check (char_length(time_zone) between 1 and 64),
  locale            text not null check (locale in ('en', 'el', 'ru', 'de', 'fr')),
  currency          text not null check (currency ~ '^[A-Z]{3}$'),
  lesson_minutes    integer not null check (lesson_minutes between 15 and 240),
  free_cancel_hours integer not null check (free_cancel_hours between 0 and 168),
  week_start        smallint not null check (week_start in (1, 7)),
  subjects          jsonb not null default '[]'::jsonb
                    check (jsonb_typeof(subjects) = 'array' and jsonb_array_length(subjects) <= 20),
  updated_at        bigint not null,
  revision          integer not null check (revision >= 1)
);

-- a save moves the revision on by one: the API's compare-and-swap cannot be skipped by a direct update
create or replace function inst.org_settings_revision() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' and new.revision <> 1 then
    raise exception 'settings start at revision 1' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (new.revision <> old.revision + 1 or new.tenant_id <> old.tenant_id) then
    raise exception 'a save moves the revision on by one' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.org_settings_revision() from public;
drop trigger if exists org_settings_revision on inst.org_settings;
create trigger org_settings_revision before insert or update on inst.org_settings
  for each row execute function inst.org_settings_revision();

alter table inst.org_settings enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.org_settings to noema_app';
  end if;
end $$;
