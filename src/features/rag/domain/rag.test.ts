import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chunkPages,
  contextualText,
  cosine,
  dispositionFor,
  extractionReport,
  gaps,
  gateProblems,
  gateScope,
  headingLevel,
  headingText,
  jobReport,
  MAX,
  OVERLAP,
  packIds,
  pageEquivalents,
  pageRanges,
  parseOrds,
  parsePages,
  rrf,
  sentences,
  targetInPack,
  TARGET,
  type JobItem,
  type SourcePage,
} from './index.ts';

const SHA = 'a'.repeat(64);
const page = (n: number, text: string, o: Partial<SourcePage> = {}): SourcePage => ({ n, text, images: 0, tables: 0, ocr: false, ...o });
const para = (seed: string, sentencesN: number): string =>
  Array.from({ length: sentencesN }, (_, i) => `${seed} sentence number ${String(i)} explains one idea about flow control in detail.`).join(
    ' ',
  );

test('parsePages: checks the format, the hash and the page count', () => {
  const good = {
    format: 'noema.source-pages/v1',
    sha256: SHA,
    pageCount: 2,
    method: 'pdftotext',
    pages: [
      { n: 1, text: 'a' },
      { n: 2, text: 'b' },
    ],
  };
  const r = parsePages(good, { sha256: SHA, pageCount: 2 });
  assert.ok(r.ok);
  assert.equal(r.value.pages.length, 2);
  const bad = parsePages({ ...good, sha256: 'b'.repeat(64) }, { sha256: SHA });
  assert.ok(!bad.ok && bad.problems.some(p => p.includes('not the file')));
  const missing = parsePages({ ...good, pages: [{ n: 1, text: 'a' }] }, { sha256: SHA });
  assert.ok(!missing.ok && missing.problems.some(p => p.includes('list every page')));
  const order = parsePages(
    {
      ...good,
      pages: [
        { n: 2, text: 'a' },
        { n: 1, text: 'b' },
      ],
    },
    { sha256: SHA },
  );
  assert.ok(!order.ok);
  assert.ok(!parsePages([], { sha256: SHA }).ok);
});

test('pageEquivalents: PDF pages, else characters / 3000, else bytes / 60 000', () => {
  assert.equal(pageEquivalents({ pageCount: 12, mime: 'application/pdf' }), 12);
  assert.equal(pageEquivalents({ chars: 9001 }), 4);
  assert.equal(pageEquivalents({ size: 120_000 }), 2);
  assert.equal(pageEquivalents({}), 0);
});

test('pageRanges: compact ranges', () => {
  assert.equal(pageRanges([3, 1, 2, 7, 9, 10]), '1–3, 7, 9–10');
});

test('extractionReport: scanned pages, OCR, tables and figures are named before indexing', () => {
  const p = parsePages(
    {
      format: 'noema.source-pages/v1',
      sha256: SHA,
      pageCount: 4,
      pages: [
        { n: 1, text: para('A', 3) },
        { n: 2, text: '', images: 1 },
        { n: 3, text: para('B', 3), tables: 1 },
        { n: 4, text: para('C', 3), images: 2 },
      ],
    },
    { sha256: SHA },
  );
  assert.ok(p.ok);
  const r = extractionReport(p.value);
  assert.deepEqual(r.scanned, [2]);
  assert.deepEqual(r.tables, [3]);
  assert.deepEqual(r.figures, [4]);
  assert.equal(r.clean, false);
  assert.ok(r.risks[0]?.includes('no text layer'));
});

test('headingLevel: numbered, worded and capital headings in several languages; sentences are not', () => {
  assert.equal(headingLevel('Chapter 4 Transport protocols'), 1);
  assert.equal(headingLevel('Κεφάλαιο 3 Η ροή δεδομένων'), 1);
  assert.equal(headingLevel('Глава 2 Основы'), 1);
  assert.equal(headingLevel('3.2 Flow control'), 2);
  assert.equal(headingLevel('3.2.1 Sliding windows'), 3);
  assert.equal(headingLevel('ΕΙΣΑΓΩΓΗ'), 2);
  assert.equal(headingLevel('3 apples were on the table.'), 0);
  assert.equal(headingLevel('The window grows until a loss is detected.'), 0);
  assert.equal(headingLevel('12'), 0);
});

