-- noema-api: the upgrade from release v2.0.0 (phase-3 review S1R3-01, S2-3-04; docs/adr/014 §Migrations). Round 2 of the
-- phase-3 review changed 006_retention.sql, 008_classroom.sql, 018_ai_draft.sql, 033_lesson_plans.sql and
-- 034_teacher_dev.sql in place after v2.0.0 had shipped them, and production and staging never run an applied file again.
-- This file brings a database built from v2.0.0's files plus 036 to 041 to the same functions, triggers and grants as a
-- fresh build from today's files: it redefines, word for word as those files have them now (and so as a fresh build has
-- them), inst.erase_step (006: the erasure of the feature switches of 039 instead of the dropped inst.tdev_switches, and
-- the free text of pedagogy corrections), inst.class_write_allowed (008: writers take the lock shared, S1R2-06),
-- inst.ai_review_rejected with its four arguments and its grant, inst.assignment_ai_draft and
-- inst.assignment_ai_draft_settle (018: a manager's rejection stops publishing; only the maker's item settles, S1R2-02),
-- and inst.lesson_plan_ai_settle with its trigger (033: publishing or discarding settles the maker's items only, at the
-- database's time). 034's table inst.tdev_switches is dropped by 039, its rows moved; 033's column ai_rejected is added
-- by 038; 033's guard and inst.plan_review_operations() are 041's (036 makes the latter early for 038). Tables, columns,
-- indexes, constraints and policies need nothing more (090_policies.sql, run last, is generated).
-- The rule (docs/adr/014): a migration that a release shipped is never edited; a change goes into a new file with a higher
-- number, which redefines what it changes with `create or replace`. The newest file that defines a thing wins: these
-- definitions are final here, so an older file (006, 008, 018, 033) is never run again alone, only every file in order.
-- tests/rls_isolation.py builds a database from the newest release tag's files, applies the newer files, and compares its
-- schema with a fresh build. Runs after 041 and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 041.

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
    -- the tenant's feature switches (039_feature_switches.sql): a switch the person set stays, anonymised
    if to_regclass('inst.feature_switches') is not null then
      execute 'update inst.feature_switches set set_by = $3 where tenant_id = $1 and set_by = $2' using r.tenant_id, r.subject_id, v_anon;
      get diagnostics n = row_count; a := a || jsonb_build_object('feature_switches_set_by', n);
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

-- may the person write in the tenant's classes now? Not while their erasure is requested or running: it takes the lock
-- erase_step takes for its enrolment and identity steps (006), so a write either commits before the step (and is
-- anonymised by it) or sees the request. Call it in the writing transaction, before the write. Writers take the lock
-- shared: they never wait for each other, only for an erasure step or a membership change, which take it exclusive
-- (006, 007, 031), so an erasure still waits for every open write and blocks new ones (phase-3 review S1R2-06)
create or replace function inst.class_write_allowed(p_tenant text) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('inst.memberships:' || p_tenant, 0));
  return inst.current_person() is not null and not exists (
    select 1 from inst.erasure_requests x where x.tenant_id = p_tenant and x.subject_id = inst.current_person()
       and x.status in ('requested', 'running'));
end $$;
revoke all on function inst.class_write_allowed(text) from public;


-- whether a manager rejected the review item of this draft (owner's rights: the item may be another person's to read;
-- only a yes or no about the draft's own ref is told, to a member of the tenant). Only the item its maker's drafting call
-- left counts: one another member wrote naming the same ref decides nothing (phase-3 review S1R2-02, S1R2-13)
drop function if exists inst.ai_review_rejected(text, text, text);
create or replace function inst.ai_review_rejected(p_tenant text, p_operation text, p_ref text, p_maker text) returns boolean
  language sql stable security definer set search_path = inst, pg_temp as $$
  select inst.person_holds(p_tenant) and exists (select 1 from inst.oversight_items o
                  where o.tenant_id = p_tenant and o.kind = 'review' and o.operation = p_operation
                    and o.result_ref = p_ref and o.requested_by = p_maker and o.status = 'rejected');
$$;
revoke all on function inst.ai_review_rejected(text, text, text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.ai_review_rejected(text, text, text, text) to noema_app';
  end if;
end $$;

-- an assignment drafted by an agent: made with no approval; the draft's ref never changes; publishing it names the
-- person who publishes it, and one whose review item a manager rejected is not published
create or replace function inst.assignment_ai_draft() returns trigger
  language plpgsql set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.approved_by := null;
    new.approved_at := null;
    return new;
  end if;
  -- the owner (erasure, 006_retention.sql) may anonymise who approved it
  if current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'inst.assignments'::regclass) then
    return new;
  end if;
  if new.ai_draft_ref is distinct from old.ai_draft_ref then
    raise exception 'an assignment''s draft ref does not change' using errcode = '23514';
  end if;
  if old.status = 'draft' and new.status = 'published' and new.ai_draft_ref is not null then
    if inst.ai_review_rejected(new.tenant_id, 'assign.draft_from_lesson', new.ai_draft_ref, new.created_by) then
      raise exception 'a manager rejected this AI draft: it is not published' using errcode = '23514', constraint = 'ai_draft_rejected';
    end if;
    new.approved_by := inst.current_person();
    new.approved_at := new.published_at;
  else
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  return new;
end $$;
drop trigger if exists assignment_ai_draft on inst.assignments;
create trigger assignment_ai_draft before insert or update on inst.assignments
  for each row execute function inst.assignment_ai_draft();

-- the review item of the drafting call is settled by the approval (owner's rights: the queue's rows are the managers'
-- to decide otherwise; this settles only the item that names this very draft)
create or replace function inst.assignment_ai_draft_settle() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items
     set status = 'approved', decided_by = new.approved_by, decided_at = clock_timestamp()
   where id = (select o.id from inst.oversight_items o
                where o.tenant_id = new.tenant_id and o.kind = 'review' and o.operation = 'assign.draft_from_lesson'
                  and o.status = 'pending' and o.result_ref = new.ai_draft_ref and o.requested_by = new.created_by
                order by o.created_at limit 1);
  return null;
end $$;
revoke all on function inst.assignment_ai_draft_settle() from public;
drop trigger if exists assignment_ai_draft_settle on inst.assignments;
create trigger assignment_ai_draft_settle after update of status on inst.assignments
  for each row when (old.status = 'draft' and new.status = 'published' and new.ai_draft_ref is not null and new.approved_by is not null)
  execute function inst.assignment_ai_draft_settle();

-- publishing an AI draft is the person's approval, discarding it their rejection: either settles the review items the
-- agent's calls for its maker left under the draft's own ref, those only (owner's rights: the item may be another
-- person's to read; one another member wrote naming the ref decides nothing: S1R2-02)
create or replace function inst.lesson_plan_ai_settle() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  update inst.oversight_items o
     set status = case when new.status = 'published' then 'approved' else 'rejected' end,
         decided_by = inst.current_person(), decided_at = clock_timestamp()
   where o.tenant_id = new.tenant_id and o.kind = 'review' and o.operation = any (inst.plan_review_operations())
     and o.status = 'pending' and o.result_ref = new.ai_ref and o.requested_by = new.made_by;
  return null;
end $$;
revoke all on function inst.lesson_plan_ai_settle() from public;
drop trigger if exists lesson_plan_ai_settle on inst.lesson_plans;
create trigger lesson_plan_ai_settle after update of status on inst.lesson_plans
  for each row when (old.status = 'draft' and new.status in ('published', 'discarded') and new.ai_ref is not null)
  execute function inst.lesson_plan_ai_settle();
