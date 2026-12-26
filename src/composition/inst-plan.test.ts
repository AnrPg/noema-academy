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
import { markDraftReviewed } from '../features/planning/ui/inst-plan-kit.ts';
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
    // the number big, the words below without it (S3-11)
    const tile = (id: string): string => text(el.querySelector(`[data-tile="${id}"]`) ?? el).trim();
    assert.equal(tile('teach.plans'), '1Lesson plans · draft');
    assert.equal(tile('teach.review'), '1draft by Claude to review');
    assert.match(tile('teach.outcomes'), /^\d+outcomes? not covered$/);
    assert.equal(el.querySelector('[data-tile="teach.review"]')?.getAttribute('href'), '#/inst/teaching/plans?show=ai');
    // the outcomes tile counts the tenant's outcomes: it opens on "All outcomes" (S3-11)
    assert.equal(el.querySelector('[data-tile="teach.outcomes"]')?.getAttribute('href'), '#/inst/teaching/outcomes?framework=');
  });

  test('a manager’s Teaching page and plans: their own first, all in the school by choice, each with its author (S3-08)', async () => {
    const { ctx } = await ctxOf(DEMO.owner);
    const home = await mountInstScreen('teach.home', ctx);
    await until(() => home.querySelector('[data-tile="teach.plans"] .lp-ico'));
    assert.equal(home.querySelector('[data-tile="teach.review"]'), null, 'another teacher’s draft by Claude is not the owner’s to review');
    assert.equal(home.querySelector('[data-tile="teach.plans"] b'), null, 'no drafts of their own: the way in shows its icon');
    const el = await mountInstScreen('teach.plans', ctx);
    await until(() => el.querySelector('[data-whose]'));
    assert.equal(el.querySelectorAll('[data-kind]').length, 0, 'the list opens on their own plans');
    assert.match(text(el), /You have no plans yet/);
    button(el, /All in the school/).click();
    await settle(el);
    assert.equal(el.querySelectorAll('[data-kind]').length, 3);
    assert.ok(
      [...el.querySelectorAll('[data-kind]')].every(li => / by |by another teacher/.test(text(li))),
      'each plan by someone else names its author',
    );
  });

  test('a manager does not publish another teacher’s draft by Claude: the server refuses, the plan page says why (ADR 061)', async () => {
    const owner = fake.client(DEMO.owner);
    const ai = await owner.planGetLessonPlan({ tenantId: demo.school.id, planId: demo.ai.id });
    await assert.rejects(owner.planPublishLessonPlan({ tenantId: demo.school.id, planId: ai.id, revision: ai.revision }), (e: unknown) => {
      const x = e as { code?: string; params?: { reason?: string } };
      return x.code === 'auth.forbidden' && x.params?.reason === 'ai_draft_author';
    });
    const { ctx } = await ctxOf(DEMO.owner, { planId: ai.id });
    const el = await mountInstScreen('teach.plan', ctx);
    await until(() => el.querySelector('.lp-notyours'));
    assert.equal(el.querySelector('.lp-publish'), null, 'no Approve and publish');
    assert.match(text(el.querySelector('.lp-notyours') ?? el), /Only the person who asked Claude/);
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
    // round 3 S3R3-04, round 4 R4-10: only the person's own drafts and published plans of the class, no unrelated plan
    // by default
    const sel = el.querySelector('select') as HTMLSelectElement;
    assert.equal(sel.value, '', 'beside it by default: none (the draft names no lesson taught again)');
    const options = [...sel.options].map(o => o.value);
    assert.ok(options.includes(demo.draft.id), 'your own draft of the class is offered');
    assert.ok(options.includes(demo.published.id), 'your own published plan of the class too (R4-10)');
    assert.ok(!options.includes(demo.ai.id), 'not Claude’s draft itself');
    sel.value = demo.draft.id;
    sel.dispatchEvent(new Event('change'));
    await settle(el);
    await until(() => el.querySelector('.lp-part'));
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

describe('phase-3 review, round 1 (S3-01, -02, -03, -07, -10, -15)', () => {
  /** a fresh draft of the class, so these tests change nothing the others read */
  const fresh = async (title: string) =>
    fake.client(DEMO.teacher).planCreateLessonPlan({
      tenantId: demo.school.id,
      classId: demo.classId,
      title,
      minutes: 45,
      outcomes: [demo.outcomes['FR.1'] ?? '', demo.outcomes['FR.2'] ?? ''],
      phases: [
        { title: 'Start', minutes: 20, items: [{ subject: 'maths-s01', item: 'q1', title: '  Which is bigger?  ', dims: [] }] },
        { title: 'Practise', minutes: 25, items: [{ subject: 'maths-s01', item: 'q2', title: ' ', dims: [] }] },
      ],
    });

  test('an exercise keeps the name the plan gives it (trimmed; a blank name is none)', async () => {
    const p = await fresh('Names');
    assert.equal(p.phases[0]?.items?.[0]?.title, 'Which is bigger?');
    assert.equal(p.phases[1]?.items?.[0]?.title, undefined);
    assert.equal(demo.draft.phases[0]?.items?.[0]?.title, 'What does 3/4 mean?');
  });

  test('the editor shows exercises by name and picks a new one by name', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { planId: demo.draft.id });
    const el = await mountInstScreen('teach.plan', ctx);
    await until(() => el.querySelector('#lp-phases .lp-phase'));
    assert.match(text(el.querySelector('#lp-phases') as Element), /What does 3\/4 mean\? q3/);
    // the other plans' exercises and the class's are offered by name
    await until(() => el.querySelector('#lp-phases select[name="pick"] option[value="0"]'));
    const opts = [...(el.querySelector('#lp-phases select[name="pick"]') as HTMLSelectElement).options].map(o => o.textContent.trim());
    assert.ok(
      opts.some(o => /^Which is bigger.*\(q1\)$/.test(o)),
      opts.join(' | '),
    );
    assert.ok(opts.at(-1)?.startsWith('Another exercise'));
  });

  test('unsaved phases survive an outcome change: saved with it, said above the tabs', async () => {
    const p = await fresh('Keep edits');
    const { ctx, toasts } = await ctxOf(DEMO.teacher, { planId: p.id });
    const el = await mountInstScreen('teach.plan', ctx);
    await until(() => el.querySelector('#lp-phases input[name="title"]'));
    typeIn(el.querySelector('#lp-phases input[name="title"]'), 'Start EDITED');
    await settle(el);
    assert.match(text(el.querySelector('.lp-unsaved') as Element), /Unsaved changes to the phases/);
    assert.ok((el.querySelector('.lp-publish') as HTMLButtonElement).disabled, 'nothing is published while unsaved');
    button(el.querySelector('#lp-outcomes') as Element, /Remove/).click();
    await until(() => toasts.length);
    assert.match(toasts[0] ?? '', /with your changes to the phases/);
    const after = await fake.client(DEMO.teacher).planGetLessonPlan({ tenantId: demo.school.id, planId: p.id });
    assert.equal(after.phases[0]?.title, 'Start EDITED');
    assert.equal(after.outcomes.length, 1);
    await until(() => !el.querySelector('.lp-unsaved'));
  });

  test('minutes: whole minutes from 1 to 600, with their own message; nothing is sent until they are', async () => {
    const p = await fresh('Minutes');
    const { ctx } = await ctxOf(DEMO.teacher, { planId: p.id });
    const el = await mountInstScreen('teach.plan', ctx);
    await until(() => el.querySelector('#lp-phases input[name="minutes"]'));
    const min = el.querySelector('#lp-phases input[name="minutes"]') as HTMLInputElement;
    typeIn(min, '');
    await settle(el);
    assert.equal(min.getAttribute('aria-invalid'), 'true');
    assert.match(text(el.querySelector('.lp-minerr') as Element), /Whole minutes from 1 to 600/);
    button(el.querySelector('.lp-unsaved') as Element, /Save/).click();
    await settle(el);
    assert.match(text(el), /Each phase needs a title and whole minutes/);
    const after = await fake.client(DEMO.teacher).planGetLessonPlan({ tenantId: demo.school.id, planId: p.id });
    assert.equal(after.revision, p.revision, 'nothing was saved');
  });

  test('Claude’s draft: no publish before its review; then publishing asks first, naming the class, and says it is final', async () => {
    localStorage.clear(); // the review saved by an earlier test is forgotten
    const { ctx } = await ctxOf(DEMO.teacher, { planId: demo.ai.id });
    let el = await mountInstScreen('teach.plan', ctx);
    await until(() => el.querySelector('.ia-head'));
    assert.ok(!el.querySelector('.lp-publish'), 'no publish button yet');
    assert.ok(el.querySelector('a.lp-reviewfirst'), 'the main button opens the review');
    document.body.replaceChildren();
    const now = await fake.client(DEMO.teacher).planGetLessonPlan({ tenantId: demo.school.id, planId: demo.ai.id });
    // a review kept for an earlier revision does not hold: the draft changed since (round 3 S3R3-11)
    markDraftReviewed(ctx, { id: now.id, revision: now.revision - 1 });
    el = await mountInstScreen('teach.plan', (await ctxOf(DEMO.teacher, { planId: demo.ai.id })).ctx);
    await until(() => el.querySelector('.ia-head'));
    assert.ok(!el.querySelector('.lp-publish') && el.querySelector('a.lp-reviewfirst'), 'a changed draft is reviewed again');
    document.body.replaceChildren();
    markDraftReviewed(ctx, now);
    el = await mountInstScreen('teach.plan', (await ctxOf(DEMO.teacher, { planId: demo.ai.id })).ctx);
    await until(() => el.querySelector('.lp-publish'));
    assert.ok(!el.querySelector('a.lp-reviewfirst'));
    const pub = el.querySelector('.lp-publish') as HTMLButtonElement;
    if (!pub.disabled) {
      pub.click();
      await settle(el);
      const ask = text(el.querySelector('.lp-confirm') as Element);
      assert.match(ask, /will see this plan/);
      assert.match(ask, /approve Claude’s draft as your own plan/);
      assert.match(ask, /can’t be changed or taken back/);
      button(el.querySelector('.lp-confirm') as Element, /Not yet/).click();
      await settle(el);
      assert.ok(!el.querySelector('.lp-confirm'));
    }
  });

  test('the draft review: no row where Claude proposes nothing; Take all decides every part', async () => {
    const { ctx } = await ctxOf(DEMO.teacher, { planId: demo.ai.id });
    const el = await mountInstScreen('teach.draft', ctx);
    await until(() => el.querySelector('.lp-part'));
    for (const p of el.querySelectorAll('.lp-part'))
      assert.doesNotMatch(text(p.querySelectorAll('.lp-cols > div')[1] as Element), /^ ?Claude’s draft —/);
    assert.ok(el.querySelector('.lp-part h2'), 'each part is a heading under the h1');
    const save = (): HTMLButtonElement => button(el, /^ ?Save/);
    assert.ok(save().disabled);
    button(el, /Take all/).click();
    await settle(el);
    assert.ok(!save().disabled);
    assert.equal(el.querySelectorAll('.lp-take[aria-pressed="true"]').length, el.querySelectorAll('.lp-part').length);
  });

  test('choosing the pedagogy: another template is only used by “Use this template”, after saying what it changes', async () => {
    const p = await fresh('Templates');
    const { ctx } = await ctxOf(DEMO.teacher, { planId: p.id });
    const el = await mountInstScreen('teach.pedagogy', ctx);
    await until(() => el.querySelector('input[name="template"]'));
    const radio = el.querySelector('input[name="template"][value]:not([value=""])') as HTMLInputElement;
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(el);
    assert.ok(el.querySelector('.lp-use'), 'Use this template');
    assert.match(text(el.querySelector('.lp-preview') as Element), /Use “.+” for this plan\?/);
    button(el, /Next, without it/).click();
    await settle(el);
    const after = await fake.client(DEMO.teacher).planGetLessonPlan({ tenantId: demo.school.id, planId: p.id });
    assert.equal(after.pedagogy?.template ?? null, null, 'moving on applied nothing');
    assert.equal(after.revision, p.revision);
  });
});
