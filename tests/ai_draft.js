#!/usr/bin/env node
// Gate of plan A1-ASG, PR 14, last part (docs/adr/041): Claude drafts an assignment from a lesson over MCP, as the
// teacher's agent, through the server bus with human oversight. The draft waits in the oversight queue and learners see
// nothing; Claude cannot publish it; the teacher publishing it is the approval, which names them and settles the queue's
// item. A grade reaches the learner's own learning log (tutor.exercise_graded) only when their share contract with the
// class names that kind of event and covers the pack, never otherwise; another learner never gets it.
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
  const { handleAuditOperations, oversightGuard, decideOversight } = await src('features/compliance/application/audit.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleSubmissionOperations } = await src('features/assignments/application/submissions.ts');
  const { handleFeedbackOperations } = await src('features/assignments/application/feedback.ts');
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
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}`, guard: oversightGuard(deps) });
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleShareOperations(bus, deps);
  handleNotifyOperations(bus, deps);
  handleAssignmentOperations(bus, deps);
  handleSubmissionOperations(bus, { ...deps, files });
  handleFeedbackOperations(bus, { ...deps, files });
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'learn:read', 'learn:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write'];
  let k = 0;
  const as = (id, kind) => ({ principal: { id, kind, scopes: SC }, correlationId: `corr-${id}-${++k}` });
  const call = (op, input, asker) => bus.call(op, input, as(asker, 'learner'));
  const agent = (op, input, asker) => bus.call(op, input, as(asker, 'agent'));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.reason ?? r.error.params?.rule ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner o, teacher t; learners l and m in t's class
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 't', roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  const le = (await call('enrol.accept_invitation', { code: inv.code }, 'l')).value.data.enrolmentId;
  await call('enrol.accept_invitation', { code: inv.code }, 'm');

  // 1 · Claude drafts from chapter 3 of a pack, as t's agent: a draft, in the review queue
  const lesson = { tenantId, classId: cls.id, title: 'Practice: the second law', instructions: 'Show each step.', packId: 'phys-mechanics', chapter: 3, exercises: ['e3.1', 'e3.4'], dueAt: iso(now + 3 * DAY), points: 10 };
  const { chapter: _c, ...noChapter } = lesson;
  ok(code(await agent('assign.draft_from_lesson', noChapter, 't')) === 'input.invalid', 'a lesson is a chapter: none named, no draft');
  ok(why(await agent('assign.draft_from_lesson', lesson, 'l')) === 'not_allowed', 'a learner’s agent drafts nothing');
  const drafted = await agent('assign.draft_from_lesson', lesson, 't');
  ok(code(drafted) === 'ok' && drafted.value.data.status === 'draft' && drafted.value.data.aiDraft?.ref === `assignment:${drafted.value.data.id}` && drafted.value.data.aiDraft.ref !== drafted.value.receipt.correlationId, 'a draft with its own ref, made by the server (never the call’s correlation id: S1-02)');
  const a = drafted.value.data;
  ok(outbox.rows().map(r => r.event).some(e => e.type === 'noema.assign.AssignmentDrafted.v1' && e.subject === a.id && JSON.stringify(e.data) === JSON.stringify({ assignmentId: a.id, classId: cls.id, tenantId })), 'AssignmentDrafted, with ids only');
  const queue = await store.transact('o', tx => tx.oversight.pending(tenantId));
  ok(queue.length === 1 && queue[0].kind === 'review' && queue[0].operation === 'assign.draft_from_lesson' && queue[0].resultRef === a.aiDraft.ref && queue[0].requestedBy === 't', 'it waits in the oversight queue for a person');
  const due = async p => { const r = await call('assign.get_due_for', { tenantId }, p); return r.ok ? r.value.data.assignments : null; };
  ok((await due('l'))?.length === 0, 'the learners see nothing of it');

  // 2 · only a person publishes it, and that is the approval
  const ref = { tenantId, assignmentId: a.id };
  const byAgent = await agent('assign.publish', ref, 't');
  ok(why(byAgent) === 'ai_draft' && code(byAgent) === 'auth.forbidden', 'Claude cannot publish its own draft, even as the teacher’s agent');
  ok((await store.transact('o', tx => tx.audit.search(tenantId, { action: 'assign.publish', outcome: 'denied', limit: 10 }))).some(e => e.reasons.includes('ai_draft')), 'the refusal is on record');
  const pub = await call('assign.publish', ref, 't');
  ok(code(pub) === 'ok' && pub.value.data.recipients === 2 && pub.value.data.aiDraft.approvedBy === 't' && pub.value.data.aiDraft.approvedAt === iso(now), 't publishes it: approved by t');
  ok((await store.transact('o', tx => tx.oversight.pending(tenantId))).length === 0, 'the review item is settled');
  const item = store.db.t.oversight.get(queue[0].id);
  ok(item.status === 'approved' && item.decidedBy === 't', 'approved, decided by t');
  ok((await store.transact('o', tx => tx.audit.search(tenantId, { action: 'assign.publish', outcome: 'ok', limit: 10 }))).some(e => e.reasons.includes('ai_draft_approved')), 'the approval is on record');
  const seen = await due('l');
  ok(seen?.length === 1 && seen[0].id === a.id && seen[0].aiDraft === undefined, 'l sees it now, without who approved it');
  // a person's own draft from a lesson is no agent's: nothing to approve, no queue
  const own = await call('assign.draft_from_lesson', { ...lesson, title: 'By hand' }, 't');
  ok(code(own) === 'ok' && own.value.data.aiDraft === undefined && (await store.transact('o', tx => tx.oversight.pending(tenantId))).length === 0, 'drafted by t: no approval to wait for');

  // 2b · one correlation id for a whole session (S1-02): each draft keeps its own review item, settled by itself only;
  // a manager's rejection of one stops it (S1-03)
  const session = (input) => bus.call('assign.draft_from_lesson', input, { principal: { id: 't', kind: 'agent', scopes: SC }, correlationId: 'session-fixed-1' });
  const s1 = (await session({ ...lesson, title: 'Session 1' })).value.data;
  const s2 = (await session({ ...lesson, title: 'Session 2' })).value.data;
  const waiting = async () => (await store.transact('o', tx => tx.oversight.pending(tenantId))).filter(i => i.operation === 'assign.draft_from_lesson');
  ok(s1.aiDraft.ref !== s2.aiDraft.ref && (await waiting()).length === 2, 'two drafts in one session: two refs, two review items');
  ok(code(await call('assign.publish', { tenantId, assignmentId: s1.id }, 't')) === 'ok', 't publishes the first');
  const left = await waiting();
  ok(left.length === 1 && left[0].resultRef === s2.aiDraft.ref, 'the second still waits');
  ok((await decideOversight(deps, as('o', 'learner'), tenantId, left[0].id, 'rejected')).ok, 'a manager rejects it');
  const no = await call('assign.publish', { tenantId, assignmentId: s2.id }, 't');
  ok(why(no) === 'ai_draft_rejected', 'a rejected draft is never published');
  ok((await store.transact('t', tx => tx.assign.get(s2.id)))?.status === 'draft', 'it stays a draft');

  // 3 · a grade, and the learner's log
  const lv = (i, points) => ({ id: i, label: i, points });
  const rubricOk = await call('assign.set_rubric', { ...ref, criteria: [{ id: 'work', title: 'Work', levels: [lv('none', 0), lv('half', 5), lv('all', 10)] }] }, 't');
  ok(code(rubricOk) === 'ok' || why(rubricOk) === 'published', 'a rubric');
  for (const p of ['l', 'm']) await call('assign.submit', { ...ref, clientKey: `key-${p}-0000001`, text: `Work by ${p}` }, p);
  for (const [p, level] of [['l', 'all'], ['m', 'half']]) await call('assign.grade_with_rubric', { ...ref, learnerId: p, choices: [{ criterion: 'work', level }] }, 't');
  const fb = r => (r.ok ? r.value.data : null);
  ok(fb(await call('assign.get_feedback', ref, 'l'))?.logEvent === undefined, 'no share contract: the grade stays out of l’s log');

  // l's contract names answers only: still nothing
  await call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'learning_data', textVersion: 'learning_data@2027-02-01' }, 'l');
  const propose = async types => {
    const c = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: le, terms: { subjects: ['phys'], types, detail: 'raw', from: iso(now - DAY), days: 30 } }, 't')).value.data;
    await call('learn.set_share_contract', { tenantId, action: 'accept', contractId: c.id }, 'l');
    return c;
  };
  const answersOnly = await propose(['answer.given']);
  ok(fb(await call('assign.get_feedback', ref, 'l'))?.logEvent === undefined, 'a contract without tutor.exercise_graded: still nothing');
  await call('learn.set_share_contract', { tenantId, action: 'end', contractId: answersOnly.id }, 'l');
  await propose(['answer.given', 'tutor.exercise_graded']);
  const mine = fb(await call('assign.get_feedback', ref, 'l'));
  const e = mine?.logEvent;
  ok(e?.type === 'tutor.exercise_graded' && e.subject === 'phys-mechanics' && e.item === `assign:${a.id}` && e.data.ok === true && e.data.score === 1, 'with it: the grade, as tutor.exercise_graded about the pack');
  ok(e && Number(e.hlc.slice(0, 15)) === store.db.t.grades.find(g => g.learnerId === 'l').gradedAt, 'stamped at the grading time');
  const twice = fb(await call('assign.get_feedback', ref, 'l'))?.logEvent;
  ok(twice?.id === e?.id, 'read again: the same event');
  ok(fb(await call('assign.get_feedback', { ...ref, learnerId: 'l' }, 't'))?.logEvent === undefined, 'the teacher reading l’s feedback gets no event of l’s log');
  ok(fb(await call('assign.get_feedback', ref, 'm'))?.logEvent === undefined, 'm has no contract: nothing for m');

  console.log(fails ? `${fails} FAILED, ${passes} passed` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
