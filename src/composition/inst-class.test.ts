/* The class area of the institutions screens (docs/adr/018, 047, 054) in a DOM (happy-dom), over the fake server and the
   class demo (src/composition/inst-class-seed.ts): the view-model, the routes and nav per role, and each screen's main
   action once — a class made, a post, a Roadmap attached, an invitation made and withdrawn, an invitation accepted, a
   share agreement read and accepted, the class picture with the device's tags and a lesson planned. The layout at
   320 px, axe and the five languages are checked in a real browser (tests/inst_class.js). */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { CLASS_SCREENS } from '../features/classroom/ui/inst.ts';
import {
  cleanCode,
  groupContracts,
  pctRange,
  rememberedInvitations,
  rememberInvitation,
  unranked,
} from '../features/classroom/ui/inst-model.ts';
import { optionTagsOf, provideOptionTags, requestOptionTags } from '../features/classroom/ui/inst-tags.ts';
import type { InstContext } from '../ui/screens/inst/registry.ts';
import { seedClassDemo, type ClassDemo } from './inst-class-seed.ts';
import { DEMO, fakeInstitutions, type FakeInstitutions } from './inst-fake.ts';
import { instScreens } from './inst-screens.ts';
import { instCatalogs, instServices, INST_LOCALES, mountInstScreen, until } from './inst-test-kit.ts';

let fake: FakeInstitutions, demo: ClassDemo;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedClassDemo(fake);
});
afterEach(() => {
  document.body.replaceChildren();
});

/** a context as `person` in the school, with the route's params; `went` and `toasts` record go() and toast() */
async function ctxOf(person: string, params: Record<string, string> = {}) {
  const base = await fake.context(person, demo.school.id, { params });
  const went: string[] = [],
    toasts: string[] = [];
  const ctx: InstContext = { ...base, go: h => void went.push(h), toast: t => void toasts.push(t) };
  return { ctx, went, toasts };
}
const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ');
const button = (el: Element, label: RegExp): HTMLButtonElement => {
  const b = [...el.querySelectorAll('button')].find(x => label.test(text(x)));
  if (!b) throw new Error(`no button ${String(label)} in: ${text(el).slice(0, 300)}`);
  return b;
};
const fill = (form: HTMLFormElement, values: Record<string, string>): void => {
  for (const [k, v] of Object.entries(values)) (form.elements.namedItem(k) as HTMLInputElement).value = v;
};
const submit = (form: Element | null): void => {
  (form as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
};

describe('the view-model', () => {
  test('contracts group by what they ask; who needs help is in id order, never ranked', () => {
    const c = (id: string, state: 'proposed' | 'active' | 'paused' | 'declined' | 'ended', at: string) => ({ id, state, proposedAt: at });
    const g = groupContracts([c('a', 'ended', '1'), c('b', 'proposed', '2'), c('c', 'paused', '3'), c('d', 'proposed', '4')]);
    assert.deepEqual([g.waiting.map(x => x.id), g.sharing.map(x => x.id), g.over.map(x => x.id)], [['d', 'b'], ['c'], ['a']]);
    assert.deepEqual(
      unranked([
        { learnerId: 'p_z', right: 0 },
        { learnerId: 'p_a', right: 5000 },
      ]).map(h => h.learnerId),
      ['p_a', 'p_z'],
    );
  });
  test('shares are percentages with their range; codes are cleaned', () => {
    const i18n = instServices('en').i18n;
    assert.match(pctRange(i18n, 7200, [5800, 8300]), /72\s?%.*58\s?%.*83\s?%/);
    assert.equal(cleanCode(' ab-cd 23 kp '), 'ABCD23KP');
  });
  test('this device remembers the invitations it made, per class, ids only', () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    rememberInvitation(store, 't', 'c', 'in_1');
    rememberInvitation(store, 't', 'c', 'in_2');
    rememberInvitation(store, 't', 'c', 'bad id!');
    assert.deepEqual(rememberedInvitations(store, 't', 'c'), ['in_2', 'in_1']);
    rememberInvitation(store, 't', 'c', 'in_2', false);
    assert.deepEqual(rememberedInvitations(store, 't', 'c'), ['in_1']);
    assert.deepEqual(rememberedInvitations(store, 't', 'other'), []);
    m.set('noema-inst:invitations:t:c', '{not json');
    assert.deepEqual(rememberedInvitations(store, 't', 'c'), []);
  });
  test('the options’ tags come from the packs on the device: whyTags per option, an exam trap', async () => {
    const chapters = [
      {
        exercises: [
          { id: 'q2', whyTags: [null, { misconception: 'add-denominators', failure: 'rule_misapplied' }, {}] },
          { id: 'q3', trap: { option: 2, misconception: 'bigger denominator, bigger fraction' } },
          { whyTags: [{ misconception: 'x' }] },
        ],
      },
    ];
    assert.deepEqual(optionTagsOf('maths-s01', chapters), [
      { subject: 'maths-s01', item: 'q2', choice: '1', misconception: 'add-denominators', failure: 'rule_misapplied' },
      { subject: 'maths-s01', item: 'q3', choice: '2', misconception: 'trap:q3' },
    ]);
    const el = document.createElement('div');
    document.body.append(el);
    assert.deepEqual(await requestOptionTags(el, ['maths']), [], 'nobody answers: no tags');
    const asked: string[][] = [];
    const stop = provideOptionTags(document.body, s => {
      asked.push([...s]);
      return Promise.resolve(optionTagsOf('maths-s01', chapters));
    });
    assert.equal((await requestOptionTags(el, ['maths'])).length, 2);
    assert.deepEqual(asked, [['maths']]);
    stop();
  });
});

