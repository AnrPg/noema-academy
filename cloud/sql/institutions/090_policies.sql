-- GENERATED from src/contracts/authz.ts (TABLE_POLICIES) by `npm run gen`: do not edit; change the rules there.
-- The row-level security of every institutions table (docs/adr/014, 015). Run after the files that create the tables;
-- safe to run again. The API connects as noema_app, which owns no table, so these always apply to it.

-- what a built-in role given in a unit allows there (UNIT_BUILTIN_ROLES; docs/adr/075): inst.person_may_in_unit asks it
create or replace function inst.unit_builtin_allows(p_role text, p_action text) returns boolean
  language sql immutable set search_path = inst, pg_temp as $$
  select case p_role
    when 'admin' then p_action = any (array['unit.manage', 'role.assign', 'calendar.manage', 'resource.manage', 'resource.reserve', 'class.staff', 'learner.view', 'learner.assess', 'enrolment.manage', 'record.support', 'library.approve', 'announcement.publish', 'learning.overview'])
    when 'teacher' then p_action = any (array['resource.reserve', 'learner.view', 'learner.assess'])
    when 'staff' then p_action = any (array['calendar.manage', 'resource.manage', 'resource.reserve', 'enrolment.manage', 'announcement.publish'])
    when 'counsellor' then p_action = any (array['wellbeing.review', 'wellbeing.counsel'])
    when 'wellbeing_reviewer' then p_action = any (array['wellbeing.review'])
    else false end
$$;
revoke all on function inst.unit_builtin_allows(text, text) from public;

-- a notification gets its deliveries from the person's own choices, which the one who tells them cannot read (security
-- definer); before a person chooses, e-mail for the kinds of DEFAULT_CHANNELS (src/contracts/notify.ts) that name it
create or replace function inst.notification_plan() returns trigger
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare
  p inst.notify_prefs%rowtype;
  chans jsonb;
  c text;
begin
  select * into p from inst.notify_prefs where person_id = new.person_id;
  chans := coalesce(p.channels -> new.kind,
                    case when new.kind in ('share.proposed', 'enrol.joined', 'assign.published', 'assign.graded', 'assign.resubmit', 'assign.peer_review', 'tutor.report', 'tutor.reminder', 'comm.announcement', 'comm.message', 'office.booked', 'office.cancelled', 'office.reminder', 'grades.report', 'tdev.observation', 'wellbeing.escalated', 'wellbeing.contact', 'wellbeing.role', 'roster.attention', 'comm.announcement_missed', 'cred.issued', 'cred.revoked', 'integ.lti_platform') then '["email"]'::jsonb else '[]'::jsonb end);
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

-- org_settings
alter table inst.org_settings enable row level security;
drop policy if exists org_settings_read on inst.org_settings;
drop policy if exists org_settings_create on inst.org_settings;
drop policy if exists org_settings_change on inst.org_settings;
drop policy if exists org_settings_remove on inst.org_settings;
drop policy if exists org_settings_own on inst.org_settings;
create policy org_settings_read on inst.org_settings for select using (inst.person_holds(tenant_id));
create policy org_settings_create on inst.org_settings for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy org_settings_change on inst.org_settings for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- relations
alter table inst.relations enable row level security;
drop policy if exists relations_read on inst.relations;
drop policy if exists relations_create on inst.relations;
drop policy if exists relations_change on inst.relations;
drop policy if exists relations_remove on inst.relations;
drop policy if exists relations_own on inst.relations;
create policy relations_read on inst.relations for select using ((inst.person_holds(tenant_id) and (subject_id = inst.current_person() or object_id = inst.current_person())) or inst.person_related(tenant_id, 'co_teacher', subject_id) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy relations_create on inst.relations for insert with check (created_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (relation = 'guardian_of' and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, object_id, 'enrolment.manage', false)))));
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
create policy oversight_items_change on inst.oversight_items for update using ((inst.person_holds(tenant_id, array['owner', 'admin']) or (requested_by = inst.current_person() and decider = 'requester')) and status = 'pending') with check ((inst.person_holds(tenant_id, array['owner', 'admin']) or (requested_by = inst.current_person() and decider = 'requester')) and (status = 'approved' or status = 'rejected') and decided_by = inst.current_person());

-- consents
alter table inst.consents enable row level security;
drop policy if exists consents_read on inst.consents;
drop policy if exists consents_create on inst.consents;
drop policy if exists consents_change on inst.consents;
drop policy if exists consents_remove on inst.consents;
drop policy if exists consents_own on inst.consents;
create policy consents_read on inst.consents for select using ((subject_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', subject_id) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy consents_create on inst.consents for insert with check (given_by = inst.current_person() and status = 'given' and withdrawn_at is null and ((subject_id = inst.current_person() and inst.person_holds(tenant_id) and basis = 'self') or (inst.person_related(tenant_id, 'guardian_of', subject_id) and inst.person_marked(tenant_id, subject_id) and basis = 'guardian')));
create policy consents_change on inst.consents for update using (status = 'given' and ((subject_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', subject_id))) with check (status = 'withdrawn' and withdrawn_by = inst.current_person() and ((subject_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', subject_id)));

-- under_age
alter table inst.under_age enable row level security;
drop policy if exists under_age_read on inst.under_age;
drop policy if exists under_age_create on inst.under_age;
drop policy if exists under_age_change on inst.under_age;
drop policy if exists under_age_remove on inst.under_age;
drop policy if exists under_age_own on inst.under_age;
create policy under_age_read on inst.under_age for select using ((person_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy under_age_create on inst.under_age for insert with check (marked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_related(tenant_id, 'guardian_of', person_id) or (person_id = inst.current_person() and inst.person_holds(tenant_id))));
create policy under_age_change on inst.under_age for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_related(tenant_id, 'guardian_of', person_id)) with check (marked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_related(tenant_id, 'guardian_of', person_id)));
create policy under_age_remove on inst.under_age for delete using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_related(tenant_id, 'guardian_of', person_id));

-- guardian_requests
alter table inst.guardian_requests enable row level security;
drop policy if exists guardian_requests_read on inst.guardian_requests;
drop policy if exists guardian_requests_create on inst.guardian_requests;
drop policy if exists guardian_requests_change on inst.guardian_requests;
drop policy if exists guardian_requests_remove on inst.guardian_requests;
drop policy if exists guardian_requests_own on inst.guardian_requests;
create policy guardian_requests_read on inst.guardian_requests for select using ((inst.person_holds(tenant_id) and (subject_id = inst.current_person() or guardian_id = inst.current_person() or requested_by = inst.current_person())) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy guardian_requests_create on inst.guardian_requests for insert with check (requested_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (subject_id = inst.current_person() and inst.person_holds(tenant_id))));

-- dpa_signatures
alter table inst.dpa_signatures enable row level security;
drop policy if exists dpa_signatures_read on inst.dpa_signatures;
drop policy if exists dpa_signatures_create on inst.dpa_signatures;
drop policy if exists dpa_signatures_change on inst.dpa_signatures;
drop policy if exists dpa_signatures_remove on inst.dpa_signatures;
drop policy if exists dpa_signatures_own on inst.dpa_signatures;
create policy dpa_signatures_read on inst.dpa_signatures for select using (inst.person_holds(tenant_id));
create policy dpa_signatures_create on inst.dpa_signatures for insert with check (signed_by = inst.current_person() and inst.person_holds(tenant_id, array['owner']));

-- retention_policies
alter table inst.retention_policies enable row level security;
drop policy if exists retention_policies_read on inst.retention_policies;
drop policy if exists retention_policies_create on inst.retention_policies;
drop policy if exists retention_policies_change on inst.retention_policies;
drop policy if exists retention_policies_remove on inst.retention_policies;
drop policy if exists retention_policies_own on inst.retention_policies;
create policy retention_policies_read on inst.retention_policies for select using (inst.person_holds(tenant_id));
create policy retention_policies_create on inst.retention_policies for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and set_by = inst.current_person());
create policy retention_policies_change on inst.retention_policies for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']) and set_by = inst.current_person());

-- erasure_requests
alter table inst.erasure_requests enable row level security;
drop policy if exists erasure_requests_read on inst.erasure_requests;
drop policy if exists erasure_requests_create on inst.erasure_requests;
drop policy if exists erasure_requests_change on inst.erasure_requests;
drop policy if exists erasure_requests_remove on inst.erasure_requests;
drop policy if exists erasure_requests_own on inst.erasure_requests;
create policy erasure_requests_read on inst.erasure_requests for select using (requested_by = inst.current_person() or (inst.person_holds(tenant_id) and subject_id = inst.current_person()) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy erasure_requests_create on inst.erasure_requests for insert with check (requested_by = inst.current_person() and status = 'requested' and ((subject_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_holds(tenant_id, array['owner', 'admin']) or (inst.person_related(tenant_id, 'guardian_of', subject_id) and inst.person_marked(tenant_id, subject_id))));

-- erasure_steps
alter table inst.erasure_steps enable row level security;
drop policy if exists erasure_steps_read on inst.erasure_steps;
drop policy if exists erasure_steps_create on inst.erasure_steps;
drop policy if exists erasure_steps_change on inst.erasure_steps;
drop policy if exists erasure_steps_remove on inst.erasure_steps;
drop policy if exists erasure_steps_own on inst.erasure_steps;
create policy erasure_steps_read on inst.erasure_steps for select using (requested_by = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy erasure_steps_create on inst.erasure_steps for insert with check (false);

-- invitations
alter table inst.invitations enable row level security;
drop policy if exists invitations_read on inst.invitations;
drop policy if exists invitations_create on inst.invitations;
drop policy if exists invitations_change on inst.invitations;
drop policy if exists invitations_remove on inst.invitations;
drop policy if exists invitations_own on inst.invitations;
create policy invitations_read on inst.invitations for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or (inst.person_holds(tenant_id) and created_by = inst.current_person()) or (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) and role = 'learner'));
create policy invitations_create on inst.invitations for insert with check (created_by = inst.current_person() and status = 'active' and (inst.person_holds(tenant_id, array['owner', 'admin']) or (inst.person_holds(tenant_id, array['teacher', 'staff']) and role = 'learner')));
create policy invitations_change on inst.invitations for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or (inst.person_holds(tenant_id) and created_by = inst.current_person()) or (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) and role = 'learner')) with check (status = 'revoked' and revoked_by = inst.current_person());

