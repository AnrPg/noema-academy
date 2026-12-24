#!/usr/bin/env node
// Gate of plan A1-ASG, part 3 (docs/adr/037): rubrics, grades and comments over the operation bus, in memory. A class's
// teacher sets an assignment's rubric; a learner sees it before they work. Handed-in work is graded with it: the points
// are worked out again the same from the rubric and the levels picked, the late penalty takes its percent, never typed
// in. Grading again adds a grade and the newest counts; the learner is told once. Comments sit in the text, on a photo,
// in a recording. A rubric is fixed once it graded work. Nobody else reads a learner's feedback; an erasure takes it.
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0, passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else { fails++; console.log('  ❌ ' + what); }
};

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleSubmissionOperations } = await src('features/assignments/application/submissions.ts');
  const { handleFeedbackOperations } = await src('features/assignments/application/feedback.ts');
  const { scoreOf } = await src('features/assignments/domain/grading.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 0, 11, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const files = memoryFiles();
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleNotifyOperations(bus, deps);
  handleAssignmentOperations(bus, deps);
  handleSubmissionOperations(bus, { ...deps, files });
  handleFeedbackOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner o, teacher t; class with learners a, b, c; teacher u of another class
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, r] of [['t', 'teacher'], ['u', 'teacher']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [r], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  for (const p of ['a', 'b', 'c']) await call('enrol.accept_invitation', { code: inv.code }, p);
  // photos and audio need the consent purpose `media` (S2-02)
  for (const p of ['a', 'b', 'c'])
    await store.transact(p, tx => tx.consent.record({ id: `cs_media_${p}`, tenantId, subjectId: p, purpose: 'media', textVersion: 'media@2026-12-23', basis: 'self', givenBy: p, status: 'given', givenAt: now, withdrawnBy: null, withdrawnAt: null }));
  const set = (await call('assign.create_from_bank', { tenantId, classId: cls.id, title: 'Forces', dueAt: iso(now + 2 * DAY), items: ['q1', 'q2'], points: 20, latePolicy: { kind: 'penalty', perDay: 10, max: 30 } }, 't')).value.data;
  const ref = { tenantId, assignmentId: set.id };

  // 1 · the rubric
  const lv = (id, points, label = id) => ({ id, label, points });
  const criteria = [
    { id: 'reasoning', title: 'Reasoning', levels: [lv('missing', 0), lv('partial', 2.5), lv('full', 5)] },
    { id: 'units', title: 'Units', levels: [lv('wrong', 0), lv('right', 3)] },
  ];
  ok(why(await call('assign.set_rubric', { ...ref, criteria }, 'a')) === 'state.not_found', 'a learner sets none (a draft is not there for them)');
  ok(code(await call('assign.set_rubric', { ...ref, criteria }, 'u')) === 'state.not_found', 'nor a teacher of another class');
  ok(why(await call('assign.set_rubric', { ...ref, criteria: [{ ...criteria[0], levels: [lv('x', 0.3), lv('y', 1)] }] }, 't')) === 'rubric_points', 'points come in halves');
  ok(why(await call('assign.set_rubric', { ...ref, criteria: [criteria[0], criteria[0]] }, 't')) === 'rubric_duplicate_id', 'a criterion once');
  const setR = await call('assign.set_rubric', { ...ref, criteria }, 't');
  ok(code(setR) === 'ok' && setR.value.data.maxPoints === 8 && setR.value.receipt.events.length === 1, 'the teacher sets a rubric worth 8 (RubricSet)');
  ok(code(await call('assign.get_rubric', ref, 'a')) === 'state.not_found', 'before publishing, a learner does not see it');
  await call('assign.publish', ref, 't');
  const seen = await call('assign.get_rubric', ref, 'a');
  ok(code(seen) === 'ok' && seen.value.data.criteria.length === 2, 'once published, the learner sees how they will be graded');

  // 2 · work comes in: a on time with text and a photo, b a day late, c not at all
  const up = (await call('assign.upload_part', { ...ref, kind: 'photo', name: 'p1.jpg', mime: 'image/jpeg', size: 1000 }, 'a')).value.data;
  files.put(up.upload.token, 1000, 'image/jpeg', now);
  await call('assign.submit', { ...ref, clientKey: 'key-a-0000001', text: 'F = m a, so 20 kg', partIds: [up.part.id] }, 'a');
  now += 3 * DAY;
  const bLate = (await call('assign.submit', { ...ref, clientKey: 'key-b-0000001', text: 'F = 20' }, 'b')).value.data;
  ok(bLate.late === true && bLate.penalty === 10, 'b is a day late: 10 %');

  // 3 · grading
  const g = (learnerId, choices, extra = {}) => call('assign.grade_with_rubric', { ...ref, learnerId, choices, ...extra }, 't');
  const full = [{ criterion: 'reasoning', level: 'full' }, { criterion: 'units', level: 'wrong', comment: 'Newtons, not kilograms.' }];
  ok(why(await call('assign.grade_with_rubric', { ...ref, learnerId: 'a', choices: full }, 'a')) === 'not_allowed', 'a learner grades nothing');
  ok(why(await g('c', full)) === 'state.not_found', 'no work from c, nothing to grade');
  ok(why(await g('a', [full[0]])) === 'choices', 'every criterion gets a level');
  ok(why(await g('a', [full[0], { criterion: 'units', level: 'great' }])) === 'choices', 'a level the rubric has');
  const ga = await g('a', full, { comment: 'Clear steps.' });
  const gav = ga.value?.data;
  ok(code(ga) === 'ok' && gav.points === 5 && gav.maxPoints === 8 && gav.final === 5 && gav.scaled === 12.5 && gav.outOf === 20 && gav.regraded === false, 'a: 5 of 8, 12.5 of the assignment’s 20 (SubmissionGraded)');
  ok(gav.choices[1].label === 'wrong' && gav.choices[1].comment === 'Newtons, not kilograms.' && gav.choices[0].title === 'Reasoning', 'each criterion’s level and comment named');
  const gb = (await g('b', full)).value.data;
  ok(gb.points === 5 && gb.penalty === 10 && gb.final === 4.5, 'b: the same work, 10 % off for a day late: 4.5');
  const recomputed = scoreOf(criteria.map(c => ({ ...c, levels: c.levels.map(l => ({ ...l, description: '' })) })), full, 10);
  ok(recomputed.final === gb.final && recomputed.points === gb.points, 'the grade works out again the same from the rubric');
  const told = async p => (await call('comm.get_notifications', {}, p)).value.data.notifications.filter(x => x.kind === 'assign.graded');
  ok((await told('a')).length === 1 && (await told('a'))[0].deliveries[0]?.channel === 'email', 'a is told, by e-mail by default');
  const again = await g('a', [{ criterion: 'reasoning', level: 'full' }, { criterion: 'units', level: 'right' }]);
  ok(again.value?.data.regraded === true && again.value.data.final === 8, 'graded again: 8 of 8');
  ok((await told('a')).length === 1, 'and told only once');
  ok(why(await call('assign.set_rubric', { ...ref, criteria }, 't')) === 'graded_already', 'the rubric that graded work stays as it is');

  // 4 · comments in the work
  const c = (learnerId, anchor, body = 'Look again.') => call('assign.comment_inline', { ...ref, learnerId, anchor, body }, 't');
  ok(code(await c('a', { kind: 'text', start: 11, end: 16 })) === 'ok', 'on a stretch of the text (InlineCommentAdded)');
  ok(why(await c('a', { kind: 'text', start: 11, end: 99 })) === 'anchor', 'not past its end');
  ok(code(await c('a', { kind: 'region', partId: up.part.id, page: null, x: 0.1, y: 0.2, w: 0.5, h: 0.1 })) === 'ok', 'on a region of the photo');
  ok(why(await c('a', { kind: 'time', partId: up.part.id, startMs: 0, endMs: 1000 })) === 'anchor', 'a photo has no moments');
  ok(why(await call('assign.comment_inline', { ...ref, learnerId: 'a', anchor: { kind: 'text', start: 0, end: 1 }, body: 'x' }, 'b')) === 'not_allowed', 'a learner comments on nobody’s work');

  // 5 · reading feedback
  const fa = await call('assign.get_feedback', ref, 'a');
  ok(code(fa) === 'ok' && fa.value.data.grade.final === 8 && fa.value.data.comments.length === 2 && fa.value.data.rubric.maxPoints === 8 && !('history' in fa.value.data), 'a reads the grade that counts, the comments and the rubric');
  ok(code(await call('assign.get_feedback', { ...ref, learnerId: 'a' }, 'b')) === 'state.not_found', 'b does not read a’s');
  const ft = await call('assign.get_feedback', { ...ref, learnerId: 'a' }, 't');
  ok(ft.value?.data.history.length === 1 && ft.value.data.history[0].final === 5, 'the teacher also sees the earlier grade');
  ok(code(await call('assign.get_feedback', { ...ref, learnerId: 'a' }, 'u')) === 'state.not_found', 'a teacher of another class sees nothing');

  // 6 · erasure: b's work and its feedback go; what t gave stays, anonymised, when t is erased
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_b00001', tenantId, subjectId: 'b', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  await store.transact('o', tx => tx.retention.eraseStep('er_b00001', 'enrolment', now));
  ok(!store.db.t.grades.some(x => x.learnerId === 'b'), 'b’s grades go with their work');
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_t00001', tenantId, subjectId: 't', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  const step = await store.transact('o', tx => tx.retention.eraseStep('er_t00001', 'enrolment', now));
  ok(step.anonymised.submission_grades_graded_by === 2 && step.anonymised.submission_comments_made_by === 2 && step.anonymised.assignment_rubrics_set_by === 1, `t’s grades, comments and rubric stay for a, anonymised (${JSON.stringify(step.anonymised)})`);
  ok((await call('assign.get_feedback', ref, 'a')).value.data.grade.final === 8, 'a still has their grade');

  const types = new Set(outbox.rows().map(r => r.event.type));
  ok(['RubricSet', 'SubmissionGraded', 'InlineCommentAdded'].every(t => types.has(`noema.assign.${t}.v1`)), 'the outbox has the events');
  console.log(`rubric_feedback: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
