/* noema-academy — the rules of the Roadmap dialogs (src/features/roadmaps/ui/dialogs, docs/CURRICULUM.md): a new Roadmap's
   choices and checks, the planning's stages and status, subjects the learner already has on steps (the simple "suggest
   matches" by shared title words, no AI), a step's page ranges, the files of an imported map and their steps, the small
   picture of an imported map, the sources of a prepared step, and a Roadmap's settings. Pure: no DOM, no clock. */
import { childrenOf, order } from './graph.ts';
import type { Layout } from './graph.ts';
import type { MaterialFile, Roadmap, Step } from './model.ts';
import { prepared } from './work.ts';

/* ---------------- 🧭 a new Roadmap ---------------- */

/** How many steps are prepared ahead (the menus of a new Roadmap, an import and the settings). */
export const PREFETCH_CHOICES = [0, 1, 2, 3, 5, 8] as const;
/** How many applications a new Roadmap gets: [at least, at most]. */
export const APPS_CHOICES: readonly (readonly [number, number])[] = [
  [2, 4],
  [3, 6],
  [5, 8],
];
export const DEPTHS = ['standard', 'deep', 'exhaustive'] as const;
/** The AI that plans a Roadmap: the Claude app first (usually the cheapest), then the keys on this device. */
export const PROVIDERS = ['claudeapp', 'auto', 'claude', 'gemini'] as const;
export const DEFAULT_BUDGET = 8;

/** The language a new Roadmap starts in: the browser's when the Roadmaps know it, else English. */
export function defaultLanguage(browserLanguage: string | null | undefined, known: Readonly<Record<string, string>>): string {
  const two = (browserLanguage || 'en').slice(0, 2);
  return two in known ? two : 'en';
}

/** The AI picked for a new or imported Roadmap: the learner's setting (⚙️ Settings → Claude), else the Claude app when the
    learner syncs with the cloud or has no key, else the keys ("auto"). */
export function defaultProvider(pref: unknown, o: { cloud: boolean; anyKey: boolean }): string {
  if (typeof pref === 'string' && (PROVIDERS as readonly string[]).includes(pref)) return pref;
  return o.cloud || !o.anyKey ? 'claudeapp' : 'auto';
}

/** A step limit typed by the learner (at least 1; empty or not a number: the default). */
export const budgetOf = (v: string | number | null | undefined): number => Math.max(1, Number(v) || DEFAULT_BUDGET);

/** What the learner filled in "New Roadmap". */
export interface NewRoadmapDraft {
  readonly goal: string;
  readonly language: string;
  readonly learner: string;
  readonly depth: string;
  /** "2-4" · "3-6" · "5-8" */
  readonly apps: string;
  readonly scope: string;
  readonly constraints: string;
  readonly provider: string;
  readonly prefetch: number | string;
  readonly budget: number | string;
}

/** The AI needs a key that is not on this device (the Claude app needs none). */
export const keyMissing = (provider: string, keyReady: (provider: string) => boolean): boolean =>
  provider !== 'claudeapp' && !keyReady(provider);

/** What blocks building it: no goal yet, or an AI without its key on this device (null: it can be built). */
export function checkNewRoadmap(
  d: Pick<NewRoadmapDraft, 'goal' | 'provider'>,
  keyReady: (provider: string) => boolean,
): 'needGoal' | 'needKey' | null {
  if (d.goal.trim().length < 3) return 'needGoal';
  if (keyMissing(d.provider, keyReady)) return 'needKey';
  return null;
}

/** The options of the Roadmap's blank record (engine curriculum.blank). */
export interface BlankOptions {
  goal: string;
  language: string;
  learner: string;
  depth: string;
  apps: [number, number];
  scope: string;
  constraints: string;
  provider: string;
  prefetch: number;
  nodeBudget: number;
}

export function blankOptions(d: NewRoadmapDraft): BlankOptions {
  const [a1 = 3, a2 = 6] = d.apps.split('-').map(Number);
  return {
    goal: d.goal,
    language: d.language,
    learner: d.learner,
    depth: d.depth,
    apps: [a1, a2],
    scope: d.scope,
    constraints: d.constraints,
    provider: d.provider,
    prefetch: Number(d.prefetch),
    nodeBudget: budgetOf(d.budget),
  };
}

/* ---------------- 🧠 the planning's progress ---------------- */

