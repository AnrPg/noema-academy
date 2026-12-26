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
  forgetRun,
  keepRun,
  laterCodes,
  minutesOff,
  outOfTen,
  PhaseClock,
  putOff,
  readRun,
  runOpen,
  tdevLocale,
  type LaterStore,
} from '../features/teacher-dev/ui/model.ts';
import { NO_MISCONCEPTION } from '../contracts/tdev.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instCatalogs, instServices, mountInstScreen, until, INST_LOCALES } from './inst-test-kit.ts';

let fake: FakeInstitutions, demo: DemoSchool;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedDemoSchool(fake);
  // lesson plans are read in a release of the pedagogy catalogue (docs/adr/055): the platform's operator imports one
  const release = JSON.parse(readFileSync(new URL('../../library/pedagogy/1.3.0.json', import.meta.url), 'utf8')) as never;
  await fake.client(DEMO.owner, true).pedagogyImportRelease({ release });
});
afterEach(() => {
  document.body.replaceChildren();
});

const memStore = (): LaterStore & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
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

describe('a rehearsal’s timed run on the device (review S3-13)', () => {
  test('the clock as a snapshot and back: the phase, the seconds, a clock still running', () => {
    const c = new PhaseClock(3);
    c.start(1000);
    c.go(1, 61_000);
    const back = PhaseClock.from(3, JSON.parse(JSON.stringify(c.snapshot())) as never);
    assert.equal(back.phase, 1);
    assert.ok(back.running, 'a running clock goes on running');
    assert.deepEqual(back.all(71_000), [60, 10, 0]);
    assert.deepEqual(PhaseClock.from(4, c.snapshot()).all(71_000), [0, 0, 0, 0], 'another plan: a new clock');
    assert.deepEqual(PhaseClock.from(3, { phase: 9, spent: [1, 2, 3], since: null }).all(0), [0, 0, 0], 'a broken note: a new clock');
  });
  test('kept per person, tenant and rehearsal; open until its summary; forgotten by Start over', () => {
    const s = memStore();
    const note = { phases: 3, step: 1, clock: { phase: 1, spent: [60, 5, 0], since: null } };
    assert.ok(keepRun(s, 'p', 't', 'rh1', note));
    assert.deepEqual(readRun(s, 'p', 't', 'rh1'), note);
    assert.equal(readRun(s, 'q', 't', 'rh1'), null, 'not another person’s');
    assert.equal(readRun(s, 'p', 't', 'rh2'), null);
    assert.ok(runOpen(note));
    assert.ok(!runOpen({ ...note, step: 3 }), 'at the summary: nothing to continue');
    assert.ok(!runOpen({ ...note, clock: { phase: 0, spent: [0, 0, 0], since: null } }), 'never timed: nothing to continue');
    s.m.set('noema-inst:tdev-run:p:t:rh1', '{"broken"');
    assert.equal(readRun(s, 'p', 't', 'rh1'), null, 'a broken note reads as none');
    keepRun(s, 'p', 't', 'rh1', note);
    forgetRun(s, 'p', 't', 'rh1');
    assert.equal(readRun(s, 'p', 't', 'rh1'), null);
    assert.equal(keepRun(null, 'p', 't', 'rh1', note), false);
  });
});

