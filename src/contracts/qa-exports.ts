/**
 * Quality-assurance packs of a programme (plan U1-QA, docs/adr/106), shared by the operations' schemas, the template
 * catalogue (src/ports/qa-templates.ts, its plugins in src/plugins/qa) and the feature (src/features/analytics/
 * {domain,application}/qa).
 *
 *  · A template is a plugin (kind `export`): the standard it follows (ESG 2015, HAHE's), its sections in its own words and
 *    its fields. Each field names a measure of QA_MEASURES — what the app can count and where it comes from (its source) —
 *    or `manual`: something the institution writes itself, which the gap check always lists. A template computes nothing
 *    of its own: it only picks and places measures.
 *  · A measure about learners stands on at least MIN_GROUP of them (S1-REP's rule, docs/adr/095): fewer, and the field is
 *    suppressed (its value null and marked, the number of learners not said). No measure is about one teacher: the staff
 *    are counted together, never ranked.
 *  · A pack is the same bytes for the same request and the same data: the as-of day fixes every instant in it (nothing
 *    of the clock), fields and files are in a fixed order, its JSON has sorted keys, and its manifest lists every file
 *    with its sha-256. The manifest's sha-256 is the pack's checksum, kept on the export's receipt.
 */
import { MIN_GROUP } from './school-reports.ts';

export { MIN_GROUP };

export const QA_FORMAT = 'noema.qa-pack.v1';

/** a template's id: its plugin's id, "name@N" (src/plugins/manifest.ts PLUGIN_ID_RE) */
export const QA_TEMPLATE_ID_PATTERN = '^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$';
export const QA_FIELD_KEY_PATTERN = '^[a-z][a-z0-9_.]{0,63}$';
export const QA_SECTION_ID_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_.-]{0,15}$';
export const DAY_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';

export const QA_LIMITS = Object.freeze({
  /** terms one pack covers */
  maxTerms: 12,
  /** sections and fields of a template */
  maxSections: 40,
  maxFields: 200,
  maxTitle: 300,
  /** learners of a programme one pack reads */
  maxCohort: 5000,
  /** receipts one history lists */
  maxList: 200,
});

/** Where a measure comes from: the part of the app that keeps its data (and the switches it needs on). */
export const QA_SOURCES = [
  'programme.structure',
  'programme.cohort',
  'programme.registrations',
  'report.results',
  'report.attendance',
  'staff.teaching',
  'evaluation.results',
  'graduation.graduates',
  'graduation.rules',
  'manual',
] as const;
export type QaSource = (typeof QA_SOURCES)[number];

/**
 * What a measure's value is: a count, basis points (0–10 000), ECTS credits (halves), months, a ratio or a Likert mean
 * times 100, yes or no, a distribution's bins, or the institution's own text (manual fields).
 */
export const QA_UNITS = ['count', 'bp', 'ects', 'months', 'ratio_x100', 'likert_x100', 'flag', 'bins', 'text'] as const;
export type QaUnit = (typeof QA_UNITS)[number];

export interface QaMeasureSpec {
  readonly source: QaSource;
  readonly unit: QaUnit;
  /** a number about learners: suppressed below MIN_GROUP */
  readonly learners: boolean;
}

/** Every measure a template may place, with its source (docs/adr/106 "The measures"). */
export const QA_MEASURES = Object.freeze({
  // U1-PROG: the programme as defined (not about learners)
  ects_required: { source: 'programme.structure', unit: 'ects', learners: false },
  max_term_ects: { source: 'programme.structure', unit: 'ects', learners: false },
  courses_compulsory: { source: 'programme.structure', unit: 'count', learners: false },
  courses_elective: { source: 'programme.structure', unit: 'count', learners: false },
  ects_compulsory: { source: 'programme.structure', unit: 'ects', learners: false },
  ects_elective: { source: 'programme.structure', unit: 'ects', learners: false },
  // U1-PROG: who is admitted (as of the day)
  learners_active: { source: 'programme.cohort', unit: 'count', learners: true },
  learners_admitted: { source: 'programme.cohort', unit: 'count', learners: true },
  learners_left: { source: 'programme.cohort', unit: 'count', learners: true },
  // U1-PROG: sections and registrations in the pack's terms
  sections_offered: { source: 'programme.registrations', unit: 'count', learners: false },
  course_registrations: { source: 'programme.registrations', unit: 'count', learners: true },
  course_completion_rate: { source: 'programme.registrations', unit: 'bp', learners: true },
  ects_earned_per_learner: { source: 'programme.registrations', unit: 'ects', learners: true },
  // S1-REP's results (the gradebook's final grades) over the sections
  final_grades: { source: 'report.results', unit: 'count', learners: true },
  pass_rate: { source: 'report.results', unit: 'bp', learners: true },
  grade_mean: { source: 'report.results', unit: 'bp', learners: true },
  grade_distribution: { source: 'report.results', unit: 'bins', learners: true },
  // S1-REP's attendance over the sections
  lessons_held: { source: 'report.attendance', unit: 'count', learners: false },
  attendance_rate: { source: 'report.attendance', unit: 'bp', learners: true },
  // the staff who teach the sections, counted together (never per person)
  teaching_staff: { source: 'staff.teaching', unit: 'count', learners: false },
  learners_per_teacher: { source: 'staff.teaching', unit: 'ratio_x100', learners: true },
  // S1-REP's anonymous course evaluation over the sections
  evaluations_held: { source: 'evaluation.results', unit: 'count', learners: false },
  evaluations_shown: { source: 'evaluation.results', unit: 'count', learners: false },
  evaluation_answers: { source: 'evaluation.results', unit: 'count', learners: true },
  evaluation_likert_mean: { source: 'evaluation.results', unit: 'likert_x100', learners: true },
  // U1-GRAD: transcripts issued with the audit met, and the programme's rule
  graduates: { source: 'graduation.graduates', unit: 'count', learners: true },
  time_to_degree_months: { source: 'graduation.graduates', unit: 'months', learners: true },
  graduation_rule_published: { source: 'graduation.rules', unit: 'flag', learners: false },
  graduation_rule_versions: { source: 'graduation.rules', unit: 'count', learners: false },
  // written by the institution itself: always listed by the gap check
  manual: { source: 'manual', unit: 'text', learners: false },
} satisfies Record<string, QaMeasureSpec>);
export type QaMeasure = keyof typeof QA_MEASURES;
export const QA_MEASURE_IDS = Object.freeze(Object.keys(QA_MEASURES)) as readonly QaMeasure[];
export const measureSpec = (m: QaMeasure): QaMeasureSpec => QA_MEASURES[m];