describe('the routes and the nav', () => {
  test('fixed paths win over a class id; the nav per role', () => {
    const reg = instScreens();
    assert.equal(reg.match('#/inst/class/new')?.screen.id, 'class.new');
    assert.equal(reg.match('#/inst/class/sharing')?.screen.id, 'class.sharing');
    assert.equal(reg.match('#/inst/class/sharing/sc_x1234567')?.screen.id, 'class.contract');
    assert.equal(reg.match('#/inst/class/join/ABCD2345')?.params['code'], 'ABCD2345');
    assert.equal(reg.match('#/inst/class/cl_abc123')?.screen.id, 'class.space');
    assert.equal(reg.match('#/inst/class/cl_abc123/picture')?.screen.id, 'class.picture');
    assert.equal(reg.match('#/inst/class/cl_abc123/invite')?.screen.id, 'class.invite');
    const navOf = (r: 'teacher' | 'learner' | 'guardian') =>
      reg
        .nav([r])
        .filter(s => s.area === 'class')
        .map(s => s.id);
    assert.deepEqual(navOf('teacher'), ['class.list']);
    assert.deepEqual(navOf('learner'), ['class.list', 'class.sharing']);
    assert.deepEqual(navOf('guardian'), []);
    for (const s of CLASS_SCREENS) assert.ok(s.nav === undefined || (s.nav.order >= 20 && s.nav.order <= 29), s.id);
  });
  test('every key of the area is in the five languages', () => {
    const cat = instCatalogs();
    const en = Object.keys(cat['en'] ?? {}).filter(k => k.startsWith('inst.class.'));
    assert.ok(en.length > 150);
    for (const loc of INST_LOCALES) for (const k of en) assert.ok(cat[loc]?.[k], `${loc}: ${k}`);
  });
});

