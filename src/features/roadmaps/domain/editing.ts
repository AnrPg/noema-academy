/* noema-academy — editing a Roadmap's map by hand (docs/CURRICULUM.md §4, §9): a step's texts, role and links, a new step, a
   removed one (its prerequisites bridged to its dependents), which links keep the graph acyclic, what a subject attached to
   a step brings, the pages of a learner's file that belong to a step, and the placement test drawn from a step's own pack.
   Pure: a refusal is a code the application words in the learner's language; every time is an argument. */
import { outlineOf, type OutlineChapter } from './agents.ts';
import { topo } from './graph.ts';
import { stampAfter } from './i18n.ts';
import type { Edge, MaterialFile, PlannedChapter, Roadmap, Step, StepPack } from './model.ts';
import { PART, ROLES } from './model.ts';
import { planLocked } from './work.ts';

/** A step's subject is prepared or being prepared: its material and plan are fixed. */
export const generated = (n: Step | null | undefined): boolean => n?.pack?.status === 'ready' || n?.pack?.status === 'generating';

/** A step id from a title: lower-case ASCII words joined by "_" (at most 36 characters), "step" when none is left. */
export const slug = (t: unknown): string =>
  (typeof t === 'string' ? t : '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36) || 'step';

/** Would these edges keep the graph acyclic? */
export const acyclicWith = (c: Pick<Roadmap, 'nodes'>, edges: readonly Edge[]): boolean => !!topo(Object.keys(c.nodes), edges).order;

const closure = (c: Pick<Roadmap, 'edges'>, id: string, from: 'from' | 'to'): Set<string> => {
  const to = from === 'from' ? 'to' : 'from';
  const s = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of c.edges)
      if (s.has(e[from]) && !s.has(e[to])) {
        s.add(e[to]);
        grew = true;
      }
  }
  return s;
};
/** Every step that may become a prerequisite of `id` (not itself, not one of its dependents). */
export const possibleParents = (c: Pick<Roadmap, 'nodes' | 'edges'>, id: string): string[] => {
  const down = closure(c, id, 'from');
  return Object.keys(c.nodes).filter(x => !down.has(x));
};
/** Every step that may depend on `id` (not itself, not one of its prerequisites). */
export const possibleChildren = (c: Pick<Roadmap, 'nodes' | 'edges'>, id: string): string[] => {
  const up = closure(c, id, 'to');
  return Object.keys(c.nodes).filter(x => !up.has(x));
};

/** Why a step's texts or links cannot change. */
export type EditRefusal = 'stepNotFound' | 'planLocked' | 'loop' | 'needName';

/** A change of a step: chapters and learning goals only before it is generated; the rest always. */
export interface StepPatch {
  title?: unknown;
  summary?: unknown;
  role?: string;
  learningGoals?: readonly unknown[];
  chapters?: readonly { ref?: string; title?: unknown; goals?: readonly unknown[]; coverage?: readonly unknown[]; material?: unknown }[];
  parents?: readonly string[];
  children?: readonly string[];
}

/** The reason a link of the learner's carries (data for the planner, never shown). */
const BY_YOU = 'Added by you'; // i18n-ignore (a link's reason: data for the planner, not shown)
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Change a step (mutates c) → the fields whose own words changed (their translations no longer fit), or a refusal.
    stamp: the chapter refs' suffix of new chapters (base 36 time); nowIso: the step's `edited`. */
