/* Gate of phase 4's "Grades & reports" (docs/adr/091, 095, 096, 097; /mnt/project-files/mockups/phase4 CHOICES.md): its
   screens in a real browser over noema-api in memory (tests/inst_harness.js; the demo of
   src/composition/inst-reports-seed.ts on top of the demo school).
     1 · every screen and every toggle view drawn at a phone (390 × 844), at 320 px and at a computer (1280 × 800):
         nothing scrolls sideways, axe finds no serious or critical violation (at 320 px and at the computer);
     2 · the main actions against the memory server: a teacher reviews an early warning in the gradebook, writes and
         approves a progress report, previews and applies a normalisation and undoes it, comments on a learner's piece;
         the learner adds a piece to their portfolio and answers an evaluation anonymously; the owner approves a comment
         of an evaluation and makes an export; the counsellor acknowledges a wellbeing alert;
     3 · the locked rules: early warnings and wellbeing alerts never reach a learner or a guardian (no nav entry, the
         address refused), the wellbeing entry only for the two wellbeing roles, the family reads only a sent report;
     4 · the area's words in en, el, ru, de, fr (the Reports section and its titles translated, no key).
   Usage: node tests/inst_reports.js [prepared-repo-dir]
     SHOTS=<dir>: the phone and computer screenshots of each screen's default view (deviceScaleFactor 1) */
const path = require('path'),
  fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { openInst, wait, probe, sectionOf, shot, keyboardPath } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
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
  await wait(900); // the page's entry (a short fade) is over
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
const go = (page, hash) =>
  page.evaluate(h => {
    location.hash = h;
  }, hash);
const ready = (page, sel) =>
  page
    .waitForSelector(sel, { timeout: 15000 })
    .then(() => page.waitForFunction(() => !document.querySelector('main .ia-loading'), null, { timeout: 15000 }))
    .then(
      () => true,
      () => false,
    );
const shown = (page, sel, ms = 10000) =>
  page.waitForSelector(sel, { timeout: ms }).then(
    () => true,
    () => false,
  );
const toastOr = (page, sel) => shown(page, sel);

const SIZES = [
  { key: 'phone', viewport: { width: 390, height: 844 }, axe: false, shot: 'phone' },
  { key: '320', viewport: { width: 320, height: 720 }, axe: true },
  { key: 'computer', viewport: { width: 1280, height: 800 }, axe: true, shot: 'computer' },
];

