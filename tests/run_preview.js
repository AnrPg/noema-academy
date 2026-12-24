/* #/run: ‹ and › look back at the exercises already met in a round, view only (src/features/study/ui/screens/round.ts).
     the first exercise has no ‹ ›; after one answer and Next, ‹ shows the first one as it was left (answered, inert,
     a “View only” tag, no Next), the current one kept as it was under it (hidden, not answered by the keyboard);
     “Back to exercise N” returns to it; the round goes on to its summary as before; 320 px, nothing wider; Greek labels.
   Usage: node tests/run_preview.js <prepared-repo-dir> */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');   // the app over http, as the website serves it (tests/serve.js)
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
/** answers the exercise in play: its first choice (key 1 of the card's widget), then Check */
const answer = page => page.evaluate(() => { const c = [...document.querySelectorAll('main .runner .ex')].find(x => !x.closest('[hidden]')); c._w.keys?.(0); c._check(); return c._locked(); });
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 15000, step = 200) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (e) { } await wait(step); } return null; };

/** what the round page shows now */
const look = page => page.evaluate(() => {
  const main = document.querySelector('main'), vis = el => !!el && el.offsetParent !== null;   // shown on screen (a [hidden] .row is display:none too)
  const btn = re => [...main.querySelectorAll('.runtop .iconbtn')].find(b => re.test(b.getAttribute('aria-label') || ''));
  const prev = btn(/previous|προηγούμενη/i), next = btn(/next exercise|επόμενη άσκηση/i);
  const shown = [...main.querySelectorAll('.runner .ex')].filter(vis);
  const ctx = NoemaCore.studyUi.current().app.round?.actor.snapshot.context;
  return {
    hash: location.hash, i: ctx?.i, count: main.querySelector('.runtop b.tiny')?.textContent,
    prev: prev ? !prev.disabled : null, next: next ? !next.disabled : null,
    shown: shown.length, shownInert: shown.map(x => !!x.closest('.runpast')), shownLocked: shown.map(x => x._locked?.()),
    shownQ: shown.map(x => (x.querySelector('.q')?.textContent || '').slice(0, 50)),
    tag: [...main.querySelectorAll('.runner > .tiny .pill')].map(p => p.textContent.trim()).join('|'),
    nextBtn: vis(main.querySelector('[data-next]')), back: [...main.querySelectorAll('.runner .btn')].filter(vis).map(b => b.textContent.trim()).join('|'),
    summary: !!main.querySelector('.summary'), wide: document.documentElement.scrollWidth > innerWidth,
  };
});

