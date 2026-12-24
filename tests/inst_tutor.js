/* Gate of the tutor's screens of UI-2 (docs/adr/042–044, 054): the institutions area in a real browser, over noema-api in
   memory (tests/inst_harness.js) with the demo of src/composition/inst-fake.ts and src/composition/inst-tutor-seed.ts,
   the server's clock at the real time.
     1 · the tutor (the teacher, in their practice), at 320 px: every screen — clients, a client's page, the ledger, a new
         report and its preview, the weekly hours, the calendar — with every disclosure open: nothing scrolls sideways,
         axe finds no serious or critical violation (WCAG 2.2 AA); each main action once (add a client, book a lesson,
         a clash refused and explained, cancel, record a payment, preview and send a report, save the hours, the .ics);
     1b · the tutor at 1280 px: the week grid (seven columns, a lesson pressed, a free time booked), the client page, the cards;
     2 · the learner, at 320 px: My lessons, her page (no notes), the sent report — the same checks;
     3 · the words in en, el, ru, de, fr: each screen's title and labels translated (no key, not the English).
   Usage: node tests/inst_tutor.js [prepared-repo-dir]   SHOTS=<dir>: screenshots */
const path = require('path'), fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const src = f => import(pathToFileURL(path.join(SRC, f)).href);

async function axe(page, what) {
  await wait(1200);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad) console.log(`     ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(x => x.target.join(' ')).join(' | ')} — ${v.help}`);
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };
const go = async (page, hash, ready) => {
  await page.evaluate(h => { location.hash = h; }, hash);
  return page.waitForSelector(ready, { timeout: 15000 }).then(() => true, () => false);
};
const openAll = page => page.evaluate(() => document.querySelectorAll('main details').forEach(d => { d.open = true; }));
const said = page => page.waitForSelector('main .tt-problem', { timeout: 8000 }).then(e => e.textContent(), () => '');
/** a screen: there, nothing sideways, axe */
async function check(page, hash, ready, name) {
  const there = await go(page, hash, ready);
  ok(there, `${name}: shows`);
  await openAll(page);
  await wait(200);
  ok(await noSideways(page), `${name}: nothing scrolls sideways at 320 px`);
  await axe(page, name);
  await shot(page, 'tutor-' + name.replace(/\W+/g, '-'));
}
async function pickTenant(page, name) {
  await page.waitForSelector('select.ia-tenant-pick', { timeout: 20000 });
  const v = await page.$$eval('select.ia-tenant-pick option', (os, t) => os.find(o => o.textContent === t)?.value ?? '', name);
  await page.selectOption('select.ia-tenant-pick', v);
  await wait(500);
}

