/* The foundations in a real browser (docs/LANGUAGES.md D9–D11, §6.7) over the mini course: lesson S00 (the types of languages,
   the overview, its quiz) and S01 in four languages together, gating per language, an extra lesson for one language,
   the grammar page with the same point in the other languages.
   Usage: node tests/lang_lessons.js <prepared-repo-dir> */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');   // the app over http, as the website serves it (tests/serve.js)
const path = require('path'), fs = require('fs'), os = require('os'), { execSync } = require('child_process');
const SRC = path.resolve(process.argv[2] || path.join(__dirname, '..'));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
// a light copy with the mini course as the only language course (the hand-made mini course is its own little app:
// next to the real courses it would break their common order, D13); the catalogues of phenomena come along (D14)
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'noema-lessons-'));
fs.cpSync(SRC, ROOT, { recursive: true, filter: p => !/[\\/](\.git|dist|data)([\\/]|$)/.test(path.relative(SRC, p) ? '/' + path.relative(SRC, p) : '') && !/[\\/]library[\\/](subjects[\\/]|languages[\\/](?!_phenomena|_typology))/.test(p) });
fs.cpSync(path.join(SRC, 'tests', 'fixtures', 'lang-mini'), path.join(ROOT, 'library', 'languages', 'lang-mini'), { recursive: true });
execSync('python3 tools/build.py', { cwd: ROOT, stdio: 'pipe' });
const SUBJ = 'lang:lang-mini', BASE = '#/lang/lang-mini';