-- enrolments
alter table inst.enrolments enable row level security;
drop policy if exists enrolments_read on inst.enrolments;
drop policy if exists enrolments_create on inst.enrolments;
drop policy if exists enrolments_change on inst.enrolments;
drop policy if exists enrolments_remove on inst.enrolments;
drop policy if exists enrolments_own on inst.enrolments;
create policy enrolments_read on inst.enrolments for select using (person_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage') or inst.person_oversees_class(tenant_id, class_id));
create policy enrolments_create on inst.enrolments for insert with check ((role = 'learner' and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage'))) or (inst.person_holds(tenant_id, array['owner', 'admin']) and invitation_id is null));
create policy enrolments_change on inst.enrolments for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage'));

-- class_spaces
alter table inst.class_spaces enable row level security;
drop policy if exists class_spaces_read on inst.class_spaces;
drop policy if exists class_spaces_create on inst.class_spaces;
drop policy if exists class_spaces_change on inst.class_spaces;
drop policy if exists class_spaces_remove on inst.class_spaces;
drop policy if exists class_spaces_own on inst.class_spaces;
create policy class_spaces_read on inst.class_spaces for select using (inst.person_in_class(tenant_id, id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, id));
create policy class_spaces_create on inst.class_spaces for insert with check (created_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_holds(tenant_id, array['teacher'])));

-- class_posts
alter table inst.class_posts enable row level security;
drop policy if exists class_posts_read on inst.class_posts;
drop policy if exists class_posts_create on inst.class_posts;
drop policy if exists class_posts_change on inst.class_posts;
drop policy if exists class_posts_remove on inst.class_posts;
drop policy if exists class_posts_own on inst.class_posts;
create policy class_posts_read on inst.class_posts for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy class_posts_create on inst.class_posts for insert with check (author_id = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- class_roadmaps
alter table inst.class_roadmaps enable row level security;
drop policy if exists class_roadmaps_read on inst.class_roadmaps;
drop policy if exists class_roadmaps_create on inst.class_roadmaps;
drop policy if exists class_roadmaps_change on inst.class_roadmaps;
drop policy if exists class_roadmaps_remove on inst.class_roadmaps;
drop policy if exists class_roadmaps_own on inst.class_roadmaps;
create policy class_roadmaps_read on inst.class_roadmaps for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy class_roadmaps_create on inst.class_roadmaps for insert with check (attached_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- share_contracts
alter table inst.share_contracts enable row level security;
drop policy if exists share_contracts_read on inst.share_contracts;
drop policy if exists share_contracts_create on inst.share_contracts;
drop policy if exists share_contracts_change on inst.share_contracts;
drop policy if exists share_contracts_remove on inst.share_contracts;
drop policy if exists share_contracts_own on inst.share_contracts;
create policy share_contracts_read on inst.share_contracts for select using (person_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_related(tenant_id, 'guardian_of', person_id));
create policy share_contracts_create on inst.share_contracts for insert with check (proposed_by = inst.current_person() and status = 'proposed' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy share_contracts_change on inst.share_contracts for update using (person_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (person_id = inst.current_person() or (status = 'ended' and ended_by = inst.current_person()));

-- shared_events
alter table inst.shared_events enable row level security;
drop policy if exists shared_events_read on inst.shared_events;
drop policy if exists shared_events_create on inst.shared_events;
drop policy if exists shared_events_change on inst.shared_events;
drop policy if exists shared_events_remove on inst.shared_events;
drop policy if exists shared_events_own on inst.shared_events;
create policy shared_events_read on inst.shared_events for select using (person_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_related(tenant_id, 'guardian_of', person_id));
create policy shared_events_create on inst.shared_events for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy shared_events_change on inst.shared_events for update using (person_id = inst.current_person() and detail = 'aggregate') with check (person_id = inst.current_person() and detail = 'aggregate');

-- class_reteach
alter table inst.class_reteach enable row level security;
drop policy if exists class_reteach_read on inst.class_reteach;
drop policy if exists class_reteach_create on inst.class_reteach;
drop policy if exists class_reteach_change on inst.class_reteach;
drop policy if exists class_reteach_remove on inst.class_reteach;
drop policy if exists class_reteach_own on inst.class_reteach;
create policy class_reteach_read on inst.class_reteach for select using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy class_reteach_create on inst.class_reteach for insert with check (made_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- learning_outcomes
alter table inst.learning_outcomes enable row level security;
drop policy if exists learning_outcomes_read on inst.learning_outcomes;
drop policy if exists learning_outcomes_create on inst.learning_outcomes;
drop policy if exists learning_outcomes_change on inst.learning_outcomes;
drop policy if exists learning_outcomes_remove on inst.learning_outcomes;
drop policy if exists learning_outcomes_own on inst.learning_outcomes;
create policy learning_outcomes_read on inst.learning_outcomes for select using (inst.person_holds(tenant_id));
create policy learning_outcomes_create on inst.learning_outcomes for insert with check (made_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and (framework_id is null or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- outcome_frameworks
alter table inst.outcome_frameworks enable row level security;
drop policy if exists outcome_frameworks_read on inst.outcome_frameworks;
drop policy if exists outcome_frameworks_create on inst.outcome_frameworks;
drop policy if exists outcome_frameworks_change on inst.outcome_frameworks;
drop policy if exists outcome_frameworks_remove on inst.outcome_frameworks;
drop policy if exists outcome_frameworks_own on inst.outcome_frameworks;
create policy outcome_frameworks_read on inst.outcome_frameworks for select using (inst.person_holds(tenant_id));
create policy outcome_frameworks_create on inst.outcome_frameworks for insert with check (imported_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin']));

-- outcome_maps
alter table inst.outcome_maps enable row level security;
drop policy if exists outcome_maps_read on inst.outcome_maps;
drop policy if exists outcome_maps_create on inst.outcome_maps;
drop policy if exists outcome_maps_change on inst.outcome_maps;
drop policy if exists outcome_maps_remove on inst.outcome_maps;
drop policy if exists outcome_maps_own on inst.outcome_maps;
create policy outcome_maps_read on inst.outcome_maps for select using (inst.person_holds(tenant_id));
create policy outcome_maps_create on inst.outcome_maps for insert with check (made_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- lesson_plans
alter table inst.lesson_plans enable row level security;
drop policy if exists lesson_plans_read on inst.lesson_plans;
drop policy if exists lesson_plans_create on inst.lesson_plans;
drop policy if exists lesson_plans_change on inst.lesson_plans;
drop policy if exists lesson_plans_remove on inst.lesson_plans;
drop policy if exists lesson_plans_own on inst.lesson_plans;
create policy lesson_plans_read on inst.lesson_plans for select using (made_by = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or (inst.person_in_class(tenant_id, class_id, false) and status = 'published'));
create policy lesson_plans_create on inst.lesson_plans for insert with check (made_by = inst.current_person() and status = 'draft' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and (class_id is null or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy lesson_plans_change on inst.lesson_plans for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and ((made_by = inst.current_person() and class_id is null) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']))) with check (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and ((made_by = inst.current_person() and class_id is null) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy lesson_plans_remove on inst.lesson_plans for delete using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and status = 'draft' and (inst.person_holds(tenant_id, array['owner', 'admin']) or (made_by = inst.current_person() and (class_id is null or inst.person_in_class(tenant_id, class_id, true)))));

-- pedagogy_bindings
alter table inst.pedagogy_bindings enable row level security;
drop policy if exists pedagogy_bindings_read on inst.pedagogy_bindings;
drop policy if exists pedagogy_bindings_create on inst.pedagogy_bindings;
drop policy if exists pedagogy_bindings_change on inst.pedagogy_bindings;
drop policy if exists pedagogy_bindings_remove on inst.pedagogy_bindings;
drop policy if exists pedagogy_bindings_own on inst.pedagogy_bindings;
create policy pedagogy_bindings_read on inst.pedagogy_bindings for select using (inst.person_holds(tenant_id));
create policy pedagogy_bindings_create on inst.pedagogy_bindings for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and saved_by = inst.current_person());
create policy pedagogy_bindings_change on inst.pedagogy_bindings for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']) and saved_by = inst.current_person());

-- pedagogy_policies
alter table inst.pedagogy_policies enable row level security;
drop policy if exists pedagogy_policies_read on inst.pedagogy_policies;
drop policy if exists pedagogy_policies_create on inst.pedagogy_policies;
drop policy if exists pedagogy_policies_change on inst.pedagogy_policies;
drop policy if exists pedagogy_policies_remove on inst.pedagogy_policies;
drop policy if exists pedagogy_policies_own on inst.pedagogy_policies;
create policy pedagogy_policies_read on inst.pedagogy_policies for select using (inst.person_holds(tenant_id));
create policy pedagogy_policies_create on inst.pedagogy_policies for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and published_by = inst.current_person());

-- class_predictions
alter table inst.class_predictions enable row level security;
drop policy if exists class_predictions_read on inst.class_predictions;
drop policy if exists class_predictions_create on inst.class_predictions;
drop policy if exists class_predictions_change on inst.class_predictions;
drop policy if exists class_predictions_remove on inst.class_predictions;
drop policy if exists class_predictions_own on inst.class_predictions;
create policy class_predictions_read on inst.class_predictions for select using (made_by = inst.current_person());
create policy class_predictions_create on inst.class_predictions for insert with check (made_by = inst.current_person() and inst.person_in_class(tenant_id, class_id, true));

-- notify_prefs
alter table inst.notify_prefs enable row level security;
drop policy if exists notify_prefs_read on inst.notify_prefs;
drop policy if exists notify_prefs_create on inst.notify_prefs;
drop policy if exists notify_prefs_change on inst.notify_prefs;
drop policy if exists notify_prefs_remove on inst.notify_prefs;
drop policy if exists notify_prefs_own on inst.notify_prefs;
create policy notify_prefs_read on inst.notify_prefs for select using (person_id = inst.current_person());
create policy notify_prefs_create on inst.notify_prefs for insert with check (person_id = inst.current_person());
create policy notify_prefs_change on inst.notify_prefs for update using (person_id = inst.current_person()) with check (person_id = inst.current_person());

-- notifications
alter table inst.notifications enable row level security;
drop policy if exists notifications_read on inst.notifications;
drop policy if exists notifications_create on inst.notifications;
drop policy if exists notifications_change on inst.notifications;
drop policy if exists notifications_remove on inst.notifications;
drop policy if exists notifications_own on inst.notifications;
create policy notifications_read on inst.notifications for select using (person_id = inst.current_person());
create policy notifications_create on inst.notifications for insert with check (created_by = inst.current_person() and inst.person_holds(tenant_id) and (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) or kind = 'enrol.joined' or kind = 'comm.message' or (kind = 'comm.announcement' and inst.person_holds(tenant_id, array['staff'])) or kind = 'office.booked' or kind = 'office.cancelled' or (kind = 'office.reminder' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or (kind = 'wellbeing.escalated' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or (kind = 'wellbeing.contact' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or (kind = 'wellbeing.role' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or (kind = 'cred.issued' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or (kind = 'cred.revoked' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or (kind = 'integ.lti_platform' and inst.person_holds(tenant_id, array['owner']))));
create policy notifications_change on inst.notifications for update using (person_id = inst.current_person()) with check (person_id = inst.current_person());

-- notification_deliveries
alter table inst.notification_deliveries enable row level security;
drop policy if exists notification_deliveries_read on inst.notification_deliveries;
drop policy if exists notification_deliveries_create on inst.notification_deliveries;
drop policy if exists notification_deliveries_change on inst.notification_deliveries;
drop policy if exists notification_deliveries_remove on inst.notification_deliveries;
drop policy if exists notification_deliveries_own on inst.notification_deliveries;
create policy notification_deliveries_read on inst.notification_deliveries for select using (person_id = inst.current_person());
create policy notification_deliveries_create on inst.notification_deliveries for insert with check (false);

-- push_subscriptions
alter table inst.push_subscriptions enable row level security;
drop policy if exists push_subscriptions_read on inst.push_subscriptions;
drop policy if exists push_subscriptions_create on inst.push_subscriptions;
drop policy if exists push_subscriptions_change on inst.push_subscriptions;
drop policy if exists push_subscriptions_remove on inst.push_subscriptions;
drop policy if exists push_subscriptions_own on inst.push_subscriptions;
create policy push_subscriptions_read on inst.push_subscriptions for select using (person_id = inst.current_person());
create policy push_subscriptions_create on inst.push_subscriptions for insert with check (person_id = inst.current_person());
create policy push_subscriptions_remove on inst.push_subscriptions for delete using (person_id = inst.current_person());

-- assignments
alter table inst.assignments enable row level security;
drop policy if exists assignments_read on inst.assignments;
drop policy if exists assignments_create on inst.assignments;
drop policy if exists assignments_change on inst.assignments;
drop policy if exists assignments_remove on inst.assignments;
drop policy if exists assignments_own on inst.assignments;
create policy assignments_read on inst.assignments for select using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or (inst.person_in_class(tenant_id, class_id, false) and status = 'published' and (learners is null or inst.current_person() = any (learners))));
create policy assignments_create on inst.assignments for insert with check (created_by = inst.current_person() and status = 'draft' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy assignments_change on inst.assignments for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));

-- assignment_variants
alter table inst.assignment_variants enable row level security;
drop policy if exists assignment_variants_read on inst.assignment_variants;
drop policy if exists assignment_variants_create on inst.assignment_variants;
drop policy if exists assignment_variants_change on inst.assignment_variants;
drop policy if exists assignment_variants_remove on inst.assignment_variants;
drop policy if exists assignment_variants_own on inst.assignment_variants;
create policy assignment_variants_read on inst.assignment_variants for select using (learner_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy assignment_variants_create on inst.assignment_variants for insert with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy assignment_variants_change on inst.assignment_variants for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- assignment_extensions
alter table inst.assignment_extensions enable row level security;
drop policy if exists assignment_extensions_read on inst.assignment_extensions;
drop policy if exists assignment_extensions_create on inst.assignment_extensions;
drop policy if exists assignment_extensions_change on inst.assignment_extensions;
drop policy if exists assignment_extensions_remove on inst.assignment_extensions;
drop policy if exists assignment_extensions_own on inst.assignment_extensions;
create policy assignment_extensions_read on inst.assignment_extensions for select using (learner_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy assignment_extensions_create on inst.assignment_extensions for insert with check (granted_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy assignment_extensions_change on inst.assignment_extensions for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (granted_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- submissions
alter table inst.submissions enable row level security;
drop policy if exists submissions_read on inst.submissions;
drop policy if exists submissions_create on inst.submissions;
drop policy if exists submissions_change on inst.submissions;
drop policy if exists submissions_remove on inst.submissions;
drop policy if exists submissions_own on inst.submissions;
create policy submissions_read on inst.submissions for select using (learner_id = inst.current_person() or inst.current_person() = any (members) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy submissions_create on inst.submissions for insert with check (learner_id = inst.current_person() and status = 'started' and inst.person_in_class(tenant_id, class_id, false));
create policy submissions_change on inst.submissions for update using (learner_id = inst.current_person() or inst.current_person() = any (members)) with check ((learner_id = inst.current_person() or inst.current_person() = any (members)) and inst.person_in_class(tenant_id, class_id, false));

-- submission_parts
alter table inst.submission_parts enable row level security;
drop policy if exists submission_parts_read on inst.submission_parts;
drop policy if exists submission_parts_create on inst.submission_parts;
drop policy if exists submission_parts_change on inst.submission_parts;
drop policy if exists submission_parts_remove on inst.submission_parts;
drop policy if exists submission_parts_own on inst.submission_parts;
create policy submission_parts_read on inst.submission_parts for select using (learner_id = inst.current_person() or inst.current_person() = any (members) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy submission_parts_create on inst.submission_parts for insert with check (learner_id = inst.current_person() and inst.person_holds(tenant_id));
create policy submission_parts_change on inst.submission_parts for update using (learner_id = inst.current_person() or inst.current_person() = any (members)) with check (learner_id = inst.current_person() or inst.current_person() = any (members));

-- assignment_groups
alter table inst.assignment_groups enable row level security;
drop policy if exists assignment_groups_read on inst.assignment_groups;
drop policy if exists assignment_groups_create on inst.assignment_groups;
drop policy if exists assignment_groups_change on inst.assignment_groups;
drop policy if exists assignment_groups_remove on inst.assignment_groups;
drop policy if exists assignment_groups_own on inst.assignment_groups;
create policy assignment_groups_read on inst.assignment_groups for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy assignment_groups_create on inst.assignment_groups for insert with check (formed_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy assignment_groups_remove on inst.assignment_groups for delete using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));

-- peer_reviews
alter table inst.peer_reviews enable row level security;
drop policy if exists peer_reviews_read on inst.peer_reviews;
drop policy if exists peer_reviews_create on inst.peer_reviews;
drop policy if exists peer_reviews_change on inst.peer_reviews;
drop policy if exists peer_reviews_remove on inst.peer_reviews;
drop policy if exists peer_reviews_own on inst.peer_reviews;
create policy peer_reviews_read on inst.peer_reviews for select using (reviewer_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy peer_reviews_create on inst.peer_reviews for insert with check (assigned_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy peer_reviews_change on inst.peer_reviews for update using (reviewer_id = inst.current_person()) with check (reviewer_id = inst.current_person());

-- tutor_clients
alter table inst.tutor_clients enable row level security;
drop policy if exists tutor_clients_read on inst.tutor_clients;
drop policy if exists tutor_clients_create on inst.tutor_clients;
drop policy if exists tutor_clients_change on inst.tutor_clients;
drop policy if exists tutor_clients_remove on inst.tutor_clients;
drop policy if exists tutor_clients_own on inst.tutor_clients;
create policy tutor_clients_read on inst.tutor_clients for select using (tutor_id = inst.current_person() or learner_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy tutor_clients_create on inst.tutor_clients for insert with check (tutor_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tutor_client_notes
alter table inst.tutor_client_notes enable row level security;
drop policy if exists tutor_client_notes_read on inst.tutor_client_notes;
drop policy if exists tutor_client_notes_create on inst.tutor_client_notes;
drop policy if exists tutor_client_notes_change on inst.tutor_client_notes;
drop policy if exists tutor_client_notes_remove on inst.tutor_client_notes;
drop policy if exists tutor_client_notes_own on inst.tutor_client_notes;
create policy tutor_client_notes_read on inst.tutor_client_notes for select using (tutor_id = inst.current_person());
create policy tutor_client_notes_create on inst.tutor_client_notes for insert with check (tutor_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tutor_availability
alter table inst.tutor_availability enable row level security;
drop policy if exists tutor_availability_read on inst.tutor_availability;
drop policy if exists tutor_availability_create on inst.tutor_availability;
drop policy if exists tutor_availability_change on inst.tutor_availability;
drop policy if exists tutor_availability_remove on inst.tutor_availability;
drop policy if exists tutor_availability_own on inst.tutor_availability;
create policy tutor_availability_read on inst.tutor_availability for select using (inst.person_holds(tenant_id));
create policy tutor_availability_create on inst.tutor_availability for insert with check (tutor_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tutor_availability_change on inst.tutor_availability for update using (tutor_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher'])) with check (tutor_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tutor_bookings
alter table inst.tutor_bookings enable row level security;
drop policy if exists tutor_bookings_read on inst.tutor_bookings;
drop policy if exists tutor_bookings_create on inst.tutor_bookings;
drop policy if exists tutor_bookings_change on inst.tutor_bookings;
drop policy if exists tutor_bookings_remove on inst.tutor_bookings;
drop policy if exists tutor_bookings_own on inst.tutor_bookings;
create policy tutor_bookings_read on inst.tutor_bookings for select using (tutor_id = inst.current_person() or learner_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy tutor_bookings_create on inst.tutor_bookings for insert with check (booked_by = inst.current_person() and inst.person_holds(tenant_id) and (tutor_id = inst.current_person() or learner_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id)));
create policy tutor_bookings_change on inst.tutor_bookings for update using (tutor_id = inst.current_person() or learner_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id)) with check (status = 'cancelled' and cancelled_by = inst.current_person());

-- gradebooks
alter table inst.gradebooks enable row level security;
drop policy if exists gradebooks_read on inst.gradebooks;
drop policy if exists gradebooks_create on inst.gradebooks;
drop policy if exists gradebooks_change on inst.gradebooks;
drop policy if exists gradebooks_remove on inst.gradebooks;
drop policy if exists gradebooks_own on inst.gradebooks;
create policy gradebooks_read on inst.gradebooks for select using (inst.person_holds(tenant_id));
create policy gradebooks_create on inst.gradebooks for insert with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy gradebooks_change on inst.gradebooks for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- grade_scales
alter table inst.grade_scales enable row level security;
drop policy if exists grade_scales_read on inst.grade_scales;
drop policy if exists grade_scales_create on inst.grade_scales;
drop policy if exists grade_scales_change on inst.grade_scales;
drop policy if exists grade_scales_remove on inst.grade_scales;
drop policy if exists grade_scales_own on inst.grade_scales;
create policy grade_scales_read on inst.grade_scales for select using (inst.person_holds(tenant_id));
create policy grade_scales_create on inst.grade_scales for insert with check (created_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- grade_entries
alter table inst.grade_entries enable row level security;
drop policy if exists grade_entries_read on inst.grade_entries;
drop policy if exists grade_entries_create on inst.grade_entries;
drop policy if exists grade_entries_change on inst.grade_entries;
drop policy if exists grade_entries_remove on inst.grade_entries;
drop policy if exists grade_entries_own on inst.grade_entries;
create policy grade_entries_read on inst.grade_entries for select using (learner_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy grade_entries_create on inst.grade_entries for insert with check (recorded_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- tutor_reports
alter table inst.tutor_reports enable row level security;
drop policy if exists tutor_reports_read on inst.tutor_reports;
drop policy if exists tutor_reports_create on inst.tutor_reports;
drop policy if exists tutor_reports_change on inst.tutor_reports;
drop policy if exists tutor_reports_remove on inst.tutor_reports;
drop policy if exists tutor_reports_own on inst.tutor_reports;
create policy tutor_reports_read on inst.tutor_reports for select using (tutor_id = inst.current_person() or (status = 'sent' and (learner_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id) or inst.person_holds(tenant_id, array['owner', 'admin']))));
create policy tutor_reports_create on inst.tutor_reports for insert with check (tutor_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tutor_reports_change on inst.tutor_reports for update using (tutor_id = inst.current_person()) with check (tutor_id = inst.current_person());
create policy tutor_reports_remove on inst.tutor_reports for delete using (tutor_id = inst.current_person() and status = 'draft');

-- tutor_packages
alter table inst.tutor_packages enable row level security;
drop policy if exists tutor_packages_read on inst.tutor_packages;
drop policy if exists tutor_packages_create on inst.tutor_packages;
drop policy if exists tutor_packages_change on inst.tutor_packages;
drop policy if exists tutor_packages_remove on inst.tutor_packages;
drop policy if exists tutor_packages_own on inst.tutor_packages;
create policy tutor_packages_read on inst.tutor_packages for select using (tutor_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id) or learner_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy tutor_packages_create on inst.tutor_packages for insert with check (tutor_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tutor_ledger
alter table inst.tutor_ledger enable row level security;
drop policy if exists tutor_ledger_read on inst.tutor_ledger;
drop policy if exists tutor_ledger_create on inst.tutor_ledger;
drop policy if exists tutor_ledger_change on inst.tutor_ledger;
drop policy if exists tutor_ledger_remove on inst.tutor_ledger;
drop policy if exists tutor_ledger_own on inst.tutor_ledger;
create policy tutor_ledger_read on inst.tutor_ledger for select using (tutor_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id) or learner_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy tutor_ledger_create on inst.tutor_ledger for insert with check (tutor_id = inst.current_person() and recorded_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- submission_versions
alter table inst.submission_versions enable row level security;
drop policy if exists submission_versions_read on inst.submission_versions;
drop policy if exists submission_versions_create on inst.submission_versions;
drop policy if exists submission_versions_change on inst.submission_versions;
drop policy if exists submission_versions_remove on inst.submission_versions;
drop policy if exists submission_versions_own on inst.submission_versions;
create policy submission_versions_read on inst.submission_versions for select using (learner_id = inst.current_person() or inst.current_person() = any (members) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy submission_versions_create on inst.submission_versions for insert with check (reopened_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- assignment_rubrics
alter table inst.assignment_rubrics enable row level security;
drop policy if exists assignment_rubrics_read on inst.assignment_rubrics;
drop policy if exists assignment_rubrics_create on inst.assignment_rubrics;
drop policy if exists assignment_rubrics_change on inst.assignment_rubrics;
drop policy if exists assignment_rubrics_remove on inst.assignment_rubrics;
drop policy if exists assignment_rubrics_own on inst.assignment_rubrics;
create policy assignment_rubrics_read on inst.assignment_rubrics for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy assignment_rubrics_create on inst.assignment_rubrics for insert with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy assignment_rubrics_change on inst.assignment_rubrics for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- submission_grades
alter table inst.submission_grades enable row level security;
drop policy if exists submission_grades_read on inst.submission_grades;
drop policy if exists submission_grades_create on inst.submission_grades;
drop policy if exists submission_grades_change on inst.submission_grades;
drop policy if exists submission_grades_remove on inst.submission_grades;
drop policy if exists submission_grades_own on inst.submission_grades;
create policy submission_grades_read on inst.submission_grades for select using (learner_id = inst.current_person() or inst.current_person() = any (members) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy submission_grades_create on inst.submission_grades for insert with check (graded_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- submission_comments
alter table inst.submission_comments enable row level security;
drop policy if exists submission_comments_read on inst.submission_comments;
drop policy if exists submission_comments_create on inst.submission_comments;
drop policy if exists submission_comments_change on inst.submission_comments;
drop policy if exists submission_comments_remove on inst.submission_comments;
drop policy if exists submission_comments_own on inst.submission_comments;
create policy submission_comments_read on inst.submission_comments for select using (learner_id = inst.current_person() or inst.current_person() = any (members) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy submission_comments_create on inst.submission_comments for insert with check (made_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- file_garbage
alter table inst.file_garbage enable row level security;
drop policy if exists file_garbage_read on inst.file_garbage;
drop policy if exists file_garbage_create on inst.file_garbage;
drop policy if exists file_garbage_change on inst.file_garbage;
drop policy if exists file_garbage_remove on inst.file_garbage;
drop policy if exists file_garbage_own on inst.file_garbage;
create policy file_garbage_read on inst.file_garbage for select using (false);
create policy file_garbage_create on inst.file_garbage for insert with check (false);

-- item_stats_scopes
alter table inst.item_stats_scopes enable row level security;
drop policy if exists item_stats_scopes_read on inst.item_stats_scopes;
drop policy if exists item_stats_scopes_create on inst.item_stats_scopes;
drop policy if exists item_stats_scopes_change on inst.item_stats_scopes;
drop policy if exists item_stats_scopes_remove on inst.item_stats_scopes;
drop policy if exists item_stats_scopes_own on inst.item_stats_scopes;
create policy item_stats_scopes_read on inst.item_stats_scopes for select using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy item_stats_scopes_create on inst.item_stats_scopes for insert with check (false);

-- item_stats
alter table inst.item_stats enable row level security;
drop policy if exists item_stats_read on inst.item_stats;
drop policy if exists item_stats_create on inst.item_stats;
drop policy if exists item_stats_change on inst.item_stats;
drop policy if exists item_stats_remove on inst.item_stats;
drop policy if exists item_stats_own on inst.item_stats;
create policy item_stats_read on inst.item_stats for select using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy item_stats_create on inst.item_stats for insert with check (false);

-- programme_runs
alter table inst.programme_runs enable row level security;
drop policy if exists programme_runs_read on inst.programme_runs;
drop policy if exists programme_runs_create on inst.programme_runs;
drop policy if exists programme_runs_change on inst.programme_runs;
drop policy if exists programme_runs_remove on inst.programme_runs;
drop policy if exists programme_runs_own on inst.programme_runs;
create policy programme_runs_read on inst.programme_runs for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy programme_runs_create on inst.programme_runs for insert with check (false);

-- programme_coverage
alter table inst.programme_coverage enable row level security;
drop policy if exists programme_coverage_read on inst.programme_coverage;
drop policy if exists programme_coverage_create on inst.programme_coverage;
drop policy if exists programme_coverage_change on inst.programme_coverage;
drop policy if exists programme_coverage_remove on inst.programme_coverage;
drop policy if exists programme_coverage_own on inst.programme_coverage;
create policy programme_coverage_read on inst.programme_coverage for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'learning.overview'));
create policy programme_coverage_create on inst.programme_coverage for insert with check (false);

-- programme_cells
alter table inst.programme_cells enable row level security;
drop policy if exists programme_cells_read on inst.programme_cells;
drop policy if exists programme_cells_create on inst.programme_cells;
drop policy if exists programme_cells_change on inst.programme_cells;
drop policy if exists programme_cells_remove on inst.programme_cells;
drop policy if exists programme_cells_own on inst.programme_cells;
create policy programme_cells_read on inst.programme_cells for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'learning.overview'));
create policy programme_cells_create on inst.programme_cells for insert with check (false);

-- programme_misconceptions
alter table inst.programme_misconceptions enable row level security;
drop policy if exists programme_misconceptions_read on inst.programme_misconceptions;
drop policy if exists programme_misconceptions_create on inst.programme_misconceptions;
drop policy if exists programme_misconceptions_change on inst.programme_misconceptions;
drop policy if exists programme_misconceptions_remove on inst.programme_misconceptions;
drop policy if exists programme_misconceptions_own on inst.programme_misconceptions;
create policy programme_misconceptions_read on inst.programme_misconceptions for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'learning.overview'));
create policy programme_misconceptions_create on inst.programme_misconceptions for insert with check (false);

-- webhook_subscriptions
alter table inst.webhook_subscriptions enable row level security;
drop policy if exists webhook_subscriptions_read on inst.webhook_subscriptions;
drop policy if exists webhook_subscriptions_create on inst.webhook_subscriptions;
drop policy if exists webhook_subscriptions_change on inst.webhook_subscriptions;
drop policy if exists webhook_subscriptions_remove on inst.webhook_subscriptions;
drop policy if exists webhook_subscriptions_own on inst.webhook_subscriptions;
create policy webhook_subscriptions_read on inst.webhook_subscriptions for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy webhook_subscriptions_create on inst.webhook_subscriptions for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and created_by = inst.current_person() and status = 'active');
create policy webhook_subscriptions_change on inst.webhook_subscriptions for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']) and status = 'disabled');

-- webhook_deliveries
alter table inst.webhook_deliveries enable row level security;
drop policy if exists webhook_deliveries_read on inst.webhook_deliveries;
drop policy if exists webhook_deliveries_create on inst.webhook_deliveries;
drop policy if exists webhook_deliveries_change on inst.webhook_deliveries;
drop policy if exists webhook_deliveries_remove on inst.webhook_deliveries;
drop policy if exists webhook_deliveries_own on inst.webhook_deliveries;
create policy webhook_deliveries_read on inst.webhook_deliveries for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy webhook_deliveries_create on inst.webhook_deliveries for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and status = 'pending' and replay = 'true');

-- feature_switches
alter table inst.feature_switches enable row level security;
drop policy if exists feature_switches_read on inst.feature_switches;
drop policy if exists feature_switches_create on inst.feature_switches;
drop policy if exists feature_switches_change on inst.feature_switches;
drop policy if exists feature_switches_remove on inst.feature_switches;
drop policy if exists feature_switches_own on inst.feature_switches;
create policy feature_switches_read on inst.feature_switches for select using (inst.person_holds(tenant_id));
create policy feature_switches_create on inst.feature_switches for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and set_by = inst.current_person());
create policy feature_switches_change on inst.feature_switches for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']) and set_by = inst.current_person());

-- tdev_rehearsals
alter table inst.tdev_rehearsals enable row level security;
drop policy if exists tdev_rehearsals_read on inst.tdev_rehearsals;
drop policy if exists tdev_rehearsals_create on inst.tdev_rehearsals;
drop policy if exists tdev_rehearsals_change on inst.tdev_rehearsals;
drop policy if exists tdev_rehearsals_remove on inst.tdev_rehearsals;
drop policy if exists tdev_rehearsals_own on inst.tdev_rehearsals;
create policy tdev_rehearsals_read on inst.tdev_rehearsals for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_rehearsals_create on inst.tdev_rehearsals for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_simulations
alter table inst.tdev_simulations enable row level security;
drop policy if exists tdev_simulations_read on inst.tdev_simulations;
drop policy if exists tdev_simulations_create on inst.tdev_simulations;
drop policy if exists tdev_simulations_change on inst.tdev_simulations;
drop policy if exists tdev_simulations_remove on inst.tdev_simulations;
drop policy if exists tdev_simulations_own on inst.tdev_simulations;
create policy tdev_simulations_read on inst.tdev_simulations for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_simulations_create on inst.tdev_simulations for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tdev_simulations_change on inst.tdev_simulations for update using (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher'])) with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_reflections
alter table inst.tdev_reflections enable row level security;
drop policy if exists tdev_reflections_read on inst.tdev_reflections;
drop policy if exists tdev_reflections_create on inst.tdev_reflections;
drop policy if exists tdev_reflections_change on inst.tdev_reflections;
drop policy if exists tdev_reflections_remove on inst.tdev_reflections;
drop policy if exists tdev_reflections_own on inst.tdev_reflections;
create policy tdev_reflections_read on inst.tdev_reflections for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_reflections_create on inst.tdev_reflections for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tdev_reflections_change on inst.tdev_reflections for update using (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher'])) with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_advisor_suggestions
alter table inst.tdev_advisor_suggestions enable row level security;
drop policy if exists tdev_advisor_suggestions_read on inst.tdev_advisor_suggestions;
drop policy if exists tdev_advisor_suggestions_create on inst.tdev_advisor_suggestions;
drop policy if exists tdev_advisor_suggestions_change on inst.tdev_advisor_suggestions;
drop policy if exists tdev_advisor_suggestions_remove on inst.tdev_advisor_suggestions;
drop policy if exists tdev_advisor_suggestions_own on inst.tdev_advisor_suggestions;
create policy tdev_advisor_suggestions_read on inst.tdev_advisor_suggestions for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_advisor_suggestions_create on inst.tdev_advisor_suggestions for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tdev_advisor_suggestions_change on inst.tdev_advisor_suggestions for update using (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher'])) with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_studies
alter table inst.tdev_studies enable row level security;
drop policy if exists tdev_studies_read on inst.tdev_studies;
drop policy if exists tdev_studies_create on inst.tdev_studies;
drop policy if exists tdev_studies_change on inst.tdev_studies;
drop policy if exists tdev_studies_remove on inst.tdev_studies;
drop policy if exists tdev_studies_own on inst.tdev_studies;
create policy tdev_studies_read on inst.tdev_studies for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_studies_create on inst.tdev_studies for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_progress
alter table inst.tdev_progress enable row level security;
drop policy if exists tdev_progress_read on inst.tdev_progress;
drop policy if exists tdev_progress_create on inst.tdev_progress;
drop policy if exists tdev_progress_change on inst.tdev_progress;
drop policy if exists tdev_progress_remove on inst.tdev_progress;
drop policy if exists tdev_progress_own on inst.tdev_progress;
create policy tdev_progress_read on inst.tdev_progress for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_progress_create on inst.tdev_progress for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_progress_heads
alter table inst.tdev_progress_heads enable row level security;
drop policy if exists tdev_progress_heads_read on inst.tdev_progress_heads;
drop policy if exists tdev_progress_heads_create on inst.tdev_progress_heads;
drop policy if exists tdev_progress_heads_change on inst.tdev_progress_heads;
drop policy if exists tdev_progress_heads_remove on inst.tdev_progress_heads;
drop policy if exists tdev_progress_heads_own on inst.tdev_progress_heads;
create policy tdev_progress_heads_read on inst.tdev_progress_heads for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_progress_heads_create on inst.tdev_progress_heads for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tdev_progress_heads_change on inst.tdev_progress_heads for update using (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher'])) with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_badges
alter table inst.tdev_badges enable row level security;
drop policy if exists tdev_badges_read on inst.tdev_badges;
drop policy if exists tdev_badges_create on inst.tdev_badges;
drop policy if exists tdev_badges_change on inst.tdev_badges;
drop policy if exists tdev_badges_remove on inst.tdev_badges;
drop policy if exists tdev_badges_own on inst.tdev_badges;
create policy tdev_badges_read on inst.tdev_badges for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy tdev_badges_create on inst.tdev_badges for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_observations
alter table inst.tdev_observations enable row level security;
drop policy if exists tdev_observations_read on inst.tdev_observations;
drop policy if exists tdev_observations_create on inst.tdev_observations;
drop policy if exists tdev_observations_change on inst.tdev_observations;
drop policy if exists tdev_observations_remove on inst.tdev_observations;
drop policy if exists tdev_observations_own on inst.tdev_observations;
create policy tdev_observations_read on inst.tdev_observations for select using ((person_id = inst.current_person() or observer_id = inst.current_person()) and inst.person_holds(tenant_id));
create policy tdev_observations_create on inst.tdev_observations for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and status = 'requested');
create policy tdev_observations_change on inst.tdev_observations for update using (observer_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and status = 'requested') with check (observer_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']) and (status = 'declined' or status = 'submitted'));

-- tdev_practice_groups
alter table inst.tdev_practice_groups enable row level security;
drop policy if exists tdev_practice_groups_read on inst.tdev_practice_groups;
drop policy if exists tdev_practice_groups_create on inst.tdev_practice_groups;
drop policy if exists tdev_practice_groups_change on inst.tdev_practice_groups;
drop policy if exists tdev_practice_groups_remove on inst.tdev_practice_groups;
drop policy if exists tdev_practice_groups_own on inst.tdev_practice_groups;
create policy tdev_practice_groups_read on inst.tdev_practice_groups for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tdev_practice_groups_create on inst.tdev_practice_groups for insert with check (created_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));

-- tdev_group_members
alter table inst.tdev_group_members enable row level security;
drop policy if exists tdev_group_members_read on inst.tdev_group_members;
drop policy if exists tdev_group_members_create on inst.tdev_group_members;
drop policy if exists tdev_group_members_change on inst.tdev_group_members;
drop policy if exists tdev_group_members_remove on inst.tdev_group_members;
drop policy if exists tdev_group_members_own on inst.tdev_group_members;
create policy tdev_group_members_read on inst.tdev_group_members for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tdev_group_members_create on inst.tdev_group_members for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher']));
create policy tdev_group_members_remove on inst.tdev_group_members for delete using (person_id = inst.current_person());

-- org_units
alter table inst.org_units enable row level security;
drop policy if exists org_units_read on inst.org_units;
drop policy if exists org_units_create on inst.org_units;
drop policy if exists org_units_change on inst.org_units;
drop policy if exists org_units_remove on inst.org_units;
drop policy if exists org_units_own on inst.org_units;
create policy org_units_read on inst.org_units for select using (inst.person_holds(tenant_id));
create policy org_units_create on inst.org_units for insert with check (created_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, parent_id, 'unit.manage')));
create policy org_units_change on inst.org_units for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, id, 'unit.manage')) with check (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, parent_id, 'unit.manage'));

-- org_unit_paths
alter table inst.org_unit_paths enable row level security;
drop policy if exists org_unit_paths_read on inst.org_unit_paths;
drop policy if exists org_unit_paths_create on inst.org_unit_paths;
drop policy if exists org_unit_paths_change on inst.org_unit_paths;
drop policy if exists org_unit_paths_remove on inst.org_unit_paths;
drop policy if exists org_unit_paths_own on inst.org_unit_paths;
create policy org_unit_paths_read on inst.org_unit_paths for select using (inst.person_holds(tenant_id));
create policy org_unit_paths_create on inst.org_unit_paths for insert with check (false);

-- role_definitions
alter table inst.role_definitions enable row level security;
drop policy if exists role_definitions_read on inst.role_definitions;
drop policy if exists role_definitions_create on inst.role_definitions;
drop policy if exists role_definitions_change on inst.role_definitions;
drop policy if exists role_definitions_remove on inst.role_definitions;
drop policy if exists role_definitions_own on inst.role_definitions;
create policy role_definitions_read on inst.role_definitions for select using (inst.person_holds(tenant_id));
create policy role_definitions_create on inst.role_definitions for insert with check (created_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin']));
create policy role_definitions_change on inst.role_definitions for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- unit_roles
alter table inst.unit_roles enable row level security;
drop policy if exists unit_roles_read on inst.unit_roles;
drop policy if exists unit_roles_create on inst.unit_roles;
drop policy if exists unit_roles_change on inst.unit_roles;
drop policy if exists unit_roles_remove on inst.unit_roles;
drop policy if exists unit_roles_own on inst.unit_roles;
create policy unit_roles_read on inst.unit_roles for select using ((person_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'role.assign'));
create policy unit_roles_create on inst.unit_roles for insert with check (granted_by = inst.current_person() and revoked_at is null and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'role.assign')));
create policy unit_roles_change on inst.unit_roles for update using (revoked_at is null and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'role.assign'))) with check (revoked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'role.assign')));

-- calendars
alter table inst.calendars enable row level security;
drop policy if exists calendars_read on inst.calendars;
drop policy if exists calendars_create on inst.calendars;
drop policy if exists calendars_change on inst.calendars;
drop policy if exists calendars_remove on inst.calendars;
drop policy if exists calendars_own on inst.calendars;
create policy calendars_read on inst.calendars for select using (inst.person_holds(tenant_id));
create policy calendars_create on inst.calendars for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'calendar.manage')));
create policy calendars_change on inst.calendars for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'calendar.manage')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'calendar.manage')));

-- calendar_periods
alter table inst.calendar_periods enable row level security;
drop policy if exists calendar_periods_read on inst.calendar_periods;
drop policy if exists calendar_periods_create on inst.calendar_periods;
drop policy if exists calendar_periods_change on inst.calendar_periods;
drop policy if exists calendar_periods_remove on inst.calendar_periods;
drop policy if exists calendar_periods_own on inst.calendar_periods;
create policy calendar_periods_read on inst.calendar_periods for select using (inst.person_holds(tenant_id));
create policy calendar_periods_create on inst.calendar_periods for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'calendar.manage'));
create policy calendar_periods_change on inst.calendar_periods for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'calendar.manage')) with check (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'calendar.manage'));
create policy calendar_periods_remove on inst.calendar_periods for delete using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'calendar.manage'));

-- branding
alter table inst.branding enable row level security;
drop policy if exists branding_read on inst.branding;
drop policy if exists branding_create on inst.branding;
drop policy if exists branding_change on inst.branding;
drop policy if exists branding_remove on inst.branding;
drop policy if exists branding_own on inst.branding;
create policy branding_read on inst.branding for select using (inst.person_holds(tenant_id));
create policy branding_create on inst.branding for insert with check (updated_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin']));
create policy branding_change on inst.branding for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (updated_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin']));

-- resources
alter table inst.resources enable row level security;
drop policy if exists resources_read on inst.resources;
drop policy if exists resources_create on inst.resources;
drop policy if exists resources_change on inst.resources;
drop policy if exists resources_remove on inst.resources;
drop policy if exists resources_own on inst.resources;
create policy resources_read on inst.resources for select using (inst.person_holds(tenant_id));
create policy resources_create on inst.resources for insert with check (created_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'resource.manage')));

-- reservations
alter table inst.reservations enable row level security;
drop policy if exists reservations_read on inst.reservations;
drop policy if exists reservations_create on inst.reservations;
drop policy if exists reservations_change on inst.reservations;
drop policy if exists reservations_remove on inst.reservations;
drop policy if exists reservations_own on inst.reservations;
create policy reservations_read on inst.reservations for select using (inst.person_holds(tenant_id));
create policy reservations_create on inst.reservations for insert with check (reserved_by = inst.current_person() and status = 'active' and (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'resource.reserve')));
create policy reservations_change on inst.reservations for update using (status = 'active' and ((reserved_by = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'resource.manage'))) with check (status = 'cancelled' and cancelled_by = inst.current_person());

-- library_items
alter table inst.library_items enable row level security;
drop policy if exists library_items_read on inst.library_items;
drop policy if exists library_items_create on inst.library_items;
drop policy if exists library_items_change on inst.library_items;
drop policy if exists library_items_remove on inst.library_items;
drop policy if exists library_items_own on inst.library_items;
create policy library_items_read on inst.library_items for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy library_items_create on inst.library_items for insert with check (created_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy library_items_change on inst.library_items for update using ((created_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'library.approve')) with check ((created_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'library.approve'));

-- library_versions
alter table inst.library_versions enable row level security;
drop policy if exists library_versions_read on inst.library_versions;
drop policy if exists library_versions_create on inst.library_versions;
drop policy if exists library_versions_change on inst.library_versions;
drop policy if exists library_versions_remove on inst.library_versions;
drop policy if exists library_versions_own on inst.library_versions;
create policy library_versions_read on inst.library_versions for select using ((inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']) and (status = 'published' or status = 'superseded')) or (made_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'library.approve'));
create policy library_versions_create on inst.library_versions for insert with check (made_by = inst.current_person() and status = 'draft' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy library_versions_change on inst.library_versions for update using ((made_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'library.approve')) with check ((made_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'library.approve'));

-- course_copies
alter table inst.course_copies enable row level security;
drop policy if exists course_copies_read on inst.course_copies;
drop policy if exists course_copies_create on inst.course_copies;
drop policy if exists course_copies_change on inst.course_copies;
drop policy if exists course_copies_remove on inst.course_copies;
drop policy if exists course_copies_own on inst.course_copies;
create policy course_copies_read on inst.course_copies for select using ((copied_by = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_in_class(tenant_id, to_class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy course_copies_create on inst.course_copies for insert with check (copied_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, to_class_id, true)));

-- class_staff
alter table inst.class_staff enable row level security;
drop policy if exists class_staff_read on inst.class_staff;
drop policy if exists class_staff_create on inst.class_staff;
drop policy if exists class_staff_change on inst.class_staff;
drop policy if exists class_staff_remove on inst.class_staff;
drop policy if exists class_staff_own on inst.class_staff;
create policy class_staff_read on inst.class_staff for select using ((person_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy class_staff_create on inst.class_staff for insert with check (added_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'class.staff')));

-- class_groups
alter table inst.class_groups enable row level security;
drop policy if exists class_groups_read on inst.class_groups;
drop policy if exists class_groups_create on inst.class_groups;
drop policy if exists class_groups_change on inst.class_groups;
drop policy if exists class_groups_remove on inst.class_groups;
drop policy if exists class_groups_own on inst.class_groups;
create policy class_groups_read on inst.class_groups for select using ((inst.current_person() = any (members) and inst.person_in_class(tenant_id, class_id, false)) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy class_groups_create on inst.class_groups for insert with check (formed_by = inst.current_person() and updated_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy class_groups_change on inst.class_groups for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (updated_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- class_video_links
alter table inst.class_video_links enable row level security;
drop policy if exists class_video_links_read on inst.class_video_links;
drop policy if exists class_video_links_create on inst.class_video_links;
drop policy if exists class_video_links_change on inst.class_video_links;
drop policy if exists class_video_links_remove on inst.class_video_links;
drop policy if exists class_video_links_own on inst.class_video_links;
create policy class_video_links_read on inst.class_video_links for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy class_video_links_create on inst.class_video_links for insert with check (added_by = inst.current_person() and status = 'active' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy class_video_links_change on inst.class_video_links for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (status = 'removed' and removed_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- live_sessions
alter table inst.live_sessions enable row level security;
drop policy if exists live_sessions_read on inst.live_sessions;
drop policy if exists live_sessions_create on inst.live_sessions;
drop policy if exists live_sessions_change on inst.live_sessions;
drop policy if exists live_sessions_remove on inst.live_sessions;
drop policy if exists live_sessions_own on inst.live_sessions;
create policy live_sessions_read on inst.live_sessions for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy live_sessions_create on inst.live_sessions for insert with check (started_by = inst.current_person() and status = 'open' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy live_sessions_change on inst.live_sessions for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (ended_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- live_questions
alter table inst.live_questions enable row level security;
drop policy if exists live_questions_read on inst.live_questions;
drop policy if exists live_questions_create on inst.live_questions;
drop policy if exists live_questions_change on inst.live_questions;
drop policy if exists live_questions_remove on inst.live_questions;
drop policy if exists live_questions_own on inst.live_questions;
create policy live_questions_read on inst.live_questions for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy live_questions_create on inst.live_questions for insert with check (asked_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy live_questions_change on inst.live_questions for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));

-- live_participants
alter table inst.live_participants enable row level security;
drop policy if exists live_participants_read on inst.live_participants;
drop policy if exists live_participants_create on inst.live_participants;
drop policy if exists live_participants_change on inst.live_participants;
drop policy if exists live_participants_remove on inst.live_participants;
drop policy if exists live_participants_own on inst.live_participants;
create policy live_participants_read on inst.live_participants for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy live_participants_create on inst.live_participants for insert with check (learner_id = inst.current_person() and inst.person_in_class(tenant_id, class_id, false));

-- live_answers
alter table inst.live_answers enable row level security;
drop policy if exists live_answers_read on inst.live_answers;
drop policy if exists live_answers_create on inst.live_answers;
drop policy if exists live_answers_change on inst.live_answers;
drop policy if exists live_answers_remove on inst.live_answers;
drop policy if exists live_answers_own on inst.live_answers;
create policy live_answers_read on inst.live_answers for select using (learner_id = inst.current_person() or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy live_answers_create on inst.live_answers for insert with check (learner_id = inst.current_person() and inst.person_in_class(tenant_id, class_id, false));
create policy live_answers_change on inst.live_answers for update using (learner_id = inst.current_person() and inst.person_in_class(tenant_id, class_id, false)) with check (learner_id = inst.current_person() and inst.person_in_class(tenant_id, class_id, false));

-- attendance_lessons
alter table inst.attendance_lessons enable row level security;
drop policy if exists attendance_lessons_read on inst.attendance_lessons;
drop policy if exists attendance_lessons_create on inst.attendance_lessons;
drop policy if exists attendance_lessons_change on inst.attendance_lessons;
drop policy if exists attendance_lessons_remove on inst.attendance_lessons;
drop policy if exists attendance_lessons_own on inst.attendance_lessons;
create policy attendance_lessons_read on inst.attendance_lessons for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy attendance_lessons_create on inst.attendance_lessons for insert with check (opened_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy attendance_lessons_change on inst.attendance_lessons for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));

-- attendance_records
alter table inst.attendance_records enable row level security;
drop policy if exists attendance_records_read on inst.attendance_records;
drop policy if exists attendance_records_create on inst.attendance_records;
drop policy if exists attendance_records_change on inst.attendance_records;
drop policy if exists attendance_records_remove on inst.attendance_records;
drop policy if exists attendance_records_own on inst.attendance_records;
create policy attendance_records_read on inst.attendance_records for select using ((learner_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', learner_id) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy attendance_records_create on inst.attendance_records for insert with check ((marked_by = inst.current_person() and source = 'teacher' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']))) or (marked_by = inst.current_person() and learner_id = inst.current_person() and source = 'qr' and inst.person_learns_in(tenant_id, class_id)));
create policy attendance_records_change on inst.attendance_records for update using ((inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) or (learner_id = inst.current_person() and inst.person_learns_in(tenant_id, class_id))) with check ((marked_by = inst.current_person() and source = 'teacher' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']))) or (marked_by = inst.current_person() and learner_id = inst.current_person() and source = 'qr' and inst.person_learns_in(tenant_id, class_id)));

-- absence_excuses
alter table inst.absence_excuses enable row level security;
drop policy if exists absence_excuses_read on inst.absence_excuses;
drop policy if exists absence_excuses_create on inst.absence_excuses;
drop policy if exists absence_excuses_change on inst.absence_excuses;
drop policy if exists absence_excuses_remove on inst.absence_excuses;
drop policy if exists absence_excuses_own on inst.absence_excuses;
create policy absence_excuses_read on inst.absence_excuses for select using ((learner_id = inst.current_person() and inst.person_holds(tenant_id)) or (given_by = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', learner_id) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy absence_excuses_create on inst.absence_excuses for insert with check (given_by = inst.current_person() and (inst.person_related(tenant_id, 'guardian_of', learner_id) or inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- intakes
alter table inst.intakes enable row level security;
drop policy if exists intakes_read on inst.intakes;
drop policy if exists intakes_create on inst.intakes;
drop policy if exists intakes_change on inst.intakes;
drop policy if exists intakes_remove on inst.intakes;
drop policy if exists intakes_own on inst.intakes;
create policy intakes_read on inst.intakes for select using (inst.person_holds(tenant_id) or open = 'true');
create policy intakes_create on inst.intakes for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy intakes_change on inst.intakes for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- applications
alter table inst.applications enable row level security;
drop policy if exists applications_read on inst.applications;
drop policy if exists applications_create on inst.applications;
drop policy if exists applications_change on inst.applications;
drop policy if exists applications_remove on inst.applications;
drop policy if exists applications_own on inst.applications;
create policy applications_read on inst.applications for select using (applicant_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage'));
create policy applications_create on inst.applications for insert with check (false);
create policy applications_change on inst.applications for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- enrolment_changes
alter table inst.enrolment_changes enable row level security;
drop policy if exists enrolment_changes_read on inst.enrolment_changes;
drop policy if exists enrolment_changes_create on inst.enrolment_changes;
drop policy if exists enrolment_changes_change on inst.enrolment_changes;
drop policy if exists enrolment_changes_remove on inst.enrolment_changes;
drop policy if exists enrolment_changes_own on inst.enrolment_changes;
create policy enrolment_changes_read on inst.enrolment_changes for select using ((person_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage'));
create policy enrolment_changes_create on inst.enrolment_changes for insert with check (changed_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- student_records
alter table inst.student_records enable row level security;
drop policy if exists student_records_read on inst.student_records;
drop policy if exists student_records_create on inst.student_records;
drop policy if exists student_records_change on inst.student_records;
drop policy if exists student_records_remove on inst.student_records;
drop policy if exists student_records_own on inst.student_records;
create policy student_records_read on inst.student_records for select using ((person_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'enrolment.manage', false));
create policy student_records_create on inst.student_records for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'enrolment.manage', false)));
create policy student_records_change on inst.student_records for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'enrolment.manage', false)) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'enrolment.manage', false)));

-- accommodations
alter table inst.accommodations enable row level security;
drop policy if exists accommodations_read on inst.accommodations;
drop policy if exists accommodations_create on inst.accommodations;
drop policy if exists accommodations_change on inst.accommodations;
drop policy if exists accommodations_remove on inst.accommodations;
drop policy if exists accommodations_own on inst.accommodations;
create policy accommodations_read on inst.accommodations for select using ((person_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_may_for_learner(tenant_id, person_id, 'record.support', true));
create policy accommodations_create on inst.accommodations for insert with check (updated_by = inst.current_person() and inst.person_may_for_learner(tenant_id, person_id, 'record.support', false));
create policy accommodations_change on inst.accommodations for update using (inst.person_may_for_learner(tenant_id, person_id, 'record.support', false)) with check (updated_by = inst.current_person() and inst.person_may_for_learner(tenant_id, person_id, 'record.support', false));

-- individual_plans
alter table inst.individual_plans enable row level security;
drop policy if exists individual_plans_read on inst.individual_plans;
drop policy if exists individual_plans_create on inst.individual_plans;
drop policy if exists individual_plans_change on inst.individual_plans;
drop policy if exists individual_plans_remove on inst.individual_plans;
drop policy if exists individual_plans_own on inst.individual_plans;
create policy individual_plans_read on inst.individual_plans for select using ((person_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_may_for_learner(tenant_id, person_id, 'record.support', false) or (audience = 'teachers' and inst.person_may_for_learner(tenant_id, person_id, 'record.support', true)));
create policy individual_plans_create on inst.individual_plans for insert with check (updated_by = inst.current_person() and inst.person_may_for_learner(tenant_id, person_id, 'record.support', false));
create policy individual_plans_change on inst.individual_plans for update using (inst.person_may_for_learner(tenant_id, person_id, 'record.support', false)) with check (updated_by = inst.current_person() and inst.person_may_for_learner(tenant_id, person_id, 'record.support', false));

-- guardian_links
alter table inst.guardian_links enable row level security;
drop policy if exists guardian_links_read on inst.guardian_links;
drop policy if exists guardian_links_create on inst.guardian_links;
drop policy if exists guardian_links_change on inst.guardian_links;
drop policy if exists guardian_links_remove on inst.guardian_links;
drop policy if exists guardian_links_own on inst.guardian_links;
create policy guardian_links_read on inst.guardian_links for select using ((learner_id = inst.current_person() and inst.person_holds(tenant_id)) or (guardian_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, learner_id, 'enrolment.manage', false));
create policy guardian_links_create on inst.guardian_links for insert with check (linked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, learner_id, 'enrolment.manage', false)));
create policy guardian_links_change on inst.guardian_links for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, learner_id, 'enrolment.manage', false)) with check (linked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, learner_id, 'enrolment.manage', false)));

-- sso_connections
alter table inst.sso_connections enable row level security;
drop policy if exists sso_connections_read on inst.sso_connections;
drop policy if exists sso_connections_create on inst.sso_connections;
drop policy if exists sso_connections_change on inst.sso_connections;
drop policy if exists sso_connections_remove on inst.sso_connections;
drop policy if exists sso_connections_own on inst.sso_connections;
create policy sso_connections_read on inst.sso_connections for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy sso_connections_create on inst.sso_connections for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and updated_by = inst.current_person());
create policy sso_connections_change on inst.sso_connections for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']) and updated_by = inst.current_person());

-- sso_domains
alter table inst.sso_domains enable row level security;
drop policy if exists sso_domains_read on inst.sso_domains;
drop policy if exists sso_domains_create on inst.sso_domains;
drop policy if exists sso_domains_change on inst.sso_domains;
drop policy if exists sso_domains_remove on inst.sso_domains;
drop policy if exists sso_domains_own on inst.sso_domains;
create policy sso_domains_read on inst.sso_domains for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy sso_domains_create on inst.sso_domains for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy sso_domains_remove on inst.sso_domains for delete using (inst.person_holds(tenant_id, array['owner', 'admin']));

-- scim_tokens
alter table inst.scim_tokens enable row level security;
drop policy if exists scim_tokens_read on inst.scim_tokens;
drop policy if exists scim_tokens_create on inst.scim_tokens;
drop policy if exists scim_tokens_change on inst.scim_tokens;
drop policy if exists scim_tokens_remove on inst.scim_tokens;
drop policy if exists scim_tokens_own on inst.scim_tokens;
create policy scim_tokens_read on inst.scim_tokens for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy scim_tokens_create on inst.scim_tokens for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and created_by = inst.current_person());
create policy scim_tokens_change on inst.scim_tokens for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- class_sign_ins
alter table inst.class_sign_ins enable row level security;
drop policy if exists class_sign_ins_read on inst.class_sign_ins;
drop policy if exists class_sign_ins_create on inst.class_sign_ins;
drop policy if exists class_sign_ins_change on inst.class_sign_ins;
drop policy if exists class_sign_ins_remove on inst.class_sign_ins;
drop policy if exists class_sign_ins_own on inst.class_sign_ins;
create policy class_sign_ins_read on inst.class_sign_ins for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true));
create policy class_sign_ins_create on inst.class_sign_ins for insert with check (created_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true)));

-- child_credentials
alter table inst.child_credentials enable row level security;
drop policy if exists child_credentials_read on inst.child_credentials;
drop policy if exists child_credentials_create on inst.child_credentials;
drop policy if exists child_credentials_change on inst.child_credentials;
drop policy if exists child_credentials_remove on inst.child_credentials;
drop policy if exists child_credentials_own on inst.child_credentials;
create policy child_credentials_read on inst.child_credentials for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true));
create policy child_credentials_create on inst.child_credentials for insert with check (issued_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true)));
create policy child_credentials_change on inst.child_credentials for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true)) with check (issued_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true)));

