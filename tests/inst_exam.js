/* Gate of phase 4's exams area (UI-4; docs/adr/087 exams, 089 marking, 090 the diagnosis after the score is final): its
   screens in a real browser over noema-api in memory (tests/inst_harness.js: the demo school of src/composition/inst-fake.ts
   with the exams of src/composition/inst-exam-seed.ts).
     1 · the staff's screens, each of their views, at 320, 390 and 1280 px: drawn, no error state, nothing scrolling
         sideways; axe finds no serious or critical violation (at 320 and 1280);
     2 · the learner's and the guardian's screens (Work, Grades), each view of the diagnosis, at the same widths;
     3 · the main actions against the server: a new exam, an item for a gap of the blueprint, variants made, a pending
         accommodation applied, a criterion of the practical sheet, a blind mark, a disagreement settled, an appeal taken
         up and decided, a flag of item analysis accepted, a diagnosis approved, an appeal filed by the learner;
     4 · the area's words in en, el, ru, de, fr: the nav entry and the screens' titles translated (no key, not the English).
   Usage: node tests/inst_exam.js [prepared-repo-dir]   SHOTS=<dir>: screenshots of each screen's default view, phone
   (390 × 844) and computer (1280 × 800) */
const path = require('path'),
  fs = require('fs');
const { pathToFileURL } = require('url');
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
  await wait(600);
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
/** a screen is drawn: its selector shows, nothing loads any more and no error state replaced it */
const ready = (page, sel) =>
  page
    .waitForSelector(sel, { timeout: 15000 })
    .then(() => page.waitForFunction(() => !document.querySelector('main .ia-loading'), null, { timeout: 15000 }))
    .then(
      () => page.evaluate(() => !document.querySelector('main .ia-error')),
      () => false,
    );
const until = (page, fn, arg) =>
  page.waitForFunction(fn, arg, { timeout: 10000 }).then(
    () => true,
    () => false,
  );
const noErr = page => page.evaluate(() => !document.querySelector('main .ia-err, main .ia-error'));

const WIDTHS = [
  { w: 320, h: 720, name: '320', axe: true },
  { w: 390, h: 844, name: 'phone', shots: true },
  { w: 1280, h: 800, name: 'computer', axe: true, shots: true },
];

