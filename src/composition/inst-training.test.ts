/* Teacher training in the institutions area (docs/adr/062, 063 §The screens) in a DOM (happy-dom), over the fake server
   and the demo school: the device's model (the rehearsal's clock, scores, Not now), the training home's tiles and
   Continue, rehearsing a lesson plan phase by phase with the clock and the numbered phases, a classroom simulation to its
   map of branches and a branch replayed with the same seed, a diagnosis on the learner's sheet to its result, the
   profile, the suggestions (Not now hides one on this device), the Teaching page's tile, nobody else's training, and the
   words in five languages. The layout at 320 px, axe and the labels in a real browser: tests/inst_training.js. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, before, describe, test } from 'node:test';
import { TRAINING_SCREENS } from '../features/teacher-dev/ui/inst.ts';
import { TRAINING_TILES } from '../features/teacher-dev/ui/teaching.ts';
import {
  clockText,
  laterCodes,
  minutesOff,
  outOfTen,
  PhaseClock,
  putOff,
  tdevLocale,
  type LaterStore,
} from '../features/teacher-dev/ui/model.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instCatalogs, instServices, mountInstScreen, until, INST_LOCALES } from './inst-test-kit.ts';

let fake: FakeInstitutions, demo: DemoSchool;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedDemoSchool(fake);
  // lesson plans are read in a release of the pedagogy catalogue (docs/adr/055): the platform's operator imports one
  const release = JSON.parse(readFileSync(new URL('../../library/pedagogy/1.2.0.json', import.meta.url), 'utf8')) as never;
  await fake.client(DEMO.owner, true).pedagogyImportRelease({ release });
});
afterEach(() => {
  document.body.replaceChildren();
});

const memStore = (): LaterStore & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const click = (el: Element | null | undefined): void => {
  assert.ok(el, 'the control is there');
  (el as HTMLElement).click();
};
const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ').trim();
const buttonNamed = (root: Element, words: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll('button')].find(b => text(b).includes(words));

describe('the model', () => {
  test('the clock counts the phase shown while it runs, follows a jump, pauses and starts over', () => {
    const c = new PhaseClock(3);
    c.start(0);
    assert.equal(c.spent(0, 5000), 5);
    c.go(2, 5000); // the numbered button of phase 3, any time
    assert.equal(c.phase, 2);
    assert.ok(c.running, 'a running clock goes on in the phase opened');
    c.pause(65_000);
    assert.deepEqual(c.all(99_000), [5, 0, 60]);
    c.go(1, 99_000);
    assert.ok(!c.running);
    assert.deepEqual(c.all(200_000), [5, 0, 60], 'paused, nothing counts');
    c.reset();
    assert.deepEqual([c.phase, ...c.all(0)], [0, 0, 0, 0]);
  });
  test('times, scores and the locale', () => {
    assert.equal(clockText(0), '0:00');
    assert.equal(clockText(252.9), '4:12');
    assert.equal(clockText(3725), '1:02:05');
    assert.equal(minutesOff(15 * 60 + 20, 12), 3);
    assert.equal(minutesOff(4 * 60, 5), -1);
    assert.equal(outOfTen(7250), 7.3);
    assert.equal(outOfTen(10_000), 10);
    assert.equal(tdevLocale('el-GR'), 'el');
    assert.equal(tdevLocale('ja'), 'en');
  });
  test('Not now: kept on this device per person and tenant, for two weeks', () => {
    const s = memStore();
    assert.ok(putOff(s, 'p', 't', 'stuck_items', 0));
    assert.deepEqual([...laterCodes(s, 'p', 't', 1000)], ['stuck_items']);
    assert.deepEqual([...laterCodes(s, 'q', 't', 1000)], [], 'another person sees it');
    assert.deepEqual([...laterCodes(s, 'p', 't', 15 * 86_400_000)], [], 'back after two weeks');
    s.m.set('noema-inst:tdev-later:p:t', 'not json');
    assert.deepEqual([...laterCodes(s, 'p', 't', 0)], [], 'a broken note reads as none');
    assert.equal(putOff(null, 'p', 't', 'x', 0), false);
  });
});

describe('the screens', () => {
  test('every screen is training.<name> under teaching/training, for those who train, without a nav entry', () => {
    for (const s of TRAINING_SCREENS) {
      assert.ok(s.id.startsWith('training.') && s.path.startsWith('teaching/training'), s.id);
      assert.deepEqual([...s.roles], ['owner', 'admin', 'teacher'], s.id);
      assert.equal(s.nav, undefined, `${s.id}: no nav entry (the Teaching line under More is the way in)`);
    }
    assert.equal(TRAINING_SCREENS.find(s => s.id === 'training.home')?.parent, 'teach.home');
  });

  test('the Teaching page’s tile counts the teacher’s own suggestions', async () => {
    const ctx = await fake.context(DEMO.teacher, demo.school.id);
    const tile = TRAINING_TILES[0];
    assert.ok(tile?.always && tile.screen === 'training.home' && tile.order >= 30 && tile.order < 40);
    const n = await tile.count?.(ctx);
    assert.equal(typeof n, 'number');
  });

  test('the home: tiles that open their lists, the suggestions, and Continue for a run not yet over', async () => {
    const t = fake.client(DEMO.teacher);
    const run = await t.tdevStartSimulation({ tenantId: demo.school.id, scenarioId: 'wait-time', seed: 3 });
    const el = await mountInstScreen('training.home', await fake.context(DEMO.teacher, demo.school.id), instServices('en'));
    await until(() => el.querySelector('.it-tiles'));
    assert.match(text(el), /Only you/);
    assert.equal(el.querySelectorAll('.it-tile').length, 4);
    assert.ok(el.querySelector(`a.it-cont[href*="${run.id}"]`), 'Continue opens the run not yet over');
    assert.ok(el.querySelector('a.it-t-acc[href$="/teaching/training/profile"]'));
    assert.ok(el.querySelector('a.it-t-diag[href*="kind=diagnosis"]'));
  });

  test('a lesson plan rehearsed phase by phase: the clock, any phase by its number, the run, then the practice', async () => {
    const t = fake.client(DEMO.teacher);
    const plan = await t.planCreateLessonPlan({
      tenantId: demo.school.id,
      title: 'Falling bodies',
      minutes: 30,
      phases: [
        { title: 'Engage', minutes: 5, text: 'A ball and a sheet: which lands first?' },
        { title: 'Explore', minutes: 15, text: 'Pairs predict, drop, observe.' },
        { title: 'Explain', minutes: 10, text: 'What air does.' },
      ],
    });
    const pick = await mountInstScreen(
      'training.rehearse',
      await fake.context(DEMO.teacher, demo.school.id, { query: { plan: plan.id } }),
      instServices('en'),
    );
    await until(() => pick.querySelector(`[data-plan="${plan.id}"]`));
    assert.equal(pick.querySelector('.it-plan')?.getAttribute('data-plan'), plan.id, '?plan= puts that plan first');
    const rh = await t.tdevStartRehearsal({ tenantId: demo.school.id, planId: plan.id });
    assert.equal(rh.planId, plan.id);
    document.body.replaceChildren();

    const el = await mountInstScreen(
      'training.rehearsal',
      await fake.context(DEMO.teacher, demo.school.id, { params: { rehearsalId: rh.id } }),
      instServices('en'),
    );
    await until(() => el.querySelector('.it-steps'));
    const steps = () => [...el.querySelectorAll<HTMLButtonElement>('.it-steps button')];
    assert.equal(steps().length, 4, 'a numbered button per phase, and the run');
    assert.match(text(el.querySelector('#it-step-h') ?? el), /Engage/);
    click(el.querySelector('.it-clock-btn'));
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    assert.equal(el.querySelector('.it-clock-btn')?.getAttribute('aria-pressed'), 'true', 'the clock runs');
    click(steps()[2]);
    await until(() => /Explain/.test(text(el.querySelector('#it-step-h') ?? el)));
    assert.equal(steps()[2]?.getAttribute('aria-current'), 'step');
    assert.equal(el.querySelector('.it-clock-btn')?.getAttribute('aria-pressed'), 'true', 'still running in the phase opened');
    click(buttonNamed(el, 'Finish run'));
    await until(() => el.querySelector('table.it-table'));
    assert.equal(el.querySelectorAll('table.it-table tbody tr').length, 3, 'each phase planned and spent');
    const practise = el.querySelectorAll('[data-scenario]');
    assert.ok(practise.length >= 1, 'the rehearsal’s simulations to practise');
    click(steps()[0]);
    await until(() => /Engage/.test(text(el.querySelector('#it-step-h') ?? el)));
  });

  test('a classroom simulation: choices, then the map of every branch, one replayed with the same seed', async () => {
    const t = fake.client(DEMO.teacher);
    const run = await t.tdevStartSimulation({ tenantId: demo.school.id, scenarioId: 'wait-time', seed: 7 });
    let went = '';
    const ctx = await fake.context(DEMO.teacher, demo.school.id, { params: { simulationId: run.id } });
    const el = await mountInstScreen('training.sim', { ...ctx, go: (h: string) => void (went = h) }, instServices('en'));
    for (let i = 0; i < 12 && !el.querySelector('#it-map-h'); i++) {
      const choice = await until(() => el.querySelector<HTMLButtonElement>('.it-choice:not([disabled])') ?? el.querySelector('#it-map-h'));
      if (choice instanceof HTMLButtonElement) choice.click();
      await until(() => !el.querySelector('.it-choice[disabled]'));
    }
    await until(() => el.querySelector('#it-map-h'));
    const done = await t.tdevGetSimulationView({ tenantId: demo.school.id, simulationId: run.id });
    assert.equal(done.status, 'completed', 'the run ended by itself after the last beat');
    assert.ok(el.querySelectorAll('.it-map li').length > el.querySelectorAll('.it-map li.it-mine').length, 'branches not taken, too');
    assert.equal(el.querySelectorAll('.it-map li.it-mine').length, el.querySelectorAll('.it-beat').length, 'yours marked at each beat');
    click(el.querySelector('.it-replay'));
    await until(() => went);
    const again = await t.tdevGetSimulationView({ tenantId: demo.school.id, simulationId: went.split('/').pop() ?? '' });
    assert.equal(again.seed, run.seed, 'the same learners');
    assert.ok(again.actions.length >= 1);
  });

  test('a diagnosis on the learner’s sheet: an answer seen, the diagnosis, the result in four criteria', async () => {
    const t = fake.client(DEMO.teacher);
    const run = await t.tdevStartSimulation({ tenantId: demo.school.id, scenarioId: 'decimals-larger', seed: 5 });
    const el = await mountInstScreen(
      'training.diagnose',
      await fake.context(DEMO.teacher, demo.school.id, { params: { simulationId: run.id } }),
      instServices('en'),
    );
    await until(() => el.querySelector('.it-see'));
    assert.ok(el.querySelector('form.it-diag button[type="submit"][disabled]'), 'Submit waits for an answer seen');
    const order = [...el.querySelectorAll('[data-item]')].map(x => x.getAttribute('data-item'));
    click(el.querySelector('.it-see'));
    await until(() => el.querySelector('.it-answer'));
    assert.deepEqual(
      [...el.querySelectorAll('[data-item]')].map(x => x.getAttribute('data-item')),
      order,
      'a row never moves when its answer is seen',
    );
    const form = el.querySelector('form.it-diag');
    assert.ok(form);
    for (const name of new Set([...form.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map(r => r.name)))
      form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.click();
    (form as HTMLFormElement).requestSubmit();
    await until(() => el.querySelector('#it-res-h'));
    assert.equal(el.querySelectorAll('.it-bar').length, 4, 'the four criteria');
    const prof = await t.tdevGetDiagnosticProfile({ tenantId: demo.school.id });
    assert.ok(prof.diagnoses >= 1);
  });

  test('the profile: four bars with an ⓘ each, the weakest named', async () => {
    const el = await mountInstScreen('training.profile', await fake.context(DEMO.teacher, demo.school.id), instServices('el'));
    await until(() => el.querySelector('.it-crit'));
    assert.equal(el.querySelectorAll('.it-crit').length, 4);
    assert.equal(el.querySelectorAll('.it-crit .ia-tip').length, 4);
    assert.equal(el.querySelectorAll('.it-crit.it-weak').length, 1);
  });

  test('suggestions: seen, then try; Not now hides one on this device', async () => {
    localStorage.clear();
    const el = await mountInstScreen('training.suggestions', await fake.context(DEMO.teacher, demo.school.id), instServices('en'));
    await until(() => el.querySelector('.it-sug') ?? el.querySelector('.ia-muted'));
    const before = el.querySelectorAll('.it-sug').length;
    assert.ok(before >= 1, 'a teacher who has hardly trained gets a suggestion');
    click(buttonNamed(el.querySelector('.it-sug') ?? el, 'Not now'));
    await until(() => el.querySelectorAll('.it-sug').length === before - 1);
    localStorage.clear();
  });

  test('nobody else’s training: a learner is refused, another teacher reads no run', async () => {
    const t = fake.client(DEMO.teacher);
    const run = await t.tdevStartSimulation({ tenantId: demo.school.id, scenarioId: 'wait-time' });
    const el = await mountInstScreen(
      'training.sim',
      await fake.context(DEMO.owner, demo.school.id, { params: { simulationId: run.id } }),
      instServices('en'),
    );
    await until(() => el.querySelector('.ia-error'));
    const learner = await mountInstScreen('training.home', await fake.context(DEMO.learners[0] ?? '', demo.school.id), instServices('en'));
    await until(() => learner.querySelector('.ia-error'));
  });

  test('the words in five languages', () => {
    const cats = instCatalogs();
    const en = Object.keys(cats['en'] ?? {}).filter(k => k.startsWith('inst.tdev.'));
    assert.ok(en.length > 100);
    for (const l of INST_LOCALES) for (const k of en) assert.ok(cats[l]?.[k], `${l}: ${k}`);
    for (const f of ['proactive_interference', 'analogy_overreach', 'rule_misfire'])
      assert.ok(cats['en']?.['inst.tdev.failure.' + f], `the failure subtype ${f} has its words`);
  });
});
