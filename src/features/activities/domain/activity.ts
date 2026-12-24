/**
 * The activities of a pack (pack.activities, format noema.activities/v1; docs/INTERACTIVE.md, docs/adr/001): an item, the words
 * it shows in the language read, the state it resumes from, the room its box takes, and the exercises an app can run. Pure.
 */
/* i18n-ignore-start */ // field names and runtime ids, not text

/** an item of pack.activities: untrusted data, read field by field */
export type ActivityItem = Readonly<Record<string, unknown>> & { readonly id: string; readonly runtime: string };

/** the language a pack is shown in: language (the content's), sourceLanguage (the pack's own, when the content is a translation) */
export interface ShownIn {
  readonly language?: string | null | undefined;
  readonly sourceLanguage?: string | null | undefined;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v != null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The pack's activities by id, and the parts a spec reuses (activities/_parts: {use, with}, docs/INTERACTIVE.md §12.8). */
export function readActivities(reg: unknown): { items: Record<string, ActivityItem>; parts: Readonly<Record<string, unknown>> } {
  const items: Record<string, ActivityItem> = {};
  const r = isObj(reg) ? reg : {};
  for (const a of Array.isArray(r['items']) ? (r['items'] as unknown[]) : [])
    if (isObj(a) && typeof a['id'] === 'string') items[a['id']] = a as ActivityItem;
  return { items, parts: isObj(r['parts']) ? r['parts'] : {} };
}

/** The fallback text of an activity in the language the content is shown in (fallback.i18n.<locale>.text), else its own. */
export function fallbackText(a: ActivityItem | undefined, shown: ShownIn): string {
  const f = isObj(a?.['fallback']) ? a['fallback'] : {};
  const loc = shown.sourceLanguage ? shown.language : null;
  const tr = loc && isObj(f['i18n']) ? f['i18n'][loc] : null;
  const t = isObj(tr) ? tr['text'] : null;
  return typeof t === 'string' && t.trim() ? t : text(f['text']);
}

/** The id of the picture an activity's fallback shows (fallback.media), or null. */
export const fallbackMedia = (a: ActivityItem | undefined): string | null => {
  const f = isObj(a?.['fallback']) ? a['fallback'] : {};
  return typeof f['media'] === 'string' && f['media'] ? f['media'] : null;
};

/** The strings of an activity in the language the pack is shown in (then the pack's own, then English, then any). */
export function stringsFor(a: ActivityItem | undefined, shown: ShownIn): { locale: string; table: Readonly<Record<string, unknown>> } {
  const all = isObj(a?.['strings']) ? a['strings'] : {};
  for (const l of [shown.language, shown.sourceLanguage, 'en', Object.keys(all)[0]]) {
    const t = l ? all[l] : undefined;
    if (l && isObj(t)) return { locale: l, table: t };
    if (l && t) return { locale: l, table: {} };
  }
  return { locale: shown.language || 'en', table: {} };
}

/** a saved explorer state (activity.saved) */
export interface SavedState {
  readonly v: number;
  readonly data: unknown;
}
/** the state init carries: as saved, or to migrate from an older version */
export interface InitState {
  readonly version: number;
  readonly data: unknown;
  readonly migrateFrom?: number;
}

/** What an activity resumes from: the saved state of its version, an older one to migrate, or nothing (newer: a newer app
    saved it, kept untouched; this one starts clean). */
export function restoredState(saved: SavedState | null, stateVersion: unknown): { state: InitState | null; newer: boolean } {
  if (!saved) return { state: null, newer: false };
  const want = typeof stateVersion === 'number' && stateVersion ? stateVersion : 1;
  if (saved.v === want) return { state: { version: saved.v, data: saved.data }, newer: false };
  if (saved.v < want) return { state: { version: saved.v, data: saved.data, migrateFrom: saved.v }, newer: false };
  return { state: null, newer: true };
}

/** the capabilities an activity may declare */
const CAPS = new Set(['state', 'events', 'resize', 'result', 'hints', 'announce']);
export const capabilities = (a: ActivityItem): string[] =>
  (Array.isArray(a['capabilities']) ? (a['capabilities'] as unknown[]) : []).filter(
    (c): c is string => typeof c === 'string' && CAPS.has(c),
  );

/** where an activity shows: in a block (place: the section) or as an exercise; height / aspect of the block */
export interface Placement {
  readonly height?: unknown;
  readonly aspect?: unknown;
}

/** The size of the box: autoHeight = as tall as the runtime draws (both cleared); else a height in px or an aspect ratio. A field
    left out stays as the box has it. */
export function boxSize(a: ActivityItem, at: Placement, autoHeight: boolean): { height?: string; aspectRatio?: string } {
  if (autoHeight) return { height: '', aspectRatio: '' };
  const h = at.height;
  if (h && h !== 'auto') return { height: String(Math.max(120, Math.min(Number(h) || 360, 2000))) + 'px' };
  if (typeof at.aspect === 'string' && /^\d+:\d+$/.test(at.aspect)) {
    const [w, hh] = at.aspect.split(':').map(Number);
    return { aspectRatio: `${String(w)} / ${String(hh)}` };
  }
  const own = Number(a['height']);
  return { height: own ? String(Math.min(own, 2000)) + 'px' : '360px' };
}
/** a fixed box (a block's own height or aspect) ignores the activity's resize */
export const fixedHeight = (at: Placement): boolean => !!at.height && at.height !== 'auto';
/** the height an activity asked for (resize), within the page: 160 px – 1.5 screens, at most 2000 */
export const resized = (h: number, viewport: number): number => Math.max(160, Math.min(Math.round(h), Math.round(viewport * 1.5), 2000));

export const SIM_SPEC = 'sim-spec@1';
/** the typed runtimes an item needs before it mounts: its own, and the sim-spec view the runtimes built on it draw with (an item
    with its own spec: py-module@1, wasm-module@1) */
export const runtimesNeeded = (a: ActivityItem): string[] => [
  ...new Set([a.runtime, ...(a.runtime !== SIM_SPEC && isObj(a['spec']) ? [SIM_SPEC] : [])]),
];

/** what an exercise is, as far as this file reads it */
export interface ExerciseRef {
  readonly id: string;
  readonly type: string;
  readonly activity?: unknown;
}

/** An exercise this app can show: a type it knows, and a sim whose activity can run here. */
export const isRunnable = (e: ExerciseRef, knownType: (t: string) => boolean, canRun: (activity: unknown) => boolean): boolean =>
  knownType(e.type) && (e.type !== 'sim' || canRun(e.activity));

/** A chapter's exercises split into those this app can show and those it cannot (they stay in the pack and come back once the
    app can show them). */
export function splitRunnable<E extends ExerciseRef>(exercises: readonly E[], runnable: (e: E) => boolean): { keep: E[]; hidden: E[] } {
  const keep: E[] = [],
    hidden: E[] = [];
  for (const e of exercises) (runnable(e) ? keep : hidden).push(e);
  return { keep, hidden };
}

/** pack.requires that this app lacks */
export const missingRequires = (requires: unknown, have: ReadonlySet<string>): string[] =>
  (Array.isArray(requires) ? (requires as unknown[]) : []).filter((x): x is string => typeof x === 'string' && !have.has(x));
/* i18n-ignore-end */
