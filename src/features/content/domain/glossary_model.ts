/* noema-lite — the glossary, the acronyms and the ontology of a pack (docs/GLOSSARY.md, CONTENT_SPEC.md Q11): the model the
   checks (glossary.ts) and the study pages (the terms button, the first-occurrence links and their cards, the term drills, the
   ontology map) read. Pure.

   pack.glossary = { entries: [GlossaryEntry] } — one card per term, acronym or symbol the lessons use: what it is in one line
   (short, the drills' answer), the whole explanation (explain, Markdown), for an acronym what it stands for (expansion) and each
   of its parts (parts: the letters, what they stand for, a link to their own card); drills of its own.
   pack.ontology = { root?, nodes: [OntologyNode], relations: [OntologyRelation] } — every glossary entry is a node by itself
   (its id); nodes adds the broader ideas of the field the pack belongs to; relations connect them (rel: RELATIONS).
   A pack without a glossary (made before the rule) still gets one: derived from its chapters' knowledge maps (map.concepts with
   their definitions, map.known, terms blocks) — marked derived, with an ontology of its chapters and the concepts' needs. */
import { isObj, isStr, list, obj, objs, s, type Obj } from './util.ts';
import { fold, folded, notAWord, termRe } from './termmatch.ts';

export type EntryKind = 'term' | 'acronym' | 'symbol';
export interface GlossaryPart {
  /** the letters or the piece of the acronym ("C", "MCM", "Cdc") */
  readonly part: string;
  /** what it stands for ("Cdc45", "minichromosome maintenance") */
  readonly stands: string;
  /** one or two sentences on what that is */
  readonly what?: string;
  /** the glossary entry of that part, when it has its own */
  readonly ref?: string;
}
export interface GlossaryDrill {
  readonly q: string;
  readonly a: string;
  /** a choice question: the options (the right one is `a`, among them) */
  readonly options?: readonly string[];
  readonly why?: string;
}
export interface GlossaryEntry {
  readonly id: string;
  readonly kind: EntryKind;
  /** the term as the lessons write it ("CMG", "Okazaki fragment") */
  readonly term: string;
  /** an acronym's full form ("Cdc45–MCM–GINS") */
  readonly expansion?: string;
  readonly parts?: readonly GlossaryPart[];
  /** other forms that count as the term in the text ("CMG helicase", "Okazaki fragments") */
  readonly aliases?: readonly string[];
  /** forms that count as the term in the text but are not shown: a derived card's stems of the map ("πουρίν"), so the card
      still finds every form after its term was completed for display ("πουρίνη") */
  readonly forms?: readonly string[];
  /** the summary in one or two sentences: what the drills test */
  readonly short: string;
  /** the whole explanation (Markdown): what it is, why it matters, how it works, an example, what it is confused with */
  readonly explain: string;
  /** what kind of thing it is in the field (protein complex, enzyme, process, quantity, unit…) */
  readonly category?: string;
  /** the concept ids of the chapters' maps (map.concepts / map.known) the card stands for */
  readonly concepts?: readonly string[];
  readonly related?: readonly string[];
  readonly confusedWith?: readonly { readonly id: string; readonly why: string }[];
  readonly mnemonic?: string;
  readonly drills?: readonly GlossaryDrill[];
  /** a broader idea of the field that the lessons do not use themselves (shown in the ontology, drilled like the others) */
  readonly domain?: boolean;
  /** made by the app from the chapters' maps (a pack without a glossary of its own) */
  readonly derived?: boolean;
  /** where the card's author read about the term beyond the pack's own sources (docs/GLOSSARY.md "Research"): a card teaches
      the idea in full whatever the lesson says of it */
  readonly refs?: readonly GlossaryRef[];
  /** copied from a card of another of the learner's packs (noema_glossary_lookup): that pack, that card and its hash then */
  readonly shared?: { readonly id: string; readonly hash: string };
  /** the Wikidata item of the meaning (Q…): a hint that finds the card in the app's glossary without reading others */
  readonly wikidata?: string;
}
export interface GlossaryRef {
  readonly title: string;
  readonly url?: string;
}
export interface OntologyNode {
  readonly id: string;
  readonly label: string;
  readonly kind?: string;
  readonly note?: string;
  /** what the class is, genus and differentia ("a polymerase that copies DNA from a DNA template"): like the textual definition
      of every class of an OBO ontology, it teaches the idea */
  readonly def?: string;
  readonly synonyms?: readonly string[];
}
export interface OntologyRelation {
  readonly from: string;
  readonly rel: string;
  readonly to: string;
  readonly note?: string;
}
export interface Ontology {
  readonly root?: string;
  readonly nodes: readonly OntologyNode[];
  readonly relations: readonly OntologyRelation[];
}

