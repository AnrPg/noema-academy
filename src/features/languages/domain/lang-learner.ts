/**
 * The learner of a language course (ported from the deleted engine/langcore.js; docs/LANGUAGES.md §5): L, plain JSON — per language the items (two
 * spaced-repetition tracks per word: r recognition, p production; SM-2 at day granularity), the grammar functions' answer log,
 * the lesson checks and the ladder's steps (D22). Every state is derived from the tracks (nothing to drift). Stored one key per
 * (language, node) and per (language, function) by toKV / fromKV (§5.6).
 */
import { lessonFunctions } from './lang-course.ts';
import type { CheckResult, Course, FnState, Item, Known, KnownIds, Learner, LearnerLang, Loose, Track } from './lang-types.ts';

/** The learner's settings as newLearner takes them (every field optional). */
export type SettingsIn = Partial<Learner['settings']> | null | undefined;
type LearnerSettingsIn = Partial<Learner['settings']>;

const emptyLang = (): LearnerLang => ({ items: {}, fns: {}, checks: {}, steps: {} });

export function newLearner(C: Course, settings0?: SettingsIn): Learner {
  const settings = settings0 || {},
    defaults = C.data.course.defaults;
  const L: Learner = {
    course: C.id,
    settings: {
      languages: settings.languages || C.languages.slice(),
      depth: { ...(defaults?.depth || {}), ...(settings.depth || {}) },
      batch: settings.batch || defaults?.batch || 12,
      ...(settings.knows ? { knows: settings.knows } : {}),
      ...(settings.aiNotes ? { aiNotes: true } : {}),
      ...(settings.speaker ? { speaker: settings.speaker } : {}),
    },
    langs: {},
  }; // D19: the learner's choice of the explanation locale
  for (const code of C.languages) L.langs[code] = emptyLang();
  return L;
}
export const ensureLang = (L: Learner, code: string): LearnerLang => {
  const S = (L.langs[code] = L.langs[code] || emptyLang());
  const stored: Partial<LearnerLang> = S; // a learner stored before checks and steps existed has neither
  S.checks = stored.checks || {};
  S.steps = stored.steps || {};
  return S;
};

/** ≥ 0.8 passes a lesson (§5.2). */
export const PASS = 0.8;
/** The ladder of a lesson (D22): ① wl words: the lesson · ② wp words: practice · ③ tr theory: reading · ④ tp theory: practice (+ the check).
 *  Each step opens when the one before is done. wl, wp and tp are read from what the learner did (words introduced, both tracks practised, the check
 *  passed); only the reading of the theory is stored (steps[nid].tr = the day). → {steps: [{id, done, open}], next: id | null, done} for one language. */
export const LESSON_STEPS = ['wl', 'wp', 'tr', 'tp'];
export function lessonSteps(
  C: Course,
  L: Learner,
  code: string,
  nid: string,
): { steps: { id: string; done: boolean; open: boolean }[]; next: string | null; done: boolean } {
  const X = C.lang[code],
    S: Partial<LearnerLang> = L.langs[code] || {},
    ids = X?.byNode[nid] || [],
    items = S.items || {};
  const intro = ids.every(id => {
    const it = items[id];
    return it && (it.seen != null || it.r || it.p);
  });
  const practised =
    intro &&
    ids.every(id => {
      const it = items[id];
      return !!it?.r && !!it.p;
    });
  const passed = (S.checks?.[nid]?.best || 0) >= PASS;
  const done: Record<string, boolean> = { wl: intro || passed, wp: practised || passed, tr: !!S.steps?.[nid]?.tr || passed, tp: passed }; // a lesson passed before the ladder counts as all four done
  let open = true;
  const steps = LESSON_STEPS.map(id => {
    const st = { id, done: !!done[id], open };
    open = open && !!done[id];
    return st;
  });
  const next = steps.find(x => !x.done)?.id || null;
  return { steps, next, done: !next };
}
export function recordStep(C: Course, L: Learner, code: string, nid: string, step: string, day: number): Record<string, number> {
  const S = ensureLang(L, code),
    o = (S.steps[nid] = S.steps[nid] || {});
  if (o[step] == null) {
    o[step] = day;
    hook?.step(L, code, nid, step, day);
  }
  return o;
}
/** The result of a lesson check (§6.7): score 0…1. The best result counts; ≥ 0.8 passes the lesson (§5.2). */
export function recordCheck(C: Course, L: Learner, code: string, nid: string, score: number, day: number): CheckResult {
  if (C.nodes[nid]?.kind !== 'lesson') throw new Error(`${nid} is not a lesson`);
  const S = ensureLang(L, code),
    old: Partial<CheckResult> = S.checks[nid] || {};
  const r: CheckResult = { day, score: +score.toFixed(3), best: Math.max(old.best || 0, +score.toFixed(3)), tries: (old.tries || 0) + 1 };
  S.checks[nid] = r;
  hook?.check(L, code, nid, score, day);
  return r;
}

