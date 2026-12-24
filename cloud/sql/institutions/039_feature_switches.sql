-- noema-api: the tenant's feature switches (docs/adr/016, phase-3 review S2-10). One switch per tenant and feature of the
-- institutions' area whose rollback is "feature flag per tenant off: the data stays, the feature is hidden" — teacher
-- development (tdev, docs/adr/062), lesson planning (plan, docs/adr/060, 061) and the pedagogy policy at run time (pedagogy,
-- docs/adr/064): the setting <feature>.enabled at the tenant's level, set by a manager with org.set_feature. No row: the
-- platform's level (the registry's default) applies. Every member reads the switches, a manager sets one in their own name
-- (the generated policies, 090_policies.sql); a switch is never deleted but with its tenant, and erasure anonymises who set
-- it (006_retention.sql). It replaces teacher development's own table inst.tdev_switches (034 before this review), whose
-- rows it takes over once. Runs after 038 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 and 038.

create table if not exists inst.feature_switches (
  tenant_id text not null references inst.tenants (id) on delete cascade,
  feature   text not null check (feature in ('tdev', 'plan', 'pedagogy')),
  enabled   boolean not null,
  set_by    text not null,
  set_at    bigint not null,
  primary key (tenant_id, feature)
);

-- the platform's level of a setting of the registry (docs/adr/016, phase-3 review S1R2-05): the operator's assignment,
-- for every tenant, with no release. A feature's switch `<feature>.enabled` off here wins over every tenant's switch (the
-- setting is off_only from the tenant down). Written only by the database's owner (the operator: an SQL statement or a
-- migration); the API's role reads it. It names no tenant and no member, so it has no row-level security.
create table if not exists inst.platform_settings (
  key    text primary key check (key ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$'),
  value  jsonb not null,
  -- who set it: an operator, never a member (tests/erasure_columns.py explains it)
  set_by text not null,
  set_at bigint not null
);

-- teacher development's own switch table, from before the shared store: its rows move over once, then it goes
do $$ begin
  if to_regclass('inst.tdev_switches') is not null then
    insert into inst.feature_switches (tenant_id, feature, enabled, set_by, set_at)
      select tenant_id, 'tdev', enabled, set_by, set_at from inst.tdev_switches
      on conflict (tenant_id, feature) do nothing;
    drop table inst.tdev_switches;
  end if;
end $$;

-- a switch names who set it: not while that person's data in the tenant is being erased (038's lock, rule 'erasing')
drop trigger if exists feature_switch_erasing on inst.feature_switches;
create trigger feature_switch_erasing before insert or update on inst.feature_switches
  for each row execute function inst.tdev_write_allowed();

alter table inst.feature_switches enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert, update on inst.feature_switches to noema_app';
    execute 'grant select on inst.platform_settings to noema_app';
    execute 'revoke insert, update, delete, truncate on inst.platform_settings from noema_app';
    execute 'revoke delete on inst.feature_switches from noema_app';
  end if;
end $$;
