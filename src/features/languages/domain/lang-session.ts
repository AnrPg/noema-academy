/**
 * The daily session (engine/langcore.js; docs/LANGUAGES.md §7.5): reviews due (grouped by concept across languages), the next
 * lesson of every path group (D9, D10), a new batch of words, one grammar function — then the steps the later sections add.
 *
 * Extension point: a section adds its step with registerSessionStep(step) when its module loads (P6: confusables side by side
 * and one polyglot item, §7.5, §9). A step pushes onto `steps` and returns the seconds it used; steps run in registration order.
 */
import { feasibility } from './lang-sentences.ts';
import { functionState, known } from './lang-learner.ts';
import type { Course, Known, Learner } from './lang-types.ts';

export const SECONDS = { review: 8, learn: 40, grammar: 300, extra: 120, lesson: 600 };

/** A step of the session plan. */
export type SessionPlanStep = { kind: string; [k: string]: unknown };
/** A step added by a later section: (C, L, steps so far, languages, known per language, day, the session's seconds) → seconds used. */
export type SessionStepFn = (
  C: Course,
  L: Learner,
  steps: SessionPlanStep[],
  langs: string[],
  K: Record<string, Known>,
  day: number | undefined,
  seconds: number,
) => number;
const SESSION_STEPS: SessionStepFn[] = [];
/** Adds a section's step to every session plan (after the core's four). */
export function registerSessionStep(step: SessionStepFn): void {
  if (!SESSION_STEPS.includes(step)) SESSION_STEPS.push(step);
}

/** The next lesson of every language, languages at the same lesson together (D10: the steps are parallel): [{kind:'lesson', node, step, langs}] */
export function nextLessons(
  C: Course,
  L: Learner,
  langs: readonly string[],
  K: Readonly<Record<string, Known>>,
): { kind: 'lesson'; node: string; step: number | null; langs: string[] }[] {
  const out: { kind: 'lesson'; node: string; step: number | null; langs: string[] }[] = [];
  for (const c of langs) {
    const nid = C.order.find(x => C.nodes[x]?.kind === 'lesson' && ['open', 'learning'].includes(String(K[c]?.nodes[x])));
    if (!nid) continue;
    const st = out.find(x => x.node === nid);
    if (st) st.langs.push(c);
    else out.push({ kind: 'lesson', node: nid, step: C.nodes[nid]?.step ?? null, langs: [c] });
  }
  return out.sort((a, b) => C.order.indexOf(a.node) - C.order.indexOf(b.node));
}

