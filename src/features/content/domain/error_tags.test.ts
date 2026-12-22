/** The error tags of a chapter (CONTENT_SPEC Q4d): whyTags values, the misconception library with the exam traps, rivals
    that no exercise tells apart, the rule distractor.tags, and old packs without tags still valid. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkErrorTags, misconceptionLibrary } from './error_tags.ts';
import { checkChapter } from './chapter.ts';
import { distractorTags } from './quality.ts';

const mcq = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'mcq',
  section: 's1',
  q: 'Which?',
  options: ['a', 'b', 'c'],
  answer: 0,
  why: ['right', 'no', 'no'],
  ...extra,
});
const chapter = (exercises: unknown[], misconceptions?: unknown[]) => ({
  id: 'ch1',
  title: 'T',
  sections: [{ id: 's1', title: 'S', blocks: [] }],
  exercises,
  ...(misconceptions ? { misconceptions } : {}),
});
const M = (id: string, extra: Record<string, unknown> = {}) => ({ id, concept: 'L1', wrong: 'w', right: 'r', ...extra });

test('good tags pass; old chapters without tags pass', () => {
  assert.deepEqual(checkErrorTags(chapter([mcq('q1')])), { errors: [], warnings: [] });
  const ch = chapter([mcq('q1', { whyTags: [null, { failure: 'near_neighbor_swap' }, { misconception: 'm1' }] })], [M('m1')]);
  assert.deepEqual(checkErrorTags(ch), { errors: [], warnings: [] });
});

test('bad tags: unknown subtype, not the learner’s error, the right option, an unknown misconception, a wrong length', () => {
  const ch = chapter(
    [
      mcq('q1', { whyTags: [{ failure: 'near_neighbor_swap' }, { failure: 'learning_style' }, { failure: 'item_defect' }] }),
      mcq('q2', { whyTags: [null, { misconception: 'nope' }] }),
    ],
    [],
  );
  const e = checkErrorTags(ch).errors.join('\n');
  for (const m of ['tags the right option', 'learning_style', 'not the learner', 'nope', '2 entries for 3 options'])
    assert.ok(e.includes(m), m);
});

test('the library holds the chapter’s misconceptions and its exam traps, with what each predicts', () => {
  const ch = chapter(
    [
      mcq('q1', { whyTags: [null, { misconception: 'm1' }, null] }),
      mcq('q2', { lr: 'L2', trap: { option: 2, misconception: 'heat is a substance that flows', evidence: 'x' } }),
    ],
    [M('m1', { predicts: [{ exercise: 'q2', option: 1 }] })],
  );
  const lib = misconceptionLibrary(ch);
  assert.deepEqual(
    lib.map(m => [m.id, [...m.predicts]]),
    [
      [
        'm1',
        [
          ['q2', 1],
          ['q1', 1],
        ],
      ],
      ['trap:q2', [['q2', 2]]],
    ],
  );
});

test('rival misconceptions that no exercise tells apart are a warning; a discriminating exercise clears it', () => {
  const same = chapter(
    [mcq('q1', { whyTags: [null, { misconception: 'm1' }, null] }), mcq('q2', { whyTags: [null, null, { misconception: 'm1' }] })],
    [M('m1', { rivals: ['m2'] }), M('m2', { predicts: [{ exercise: 'q1', option: 1 }] })],
  );
  assert.equal(checkErrorTags(same).warnings.length, 1);
  const told = chapter(same.exercises, [
    M('m1', { rivals: ['m2'] }),
    M('m2', {
      predicts: [
        { exercise: 'q1', option: 1 },
        { exercise: 'q2', option: 1 },
      ],
    }),
  ]);
  assert.deepEqual(checkErrorTags(told).warnings, []);
});

test('library entries point at real exercises, options, cards and rivals', () => {
  const ch = chapter(
    [mcq('q1')],
    [
      M('m1', {
        predicts: [
          { exercise: 'q9', option: 0 },
          { exercise: 'q1', option: 7 },
        ],
        probes: ['q8'],
        remediation: ['magic'],
        rivals: ['m9'],
      }),
    ],
  );
  assert.equal(checkErrorTags(ch).errors.length, 5);
});

test('the rule distractor.tags asks a tag on every wrong option', () => {
  const issues = (e: Record<string, unknown>) => distractorTags.issues({ c: { cid: 'ch1' } as never, e });
  assert.equal(issues(mcq('q1')).length, 1);
  assert.equal(issues(mcq('q1', { whyTags: [null, { failure: 'skimming' }] })).length, 1, 'option 2 untagged');
  assert.deepEqual(issues(mcq('q1', { whyTags: [null, { failure: 'skimming' }, { failure: 'rule_misfire' }] })), []);
  assert.deepEqual(issues({ id: 'q2', type: 'tf', answer: true }), []);
});

test('checkChapter reports the tag errors and accepts the new fields in the contract', () => {
  const r = checkChapter(chapter([mcq('q1', { whyTags: [null, { failure: 'nope_nope' }, null] })], [M('m1')]));
  assert.ok(r.errors.some(m => m.includes('nope_nope')));
  assert.ok(!r.errors.some(m => m.includes('misconceptions') && m.includes('additional')));
});
