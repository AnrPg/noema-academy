-- noema-api: retention periods, the erasure saga and its receipts (plan M2-RET, docs/adr/023; GDPR art. 5(1)(e), 17).
-- The API's role (noema_app) owns no table, so row-level security applies (policies generated into 090_policies.sql).
-- Erasure steps run only through inst.erase_step and inst.erasure_finish (security definer), as the person who asked;
-- the sweep runs through inst.retention_sweep. Idempotent: safe to run again. Needs 002 to 005.

create table if not exists inst.retention_policies (
  tenant_id text not null references inst.tenants (id) on delete cascade,
  category  text not null,
  days      integer not null check (days > 0),
  set_by    text not null,
  set_at    bigint not null,
  primary key (tenant_id, category)
);

create table if not exists inst.erasure_requests (
  id           text primary key,
  tenant_id    text not null references inst.tenants (id) on delete cascade,
  subject_id   text not null,
  requested_by text not null,
  status       text not null default 'requested' check (status in ('requested', 'running', 'done', 'failed')),
  created_at   bigint not null,
  finished_at  bigint
);
create index if not exists erasure_requests_tenant on inst.erasure_requests (tenant_id, status);

create table if not exists inst.erasure_steps (
  request_id   text not null references inst.erasure_requests (id) on delete cascade,
  tenant_id    text not null,
  requested_by text not null,
  context      text not null,
  erased       jsonb not null default '{}',
  anonymised   jsonb not null default '{}',
  retained     text[] not null default '{}',
  at_ms        bigint not null,
  primary key (request_id, context)
);
-- the contexts grow with the packages (a database made by an earlier version of this file gets the new list)
alter table inst.erasure_steps drop constraint if exists erasure_steps_context_check;
alter table inst.erasure_steps add constraint erasure_steps_context_check
  check (context in ('identity', 'consent', 'oversight', 'platform', 'audit', 'enrolment'));

