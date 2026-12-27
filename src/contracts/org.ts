/**
 * A single-level organisation's settings (plan O1-ORG, docs/adr/049): what a private tutor or a small learning centre sets
 * once for the whole practice — its clock, the language its messages default to, its currency, its usual lesson and its
 * cancellation notice, its week and what it teaches. Shared by the operations' schemas
 * (src/contracts/operations/catalog/org.ts), the OrgStore port and its adapters, and the org feature's domain.
 *
 * A tenant that never saved its settings reads its country's defaults (revision 0), so a tutor who only created the
 * practice already has sensible ones and can go straight to inviting learners.
 */

/** The languages the app's screens and messages come in (docs/i18n.md). */
export const ORG_LOCALES = ['en', 'el', 'ru', 'de', 'fr'] as const;
export type OrgLocale = (typeof ORG_LOCALES)[number];

export const ORG_LIMITS = Object.freeze({
  minLessonMinutes: 15,
  maxLessonMinutes: 240,
  maxCancelHours: 168,
  maxSubjects: 20,
  maxSubjectLength: 60,
  maxTerms: 200,
  maxTermLength: 60,
});

/**
 * The words of the app an institution may rename for itself ("Edit Ontology terms"): each in the singular and the plural.
 * Left alone, a tenant reads the words of its kind (a school's class, a centre's group, a university's course, a tutor's
 * client); an override names the word it uses instead, in one of the app's languages.
 */
export const ORG_TERMS = [
  'class',
  'classes',
  'learner',
  'learners',
  'teacher',
  'teachers',
  'unit',
  'units',
  'period',
  'periods',
  'assignment',
  'assignments',
  'client',
  'clients',
  'lesson',
  'lessons',
  'programme',
  'programmes',
  'course',
  'courses',
] as const;
export type OrgTerm = (typeof ORG_TERMS)[number];

/** One renamed word: the tenant says `word` for `term` in `locale` (at most one per term and locale). */
export interface OrgTermOverride {
  readonly term: OrgTerm;
  readonly locale: OrgLocale;
  readonly word: string;
}

export interface OrgSettings {
  readonly tenantId: string;
  /** IANA time zone: the practice's clock (reminders, calendars, its week) */
  readonly timeZone: string;
  /** the language the tenant's messages and e-mails default to */
  readonly locale: OrgLocale;
  /** ISO 4217, upper case: the currency of charges and packages unless one names another */
  readonly currency: string;
  /** the usual length of a lesson */
  readonly lessonMinutes: number;
  /** how many hours before a lesson it may be cancelled without charge */
  readonly freeCancelHours: number;
  /** ISO weekday the practice's week starts on: 1 Monday, 7 Sunday */
  readonly weekStart: 1 | 7;
  /** what it teaches, as the tutor writes it */
  readonly subjects: readonly string[];
  /** the words it renamed for itself (empty: the words of its kind) */
  readonly terms: readonly OrgTermOverride[];
  /** epoch ms of the last save (0: never saved) */
  readonly updatedAt: number;
  /** grows by one on every save; 0 while the tenant still reads its defaults */
  readonly revision: number;
}

interface CountryDefaults {
  readonly timeZone: string;
  readonly locale: OrgLocale;
  readonly currency: string;
  readonly weekStart: 1 | 7;
}

/** Countries with one time zone whose defaults are clear; any other starts at UTC, English, euro, Monday. */
const BY_COUNTRY: Readonly<Record<string, CountryDefaults>> = Object.freeze({
  GR: { timeZone: 'Europe/Athens', locale: 'el', currency: 'EUR', weekStart: 1 },
  CY: { timeZone: 'Asia/Nicosia', locale: 'el', currency: 'EUR', weekStart: 1 },
  DE: { timeZone: 'Europe/Berlin', locale: 'de', currency: 'EUR', weekStart: 1 },
  AT: { timeZone: 'Europe/Vienna', locale: 'de', currency: 'EUR', weekStart: 1 },
  CH: { timeZone: 'Europe/Zurich', locale: 'de', currency: 'CHF', weekStart: 1 },
  FR: { timeZone: 'Europe/Paris', locale: 'fr', currency: 'EUR', weekStart: 1 },
  BE: { timeZone: 'Europe/Brussels', locale: 'fr', currency: 'EUR', weekStart: 1 },
  LU: { timeZone: 'Europe/Luxembourg', locale: 'fr', currency: 'EUR', weekStart: 1 },
  GB: { timeZone: 'Europe/London', locale: 'en', currency: 'GBP', weekStart: 1 },
  IE: { timeZone: 'Europe/Dublin', locale: 'en', currency: 'EUR', weekStart: 1 },
  MT: { timeZone: 'Europe/Malta', locale: 'en', currency: 'EUR', weekStart: 1 },
  NL: { timeZone: 'Europe/Amsterdam', locale: 'en', currency: 'EUR', weekStart: 1 },
  IT: { timeZone: 'Europe/Rome', locale: 'en', currency: 'EUR', weekStart: 1 },
  ES: { timeZone: 'Europe/Madrid', locale: 'en', currency: 'EUR', weekStart: 1 },
  BG: { timeZone: 'Europe/Sofia', locale: 'en', currency: 'BGN', weekStart: 1 },
  RO: { timeZone: 'Europe/Bucharest', locale: 'en', currency: 'RON', weekStart: 1 },
});
const FALLBACK: CountryDefaults = Object.freeze({ timeZone: 'UTC', locale: 'en', currency: 'EUR', weekStart: 1 });

/** The time zone of a country's defaults (UTC for a country without one); 013_assignments.sql's inst.tenant_zone keeps the same list. */
export const countryZone = (country: string): string => (BY_COUNTRY[country.toUpperCase()] ?? FALLBACK).timeZone;
/** Every country with a time zone of its own, and the zone (for the check that the database's list is the same). */
export const COUNTRY_ZONES: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(BY_COUNTRY).map(([c, d]) => [c, d.timeZone])),
);

/** The settings a tenant of this country reads before it saves its own. */
export function defaultOrgSettings(tenantId: string, country: string): OrgSettings {
  const c = BY_COUNTRY[country.toUpperCase()] ?? FALLBACK;
  return Object.freeze({
    tenantId,
    timeZone: c.timeZone,
    locale: c.locale,
    currency: c.currency,
    lessonMinutes: 60,
    freeCancelHours: 24,
    weekStart: c.weekStart,
    subjects: Object.freeze([]),
    terms: Object.freeze([]),
    updatedAt: 0,
    revision: 0,
  });
}

/** The steps of setting up a practice, in the order the app offers them (org.get_setup). */
export const SETUP_STEPS = ['settings', 'dpa', 'invite', 'learners'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
