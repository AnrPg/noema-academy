/* The tutor's screens of the institutions area (docs/adr/042–044, 054) in a DOM (happy-dom), over the fake server and the
   demo with seedTutoring: the clients and adding one, a client's page (lessons booked, moved and cancelled — a clash
   explained —, notes, balance, reports), the ledger's forms, a report previewed and sent, the weekly hours, the calendar,
   and the learner's side (My lessons, their page without notes, the sent report). The layout at 320 px, axe and the five
   languages are checked in a real browser (tests/inst_tutor.js). */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { seedTutoring, type TutorDemo } from './inst-tutor-seed.ts';
import { instServices, mountInstScreen, until } from './inst-test-kit.ts';
import { money, toMinor, weekStart } from '../features/tutoring/ui/inst-kit.ts';

let fake: FakeInstitutions, demo: DemoSchool, extra: TutorDemo;
const HOUR = 3_600_000;
before(async () => {
  fake = fakeInstitutions({ now: Date.now() });
  demo = await seedDemoSchool(fake);
  extra = await seedTutoring(fake, demo);
});
afterEach(() => {
  document.body.replaceChildren();
});

const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ');
const ctx = (person: string, params: Record<string, string> = {}, query: Record<string, string> = {}, went: string[] = []) =>
  fake.context(person, demo.practice.id, { params, query }).then(c => ({ ...c, go: (h: string) => void went.push(h) }));
