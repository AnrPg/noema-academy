/**
 * The parallel order (D13, docs/LANGUAGES.md §4.4.3) — a hard constraint across every language of every course: the
 * teaching path of each language and of each language type, and the subjects two paths teach in opposite orders (or a
 * circle through three or more paths). Formerly tools/validate_lang.py course_paths / order_conflicts.
 */
import { basename, type CourseTree, join } from './course-tree.ts';
import { arr, dicts, get, isObj, iter, pyStr, sorted, truthy, type Obj } from './py.ts';

/** D10: one path of foundation lessons per type */
export const TYPOLOGIES: ReadonlySet<string> = new Set(['isolating', 'agglutinating', 'fusional', 'polysynthetic']);

/** The grammar a lesson teaches in language L: its list, or "*" + the type's + the language's (§4.4.1). */
export function lessonFunctions(n: Obj, L: string | null, typ: unknown): unknown[] {
  const f = get(n, 'functions');
  if (!truthy(f)) return [];
  if (Array.isArray(f)) return (f as unknown[]).slice();
  const out: unknown[] = [];
  for (const k of ['*', typ, L]) for (const x of iter(typeof k === 'string' ? get(f, k) : undefined)) if (!out.includes(x)) out.push(x);
  return out;
}

/** Node ids, prerequisites first (stable by file order) — the order of teaching. */
export function topoOrder(nodes: ReadonlyMap<string, Obj>): string[] {
  const out: string[] = [],
    seen = new Set<string>();
  const visit = (x: string): void => {
    if (seen.has(x) || !nodes.has(x)) return;
    seen.add(x);
    for (const p of iter(get(nodes.get(x), 'prereqs'))) visit(pyStr(p));
    out.push(x);
  };
  for (const x of nodes.keys()) visit(x);
  return out;
}

/** Does node n apply to language L (of morphological type typ)? (§4.4) */
export const applies = (n: Obj, L: string | null, typ: unknown): boolean =>
  (!truthy(get(n, 'path')) || get(n, 'path') === typ) && (!truthy(get(n, 'langs')) || iter(get(n, 'langs')).includes(L));

export type Step = readonly [string, ReadonlySet<string>];
export type Path = readonly [string, readonly Step[]];

/** A file of a course, or a Python-like OSError / ValueError (course_paths reports either). */
export function strictJson(t: CourseTree, p: string): unknown {
  const raw = t.read(p);
  if (raw === null) throw new Error(`[Errno 2] No such file or directory: '${p}'`);
  return JSON.parse(raw) as unknown;
}

/** The teaching path of every language of the course at root, and the path of every language type (the path a language
    still to come would walk). An item is a subject — "node X", "grammar fn.Y", "word Z" (a concept) — in the step where
    the path teaches it first. */
export function coursePaths(t: CourseTree, root: string, label: string | null = null): Path[] {
  const J = (rel: string): unknown => strictJson(t, join(root, rel));
  const course = J('course.json');
  const nodes = new Map<string, Obj>();
  for (const n of dicts(get(J('core/nodes.json'), 'nodes'))) if (truthy(get(n, 'id'))) nodes.set(pyStr(get(n, 'id')), n);
  const name0 = label ?? (truthy(get(course, 'id')) ? pyStr(get(course, 'id')) : basename(root));
  const holders: [string, string | null, unknown][] = [];
  for (const L of arr(get(course, 'languages'))) {
    let typ: unknown;
    try {
      typ = get(J(`lang/${pyStr(L)}/language.json`), 'typology');
    } catch {
      continue; // a language without its language.json walks no path yet
    }
    holders.push([`${name0}/${pyStr(L)}`, pyStr(L), typ]);
  }
  for (const ty of sorted(TYPOLOGIES)) holders.push([`${name0}/${ty} type`, null, ty]);
  return pathsOf(nodes, holders);
}

/** The path of each holder [name, language (null: a type's path), type] over the nodes (by id, in file order). */
export function pathsOf(nodes: ReadonlyMap<string, Obj>, holders: readonly (readonly [string, string | null, unknown])[]): Path[] {
  const order = topoOrder(nodes);
  return holders.map(([name, L, typ]): Path => {
    const seen = new Set<string>(),
      steps: Step[] = [];
    for (const nid of order) {
      const n = nodes.get(nid);
      if (!n || !applies(n, L, typ)) continue;
      const g = new Set<string>([
        'node ' + nid,
        ...lessonFunctions(n, L, typ).map(f => 'grammar ' + pyStr(f)),
        ...iter(get(n, 'concepts')).map(c => 'word ' + pyStr(c)),
      ]);
      for (const x of seen) g.delete(x);
      for (const x of g) seen.add(x);
      steps.push([nid, g]);
    }
    return [name, steps];
  });
}