/* ---------- where the answers go besides L (ADR 053) ---------- */
/** An item the learner met or answered: a word (its lesson node) or a letter / character of the script stage. */
export interface ProgressRef {
  readonly lang: string;
  readonly kind: 'word' | 'glyph';
  readonly key: string;
  readonly node?: string;
  readonly day: number;
}
/**
 * The learner's progress kept elsewhere than in L: the app records every change as an event of the learning log and
 * schedules a track by FSRS-6 (src/features/languages/application/progress.ts progressHook, installed by the page's
 * composition). Each method gets the learner L it is about: a learner the app does not keep (a copy for a what-if) is
 * passed over by the hook. Without a hook (Node, the connector, the parity harness) L alone changes and SM-2 schedules.
 */
export interface ProgressHook {
  /** A word or letter met for the first time. */
  introduce(L: Learner, ref: ProgressRef): void;
  /** One answer on a track → the track to keep (scheduled by the hook), or null: SM-2 schedules it here. */
  review(L: Learner, ref: ProgressRef, track: 'r' | 'p', grade: Grade): Track | null;
  /** A lesson check's score 0–1. */
  check(L: Learner, code: string, nid: string, score: number, day: number): void;
  /** A ladder step done for the first time. */
  step(L: Learner, code: string, nid: string, step: string, day: number): void;
  /** A block of answers on a grammar function. */
  practise(L: Learner, code: string, fid: string, correct: number, total: number, day: number): void;
}
let hook: ProgressHook | null = null;
/** Installs the hook of the app (null: none, the default). */
export function setProgressHook(h: ProgressHook | null): void {
  hook = h;
}
/** The hook installed (null: none). */
export const progressHook = (): ProgressHook | null => hook;

/* ---------- spaced repetition (SM-2, day granularity), two tracks per item ---------- */
/** A track scheduled by FSRS-6 (ADR 053: it carries the memory s, d); its streak counts days with a right answer. */
const byDays = (t: Track): boolean => typeof t['s'] === 'number';
const GRADE: Readonly<Record<string, number>> = { true: 4, false: 1, again: 1, hard: 3, good: 4, easy: 5 };
/** A grade: true / false, again | hard | good | easy, or 0–5. */
export type Grade = boolean | string | number;
export function sm2(t: Partial<Track> | null | undefined, grade: Grade, day: number): Track {
  const q = typeof grade === 'number' ? grade : GRADE[String(grade)];
  if (q == null) throw new Error('unknown grade ' + String(grade));
  const s: Track = { reps: 0, ivl: 0, ease: 2.5, lapses: 0, streak: 0, due: day, ...(t || {}) };
  if (t && byDays(t as Track)) {
    // a track FSRS-6 scheduled (the progress closed now, ADR 053): its ease is derived from the FSRS difficulty (3.19 for a
    // new word answered good) and would stretch SM-2's intervals; SM-2 takes it back as its own track (P1-R1-10)
    s.ease = Math.min(Math.max(s.ease, 1.3), 2.5);
    delete s['s'];
    delete s['d'];
  }
  if (q < 3) {
    s.reps = 0;
    s.ivl = 1;
    s.streak = 0;
    if (t && (t.reps ?? 0) > 0) s.lapses++;
  } else {
    s.reps++;
    s.streak++;
    s.ivl = s.reps === 1 ? 1 : s.reps === 2 ? 3 : Math.max(s.ivl + 1, Math.round(s.ivl * s.ease));
  }
  s.ease = Math.max(1.3, +(s.ease + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)).toFixed(3));
  s.due = day + s.ivl;
  s.last = day;
  return s;
}
/** The item of a word in L, marked seen on the day when it was not (→ the item, and whether it was met only now). */
function seenWord(L: Learner, code: string, lexId: string, day: number): [Item, boolean] {
  const items = ensureLang(L, code).items;
  const it = (items[lexId] = items[lexId] || {}),
    fresh = it.seen == null;
  if (fresh) it.seen = day;
  return [it, fresh];
}
const wordRef = (C: Course, code: string, lexId: string, day: number): ProgressRef => {
  const node = C.lang[code]?.lex[lexId]?.node;
  return { lang: code, kind: 'word', key: lexId, day, ...(typeof node === 'string' ? { node } : {}) };
};
/** One answer on a track: scheduled by the hook when there is one that keeps L, else by SM-2. */
export function answerTrack(L: Learner, ref: ProgressRef, it: Item, track: 'r' | 'p', grade: Grade): Track {
  if (hook) {
    if (typeof grade !== 'number' && GRADE[String(grade)] == null) throw new Error('unknown grade ' + String(grade));
    const t = hook.review(L, ref, track, grade);
    if (t) return t;
  }
  return sm2(it[track], grade, ref.day);
}
/** Mark an item as introduced (seen) without a review. */
export function introduce(C: Course, L: Learner, code: string, lexId: string, day: number): Item {
  const [it, fresh] = seenWord(L, code, lexId, day);
  if (fresh && hook) hook.introduce(L, wordRef(C, code, lexId, day));
  return it;
}
/** One answer. track: 'r' (recognition) | 'p' (production); grade: true/false or again|hard|good|easy or 0–5. */
export function review(C: Course, L: Learner, code: string, lexId: string, track: string, grade: Grade, day: number): Item {
  if (!C.lang[code]?.lex[lexId]) throw new Error(`unknown word ${lexId} in ${code}`);
  if (track !== 'r' && track !== 'p') throw new Error('track must be r or p');
  const [it] = seenWord(L, code, lexId, day); // the answer's event says the word was met
  it[track] = answerTrack(L, wordRef(C, code, lexId, day), it, track, grade);
  return it;
}

