#!/usr/bin/env node
// Gate of plan P0-HOOK (docs/adr/034): webhooks by Standard Webhooks, in memory, through the worker.
// A tenant's managers subscribe an https endpoint to kinds of the tenant's events and get the signing secret once. The
// worker sends each event once per subscription, signed (webhook-id = the event's id), tries a busy endpoint again on
// the schedule, fails a refusal, stops on 410; a replay sends the same event again with the same webhook-id. Only events
// with ids only, and none about a learner's learning, can leave; nobody but the tenant's managers sees any of it.
'use strict';
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0, passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else { fails++; console.log('  ❌ ' + what); }
};

// what a receiver does, by the spec, with nothing of ours
function verify(secret, h, body, nowSec) {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  const want = 'v1,' + crypto.createHmac('sha256', key).update(`${h['webhook-id']}.${h['webhook-timestamp']}.${body}`).digest('base64');
  return Math.abs(nowSec - Number(h['webhook-timestamp'])) <= 300 && h['webhook-signature'].split(' ').includes(want);
}

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleRetentionOperations } = await src('features/compliance/application/retention.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const hooks = await src('features/integrations/application/webhooks.ts');
  const { newWebhookSecret } = await src('adapters/webhooks/standard.ts');
  const { httpWebhookSender } = await src('adapters/webhooks/http.ts');
  const { WEBHOOK_EVENTS } = await src('contracts/webhooks.ts');
  const { createWorker } = await src('composition/noema-worker.ts');
  const { discardTracer } = await src('adapters/otel/tracer.ts');
  const { memoryOutbox, memoryQueue, memoryInbox, memoryJobStore, memoryPlatformTx } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryWebhookQueue } = await src('adapters/memory/tenancy.ts');

  let now = Date.UTC(2026, 11, 23, 10);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const jobs = memoryJobStore();
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, platform: memoryPlatformTx(jobs, outbox), now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => crypto.randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleRetentionOperations(bus, deps);
  handleDpaOperations(bus, deps);
  hooks.handleHookOperations(bus, { ...deps, newSecret: () => newWebhookSecret() });
  const worker = createWorker({ outbox, queue: memoryQueue(clock), inbox: memoryInbox(), jobs, tracer: discardTracer(clock, b => crypto.getRandomValues(b)), now: clock, worker: 'w1' });
  const queue = memoryWebhookQueue(store);
  worker.subscribe({ id: hooks.WEBHOOK_SUBSCRIBER, kind: 'webhook', events: WEBHOOK_EVENTS }, hooks.webhookConsumer({ queue, now: clock }));

  // the endpoints: what each received, and what it answers next
  const got = [];
  const answers = { 'hooks.school.example': [], 'other.example': [] };
  const sender = httpWebhookSender({
    resolve: host => Promise.resolve(host === 'inside.example' ? ['10.0.0.9'] : ['93.184.215.14']),
    post: (u, _a, headers, body) => {
      got.push({ host: u.hostname, headers, body });
      const a = (answers[u.hostname] ?? []).shift() ?? 200;
      return a === 'down' ? Promise.reject(new Error('ECONNREFUSED')) : Promise.resolve(a);
    },
  });
  const pass = () => hooks.deliverWebhooks({ queue, sender, now: clock });
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'hooks:read', 'hooks:write', 'audit:read', 'audit:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);

  // a school: owner o, teacher t; another tenant of x
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'School', country: 'GR' }, 'o')).value.data.id;
  const otherId = (await call('org.create_tenant', { kind: 'tutor', name: 'Other', country: 'GR' }, 'x')).value.data.id;
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 't', roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }));

  // 1 · subscribing
  const url = 'https://hooks.school.example/noema';
  ok(code(await call('hooks.subscribe', { tenantId, url: 'http://hooks.school.example/', events: ['InvitationAccepted'] }, 'o')) === 'input.invalid', 'http is refused');
  ok(code(await call('hooks.subscribe', { tenantId, url: 'https://10.0.0.1/', events: ['InvitationAccepted'] }, 'o')) === 'input.invalid', 'a private address is refused');
  ok(code(await call('hooks.subscribe', { tenantId, url, events: ['AttemptRecorded'] }, 'o')) === 'input.invalid', 'a learner’s learning cannot be subscribed to');
  ok(code(await call('hooks.subscribe', { tenantId, url, events: ['InvitationAccepted'] }, 't')) === 'auth.forbidden', 'a teacher cannot subscribe');
  ok(code(await call('hooks.subscribe', { tenantId, url, events: ['InvitationAccepted'] }, 'x')) === 'state.not_found', 'someone outside does not learn the tenant exists');
  const sub = await call('hooks.subscribe', { tenantId, url, events: ['InvitationAccepted', 'ClassSpaceCreated', 'InvitationAccepted'], description: 'SIS' }, 'o');
  ok(code(sub) === 'ok' && /^whsec_/.test(sub.value.data.secret) && sub.value.receipt.events.length === 1, 'the owner subscribes and gets the secret once (WebhookSubscribed)');
  const { subscription, secret } = sub.value.data;
  ok(JSON.stringify(subscription.events) === '["ClassSpaceCreated","InvitationAccepted"]', 'its kinds, once each');
  const listed = (await call('hooks.list', { tenantId }, 'o')).value.data;
  ok(listed.subscriptions.length === 1 && !JSON.stringify(listed).includes(secret) && listed.events.includes('EnrolmentWithdrawn') && !listed.events.includes('ExtensionGranted') && !listed.events.includes('GuardianConsentRequested'), 'listed without the secret, with the kinds one may name (a learner’s own adjustments and a minor’s family never: S1-R2-01)');
  ok(code(await call('hooks.list', { tenantId }, 't')) === 'auth.forbidden', 'a teacher sees none');
  const inside = (await call('hooks.subscribe', { tenantId, url: 'https://inside.example/x', events: ['ClassSpaceCreated'] }, 'o')).value.data.subscription;
  const elsewhere = (await call('hooks.subscribe', { tenantId: otherId, url: 'https://other.example/x', events: ['ClassSpaceCreated'] }, 'x')).value.data.subscription;

  // 2 · events become signed requests, once per subscription of their tenant
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  await call('class.create_space', { tenantId: otherId, title: 'Elsewhere' }, 'x');
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  await call('enrol.accept_invitation', { code: inv.code }, 'l');
  await worker.tick();
  await worker.tick();
  const r1 = await pass();
  const mine = got.filter(g => g.host === 'hooks.school.example');
  ok(mine.length === 2 && got.filter(g => g.host === 'other.example').length === 1, `the school’s endpoint gets 2, the other tenant’s its own 1 (${JSON.stringify(r1)})`);
  ok(!got.some(g => g.host === 'inside.example'), 'a name that resolves inside is never called');
  const created = mine.find(g => JSON.parse(g.body).type === 'noema.class.ClassSpaceCreated.v1');
  const body = JSON.parse(created.body);
  ok(created && verify(secret, created.headers, created.body, Math.floor(now / 1000)), 'signed: a receiver checks it with the secret alone');
  ok(created.headers['webhook-id'] === body.data.id && body.timestamp === body.data.time && body.data.tenantid === tenantId, 'webhook-id is the event’s id; the body is { type, timestamp, data: the event }');
  ok(!verify(newWebhookSecret(), created.headers, created.body, Math.floor(now / 1000)), 'another secret does not check');
  const ds = (await call('hooks.list', { tenantId }, 'o')).value.data.subscriptions;
  const insideRow = ds.find(s => s.subscription.id === inside.id);
  ok(insideRow.deliveries[0]?.status === 'failed', 'the inside one failed, not tried again');
  await call('hooks.unsubscribe', { tenantId, subscriptionId: inside.id }, 'o');
  await worker.tick();
  ok((await pass()).sent === 0, 'nothing twice');

  // 3 · busy, down, refused, gone
  const inv2 = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  answers['hooks.school.example'].push(503, 'down', 200);
  await call('enrol.accept_invitation', { code: inv2.code }, 'm');
  await worker.tick();
  ok((await pass()).retried === 1, 'busy (503): tried again');
  ok((await pass()).sent === 0, 'not before 5 seconds');
  now += 5_000;
  ok((await pass()).retried === 1, 'down: tried again');
  now += 299_999;
  ok((await pass()).sent === 0, 'not before 5 minutes');
  now += 1;
  const back = await pass();
  const last = got.filter(g => g.host === 'hooks.school.example').slice(-3);
  ok(back.sent === 1 && new Set(last.map(g => g.headers['webhook-id'])).size === 1, 'then it gets there: three tries, one webhook-id');
  ok(last[2].headers['webhook-timestamp'] !== last[0].headers['webhook-timestamp'], 'each try signed at its own time');
  answers['hooks.school.example'].push(400);
  await call('class.create_space', { tenantId, title: 'Chemistry' }, 't');
  await worker.tick();
  ok((await pass()).failed === 1, 'a refusal (400) fails for good');

  // 4 · replay: the same webhook-id again
  const failedEvent = JSON.parse(got.at(-1).body).data.id;
  ok(code(await call('hooks.replay', { tenantId, subscriptionId: subscription.id }, 'o')) === 'input.invalid', 'replay: name the events, or a time');
  const rp = await call('hooks.replay', { tenantId, subscriptionId: subscription.id, since: new Date(now - 3_600_000).toISOString(), failedOnly: true }, 'o');
  ok(code(rp) === 'ok' && rp.value.data.replayed === 1 && rp.value.receipt.events.length === 1, 'the failed one is sent again (WebhookReplayed)');
  await pass();
  ok(got.at(-1).headers['webhook-id'] === failedEvent && verify(secret, got.at(-1).headers, got.at(-1).body, Math.floor(now / 1000)), 'with the same webhook-id, signed');
  const all = await call('hooks.replay', { tenantId, subscriptionId: subscription.id, since: new Date(0).toISOString() }, 'o');
  ok(all.value.data.replayed === 4, `everything since a time (${String(all.value.data.replayed)})`);
  await pass();
  ok(code(await call('hooks.replay', { tenantId, subscriptionId: elsewhere.id, since: new Date(0).toISOString() }, 'o')) === 'state.not_found', 'nobody replays another tenant’s webhook');

  // 5 · 410 stops it; unsubscribing stops it and what waits
  answers['other.example'].push(410);
  await call('class.create_space', { tenantId: otherId, title: 'Gone' }, 'x');
  await worker.tick();
  await pass();
  ok((await call('hooks.list', { tenantId: otherId }, 'x')).value.data.subscriptions[0].subscription.disabledReason === 'gone', '410: the subscription stops');
  answers['hooks.school.example'].push(503);
  await call('class.create_space', { tenantId, title: 'Biology' }, 't');
  await worker.tick();
  await pass();
  const un = await call('hooks.unsubscribe', { tenantId, subscriptionId: subscription.id }, 'o');
  const un2 = await call('hooks.unsubscribe', { tenantId, subscriptionId: subscription.id }, 'o');
  ok(un.value.data.status === 'disabled' && un2.value.receipt.events[0] === un.value.receipt.events[0], 'unsubscribed (WebhookUnsubscribed), once');
  now += 10_000;
  const sentBefore = got.length;
  await pass();
  ok(got.length === sentBefore, 'what waited is not sent');
  ok((await call('hooks.list', { tenantId }, 'o')).value.data.subscriptions.find(s => s.subscription.id === subscription.id).deliveries.some(d => d.status === 'cancelled'), '… it shows as cancelled');
  await call('class.create_space', { tenantId, title: 'History' }, 't');
  await worker.tick();
  ok((await pass()).sent === 0, 'and nothing new goes');
  ok(code(await call('hooks.replay', { tenantId, subscriptionId: subscription.id, since: new Date(0).toISOString() }, 'o')) === 'input.constraint', 'a stopped one is not replayed');

  // 6 · an erasure under way: nothing that names the person leaves
  const again = (await call('hooks.subscribe', { tenantId, url, events: ['InvitationAccepted'] }, 'o')).value.data.subscription;
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_m00001', tenantId, subjectId: 'm', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  const ev = (id, who) => ({ specversion: '1.0', id, source: '/noema/enrol', type: 'noema.enrol.InvitationAccepted.v1', time: new Date(now).toISOString(), datacontenttype: 'application/json', tenantid: tenantId, data: { personId: who } });
  const { webhookBody } = await src('contracts/webhooks.ts');
  ok((await queue.fanout(ev('ev_er1', 'm'), webhookBody(ev('ev_er1', 'm')), now)) === 0, 'an event naming someone being erased is not sent');
  ok((await queue.fanout(ev('ev_er2', 'l'), webhookBody(ev('ev_er2', 'l')), now)) === 1, 'one naming someone else is');
  await call('hooks.unsubscribe', { tenantId, subscriptionId: again.id }, 'o');
  ok(!WEBHOOK_EVENTS.includes('ErasureRequested') && !WEBHOOK_EVENTS.includes('ConsentRecorded'), 'requests about a person’s rights are never sent');

  // 6b · S1-26: one try in flight per subscription; nothing through for 5 days stops it (reason failing)
  const slow = (await call('hooks.subscribe', { tenantId, url, events: ['InvitationAccepted'] }, 'o')).value.data.subscription;
  await queue.fanout(ev('ev_s1', 'l'), webhookBody(ev('ev_s1', 'l')), now);
  await queue.fanout(ev('ev_s2', 'l'), webhookBody(ev('ev_s2', 'l')), now);
  const c1 = await queue.claim(now, 10);
  ok(c1.length === 1 && (await queue.claim(now + 1, 10)).length === 0, 'S1-26: one try in flight per subscription');
  await queue.finish(c1[0].id, c1[0].attempts, 'pending', now + 2, now + 3, 500, 'http_500', false);
  const c2 = await queue.claim(now + 4, 10);
  ok(c2.length === 1, 'then the next one');
  await queue.finish(c2[0].id, c2[0].attempts, 'pending', now + 2 + 5 * 86_400_000, now + 5 * 86_400_000 + 9, 500, 'http_500', false);
  const slowOf = async () => (await call('hooks.list', { tenantId }, 'o')).value.data.subscriptions.find(x => x.subscription.id === slow.id);
  ok((await slowOf()).subscription.status === 'active', 'R2-S1-15: two failures five days apart do not stop it');
  let t = now + 5 * 86_400_000 + 10;
  for (let k = 0; k < 8; k++) {
    const c = await queue.claim(t, 10);
    await queue.finish(c[0].id, c[0].attempts, 'pending', t + 1, t + 2, 500, 'http_500', false);
    t += 3;
  }
  const slowListed = await slowOf();
  ok(slowListed.subscription.status === 'disabled' && slowListed.subscription.disabledReason === 'failing', 'S1-26: nothing through for 5 days, ten tries in a row: stopped (failing)');

  // 7 · retention: 30 days by default
  const count = () => store.db.t.webhookDeliveries.length;
  const had = count();
  await store.transact('service:retention', tx => tx.retention.sweep(now + 29 * 86_400_000));
  ok(count() === had && had > 0, 'kept for 30 days');
  await store.transact('service:retention', tx => tx.retention.sweep(now + 31 * 86_400_000));
  ok(count() === 0, 'then swept');

  const types = new Set(outbox.rows().map(r => r.event.type));
  ok(['WebhookSubscribed', 'WebhookUnsubscribed', 'WebhookReplayed'].every(t => types.has(`noema.integ.${t}.v1`)), 'the outbox has the events');
  console.log(`webhooks: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
