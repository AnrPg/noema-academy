import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  barsOf,
  byDay,
  libraryRows,
  localParts,
  mondayOf,
  rowFits,
  sheetOf,
  statusIn,
  stepsFromLines,
  todayIn,
  weekOf,
  weekdayOf,
  type Meeting,
} from './model.ts';
import { QR_MAX_VERSION, qrModules, qrPath, rsRemainder } from './qr.ts';

type Rows = Parameters<typeof libraryRows>;
const item = (id: string, at: string, publishedVersion?: number): Rows[0][number] =>
  ({ id, title: id, kind: 'lesson_plan', updatedAt: at, ...(publishedVersion ? { publishedVersion } : {}) }) as unknown as Rows[0][number];
const version = (v: number, status: string, madeBy: string, decisionNote?: string): Rows[1][number]['versions'][number] =>
  ({ version: v, status, madeBy, ...(decisionNote ? { decisionNote } : {}) }) as unknown as Rows[1][number]['versions'][number];

test('days: a week runs Monday to Sunday, across a month and a year', () => {
  assert.equal(addDays('2027-02-27', 3), '2027-03-02');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(weekdayOf('2027-02-01'), 1);
  assert.equal(weekdayOf('2027-02-07'), 7);
  assert.equal(mondayOf('2027-02-07'), '2027-02-01');
  assert.deepEqual(weekOf('2026-12-31'), [
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ]);
});

test('the school’s day and time, whatever the device’s time zone', () => {
  const t = Date.UTC(2027, 1, 1, 23, 30);
  assert.equal(todayIn('Europe/Athens', t), '2027-02-02');
  assert.equal(todayIn('UTC', t), '2027-02-01');
  assert.deepEqual(localParts('2027-02-01T23:30:00Z', 'Europe/Athens'), { day: '2027-02-02', time: '01:30' });
  assert.deepEqual(localParts('2027-07-01T06:05:00Z', 'Europe/Athens'), { day: '2027-07-01', time: '09:05' });
});

test('meetings by day: every day of the week, each in order of its start', () => {
  const m = (id: string, day: string, starts: string): Meeting =>
    ({ id, day, from: `${day}T${starts}:00Z`, starts, ends: '23:00' }) as unknown as Meeting;
  const days = weekOf('2027-02-01');
  const by = byDay(
    [m('b', '2027-02-01', '10:00'), m('a', '2027-02-01', '08:00'), m('c', '2027-02-03', '09:00'), m('x', '2027-02-09', '09:00')],
    days,
  );
  assert.equal(by.size, 7);
  assert.deepEqual(
    by.get('2027-02-01')?.map(x => x.id),
    ['a', 'b'],
  );
  assert.deepEqual(by.get('2027-02-02'), []);
  assert.deepEqual(
    by.get('2027-02-03')?.map(x => x.id),
    ['c'],
  );
});

test('library rows: the version on its way decides; the person never decides on their own; filters', () => {
  const pub = item('i1', '2027-01-01T00:00:00Z', 2);
  const mineDraft = item('i2', '2027-01-03T00:00:00Z');
  const mineBack = item('i3', '2027-01-02T00:00:00Z');
  const rows = libraryRows(
    [pub],
    [
      { item: mineDraft, versions: [version(1, 'draft', 'me')] },
      { item: mineBack, versions: [version(1, 'returned', 'me', 'Fix the rubric')] },
    ],
    [
      { item: pub, version: version(3, 'submitted', 'other') },
      { item: item('i4', '2027-01-04T00:00:00Z'), version: version(1, 'submitted', 'me') },
    ],
    'me',
  );
  const by = new Map(rows.map(r => [r.item.id, r]));
  assert.deepEqual(
    rows.map(r => r.item.id),
    ['i4', 'i2', 'i3', 'i1'],
    'newest first',
  );
  assert.equal(by.get('i1')?.status, 'submitted');
  assert.equal(by.get('i1')?.decide, true);
  assert.equal(by.get('i1')?.version, 3);
  assert.equal(by.get('i4')?.decide, false, 'never on one’s own version');
  assert.equal(by.get('i2')?.status, 'draft');
  assert.equal(by.get('i3')?.status, 'returned');
  assert.equal(by.get('i3')?.note, 'Fix the rubric');
  assert.deepEqual(
    rows.filter(r => rowFits(r, 'draft')).map(r => r.item.id),
    ['i2', 'i3'],
  );
  assert.deepEqual(
    rows.filter(r => rowFits(r, 'submitted')).map(r => r.item.id),
    ['i4', 'i1'],
  );
  assert.equal(rows.filter(r => rowFits(r, 'all')).length, 4);
});

