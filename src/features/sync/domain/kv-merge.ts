/**
 * Combining two copies of one key of the key/value channel (docs/SYNC.md §Key/value): this device's copy and the cloud's,
 * when both changed since they last agreed. Pure: the texts in, the combined text and whether something only this device
 * had may be dropped (`lost`: the caller keeps a restore point first).
 *
 *  • a Roadmap (a:curriculum:<id>): the newer copy, with the newest chapter plans of both (the Roadmaps' own merge, handed in);
 *  • 🔖 bookmarks and 🎬 the learner's media (a:bookmarks, a:usermedia:<subject>): per entry, the later change wins, a removal
 *    (a stamped tombstone) included (docs/BOOKMARKS.md);
 *  • 🌍 a language course (s:lang:<course>:…, docs/LANGUAGES.md §5.6): progress only grows (mergeLang);
 *  • any other record (a JSON object): every field of both, the newer copy wins where both set one;
 *  • anything else: the newer copy.
 */
import { textOf } from '../../../kernel/text.ts';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const parse = (s: string): unknown => {
  try {
    return JSON.parse(s) as unknown;
  } catch {
    // not JSON: the copy is plain text, combined as a whole (the newer one)
    return undefined;
  }
};

/** Two copies of a Roadmap record → `base` with the newer chapter plans of `other`, or null when nothing changes. */
export type CurriculumMerge = (key: string, base: string, other: string) => string | null;

export interface Merged {
  readonly value: string;
  /** Something only this device had may be dropped (a restore point is kept first). */
  readonly lost: boolean;
}

/** A word's (or a letter's) track: the later review wins; on the same day the one with more answers. */
function laterTrack(x: unknown, y: unknown): unknown {
  if (!isObj(x)) return y;
  if (!isObj(y)) return x;
  const lx = num(x['last']),
    ly = num(y['last']);
  if (lx !== ly) return lx > ly ? x : y;
  return num(x['reps']) + num(x['lapses']) >= num(y['reps']) + num(y['lapses']) ? x : y;
}

function mergeLangItem(a: unknown, b: unknown): unknown {
  if (!isObj(a)) return b;
  if (!isObj(b)) return a;
  const o: Obj = { ...b, ...a };
  if (a['seen'] != null && b['seen'] != null) o['seen'] = Math.min(num(a['seen']), num(b['seen']));
  for (const t of ['r', 'p']) {
    const v = laterTrack(a[t], b[t]);
    if (v) o[t] = v;
  }
  return o;
}

const mergeItems = (a: Obj, b: Obj): Obj => {
  const items: Obj = { ...(isObj(b['items']) ? b['items'] : {}) };
  for (const [id, it] of Object.entries(isObj(a['items']) ? a['items'] : {})) items[id] = mergeLangItem(it, items[id]);
  return items;
};

/**
 * Two copies of a language course's key (s:lang:<course>:…) → the combined record, or null for a key that is combined like
 * any record (its settings, its preferences). A lesson (…:node:<id>): every word's tracks, the best check and the most tries,
 * the earliest day of each stored step of the ladder (D22). The script stage (…:lang:<L>:script): per letter like words.
 * A grammar function's log (…:fn:<id>): every day, the fuller entry of a day, the last 60.
 */
export function mergeLang(k: string, a: Obj, b: Obj): Obj | null {
  if (/:node:[^:]+$/.test(k)) {
    const out: Obj = { ...b, ...a, items: mergeItems(a, b) };
    const ca = a['check'],
      cb = b['check'];
    if (isObj(ca) && isObj(cb)) {
      const n = num(ca['day']) >= num(cb['day']) ? ca : cb;
      out['check'] = { ...n, best: Math.max(num(ca['best']), num(cb['best'])), tries: Math.max(num(ca['tries']), num(cb['tries'])) };
    }
    if (isObj(a['steps']) || isObj(b['steps'])) {
      const steps: Obj = { ...(isObj(b['steps']) ? b['steps'] : {}) };
      for (const [x, d] of Object.entries(isObj(a['steps']) ? a['steps'] : {}))
        steps[x] = steps[x] == null ? d : Math.min(num(steps[x]), num(d));
      out['steps'] = steps;
    }
    return out;
  }
  if (/:lang:[^:]+:script$/.test(k)) return { ...b, ...a, items: mergeItems(a, b) };
  if (/:fn:[^:]+$/.test(k)) {
    const by = new Map<string, Obj>();
    for (const e of [
      ...(Array.isArray(b['log']) ? (b['log'] as unknown[]) : []),
      ...(Array.isArray(a['log']) ? (a['log'] as unknown[]) : []),
    ]) {
      if (!isObj(e)) continue;
      const day = String(e['day']),
        had = by.get(day);
      if (!had || num(e['n']) > num(had['n'])) by.set(day, e);
    }
    return {
      ...b,
      ...a,
      log: [...by.values()].sort((x, y) => num(x['day']) - num(y['day'])).slice(-60),
    };
  }
  return null;
}

/** Two copies of key `k` (texts) → the combined copy (`localNewer`: this device changed it after the cloud's version). */
export function mergeValue(k: string, local: string, remote: string, localNewer: boolean, curriculum?: CurriculumMerge): Merged {
  if (local === remote) return { value: local, lost: false };
  if (k.startsWith('a:curriculum:')) {
    const [nw, od] = localNewer ? [local, remote] : [remote, local];
    return { value: curriculum?.(k, nw, od) ?? nw, lost: !localNewer };
  }
  const a = parse(local),
    b = parse(remote);
  if ((k === 'a:bookmarks' || k.startsWith('a:usermedia:')) && isObj(a) && isObj(b)) {
    const out: Obj = { ...a };
    for (const [f, e] of Object.entries(b)) {
      const x = out[f];
      const upd = (v: unknown): string => (isObj(v) && v['upd'] ? textOf(v['upd']) : '');
      if (!x || upd(e) > upd(x)) out[f] = e;
    }
    return { value: JSON.stringify(out), lost: false };
  }
  if (k.startsWith('s:lang:') && isObj(a) && isObj(b)) {
    const m = mergeLang(k, a, b);
    if (m) return { value: JSON.stringify(m), lost: false };
  }
  if (isObj(a) && isObj(b)) {
    const out = localNewer ? { ...b, ...a } : { ...a, ...b };
    return { value: JSON.stringify(out), lost: Object.keys(a).some(f => JSON.stringify(out[f]) !== JSON.stringify(a[f])) };
  }
  return localNewer ? { value: local, lost: false } : { value: remote, lost: true };
}
