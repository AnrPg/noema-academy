#!/usr/bin/env node
// Gate of plan TH1-NOT (docs/adr/033): notifications over the operation bus and the worker's deliveries, in memory.
// Every notification reaches the app at once; e-mail only as the person chose, and never inside their quiet hours in
// their own time zone (summer time included): it waits until they end. A notification names ids only; the e-mail says
// what happened in the person's language, names no one, and links to the app. A busy mail service is tried again, a
// refusal fails, a missing service or address is skipped. Telling again changes nothing; the teller is never told.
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
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { deliverDue, notificationMail } = await src('features/communication/application/deliver.ts');
  const { loadEmailCatalogs } = await src('composition/email-catalogs.ts');
  const { MailError } = await src('ports/mailer.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryDeliveryQueue } = await src('adapters/memory/tenancy.ts');

  let now = Date.UTC(2026, 11, 23, 10);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleShareOperations(bus, deps);
  handleNotifyOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'learn:read', 'learn:write', 'comm:read', 'comm:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const inbox = async p => (await call('comm.get_notifications', {}, p)).value.data;

  // a practice: owner o, teacher t; learners a (Athens, quiet 22:00–07:00, e-mail for posts), y (New York, the same),
  // b (no choices: the app alone for posts)
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 't', roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  const enrol = {};
  for (const p of ['a', 'y', 'b']) enrol[p] = (await call('enrol.accept_invitation', { code: inv.code }, p)).value.data.enrolmentId;

  // 1 · the inviter hears of each new member, once
  const tj = (await inbox('t')).notifications.filter(x => x.kind === 'enrol.joined');
  ok(tj.length === 3 && tj.every(x => x.params.enrolmentId && !('personId' in x.params)), 'the teacher is told of 3 new members (ids only)');
  ok(tj.every(x => x.deliveries.length === 1 && x.deliveries[0].channel === 'email'), '… with an e-mail each by default');
  await call('enrol.accept_invitation', { code: inv.code }, 'a');
  ok((await inbox('t')).notifications.filter(x => x.kind === 'enrol.joined').length === 3, 'accepting again tells nobody again');

  // 2 · choices
  ok(code(await call('comm.set_preferences', { timeZone: 'Mars/Olympus' }, 'a')) === 'input.invalid', 'an unknown time zone is refused');
  const quiet = { quiet: { from: '22:00', to: '07:00' }, channels: { 'class.posted': ['email'] } };
  const set = await call('comm.set_preferences', { ...quiet, timeZone: 'Europe/Athens', locale: 'el' }, 'a');
  ok(code(set) === 'ok' && set.value.receipt.events.length === 1 && set.value.data.quiet.from === '22:00', 'a chooses quiet nights in Athens and e-mail for posts (NotificationPreferencesSet)');
  await call('comm.set_preferences', { ...quiet, timeZone: 'America/New_York' }, 'y');
  const ap = (await call('comm.get_preferences', {}, 'a')).value.data;
  ok(ap.timeZone === 'Europe/Athens' && ap.locale === 'el' && ap.channels['class.posted'][0] === 'email' && ap.channels['share.proposed'][0] === 'email', 'and reads them back, the rest at their defaults');
  ok((await call('comm.set_preferences', { locale: 'el' }, 'a')).value.data.quiet.to === '07:00', 'what is left out stays as it was');

  // 3 · a post at 23:30 in Athens (21:30Z) = 16:30 in New York
  now = Date.UTC(2026, 11, 23, 21, 30);
  const post = (await call('class.post', { tenantId, classId: cls.id, body: 'Homework is up' }, 't')).value.data;
  const an = (await inbox('a')).notifications.find(x => x.kind === 'class.posted');
  ok(an && an.params.postId === post.id && an.params.classId === cls.id && !an.readAt, 'a has it in the app at once');
  ok(an.deliveries[0].dueAt === '2026-12-24T05:00:00.000Z', `a’s e-mail waits until 07:00 in Athens (${an.deliveries[0].dueAt})`);
  const yn = (await inbox('y')).notifications.find(x => x.kind === 'class.posted');
  ok(yn.deliveries[0].dueAt === '2026-12-23T21:30:00.000Z', 'y’s goes now: it is 16:30 in New York');
  ok((await inbox('b')).notifications.find(x => x.kind === 'class.posted').deliveries.length === 0, 'b has it in the app only');
  ok(!(await inbox('t')).notifications.some(x => x.kind === 'class.posted'), 'the author is not told of their own post');

  // 4 · the worker: e-mail at the due time, in the person's language when that language is reviewed
  const sent = [];
  let mode = 'ok';
  const mailer = { send: m => { if (mode === 'busy') return Promise.reject(new MailError('brevo 429', true)); if (mode === 'refused') return Promise.reject(new MailError('brevo 400', false)); sent.push(m); return Promise.resolve(); } };
  const reviewed = loadEmailCatalogs(path.join(ROOT, 'i18n', 'email'));
  const withGreek = { ...reviewed, el: loadEmailCatalogs(path.join(ROOT, 'i18n', 'email', 'drafts')).el };
  const addresses = { a: 'a@example.org', y: 'y@example.org', t: 't@example.org' };
  const queue = memoryDeliveryQueue(store, p => addresses[p] ?? null);
  const pass = (catalogs = withGreek, m = mailer) => deliverDue({ queue, mailer: m, catalogs, siteUrl: 'https://noema.example.org/', now: clock });
  const r1 = await pass();
  ok(r1.sent === 4 && sent.some(m => m.to === 'y@example.org') && !sent.some(m => m.to === 'a@example.org'), `at 21:30Z: y’s and the teacher’s 3 go, a’s waits (${JSON.stringify(r1)})`);
  const ym = sent.find(m => m.to === 'y@example.org');
  ok(ym.subject === 'New post in your class' && ym.text.includes('https://noema.example.org/#/notifications') && !ym.text.includes('Homework'), 'in English, with the link, without the post');
  now = Date.UTC(2026, 11, 24, 4, 59);
  ok((await pass()).sent === 0, 'at 06:59 in Athens still nothing');
  now = Date.UTC(2026, 11, 24, 5, 0);
  await pass();
  const am = sent.find(m => m.to === 'a@example.org');
  ok(am && am.subject === 'Νέα ανάρτηση στην τάξη σου' && am.html.includes('Άνοιξε το Noema Academy'), 'at 07:00 in Athens a’s goes, in Greek');
  ok(notificationMail(reviewed, { kind: 'class.posted', locale: 'el', email: 'a@x' }, 'https://x').subject === 'New post in your class', 'a language not yet reviewed gets English');
  ok((await inbox('a')).notifications.find(x => x.kind === 'class.posted').deliveries[0].status === 'sent', 'a sees it sent');

  // 5 · retries, refusals, nothing to send with
  const second = (await call('class.post', { tenantId, classId: cls.id, body: 'Quiz on Friday' }, 't')).value.data;
  ok(second, 'another post');
  now = Date.UTC(2026, 11, 24, 12, 0); // 14:00 Athens, 07:00 New York: both get it now
  mode = 'busy';
  const busy = await pass();
  ok(busy.retried === 2 && busy.sent === 0, 'the service is busy: both wait to be tried again');
  ok((await pass()).sent === 0, 'not before the wait');
  mode = 'ok';
  now += 60_000;
  ok((await pass()).sent === 2, 'a minute later both go');
  now = Date.UTC(2026, 11, 24, 19, 59); // 21:59 in Athens
  await call('class.post', { tenantId, classId: cls.id, body: 'Late' }, 't');
  mode = 'busy';
  await pass();
  mode = 'ok';
  now = Date.UTC(2026, 11, 24, 20, 0); // the retry falls at 22:00 in Athens
  const late = await pass();
  const lateA = (await inbox('a')).notifications.find(x => x.kind === 'class.posted' && x.deliveries[0]?.status === 'pending');
  ok(late.sent === 1 && lateA?.deliveries[0]?.dueAt === '2026-12-25T05:00:00.000Z', 'a retry that falls in a’s quiet hours waits until 07:00; y’s goes');
  now = Date.UTC(2026, 11, 25, 5, 0);
  ok((await pass()).sent === 1, 'and goes at 07:00');
  const stale = await queue.claim(now, 10);
  ok(stale.length === 0, 'nothing left to claim');
  now = Date.UTC(2026, 11, 25, 12, 0); // 14:00 in Athens, 07:00 in New York
  await call('class.post', { tenantId, classId: cls.id, body: 'Third' }, 't');
  mode = 'refused';
  const refused = await pass();
  ok(refused.failed === 2, 'a refusal fails for good');
  mode = 'ok';
  await call('class.post', { tenantId, classId: cls.id, body: 'Fourth' }, 't');
  ok((await pass(withGreek, null)).skipped === 2, 'no mail service: skipped (the app still has them)');
  await call('comm.set_preferences', { channels: { 'class.posted': ['email', 'push'] } }, 'b');
  await call('class.post', { tenantId, classId: cls.id, body: 'Fifth' }, 't');
  const nb = await pass();
  ok(nb.skipped >= 2, `b has no address and push is not there yet: skipped (${JSON.stringify(nb)})`);

  // 5b · Web Push: b's devices, each subscribed in b's name; a push goes to every device; a gone one is dropped
  ok((await call('comm.get_push_key', {}, 'b')).value.data.available === false, 'no keys on this server: push is not available');
  const keyed = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleNotifyOperations(keyed, { ...deps, vapidPublicKey: 'B' + 'x'.repeat(86) });
  ok((await keyed.call('comm.get_push_key', {}, who('b'))).value.data.publicKey.length === 87, 'with keys it gives the public one');
  const keys = { p256dh: 'B' + 'A'.repeat(86), auth: 'a'.repeat(22) };
  const dev = ['https://fcm.googleapis.com/fcm/send/b1', 'https://updates.push.services.mozilla.com/wpush/v2/b2'];
  const notPush = await call('comm.subscribe_push', { endpoint: 'https://evil.example.org/collect', keys }, 'b');
  ok(code(notPush) === 'input.invalid' && notPush.error.params.field === 'endpoint', 'an address that is no browser’s push service is refused');
  ok(code(await call('comm.subscribe_push', { endpoint: dev[0] + '#alias', keys }, 'b')) === 'input.invalid', 'an endpoint with a fragment (an alias of a device) is refused');
  for (const e of dev) await call('comm.subscribe_push', { endpoint: e, keys }, 'b');
  const again = await call('comm.subscribe_push', { endpoint: dev[0], keys }, 'b');
  const state = async (e, p) => (await call('comm.get_push_state', { endpoint: e }, p)).value.data;
  ok(JSON.stringify(await state(dev[0], 'b')) === '{"subscribed":true,"accountMatches":true}', 'get_push_state: this device is on, for this account');
  ok(JSON.stringify(await state(dev[0], 'a')) === '{"subscribed":true,"accountMatches":false}', '… for another account on the same browser it says so, and nothing more');
  ok(JSON.stringify(await state('https://fcm.googleapis.com/fcm/send/zz', 'b')) === '{"subscribed":false,"accountMatches":false}', '… an unknown device is off');
  ok(again.value.data.devices === 2 && again.value.receipt.events.length === 1, 'b has 2 devices; the same one again stays one (PushSubscribed)');
  const pushes = [];
  let answer = () => 201;
  const pusher = { send: (t, p) => { pushes.push({ to: t.endpoint, ...p }); const st = answer(t); return Promise.resolve(typeof st === 'number' ? { status: st } : { error: st }); } };
  const pushPass = () => deliverDue({ queue, mailer, pusher, catalogs: withGreek, siteUrl: 'https://noema.example.org/', now: clock });
  await call('class.post', { tenantId, classId: cls.id, body: 'Sixth' }, 't');
  answer = t => (t.endpoint === dev[1] ? 410 : 201);
  await pushPass();
  const pb = (await inbox('b')).notifications.find(x => x.kind === 'class.posted');
  ok(pushes.length === 2 && pb?.deliveries.find(d => d.channel === 'push').status === 'sent', 'the push goes to both devices; one took it: sent');
  const shown = JSON.parse(pushes[0].payload);
  ok(shown.title === 'New post in your class' && shown.url === `https://noema.example.org/#/inst/class/${cls.id}` && !pushes[0].payload.includes('Sixth') && pushes[0].ttl === 86400, 'it shows the e-mail’s words and a link to the class itself (R2-S3-06), never the post');
  ok((await store.transact('b', tx => tx.notify.pushSubscriptions())).map(x => x.endpoint).join() === dev[0], 'the device its service says is gone (410) is dropped');
  await call('class.post', { tenantId, classId: cls.id, body: 'Seventh' }, 't');
  answer = () => 503;
  const busyPush = await pushPass();
  ok(busyPush.retried === 1, 'a busy push service: tried again later');
  answer = () => 201;
  now += 60_000;
  ok((await pushPass()).sent === 1, 'a minute later it goes');
  await call('class.post', { tenantId, classId: cls.id, body: 'Slow one' }, 't');
  await call('class.post', { tenantId, classId: cls.id, body: 'Slow two' }, 't');
  answer = () => { now += 6 * 60_000; return 201; };
  pushes.length = 0;
  const slow = await pushPass();
  answer = () => 201;
  ok(pushes.length === 1 && slow.retried >= 1, `a pass that runs past 5 minutes starts nothing more: the rest goes back unsent (${JSON.stringify(slow)})`);
  await pushPass();
  ok(pushes.length === 2, 'and goes in the next pass');
  const off = await call('comm.unsubscribe_push', { endpoint: dev[0] }, 'b');
  ok(off.value.data.removed === true && off.value.data.devices === 0 && off.value.receipt.events.length === 1, 'b stops pushes to the last device (PushUnsubscribed)');
  ok((await call('comm.unsubscribe_push', { endpoint: dev[0] }, 'a')).value.data.removed === false, 'nobody removes another’s device');
  await call('class.post', { tenantId, classId: cls.id, body: 'Eighth' }, 't');
  pushes.length = 0;
  await pushPass();
  const last = (await inbox('b')).notifications.find(x => x.kind === 'class.posted');
  ok(pushes.length === 0 && last.deliveries.find(d => d.channel === 'push').status === 'skipped', 'no device left: the push is skipped, the app has it');

  // 6 · share contracts: the learner is told of a proposal, and of an end by someone else
  now = Date.UTC(2026, 11, 25, 13, 0);
  await call('iam.record_consent', { tenantId, learnerId: 'a', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, 'a');
  const sc = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: enrol.a, terms: { subjects: ['phys'], types: ['answer.given'], detail: 'aggregate' } }, 't')).value.data;
  ok((await inbox('a')).notifications.some(x => x.kind === 'share.proposed' && x.params.contractId === sc.id), 'a is told of the proposal');
  await call('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, 'a');
  ok(!(await inbox('t')).notifications.some(x => x.kind.startsWith('share.')), 'the teacher is not told of their own proposal');
  await call('learn.set_share_contract', { tenantId, action: 'end', contractId: sc.id }, 't');
  ok((await inbox('a')).notifications.some(x => x.kind === 'share.ended'), 'a is told the teacher ended it');
  const sc2 = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: enrol.a, terms: { subjects: ['phys'], types: ['answer.given'], detail: 'raw' } }, 't')).value.data;
  await call('learn.set_share_contract', { tenantId, action: 'end', contractId: sc2.id }, 'a');
  ok((await inbox('a')).notifications.filter(x => x.kind === 'share.ended').length === 1, 'ending it themselves tells them nothing');

  // 7 · reading: newest first, in pages; marked read by their owner
  const all = await inbox('a');
  ok(all.unread === all.notifications.length && all.unread >= 7, `a has ${String(all.unread)} unread`);
  const p1 = (await call('comm.get_notifications', { limit: 3 }, 'a')).value.data;
  const p2 = (await call('comm.get_notifications', { limit: 3, cursor: p1.next }, 'a')).value.data;
  ok(p1.notifications.length === 3 && p2.notifications.length === 3 && p1.notifications[0].id === all.notifications[0].id && p2.notifications[0].id === all.notifications[3].id, 'in pages of 3, newest first');
  ok(code(await call('comm.mark_read', {}, 'a')) === 'input.invalid', 'mark read: name some, or all');
  const one = await call('comm.mark_read', { ids: [all.notifications[0].id] }, 'a');
  ok(one.value.data.read === 1 && one.value.data.unread === all.unread - 1 && one.value.receipt.events.length === 1, 'one read (NotificationsRead)');
  ok((await call('comm.mark_read', { ids: [all.notifications[1].id] }, 'b')).value.data.read === 0, 'nobody marks another’s');
  ok((await call('comm.mark_read', { all: true }, 'a')).value.data.unread === 0, 'all read');
  ok((await call('comm.get_notifications', { unreadOnly: true }, 'a')).value.data.notifications.length === 0, 'nothing unread left');

  // 8 · retention and erasure
  const before = (await inbox('t')).notifications.length;
  await store.transact('service:retention', tx => tx.retention.sweep(now + 100 * 86_400_000));
  ok((await inbox('t')).notifications.length === before, 'kept for 180 days');
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_a00001', tenantId, subjectId: 'a', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  const step = await store.transact('o', tx => tx.retention.eraseStep('er_a00001', 'enrolment', now));
  ok(step.erased.notifications === all.notifications.length && (await inbox('a')).notifications.length === 0, `the erasure takes a’s notifications (${String(step.erased.notifications)})`);
  await store.transact('service:retention', tx => tx.retention.sweep(now + 181 * 86_400_000));
  ok((await inbox('t')).notifications.length === 0 && (await inbox('y')).notifications.length === 0, 'after 180 days the sweep takes the rest');

  // 7b · S1-29: a try the pass deferred (out of time) never started: it does not use up an attempt
  await call('class.post', { tenantId, classId: cls.id, body: 'Deferred' }, 't');
  const deferredClaim = await queue.claim(now, 50);
  for (const w of deferredClaim) await queue.finish(w.notificationId, w.channel, w.attempts, 'pending', now, now, 'deferred');
  const reclaimed = await queue.claim(now, 50);
  ok(deferredClaim.length > 0 && reclaimed.length === deferredClaim.length && reclaimed.every(w => w.attempts === (deferredClaim.find(c => c.notificationId === w.notificationId && c.channel === w.channel)?.attempts ?? -1)), 'S1-29: a deferred try gives its attempt back');
  for (const w of reclaimed) await queue.finish(w.notificationId, w.channel, w.attempts, 'sent', now, null, null);

  const types = new Set(outbox.rows().map(r => r.event.type));
  ok(types.has('noema.comm.NotificationPreferencesSet.v1') && types.has('noema.comm.NotificationsRead.v1'), 'the outbox has the events');
  console.log(`notifications_quiet: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
