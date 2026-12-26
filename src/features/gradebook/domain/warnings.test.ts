import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AttendanceRecord } from '../../../contracts/lessons.ts';
import type { GradeEntry } from '../../../contracts/gradebook.ts';
import type { WorkFact } from '../../../contracts/pending.ts';
import { DEFAULT_THRESHOLDS, type WarningReview } from '../../../contracts/grades.ts';
import { reviewOf, signalsOf, thresholdsProblem, withDefaults } from './warnings.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 1, 1, 12);
const rec = (i: number, mark: AttendanceRecord['mark']): AttendanceRecord => ({
  lessonId: `ls_${String(i)}`,
  tenantId: 'tn_a',
  classId: 'cl_a',
  learnerId: 'l',
  lessonAt: NOW - (i + 1) * DAY,
  mark,
  minutesLate: null,
  note: null,
  source: 'teacher',
  markedBy: 't',
  markedAt: NOW,
});
const entry = (id: string, score: number, daysAgo: number): GradeEntry => ({
  id,
  tenantId: 'tn_a',
  classId: 'cl_a',
  learnerId: 'l',
  category: 'tests',
  score,
  raw: '',
  outcomes: [],
  assignmentId: null,
  takenAt: NOW - daysAgo * DAY,
  replaces: null,
  reason: '',
  recordedBy: 't',
  recordedAt: NOW,
});
const work = (id: string, daysAgo: number, over: Partial<WorkFact> = {}): WorkFact => ({
  tenantId: 'tn_a',
  classId: 'cl_a',
  assignmentId: id,
  title: id,
  learnerId: 'l',
  dueAt: NOW - daysAgo * DAY,
  latePolicy: { kind: 'closed' },
  submissionId: null,
  groupId: null,
  status: 'none',
  version: 0,
  submittedAt: null,
  late: false,
  gradedVersion: null,
  excused: false,
  ...over,
});
const none = { records: [], excuses: [], work: [], entries: [] };

test('warnings: nothing to say about a learner who comes, hands in and holds steady', () => {
  const s = signalsOf(
    { ...none, records: [rec(0, 'present'), rec(1, 'present')], entries: [entry('e1', 7000, 20), entry('e2', 7000, 2)] },
    DEFAULT_THRESHOLDS,
    NOW,
  );
  assert.deepEqual(s, []);
});

test('warnings: each signal says what was measured, the threshold and the records it rests on', () => {
  const records = [rec(0, 'absent'), rec(1, 'absent'), rec(2, 'absent'), rec(3, 'present'), rec(4, 'late'), rec(40, 'absent')];
  const s = signalsOf(
    {
      records,
      excuses: [],
      work: [work('as_1', 3), work('as_2', 5), work('as_3', 5, { excused: true }), work('as_4', 90)],
      entries: [entry('e1', 8000, 25), entry('e2', 8000, 20), entry('e3', 6000, 5), entry('e4', 6000, 2)],
    },
    DEFAULT_THRESHOLDS,
    NOW,
  );
  const by: Partial<Record<string, (typeof s)[number]>> = Object.fromEntries(s.map(x => [x.kind, x]));
  assert.deepEqual(Object.keys(by).sort(), ['absences', 'attendance_rate', 'grade_drop', 'missing_work']);
  const abs = by['absences'];
  assert.ok(abs);
  assert.deepEqual(abs.params, { count: 3, threshold: 3, days: 28 });
  assert.deepEqual(abs.refs, ['ls_0', 'ls_1', 'ls_2'], 'only the window’s lessons');
  assert.equal(by['attendance_rate']?.params['rate'], 4000);
  assert.deepEqual(by['missing_work']?.refs, ['as_1', 'as_2'], 'not excused work, not work older than the window');
  assert.deepEqual(by['grade_drop']?.params, { earlier: 8000, recent: 6000, drop: 2000, threshold: 1500, days: 28 });
  assert.equal(abs.key, 'inst.grades.signal.absences');
});

test('warnings: an excused absence is no absence; a null threshold switches its signal off; minSignals holds', () => {
  const records = [rec(0, 'absent'), rec(1, 'absent'), rec(2, 'absent')];
  const excuses = [
    {
      id: 'x',
      tenantId: 'tn_a',
      classId: 'cl_a',
      learnerId: 'l',
      from: NOW - 10 * DAY,
      to: NOW,
      kind: 'illness' as const,
      note: null,
      givenBy: 'g',
      givenAt: NOW,
    },
  ];
  assert.deepEqual(signalsOf({ ...none, records, excuses }, DEFAULT_THRESHOLDS, NOW), []);
  const t = withDefaults({ absences: null, attendanceRate: null });
  assert.deepEqual(signalsOf({ ...none, records }, t, NOW), []);
  assert.equal(signalsOf({ ...none, records }, withDefaults({ minSignals: 3 }), NOW).length, 0);
  assert.equal(signalsOf({ ...none, records }, withDefaults({ minSignals: 2 }), NOW).length, 2);
});

test('warnings: a review covers the warning while it saw every kind of signal now, within the window', () => {
  const s = signalsOf(
    { ...none, records: [rec(0, 'absent'), rec(1, 'absent'), rec(2, 'absent')] },
    withDefaults({ attendanceRate: null }),
    NOW,
  );
  const review = (id: string, kinds: string[], at: number): WarningReview => ({
    id,
    tenantId: 'tn_a',
    classId: 'cl_a',
    learnerId: 'l',
    signals: kinds.map(k => ({ kind: k as 'absences', key: '', params: {}, refs: [] })),
    decision: 'seen',
    action: null,
    note: '',
    reviewedBy: 't',
    reviewedAt: at,
  });
  assert.equal(reviewOf(s, [], DEFAULT_THRESHOLDS, NOW), null);
  assert.equal(reviewOf(s, [review('a', ['absences'], NOW - DAY)], DEFAULT_THRESHOLDS, NOW)?.id, 'a');
  assert.equal(reviewOf(s, [review('a', ['missing_work'], NOW - DAY)], DEFAULT_THRESHOLDS, NOW), null, 'a new kind');
  assert.equal(reviewOf(s, [review('a', ['absences'], NOW - 40 * DAY)], DEFAULT_THRESHOLDS, NOW), null, 'too old');
});

test('warnings: thresholds are whole and in range', () => {
  assert.equal(thresholdsProblem(DEFAULT_THRESHOLDS), null);
  assert.equal(thresholdsProblem(withDefaults({ windowDays: 3 })), 'thresholds');
  assert.equal(thresholdsProblem(withDefaults({ absences: 0 })), 'thresholds');
  assert.equal(thresholdsProblem(withDefaults({ attendanceRate: 12_000 })), 'thresholds');
  assert.equal(thresholdsProblem(withDefaults({ minSignals: 7 })), 'thresholds');
  assert.equal(thresholdsProblem(withDefaults({ gradeDrop: null, lateArrivals: 2 })), null);
});
