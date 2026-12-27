/// <reference types="node" />
/**
 * The TenancyStore contract on a real PostgreSQL, as the API's own role (noema_app), so row-level security applies.
 * Runs when NOEMA_TEST_DATABASE_URL names a database that has cloud/sql/institutions/002_tenancy.sql (tests/rls_isolation.py
 * starts one and runs this file); skipped otherwise.
 */
import { after, test } from 'node:test';
import { pgClient } from './client.ts';
import { pgTenancyTx } from './tenancy.ts';
import { tenancyContract } from '../../ports/contract/tenancy.contract.ts';
import { accessContract } from '../../ports/contract/access.contract.ts';
import { auditAnchorContract, auditContract } from '../../ports/contract/audit.contract.ts';
import { pgAuditAnchors } from './audit.ts';
import { consentContract } from '../../ports/contract/consent.contract.ts';
import { retentionContract } from '../../ports/contract/retention.contract.ts';
import { enrolmentContract } from '../../ports/contract/enrolment.contract.ts';
import { programmesContract } from '../../ports/contract/programmes.contract.ts';
import { graduationContract } from '../../ports/contract/graduation.contract.ts';
import { credentialsContract } from '../../ports/contract/credentials.contract.ts';
import { pgMicroSweepDue } from './credentials.ts';
import { classroomContract } from '../../ports/contract/classroom.contract.ts';
import { shareContract } from '../../ports/contract/share.contract.ts';
import { notifyContract } from '../../ports/contract/notify.contract.ts';
import { webhooksContract } from '../../ports/contract/webhooks.contract.ts';
import { assignmentsContract } from '../../ports/contract/assignments.contract.ts';
import { submissionsContract } from '../../ports/contract/submissions.contract.ts';
import { feedbackContract } from '../../ports/contract/feedback.contract.ts';
import { peerContract } from '../../ports/contract/peer.contract.ts';
import { tutoringContract } from '../../ports/contract/tutoring.contract.ts';
import { orgContract } from '../../ports/contract/org.contract.ts';
import { pedagogyRuntimeContract } from '../../ports/contract/pedagogy-runtime.contract.ts';
import { ledgerContract } from '../../ports/contract/ledger.contract.ts';
import { gradebookContract } from '../../ports/contract/gradebook.contract.ts';
import { pendingContract } from '../../ports/contract/pending.contract.ts';
import { insightContract } from '../../ports/contract/insight.contract.ts';
import { planningContract } from '../../ports/contract/planning.contract.ts';
import { trainingContract } from '../../ports/contract/tdev.contract.ts';
import { reflectionContract } from '../../ports/contract/tdev-reflection.contract.ts';
import { communityContract } from '../../ports/contract/tdev-community.contract.ts';
import { featuresContract } from '../../ports/contract/features.contract.ts';
import { schoolContract } from '../../ports/contract/school.contract.ts';
import { schoolLibraryContract } from '../../ports/contract/school-library.contract.ts';
import { ssoContract } from '../../ports/contract/sso.contract.ts';
import { calendarContract } from '../../ports/contract/calendar.contract.ts';
import { scheduleContract } from '../../ports/contract/schedule.contract.ts';
import { lessonsContract } from '../../ports/contract/lessons.contract.ts';
import { workloadContract } from '../../ports/contract/workload.contract.ts';
import { messagingContract } from '../../ports/contract/messaging.contract.ts';
import { examsContract } from '../../ports/contract/exams.contract.ts';
import { markingContract } from '../../ports/contract/marking.contract.ts';
import { examDiagnosisContract } from '../../ports/contract/exam-diagnosis.contract.ts';
import { examFinalResults } from '../exam-results/final-results.ts';
import { pgDueAnnouncements } from './messaging.ts';
import { officeContract } from '../../ports/contract/office.contract.ts';
import { gradesContract } from '../../ports/contract/grades.contract.ts';
import { ltiContract } from '../../ports/contract/lti.contract.ts';
import { pgLtiRosterDue, pgLtiScoreQueue } from './lti.ts';
import { schoolReportsContract } from '../../ports/contract/school-reports.contract.ts';
import { lrsContract } from '../../ports/contract/lrs.contract.ts';
import { wellbeingContract } from '../../ports/contract/wellbeing.contract.ts';
import { pgLrsQueue } from './lrs.ts';
import { pgOfficeReminders } from './office.ts';
import { programmeContract } from '../../ports/contract/programme.contract.ts';
import { pgProgrammeWork } from './programme.ts';
import { qualityContract } from '../../ports/contract/quality.contract.ts';
import { pgItemStatsWork } from './quality.ts';
import { tutorReportsContract } from '../../ports/contract/tutor-reports.contract.ts';