/** Text in the locales a template brings (its plugin's manifest.locales); `en` is always one of them. */
export type QaText = Readonly<Record<string, string>>;

export interface QaStandard {
  /** e.g. "ESG", "HAHE" */
  readonly name: string;
  /** the version or date of the standard it follows, e.g. "2015" */
  readonly version: string;
  readonly url: string;
}

export interface QaSection {
  readonly id: string;
  readonly title: QaText;
}

export interface QaField {
  /** unique in the template */
  readonly key: string;
  /** the section it is placed in */
  readonly section: string;
  /** what it holds, and so where it comes from */
  readonly measure: QaMeasure;
  /** the standard asks for it (a gap of a required field is named first) */
  readonly required: boolean;
}

/** A quality-assurance template: a plugin's value (kind `export`, provides `qa-template:<id>`). */
export interface QaTemplate {
  readonly id: string;
  /** semver; its major is the N of the id */
  readonly version: string;
  readonly standard: QaStandard;
  readonly title: QaText;
  readonly sections: readonly QaSection[];
  readonly fields: readonly QaField[];
}

/** What is wrong with a template ([] = a valid one): where and why. */
export interface QaTemplateProblem {
  readonly path: string;
  readonly problem: 'id' | 'version' | 'text' | 'section' | 'duplicate' | 'measure' | 'too_many' | 'empty';
}

const re = (p: string): RegExp => new RegExp(p);
const textOk = (t: unknown): boolean =>
  typeof t === 'object' &&
  t !== null &&
  typeof (t as Record<string, unknown>)['en'] === 'string' &&
  Object.values(t).every(v => typeof v === 'string' && v.trim().length > 0 && v.length <= QA_LIMITS.maxTitle);

/** The problems of a template: its id, version, words, sections and fields (each a known measure in a known section). */
export function checkQaTemplate(t: QaTemplate): QaTemplateProblem[] {
  const out: QaTemplateProblem[] = [];
  if (typeof t.id !== 'string' || !re(QA_TEMPLATE_ID_PATTERN).test(t.id)) out.push({ path: 'id', problem: 'id' });
  const major = typeof t.id === 'string' ? t.id.split('@')[1] : undefined;
  const v = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(typeof t.version === 'string' ? t.version : '');
  if (!v || v[1] !== major) out.push({ path: 'version', problem: 'version' });
  if (!textOk(t.title)) out.push({ path: 'title', problem: 'text' });
  const s = t.standard as Partial<QaStandard> | undefined;
  if (!s || typeof s.name !== 'string' || !s.name || typeof s.version !== 'string' || !s.version || typeof s.url !== 'string')
    out.push({ path: 'standard', problem: 'text' });
  const sectionList: readonly QaSection[] = Array.isArray(t.sections) ? t.sections : [];
  const fieldList: readonly QaField[] = Array.isArray(t.fields) ? t.fields : [];
  if (sectionList.length === 0) out.push({ path: 'sections', problem: 'empty' });
  else if (sectionList.length > QA_LIMITS.maxSections) out.push({ path: 'sections', problem: 'too_many' });
  if (fieldList.length === 0) out.push({ path: 'fields', problem: 'empty' });
  else if (fieldList.length > QA_LIMITS.maxFields) out.push({ path: 'fields', problem: 'too_many' });
  const sections = new Set<string>();
  sectionList.forEach((x, i) => {
    if (typeof x.id !== 'string' || !re(QA_SECTION_ID_PATTERN).test(x.id)) out.push({ path: `sections[${i}].id`, problem: 'section' });
    else if (sections.has(x.id)) out.push({ path: `sections[${i}].id`, problem: 'duplicate' });
    else sections.add(x.id);
    if (!textOk(x.title)) out.push({ path: `sections[${i}].title`, problem: 'text' });
  });
  const keys = new Set<string>();
  fieldList.forEach((f, i) => {
    if (typeof f.key !== 'string' || !re(QA_FIELD_KEY_PATTERN).test(f.key)) out.push({ path: `fields[${i}].key`, problem: 'id' });
    else if (keys.has(f.key)) out.push({ path: `fields[${i}].key`, problem: 'duplicate' });
    else keys.add(f.key);
    if (!sections.has(f.section)) out.push({ path: `fields[${i}].section`, problem: 'section' });
    if (!(QA_MEASURE_IDS as readonly string[]).includes(f.measure)) out.push({ path: `fields[${i}].measure`, problem: 'measure' });
    if (typeof f.required !== 'boolean') out.push({ path: `fields[${i}].required`, problem: 'text' });
  });
  return out;
}

