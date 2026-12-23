-- GENERATED from src/contracts/authz.ts (TABLE_POLICIES) by `npm run gen`: do not edit; change the rules there.
-- The row-level security of every institutions table (docs/adr/014, 015). Run after the files that create the tables;
-- safe to run again. The API connects as noema_app, which owns no table, so these always apply to it.

-- tenants
alter table inst.tenants enable row level security;
drop policy if exists tenants_read on inst.tenants;
drop policy if exists tenants_create on inst.tenants;
drop policy if exists tenants_change on inst.tenants;
drop policy if exists tenants_remove on inst.tenants;
drop policy if exists tenants_own on inst.tenants;
create policy tenants_read on inst.tenants for select using (inst.person_holds(id) or (created_by = inst.current_person() and inst.person_founds(id)));
create policy tenants_create on inst.tenants for insert with check (created_by = inst.current_person());
create policy tenants_change on inst.tenants for update using (inst.person_holds(id, array['owner', 'admin'])) with check (inst.person_holds(id, array['owner', 'admin']));

-- memberships
alter table inst.memberships enable row level security;
drop policy if exists memberships_read on inst.memberships;
drop policy if exists memberships_create on inst.memberships;
drop policy if exists memberships_change on inst.memberships;
drop policy if exists memberships_remove on inst.memberships;
drop policy if exists memberships_own on inst.memberships;
create policy memberships_read on inst.memberships for select using (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy memberships_create on inst.memberships for insert with check ((person_id = inst.current_person() and 'owner' = any (roles) and inst.person_founds(tenant_id)) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy memberships_change on inst.memberships for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- person_state
alter table inst.person_state enable row level security;
drop policy if exists person_state_read on inst.person_state;
drop policy if exists person_state_create on inst.person_state;
drop policy if exists person_state_change on inst.person_state;
drop policy if exists person_state_remove on inst.person_state;
drop policy if exists person_state_own on inst.person_state;
create policy person_state_read on inst.person_state for select using (person_id = inst.current_person());
create policy person_state_create on inst.person_state for insert with check (person_id = inst.current_person() and (active_tenant is null or inst.person_holds(active_tenant)));
create policy person_state_change on inst.person_state for update using (person_id = inst.current_person()) with check (person_id = inst.current_person() and (active_tenant is null or inst.person_holds(active_tenant)));

-- relations
alter table inst.relations enable row level security;
drop policy if exists relations_read on inst.relations;
drop policy if exists relations_create on inst.relations;
drop policy if exists relations_change on inst.relations;
drop policy if exists relations_remove on inst.relations;
drop policy if exists relations_own on inst.relations;
create policy relations_read on inst.relations for select using ((inst.person_holds(tenant_id) and (subject_id = inst.current_person() or object_id = inst.current_person())) or inst.person_related(tenant_id, 'co_teacher', subject_id) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy relations_create on inst.relations for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and created_by = inst.current_person());
create policy relations_remove on inst.relations for delete using (inst.person_holds(tenant_id, array['owner', 'admin']));

-- service_principals
alter table inst.service_principals enable row level security;
drop policy if exists service_principals_read on inst.service_principals;
drop policy if exists service_principals_create on inst.service_principals;
drop policy if exists service_principals_change on inst.service_principals;
drop policy if exists service_principals_remove on inst.service_principals;
drop policy if exists service_principals_own on inst.service_principals;
create policy service_principals_read on inst.service_principals for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy service_principals_create on inst.service_principals for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and sponsor_id = inst.current_person());
create policy service_principals_change on inst.service_principals for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- grants
alter table inst.grants enable row level security;
drop policy if exists grants_read on inst.grants;
drop policy if exists grants_create on inst.grants;
drop policy if exists grants_change on inst.grants;
drop policy if exists grants_remove on inst.grants;
drop policy if exists grants_own on inst.grants;
create policy grants_read on inst.grants for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy grants_create on inst.grants for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and issued_by = inst.current_person());
create policy grants_change on inst.grants for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- audit_log
alter table inst.audit_log enable row level security;
drop policy if exists audit_log_read on inst.audit_log;
drop policy if exists audit_log_create on inst.audit_log;
drop policy if exists audit_log_change on inst.audit_log;
drop policy if exists audit_log_remove on inst.audit_log;
drop policy if exists audit_log_own on inst.audit_log;
create policy audit_log_read on inst.audit_log for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy audit_log_create on inst.audit_log for insert with check (false);

-- oversight_items
alter table inst.oversight_items enable row level security;
drop policy if exists oversight_items_read on inst.oversight_items;
drop policy if exists oversight_items_create on inst.oversight_items;
drop policy if exists oversight_items_change on inst.oversight_items;
drop policy if exists oversight_items_remove on inst.oversight_items;
drop policy if exists oversight_items_own on inst.oversight_items;
create policy oversight_items_read on inst.oversight_items for select using ((requested_by = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy oversight_items_create on inst.oversight_items for insert with check (requested_by = inst.current_person() and inst.person_holds(tenant_id) and status = 'pending' and decided_by is null and decided_at is null);
create policy oversight_items_change on inst.oversight_items for update using (inst.person_holds(tenant_id, array['owner', 'admin']) and status = 'pending') with check (inst.person_holds(tenant_id, array['owner', 'admin']) and (status = 'approved' or status = 'rejected') and decided_by = inst.current_person());