/* ---------- states (always derived from the tracks — nothing to drift) ---------- */
export const ITEM_STATES = ['locked', 'ready', 'seen', 'learning', 'known_r', 'known_p', 'mastered'];
export const rank = (s: string | undefined): number => ITEM_STATES.indexOf(String(s));
/**
 * Known on this track (§5.1: learning → known_r, known_r → known_p). SM-2 (no hook): an interval of 3 days or more and the
 * last 2 answers right. FSRS-6 (ADR 053, on purpose): right on 2 days in a row — a word is known only after a right answer
 * on a later day than its first right one; more right answers the same day do not make it known (FSRS has no same-day
 * learning steps). Node states, the known sets R and P, D23's strict mode and the script stage all follow from this.
 */
export const trackKnown = (t: Track | undefined): boolean => !!t && t.streak >= 2 && (byDays(t) || t.ivl >= 3);
/** Mastered on this track (§5.1: known_p → mastered): an interval of 21 days or more, the last answer right. */
export const trackMastered = (t: Track | undefined): boolean => !!t && t.ivl >= 21 && t.streak >= 1;
export function itemState(
  C: Course,
  L: Learner,
  code: string,
  lexId: string,
  nodeStates?: Readonly<Record<string, string>> | null,
): string {
  const it = L.langs[code]?.items[lexId];
  const ns = (nodeStates || {})[String(C.lang[code]?.lex[lexId]?.node)];
  if (!it || (it.seen == null && !it.r && !it.p)) return ns && !['locked', 'skipped', 'unprepared'].includes(ns) ? 'ready' : 'locked'; // above the depth (§9.6) or not written yet: still locked
  if (!it.r && !it.p) return 'seen';
  if (!trackKnown(it.r)) return 'learning';
  if (!trackKnown(it.p)) return 'known_r';
  if (!trackMastered(it.p)) return 'known_p';
  return 'mastered';
}
const NODE_DONE = new Set(['known', 'mastered', 'skipped', 'passed']);
/** States of every node in one language: locked · open · learning · passed (a lesson whose check is passed, §5.2) · known · mastered
    · skipped (tier above the chosen depth) · unprepared (its words are not written yet in this language — it blocks what follows)
    · na (the node does not apply to this language: another path or other languages, D10 — passed through: done when its prerequisites are). */
