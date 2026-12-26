/* Gate of UI-6's simulation screens (docs/adr/098 §The screens): a lesson with a virtual class, a virtual practicum and a
   difficult conversation, the teacher's own and private, in a real browser over noema-api in memory (tests/inst_harness.js:
   the demo school, with the pedagogy catalogue imported).
     1 · every screen at 320 px and 1280 px — the virtual classes, a class played (a move for the whole class, a move aimed
         at a learner tapped in the room, the panel BELOW the room on a desktop too) to its debrief in its three views (B
         first; A reveals a learner; C plays a branch and compares), the practicum's week planner (B: a tab per learner;
         C: the grid) played through the twelve weeks to its end, a learner's file in four tabs, the conversations (A:
         chips; C: three steps) played to the map of branches: nothing scrolls sideways, axe finds no serious or critical
         violation (WCAG 2.2 AA) at 320 px, and no number about the teacher shows ("of 10", a percent of a criterion);
     2 · the practice list shows the new kinds and opens each on its own screen;
     3 · a link to no run says so; training switched off is one quiet line on the new screens;
     4 · the screens' words in en, el, ru, de, fr: translated (no key, not the English).
   Usage: node tests/inst_training6_sim.js [prepared-repo-dir]   SHOTS=<dir>: screenshots (deviceScaleFactor 2) */
