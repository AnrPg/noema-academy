/* Gate of the lesson-planning screens of UI-3 (docs/adr/054 §Teaching, 060, 061, 064): the Teaching page and lesson
   plans in a real browser over noema-api in memory (tests/inst_harness.js), on the plan demo
   (src/composition/inst-plan-seed.ts).
     1 · a teacher at 320 px: the Teaching page (the Teaching section's Overview), my lesson plans (a filter, a new
         plan), the editor (four tabs; the check with a fix that opens the phases), the three steps of the pedagogy (any
         step at any time), outcomes and coverage (framework first), Claude's draft beside the plan (Take / Keep mine on every part, then Save), a set
         of three predictions one at a time and the table after the lesson, the policy with "Why this?" and the coverage
         fold — each fits (nothing scrolls sideways) and axe finds no serious or critical violation (WCAG 2.2 AA);
     2 · the same screens at 1280 px: drawn, axe;
     3 · the words of the editor, the draft review, the predictions and the policy in en, el, ru, de, fr: no key, nothing
         left in English;
     4 · the fixes of the phase-3 review, round 1, at 320 px: the editor's tabs on one row (S3-17); unsaved phases said,
         saved with an outcome change, kept across a visit elsewhere (S3-02); minutes checked with their own message
         (S3-15); exercises by name and picked by name (S3-03); Claude's draft reviewed before it can be published, and
         every publish asking first and saying it is final (S3-01); the draft review's Take all and its headings (S3-07,
         S3-18); another template used only by "Use this template" (S3-10); a wrong address saying "not found" with Try
         again on every planning screen (S3-09); the list's date said to be the last change (S3-19);
     5 · the Teaching section of the workspace (ADR 073) at 320 and 1280 px: every Teaching screen (plans, editor,
         pedagogy, predictions, policy, draft review, outcomes, catalogue home/axis/term/search, training
         home/rehearse/practice/profile/suggestions) keeps the section selected in the rail or the foot bar ("More"
         standing for it on a phone), its four sub-tabs with Overview first and its own current, one heading and no bar
         of its own; the tiles never repeat their number and the outcomes tile counts what it opens (S3-11); a manager's
         plans open on their own, All in the school with each author, and another teacher's draft by Claude is not
         theirs to publish, on the screen and on the server (S3-08).
     6 · the dead ends of a plan (S3-05) at 320 px: the title and minutes changed in the editor's head (each checked with
         its own message), Duplicate (its title in the person's language, the class), Archive and Unarchive (the list's
         Archived filter), Delete draft asking first and naming what is lost, and "Archive <the plan compared>" after a
         draft review is saved; in Greek too.
     7 · round 3 of the review at 320 px: Claude's draft not yet published offers no Duplicate nor Archive and says why,
         the server refuses the copy (S3R3-01); its head says "review" once (S3R3-14); unsaved phases outlive a save
         elsewhere, said on the draft review and kept with keep / copy / take the saved (S3R3-02), asked once, and a
         save or a discard while the question waits never brings edits back (R4-02); "Compare with" lists
         the person's own drafts and published plans (R4-10), none by default, and offers to archive nothing unrelated (S3R3-04); a review kept at a
         revision is asked again once someone else changed the draft (S3R3-11); the owner on a teacher's draft is told
         who publishes it and goes "Back to the plan" (S3R3-07); Rehearse lists the owner's own plans only (S3R3-06).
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
  // from the top of the page: on a phone the sticky top bar comes back over the content on any scroll up (frame.ts), and
  // axe would judge whatever lies under it at that moment as an obscured target (phase-3 review S1R3-02: Playwright 1.66’s Chromium
  // scrolls before a click where 1.63 did not, leaving the framework picker under the bar)
  await page.evaluate(() => window.scrollTo(0, 0));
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
    ok(/(^|\s)1\s*draft by Claude to review/.test(await text(page)), 'the Teaching page: Claude’s draft waits for review');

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
  // the catalogue's names (terms, templates, axes) come from the catalogue in the languages it has, not from the app's
  // words (fr: the axis "Technique"; the draft review sets nothing beside the draft by default, so it names every axis)
  const release = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library/pedagogy/1.3.0.json'), 'utf8'));
  const CATALOGUE = new Set([...release.terms, ...release.templates, ...release.axes].map(x => x.name?.en).filter(Boolean));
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
      const DEMO_WORDS = /Fractions|Warm-up|Recall|Compare|Add|Check|Exit ticket|maths-s01|Claude|\(q\d\)/;
      const SAME = /^(Phases?( \d+)?|Minutes|Hybrid|Question)$/;
      const same = lang === 'en' ? [] : words.filter(w => (english[v.what] || []).includes(w) && /[a-z]{4}/i.test(w) && !DEMO_WORDS.test(w) && !SAME.test(w) && !CATALOGUE.has(w));
      ok(words.length > 3 && !keyLike.length && !same.length, `${lang}, ${v.what}: ${words.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`);
    }
    await ctx.close();
  }

  console.log('— 4 · the fixes of review round 1, a teacher at 320 px');
  {
    width = 320;
    fake.setNow(fake.now() + 60_000);
    const T = fake.client(P.teacher);
    const make = title => T.planCreateLessonPlan({
      tenantId: demo.school.id, classId: demo.classId, title, minutes: 45, outcomes: [demo.outcomes['FR.1']],
      phases: [
        { title: 'Start', minutes: 20, outcomes: [demo.outcomes['FR.1']], items: [{ subject: 'maths-s01', item: 'q1', title: 'Which is bigger: 1/2 or 1/4?', dims: [] }] },
        { title: 'Practise', minutes: 25, items: [{ subject: 'maths-s01', item: 'q5', dims: [] }] },
      ],
    });
    const fresh = await make('Round 1 edits');
    const ctx = await sized(320);
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
    const ed = 'noema-inst-teach-plan';

    // S3-17: four tabs, one row
    ok(await go(page, plan(fresh.id), `${ed} #lp-phases .lp-phase`), 'a fresh plan opens in the editor');
    ok(await page.$eval(`${ed} noema-tabs`, t => new Set([...t.shadowRoot.querySelectorAll('[role="tab"]')].map(b => Math.round(b.getBoundingClientRect().top))).size === 1), 'S3-17: the four tabs sit on one row at 320 px');
    ok(await page.$eval(`${ed} noema-tabs`, t => [...t.shadowRoot.querySelectorAll('[role="tab"]')].every(b => (b.textContent || '').trim().length > 0)), 'S3-17: every tab keeps its words as its name');

    // S3-03: exercises by name, the id small beside it; a new one picked by name
    await page.click(`${ed} #lp-phases .lp-phase >> nth=0 >> summary`);
    ok(/Which is bigger: 1\/2 or 1\/4\? q1/.test(await text(page, `${ed} #lp-phases .lp-phase`)), 'S3-03: an exercise shows its name, its id small beside it');
    ok(await until(page, s => !!document.querySelector(s), `${ed} #lp-phases .lp-phase select[name="pick"] option[value="0"]`), 'S3-03: the exercises the plans and the class know are offered');
    const pickText = await page.$eval(`${ed} #lp-phases .lp-phase select[name="pick"]`, s => [...s.options].map(o => o.textContent.trim()).join(' | '));
    ok(/What does 3\/4 mean\? \(q3\)/.test(pickText) && /Another exercise/.test(pickText), 'S3-03: … by name, with “Another exercise…” for one given by hand');
    const q3 = await page.$eval(`${ed} #lp-phases .lp-phase select[name="pick"]`, s => [...s.options].find(o => /\(q3\)/.test(o.textContent)).value);
    await page.selectOption(`${ed} #lp-phases .lp-phase >> nth=0 >> select[name="pick"]`, q3);
    await page.click(`${ed} #lp-phases .lp-phase >> nth=0 >> form.lp-additem button[type="submit"]`);
    ok(await until(page, s => /What does 3\/4 mean\? q3/.test(document.querySelector(s)?.textContent || ''), `${ed} #lp-phases .lp-phase`), 'S3-03: the exercise picked is added by its name');

    // S3-02: the unsaved line; an outcome change saves the phases with it
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-unsaved`), 'S3-02: unsaved changes to the phases are said above the tabs');
    ok(await page.$eval(`${ed} .lp-unsaved`, e => !!e.querySelector('.lp-saveedits') && !!e.querySelector('.lp-discard')), 'S3-02: … with Save and Discard');
    await page.fill(`${ed} #lp-phases input[name="title"] >> nth=0`, 'Start EDITED');
    await shot(page, '320-round1-unsaved');
    ok(await noSideways(page), 'S3-02: the editor with unsaved changes fits');
    await axe(page, 'the editor with unsaved changes');
    await page.click(`${ed} noema-tabs [data-id="outcomes"]`);
    await page.click(`${ed} #lp-outcomes .ia-card button:has-text("Remove")`);
    ok(await until(page, s => !document.querySelector(s), `${ed} .lp-unsaved`), 'S3-02: removing an outcome saved, and nothing is left unsaved');
    let saved = await T.planGetLessonPlan({ tenantId: demo.school.id, planId: fresh.id });
    ok(saved.phases[0].title === 'Start EDITED' && saved.phases[0].items.some(i => i.item === 'q3' && i.title === 'What does 3/4 mean?') && !saved.outcomes.length, 'S3-02: the phase edits were saved with the outcome change, not dropped');

    // S3-02: going elsewhere and back keeps the unsaved phases
    await page.click(`${ed} noema-tabs [data-id="phases"]`);
    await page.fill(`${ed} #lp-phases input[name="title"] >> nth=1`, 'Practise LATER');
    ok(await go(page, '#/inst/teaching/plans', 'noema-inst-teach-plans [data-kind]'), 'the list opens with changes unsaved');
    ok(/changed \w+ \d+|changed \d+ \w+/.test(await text(page, 'noema-inst-teach-plans .lp-plans')), 'S3-19: the list says its date is the last change');
    ok(await go(page, plan(fresh.id), `${ed} .lp-unsaved`), 'S3-02: back in the editor, the unsaved changes are back');
    ok(/are back/.test(await text(page, `${ed} .lp-unsaved`)) && (await page.$eval(`${ed} #lp-phases input[name="title"] >> nth=1`, e => e.value).catch(() => '')) === 'Practise LATER', 'S3-02: … with what was typed');

    // S3-15: minutes
    await page.fill(`${ed} #lp-phases input[name="minutes"] >> nth=1`, '');
    ok(await page.$eval(`${ed} #lp-phases input[name="minutes"] >> nth=1`, e => e.getAttribute('aria-invalid') === 'true' && !!document.getElementById(e.getAttribute('aria-describedby') || '-')).catch(() => false), 'S3-15: an empty minutes field is marked invalid, with its message');
    ok(/Whole minutes from 1 to 600/.test(await text(page, `${ed} #lp-phases`)), 'S3-15: … “Whole minutes from 1 to 600.”');
    await page.click(`${ed} .lp-saveedits`);
    ok(await until(page, s => /Each phase needs a title and whole minutes/.test(document.querySelector(s)?.textContent || ''), ed), 'S3-15: Save says what to fix and sends nothing');
    await page.fill(`${ed} #lp-phases input[name="minutes"] >> nth=1`, '25');
    await page.click(`${ed} .lp-saveedits`);
    ok(await until(page, s => !document.querySelector(s), `${ed} .lp-unsaved`), 'S3-15: whole minutes save');

    // S3-01: every publish asks first, naming the class, and says it is final
    ok(await until(page, s => !document.querySelector(s)?.disabled, `${ed} .lp-publish`), 'the fresh plan may be published');
    await page.click(`${ed} .lp-publish`);
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-confirm`), 'S3-01: Publish asks first');
    const ask = await text(page, `${ed} .lp-confirm`);
    ok(/learners of Maths B will see this plan/i.test(ask) && /can’t be changed or taken back/.test(ask), 'S3-01: … who will see it, and that it is final');
    ok(await noSideways(page), 'S3-01: the question fits');
    await axe(page, 'the publish question');
    await shot(page, '320-round1-publish-ask');
    await page.click(`${ed} .lp-confirmpublish`);
    ok(await until(page, s => !document.querySelector(s), `${ed} .lp-publish`), 'S3-01: confirmed, the plan is published');
    saved = await T.planGetLessonPlan({ tenantId: demo.school.id, planId: fresh.id });
    ok(saved.status === 'published', 'S3-01: … on the server');

    // S3-01: Claude's draft — no publish before its review, then it asks too
    const ai2 = (await T.planDraftWithAi({ tenantId: demo.school.id, classId: demo.classId, title: 'Round 1 (Claude)', minutes: 45, outcomes: [],
      phases: [{ title: 'Warm-up', minutes: 15, items: [{ subject: 'maths-s01', item: 'q2', title: 'Compare 3/8 and 5/8', dims: [] }] }, { title: 'Practice', minutes: 30 }] })).plan;
    ok(await go(page, plan(ai2.id), `${ed} .ia-head`), 'Claude’s draft opens in the editor');
    ok(await until(page, s => !!document.querySelector(s), `${ed} a.lp-reviewfirst`) && !(await page.$(`${ed} .lp-publish`)), 'S3-01: before its review, the main button opens the review, and nothing publishes');
    await page.click(`${ed} a.lp-reviewfirst`);
    ok(await page.waitForSelector('noema-inst-teach-draft .lp-part, noema-inst-teach-draft .lp-toplan', { timeout: 15000 }).then(() => true, () => false), 'S3-01: … the review opens');
    // S3-07, S3-18: the parts are headings under the h1, Take all decides all, no part where Claude proposes nothing
    ok(await page.$$eval('noema-inst-teach-draft .lp-part', ps => ps.every(p => !!p.querySelector('h2') && !/^\s*—\s*$/.test(p.querySelectorAll('.lp-cols > div')[1]?.querySelector('p')?.textContent || ''))), 'S3-07, S3-18: every part a heading, none where Claude proposes nothing');
    if (await page.$('noema-inst-teach-draft .lp-takeall')) {
      await page.click('noema-inst-teach-draft .lp-takeall');
      ok(await until(page, () => !document.querySelector('noema-inst-teach-draft .lp-savedraft')?.disabled), 'S3-07: Take all decides every part');
      await axe(page, 'the draft review with Take all');
      await page.click('noema-inst-teach-draft .lp-savedraft');
      ok(await until(page, () => document.querySelector('noema-inst-teach-draft .lp-toplan')?.classList.contains('lp-main')), 'the review saved');
    }
    await page.click('noema-inst-teach-draft .lp-toplan');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-publish`), 'S3-01: after its review, Approve and publish appears');
    if (await page.$eval(`${ed} .lp-publish`, b => !b.disabled)) {
      await page.click(`${ed} .lp-publish`);
      ok(/approve Claude’s draft as your own plan/.test(await text(page, `${ed} .lp-confirm`)), 'S3-01: approving says it makes Claude’s draft the teacher’s own');
      await page.click(`${ed} .lp-confirm button:has-text("Not yet")`);
      ok(await until(page, s => !document.querySelector(s), `${ed} .lp-confirm`), 'S3-01: “Not yet” publishes nothing');
    }

    // S3-10: another template is used only by “Use this template”
    const tpl = await make('Round 1 templates');
    ok(await go(page, plan(tpl.id) + '/pedagogy', 'noema-inst-teach-pedagogy input[name="template"]'), 'the three steps open');
    await page.click('noema-inst-teach-pedagogy input[name="template"] >> nth=0');
    ok(await until(page, () => !!document.querySelector('noema-inst-teach-pedagogy .lp-use') && !!document.querySelector('noema-inst-teach-pedagogy .lp-preview')), 'S3-10: picking a template offers “Use this template” and says what it changes');
    ok(await noSideways(page), 'S3-10: the preview fits');
    await axe(page, 'step 1 with a template picked');
    await shot(page, '320-round1-template-preview');
    await page.click('noema-inst-teach-pedagogy .lp-next');
    await wait(500);
    ok(!(await T.planGetLessonPlan({ tenantId: demo.school.id, planId: tpl.id })).pedagogy?.template, 'S3-10: Next moves on and applies nothing');
    await page.click('noema-inst-teach-pedagogy .lp-step >> nth=0');
    await page.click('noema-inst-teach-pedagogy input[name="template"] >> nth=0');
    await page.click('noema-inst-teach-pedagogy .lp-use');
    ok(await until(page, () => document.querySelectorAll('noema-inst-teach-pedagogy .lp-step')[1]?.getAttribute('aria-current') === 'step'), 'S3-10: “Use this template” applies it and opens what it fixes');
    ok(!!(await T.planGetLessonPlan({ tenantId: demo.school.id, planId: tpl.id })).pedagogy?.template, 'S3-10: … on the server');

    // S3-09: a wrong address says "not found", with Try again, on every planning screen
    for (const [what, hash, tag] of [['the editor', plan('lp_nope000'), ed], ['the draft review', plan('lp_nope000') + '/draft', 'noema-inst-teach-draft'], ['the pedagogy', plan('lp_nope000') + '/pedagogy', 'noema-inst-teach-pedagogy'], ['the predictions', plan('lp_nope000') + '/predict', 'noema-inst-teach-predict'], ['the policy', plan('lp_nope000') + '/policy', 'noema-inst-teach-policy'], ['a wrong id', plan('not an id'), ed]]) {
      ok(await go(page, hash, `${tag} .ia-error`), `S3-09: ${what} with a wrong address shows an error`);
      const t = await text(page, `${tag} .ia-error`);
      ok(/was not found/.test(t) && !!(await page.$(`${tag} .ia-error .lp-retry`)), `S3-09: ${what}: “${t.trim()}”, with Try again`);
    }
    // S3-09: an outage is said as one, not as a missing plan; Try again reads it again
    await page.route(u => u.pathname.endsWith('/v1/plan/get-lesson-plan'), r => r.fulfill({ status: 503, body: '' }));
    ok(await go(page, plan(fresh.id), `${ed} .ia-error`), 'S3-09: the editor with the server down shows an error');
    const down = await text(page, `${ed} .ia-error`);
    ok(/cannot be reached/.test(down) && !/not found/.test(down), `S3-09: … “${down.trim()}”`);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.click(`${ed} .ia-error .lp-retry`);
    ok(await until(page, s => !!document.querySelector(s), `${ed} #lp-phases`), 'S3-09: Try again opens the plan once the server answers');
    await ctx.close();
  }

  console.log('— 5 · the Teaching section of the workspace (ADR 073), S3-08 and S3-11, 320 and 1280 px');
  {
    const T = fake.client(P.teacher);
    const ai3 = (await T.planDraftWithAi({ tenantId: demo.school.id, classId: demo.classId, title: 'Shell (Claude)', minutes: 45, outcomes: [],
      phases: [{ title: 'Warm-up', minutes: 15, items: [{ subject: 'maths-s01', item: 'q2', title: 'Compare 3/8 and 5/8', dims: [] }] }, { title: 'Practice', minutes: 30 }] })).plan;
    const pl = plan(demo.draft.id);
    const SCREENS = [
      ['overview', '#/inst/teaching', 'noema-inst-teach-home .lp-tile', 'teach.home'],
      ['plans', '#/inst/teaching/plans', 'noema-inst-teach-plans [data-kind]', 'teach.plans'],
      ['editor', pl, 'noema-inst-teach-plan #lp-phases', 'teach.plans'],
      ['pedagogy', pl + '/pedagogy', 'noema-inst-teach-pedagogy input[name="template"]', 'teach.plans'],
      ['predictions', pl + '/predict', 'noema-inst-teach-predict h1', 'teach.plans'],
      ['policy', pl + '/policy', 'noema-inst-teach-policy h1', 'teach.plans'],
      ['draft-review', plan(ai3.id) + '/draft', 'noema-inst-teach-draft h1', 'teach.plans'],
      ['outcomes', '#/inst/teaching/outcomes', 'noema-inst-teach-outcomes [data-outcome]', 'teach.plans'],
      ['catalogue', '#/inst/teaching/catalog', 'noema-inst-catalog-home h1', 'catalog.home'],
      ['catalogue-axis', '#/inst/teaching/catalog/axis/technique', 'noema-inst-catalog-axis h1', 'catalog.home'],
      ['catalogue-term', '#/inst/teaching/catalog/term/predict-observe-explain', 'noema-inst-catalog-term h1', 'catalog.home'],
      ['catalogue-search', '#/inst/teaching/catalog/search', 'noema-inst-catalog-search h1', 'catalog.home'],
      ['training', '#/inst/teaching/training', 'noema-inst-training-home h1', 'training.home'],
      ['training-rehearse', '#/inst/teaching/training/rehearse', 'noema-inst-training-rehearse h1', 'training.home'],
      ['training-practice', '#/inst/teaching/training/practice', 'noema-inst-training-practice h1', 'training.home'],
      ['training-profile', '#/inst/teaching/training/profile', 'noema-inst-training-profile h1', 'training.home'],
      ['training-suggestions', '#/inst/teaching/training/suggestions', 'noema-inst-training-suggestions h1', 'training.home'],
      ['training-advisor', '#/inst/teaching/training/advisor', 'noema-inst-training-advisor h1', 'training.home'],
      ['training-reflect', '#/inst/teaching/training/reflect', 'noema-inst-training-reflect h1', 'training.home'],
      ['training-insights', '#/inst/teaching/training/insights', 'noema-inst-training-insights h1', 'training.home'],
      ['training-progress', '#/inst/teaching/training/progress', 'noema-inst-training-progress h1', 'training.home'],
      ['training-badges', '#/inst/teaching/training/badges', 'noema-inst-training-badges h1', 'training.home'],
      ['training-class', '#/inst/teaching/training/class', 'noema-inst-training-class h1', 'training.home'],
      ['training-practicum', '#/inst/teaching/training/practicum', 'noema-inst-training-practicum h1', 'training.home'],
      ['training-talk', '#/inst/teaching/training/talk', 'noema-inst-training-talk h1', 'training.home'],
      ['training-observe', '#/inst/teaching/training/observe', 'noema-inst-training-observe h1', 'training.home'],
      ['training-observe-ask', '#/inst/teaching/training/observe/ask', 'noema-inst-training-observe-ask h1', 'training.home'],
      ['training-groups', '#/inst/teaching/training/groups', 'noema-inst-training-groups h1', 'training.home'],
    ];
    for (const w of [320, 1280]) {
      width = w;
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
      const bad = [];
      for (const [name, hash, sel, sub] of SCREENS) {
        if (!(await go(page, hash, sel))) { bad.push(`${name}: not drawn`); continue; }
        await wait(400);
        const f = await page.evaluate(() => {
          const shown = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
          const on = [...document.querySelectorAll('.ns-tabs .ns-tab.on')].filter(shown);
          const subs = [...document.querySelectorAll('noema-inst-area nav.ia-sub')];
          return {
            // the section selected where the person sees it: its own tab (the rail, the foot bar) or "More" standing for it
            on: on.map(t => (t.classList.contains('ns-moretab') ? 'more:' : '') + (t.dataset.tab ?? '') + ':' + (t.querySelector('.lb')?.textContent ?? '').trim()),
            subs: subs.length,
            subVisible: subs.every(shown),
            links: subs[0] ? [...subs[0].querySelectorAll('a')].map(a => a.dataset.screen) : [],
            current: subs[0] ? [...subs[0].querySelectorAll('a[aria-current="page"]')].map(a => a.dataset.screen) : [],
            h1: [...document.querySelectorAll('noema-inst-area h1')].filter(shown).length,
            ownBars: document.querySelectorAll('noema-inst-area .ia-title, noema-inst-area nav.ia-top, noema-inst-area .ia-tenant-pick, noema-inst-area nav.ia-foot').length,
            bars: [...document.querySelectorAll('.ns-tabs')].filter(shown).length,
          };
        });
        const sectionOn = f.on.length === 1 && (f.on[0] === 'inst:teaching:Teaching' || (w < 760 && f.on[0] === 'more::Teaching'));
        const subsOk = f.subs === 1 && f.subVisible && f.links.join(',') === 'teach.home,teach.plans,catalog.home,training.home' && f.current.join() === sub;
        if (!sectionOn || !subsOk || f.h1 !== 1 || f.ownBars || f.bars !== 1) bad.push(`${name}: ${JSON.stringify(f)}`);
        await shot(page, `${w}-section-${name}`);
      }
      ok(!bad.length, `${w} px: every Teaching screen has the Teaching section selected in the ${w < 760 ? 'foot bar' : 'rail'}, its four sub-tabs (Overview first) with its own current, one heading and no bar of its own${bad.length ? ' — ' + bad.join(' | ') : ''}`);
      if (w === 320) {
        await go(page, '#/inst/teaching', 'noema-inst-teach-home .lp-tile');
        const more = await page.evaluate(() => {
          const m = document.querySelector('.ns-moretab');
          return m ? { on: m.classList.contains('on'), label: m.querySelector('.lb')?.textContent.trim(), name: m.getAttribute('aria-label') } : null;
        });
        ok(!!more && more.on && more.label === 'Teaching' && /^Teaching, more sections$/.test(more.name || ''), `320 px: past five sections, “More” shows the open section (${JSON.stringify(more)})`);
        const sub = await page.$eval('noema-inst-area nav.ia-sub a[data-screen="teach.home"]', a => a.textContent.trim());
        ok(sub === 'Overview', `the Teaching page is the section’s “Overview” sub-tab (${sub})`);
        // S3-11: each tile’s number once, its words below without it
        const tiles = await page.$$eval('noema-inst-teach-home .lp-tile', ts => ts.map(t => ({ id: t.dataset.tile, n: t.querySelector('b')?.textContent.trim() ?? '', words: t.querySelector('span:last-child')?.textContent.trim() ?? '' })));
        ok(tiles.length > 0 && tiles.every(t => !/\d/.test(t.words)), `S3-11: no tile repeats its number in its words (${tiles.map(t => `${t.n} | ${t.words}`).join(' · ')})`);
        const outcomes = tiles.find(t => t.id === 'teach.outcomes');
        if (outcomes) {
          await page.click('noema-inst-teach-home a[data-tile="teach.outcomes"]');
          ok(await until(page, () => document.querySelectorAll('noema-inst-teach-outcomes [data-outcome]').length > 0), 'S3-11: the outcomes tile opens the outcomes');
          const notYet = await page.$$eval('noema-inst-teach-outcomes [data-covered="false"]', l => l.length);
          ok(String(notYet) === outcomes.n, `S3-11: the outcomes tile counts what its screen shows (${outcomes.n} on the tile, ${notYet} not yet on “All outcomes”)`);
        } else ok(false, 'S3-11: the outcomes tile is shown');
      }
      await ctx.close();
    }

    // S3-08: a manager's own plans first, all in the school by choice, each by someone else with its author;
    // another teacher's draft by Claude is not theirs to publish
    width = 320;
    const ctx = await sized(320);
    const page = await openInst(ctx, url, { fake, person: P.owner, hash: '#/inst' });
    ok(await go(page, '#/inst/teaching', 'noema-inst-teach-home a[data-tile="teach.plans"]'), 'S3-08: the owner’s Teaching page');
    await wait(800);
    ok(!(await page.$('noema-inst-teach-home a[data-tile="teach.review"]')) && !(await page.$('noema-inst-teach-home a[data-tile="teach.plans"] b')), 'S3-08: the owner’s tiles count only their own plans (none): no teacher’s draft “to review”');
    ok(await go(page, '#/inst/teaching/plans', 'noema-inst-teach-plans [data-whose="mine"][aria-pressed="true"]'), 'S3-08: the plans open on Mine');
    ok(!(await page.$('noema-inst-teach-plans [data-kind]')) && /You have no plans yet/.test(await text(page)), 'S3-08: none of the teacher’s plans among the owner’s');
    await page.click('noema-inst-teach-plans [data-whose="all"]');
    ok(await until(page, () => document.querySelectorAll('noema-inst-teach-plans [data-kind]').length > 3), 'S3-08: “All in the school” shows the teacher’s plans');
    const lines = await page.$$eval('noema-inst-teach-plans [data-kind] .ia-muted', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    ok(lines.every(l => / · by .+$/.test(l)), `S3-08: each names its author (${lines[0]})`);
    await axe(page, 'S3-08: all in the school');
    await shot(page, '320-owner-plans-all');
    const ed = 'noema-inst-teach-plan';
    ok(await go(page, plan(ai3.id), `${ed} .lp-notyours`), 'S3-08: the teacher’s draft by Claude opens for the owner with a line on who publishes it');
    ok(!(await page.$(`${ed} .lp-publish`)), 'S3-08: … and no Approve and publish');
    await shot(page, '320-owner-ai-draft');
    const O = fake.client(P.owner);
    const refused = await O.planPublishLessonPlan({ tenantId: demo.school.id, planId: ai3.id, revision: ai3.revision }).then(() => null, e => e);
    ok(refused?.code === 'auth.forbidden' && refused?.params?.reason === 'ai_draft_author', `S3-08: the server refuses the owner’s publish (${refused?.code} ${refused?.params?.reason})`);
    await ctx.close();
    // the new words in five languages: the filter, the author, the line on who publishes, the sub-tab and “More”
    const english = {};
    for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
      const lc = await sized(320);
      const lp = await openInst(lc, url, { fake, person: P.owner, hash: '#/inst', lang });
      const words = [];
      if (await go(lp, '#/inst/teaching/plans?whose=all', 'noema-inst-teach-plans [data-kind]')) {
        await wait(500);
        words.push(...(await lp.$$eval('noema-inst-teach-plans [data-whose]', b => b.map(x => x.textContent.trim()))));
        words.push(await lp.$eval('noema-inst-teach-plans [data-kind] .ia-muted', x => x.textContent.split(' · ').pop().replace(/\s+/g, ' ').trim().split(' ')[0]));
      }
      if (await go(lp, plan(ai3.id), 'noema-inst-teach-plan .lp-notyours')) words.push(await text(lp, 'noema-inst-teach-plan .lp-notyours'));
      words.push(await lp.$eval('noema-inst-area nav.ia-sub a[data-screen="teach.home"]', a => a.textContent.trim()).catch(() => ''));
      words.push(await lp.$eval('.ns-moretab', m => m.getAttribute('aria-label') ?? '').catch(() => ''));
      if (lang === 'en') Object.assign(english, words);
      const keyLike = words.filter(w => !w || /\binst\.|\bsh\./.test(w));
      const same = lang === 'en' ? [] : words.filter((w, i) => w === english[i] && !/Claude/.test(w));
      ok(words.length === 6 && !keyLike.length && !same.length, `${lang}: the plans’ filter and author, who publishes Claude’s draft, “Overview” and “More”: ${words.map(w => w.trim()).join(' | ')}`);
      await lc.close();
    }
  }

  console.log('— 6 · the dead ends of a plan (S3-05), a teacher at 320 px');
  {
    width = 320;
    fake.setNow(fake.now() + 60_000);
    const T = fake.client(P.teacher);
    const ed = 'noema-inst-teach-plan';
    const base = await T.planCreateLessonPlan({ tenantId: demo.school.id, classId: demo.classId, title: 'Dead ends', minutes: 45,
      phases: [{ title: 'Start', minutes: 20 }, { title: 'Practise', minutes: 25 }], outcomes: [demo.outcomes['FR.1']] });
    const ctx = await sized(320);
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
    const menu = async cls => { await page.click(`${ed} .ia-head .ia-menu-w > button`); await page.click(`${ed} .ia-menu-list .${cls}`); };

    // the head: title and minutes, each checked as typed
    ok(await go(page, plan(base.id), `${ed} .lp-headedit`), 'S3-05: a draft offers to change its title and minutes');
    await page.click(`${ed} .lp-headedit`);
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-headform`), 'S3-05: … in place, under the head');
    await page.fill(`${ed} .lp-headform input[name="title"]`, '   ');
    await page.fill(`${ed} .lp-headform input[name="minutes"]`, '0');
    ok(await page.$eval(`${ed} .lp-headform input[name="title"]`, e => e.getAttribute('aria-invalid') === 'true' && !!document.getElementById(e.getAttribute('aria-describedby') || '-')), 'S3-05: an empty title is marked invalid, with its message');
    ok(await page.$eval(`${ed} .lp-headform input[name="minutes"]`, e => e.getAttribute('aria-invalid') === 'true' && /Whole minutes from 1 to 600/.test(document.getElementById(e.getAttribute('aria-describedby') || '-')?.textContent || '')), 'S3-05: minutes 0 are marked invalid: “Whole minutes from 1 to 600.”');
    ok(await noSideways(page), 'S3-05: the head form fits');
    await axe(page, 'the head form with its messages');
    await shot(page, '320-s305-head');
    await page.click(`${ed} .lp-savehead`);
    ok(await until(page, s => /Give the plan a title and whole minutes first/.test(document.querySelector(s)?.textContent || ''), ed), 'S3-05: Save says what to fix and sends nothing');
    await page.fill(`${ed} .lp-headform input[name="title"]`, 'Dead ends, fixed');
    await page.fill(`${ed} .lp-headform input[name="minutes"]`, '50');
    await page.click(`${ed} .lp-savehead`);
    ok(await until(page, s => !document.querySelector(s) && /Dead ends, fixed/.test(document.querySelector('noema-inst-teach-plan h1')?.textContent || ''), `${ed} .lp-headform`), 'S3-05: saved: the head says the new title');
    let got = await T.planGetLessonPlan({ tenantId: demo.school.id, planId: base.id });
    ok(got.title === 'Dead ends, fixed' && got.minutes === 50, 'S3-05: … and the server has the title and 50 minutes');

    // Duplicate
    await menu('lp-mcopy');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-copyform`), 'S3-05: Duplicate opens its form in place');
    ok(await page.$eval(`${ed} .lp-copyform input[name="title"]`, e => e.value) === 'Dead ends, fixed (copy)', 'S3-05: the copy’s title is “… (copy)”');
    ok(await until(page, s => [...(document.querySelector(s)?.options || [])].some(o => /Maths B/.test(o.textContent)), `${ed} .lp-copyform select`), 'S3-05: … for a class the teacher teaches');
    ok(await noSideways(page), 'S3-05: the copy form fits');
    await axe(page, 'the copy form');
    await shot(page, '320-s305-copy');
    await page.click(`${ed} .lp-makecopy`);
    ok(await until(page, (s, id) => !!document.querySelector(s) && !location.hash.includes(id), `${ed} h1`, base.id) && await until(page, s => /\(copy\)/.test(document.querySelector(s)?.textContent || ''), `${ed} h1`), 'S3-05: the copy opens in the editor');
    const copyId = await page.evaluate(() => location.hash.split('/').pop().split('?')[0]);
    got = await T.planGetLessonPlan({ tenantId: demo.school.id, planId: copyId });
    ok(got.status === 'draft' && got.phases.length === 2 && got.outcomes.length === 1 && got.minutes === 50 && !got.aiDrafted, 'S3-05: a new draft with the phases, outcomes and minutes');

    // Archive, the list's Archived filter, Unarchive
    await menu('lp-marchive');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-archivednote`), 'S3-05: Archive: the plan says it is archived, with Unarchive');
    ok(!(await page.$(`${ed} .lp-headedit`)) && !(await page.$(`${ed} .lp-publish`)), 'S3-05: an archived draft is not changed nor published');
    await axe(page, 'an archived plan');
    await shot(page, '320-s305-archived');
    ok(await go(page, '#/inst/teaching/plans', 'noema-inst-teach-plans [data-show="archived"]'), 'S3-05: the list has an Archived filter');
    ok(!(await page.$$eval('noema-inst-teach-plans .lp-plans li a', as => as.map(a => a.getAttribute('href')))).some(h => h.includes(copyId)), 'S3-05: the archived plan is out of All');
    await page.click('noema-inst-teach-plans [data-show="archived"]');
    ok(await until(page, id => [...document.querySelectorAll('noema-inst-teach-plans [data-archived="true"] a')].some(a => a.getAttribute('href').includes(id)), copyId), 'S3-05: … and under Archived');
    ok(await noSideways(page), 'S3-05: the Archived filter fits');
    await axe(page, 'the list under Archived');
    ok(await go(page, plan(copyId), `${ed} .lp-unarchive`), 'S3-05: the archived plan opens');
    await page.click(`${ed} .lp-unarchive`);
    ok(await until(page, s => !document.querySelector(s) && !!document.querySelector('noema-inst-teach-plan .lp-headedit'), `${ed} .lp-archivednote`), 'S3-05: Unarchive: a draft that changes again');

    // Delete draft: asks first, naming what is lost
    await menu('lp-mdelete');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-deleteask`), 'S3-05: Delete draft asks first, in place');
    const asked = await text(page, `${ed} .lp-deleteask`);
    ok(/Delete “Dead ends, fixed \(copy\)” for good\?/.test(asked) && /2 phases, 1 outcome and its pedagogy/.test(asked) && /can’t be undone/.test(asked), 'S3-05: … naming the plan and what is lost: ' + asked.trim().slice(0, 160));
    ok(await noSideways(page), 'S3-05: the question fits');
    await axe(page, 'the delete question');
    await shot(page, '320-s305-delete');
    await page.click(`${ed} .lp-deleteask button:has-text("Keep it")`);
    ok(await until(page, s => !document.querySelector(s), `${ed} .lp-deleteask`), 'S3-05: “Keep it” deletes nothing');
    await menu('lp-mdelete');
    await page.click(`${ed} .lp-confirmdelete`);
    ok(await page.waitForSelector('noema-inst-teach-plans [data-kind]', { timeout: 15000 }).then(() => true, () => false), 'S3-05: deleted, the list opens');
    ok(await T.planGetLessonPlan({ tenantId: demo.school.id, planId: copyId }).then(() => false, e => e.code === 'state.not_found'), 'S3-05: … and the draft is gone on the server');
    // a published plan: archived, never deleted
    ok(await go(page, plan(demo.published.id), `${ed} .ia-head`), 'a published plan opens');
    await page.click(`${ed} .ia-head .ia-menu-w > button`);
    ok(!(await page.$(`${ed} .ia-menu-list .lp-mdelete`)) && !!(await page.$(`${ed} .ia-menu-list .lp-marchive`)) && !!(await page.$(`${ed} .ia-menu-list .lp-mcopy`)), 'S3-05: a published plan offers Duplicate and Archive, never Delete');
    await page.keyboard.press('Escape');

    // after a draft review is saved: "Archive <the plan it was compared with>"
    const mineB = await T.planCreateLessonPlan({ tenantId: demo.school.id, classId: demo.classId, title: 'Mine to compare', minutes: 45, phases: [{ title: 'Mine', minutes: 45 }] });
    const ai3 = (await T.planDraftWithAi({ tenantId: demo.school.id, classId: demo.classId, title: 'Mine to compare (Claude)', minutes: 40, outcomes: [],
      phases: [{ title: 'Warm-up', minutes: 15 }, { title: 'Practice', minutes: 25 }] })).plan;
    ok(await go(page, plan(ai3.id) + '/draft', 'noema-inst-teach-draft .lp-part'), 'Claude’s draft beside the plan');
    await page.selectOption('noema-inst-teach-draft .lp-base select', mineB.id);
    await page.click('noema-inst-teach-draft .lp-takeall');
    await page.click('noema-inst-teach-draft .lp-savedraft');
    ok(await until(page, () => !!document.querySelector('noema-inst-teach-draft .lp-shelvebtn')), 'S3-05: once saved, the review offers to archive the plan compared');
    ok(/Archive “Mine to compare”/.test(await text(page, 'noema-inst-teach-draft .lp-shelve')), 'S3-05: … naming it');
    ok(await noSideways(page), 'S3-05: the offer fits');
    await axe(page, 'the draft review with the archive offer');
    await shot(page, '320-s305-shelve');
    await page.click('noema-inst-teach-draft .lp-shelvebtn');
    ok(await until(page, () => !!document.querySelector('noema-inst-teach-draft .lp-shelved')), 'S3-05: archived, it says so');
    ok(!!(await T.planGetLessonPlan({ tenantId: demo.school.id, planId: mineB.id })).archivedAt, 'S3-05: … on the server');
    await ctx.close();
  }
  { // the new words in Greek: nothing left in English
    fake.setNow(fake.now() + 60_000);
    const T = fake.client(P.teacher);
    const g = await T.planCreateLessonPlan({ tenantId: demo.school.id, classId: demo.classId, title: 'Dead ends el', minutes: 45, phases: [{ title: 'Start', minutes: 45 }] });
    const ctx = await sized(1280);
    const page = await openInst(ctx, url, { fake, person: P.teacher, lang: 'el' });
    const ed = 'noema-inst-teach-plan';
    ok(await go(page, plan(g.id), `${ed} .lp-headedit`), 'el: the editor opens');
    await page.click(`${ed} .lp-headedit`);
    await page.click(`${ed} .ia-head .ia-menu-w > button`);
    const menuWords = await page.$$eval(`${ed} .ia-menu-list span`, s => s.map(x => x.textContent.trim()));
    await page.keyboard.press('Escape');
    await page.click(`${ed} .ia-head .ia-menu-w > button`);
    await page.click(`${ed} .ia-menu-list .lp-mdelete`);
    const words = [await text(page, `${ed} .lp-headform`), await text(page, `${ed} .lp-deleteask`), ...menuWords].join(' | ');
    ok(/Δημιουργία αντιγράφου/.test(words) && /Αρχειοθέτηση/.test(words) && /Διαγραφή προσχεδίου/.test(words) && /οριστικά/.test(words) && !/Duplicate|Archive|Delete|for good|Change title/.test(words), 'el: the head, the menu and the delete question in Greek');
    await ctx.close();
  }

  console.log('— 7 · round 3 (S3R3-01, -02, -04, -06, -07, -09, -11, -14), a teacher and the owner at 320 px');
  {
    width = 320;
    fake.setNow(fake.now() + 60_000);
    const T = fake.client(P.teacher);
    const ed = 'noema-inst-teach-plan';
    const dr = 'noema-inst-teach-draft';
    const ai7 = (await T.planDraftWithAi({ tenantId: demo.school.id, classId: demo.classId, title: 'Round 3 (Claude)', minutes: 45, outcomes: [],
      phases: [{ title: 'Recall', minutes: 15 }, { title: 'Practice', minutes: 30 }] })).plan;
    const ctx = await sized(320);
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
    const openMenu = () => page.click(`${ed} .ia-head .ia-menu-w > button`);

    // S3R3-14: the head says "review" once while the review waits: the main button and its line, no link in the note
    ok(await go(page, plan(ai7.id), `${ed} a.lp-reviewfirst`), 'Claude’s draft opens, its review first');
    ok(!(await page.$(`${ed} .lp-note a[href$="/draft"]`)), 'S3R3-14: the note has no second “Review the draft” link');
    // S3R3-01, S2-3-14: no Duplicate and no Archive on Claude's draft not yet published; the menu says why
    await openMenu();
    ok(!(await page.$(`${ed} .ia-menu-list .lp-mcopy`)) && !(await page.$(`${ed} .ia-menu-list .lp-marchive`)) && !!(await page.$(`${ed} .ia-menu-list .lp-mcopywhy`)), 'S3R3-01: no Duplicate nor Archive, “Duplicate: publish first” instead');
    await page.click(`${ed} .ia-menu-list .lp-mcopywhy`);
    ok(await until(page, s => /copied only once a person has published it\. Publish it first/.test(document.querySelector(s)?.textContent || ''), `${ed} .lp-copywhy`), 'S3R3-01, R4-07: … which says why, and asks only to publish');
    ok(await T.planDuplicateLessonPlan({ tenantId: demo.school.id, planId: ai7.id, title: 'x' }).then(() => false, e => e.params?.rule === 'ai_draft_unpublished'), 'S3R3-01: the server refuses the copy too (ai_draft_unpublished)');
    // R4-07: a discarded draft of Claude's is never copied: the menu offers no Duplicate at all, the server its own rule
    const ai8 = (await T.planDraftWithAi({ tenantId: demo.school.id, classId: demo.classId, title: 'Round 4 (Claude, discarded)', minutes: 45, outcomes: [],
      phases: [{ title: 'Recall', minutes: 45 }] })).plan;
    await T.planDiscardDraft({ tenantId: demo.school.id, planId: ai8.id, revision: ai8.revision });
    ok(await go(page, plan(ai8.id), `${ed} .ia-head .ia-menu-w > button`), 'R4-07: the discarded draft of Claude’s opens');
    await openMenu();
    ok(!(await page.$(`${ed} .ia-menu-list .lp-mcopy`)) && !(await page.$(`${ed} .ia-menu-list .lp-mcopywhy`)), 'R4-07: no Duplicate and no “Duplicate: publish first” on a discarded draft of Claude’s');
    await page.keyboard.press('Escape');
    ok(await T.planDuplicateLessonPlan({ tenantId: demo.school.id, planId: ai8.id, title: 'x' }).then(() => false, e => e.params?.rule === 'ai_draft_discarded'), 'R4-07: the server refuses it under its own rule (ai_draft_discarded)');
    ok(await go(page, plan(ai7.id), `${ed} a.lp-reviewfirst`), 'back to Claude’s draft pending review');

    // S3R3-02: unsaved phases, then the plan saved elsewhere (the draft review): kept, with a question
    await page.fill(`${ed} #lp-phases .lp-phase >> nth=0 >> input[name="title"]`, 'MY UNSAVED EDIT');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-unsaved`), 'the unsaved line shows');
    ok(await go(page, plan(ai7.id) + '/draft', `${dr} h1`), 'the draft review opens');
    ok(await until(page, s => !!document.querySelector(s), `${dr} .lp-unsavedhere`), 'S3R3-02: the review says the editor holds unsaved phases');
    // S3R3-04: only the person's own drafts of the class; none by default (no lesson taught again)
    const opts = await page.$$eval(`${dr} .lp-base select option`, os => os.map(o => o.value));
    const sel = await page.$eval(`${dr} .lp-base select`, s => s.value);
    ok(sel === '' && opts.includes(demo.draft.id) && opts.includes(demo.published.id) && !opts.includes(demo.ai.id), 'S3R3-04, R4-10: “Compare with” lists the person’s own drafts and published plans of the class, none chosen, no other draft of Claude’s');
    // R4-10: set beside the published plan it replaces; a published plan is never offered for archiving
    await page.selectOption(`${dr} .lp-base select`, demo.published.id);
    ok(await until(page, s => /Fractions 1/.test(document.querySelector(s)?.textContent || ''), `${dr}`), 'R4-10: the published plan is set beside the draft');
    await page.click(`${dr} .lp-takeall`);
    await page.click(`${dr} .lp-savedraft`);
    ok(await until(page, s => document.querySelector(s)?.classList.contains('lp-main'), `${dr} .lp-toplan`), 'the review saved');
    ok(!(await page.$(`${dr} .lp-shelvebtn`)), 'S3R3-04, R4-10: compared with a published plan, nothing offered to archive');
    ok(await go(page, plan(ai7.id), `${ed} .lp-stale`), 'S3R3-02: back in the editor, the phases are not dropped: the plan changed, it says so');
    ok(!!(await page.$(`${ed} .lp-stale .lp-keepmine`)) && !!(await page.$(`${ed} .lp-stale .lp-copymine`)) && !!(await page.$(`${ed} .lp-stale .lp-takesaved`)), 'S3R3-02: keep mine, copy mine, take the saved ones');
    ok(await noSideways(page), 'S3R3-02: the question fits');
    await axe(page, 'the editor with phases changed elsewhere');
    await shot(page, '320-r3-stale');
    await page.click(`${ed} .lp-stale .lp-keepmine`);
    ok(await until(page, s => [...document.querySelectorAll(s)].some(i => i.value === 'MY UNSAVED EDIT'), `${ed} #lp-phases input[name="title"]`), 'S3R3-02: “Keep my phases” brings them back, to save');
    // S3R3-11: the review was saved at a revision; a change by someone else asks for it again
    ok(!(await page.$(`${ed} a.lp-reviewfirst`)), 'S3R3-11: reviewed at this revision: no review asked');
    await page.click(`${ed} .lp-unsaved .lp-discard`);
    const now7 = await T.planGetLessonPlan({ tenantId: demo.school.id, planId: ai7.id });
    await fake.client(P.owner).planUpdateLessonPlan({ tenantId: demo.school.id, planId: ai7.id, revision: now7.revision, title: 'Round 3 (Claude), by the owner' });
    ok(await go(page, '#/inst/teaching', 'noema-inst-teach-home .lp-tile') && await go(page, plan(ai7.id), `${ed} a.lp-reviewfirst`), 'S3R3-11: changed by the owner since, the draft asks for its review again');

    // R4-02: phases set aside (the plan saved elsewhere), then the person edits instead of answering, and saves or discards
    const d = demo.draft.id, t0 = `${ed} #lp-phases .lp-phase >> nth=0 >> input[name="title"]`;
    const live = () => page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('noema.inst.plan.edit')).map(k => [k.endsWith(':aside') ? 'aside' : 'live', sessionStorage.getItem(k)]));
    const revisit = async () => (await go(page, '#/inst/teaching', 'noema-inst-teach-home .lp-tile')) && go(page, plan(d), t0);
    const restoredLine = () => page.$(`${ed} .lp-unsaved:not(.lp-stale)`);
    ok(await go(page, plan(d), t0), 'R4-02: the teacher’s draft opens');
    await page.fill(t0, 'R4 EDIT A');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-unsaved .lp-saveedits`), 'R4-02: edit A is unsaved');
    const nowD = await T.planGetLessonPlan({ tenantId: demo.school.id, planId: d });
    await T.planUpdateLessonPlan({ tenantId: demo.school.id, planId: d, revision: nowD.revision, title: 'Saved elsewhere (R4-02)' });
    ok((await revisit()) && (await until(page, s => !!document.querySelector(s), `${ed} .lp-stale .lp-keepmine`)), 'R4-02: saved elsewhere since: edit A is set aside with the question');
    await page.fill(t0, 'R4 EDIT B');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-unsaved .lp-saveedits`), 'R4-02: edit B (over the saved phases) is unsaved');
    ok(!!(await page.$(`${ed} .lp-stale`)) && !(await page.$(`${ed} .lp-stale .lp-keepmine`)) && /Save or discard/.test(await text(page, `${ed} .lp-stale`)), 'R4-02: the question stays while editing, Keep mine waits until edit B is saved or discarded');
    ok((await live()).some(([k, v]) => k === 'aside' && /R4 EDIT A/.test(v)) && (await live()).some(([k, v]) => k === 'live' && /R4 EDIT B/.test(v)), 'R4-02: edit B never overwrites the phases set aside');
    await page.click(`${ed} .lp-unsaved .lp-saveedits`);
    ok(await until(page, s => !document.querySelector(s), `${ed} .lp-unsaved .lp-saveedits`), 'R4-02: edit B saved');
    ok((await T.planGetLessonPlan({ tenantId: demo.school.id, planId: d })).phases[0]?.title === 'R4 EDIT B', 'R4-02: … on the server');
    ok(!(await live()).some(([k]) => k === 'live'), 'R4-02: after Save, nothing unsaved is kept for the tab');
    ok((await revisit()) && (await page.inputValue(t0)) === 'R4 EDIT B' && !(await restoredLine()), 'R4-02: next visit: the saved phases, never “changed since you edited” nor “are back” about edit B');
    ok(await until(page, s => /R4 EDIT A/.test(JSON.stringify(Object.values(sessionStorage))) && !!document.querySelector(s), `${ed} .lp-stale .lp-keepmine`), 'R4-02: … and the question about edit A, still unanswered');
    await page.fill(t0, 'R4 EDIT C');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-unsaved .lp-discard`), 'R4-02: edit C is unsaved');
    await page.click(`${ed} .lp-unsaved .lp-discard`);
    ok(!(await live()).some(([k]) => k === 'live') && !(await live()).some(([, v]) => /R4 EDIT C/.test(v)), 'R4-02: Discard forgets edit C for the tab');
    ok((await revisit()) && (await page.inputValue(t0)) === 'R4 EDIT B' && !(await restoredLine()), 'R4-02: next visit after Discard: edit C does not come back');
    ok(await until(page, s => !!document.querySelector(s), `${ed} .lp-stale .lp-keepmine`), 'R4-02: the question about edit A is still asked');
    await page.click(`${ed} .lp-stale .lp-keepmine`);
    ok(await until(page, s => document.querySelector(s)?.value === 'R4 EDIT A', `${ed} #lp-phases .lp-phase input[name="title"]`) && !(await page.$(`${ed} .lp-stale`)), 'R4-02: Keep my phases brings edit A back as unsaved, and the question is answered');
    await page.click(`${ed} .lp-unsaved .lp-discard`);
    ok((await live()).length === 0, 'R4-02: after Keep mine then Discard, nothing is kept for the tab');
    ok((await revisit()) && !(await page.$(`${ed} .lp-stale`)) && !(await restoredLine()) && (await page.inputValue(t0)) === 'R4 EDIT B', 'R4-02: asked once: the next visit asks nothing and shows the saved phases');

    // S3R3-13: at 320 px the editor's four tabs keep their words (under their icons), one row
    const tabsNow = await page.$eval(`${ed} noema-tabs.lp-tabs`, t => [...t.shadowRoot.querySelectorAll('[role="tab"]')].map(b => {
      const l = b.querySelector('.l'), q = l.getBoundingClientRect();
      return { t: l.textContent.trim(), shown: q.width > 4 && q.height > 4 && l.scrollWidth <= l.clientWidth + 1, top: Math.round(b.getBoundingClientRect().top) };
    }));
    ok(tabsNow.length === 4 && tabsNow.every(x => x.shown) && new Set(tabsNow.map(x => x.top)).size === 1, `S3R3-13: 320 px: the editor’s tabs say their names whole, in one row (${tabsNow.map(x => x.t).join(' · ')})`);
    // S3R3-15: scrolling the editor, the tutor never stands over a field, a button or a link: there it tucks to the edge
    let under = 0;
    const over = [];
    const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (let y = 0; y <= maxY; y += 60) {
      await page.evaluate(v => { window.scrollTo(0, v); window.dispatchEvent(new Event('scroll')); }, y);
      await wait(350);
      const r = await page.evaluate(() => {
        const f = document.getElementById('ns-fab');
        const main = document.getElementById('ns-main');
        if (!f || !main) return null;
        // where the tutor stands untucked (offsetLeft/Top ignore the transform): a control there, and who takes the tap
        const x = f.offsetLeft + f.offsetWidth / 2, yy = f.offsetTop + f.offsetHeight / 2;
        const ctl = document.elementsFromPoint(x, yy).find(e => main.contains(e) && e.closest('input, textarea, select, button, a[href], label'));
        return ctl ? { ctl: ctl.tagName, top: document.elementFromPoint(x, yy)?.closest('#ns-fab') ? 'fab' : 'page' } : { ctl: '' };
      });
      if (r?.ctl) { under++; if (r.top === 'fab') over.push(`${y}: ${r.ctl}`); }
    }
    ok(under > 0 && !over.length, `S3R3-15: 320 px: where a control lies under the tutor's corner (${under} places), the tap reaches the control${over.length ? ' — the tutor took it at ' + over.join(', ') : ''}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, '320-r4-tutor-tucked');
    await ctx.close();

    // the owner, on the teacher's draft by Claude
    const oc = await sized(320);
    const op = await openInst(oc, url, { fake, person: P.owner, hash: '#/inst' });
    ok(await go(op, plan(ai7.id) + '/draft', `${dr} h1`), 'the owner opens the teacher’s draft review');
    const lead = await text(op, `${dr} .lp-note`);
    ok(/Only the person who asked Claude/.test(lead) && !/until you publish it/.test(await text(op, dr)), 'S3R3-07: the owner is told who publishes it, never “until you publish it”');
    ok(/Back to the plan/.test(await text(op, `${dr} .lp-toplan`)), 'S3R3-07: its last step is “Back to the plan”');
    ok(!(await op.$$eval(`${dr} .lp-base select option`, os => os.map(o => o.value))).some(v => v && v !== ''), 'S3R3-04: the owner has no plan of theirs to compare: none of the teacher’s are offered');
    // S3R3-06: "Rehearse · Your lesson plans" lists the owner's own (none), not the teacher's
    ok(await go(op, '#/inst/teaching/training/rehearse', 'noema-inst-training-rehearse h1'), 'the owner opens Rehearse');
    await wait(800);
    ok(!(await op.$$eval('noema-inst-training-rehearse [data-plan]', ls => ls.map(l => l.getAttribute('data-plan')))).some(id => [demo.draft.id, demo.published.id, ai7.id].includes(id)), 'S3R3-06: Your lesson plans: none of the teacher’s');
    await oc.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
