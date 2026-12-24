/* Gate of UI-3's teacher training (docs/adr/062, 063 §The screens): the teacher's own, private training in a real browser
   over noema-api in memory (tests/inst_harness.js: the demo school, with the pedagogy catalogue imported).
     1 · a teacher at 1280 px: the Teaching page's training tile opens the training home;
     2 · every training screen at 320 px and 1280 px — the home (tiles, Continue), rehearsing a lesson plan, the rehearsal
         phase by phase (the clock runs, any phase by its number, the run's minutes), the short simulations, a classroom
         simulation to its map of branches, a diagnosis on the learner's sheet to its result, the profile and the
         suggestions (Not now): nothing scrolls sideways, axe finds no serious or critical violation (WCAG 2.2 AA);
     3 · a learner: the address is not for them;
     4 · the screens' words in en, el, ru, de, fr: translated (no key, not the English);
     5 · review S3 round 1, 320 px: a link to no run says so with Try again; training switched off by the institution
         is one quiet line on every screen, no error (axe too).
   Also in 2: a rehearsal's run survives leaving for the home and coming back by Continue (S3-13); each branch of the
   map shows its Replay folded (S3-20); the graded-help scenario is in the practice list; a diagnosis offers "no
   misconception"; suggestions lead in with "What we noticed" (S3-12).
   Usage: node tests/inst_training.js [prepared-repo-dir]   SHOTS=<dir>: screenshots (deviceScaleFactor 2) */
const path = require('path'),
  fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0,
  n = 0;
const ok = (c, m) => {
  n++;
  console.log((c ? '  ✅ ' : '  ❌ ') + m);
  if (!c) fails++;
};

async function axe(page, what) {
  await wait(1200);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad)
    console.log(
      `     ${v.id} (${v.impact}): ${v.nodes
        .slice(0, 3)
        .map(x => x.target.join(' '))
        .join(' | ')} — ${v.help}`,
    );
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, name) => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true });
  }
};
const go = (page, hash) =>
  page.evaluate(h => {
    location.hash = h;
  }, hash);
