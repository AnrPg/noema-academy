/* noema-lite — the glossary rule (pack.glossary, Q11): a card for every term and acronym of the lessons, every acronym's parts
   explained (the real case: a DNA-replication lesson that named the CMG helicase and "Cdc45-MCM-GINS" without explaining
   any of them), drills of each card's own, an ontology that places every card; and the model the study pages read. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGlossary, checkTrGlossary } from './glossary.ts';
import {
  deriveGlossary,
  entriesIn,
  firstIn,
  lexiconOf,
  relationsOf,
  translateEntries,
  wholeWord,
  type GlossaryEntry,
} from './glossary_model.ts';
import { checkPack } from './pack.ts';
import { notAWord } from './termmatch.ts';
import { ruleGate } from './switches.ts';

// the rules as they work when they are on (switches.ts RULE_SWITCHES; paused for now at the owner's request: switches.test.ts)
ruleGate.glossary = true;
ruleGate.minigames = true;

const long = (x: string): string => `${x} `.repeat(70).trim();
const drills = (term: string) => [
  {
    q: `Which molecule or complex is described: ${term.length > 3 ? 'the one this card is about' : 'this card'}, in one word?`,
    a: 'x-answer-1',
  },
  { q: 'Where in the cell does it work, and when in the cell cycle?', a: 'x-answer-2' },
  { q: 'What would go wrong without it at the replication fork?', a: 'x-answer-3', options: ['x-answer-3', 'other', 'another'] },
  { q: 'Which step of replication needs it first of all?', a: 'x-answer-4', options: ['x-answer-4', 'later', 'never'] },
  { q: 'Which complex does it work beside most of the time?', a: 'x-answer-5', options: ['x-answer-5', 'apart', 'alone'] },
  { q: 'What kind of molecule is it, at heart and in short?', a: 'x-answer-6', options: ['x-answer-6', 'lipid', 'sugar'] },
];
const card = (id: string, kind: string, term: string, more: object = {}) => ({
  id,
  kind,
  term,
  short: `${term}: a summary of what it is, long enough to be a card.`,
  explain: long(`${term} explained`),
  drills: drills(term),
  refs: [{ title: `${term} — a review`, url: `https://example.org/${id}` }],
  ...more,
});
/** a definition of a class, genus and differentia */
const def = (x: string): string => `A ${x} that a reference ontology of the field defines in one whole sentence.`;
const chapter = {
  id: 'ch01',
  title: 'Helicase',
  sections: [
    {
      id: 'ch01-s01',
      title: 'Unwinding',
      blocks: [{ t: 'p', text: 'The **CMG** helicase (Cdc45-MCM-GINS) unwinds DNA ahead of the fork; the Okazaki fragments come later.' }],
    },
  ],
  exercises: [],
  map: {
    concepts: [
      { id: 'cmg', terms: ['CMG', 'CMG helicase'], in: 'ch01-s01', def: 'the replicative helicase of eukaryotes' },
      { id: 'okazaki', terms: ['Okazaki fragment'], in: 'ch01-s01', def: 'a short piece of the lagging strand' },
    ],
    known: [{ id: 'dna', terms: ['DNA'], from: '@step-1' }],
  },
};
const glossary = {
  entries: [
    card('cmg', 'acronym', 'CMG', {
      expansion: 'Cdc45–MCM–GINS',
      aliases: ['CMG helicase'],
      parts: [
        { part: 'C', stands: 'Cdc45', ref: 'cdc45' },
        { part: 'M', stands: 'MCM', ref: 'mcm' },
        { part: 'G', stands: 'GINS', ref: 'gins' },
      ],
    }),
    card('cdc45', 'term', 'Cdc45'),
    card('mcm', 'acronym', 'MCM', {
      expansion: 'minichromosome maintenance',
      parts: [{ part: 'MCM', stands: 'minichromosome maintenance', what: 'the six-subunit ring Mcm2–7 that encircles DNA' }],
    }),
    card('gins', 'acronym', 'GINS', {
      expansion: 'Go-Ichi-Ni-San',
      parts: [
        { part: 'GINS', stands: 'Go-Ichi-Ni-San', what: 'Japanese for 5-1-2-3, the numbers of its four subunits Sld5, Psf1, Psf2, Psf3' },
      ],
    }),
    card('okazaki', 'term', 'Okazaki fragment'),
    card('dna', 'acronym', 'DNA', {
      expansion: 'deoxyribonucleic acid',
      parts: [{ part: 'DNA', stands: 'deoxyribonucleic acid', what: 'the double helix that carries the genes' }],
    }),
  ],
};
/** the field's own classification (root → branches → classes → terms), with cross-links of several kinds */
const ontology = {
  root: 'molecular-biology',
  nodes: [
    { id: 'molecular-biology', label: 'Molecular biology', def: def('branch of biology') },
    { id: 'protein-complex', label: 'Protein complex', def: def('molecular entity of several proteins') },
    { id: 'nucleic-acid', label: 'Nucleic acid', def: def('polymer of nucleotides') },
    { id: 'dna-replication', label: 'DNA replication', def: def('biological process copying DNA') },
    { id: 'helicase', label: 'Helicase', def: def('protein complex that unwinds a double helix') },
    { id: 'replisome', label: 'Replisome', def: def('protein complex that copies DNA at a fork') },
  ],
  relations: [
    { from: 'protein-complex', rel: 'part_of', to: 'molecular-biology' },
    { from: 'nucleic-acid', rel: 'part_of', to: 'molecular-biology' },
    { from: 'dna-replication', rel: 'part_of', to: 'molecular-biology' },
    { from: 'helicase', rel: 'is_a', to: 'protein-complex' },
    { from: 'replisome', rel: 'is_a', to: 'protein-complex' },
    { from: 'cmg', rel: 'is_a', to: 'helicase' },
    { from: 'cmg', rel: 'part_of', to: 'replisome' },
    { from: 'cdc45', rel: 'part_of', to: 'cmg' },
    { from: 'mcm', rel: 'part_of', to: 'cmg' },
    { from: 'gins', rel: 'part_of', to: 'cmg' },
    { from: 'dna', rel: 'is_a', to: 'nucleic-acid' },
    { from: 'okazaki', rel: 'is_a', to: 'nucleic-acid' },
    { from: 'cmg', rel: 'binds', to: 'dna' },
    { from: 'replisome', rel: 'participates_in', to: 'dna-replication' },
    { from: 'dna-replication', rel: 'has_input', to: 'dna' },
    { from: 'dna-replication', rel: 'has_output', to: 'okazaki' },
  ],
};
const pack = (g: unknown = glossary, o: unknown = ontology) => ({
  format: 'noema-pack',
  subject: { id: 'dna-rep', title: 'DNA replication' },
  chapters: [chapter],
  ...(g ? { glossary: g } : {}),
  ...(o ? { ontology: o } : {}),
});
const checks = (p: Readonly<Record<string, unknown>>): string[] => checkGlossary(p).map(i => i.msg);
const TREE = new Set(['is_a', 'part_of', 'instance_of', 'member_of']);

