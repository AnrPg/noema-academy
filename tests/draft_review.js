#!/usr/bin/env node
// Gate of plan PD2-AI (docs/adr/061): Claude drafts a lesson plan for a teacher, over the operation bus with human
// oversight, in memory, with the committed catalogue release (library/pedagogy/). Claude writes only the texts and
// proposes items and terms; the structure is checked by fixed rules (a term off its axis, a myth, an unknown id or a
// template's locked axis is refused; the lesson plan check is answered with the draft). The draft is a proposal: it waits
// in the oversight queue, and nothing of it reaches a learner without the teacher's approval — the class's learners read
// nothing of it, Claude cannot publish it, and only a person's publishing (after the check passes) approves it, which
// names them and settles the queue's item. Every command emits its event; DraftProduced carries ids only.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0,
  passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else {
    fails++;
    console.log('  ❌ ' + what);
  }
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
  const { handlePedagogyOperations, catalogReader } = await src('features/pedagogy/application/catalog.ts');
  const { handleLessonPlanOperations } = await src('features/planning/application/lesson.ts');
  const { handlePlanDraftOperations } = await src('features/planning/application/draft.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');

  let now = Date.UTC(2027, 2, 1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}`, guard: oversightGuard(deps) });
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleShareOperations(bus, deps);
  const pedagogy = memoryPedagogyTx(memoryPedagogyCatalog(), outbox);
  const reader = catalogReader();
  handlePedagogyOperations(bus, { transact: pedagogy, now: clock, newId }, reader);
  // S1-01: the catalogue is never read inside a tenancy unit of work (each would hold a connection of the pool while
  // waiting for another, and a few calls at a time would starve it)
  let inside = 0;
  let nested = 0;
  const tracked = (person, work) => {
    inside++;
    return store.transact(person, work).finally(() => inside--);
  };
  const outside = uow => work => {
    if (inside > 0) nested++;
    return uow(work);
  };
  handlePlanDraftOperations(bus, handleLessonPlanOperations(bus, { transact: tracked, catalog: outside(pedagogy), reader, now: clock, newId }));

  let k = 0;
  const as = (id, kind) => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++k}` });
  const call = (op, input, asker) => bus.call(op, input, as(asker, 'learner'));
  const agent = (op, input, asker) => bus.call(op, input, as(asker, 'agent'));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const events = async type => (await outbox.pending(5000)).map(r => r.event).filter(e => e.type === `noema.plan.${type}.v1`);
  const queue = async () => (await store.transact('o', tx => tx.oversight.pending(tenantId))).filter(i => i.operation === 'plan.draft_with_ai');

  // the catalogue, as the platform operator imports it
  const dir = path.join(ROOT, 'library/pedagogy');
  const latest = fs.readdirSync(dir).filter(f => /^\d+\.\d+\.\d+\.json$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
  const release = JSON.parse(fs.readFileSync(path.join(dir, latest), 'utf8'));
  ok(code(await bus.call('pedagogy.import_release', { release }, { principal: { id: 'svc', kind: 'service', scopes: ['*'] } })) === 'ok', 'the catalogue is imported');

  // a practice: owner o, teacher t (Physics A), teacher u (Physics B); learners a and b in Physics A
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const p of ['t', 'u'])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const classId = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data.id;
  const classB = (await call('class.create_space', { tenantId, title: 'Physics B' }, 'u')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId }, 't')).value.data;
  for (const p of ['a', 'b']) await call('enrol.accept_invitation', { code: inv.code }, p);

  /* 1 · Claude drafts, as t's agent: the texts it wrote, the items and terms it proposes */
  const TEXT = 'Ask: will the heavy ball land first? Each learner writes a guess and one reason.';
  const draftInput = {
    tenantId,
    classId,
    title: 'Falling bodies',
    subject: 'phys',
    minutes: 40,
    phases: [
      { title: 'Predict', minutes: 10, text: TEXT, items: [{ subject: 'phys', item: 'q1', dims: [{ dimension: 'poe-phase', values: ['predict'] }] }] },
      { title: 'Observe', minutes: 30, text: 'Drop both balls; note what you see.', items: [{ subject: 'phys', item: 'q2', dims: [] }] },
    ],
    pedagogy: { technique: ['predict-observe-explain'] },
  };
  ok(code(await agent('plan.draft_with_ai', { ...draftInput, phases: [] }, 't')) === 'input.invalid', 'a draft has phases: none, no draft');
  ok(why(await agent('plan.draft_with_ai', draftInput, 'a')) === 'not_allowed', 'a learner’s agent drafts nothing');
  ok(code(await agent('plan.draft_with_ai', draftInput, 'u')) === 'state.not_found', 'nor another class’s teacher’s agent');
  // structure checks are fixed rules, not the model's word
  ok(why(await agent('plan.draft_with_ai', { ...draftInput, pedagogy: { technique: ['no-such-term'] } }, 't')) === 'unknown_term', 'a term the catalogue does not have is refused');
  ok(why(await agent('plan.draft_with_ai', { ...draftInput, pedagogy: { 'planning-model': ['predict-observe-explain'] } }, 't')) === 'term_wrong_axis', 'a term off its axis is refused');
  const myth = release.terms.find(t => t.axis === 'myth');
  ok(!myth || why(await agent('plan.draft_with_ai', { ...draftInput, pedagogy: { technique: [myth.id] } }, 't')) !== 'ok', 'a myth is never drafted');
  ok(code(await agent('plan.draft_with_ai', { ...draftInput, template: 'no-such-template' }, 't')) === 'state.not_found', 'a template that does not exist is refused');
  ok((await events('DraftProduced')).length === 0 && (await queue()).length === 0, 'a refused draft leaves no event and nothing in the queue');

  const drafted = await agent('plan.draft_with_ai', draftInput, 't');
  ok(code(drafted) === 'ok', 'Claude drafts the plan as t’s agent');
  const draft = drafted.value.data;
  const planId = draft.plan.id;
  ok(draft.plan.status === 'draft' && draft.plan.aiDrafted === true && draft.plan.madeBy === 't', 'a draft, marked as Claude’s, in t’s name');
  ok(draft.plan.phases[0].text === TEXT && draft.plan.title === 'Falling bodies', 'the texts are Claude’s, as written');
  ok(JSON.stringify(draft.plan.pedagogy.terms) === JSON.stringify({ technique: ['predict-observe-explain'] }), 'its terms, as checked');
  const uncovered = draft.findings.filter(f => f.severity === 'error').map(f => f.code);
  ok(uncovered.includes('dimension_missing') || uncovered.includes('dimension_value_uncovered'), `the lesson plan check comes with it: predict–observe–explain’s phases are not covered (${uncovered.join(', ')})`);
  ok(draft.review.status === 'awaiting_approval' && draft.review.ref === `plan:${planId}` && draft.review.ref !== drafted.value.receipt.correlationId, 'its review waits, naming the draft’s own ref (made by the server, never the call’s correlation id: S1-02, S2-03)');
  const produced = await events('DraftProduced');
  ok(produced.length === 1 && drafted.value.receipt.events[0] === produced[0].id, 'DraftProduced');
  ok(!JSON.stringify(produced[0].data).includes('heavy ball') && produced[0].data.planId === planId, 'DraftProduced carries ids only');
  ok((await events('LessonPlanCreated')).length === 0, 'and no other event');
  const items = await queue();
  ok(items.length === 1 && items[0].kind === 'review' && items[0].resultRef === draft.review.ref && items[0].requestedBy === 't', 'a review item for the draft waits in the oversight queue');

  /* 2 · nothing of it reaches a learner */
  for (const l of ['a', 'b']) {
    ok(code(await call('plan.get_lesson_plan', { tenantId, planId }, l)) === 'state.not_found', `${l} cannot read the draft`);
    ok((await call('plan.list_lesson_plans', { tenantId, classId }, l)).value?.data.plans.length === 0, `${l} lists no plan`);
    ok(code(await call('plan.get_draft', { tenantId, planId }, l)) === 'state.not_found', `${l} cannot read its review`);
  }
  ok(code(await call('plan.get_draft', { tenantId, planId }, 'u')) === 'state.not_found', 'nor another class’s teacher');
  const read = await call('plan.get_draft', { tenantId, planId }, 't');
  ok(code(read) === 'ok' && read.value.data.review.queueItem === items[0].id && read.value.data.findings.length === draft.findings.length, 't reads the draft, its check and its queue item');
  ok(code(await call('plan.get_draft', { tenantId, planId }, 'o')) === 'ok', 'and so does the manager');

  /* 3 · Claude cannot publish it, nor take its mark away */
  let rev = draft.plan.revision;
  const byAgent = await agent('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 't');
  ok(why(byAgent) === 'person_publishes' || code(byAgent) === 'auth.forbidden', 'Claude cannot publish it');
  ok((await call('plan.get_lesson_plan', { tenantId, planId }, 't')).value.data.status === 'draft' && (await queue()).length === 1, 'it stays a draft, waiting');
  const fixedPhases = draftInput.phases.map((p, j) => (j === 1 ? { ...p, items: [{ subject: 'phys', item: 'q2', dims: [{ dimension: 'poe-phase', values: ['observe', 'explain'] }] }] } : p));
  const agentFix = await agent('plan.update_lesson_plan', { tenantId, planId, revision: rev, phases: fixedPhases }, 't');
  ok(code(agentFix) === 'ok' && agentFix.value.data.aiDrafted === true, 'Claude may change its draft; it stays Claude’s');
  rev = agentFix.value.data.revision;

  /* 4 · a person decides: the check must pass, then publishing is the approval */
  const tooEarly = await call('plan.update_lesson_plan', { tenantId, planId, revision: rev, phases: draftInput.phases }, 't');
  rev = tooEarly.value.data.revision;
  ok(why(await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 't')) === 'check_failed', 'a draft that fails its check is not published, even by a person');
  const fixed = await call('plan.update_lesson_plan', { tenantId, planId, revision: rev, phases: fixedPhases }, 't');
  ok(code(fixed) === 'ok' && fixed.value.data.aiDrafted === true, 't corrects it; a person’s edit does not wash out the mark');
  rev = fixed.value.data.revision;
  ok((await call('plan.get_draft', { tenantId, planId }, 't')).value.data.findings.every(f => f.severity !== 'error'), 'now its check passes');
  now += 60_000;
  // a manager who neither wrote it nor teaches the class does not approve it for learners (ADR 061, phase-3 review S3-08)
  const byManager = await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 'o');
  ok(code(byManager) === 'auth.forbidden' && why(byManager) === 'ai_draft_author', 'the manager cannot publish t’s AI draft (ai_draft_author)');
  const pub = await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 't');
  ok(code(pub) === 'ok' && pub.value.data.plan.status === 'published' && pub.value.data.plan.publishedBy === 't', 't publishes it');
  const after = (await call('plan.get_draft', { tenantId, planId }, 't')).value.data;
  ok(after.review.status === 'approved' && after.review.approvedBy === 't' && after.review.approvedAt === new Date(now).toISOString(), 'publishing it is t’s approval, named and dated');
  ok((await queue()).length === 0, 'the review item is settled');
  const settled = await store.transact('o', tx => tx.oversight.pending(tenantId));
  ok(settled.length === 0, 'and nothing else waits');
  ok(code(await call('plan.get_lesson_plan', { tenantId, planId }, 'a')) === 'ok', 'only now does the class’s learner read it');
  const log = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 500 }));
  ok(log.some(e => e.action === 'plan.publish_lesson_plan' && e.outcome !== 'denied' && e.actorId === 't' && e.reasons.includes('ai_draft_approved')), 'the audit log says t approved the AI draft');
  ok(log.some(e => e.action === 'plan.publish_lesson_plan' && e.outcome === 'denied' && e.reasons.includes('person_publishes')), 'and records Claude’s refused publish');
  ok(log.some(e => e.action === 'plan.publish_lesson_plan' && e.outcome === 'denied' && e.actorId === 'o' && e.reasons.includes('ai_draft_author')), 'and the manager’s refused publish');

  /* 5 · under a template: the locked axes are the template's; Claude may not depart from them by itself */
  const tpl = { ...draftInput, template: 'noema-self-study', pedagogy: {} };
  const t1 = await agent('plan.draft_with_ai', tpl, 't');
  ok(code(t1) === 'ok' && t1.value.data.plan.pedagogy.template === 'noema-self-study' && (t1.value.data.plan.pedagogy.terms['principle'] ?? []).includes('metacognition') && !(t1.value.data.plan.pedagogy.terms['instructional-strategy'] ?? []).includes('cognitive-conflict'), '«Αυτομελέτη noema» sets its locked axes (never cognitive conflict)');
  const lockedAxis = 'principle';
  const other = release.terms.find(t => t.axis === lockedAxis && !t1.value.data.plan.pedagogy.terms[lockedAxis].includes(t.id));
  ok(!other || why(await agent('plan.draft_with_ai', { ...tpl, pedagogy: { [lockedAxis]: [other.id] } }, 't')) === 'template_locked', 'a term on a locked axis is refused (a person declares a variant)');
  ok(code(await agent('plan.draft_with_ai', { ...tpl, pedagogy: { [lockedAxis]: t1.value.data.plan.pedagogy.terms[lockedAxis] } }, 't')) === 'ok', 'the template’s own terms proposed again are fine');
  ok(why(await agent('plan.publish_lesson_plan', { tenantId, planId: t1.value.data.plan.id, revision: t1.value.data.plan.revision }, 't')) === 'person_publishes', 'and none of them is published by Claude');

  /* 6 · a person who asks for an AI draft from the screens: still marked, still theirs to approve */
  const mine = await call('plan.draft_with_ai', draftInput, 't');
  ok(code(mine) === 'ok' && mine.value.data.plan.aiDrafted === true && mine.value.data.review.status === 'awaiting_approval', 'a draft from AI is marked whoever asks');
  ok((await events('DraftProduced')).length === 4, 'every draft its DraftProduced');
  // a person's own plan has no draft to review
  const own = await call('plan.create_lesson_plan', { tenantId, classId, title: 'Mine', minutes: 10 }, 't');
  ok(code(await call('plan.get_draft', { tenantId, planId: own.value.data.id }, 't')) === 'state.not_found', 'a person’s own plan is no AI draft');

  /* 7 · one correlation id for a whole session (S2-03, S1-02): each draft keeps its own review, settled by itself only */
  const waiting = async () => (await queue()).map(i => i.resultRef);
  const before = await waiting();
  const session = (op, input, asker) => bus.call(op, input, { principal: { id: asker, kind: 'agent', scopes: PERSON_SCOPES }, correlationId: 'session-fixed-1' });
  const d1 = (await session('plan.draft_with_ai', { ...draftInput, phases: fixedPhases, title: 'Session 1' }, 't')).value.data;
  const d2 = (await session('plan.draft_with_ai', { ...draftInput, phases: fixedPhases, title: 'Session 2' }, 't')).value.data;
  ok(d1.review.ref !== d2.review.ref && (await waiting()).filter(r => !before.includes(r)).length === 2, 'two drafts in one session: two refs, two review items');
  ok(code(await call('plan.publish_lesson_plan', { tenantId, planId: d1.plan.id, revision: d1.plan.revision }, 't')) === 'ok', 't publishes the first');
  const still = (await queue()).filter(i => !before.includes(i.resultRef));
  ok(still.length === 1 && still[0].resultRef === d2.review.ref, 'the second still waits in the queue');
  ok((await call('plan.get_draft', { tenantId, planId: d2.plan.id }, 't')).value.data.review.queueItem === still[0].id, 'and its review names its queue item');

  /* 8 · a manager rejects the second in the queue: it is never published (S1-03) */
  const dec = await decideOversight({ transact: store.transact, now: clock, newId }, as('o', 'learner'), tenantId, still[0].id, 'rejected');
  ok(dec.ok, 'the manager rejects it');
  const rejected = (await call('plan.get_draft', { tenantId, planId: d2.plan.id }, 't')).value.data;
  ok(rejected.review.status === 'rejected' && rejected.plan.aiRejected === true, 'its review says rejected');
  const refusedPub = await call('plan.publish_lesson_plan', { tenantId, planId: d2.plan.id, revision: rejected.plan.revision }, 't');
  ok(why(refusedPub) === 'ai_draft_rejected', 'a teacher cannot publish it');
  const logged = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 500 }));
  ok(logged.some(e => e.action === 'plan.publish_lesson_plan' && e.outcome === 'denied' && e.reasons.includes('ai_draft_rejected')), 'the refusal is on record');
  ok((await call('plan.get_lesson_plan', { tenantId, planId: d2.plan.id }, 'a')).ok === false, 'its learners never read it');

  /* 9 · an abandoned draft is discarded by a person (S1-11): it leaves the lists, its review item is rejected by them */
  const d3 = (await agent('plan.draft_with_ai', { ...draftInput, title: 'Abandoned' }, 't')).value.data;
  ok((await waiting()).includes(d3.review.ref), 'an abandoned draft waits in the queue');
  ok(why(await agent('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision }, 't')) === 'person_discards', 'Claude does not discard it');
  ok(why(await call('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision }, 'a')) === 'not_allowed' || code(await call('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision }, 'a')) === 'state.not_found', 'nor a learner');
  const disc = await call('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision }, 't');
  ok(code(disc) === 'ok' && disc.value.data.plan.status === 'discarded' && disc.value.data.already === false && (await events('LessonPlanDiscarded')).length === 1, 't discards it (LessonPlanDiscarded)');
  { // a retry from the revision read, past the idempotency receipts, answers the first discard (round 2 S1R2-11)
    const again = await call('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision }, 't');
    ok(code(again) === 'ok' && again.value.data.already === true && again.value.data.plan.status === 'discarded' && again.value.receipt.events[0] === disc.value.receipt.events[0] && (await events('LessonPlanDiscarded')).length === 1, 'discarded again from the same revision: already, the first event, nothing new');
    ok(why(await call('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision }, 'a')) === 'not_allowed' || code(await call('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision }, 'a')) === 'state.not_found', 'but not for a learner');
    ok(why(await call('plan.discard_draft', { tenantId, planId: d3.plan.id, revision: d3.plan.revision + 1 }, 't')) === 'discarded', 'from another revision: discarded');
  }
  ok(!(await waiting()).includes(d3.review.ref) && (await waiting()).length === before.length, 'its review item is settled, nothing else');
  const item3 = [...store.db.t.oversight.values()].find(i => i.resultRef === d3.review.ref);
  ok(item3?.status === 'rejected' && item3.decidedBy === 't', 'as rejected, by t');
  ok(!(await call('plan.list_lesson_plans', { tenantId }, 't')).value.data.plans.some(p => p.id === d3.plan.id), 'it leaves t’s plans');
  ok((await call('plan.get_draft', { tenantId, planId: d3.plan.id }, 't')).value.data.review.status === 'discarded', 'its review says discarded');
  ok(why(await call('plan.publish_lesson_plan', { tenantId, planId: d3.plan.id, revision: disc.value.data.plan.revision }, 't')) === 'discarded', 'and it is never published');

  /* 10 · an agent cannot bypass the queue with create and update (phase-3 review S1R2-08): its plan waits for review too,
     once however often it changes it, and a manager's rejection stops it as it stops a draft */
  const itemsOf = async ref => [...store.db.t.oversight.values()].filter(i => i.resultRef === ref);
  const qMade = await agent('plan.create_lesson_plan', { tenantId, classId: draftInput.classId, title: 'By hand, by Claude', subject: 'phys', minutes: 40, phases: draftInput.phases }, 't');
  const qMadeRef = 'plan:' + qMade.value?.data.id;
  ok(code(qMade) === 'ok' && qMade.value.data.aiDrafted === true && (await itemsOf(qMadeRef)).length === 1, 'an agent’s plan made with plan.create_lesson_plan waits for review under its own ref');
  const qUpd = await agent('plan.update_lesson_plan', { tenantId, planId: qMade.value.data.id, revision: qMade.value.data.revision, title: 'Changed by Claude' }, 't');
  ok(code(qUpd) === 'ok' && (await itemsOf(qMadeRef)).length === 1 && (await itemsOf(qMadeRef))[0].status === 'pending', 'its change leaves no second item: ' + why(qUpd));
  const qPub = await call('plan.publish_lesson_plan', { tenantId, planId: qMade.value.data.id, revision: qUpd.value.data.revision }, 't');
  ok(code(qPub) === 'ok' && (await itemsOf(qMadeRef)).every(i => i.status === 'approved' && i.decidedBy === 't'), 'a person publishing it approves its item: ' + why(qPub));
  const qMade2 = (await agent('plan.create_lesson_plan', { tenantId, classId: draftInput.classId, title: 'Another by Claude', minutes: 30 }, 't')).value.data;
  const qIt2 = (await itemsOf('plan:' + qMade2.id))[0];
  ok(qIt2 && (await decideOversight({ transact: store.transact, now: clock, newId }, as('o', 'learner'), tenantId, qIt2.id, 'rejected')).ok, 'a manager rejects it in the queue');
  ok(why(await call('plan.publish_lesson_plan', { tenantId, planId: qMade2.id, revision: qMade2.revision }, 't')) === 'ai_draft_rejected', 'and it is never published');
  const qMine = await call('plan.create_lesson_plan', { tenantId, classId: draftInput.classId, title: 'By t', minutes: 30 }, 't');
  ok(code(qMine) === 'ok' && qMine.value.data.aiDrafted !== true && [...store.db.t.oversight.values()].every(i => !String(i.resultRef).endsWith(qMine.value.data.id)), 'a person’s own plan waits for nobody');

  /* 11 · the dead ends of a plan (phase-3 review S3-05): archive and unarchive, delete a draft, duplicate */
  {
    const pubId = qMade.value.data.id;
    const arch = await call('plan.archive_lesson_plan', { tenantId, planId: pubId }, 't');
    ok(code(arch) === 'ok' && arch.value.data.plan.status === 'published' && !!arch.value.data.plan.archivedAt && (await events('LessonPlanArchived')).length === 1, 'a published plan is archived, still published (LessonPlanArchived): ' + why(arch));
    ok(why(await call('plan.archive_lesson_plan', { tenantId, planId: pubId }, 'a')) === 'not_allowed' || code(await call('plan.archive_lesson_plan', { tenantId, planId: pubId }, 'a')) === 'state.not_found', 'not by a learner');
    const twice = await call('plan.archive_lesson_plan', { tenantId, planId: pubId }, 't');
    ok(code(twice) === 'ok' && twice.value.data.already === true && (await events('LessonPlanArchived')).length === 1, 'archived again: already, nothing announced');
    ok(!(await call('plan.list_lesson_plans', { tenantId }, 't')).value.data.plans.some(p => p.id === pubId), 'it leaves the list');
    ok((await call('plan.list_lesson_plans', { tenantId, archived: true }, 't')).value.data.plans.map(p => p.id).join() === pubId, 'and shows under Archived');
    const un = await call('plan.unarchive_lesson_plan', { tenantId, planId: pubId }, 't');
    ok(code(un) === 'ok' && !un.value.data.plan.archivedAt && (await events('LessonPlanUnarchived')).length === 1, 'unarchived (LessonPlanUnarchived)');
    const mine = qMine.value.data;
    await call('plan.archive_lesson_plan', { tenantId, planId: mine.id }, 't');
    ok(why(await call('plan.update_lesson_plan', { tenantId, planId: mine.id, revision: mine.revision, title: 'x' }, 't')) === 'archived', 'an archived draft does not change');

    ok(why(await agent('plan.delete_draft', { tenantId, planId: mine.id, revision: mine.revision }, 't')) === 'person_deletes', 'Claude deletes nothing');
    ok(why(await call('plan.delete_draft', { tenantId, planId: pubId, revision: un.value.data.plan.revision }, 't')) === 'published', 'a published plan is never deleted');
    ok(why(await call('plan.delete_draft', { tenantId, planId: d3.plan.id, revision: disc.value.data.plan.revision }, 't')) === 'discarded', 'a discarded one stays as a record');
    const del = await call('plan.delete_draft', { tenantId, planId: mine.id, revision: mine.revision }, 't');
    ok(code(del) === 'ok' && del.value.data.deleted === true && (await events('LessonPlanDeleted')).length === 1, 'an archived draft is deleted (LessonPlanDeleted): ' + why(del));
    ok(code(await call('plan.get_lesson_plan', { tenantId, planId: mine.id }, 't')) === 'state.not_found', 'it is gone');
    const aiDel = (await agent('plan.create_lesson_plan', { tenantId, classId, title: 'Claude, to delete', minutes: 30 }, 't')).value.data;
    ok(code(await call('plan.delete_draft', { tenantId, planId: aiDel.id, revision: aiDel.revision }, 't')) === 'ok' && (await itemsOf('plan:' + aiDel.id)).every(i => i.status === 'rejected' && i.decidedBy === 't'), 'deleting Claude’s draft rejects its review item, by t');

    // a retried delete, past the idempotency receipts, answers what the first did (round 3 S2-3-12)
    const deletedBefore = (await events('LessonPlanDeleted')).length;
    const delAgain = await call('plan.delete_draft', { tenantId, planId: mine.id, revision: mine.revision }, 't');
    ok(code(delAgain) === 'ok' && delAgain.value.data.already === true && (await events('LessonPlanDeleted')).length === deletedBefore, 'deleted again: already, nothing announced: ' + why(delAgain));
    // round 4 (R4-09): "already" only for a plan the person deleted; any other id they cannot read is not found
    ok(code(await call('plan.delete_draft', { tenantId, planId: mine.id, revision: mine.revision }, 'u')) === 'state.not_found', 'someone else asking about a plan t deleted: not found');
    ok(code(await call('plan.delete_draft', { tenantId, planId: 'lp_neverexisted', revision: 1 }, 't')) === 'state.not_found', 'an id never seen: not found, not "deleted"');
    const tDraft = (await call('plan.create_lesson_plan', { tenantId, classId, title: 'Kept by t', minutes: 30 }, 't')).value.data;
    const uAsks = await call('plan.delete_draft', { tenantId, planId: tDraft.id, revision: tDraft.revision }, 'u');
    ok(code(uAsks) === 'state.not_found' && code(await call('plan.get_lesson_plan', { tenantId, planId: tDraft.id }, 't')) === 'ok', 'a draft u cannot read: not found, and it still exists');

    // round 3 (S2-3-01..03, S1R3-04, S3R3-01): Claude's draft is copied only once a person published it
    const aiCopySrc = (await agent('plan.create_lesson_plan', { tenantId, classId, title: 'Claude, to copy', minutes: 30 }, 't')).value.data;
    const copies = () => events('LessonPlanDuplicated').then(e => e.length);
    const before = await copies();
    ok(why(await call('plan.duplicate_lesson_plan', { tenantId, planId: aiCopySrc.id, title: 'Claude, to copy (copy)' }, 't')) === 'ai_draft_unpublished', 'its author does not copy Claude’s draft pending review: publish it first');
    ok(why(await call('plan.duplicate_lesson_plan', { tenantId, planId: aiCopySrc.id, title: 'Copy by o' }, 'o')) === 'ai_draft_unpublished', 'nor does a manager, who may not publish it (no way around ai_draft_author)');
    ok((await copies()) === before && (await itemsOf('plan:' + aiCopySrc.id)).every(i => i.status === 'pending'), 'nothing copied; its review still waits');
    // archiving it would hide it while its review waits (S2-3-14): a person decides on it first
    ok(why(await call('plan.archive_lesson_plan', { tenantId, planId: aiCopySrc.id }, 't')) === 'ai_draft_unpublished', 'Claude’s draft pending review is not archived');
    const aiDisc = (await agent('plan.create_lesson_plan', { tenantId, classId, title: 'Claude, discarded', minutes: 30 }, 't')).value.data;
    ok(code(await call('plan.discard_draft', { tenantId, planId: aiDisc.id, revision: aiDisc.revision }, 't')) === 'ok', 't discards Claude’s draft');
    ok(why(await call('plan.duplicate_lesson_plan', { tenantId, planId: aiDisc.id, title: 'Copy of discarded' }, 'o')) === 'ai_draft_discarded', 'a discarded Claude draft is never copied, under a rule of its own (R4-07): its texts stay out of a plain plan');
    ok(why(await call('plan.duplicate_lesson_plan', { tenantId, planId: aiDisc.id, title: 'Copy of discarded' }, 't')) === 'ai_draft_discarded', 'nor by its author');
    const copy = await call('plan.duplicate_lesson_plan', { tenantId, planId, title: 'Falling bodies (copy)' }, 't');
    const c = copy.value?.data;
    ok(code(copy) === 'ok' && c.status === 'draft' && c.aiDrafted === false && c.title === 'Falling bodies (copy)' && c.classId === classId, 'Claude’s published plan copied by t: a draft of t’s own, unmarked: ' + why(copy));
    const src0 = (await call('plan.get_lesson_plan', { tenantId, planId }, 't')).value.data;
    ok(JSON.stringify(c.phases) === JSON.stringify(src0.phases) && JSON.stringify(c.pedagogy) === JSON.stringify(src0.pedagogy) && JSON.stringify(c.outcomes) === JSON.stringify(src0.outcomes), 'with its phases, outcomes and pedagogy');
    ok((await itemsOf('plan:' + c.id)).length === 0 && (await events('LessonPlanDuplicated')).at(-1)?.data.from === planId, 'no review item copied; LessonPlanDuplicated names the source');
    ok(why(await call('plan.duplicate_lesson_plan', { tenantId, planId: qMade2.id, title: 'Copy' }, 't')) === 'ai_draft_rejected', 'a draft a manager rejected is not copied');
    const intoB = why(await call('plan.duplicate_lesson_plan', { tenantId, planId: pubId, title: 'Copy', classId: classB }, 't'));
    ok(intoB === 'not_allowed' || intoB === 'state.not_found', 'not into a class t does not teach: ' + intoB);
    // a published plan of Claude's was approved by publishing: a manager's copy of it is a plain plan of theirs
    const byO = await call('plan.duplicate_lesson_plan', { tenantId, planId: pubId, title: 'Copy by o' }, 'o');
    ok(code(byO) === 'ok' && byO.value.data.aiDrafted === false && byO.value.data.madeBy === 'o', 'Claude’s published plan copied by a manager: theirs, unmarked: ' + why(byO));

    // round 3 S1R3-07, S2-3-09: archiving is the staff's tidying; the learners keep the plan and it still covers
    const pubArch = await call('plan.archive_lesson_plan', { tenantId, planId: pubId }, 't');
    ok(code(pubArch) === 'ok', 'the published plan archived again');
    const learnerList = (await call('plan.list_lesson_plans', { tenantId, classId }, 'a')).value?.data.plans.map(p => p.id) ?? [];
    ok(learnerList.includes(pubId), 'a learner still lists an archived published plan of their class');
    // (that it still covers its outcomes is the store's: the LessonPlanStore contract, every adapter)
    // round 3 S2-3-05: "Mine" is the server's
    const mineList = (await call('plan.list_lesson_plans', { tenantId, mine: true }, 'o')).value?.data.plans ?? [];
    ok(mineList.length > 0 && mineList.every(p => p.madeBy === 'o'), 'mine: true lists only the caller’s plans');
    await call('plan.unarchive_lesson_plan', { tenantId, planId: pubId }, 't');

    const byAgent = await agent('plan.duplicate_lesson_plan', { tenantId, planId: pubId, title: 'Copy by Claude' }, 't');
    ok(code(byAgent) === 'ok' && byAgent.value.data.aiDrafted === true && (await itemsOf('plan:' + byAgent.value.data.id)).length === 1, 'an agent’s copy is marked and waits for review: ' + why(byAgent));
  }

  ok(nested === 0, `no catalogue unit of work opens inside a tenancy one (S1-01): ${nested}`);
  console.log(`draft_review: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
