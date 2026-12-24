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
    // S3-25: the locale's grouping, the currency's own decimals, never a silent rounding
    assert.equal(toMinor('1.234,50', 'EUR', 'de'), 123450);
    assert.equal(toMinor('1,234.50', 'EUR', 'en'), 123450);
    assert.equal(toMinor('1 234,5', 'EUR', 'fr'), 123450);
    assert.equal(toMinor('1.234', 'KWD', 'en'), 1234);
    // R2-S3-09: the locale's group sign before three digits groups; a grouped amount is an amount
    assert.equal(toMinor('1,234', 'KWD', 'en'), 1234000);
    assert.equal(toMinor('1,000', 'JPY', 'en'), 1000);
    assert.equal(toMinor('1.000', 'JPY', 'de'), 1000);
    assert.equal(toMinor('1.000', 'EUR', 'de'), 100000);
    assert.equal(toMinor('1,234,567', 'EUR', 'en'), 123456700);
    assert.ok(Number.isNaN(toMinor('1.5.5', 'EUR', 'en')));
    assert.ok(Number.isNaN(toMinor('100.5', 'JPY')), 'yen has no decimals');
    assert.ok(Number.isNaN(toMinor('1.005', 'EUR')), 'a cent is the least');
    assert.equal(new Date(weekStart(Date.UTC(2027, 1, 4, 12))).getDay(), 1);
  });
});