test('a whole glossary and ontology pass', () => {
  assert.deepEqual(checks(pack()), []);
});

test('no glossary: one issue that says what to write', () => {
  const m = checks(pack(null, null));
  assert.equal(m.length, 1);
  assert.match(m[0] ?? '', /\[glossary\.present\].*glossary\.json/);
});

test('the CMG case: an acronym of the lesson without a card, and its parts without theirs', () => {
  const only = { entries: glossary.entries.filter(e => e.id !== 'cmg') };
  assert.ok(
    checks(pack(only)).some(m => /\[glossary\.coverage\].*CMG/.test(m)),
    'CMG has no card',
  );
  const noParts = {
    entries: glossary.entries.map(e => (e.id === 'cmg' ? { ...e, parts: undefined } : e)).filter(e => e.id !== 'mcm' && e.id !== 'gins'),
  };
  const m = checks(pack(noParts, { ...ontology, relations: ontology.relations.filter(r => r.from !== 'mcm' && r.from !== 'gins') }));
  assert.ok(
    m.some(x => /\[glossary\.acronyms\].*cmg.*parts/.test(x)),
    'an acronym needs its parts',
  );
  assert.ok(
    m.some(x => /\[glossary\.acronyms\].*MCM, which has no card/.test(x)),
    'MCM inside the expansion needs a card',
  );
  assert.ok(
    m.some(x => /\[glossary\.acronyms\].*GINS, which has no card/.test(x)),
    'GINS too',
  );
});

test('a known concept from an earlier step needs a card too; everyday life does not', () => {
  const noDna = { entries: glossary.entries.filter(e => e.id !== 'dna') };
  const o = { ...ontology, relations: ontology.relations.filter(r => r.to !== 'dna') };
  assert.ok(checks(pack(noDna, o)).some(m => /\[glossary\.coverage\].*dna.*DNA/.test(m)));
  const everyday = { ...chapter, map: { ...chapter.map, known: [{ id: 'dna', terms: ['DNA'], from: 'everyday' }] } };
  // DNA is still an acronym of the text: it needs a card as an acronym
  assert.ok(checkGlossary({ ...pack(noDna, o), chapters: [everyday] }).some(i => /the acronym “DNA”/.test(i.msg)));
});

