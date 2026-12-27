/**
 * The notify area of the institutions screens (src/features/communication/ui/inst*.ts) over noema-api in memory: the
 * view model, the inbox (mark one, mark all, the nav badge), the settings (save, push on this device with a stand-in
 * browser), the webhooks for managers (create with the secret once, a new secret, replay, stop; refused to a teacher).
 */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOTIFY_KINDS } from '../contracts/notify.ts';
import { fakeInstitutions, seedDemoSchool, DEMO } from './inst-fake.ts';
import { instServices, mountInstScreen, until } from './inst-test-kit.ts';
import { instScreens } from './inst-screens.ts';
import {
  deliveryKey,
  filterEvents,
  noticeTarget,
  plausibleUrl,
  prefsDraft,
  prefsInput,
  renewInput,
  timeZones,
  toggleChannel,
  usesPush,
} from '../features/communication/ui/inst-model.ts';
import { keyBytes, pushOff, pushOn, pushRenew, pushState, type PushEnv, type PushSub } from '../features/communication/ui/inst-push.ts';
import type { NoemaOpsClient } from '../contracts/generated/ops-sdk.ts';

const fake = fakeInstitutions(),
  demo = await seedDemoSchool(fake);
const tick = (): Promise<void> => new Promise(r => setTimeout(r, 0));

test('the view model: choices as a form and back, deliveries, events, urls', () => {
  const d = prefsDraft({ channels: { 'class.posted': ['push'] }, timeZone: 'Europe/Athens', locale: 'el' });
  assert.deepEqual(d.channels['class.posted'], ['push']);
  assert.deepEqual(d.channels['share.proposed'], ['email'], 'a kind never chosen keeps its default');
  assert.equal(d.quietOn, false);
  assert.ok(usesPush(d));
  const d2 = toggleChannel(toggleChannel(d, 'class.posted', 'email', true), 'class.posted', 'push', false);
  assert.deepEqual(d2.channels['class.posted'], ['email']);
  assert.equal(usesPush(d2), false);
  const input = prefsInput({ ...d2, quietOn: true, from: '22:30', to: '06:00' });
  assert.deepEqual(input.quiet, { from: '22:30', to: '06:00' });
  assert.equal(Object.keys(input.channels ?? {}).length, NOTIFY_KINDS.length);
  assert.equal(prefsInput(d2).noQuiet, true);
  assert.ok(timeZones('Mars/Olympus').includes('Mars/Olympus') && timeZones('UTC').includes('UTC'));
  const now = Date.UTC(2027, 1, 1, 9);
  assert.equal(
    deliveryKey({ channel: 'email', status: 'pending', dueAt: new Date(now + 3_600_000).toISOString() }, now),
    'inst.notify.delivery.email.later',
  );
  assert.equal(
    deliveryKey({ channel: 'email', status: 'pending', dueAt: new Date(now + 60_000).toISOString() }, now),
    'inst.notify.delivery.email.pending',
  );
  assert.equal(deliveryKey({ channel: 'push', status: 'sent', dueAt: new Date(now).toISOString() }, now), 'inst.notify.delivery.push.sent');
  assert.deepEqual(filterEvents(['InvitationAccepted', 'EnrolmentEnded', 'ClassSpaceCreated'], 'enrol end'), ['EnrolmentEnded']);
  assert.ok(plausibleUrl('https://sis.example.org/hook') && !plausibleUrl('http://x.org') && !plausibleUrl('https://u:p@x.org'));
  assert.deepEqual(
    renewInput({
      id: 'wh_x',
      tenantId: 't',
      url: 'https://a.org',
      events: ['EnrolmentEnded'],
      description: '',
      status: 'active',
      createdBy: 'p',
      createdAt: '2027-01-01T00:00:00Z',
    }),
    { tenantId: 't', url: 'https://a.org', events: ['EnrolmentEnded'] },
  );
});

test('the registry: the inbox for everyone with a badge, the webhooks for managers only', () => {
  const reg = instScreens();
  assert.ok(reg.nav(['learner']).some(s => s.id === 'notify.inbox' && s.nav?.badge));
  assert.ok(!reg.nav(['teacher']).some(s => s.id === 'notify.hooks'));
  assert.ok(reg.nav(['owner']).some(s => s.id === 'notify.hooks'));
  assert.equal(reg.match('#/inst/notify/settings')?.screen.id, 'notify.settings');
});

