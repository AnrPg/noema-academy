/* noema-lite — the drill kit (docs/GLOSSARY.md "The drill kit"): the drills of a card built by code from what the author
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