test('cards: a summary, an explanation, drills without the answer in the question', () => {
  const bad = {
    entries: glossary.entries.map(e =>
      e.id === 'okazaki'
        ? { ...e, short: 'short', explain: 'too short', drills: [{ q: 'What is an Okazaki fragment exactly?', a: 'Okazaki fragment' }] }
        : e,
    ),
  };
  const m = checks(pack(bad));
  assert.ok(m.some(x => /\[glossary\.cards\].*okazaki.*short/.test(x)));
  assert.ok(m.some(x => /\[glossary\.cards\].*okazaki.*explain has 2 words/.test(x)));
  assert.ok(m.some(x => /\[glossary\.drills\].*okazaki.*1 drills, needs >= 3/.test(x)));
  assert.ok(m.some(x => /\[glossary\.drills\].*answer is written in the question/.test(x)));
});

test('ontology: every card placed, known relations, broader ideas, one map', () => {
  const m = checks(
    pack(glossary, {
      nodes: [],
      relations: [
        { from: 'cmg', rel: 'eats', to: 'nowhere' },
        { from: 'cdc45', rel: 'part_of', to: 'mcm' },
      ],
    }),
  );
  assert.ok(m.some(x => /rel "eats"/.test(x)));
  assert.ok(m.some(x => /"nowhere" is not a card or a node/.test(x)));
  assert.ok(m.some(x => /cards in no relation: .*gins/.test(x)));
  assert.ok(m.some(x => /broader idea/.test(x)));
  assert.ok(m.some(x => /separate pieces/.test(x)));
});

test('checkPack: errors for a new pack through the connector, warnings for an older one', () => {
  const p = { ...pack(null, null), subject: { id: 'dna-rep', title: 'DNA', authoring: { rules: 2, by: 'claude' } } };
  const fresh = checkPack({ ...p, builtAt: '2026-12-17T00:00:00Z' }, null, { requireQuality: true }, () => ({ errors: [], warnings: [] }));
  assert.ok(fresh.errors.some(e => e.startsWith('[pack.glossary] [glossary.present]')));
  const old = checkPack({ ...p, builtAt: '2026-12-01T00:00:00Z' }, null, { requireQuality: true }, () => ({ errors: [], warnings: [] }));
  assert.ok(!old.errors.some(e => e.includes('[pack.glossary]')));
  assert.ok(old.warnings.some(e => e.includes('[pack.glossary]')));
});

test('a translation carries every card in its language', () => {
  const p = pack();
  assert.match(checkTrGlossary({ chapters: [] }, p)[0] ?? '', /not translated/);
  const t = { glossary: { entries: glossary.entries.map(e => ({ id: e.id, short: 'περίληψη', explain: 'εξήγηση' })) } };
  assert.deepEqual(checkTrGlossary(t, p), []);
  const lex = lexiconOf(p, t.glossary);
  assert.equal(lex.byId.get('cmg')?.short, 'περίληψη');
  assert.equal(lex.byId.get('cmg')?.term, 'CMG', 'the term stays when the translation does not give one');
  assert.equal(translateEntries(lex.entries, { entries: [] }).length, 6);
});

test('the model: first occurrences, the entries a text uses in order, relations both ways', () => {
  const lex = lexiconOf(pack());
  const text = chapter.sections[0]?.blocks[0]?.text ?? '';
  assert.deepEqual(
    entriesIn(lex, text).map(e => e.id),
    ['cmg', 'cdc45', 'mcm', 'gins', 'dna', 'okazaki'],
  );
  const cmg = lex.byId.get('cmg') as GlossaryEntry;
  const at = firstIn(cmg, text);
  assert.ok(at);
  assert.equal(text.slice(at[0], at[1]), 'CMG', 'the first place the card is named');
  assert.deepEqual(
    relationsOf(lex.ontology, 'cmg').map(r => `${r.out ? '→' : '←'}${r.rel}:${r.other}`),
    ['→is_a:helicase', '→part_of:replisome', '←part_of:cdc45', '←part_of:mcm', '←part_of:gins', '→binds:dna'],
  );
  // Greek: a term in another case is the same card
  const gr = lexiconOf({ glossary: { entries: [card('kyt', 'term', 'κύτταρο')] } });
  assert.deepEqual(
    entriesIn(gr, 'Μέσα στα κύτταρα του σώματος').map(e => e.id),
    ['kyt'],
  );
});

