/**
 * The error ontology (ADR 026; design doc E §2–§4) as data with types: the 10 families of failure subtypes and the frame of
 * thinking each belongs to, the likely causes D01–D21 with their priors, the remediation cards, and the crosswalk from the
 * 13 categories of a knowledge point (map `cats`) to the subtypes and causes to expect. Versioned by `release` (setting
 * errors.taxonomy_release). `item_defect` and `interface_barrier` are not the learner's errors: they invalidate evidence.
 */
import TAXONOMY_JSON from './taxonomy.json' with { type: 'json' };
import CROSSWALK_JSON from './crosswalk.json' with { type: 'json' };

export type CauseId = `D${string}`;
export interface ErrorFamily {
  readonly id: string;
  readonly n: number;
  readonly frame: string;
  readonly label: string;
  /** cause → prior probability (they sum to 1) */
  readonly causes: Readonly<Record<string, number>>;
  /** the dimensions of the learner model an error of this family touches */
  readonly dimensions: readonly string[];
  /** the discriminating test that tells its causes apart */
  readonly probe: string;
  /** the first remediation card */
  readonly card: string;
}
export interface ErrorSubtype {
  readonly family: string | null;
  readonly frame: string | null;
  /** false: not the learner's error (the item or the interface); its evidence is invalidated */
  readonly learner: boolean;
  readonly card: string | null;
  readonly causes?: Readonly<Record<string, number>>;
  readonly action?: 'invalidate';
  readonly label?: string;
}
export interface ErrorTaxonomy {
  readonly format: 'noema.errors/v1';
  readonly release: string;
  readonly frames: readonly string[];
  readonly dimensions: readonly string[];
  readonly causes: Readonly<Record<string, string>>;
  readonly cards: readonly string[];
  readonly families: readonly ErrorFamily[];
  readonly subtypes: Readonly<Record<string, ErrorSubtype>>;
}
export interface CatCrosswalk {
  readonly subtypes: readonly string[];
  readonly causes: Readonly<Record<string, number>>;
  readonly cards: readonly string[];
}
export interface ErrorCrosswalk {
  readonly format: 'noema.errors.crosswalk/v1';
  readonly release: string;
  readonly cats: Readonly<Record<string, CatCrosswalk>>;
}

export const ERROR_TAXONOMY = TAXONOMY_JSON as unknown as ErrorTaxonomy;
export const ERROR_CROSSWALK = CROSSWALK_JSON as unknown as ErrorCrosswalk;
const FAMILY = new Map(ERROR_TAXONOMY.families.map(f => [f.id, f]));

export const isFailureSubtype = (x: unknown): x is string =>
  typeof x === 'string' && Object.prototype.hasOwnProperty.call(ERROR_TAXONOMY.subtypes, x);
export const subtypeOf = (id: string): ErrorSubtype | undefined => (isFailureSubtype(id) ? ERROR_TAXONOMY.subtypes[id] : undefined);
export const familyOf = (id: string): ErrorFamily | undefined => FAMILY.get(id);

/** The priors of the causes of a subtype: its own, else its family's. */
export function causePriors(subtype: string): Readonly<Record<string, number>> {
  const s = subtypeOf(subtype);
  if (!s) return {};
  if (s.causes) return s.causes;
  return (s.family ? FAMILY.get(s.family)?.causes : undefined) ?? {};
}

/** The subtypes and causes expected for a knowledge point of the given categories (crosswalk; unknown cats are passed over).
    Causes of several cats are averaged, so they still sum to 1. */
export function expectedForCats(cats: readonly string[]): {
  readonly subtypes: string[];
  readonly causes: Record<string, number>;
  readonly cards: string[];
} {
  const known = cats.map(c => ERROR_CROSSWALK.cats[c]).filter((x): x is CatCrosswalk => x !== undefined);
  const subtypes = [...new Set(known.flatMap(k => k.subtypes))];
  const cards = [...new Set(known.flatMap(k => k.cards))];
  const causes: Record<string, number> = {};
  for (const k of known) for (const [c, p] of Object.entries(k.causes)) causes[c] = (causes[c] ?? 0) + p / known.length;
  return { subtypes, causes, cards };
}

/** The problems of the data (empty when sound): every subtype in a family with a frame and a card (or, when not the
    learner's, an invalidate action), every prior set summing to 1 over known causes, the crosswalk naming known ids. */
export function checkTaxonomy(t: ErrorTaxonomy = ERROR_TAXONOMY, cw: ErrorCrosswalk = ERROR_CROSSWALK): string[] {
  const out: string[] = [];
  const sums = (where: string, p: Readonly<Record<string, number>>): void => {
    const total = Object.values(p).reduce((a, b) => a + b, 0);
    if (Math.abs(total - 1) > 1e-9) out.push(`${where}: priors sum to ${String(total)}`);
    for (const c of Object.keys(p)) if (!(c in t.causes)) out.push(`${where}: unknown cause ${c}`);
  };
  const cards = new Set(t.cards);
  const families = new Map(t.families.map(f => [f.id, f]));
  for (const f of t.families) {
    if (!t.frames.includes(f.frame)) out.push(`family ${f.id}: unknown frame ${f.frame}`);
    if (!cards.has(f.card)) out.push(`family ${f.id}: unknown card ${f.card}`);
    for (const d of f.dimensions) if (!t.dimensions.includes(d)) out.push(`family ${f.id}: unknown dimension ${d}`);
    sums(`family ${f.id}`, f.causes);
  }
  for (const [id, s] of Object.entries(t.subtypes)) {
    if (!/^[a-z][a-z0-9_]*$/.test(id)) out.push(`subtype ${id}: not snake_case`);
    if (s.learner) {
      if (s.family === null || !families.has(s.family)) out.push(`subtype ${id}: no family`);
      if (s.frame === null || !t.frames.includes(s.frame)) out.push(`subtype ${id}: no frame`);
      if (s.card === null || !cards.has(s.card)) out.push(`subtype ${id}: no card`);
    } else if (s.action !== 'invalidate') out.push(`subtype ${id}: not the learner's, but does not invalidate`);
    sums(`subtype ${id}`, s.causes ?? (s.family ? families.get(s.family)?.causes : undefined) ?? {});
  }
  for (const [cat, x] of Object.entries(cw.cats)) {
    for (const s of x.subtypes) if (!(s in t.subtypes)) out.push(`cat ${cat}: unknown subtype ${s}`);
    for (const c of x.cards) if (!cards.has(c)) out.push(`cat ${cat}: unknown card ${c}`);
    sums(`cat ${cat}`, x.causes);
  }
  if (cw.release !== t.release) out.push(`crosswalk release ${cw.release} ≠ taxonomy ${t.release}`);
  return out;
}