/** the families of relation, for the filters of the map (docs/GLOSSARY.md §1): how the field is classified (hierarchy), where
    and when things are (place), what happens and what it takes and gives (process), what controls what (regulation), what
    touches what (interaction), what a thing has or measures (property), and how ideas compare (comparison) */
export const REL_FAMILIES = ['hierarchy', 'place', 'process', 'regulation', 'interaction', 'property', 'comparison'] as const;
export type RelFamily = (typeof REL_FAMILIES)[number];
export interface RelationKind {
  /** how it reads from → to, and to ← from */
  readonly fwd: string;
  readonly back: string;
  readonly family: RelFamily;
  /** one of the four that draw the outline's tree (the classification of the field) */
  readonly tree?: true;
  /** the relation of the OBO Relation Ontology it follows (RO / BFO ids), where there is one: docs/GLOSSARY.md */
  readonly ro?: string;
}
/** the kinds of relation of an ontology, each with how it reads both ways; the first four make the outline's tree. Modelled on
    the relations real ontologies share across fields — the OBO Relation Ontology (biology), SNOMED CT (medicine), SKOS
    (broader / narrower thesauri), BFO (any field), logic and mathematics (implies, equivalent_to) — general enough for any
    subject: a part is written from the part (part_of, never has_part), regulation in its two directions, the inputs and
    outputs of a process. Each pack picks the kinds its field needs (docs/GLOSSARY.md §1) */
