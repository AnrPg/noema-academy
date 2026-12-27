import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_LIMITS, type LoadEntry, type UnitLoadLimits } from '../../../contracts/workload.ts';
import { conflicts, effectiveOf, estimateOk, limitsProblem, loadByLearner, lowest, oralNext, overOf, raises, weekOf } from './workload.ts';

const L = (o: Partial<typeof NO_LIMITS>) => ({ ...NO_LIMITS, ...o });
const TZ = 'Europe/Athens';
const CAL = { timeZone: TZ, weekStart: 1 } as const;
// Monday 11 January 2027, 18:00 in Athens
const MON = Date.UTC(2027, 0, 11, 16);
const H = 3_600_000;
const entry = (
  learnerId: string,
  dueAt: number,
  minutes: number | null,
  kind: 'homework' | 'test' = 'homework',
  id = `as_${String(dueAt)}`,
): LoadEntry => ({
  learnerId,
  assignmentId: id,
  classId: 'cl_x',
  dueAt,
  minutes,
  kind,
});

test('limits: at least one, whole numbers in range; estimates 1 to 600 minutes', () => {
  assert.equal(limitsProblem(NO_LIMITS), 'limit_empty');
  assert.equal(limitsProblem(L({ minutesPerDay: 90 })), null);
  assert.equal(limitsProblem(L({ minutesPerDay: 1441 })), 'limit_range');
  assert.equal(limitsProblem(L({ testsPerDay: 1.5 })), 'limit_range');
  assert.equal(limitsProblem(L({ testsPerWeek: 0 })), null, 'no tests at all is a limit');
  assert.ok(estimateOk(null) && estimateOk(1) && estimateOk(600));
  assert.ok(!estimateOk(0) && !estimateOk(601) && !estimateOk(2.5));
});

test('a unit only lowers: never above a limit higher up, nor its own above the school’s on the same unit', () => {
  const year = L({ minutesPerDay: 90, testsPerWeek: 3 });
  assert.deepEqual(raises(L({ minutesPerDay: 60 }), 'unit', [year], null), []);
  assert.deepEqual(raises(L({ minutesPerDay: 120, testsPerWeek: 3 }), 'unit', [year], null), ['minutesPerDay']);
  // a measure nobody above set may be set freely
  assert.deepEqual(raises(L({ testsPerDay: 5 }), 'unit', [year], null), []);
  // the school's own limits on the same unit bind the unit's own
  assert.deepEqual(raises(L({ testsPerWeek: 4 }), 'unit', [], year), ['testsPerWeek']);
  // and a school's default below a stricter section above it raises too
  assert.deepEqual(raises(L({ minutesPerDay: 100 }), 'school', [year], null), ['minutesPerDay']);
  assert.deepEqual(lowest([year, L({ minutesPerDay: 60, testsPerDay: 1 })]), L({ minutesPerDay: 60, testsPerDay: 1, testsPerWeek: 3 }));
});

test('what holds in a unit: the lowest on it and above, with where it comes from', () => {
  const row = (unitId: string, scope: 'school' | 'unit', l: Partial<typeof NO_LIMITS>): UnitLoadLimits => ({
    tenantId: 'tn_x',
    unitId,
    scope,
    limits: L(l),
    setBy: 'o',
    setAt: 0,
  });
  const rows = [
    row('ou_year', 'school', { minutesPerDay: 90, testsPerWeek: 3 }),
    row('ou_class', 'unit', { minutesPerDay: 60 }),
    row('ou_other', 'unit', { minutesPerDay: 10 }),
  ];
  const e = effectiveOf(rows, [
    { unitId: 'ou_class', depth: 0 },
    { unitId: 'ou_year', depth: 1 },
  ]);
  assert.deepEqual(e.limits, L({ minutesPerDay: 60, testsPerWeek: 3 }));
  assert.deepEqual(e.from, { minutesPerDay: { unitId: 'ou_class', scope: 'unit' }, testsPerWeek: { unitId: 'ou_year', scope: 'school' } });
});

