/* noema-lite — the answer-leak checks (leaks.ts, docs/ANSWER_LEAKS.md): each rule on a small case that has the leak and one
   that does not, the levels by age of the pack, and the pack check that carries them. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLeaks, checkTranslationLeaks, choiceItems, leakGate, leakIssues, translationIssues } from './leaks.ts';
import { LEAKS } from './leak_rules.ts';
import { ruleGate } from './switches.ts';

// the gate as it works when it is on (LEAKS.enforced; off for now at the owner's request: see the test of the switch below)
leakGate.enforced = true;
ruleGate.glossary = true; // the glossary cards' drills too (switches.ts RULE_SWITCHES.glossary)

const mcq = (id: string, q: string, options: string[], answer: number | number[], extra: Record<string, unknown> = {}) => ({
  id,
  type: 'mcq',
  section: 'ch01-s01',
  q,
  options,
  answer,
  ...(Array.isArray(answer) ? { multi: true } : {}),
  ...extra,
});
const chapter = (exercises: unknown[], sections: unknown[] = []) => ({ id: 'ch01', sections, exercises });
const rules = (ex: unknown[], sections: unknown[] = [], lang = 'en'): string[] =>
  leakIssues(chapter(ex, sections), lang).map(i => `${i.at} ${i.rule}`);

test('choiceItems reads every kind of choice as one shape', () => {
  const items = choiceItems(
    chapter([
      mcq('e1', 'Q?', ['a', 'b', 'c'], 1),
      { id: 'e2', type: 'predict', q: 'P?', outcome: 'x', options: ['1', '2'], answer: 0 },
      { id: 'e3', type: 'inquiry', q: 'I?', options: ['t1', 't2', 't3'], scores: [1, 3, 0] },
      { id: 'e4', type: 'debate', q: 'D?', sides: [{ position: 'p', counters: ['c1', 'c2'], best: 1 }] },
      { id: 'e5', type: 'case', q: 'C', parts: [{ type: 'mcq', q: 'x?', options: ['o1', 'o2'], answer: 0 }] },
      {
        id: 'e6',
        type: 'scenario',
        steps: [
          {
            prompt: 's',
            options: [
              { text: 'go', ok: true, fb: '' },
              { text: 'no', fb: '' },
            ],
          },
        ],
      },
      {
        id: 'e7',
        type: 'tree',
        q: 'T',
        start: 'a',
        nodes: {
          a: {
            q: 'n',
            options: [
              { text: 'y', ok: true },
              { text: 'n', fb: 'f' },
            ],
          },
        },
      },
      { id: 'e8', type: 'flaw', q: 'F', lines: ['l1', 'l2', 'l3'], flaws: [0], reasons: ['r1', 'r2'], reason: 1 },
      { id: 'e9', type: 'tf', q: 'T?', answer: true },
    ]),
  );
  assert.deepEqual(
    items.map(i => [i.id, i.right]),
    [
      ['e1', [1]],
      ['e2', [0]],
      ['e3', [1]],
      ['e4#side1', [1]],
      ['e5#part1', [0]],
      ['e6#step1', [0]],
      ['e7#a', [0]],
      ['e8#reason', [1]],
    ],
  );
  assert.equal(items.find(i => i.id === 'e6#step1')?.step, 0);
});

test('leak.same and leak.near: the same option twice, but punctuation that matters in code is kept', () => {
  assert.deepEqual(rules([mcq('e1', 'Which?', ['The cache', 'the  cache.', 'A disk', 'A queue'], 2)]), ['e1 leak.same']);
  assert.deepEqual(rules([mcq('e1', 'Which marker?', [':country', '${country}', '@country', '{{country}}'], 0)]), []);
  assert.ok(
    rules([
      mcq('e1', 'Why?', ['it keeps the data in one sorted file', 'it keeps the data in one sorted file always', 'a lock', 'a log'], 2),
    ]).includes('e1 leak.near'),
  );
});

test('leak.position: "all of the above" and lettered options mean nothing once shuffled; letters the question names are fine', () => {
  assert.ok(rules([mcq('e1', 'Which?', ['red', 'blue', 'green', 'All of the above'], 3)]).includes('e1 leak.position'));
  assert.ok(rules([mcq('e1', 'Which?', ['red', 'blue', 'A and B', 'none'], 2)]).includes('e1 leak.position'));
  assert.ok(rules([mcq('e1', 'Ποιο;', ['κόκκινο', 'μπλε', 'Όλα τα παραπάνω'], 2)], [], 'el').includes('e1 leak.position'));
  assert.deepEqual(rules([mcq('e1', 'Log: v0 → {A,B}, v1 → {B,C}. Which files go?', ['C and D', 'A and B', 'A only'], 1)]), []);
});

test('leak.longest / leak.shortest: the key by far the longest or the shortest', () => {
  const long = 'Production needs a stable machine identity independent of one employee and their permissions';
  assert.ok(rules([mcq('e1', 'Why?', ['It is faster', long, 'It is cheaper', 'It is newer'], 1)]).includes('e1 leak.longest'));
  assert.ok(
    !rules([mcq('e1', 'Why?', ['It is faster', 'Identity outlives people', 'It is cheaper', 'It is newer'], 1)]).includes(
      'e1 leak.longest',
    ),
  );
  assert.ok(
    rules([
      mcq('e1', 'Which?', ['a much longer wrong answer here', 'Yes', 'another long wrong answer text', 'yet another long wrong one'], 1),
    ]).includes('e1 leak.shortest'),
  );
  // an exercise of the sources keeps its options: no form warnings
  assert.deepEqual(
    rules([mcq('e1', 'Why?', ['It is faster', long, 'It is cheaper', 'It is newer'], 1, { cite: { src: 's', sq: 'q1' } })]),
    [],
  );
});

test('leak.unique, leak.hedge, leak.stem, leak.sentences', () => {
  assert.ok(rules([mcq('e1', 'How big?', ['small', 'about 128 MB', 'huge', 'tiny'], 1)]).some(r => r === 'e1 leak.unique'));
  assert.ok(
    rules([mcq('e1', 'What happens?', ['It always fails', 'It usually retries', 'It never retries', 'It always stops'], 1)]).includes(
      'e1 leak.hedge',
    ),
  );
  assert.ok(
    rules([
      mcq(
        'e1',
        'What does a broadcast join send to every executor?',
        ['the whole cluster', 'the small table, to every executor', 'nothing at all', 'a log file'],
        1,
      ),
    ]).includes('e1 leak.stem'),
  );
  assert.ok(rules([mcq('e1', 'Why?', ['speed', 'safety: it checks first', 'cost', 'size'], 1)]).includes('e1 leak.sentences'));
});

test('leak.textbook: the key copies the lesson word for word', () => {
  const sections = [
    { id: 'ch01-s01', blocks: [{ t: 'p', text: 'A service principal keeps production running when people leave the company.' }] },
  ];
  assert.ok(
    rules(
      [
        mcq(
          'e1',
          'Why use it?',
          ['it is faster to type', 'it keeps production running when people leave', 'it is free', 'it is required by law'],
          1,
        ),
      ],
      sections,
    ).includes('e1 leak.textbook'),
  );
});

test('leak.bank, leak.cross, leak.twin', () => {
  assert.deepEqual(rules([{ id: 'e1', type: 'cloze', q: 'Fill', text: 'A [[b]] c [[d]]', bank: [] }]), ['e1 leak.bank']);
  assert.deepEqual(rules([{ id: 'e1', type: 'cloze', q: 'Fill', text: 'A [[b]] c [[d]]', bank: ['x'] }]), []);
  const r = rules([
    mcq('e1', 'Where does it run?', ['in the customer cloud account', 'in a lab', 'nowhere', 'on paper'], 0),
    { id: 'e2', type: 'tf', q: 'The data plane runs in the customer cloud account.', answer: true },
  ]);
  assert.ok(r.includes('e1 leak.cross'));
  const twin = rules([
    { id: 'e1', type: 'tf', q: 'A broadcast join sends the small table to every executor in the cluster.', answer: true },
    { id: 'e2', type: 'tf', q: 'A broadcast join sends the small table to every executor in the cluster!', answer: true },
  ]);
  assert.ok(twin.includes('e1 leak.twin'));
});

test('leak.translation: a translation that explains only the key', () => {
  const src = chapter([mcq('e1', 'Q?', ['one thing', 'other thing', 'third thing', 'fourth thing'], 1)]);
  const tr = chapter([
    mcq('e1', 'Q;', ['ένα πράγμα', 'άλλο πράγμα, δηλαδή αυτό που κρατά τα δεδομένα ασφαλή', 'τρίτο πράγμα', 'τέταρτο πράγμα'], 1),
  ]);
  assert.equal(translationIssues(src, tr, 'el')[0]?.rule, 'leak.translation');
  assert.deepEqual(translationIssues(src, src, 'el'), []);
});

test('the switch: with the gate off (LEAKS.enforced false) every leak error is a warning, for every pack', () => {
  assert.equal(LEAKS.enforced, false, "turned off at the owner's request on 2026-12-16 — set it back to true to enforce the gate");
  const ch = {
    id: 'ch01',
    exercises: [{ id: 'ch01-e1', type: 'mcq', q: 'Which one is right here?', options: ['Same', 'Same', 'Other', 'Else'], answer: 0 }],
  };
  const fresh = { builtAt: '2027-01-01T00:00:00Z', subject: { language: 'en', authoring: { by: 'claude' } }, chapters: [ch] };
  leakGate.enforced = false;
  try {
    const r = checkLeaks(fresh, { fresh: true });
    assert.deepEqual(r.errors, []);
    assert.ok(r.warnings.some(w => w.includes('[leak.same]')));
  } finally {
    leakGate.enforced = true;
  }
});

test('checkLeaks: errors only for new Claude-made packs; older packs get warnings, so no bank disappears', () => {
  const ch = chapter([mcq('ch01-e1', 'Which?', ['The cache', 'the cache', 'A disk', 'A queue'], 2)]);
  const fresh = { builtAt: '2027-01-01T00:00:00Z', subject: { language: 'en', authoring: { by: 'claude' } }, chapters: [ch] };
  assert.equal(checkLeaks(fresh).errors.length, 1);
  assert.match(checkLeaks(fresh).errors[0] ?? '', /^ch01-e1: \[leak\.same\]/);
  const old = { ...fresh, builtAt: '2026-01-01T00:00:00Z' };
  assert.deepEqual(checkLeaks(old).errors, []);
  assert.equal(checkLeaks(old).warnings.length, 1);
  assert.equal(checkLeaks({ ...fresh, subject: { authoring: { by: 'learner' } } }).errors.length, 0);
  assert.equal(checkLeaks({ ...fresh, subject: { authoring: { by: 'learner' } } }, { fresh: true }).errors.length, 1);
  // each language on its own (Q118)
  const tr = { ...old, translations: { el: { chapters: [ch] } } };
  assert.ok(checkLeaks(tr).warnings.some(w => w.startsWith('translations/el/ch01-e1: [leak.same]')));
  assert.ok(LEAKS.since > '2026-12-15');
});

test('review fixes: code kept exact, letters the question names, post-answer text and hidden blanks are not clues', () => {
  // `x_y` and `xy` differ in code
  assert.deepEqual(rules([mcq('e1', 'Which name?', ['`x_y`', '`xy`', '`a*b`', '`ab`'], 0)]), []);
  assert.deepEqual(rules([mcq('e1', 'Which name?', ['`x_y`', '`x_y`', '`a`', '`b`'], 0)]), ['e1 leak.same']);
  // sets A and B named by the question: "Both A and B" is an answer, not a place
  assert.deepEqual(
    rules([mcq('e1', 'Set A holds 1, set B holds 2. Which contain a number?', ['Both A and B', 'Only A', 'Only B'], 0)]),
    [],
  );
  // a predict's outcome is shown after the answer: not part of the question
  const p = choiceItems(
    chapter([{ id: 'e1', type: 'predict', q: 'What prints?', outcome: 'It prints 3 because x grows', options: ['3', '2'], answer: 0 }]),
  );
  assert.equal(p[0]?.stem, 'What prints?');
  // a cloze's blanks are hidden: its answer is not "written" in its text
  assert.deepEqual(
    rules([
      mcq(
        'e1',
        'Where does it run?',
        ['in the customer cloud account', 'in the vendor data centre', 'on a laptop of the team', 'in a shared test region'],
        0,
      ),
      { id: 'e2', type: 'cloze', q: 'Fill', text: 'The data plane runs [[in the customer cloud account]].', bank: ['x'] },
    ]),
    [],
  );
  // flaw reasons and tree nodes are shown as written; a tree node off the right path is marked
  const t = choiceItems(
    chapter([
      {
        id: 'e3',
        type: 'tree',
        q: 'T',
        start: 'a',
        nodes: {
          a: {
            q: 'n',
            options: [
              { text: 'yes', ok: true, to: null },
              { text: 'no', fb: 'f', to: 'b' },
            ],
          },
          b: {
            q: 'm',
            options: [
              { text: 'back', ok: true, to: 'a' },
              { text: 'stop', fb: 'f' },
            ],
          },
        },
      },
    ]),
  );
  assert.deepEqual(
    t.map(i => [i.id, i.shuffled, i.onPath]),
    [
      ['e3#a', false, true],
      ['e3#b', false, false],
    ],
  );
});

test("checkTranslationLeaks: a translation file is held to the checks at its pack's level", () => {
  const src = chapter([mcq('ch01-e1', 'Q?', ['one', 'two', 'three'], 0)]);
  const pack = { builtAt: '2027-01-01T00:00:00Z', subject: { language: 'en', authoring: { by: 'claude' } }, chapters: [src] };
  const tr = { locale: 'el', chapters: [chapter([mcq('ch01-e1', 'Ε;', ['ένα', 'ένα', 'τρία'], 0)])] };
  const r = checkTranslationLeaks(tr, pack);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? '', /^translations\/el\/ch01-e1: \[leak\.same\]/);
});

test('a glossary card’s own drills pass the same checks as a lesson’s exercises', () => {
  const pack = {
    builtAt: '2027-01-01T00:00:00Z',
    subject: { language: 'en', authoring: { by: 'claude' } },
    chapters: [],
    glossary: {
      entries: [
        {
          id: 'ligase',
          term: 'DNA ligase',
          short: 'The enzyme that seals the nicks between DNA fragments.',
          drills: [
            { q: 'Which enzyme seals the nicks on the lagging strand?', a: 'Ligase', options: ['Ligase', 'ligase', 'Primase', 'Helicase'] },
            { q: 'Which joins the Okazaki fragments together?', a: 'Ligase', options: ['Ligase', 'Primase', 'All of the above'] },
            { q: 'What does it need to seal a nick?', a: 'ATP' },
          ],
        },
      ],
    },
  };
  const r = checkLeaks(pack);
  assert.ok(
    r.errors.some(e => e.startsWith('glossary/ligase#0: [leak.same]')),
    r.errors.join('\n'),
  );
  assert.ok(
    r.errors.some(e => e.startsWith('glossary/ligase#1: [leak.position]')),
    r.errors.join('\n'),
  );
  assert.ok(!r.errors.some(e => e.includes('#2')));
});

test('a glossary drill is checked even when its answer differs from its option by accents or case; translated drills too', () => {
  const card = {
    id: 'si',
    term: 'SI',
    short: 'The international system of units, with its seven base units.',
    drills: [{ q: 'What does the name of this system begin with?', a: 'systeme', options: ['Système', 'Système', 'Standard'] }],
  };
  const pack = {
    builtAt: '2027-01-01T00:00:00Z',
    subject: { language: 'en', authoring: { by: 'claude' } },
    chapters: [],
    glossary: { entries: [card] },
    translations: {
      el: {
        glossary: {
          entries: [
            {
              id: 'si',
              drills: [
                { q: 'Με τι ξεκινά το όνομα αυτού του συστήματος;', a: 'Système', options: ['Système', 'Όλα τα παραπάνω', 'Standard'] },
              ],
            },
          ],
        },
      },
    },
  };
  const r = checkLeaks(pack);
  assert.ok(
    r.errors.some(e => e.startsWith('glossary/si#0: [leak.same]')),
    r.errors.join('\n'),
  );
  assert.ok(
    r.errors.some(e => e.startsWith('translations/el/glossary/si#0: [leak.position]')),
    r.errors.join('\n'),
  );
  const file = { format: 'noema-translation', locale: 'el', chapters: [], glossary: pack.translations.el.glossary };
  assert.ok(checkTranslationLeaks(file, pack).errors.some(e => e.startsWith('translations/el/glossary/si#0: [leak.position]')));
});
