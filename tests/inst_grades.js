/* Gate of UI-2's grades area (docs/adr/045, 046, 048, 051, 054): its screens in a real browser over noema-api in memory
   (tests/inst_harness.js: the demo school of src/composition/inst-fake.ts).
     1 · a teacher at 320 px: the dashboard (tiles), a tile's number opens its source (the class's gradebook, as cards),
         recording a grade lands on the learner's grades, a correction, the setup, a locked period, outcomes, the board
         and content quality — each with nothing scrolling sideways and axe finding no serious or critical violation;
     2 · a learner and a guardian at 320 px: their own and their ward's tiles, the learner's grades, no teacher's action;
     3 · the owner at desktop width: the whole institution's tiles, the gradebook as a table;
     4 · the area's words in en, el, ru, de, fr: the nav entries, the titles and the tiles translated (no key, not the English);
     5 · the gradebook's early warnings (phase 4, docs/adr/091; the demo of src/composition/inst-reports-seed.ts): the
         column with a suggestion for the learner who missed three lessons, its reasons and the review, at 320 px as cards;
         never shown to the learner or the guardian.
   Usage: node tests/inst_grades.js [prepared-repo-dir]   SHOTS=<dir>: screenshots */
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
  await wait(1200); // the page's entry (a short fade) is over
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
// phase-4 review S3-10: the page and every control of the screen fit, and the open section is lit (tests/inst_harness.js fits)
const noSideways = page => require('./inst_harness').fits(page);
const shot = async (page, name) => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await require('./inst_harness').shot(page, path.join(SHOTS, name + '.png'));
  }
};
const go = (page, hash) =>
  page.evaluate(h => {
    location.hash = h;
  }, hash);
/** a screen is drawn: its selector shows and nothing loads any more */
const ready = (page, sel) =>
  page
    .waitForSelector(sel, { timeout: 15000 })
    .then(() => page.waitForFunction(() => !document.querySelector('main .ia-loading'), null, { timeout: 15000 }))
    .then(
      () => true,
      () => false,
    );