export type StageKey = 'dag' | 'audit' | 'expand' | 'plan' | 'import';
export type StageState = 'done' | 'now' | 'wait' | '';
export interface StageView {
  readonly key: StageKey;
  readonly state: StageState;
  /** the mark before its name: ✅ done · ⏳ running · 💬 the Claude app works on it · ◻️ not yet */
  readonly mark: string;
}

/** The stages of a Roadmap's planning (an imported map: its import, then the plans) and where it is. */
export function buildStages(c: Pick<Roadmap, 'stage' | 'status'> & { readonly imported?: unknown }, running: boolean): StageView[] {
  const keys: StageKey[] = c.imported ? ['import', 'plan'] : ['dag', 'audit', 'expand', 'plan'];
  const i = keys.findIndex(k => k === c.stage),
    done = c.stage === 'done';
  return keys.map((key, j) => {
    const past = done || j < i,
      here = j === i;
    return {
      key,
      state: past ? 'done' : here ? (running ? 'now' : 'wait') : '',
      mark: past ? '✅ ' : here && running ? '⏳ ' : here && c.status === 'waiting' ? '💬 ' : '◻️ ',
    };
  });
}

export type BuildStatus = 'working' | 'attach' | 'ready' | 'waiting' | 'failed' | 'paused' | '';

/** The status line of the planning (running here: working, whatever the record says). */
export function buildStatus(c: Pick<Roadmap, 'status'>, running: boolean): BuildStatus {
  if (running) return 'working';
  const s = c.status ?? '';
  return s === 'attach' || s === 'ready' || s === 'waiting' || s === 'failed' || s === 'paused' ? s : '';
}

/** A share (0–1) as a CSS width (never localised). */
export const pct = (x: number | null | undefined): string => String(Math.round((x ?? 0) * 100)) + '%';

/** ▶ The learner is done attaching their subjects: the other steps are planned now — by the Claude app (the Roadmap is
    ready for it) or here (paused until the planning goes on). Changes c. → how it goes on. */
export function planNowPatch(c: Roadmap): 'app' | 'here' {
  delete c.attachFirst;
  if (c.provider === 'claudeapp') {
    if (c.status === 'attach') c.status = 'ready';
    return 'app';
  }
  c.status = 'paused';
  return 'here';
}

/* ---------------- 📦 subjects the learner already has, on steps (docs/CURRICULUM.md §9) ---------------- */

const STOP = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'your',
  'how',
  'what',
  'its',
  'introduction',
  'intro',
  'basics',
  'fundamentals',
  'part',
  'step',
  'course',
]); // i18n-ignore (words ignored when matching titles)

/** The words of a title that count when two titles are compared (lower case, no accents, no small or common words). */
export function titleWords(t: string | null | undefined): Set<string> {
  return new Set(
    (t ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9α-ωа-я]+/)
      .filter(w => w.length > 2 && !STOP.has(w)),
  );
}

/** How much two titles share (0–1). */
export function likeness(a: string, b: string): number {
  const A = titleWords(a),
    B = titleWords(b);
  if (!A.size || !B.size) return 0;
  let k = 0;
  for (const w of A) if (B.has(w)) k++;
  return k / Math.min(A.size, B.size);
}

/** A subject's place for the learner: on one step, on several, or on the Shelf. */
export type SubjectPlace =
  { readonly kind: 'shelf' } | { readonly kind: 'step'; readonly title: string } | { readonly kind: 'steps'; readonly n: number };

export function placeOf(on: readonly { readonly c: Pick<Roadmap, 'nodes'>; readonly nid: string }[]): SubjectPlace {
  const first = on[0];
  if (!first) return { kind: 'shelf' };
  return on.length === 1 ? { kind: 'step', title: first.c.nodes[first.nid]?.title ?? first.nid } : { kind: 'steps', n: on.length };
}

/** A subject in the learner's library, as the attach dialogs read it. */
export interface SubjectChoice {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly emoji?: string;
  readonly hidden?: boolean;
  readonly kind?: string;
}

/** Subjects that may teach a step: the learner's library without hidden ones and without language courses (they are
    studied on their own). */
export const attachable = <S extends SubjectChoice>(subjects: readonly S[]): S[] =>
  subjects.filter(s => !s.hidden && s.kind !== 'language' && !s.id.startsWith('lang:'));

