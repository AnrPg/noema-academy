import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS, laterOnCalendar } from '../../../contracts/assignments.ts';
import { assignmentFrom, draftProblem, effectiveDue, effectiveItems, lateness, latePolicyProblem, phaseOf } from './assignment.ts';

const T0 = Date.UTC(2027, 0, 11, 9);
const draft = { id: 'as_test01', tenantId: 'tn_test01', classId: 'cl_test01', title: ' Set ', dueAt: T0 + 3 * DAY_MS, by: 't', at: T0 };

test('the factory makes a draft from a pack or a bank, items once each, to the whole class unless named', () => {
  const p = assignmentFrom.pack(draft, { packId: 'phys', chapter: 2, items: ['e1', 'e1', 'e2'] });
  assert.deepEqual(p.source, { kind: 'pack', packId: 'phys', chapter: 2, section: null, items: ['e1', 'e2'] });
  assert.equal(p.title, 'Set');
  assert.equal(p.status, 'draft');
  assert.equal(p.learners, null);
  assert.deepEqual(p.latePolicy, { kind: 'accept' });
  const b = assignmentFrom.bank({ ...draft, learners: ['a', 'a', 'b'] }, ['q1']);
  assert.deepEqual(b.learners, ['a', 'b']);
  assert.equal(assignmentFrom.bank({ ...draft, learners: [] }, ['q1']).learners, null);
  assert.equal(draftProblem(p, T0), null);
  assert.equal(draftProblem(p, T0 + 3 * DAY_MS), 'due_in_past');
  assert.equal(draftProblem(assignmentFrom.pack(draft, { packId: 'phys', section: 's1' }), T0), 'section_without_chapter');
});

test('a learner’s due time: an extension, else extra days; their items: the variant’s, else the class’s', () => {
  const a = assignmentFrom.bank(draft, ['q1', 'q2']);
  const v = {
    tenantId: 'tn_test01',
    classId: 'cl_test01',
    assignmentId: a.id,
    learnerId: 'l',
    items: ['q9'],
    extraDays: 2,
    setBy: 't',
    setAt: T0,
  };
  const x = {
    tenantId: 'tn_test01',
    classId: 'cl_test01',
    assignmentId: a.id,
    learnerId: 'l',
    dueAt: T0 + 10 * DAY_MS,
    grantedBy: 't',
    grantedAt: T0,
  };
  assert.equal(effectiveDue(a, null, null, 'Europe/Athens'), a.dueAt);
  assert.equal(effectiveDue(a, v, null, 'UTC'), a.dueAt + 2 * DAY_MS);
  assert.equal(effectiveDue(a, v, x, 'Europe/Athens'), x.dueAt);
  assert.deepEqual(effectiveItems(a, v), ['q9']);
  assert.deepEqual(effectiveItems(a, { ...v, items: null }), ['q1', 'q2']);
});

test('late policies (Strategy): accept, a penalty per started day up to a cap, closed', () => {
  const due = T0;
  assert.deepEqual(lateness({ kind: 'closed' }, due, due), { late: false, days: 0, accepted: true, penalty: 0 });
  assert.deepEqual(lateness({ kind: 'accept' }, due, due + 1), { late: true, days: 1, accepted: true, penalty: 0 });
  assert.deepEqual(lateness({ kind: 'penalty', perDay: 10, max: 25 }, due, due + DAY_MS + 1), {
    late: true,
    days: 2,
    accepted: true,
    penalty: 20,
  });
  assert.equal(lateness({ kind: 'penalty', perDay: 10, max: 25 }, due, due + 5 * DAY_MS).penalty, 25);
  assert.deepEqual(lateness({ kind: 'closed' }, due, due + 1), { late: true, days: 1, accepted: false, penalty: 0 });
  assert.equal(latePolicyProblem({ kind: 'penalty', perDay: 20, max: 10 }), 'penalty_range');
  assert.equal(latePolicyProblem({ kind: 'penalty', perDay: 10, max: 10 }), null);
  assert.equal(latePolicyProblem({ kind: 'closed' }), null);
});

test('phases (state machine): draft, open, late while taken, closed', () => {
  const a = assignmentFrom.bank(draft, ['q1']);
  assert.equal(phaseOf(a, a.dueAt, T0), 'draft');
  const p = { ...a, status: 'published' as const, publishedAt: T0 };
  assert.equal(phaseOf(p, p.dueAt, p.dueAt), 'open');
  assert.equal(phaseOf(p, p.dueAt, p.dueAt + 1), 'late');
  assert.equal(phaseOf({ ...p, latePolicy: { kind: 'closed' } }, p.dueAt, p.dueAt + 1), 'closed');
});

test('extra days keep the time of day on the tenant’s calendar, across a daylight-saving change (S2-21)', () => {
  // due Friday 26 March 2027 at 18:00 in Athens (EET, UTC+2); the clocks go forward on Sunday the 28th
  const fri = Date.UTC(2027, 2, 26, 16);
  const v = { tenantId: 't', classId: 'c', assignmentId: 'a', learnerId: 'l', items: null, extraDays: 3, setBy: 't', setAt: 0 };
  const a = { dueAt: fri } as Parameters<typeof effectiveDue>[0];
  const due = effectiveDue(a, v, null, 'Europe/Athens');
  assert.equal(due, Date.UTC(2027, 2, 29, 15), 'Monday at 18:00 EEST (UTC+3), not 19:00');
  assert.equal(due - fri, 3 * DAY_MS - 3_600_000);
  // and back in October: Friday 29th 18:00 EEST + 3 days is Monday 1 November 18:00 EET
  const oct = Date.UTC(2027, 9, 29, 15);
  assert.equal(effectiveDue({ ...a, dueAt: oct }, v, null, 'Europe/Athens'), Date.UTC(2027, 10, 1, 16));
  // a time the clock skips (03:30 on the 28th in Athens) is read with the offset before the jump: 04:30 EEST
  assert.equal(laterOnCalendar(Date.UTC(2027, 2, 27, 1, 30), 1, 'Europe/Athens'), Date.UTC(2027, 2, 28, 1, 30));
  // a time the clock passes twice (03:30 on 31 October) is its first passing, still in summer time
  assert.equal(laterOnCalendar(Date.UTC(2027, 9, 30, 0, 30), 1, 'Europe/Athens'), Date.UTC(2027, 9, 31, 0, 30));
  // seconds and milliseconds stay; New York's change (14 March 2027) too
  assert.equal(laterOnCalendar(Date.UTC(2027, 2, 13, 22, 59, 7, 123), 2, 'America/New_York'), Date.UTC(2027, 2, 15, 21, 59, 7, 123));
});
