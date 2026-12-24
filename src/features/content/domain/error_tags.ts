/* noema-academy — the error tags of a chapter (ADR 026; CONTENT_SPEC Q4d; design doc E §5–§6).
   · whyTags: beside `why`, one entry per option — null for the right option(s), {failure?, misconception?} for each wrong
     one: the failure subtype of the error ontology (src/contracts/errors) the option stands for, and/or the id of a
     misconception of the chapter's library;
   · misconceptions: the chapter's misconception library (the Misconception record: a wrong model with its own logic that
     predicts answers), plus every exam trap's `trap.misconception`, which joins the library as `trap:<exercise id>`.
   checkErrorTags gives the structural problems (always: an unknown subtype, a tag on the right option, a misconception
   that is not in the library, a library entry pointing nowhere) and one warning: two rival misconceptions that no
   exercise tells apart (they predict the same answers everywhere, so a learner's answers cannot decide between them —
   write a discriminating exercise). The rule distractor.tags (rules.ts, quality.ts) asks every wrong option to carry a tag. */
import { ERROR_TAXONOMY, isFailureSubtype, subtypeOf } from '../../../contracts/errors/index.ts';

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? (x as unknown[]) : []);
const str = (x: unknown): string => (typeof x === 'string' ? x : '');

/** the exercise types whose options a tag can follow */
export const TAGGED_TYPES: ReadonlySet<string> = new Set(['mcq', 'predict', 'odd']);
export const MISCONCEPTION_STATUS = ['proposed', 'checked', 'supported'] as const;

export interface MisconceptionEntry {
  readonly id: string;
  readonly concept: string;
  readonly wrong: string;
  readonly right?: string;
  readonly status: (typeof MISCONCEPTION_STATUS)[number];
  /** exercise id → the option the wrong model predicts */
  readonly predicts: ReadonlyMap<string, number>;
  readonly rivals: readonly string[];
  readonly fromTrap: boolean;
}

/** the right option(s) of an exercise with options */
function rightOf(e: Obj): Set<unknown> {
  return new Set(Array.isArray(e['answer']) ? (e['answer'] as unknown[]) : [e['answer']]);
}

/** The chapter's misconception library: its `misconceptions` and its exam traps, with what each predicts (its own
    `predicts` and every option tagged with it). */
export function misconceptionLibrary(chapter: unknown): MisconceptionEntry[] {
  const ch = obj(chapter);
  const out = new Map<string, { e: Omit<MisconceptionEntry, 'predicts'>; predicts: Map<string, number> }>();
  for (const m of list(ch['misconceptions']).map(obj)) {
    const id = str(m['id']);
    if (!id) continue;
    const predicts = new Map<string, number>();
    for (const p of list(m['predicts']).map(obj)) if (typeof p['option'] === 'number') predicts.set(str(p['exercise']), p['option']);
    const status = MISCONCEPTION_STATUS.find(s => s === m['status']) ?? 'proposed';
    out.set(id, {
      e: {
        id,
        concept: str(m['concept']),
        wrong: str(m['wrong']),
        ...(str(m['right']) ? { right: str(m['right']) } : {}),
        status,
        rivals: list(m['rivals']).map(str).filter(Boolean),
        fromTrap: false,
      },
      predicts,
    });
  }
  for (const e of list(ch['exercises']).map(obj)) {
    const tr = obj(e['trap']);
    const eid = str(e['id']);
    if (!eid || !str(tr['misconception'])) continue;
    const predicts = new Map<string, number>();
    if (typeof tr['option'] === 'number') predicts.set(eid, tr['option']);
    out.set(`trap:${eid}`, {
      e: { id: `trap:${eid}`, concept: str(e['lr']), wrong: str(tr['misconception']), status: 'proposed', rivals: [], fromTrap: true },
      predicts,
    });
  }
  for (const e of list(ch['exercises']).map(obj))
    list(e['whyTags']).forEach((t, i) => {
      const m = str(obj(t)['misconception']);
      const x = out.get(m);
      if (x && !x.predicts.has(str(e['id']))) x.predicts.set(str(e['id']), i);
    });
  return [...out.values()].map(x => ({ ...x.e, predicts: x.predicts }));
}

