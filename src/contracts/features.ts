/**
 * A tenant's feature switches (docs/adr/016, "Per-tenant feature switches"): one switch per feature of the institutions'
 * area that the plan's rollback asks to switch off per tenant ("feature flag per tenant off: the data stays, the feature
 * is hidden") — teacher development (`tdev`, docs/adr/062), lesson planning with its outcomes and AI drafts (`plan`,
 * docs/adr/060, 061), the pedagogy policy at run time with the teachers' predictions (`pedagogy`, docs/adr/064) and a
 * school's structure — units, roles per unit, the calendar, branding, rooms, class staff (`school`, docs/adr/075, 076) —
 * and applications, the enrolment lifecycle and the student record (`enrolment`, docs/adr/077), and the
 * institution's library with its course templates and course copies (`library`, docs/adr/078), and a
 * school's sign-in and roster — single sign-on, children's cards, roster import and sync (`sso`, docs/adr/079), and
 * a class's schedule — its dated syllabus, publication schedule and timetable (`schedule`, docs/adr/080), and
 * a class at work — its groups, video links, live lessons and attendance (`lessons`, docs/adr/081), and
 * a school's announcements and conversations (`comm`, docs/adr/082), and
 * each person's calendar feed (`calendar`, docs/adr/085), and the homework load across classes (`workload`) and
 * the oral check of authenticity (`oral_checks`, both docs/adr/086), and
 * a school's exams — the item bank, blueprints, variants, accommodations, oral and practical sheets (`exams`, docs/adr/087),
 *   with their marking, blind marking, appeals and item analysis (docs/adr/089), and
 * office hours, their bookings and the staff's public profiles (`office`, docs/adr/088), and
 * the diagnosis after an exam's score is final (`exam_diagnosis`, docs/adr/090; it needs `exams` on too), and
 * early warnings to the staff (`early_warning`), progress reports for families (`progress_reports`), normalisation of
 * grades (`normalisation`) and each learner's portfolio (`portfolio`, all docs/adr/091),
 * LTI 1.3 Advantage — launches from learning platforms, deep linking, grades to them and their rosters (`lti`, docs/adr/092),
 * programmes, courses with their ECTS credits and course registration (`programmes`, docs/adr/093),
 * the school's reports and its staff's workload (`school_reports`), the anonymous course evaluation (`course_evaluation`)
 * and the exports of reports (`report_exports`, all docs/adr/095),
 * the school's learning aggregates for its managers and heads of units (`programme_learning`, docs/adr/096; it needs
 *   `school` on too), and
 * a school's learning record store (`lrs`) and wellbeing alerts to the counsellor (`wellbeing_alerts`, both docs/adr/097), and
 * graduation rules, the degree audit, what-if and transcripts (`graduation`, docs/adr/101, 102; it needs `programmes` on too),
 * certificates, verifiable credentials, micro-credentials and wallet offers (`credentials`, docs/adr/104, 105), and
 * quality-assurance packs of a programme (`qa_exports`, docs/adr/106; it needs `programmes` on too).
 * Each is the setting `<feature>.enabled` of the settings registry (levels platform and tenant, `off_only` from the
 * tenant down). The platform's level is the operator's: a row of `inst.platform_settings` (039; no release needed), else
 * the registry's default for this app version. A manager sets the tenant's level with org.set_feature, kept in
 * `inst.feature_switches` (FeatureSwitchStore, src/ports/features.ts). The platform's off wins over a tenant's on: a
 * feature withdrawn for every tenant (for a legal reason, an incident) stays withdrawn whatever a tenant set (phase-3
 * review S1R2-05).
 */
import { SETTINGS } from './settings/catalog.ts';

export const FEATURES = [
  'tdev',
  'plan',
  'pedagogy',
  'school',
  'enrolment',
  'library',
  'sso',
  'schedule',
  'lessons',
  'comm',
  'calendar',
  'workload',
  'oral_checks',
  'exams',
  'office',
  'exam_diagnosis',
  'early_warning',
  'progress_reports',
  'normalisation',
  'portfolio',
  'lti',
  'programmes',
  'school_reports',
  'course_evaluation',
  'report_exports',
  'programme_learning',
  'lrs',
  'wellbeing_alerts',
  'graduation',
  'credentials',
  'qa_exports',
] as const;
export type FeatureId = (typeof FEATURES)[number];