(async () => {
  const browser = await chromium.launch();
  const url = await appUrl(ROOT);
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const page = await ctx.newPage(); const E = [];
  page.on('pageerror', e => E.push('PAGEERROR ' + e.message));
  const boot = async lang => {
    await page.goto(url);
    await page.evaluate(l => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); localStorage.setItem('noema1:current', JSON.stringify({ acc: 'anr' })); localStorage.setItem('noema1:anr:a:settings', JSON.stringify({ onboarded: Date.now(), world: 'both', character: 'owl', lang: l })); }, lang);
    await page.goto(url + '?account=anr'); await until(() => page.$('.ns-hello'));
    await page.goto(url + '?account=anr#/shelf'); await until(() => page.$('[data-subject]')); await page.click('[data-subject]'); await until(() => page.$('.subjhead'));
    return until(() => page.evaluate(() => !!window.NoemaCore?.studyUi?.current?.()?.app && !!NoemaCore.studyUi.subject()));
  };
  const start = () => page.evaluate(() => { const { ALL_EX } = NoemaCore.studyUi.subject(); const l = ALL_EX.filter(e => ['mcq', 'tf'].includes(e.type)).slice(0, 3); NoemaCore.studyUi.current().app.startRound(l, { title: 'Test round' }); return l.map(e => e.id); });
  ok(await boot('en'), 'a subject is open');

  console.log('A. a round of 3: the first exercise has no ‹ ›');
  await start();
  await wait(600);
  let s = await look(page);
  ok(s.hash === '#/run' && s.count === '1/3' && s.prev === null && s.shown === 1, 'the first exercise alone, no ‹ ›: ' + JSON.stringify(s));

  console.log('B. answer it, Next: ‹ appears');
  await answer(page);
  await wait(400);
  const firstQ = (await look(page)).shownQ[0];
  await page.click('main [data-next]'); await wait(500);
  s = await look(page);
  ok(s.i === 1 && s.count === '2/3' && s.prev === true && s.next === false && s.shown === 1 && !s.shownLocked[0], 'on the 2nd, unanswered: ‹ on, › off: ' + JSON.stringify(s));
  const secondQ = s.shownQ[0];
  await page.screenshot({ path: SHOTS + '/run_preview_current.png' });

  console.log('C. ‹: the first one, as it was left, view only');
  await page.click('main .runtop .iconbtn[aria-label="Previous exercise"]'); await wait(300);
  s = await look(page);
  ok(s.shown === 1 && s.shownQ[0] === firstQ && s.shownInert[0] && s.shownLocked[0], 'the 1st exercise, answered and inert: ' + JSON.stringify(s));
  ok(s.count === '1/3' && s.prev === false && s.next === true && s.tag.includes('View only') && !s.nextBtn && /Back to exercise 2/.test(s.back), 'counter 1/3, “View only”, no Next, “Back to exercise 2”: ' + JSON.stringify(s));
  await page.screenshot({ path: SHOTS + '/run_preview_past.png' });
  // a click on an option or a key press changes nothing in the past card, and the hidden current one is not answered by the keyboard
  const before = await page.evaluate(() => document.querySelector('main .runpast:not([hidden]) .ex').innerHTML);
  for (const box of await page.$$eval('main .runpast:not([hidden]) .ex :is(button,input,textarea)', l => l.map(b => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })))
    await page.mouse.click(box[0], box[1]);
  await wait(300);
  ok(await page.evaluate(b => document.querySelector('main .runpast:not([hidden]) .ex').innerHTML === b && !document.querySelector('.modal'), before), 'clicks on the past card change nothing');
  await page.keyboard.press('1'); await page.keyboard.press('Enter'); await wait(300);
  const st = await page.evaluate(() => NoemaCore.studyUi.current().app.round.actor.snapshot);
  ok(st.state === 'asking' && st.context.i === 1, 'the keyboard did not answer the hidden current exercise: ' + st.state);
  ok(await page.evaluate(() => { const p = document.querySelector('main .runpast:not([hidden]) .ex'); return !!p.querySelector('.q') && p.closest('[inert]') === null; }), 'the past card stays readable (not inert: screen readers read it)');

  console.log('D. › and “Back to exercise 2”');
  await page.click('main .runtop .iconbtn[aria-label="Next exercise"]'); await wait(300);
  s = await look(page);
  ok(s.shown === 1 && s.shownQ[0] === secondQ && !s.shownInert[0] && !s.shownLocked[0] && !s.tag.includes('View only'), '› back to the current one, still open: ' + JSON.stringify(s));
  await page.click('main .runtop .iconbtn[aria-label="Previous exercise"]'); await wait(200);
  await page.click('main .btn:has-text("Back to exercise 2")'); await wait(300);
  s = await look(page);
  ok(s.shownQ[0] === secondQ && !s.shownLocked[0] && s.count === '2/3', '“Back to exercise 2” too');

  console.log('D2. Enter on ‹ only looks back, it never answers nor moves the round on');
  await answer(page); await wait(300);
  await page.focus('main .runtop .iconbtn[aria-label="Previous exercise"]'); await page.keyboard.press('Enter'); await wait(300);
  s = await look(page);
  ok(s.i === 1 && s.count === '1/3' && s.shownQ[0] === firstQ && !s.nextBtn, 'Enter on ‹: the 1st shown, the round still on the 2nd, no Next on screen: ' + JSON.stringify(s));
  await page.click('main .btn:has-text("Back to exercise 2")'); await wait(300);

  console.log('E. answered but not moved on: look back, come back, Next still there');
  await page.click('main .runtop .iconbtn[aria-label="Previous exercise"]'); await wait(200);
  await page.click('main .runtop .iconbtn[aria-label="Next exercise"]'); await wait(200);
  s = await look(page);
  ok(s.nextBtn && s.shownLocked[0], 'the answered current one keeps its feedback and Next: ' + JSON.stringify(s));
  await page.click('main [data-next]'); await wait(400);
  s = await look(page);
  ok(s.count === '3/3' && s.prev === true, 'the 3rd');
  await page.click('main .runtop .iconbtn[aria-label="Previous exercise"]'); await wait(150);
  await page.click('main .runtop .iconbtn[aria-label="Previous exercise"]'); await wait(150);
  s = await look(page);
  ok(s.shownQ[0] === firstQ && s.prev === false && s.count === '1/3', '‹ ‹ goes back two');
  ok(await page.evaluate(() => document.querySelectorAll('main .runcard').length === 3 && [...document.querySelectorAll('main .runcard')].every(w => w.children.length === 1)), 'one stable wrapper per exercise, the cards never moved');

  console.log('E2. a redraw of the page (a new source filter) keeps the past and the numbers');
  await page.evaluate(() => NoemaCore.studyUi.current().app.rerender()); await wait(400);
  s = await look(page);
  ok(s.count === '3/3' && s.prev === true, 'after the redraw: 3/3 and ‹: ' + JSON.stringify(s));
  await page.click('main .runtop .iconbtn[aria-label="Previous exercise"]'); await wait(200);
  s = await look(page);
  ok(s.count === '2/3' && s.shownQ[0] === secondQ, '‹ shows the 2nd as 2/3');
  await page.click('main .runtop .iconbtn[aria-label="Previous exercise"]'); await wait(150);

  console.log('F. 320 px');
  await page.setViewportSize({ width: 320, height: 700 }); await wait(300);
  s = await look(page);
  ok(!s.wide, 'nothing wider than 320 px');
  await page.screenshot({ path: SHOTS + '/run_preview_320.png' });

  console.log('G. the round still ends in its summary');
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.click('main .btn:has-text("Back to exercise 3")'); await wait(200);
  await answer(page); await wait(300);
  await page.click('main [data-next]'); await wait(500);
  ok((await look(page)).summary, 'the summary');

  console.log('H. in Greek');
  ok(await boot('el'), 'a subject is open (Greek menus)');
  await start(); await wait(600);
  await answer(page); await wait(300);
  await page.click('main [data-next]'); await wait(400);
  await page.click('main .runtop .iconbtn[aria-label="Προηγούμενη άσκηση"]'); await wait(300);
  const el = await page.evaluate(() => [...document.querySelectorAll('main .runtop .iconbtn')].map(b => b.title).join(' | ') + ' · ' + document.querySelector('main .runner > .tiny .pill')?.textContent + ' · ' + [...document.querySelectorAll('main .runner .btn')].filter(b => b.offsetParent).map(b => b.textContent.trim()).join(' | '));
  ok(/Επόμενη άσκηση/.test(el) && /Μόνο προβολή/.test(el) && /Πίσω στην άσκηση 2/.test(el), 'Greek labels: ' + el);
  await page.screenshot({ path: SHOTS + '/run_preview_el.png' });

  ok(!E.length, 'no page errors: ' + E.join(' | '));
  await browser.close();
  console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
  process.exit(fails ? 1 : 0);
})();