async function check(page, what, sel, name) {
  ok(await ready(page, sel), `${what}: drawn`);
  ok(await noSideways(page), `${what}: nothing scrolls sideways`);
  await axe(page, what);
  await shot(page, name);
}

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const P = demo.people,
    cls = demo.classId,
    ana = P.learners[0],
    ben = P.learners[1];
  const browser = await chromium.launch();

  console.log('— 1 · a teacher at 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst/grades' });
    await check(page, 'the dashboard', `.gr-teaching [data-class="${cls}"] [data-key="learners"] a.gr-num`, 'grades-dash-320');
    // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
    {
      const kb = await require('./inst_harness').keyboardHere(page);
      ok(!kb.length, 'the dashboard: by keyboard, Tab, Enter, Escape' + (kb.length ? ' — ' + kb.join('; ') : ''));
    }
    await page.click(`.gr-teaching [data-class="${cls}"] [data-key="learners"] a.gr-num`);
    await check(page, 'the gradebook from a tile', 'noema-inst-grades-book tbody tr', 'grades-book-320');
    ok(
      await page.$eval('noema-inst-grades-book thead', el => getComputedStyle(el).display === 'none'),
      'the table becomes cards at 320 px',
    );
    await go(page, `#/inst/grades/class/${cls}/record?learnerId=${ben}`);
    await check(page, 'record a grade', 'noema-inst-grades-record form', 'grades-record-320');
    await page.selectOption('#gr-category', 'homework');
    await page.fill('#gr-value', '15');
    await page.click('noema-inst-grades-record button[type=submit]');
    ok(
      await page
        .waitForFunction(h => location.hash === h, `#/inst/grades/class/${cls}/learner/${ben}`, { timeout: 10000 })
        .then(
          () => true,
          () => false,
        ),
      'saving opens the learner’s grades',
    );
    await check(page, 'a learner’s grades', 'noema-inst-grades-learner .gr-final', 'grades-learner-320');
    const fix = await page.$eval('noema-inst-grades-learner a[href*="replaces="]', a => a.getAttribute('href')).catch(() => null);
    ok(!!fix, 'each grade offers a correction');
    if (fix) {
      await go(page, fix);
      await ready(page, 'noema-inst-grades-record form .ia-btn');
      await page.fill('#gr-value', '16');
      await page.click('noema-inst-grades-record button[type=submit]');
      ok(
        await page.waitForSelector('noema-inst-grades-record .gr-err', { timeout: 10000 }).then(
          () => true,
          () => false,
        ),
        'a correction without a reason is refused in the area’s words',
      );
      await page.selectOption('#gr-reason', 'mistake');
      await page.click('noema-inst-grades-record button[type=submit]');
      ok(
        await page.waitForSelector('noema-inst-grades-learner .gr-final', { timeout: 10000 }).then(
          () => true,
          () => false,
        ),
        'with a reason it is saved',
      );
    }
    await go(page, `#/inst/grades/class/${cls}/setup`);
    await check(page, 'the setup', 'noema-inst-grades-setup .gr-cat', 'grades-setup-320');
    await go(page, `#/inst/grades/class/${cls}/lock`);
    await check(page, 'lock a period', 'noema-inst-grades-lock form', 'grades-lock-320');
    await go(page, `#/inst/grades/class/${cls}/outcomes`);
    await check(page, 'outcomes', 'noema-inst-grades-outcomes [data-learner]', 'grades-outcomes-320');
    await go(page, '#/inst/grades/board');
    await check(page, 'the board', `noema-inst-grades-board [data-class="${cls}"]`, 'grades-board-320');
    await go(page, '#/inst/grades/quality');
    await check(page, 'content quality', 'noema-inst-grades-quality .ia-item', 'grades-quality-320');
    await ctx.close();
  }

  console.log('— 2 · a learner and a guardian at 320 px');
  for (const [who, person, sel] of [
    ['the learner', ana, '.gr-own [data-key="final"]'],
    ['the guardian', P.guardian, `.gr-ward[data-learner="${ana}"] [data-key="final"]`],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person, hash: '#/inst/grades' });
    await check(page, `${who}’s dashboard`, sel, `grades-dash-${who === 'the learner' ? 'learner' : 'guardian'}-320`);
    ok(!(await page.$('.gr-teaching')) && !(await page.$('a[href="#/inst/grades/quality"]')), `${who} sees no teacher’s part`);
    await go(page, `#/inst/grades/class/${cls}/learner/${ana}`);
    await check(page, `${who}: the learner’s grades`, 'noema-inst-grades-learner .gr-final', `grades-learner-${person}-320`);
    ok(!(await page.$('noema-inst-grades-learner a[href*="replaces="]')), `${who} corrects nothing`);
    await ctx.close();
  }

  console.log('— 3 · the owner at desktop width');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.owner, hash: '#/inst/grades' });
    await check(page, 'the owner’s dashboard', '.gr-tenant [data-key="classes"]', 'grades-dash-owner');
    await go(page, `#/inst/grades/class/${cls}`);
    await check(page, 'the gradebook at desktop width', 'noema-inst-grades-book tbody tr', 'grades-book-desktop');
    ok(await page.$eval('noema-inst-grades-book thead', el => getComputedStyle(el).display !== 'none'), 'a table with its header');
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst/grades', lang });
    await ready(page, '.gr-teaching .gr-tile');
    const words = await page.evaluate(() => [
      ...[...document.querySelectorAll('noema-inst-area nav a[data-screen^="grades."]')].map(a => a.textContent.trim()),
      document.querySelector('noema-inst-grades-dashboard h1')?.textContent.trim() ?? '',
      ...[...document.querySelectorAll('noema-inst-grades-dashboard h2')].map(h => h.textContent.trim()),
      ...[...document.querySelectorAll('.gr-teaching .gr-tile .gr-tile-head .ia-muted')]
        .map(s => s.textContent.trim())
        .filter(w => !/:/.test(w)),
    ]);
    const keyLike = words.filter(w => !w || /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z_]+)+$/.test(w));
    if (lang === 'en') english = words;
    const same = lang === 'en' ? [] : words.filter((w, i) => w === english[i] && !/^\d/.test(w));
    ok(
      words.length > 6 && !keyLike.length && !same.length,
      `${lang}: the area’s words are translated (${words.slice(0, 8).join(' · ')}…)${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
    );
    await ctx.close();
  }

  console.log('— 5 · the gradebook’s early warnings');
  {
    const { pathToFileURL } = require('url');
    const m = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'composition', 'inst-fake.ts')).href);
    const r = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'composition', 'inst-reports-seed.ts')).href);
    const wfake = m.fakeInstitutions();
    const w = await r.seedReportsDemo(wfake);
    const wcls = w.classId,
      first = w.people.learners[0];
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake: wfake, person: w.people.teacher, hash: `#/inst/grades/class/${wcls}` });
    await check(page, 'the gradebook with its warnings column', 'noema-inst-grades-book button.gr-wpill', 'grades-warnings-320');
    const flagged = await page.$$eval(
      'noema-inst-grades-book tbody tr',
      rows => rows.filter(r => r.querySelector('button.gr-wpill')).length,
    );
    ok(flagged === 1, `one learner is flagged (${flagged})`);
    await page.click('noema-inst-grades-book button.gr-wpill');
    ok(
      await page.waitForSelector('#gr-wpanel .gr-reasons li', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'the suggestion opens with its reasons',
    );
    ok(await page.$eval('#gr-wpanel', el => /3/.test(el.textContent)), 'the reasons say what was measured (three absences)');
    await axe(page, 'the warning’s panel');
    ok(await noSideways(page), 'the panel fits 320 px');
    await page.click('#gr-wpanel [data-decide="seen"]');
    ok(
      await page
        .waitForFunction(() => !document.querySelector('#gr-wpanel'), null, { timeout: 10000 })
        .then(
          () => true,
          () => false,
        ),
      'marked as seen: the panel closes',
    );
    const after = (
      await wfake.client(w.people.teacher).agentsListWarnings({ tenantId: w.school.id, classId: wcls })
    ).classes[0].learners.find(l => l.learnerId === first);
    ok(after?.warning?.status === 'reviewed', 'the server keeps the review');
    await ctx.close();
    for (const [who, person] of [
      ['the learner', first],
      ['the guardian', w.people.guardian],
    ]) {
      const c2 = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
      const p2 = await openInst(c2, url, { fake: wfake, person, hash: `#/inst/grades/class/${wcls}/learner/${first}` });
      await ready(p2, 'noema-inst-grades-learner .gr-final');
      ok(
        !(await p2.$('.gr-wpill, #gr-wpanel')) && !(await p2.$('noema-inst-area a[data-screen="grades.warnings"]')),
        `${who} sees no early warning`,
      );
      await c2.close();
    }
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