export function nodeStates(C: Course, L: Learner, code: string): Record<string, string> {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  const out: Record<string, string> = {},
    done: Record<string, boolean> = {},
    depth = (L.settings.depth as LearnerSettingsIn['depth'])?.[code] ?? 3,
    checks = L.langs[code]?.checks || {};
  for (const nid of C.order) {
    const n = C.nodes[nid];
    if (!n) continue;
    const pre = (n.prereqs || []).filter(p => C.nodes[p]),
      ready = pre.every(p => done[p]);
    if (!X.applies[nid]) {
      out[nid] = 'na';
      done[nid] = ready;
      continue;
    }
    if (n.kind === 'field' && (n.tier as number) > depth) {
      out[nid] = 'skipped';
      done[nid] = true;
      continue;
    }
    if (!X.prepared[nid]) {
      out[nid] = 'unprepared';
      done[nid] = false;
      continue;
    }
    if (!ready) {
      out[nid] = 'locked';
      done[nid] = false;
      continue;
    }
    const ids = X.byNode[nid] || [],
      lesson = n.kind === 'lesson';
    const st = ids.map(id => itemState(C, L, code, id, { [nid]: 'open' }));
    const share = (s: string): number => st.filter(x => rank(x) >= rank(s)).length / st.length;
    const passed = lesson && (checks[nid]?.best || 0) >= PASS && st.every(x => rank(x) >= rank('seen'));
    let state: string;
    if (!ids.length)
      state = lesson ? (passed ? 'passed' : checks[nid] ? 'learning' : 'open') : 'known'; // nothing to learn (all absent) / a grammar-only lesson
    else if (share('mastered') >= 0.9 && (!lesson || passed)) state = 'mastered';
    else if (share('known_r') >= 0.9 && share('known_p') >= 0.7 && (!lesson || passed)) state = 'known';
    else if (passed) state = 'passed';
    else if (st.every(x => x === 'ready') && !checks[nid]) state = 'open';
    else state = 'learning';
    out[nid] = state;
    done[nid] = NODE_DONE.has(state);
  }
  return out;
}
export const nodeState = (C: Course, L: Learner, code: string, nid: string): string | undefined => nodeStates(C, L, code)[nid];
/** The known sets of one language (§5.3): R = state ≥ learning, P = state ≥ known_r. Sets of lexeme ids. */
export function known(C: Course, L: Learner, code: string): Known {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  const ns = nodeStates(C, L, code),
    R: KnownIds = new Set(),
    P: KnownIds = new Set(),
    state: Record<string, string> = {};
  for (const id of Object.keys(X.lex)) {
    const s = (state[id] = itemState(C, L, code, id, ns));
    if (rank(s) >= rank('learning')) R.add(id);
    if (rank(s) >= rank('known_r')) P.add(id);
  }
  // D23: while any foundation lesson (S00–S18) is not done in this language, sentences use only words the learner has practised
  const found = C.order.filter(n => C.nodes[n]?.stage === 'foundations' && X.applies[n]),
    strict = found.some(n => !['known', 'mastered', 'passed', 'skipped', 'unprepared', 'na'].includes(String(ns[n])));
  if (strict) R.strict = P.strict = true;
  return { R, P, state, nodes: ns, strict };
}
/** The state of a concept in a language (for the flag dot): the best state of its words; 'absent' when the language has no word. */
export function conceptState(C: Course, L: Learner, code: string, cid: string, k0?: Known | null): string {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  if (X.absent[cid]) return 'absent';
  const ids = X.byConcept[cid] || [],
    k = k0 || known(C, L, code);
  return ids.reduce<string>((best, id) => (rank(k.state[id]) > rank(best) ? String(k.state[id]) : best), 'locked');
}

/* ---------- grammar functions ---------- */
/** Record a block of answers on a function: n answers, c correct, on a day. */
export function practiceFunction(C: Course, L: Learner, code: string, fid: string, correct: number, total: number, day: number): FnState {
  const fns = ensureLang(L, code).fns;
  const f = (fns[fid] = fns[fid] || { log: [] });
  const last = f.log[f.log.length - 1];
  if (last && last.day === day) {
    last.c += correct;
    last.n += total;
  } else f.log.push({ day, c: correct, n: total });
  if (f.log.length > 60) f.log.splice(0, f.log.length - 60);
  hook?.practise(L, code, fid, correct, total, day);
  return f;
}
/** new → practicing → solid (≥ 2 days, ≥ 10 answers, ≥ 80 % over the last two days) → mastered (≥ 3 days over ≥ 7 days, ≥ 85 % on each of the last three). */
export function functionState(C: Course, L: Learner, code: string, fid: string): string {
  const log = L.langs[code]?.fns[fid]?.log || [];
  if (!log.length) return 'new';
  const acc = (e: { c: number; n: number }): number => (e.n ? e.c / e.n : 0);
  const last3 = log.slice(-3),
    last2 = log.slice(-2);
  const a = last3[0],
    c = last3[2];
  if (a && c && last3.length === 3 && c.day - a.day >= 7 && last3.every(e => acc(e) >= 0.85 && e.n >= 5)) return 'mastered';
  const n2 = last2.reduce((s, e) => s + e.n, 0),
    c2 = last2.reduce((s, e) => s + e.c, 0);
  if (last2.length === 2 && n2 >= 10 && c2 / n2 >= 0.8) return 'solid';
  return 'practicing';
}