export const RELATIONS: Readonly<Record<string, RelationKind>> = {
  is_a: { fwd: 'is a kind of', back: 'kinds', family: 'hierarchy', tree: true, ro: 'rdfs:subClassOf' },
  part_of: { fwd: 'is part of', back: 'parts', family: 'hierarchy', tree: true, ro: 'BFO:0000050' },
  instance_of: { fwd: 'is an example of', back: 'examples', family: 'hierarchy', tree: true, ro: 'rdf:type' },
  member_of: { fwd: 'is a member of', back: 'members', family: 'hierarchy', tree: true, ro: 'RO:0002350' },
  located_in: { fwd: 'is found in', back: 'contains', family: 'place', ro: 'RO:0001025' },
  occurs_in: { fwd: 'happens in', back: 'is where it happens', family: 'place', ro: 'BFO:0000066' },
  adjacent_to: { fwd: 'is next to', back: 'is next to', family: 'place', ro: 'RO:0002220' },
  precedes: { fwd: 'comes before', back: 'comes after', family: 'process', ro: 'BFO:0000063' },
  participates_in: { fwd: 'takes part in', back: 'involves', family: 'process', ro: 'RO:0000056' },
  has_input: { fwd: 'takes in', back: 'is taken in by', family: 'process', ro: 'RO:0002233' },
  has_output: { fwd: 'gives', back: 'is given by', family: 'process', ro: 'RO:0002234' },
  causes: { fwd: 'causes', back: 'is caused by', family: 'process', ro: 'RO:0002410' },
  produces: { fwd: 'produces', back: 'is produced by', family: 'process', ro: 'RO:0003000' },
  consumes: { fwd: 'uses up', back: 'is used up by', family: 'process' },
  requires: { fwd: 'requires', back: 'is required by', family: 'process', ro: 'RO:0002502' },
  enables: { fwd: 'enables', back: 'is enabled by', family: 'process', ro: 'RO:0002327' },
  catalyzes: { fwd: 'catalyses', back: 'is catalysed by', family: 'process', ro: 'RO:0002480' },
  derives_from: { fwd: 'comes from', back: 'gives rise to', family: 'process', ro: 'RO:0001000' },
  develops_from: { fwd: 'develops from', back: 'develops into', family: 'process', ro: 'RO:0002202' },
  transforms_into: { fwd: 'turns into', back: 'is formed from', family: 'process', ro: 'RO:0002494' },
  transports: { fwd: 'carries', back: 'is carried by', family: 'process', ro: 'RO:0002313' },
  encodes: { fwd: 'encodes', back: 'is encoded by', family: 'process', ro: 'RO:0002513' },
  regulates: { fwd: 'regulates', back: 'is regulated by', family: 'regulation', ro: 'RO:0002211' },
  positively_regulates: { fwd: 'promotes', back: 'is promoted by', family: 'regulation', ro: 'RO:0002213' },
  negatively_regulates: { fwd: 'holds back', back: 'is held back by', family: 'regulation', ro: 'RO:0002212' },
  activates: { fwd: 'activates', back: 'is activated by', family: 'regulation', ro: 'RO:0002406' },
  inhibits: { fwd: 'inhibits', back: 'is inhibited by', family: 'regulation', ro: 'RO:0002408' },
  binds: { fwd: 'binds', back: 'is bound by', family: 'interaction', ro: 'RO:0002436' },
  loads: { fwd: 'loads', back: 'is loaded by', family: 'interaction' },
  capable_of: { fwd: 'can', back: 'is done by', family: 'property', ro: 'RO:0002215' },
  has_role: { fwd: 'acts as', back: 'is the role of', family: 'property', ro: 'RO:0000087' },
  property_of: { fwd: 'is a property of', back: 'has the property', family: 'property', ro: 'RO:0000052' },
  measures: { fwd: 'measures', back: 'is measured by', family: 'property' },
  unit_of: { fwd: 'is the unit of', back: 'is measured in', family: 'property' },
  uses: { fwd: 'uses', back: 'is used by', family: 'process' },
  applies_to: { fwd: 'applies to', back: 'is what applies', family: 'property' },
  implies: { fwd: 'implies', back: 'follows from', family: 'process' },
  influences: { fwd: 'influences', back: 'is influenced by', family: 'regulation', ro: 'RO:0002566' },
  created_by: { fwd: 'was made by', back: 'made', family: 'property' },
  contrasts_with: { fwd: 'contrasts with', back: 'contrasts with', family: 'comparison' },
  opposite_of: { fwd: 'is the opposite of', back: 'is the opposite of', family: 'comparison' },
  equivalent_to: { fwd: 'is equivalent to', back: 'is equivalent to', family: 'comparison', ro: 'owl:equivalentClass' },
  synonym_of: { fwd: 'is another name for', back: 'is also called', family: 'comparison' },
  related_to: { fwd: 'is related to', back: 'is related to', family: 'comparison' },
};
/** a relation's family (an unknown kind: comparison) */
export const familyOf = (rel: string): RelFamily => RELATIONS[rel]?.family ?? 'comparison';
export const TREE_RELS: ReadonlySet<string> = new Set(Object.entries(RELATIONS).flatMap(([k, v]) => (v.tree ? [k] : [])));

export const KINDS: ReadonlySet<string> = new Set(['term', 'acronym', 'symbol']);
/** an acronym as the checks read one: two capitals or more (digits allowed), "Cdc45" is not one */
export const ACRONYM_RE = /^[A-Z0-9][A-Z0-9-]*[A-Z][A-Z0-9-]*$/;

export interface Lexicon {
  readonly entries: readonly GlossaryEntry[];
  readonly byId: ReadonlyMap<string, GlossaryEntry>;
  readonly ontology: Ontology;
  /** the glossary was derived from the knowledge maps (the pack has none of its own) */
  readonly derived: boolean;
}

