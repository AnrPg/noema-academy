/* The lesson-planning screens of the institutions area (docs/adr/054 §Teaching, 060, 061, 064) in a DOM (happy-dom),
   over the fake server and the plan demo (src/composition/inst-plan-seed.ts): the routes, the Teaching page's tiles,
   and each screen's main action once — a plan made, the editor's tabs and check, the three steps of the pedagogy, the
   coverage of a framework, Claude's draft beside the teacher's plan, a set of predictions one at a time and the table,
   the policy's "Why this?". The layout at 320 px, axe and the five languages are checked in a real browser
   (tests/inst_phase3_plan.js). */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { TEACH_SCREENS } from '../features/planning/ui/inst.ts';
import { parseFramework } from '../features/planning/ui/inst-outcomes.ts';
import { choicesOf, LEVELS } from '../features/planning/ui/inst-policy.ts';
import { TeachPredict } from '../features/planning/ui/inst-predict.ts';
import type { InstContext } from '../ui/screens/inst/registry.ts';
import { DEMO, fakeInstitutions, type FakeInstitutions } from './inst-fake.ts';
import { seedPlanDemo, type PlanDemo } from './inst-plan-seed.ts';
import { instScreens } from './inst-screens.ts';
import { instCatalogs, INST_LOCALES, mountInstScreen, until } from './inst-test-kit.ts';

let fake: FakeInstitutions, demo: PlanDemo;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedPlanDemo(fake);
});
afterEach(() => {
  document.body.replaceChildren();
});

