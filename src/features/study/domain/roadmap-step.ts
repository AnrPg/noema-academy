/**
 * The open subject on its Roadmap (docs/CURRICULUM.md): the step it is attached to, whether every step it teaches is still
 * locked (and what to master first), the next step after it, and the ladder of levels over it (its Roadmap's, else the
 * pack's own).
 */

export interface StepNode {
  readonly title?: string;
  readonly pack?: { readonly assigned?: boolean | { readonly from?: string; readonly at?: string } } | null;
}
export interface StepRoadmap {
  readonly id: string;
  readonly nodes: Readonly<Record<string, StepNode | undefined>>;
  readonly levels?: readonly unknown[];
}
export interface StepStatus {
  readonly open?: boolean;
  readonly mastered?: boolean;
  readonly parents?: readonly string[];
}
/** A step the subject is attached to. */
export interface SubjectStep<R extends StepRoadmap = StepRoadmap> {
  readonly c: R;
  readonly nid: string;
}
/** What the rules read of the Roadmaps (NoemaCore.roadmaps.curriculum). R: the Roadmaps as the source has them (the app's
    own records); the rules hand each back as they got it. */
export interface StepRoadmaps<R extends StepRoadmap = StepRoadmap> {
  stepsOf(subject: string): readonly SubjectStep<R>[];
  statuses(c: R): Readonly<Record<string, StepStatus | undefined>>;
  /** the steps in the map's order */
  order(c: R): readonly string[];
  /** the steps to study next */
  nextUp(c: R): readonly string[];
  /** a step's title as the learner reads it */
  titleOf(c: R, id: string): string;
}

/** { missing: the titles of the steps to master first } when every Roadmap step this subject teaches is still locked, else
    null. A subject of the learner's own attached to a step (📦) stays theirs: never locked. */
export function stepLock(R: StepRoadmaps, subject: string): { missing: string[] } | null {
  const on = R.stepsOf(subject)
    .filter(x => !x.c.nodes[x.nid]?.pack?.assigned)
    .map(x => ({ ...x, all: R.statuses(x.c) }))
    .filter(x => x.all[x.nid]);
  const x = on[0];
  if (!x || on.some(y => y.all[y.nid]?.open || y.all[y.nid]?.mastered)) return null;
  return { missing: (x.all[x.nid]?.parents ?? []).filter(p => !x.all[p]?.mastered).map(p => x.c.nodes[p]?.title || p) };
}

/** The next step of the Roadmap after this subject's (the step that needs it, else the next one up) → { title, href }. */
export function nextStep(R: StepRoadmaps, at: SubjectStep | null): { title: string; href: string } | null {
  if (!at) return null;
  const all = R.statuses(at.c),
    ord = R.order(at.c).filter(x => at.c.nodes[x]);
  const to = ord.find(x => (all[x]?.parents ?? []).includes(at.nid)) ?? R.nextUp(at.c).find(x => x !== at.nid);
  return to ? { title: R.titleOf(at.c, to), href: '#/map/' + encodeURIComponent(at.c.id) + '/' + encodeURIComponent(to) } : null;
}

/** A level as the study pages show it. */
export interface LadderLevel {
  readonly id: string;
  readonly order: number;
  readonly name: string;
}
/** The ladder of levels: names in the interface language (lang, then its language, then English, then any). */
export function levelLadder(levels: readonly unknown[] | null | undefined, lang: string): LadderLevel[] {
  const out: LadderLevel[] = [];
  (levels ?? []).forEach((l, i) => {
    if (!l || typeof l !== 'object') return;
    const x = l as { id?: unknown; order?: unknown; names?: Readonly<Record<string, string>>; name?: string };
    if (typeof x.id !== 'string' || !x.id) return;
    const names = x.names ?? {};
    out.push({
      id: x.id,
      order: typeof x.order === 'number' ? x.order : i,
      name: names[lang] || names[lang.split('-')[0] ?? lang] || names['en'] || Object.values(names)[0] || x.name || x.id,
    });
  });
  return out;
}