const strList = (v: unknown): string[] => list(v).filter(isStr);
const entryOf = (x: Obj): GlossaryEntry | null => {
  if (!isStr(x.id) || !isStr(x.term)) return null;
  const kind: EntryKind = x.kind === 'acronym' || x.kind === 'symbol' ? x.kind : 'term';
  const out: Record<string, unknown> = {
    id: x.id,
    kind,
    term: x.term,
    short: isStr(x.short) ? x.short : '',
    explain: isStr(x.explain) ? x.explain : '',
  };
  if (isStr(x.expansion)) out.expansion = x.expansion;
  const parts = objs(x.parts)
    .filter(p => isStr(p.part) && isStr(p.stands))
    .map(p => ({
      part: s(p.part),
      stands: s(p.stands),
      ...(isStr(p.what) ? { what: p.what } : {}),
      ...(isStr(p.ref) ? { ref: p.ref } : {}),
    }));
  if (parts.length) out.parts = parts;
  for (const k of ['aliases', 'forms', 'concepts', 'related'] as const) if (strList(x[k]).length) out[k] = strList(x[k]);
  const cw = objs(x.confusedWith)
    .filter(c => isStr(c.id))
    .map(c => ({ id: s(c.id), why: isStr(c.why) ? c.why : '' }));
  if (cw.length) out.confusedWith = cw;
  for (const k of ['category', 'mnemonic'] as const) if (isStr(x[k])) out[k] = x[k];
  const drills = objs(x.drills)
    .filter(d => isStr(d.q) && isStr(d.a))
    .map(d => ({
      q: s(d.q),
      a: s(d.a),
      ...(strList(d.options).length >= 2 ? { options: strList(d.options) } : {}),
      ...(isStr(d.why) ? { why: d.why } : {}),
    }));
  if (drills.length) out.drills = drills;
  if (x.domain === true) out.domain = true;
  const refs = objs(x.refs)
    .filter(r => isStr(r.title) || isStr(r.url))
    .map(r => ({ title: isStr(r.title) ? r.title : s(r.url), ...(isStr(r.url) ? { url: r.url } : {}) }));
  if (refs.length) out.refs = refs;
  const sh = isObj(x.shared) ? x.shared : null;
  if (sh && isStr(sh.id) && isStr(sh.hash)) out.shared = { id: sh.id, hash: sh.hash };
  if (isStr(x.wikidata) && /^Q[0-9]{1,12}$/.test(x.wikidata)) out.wikidata = x.wikidata;
  return out as unknown as GlossaryEntry;
};

/** the ontology of a pack as data: its nodes and relations (anything malformed left out) */
export function ontologyOf(v: unknown, tr?: unknown): Ontology {
  const o = obj(v);
  // a translation's glossary may bring the broader ideas' words: {nodes: [{id, label, def, synonyms}]}
  const tn = new Map(objs(obj(tr).nodes).map(x => [s(x.id), x]));
  return {
    ...(isStr(o.root) ? { root: o.root } : {}),
    nodes: objs(o.nodes)
      .filter(n => isStr(n.id))
      .map(n => {
        const t = tn.get(s(n.id)) ?? {};
        const label = isStr(t.label) ? t.label : isStr(n.label) ? n.label : s(n.id);
        const def = isStr(t.def) ? t.def : isStr(n.def) ? n.def : '';
        const syn = strList(t.synonyms).length ? strList(t.synonyms) : strList(n.synonyms);
        return {
          id: s(n.id),
          label,
          ...(isStr(n.kind) ? { kind: n.kind } : {}),
          ...(isStr(t.note) ? { note: t.note } : isStr(n.note) ? { note: n.note } : {}),
          ...(def ? { def } : {}),
          ...(syn.length ? { synonyms: syn } : {}),
        };
      }),
    relations: objs(o.relations)
      .filter(r => isStr(r.from) && isStr(r.to) && isStr(r.rel))
      .map(r => ({ from: s(r.from), rel: s(r.rel), to: s(r.to), ...(isStr(r.note) ? { note: r.note } : {}) })),
  };
}

/** a translation's glossary over the pack's: the texts of each entry by id (term, expansion, aliases, short, explain, parts'
    stands and what, mnemonic, drills, confusedWith's why), the structure and ids kept */
