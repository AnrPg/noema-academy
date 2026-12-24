/**
 * A single-level organisation's settings and its setup (plan O1-ORG, docs/adr/049). The settings are one aggregate per
 * tenant: a change replaces them whole at the next revision, after every rule below holds. The setup is worked out from
 * what the tenant already has, so it is never stored and never out of date. Pure: no clock, no storage.
 */
import {
  ORG_LIMITS,
  ORG_LOCALES,
  ORG_TERMS,
  SETUP_STEPS,
  type OrgLocale,
  type OrgSettings,
  type OrgTermOverride,
  type SetupStep,
} from '../../../contracts/org.ts';

export { defaultOrgSettings, ORG_LIMITS, ORG_LOCALES, ORG_TERMS, SETUP_STEPS } from '../../../contracts/org.ts';
export type { OrgLocale, OrgSettings, OrgTerm, OrgTermOverride, SetupStep } from '../../../contracts/org.ts';

/** What a change may set; every field left out keeps its value. */
export interface SettingsPatch {
  readonly timeZone?: string;
  readonly locale?: OrgLocale;
  readonly currency?: string;
  readonly lessonMinutes?: number;
  readonly freeCancelHours?: number;
  readonly weekStart?: 1 | 7;
  readonly subjects?: readonly string[];
  /** the renamed words, whole: an empty list clears them all */
  readonly terms?: readonly OrgTermOverride[];
}

/** Why a change is refused (the error's params.rule). */
export type SettingsRefusal = 'time_zone' | 'currency' | 'lesson_minutes' | 'cancel_hours' | 'subjects' | 'terms' | 'terms_duplicate';

/** Is this an IANA time zone the platform knows? */
export function isTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The ISO 4217 currencies the platform's Intl data knows (Intl.supportedValuesOf, ES2022). */
let currencies: ReadonlySet<string> | null = null;
/** A currency the platform knows (ISO 4217, three letters, any case). */
export function isCurrency(code: string): boolean {
  if (!/^[A-Za-z]{3}$/.test(code)) return false;
  currencies ??= new Set((Intl as unknown as { supportedValuesOf(k: 'currency'): string[] }).supportedValuesOf('currency'));
  return currencies.has(code.toUpperCase());
}