-- roster_sources
alter table inst.roster_sources enable row level security;
drop policy if exists roster_sources_read on inst.roster_sources;
drop policy if exists roster_sources_create on inst.roster_sources;
drop policy if exists roster_sources_change on inst.roster_sources;
drop policy if exists roster_sources_remove on inst.roster_sources;
drop policy if exists roster_sources_own on inst.roster_sources;
create policy roster_sources_read on inst.roster_sources for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy roster_sources_create on inst.roster_sources for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and connected_by = inst.current_person());
create policy roster_sources_change on inst.roster_sources for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- roster_runs
alter table inst.roster_runs enable row level security;
drop policy if exists roster_runs_read on inst.roster_runs;
drop policy if exists roster_runs_create on inst.roster_runs;
drop policy if exists roster_runs_change on inst.roster_runs;
drop policy if exists roster_runs_remove on inst.roster_runs;
drop policy if exists roster_runs_own on inst.roster_runs;
create policy roster_runs_read on inst.roster_runs for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy roster_runs_create on inst.roster_runs for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and created_by = inst.current_person());
create policy roster_runs_change on inst.roster_runs for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- roster_changes
alter table inst.roster_changes enable row level security;
drop policy if exists roster_changes_read on inst.roster_changes;
drop policy if exists roster_changes_create on inst.roster_changes;
drop policy if exists roster_changes_change on inst.roster_changes;
drop policy if exists roster_changes_remove on inst.roster_changes;
drop policy if exists roster_changes_own on inst.roster_changes;
create policy roster_changes_read on inst.roster_changes for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy roster_changes_create on inst.roster_changes for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy roster_changes_remove on inst.roster_changes for delete using (inst.person_holds(tenant_id, array['owner', 'admin']));

