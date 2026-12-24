#!/usr/bin/env node
// Gate of plan A1-BOARD (docs/adr/046): the pending-work board over the operation bus, in memory. For each class a
// teacher teaches (every class, for a manager): what waits for a grade (a group's one hand-in is one item), who is late
// (past due, still taken) and whose work is missing (past due, no longer taken), with the open work counted. A learner
// reads their own and the peer reviews they have to write; a guardian where their ward's work stands, never the work.
// The board is read from the assignments' own tables, so a hand-in shows at the next read: the acceptance is under 5 s
// from the hand-in, checked here with a class of 30 learners and 40 assignments. (The same readers in the database:
// the PendingWorkStore contract in tests/rls_isolation.py.)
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
  const { handleGroupOperations } = await src('features/assignments/application/groups.ts');
  const { handlePendingOperations } = await src('features/analytics/application/pending.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 1, 1, 9);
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
  handleFeedbackOperations(bus, { ...deps, files });
  handleGroupOperations(bus, deps);
  handlePendingOperations(bus, deps);
  handleAuditOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write', 'report:read'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const iso = t => new Date(t).toISOString();
  const board = (asker, extra = {}) => call('report.get_pending_work', { tenantId, ...extra }, asker);

  // a school: owner o, teachers t (the class's) and u; learners a, b, c in t's class; g is a's guardian; x is outside
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'School', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [['t', 'teacher'], ['u', 'teacher'], ['g', 'guardian']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'a', createdBy: 'o', createdAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const classId = (await call('class.create_space', { tenantId, title: 'Maths B' }, 't')).value.data.id;
  const otherClass = (await call('class.create_space', { tenantId, title: 'History' }, 'u')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId }, 't')).value.data;
  for (const p of ['a', 'b', 'c']) await call('enrol.accept_invitation', { code: inv.code }, p);
  const make = async (title, days, latePolicy) => {
    const id = (await call('assign.create_from_bank', { tenantId, classId, title, dueAt: iso(now + days * DAY), items: ['q1'], points: 20, latePolicy }, 't')).value.data.id;
    return { tenantId, assignmentId: id };
  };
  const essay = await make('Essay', 2, { kind: 'accept' });
  const quiz = await make('Quiz', 1, { kind: 'closed' });
  const poster = await make('Poster', 3, { kind: 'penalty', perDay: 10, max: 50 });
  const draft = await make('Draft', 5, { kind: 'accept' });
  await call('assign.form_groups', { ...poster, groups: [{ members: ['a', 'b'] }] }, 't');
  for (const r of [essay, quiz, poster]) await call('assign.publish', r, 't');
  await call('assign.set_rubric', { ...essay, criteria: [{ id: 'c1', title: 'C', levels: [{ id: 'lo', label: 'lo', points: 0 }, { id: 'hi', label: 'hi', points: 4 }] }] }, 't');
  // the tenant as the platform's console changes it (switched off; room for a big class)
  const patchTenant = patch => store.transact('o', async tx => {
    const t = await tx.tenancy.getTenant(tenantId);
    await tx.tenancy.saveTenant({ ...t, ...patch, revision: t.revision + 1 }, t.revision);
  });
  const cls = (r, id = classId) => r.value.data.teaching.find(c => c.classId === id);

  // 1 · who reads it
  ok(code(await board('x')) === 'state.not_found', 'someone outside the tenant reads no board');
  ok(code(await board('t', { classId: 'cl_nothing01' })) === 'state.not_found', 'a class that is not there');
  const tb = await board('t');
  ok(code(tb) === 'ok' && tb.value.data.teaching.length === 1, 'the teacher reads their class only');
  ok(JSON.stringify(cls(tb).counts) === JSON.stringify({ toGrade: 0, open: 9, late: 0, missing: 0, excused: 0 }) && cls(tb).items.length === 0,
    'nothing handed in yet: 3 assignments × 3 learners open (a draft is not work), nothing to act on');
  ok((await board('u')).value.data.teaching.length === 0, 'another class’s teacher reads nothing of it');
  ok((await board('o')).value.data.teaching.length === 1 && cls(await board('o')).counts.open === 9, 'a manager reads every class with work');
  ok(JSON.stringify((await board('a')).value.data.own.counts) === JSON.stringify({ toGrade: 0, open: 3, late: 0, missing: 0, excused: 0 }), 'a learner reads their own: 3 open');
  ok((await board('a')).value.data.teaching.length === 0 && (await board('a')).value.data.wards.length === 0, 'a learner teaches nobody and has no ward');

  // 2 · a hand-in is on the board at the next read, well under 5 s
  const t0 = process.hrtime.bigint();
  await call('assign.submit', { ...essay, clientKey: 'key-c-0000001', text: 'my essay' }, 'c');
  const after = await board('t');
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const handed = cls(after).items.filter(i => i.kind === 'to_grade');
  ok(handed.length === 1 && handed[0].learners.join() === 'c' && handed[0].title === 'Essay' && handed[0].submittedAt === iso(now) && ms < 5000,
    `c’s essay waits for a grade at once (${ms.toFixed(0)} ms from the hand-in)`);
  await call('assign.submit', { ...poster, clientKey: 'key-a-0000001', text: 'our poster' }, 'a');
  const grp = cls(await board('t')).items.filter(i => i.kind === 'to_grade' && i.assignmentId === poster.assignmentId);
  ok(grp.length === 1 && grp[0].learners.join() === 'a,b' && grp[0].groupId, 'a group’s one hand-in is one item, for both members');
  ok((await board('b')).value.data.own.items.some(i => i.kind === 'to_grade' && i.assignmentId === poster.assignmentId), 'b sees the group’s work waiting for a grade');

  // 3 · time passes: past due, the late policy decides late or missing
  now += 2.5 * DAY;
  const late = cls(await board('t'));
  ok(JSON.stringify(late.counts) === JSON.stringify({ toGrade: 2, open: 1, late: 2, missing: 3, excused: 0 }),
    'the quiz (closed when due) is missing for 3, the essay late for a and b; the poster is in from a and b, open for c');
  ok(late.items.map(i => i.kind).join() === 'to_grade,to_grade,missing,missing,missing,late,late', 'to grade first, then missing, then late');
  ok(late.items.filter(i => i.kind === 'late').every(i => i.dueAt === iso(now - 0.5 * DAY) && i.started === false), 'late: due 12 hours ago, not started');
  ok(cls(await board('t', { classId })).counts.missing === 3 && code(await board('u', { classId })) === 'state.not_found', 'one class at a time; another’s teacher does not see it');

  // 4 · an extension, a late hand-in, a grade
  await call('assign.grant_extension', { ...quiz, learnerId: 'b', dueAt: iso(now + DAY) }, 't');
  ok(cls(await board('t')).counts.missing === 2 && cls(await board('t')).counts.open === 2, 'b’s extension: the quiz is open again for b');
  await call('assign.submit', { ...essay, clientKey: 'key-b-0000001', text: 'late essay' }, 'b');
  const lateIn = cls(await board('t')).items.find(i => i.kind === 'to_grade' && i.learners.join() === 'b');
  ok(lateIn && lateIn.late === true, 'b’s essay came in late, and says so');
  await call('assign.grade_with_rubric', { ...essay, learnerId: 'c', choices: [{ criterion: 'c1', level: 'hi' }] }, 't');
  ok(!cls(await board('t')).items.some(i => i.kind === 'to_grade' && i.learners.join() === 'c'), 'graded work is no longer pending');

  // 5 · the learner's own, and the guardian's view of their ward
  const own = (await board('a')).value.data.own;
  ok(JSON.stringify(own.counts) === JSON.stringify({ toGrade: 1, open: 0, late: 1, missing: 1, excused: 0 }) && own.items.every(i => !('learners' in i)),
    'a: the poster waits for a grade, the essay is late, the quiz missing');
  const ward = (await board('g')).value.data.wards;
  ok(ward.length === 1 && ward[0].learnerId === 'a' && JSON.stringify(ward[0].counts) === JSON.stringify(own.counts), 'the guardian reads where a’s work stands, as a does');
  ok(ward[0].items.every(i => !('submissionId' in i) && !('groupId' in i)), 'never the work’s ids');
  ok((await board('g')).value.data.teaching.length === 0 && (await board('g')).value.data.own.items.length === 0, 'and nothing else');
  ok(ward[0].classes.length === 1 && ward[0].classes[0].classId === classId && ward[0].classes[0].title === 'Maths B', 'with the titles of a’s classes (a guardian reads no class otherwise)');

  // 5b · the teacher excuses c from the quiz; old work is forgotten (S2-13)
  const missingOf = async who => cls(await board('t')).items.filter(i => i.kind === 'missing' && !i.excused && i.learners.includes(who)).length;
  ok((await missingOf('c')) === 1, 'c’s quiz is missing');
  ok(code(await call('assign.set_variant_for', { ...quiz, learnerId: 'c', excused: true }, 't')) === 'ok', 'the teacher excuses c from it');
  ok((await missingOf('c')) === 0 && (await call('assign.get_due_for', { tenantId, includeClosed: true }, 'c')).value.data.assignments.find(x => x.id === quiz.assignmentId)?.excused === true, 'no longer missing; c’s own list says excused');
  const exc = cls(await board('t'));
  ok(exc.counts.excused === 1 && exc.items.some(i => i.excused === true && i.kind === 'missing' && i.learners.join() === 'c' && i.assignmentId === quiz.assignmentId),
    'the teacher’s board lists c as excused from the quiz, counted apart (R2-S2-09)');
  ok(exc.items.filter(i => !i.excused).every(i => i.excused === false), 'every other item says it is not excused');
  const ownC = (await board('c')).value.data.own;
  ok(ownC.counts.excused === 1 && ownC.counts.missing === 0 && ownC.items.some(i => i.excused && i.assignmentId === quiz.assignmentId), 'c’s own board says excused, not missing');
  const subs = (await call('assign.list_submissions', quiz, 't')).value.data.submissions;
  ok(subs.find(x => x.learnerId === 'c')?.excused === true && subs.filter(x => x.learnerId !== 'c').every(x => x.excused === false),
    'the hand-ins list says c is excused, the others not (R2-S2-09)');
  const later = now;
  now += 64 * DAY;
  const old = await board('t');
  ok(cls(old) === undefined || cls(old).items.every(i => i.kind === 'to_grade'), 'two months on, work never handed in is no longer late or missing; what waits for a grade stays');
  // R2-S2-02: the window bounds the rows read, not only the assignments: only work that waits for its grade is read
  const rows = await store.transact('t', tx => tx.pending.work({ tenantId, classIds: null, learnerId: null, since: now - 60 * DAY }));
  ok(rows.length > 0 && rows.every(w => w.status === 'submitted' && (w.gradedVersion ?? 0) < w.version),
    `two months on, the read returns only the work that waits for a grade (${rows.length} rows), not every roster`);
  now = later;

  // 6 · peer reviews to write
  await call('assign.submit', { ...essay, clientKey: 'key-a-0000002', text: 'essay a' }, 'a');
  ok(code(await call('assign.assign_peer_reviews', { ...essay, perWork: 1 }, 't')) === 'ok', 'reviews assigned');
  const rv = (await board('c')).value.data.own.reviews;
  ok(rv.length === 1 && rv[0].title === 'Essay' && rv[0].assignmentId === essay.assignmentId, 'c has one review to write');
  ok(code(await board('c', { classId: otherClass })) === 'state.not_found', 'a class they are not in is not there for them');

  // 7 · switched off, the board hides from all but the managers (the plan's rollback)
  await patchTenant({ enabled: false });
  ok(code(await board('t')) === 'state.not_found' && code(await board('a')) === 'state.not_found', 'switched off: no board for teachers or learners');
  ok(code(await board('o')) === 'ok', 'the managers still read it');
  await patchTenant({ enabled: true });

  // 8 · a full class: 30 learners, 40 assignments, half handed in; the hand-in shows in under 5 s
  await patchTenant({ maxMembers: 100 });
  const big = (await call('class.create_space', { tenantId, title: 'Big' }, 't')).value.data.id;
  const bigInv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: big, maxUses: 100 }, 't')).value.data;
  const learners = Array.from({ length: 30 }, (_, i) => `p${String(i).padStart(2, '0')}`);
  for (const p of learners) await call('enrol.accept_invitation', { code: bigInv.code }, p);
  const refs = [];
  for (let k = 0; k < 40; k++) {
    const id = (await call('assign.create_from_bank', { tenantId, classId: big, title: `Set ${k}`, dueAt: iso(now + (k % 2 ? 1 : -0) * DAY + DAY), items: ['q1'], latePolicy: { kind: 'accept' } }, 't')).value.data.id;
    await call('assign.publish', { tenantId, assignmentId: id }, 't');
    refs.push({ tenantId, assignmentId: id });
  }
  for (let k = 0; k < 20; k++) for (const p of learners.slice(0, 15)) await call('assign.submit', { ...refs[k], clientKey: `key-${p}-${String(k).padStart(7, '0')}`, text: 'x' }, p);
  const before = cls(await board('t', { classId: big }), big).counts.toGrade;
  const t1 = process.hrtime.bigint();
  await call('assign.submit', { ...refs[39], clientKey: 'key-p29-last0001', text: 'last' }, 'p29');
  const full = cls(await board('t', { classId: big }), big);
  const ms2 = Number(process.hrtime.bigint() - t1) / 1e6;
  ok(full.counts.toGrade === 301 && full.counts.open === 899 && before === 300 && ms2 < 5000,
    `1 200 pieces of work (20 assignments handed in by 15 learners): the last hand-in is on the board in ${ms2.toFixed(0)} ms (under 5 s); 300 to grade before it, 301 after, 899 open`);
  ok(full.items.filter(i => i.kind === 'to_grade').length === 200, 'each list holds at most 200 items; the counts stay whole');

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