/**
 * The operations each switch governs: off, each is refused with the reason `switched_off` (phase-3 review S2-R2-13).
 * They follow the plan's features, not the names' prefixes: suggestions from class data are lesson planning's (PD2-PLAN),
 * the teachers' predictions the pedagogy policy's (LX-PED). Not governed: `plan.list_templates` and `plan.check_dimensions`
 * by terms (no tenant), the catalogue itself (`pedagogy.list_axes`, `get_axis`, `get_term`, `search_terms`,
 * corrections) and `plan.add_reteach` (the class picture's). `plan.check_dimensions` by plan is governed by `plan`.
 */
export const FEATURE_OPERATIONS: Readonly<Record<FeatureId, readonly string[]>> = {
  tdev: [
    'tdev.start_rehearsal',
    'tdev.get_rehearsal',
    'tdev.start_simulation',
    'tdev.act',
    'tdev.get_simulation_view',
    'tdev.complete_episode',
    'tdev.submit_diagnosis',
    'tdev.replay',
    'tdev.get_diagnostic_profile',
    'tdev.get_training_suggestions',
    'tdev.record_reflection',
    'tdev.list_taught_lessons',
    'tdev.get_insights',
    'tdev.get_weekly_suggestion',
    // the teacher's progress and community (docs/adr/100)
    'tdev.get_progress',
    'tdev.record_study',
    'tdev.request_observation',
    'tdev.submit_observation',
    'tdev.list_observations',
    'tdev.find_colleagues',
    'tdev.join_practice_group',
    'tdev.leave_practice_group',
    'tdev.list_practice_groups',
  ],
  plan: [
    'plan.define_outcome',
    'plan.import_framework',
    'plan.map_outcome',
    'plan.list_outcomes',
    'plan.list_frameworks',
    'plan.get_outcome_coverage',
    'plan.import_case_framework',
    'plan.create_lesson_plan',
    'plan.update_lesson_plan',
    'plan.get_lesson_plan',
    'plan.list_lesson_plans',
    'plan.set_pedagogy',
    'plan.apply_template',
    'plan.declare_variant',
    'plan.check_dimensions',
    'plan.check_lesson_plan',
    'plan.publish_lesson_plan',
    'plan.discard_draft',
    'plan.archive_lesson_plan',
    'plan.unarchive_lesson_plan',
    'plan.delete_draft',
    'plan.duplicate_lesson_plan',
    'plan.draft_with_ai',
    'plan.get_draft',
    'pedagogy.suggest_from_class_data',
  ],
  pedagogy: [
    'pedagogy.list_bindings',
    'pedagogy.get_coverage',
    'pedagogy.save_binding',
    'pedagogy.publish_policy',
    'pedagogy.preview_plan',
    'pedagogy.explain_decision',
    'plan.record_class_prediction',
    'plan.list_class_predictions',
  ],
  // off, roles given in units no longer count either (iam.explain_access says so); the tree, the calendar and the rooms
  // stay for when it is on again
  school: [
    'org.get_tree',
    'org.get_unit',
    'org.create_unit',
    'org.move_unit',
    'org.archive_unit',
    'iam.define_role',
    'iam.assign_role',
    'iam.revoke_role',
    'org.get_calendar',
    'org.define_calendar',
    'org.open_term',
    'org.close_term',
    'platform.get_branding',
    'platform.set_branding',
    'platform.verify_domain',
    'org.add_resource',
    'org.list_resources',
    'org.find_free_resource',
    'org.list_reservations',
    'org.reserve_resource',
    'org.cancel_reservation',
    'class.add_coteacher',
    'class.add_assistant',
    'class.list_staff',
  ],
  // off, families can no longer apply and nobody changes an enrolment or the record; invitations (E1-INV) still work, and
  // the intakes, applications, history and records stay for when it is on again
  enrolment: [
    'enrol.set_intake',
    'enrol.list_intakes',
    'enrol.submit_application',
    'enrol.list_applications',
    'enrol.decide_application',
    'enrol.promote_from_waitlist',
    'enrol.suspend',
    'enrol.resume',
    'enrol.withdraw',
    'enrol.graduate',
    'enrol.transfer',
    'enrol.change_section',
    'enrol.archive',
    'enrol.get_history',
    'enrol.get_record',
    'enrol.update_record',
    'enrol.set_accommodation',
    'enrol.link_guardian',
  ],
  // off, the library and course copies are hidden; its items, versions and the record of copies stay. What a copy or a
  // use already made (draft plans, assignments, attached Roadmaps) belongs to its class and stays usable
  library: [
    'library.create_item',
    'library.save_version',
    'library.submit_for_approval',
    'library.approve',
    'library.reject',
    'library.publish',
    'library.archive_item',
    'library.search',
    'library.get_item',
    'library.list_reviews',
    'library.use_item',
    'plan.preview_copy',
    'plan.copy_course_to_term',
  ],
  // off, no address is routed to the school's provider (people sign in as before), no child signs in with a card and no
  // source syncs; the connections, cards, sources and the ExternalIdMap stay for when it is on again (docs/adr/079)
  sso: [
    'iam.configure_sso',
    'iam.get_sso_status',
    'iam.test_sso',
    'iam.issue_child_credentials',
    'iam.print_login_cards',
    'iam.reset_child_credential',
    'iam.child_sign_in_page',
    'iam.child_sign_in',
    'integ.connect_roster_source',
    'integ.preview_roster_import',
    'integ.apply_roster_import',
    'integ.readmit_roster_person',
    'integ.get_import_report',
    'integ.get_sync_status',
    'integ.sync_roster',
    'integ.sync_oneroster',
  ],
  // off, nothing is dated, released or timetabled and nothing is read; content held back by a release stays held back
  // (the data stays for when it is on again)
  schedule: [
    'plan.attach_roadmap',
    'plan.get_syllabus',
    'plan.schedule_steps',
    'plan.schedule_release',
    'plan.get_release_schedule',
    'class.set_timetable',
    'class.get_timetable',
    'class.export_ics',
  ],
  // a class at work (docs/adr/081): off, its groups, links, live lessons and attendance stay for when it is on again
  lessons: [
    'class.list_groups',
    'class.auto_group',
    'class.create_group',
    'class.update_group',
    'class.attach_video_link',
    'class.list_video_links',
    'class.remove_video_link',
    'class.start_live',
    'class.get_join_info',
    'class.join_live',
    'class.push_question',
    'class.close_question',
    'class.submit_live_answer',
    'class.get_live_board',
    'class.end_live',
    'class.record_attendance',
    'class.open_check_in',
    'class.get_check_in_code',
    'class.check_in_qr',
    'class.excuse_absence',
    'class.get_attendance',
  ],
  // a school's announcements and conversations (docs/adr/082); off, a scheduled announcement waits (it goes when the
  // switch is on again, if it is still due within its year) and the notifications of TH1-NOT are not governed
  comm: [
    'comm.announce',
    'comm.schedule_announcement',
    'comm.cancel_announcement',
    'comm.list_announcements',
    'comm.get_announcement',
    'comm.send_message',
    'comm.list_conversations',
    'comm.get_conversation',
    'comm.mark_conversation_read',
    'comm.get_messaging_rules',
    'comm.set_messaging_rules',
    'comm.set_guardian_rules',
  ],
  // off, no feed is made, shown or changed and every feed's address answers 404 (the feeds stay, and answer again when
  // it is on)
  calendar: ['integ.connect_calendar', 'integ.get_feed_url', 'integ.disconnect_calendar'],
  // the homework load across a learner's classes (docs/adr/086); off, nothing is weighed and publishing asks for no
  // acknowledgement; the limits, estimates and records stay for when it is on again
  workload: [
    'assign.set_load_limits',
    'assign.clear_load_limits',
    'assign.get_load_limits',
    'assign.set_estimate',
    'assign.check_workload',
    'assign.get_class_load',
    'assign.get_learner_load',
    'assign.get_unit_load',
  ],
  // the short oral check of authenticity (docs/adr/086); off, the checks stay for when it is on again
  oral_checks: [
    'assign.request_oral_check',
    'assign.schedule_oral_check',
    'assign.record_oral_check',
    'assign.cancel_oral_check',
    'assign.list_oral_checks',
    'assign.get_oral_check',
    'assign.get_writing_history',
  ],
  // a school's exams (docs/adr/087): off, nothing is set, drawn, applied or marked and nothing is read; the bank, the
  // exams, their variants, sittings and marks stay for when it is on again (the rooms stay reserved)
  exams: [
    'assess.create',
    'assess.schedule',
    'assess.get',
    'assess.list',
    'assess.get_calendar',
    'assess.add_items',
    'assess.list_items',
    'assess.share_items',
    'assess.define_blueprint',
    'assess.check_blueprint',
    'assess.configure_delivery',
    'assess.generate_variants',
    'assess.preview_variant',
    'assess.compare_variants',
    'assess.get_variant_report',
    'assess.apply_accommodations',
    'assess.get_effective_accommodations',
    'assess.start_oral',
    'assess.mark_criterion',
    'assess.get_oral_sheet',
    // marking, blind marking, appeals and item analysis (S1-MARK, docs/adr/089): the same switch, as they are the same exams
    'assess.assign_markers',
    'assess.record_responses',
    'assess.auto_grade',
    'assess.get_marking_queue',
    'assess.mark',
    'assess.reconcile_marks',
    'assess.finalise_marks',
    'assess.reveal_identities',
    'assess.release_results',
    'assess.get_results',
    'assess.file_appeal',
    'assess.review_appeal',
    'assess.decide_appeal',
    'assess.list_appeals',
    'assess.get_appeal_history',
    'assess.compute_item_analysis',
    'assess.get_item_analysis',
    'assess.list_item_flags',
    'assess.review_item_flag',
  ],
  // office hours, their bookings and the staff's public profiles (docs/adr/088); off, a profile's link shows nothing and
  // no reminder goes, the bookings stay
  office: [
    'comm.publish_office_hours',
    'comm.get_office_hours',
    'comm.find_slots',
    'comm.book_slot',
    'comm.cancel_slot',
    'comm.reschedule_slot',
    'comm.list_bookings',
    'tutor.publish_profile',
    'tutor.get_public_profile',
  ],
  // the diagnosis after an exam's score is final (docs/adr/090): off, no map is set, nothing is diagnosed, approved or
  // read; the maps and diagnoses stay for when it is on again (the exams' own switch governs the exams)
  exam_diagnosis: ['assess.set_diagnosis_map', 'assess.diagnose', 'assess.approve_diagnosis', 'assess.get_diagnosis'],
  // early warnings as suggestions to the staff (docs/adr/091); off, the reviews stay
  early_warning: ['agents.list_warnings', 'agents.acknowledge_warning'],
  // progress reports for families (docs/adr/091); off, sent reports stay where they went, unread here
  progress_reports: [
    'grade.create_progress_report',
    'grade.list_reports',
    'grade.get_report',
    'grade.update_report',
    'grade.draft_report_text',
    'grade.review_report',
    'grade.publish_report',
  ],
  // normalisation of grades (docs/adr/091); off, the gradebook shows raw grades only, the runs stay
  normalisation: ['grade.preview_normalisation', 'grade.apply_normalisation', 'grade.get_normalisation', 'grade.revert_normalisation'],
  // each learner's portfolio (docs/adr/091)
  portfolio: [
    'report.get_portfolio',
    'report.add_portfolio_piece',
    'report.update_portfolio_piece',
    'report.comment_portfolio_piece',
    'report.export_portfolio',
  ],
  // off, no platform is registered or changed, no login or launch is taken (the launch page says so), nothing is deep
  // linked, no score is queued or sent and no roster is read; the platforms, links and scores stay (docs/adr/092)
  lti: [
    'integ.register_lti_platform',
    'integ.lti_launch',
    'integ.lti_deep_link',
    'integ.lti_post_score',
    'integ.lti_members',
    'integ.list_lti_platforms',
    'integ.lti_class_status',
    'integ.lti_apply_members',
    'integ.set_lti_roster_sync',
  ],
  // programmes, courses with their ECTS, sections and course registration (docs/adr/093); the CASE import of outcome
  // frameworks is lesson planning's (`plan`)
  programmes: [
    'enrol.define_course',
    'enrol.list_courses',
    'enrol.define_programme',
    'enrol.list_programmes',
    'enrol.admit_to_programme',
    'enrol.offer_section',
    'enrol.set_registration_setting',
    'enrol.check_eligibility',
    'enrol.enrol_in_section',
    'enrol.drop_section',
    'enrol.get_programme_progress',
    'enrol.list_sections',
    'enrol.get_registration_settings',
    'enrol.list_registrations',
  ],
  // the school's reports and its staff's workload (docs/adr/095); off, the snapshots stay
  school_reports: ['report.get_institution_report', 'report.get_teacher_workload', 'report.refresh'],
  // the anonymous course evaluation (docs/adr/095); off, the questionnaires, evaluations and answers stay
  course_evaluation: [
    'report.save_evaluation_form',
    'report.list_evaluation_forms',
    'report.open_evaluation',
    'report.close_evaluation',
    'report.list_evaluations',
    'report.get_evaluation',
    'report.submit_evaluation',
    'report.get_evaluation_results',
    'report.list_evaluation_comments',
    'report.moderate_evaluation_comment',
  ],
  // the exports of reports and OneRoster results (docs/adr/095); off, the receipts stay
  report_exports: ['integ.export_report', 'integ.export_oneroster_results', 'integ.list_exports', 'integ.get_export'],
  // the school's learning aggregates (docs/adr/096); off, nothing is read and the worker works out no run, the last run stays
  programme_learning: ['report.get_programme_learning'],
  // a school's learning record store (docs/adr/097); off, nothing is queued or sent, the record and the settings stay
  lrs: [
    'integ.configure_lrs',
    'integ.get_lrs_status',
    'integ.set_lrs_sending',
    'integ.remove_lrs',
    'integ.list_lrs_statements',
    'integ.retry_lrs_statements',
    // the xAPI export of a class (S1-REP's exports): needs report_exports on too
    'integ.export_xapi',
  ],
  // wellbeing alerts to the counsellor (docs/adr/097); off, no scan runs and the alerts stay until their retention
  wellbeing_alerts: [
    'agents.set_wellbeing_rules',
    'agents.get_wellbeing_rules',
    'agents.scan_wellbeing',
    'agents.list_wellbeing_alerts',
    'agents.get_wellbeing_alert',
    'agents.review_wellbeing_alert',
    'agents.route_wellbeing_alert',
  ],
  // graduation rules, the degree audit, what-if and transcripts (docs/adr/101, 102); off, no rule is defined or published,
  // no audit, what-if or transcript is made; the rules, versions, scenarios and issued transcripts stay
  graduation: [
    'cred.define_rule',
    'cred.get_rule',
    'cred.publish_rule_version',
    'cred.check_progress',
    'cred.what_if',
    'cred.save_scenario',
    'cred.list_scenarios',
    'cred.preview_transcript',
    'cred.issue_transcript',
    'cred.revoke_transcript',
  ],
  // certificates, verifiable credentials, micro-credentials and wallet offers (docs/adr/104, 105); off, nothing is defined,
  // awarded, issued, offered or revoked and no list is read; what was issued stays, and stays checkable: cred.public_verify
  // and the public endpoints (the issuer, its keys, the status lists, a wallet's exchange) do not read the switch
  credentials: [
    'cred.define_micro',
    'cred.list_micro',
    'cred.award_micro',
    'cred.issue_certificate',
    'cred.verify_certificate',
    'cred.issue_vc',
    'cred.offer_to_wallet',
    'cred.get_credential_offer',
    'cred.revoke',
  ],
  // quality-assurance packs of a programme (docs/adr/106); off, no pack is previewed or made and no history is read; the
  // receipts stay
  qa_exports: ['report.list_qa_templates', 'report.preview_qa_pack', 'report.export_qa_pack', 'report.list_qa_exports'],
};

