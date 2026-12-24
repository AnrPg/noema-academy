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
  pictureRows,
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
/** the labels of a screen's tabs (noema-tabs draws them in its shadow) */
const tabsOf = (el: Element): string[] =>
  ((el.querySelector('noema-tabs') as unknown as { tabs?: readonly { label: string }[] } | null)?.tabs ?? []).map(t => t.label);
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
  test('the picture is one row per exercise: stuck first (lowest share), then no share, then known; nothing computed', () => {
    const rows = pictureRows(
      {
        knows: { items: [{ subject: 'm', item: 'q1', learners: 6, right: 9000, range: [7000, 9800] }] },
        stuck: [
          { subject: 'm', item: 'q3', learners: 5, right: 5000, range: [2000, 8000] },
          { subject: 'm', item: 'q2', learners: 5, right: 2000, range: [500, 5000], commonWrong: { choice: '1', learners: 5 } },
        ],
        reteach: [{ subject: 'm', item: 'q2', choice: '1', learners: ['a', 'b', 'c', 'd', 'e'] }],
      },
      {
        items: [
          {
            subject: 'm',
            item: 'q2',
            learners: 5,
            answers: 9,
            wrong: [
              { choice: '2', learners: 1 },
              { choice: '1', learners: 5, misconception: 'x' },
            ],
          },
          { subject: 'm', item: 'q9', learners: 7, answers: 20, wrong: [{ choice: '0', learners: 5 }] },
        ],
      },
    );
    assert.deepEqual(
      rows.map(r => [
        r.item,
        r.band,
        r.right ?? null,
        r.wrong.map(w => w.choice).join(''),
        r.again?.learners.length ?? 0,
        r.answers ?? null,
      ]),
      [
        ['q2', 'stuck', 2000, '12', 5, 9],
        ['q3', 'stuck', 5000, '', 0, null],
        ['q9', '', null, '0', 0, 20],
        ['q1', 'knows', 9000, '', 0, null],
      ],
    );
  });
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
    assert.match(tabsOf(el).join(' '), /Stream Material People \(\d+\)/);
    assert.match(text(el), /Ana Pappa/);
    assert.match(text(el), /No name yet/);
    assert.doesNotMatch(text(el), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id on the class page (S3-02)');
    assert.ok(!el.querySelector('form'), 'the writing box and the attach form are folded');
    assert.ok(
      el.querySelector(`noema-menu-item[href="${ctx.href('class.invite', { classId: demo.classId })}"]`),
      'Invite people in the ⋮ menu',
    );
    assert.ok(
      el.querySelector(`noema-menu-item[href="${ctx.href('class.picture', { classId: demo.classId })}"]`),
      'Class picture in the ⋮ menu',
    );
    assert.deepEqual(
      [...el.querySelectorAll('noema-tabs > [slot]')].map(x => x.getAttribute('slot')),
      ['stream', 'material', 'people'],
      'Stream, Material and People as tabs',
    );
    const write = button(el, /Write to the class/);
    write.click();
    const post = await until(() => el.querySelector<HTMLFormElement>('#ic-stream form'));
    assert.equal(write.getAttribute('aria-expanded'), 'true');
    fill(post, { body: 'Test on Friday.' });
    submit(post);
    await until(() => /Test on Friday/.test(text(el)) && !el.querySelector('#ic-stream form'));
    button(el, /Attach a Roadmap/).click();
    const attach = await until(() => el.querySelector<HTMLFormElement>('#ic-material form'));
    fill(attach, {
      roadmapId: 'https://example.org/#/roadmap/shared/cgeometry02',
      title: 'Geometry',
    });
    submit(attach);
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
    assert.ok(!mine.querySelector('.ic-write, noema-menu, #ic-people'), 'no writing box, no ⋮ menu, no People tab for a learner');
    assert.doesNotMatch(text(mine), /People/);
    assert.doesNotMatch(text(mine), /Class picture/);
  });

  test('invitations: one ready at once, another by Change, listed from this device, withdrawn', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { classId: demo.classId });
    const el = await mountInstScreen('class.invite', ctx);
    const ready = await until(() => el.querySelector('.ic-ready [role="status"] .ic-code'));
    const code = text(ready).trim();
    assert.match(code, /^[A-Z0-9]{8}$/, 'a learner invitation is ready without a press');
    assert.match(text(el), new RegExp(`#/inst/class/join/${code}`));
    assert.match(text(el), /Learner · up to 30 · until/);
    assert.ok(!el.querySelector('form'), 'the settings are folded under Change');
    document.body.replaceChildren();
    // opened again: the same invitation, not a second one
    const again = await mountInstScreen('class.invite', ctx);
    await until(() => again.querySelector('.ic-ready [role="status"] .ic-code'));
    assert.equal(text(again.querySelector('.ic-ready .ic-code') as Element).trim(), code);
    assert.match(text(again), /Open invitations \(1\)/);
    button(again, /Change/).click();
    const form = await until(() => again.querySelector<HTMLFormElement>('#ic-change'));
    assert.deepEqual(
      [...form.querySelectorAll('select[name="role"] option')].map(o => (o as HTMLOptionElement).value),
      ['learner'],
      'a teacher invites learners only',
    );
    fill(form, { uses: '5', days: '3' });
    submit(form);
    await until(() => /Open invitations \(2\)/.test(text(again)));
    const second = text(again.querySelector('.ic-ready .ic-code') as Element).trim();
    assert.notEqual(second, code);
    assert.match(text(again), /up to 5/);
    const withdraws = (): HTMLButtonElement[] =>
      [...again.querySelectorAll<HTMLButtonElement>('.ic-open button')].filter(x => /Withdraw/.test(text(x)));
    for (let n = withdraws().length; n > 0; n--) {
      withdraws()[0]?.click();
      await until(() => withdraws().length === n - 1);
    }
    await until(() => /No open invitation/.test(text(again)));
    assert.ok(button(again, /Make an invitation/), 'none ready after withdrawing: one press makes one');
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
    const sw = await until(() => list.querySelector<HTMLButtonElement>('.ic-share [role="switch"]'));
    assert.match(text(list), /Maths B/);
    assert.match(text(list), /Waiting/);
    assert.match(text(list), /1 enrolment/);
    assert.equal(sw.getAttribute('aria-checked'), 'false');
    assert.equal(sw.getAttribute('aria-label'), 'Share with Maths B');
    sw.click();
    await until(() => list.querySelector('.ic-confirm dl'));
    assert.match(text(list), /Never shared/, 'the terms before the answer');
    button(list, /Not now/).click();
    await until(() => !list.querySelector('.ic-confirm'));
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

  test('sharing from the list: the switch agrees after the terms, or stops after a question', async () => {
    const eve = DEMO.learners[5] ?? '';
    // a fresh proposal for a learner who has not answered (the seed's sixth learner may have answered in the test above)
    const { ctx, toasts } = await ctxOf(eve);
    const el = await mountInstScreen('class.sharing', ctx);
    const sw = await until(() => el.querySelector<HTMLButtonElement>('.ic-share [role="switch"]'));
    const on = sw.getAttribute('aria-checked') === 'true';
    sw.click();
    await until(() => el.querySelector('.ic-confirm'));
    button(el, on ? /^\s*Stop sharing\s*$/ : /Agree and share/).click();
    await until(() => toasts.length);
    // agreed: the switch is on; stopped: the agreement is over and has no switch any more
    await until(() =>
      on
        ? /Ended/.test(text(el)) && !el.querySelector('.ic-share [role="switch"]')
        : el.querySelector('.ic-share [role="switch"]')?.getAttribute('aria-checked') === 'true',
    );
    assert.ok(
      el.querySelector(`a[href="${ctx.href('class.contract', { contractId: demo.contracts[eve] ?? '' })}"]`),
      'Details opens the agreement',
    );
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
    await until(() => el.querySelector('#ic-table'));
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
    await until(() => el.querySelector('#ic-table'));
    const t = text(el);
    assert.match(t, /5 of 6 learners share/);
    assert.match(t, /maths-s01 · q1/);
    assert.match(t, /100\s?%/);
    assert.match(t, /Option B · 5 learners/);
    const rows = [...el.querySelectorAll('#ic-table tbody tr')].map(r => text(r.querySelector('th') as Element));
    assert.ok(/q2/.test(rows[0] ?? '') && rows.some(r => /q1/.test(r)), 'one row per exercise, where it gets stuck first');
    assert.ok(!el.querySelector('#ic-filter'), 'the filter is folded');
    assert.match(t, /Ana P/);
    assert.doesNotMatch(t, /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id on the picture (S3-02)');
    assert.match(t, /add denominators/, 'a tag in words (S3-18)');
    assert.match(t, /rows are hidden to protect privacy/);
    button(el.querySelector('#ic-table tbody tr') as Element, /Plan a lesson/).click();
    await until(() => el.querySelector('.ic-plan'));
    assert.match(text(el.querySelector('.ic-plan') as Element), /For 5 learners/);
    submit(el.querySelector('.ic-plan'));
    await until(() => toasts.length);
    await until(() => /Again: q2/.test(text(el.querySelector('#ic-planned') as Element)));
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
    assert.match(tabsOf(el).join(' '), /Αναρτήσεις/);
    assert.doesNotMatch(t, /Stream|Material|Attach/);
  });
});