const found = (page, sel, timeout = 20000) =>
  page.waitForSelector(sel, { timeout }).then(
    () => true,
    () => false,
  );

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const tenantId = demo.school.id,
    teacher = demo.people.teacher;
  // lesson plans are read in a release of the pedagogy catalogue: the platform's operator imports one
  const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.2.0.json'), 'utf8'));
  await fake.client(demo.people.owner, true).pedagogyImportRelease({ release });
  const t = fake.client(teacher);
  const plan = await t.planCreateLessonPlan({
    tenantId,
    title: 'Falling bodies',
    minutes: 45,
    phases: [
      { title: 'Engage', minutes: 5, text: 'A ball and a sheet of paper: which lands first?' },
      { title: 'Explore', minutes: 12, text: 'Pairs predict, drop, observe.' },
      { title: 'Explain', minutes: 10, text: 'What air does; what mass does not.' },
      { title: 'Elaborate', minutes: 10, text: 'The hammer and the feather on the Moon.' },
      { title: 'Evaluate', minutes: 8, text: 'Exit ticket.' },
    ],
  });
  const browser = await chromium.launch();

  console.log('— 1 · the Teaching page’s tile, 1280 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching' });
    const tile = await found(page, 'noema-inst-teach-home a[data-tile="training.home"]');
    ok(tile, 'the Teaching page shows the training tile');
    if (tile) await page.click('noema-inst-teach-home a[data-tile="training.home"]');
    ok(await found(page, 'noema-inst-training-home .it-tiles'), 'the tile opens the training home');
    await ctx.close();
  }

  console.log('— 2 · every screen, 320 px and 1280 px');
  for (const [w, h, dsf] of [
    [320, 720, 2],
    [1280, 900, 2],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? dsf : 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/rehearse?plan=' + plan.id });
    const check = async (name, what) => {
      ok(await noSideways(page), `${what} at ${w} px: nothing scrolls sideways`);
      if (w === 320) await axe(page, `${what}, ${w} px`);
      else await wait(1200); // the page's fade first
      await shot(page, `${name}-${w}`);
    };
    // rehearse: the plan first, Rehearse opens the rehearsal
    ok(
      await found(page, `noema-inst-training-rehearse .it-plan[data-plan="${plan.id}"] .it-main`),
      'rehearse: the plan asked for comes first',
    );
    await check('training-rehearse', 'rehearse a lesson');
    await page.click(`noema-inst-training-rehearse .it-plan[data-plan="${plan.id}"] button`);
    ok(await found(page, 'noema-inst-training-rehearsal .it-steps'), 'Rehearse opens the rehearsal, phase by phase');
    await page.click('noema-inst-training-rehearsal .it-clock-btn');
    await wait(2200);
    const clock = await page.textContent('noema-inst-training-rehearsal .it-clock');
    ok(/^0:0[1-9]$/.test((clock || '').trim()), `the clock runs (${clock})`);
    await page.click('noema-inst-training-rehearsal .it-steps li:nth-child(4) button');
    ok(
      await page
        .waitForFunction(
          () => /Elaborate/.test(document.querySelector('noema-inst-training-rehearsal #it-step-h')?.textContent || ''),
          null,
          { timeout: 5000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'a phase’s number opens it at any time',
    );
    ok(await page.evaluate(() => document.activeElement?.id === 'it-step-h'), 'the focus moves to the phase’s heading');
    await check('training-rehearsal-phase', 'a rehearsal’s phase');
    // leave for the home and come back by Continue: the phase and the times are where they were (S3-13)
    await go(page, '#/inst/teaching/training');
    ok(await found(page, 'noema-inst-training-home a.it-cont-rh'), 'the home offers the rehearsal under Continue');
    await page.click('noema-inst-training-home a.it-cont-rh');
    ok(
      await page
        .waitForFunction(
          () => /Elaborate/.test(document.querySelector('noema-inst-training-rehearsal #it-step-h')?.textContent || ''),
          null,
          { timeout: 8000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'back at the phase it was left at',
    );
    ok(
      await page.evaluate(() => {
        const r = document.querySelector('noema-inst-training-rehearsal');
        return (
          r?.querySelector('.it-clock-btn')?.getAttribute('aria-pressed') === 'true' &&
          !!r.querySelector('.it-steps li:nth-child(1) button')?.classList.contains('it-seen')
        );
      }),
      'the clock still runs and the time of phase 1 is kept',
    );
    await page.click('noema-inst-training-rehearsal .it-step-run');
    ok(await found(page, 'noema-inst-training-rehearsal table.it-table', 5000), 'the run: each phase planned and spent');
    ok(await found(page, 'noema-inst-training-rehearsal [data-scenario]', 5000), 'and the simulations to practise');
    await check('training-rehearsal-run', 'the rehearsal’s run');
    // a simulation of the rehearsal: choices, then the map
    await page.click('noema-inst-training-rehearsal [data-scenario] .ia-btn');
    ok(await found(page, 'noema-inst-training-sim .it-choice'), 'a classroom simulation opens with its choices');
    await check('training-sim-play', 'a simulation');
    for (let i = 0; i < 10; i++) {
      if (await page.$('noema-inst-training-sim #it-map-h')) break;
      const c = await page.waitForSelector('noema-inst-training-sim .it-choice:not([disabled])', { timeout: 5000 }).catch(() => null);
      if (!c) break;
      await c.click();
      await wait(300);
    }
    ok(await found(page, 'noema-inst-training-sim #it-map-h'), 'after the last beat: the map of every branch');
    ok((await page.$$('noema-inst-training-sim .it-map li.it-mine')).length >= 1, 'your choices marked');
    ok(
      await page.evaluate(() => {
        const bs = [...document.querySelectorAll('noema-inst-training-sim .it-map li:not(.it-mine) > .it-replay')];
        return bs.length > 0 && bs.every(b => b.getBoundingClientRect().height > 0);
      }),
      'each branch not taken shows its Replay without unfolding',
    );
    ok(!/seed \d/i.test((await page.textContent('noema-inst-training-sim')) || ''), 'no seed number');
    await check('training-sim-map', 'the map of branches');
    // the home: tiles, Continue; the practice list
    await go(page, '#/inst/teaching/training');
    ok(await found(page, 'noema-inst-training-home .it-tiles'), 'the training home');
    await check('training-home', 'the training home');
    await go(page, '#/inst/teaching/training/practice?kind=diagnosis');
    ok(await found(page, 'noema-inst-training-practice [data-scenario="decimals-larger"]'), 'the diagnoses to practise');
    await go(page, '#/inst/teaching/training/practice?kind=dialogue');
    ok(await found(page, 'noema-inst-training-practice [data-scenario="graded-help"]'), 'the graded-help scenario to practise');
    await go(page, '#/inst/teaching/training/practice?kind=diagnosis');
    await found(page, 'noema-inst-training-practice [data-scenario="decimals-larger"]');
    await check('training-practice', 'the short simulations');
    await page.click('noema-inst-training-practice [data-scenario="decimals-larger"] .it-main');
    ok(await found(page, 'noema-inst-training-diagnose .it-see'), 'a diagnosis opens on the learner’s sheet');
    ok(
      /No misconception/.test((await page.textContent('noema-inst-training-diagnose form.it-diag')) || ''),
      '“no misconception” is one of the ideas to choose',
    );
    await page.click('noema-inst-training-diagnose .it-see');
    ok(await found(page, 'noema-inst-training-diagnose .it-answer', 5000), 'an answer seen');
    await check('training-diagnose-sheet', 'the learner’s sheet');
    await page.evaluate(() => {
      const f = document.querySelector('noema-inst-training-diagnose form.it-diag');
      for (const name of new Set([...f.querySelectorAll('input[type=radio]')].map(r => r.name)))
        f.querySelector(`input[name="${name}"]`).click();
    });
    await page.click('noema-inst-training-diagnose form.it-diag button[type=submit]');
    ok(await found(page, 'noema-inst-training-diagnose #it-res-h'), 'the result in four criteria');
    await check('training-diagnose-result', 'a diagnosis’s result');
    await go(page, '#/inst/teaching/training/profile');
    ok(await found(page, 'noema-inst-training-profile .it-crit'), 'the profile: four bars');
    await check('training-profile', 'the profile');
    await go(page, '#/inst/teaching/training/suggestions');
    ok(await found(page, 'noema-inst-training-suggestions .it-sug, noema-inst-training-suggestions .ia-muted'), 'the suggestions');
    if (await page.$('noema-inst-training-suggestions .it-sug'))
      ok(
        ((await page.textContent('noema-inst-training-suggestions .it-sug .it-lead')) || '').trim() === 'What we noticed',
        'a suggestion leads in with what we noticed, not a read status',
      );
    await check('training-suggestions', 'the suggestions');
    await ctx.close();
  }

  console.log('— 3 · a learner');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.learners[0], hash: '#/inst/teaching/training' });
    ok(
      (await found(page, 'noema-inst-area .ia-empty', 10000)) && !(await page.$('noema-inst-training-home')),
      'training is not for a learner',
    );
    await ctx.close();
  }

  console.log('— 5 · review S3: a link to no run, training switched off');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/sim/not-a-run' });
    ok(await found(page, 'noema-inst-training-sim .ia-error'), 'a link to no run: an error state');
    const err = (await page.textContent('noema-inst-training-sim .ia-error')) || '';
    ok(/This run is not here/.test(err) && !/ form /.test(err), `it says the run is not there (${err.trim()})`);
    ok(!!(await page.$('noema-inst-training-sim .ia-error button')), 'with Try again');
    ok(!!(await page.$('noema-inst-training-sim h1')), 'under the screen’s heading');
    await shot(page, 'training-gone-320');
    await go(page, '#/inst/teaching/training/rehearsal/not-a-rehearsal');
    ok(
      await page
        .waitForFunction(
          () => /This rehearsal is not here/.test(document.querySelector('noema-inst-training-rehearsal .ia-error')?.textContent || ''),
          null,
          { timeout: 10000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'a link to no rehearsal says so',
    );
    const owner = fake.client(demo.people.owner);
    await owner.orgSetFeature({ tenantId, feature: 'tdev', enabled: false });
    try {
      for (const [hash, tag] of [
        ['#/inst/teaching/training', 'noema-inst-training-home'],
        ['#/inst/teaching/training/practice', 'noema-inst-training-practice'],
        ['#/inst/teaching/training/rehearse', 'noema-inst-training-rehearse'],
        ['#/inst/teaching/training/profile', 'noema-inst-training-profile'],
        ['#/inst/teaching/training/suggestions', 'noema-inst-training-suggestions'],
      ]) {
        await go(page, hash);
        const quiet = await found(page, `${tag} .it-off`, 10000);
        ok(quiet && !(await page.$(`${tag} .ia-error`)), `switched off: ${hash} shows the quiet line, no error`);
      }
      ok(await noSideways(page), 'switched off at 320 px: nothing scrolls sideways');
      await axe(page, 'training switched off, 320 px');
      await shot(page, 'training-off-320');
    } finally {
      await owner.orgSetFeature({ tenantId, feature: 'tdev', enabled: true });
    }
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/rehearse', lang });
    await found(page, 'noema-inst-training-rehearse .it-plan');
    const words = async tag =>
      page.evaluate(
        t =>
          [...document.querySelectorAll(`${t} h1, ${t} h2, ${t} button span, ${t} summary, ${t} .ia-pill, ${t} .it-tile span`)]
            .map(e => e.textContent.trim())
            .filter(Boolean),
        tag,
      );
    const a = await words('noema-inst-training-rehearse');
    await go(page, '#/inst/teaching/training/profile');
    await found(page, 'noema-inst-training-profile .it-crit');
    const b = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'noema-inst-training-profile h1, noema-inst-training-profile .it-crit b, noema-inst-training-profile .ia-btn span',
        ),
      ]
        .map(e => e.textContent.trim())
        .filter(Boolean),
    );
    const all = [...a, ...b];
    const keyLike = all.filter(w => /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(w));
    // the demo's data (a plan's title) and words that are the same in a language are allowed
    const SAME = new Set(['Falling bodies', 'Training', 'Pause', 'Phase', 'Simulation']);
    if (lang === 'en') english = all;
    const same = lang === 'en' ? [] : all.filter((w, i) => english && w === english[i] && !SAME.has(w));
    ok(
      !keyLike.length && !same.length && all.length > 10,
      `${lang}: ${all.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
    );
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
