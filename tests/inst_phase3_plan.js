/* Gate of the lesson-planning screens of UI-3 (docs/adr/054 §Teaching, 060, 061, 064): the Teaching page and lesson
   plans in a real browser over noema-api in memory (tests/inst_harness.js), on the plan demo
   (src/composition/inst-plan-seed.ts).
     1 · a teacher at 320 px: the Teaching page (under More), my lesson plans (a filter, a new plan), the editor (four
         tabs; the check with a fix that opens the phases), the three steps of the pedagogy (any step at any time), outcomes
         and coverage (framework first), Claude's draft beside the plan (Take / Keep mine on every part, then Save), a set
         of three predictions one at a time and the table after the lesson, the policy with "Why this?" and the coverage
         fold — each fits (nothing scrolls sideways) and axe finds no serious or critical violation (WCAG 2.2 AA);
     2 · the same screens at 1280 px: drawn, axe;
     3 · the words of the editor, the draft review, the predictions and the policy in en, el, ru, de, fr: no key, nothing
         left in English.
   Usage: node tests/inst_phase3_plan.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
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

async function axe(page, what) {
  await wait(800);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad) console.log(`     ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(x => x.target.join(' ')).join(' | ')} — ${v.help}`);
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
// nothing scrolls sideways, and no field or button of the screen reaches past the window's edge (a wide select in a card)
const noSideways = page => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > w + 1) return false;
  return [...document.querySelectorAll('noema-inst-area .ia-outlet select, noema-inst-area .ia-outlet input, noema-inst-area .ia-outlet button')].every(e => e.getBoundingClientRect().right <= w + 1);
});
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };
const go = async (page, hash, sel) => {
  await page.evaluate(h => { location.hash = h; }, hash);
  return page.waitForSelector(sel, { timeout: 20000 }).then(() => true, () => false);
};
const until = (page, f, arg) => page.waitForFunction(f, arg, { timeout: 15000 }).then(() => true, () => false);
let width = 320;
/** a screen opened, fits at this width and passes axe */
async function check(page, hash, sel, what) {
  ok(await go(page, hash, sel), `${what}: drawn`);
  ok(await noSideways(page), `${what}: nothing scrolls sideways`);
  await axe(page, what);
  await shot(page, `${width}-${what.replace(/[^a-z0-9]+/gi, '-')}`);
}
const text = (page, sel = 'main') => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' '));

