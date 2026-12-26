import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FinalItemResponse, FinalSitting, LearnerDiagnosis } from '../../../../contracts/exam-diagnosis.ts';
import type { ShareContract } from '../../../../contracts/share.ts';
import { diagnoseSitting, diagnosisLogEvents, outcomeSummaries, twoColumns } from './diagnosis.ts';

const item = (position: number, over: Partial<FinalItemResponse>): FinalItemResponse => ({
  position,
  itemId: `xi_item${String(position).padStart(4, '0')}`,
  version: 1,
  kind: 'choice',
  outcomes: ['lo_frac'],
  level: 'apply',
  family: `f${String(position)}`,
  points: 2,
  maxPoints: 2,
  choice: 0,
  supported: false,
  ...over,
});
const sitting = (items: FinalItemResponse[], over: Partial<FinalSitting> = {}): FinalSitting => ({
  learnerId: 'l',
  classId: 'cl_a',
  unitId: null,
  comparable: true,
  items,
  criteria: [],
  ...over,
});
const map = {
  distractors: [
    { itemId: 'xi_item0001', version: 1, option: 2, misconception: 'adds-denominators', subtype: 'overgeneralization' },
    { itemId: 'xi_item0002', version: 1, option: 1, misconception: 'adds-denominators', subtype: null },
    { itemId: 'xi_item0003', version: 1, option: 1, misconception: 'adds-denominators', subtype: null },
  ],
  criteria: [{ criterion: 'explains', outcomes: ['lo_reason'] }],
};

test('independent and supported performance apart: only independent evidence decides the state', () => {
  const d = diagnoseSitting(
    sitting([
      item(1, { points: 2 }),
      item(2, { points: 2 }),
      item(3, { points: 0, supported: true }),
      item(4, { outcomes: ['lo_ratio'], points: 2, supported: true }),
    ]),
    null,
  );
  const frac = d.outcomes.find(o => o.outcomeId === 'lo_frac');
  assert.deepEqual(frac?.independent, { points: 4, max: 4, pieces: 2 });
  assert.deepEqual(frac.supported, { points: 0, max: 2, pieces: 1 });
  assert.equal(frac.state, 'mastered', 'a supported miss does not pull the state down');
  const ratio = d.outcomes.find(o => o.outcomeId === 'lo_ratio');
  assert.equal(ratio?.independent, null);
  assert.equal(ratio.state, 'no_evidence');
  assert.equal(ratio.nextStep, 'check_again', 'only supported evidence: check again on their own');
  // an accommodation that changes what is measured makes the whole sitting supported
  const nc = diagnoseSitting(sitting([item(1, {}), item(2, {})], { comparable: false }), null);
  assert.equal(nc.outcomes[0]?.independent, null);
  assert.equal(nc.outcomes[0].state, 'no_evidence');
});

test('misconceptions: one per isomorph family; one is weak and decides nothing, two or more ask to replace it', () => {
  const one = diagnoseSitting(sitting([item(1, { choice: 2, points: 0 }), item(2, { points: 2 }), item(3, { points: 2 })]), map);
  assert.equal(one.outcomes[0]?.misconceptions[0]?.support, 'weak');
  assert.equal(one.outcomes[0].nextStep, 'practise');
  const two = diagnoseSitting(sitting([item(1, { choice: 2, points: 0 }), item(2, { choice: 1, points: 0 }), item(3, { points: 2 })]), map);
  const m = two.outcomes[0]?.misconceptions[0];
  assert.deepEqual(
    [m?.misconception, m?.families, m?.support, m?.subtype, m?.positions],
    ['adds-denominators', 2, 'moderate', 'overgeneralization', [1, 2]],
  );
  assert.equal(two.outcomes[0]?.state, 'not_yet');
  assert.equal(two.outcomes[0].nextStep, 'replace_misconception');
  // two items of one family count once
  const fam = diagnoseSitting(
    sitting([item(1, { choice: 2, points: 0, family: 'f' }), item(2, { choice: 1, points: 0, family: 'f' })]),
    map,
  );
  assert.equal(fam.outcomes[0]?.misconceptions[0]?.support, 'weak');
  // an untagged option is no misconception
  const none = diagnoseSitting(sitting([item(1, { choice: 1, points: 0 }), item(2, { choice: 0, points: 0 })]), map);
  const first = none.outcomes[0];
  assert.ok(first);
  assert.deepEqual(first.misconceptions, []);
  assert.equal(first.nextStep, 'teach_again');
});