export function translateEntries(entries: readonly GlossaryEntry[], tr: unknown): GlossaryEntry[] {
  const by = new Map(objs(obj(tr).entries).map(x => [s(x.id), x]));
  if (!by.size) return [...entries];
  return entries.map(e => {
    const t = by.get(e.id);
    if (!t) return e;
    const tp = objs(t.parts);
    const td = objs(t.drills);
    const tc = new Map(objs(t.confusedWith).map(c => [s(c.id), c]));
    return {
      ...e,
      ...(isStr(t.term) ? { term: t.term } : {}),
      ...(isStr(t.expansion) ? { expansion: t.expansion } : {}),
      ...(strList(t.aliases).length ? { aliases: strList(t.aliases) } : {}),
      ...(isStr(t.short) ? { short: t.short } : {}),
      ...(isStr(t.explain) ? { explain: t.explain } : {}),
      ...(isStr(t.category) ? { category: t.category } : {}),
      ...(isStr(t.mnemonic) ? { mnemonic: t.mnemonic } : {}),
      ...(e.parts
        ? {
            parts: e.parts.map((p, i) => {
              const x = tp[i] ?? {};
              return { ...p, ...(isStr(x.stands) ? { stands: x.stands } : {}), ...(isStr(x.what) ? { what: x.what } : {}) };
            }),
          }
        : {}),
      ...(e.drills
        ? {
            drills: e.drills.map((d, i) => {
              const x = td[i] ?? {};
              return {
                ...d,
                ...(isStr(x.q) ? { q: x.q } : {}),
                ...(isStr(x.a) ? { a: x.a } : {}),
                ...(strList(x.options).length === (d.options?.length ?? -1) ? { options: strList(x.options) } : {}),
                ...(isStr(x.why) ? { why: x.why } : {}),
              };
            }),
          }
        : {}),
      ...(e.confusedWith
        ? { confusedWith: e.confusedWith.map(c => ({ ...c, ...(isStr(tc.get(c.id)?.why) ? { why: s(tc.get(c.id)?.why) } : {}) })) }
        : {}),
    };
  });
}

/** a slug of a term for a derived entry's id */
const slug = (x: string): string =>
  x
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'term';

/** the words of a chapter's sections: every string of their plain data (arrays and plain objects only — the app's chapters may
    hold live objects that point back at the whole app — each visited once), kept per chapter */
const TEXTS = new WeakMap<object, string>();
const plainData = (x: object): boolean => {
  const p = Object.getPrototypeOf(x) as unknown;
  return Array.isArray(x) || p === Object.prototype || p === null;
};
function sectionText(chapter: Obj): string {
  const known = TEXTS.get(chapter);
  if (known !== undefined) return known;
  const out: string[] = [],
    seen = new WeakSet<object>();
  const walk = (x: unknown): void => {
    if (typeof x === 'string') out.push(x);
    else if (x && typeof x === 'object' && !seen.has(x) && plainData(x)) {
      seen.add(x);
      for (const v of Array.isArray(x) ? (x as unknown[]) : Object.values(x)) walk(v);
    }
  };
  walk(chapter.sections);
  const text = out.join('\n');
  TEXTS.set(chapter, text);
  return text;
}

/** a text as words, runs of space and the rest (the last text's kept: every term of a chapter reads the same one) */
let lastTokens: { text: string; toks: string[] } = { text: '', toks: [] };
const tokens = (text: string): string[] => {
  if (lastTokens.text !== text) lastTokens = { text, toks: [...text.matchAll(/\p{L}+|\s+|[^\p{L}\s]+/gu)].map(m => m[0]) };
  return lastTokens.toks;
};

/** a term as a card shows it: a stem of the map (`πουρίν*`, a pattern for inflected languages) becomes the whole phrase the
    chapter writes most often (`πουρίνη`; equal counts: the shortest) — every word before the stem as in the map, the last one
    completed; a stem the text never completes in that phrase stays as it is */
