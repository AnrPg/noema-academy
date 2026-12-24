#!/usr/bin/env node
// Gate of plan A1-ASG, PR 14 (docs/adr/037, 040): rubrics and peer review, over the operation bus, in memory. The grade
// from a rubric is worked out again the same from the rubric and the levels picked. A class's teacher asks for two
// reviews of each piece of handed-in work, a group's included: nobody reviews their own work or their group's, every
// work gets two reviewers, the reviewers are told and read the work they review (not the authors' names). A review is
// submitted once, with the rubric's levels; the authors read it without who wrote it (anonymous), the teacher with.
// A review never changes the grade. An erasure keeps a review for its authors, anonymised.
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
  const { scoreOf } = await src('features/assignments/domain/grading.ts');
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
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner o, teacher t; class with learners a, b (a group), c, d, e
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 't', roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  for (const p of ['a', 'b', 'c', 'd', 'e']) await call('enrol.accept_invitation', { code: inv.code }, p);
  // photos and audio need the consent purpose `media` (S2-02): a, b, c, d give it, e does not
  for (const p of ['a', 'b', 'c', 'd'])
    await store.transact(p, tx => tx.consent.record({ id: `cs_media_${p}`, tenantId, subjectId: p, purpose: 'media', textVersion: 'media@2026-12-23', basis: 'self', givenBy: p, status: 'given', givenAt: now, withdrawnBy: null, withdrawnAt: null }));
  const id = (await call('assign.create_from_bank', { tenantId, classId: cls.id, title: 'Essay', dueAt: iso(now + 2 * DAY), items: ['q1'], points: 20, latePolicy: { kind: 'accept' } }, 't')).value.data.id;
  const ref = { tenantId, assignmentId: id };
  const lv = (i, points) => ({ id: i, label: i, points });
  const criteria = [
    { id: 'ideas', title: 'Ideas', levels: [lv('thin', 0), lv('some', 2.5), lv('rich', 5)] },
    { id: 'style', title: 'Style', levels: [lv('rough', 0), lv('clear', 3)] },
  ];
  await call('assign.set_rubric', { ...ref, criteria }, 't');
  await call('assign.form_groups', { ...ref, groups: [{ members: ['a', 'b'] }] }, 't');
  await call('assign.publish', ref, 't');

  // 1 · work comes in: the group (a, b) with a photo, c, d; e hands in nothing yet
  const noMedia = await call('assign.upload_part', { ...ref, kind: 'photo', name: 'me.jpg', mime: 'image/jpeg', size: 1000 }, 'e');
  ok(why(noMedia) === 'no_consent', 'a photo without the consent to media is refused (S2-02)');
  ok(why(await call('assign.upload_part', { ...ref, kind: 'file', name: 'clip.mp4', mime: 'video/mp4', size: 1000 }, 'e')) === 'no_consent', 'and a video sent as a file');
  ok(why(await call('assign.upload_part', { ...ref, kind: 'file', name: 'me.jpg', mime: 'image/jpeg', size: 1000 }, 'e')) === 'no_consent', 'and a photo sent as a file (R2-S2-01)');
  ok(why(await call('assign.upload_part', { ...ref, kind: 'file', name: 'me.png', mime: 'image/png', size: 1000 }, 'e')) === 'no_consent', 'and a picture sent as a file');
  ok(code(await call('assign.upload_part', { ...ref, kind: 'file', name: 'essay.pdf', mime: 'application/pdf', size: 1000 }, 'e')) === 'ok', 'a document needs no such consent');
  const up = (await call('assign.upload_part', { ...ref, kind: 'photo', name: 'anna_smith.jpg', mime: 'image/jpeg', size: 1000 }, 'a')).value.data;
  ok(!up.upload.path.includes('/a/') && !up.upload.path.includes('anna') && up.upload.path.split('/').length === 3, `the file is kept under an opaque path that names neither its author nor its name (S2-01: ${up.upload.path})`);
  files.put(up.upload.token, 1000, 'image/jpeg', now);
  await call('assign.submit', { ...ref, clientKey: 'key-ab-000001', text: 'Our essay', partIds: [up.part.id] }, 'b');
  ok(why(await call('assign.assign_peer_reviews', { ...ref, perWork: 1 }, 't')) === 'too_few', 'one piece of work: nobody to review it');
  for (const p of ['c', 'd']) await call('assign.submit', { ...ref, clientKey: `key-${p}-0000001`, text: `Essay by ${p}` }, p);

  // 2 · the rubric's grade works out again the same
  const choices = [{ criterion: 'ideas', level: 'some' }, { criterion: 'style', level: 'clear' }];
  const g = (await call('assign.grade_with_rubric', { ...ref, learnerId: 'c', choices }, 't')).value.data;
  const again = scoreOf(criteria.map(c => ({ ...c, levels: c.levels.map(l => ({ ...l, description: '' })) })), choices, 0);
  ok(g.points === 5.5 && again.points === g.points && again.final === g.final && g.scaled === 13.8, 'c: 5.5 of 8 (13.8 of 20), the same when worked out again');

  // 3 · assigning reviews
  ok(why(await call('assign.assign_peer_reviews', { ...ref, perWork: 2 }, 'c')) === 'not_allowed', 'a learner assigns none');
  ok(why(await call('assign.assign_peer_reviews', { ...ref, perWork: 3 }, 't')) === 'too_few', 'three reviews of each of three works: too few others');
  const asg = await call('assign.assign_peer_reviews', { ...ref, perWork: 2 }, 't');
  ok(code(asg) === 'ok' && asg.value.data.reviews === 6 && asg.value.data.anonymous === true && asg.value.receipt.events.length === 1, 'two reviews of each of the 3 works, anonymous (PeerReviewsAssigned)');
  ok(why(await call('assign.assign_peer_reviews', { ...ref, perWork: 1 }, 't')) === 'assigned_already', 'once per assignment');
  const all = store.db.t.peerReviews;
  const own = { a: 'ab', b: 'ab', c: 'c', d: 'd' };
  const workOf = sid => { const s = store.db.t.submissions.get(sid); return s.members ? 'ab' : s.learnerId; };
  ok(all.every(r => own[r.reviewerId] !== workOf(r.submissionId)), 'nobody reviews their own work or their group’s');
  ok([...store.db.t.submissions.values()].filter(s => s.status === 'submitted').every(s => new Set(all.filter(r => r.submissionId === s.id).map(r => r.reviewerId)).size === 2), 'every work gets two different reviewers');
  ok(!all.some(r => r.reviewerId === 'e'), 'e, with no work handed in, reviews none');
  const told = async p => (await call('comm.get_notifications', {}, p)).value.data.notifications.filter(x => x.kind === 'assign.peer_review');
  ok((await told('c')).length === 1 && (await told('e')).length === 0, 'the reviewers are told, once');

  // 4 · reviewing
  const pc = (await call('assign.get_peer_feedback', ref, 'c')).value.data;
  ok(pc.toReview.length === 2 && pc.toReview.every(x => x.status === 'assigned' && typeof x.work?.text === 'string'), 'c reads the two works to review');
  ok(pc.toReview.every(x => !JSON.stringify(x.work).includes('"learnerId"') && !('reviewerId' in x && x.reviewerId !== 'c')), 'without the authors’ names');
  const onGroup = pc.toReview.find(x => x.work.text === 'Our essay');
  if (onGroup) ok(onGroup.work.parts.length === 1 && !!onGroup.work.parts[0].url, 'and the group’s photo, by a link');
  // no field of the work to review names an author: neither their ids, nor the file's own name (S2-01)
  const works = [];
  for (const p of ['a', 'b', 'c', 'd']) works.push(...(await call('assign.get_peer_feedback', ref, p)).value.data.toReview.map(x => x.work));
  const parts = works.flatMap(w => w.parts);
  const leaks = JSON.stringify(works).match(/"[^"]*"/g).filter(v => ['a', 'b', 'c', 'd'].some(id => v.includes(`/${id}/`) || v === `"${id}"`) || v.includes('anna'));
  ok(parts.length >= 1 && leaks.length === 0, `an anonymous reviewer reads no author’s id or file name (${parts.length} file(s); leaks ${JSON.stringify(leaks)})`);
  ok(parts.every(x => x.name === 'file-1.jpg' && !!x.url), 'the photo is named neutrally, and linked');
  const rid = pc.toReview[0].id;
  ok(why(await call('assign.submit_peer_review', { ...ref, reviewId: rid, choices: [choices[0]], comment: 'Good' }, 'c')) === 'choices', 'every criterion gets a level');
  const dRev = store.db.t.peerReviews.find(r => r.reviewerId === 'd').id;
  ok(why(await call('assign.submit_peer_review', { ...ref, reviewId: dRev, choices, comment: 'x' }, 'c')) === 'state.not_found', 'not someone else’s review');
  const sub = await call('assign.submit_peer_review', { ...ref, reviewId: rid, choices: [choices[0], { ...choices[1], comment: 'Short sentences.' }], comment: 'Interesting points.' }, 'c');
  ok(code(sub) === 'ok' && sub.value.data.status === 'submitted' && sub.value.data.choices[1].label === 'clear' && sub.value.receipt.events.length === 1, 'c submits a review with the rubric’s levels (PeerReviewSubmitted)');
  ok(why(await call('assign.submit_peer_review', { ...ref, reviewId: rid, choices, comment: 'again' }, 'c')) === 'submitted_already', 'once');

  // 5 · reading the reviews
  const target = store.db.t.peerReviews.find(r => r.id === rid);
  const authors = target.authors;
  const fa = (await call('assign.get_peer_feedback', ref, authors[0])).value.data;
  const rec = fa.received.find(x => x.id === rid);
  ok(!!rec && rec.reviewerId === undefined && rec.comment === 'Interesting points.' && fa.received.every(x => x.status === 'submitted'), 'the authors read it, without who wrote it');
  const ft = (await call('assign.get_peer_feedback', { ...ref, learnerId: authors[0] }, 't')).value.data;
  ok(ft.received.find(x => x.id === rid)?.reviewerId === 'c' && ft.received.length === 2, 'the teacher reads every review of it, with who wrote it');
  ok(why(await call('assign.get_peer_feedback', { ...ref, learnerId: authors[0] }, 'e')) === 'state.not_found', 'another learner reads none of it');
  const grade = (await call('assign.get_feedback', { ...ref, learnerId: 'c' }, 't')).value.data.grade;
  ok(grade.final === g.final && grade.id === g.id, 'a review never changes the grade');

  // 5b · the teacher asks one author for the work again: whoever reviews it still reads what was handed in (S2-11)
  const reviewOfD = store.db.t.peerReviews.find(r => workOf(r.submissionId) === 'd');
  const before = (await call('assign.get_peer_feedback', ref, reviewOfD.reviewerId)).value.data.toReview.find(x => x.id === reviewOfD.id).work.text;
  ok(code(await call('assign.request_resubmission', { ...ref, learnerId: 'd', reason: 'More detail' }, 't')) === 'ok', 'd is asked again');
  const after = (await call('assign.get_peer_feedback', ref, reviewOfD.reviewerId)).value.data.toReview.find(x => x.id === reviewOfD.id).work.text;
  ok(before.length > 0 && after === before, `the reviewer still reads d’s handed-in text (got ${JSON.stringify(after)})`);

  // 6 · erasure: c's review stays for its authors, anonymised
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_c00001', tenantId, subjectId: 'c', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  const st = await store.transact('o', tx => tx.retention.eraseStep('er_c00001', 'enrolment', now));
  ok(st.anonymised.peer_reviews_reviewer_id === 2 && store.db.t.peerReviews.some(r => r.id === rid && r.reviewerId.startsWith('erased:')), `c’s reviews stay, anonymised (${JSON.stringify(st.anonymised)})`);
  ok(!store.db.t.peerReviews.some(r => workOf(r.submissionId) === 'c'), 'the reviews of c’s work go with it');

  console.log(fails ? `${fails} FAILED, ${passes} passed` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
