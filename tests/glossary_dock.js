/* 📖 The glossary's dock (docs/GLOSSARY.md, src/features/study/ui/screens/glossary.ts, src/features/study/ui/css/glossary.css):
     A. small screens, 320–1024 px, in Greek, Russian, French, English and Arabic (RTL): in each state of the dock (nothing picked,
        choosing, cards picked), scrolled to the middle (the dock sticks to the foot, with the bottom tabs shown and hidden) and to the
        end — the count never breaks into syllables (it takes its own line), no button is under the tutor's character or the bottom
        tabs, nothing goes off the screen
     B. the picks are kept across views, but the dock counts, clears and drills only the picked cards the view shows; a view with
        no cards has no dock
   Usage: node tests/glossary_dock.js <prepared-repo-dir> */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
const SUBJECT = fs.existsSync(path.join(ROOT, 'library', 'subjects', 'demo-physics', 'glossary.json')) ? 'demo-physics' : 'databricks';
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { } await wait(100); } return false; };

/** the glossary in the frame, in this language, the hedgehog as the tutor */
async function glossary(browser, url, width, lang) {
  const page = await (await browser.newContext({ viewport: { width, height: 740 } })).newPage(); const E = [];
  page.on('pageerror', e => E.push(e.message));
  await page.goto(url); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await page.reload(); await wait(700);
  await page.evaluate(l => { NoemaCore.storage.kv.set(`noema1:${Noema.account.id}:a:settings`, JSON.stringify({ lang: l, world: 'know', character: 'hedgehog', onboarded: Date.now() })); }, lang);
  await page.goto(url + `?subject=${SUBJECT}#/glossary`); await page.reload(); await page.waitForSelector('.gldock', { timeout: 25000 }); await wait(700);
  return { page, E };
}