/** Answer what is on screen, rightly or wrongly. */
async function answer(page, right = true) {
  const a = await page.evaluate(() => { const c = NoemaLangUI.UI.current; if (!c) return null; const C = NoemaLangUI.UI.C;
    if (c.kind !== 'item') { const x = C.lang[c.lang].lex[c.lex], k = (x.senses || [])[0]; return { kind: c.kind, gloss: k ? C.concepts[k].gloss : x.role, lemma: x.lemma, lang: c.lang }; }
    return { kind: 'item', type: c.it.type, answer: c.it.answer, index: (c.it.options || []).indexOf(c.it.answer), size: c.it.size, lang: c.it.lang }; });
  if (!a) return null;
  if (a.kind === 'intro') { await page.click('.lx-stage .lx-next'); return a; }
  const pick = async want => { const opts = await page.$$('.lx-stage .lx-opts:not([data-done]) .lx-opt'); let hit = null;
    for (const o of opts) { const t = (await o.innerText()).replace(/^\d+\s*/, '').trim(); if ((t === want.normalize('NFC')) === right) { hit = o; break; } } await (hit || opts[0]).click(); };
  if (a.kind === 'rec') await pick(a.gloss);
  else if (a.kind === 'prod') {
    if (!right) await page.click('.lx-stage button:has-text("Show me")');
    else { const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(a.lemma)].map(s => s.segment).filter(t => t.trim());
      for (const p of parts) { for (const t of await page.$$('.lx-stage .lx-tile1:not([disabled])')) if ((await t.innerText()) === p) { await t.click(); break; } } }
  } else if (a.type === 'choose') {   // options are shown in the item's order
    const opts = await page.$$('.lx-stage .lx-opts:not([data-done]) .lx-opt'); await opts[right ? a.index : (a.index + 1) % opts.length].click();
  }
  else {   // build: the tiles of the stored sentence, in order
    const toks = await page.evaluate(() => { const it = NoemaLangUI.UI.current.it; return NoemaLangUI.UI.C.lang[it.lang].sentenceById[it.sentence].tokens.filter(t => !t.p).map(t => t.t); });
    if (!right) await page.click('.lx-stage button:has-text("Show me")');
    else for (const t of toks) { for (const b of await page.$$('.lx-stage .lx-tile1:not([disabled])')) if ((await b.innerText()) === t) { await b.click(); break; } }
  }
  await wait(40);
  const next = await page.$('.lx-stage .lx-next'); if (next) await next.click();
  return a;
}
/** Go through a running lesson: screens, words, drills, the check. wrongIn: languages where the check is answered wrongly. */
async function runThrough(page, wrongIn = []) {
  for (let guard = 0; guard < 400; guard++) {
    await wait(30);
    if (await page.$('.lx-result:has-text("Lesson check done"), .lx-result:has-text("Well done")')) { const more = await page.$('.lx-result .lx-continue'); if (!more) return true; await more.click(); continue; }   // D22: the ladder, step by step
    const cur = await page.evaluate(() => { const c = NoemaLangUI.UI.current; return c ? { check: !!c.check, lang: c.lang || c.it?.lang, shown: !!document.querySelector('.lx-stage .lx-ex') } : null; });
    if (cur?.shown && !(await page.$('.lx-stage .lx-next'))) { await answer(page, !(cur.check && wrongIn.includes(cur.lang))); continue; }
    const nx = await page.$('.lx-stage .lx-next'); if (nx) { await nx.click(); continue; }
  }
  return false;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, body: '' }));
  const page = await ctx.newPage(); const E = []; page.on('pageerror', e => E.push(e.message));
  const url = await appUrl(ROOT);
  await page.goto(url); await page.evaluate(async () => { await NoemaCore.learning.clear('anr'); localStorage.clear(); localStorage.setItem('noema1:anr:a:settings', JSON.stringify({ onboarded: Date.now(), world: 'both' })); });   // the frame's first-run questions answered   // a new learner: the learning log too (ADR 053)
  await page.goto(url + '?account=anr&subject=' + SUBJ); await wait(1200);
  ok(await page.evaluate(() => location.hash) === BASE, 'a course opens inside the frame, at its own address (' + BASE + ')');
  const card = page.locator('.lx-fgo[data-node]');
  ok(await card.count() === 1 && /S00/.test(await card.innerText()) && (await card.locator('.ns-pill').innerText()).split(' ').length === 4, 'home: the next lesson is S00, for all four languages together');
  ok(await page.locator('.lx-lessonnode').count() === 3 && /S01/.test(await page.locator('.lx-lessonnode >> nth=1').innerText()), 'the map lists the lessons with their step');

  // ---------- S00: the types of languages, the overview, the quiz ----------
  ok(await page.locator('.lx-native-ask').count() === 1, 'D19: a course asks once for the native language while it is not known');
  await page.evaluate(() => { const k = 'noema1:anr:a:settings'; NoemaCore.storage.kv.set(k, JSON.stringify({ ...JSON.parse(NoemaCore.storage.kv.get(k) || '{}'), native: { code: 'tr' } })); });   // D19: a Turkish native speaker
  await page.click('.lx-fgo[data-node="fd.00"]'); await wait(300);
  ok(await page.locator('.lx-typology [data-type]').count() === 4 && /Isolating[\s\S]*🇨🇳/.test(await page.locator('.lx-typology').innerText()), 'S00 begins with the four types; each course language under its type');
  await page.click('.lx-stage .lx-next'); await wait(200);
  ok(await page.locator('.lx-overview').count() === 1 && /special from the very beginning/.test(await page.locator('.lx-overview').innerText()), 'then the overview of the language with its peculiarities');
  await page.click('.lx-overview button:has-text("Chinese")'); await wait(100);   // in a lesson the overview names the same overview in the other languages (the frame's strip is folded away)
  ok(/Tones/.test(await page.locator('.lx-overview').innerText()), 'the other languages switch the overview to another language (Chinese: tones)');
  { const t = await page.locator('.lx-forlearner').innerText().catch(() => '');
    ok(/New for you/.test(t) && /Turkish/.test(t) && /familiar/i.test(t), 'D16: what is new and what is familiar is computed from the learner\'s languages (' + (t.match(/\d+ new · \d+ familiar/) || ['?'])[0] + ')'); }
  ok(await runThrough(page, ['he']), 'S00 runs to the end');
  const res = await page.locator('.lx-result').innerText();
  ok(/Arabic: 3\/3[\s\S]*passed/.test(res) && /Hebrew: 0\/3[\s\S]*not yet/.test(res), 'the check: Arabic passed, Hebrew not yet (answered wrongly)');
  await page.screenshot({ path: (process.env.SHOTS || '/tmp/noema_shots') + '/lx_lesson_s00.png' });
  const st = await page.evaluate(() => { const { C, L } = NoemaLangUI.UI; return Object.fromEntries(C.languages.map(c => [c, NoemaLang.nodeStates(C, L, c)])); });
  ok(st.ar['fd.01'] === 'open' && st.he['fd.01'] === 'locked' && st.zh['fd.01'] === 'open', 'S01 opens only where S00 was passed');

  // ---------- S01 in three languages; an extra lesson for German ----------
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/home'); await wait(900);   // the course's own home address of the older whole page: the frame's course home
  ok(await page.evaluate(() => location.hash) === BASE, 'an address of the course\'s own (#/home) opens inside the frame');
  const rows = await page.locator('.lx-flist .ns-item[data-node]').evaluateAll(bs => bs.map(b => b.dataset.node + ' ' + b.textContent));
    ok(rows.length === 1 && /^fd\.01 [\s\S]*S01[\s\S]*Arabic · 🇨🇳 Chinese · 🇩🇪 German/.test(rows[0]) && await page.locator('.lx-fgo[data-node="fd.00"] .ns-pill').innerText() === '🇮🇱', 'home: Hebrew repeats S00 (the big card), the others go on to S01 together (' + rows.join(' | ') + ')');
  await page.click('.lx-flist .ns-item[data-node="fd.01"]'); await wait(500);
  ok(await page.evaluate(() => location.hash) === BASE + '/lesson/fd.01', 'the row opens the lesson page');
  await page.click('.lx-continue'); await wait(300);
  ok(await page.evaluate(() => NoemaLangUI.UI.current?.kind === 'intro') && await page.locator('.lx-gram').count() === 0, 'D22: S01 starts with its words (theory comes after the words)');
  ok(await runThrough(page), 'S01 runs to the end: grammar, the word in three languages, drills, the check');
  const st2 = await page.evaluate(() => { const { C, L } = NoemaLangUI.UI; return Object.fromEntries(C.languages.map(c => [c, NoemaLang.nodeStates(C, L, c)])); });
  ok(st2.ar['fd.01'] === 'passed' && st2.ar['core.1'] === 'open' && st2.de['fd.01x'] === 'open' && st2.de['core.1'] === 'locked' && st2.zh['core.1'] === 'open', 'after S01: core.1 opens in Arabic and Chinese; German first has its extra lesson');
  const did = await page.evaluate(() => Object.keys(NoemaLangUI.UI.L.langs.ar.fns));
  ok(did.includes('fn.root.pattern'), 'the Arabic roots quiz was part of the lesson (its practice is stored)');

  // ---------- the lesson page and the grammar page ----------
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/lesson/fd.01'); await wait(800);
  await page.evaluate(() => { NoemaLangUI.UI.lang = 'zh'; }); await page.goto(url + '?account=anr&subject=' + SUBJ + '#/lesson/fd.01'); await wait(800);
  await page.click('.lx-subbar .lx-flagchip[data-lang=zh]'); await wait(300);
  ok(/other languages also learn[\s\S]*Roots and patterns/.test(await page.locator('.view').innerText()), 'the Chinese lesson page points to what Arabic and Hebrew also learn at this step');
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/fn/fn.root.pattern/ar'); await wait(800);
  await page.click('details.lx-fsec:has(.lx-across) > summary'); await wait(100);   // the frame's look: the other languages in a fold (lang-gram.ts)
  ok(await page.locator('.lx-across tr').count() === 4 && /not written yet/.test(await page.locator('.lx-across').innerText()), 'the grammar page shows the same point in all four languages (German, Chinese: not written)');
  await page.click('.lx-across button:has-text("Hebrew")'); await wait(400);
  ok(await page.evaluate(() => location.hash) === BASE + '/fn/fn.root.pattern/he' && /כ-ת-ב/.test(await page.locator('.lx-gram').textContent()), 'a link opens the same point in Hebrew');   // (its parts folded in the frame's look)
  await page.setViewportSize({ width: 380, height: 800 }); await page.goto(url + '?account=anr&subject=' + SUBJ + '#/lesson/fd.00'); await wait(800);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'phone width: the lesson page does not scroll sideways');
  // ---------- D18: notes from the learner's languages, the library of peculiarities, the languages in ⚙️ Settings ----------
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/fn/fn.definite/de'); await wait(900);
  { const mine = [...new Set(await page.locator('[data-cmp="yours"] [data-for]').evaluateAll(els => els.map(e => e.dataset.for)))];
    ok(mine.join() === 'tr' && await page.locator('details[data-cmp="others"]:not([open])').count() >= 1, 'R1: a Turkish native (a supported native) sees the Turkish notes among their languages, the other languages folded (' + (mine.join(', ') || 'none') + ')'); }
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/settings'); await wait(700);
  await page.selectOption('.lx-nativesel', 'ja'); await wait(300);
  ok(await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get('noema1:anr:a:settings')).native?.code === 'ja'), 'Settings: the native language is set (Japanese), for the account');
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/fn/fn.definite/de'); await wait(900);
  { const mine = await page.locator('[data-cmp="yours"] [data-for]').evaluateAll(els => els.map(e => e.dataset.for));
    ok(mine.length && mine.every(x => x === 'ja'), '… and only its notes open on the grammar page (' + mine.join(', ') + ')'); }
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/peculiar/de'); await wait(900);
  { const n = await page.locator('.lx-pec').count(), t = await page.locator('.lx-view').textContent();   // the frame's look: the groups after the first one folded
    // … and the counts behind the (i) beside the title (the page's model: what is new, what is familiar)
    const m = await page.evaluate(() => { const x = NoemaShell.area5.now().langPorts().words.peculiar('de'); return { nNew: x.nNew, nFam: x.nFam }; });
    ok(n > 50 && await page.locator('.lx-view h1 .ns-hint').count() === 1 && m.nNew > 0 && m.nFam > 0 && /✨/.test(t) && /familiar from/.test(t), `D18: the library of German peculiarities (${n} entries, new / familiar marked, any order)`); }
  await page.evaluate(() => { const U = NoemaLangUI.UI, N = window.NoemaLang; for (const id of Object.keys(U.C.lang.de.lex).slice(0, 6)) N.review(U.C, U.L, 'de', id, 'r', true, 0); });
  await page.goto(url + '?account=anr&subject=' + SUBJ + '#/fn/fn.plural.noun/de'); await wait(900);
  if (await page.locator('.lx-gram details[data-k=examples]').count()) await page.click('.lx-gram details[data-k=examples] > summary');   // the frame's look: the sentences in a fold (lang-gram.ts)
  if (await page.locator('.lx-gram .lx-tok').count()) { await page.locator('.lx-gram .lx-tok').first().click(); await wait(200);
    ok(await page.locator('.lx-pop .lx-card').count() === 1, 'D20: a word of a sentence opens its card on tap (its meaning on hover)'); await page.click('.lx-pop button:has-text("✕")'); }
  else ok(false, 'D20: the example sentences are shown word by word');
  ok(!E.length, 'no page errors ' + JSON.stringify(E.slice(0, 3)));
  await browser.close(); fs.rmSync(ROOT, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();