/** → {steps: [{kind:'review', items:[{lang, lex, track}]}, {kind:'lesson', node, path, langs}, {kind:'learn', node, concepts:[{concept, langs:[{lang, lex}]}]}, {kind:'grammar', lang, fn}], seconds} */
export function planSession(
  C: Course,
  L: Learner,
  { day, minutes = 30, languages }: { day?: number; minutes?: number; languages?: readonly string[] | null } = {},
): { day: number | undefined; steps: SessionPlanStep[]; seconds: number } {
  const langs = (languages || L.settings.languages).filter(c => C.lang[c]);
  let budget = minutes * 60;
  const steps: SessionPlanStep[] = [];
  const K: Record<string, Known> = {};
  for (const c of langs) K[c] = known(C, L, c);
  const kOf = (c: string): Known => K[c] as Known;
  // 1 · reviews due, grouped by concept across languages (the same idea in every language one after the other)
  const due: { lang: string; lex: string; track: 'r' | 'p'; due: number; concept: string }[] = [];
  for (const c of langs)
    for (const [id, it] of Object.entries(L.langs[c]?.items || {}))
      for (const tr of ['r', 'p'] as const) {
        const t = it[tr];
        if (t && day !== undefined && t.due <= day)
          due.push({ lang: c, lex: id, track: tr, due: t.due, concept: (C.lang[c]?.lex[id]?.senses || [])[0] || id });
      }
  due.sort(
    (a, b) =>
      a.due - b.due ||
      (a.concept < b.concept ? -1 : a.concept > b.concept ? 1 : 0) ||
      langs.indexOf(a.lang) - langs.indexOf(b.lang) ||
      (a.track < b.track ? -1 : 1),
  );
  const order: string[] = [],
    byConcept: Record<string, typeof due> = {};
  for (const d of due) {
    let g = byConcept[d.concept];
    if (!g) {
      g = byConcept[d.concept] = [];
      order.push(d.concept);
    }
    g.push(d);
  }
  const reviews: typeof due = [];
  for (const cid of order) {
    const g = byConcept[cid] || [];
    if (budget < g.length * SECONDS.review) break;
    reviews.push(...g);
    budget -= g.length * SECONDS.review;
  }
  if (reviews.length) steps.push({ kind: 'review', items: reviews.map(({ lang, lex, track }) => ({ lang, lex, track })) });
  // 2 · the foundations (D9, D10): the next lesson of every path group
  const lessons = nextLessons(C, L, langs, K);
  for (const st of lessons) {
    steps.push(st);
    budget -= SECONDS.lesson;
  }
  // 3 · a new batch: the first node (prerequisites first) still to learn in some language; its concepts in every language where it is open
  const batch = Math.max(1, L.settings.batch || 12);
  for (const nid of C.order) {
    if (budget < SECONDS.learn) break;
    const n = C.nodes[nid];
    if (!n || n.kind === 'lesson') continue; // lesson words are learned inside their lesson
    const open = langs.filter(c => ['open', 'learning'].includes(String(kOf(c).nodes[nid])));
    if (!open.length) continue;
    const concepts: { concept: string; langs: { lang: string; lex: string }[] }[] = [];
    const cs = n.concepts.slice().sort((a, b) => {
      const A = C.concepts[a],
        B = C.concepts[b];
      return (
        (A?.subgroup || '').localeCompare(B?.subgroup || '') ||
        (A?.tier as number) - (B?.tier as number) ||
        (A?.rank as number) - (B?.rank as number)
      );
    });
    const pushConcept = (key: string, entries: { lang: string; lex: string }[]): void => {
      if (entries.length && concepts.length < batch && budget >= SECONDS.learn) {
        concepts.push({ concept: key, langs: entries });
        budget -= SECONDS.learn;
      }
    };
    for (const cid of cs)
      pushConcept(
        cid,
        open.flatMap(c =>
          (C.lang[c]?.byConcept[cid] || [])
            .filter(id => kOf(c).state[id] === 'ready')
            .slice(0, 1)
            .map(id => ({ lang: c, lex: id })),
        ),
      );
    for (const c of open)
      for (const id of C.lang[c]?.byNode[nid] || [])
        if (!(C.lang[c]?.lex[id]?.senses || []).length && kOf(c).state[id] === 'ready') pushConcept(id, [{ lang: c, lex: id }]);
    if (concepts.length) {
      steps.push({ kind: 'learn', node: nid, concepts });
      break;
    }
  }
  // 4 · one grammar function: the first (by "after") that is ready or thin in some language and not mastered there
  if (budget >= SECONDS.grammar && !lessons.length) {
    // in the common order of the course (D13): where the function is taught, then by "after"
    const at: Record<string, number> = {};
    C.order.forEach((nid, i) => {
      const f = C.nodes[nid]?.functions || [];
      for (const x of Array.isArray(f) ? f : Object.values(f).flat()) if (!(x in at)) at[x] = i;
    });
    const fns = Object.keys(C.functions).sort(
      (a, b) =>
        (at[a] ?? 1e9) - (at[b] ?? 1e9) ||
        (C.functions[a]?.after || []).length - (C.functions[b]?.after || []).length ||
        a.localeCompare(b),
    );
    outer: for (const fid of fns)
      for (const c of langs) {
        if (functionState(C, L, c, fid) === 'mastered') continue;
        const f = feasibility(C, L, c, fid, { k: kOf(c), minSentences: 1 });
        if (f.state === 'ready' || f.state === 'thin') {
          steps.push({ kind: 'grammar', lang: c, fn: fid, feasibility: f.state });
          budget -= SECONDS.grammar;
          break outer;
        }
      }
  }
  // 5 · the steps of the later sections (P6: confusables side by side, one polyglot item, §7.5, §9)
  for (const step of SESSION_STEPS) budget -= step(C, L, steps, langs, K, day, minutes * 60);
  return { day, steps, seconds: minutes * 60 - budget };
}