/** Pairs of subjects taught in opposite orders by two paths, then cycles through three or more paths (no common order
    exists at all). mine: report only conflicts that involve a path whose name starts with it. → [message] */
export function orderConflicts(paths: readonly Path[], mine: string | null = null, limit = 12): string[] {
  const pos = paths.map(([, steps]) => {
    const p = new Map<string, readonly [number, string]>();
    steps.forEach(([nid, g], i) => {
      for (const x of g) p.set(x, [i, nid]);
    });
    return p;
  });
  const found = new Map<string, string>();
  const at = (m: ReadonlyMap<string, readonly [number, string]>, x: string): readonly [number, string] => m.get(x) ?? [0, ''];
  for (let a = 0; a < paths.length; a++)
    for (let b = a + 1; b < paths.length; b++) {
      const pa = paths[a],
        pb = paths[b],
        A = pos[a],
        B = pos[b];
      if (!pa || !pb || !A || !B) continue;
      if (mine && !(pa[0].startsWith(mine) || pb[0].startsWith(mine))) continue;
      const common = [...A.keys()].filter(x => B.has(x)).sort((x, y) => at(A, x)[0] - at(A, y)[0] || at(B, x)[0] - at(B, y)[0]);
      let best: string | null = null,
        i = 0; // best: the item of an earlier step of A that comes latest in B
      while (i < common.length) {
        let j = i;
        const si = at(A, common[i] ?? '')[0];
        while (j < common.length && at(A, common[j] ?? '')[0] === si) j++;
        for (const y of common.slice(i, j))
          if (best !== null && at(B, y)[0] < at(B, best)[0]) {
            const key = JSON.stringify([best, y]);
            if (!found.has(key))
              found.set(
                key,
                `“${best}” comes before “${y}” in ${pa[0]} (${at(A, best)[1]} → ${at(A, y)[1]}) but after it in ${pb[0]} (${at(B, y)[1]} → ${at(B, best)[1]})`,
              );
          }
        for (const y of common.slice(i, j)) if (best === null || at(B, y)[0] > at(B, best)[0]) best = y;
        i = j;
      }
    }
  const msgs = [...found.values()];
  if (!msgs.length) {
    // no pair disagrees — but three paths can still go round in a circle (x < y, y < z, z < x)
    const succ = new Map<string, Set<string>>();
    const sep = (k: number, i: number): string => `\u0000step\u0000${k}\u0000${i}`;
    const add = (x: string, ys: Iterable<string>): void => {
      const s = succ.get(x) ?? new Set<string>();
      for (const y of ys) s.add(y);
      succ.set(x, s);
    };
    paths.forEach(([, steps], k) => {
      steps.forEach(([, g], i) => {
        for (const x of g) add(x, [sep(k, i)]);
        const next = steps[i + 1];
        add(sep(k, i), next ? next[1] : []);
      });
    });
    const state = new Map<string, number>();
    for (const start of [...succ.keys()]) {
      if (state.get(start)) continue;
      const stack: [string, Iterator<string>][] = [[start, (succ.get(start) ?? new Set<string>()).values()]];
      state.set(start, 1);
      const trail = [start];
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (!top) break;
        const [x, it] = top;
        const r = it.next();
        if (r.done) {
          state.set(x, 2);
          stack.pop();
          trail.pop();
          continue;
        }
        const nxt = r.value;
        if (state.get(nxt) === 1) {
          const cyc = trail.slice(trail.indexOf(nxt)).filter(z => !z.startsWith('\u0000step'));
          return [`no common order exists: ${[...cyc, cyc[0] ?? ''].join(' → ')} (each step of the circle comes from a different path)`];
        }
        if (!state.get(nxt)) {
          state.set(nxt, 1);
          stack.push([nxt, (succ.get(nxt) ?? new Set<string>()).values()]);
          trail.push(nxt);
        }
      }
    }
  }
  return [...msgs.slice(0, limit), ...(msgs.length > limit ? [`… and ${msgs.length - limit} more`] : [])];
}

/** The other language courses of the app: the course folders next to this one (library/languages/*). */
export function peerCourses(t: CourseTree, root: string): string[] {
  const me = t.abs(root);
  const up = me.replace(/\/[^/]*$/, '') || '/';
  const out: string[] = [];
  for (const d of t.isDir(up) ? sorted(t.list(up)) : []) {
    const p = join(up, d);
    if (t.abs(p) === me || !(t.isFile(join(p, 'course.json')) || t.isDir(join(p, 'course.json')))) continue;
    try {
      const c = strictJson(t, join(p, 'course.json'));
      if (isObj(c) && get(c, 'format') === 'noema.langcourse/v1') out.push(p);
    } catch {
      continue; // a course folder that cannot be read is not a peer (Python: except (OSError, ValueError): pass)
    }
  }
  return out;
}
