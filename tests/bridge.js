/* 文A language help (engine/wordlink.js, src/features/bridges: NoemaCore.bridges and NoemaShell.bridge, docs/BRIDGE.md).
   Without a browser: words and folding, the longest entry wins, multi-word entries only across spaces, checkBridge (function
   words, markup, orphan anchors, the wrong pack or language; a section the pack lost only warns), tools/bridge.py check / build on the pilot and
   the same block ids as the app.
   In the browser (the Databricks pilot, English → el / ru / ar): the 文A badge, the first-time card (native language, then
   A2 / B1 / B2), "Before you read", the dotted words and the glosses per level, never inside code, diagrams or exercises,
   the word card (translation, other meanings, draft), the anchor's sense, "I know it", help off, the phone's bottom sheet in
   Arabic (right to left), a bridge imported for another pack (a wrong one refused), and every other pair of en el ru ar de fr:
   packs in Greek, Russian, Arabic, German and French (tests/fixtures/bridges), each into the other five languages.
   Usage: node tests/bridge.js <prepared-repo-dir> */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');   // the app over http, as the website serves it (tests/serve.js)
const path = require('path'), fs = require('fs'), vm = require('vm'), { execFileSync } = require('child_process');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 1. without a browser ---------- */
function unit() {
  console.log('— words, matching and the checks, without a browser');
  const ctx = { console, URL, URLSearchParams, TextEncoder, TextDecoder }; ctx.window = ctx; vm.createContext(ctx);   // what a browser page has
  for (const f of ['build/app.js', 'engine/wordlink.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx);
  const W = ctx.NoemaWordlink, C = require('./engines.cjs').content().checkBridge;   // the content checks (build/noema-tools.cjs), as the app's NoemaCore.content
  ok(W.tokenize("Spark's data-skew, don’t 42x").map(t => t.t).join('|') === "Spark's|data-skew|don’t|42x", "words keep ' and - inside them, digits count as letters");
  const idx = W.index([{ k: 'data', forms: [] }, { k: 'data skew', forms: ['data skews'] }, { k: 'κατάσταση', forms: ['καταστάσεις'] }, { k: 'Delta', case: true }]);
  const f = t => W.find(t, idx).map(m => m.entry.k + '=' + m.form).join(' | ');
  ok(f('Data skew hurts; data is fine') === 'data skew=Data skew | data=data', 'the longest entry that starts at a word wins, case does not matter');
  ok(f('data\nskew and data, skew') === 'data=data | data=data', 'the words of one entry are joined by spaces only — never across a line or a comma');
  ok(f('ΚΑΤΑΣΤΑΣΕΙΣ και καταστασεις') === 'κατάσταση=ΚΑΤΑΣΤΑΣΕΙΣ | κατάσταση=καταστασεις', 'Greek forms are found in capitals and without accents');
  ok(f('delta and Delta') === 'Delta=Delta', 'an entry marked case matches only as written');
  ok(JSON.stringify(W.mathRanges('$ \\text{data skew} $ and data$x$s, \\(x\\), $\\text{a $ b}$ then $y')) === '[[0,20],[29,32],[35,40],[42,56]]', 'a formula is found as KaTeX finds it: spaces inside, words around, a $ inside braces, an unclosed one left (no gloss may cut its TeX in two)');
  const pack = { subject: { id: 'p1', language: 'en' }, chapters: [{ id: 'ch01', sections: [{ id: 'ch01-s01', blocks: [{ t: 'p', text: 'A snapshot.' }] }] }] };
  const good = { format: 'noema-bridge', v: 1, pack: 'p1', source: 'en', native: 'ru', status: 'draft',
    entries: [{ k: 'snapshot', pos: 'NOUN', forms: ['snapshots'], band: 3, senses: [{ id: '1', t: 'снимок' }] }], sections: { 'ch01-s01': { terms: ['snapshot'], preview: 'Снимок.' } }, anchors: [] };
  const r0 = C(good, pack);
  ok(!r0.errors.length && r0.counts.entries === 1, 'a correct bridge passes (' + (r0.errors.join('; ') || 'no errors') + ')');
  const bad = (patch, re, what) => { const b = JSON.parse(JSON.stringify(good)); patch(b); const r = C(b, pack); ok(r.errors.some(e => re.test(e)), what + ' → ' + (r.errors[0] || 'NO ERROR')); };
  bad(b => b.entries.push({ k: 'the', pos: 'DET', senses: [{ id: '1', t: 'x' }] }), /function|DET/i, 'a function word is refused');
  bad(b => { b.entries[0].senses[0].t = '<img src=x onerror=alert(1)>'; }, /markup|plain/i, 'markup in a translation is refused');
  { const x = JSON.parse(JSON.stringify(good)); x.sections['ch09-s01'] = { terms: [] }; const r = C(x, pack); ok(!r.errors.length && r.warnings.some(e => /ch09-s01/.test(e)), 'a section the pack no longer has is a warning, not an error (a pack update never breaks its bridges)'); }
  bad(b => { b.anchors.push({ at: 'ch01-s01/bxyz', quote: 'snapshot', k: 'nothing', sense: '1' }); }, /anchor|nothing/i, 'an anchor to a word with no entry is refused');
  bad(b => { b.pack = 'other'; }, /pack/i, 'a bridge of another pack is refused');
  bad(b => { b.native = 'en'; }, /native/i, 'a bridge into the pack\'s own language is refused');
  // a bridge from a translation (docs/BRIDGE.md §2.4): the learner reads the el translation of an en pack → ru
  { const tp = { ...pack, translations: { el: { file: true, chapters: 1 } } }, x = { ...JSON.parse(JSON.stringify(good)), source: 'el', native: 'ru' };
    ok(!C(x, tp).errors.length, 'a bridge from a translation the pack has (el → ru of an en pack) passes');
    ok(C(x, pack).errors.some(e => /translation saved first/.test(e)), 'a bridge from a translation the pack does not have yet is refused (bridges come after the translations)');
    ok(!C({ ...x, native: 'en' }, tp).errors.length, 'el → en: a translation\'s bridge into the pack\'s own language is fine'); }
  // the app: one bridge per pair, keyed "<native>" from the pack's language and "<source>.<native>" from a translation
  { const store = {}, bx = { console, Intl, URL, URLSearchParams, TextEncoder, TextDecoder, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } } }; bx.window = bx; vm.createContext(bx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'build/app.js'), 'utf8'), bx);
    const B = bx.NoemaCore.bridges; store['noema1:u1:a:bridges'] = JSON.stringify({ p1: { ru: { v: 'a', status: 'draft' }, ar: { v: 'b', status: 'draft' }, 'el.ru': { v: 'c', status: 'draft', source: 'el' }, 'el.en': { v: 'd', status: 'reviewed', source: 'el' } } });
    const subj = { id: 'p1', language: 'en' };
    ok(B.pairKey('en', 'ru', 'en') === 'ru' && B.pairKey('el', 'ru', 'en') === 'el.ru' && B.pairKey(null, 'ar', 'en') === 'ar', 'pairKey: "<native>" from the own language, "<source>.<native>" from a translation');
    const own = B.available('u1', 'p1', subj, 'en', 'en'), tr = B.available('u1', 'p1', subj, 'el', 'en');
    ok(Object.keys(own).sort().join() === 'ar,ru' && Object.keys(tr).sort().join() === 'en,ru' && tr.ru.key === 'el.ru' && own.ru.key === 'ru', 'available: the English content offers en→ru, en→ar; its Greek translation offers el→ru, el→en (never the pairs of the other language)');
    ok(!Object.keys(B.available('u1', 'p1', subj, 'ru', 'en')).length, 'the Russian translation without bridges of its own: no help offered from the English ones'); }
  // the tool: the pilot is clean, and its block ids are the app's
  const subj = path.join(ROOT, 'library/subjects/databricks');
  const chk = execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'check', subj], { encoding: 'utf8' });
  ok(/0 error\(s\)/.test(chk), 'tools/bridge.py check: the Databricks pilot has no errors');
  const ids = execFileSync('python3', ['-c', `import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'tools'))}); import bridge; p = bridge.load(${JSON.stringify(subj)})[0]; s = p['chapters'][0]['sections'][4]; print(json.dumps([s['id'], bridge.block_ids(s['blocks'])]))`], { encoding: 'utf8' });
  const [sid, pyIds] = JSON.parse(ids);
  const P = JSON.parse(fs.readFileSync(path.join(subj, 'pack.json'), 'utf8'));
  const sec = P.chapters[0].sections.find(s => s.id === sid);
  ok(JSON.stringify(ctx.NoemaCore.catalog.blockIds(sec.blocks)) === JSON.stringify(pyIds), `the tool's block ids are the app's (${sid}, ${pyIds.length} blocks)`);
  // every pair of the six bridge languages (en el ru ar de fr): the fixtures in el, ru, ar, de and fr, each into the other five
  ok(W.find('والسلسلة بسلسلة للسلسلة السلاسل', W.index([{ k: 'سلسلة', forms: ['سلاسل'] }])).length === 4, 'Arabic: a word is found under its clitics (و, ب, لل, the article ال)');
  ok(W.find("l'hélicase d’hélicase hélicase", W.index([{ k: 'hélicase' }])).length === 3, 'French: a word is found under an elision (l\', d’)');
  for (const src of ['el', 'ru', 'ar', 'de', 'fr']) {
    const dir = path.join(ROOT, 'tests/fixtures/bridges/dna-' + src), FP = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'));
    const cov = execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'coverage', path.join(dir, 'pack.json')], { encoding: 'utf8' });
    ok(/all: (\d+)\/\1 = 100/.test(cov) && /0 error\(s\)/.test(execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'check', path.join(dir, 'pack.json')], { encoding: 'utf8' })), `${src}: the fixture is clean and covers every content word (${cov.trim().split('\n')[0].trim()})`);
    for (const nat of ['en', 'el', 'ru', 'ar', 'de', 'fr'].filter(x => x !== src)) {
      const o = path.join(require('os').tmpdir(), `bridge-${src}-${nat}.json`);
      execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'build', path.join(dir, 'pack.json'), '--native', nat, '-o', o], { encoding: 'utf8' });
      const bb = JSON.parse(fs.readFileSync(o, 'utf8')), rr = C(bb, FP);
      ok(!rr.errors.length && bb.source === src && bb.native === nat && bb.coverage === 1, `${src} → ${nat}: built and accepted (${bb.entries.length} words)` + (rr.errors.length ? ': ' + rr.errors.join('; ') : ''));
    }
  }
  const sen = JSON.parse(execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'senses', subj, '--word', 'order'], { encoding: 'utf8' }));
  const at = (bid, by, sense) => sen.some(r => r.at.endsWith(bid) && r.by === by && r.sense === sense);
  ok(at('b53dvd85x03', 'anchor', '2') && at('b1a2ozo7102', 'cue', '2') && at('b1muoauy7x9', 'cue', '1') && sen.every(r => r.sense === '1' || r.sense === '2'), `tools/bridge.py senses: every “order” of the pack with its sense — a person's anchor, a cue (“arrival order” → sequence, “e-shop order” → purchase), else the first (${sen.length} places)`);
  const dry = execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'anchor', subj, '--dry'], { encoding: 'utf8' });
  const coreA = JSON.parse(fs.readFileSync(path.join(subj, 'bridges/core.json'), 'utf8')).anchors;
  ok(new RegExp(`${coreA.filter(a => a.auto).length} anchor\\(s\\) would be written`).test(dry) && coreA.some(a => !a.auto), 'tools/bridge.py anchor: the auto anchors in core.json are what the cues give now; the person\'s anchor is kept (' + dry.trim() + ')');
  const tm = JSON.parse(execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'terms', subj, '--dry'], { encoding: 'utf8' }));
  const coreS = JSON.parse(fs.readFileSync(path.join(subj, 'bridges/core.json'), 'utf8')).sections;
  ok(!tm['ch01-s05'] && coreS['ch01-s05'] && !coreS['ch01-s05'].auto && tm['ch11-s05']?.length >= 5 && Object.keys(tm).every(s => JSON.stringify(tm[s]) === JSON.stringify(coreS[s]?.terms)) && !tm['ch05-s07']?.slice(0, 3).includes('table'),
    `tools/bridge.py terms: the key words of each section come from the text (ch11-s05: ${(tm['ch11-s05'] || []).slice(0, 4).join(', ')} …), rare field words before everyday ones, and a person's list is kept (${Object.keys(tm).length} sections)`);
  const out = path.join(require('os').tmpdir(), 'bridge-ru.json');
  execFileSync('python3', [path.join(ROOT, 'tools/bridge.py'), 'build', subj, '--native', 'ru', '-o', out], { encoding: 'utf8' });
  const built = JSON.parse(fs.readFileSync(out, 'utf8')), rb = C(built, P);
  ok(built.format === 'noema-bridge' && !rb.errors.length && built.chapters.length === 13 && built.coverage > 0.95 && Object.values(built.sections).filter(x => x.preview && /[а-я]/i.test(x.preview)).length === 184, `the built file passes the app's check: the whole Databricks pack (${built.entries.length} words, ${Math.round(built.coverage * 100)}%, ${built.chapters.length} chapters, a Russian preview for every section)`);
}

