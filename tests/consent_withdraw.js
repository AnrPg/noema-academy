#!/usr/bin/env node
/* The gate of plan I1-CONS (docs/adr/023): withdrawing a consent stops the processing from the next event on.
   Over the operations (memory adapters): a learner consents, events about them are processed; a guardian withdraws,
   the next events are skipped; consent given again, processing resumes. Then: who may give, withdraw and read
   (a learner under the age of consent cannot consent for themselves, a guardian can; the mark lifts on its day),
   and the DPA (only the owner signs, once per version; every member sees it). Refusals and changes are audited.
   (The same rules on PostgreSQL are checked by tests/rls_isolation.py.)
   Usage: node --experimental-strip-types --no-warnings tests/consent_withdraw.js */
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
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleConsentOperations, withConsent } = await src('features/identity/application/consent.ts');
  const { consume } = await src('features/platform/application/dispatch.ts');
  const { memoryOutbox, memoryQueue, memoryInbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  let now = Date.UTC(2026, 11, 23, 10);
  let n = 0;
  const clock = () => now;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId: () => `id${String(++n).padStart(6, '0')}` };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleDpaOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read', 'audit:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const code = r => (r.ok ? 'ok' : r.error.code);
  const reason = r => (r.ok ? '' : r.error.params?.reason ?? '');

  // a tutor's practice: owner o, admin a, teacher t, learners l and m, guardian g of both; x is outside
  const tenantId = (await bus.call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, who('o'))).value.data.id;
  const add = (personId, role) =>
    store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  for (const [p, r] of [['a', 'admin'], ['t', 'teacher'], ['l', 'learner'], ['m', 'learner'], ['g', 'guardian']]) await add(p, r);
  for (const learner of ['l', 'm'])
    await store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: learner, createdBy: 'o', createdAt: now }));

  // the gate: processing of events about l, for the purpose learning_data
  const queue = memoryQueue(clock);
  const inbox = memoryInbox();
  await queue.ensure('class-insight');
  const processed = [], skipped = [];
  const handler = withConsent(async e => void processed.push(e.id), {
    transact: store.transact,
    reader: 't',
    purpose: 'learning_data',
    about: e => (e.data && e.data.learnerId ? { tenantId: e.tenantid, learnerId: e.data.learnerId } : null),
    skipped: e => skipped.push(e.id),
  });
  const send = id => queue.send('class-insight', { specversion: '1.0', id, source: '/noema/learn', type: 'noema.learn.AnswerGiven.v1', tenantid: tenantId, data: { learnerId: 'l' } });
  const pass = () => consume({ queue, inbox, now: clock }, 'class-insight', handler);

  await send('ev1');
  await pass();
  ok(processed.length === 0 && skipped.join() === 'ev1', 'without consent, an event about the learner is not processed');
  const given = await bus.call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, who('l'));
  ok(code(given) === 'ok' && given.value.data.basis === 'self' && given.value.receipt.events.length === 1, 'the learner consents for themselves (ConsentRecorded)');
  await send('ev2');
  await send('ev3');
  await pass();
  ok(processed.join() === 'ev2,ev3', 'with consent, events are processed');
  now += 1000;
  const gone = await bus.call('iam.withdraw_consent', { tenantId, learnerId: 'l', purpose: 'learning_data' }, who('g'));
  ok(code(gone) === 'ok' && gone.value.data.withdrawn.length === 1, 'the guardian withdraws it (ConsentWithdrawn)');
  await send('ev4');
  await send('ev5');
  await pass();
  ok(processed.join() === 'ev2,ev3' && skipped.join() === 'ev1,ev4,ev5', 'the next events after the withdrawal are not processed');
  now += 1000;
  await bus.call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, who('l'));
  await send('ev6');
  await pass();
  ok(processed.join() === 'ev2,ev3,ev6', 'consent given again: processing resumes');
  console.log(`  ✅ withdrawal stops the processing at the next event (${processed.length} processed, ${skipped.length} skipped)`);

  // who may give, withdraw and read
  ok(code(await bus.call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'media', textVersion: 'media@2026-12-23' }, who('t'))) === 'auth.forbidden', 'a teacher cannot consent for a learner');
  ok(code(await bus.call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'media', textVersion: 'media@2026-12-23' }, who('x'))) === 'state.not_found', 'an outsider learns nothing');
  ok(code(await bus.call('iam.withdraw_consent', { tenantId, learnerId: 'l', purpose: 'learning_data' }, who('o'))) === 'auth.forbidden', 'a manager cannot withdraw a learner’s consent');
  ok(code(await bus.call('iam.request_guardian_consent', { tenantId, learnerId: 'm', guardianId: 't', purposes: ['learning_data'] }, who('o'))) === 'input.constraint', 'the guardian asked must be a guardian of the learner');
  const ofAge = await bus.call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'media', textVersion: 'media@2026-12-23' }, who('g'));
  ok(code(ofAge) === 'auth.forbidden' && reason(ofAge) === 'of_age', 'a guardian does not consent for a learner who is not under age');
  ok(code(await bus.call('iam.request_guardian_consent', { tenantId, learnerId: 'm', guardianId: 'g', purposes: ['media'], adultOn: '2027-02-30' }, who('o'))) === 'input.invalid', 'adultOn must be a real day');
  const own = await bus.call('iam.request_guardian_consent', { tenantId, learnerId: 'l', guardianId: 'g', purposes: ['media'] }, who('l'));
  ok(code(own) === 'ok', 'a learner asks their guardian themselves (and marks themselves under age)');
  ok(code(await bus.call('iam.request_guardian_consent', { tenantId, learnerId: 'm', guardianId: 'g', purposes: ['learning_data'] }, who('t'))) === 'auth.forbidden', 'a teacher cannot ask a guardian');
  const req = await bus.call('iam.request_guardian_consent', { tenantId, learnerId: 'm', guardianId: 'g', purposes: ['learning_data', 'media'], adultOn: '2027-01-10' }, who('o'));
  ok(code(req) === 'ok' && /^gq_/.test(req.value.data.requestId), 'a manager marks m under age (until 2027-01-10) and asks the guardian (GuardianConsentRequested)');
  const self = await bus.call('iam.record_consent', { tenantId, learnerId: 'm', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, who('m'));
  ok(code(self) === 'auth.forbidden' && reason(self) === 'under_age', 'a learner under age cannot consent for themselves');
  const byG = await bus.call('iam.record_consent', { tenantId, learnerId: 'm', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, who('g'));
  ok(code(byG) === 'ok' && byG.value.data.basis === 'guardian', 'the guardian consents for them');
  const read = await bus.call('iam.get_consents', { tenantId, learnerId: 'm' }, who('m'));
  ok(code(read) === 'ok' && read.value.data.underAge && read.value.data.adultOn === '2027-01-10' && read.value.data.inForce.length === 1 && read.value.data.requests.length === 1, 'the learner reads their consents, mark and requests');
  ok(code(await bus.call('iam.get_consents', { tenantId, learnerId: 'm' }, who('o'))) === 'ok', 'a manager reads them');
  ok(code(await bus.call('iam.get_consents', { tenantId, learnerId: 'm' }, who('t'))) === 'auth.forbidden', 'a teacher does not');
  ok(code(await bus.call('iam.get_consents', { tenantId, learnerId: 'm' }, who('x'))) === 'state.not_found', 'an outsider learns nothing');
  now = Date.UTC(2027, 0, 10, 9);
  const grown = await bus.call('iam.record_consent', { tenantId, learnerId: 'm', purpose: 'media', textVersion: 'media@2026-12-23' }, who('m'));
  ok(code(grown) === 'ok' && grown.value.data.basis === 'self', 'from the day they come of age, the learner consents for themselves');
  ok(!(await bus.call('iam.get_consents', { tenantId, learnerId: 'm' }, who('m'))).value.data.underAge, '… and is no longer shown under age');

  // the DPA
  ok(!(await bus.call('audit.get_dpa', { tenantId }, who('t'))).value.data.signed, 'not signed yet');
  const sign = v => bus.call('audit.sign_dpa', { tenantId, textVersion: v, signerName: 'Maria P.', signerRole: 'Director' }, who('o'));
  ok(code(await bus.call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'A', signerRole: 'Admin' }, who('a'))) === 'auth.forbidden', 'an admin does not sign the DPA');
  const signed = await sign('dpa@2026-12-23');
  ok(code(signed) === 'ok' && signed.value.receipt.events.length === 1, 'the owner signs it (DpaSigned)');
  ok(code(await sign('dpa@2026-12-23')) === 'input.constraint', 'a version is signed once');
  const other = await sign('dpa@2027-01-05');
  ok(code(other) === 'input.constraint' && other.error.params?.rule === 'not_current', 'only the version in force is signed');
  const seen = await bus.call('audit.get_dpa', { tenantId }, who('l'));
  ok(seen.value.data.signed && seen.value.data.textVersion === 'dpa@2026-12-23' && seen.value.data.currentVersion === 'dpa@2026-12-23', 'every member sees that the version in force is signed');
  ok(code(await bus.call('audit.get_dpa', { tenantId }, who('x'))) === 'state.not_found', 'an outsider learns nothing');
  ok(seen.value.data.signerName === undefined && seen.value.data.signedBy === undefined && seen.value.data.signerRole === 'Director', 'S1-30: a learner sees the role and the day, not the signer’s name or id');
  const byOwner = (await bus.call('audit.get_dpa', { tenantId }, who('o'))).value.data;
  ok(byOwner.signerName === 'Maria P.' && /^[0-9a-f]{64}$/.test(byOwner.textSha256), 'S1-30: a manager sees who signed, and the SHA-256 of the text signed');

  // all of it in the audit log, and the chain holds
  const log = (await bus.call('audit.search', { tenantId, limit: 500 }, who('o'))).value.data.entries.map(e => `${e.action}:${e.outcome}`);
  for (const want of ['iam.record_consent:ok', 'iam.withdraw_consent:ok', 'iam.record_consent:denied', 'iam.request_guardian_consent:ok', 'audit.sign_dpa:ok', 'dpa.sign:denied'])
    ok(log.includes(want), `audited: ${want}`);
  ok((await bus.call('audit.verify_chain', { tenantId }, who('o'))).value.data.ok, 'the audit chain holds');

  console.log(fails ? `${fails} FAILED (${passes} passed)` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