(async () => {
  const url = await appUrl(ROOT);
  const F = await src('composition/inst-fake.ts'), S = await src('composition/inst-tutor-seed.ts');
  const fake = F.fakeInstitutions({ now: Date.now() });
  const demo = await F.seedDemoSchool(fake);
  const extra = await S.seedTutoring(fake, demo);
  const P = demo.practice.id, C = demo.clientId;
  const ops = fake.client(F.DEMO.teacher);
  const browser = await chromium.launch();

  console.log('— 1 · the tutor, 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1, acceptDownloads: true });
    const page = await openInst(ctx, url, { fake, person: F.DEMO.teacher });
    await pickTenant(page, demo.practice.name);
    ok(await page.$$eval('noema-inst-area nav a', as => as.some(a => a.getAttribute('href') === '#/inst/tutor')), 'the nav has Tutoring');
    await check(page, '#/inst/tutor', 'noema-inst-tutor-clients .ia-list a', 'clients');
    // the owner's design: cards with the next lesson and the balance
    ok(await page.waitForFunction(() => /In credit/.test(document.querySelector('noema-inst-tutor-clients .ia-list')?.textContent ?? '') && /Next: /.test(document.querySelector('noema-inst-tutor-clients .ia-list')?.textContent ?? ''), null, { timeout: 10000 }).then(() => true, () => false), 'a client card says the next lesson and the balance');
    // add a client: "Add a client" opens the form
    // S3-13 / S3-02: the learner is picked by name from the tenant's learners, read when the form opens
    await page.click('noema-inst-tutor-clients button.tt-add');
    await check(page, '#/inst/tutor', 'noema-inst-tutor-clients form#tt-add', 'clients, add form');
    await page.waitForSelector(`noema-inst-tutor-clients select[name="learner"] option[value="${extra.newLearner}"]`, { state: 'attached', timeout: 10000 });
    await page.selectOption('noema-inst-tutor-clients select[name="learner"]', extra.newLearner);
    await page.fill('noema-inst-tutor-clients input[name="name"]', 'Ben');
    await page.click('noema-inst-tutor-clients form#tt-add button.tt-main');
    ok(await page.waitForSelector('noema-inst-tutor-client h1', { timeout: 10000 }).then(e => e.textContent(), () => '') === 'Ben', 'adding a client opens their page');

    await check(page, '#/inst/tutor/client/' + C, 'noema-inst-tutor-client h1', 'client page');
    ok(await page.$$eval('noema-inst-tutor-client .tt-tile', ts => ts.length >= 2), 'the summary strip shows the next lesson and the balance');
    // every tab: there, nothing sideways, axe
    for (const tab of ['money', 'notes', 'reports']) {
      await page.click(`noema-inst-tutor-client noema-tabs [role="tab"][data-id="${tab}"]`);
      await check(page, '#/inst/tutor/client/' + C + '?tab=' + tab, `noema-inst-tutor-client section[slot="${tab}"]`, 'client page, ' + tab);
    }
    ok(await page.$eval('noema-inst-tutor-client', e => e.querySelector('section[slot="reports"]')?.checkVisibility() && !e.querySelector('section[slot="lessons"]')?.checkVisibility()), '?tab= opens its tab');
    await page.click('noema-inst-tutor-client noema-tabs [role="tab"][data-id="lessons"]');
    await openAll(page);
    const first = (await ops.tutorGetClient({ tenantId: P, clientId: C })).bookings.find(b => b.status === 'confirmed');
    const local = t => { const d = new Date(t), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
    await page.fill('form.tt-book input[name="at"]', local(Date.parse(first.startsAt)));
    await page.click('form.tt-book button');
    ok(/another lesson/.test(await said(page)), 'a clash is refused and explained');
    await page.fill('form.tt-book input[name="at"]', local(Date.parse(first.startsAt) + 3 * 3600_000));
    await page.click('form.tt-book button');
    await page.waitForFunction(() => document.querySelectorAll('noema-inst-tutor-client li.ia-card').length >= 2, null, { timeout: 10000 }).catch(() => null);
    const booked = (await ops.tutorGetClient({ tenantId: P, clientId: C })).bookings.filter(b => b.status === 'confirmed').length;
    ok(booked === 2, 'a lesson is booked');
    await page.click('noema-inst-tutor-client li.ia-card .ia-actions button');
    await page.click('noema-inst-tutor-client li.ia-card .ia-actions button >> nth=0');
    await page.waitForFunction(() => /Cancelled/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => null);
    ok((await ops.tutorGetClient({ tenantId: P, clientId: C })).bookings.some(b => b.status === 'cancelled'), 'a lesson is cancelled after a yes');
    const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
    await page.click('noema-inst-tutor-client noema-menu button');
    await page.click('noema-inst-tutor-client noema-menu-item[value="ics"]');
    const file = await dl;
    ok(!!file && /\.ics$/.test(file.suggestedFilename()), `the calendar file downloads (${file?.suggestedFilename()})`);

    // the Money tab's Payment received opens the ledger's payment form
    await page.click('noema-inst-tutor-client noema-tabs [role="tab"][data-id="money"]');
    await page.click('noema-inst-tutor-client section[slot="money"] a[href*="new=payment"]');
    ok(await page.waitForSelector('noema-inst-tutor-ledger details.tt-new[open] form.tt-payment', { timeout: 10000 }).then(() => true, () => false), 'Payment received opens the ledger on a payment');
    await check(page, `#/inst/tutor/client/${C}/ledger`, 'noema-inst-tutor-ledger h1', 'ledger');
    const before = (await ops.tutorGetBalance({ tenantId: P, clientId: C })).entries.length;
    // S3-19: one New entry form, its kind switched
    await page.$eval('noema-inst-tutor-ledger details.tt-new', d => { d.open = true; });
    await page.selectOption('noema-inst-tutor-ledger select[name="kind"]', 'payment');
    const pay = 'noema-inst-tutor-ledger form.tt-payment';
    await page.fill(pay + ' input[name="amount"]', '20');
    await page.click(pay + ' button.tt-main');
    await wait(800);
    ok((await ops.tutorGetBalance({ tenantId: P, clientId: C })).entries.length === before + 1, 'a payment is recorded');

    await check(page, `#/inst/tutor/client/${C}/report`, 'noema-inst-tutor-report form', 'new report');
    await page.fill('noema-inst-tutor-report textarea', 'Steady work');
    await page.click('noema-inst-tutor-report button.tt-main');
    ok(await page.waitForSelector('noema-inst-tutor-report .tt-figs', { timeout: 10000 }).then(() => true, () => false), 'the preview shows its figures');
    await check(page, await page.evaluate(() => location.hash), 'noema-inst-tutor-report .tt-figs', 'report preview');
    await page.click('noema-inst-tutor-report button.tt-main');
    ok(await page.waitForFunction(() => /Sent on/.test(document.querySelector('noema-inst-tutor-report')?.textContent ?? ''), null, { timeout: 10000 }).then(() => true, () => false), 'the report is sent');

    await check(page, '#/inst/tutor/hours', 'noema-inst-tutor-hours form', 'weekly hours');
    await page.click('noema-inst-tutor-hours form > button.tt-main');
    ok(await page.waitForSelector('noema-inst-tutor-hours [role="status"]', { timeout: 10000 }).then(() => true, () => false), 'the hours are saved and the free times counted');

    const week = new Date(Date.parse(first.startsAt)); const wk = `${week.getFullYear()}-${String(week.getMonth() + 1).padStart(2, '0')}-${String(week.getDate()).padStart(2, '0')}`;
    // a phone: a row of days and one day below
    await check(page, '#/inst/tutor/calendar?week=' + wk, 'noema-inst-tutor-calendar .tt-narrow .tt-day', 'calendar');
    ok(await page.$eval('noema-inst-tutor-calendar .tt-grid', e => getComputedStyle(e).display === 'none'), 'at 320 px the week is a row of days, not the grid');
    const day = new Date(Date.parse(first.startsAt)); day.setHours(0, 0, 0, 0);
    await page.click(`noema-inst-tutor-calendar noema-tabs [role="tab"][data-id="${day.getTime()}"]`);
    ok(await page.waitForSelector('noema-inst-tutor-calendar .tt-day li.ia-card', { timeout: 10000 }).then(() => true, () => false), 'a day of the row shows its lessons');
    await ctx.close();
  }

  console.log('— 1b · the tutor, 1280 px: the week grid');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: F.DEMO.teacher });
    await pickTenant(page, demo.practice.name);
    const b = (await ops.tutorGetClient({ tenantId: P, clientId: C })).bookings.find(x => x.status === 'confirmed' && Date.parse(x.startsAt) > Date.now());
    const d = new Date(Date.parse(b.startsAt)), wk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await check(page, '#/inst/tutor/calendar?week=' + wk, 'noema-inst-tutor-calendar .tt-grid .tt-ev', 'calendar grid');
    ok(await page.$$eval('noema-inst-tutor-calendar .tt-grid .tt-col', cs => cs.length === 7 && new Set(cs.map(c => Math.round(c.getBoundingClientRect().top))).size === 1), 'seven columns side by side');
    await page.click('noema-inst-tutor-calendar .tt-grid .tt-ev:not(.tt-gone)');
    ok(await page.waitForSelector('noema-inst-tutor-calendar .tt-grid-pick li.ia-card button', { timeout: 10000 }).then(() => true, () => false), 'a lesson pressed shows with Cancel and Move');
    const fr = await page.$('noema-inst-tutor-calendar .tt-grid .tt-fr');
    if (fr) {
      await fr.click();
      ok(await page.waitForFunction(() => !!document.querySelector('noema-inst-tutor-calendar .tt-bookform input[name="at"]')?.value, null, { timeout: 10000 }).then(() => true, () => false), 'a free time opens the booking form with its time');
      await axe(page, 'calendar booking form');
    } else ok(true, 'no free time this week (the hours): skipped');
    await check(page, '#/inst/tutor/client/' + C, 'noema-inst-tutor-client h1', 'client page 1280');
    await check(page, '#/inst/tutor', 'noema-inst-tutor-clients .ia-list a', 'clients 1280');
    await ctx.close();
  }

  console.log('— 2 · the learner, 320 px');
  {
    const ana = F.DEMO.learners[0];
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: ana });
    await page.waitForSelector('noema-inst-area nav a', { timeout: 20000 }).catch(() => null);
    if (await page.$('select.ia-tenant-pick')) await pickTenant(page, demo.practice.name);
    await check(page, '#/inst/tutor/mine', 'noema-inst-tutor-mine a.ia-item', 'my lessons');
    await check(page, '#/inst/tutor/lessons/' + C, 'noema-inst-tutor-lessons h1', 'lessons page');
    ok(!/Notes|Likes/.test(await page.textContent('noema-inst-tutor-lessons')), 'no notes for the learner');
    await check(page, `#/inst/tutor/lessons/${C}/report/${extra.reportId}`, 'noema-inst-tutor-lesson-report .tt-figs', 'sent report (learner)');
    await ctx.close();
  }

  console.log('— 3 · the words in five languages');
  const screens = [
    ['#/inst/tutor', 'noema-inst-tutor-clients h1'],
    ['#/inst/tutor/client/' + C, 'noema-inst-tutor-client h1'],
    [`#/inst/tutor/client/${C}/ledger`, 'noema-inst-tutor-ledger h1'],
    ['#/inst/tutor/hours', 'noema-inst-tutor-hours h1'],
    ['#/inst/tutor/calendar', 'noema-inst-tutor-calendar h1'],
  ];
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: F.DEMO.teacher, lang });
    await pickTenant(page, demo.practice.name);
    const bad = [], same = [];
    for (const [hash, ready] of screens) {
      await go(page, hash, ready);
      await openAll(page);
      await wait(150);
      const words = await page.evaluate(() => {
        const m = document.querySelector('main');
        const pick = s => [...m.querySelectorAll(s)].map(e => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
        return [...pick('h1'), ...pick('h2:not(.tt-day h2):not(.tt-col h2)'), ...[...m.querySelectorAll('noema-inst-tutor-client noema-tabs')].flatMap(t => [...(t.shadowRoot?.querySelectorAll('[role="tab"]') ?? [])]).map(e => e.textContent.trim()).filter(Boolean), ...pick('.tt-label'), ...pick('summary'), ...pick('button.tt-main')];
      });
      bad.push(...words.filter(w => /inst\.tutor\.|^[a-z]+(\.[a-zA-Z]+)+$/.test(w)));
      if (lang === 'en') english[hash] = words;
      else same.push(...words.filter((w, i) => w === english[hash]?.[i] && !/^(Ana|Ben|Online|Notes|Message|Minutes|Description|Client|Cours|Bar)$/.test(w)));
    }
    ok(!bad.length && (lang === 'en' || same.length <= 2), `${lang}: the tutor's screens are translated${bad.length || same.length ? ' — not: ' + [...bad, ...same].join(', ') : ''}`);
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