-- external_ids
alter table inst.external_ids enable row level security;
drop policy if exists external_ids_read on inst.external_ids;
drop policy if exists external_ids_create on inst.external_ids;
drop policy if exists external_ids_change on inst.external_ids;
drop policy if exists external_ids_remove on inst.external_ids;
drop policy if exists external_ids_own on inst.external_ids;
create policy external_ids_read on inst.external_ids for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy external_ids_create on inst.external_ids for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy external_ids_change on inst.external_ids for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- class_syllabi
alter table inst.class_syllabi enable row level security;
drop policy if exists class_syllabi_read on inst.class_syllabi;
drop policy if exists class_syllabi_create on inst.class_syllabi;
drop policy if exists class_syllabi_change on inst.class_syllabi;
drop policy if exists class_syllabi_remove on inst.class_syllabi;
drop policy if exists class_syllabi_own on inst.class_syllabi;
create policy class_syllabi_read on inst.class_syllabi for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy class_syllabi_create on inst.class_syllabi for insert with check (updated_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy class_syllabi_change on inst.class_syllabi for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (updated_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- content_releases
alter table inst.content_releases enable row level security;
drop policy if exists content_releases_read on inst.content_releases;
drop policy if exists content_releases_create on inst.content_releases;
drop policy if exists content_releases_change on inst.content_releases;
drop policy if exists content_releases_remove on inst.content_releases;
drop policy if exists content_releases_own on inst.content_releases;
create policy content_releases_read on inst.content_releases for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy content_releases_create on inst.content_releases for insert with check (scheduled_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy content_releases_change on inst.content_releases for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (scheduled_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy content_releases_remove on inst.content_releases for delete using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));

-- timetables
alter table inst.timetables enable row level security;
drop policy if exists timetables_read on inst.timetables;
drop policy if exists timetables_create on inst.timetables;
drop policy if exists timetables_change on inst.timetables;
drop policy if exists timetables_remove on inst.timetables;
drop policy if exists timetables_own on inst.timetables;
create policy timetables_read on inst.timetables for select using (inst.person_in_class(tenant_id, class_id, false) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy timetables_create on inst.timetables for insert with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy timetables_change on inst.timetables for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (set_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- meetings
alter table inst.meetings enable row level security;
drop policy if exists meetings_read on inst.meetings;
drop policy if exists meetings_create on inst.meetings;
drop policy if exists meetings_change on inst.meetings;
drop policy if exists meetings_remove on inst.meetings;
drop policy if exists meetings_own on inst.meetings;
create policy meetings_read on inst.meetings for select using (inst.person_holds(tenant_id));
create policy meetings_create on inst.meetings for insert with check (status = 'active' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy meetings_change on inst.meetings for update using (status = 'active' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']))) with check (status = 'cancelled' and cancelled_by = inst.current_person());

-- announcements
alter table inst.announcements enable row level security;
drop policy if exists announcements_read on inst.announcements;
drop policy if exists announcements_create on inst.announcements;
drop policy if exists announcements_change on inst.announcements;
drop policy if exists announcements_remove on inst.announcements;
drop policy if exists announcements_own on inst.announcements;
create policy announcements_read on inst.announcements for select using (created_by = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'announcement.publish') or inst.person_in_class(tenant_id, class_id, true) or inst.person_announced_to(tenant_id, id));
create policy announcements_create on inst.announcements for insert with check (created_by = inst.current_person() and updated_by = inst.current_person() and inst.person_holds(tenant_id) and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'announcement.publish') or inst.person_in_class(tenant_id, class_id, true)));
create policy announcements_change on inst.announcements for update using (created_by = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'announcement.publish') or inst.person_in_class(tenant_id, class_id, true)) with check (updated_by = inst.current_person() and inst.person_holds(tenant_id) and (created_by = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'announcement.publish') or inst.person_in_class(tenant_id, class_id, true)));

-- announcement_recipients
alter table inst.announcement_recipients enable row level security;
drop policy if exists announcement_recipients_read on inst.announcement_recipients;
drop policy if exists announcement_recipients_create on inst.announcement_recipients;
drop policy if exists announcement_recipients_change on inst.announcement_recipients;
drop policy if exists announcement_recipients_remove on inst.announcement_recipients;
drop policy if exists announcement_recipients_own on inst.announcement_recipients;
create policy announcement_recipients_read on inst.announcement_recipients for select using (person_id = inst.current_person() or published_by = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy announcement_recipients_create on inst.announcement_recipients for insert with check (published_by = inst.current_person() and inst.person_holds(tenant_id) and inst.person_sends_announcement(tenant_id, announcement_id));

-- conversations
alter table inst.conversations enable row level security;
drop policy if exists conversations_read on inst.conversations;
drop policy if exists conversations_create on inst.conversations;
drop policy if exists conversations_change on inst.conversations;
drop policy if exists conversations_remove on inst.conversations;
drop policy if exists conversations_own on inst.conversations;
create policy conversations_read on inst.conversations for select using (party_a = inst.current_person() or party_b = inst.current_person() or inst.person_in_conversation(tenant_id, id, false));
create policy conversations_create on inst.conversations for insert with check (created_by = inst.current_person() and inst.person_holds(tenant_id) and (party_a = inst.current_person() or party_b = inst.current_person()));
create policy conversations_change on inst.conversations for update using (inst.person_holds(tenant_id) and (party_a = inst.current_person() or party_b = inst.current_person())) with check (inst.person_holds(tenant_id) and (party_a = inst.current_person() or party_b = inst.current_person()));

-- conversation_messages
alter table inst.conversation_messages enable row level security;
drop policy if exists conversation_messages_read on inst.conversation_messages;
drop policy if exists conversation_messages_create on inst.conversation_messages;
drop policy if exists conversation_messages_change on inst.conversation_messages;
drop policy if exists conversation_messages_remove on inst.conversation_messages;
drop policy if exists conversation_messages_own on inst.conversation_messages;
create policy conversation_messages_read on inst.conversation_messages for select using (inst.person_in_conversation(tenant_id, conversation_id, false));
create policy conversation_messages_create on inst.conversation_messages for insert with check (author_id = inst.current_person() and inst.person_holds(tenant_id) and inst.person_in_conversation(tenant_id, conversation_id, true));

-- conversation_reads
alter table inst.conversation_reads enable row level security;
drop policy if exists conversation_reads_read on inst.conversation_reads;
drop policy if exists conversation_reads_create on inst.conversation_reads;
drop policy if exists conversation_reads_change on inst.conversation_reads;
drop policy if exists conversation_reads_remove on inst.conversation_reads;
drop policy if exists conversation_reads_own on inst.conversation_reads;
create policy conversation_reads_read on inst.conversation_reads for select using (person_id = inst.current_person());
create policy conversation_reads_create on inst.conversation_reads for insert with check (person_id = inst.current_person() and inst.person_in_conversation(tenant_id, conversation_id, false));
create policy conversation_reads_change on inst.conversation_reads for update using (person_id = inst.current_person()) with check (person_id = inst.current_person() and inst.person_in_conversation(tenant_id, conversation_id, false));

-- messaging_rules
alter table inst.messaging_rules enable row level security;
drop policy if exists messaging_rules_read on inst.messaging_rules;
drop policy if exists messaging_rules_create on inst.messaging_rules;
drop policy if exists messaging_rules_change on inst.messaging_rules;
drop policy if exists messaging_rules_remove on inst.messaging_rules;
drop policy if exists messaging_rules_own on inst.messaging_rules;
create policy messaging_rules_read on inst.messaging_rules for select using (inst.person_holds(tenant_id));
create policy messaging_rules_create on inst.messaging_rules for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) and updated_by = inst.current_person());
create policy messaging_rules_change on inst.messaging_rules for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']) and updated_by = inst.current_person());