test('a pack without a glossary gets one derived from its maps', () => {
  const lex = lexiconOf({ chapters: [chapter] });
  assert.equal(lex.derived, true);
  assert.deepEqual(
    lex.entries.map(e => [e.term, e.kind]),
    [
      ['CMG', 'acronym'],
      ['Okazaki fragment', 'term'],
      ['DNA', 'acronym'],
    ],
  );
  assert.equal(lex.byId.get('cmg')?.short, 'the replicative helicase of eukaryotes');
  // never the chapters: a pack's chapters are how it teaches, not how its field is organised
  assert.ok(!lex.ontology.nodes.some(n => n.kind === 'chapter' || n.id === '@ch01'));
  assert.ok(!lex.entries.some(e => e.category === 'Helicase' || e.category === 'ch01'), 'no chapter as a category');
});

test('a derived card reads a large chapter once, whatever it shares or carries inline', () => {
  // a block shared a thousand times, each holding a thousand 1 KB strings: read naively, a gigabyte of text
  const inner = { items: Array.from({ length: 1000 }, () => 'x'.repeat(1000)) };
  const shared = { blocks: Array.from({ length: 1000 }, () => inner) };
  const big = {
    id: 'ch01',
    title: 'Βάσεις',
    sections: [
      {
        id: 'ch01-s01',
        blocks: [
          { t: 'p', text: 'Οι πουρίνες.' },
          { t: 'img', data: `data:image/png;base64,${'A'.repeat(1000)}` },
        ],
      },
      ...Array.from({ length: 50 }, () => shared),
    ],
    exercises: [],
    map: { concepts: [{ id: 'purine', terms: ['πουριν*'], in: 'ch01-s01', def: 'βάσεις με δύο δακτυλίους' }] },
  };
  const lex = lexiconOf({ chapters: [big] });
  assert.equal(lex.entries[0]?.term, 'πουρίνες');
});

test('the shape of the map: a classification of the field, deep, branched, defined and interconnected', () => {
  // the flat map of an older step: every term straight under its chapter, only "requires" between them
  const flat = {
    root: 'molecular-biology',
    nodes: [
      { id: 'molecular-biology', label: 'Molecular biology' },
      { id: 'ch1', label: 'Helicase', kind: 'chapter' },
    ],
    relations: [
      { from: 'ch1', rel: 'part_of', to: 'molecular-biology' },
      ...glossary.entries.map(e => ({ from: e.id, rel: 'part_of', to: 'ch1' })),
      { from: 'cmg', rel: 'requires', to: 'dna' },
    ],
  };
  const m = checks(pack(glossary, flat));
  assert.ok(
    m.some(x => /\[ontology\.domain\].*ch1 \(Helicase\) is a chapter/.test(x)),
    'a chapter is not a class of the field',
  );
  assert.ok(
    m.some(x => /\[ontology\.domain\].*molecular-biology.*def/.test(x)),
    'every broader idea defined',
  );
  assert.ok(m.some(x => /\[ontology\.hierarchy\].*2 levels deep, needs >= 3/.test(x)));
  assert.ok(m.some(x => /\[ontology\.relations\].*2 kinds of relation/.test(x)));
  assert.ok(m.some(x => /\[ontology\.relations\].*2 of 6 cards have a relation beyond the classification, needs >= 3/.test(x)));
  // links among broader ideas link no card
  const amongNodes = {
    ...ontology,
    relations: [
      ...ontology.relations.filter(r => TREE.has(r.rel)),
      { from: 'helicase', rel: 'binds', to: 'nucleic-acid' },
      { from: 'replisome', rel: 'participates_in', to: 'dna-replication' },
      { from: 'dna-replication', rel: 'requires', to: 'helicase' },
      { from: 'protein-complex', rel: 'contrasts_with', to: 'nucleic-acid' },
    ],
  };
  assert.ok(checks(pack(glossary, amongNodes)).some(x => /0 of 6 cards have a relation beyond/.test(x)));
  // a broader idea joined to the rest only by a cross-link is outside the classification
  const looseNode = {
    ...ontology,
    nodes: [...ontology.nodes, { id: 'polymerase', label: 'Polymerase', def: def('enzyme that builds a polymer') }],
    relations: [...ontology.relations, { from: 'polymerase', rel: 'participates_in', to: 'dna-replication' }],
  };
  assert.ok(checks(pack(glossary, looseNode)).some(x => /\[ontology\.hierarchy\].*polymerase: their .* never reaches the root/.test(x)));
  // too many children under one class, an is_a circle, a card outside the classification
  const wide = {
    ...ontology,
    nodes: [
      ...ontology.nodes,
      ...Array.from({ length: 13 }, (_, i) => ({ id: `k${String(i)}`, label: `K${String(i)}`, def: def('kind') })),
    ],
    relations: [
      ...ontology.relations.filter(r => !(r.from === 'okazaki' && r.rel === 'is_a')),
      ...Array.from({ length: 13 }, (_, i) => ({ from: `k${String(i)}`, rel: 'is_a', to: 'nucleic-acid' })),
      { from: 'helicase', rel: 'is_a', to: 'cmg' },
    ],
  };
  const w = checks(pack(glossary, wide));
  assert.ok(w.some(x => /\[ontology\.hierarchy\].*nucleic-acid \(Nucleic acid\) has 14 children directly, at most 12/.test(x)));
  assert.ok(w.some(x => /\[ontology\.hierarchy\].*is_a goes round in a circle/.test(x)));
  assert.ok(w.some(x => /\[ontology\.hierarchy\].*no place in the classification: okazaki/.test(x)));
});

