#!/usr/bin/env node
// Gate of plan E1-SHARE (docs/adr/018): the share contract per enrolment, over the operation bus, in memory. A teacher of
// the class proposes; the learner accepts (with consent to learning_data) or declines; the device filters its learning
// log by the contract and only what it covers leaves (20 events in, only the allowed ones out); the server checks each
// again and refuses a batch with anything else; the teacher and the learner read the same events and totals; ending the
// contract, withdrawing consent or leaving stops it; the learner previews and exports what the server holds.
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
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { shareBatch } = await src('features/study/domain/share/filter.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  const D = (d, h = 10) => Date.UTC(2026, 11, d, h);
  let now = D(23, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleShareOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'learn:read', 'learn:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const reason = r => (r.ok ? '' : r.error.params?.reason ?? r.error.params?.rule ?? '');

  // a tutoring practice: owner o, teachers t and u; learners l and m in t's class; x is outside
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [['t', 'teacher'], ['u', 'teacher']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const physics = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: physics.id }, 't')).value.data;
  const le = (await call('enrol.accept_invitation', { code: inv.code }, 'l')).value.data.enrolmentId;
  const me = (await call('enrol.accept_invitation', { code: inv.code }, 'm')).value.data.enrolmentId;
  ok(le && me, 'l and m join the class');

  // 1 · the proposal: a teacher of the class or a manager; never the learner or another teacher
  const terms = { subjects: ['phys'], types: ['answer.given', 'chapter.finished'], detail: 'raw', from: '2026-12-23T00:00:00Z', days: 2 };
  const propose = (asker, t = terms, enrolmentId = le) => call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId, terms: t }, asker);
  ok(code(await propose('u')) === 'state.not_found', 'a teacher of another class proposes nothing (the enrolment is not theirs to see)');
  ok(reason(await propose('l')) === 'not_allowed', 'the learner proposes nothing');
  ok(code(await propose('x')) === 'state.not_found', 'someone outside learns nothing');
  ok(code(await propose('t', { ...terms, types: ['reflection.recorded'] })) === 'input.invalid', 'a personal record is never on offer (reflection.recorded)');
  const made = await propose('t');
  ok(code(made) === 'ok' && made.value.data.state === 'proposed' && made.value.receipt.events.length === 1, 'the class’s teacher proposes (ShareContractChanged)');
  const sc = made.value.data;
  ok(sc.until === '2026-12-25T00:00:00.000Z' && sc.personId === 'l', 'for two days, about l');

  // 2 · the learner sees it; another learner does not
  const mine = (await call('learn.get_share_contract', { tenantId }, 'l')).value.data.contracts;
  ok(mine.length === 1 && mine[0].id === sc.id && mine[0].state === 'proposed', 'l sees the proposal');
  ok((await call('learn.get_share_contract', { tenantId }, 'm')).value.data.contracts.length === 0, 'm has none');
  ok(code(await call('learn.get_share_contract', { tenantId, contractId: sc.id }, 'm')) === 'state.not_found', 'and does not see l’s');
  ok(code(await call('learn.get_share_contract', { tenantId, contractId: sc.id }, 'u')) === 'state.not_found', 'nor does a teacher of another class');

  // 3 · accepting: only the learner, and only with their consent to learning data
  const set = (asker, action, contractId = sc.id) => call('learn.set_share_contract', { tenantId, action, contractId }, asker);
  ok(reason(await set('t', 'accept')) === 'not_allowed', 'the teacher does not accept for the learner');
  ok(reason(await set('l', 'accept')) === 'no_consent', 'no consent to learning data: no contract');
  await call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, 'l');
  const accepted = await set('l', 'accept');
  ok(code(accepted) === 'ok' && accepted.value.data.state === 'active', 'l accepts: the contract is active');
  const again = await set('l', 'accept');
  ok(code(again) === 'ok' && again.value.receipt.events[0] === accepted.value.receipt.events[0], 'accepting again is the same answer and the same event');
  ok(reason(await set('l', 'decline')) === 'state', 'an accepted contract is not declined afterwards');

  // 4 · the device: 20 events of the log, only the allowed ones leave
  const hlc = (t, k = 0) => `${String(t).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev1`;
  const ev = (k, type, subject, t, data = {}) => ({ v: 1, id: `ev_${String(k).padStart(2, '0')}`, hlc: hlc(t, k), day: new Date(t).toISOString().slice(0, 10), device: 'dev1', account: 'l', type, ...(subject ? { subject, item: 'q' + k } : {}), data });
  const log = [
    ev(1, 'answer.given', 'phys-s01', D(23, 8), { ok: true }), // ✓
    ev(2, 'answer.given', 'phys-s01', D(23, 9), { ok: false }), // ✓
    ev(3, 'answer.given', 'phys:mech', D(23, 11), { ok: true }), // ✓ (phys:…)
    ev(4, 'chapter.finished', 'phys-s02', D(24, 7)), // ✓
    ev(5, 'answer.given', 'phys', D(24, 8), { ok: true }), // ✓ (the subject itself)
    ev(6, 'answer.given', 'phys-s03', D(24, 9), { ok: true }), // ✓
    ev(7, 'answer.given', 'phys-s03', D(24, 10), { ok: false }), // ✓
    ev(8, 'answer.given', 'physics-a', D(23, 10)), // ✗ another subject that only starts the same
    ev(9, 'answer.given', 'chem-s01', D(23, 10)), // ✗ another subject
    ev(10, 'answer.given', 'phys-s01', D(22, 20)), // ✗ before the contract
    ev(11, 'answer.given', 'phys-s01', D(25, 1)), // ✗ after it
    ev(12, 'card.reviewed', 'phys-s01', D(23, 12)), // ✗ a type not in the terms
    ev(13, 'reflection.recorded', 'phys-s01', D(23, 12)), // ✗ never shared
    ev(14, 'metacog.stage_set', 'phys-s01', D(23, 12)), // ✗ never shared
    ev(15, 'setting.changed', undefined, D(23, 12)), // ✗ never shared, no subject
    ev(16, 'prediction.recorded', 'phys-s01', D(23, 13)), // ✗ never shared
    ev(17, 'day.active', undefined, D(23, 13)), // ✗ no subject, not in the terms
    ev(18, 'hint.used', 'phys-s01', D(23, 14)), // ✗ not in the terms
    ev(19, 'chapter.finished', 'chem-s01', D(24, 7)), // ✗ another subject
    ev(20, 'error.cause_reported', 'phys-s01', D(24, 8)), // ✗ never shared
  ];
  const allowed = ['ev_01', 'ev_02', 'ev_03', 'ev_04', 'ev_05', 'ev_06', 'ev_07'];
  const filterTerms = { ...terms, from: Date.parse(sc.from), until: Date.parse(sc.until) };
  const batch = shareBatch(filterTerms, log, null, '2026-12-24');
  ok(log.length === 20 && JSON.stringify(batch.events.map(e => e.eventId)) === JSON.stringify(allowed), `20 events, only the allowed ones leave (${batch.events.map(e => e.eventId).join(', ')})`);
  ok(batch.cursor && batch.cursor.hlc === hlc(D(25, 1), 11) && batch.cursor.id === 'ev_11', 'the cursor is the last event looked at (stamp and id)');
  ok(shareBatch(filterTerms, log, batch.cursor, '2026-12-24').events.length === 0, 'nothing new after it');
  ok(batch.events[0].data.ok === true && batch.events[0].subject === 'phys-s01', 'each with its data, raw');
  // events that share a stamp (a migrated log) are never skipped between batches
  const same = [1, 2, 3, 4, 5].map(k => ({ ...ev(k, 'answer.given', 'phys-s01', D(23, 8)), hlc: hlc(D(23, 8)) }));
  const s1 = shareBatch(filterTerms, same, null, '2026-12-24', 2);
  const s2 = shareBatch(filterTerms, same, s1.cursor, '2026-12-24', 2);
  const s3 = shareBatch(filterTerms, same, s2.cursor, '2026-12-24', 2);
  ok([...s1.events, ...s2.events, ...s3.events].map(e => e.eventId).join() === 'ev_01,ev_02,ev_03,ev_04,ev_05', 'events of one stamp go in batches of 2, none lost');
  // a Roadmap's events name the Roadmap, not a subject
  const rmTerms = { subjects: ['cphys2'], types: ['roadmap.level.reached'], detail: 'raw', from: D(23, 0), until: null };
  const rm = { v: 1, id: 'ev_rm1', hlc: hlc(D(23, 12)), day: '2026-12-23', device: 'dev1', account: 'l', type: 'roadmap.level.reached', data: { roadmap: 'cphys2', level: 1, from: 'steps', how: 'mastered' } };
  ok(shareBatch(rmTerms, [rm, { ...rm, id: 'ev_rm2', data: { ...rm.data, roadmap: 'cchem1' } }], null, '2026-12-24').events.map(e => e.eventId).join() === 'ev_rm1', 'a Roadmap named by the terms lets its events through, another does not');
  now = D(24, 18);
  const sent = await call('learn.share_events', { tenantId, contractId: sc.id, events: batch.events }, 'l');
  ok(code(sent) === 'ok' && sent.value.data.kept === 7 && sent.value.data.already === 0, 'the server keeps the 7');
  const resent = await call('learn.share_events', { tenantId, contractId: sc.id, events: batch.events }, 'l');
  ok(code(resent) === 'ok' && resent.value.data.kept === 0 && resent.value.data.already === 7 && resent.value.receipt.events[0] === sent.value.receipt.events[0], 'sent again: kept once, the same event');

  // 5 · the server checks again: one event outside and nothing of the batch is kept
  const out = k => ({ eventId: log[k - 1].id, type: log[k - 1].type, ...(log[k - 1].subject ? { subject: log[k - 1].subject } : {}), day: log[k - 1].day, hlc: log[k - 1].hlc, data: log[k - 1].data });
  for (const k of [8, 9, 10, 11, 12, 18, 19]) {
    const r = await call('learn.share_events', { tenantId, contractId: sc.id, events: [out(1), out(k)] }, 'l');
    ok(reason(r) === 'outside_contract', `the server refuses a batch with ${log[k - 1].id} (${log[k - 1].type} ${log[k - 1].subject ?? ''})`);
  }
  for (const k of [13, 14, 16, 20]) ok(code(await call('learn.share_events', { tenantId, contractId: sc.id, events: [out(k)] }, 'l')) === 'input.invalid', `${log[k - 1].type} cannot even be named`);
  ok(reason(await call('learn.share_events', { tenantId, contractId: sc.id, events: [{ ...out(1), eventId: 'agg:2026-12-23:phys-s01:answer.given', data: { count: 3 } }] }, 'l')) === 'outside_contract', 'a raw contract takes no daily totals');
  ok(code(await call('learn.share_events', { tenantId, contractId: sc.id, events: [out(1)] }, 't')) === 'state.not_found', 'only the learner sends');
  ok(code(await call('learn.share_events', { tenantId, contractId: sc.id, events: [out(1)] }, 'm')) === 'state.not_found', 'another learner cannot send into it');

  // 6 · what the teacher sees, the learner sees
  const read = (asker, extra = {}) => call('learn.get_shared_events', { tenantId, contractId: sc.id, ...extra }, asker);
  const tv = (await read('t')).value.data.events.map(e => e.eventId);
  const lv = (await read('l')).value.data.events.map(e => e.eventId);
  ok(JSON.stringify(tv) === JSON.stringify(allowed) && JSON.stringify(lv) === JSON.stringify(allowed), 'the teacher and the learner read the same 7, in time order');
  ok(code(await read('m')) === 'state.not_found' && code(await read('u')) === 'state.not_found', 'another learner or teacher reads nothing');
  const p1 = (await read('t', { limit: 3 })).value.data;
  const p2 = (await read('t', { limit: 3, cursor: p1.next })).value.data;
  const p3 = (await read('t', { limit: 3, cursor: p2.next })).value.data;
  ok([...p1.events, ...p2.events, ...p3.events].map(e => e.eventId).join() === allowed.join() && !p3.next, 'in pages of 3');
  const seenBy = async p => (await call('learn.get_share_contract', { tenantId, contractId: sc.id }, p)).value.data.contracts[0].seen;
  const st = await seenBy('t');
  ok(JSON.stringify(st) === JSON.stringify(await seenBy('l')), 'the same totals for both');
  ok(st.find(s => s.type === 'answer.given')?.count === 6 && st.find(s => s.type === 'chapter.finished')?.count === 1, '6 answers and 1 chapter');
  ok((await call('learn.get_share_contract', { tenantId, enrolmentId: le }, 'o')).value.data.contracts.length === 1, 'the owner sees the contracts of the enrolment');

  // a guardian of l reads what l reads, the enrolment included (so they see the same state)
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 'g', roles: ['guardian'], status: 'active', createdAt: now, updatedAt: now }));
  await store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: now }));
  ok((await store.transact('g', tx => tx.enrolment.enrolment(le)))?.id === le, 'the guardian sees l’s enrolment');
  const gs = (await call('learn.get_share_contract', { tenantId, contractId: sc.id }, 'g')).value?.data.contracts[0];
  ok(gs && gs.state === 'active' && JSON.stringify(gs.seen) === JSON.stringify(st), 'and the contract as l does, with the same totals');
  ok((await read('g')).value.data.events.length === 7, 'and its events');

  // 7 · per day: a manager proposes totals; only whole days leave, as counts
  const agg = (await propose('o', { subjects: ['phys'], types: ['answer.given'], detail: 'aggregate', from: '2026-12-23T00:00:00Z' })).value.data;
  ok(code(await set('l', 'accept', agg.id)) === 'ok', 'l accepts the daily totals');
  const ab = shareBatch({ subjects: ['phys'], types: ['answer.given'], detail: 'aggregate', from: Date.parse(agg.from), until: null }, log, null, '2026-12-24');
  ok(ab.events.length === 2 && ab.events.every(e => e.day === '2026-12-23' && e.eventId.startsWith('agg:')), 'only the finished day (23rd): one row per subject and type');
  const s01 = ab.events.find(e => e.subject === 'phys-s01');
  ok(s01?.data.count === 2 && s01.data.correct === 1 && Object.keys(s01.data).length === 2 && !s01.item, 'counts only: 2 answers, 1 right, no item');
  ok(ab.cursor && ab.cursor.id === 'ev_19', 'the walk stops before the first event of a day still running');
  ok((await call('learn.share_events', { tenantId, contractId: agg.id, events: ab.events }, 'l')).value?.data.kept === 2, 'the server keeps the rows');
  ok(reason(await call('learn.share_events', { tenantId, contractId: agg.id, events: [out(1)] }, 'l')) === 'outside_contract', 'a raw event does not go to a totals contract');
  const bad = [
    [{ ...s01, data: { count: 1, correct: { reflection: 'private text' } } }, 'a count that is not a number'],
    [{ ...s01, data: { count: 2, correct: 3 } }, 'more right than answered'],
    [{ ...s01, data: { count: 1.5, correct: 0 } }, 'a count that is not whole'],
    [{ ...s01, item: 'q1' }, 'an item'],
    [{ ...s01, data: { count: 2, correct: 1, ms: 300 } }, 'anything but the counts'],
    [{ ...s01, day: '2026-12-22' }, 'a day other than its id’s'],
    [{ ...s01, eventId: 'agg:2026-12-23:chem-s01:answer.given', subject: 'chem-s01' }, 'a subject outside the terms'],
  ];
  for (const [row, what] of bad)
    ok(reason(await call('learn.share_events', { tenantId, contractId: agg.id, events: [row] }, 'l')) === 'outside_contract', `a daily total with ${what} is refused`);
  // an event dated back to a day already sent: that day's row goes again, with the new total
  const backdated = { ...ev(21, 'answer.given', 'phys-s01', D(24, 20), { ok: true }), day: '2026-12-23' };
  now = D(25, 9);
  const lateBatch = shareBatch({ subjects: ['phys'], types: ['answer.given'], detail: 'aggregate', from: Date.parse(agg.from), until: null }, [...log, backdated], ab.cursor, '2026-12-25');
  const late23 = lateBatch.events.find(e => e.eventId === 'agg:2026-12-23:phys-s01:answer.given');
  ok(late23?.data.count === 3 && late23.data.correct === 2, 'the 23rd’s row is counted again from the whole log (3 answers, 2 right)');
  const lr = await call('learn.share_events', { tenantId, contractId: agg.id, events: lateBatch.events }, 'l');
  ok(code(lr) === 'ok' && lr.value.data.kept === lateBatch.events.length, `the newer totals are kept (${JSON.stringify(lr.value?.data ?? lr.error)})`);
  const rows = (await call('learn.get_shared_events', { tenantId, contractId: agg.id }, 't')).value.data.events;
  ok(rows.find(e => e.eventId === 'agg:2026-12-23:phys-s01:answer.given')?.data.count === 3 && rows.every(e => e.contractId === agg.id && e.enrolmentId === le), 'the teacher reads the new total, each row with its contract and enrolment');
  now = D(24, 18);

  // 8 · it stops: consent withdrawn (paused), the contract ended, its time over
  await call('iam.withdraw_consent', { tenantId, learnerId: 'l', purpose: 'learning_data' }, 'l');
  ok(reason(await call('learn.share_events', { tenantId, contractId: agg.id, events: ab.events }, 'l')) === 'contract_paused', 'consent withdrawn: nothing more is taken');
  ok((await call('learn.get_share_contract', { tenantId, contractId: agg.id }, 't')).value.data.contracts[0].state === 'paused', 'the teacher sees it paused');
  await call('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, 'l');
  ok(code(await set('u', 'end')) === 'state.not_found', 'a teacher of another class ends nothing');
  const ended = await set('t', 'end');
  ok(code(ended) === 'ok' && ended.value.data.state === 'ended', 'the class’s teacher ends it');
  ok(code(await set('t', 'end')) === 'ok' && (await set('l', 'end')).value?.receipt.events[0] === ended.value.receipt.events[0], 'ending again: the same answer');
  ok(reason(await call('learn.share_events', { tenantId, contractId: sc.id, events: batch.events }, 'l')) === 'contract_ended', 'nothing is taken after its end');
  ok((await read('t')).value.data.events.length === 7, 'what was shared stays readable until the retention period');
  const declined = (await propose('t')).value.data;
  ok(code(await set('l', 'decline', declined.id)) === 'ok' && reason(await set('l', 'accept', declined.id)) === 'state', 'a declined proposal stays declined');
  now = D(26, 9);
  const late = (await propose('t', { ...terms, from: '2026-12-26T00:00:00Z', days: 1 })).value.data;
  now = D(28, 9);
  ok(reason(await set('l', 'accept', late.id)) === 'state', 'a proposal whose time is over cannot be accepted');

  // a contract whose time runs out: its events are kept for the period after its end, like an ended one's
  const short = (await propose('t', { ...terms, from: new Date(now - 3_600_000).toISOString(), days: 1 })).value.data;
  ok(code(await set('l', 'accept', short.id)) === 'ok', 'l accepts a one-day contract');
  const sb = shareBatch({ ...terms, from: Date.parse(short.from), until: Date.parse(short.until) }, [ev(30, 'answer.given', 'phys-s01', now - 1000, { ok: true })], null, '2026-12-30');
  ok((await call('learn.share_events', { tenantId, contractId: short.id, events: sb.events }, 'l')).value?.data.kept === 1, 'and shares one answer');

  // 9 · portability: the learner sees and takes what the server holds
  const pv = (await call('enrol.portability_preview', { tenantId }, 'l')).value.data;
  ok(pv.enrolments === 1 && pv.contracts === 5 && pv.sharedEvents === 12 && pv.logStaysOnDevice === true, `the preview counts it (${JSON.stringify(pv)})`);
  const mv = (await call('enrol.portability_preview', { tenantId }, 'm')).value.data;
  ok(mv.contracts === 0 && mv.sharedEvents === 0, 'm holds no shared data');
  const exp = await call('enrol.export_my_learning', { tenantId }, 'l');
  ok(code(exp) === 'ok' && exp.value.data.events.length === 12 && exp.value.data.contracts.length === 5 && exp.value.receipt.events.length === 1, 'the export has all of it (LearningExportRequested)');
  // S2-34: the export comes in pages; joined, the pages hold the same events, in the same document shape
  const audits = async () => (await call('audit.search', { tenantId, limit: 500 }, 'o')).value.data.entries.filter(e => e.action === 'enrol.export_my_learning').length;
  const auditsBefore = await audits();
  const pages = [];
  let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await call('enrol.export_my_learning', { tenantId, limit: 5, ...(cursor ? { cursor } : {}) }, 'l');
    if (code(r) !== 'ok') { pages.push(r); break; }
    pages.push(r);
    cursor = r.value.data.next;
    if (!cursor) break;
  }
  const joined = pages.flatMap(p => p.value?.data.events ?? []);
  const key = e => `${e.contractId}|${e.hlc}|${e.eventId}`;
  ok(pages.length === 3 && pages.every(p => code(p) === 'ok' && p.value.data.events.length <= 5 && p.value.data.contracts.length === 5 && p.value.data.enrolments.length === 1), `the export comes in pages of at most 5 events, each a whole document (${pages.map(p => p.value?.data.events.length ?? code(p)).join(',')})`);
  ok(joined.length === 12 && new Set(joined.map(key)).size === 12 && JSON.stringify(joined.map(key).sort()) === JSON.stringify(exp.value.data.events.map(key).sort()), 'joined, the pages hold every event once');
  ok(pages.every(p => p.value.receipt.events.length === 1 && p.value.receipt.events[0] === pages[0].value.receipt.events[0]) && (await audits()) === auditsBefore + 1, 'only the first page is audited and told; every page names the export’s one event');
  ok(code(await call('enrol.export_my_learning', { tenantId, cursor: 'sc_nosuch000|x|y' }, 'l')) === 'input.invalid', 'a cursor of no contract of mine is refused');
  ok(code(await call('enrol.export_my_learning', { tenantId, cursor: pages[0].value.data.next }, 'm')) === 'input.invalid', 'another learner cannot follow my cursor');

  // 10 · while l's erasure is open nobody writes in their name; the erasure takes their contracts and shared events
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_l0001', tenantId, subjectId: 'l', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  ok(reason(await call('learn.share_events', { tenantId, contractId: agg.id, events: ab.events }, 'l')) === 'erasing', 'nothing is taken while l’s erasure is open');
  ok(code(await propose('t', terms, me)) === 'ok', '… others carry on');
  // the retention sweep: shared events of a contract ended more than a year ago go
  const before = (await read('t')).value.data.events.length;
  await store.transact('service:retention', tx => tx.retention.sweep(now + 200 * 86_400_000));
  ok((await read('t')).value.data.events.length === before, 'kept for the period after the end');
  const swept = await store.transact('service:retention', tx => tx.retention.sweep(now + 366 * 86_400_000));
  ok((await read('t')).value.data.events.length === 0 && Object.values(swept).some(v => v > 0), 'then swept');
  ok((await call('learn.get_shared_events', { tenantId, contractId: short.id }, 't')).value.data.events.length === 0, 'and so are those of the contract whose time ran out');
  ok((await call('learn.get_shared_events', { tenantId, contractId: agg.id }, 't')).value.data.events.length === 4, 'a running contract keeps its events');
  const step = await store.transact('o', tx => tx.retention.eraseStep('er_l0001', 'enrolment', now));
  ok(step && step.erased.share_contracts === 5 && step.erased.shared_events === 4, `the erasure takes l’s contracts and shared events (${JSON.stringify(step && step.erased)})`);
  ok((await call('learn.get_share_contract', { tenantId, enrolmentId: me }, 't')).value.data.contracts.every(c => c.proposedBy === 't'), 'm’s contract stays');

  // 11 · events and the audit log
  const types = new Set(outbox.rows().map(r => r.event.type));
  ok(types.has('noema.learn.ShareContractChanged.v1') && types.has('noema.learn.LearningEventsShared.v1') && types.has('noema.enrol.LearningExportRequested.v1'), 'the outbox has the events');
  const al = (await call('audit.search', { tenantId, limit: 500 }, 'o')).value.data.entries.map(e => `${e.action}:${e.outcome}`);
  for (const want of ['learn.set_share_contract:ok', 'learn.set_share_contract:denied', 'learn.share_events:ok', 'learn.share_events:denied', 'enrol.export_my_learning:ok'])
    ok(al.includes(want), `audited: ${want}`);
  ok((await call('audit.verify_chain', { tenantId }, 'o')).value.data.ok, 'the audit chain holds');

  console.log(`share_contract: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