-- guardian_messaging_rules
alter table inst.guardian_messaging_rules enable row level security;
drop policy if exists guardian_messaging_rules_read on inst.guardian_messaging_rules;
drop policy if exists guardian_messaging_rules_create on inst.guardian_messaging_rules;
drop policy if exists guardian_messaging_rules_change on inst.guardian_messaging_rules;
drop policy if exists guardian_messaging_rules_remove on inst.guardian_messaging_rules;
drop policy if exists guardian_messaging_rules_own on inst.guardian_messaging_rules;
create policy guardian_messaging_rules_read on inst.guardian_messaging_rules for select using ((inst.person_holds(tenant_id) and (guardian_id = inst.current_person() or ward_id = inst.current_person())) or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy guardian_messaging_rules_create on inst.guardian_messaging_rules for insert with check (guardian_id = inst.current_person() and inst.person_related(tenant_id, 'guardian_of', ward_id));
create policy guardian_messaging_rules_change on inst.guardian_messaging_rules for update using (guardian_id = inst.current_person()) with check (guardian_id = inst.current_person() and inst.person_related(tenant_id, 'guardian_of', ward_id));

-- load_limits
alter table inst.load_limits enable row level security;
drop policy if exists load_limits_read on inst.load_limits;
drop policy if exists load_limits_create on inst.load_limits;
drop policy if exists load_limits_change on inst.load_limits;
drop policy if exists load_limits_remove on inst.load_limits;
drop policy if exists load_limits_own on inst.load_limits;
create policy load_limits_read on inst.load_limits for select using (inst.person_holds(tenant_id));
create policy load_limits_create on inst.load_limits for insert with check (set_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))));
create policy load_limits_change on inst.load_limits for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))) with check (set_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))));
create policy load_limits_remove on inst.load_limits for delete using (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')));

-- load_overrides
alter table inst.load_overrides enable row level security;
drop policy if exists load_overrides_read on inst.load_overrides;
drop policy if exists load_overrides_create on inst.load_overrides;
drop policy if exists load_overrides_change on inst.load_overrides;
drop policy if exists load_overrides_remove on inst.load_overrides;
drop policy if exists load_overrides_own on inst.load_overrides;
create policy load_overrides_read on inst.load_overrides for select using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy load_overrides_create on inst.load_overrides for insert with check (published_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- oral_checks
alter table inst.oral_checks enable row level security;
drop policy if exists oral_checks_read on inst.oral_checks;
drop policy if exists oral_checks_create on inst.oral_checks;
drop policy if exists oral_checks_change on inst.oral_checks;
drop policy if exists oral_checks_remove on inst.oral_checks;
drop policy if exists oral_checks_own on inst.oral_checks;
create policy oral_checks_read on inst.oral_checks for select using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id) or (learner_id = inst.current_person() and inst.person_holds(tenant_id) and (state = 'scheduled' or state = 'done')));
create policy oral_checks_create on inst.oral_checks for insert with check (requested_by = inst.current_person() and state = 'flagged' and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy oral_checks_change on inst.oral_checks for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']));

-- calendar_feeds
alter table inst.calendar_feeds enable row level security;
drop policy if exists calendar_feeds_read on inst.calendar_feeds;
drop policy if exists calendar_feeds_create on inst.calendar_feeds;
drop policy if exists calendar_feeds_change on inst.calendar_feeds;
drop policy if exists calendar_feeds_remove on inst.calendar_feeds;
drop policy if exists calendar_feeds_own on inst.calendar_feeds;
create policy calendar_feeds_read on inst.calendar_feeds for select using (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy calendar_feeds_create on inst.calendar_feeds for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id));
create policy calendar_feeds_change on inst.calendar_feeds for update using (person_id = inst.current_person() and inst.person_holds(tenant_id)) with check (person_id = inst.current_person() and inst.person_holds(tenant_id));