/** The subjects matching what the learner typed (title and description). */
export function searchSubjects<S extends SubjectChoice>(subjects: readonly S[], term: string): S[] {
  const q = term.trim().toLowerCase();
  return subjects.filter(s => !q || (s.title + ' ' + (s.description ?? '')).toLowerCase().includes(q));
}

/** The Roadmaps a subject can be put on: those with steps whose graph is planned. */
export const roadmapsWithSteps = (list: readonly Roadmap[]): Roadmap[] =>
  list.filter(x => Object.keys(x.nodes).length && !['dag', 'audit', 'expand'].includes(x.stage ?? ''));

const stepText = (n: Step | undefined): string => (n ? n.title + ' ' + (n.summary ?? '') : '');

/** The step of a Roadmap a subject most likely teaches (shares at least half of its words; a step taught by another
    attached subject is never proposed). */
export function bestStepFor(c: Pick<Roadmap, 'nodes' | 'edges'>, subjectTitle: string): string | null {
  let best: string | null = null,
    score = -1;
  for (const id of order(c)) {
    const v = likeness(stepText(c.nodes[id]), subjectTitle);
    if (v > score) {
      score = v;
      best = id;
    }
  }
  return best && score >= 0.5 && !c.nodes[best]?.pack?.assigned ? best : null;
}

/** A row of "attach many": a step, its chosen subject ('' none) and whether it can change. */
export interface AttachRow {
  readonly id: string;
  readonly text: string;
  readonly value: string;
  readonly disabled: boolean;
}

/** ✨ Suggest matches: each subject not chosen yet goes to the free step that shares most of its words (at least half).
    → step id → subject id, the new choices only. */
export function suggestAttachments(
  rows: readonly AttachRow[],
  subjects: readonly Pick<SubjectChoice, 'id' | 'title'>[],
): Map<string, string> {
  const picked = new Map<string, string>(),
    used = new Set(rows.map(r => r.value).filter(Boolean));
  for (const s of subjects) {
    if (used.has(s.id)) continue;
    let best: AttachRow | null = null,
      bs = 0;
    for (const r of rows) {
      if (r.value || r.disabled || picked.has(r.id)) continue;
      const v = likeness(r.text, s.title);
      if (v > bs) {
        bs = v;
        best = r;
      }
    }
    if (best && bs >= 0.5) {
      picked.set(best.id, s.id);
      used.add(s.id);
    }
  }
  return picked;
}

/** The facts of the warning shown before a subject is attached to a step: only this step changes. */
export interface AttachWarning {
  /** the step has chapters (its plan is redone around the subject) · none yet (it is planned from the subject) */
  readonly redesign: boolean;
  /** a subject prepared for the step goes to the Shelf */
  readonly shelf: boolean;
  /** steps that come after it */
  readonly kids: number;
  /** the Roadmap is shared: the others see it */
  readonly shared: boolean;
}

export function attachWarning(c: Pick<Roadmap, 'nodes' | 'edges' | 'shared'>, nid: string): AttachWarning | null {
  const n = c.nodes[nid];
  if (!n) return null;
  return {
    redesign: !!n.chapters?.length,
    shelf: !!n.pack?.id && !n.pack.assigned && n.pack.status === 'ready',
    kids: childrenOf(c, nid).length,
    shared: !!c.shared && !c.shared.ended,
  };
}

/* ---------------- 📎 page ranges ---------------- */

/** "40–62", "40-62", "p. 40" → [40, 62] / [40, 40]; nothing readable → null (all pages). */
export function parsePageRange(v: string | null | undefined): [number, number] | null {
  const m = /(\d+)\s*(?:[-–—]\s*(\d+))?/.exec(v ?? '');
  if (!m) return null;
  const a = Number(m[1]);
  return [a, m[2] ? Number(m[2]) : a];
}

/** [40, 62] → "40–62", [40, 40] → "40", none → "". */
export const formatPageRange = (r: readonly [number, number] | null | undefined): string =>
  r ? (r[0] === r[1] ? String(r[0]) : `${String(r[0])}–${String(r[1])}`) : '';

/** The other steps of the Roadmap that read the same stored file. */
export function stepsSharingFile(c: Pick<Roadmap, 'nodes'>, stepId: string, f: Pick<MaterialFile, 'fileId'>): Step[] {
  if (!f.fileId) return [];
  return Object.values(c.nodes).filter(x => x.id !== stepId && (x.material?.files ?? []).some(f2 => f2.fileId === f.fileId));
}

/* ---------------- 📥 an imported map: its files and their steps ---------------- */

