/* noema-lite — term drills: questions made from the glossary cards, and a drill that ends only when every chosen card is known. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lexiconOf } from '../../content/domain/glossary_model.ts';
import { masked, questionsFor, TermDrill, typedOk } from './termdrill.ts';

const seq = (seed = 1): (() => number) => {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
};
const card = (id: string, kind: string, term: string, more: object = {}) => ({
  id,
  kind,
  term,
  short: `${term} is a thing of its own, described here at some length for the drill.`,
  explain: 'More.',
  ...more,
});
const lex = lexiconOf({
  glossary: {
    entries: [
      card('cmg', 'acronym', 'CMG', {
        expansion: 'Cdc45–MCM–GINS',
        short: 'The CMG helicase is the replicative helicase of eukaryotes that unwinds DNA at the fork.',
        parts: [
          { part: 'C', stands: 'Cdc45', ref: 'cdc45' },
          { part: 'M', stands: 'MCM', ref: 'mcm' },
          { part: 'G', stands: 'GINS', ref: 'gins' },
        ],
        drills: [
          { q: 'Which ring of the replisome encircles the leading-strand template?', a: 'Mcm2–7', options: ['Mcm2–7', 'PCNA', 'RFC'] },
        ],
      }),
      card('cdc45', 'term', 'Cdc45'),
      card('mcm', 'acronym', 'MCM', {
        expansion: 'minichromosome maintenance',
        parts: [{ part: 'MCM', stands: 'minichromosome maintenance' }],
      }),
      card('gins', 'acronym', 'GINS', { expansion: 'Go-Ichi-Ni-San', parts: [{ part: 'GINS', stands: 'Go-Ichi-Ni-San' }] }),
      card('pcna', 'acronym', 'PCNA', { expansion: 'proliferating cell nuclear antigen' }),
    ],
  },
  ontology: {
    nodes: [{ id: 'replisome', label: 'Replisome' }],
    relations: [
      { from: 'cmg', rel: 'part_of', to: 'replisome' },
      { from: 'mcm', rel: 'part_of', to: 'cmg' },
    ],
  },
});
const cmg = lex.byId.get('cmg');

test('typed answers: accents, case and spaces do not count; a small slip is forgiven in a longer word', () => {
  assert.deepEqual(typedOk('cdc45', 'Cdc45'), { ok: true, exact: true });
  assert.equal(typedOk('Go Ichi Ni San', 'Go-Ichi-Ni-San').ok, true);
  assert.equal(typedOk('minichromosome maintenence', 'minichromosome maintenance').ok, true);
  assert.equal(typedOk('MCN', 'MCM').ok, false, 'a short acronym must be exact');
  assert.equal(typedOk('', 'MCM').ok, false);
  assert.equal(typedOk('-10', '10').ok, false, 'a sign counts in a number');
  assert.equal(typedOk('1.5', '15').ok, false, 'a decimal point counts');
  assert.equal(typedOk('∑', '∑').ok, true, 'a symbol is an answer');
  assert.equal(typedOk('cdc 45', 'Cdc45').ok, true, 'spaces and case do not count');
});

test('a summary with the term hidden', () => {
  assert.ok(cmg);
  assert.equal(masked(cmg, cmg.short), 'The ▁▁▁ helicase is the replicative helicase of eukaryotes that unwinds DNA at the fork.');
});

test('the questions of a card: what it is, its name, its expansion, each letter, its relations, its own drills', () => {
  assert.ok(cmg);
  const qs = questionsFor(lex, cmg, seq());
  const kinds = new Set(qs.map(q => q.kind));
  for (const k of ['define', 'name', 'spell', 'recall', 'expand', 'acronym', 'part', 'relation', 'own'])
    assert.ok(kinds.has(k as never), k);
  const g = qs.find(q => q.kind === 'part' && q.part === 'G');
  assert.equal(g?.answer, 'GINS');
  for (const q of qs.filter(x => x.mode === 'choice')) {
    assert.ok(q.options && q.options.length >= 3, `${q.kind}: three choices or more`);
    assert.equal(new Set(q.options).size, q.options.length, 'distinct');
    assert.equal(typeof q.answer, 'number');
  }
  const rel = qs.find(q => q.kind === 'relation' && q.out);
  assert.equal(rel?.options?.[rel.answer as number], 'Replisome');
});

test('a drill ends only when every card was answered right twice in a row; a miss asks for one more', () => {
  assert.ok(cmg);
  const d = new TermDrill(lex, [cmg, lex.byId.get('pcna') ?? cmg], seq(3));
  let n = 0,
    missed = false;
  for (let q = d.next(); q; q = d.next()) {
    // the first time CMG comes, answer it wrong
    const ok = !(q.entry.id === 'cmg' && !missed);
    if (!ok) missed = true;
    d.answer(ok);
    assert.ok(++n < 50);
  }
  assert.equal(d.done, true);
  assert.equal(d.progress.get('cmg')?.need, 3);
  assert.equal(d.progress.get('cmg')?.misses, 1);
  assert.equal(d.rating('cmg'), 2);
  assert.equal(d.rating('pcna'), 4);
  assert.equal(n, 1 + 3 + 2);
});