-- an active owner of the tenant is not erased (they hand the tenant over first); answered only to a member of it
create or replace function inst.is_active_owner(p_tenant text, p_person text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select exists (select 1 from inst.memberships m
                  where m.tenant_id = p_tenant and m.person_id = p_person and m.status = 'active' and 'owner' = any (m.roles))
     and exists (select 1 from inst.memberships c
                  where c.tenant_id = p_tenant and c.person_id = inst.current_person() and c.status = 'active')
$$;
revoke all on function inst.is_active_owner(text, text) from public;

-- what an export holds that the asker may not read row by row: the subject's membership and every relation that names
-- them, for the subject themselves or a guardian of a learner marked under age (null for anyone else)
create or replace function inst.export_subject(p_tenant text, p_subject text) returns jsonb
  language plpgsql stable security definer set search_path = inst, pg_temp as $$
declare
  v_person text := inst.current_person();
begin
  if v_person is null or not exists (select 1 from inst.memberships m where m.tenant_id = p_tenant and m.person_id = v_person
                                                                       and m.status = 'active') then
    return null;
  end if;
  if v_person <> p_subject and not (
       exists (select 1 from inst.relations x where x.tenant_id = p_tenant and x.subject_id = v_person
                 and x.relation = 'guardian_of' and x.object_id = p_subject)
       and exists (select 1 from inst.under_age u where u.tenant_id = p_tenant and u.person_id = p_subject)) then
    return null;
  end if;
  return jsonb_build_object(
    'membership', (select jsonb_build_object('roles', to_jsonb(m.roles), 'status', m.status,
                                             'since', (extract(epoch from m.created_at) * 1000)::bigint)
                     from inst.memberships m where m.tenant_id = p_tenant and m.person_id = p_subject),
    'relations', coalesce((select jsonb_agg(jsonb_build_object('subjectId', x.subject_id, 'relation', x.relation,
                                                               'objectId', x.object_id) order by x.relation, x.subject_id, x.object_id)
                             from inst.relations x
                            where x.tenant_id = p_tenant and (x.subject_id = p_subject or x.object_id = p_subject)), '[]'::jsonb));
end $$;
revoke all on function inst.export_subject(text, text) from public;

-- one step of an erasure (ERASURE_CONTEXTS in src/contracts/retention.ts), as the person who asked for it; done once:
-- run again, it answers what it did. Null: no such request of the caller's that is still open.
create or replace function inst.erase_step(p_request text, p_context text, p_at bigint) returns jsonb
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  r      inst.erasure_requests;
  s      inst.erasure_steps;
  e      jsonb := '{}';
  a      jsonb := '{}';
  k      text[] := '{}';
  n      bigint;
  t      text;
  v_anon text := 'erased:' || p_request;
  v_kept text[] := '{}';
begin
  select * into r from inst.erasure_requests where id = p_request for update;
  if not found or r.requested_by is distinct from inst.current_person() or r.status not in ('requested', 'running') then
    return null;
  end if;
  select * into s from inst.erasure_steps where request_id = p_request and context = p_context;
  if found then
    return jsonb_build_object('erased', s.erased, 'anonymised', s.anonymised, 'retained', to_jsonb(s.retained));
  end if;
  if p_context in ('enrolment', 'identity') then
    -- the lock inst.accept_invitation (007) holds: an acceptance either commits before this step or sees the request
    perform pg_advisory_xact_lock(hashtextextended('inst.memberships:' || r.tenant_id, 0));
  end if;
  -- an active owner is never erased (they hand the tenant over first): checked at every step, with the subject's
  -- membership locked, so a role given after the request was asked cannot slip through
  perform 1 from inst.memberships m where m.tenant_id = r.tenant_id and m.person_id = r.subject_id for update;
  if exists (select 1 from inst.memberships m where m.tenant_id = r.tenant_id and m.person_id = r.subject_id
               and m.status = 'active' and 'owner' = any (m.roles)) then
    update inst.erasure_requests set status = 'failed', finished_at = p_at where id = p_request;
    return null;
  end if;
  update inst.erasure_requests set status = 'running' where id = p_request and status = 'requested';
  if p_context = 'identity' then
    delete from inst.relations where tenant_id = r.tenant_id and (subject_id = r.subject_id or object_id = r.subject_id);
    get diagnostics n = row_count; e := e || jsonb_build_object('relations', n);
    -- what the person did as a manager stays, under an id linked to nobody; a service they answered for stops
    update inst.relations set created_by = v_anon where tenant_id = r.tenant_id and created_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('relations_created_by', n);
    update inst.grants set issued_by = v_anon where tenant_id = r.tenant_id and issued_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('grants_issued_by', n);
    update inst.service_principals set sponsor_id = v_anon, status = 'disabled', updated_at = now(), revision = revision + 1
     where tenant_id = r.tenant_id and sponsor_id = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('service_principals_sponsored', n);
    if n > 0 then
      k := k || 'service_principals: those the person sponsored are disabled; a manager sponsors a new one'::text;
    end if;
    update inst.person_state set active_tenant = null where person_id = r.subject_id and active_tenant = r.tenant_id;
    get diagnostics n = row_count; e := e || jsonb_build_object('person_state', n);
    -- who founded the tenant or set its retention periods stays, anonymised (phase-2 review S1-11)
    update inst.tenants set created_by = v_anon where id = r.tenant_id and created_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('tenants_created_by', n);
    update inst.retention_policies set set_by = v_anon where tenant_id = r.tenant_id and set_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('retention_policies_set_by', n);
    -- refusals counted while the person was outside the tenant (028_iam.sql) go too
    if to_regclass('inst.security_events') is not null then
      execute 'delete from inst.security_events where tenant_id = $1 and actor_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; if n > 0 then e := e || jsonb_build_object('security_events', n); end if;
    end if;
    -- (the membership row takes the person's display name with it, 028_iam.sql)
    delete from inst.memberships where tenant_id = r.tenant_id and person_id = r.subject_id;
    get diagnostics n = row_count; e := e || jsonb_build_object('memberships', n);
    -- what belongs to the person and to no tenant goes with their last membership anywhere (S1-11, S2-12): their
    -- notification choices, their devices for Web Push, and their open proposals to the pedagogy catalogue (decided
    -- ones stay, anonymised: a person approved them into a release)
    if not exists (select 1 from inst.memberships m where m.person_id = r.subject_id) then
      if to_regclass('inst.notify_prefs') is not null then
        execute 'delete from inst.notify_prefs where person_id = $1' using r.subject_id;
        get diagnostics n = row_count; if n > 0 then e := e || jsonb_build_object('notify_prefs', n); end if;
      end if;
      if to_regclass('inst.push_subscriptions') is not null then
        execute 'delete from inst.push_subscriptions where person_id = $1' using r.subject_id;
        get diagnostics n = row_count; if n > 0 then e := e || jsonb_build_object('push_subscriptions', n); end if;
      end if;
      if to_regclass('inst.pedagogy_corrections') is not null then
        execute 'delete from inst.pedagogy_corrections where proposed_by = $1 and status = ''proposed''' using r.subject_id;
        get diagnostics n = row_count; if n > 0 then e := e || jsonb_build_object('pedagogy_corrections', n); end if;
        -- a decided proposal stays for the release that carries its decision, but not the person's own words: the reason
        -- they gave goes, and so does the text of a rejected one (an approved one's text is in the release now);
        -- phase-3 review S1-16 (counts, like the rest of what goes with the last membership, only when there were any)
        execute 'update inst.pedagogy_corrections set reason = ''-'', proposed = case when status = ''rejected'' then ''-'' else proposed end where proposed_by = $1' using r.subject_id;
        get diagnostics n = row_count; if n > 0 then a := a || jsonb_build_object('pedagogy_corrections_text', n); end if;
        execute 'update inst.pedagogy_corrections set proposed_by = $2 where proposed_by = $1' using r.subject_id, v_anon;
        get diagnostics n = row_count; if n > 0 then a := a || jsonb_build_object('pedagogy_corrections_proposed_by', n); end if;
      end if;
    end if;
  elsif p_context = 'consent' then
    update inst.consents set subject_id = v_anon where tenant_id = r.tenant_id and subject_id = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('consents', n);
    update inst.consents set given_by = v_anon where tenant_id = r.tenant_id and given_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('consents_given_by', n);
    update inst.consents set withdrawn_by = v_anon where tenant_id = r.tenant_id and withdrawn_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('consents_withdrawn_by', n);
    delete from inst.under_age where tenant_id = r.tenant_id and person_id = r.subject_id;
    get diagnostics n = row_count; e := e || jsonb_build_object('under_age', n);
    update inst.under_age set marked_by = v_anon where tenant_id = r.tenant_id and marked_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('under_age_marked_by', n);
    delete from inst.guardian_requests
     where tenant_id = r.tenant_id and r.subject_id in (subject_id, guardian_id, requested_by);
    get diagnostics n = row_count; e := e || jsonb_build_object('guardian_requests', n);
    k := k || 'consents: kept anonymised as proof that consent was given and withdrawn (GDPR art. 7(1))'::text;
    -- a DPA the person signed for the tenant is the contract itself: kept with the signer's name and role (S1-11)
    if exists (select 1 from inst.dpa_signatures d where d.tenant_id = r.tenant_id and d.signed_by = r.subject_id) then
      k := k || 'dpa_signatures: the DPA the person signed for the tenant is kept with their name and role, as the contract''s evidence (GDPR art. 28(9), 6(1)(b), 17(3)(e))'::text;
    end if;
  elsif p_context = 'oversight' then
    update inst.oversight_items set requested_by = v_anon where tenant_id = r.tenant_id and requested_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('oversight_items', n);
    update inst.oversight_items set decided_by = v_anon where tenant_id = r.tenant_id and decided_by = r.subject_id;
    get diagnostics n = row_count; a := a || jsonb_build_object('oversight_items_decided_by', n);
    k := k || 'oversight_items: kept anonymised as evidence of human oversight (AI Act art. 14)'::text;
  elsif p_context = 'platform' then
    -- the person's own jobs, and every export of their data (a guardian's too)
    delete from inst.jobs where tenant_id = r.tenant_id
       and (owner = r.subject_id or (operation = 'audit.request_export' and input ->> 'subjectId' = r.subject_id));
    get diagnostics n = row_count; e := e || jsonb_build_object('jobs', n);
  elsif p_context = 'enrolment' then
    -- share contracts (009_share.sql): the person's own go with the events they let through; those they proposed or
    -- ended for others stay, anonymised
    if to_regclass('inst.share_contracts') is not null then
      execute 'delete from inst.shared_events where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('shared_events', n);
      execute 'delete from inst.share_contracts where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('share_contracts', n);
      -- the quality statistics (025_quality.sql) hold no learner, only counts: the tenant's are worked out again
      -- without the person's answers
      if to_regclass('inst.item_stats_scopes') is not null then
        execute 'update inst.item_stats_scopes set through = -1 where tenant_id = $1' using r.tenant_id;
        get diagnostics n = row_count; a := a || jsonb_build_object('item_stats_recounted', n);
      end if;
      -- the school's learning aggregates (059_programme_learning.sql) hold no learner, only counts: a refresh is asked
      -- for, so the worker's next run (within the hour) leaves the person's evidence out
      if to_regclass('inst.programme_runs') is not null then
        execute 'update inst.programme_runs set requested_at = coalesce(requested_at, computed_at) where tenant_id = $1' using r.tenant_id;
        get diagnostics n = row_count; a := a || jsonb_build_object('programme_recounted', n);
      end if;
      execute 'update inst.share_contracts set proposed_by = $3 where tenant_id = $1 and proposed_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('share_contracts_proposed_by', n);
      execute 'update inst.share_contracts set ended_by = $3 where tenant_id = $1 and ended_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('share_contracts_ended_by', n);
    end if;
    -- notifications (010_notify.sql): the person's own go, with their deliveries; those they sent stay, anonymised
    if to_regclass('inst.notifications') is not null then
      execute 'delete from inst.notifications where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('notifications', n);
      execute 'update inst.notifications set created_by = $3 where tenant_id = $1 and created_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('notifications_created_by', n);
    end if;
    -- webhooks (011_webhooks.sql): what was sent naming the person goes; the subscriptions they made stay, anonymised
    if to_regclass('inst.webhook_deliveries') is not null then
      execute 'delete from inst.webhook_deliveries where tenant_id = $1 and position(to_jsonb($2::text)::text in body) > 0'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('webhook_deliveries', n);
      execute 'update inst.webhook_subscriptions set created_by = $3 where tenant_id = $1 and created_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('webhook_subscriptions_created_by', n);
    end if;
    -- group work (016_groups.sql): the person leaves their groups; a group's work stays with the others, as the next
    -- member's, and goes below only when nobody is left
    if to_regclass('inst.assignment_groups') is not null then
      execute 'delete from inst.assignment_groups where tenant_id = $1 and members = array[$2]::text[]' using r.tenant_id, r.subject_id;
      execute 'update inst.assignment_groups set members = array_remove(members, $2) where tenant_id = $1 and $2 = any (members)'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; a := a || jsonb_build_object('assignment_groups_members', n);
      -- who formed a group stays, anonymised (S1-11)
      execute 'update inst.assignment_groups set formed_by = $3 where tenant_id = $1 and formed_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('assignment_groups_formed_by', n);
      for t in select unnest(array['submission_parts', 'submission_versions', 'submission_grades', 'submission_comments']) loop
        execute format('update inst.%I x set learner_id = (array_remove(s.members, $2))[1] from inst.submissions s
                         where x.submission_id = s.id and s.tenant_id = $1 and s.group_id is not null
                           and x.learner_id = $2 and cardinality(array_remove(s.members, $2)) > 0', t)
          using r.tenant_id, r.subject_id;
      end loop;
      -- (the submission's own row last: the rows above find the group's work by it)
      execute 'update inst.submissions set learner_id = (array_remove(members, $2))[1]
                where tenant_id = $1 and learner_id = $2 and group_id is not null and cardinality(array_remove(members, $2)) > 0'
        using r.tenant_id, r.subject_id;
      for t in select unnest(array['submissions', 'submission_parts', 'submission_versions', 'submission_grades', 'submission_comments']) loop
        execute format('update inst.%I set members = array_remove(members, $2) where tenant_id = $1 and $2 = any (members)', t)
          using r.tenant_id, r.subject_id;
      end loop;
      get diagnostics n = row_count; a := a || jsonb_build_object('submissions_members', n);
    end if;
    -- peer review (017_peer.sql): what the person wrote on others' work stays for them, anonymised; they leave the
    -- authors of a group's work
    if to_regclass('inst.peer_reviews') is not null then
      execute 'update inst.peer_reviews set reviewer_id = $3 where tenant_id = $1 and reviewer_id = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('peer_reviews_reviewer_id', n);
      -- who assigned a review stays, anonymised (S1-11)
      execute 'update inst.peer_reviews set assigned_by = $3 where tenant_id = $1 and assigned_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('peer_reviews_assigned_by', n);
      execute 'update inst.peer_reviews set authors = array_remove(authors, $2) where tenant_id = $1 and $2 = any (authors)'
        using r.tenant_id, r.subject_id;
    end if;
    -- the class picture (024_class_insight.sql): the person leaves the groups of planned reteaching lessons; who planned
    -- one stays, anonymised (the picture itself is never stored)
    if to_regclass('inst.class_reteach') is not null then
      execute 'update inst.class_reteach set learners = array_remove(learners, $2) where tenant_id = $1 and $2 = any (learners)'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_reteach_learners', n);
      execute 'update inst.class_reteach set made_by = $3 where tenant_id = $1 and made_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_reteach_made_by', n);
    end if;
    -- learning outcomes and lesson plans (033_lesson_plans.sql): the tenant's teaching material stays; who made,
    -- imported, mapped or published it stays, anonymised
    if to_regclass('inst.lesson_plans') is not null then
      execute 'update inst.lesson_plans set made_by = $3 where tenant_id = $1 and made_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('lesson_plans_made_by', n);
      execute 'update inst.lesson_plans set published_by = $3 where tenant_id = $1 and published_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('lesson_plans_published_by', n);
      execute 'update inst.learning_outcomes set made_by = $3 where tenant_id = $1 and made_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('learning_outcomes_made_by', n);
      execute 'update inst.outcome_frameworks set imported_by = $3 where tenant_id = $1 and imported_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('outcome_frameworks_imported_by', n);
      execute 'update inst.outcome_maps set made_by = $3 where tenant_id = $1 and made_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('outcome_maps_made_by', n);
    end if;
    -- teacher development (034_teacher_dev.sql): the person's own rehearsals and runs go
    if to_regclass('inst.tdev_simulations') is not null then
      execute 'delete from inst.tdev_simulations where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_simulations', n);
      execute 'delete from inst.tdev_rehearsals where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_rehearsals', n);
    end if;
    -- reflections and the advisor's suggestions (061_tdev_reflection.sql, docs/adr/099): the person's own go, notes too
    if to_regclass('inst.tdev_reflections') is not null then
      execute 'delete from inst.tdev_reflections where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_reflections', n);
      execute 'delete from inst.tdev_advisor_suggestions where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_advisor_suggestions', n);
    end if;
    -- the teacher's progress and community (062_tdev_community.sql, docs/adr/100): the person's study entries, progress
    -- records and head, badges and memberships of groups go, and the observations of their own lessons; an observation
    -- asked of them and not answered goes, one they answered stays for the teacher observed with the observer anonymised;
    -- a group they created stays, anonymised
    if to_regclass('inst.tdev_studies') is not null then
      execute 'delete from inst.tdev_studies where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_studies', n);
      execute 'delete from inst.tdev_progress where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_progress', n);
      execute 'delete from inst.tdev_progress_heads where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_progress_heads', n);
      execute 'delete from inst.tdev_badges where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_badges', n);
      execute 'delete from inst.tdev_group_members where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_group_members', n);
      execute 'delete from inst.tdev_observations where tenant_id = $1 and (person_id = $2 or (observer_id = $2 and status = ''requested''))'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tdev_observations', n);
      execute 'update inst.tdev_observations set observer_id = $3 where tenant_id = $1 and observer_id = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('tdev_observations_observer_id', n);
      execute 'update inst.tdev_practice_groups set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('tdev_practice_groups_created_by', n);
    end if;
    -- the tenant's feature switches (039_feature_switches.sql): a switch the person set stays, anonymised
    if to_regclass('inst.feature_switches') is not null then
      execute 'update inst.feature_switches set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('feature_switches_set_by', n);
    end if;
    -- a school's structure (042_school.sql): the roles given to the person in units and their places as a class's
    -- co-teacher or assistant go; the units, roles, calendars, branding, rooms and reservations they made or changed stay
    -- for the tenant, anonymised
    if to_regclass('inst.org_units') is not null then
      execute 'delete from inst.unit_roles where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('unit_roles', n);
      execute 'delete from inst.class_staff where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('class_staff', n);
      execute 'update inst.unit_roles set granted_by = $3 where tenant_id = $1 and granted_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('unit_roles_granted_by', n);
      execute 'update inst.unit_roles set revoked_by = $3 where tenant_id = $1 and revoked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('unit_roles_revoked_by', n);
      execute 'update inst.class_staff set added_by = $3 where tenant_id = $1 and added_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_staff_added_by', n);
      execute 'update inst.org_units set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('org_units_created_by', n);
      execute 'update inst.role_definitions set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('role_definitions_created_by', n);
      execute 'update inst.calendars set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('calendars_updated_by', n);
      execute 'update inst.branding set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('branding_updated_by', n);
      execute 'update inst.resources set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('resources_created_by', n);
      execute 'update inst.reservations set reserved_by = $3 where tenant_id = $1 and reserved_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('reservations_reserved_by', n);
      execute 'update inst.reservations set cancelled_by = $3 where tenant_id = $1 and cancelled_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('reservations_cancelled_by', n);
    end if;
    -- enrolment and the student record (043_enrolment_life.sql): the person's history, the applications they made or that
    -- enrolled them, the parts of their record and their guardians go; what they changed for others stays, anonymised
    if to_regclass('inst.intakes') is not null then
      execute 'delete from inst.enrolment_changes where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('enrolment_changes', n);
      execute 'delete from inst.applications where tenant_id = $1 and (applicant_id = $2 or learner_id = $2)' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('applications', n);
      execute 'delete from inst.student_records where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('student_records', n);
      execute 'delete from inst.accommodations where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('accommodations', n);
      execute 'delete from inst.individual_plans where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('individual_plans', n);
      execute 'delete from inst.guardian_links where tenant_id = $1 and (learner_id = $2 or guardian_id = $2)' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('guardian_links', n);
      execute 'update inst.enrolment_changes set changed_by = $3 where tenant_id = $1 and changed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('enrolment_changes_changed_by', n);
      execute 'update inst.applications set decided_by = $3 where tenant_id = $1 and decided_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('applications_decided_by', n);
      execute 'update inst.applications set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('applications_updated_by', n);
      execute 'update inst.intakes set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('intakes_updated_by', n);
      execute 'update inst.student_records set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('student_records_updated_by', n);
      execute 'update inst.accommodations set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('accommodations_updated_by', n);
      execute 'update inst.individual_plans set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('individual_plans_updated_by', n);
      execute 'update inst.guardian_links set linked_by = $3 where tenant_id = $1 and linked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('guardian_links_linked_by', n);
    end if;
    -- the institution's library (044_school_library.sql): the items, versions and course copies the person made, decided
    -- on or published stay for the tenant, anonymised
    if to_regclass('inst.library_items') is not null then
      execute 'update inst.library_items set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('library_items_created_by', n);
      execute 'update inst.library_versions set made_by = $3 where tenant_id = $1 and made_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('library_versions_made_by', n);
      execute 'update inst.library_versions set decided_by = $3 where tenant_id = $1 and decided_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('library_versions_decided_by', n);
      execute 'update inst.library_versions set published_by = $3 where tenant_id = $1 and published_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('library_versions_published_by', n);
      execute 'update inst.course_copies set copied_by = $3 where tenant_id = $1 and copied_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('course_copies_copied_by', n);
    end if;
    -- sign-in and rosters (045_sso_roster.sql): the person's sign-in cards, what the sources said about them (the map's
    -- entries, and the planned changes about them or their enrolments and guardians) go, and every open preview of the
    -- tenant is discarded (it holds a whole roster); the connections, tokens, pages, sources and runs they made stay for
    -- the tenant, anonymised. A source that still lists the person holds them until a manager readmits them.
    if to_regclass('inst.external_ids') is not null then
      execute 'delete from inst.child_credentials where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('child_credentials', n);
      execute 'delete from inst.roster_changes c where c.tenant_id = $1 and (c.person_id = $2 or exists (
                 select 1 from inst.external_ids x where x.tenant_id = $1 and x.kind = ''person'' and x.person_id = $2
                    and x.external_id in (split_part(c.external_id, ''|'', 1), split_part(c.external_id, ''|'', 2))))'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('roster_changes', n);
      -- the tenant's suppression list keeps only keyed hashes of the person's ids and addresses, so that every source
      -- holds them instead of bringing them back (045's inst.roster_suppress_rows; phase-4 reviews S1-06, S1-R2-06)
      execute 'select inst.roster_suppress_rows($1, $2, $3)' into n using r.tenant_id, r.subject_id, p_at;
      e := e || jsonb_build_object('external_ids', n);
      execute 'update inst.roster_runs set status = ''discarded'', roster = null where tenant_id = $1 and status in (''previewed'', ''held'')' using r.tenant_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('roster_runs_open', n);
      execute 'update inst.child_credentials set issued_by = $3 where tenant_id = $1 and issued_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('child_credentials_issued_by', n);
      execute 'update inst.class_sign_ins set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_sign_ins_created_by', n);
      execute 'update inst.sso_connections set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('sso_connections_updated_by', n);
      execute 'update inst.scim_tokens set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('scim_tokens_created_by', n);
      execute 'update inst.roster_sources set connected_by = $3 where tenant_id = $1 and connected_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('roster_sources_connected_by', n);
      execute 'update inst.roster_runs set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('roster_runs_created_by', n);
      execute 'update inst.roster_runs set applied_by = $3 where tenant_id = $1 and applied_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('roster_runs_applied_by', n);
    end if;
    -- the person's calendar feed in the tenant (049_calendar_feeds.sql) goes: its address stops answering
    if to_regclass('inst.calendar_feeds') is not null then
      execute 'delete from inst.calendar_feeds where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('calendar_feeds', n);
    end if;
    -- a class's schedule (046_schedule.sql): what the person dated, released or timetabled stays for the class,
    -- anonymised; the lessons they teach keep their place with the teacher anonymised
    if to_regclass('inst.meetings') is not null then
      execute 'update inst.class_syllabi set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_syllabi_updated_by', n);
      execute 'update inst.content_releases set scheduled_by = $3 where tenant_id = $1 and scheduled_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('content_releases_scheduled_by', n);
      execute 'update inst.timetables set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('timetables_set_by', n);
      execute 'update inst.timetables t set slots = (select jsonb_agg(case when x->>''teacherId'' = $2 then jsonb_set(x, ''{teacherId}'', to_jsonb($3::text)) else x end order by k)
                 from jsonb_array_elements(t.slots) with ordinality as e(x, k))
               where t.tenant_id = $1 and t.slots @> jsonb_build_array(jsonb_build_object(''teacherId'', $2::text))' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('timetables_teacher', n);
      execute 'update inst.meetings set teacher_id = $3 where tenant_id = $1 and teacher_id = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('meetings_teacher_id', n);
      execute 'update inst.meetings set cancelled_by = $3 where tenant_id = $1 and cancelled_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('meetings_cancelled_by', n);
    end if;
    -- a class at work (047_lessons.sql): the learner's own live answers and devices, their attendance marks and the
    -- excuses for them go, and they leave the class's groups (a group of them alone goes); the groups, links, live
    -- sessions, questions, lessons, marks and excuses the person made stay for the class, anonymised
    if to_regclass('inst.class_groups') is not null then
      execute 'delete from inst.live_answers where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('live_answers', n);
      execute 'delete from inst.live_participants where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('live_participants', n);
      execute 'delete from inst.attendance_records where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('attendance_records', n);
      execute 'delete from inst.absence_excuses where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('absence_excuses', n);
      execute 'delete from inst.class_groups where tenant_id = $1 and members = array[$2]::text[]' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('class_groups', n);
      execute 'update inst.class_groups set members = array_remove(members, $2) where tenant_id = $1 and $2 = any (members)' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('class_groups_members', n);
      execute 'update inst.class_groups set formed_by = $3 where tenant_id = $1 and formed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_groups_formed_by', n);
      execute 'update inst.class_groups set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_groups_updated_by', n);
      execute 'update inst.class_video_links set added_by = $3 where tenant_id = $1 and added_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_video_links_added_by', n);
      execute 'update inst.class_video_links set removed_by = $3 where tenant_id = $1 and removed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_video_links_removed_by', n);
      execute 'update inst.live_sessions set started_by = $3 where tenant_id = $1 and started_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('live_sessions_started_by', n);
      execute 'update inst.live_sessions set ended_by = $3 where tenant_id = $1 and ended_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('live_sessions_ended_by', n);
      execute 'update inst.live_questions set asked_by = $3 where tenant_id = $1 and asked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('live_questions_asked_by', n);
      execute 'update inst.attendance_lessons set opened_by = $3 where tenant_id = $1 and opened_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('attendance_lessons_opened_by', n);
      execute 'update inst.attendance_records set marked_by = $3 where tenant_id = $1 and marked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('attendance_records_marked_by', n);
      execute 'update inst.absence_excuses set given_by = $3 where tenant_id = $1 and given_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('absence_excuses_given_by', n);
    end if;
    -- a school's announcements and conversations (048_messaging.sql): the messages the person wrote, their read marks,
    -- the announcements that reached them and their rules as a guardian (or a guardian's for them) go; the conversations
    -- they were in, the announcements they made and the school's rules they set stay, anonymised
    if to_regclass('inst.conversations') is not null then
      execute 'delete from inst.conversation_messages where tenant_id = $1 and author_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('conversation_messages', n);
      execute 'delete from inst.conversation_reads where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('conversation_reads', n);
      execute 'delete from inst.announcement_recipients where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('announcement_recipients', n);
      execute 'delete from inst.guardian_messaging_rules where tenant_id = $1 and (guardian_id = $2 or ward_id = $2)' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('guardian_messaging_rules', n);
      execute 'update inst.conversations set party_a = case when party_a = $2 then $3 else party_a end, party_b = case when party_b = $2 then $3 else party_b end where tenant_id = $1 and (party_a = $2 or party_b = $2)' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('conversations_party', n);
      execute 'update inst.conversations set minor_id = null where tenant_id = $1 and minor_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; a := a || jsonb_build_object('conversations_minor_id', n);
      execute 'update inst.conversations set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('conversations_created_by', n);
      execute 'update inst.announcements set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('announcements_created_by', n);
      execute 'update inst.announcements set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('announcements_updated_by', n);
      execute 'update inst.announcement_recipients set published_by = $3 where tenant_id = $1 and published_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('announcement_recipients_published_by', n);
      execute 'update inst.messaging_rules set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('messaging_rules_updated_by', n);
    end if;
    -- homework load and oral checks (050_workload.sql): the oral checks of the learner's work go (with their notes); the
    -- checks the person asked for, scheduled, recorded or called off, the limits they set and the work they published
    -- over a limit stay for the school, anonymised
    if to_regclass('inst.oral_checks') is not null then
      execute 'delete from inst.oral_checks where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('oral_checks', n);
      execute 'update inst.oral_checks set requested_by = $3 where tenant_id = $1 and requested_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('oral_checks_requested_by', n);
      execute 'update inst.oral_checks set scheduled_by = $3 where tenant_id = $1 and scheduled_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('oral_checks_scheduled_by', n);
      execute 'update inst.oral_checks set recorded_by = $3 where tenant_id = $1 and recorded_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('oral_checks_recorded_by', n);
      execute 'update inst.oral_checks set cancelled_by = $3 where tenant_id = $1 and cancelled_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('oral_checks_cancelled_by', n);
      execute 'update inst.load_limits set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('load_limits_set_by', n);
      execute 'update inst.load_overrides set published_by = $3 where tenant_id = $1 and published_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('load_overrides_published_by', n);
    end if;
    -- marking (053_marking.sql): the learner's appeals, scripts, answers and marks go (before their sittings, which would take
    -- them along uncounted); the marks the person gave, the setups, reviews and analyses they made and their place among
    -- an exam's markers stay for the school, anonymised
    if to_regclass('inst.exam_scripts') is not null then
      execute 'delete from inst.exam_appeals where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('exam_appeals', n);
      execute 'delete from inst.exam_scores s using inst.exam_scripts x where s.tenant_id = $1 and x.tenant_id = $1 and x.learner_id = $2 and s.exam_id = x.exam_id and s.code = x.code' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('exam_scores', n);
      execute 'delete from inst.exam_responses s using inst.exam_scripts x where s.tenant_id = $1 and x.tenant_id = $1 and x.learner_id = $2 and s.exam_id = x.exam_id and s.code = x.code' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('exam_responses', n);
      execute 'delete from inst.exam_scripts where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('exam_scripts', n);
      execute 'update inst.exam_marking set revealed_by = $3 where tenant_id = $1 and revealed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_marking_revealed_by', n);
      execute 'update inst.exam_marking set finalised_by = $3 where tenant_id = $1 and finalised_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_marking_finalised_by', n);
      execute 'update inst.exam_marking set released_by = $3 where tenant_id = $1 and released_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_marking_released_by', n);
      execute 'update inst.exam_marking set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_marking_updated_by', n);
      execute 'update inst.exam_marking set markers = array_replace(markers, $2, $3) where tenant_id = $1 and $2 = any(markers)' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_marking_markers', n);
      execute 'update inst.exam_marking set rules = (select coalesce(jsonb_agg(jsonb_set(x, ''{markers}'', coalesce((select jsonb_agg(case when m = to_jsonb($2::text) then to_jsonb($3::text) else m end) from jsonb_array_elements(x->''markers'') m), ''[]''::jsonb))), ''[]''::jsonb) from jsonb_array_elements(rules) x) where tenant_id = $1 and rules::text like ''%'' || $2 || ''%''' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_marking_rules', n);
      execute 'update inst.exam_scripts set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_scripts_updated_by', n);
      execute 'update inst.exam_responses set recorded_by = $3 where tenant_id = $1 and recorded_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_responses_recorded_by', n);
      execute 'update inst.exam_responses set markers = array_replace(markers, $2, $3) where tenant_id = $1 and $2 = any(markers)' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_responses_markers', n);
      execute 'update inst.exam_scores set marked_by = $3 where tenant_id = $1 and marked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_scores_marked_by', n);
      execute 'update inst.exam_scores set markers = array_replace(markers, $2, $3) where tenant_id = $1 and $2 = any(markers)' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_scores_markers', n);
      execute 'update inst.exam_appeals set filed_by = $3 where tenant_id = $1 and filed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_appeals_filed_by', n);
      execute 'update inst.exam_appeals set reviewer_id = $3 where tenant_id = $1 and reviewer_id = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_appeals_reviewer_id', n);
      execute 'update inst.exam_appeals set decided_by = $3 where tenant_id = $1 and decided_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_appeals_decided_by', n);
      execute 'update inst.exam_appeals set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_appeals_updated_by', n);
      execute 'update inst.exam_item_analyses set computed_by = $3 where tenant_id = $1 and computed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_item_analyses_computed_by', n);
      execute 'update inst.exam_item_flags set raised_by = $3 where tenant_id = $1 and raised_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_item_flags_raised_by', n);
      execute 'update inst.exam_item_flags set reviewed_by = $3 where tenant_id = $1 and reviewed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_item_flags_reviewed_by', n);
    end if;
    -- a school's exams (051_exams.sql): the learner's sittings and the marks of their sheets go; the items, versions, exams,
    -- plans and variants the person made, and the sittings and marks they recorded for others, stay, anonymised
    if to_regclass('inst.exam_sittings') is not null then
      execute 'delete from inst.exam_marks where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('exam_marks', n);
      execute 'delete from inst.exam_sittings where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('exam_sittings', n);
      execute 'update inst.exam_items set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_items_created_by', n);
      execute 'update inst.exam_items set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_items_updated_by', n);
      execute 'update inst.exam_item_versions set made_by = $3 where tenant_id = $1 and made_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_item_versions_made_by', n);
      execute 'update inst.exams set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exams_created_by', n);
      execute 'update inst.exams set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exams_updated_by', n);
      execute 'update inst.exam_plans set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_plans_updated_by', n);
      execute 'update inst.exam_variants set generated_by = $3 where tenant_id = $1 and generated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_variants_generated_by', n);
      execute 'update inst.exam_sittings set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_sittings_updated_by', n);
      execute 'update inst.exam_marks set marked_by = $3 where tenant_id = $1 and marked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_marks_marked_by', n);
    end if;
    -- the diagnosis after an exam's score is final (054_exam_diagnosis.sql): the learner's diagnoses go; the maps and what
    -- the person computed, approved or changed for others stay, anonymised
    if to_regclass('inst.exam_diagnoses') is not null then
      execute 'delete from inst.exam_diagnoses where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('exam_diagnoses', n);
      execute 'update inst.exam_diagnosis_maps set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_diagnosis_maps_updated_by', n);
      execute 'update inst.exam_diagnoses set computed_by = $3 where tenant_id = $1 and computed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_diagnoses_computed_by', n);
      execute 'update inst.exam_diagnoses set approved_by = $3 where tenant_id = $1 and approved_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_diagnoses_approved_by', n);
      execute 'update inst.exam_diagnoses set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('exam_diagnoses_updated_by', n);
    end if;
    -- office hours and the public profile (052_office_hours.sql): the person's office hours, the bookings they come to or
    -- hold as staff, and their profile go; their name on the bookings they made or cancelled for others stays, anonymised
    if to_regclass('inst.office_bookings') is not null then
      execute 'delete from inst.office_bookings where tenant_id = $1 and (attendee_id = $2 or staff_id = $2)' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('office_bookings', n);
      execute 'delete from inst.office_hours where tenant_id = $1 and staff_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('office_hours', n);
      execute 'delete from inst.staff_profile_parts where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('staff_profile_parts', n);
      execute 'delete from inst.staff_profiles where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('staff_profiles', n);
      execute 'update inst.office_bookings set booked_by = $3 where tenant_id = $1 and booked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('office_bookings_booked_by', n);
      execute 'update inst.office_bookings set cancelled_by = $3 where tenant_id = $1 and cancelled_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('office_bookings_cancelled_by', n);
    end if;
    -- pedagogy at run time (035_pedagogy_runtime.sql): a teacher's predictions are theirs alone and go; the bindings
    -- they saved and the policies they published stay for the tenant, anonymised
    if to_regclass('inst.class_predictions') is not null then
      execute 'delete from inst.class_predictions where tenant_id = $1 and made_by = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('class_predictions', n);
      execute 'update inst.pedagogy_bindings set saved_by = $3 where tenant_id = $1 and saved_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('pedagogy_bindings_saved_by', n);
      execute 'update inst.pedagogy_policies set published_by = $3 where tenant_id = $1 and published_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('pedagogy_policies_published_by', n);
    end if;
    if to_regclass('inst.grade_entries') is not null then
      -- the gradebook (022): the learner's entries go; who recorded others', set a gradebook or made a scale stays, anonymised
      execute 'delete from inst.grade_entries where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('grade_entries', n);
      execute 'update inst.grade_entries set recorded_by = $3 where tenant_id = $1 and recorded_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('grade_entries_recorded_by', n);
      execute 'update inst.gradebooks set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('gradebooks_set_by', n);
      execute 'update inst.grade_scales set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('grade_scales_created_by', n);
    end if;
    -- early warnings, progress reports, normalisation and the portfolio (055_grades_reports.sql): the reviews of warnings
    -- about the learner, their reports, adjusted marks and portfolio (with its comments) go, and the comments the person
    -- wrote; their name on the rules, reviews, reports and runs that stay is anonymised (a guardian leaves the recipients)
    if to_regclass('inst.progress_reports') is not null then
      execute 'delete from inst.warning_reviews where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('warning_reviews', n);
      execute 'delete from inst.progress_reports where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('progress_reports', n);
      execute 'delete from inst.normalised_marks where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('normalised_marks', n);
      execute 'delete from inst.portfolio_comments where tenant_id = $1 and (learner_id = $2 or author_id = $2)' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('portfolio_comments', n);
      execute 'delete from inst.portfolio_pieces where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('portfolio_pieces', n);
      execute 'update inst.grade_rules set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('grade_rules_set_by', n);
      execute 'update inst.warning_reviews set reviewed_by = $3 where tenant_id = $1 and reviewed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('warning_reviews_reviewed_by', n);
      execute 'update inst.progress_reports set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('progress_reports_created_by', n);
      execute 'update inst.progress_reports set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('progress_reports_updated_by', n);
      execute 'update inst.progress_reports set approved_by = $3 where tenant_id = $1 and approved_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('progress_reports_approved_by', n);
      execute 'update inst.progress_reports set sent_by = $3 where tenant_id = $1 and sent_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('progress_reports_sent_by', n);
      execute 'update inst.progress_reports set recipients = array_remove(recipients, $2) where tenant_id = $1 and $2 = any (recipients)'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; a := a || jsonb_build_object('progress_reports_recipients', n);
      execute 'update inst.normalisation_runs set applied_by = $3 where tenant_id = $1 and applied_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('normalisation_runs_applied_by', n);
      execute 'update inst.normalisation_runs set reverted_by = $3 where tenant_id = $1 and reverted_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('normalisation_runs_reverted_by', n);
      execute 'update inst.normalised_marks set applied_by = $3 where tenant_id = $1 and applied_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('normalised_marks_applied_by', n);
    end if;
    -- LTI 1.3 Advantage (056_lti.sql, docs/adr/092): the person's links to learning platforms, their launches and the
    -- scores waiting to go out for them go; the platforms they registered and the scores they queued stay, anonymised (a
    -- platform's launches stop until another manager registers it again)
    if to_regclass('inst.lti_users') is not null then
      execute 'delete from inst.lti_users where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('lti_users', n);
      execute 'delete from inst.lti_launches where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('lti_launches', n);
      execute 'delete from inst.lti_scores where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('lti_scores', n);
      execute 'update inst.lti_platforms set registered_by = $3 where tenant_id = $1 and registered_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('lti_platforms_registered_by', n);
      execute 'update inst.lti_scores set requested_by = $3 where tenant_id = $1 and requested_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('lti_scores_requested_by', n);
    end if;
    -- programmes and course registration (057_programmes.sql): the person's places in programmes go (their section
    -- enrolments are the enrolments' own, above); their name on the courses, programmes, sections, settings and
    -- admissions they wrote stays for the school, anonymised
    if to_regclass('inst.programme_members') is not null then
      execute 'delete from inst.programme_members where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('programme_members', n);
      execute 'update inst.programme_members set admitted_by = $3 where tenant_id = $1 and admitted_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('programme_members_admitted_by', n);
      execute 'update inst.courses set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('courses_updated_by', n);
      execute 'update inst.programmes set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('programmes_updated_by', n);
      execute 'update inst.course_sections set offered_by = $3 where tenant_id = $1 and offered_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('course_sections_offered_by', n);
      execute 'update inst.registration_settings set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('registration_settings_set_by', n);
    end if;
    -- school reports, the anonymous course evaluation and exports (058_school_reports.sql): the person's lines of the
    -- ledger go (their answers name no one and stay); their name on snapshots, forms, evaluations, reviews of texts and
    -- export receipts is anonymised, and they leave the teachers of the evaluations they were evaluated in
    if to_regclass('inst.evaluation_ledger') is not null then
      execute 'delete from inst.evaluation_ledger where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('evaluation_ledger', n);
      execute 'update inst.report_snapshots set refreshed_by = $3 where tenant_id = $1 and refreshed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('report_snapshots_refreshed_by', n);
      execute 'update inst.evaluation_forms set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('evaluation_forms_created_by', n);
      execute 'update inst.evaluation_forms set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('evaluation_forms_updated_by', n);
      execute 'update inst.evaluations set opened_by = $3 where tenant_id = $1 and opened_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('evaluations_opened_by', n);
      execute 'update inst.evaluations set closed_by = $3 where tenant_id = $1 and closed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('evaluations_closed_by', n);
      execute 'update inst.evaluations set teacher_ids = array_remove(teacher_ids, $2) where tenant_id = $1 and $2 = any (teacher_ids)'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; a := a || jsonb_build_object('evaluations_teacher_ids', n);
      execute 'update inst.evaluation_comments set reviewed_by = $3 where tenant_id = $1 and reviewed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('evaluation_comments_reviewed_by', n);
      execute 'update inst.report_exports set requested_by = $3 where tenant_id = $1 and requested_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('report_exports_requested_by', n);
    end if;
    -- the learning record store and wellbeing alerts (060_lrs_wellbeing.sql): the statements about the learner (sent or
    -- waiting) and the alerts about them, with their history, go; the person's name on the configuration, rules, alerts and
    -- reviews that stay is anonymised
    if to_regclass('inst.wellbeing_alerts') is not null then
      execute 'delete from inst.lrs_statements where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('lrs_statements', n);
      execute 'delete from inst.wellbeing_reviews where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('wellbeing_reviews', n);
      execute 'delete from inst.wellbeing_alerts where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('wellbeing_alerts', n);
      execute 'update inst.lrs_configs set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('lrs_configs_created_by', n);
      execute 'update inst.lrs_configs set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('lrs_configs_updated_by', n);
      execute 'update inst.wellbeing_rules set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('wellbeing_rules_set_by', n);
      execute 'update inst.wellbeing_alerts set raised_by = $3 where tenant_id = $1 and raised_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('wellbeing_alerts_raised_by', n);
      execute 'update inst.wellbeing_alerts set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('wellbeing_alerts_updated_by', n);
      execute 'update inst.wellbeing_reviews set reviewed_by = $3 where tenant_id = $1 and reviewed_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('wellbeing_reviews_reviewed_by', n);
    end if;
    -- graduation rules, scenarios and transcripts (064_graduation.sql): the person's what-if scenarios go; a transcript
    -- issued to them keeps its place in the status list, revoked (reason withdrawn) and emptied of everything about them
    -- (its snapshot), so no copy stays valid and the place is never given again (phase-5 review S1-09); their name on the
    -- rules, versions, scenarios and transcripts they wrote or revoked stays, anonymised
    if to_regclass('inst.transcripts') is not null then
      execute 'delete from inst.what_if_scenarios where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('what_if_scenarios', n);
      execute 'update inst.transcripts set person_id = $3, snapshot = ''{}''::jsonb, revoked_at = coalesce(revoked_at, $4), '
           || 'revoked_by = coalesce(revoked_by, $3), revoke_reason = coalesce(revoke_reason, ''withdrawn''), revoke_note = '''' '
           || 'where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id, v_anon, p_at;
      get diagnostics n = row_count; a := a || jsonb_build_object('transcripts_holder', n);
      execute 'update inst.transcripts set revoked_by = $3 where tenant_id = $1 and revoked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('transcripts_revoked_by', n);
      execute 'update inst.what_if_scenarios set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('what_if_scenarios_updated_by', n);
      execute 'update inst.transcripts set issued_by = $3 where tenant_id = $1 and issued_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('transcripts_issued_by', n);
      execute 'update inst.grad_rules set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('grad_rules_updated_by', n);
      execute 'update inst.grad_rule_versions set published_by = $3 where tenant_id = $1 and published_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('grad_rule_versions_published_by', n);
    end if;
    -- credentials (066_credentials.sql): the person's wallet offers and awards go; a credential issued to them keeps its
    -- place in the status list, revoked (reason withdrawn) and emptied of everything about them (name, documents), so no
    -- copy in a wallet stays valid and the place is never given again; their name on what they defined, issued, revoked or
    -- decided stays, anonymised
    if to_regclass('inst.credentials') is not null then
      execute 'delete from inst.credential_offers where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('credential_offers', n);
      execute 'delete from inst.credential_awards where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('credential_awards', n);
      execute 'update inst.credentials set person_id = $3, holder_name = '''', vc = ''{}''::jsonb, jwt = '''', edc = null, words = null, '
           || 'revoked_at = coalesce(revoked_at, $4), revoked_by = coalesce(revoked_by, $3), revoke_reason = coalesce(revoke_reason, ''withdrawn''), '
           || 'revoke_note = '''' where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id, v_anon, p_at;
      get diagnostics n = row_count; a := a || jsonb_build_object('credentials_holder', n);
      execute 'update inst.credentials set issued_by = $3 where tenant_id = $1 and issued_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('credentials_issued_by', n);
      execute 'update inst.credentials set revoked_by = $3 where tenant_id = $1 and revoked_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('credentials_revoked_by', n);
      execute 'update inst.micro_credentials set updated_by = $3 where tenant_id = $1 and updated_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('micro_credentials_updated_by', n);
      execute 'update inst.credential_awards set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('credential_awards_created_by', n);
      execute 'update inst.credential_awards set decided_by = $3 where tenant_id = $1 and decided_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('credential_awards_decided_by', n);
      execute 'update inst.credential_offers set created_by = $3 where tenant_id = $1 and created_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('credential_offers_created_by', n);
    end if;
    -- tutoring (019–021): the person's clients, as a learner or as a tutor. A client with money on record (ledger entries
    -- or packages, 020) stays as tax law requires, anonymised: its name and the person's id go, with its notes, reports
    -- and the bookings no entry charges; the ledger, the packages and the charged bookings wait for the retention
    -- category tutor_ledger (the sweep). Any other client goes with everything (the foreign keys' cascade). Their
    -- availability goes; who booked or cancelled someone else's lesson, or is the guardian who pays, stays, anonymised
    if to_regclass('inst.tutor_clients') is not null then
      if to_regclass('inst.tutor_ledger') is not null then
        execute 'select coalesce(array_agg(c.id), ''{}'') from inst.tutor_clients c
                  where c.tenant_id = $1 and (c.learner_id = $2 or c.tutor_id = $2)
                    and (exists (select 1 from inst.tutor_ledger l where l.client_id = c.id)
                         or exists (select 1 from inst.tutor_packages p where p.client_id = c.id))'
          into v_kept using r.tenant_id, r.subject_id;
      end if;
      if to_regclass('inst.tutor_reports') is not null then
        execute 'delete from inst.tutor_reports p using inst.tutor_clients c
                  where c.id = p.client_id and c.tenant_id = $1 and (c.learner_id = $2 or c.tutor_id = $2)'
          using r.tenant_id, r.subject_id;
        get diagnostics n = row_count; e := e || jsonb_build_object('tutor_reports', n);
      end if;
      execute 'delete from inst.tutor_client_notes x using inst.tutor_clients c
                where c.id = x.client_id and c.tenant_id = $1 and (c.learner_id = $2 or c.tutor_id = $2)'
        using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tutor_client_notes', n);
      if cardinality(v_kept) > 0 then
        execute 'delete from inst.tutor_bookings b
                  where b.client_id = any ($1) and not exists (select 1 from inst.tutor_ledger l where l.booking_id = b.id)'
          using v_kept;
        get diagnostics n = row_count; e := e || jsonb_build_object('tutor_bookings', n);
        execute 'update inst.tutor_bookings
                    set learner_id = case when learner_id = $2 then $3 else learner_id end,
                        tutor_id = case when tutor_id = $2 then $3 else tutor_id end
                  where client_id = any ($1)' using v_kept, r.subject_id, v_anon;
        get diagnostics n = row_count; a := a || jsonb_build_object('tutor_bookings_kept', n);
        -- the free text of an entry goes (it may name the payer); a provider's reference stays only as the vendor's
        -- opaque id (no spaces: never a sentence), which the tax records need to match a payment (S2-12)
        execute 'update inst.tutor_ledger
                    set learner_id = case when learner_id = $2 then $3 else learner_id end,
                        tutor_id = case when tutor_id = $2 then $3 else tutor_id end,
                        recorded_by = case when recorded_by = $2 then $3 else recorded_by end,
                        description = '''',
                        provider_ref = case when provider_ref ~ ''^[A-Za-z0-9_.:-]{1,200}$'' then provider_ref end
                  where client_id = any ($1)' using v_kept, r.subject_id, v_anon;
        get diagnostics n = row_count; a := a || jsonb_build_object('tutor_ledger', n);
        execute 'update inst.tutor_packages
                    set learner_id = case when learner_id = $2 then $3 else learner_id end,
                        tutor_id = case when tutor_id = $2 then $3 else tutor_id end
                  where client_id = any ($1)' using v_kept, r.subject_id, v_anon;
        get diagnostics n = row_count; a := a || jsonb_build_object('tutor_packages', n);
        execute 'update inst.tutor_clients
                    set name = ''erased'',
                        learner_id = case when learner_id = $2 then $3 else learner_id end,
                        tutor_id = case when tutor_id = $2 then $3 else tutor_id end
                  where id = any ($1)' using v_kept, r.subject_id, v_anon;
        get diagnostics n = row_count; a := a || jsonb_build_object('tutor_clients', n);
        k := k || 'tutor_ledger: an erased client''s charges, payments, refunds and packages are kept, anonymised, as tax law requires (retention category tutor_ledger)'::text;
      end if;
      execute 'delete from inst.tutor_clients where tenant_id = $1 and (learner_id = $2 or tutor_id = $2)' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tutor_clients', n);
      execute 'update inst.tutor_clients set guardian_id = $3 where tenant_id = $1 and guardian_id = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('tutor_clients_guardian_id', n);
      execute 'delete from inst.tutor_availability where tenant_id = $1 and tutor_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('tutor_availability', n);
      execute 'update inst.tutor_bookings set booked_by = $3 where tenant_id = $1 and booked_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('tutor_bookings_booked_by', n);
      execute 'update inst.tutor_bookings set cancelled_by = $3 where tenant_id = $1 and cancelled_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('tutor_bookings_cancelled_by', n);
    end if;
    -- submissions (014_submissions.sql): the person's own go, with their parts (whose files wait for the worker)
    if to_regclass('inst.submissions') is not null then
      execute 'delete from inst.submission_parts where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('submission_parts', n);
      execute 'delete from inst.submissions where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('submissions', n);
    end if;
    -- feedback (015_feedback.sql): the learner's grades and comments went with their submissions; what the person gave
    -- stays with the class, anonymised
    if to_regclass('inst.submission_grades') is not null then
      execute 'update inst.submission_grades set graded_by = $3 where tenant_id = $1 and graded_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('submission_grades_graded_by', n);
      execute 'update inst.submission_comments set made_by = $3 where tenant_id = $1 and made_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('submission_comments_made_by', n);
      execute 'update inst.assignment_rubrics set set_by = $3 where tenant_id = $1 and set_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('assignment_rubrics_set_by', n);
    end if;
    -- asking for work again (014_submissions.sql, docs/adr/038): who asked stays, anonymised
    if to_regclass('inst.submission_versions') is not null then
      execute 'update inst.submission_versions set reopened_by = $3 where tenant_id = $1 and reopened_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('submission_versions_reopened_by', n);
    end if;
    -- assignments (013_assignments.sql): the person's own variants and extensions go; what they made or set for others
    -- stays for the class, anonymised; an assignment that named them names the erased id instead
    if to_regclass('inst.assignments') is not null then
      execute 'delete from inst.assignment_variants where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('assignment_variants', n);
      execute 'delete from inst.assignment_extensions where tenant_id = $1 and learner_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('assignment_extensions', n);
      execute 'update inst.assignments set learners = array_replace(learners, $2, $3) where tenant_id = $1 and $2 = any (learners)'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('assignments_learners', n);
      execute 'update inst.assignments set created_by = $3 where tenant_id = $1 and created_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('assignments_created_by', n);
      -- who approved an agent's draft (018_ai_draft.sql) stays as evidence of human oversight, anonymised
      if to_regclass('inst.assignments') is not null and exists (select 1 from information_schema.columns
           where table_schema = 'inst' and table_name = 'assignments' and column_name = 'approved_by') then
        execute 'update inst.assignments set approved_by = $3 where tenant_id = $1 and approved_by = $2'
          using r.tenant_id, r.subject_id, v_anon;
        get diagnostics n = row_count; a := a || jsonb_build_object('assignments_approved_by', n);
      end if;
      execute 'update inst.assignment_variants set set_by = $3 where tenant_id = $1 and set_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('assignment_variants_set_by', n);
      execute 'update inst.assignment_extensions set granted_by = $3 where tenant_id = $1 and granted_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('assignment_extensions_granted_by', n);
    end if;
    -- the enrolment context (007_enrolment.sql); a database without it has nothing to erase there
    if to_regclass('inst.enrolments') is not null then
      execute 'delete from inst.enrolments where tenant_id = $1 and person_id = $2' using r.tenant_id, r.subject_id;
      get diagnostics n = row_count; e := e || jsonb_build_object('enrolments', n);
      execute 'update inst.invitations set created_by = $3 where tenant_id = $1 and created_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('invitations_created_by', n);
      execute 'update inst.invitations set revoked_by = $3 where tenant_id = $1 and revoked_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('invitations_revoked_by', n);
    end if;
    -- the classes (008_classroom.sql): what the person made in them stays for the class, anonymised
    if to_regclass('inst.class_spaces') is not null then
      execute 'update inst.class_spaces set created_by = $3 where tenant_id = $1 and created_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_spaces_created_by', n);
      execute 'update inst.class_posts set author_id = $3 where tenant_id = $1 and author_id = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_posts_author', n);
      execute 'update inst.class_roadmaps set attached_by = $3 where tenant_id = $1 and attached_by = $2'
        using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('class_roadmaps_attached_by', n);
      k := k || 'class_posts: a class keeps its stream and material, anonymised (the other members still learn from it)'::text;
    end if;
  elsif p_context = 'audit' then
    k := k || 'audit_log: kept as the law requires (AI Act art. 19, 26(6); GDPR art. 17(3)(b), (e)), ids only'::text;
  else
    raise exception 'unknown erasure context %', p_context;
  end if;
  insert into inst.erasure_steps (request_id, tenant_id, requested_by, context, erased, anonymised, retained, at_ms)
    values (p_request, r.tenant_id, r.requested_by, p_context, e, a, k, p_at);
  return jsonb_build_object('erased', e, 'anonymised', a, 'retained', to_jsonb(k));
end $$;
revoke all on function inst.erase_step(text, text, bigint) from public;

-- the end of an erasure: done once every context has its step (true), else nothing changes (false). The receipt then
-- names the person no more (the subject, and whoever asked when it was the person themselves, become the request's
-- erased id), so it cannot be joined to the anonymised proof
create or replace function inst.erasure_finish(p_request text, p_at bigint) returns boolean
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_anon text := 'erased:' || p_request;
begin
  -- every context of ERASURE_CONTEXTS (src/contracts/retention.ts) has its step
  if (select count(*) from inst.erasure_steps where request_id = p_request) < 6 then return false; end if;
  update inst.erasure_steps s set requested_by = v_anon
    from inst.erasure_requests r
   where s.request_id = p_request and r.id = p_request and r.requested_by = r.subject_id
     and r.requested_by = inst.current_person() and r.status in ('requested', 'running');
  update inst.erasure_requests
     set status = 'done', finished_at = p_at, subject_id = v_anon,
         requested_by = case when requested_by = subject_id then v_anon else requested_by end
   where id = p_request and requested_by = inst.current_person() and status in ('requested', 'running');
  return found;
end $$;
revoke all on function inst.erasure_finish(text, bigint) from public;

-- the retention sweep: rows older than their tenant's period (RETENTION_CATEGORIES in src/contracts/retention.ts give
-- the defaults; the audit log is not swept here, its chain is trimmed with an archived head, a later task)
-- p_limit: at most this many rows per category in one call (phase-2 review S1-27: the worker calls again, each call its own
-- short transaction, until a category has fewer left); null: all of them
drop function if exists inst.retention_sweep(bigint);
create or replace function inst.retention_sweep(p_now bigint, p_limit integer default null) returns jsonb
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  out jsonb := '{}';
  n   bigint;
  m   bigint;
begin
  -- never later than the database's own clock: a caller's clock running ahead cannot shorten a period
  p_now := least(p_now, (extract(epoch from clock_timestamp()) * 1000)::bigint);
  delete from inst.oversight_items d where d.ctid in (
    select o.ctid from inst.oversight_items o
     where o.status in ('rejected', 'used')
     and extract(epoch from coalesce(o.decided_at, o.created_at)) * 1000 <
         p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                               where p.tenant_id = o.tenant_id and p.category = 'oversight_items'), 730)
     limit p_limit);
  get diagnostics n = row_count; out := out || jsonb_build_object('oversight_items', n);
  delete from inst.consents d where d.ctid in (
    select c.ctid from inst.consents c
     where c.status = 'withdrawn'
     and c.withdrawn_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                where p.tenant_id = c.tenant_id and p.category = 'withdrawn_consents'), 1825)
     limit p_limit);
  get diagnostics n = row_count; out := out || jsonb_build_object('withdrawn_consents', n);
  delete from inst.guardian_requests d where d.ctid in (
    select g.ctid from inst.guardian_requests g
     where g.requested_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                               where p.tenant_id = g.tenant_id and p.category = 'guardian_requests'), 365)
     limit p_limit);
  get diagnostics n = row_count; out := out || jsonb_build_object('guardian_requests', n);
  delete from inst.erasure_requests d where d.ctid in (
    select x.ctid from inst.erasure_requests x
     where x.status = 'done'
     and x.finished_at < p_now - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                              where p.tenant_id = x.tenant_id and p.category = 'erasure_receipts'), 3650)
     limit p_limit);
  get diagnostics n = row_count; out := out || jsonb_build_object('erasure_receipts', n);
  -- the events a share contract let through (009_share.sql), once the contract has ended for long enough: ended by
  -- someone, its time over or its enrolment ended, whichever came first
  if to_regclass('inst.shared_events') is not null then
    execute 'delete from inst.shared_events d where d.ctid in (
              select s.ctid from inst.shared_events s
                join inst.share_contracts c on c.id = s.contract_id
                left join inst.enrolments e on e.id = c.enrolment_id and e.tenant_id = c.tenant_id
              where least(c.ended_at, c.until_ms, e.until_ms) < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                   where p.tenant_id = c.tenant_id and p.category = ''shared_learning''), 365)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('shared_learning', n);
  end if;
  -- notifications (010_notify.sql), once old enough
  if to_regclass('inst.notifications') is not null then
    execute 'delete from inst.notifications d where d.ctid in (
              select x.ctid from inst.notifications x
              where x.created_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''notifications''), 180)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('notifications', n);
  end if;
  -- webhook deliveries (011_webhooks.sql), once old enough
  if to_regclass('inst.webhook_deliveries') is not null then
    execute 'delete from inst.webhook_deliveries d where d.ctid in (
              select x.ctid from inst.webhook_deliveries x
              where x.created_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''webhook_deliveries''), 30)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('webhook_deliveries', n);
  end if;
  -- submissions (014_submissions.sql), once old enough: their parts go with them, and the parts' files wait for the
  -- worker in inst.file_garbage
  if to_regclass('inst.submissions') is not null then
    execute 'delete from inst.submissions d where d.ctid in (
              select x.ctid from inst.submissions x
              where coalesce(x.received_at, x.started_at) < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''submissions''), 730)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('submissions', n);
  end if;
  -- grades (022_gradebook.sql), counted from the day a grade was taken; a correction goes with the grade it replaced
  if to_regclass('inst.grade_entries') is not null then
    execute 'delete from inst.grade_entries d where d.ctid in (
              select x.ctid from inst.grade_entries x
              where x.taken_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                   where p.tenant_id = x.tenant_id and p.category = ''grades''), 3650)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('grades', n);
  end if;
  -- a class's posts (008_classroom.sql), once old enough
  if to_regclass('inst.class_posts') is not null then
    execute 'delete from inst.class_posts d where d.ctid in (
              select x.ctid from inst.class_posts x
              where x.created_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''class_posts''), 730)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('class_posts', n);
  end if;
  -- oral checks (050_workload.sql), counted from the day a check was closed (an open one stays); one of work that
  -- goes went with it already (the foreign key's cascade)
  if to_regclass('inst.oral_checks') is not null then
    execute 'delete from inst.oral_checks d where d.ctid in (
              select x.ctid from inst.oral_checks x
              where x.state in (''done'', ''cancelled'')
                and coalesce(x.recorded_at, x.cancelled_at, x.requested_at) < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''oral_checks''), 365)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('oral_checks', n);
  end if;
  -- wellbeing alerts (060_lrs_wellbeing.sql), with their history, counted from their last change (default 90 days, short:
  -- about minors); the record of the learning record store, what is no longer waiting, from its making (default 30 days)
  if to_regclass('inst.wellbeing_alerts') is not null then
    execute 'delete from inst.wellbeing_alerts d where d.ctid in (
              select x.ctid from inst.wellbeing_alerts x
              where x.updated_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''wellbeing_alerts''), 90)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('wellbeing_alerts', n);
    execute 'delete from inst.lrs_statements d where d.ctid in (
              select x.ctid from inst.lrs_statements x
              where x.status in (''sent'', ''failed'', ''cancelled'')
                and x.created_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''lrs_statements''), 30)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('lrs_statements', n);
  end if;
  -- wallet offers, from their redemption, else their end (default 30 days); the grades sent to learning platforms, sent or
  -- failed, from then (default a year) (phase-5 review S1-19)
  if to_regclass('inst.credential_offers') is not null then
    execute 'delete from inst.credential_offers d where d.ctid in (
              select x.ctid from inst.credential_offers x
              where coalesce(x.issued_at, x.expires_at) < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''wallet_offers''), 30)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('wallet_offers', n);
  end if;
  if to_regclass('inst.lti_scores') is not null then
    execute 'delete from inst.lti_scores d where d.ctid in (
              select x.ctid from inst.lti_scores x
              where x.status in (''sent'', ''failed'')
                and x.updated_at < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                                     where p.tenant_id = x.tenant_id and p.category = ''lti_scores''), 365)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('lti_scores', n);
  end if;
  -- an erased client kept for its money (the erasure's tutoring step), once its newest entry is old enough: it goes
  -- with its ledger, packages and bookings (the foreign keys' cascade)
  if to_regclass('inst.tutor_ledger') is not null then
    execute 'delete from inst.tutor_clients d where d.ctid in (
              select c.ctid from inst.tutor_clients c
              where (c.learner_id like ''erased:%'' or c.tutor_id like ''erased:%'')
                and greatest(c.created_at,
                             coalesce((select max(l.recorded_at) from inst.tutor_ledger l where l.client_id = c.id), 0),
                             coalesce((select max(k.bought_at) from inst.tutor_packages k where k.client_id = c.id), 0))
                    < $1 - 86400000::bigint * coalesce((select days from inst.retention_policies p
                                                         where p.tenant_id = c.tenant_id and p.category = ''tutor_ledger''), 2190)
              limit $2)'
      using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('tutor_ledger', n);
  end if;
  -- phase 4's personal data (phase-4 review S1-08), as inst.retention_sweep_batch (031), dynamic: the tables come later
  -- applications (043) declined or lapsed, one admission cycle after the decision
  if to_regclass('inst.applications') is not null then
    execute 'delete from inst.applications d where d.ctid in (
      select x.ctid from inst.applications x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''applications''
       where x.status in (''declined'', ''lapsed'')
         and coalesce(x.decided_at, x.updated_at) < $3 and coalesce(x.decided_at, x.updated_at) < $1 - 86400000::bigint * coalesce(p.days, 365)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'applications', 365);
    get diagnostics n = row_count; out := out || jsonb_build_object('applications', n);
  end if;
  -- rosters (045): a preview past its week keeps no roster (discarded); a run no longer waiting goes with its changes, and
  -- an entry of the map the source removed goes, once old enough (a person back is added again: the same account)
  if to_regclass('inst.roster_runs') is not null then
    execute 'update inst.roster_runs d set status = ''discarded'', roster = null where d.ctid in (
      select x.ctid from inst.roster_runs x
       where x.status in (''previewed'', ''held'') and x.created_at < $1 - 604800000::bigint limit $2)' using p_now, p_limit;
    get diagnostics n = row_count; m := n;
    execute 'delete from inst.roster_runs d where d.ctid in (
      select x.ctid from inst.roster_runs x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''roster_runs''
       where x.status in (''applied'', ''discarded'', ''failed'')
         and x.created_at < $3 and x.created_at < $1 - 86400000::bigint * coalesce(p.days, 90)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'roster_runs', 90);
    get diagnostics n = row_count; m := m + n;
    execute 'delete from inst.external_ids d where d.ctid in (
      select x.ctid from inst.external_ids x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''roster_runs''
       where x.state = ''removed''
         and x.updated_at < $3 and x.updated_at < $1 - 86400000::bigint * coalesce(p.days, 90)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'roster_runs', 90);
    get diagnostics n = row_count; out := out || jsonb_build_object('roster_runs', m + n);
  end if;
  -- messages (048): a conversation's messages from their sending (a rolling window: ADR 082); an announcement sent,
  -- cancelled or failed (with its recipients) from its last change; a conversation from its last message
  if to_regclass('inst.conversation_messages') is not null then
    execute 'delete from inst.conversation_messages d where d.ctid in (
      select x.ctid from inst.conversation_messages x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''messages''
       where x.created_at < $3 and x.created_at < $1 - 86400000::bigint * coalesce(p.days, 730)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'messages', 730);
    get diagnostics n = row_count; m := n;
    execute 'delete from inst.announcements d where d.ctid in (
      select x.ctid from inst.announcements x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''messages''
       where x.status in (''published'', ''cancelled'', ''failed'')
         and x.updated_at < $3 and x.updated_at < $1 - 86400000::bigint * coalesce(p.days, 730)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'messages', 730);
    get diagnostics n = row_count; m := m + n;
    -- a conversation whose last message is past the period goes, with its reads (phase-4 review S1-R2-08): no record of
    -- who wrote with whom outlives what they wrote
    execute 'delete from inst.conversations d where d.ctid in (
      select x.ctid from inst.conversations x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''messages''
       where x.last_message_at < $3 and x.last_message_at < $1 - 86400000::bigint * coalesce(p.days, 730)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'messages', 730);
    get diagnostics n = row_count; out := out || jsonb_build_object('messages', m + n);
  end if;
  -- attendance (047): marks from their lesson, excuses from their last day
  if to_regclass('inst.attendance_records') is not null then
    execute 'delete from inst.attendance_records d where d.ctid in (
      select x.ctid from inst.attendance_records x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''attendance''
       where x.lesson_at < $3 and x.lesson_at < $1 - 86400000::bigint * coalesce(p.days, 1825)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'attendance', 1825);
    get diagnostics n = row_count; m := n;
    execute 'delete from inst.absence_excuses d where d.ctid in (
      select x.ctid from inst.absence_excuses x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''attendance''
       where x.to_at < $3 and x.to_at < $1 - 86400000::bigint * coalesce(p.days, 1825)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'attendance', 1825);
    get diagnostics n = row_count; out := out || jsonb_build_object('attendance', m + n);
  end if;
  -- a live session's answers (047), from their answering
  if to_regclass('inst.live_answers') is not null then
    execute 'delete from inst.live_answers d where d.ctid in (
      select x.ctid from inst.live_answers x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''live_answers''
       where x.answered_at < $3 and x.answered_at < $1 - 86400000::bigint * coalesce(p.days, 365)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'live_answers', 365);
    get diagnostics n = row_count; out := out || jsonb_build_object('live_answers', n);
  end if;
  -- office-hours bookings (052), from their end
  if to_regclass('inst.office_bookings') is not null then
    execute 'delete from inst.office_bookings d where d.ctid in (
      select x.ctid from inst.office_bookings x
         left join inst.retention_policies p on p.tenant_id = x.tenant_id and p.category = ''office_bookings''
       where x.ends_at < $3 and x.ends_at < $1 - 86400000::bigint * coalesce(p.days, 365)
       limit $2)' using p_now, p_limit, inst.retention_floor(p_now, 'office_bookings', 365);
    get diagnostics n = row_count; out := out || jsonb_build_object('office_bookings', n);
  end if;
  -- a child's sign-in card (045) whose membership ended 30 days ago or is gone: it signs nobody in any more
  if to_regclass('inst.child_credentials') is not null then
    execute 'delete from inst.child_credentials d where d.ctid in (
      select x.ctid from inst.child_credentials x
       where not exists (select 1 from inst.memberships m
                          where m.tenant_id = x.tenant_id and m.person_id = x.person_id
                            and (m.status <> ''ended'' or m.updated_at >= to_timestamp(($1 - 30::bigint * 86400000) / 1000.0)))
       limit $2)' using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('ended_cards', n);
  end if;
  -- one client's count of wrong tries on a child's sign-in (045, phase-4 review S1-19), once its window and its pause are over
  if to_regclass('inst.child_sign_in_clients') is not null then
    execute 'delete from inst.child_sign_in_clients d where d.ctid in (
      select x.ctid from inst.child_sign_in_clients x
       where greatest(x.window_start + 600000, coalesce(x.paused_until, 0)) < $1
       limit $2)' using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('sign_in_clients', n);
  end if;
  -- the tenant's roster suppression list (045): a key no source met for its lifetime (phase-4 review S1-R2-06)
  if to_regclass('inst.roster_suppressions') is not null then
    execute 'delete from inst.roster_suppressions d where d.ctid in (
      select x.ctid from inst.roster_suppressions x where x.expires_at <= $1 limit $2)' using p_now, p_limit;
    get diagnostics n = row_count; out := out || jsonb_build_object('roster_suppressions', n);
  end if;
  return out;
end $$;
revoke all on function inst.retention_sweep(bigint, integer) from public;

alter table inst.retention_policies enable row level security;
alter table inst.erasure_requests enable row level security;
alter table inst.erasure_steps enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.retention_policies to noema_app';
    execute 'revoke update on inst.retention_policies from noema_app';
    execute 'grant update (days, set_by, set_at) on inst.retention_policies to noema_app';
    execute 'grant select, insert on inst.erasure_requests to noema_app';
    execute 'grant select on inst.erasure_steps to noema_app';
    execute 'grant execute on function inst.is_active_owner(text, text), inst.export_subject(text, text), inst.erase_step(text, text, bigint), inst.erasure_finish(text, bigint), inst.retention_sweep(bigint, integer) to noema_app';
  end if;
  -- the worker's queue for the erasure saga (pgmq.create needs the owner: created here, not by the worker)
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    perform pgmq.create('compliance_erasure');
  end if;
end $$;
