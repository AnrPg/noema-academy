/* noema-academy — the drill kit (docs/GLOSSARY.md "The drill kit"): the drills of a card built by code from what the author
   researched, balanced and free of answer leaks by construction, with notes that name the kit field to rewrite. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDrills } from './glossary_drills.ts';
import { checkLeaks } from './leaks.ts';

const glossary = {
  entries: [
    {
      id: 'cmg',
      kind: 'acronym',
      term: 'CMG',
      expansion: 'Cdc45–MCM–GINS',
      parts: [
        { part: 'C', stands: 'Cdc45', what: 'a protein that joins the helicase in S phase' },
        { part: 'M', stands: 'MCM2–7', what: 'the six-subunit ring loaded on origins in G1' },
        { part: 'G', stands: 'GINS', what: 'a four-protein complex that clamps the ring shut' },
      ],
      short: 'The replicative helicase of eukaryotes: Cdc45, the MCM2–7 ring and GINS, assembled at origins in S phase.',
      explain: 'The active helicase of the eukaryotic replisome.',
    },
    {
      id: 'pcna',
      kind: 'acronym',
      term: 'PCNA',
      expansion: 'proliferating cell nuclear antigen',
      short: 'The sliding clamp.',
      explain: '…',
    },
    { id: 'rfc', kind: 'acronym', term: 'RFC', expansion: 'replication factor C', short: 'The clamp loader.', explain: '…' },
  ],
};
const ontology = {
  root: 'molecular-biology',
  nodes: [
    { id: 'molecular-biology', label: 'Molecular biology' },
    { id: 'helicase', label: 'helicase' },
    { id: 'sliding-clamp', label: 'Sliding clamp' },
    { id: 'clamp-loader', label: 'Clamp loader' },
  ],
  relations: [
    { from: 'cmg', rel: 'is_a', to: 'helicase' },
    { from: 'pcna', rel: 'is_a', to: 'sliding-clamp' },
    { from: 'rfc', rel: 'is_a', to: 'clamp-loader' },
  ],
};
const kit = {
  format: 'noema.glossary-kit/v1',
  cards: {
    cmg: {
      gist: 'The active eukaryotic helicase built from three parts at the start of S phase',
      wrongGists: [
        'The primase that lays short RNA starters on the lagging strand template',
        'The sliding clamp that keeps polymerase delta on the DNA during synthesis',
        'The loader that opens a ring and closes it around a primed template',
        'An enzyme',
      ],
      does: 'It unwinds the parental duplex ahead of the fork, on the leading template',
      wrongDoes: [
        'It joins Okazaki fragments into one continuous lagging strand',
        'It relieves the twisting stress that builds up ahead of the fork',
        'It removes RNA primers and fills the gaps with DNA nucleotides',
      ],
      example: 'Budding-yeast replisomes moving along a chromosome arm',
      wrongExamples: ['Bacterial DnaB rings loaded by DnaC at oriC', 'Topoisomerase cutting both strands at once'],
      nearTerms: ['MCM double hexamer', 'DNA polymerase epsilon', 'PCNA', 'RFC'],
      cue: 'the eukaryotic replicative helicase, active only after origin firing',
      wrongExpansions: ['Cdt1–MCM–ORC', 'Cdc6–ORC–GINS', 'Cdc7–Dbf4–MCM'],
    },
  },
};

test('a whole kit gives >= 6 drills, most of them tapped, balanced, free of leaks', () => {
  const b = buildDrills(glossary, ontology, kit);
  assert.deepEqual(b.built, ['cmg']);
  assert.deepEqual(b.notes, []);
  const ds = (b.glossary.entries as { id: string; drills?: { q: string; a: string; options?: string[] }[] }[])[0]?.drills ?? [];
  assert.ok(ds.length >= 6, `${String(ds.length)} drills`);
  assert.ok(ds.filter(d => d.options).length * 2 >= ds.length);
  for (const d of ds) {
    if (d.options) {
      assert.ok(d.options.includes(d.a));
      assert.ok(d.options.length >= 3 && d.options.length <= 4);
    } else assert.ok(d.a.split(/\s+/).length <= 3);
    assert.ok(!d.q.includes(d.a) || d.a.length < 4, d.q);
  }
  // the shortest wrong gist (“An enzyme”) is left out: the closest in length are used
  assert.ok(!ds.some(d => d.options?.includes('An enzyme')));
  // a class is written as the map shows it, every option with a capital
  const k = ds.find(d => d.q.includes('kind of'));
  assert.equal(k?.a, 'Helicase');
  // the cards the kit does not cover keep their drills (none here)
  assert.equal((b.glossary.entries as { drills?: unknown }[])[1]?.drills, undefined);
  const L = checkLeaks({ glossary: b.glossary }, { fresh: true });
  assert.deepEqual([...L.errors, ...L.warnings], []);
});

test('the notes name what to rewrite: a missing field, a gist that names the term, a number only the right option has', () => {
  const bad = {
    cards: {
      cmg: { ...kit.cards.cmg, gist: 'CMG is the helicase', does: 'It unwinds 2 kb a minute', wrongGists: ['x'] },
      ghost: { gist: 'g' },
    },
  };
  const n = buildDrills(glossary, ontology, bad).notes.join('\n');
  assert.match(n, /cmg: wrongGists — 1 of >= 3/);
  assert.match(n, /cmg: gist names the term/);
  assert.match(n, /cmg: does has a number and no wrongDoes has one/);
  assert.match(n, /ghost: the kit has a card the glossary does not/);
});

test('the questions are in the pack’s language; another language says so', () => {
  const el = buildDrills(glossary, ontology, kit, 'el');
  const q = ((el.glossary.entries as { drills?: { q: string }[] }[])[0]?.drills ?? []).map(d => d.q).join('\n');
  assert.match(q, /Τι είναι CMG;/);
  assert.match(buildDrills(glossary, ontology, kit, 'pt').notes.join('\n'), /no question lines for “pt”/);
});

test('review fixes: missing fields, symbols, long terms, every true class, a translation read with its base cards', () => {
  // a missing cue is a note, never the word "undefined" in a question
  const noCue = { cards: { cmg: { ...kit.cards.cmg, cue: undefined } } };
  const b0 = buildDrills(glossary, ontology, noCue);
  assert.match(b0.notes.join('\n'), /cmg: cue — a hint/);
  assert.ok(!JSON.stringify(b0.glossary).includes('undefined'));
  // a one-letter symbol is masked in its own summary
  const F = {
    entries: [
      {
        id: 'force',
        kind: 'symbol',
        term: 'F',
        short: 'F denotes force, measured in newtons; a force of 1 N accelerates 1 kg by 1 m/s².',
        explain: '…',
      },
    ],
  };
  const fk = {
    cards: {
      force: {
        gist: 'A push or pull that changes how a body moves',
        wrongGists: [
          'A store of energy kept in a raised body',
          'A rate at which work is done each second',
          'A measure of how much matter is present',
        ],
        does: 'It changes a body’s velocity in proportion to its mass',
        wrongDoes: [
          'It sets the temperature of a body at rest',
          'It fixes the colour of the light a body gives',
          'It measures the time a body takes to fall',
        ],
        nearTerms: ['p', 'P', 'E'],
        cue: 'the vector quantity in Newton’s second law',
      },
    },
  };
  const fq = ((buildDrills(F, {}, fk).glossary.entries as { drills?: { q: string; a: string }[] }[])[0]?.drills ?? []).find(d =>
    d.q.startsWith('Which term does this describe'),
  );
  assert.ok(fq && !/(?<![\p{L}])F(?![\p{L}])/u.test(fq.q), fq?.q);
  // a term of more than 3 words still gets 6 drills (the cue as a choice)
  const long = {
    entries: [
      {
        ...glossary.entries[0],
        id: 'pre-rc',
        kind: 'term',
        term: 'pre-replicative complex of origins',
        expansion: undefined,
        parts: undefined,
      },
    ],
  };
  const lk = { cards: { 'pre-rc': { ...kit.cards.cmg, wrongExpansions: undefined } } };
  const lo = { ...ontology, relations: [...ontology.relations, { from: 'pre-rc', rel: 'is_a', to: 'helicase' }] };
  const ld = (buildDrills(long, lo, lk).glossary.entries as { drills?: { q: string }[] }[])[0]?.drills ?? [];
  assert.ok(ld.length >= 6 && ld.some(d => d.q.startsWith('Which term fits this hint')), ld.map(d => d.q).join('\n'));
  // square is_a rectangle is_a polygon: Polygon is never a wrong option for the square
  const geo = {
    entries: [
      { id: 'square', kind: 'term', term: 'square', short: 'A four-sided figure with equal sides and right angles.', explain: '…' },
    ],
  };
  const go = {
    nodes: [
      { id: 'rectangle', label: 'Rectangle' },
      { id: 'polygon', label: 'Polygon' },
      { id: 'circle', label: 'Circle' },
      { id: 'ellipse', label: 'Ellipse' },
      { id: 'curve', label: 'Curve' },
    ],
    relations: [
      { from: 'square', rel: 'is_a', to: 'rectangle' },
      { from: 'rectangle', rel: 'is_a', to: 'polygon' },
      { from: 'circle', rel: 'is_a', to: 'ellipse' },
      { from: 'ellipse', rel: 'is_a', to: 'curve' },
    ],
  };
  const gk = { cards: { square: { ...kit.cards.cmg } } };
  const kind = ((buildDrills(geo, go, gk).glossary.entries as { drills?: { q: string; options?: string[] }[] }[])[0]?.drills ?? []).find(
    d => d.q.includes('kind of'),
  );
  assert.ok(kind && !kind.options?.includes('Polygon'), JSON.stringify(kind));
  // a translation: the overlay's words, the base card's kind and parts (the acronym drills), only the drills written back
  const overlay = {
    entries: [
      { id: 'cmg', term: 'CMG', short: 'Η ελικάση αντιγραφής των ευκαρυωτικών: Cdc45, ο δακτύλιος MCM2–7 και GINS.', explain: '…' },
    ],
  };
  const tr = buildDrills(overlay, ontology, kit, 'el', glossary);
  const te = (tr.glossary.entries as { id: string; kind?: string; drills?: { q: string }[] }[])[0];
  assert.equal(te?.kind, undefined);
  assert.ok(
    te?.drills?.some(d => d.q.startsWith('Στο ακρωνύμιο CMG')),
    te?.drills?.map(d => d.q).join('\n'),
  );
  assert.deepEqual(tr.built, ['cmg']);
});
