import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { newWebhookSecret, verifyWebhook, webhookHeaders, webhookSignature } from './standard.ts';
import { httpWebhookSender } from './http.ts';
import {
  endpointProblem,
  isPrivateAddress,
  PERSON_FIELD_RE,
  undeclaredWebhookFields,
  WEBHOOK_CLOSED_CONTEXTS,
  WEBHOOK_EVENTS,
  WEBHOOK_NEVER,
  WEBHOOK_PERSON_FIELDS,
  webhookEvent,
  webhookFields,
} from '../../contracts/webhooks.ts';
import { memoryOutbox } from '../memory/dispatch.ts';
import { EVENT_CATALOG } from '../../contracts/events/cloudevents.ts';

test('Standard Webhooks: the secret, the signature over "id.timestamp.body", and its check', () => {
  const secret = newWebhookSecret(n => new Uint8Array(n).fill(7));
  assert.match(secret, /^whsec_[A-Za-z0-9+/=]{32}$/);
  const body = '{"type":"x"}';
  // by hand, as a receiver would
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  const want = 'v1,' + createHmac('sha256', key).update(`msg_1.1700000000.${body}`).digest('base64');
  assert.equal(webhookSignature(secret, 'msg_1', 1700000000, body), want);
  const h = webhookHeaders(secret, 'msg_1', 1700000000, body);
  assert.ok(verifyWebhook(secret, h, body, 1700000100));
  assert.ok(!verifyWebhook(secret, h, body + ' ', 1700000100), 'another body');
  assert.ok(!verifyWebhook(secret, h, body, 1700000400), 'too old');
  assert.ok(!verifyWebhook(newWebhookSecret(), h, body, 1700000100), 'another secret');
  assert.ok(
    verifyWebhook(secret, { ...h, 'webhook-signature': `v1,AAAA ${h['webhook-signature'] ?? ''}` }, body, 1700000100),
    'one of several',
  );
});

test('endpoints: https to a public name only; private and cluster addresses are refused', () => {
  assert.equal(endpointProblem('https://hooks.example.org/noema'), null);
  assert.equal(endpointProblem('http://hooks.example.org/'), 'not_https');
  assert.equal(endpointProblem('https://u:p@hooks.example.org/'), 'credentials');
  for (const u of [
    'https://localhost/',
    'https://10.0.0.5/',
    'https://192.168.1.2/',
    'https://169.254.169.254/',
    'https://[::1]/',
    'https://noema-api/',
    'https://db.svc.cluster.local/',
  ])
    assert.equal(endpointProblem(u), 'private_host', u);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1'])
    assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '2001:4860:4860::8888']) assert.ok(!isPrivateAddress(ip), ip);
  assert.ok(
    WEBHOOK_EVENTS.includes('InvitationAccepted') &&
      !WEBHOOK_EVENTS.includes('AttemptRecorded') &&
      !WEBHOOK_EVENTS.includes('NotificationsRead'),
  );
  // a person's private practice and predictions never leave the tenant (phase-3 review S1-04)
  for (const e of EVENT_CATALOG.filter(x => x.context === 'C18' || x.name === 'ClassPredictionRecorded'))
    assert.ok(!WEBHOOK_EVENTS.includes(e.name), e.name);
  assert.ok(EVENT_CATALOG.some(x => x.name === 'SimulationActionTaken' && x.context === 'C18'));
});

