/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slotsClash, type Course, type CourseSection } from '../../../contracts/programmes.ts';
import { capacityOf, cleanWindow, dropProblem, eligibility, type RegistrationFacts } from './registration.ts';
import { checkPrerequisites, checkProgramme, courseEctsProblem } from './catalogue.ts';

const course = (id: string, code: string, over: Partial<Course> = {}): Course => ({
  id,
  tenantId: 'tn_x',
  code,
  title: code,
  ects: 6,
  prerequisites: [],
  unitId: null,
  components: [],
  status: 'active',
  updatedBy: 's',
  updatedAt: 0,
  revision: 1,
  ...over,
});
const section: CourseSection = {
  tenantId: 'tn_x',
  classId: 'cl_1',
  courseId: 'co_2',
  intakeId: 'in_1',
  termId: 'pe_t1',
  offeredBy: 's',
  offeredAt: 0,
  revision: 1,
};
const base = (over: Partial<RegistrationFacts> = {}): RegistrationFacts => {
  const c1 = course('co_1', 'PHY101');
  const c2 = course('co_2', 'PHY201', { prerequisites: ['co_1'] });
  return {
    today: '2026-12-10',
    window: { opens: '2026-12-01', closes: '2026-12-20', dropUntil: '2027-01-15' },
    section,
    course: c2,
    courses: new Map([
      [c1.id, c1],
      [c2.id, c2],
    ]),
    completed: new Set(['co_1']),
    running: [],
    termLimit: 30,
    seats: { places: 10, taken: 3, waiting: 0 },
    policy: 'waitlist',
    overbookPercent: 10,
    waiting: false,
    ...over,
  };
};
const rules = (f: RegistrationFacts) => eligibility(f).reasons.map(r => r.rule);

test('registration inside the window, with the prerequisites done and a free seat, enrols', () => {
  const e = eligibility(base());
  assert.equal(e.outcome, 'enrol');
  assert.equal(e.free, 7);
  assert.equal(e.termEcts, 6);
});

test('the window: unset, not open yet, closed; the days are both included', () => {
  assert.deepEqual(rules(base({ window: null })), ['window_unset']);
  assert.deepEqual(rules(base({ today: '2026-11-30' })), ['window_not_open']);
  assert.deepEqual(rules(base({ today: '2026-12-21' })), ['window_closed']);
  assert.equal(eligibility(base({ today: '2026-12-01' })).outcome, 'enrol');
  assert.equal(eligibility(base({ today: '2026-12-20' })).outcome, 'enrol');
});

test('prerequisites, completion, twice, retired, not a section, the ECTS of a term', () => {
  const [r] = eligibility(base({ completed: new Set() })).reasons;
  assert.ok(r);
  assert.equal(r.rule, 'prerequisite_missing');
  assert.equal(r.params['courses'], 'PHY101');
  assert.deepEqual(rules(base({ completed: new Set(['co_1', 'co_2']) })), ['already_completed']);
  assert.deepEqual(rules(base({ running: [{ courseId: 'co_2', classId: 'cl_9', termId: 'pe_t1', ects: 6 }] })), ['already_registered']);
  assert.deepEqual(rules(base({ waiting: true })), ['already_registered']);
  assert.deepEqual(rules(base({ course: course('co_2', 'PHY201', { status: 'retired' }) })), ['course_retired']);
  assert.deepEqual(rules(base({ section: null })), ['not_a_section']);
  const one = { courseId: 'co_5', classId: 'cl_5', termId: 'pe_t1', ects: 25 };
  const busy = [one];
  assert.deepEqual(rules(base({ running: busy })), ['ects_over_limit']);
  assert.deepEqual(rules(base({ running: busy, termLimit: 31 })), [], 'up to the limit itself');
  assert.deepEqual(rules(base({ running: [{ ...one, termId: 'pe_t2' }] })), [], 'another term counts apart');
});

test('the seats: the waitlist, a hard limit, overbooking by a share of the places', () => {
  const full = { places: 10, taken: 10, waiting: 0 };
  assert.equal(eligibility(base({ seats: full })).outcome, 'waitlist');
  assert.deepEqual(rules(base({ seats: full, policy: 'hard' })), ['section_full']);
  assert.equal(eligibility(base({ seats: full, policy: 'overbook_percent' })).outcome, 'enrol');
  assert.equal(capacityOf(10, 'overbook_percent', 10), 11);
  assert.equal(capacityOf(10, 'overbook_percent', 500), 20, 'at most double');
  assert.equal(capacityOf(10, 'hard', 50), 10);
  assert.deepEqual(rules(base({ seats: full, window: null })), ['window_unset'], 'a refusal for a rule comes before the seats');
  // phase-5 review S1-08: a seat freed while others wait is theirs, in line: a newcomer waits behind them
  const freed = { places: 10, taken: 9, waiting: 1 };
  assert.equal(eligibility(base({ seats: freed })).outcome, 'waitlist');
  assert.equal(eligibility(base({ seats: freed })).free, 0);
  assert.deepEqual(rules(base({ seats: freed, policy: 'hard' })), ['section_full']);
  assert.equal(eligibility(base({ seats: { places: 10, taken: 8, waiting: 1 } })).outcome, 'enrol', 'a seat nobody waits for is free');
});

