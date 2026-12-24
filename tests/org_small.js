#!/usr/bin/env node
// Gate of plan O1-ORG (docs/adr/049): a private tutor with five learners is set up in under five minutes. Over the
// operation bus, in memory: the tutor creates the practice, reads its country's defaults, saves the settings once, signs
// the DPA and sends one invitation; five learners join with its code; org.get_setup then says the practice is set up.
// The tutor's part is four calls and nothing needs typing twice: the time a person needs is the reading of four short
// screens, so the gate counts calls and checks the setup answers what is left at every step. Every member reads the
// settings, only a manager changes them, from the revision read; an outsider learns nothing.
// (The same rules in the database: the OrgStore contract in tests/rls_isolation.py.)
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
  const { handleOrgSettingsOperations } = await src('features/org/application/settings.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryRateLimiter } = await src('adapters/memory/rate-limiter.ts');

  let now = Date.UTC(2027, 0, 11, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleOrgSettingsOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, {
    ...deps,
    random: k => require('crypto').randomBytes(k),
    attempts: memoryRateLimiter({ name: 'invite_codes', limit: 10, windowSec: 900 }, clock),
  });
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'iam:read', 'iam:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  let tutorCalls = 0;
  const call = (op, input, asker) => {
    if (asker === 'tutor') tutorCalls++;
    return bus.call(op, input, who(asker));
  };
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const nextStep = async () => {
    tutorCalls--; // reading what is left is the app's own screen, not a step of the tutor's
    const r = await call('org.get_setup', { tenantId }, 'tutor');
    return r.ok ? r.value.data : r;
  };

  // 1 · the practice: its country's defaults are there before anything is saved
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Maths with Eleni', country: 'GR' }, 'tutor')).value.data.id;
  let setup = await nextStep();
  ok(setup.next === 'settings' && setup.done === false && setup.seatsLeft === 29, 'a new practice: settings next, 29 seats left');
  const defaults = (await call('org.get_settings', { tenantId }, 'tutor')).value.data;
  tutorCalls--; // the settings screen opens with them
  ok(defaults.saved === false && defaults.revision === 0 && defaults.timeZone === 'Europe/Athens' && defaults.locale === 'el' && defaults.currency === 'EUR',
    'Greece: Athens time, Greek, euro, before any save');

  // 2 · one save, from revision 0
  ok(why(await call('org.update_settings', { tenantId, revision: 0, timeZone: 'Mars/Olympus' }, 'tutor')) === 'time_zone', 'a time zone that does not exist');
  tutorCalls--;
  ok(why(await call('org.update_settings', { tenantId, revision: 0, currency: 'XQQ' }, 'tutor')) === 'currency', 'a currency that does not exist');
  tutorCalls--;
  const saved = await call('org.update_settings', { tenantId, revision: 0, lessonMinutes: 45, freeCancelHours: 12, subjects: ['Mathematics', ' mathematics ', 'Physics'] }, 'tutor');
  ok(code(saved) === 'ok' && saved.value.receipt.events.length === 1, 'saved (OrgSettingsChanged)');
  const s1 = saved.value.data;
  ok(s1.saved && s1.revision === 1 && s1.lessonMinutes === 45 && s1.subjects.join('|') === 'Mathematics|Physics' && s1.timeZone === 'Europe/Athens', 'the defaults stay, the changes are kept, a repeated subject once');
  const ev = (await outbox.pending(500)).find(r => r.event.type === 'noema.org.OrgSettingsChanged.v1');
  ok(ev && ev.event.data.changed.join(',') === 'freeCancelHours,lessonMinutes,subjects' && !JSON.stringify(ev.event.data).includes('Physics'), 'the event names the fields, never their values');
  ok(code(await call('org.update_settings', { tenantId, revision: 0, lessonMinutes: 60 }, 'tutor')) === 'state.stale_revision', 'from revision 0 again: stale');
  tutorCalls--;
  setup = await nextStep();
  ok(setup.next === 'dpa', 'then the DPA');

  // 3 · the DPA and one invitation for five
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'Eleni', signerRole: 'Tutor' }, 'tutor');
  setup = await nextStep();
  ok(setup.next === 'invite', 'then an invitation');
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', maxUses: 5, days: 14 }, 'tutor')).value.data;
  setup = await nextStep();
  ok(setup.next === 'learners' && setup.steps.find(s => s.step === 'invite').done, 'the invitation is out; learners next');

  // 4 · five learners join with the code
  const learners = ['l1', 'l2', 'l3', 'l4', 'l5'];
  for (const l of learners) {
    now += 20_000; // learners join on their own phones, while the tutor waits
    const r = await call('enrol.accept_invitation', { code: inv.code }, l);
    ok(code(r) === 'ok' && r.value.data.joined, `${l} joins`);
  }
  ok(why(await call('enrol.accept_invitation', { code: inv.code }, 'l6')) === 'used_up', 'a sixth: the invitation is used up');
  setup = await nextStep();
  ok(setup.done && setup.next === undefined && setup.learners === 5 && setup.seatsLeft === 24, 'set up: five learners, 24 seats left');
  ok(tutorCalls === 4, `the tutor's part: four calls — create, save, sign, invite (was ${String(tutorCalls)})`);
  ok(now - Date.UTC(2027, 0, 11, 9) < 5 * 60_000, 'all within five minutes of the practice being created');

  // 5 · who reads and who changes
  const asLearner = await call('org.get_settings', { tenantId }, 'l1');
  ok(code(asLearner) === 'ok' && asLearner.value.data.lessonMinutes === 45, 'a learner reads the settings');
  ok(code(await call('org.update_settings', { tenantId, revision: 1, lessonMinutes: 90 }, 'l1')) === 'auth.forbidden', 'a learner changes nothing');
  ok(code(await call('org.get_setup', { tenantId }, 'l1')) === 'auth.forbidden', 'nor sees the setup');
  ok(code(await call('org.get_settings', { tenantId }, 'x')) === 'state.not_found', 'an outsider learns nothing');
  ok(code(await call('org.update_settings', { tenantId, revision: 1, lessonMinutes: 90 }, 'x')) === 'state.not_found', 'nor changes anything');
  const audit = await call('audit.search', { tenantId, action: 'org.update_settings' }, 'tutor');
  const entries = audit.ok ? audit.value.data.entries : [];
  ok(entries.length === 1 && entries[0].outcome === 'ok' && entries[0].reasons.join(',') === 'freeCancelHours,lessonMinutes,subjects', 'the save is in the audit log, with the fields it changed');

  // 5b · the words the practice renames for itself ("Edit Ontology terms")
  ok(Array.isArray(s1.terms) && s1.terms.length === 0, 'no renamed words yet: an empty list');
  const twice = [{ term: 'class', locale: 'el', word: 'ομάδα' }, { term: 'class', locale: 'el', word: 'τμήμα' }];
  ok(why(await call('org.update_settings', { tenantId, revision: 1, terms: twice }, 'tutor')) === 'terms_duplicate', 'a term renamed twice in one language is refused');
  const renamed = await call('org.update_settings', { tenantId, revision: 1, terms: [{ term: 'class', locale: 'el', word: ' ομάδα ' }, { term: 'classes', locale: 'el', word: 'ομάδες' }] }, 'tutor');
  ok(code(renamed) === 'ok' && renamed.value.data.terms.map(x => x.word).join('|') === 'ομάδα|ομάδες' && renamed.value.data.lessonMinutes === 45, 'renamed (trimmed); the other settings stay');
  const kept = await call('org.update_settings', { tenantId, revision: 2, weekStart: 7 }, 'tutor');
  ok(code(kept) === 'ok' && kept.value.data.terms.length === 2, 'left out: the renamed words stay');
  const cleared = await call('org.update_settings', { tenantId, revision: 3, terms: [] }, 'tutor');
  ok(code(cleared) === 'ok' && cleared.value.data.terms.length === 0, 'an empty list clears them');
  const terms = (await outbox.pending(500)).filter(r => r.event.type === 'noema.org.OrgSettingsChanged.v1').map(r => r.event.data.changed.join(','));
  ok(terms.slice(-3).join(' ') === 'terms weekStart terms' && !terms.join().includes('ομάδα'), 'each change names the field, never the words');

  // 6 · switched off: the data stays, the settings are still read by the tenant's managers
  const t = (await call('org.get_tenant', { id: tenantId }, 'tutor')).value.data;
  await call('org.update_tenant', { id: tenantId, revision: t.revision, enabled: false }, 'tutor');
  ok(code(await call('org.get_settings', { tenantId }, 'tutor')) === 'ok', 'switched off: the owner still reads them');
  ok(code(await call('org.get_settings', { tenantId }, 'l1')) !== 'ok', 'a learner no longer does');

  console.log(`org_small: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
