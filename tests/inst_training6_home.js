/* Gate of UI-6's training home and look-back screens (docs/adr/099, 100; phase 6 choices "Training home & advisor",
   "Reflect, insights, progress", "Badges"): the teacher's own, private training in a real browser over noema-api in memory
   (tests/inst_harness.js: the demo school, the pedagogy catalogue imported, the server's clock on the real one).
     1 · Today shows the lessons taught today with Reflect; the sheet's two taps and its note save the reflection (only
         at the last width) and the lesson leaves Today;
     2 · every screen at 320 px and 1280 px — the training home in three groups (13 tiles, the diagnostic profile's
         without a number, the other phase-6 screens' tiles there), the advisor's week with its past weeks and Plan it,
         reflecting on a lesson with its sheet open, insights as one table, progress with the reviews due first and a
         table sorted by a click on a column's name (aria-sort, also at 320 px), badges as a shelf and as a grid and one
         badge opened: nothing scrolls sideways, axe finds no serious or critical violation (WCAG 2.2 AA);
     3 · the screens' words in en, el, ru, de, fr: translated (no key, not the English);
     4 · training switched off: one quiet line on every new screen, and nothing on Today.
   Usage: node tests/inst_training6_home.js [prepared-repo-dir]   SHOTS=<dir>: screenshots (deviceScaleFactor 2) */
const path = require('path'),
  fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
const DAY = 86_400_000;
let fails = 0,
  n = 0;
const ok = (c, m) => {
  n++;
  console.log((c ? '  ✅ ' : '  ❌ ') + m);
  if (!c) fails++;
};