(async () => {
  const url = await appUrl(ROOT);
  const m = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const s = await import(pathToFileURL(path.join(SRC, 'composition/inst-reports-seed.ts')).href);
  const fake = m.fakeInstitutions();
  const demo = await s.seedReportsDemo(fake);
  const P = demo.people,
    X = demo.extra,
    cls = demo.classId,
    ana = P.learners[0];
  const browser = await chromium.launch();

  /* every screen and toggle view: [person, hash, selector, name, default view?] */
  const SCREENS = [
    [P.teacher, `#/inst/grades/class/${cls}`, 'noema-inst-grades-book button.gr-wpill', 'gradebook-warnings', true],
    [P.teacher, '#/inst/grades/warnings', `noema-inst-grades-warnings a[href*="${cls}"]`, 'warnings-digest', true],
    [P.teacher, `#/inst/grades/class/${cls}/reports`, 'noema-inst-grades-reports .gr-rlist [data-learner]', 'reports-list', true],
    [P.teacher, `#/inst/grades/class/${cls}/reports?view=one`, 'noema-inst-grades-reports .gr-one [data-act="next"]', 'reports-one', false],
    [
      P.teacher,
      `#/inst/grades/class/${cls}/reports?view=family`,
      'noema-inst-grades-reports .gr-preview .gr-family',
      'reports-family',
      false,
    ],
    [P.guardian, `#/inst/grades/report/${demo.sentReportId}`, 'noema-inst-grades-report .gr-family', 'report-family-view', true],
    [P.teacher, `#/inst/grades/class/${cls}/normalise`, 'noema-inst-grades-normalise #gr-nm', 'normalise', true],
    [P.teacher, `#/inst/grades/portfolio/${ana}`, 'noema-inst-grades-portfolio [data-piece]', 'portfolio-staff', true],
    [P.teacher, `#/inst/grades/portfolio/${ana}?view=goals`, 'noema-inst-grades-portfolio .gr-portfolio', 'portfolio-goals', false],
    [ana, '#/inst/grades/portfolio', 'noema-inst-grades-myportfolio [data-act="add"]', 'portfolio-learner', true],
    [P.guardian, `#/inst/grades/portfolio/${ana}`, 'noema-inst-grades-portfolio [data-piece]', 'portfolio-family', true],
    [
      P.owner,
      '#/inst/reports',
      'noema-inst-reports-school [role="tabpanel"] table, noema-inst-reports-school [role="tabpanel"] .ia-muted',
      'school-reports',
      true,
    ],
    ...['results', 'homework', 'exams', 'workload', 'programme_learning'].map(t => [
      P.owner,
      `#/inst/reports?tab=${t}`,
      'noema-inst-reports-school [role="tabpanel"]',
      `school-reports-${t}`,
      false,
    ]),
    [P.teacher, '#/inst/reports?tab=workload', 'noema-inst-reports-school [role="tabpanel"]', 'school-reports-workload-teacher', false],
    [P.owner, '#/inst/reports/learning', 'noema-inst-reports-learning table', 'learning', true],
    [P.owner, '#/inst/reports/learning?view=heatmap', 'noema-inst-reports-learning .p4-heat', 'learning-heatmap', false],
    [P.owner, '#/inst/reports/learning?view=trend', 'noema-inst-reports-learning #rp-oc', 'learning-trend', false],
    // S3-04: the owner's B and C — misconceptions that persist and the policies tab (the seed tags two codes, publishes a policy)
    [
      P.owner,
      '#/inst/reports/learning?view=misconceptions',
      'noema-inst-reports-learning .rp-mis-item[data-code="bigger_denominator_bigger"] a[href*="course/library?misconception=bigger_denominator_bigger"]',
      'learning-misconceptions',
      true,
    ],
    [
      P.owner,
      '#/inst/reports/learning?view=policies',
      'noema-inst-reports-learning .rp-pol-item[data-policy="retrieval-starters@1.0.0"] .ia-pill',
      'learning-policies',
      true,
    ],
    [P.owner, '#/inst/reports/evaluations', `noema-inst-reports-evaluations a[href*="${demo.closedEvaluationId}"]`, 'evaluations', true],
    [
      P.owner,
      `#/inst/reports/evaluations/${demo.closedEvaluationId}`,
      'noema-inst-reports-evaluation .rp-eval',
      'evaluation-results',
      true,
    ],
    [
      P.owner,
      `#/inst/reports/evaluations/${demo.closedEvaluationId}?view=comments`,
      'noema-inst-reports-evaluation .rp-eval',
      'evaluation-comments',
      false,
    ],
    [
      P.owner,
      `#/inst/reports/evaluations/${demo.closedEvaluationId}?view=learner`,
      'noema-inst-reports-evaluation .p4-rate',
      'evaluation-learner',
      false,
    ],
    [P.owner, '#/inst/reports/evaluations/review', 'noema-inst-reports-moderation [data-act="approve"]', 'evaluation-moderation', true],
    [
      ana,
      '#/inst/reports/evaluate',
      `noema-inst-reports-answer [data-evaluation="${demo.openEvaluationId}"]`,
      'evaluation-answer-list',
      true,
    ],
    [ana, `#/inst/reports/evaluate/${demo.openEvaluationId}`, 'noema-inst-reports-answer form .p4-rate', 'evaluation-answer-form', true],
    [P.owner, '#/inst/reports/exports', 'noema-inst-reports-exports .rp-lrs', 'exports', true],
    [
      P.owner,
      '#/inst/reports/exports?view=list',
      'noema-inst-reports-exports .rp-xlist, noema-inst-reports-exports .rp-exports p.ia-muted',
      'exports-list',
      false,
    ],
    [P.owner, '#/inst/reports/exports?view=lrs', 'noema-inst-reports-exports #rp-le', 'exports-lrs', false],
    [X.counsellor, '#/inst/wellbeing', `noema-inst-reports-wellbeing [data-alert="${demo.alertId}"]`, 'wellbeing', true],
    [
      X.counsellor,
      `#/inst/wellbeing/alert/${demo.alertId}`,
      `noema-inst-reports-alert [data-alert="${demo.alertId}"]`,
      'wellbeing-alert',
      true,
    ],
  ];

  console.log('— 1 · every screen and view at a phone, at 320 px and at a computer');
  for (const size of SIZES) {
    const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: 1 });
    // one page open at a time (the screens grouped by person, in their first order): the suite stays light
    const people = [...new Set(SCREENS.map(x => x[0]))];
    let page = null,
      who = null;
    for (const [person, hash, sel, name, main] of people.flatMap(p => SCREENS.filter(x => x[0] === p))) {
      if (person !== who) {
        if (page) await page.close();
        page = await openInst(ctx, url, { fake, person, hash });
        who = person;
      } else await go(page, hash);
      const what = `${name} (${size.key})`;
      const drawn = await ready(page, sel);
      ok(drawn, `${what}: drawn`);
      if (!drawn) continue;
      if (size.key === '320' || size.key === 'phone') ok(await noSideways(page), `${what}: nothing scrolls sideways`);
      // phase-4 review S3-10: its own section lit, no control cut off, no word broken that fits
      const bad = await probe(page, { section: await sectionOf(fake, person, demo.school.id, hash) });
      ok(!bad.length, `${what}: its section lit, nothing cut or broken${bad.length ? ' — ' + bad.join('; ') : ''}`);
      if (size.axe) await axe(page, what);
      if (SHOTS && size.shot && main) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await shot(page, path.join(SHOTS, `${name}-${size.shot}.png`));
      }
    }
    await ctx.close();
  }

  console.log('— 2 · the main actions');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: `#/inst/grades/class/${cls}` });
    await ready(page, 'noema-inst-grades-book button.gr-wpill');
    ok((await page.$$('noema-inst-grades-book button.gr-wpill')).length === 1, 'the gradebook flags one learner (three absences)');
    await page.click('noema-inst-grades-book button.gr-wpill');
    ok(await shown(page, '#gr-wpanel #gr-wact'), 'the warning opens with its reasons and the actions');
    await page.click('#gr-wpanel [data-decide="act"]');
    ok(
      await shown(page, '#gr-wpanel .gr-err, #gr-wpanel [role="alert"]', 5000),
      'acting without saying what is refused in the area’s words',
    );
    await page.selectOption('#gr-wact', { index: 1 });
    await page.fill('#gr-wnote', 'Talk on Tuesday');
    await page.click('#gr-wpanel [data-decide="act"]');
    ok(
      await page
        .waitForFunction(
          () => !document.querySelector('#gr-wpanel') && !!document.querySelector('noema-inst-grades-book button.gr-wpill'),
          null,
          { timeout: 10000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'the review is saved; the warning reads as reviewed',
    );

    // a progress report: write the comment, approve it
    await go(page, `#/inst/grades/class/${cls}/reports`);
    const ben = P.learners[1];
    await ready(page, `noema-inst-grades-reports [data-learner="${ben}"] .gr-linkish`);
    await page.click(`noema-inst-grades-reports [data-learner="${ben}"] .gr-linkish`);
    await shown(page, `noema-inst-grades-reports [data-learner="${ben}"] textarea`);
    await page.fill(`noema-inst-grades-reports [data-learner="${ben}"] textarea`, 'Ben has grown in confidence this term.');
    await page.click(`noema-inst-grades-reports [data-learner="${ben}"] [data-act="approve"]`);
    ok(
      await page
        .waitForFunction(
          b =>
            !document.querySelector(`noema-inst-grades-reports [data-learner="${b}"] [data-act="approve"]`) &&
            !!document.querySelector(`noema-inst-grades-reports [data-learner="${b}"]`),
          ben,
          { timeout: 10000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'a report written and approved in place',
    );
    const repState = (await fake.client(P.teacher).gradeListReports({ tenantId: demo.school.id, classId: cls })).reports.find(
      r => r.learnerId === ben,
    );
    ok(repState?.status === 'approved', `the server keeps it approved (${repState?.status})`);

    // normalisation: preview, apply, undo
    await go(page, `#/inst/grades/class/${cls}/normalise`);
    await ready(page, 'noema-inst-grades-normalise #gr-nm');
    await page.selectOption('#gr-ncat', 'tests').catch(() => {});
    await page.selectOption('#gr-nm', 'curve_add');
    // the span around the fake server's day (the browser's clock is the real one)
    const fakeDay = t => new Date(t).toISOString().slice(0, 10);
    await page.fill('#gr-nf', fakeDay(fake.now() - 30 * 86400000));
    await page.fill('#gr-nt', fakeDay(fake.now()));
    await page.click('noema-inst-grades-normalise [data-act="preview"]');
    ok(await shown(page, 'noema-inst-grades-normalise table tbody tr'), 'the preview shows raw and adjusted side by side');
    await page.click('noema-inst-grades-normalise [data-act="apply"]');
    ok(await shown(page, 'noema-inst-grades-normalise [data-act="undo"]'), 'applied: it is in the history with Undo');
    await page.click('noema-inst-grades-normalise [data-act="undo"]');
    await shown(page, 'noema-inst-grades-normalise [data-act="revert"]');
    const reason = await page.$('noema-inst-grades-normalise textarea, noema-inst-grades-normalise input[name="reason"]');
    if (reason) await reason.fill('Applied to the wrong tests');
    await page.click('noema-inst-grades-normalise [data-act="revert"]');
    ok(
      await page
        .waitForFunction(() => !document.querySelector('noema-inst-grades-normalise [data-act="undo"]'), null, { timeout: 10000 })
        .then(
          () => true,
          () => false,
        ),
      'undone: the raw grades are back',
    );

    // a comment on the learner's piece
    await go(page, `#/inst/grades/portfolio/${ana}`);
    await ready(page, 'noema-inst-grades-portfolio form.gr-cform textarea');
    const said = (await page.$$('noema-inst-grades-portfolio .gr-pcomment')).length;
    await page.fill('noema-inst-grades-portfolio form.gr-cform textarea', 'Good use of pictures.');
    await page.click('noema-inst-grades-portfolio form.gr-cform button[type="submit"]');
    ok(
      await page
        .waitForFunction(k => document.querySelectorAll('noema-inst-grades-portfolio .gr-pcomment').length === k + 1, said, {
          timeout: 10000,
        })
        .then(
          () => true,
          () => false,
        ),
      'the teacher comments on a piece',
    );
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: ana, hash: '#/inst/grades/portfolio' });
    await ready(page, 'noema-inst-grades-myportfolio [data-act="add"]');
    const before = (await page.$$('noema-inst-grades-myportfolio [data-piece]')).length;
    await page.click('noema-inst-grades-myportfolio [data-act="add"]');
    await shown(page, '#pf-title');
    await page.fill('#pf-title', 'Angles in my room');
    await page.click('noema-inst-grades-myportfolio form button[type="submit"]');
    ok(
      await page
        .waitForFunction(b => document.querySelectorAll('noema-inst-grades-myportfolio [data-piece]').length === b + 1, before, {
          timeout: 10000,
        })
        .then(
          () => true,
          () => false,
        ),
      'the learner adds a piece to their portfolio',
    );
    // the evaluation, anonymously
    await go(page, `#/inst/reports/evaluate/${demo.openEvaluationId}`);
    await ready(page, 'noema-inst-reports-answer form .p4-rate');
    await page.check('noema-inst-reports-answer input[name="q1"][value="4"]', { force: true });
    await page.check('noema-inst-reports-answer input[name="q2"][value="1"]', { force: true });
    await page.click('noema-inst-reports-answer button[type="submit"]');
    ok(await shown(page, `noema-inst-reports-answer .p4-ok`), 'the learner sends their answers: thanks, and the list');
    // no early warning or wellbeing alert reaches them
    const navs = await page.$$eval('noema-inst-area nav a[data-screen]', as => as.map(a => a.getAttribute('data-screen')));
    ok(!navs.some(x => /warnings|wellbeing/.test(x)), 'a learner has no early warnings and no wellbeing in the nav');
    await go(page, '#/inst/wellbeing');
    ok(!(await shown(page, 'noema-inst-reports-wellbeing [data-alert]', 4000)), 'the wellbeing address shows a learner nothing');
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.owner, hash: '#/inst/reports/evaluations/review' });
    await ready(page, 'noema-inst-reports-moderation [data-act="approve"]');
    const before = (await page.$$('noema-inst-reports-moderation [data-act="approve"]')).length;
    await page.click('noema-inst-reports-moderation [data-act="approve"]');
    ok(
      await page
        .waitForFunction(b => document.querySelectorAll('noema-inst-reports-moderation [data-act="approve"]').length === b - 1, before, {
          timeout: 10000,
        })
        .then(
          () => true,
          () => false,
        ),
      'the owner approves a comment: it reaches the teacher',
    );
    const navs = await page.$$eval('noema-inst-area nav a[data-screen]', as => as.map(a => a.getAttribute('data-screen')));
    ok(!navs.includes('reports.wellbeing'), 'the owner, no wellbeing role, has no wellbeing entry');
    // phase-4 review round 2 S3-R2-12: by its address the page says it is not for their role, with the way back, no Try again
    await go(page, '#/inst/wellbeing');
    ok(
      (await shown(page, 'noema-inst-reports-wellbeing .ia-refused a[href="#/inst"]')) &&
        !(await page.$('noema-inst-reports-wellbeing .ia-error button')),
      'the wellbeing address tells the owner it is not for their role, with a way back and no Try again',
    );
    // an export
    await go(page, '#/inst/reports/exports');
    await ready(page, 'noema-inst-reports-exports #rp-xw');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
      page.click('noema-inst-reports-exports [data-act="export"]'),
    ]);
    ok(!!download, `an export is made and downloaded (${download?.suggestedFilename() ?? 'none'})`);
    await go(page, '#/inst/reports/exports?view=list');
    ok(await shown(page, 'noema-inst-reports-exports .rp-xlist [data-export]'), 'and listed among the past exports');
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: X.counsellor, hash: '#/inst/wellbeing' });
    await ready(page, `noema-inst-reports-wellbeing [data-alert="${demo.alertId}"]`);
    const navs = await page.$$eval('noema-inst-area a[data-screen]', as => as.map(a => a.getAttribute('data-screen')));
    ok(navs.includes('reports.wellbeing'), 'the counsellor has the wellbeing entry');
    await go(page, '#/inst/teaching/catalog');
    ok(
      await shown(page, 'noema-inst-area nav.ia-sub a[href*="course/library"]'),
      'staff who do not teach reach the school library: a sub-tab of Teaching (S3-21)',
    );
    await go(page, '#/inst/wellbeing');
    await ready(page, `noema-inst-reports-wellbeing [data-alert="${demo.alertId}"]`);
    // S3-10: a keyboard path of the area — Tab into the screen, the card's ⋮ opened with Enter, Escape gives the focus back
    const kb = await keyboardPath(page, {
      opener: `noema-inst-reports-wellbeing [data-alert="${demo.alertId}"] .wb-more > button`,
      overlay: `noema-inst-reports-wellbeing [data-alert="${demo.alertId}"] .wb-more .ia-menu-list`,
    });
    ok(!kb.length, `a keyboard path through the wellbeing cards${kb.length ? ' — ' + kb.join('; ') : ''}`);
    // S3-05, S3-09: one primary action on the card, the rest in ⋮, the note box on demand, no "hand to the counsellor"
    const card = `noema-inst-reports-wellbeing [data-alert="${demo.alertId}"]`;
    const look = await page.$eval(card, li => ({
      buttons: [...li.querySelectorAll('.ia-actions > button')].map(b => b.getAttribute('data-act')),
      menu: [...li.querySelectorAll('.wb-more .ia-menu-list button')].map(b => b.className),
      boxes: li.querySelectorAll('textarea').length,
    }));
    ok(
      look.buttons.join() === 'acknowledge' && look.boxes === 0,
      `a new alert's card: Acknowledge alone, no note box (${look.buttons.join()}, ${look.boxes})`,
    );
    ok(
      look.menu.includes('wb-dismiss') && !look.menu.includes('wb-escalate') && look.menu.length === 2,
      `⋮ holds Add a note and Dismiss, never "hand to the counsellor" for the counsellor (${look.menu.join()})`,
    );
    await page.click(`${card} .wb-more > button`);
    await page.click(`${card} .wb-more .ia-menu-list button:not(.wb-dismiss)`);
    ok(await shown(page, `${card} textarea`), 'Add a note opens the note box');
    ok(await page.evaluate(c => document.activeElement === document.querySelector(`${c} textarea`), card), 'the note box takes the focus');
    await page.click(`${card} [data-act="cancel"]`);
    ok(
      await page
        .waitForFunction(c => !document.querySelector(`${c} textarea`) && !!document.querySelector(`${c} [data-act="acknowledge"]`), card, {
          timeout: 5000,
        })
        .then(
          () => true,
          () => false,
        ),
      'Cancel folds it away again',
    );
    await page.click(`${card} [data-act="acknowledge"]`);
    ok(
      await page
        .waitForFunction(
          id => document.querySelector(`noema-inst-reports-wellbeing [data-alert="${id}"]`)?.getAttribute('data-status') !== 'new',
          demo.alertId,
          { timeout: 10000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'the counsellor acknowledges an alert',
    );
    ok(await shown(page, `${card} [data-act="contact"]`), 'then their primary action is Invite to talk');
    await page.click(`${card} [data-act="contact"]`);
    ok(
      (await shown(page, `${card} textarea`)) && (await shown(page, `${card} select`)),
      'Invite to talk asks for the note and whom to invite',
    );
    // phase-4 review round 2 S3-R2-03: Dismiss asks why, is confirmed, and can be undone (Reopen) on the same page
    const status = () => page.$eval(card, li => li.getAttribute('data-status')).catch(() => '');
    const until = (fn, arg) =>
      page.waitForFunction(fn, arg, { timeout: 10000 }).then(
        () => true,
        () => false,
      );
    await page.click(`${card} [data-act="cancel"]`);
    await page.click(`${card} .wb-more > button`);
    await page.click(`${card} .wb-more .ia-menu-list button.wb-dismiss`);
    ok(
      (await shown(page, `${card} textarea`)) && (await shown(page, `${card} [data-act="dismiss"]`)) && (await status()) !== 'dismissed',
      'Dismiss in ⋮ opens a box for the reason and a confirmation; nothing is dismissed yet',
    );
    await page.click(`${card} [data-act="dismiss"]`);
    ok(
      (await shown(page, `${card} .ia-err[role="alert"]`)) && (await status()) !== 'dismissed',
      'without a reason the dismissal is not sent: the reader is asked why',
    );
    await page.fill(`${card} textarea`, 'Talked with the family already');
    await page.click(`${card} [data-act="dismiss"]`);
    ok(
      await until(c => document.querySelector(c)?.getAttribute('data-status') === 'dismissed' && !!document.querySelector(`${c} [data-act="reopen"]`), card),
      'with a reason the alert is dismissed and stays on the page with Reopen',
    );
    const kept = (await fake.client(X.counsellor).agentsGetWellbeingAlert({ tenantId: demo.school.id, alertId: demo.alertId })).history;
    ok(
      kept.some(h => h.action === 'dismiss' && h.note === 'Talked with the family already'),
      'the reason is kept in the alert’s history',
    );
    await page.click(`${card} [data-act="reopen"]`);
    ok(
      await until(c => !['dismissed', 'new'].includes(document.querySelector(c)?.getAttribute('data-status') ?? 'dismissed'), card),
      'Reopen undoes the dismissal',
    );
    await ctx.close();
  }

  console.log('— 3 · what the family and the learner never see');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.guardian, hash: `#/inst/grades/report/${demo.sentReportId}` });
    ok(await ready(page, 'noema-inst-grades-report .gr-family'), 'the guardian reads the sent report');
    ok(!(await page.$eval('main', el => /AI|Claude/.test(el.textContent))), 'with no word of who drafted it');
    const navs = await page.$$eval('noema-inst-area a[data-screen]', as => as.map(a => a.getAttribute('data-screen')));
    ok(
      !navs.some(x => /warnings|wellbeing|reports\./.test(x)),
      `a guardian has no warnings, wellbeing or reports entries (${navs.join(', ')})`,
    );
    const draft = (await fake.client(P.teacher).gradeListReports({ tenantId: demo.school.id, classId: cls })).reports.find(
      r => r.status === 'draft',
    );
    if (draft) {
      await go(page, `#/inst/grades/report/${draft.id}`);
      ok(!(await shown(page, 'noema-inst-grades-report .gr-family', 4000)), 'a report not sent does not exist for the family');
    }
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.owner, hash: '#/inst/reports', lang });
    await ready(page, 'noema-inst-reports-school [role="tab"]');
    const words = await page.evaluate(() => [
      document.querySelector('noema-inst-reports-school h1')?.textContent.trim() ?? '',
      ...[...document.querySelectorAll('noema-inst-reports-school [role="tab"]')].map(a => a.textContent.trim()),
      ...[...document.querySelectorAll('noema-inst-area a[data-screen^="reports."]')].map(a => a.textContent.trim()),
    ]);
    const keyLike = words.filter(w => !w || /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z_]+)+$/.test(w));
    if (lang === 'en') english = words;
    const same = lang === 'en' ? [] : words.filter((w, i) => w === english[i]);
    ok(
      words.length > 6 && !keyLike.length && same.length <= 1,
      `${lang}: the reports’ words are translated (${words.slice(0, 8).join(' · ')}…)${keyLike.length || same.length > 1 ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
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
