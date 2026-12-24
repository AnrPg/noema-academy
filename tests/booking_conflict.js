#!/usr/bin/env node
// Gate of plan T1-TUT (docs/adr/042): private tutoring over the operation bus, in memory. A second booking of the same
// hour is refused, whoever makes it and from either side; weekly hours are wall-clock time in the tutor's zone, so a
// 17:00 lesson is at 17:00 before and after summer time starts and ends, and an hour the clock skips offers nothing.
// A learner books only offered slots, the tutor any time; cancelling late (the learner's side) charges the policy's
// share, the tutor's never. Notes are the tutor's alone. An erasure takes a learner's client, notes and bookings.
// (The same refusal of an overlap by the database: the TutoringStore contract in tests/rls_isolation.py.)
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
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  const H = 3_600_000;
  const DAY = 24 * H;
  let now = Date.UTC(2027, 2, 15, 9); // Monday 15 March 2027
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleTutoringOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'tutor:read', 'tutor:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a tutoring practice: owner t tutors; learners l and m; g is l's guardian; x is outside
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 't')).value.data.id;
  for (const [p, role] of [['l', 'learner'], ['m', 'learner'], ['g', 'guardian']])
    await store.transact('t', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await store.transact('t', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 't', createdAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'T', signerRole: 'Owner' }, 't');

  // 1 · clients and notes
  ok(why(await call('tutor.add_client', { tenantId, learnerId: 'm', name: 'M' }, 'l')) === 'not_allowed', 'a learner keeps no clients');
  ok(why(await call('tutor.add_client', { tenantId, learnerId: 'x', name: 'X' }, 't')) === 'not_learner', 'x is no learner here');
  ok(why(await call('tutor.add_client', { tenantId, learnerId: 'm', name: 'M', payer: 'guardian', guardianId: 'g' }, 't')) === 'not_learner', 'g is not m’s guardian');
  const deniedOf = action => (store.db.t.audit.get(tenantId) ?? []).filter(e => e.action === action && e.outcome === 'denied');
  ok(deniedOf('tutor.add_client').filter(e => e.reasons.includes('not_learner')).length === 2, 'each refusal by the store is audited, in a unit of work of its own (R2-S2-10)');
  const cl = (await call('tutor.add_client', { tenantId, learnerId: 'l', name: 'Lena', guardianId: 'g' }, 't')).value.data;
  ok(cl.payer === 'guardian' && cl.guardianId === 'g', 'Lena, paid by her guardian');
  ok(why(await call('tutor.add_client', { tenantId, learnerId: 'l', name: 'Again' }, 't')) === 'client_exists', 'once per learner');
  ok(why(await call('tutor.add_client', { tenantId, learnerId: 'm', name: '   ' }, 't')) === 'name', 'a name made of spaces is no name (S2-30)');
  const cm = (await call('tutor.add_client', { tenantId, learnerId: 'm', name: 'Max' }, 't')).value.data;
  await call('tutor.note', { tenantId, clientId: cl.id, text: 'Struggles with fractions' }, 't');
  ok(code(await call('tutor.note', { tenantId, clientId: cl.id, text: 'Mine' }, 'l')) === 'auth.forbidden', 'a learner writes no note');
  const asT = (await call('tutor.get_client', { tenantId, clientId: cl.id }, 't')).value.data;
  const asL = (await call('tutor.get_client', { tenantId, clientId: cl.id }, 'l')).value.data;
  const asG = (await call('tutor.get_client', { tenantId, clientId: cl.id }, 'g')).value.data;
  ok(asT.notes?.length === 1 && asL.notes === undefined && asG.notes === undefined, 'the tutor reads the notes; the learner and the guardian do not');
  const exL = await store.transact('l', tx => tx.retention.exportParts(tenantId, 'l'));
  const exT = await store.transact('t', tx => tx.retention.exportParts(tenantId, 't'));
  ok(exL && exL.tutor_client_notes.length === 0 && exL.tutor_clients.length === 1, 'Lena’s export holds her client record, not the tutor’s notes about her (ADR 042, R2-S2-12)');
  ok(exT && exT.tutor_client_notes.length === 1, 'the notes are in the export of the tutor who wrote them');
  ok(code(await call('tutor.get_client', { tenantId, clientId: cl.id }, 'm')) === 'state.not_found', 'm does not read Lena');
  const before = deniedOf('tutor.book').length;
  const byOwner = await call('tutor.book', { tenantId, clientId: cl.id, startsAt: iso(now + 3 * 86_400_000) }, 'm');
  ok(code(byOwner) === 'state.not_found', 'm books nothing for Lena (cannot even read her)');
  ok(deniedOf('tutor.book').length === before, 'not found is not a denial');

  // 2 · availability on the tutor's own clock: Monday 17:00–19:00 Athens, one-hour lessons, a 30-minute pause
  const none = await call('tutor.get_availability', { tenantId }, 't');
  ok(code(none) === 'ok' && none.value.data.saved === false && none.value.data.rules.length === 0 && none.value.data.timeZone === 'Europe/Athens' && none.value.data.lessonMinutes === 60 && none.value.data.freeCancelHours === 24, 'no hours yet: the tenant’s settings prefill the form, with no window (S2-03, ADR 049)');
  ok(JSON.stringify(none.value.data.defaults) === JSON.stringify({ timeZone: 'Europe/Athens', lessonMinutes: 60, bufferMinutes: 0, noticeHours: 0, horizonDays: 60, freeCancelHours: 24, lateCancelPercent: 100 }), 'the defaults come with the answer (R2-S2-03)');
  ok(why(await call('tutor.set_availability', { tenantId, timeZone: 'Mars/Olympus', rules: [], lessonMinutes: 60 }, 't')) === 'time_zone', 'a time zone that does not exist');
  ok(why(await call('tutor.set_availability', { tenantId, timeZone: 'Europe/Athens', rules: [{ day: 1, start: '17:00', end: '18:00' }, { day: 1, start: '17:30', end: '19:00' }], lessonMinutes: 60 }, 't')) === 'overlap', 'two windows of a day that overlap');
  const av = await call('tutor.set_availability', { tenantId, timeZone: 'Europe/Athens', rules: [{ day: 1, start: '17:00', end: '19:00' }, { day: 7, start: '03:00', end: '04:00' }], lessonMinutes: 60, bufferMinutes: 30, noticeHours: 2, freeCancelHours: 24, lateCancelPercent: 50 }, 't');
  ok(code(av) === 'ok' && av.value.receipt.events.length === 1, 'set (TutorAvailabilitySet)');
  const got = await call('tutor.get_availability', { tenantId }, 't');
  const { saved, defaults, ...shape } = got.ok ? got.value.data : {};
  ok(saved === true && JSON.stringify(shape) === JSON.stringify(av.value.data), 'read back whole: windows and policy as saved (S2-03)');
  ok(defaults?.timeZone === 'Europe/Athens' && defaults.lessonMinutes === 60, 'and the defaults still come with saved hours (R2-S2-03)');
  const resave = await call('tutor.set_availability', { tenantId, ...Object.fromEntries(Object.entries(shape).filter(([k]) => !['tutorId', 'setAt'].includes(k))) }, 't');
  const after = (await call('tutor.get_availability', { tenantId }, 't')).value.data;
  ok(code(resave) === 'ok' && JSON.stringify(after.rules) === JSON.stringify(shape.rules) && after.lateCancelPercent === 50 && after.bufferMinutes === 30 && after.noticeHours === 2, 'saved again unchanged: nothing is lost');
  ok((await call('tutor.get_availability', { tenantId, tutorId: 't' }, 'l')).value.data.lateCancelPercent === 50, 'a learner reads the tutor’s policy');
  ok(code(await call('tutor.get_availability', { tenantId }, 'x')) === 'state.not_found', 'an outsider reads nothing');
  const slots = async (from, to, asker = 'l') => {
    const r = await call('tutor.find_slots', { tenantId, tutorId: 't', from: iso(from), to: iso(to) }, asker);
    return r.ok ? r.value.data.slots.map(s => s.startsAt) : r;
  };
  // Mondays 22 March (UTC+2), 29 March (UTC+3, summer time began 28 March), 25 October (UTC+3), 1 November (UTC+2)
  const march = await slots(Date.UTC(2027, 2, 22), Date.UTC(2027, 2, 30));
  ok(JSON.stringify(march) === JSON.stringify(['2027-03-22T15:00:00.000Z', '2027-03-29T14:00:00.000Z']), `17:00 in Athens on both sides of the March change (got ${JSON.stringify(march)})`);
  ok(!march.some(s => s.startsWith('2027-03-28')), 'Sunday 28 March 03:00 does not exist in Athens: no slot');
  now = Date.UTC(2027, 9, 20, 9);
  const october = await slots(Date.UTC(2027, 9, 25), Date.UTC(2027, 10, 2));
  ok(JSON.stringify(october) === JSON.stringify(['2027-10-25T14:00:00.000Z', '2027-10-31T00:00:00.000Z', '2027-11-01T15:00:00.000Z']), `17:00 across the October change, and 03:00 on 31 October once, its first time (got ${JSON.stringify(october)})`);
  ok(code(await call('tutor.find_slots', { tenantId, tutorId: 't', from: iso(now), to: iso(now + 90 * DAY) }, 'l')) === 'input.constraint', 'at most 62 days at once');
  ok(code(await call('tutor.find_slots', { tenantId, tutorId: 't', from: iso(now), to: iso(now + DAY) }, 'x')) === 'state.not_found', 'an outsider finds nothing');
  now = Date.UTC(2027, 2, 15, 9);

  // 3 · booking: a learner an offered slot, the tutor any time; never two at once
  const mon = Date.UTC(2027, 2, 22, 15); // Monday 22 March, 17:00 Athens
  const book = (clientId, at, asker, minutes) => call('tutor.book', { tenantId, clientId, startsAt: iso(at), ...(minutes ? { minutes } : {}) }, asker);
  ok(why(await book(cl.id, mon + 30 * 60_000, 'l')) === 'not_offered', 'not a slot the tutor offers');
  ok(code(await book(cm.id, mon, 'l')) === 'state.not_found', 'l books no lesson of Max (Max is not l’s to see)');
  const b1 = await book(cl.id, mon, 'l');
  ok(code(b1) === 'ok' && b1.value.data.endsAt === iso(mon + H) && b1.value.receipt.events.length === 1, 'l books Monday 17:00 (BookingConfirmed)');
  ok(why(await book(cm.id, mon, 'm')) === 'not_offered', 'the slot is no longer offered to m');
  ok(why(await book(cm.id, mon + 30 * 60_000, 't')) === 'taken', 'the tutor cannot book over it either');
  ok(why(await book(cm.id, mon - 30 * 60_000, 't')) === 'taken', 'nor from the other side');
  const [p1, p2] = await Promise.all([book(cm.id, mon + 2 * H, 't'), book(cl.id, mon + 2 * H + 15 * 60_000, 't')]);
  ok([p1, p2].filter(r => r.ok).length === 1 && [p1, p2].some(r => why(r) === 'taken'), 'two at once: one is booked, the other refused');
  const left = await slots(Date.UTC(2027, 2, 22), Date.UTC(2027, 2, 23));
  ok(left.length === 0, 'with the pause, Monday’s other hour is gone too');
  const byG = await book(cl.id, Date.UTC(2027, 2, 29, 14), 'g');
  ok(code(byG) === 'ok' && byG.value.data.bookedBy === 'g', 'the guardian books for Lena');
  ok(why(await book(cl.id, now - H, 't')) === 'in_past', 'not in the past');

  // 3b · a learner's and a guardian's own lessons, and the tutor's week in one read
  const mineL = (await call('tutor.list_my_clients', { tenantId }, 'l')).value.data.items;
  ok(mineL.length === 1 && mineL[0].id === cl.id && mineL[0].nextBooking?.id === b1.value.data.id && mineL[0].notes === undefined, 'Lena’s own client record with her next lesson, no notes');
  const mineG = (await call('tutor.list_my_clients', { tenantId }, 'g')).value.data.items;
  ok(mineG.length === 1 && mineG[0].id === cl.id, 'and her guardian’s');
  ok((await call('tutor.list_my_clients', { tenantId }, 't')).value.data.items.length === 0, 'the tutor is nobody’s client');
  ok(code(await call('tutor.list_my_clients', { tenantId }, 'x')) === 'state.not_found', 'an outsider reads nothing');
  const week = (await call('tutor.list_bookings', { tenantId, from: iso(Date.UTC(2027, 2, 22)), to: iso(Date.UTC(2027, 2, 30)) }, 't')).value.data.items;
  ok(week.length >= 2 && week.every(b => b.tutorId === 't' && typeof b.clientName === 'string'), 'the tutor’s week, each lesson with its client’s name');
  ok((await call('tutor.list_bookings', { tenantId, from: iso(Date.UTC(2027, 2, 22)), to: iso(Date.UTC(2027, 2, 30)) }, 'l')).value.data.items.length === 0, 'a learner tutors no lessons');
  ok(why(await call('tutor.list_bookings', { tenantId, from: iso(now), to: iso(now + 90 * DAY) }, 't')) === 'span', 'at most 62 days at once');

  // 4 · cancelling: late on the learner's side charges the policy's share; the tutor's never
  const id1 = b1.value.data.id;
  ok(code(await call('tutor.cancel', { tenantId, bookingId: id1 }, 'm')) === 'state.not_found', 'm cancels nothing of Lena’s');
  now = mon - 3 * H;
  const c1 = await call('tutor.cancel', { tenantId, bookingId: id1, reason: 'Ill' }, 'l');
  ok(code(c1) === 'ok' && c1.value.data.late === true && c1.value.data.chargePercent === 50 && c1.value.receipt.events.length === 1, 'three hours before: late, half is charged (BookingCancelled)');
  const again = await call('tutor.cancel', { tenantId, bookingId: id1 }, 'l');
  ok(code(again) === 'ok' && again.value.data.already === true && again.value.receipt.events[0] === c1.value.receipt.events[0], 'cancelling again: the same answer and event');
  now = Date.UTC(2027, 2, 25, 9);
  const c2 = await call('tutor.cancel', { tenantId, bookingId: byG.value.data.id }, 't');
  ok(code(c2) === 'ok' && c2.value.data.late === false && c2.value.data.chargePercent === 0, 'the tutor cancels: never late');
  ok((await slots(Date.UTC(2027, 2, 29), Date.UTC(2027, 2, 30))).length === 1, 'the cancelled lesson’s time is free again');

  // 4b · once a lesson started, only its tutor cancels it (S2-05)
  const held = (await book(cl.id, Date.UTC(2027, 3, 5, 14), 't')).value.data.id;
  now = Date.UTC(2027, 3, 7, 9);
  const afterwards = await call('tutor.cancel', { tenantId, bookingId: held }, 'l');
  ok(why(afterwards) === 'started', 'the learner cannot cancel a lesson two days after it took place');
  ok(why(await call('tutor.cancel', { tenantId, bookingId: held }, 'g')) === 'started', 'nor the guardian');
  ok(code(await call('tutor.cancel', { tenantId, bookingId: held, reason: 'not held' }, 't')) === 'ok', 'the tutor may (a lesson not held)');
  now = Date.UTC(2027, 2, 25, 9);

  // 5 · audit and events: ids only
  const events = outbox.rows().map(r => r.event).filter(e => e.source === '/noema/tutor');
  ok(events.length > 0 && events.every(e => !JSON.stringify(e.data).includes('Lena') && !JSON.stringify(e.data).includes('fractions')), 'events carry ids only');

  // 6 · erasure of the learner: Lena, her notes and bookings go
  await store.transact('t', tx => tx.retention.requestErasure({ id: 'er_lena0001', tenantId, subjectId: 'l', requestedBy: 't', status: 'requested', createdAt: now, finishedAt: null }));
  const erased = await store.transact('t', tx => tx.retention.eraseStep('er_lena0001', 'enrolment', now));
  ok(erased && erased.erased['tutor_clients'] === 1, 'Lena’s client goes');
  ok(store.db.t.tutorNotes.length === 0 && [...store.db.t.tutorBookings.values()].every(b => b.learnerId !== 'l'), 'with her notes and bookings');

  console.log(fails ? `${fails} FAILED, ${passes} passed` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