/** The subjects as kept: trimmed, inner white space folded, empty ones and repeats (case ignored) dropped, in order. */
export function cleanSubjects(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const s = raw.replace(/\s+/g, ' ').trim();
    const k = s.toLocaleLowerCase();
    if (!s || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/** The renamed words as kept: each word trimmed, in the order given. */
export function cleanTerms(list: readonly OrgTermOverride[]): OrgTermOverride[] {
  return list.map(t => Object.freeze({ term: t.term, locale: t.locale, word: t.word.trim() }));
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const TERMS: ReadonlySet<string> = new Set(ORG_TERMS);
const LOCALES: ReadonlySet<string> = new Set(ORG_LOCALES);

/** Why a list of renamed words is refused: 'terms' (too many, an unknown term or language, a bad word), a repeat, or null. */
export function termsProblem(list: readonly OrgTermOverride[]): 'terms' | 'terms_duplicate' | null {
  if (list.length > ORG_LIMITS.maxTerms) return 'terms';
  const seen = new Set<string>();
  let repeat = false;
  for (const t of cleanTerms(list)) {
    if (!TERMS.has(t.term) || !LOCALES.has(t.locale)) return 'terms';
    if (!t.word || t.word.length > ORG_LIMITS.maxTermLength || CONTROL.test(t.word)) return 'terms';
    const k = `${t.term}\u0000${t.locale}`;
    if (seen.has(k)) repeat = true;
    seen.add(k);
  }
  return repeat ? 'terms_duplicate' : null;
}

/** The first rule a change breaks, or null. */
export function settingsProblem(p: SettingsPatch): SettingsRefusal | null {
  if (p.timeZone !== undefined && !isTimeZone(p.timeZone)) return 'time_zone';
  if (p.currency !== undefined && !isCurrency(p.currency)) return 'currency';
  if (
    p.lessonMinutes !== undefined &&
    (!Number.isInteger(p.lessonMinutes) || p.lessonMinutes < ORG_LIMITS.minLessonMinutes || p.lessonMinutes > ORG_LIMITS.maxLessonMinutes)
  )
    return 'lesson_minutes';
  if (
    p.freeCancelHours !== undefined &&
    (!Number.isInteger(p.freeCancelHours) || p.freeCancelHours < 0 || p.freeCancelHours > ORG_LIMITS.maxCancelHours)
  )
    return 'cancel_hours';
  if (p.subjects !== undefined) {
    const s = cleanSubjects(p.subjects);
    if (s.length > ORG_LIMITS.maxSubjects || s.some(x => x.length > ORG_LIMITS.maxSubjectLength)) return 'subjects';
  }
  if (p.terms !== undefined) {
    const t = termsProblem(p.terms);
    if (t) return t;
  }
  return null;
}

/** The settings after a change that passed settingsProblem, at the next revision. */
export function applySettings(s: OrgSettings, p: SettingsPatch, now: number): OrgSettings {
  return Object.freeze({
    ...s,
    ...(p.timeZone !== undefined ? { timeZone: p.timeZone } : {}),
    ...(p.locale !== undefined ? { locale: p.locale } : {}),
    ...(p.currency !== undefined ? { currency: p.currency.toUpperCase() } : {}),
    ...(p.lessonMinutes !== undefined ? { lessonMinutes: p.lessonMinutes } : {}),
    ...(p.freeCancelHours !== undefined ? { freeCancelHours: p.freeCancelHours } : {}),
    ...(p.weekStart !== undefined ? { weekStart: p.weekStart } : {}),
    ...(p.subjects !== undefined ? { subjects: Object.freeze(cleanSubjects(p.subjects)) } : {}),
    ...(p.terms !== undefined ? { terms: Object.freeze(cleanTerms(p.terms)) } : {}),
    updatedAt: now,
    revision: s.revision + 1,
  });
}

/** Which fields a change really changes (the event and the audit name them, never their values). */
export function changedFields(before: OrgSettings, after: OrgSettings): string[] {
  const keys = ['timeZone', 'locale', 'currency', 'lessonMinutes', 'freeCancelHours', 'weekStart', 'subjects', 'terms'] as const;
  return keys.filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k])).sort();
}

/** What the tenant has, as far as setting it up goes. */
export interface SetupFacts {
  readonly settingsSaved: boolean;
  readonly dpaSigned: boolean;
  /** invitations to learners that can still be used */
  readonly openInvitations: number;
  /** active memberships with the learner role */
  readonly learners: number;
  readonly members: number;
  readonly maxMembers: number;
}

export interface Setup {
  readonly steps: readonly { readonly step: SetupStep; readonly done: boolean }[];
  /** the first step not done (null: set up) */
  readonly next: SetupStep | null;
  readonly done: boolean;
  readonly learners: number;
  readonly seatsLeft: number;
}

/**
 * The setup of a practice: its settings saved (or its country's defaults accepted by saving once), the DPA signed (no
 * learner joins before it, docs/adr/018), an invitation out, and learners in. An invitation counts as done once
 * learners joined, even when it is used up.
 */
export function setupOf(f: SetupFacts): Setup {
  const done: Record<SetupStep, boolean> = {
    settings: f.settingsSaved,
    dpa: f.dpaSigned,
    invite: f.openInvitations > 0 || f.learners > 0,
    learners: f.learners > 0,
  };
  const steps = SETUP_STEPS.map(step => Object.freeze({ step, done: done[step] }));
  const next = steps.find(s => !s.done)?.step ?? null;
  return Object.freeze({
    steps: Object.freeze(steps),
    next,
    done: next === null,
    learners: f.learners,
    seatsLeft: Math.max(0, f.maxMembers - f.members),
  });
}