/** D26: a grammar function counts as taught to the learner once its lesson's theory is read (step tr) or the lesson is passed; a
 *  function no lesson of the language teaches never hides anything. */
export function fnTaught(C: Course, L: Learner | null | undefined, code: string, fn: string): boolean {
  const nid = C.order.find(n => C.nodes[n]?.kind === 'lesson' && C.lang[code]?.applies[n] && lessonFunctions(C, code, n).includes(fn));
  if (!nid) return true;
  const S: Partial<LearnerLang> = L?.langs[code] || {};
  return !!S.steps?.[nid]?.tr || (S.checks?.[nid]?.best || 0) >= PASS;
}

/* ---------- storage: one key per (language, node) and per (language, function) (§5.6) ---------- */
/** The stored records of a learner: settings, lang:<code>:node:<nid> {items, check?, steps?}, lang:<code>:fn:<fid>, lang:<code>:script. */
export type LearnerKV = Record<string, unknown>;
interface NodeRecord {
  items: Record<string, Item>;
  check?: CheckResult;
  steps?: Record<string, number>;
}
export function toKV(C: Course, L: Learner): LearnerKV {
  const kv: LearnerKV = { settings: L.settings };
  const nodeRec = (k: string): NodeRecord => {
    const r = (kv[k] as NodeRecord | undefined) || { items: {} };
    kv[k] = r;
    return r;
  };
  for (const [code, S] of Object.entries(L.langs)) {
    const X = C.lang[code];
    if (!X) continue;
    for (const [id, it] of Object.entries(S.items)) {
      const n = X.lex[id]?.node;
      if (!n) continue;
      nodeRec(`lang:${code}:node:${n}`).items[id] = it;
    }
    for (const [fid, f] of Object.entries(S.fns)) kv[`lang:${code}:fn:${fid}`] = f;
    for (const [nid, ch] of Object.entries((S.checks as LearnerLang['checks'] | undefined) || {}))
      nodeRec(`lang:${code}:node:${nid}`).check = ch;
    for (const [nid, st] of Object.entries((S.steps as LearnerLang['steps'] | undefined) || {}))
      nodeRec(`lang:${code}:node:${nid}`).steps = st; // D22: the ladder's stored step
    if (S.script && Object.keys(S.script.items || {}).length) kv[`lang:${code}:script`] = S.script; // the script stage (§5.5)
  }
  return kv;
}
export function fromKV(C: Course, kv: LearnerKV): Learner {
  const L = newLearner(C, (kv.settings as SettingsIn) || {});
  for (const [k, v0] of Object.entries(kv)) {
    const v = v0 as (Partial<NodeRecord> & Loose) | null;
    let m = /^lang:([^:]+):node:(.+)$/.exec(k);
    if (m && C.lang[String(m[1])]) {
      const code = String(m[1]),
        nid = String(m[2]);
      Object.assign(ensureLang(L, code).items, v?.items || {});
      if (v?.check) ensureLang(L, code).checks[nid] = v.check;
      if (v?.steps && typeof v.steps === 'object') ensureLang(L, code).steps[nid] = { ...v.steps };
      continue;
    }
    m = /^lang:([^:]+):fn:(.+)$/.exec(k);
    if (m && C.lang[String(m[1])]) ensureLang(L, String(m[1])).fns[String(m[2])] = v as unknown as FnState;
    m = /^lang:([^:]+):script$/.exec(k);
    if (m && C.lang[String(m[1])] && v && typeof v === 'object')
      ensureLang(L, String(m[1])).script = { ...v, items: { ...((v.items as Loose | undefined) || {}) } };
  }
  return L;
}
