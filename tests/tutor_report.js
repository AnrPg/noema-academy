#!/usr/bin/env node
// Gate of plan T1-TUT part 3 (docs/adr/044): progress reports, lesson reminders and calendars over the operation bus,
// in memory. A report is always previewed first and sent as previewed, once, to the client's learner and the paying
// guardian; it is refused when what it describes changed since the preview; drafts are the tutor's alone. A day before
// a lesson its learner, the paying guardian and the tutor are reminded, once. A calendar file holds the lessons.
// (The same rules in the database: tests/rls_isolation.py.)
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
  const { handleReportOperations } = await src('features/tutoring/application/reports.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { manualProvider, paymentProviders } = await src('adapters/payments/manual.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryLessonReminders } = await src('adapters/memory/tenancy.ts');

  const H = 3_600_000;
  const DAY = 24 * H;
  let now = Date.UTC(2027, 2, 15, 9); // Monday 15 March 2027
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId, providers: paymentProviders(manualProvider) };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleTutoringOperations(bus, deps);
  handlePaymentOperations(bus, deps);
  handleReportOperations(bus, deps);
  handleNotifyOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'tutor:read', 'tutor:write', 'comm:read', 'comm:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner t tutors, u teaches too; learners l and m; g is l's guardian and pays
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 't')).value.data.id;
  for (const [p, role] of [['u', 'teacher'], ['l', 'learner'], ['m', 'learner'], ['g', 'guardian']])
    await store.transact('t', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await store.transact('t', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 't', createdAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'T', signerRole: 'Owner' }, 't');
  const cl = (await call('tutor.add_client', { tenantId, learnerId: 'l', name: 'Lena', guardianId: 'g' }, 't')).value.data;
  const cm = (await call('tutor.add_client', { tenantId, learnerId: 'm', name: 'Max' }, 't')).value.data;
  await call('tutor.set_availability', { tenantId, timeZone: 'Europe/Athens', rules: [{ day: 1, start: '09:00', end: '21:00' }, { day: 3, start: '09:00', end: '21:00' }], lessonMinutes: 60, freeCancelHours: 24, lateCancelPercent: 50 }, 't');
  const book = async (clientId, at) => (await call('tutor.book', { tenantId, clientId, startsAt: iso(at) }, 't')).value.data.id;
  const mon = Date.UTC(2027, 2, 15, 15);
  const b1 = await book(cl.id, mon);
  const b2 = await book(cl.id, mon + 2 * DAY);
  const b3 = await book(cl.id, mon + 7 * DAY);
  await book(cm.id, mon + 3 * H);

  // 1 · reminders: a day ahead, once, to the learner, the paying guardian and the tutor
  const reminders = memoryLessonReminders(store);
  const mine = async p => (await call('comm.get_notifications', {}, p)).value.data.notifications.filter(x => x.kind === 'tutor.reminder');
  ok((await reminders.remind(now, DAY, 50)) === 2, 'two lessons today: Lena’s and Max’s');
  ok((await reminders.remind(now, DAY, 50)) === 0, 'reminded once');
  const lr = await mine('l');
  ok(lr.length === 1 && lr[0].params.bookingId === b1, 'Lena is reminded of her lesson');
  ok((await mine('g')).length === 1 && (await mine('t')).length === 2 && (await mine('m')).length === 1, 'her paying guardian, the tutor of both, and Max');
  ok((await mine('u')).length === 0, 'nobody else');

  // 2 · lessons happen, one is cancelled late, money moves
  now = mon + 2 * DAY - 3 * H;
  await call('tutor.cancel', { tenantId, bookingId: b2, reason: 'Ill' }, 'l');
  now = mon + 3 * DAY;
  await call('tutor.record_charge', { tenantId, clientId: cl.id, for: 'lesson', bookingId: b1, amount: 2500, currency: 'EUR' }, 't');
  await call('tutor.record_payment', { tenantId, clientId: cl.id, amount: 1000, currency: 'EUR', method: 'cash' }, 't');

  // 3 · preview: figures and a message, a draft only the tutor reads
  const period = { from: iso(Date.UTC(2027, 2, 1)), to: iso(Date.UTC(2027, 3, 1)) };
  ok(why(await call('tutor.preview_progress_report', { tenantId, clientId: cl.id, ...period }, 'l')) === 'not_allowed', 'a learner writes no report');
  ok(code(await call('tutor.preview_progress_report', { tenantId, clientId: cl.id, ...period }, 'u')) === 'state.not_found', 'nor another teacher');
  ok(why(await call('tutor.preview_progress_report', { tenantId, clientId: cl.id, from: period.to, to: period.from }, 't')) === 'period', 'a period that ends before it starts');
  const pv = await call('tutor.preview_progress_report', { tenantId, clientId: cl.id, ...period, message: 'Fractions are much better.' }, 't');
  ok(code(pv) === 'ok' && pv.value.receipt.events.length === 1, 'previewed (ReportPreviewed)');
  const draft = pv.value.data;
  ok(JSON.stringify(draft.figures) === JSON.stringify({ lessons: 1, minutes: 60, cancelled: 1, lateCancelled: 1, upcoming: 1, balances: [{ currency: 'EUR', owed: 1500 }] }), `one lesson held, one cancelled late, one to come, 15 euros owed (got ${JSON.stringify(draft.figures)})`);
  ok(draft.status === 'draft' && draft.recipients === undefined, 'a draft, sent to nobody');
  for (const p of ['l', 'g']) ok(code(await call('tutor.get_report', { tenantId, reportId: draft.id }, p)) === 'state.not_found', `${p} reads no draft`);
  ok((await call('tutor.get_report', { tenantId, clientId: cl.id }, 't')).value.data.reports.length === 1, 'the tutor reads it');

  // 4 · what it describes changes: send is refused until previewed again
  await call('tutor.cancel', { tenantId, bookingId: b3 }, 't');
  ok(why(await call('tutor.send_progress_report', { tenantId, reportId: draft.id }, 't')) === 'stale', 'a lesson was cancelled since the preview: preview it again');
  const pv2 = (await call('tutor.preview_progress_report', { tenantId, clientId: cl.id, ...period, message: 'Fractions are much better.' }, 't')).value.data;
  ok(pv2.figures.upcoming === 0 && pv2.figures.cancelled === 2, 'the new preview shows it');
  const kept = (await call('tutor.get_report', { tenantId, clientId: cl.id }, 't')).value.data.reports;
  ok(kept.length === 1 && kept[0].id === pv2.id, 'the new preview of the same period replaces the old draft (drafts never pile up, S2-29)');
  ok(code(await call('tutor.get_report', { tenantId, reportId: draft.id }, 't')) === 'state.not_found', 'the old draft is gone');
  ok(code(await call('tutor.send_progress_report', { tenantId, reportId: pv2.id }, 'u')) === 'state.not_found', 'another teacher sends nothing of t’s');

  // 5 · sent once, as previewed, to the learner and the paying guardian
  const sent = await call('tutor.send_progress_report', { tenantId, reportId: pv2.id }, 't');
  ok(code(sent) === 'ok' && sent.value.data.status === 'sent' && JSON.stringify(sent.value.data.recipients) === '["l","g"]' && sent.value.receipt.events.length === 1, 'sent to Lena and her guardian (ReportSent)');
  ok(why(await call('tutor.send_progress_report', { tenantId, reportId: pv2.id }, 't')) === 'sent', 'sent once');
  for (const p of ['l', 'g']) {
    const r = await call('tutor.get_report', { tenantId, reportId: pv2.id }, p);
    ok(code(r) === 'ok' && r.value.data.report.message === 'Fractions are much better.' && JSON.stringify(r.value.data.report.figures) === JSON.stringify(pv2.figures), `${p} reads it as previewed`);
    const told = (await call('comm.get_notifications', {}, p)).value.data.notifications.filter(x => x.kind === 'tutor.report');
    ok(told.length === 1 && told[0].params.reportId === pv2.id, `${p} is told`);
  }
  ok(code(await call('tutor.get_report', { tenantId, reportId: pv2.id }, 'm')) === 'state.not_found', 'Max reads nothing of Lena’s');
  ok((await call('tutor.get_report', { tenantId, clientId: cl.id }, 'l')).value.data.reports.length === 1, 'Lena sees only the sent one, not the stale draft');

  // 6 · calendars
  const cal = await call('tutor.get_calendar', { tenantId, from: period.from, to: period.to }, 't');
  ok(code(cal) === 'ok' && cal.value.data.events === 4 && cal.value.data.ics.startsWith('BEGIN:VCALENDAR\r\n'), 'the tutor’s month: four lessons');
  ok(cal.value.data.ics.includes('SUMMARY:Lena') && cal.value.data.ics.includes('SUMMARY:Max') && cal.value.data.ics.includes('STATUS:CANCELLED'), 'each named by its client, cancelled ones marked');
  const lc = await call('tutor.get_calendar', { tenantId, clientId: cl.id, from: period.from, to: period.to, title: 'Μαθηματικά' }, 'g');
  ok(code(lc) === 'ok' && lc.value.data.events === 3 && lc.value.data.ics.includes('SUMMARY:Μαθηματικά') && !lc.value.data.ics.includes('Max'), 'the guardian’s file of Lena’s lessons, in their own words');
  ok(code(await call('tutor.get_calendar', { tenantId, clientId: cl.id }, 'm')) === 'state.not_found', 'Max gets no file of Lena’s');

  // 7 · events carry ids only; erasure takes the reports with the client
  const events = outbox.rows().map(r => r.event).filter(e => /Report/.test(e.type));
  ok(events.length === 3 && events.every(e => !JSON.stringify(e.data).includes('Fractions') && !JSON.stringify(e.data).includes('Lena')), 'events carry ids only');
  await store.transact('t', tx => tx.retention.requestErasure({ id: 'er_lena0001', tenantId, subjectId: 'l', requestedBy: 't', status: 'requested', createdAt: now, finishedAt: null }));
  const erased = await store.transact('t', tx => tx.retention.eraseStep('er_lena0001', 'enrolment', now));
  ok(erased && erased.erased['tutor_reports'] === 1, `Lena’s report goes (got ${JSON.stringify(erased?.erased)})`);

  console.log(fails ? `${fails} FAILED, ${passes} passed` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
