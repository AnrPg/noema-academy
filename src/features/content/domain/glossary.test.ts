/* noema-lite — the glossary rule (pack.glossary, Q11): a card for every term and acronym of the lessons, every acronym's parts
   explained (the real case: a DNA-replication lesson that named the CMG helicase and "Cdc45-MCM-GINS" without explaining
   any of them), drills of each card's own, an ontology that places every card; and the model the study pages read. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGlossary, checkTrGlossary } from './glossary.ts';
import { entriesIn, firstIn, lexiconOf, relationsOf, translateEntries, wholeWord, type GlossaryEntry } from './glossary_model.ts';
import { checkPack } from './pack.ts';

const long = (x: string): string => `${x} `.repeat(70).trim();
const drills = (term: string) => [
  {
    q: `Which molecule or complex is described: ${term.length > 3 ? 'the one this card is about' : 'this card'}, in one word?`,
    a: 'x-answer-1',
  },
  { q: 'Where in the cell does it work, and when in the cell cycle?', a: 'x-answer-2' },
  { q: 'What would go wrong without it at the replication fork?', a: 'x-answer-3', options: ['x-answer-3', 'other', 'another'] },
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

test('a derived card shows the whole word, never the stem of a knowledge map', () => {
  const gr = {
    id: 'ch01',
    title: 'Βάσεις',
    sections: [{ id: 'ch01-s01', title: 'Βάσεις', blocks: [{ t: 'p', text: 'Οι πουρίνες έχουν δύο δακτυλίους· ο β-φωσφορικός δεσμός.' }] }],
    exercises: [],
    map: {
      concepts: [
        { id: 'purine', terms: ['πουριν*'], in: 'ch01-s01', def: 'βάσεις με δύο δακτυλίους' },
        { id: 'beta', terms: ['β-φωσφορικ*'], in: 'ch01-s01', def: 'ο δεσμός ανάμεσα στα φωσφορικά' },
        { id: 'gone', terms: ['ανυπαρκτ*'], in: 'ch01-s01', def: 'μια λέξη που το κείμενο δεν γράφει' },
      ],
    },
  };
  const lex = lexiconOf({ chapters: [gr] });
  assert.deepEqual(
    lex.entries.map(e => e.term),
    ['πουρίνες', 'β-φωσφορικός', 'ανυπαρκτ…'],
  );
  assert.deepEqual(lex.entries[0]?.match, ['πουριν*'], 'the stem only finds the word');
  assert.equal(
    lex.entries.find(e => e.term === 'πουρίνες')?.id,
    'πουριν',
    'the id comes from the stem, as before: the progress kept under gl:<id> stays',
  );
  assert.deepEqual(
    entriesIn(lex, 'Η αδενίνη είναι πουρίνη').map(e => e.term),
    ['πουρίνες'],
    'the stem still finds every form in the text',
  );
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

test('wholeWord: the first whole word a stem finds, its case kept', () => {
  assert.equal(wholeWord('πουριν*', 'Πουρίνες και πυριμιδίνες.'), 'πουρίνες');
  assert.equal(wholeWord('DNA', 'anything'), 'DNA');
  assert.equal(wholeWord('ανυπαρκτ*', 'κάτι άλλο'), 'ανυπαρκτ…');
});

test('a lesson acronym whose card is not kind acronym is named, and a broader node alone is a piece of the map', () => {
  const asTerm = { entries: glossary.entries.map(e => (e.id === 'dna' ? { ...e, kind: 'term' } : e)) };
  assert.ok(checks(pack(asTerm)).some(m => /\[glossary\.acronyms\].*“DNA” has the card dna of kind term/.test(m)));
  const lonely = { ...ontology, nodes: [...ontology.nodes, { id: 'alone', label: 'Alone' }] };
  assert.ok(checks(pack(glossary, lonely)).some(m => /\[ontology\.map\].*separate pieces/.test(m)));
});
