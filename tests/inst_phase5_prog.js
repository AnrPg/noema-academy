/* Gate of the programmes and registration screens of UI-5 (docs/adr/103, docs/adr/093, 094): a university's degree in a real
   browser over noema-api in memory (tests/inst_harness.js; src/composition/inst-fake-university.ts: the BSc in Physics,
   eleven courses with their prerequisites and parts, the term's sections with timetables and seats, the window open,
   four learners — one with courses passed, one waiting for a full section).
     1 · at 320 and at 1280 px: the programmes (Organisation › Programmes & registration) and one programme as an outline, a semester board
         and a table, a course over the page with what it needs upstream and what it opens downstream; the catalogue as a
         searchable list with filters, groups and sorting, a week of sections and by year and kind; the registration
         window as one form (saved) and as sentences; the CASE 1.1 import side by side (what changes) and in three steps
         (imported); the office's registrations — fill per section, students with problems, the requests queue (declined);
         the learner's programme with what they earned, and registering as a basket with checks (registered), a week
         and guided steps — each fits (nothing scrolls sideways) and axe finds no serious or critical violation
         (WCAG 2.2 AA);
     2 · the words of the catalogue, the window, the registrations and registering in en, el, ru, de, fr: no key shown.
   Usage: node tests/inst_phase5_prog.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const { openInst, pickTenant, wait } = require('./inst_harness');
const { gate } = require('./inst_phase5_kit');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
const g = gate();
const { ok, axe, fits, go, until, text, noKeys, view, shot } = g;
const SHOTS = process.env.SHOTS || '';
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
    g.width = w;
    const fake = F.fakeInstitutions();
    const uni = await U.seedDemoUniversity(fake);
    const T = uni.tenantId;
    const [ana, , , dan] = F.DEMO.learners;
    console.log(`— 1 · ${w} px`);

    // the owner: the programmes, one programme in three views, a course over the page, the window, the CASE import
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst' });
      // the window and the CASE import come with their own piece (review 2 S2-R2-13)
      const pieces = new Set();
      page.on('request', r => {
        const m = /\/(inst-prog(?:-setup)?)\.js/.exec(r.url());
        if (m) pieces.add(m[1]);
      });
      await fresh(page);
      ok(await go(page, '#/inst/prog', 'noema-inst-prog-programmes [data-programme="BSC-PHY"]'), 'the programmes: the BSc in Physics');
      ok(pieces.has('inst-prog') && !pieces.has('inst-prog-setup'), 'the programmes: build/inst-prog.js alone');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', s => s.selectedOptions[0]?.textContent.trim()).catch(() => '')) ===
          'Programmes & registration',
        'Organisation › Programmes & registration holds it',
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
      ok(await g.railIs(page, 'inst:org'), 'the rail shows Organisation on a programme (review 1 S2-04)');
      ok(/At least 10 ECTS from this group/.test(await text(page, pe)), 'the electives’ group with the credits it asks for');
      await fits(page, 'the programme, outline', 'prog-programme-outline');
      const levels = async () => page.$$eval(`${pe} .pg-view :is(h2, h3, h4)`, l => [...new Set(l.map(h => h.tagName))].join());
      ok((await levels()) === 'H2', 'the outline’s groups are h2 under the h1 (review 1 S2-18)');
      ok(await view(page, pe, 'board', '.pg-board [data-semester]'), 'the semester board');
      ok((await levels()) === 'H2', 'the board’s columns are h2');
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
      ok(
        all === 10 && !(await page.$(`${ce} [data-course="CHEM100"]`)),
        `every course listed but the retired one (${all}; review 1 S2-18)`,
      );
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
      const depts = await page.$$eval(`${ce} .pg-group > h2`, l =>
        l
          .map(h => h.textContent.trim())
          .sort()
          .join(),
      );
      ok(depts === 'Mathematics,Physics', `grouped by department, by name (${depts}; Chemistry's one course is retired)`);
      await page.selectOption(`${ce} #pg-sort`, 'ects');
      await fits(page, 'the catalogue, list', 'prog-catalogue-list');
      ok(await view(page, ce, 'week', '.pg-week [data-day]'), 'a week of sections');
      await fits(page, 'the catalogue, week', 'prog-catalogue-week');
      ok(await view(page, ce, 'years', '[data-year]'), 'by year and kind');
      await fits(page, 'the catalogue, by year', 'prog-catalogue-years');

      // the window
      const we = 'noema-inst-prog-window';
      ok(await go(page, '#/inst/prog/window', `${we} #pg-opens`), 'the window: one form');
      ok(pieces.has('inst-prog-setup'), 'the window: its own piece, build/inst-prog-setup.js');
      await page.selectOption(`${we} #pg-policy`, 'overbook_percent');
      await page.waitForSelector(`${we} #pg-pct`, { timeout: 5000 });
      await page.fill(`${we} #pg-pct`, '50');
      await fits(page, 'the window, form', 'prog-window-form');
      await page.click(`${we} .pg-save`);
      ok(await until(page, () => /Registration window saved/.test(document.body.textContent || '')), 'saved: the message says so');
      const eff = async () => (await fake.client(F.DEMO.owner).enrolGetRegistrationSettings({ tenantId: T })).effective;
      ok((await eff()).policy === 'overbook_percent' && (await eff()).overbookPercent === 50, 'the server keeps “take more”, 50 %');
      ok(
        await until(page, s => /for Spring 2027/.test(document.querySelector(s)?.textContent || ''), we),
        'the term the window registers for, named',
      );
      // the days out of order: refused before anything is sent (review 1 S2-15)
      const before = JSON.stringify((await eff()).window);
      await page.fill(`${we} #pg-closes`, '2027-01-01');
      await page.dispatchEvent(`${we} #pg-closes`, 'change');
      await page.click(`${we} .pg-save`);
      ok(await until(page, s => /in order/.test(document.querySelector(s)?.textContent || ''), `${we} .ia-err`), 'days out of order: said');
      ok(JSON.stringify((await eff()).window) === before, 'and nothing sent');
      await page.fill(`${we} #pg-closes`, '2027-02-11');
      await page.dispatchEvent(`${we} #pg-closes`, 'change');
      ok(await view(page, we, 'sentences', '.pg-sentence #pg-s-opens'), 'rules as sentences, the fields inside');
      // the percent sign as English writes it, no space (review 2 S2-R2-19)
      ok(
        (await page.$eval(`${we} .pg-pct`, e =>
          [...e.childNodes]
            .map(n => (n.nodeName === 'INPUT' ? '[n]' : n.nodeType === 3 ? n.textContent : ''))
            .join('')
            .trim(),
        )) === '[n]%',
        'en: “50%”, the sign right after the field',
      );
      // an exception for a section, added and taken away there (review 1 S2-15)
      await page.click(`${we} .pg-ex-add`);
      await page.waitForSelector(`${we} #pg-ex-for`, { timeout: 5000 });
      await page.selectOption(`${we} #pg-ex-for`, uni.sections.PHY390);
      await page.selectOption(`${we} #pg-ex-key`, 'enrolment.capacity_policy');
      await page.selectOption(`${we} #pg-ex-policy`, 'hard');
      await page.click(`${we} .pg-ex-save`);
      ok(
        await until(page, s => !!document.querySelector(s), `${we} [data-exception="${uni.sections.PHY390}"]`),
        'an exception added for a section',
      );
      ok(/PHY390 · A \(Spring 2027\): when a section is full, no one else gets in\./.test(await text(page, we)), 'as one sentence');
      await fits(page, 'the window, sentences', 'prog-window-sentences');
      await page.click(`${we} [data-exception="${uni.sections.PHY390}"] .pg-ex-clear`);
      ok(
        await until(page, s => !document.querySelector(s), `${we} [data-exception="${uni.sections.PHY390}"]`),
        'Use the general rule: the exception goes',
      );
      // a share over the places, as English writes a percentage (review 2 S2-R2-19)
      await page.click(`${we} .pg-ex-add`);
      await page.waitForSelector(`${we} #pg-ex-for`, { timeout: 5000 });
      await page.selectOption(`${we} #pg-ex-for`, uni.sections.PHY390);
      await page.selectOption(`${we} #pg-ex-key`, 'enrolment.overbook_percent');
      await page.fill(`${we} #pg-ex-pct`, '20');
      await page.dispatchEvent(`${we} #pg-ex-pct`, 'change');
      await page.click(`${we} .pg-ex-save`);
      ok(
        await until(page, () =>
          /PHY390 · A \(Spring 2027\): a full section takes at most 20% more\./.test(
            document.querySelector('noema-inst-prog-window')?.textContent || '',
          ),
        ),
        'an exception of 20%: “takes at most 20% more”',
      );
      await page.click(`${we} [data-exception="${uni.sections.PHY390}"] .pg-ex-clear`);
      await until(page, s => !document.querySelector(s), `${we} [data-exception="${uni.sections.PHY390}"]`);

      // CASE 1.1: a first version kept, the next one read and compared
      await fake.client(F.DEMO.owner).planImportCaseFramework({ tenantId: T, package: U.caseDemoPackage('2026') });
      const oe = 'noema-inst-prog-outcomes';
      ok(await go(page, '#/inst/prog/outcomes', `${oe} #pg-case-text`), 'the CASE import');
      await fits(page, 'the CASE import, before anything is read (the file field)', 'prog-case-start');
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
      // the term picker's label stays on one line beside a long option ("… · registration open")
      ok((await page.$eval(`${re} .pg-term label`, e => e.getBoundingClientRect().height)) < 30, 'the Term label on one line');
      ok(/2 of 2 places taken/.test(await text(page, re)), 'Linear Algebra full, one waiting');
      await fits(page, 'registrations, fill', 'prog-regs-fill');
      ok(await view(page, re, 'problems', `[data-learner="${dan}"]`), 'students with problems: Dan');
      ok(!!(await page.$(`${re} [data-learner="${dan}"] [data-problem="waiting"]`)), 'Dan waits for a place');
      await fits(page, 'registrations, problems', 'prog-regs-problems');
      ok(await view(page, re, 'queue', '[data-request]'), 'the requests queue');
      await fits(page, 'registrations, queue', 'prog-regs-queue');
      // Offer asks why first too: no sentence of the app is kept as the reason (review 2 S2-R2-15)
      await page.click(`${re} [data-request] .pg-offer`);
      ok(
        await until(page, s => !!document.querySelector(s), `${re} .pg-reason-form[data-decision="offer"] textarea`),
        'Offer asks why first, in the office’s own words',
      );
      await page.click(`${re} .pg-offer-go`);
      ok(
        (await fake.client(U.DEMO_UNI.registrar).enrolListApplications({ tenantId: T })).applications.some(
          a => a.applicantId === dan && a.status === 'waitlisted' && !a.reason,
        ),
        'no reason, no offer: nothing sent',
      );
      await page.click(`${re} .pg-reason-cancel`);
      ok(await until(page, s => !document.querySelector(s), `${re} .pg-reason-form`), 'Keep waiting closes it');
      // Decline asks why first, in the office's own words (review 1 S2-10)
      await page.click(`${re} [data-request] .pg-decline`);
      ok(await until(page, s => !!document.querySelector(s), `${re} .pg-reason-form textarea`), 'Decline asks why first');
      ok(!!(await page.$(`${re} [data-request]`)), 'nothing declined yet');
      await page.fill(`${re} .pg-reason-form textarea`, 'Linear Algebra is full this term; try the autumn.');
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

    // review 1 S2-16: a teacher's course catalogue under Teaching, no Organisation that would hold it alone
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.teacher, hash: '#/inst' });
      await pickTenant(page, 'Demo University');
      ok(await go(page, '#/inst/prog/catalogue', 'noema-inst-prog-catalogue h1'), 'the teacher opens the catalogue');
      ok(await g.railIs(page, 'inst:teaching'), 'the catalogue sits under Teaching');
      ok(!(await page.$('.ns-tabs .ns-tab[data-tab="inst:org"]')), 'no Organisation for the teacher');
      ok(!!(await page.$('noema-inst-area .ia-sub a[data-screen="prog.catalogue"]')), 'a sub-tab of Teaching');
      await ctx.close();
    }

    // review 1 S2-20: with the unit tree refused, the catalogue offers no grouping by department it could not name
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: ana, hash: '#/inst' });
      await ctx.route(/\/org\/get-tree/, r => r.abort());
      ok(await go(page, '#/inst/prog/catalogue', 'noema-inst-prog-catalogue [data-course]'), 'the catalogue without the unit tree');
      const options = await page.$$eval('noema-inst-prog-catalogue #pg-group option', l => l.map(o => o.value));
      ok(!options.includes('dept') && options.includes('kind'), 'no “Group by department”: ' + options.join());
      await ctx.close();
    }

    // the learner: their programme, registering
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: ana, hash: '#/inst' });
      await fresh(page);
      // review 1 S2-17: the Grades overview holds the classes Ana learns in now, by their titles, and reads nothing refused
      const refused = [];
      page.on('response', r => {
        if (r.status() >= 400 && /api\.inst\.test/.test(r.url())) refused.push(r.status() + ' ' + r.url().split('?')[0]);
      });
      ok(await go(page, '#/inst/grades', 'noema-inst-grades-dashboard .gr-own'), 'the Grades overview: my classes');
      const own = await text(page, 'noema-inst-grades-dashboard .gr-own');
      ok(/PHY201/.test(own) && !/A class/.test(own), 'each class by its title, none as “A class”');
      ok(refused.length === 0, 'no read refused: ' + refused.join(', '));
      const pe = 'noema-inst-prog-mine';
      ok(await go(page, '#/inst/prog/mine', `${pe} .pg-meter`), 'my programme: what I earned');
      ok(/ECTS earned/.test(await text(page, pe)), 'the credits so far');
      ok((await count(page, `${pe} [data-standing="passed"]`)) >= 2, 'the courses passed marked');
      await fits(page, 'my programme', 'prog-mine');
      // review 1 S2-16: a learner's Grades in three groups, a few sub-tabs each (eight wrapped to four rows on a phone)
      ok(await g.railIs(page, 'inst:grades'), 'my programme sits under Grades');
      ok((await page.$eval('noema-inst-area #ia-subgroup', x => x.value).catch(() => '')) === 'degree', 'in the group My degree');
      const groups = await page.$$eval('noema-inst-area #ia-subgroup option', l => l.map(o => o.value));
      ok(groups.join() === 'marks,registration,degree', 'Grades · Registration · My degree: ' + groups.join());
      ok((await count(page, 'noema-inst-area .ia-sub li')) <= 4, 'four sub-tabs at most in a group');

      const ge = 'noema-inst-prog-register';
      ok(await go(page, '#/inst/prog/register', `${ge} [data-add]`), 'registering: the sections open');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', x => x.value).catch(() => '')) === 'registration' &&
          (await count(page, 'noema-inst-area .ia-sub li')) === 2,
        'registering: the group Registration, with the catalogue',
      );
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
    g.width = 320;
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
      if (lang === 'de') {
        await page.selectOption('noema-inst-prog-window #pg-policy', 'overbook_percent');
        await page.click('noema-inst-prog-window .ia-views [data-view="sentences"]');
        await page.waitForSelector('noema-inst-prog-window #pg-s-drop', { timeout: 8000 });
        const tail = await page.$eval('noema-inst-prog-window #pg-s-drop', e => {
          let t = '';
          for (let n = e.nextSibling; n; n = n.nextSibling) t += n.textContent;
          return t.replace(/\s+/g, ' ');
        });
        ok(/abmelden\./.test(tail), 'de: the verb after the date field (“… bis zum [date] von einem Kurs abmelden.”)');
        // German writes a space before the sign (review 2 S2-R2-19)
        const pct = await page.$eval('noema-inst-prog-window .pg-pct', e =>
          [...e.childNodes]
            .map(n => (n.nodeName === 'INPUT' ? '[n]' : n.nodeType === 3 ? n.textContent : ''))
            .join('')
            .trim(),
        );
        ok(/^\[n\]\s%$/.test(pct), `de: “50 %”, a space before the sign (${pct})`);
        await noKeys(page, `${lang}: the window as sentences`);
        await page.click('noema-inst-prog-window .ia-views [data-view="form"]');
      }
      ok(await go(page, '#/inst/prog/registrations', 'noema-inst-prog-registrations [data-fill]'), `${lang}: registrations`);
      await noKeys(page, `${lang}: registrations`);
      for (const v of ['problems', 'queue']) {
        await page.click(`noema-inst-prog-registrations .ia-views [data-view="${v}"]`);
        await wait(400);
        await noKeys(page, `${lang}: registrations, ${v}`);
      }
      ok(await go(page, '#/inst/prog', 'noema-inst-prog-programmes [data-programme]'), `${lang}: the programmes`);
      await noKeys(page, `${lang}: the programmes`);
      await page.click('noema-inst-prog-programmes [data-programme="BSC-PHY"]');
      ok(await g.seen(page, 'noema-inst-prog-programme [data-group]'), `${lang}: a programme`);
      await noKeys(page, `${lang}: a programme`);
      ok((await g.overflow(page)).ok, `${lang}: a programme fits at 320 px`);
      if (lang !== 'en') await wait(800).then(() => shot(page, `prog-regs-${lang}`));
      await ctx.close();
      const ctx2 = await sized(320);
      const learner = await openInst(ctx2, url, { fake, person: F.DEMO.learners[0], hash: '#/inst', lang });
      ok(await go(learner, '#/inst/prog/register', 'noema-inst-prog-register [data-add]'), `${lang}: registering`);
      await noKeys(learner, `${lang}: registering`);
      ok((await g.overflow(learner)).ok, `${lang}: registering fits at 320 px`);
      ok(await go(learner, '#/inst/prog/mine', 'noema-inst-prog-mine .pg-meter'), `${lang}: my programme`);
      await noKeys(learner, `${lang}: my programme`);
      if (lang !== 'en') await wait(800).then(() => shot(learner, `prog-register-${lang}`));
      await ctx2.close();
    }
  }

  // review 2 S2-R2-08: registration for the next term opens while a term runs; a learner's pages open on the term it
  // registers for (as the office's do), marked in the picker, not on the term running now
  console.log('— 3 · registering while a term runs');
  {
    g.width = 1280;
    const fake = F.fakeInstitutions({ now: Date.UTC(2027, 0, 20, 9) });
    await U.seedDemoUniversity(fake);
    const ctx = await sized(1280);
    const page = await openInst(ctx, url, { fake, person: F.DEMO.learners[0], hash: '#/inst' });
    const ge = 'noema-inst-prog-register';
    ok(await go(page, '#/inst/prog/register', `${ge} [data-add]`), 'on 20 January, Autumn 2026 running: registering');
    ok(
      /Spring 2027/.test(await page.$eval(`${ge} h1`, e => e.textContent || '')),
      'the learner lands on Spring 2027, the term registered for',
    );
    ok(
      /Spring 2027 · registration open/.test(await page.$eval(`${ge} #pg-term option:checked`, e => e.textContent || '')),
      'marked in the picker: “Spring 2027 · registration open”',
    );
    ok(await go(page, '#/inst/prog/catalogue', 'noema-inst-prog-catalogue [data-course]'), 'the catalogue');
    ok(/Spring 2027/.test(await page.$eval('noema-inst-prog-catalogue h1', e => e.textContent || '')), 'the catalogue too');
    await fits(page, 'registering while a term runs', 'prog-register-running');
    await ctx.close();
  }

  // review 2 S2-R2-18: the office's registrations a page at a time — more learners with a problem than one page (115 of
  // the programme with no course this term), the term's registration requests only
  console.log('— 4 · registrations a page at a time');
  {
    g.width = 1280;
    const fake = F.fakeInstitutions();
    const uni = await U.seedDemoUniversity(fake);
    const t0 = fake.now();
    const extra = Array.from({ length: 115 }, (_, i) => `3f2c9e1a-0b7d-4c55-8e21-${String(710000000000 + i)}`);
    await fake.store.transact(F.DEMO.owner, async tx => {
      for (const [i, personId] of extra.entries())
        await tx.tenancy.addMembership({
          tenantId: uni.tenantId,
          personId,
          roles: ['learner'],
          status: 'active',
          createdAt: t0 + i,
          updatedAt: t0 + i,
        });
    });
    const office = fake.client(U.DEMO_UNI.registrar);
    for (const personId of extra) await office.enrolAdmitToProgramme({ tenantId: uni.tenantId, programmeId: uni.programmeId, personId });
    const ctx = await sized(1280);
    const page = await openInst(ctx, url, { fake, person: U.DEMO_UNI.registrar, hash: '#/inst' });
    const calls = [];
    page.on('request', r => {
      const m = /\/v1\/enrol\/(list-registrations|list-applications)/.exec(r.url());
      if (m) calls.push(m[1] + ' ' + decodeURIComponent(r.url()) + ' ' + (r.postData() || ''));
    });
    const re = 'noema-inst-prog-registrations';
    ok(await go(page, '#/inst/prog/registrations', `${re} [data-fill]`), 'registrations');
    ok(
      calls.some(c => c.startsWith('list-applications') && /"termId":"/.test(c) && /"kind":"registration"/.test(c)),
      'the requests read: this term’s registrations only',
    );
    ok(
      calls.some(c => c.startsWith('list-registrations') && /"problems":true/.test(c)),
      'the learners read: those with a problem, a page',
    );
    ok(await view(page, re, 'problems', '[data-learner]'), 'students with problems');
    ok((await count(page, `${re} [data-learner]`)) === 100, 'one page: 100');
    ok(!!(await page.$(`${re} [data-problem="none"]`)), 'a learner of the programme with no course this term');
    ok(
      /\(11[5-9]\)|\(12\d\)/.test(await page.$eval(`${re} .ia-views [data-view="problems"]`, e => e.textContent || '')),
      'the tab counts them all',
    );
    await page.click(`${re} .pg-more`);
    ok(await until(page, s => document.querySelectorAll(s).length > 100, `${re} [data-learner]`), 'Show more: the next page');
    ok(
      calls.some(c => c.startsWith('list-registrations') && /"after":"/.test(c)),
      'read after the cursor',
    );
    ok(!(await page.$(`${re} .pg-more`)), 'no more to show');
    await fits(page, 'registrations, more than a page', 'prog-regs-paged');
    await ctx.close();
  }

  await browser.close();
  g.end();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