test('dropping: until dropUntil (else the close), and only a running registration', () => {
  const w = { opens: '2026-12-01', closes: '2026-12-20', dropUntil: '2027-01-15' };
  assert.equal(dropProblem('2027-01-15', w, true), null);
  assert.equal(dropProblem('2027-01-16', w, true)?.rule, 'drop_closed');
  assert.equal(dropProblem('2026-12-21', { opens: w.opens, closes: w.closes }, true)?.rule, 'drop_closed');
  assert.equal(dropProblem('2026-12-10', null, true)?.rule, 'drop_closed');
  assert.equal(dropProblem('2026-12-10', w, false)?.rule, 'not_registered');
});

test('a window as a setting holds it: days in order, nothing else', () => {
  assert.deepEqual(cleanWindow({ opens: '2026-12-01', closes: '2026-12-20' }), { opens: '2026-12-01', closes: '2026-12-20' });
  assert.equal(cleanWindow(null), null);
  assert.equal(cleanWindow({ opens: '2026-12-21', closes: '2026-12-20' }), 'invalid');
  assert.equal(cleanWindow({ opens: '2026-02-30', closes: '2026-12-20' }), 'invalid');
  assert.equal(cleanWindow({ opens: '2026-12-01', closes: '2026-12-20', extra: 1 }), 'invalid');
  assert.equal(cleanWindow({ opens: '2026-12-01', closes: '2026-12-20', dropUntil: '2026-11-01' }), 'invalid');
});

test('the catalogue: ECTS in halves, prerequisites known and without a circle, a programme’s courses once', () => {
  assert.equal(courseEctsProblem(7.5), null);
  assert.equal(courseEctsProblem(7.3)?.ok, false);
  assert.equal(courseEctsProblem(0)?.ok, false);
  const cat = new Map([
    ['co_1', course('co_1', 'A')],
    ['co_2', course('co_2', 'B', { prerequisites: ['co_1'] })],
  ]);
  assert.equal(checkPrerequisites('co_1', ['co_2'], cat).ok, false, 'A needs B needs A');
  const self = checkPrerequisites('co_1', ['co_1'], cat);
  assert.equal(!self.ok && self.rule, 'prerequisite_self');
  const unknown = checkPrerequisites('co_3', ['co_9'], cat);
  assert.equal(!unknown.ok && unknown.rule, 'course_unknown');
  assert.deepEqual(checkPrerequisites('co_3', ['co_2'], cat), { ok: true, value: ['co_2'] });
  const twice = checkProgramme(
    {
      ects: 180,
      maxTermEcts: 30,
      courses: [
        { courseId: 'co_1', kind: 'compulsory' },
        { courseId: 'co_1', kind: 'elective' },
      ],
    },
    cat,
  );
  assert.equal(!twice.ok && twice.rule, 'course_twice');
  assert.equal(checkProgramme({ ects: 180, maxTermEcts: 120, courses: [] }, cat).ok, false);
  assert.equal(checkProgramme({ ects: 180, maxTermEcts: 30, courses: [{ courseId: 'co_2', kind: 'compulsory' }] }, cat).ok, true);
});

test('two weekly timetables clash only on one weekday at overlapping times (review 2 S2-R2-18)', () => {
  const mon9 = [{ weekday: 1, starts: '09:00', ends: '10:30' }];
  assert.equal(slotsClash(mon9, [{ weekday: 1, starts: '10:00', ends: '11:00' }]), true);
  assert.equal(slotsClash(mon9, [{ weekday: 1, starts: '10:30', ends: '12:00' }]), false, 'one ends as the other starts');
  assert.equal(slotsClash(mon9, [{ weekday: 2, starts: '09:00', ends: '10:30' }]), false, 'another day');
  assert.equal(
    slotsClash([{ weekday: 3, starts: '9:00', ends: '10:00' }], [{ weekday: 3, starts: '09:30', ends: '11:00' }]),
    true,
    'an hour without its zero',
  );
  assert.equal(slotsClash([], mon9), false);
});