-- exam_items
alter table inst.exam_items enable row level security;
drop policy if exists exam_items_read on inst.exam_items;
drop policy if exists exam_items_create on inst.exam_items;
drop policy if exists exam_items_change on inst.exam_items;
drop policy if exists exam_items_remove on inst.exam_items;
drop policy if exists exam_items_own on inst.exam_items;
create policy exam_items_read on inst.exam_items for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy exam_items_create on inst.exam_items for insert with check (created_by = inst.current_person() and updated_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy exam_items_change on inst.exam_items for update using ((created_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));

-- exam_item_versions
alter table inst.exam_item_versions enable row level security;
drop policy if exists exam_item_versions_read on inst.exam_item_versions;
drop policy if exists exam_item_versions_create on inst.exam_item_versions;
drop policy if exists exam_item_versions_change on inst.exam_item_versions;
drop policy if exists exam_item_versions_remove on inst.exam_item_versions;
drop policy if exists exam_item_versions_own on inst.exam_item_versions;
create policy exam_item_versions_read on inst.exam_item_versions for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy exam_item_versions_create on inst.exam_item_versions for insert with check (made_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));

-- exams
alter table inst.exams enable row level security;
drop policy if exists exams_read on inst.exams;
drop policy if exists exams_create on inst.exams;
drop policy if exists exams_change on inst.exams;
drop policy if exists exams_remove on inst.exams;
drop policy if exists exams_own on inst.exams;
create policy exams_read on inst.exams for select using (inst.person_holds(tenant_id));
create policy exams_create on inst.exams for insert with check (created_by = inst.current_person() and updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exams_change on inst.exams for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_plans
alter table inst.exam_plans enable row level security;
drop policy if exists exam_plans_read on inst.exam_plans;
drop policy if exists exam_plans_create on inst.exam_plans;
drop policy if exists exam_plans_change on inst.exam_plans;
drop policy if exists exam_plans_remove on inst.exam_plans;
drop policy if exists exam_plans_own on inst.exam_plans;
create policy exam_plans_read on inst.exam_plans for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess'));
create policy exam_plans_create on inst.exam_plans for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_plans_change on inst.exam_plans for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_variants
alter table inst.exam_variants enable row level security;
drop policy if exists exam_variants_read on inst.exam_variants;
drop policy if exists exam_variants_create on inst.exam_variants;
drop policy if exists exam_variants_change on inst.exam_variants;
drop policy if exists exam_variants_remove on inst.exam_variants;
drop policy if exists exam_variants_own on inst.exam_variants;
create policy exam_variants_read on inst.exam_variants for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess'));
create policy exam_variants_create on inst.exam_variants for insert with check (generated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_variants_remove on inst.exam_variants for delete using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess'));

-- exam_sittings
alter table inst.exam_sittings enable row level security;
drop policy if exists exam_sittings_read on inst.exam_sittings;
drop policy if exists exam_sittings_create on inst.exam_sittings;
drop policy if exists exam_sittings_change on inst.exam_sittings;
drop policy if exists exam_sittings_remove on inst.exam_sittings;
drop policy if exists exam_sittings_own on inst.exam_sittings;
create policy exam_sittings_read on inst.exam_sittings for select using ((learner_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', learner_id) or (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_sittings_create on inst.exam_sittings for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_sittings_change on inst.exam_sittings for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_marks
alter table inst.exam_marks enable row level security;
drop policy if exists exam_marks_read on inst.exam_marks;
drop policy if exists exam_marks_create on inst.exam_marks;
drop policy if exists exam_marks_change on inst.exam_marks;
drop policy if exists exam_marks_remove on inst.exam_marks;
drop policy if exists exam_marks_own on inst.exam_marks;
create policy exam_marks_read on inst.exam_marks for select using ((learner_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', learner_id) or (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_marks_create on inst.exam_marks for insert with check (marked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_marks_change on inst.exam_marks for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (marked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_marking
alter table inst.exam_marking enable row level security;
drop policy if exists exam_marking_read on inst.exam_marking;
drop policy if exists exam_marking_create on inst.exam_marking;
drop policy if exists exam_marking_change on inst.exam_marking;
drop policy if exists exam_marking_remove on inst.exam_marking;
drop policy if exists exam_marking_own on inst.exam_marking;
create policy exam_marking_read on inst.exam_marking for select using ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or (inst.current_person() = any (markers) and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])));
create policy exam_marking_create on inst.exam_marking for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_marking_change on inst.exam_marking for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_scripts
alter table inst.exam_scripts enable row level security;
drop policy if exists exam_scripts_read on inst.exam_scripts;
drop policy if exists exam_scripts_create on inst.exam_scripts;
drop policy if exists exam_scripts_change on inst.exam_scripts;
drop policy if exists exam_scripts_remove on inst.exam_scripts;
drop policy if exists exam_scripts_own on inst.exam_scripts;
create policy exam_scripts_read on inst.exam_scripts for select using ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or (learner_id = inst.current_person() and inst.person_holds(tenant_id) and status = 'released') or (inst.person_related(tenant_id, 'guardian_of', learner_id) and status = 'released'));
create policy exam_scripts_create on inst.exam_scripts for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_scripts_change on inst.exam_scripts for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_responses
alter table inst.exam_responses enable row level security;
drop policy if exists exam_responses_read on inst.exam_responses;
drop policy if exists exam_responses_create on inst.exam_responses;
drop policy if exists exam_responses_change on inst.exam_responses;
drop policy if exists exam_responses_remove on inst.exam_responses;
drop policy if exists exam_responses_own on inst.exam_responses;
create policy exam_responses_read on inst.exam_responses for select using ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or (inst.current_person() = any (markers) and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])));
create policy exam_responses_create on inst.exam_responses for insert with check (recorded_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_responses_change on inst.exam_responses for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (recorded_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_scores
alter table inst.exam_scores enable row level security;
drop policy if exists exam_scores_read on inst.exam_scores;
drop policy if exists exam_scores_create on inst.exam_scores;
drop policy if exists exam_scores_change on inst.exam_scores;
drop policy if exists exam_scores_remove on inst.exam_scores;
drop policy if exists exam_scores_own on inst.exam_scores;
create policy exam_scores_read on inst.exam_scores for select using ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or marked_by = inst.current_person() or (inst.current_person() = any (markers) and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])));
create policy exam_scores_create on inst.exam_scores for insert with check (marked_by = inst.current_person() and ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or (inst.current_person() = any (markers) and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']))));

-- exam_appeals
alter table inst.exam_appeals enable row level security;
drop policy if exists exam_appeals_read on inst.exam_appeals;
drop policy if exists exam_appeals_create on inst.exam_appeals;
drop policy if exists exam_appeals_change on inst.exam_appeals;
drop policy if exists exam_appeals_remove on inst.exam_appeals;
drop policy if exists exam_appeals_own on inst.exam_appeals;
create policy exam_appeals_read on inst.exam_appeals for select using ((learner_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', learner_id) or (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or reviewer_id = inst.current_person());
create policy exam_appeals_create on inst.exam_appeals for insert with check (filed_by = inst.current_person() and ((learner_id = inst.current_person() and inst.person_holds(tenant_id)) or inst.person_related(tenant_id, 'guardian_of', learner_id)));
create policy exam_appeals_change on inst.exam_appeals for update using ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or reviewer_id = inst.current_person()) with check (updated_by = inst.current_person() and ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) or reviewer_id = inst.current_person()));

-- exam_item_analyses
alter table inst.exam_item_analyses enable row level security;
drop policy if exists exam_item_analyses_read on inst.exam_item_analyses;
drop policy if exists exam_item_analyses_create on inst.exam_item_analyses;
drop policy if exists exam_item_analyses_change on inst.exam_item_analyses;
drop policy if exists exam_item_analyses_remove on inst.exam_item_analyses;
drop policy if exists exam_item_analyses_own on inst.exam_item_analyses;
create policy exam_item_analyses_read on inst.exam_item_analyses for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess'));
create policy exam_item_analyses_create on inst.exam_item_analyses for insert with check (computed_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_item_flags
alter table inst.exam_item_flags enable row level security;
drop policy if exists exam_item_flags_read on inst.exam_item_flags;
drop policy if exists exam_item_flags_create on inst.exam_item_flags;
drop policy if exists exam_item_flags_change on inst.exam_item_flags;
drop policy if exists exam_item_flags_remove on inst.exam_item_flags;
drop policy if exists exam_item_flags_own on inst.exam_item_flags;
create policy exam_item_flags_read on inst.exam_item_flags for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy exam_item_flags_create on inst.exam_item_flags for insert with check (raised_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy exam_item_flags_change on inst.exam_item_flags for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) with check (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));

-- exam_diagnosis_maps
alter table inst.exam_diagnosis_maps enable row level security;
drop policy if exists exam_diagnosis_maps_read on inst.exam_diagnosis_maps;
drop policy if exists exam_diagnosis_maps_create on inst.exam_diagnosis_maps;
drop policy if exists exam_diagnosis_maps_change on inst.exam_diagnosis_maps;
drop policy if exists exam_diagnosis_maps_remove on inst.exam_diagnosis_maps;
drop policy if exists exam_diagnosis_maps_own on inst.exam_diagnosis_maps;
create policy exam_diagnosis_maps_read on inst.exam_diagnosis_maps for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess'));
create policy exam_diagnosis_maps_create on inst.exam_diagnosis_maps for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_diagnosis_maps_change on inst.exam_diagnosis_maps for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- exam_diagnoses
alter table inst.exam_diagnoses enable row level security;
drop policy if exists exam_diagnoses_read on inst.exam_diagnoses;
drop policy if exists exam_diagnoses_create on inst.exam_diagnoses;
drop policy if exists exam_diagnoses_change on inst.exam_diagnoses;
drop policy if exists exam_diagnoses_remove on inst.exam_diagnoses;
drop policy if exists exam_diagnoses_own on inst.exam_diagnoses;
create policy exam_diagnoses_read on inst.exam_diagnoses for select using ((learner_id = inst.current_person() and inst.person_holds(tenant_id) and status = 'approved') or (inst.person_related(tenant_id, 'guardian_of', learner_id) and status = 'approved') or (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_diagnoses_create on inst.exam_diagnoses for insert with check (updated_by = inst.current_person() and computed_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));
create policy exam_diagnoses_change on inst.exam_diagnoses for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true) or inst.person_may_in_unit(tenant_id, unit_id, 'learner.assess')));

-- office_hours
alter table inst.office_hours enable row level security;
drop policy if exists office_hours_read on inst.office_hours;
drop policy if exists office_hours_create on inst.office_hours;
drop policy if exists office_hours_change on inst.office_hours;
drop policy if exists office_hours_remove on inst.office_hours;
drop policy if exists office_hours_own on inst.office_hours;
create policy office_hours_read on inst.office_hours for select using (inst.person_holds(tenant_id));
create policy office_hours_create on inst.office_hours for insert with check (staff_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy office_hours_change on inst.office_hours for update using (staff_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) with check (staff_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));

