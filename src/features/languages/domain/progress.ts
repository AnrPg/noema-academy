/**
 * A language course's progress on the learning log (event sourcing) and its scheduling by FSRS-6.
 *
 * The course runtime (src/features/languages/domain, lang-learner.ts) keeps a learner state L: per language its words'
 * and letters' two tracks (r recognition, p production), lesson checks, ladder steps and grammar functions. Until now it
 * stored L as KV records
 * (noema1:<account>:s:lang:<course>:<record>, langcore toKV / fromKV) scheduled by SM-2. Now every change is an event of
 * the log (subject lang:<course>; the types lang.* of noema.events/v1) and this fold gives back the same records, so the
 * runtime reads what it read before (records → langcore fromKV) and syncs like a knowledge subject (by event id).
 *
 *  • lang.imported — a KV record from before the log (progress-migration.ts), kept as it was: a fold of nothing but
 *    imports gives every record back unchanged (no progress lost). Two copies of one record (two devices) merge as the old
 *    sync merged them (engine/cloud.js mergeLang): per track the later review, the earliest first-seen day, a check's best
 *    score and most tries, a ladder step's earliest day, a grammar function's fuller entry of each day.
 *  • lang.introduced / lang.reviewed — a word or letter met, and one answer on a track. A track's schedule is its imported
 *    SM-2 state (the seed, converted by fromSm2) and the reviews since, replayed by FSRS-6 (study/domain/fsrs.ts) at day
 *    granularity (no learning steps: an item comes back on a later day, as before). The track keeps the fields the runtime
 *    reads (ivl, streak, due, last as day numbers, reps, lapses, ease) and adds the FSRS memory (s, d).
 *  • lang.checked / lang.stepped / lang.practised — a lesson check, a ladder step, a block of answers on a grammar function,
 *    with langcore's own rules (recordCheck, recordStep, practiceFunction).
 *  • setting.changed (subject lang:<course>, keys settings and prefs) — the learner's settings of the course and the
 *    screens' preferences, each in two layers (SettingCell): what came over from the KV records (origin migration: merged
 *    field by field, a later import's fields first, as the old sync combined two copies) under what the learner set on
 *    the log (any other origin: the whole value, the latest wins, then one field at a time — keys settings.<field> and
 *    prefs.<field>, so a click on a flag records the field it changed, not the whole object). A record imported late (an
 *    older app, another device) therefore never rolls back a choice recorded on the log.
 * Restores and a reset of the course (subject.reset of lang:<course>) count as for every subject (windows.ts).
 *
 * Pure: no I/O, no clock (days are the runtime's day numbers, carried in the events).
 */
import { DAY_MS, MAX_DIFFICULTY, MIN_DIFFICULTY, newCard, scheduler, type CardMemory, type Rating } from '../../study/domain/fsrs.ts';
import { DEFAULT_FSRS, fsrsOf, type FsrsSettings } from '../../study/domain/projections/model.ts';
import {
  compareEvents,
  counts,
  countsForSubject,
  exclusionsOf,
  isLanguageEvent,
  NO_EXCLUSIONS,
  same,
  type Exclusions,
  type LanguageEventType,
  type LearningEvent,
} from '../../study/domain/events/index.ts';

export type Json = Record<string, unknown>;
export type TrackId = 'r' | 'p';
export type ItemKind = 'word' | 'glyph';

/** The subject of a course's events. */
export const courseSubject = (course: string): string => 'lang:' + course;
/** The course of a subject (null: not a language course's). */
export const courseOf = (subject: string | undefined): string | null => (subject?.startsWith('lang:') ? subject.slice(5) : null);

/* ---------------- grades and the SM-2 → FSRS conversion ---------------- */

/** langcore's grades (sm2's GRADE): true/false, again · hard · good · easy, or an SM-2 quality 0–5. */
const GRADE: Readonly<Record<string, number>> = { true: 4, false: 1, again: 1, hard: 3, good: 4, easy: 5 };

/** The FSRS rating of a runtime grade: an SM-2 quality below 3 → again, 3 → hard, 4 → good, 5 → easy; null when it is none. */
export function ratingOf(grade: unknown): Rating | null {
  const q = typeof grade === 'number' ? grade : typeof grade === 'boolean' || typeof grade === 'string' ? GRADE[String(grade)] : undefined;
  if (q === undefined || !Number.isFinite(q) || q < 0 || q > 5) return null;
  return q < 3 ? 1 : q < 4 ? 2 : q < 5 ? 3 : 4;
}