test('research: a card teaches the idea on its own, with references beyond the pack', () => {
  const p = {
    ...pack({
      entries: glossary.entries.map(e =>
        e.id === 'okazaki'
          ? { ...e, refs: [{ title: 'the source', url: 'https://source.example/book' }], explain: long('as this lesson says') }
          : e.id === 'dna'
            ? { ...e, refs: undefined, aliases: ['DNA*'] }
            : e,
      ),
    }),
    sources: { items: [{ url: 'https://source.example/book' }] },
  };
  const m = checks(p);
  assert.ok(
    m.some(x => /\[glossary\.research\].*okazaki.*refs/.test(x)),
    'a source of the pack is not research',
  );
  assert.ok(m.some(x => /\[glossary\.research\].*okazaki.*speaks of the lesson/.test(x)));
  assert.ok(m.some(x => /\[glossary\.research\].*dna.*refs/.test(x)));
  assert.ok(m.some(x => /\[glossary\.research\].*"DNA\*" is a stem/.test(x)));
});

test('checkPack: the shape and research checks bind packs built since their own time', () => {
  const g = { entries: glossary.entries.map(e => ({ ...e, refs: undefined })) };
  const p = { ...pack(g), subject: { id: 'dna-rep', title: 'DNA', authoring: { rules: 2, by: 'claude' } } };
  const run = (builtAt: string) => checkPack({ ...p, builtAt }, null, { requireQuality: true }, () => ({ errors: [], warnings: [] }));
  const before = run('2026-12-17T08:00:00Z');
  assert.ok(!before.errors.some(e => e.includes('[glossary.research]')));
  assert.ok(before.warnings.some(e => e.includes('[glossary.research]')));
  assert.ok(run('2026-12-18T00:00:00Z').errors.some(e => e.includes('[glossary.research]')));
});

test('an older pack that gets its first cards keeps its derived ones in the app (not in the checks)', () => {
  const p = { ...pack({ entries: glossary.entries.filter(e => e.id === 'dna') }, null) };
  const app = lexiconOf(p);
  assert.ok(app.byId.has('dna') && app.entries.length > 1, 'the derived cards of the other terms stay');
  assert.equal(lexiconOf(p, undefined, false).entries.length, 1, 'the checks see the own cards only');
});

test('a lesson acronym whose card is not kind acronym is named, and a broader node alone is a piece of the map', () => {
  const asTerm = { entries: glossary.entries.map(e => (e.id === 'dna' ? { ...e, kind: 'term' } : e)) };
  assert.ok(checks(pack(asTerm)).some(m => /\[glossary\.acronyms\].*“DNA” has the card dna of kind term/.test(m)));
  const lonely = { ...ontology, nodes: [...ontology.nodes, { id: 'alone', label: 'Alone' }] };
  assert.ok(checks(pack(glossary, lonely)).some(m => /\[ontology\.map\].*separate pieces/.test(m)));
});