describe('the tutor', () => {
  test('the clients, and adding one', async () => {
    const went: string[] = [];
    const el = await mountInstScreen('tutor.clients', await ctx(DEMO.teacher, {}, {}, went));
    await until(() => el.querySelector('.ia-list a.ia-item'));
    assert.match(text(el), /Ana/);
    // the owner's design: each card says the next lesson and the balance
    await until(() => /In credit/.test(text(el)));
    assert.match(text(el), /Next: tomorrow/);
    assert.equal(el.querySelector('form'), null, 'the form is folded');
    // S3-13: the tenant's learners are read when the form opens, and picked by name (S3-02)
    const add = el.querySelector('button.tt-add') as HTMLButtonElement;
    add.click();
    const form = await until(() => el.querySelector<HTMLFormElement>('form#tt-add'));
    assert.equal(add.getAttribute('aria-expanded'), 'true');
    const option = await until(() => form.querySelector(`select[name="learner"] option[value="${extra.newLearner}"]`));
    assert.equal(option.textContent, 'Ben Ioannou');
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
    // the summary strip and the tabs
    assert.match(text(el.querySelector('.tt-tiles') as Element), /Next lesson/);
    assert.deepEqual(
      [...el.querySelectorAll('noema-tabs > section')].map(x => x.getAttribute('slot')),
      ['lessons', 'money', 'notes', 'reports'],
    );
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

  test('the ledger: one New entry form with a kind switch (S3-19) — a charge, a payment, a refund, a package', async () => {
    const el = await mountInstScreen('tutor.ledger', await ctx(DEMO.teacher, { clientId: demo.clientId }));
    await until(() => el.querySelector('details.tt-new form'));
    const ops = fake.client(DEMO.teacher);
    const bal = () => ops.tutorGetBalance({ tenantId: demo.practice.id, clientId: demo.clientId });
    assert.equal(el.querySelectorAll('details form').length, 1, 'one form at a time');
    const kind = async (k: string): Promise<HTMLFormElement> => {
      const sel = el.querySelector<HTMLSelectElement>('select[name="kind"]');
      assert.ok(sel);
      await until(() => sel.querySelector(`option[value="${k}"]`));
      sel.value = k;
      sel.dispatchEvent(new Event('change'));
      return until(() => el.querySelector<HTMLFormElement>(`form.tt-${k}`));
    };
    const before = (await bal()).entries.length;
    await submit(await kind('charge'), { amount: '30', currency: 'EUR' }); // a lesson: its booking chosen by default
    await eventually(async () => (await bal()).entries.length === before + 1);
    await submit(await kind('payment'), { amount: '20', currency: 'eur', method: 'bank_transfer' });
    await eventually(async () => (await bal()).entries.length === before + 2);
    await submit(await kind('refund'), { amount: '5' });
    await eventually(async () => (await bal()).entries.some(x => x.kind === 'refund'));
    await submit(await kind('package'), { lessons: '10', amount: '250', currency: 'EUR' });
    await eventually(async () => (await bal()).packages.length === 1);
    await until(() => /Lessons left/.test(text(el)));
    // a refund larger than the payment: explained
    await submit(await kind('refund'), { amount: '999' });
    await until(() => el.querySelector('.tt-problem'));
    assert.match(text(el), /cannot be more/);
    // yen has no decimals: refused in words, never rounded (S3-25)
    await submit(await kind('payment'), { amount: '20.5', currency: 'JPY' });
    await until(() => /amount/i.test(el.querySelector('.tt-problem')?.textContent ?? ''));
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
    // the saved hours are read back whole (tutor.get_availability): every day 08:00–21:00 in the demo, not a plain week
    assert.equal(form.querySelectorAll('.tt-win').length, 7);
    assert.equal((form.querySelector('.tt-win input[type="time"]') as HTMLInputElement).value, '08:00');
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => /free times? in the next 7 days/.test(text(el)));
  });

  test('the weekly hours that cannot be read: an error with Try again, and no Save over them', async () => {
    const c = await ctx(DEMO.teacher);
    const ops = {
      ...c.ops,
      tutorGetAvailability: () => Promise.reject(Object.assign(new Error('down'), { code: 'dependency.unavailable' })),
    };
    const el = await mountInstScreen('tutor.hours', { ...c, ops: ops });
    await until(() => el.querySelector('.ia-error'));
    assert.equal(el.querySelector('form'), null);
  });

  test('the calendar: this week, free times, a lesson booked from a free time', async () => {
    const at = Date.parse(
      (await fake.client(DEMO.teacher).tutorGetClient({ tenantId: demo.practice.id, clientId: demo.clientId })).bookings?.find(
        b => b.status === 'confirmed',
      )?.startsAt ?? '',
    );
    const el = await mountInstScreen('tutor.calendar', await ctx(DEMO.teacher, {}, { week: local(at).slice(0, 10) }));
    // the week grid: seven days, the lesson in its day; pressed, it shows with Move and Cancel
    const ev = await until(() => el.querySelector<HTMLButtonElement>('.tt-grid .tt-ev:not(.tt-gone)'));
    assert.equal(el.querySelectorAll('.tt-grid .tt-col').length, 7);
    assert.match(text(ev), /Ana/);
    ev.click();
    await until(() => el.querySelector('.tt-grid-pick li.ia-card details form'));
    const slot = await until(() => el.querySelector<HTMLButtonElement>('.tt-grid .tt-fr'));
    slot.click();
    await until(() => el.querySelector<HTMLInputElement>('.tt-bookform input[name="at"]')?.value);
    const n =
      (await fake.client(DEMO.teacher).tutorGetClient({ tenantId: demo.practice.id, clientId: demo.clientId })).bookings?.length ?? 0;
    (el.querySelector('.tt-bookform form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    await eventually(
      async () =>
        ((await fake.client(DEMO.teacher).tutorGetClient({ tenantId: demo.practice.id, clientId: demo.clientId })).bookings?.length ??
          0) ===
        n + 1,
    );
  });
});

describe('the learner and the guardian', () => {
  test('My lessons lists the client (tutor.list_my_clients) with the tutor and the next lesson; the page has no notes', async () => {
    const ana = DEMO.learners[0] ?? '';
    const el = await mountInstScreen('tutor.mine', await ctx(ana));
    const link = await until(() => el.querySelector<HTMLAnchorElement>('a.ia-item'));
    assert.match(link.getAttribute('href') ?? '', /#\/inst\/tutor\/lessons\/ct_/);
    // the tutor's name, where the server lets the learner read it (iam.get_people does not list a private tutor yet)
    assert.doesNotMatch(text(link), /No name yet|[0-9a-f]{8}-[0-9a-f]{4}-/);
    assert.match(text(link), /Next lesson/, 'S3-05: the next lesson, no notification needed');
    document.body.replaceChildren();
    assert.match(text(link), /With Nikos Georgiou/, 'S3-02: named by the tutor, never by the tutor’s label of the learner');
    const page = await mountInstScreen('tutor.lessons', await ctx(ana, { clientId: demo.clientId }));
    await until(() => page.querySelector('h1'));
    await until(() => /Lessons with Nikos Georgiou/.test(page.querySelector('h1')?.textContent ?? ''));
    assert.doesNotMatch(text(page), /Notes|Likes geometry/);
    assert.match(text(page), /Pick a free time|No free time/);
    const rep = await until(() => page.querySelector<HTMLAnchorElement>('a.ia-item'));
    assert.match(rep.getAttribute('href') ?? '', /#\/inst\/tutor\/lessons\/ct_[^/]+\/report\//);
    document.body.replaceChildren();
    const r = await mountInstScreen('tutor.lessonReport', await ctx(ana, { clientId: demo.clientId, reportId: extra.reportId }));
    await until(() => /Lessons held/.test(text(r)));
    assert.doesNotMatch(text(r), /Send report/);
  });

  test('a guardian sees their ward’s lessons (tutor.list_my_clients, ADR 042), with no notification needed (S3-05)', async () => {
    const el = await mountInstScreen('tutor.mine', await ctx(DEMO.guardian));
    const link = await until(() => el.querySelector<HTMLAnchorElement>('a.ia-item'));
    assert.match(text(link), /Ana/);
  });

  test('Greek: no key shows', async () => {
    const el = await mountInstScreen('tutor.client', await ctx(DEMO.teacher, { clientId: demo.clientId }), instServices('el'));
    await until(() => el.querySelector('h1'));
    assert.doesNotMatch(text(el), /inst\.tutor\./);
    assert.match(el.querySelector('section[slot="notes"]')?.getAttribute('aria-label') ?? '', /Σημειώσεις/);
  });
});
