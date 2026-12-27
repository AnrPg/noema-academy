/* The view model of the exams screens (inst-view.ts): views, exams by kind and day with clashes, the blueprint's grid and
   gaps, accommodations by kind and for the learner, the marking's step, the item analysis' figures, an appeal's steps and
   the diagnosis' rows. The screens themselves: src/composition/inst-exam.test.ts and tests/inst_exam.js. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  appealSteps,
  blueprintGrid,
  marksMix,
  namesHidden,
  byKind,
  diagnosisRows,
  examDays,
  forYou,
  lockable,
  markingStep,
  needsAction,
  ofKind,
  optionShare,
  performance,
  pickView,
  thousandths,
  VIEWS,
  type Exam,
  type ItemStat,
  type Sitting,
} from './inst-view.ts';

const exam = (id: string, more: Partial<Exam> = {}): Exam => ({
  id,
  tenantId: 'tn_x',
  termId: 'cp_x',
  title: id,
  kind: 'written',
  measures: [],
  minutes: 60,
  rooms: [],
  status: 'scheduled',
  revision: 1,
  ...more,
});

describe('the exams’ view model', () => {
  test('a view is the address’s when the screen has it, else the owner’s choice', () => {
    assert.equal(pickView({ view: 'days' }, VIEWS.list), 'days');
    assert.equal(pickView({ view: 'nope' }, VIEWS.list), 'list');
    assert.equal(pickView({}, VIEWS.marking), 'queue');
    assert.equal(pickView({}, VIEWS.sheet), 'table', 'the sheet’s default is the rubric table (C)');
    assert.equal(pickView({}, VIEWS.diagnosis), 'report');
  });

  test('exams by kind, called-off last', () => {
    const list = [exam('a', { status: 'cancelled' }), exam('b', { kind: 'oral' }), exam('c')];
    assert.deepEqual(
      ofKind(list, '').map(e => e.id),
      ['b', 'c', 'a'],
    );
    assert.deepEqual(
      ofKind(list, 'oral').map(e => e.id),
      ['b'],
    );
  });

  test('the days of a period: empty days left out, sorted, a class with two exams on a day is a clash', () => {
    const rows = examDays([
      { day: '2027-03-15', exams: [exam('x', { classId: 'cl_b', starts: '11:00' })] },
      { day: '2027-03-12', exams: [exam('p', { classId: 'cl_a', starts: '11:00' }), exam('q', { classId: 'cl_a', starts: '09:00' })] },
      { day: '2027-03-13', exams: [exam('z', { status: 'cancelled' })] },
    ]);
    assert.deepEqual(
      rows.map(r => r.day),
      ['2027-03-12', '2027-03-15'],
    );
    const clash = rows[0];
    assert.ok(clash);
    assert.deepEqual(clash.clashes, ['cl_a']);
    assert.deepEqual(
      clash.exams.map(e => e.id),
      ['q', 'p'],
      'by start',
    );
    assert.deepEqual(rows[1]?.clashes, []);
  });

  test('the blueprint’s grid: outcomes × levels, an empty cell where nothing is asked, the short cells as gaps', () => {
    const g = blueprintGrid({
      examId: 'ex_1',
      levels: ['understand', 'apply'],
      outcomes: [
        { id: 'lo_a', code: 'A', text: 'Explain' },
        { id: 'lo_b', text: 'Use' },
      ],
      cells: [
        {
          outcomeId: 'lo_a',
          level: 'apply',
          count: 1,
          available: 3,
          families: 3,
          needed: 2,
          short: 0,
          unfilled: 0,
          points: [
            { points: 3, count: 1, families: 1 },
            { points: 1, count: 1, families: 2 },
          ],
        },
        { outcomeId: 'lo_b', level: 'understand', count: 1, available: 1, families: 1, needed: 2, short: 1, unfilled: 0, points: [] },
      ],
      complete: true,
      distinct: false,
      variants: 6,
    });
    assert.equal(g.rows.length, 2);
    const first = g.rows[0];
    assert.ok(first);
    assert.equal(first.cells[0], null);
    assert.equal(first.cells[1]?.needed, 2);
    assert.deepEqual(
      g.gaps.map(c => c.outcomeId),
      ['lo_b'],
    );
    const mixed = first.cells[1];
    assert.ok(mixed);
    assert.deepEqual(marksMix(mixed), [
      { points: 1, count: 1 },
      { points: 3, count: 1 },
    ]);
  });

  test('results with no learner and no code are a blind marking whose names are hidden', () => {
    assert.equal(namesHidden([]), false);
    assert.equal(namesHidden([{}, {}]), true);
    assert.equal(namesHidden([{ code: 'K7Q2' }]), false);
    assert.equal(namesHidden([{ code: 'K7Q2', learnerId: 'p_1' }]), false);
  });

  const sitting = (learnerId: string, minutes: number, acc: Sitting['accommodations']): Sitting => ({
    examId: 'ex_1',
    learnerId,
    minutes,
    accommodated: acc.length > 0,
    comparable: true,
    pending: acc.some(a => a.decision === 'pending'),
    accommodations: acc,
  });
  const extra = {
    accommodationId: 'ac_1',
    kind: 'extra_time' as const,
    extraTimePercent: 25,
    constructs: [],
    changesWhatIsMeasured: false,
    decision: 'applied' as const,
  };
  const text = {
    accommodationId: 'ac_2',
    kind: 'larger_text' as const,
    textScalePercent: 150,
    constructs: [],
    changesWhatIsMeasured: false,
    decision: 'applied' as const,
  };
  const reader = {
    accommodationId: 'ac_3',
    kind: 'reader' as const,
    constructs: ['reading' as const],
    changesWhatIsMeasured: true,
    decision: 'pending' as const,
  };

  test('accommodations by kind, and what applies to the learner in plain words', () => {
    const s = [sitting('a', 75, [extra, text]), sitting('b', 60, [reader]), sitting('c', 60, [])];
    assert.deepEqual(
      byKind(s).map(g => [g.kind, g.learners.map(l => l.learnerId)]),
      [
        ['extra_time', ['a']],
        ['larger_text', ['a']],
        ['reader', ['b']],
      ],
    );
    const lines = forYou(s[0] as Sitting, 60);
    assert.deepEqual(lines[0], { key: 'minutes', minutes: 75, of: 60 });
    assert.equal(lines.length, 2, 'extra time is the minutes line, larger text its own');
    assert.equal(forYou(s[1] as Sitting, 60).length, 0, 'a pending accommodation is not promised');
  });

  test('the marking: lockable only with every answer marked and agreed; its step', () => {
    assert.equal(lockable({ responses: 4, unmarked: 0, awaitingSecond: 0, disagreements: 0, marked: 4 }), true);
    assert.equal(lockable({ responses: 4, unmarked: 0, awaitingSecond: 0, disagreements: 1, marked: 3 }), false);
    assert.equal(lockable({ responses: 0, unmarked: 0, awaitingSecond: 0, disagreements: 0, marked: 0 }), false);
    assert.equal(markingStep({ status: 'marking', revealed: false }), 0);
    assert.equal(markingStep({ status: 'finalised', revealed: false }), 1);
    assert.equal(markingStep({ status: 'finalised', revealed: true }), 2);
    assert.equal(markingStep({ status: 'released', revealed: true }), 3);
  });

  test('item analysis: thousandths as shares, open flags to act on, an option’s share', () => {
    assert.equal(thousandths(667), 0.667);
    assert.equal(thousandths(undefined), undefined);
    const item = (id: string, flags: ItemStat['flags'], review: ItemStat['review'] = []): ItemStat => ({
      itemId: id,
      version: 1,
      kind: 'choice',
      n: 6,
      suppressed: false,
      flags,
      review,
    });
    const { act, fine } = needsAction([
      item('a', ['too_easy']),
      item('b', []),
      item('c', ['distractor_unused'], [{ flag: 'distractor_unused', status: 'dismissed' }]),
    ]);
    assert.deepEqual(
      act.map(i => i.itemId),
      ['a'],
    );
    assert.deepEqual(
      fine.map(i => i.itemId),
      ['b', 'c'],
    );
    assert.equal(optionShare(3, 6), 0.5);
    assert.equal(optionShare(3, 0), 0);
  });

  test('an appeal’s steps: filed, each mark in order, the review, the decision', () => {
    const steps = appealSteps({
      appeal: {
        id: 'xa_1',
        examId: 'ex_1',
        learnerId: 'l',
        position: 2,
        reason: 'r',
        filedBy: 'l',
        filedAt: '2027-03-16T09:00:00Z',
        status: 'upheld',
        before: 1,
        after: 2,
        decidedBy: 'n',
        decidedAt: '2027-03-18T09:00:00Z',
        revision: 3,
      },
      marks: [
        { id: 's2', round: 'appeal', points: 2, current: true, markedBy: 'n', markedAt: '2027-03-18T09:00:00Z' },
        { id: 's1', round: 'first', points: 1, current: false, markedBy: 't', markedAt: '2027-03-10T09:00:00Z' },
      ],
    });
    assert.deepEqual(
      steps.map(s => s.key),
      ['filed', 'mark', 'mark', 'decided'],
    );
    assert.equal(steps[1]?.key === 'mark' && steps[1].round, 'first');
    const last = steps[3];
    assert.ok(last?.key === 'decided' && last.upheld && last.after === 2);
  });

  test('the diagnosis’ rows: the outcome’s words, a next step first; a performance as “a of b”', () => {
    const rows = diagnosisRows(
      {
        outcomes: [
          { outcomeId: 'lo_a', state: 'mastered', misconceptions: [] },
          { outcomeId: 'lo_b', state: 'not_yet', misconceptions: [], nextStep: 'teach_again' },
        ],
      },
      [{ id: 'lo_b', code: 'B', text: 'Use F = ma' }],
    );
    assert.deepEqual(
      rows.map(r => r.outcomeId),
      ['lo_b', 'lo_a'],
    );
    assert.equal(rows[0]?.text, 'Use F = ma');
    assert.deepEqual(performance({ points: 2, max: 4 }), { n: 2, of: 4 });
    assert.equal(performance({ points: 0, max: 0 }), null);
    assert.equal(performance(undefined), null);
  });
});