/** Noon of a runtime day number, in ms on the same axis (FSRS counts whole days between two of them). */
export const dayMs = (day: number): number => day * DAY_MS + DAY_MS / 2;
/** The day number of a time on that axis. */
export const dayAt = (ms: number): number => Math.floor(ms / DAY_MS);

const EASE_MID = 2.5,
  EASE_SPAN = 1.2; // SM-2's ease 1.3 (hardest) … 2.5 (a new item)
const clamp = (x: number, lo: number, hi: number): number => Math.min(Math.max(x, lo), hi);
/** SM-2's ease as an FSRS difficulty: 2.5 (a new item's) → 5, the middle (as fsrs.ts fromLeitner); 1.3 (the floor) → 10; 3.7 → 1. */
export const difficultyOfEase = (ease: number): number => clamp(5 + ((EASE_MID - ease) * 5) / EASE_SPAN, MIN_DIFFICULTY, MAX_DIFFICULTY);
/** The other way (for the track's ease field, which the runtime keeps). */
export const easeOfDifficulty = (d: number): number => +clamp(EASE_MID - ((d - 5) * EASE_SPAN) / 5, 1.3, 3.7).toFixed(3);

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const nat = (x: unknown): number => {
  const n = num(x);
  return n !== null && n >= 0 ? Math.floor(n) : 0;
};
export const isObj = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * An SM-2 track ({reps, ivl, ease, lapses, streak, due, last}: days) as an FSRS memory: in review, its stability the
 * interval it was given (the time it was trusted to be remembered, as fsrs.ts fromLeitner takes a box's), its difficulty
 * from its ease, due on the same day as before, last reviewed when it was. Nothing changes for the learner until the
 * track's next answer, which FSRS schedules from there. null: no schedule (never answered).
 */
export function fromSm2(track: unknown): CardMemory | null {
  if (!isObj(track)) return null;
  const ivl = num(track['ivl']) ?? 0,
    due = num(track['due']);
  const last = num(track['last']) ?? (due !== null ? due - ivl : null);
  if (due === null || last === null) return null;
  return Object.freeze({
    phase: 'review',
    step: null,
    s: Math.max(ivl, 1),
    d: difficultyOfEase(num(track['ease']) ?? EASE_MID),
    dueAt: dayMs(due),
    last: dayMs(last),
    reps: nat(track['reps']),
    lapses: nat(track['lapses']),
  });
}

/** A track scheduled by FSRS, in the shape the runtime reads (days) plus the memory. */
export type ScheduledTrack = {
  reps: number;
  lapses: number;
  /** Days in a row with a right answer (a wrong one: 0; more right answers the same day count once): the runtime's states
      read it (lang-learner.ts trackKnown — a word is known only after a right answer on a later day than its first one). */
  streak: number;
  ease: number;
  ivl: number;
  due: number;
  last: number;
  /** FSRS stability (days) and difficulty (1–10). */
  s: number;
  d: number;
};

interface Review {
  readonly day: number;
  readonly rating: Rating;
  readonly hlc: string;
}

/** The day an SM-2 track was last answered: its last, else due − ivl (as fromSm2 reads it); null: not known. */
function lastDayOf(track: Json): number | null {
  const due = num(track['due']);
  return num(track['last']) ?? (due !== null ? due - (num(track['ivl']) ?? 0) : null);
}

/** A track's schedule from its seed (an imported SM-2 state, or none) and the reviews since → the track. The reviews are
    replayed in day order, then by stamp within a day (P1-R2-06): one that reaches the log after a later day's (another
    device's clock, a back-dated answer) is still answered on its own day, so last and ivl are measured from the latest day. */
export function replayTrack(seed: unknown, reviews: readonly Review[], fsrs: FsrsSettings = DEFAULT_FSRS): ScheduledTrack {
  const f = scheduler({ parameters: fsrs.parameters, retention: fsrs.retention, learningSteps: [], relearningSteps: [] });
  let m = fromSm2(seed),
    streak = isObj(seed) ? nat(seed['streak']) : 0,
    day = 0;
  // the days a right answer counted since the last wrong one (an imported streak counted its last day already — its last,
  // or due − ivl for a record without one, P1-R2-05); a set, so each day counts once
  const okDays = new Set<number>();
  const seedDay = streak > 0 && isObj(seed) ? lastDayOf(seed) : null;
  if (seedDay !== null) okDays.add(seedDay);
  const ordered = [...reviews].sort((a, b) => a.day - b.day || (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0));
  for (const r of ordered) {
    const at = dayMs(r.day);
    m = f.review(m ?? newCard(at), r.rating, at);
    if (r.rating === 1) {
      streak = 0;
      okDays.clear();
    } else if (!okDays.has(r.day)) {
      streak++; // the first right answer of another day: FSRS has no same-day learning steps, so neither does the streak
      okDays.add(r.day);
    }
    day = r.day;
  }
  if (!m) throw new Error('replayTrack: nothing to replay'); // a caller replays only a track with a review
  const due = dayAt(m.dueAt);
  return {
    reps: m.reps,
    lapses: m.lapses,
    streak,
    ease: easeOfDifficulty(m.d ?? 5),
    ivl: due - day,
    due,
    last: day,
    s: +(m.s ?? 0).toFixed(4),
    d: +(m.d ?? 5).toFixed(4),
  };
}

/* ---------------- the merge rules of two stored copies (src/features/sync/domain/kv-merge.ts mergeLang) ---------------- */

/**
 * An imported SM-2 track as the runtime may read it (P1-R1-09): a number field an older or damaged record holds as text
 * ("3") read as that number, one that is no number its default (reps, lapses, streak, ivl 0; ease 2.5; last: due − ivl);
 * a field it lacks stays out, the other fields are kept, and a sound track is returned as it is. undefined: no track (not
 * an object, or no due day to schedule from).
 */
export function sm2Track(v: unknown): Json | undefined {
  if (!isObj(v)) return undefined;
  const n = (x: unknown): number | null => {
    const y = typeof x === 'string' && x.trim() !== '' ? Number(x) : x;
    return typeof y === 'number' && Number.isFinite(y) ? y : null;
  };
  const due = n(v['due']);
  if (due === null) return undefined;
  const fix: Json = {};
  if (v['due'] !== due) fix['due'] = due;
  for (const [k, d] of Object.entries(SM2_DEFAULTS)) {
    if (v[k] === undefined) continue; // a field the record does not have stays out (the runtime reads it as before)
    const x = n(v[k]) ?? d;
    if (x !== v[k]) fix[k] = x;
  }
  if (v['last'] !== undefined && n(v['last']) !== v['last']) fix['last'] = n(v['last']) ?? due - (n(v['ivl']) ?? 0);
  return Object.keys(fix).length ? { ...v, ...fix } : v;
}
const SM2_DEFAULTS: Readonly<Record<string, number>> = { reps: 0, lapses: 0, streak: 0, ivl: 0, ease: EASE_MID };

/** Of two copies of a track, the one reviewed later (the same day: the one with more answers). */
export function laterTrack(x: unknown, y: unknown): unknown {
  if (!isObj(x)) return y;
  if (!isObj(y)) return x;
  const lx = num(x['last']) ?? 0,
    ly = num(y['last']) ?? 0;
  if (lx !== ly) return lx > ly ? x : y;
  return nat(x['reps']) + nat(x['lapses']) >= nat(y['reps']) + nat(y['lapses']) ? x : y;
}

export interface CheckRecord {
  day: number;
  score: number;
  best: number;
  tries: number;
}

/** A grammar function's log: one entry per day. */
export interface FnRecord {
  log: Array<{ day: number; c: number; n: number }>;
  [extra: string]: unknown;
}
const FN_KEEP = 60;

/* ---------------- the fold ---------------- */

interface TrackCell {
  /** The imported SM-2 state (undefined: none) and the stamp of the import it came with. */
  seed: unknown;
  seedAt: string;
  reviews: Review[];
  /** The track as last read, for as long as nothing of it changed (its reviews, its seed, the FSRS settings): one answer
      replays one track, not every track of the course. */
  memo?: {
    readonly n: number;
    readonly seedAt: string;
    readonly fsrs: FsrsSettings;
    readonly v: unknown;
    readonly replayed: ScheduledTrack | null;
  };
}
interface ItemCell {
  /** The first-seen day (null: not met yet) — a non-number from an import kept as it was. */
  seen: unknown;
  /** Fields of an imported item other than seen, r, p (kept as they were). */
  extra: Json;
  node: string | null;
  r: TrackCell | null;
  p: TrackCell | null;
}
interface LangCell {
  words: Map<string, ItemCell>;
  glyphs: Map<string, ItemCell>;
  /** Node records imported (by node id): their fields other than items, check, steps — and that they exist. */
  nodes: Map<string, Json>;
  checks: Map<string, unknown>;
  steps: Map<string, Json>;
  fns: Map<string, unknown>;
  /** The script record's fields other than items (null: none imported). */
  script: Json | null;
}
/** The course's settings or prefs: the imported value under the learner's own (whole, then field by field). */
interface SettingCell {
  /** The KV records' value (origin migration), merged field by field (undefined: none). */
  imported: unknown;
  /** The latest whole value recorded on the log (removed: none, the imports hidden too). */
  own: { readonly value: unknown; readonly removed: boolean; readonly at: string } | null;
  /** One field recorded on the log (keys <setting>.<field>): applied over the whole value it is later than. */
  fields: Map<string, { readonly value: unknown; readonly removed: boolean; readonly at: string }>;
}
export type SettingKey = 'settings' | 'prefs';
interface CourseCell {
  langs: Map<string, LangCell>;
  settings: SettingCell;
  prefs: SettingCell;
}
const emptySetting = (): SettingCell => ({ imported: undefined, own: null, fields: new Map() });
/** A setting.changed key of a course → its setting and field (null: not the course's). */
export function settingKeyOf(key: string): { setting: SettingKey; field: string | null } | null {
  const dot = key.indexOf('.'),
    head = dot < 0 ? key : key.slice(0, dot);
  if (head !== 'settings' && head !== 'prefs') return null;
  return { setting: head, field: dot < 0 ? null : key.slice(dot + 1) || null };
}
/** A field of the settings or prefs that a setting.changed key can hold (<setting>.<field>, at most 61 characters). */
const FIELD = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,51}$/;
/** What a setting.changed records for a change of the course's settings or prefs from `now` to `value`: one change per
    field that changed (key <setting>.<field>; a field that went: removed), or the whole value when either is not an object
    or a field name a key cannot hold. [] when nothing changed. The app's saves, the changes kept while the progress is
    not open, and a newer KV record all record the same way (P1-R1-05, P1-R2-01, P1-R2-02). */
