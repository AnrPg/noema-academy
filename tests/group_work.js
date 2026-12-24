#!/usr/bin/env node
// Gate of plan A1-ASG, part 5 (docs/adr/039): group work, over the operation bus, in memory. A class's teacher forms
// an assignment's groups by hand or at random, of the learners it is for, each in one group. A group hands in one
// submission: one member starts it, another sends a photo and hands it in; every member reads it, its grade and its
// comments, and every member is told of the grade. A learner in no group works alone. Once work started the groups
// stay. An erasure takes a member out of the group; the group's work stays with the others.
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
  const { handleGradebookOperations } = await src('features/gradebook/application/gradebook.ts');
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
  handleFeedbackOperations(bus, deps);
  handleGroupOperations(bus, deps);
  handleGradebookOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write', 'grade:read', 'grade:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner o, teacher t; class with learners a, b, c, d, e; teacher u of another class
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, r] of [['t', 'teacher'], ['u', 'teacher']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [r], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  for (const p of ['a', 'b', 'c', 'd', 'e']) await call('enrol.accept_invitation', { code: inv.code }, p);
  // photos and audio need the consent purpose `media` (S2-02): a, b, c, d give it, e does not
  for (const p of ['a', 'b', 'c', 'd'])
    await store.transact(p, tx => tx.consent.record({ id: `cs_media_${p}`, tenantId, subjectId: p, purpose: 'media', textVersion: 'media@2026-12-23', basis: 'self', givenBy: p, status: 'given', givenAt: now, withdrawnBy: null, withdrawnAt: null }));
  const make = async title => (await call('assign.create_from_bank', { tenantId, classId: cls.id, title, dueAt: iso(now + 2 * DAY), items: ['q1'], points: 10, latePolicy: { kind: 'accept' } }, 't')).value.data.id;
  const lab = await make('Lab report');
  const ref = { tenantId, assignmentId: lab };
  const form = (input, asker = 't') => call('assign.form_groups', { ...ref, ...input }, asker);

  // 1 · forming groups
  ok(why(await form({ groups: [{ members: ['a', 'b'] }] }, 'a')) === 'state.not_found', 'a learner forms none (a draft is not there for them)');
  ok(why(await form({ groups: [{ members: ['a', 'b'] }] }, 'u')) === 'state.not_found', 'nor a teacher of another class');
  ok(why(await form({ groups: [{ members: ['a', 'z'] }] })) === 'not_addressed', 'only the learners it is for');
  ok(why(await form({ groups: [{ members: ['a', 'b'] }, { members: ['b', 'c'] }] })) === 'duplicate_member', 'each in one group');
  ok(why(await form({})) === 'groups_or_size', 'groups, or a size');
  const rnd = await form({ size: 2 });
  ok(code(rnd) === 'ok' && rnd.value.data.groups.length === 3 && rnd.value.data.groups.flatMap(g => g.members).sort().join() === 'a,b,c,d,e' && rnd.value.receipt.events.length === 1, 'at random in twos: 3 groups, everyone once (GroupsFormed)');
  ok(rnd.value.data.groups.every(g => g.name === undefined && g.number >= 1), 'numbered, no name of their own');
  const byHand = await form({ groups: [{ name: 'Lab A', members: ['a', 'b'] }, { members: ['c', 'd'] }] });
  ok(code(byHand) === 'ok' && byHand.value.data.groups.map(g => `${g.number}:${g.name ?? ''}:${g.members.join('')}`).join(' ') === '1:Lab A:ab 2::cd', 'formed again by hand: replaced; e works alone');

  // 2 · the group's work
  await call('assign.publish', ref, 't');
  const started = (await call('assign.start_submission', ref, 'a')).value.data;
  ok(started.groupId === byHand.value.data.groups[0].id && started.members.join() === 'a,b', 'a starts the work of group Lab A');
  const again = (await call('assign.start_submission', ref, 'b')).value.data;
  ok(again.already === true && again.id === started.id, 'b finds the same one');
  const up = (await call('assign.upload_part', { ...ref, kind: 'photo', name: 'graph.jpg', mime: 'image/jpeg', size: 1000 }, 'b')).value.data;
  files.put(up.upload.token, 1000, 'image/jpeg', now);
  const handed = await call('assign.submit', { ...ref, clientKey: 'key-gp-0000001', text: 'Our graph', partIds: [up.part.id] }, 'b');
  ok(code(handed) === 'ok' && handed.value.data.id === started.id && handed.value.data.parts.length === 1, 'b sends a photo and hands it in for the group');
  ok(why(await call('assign.submit', { ...ref, clientKey: 'key-gp-0000002', text: 'Mine' }, 'a')) === 'handed_in', 'handed in once, for all of them');
  const aRead = (await call('assign.get_submission', ref, 'a')).value.data;
  ok(aRead.text === 'Our graph' && aRead.parts[0].name === 'graph.jpg' && !!aRead.parts[0].url, 'a reads it, with b’s photo');
  ok(why(await call('assign.get_submission', ref, 'c')) === 'state.not_found', 'c (another group) reads none of it');
  const alone = await call('assign.submit', { ...ref, clientKey: 'key-e-00000001', text: 'Alone' }, 'e');
  ok(code(alone) === 'ok' && alone.value.data.groupId === undefined, 'e, in no group, hands in alone');
  ok(why(await form({ groups: [] })) === 'work_started', 'once work started, the groups stay');

  // 3 · one grade for every member
  await call('assign.set_rubric', { ...ref, criteria: [{ id: 'graph', title: 'Graph', levels: [{ id: 'no', label: 'no', points: 0 }, { id: 'yes', label: 'yes', points: 4 }] }] }, 't');
  const g = await call('assign.grade_with_rubric', { ...ref, learnerId: 'b', choices: [{ criterion: 'graph', level: 'yes' }] }, 't');
  ok(code(g) === 'ok' && g.value.data.submissionId === started.id, 'the teacher grades the group’s work (through any member)');
  await call('assign.comment_inline', { ...ref, learnerId: 'a', anchor: { kind: 'text', start: 0, end: 3 }, body: 'Label the axes.' }, 't');
  const told = async p => (await call('comm.get_notifications', {}, p)).value.data.notifications.filter(x => x.kind === 'assign.graded');
  ok((await told('a')).length === 1 && (await told('b')).length === 1 && (await told('c')).length === 0, 'a and b are told, c is not');
  for (const p of ['a', 'b']) {
    const fb = (await call('assign.get_feedback', ref, p)).value?.data;
    ok(fb?.grade?.final === 4 && fb.comments.length === 1, `${p} reads the grade and the comment`);
  }
  // the group's grade goes into the gradebook for every member, not only the one who started the work (S2-04)
  await call('grade.define_categories', { tenantId, classId: cls.id, categories: [{ key: 'labs', name: 'Labs', weight: 1 }] }, 't');
  for (const p of ['a', 'b']) {
    const gr = await call('grade.record', { tenantId, classId: cls.id, learnerId: p, category: 'labs', assignmentId: lab }, 't');
    ok(code(gr) === 'ok' && gr.value.data.score === 10_000, `${p}: the group's 4 of 4 into the gradebook`);
  }
  ok(code(await call('grade.record', { tenantId, classId: cls.id, learnerId: 'c', category: 'labs', assignmentId: lab }, 't')) === 'state.not_found', 'c (another group, nothing graded) has none');
  const rows = (await call('assign.list_submissions', ref, 't')).value.data.submissions;
  const row = l => rows.find(r => r.learnerId === l);
  ok(row('a').submissionId === started.id && row('b').submissionId === started.id && row('a').groupId === started.groupId && row('c').status === 'none' && row('e').groupId === undefined, 'the list shows the group’s work for each member');

  // 4 · erasure: a leaves; the group's work stays with b
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_a00001', tenantId, subjectId: 'a', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  const st = await store.transact('o', tx => tx.retention.eraseStep('er_a00001', 'enrolment', now));
  ok(st.anonymised.assignment_groups_members === 1 && st.anonymised.submissions_members === 1, `a leaves the group (${JSON.stringify(st.anonymised)})`);
  const bRead = (await call('assign.get_submission', ref, 'b')).value?.data;
  ok(bRead?.text === 'Our graph' && bRead.members.join() === 'b' && bRead.learnerId === 'b', 'b keeps the group’s work, a is gone from it');
  ok((await call('assign.get_feedback', ref, 'b')).value?.data.grade.final === 4, 'and its grade');
  ok(!store.db.t.groups.some(x => x.members.includes('a')), 'a is in no group');

  const types = new Set(outbox.rows().map(r => r.event.type));
  ok(types.has('noema.assign.GroupsFormed.v1'), 'the outbox has GroupsFormed');
  console.log(fails ? `${fails} FAILED, ${passes} passed` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