/** visits each page at each width; pages: [what, hash, selector, shot name or ''] */
async function visit(browser, url, fake, person, pages) {
  for (const W of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: W.w, height: W.h }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person, hash: pages[0][1] });
    for (const [what, hash, sel, name] of pages) {
      await go(page, hash);
      const drawn = await ready(page, sel);
      ok(drawn, `${what} at ${W.w} px: drawn`);
      ok(await noSideways(page), `${what} at ${W.w} px: nothing scrolls sideways`);
      if (W.axe) await axe(page, `${what} at ${W.w} px`);
      if (W.shots && name) await shot(page, `${name}-${W.name}`);
      // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
      if (W.axe) {
        const kb = await require('./inst_harness').keyboardHere(page);
        ok(!kb.length, `${what} at ${W.w} px: by keyboard, Tab, Enter, Escape` + (kb.length ? ' — ' + kb.join('; ') : ''));
      }
    }
    await ctx.close();
  }
}

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo: base } = await instFake();
  const { seedExamDemo } = await import(pathToFileURL(path.join(ROOT, 'src/composition/inst-exam-seed.ts')).href);
  const demo = await seedExamDemo(fake, base);
  const P = demo.people,
    X = demo.exams,
    A = demo.appeals,
    ana = P.learners[0],
    ben = P.learners[1];
  const at = (p, q = '') => `#/inst/exams${p ? '/' + p : ''}${q ? '?view=' + q : ''}`;
  const tag = s => 'noema-inst-exam-' + s;
  const view = (s, v) => `${tag(s)} .ex-views button[data-view="${v}"][aria-pressed="true"]`;
  const browser = await chromium.launch();

  console.log('— 1 · the staff’s screens and their views');
  await visit(browser, url, fake, P.teacher, [
    ['the exams of the term', at(''), `${tag('list')} li[data-exam]`, 'exam-list'],
    ['the exams by day', at('', 'days'), `${tag('list')} li[data-day]`, ''],
    ['an exam', at(X.midterm), `${tag('exam')} a[data-page]`, 'exam-exam'],
    ['the blueprint and the bank', at(`${X.midterm}/blueprint`), `${tag('blueprint')} .ex-gap`, 'exam-blueprint'],
    ['variants side by side', at(`${X.midterm}/variants`), view('variants', 'pair'), 'exam-variants'],
    ['variants: the proof', at(`${X.midterm}/variants`, 'proof'), `${view('variants', 'proof')}`, ''],
    ['variants: a learner’s paper', at(`${X.midterm}/variants`, 'preview'), `${view('variants', 'preview')}`, ''],
    ['accommodations by learner', at(`${X.midterm}/accommodations`), `${tag('accom')} .ex-apply`, 'exam-accom'],
    ['accommodations by kind', at(`${X.midterm}/accommodations`, 'kinds'), view('accom', 'kinds'), ''],
    ['accommodations: as the learner sees them', at(`${X.midterm}/accommodations`, 'learner'), view('accom', 'learner'), ''],
    ['the practical sheet: rubric table', at(`${X.practical}/sheet`), `${tag('sheet')} .ex-cell`, 'exam-sheet'],
    ['the practical sheet: one at a time', at(`${X.practical}/sheet`, 'one'), view('sheet', 'one'), ''],
    ['blind marking: by question', at(`${X.marking}/marking`), `${tag('marking')} .ex-script`, 'exam-marking'],
    ['blind marking: disagreements', at(`${X.marking}/marking`, 'reconcile'), `${tag('marking')} .ex-dispute`, ''],
    ['blind marking: lock and release', at(`${X.quiz}/marking`, 'lock'), `${tag('marking')} .ex-steps`, ''],
    ['appeals', at('appeals'), `${tag('appeals')} li[data-appeal]`, 'exam-appeals'],
    ['an appeal', at(`appeals/${A.submitted}`), `${tag('appeal')} .ex-review`, 'exam-appeal'],
    ['an appeal’s history', at(`appeals/${A.decided}`, 'history'), `${tag('appeal')} .ex-timeline li[data-step="decided"]`, ''],
    ['item analysis: table', at(`${X.quiz}/analysis`), `${view('analysis', 'table')}`, 'exam-analysis'],
    ['item analysis: cards', at(`${X.quiz}/analysis`, 'cards'), `${tag('analysis')} .ex-flagged`, ''],
    ['item analysis: choices', at(`${X.quiz}/analysis`, 'choices'), `${tag('analysis')} .ex-bar`, ''],
    ['the diagnosis: report', at(`${X.quiz}/diagnosis`), view('diagnosis', 'report'), 'exam-diagnosis'],
    ['the diagnosis: a talk', at(`${X.quiz}/diagnosis`, 'talk'), `${tag('diagnosis')} .ex-talk-next`, ''],
    ['the diagnosis: progress', at(`${X.quiz}/diagnosis`, 'progress'), `${tag('diagnosis')} li[data-outcome]`, ''],
  ]);

  console.log('— 2 · the learner’s and the guardian’s screens');
  await visit(browser, url, fake, ana, [
    ['the learner’s exams', at('mine'), `${tag('mine')} li[data-exam]`, 'exam-mine'],
    ['the learner’s results', at('results'), `${tag('results')} li[data-exam]`, 'exam-results'],
    ['a result with its diagnosis', at(`${X.quiz}/result/${ana}`), view('result', 'report'), 'exam-result'],
    ['a result: the diagnosis as a talk', at(`${X.quiz}/result/${ana}`, 'talk'), view('result', 'talk'), ''],
    ['a result: progress', at(`${X.quiz}/result/${ana}`, 'progress'), view('result', 'progress'), ''],
  ]);
  await visit(browser, url, fake, P.guardian, [
    ['the guardian’s results', at('results'), `${tag('results')} li[data-exam]`, 'exam-results-guardian'],
    ['the ward’s result', at(`${X.quiz}/result/${ana}`), view('result', 'report'), ''],
  ]);
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: ben, hash: at(`${X.quiz}/result/${ben}`) });
    ok(await ready(page, `${tag('result')} .ex-askbtn`), 'a learner without an approved diagnosis sees their result');
    ok(!(await page.$(`${tag('result')} .ex-views`)), '… and no draft of the diagnosis (nothing reaches them unapproved)');
    await go(page, at(''));
    await wait(1500);
    ok(!(await page.$(`${tag('list')} li[data-exam]`)), 'a learner sees no staff list');
    await ctx.close();
  }

  console.log('— 3 · the main actions');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: at('') });
    await ready(page, `${tag('list')} .ex-add`);
    await page.click(`${tag('list')} .ex-add`);
    await page.fill('#ex-title', 'Optics test');
    await page.click(`${tag('list')} button[type=submit]`);
    ok(
      await until(page, () => /^#\/inst\/exams\/[^/?]+$/.test(location.hash) && !!document.querySelector('noema-inst-exam-exam h1')),
      'a new exam opens its page',
    );

    await go(page, at(`${X.midterm}/blueprint`));
    await ready(page, `${tag('blueprint')} .ex-fill`);
    await page.click(`${tag('blueprint')} .ex-fill`);
    await page.fill('#ex-stem', 'Judge which of two designs stops a trolley more safely, and say why.');
    await page.click(`${tag('blueprint')} form button[type=submit]`);
    ok(
      await until(
        page,
        () => !document.querySelector('noema-inst-exam-blueprint .ex-gap') && !document.querySelector('noema-inst-exam-blueprint form'),
      ),
      'an item for the gap closes it',
    );

    await go(page, at(`${X.midterm}/variants`, 'proof'));
    await ready(page, `${tag('variants')} .ex-delivery`);
    await page.click(`${tag('variants')} .ex-delivery button[type=submit]`);
    ok(
      await until(
        page,
        () => !!document.querySelector('noema-inst-exam-variants .ex-tbl tbody tr') && !document.querySelector('main .ia-err'),
      ),
      'variants are made again with their report',
    );

    await go(page, at(`${X.midterm}/accommodations`));
    await ready(page, `${tag('accom')} .ex-apply`);
    await page.click(`${tag('accom')} .ex-apply`);
    ok(await until(page, () => !document.querySelector('noema-inst-exam-accom .ex-apply')), 'the pending accommodation is applied');

    await go(page, at(`${X.practical}/sheet`));
    await ready(page, `${tag('sheet')} .ex-cell[aria-pressed="false"]`);
    const cells = `${tag('sheet')} tbody tr:first-child .ex-cell[aria-pressed="false"]`;
    const cell = await page.$$eval(cells, bs => bs[bs.length - 1]?.getAttribute('data-level') ?? null);
    await (await page.$$(cells)).at(-1)?.click();
    ok(
      await until(
        page,
        lv => !!document.querySelector(`noema-inst-exam-sheet tbody tr:first-child .ex-cell[data-level="${lv}"][aria-pressed="true"]`),
        cell,
      ),
      'a criterion of the sheet is marked',
    );

    await go(page, at(`${X.marking}/marking`));
    await ready(page, `${tag('marking')} .ex-script`);
    // phase-4 review S3-18: the crumb above names the exam (its title), not "Exam"
    const title = await page.$eval(`${tag('marking')} .ex-back`, el => el.textContent.trim()).catch(() => '');
    ok(
      !!title &&
        (await until(
          page,
          t => [...document.querySelectorAll('.ns-crumbs *')].some(c => !c.children.length && c.textContent.trim() === t),
          title,
        )),
      `marking: the crumbs name the exam (“${title}”)`,
    );
    const code = await page.$eval(`${tag('marking')} .ex-script`, el => el.getAttribute('data-code'));
    await page.click(`${tag('marking')} .ex-script .ex-pts:last-child`);
    ok(
      await until(
        page,
        c => !document.querySelector(`noema-inst-exam-marking .ex-script[data-code="${c}"]`) && !document.querySelector('main .ia-err'),
        code,
      ),
      'a blind mark is given and the next script shows',
    );

    await go(page, at(`${X.marking}/marking`, 'reconcile'));
    await ready(page, `${tag('marking')} .ex-dispute`);
    const disputes = await page.$$eval(`${tag('marking')} .ex-dispute`, l => l.length);
    await page.click(`${tag('marking')} .ex-dispute .ex-use`);
    ok(
      await until(page, () => !!document.querySelector('noema-inst-exam-marking .ia-err')),
      'settling without a reason is refused in the area’s words',
    );
    await page.fill('#ex-agree', 'The method is right; one slip.');
    await page.click(`${tag('marking')} .ex-dispute .ex-use`);
    ok(
      await until(page, k => document.querySelectorAll('noema-inst-exam-marking .ex-dispute').length < k, disputes),
      'a disagreement is settled',
    );

    await go(page, at(`${X.quiz}/analysis`, 'cards'));
    await ready(page, `${tag('analysis')} .ex-accept`);
    const flagged = await page.$$eval(`${tag('analysis')} .ex-accept`, l => l.length);
    await page.click(`${tag('analysis')} .ex-accept`);
    ok(
      await until(page, k => document.querySelectorAll('noema-inst-exam-analysis .ex-accept').length < k, flagged),
      'a flag of item analysis is accepted',
    );

    await go(page, at(`${X.quiz}/diagnosis`));
    await ready(page, '#ex-dl');
    await page.selectOption('#ex-dl', ben);
    await ready(page, `${tag('diagnosis')} .ex-approve`);
    await page.click(`${tag('diagnosis')} .ex-approve button[type=submit]`);
    ok(
      await until(page, () => !document.querySelector('noema-inst-exam-diagnosis .ex-approve') && !document.querySelector('main .ia-err')),
      'a diagnosis is approved',
    );
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.owner, hash: at(`appeals/${A.submitted}`) });
    await ready(page, `${tag('appeal')} .ex-review`);
    await page.click(`${tag('appeal')} .ex-review`);
    ok(await until(page, () => !!document.querySelector('noema-inst-exam-appeal .ex-decide')), 'an appeal is taken up for review');
    await page.fill('#ex-reason', 'The unit was missing, not the method.');
    await page.click(`${tag('appeal')} .ex-uphold`);
    ok(
      await until(page, () => !document.querySelector('noema-inst-exam-appeal .ex-decide') && !document.querySelector('main .ia-err')),
      'the appeal is decided',
    );
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: ben, hash: at(`${X.quiz}/result/${ben}`) });
    await ready(page, `${tag('result')} .ex-askbtn`);
    const before = await page.$$eval(`${tag('result')} .ex-mine-appeal`, l => l.length);
    await page.click(`${tag('result')} .ex-askbtn`);
    await page.fill('#ex-why', 'I think my answer to this one was right.');
    await page.click(`${tag('result')} form button[type=submit]`);
    ok(
      await until(page, k => document.querySelectorAll('noema-inst-exam-result .ex-mine-appeal').length > k, before),
      'the learner files an appeal from their result',
    );
    ok(await noErr(page), '… with no error');
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: at(''), lang });
    await ready(page, `${tag('list')} li[data-exam]`);
    const words = [];
    words.push(...(await page.$$eval('noema-inst-area nav a[data-screen^="exam."]', as => as.map(a => a.textContent.trim()))));
    for (const [h, s] of [
      [at(''), 'list'],
      [at(`${X.midterm}/blueprint`), 'blueprint'],
      [at(`${X.marking}/marking`), 'marking'],
      [at(`${X.quiz}/analysis`), 'analysis'],
      [at('appeals'), 'appeals'],
    ]) {
      await go(page, h);
      await ready(page, `${tag(s)} h1`);
      words.push(await page.$eval(`${tag(s)} h1`, e => e.textContent.trim()));
      words.push(...(await page.$$eval(`${tag(s)} .ex-views button`, as => as.map(a => a.textContent.trim()))));
    }
    const keyLike = words.filter(w => !w || /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z_]+)+$/.test(w));
    if (lang === 'en') english = words;
    const same = lang === 'en' ? [] : words.filter((w, i) => w === english[i]);
    ok(
      words.length > 5 && !keyLike.length && !same.length,
      `${lang}: the area’s words are translated (${words.slice(0, 6).join(' · ')}…)${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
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
