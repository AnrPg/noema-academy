/* Gate of UI-3's pedagogy catalogue (docs/adr/055, 054): its home, an axis, a term with its correction form and the
   person's proposals, and search — in a real browser over noema-api in memory (tests/inst_harness.js: the demo school,
   with release 1.2.0 imported as the platform operator does, src/composition/inst-pedagogy-seed.ts).
     1 · a teacher at 320 px: the home (four families, 20 axes), an axis (cards, a chip), a term (tabs, the ⋮, a correction
         proposed and listed under My proposals), search (suggestions, ↓ and Enter opens a term; Show all groups by axis;
         a filter alone); nothing scrolls sideways and axe finds no serious or critical violation (WCAG 2.2 AA) on each;
     2 · the same screens at 1280 px;
     3 · the Teaching page's tile opens the catalogue; a learner opens a term from its link (everyone may read it);
     4 · the screens' words in en, el, ru, de, fr: translated (no key, not the English); in de (a language the release
         has whole in 1.2.0), no text stands in for another language and no note shows;
     5 · round 1 (S3-06, S3-14, S3-09): an axis card's line is a whole sentence (never cut at ; or inside a quotation) and
         shows no markdown, a summary draws its strong words; the search's words and filters, the term's tab and an
         axis's chip are in the address (Back from a term shows the same results, a link opens the same tab); a malformed
         or unknown id says it is not in the catalogue, an outage says so, both with Try again;
     6 · a release whose term lacks its German texts: in de they show in English with lang="en", and a quiet note says so.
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
    {
      const note = await page.$eval('noema-inst-catalog-term .pc-fallback', e => e.dataset.langs).catch(() => null);
      const foreign = await page.$$eval('noema-inst-catalog-term h1 [lang], noema-inst-catalog-term .pc-summary [lang], noema-inst-catalog-term .pc-facts [lang]', es => es.map(e => e.getAttribute('lang')));
      ok(note === null && !foreign.some(l => l !== lang), `${lang}: every text in the reader's language, no note (${note})`);
    }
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

  console.log('— 5 · lines, addresses and failures (round 1)');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher, hash: C + '/axis/technique' });
    await page.waitForSelector('noema-inst-catalog-axis .pc-term', { timeout: 20000 }).catch(() => null);
    const line = id => page.$eval(`noema-inst-catalog-axis .pc-term[data-term="${id}"] .pc-line`, e => e.textContent.trim()).catch(() => '');
    const clar = await line('clarification-request');
    ok(/\("Sorry\? What do you mean\?"\)/.test(clar) && /\.$/.test(clar), `a line keeps its quotation whole and ends at a sentence (${clar})`);
    const back = await line('back-translation');
    ok(/original\.$/.test(back), `a line is not cut at ; (${back})`);
    const lines = await page.$$eval('noema-inst-catalog-axis .pc-line', es => es.map(e => e.textContent));
    ok(lines.length > 20 && !lines.some(t => /\*\*/.test(t)), `no card line shows markdown (${lines.length} lines)`);
    // a chip goes into the address
    const chip = await page.$('noema-inst-catalog-axis .pc-chip:not([data-sub="all"])');
    const sub = chip ? await chip.getAttribute('data-sub') : '';
    if (chip) await chip.click();
    ok(!!sub && (await page.evaluate(sb => location.hash.includes('sub=' + sb), sub)), `the axis's chip is in the address (sub=${sub})`);
    // a summary's **strong** words are drawn, not shown as stars
    await go(page, C + '/term/articulatory-demonstration');
    await page.waitForSelector('noema-inst-catalog-term .pc-summary', { timeout: 20000 }).catch(() => null);
    const sum = await page.$eval('noema-inst-catalog-term .pc-summary', e => ({ text: e.textContent, strong: e.querySelectorAll('strong').length })).catch(() => ({ text: '', strong: 0 }));
    ok(sum.strong > 0 && !/\*\*/.test(sum.text), `a summary draws its strong words (${sum.strong} <strong>, no **)`);
    // the term's tab is in the address, and a link with it opens that tab
    const tabs = await page.$$('noema-inst-catalog-term noema-tabs [role="tab"]');
    if (tabs[1]) await tabs[1].click();
    await wait(200);
    ok(await page.evaluate(() => /[?&]tab=needs\b/.test(location.hash)), 'a tab chosen is in the address (?tab=needs)');
    const tabHash = await page.evaluate(() => location.hash);
    await go(page, C);
    await page.waitForSelector('noema-inst-catalog-home .pc-axis', { timeout: 20000 }).catch(() => null);
    await go(page, tabHash);
    await page.waitForFunction(() => document.querySelector('noema-inst-catalog-term h1')?.textContent.trim().length > 0, null, { timeout: 20000 }).catch(() => null);
    await wait(300);
    const sel = await page.$$eval('noema-inst-catalog-term noema-tabs [role="tab"]', ts => ts.findIndex(t => t.getAttribute('aria-selected') === 'true')).catch(() => -1);
    ok(sel === 1, `the address opens the same tab (tab ${sel})`);
    // search: words and filters in the address; Back from a term shows the same results
    await go(page, C + '/search');
    await page.waitForSelector('noema-inst-catalog-search .pc-q', { timeout: 20000 }).catch(() => null);
    await page.fill('noema-inst-catalog-search .pc-q', 'retriev');
    await page.click('noema-inst-catalog-search .pc-all');
    await page.waitForSelector('noema-inst-catalog-search .pc-hit', { timeout: 10000 }).catch(() => null);
    await page.click('noema-inst-catalog-search .pc-filter-fold > summary');
    await page.selectOption('noema-inst-catalog-search .pc-f-family', 'learner');
    await wait(600);
    const hash = await page.evaluate(() => location.hash);
    ok(/[?&]q=retriev\b/.test(hash) && /[?&]family=learner\b/.test(hash), `the words and the filter are in the address (${hash})`);
    const hits = await page.$$eval('noema-inst-catalog-search .pc-hit', es => es.map(e => e.dataset.term));
    if (hits[0]) await page.click(`noema-inst-catalog-search .pc-hit[data-term="${hits[0]}"]`);
    await page.waitForSelector('noema-inst-catalog-term h1', { timeout: 10000 }).catch(() => null);
    await page.goBack();
    await page.waitForFunction(() => document.querySelectorAll('noema-inst-catalog-search .pc-hit').length > 0, null, { timeout: 10000 }).catch(() => null);
    const again = await page.$$eval('noema-inst-catalog-search .pc-hit', es => es.map(e => e.dataset.term));
    const box = await page.$eval('noema-inst-catalog-search .pc-q', e => e.value).catch(() => '');
    const fam = await page.$eval('noema-inst-catalog-search .pc-f-family', e => e.value).catch(() => '');
    ok(hits.length > 0 && again.join() === hits.join() && box === 'retriev' && fam === 'learner', `Back from a term shows the same results (${again.length} hits, "${box}", ${fam})`);
    // failures: a malformed id, an unknown one, an outage — each with Try again
    for (const [to, tag, what] of [
      [C + '/axis/no-such-axis', 'noema-inst-catalog-axis', 'a malformed axis'],
      [C + '/term/no-such-term', 'noema-inst-catalog-term', 'an unknown term'],
    ]) {
      await go(page, to);
      const f = await page.waitForSelector(`${tag} .pc-failed`, { timeout: 20000 }).then(e => e.getAttribute('data-failure'), () => '');
      const retry = !!(await page.$(`${tag} .pc-failed .pc-retry`));
      const home = !!(await page.$(`${tag} .pc-failed .pc-to-home`));
      const text = await page.$eval(`${tag} .pc-failed p`, e => e.textContent).catch(() => '');
      ok(f === 'missing' && retry && home && !/form/i.test(text), `${what}: not in the catalogue, with Try again and the way home (${f}: ${text})`);
    }
    await page.route(/\/v1\/pedagogy\/get-axis/, r => r.fulfill({ status: 503, body: 'down' }));
    await go(page, C + '/axis/technique');
    const off = await page.waitForSelector('noema-inst-catalog-axis .pc-failed', { timeout: 30000 }).then(e => e.getAttribute('data-failure'), () => '');
    ok(off === 'offline' && !!(await page.$('noema-inst-catalog-axis .pc-failed .pc-retry')), `an outage says the catalogue cannot be reached, with Try again (${off})`);
    await page.unroute(/\/v1\/pedagogy\/get-axis/);
    await page.click('noema-inst-catalog-axis .pc-failed .pc-retry');
    ok(!!(await page.waitForSelector('noema-inst-catalog-axis .pc-term', { timeout: 20000 }).catch(() => null)), 'Try again reads it once the server answers');
    // an outage on the search (its filters and its results both fail): said once, with one Try again (S3R3-12)
    await page.route(/\/v1\/pedagogy\/(search-terms|list-axes)/, r => r.fulfill({ status: 503, body: 'down' }));
    await go(page, C + '/search?q=feedback');
    await page.waitForSelector('noema-inst-catalog-search .pc-failed', { timeout: 30000 }).catch(() => null);
    await wait(1500);
    const outage = await page.$$eval('noema-inst-catalog-search .pc-failed', es => es.length);
    const retries = await page.$$eval('noema-inst-catalog-search .pc-retry', es => es.length);
    ok(outage === 1 && retries === 1, `a search during an outage says it once, with one Try again (${outage} messages, ${retries} Try again)`);
    await page.unroute(/\/v1\/pedagogy\/(search-terms|list-axes)/);
    await page.click('noema-inst-catalog-search .pc-retry');
    ok(!!(await page.waitForSelector('noema-inst-catalog-search .pc-hit', { timeout: 20000 }).catch(() => null)), '… and Try again reads the filters and the results again');
    ok((await page.$$('noema-inst-catalog-search h1')).length === 1, 'the search keeps its one heading');
    await ctx.close();
  }

  console.log('— 6 · a text not in the reader’s language');
  {
    const r = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.2.0.json'), 'utf8'));
    const t = r.terms.find(x => x.id === 'revised-bloom-taxonomy');
    delete t.name.de;
    delete t.summary.de;
    r.version = '99.0.0';
    await fake.client('pedagogy-operator', true).pedagogyImportRelease({ release: r });
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher, hash: C + '/term/revised-bloom-taxonomy', lang: 'de' });
    await page.waitForSelector('noema-inst-catalog-term .pc-summary', { timeout: 20000 }).catch(() => null);
    const note = await page.$eval('noema-inst-catalog-term .pc-fallback', e => ({ langs: e.dataset.langs, text: e.textContent.trim() })).catch(() => null);
    const h1 = await page.$eval('noema-inst-catalog-term h1 [lang]', e => e.getAttribute('lang')).catch(() => '');
    const sum = await page.$eval('noema-inst-catalog-term .pc-summary [lang]', e => e.getAttribute('lang')).catch(() => '');
    ok(h1 === 'en' && sum === 'en', `de: the name and the summary in English carry lang="en" (${h1}, ${sum})`);
    ok(!!note && note.langs === 'en' && /Englisch/.test(note.text), `de: a quiet note names the language that stands in (${note && note.text})`);
    await axe(page, 'de: the term with a note');
    await ctx.close();
  }

  await browser.close();
  console.log(`\ninst_catalog: ${n - fails} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