(async () => {
  const url = await appUrl(ROOT);
  const F = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const S = await import(pathToFileURL(path.join(SRC, 'composition/inst-plan-seed.ts')).href);
  const fake = F.fakeInstitutions();
  const demo = await S.seedPlanDemo(fake);
  const P = demo.people;
  const plan = id => `#/inst/teaching/plans/${id}`;
  const browser = await chromium.launch();
  const sized = w => browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 720 }, deviceScaleFactor: SHOTS ? 2 : 1 });

  console.log('— 1 · a teacher, 320 px');
  {
    const ctx = await sized(320);
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
    await check(page, '#/inst/teaching', 'noema-inst-teach-home .lp-tile', 'the Teaching page');
    ok(/1 draft by Claude to review/.test(await text(page)), 'the Teaching page: Claude’s draft waits for review');

    await check(page, '#/inst/teaching/plans', 'noema-inst-teach-plans [data-kind]', 'my lesson plans');
    ok(/Fractions 1.*Published/.test(await text(page)), 'each plan with its status');
    await page.click('noema-inst-teach-plans [data-show="ai"]');
    ok(await until(page, () => document.querySelectorAll('noema-inst-teach-plans [data-kind]').length === 1), 'the filter shows Claude’s draft alone');
    await page.click('noema-inst-teach-plans .ia-head button[aria-expanded]');
    await page.waitForSelector('noema-inst-teach-plans form', { timeout: 5000 });
    ok(await noSideways(page), 'the new plan form fits');
    await axe(page, 'my lesson plans with the new plan form');
    await page.fill('noema-inst-teach-plans input[name="title"]', 'Fractions 3');
    await page.fill('noema-inst-teach-plans input[name="minutes"]', '40');
    await page.click('noema-inst-teach-plans form button[type="submit"]');
    ok(await page.waitForSelector('noema-inst-teach-plan h1', { timeout: 15000 }).then(e => e.textContent(), () => '') === 'Fractions 3', 'the new plan opens in the editor');

    await check(page, plan(demo.draft.id) + '?tab=check', 'noema-inst-teach-plan #lp-check .ia-card', 'the plan editor, check');
    ok(/40 of 45 minutes/.test(await text(page, 'noema-inst-teach-plan #lp-check')), 'the check: the phases are short of the lesson');
    await page.click('noema-inst-teach-plan #lp-check button:has-text("Open the phases")');
    ok(await until(page, () => document.querySelector('noema-inst-teach-plan noema-tabs')?.getAttribute('selected') === 'phases'), 'its fix opens the phases');
    ok(await noSideways(page), 'the phases fit');
    await axe(page, 'the plan editor, phases');
    await shot(page, '320-the-plan-editor-phases');

    await check(page, plan(demo.draft.id) + '/pedagogy', 'noema-inst-teach-pedagogy .lp-step', 'choosing the pedagogy, step 1');
    await page.click('noema-inst-teach-pedagogy .lp-step >> nth=2');
    ok(await until(page, () => !!document.querySelector('noema-inst-teach-pedagogy .lp-chip')), 'step 3 opens at once (any step at any time)');
    ok(await noSideways(page), 'step 3 fits');
    await axe(page, 'choosing the pedagogy, step 3');
    await shot(page, '320-choosing-the-pedagogy-step-3');
    await page.click('noema-inst-teach-pedagogy .lp-step >> nth=1');
    ok(await until(page, () => /Locked/.test(document.querySelector('noema-inst-teach-pedagogy')?.textContent || '')), 'step 2: what the template fixes');
    await shot(page, '320-choosing-the-pedagogy-step-2');

    await check(page, '#/inst/teaching/outcomes', 'noema-inst-teach-outcomes [data-covered]', 'outcomes and coverage');
    ok((await page.$$('noema-inst-teach-outcomes [data-covered="true"]')).length === 1, 'FR.1 is covered by the published plan');
    await page.click('noema-inst-teach-outcomes [data-covered="false"] .lp-mapbtn');
    await page.waitForSelector('noema-inst-teach-outcomes .lp-mapform', { timeout: 5000 });
    ok(await noSideways(page), 'the fix of an uncovered outcome fits');
    await axe(page, 'outcomes with a fix open');

    await check(page, plan(demo.ai.id) + '/draft', 'noema-inst-teach-draft .lp-part', 'Claude’s draft beside your plan');
    ok(/Nothing reaches your learners until you publish it/.test(await text(page)), 'the draft says nothing reaches learners before a person publishes');
    const parts = await page.$$('noema-inst-teach-draft .lp-part');
    for (const [i, p] of parts.entries()) await (await p.$(i === 0 ? '.lp-keep' : '.lp-take')).click();
    ok(await until(page, () => !document.querySelector('noema-inst-teach-draft .lp-savedraft')?.disabled), 'Save opens once every part is decided');
    await shot(page, '320-claude-s-draft-decided');
    await page.click('noema-inst-teach-draft .lp-savedraft');
    ok(await until(page, () => document.querySelector('noema-inst-teach-draft .lp-toplan')?.classList.contains('lp-main')), 'saved into the draft; next: check and publish');

    await check(page, plan(demo.published.id) + '/predict', 'noema-inst-teach-predict .lp-calib', 'predictions after the lesson');
    ok(/80%.*100%.*20 points low/.test(await text(page, 'noema-inst-teach-predict tr[data-q="maths-s01/q1"]')), 'yours, the class’s and the gap');
    ok(await page.$eval('noema-inst-teach-predict thead', e => getComputedStyle(e).display === 'none'), 'on a phone each question is a card');
    await check(page, plan(demo.draft.id) + '/predict', 'noema-inst-teach-predict .lp-walkgo', 'predictions before the lesson');
    await page.click('noema-inst-teach-predict .lp-walkgo');
    for (const v of ['70', '50', '90']) {
      await page.fill('noema-inst-teach-predict .lp-walk input', v);
      if (v === '70') { ok(await noSideways(page), 'one question at a time fits'); await axe(page, 'one question at a time'); await shot(page, '320-predictions-one-at-a-time'); }
      await page.click('noema-inst-teach-predict .lp-walk .lp-next, noema-inst-teach-predict .lp-walk .lp-saveset');
    }
    ok(await until(page, () => !document.querySelector('noema-inst-teach-predict .lp-walk') && document.querySelectorAll('noema-inst-teach-predict tr[data-q] input').length === 0), 'a set of three saved; the table shows them');

    await check(page, plan(demo.draft.id) + '/policy', 'noema-inst-teach-policy .lp-move', 'the pedagogy policy');
    await page.click('noema-inst-teach-policy .lp-move .lp-whybtn');
    ok(await until(page, () => /level \d of 7/.test(document.querySelector('noema-inst-teach-policy .lp-why')?.textContent || '')), '“Why this?”: the term, the rule and its level');
    await page.click('noema-inst-teach-policy .lp-cov summary');
    ok(await noSideways(page), 'the lines and the coverage fold fit');
    await axe(page, 'the policy with “Why this?” and the coverage');
    await shot(page, '320-the-pedagogy-policy-open');
    await ctx.close();
  }

  console.log('— 2 · a teacher, 1280 px');
  {
    width = 1280;
    fake.setNow(fake.now() + 60_000);
    const ctx = await sized(1280);
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
    await check(page, '#/inst/teaching', 'noema-inst-teach-home .lp-tile', 'the Teaching page');
    await check(page, '#/inst/teaching/plans', 'noema-inst-teach-plans [data-kind]', 'my lesson plans');
    await check(page, plan(demo.draft.id), 'noema-inst-teach-plan #lp-phases', 'the plan editor');
    await check(page, plan(demo.draft.id) + '?tab=outcomes', 'noema-inst-teach-plan #lp-outcomes', 'the plan editor, outcomes');
    await check(page, plan(demo.draft.id) + '?tab=check', 'noema-inst-teach-plan #lp-check .ia-card', 'the plan editor, check');
    await check(page, plan(demo.draft.id) + '/pedagogy', 'noema-inst-teach-pedagogy .lp-step', 'choosing the pedagogy');
    await check(page, '#/inst/teaching/outcomes', 'noema-inst-teach-outcomes [data-covered]', 'outcomes and coverage');
    await check(page, plan(demo.ai.id) + '/draft', 'noema-inst-teach-draft .lp-part', 'Claude’s draft beside your plan');
    await check(page, plan(demo.published.id) + '/predict', 'noema-inst-teach-predict .lp-calib', 'predictions');
    await check(page, plan(demo.draft.id) + '/policy', 'noema-inst-teach-policy .lp-move', 'the pedagogy policy');
    await ctx.close();
  }

  console.log('— 3 · the words in five languages');
  const views = [
    { what: 'the plan editor', hash: plan(demo.draft.id) + '?tab=check', sel: 'noema-inst-teach-plan #lp-check .ia-card' },
    { what: 'choosing the pedagogy', hash: plan(demo.draft.id) + '/pedagogy', sel: 'noema-inst-teach-pedagogy .lp-step' },
    { what: 'the draft review', hash: plan(demo.ai.id) + '/draft', sel: 'noema-inst-teach-draft .lp-part' },
    { what: 'predictions', hash: plan(demo.published.id) + '/predict', sel: 'noema-inst-teach-predict .lp-calib' },
    { what: 'the policy', hash: plan(demo.draft.id) + '/policy', sel: 'noema-inst-teach-policy .lp-move' },
  ];
  const english = {};
  // the catalogue's names (terms, templates) come from the catalogue in the languages it has, not from the app's words
  const release = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library/pedagogy/1.1.0.json'), 'utf8'));
  const CATALOGUE = new Set([...release.terms, ...release.templates].map(x => x.name?.en).filter(Boolean));
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    // a minute between the languages: the fake's clock stands still, and noema-api allows a person 600 calls a minute
    fake.setNow(fake.now() + 60_000);
    const ctx = await sized(1280);
    const page = await openInst(ctx, url, { fake, person: P.teacher, lang });
    for (const v of views) {
      await go(page, v.hash, v.sel);
      const words = await page.evaluate(() => {
        const root = document.querySelector('noema-inst-area .ia-outlet');
        if (!root) return [];
        const out = [];
        for (const el of root.querySelectorAll('h1.lp-h, h2, h3, dt, thead th, button span, summary span, label > span, .ia-pill, noema-tip')) {
          const t = (el.tagName === 'NOEMA-TIP' ? el.getAttribute('topic') : [...el.childNodes].find(x => x.nodeType === 3 && x.textContent.trim())?.textContent || el.textContent || '').trim();
          if (t) out.push(t);
        }
        for (const tabs of root.querySelectorAll('noema-tabs')) for (const t of tabs.shadowRoot?.querySelectorAll('[role="tab"] span') || []) if (t.textContent.trim()) out.push(t.textContent.trim().replace(/\s*\(\d+\)$/, ''));
        return out;
      });
      const keyLike = words.filter(w => /^inst\.|^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(w));
      if (lang === 'en') english[v.what] = words;
      // the demo's own words (plan and phase titles, exercise codes) are the same in every language
      // and words that are the same in a language (de, fr: Phase, Minutes; de: Hybrid; fr: Question)
      const DEMO_WORDS = /Fractions|Warm-up|Recall|Compare|Add|Check|Exit ticket|maths-s01|Claude/;
      const SAME = /^(Phases?( \d+)?|Minutes|Hybrid|Question)$/;
      const same = lang === 'en' ? [] : words.filter(w => (english[v.what] || []).includes(w) && /[a-z]{4}/i.test(w) && !DEMO_WORDS.test(w) && !SAME.test(w) && !CATALOGUE.has(w));
      ok(words.length > 3 && !keyLike.length && !same.length, `${lang}, ${v.what}: ${words.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`);
    }
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
