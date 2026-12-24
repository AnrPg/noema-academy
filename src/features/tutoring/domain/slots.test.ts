import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Availability } from '../../../contracts/tutoring.ts';
import { cancellation, freeSlots, rulesProblem } from './slots.ts';
import { instantOf, wallOf } from './zone.ts';

const a: Availability = {
  tenantId: 'tn_x',
  tutorId: 't',
  timeZone: 'America/New_York',
  rules: [{ day: 7, start: '01:00', end: '04:00' }],
  lessonMinutes: 60,
  bufferMinutes: 0,
  noticeHours: 0,
  horizonDays: 365,
  freeCancelHours: 24,
  lateCancelPercent: 100,
  setAt: 0,
};

test('wall-clock time and back, across both changes of summer time', () => {
  // New York: 14 March 2027 02:00 → 03:00; 7 November 2027 02:00 → 01:00
  assert.equal(instantOf(2027, 3, 14, 150, 'America/New_York'), null, '02:30 does not exist');
  assert.equal(instantOf(2027, 3, 14, 180, 'America/New_York'), Date.UTC(2027, 2, 14, 7));
  assert.equal(instantOf(2027, 11, 7, 90, 'America/New_York'), Date.UTC(2027, 10, 7, 5, 30), '01:30 twice: the first');
  assert.deepEqual(wallOf(Date.UTC(2027, 10, 7, 6, 30), 'America/New_York').hour, 1, 'the second 01:30');
});

test('slots skip the hour the clock skips and keep the wall time', () => {
  const spring = freeSlots(a, [], Date.UTC(2027, 2, 14), Date.UTC(2027, 2, 15), Date.UTC(2027, 2, 1)).map(s => s.startsAt);
  // 01:00 (EST), 02:00 skipped, 03:00 (EDT)
  assert.deepEqual(spring, [Date.UTC(2027, 2, 14, 6), Date.UTC(2027, 2, 14, 7)]);
  const busy = [{ startsAt: Date.UTC(2027, 2, 14, 6, 30), endsAt: Date.UTC(2027, 2, 14, 6, 45) }];
  assert.deepEqual(
    freeSlots(a, busy, Date.UTC(2027, 2, 14), Date.UTC(2027, 2, 15), Date.UTC(2027, 2, 1)).map(s => s.startsAt),
    [Date.UTC(2027, 2, 14, 7)],
    'a booking inside a slot takes it',
  );
});

test('weekly windows and the cancellation policy', () => {
  assert.equal(rulesProblem([{ day: 8, start: '10:00', end: '11:00' }]), 'day');
  assert.equal(rulesProblem([{ day: 1, start: '11:00', end: '10:00' }]), 'window');
  assert.equal(
    rulesProblem([
      { day: 1, start: '10:00', end: '12:00' },
      { day: 1, start: '11:00', end: '13:00' },
    ]),
    'overlap',
  );
  assert.equal(
    rulesProblem([
      { day: 1, start: '10:00', end: '12:00' },
      { day: 1, start: '12:00', end: '24:00' },
    ]),
    null,
  );
  const H = 3_600_000;
  assert.deepEqual(cancellation(a, 100 * H, 50 * H, false), { late: false, percent: 0 });
  assert.deepEqual(cancellation(a, 100 * H, 90 * H, false), { late: true, percent: 100 });
  assert.deepEqual(cancellation(a, 100 * H, 99 * H, true), { late: false, percent: 0 }, 'the tutor’s never late');
});

test('a long span stops at the cap and stays quick; the same slots as one by one (S2-28)', () => {
  const H = 3_600_000;
  const all = [1, 2, 3, 4, 5, 6, 7].map(day => ({ day, start: '00:00', end: '24:00' }));
  const busyTutor: Availability = { ...a, timeZone: 'Europe/Athens', rules: all, lessonMinutes: 15 };
  const from = Date.UTC(2027, 2, 1);
  const busy = Array.from({ length: 300 }, (_, i) => ({ startsAt: from + i * 5 * H, endsAt: from + i * 5 * H + H }));
  const t0 = performance.now();
  const slots = freeSlots(busyTutor, busy, from, from + 62 * 24 * H, from - 24 * H);
  const ms = performance.now() - t0;
  assert.equal(slots.length, 500, 'capped');
  assert.ok(ms < 150, `62 days of 15-minute lessons with 300 bookings: ${ms.toFixed(0)} ms`);
  assert.ok(
    slots.every((s, i) => i === 0 || s.startsAt > (slots[i - 1]?.startsAt ?? 0)),
    'in order',
  );
  assert.ok(
    slots.every(s => !busy.some(b => b.startsAt < s.endsAt && b.endsAt > s.startsAt)),
    'none on a booking',
  );
  // around the change of summer time (Athens, 28 March 2027 03:00 → 04:00), the date is worked out minute by minute
  const spring = freeSlots(
    { ...busyTutor, lessonMinutes: 60, rules: [{ day: 7, start: '01:00', end: '06:00' }] },
    [],
    Date.UTC(2027, 2, 27),
    Date.UTC(2027, 2, 29),
    Date.UTC(2027, 2, 1),
  ).map(s => new Date(s.startsAt).toISOString());
  assert.deepEqual(spring, [
    '2027-03-27T23:00:00.000Z',
    '2027-03-28T00:00:00.000Z',
    '2027-03-28T01:00:00.000Z',
    '2027-03-28T02:00:00.000Z',
  ]);
});