async function ctxOf(person: string, params: Record<string, string> = {}, query: Record<string, string> = {}) {
  const base = await fake.context(person, demo.school.id, { params, query });
  const went: string[] = [],
    toasts: string[] = [];
  const ctx: InstContext = { ...base, go: h => void went.push(h), toast: t => void toasts.push(t) };
  return { ctx, went, toasts };
}
const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ');
const button = (el: Element, label: RegExp): HTMLButtonElement => {
  const b = [...el.querySelectorAll('button')].find(x => label.test(text(x)));
  if (!b) throw new Error(`no button ${String(label)} in: ${text(el).slice(0, 400)}`);
  return b;
};
const typeIn = (input: HTMLInputElement | null, value: string): void => {
  if (!input) throw new Error('no input');
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const settle = async (el: Element & { updateComplete?: Promise<unknown> }): Promise<void> => {
  await new Promise(r => setTimeout(r, 0));
  await el.updateComplete;
};

describe('the routes and the words', () => {
  test('every screen sits under #/inst/teaching, for those who plan, with no nav but the Teaching page', () => {
    const reg = instScreens();
    for (const s of TEACH_SCREENS) {
      assert.match(s.path, /^teaching(\/|$)/);
      assert.deepEqual(s.roles, ['owner', 'admin', 'teacher']);
      assert.ok(s.id === 'teach.home' ? s.nav : !s.nav, s.id);
    }
    assert.equal(reg.href('teach.predict', { planId: 'lp_1' }), '#/inst/teaching/plans/lp_1/predict');
    assert.equal(reg.href('teach.outcomes'), '#/inst/teaching/outcomes');
  });
  test('every key of the screens is in the five languages', () => {
    const cat = instCatalogs();
    const en = Object.keys(cat['en'] ?? {}).filter(k => k.startsWith('inst.plan.') || k.startsWith('inst.teach.'));
    assert.ok(en.length > 200);
    for (const loc of INST_LOCALES) for (const k of en) assert.ok(cat[loc]?.[k], `${loc}: ${k}`);
  });
  test('a share is a whole number from 0 to 100; the seven levels are in their order', () => {
    assert.equal(TeachPredict.bp('85'), 8500);
    assert.equal(TeachPredict.bp('0'), 0);
    for (const bad of ['', '101', '7.5', '-1', 'x']) assert.equal(TeachPredict.bp(bad), null, bad);
    assert.deepEqual(LEVELS, ['law', 'accommodation', 'locked', 'assessment', 'restricted', 'policy', 'learner_preference']);
  });
  test('a framework file: CASE 1.1 or the short JSON', () => {
    const c = parseFramework({
      CFDocument: { title: 'Std', version: '2' },
      CFItems: [{ humanCodingScheme: 'A.1', fullStatement: 'Count to ten' }],
    });
    assert.equal(c?.name, 'Std');
    assert.equal(c.outcomes.length, 1);
    assert.equal(parseFramework({ name: 'N', version: '1', outcomes: [{ code: 'B.2', text: 'Read' }] })?.outcomes[0]?.code, 'B.2');
    assert.equal(parseFramework({ nothing: true }), null);
  });
  test('the selector’s input from a plan: the template’s rules, then the teacher’s own terms as open', () => {
    const choices = choicesOf(demo.draft, {
      id: 't',
      name: { en: 't' },
      family: 'hybrid',
      field: 'general',
      rules: [{ axis: 'learning-theory', mode: 'locked', terms: ['cognitive-constructivism'] }],
    } as never);
    assert.deepEqual(choices[0], { axis: 'learning-theory', mode: 'locked', terms: ['cognitive-constructivism'] });
    assert.ok(choices.some(c => c.axis === 'technique' && c.mode === 'open' && c.chosen?.includes('socratic-questioning')));
  });
});

describe('the screens', () => {
  test('the Teaching page: lesson plans always, Claude’s drafts to review when there are some', async () => {
    const { ctx } = await ctxOf(DEMO.teacher);
    const el = await mountInstScreen('teach.home', ctx);
    await until(() => el.querySelector('[data-tile="teach.review"]'));
    assert.match(text(el), /Lesson plans · 1 draft/);
    assert.match(text(el), /1 draft by Claude to review/);
    assert.match(text(el), /outcomes? not covered/);
    assert.equal(el.querySelector('[data-tile="teach.review"]')?.getAttribute('href'), '#/inst/teaching/plans?show=ai');
  });

  test('my lesson plans: the status of each, a filter, a new plan made and opened', async () => {
    const { ctx, went } = await ctxOf(DEMO.teacher);
    const el = await mountInstScreen('teach.plans', ctx);
    await until(() => el.querySelector('[data-kind]'));
    assert.match(text(el), /Fractions 1.*Published/);
    assert.match(text(el), /Fractions 2 \(Claude\).*Claude’s draft/);
    assert.ok(
      el.querySelector(`[data-kind="ai"] a[href="${ctx.href('teach.draft', { planId: demo.ai.id })}"]`),
      'a draft by Claude opens its review',
    );
    button(el, /To review/).click();
    await settle(el);
    assert.equal(el.querySelectorAll('[data-kind]').length, 1);
    button(el, /New plan/).click();
    await settle(el);
    const form = el.querySelector('form') as HTMLFormElement;
    (form.elements.namedItem('title') as HTMLInputElement).value = 'Fractions 3';
    (form.elements.namedItem('minutes') as HTMLInputElement).value = '40';
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await until(() => went.length);
    assert.match(went[0] ?? '', /^#\/inst\/teaching\/plans\/lp_/);
  });

  test('the editor: four tabs; the check finds the short phases and opens the phases to fix them', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { planId: demo.draft.id }, { tab: 'check' });
    const el = await mountInstScreen('teach.plan', ctx);
    await until(() => el.querySelector('#lp-check .ia-card'));
    const tabs = (el.querySelector('noema-tabs') as unknown as { tabs: readonly { label: string }[] }).tabs.map(t => t.label);
    assert.deepEqual(tabs, ['Phases', 'Outcomes', 'Pedagogy', 'Check']);
    assert.match(text(el.querySelector('#lp-check') as Element), /The phases take 40 of 45 minutes/);
    button(el.querySelector('#lp-check') as Element, /Open the phases/).click();
    await settle(el);
    assert.equal(el.querySelector('noema-tabs')?.getAttribute('selected'), 'phases');
  });

  test('choosing the pedagogy: three steps, any one at any time; the template’s locked axes read only', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { planId: demo.draft.id });
    const el = await mountInstScreen('teach.pedagogy', ctx);
    await until(() => el.querySelector('.lp-step'));
    const steps = [...el.querySelectorAll('.lp-step')];
    assert.equal(steps.length, 3);
    (steps[1] as HTMLButtonElement).click();
    await until(() => /Locked/.test(text(el)));
    assert.equal(steps[1]?.getAttribute('aria-current'), 'step');
    (steps[2] as HTMLButtonElement).click();
    await until(() => el.querySelector('.lp-chip'));
    assert.match(text(el), /Socratic/i);
  });

  test('outcomes, framework first: covered and not yet, with a fix on what is not', async () => {
    const { ctx } = await ctxOf(DEMO.teacher);
    const el = await mountInstScreen('teach.outcomes', ctx);
    await until(() => el.querySelector('[data-covered]'));
    assert.match(text(el), /Fractions standard/);
    assert.equal(el.querySelectorAll('[data-covered="true"]').length, 1, 'FR.1: the published plan serves it');
    assert.ok(el.querySelectorAll('[data-covered="false"]').length >= 2);
    assert.ok(el.querySelector('[data-covered="false"] .lp-mapbtn'));
  });

  test('Claude’s draft beside your plan: every part decided before Save; nothing published', async () => {
    const { ctx, toasts } = await ctxOf(DEMO.teacher, { planId: demo.ai.id });
    const el = await mountInstScreen('teach.draft', ctx);
    await until(() => el.querySelector('.lp-part'));
    assert.match(text(el), /Nothing reaches your learners until you publish it/);
    assert.equal((el.querySelector('select') as HTMLSelectElement).value, demo.draft.id, 'beside it: the newest plan of the class');
    const save = (): HTMLButtonElement => button(el, /^ ?Save/);
    assert.ok(save().disabled);
    const parts = [...el.querySelectorAll('.lp-part')];
    for (const [i, p] of parts.entries())
      ((i === 0 ? p.querySelector('.lp-keep') : p.querySelector('.lp-take')) as HTMLButtonElement).click();
    await settle(el);
    assert.ok(!save().disabled);
    save().click();
    await until(() => toasts.length);
    const after = await fake.client(DEMO.teacher).planGetLessonPlan({ tenantId: demo.school.id, planId: demo.ai.id });
    assert.equal(after.title, demo.draft.title, 'Title: kept yours');
    assert.equal(after.minutes, 50, 'Minutes: taken');
    assert.equal(after.status, 'draft');
    assert.equal(after.aiDrafted, true, 'the draft keeps Claude’s mark');
  });

  test('predictions: the table after the lesson (yours, the class, the gap) and a set of three, one at a time', async () => {
    const { ctx: c1 } = await ctxOf(DEMO.teacher, { planId: demo.published.id });
    const done = await mountInstScreen('teach.predict', c1);
    await until(() => done.querySelector('.lp-calib'));
    const row = done.querySelector('tr[data-q="maths-s01/q1"]') as Element;
    assert.match(text(row), /80%.*100%.*20 points low/);
    assert.match(text(done), /Only you/);
    assert.match(text(done), /You tend to expect 20 points more/);
    document.body.replaceChildren();

    const { ctx, toasts } = await ctxOf(DEMO.teacher, { planId: demo.draft.id });
    const el = await mountInstScreen('teach.predict', ctx);
    await until(() => el.querySelector('.lp-walkgo'));
    button(el, /Predict 3 one by one/).click();
    await settle(el);
    for (const v of ['70', '50', '90']) {
      typeIn(el.querySelector('.lp-walk input'), v);
      await settle(el);
      const next = el.querySelector('.lp-next, .lp-saveset') as HTMLButtonElement;
      assert.ok(!next.disabled);
      next.click();
      await settle(el);
    }
    await until(() => toasts.length);
    const out = await fake
      .client(DEMO.teacher)
      .planListClassPredictions({ tenantId: demo.school.id, classId: demo.classId, lessonRef: demo.draft.id });
    assert.deepEqual(out.items.map(i => i.prediction.predictedBp).sort(), [5000, 7000, 9000]);
    await until(() => el.querySelectorAll('tr[data-q] input').length === 0);
  });

  test('the policy: each move with “Why this?” (the term, the rule, its level of seven) and the coverage fold', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { planId: demo.draft.id });
    const el = await mountInstScreen('teach.policy', ctx);
    await until(() => el.querySelector('.lp-move'));
    const move = el.querySelector('.lp-move') as Element;
    (move.querySelector('.lp-whybtn') as HTMLButtonElement).click();
    await until(() => move.querySelector('.lp-why'));
    assert.match(text(move), /You chose/);
    assert.match(text(move), /Rule: /);
    assert.match(text(move), /level \d of 7/);
    assert.match(text(el.querySelector('.lp-cov') as Element), /Changes what the app does/);
  });
});
