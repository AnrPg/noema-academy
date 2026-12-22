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
  /** the learnables it is built on: those that teach a concept its concepts need (map concepts `needs`, by section) */
  readonly needs?: readonly string[];
  /** the learnables easily confused with it (map points `with`) */
  readonly with?: readonly string[];
  /** its exercises, in the chapter's order */
  readonly exercises?: readonly string[];
}

/** What a chapter has to repair with (E §8: material first, the LLM only when there is none). */
export interface ChapterMaterial {
  readonly tables: readonly ('compare' | 'summary' | 'breakdown')[];
  readonly playbooks: number;
  readonly pitfalls: number;
  readonly flashcards: number;
}

export interface ContentIndex {
  readonly exercises: Readonly<Record<string, ExerciseInfo>>;
  readonly learnables: Readonly<Record<string, LearnableInfo>>;
  readonly chapters?: Readonly<Record<string, ChapterMaterial>>;
}

export const EMPTY_CONTENT: ContentIndex = Object.freeze({ exercises: Object.freeze({}), learnables: Object.freeze({}) });

/** An exercise of a subject: under "subject|id" in an index of several subjects (mergeContent), else under its id. */
export const exerciseIn = (c: ContentIndex | undefined, subject: string, item: string): ExerciseInfo | undefined =>
  c?.exercises[`${subject}|${item}`] ?? c?.exercises[item];
export const learnableIn = (c: ContentIndex | undefined, subject: string, id: string): LearnableInfo | undefined =>
  c?.learnables[`${subject}|${id}`] ?? c?.learnables[id];
export const chapterIn = (c: ContentIndex | undefined, subject: string, id: string): ChapterMaterial | undefined =>
  c?.chapters?.[`${subject}|${id}`] ?? c?.chapters?.[id];

/** The indexes of several subjects as one, each key prefixed with its subject (ids of two subjects may be the same). */
export function mergeContent(bySubject: Readonly<Record<string, ContentIndex>>): ContentIndex {
  const exercises: Record<string, ExerciseInfo> = {},
    learnables: Record<string, LearnableInfo> = {};
  const chapters: Record<string, ChapterMaterial> = {};
  for (const [s, c] of Object.entries(bySubject)) {
    for (const [k, v] of Object.entries(c.exercises)) exercises[`${s}|${k}`] = v;
    for (const [k, v] of Object.entries(c.learnables)) learnables[`${s}|${k}`] = v;
    for (const [k, v] of Object.entries(c.chapters ?? {})) chapters[`${s}|${k}`] = v;
  }
  return Object.freeze({ exercises: Object.freeze(exercises), learnables: Object.freeze(learnables), chapters: Object.freeze(chapters) });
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
  const material: Record<string, ChapterMaterial> = {};
  // for needs and with: which learnable teaches each section and point, which concepts each section introduces
  const lrSections = new Map<string, Set<string>>();
  const sectionLr = new Map<string, Set<string>>();
  const conceptIn = new Map<string, string>();
  const conceptNeeds = new Map<string, string[]>();
  const pointLr = new Map<string, Set<string>>();
  const pointWith = new Map<string, string[]>();
  const lrPoints = new Map<string, string[]>();
  const lrExercises = new Map<string, string[]>();
  const add = <K, V>(m: Map<K, Set<V>>, k: K, v: V): void => {
    const x = m.get(k);
    if (x) x.add(v);
    else m.set(k, new Set([v]));
  };
  for (const chIn of chapters) {
    const ch = obj(chIn);
    const chapter = str(ch['id']);
    const map = obj(ch['map']);
    const tables = new Set<'compare' | 'summary' | 'breakdown'>();
    for (const sec of list(ch['sections']))
      for (const b of list(obj(sec)['blocks'])) {
        const k = obj(b)['kind'];
        if (obj(b)['t'] === 'table' && (k === 'compare' || k === 'summary' || k === 'breakdown')) tables.add(k);
      }
    if (chapter)
      material[chapter] = {
        tables: [...tables].sort(),
        playbooks: list(ch['debug']).length,
        pitfalls: list(ch['pitfalls']).length,
        flashcards: list(ch['flashcards']).length,
      };
    for (const c of list(map['concepts'])) {
      const id = str(obj(c)['id']);
      if (!id) continue;
      const sec = str(obj(c)['in']);
      if (sec) conceptIn.set(id, `${chapter ?? ''}|${sec}`);
      conceptNeeds.set(
        id,
        list(obj(c)['needs']).filter((n): n is string => typeof n === 'string'),
      );
    }
    for (const p of list(map['points'])) {
      const id = str(obj(p)['id']);
      if (id)
        pointWith.set(
          id,
          list(obj(p)['with']).filter((w): w is string => typeof w === 'string'),
        );
    }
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
      const kp = list(obj(l)['kp']).filter((k): k is string => typeof k === 'string');
      lrPoints.set(id, kp);
      for (const k of kp) add(pointLr, k, id);
      const cats = [...new Set(kp.flatMap(k => pointCats.get(k) ?? []))].sort();
      learnables[id] = { cats, ...(chapter ? { chapter } : {}) };
    }
    for (const eIn of list(ch['exercises'])) {
      const e = obj(eIn);
      const id = str(e['id']);
      if (!id) continue;
      const lr = str(e['lr']),
        type = str(e['type']);
      const section = str(e['section']);
      if (lr) {
        const xs = lrExercises.get(lr);
        if (xs) xs.push(id);
        else lrExercises.set(lr, [id]);
        if (section) {
          add(lrSections, lr, `${chapter ?? ''}|${section}`);
          add(sectionLr, `${chapter ?? ''}|${section}`, lr);
        }
      }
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
  // needs: a learnable's sections introduce concepts; what those concepts need is taught in other sections, by other learnables
  const conceptsOfSection = new Map<string, string[]>();
  for (const [c, sec] of conceptIn) conceptsOfSection.set(sec, [...(conceptsOfSection.get(sec) ?? []), c]);
  for (const [id, info] of Object.entries(learnables)) {
    const needs = new Set<string>();
    for (const sec of lrSections.get(id) ?? [])
      for (const c of conceptsOfSection.get(sec) ?? [])
        for (const n of conceptNeeds.get(c) ?? []) {
          const at = conceptIn.get(n);
          for (const other of at ? (sectionLr.get(at) ?? []) : []) if (other !== id) needs.add(other);
        }
    const neighbours = new Set<string>();
    for (const k of lrPoints.get(id) ?? [])
      for (const w of pointWith.get(k) ?? []) for (const o of pointLr.get(w) ?? []) if (o !== id) neighbours.add(o);
    learnables[id] = {
      ...info,
      ...(needs.size ? { needs: [...needs].sort() } : {}),
      ...(neighbours.size ? { with: [...neighbours].sort() } : {}),
      ...(lrExercises.has(id) ? { exercises: lrExercises.get(id) ?? [] } : {}),
    };
  }
  return { exercises, learnables, chapters: material };
}