const url = process.env['NOEMA_TEST_DATABASE_URL'];
if (!url) {
  test('TenancyStore and AccessStore contracts: postgres (skipped: no NOEMA_TEST_DATABASE_URL)', { skip: true }, () => undefined);
} else {
  const db = pgClient(url, { application: 'noema-test' });
  after(() => db.end());
  // each test starts from empty tables (emptied by the database's owner: the API's role may not)
  const fresh = async () => {
    const admin = pgClient(process.env['NOEMA_TEST_ADMIN_URL'] ?? url, { application: 'noema-test-admin' });
    await admin.query(
      'truncate inst.credential_offers, inst.credential_awards, inst.credentials, inst.micro_credentials, inst.transcripts, inst.what_if_scenarios, inst.grad_rule_versions, inst.grad_rules, inst.tdev_group_members, inst.tdev_practice_groups, inst.tdev_observations, inst.tdev_badges, inst.tdev_progress_heads, inst.tdev_progress, inst.tdev_studies, inst.tdev_advisor_suggestions, inst.tdev_reflections, inst.report_exports, inst.evaluation_comments, inst.evaluation_answers, inst.evaluation_ledger, inst.evaluations, inst.evaluation_forms, inst.report_snapshots, inst.programme_misconceptions, inst.programme_cells, inst.programme_coverage, inst.programme_runs, inst.wellbeing_reviews, inst.wellbeing_alerts, inst.wellbeing_rules, inst.lrs_statements, inst.lrs_configs, inst.lti_scores, inst.lti_launches, inst.lti_line_items, inst.lti_contexts, inst.lti_users, inst.lti_deployments, inst.lti_platforms, inst.case_links, inst.registration_settings, inst.course_sections, inst.programme_members, inst.programmes, inst.courses, inst.portfolio_comments, inst.portfolio_pieces, inst.normalised_marks, inst.normalisation_runs, inst.progress_reports, inst.warning_reviews, inst.grade_rules, inst.exam_diagnoses, inst.exam_diagnosis_maps, inst.exam_item_flags, inst.exam_item_analyses, inst.exam_appeals, inst.exam_scores, inst.exam_responses, inst.exam_scripts, inst.exam_marking, inst.calendar_feeds, inst.oral_checks, inst.load_overrides, inst.load_limits, inst.exam_marks, inst.exam_sittings, inst.exam_variants, inst.exam_plans, inst.exams, inst.exam_item_versions, inst.exam_items, inst.staff_profile_parts, inst.staff_profiles, inst.office_bookings, inst.office_hours, inst.guardian_links, inst.individual_plans, inst.accommodations, inst.student_records, inst.enrolment_changes, inst.applications, inst.intakes, inst.course_copies, inst.library_versions, inst.library_items, inst.external_ids, inst.roster_changes, inst.roster_runs, inst.roster_sources, inst.child_credentials, inst.class_sign_ins, inst.scim_tokens, inst.sso_domains, inst.sso_connections, inst.meetings, inst.timetables, inst.content_releases, inst.class_syllabi, inst.reservations, inst.resources, inst.branding, inst.calendar_periods, inst.calendars, inst.class_staff, inst.unit_roles, inst.role_definitions, inst.org_unit_paths, inst.org_units, inst.class_predictions, inst.pedagogy_policies, inst.pedagogy_bindings, inst.tdev_simulations, inst.tdev_rehearsals, inst.feature_switches, inst.lesson_plans, inst.outcome_maps, inst.learning_outcomes, inst.outcome_frameworks, inst.org_settings, inst.class_reteach, inst.item_stats, inst.item_stats_scopes, inst.grade_entries, inst.grade_scales, inst.gradebooks, inst.tutor_reports, inst.tutor_ledger, inst.tutor_packages, inst.tutor_bookings, inst.tutor_client_notes, inst.tutor_availability, inst.tutor_clients, inst.peer_reviews, inst.assignment_groups, inst.submission_comments, inst.submission_grades, inst.assignment_rubrics, inst.file_garbage, inst.submission_versions, inst.submission_parts, inst.submissions, inst.assignment_extensions, inst.assignment_variants, inst.assignments, inst.push_subscriptions, inst.webhook_deliveries, inst.webhook_subscriptions, inst.notification_deliveries, inst.notifications, inst.notify_prefs, inst.shared_events, inst.share_contracts, inst.class_roadmaps, inst.class_posts, inst.class_spaces, inst.enrolments, inst.invitations, inst.erasure_steps, inst.erasure_requests, inst.retention_policies, inst.consents, inst.under_age, inst.guardian_requests, inst.dpa_signatures, inst.audit_log, inst.oversight_items, inst.grants, inst.service_principals, inst.relations, inst.person_state, inst.memberships, inst.tenants, inst.outbox cascade',
    );
    await admin.end();
    return pgTenancyTx(db);
  };
  tenancyContract('postgres', fresh);
  accessContract('postgres', fresh);
  auditContract('postgres', fresh);
  consentContract('postgres', fresh);
  retentionContract('postgres', fresh);
  enrolmentContract('postgres', fresh);
  programmesContract('postgres', fresh);
  graduationContract('postgres', fresh);
  credentialsContract('postgres', fresh, () => pgMicroSweepDue(db));
  classroomContract('postgres', fresh);
  shareContract('postgres', fresh);
  notifyContract('postgres', fresh);
  webhooksContract('postgres', fresh);
  assignmentsContract('postgres', fresh);
  submissionsContract('postgres', fresh);
  feedbackContract('postgres', fresh);
  peerContract('postgres', fresh);
  tutoringContract('postgres', fresh);
  orgContract('postgres', fresh);
  pedagogyRuntimeContract('postgres', fresh);
  ledgerContract('postgres', fresh);
  gradebookContract('postgres', fresh);
  pendingContract('postgres', fresh);
  insightContract('postgres', fresh);
  planningContract('postgres', fresh);
  trainingContract('postgres', fresh);
  reflectionContract('postgres', fresh);
  communityContract('postgres', fresh);
  featuresContract('postgres', fresh);
  schoolContract('postgres', fresh);
  schoolLibraryContract('postgres', fresh);
  ssoContract('postgres', fresh);
  calendarContract('postgres', fresh);
  scheduleContract('postgres', fresh);
  lessonsContract('postgres', fresh);
  workloadContract('postgres', fresh);
  examsContract('postgres', fresh);
  markingContract('postgres', fresh);
  examDiagnosisContract('postgres', fresh, examFinalResults);
  messagingContract('postgres', async () => ({ transact: await fresh(), due: pgDueAnnouncements(db) }));
  qualityContract('postgres', async () => ({ transact: await fresh(), work: pgItemStatsWork(db) }));
  programmeContract('postgres', async () => ({ transact: await fresh(), work: pgProgrammeWork(db) }));
  officeContract('postgres', async () => ({ transact: await fresh(), reminders: pgOfficeReminders(db) }));
  gradesContract('postgres', fresh);
  ltiContract(
    'postgres',
    fresh,
    () => pgLtiScoreQueue(db),
    () => pgLtiRosterDue(db),
  );
  schoolReportsContract('postgres', fresh);
  lrsContract('postgres', async () => ({ transact: await fresh(), queue: pgLrsQueue(db) }));
  wellbeingContract('postgres', fresh);
  tutorReportsContract('postgres', fresh);
  auditAnchorContract('postgres', async () => ({ transact: await fresh(), queue: pgAuditAnchors(db) }));
}