test('the inbox: the teacher’s notifications, mark one, mark all', async () => {
  const ctx = await fake.context(DEMO.teacher, demo.school.id);
  const badge = instScreens().get('notify.inbox')?.nav?.badge;
  assert.equal(await badge?.count(ctx), 6, 'six learners joined with the teacher’s invitation');
  const el = await mountInstScreen('notify.inbox', ctx, instServices('el'));
  await until(() => el.querySelectorAll('.nt-item').length === 6);
  assert.match(el.querySelector('h1')?.textContent ?? '', /Ειδοποιήσεις/);
  assert.match(el.querySelector('.nt-title')?.textContent ?? '', /πρόσκλησή σου/);
  // grouped by day, each group named (Today, Yesterday or its date); the actions under the ⋮
  assert.ok(el.querySelectorAll('.nt-day .nt-dayname').length >= 1);
  assert.match(el.querySelector('.ia-menu-w > button')?.getAttribute('aria-label') ?? '', /Ενέργειες/);
  let asked = 0;
  el.parentElement?.addEventListener('noema-inst-badges', () => asked++);
  el.querySelector<HTMLButtonElement>('.nt-read')?.click();
  await until(() => el.querySelectorAll('.nt-unread').length === 5);
  assert.equal(asked, 1, 'the area is asked to read its badges again');
  el.querySelector<HTMLButtonElement>('.nt-all')?.click();
  await until(() => el.querySelectorAll('.nt-unread').length === 0);
  assert.equal(await badge?.count(ctx), 0);
  el.querySelector<HTMLButtonElement>('.nt-filter')?.click();
  await until(() => el.querySelector('.ia-empty'));
  el.remove();
});

test('another institution’s notification names it, and a press switches to it (S3-31)', async () => {
  const went: string[] = [];
  const ctx = await fake.context(DEMO.teacher, demo.practice.id);
  const el = await mountInstScreen('notify.inbox', {
    ...ctx,
    switchTo: id => {
      went.push(id);
    },
  });
  const other = await until(() => el.querySelector<HTMLButtonElement>('.nt-tenant'));
  assert.equal(other.textContent.trim(), demo.school.name);
  other.click();
  assert.deepEqual(went, [demo.school.id]);
  el.remove();
});

test('R2-S3-06: a notification says what it is about and opens it, marked read on the way', async () => {
  assert.deepEqual(noticeTarget({ kind: 'assign.graded', params: { assignmentId: 'a1', classId: 'c1' } }, ['learner']), {
    screen: 'assign.do',
    params: { assignmentId: 'a1' },
  });
  assert.deepEqual(
    noticeTarget({ kind: 'assign.published', params: { assignmentId: 'a1', classId: 'c1' } }, ['teacher'])?.screen,
    'assign.item',
  );
  assert.deepEqual(noticeTarget({ kind: 'class.posted', params: { classId: 'c1', postId: 'p' } }, ['guardian']), {
    screen: 'class.space',
    params: { classId: 'c1' },
  });
  assert.equal(noticeTarget({ kind: 'tutor.reminder', params: { bookingId: 'b', clientId: 'k' } }, ['learner'])?.screen, 'tutor.lessons');
  assert.equal(noticeTarget({ kind: 'enrol.joined', params: {} }, ['owner']), null);
  const learner = DEMO.learners[2] ?? '';
  const went: string[] = [];
  const ctx = await fake.context(learner, demo.school.id);
  const el = await mountInstScreen('notify.inbox', {
    ...ctx,
    go: h => {
      went.push(h);
    },
  });
  const open = await until(() => el.querySelector<HTMLAnchorElement>('.nt-open'));
  assert.equal(open.getAttribute('href'), '#/inst/assign/mine/' + encodeURIComponent(demo.assignmentId));
  assert.match(el.querySelector('.nt-about')?.textContent ?? '', /Fractions|Maths B/);
  const before = (await ctx.ops.commGetNotifications({ unreadOnly: true })).unread;
  open.click();
  assert.deepEqual(went, [open.getAttribute('href')]);
  let after = before;
  for (let i = 0; i < 100 && after >= before; i++) {
    await new Promise(r => setTimeout(r, 10));
    after = (await ctx.ops.commGetNotifications({ unreadOnly: true })).unread;
  }
  assert.ok(after < before, 'opened: read');
  el.remove();
});

const stubPush = (): { env: PushEnv; subs: PushSub[] } => {
  const subs: PushSub[] = [];
  let perm: NotificationPermission = 'default';
  const sub: PushSub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
    toJSON: () => ({
      keys: {
        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
    }),
    unsubscribe: () => {
      subs.length = 0;
      return Promise.resolve(true);
    },
  };
  return {
    subs,
    env: {
      manager: () =>
        Promise.resolve({
          getSubscription: () => Promise.resolve(subs[0] ?? null),
          subscribe: () => {
            subs.push(sub);
            return Promise.resolve(sub);
          },
        }),
      permission: () => perm,
      requestPermission: () => Promise.resolve((perm = 'granted')),
    },
  };
};

