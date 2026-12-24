#!/usr/bin/env node
// Gate of plan A1-ASG, part 4 (docs/adr/038): asking for work again, over the operation bus, in memory. A class's
// teacher asks a learner to hand in graded work again, with a reason and a due time of its own (or none). What was
// handed in stays as version 1, with its parts, grade and comments; the learner is told and works on version 2, with
// its own parts, late only against the new due time. Version 2 is graded on its own and the learner is told again. A
// hand-in of version 1 sent again by the device's outbox is not taken as version 2. Only handed-in work is asked for
// again, by a teacher of the class or a manager, at most 20 versions. Nobody else reads the versions; an erasure takes
// them and keeps who asked, anonymised.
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
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');
  const { MAX_VERSIONS } = await src('contracts/submissions.ts');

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
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner o, teacher t; class with learners a, b; teacher u of another class
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, r] of [['t', 'teacher'], ['u', 'teacher']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [r], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  for (const p of ['a', 'b']) await call('enrol.accept_invitation', { code: inv.code }, p);
  // photos and audio need the consent purpose `media` (S2-02)
  for (const p of ['a', 'b'])
    await store.transact(p, tx => tx.consent.record({ id: `cs_media_${p}`, tenantId, subjectId: p, purpose: 'media', textVersion: 'media@2026-12-23', basis: 'self', givenBy: p, status: 'given', givenAt: now, withdrawnBy: null, withdrawnAt: null }));
  const set = (await call('assign.create_from_bank', { tenantId, classId: cls.id, title: 'Forces', dueAt: iso(now + 2 * DAY), items: ['q1', 'q2'], points: 20, latePolicy: { kind: 'penalty', perDay: 10, max: 30 } }, 't')).value.data;
  const ref = { tenantId, assignmentId: set.id };
  const lv = (id, points) => ({ id, label: id, points });
  await call('assign.set_rubric', { ...ref, criteria: [{ id: 'units', title: 'Units', levels: [lv('wrong', 0), lv('right', 4)] }] }, 't');
  await call('assign.publish', ref, 't');

  // 1 · version 1: a hands in text and a photo, is graded and commented
  const up = (await call('assign.upload_part', { ...ref, kind: 'photo', name: 'v1.jpg', mime: 'image/jpeg', size: 1000 }, 'a')).value.data;
  files.put(up.upload.token, 1000, 'image/jpeg', now);
  const v1 = (await call('assign.submit', { ...ref, clientKey: 'key-a-0000001', text: 'F = 20 kg', partIds: [up.part.id] }, 'a')).value;
  ok(v1.data.version === 1 && v1.receipt.events.includes(`ev_received_${v1.data.id}`), 'a hands in version 1 (SubmissionReceived, the id it always had)');
  const ask = (input, asker = 't') => call('assign.request_resubmission', { ...ref, learnerId: 'a', ...input }, asker);
  ok(why(await call('assign.request_resubmission', { ...ref, learnerId: 'b' }, 't')) === 'state.not_found', 'no work from b: nothing to ask for again');
  ok(why(await ask({}, 'a')) === 'not_allowed', 'a learner asks nothing again');
  ok(why(await ask({}, 'u')) === 'state.not_found', 'nor a teacher of another class');
  await call('assign.grade_with_rubric', { ...ref, learnerId: 'a', choices: [{ criterion: 'units', level: 'wrong' }] }, 't');
  await call('assign.comment_inline', { ...ref, learnerId: 'a', anchor: { kind: 'text', start: 7, end: 9 }, body: 'Newtons.' }, 't');
  const told = async (p, kind) => (await call('comm.get_notifications', {}, p)).value.data.notifications.filter(x => x.kind === kind);
  ok((await told('a', 'assign.graded')).length === 1, 'a is told of the grade');

  // 2 · the teacher asks again, due in two days
  ok(why(await ask({ dueAt: iso(now - 1) })) === 'due_in_past', 'not due in the past');
  const asked = await ask({ reason: 'Units, please.', dueAt: iso(now + 2 * DAY) });
  ok(code(asked) === 'ok' && asked.value.data.version === 2 && asked.value.data.dueAt === iso(now + 2 * DAY) && asked.value.receipt.events.length === 1, 'the teacher asks again: version 2, due in two days (ResubmissionRequested)');
  ok(why(await ask({})) === 'not_handed_in', 'version 2 is not handed in: nothing to ask for again yet');
  const re = await told('a', 'assign.resubmit');
  ok(re.length === 1 && re[0].deliveries[0]?.channel === 'email', 'a is told, by e-mail by default');
  const mine = (await call('assign.get_submission', ref, 'a')).value.data;
  ok(mine.status === 'started' && mine.version === 2 && mine.text === '' && mine.parts.length === 0 && mine.dueAt === iso(now + 2 * DAY), 'a works on version 2: empty, its own due time');
  ok(mine.versions.length === 1 && mine.versions[0].text === 'F = 20 kg' && mine.versions[0].reason === 'Units, please.' && mine.versions[0].parts.length === 1 && !!mine.versions[0].parts[0].url, 'version 1 stays, with its photo and the reason');
  const fb = (await call('assign.get_feedback', ref, 'a')).value.data;
  ok(fb.grade?.version === 1 && fb.comments.length === 1 && fb.comments[0].version === 1, 'its grade and comment stay with version 1');
  ok(why(await call('assign.comment_inline', { ...ref, learnerId: 'a', anchor: { kind: 'text', start: 0, end: 1 }, body: 'x', version: 2 }, 't')) === 'anchor', 'version 2 has no text to comment on yet');
  ok(code(await call('assign.comment_inline', { ...ref, learnerId: 'a', anchor: { kind: 'text', start: 0, end: 1 }, body: 'F first.' }, 't')) === 'ok', 'a comment goes on version 1 meanwhile');

  // 3 · the device's outbox sends the hand-in of version 1 again: it is not taken as version 2
  const resent = await call('assign.submit', { ...ref, clientKey: 'key-a-0000001', text: 'F = 20 kg' }, 'a');
  ok(code(resent) === 'ok' && resent.value.data.already === true && resent.value.data.status === 'started', 'a hand-in of version 1 sent again is the first one, not version 2');

  // 4 · version 2: three days later (one past its due time), with a new photo
  now += 3 * DAY;
  const up2 = (await call('assign.upload_part', { ...ref, kind: 'photo', name: 'v2.jpg', mime: 'image/jpeg', size: 900 }, 'a')).value.data;
  files.put(up2.upload.token, 900, 'image/jpeg', now);
  const v2 = await call('assign.submit', { ...ref, clientKey: 'key-a-0000002', text: 'F = 20 N', partIds: [up2.part.id] }, 'a');
  ok(code(v2) === 'ok' && v2.value.data.version === 2 && v2.value.data.parts.length === 1 && v2.value.data.parts[0].name === 'v2.jpg', 'a hands in version 2 with its own photo');
  ok(v2.value.data.late === true && v2.value.data.penalty === 10 && v2.value.receipt.events.includes(`ev_received_${v1.data.id}_v2`), 'a day past its own due time: 10 % (an event of its own)');
  const g2 = await call('assign.grade_with_rubric', { ...ref, learnerId: 'a', choices: [{ criterion: 'units', level: 'right' }] }, 't');
  ok(code(g2) === 'ok' && g2.value.data.version === 2 && g2.value.data.regraded === false && g2.value.data.final === 3.6, 'version 2 is graded on its own: 4 less 10 %');
  ok((await told('a', 'assign.graded')).length === 2, 'and a is told of that grade too');
  const fb2 = (await call('assign.get_feedback', { ...ref, learnerId: 'a' }, 't')).value.data;
  ok(fb2.grade.version === 2 && fb2.history.length === 1 && fb2.history[0].version === 1, 'the teacher sees the grade that counts and the earlier one');
  const list = (await call('assign.list_submissions', ref, 't')).value.data.submissions.find(s => s.learnerId === 'a');
  ok(list.version === 2 && list.parts === 1 && list.late === true, 'the list shows version 2 and only its parts');

  // 5 · no due time: never late; at most 20 versions
  await ask({ reason: 'Once more.' });
  now += 30 * DAY;
  const v3 = (await call('assign.submit', { ...ref, clientKey: 'key-a-0000003', text: 'F = 20 N, 2 m/s²' }, 'a')).value.data;
  ok(v3.version === 3 && v3.late === false && v3.penalty === 0 && v3.dueAt === undefined, 'asked again with no due time: never late');
  for (let v = 4; v <= MAX_VERSIONS; v++) {
    await ask({});
    await call('assign.submit', { ...ref, clientKey: `key-a-v${String(v).padStart(6, '0')}`, text: `v${v}` }, 'a');
  }
  const last = (await call('assign.get_submission', ref, 'a')).value.data;
  ok(last.version === MAX_VERSIONS && last.status === 'submitted' && last.versions.length === MAX_VERSIONS - 1, `${MAX_VERSIONS} versions kept`);
  ok(why(await ask({})) === 'too_many_versions', 'and no more');

  // 6 · the record and privacy
  const audit = (await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }))).filter(e => e.action === 'assign.request_resubmission' && e.outcome !== 'denied');
  ok(audit.length === MAX_VERSIONS - 1 && audit.every(e => e.actorId === 't'), 'every asking-again is on record');
  ok(why(await call('assign.get_submission', { ...ref, learnerId: 'a' }, 'b')) === 'not_allowed' || why(await call('assign.get_submission', { ...ref, learnerId: 'a' }, 'b')) === 'state.not_found', 'b reads none of a’s versions');
  const events = outbox.rows().map(r => r.event).filter(e => e.type === 'noema.assign.ResubmissionRequested.v1');
  ok(events.length === MAX_VERSIONS - 1 && events.every(e => !JSON.stringify(e.data).includes('Units')), 'the events carry ids, never the reason');


  // 6b · an extension counts for an asked-again version too (S2-21): b's version 2 is due in a day, extended to four
  await call('assign.submit', { ...ref, clientKey: 'key-b-0000001', text: 'F = m a' }, 'b');
  await call('assign.request_resubmission', { ...ref, learnerId: 'b', dueAt: iso(now + DAY) }, 't');
  ok(code(await call('assign.grant_extension', { tenantId, assignmentId: set.id, learnerId: 'b', dueAt: iso(now + 4 * DAY) }, 't')) === 'ok', 'b gets an extension');
  const bRow = (await call('assign.list_submissions', ref, 't')).value.data.submissions.find(x => x.learnerId === 'b');
  ok(bRow.version === 2 && bRow.dueAt === iso(now + 4 * DAY), `the list shows the extended due time (got ${bRow.dueAt})`);
  now += 2 * DAY;
  const bv2 = (await call('assign.submit', { ...ref, clientKey: 'key-b-0000002', text: 'F = m·a, in N' }, 'b')).value.data;
  ok(bv2.version === 2 && bv2.late === false && bv2.penalty === 0, 'handed in two days later: within the extension, not late');

  // 7 · erasure: who asked stays, anonymised; the learner's versions go with their work
  const erase = async (id, subjectId) => {
    await store.transact('o', tx => tx.retention.requestErasure({ id, tenantId, subjectId, requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
    return store.transact('o', tx => tx.retention.eraseStep(id, 'enrolment', now));
  };
  const st = await erase('er_t00001', 't');
  // a's 19 askings-again and b's one
  ok(st.anonymised.submission_versions_reopened_by === MAX_VERSIONS && store.db.t.versions.every(v => v.reopenedBy !== 't'), `t’s asking stays, anonymised (${JSON.stringify(st.anonymised)})`);
  await erase('er_a00001', 'a');
  ok(store.db.t.versions.every(v => v.submissionId !== v1.data.id) && store.db.t.versions.length === 1, 'a’s versions go with their work (b’s stays)');

  console.log(fails ? `${fails} FAILED, ${passes} passed` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
