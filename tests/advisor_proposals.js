#!/usr/bin/env node
// Gate of plan TD1-SIM, part 2 (code Τ4, docs/adr/099): reflection with data and the teacher's advisor, over the operation
// bus, in memory. A teacher taps how a lesson went and what they will do next (a private note at most); their insights set
// the pedagogy terms of the plans they taught against what happened in the class afterwards — k-anonymous, every
// indication with its sample and its interval, "an indication, not a cause", held back with its reason when the sample is
// too small; the advisor proposes one technique a week (a pattern with its evidence, a catalogue term with its unit, a
// scenario), stable within the week, kept as a derived record — and never grades: no score, no grade, no rank anywhere.
// Nobody else reads any of it: not another teacher, not the owner or the head teacher; the note reaches no event and no
// audit entry; the tenant's switch off refuses it all and keeps the data.
'use strict';
const crypto = require('crypto');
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

/** every key of a value, at any depth */
const keysOf = (v, out = new Set()) => {
  if (Array.isArray(v)) for (const x of v) keysOf(x, out);
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      keysOf(x, out);
    }
  return out;
};
const GRADING = /score|grade|rank|rating|percentile|leaderboard/i;
const grades = v => [...keysOf(v)].filter(k => GRADING.test(k));

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { handleInsightOperations } = await src('features/analytics/application/insight.ts');
  const { handleTrainingOperations } = await src('features/teacher-dev/application/training.ts');
  const { handleReflectionOperations } = await src('features/teacher-dev/application/reflection.ts');
  const { teachingEngines } = await src('engines/teaching/index.ts');
  const { handleJobOperations } = await src('features/platform/application/jobs.ts');
  const ret = await src('features/compliance/application/retention.ts');
  const { createWorker } = await src('composition/noema-worker.ts');
  const { discardTracer } = await src('adapters/otel/tracer.ts');
  const { memoryQueue, memoryInbox, memoryJobStore, memoryPlatformTx, memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const { TRAINING_PATTERNS, NOT_A_CAUSE_KEY } = await src('contracts/tdev-reflection.ts');

  // February 2027: the 1st is a Monday (ISO week 2027-W05)
  const D = (d, h = 10) => Date.UTC(2027, 1, d, h);
  let now = D(1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const jobs = memoryJobStore();
  const store = memoryTenancy(outbox, { forgetJobs: jobs.forget });
  const platform = memoryPlatformTx(jobs, outbox);
  const deps = { transact: store.transact, platform, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => crypto.randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleShareOperations(bus, deps);
  handleInsightOperations(bus, deps);
  handleTrainingOperations(bus, { ...deps, engines: teachingEngines() });
  handleReflectionOperations(bus, deps);
  handleJobOperations(bus, { store: jobs, transact: platform, now: clock, newId });
  ret.handleRetentionOperations(bus, deps);
  const worker = createWorker({
    outbox,
    queue: memoryQueue(clock),
    inbox: memoryInbox(),
    jobs,
    tracer: discardTracer(clock, b => crypto.getRandomValues(b)),
    now: clock,
    worker: 'w1',
  });
  const pedagogy = memoryPedagogyTx(memoryPedagogyCatalog(), outbox);
  worker.handleJob('audit.request_export', ret.exportJob({ transact: store.transact, now: clock, catalog: pedagogy }));
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write'];
  const scopes = [...SC, 'learn:read', 'learn:write', 'report:read', 'plan:write', 'tdev:read', 'tdev:write', 'jobs:read'];
  const who = id => ({ principal: { id, kind: 'learner', scopes }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));

  // a school: owner o, teachers t (Physics A) and u (Physics B), head teacher h (an admin); learners a–g in A, x in B
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['h', 'admin'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const classId = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data.id;
  const other = (await call('class.create_space', { tenantId, title: 'Physics B' }, 'u')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId }, 't')).value.data;
  const invB = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: other }, 'u')).value.data;
  const L = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const enrol = {};
  for (const p of L) enrol[p] = (await call('enrol.accept_invitation', { code: inv.code }, p)).value.data.enrolmentId;
  enrol.x = (await call('enrol.accept_invitation', { code: invB.code }, 'x')).value.data.enrolmentId;
  ok(L.every(p => enrol[p]) && enrol.x, 'seven learners join Physics A, x joins Physics B');
  const contracts = {};
  const shareTerms = { subjects: ['phys'], types: ['answer.given'], detail: 'raw', from: '2027-02-01T00:00:00Z' };
  for (const p of [...L.slice(0, 6), 'x']) {
    const asker = p === 'x' ? 'u' : 't';
    const sc = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: enrol[p], terms: shareTerms }, asker)).value.data;
    await call('iam.record_consent', { tenantId, learnerId: p, purpose: 'learning_data', textVersion: 'learning_data@2027-02-01' }, p);
    await call('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, p);
    contracts[p] = sc.id;
  }

  // four lessons of Physics A (the 2nd, 4th, 6th and 8th) and one of Physics B; plans: P1 with retrieval practice (lessons 1
  // and 2), P2 with specific praise (lessons 3 and 4), P3 without a class
  const lesson = async (by, cls, id, at) =>
    store.transact(by, tx =>
      tx.lessons.openLesson({
        id,
        tenantId,
        classId: cls,
        startsAt: at,
        title: null,
        lateAfterMinutes: 10,
        checkInUntil: null,
        qrSecret: 'k'.repeat(32),
        openedBy: by,
        openedAt: at,
        revision: 1,
      }),
    );
  const LS = ['al_lesson01', 'al_lesson02', 'al_lesson03', 'al_lesson04'];
  const AT = [D(2), D(4), D(6), D(8)];
  for (const [i, id] of LS.entries()) await lesson('t', classId, id, AT[i]);
  await lesson('u', other, 'al_lessonb1', D(3));
  const plan = async (by, id, cls, terms) =>
    store.transact(by, tx =>
      tx.plans.createPlan({
        id,
        tenantId,
        classId: cls,
        reteachId: null,
        title: 'Forces',
        subject: 'phys',
        release: '1.3.0',
        minutes: 45,
        outcomes: [],
        phases: [],
        pedagogy: { terms, template: null, variants: [] },
        status: 'draft',
        aiRef: null,
        aiRejected: false,
        madeBy: by,
        madeAt: D(1, 12),
        updatedAt: D(1, 12),
        revision: 1,
        publishedBy: null,
        publishedAt: null,
        archivedAt: null,
      }),
    );
  await plan('t', 'lp_planone1', classId, { principle: ['testing-effect-retrieval-practice'] });
  await plan('t', 'lp_plantwo1', classId, { technique: ['specific-praise'] });
  await plan('t', 'lp_planthree', null, { technique: ['specific-praise'] });
  await plan('u', 'lp_planbee1', other, { technique: ['specific-praise'] });

  // the answers: on each lesson's day a–f answer its item (a–e the same wrong option on lessons 3 and 4); about a week after
  // lessons 1 and 2, a–f answer the item again
  let k = 0;
  const answer = (item, right, choice, at) => {
    k++;
    return {
      eventId: `ev_${String(k).padStart(4, '0')}`,
      type: 'answer.given',
      subject: 'phys-s01',
      item,
      day: new Date(at).toISOString().slice(0, 10),
      hlc: `${String(at).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev`,
      data: { ok: right, ...(choice !== null ? { choice } : {}) },
    };
  };
  const byLearner = {};
  for (const [i, at] of AT.entries())
    for (const [j, p] of L.slice(0, 6).entries()) {
      const wrong = i >= 2 ? p !== 'f' : j < 2;
      (byLearner[p] ??= []).push(answer(`q${i + 1}`, !wrong, wrong ? 1 : 0, at + 60_000 + j));
      if (i < 2) byLearner[p].push(answer(`q${i + 1}`, j !== 0, j !== 0 ? 0 : 2, at + 6 * 86_400_000 + j));
    }
  now = D(12, 9);
  for (const p of L.slice(0, 6)) {
    byLearner[p].sort((a, b) => (a.hlc < b.hlc ? -1 : 1));
    ok(code(await call('learn.share_events', { tenantId, contractId: contracts[p], events: byLearner[p] }, p)) === 'ok', `${p} shares`);
  }
  await call('learn.share_events', { tenantId, contractId: contracts.x, events: [answer('q9', false, 1, D(3, 11))] }, 'x');

  /* ── record_reflection ───────────────────────────────────────────────────────────────────────────────────────── */
  const NOTE = 'secret-note-only-for-me';
  const rec = (input, p = 't') => call('tdev.record_reflection', { tenantId, ...input }, p);
  const r1 = await rec({ lessonId: LS[0], planId: 'lp_planone1', went: 'as_planned', next: 'keep', note: `  ${NOTE}  ` });
  ok(code(r1) === 'ok', `t reflects on lesson 1 (${why(r1)})`);
  const v1 = r1.value.data;
  ok(
    v1.revision === 1 && v1.classId === classId && v1.terms.join() === 'testing-effect-retrieval-practice' && v1.note === NOTE,
    'two taps and a note, on the lesson, its class and the plan’s terms',
  );
  ok(code(await rec({ lessonId: LS[1], planId: 'lp_planone1', went: 'partly', next: 'adjust' })) === 'ok', 'lesson 2');
  ok(code(await rec({ lessonId: LS[2], planId: 'lp_plantwo1', went: 'not_as_planned', next: 'change' })) === 'ok', 'lesson 3');
  ok(code(await rec({ lessonId: LS[3], planId: 'lp_plantwo1', went: 'not_as_planned', next: 'change' })) === 'ok', 'lesson 4');
  const again = await rec({ lessonId: LS[0], went: 'partly', next: 'adjust', note: NOTE, expectedRevision: 1 });
  ok(
    code(again) === 'ok' && again.value.data.id === v1.id && again.value.data.revision === 2 && again.value.data.planId === 'lp_planone1',
    'one reflection per lesson: recording again replaces it, revision 2, the plan kept',
  );
  ok(code(await rec({ lessonId: LS[0], went: 'partly', next: 'keep', expectedRevision: 1 })) === 'state.stale_revision', 'a stale revision is refused');
  ok(why(await rec({ lessonId: LS[0], planId: 'lp_plantwo1', went: 'partly', next: 'keep' })) === 'plan_changed', 'its plan does not change');
  const p3 = await rec({ planId: 'lp_planthree', taughtAt: '2027-02-05T10:00:00Z', went: 'as_planned', next: 'keep' });
  ok(code(p3) === 'ok' && p3.value.data.classId === undefined, 'a plan of their own, taught without a lesson here');
  ok(why(await rec({ went: 'partly', next: 'keep' })) === 'lesson_or_plan', 'a reflection is on a lesson or a plan');
  ok(
    why(await rec({ planId: 'lp_planthree', taughtAt: '2027-03-01T10:00:00Z', went: 'partly', next: 'keep' })) === 'not_yet_taught',
    'not before it is taught',
  );
  ok(code(await rec({ lessonId: LS[0], went: 'partly', next: 'keep', note: 'x'.repeat(501) })) === 'input.invalid', 'a note has 500 characters at most');
  const refused = await rec({ lessonId: LS[0], went: 'partly', next: 'keep' }, 'u');
  ok(code(refused) === 'state.not_found', 'another teacher reflects on no lesson of t’s: they do not even see it');
  ok(
    code(await rec({ planId: 'lp_plantwo1', taughtAt: '2027-02-05T10:00:00Z', went: 'partly', next: 'keep' }, 'u')) === 'state.not_found',
    'nor on t’s plan',
  );
  const owner = await rec({ lessonId: LS[0], went: 'partly', next: 'keep' }, 'o');
  ok(code(owner) === 'auth.forbidden' && why(owner) === 'not_teacher', `the owner sees the lesson and may not reflect on it (${why(owner)})`);
  ok(code(await rec({ lessonId: 'al_lessonb1', planId: 'lp_planbee1', went: 'partly', next: 'keep' }, 'u')) === 'ok', 'u reflects on their own lesson');
  ok(code(await rec({ lessonId: LS[0], went: 'partly', next: 'keep' }, 'a')) === 'auth.forbidden', 'a learner reflects on nothing');
  ok(code(await rec({ lessonId: LS[0], went: 'partly', next: 'keep' }, 'zz')) === 'state.not_found', 'nor does someone outside');
  ok(code(await rec({ lessonId: 'al_nolesson1', went: 'partly', next: 'keep' })) === 'state.not_found', 'no such lesson');

  /* ── list_taught_lessons ─────────────────────────────────────────────────────────────────────────────────────── */
  const taught = await call('tdev.list_taught_lessons', { tenantId }, 't');
  ok(code(taught) === 'ok', `t lists the lessons they taught (${why(taught)})`);
  const TL = taught.value.data.lessons;
  ok(
    TL.map(x => x.lessonId).join() === [...LS].reverse().join() && TL.every(x => x.classId === classId && x.classTitle),
    `the lessons of the classes t teaches, the newest first, with their class (${TL.map(x => x.lessonId).join()})`,
  );
  ok(TL.every(x => x.reflection && x.reflection.lessonId === x.lessonId), 'each with t’s reflection on it');
  ok(TL.find(x => x.lessonId === LS[0])?.reflection?.note === NOTE, 'and t’s own note');
  const short = (await call('tdev.list_taught_lessons', { tenantId, days: 6 }, 't')).value.data.lessons;
  ok(short.map(x => x.lessonId).join() === [LS[3], LS[2]].join(), `the days asked for only (${short.map(x => x.lessonId).join()})`);
  const uTaught = (await call('tdev.list_taught_lessons', { tenantId }, 'u')).value.data.lessons;
  ok(uTaught.map(x => x.lessonId).join() === 'al_lessonb1' && !JSON.stringify(uTaught).includes(NOTE), 'another teacher: only their own lesson');
  const oTaught = await call('tdev.list_taught_lessons', { tenantId }, 'o');
  ok(code(oTaught) === 'ok' && oTaught.value.data.lessons.length === 0, 'the owner, who teaches no class here: none, no note');
  ok(code(await call('tdev.list_taught_lessons', { tenantId }, 'a')) === 'auth.forbidden', 'a learner gets none');
  ok(code(await call('tdev.list_taught_lessons', { tenantId, days: 32 }, 't')) === 'input.invalid', 'at most 31 days');

  /* ── get_insights ────────────────────────────────────────────────────────────────────────────────────────────── */
  const ins = await call('tdev.get_insights', { tenantId }, 't');
  ok(code(ins) === 'ok', `t reads their insights (${why(ins)})`);
  const I = ins.value.data;
  ok(I.notice === NOT_A_CAUSE_KEY && I.indications.every(x => x.notice === NOT_A_CAUSE_KEY), 'every indication: an indication, not a cause');
  // the lead counts the lessons and the classes of the same set: the four lessons of the class t teaches, not the
  // reflection on a plan taught without a lesson here (review R1-09; it counts among the taps below)
  ok(I.classes === 1 && I.lessons === 4, `from the one class, its four lessons reflected on (${I.classes}, ${I.lessons})`);
  const shown = I.indications.filter(x => x.shown);
  const held = I.indications.filter(x => !x.shown);
  ok(shown.length > 0 && held.length > 0, `some shown (${shown.length}), some held back (${held.length})`);
  ok(
    shown.every(
      x =>
        x.comparison === 'with_vs_without' &&
        [x.with, x.without].every(s => s.n > 0 && s.lessons >= 2 && s.learners >= 5 && Array.isArray(s.range) && s.range[0] <= s.rate && s.rate <= s.range[1]) &&
        Array.isArray(x.differenceRange) &&
        x.differenceRange[0] <= x.difference &&
        x.difference <= x.differenceRange[1],
    ),
    'a shown indication carries its sample (lessons, learners, n), its interval and the difference’s',
  );
  ok(
    held.every(x => x.heldBack && x.with.rate === undefined && x.without.rate === undefined && x.difference === undefined && x.with.n === 0),
    'a held-back one shows no rate and no difference, only why',
  );
  const err = shown.find(x => x.term === 'testing-effect-retrieval-practice' && x.measure === 'errors');
  ok(err && err.with.rate < err.without.rate, `errors: fewer with retrieval practice here (${err?.with.rate} vs ${err?.without.rate})`);
  const kept = held.find(x => x.term === 'testing-effect-retrieval-practice' && x.measure === 'retention_7d');
  ok(kept?.heldBack === 'too_few_learners', `retention: no lesson without it was answered again, held back (${kept?.heldBack})`);
  ok(
    I.reflections.taps.lessons === 5 && I.reflections.taps.went.not_as_planned === 2 && I.reflections.byTerm.length === 2,
    'with the teacher’s own taps, also per term',
  );
  ok(I.reflections.recent.some(r => r.note === NOTE), 'their notes are theirs to read');
  const told = JSON.stringify(I);
  ok(!/"[a-gx]"/.test(told) && !told.includes('"q1"'), 'it names no learner and no exercise');
  const uIns = (await call('tdev.get_insights', { tenantId }, 'u')).value.data;
  ok(
    uIns.indications.length > 0 && uIns.indications.every(x => !x.shown && x.heldBack) && !JSON.stringify(uIns).includes(v1.id),
    `a class of one: everything held back with its reason (${[...new Set(uIns.indications.map(x => x.heldBack))].join(', ')})`,
  );

  /* ── get_weekly_suggestion ───────────────────────────────────────────────────────────────────────────────────── */
  const weekly = p => call('tdev.get_weekly_suggestion', { tenantId }, p);
  const w1 = await weekly('t');
  ok(code(w1) === 'ok', `t reads the week’s suggestion (${why(w1)})`);
  const W = w1.value.data;
  ok(W.week === '2027-W06' && W.timeZone === 'UTC' && W.weekStart === '2027-02-08T00:00:00.000Z', `the ISO week in UTC (${W.week}, ${W.timeZone})`);
  const S = W.suggestion;
  ok(
    S &&
      TRAINING_PATTERNS.includes(S.pattern) &&
      S.reason.code === S.pattern &&
      S.reason.key === `inst.tdev.advisor.reason.${S.pattern}` &&
      S.reason.evidence.size > 0 &&
      S.technique.term &&
      S.technique.unit.axis &&
      S.scenario.id &&
      S.scenario.title &&
      S.evidenceIds.length > 0 &&
      S.engineVersion === 'advisor@1.0.0',
    `one technique: a reason with its evidence, a term with its unit, a scenario (${S?.pattern} → ${S?.technique.term} / ${S?.scenario.id})`,
  );
  ok(
    S.decision.agent === 'advisor' && S.decision.rollout === 'observe_only' && S.decision.status === 'observed' && S.decision.outcome.measure === 'technique_taken_up',
    'decided by the L2 framework’s governor, observe only, its outcome measured',
  );
  ok(W.advisor.rollout === 'observe_only' && W.advisor.agent === 'advisor', 'the advisor as an agent of the framework');
  ok(!S.evidenceIds.some(id => /^[a-gx]$/.test(id)), 'its evidence names no learner');
  now = D(14, 22);
  const w2 = (await weekly('t')).value.data;
  ok(w2.suggestion?.id === S.id && JSON.stringify(w2.suggestion) === JSON.stringify(S), 'stable within the week');
  // more data in the week changes nothing until the next
  await rec({ lessonId: LS[3], went: 'as_planned', next: 'keep' });
  ok((await weekly('t')).value.data.suggestion?.id === S.id, 'whatever happens in the week');
  now = D(15, 9);
  const w3 = (await weekly('t')).value.data;
  ok(w3.week === '2027-W07' && w3.suggestion && w3.suggestion.id !== S.id, `a new week, a new suggestion (${w3.suggestion?.technique.term})`);
  const stored = await store.transact('t', tx => tx.reflect.suggestions(tenantId, 50));
  ok(stored.length === 2 && new Set(stored.map(s => s.week)).size === 2, 'kept: one record a week');
  ok(
    stored.every(s => s.engineVersion === 'advisor@1.0.0' && s.evidenceIds.length && s.createdAt && s.pattern && s.term),
    'each record: what, why, the evidence ids, the engine version, when',
  );
  ok(grades([I, W, w2, w3, uIns, stored, TL]).length === 0, `never a score, a grade or a rank (${grades([I, W, w3, stored]).join(', ')})`);
  const reflections = await store.transact('t', tx => tx.reflect.reflections(tenantId, { limit: 50 }));
  ok(grades(reflections).length === 0, 'not in the reflections either');

  // the outcome loop: t practises the term in a rehearsal of their own; two weeks on the advisor counts it, once
  const rh = await call('tdev.start_rehearsal', { tenantId, title: 'Practice', terms: [S.technique.term] }, 't');
  const later = D(15, 9) + 15 * 86_400_000;
  now = later;
  const w4 = (await weekly('t')).value.data;
  const first = (await store.transact('t', tx => tx.reflect.suggestion(tenantId, W.week)));
  ok(code(rh) === 'ok' && first?.outcome?.value === 1, `the outcome measured: taken up (${code(rh)}, ${JSON.stringify(first?.outcome)})`);
  ok(
    w4.history.length >= 2 &&
      w4.history[0].weekStart > w4.history[1].weekStart &&
      w4.history.some(h => h.week === W.week && h.outcome === 'taken_up' && h.technique.term === S.technique.term && h.scenario.title),
    `the earlier weeks, the newest first, each with what came of it (${w4.history.map(h => h.week + ':' + h.outcome).join(', ')})`,
  );
  ok(W.history.length === 0 && !w4.history.some(h => h.week === w4.week), 'this week is never in its own history');
  ok(w4.advisor.measured >= 1, `the advisor's outcomes counted (${w4.advisor.measured} measured, ${w4.advisor.followed} followed)`);

  /* ── nobody else ─────────────────────────────────────────────────────────────────────────────────────────────── */
  for (const [p, what] of [
    ['u', 'another teacher'],
    ['o', 'the owner'],
    ['h', 'the head teacher (an admin)'],
  ]) {
    const a = await call('tdev.get_insights', { tenantId }, p);
    const b = await weekly(p);
    const theirs = JSON.stringify([a.ok ? a.value.data : null, b.ok ? b.value.data : null]);
    ok(a.ok && b.ok && !theirs.includes(v1.id) && !theirs.includes(S.id) && !theirs.includes(NOTE), `${what} reads only their own`);
    ok(code(await call('tdev.get_insights', { tenantId, personId: 't' }, p)) === 'input.invalid', `${what} cannot ask for t’s`);
    const rows = await store.transact(p, tx => tx.reflect.reflections(tenantId, { limit: 50 }));
    const advice = await store.transact(p, tx => tx.reflect.suggestions(tenantId, 50));
    ok(rows.every(r => r.personId === p) && advice.every(s => s.personId === p), `${what}’s store gives back no row of t’s, not even a count`);
  }
  for (const op of ['tdev.get_insights', 'tdev.get_weekly_suggestion']) {
    ok(code(await call(op, { tenantId }, 'a')) === 'auth.forbidden', `${op}: a learner gets none`);
    ok(code(await call(op, { tenantId }, 'zz')) === 'state.not_found', `${op}: nor someone outside`);
  }

  /* ── ids only: the events and the audit log ──────────────────────────────────────────────────────────────────── */
  const evs = outbox.rows().map(r => r.event).filter(e => e.type === 'noema.tdev.ReflectionRecorded.v1');
  ok(evs.length >= 7, `an event for every reflection recorded (${evs.length})`);
  ok(
    evs.every(e => Object.keys(e.data).every(x => ['tenantId', 'reflectionId', 'classId', 'lessonId', 'planId', 'revision'].includes(x))),
    'ReflectionRecorded carries ids only',
  );
  const all = JSON.stringify(outbox.rows());
  ok(!all.includes(NOTE) && !all.includes('not_as_planned') && !all.includes('"went"'), 'no note and no tap in any event');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }));
  ok(!JSON.stringify(audit).includes(NOTE), 'no note in the audit log');
  ok(
    audit.filter(r => r.action.startsWith('tdev.')).every(r => r.outcome === 'denied'),
    'of reflection and the advisor, only refusals are logged',
  );
  ok(audit.some(r => r.action === 'tdev.record_reflection' && r.reasons.includes('not_teacher')), 'the owner’s refusal is');

  /* ── switched off: refused, the data kept ────────────────────────────────────────────────────────────────────── */
  ok(code(await call('org.set_feature', { tenantId, feature: 'tdev', enabled: false }, 'o')) === 'ok', 'the owner switches training off');
  for (const [op, input] of [
    ['tdev.record_reflection', { lessonId: LS[1], went: 'partly', next: 'keep' }],
    ['tdev.get_insights', {}],
    ['tdev.get_weekly_suggestion', {}],
  ]) {
    const r = await call(op, { tenantId, ...input }, 't');
    ok(code(r) === 'auth.forbidden' && why(r) === 'switched_off', `${op}: switched_off`);
  }
  ok(code(await call('org.set_feature', { tenantId, feature: 'tdev', enabled: true }, 'o')) === 'ok', 'and on again');
  const back = (await weekly('t')).value.data;
  const backIns = (await call('tdev.get_insights', { tenantId }, 't')).value.data;
  ok(back.suggestion?.id === w4.suggestion?.id && backIns.reflections.taps.lessons === 5, 'the data were kept');

  /* ── the export has them, the head teacher none ──────────────────────────────────────────────────────────────── */
  ok(code(await call('audit.request_export', { tenantId, subjectId: 't' }, 'h')) === 'auth.forbidden', 'the head teacher exports nothing of t’s');
  const exp = await call('audit.request_export', { tenantId, subjectId: 't' }, 't');
  ok(code(exp) === 'ok' && (await worker.runJob()), 't exports their own data');
  const doc = (await call('jobs.get', { id: exp.value.data.id }, 't')).value.data.result;
  ok(doc.parts.tdev_reflections?.length === 5 && doc.parts.tdev_reflections.some(r => r.note === NOTE), 'with their reflections and notes');
  ok(doc.parts.tdev_advisor_suggestions?.length >= 2, 'and the advisor’s records');

  console.log(`advisor_proposals: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