test('push on this device: no key, then on and off with the server told', async () => {
  const ops = fake.client(DEMO.learners[1] ?? 'p_ben');
  const { env, subs } = stubPush();
  assert.equal((await pushState(null, ops)).state, 'unsupported');
  assert.equal((await pushState(env, ops)).state, 'unavailable', 'the fake server has no VAPID key');
  const key = 'B' + 'A'.repeat(86);
  const told: string[] = [];
  const withKey: NoemaOpsClient = new Proxy(ops, {
    get(t, p, r) {
      if (p === 'commGetPushKey') return () => Promise.resolve({ available: true, publicKey: key });
      if (p === 'commSubscribePush' || p === 'commUnsubscribePush')
        return (input: unknown, o: unknown) => {
          told.push(p);
          return (Reflect.get(t, p, r) as (i: unknown, o: unknown) => Promise<unknown>)(input, o);
        };
      return Reflect.get(t, p, r) as unknown;
    },
  });
  assert.equal(keyBytes(key).length, 65);
  assert.equal((await pushState(env, withKey)).state, 'off');
  assert.equal(await pushOn(env, withKey, 'k1'), 'on');
  assert.equal(subs.length, 1);
  assert.equal((await pushState(env, withKey)).state, 'on');
  assert.equal(await pushOff(env, withKey, 'k2'), 'off');
  assert.equal(subs.length, 0);
  assert.deepEqual(told, ['commSubscribePush', 'commUnsubscribePush']);
});

test('push belongs to the account, not the browser (S3-06): another account reads off and gets its own subscription', async () => {
  const { env, subs } = stubPush();
  const kept = new Map<string, string>();
  let n = 0;
  const store = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => {
      kept.set(k, v);
    },
    removeItem: (k: string) => {
      kept.delete(k);
    },
  };
  const dropped: string[] = [];
  const device: PushEnv = {
    ...env,
    store,
    manager: () =>
      Promise.resolve({
        getSubscription: () => Promise.resolve(subs[0] ?? null),
        subscribe: () => {
          const endpoint = `https://push.example/${String(++n)}`;
          const sub: PushSub = {
            endpoint,
            toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }),
            unsubscribe: () => {
              dropped.push(endpoint);
              subs.length = 0;
              return Promise.resolve(true);
            },
          };
          subs.push(sub);
          return Promise.resolve(sub);
        },
      }),
  };
  const key = 'B' + 'A'.repeat(86);
  const told: string[] = [];
  const withKey = (who: string): NoemaOpsClient =>
    new Proxy(fake.client(who), {
      get(t, p, r) {
        if (p === 'commGetPushKey') return () => Promise.resolve({ available: true, publicKey: key });
        if (p === 'commSubscribePush')
          return (input: { endpoint: string }) => {
            told.push(`${who}:${input.endpoint}`);
            return Promise.resolve({});
          };
        return Reflect.get(t, p, r) as unknown;
      },
    });
  const a = DEMO.learners[0] ?? '',
    b = DEMO.learners[1] ?? '';
  assert.equal(await pushOn(device, withKey(a), 'k1', a), 'on');
  assert.equal((await pushState(device, withKey(a), a)).state, 'on');
  assert.equal((await pushState(device, withKey(b), b)).state, 'off', 'B does not read A’s subscription as theirs');
  assert.equal(await pushOn(device, withKey(b), 'k2', b), 'on');
  assert.deepEqual(dropped, ['https://push.example/1'], 'A’s subscription is dropped, not reused for B');
  assert.deepEqual(told, [`${a}:https://push.example/1`, `${b}:https://push.example/2`]);
  assert.equal((await pushState(device, withKey(a), a)).state, 'off');
  // the browser renewed B's subscription (pushsubscriptionchange): told to the server at B's next look
  subs.length = 0;
  await device.manager().then(m => m?.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array() }));
  const r = await pushState(device, withKey(b), b);
  assert.equal(r.state, 'on');
  assert.equal(told.at(-1), `${b}:https://push.example/2`, 'reading the state tells the server nothing (R2-S3-18)');
  assert.ok(r.moved);
  await pushRenew(device, withKey(b), r.moved, 'k3', b);
  assert.equal(told.at(-1), `${b}:https://push.example/3`);
  assert.equal((await pushState(device, withKey(b), b)).moved, null);
  // the server says whose the endpoint is (comm.get_push_state): its answer wins over the device's note
  const asked: unknown[] = [];
  const says = (subscribed: boolean, accountMatches: boolean): NoemaOpsClient =>
    new Proxy(withKey(b), {
      get(t, p, rcv) {
        if (p === 'commGetPushState')
          return (input: unknown) => {
            asked.push(input);
            return Promise.resolve({ subscribed, accountMatches });
          };
        return Reflect.get(t, p, rcv) as unknown;
      },
    });
  assert.equal((await pushState(device, says(true, false), b, 'tn_x')).state, 'off');
  assert.equal((await pushState(device, says(true, true), b, 'tn_x')).state, 'on');
  assert.deepEqual(asked[0], { tenantId: 'tn_x', endpoint: 'https://push.example/3' });
});