test('default-deny: only events a reviewer marked leave, and never an event of a closed context, a personal or sensitive one, or one that names a learner (phase-4 review S1-02)', () => {
  const marked = EVENT_CATALOG.filter(e => e.webhook === true);
  assert.deepEqual([...WEBHOOK_EVENTS], marked.map(e => e.name).sort());
  for (const e of marked) {
    assert.equal(e.privacy, 'ids_only', `${e.name}: ids only`);
    assert.ok(!WEBHOOK_CLOSED_CONTEXTS.has(e.context), `${e.name}: ${e.context} is closed`);
    assert.ok(!WEBHOOK_NEVER.has(e.name), `${e.name} never leaves`);
  }
  for (const name of WEBHOOK_NEVER)
    assert.ok(
      EVENT_CATALOG.some(e => e.name === name),
      `${name} is an event`,
    );
  for (const name of [
    'WellbeingAlertReviewed',
    'WellbeingAlertRouted',
    'WellbeingScanned',
    'EarlyWarningReviewed',
    'AccommodationApplied',
    'ChildSignedIn',
  ])
    assert.ok(!WEBHOOK_EVENTS.includes(name), name);
  // every marked event declares the whole of its data (no stub: the memory outbox refuses an undeclared field, so every
  // test and gate checks the emitters), and a field that names a person is there only for a reason written down (S1-R2-01)
  const props = (e: (typeof marked)[number]): Record<string, unknown> => (e.schema['properties'] ?? {}) as Record<string, unknown>;
  for (const e of marked) {
    assert.equal(e.schema['additionalProperties'], false, `${e.name}: its schema lists all its fields`);
    assert.ok(Object.keys(props(e)).length > 0, `${e.name}: a schema with its fields`);
    for (const k of Object.keys(props(e)))
      if (PERSON_FIELD_RE.test(k)) assert.equal(WEBHOOK_PERSON_FIELDS[e.name]?.field, k, `${e.name}.${k} names a person`);
  }
  for (const [name, f] of Object.entries(WEBHOOK_PERSON_FIELDS)) {
    const e = marked.find(x => x.name === name);
    assert.ok(e && f.field in props(e), `${name}: marked, with ${f.field}`);
  }
  for (const name of [
    'ExtensionGranted',
    'AssignmentVariantSet',
    'GuardianConsentRequested',
    'LearningExportRequested',
    'ProgressReportPublished',
    'RelationAdded',
  ])
    assert.ok(WEBHOOK_NEVER.has(name) && !WEBHOOK_EVENTS.includes(name), name);
});

test('S1-R2-01: only the declared fields leave; an undeclared field is refused by the memory outbox; a closed event leaves nothing', async () => {
  const ev = (type: string, data: Record<string, unknown>) =>
    ({
      specversion: '1.0',
      id: 'e1',
      source: '/noema/enrol',
      type,
      time: '2026-01-01T00:00:00Z',
      datacontenttype: 'application/json',
      data,
    }) as const;
  const opened = ev('noema.enrol.EnrolmentWithdrawn.v1', {
    tenantId: 't',
    enrolmentId: 'en1',
    personId: 'p',
    action: 'withdraw',
    from: 'active',
    to: 'withdrawn',
    reason: 'secret',
    learnerId: 'l',
  });
  assert.deepEqual(undeclaredWebhookFields(opened), ['reason', 'learnerId']);
  assert.deepEqual(webhookEvent(opened)?.data, {
    tenantId: 't',
    enrolmentId: 'en1',
    personId: 'p',
    action: 'withdraw',
    from: 'active',
    to: 'withdrawn',
  });
  assert.deepEqual(webhookFields('EnrolmentWithdrawn'), ['action', 'enrolmentId', 'from', 'personId', 'tenantId', 'to']);
  const closed = ev('noema.assign.ExtensionGranted.v1', { tenantId: 't', assignmentId: 'a', learnerId: 'l' });
  assert.equal(webhookEvent(closed), null);
  assert.deepEqual(undeclaredWebhookFields(closed), []);
  assert.equal(webhookFields('ExtensionGranted'), null);
  const box = memoryOutbox(() => 1);
  await assert.rejects(box.append([opened]), /does not declare: reason, learnerId/);
  await box.append([closed, { ...opened, id: 'e2', data: webhookEvent(opened)?.data ?? {} }]);
  assert.equal(box.rows().length, 2);
});

test('the sender: refuses a name that resolves to a private address; signs what it sends', async () => {
  const work = {
    id: 'wd_1',
    subscriptionId: 'wh_1',
    url: 'https://hooks.example.org/x?y=1',
    secret: newWebhookSecret(),
    eventId: 'ev1',
    body: '{}',
    attempts: 1,
  };
  const posted: Record<string, string>[] = [];
  const sender = (addresses: string[]) =>
    httpWebhookSender({
      resolve: () => Promise.resolve(addresses),
      post: (_u, _a, headers) => {
        posted.push(headers);
        return Promise.resolve(204);
      },
    });
  assert.deepEqual(await sender(['10.0.0.7']).send(work, 1_700_000_000_000), { error: 'private_address' });
  assert.deepEqual(await sender(['93.184.215.14', '127.0.0.1']).send(work, 1_700_000_000_000), { error: 'private_address' });
  assert.equal(posted.length, 0);
  assert.deepEqual(await sender(['93.184.215.14']).send(work, 1_700_000_000_000), { status: 204 });
  const h = posted[0] ?? {};
  assert.equal(h['webhook-id'], 'ev1');
  assert.ok(verifyWebhook(work.secret, h, '{}', 1_700_000_000));
  // one deadline, the lookup included
  const slow = httpWebhookSender({ timeoutMs: 30, resolve: () => new Promise(() => undefined) });
  assert.deepEqual(await slow.send(work, 1_700_000_000_000), { error: 'timeout' });
});