export function settingChanges(
  key: SettingKey,
  now: unknown,
  value: unknown,
): Array<{ readonly key: string; readonly value?: unknown; readonly removed?: true }> {
  if (same(now, value)) return [];
  if (isObj(value) && isObj(now) && Object.keys({ ...now, ...value }).every(f => FIELD.test(f))) {
    const out: Array<{ key: string; value?: unknown; removed?: true }> = [];
    for (const f of Object.keys({ ...now, ...value })) {
      if (same(now[f], value[f])) continue;
      out.push(f in value ? { key: `${key}.${f}`, value: value[f] } : { key: `${key}.${f}`, removed: true });
    }
    return out;
  }
  return value === undefined ? [{ key, removed: true }] : [{ key, value }];
}

/** The value the runtime reads (undefined: none). */
function settingValue(c: SettingCell): unknown {
  if (c.own?.removed) return undefined;
  let v: unknown = c.own ? c.own.value : c.imported;
  const after = c.own?.at ?? '';
  for (const [f, x] of c.fields) {
    if (x.at <= after) continue;
    const o = new Map(Object.entries(isObj(v) ? v : {}));
    if (x.removed) o.delete(f);
    else o.set(f, x.value);
    v = Object.fromEntries(o);
  }
  return v;
}

const emptyLang = (): LangCell => ({
  words: new Map(),
  glyphs: new Map(),
  nodes: new Map(),
  checks: new Map(),
  steps: new Map(),
  fns: new Map(),
  script: null,
});

