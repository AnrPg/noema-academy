/**
 * What the learner model reads from the packs (beside the log): for each exercise its learnable (`lr`), chapter and type,
 * the error tags of its options (`whyTags`, parallel to `why`) and its exam trap; for each learnable the categories of its
 * knowledge points (map `cats`) and the points it needs. Built from a pack's chapters, defensively: a chapter without a
 * map, an exercise without `lr`, an old pack without tags are all fine (the model then knows less, never fails).
 */

/** The error tag of one option (CONTENT_SPEC "Error tags"): a failure subtype of the taxonomy and/or a misconception id. */
export interface OptionTag {
  readonly failure?: string;
  readonly misconception?: string;
}

export interface ExerciseInfo {
  readonly lr?: string;
  readonly chapter?: string;
  readonly type?: string;
  readonly whyTags?: readonly (OptionTag | null)[];
  /** an option exercise: how many options, and the right one(s) */
  readonly options?: number;
  readonly answers?: readonly number[];
  readonly trap?: { readonly option?: number; readonly misconception?: string };
}

export interface LearnableInfo {
  readonly cats: readonly string[];
  readonly chapter?: string;
}

export interface ContentIndex {
  readonly exercises: Readonly<Record<string, ExerciseInfo>>;
  readonly learnables: Readonly<Record<string, LearnableInfo>>;
}

export const EMPTY_CONTENT: ContentIndex = Object.freeze({ exercises: Object.freeze({}), learnables: Object.freeze({}) });

/** An exercise of a subject: under "subject|id" in an index of several subjects (mergeContent), else under its id. */
export const exerciseIn = (c: ContentIndex | undefined, subject: string, item: string): ExerciseInfo | undefined =>
  c?.exercises[`${subject}|${item}`] ?? c?.exercises[item];
export const learnableIn = (c: ContentIndex | undefined, subject: string, id: string): LearnableInfo | undefined =>
  c?.learnables[`${subject}|${id}`] ?? c?.learnables[id];

/** The indexes of several subjects as one, each key prefixed with its subject (ids of two subjects may be the same). */
export function mergeContent(bySubject: Readonly<Record<string, ContentIndex>>): ContentIndex {
  const exercises: Record<string, ExerciseInfo> = {},
    learnables: Record<string, LearnableInfo> = {};
  for (const [s, c] of Object.entries(bySubject)) {
    for (const [k, v] of Object.entries(c.exercises)) exercises[`${s}|${k}`] = v;
    for (const [k, v] of Object.entries(c.learnables)) learnables[`${s}|${k}`] = v;
  }
  return Object.freeze({ exercises: Object.freeze(exercises), learnables: Object.freeze(learnables) });
}

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? (x as unknown[]) : []);
const str = (x: unknown): string | undefined => (typeof x === 'string' && x !== '' ? x : undefined);

function tagOf(x: unknown): OptionTag | null {
  const t = obj(x);
  const failure = str(t['failure']),
    misconception = str(t['misconception']);
  if (!failure && !misconception) return null;
  return { ...(failure ? { failure } : {}), ...(misconception ? { misconception } : {}) };
}

/** The index of a pack's chapters (each a noema.chapter/v1 object; `map` its knowledge map when loaded). */
export function contentIndexOf(chapters: readonly unknown[]): ContentIndex {
  const exercises: Record<string, ExerciseInfo> = {};
  const learnables: Record<string, LearnableInfo> = {};
  for (const chIn of chapters) {
    const ch = obj(chIn);
    const chapter = str(ch['id']);
    const map = obj(ch['map']);
    const pointCats = new Map<string, string[]>();
    for (const p of list(map['points'])) {
      const id = str(obj(p)['id']);
      if (id)
        pointCats.set(
          id,
          list(obj(p)['cats']).filter((c): c is string => typeof c === 'string'),
        );
    }
    for (const l of list(map['learnables'])) {
      const id = str(obj(l)['id']);
      if (!id) continue;
      const cats = [...new Set(list(obj(l)['kp']).flatMap(k => (typeof k === 'string' ? (pointCats.get(k) ?? []) : [])))].sort();
      learnables[id] = { cats, ...(chapter ? { chapter } : {}) };
    }
    for (const eIn of list(ch['exercises'])) {
      const e = obj(eIn);
      const id = str(e['id']);
      if (!id) continue;
      const lr = str(e['lr']),
        type = str(e['type']);
      const tags = Array.isArray(e['whyTags']) ? list(e['whyTags']).map(tagOf) : undefined;
      const tr = obj(e['trap']);
      const option = typeof tr['option'] === 'number' ? tr['option'] : undefined;
      const misconception = str(tr['misconception']) ? `trap:${id}` : undefined;
      const options = Array.isArray(e['options']) ? list(e['options']).length : undefined;
      const answers =
        options === undefined
          ? []
          : (Array.isArray(e['answer']) ? list(e['answer']) : [e['answer']]).filter((a): a is number => typeof a === 'number');
      exercises[id] = {
        ...(lr ? { lr } : {}),
        ...(chapter ? { chapter } : {}),
        ...(type ? { type } : {}),
        ...(tags ? { whyTags: tags } : {}),
        ...(options !== undefined ? { options, answers } : {}),
        ...(option !== undefined || misconception
          ? { trap: { ...(option !== undefined ? { option } : {}), ...(misconception ? { misconception } : {}) } }
          : {}),
      };
    }
  }
  return { exercises, learnables };
}