test("the drills' form: many per card, at least half tapped, choices with three options, typed answers of three words at most", () => {
  const p = pack({
    entries: glossary.entries.map(e =>
      e.id === 'okazaki'
        ? {
            ...e,
            drills: [
              { q: 'What is made on the lagging strand, piece by piece?', a: 'short pieces of new DNA made backwards' },
              { q: 'Which enzyme joins these pieces together at the end?', a: 'ligase', options: ['ligase', 'primase'] },
              { q: 'Which strand is made in these pieces, and why that one?', a: 'lagging' },
              { q: 'Which enzyme lays down the primers for these pieces?', a: 'primase', options: ['primase'] },
              { q: 'How long is one of these pieces in a human cell?', a: '' },
            ],
          }
        : e,
    ),
  });
  const m = checkGlossary(p).map(i => i.msg);
  assert.ok(m.some(x => /\[glossary\.drillForm\].*okazaki.*4 drills, needs >= 6/.test(x)));
  // counted as written: the one-option list (which the model drops) is a choice with too few options, the empty answer a drill to fix
  assert.ok(m.some(x => /\[glossary\.drillForm\].*okazaki.*2 of 5 drills are choices/.test(x)));
  assert.ok(m.some(x => /\[glossary\.drillForm\].*okazaki.*drills\[3\] has 1 options, needs >= 3/.test(x)));
  assert.ok(m.some(x => /\[glossary\.drills\].*okazaki.*drills\[4\] needs a question q and an answer a/.test(x)));
  assert.ok(m.some(x => /\[glossary\.drillForm\].*okazaki.*drills\[1\] has 2 options, needs >= 3/.test(x)));
  assert.ok(m.some(x => /\[glossary\.drillForm\].*okazaki.*drills\[0\]: a typed answer of 7 words/.test(x)));
  assert.ok(!m.some(x => /drills\[2\]: a typed answer/.test(x)));
  assert.equal(m.filter(x => x.includes('drillForm') && !x.includes('okazaki')).length, 0);
});

test('a derived card shows the whole word, not the stem of the map (πουρίν* → πουρίνη)', () => {
  const text = 'Οι πουρίνες είναι δύο. Η πουρίνη έχει δύο δακτυλίους. Κάθε πουρίνη ζευγαρώνει με μια πυριμιδίνη. Η αδενίνη.';
  assert.equal(wholeWord('πουρίν*', text), 'πουρίνη');
  assert.equal(wholeWord('πυριμιδίν*', text), 'πυριμιδίνη');
  assert.equal(wholeWord('γουανίν*', text), 'γουανίν', 'a stem the text never completes stays as it is');
  assert.equal(wholeWord('DNA', text), 'DNA');
  assert.equal(wholeWord('Αδενίν*', text), 'Αδενίνη', 'the capital of the map is kept');
  // a phrase: only completions of the whole phrase count
  const t2 = 'Ένα δομικό στιγμιότυπο. Τα στιγμιότυπα, τα στιγμιότυπα.';
  assert.equal(wholeWord('δομικό στιγμιότυπ*', t2), 'δομικό στιγμιότυπο');
  assert.equal(wholeWord('δομικό στιγμιότυπ*', 'στιγμιότυπα στιγμιότυπα'), 'δομικό στιγμιότυπ');
  const chapter = {
    id: 'c1',
    title: 'Βάσεις',
    sections: [{ id: 's1', title: 'Βάσεις', blocks: [{ t: 'p', text }] }],
    map: { concepts: [{ id: 'k1', terms: ['πουρίν*', 'πυριμιδίν*'], def: 'Οι βάσεις.' }] },
  };
  const [e] = deriveGlossary([chapter]).entries;
  assert.ok(e);
  assert.equal(e.term, 'πουρίνη');
  assert.equal(e.id, 'πουριν', "the id stays that of the map's word (stored reviews are keyed by it)");
  assert.deepEqual(e.aliases, ['πυριμιδίνη']);
  // a chapter that writes another form most often is still the same card, not a second one
  const other = { ...chapter, id: 'c2', sections: [{ id: 's2', title: 'x', blocks: [{ t: 'p', text: 'Οι πουρίνες, οι πουρίνες.' }] }] };
  assert.equal(deriveGlossary([chapter, other]).entries.filter(x => x.id.startsWith('πουριν')).length, 1);
});

test('a completed term still finds every form the stem found (πρόβλημ* shown as προβλήματα still links πρόβλημα)', () => {
  const chapter = {
    id: 'c1',
    title: 'x',
    sections: [{ id: 's1', title: 'x', blocks: [{ t: 'p', text: 'Τα προβλήματα. Τα προβλήματα. Ένα πρόβλημα.' }] }],
    map: { concepts: [{ id: 'k1', terms: ['πρόβλημ*'], def: 'x' }] },
  };
  const [e] = deriveGlossary([chapter]).entries;
  assert.ok(e);
  assert.equal(e.term, 'προβλήματα');
  assert.ok(firstIn(e, 'Λύσε ένα πρόβλημα.'), 'the singular still links to the card');
  assert.ok(firstIn(e, 'Τα προβλήματα.'), 'and the plural');
});

