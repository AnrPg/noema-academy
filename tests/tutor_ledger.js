#!/usr/bin/env node
// Gate of plan T1-TUT part 2 (docs/adr/043): a tutor's ledger over the operation bus, in memory. Money is whole minor
// units; a booking is charged once; a lesson with no amount is covered by the package that expires first, until it has
// no lesson left; a late cancelling is the policy's share of the price; payments go through the `manual` provider and a
// refund never passes its payment; the balance is per currency and read by the tutor, the learner, the paying guardian
// and the managers, never by another learner. Only the client's tutor writes. An erasure takes the ledger with the
// client. (The same refusals by the database: the LedgerStore contract in tests/rls_isolation.py.)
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
  const { handleTutoringOperations } = await src('features/tutoring/application/tutoring.ts');
  const { handlePaymentOperations } = await src('features/tutoring/application/payments.ts');
  const { manualProvider, paymentProviders } = await src('adapters/payments/manual.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  const H = 3_600_000;
  let now = Date.UTC(2027, 2, 15, 9); // Monday 15 March 2027
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  // a vendor that is still deciding, and one that declines: the registry holds several at once
  const slow = { id: 'slowpay', methods: ['online'], collect: async () => ({ status: 'pending', ref: 'sp_1' }), refund: async () => ({ status: 'pending', ref: null }), notification: async () => null };
  const flaky = { id: 'flaky', methods: ['card'], collect: async () => ({ status: 'settled', ref: null }), refund: async r => ({ status: 'settled', ref: 'vendor-' + r.reference }), notification: async () => null };
  const no = { id: 'nopay', methods: ['card'], collect: async () => ({ status: 'failed', ref: null }), refund: async () => ({ status: 'failed', ref: null }), notification: async () => null };
  const deps = { transact: store.transact, now: clock, newId, providers: paymentProviders(manualProvider, slow, no, flaky) };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleTutoringOperations(bus, deps);
  handlePaymentOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'tutor:read', 'tutor:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner t tutors, u teaches too; learners l and m; g is l's guardian
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 't')).value.data.id;
  for (const [p, role] of [['u', 'teacher'], ['l', 'learner'], ['m', 'learner'], ['g', 'guardian']])
    await store.transact('t', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await store.transact('t', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 't', createdAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'T', signerRole: 'Owner' }, 't');
  const cl = (await call('tutor.add_client', { tenantId, learnerId: 'l', name: 'Lena', guardianId: 'g' }, 't')).value.data;
  const cm = (await call('tutor.add_client', { tenantId, learnerId: 'm', name: 'Max' }, 't')).value.data;
  await call('tutor.set_availability', { tenantId, timeZone: 'Europe/Athens', rules: [{ day: 1, start: '09:00', end: '21:00' }], lessonMinutes: 60, freeCancelHours: 24, lateCancelPercent: 50 }, 't');
  const mon = Date.UTC(2027, 2, 22, 7);
  const book = async at => (await call('tutor.book', { tenantId, clientId: cl.id, startsAt: iso(at) }, 't')).value.data.id;
  const [b1, b2, b3, b4] = [await book(mon), await book(mon + 2 * H), await book(mon + 4 * H), await book(mon + 6 * H)];
  const charge = (input, asker = 't') => call('tutor.record_charge', { tenantId, clientId: cl.id, ...input }, asker);

  // 1 · charges: a lesson once, by its tutor alone
  ok(why(await charge({ for: 'lesson', bookingId: b1, amount: 2500, currency: 'EUR' }, 'l')) === 'not_allowed', 'a learner charges nothing');
  ok(code(await charge({ for: 'lesson', bookingId: b1, amount: 2500, currency: 'EUR' }, 'u')) === 'state.not_found', 'another teacher charges no client of t');
  ok(why(await charge({ for: 'lesson', bookingId: b1, amount: 2500 })) === 'currency', 'an amount comes with its currency');
  ok(why(await charge({ for: 'lesson', amount: 2500, currency: 'EUR' })) === 'booking', 'a lesson names its booking');
  const c1 = await charge({ for: 'lesson', bookingId: b1, amount: 2500, currency: 'EUR' });
  ok(code(c1) === 'ok' && c1.value.data.amount === 2500 && c1.value.receipt.events.length === 1, 'Monday’s lesson, 25 euros (ChargeRecorded)');
  ok(why(await charge({ for: 'lesson', bookingId: b1, amount: 2500, currency: 'EUR' })) === 'charged', 'charged once');
  ok(why(await charge({ for: 'lesson', bookingId: b2 })) === 'no_package', 'no amount and no package: refused');
  ok(code(await call('tutor.record_charge', { tenantId, clientId: cm.id, for: 'lesson', bookingId: b2, amount: 1, currency: 'EUR' }, 't')) === 'state.not_found', 'a booking of another client');

  // 2 · a package of two lessons covers the next two, then none
  ok(why(await call('tutor.add_package', { tenantId, clientId: cl.id, lessons: 2, amount: 4000, currency: 'EUR', expiresAt: iso(now - H) }, 't')) === 'expires', 'a package expires in the future');
  const pk = await call('tutor.add_package', { tenantId, clientId: cl.id, lessons: 2, amount: 4000, currency: 'EUR' }, 't');
  ok(code(pk) === 'ok' && pk.value.data.package.left === 2 && pk.value.data.charge.category === 'package', 'two lessons for 40 euros, charged at once');
  const cov = await charge({ for: 'lesson', bookingId: b2 });
  ok(code(cov) === 'ok' && cov.value.data.amount === 0 && cov.value.data.packageId === pk.value.data.package.id && cov.value.data.packageLeft === 1, 'the next lesson is covered, one left');
  ok(code(await charge({ for: 'lesson', bookingId: b3 })) === 'ok', 'and the one after');
  ok(why(await charge({ for: 'lesson', bookingId: b4 })) === 'no_package', 'then the package has none left');

  // 3 · a late cancelling: half of the price, by the policy
  now = mon + 6 * H - 3 * H;
  await call('tutor.cancel', { tenantId, bookingId: b4, reason: 'Ill' }, 'l');
  ok(why(await charge({ for: 'late_cancel', bookingId: b1, amount: 100, currency: 'EUR' })) === 'not_late', 'only a booking cancelled late');
  ok(why(await charge({ for: 'late_cancel', bookingId: b4 })) === 'amount', 'the price or the amount');
  // the tutor changes the policy after the cancelling: the share the learner was shown stands (S2-17)
  await call('tutor.set_availability', { tenantId, timeZone: 'Europe/Athens', rules: [{ day: 1, start: '09:00', end: '21:00' }], lessonMinutes: 60, freeCancelHours: 24, lateCancelPercent: 100 }, 't');
  const late = await charge({ for: 'late_cancel', bookingId: b4, lessonPrice: 2500, currency: 'EUR' });
  ok(code(late) === 'ok' && late.value.data.amount === 1250, 'half of 25 euros: 12.50, the policy when it was cancelled');
  ok(why(await charge({ for: 'other', amount: 0, currency: 'EUR' })) === 'amount', 'a charge of nothing');
  ok(code(await charge({ for: 'other', amount: 800, currency: 'EUR', description: 'Workbook' })) === 'ok', 'a workbook, 8 euros');

  // 4 · payments through providers
  const pay = (input, asker = 't') => call('tutor.record_payment', { tenantId, clientId: cl.id, ...input }, asker);
  ok(why(await pay({ amount: 5000, currency: 'EUR', method: 'online' })) === 'method', 'manual takes no online payment');
  ok(why(await pay({ amount: 5000, currency: 'EUR', method: 'cash', provider: 'nowhere' })) === 'provider', 'no such provider');
  ok(why(await pay({ amount: 5000, currency: 'EUR', method: 'card', provider: 'nopay' })) === 'declined', 'a declined payment is refused');
  const pend = await pay({ amount: 5000, currency: 'EUR', method: 'online', provider: 'slowpay' });
  ok(code(pend) === 'ok' && pend.value.data.status === 'pending' && pend.value.data.entry === undefined && pend.value.receipt.events.length === 1, 'pending: nothing is written yet (PaymentPending)');
  ok(code(await pay({ amount: 5000, currency: 'EUR', method: 'cash' }, 'g')) === 'auth.forbidden', 'the guardian records no payment');
  const p1 = await pay({ amount: 7000, currency: 'EUR', method: 'bank_transfer', reference: 'IBAN ref 42' });
  ok(code(p1) === 'ok' && p1.value.data.status === 'settled' && p1.value.data.entry.providerRef === 'IBAN ref 42' && p1.value.receipt.events.length === 1, '70 euros by bank transfer (PaymentRecorded)');

  // 4b · the provider is called with no transaction open, with a reference from the Idempotency-Key: a retry after a
  // commit that failed reaches the vendor with the same reference and records the payment once (S2-08)
  const refs = [];
  const tKey = `${tenantId}|t`;
  const tRoles = store.db.t.members.get(tKey).roles;
  let breakAfterCollect = true;
  flaky.collect = async r => {
    refs.push(r.reference);
    // the tutor loses the right to write between the vendor's answer and the entry: the second unit of work refuses
    if (breakAfterCollect) store.db.t.members.set(tKey, { ...store.db.t.members.get(tKey), roles: ['learner'] });
    breakAfterCollect = false;
    return { status: 'settled', ref: 'vendor-' + r.reference };
  };
  const keyed = () => bus.call('tutor.record_payment', { tenantId, clientId: cl.id, amount: 1000, currency: 'EUR', method: 'card', provider: 'flaky' }, { ...who('t'), idempotencyKey: 'pay-once-1' });
  const firstTry = await keyed();
  ok(!firstTry.ok, `the first try fails after the vendor settled (got ${code(firstTry)})`);
  store.db.t.members.set(tKey, { ...store.db.t.members.get(tKey), roles: tRoles });
  const retry = await keyed();
  ok(code(retry) === 'ok' && refs.length === 2 && refs[0] === refs[1] && retry.value.data.entry.id === refs[0], 'the retry gives the vendor the same reference and records the payment');
  ok((await store.transact('t', tx => tx.ledger.entries(cl.id))).filter(e => e.id === refs[0]).length === 1, 'once');
  const refunded = await bus.call('tutor.refund', { tenantId, clientId: cl.id, paymentId: refs[0], amount: 1000 }, { ...who('t'), idempotencyKey: 'refund-once-1' });
  ok(code(refunded) === 'ok' && refunded.value.data.entry.amount === 1000, 'and given back');


  // 5 · refunds: never more than was paid
  const refund = (input, asker = 't') => call('tutor.refund', { tenantId, clientId: cl.id, paymentId: p1.value.data.entry.id, ...input }, asker);
  ok(why(await refund({ amount: 7001 })) === 'too_much', 'never more than was paid');
  const r1 = await refund({ amount: 2000 });
  ok(code(r1) === 'ok' && r1.value.data.entry.category === 'bank_transfer' && r1.value.data.entry.paymentId === p1.value.data.entry.id, '20 euros back, the way they came (RefundRecorded)');
  const r2 = await refund({});
  ok(code(r2) === 'ok' && r2.value.data.entry.amount === 5000, 'with no amount: the rest');
  ok(why(await refund({})) === 'refunded', 'nothing left to give back');
  ok(code(await call('tutor.refund', { tenantId, clientId: cl.id, paymentId: c1.value.data.id }, 't')) === 'state.not_found', 'a charge is no payment');

  // 6 · the balance: per currency; read by the tutor, the learner, the paying guardian, a manager; not by m
  await pay({ amount: 3000, currency: 'CHF', method: 'cash' });
  const bal = r => (r.ok ? r.value.data : null);
  const asT = bal(await call('tutor.get_balance', { tenantId, clientId: cl.id }, 't'));
  const eur = asT.balances.find(b => b.currency === 'EUR');
  // charged 25 + 40 + 0 + 0 + 12.50 + 8 = 85.50; paid 70 + 10; refunded 70 + 10
  ok(eur && eur.charged === 8550 && eur.paid === 8000 && eur.refunded === 8000 && eur.owed === 8550, `EUR: 85.50 owed (got ${JSON.stringify(eur)})`);
  ok(asT.balances.find(b => b.currency === 'CHF')?.owed === -3000, 'CHF: 30 in credit');
  ok(asT.packages.length === 1 && asT.packages[0].left === 0, 'the package, used up');
  for (const p of ['l', 'g']) ok(JSON.stringify(bal(await call('tutor.get_balance', { tenantId, clientId: cl.id }, p))?.balances) === JSON.stringify(asT.balances), `${p} reads the same balance`);
  ok(code(await call('tutor.get_balance', { tenantId, clientId: cl.id }, 'm')) === 'state.not_found', 'm reads nothing of Lena’s');
  ok(bal(await call('tutor.get_balance', { tenantId, clientId: cm.id }, 'm'))?.entries.length === 0, 'm reads their own, empty');

  // 7 · audit and events: ids only
  const events = outbox.rows().map(r => r.event).filter(e => /Charge|Payment|Refund/.test(e.type));
  ok(events.length === 13 && events.filter(e => !/Pending/.test(e.type)).every(e => Object.keys(e.data).sort().join() === 'clientId,entryId,tenantId') && events.every(e => !JSON.stringify(e.data).includes('Lena') && !JSON.stringify(e.data).includes('IBAN')), `events carry ids only (got ${events.length})`);
  const audit = await store.transact('t', tx => tx.audit.search(tenantId, {}));
  const acts = audit.filter(a => /^tutor\.(record|add_package|refund)/.test(a.action));
  ok(acts.some(a => a.outcome === 'denied') && acts.some(a => a.reasons?.includes('declined')), 'refusals and the declined payment are audited');

  // 8 · erasure of the learner: the client stays for its money, anonymised (tax law); its notes and the bookings no
  // entry charges go; the sweep takes it once the retention category tutor_ledger has passed
  await store.transact('t', tx => tx.retention.requestErasure({ id: 'er_lena0001', tenantId, subjectId: 'l', requestedBy: 't', status: 'requested', createdAt: now, finishedAt: null }));
  const erased = await store.transact('t', tx => tx.retention.eraseStep('er_lena0001', 'enrolment', now));
  ok(erased && erased.anonymised['tutor_ledger'] === 12 && erased.anonymised['tutor_packages'] === 1 && erased.anonymised['tutor_clients'] === 1 && erased.retained.some(x => x.startsWith('tutor_ledger:')), `Lena’s ledger and package stay, anonymised (got ${JSON.stringify(erased)})`);
  const kept = store.db.t.tutorClients.get(cl.id);
  ok(kept && kept.name === 'erased' && kept.learnerId === 'erased:er_lena0001' && kept.guardianId === 'g', 'the client keeps no name and no learner');
  ok(store.db.t.tutorLedger.length === 12 && store.db.t.tutorLedger.every(e => e.learnerId === 'erased:er_lena0001') && store.db.t.tutorPackages.every(p => p.learnerId === 'erased:er_lena0001'), 'every entry names nobody');
  const charged = new Set(store.db.t.tutorLedger.map(e => e.bookingId).filter(Boolean));
  ok([...store.db.t.tutorBookings.values()].filter(b => b.clientId === cl.id).every(b => charged.has(b.id) && b.learnerId === 'erased:er_lena0001'), 'only the charged bookings stay, naming nobody');
  ok([...store.db.t.tutorBookings.values()].filter(b => b.clientId === cl.id).every(b => b.reason === '') && store.db.t.tutorLedger.filter(e => e.clientId === cl.id && e.provider === 'manual').every(e => e.providerRef === null),
    'with no free text: no cancellation reason, no manual reference (R2-S2-07)');
  ok(code(await call('tutor.get_balance', { tenantId, clientId: cl.id }, 'l')) === 'state.not_found', 'Lena reads nothing any more');
  ok(code(await call('tutor.get_balance', { tenantId, clientId: cl.id }, 't')) === 'ok', 'the tutor still reads the books');
  const early = await store.transact('service:retention', tx => tx.retention.sweep(now + 2000 * 24 * H));
  ok(early['tutor_ledger'] === 0 && store.db.t.tutorLedger.length === 12, 'kept while tax law asks (6 years by default)');
  const lapsed = await store.transact('service:retention', tx => tx.retention.sweep(now + 2200 * 24 * H));
  ok(lapsed['tutor_ledger'] === 1 && store.db.t.tutorLedger.length === 0 && store.db.t.tutorPackages.length === 0 && !store.db.t.tutorClients.has(cl.id), 'then the client goes with its books');

  // 9 · the vendor always gets the entry's id, never the caller's note; two refunds of one payment at once reach the
  // vendor once (R2-S2-06)
  const noted = await bus.call('tutor.record_payment', { tenantId, clientId: cm.id, amount: 1000, currency: 'EUR', method: 'card', provider: 'flaky', reference: 'note for Maria' }, { ...who('t'), idempotencyKey: 'pay-noted-1' });
  ok(code(noted) === 'ok' && refs.at(-1) === noted.value.data.entry.id, 'the vendor’s reference is the entry’s id, not the caller’s note');
  let vendorRefunds = 0;
  flaky.refund = async r => {
    vendorRefunds++;
    await new Promise(res => setTimeout(res, 20));
    return { status: 'settled', ref: 'vendor-' + r.reference };
  };
  const both = await Promise.all(['a', 'b'].map(k => bus.call('tutor.refund', { tenantId, clientId: cm.id, paymentId: noted.value.data.entry.id, amount: 1000 }, { ...who('t'), idempotencyKey: 'refund-race-' + k })));
  ok(both.filter(r => r.ok).length === 1 && both.some(r => why(r) === 'refunded') && vendorRefunds === 1, 'two refunds at once: one is given back, the other refused before the vendor is called');

  console.log(fails ? `${fails} FAILED, ${passes} passed` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