/* ---------- 2. in the browser ---------- */
let APP_URL = '';   // the app over http (set before the browser part)
async function open(b, { w = 1100, h = 900, settings = {}, sid = 'ch01-s05' } = {}) {
  const page = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  page._errors = []; page.on('pageerror', e => page._errors.push(e.message));
  await page.goto(APP_URL); await wait(200);
  await page.evaluate(s => { localStorage.clear(); localStorage.setItem('noema1:anr:a:settings', JSON.stringify({ lang: 'en', ...s })); localStorage.setItem('noema1:current', JSON.stringify({ acc: 'anr' })); }, settings);
  await page.goto('about:blank'); await page.goto(APP_URL); await wait(900);
  await page.click('.noema-chip:has-text("Databricks")'); await wait(1300);
  if (sid) await section(page, sid);
  else { await page.evaluate(() => { location.hash = '#/subject'; }); await wait(500); }   // the subject's home (#/ is Today)
  return page;
}
async function section(page, sid) {
  await page.evaluate(s => { location.hash = '#/s/' + s; }, sid); await wait(1100);
  const all = await page.$('button:has-text("Show all")'); if (all) { await all.click(); await wait(600); }
}
const count = (page, sel) => page.$$eval(sel, x => x.length);

(async () => {
  unit();
  APP_URL = await appUrl(ROOT);
  const b = await chromium.launch();
  try {
    console.log('— the first time: the native language, then the level');
    let page = await open(b, { sid: null });
    const tag = await page.evaluate(() => { const t = document.querySelector('.nb-tag'); return t ? { text: t.textContent, tip: t.title, weak: t.classList.contains('nb-weak') } : null; });
    ok(tag && /文A/.test(tag.text) && /Ελληνικά/.test(tag.tip) && /Русский/.test(tag.tip) && /العربية/.test(tag.tip) && tag.weak, `the 文A badge names the languages by their own names, dashed while partial (“${tag?.text}”, “${tag?.tip}”)`);
    await section(page, 'ch01-s05');
    ok(await count(page, '.nb-ask .nb-natsel') === 1 && await count(page, '.nb-root .nw') === 0, 'a section first asks the native language, and links nothing yet');
    await page.selectOption('.nb-ask .nb-natsel', 'ru'); await wait(200);
    ok(/Русский/.test(await page.$eval('.nb-ask', e => e.textContent)) && await count(page, '.nb-askrow button') === 4, 'then the level: A2 · B1 · B2 · later');
    await page.click('.nb-askrow button:nth-child(2)'); await wait(700);
    const s1 = await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get('noema1:anr:a:settings')));
    ok(s1.native?.code === 'ru' && s1.bridge?.level === 'balanced' && s1.bridge?.cefr === 'b1' && s1.bridge?.asked, 'B1 is kept as the balanced level, the native language in a:settings.native (shared with the language courses)');
    const bal = await count(page, '.nb-root .nw-g'), words = await count(page, '.nb-root .nw');
    ok(words > 80 && bal > 5 && bal < words / 2, `the words are linked (${words}) and the field's terms glossed (${bal})`);
    ok(await page.$eval('.nb-prep', e => /Before you read/.test(e.textContent) && /[а-я]/i.test(e.querySelector('.nb-preview')?.textContent || '')) && await count(page, '.nb-prep .nb-term') >= 5, '“Before you read”: the key words and a preview in Russian');
    ok(await count(page, 'code .nw, pre .nw, .diagram .nw, .katex .nw, .excard .nw, .ex .nw, .opts .nw, button .nw') === 0, 'never inside code, diagrams, maths, buttons or exercises');
    await page.screenshot({ path: path.join(SHOTS, 'bridge_b1.png') });

    console.log('— the word card');
    const w = await page.$('.nb-root .nw[data-k="snapshot"]'); await w.scrollIntoViewIfNeeded(); await w.click(); await wait(300);
    const cardText = await page.$eval('.nb-card', e => e.innerText);
    ok(/снимок/.test(cardText) && /noun/.test(cardText) && /draft translation/.test(cardText) && /I know it/.test(cardText) && /Report a mistake/.test(cardText), 'the card: the translation in the meaning of the pack, part of speech, draft, I know it, report');
    await page.click('.nb-card .nb-rep'); await page.fill('.nb-card textarea', 'better: моментальный снимок'); await page.click('.nb-report button'); await wait(150);
    const reps = await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get('noema1:anr:a:bridgeReports') || '[]'));
    ok(reps.length === 1 && reps[0].k === 'snapshot' && reps[0].native === 'ru' && reps[0].sid === 'ch01-s05', 'a reported mistake is kept for the author (a:bridgeReports)');
    await page.keyboard.press('Escape'); await wait(100);
    ok(await count(page, '.nb-card') === 0, 'Escape closes the card');
    const before = await page.$$eval('.nb-root .nw[data-k="transaction"]', x => x.filter(e => e.classList.contains('nw-g')).length);
    await page.click('.nb-root .nw[data-k="transaction"]'); await wait(200); await page.click('.nb-card .nb-known'); await wait(700);
    const after = await page.$$eval('.nb-root .nw[data-k="transaction"]', x => ({ g: x.filter(e => e.classList.contains('nw-g')).length, known: x.every(e => e.classList.contains('nw-known')) }));
    ok(before === 1 && after.g === 0 && after.known, '“I know it”: the gloss goes, the word stays tappable');

    console.log('— levels, the anchor, help off');
    await page.click('.nb-btn'); await wait(200); await page.check('.nb-panel input[value="open"]'); await wait(700);
    const open_ = await count(page, '.nb-root .nw-g');
    await page.check('.nb-panel input[value="tap"]'); await wait(700);
    const tap = await count(page, '.nb-root .nw-g');
    ok(open_ > bal && tap === 0 && await count(page, '.nb-root .nw') > 80, `open glosses more than balanced (${open_} > ${bal}), tap none — every word still opens its card`);
    await page.keyboard.press('Escape');
    await section(page, 'ch01-s06');
    const order = await page.$$eval('.nb-root .nw[data-k="order"]', x => x.map(e => e.dataset.s));
    ok(order.includes('2'), `the anchor picks “order” = sequence where the text says so (senses here: ${order.join(',')})`);
    await page.click('.nb-root .nw[data-k="order"][data-s="2"]'); await wait(200);
    ok(/порядок|последовательн/i.test(await page.$eval('.nb-card .nb-t', e => e.textContent)) && /заказ/.test(await page.$eval('.nb-card .nb-other', e => e.textContent)), 'its card shows that sense, the other meaning folded under it');
    await page.keyboard.press('Escape');
    await section(page, 'ch02-s06');
    const o6 = await page.$$eval('.nb-root .nw[data-k="order"]', x => x.map(e => e.dataset.s + ':' + e.closest('[data-bid]')?.dataset.bid));
    ok(o6.length >= 5 && o6.every(x => x.startsWith('2:')), `the tool's anchors (tools/bridge.py anchor, from the cues “arrival order”, “source order” …) give every “order” of ch02-s06 the sense sequence (${o6.length})`);
    await page.click('.nb-btn'); await wait(200); await page.uncheck('.nb-panel .nb-on'); await wait(600);
    ok(await count(page, '.nb-root .nw') === 0 && await count(page, '.nb-prep') === 0, 'help off: plain text again');
    ok(!page._errors.length, 'no page errors' + (page._errors.length ? ': ' + page._errors.join(' · ') : ''));
    await page.context().close();

    console.log('— a phone in Arabic');
    page = await open(b, { w: 390, h: 800, settings: { native: { code: 'ar' }, bridge: { on: true, level: 'balanced', asked: 1 } } });
    const wd = await page.$('.nb-root .nw[data-k="snapshot"]'); await wd.scrollIntoViewIfNeeded(); await wd.click(); await wait(300);
    const sheet = await page.$eval('.nb-card', e => ({ sheet: e.classList.contains('nb-sheet'), dir: getComputedStyle(e.querySelector('.nb-t')).direction, t: e.querySelector('.nb-t').textContent, w: e.getBoundingClientRect().width }));
    ok(sheet.sheet && sheet.dir === 'rtl' && /[؀-ۿ]/.test(sheet.t) && sheet.w <= 390, `a bottom sheet, the Arabic right to left (“${sheet.t}”)`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= 392), 'no sideways scrolling');
    await page.screenshot({ path: path.join(SHOTS, 'bridge_phone_ar.png') });
    ok(!page._errors.length, 'no page errors' + (page._errors.length ? ': ' + page._errors.join(' · ') : ''));
    await page.context().close();

    console.log('— a bridge for another pack, imported');
    page = await open(b, { sid: null, settings: { native: { code: 'el' }, bridge: { on: true, level: 'open', asked: 1 } } });
    const res = await page.evaluate(async () => {
      const mk = entries => ({ format: 'noema-bridge', v: 1, pack: 'demo-physics', source: 'en', native: 'el', status: 'draft', coverage: 0.4, chapters: [], of: 1, entries, sections: { 'ch01-s01': { terms: ['kinetic energy'], preview: 'Η κινητική ενέργεια.' } }, anchors: [] });
      let refused = '';
      try { await NoemaCore.bridges.attach('anr', mk([{ k: 'the', pos: 'DET', senses: [{ id: '1', t: 'ο' }] }])); } catch (e) { refused = e.message; }
      const got = await NoemaCore.bridges.attach('anr', mk([{ k: 'kinetic energy', pos: 'NOUN', band: 3, key: true, senses: [{ id: '1', t: 'κινητική ενέργεια' }] }, { k: 'energy', pos: 'NOUN', band: 2, senses: [{ id: '1', t: 'ενέργεια' }] }]));
      return { refused, got, av: NoemaCore.bridges.available('anr', 'demo-physics') };
    });
    ok(/DET|function/i.test(res.refused), 'a bridge with a function word is refused (' + res.refused.slice(0, 80) + ')');
    ok(res.got?.native === 'el' && res.av.el?.own, 'a correct one is attached to the account and listed as its own');
    await page.goto('about:blank'); await page.goto(APP_URL); await wait(900);
    await page.click('.noema-chip:has-text("Demo Physics")'); await wait(1200); await section(page, 'ch01-s01');
    const dp = await page.$$eval('.nb-root .nw', x => x.map(e => e.dataset.k + (e.querySelector('.nw-rt') ? '=' + e.querySelector('.nw-rt').textContent : '')));
    ok(dp.includes('kinetic energy=κινητική ενέργεια'), `its words are linked after a reload, the phrase before the word (${dp.slice(0, 4).join(', ')})`);
    ok(!page._errors.length, 'no page errors' + (page._errors.length ? ': ' + page._errors.join(' · ') : ''));

    console.log('— every other pair: packs in Greek, Russian, Arabic, German and French, each into the other five languages');
    await page.context().close();
    page = await open(b, { sid: null, settings: { bridge: { on: true, level: 'open', asked: 1 } } });
    const SCRIPT = { en: /[a-z]/i, el: /[α-ω]/i, ru: /[а-я]/i, ar: /[\u0600-\u06FF]/, de: /[a-zäöüß]/i, fr: /[a-zàâçéèêëîïôûùüÿœ]/i };
    for (const src of ['el', 'ru', 'ar', 'de', 'fr']) {
      const FP = JSON.parse(fs.readFileSync(path.join(ROOT, `tests/fixtures/bridges/dna-${src}/pack.json`), 'utf8'));
      const natives = ['en', 'el', 'ru', 'ar', 'de', 'fr'].filter(x => x !== src);
      const bs = natives.map(n => JSON.parse(fs.readFileSync(path.join(require('os').tmpdir(), `bridge-${src}-${n}.json`), 'utf8')));
      const r = await page.evaluate(async ({ FP, bs }) => { await Noema.importPack('anr', FP); for (const x of bs) await NoemaCore.bridges.attach('anr', x); return Object.keys(NoemaCore.bridges.available('anr', FP.subject.id)).sort().join(','); }, { FP, bs });
      ok(r === natives.slice().sort().join(','), `${src}: the pack is imported with its five bridges (${r})`);
      await page.goto('about:blank'); await page.goto(APP_URL); await wait(900);
      await page.click(`.noema-chip:has-text("${FP.subject.title}")`); await wait(1000);
      for (const nat of [...natives, src]) {
        await page.evaluate(n => { NoemaCore.bridges.setNative('anr', n); location.hash = '#/'; }, nat); await wait(500);
        await section(page, 'ch01-s01');
        const got = await page.evaluate(() => ({ n: document.querySelectorAll('.nb-root .nw').length, g: [...document.querySelectorAll('.nb-root .nw-rt')].map(e => e.textContent), dir: getComputedStyle(document.querySelector('.theory, .section, main') || document.body).direction, prep: document.querySelector('.nb-prep .nb-preview')?.textContent || '' }));
        if (nat === src) { ok(got.n === 0, `${src} → ${src}: a learner of the pack's own language gets no help`); continue; }
        ok(got.n >= 15 && got.g.length >= 5 && got.g.filter(t => SCRIPT[nat].test(t)).length >= got.g.length * 0.8 && SCRIPT[nat].test(got.prep), `${src} → ${nat}: ${got.n} words linked, glosses in ${nat} (${got.g.slice(0, 3).join(', ')}), the preview too`);
      }
    }
    await page.screenshot({ path: path.join(SHOTS, 'bridge_ar_source.png') });
    ok(!page._errors.length, 'no page errors' + (page._errors.length ? ': ' + page._errors.join(' · ') : ''));
  } finally { await b.close(); }
  console.log(fails ? `\n❌ ${fails} check(s) failed` : '\n✅ language help: all checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