-- office_bookings
alter table inst.office_bookings enable row level security;
drop policy if exists office_bookings_read on inst.office_bookings;
drop policy if exists office_bookings_create on inst.office_bookings;
drop policy if exists office_bookings_change on inst.office_bookings;
drop policy if exists office_bookings_remove on inst.office_bookings;
drop policy if exists office_bookings_own on inst.office_bookings;
create policy office_bookings_read on inst.office_bookings for select using (staff_id = inst.current_person() or attendee_id = inst.current_person() or booked_by = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_guardian_sees(tenant_id, minor_id));
create policy office_bookings_create on inst.office_bookings for insert with check (booked_by = inst.current_person() and status = 'confirmed' and inst.person_holds(tenant_id) and (attendee_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', attendee_id)));
create policy office_bookings_change on inst.office_bookings for update using (status = 'confirmed' and inst.person_holds(tenant_id) and (staff_id = inst.current_person() or attendee_id = inst.current_person() or booked_by = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', attendee_id))) with check (status = 'cancelled' and cancelled_by = inst.current_person());

-- staff_profiles
alter table inst.staff_profiles enable row level security;
drop policy if exists staff_profiles_read on inst.staff_profiles;
drop policy if exists staff_profiles_create on inst.staff_profiles;
drop policy if exists staff_profiles_change on inst.staff_profiles;
drop policy if exists staff_profiles_remove on inst.staff_profiles;
drop policy if exists staff_profiles_own on inst.staff_profiles;
create policy staff_profiles_read on inst.staff_profiles for select using (person_id = inst.current_person());
create policy staff_profiles_create on inst.staff_profiles for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy staff_profiles_change on inst.staff_profiles for update using (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));

-- staff_profile_parts
alter table inst.staff_profile_parts enable row level security;
drop policy if exists staff_profile_parts_read on inst.staff_profile_parts;
drop policy if exists staff_profile_parts_create on inst.staff_profile_parts;
drop policy if exists staff_profile_parts_change on inst.staff_profile_parts;
drop policy if exists staff_profile_parts_remove on inst.staff_profile_parts;
drop policy if exists staff_profile_parts_own on inst.staff_profile_parts;
create policy staff_profile_parts_read on inst.staff_profile_parts for select using (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff', 'teacher', 'learner']) or (inst.person_holds(tenant_id) and (level = 'families' or level = 'public')));
create policy staff_profile_parts_create on inst.staff_profile_parts for insert with check (person_id = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy staff_profile_parts_remove on inst.staff_profile_parts for delete using (person_id = inst.current_person());

-- grade_rules
alter table inst.grade_rules enable row level security;
drop policy if exists grade_rules_read on inst.grade_rules;
drop policy if exists grade_rules_create on inst.grade_rules;
drop policy if exists grade_rules_change on inst.grade_rules;
drop policy if exists grade_rules_remove on inst.grade_rules;
drop policy if exists grade_rules_own on inst.grade_rules;
create policy grade_rules_read on inst.grade_rules for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy grade_rules_create on inst.grade_rules for insert with check (set_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))));
create policy grade_rules_change on inst.grade_rules for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))) with check (set_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))));

-- warning_reviews
alter table inst.warning_reviews enable row level security;
drop policy if exists warning_reviews_read on inst.warning_reviews;
drop policy if exists warning_reviews_create on inst.warning_reviews;
drop policy if exists warning_reviews_change on inst.warning_reviews;
drop policy if exists warning_reviews_remove on inst.warning_reviews;
drop policy if exists warning_reviews_own on inst.warning_reviews;
create policy warning_reviews_read on inst.warning_reviews for select using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id));
create policy warning_reviews_create on inst.warning_reviews for insert with check (reviewed_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id)));

-- progress_reports
alter table inst.progress_reports enable row level security;
drop policy if exists progress_reports_read on inst.progress_reports;
drop policy if exists progress_reports_create on inst.progress_reports;
drop policy if exists progress_reports_change on inst.progress_reports;
drop policy if exists progress_reports_remove on inst.progress_reports;
drop policy if exists progress_reports_own on inst.progress_reports;
create policy progress_reports_read on inst.progress_reports for select using ((inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id)) or (status = 'sent' and learner_id = inst.current_person()) or (status = 'sent' and inst.current_person() = any (recipients)));
create policy progress_reports_create on inst.progress_reports for insert with check (created_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));
create policy progress_reports_change on inst.progress_reports for update using (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])) with check (updated_by = inst.current_person() and (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin'])));

-- normalisation_runs
alter table inst.normalisation_runs enable row level security;
drop policy if exists normalisation_runs_read on inst.normalisation_runs;
drop policy if exists normalisation_runs_create on inst.normalisation_runs;
drop policy if exists normalisation_runs_change on inst.normalisation_runs;
drop policy if exists normalisation_runs_remove on inst.normalisation_runs;
drop policy if exists normalisation_runs_own on inst.normalisation_runs;
create policy normalisation_runs_read on inst.normalisation_runs for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy normalisation_runs_create on inst.normalisation_runs for insert with check (applied_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy normalisation_runs_change on inst.normalisation_runs for update using (status = 'active' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) with check (status = 'reverted' and reverted_by = inst.current_person());

-- normalised_marks
alter table inst.normalised_marks enable row level security;
drop policy if exists normalised_marks_read on inst.normalised_marks;
drop policy if exists normalised_marks_create on inst.normalised_marks;
drop policy if exists normalised_marks_change on inst.normalised_marks;
drop policy if exists normalised_marks_remove on inst.normalised_marks;
drop policy if exists normalised_marks_own on inst.normalised_marks;
create policy normalised_marks_read on inst.normalised_marks for select using (learner_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', learner_id) or (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id)));
create policy normalised_marks_create on inst.normalised_marks for insert with check (applied_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy normalised_marks_change on inst.normalised_marks for update using (status = 'active' and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff'])) with check (status = 'reverted');

-- portfolio_pieces
alter table inst.portfolio_pieces enable row level security;
drop policy if exists portfolio_pieces_read on inst.portfolio_pieces;
drop policy if exists portfolio_pieces_create on inst.portfolio_pieces;
drop policy if exists portfolio_pieces_change on inst.portfolio_pieces;
drop policy if exists portfolio_pieces_remove on inst.portfolio_pieces;
drop policy if exists portfolio_pieces_own on inst.portfolio_pieces;
create policy portfolio_pieces_read on inst.portfolio_pieces for select using (learner_id = inst.current_person() or ((visibility = 'school' or visibility = 'family') and inst.person_may_for_learner(tenant_id, learner_id, 'learner.view', true)) or (visibility = 'family' and inst.person_related(tenant_id, 'guardian_of', learner_id)));
create policy portfolio_pieces_create on inst.portfolio_pieces for insert with check (learner_id = inst.current_person() and inst.person_holds(tenant_id));
create policy portfolio_pieces_change on inst.portfolio_pieces for update using (learner_id = inst.current_person()) with check (learner_id = inst.current_person());
create policy portfolio_pieces_remove on inst.portfolio_pieces for delete using (learner_id = inst.current_person());

-- portfolio_comments
alter table inst.portfolio_comments enable row level security;
drop policy if exists portfolio_comments_read on inst.portfolio_comments;
drop policy if exists portfolio_comments_create on inst.portfolio_comments;
drop policy if exists portfolio_comments_change on inst.portfolio_comments;
drop policy if exists portfolio_comments_remove on inst.portfolio_comments;
drop policy if exists portfolio_comments_own on inst.portfolio_comments;
create policy portfolio_comments_read on inst.portfolio_comments for select using (learner_id = inst.current_person() or author_id = inst.current_person() or inst.person_may_for_learner(tenant_id, learner_id, 'learner.view', true));
create policy portfolio_comments_create on inst.portfolio_comments for insert with check (author_id = inst.current_person() and inst.person_may_for_learner(tenant_id, learner_id, 'learner.view', true));

-- lti_platforms
alter table inst.lti_platforms enable row level security;
drop policy if exists lti_platforms_read on inst.lti_platforms;
drop policy if exists lti_platforms_create on inst.lti_platforms;
drop policy if exists lti_platforms_change on inst.lti_platforms;
drop policy if exists lti_platforms_remove on inst.lti_platforms;
drop policy if exists lti_platforms_own on inst.lti_platforms;
create policy lti_platforms_read on inst.lti_platforms for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy lti_platforms_create on inst.lti_platforms for insert with check (inst.person_holds(tenant_id, array['owner']) and registered_by = inst.current_person());
create policy lti_platforms_change on inst.lti_platforms for update using (inst.person_holds(tenant_id, array['owner'])) with check (inst.person_holds(tenant_id, array['owner']) and registered_by = inst.current_person());

-- lti_deployments
alter table inst.lti_deployments enable row level security;
drop policy if exists lti_deployments_read on inst.lti_deployments;
drop policy if exists lti_deployments_create on inst.lti_deployments;
drop policy if exists lti_deployments_change on inst.lti_deployments;
drop policy if exists lti_deployments_remove on inst.lti_deployments;
drop policy if exists lti_deployments_own on inst.lti_deployments;
create policy lti_deployments_read on inst.lti_deployments for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lti_deployments_create on inst.lti_deployments for insert with check (inst.person_holds(tenant_id, array['owner']));
create policy lti_deployments_remove on inst.lti_deployments for delete using (inst.person_holds(tenant_id, array['owner']));

-- lti_users
alter table inst.lti_users enable row level security;
drop policy if exists lti_users_read on inst.lti_users;
drop policy if exists lti_users_create on inst.lti_users;
drop policy if exists lti_users_change on inst.lti_users;
drop policy if exists lti_users_remove on inst.lti_users;
drop policy if exists lti_users_own on inst.lti_users;
create policy lti_users_read on inst.lti_users for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or person_id = inst.current_person() or inst.person_may_for_learner(tenant_id, person_id, 'learner.view', true));
create policy lti_users_create on inst.lti_users for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lti_users_change on inst.lti_users for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- lti_contexts
alter table inst.lti_contexts enable row level security;
drop policy if exists lti_contexts_read on inst.lti_contexts;
drop policy if exists lti_contexts_create on inst.lti_contexts;
drop policy if exists lti_contexts_change on inst.lti_contexts;
drop policy if exists lti_contexts_remove on inst.lti_contexts;
drop policy if exists lti_contexts_own on inst.lti_contexts;
create policy lti_contexts_read on inst.lti_contexts for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true));
create policy lti_contexts_create on inst.lti_contexts for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lti_contexts_change on inst.lti_contexts for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- lti_line_items
alter table inst.lti_line_items enable row level security;
drop policy if exists lti_line_items_read on inst.lti_line_items;
drop policy if exists lti_line_items_create on inst.lti_line_items;
drop policy if exists lti_line_items_change on inst.lti_line_items;
drop policy if exists lti_line_items_remove on inst.lti_line_items;
drop policy if exists lti_line_items_own on inst.lti_line_items;
create policy lti_line_items_read on inst.lti_line_items for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true));
create policy lti_line_items_create on inst.lti_line_items for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true));
create policy lti_line_items_change on inst.lti_line_items for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true)) with check (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true));

-- lti_launches
alter table inst.lti_launches enable row level security;
drop policy if exists lti_launches_read on inst.lti_launches;
drop policy if exists lti_launches_create on inst.lti_launches;
drop policy if exists lti_launches_change on inst.lti_launches;
drop policy if exists lti_launches_remove on inst.lti_launches;
drop policy if exists lti_launches_own on inst.lti_launches;
create policy lti_launches_read on inst.lti_launches for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or person_id = inst.current_person());
create policy lti_launches_create on inst.lti_launches for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lti_launches_change on inst.lti_launches for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or person_id = inst.current_person()) with check (inst.person_holds(tenant_id, array['owner', 'admin']) or person_id = inst.current_person());
create policy lti_launches_remove on inst.lti_launches for delete using (inst.person_holds(tenant_id, array['owner', 'admin']));

-- lti_scores
alter table inst.lti_scores enable row level security;
drop policy if exists lti_scores_read on inst.lti_scores;
drop policy if exists lti_scores_create on inst.lti_scores;
drop policy if exists lti_scores_change on inst.lti_scores;
drop policy if exists lti_scores_remove on inst.lti_scores;
drop policy if exists lti_scores_own on inst.lti_scores;
create policy lti_scores_read on inst.lti_scores for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true));
create policy lti_scores_create on inst.lti_scores for insert with check ((inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_in_class(tenant_id, class_id, true)) and requested_by = inst.current_person());

