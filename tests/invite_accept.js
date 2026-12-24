#!/usr/bin/env node
/* The gate of plan E1-INV (docs/adr/018): the same invitation does not enrol twice.
   Over the operations (memory adapters): a teacher invites learners; a learner accepts, again, and three times at once:
   one membership, one enrolment, one use, one InvitationAccepted. Then: who may invite (a teacher only learners), the
   code as typed (lower case, spaces, dashes), what a code shows before joining, used up, expired and revoked
   invitations, no learner before the DPA, a learner under the age of consent (marked, a guardian asked next), and
   the limit on wrong codes. Changes and refusals are audited. (The same rules on PostgreSQL, with acceptances racing
   in separate connections, are checked by tests/rls_isolation.py.)
   Usage: node --experimental-strip-types --no-warnings tests/invite_accept.js */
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
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryRateLimiter } = await src('adapters/memory/rate-limiter.ts');
  const { INVITE_ALPHABET } = await src('contracts/enrolment.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2026, 11, 23, 10);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, {
    ...deps,
    random: k => require('crypto').randomBytes(k),
    attempts: memoryRateLimiter({ name: 'invite_codes', limit: 10, windowSec: 900 }, clock),
  });
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const code = r => (r.ok ? 'ok' : r.error.code);
  const rule = r => (r.ok ? '' : r.error.params?.rule ?? r.error.params?.reason ?? '');

  // a tutor's practice: owner o, teacher t, learner l; p, q, r, s, u come from outside
  const tenantId = (await bus.call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, who('o'))).value.data.id;
  for (const [p, role] of [['t', 'teacher'], ['l', 'learner']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  const invite = (asker, input) => bus.call('enrol.create_invitation', { tenantId, ...input }, who(asker));
  const accept = (asker, c, extra = {}) => bus.call('enrol.accept_invitation', { code: c, ...extra }, who(asker));

  // who may invite
  ok(rule(await invite('t', { role: 'teacher' })) === 'not_allowed', 'a teacher invites learners only');
  ok(rule(await invite('l', { role: 'learner' })) === 'not_allowed', 'a learner does not invite');
  ok(code(await invite('x', { role: 'learner' })) === 'state.not_found', 'an outsider learns nothing');
  const made = await invite('t', { role: 'learner', maxUses: 3, days: 7 });
  ok(code(made) === 'ok' && made.value.receipt.events.length === 1, 'the teacher invites learners (InvitationCreated)');
  const inv = made.value.data;
  ok(inv.code.length === 8 && [...inv.code].every(ch => INVITE_ALPHABET.includes(ch)) && !/[01OIL]/.test(inv.code), 'an 8-character code without look-alikes');
  ok(inv.path === `/#/join/${inv.code}` && inv.state === 'active' && inv.uses === 0, 'with its link');

  // what the code shows before joining
  const seen = await bus.call('enrol.get_invitation', { code: inv.code.toLowerCase() }, who('p'));
  ok(code(seen) === 'ok' && seen.value.data.tenantName === 'Lessons' && seen.value.data.role === 'learner' && !seen.value.data.invitation, 'anyone signed in sees where a code leads, nothing more');

  // the gate: no learner before the DPA; then the same invitation enrols once
  ok(rule(await accept('p', inv.code)) === 'no_dpa', 'no learner joins before the owner signs the DPA');
  await store.transact('o', tx => tx.consent.signDpa({ tenantId, textVersion: 'dpa@2026-01-01', signedBy: 'o', signerName: 'O', signerRole: 'Owner', signedAt: now }));
  ok(rule(await accept('p', inv.code)) === 'no_dpa', '… nor while only an older version is signed');
  await bus.call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, who('o'));
  const typed = `${inv.code.slice(0, 4).toLowerCase()}-${inv.code.slice(4)}`;
  const first = await accept('p', typed);
  ok(code(first) === 'ok' && first.value.data.joined && !first.value.data.already && first.value.receipt.events.length === 1, 'p joins with the code as typed (InvitationAccepted)');
  const again = await accept('p', inv.code);
  ok(code(again) === 'ok' && again.value.data.already && again.value.data.enrolmentId === first.value.data.enrolmentId && again.value.receipt.events[0] === first.value.receipt.events[0], 'again: the same enrolment, the same event');
  const race = await Promise.all([accept('q', inv.code), accept('q', inv.code), accept('q', inv.code)]);
  ok(race.every(r => code(r) === 'ok') && new Set(race.map(r => r.value.data.enrolmentId)).size === 1 && race.filter(r => !r.value.data.already).length === 1, 'three at once: one enrolment');
  const enrolledEvents = (await outbox.pending(500)).filter(row => row.event.type === 'noema.enrol.InvitationAccepted.v1');
  ok(enrolledEvents.length === 2, 'one InvitationAccepted per person');
  const after = (await bus.call('enrol.get_invitation', { tenantId, invitationId: inv.id }, who('t'))).value.data.invitation;
  ok(after.uses === 2, 'two uses: p and q');
  ok((await store.transact('q', tx => tx.enrolment.myEnrolments(tenantId))).length === 1, 'q has one enrolment');

  // a learner under the age of consent
  const minor = await accept('r', inv.code, { underAge: true });
  ok(code(minor) === 'ok' && minor.value.data.guardianNeeded && minor.value.nextActions.includes('iam.request_guardian_consent'), 'r joins as under age: a guardian is asked next');
  ok((await bus.call('iam.get_consents', { tenantId, learnerId: 'r' }, who('o'))).value.data.underAge, 'r is marked under age');
  ok(rule(await accept('s', inv.code)) === 'used_up', 'used up after three');

  // revoked and expired
  const second = (await invite('o', { role: 'learner', days: 1 })).value.data;
  ok(code(await bus.call('enrol.revoke_invitation', { tenantId, invitationId: second.id }, who('l'))) !== 'ok', 'a learner does not revoke');
  const revoked = await bus.call('enrol.revoke_invitation', { tenantId, invitationId: second.id }, who('o'));
  ok(code(revoked) === 'ok' && revoked.value.data.state === 'revoked' && revoked.value.receipt.events.length === 1, 'the owner revokes it (InvitationRevoked)');
  ok(rule(await accept('s', second.code)) === 'revoked', 'a revoked invitation lets nobody in');
  const third = (await invite('o', { role: 'teacher', days: 1 })).value.data;
  now += 2 * DAY;
  ok(rule(await accept('s', third.code)) === 'expired', 'an expired one neither');

  // wrong codes: at most 10 in 15 minutes per person
  let last;
  for (let k = 0; k < 11; k++) last = await accept('u', 'ZZZZ-ZZZ' + 'ABCDEFGHJKM'[k]);
  ok(code(last) === 'rate.limited', 'after 10 wrong codes, the person waits');
  ok(code(await bus.call('enrol.get_invitation', { code: inv.code }, who('u'))) === 'rate.limited', '… also to look one up');
  now += 16 * 60_000;
  ok(code(await bus.call('enrol.get_invitation', { code: inv.code }, who('u'))) === 'ok', '… and may try again later');

  // memberships that already exist: an invited one becomes active; an ended one takes a place only if there is room
  const open = (await invite('o', { role: 'learner', maxUses: 50, days: 30 })).value.data;
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 'v', roles: ['learner'], status: 'invited', createdAt: now, updatedAt: now }));
  ok(code(await accept('v', open.code)) === 'ok', 'v, invited already, accepts');
  ok((await store.transact('v', tx => tx.tenancy.myMembership(tenantId)))?.status === 'active', '… and is an active member now');
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 'w', roles: ['learner'], status: 'ended', createdAt: now, updatedAt: now }));
  const full = await store.transact('o', async tx => {
    const t = await tx.tenancy.getTenant(tenantId);
    return tx.tenancy.saveTenant({ ...t, maxMembers: await tx.tenancy.countMembers(tenantId), revision: t.revision + 1 }, t.revision);
  });
  ok(full, 'the practice is made full');
  ok(rule(await accept('w', open.code)) === 'full', 'w, whose membership ended, finds no room');
  await store.transact('o', async tx => {
    const t = await tx.tenancy.getTenant(tenantId);
    return tx.tenancy.saveTenant({ ...t, maxMembers: 100, revision: t.revision + 1 }, t.revision);
  });
  ok(code(await accept('w', open.code)) === 'ok' && (await store.transact('w', tx => tx.tenancy.myMembership(tenantId)))?.status === 'active', '… and comes back once there is');

  // nobody joins while their erasure runs
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er1', tenantId, subjectId: 'y', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  ok(rule(await accept('y', open.code)) === 'suspended', 'y, being erased, cannot join');

  // all of it in the audit log, and the chain holds
  const log = (await bus.call('audit.search', { tenantId, limit: 500 }, who('o'))).value.data.entries.map(e => `${e.action}:${e.outcome}`);
  for (const want of ['enrol.create_invitation:ok', 'enrol.create_invitation:denied', 'enrol.accept_invitation:ok', 'enrol.revoke_invitation:ok'])
    ok(log.includes(want), `audited: ${want}`);
  // refusals of people who are not members are counted apart (inst.security_events), not written into the tenant's chain
  ok(!log.includes('enrol.accept_invitation:denied'), 'an outsider’s refused code leaves no entry in the tenant’s log (phase-2 review S1-10)');
  ok((await bus.call('audit.verify_chain', { tenantId }, who('o'))).value.data.ok, 'the audit chain holds');

  console.log(fails ? `${fails} FAILED (${passes} passed)` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