export function wholeWord(term: string, text: string | (() => string)): string {
  const t = term.trim();
  if (!t.endsWith('*')) return t;
  const stem = t.slice(0, -1).trim();
  const want = stem.split(/\s+/).map(w => fold(w).toLowerCase());
  const last = want[want.length - 1] ?? '';
  if (!last) return stem;
  const toks = tokens(typeof text === 'string' ? text : text());
  const count = new Map<string, number>();
  for (let i = 0; i < toks.length; i++) {
    const words: string[] = [];
    let j = i;
    for (let k = 0; k < want.length; k++) {
      if (k > 0) {
        if (!/^\s+$/.test(toks[j] ?? '')) break;
        j++;
      }
      const w = toks[j] ?? '',
        f = fold(w).toLowerCase();
      if (k < want.length - 1 ? f !== want[k] : !(f.length > last.length && f.startsWith(last))) break;
      words.push(w);
      j++;
    }
    if (words.length !== want.length) continue;
    const phrase = words.join(' ').toLowerCase();
    count.set(phrase, (count.get(phrase) ?? 0) + 1);
  }
  let best = '',
    n = 0;
  for (const [w, c] of count) if (c > n || (c === n && w.length < best.length)) [best, n] = [w, c];
  if (!best) return stem;
  const first = stem.slice(0, 1);
  return first !== first.toLowerCase() ? best.slice(0, 1).toUpperCase() + best.slice(1) : best;
}

/** a glossary made from the chapters' knowledge maps and terms blocks, for a pack without its own: each concept of map.concepts
    (its first term, its definition), each map.known that is not everyday life, each term of a terms block — once by term.
    A stem of the maps ("πουριν*") is shown as the whole word the lessons write and kept only to find the term in the text.
    Its ontology holds only what the maps say — what each concept is built on (requires) under the field's name — and never
    the chapters: a pack's chapters are how it teaches, not how its field is organised (docs/GLOSSARY.md §4) */
export function deriveGlossary(chapters: readonly unknown[], field?: string): { entries: GlossaryEntry[]; ontology: Ontology } {
  const out = new Map<string, Record<string, unknown>>(),
    byConcept = new Map<string, string>();
  const ids = new Set<string>();
  let text: () => string = () => '';
  const add = (term: string, def: string, o: { concept?: string; aliases?: string[] }): void => {
    const base = term.replace(/\*$/, '').trim();
    if (!base) return;
    const t = wholeWord(term, text);
    // the id and the key stay those of the map's own word (stored reviews are keyed by the id): only the shown term changes
    const key = base.toLowerCase();
    const was = out.get(key);
    if (was) {
      if (!was.short && def) was.short = def;
      if (o.concept) {
        (was.concepts as string[]).push(o.concept);
        byConcept.set(o.concept, s(was.id));
      }
      return;
    }
    let id = slug(base);
    for (let n = 2; ids.has(id); n++) id = `${slug(base)}-${String(n)}`;
    ids.add(id);
    const e: Record<string, unknown> = {
      id,
      kind: ACRONYM_RE.test(t) ? 'acronym' : 'term',
      term: t,
      short: def,
      explain: def,
      concepts: o.concept ? [o.concept] : [],
      aliases: (o.aliases ?? []).map(x => wholeWord(x, text)).filter(x => x && x.toLowerCase() !== t.toLowerCase()),
      forms: [base, ...(o.aliases ?? []).map(x => x.replace(/\*$/, '').trim())].filter(x => x && x.toLowerCase() !== t.toLowerCase()),
      derived: true,
    };
    out.set(key, e);
    if (o.concept) byConcept.set(o.concept, id);
  };
  const cs = objs(chapters);
  for (const c of cs) {
    const map = obj(c.map);
    text = () => sectionText(c);
    for (const x of objs(map.concepts)) {
      const terms = strList(x.terms);
      const first = terms[0] ?? strList(x.units)[0] ?? strList(x.symbols)[0];
      if (first) add(first, isStr(x.def) ? x.def : '', { concept: s(x.id), aliases: terms.slice(1) });
    }
    for (const x of objs(map.known)) {
      if (x.from === 'everyday') continue;
      const terms = strList(x.terms);
      const first = terms[0];
      if (first) add(first, isStr(x.def) ? x.def : '', { concept: s(x.id), aliases: terms.slice(1) });
    }
    for (const sec of objs(c.sections))
      for (const b of objs(sec.blocks))
        if (b.t === 'terms') for (const it of objs(b.items)) if (isStr(it.term)) add(it.term, isStr(it.def) ? it.def : '', {});
  }
  const entries = [...out.values()].map(x => entryOf(x)).filter((x): x is GlossaryEntry => x !== null);
  // derived ontology: what each concept is built on, all under the field; no chapter is a node
  const relations: OntologyRelation[] = [];
  for (const c of cs)
    for (const x of objs(obj(c.map).concepts)) {
      const from = byConcept.get(s(x.id));
      for (const n of strList(x.needs)) {
        const to = byConcept.get(n);
        if (from && to && from !== to && !relations.some(r => r.from === from && r.to === to))
          relations.push({ from, rel: 'requires', to });
      }
    }
  const root = '@field';
  const nodes: OntologyNode[] = [{ id: root, label: field ?? '', kind: 'field' }];
  for (const e of entries) relations.push({ from: e.id, rel: 'related_to', to: root });
  return { entries: entries.map(e => ({ ...e, derived: true })), ontology: { root, nodes, relations } };
}