test('the settings: the choices, saved; push says the server has none', async () => {
  const learner = DEMO.learners[0] ?? 'p_ana';
  const ctx = await fake.context(learner, demo.school.id);
  const el = await mountInstScreen('notify.settings', ctx, instServices('fr'));
  await until(() => el.querySelectorAll('.nt-kinds input[type=checkbox]').length === NOTIFY_KINDS.length * 2);
  const box = el.querySelector<HTMLInputElement>('li[data-kind="class.posted"] input[data-channel="email"]');
  assert.ok(box && !box.checked);
  box.checked = true;
  box.dispatchEvent(new Event('change'));
  const quiet = el.querySelector<HTMLInputElement>('.nt-quiet');
  assert.ok(quiet);
  quiet.checked = true;
  quiet.dispatchEvent(new Event('change'));
  await tick();
  el.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  let p = await fake.client(learner).commGetPreferences({});
  for (let i = 0; i < 100 && !p.quiet; i++) {
    await new Promise(r => setTimeout(r, 10));
    p = await fake.client(learner).commGetPreferences({});
  }
  assert.deepEqual(p.channels['class.posted'], ['email']);
  assert.deepEqual(p.quiet, { from: '22:00', to: '07:00' });
  await until(() => el.querySelector('.nt-push-state'));
  assert.match(el.querySelector('.nt-push-state')?.textContent ?? '', /serveur|navigateur/);
  el.remove();
});

test('the webhooks: create (secret once), replay, new secret, stop; a teacher is refused', async () => {
  const ctx = await fake.context(DEMO.owner, demo.school.id);
  const el = await mountInstScreen('notify.hooks', ctx);
  await until(() => el.querySelector('.nt-add'));
  assert.ok(el.querySelector('.ia-empty'));
  el.querySelector<HTMLButtonElement>('.nt-add')?.click();
  await until(() => el.querySelector('.nt-new'));
  el.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  await until(() => el.querySelector('#nt-url-bad'));
  const url = el.querySelector<HTMLInputElement>('.nt-url');
  assert.ok(url);
  url.value = 'https://sis.example.org/noema';
  url.dispatchEvent(new Event('input'));
  const filter = el.querySelector<HTMLInputElement>('.nt-filter-events');
  assert.ok(filter);
  filter.value = 'EnrolmentWithdrawn';
  filter.dispatchEvent(new Event('input'));
  await until(() => el.querySelectorAll('.nt-events input').length === 1);
  el.querySelector<HTMLButtonElement>('.nt-pick-shown')?.click();
  await tick();
  el.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  await until(() => el.querySelector('.nt-secret'));
  assert.match(el.querySelector('.nt-secret')?.textContent ?? '', /^whsec_/);
  await until(() => el.querySelectorAll('.nt-hook').length === 1);
  const first = el.querySelector<HTMLElement>('.nt-hook')?.dataset['id'];
  el.querySelector<HTMLButtonElement>('.nt-secret-done')?.click();
  el.querySelector<HTMLButtonElement>('.nt-renew')?.click();
  await until(() => el.querySelector('.nt-yes'));
  el.querySelector<HTMLButtonElement>('.nt-yes')?.click();
  await until(() => el.querySelectorAll('.nt-hook').length === 2 && el.querySelector('.nt-secret'));
  const list = await fake.client(DEMO.owner).hooksList({ tenantId: demo.school.id });
  assert.equal(list.subscriptions.find(x => x.subscription.id === first)?.subscription.status, 'disabled');
  assert.equal(list.subscriptions.filter(x => x.subscription.status === 'active').length, 1);
  el.querySelector<HTMLButtonElement>('.nt-stop')?.click();
  await until(() => el.querySelector('.nt-yes'));
  el.querySelector<HTMLButtonElement>('.nt-yes')?.click();
  await until(() => !el.querySelector('.nt-stop'));
  el.remove();

  const teacher = await mountInstScreen('notify.hooks', await fake.context(DEMO.teacher, demo.school.id));
  await until(() => teacher.querySelector('.ia-error'));
  teacher.remove();
});