/** The stored records of a course (the KV layout langcore toKV writes, prefs included), keyed by record. */
export type CourseRecords = Record<string, unknown>;

/** A course's learner state in the runtime's shape (langcore fromKV without the course: every language kept). */
export interface LearnerState {
  settings: unknown;
  prefs: unknown;
  langs: Record<
    string,
    {
      items: Record<string, Json>;
      fns: Record<string, unknown>;
      checks: Record<string, unknown>;
      steps: Record<string, Json>;
      script?: Json;
    }
  >;
}

export class LanguageFold {
  readonly #courses = new Map<string, CourseCell>();
  #x: Exclusions = NO_EXCLUSIONS;
  #fsrs: FsrsSettings = DEFAULT_FSRS;
  #lastAt = '';
  #lastId = '';
  #count = 0;
  readonly #cache = new Map<string, CourseRecords>();
  /** The values the KV records were imported with, by course and item (kept by reference): a migration asks whether a
      record is in the log already in any key order (P1-R1-12). */
  readonly #imports = new Map<string, unknown[]>();

  /** The whole log folded (in any order: sorted here). Events of other features are passed over. */
  static fold(events: Iterable<LearningEvent>): LanguageFold {
    const list = [...events].sort(compareEvents);
    const f = new LanguageFold();
    f.#x = exclusionsOf(list);
    for (const e of list) f.#apply(e);
    return f;
  }