/** the lexicon of a pack: its own glossary and ontology (in the language read, when a translation brings one), or the derived
    one */
export function lexiconOf(
  pack: { readonly glossary?: unknown; readonly ontology?: unknown; readonly chapters?: unknown; readonly field?: string },
  tr?: unknown,
  /** false: the pack's own cards only (the checks); true: an older pack's derived cards fill what its cards do not cover (the app) */
  supplement = true,
): Lexicon {
  const own = objs(obj(pack.glossary).entries)
    .map(entryOf)
    .filter((x): x is GlossaryEntry => x !== null);
  if (own.length) {
    // a partial glossary (an older pack that got its first cards from a lesson update) keeps the derived cards of the terms
    // it does not cover yet, so nothing the learner had disappears
    const ids = new Set(own.map(e => e.id)),
      words = new Set(own.flatMap(e => entryWords(e).map(w => w.toLowerCase())));
    const d = supplement ? deriveGlossary(list(pack.chapters), pack.field) : null;
    const extra = (d?.entries ?? []).filter(e => !ids.has(e.id) && !entryWords(e).some(w => words.has(w.toLowerCase())));
    const entries = [...(tr ? translateEntries(own, tr) : own), ...extra];
    const onto = ontologyOf(pack.ontology, tr);
    const ontology = d && extra.length && !onto.nodes.length && !onto.relations.length ? d.ontology : onto;
    return supplement
      ? shownLexicon(entries, ontology, false)
      : { entries, byId: new Map(entries.map(e => [e.id, e])), ontology, derived: false };
  }
  const d = deriveGlossary(list(pack.chapters), pack.field);
  return shownLexicon(d.entries, d.ontology, true);
}

/** is a card one the app never shows: its term (as the learner reads it, translated) is not a word — a sequence, a number
    ([glossary.notword]); a pack saved before the rule may still have one */
export const hiddenCard = (e: GlossaryEntry): boolean => notAWord(e.term, e.kind === 'acronym' ? e.expansion : undefined) !== '';

/** the lexicon the app shows: without the hidden cards, and without every reference to them (other cards' related,
    confusedWith and parts, the ontology's nodes and relations), so no removed card surfaces as a raw id. The checks read
    the pack's own cards (supplement false) and keep them all. */