test('sentences: Greek question marks too, nothing longer than MAX', () => {
  assert.deepEqual(sentences('Τι είναι; Είναι ροή. Yes! Done'), ['Τι είναι;', 'Είναι ροή.', 'Yes!', 'Done']);
  for (const s of sentences('x'.repeat(MAX * 2 + 10))) assert.ok(s.length <= MAX);
});

test('chunkPages: follows headings, keeps pages, stays within the sizes, deterministic', () => {
  const pages = [
    page(1, `Chapter 1 Basics\n\n${para('Intro', 10)}\n\n${para('More', 10)}`),
    page(2, `${para('Still', 12)}\n\n1.1 Details\n\n${para('Detail', 25)}`),
    page(3, `-3-\n${para('End', 5)}\n\nChapter 2 Next\n\n${para('Next', 8)}`),
  ];
  const a = chunkPages(pages),
    b = chunkPages(pages);
  assert.deepEqual(a, b);
  assert.ok(a.length >= 4);
  a.forEach((c, i) => {
    assert.equal(c.ord, i);
    assert.ok(c.chars <= MAX, `chunk ${String(i)} is ${String(c.chars)} characters`);
    assert.ok(c.pageFrom <= c.pageTo);
  });
  assert.equal(a[0]?.heading, 'Chapter 1 Basics');
  assert.ok(a.some(c => c.heading === 'Chapter 1 Basics › 1.1 Details'));
  const last = a[a.length - 1];
  assert.ok(last);
  assert.equal(last.heading, 'Chapter 2 Next');
  assert.equal(last.pageTo, 3);
  assert.ok(!a.some(c => /-3-/.test(c.text)), 'page-number lines are dropped');
  const first = a[0];
  assert.ok(first);
  // every sentence of the source is in some chunk (nothing is lost)
  const all = a.map(c => c.text).join(' ');
  for (const w of ['Intro sentence number 9', 'Detail sentence number 24', 'End sentence number 4', 'Next sentence number 7'])
    assert.ok(all.includes(w), w);
  assert.ok(contextualText(first, 'Book').startsWith('title: Book | text: Chapter 1 Basics — (p'));
});

test('chunkPages: a short paragraph between headings, or at the end, is kept', () => {
  const a = chunkPages([
    page(
      1,
      `Chapter 1 Long\n\n${para('Long', 30)}\n\n1.1 Short\n\nA short note.\n\n1.2 Next\n\n${para('Next', 30)}\n\n1.3 Tail\n\nThe last word.`,
    ),
  ]);
  const all = a.map(c => c.text).join(' ');
  assert.ok(all.includes('A short note.'), 'the short section between headings');
  assert.ok(all.includes('The last word.'), 'the short final section');
});

test('headingLevel and headingText: Markdown headings by their marks; figure panel labels are text', () => {
  assert.equal(headingLevel('# Κύτταρα: Οι Θεμελιώδεις Μονάδες της Ζωής'), 1);
  assert.equal(headingLevel('## 9.1 DNA Replication'), 2);
  assert.equal(headingLevel('### Ταχύτητα'), 3);
  assert.equal(headingLevel('# (c) Coreceptor for extracellular ligands'), 0);
  assert.equal(headingLevel('#hashtag in a sentence'), 0);
  assert.equal(headingText('### Ταχύτητα ###'), 'Ταχύτητα');
  assert.equal(headingText('3.2  Flow control'), '3.2 Flow control');
});

test('chunkPages: a paragraph that fits in MAX is never cut, and the overlap never pushes a chunk over MAX', () => {
  const long = para('Whole', 30); // ~ 2 500 characters: over TARGET, under MAX
  assert.ok(long.length > TARGET && long.length < MAX);
  const a = chunkPages([
    page(1, `# Part\n\n${para('Lead', 12)}\n\n${long}\n\n${long.replace(/Whole/g, 'Again')}\n\n## 1.1 Next\n\n${para('Next', 5)}`),
  ]);
  assert.ok(
    a.some(c => c.text.includes(long)),
    'the long paragraph is whole in one chunk',
  );
  assert.ok(
    a.some(c => c.text.includes(long.replace(/Whole/g, 'Again'))),
    'and so is the second one',
  );
  for (const c of a) assert.ok(c.chars <= MAX, `chunk ${String(c.ord)} is ${String(c.chars)} characters`);
  assert.ok(
    a.some(c => c.heading === 'Part › 1.1 Next'),
    'Markdown headings make the path, without their marks',
  );
  assert.ok(!a.some(c => c.text.includes('#')), 'heading lines are not text');
});