/* ── a pack ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** A field's state in a pack: a value; suppressed (about fewer than MIN_GROUP learners); a gap (no value). */
export const QA_FIELD_STATUSES = ['ok', 'suppressed', 'gap'] as const;
export type QaFieldStatus = (typeof QA_FIELD_STATUSES)[number];
/**
 * Why a field has no value: its source had nothing for the programme and period (no_data), the feature its source
 * belongs to is switched off in the tenant (switched_off), or the institution writes it itself (manual); a suppressed
 * field's reason is min_group.
 */
export const QA_REASONS = ['no_data', 'switched_off', 'manual', 'min_group'] as const;
export type QaReason = (typeof QA_REASONS)[number];

/** A distribution's bin, in basis points [from, to) (the last one includes 10 000). */
export interface QaBin {
  readonly from: number;
  readonly to: number;
  readonly count: number;
}
/** A measure's value: a number (a flag is 1 or 0), a distribution's bins, or null when there is nothing. */
export type QaValue = number | readonly QaBin[] | null;

export interface QaPackField {
  readonly key: string;
  readonly section: string;
  readonly measure: QaMeasure;
  readonly source: QaSource;
  readonly unit: QaUnit;
  readonly learners: boolean;
  readonly required: boolean;
  readonly status: QaFieldStatus;
  /** null with status ok */
  readonly reason: QaReason | null;
  /** null unless status ok, and null for a distribution (unit bins) */
  readonly value: number | null;
  /** a distribution's bins: null unless status ok and unit bins */
  readonly bins: readonly QaBin[] | null;
}

export interface QaScope {
  readonly tenantId: string;
  readonly programmeId: string;
  readonly programmeCode: string;
  readonly unitId: string | null;
  readonly termIds: readonly string[];
  /** the period's first day and the as-of day (both included, the institution's time zone) */
  readonly from: string;
  readonly asOf: string;
  /** the instant the data stops (exclusive): the start of the day after the as-of day, in the institution's time zone */
  readonly until: string;
  readonly timeZone: string;
}

export interface QaPackFile {
  readonly name: string;
  readonly mediaType: 'application/json' | 'text/csv';
  readonly content: string;
}

export interface QaManifestFile {
  readonly name: string;
  readonly mediaType: 'application/json' | 'text/csv';
  readonly bytes: number;
  readonly sha256: string;
}

export interface QaGap {
  readonly key: string;
  readonly section: string;
  readonly source: QaSource;
  readonly required: boolean;
  readonly reason: Exclude<QaReason, 'min_group'>;
}

export interface QaManifest {
  readonly format: typeof QA_FORMAT;
  readonly template: { readonly id: string; readonly version: string; readonly standard: QaStandard };
  readonly scope: QaScope;
  readonly minGroup: number;
  readonly counts: { readonly fields: number; readonly ok: number; readonly suppressed: number; readonly gaps: number };
  /** the gap check: every field with no value and why, in the template's order */
  readonly gaps: readonly QaGap[];
  /** every other file of the pack, by name, with its size in bytes (UTF-8) and its sha-256 */
  readonly files: readonly QaManifestFile[];
}

/** The files of a pack (manifest.json first) and its checksum: the sha-256 of manifest.json. */
export interface QaPack {
  readonly checksum: string;
  readonly manifest: QaManifest;
  readonly fields: readonly QaPackField[];
  readonly files: readonly QaPackFile[];
}

/**
 * Why a call is refused (input.constraint, params.rule); words `inst.qa.problem.<rule>` in i18n/inst-qa. Also the rules
 * of S1-REP's kit it refuses with (erasing).
 */
export const QA_RULES = [
  'erasing',
  'template_unknown',
  'programme_unknown',
  'term_unknown',
  'as_of_future',
  'as_of_before',
  'cohort_too_large',
] as const;
export type QaRule = (typeof QA_RULES)[number];
