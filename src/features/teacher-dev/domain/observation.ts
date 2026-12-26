/**
 * Peer observation (docs/adr/100): the common rubric as data (observation-rubric.json, format noema.tdev-rubric/1,
 * versioned like the scenarios), its checks, and the rules of a request and of an observer's answer. Pure.
 *
 * The rubric describes what was seen, in four descriptive levels per criterion; it never adds them up: an observation has
 * no overall score.
 */
import { TDEV_LOCALES } from '../../../contracts/tdev.ts';
import {
  MAX_COMMENT,
  MAX_EVIDENCE,
  RUBRIC_FORMAT,
  RUBRIC_LEVELS,
  type CriterionNote,
  type Observation,
  type Rubric,
} from '../../../contracts/tdev-community.ts';
import RUBRIC_JSON from './observation-rubric.json' with { type: 'json' };

export interface RubricFile extends Rubric {
  readonly format: string;
}

export const RUBRIC_FILE = RUBRIC_JSON as unknown as RubricFile;
export const RUBRIC: Rubric = RUBRIC_FILE;

/** Why a rubric file is unsound (empty: sound): five languages everywhere, four levels, catalogue terms, unique ids. */
export function rubricProblems(r: RubricFile, terms: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const texts = (where: string, t: unknown) => {
    for (const l of TDEV_LOCALES)
      if (typeof (t as Record<string, unknown> | null)?.[l] !== 'string' || !String((t as Record<string, string>)[l]).trim())
        out.push(`${where}: no ${l}`);
  };
  if (r.format !== RUBRIC_FORMAT) out.push(`format ${r.format}`);
  if (!/^\d+\.\d+\.\d+$/.test(r.version)) out.push(`version ${r.version}`);
  texts('title', r.title);
  if (r.levels.length !== RUBRIC_LEVELS) out.push(`${String(r.levels.length)} levels`);
  r.levels.forEach((l, k) => {
    texts(`level ${String(k + 1)}`, l);
  });
  const ids = new Set<string>();
  if (!r.criteria.length) out.push('no criterion');
  for (const c of r.criteria) {
    if (!/^[a-z][a-z0-9-]{1,40}$/.test(c.id) || ids.has(c.id)) out.push(`criterion id ${c.id}`);
    ids.add(c.id);
    texts(`${c.id} label`, c.label);
    texts(`${c.id} summary`, c.summary);
    if (c.levels.length !== RUBRIC_LEVELS) out.push(`${c.id}: ${String(c.levels.length)} levels`);
    c.levels.forEach((l, k) => {
      texts(`${c.id} level ${String(k + 1)}`, l);
    });
    if (!c.terms.length) out.push(`${c.id}: no catalogue term`);
    for (const t of c.terms) if (!terms.has(t)) out.push(`${c.id}: ${t} is not a term of the catalogue`);
  }
  return out;
}

export const criterionOf = (id: string) => RUBRIC.criteria.find(c => c.id === id);

/** Why a request's focus is refused (null: fine): criteria of the rubric, each once. */
export function focusProblem(focus: readonly string[]): string | null {
  if (new Set(focus).size !== focus.length) return 'focus';
  return focus.every(f => criterionOf(f)) ? null : 'focus';
}

/** Why an observer's answer is refused (null: fine): one note per criterion of the focus, a level 1 … 4, evidence written. */
export function notesProblem(o: Observation, notes: readonly CriterionNote[], comment: string | null): string | null {
  const want = new Set(o.focus);
  const got = new Set(notes.map(n => n.criterion));
  if (got.size !== notes.length || got.size !== want.size || [...want].some(c => !got.has(c))) return 'notes';
  for (const n of notes) {
    if (!Number.isInteger(n.level) || n.level < 1 || n.level > RUBRIC_LEVELS) return 'level';
    if (!n.evidence.trim() || n.evidence.length > MAX_EVIDENCE) return 'evidence';
  }
  if (comment !== null && comment.length > MAX_COMMENT) return 'comment';
  return null;
}