test('chunkPages: the next chunk of a section starts with the last sentences of the one before (≤ OVERLAP)', () => {
  const a = chunkPages([page(1, `# Part\n\n${para('One', 12)}\n\n${para('Two', 12)}\n\n${para('Three', 12)}`)]);
  assert.ok(a.length >= 2);
  for (let i = 1; i < a.length; i++) {
    const prev = a[i - 1]?.text ?? '',
      cur = a[i]?.text ?? '';
    const shared = sentences(cur).filter(s => prev.endsWith(s) || prev.includes(s + ' '));
    assert.ok(shared.length >= 1, `chunk ${String(i)} carries an overlap`);
    assert.ok(shared.join(' ').length <= OVERLAP);
    assert.ok(cur.length > shared.join(' ').length, 'a chunk is never the overlap alone');
  }
});

test('headingText keeps hashes that belong to the heading; closing marks go', () => {
  assert.equal(headingText('## Programming in C#'), 'Programming in C#');
  assert.equal(headingText('## Programming in C# ##'), 'Programming in C#');
});

test('chunkPages: "# comments" inside a fenced code block are text, not headings (across pages too)', () => {
  const a = chunkPages([
    page(1, `# Part\n\n${para('Lead', 4)}\n\n\`\`\`python\n# Iterate over inputs\nfor x in xs:`),
    page(2, `\n    print(x)\n\n12\n\`\`\`\n\n${para('After', 4)}`),
  ]);
  assert.ok(
    a.every(c => c.heading === 'Part'),
    a.map(c => c.heading).join(' | '),
  );
  const all = a.map(c => c.text).join(' ');
  assert.ok(all.includes('# Iterate over inputs'), 'the comment stays in the text');
  assert.ok(all.includes('12'), 'a number-only line inside code is kept');
});

test('chunkPages: the overlap takes several trailing sentences, across short paragraphs and inside a long one', () => {
  const short = Array.from({ length: 200 }, (_, i) => `Short paragraph ${String(i)} ends here.`).join('\n\n');
  const a = chunkPages([page(1, `# Part\n\n${short}`)]);
  assert.ok(a.length >= 2);
  const second = a[1]?.text ?? '';
  const carried = sentences(second).filter(x => (a[0]?.text ?? '').includes(x));
  assert.ok(carried.length >= 2, `carried ${String(carried.length)} sentence(s)`);
  assert.ok(carried.join(' ').length <= OVERLAP);
  const long = Array.from({ length: 120 }, (_, i) => `Long ${String(i)} is a sentence of a very long paragraph.`).join(' ');
  assert.ok(long.length > MAX);
  const b = chunkPages([page(1, `# Part\n\n${long}`)]);
  assert.ok(b.length >= 2);
  const shared = sentences(b[1]?.text ?? '').filter(x => (b[0]?.text ?? '').includes(x));
  assert.ok(shared.length >= 2, `carried ${String(shared.length)} sentence(s) of the long paragraph`);
});

test('chunkPages: empty and scanned pages give no chunks', () => {
  assert.deepEqual(chunkPages([page(1, ''), page(2, '   \n ')]), []);
});

test('rrf and cosine', () => {
  const f = rrf(
    [
      ['a', 'b', 'c'],
      ['c', 'a'],
    ],
    x => x,
  );
  const top = f[0];
  assert.ok(top);
  assert.equal(top.item, 'a');
  assert.deepEqual(top.ranks, [1, 2]);
  assert.equal(f.find(x => x.item === 'b')?.ranks[1], null);
  assert.ok(Math.abs(cosine([1, 0], [1, 0]) - 1) < 1e-9);
  assert.equal(cosine([0, 0], [1, 0]), 0);
});

test('parseOrds and dispositionFor', () => {
  const r = parseOrds('0-3, 7');
  assert.ok(r.ok);
  assert.deepEqual(r.value, [0, 1, 2, 3, 7]);
  assert.ok(!parseOrds('3-1').ok);
  assert.ok(!parseOrds('x').ok);
  assert.ok(parseOrds([1, 2]).ok);
  assert.ok(!parseOrds('0-9007199254740992').ok, 'no unsafe integers (the loop would never end)');
  assert.ok(!parseOrds([2 ** 53]).ok);
  assert.ok(!dispositionFor('whole', { source: 's', chunks: '1', status: 'covered' }).ok, 'covered needs a target');
  assert.ok(!dispositionFor('whole', { source: 's', chunks: '1', status: 'out_of_scope', reason: 'no' }).ok, 'a real reason');
  const e = dispositionFor('enrich', { source: 's', chunks: '1', status: 'covered', target: 'lesson 3' });
  assert.ok(e.ok && e.value === 'used');
  assert.ok(!dispositionFor('whole', { source: 's', chunks: '1', status: 'maybe' }).ok);
});