export function patchStep(
  c: Roadmap,
  id: string,
  patch: StepPatch,
  { nowIso, stamp }: { nowIso: string; stamp: string },
): { ok: true; changed: string[] } | { error: EditRefusal } {
  const n = c.nodes[id];
  if (!n) return { error: 'stepNotFound' };
  if ((patch.chapters || patch.learningGoals) && planLocked(n)) return { error: 'planLocked' };
  let edges = c.edges;
  const why = (from: string, to: string): string => c.edges.find(e => e.from === from && e.to === to)?.why || BY_YOU;
  if (patch.parents) {
    const ps = [...new Set(patch.parents)].filter(p => c.nodes[p] && p !== id);
    edges = [...edges.filter(e => e.to !== id), ...ps.map(p => ({ from: p, to: id, why: why(p, id) }))];
  }
  if (patch.children) {
    const ks = [...new Set(patch.children)].filter(k => c.nodes[k] && k !== id);
    edges = [...edges.filter(e => e.from !== id), ...ks.map(k => ({ from: id, to: k, why: why(id, k) }))];
  }
  if (!acyclicWith(c, edges)) return { error: 'loop' };
  c.edges = edges;
  const before = { title: n.title, summary: n.summary, goals: JSON.stringify(n.learningGoals), chapters: JSON.stringify(n.chapters) };
  if (patch.title != null) {
    const t = text(patch.title).trim();
    if (!t) return { error: 'needName' };
    n.title = t.slice(0, 120);
  }
  if (patch.summary != null) n.summary = text(patch.summary).trim();
  if (patch.role && (ROLES as readonly string[]).includes(patch.role)) {
    n.role = patch.role;
    n.part = PART[patch.role] ?? 'prereq';
  }
  if (patch.learningGoals) n.learningGoals = patch.learningGoals.map(x => text(x).trim()).filter(Boolean);
  if (patch.chapters)
    n.chapters = patch.chapters
      .filter(ch => text(ch.title).trim())
      .map((ch, i): PlannedChapter => ({
        ref: ch.ref || 'c' + String(i + 1) + '_' + stamp,
        title: text(ch.title).trim(),
        goals: (ch.goals ?? []).map(text).filter(Boolean),
        coverage: (ch.coverage ?? []).map(text).filter(Boolean),
        ...(ch.material ? { material: text(ch.material) } : {}),
      }));
  const changed = (
    [
      ['title', n.title !== before.title],
      ['summary', n.summary !== before.summary],
      ['learningGoals', JSON.stringify(n.learningGoals) !== before.goals],
      ['chapters', JSON.stringify(n.chapters) !== before.chapters],
    ] as const
  )
    .filter(x => x[1])
    .map(x => x[0]);
  n.edited = nowIso;
  return { ok: true, changed };
}

/** A new step of the learner's (mutates c) → its id, or 'loop' when its links would close a circle. */
export function addStep(
  c: Roadmap,
  o: { title: unknown; summary?: string; role?: string; parents?: readonly string[]; children?: readonly string[] },
): { ok: true; id: string } | { error: 'loop' } {
  const role = o.role ?? 'foundation';
  let id = slug(o.title);
  while (c.nodes[id]) id += '_x';
  const edges = [
    ...c.edges,
    ...(o.parents ?? []).filter(p => c.nodes[p]).map(p => ({ from: p, to: id, why: BY_YOU })),
    ...(o.children ?? []).filter(k => c.nodes[k]).map(k => ({ from: id, to: k, why: BY_YOU })),
  ];
  c.nodes[id] = {
    id,
    title: text(o.title).trim(),
    summary: o.summary ?? '',
    role,
    part: PART[role] ?? 'prereq',
    chapters: [],
    learningGoals: [],
    added: 'user',
  };
  if (!acyclicWith(c, edges)) {
    Reflect.deleteProperty(c.nodes, id);
    return { error: 'loop' };
  }
  c.edges = edges;
  return { ok: true, id };
}

/** Take a step off the map (mutates c) → the step. bridge: its prerequisites become prerequisites of its dependents. */
export function removeStep(c: Roadmap, id: string, bridge: boolean): Step | null {
  const n = c.nodes[id];
  if (!n) return null;
  const ps = c.edges.filter(e => e.to === id).map(e => e.from),
    ks = c.edges.filter(e => e.from === id).map(e => e.to);
  c.edges = c.edges.filter(e => e.from !== id && e.to !== id);
  if (bridge)
    for (const p of ps)
      for (const k of ks)
        if (!c.edges.some(e => e.from === p && e.to === k)) c.edges.push({ from: p, to: k, why: `Through “${n.title}” (removed)` }); // i18n-ignore (a link's reason: data, not shown)
  Reflect.deleteProperty(c.nodes, id);
  const paths = c.paths ?? {};
  for (const k of ['minimal', 'deep'] as const) paths[k] = (paths[k] ?? []).filter(x => x !== id);
  c.paths = paths;
  return n;
}

/* ---------- 📦 subjects attached to steps ---------- */

/** Can a subject be attached to this step? → null | 'missing' | 'generating'. */
export const assignBlock = (n: Step | null | undefined): 'missing' | 'generating' | null =>
  !n ? 'missing' : n.pack?.status === 'generating' ? 'generating' : null;

/* i18n-ignore-start */
/** The same in English words, for Claude (the connector) → null or why not. */
export function cannotAssign(_c: unknown, n: Step | null | undefined): string | null {
  const why = assignBlock(n);
  return why === 'missing'
    ? 'Step not found.'
    : why === 'generating'
      ? 'This step is being prepared right now — wait until it is ready, or stop it first.'
      : null;
}
/* i18n-ignore-end */