export interface FileTarget {
  id: string;
  range: [number, number] | null;
  how?: string;
}
/** high · medium · low · check · none */
export type Confidence = string;
/** Which steps a file of the material goes to (manual: the learner changed it, the automatic matching leaves it alone). */
export interface FileAssignment {
  targets: FileTarget[];
  how: string;
  confidence: Confidence;
  alts: string[];
  manual: boolean;
}
/** The automatic match of one file (engine curimport.matchFiles). */
export interface FileMatch<F> {
  readonly file: F;
  readonly targets: readonly FileTarget[];
  readonly confidence: Confidence;
  readonly alts?: readonly string[];
}

/** The automatic matches for the files the learner has not touched (their own choices stay, without steps that are gone). */
export function rematch<F>(A: Map<F, FileAssignment>, auto: readonly FileMatch<F>[], hasStep: ((id: string) => boolean) | null): void {
  for (const m of auto) {
    const a = A.get(m.file);
    if (a?.manual) {
      if (hasStep) a.targets = a.targets.filter(t => hasStep(t.id));
      continue;
    }
    A.set(m.file, {
      targets: m.targets.map(t => ({ ...t })),
      how: m.targets[0]?.how ?? '',
      confidence: m.confidence,
      alts: [...(m.alts ?? [])],
      manual: false,
    });
  }
}

/** A file given to one more step by the learner. → false when it already goes there. */
export function addFileTarget(a: FileAssignment | undefined, id: string): boolean {
  if (!a || a.targets.some(t => t.id === id)) return false;
  a.targets.push({ id, range: null });
  a.manual = true;
  a.confidence = 'high';
  a.how = a.how || 'you';
  return true;
}

export const NO_ASSIGNMENT: Readonly<FileAssignment> = Object.freeze({ targets: [], how: '', confidence: 'none', alts: [], manual: false });

/** How many files go to this step. */
export const filesOfStep = <F>(A: ReadonlyMap<F, FileAssignment>, id: string): number =>
  [...A.values()].filter(a => a.targets.some(t => t.id === id)).length;

export interface FileRow<F> {
  readonly f: F;
  readonly i: number;
  readonly a: FileAssignment;
}
/** The files as the three tabs list them: all, the automatic guesses to check, the files on no step. */
export function fileTabs<F>(
  files: readonly F[],
  A: ReadonlyMap<F, FileAssignment>,
): { all: FileRow<F>[]; check: FileRow<F>[]; unused: FileRow<F>[] } {
  const all = files.map((f, i) => ({ f, i, a: A.get(f) ?? { ...NO_ASSIGNMENT, targets: [], alts: [] } }));
  return {
    all,
    check: all.filter(x => x.a.targets.length && (x.a.confidence === 'check' || x.a.confidence === 'low') && !x.a.manual),
    unused: all.filter(x => !x.a.targets.length),
  };
}

/** A file of the material by its place in the folder the learner gave (else its name). */
export const relPath = (f: { readonly name: string; readonly webkitRelativePath?: string; readonly hint?: unknown }): string =>
  (typeof f.hint === 'string' && f.hint) || f.webkitRelativePath || f.name;

/** Files added once: the same path and size is the same file. → the new ones. */
export function addNewFiles<F extends { readonly name: string; readonly size: number; readonly webkitRelativePath?: string }>(
  files: F[],
  more: readonly F[],
): F[] {
  const added: F[] = [];
  for (const g of more)
    if (!files.some(x => relPath(x) === relPath(g) && x.size === g.size)) {
      files.push(g);
      added.push(g);
    }
  return added;
}

/** A hidden file of a folder (.DS_Store, .git/…): never material. */
export const hiddenPath = (p: string): boolean => /(^|\/)\./.test(p);

/** The files given to steps that still exist (the import's assignments). */
export function assignmentsOf<F>(
  files: readonly F[],
  A: ReadonlyMap<F, FileAssignment>,
  hasStep: (id: string) => boolean,
): { file: F; targets: FileTarget[] }[] {
  return files.map(file => ({ file, targets: (A.get(file)?.targets ?? []).filter(t => hasStep(t.id)) })).filter(a => a.targets.length);
}

/* ---------------- 🗺️ the small picture of an imported map ---------------- */