test('steps from lines: old ids by title, new ids from titles, no duplicates, blank lines skipped', () => {
  const steps = stepsFromLines('Fractions\n\n  Équivalence des fractions \nnew step\nNew step\n', [
    { stepId: 'old-1', title: 'fractions' },
  ]);
  assert.deepEqual(steps, [
    { id: 'old-1', title: 'Fractions' },
    { id: 's-equivalence-des-fractions', title: 'Équivalence des fractions' },
    { id: 's-new-step', title: 'new step' },
    { id: 's-new-step-2', title: 'New step' },
  ]);
  assert.deepEqual(stepsFromLines('!!!'), [{ id: 's-step', title: '!!!' }]);
});

test('bars: one per option of a choice in order, else one per answer by count; shares add up', () => {
  const choice = barsOf({
    question: { kind: 'choice', options: ['A', 'B', 'C'] },
    counts: [
      { answer: '1', count: 3, right: true },
      { answer: '0', count: 1, right: false },
    ],
  } as unknown as Parameters<typeof barsOf>[0]);
  assert.deepEqual(
    choice.map(b => [b.label, b.count, b.pct, b.right]),
    [
      ['A', 1, 25, false],
      ['B', 3, 75, true],
      ['C', 0, 0, undefined],
    ],
  );
  const text = barsOf({
    question: { kind: 'text' },
    counts: [
      { answer: 'x', count: 1 },
      { answer: 'y', count: 2 },
    ],
  } as unknown as Parameters<typeof barsOf>[0]);
  assert.deepEqual(
    text.map(b => b.label),
    ['y', 'x'],
  );
  assert.deepEqual(barsOf({ question: undefined, counts: [] } as unknown as Parameters<typeof barsOf>[0]), []);
});

test('the attendance sheet: everyone present, then the lesson’s saved marks', () => {
  type Marks = Parameters<typeof sheetOf>[1];
  const marks = [
    { learnerId: 'a', lessonId: 'l1', mark: 'late', status: 'late' },
    { learnerId: 'b', lessonId: 'l2', mark: 'absent', status: 'excused' },
    { learnerId: 'z', lessonId: 'l1', mark: 'absent', status: 'absent' },
  ] as unknown as Marks;
  assert.deepEqual(
    [...sheetOf(['a', 'b'], marks, 'l1')],
    [
      ['a', 'late'],
      ['b', 'present'],
    ],
  );
  assert.deepEqual([...sheetOf(['a'], marks, null)], [['a', 'present']]);
  assert.equal(statusIn(marks, 'b', 'l2'), 'excused');
  assert.equal(statusIn(marks, 'b', 'l1'), 'unmarked');
});

test('QR: Reed–Solomon of the standard example, sizes by version, finder patterns, a path', () => {
  // ISO/IEC 18004 annex I: "01234567" 1-M, its 16 data codewords and 10 error correction codewords
  const data = [16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, 10), [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
  assert.equal(qrModules('HELLO').length, 21);
  assert.equal(qrModules('x'.repeat(40)).length, 29, '40 bytes at level M: version 3');
  const m = qrModules('https://example.org/#/inst/class/c1/checkin?lesson=l1&code=abcd2345');
  const n = m.length;
  assert.ok(n >= 21 && n <= 17 + 4 * QR_MAX_VERSION && (n - 17) % 4 === 0);
  for (const [r, c] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ] as const) {
    assert.equal(m[r]?.[c], true);
    assert.equal(m[r + 1]?.[c + 1], false);
    assert.equal(m[r + 3]?.[c + 3], true);
  }
  assert.match(qrPath(m), /^(M\d+ \d+h1v1h-1z)+$/);
  assert.throws(() => qrModules('x'.repeat(400)));
});
