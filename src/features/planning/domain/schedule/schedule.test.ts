import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, dayAt, instantOf, isDay, offsetAt, wallOf, weekdayOf } from './time.ts';
import { dateSteps, icsOf, isOpen, opensAtOf, plannedMeetings, spreadSteps, syllabusSteps, timetableProblem } from './schedule.ts';
import type { ContentRelease } from '../../../../contracts/schedule.ts';

const ATH = 'Europe/Athens';

test('a day and a time of a zone: its instant, both ways, in winter and summer', () => {
  assert.equal(instantOf('2027-01-11', '08:00', ATH), Date.UTC(2027, 0, 11, 6), 'EET is UTC+2');
  assert.equal(instantOf('2027-06-11', '08:00', ATH), Date.UTC(2027, 5, 11, 5), 'EEST is UTC+3');
  assert.equal(instantOf('2027-06-11', '08:00', 'America/New_York'), Date.UTC(2027, 5, 11, 12));
  assert.equal(
    instantOf('2027-01-11', '00:00', 'Pacific/Auckland'),
    Date.UTC(2027, 0, 10, 11),
    'NZDT: the day begins the day before in UTC',
  );
  assert.deepEqual(wallOf(Date.UTC(2027, 0, 10, 23), ATH), { day: '2027-01-11', minutes: 60 });
  assert.equal(dayAt(Date.UTC(2027, 0, 10, 22, 30), ATH), '2027-01-11', "after midnight in Athens it is the next day, whatever UTC's date");
  assert.equal(offsetAt(Date.UTC(2027, 6, 1), ATH), 3 * 3_600_000);
});

test('DST: a skipped time opens when the clock jumps over it; a repeated time opens the first time', () => {
  // 2027-03-28 03:00 EET → 04:00 EEST: 03:30 never happens; it stands for 04:30 EEST
  const gap = instantOf('2027-03-28', '03:30', ATH);
  assert.equal(gap, Date.UTC(2027, 2, 28, 1, 30));
  assert.deepEqual(wallOf(gap, ATH), { day: '2027-03-28', minutes: 4 * 60 + 30 });
  // 2027-10-31 04:00 EEST → 03:00 EET: 03:30 happens twice; the first (EEST, 00:30 UTC)
  assert.equal(instantOf('2027-10-31', '03:30', ATH), Date.UTC(2027, 9, 31, 0, 30));
  // the hours around stay plain
  assert.equal(instantOf('2027-03-28', '02:59', ATH), Date.UTC(2027, 2, 28, 0, 59));
  assert.equal(instantOf('2027-03-28', '04:00', ATH), Date.UTC(2027, 2, 28, 1, 0));
  assert.equal(instantOf('2027-10-31', '04:00', ATH), Date.UTC(2027, 9, 31, 2, 0));
  // New York: 2027-03-14 02:30 skipped → 03:30 EDT
  assert.equal(instantOf('2027-03-14', '02:30', 'America/New_York'), Date.UTC(2027, 2, 14, 7, 30));
});

test('days: real ones, arithmetic on the calendar alone (no 23- or 25-hour day skips one)', () => {
  assert.equal(isDay('2027-02-29'), false);
  assert.equal(isDay('2028-02-29'), true);
  assert.equal(addDays('2027-03-27', 2), '2027-03-29');
  assert.equal(addDays('2027-10-30', 2), '2027-11-01');
  assert.equal(weekdayOf('2027-01-11'), 1);
  assert.equal(weekdayOf('2027-01-17'), 7);
});

test('a syllabus: steps in order, once, days kept; dated by hand; spread over lessons', () => {
  assert.equal(syllabusSteps([]), null);
  assert.equal(
    syllabusSteps([
      { id: 'a', title: 'A' },
      { id: 'a', title: 'B' },
    ]),
    null,
    'twice',
  );
  assert.equal(syllabusSteps([{ id: 'a', title: '  ' }]), null, 'no title');
  const before = [{ stepId: 'b', title: 'B', on: '2027-01-12' }];
  const steps = syllabusSteps(
    [
      { id: 'a', title: ' Fractions  one ' },
      { id: 'b', title: 'B' },
      { id: 'c', title: 'C' },
    ],
    before,
  );
  assert.ok(steps);
  assert.deepEqual(steps, [
    { stepId: 'a', title: 'Fractions one', on: null },
    { stepId: 'b', title: 'B', on: '2027-01-12' },
    { stepId: 'c', title: 'C', on: null },
  ]);
  assert.deepEqual(dateSteps(steps, [{ stepId: 'z', on: null }]), { rule: 'step_unknown', stepId: 'z' });
  assert.deepEqual(dateSteps(steps, [{ stepId: 'a', on: '2027-02-30' }]), { rule: 'release_time', stepId: 'a' });
  const dated = dateSteps(steps, [
    { stepId: 'a', on: '2027-01-11' },
    { stepId: 'b', on: null },
  ]);
  assert.ok('steps' in dated);
  assert.deepEqual(
    dated.steps.map(s => s.on),
    ['2027-01-11', null, null],
  );
  const spread = spreadSteps(steps, ['2027-01-11', '2027-01-14'], 1);
  assert.ok('steps' in spread);
  assert.deepEqual(
    spread.steps.map(s => s.on),
    ['2027-01-11', '2027-01-14', null],
  );
  assert.equal(spread.dated, 2);
  assert.equal(spread.left, 1);
  const two = spreadSteps(steps, ['2027-01-11', '2027-01-14'], 2, 'b');
  assert.ok('steps' in two);
  assert.deepEqual(
    two.steps.map(s => s.on),
    [null, '2027-01-11', '2027-01-11'],
    'the steps before the start keep theirs',
  );
  assert.deepEqual(spreadSteps(steps, [], 1), { rule: 'no_days' });
  assert.deepEqual(spreadSteps(steps, ['2027-01-11'], 1, 'q'), { rule: 'step_unknown', stepId: 'q' });
});

