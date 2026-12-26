import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueInTerm, moveDue, termOfDues } from './dates.ts';
import { assignmentBodyOf, assignmentSourceProblem, planSourceProblem, reachOf, stepProblem } from './library.ts';
import type { Assignment } from '../../../../contracts/assignments.ts';

const TZ = 'Europe/Athens';
const at = (day: string, hhmm: string): number => Date.parse(`${day}T${hhmm}:00+02:00`);
const spring = { startsOn: '2027-02-01', endsOn: '2027-06-15' };
const autumn = { id: 'cp_autumn1', kind: 'term' as const, startsOn: '2027-09-13', endsOn: '2027-12-22' };
const xmas = { id: 'cp_holiday', kind: 'holiday' as const, startsOn: '2027-12-20', endsOn: '2027-12-31' };
const WEEK = [1, 2, 3, 4, 5];

test('a due time is a day of its term and a minute of that day, in the tenant’s time zone', () => {
  assert.deepEqual(dueInTerm(at('2027-02-10', '18:30'), TZ, spring), { day: 9, minute: 18 * 60 + 30 });
  // 23:30 in Athens is already the next day in Athens even though it is 21:30 UTC
  assert.deepEqual(dueInTerm(at('2027-02-01', '23:30'), TZ, spring), { day: 0, minute: 23 * 60 + 30 });
});

test('the term of a course: the one holding its first due day', () => {
  const terms = [
    { id: 'a', kind: 'term' as const, startsOn: '2026-09-14', endsOn: '2027-01-29' },
    { id: 'b', kind: 'term' as const, ...spring },
  ];
  assert.equal(termOfDues([at('2027-03-01', '10:00'), at('2027-02-15', '10:00')], terms, TZ)?.id, 'b');
  assert.equal(termOfDues([at('2027-07-01', '10:00')], terms, TZ), null);
});

test('moving a due time: same day of the new term, the next school day, the term’s last school day past its end', () => {
  // day 9 of autumn is 2027-09-22, a Wednesday
  const m = moveDue({ day: 9, minute: 18 * 60 + 30 }, autumn, [autumn, xmas], WEEK, TZ);
  assert.equal(m.day, '2027-09-22');
  assert.equal(m.adjusted, undefined);
  assert.equal(new Date(m.at).toISOString(), '2027-09-22T15:30:00.000Z', 'summer time in Athens: UTC+3');
  // day 5 is a Saturday: the Monday after
  const sat = moveDue({ day: 5, minute: 600 }, autumn, [autumn, xmas], WEEK, TZ);
  assert.deepEqual([sat.day, sat.adjusted], ['2027-09-20', 'not_school_day']);
  // past the end (the last days are a holiday): the last school day before it
  const late = moveDue({ day: 200, minute: 600 }, autumn, [autumn, xmas], WEEK, TZ);
  assert.deepEqual([late.day, late.adjusted], ['2027-12-17', 'after_term']);
  const early = moveDue({ day: -3, minute: 600 }, autumn, [autumn], WEEK, TZ);
  assert.deepEqual([early.day, early.adjusted], ['2027-09-13', 'before_term']);
});

test('nothing of the learners goes into an assignment’s body', () => {
  const a: Assignment = {
    id: 'as_abcdef1',
    tenantId: 'tn_abcdef',
    classId: 'cl_abcdef',
    title: 'Worksheet',
    instructions: '',
    source: { kind: 'bank', items: ['q1'] },
    learners: ['learner-1', 'learner-2'],
    dueAt: 0,
    latePolicy: { kind: 'accept' },
    points: 10,
    status: 'published',
    createdBy: 't',
    createdAt: 0,
    publishedAt: 1,
    aiDraft: null,
    estimatedMinutes: null,
    workKind: 'homework',
  };
  const body = assignmentBodyOf(a, null, { day: 1, minute: 0 });
  assert.ok(!JSON.stringify(body).includes('learner-'));
  assert.ok(!('learners' in body) && !('classId' in body) && !('createdBy' in body));
});

test('a plan source: not discarded, not Claude’s unpublished draft, not a reteaching lesson', () => {
  const p = { aiRef: null, aiRejected: false, status: 'draft' as const, reteachId: null };
  assert.equal(planSourceProblem(p), null);
  assert.equal(planSourceProblem({ ...p, status: 'discarded' }), 'source_discarded');
  assert.equal(planSourceProblem({ ...p, aiRef: 'plan:lp_x' }), 'source_ai_draft');
  assert.equal(planSourceProblem({ ...p, aiRef: 'plan:lp_x', status: 'published' }), null);
  assert.equal(planSourceProblem({ ...p, reteachId: 'rt_1' }), 'source_reteach');
});

test('the workflow’s steps and four eyes', () => {
  const draft = { status: 'draft' as const, madeBy: 't' };
  assert.equal(stepProblem(draft, 'submit', 't', false), null);
  assert.equal(stepProblem(draft, 'submit', 'u', true), 'not_maker');
  const sent = { status: 'submitted' as const, madeBy: 't' };
  assert.equal(stepProblem(sent, 'approve', 't', true), 'own_submission');
  assert.equal(stepProblem(sent, 'approve', 'h', false), 'not_allowed');
  assert.equal(stepProblem(sent, 'approve', 'h', true), null);
  assert.equal(stepProblem(sent, 'reject', 'h', true, ' '), 'note_required');
  assert.equal(stepProblem(sent, 'publish', 'h', true), 'not_approved');
  const approved = { status: 'approved' as const, madeBy: 't' };
  assert.equal(stepProblem(approved, 'publish', 't', false), null);
  assert.equal(stepProblem(approved, 'publish', 'u', false), 'not_allowed');
  assert.deepEqual(reachOf([{ unitId: 'c' }, { unitId: 'b' }, { unitId: 'a' }]), ['c', 'b', 'a', null]);
});

test('an assignment source: an agent’s draft only once a person approved it', () => {
  assert.equal(assignmentSourceProblem({ aiDraft: null }), null);
  assert.equal(assignmentSourceProblem({ aiDraft: { ref: 'assignment:as_x', approvedBy: null, approvedAt: null } }), 'source_ai_draft');
  assert.equal(assignmentSourceProblem({ aiDraft: { ref: 'assignment:as_x', approvedBy: 't', approvedAt: 1 } }), null);
});
