/* Gate of UI-2's foundation (docs/adr/054): the institutions area of the app, in a real browser, over noema-api in memory
   (tests/inst_harness.js: the demo school of src/composition/inst-fake.ts).
     1 · the flag off (the default): no tab, #/inst opens Today, build/inst.js is never loaded — no trace of the area;
     2 · the flag on, a teacher in two tenants, at 320 px: the tab, the area's frame and home, nothing scrolls sideways,
         axe finds no serious or critical violation (WCAG 2.2 AA), the tenant switch shows the other tenant and is
         remembered after a reload; the same at desktop width;
     3 · signed out: the area says to sign in;
     4 · every nav label, the tab and the switcher's label in en, el, ru, de, fr: translated (no key, not the English);
     5 · people by name (phase-2 review S3-30): the owner, the teacher and the guardian open every screen of their nav —
         no screen shows a raw id, every move sets the title and focuses the heading; a newcomer with no membership joins
         with a code and their name, and lands in the institution.
   Usage: node tests/inst_shell.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look (deviceScaleFactor 1) */
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, routeInst, bootApp, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };

async function axe(page, what) {
  await wait(1200);   // the page's entry (a short fade) is over
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad) console.log(`     ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(x => x.target.join(' ')).join(' | ')} — ${v.help}`);
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const browser = await chromium.launch();

  console.log('— 1 · the flag off');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await routeInst(ctx, { fake, on: false });
    const page = await ctx.newPage();
    await bootApp(page, url);
    ok(!(await page.$('.ns-tab[data-tab="inst"]')), 'no tab');
    await page.evaluate(() => { location.hash = '#/inst'; });
    await wait(800);
    ok(!(await page.$('noema-inst-area')), '#/inst draws no area');
    ok(await page.evaluate(() => !performance.getEntriesByType('resource').some(e => /\/build\/inst\.js/.test(e.name)) && !window.__noemaInstPiece), 'build/inst.js is never loaded');
    await ctx.close();
  }

  for (const vp of [{ label: '320 px', width: 320, height: 720 }, { label: 'desktop', width: 1280, height: 900 }]) {
    console.log(`— 2 · the flag on, a teacher in two tenants, ${vp.label}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher });
    ok(!!(await page.$('.ns-tab[data-tab="inst"]')), 'the tab is there');
    const h1 = await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).then(e => e.textContent(), () => null);
    ok(!!h1, `the home shows a tenant (${h1})`);
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, `the area's home, ${vp.label}`);
    await shot(page, `inst-home-${vp.width}`);
    const options = await page.$$eval('select.ia-tenant-pick option', os => os.map(o => ({ v: o.value, t: o.textContent })));
    ok(options.length === 2, `the switcher offers both tenants (${options.map(o => o.t).join(', ')})`);
    const other = options.find(o => o.t !== h1);
    if (other) {
      await page.selectOption('select.ia-tenant-pick', other.v);
      const now = await page.waitForFunction(t => document.querySelector('noema-inst-home h1')?.textContent === t, other.t, { timeout: 10000 }).then(() => true, () => false);
      ok(now, `switching shows ${other.t}`);
      await page.reload();
      await page.waitForFunction(() => !!window.NoemaShell?.mounted, null, { timeout: 30000 });
      await page.evaluate(p => { NoemaCloud.token = () => Promise.resolve('fake:' + p); NoemaCloud.session = () => ({ user: { id: p } }); }, demo.people.teacher);
      await page.evaluate(() => { location.hash = '#/'; });
      await wait(200);
      await page.evaluate(() => { location.hash = '#/inst'; });
      const kept = await page.waitForFunction(t => document.querySelector('noema-inst-home h1')?.textContent === t, other.t, { timeout: 15000 }).then(() => true, () => false);
      ok(kept, 'the choice is remembered after a reload');
      await shot(page, `inst-switched-${vp.width}`);
    }
    await page.evaluate(() => { location.hash = '#/inst/nowhere'; });
    await page.waitForSelector('noema-inst-area .ia-empty', { timeout: 10000 }).catch(() => null);
    ok(/does not exist/.test(await page.textContent('main')), 'an address that is no screen says so');
    await axe(page, `the area's "no such page", ${vp.label}`);
    await ctx.close();
  }

  console.log('— 3 · signed out');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: null });
    await page.waitForSelector('noema-inst-area .ia-empty', { timeout: 10000 }).catch(() => null);
    ok(/Sign in/.test(await page.textContent('main')), 'the area asks to sign in');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, 'signed out, 320 px');
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher, lang });
    await page.waitForSelector('noema-inst-area nav a', { timeout: 20000 }).catch(() => null);
    const words = await page.evaluate(() => ({
      tab: document.querySelector('.ns-tab[data-tab="inst"] .lb')?.textContent?.trim() ?? '',
      nav: [...document.querySelectorAll('noema-inst-area nav a')].map(a => a.textContent.trim()),
      navLabel: document.querySelector('noema-inst-area nav')?.getAttribute('aria-label') ?? '',
      tenant: document.querySelector('noema-inst-area .ia-tenant .ia-muted')?.textContent?.trim() ?? '',
      lang: document.documentElement.lang,
    }));
    const all = [words.tab, words.navLabel, words.tenant, ...words.nav];
    const keyLike = all.filter(w => !w || /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z]+)+$/.test(w));
    if (lang === 'en') Object.assign(english, words);
    const same = lang === 'en' ? [] : all.filter((w, i) => w === [english.tab, english.navLabel, english.tenant, ...(english.nav || [])][i]);
    ok(!keyLike.length && !same.length && words.nav.length > 0, `${lang}: the tab, the nav and the switcher are translated (${all.join(' · ')})${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`);
    await ctx.close();
  }

  console.log('— 5 · people by name, the title and the focus, a newcomer (S3-30)');
  const RAW = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-|\b(cl|tn|ct|as)_fk/;
  for (const [who, person] of [['owner', demo.people.owner], ['teacher', demo.people.teacher], ['guardian', demo.people.guardian]]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person });
    await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).catch(() => null);
    const hrefs = await page.$$eval('noema-inst-area nav a', as => [...new Set(as.map(a => a.getAttribute('href')).filter(Boolean))]);
    const leaks = [], untitled = [], unfocused = [];
    for (const h of hrefs) {
      await page.evaluate(x => { location.hash = x; }, h);
      await page.waitForFunction(() => !document.querySelector('noema-inst-area .ia-loading') && !!document.querySelector('noema-inst-area main h1, noema-inst-area h1'), null, { timeout: 15000 }).catch(() => null);
      await wait(400);
      const t = await page.evaluate(() => document.querySelector('noema-inst-area')?.textContent || '');
      if (RAW.test(t)) leaks.push(h + ' → ' + (t.match(RAW) || [''])[0]);
      const head = await page.evaluate(() => document.querySelector('noema-inst-area h1')?.textContent?.trim() || '');
      if (!head || !(await page.title()).includes(head)) untitled.push(h);
      if (!(await page.evaluate(() => document.activeElement?.tagName === 'H1'))) unfocused.push(h);
    }
    ok(!leaks.length, `${who}: no raw id on ${hrefs.length} screens${leaks.length ? ' — ' + leaks.join(', ') : ''}`);
    ok(!untitled.length && (await page.title()).includes('·'), `${who}: every screen has a heading and the title names it (${await page.title()})`);
    ok(unfocused.length <= 1, `${who}: after a move the focus is on the screen's heading${unfocused.length ? ' — not: ' + unfocused.join(', ') : ''}`);
    await ctx.close();
  }
  {
    const inv = await fake.client(demo.people.owner).enrolCreateInvitation({ tenantId: demo.school.id, role: 'learner' }, { idempotencyKey: 'gate-newcomer' });
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.outsider });
    await page.waitForSelector('noema-inst-area .ia-join input[name="code"]', { timeout: 20000 });
    ok(true, 'a newcomer is asked for a code, not told they have no institution');
    await axe(page, 'a newcomer, 320 px');
    await page.fill('noema-inst-area .ia-join input[name="code"]', inv.code);
    await page.click('noema-inst-area .ia-join button');
    await page.waitForSelector('noema-inst-class-join input[name="displayName"]', { timeout: 15000 });
    await page.fill('noema-inst-class-join input[name="displayName"]', 'Nora Newcomer');
    await page.click('noema-inst-class-join button[type="submit"]');
    const home = await page.waitForSelector('noema-inst-home h1', { timeout: 15000 }).then(e => e.textContent(), () => '');
    ok(home === demo.school.name || /School|school|Σχολ/.test(home), `the newcomer lands in the institution (${home})`);
    const names = await fake.client(demo.people.owner).iamGetPeople({ tenantId: demo.school.id, personIds: [demo.people.outsider] });
    ok(names.items[0]?.displayName === 'Nora Newcomer', 'their name is the one they gave');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