const path = require('path');
const fs = require('fs');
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
  // from the top, as a screen opens (the app's bar stays on top of what scrolls under it)
  await page.evaluate(() => scrollTo(0, 0));
  await wait(1000);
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
const textOf = async (page, sel) => ((await page.textContent(sel).catch(() => '')) || '').replace(/\s+/g, ' ');
/** no score of the teacher in numbers: "7.3 of 10", "of 100", a criterion's percent */
const noScore = async (page, tag) => !/\d+([.,]\d)?\s*(of|από|из|von|sur)\s*10\b|of 100|\/\s*10\b/.test(await textOf(page, tag));
const waitFor = (page, fn, arg, timeout = 15000) =>
  page.waitForFunction(fn, arg, { timeout }).then(
    () => true,
    () => false,
  );

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const tenantId = demo.school.id,
    teacher = demo.people.teacher;
  const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.3.0.json'), 'utf8'));
  await fake.client(demo.people.owner, true).pedagogyImportRelease({ release });
  const browser = await chromium.launch();

  for (const [w, h] of [
    [320, 720],
    [1280, 900],
  ]) {
    console.log(`— 1 · every screen at ${w} px`);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/class' });
    const check = async (name, what, tag) => {
      ok(await noSideways(page), `${what} at ${w} px: nothing scrolls sideways`);
      if (tag) ok(await noScore(page, tag), `${what}: no number about the teacher`);
      if (w === 320) await axe(page, `${what}, ${w} px`);
      else await wait(900);
      await shot(page, `${name}-${w}`);
    };

    // the virtual classes
    ok(await found(page, 'noema-inst-training-class [data-scenario="class-after-break"]'), 'the virtual classes are listed');
    ok(!(await page.$('noema-inst-training-class nav[aria-label]')), 'the class list has no row of kinds');
    await check('class-list', 'the virtual classes', 'noema-inst-training-class');
    await page.click('noema-inst-training-class [data-scenario="class-after-break"] .it-main');
    ok(await found(page, 'noema-inst-training-class-run .t6-room .t6-seat'), 'Start opens the room');
    // the panel is below the room on every width
    const below = await page.evaluate(() => {
      const r = document.querySelector('noema-inst-training-class-run .t6-room').getBoundingClientRect();
      const p = document.querySelector('noema-inst-training-class-run .t6-panel-card').getBoundingClientRect();
      return p.top >= r.bottom - 1;
    });
    ok(below, 'the panel of moves is below the class');
    await check('class-play', 'a virtual class, playing', 'noema-inst-training-class-run');
    // a move for the whole class, then one aimed at a learner tapped in the room
    const play = async aimed => {
      if (aimed) {
        const cold = await page.$('noema-inst-training-class-run .t6-move:has-text("Cold call")');
        if (!cold) return false;
        await cold.click();
        await page.click('noema-inst-training-class-run .t6-seat[data-seat="s03"]');
      } else {
        await page.click('noema-inst-training-class-run details[open] .t6-move');
      }
      await page.click('noema-inst-training-class-run .t6-play:not([disabled])');
      await wait(250);
      return true;
    };
    const seg0 = await textOf(page, 'noema-inst-training-class-run #t6-seg-h');
    await play(false);
    ok(
      await waitFor(page, s => (document.querySelector('noema-inst-training-class-run #t6-seg-h')?.textContent || '') !== s, seg0),
      'Play the segment: the next segment',
    );
    ok(await play(true), 'a move aimed at a learner tapped in the room');
    ok(await found(page, 'noema-inst-training-class-run .t6-seat .t6-ans', 8000), 'the learner’s answer shows on their seat');
    await check('class-play-2', 'a virtual class after a cold call', 'noema-inst-training-class-run');
    for (let i = 0; i < 12; i++) {
      if (await page.$('noema-inst-training-class-run #t6-deb-h')) break;
      const b = await page
        .waitForSelector('noema-inst-training-class-run details[open] .t6-move:not([disabled])', { timeout: 8000 })
        .catch(() => null);
      if (!b) break;
      await b.click();
      await page.click('noema-inst-training-class-run .t6-play:not([disabled])').catch(() => {});
      await wait(300);
    }
    ok(await found(page, 'noema-inst-training-class-run #t6-deb-h'), 'after the last segment: the debrief');
    ok(
      (await page.getAttribute('noema-inst-training-class-run .it-view[data-view="B"]', 'aria-pressed')) === 'true',
      'the debrief opens on B · a story in folds',
    );
    ok((await page.$$('noema-inst-training-class-run details.t6-fold')).length >= 6, 'a fold per segment');
    ok((await page.$$('noema-inst-training-class-run .t6-levels li')).length === 4, 'the four criteria, in words');
    await page.click('noema-inst-training-class-run details.t6-fold summary');
    await check('class-debrief-B', 'the debrief, B', 'noema-inst-training-class-run');
    await page.click('noema-inst-training-class-run .it-view[data-view="A"]');
    ok(await found(page, 'noema-inst-training-class-run table.t6-segtable'), 'A: the table of segments');
    await page.click('noema-inst-training-class-run .t6-room .t6-seat');
    ok(!/Nobody chosen/.test(await textOf(page, 'noema-inst-training-class-run .t6-trait')), 'A: tapping a learner reveals them');
    await check('class-debrief-A', 'the debrief, A', 'noema-inst-training-class-run');
    await page.click('noema-inst-training-class-run .it-view[data-view="C"]');
    ok(await found(page, 'noema-inst-training-class-run form.t6-branch-form'), 'C: the form to play a branch');
    await page.selectOption('noema-inst-training-class-run form.t6-branch-form select[name="seg"]', '2');
    await page.selectOption('noema-inst-training-class-run form.t6-branch-form select[name="move"]', 'reset');
    await page.click('noema-inst-training-class-run form.t6-branch-form button[type=submit]');
    ok(await found(page, 'noema-inst-training-class-run #t6-br-h', 30000), 'C: the branch is played and compared');
    ok(/3/.test(await textOf(page, 'noema-inst-training-class-run #t6-br-h')), 'C: at the segment changed');
    await check('class-debrief-C', 'the debrief, C', 'noema-inst-training-class-run');

    // the practicum
    await go(page, '#/inst/teaching/training/practicum');
    ok(await found(page, 'noema-inst-training-practicum [data-scenario="adult-learners-term"]'), 'the practicums are listed');
    await check('practicum-list', 'the practicums', 'noema-inst-training-practicum');
    await page.click('noema-inst-training-practicum [data-scenario="adult-learners-term"] .it-main');
    ok(await found(page, 'noema-inst-training-practicum-run [role=tab]'), 'the week planner: a tab per learner');
    await page.focus('noema-inst-training-practicum-run [role=tab][aria-selected=true]');
    await page.keyboard.press('ArrowRight');
    ok(
      await waitFor(
        page,
        () =>
          document.activeElement?.getAttribute('role') === 'tab' &&
          document.activeElement.getAttribute('aria-selected') === 'true' &&
          /t1$/.test(document.activeElement.id),
      ),
      'the arrow key moves to the next learner',
    );
    await page.click('noema-inst-training-practicum-run .t6-plan .t6-seg .ia-btn:nth-child(2)');
    await page.selectOption('noema-inst-training-practicum-run .t6-plan select', '1');
    await check('practicum-week', 'the week planner, B', 'noema-inst-training-practicum-run');
    await page.click('noema-inst-training-practicum-run .t6-finish');
    ok(
      await waitFor(page, () => /2/.test(document.querySelector('noema-inst-training-practicum-run .t6-finish')?.textContent || '')),
      'Finish the week: week 2',
    );
    await page.click('noema-inst-training-practicum-run .it-view[data-view="C"]');
    ok(await found(page, 'noema-inst-training-practicum-run .t6-grid .t6-cell'), 'C: the grid of learners and weeks');
    await page.click('noema-inst-training-practicum-run .t6-grid .t6-cell:not([disabled])');
    await check('practicum-grid', 'the week planner, C', 'noema-inst-training-practicum-run');
    for (let i = 0; i < 14; i++) {
      if (await page.$('noema-inst-training-practicum-run #t6-end-h')) break;
      const b = await page
        .waitForSelector('noema-inst-training-practicum-run .t6-finish:not([disabled])', { timeout: 8000 })
        .catch(() => null);
      if (!b) break;
      await b.click();
      await wait(300);
    }
    ok(await found(page, 'noema-inst-training-practicum-run #t6-end-h'), 'after week 12: the end of the practicum');
    ok((await page.$$('noema-inst-training-practicum-run .t6-levels li')).length >= 3, 'the criteria in words');
    await check('practicum-end', 'the end of the practicum', 'noema-inst-training-practicum-run');
    await page.click('noema-inst-training-practicum-run [data-learner] a');
    ok(await found(page, 'noema-inst-training-practicum-learner [role=tab]'), 'a learner’s file: tabs');
    for (const k of [0, 1, 2, 3]) {
      await page.click(`noema-inst-training-practicum-learner #t6-file-t${k}`);
      await wait(200);
      await check(`practicum-file-${k}`, `a learner’s file, tab ${k + 1}`, 'noema-inst-training-practicum-learner');
    }

    // a difficult conversation
    await go(page, '#/inst/teaching/training/talk');
    ok(await found(page, 'noema-inst-training-talk .t6-chips a'), 'the conversations: chips of whom');
    await check('talk-list', 'the conversations, A', 'noema-inst-training-talk');
    await page.click('noema-inst-training-talk .it-view[data-view="C"]');
    ok(await found(page, 'noema-inst-training-talk .t6-steps'), 'C: three steps');
    await check('talk-list-C', 'the conversations, C', 'noema-inst-training-talk');
    await page.click('noema-inst-training-talk [data-scenario="discouraged-learner"] .it-main');
    ok(await found(page, 'noema-inst-training-talk-run .t6-chat .t6-they'), 'the conversation opens as a chat');
    await page.click('noema-inst-training-talk-run .it-choice');
    ok(await found(page, 'noema-inst-training-talk-run .t6-bub.t6-me'), 'your line shows as your bubble');
    await check('talk-chat', 'a conversation', 'noema-inst-training-talk-run');
    // leave and come back: the lines so far are there
    const here = await page.evaluate(() => location.hash);
    await go(page, '#/inst/teaching/training/talk');
    await found(page, 'noema-inst-training-talk .t6-chips a');
    await go(page, here);
    ok(await found(page, 'noema-inst-training-talk-run .t6-bub.t6-me'), 'opened again: the lines so far are there');
    for (let i = 0; i < 5; i++) {
      if (await page.$('noema-inst-training-talk-run #t6-map-h')) break;
      const b = await page.waitForSelector('noema-inst-training-talk-run .it-choice:not([disabled])', { timeout: 8000 }).catch(() => null);
      if (!b) break;
      await b.click();
      await wait(300);
    }
    ok(await found(page, 'noema-inst-training-talk-run #t6-map-h'), 'at the end: the map of every branch');
    ok((await page.$$('noema-inst-training-talk-run .t6-branch.t6-mine')).length === 3, 'your three lines marked');
    ok(!(await page.$('noema-inst-training-talk-run [class*="it-tone"]')), 'no tone or mark on a branch');
    await check('talk-map', 'the map of a conversation', 'noema-inst-training-talk-run');

    // 2 · the practice list: the new kinds, each on its own screen
    await go(page, '#/inst/teaching/training/practice?kind=talk');
    ok(await found(page, 'noema-inst-training-practice [data-scenario="upset-parent-grade"]'), 'practice: the conversations');
    await go(page, '#/inst/teaching/training/practice?kind=dialogue');
    await found(page, 'noema-inst-training-practice [data-scenario="wait-time"]');
    ok(
      !(await page.$('noema-inst-training-practice [data-scenario="upset-parent-grade"]')),
      'practice: the classroom moments without the conversations',
    );
    await go(page, '#/inst/teaching/training/practice?kind=class');
    ok(await found(page, 'noema-inst-training-practice [data-scenario="group-work-noise"]'), 'practice: the virtual classes (no guard)');
    ok(await noScore(page, 'noema-inst-training-practice'), 'practice: no score shown');
    await page.click('noema-inst-training-practice [data-scenario="group-work-noise"] .ia-btn:last-child');
    ok(await found(page, 'noema-inst-training-class-run .t6-room'), 'practice: a virtual class opens on its screen');
    await ctx.close();
  }

  console.log('— 3 · a link to no run, training switched off');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/class/not-a-run' });
    ok(await found(page, 'noema-inst-training-class-run .ia-error'), 'a link to no run: an error state');
    ok(/This run is not here/.test(await textOf(page, 'noema-inst-training-class-run .ia-error')), 'it says the run is not there');
    const owner = fake.client(demo.people.owner);
    await owner.orgSetFeature({ tenantId, feature: 'tdev', enabled: false });
    try {
      for (const [hash, tag] of [
        ['#/inst/teaching/training/class', 'noema-inst-training-class'],
        ['#/inst/teaching/training/practicum', 'noema-inst-training-practicum'],
        ['#/inst/teaching/training/talk', 'noema-inst-training-talk'],
      ]) {
        await go(page, hash);
        const quiet = await found(page, `${tag} .it-off`, 10000);
        ok(quiet && !(await page.$(`${tag} .ia-error`)), `switched off: ${hash} shows the quiet line`);
      }
    } finally {
      await owner.orgSetFeature({ tenantId, feature: 'tdev', enabled: true });
    }
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/talk', lang });
    await found(page, 'noema-inst-training-talk .t6-chips a');
    const words = tag =>
      page.evaluate(
        t =>
          [
            ...document.querySelectorAll(
              `${t} h1, ${t} h2, ${t} .ia-btn span, ${t} .it-view, ${t} .t6-chips a, ${t} summary, ${t} [role=tab]`,
            ),
          ]
            .map(e => e.textContent.trim())
            .filter(Boolean),
        tag,
      );
    const a = await words('noema-inst-training-talk');
    const sim = await fake.client(teacher).tdevStartSimulation({ tenantId, scenarioId: 'class-after-break', seed: 7 });
    await go(page, `#/inst/teaching/training/class/${sim.id}`);
    await found(page, 'noema-inst-training-class-run .t6-room');
    const b = await words('noema-inst-training-class-run');
    const p = await fake.client(teacher).tdevStartSimulation({ tenantId, scenarioId: 'maths-tutoring-term', seed: 7 });
    await go(page, `#/inst/teaching/training/practicum/${p.id}`);
    await found(page, 'noema-inst-training-practicum-run [role=tab]');
    const c = await words('noema-inst-training-practicum-run');
    const all = [...a, ...b, ...c];
    const keyLike = all.filter(x => /^inst\./.test(x) || /^[a-z]+(\.[a-zA-Z_@-]+){2,}$/.test(x));
    const SAME = new Set(['Nikos, 14', 'Eleni, 15', 'Sam, 13', 'Corrective']); // fr: « corrective » is French too
    if (lang === 'en') english = all;
    const same = lang === 'en' ? [] : all.filter((x, i) => english && x === english[i] && !SAME.has(x) && !/^\d/.test(x));
    ok(
      !keyLike.length && !same.length && all.length > 20,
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