const item = (ord: number, o: Partial<JobItem> = {}): JobItem => ({
  sourceId: 'S',
  ord,
  pageFrom: ord + 1,
  pageTo: ord + 1,
  readAt: null,
  rank: null,
  status: null,
  target: null,
  reason: null,
  ...o,
});

test('gaps: whole jobs need every chunk read and decided; enrich only its candidates', () => {
  const items = [item(0, { readAt: 't', status: 'covered', target: 'ch01' }), item(1, { readAt: 't' }), item(2)];
  const g = gaps('whole', items);
  assert.equal(g.unread.length, 1);
  assert.equal(g.undecided.length, 1);
  const e = gaps('enrich', [item(0, { readAt: 't', rank: 1 }), item(1)]);
  assert.equal(e.unread.length, 0);
  assert.equal(e.undecided.length, 1);
  assert.equal(e.total, 1);
});

test('jobReport: reasons grouped, unused relevant excerpts reported, too much left out warned', () => {
  const whole = jobReport(
    'whole',
    'all of it',
    [
      item(0, { status: 'covered', target: 'ch01' }),
      item(1, { status: 'out_of_scope', reason: 'the index of the book' }),
      item(2, { status: 'out_of_scope', reason: 'the index of the book' }),
    ],
    s => s,
  );
  assert.ok(whole.text.includes('the index of the book — 2 chunk(s)'));
  assert.equal(whole.warnings.length, 1);
  const en = jobReport(
    'enrich',
    '',
    [item(0, { rank: 1, status: 'rejected', reason: 'already in lesson 2' }), item(1, { rank: 2, status: 'used', target: 'lesson 3' })],
    s => s,
  );
  assert.equal(en.unusedRelevant.length, 1);
  assert.ok(en.text.includes('Relevant excerpts found but not used'));
});

test('the gate: only new files, only past 20 pages, indexed + a closed job + targets in the pack', () => {
  const pack = { chapters: [{ id: 'ch01', sections: [{ id: 's1' }], exercises: [{ id: 'ch01-e1' }] }] };
  const ids = packIds(pack);
  assert.ok(ids.has('ch01-e1') && ids.has('s1'));
  assert.ok(targetInPack('ch01/s1', ids));
  assert.ok(targetInPack('exercise ch01-e1', ids));
  assert.ok(!targetInPack('lesson 3', ids));
  const small = gateScope([{ id: 'a', pageCount: 12, mime: 'application/pdf', sha256: SHA }], new Set());
  assert.equal(small.required, false);
  assert.deepEqual(gateProblems(small, new Map(), { covering: new Map(), targets: [] }, ids), []);
  const srcs = [
    { id: 'a', pageCount: 12, mime: 'application/pdf', sha256: SHA },
    { id: 'b', pageCount: 15, mime: 'application/pdf', sha256: 'b'.repeat(64) },
  ];
  assert.equal(gateScope(srcs, new Set(['b'])).required, false, 'b was in the account before');
  const big = gateScope(srcs, new Set());
  assert.equal(big.pages, 27);
  const none = gateProblems(big, new Map(), { covering: new Map(), targets: [] }, ids);
  assert.equal(none.length, 2);
  const indexed = new Map([
    [SHA, { id: 'r1', status: 'ready' }],
    ['b'.repeat(64), { id: 'r2', status: 'ready' }],
  ]);
  assert.equal(gateProblems(big, indexed, { covering: new Map([['r1', ['j']]]), targets: ['ch01'] }, ids).length, 1);
  assert.deepEqual(
    gateProblems(
      big,
      indexed,
      {
        covering: new Map([
          ['r1', ['j']],
          ['r2', ['j']],
        ]),
        targets: ['ch01', 's1'],
      },
      ids,
    ),
    [],
  );
  assert.equal(
    gateProblems(
      big,
      indexed,
      {
        covering: new Map([
          ['r1', ['j']],
          ['r2', ['j']],
        ]),
        targets: ['lesson 9'],
      },
      ids,
    ).length,
    1,
  );
});
