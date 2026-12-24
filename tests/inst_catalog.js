/* Gate of UI-3's pedagogy catalogue (docs/adr/055, 054): its home, an axis, a term with its correction form and the
   person's proposals, and search — in a real browser over noema-api in memory (tests/inst_harness.js: the demo school,
   with release 1.0.0 imported as the platform operator does, src/composition/inst-pedagogy-seed.ts).
     1 · a teacher at 320 px: the home (four families, 20 axes), an axis (cards, a chip), a term (tabs, the ⋮, a correction
         proposed and listed under My proposals), search (suggestions, ↓ and Enter opens a term; Show all groups by axis;
         a filter alone); nothing scrolls sideways and axe finds no serious or critical violation (WCAG 2.2 AA) on each;
     2 · the same screens at 1280 px;
     3 · the Teaching page's tile opens the catalogue; a learner opens a term from its link (everyone may read it);
     4 · the screens' words in en, el, ru, de, fr: translated (no key, not the English).
   Usage: node tests/inst_catalog.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (device scale 2) */
const path = require('path'), fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };

async function axe(page, what) {
  await wait(1200);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad) console.log(`     ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(x => x.target.join(' ')).join(' | ')} — ${v.help}`);
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const C = '#/inst/teaching/catalog';

async function walk(browser, url, fake, person, width) {
  const tag = String(width);
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 720 : 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await openInst(ctx, url, { fake, person, hash: C });
  // the home
  await page.waitForSelector('noema-inst-catalog-home .pc-axis', { timeout: 20000 }).catch(() => null);
  ok((await page.$$('noema-inst-catalog-home .pc-axis')).length === 20, `${tag}: the home lists the 20 axes`);
  ok((await page.$$('noema-inst-catalog-home .pc-family h2')).length === 4, `${tag}: in four families`);
  ok(await noSideways(page), `${tag}: the home — nothing scrolls sideways`);
  await axe(page, `${tag}: the home`);
  await shot(page, `catalog-home-${tag}`);
  // one axis
  await page.click('noema-inst-catalog-home .pc-axis[data-axis="planning-model"]');
  await page.waitForSelector('noema-inst-catalog-axis .pc-term', { timeout: 20000 }).catch(() => null);
  const all = (await page.$$('noema-inst-catalog-axis .pc-term')).length;
  await page.click('noema-inst-catalog-axis .pc-chip[data-sub="objective-taxonomy"]');
  const five = await page.waitForFunction(() => document.querySelectorAll('noema-inst-catalog-axis .pc-term').length === 5, null, { timeout: 5000 }).then(() => true, () => false);
  ok(all > 5 && five, `${tag}: an axis shows ${all} cards; the sub-axis chip narrows them to 5`);
  ok(await noSideways(page), `${tag}: the axis — nothing scrolls sideways`);
  await axe(page, `${tag}: the axis`);
  await shot(page, `catalog-axis-${tag}`);
  // one term
  await page.click('noema-inst-catalog-axis .pc-term[data-term="revised-bloom-taxonomy"]');
  await page.waitForSelector('noema-inst-catalog-term noema-tabs', { timeout: 20000 }).catch(() => null);
  ok(await noSideways(page), `${tag}: the term — nothing scrolls sideways`);
  await axe(page, `${tag}: the term`);
  await shot(page, `catalog-term-${tag}`);
  const tabs = await page.$$('noema-inst-catalog-term noema-tabs [role="tab"]');
  ok(tabs.length === 4, `${tag}: four tabs (${tabs.length})`);
  if (tabs[1]) { await tabs[1].click(); await wait(200); }
  await shot(page, `catalog-term-needs-${tag}`);
  // the ⋮: Suggest a correction opens the form below and focuses it
  await page.click('noema-inst-catalog-term .ia-menu-w > button');
  await page.click('noema-inst-catalog-term .pc-menu-fix');
  const focused = await page.waitForFunction(() => document.activeElement?.matches('noema-inst-catalog-term .pc-fix select[name="field"]'), null, { timeout: 5000 }).then(() => true, () => false);
  ok(focused, `${tag}: Suggest a correction from the ⋮ opens the form and focuses it`);
  await page.selectOption('noema-inst-catalog-term .pc-fix select[name="field"]', 'aliases');
  await page.fill('noema-inst-catalog-term .pc-fix textarea[name="proposed"]', 'Bloom, Anderson & Krathwohl, HOTS, LOTS, Bloom 2001');
  await page.fill('noema-inst-catalog-term .pc-fix textarea[name="reason"]', 'Teachers search for it by the year (' + tag + ').');
  ok(await noSideways(page), `${tag}: the form — nothing scrolls sideways`);
  await axe(page, `${tag}: the correction form`);
  await shot(page, `catalog-correct-${tag}`);
  await page.click('noema-inst-catalog-term .pc-send');
  const listed = await page.waitForSelector('noema-inst-catalog-term .pc-mine[open] .pc-prop', { timeout: 10000 }).then(() => true, () => false);
  ok(listed, `${tag}: the proposal is listed under My proposals`);
  const mine = await fake.client(person).pedagogyListMyCorrections({});
  ok(mine.items.some(p => p.field === 'aliases' && p.reason.includes(tag)), `${tag}: the server keeps the proposal`);
  await axe(page, `${tag}: my proposals`);
  await shot(page, `catalog-proposals-${tag}`);
  // search
  await go(page, C + '/search');
  await page.waitForSelector('noema-inst-catalog-search .pc-q', { timeout: 20000 }).catch(() => null);
  ok(!!(await page.$('noema-inst-catalog-search .pc-recent a')), `${tag}: search offers the term opened lately`);
  await page.click('noema-inst-catalog-search .pc-q');
  await page.keyboard.type('retriev');
  await page.waitForSelector('noema-inst-catalog-search .pc-sug-opt', { timeout: 10000 }).catch(() => null);
  const sugs = (await page.$$('noema-inst-catalog-search .pc-sug-opt')).length;
  ok(sugs > 0 && sugs <= 6, `${tag}: suggestions as you type (${sugs})`);
  ok(await noSideways(page), `${tag}: the suggestions — nothing scrolls sideways`);
  await axe(page, `${tag}: the suggestions`);
  await shot(page, `catalog-search-suggest-${tag}`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.waitForSelector('noema-inst-catalog-search .pc-hit', { timeout: 10000 }).catch(() => null);
  ok((await page.$$('noema-inst-catalog-search .pc-group')).length >= 2, `${tag}: Enter lists every match, grouped by axis`);
  await page.click('noema-inst-catalog-search .pc-filter-fold > summary');
  await page.selectOption('noema-inst-catalog-search .pc-f-family', 'teacher');
  await page.selectOption('noema-inst-catalog-search .pc-f-evidence', 'strong');
  await wait(600);
  ok(await noSideways(page), `${tag}: search with filters — nothing scrolls sideways`);
  await axe(page, `${tag}: search with filters`);
  await shot(page, `catalog-search-filters-${tag}`);
  await page.fill('noema-inst-catalog-search .pc-q', '');
  await page.keyboard.press('Enter');
  const alone = await page.waitForFunction(() => document.querySelectorAll('noema-inst-catalog-search .pc-hit').length > 0, null, { timeout: 10000 }).then(() => true, () => false);
  ok(alone, `${tag}: filters alone list the terms they let through`);
  await page.click('noema-inst-catalog-search .pc-clear');
  await page.fill('noema-inst-catalog-search .pc-q', 'POE');
  await page.waitForSelector('noema-inst-catalog-search .pc-sug-opt', { timeout: 10000 }).catch(() => null);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const opened = await page.waitForSelector('noema-inst-catalog-term h1', { timeout: 10000 }).then(e => e.textContent(), () => '');
  ok(/observe/i.test(opened || ''), `${tag}: ↓ and Enter open the suggestion (${(opened || '').trim()})`);
  await ctx.close();
}

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const seed = await import(pathToFileURL(path.join(ROOT, 'src/composition/inst-pedagogy-seed.ts')).href);
  await seed.seedPedagogyCatalog(fake);
  const browser = await chromium.launch();

  console.log('— 1 · a teacher, 320 px');
  await walk(browser, url, fake, demo.people.teacher, 320);
  console.log('— 2 · the owner, 1280 px');
  await walk(browser, url, fake, demo.people.owner, 1280);

  console.log('— 3 · the Teaching page’s tile, and a learner');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher, hash: '#/inst/teaching' });
    const tile = await page.waitForSelector('noema-inst-teach-home a[data-tile="catalog.home"]', { timeout: 20000 }).catch(() => null);
    const shown = await page.waitForFunction(() => /598/.test(document.querySelector('noema-inst-teach-home a[data-tile="catalog.home"]')?.textContent ?? ''), null, { timeout: 10000 }).then(() => true, () => false);
    ok(!!tile && shown, 'the Teaching page has the catalogue’s tile with its 598 terms');
    if (tile) await tile.click();
    ok(!!(await page.waitForSelector('noema-inst-catalog-home .pc-axis', { timeout: 20000 }).catch(() => null)), 'the tile opens the catalogue');
    await ctx.close();
    // every member may read the catalogue (ADR 055): a link to a term opens for a learner
    const lctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
    const lp = await openInst(lctx, url, { fake, person: demo.people.learners[0], hash: C + '/term/predict-observe-explain' });
    ok(!!(await lp.waitForSelector('noema-inst-catalog-term noema-tabs', { timeout: 20000 }).catch(() => null)), 'a learner opens a term from its link');
    await lctx.close();
  }

  console.log('— 4 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher, hash: C, lang });
    await page.waitForSelector('noema-inst-catalog-home .pc-axis', { timeout: 20000 }).catch(() => null);
    const words = sel => page.evaluate(s => [...document.querySelectorAll(s)].map(e => e.textContent.trim()).filter(Boolean), sel);
    const home = await words('noema-inst-catalog-home h1, noema-inst-catalog-home h2, noema-inst-catalog-home .pc-to-search span');
    await go(page, C + '/term/revised-bloom-taxonomy');
    await page.waitForSelector('noema-inst-catalog-term noema-tabs', { timeout: 20000 }).catch(() => null);
    await page.click('noema-inst-catalog-term .pc-fix > summary');
    const term = await words('noema-inst-catalog-term .pc-fix label > span, noema-inst-catalog-term .pc-fix label[for], noema-inst-catalog-term .pc-fix summary span, noema-inst-catalog-term .pc-mine summary span, noema-inst-catalog-term .pc-send span, noema-inst-catalog-term .pc-dl dt');
    const tabs = await page.evaluate(() => [...(document.querySelector('noema-inst-catalog-term noema-tabs')?.shadowRoot?.querySelectorAll('[role="tab"]') ?? [])].map(t => t.textContent.trim().replace(/\s*\d+$/, '')));
    await go(page, C + '/search');
    await page.waitForSelector('noema-inst-catalog-search .pc-filter-fold', { timeout: 20000 }).catch(() => null);
    const search = await words('noema-inst-catalog-search h1, noema-inst-catalog-search .pc-field > span, noema-inst-catalog-search .pc-all span, noema-inst-catalog-search .pc-filter-fold summary span');
    const all = [...home, ...term, ...tabs, ...search];
    const keyLike = all.filter(w => /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(w));
    if (lang === 'en') english = all;
    const SAME = new Set(['Name', 'Evidence', 'Filter', 'Optional', 'Release', 'Question']);
    const same = lang === 'en' ? [] : all.filter((w, i) => english && w === english[i] && !SAME.has(w));
    ok(!keyLike.length && !same.length && all.length > 25, `${lang}: ${all.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`);
    await ctx.close();
  }

  await browser.close();
  console.log(`\ninst_catalog: ${n - fails} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
