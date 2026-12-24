#!/usr/bin/env node
// Gate of plan A1-ASG, part 2 (docs/adr/036): submissions over the operation bus, in memory, with a file store in
// memory. A learner starts their work, sends parts straight to the file store with a signed upload (no larger than
// announced, of a type its kind takes), and hands in once; a hand-in sent again with the same key answers as the first.
// Work done on a train without a connection is handed in hours later with the device's time: it counts when believable
// (not after the arrival, at most 72 hours before it, not before publishing) and the teacher sees both times and an
// offline mark; otherwise the arrival counts. The late policy decides. An erasure takes the learner's work, and the
// worker removes its files.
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
  const { collectFiles } = await src('features/assignments/application/file-garbage.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryGarbage } = await src('adapters/memory/tenancy.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');

  const H = 3_600_000, DAY = 24 * H;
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
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner o, teacher t; class with learners a, b, c, d; teacher u of another class
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, r] of [['t', 'teacher'], ['u', 'teacher']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [r], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  await call('class.create_space', { tenantId, title: 'Chemistry' }, 'u');
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  for (const p of ['a', 'b', 'c', 'd']) await call('enrol.accept_invitation', { code: inv.code }, p);
  // photos and audio need the consent purpose `media` (S2-02)
  for (const p of ['a', 'b', 'c', 'd'])
    await store.transact(p, tx => tx.consent.record({ id: `cs_media_${p}`, tenantId, subjectId: p, purpose: 'media', textVersion: 'media@2026-12-23', basis: 'self', givenBy: p, status: 'given', givenAt: now, withdrawnBy: null, withdrawnAt: null }));
  const dueAt = now + 4 * DAY; // Friday 09:00Z
  const set = (await call('assign.create_from_bank', { tenantId, classId: cls.id, title: 'Forces', dueAt: iso(dueAt), items: ['q1', 'q2', 'q3'], latePolicy: { kind: 'penalty', perDay: 10, max: 30 } }, 't')).value.data;
  const ref = { tenantId, assignmentId: set.id };

  // 1 · nothing before publishing
  ok(code(await call('assign.start_submission', ref, 'a')) === 'state.not_found', 'a draft takes no work (to a learner it is not there)');
  const publishedAt = now + H;
  now = publishedAt;
  await call('assign.publish', ref, 't');

  // 2 · starting, once
  ok(code(await call('assign.start_submission', ref, 't')) === 'state.not_found', 'a teacher starts no work as a learner');
  ok(code(await call('assign.start_submission', ref, 'zz')) === 'state.not_found', 'nor someone outside the tenant');
  const st = await call('assign.start_submission', ref, 'a');
  ok(code(st) === 'ok' && st.value.data.status === 'started' && st.value.data.already === false && st.value.receipt.events.length === 1, 'a starts their work (SubmissionStarted)');
  const st2 = await call('assign.start_submission', ref, 'a');
  ok(st2.value.data.already === true && st2.value.data.id === st.value.data.id && st2.value.receipt.events[0] === st.value.receipt.events[0], 'starting again answers with the same work');

  // 3 · parts: signed uploads straight to the file store
  const part = (kind, name, mime, size, p = 'a') => call('assign.upload_part', { ...ref, kind, name, mime, size }, p);
  ok(why(await part('photo', 'x.pdf', 'application/pdf', 100)) === 'part_type', 'a photo is a picture');
  ok(code(await part('file', 'big.zip', 'application/zip', 250 * 1024 * 1024 + 1)) === 'input.invalid', 'a part over 250 MB is refused');
  const up = await part('photo', 'Σελίδα 1.jpg', 'image/jpeg', 2_400_000);
  ok(code(up) === 'ok' && up.value.data.upload.token && up.value.data.upload.chunkSize === 6 * 1024 * 1024 && up.value.data.part.status === 'pending', 'a photo is announced and gets a signed, resumable upload (PartUploaded)');
  ok(/^tn_[^/]+\/[A-Za-z0-9_-]+\/sp_[^/]+$/.test(up.value.data.upload.path) && !up.value.data.upload.path.includes('/a/'), `its place names the tenant, an opaque key and the part, never the learner or the file (S2-01: ${up.value.data.upload.path})`);
  const rec = await part('audio', 'reading.webm', 'audio/webm', 900_000);
  ok(code(rec) === 'ok', 'and a recording');
  ok(files.put(up.value.data.upload.token, 2_400_000, 'image/jpeg', now), 'the device sends the photo with its token');
  ok(files.put(rec.value.data.upload.token, 950_000, 'audio/webm', now), 'and the recording, larger than announced');

  // 4 · handing in: the parts are checked, once
  const hand = (p, extra = {}) => call('assign.submit', { ...ref, clientKey: `key-${p}-000001`, ...extra }, p);
  ok(why(await hand('a', { partIds: [up.value.data.part.id, rec.value.data.part.id] })) === 'part_missing', 'a part larger than announced is not taken');
  ok(why(await hand('a', { partIds: ['sp_nosuch01'] })) === 'unknown_part', 'nor one that is not theirs');
  ok(why(await hand('a', { results: [{ item: 'q9', correct: true }] })) === 'unknown_item', 'results name only the learner’s items');
  const okHand = await hand('a', { text: 'My answers', results: [{ item: 'q1', correct: true }, { item: 'q2', correct: false }], partIds: [up.value.data.part.id] });
  const h = okHand.value?.data;
  ok(code(okHand) === 'ok' && h.status === 'submitted' && h.timeSource === 'server' && h.late === false && h.offline === false && h.parts.find(p => p.id === up.value.data.part.id)?.status === 'uploaded', 'a hands in online: the arrival counts, on time, the photo checked (SubmissionReceived)');
  const re = await hand('a', { text: 'Other' });
  ok(code(re) === 'ok' && re.value.data.already === true && re.value.data.text === 'My answers' && re.value.receipt.events[0] === okHand.value.receipt.events.at(-1), 'the same hand-in again answers as the first time');
  ok(why(await call('assign.submit', { ...ref, clientKey: 'another-key-1' }, 'a')) === 'handed_in', 'a different one is refused: handed in once');
  ok(why(await part('photo', 'late.jpg', 'image/jpeg', 10)) === 'handed_in', 'no part after the hand-in');

  // 5 · offline: done on the train Thursday evening, handed in Saturday morning
  const train = dueAt - 15 * H; // Thursday 18:00Z
  now = dueAt + 23 * H; // Saturday 08:00Z: 38 hours later
  const off = await hand('b', { deviceAt: iso(train), results: [{ item: 'q1', correct: true }] });
  const o = off.value?.data;
  ok(code(off) === 'ok' && o.timeSource === 'device' && o.submittedAt === iso(train) && o.receivedAt === iso(now) && o.offline === true && o.late === false && o.penalty === 0, 'b’s offline work counts at the device’s time: on time, marked offline, both times kept');
  ok(off.value.receipt.events.length === 2, 'it started and arrived in one go (SubmissionStarted, SubmissionReceived)');
  const future = await hand('c', { deviceAt: iso(now + H) });
  ok(code(future) === 'ok' && future.value.data.timeSource === 'server' && future.value.data.late === true && future.value.data.penalty === 10, 'a device clock ahead of the arrival does not count: c is a day late, 10 %');
  const early = await hand('d', { deviceAt: iso(publishedAt - H) });
  ok(early.value?.data.timeSource === 'server', 'nor a time before the assignment was published');

  // 6 · what the teacher sees
  const list = (await call('assign.list_submissions', ref, 't')).value.data.submissions;
  const row = p => list.find(x => x.learnerId === p);
  ok(list.length === 4 && row('a').status === 'submitted' && row('a').parts === 2 && row('b').offline === true && row('b').timeSource === 'device' && row('c').late === true, 'the teacher sees who handed in, which clock counted, offline and late');
  ok(why(await call('assign.list_submissions', ref, 'a')) === 'not_allowed', 'a learner does not');
  ok(code(await call('assign.list_submissions', ref, 'u')) === 'state.not_found', 'nor a teacher of another class (to them it is not there)');
  const seen = await call('assign.get_submission', { ...ref, learnerId: 'a' }, 't');
  ok(code(seen) === 'ok' && seen.value.data.parts.find(p => p.status === 'uploaded')?.url?.startsWith('memory://submissions/'), 'the teacher reads a’s work with a link to the photo');
  ok([...store.db.t.audit.values()].flat().some(e => e.action === 'assign.get_submission' && e.reasons.includes('a')), '… and that look is on record');
  ok(code(await call('assign.get_submission', { ...ref, learnerId: 'a' }, 'b')) !== 'ok', 'b does not read a’s work');
  ok((await call('assign.get_submission', ref, 'b')).value.data.timeSource === 'device', 'b reads their own');

  // 7 · closed: no more work
  await call('assign.set_late_policy', { ...ref, policy: { kind: 'closed' } }, 't');
  // a part sent online at a known time: the device cannot claim to have handed in before it
  const set3 = (await call('assign.create_from_bank', { tenantId, classId: cls.id, title: 'Sketch', dueAt: iso(now + DAY), items: ['q1'] }, 't')).value.data;
  await call('assign.publish', { tenantId, assignmentId: set3.id }, 't');
  const ref3 = { tenantId, assignmentId: set3.id };
  const sketch = (await call('assign.upload_part', { ...ref3, kind: 'photo', name: 's.jpg', mime: 'image/jpeg', size: 10 }, 'c')).value.data;
  files.put(sketch.upload.token, 10, 'image/jpeg', now);
  const sentAt = now;
  now += H;
  const backdated = await call('assign.submit', { ...ref3, clientKey: 'key-c-sketch1', deviceAt: iso(sentAt - H), partIds: [sketch.part.id] }, 'c');
  ok(code(backdated) === 'ok' && backdated.value.data.timeSource === 'server', 'a device time before the photo it hands in was sent does not count');

  const set2 = (await call('assign.create_from_bank', { tenantId, classId: cls.id, title: 'More', dueAt: iso(now + DAY), items: ['q1'], latePolicy: { kind: 'closed' } }, 't')).value.data;
  await call('assign.publish', { tenantId, assignmentId: set2.id }, 't');
  now += 2 * DAY;
  ok(why(await call('assign.start_submission', { tenantId, assignmentId: set2.id }, 'a')) === 'closed', 'closed: no work is started');
  ok(why(await call('assign.submit', { tenantId, assignmentId: set2.id, clientKey: 'late-key-001' }, 'a')) === 'closed', 'nor handed in');
  const offClosed = await call('assign.submit', { tenantId, assignmentId: set2.id, clientKey: 'train-key-01', deviceAt: iso(now - 2 * DAY + H) }, 'b');
  ok(code(offClosed) === 'ok' && offClosed.value.data.late === false, 'but work done offline before the due time still counts');

  // 8 · erasure: a’s work goes; the worker removes its files
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_a00001', tenantId, subjectId: 'a', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  ok(why(await call('assign.start_submission', { tenantId, assignmentId: set2.id }, 'a')) === 'erasing', 'while a’s erasure is open they start nothing');
  const step = await store.transact('o', tx => tx.retention.eraseStep('er_a00001', 'enrolment', now));
  ok(step.erased.submissions === 1 && step.erased.submission_parts === 2, `the erasure takes a’s work and its parts (${JSON.stringify(step.erased)})`);
  ok(files.files.size === 3, 'the files are still in the store until the worker runs (and c’s sketch)');
  const removed = await collectFiles({ garbage: memoryGarbage(store), files });
  ok(removed === 2 && files.files.size === 1, 'the worker removes a’s two files');
  ok((await collectFiles({ garbage: memoryGarbage(store), files })) === 0, 'and nothing is left to remove');

  // 9 · retention: handed-in work goes after the tenant’s period (default 730 days)
  now += 731 * DAY;
  const swept = await store.transact('service:retention', tx => tx.retention.sweep(now));
  ok(swept.submissions >= 4, `the retention sweep takes old work (${JSON.stringify(swept.submissions)})`);

  const types = new Set(outbox.rows().map(r => r.event.type));
  ok(['SubmissionStarted', 'PartUploaded', 'SubmissionReceived'].every(t => types.has(`noema.assign.${t}.v1`)), 'the outbox has the events');
  console.log(`submission_offline: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
