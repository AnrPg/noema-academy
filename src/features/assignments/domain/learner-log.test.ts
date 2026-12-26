import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Assignment } from '../../../contracts/assignments.ts';
import type { Grade } from '../../../contracts/feedback.ts';
import type { ShareContract } from '../../../contracts/share.ts';
import { gradeLogEvent, stampOf } from './learner-log.ts';

const T = Date.UTC(2027, 1, 2, 10);
const a: Assignment = {
  id: 'as_lesson01',
  tenantId: 'tn_school01',
  classId: 'cl_class001',
  title: 'Practice',
  instructions: '',
  source: { kind: 'pack', packId: 'phys-mechanics', chapter: 3, section: null, items: [] },
  learners: null,
  dueAt: T + 86_400_000,
  latePolicy: { kind: 'accept' },
  points: 10,
  status: 'published',
  createdBy: 't',
  createdAt: T - 86_400_000,
  publishedAt: T - 86_400_000,
  aiDraft: null,
  estimatedMinutes: null,
  workKind: 'homework',
};
const g: Grade = {
  id: 'gr_one00001',
  tenantId: a.tenantId,
  classId: a.classId,
  assignmentId: a.id,
  submissionId: 'su_one00001',
  learnerId: 'l',
  choices: [],
  comment: '',
  points: 3,
  maxPoints: 8,
  penalty: 0,
  final: 3,
  gradedBy: 't',
  gradedAt: T,
  version: 1,
};
const c: ShareContract = {
  id: 'sc_one00001',
  tenantId: a.tenantId,
  enrolmentId: 'en_one00001',
  personId: 'l',
  classId: a.classId,
  subjects: ['phys'],
  types: ['tutor.exercise_graded'],
  detail: 'raw',
  from: T - 86_400_000,
  until: null,
  status: 'accepted',
  proposedBy: 't',
  proposedAt: T - 86_400_000,
  acceptedAt: T - 86_400_000,
  endedBy: null,
  endedAt: null,
};

test('a grade enters the learner’s log only as their accepted contract allows', () => {
  assert.deepEqual(gradeLogEvent(a, g, 'l', [c]), {
    type: 'tutor.exercise_graded',
    id: 'assign-gr_one00001',
    subject: 'phys-mechanics',
    item: 'assign:as_lesson01',
    hlc: stampOf(T),
    data: { ok: false, score: 0.375 },
  });
  assert.equal(gradeLogEvent(a, { ...g, final: 4 }, 'l', [c])?.data.ok, true, 'half the points counts as right');
  assert.equal(gradeLogEvent(a, g, 'l', []), null, 'no contract');
  assert.equal(gradeLogEvent(a, g, 'l', [{ ...c, status: 'proposed' }]), null, 'not accepted');
  assert.equal(gradeLogEvent(a, g, 'l', [{ ...c, types: ['answer.given'] }]), null, 'another kind of event');
  assert.equal(gradeLogEvent(a, g, 'l', [{ ...c, subjects: ['chem'] }]), null, 'another subject');
  assert.equal(gradeLogEvent(a, g, 'l', [{ ...c, classId: 'cl_other001' }]), null, 'another class');
  assert.equal(gradeLogEvent(a, g, 'm', [c]), null, 'someone else’s contract');
  assert.equal(gradeLogEvent(a, g, 'l', [{ ...c, until: T }]), null, 'graded after it ended');
  assert.equal(gradeLogEvent({ ...a, source: { kind: 'bank', items: ['q1'] } }, g, 'l', [c]), null, 'not from a pack');
  assert.equal(gradeLogEvent(a, { ...g, maxPoints: 0, final: 0 }, 'l', [c]), null, 'no points to grade by');
});