test('releases: a step opens when its own release and its Roadmap’s have both passed, exactly at the instant', () => {
  const r = (stepId: string | null, opensAt: number): ContentRelease => ({
    tenantId: 't',
    classId: 'c',
    roadmapId: 'r',
    stepId,
    on: '2027-01-11',
    at: '08:00',
    timeZone: ATH,
    opensAt,
    scheduledBy: 'p',
    scheduledAt: 0,
  });
  const list = [r(null, 100), r('a', 50), r('b', 200)];
  assert.equal(opensAtOf(list, 'r', null), 100);
  assert.equal(opensAtOf(list, 'r', 'a'), 100, 'the Roadmap holds it back longer');
  assert.equal(opensAtOf(list, 'r', 'b'), 200);
  assert.equal(opensAtOf(list, 'r', 'c'), 100);
  assert.equal(opensAtOf(list, 'other', 'c'), null);
  assert.equal(isOpen(100, 99), false);
  assert.equal(isOpen(100, 100), true, 'from the instant on');
  assert.equal(isOpen(null, 0), true);
});

test('a timetable: its slots checked; its lessons on school days only, at the same wall-clock time across DST', () => {
  const sd = [1, 2, 3, 4, 5];
  assert.deepEqual(timetableProblem('2027-01-11', '2027-01-10', [], sd), { rule: 'timetable_dates' });
  assert.deepEqual(timetableProblem('2027-01-11', '2028-03-01', [], sd), { rule: 'timetable_dates' });
  assert.deepEqual(timetableProblem('2027-01-11', '2027-06-01', [{ weekday: 1, starts: '09:00', ends: '08:00' }], sd), {
    rule: 'slot_times',
    index: 0,
  });
  assert.deepEqual(timetableProblem('2027-01-11', '2027-06-01', [{ weekday: 6, starts: '09:00', ends: '10:00' }], sd), {
    rule: 'not_school_day',
    index: 0,
  });
  assert.deepEqual(
    timetableProblem(
      '2027-01-11',
      '2027-06-01',
      [
        { weekday: 1, starts: '09:00', ends: '10:00' },
        { weekday: 1, starts: '09:30', ends: '10:30' },
      ],
      sd,
    ),
    { rule: 'slot_overlap', index: 0 },
  );
  assert.equal(
    timetableProblem(
      '2027-01-11',
      '2027-06-01',
      [
        { weekday: 1, starts: '09:00', ends: '10:00' },
        { weekday: 1, starts: '10:00', ends: '10:45' },
      ],
      sd,
    ),
    null,
  );
  // Mondays from 2027-03-22 to 2027-04-05: 03-29 is after the change to summer time; 04-05 is a holiday here
  const lessons = plannedMeetings(
    '2027-03-22',
    '2027-04-05',
    [{ weekday: 1, starts: '08:00', ends: '08:45', id: 's' }],
    ATH,
    d => d !== '2027-04-05',
    0,
  );
  assert.deepEqual(
    lessons.map(l => l.day),
    ['2027-03-22', '2027-03-29'],
  );
  assert.equal(lessons[0]?.startsAt, Date.UTC(2027, 2, 22, 6));
  assert.equal(lessons[1]?.startsAt, Date.UTC(2027, 2, 29, 5), '08:00 stays 08:00: an hour earlier in UTC');
  assert.equal(
    plannedMeetings('2027-03-22', '2027-04-05', [{ weekday: 1, starts: '08:00', ends: '08:45' }], ATH, () => true, Date.UTC(2027, 2, 23))
      .length,
    2,
    'not before now',
  );
});

test('an iCalendar file: CRLF lines, UTC times, escaped text, folded at 75 octets', () => {
  const ics = icsOf(
    [
      {
        uid: 'mt_1@noema-academy',
        startsAt: Date.UTC(2027, 0, 11, 6),
        endsAt: Date.UTC(2027, 0, 11, 6, 45),
        summary: 'Μαθηματικά, 2Β; '.repeat(6),
        location: 'Room 12',
      },
    ],
    Date.UTC(2027, 0, 1),
    'Noema',
  );
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('DTSTART:20270111T060000Z\r\n'));
  assert.ok(ics.includes('DTEND:20270111T064500Z\r\n'));
  assert.ok(ics.includes('Μαθηματικά\\, 2Β\\;'));
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, 'folded: ' + line);
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('SUMMARY:' + 'Μαθηματικά\\, 2Β\\; '.repeat(6)));
});