/** fills the named controls of a form and submits it */
async function submit(form: HTMLFormElement, v: Record<string, string>): Promise<void> {
  for (const [k, val] of Object.entries(v)) {
    const el = form.querySelector<HTMLInputElement>(`[name="${k}"]`);
    assert.ok(el, `a control ${k}`);
    el.value = val;
    el.dispatchEvent(new Event('change'));
  }
  await new Promise(r => setTimeout(r, 0));
  form.dispatchEvent(new Event('submit', { cancelable: true }));
}
/** waits until the server says so */
async function eventually<T>(f: () => Promise<T | null | false | undefined>, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const x = await f();
    if (x) return x;
    if (Date.now() > end) throw new Error('timed out waiting for the server');
    await new Promise(r => setTimeout(r, 15));
  }
}
const local = (t: number): string => {
  const d = new Date(t),
    p = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

describe('view-model helpers', () => {
  test('money in minor units, typed amounts, the week', () => {
    const i18n = instServices('en').i18n;
    assert.match(money(i18n, 2550, 'EUR'), /25\.50/);
    assert.equal(toMinor('25,5', 'EUR'), 2550);
    assert.equal(toMinor('100', 'JPY'), 100);
    assert.ok(Number.isNaN(toMinor('abc', 'EUR')));
    assert.equal(new Date(weekStart(Date.UTC(2027, 1, 4, 12))).getDay(), 1);
  });
});

describe('the tutor', () => {
  test('the clients, and adding one', async () => {
    const went: string[] = [];
    const el = await mountInstScreen('tutor.clients', await ctx(DEMO.teacher, {}, {}, went));
    await until(() => el.querySelector('.ia-list a.ia-item'));
    assert.match(text(el), /Ana/);
    const form = el.querySelector('form') as HTMLFormElement;
    await submit(form, { learner: extra.newLearner, name: 'Ben' });
    await until(() => went.length);
    const list = await fake.client(DEMO.teacher).tutorGetClient({ tenantId: demo.practice.id });
    assert.ok(list.clients?.some(c => c.name === 'Ben' && c.learnerId === extra.newLearner));
    assert.match(went[0] ?? '', /#\/inst\/tutor\/client\/ct_/);
    // the same learner again: the server's rule, explained
    await submit(form, { learner: extra.newLearner, name: 'Ben' });
    await until(() => el.querySelector('.tt-problem'));
    assert.match(text(el), /your client already/);
  });

  test('a client: lessons booked, refused when they clash, moved and cancelled; notes; balance', async () => {
    const el = await mountInstScreen('tutor.client', await ctx(DEMO.teacher, { clientId: demo.clientId }));
    await until(() => el.querySelector('h1'));
    assert.match(text(el), /Ana/);
    assert.match(text(el), /In credit/, 'the payment shows as credit');
    assert.match(text(el), /Good progress|Sent/);
    const ops = fake.client(DEMO.teacher);
    const lessons = async () => (await ops.tutorGetClient({ tenantId: demo.practice.id, clientId: demo.clientId })).bookings ?? [];
    const first = (await lessons())[0];
    assert.ok(first);
    // book the same hour: refused, explained
    const book = el.querySelector('form.tt-book') as HTMLFormElement;
    await submit(book, { at: local(Date.parse(first.startsAt)) });
    await until(() => el.querySelector('.tt-problem'));
    assert.match(text(el), /another lesson at that time/);
    // book two hours later
    await submit(el.querySelector('form.tt-book') as HTMLFormElement, { at: local(Date.parse(first.startsAt) + 4 * HOUR) });
    await eventually(async () => (await lessons()).filter(b => b.status === 'confirmed').length === 2);
    // move the first one by a day
    await until(() => el.querySelectorAll('li.ia-card details form').length === 2);
    const move = el.querySelector('li.ia-card details form') as HTMLFormElement;
    await submit(move, { at: local(Date.parse(first.startsAt) + 24 * HOUR) });
    let after = await eventually(async () => {
      const l = await lessons();
      return l.find(b => b.id === first.id)?.status === 'cancelled' ? l : null;
    });
    assert.ok(
      after.some(b => b.status === 'confirmed' && Math.abs(Date.parse(b.startsAt) - Date.parse(first.startsAt) - 24 * HOUR) < 60_000),
      'moved',
    );
    // cancel one: asks first
    await until(() => el.querySelectorAll('li.ia-card').length >= 3);
    const cancel = [...el.querySelectorAll<HTMLButtonElement>('li.ia-card button')].find(b => /Cancel lesson/.test(text(b)));
    cancel?.click();
    await until(() => [...el.querySelectorAll<HTMLButtonElement>('button')].find(b => /Yes, cancel/.test(text(b))));
    [...el.querySelectorAll<HTMLButtonElement>('button')].find(b => /Yes, cancel/.test(text(b)))?.click();
    after = await eventually(async () => {
      const l = await lessons();
      return l.filter(b => b.status === 'cancelled').length === 2 ? l : null;
    });
    // a note
    const noteForm = [...el.querySelectorAll('form')].find(f => f.querySelector('textarea')) as HTMLFormElement;
    (noteForm.querySelector('textarea') as HTMLTextAreaElement).value = 'Likes geometry';
    noteForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => /Likes geometry/.test(text(el)));
  });

  test('the ledger: a charge, a payment, a refund, a package', async () => {
    const el = await mountInstScreen('tutor.ledger', await ctx(DEMO.teacher, { clientId: demo.clientId }));
    await until(() => el.querySelector('details form'));
    const ops = fake.client(DEMO.teacher);
    const bal = () => ops.tutorGetBalance({ tenantId: demo.practice.id, clientId: demo.clientId });
    const forms = () => [...el.querySelectorAll<HTMLFormElement>('details form')];
    const form = (i: number): HTMLFormElement => forms()[i] as HTMLFormElement;
    const before = (await bal()).entries.length;
    await submit(form(0), { amount: '30', currency: 'EUR' }); // a lesson: its booking chosen by default
    await eventually(async () => (await bal()).entries.length === before + 1);
    await submit(form(1), { amount: '20', currency: 'eur', method: 'bank_transfer' });
    await eventually(async () => (await bal()).entries.length === before + 2);
    await until(() => forms().length === 4);
    await submit(form(2), { amount: '5' });
    await eventually(async () => (await bal()).entries.some(x => x.kind === 'refund'));
    await submit(form(3), { lessons: '10', amount: '250', currency: 'EUR' });
    await eventually(async () => (await bal()).packages.length === 1);
    await until(() => /Lessons left/.test(text(el)));
    // a refund larger than the payment: explained
    await submit(form(2), { amount: '999' });
    await until(() => el.querySelector('.tt-problem'));
    assert.match(text(el), /cannot be more/);
  });

  test('a report: previewed, then sent', async () => {
    const went: string[] = [];
    const el = await mountInstScreen('tutor.report', await ctx(DEMO.teacher, { clientId: demo.clientId }, {}, went));
    await submit(el.querySelector('form') as HTMLFormElement, { message: 'Well done' });
    await until(() => went.length);
    const reportId = /report\/([^/?]+)/.exec(went[0] ?? '')?.[1] ?? '';
    assert.ok(reportId);
    document.body.replaceChildren();
    const view = await mountInstScreen('tutor.report', await ctx(DEMO.teacher, { clientId: demo.clientId, reportId }));
    await until(() => /Lessons held/.test(text(view)));
    assert.match(text(view), /Draft/);
    [...view.querySelectorAll<HTMLButtonElement>('button')].find(b => /Send report/.test(text(b)))?.click();
    await until(() => /Sent on/.test(text(view)));
  });

  test('the weekly hours: saved, with the free times they give', async () => {
    const el = await mountInstScreen('tutor.hours', await ctx(DEMO.teacher));
    const form = await until(() => el.querySelector<HTMLFormElement>('form'));
    assert.match(text(el), /replaces/);
    assert.equal((form.querySelector('[name="tz"]') as HTMLInputElement).value, 'Europe/Athens');
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => /free times? in the next 7 days/.test(text(el)));
  });

  test('the calendar: this week, free times, a lesson booked from a free time', async () => {
    const at = Date.parse(
      (await fake.client(DEMO.teacher).tutorGetClient({ tenantId: demo.practice.id, clientId: demo.clientId })).bookings?.find(
        b => b.status === 'confirmed',
      )?.startsAt ?? '',
    );
    const el = await mountInstScreen('tutor.calendar', await ctx(DEMO.teacher, {}, { week: local(at).slice(0, 10) }));
    await until(() => el.querySelector('.tt-day li'));
    assert.match(text(el), /Ana/);
    const slot = await until(() => el.querySelector<HTMLButtonElement>('.tt-slots button'));
    slot.click();
    await until(() => el.querySelector<HTMLInputElement>('input[name="at"]')?.value);
    const n =
      (await fake.client(DEMO.teacher).tutorGetClient({ tenantId: demo.practice.id, clientId: demo.clientId })).bookings?.length ?? 0;
    (el.querySelector('details form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    await eventually(
      async () =>
        ((await fake.client(DEMO.teacher).tutorGetClient({ tenantId: demo.practice.id, clientId: demo.clientId })).bookings?.length ??
          0) ===
        n + 1,
    );
  });
});

describe('the learner and the guardian', () => {
  test('My lessons finds the client through the report; the page has no notes; the report reads', async () => {
    const ana = DEMO.learners[0] ?? '';
    const el = await mountInstScreen('tutor.mine', await ctx(ana));
    const link = await until(() => el.querySelector<HTMLAnchorElement>('a.ia-item'));
    assert.match(link.getAttribute('href') ?? '', /#\/inst\/tutor\/lessons\/ct_/);
    document.body.replaceChildren();
    const page = await mountInstScreen('tutor.lessons', await ctx(ana, { clientId: demo.clientId }));
    await until(() => page.querySelector('h1'));
    assert.doesNotMatch(text(page), /Notes|Likes geometry/);
    assert.match(text(page), /Pick a free time|No free time/);
    const rep = await until(() => page.querySelector<HTMLAnchorElement>('a.ia-item'));
    assert.match(rep.getAttribute('href') ?? '', /#\/inst\/tutor\/lessons\/ct_[^/]+\/report\//);
    document.body.replaceChildren();
    const r = await mountInstScreen('tutor.lessonReport', await ctx(ana, { clientId: demo.clientId, reportId: extra.reportId }));
    await until(() => /Lessons held/.test(text(r)));
    assert.doesNotMatch(text(r), /Send report/);
  });

  test('the guardian who does not pay has no lessons listed', async () => {
    const el = await mountInstScreen('tutor.mine', await ctx(DEMO.guardian));
    await until(() => el.querySelector('.ia-empty'));
  });

  test('Greek: no key shows', async () => {
    const el = await mountInstScreen('tutor.client', await ctx(DEMO.teacher, { clientId: demo.clientId }), instServices('el'));
    await until(() => el.querySelector('h1'));
    assert.doesNotMatch(text(el), /inst\.tutor\./);
    assert.match(text(el), /Σημειώσεις/);
  });
});
