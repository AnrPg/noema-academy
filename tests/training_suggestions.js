#!/usr/bin/env node
// Gate of plan LX-TDX (docs/adr/063): from the class to training, over the operation bus, in memory. The class picture's
// patterns (docs/adr/047, k-anonymous: a cell under 5 learners is never counted) in the classes a teacher teaches become
// private training suggestions — which kinds of pattern, in how many classes, and the scenarios that practise them —
// with the teacher's own diagnostic profile. A suggestion is worked out when asked and never stored: it reaches no third
// person — not another teacher, not the head teacher or an admin, not the audit log or its export beyond ids — and it
// names no learner and no exercise.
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

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { handleInsightOperations } = await src('features/analytics/application/insight.ts');
  const { handleTrainingOperations } = await src('features/teacher-dev/application/training.ts');
  const { teachingEngines } = await src('engines/teaching/index.ts');
  const { handleJobOperations } = await src('features/platform/application/jobs.ts');
  const ret = await src('features/compliance/application/retention.ts');
  const { createWorker } = await src('composition/noema-worker.ts');
  const { discardTracer } = await src('adapters/otel/tracer.ts');
  const { memoryQueue, memoryInbox, memoryJobStore, memoryPlatformTx } = await src('adapters/memory/dispatch.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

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
  handleAuditOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleShareOperations(bus, deps);
  handleInsightOperations(bus, deps);
  handleTrainingOperations(bus, { ...deps, engines: teachingEngines() });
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
  // the catalogue's store: the person's own proposals to it are part of their export (phase-3 review S1-16)
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const pedagogy = memoryPedagogyTx(memoryPedagogyCatalog(), outbox);
  const proposal = (id, by) => ({
    id,
    release: '1.0.0',
    target: 'term',
    targetId: 'wait-time',
    field: 'name',
    proposed: 'Thinking time',
    reason: 'its usual name',
    lang: 'en',
    proposedBy: by,
    proposedAt: now,
    status: 'proposed',
  });
  await pedagogy(tx => tx.catalog.propose(proposal('pc_tprop001', 't')));
  await pedagogy(tx => tx.catalog.propose(proposal('pc_uprop001', 'u')));
  worker.handleJob('audit.request_export', ret.exportJob({ transact: store.transact, now: clock, catalog: pedagogy }));
  const SC = [
    'org:read',
    'org:write',
    'iam:read',
    'iam:write',
    'audit:read',
    'audit:write',
    'enrol:read',
    'enrol:write',
    'class:read',
    'class:write',
    'learn:read',
    'learn:write',
    'report:read',
    'plan:write',
    'tdev:read',
    'tdev:write',
    'jobs:read',
  ];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));

  // a school: owner o, teachers t (the class's) and u; learners a–g in t's class, x in u's; p is a's guardian
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['p', 'guardian'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await store.transact('o', tx =>
    tx.access.addRelation({ tenantId, subjectId: 'p', relation: 'guardian_of', objectId: 'a', createdBy: 'o', createdAt: now }),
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

  // every learner but g shares raw answers in physics; x shares with u's class
  const contracts = {};
  const terms = { subjects: ['phys'], types: ['answer.given'], detail: 'raw', from: '2027-02-01T00:00:00Z' };
  for (const p of [...L.slice(0, 6), 'x']) {
    const asker = p === 'x' ? 'u' : 't';
    const sc = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: enrol[p], terms }, asker)).value.data;
    await call('iam.record_consent', { tenantId, learnerId: p, purpose: 'learning_data', textVersion: 'learning_data@2027-02-01' }, p);
    ok(code(await call('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, p)) === 'ok', `${p} accepts`);
    contracts[p] = sc.id;
  }
  let k = 0;
  const answer = (subject, item, ok_, choice, t) => {
    k++;
    return {
      eventId: `ev_${String(k).padStart(4, '0')}`,
      type: 'answer.given',
      subject,
      item,
      day: new Date(t).toISOString().slice(0, 10),
      hlc: `${String(t).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev`,
      data: { ok: ok_, ...(choice !== null ? { choice } : {}) },
    };
  };
  const send = async (p, events) => {
    const r = await call('learn.share_events', { tenantId, contractId: contracts[p], events }, p);
    ok(code(r) === 'ok', `${p} shares ${events.length}`);
  };
  now = D(3, 18);
  const T = D(2);
  // q1: a–f right at last (b was wrong first, picking 2); q2: a–e give option 1, f is right; q3: only a–c answer (wrong, 3);
  // a also gets q4–q6 wrong (who needs help); x, in another class, gets q1 wrong
  for (const [i, p] of ['a', 'b', 'c', 'd', 'e', 'f'].entries()) {
    const ev = [];
    if (p === 'b') ev.push(answer('phys-s01', 'q1', false, 2, T + 1));
    ev.push(answer('phys-s01', 'q1', true, 0, T + 100 + i));
    ev.push(answer('phys-s01', 'q2', p === 'f', p === 'f' ? 0 : 1, T + 200 + i));
    if (['a', 'b', 'c'].includes(p)) ev.push(answer('phys-s01', 'q3', false, 3, T + 300 + i));
    if (p === 'a') for (const q of ['q4', 'q5', 'q6']) ev.push(answer('phys-s02', q, false, 1, T + 400));
    await send(p, ev);
  }
  await send('x', [answer('phys-s01', 'q1', false, 1, T + 500)]);

  // the head teacher h (a tenant admin) and the teacher's suggestions
  await store.transact('o', tx =>
    tx.tenancy.addMembership({ tenantId, personId: 'h', roles: ['admin'], status: 'active', createdAt: now, updatedAt: now }),
  );
  const sug = async p => call('tdev.get_training_suggestions', { tenantId }, p);
  const mine = await sug('t');
  ok(code(mine) === 'ok', 't reads their suggestions');
  const s = mine.value.data;
  const codes = s.suggestions.map(x => x.code);
  ok(s.classes === 1, `from the one class t teaches (${s.classes})`);
  ok(
    codes.join() === 'misconceptions_in_class,learners_need_help,first_steps',
    `the class's patterns and the first steps (${codes.join(', ')})`,
  );
  const mis = s.suggestions.find(x => x.code === 'misconceptions_in_class');
  ok(
    mis.classes === 1 && mis.cells === 1 && mis.scenarios.every(x => x.id && x.title),
    'one class, one cell; with the scenarios that practise it',
  );
  ok(
    mis.scenarios.some(x => x.id === 'decimals-larger'),
    'a diagnosis of a virtual learner',
  );
  const told = JSON.stringify(s);
  ok(!/"[a-gx]"/.test(told) && !told.includes('q2') && !told.includes('phys'), 'it names no learner, no exercise and no subject');
  const el = (await call('tdev.get_training_suggestions', { tenantId, locale: 'ru' }, 't')).value.data;
  ok(el.suggestions[0].scenarios[0].title !== mis.scenarios[0].title, 'the scenarios’ titles in the language asked');

  { // the window: answers older than 8 weeks no longer suggest anything (SUGGESTION_WINDOW_MS, round 2 S2-R2-12)
    const { SUGGESTION_WINDOW_MS } = await src('features/teacher-dev/application/training.ts');
    const was = now;
    now = T + SUGGESTION_WINDOW_MS;
    const inside = (await sug('t')).value.data.suggestions.map(x => x.code);
    now = T + 501 + SUGGESTION_WINDOW_MS;
    const late = (await sug('t')).value.data.suggestions.map(x => x.code);
    now = was;
    ok(inside.includes('misconceptions_in_class') && inside.includes('learners_need_help'), `on the window's last day the pattern still suggests (${inside.join(', ')})`);
    ok(late.join() === 'first_steps', `8 weeks later an old pattern suggests nothing (${late.join(', ')})`);
  }

  // the diagnostic profile feeds them: a weak criterion becomes a suggestion
  const sim = (await call('tdev.start_simulation', { tenantId, scenarioId: 'decimals-larger', seed: 3 }, 't')).value.data;
  const s1 = (await call('tdev.act', { tenantId, simulationId: sim.id, choice: sim.view.bank[0].id }, 't')).value.data;
  const sub = await call(
    'tdev.submit_diagnosis',
    {
      tenantId,
      simulationId: sim.id,
      hypothesis: 'none',
      predictions: s1.view.reconstruction.map(() => 0),
      judgements: s1.view.judgements.map(() => true),
    },
    't',
  );
  ok(code(sub) === 'ok', 't diagnoses once');
  const after = (await sug('t')).value.data.suggestions.map(x => x.code);
  ok(
    after.some(c => c.startsWith('diagnostic_')) && !after.includes('first_steps'),
    `a weak criterion of the profile (${after.join(', ')})`,
  );

  // no third person
  for (const [p, what] of [
    ['u', 'another teacher'],
    ['o', 'the owner'],
    ['h', 'the head teacher (an admin)'],
  ]) {
    const r = await sug(p);
    const theirs = r.ok ? r.value.data : null;
    ok(
      theirs &&
        theirs.suggestions.every(x => !['misconceptions_in_class', 'stuck_items', 'learners_need_help'].includes(x.code)) &&
        theirs.suggestions.every(x => !x.code.startsWith('diagnostic_')),
      `${what} gets only their own (${theirs?.suggestions.map(x => x.code).join(', ')})`,
    );
    ok(code(await call('tdev.get_training_suggestions', { tenantId, personId: 't' }, p)) === 'input.invalid', `${what} cannot ask for t’s`);
    ok((await call('tdev.get_diagnostic_profile', { tenantId }, p)).value.data.diagnoses === 0, `${what} reads no profile of t’s`);
    ok(
      code(await call('tdev.get_simulation_view', { tenantId, simulationId: sim.id }, p)) === 'state.not_found',
      `${what} reads no run of t’s`,
    );
  }
  ok(code(await sug('a')) === 'auth.forbidden', 'a learner gets none');
  ok(code(await sug('zz')) === 'state.not_found', 'nor someone outside');

  // the audit log, its export and the events: ids only
  const words = ['misconceptions_in_class', 'stuck_items', 'learners_need_help', 'first_steps', 'diagnostic_'];
  const audit = await call('audit.search', { tenantId, limit: 500 }, 'o');
  ok(code(audit) === 'ok', 'the owner searches the audit log');
  const logged = JSON.stringify(audit.value.data);
  ok(
    words.every(w => !logged.includes(w)),
    'no suggestion in the audit log',
  );
  ok(
    !audit.value.data.entries.some(r => r.action === 'tdev.get_training_suggestions' && r.outcome === 'ok'),
    'reading one is not even logged',
  );
  const rows = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }));
  ok(
    rows.filter(r => r.action.startsWith('tdev.')).every(r => r.outcome === 'denied'),
    'of training, only refusals are',
  );
  const evs = JSON.stringify(outbox.rows().map(r => r.event));
  ok(
    words.every(w => !evs.includes(w)),
    'no suggestion in any event',
  );
  ok(!evs.includes('"hypothesis"') && !evs.includes('"none"'), 'nor what the diagnosis said');
  ok(
    code(await call('audit.request_export', { tenantId, subjectId: 't' }, 'h')) === 'auth.forbidden',
    'the head teacher exports nothing of t’s',
  );
  const exp = await call('audit.request_export', { tenantId, subjectId: 't' }, 't');
  ok(code(exp) === 'ok' && (await worker.runJob()), 't exports their own data');
  const doc = (await call('jobs.get', { id: exp.value.data.id }, 't')).value.data.result;
  ok(doc.parts.tdev_simulations.length === 1 && doc.parts.tdev_simulations[0].id === sim.id, 'with their runs');
  ok(
    doc.parts.pedagogy_corrections?.map(c => c.id).join() === 'pc_tprop001',
    'S1-16: with their own proposals to the pedagogy catalogue, nobody else’s',
  );
  ok(
    words.every(w => !JSON.stringify(doc).includes(w)),
    'and no suggestion: they are never stored',
  );
  ok(code(await call('jobs.get', { id: exp.value.data.id }, 'h')) === 'state.not_found', 'only t reads the export');

  console.log(`training_suggestions: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