test('one idea, one card: an acronym and its spelled-out name, a plural, one concept twice (glossary.merge)', () => {
  const twin = (extra: object) => ({ ...glossary, entries: [...glossary.entries, extra] });
  // the acronym MCM and a card for its expansion
  const a = checkGlossary(pack(twin(card('minichromosome-maintenance', 'term', 'minichromosome maintenance'))));
  const m = a.filter(i => i.check === 'glossary.merge');
  assert.equal(m.length, 1);
  assert.match(m[0]?.msg ?? '', /mcm.*minichromosome-maintenance|minichromosome-maintenance.*mcm/);
  assert.equal(m[0]?.since, '2026-12-18T00:00:00Z');
  // a plural of another card's term
  assert.ok(checks(pack(twin(card('okazaki-2', 'term', 'Okazaki fragments')))).some(x => x.startsWith('[glossary.merge]')));
  // two cards for one concept of the maps
  const both = {
    ...glossary,
    entries: [
      ...glossary.entries.map(e => (e.id === 'okazaki' ? { ...e, concepts: ['okazaki'] } : e)),
      card('lagging-piece', 'term', 'lagging piece', { concepts: ['okazaki'] }),
    ],
  };
  assert.ok(checks(pack(both)).some(x => x.includes('both stand for the concept okazaki')));
  // the whole glossary has none
  assert.equal(checks(pack()).filter(x => x.startsWith('[glossary.merge]')).length, 0);
});

test('a plain DNA sequence is not an acronym: no card asked for TTAGGG, GATC or 5′-ATG-3′', () => {
  const seq = {
    ...chapter,
    sections: [
      {
        id: 'ch01-s01',
        title: 'Unwinding',
        blocks: [
          {
            t: 'p',
            text: 'The **CMG** helicase (Cdc45-MCM-GINS) unwinds DNA; telomeres repeat TTAGGG, Dam methylates GATC and a gene starts at 5′-ATG-3′ (or 3′-UAC-5′ on the mRNA side). Okazaki fragments come later.',
          },
        ],
      },
    ],
  };
  const m = checks({ ...pack(), chapters: [seq] });
  assert.deepEqual(
    m.filter(x => /TTAGGG|GATC|ATG|UAC/.test(x)),
    [],
  );
});