describe('the screens', () => {
  test('my classes: a teacher sees every class and makes one; a learner sees their own', async () => {
    const { ctx } = await ctxOf(DEMO.teacher);
    const el = await mountInstScreen('class.list', ctx);
    await until(() => el.querySelector('.ia-list'));
    assert.match(text(el), /Maths B/);
    assert.match(text(el), /Physics/);
    assert.ok(el.querySelector(`a[href="${ctx.href('class.new')}"]`), 'a teacher can make a class');
    document.body.replaceChildren();
    const me = await ctxOf(DEMO.learners[1] ?? '');
    const mine = await mountInstScreen('class.list', me.ctx);
    await until(() => mine.querySelector('.ia-list'));
    assert.match(text(mine), /Maths B/);
    assert.doesNotMatch(text(mine), /Physics/);
    assert.ok(!mine.querySelector(`a[href="${me.ctx.href('class.new')}"]`));
    const form = mine.querySelector('form') as HTMLFormElement;
    fill(form, { code: 'abcd-2345' });
    submit(form);
    assert.deepEqual(me.went, [me.ctx.href('class.join', { code: 'ABCD2345' })]);
  });

  test('a new class: made with an idempotency key, then opened', async () => {
    const { ctx, went, toasts } = await ctxOf(DEMO.teacher);
    const el = await mountInstScreen('class.new', ctx);
    const form = el.querySelector('form') as HTMLFormElement;
    fill(form, { title: 'Chemistry' });
    submit(form);
    await until(() => went.length);
    assert.match(went[0] ?? '', /#\/inst\/class\/cl_/);
    assert.match(toasts[0] ?? '', /Chemistry/);
  });

  test('the class page: the stream, a post, the material, people for the teacher only', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { classId: demo.classId });
    const el = await mountInstScreen('class.space', ctx);
    await until(() => el.querySelector('h1'));
    assert.match(text(el), /Welcome to Maths B/);
    assert.match(text(el), /Pinned/);
    assert.match(text(el), /Fractions/);
    assert.match(text(el), /People \(\d+\)/);
    assert.match(text(el), /Ana Pappa/);
    assert.match(text(el), /No name yet/);
    assert.doesNotMatch(text(el), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id on the class page (S3-02)');
    const forms = el.querySelectorAll('form');
    fill(forms[0] as HTMLFormElement, { body: 'Test on Friday.' });
    submit(forms[0] ?? null);
    await until(() => /Test on Friday/.test(text(el)));
    fill(el.querySelectorAll('form')[1] as HTMLFormElement, {
      roadmapId: 'https://example.org/#/roadmap/shared/cgeometry02',
      title: 'Geometry',
    });
    submit(el.querySelectorAll('form')[1] ?? null);
    await until(() => /Geometry/.test(text(el)));
    const sp = await fake.client(DEMO.teacher).classGetSpace({ tenantId: demo.school.id, classId: demo.classId });
    assert.ok(
      sp.roadmaps.some(r => r.roadmapId === 'cgeometry02'),
      'the code is taken from the pasted share link',
    );
    document.body.replaceChildren();
    const me = await ctxOf(DEMO.learners[2] ?? '', { classId: demo.classId });
    const mine = await mountInstScreen('class.space', me.ctx);
    await until(() => mine.querySelector('h1'));
    assert.match(text(mine), /Test on Friday/);
    assert.ok(!mine.querySelector('form'), 'a learner neither posts nor attaches');
    assert.doesNotMatch(text(mine), /People/);
    assert.doesNotMatch(text(mine), /Class picture/);
  });

  test('invitations: made, listed from this device, withdrawn', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { classId: demo.classId });
    const el = await mountInstScreen('class.invite', ctx);
    await until(() => el.querySelector('form'));
    assert.deepEqual(
      [...el.querySelectorAll('select[name="role"] option')].map(o => (o as HTMLOptionElement).value),
      ['learner'],
      'a teacher invites learners only',
    );
    submit(el.querySelector('form'));
    await until(() => el.querySelector('.ia-card[role="status"] .ic-code'));
    const code = text(el.querySelector('.ia-card[role="status"] .ic-code') as Element).trim();
    assert.match(code, /^[A-Z0-9]{8}$/);
    assert.match(text(el), new RegExp(`#/inst/class/join/${code}`));
    await until(() => el.querySelectorAll('section[aria-labelledby="ic-open"] ul li').length === 1);
    button(el, /Withdraw/).click();
    await until(() => /No open invitation/.test(text(el)));
    const got = await fake.client(DEMO.learners[0] ?? '').enrolGetInvitation({ code });
    assert.equal(got.state, 'revoked');
  });

  test('joining: the invitation before, the name given with it, then the class (S3-01, S3-02)', async () => {
    const { ctx, went, toasts } = await ctxOf(DEMO.learners[0] ?? '', { code: demo.physicsCode });
    const refreshed: (string | undefined)[] = [];
    const el = await mountInstScreen('class.join', {
      ...ctx,
      refresh: id => {
        refreshed.push(id);
        return Promise.resolve();
      },
    });
    const form = await until(() => el.querySelector('form'));
    assert.match(text(el), /Demo School/);
    assert.match(text(el), /Learner/i);
    fill(form, { displayName: 'Ana P.' });
    submit(form);
    await until(() => went.length);
    assert.match(toasts.join(' '), /You joined Demo School/);
    assert.deepEqual(refreshed, [demo.school.id]);
    assert.deepEqual(went, [ctx.href('class.space', { classId: demo.physicsId })]);
    const spaces = await fake.client(DEMO.learners[0] ?? '').classListSpaces({ tenantId: demo.school.id });
    assert.ok(spaces.spaces.some(s => s.id === demo.physicsId));
  });

  test('sharing: the learner reads the terms, agrees, then sees what the class saw', async () => {
    const fay = DEMO.learners[5] ?? '';
    const list = await mountInstScreen('class.sharing', (await ctxOf(fay)).ctx);
    await until(() => list.querySelector('#ic-waiting'));
    assert.match(text(list), /Waiting for your answer/);
    assert.match(text(list), /Maths B/);
    assert.match(text(list), /1 enrolment/);
    document.body.replaceChildren();
    const { ctx, toasts } = await ctxOf(fay, { contractId: demo.contracts[fay] ?? '' });
    const el = await mountInstScreen('class.contract', ctx);
    await until(() => el.querySelector('dl'));
    assert.match(text(el), /Answers/);
    assert.match(text(el), /Each activity as it happens/);
    assert.match(text(el), /Never shared/);
    button(el, /Agree and share/).click();
    await until(() => el.querySelector('#ic-seen'));
    assert.deepEqual(toasts, ['You share now.']);
    button(el, /Stop sharing/).click();
    await until(() => /Keep sharing/.test(text(el)));
    const ana = await mountInstScreen(
      'class.contract',
      (await ctxOf(DEMO.learners[0] ?? '', { contractId: demo.contracts[DEMO.learners[0] ?? ''] ?? '' })).ctx,
    );
    await until(() => ana.querySelector('.ic-contract .ia-list li'));
    assert.match(text(ana), /7 times/);
  });

  test('the class picture names items and options by the server’s title and label when it gives them (agreed contract)', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { classId: demo.classId });
    const ops = ctx.ops;
    const titled = <T>(x: T): T =>
      JSON.parse(
        JSON.stringify(x)
          .replaceAll('"item":"q2"', '"item":"q2","title":"Halves and quarters"')
          .replaceAll('"choice":"1"', '"choice":"1","label":"2/8"'),
      ) as T;
    const wrapped = Object.create(ops) as typeof ops;
    wrapped.reportGetClassInsight = async i => titled(await ops.reportGetClassInsight(i));
    wrapped.reportGetClassMisconceptionMap = async i => titled(await ops.reportGetClassMisconceptionMap(i));
    const el = await mountInstScreen('class.picture', { ...ctx, ops: wrapped });
    await until(() => el.querySelector('#ic-knows'));
    const t = text(el);
    assert.match(t, /Halves and quarters/);
    assert.doesNotMatch(t, /maths-s01 · q2/);
    assert.match(t, /B \(2\/8\)/);
  });

  test('the class picture: four questions, the map with the device’s tags, a lesson planned for a group', async () => {
    const stop = provideOptionTags(document.body, () =>
      Promise.resolve([{ subject: 'maths-s01', item: 'q2', choice: '1', misconception: 'add-denominators' }]),
    );
    const { ctx, toasts } = await ctxOf(DEMO.teacher, { classId: demo.classId });
    const el = await mountInstScreen('class.picture', ctx);
    await until(() => el.querySelector('#ic-knows'));
    const t = text(el);
    assert.match(t, /5 of 6 learners share/);
    assert.match(t, /maths-s01 · q1/);
    assert.match(t, /100\s?%/);
    assert.match(t, /option B \(5 learners\)/);
    assert.match(t, /Ana P/);
    assert.doesNotMatch(t, /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id on the picture (S3-02)');
    assert.match(t, /add denominators/, 'a tag in words (S3-18)');
    assert.match(t, /rows are hidden to protect privacy/);
    const again = el.querySelector('#ic-again')?.closest('section') as Element;
    button(again, /Plan a lesson/).click();
    await until(() => el.querySelector('.ic-plan'));
    assert.match(text(el.querySelector('.ic-plan') as Element), /For 5 learners/);
    submit(el.querySelector('.ic-plan'));
    await until(() => toasts.length);
    await until(() => /Again: q2/.test(text(el.querySelector('#ic-planned')?.closest('section') as Element)));
    stop();
    // a learner is not let in by the server either
    const learner = fake.client(DEMO.learners[0] ?? '');
    await assert.rejects(learner.reportGetClassInsight({ tenantId: demo.school.id, classId: demo.classId }));
  });

  test('in Greek, no key and no English shows on the class page', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { classId: demo.classId });
    const el = await mountInstScreen('class.space', ctx, instServices('el'));
    await until(() => el.querySelector('h1'));
    const t = text(el);
    assert.doesNotMatch(t, /inst\.class\./);
    assert.match(t, /Αναρτήσεις/);
    assert.doesNotMatch(t, /Stream|Material|Attach/);
  });
});