-- courses
alter table inst.courses enable row level security;
drop policy if exists courses_read on inst.courses;
drop policy if exists courses_create on inst.courses;
drop policy if exists courses_change on inst.courses;
drop policy if exists courses_remove on inst.courses;
drop policy if exists courses_own on inst.courses;
create policy courses_read on inst.courses for select using (inst.person_holds(tenant_id));
create policy courses_create on inst.courses for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy courses_change on inst.courses for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- programmes
alter table inst.programmes enable row level security;
drop policy if exists programmes_read on inst.programmes;
drop policy if exists programmes_create on inst.programmes;
drop policy if exists programmes_change on inst.programmes;
drop policy if exists programmes_remove on inst.programmes;
drop policy if exists programmes_own on inst.programmes;
create policy programmes_read on inst.programmes for select using (inst.person_holds(tenant_id));
create policy programmes_create on inst.programmes for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy programmes_change on inst.programmes for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- programme_members
alter table inst.programme_members enable row level security;
drop policy if exists programme_members_read on inst.programme_members;
drop policy if exists programme_members_create on inst.programme_members;
drop policy if exists programme_members_change on inst.programme_members;
drop policy if exists programme_members_remove on inst.programme_members;
drop policy if exists programme_members_own on inst.programme_members;
create policy programme_members_read on inst.programme_members for select using (person_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage') or inst.person_may_for_learner(tenant_id, person_id, 'learner.view', true));
create policy programme_members_create on inst.programme_members for insert with check (admitted_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy programme_members_change on inst.programme_members for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage'));

-- course_sections
alter table inst.course_sections enable row level security;
drop policy if exists course_sections_read on inst.course_sections;
drop policy if exists course_sections_create on inst.course_sections;
drop policy if exists course_sections_change on inst.course_sections;
drop policy if exists course_sections_remove on inst.course_sections;
drop policy if exists course_sections_own on inst.course_sections;
create policy course_sections_read on inst.course_sections for select using (inst.person_holds(tenant_id));
create policy course_sections_create on inst.course_sections for insert with check (offered_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy course_sections_change on inst.course_sections for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (offered_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- registration_settings
alter table inst.registration_settings enable row level security;
drop policy if exists registration_settings_read on inst.registration_settings;
drop policy if exists registration_settings_create on inst.registration_settings;
drop policy if exists registration_settings_change on inst.registration_settings;
drop policy if exists registration_settings_remove on inst.registration_settings;
drop policy if exists registration_settings_own on inst.registration_settings;
create policy registration_settings_read on inst.registration_settings for select using (inst.person_holds(tenant_id));
create policy registration_settings_create on inst.registration_settings for insert with check (set_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'staff']));
create policy registration_settings_change on inst.registration_settings for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff'])) with check (set_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'staff']));

-- grad_rules
alter table inst.grad_rules enable row level security;
drop policy if exists grad_rules_read on inst.grad_rules;
drop policy if exists grad_rules_create on inst.grad_rules;
drop policy if exists grad_rules_change on inst.grad_rules;
drop policy if exists grad_rules_remove on inst.grad_rules;
drop policy if exists grad_rules_own on inst.grad_rules;
create policy grad_rules_read on inst.grad_rules for select using (inst.person_holds(tenant_id));
create policy grad_rules_create on inst.grad_rules for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy grad_rules_change on inst.grad_rules for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- grad_rule_versions
alter table inst.grad_rule_versions enable row level security;
drop policy if exists grad_rule_versions_read on inst.grad_rule_versions;
drop policy if exists grad_rule_versions_create on inst.grad_rule_versions;
drop policy if exists grad_rule_versions_change on inst.grad_rule_versions;
drop policy if exists grad_rule_versions_remove on inst.grad_rule_versions;
drop policy if exists grad_rule_versions_own on inst.grad_rule_versions;
create policy grad_rule_versions_read on inst.grad_rule_versions for select using (inst.person_holds(tenant_id));
create policy grad_rule_versions_create on inst.grad_rule_versions for insert with check (published_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- what_if_scenarios
alter table inst.what_if_scenarios enable row level security;
drop policy if exists what_if_scenarios_read on inst.what_if_scenarios;
drop policy if exists what_if_scenarios_create on inst.what_if_scenarios;
drop policy if exists what_if_scenarios_change on inst.what_if_scenarios;
drop policy if exists what_if_scenarios_remove on inst.what_if_scenarios;
drop policy if exists what_if_scenarios_own on inst.what_if_scenarios;
create policy what_if_scenarios_read on inst.what_if_scenarios for select using (person_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', person_id) or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'learner.view', true));
create policy what_if_scenarios_create on inst.what_if_scenarios for insert with check (updated_by = inst.current_person() and (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'learner.view', true)));
create policy what_if_scenarios_change on inst.what_if_scenarios for update using (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'learner.view', true)) with check (updated_by = inst.current_person() and (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'learner.view', true)));
create policy what_if_scenarios_remove on inst.what_if_scenarios for delete using (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_for_learner(tenant_id, person_id, 'learner.view', true));

-- transcripts
alter table inst.transcripts enable row level security;
drop policy if exists transcripts_read on inst.transcripts;
drop policy if exists transcripts_create on inst.transcripts;
drop policy if exists transcripts_change on inst.transcripts;
drop policy if exists transcripts_remove on inst.transcripts;
drop policy if exists transcripts_own on inst.transcripts;
create policy transcripts_read on inst.transcripts for select using (person_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', person_id) or (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy transcripts_create on inst.transcripts for insert with check (issued_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy transcripts_change on inst.transcripts for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (revoked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- micro_credentials
alter table inst.micro_credentials enable row level security;
drop policy if exists micro_credentials_read on inst.micro_credentials;
drop policy if exists micro_credentials_create on inst.micro_credentials;
drop policy if exists micro_credentials_change on inst.micro_credentials;
drop policy if exists micro_credentials_remove on inst.micro_credentials;
drop policy if exists micro_credentials_own on inst.micro_credentials;
create policy micro_credentials_read on inst.micro_credentials for select using (inst.person_holds(tenant_id));
create policy micro_credentials_create on inst.micro_credentials for insert with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy micro_credentials_change on inst.micro_credentials for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- credentials
alter table inst.credentials enable row level security;
drop policy if exists credentials_read on inst.credentials;
drop policy if exists credentials_create on inst.credentials;
drop policy if exists credentials_change on inst.credentials;
drop policy if exists credentials_remove on inst.credentials;
drop policy if exists credentials_own on inst.credentials;
create policy credentials_read on inst.credentials for select using (person_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', person_id) or (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy credentials_create on inst.credentials for insert with check (issued_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy credentials_change on inst.credentials for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (revoked_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- credential_awards
alter table inst.credential_awards enable row level security;
drop policy if exists credential_awards_read on inst.credential_awards;
drop policy if exists credential_awards_create on inst.credential_awards;
drop policy if exists credential_awards_change on inst.credential_awards;
drop policy if exists credential_awards_remove on inst.credential_awards;
drop policy if exists credential_awards_own on inst.credential_awards;
create policy credential_awards_read on inst.credential_awards for select using (person_id = inst.current_person() or inst.person_related(tenant_id, 'guardian_of', person_id) or (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy credential_awards_create on inst.credential_awards for insert with check (created_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));
create policy credential_awards_change on inst.credential_awards for update using (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')) with check (decided_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin', 'staff']) or inst.person_may_in_unit(tenant_id, unit_id, 'enrolment.manage')));

-- credential_offers
alter table inst.credential_offers enable row level security;
drop policy if exists credential_offers_read on inst.credential_offers;
drop policy if exists credential_offers_create on inst.credential_offers;
drop policy if exists credential_offers_change on inst.credential_offers;
drop policy if exists credential_offers_remove on inst.credential_offers;
drop policy if exists credential_offers_own on inst.credential_offers;
create policy credential_offers_read on inst.credential_offers for select using (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff']));
create policy credential_offers_create on inst.credential_offers for insert with check (created_by = inst.current_person() and (person_id = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin', 'staff'])));

-- case_links
alter table inst.case_links enable row level security;
drop policy if exists case_links_read on inst.case_links;
drop policy if exists case_links_create on inst.case_links;
drop policy if exists case_links_change on inst.case_links;
drop policy if exists case_links_remove on inst.case_links;
drop policy if exists case_links_own on inst.case_links;
create policy case_links_read on inst.case_links for select using (inst.person_holds(tenant_id));
create policy case_links_create on inst.case_links for insert with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- report_snapshots
alter table inst.report_snapshots enable row level security;
drop policy if exists report_snapshots_read on inst.report_snapshots;
drop policy if exists report_snapshots_create on inst.report_snapshots;
drop policy if exists report_snapshots_change on inst.report_snapshots;
drop policy if exists report_snapshots_remove on inst.report_snapshots;
drop policy if exists report_snapshots_own on inst.report_snapshots;
create policy report_snapshots_read on inst.report_snapshots for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or (audience = 'learners' and inst.person_may_in_unit(tenant_id, unit_id, 'learner.view')) or (audience = 'staff' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')) or (audience = 'learning' and inst.person_may_in_unit(tenant_id, unit_id, 'learning.overview')));
create policy report_snapshots_create on inst.report_snapshots for insert with check (refreshed_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (audience = 'learners' and inst.person_may_in_unit(tenant_id, unit_id, 'learner.view')) or (audience = 'staff' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')) or (audience = 'learning' and inst.person_may_in_unit(tenant_id, unit_id, 'learning.overview'))));
create policy report_snapshots_change on inst.report_snapshots for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or (audience = 'learners' and inst.person_may_in_unit(tenant_id, unit_id, 'learner.view')) or (audience = 'staff' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')) or (audience = 'learning' and inst.person_may_in_unit(tenant_id, unit_id, 'learning.overview'))) with check (refreshed_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (audience = 'learners' and inst.person_may_in_unit(tenant_id, unit_id, 'learner.view')) or (audience = 'staff' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')) or (audience = 'learning' and inst.person_may_in_unit(tenant_id, unit_id, 'learning.overview'))));

-- evaluation_forms
alter table inst.evaluation_forms enable row level security;
drop policy if exists evaluation_forms_read on inst.evaluation_forms;
drop policy if exists evaluation_forms_create on inst.evaluation_forms;
drop policy if exists evaluation_forms_change on inst.evaluation_forms;
drop policy if exists evaluation_forms_remove on inst.evaluation_forms;
drop policy if exists evaluation_forms_own on inst.evaluation_forms;
create policy evaluation_forms_read on inst.evaluation_forms for select using (inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));
create policy evaluation_forms_create on inst.evaluation_forms for insert with check (created_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))));
create policy evaluation_forms_change on inst.evaluation_forms for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))) with check (updated_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or (scope = 'unit' and inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))));

-- evaluations
alter table inst.evaluations enable row level security;
drop policy if exists evaluations_read on inst.evaluations;
drop policy if exists evaluations_create on inst.evaluations;
drop policy if exists evaluations_change on inst.evaluations;
drop policy if exists evaluations_remove on inst.evaluations;
drop policy if exists evaluations_own on inst.evaluations;
create policy evaluations_read on inst.evaluations for select using (inst.person_in_class(tenant_id, class_id, false) or (inst.person_in_class(tenant_id, class_id, true) or inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_oversees_class(tenant_id, class_id)) or (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')));
create policy evaluations_create on inst.evaluations for insert with check (opened_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')));
create policy evaluations_change on inst.evaluations for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')) with check (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'));

-- evaluation_ledger
alter table inst.evaluation_ledger enable row level security;
drop policy if exists evaluation_ledger_read on inst.evaluation_ledger;
drop policy if exists evaluation_ledger_create on inst.evaluation_ledger;
drop policy if exists evaluation_ledger_change on inst.evaluation_ledger;
drop policy if exists evaluation_ledger_remove on inst.evaluation_ledger;
drop policy if exists evaluation_ledger_own on inst.evaluation_ledger;
create policy evaluation_ledger_read on inst.evaluation_ledger for select using (person_id = inst.current_person());
create policy evaluation_ledger_create on inst.evaluation_ledger for insert with check (person_id = inst.current_person() and inst.person_learns_in(tenant_id, class_id));

-- evaluation_answers
alter table inst.evaluation_answers enable row level security;
drop policy if exists evaluation_answers_read on inst.evaluation_answers;
drop policy if exists evaluation_answers_create on inst.evaluation_answers;
drop policy if exists evaluation_answers_change on inst.evaluation_answers;
drop policy if exists evaluation_answers_remove on inst.evaluation_answers;
drop policy if exists evaluation_answers_own on inst.evaluation_answers;
create policy evaluation_answers_read on inst.evaluation_answers for select using (false);
create policy evaluation_answers_create on inst.evaluation_answers for insert with check (inst.person_learns_in(tenant_id, class_id));

-- evaluation_comments
alter table inst.evaluation_comments enable row level security;
drop policy if exists evaluation_comments_read on inst.evaluation_comments;
drop policy if exists evaluation_comments_create on inst.evaluation_comments;
drop policy if exists evaluation_comments_change on inst.evaluation_comments;
drop policy if exists evaluation_comments_remove on inst.evaluation_comments;
drop policy if exists evaluation_comments_own on inst.evaluation_comments;
create policy evaluation_comments_read on inst.evaluation_comments for select using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'));
create policy evaluation_comments_create on inst.evaluation_comments for insert with check (status = 'pending' and inst.person_learns_in(tenant_id, class_id));
create policy evaluation_comments_change on inst.evaluation_comments for update using (status = 'pending' and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage'))) with check (reviewed_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'unit.manage')));

-- report_exports
alter table inst.report_exports enable row level security;
drop policy if exists report_exports_read on inst.report_exports;
drop policy if exists report_exports_create on inst.report_exports;
drop policy if exists report_exports_change on inst.report_exports;
drop policy if exists report_exports_remove on inst.report_exports;
drop policy if exists report_exports_own on inst.report_exports;
create policy report_exports_read on inst.report_exports for select using (requested_by = inst.current_person() or inst.person_holds(tenant_id, array['owner', 'admin']));
create policy report_exports_create on inst.report_exports for insert with check (requested_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin', 'teacher', 'staff']));

-- lrs_configs
alter table inst.lrs_configs enable row level security;
drop policy if exists lrs_configs_read on inst.lrs_configs;
drop policy if exists lrs_configs_create on inst.lrs_configs;
drop policy if exists lrs_configs_change on inst.lrs_configs;
drop policy if exists lrs_configs_remove on inst.lrs_configs;
drop policy if exists lrs_configs_own on inst.lrs_configs;
create policy lrs_configs_read on inst.lrs_configs for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lrs_configs_create on inst.lrs_configs for insert with check (created_by = inst.current_person() and updated_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lrs_configs_change on inst.lrs_configs for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (updated_by = inst.current_person() and inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lrs_configs_remove on inst.lrs_configs for delete using (inst.person_holds(tenant_id, array['owner', 'admin']));

-- lrs_statements
alter table inst.lrs_statements enable row level security;
drop policy if exists lrs_statements_read on inst.lrs_statements;
drop policy if exists lrs_statements_create on inst.lrs_statements;
drop policy if exists lrs_statements_change on inst.lrs_statements;
drop policy if exists lrs_statements_remove on inst.lrs_statements;
drop policy if exists lrs_statements_own on inst.lrs_statements;
create policy lrs_statements_read on inst.lrs_statements for select using (inst.person_holds(tenant_id, array['owner', 'admin']));
create policy lrs_statements_create on inst.lrs_statements for insert with check (false);
create policy lrs_statements_change on inst.lrs_statements for update using (inst.person_holds(tenant_id, array['owner', 'admin'])) with check (inst.person_holds(tenant_id, array['owner', 'admin']));

-- wellbeing_rules
alter table inst.wellbeing_rules enable row level security;
drop policy if exists wellbeing_rules_read on inst.wellbeing_rules;
drop policy if exists wellbeing_rules_create on inst.wellbeing_rules;
drop policy if exists wellbeing_rules_change on inst.wellbeing_rules;
drop policy if exists wellbeing_rules_remove on inst.wellbeing_rules;
drop policy if exists wellbeing_rules_own on inst.wellbeing_rules;
create policy wellbeing_rules_read on inst.wellbeing_rules for select using (inst.person_holds(tenant_id));
create policy wellbeing_rules_create on inst.wellbeing_rules for insert with check (set_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'wellbeing.counsel')));
create policy wellbeing_rules_change on inst.wellbeing_rules for update using (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'wellbeing.counsel')) with check (set_by = inst.current_person() and (inst.person_holds(tenant_id, array['owner', 'admin']) or inst.person_may_in_unit(tenant_id, unit_id, 'wellbeing.counsel')));

-- wellbeing_alerts
alter table inst.wellbeing_alerts enable row level security;
drop policy if exists wellbeing_alerts_read on inst.wellbeing_alerts;
drop policy if exists wellbeing_alerts_create on inst.wellbeing_alerts;
drop policy if exists wellbeing_alerts_change on inst.wellbeing_alerts;
drop policy if exists wellbeing_alerts_remove on inst.wellbeing_alerts;
drop policy if exists wellbeing_alerts_own on inst.wellbeing_alerts;
create policy wellbeing_alerts_read on inst.wellbeing_alerts for select using (inst.person_wellbeing_for_learner(tenant_id, learner_id, 'wellbeing.review'));
create policy wellbeing_alerts_create on inst.wellbeing_alerts for insert with check (raised_by = inst.current_person() and updated_by = inst.current_person() and inst.person_wellbeing_for_learner(tenant_id, learner_id, 'wellbeing.review'));
create policy wellbeing_alerts_change on inst.wellbeing_alerts for update using (inst.person_wellbeing_for_learner(tenant_id, learner_id, 'wellbeing.review')) with check (updated_by = inst.current_person() and inst.person_wellbeing_for_learner(tenant_id, learner_id, 'wellbeing.review'));

-- wellbeing_reviews
alter table inst.wellbeing_reviews enable row level security;
drop policy if exists wellbeing_reviews_read on inst.wellbeing_reviews;
drop policy if exists wellbeing_reviews_create on inst.wellbeing_reviews;
drop policy if exists wellbeing_reviews_change on inst.wellbeing_reviews;
drop policy if exists wellbeing_reviews_remove on inst.wellbeing_reviews;
drop policy if exists wellbeing_reviews_own on inst.wellbeing_reviews;
create policy wellbeing_reviews_read on inst.wellbeing_reviews for select using (inst.person_wellbeing_for_learner(tenant_id, learner_id, 'wellbeing.review'));
create policy wellbeing_reviews_create on inst.wellbeing_reviews for insert with check (reviewed_by = inst.current_person() and (inst.person_wellbeing_for_learner(tenant_id, learner_id, 'wellbeing.counsel') or (inst.person_wellbeing_for_learner(tenant_id, learner_id, 'wellbeing.review') and (action = 'acknowledge' or action = 'dismiss' or action = 'note' or action = 'escalate'))));

-- the grants that hold whatever file ran before (R2-S1-08): the API changes the roles and status of a membership, never
-- its name (inst.set_display_name), and the worker-only functions (WORKER_FUNCTIONS) belong to noema_worker once it exists
do $$
declare
  f record;
begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'revoke update on inst.memberships from noema_app';
    execute 'grant update (roles, status, updated_at) on inst.memberships to noema_app';
  end if;
  if exists (select 1 from pg_roles where rolname = 'noema_worker') and exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant noema_app to noema_worker';
    for f in
      select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'inst' and p.proname = any (array['claim_deliveries', 'finish_delivery', 'webhook_fanout', 'claim_webhooks', 'finish_webhook', 'push_targets', 'drop_push_subscription', 'take_file_garbage', 'file_garbage_done', 'tutor_remind', 'item_stats_due', 'item_stats_answers', 'item_stats_current', 'item_stats_save', 'retention_sweep', 'retention_sweep_batch', 'security_events_sweep', 'audit_unanchored', 'audit_anchor_put', 'comm_due_announcements', 'comm_announcement_failed', 'comm_announcement_retry', 'office_remind', 'lti_score_claim', 'lti_score_finish', 'lti_score_release', 'lti_roster_due', 'cred_sweep_claim', 'cred_sweep_micros', 'lrs_enqueue', 'lrs_claim', 'lrs_finish', 'roster_due', 'roster_failed'])
    loop
      execute format('grant execute on function %s to noema_worker', f.sig);
      execute format('revoke execute on function %s from noema_app', f.sig);
    end loop;
  end if;
end $$;