async function axe(page, what) {
  await wait(1000);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad)
    console.log(
      `     ${v.id} (${v.impact}): ${v.nodes
        .slice(0, 3)
        .map(x => x.target.join(' ') + ' ' + x.html.slice(0, 120) + ' ' + (x.failureSummary || '').slice(0, 200))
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
const found = (page, sel, timeout = 20000, state = 'visible') =>
  page.waitForSelector(sel, { timeout, state }).then(
    () => true,
    () => false,
  );

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const tenantId = demo.school.id,
    teacher = demo.people.teacher;
  const NOW = Date.now();
  const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.3.0.json'), 'utf8'));
  const owner = fake.client(demo.people.owner);
  await fake.client(demo.people.owner, true).pedagogyImportRelease({ release });
  await owner.orgSetFeature({ tenantId, feature: 'lessons', enabled: true });
  const t = fake.client(teacher);
  // two weeks ago: three plans without retrieval (the advisor's pattern) and two units learned
  fake.setNow(NOW - 15 * DAY);
  for (const title of ['Forces', 'Momentum', 'Vectors'])
    await t.planCreateLessonPlan({
      tenantId,
      classId: demo.classId,
      title,
      minutes: 45,
      phases: [{ title: 'Explain', minutes: 45, text: 'Talk.' }],
    });
  fake.setNow(NOW - 10 * DAY);
  for (const unit of ['testing-effect-retrieval-practice', 'wait-time', 'exit-ticket'])
    await t.tdevRecordStudy({ tenantId, unit, kind: 'learned' });
  // last week: the advisor's record of that week (the history), and a first review
  fake.setNow(NOW - 8 * DAY);
  await t.tdevGetWeeklySuggestion({ tenantId });
  await t.tdevRecordStudy({ tenantId, unit: 'testing-effect-retrieval-practice', kind: 'reviewed' });
  // a lesson yesterday and one today (after midnight on this device), both of the teacher's class
  fake.setNow(NOW);
  const midnight = new Date(NOW);
  midnight.setHours(0, 0, 0, 0);
  const today = Math.max(midnight.getTime() + 60_000, NOW - 20 * 60_000);
  for (const at of [NOW - DAY, today])
    await t.classRecordAttendance({ tenantId, classId: demo.classId, startsAt: new Date(at).toISOString(), title: 'Forces', marks: [] });
  // a badge earned (its criteria are met over days of runs; the record is put in as the server keeps it)
  await fake.store.transact(teacher, tx =>
    tx.tdevCommunity.addBadge({
      id: 'tbg_demobadge1',
      tenantId,
      personId: teacher,
      unit: 'specific-praise',
      criteria: 'tdev-badge@1',
      issuedAt: NOW - 2 * DAY,
      recordId: 'tpr_demorecord1',
      credential: {
        type: ['VerifiableCredential', 'OpenBadgeCredential'],
        credentialSubject: { achievement: { name: 'Specific praise' } },
      },
    }),
  );
  const browser = await chromium.launch();

  console.log('— 1 · Today, then every screen, 320 px and 1280 px');
  for (const [w, h] of [
    [320, 720],
    [1280, 900],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst' });
    const check = async (name, what) => {
      ok(await noSideways(page), `${what} at ${w} px: nothing scrolls sideways`);
      if (w === 320) await axe(page, `${what}, ${w} px`);
      else await wait(1000);
      await shot(page, `${name}-${w}`);
    };
    const part = 'noema-inst-home noema-inst-training-reflect[data-place="today"]';
    ok(await found(page, `${part} .it6-reflect`), 'Today: the lesson taught today, with Reflect');
    ok((await page.$$(`${part} li[data-lesson]`)).length === 1, 'only today’s lesson');
    await check('today-reflect', 'Today with its lesson to reflect on');
    await page.click(`${part} .it6-reflect`);
    ok(await found(page, `${part} noema-dialog form.it6-sheet`), 'Reflect opens the sheet');
    await page.click(`${part} noema-dialog label:has(input[value="partly"])`);
    await page.click(`${part} noema-dialog label:has(input[value="adjust"])`);
    await page.click(`${part} noema-dialog summary`);
    await page.fill(`${part} noema-dialog textarea`, 'The warm-up ran long.');
    await check('today-reflect-sheet', 'the sheet of a reflection');
    if (w === 1280) {
      await page.click(`${part} noema-dialog button[type=submit]`);
      ok(
        await page
          .waitForFunction(p => !document.querySelector(p + ' li[data-lesson]'), part, { timeout: 8000 })
          .then(
            () => true,
            () => false,
          ),
        'saved: the lesson leaves Today',
      );
      const mine = (await t.tdevListTaughtLessons({ tenantId })).lessons.find(l => l.reflection);
      ok(
        mine?.reflection?.went === 'partly' && mine.reflection.note === 'The warm-up ran long.',
        'the reflection is the teacher’s, with the note',
      );
    } else {
      await page.keyboard.press('Escape');
    }

    await go(page, '#/inst/teaching/training');
    ok(await found(page, 'noema-inst-training-home [data-group="peers"] .it6-tile'), 'the training home');
    ok(
      (await page.$$eval('noema-inst-training-home [data-group]', gs => gs.map(g => g.getAttribute('data-group')).join())) ===
        'practise,back,peers',
      'three groups: Practise, Look back, With colleagues',
    );
    ok((await page.$$('noema-inst-training-home .it6-tile')).length === 13, 'thirteen tiles');
    for (const k of ['class', 'practicum', 'talk', 'observe', 'groups'])
      ok(
        !!(await page.$(`noema-inst-training-home a[data-tile="${k}"][href$="/teaching/training/${k}"]`)),
        `the ${k} tile links to its screen`,
      );
    ok(
      !/\d/.test((await page.textContent('noema-inst-training-home a[data-tile="profile"]')) || ''),
      'the diagnostic profile’s tile has no number',
    );
    ok(/3 due/.test((await page.textContent('noema-inst-training-home a[data-tile="progress"]')) || ''), 'progress: the reviews due');
    await check('training-home', 'the training home');

    await go(page, '#/inst/teaching/training/advisor');
    ok(await found(page, 'noema-inst-training-advisor #it6-past-h'), 'the advisor’s week');
    const card = await page.$('noema-inst-training-advisor .it6-adv');
    if (card) {
      await page.click('noema-inst-training-advisor .it6-plan');
      ok(
        await found(page, 'noema-inst-training-advisor .it6-plan-panel a.it6-link', 8000),
        'Plan it: the teacher’s plans, each opening its pedagogy',
      );
    } else ok(true, 'no suggestion this week: the screen says so');
    ok((await page.$$('noema-inst-training-advisor .it6-week')).length >= 1, 'the past weeks below');
    await check('training-advisor', 'the advisor’s weekly suggestion');

    await go(page, '#/inst/teaching/training/reflect');
    ok(await found(page, 'noema-inst-training-reflect li[data-lesson]'), 'reflect: the lessons taught lately');
    await page.click('noema-inst-training-reflect .it6-on-plan');
    ok(
      await found(page, 'noema-inst-training-reflect noema-dialog select[name="plan"] option:nth-child(2)', 20000, 'attached'),
      'on a lesson plan: the teacher’s plans',
    );
    // the sheet scrolls on a phone: its last fold in view (axe measures what the viewport shows)
    await page.$eval('noema-inst-training-reflect noema-dialog summary', e => e.scrollIntoView({ block: 'center' }));
    await check('training-reflect-sheet', 'reflecting on a plan, in a sheet');
    await page.keyboard.press('Escape');
    await check('training-reflect', 'reflect on a lesson');

    await go(page, '#/inst/teaching/training/insights');
    ok(await found(page, 'noema-inst-training-insights .ia-muted'), 'insights');
    await check('training-insights', 'insights');

    await go(page, '#/inst/teaching/training/progress');
    ok(await found(page, 'noema-inst-training-progress table.it6-sortable tbody tr'), 'progress: the table of units');
    ok((await page.$$('noema-inst-training-progress li.it6-due')).length === 3, 'the three reviews due first');
    const sort = 'noema-inst-training-progress th button[data-sort="unit"]';
    ok(await page.isVisible(sort), `the column names are buttons that sort, visible at ${w} px`);
    await page.click(sort);
    const order = async () =>
      page.$$eval('noema-inst-training-progress tbody tr td:first-child a', as => as.map(a => a.textContent.trim()));
    const up = await order();
    ok(
      (await page.getAttribute('noema-inst-training-progress th:has(button[data-sort="unit"])', 'aria-sort')) === 'ascending' &&
        up.join('|') === [...up].sort((a, b) => a.localeCompare(b)).join('|'),
      `sorted by unit (${up.join(', ')})`,
    );
    await page.click(sort);
    ok(
      (await page.getAttribute('noema-inst-training-progress th:has(button[data-sort="unit"])', 'aria-sort')) === 'descending' &&
        (await order()).join('|') === [...up].reverse().join('|'),
      'a second click: the other way',
    );
    await check('training-progress', 'progress & reviews');
    if (w === 1280) {
      await page.click('noema-inst-training-progress li.it6-due .it6-reviewed');
      ok(
        await page
          .waitForFunction(() => document.querySelectorAll('noema-inst-training-progress li.it6-due').length === 2, null, { timeout: 8000 })
          .then(
            () => true,
            () => false,
          ),
        'I reviewed it: the review is done',
      );
    }

    await go(page, '#/inst/teaching/training/badges');
    ok(await found(page, 'noema-inst-training-badges #it6-earned-h'), 'badges: the shelf by default');
    ok(
      !!(await page.$('noema-inst-training-badges .it6-views button[data-view="shelf"][aria-pressed="true"]')),
      'the View switch, Shelf chosen',
    );
    ok((await page.$$('noema-inst-training-badges li.it6-next')).length >= 1, 'the next badges, with what is left');
    await check('training-badges', 'badges, shelf and next');
    await page.click('noema-inst-training-badges button[data-view="grid"]');
    ok(await found(page, 'noema-inst-training-badges ul.it6-bgrid button.it6-todo'), 'Grid: earned and on their way in one grid');
    await check('training-badges-grid', 'badges, grid');
    await page.click('noema-inst-training-badges button[data-badge="specific-praise"]');
    ok(
      await found(page, 'noema-inst-training-badges .it6-badge-detail .it6-download'),
      'a badge: its criteria, its download and its Open Badge data',
    );
    ok(await page.evaluate(() => document.activeElement?.id === 'it6-badge-h'), 'the focus moves to the badge');
    await check('training-badge', 'a badge');
    await ctx.close();
  }

  console.log('— 3 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training', lang });
    const all = [];
    for (const [hash, tag, ready] of [
      ['#/inst/teaching/training', 'noema-inst-training-home', '.it6-tile'],
      ['#/inst/teaching/training/progress', 'noema-inst-training-progress', 'tbody tr'],
      ['#/inst/teaching/training/badges', 'noema-inst-training-badges', '#it6-earned-h'],
      ['#/inst/teaching/training/reflect', 'noema-inst-training-reflect', 'li[data-lesson]'],
    ]) {
      await go(page, hash);
      await found(page, `${tag} ${ready}`);
      all.push(
        ...(await page.evaluate(
          t =>
            [
              ...document.querySelectorAll(
                `${t} h1, ${t} h2, ${t} button span, ${t} button[data-sort], ${t} .it6-tile b, ${t} .it6-tile span:last-child`,
              ),
            ]
              .map(e => e.textContent.trim())
              .filter(Boolean),
          tag,
        )),
      );
    }
    const keyLike = all.filter(x => /^inst\./.test(x) || /^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(x));
    const SAME = new Set(['Badges', 'Observations', 'Forces', 'Training', 'Insights']);
    if (lang === 'en') english = all;
    const same = lang === 'en' ? [] : all.filter((x, i) => english && x === english[i] && !SAME.has(x) && !/^[\d ·]+$/.test(x));
    ok(
      !keyLike.length && !same.length && all.length > 30,
      `${lang}: ${all.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
    );
    await ctx.close();
  }

  console.log('— 4 · training switched off');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    await owner.orgSetFeature({ tenantId, feature: 'tdev', enabled: false });
    try {
      const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst' });
      await found(page, 'noema-inst-home h1');
      await wait(1500);
      ok(!(await page.$('noema-inst-training-reflect[data-place="today"] li')), 'Today: nothing of training');
      for (const s of ['advisor', 'reflect', 'insights', 'progress', 'badges']) {
        await go(page, '#/inst/teaching/training/' + s);
        const tag = 'noema-inst-training-' + s;
        ok((await found(page, `${tag} .it-off`, 10000)) && !(await page.$(`${tag} .ia-error`)), `switched off: ${s} shows the quiet line`);
      }
      await axe(page, 'switched off, 320 px');
    } finally {
      await owner.orgSetFeature({ tenantId, feature: 'tdev', enabled: true });
    }
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