/** A subject pack as a Roadmap step reads it. */
export interface SubjectPack {
  version?: string | null;
  subject?: { id?: string; title?: string; description?: string; [k: string]: unknown };
  chapters: { id?: string; title?: string; sections?: { id: string }[]; exercises?: Record<string, unknown>[]; [k: string]: unknown }[];
  sources?: { sources?: Record<string, unknown>[]; [k: string]: unknown };
  curriculum?: { id: string; node: string };
  [k: string]: unknown;
}
/** Is this a subject pack (an object with a list of chapters)? */
export const isSubjectPack = (x: unknown): x is SubjectPack =>
  !!x && typeof x === 'object' && Array.isArray((x as { chapters?: unknown }).chapters);

/** What a step keeps of its subject: the sections and how many exercises and chapters (what the plan follows) + its outline. */
export function packSummary(pack: SubjectPack): {
  version: string | null;
  sections: string[];
  exercises: number;
  chapters: number;
  outline: OutlineChapter[];
} {
  const chapters = pack.chapters;
  return {
    version: pack.version ?? null,
    sections: chapters.flatMap(ch => (ch.sections ?? []).map(x => x.id)),
    exercises: chapters.reduce((a, ch) => a + (ch.exercises ?? []).length, 0),
    chapters: chapters.length,
    outline: outlineOf(pack),
  };
}
/** The part of a step's pack its plan follows (a pack may have no version at all). */
export const packSignature = (p: Partial<StepPack>): string =>
  JSON.stringify([p.sections ?? [], p.exercises ?? 0, p.chapters ?? 0, p.outline ?? []]);

/** Mark a step for a new plan (mutates): only this step; a finished Roadmap goes back to its plan stage. */
export function askReplan(c: Roadmap, n: Step, now: number): void {
  n.replan = true;
  n.replanAt = stampAfter(now, n.plannedAt, n.replanAt);
  n.planFrom = 'pack';
  Reflect.deleteProperty(n, 'reviewed');
  if (c.stage === 'done') c.stage = 'plan';
}

/* ---------- 📎 the learner's files of a step ---------- */

/** A page range [first, last] from what the learner typed (none: the whole file). */
export function pageRange(r: readonly unknown[] | null | undefined, clampFirst: boolean): [number, number] | null {
  if (!r?.[0]) return null;
  const a = Number(r[0]),
    b = Number(r[1] || r[0]);
  return clampFirst ? [Math.max(1, a), Math.max(a, b)] : [a, b];
}
/** The entries of a file's outline within a page range (at most 80). */
export function outlineIn(outline: unknown, range: readonly [number, number] | null): unknown[] {
  const o = Array.isArray(outline) ? (outline as { page?: number }[]) : [];
  return o.filter(x => !range || !x.page || (x.page >= range[0] && x.page <= range[1])).slice(0, 80);
}
/** Is a file of the Roadmap still used by a step? */
export const fileUsed = (c: Pick<Roadmap, 'nodes'>, fileId: string): boolean =>
  Object.values(c.nodes).some(n => (n.material?.files ?? []).some((f: MaterialFile) => f.fileId === fileId));

/* ---------- "I already know this": a placement test from the step's own pack ---------- */

export interface PlacementQuestion {
  q: string;
  options: string[];
  answer: number;
  explain: string;
}
interface PackExercise {
  type?: string;
  multi?: boolean;
  answer?: unknown;
  q?: string;
  options?: string[];
  explain?: string;
  section?: string;
}
/** Ten questions from a pack's single-answer multiple-choice and true/false exercises, spread over its sections; null when
    it has fewer than 8 of them. words: the two options of a true/false question. */
export function packTest(pack: SubjectPack | null, random: () => number, words: { yes: string; no: string }): PlacementQuestion[] | null {
  const pool = (pack?.chapters ?? []).flatMap(ch =>
    ((ch.exercises ?? []) as PackExercise[]).filter(e => (e.type === 'mcq' && !e.multi && Number.isInteger(e.answer)) || e.type === 'tf'),
  );
  if (pool.length < 8) return null;
  const by: Record<string, PackExercise[]> = {};
  for (const e of pool) (by[String(e.section)] ??= []).push(e);
  const groups = Object.values(by);
  const pick: PackExercise[] = [];
  for (let i = 0; pick.length < 10 && i < 200; i++) {
    const g = groups[i % groups.length] ?? [];
    const e = g.splice(Math.floor(random() * g.length), 1)[0];
    if (e) pick.push(e);
  }
  return pick.map(e =>
    e.type === 'tf'
      ? { q: e.q ?? '', options: [words.yes, words.no], answer: e.answer ? 0 : 1, explain: e.explain ?? '' }
      : { q: e.q ?? '', options: e.options ?? [], answer: Number(e.answer), explain: e.explain ?? '' },
  );
}