export interface TagReport {
  readonly errors: string[];
  readonly warnings: string[];
}

export function checkErrorTags(chapter: unknown): TagReport {
  const ch = obj(chapter);
  const errors: string[] = [],
    warnings: string[] = [];
  const lib = misconceptionLibrary(ch);
  const ids = new Set(lib.map(m => m.id));
  const exercises = new Map(
    list(ch['exercises'])
      .map(obj)
      .map(e => [str(e['id']), e]),
  );
  const cards = new Set(ERROR_TAXONOMY.cards);
  for (const [eid, e] of exercises) {
    if (!('whyTags' in e)) continue;
    const tags = e['whyTags'];
    if (!Array.isArray(tags)) {
      errors.push(`${eid}: whyTags must be a list, one entry per option`);
      continue;
    }
    const n = Array.isArray(e['options']) ? (e['options'] as unknown[]).length : list(e['why']).length;
    if (tags.length !== n) errors.push(`${eid}: whyTags has ${String(tags.length)} entries for ${String(n)} options`);
    const right = rightOf(e);
    (tags as unknown[]).forEach((t, i) => {
      if (t === null) return;
      const o = obj(t);
      const failure = o['failure'],
        mis = o['misconception'];
      if (right.has(i)) errors.push(`${eid}: whyTags[${String(i)}] tags the right option (only wrong options carry an error)`);
      if (failure !== undefined) {
        if (!isFailureSubtype(failure))
          errors.push(`${eid}: whyTags[${String(i)}].failure ${JSON.stringify(failure)} is not a subtype of the error ontology`);
        else if (subtypeOf(failure)?.learner === false)
          errors.push(
            `${eid}: whyTags[${String(i)}].failure ${failure} is not the learner's error (it invalidates evidence; ⚑ reports it)`,
          );
      }
      if (mis !== undefined && !ids.has(str(mis)))
        errors.push(`${eid}: whyTags[${String(i)}].misconception ${JSON.stringify(mis)} is not in the chapter's misconceptions`);
      if (failure === undefined && mis === undefined)
        errors.push(`${eid}: whyTags[${String(i)}] names neither a failure nor a misconception (null for an untagged option)`);
    });
  }
  for (const mIn of list(ch['misconceptions']).map(obj)) {
    const id = str(mIn['id']) || '?';
    for (const p of list(mIn['predicts']).map(obj)) {
      const e = exercises.get(str(p['exercise']));
      if (!e) errors.push(`misconception ${id}: predicts on unknown exercise ${JSON.stringify(p['exercise'])}`);
      else if (
        Array.isArray(e['options']) &&
        !(typeof p['option'] === 'number' && p['option'] >= 0 && p['option'] < (e['options'] as unknown[]).length)
      )
        errors.push(
          `misconception ${id}: predicts option ${JSON.stringify(p['option'])} of ${str(p['exercise'])}, which has no such option`,
        );
    }
    for (const x of list(mIn['probes']))
      if (!exercises.has(str(x))) errors.push(`misconception ${id}: probe ${JSON.stringify(x)} is not an exercise of the chapter`);
    for (const x of list(mIn['remediation']))
      if (!cards.has(str(x))) errors.push(`misconception ${id}: remediation ${JSON.stringify(x)} is not a remediation card`);
    for (const x of list(mIn['rivals']))
      if (!ids.has(str(x))) errors.push(`misconception ${id}: rival ${JSON.stringify(x)} is not in the library`);
  }
  // rivals that no exercise tells apart
  const byId = new Map(lib.map(m => [m.id, m]));
  const seen = new Set<string>();
  for (const a of lib)
    for (const r of a.rivals) {
      const b = byId.get(r);
      const pair = [a.id, r].sort().join(' / ');
      if (!b || seen.has(pair)) continue;
      seen.add(pair);
      const tells = [...a.predicts].some(([ex, opt]) => b.predicts.has(ex) && b.predicts.get(ex) !== opt);
      if (!tells)
        warnings.push(
          `misconceptions ${pair}: no exercise tells them apart (they never predict different options of one exercise): add a discriminating exercise`,
        );
    }
  return { errors, warnings };
}
