/** What the xAPI 1.0.3 / cmi5 writer and its validator share: the IRIs, the patterns and small helpers (docs/INTERACTIVE_XAPI.md). */
/* i18n-ignore-start */ // IRIs, verbs and protocol words, not text for learners

export const VERSION = '1.0.3';
export const ADL = 'http://adlnet.gov/expapi/verbs/';
export const VERBS = Object.freeze({
  attempted: ADL + 'attempted',
  interacted: 'http://adlnet.gov/expapi/verbs/interacted',
  answered: ADL + 'answered',
  passed: ADL + 'passed',
  failed: ADL + 'failed',
  completed: ADL + 'completed',
  initialized: ADL + 'initialized',
  terminated: ADL + 'terminated',
});
export type Verb = keyof typeof VERBS;
export const CMI5_CAT = 'https://w3id.org/xapi/cmi5/context/categories/cmi5';
export const MOVEON_CAT = 'https://w3id.org/xapi/cmi5/context/categories/moveon';
export const CMI5_SESSION = 'https://w3id.org/xapi/cmi5/context/extensions/sessionid';
export const CMI5_DEFINED: ReadonlySet<string> = new Set([
  'launched',
  'initialized',
  'completed',
  'passed',
  'failed',
  'abandoned',
  'waived',
  'terminated',
  'satisfied',
]);
export const ACT_TYPE = Object.freeze({
  course: 'https://w3id.org/xapi/cmi5/activitytype/course',
  block: 'https://w3id.org/xapi/cmi5/activitytype/block',
  sim: 'http://adlnet.gov/expapi/activities/simulation',
  interaction: 'http://adlnet.gov/expapi/activities/cmi.interaction',
  chapter: 'http://adlnet.gov/expapi/activities/module',
  lesson: 'http://adlnet.gov/expapi/activities/lesson',
});
/** the exercise type → its cmi.interaction type */
export const INTERACTION: Readonly<Record<string, string>> = Object.freeze({
  mcq: 'choice',
  odd: 'choice',
  predict: 'choice',
  inquiry: 'choice',
  tf: 'true-false',
  cloze: 'fill-in',
  match: 'matching',
  order: 'sequencing',
  bucket: 'matching',
  calc: 'numeric',
  free: 'long-fill-in',
  write: 'long-fill-in',
  spotbug: 'choice',
  img_hotspot: 'choice',
  img_sequence: 'sequencing',
  img_drag: 'matching',
  img_label: 'fill-in',
  img_select: 'matching',
});
export const EXT_BASE = 'https://noema-academy.com/xapi/ext/';
export const SITE = 'https://noema-academy.com';
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const IRI_RE = /^[a-z][a-z0-9+.-]*:\/\/[^\s<>"{}|\\^`]+$/i;
export const LANG_RE = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/;
export const DUR_RE = /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/;
export const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** a value read from the old engine's callers: any shape */
export type Loose = Readonly<Record<string, unknown>>;
export const rec = (x: unknown): Loose | null => (x !== null && typeof x === 'object' ? (x as Loose) : null);
export const list = (x: unknown): readonly unknown[] => (Array.isArray(x) ? (x as unknown[]) : []);
export const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined);
export const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
/** a truthy text or the fallback (the old code's `a || b` on a field) */
export const or = (x: unknown, fallback: string): string => (typeof x === 'string' && x ? x : fallback);

/** a stable JSON (sorted keys): the name of a UUID v5 must not depend on the order of the keys */
export function stable(v: unknown): string {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + (v as unknown[]).map(stable).join(',') + ']';
  const o = v as Loose;
  return (
    '{' +
    Object.keys(o)
      .sort()
      .filter(k => o[k] !== undefined)
      .map(k => JSON.stringify(k) + ':' + stable(o[k]))
      .join(',') +
    '}'
  );
}
export const iso = (t: unknown): string | null => (num(t) && t > 0 && t < 8.64e15 ? new Date(t).toISOString() : null);

/** ISO 8601 duration of `ms` milliseconds, to 0.01 s (cmi5 §9.5.4.1): PT1H2M3.45S */
export function duration(ms: unknown): string {
  const v = num(ms) && ms >= 0 ? ms : 0;
  const cs = Math.round(v / 10),
    h = Math.floor(cs / 360000),
    m = Math.floor((cs % 360000) / 6000),
    s = (cs % 6000) / 100;
  let out = 'PT';
  if (h) out += String(h) + 'H';
  if (m) out += String(m) + 'M';
  if (s || (!h && !m)) out += (Number.isInteger(s) ? String(s) : s.toFixed(2).replace(/0$/, '')) + 'S';
  return out;
}

/** plain text of an exercise prompt for an activity name: the inline format's marks removed, at most 120 characters */
export function plain(s: unknown): string {
  const t = (typeof s === 'string' ? s : '')
    .replace(/\$\$?([^$]*)\$\$?/g, '$1')
    .replace(/\[\[([^\]|]*)[^\]]*\]\]/g, '___')
    .replace(/[*`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > 120 ? t.slice(0, 119) + '…' : t;
}
export const lang = (l: unknown): string => (typeof l === 'string' && LANG_RE.test(l) ? l : 'en');
export const enc = (s: unknown): string => encodeURIComponent(String(s));
/* i18n-ignore-end */
