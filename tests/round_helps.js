/* The round's helps (src/features/study/ui/exercise/helps.ts, card.ts; NoemaCore.learner.study): 💡 Hint beside Check,
     refused before a few seconds of thought; then one level at a time with the pack's own words, each recorded in the log
     (hint.used); the fifth level is the solution (the card's reveal, counted as not known, no "what happened?"); after a
     wrong answer "What happened?" offers six one-tap reasons, the tap is recorded (error.cause_reported) and thanked;
     the Mistakes gym still opens with its rounds; 320 px, nothing wider; Greek labels.
   Usage: node tests/round_helps.js <prepared-repo-dir> */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');   // the app over http, as the website serves it (tests/serve.js)
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 15000, step = 200) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (e) { } await wait(step); } return null; };

/** the card in play and what it shows */
const look = page => page.evaluate(() => {
  const c = [...document.querySelectorAll('main .runner .ex')].find(x => !x.closest('[hidden]'));
  const t = s => (c.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim();
  return {
    hintBtn: t('.ex-hintbtn'), note: t('.ex-hintbtn + .tiny'), hints: [...c.querySelectorAll('.ex-hint')].map(h => h.textContent.replace(/\s+/g, ' ').trim().slice(0, 80)),
    locked: c._locked(), explain: !!c.querySelector('.explain'), wh: [...c.querySelectorAll('.ex-wh button')].map(b => b.textContent.trim()), whText: t('.ex-wh'),
    wide: document.documentElement.scrollWidth > innerWidth,
  };
});
const click = (page, sel) => page.evaluate(s => { const c = [...document.querySelectorAll('main .runner .ex')].find(x => !x.closest('[hidden]')); c.querySelector(s).click(); }, sel);
const logged = (page, type) => page.evaluate(async t => (await NoemaCore.learning.events()).filter(e => e.type === t).map(e => ({ item: e.item, ...e.data })), type);

(async () => {
  const browser = await chromium.launch();
  const url = await appUrl(ROOT);
  const ctx = await browser.newContext({ viewport: { width: 320, height: 800 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, body: '' }));
  const page = await ctx.newPage(); const E = [];
  page.on('pageerror', e => E.push('PAGEERROR ' + e.message));
  await page.goto(url);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); localStorage.setItem('noema1:current', JSON.stringify({ acc: 'anr' })); localStorage.setItem('noema1:anr:a:settings', JSON.stringify({ onboarded: Date.now(), world: 'both', character: 'owl', lang: 'el' })); });
  await page.goto(url + '?account=anr'); await until(() => page.$('.ns-hello'));
  await page.goto(url + '?account=anr#/shelf'); await until(() => page.$('[data-subject]')); await page.click('[data-subject]'); await until(() => page.$('.subjhead'));
  ok(await until(() => page.evaluate(() => !!window.NoemaCore?.studyUi?.current?.()?.app && !!NoemaCore.studyUi.subject())), 'a subject is open');
  await page.evaluate(() => { const { ALL_EX } = NoemaCore.studyUi.subject(); const l = ALL_EX.filter(e => e.type === 'mcq' && Array.isArray(e.options) && typeof e.answer === 'number').slice(0, 2); NoemaCore.studyUi.current().app.startRound(l, { title: 'Test round' }); });
  await wait(600);
  /** the exercise in play (the round may shuffle) */
  const playing = () => page.evaluate(() => [...document.querySelectorAll('main .runner .ex')].find(x => !x.closest('[hidden]')).dataset.ex);
  const first = await playing();

  console.log('A. too soon: think first');
  let s = await look(page);
  ok(/Νύξη/.test(s.hintBtn) && !s.hints.length, 'a 💡 Hint button, in Greek, no hint yet: ' + s.hintBtn);
  await page.focus('main .ex-hintbtn'); await page.keyboard.press('Enter'); await until(async () => (await look(page)).note);
  s = await look(page);
  ok(/Σκέψου/.test(s.note) && !s.hints.length, 'asked at once (Enter on 💡): think first, no hint: ' + s.note);
  ok(!s.locked, 'Enter on 💡 asks for a hint, it does not check the answer');

  console.log('B. after the time to think: one level at a time, then the solution');
  await wait(8200);
  for (let n = 1; n <= 4; n++) {
    await click(page, '.ex-hintbtn'); await until(async () => (await look(page)).hints.length === n);
    s = await look(page);
    ok(s.hints.length === n && !s.locked, `hint ${n}: ${s.hints[n - 1]}`);
  }
  ok(/λύση/i.test(s.hintBtn), 'the fifth level is the solution: ' + s.hintBtn);
  await page.evaluate(() => document.querySelector('main .ex-hints').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(SHOTS, 'round_helps_hints.png') });
  await click(page, '.ex-hintbtn'); await until(async () => (await look(page)).locked);
  s = await look(page);
  ok(s.locked && s.explain && !s.wh.length, 'the solution shown: answered, counted as not known, no "what happened?"');
  let hints = await logged(page, 'hint.used');
  ok(hints.length === 5 && hints.every(h => h.item === first) && hints.map(h => h.level).join() === '1,2,3,4,5', 'five hints in the log, levels 1–5: ' + JSON.stringify(hints));
  const ans = await page.evaluate(async id => (await NoemaCore.learning.events()).filter(e => e.type === 'answer.given' && e.item === id).map(e => e.data.ok), first);
  ok(ans.length === 1 && ans[0] === false, 'its answer is recorded as not known: ' + JSON.stringify(ans));

  console.log('C. a wrong answer: what happened?');
  await page.evaluate(() => document.querySelector('main [data-next]').click()); await wait(500);
  const second = await playing();
  await page.evaluate(id => { const { ALL_EX } = NoemaCore.studyUi.subject(); const c = [...document.querySelectorAll('main .runner .ex')].find(x => !x.closest('[hidden]')); const ex = ALL_EX.find(e => e.id === id); const right = String(ex.options[ex.answer]).replace(/[*`_]/g, '').trim().slice(0, 30); const wrong = [...c.querySelectorAll('.opt')].find(b => !b.textContent.includes(right)); wrong.click(); if (!c._locked()) c._check(); }, second);
  await until(async () => (await look(page)).explain);
  s = await look(page);
  ok(s.wh.length === 6 && !s.wide, 'six one-tap reasons, nothing wider than 320 px: ' + s.wh.join(' | '));
  await page.evaluate(() => document.querySelector('main .ex-wh').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(SHOTS, 'round_helps_wh.png') });
  await page.evaluate(() => { const c = [...document.querySelectorAll('main .runner .ex')].find(x => !x.closest('[hidden]')); c.querySelector('.ex-wh [data-cause="confused"]').click(); });
  await until(async () => (await logged(page, 'error.cause_reported')).length);
  s = await look(page);
  const causes = await logged(page, 'error.cause_reported');
  ok(causes.length === 1 && causes[0].item === second && causes[0].cause === 'confused', 'the tap is in the log: ' + JSON.stringify(causes));
  ok(!s.wh.length && /Το σημειώσαμε/.test(s.whText), 'and thanked: ' + s.whText);

  console.log('D. the Mistakes gym opens with its rounds');
  await page.goto(url + '?account=anr#/mistakes'); await wait(1500);
  const g = await page.evaluate(() => ({ train: !!document.querySelector('main .btn.primary'), wide: document.documentElement.scrollWidth > innerWidth }));
  ok(g.train && !g.wide, 'the gym: a round of the open mistakes, nothing wider: ' + JSON.stringify(g));

  ok(!E.length, 'no page errors: ' + E.slice(0, 3).join(' · '));
  await browser.close();
  console.log(fails ? `❌ ${fails} failed` : '✅ all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