test('a sequence or a number is no card, and the app never shows one (glossary.notword, user rule 2026-12-18)', () => {
  const with_ = (...extra: object[]) => ({ ...glossary, entries: [...glossary.entries, ...extra] });
  const bad = [
    card('gatc', 'acronym', 'GATC', { expansion: 'γουανίνη, αδενίνη, θυμίνη και κυτοσίνη στη σειρά' }),
    card('cgcg', 'acronym', 'CGCG'),
    card('telo', 'acronym', 'GGGTTAGGGTTAGGG'),
    card('start', 'term', '5′-ATG-3′'),
    card('pep', 'term', 'Gly-Ala'),
    card('n42', 'term', '42'),
  ];
  const all = checkGlossary(pack(with_(...bad))).filter(i => i.check === 'glossary.notword');
  assert.deepEqual(
    all.map(i => /\(([a-z0-9]+)\)/.exec(i.msg)?.[1]),
    ['gatc', 'cgcg', 'telo', 'start', 'pep', 'n42'],
  );
  assert.ok(all.every(i => i.since === '2026-12-18T00:00:00Z'));
  assert.match(all[0]?.msg ?? '', /DNA \/ RNA sequence/);
  // a motif named after its sequence, an acronym with those letters among others, a symbol: still cards
  const fine = [
    card('tata', 'term', 'TATA box'),
    card('cpg', 'term', 'CpG island'),
    card('atp', 'acronym', 'ATP'),
    card('na', 'symbol', 'Na'),
    card('tcga', 'acronym', 'TCGA', { expansion: 'The Cancer Genome Atlas' }),
    card('plus', 'symbol', '+'),
    card('ppu', 'term', 'Pay-Per-Use'),
  ];
  assert.equal(checkGlossary(pack(with_(...fine))).filter(i => i.check === 'glossary.notword').length, 0);
  // an alias that is a sequence
  assert.ok(checks(pack(with_(card('dam-site', 'term', 'Dam site', { aliases: ['GATC'] })))).some(x => x.includes('the alias “GATC”')));
  // the app drops such a card even from a pack saved before the rule
  const lx = lexiconOf({ glossary: with_(...bad, ...fine) });
  assert.deepEqual(
    lx.entries.filter(e => ['gatc', 'cgcg', 'telo', 'start', 'pep', 'n42', 'tata', 'atp', 'tcga', 'plus'].includes(e.id)).map(e => e.id),
    ['tata', 'atp', 'tcga', 'plus'],
  );
  // the references to a hidden card go with it: other cards' related and confusedWith, the ontology's nodes and relations
  const refd = lexiconOf({
    glossary: with_(...bad, card('tata', 'term', 'TATA box', { related: ['gatc', 'atp'], confusedWith: [{ id: 'cgcg', why: 'x' }] })),
    ontology: {
      root: 'r',
      nodes: [
        { id: 'r', label: 'R' },
        { id: 'gatc', label: 'GATC' },
      ],
      relations: [
        { from: 'gatc', rel: 'is_a', to: 'r' },
        { from: 'tata', rel: 'is_a', to: 'r' },
      ],
    },
  });
  const tata = refd.byId.get('tata');
  assert.deepEqual([tata?.related, tata?.confusedWith], [['atp'], []]);
  assert.deepEqual(
    refd.ontology.nodes.map(n => n.id),
    ['r'],
  );
  assert.deepEqual(
    refd.ontology.relations.map(r => r.from),
    ['tata'],
  );
  // the checks still read every card of the pack (supplement false)
  assert.ok(lexiconOf({ glossary: with_(...bad) }, undefined, false).byId.has('gatc'));
  // a translation that names a card with a sequence hides it too
  const trd = lexiconOf({ glossary: with_(card('site', 'term', 'Dam site')) }, { entries: [{ id: 'site', term: 'GATC' }] });
  assert.equal(trd.byId.has('site'), false);
  // coverage asks no card for an example sequence a terms block or a map names (no credits spent on it)
  const ex = {
    ...chapter,
    sections: [{ id: 'ch01-s01', title: 'Sites', blocks: [{ t: 'terms', items: [{ term: 'GATC', def: 'the site Dam methylates' }] }] }],
    map: { concepts: [{ id: 'seq', terms: ['TTAGGG'], def: 'the telomere repeat' }] },
  };
  assert.deepEqual(
    checks({ ...pack(), chapters: [ex] }).filter(x => x.startsWith('[glossary.coverage]') && /GATC|TTAGGG/.test(x)),
    [],
  );
  assert.equal(notAWord('UUAGGG'), 'a DNA / RNA sequence');
  assert.equal(notAWord('Gly-Ala-Ser'), 'a peptide sequence');
  assert.equal(notAWord('−40'), 'a number');
  assert.equal(notAWord('−'), '', 'a sign is a symbol, not a number');
  assert.equal(notAWord('CAT'), '', 'three letters may be an acronym');
  assert.equal(notAWord('ACTH'), '', 'H is no base');
});

test('glossary.merge reads symbols exactly and Greek words in every form', () => {
  const sym = (id: string, term: string) => card(id, 'symbol', term);
  const with_ = (...extra: object[]) => ({ ...glossary, entries: [...glossary.entries, ...extra] });
  // p (momentum) and P (power), m (metre) and ms (millisecond): different symbols, different ideas
  const m1 = checks(pack(with_(sym('momentum', 'p'), sym('power', 'P'), sym('metre', 'm'), sym('millisecond', 'ms'))));
  assert.deepEqual(
    m1.filter(x => x.startsWith('[glossary.merge]')),
    [],
  );
  // the same symbol twice is one idea
  assert.ok(checks(pack(with_(sym('momentum', 'p'), sym('momentum-2', 'p')))).some(x => x.startsWith('[glossary.merge]')));
  // a Greek singular and plural (πρωτεΐνη, πρωτεΐνες) without a shared concept id
  const gr = checks(pack(with_(card('protein', 'term', 'πρωτεΐνη'), card('proteins', 'term', 'πρωτεΐνες'))));
  assert.ok(
    gr.some(x => x.startsWith('[glossary.merge]') && x.includes('protein')),
    gr.join('\n'),
  );
});

test('a sequence inside an acronym’s expansion is not a nested acronym', () => {
  const g = {
    ...glossary,
    entries: glossary.entries.map(e =>
      e.id === 'okazaki'
        ? e
        : e.id === 'dna'
          ? {
              ...e,
              parts: [{ part: 'DNA', stands: 'deoxyribonucleic acid (5′-ATG-3′ …)', what: 'the double helix that carries the genes' }],
            }
          : e,
    ),
  };
  assert.deepEqual(
    checks(pack(g)).filter(x => /ATG/.test(x)),
    [],
  );
});