/** what is wrong with the dock as it is on the screen now */
const problems = page => page.evaluate(() => {
  const d = document.querySelector('.gldock'), f = document.querySelector('#ns-fab'), t = document.querySelector('.ns-tabs');
  const R = e => e.getBoundingClientRect(), hit = (a, c) => a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1;
  const tutor = f && !f.hidden && getComputedStyle(f).opacity !== '0' ? [...f.querySelectorAll('.ns-fabface,.nm')].filter(x => getComputedStyle(x).display !== 'none').map(R) : [];
  const tabs = t && getComputedStyle(t).visibility !== 'hidden' && R(t).top < innerHeight ? R(t) : null, bad = [];
  for (const c of d.querySelectorAll('.grow,.btn')) {
    const r = R(c), txt = c.textContent.trim(); if (!r.width || !txt) continue;
    if (tutor.some(x => hit(r, x))) bad.push('under the tutor: ' + txt);
    if (tabs && hit(r, tabs)) bad.push('under the tabs: ' + txt);
    if (r.right > innerWidth + 1 || r.left < -1) bad.push('off the screen: ' + txt);
    // at most two words a line, at least two lines' room: “Δεν επιλέχθηκε κάρτα” on 4–6 lines was one syllable a line
    const lines = Math.round(r.height / (parseFloat(getComputedStyle(c).lineHeight) || 20)), words = txt.split(/\s+/).length;
    if (lines > Math.max(2, Math.ceil(words / 2))) bad.push(`${lines} lines: ${txt}`);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('the page scrolls sideways');
  return bad;
});

(async () => {
  const browser = await chromium.launch();
  const url = await appUrl(ROOT);

  console.log('A. small screens');
  for (const lang of ['el', 'ru', 'fr', 'en', 'ar-EG']) for (const width of [320, 360, 414, 480, 640, 800, 1024]) {
    const { page, E } = await glossary(browser, url, width, lang); const bad = [];
    for (const state of ['idle', 'choosing', 'picked']) {
      if (state === 'choosing') await page.click('.gldock .btn');
      if (state === 'picked') await page.click('.gldock .btn.ghost');
      await wait(250);
      for (const where of ['middle', 'end']) {
        await page.evaluate(w => window.scrollTo(0, w === 'middle' ? document.body.scrollHeight / 2 : document.body.scrollHeight), where); await wait(350);
        bad.push(...(await problems(page)).map(p => `${state}, ${where}: ${p}`));
        if (where === 'middle') { await page.mouse.wheel(0, -200); await wait(400); bad.push(...(await problems(page)).map(p => `${state}, ${where}, tabs back: ${p}`)); }
      }
      if (width === 360 && (lang === 'el' || lang === 'ar-EG')) await page.screenshot({ path: `${SHOTS}/gl_dock_${lang}_${state}.png` });
    }
    ok(!bad.length && !E.length, `${lang} ${width} px: the dock fits` + (bad.length || E.length ? ' — ' + [...bad, ...E].slice(0, 4).join(' | ') : ''));
    await page.context().close();
  }

  console.log('B. the dock follows the view');
  {
    const { page, E } = await glossary(browser, url, 390, 'en');
    const count = () => page.$eval('.gldock .grow', s => s.textContent.trim());
    const drillBtn = () => page.$('.gldock .btn.primary:has-text("🎯")');
    await page.click('.gldock .btn'); await wait(250);
    const rows = await page.$$eval('.glitem', l => l.map(r => ({ id: r.dataset.row, term: r.querySelector('.glopen b').textContent.trim() })));
    // a term of a third card that is found by its own word and not the first two
    const third = rows.slice(2).find(r => r.term.length > 3 && rows.filter(x => x.term.toLowerCase().includes(r.term.toLowerCase())).length === 1);
    ok(rows.length > 3 && third, `the glossary has cards (${rows.length}) and one found by its term alone (${third?.term})`);
    for (const r of rows.slice(0, 2)) await page.check(`.glitem[data-row="${r.id}"] input[type=checkbox]`);
    await wait(200);
    ok(/^2\b/.test(await count()), 'two cards picked: the dock counts 2 — ' + (await count()));
    await page.fill('.glsearch', third.term); await wait(300);
    ok((await page.$$('.glitem')).length === 1 && /^No card/i.test(await count()), 'a search that shows neither: the dock counts none of them — ' + (await count()));
    ok(await page.$eval('.gldock .btn.primary', b => b.disabled) && !(await page.$('.gldock .btn.ghost:has-text("Clear")')), '… so Practice is off and there is nothing to clear here');
    await page.check(`.glitem[data-row="${third.id}"] input[type=checkbox]`); await wait(200);
    ok(/^1\b/.test(await count()), 'the card it shows picked: the dock counts 1 — ' + (await count()));
    await page.fill('.glsearch', 'zzzz-no-such-term'); await wait(300);
    ok(!(await page.$('.gldock')), 'a view with no cards has no dock');
    await page.fill('.glsearch', ''); await wait(300);
    ok(/^3\b/.test(await count()), 'back to every card: all three picks are still there — ' + (await count()));
    await page.fill('.glsearch', third.term); await wait(300);
    await (await drillBtn()).click();
    ok(await until(() => page.evaluate(() => location.hash.startsWith('#/termdrill'))) && await until(async () => (await page.$$('.tdchip')).length === 1), 'Practice drills only the picked card the view shows: 1 card');
    await page.goto(url + `?subject=${SUBJECT}#/glossary`); await page.waitForSelector('.gldock'); await wait(400);
    ok(/^3\b/.test(await count()), 'the drill leaves the picks as they were: 3 — ' + (await count()));
    await (await drillBtn()).click();
    ok(await until(async () => (await page.$$('.tdchip')).length === 3), 'Practice again from every card drills all three, not the last drill’s one card');
    await page.goto(url + `?subject=${SUBJECT}#/glossary`); await page.waitForSelector('.gldock'); await wait(400);
    await page.click('.gldock .btn:has-text("☑️")'); await wait(200);   // Choose cards to study: the checkboxes and Clear
    await page.fill('.glsearch', third.term); await wait(300);
    await page.click('.gldock .btn.ghost:has-text("Clear")'); await wait(200);
    await page.fill('.glsearch', ''); await wait(300);
    ok(/^2\b/.test(await count()), 'Clear clears only the picks the view shows: the other two stay — ' + (await count()));
    ok(!E.length, 'no page errors' + (E.length ? ': ' + E.join(' | ') : ''));
    await page.context().close();
  }

  await browser.close();
  console.log(fails ? `\n❌ ${fails} failed` : '\n✅ the glossary dock: all passed');
  process.exit(fails ? 1 : 0);
})();