  get count(): number {
    return this.#count;
  }
  /** The courses that have progress. */
  courses(): string[] {
    return [...this.#courses.keys()];
  }

  /**
   * One more event in place → false when it cannot be (stamped before the latest one, a restore, a reset of a course, the
   * account's FSRS settings): the caller folds the whole log again.
   */
  apply(e: LearningEvent): boolean {
    if (this.#count && compareEvents(e, { hlc: this.#lastAt, id: this.#lastId } as LearningEvent) <= 0) return false;
    if (e.type === 'log.restored') return false;
    if (e.type === 'subject.reset' && courseOf(e.subject) !== null) return false;
    if (e.type === 'setting.changed' && e.subject === undefined && e.data.key === 'fsrs') return false;
    this.#apply(e);
    return true;
  }

  #apply(e: LearningEvent): void {
    this.#count++;
    this.#lastAt = e.hlc;
    this.#lastId = e.id;
    if (!counts(e.hlc, this.#x)) return;
    if (e.type === 'setting.changed' && e.subject === undefined) {
      if (e.data.key === 'fsrs') this.#fsrs = e.data.removed ? DEFAULT_FSRS : fsrsOf(e.data.value, DEFAULT_FSRS);
      this.#cache.clear();
      return;
    }
    const course = courseOf(e.subject);
    if (course === null || !countsForSubject(e, this.#x)) return;
    if (e.type === 'setting.changed') {
      const k = settingKeyOf(e.data.key);
      if (!k) return;
      const c = this.#course(course)[k.setting],
        removed = e.data.removed === true;
      if (k.field !== null) {
        const had = c.fields.get(k.field);
        if (!had || had.at < e.hlc) c.fields.set(k.field, { value: e.data.value, removed, at: e.hlc });
      } else if (e.origin === 'migration') {
        this.#imported(course, 'setting:' + k.setting, e.data.value);
        // a KV record from before the log: under what the learner set on the log, its fields over the earlier imports'
        if (!removed) c.imported = isObj(c.imported) && isObj(e.data.value) ? { ...c.imported, ...e.data.value } : e.data.value;
      } else if (!c.own || c.own.at < e.hlc) c.own = { value: e.data.value, removed, at: e.hlc };
    } else if (isLanguageEvent(e)) this.#language(course, e);
    else return;
    this.#cache.delete(course);
  }

  #course(course: string): CourseCell {
    let c = this.#courses.get(course);
    if (!c) {
      c = { langs: new Map(), settings: emptySetting(), prefs: emptySetting() };
      this.#courses.set(course, c);
    }
    return c;
  }
  #lang(course: string, code: string): LangCell {
    const c = this.#course(course);
    let l = c.langs.get(code);
    if (!l) {
      l = emptyLang();
      c.langs.set(code, l);
    }
    return l;
  }
  static #item(map: Map<string, ItemCell>, key: string): ItemCell {
    let it = map.get(key);
    if (!it) {
      it = { seen: null, extra: {}, node: null, r: null, p: null };
      map.set(key, it);
    }
    return it;
  }

  #language(course: string, e: LearningEvent<LanguageEventType>): void {
    const L = this.#lang(course, e.data.lang);
    switch (e.type) {
      case 'lang.introduced':
      case 'lang.reviewed': {
        const it = LanguageFold.#item(e.data.kind === 'word' ? L.words : L.glyphs, e.data.key);
        if (e.data.node !== undefined) it.node = e.data.node;
        it.seen = typeof it.seen === 'number' ? Math.min(it.seen, e.data.day) : it.seen === null ? e.data.day : it.seen;
        if (e.type === 'lang.reviewed')
          (it[e.data.track] ??= { seed: undefined, seedAt: '', reviews: [] }).reviews.push({
            day: e.data.day,
            rating: e.data.rating as Rating,
            hlc: e.hlc,
          });
        return;
      }
      case 'lang.checked': {
        const old = L.checks.get(e.data.node),
          o = isObj(old) ? old : {},
          score = +e.data.score.toFixed(3);
        L.checks.set(e.data.node, {
          day: e.data.day,
          score,
          best: Math.max(num(o['best']) ?? 0, score),
          tries: nat(o['tries']) + 1,
        } satisfies CheckRecord);
        return;
      }
      case 'lang.stepped': {
        const st = L.steps.get(e.data.node) ?? {},
          had = num(st[e.data.step]);
        L.steps.set(e.data.node, { ...st, [e.data.step]: had === null ? e.data.day : Math.min(had, e.data.day) });
        return;
      }
      case 'lang.practised': {
        const old = L.fns.get(e.data.fn),
          f: FnRecord = isObj(old) && Array.isArray(old['log']) ? { ...old, log: (old['log'] as FnRecord['log']).slice() } : { log: [] };
        const last = f.log[f.log.length - 1];
        if (last && last.day === e.data.day)
          f.log[f.log.length - 1] = { day: last.day, c: last.c + e.data.correct, n: last.n + e.data.total };
        else f.log.push({ day: e.data.day, c: e.data.correct, n: e.data.total });
        if (f.log.length > FN_KEEP) f.log.splice(0, f.log.length - FN_KEEP);
        L.fns.set(e.data.fn, f);
        return;
      }
      case 'lang.imported':
        if (e.subject !== undefined && e.item !== undefined) this.#imported(courseOf(e.subject) ?? '', e.item, e.data.value);
        this.#import(L, e);
        return;
    }
  }

  /** A stored record from before the log: as it was when it is the first, else merged with what the fold has. */
  #import(L: LangCell, e: LearningEvent<'lang.imported'>): void {
    const v = e.data.value,
      key = e.data.key;
    switch (e.data.record) {
      case 'node': {
        const { items, check, steps, ...extra } = v;
        L.nodes.set(key, { ...extra, ...(L.nodes.get(key) ?? {}) });
        if (isObj(items)) for (const [id, it] of Object.entries(items)) this.#importItem(LanguageFold.#item(L.words, id), it, key, e.hlc);
        if (check !== undefined) {
          const cur = L.checks.get(key);
          if (isObj(cur) && isObj(check)) {
            const n = (num(cur['day']) ?? 0) >= (num(check['day']) ?? 0) ? cur : check;
            L.checks.set(key, {
              ...n,
              best: Math.max(num(cur['best']) ?? 0, num(check['best']) ?? 0),
              tries: Math.max(nat(cur['tries']), nat(check['tries'])),
            });
          } else if (cur === undefined) L.checks.set(key, check);
        }
        if (steps !== undefined) {
          const cur = L.steps.get(key);
          if (!cur) L.steps.set(key, isObj(steps) ? { ...steps } : {});
          else if (isObj(steps)) {
            const st: Json = { ...cur };
            for (const [s, d] of Object.entries(steps)) {
              const a = num(st[s]),
                b = num(d);
              st[s] = a === null ? d : b === null ? a : Math.min(a, b);
            }
            L.steps.set(key, st);
          }
        }
        return;
      }
      case 'script': {
        const { items, ...extra } = v;
        L.script = { ...extra, ...(L.script ?? {}) };
        if (isObj(items)) for (const [id, it] of Object.entries(items)) this.#importItem(LanguageFold.#item(L.glyphs, id), it, null, e.hlc);
        return;
      }
      case 'fn': {
        const cur = L.fns.get(key);
        if (!isObj(cur) || !Array.isArray(cur['log']) || !Array.isArray(v['log'])) {
          if (cur === undefined) L.fns.set(key, v);
          return;
        }
        const by = new Map<number, Json>();
        for (const x of [...(v['log'] as unknown[]), ...(cur['log'] as unknown[])]) {
          if (!isObj(x)) continue;
          const d = num(x['day']) ?? 0,
            had = by.get(d);
          if (!had || nat(x['n']) > nat(had['n'])) by.set(d, x);
        }
        const log = [...by.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, x]) => x)
          .slice(-FN_KEEP);
        L.fns.set(key, { ...v, ...cur, log });
        return;
      }
    }
  }

  #importItem(it: ItemCell, raw: unknown, node: string | null, hlc: string): void {
    if (!isObj(raw)) return;
    const { seen, r, p, ...extra } = raw;
    const fresh = it.seen === null && !it.r && !it.p && !Object.keys(it.extra).length;
    it.extra = fresh ? extra : { ...extra, ...it.extra };
    if (node !== null) it.node = node;
    if (seen !== undefined && seen !== null)
      it.seen = typeof seen === 'number' && typeof it.seen === 'number' ? Math.min(seen, it.seen) : it.seen === null ? seen : it.seen;
    for (const [t, raw] of [
      ['r', r],
      ['p', p],
    ] as const) {
      const v = sm2Track(raw);
      if (v === undefined) continue;
      const cell = (it[t] ??= { seed: undefined, seedAt: '', reviews: [] });
      if (cell.seed === undefined || laterTrack(v, cell.seed) === v) {
        cell.seed = v;
        cell.seedAt = hlc;
      }
    }
  }

  #imported(course: string, item: string, value: unknown): void {
    const k = course + '\u0000' + item,
      list = this.#imports.get(k);
    if (list) list.push(value);
    else this.#imports.set(k, [value]);
  }
  /** Was this record imported already, its keys in any order (another device's merge writes them in another)? */
  hasImport(course: string, item: string, value: unknown): boolean {
    const list = this.#imports.get(course + '\u0000' + item);
    if (!list) return false;
    const want = canonicalJson(value);
    return list.some(v => canonicalJson(v) === want);
  }

  /* ---------------- reading ---------------- */

  /** A track as the runtime reads it: the imported state as it was while no answer followed it, else FSRS's schedule
      (memoized per track: replayed only when it changed). */
  #track(cell: TrackCell): unknown {
    return this.#memo(cell).v;
  }
  #memo(cell: TrackCell): NonNullable<TrackCell['memo']> {
    const m = cell.memo;
    if (m && m.n === cell.reviews.length && m.seedAt === cell.seedAt && m.fsrs === this.#fsrs) return m;
    const seedLast = isObj(cell.seed) ? lastDayOf(cell.seed) : null;
    // the answers given after the imported state: a later day, or the same day once it was in the log
    const since =
      cell.seed === undefined ? cell.reviews : cell.reviews.filter(r => seedLast === null || r.day > seedLast || r.hlc > cell.seedAt);
    const replayed = since.length ? replayTrack(cell.seed, since, this.#fsrs) : null;
    return (cell.memo = { n: cell.reviews.length, seedAt: cell.seedAt, fsrs: this.#fsrs, v: replayed ?? cell.seed, replayed });
  }
  #itemOut(it: ItemCell): Json {
    const o: Json = { ...it.extra };
    if (it.seen !== null) o['seen'] = it.seen;
    for (const t of ['r', 'p'] as const) {
      const cell = it[t];
      if (cell) {
        const v = this.#track(cell);
        if (v !== undefined) o[t] = v;
      }
    }
    return o;
  }

  /** One track of an item now (undefined: never answered) — a copy, the caller may keep it. */
  track(course: string, lang: string, kind: ItemKind, key: string, track: TrackId): unknown {
    const L = this.#courses.get(course)?.langs.get(lang),
      it = (kind === 'word' ? L?.words : L?.glyphs)?.get(key),
      cell = it?.[track];
    const v = cell ? this.#track(cell) : undefined;
    return isObj(v) ? { ...v } : v;
  }

  /** A track FSRS-6 scheduled (it has an answer after its seed) — a copy; null: none (never answered, or only imported). */
  scheduled(course: string, lang: string, kind: ItemKind, key: string, track: TrackId): ScheduledTrack | null {
    const L = this.#courses.get(course)?.langs.get(lang),
      cell = (kind === 'word' ? L?.words : L?.glyphs)?.get(key)?.[track];
    const t = cell ? this.#memo(cell).replayed : null;
    return t ? { ...t } : null;
  }

  /** The course's settings or prefs as stored (undefined: none) — without building its records. */
  setting(course: string, key: SettingKey): unknown {
    const c = this.#courses.get(course)?.[key];
    return c ? settingValue(c) : undefined;
  }
  /** When the learner last set the course's settings or prefs on the log (an hlc; null: never — only imports, or nothing). */
  settingSetAt(course: string, key: SettingKey): string | null {
    const c = this.#courses.get(course)?.[key];
    if (!c) return null;
    let at = c.own?.at ?? '';
    for (const x of c.fields.values()) if (x.at > at) at = x.at;
    return at || null;
  }

  /** The course's records, as langcore toKV writes them (with prefs): `langcore.fromKV(C, records)` is the learner. */
  records(course: string): CourseRecords {
    const hit = this.#cache.get(course);
    if (hit) return hit;
    const c = this.#courses.get(course),
      out: CourseRecords = {};
    if (!c) return out;
    for (const key of ['settings', 'prefs'] as const) {
      const v = settingValue(c[key]);
      if (v !== undefined) out[key] = v;
    }
    for (const [code, L] of c.langs) {
      const node = (nid: string): Json => {
        const k = `lang:${code}:node:${nid}`;
        let r = out[k] as Json | undefined;
        if (!r) {
          r = { ...(L.nodes.get(nid) ?? {}), items: {} };
          out[k] = r;
        }
        return r;
      };
      for (const nid of L.nodes.keys()) node(nid);
      for (const [id, it] of L.words) if (it.node !== null) (node(it.node)['items'] as Json)[id] = this.#itemOut(it);
      for (const [nid, ch] of L.checks) node(nid)['check'] = ch;
      for (const [nid, st] of L.steps) node(nid)['steps'] = st;
      for (const [fid, f] of L.fns) out[`lang:${code}:fn:${fid}`] = f;
      if (L.script || L.glyphs.size) {
        const items: Json = {};
        for (const [k, it] of L.glyphs) items[k] = this.#itemOut(it);
        out[`lang:${code}:script`] = { ...(L.script ?? {}), items };
      }
    }
    this.#cache.set(course, out);
    return out;
  }

  /** The course's learner state in the runtime's shape (langcore fromKV of records(), before the course filters it). */
  learner(course: string): LearnerState {
    return learnerOf(this.records(course));
  }
}

/** JSON with every object's keys sorted: one text per logical value, whatever order its keys were written in. */
export function canonicalJson(x: unknown): string {
  return JSON.stringify(x, (_k, v: unknown) =>
    isObj(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map(k => [k, v[k]]),
        )
      : v,
  );
}

/** langcore fromKV without the course (every language kept, the settings as stored). */
export function learnerOf(records: CourseRecords): LearnerState {
  const L: LearnerState = { settings: records['settings'] ?? {}, prefs: records['prefs'] ?? {}, langs: {} };
  const lang = (code: string): LearnerState['langs'][string] => (L.langs[code] ??= { items: {}, fns: {}, checks: {}, steps: {} });
  for (const [k, v] of Object.entries(records)) {
    let m = /^lang:([^:]+):node:(.+)$/.exec(k);
    if (m?.[1] !== undefined && m[2] !== undefined) {
      const S = lang(m[1]),
        r = isObj(v) ? v : {};
      if (isObj(r['items'])) Object.assign(S.items, r['items']);
      if (r['check']) S.checks[m[2]] = r['check'];
      if (isObj(r['steps'])) S.steps[m[2]] = { ...r['steps'] };
      continue;
    }
    m = /^lang:([^:]+):fn:(.+)$/.exec(k);
    if (m?.[1] !== undefined && m[2] !== undefined) {
      lang(m[1]).fns[m[2]] = v;
      continue;
    }
    m = /^lang:([^:]+):script$/.exec(k);
    if (m?.[1] !== undefined && isObj(v)) lang(m[1]).script = { ...v, items: { ...(isObj(v['items']) ? v['items'] : {}) } };
  }
  return L;
}
