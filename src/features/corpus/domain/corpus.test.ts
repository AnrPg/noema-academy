/* The pure rules of a corpus (docs/CORPUS_ROADMAP.md): the learner's reply, the scope's pages, the outline from chunk
   headings, the digest check, coverage and the probe, the order of the forced steps. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkDigest,
  checks,
  coverageOf,
  inScope,
  outlineOf,
  parseInclusion,
  probeMisses,
  refuseLater,
  replyProblem,
  stepRefs,
  type Corpus,
  type Head,
} from './index.ts';

const H = (ord: number, a: number, b: number, heading: string): Head => ({ ord, pageFrom: a, pageTo: b, heading });
const BOOK: Head[] = [
  H(0, 1, 1, 'PREFACE'),
  H(1, 2, 2, 'Chapter 1 Flow › 1.1 Windows'),
  H(2, 2, 3, 'Chapter 1 Flow › 1.2 Acks'),
  H(3, 4, 4, 'Chapter 2 Routing'),
  H(4, 5, 5, 'Chapter 2 Routing'),
  H(5, 6, 6, 'INDEX'),
];

test('a learner_reply must be the learner’s own words and answer the question', () => {
  assert.match(replyProblem('', 'answer') ?? '', /empty/);
  assert.match(replyProblem('The user wants everything', 'answer') ?? '', /own words/);
  assert.match(replyProblem('learner said ok', 'answer') ?? '', /own words/);
  for (const no of ['Όχι', 'όχι ακόμα', 'Нет', 'no']) assert.ok(replyProblem(no, 'confirm'), `${no} is a refusal`);
  assert.match(replyProblem('yes', 'answer') ?? '', /does not choose/);
  assert.equal(replyProblem('Everything please', 'answer'), null);
  assert.equal(replyProblem('Όλα, ευχαριστώ', 'answer'), null);
  assert.match(replyProblem('ok', 'description') ?? '', /description/);
  assert.equal(replyProblem('yes', 'confirm'), null);
  assert.match(replyProblem('No, add chapter 3', 'confirm') ?? '', /not a yes/);
});

test('scope pages: all, none, ranges inside the source', () => {
  assert.deepEqual(parseInclusion(['2-3', '5'], 6), {
    ok: true,
    value: [
      { from: 2, to: 3 },
      { from: 5, to: 5 },
    ],
  });
  assert.equal(parseInclusion(['2-9'], 6).ok, false);
  assert.equal(parseInclusion('none', 6).ok, true);
  const scope = {
    mode: 'relevant',
    statement: 's',
    include: { a: 'none', b: [{ from: 1, to: 2 }] },
    replies: [],
    confirmed: 'x',
    version: 1,
  } as const;
  assert.deepEqual(inScope(scope, 'a'), []);
  assert.deepEqual(inScope(scope, 'b'), [{ from: 1, to: 2 }]);
  assert.equal(inScope(scope, 'c'), null);
});

test('the outline: heading paths into nested parts with chunk and page ranges', () => {
  const o = outlineOf(BOOK, 2);
  assert.deepEqual(
    o.map(e => `${String(e.level)} ${e.title} ${String(e.chunks[0])}-${String(e.chunks[1])} ${String(e.pages[0])}-${String(e.pages[1])}`),
    [
      '1 PREFACE 0-0 1-1',
      '1 Chapter 1 Flow 1-2 2-3',
      '2 1.1 Windows 1-1 2-2',
      '2 1.2 Acks 2-2 2-3',
      '1 Chapter 2 Routing 3-4 4-5',
      '1 INDEX 5-5 6-6',
    ],
  );
  assert.equal(outlineOf(BOOK, 1).length, 4);
});

test('a digest accounts for every chunk in scope; parts left out need a reason', () => {
  const all = new Set([0, 1, 2, 3, 4, 5]);
  const base = { concepts: ['window'], prerequisites: [], level: 'intro', kind: 'textbook', overlaps: [], caveats: [] };
  const holey = checkDigest({ ...base, outline: [{ chunks: '1-4', title: 'Body' }] }, BOOK, all);
  assert.ok(!holey.ok && /0, 5/.test(holey.problems.join(' ')));
  const lazy = checkDigest(
    {
      ...base,
      outline: [
        { chunks: '0', title: 'Front', out_of_scope: 'no' },
        { chunks: '1-5', title: 'Body' },
      ],
    },
    BOOK,
    all,
  );
  assert.ok(!lazy.ok && /reason of at least/.test(lazy.problems.join(' ')));
  const good = checkDigest(
    {
      ...base,
      outline: [
        { chunks: '0', title: 'Front', out_of_scope: 'preface and contents' },
        { chunks: '1-4', title: 'Body', concepts: ['window'] },
        { chunks: '5', title: 'Index', out_of_scope: 'the index of terms' },
      ],
    },
    BOOK,
    all,
  );
  assert.ok(good.ok);
  // only the chunks the scope keeps must be accounted for
  assert.ok(checkDigest({ ...base, outline: [{ chunks: '1-2', title: 'Flow' }] }, BOOK, new Set([1, 2])).ok);
});

test('coverage: cited, set aside with a reason, gaps; the probe finds a concept only on a gap', () => {
  const src = {
    id: 'a'.repeat(8) + '-0000-0000-0000-000000000000',
    title: 'Book',
    pages: 6,
    chunks: 6,
    revision: 1,
    role: 'main' as const,
  };
  const refs = stepRefs({ s1: { title: 'Flow', chatFiles: [`rag:${src.id} pp. 2–3`] } }, () => 6);
  const cov = coverageOf(
    {
      source: src,
      heads: BOOK,
      scope: null,
      digestOut: new Map([
        [1, 'preface'],
        [6, 'index'],
      ]),
    },
    refs,
    [],
    '',
  );
  assert.equal(cov.assigned, 2);
  assert.equal(cov.outOfScope, 2);
  assert.deepEqual(cov.gaps, [{ from: 4, to: 5 }]);
  const m = new Map([[src.id, cov]]);
  const misses = probeMisses(
    [
      { concept: 'routing', hits: [{ source: src.id, pageFrom: 4, pageTo: 4 }] },
      { concept: 'acks', hits: [{ source: src.id, pageFrom: 3, pageTo: 3 }] },
    ],
    [],
    m,
    refs,
  );
  assert.deepEqual(
    misses.map(x => x.concept),
    ['routing'],
  );
  assert.match(misses[0]?.nearest ?? '', /“Flow” \(s1, pp\. 2–3, 1 page\(s\) away\)/);
  // the learner's scope sets pages aside without counting as a gap
  const scoped = coverageOf({ source: src, heads: BOOK, scope: [{ from: 1, to: 3 }], digestOut: new Map() }, refs, [], 'only flow');
  assert.equal(scoped.gapPages, 1);
  assert.match(scoped.reasons[0]?.reason ?? '', /outside the learner's scope: only flow/);
});

test('the forced steps: the first that fails is named, later ones are refused', () => {
  const c = {
    format: 'noema.corpus/v1',
    id: 'k12345678',
    title: 't',
    created: '',
    updated: '',
    sources: [],
    scope: null,
    scopes: [],
    roadmaps: {},
  } as unknown as Corpus;
  const cs = checks({ corpus: c, sources: [], synthesis: false, roadmap: null });
  assert.equal(cs.find(x => !x.ok)?.step, 'inventory');
  assert.match(refuseLater(cs, 'dag') ?? '', /step “inventory” is not done/);
});