test('load: by the learner’s due day in the tenant’s zone, a week from the tenant’s first day (S2-21)', () => {
  assert.equal(weekOf('2027-01-17', 1), '2027-01-11');
  assert.equal(weekOf('2027-01-11', 1), '2027-01-11');
  // a tenant whose week starts on Sunday: Sunday the 17th starts a week, Saturday the 16th ends the one before
  assert.equal(weekOf('2027-01-17', 7), '2027-01-17');
  assert.equal(weekOf('2027-01-16', 7), '2027-01-10');
  assert.equal(weekOf('2027-01-11', 7), '2027-01-10');
  // 23:30 UTC on Sunday is already Monday in Athens
  const load = loadByLearner(
    [entry('l', MON, 30), entry('l', MON + H, null, 'test'), entry('l', Date.UTC(2027, 0, 10, 23, 30), 20), entry('m', MON, 50)],
    CAL,
  );
  const day = load.get('l')?.days.get('2027-01-11');
  assert.deepEqual([day?.minutes, day?.tests, day?.unestimated], [50, 1, 1]);
  assert.equal(load.get('l')?.weeks.get('2027-01-11')?.minutes, 50);
  assert.deepEqual(overOf({ minutes: 50, tests: 1 }, { minutes: 50, tests: 1 }, L({ minutesPerDay: 40, testsPerWeek: 1 })), [
    'minutesPerDay',
  ]);
  // Sunday's work (the 17th, 18:00 in Athens) is in the next week for a tenant whose week starts on Sunday, not in Monday's
  const SUN = MON + 6 * 24 * H;
  const monday = loadByLearner([entry('l', MON, 30), entry('l', SUN, 40)], CAL).get('l');
  const sunday = loadByLearner([entry('l', MON, 30), entry('l', SUN, 40)], { timeZone: TZ, weekStart: 7 }).get('l');
  assert.deepEqual([...(monday?.weeks.keys() ?? [])], ['2027-01-11']);
  assert.equal(monday?.weeks.get('2027-01-11')?.minutes, 70);
  assert.deepEqual([...(sunday?.weeks.keys() ?? [])], ['2027-01-10', '2027-01-17']);
  assert.deepEqual([sunday?.weeks.get('2027-01-10')?.minutes, sunday?.weeks.get('2027-01-17')?.minutes], [30, 40]);
  const weekly = L({ minutesPerWeek: 70 });
  const add = { minutes: 25, kind: 'homework' as const };
  const sundayLearner = [{ learnerId: 'l', dueAt: SUN + H, limits: weekly }];
  assert.equal(conflicts(add, sundayLearner, loadByLearner([entry('l', MON, 30), entry('l', SUN, 40)], CAL), CAL).length, 1);
  assert.equal(
    conflicts(add, sundayLearner, loadByLearner([entry('l', MON, 30), entry('l', SUN, 40)], { timeZone: TZ, weekStart: 7 }), {
      timeZone: TZ,
      weekStart: 7,
    }).length,
    0,
    'on a Sunday-first calendar Sunday’s 40 + 25 stay within the new week’s 70',
  );
});

test('a check: only what the new work adds to is a conflict, per learner, day and week', () => {
  const load = loadByLearner([entry('l', MON, 60), entry('l', MON + 24 * H, 0, 'test'), entry('m', MON, 10)], CAL);
  const lim = L({ minutesPerDay: 90, minutesPerWeek: 300, testsPerWeek: 1 });
  const learners = [
    { learnerId: 'l', dueAt: MON + H, limits: lim },
    { learnerId: 'm', dueAt: MON + H, limits: lim },
  ];
  assert.deepEqual(
    conflicts({ minutes: 40, kind: 'homework' }, learners, load, CAL).map(c => [c.learnerId, c.day, c.measure, c.value, c.limit]),
    [['l', '2027-01-11', 'minutesPerDay', 100, 90]],
  );
  // a test with no minutes: only the tests of the week, never the minutes l was already near
  assert.deepEqual(
    conflicts({ minutes: null, kind: 'test' }, learners, load, CAL).map(c => [c.learnerId, c.measure, c.value]),
    [['l', 'testsPerWeek', 2]],
  );
  assert.deepEqual(conflicts({ minutes: 20, kind: 'homework' }, learners, load, CAL), []);
});

test('an oral check: flagged → scheduled (moved) → done, or cancelled while open', () => {
  assert.equal(oralNext('flagged', 'schedule'), 'scheduled');
  assert.equal(oralNext('scheduled', 'schedule'), 'scheduled');
  assert.equal(oralNext('flagged', 'record'), null, 'notes come after a talk');
  assert.equal(oralNext('scheduled', 'record'), 'done');
  assert.equal(oralNext('scheduled', 'cancel'), 'cancelled');
  assert.equal(oralNext('done', 'cancel'), null);
  assert.equal(oralNext('cancelled', 'schedule'), null);
});