test('criteria of a rubric: linked to outcomes, top level a strength, half or less a next step; two columns and the class', () => {
  const d = diagnoseSitting(
    sitting([], {
      criteria: [
        { criterion: 'explains', title: 'Explains', level: 'top', levelLabel: 'Clearly', points: 3, maxPoints: 3 },
        { criterion: 'fluency', title: 'Fluency', level: 'low', levelLabel: 'Hesitant', points: 1, maxPoints: 3 },
      ],
    }),
    map,
  );
  assert.deepEqual(
    d.criteria.map(c => [c.criterion, c.outcomes, c.strength, c.nextStep]),
    [
      ['explains', ['lo_reason'], true, false],
      ['fluency', [], false, true],
    ],
  );
  assert.equal(d.outcomes[0]?.state, 'mastered');
  const cols = twoColumns(d);
  assert.deepEqual(cols.strengths, [{ outcomeId: 'lo_reason' }, { criterion: 'explains' }]);
  assert.deepEqual(cols.nextSteps, [{ criterion: 'fluency' }]);
  const a = { learnerId: 'a', ...diagnoseSitting(sitting([item(1, { choice: 2, points: 0 }), item(2, { choice: 1, points: 0 })]), map) };
  const b = { learnerId: 'b', ...diagnoseSitting(sitting([item(1, {}), item(2, {})]), map) };
  const [s] = outcomeSummaries([a, b]);
  assert.deepEqual(s?.states, { mastered: 1, developing: 0, not_yet: 1, no_evidence: 0 });
  assert.deepEqual(s.misconceptions, [{ misconception: 'adds-denominators', learners: ['a'], supported: ['a'] }]);
  assert.deepEqual(s.nextSteps, { replace_misconception: 1 });
});

test('the same results give the same diagnosis; the learning log takes only approved, independent, shared evidence', () => {
  const r = sitting([item(2, { points: 0, choice: 1 }), item(1, { points: 2 }), item(3, { outcomes: ['lo_ratio'], supported: true })]);
  assert.deepEqual(diagnoseSitting(r, map), diagnoseSitting(structuredClone(r), map));
  const body = diagnoseSitting(r, map);
  const dg: LearnerDiagnosis = {
    tenantId: 'tn_a',
    examId: 'ex_a',
    classId: 'cl_a',
    unitId: null,
    learnerId: 'l',
    finalisedAt: Date.UTC(2027, 2, 1),
    round: 1,
    ...body,
    status: 'draft',
    note: null,
    computedBy: 't',
    computedAt: 0,
    approvedBy: null,
    approvedAt: null,
    updatedBy: 't',
    updatedAt: 0,
    revision: 1,
  };
  const contract: ShareContract = {
    id: 'sc_a',
    tenantId: 'tn_a',
    enrolmentId: 'en_a',
    personId: 'l',
    classId: 'cl_a',
    subjects: ['math'],
    types: ['tutor.exercise_graded'],
    detail: 'raw',
    from: 0,
    until: null,
    status: 'accepted',
    proposedBy: 't',
    proposedAt: 0,
    acceptedAt: 1,
    endedBy: null,
    endedAt: null,
  };
  const subjects = new Map([
    ['lo_frac', 'math'],
    ['lo_ratio', 'math'],
  ]);
  assert.deepEqual(diagnosisLogEvents(dg, subjects, [contract]), [], 'a draft feeds nothing');
  const approved = { ...dg, status: 'approved' as const, approvedBy: 't', approvedAt: 1 };
  const evs = diagnosisLogEvents(approved, subjects, [contract]);
  assert.deepEqual(
    evs.map(e => [e.item, e.data]),
    [['exam:ex_a:lo_frac', { ok: true, score: 0.5 }]],
    'lo_ratio has only supported evidence',
  );
  assert.deepEqual(diagnosisLogEvents(approved, subjects, []), [], 'no contract, nothing');
});