describe('the screens', () => {
  test('every screen is training.<name> under teaching/training, for those who train, without a nav entry', () => {
    for (const s of TRAINING_SCREENS) {
      assert.ok(s.id.startsWith('training.') && s.path.startsWith('teaching/training'), s.id);
      assert.deepEqual([...s.roles], ['owner', 'admin', 'teacher'], s.id);
      assert.equal(s.nav, undefined, `${s.id}: no nav entry (the Teaching section's sub-tab Training is the way in)`);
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

  test('the home: tiles in three groups that open their screens, no score, and Continue for a run not yet over', async () => {
    const t = fake.client(DEMO.teacher);
    const run = await t.tdevStartSimulation({ tenantId: demo.school.id, scenarioId: 'wait-time', seed: 3 });
    const el = await mountInstScreen('training.home', await fake.context(DEMO.teacher, demo.school.id), instServices('en'));
    await until(() => el.querySelector('.it-tiles'));
    assert.match(text(el), /Only you/);
    assert.deepEqual(
      [...el.querySelectorAll('[data-group]')].map(g => g.getAttribute('data-group')),
      ['practise', 'back', 'peers'],
    );
    assert.equal(el.querySelectorAll('.it6-tile').length, 13);
    assert.ok(el.querySelector(`a.it-cont[href*="${run.id}"]`), 'Continue opens the run not yet over');
    assert.ok(el.querySelector('a[data-tile="profile"][href$="/teaching/training/profile"]'));
    assert.ok(el.querySelector('a[data-tile="diagnose"][href*="kind=diagnosis"]'));
    assert.ok(el.querySelector('a[data-tile="class"][href$="/teaching/training/class"]'));
    assert.ok(el.querySelector('a[data-tile="observe"][href$="/teaching/training/observe"]'));
    assert.doesNotMatch(el.querySelector('a[data-tile="profile"]')?.textContent ?? '', /\d/, 'the profile tile has no number');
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
    await new Promise(r => setTimeout(r, 30)); // some time in phase 1
    click(steps()[2]);
    await until(() => /Explain/.test(text(el.querySelector('#it-step-h') ?? el)));
    assert.equal(steps()[2]?.getAttribute('aria-current'), 'step');
    assert.equal(el.querySelector('.it-clock-btn')?.getAttribute('aria-pressed'), 'true', 'still running in the phase opened');
    // leaving and coming back: the phase and the times where they were, the clock still running (S3-13)
    document.body.replaceChildren();
    const home = await mountInstScreen('training.home', await fake.context(DEMO.teacher, demo.school.id), instServices('en'));
    const cont = await until(() => home.querySelector(`a.it-cont-rh[href$="/rehearsal/${rh.id}"]`));
    assert.match(text(cont), /phase 3 of 3/, 'Continue offers the rehearsal left at phase 3');
    document.body.replaceChildren();
    const el2 = await mountInstScreen(
      'training.rehearsal',
      await fake.context(DEMO.teacher, demo.school.id, { params: { rehearsalId: rh.id } }),
      instServices('en'),
    );
    await until(() => /Explain/.test(text(el2.querySelector('#it-step-h') ?? el2)));
    assert.equal(el2.querySelector('.it-clock-btn')?.getAttribute('aria-pressed'), 'true', 'the clock still runs');
    const steps2 = () => [...el2.querySelectorAll<HTMLButtonElement>('.it-steps button')];
    assert.ok(steps2()[0]?.classList.contains('it-seen'), 'the time of phase 1 kept');
    click(buttonNamed(el2, 'Finish run'));
    await until(() => el2.querySelector('table.it-table'));
    assert.equal(el2.querySelectorAll('table.it-table tbody tr').length, 3, 'each phase planned and spent');
    assert.ok(el2.querySelectorAll('[data-scenario]').length >= 1, 'the rehearsal’s simulations to practise');
    click(buttonNamed(el2, 'Run again'));
    await until(() => /Engage/.test(text(el2.querySelector('#it-step-h') ?? el2)));
    assert.ok(!runOpen(readRun(sessionStorage, DEMO.teacher, demo.school.id, rh.id)), 'Run again: nothing to continue');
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
    assert.ok(el.querySelector('.it-map li > .it-replay'), 'Replay on each folded branch (S3-20)');
    assert.equal(el.querySelectorAll('.it-map details .it-replay').length, 0, 'not hidden inside the fold');
    assert.equal(
      el.querySelectorAll('.it-map li > .it-replay').length,
      el.querySelectorAll('.it-map li').length - el.querySelectorAll('.it-map li.it-mine').length,
      'every branch not taken',
    );
    const crit = ((done.debrief ?? {}) as { criteria?: { id: string }[] }).criteria ?? [];
    const scored = crit.filter(k => done.result?.criteria[k.id] !== undefined).length;
    assert.equal(el.querySelectorAll('.it-bar').length, 1 + scored, 'a bar for the total and each criterion measured, none for the rest');
    assert.doesNotMatch(text(el), /seed \d/, 'no seed number');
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

  test('a diagnosis whose learner has the right idea: “no misconception” is an option and the result names it', async () => {
    const t = fake.client(DEMO.teacher);
    let run = null;
    for (let seed = 1; seed < 80 && !run; seed++) {
      const r = await t.tdevStartSimulation({ tenantId: demo.school.id, scenarioId: 'decimals-larger', seed });
      const v = r.view as unknown as { bank: { id: string }[] };
      const probed = await t.tdevAct({
        tenantId: demo.school.id,
        simulationId: r.id,
        choice: v.bank[0]?.id ?? '',
        expectedRevision: r.revision,
      });
      const pv = probed.view as unknown as { reconstruction: unknown[]; judgements: unknown[] };
      const done = await t.tdevSubmitDiagnosis({
        tenantId: demo.school.id,
        simulationId: r.id,
        hypothesis: NO_MISCONCEPTION,
        predictions: pv.reconstruction.map(() => 0),
        judgements: pv.judgements.map(() => false),
      });
      if ((done.debrief as { hidden?: { id: string } } | undefined)?.hidden?.id === NO_MISCONCEPTION) run = done;
    }
    assert.ok(run, 'a seed draws the right idea');
    const el = await mountInstScreen(
      'training.diagnose',
      await fake.context(DEMO.teacher, demo.school.id, { params: { simulationId: run.id } }),
      instServices('en'),
    );
    await until(() => el.querySelector('#it-res-h'));
    assert.match(text(el.querySelector('.it-hidden') ?? el), /No misconception/);
    assert.match(text(el), /Found/, 'the diagnosis “no misconception” was right');
  });

  test('a link to a run that is not there: the words say so, with Try again', async () => {
    const el = await mountInstScreen(
      'training.sim',
      await fake.context(DEMO.teacher, demo.school.id, { params: { simulationId: 'not-a-run' } }),
      instServices('en'),
    );
    await until(() => el.querySelector('.ia-error'));
    assert.match(text(el.querySelector('.ia-error') ?? el), /This run is not here/);
    assert.ok(buttonNamed(el, 'Try again'), 'Try again');
    assert.ok(el.querySelector('h1'), 'the screen keeps its heading');
  });

  test('training switched off by the institution: a quiet line, no error, on every screen', async () => {
    const owner = fake.client(DEMO.owner);
    await owner.orgSetFeature({ tenantId: demo.school.id, feature: 'tdev', enabled: false });
    try {
      for (const id of ['training.home', 'training.practice', 'training.profile', 'training.suggestions', 'training.rehearse']) {
        const el = await mountInstScreen(id, await fake.context(DEMO.teacher, demo.school.id), instServices('en'));
        await until(() => el.querySelector('.it-off'));
        assert.match(text(el), /switched training off/, id);
        assert.equal(el.querySelector('.ia-error'), null, `${id}: no error`);
        document.body.replaceChildren();
      }
    } finally {
      await owner.orgSetFeature({ tenantId: demo.school.id, feature: 'tdev', enabled: true });
    }
  });

  test('the profile: four bars with an ⓘ each, the weakest named', async () => {
    const el = await mountInstScreen('training.profile', await fake.context(DEMO.teacher, demo.school.id), instServices('el'));
    await until(() => el.querySelector('.it-crit'));
    assert.equal(el.querySelectorAll('.it-crit').length, 4);
    assert.equal(el.querySelectorAll('.it-crit .ia-tip').length, 4);
    assert.equal(el.querySelectorAll('.it-crit.it-weak').length, 1);
  });

  test('suggestions: what we noticed, then try; Not now hides one on this device', async () => {
    localStorage.clear();
    const el = await mountInstScreen('training.suggestions', await fake.context(DEMO.teacher, demo.school.id), instServices('en'));
    await until(() => el.querySelector('.it-sug') ?? el.querySelector('.ia-muted'));
    const before = el.querySelectorAll('.it-sug').length;
    assert.match(text(el.querySelector('.it-sug .it-lead') ?? el), /^What we noticed$/, 'a lead-in, not a read status (S3-12)');
    assert.equal(el.querySelectorAll('.it-sug .ia-pill').length, 0);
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