function shownLexicon(all: readonly GlossaryEntry[], ontology: Ontology, derived: boolean): Lexicon {
  const gone = new Set(all.filter(hiddenCard).map(e => e.id));
  const entries = gone.size
    ? all
        .filter(e => !gone.has(e.id))
        .map(e => {
          const out: Record<string, unknown> = { ...e };
          if (e.related) out['related'] = e.related.filter(r => !gone.has(r));
          if (e.confusedWith) out['confusedWith'] = e.confusedWith.filter(c => !gone.has(c.id));
          if (e.parts)
            out['parts'] = e.parts.map(p =>
              p.ref && gone.has(p.ref) ? { part: p.part, stands: p.stands, ...(p.what ? { what: p.what } : {}) } : p,
            );
          return out as unknown as GlossaryEntry;
        })
    : [...all];
  const onto = gone.size
    ? {
        ...(ontology.root !== undefined && !gone.has(ontology.root) ? { root: ontology.root } : {}),
        nodes: ontology.nodes.filter(n => !gone.has(n.id)),
        relations: ontology.relations.filter(r => !gone.has(r.from) && !gone.has(r.to)),
      }
    : ontology;
  return { entries, byId: new Map(entries.map(e => [e.id, e])), ontology: onto, derived };
}

/** the words that count as an entry in a text: its term and aliases (an acronym's expansion too) */
export const entryWords = (e: GlossaryEntry): string[] => [
  e.term,
  ...(e.aliases ?? []),
  ...(e.forms ?? []),
  ...(e.expansion ? [e.expansion] : []),
];

const RES = new WeakMap<GlossaryEntry, RegExp[]>();
/** the patterns of an entry's words (the Q0 matcher: whole words, Greek in every form, plural s) */
export function entryPatterns(e: GlossaryEntry): RegExp[] {
  let r = RES.get(e);
  if (!r) {
    r = entryWords(e)
      .map(termRe)
      .filter((x): x is RegExp => x !== null);
    RES.set(e, r);
  }
  return r;
}

/** where an entry's words first appear in a text: [start, end) in the text as written, or null */
export function firstIn(e: GlossaryEntry, text: string): readonly [number, number] | null {
  const { f, at } = folded(text);
  let best: [number, number] | null = null;
  for (const r of entryPatterns(e)) {
    const m = r.exec(f);
    if (!m) continue;
    const a = at[m.index] ?? 0,
      b = at[m.index + m[0].length - 1] ?? a;
    const end = b + ((text.codePointAt(b) ?? 0) > 0xffff ? 2 : 1);
    if (!best || a < best[0] || (a === best[0] && end > best[1])) best = [a, end];
  }
  return best;
}

/** does the text use the entry? */
export const usesEntry = (e: GlossaryEntry, text: string): boolean => firstIn(e, text) !== null;

/** the entries a text uses, in the order of their first appearance */
export function entriesIn(lex: Lexicon, text: string): GlossaryEntry[] {
  return lex.entries
    .map(e => ({ e, at: firstIn(e, text) }))
    .filter((x): x is { e: GlossaryEntry; at: readonly [number, number] } => x.at !== null)
    .sort((a, b) => a.at[0] - b.at[0])
    .map(x => x.e);
}

/** the relations of a node both ways, read as sentences: [the relation, the other node, outgoing] */
export function relationsOf(onto: Ontology, id: string): { readonly rel: string; readonly other: string; readonly out: boolean }[] {
  return onto.relations.flatMap(r => [
    ...(r.from === id ? [{ rel: r.rel, other: r.to, out: true }] : []),
    ...(r.to === id && r.from !== id ? [{ rel: r.rel, other: r.from, out: false }] : []),
  ]);
}

/** a node's label: its entry's term, the ontology node's label, else its id */
export function labelOf(lex: Lexicon, id: string): string {
  return lex.byId.get(id)?.term ?? lex.ontology.nodes.find(n => n.id === id)?.label ?? id;
}

/** every node of the ontology: the glossary's entries and the extra nodes, each once */
export function ontologyNodes(
  lex: Lexicon,
): { readonly id: string; readonly label: string; readonly kind: string; readonly entry: boolean }[] {
  const seen = new Set<string>();
  const out: { id: string; label: string; kind: string; entry: boolean }[] = [];
  for (const e of lex.entries) {
    seen.add(e.id);
    out.push({ id: e.id, label: e.term, kind: e.category ?? e.kind, entry: true });
  }
  for (const n of lex.ontology.nodes)
    if (!seen.has(n.id)) {
      seen.add(n.id);
      out.push({ id: n.id, label: n.label, kind: n.kind ?? '', entry: false });
    }
  return out;
}