export const MINI = { NW: 158, NH: 44, GX: 30, GY: 10 } as const;
export interface MiniLayout {
  readonly width: number;
  readonly height: number;
  readonly at: Readonly<Record<string, { x: number; y: number }>>;
}
/** Where each step of the picture sits: the layout's columns left → right, each column centred. */
export function miniLayout(lt: Pick<Layout, 'cols'>): MiniLayout {
  const { NW, NH, GX, GY } = MINI;
  const rows = Math.max(1, ...lt.cols.map(c => c.length));
  const at: Record<string, { x: number; y: number }> = {};
  lt.cols.forEach((col, x) => {
    const off = ((rows - col.length) * (NH + GY)) / 2;
    col.forEach((id, y) => {
      at[id] = { x: 4 + x * (NW + GX), y: 4 + off + y * (NH + GY) };
    });
  });
  return { width: lt.cols.length * (NW + GX) + 8, height: rows * (NH + GY) + 8, at };
}
/** The curve from one step's right side to another's left side. */
export function miniEdge(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const { NW, NH } = MINI;
  const x1 = a.x + NW,
    y1 = a.y + NH / 2,
    x2 = b.x,
    y2 = b.y + NH / 2,
    mx = (x1 + x2) / 2;
  return `M${String(x1)},${String(y1)} C${String(mx)},${String(y1)} ${String(mx)},${String(y2)} ${String(x2)},${String(y2)}`;
}

/* ---------------- 📚 a step's sources ---------------- */

export interface PackSource {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly emoji?: string;
  readonly pages?: string;
  readonly [k: string]: unknown;
}
/** The part of a pack a step's sources read: its sources and which chapters each one is for. */
export interface PackWithSources {
  readonly sources?: { readonly sources?: readonly PackSource[]; readonly chapters?: Readonly<Record<string, string>> };
  readonly chapters?: readonly {
    readonly id?: string;
    readonly title?: string;
    readonly src?: string;
    readonly sources?: readonly { readonly id: string }[];
  }[];
}
/** The sources of the subject prepared for a step that are not the step's own files, each with the chapters it is for. */
export function packSources(
  p: PackWithSources | null,
  ownSrcIds: readonly (string | undefined)[],
): { source: PackSource; chapters: string[] }[] {
  const R = p?.sources ?? {};
  return (R.sources ?? [])
    .filter(s => !ownSrcIds.includes(s.id))
    .map(s => ({
      source: s,
      chapters: (p?.chapters ?? [])
        .filter(ch => (R.chapters?.[ch.id ?? ''] ?? ch.src) === s.id || (ch.sources ?? []).some(x => x.id === s.id))
        .map(ch => ch.title ?? ''),
    }));
}

/* ---------------- ⚙️ a Roadmap's settings ---------------- */

export interface RoadmapSettings {
  readonly prefetch: number;
  readonly nodeBudget: number;
  readonly provider: string;
  /** the learner reviews each step's plan before it is prepared */
  readonly review: boolean;
}

/** The settings saved on a Roadmap (changes cur): steps queued ahead for the Claude app are prepared here once another AI is
    chosen; a Roadmap moved to the Claude app while its graph was built here waits for it. */
export function applySettings(cur: Roadmap, s: RoadmapSettings): Roadmap {
  cur['prefetch'] = s.prefetch;
  cur['nodeBudget'] = budgetOf(s.nodeBudget);
  cur.provider = s.provider;
  cur['autoApprove'] = !s.review;
  if (cur.provider !== 'claudeapp')
    for (const n of Object.values(cur.nodes))
      if (n.pack?.status === 'app' && n.pack['auto']) n.pack = { ...n.pack, status: null, queuedAt: null };
  if (cur.provider === 'claudeapp' && cur.status === 'building') cur.status = 'waiting';
  return cur;
}

/** How the steps not prepared yet are re-planned: by the Claude app, with a Claude key, with Gemini, or not at all. */
export function replanHow(provider: string | undefined, picked: string | null): 'app' | 'claude' | 'gemini' | 'none' {
  if (provider === 'claudeapp') return 'app';
  return picked === 'claude' ? 'claude' : picked === 'gemini' ? 'gemini' : 'none';
}

/** The steps a whole re-plan changes (not prepared yet) and keeps. */
export function replanCounts(c: Pick<Roadmap, 'nodes'>): { todo: number; fixed: number } {
  const all = Object.values(c.nodes),
    todo = all.filter(n => !prepared(n)).length;
  return { todo, fixed: all.length - todo };
}
