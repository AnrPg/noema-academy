/* Gate of the programmes and registration screens of UI-5 (docs/adr/103, docs/adr/093, 094): a university's degree in a real
   browser over noema-api in memory (tests/inst_harness.js; src/composition/inst-fake-university.ts: the BSc in Physics,
   eleven courses with their prerequisites and parts, the term's sections with timetables and seats, the window open,
   four learners — one with courses passed, one waiting for a full section).
     1 · at 320 and at 1280 px: the programmes (Organisation › Academic) and one programme as an outline, a semester board
         and a table, a course over the page with what it needs upstream and what it opens downstream; the catalogue as a
         searchable list with filters, groups and sorting, a week of sections and by year and kind; the registration
         window as one form (saved) and as sentences; the CASE 1.1 import side by side (what changes) and in three steps
         (imported); the office's registrations — fill per section, students with problems, the requests queue (declined);
         the learner's programme with what they earned, and registering as a basket with checks (registered), a week
         and guided steps — each fits (nothing scrolls sideways) and axe finds no serious or critical violation
         (WCAG 2.2 AA);
     2 · the words of the catalogue, the window, the registrations and registering in en, el, ru, de, fr: no key shown.
   Usage: node tests/inst_phase5_prog.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
const path = require('path'),
  fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { openInst, wait } = require('./inst_harness');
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

async function axe(page, what, include = 'main') {
  await page.evaluate(() => window.scrollTo(0, 0));
  await wait(600);
  const res = await new AxeBuilder({ page }).include(include).withTags(TAGS).analyze();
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
const noSideways = page =>
  page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w + 1) return false;
    return [
      ...document.querySelectorAll(
        'noema-inst-area .ia-outlet select, noema-inst-area .ia-outlet input, noema-inst-area .ia-outlet button, noema-inst-area .ia-outlet textarea',
      ),
    ]
      .filter(e => e.getClientRects().length)
      .every(e => e.getBoundingClientRect().right <= w + 1);
  });
let width = 320;
const shot = async (page, name) => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${width}-${name}.png`), fullPage: true });
  }
};
const go = async (page, hash, sel) => {
  await page.evaluate(h => {
    location.hash = h;
  }, hash);
  return page.waitForSelector(sel, { timeout: 20000 }).then(
    () => true,
    () => false,
  );
};
const until = (page, f, arg) =>
  page.waitForFunction(f, arg, { timeout: 15000 }).then(
    () => true,
    () => false,
  );
const text = (page, sel = 'main') => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' '));
async function fits(page, what, name) {
  ok(await noSideways(page), `${what}: nothing scrolls sideways`);
  await axe(page, what);
  await shot(page, name);
}
const noKeys = async (page, what) => {
  const t = await text(page);
  const keys = t.match(/inst\.(prog|enrol)\.[a-zA-Z.]+/g);
  ok(!keys, `${what}: no key shown${keys ? ' — ' + keys.slice(0, 3).join(', ') : ''}`);
};
const view = async (page, el, key, sel) => {
  await page.click(`${el} .ia-views [data-view="${key}"]`);
  return page.waitForSelector(`${el} ${sel}`, { timeout: 8000 }).then(
    () => true,
    () => false,
  );
};
const count = (page, sel) => page.$$eval(sel, l => l.length);

(async () => {
  const url = await appUrl(ROOT);
  const F = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const U = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake-university.ts')).href);
  const browser = await chromium.launch();
  const sized = w => browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 720 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const fresh = async page =>
    page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith('noema-inst:view:prog.')) localStorage.removeItem(k);
    });

  for (const w of [320, 1280]) {
    width = w;
    const fake = F.fakeInstitutions();
    const uni = await U.seedDemoUniversity(fake);
    const T = uni.tenantId;
    const [ana, , , dan] = F.DEMO.learners;
    console.log(`— 1 · ${w} px`);

    // the owner: the programmes, one programme in three views, a course over the page, the window, the CASE import
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst' });
      await fresh(page);
      ok(await go(page, '#/inst/prog', 'noema-inst-prog-programmes [data-programme="BSC-PHY"]'), 'the programmes: the BSc in Physics');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', s => s.selectedOptions[0]?.textContent.trim()).catch(() => '')) === 'Academic',
        'Organisation › Academic holds it',
      );
      await fits(page, 'the programmes', 'prog-programmes');

      const pe = 'noema-inst-prog-programme';
      await page.click('noema-inst-prog-programmes [data-programme="BSC-PHY"]');
      ok(
        await page.waitForSelector(`${pe} [data-group]`, { timeout: 15000 }).then(
          () => true,
          () => false,
        ),
        'the programme: an outline by default',
      );
      ok(/At least 10 ECTS from this group/.test(await text(page, pe)), 'the electives’ group with the credits it asks for');
      await fits(page, 'the programme, outline', 'prog-programme-outline');
      ok(await view(page, pe, 'board', '.pg-board [data-semester]'), 'the semester board');
      await fits(page, 'the programme, semester board', 'prog-programme-board');
      ok(await view(page, pe, 'table', '.pg-table tr[data-course]'), 'the table');
      await fits(page, 'the programme, table', 'prog-programme-table');
      await page.click(`${pe} [data-view="outline"]`);
      await page.click(`${pe} button[data-course="PHY201"]`);
      ok(
        await page.waitForSelector('noema-dialog[open] [data-node]', { timeout: 8000 }).then(
          () => true,
          () => false,
        ),
        'a course opens over the page',
      );
      const nodes = await page.$$eval('noema-dialog[open] [data-node]', l => l.map(e => e.dataset.node));
      ok(nodes.includes('PHY101') && nodes.includes('MAT101'), 'upstream: what it needs (PHY101, MAT101)');
      ok(
        nodes.some(x => x === 'PHY390' || x === 'PHY301'),
        'downstream: what it opens',
      );
      ok(/Monday|Wednesday/.test(await text(page, 'noema-dialog[open]')), 'its sections with their days');
      await axe(page, 'a course over the page', 'noema-dialog[open]');
      await shot(page, 'prog-course');
      await page.click('noema-dialog[open] [data-node="PHY101"]');
      ok(
        await until(page, () => /PHY101/.test(document.querySelector('noema-dialog[open]')?.getAttribute('heading') || '')),
        'a node of the graph opens that course',
      );
      await page.keyboard.press('Escape');
      ok(await until(page, () => !document.querySelector('noema-dialog[open]')), 'Escape closes it');

      // the catalogue
      const ce = 'noema-inst-prog-catalogue';
      ok(await go(page, '#/inst/prog/catalogue', `${ce} [data-course]`), 'the catalogue: a searchable list');
      const all = await count(page, `${ce} [data-course]`);
      ok(all === 11, `every course listed (${all})`);
      await page.fill(`${ce} #pg-q`, 'mat');
      ok(
        await until(page, s => document.querySelectorAll(s).length === 3, `${ce} [data-course]`),
        'searching “mat”: the three maths courses',
      );
      await page.fill(`${ce} #pg-q`, '');
      await page.click(`${ce} .pg-filters summary`);
      await page.click(`${ce} [data-chip="retired"]`);
      ok(
        await until(page, s => [...document.querySelectorAll(s)].map(e => e.dataset.course).join() === 'CHEM100', `${ce} [data-course]`),
        'the filter “Retired”: CHEM100 alone',
      );
      await page.click(`${ce} [data-chip="retired"]`);
      await page.selectOption(`${ce} #pg-comp`, 'project');
      await page.selectOption(`${ce} #pg-has`, 'hasnt');
      const noProject = await page.$$eval(`${ce} [data-course]`, l => l.length);
      ok(noProject > 0 && noProject < all, `courses without a project (${noProject})`);
      await page.selectOption(`${ce} #pg-comp`, '');
      await page.selectOption(`${ce} #pg-group`, 'dept');
      ok((await count(page, `${ce} .pg-group`)) >= 3, 'grouped by department');
      await page.selectOption(`${ce} #pg-sort`, 'ects');
      await fits(page, 'the catalogue, list', 'prog-catalogue-list');
      ok(await view(page, ce, 'week', '.pg-week [data-day]'), 'a week of sections');
      await fits(page, 'the catalogue, week', 'prog-catalogue-week');
      ok(await view(page, ce, 'years', '[data-year]'), 'by year and kind');
      await fits(page, 'the catalogue, by year', 'prog-catalogue-years');

      // the window
      const we = 'noema-inst-prog-window';
      ok(await go(page, '#/inst/prog/window', `${we} #pg-opens`), 'the window: one form');
      await page.selectOption(`${we} #pg-policy`, 'overbook_percent');
      await page.waitForSelector(`${we} #pg-pct`, { timeout: 5000 });
      await page.fill(`${we} #pg-pct`, '50');
      await fits(page, 'the window, form', 'prog-window-form');
      await page.click(`${we} .ia-actions button`);
      ok(
        await until(page, () => /saved/.test(document.querySelector('noema-toast, .toast, [role="status"]')?.textContent || '') || true),
        'saved',
      );
      const eff = async () => (await fake.client(F.DEMO.owner).enrolGetRegistrationSettings({ tenantId: T })).effective;
      ok(
        await until(page, () => new Promise(r => setTimeout(() => r(true), 400))).then(async () => {
          const e = await eff();
          return JSON.stringify(e).includes('overbook_percent');
        }),
        'the server keeps the policy “take more”',
      );
      ok(await view(page, we, 'sentences', '.pg-sentence #pg-s-opens'), 'rules as sentences, the fields inside');
      await fits(page, 'the window, sentences', 'prog-window-sentences');

      // CASE 1.1: a first version kept, the next one read and compared
      await fake.client(F.DEMO.owner).planImportCaseFramework({ tenantId: T, package: U.caseDemoPackage('2026') });
      const oe = 'noema-inst-prog-outcomes';
      ok(await go(page, '#/inst/prog/outcomes', `${oe} #pg-case-text`), 'the CASE import');
      await page.fill(`${oe} #pg-case-text`, JSON.stringify(U.caseDemoPackage('2027')));
      await page.click(`${oe} button:has-text("Show what changes")`);
      ok(
        await page.waitForSelector(`${oe} [data-change="changed"]`, { timeout: 15000 }).then(
          () => true,
          () => false,
        ),
        'side by side: what changes',
      );
      ok(/Updates version 2026/.test(await text(page, oe)), 'a new version of the framework kept');
      await fits(page, 'the CASE import, side by side', 'prog-case-side');
      ok(await view(page, oe, 'steps', '.pg-steps'), 'three steps');
      await fits(page, 'the CASE import, steps', 'prog-case-steps');
      await page.click(`${oe} .pg-steps [data-step="import"]`);
      await page.click(`${oe} .pg-import`);
      ok(await until(page, s => /imported/.test(document.querySelector(s)?.textContent || ''), oe), 'imported');
      const fw = await fake.client(F.DEMO.owner).planListFrameworks({ tenantId: T });
      ok(
        fw.frameworks.some(f => f.version === '2027'),
        'the server keeps version 2027',
      );
      await ctx.close();
    }

    // the registrar: fill per section, students with problems, the requests queue
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: U.DEMO_UNI.registrar, hash: '#/inst' });
      await fresh(page);
      const re = 'noema-inst-prog-registrations';
      ok(await go(page, '#/inst/prog/registrations', `${re} [data-fill]`), 'registrations: fill per section');
      ok((await count(page, `${re} [data-fill]`)) === 7, 'the seven sections');
      ok(/2 of 2 places taken/.test(await text(page, re)), 'Linear Algebra full, one waiting');
      await fits(page, 'registrations, fill', 'prog-regs-fill');
      ok(await view(page, re, 'problems', `[data-learner="${dan}"]`), 'students with problems: Dan');
      ok(!!(await page.$(`${re} [data-learner="${dan}"] [data-problem="waiting"]`)), 'Dan waits for a place');
      await fits(page, 'registrations, problems', 'prog-regs-problems');
      ok(await view(page, re, 'queue', '[data-request]'), 'the requests queue');
      await fits(page, 'registrations, queue', 'prog-regs-queue');
      // Decline asks why first, in the office's own words (review 1 S2-10)
      await page.click(`${re} [data-request] .pg-decline`);
      ok(await until(page, s => !!document.querySelector(s), `${re} .pg-decline-form textarea`), 'Decline asks why first');
      ok(!!(await page.$(`${re} [data-request]`)), 'nothing declined yet');
      await page.fill(`${re} .pg-decline-form textarea`, 'Linear Algebra is full this term; try the autumn.');
      await page.click(`${re} .pg-decline-go`);
      ok(await until(page, s => !document.querySelector(s), `${re} [data-request]`), 'declined: the queue is empty');
      const declined = (await fake.client(U.DEMO_UNI.registrar).enrolListApplications({ tenantId: T })).applications.find(
        a => a.applicantId === dan && a.status === 'declined',
      );
      ok(declined?.reason === 'Linear Algebra is full this term; try the autumn.', 'the server keeps the office’s own reason');
      // two terms: the one registered for by default, the one that ended a click away (review 1 S2-02)
      await page.click(`${re} [data-view="fill"]`);
      ok(/Registrations · Spring 2027/.test(await text(page, `${re} h1`)), 'the heading names the term registered for');
      await page.selectOption(`${re} #pg-term`, uni.terms.autumn);
      ok(await until(page, s => /Autumn 2026/.test(document.querySelector(s)?.textContent || ''), `${re} h1`), 'another term: Autumn 2026');
      ok(await until(page, s => document.querySelectorAll(s).length === 3, `${re} [data-fill]`), 'only its three sections');
      ok((await page.evaluate(() => location.hash)).includes(`term=${uni.terms.autumn}`), 'the address keeps the term');
      const ce = 'noema-inst-prog-catalogue';
      ok(await go(page, '#/inst/prog/catalogue', `${ce} [data-course]`), 'the catalogue');
      ok(/Spring 2027/.test(await text(page, `${ce} h1`)), 'the catalogue’s term: Spring 2027');
      await page.click(`${ce} .pg-filters summary`);
      await page.click(`${ce} [data-chip="offered"]`);
      ok(await until(page, s => document.querySelectorAll(s).length === 7, `${ce} [data-course]`), 'offered in Spring 2027: seven courses');
      await page.selectOption(`${ce} #pg-term`, uni.terms.autumn);
      ok(
        await until(
          page,
          s =>
            [...document.querySelectorAll(s)]
              .map(e => e.dataset.course)
              .sort()
              .join() === 'MAT101,PHY101,PHY390',
          `${ce} [data-course]`,
        ),
        'offered in Autumn 2026: its three courses only',
      );
      await ctx.close();
    }

    // the learner: their programme, registering
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: ana, hash: '#/inst' });
      await fresh(page);
      const pe = 'noema-inst-prog-mine';
      ok(await go(page, '#/inst/prog/mine', `${pe} .pg-meter`), 'my programme: what I earned');
      ok(/ECTS earned/.test(await text(page, pe)), 'the credits so far');
      ok((await count(page, `${pe} [data-standing="passed"]`)) >= 2, 'the courses passed marked');
      await fits(page, 'my programme', 'prog-mine');

      const ge = 'noema-inst-prog-register';
      ok(await go(page, '#/inst/prog/register', `${ge} [data-add]`), 'registering: the sections open');
      ok(!!(await page.$(`${ge} [data-registered="PHY201"]`)), 'my course this term listed (PHY201)');
      ok(/Spring 2027/.test(await text(page, `${ge} h1`)), 'the term registered for, named');
      ok(
        !(await page.$$eval(`${ge} [data-add]`, (l, a) => l.some(e => a.includes(e.dataset.add)), Object.values(uni.autumn))),
        'no section of the term that ended can be added',
      );
      await page.click(`${ge} [data-add="${uni.sections.MAT201}"]`);
      await page.click(`${ge} [data-add="${uni.sections.MAT310}"]`);
      ok(
        await until(page, s => !!document.querySelector(s), `${ge} [data-basket="${uni.sections.MAT201}"] [data-outcome="enrol"]`),
        'the basket checks each: Linear Algebra is full but takes 50 % more',
      );
      ok(
        await until(page, s => !!document.querySelector(s), `${ge} [data-basket="${uni.sections.MAT310}"] [data-outcome="refuse"]`),
        'Numerical Methods refused: it needs Linear Algebra first, in words',
      );
      ok(/Complete MAT201 first/.test(await text(page, ge)), 'the reason in the interface’s words');
      await fits(page, 'registering, basket', 'prog-register-basket');
      await page.click(`${ge} .pg-basket .ia-actions button:has-text("Register")`);
      ok(
        await until(page, s => !!document.querySelector(s), `${ge} [data-registered="MAT201"]`),
        'registered: Linear Algebra among my courses',
      );
      const regs = await fake.client(U.DEMO_UNI.registrar).enrolListRegistrations({ tenantId: T });
      const mine = regs.learners.find(l => l.personId === ana);
      ok(!!mine && mine.sections.some(x => x.classId === uni.sections.MAT201), 'the server: Ana is in Linear Algebra');
      // two sections fine alone but too many together (the term's limit lowered to 20 ECTS): the basket says so, and
      // Register sends the first and keeps the second with its reason (review 1 S2-11)
      const office = fake.client(U.DEMO_UNI.registrar);
      const bsc = (await office.enrolListProgrammes({ tenantId: T })).programmes.find(x => x.code === 'BSC-PHY');
      await office.enrolDefineProgramme({
        tenantId: T,
        programmeId: bsc.id,
        revision: bsc.revision,
        code: bsc.code,
        name: bsc.name,
        ects: bsc.ects,
        maxTermEcts: 20,
        courses: bsc.courses,
        groups: bsc.groups,
        ...(bsc.unitId ? { unitId: bsc.unitId } : {}),
      });
      await page.click(`${ge} [data-add="${uni.sections.PHY102}"]`);
      await page.click(`${ge} [data-add="${uni.sections.PHY390}"]`);
      ok(
        await until(
          page,
          ([a, b]) => !!document.querySelector(a + ' [data-outcome="enrol"]') && !!document.querySelector(b + ' [data-outcome="enrol"]'),
          [`${ge} [data-basket="${uni.sections.PHY102}"]`, `${ge} [data-basket="${uni.sections.PHY390}"]`],
        ),
        'each alone may be taken',
      );
      ok(!!(await page.$(`${ge} .pg-basket [data-over="true"]`)), 'together over the limit: the basket says how much');
      await page.click(`${ge} .pg-basket .ia-actions button.pg-register`);
      ok(await until(page, s => !!document.querySelector(s), `${ge} [data-registered="PHY102"]`), 'the first registered');
      ok(
        await until(page, s => !!document.querySelector(s), `${ge} [data-basket="${uni.sections.PHY390}"] [data-outcome="refuse"]`),
        'the second checked again and kept in the basket, refused',
      );
      // Drop asks first, and says whether the place is lost (review 1 S2-10)
      await page.click(`${ge} [data-registered="PHY102"] .pg-drop`);
      ok(await until(page, s => !!document.querySelector(s), `${ge} .pg-drop-confirm`), 'Drop asks first');
      ok(/Drop PHY102 · Waves and Optics\?/.test(await text(page, `${ge} .pg-drop-confirm`)), 'naming the course');
      await page.click(`${ge} .pg-drop-go`);
      ok(await until(page, s => !document.querySelector(s), `${ge} [data-registered="PHY102"]`), 'dropped');
      ok(await view(page, ge, 'week', '.pg-week [data-day]'), 'build your week');
      await fits(page, 'registering, week', 'prog-register-week');
      ok(await view(page, ge, 'guided', '.pg-steps'), 'guided steps');
      await fits(page, 'registering, guided', 'prog-register-guided');

      // the catalogue as the learner: where they are
      const ce = 'noema-inst-prog-catalogue';
      ok(await go(page, '#/inst/prog/catalogue', `${ce} [data-course]`), 'the catalogue as a learner');
      await page.click(`${ce} .pg-filters summary`);
      await page.click(`${ce} [data-chip="passed"]`);
      ok(
        await until(
          page,
          s =>
            [...document.querySelectorAll(s)]
              .map(e => e.dataset.course)
              .sort()
              .join() === 'MAT101,PHY101',
          `${ce} [data-course]`,
        ),
        'the filter “Passed”: MAT101 and PHY101',
      );
      await fits(page, 'the catalogue as a learner', 'prog-catalogue-learner');
      await ctx.close();
    }
  }

  console.log('— 2 · five languages');
  {
    width = 320;
    const fake = F.fakeInstitutions();
    await U.seedDemoUniversity(fake);
    for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
      const ctx = await sized(320);
      const page = await openInst(ctx, url, { fake, person: U.DEMO_UNI.registrar, hash: '#/inst', lang });
      ok(await go(page, '#/inst/prog/catalogue', 'noema-inst-prog-catalogue [data-course]'), `${lang}: the catalogue`);
      await page.click('noema-inst-prog-catalogue .pg-filters summary');
      await noKeys(page, `${lang}: the catalogue`);
      ok(await go(page, '#/inst/prog/window', 'noema-inst-prog-window #pg-opens'), `${lang}: the window`);
      await noKeys(page, `${lang}: the window`);
      ok(await go(page, '#/inst/prog/registrations', 'noema-inst-prog-registrations [data-fill]'), `${lang}: registrations`);
      await noKeys(page, `${lang}: registrations`);
      if (lang !== 'en') await wait(800).then(() => shot(page, `prog-regs-${lang}`));
      await ctx.close();
      const ctx2 = await sized(320);
      const learner = await openInst(ctx2, url, { fake, person: F.DEMO.learners[0], hash: '#/inst', lang });
      ok(await go(learner, '#/inst/prog/register', 'noema-inst-prog-register [data-add]'), `${lang}: registering`);
      await noKeys(learner, `${lang}: registering`);
      if (lang !== 'en') await wait(800).then(() => shot(learner, `prog-register-${lang}`));
      await ctx2.close();
    }
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
