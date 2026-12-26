/**
 * A tenant's feature switches (docs/adr/016, "Per-tenant feature switches"): one switch per feature of the institutions'
 * area that the plan's rollback asks to switch off per tenant ("feature flag per tenant off: the data stays, the feature
 * is hidden") — teacher development (`tdev`, docs/adr/062), lesson planning with its outcomes and AI drafts (`plan`,
 * docs/adr/060, 061), the pedagogy policy at run time with the teachers' predictions (`pedagogy`, docs/adr/064) and a
 * school's structure — units, roles per unit, the calendar, branding, rooms, class staff (`school`, docs/adr/075, 076) and
 * a class at work — its groups, video links, live lessons and attendance (`lessons`, docs/adr/081).
 * Each is the setting `<feature>.enabled` of the settings registry (levels platform and tenant, `off_only` from the
 * tenant down). The platform's level is the operator's: a row of `inst.platform_settings` (039; no release needed), else
 * the registry's default for this app version. A manager sets the tenant's level with org.set_feature, kept in
 * `inst.feature_switches` (FeatureSwitchStore, src/ports/features.ts). The platform's off wins over a tenant's on: a
 * feature withdrawn for every tenant (for a legal reason, an incident) stays withdrawn whatever a tenant set (phase-3
 * review S1R2-05).
 */
import { SETTINGS } from './settings/catalog.ts';

export const FEATURES = ['tdev', 'plan', 'pedagogy', 'school', 'lessons'] as const;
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
  ],
  plan: [
    'plan.define_outcome',
    'plan.import_framework',
    'plan.map_outcome',
    'plan.list_outcomes',
    'plan.list_frameworks',
    'plan.get_outcome_coverage',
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