/** the setting a feature's switch is: `tdev.enabled`, `plan.enabled`, `pedagogy.enabled` */
export const featureSetting = (f: FeatureId): `${FeatureId}.enabled` => `${f}.enabled`;

/** A tenant's switch for one feature: off hides the feature from everyone, its data stays. */
export interface FeatureSwitch {
  readonly tenantId: string;
  readonly feature: FeatureId;
  readonly enabled: boolean;
  readonly setBy: string;
  readonly setAt: number;
}

export interface EffectiveFeature {
  readonly enabled: boolean;
  readonly level: 'platform' | 'tenant';
}

/**
 * Whether a feature is on for a tenant (its setting `<feature>.enabled`): off when the platform's level is off (the
 * operator's assignment wins: the setting is `off_only` from the tenant down); else the tenant's switch when a manager
 * set it; else the platform's level — the operator's assignment, or the registry's default for this app version
 * (phase-3 review S1-12, S1R2-05).
 */
export function featureEnabled(
  feature: FeatureId,
  sw: Pick<FeatureSwitch, 'enabled'> | null,
  platform: boolean | null = null,
): EffectiveFeature {
  if (platform === false) return { enabled: false, level: 'platform' };
  if (sw) return { enabled: sw.enabled, level: 'tenant' };
  return { enabled: platform ?? SETTINGS.find(s => s.key === featureSetting(feature))?.default !== false, level: 'platform' };
}
