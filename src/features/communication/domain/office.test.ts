import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OfficeHours, OfficeWindow } from '../../../contracts/office.ts';
import {
  calendarFacts,
  clashes,
  dayClosure,
  exceptionsProblem,
  slotAt,
  slotState,
  slotsOfDates,
  stateRule,
  takenIn,
  weekOf,
  windowsProblem,
  type CalendarFacts,
} from './office.ts';

const video = { kind: 'video' as const, resourceId: null, url: 'https://meet.example.org/x' };
const win = (over: Partial<OfficeWindow> = {}): OfficeWindow => ({
  day: 1,
  start: '15:00',
  end: '16:00',
  slotMinutes: 20,
  capacity: 1,
  place: video,
  ...over,
});
const H: Pick<OfficeHours, 'timeZone' | 'windows' | 'exceptions'> = { timeZone: 'Europe/Athens', windows: [win()], exceptions: [] };
const OPEN: CalendarFacts = { schoolDays: [1, 2, 3, 4, 5], holidays: [], terms: [] };

test('windows: a day, a span, no overlap, a slot that fits, a place that says where', () => {
  assert.equal(windowsProblem([win()]), null);
  assert.equal(windowsProblem([win({ day: 8 })]), 'window_day');
  assert.equal(windowsProblem([win({ end: '14:00' })]), 'window_span');
  assert.equal(windowsProblem([win(), win({ start: '15:30', end: '17:00' })]), 'window_overlap');
  assert.equal(windowsProblem([win({ slotMinutes: 90 })]), 'window_slot');
  assert.equal(windowsProblem([win({ capacity: 0 })]), 'window_slot');
  assert.equal(windowsProblem([win({ place: { kind: 'room', resourceId: null, url: null } })]), 'place_room');
  assert.equal(windowsProblem([win({ place: { kind: 'video', resourceId: null, url: null } })]), 'place_video');
});

test('exceptions: a real day, a whole day or a span', () => {
  assert.equal(exceptionsProblem([{ on: '2027-01-11', start: null, end: null }]), null);
  assert.equal(exceptionsProblem([{ on: '2027-02-30', start: null, end: null }]), 'exception_day');
  assert.equal(exceptionsProblem([{ on: '2027-01-11', start: '15:00', end: null }]), 'exception_span');
  assert.equal(exceptionsProblem([{ on: '2027-01-11', start: '16:00', end: '15:00' }]), 'exception_span');
});

test('the calendar: holidays, school days, terms and the person’s own days off close a day', () => {
  const cal = calendarFacts([
    {
      calendar: { tenantId: 't', unitId: 'u', schoolDays: [1, 2, 3, 4], revision: 1 } as never,
      periods: [
        { kind: 'term', startsOn: '2027-01-07', endsOn: '2027-03-31' } as never,
        { kind: 'holiday', startsOn: '2027-01-18', endsOn: '2027-01-19' } as never,
      ],
    },
  ]);
  assert.equal(dayClosure('2027-01-11', cal, []), null);
  assert.equal(dayClosure('2027-01-18', cal, []), 'holiday');
  assert.equal(dayClosure('2027-01-15', cal, []), 'not_school_day', 'a Friday, not a school day there');
  assert.equal(dayClosure('2027-01-04', cal, []), 'outside_term');
  assert.equal(dayClosure('2027-01-11', cal, [{ on: '2027-01-11', start: null, end: null }]), 'exception');
});

test('slots: cut from a window on the person’s clock, a span off taken out, nothing on a closed day', () => {
  const [mon] = slotsOfDates(H, OPEN, '2027-01-11', 1);
  assert.equal(mon?.slots.length, 3);
  assert.equal(mon.slots[0]?.startsAt, Date.UTC(2027, 0, 11, 13), '15:00 in Athens is 13:00 UTC in winter');
  const off = slotsOfDates({ ...H, exceptions: [{ on: '2027-01-11', start: '15:10', end: '15:30' }] }, OPEN, '2027-01-11', 1)[0];
  assert.equal(off?.slots.length, 1, 'the two slots touching 15:10–15:30 go');
  const week = slotsOfDates(H, { ...OPEN, holidays: [['2027-01-11', '2027-01-11']] }, '2027-01-10', 7);
  assert.equal(week.length, 7);
  assert.equal(week[1]?.closed, 'holiday');
  assert.deepEqual(week[1].slots, []);
  assert.equal(slotAt(H, OPEN, Date.UTC(2027, 0, 11, 13, 20), Date.UTC(2027, 0, 11, 13, 40))?.capacity, 1);
  assert.equal(slotAt(H, OPEN, Date.UTC(2027, 0, 11, 13, 10), Date.UTC(2027, 0, 11, 13, 30)), null, 'not a slot');
});

test('the week grid starts on the school’s first day of the week', () => {
  assert.equal(weekOf('2027-01-13', 1), '2027-01-11');
  assert.equal(weekOf('2027-01-13', 7), '2027-01-10');
  assert.equal(weekOf('2027-01-10', 7), '2027-01-10');
});

test('a slot’s state: mine, past, notice, horizon, full, open; and the rule a booking meets', () => {
  const now = Date.UTC(2027, 0, 11, 8);
  const h = { noticeHours: 2, horizonDays: 14 };
  const s = (hoursAhead: number) => ({ startsAt: now + hoursAhead * 3_600_000, capacity: 2 });
  assert.equal(slotState(s(5), h, 0, true, now), 'mine');
  assert.equal(slotState(s(-1), h, 0, false, now), 'past');
  assert.equal(slotState(s(1), h, 0, false, now), 'notice');
  assert.equal(slotState(s(24 * 15), h, 0, false, now), 'horizon');
  assert.equal(slotState(s(5), h, 2, false, now), 'full');
  assert.equal(slotState(s(5), h, 1, false, now), 'open');
  assert.equal(stateRule('open'), null);
  assert.equal(stateRule('notice'), 'too_soon');
  assert.equal(stateRule('mine'), 'clash');
  assert.equal(
    takenIn(
      [
        { startsAt: 0, endsAt: 10, taken: 2 },
        { startsAt: 10, endsAt: 20, taken: 1 },
      ],
      { startsAt: 0, endsAt: 10 },
    ),
    2,
  );
  assert.equal(clashes([{ startsAt: 0, endsAt: 10 }], { startsAt: 10, endsAt: 20 }), false);
  assert.equal(clashes([{ startsAt: 0, endsAt: 11 }], { startsAt: 10, endsAt: 20 }), true);
});
