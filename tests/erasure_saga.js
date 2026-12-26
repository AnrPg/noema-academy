#!/usr/bin/env node
/* The gate of plan M2-RET (docs/adr/023): an erasure reaches every context and leaves only anonymised aggregates.
   Over the operations and the worker (memory adapters): a learner with a membership, relations, consents, an under-age
   mark, a guardian request and a job asks to be erased; the saga runs one step per context, and afterwards nothing a
   member can read names the learner: the consents stay as proof under an id linked to nobody, the job is gone, the
   receipt lists what each context did and kept, and ErasureCompleted is in the outbox. A saga cut off half way resumes
   without redoing a step. Then: who may ask (never for an active owner), the export job (the person's own document),
   the retention periods (any member reads, a manager sets within the legal range) and the sweep.
   (The same rules on PostgreSQL are checked by tests/rls_isolation.py.)
   Usage: node --experimental-strip-types --no-warnings tests/erasure_saga.js */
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
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleJobOperations } = await src('features/platform/application/jobs.ts');
  const ret = await src('features/compliance/application/retention.ts');
  const { createWorker } = await src('composition/noema-worker.ts');
  const { discardTracer } = await src('adapters/otel/tracer.ts');
  const { memoryOutbox, memoryQueue, memoryInbox, memoryJobStore, memoryPlatformTx } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { ERASURE_CONTEXTS, erasedId, EXPORT_FORMAT, EXPORT_PARTS, RETENTION_CATEGORIES } = await src('contracts/retention.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2026, 11, 23, 10);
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
  handleAccessOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleConsentOperations(bus, deps);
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
  worker.subscribe(ret.ERASURE_SUBSCRIBER, ret.erasureSaga({ transact: store.transact, now: clock, newId }));
  worker.handleJob('audit.request_export', ret.exportJob({ transact: store.transact, now: clock }));

  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read', 'audit:write', 'jobs:read'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const code = r => (r.ok ? 'ok' : r.error.code);

  // a tutor's practice: owner o, admin a, teacher t of l, learners l, m, k, guardian g of l; x is outside
  const tenantId = (await bus.call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, who('o'))).value.data.id;
  const add = (personId, role) =>
    store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  for (const [p, r] of [['a', 'admin'], ['t', 'teacher'], ['l', 'learner'], ['m', 'learner'], ['k', 'learner'], ['g', 'guardian']]) await add(p, r);
  const relate = (subjectId, relation, objectId) =>
    store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId, relation, objectId, createdBy: 'o', createdAt: now }));
  await relate('g', 'guardian_of', 'l');
  await relate('t', 'teacher_of', 'l');
  await relate('t', 'teacher_of', 'm');

  // what the server holds about l
  ok(code(await bus.call('iam.request_guardian_consent', { tenantId, learnerId: 'l', guardianId: 'g', purposes: ['media'] }, who('o'))) === 'ok', 'l is marked under age, g is asked');
  ok(code(await bus.call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'media', textVersion: 'media@2026-12-23' }, who('g'))) === 'ok', 'g consents for l');
  await jobs.create({ id: 'job_l1', operation: 'jobs.example', owner: 'l', tenant: tenantId, input: {} }, now);
  // g exports l's data (a guardian of a learner under age): the whole record, which g could not read row by row
  const gx = await bus.call('audit.request_export', { tenantId, subjectId: 'l' }, who('g'));
  ok(code(gx) === 'ok' && (await worker.runJob()), 'g exports l’s data');
  const gdoc = (await bus.call('jobs.get', { id: gx.value.data.id }, who('g'))).value.data.result;
  ok(gdoc.membership && gdoc.membership.roles.includes('learner') && gdoc.relations.length === 2, 'with l’s membership and every relation naming l');

  // who may ask
  const erase = (subjectId, asker) => bus.call('audit.request_erasure', { tenantId, subjectId }, who(asker));
  ok(code(await erase('l', 't')) === 'auth.forbidden', 'a teacher may not erase a learner');
  ok(code(await erase('l', 'm')) === 'auth.forbidden', 'nor another learner');
  ok(code(await erase('x', 'x')) === 'state.not_found', 'an outsider learns nothing');
  ok(code(await erase('o', 'a')) === 'input.constraint', 'an active owner hands the tenant over first');

  // the gate: g erases l (a guardian acts for a learner under age)
  const asked = await erase('l', 'g');
  ok(code(asked) === 'ok' && asked.value.data.status === 'requested' && asked.value.receipt.events.length === 1, 'g asks (ErasureRequested)');
  const requestId = asked.value.data.requestId;
  const r = await worker.tick();
  ok(r.consumed >= 1, 'the worker runs the saga');
  const receipt = (await bus.call('audit.get_erasure', { tenantId, requestId }, who('g'))).value.data;
  ok(receipt.status === 'done' && receipt.pending.length === 0, 'the erasure is done, no context pending');
  ok(ERASURE_CONTEXTS.every(c => receipt.steps.some(s => s.context === c)), 'every context ran its step');
  const step = c => receipt.steps.find(s => s.context === c);
  ok(step('identity').erased.memberships === 1 && step('identity').erased.relations === 2, 'identity: the membership and both relations are gone');
  ok(step('consent').anonymised.consents === 1 && step('consent').erased.under_age === 1 && step('consent').erased.guardian_requests === 1, 'consent: kept anonymised, mark and request gone');
  ok(step('platform').erased.jobs === 2 && (await jobs.get('job_l1')) === null && (await jobs.get(gx.value.data.id)) === null, 'platform: l’s job and g’s export of l are gone');
  ok(receipt.subjectId !== 'l' && receipt.requestedBy === 'g', 'the receipt names l no more (g asked)');
  ok(step('audit').retained.length === 1 && step('consent').retained.length === 1 && step('oversight').retained.length === 1, 'the receipt says what was kept and why');

  // nothing a member can read names l any more
  ok(code(await bus.call('org.get_tenant', { id: tenantId }, who('l'))) === 'state.not_found', 'l is no longer a member');
  const seen = (await bus.call('iam.get_consents', { tenantId, learnerId: 'l' }, who('o'))).value.data;
  ok(seen.history.length === 0 && !seen.underAge && seen.requests.length === 0, 'no consent, mark or request names l');
  const proof = await store.transact('o', tx => tx.consent.list(tenantId, erasedId(requestId)));
  ok(proof.length === 1 && proof[0].givenBy === 'g' && proof[0].subjectId === erasedId(requestId), 'the consent stays as proof, linked to nobody');
  const rels = await store.transact('o', tx => tx.access.relations(tenantId));
  ok(!rels.some(x => x.subjectId === 'l' || x.objectId === 'l') && rels.some(x => x.objectId === 'm'), 'no relation names l; others stay');
  const events = (await outbox.pending(100)).map(row => row.event);
  const types = events.map(e => e.type);
  ok(types.includes('noema.audit.ErasureCompleted.v1'), 'ErasureCompleted is in the outbox');
  const completed = events.find(e => e.type === 'noema.audit.ErasureCompleted.v1');
  ok(completed && JSON.stringify(completed.data).indexOf('"l"') < 0, 'the event carries ids of the request only');

  // a saga cut off half way resumes without redoing a step
  const askedK = await erase('k', 'a');
  const kId = askedK.value.data.requestId;
  const first = await store.transact('a', tx => tx.retention.eraseStep(kId, 'consent', now));
  now += 1000;
  await worker.tick();
  const kr = (await bus.call('audit.get_erasure', { tenantId, requestId: kId }, who('a'))).value.data;
  ok(kr.status === 'done' && kr.steps.find(s => s.context === 'consent').at === new Date(now - 1000).toISOString(), 'resumed: the step done before keeps its time');
  ok(first && kr.steps.find(s => s.context === 'identity').erased.memberships === 1, 'and the rest ran once');
  ok(code(await bus.call('audit.get_erasure', { tenantId, requestId: kId }, who('t'))) === 'state.not_found', 'a teacher does not see the receipt');

  // export: the person's own document
  const exp = await bus.call('audit.request_export', { tenantId, subjectId: 'm' }, who('m'));
  ok(code(exp) === 'ok' && exp.value.receipt.events.length === 1, 'm asks for an export (a job; DataExportRequested)');
  ok(code(await bus.call('audit.request_export', { tenantId, subjectId: 'm' }, who('t'))) === 'auth.forbidden', 'a teacher may not export a learner');
  ok(await worker.runJob(), 'the worker runs the export job');
  const job = (await bus.call('jobs.get', { id: exp.value.data.id }, who('m'))).value.data;
  ok(job.state === 'done' && job.result.format === EXPORT_FORMAT && job.result.subjectId === 'm', 'the job’s result is the export document');
  ok(job.result.membership.roles.includes('learner') && job.result.relations.length === 1, 'with m’s membership and relation');
  ok(EXPORT_PARTS.every(k => Array.isArray(job.result.parts[k])), 'and every other context’s part (noema.export/v2)');
  ok(code(await bus.call('jobs.get', { id: exp.value.data.id }, who('t'))) === 'state.not_found', 'only m reads it');

  // retention periods
  const periods = (await bus.call('audit.get_retention', { tenantId }, who('m'))).value.data.categories;
  ok(periods.length === RETENTION_CATEGORIES.length && periods.every(c => c.days === c.defaultDays && c.basis), 'every member reads the periods (defaults, with the legal basis)');
  const set = (category, days, asker) => bus.call('audit.set_retention', { tenantId, category, days }, who(asker));
  ok(code(await set('withdrawn_consents', 400, 't')) === 'auth.forbidden', 'a teacher does not set them');
  ok(code(await set('audit_log', 30, 'a')) === 'input.constraint', 'not below the legal minimum');
  const changed = await set('withdrawn_consents', 400, 'a');
  ok(code(changed) === 'ok' && changed.value.receipt.events.length === 1, 'a manager sets one (SettingChanged)');
  ok((await bus.call('audit.get_retention', { tenantId }, who('m'))).value.data.categories.find(c => c.id === 'withdrawn_consents').days === 400, 'in force for everyone');

  // the sweep: a withdrawn consent older than the tenant's period goes
  await bus.call('iam.record_consent', { tenantId, learnerId: 'm', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, who('m'));
  await bus.call('iam.withdraw_consent', { tenantId, learnerId: 'm', purpose: 'learning_data' }, who('m'));
  ok((await ret.sweepRetention(store.transact, now + 100 * DAY, 'w1')).withdrawn_consents === 0, 'within the period it stays');
  ok((await ret.sweepRetention(store.transact, now + 401 * DAY, 'w1')).withdrawn_consents === 1, 'after it, the sweep deletes it');

  // a learner erasing themselves: the completion is audited although their membership ends with it
  const self = await erase('m', 'm');
  await worker.tick();
  ok((await bus.call('audit.get_erasure', { tenantId, requestId: self.value.data.requestId }, who('o'))).value.data.status === 'done', 'm erases themselves');
  const ends = (await bus.call('audit.search', { tenantId, limit: 500 }, who('o'))).value.data.entries.filter(e => e.action === 'audit.erasure_completed');
  ok(ends.length === 3 && ends.some(e => e.target === self.value.data.requestId && e.actorId === 'm'), 'every completion is audited, m’s own too');

  // S1-13: a manager who asked and left before the saga ran: the request still closes, recorded by service:erasure
  await add('q', 'learner');
  await add('b', 'admin');
  const byB = await erase('q', 'b');
  const qId = byB.value.data.requestId;
  ok(await store.transact('o', tx => tx.tenancy.endMembership(tenantId, 'b', now)), 'b leaves the tenant before the saga runs');
  await worker.tick();
  const qr = (await bus.call('audit.get_erasure', { tenantId, requestId: qId }, who('o'))).value.data;
  ok(qr.status === 'done', 'the erasure b asked for is done all the same');
  const qEnd = (await bus.call('audit.search', { tenantId, limit: 500 }, who('o'))).value.data.entries.find(e => e.action === 'audit.erasure_completed' && e.target === qId);
  ok(qEnd && qEnd.actorId === 'service:erasure' && qEnd.actorKind === 'service', 'its completion is recorded by service:erasure');
  // a stopped request is run again (audit.resume_erasure); a closed one is not
  await add('v', 'learner');
  const byV = await erase('v', 'v');
  const vId = byV.value.data.requestId;
  ok(code(await bus.call('audit.resume_erasure', { tenantId, requestId: vId }, who('t'))) === 'state.not_found', 'a teacher cannot resume it');
  const resumed = await bus.call('audit.resume_erasure', { tenantId, requestId: vId }, who('a'));
  ok(code(resumed) === 'ok' && resumed.value.receipt.events.length === 1, 'a manager resumes an open request (ErasureRequested again)');
  await worker.tick();
  ok((await bus.call('audit.get_erasure', { tenantId, requestId: vId }, who('o'))).value.data.status === 'done', 'it ends once, whichever message runs first');
  ok(code(await bus.call('audit.resume_erasure', { tenantId, requestId: vId }, who('a'))) === 'input.constraint', 'a closed request is not resumed');

  // all of it in the audit log, and the chain holds
  const log = (await bus.call('audit.search', { tenantId, limit: 500 }, who('o'))).value.data.entries.map(e => `${e.action}:${e.outcome}`);
  for (const want of ['audit.request_erasure:ok', 'audit.request_erasure:denied', 'audit.set_retention:denied', 'audit.erasure_completed:ok', 'audit.request_export:ok', 'audit.set_retention:ok'])
    ok(log.includes(want), `audited: ${want}`);
  ok((await bus.call('audit.verify_chain', { tenantId }, who('o'))).value.data.ok, 'the audit chain holds');

  console.log(fails ? `${fails} FAILED (${passes} passed)` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
