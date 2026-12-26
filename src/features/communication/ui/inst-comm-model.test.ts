/** The pure parts of the screens of "comm" and "load" (docs/adr/082, 086, 088): views, filters, groups, weeks, windows, levels, load. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addDays,
  filterAnnouncements,
  flipLevel,
  groupConversations,
  groupOf,
  laterOk,
  levelsFromViews,
  mondayOf,
  NEW_WINDOW,
  oldestFirst,
  reaches,
  slotsIn,
  splitList,
  targetOf,
  targetValue,
  viewOf,
  windowDraft,
  windowInput,
  windowProblem,
} from './inst-comm-model.ts';
import { dayLimit, heat, hiddenGroup, meter, weekOf, daysFrom } from '../../assignments/ui/inst-load-model.ts';

test('a view: the default unless another one is asked', () => {
  assert.equal(viewOf(['a', 'b', 'c'], undefined), 'a');
  assert.equal(viewOf(['a', 'b', 'c'], 'c'), 'c');
  assert.equal(viewOf(['b', 'c'], 'x'), 'b');
});

test('announcements: filter, target, time ahead', () => {
  const list = [{ status: 'published' }, { status: 'scheduled' }, { status: 'cancelled' }, { status: 'failed' }];
  assert.equal(filterAnnouncements(list, 'all').length, 4);
  assert.equal(filterAnnouncements(list, 'published').length, 2);
  assert.equal(filterAnnouncements(list, 'scheduled').length, 1);
  assert.deepEqual(targetOf('class:cl_1'), { scope: 'class', classId: 'cl_1' });
  assert.deepEqual(targetOf('unit:ou_1'), { scope: 'unit', unitId: 'ou_1' });
  assert.deepEqual(targetOf('school'), { scope: 'school' });
  assert.equal(targetOf('class:'), null);
  assert.equal(targetValue({ scope: 'class', classId: 'cl_1' }), 'class:cl_1');
  const now = Date.UTC(2027, 1, 1, 9);
  assert.equal(laterOk(new Date(now + 30_000).toISOString(), now), false);
  assert.equal(laterOk(new Date(now + 120_000).toISOString(), now), true);
  assert.equal(laterOk('', now), false);
});

test('conversations grouped by the other side', () => {
  assert.equal(groupOf('minor', false), 'learners');
  assert.equal(groupOf('guardian', false), 'guardians');
  assert.equal(groupOf('minor', true), 'staff');
  const g = groupConversations([
    { rule: { code: 'staff' }, watching: false },
    { rule: { code: 'adult' }, watching: false },
    { rule: { code: 'guardian' }, watching: false },
  ]);
  assert.deepEqual(
    g.map(x => x.group),
    ['learners', 'guardians', 'staff'],
  );
  assert.deepEqual(
    oldestFirst([{ createdAt: '2027-01-02' }, { createdAt: '2027-01-01' }]).map(m => m.createdAt),
    ['2027-01-01', '2027-01-02'],
  );
});

test('weeks and office-hour windows', () => {
  assert.equal(mondayOf('2027-02-04'), '2027-02-01');
  assert.equal(mondayOf('2027-02-07'), '2027-02-01');
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(slotsIn({ start: '14:00', end: '15:00', slotMinutes: 15 }), 4);
  assert.equal(slotsIn({ start: '15:00', end: '14:00', slotMinutes: 15 }), 0);
  assert.equal(windowProblem({ ...NEW_WINDOW }), 'url');
  assert.equal(windowProblem({ ...NEW_WINDOW, url: 'https://meet.example.org/a' }), '');
  assert.equal(windowProblem({ ...NEW_WINDOW, place: 'room' }), 'room');
  assert.equal(windowProblem({ ...NEW_WINDOW, end: '14:10' }), 'empty');
  const w = windowInput({ ...NEW_WINDOW, url: ' https://x.org/a ' });
  assert.deepEqual(w.place, { kind: 'video', url: 'https://x.org/a' });
  assert.equal(windowDraft({ ...w, place: { kind: 'room', resourceId: 'rs_1' } }).resourceId, 'rs_1');
});

test('profile levels: nested audiences, a switch per part', () => {
  assert.equal(reaches('public', 'school'), true);
  assert.equal(reaches('school', 'families'), false);
  assert.equal(flipLevel('off', 'families', true), 'families');
  assert.equal(flipLevel('public', 'families', true), 'public');
  assert.equal(flipLevel('public', 'families', false), 'school');
  assert.equal(flipLevel('families', 'school', false), 'off');
  assert.equal(flipLevel('school', 'public', false), 'school');
  const l = levelsFromViews(['name', 'bio', 'email'], { school: { name: 'N', bio: 'x' }, families: { name: 'N' }, public: { name: 'N' } });
  assert.deepEqual(l, { name: 'public', bio: 'school', email: 'off' });
  assert.deepEqual(splitList('a, b\nc,,'), ['a', 'b', 'c']);
});

test('load: a class week, meters, heat, the small group', () => {
  const days = daysFrom('2027-02-01', 3);
  const rows = [
    {
      learnerId: 'a',
      limits: { minutesPerDay: 90 },
      days: [
        {
          day: '2027-02-02',
          minutes: 120,
          tests: 0,
          over: ['minutesPerDay'],
          items: [{ classId: 'c', kind: 'homework', assignmentId: 'x', minutes: 40 }],
        },
      ],
    },
    {
      learnerId: 'b',
      limits: { minutesPerDay: 60 },
      days: [
        { day: '2027-02-02', minutes: 40, tests: 1, over: [], items: [{ classId: 'c', kind: 'homework', assignmentId: 'x', minutes: 40 }] },
      ],
    },
  ];
  const w = weekOf(rows, days);
  assert.equal(w.length, 3);
  const d1 = w[1];
  assert.ok(d1);
  assert.equal(d1.minutes, 120);
  assert.equal(d1.tests, 1);
  assert.equal(d1.over, 1);
  assert.equal(d1.items.length, 1);
  assert.equal(w[0]?.minutes, 0);
  assert.equal(dayLimit(rows), 60);
  assert.equal(dayLimit([{ limits: {} }]), null);
  assert.equal(meter(45, 90, 0), 50);
  assert.equal(meter(200, 90, 0), 100);
  assert.equal(meter(30, null, 60), 50);
  assert.equal(heat(0, 20), 0);
  assert.equal(heat(1, 20), 1);
  assert.equal(heat(4, 20), 2);
  assert.equal(heat(10, 20), 3);
  assert.equal(hiddenGroup(4), true);
  assert.equal(hiddenGroup(5), false);
});
