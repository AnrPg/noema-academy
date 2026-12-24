/* End-to-end tests for noema-academy (Playwright + Chromium).
   Usage: node tests/e2e.js <prepared-repo-dir>
   The repo dir must contain a build with the demo-physics fixture (see tests/run_e2e.sh). */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');   // the app over http, as the website serves it (tests/serve.js)
const path = require('path'), fs = require('fs');
const { start } = require('./mock_supabase');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
/** the first truthy answer of f within ms (a page that is still loading or saving is waited for, not read too early) */
const until = async (f, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v || Date.now() > end) return v; await wait(100); } };
function errs(page, bag) { page.on('pageerror', e => bag.push('PAGEERROR ' + e.message)); page.on('console', m => { if (m.type() === 'error' && !/net::ERR|404|Failed to load resource/.test(m.text())) bag.push(m.text()); }); }

async function mockGemini(ctx) {
  await ctx.route('**/generativelanguage.googleapis.com/**', async route => {
    const url = route.request().url();
    if (url.includes('/models?')) return route.fulfill({ json: { models: [{ name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'] }] } });
    const body = JSON.parse(route.request().postData() || '{}');
    if (body.generationConfig?.responseMimeType === 'application/json') {
      const sys = body.systemInstruction?.parts?.[0]?.text || '';
      const obj = /exam questions/.test(sys) ? { q: 'AI **question**?', code: '', options: ['a', 'b', 'c', 'd'], answer: 1, why: ['w', 'r', 'w', 'w'], explain: 'Because.' } : /debugging coach/.test(sys) ? { score: 66, hit: [0], feedback: 'Good start.' } : { score: 80, verdict: 'Solid', covered: ['x'], missing: ['y'], mistakes: [], feedback: 'Nice.' };
      return route.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] } });
    }
    if (url.includes('streamGenerateContent')) return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: ['## Think\n\nWhat happens to **the log**?', ' Tell me.'].map(t => 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] }) + '\n\n').join('') });
    if (JSON.stringify(body).includes('Write the title')) return route.fulfill({ json: { candidates: [{ content: { parts: [{ text: 'Delta Log Basics' }] } }] } });
    return route.fulfill({ json: { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } });
  });
}

(async () => {
  const browser = await chromium.launch();
  /* ======================= A. LOCAL (no cloud account; over http like every page) ======================= */
  console.log('A. local mode (no cloud account)');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await mockGemini(ctx);
  const page = await ctx.newPage(); const E = []; errs(page, E);
  const url = await appUrl(ROOT);
  await page.goto(url);
  // seed legacy single-file-app data, then reload
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('dbquest_v1', JSON.stringify({ xp: 50, xpDay: { '2026-10-06': 50 }, streak: 3, lastDay: '2026-10-06', read: { 'ch01-s01': true }, res: { 'ch01-e001': { n: 1, ok: 1, last: true }, 'ch01-e002': { n: 1, ok: 0, last: false } }, pb: {}, fc: {}, boss: {}, last: 'ch01-s01', settings: { apiKey: 'LEGACYKEY', theme: 'auto', goal: 120, sound: true, chunk: true, models: [], model: '' } })); localStorage.setItem('dbquest_convos_v1', JSON.stringify([{ id: 'cv_x', created: 1, updated: 2, mode: 'socratic', ctx: null, title: 'Old Chat', msgs: [{ role: 'user', text: 'hi' }, { role: 'model', text: 'hello' }] }])); });
  await page.reload(); await page.waitForSelector('.noema-chip', { timeout: 20000 }); await wait(900);   // the picker is drawn once the start finished (slower on a busy machine)
  const chips = await page.$$eval('.noema-chip', c => c.map(x => x.textContent));
  ok(chips.length === 3 && chips.some(c => c.includes('Demo Physics')) && chips.some(c => c.includes('🔒')), 'subject picker lists library + private subjects: ' + chips.join(' | '));
  ok(await page.$$eval('.noema-grouphead', g => g.length) >= 2, 'subjects are grouped');
  await page.screenshot({ path: SHOTS + '/a1_picker.png' });
  await page.click('.noema-chip:has-text("Databricks")'); await wait(1500);
  ok(await page.evaluate(() => { const { S } = NoemaCore.studyUi.subject(); return S.xp === 50 && Object.keys(S.res).length === 2 && S.settings.apiKey === 'LEGACYKEY'; }), 'legacy progress migrated into anr/databricks');
  ok(await page.evaluate(() => NoemaCore.storage.kv.get('noema-device:geminiKey:anr') === 'LEGACYKEY' && !NoemaCore.storage.kv.get('noema1:anr:a:settings').includes('LEGACYKEY')), 'the Gemini key moved out of a:settings into this device only');
  ok(await page.evaluate(() => NoemaTutor.current().session.list.length === 1 && NoemaTutor.current().session.list[0].title === 'Old Chat'), 'legacy conversations migrated');
  const canon = await page.evaluate(async () => { const l = await Noema.convos.list('anr'); return l.length === 1 && l[0].schema === 'noema.conversation/v1' && l[0].messages[1].role === 'assistant' && l[0].subject.id === 'databricks'; });
  ok(canon, 'legacy conversation converted to canonical noema.conversation/v1 in IndexedDB');
  // background persistence of a live tutor chat + one-shot AI grading
  await page.evaluate(() => { const { S, flushSave } = NoemaCore.studyUi.subject(); S.settings.apiKey = 'TESTKEY'; flushSave(); NoemaTutor.current().session.openTutor({ kind: 'section', id: 'ch05-s04' }, 'socratic'); });
  await page.evaluate(() => NoemaTutor.current().session.send('What is a deletion vector?')); await wait(1500);
  await page.evaluate(async () => { const { SEC, ALL_EX } = NoemaCore.studyUi.subject(); const ex = ALL_EX.find(e => e.type === 'free'); const ai = NoemaTutor.current().ai; await ai.grade(ex, 'my answer'); const ex2 = ALL_EX.find(e => e.type === 'write'); await ai.grade(ex2, 'SELECT 1'); await ai.question(SEC['ch05-s04']); });
  await wait(800);
  const recs = await page.evaluate(async () => (await Noema.convos.list('anr')).map(r => [r.kind, r.mode, r.context.type, r.context.id, r.messages.length, r.title]));
  ok(recs.some(r => r[0] === 'tutor' && r[2] === 'section' && r[3] === 'ch05-s04' && r[4] >= 2), 'tutor chat saved automatically with its context: ' + JSON.stringify(recs.find(r => r[0] === 'tutor' && r[3] === 'ch05-s04')));
  ok(['grading', 'code-review', 'question'].every(k => recs.some(r => r[0] === k)), 'AI grading, code review and generated question are saved as conversations');
  await page.screenshot({ path: SHOTS + '/a2b_tutor.png' });
  await page.evaluate(() => { NoemaShell.convos(); }); await page.waitForSelector('.ns-cvmain', { timeout: 5000 }).catch(() => { });
  await page.screenshot({ path: SHOTS + '/a2c_history.png' }); await page.keyboard.press('Escape'); await wait(200);
  // a conversation written by Meletee (same schema, its own tutor modes): kept as written, not read as 'socratic'
  const mel = await page.evaluate(async () => {
    const base = { kind: 'tutor', subject: { id: 'databricks', title: 'Databricks' }, model: { provider: 'claude', name: 'claude-x' }, meta: { app: 'meletee', task: 'feynman' }, messages: [{ role: 'user', content: 'Delta in plain words' }, { role: 'assistant', content: 'Try again, simpler.' }] };
    const a = await Noema.convos.put('anr', { ...base, id: 'cv_000000mel1aaaaaa', mode: 'feynman', title: 'Feynman: Delta' });
    const b = Noema.convos.normalize({ ...base, mode: 'Not A Mode!' });
    return [a.mode, a.meta?.app, b.mode, Noema.convos.normalize({ ...base, mode: 'why-chain' }).mode];
  });
  ok(mel.join() === 'feynman,meletee,socratic,why-chain', 'Meletee’s modes are kept (an invalid mode still reads as socratic): ' + mel.join());
  await page.evaluate(() => NoemaTutor.current().session.close());
  await page.reload(); await wait(900); await page.click('.noema-chip:has-text("Databricks")'); await wait(1500);
  ok(await page.evaluate(() => NoemaTutor.current().session.list.length >= 5 && NoemaTutor.current().session.list.some(c => c.kind === 'tutor' && c.msgs.length >= 2)), 'conversations survive a reload (loaded from IndexedDB)');
  await page.evaluate(() => { NoemaShell.convos(); }); await page.waitForSelector('.ns-cvrow:has-text("Feynman: Delta")', { timeout: 5000 }).catch(() => { });
  const melRow = await page.evaluate(() => { const c = [...document.querySelectorAll('.ns-cvrow')].find(x => x.textContent.includes('Feynman: Delta')); return c ? [c.querySelector('.ns-cvfrom')?.textContent, c.querySelector('.ns-cvmain small')?.textContent] : null; });
  ok(!!melRow && melRow[0] === 'from Meletee' && /Feynman coach/.test(melRow[1]), 'Me › Conversations: Meletee’s chat shows “from Meletee” and its mode: ' + JSON.stringify(melRow));
  await page.keyboard.press('Escape'); await wait(200);
  await page.screenshot({ path: SHOTS + '/a2d_history_meletee.png' });
  const melOpen = await page.evaluate(async () => { const T = NoemaTutor.current().session, cv = T.list.find(c => c.id === 'cv_000000mel1aaaaaa'); T.openConversation(cv); const m = T.mode; cv.title = 'Feynman: Delta Lake'; cv.titleSource = 'user'; T.save(cv); await new Promise(r => setTimeout(r, 300)); const r = await Noema.convos.get('anr', cv.id); T.close(); return [m, r.mode, r.meta?.app, r.model?.provider, r.title]; });
  ok(melOpen.join() === 'explain,feynman,meletee,claude,Feynman: Delta Lake', 'opened in the tutor as a plain explanation; saving again keeps its mode, app and provider: ' + melOpen.join());
  ok(await page.evaluate(() => Noema.stats.get().xp === 50 && Noema.stats.streakNow() >= 0), 'account-level stats seeded');
  ok(await page.evaluate(async () => { const { S } = NoemaCore.studyUi.subject(); return NoemaCore.learning.hasProgress('databricks') && Object.keys(S.res).length > 0 && !NoemaCore.storage.kv.get('noema1:anr:s:databricks:state') && !!NoemaCore.storage.kv.get('dbquest_v1') && Object.keys(await NoemaCore.learning.archive()).includes('s:databricks:state'); }), 'the old progress became events of the learning log (its old value archived there), legacy keys kept (nothing deleted)');
  // stable flashcard ids: progress keyed by a card's position (chNN#k) moves to the card's id once; a:caps says so
  await page.evaluate(async () => { NoemaCore.storage.kv.set('noema1:anr:s:databricks:state', JSON.stringify({ fc: { 'ch01#2': { box: 3, due: '2099-12-01' }, 'ch02#0': { box: 1, due: '2026-01-01' }, 'ch02-f001': { box: 4, due: '2099-11-11' } } })); await NoemaCore.learning.migrate(); await NoemaCore.learning.flush(); });   // an old copy (the old sync, an old backup)
  await page.reload(); await wait(900); await page.click('.noema-chip:has-text("Databricks")'); await wait(1500);
  const mig = await page.evaluate(async () => { const { CH, S } = NoemaCore.studyUi.subject(); await NoemaCore.learning.flush(); return { fc: S.fc, boxes: Object.fromEntries(Object.entries(S.fc).map(([k, v]) => [k, NoemaCore.study.fsrs.box(v)])), key: CH.ch01.flashcards[2]._key, due: NoemaCore.studyUi.current().app.dueCards(), moved: (await NoemaCore.learning.events()).filter(e => e.type === 'card.imported' && e.data.from).map(e => e.data.from + '>' + e.item).sort(), caps: JSON.parse(NoemaCore.storage.kv.get('noema1:anr:a:caps') || '{}') }; });
  ok(mig.key === 'ch01-f003' && mig.boxes['ch01-f003'] === 3 && !mig.fc['ch01#2'], 'positional card progress (ch01#2) moved to the card id ch01-f003 (an old Leitner box 3 is an FSRS memory of that interval)');
  ok(mig.boxes['ch02-f001'] === 4 && !mig.fc['ch02#0'], 'when both keys exist the one reviewed last (the id) wins and the positional key is dropped');
  ok(mig.moved.join() === 'ch01#2>ch01-f003,ch02#0>ch02-f001' && mig.due === 0, 'the move is recorded once, as events (nothing due yet): ' + mig.moved.join());
  ok(mig.caps.stableCardIds === 1, 'a:caps announces stableCardIds');
  // regression: every section renders, every exercise accepts its correct answer
  const reg = await page.evaluate(() => { const { ALL_EX, S } = NoemaCore.studyUi.subject(); const { route } = NoemaCore.studyUi.engine();
    const fails = []; S.settings.chunk = false;
    for (const c of COURSE) { for (const s of c.sections) { try { location.hash = '#/s/' + s.id; route(); } catch (e) { fails.push(s.id + e.message); } } }
    let n = 0; for (const ex of ALL_EX) { try { const card = NoemaCore.studyUi.current().exerciseCard(ex, { noXP: true }); document.body.append(card); card.remove(); n++; } catch (e) { fails.push(ex.id + e.message); } }
    S.settings.chunk = true; return { fails, n, total: ALL_EX.length, vis: ALL_EX.filter(e => /^img_/.test(e.type || '')).length };
  });
  ok(!reg.fails.length && reg.n === reg.total && reg.n >= 1644 + 53 && reg.vis >= 53, `regression: ${reg.n} exercises (${reg.vis} visual) & all sections render`);
  // a single exercise by id (#/ex/<id>, deep links from Meletee) → a one-exercise run; announced in a:caps
  const exId = await page.evaluate(() => { const { ALL_EX } = NoemaCore.studyUi.subject(); return ALL_EX[7].id; });
  await page.evaluate(id => { location.hash = '#/ex/' + id; }, exId); await wait(700);
  ok(await page.evaluate(id => { const { EX } = NoemaCore.studyUi.subject(); const R = NoemaCore.studyUi.current().app.round, l = R?.actor.snapshot.context.list || []; return location.hash === '#/run' && l.length === 1 && l[0].id === id && R.back === '#/s/' + EX[id].section; }, exId), '#/ex/<id> opens that one exercise, back to its section');
  ok(await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get('noema1:anr:a:caps') || '{}').exerciseRoute === 1), 'a:caps announces exerciseRoute');
  await page.evaluate(() => { location.hash = '#/ex/nope-e999'; }); await wait(400);
  ok(await page.evaluate(() => { const { $ } = NoemaCore.studyUi.subject(); return location.hash === '#/ex/nope-e999' && !!$('main') && !(NoemaCore.studyUi.current().app.round?.actor.snapshot.context.list || []).some(e => e.id === 'nope-e999'); }), 'an unknown exercise id falls back to home');
  await page.evaluate(() => { location.hash = '#/subject'; }); await wait(500);
  await page.screenshot({ path: SHOTS + '/a2_databricks.png' });
  // the account's pages are the frame's Me pages (the engine's views in them)
  const meAt = {};
  for (const t of ['profile', 'settings', 'backup', 'cloud', 'help']) { await page.evaluate(t => { const { openAccountMenu } = NoemaCore.studyUi.engine(); openAccountMenu(t); }, t); await wait(450); meAt[t] = await page.evaluate(() => location.hash); await page.screenshot({ path: SHOTS + `/a3_menu_${t}.png` }); }
  ok(JSON.stringify(meAt) === JSON.stringify({ profile: '#/me/profile', settings: '#/me/ai', backup: '#/me/data', cloud: '#/me/data', help: '#/help' }), 'the account menu opens the Me pages: ' + JSON.stringify(meAt));
  await page.evaluate(() => { const { openAccountMenu } = NoemaCore.studyUi.engine(); openAccountMenu('backup'); }); await wait(500);
  // five sections (download, folder, restore, restore points, space on this device) and, where Python activities can run (the website, over http), Prepare Python for offline
  const BK = "$$('main .ns-accbody')[1]";
  const bk = await page.evaluate(BK => { const { $$ } = NoemaCore.studyUi.subject(); const ACT = NoemaCore.studyUi.act(); const b = eval(BK); return { n: $$('details.accsec', b).length, open: $$('details.accsec[open]', b).length, py: ACT.enabled('py-module@1'), pySec: $$('details.accsec .act-pyset', b).length }; }, BK);
  ok(bk.n === 5 + (bk.py ? 1 : 0) && bk.pySec === (bk.py ? 1 : 0) && bk.open === 0, 'backup & restore sections are collapsed by default ' + JSON.stringify(bk));
  await page.evaluate(BK => { const { $$ } = NoemaCore.studyUi.subject(); $$('details.accsec', eval(BK))[1].querySelector('summary').click(); }, BK); await wait(300);
  ok(await page.evaluate(BK => { const { $$ } = NoemaCore.studyUi.subject(); return $$('details.accsec[open]', eval(BK)).length === 1; }, BK), 'a section expands on click');
  await page.screenshot({ path: SHOTS + '/a3b_backup_expanded.png' });
  await page.evaluate(() => { const { openAccountMenu } = NoemaCore.studyUi.engine(); openAccountMenu('help'); }); await wait(500);
  ok(await page.$$eval('main details.accsec', d => d.length) === 9, 'help lists 9 setup guides');
  await page.screenshot({ path: SHOTS + '/a3c_help.png' });
  await page.evaluate(() => { location.hash = '#/subject'; }); await wait(400);
  // menus in the learner's language (the i18n runtime, NoemaI18n): ⚙️ Settings → Language of the menus
  ok(await page.evaluate(async () => { await Promise.all(['el', 'ru', 'fr'].map(l => NoemaI18n.load(l))); const B = NoemaI18n.catalogs, en = Object.keys(B.en.m); return ['el', 'ru', 'fr'].every(l => en.every(k => B[l].m[k] || (B[l].d || {})[k])); }), 'every menu string is translated (or drafted) in el, ru and fr');
  // Me › Language & appearance: the language of the menus (the page starts again in it)
  const setUiLang = async v => { await page.evaluate(() => { location.hash = '#/me/look'; }); await page.waitForSelector('noema-look select', { timeout: 8000 }); await page.evaluate(v => { const sel = [...document.querySelectorAll('noema-look select')].find(x => [...x.options].some(o => o.value === 'fr')); sel.value = v; history.replaceState(null, '', '#/subject'); sel.dispatchEvent(new Event('change')); }, v); await wait(1500); };   // the page starts again where the old Save left it (#/subject)
  await setUiLang('fr');
  ok(await page.evaluate(() => document.body.innerText.includes('Qu’est-ce que tu veux étudier\u202f?')), 'after the change the subject picker speaks French');
  await page.click('.noema-chip:has-text("Databricks")'); await wait(1500);
  // Practice ▾ of the subject's home (the frame's list), the chapter's tabs and a page's title
  const practiceList = () => page.evaluate(async () => { const { $, $$ } = NoemaCore.studyUi.subject(); location.hash = '#/subject'; await new Promise(r => setTimeout(r, 400)); for (let i = 0; i < 30 && !$('.ns-practicebtn'); i++) await new Promise(r => setTimeout(r, 100)); $('.ns-practicebtn').click(); await new Promise(r => setTimeout(r, 200)); const l = $$('.ns-pop [role=menuitem] .mt').map(x => x.firstChild.textContent.trim()); NoemaShell.closePops(); return l.length ? l : [location.hash, $('main')?.dataset.page, String($$('.ns-pop').length), document.body.innerText.slice(0, 200)]; });
  const frTiles = await practiceList();
  const fr = await page.evaluate(() => { const { $, $$ } = NoemaCore.studyUi.subject(); const { route } = NoemaCore.studyUi.engine(); return ({ ch: (location.hash = '#/ch/ch01', route(), $$('main .tabs button').map(b => b.textContent.trim()).join('|')), cards: (location.hash = '#/cards', route(), $('main h1').textContent), me: NoemaShell.L('settings') }); });
  ok(frTiles.includes('Manche éclair') && frTiles.includes('Salle des erreurs'), 'Practice ▾ in French: ' + frTiles.join(' · '));
  ok(/Apprendre/.test(fr.ch) && /S’entraîner/.test(fr.ch) && fr.cards === '🃏 Cartes mémoire', 'chapter tabs and view titles in French: ' + JSON.stringify(fr));
  ok(fr.me === 'Réglages', 'the frame speaks French too: ' + fr.me);
  await setUiLang('');
  await page.click('.noema-chip:has-text("Databricks")'); await wait(1500);
  const enTiles = await practiceList();
  ok(await page.evaluate(() => { const { S } = NoemaCore.studyUi.subject(); return !S.settings.lang; }) && enTiles.includes('Lightning round'), 'back to automatic: the browser’s language (English): ' + enTiles.join(' · '));
  // switch subject → math subject
  await page.evaluate(() => Noema.switchTo('anr', 'demo-physics', '#/subject')); await wait(1800);
  ok(await until(() => page.evaluate(() => NoemaCore.studyUi.subject()?.SUBJ.id === 'demo-physics' && NoemaCore.studyUi.subject().S.xp === 0)), 'switched to Demo Physics with separate progress');
  ok(await page.$$eval('.katex', k => k.length) > 0, 'math rendered with KaTeX on home');
  await page.evaluate(() => { location.hash = '#/s/ch01-s01'; }); await wait(700);
  ok(await page.$$eval('.katex-display', k => k.length) > 0, 'display math rendered in a section');
  ok(await page.evaluate(() => { const { TUTOR } = NoemaCore.studyUi.subject(); return TUTOR.name === NoemaThemes.tutor().n && NoemaTutor.current().session.system('socratic').includes('physics'); }), 'the tutor is the character on screen; its subject (physics) comes from subject.json');
  await page.screenshot({ path: SHOTS + '/a4_physics_section.png', fullPage: true });
  const xpOk = await page.evaluate(() => { const { flushSave } = NoemaCore.studyUi.subject(); const a = Noema.stats.get(); NoemaCore.studyUi.current().app.xp(10); flushSave(); const b = Noema.stats.get(); return b.xp - a.xp === 10 && b.bySubject['demo-physics'] - (a.bySubject['demo-physics'] || 0) === 10 && (b.bySubject['databricks'] || 0) === (a.bySubject['databricks'] || 0); });
  ok(xpOk, 'XP counted per subject and in the account total');
  // new profile: full isolation
  await page.evaluate(() => { Noema.saveLocalAccount({ id: 'maria', name: 'Maria', emoji: '🦊' }); Noema.switchTo('maria', 'databricks', '#/subject'); }); await wait(1800);
  ok(await page.evaluate(() => { const { ACCOUNT, S } = NoemaCore.studyUi.subject(); return ACCOUNT.id === 'maria' && S.xp === 0 && Object.keys(S.res).length === 0 && NoemaTutor.current().session.list.length === 0 && S.settings.apiKey !== 'LEGACYKEY'; }), 'profile Maria is isolated (progress, conversations, API key)');
  ok(await page.evaluate(async () => !(await Noema.subjectsFor('maria')).some(s => s.id === 'secret-notes')), 'private subject of ANR is not visible to Maria');
  ok(await page.evaluate(async () => (await Noema.convos.list('maria')).length === 0 && NoemaTutor.current().session.list.length === 0), 'Maria sees none of ANR’s conversations');
  await page.evaluate(() => { location.hash = '#/subject'; }); await wait(500);
  ok(!!(await page.$('.setupbar')) && (await page.$$eval('.setuprow', r => r.length)) === 2, 'first-sessions setup banner (no key, no backups) on the home page');
  await page.screenshot({ path: SHOTS + '/a6_banner.png' });
  await page.click('.setuprow .iconbtn'); await wait(400);
  ok((await page.$$eval('.setuprow', r => r.length)) === 1, 'a banner item can be dismissed');
  // backup → restore
  const backupOk = await page.evaluate(async () => {
    const b = await Noema.backup.collect('anr'); if (b.version !== 3 || !b.events.some(e => e.subject === 'databricks' && e.account === 'anr') || b.data['a:settings'].includes('LEGACYKEY')) return 'bad backup ' + Object.keys(b.data).join(',');
    await Noema.backup.apply(b, 'maria', 'replace'); await NoemaCore.learning.flush();
    const st = NoemaCore.learning.progress('databricks'), pts = await Noema.backup.listRestorePoints('maria');   // Maria's log is the open one
    const xp = b.events.filter(e => e.type === 'xp.earned' && e.subject === 'databricks').reduce((a, e) => a + e.data.amount, 0);
    const answered = [...new Set(b.events.filter(e => /^answers?\./.test(e.type) && e.subject === 'databricks').map(e => e.item))].sort();
    const nc = (await Noema.convos.list('maria')).length, na = (await Noema.convos.list('anr', { includeDeleted: true })).length;
    if (nc !== na || b.conversations.length !== na) return 'conversations ' + nc + '/' + na;
    return st.xp === xp && xp > 0 && JSON.stringify(Object.keys(st.res).sort()) === JSON.stringify(answered) && (await NoemaCore.learning.events()).every(e => e.account === 'maria') && pts.length >= 1 ? 'ok' : 'bad restore ' + JSON.stringify({ xp: st.xp, want: xp, pts: pts.length });
  });
  ok(backupOk === 'ok', backupOk + ' — backup of ANR restored into Maria (+ restore point created, API key excluded)');
  ok(await page.evaluate(async () => { const b = await Noema.backup.collect('anr', { includeSecrets: true }); const k = JSON.parse(b.data['a:settings']).apiKey; const prev = NoemaCore.storage.kv.get('noema-device:geminiKey:maria'); await Noema.backup.apply(b, 'maria', 'merge'); const got = NoemaCore.storage.kv.get('noema-device:geminiKey:maria'), kept = NoemaCore.storage.kv.get('noema1:maria:a:settings'); prev ? NoemaCore.storage.kv.set('noema-device:geminiKey:maria', prev) : NoemaCore.storage.kv.delete('noema-device:geminiKey:maria'); return !!k && k === NoemaCore.storage.kv.get('noema-device:geminiKey:anr') && got === k && !kept.includes(k); }), 'a backup with secrets carries this device’s Gemini key, and restoring it puts the key on the device');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(async () => Noema.backup.download(await Noema.backup.collect('anr')))]);
  ok(/^noema-academy-backup_anr_\d{4}-\d\d-\d\d_\d{4}\.json$/.test(dl.suggestedFilename()), 'backup download: ' + dl.suggestedFilename());
  const legacyOk = await page.evaluate(() => { try { const b = Noema.backup.validate({ xp: 5, res: { a: { ok: 1 } }, settings: { theme: 'dark' } }); return !!b.data['s:databricks:state']; } catch (e) { return false; } });
  ok(legacyOk, 'old single-file “Export progress” files are accepted for restore');
  // import a pack file
  const packJSON = fs.readFileSync(path.join(ROOT, 'library/subjects/demo-physics/pack.json'), 'utf8').replace('"id":"demo-physics"', '"id":"demo-imported"').replace('"title":"Demo Physics"', '"title":"Imported Demo"');
  const imp = await page.evaluate(async txt => { const f = new File([txt], 'x.noema-pack.json', { type: 'application/json' }); const s = await Noema.importPackFile('maria', f); return (await Noema.subjectsFor('maria')).some(x => x.id === 'demo-imported') && s.title; }, packJSON);
  ok(imp === 'Imported Demo', 'subject pack import (per profile)');
  await page.evaluate(() => Noema.switchTo('maria', 'demo-imported')); await wait(1600);
  ok(await page.evaluate(() => { const { SUBJ } = NoemaCore.studyUi.subject(); return SUBJ.id === 'demo-imported' && COURSE.length === 1; }), 'imported pack opens from IndexedDB');
  // account picker overlay renders
  await page.evaluate(() => { Noema.openAccountPicker(); }); await wait(400);
  ok(await page.$$eval('.noema-acc', a => a.length) >= 3, 'profile picker shows profiles + “New profile”');
  await page.screenshot({ path: SHOTS + '/a5_profiles.png' });
  ok(!E.length, 'no console errors in local mode ' + (E.length ? JSON.stringify(E.slice(0, 5)) : ''));
  await ctx.close();

  /* ======================= B. CLOUD (http + mocked Supabase) ======================= */
  console.log('B. cloud mode (mock Supabase)');
  const cfg = `window.NOEMA_CONFIG = { appName: 'noema-academy', supabaseUrl: 'http://localhost:54329', supabaseKey: 'sb_publishable_test', autoBackupMinutes: 5, askSubjectOnStart: true, onboarding: false, shell: false };`;
  const srv = await start({ port: 54329, staticDir: path.join(ROOT, 'dist', 'site'), configOverride: cfg });
  const devA = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await mockGemini(devA); const pA = await devA.newPage(); const EA = []; errs(pA, EA);
  await pA.goto('http://localhost:54329/'); await wait(900);
  ok(!(await pA.evaluate(() => /(^|\n)null(\n|$)/.test(document.body.innerText))), 'no stray "null" text in the profile picker');
  ok(!(await pA.content()).includes('config.local.js'), 'website index.html does not reference config.local.js');
  ok(await pA.$$eval('.noema-acc', a => a.length) === 1 && !!(await pA.$('text=Sign in / create a cloud account')), 'hosted site: no local seeds exposed, cloud sign-in offered');
  await pA.click('text=Sign in / create a cloud account'); await wait(300);
  await pA.click('text=No account yet? Create one'); await wait(200);
  await pA.fill('input[placeholder="Display name"]', 'ANR Cloud'); await pA.fill('input[type=email]', 'anr@example.com'); await pA.fill('input[type=password]', 'secret123');
  await pA.screenshot({ path: SHOTS + '/b1_signup.png' });
  await pA.click('button:has-text("Create account")'); await wait(900);
  await until(() => pA.$$eval('.noema-chip', c => c.length >= 2)); await wait(300);   // the account's subjects are listed (then nothing more comes)
  ok(await pA.$$eval('.noema-chip', c => c.length) === 2, 'cloud account sees shared subjects only (no private ones)');
  await pA.click('.noema-chip:has-text("Databricks")'); await wait(1600);
  await pA.evaluate(() => { location.hash = '#/s/ch01-s01'; }); await wait(500);
  { const sa = await pA.$('button:has-text("show all")'); if (sa) { await sa.click(); await wait(400); } }
  const tipW = await pA.$$eval('main .callout.tip', els => els.map(e => ({ w: e.getBoundingClientRect().width, cur: getComputedStyle(e).cursor })));
  ok(tipW.length > 0 && tipW.every(t => t.w > 300 && t.cur !== 'help'), 'tip callouts render full width (no clash with the ⓘ tooltip style)');
  await pA.evaluate(() => { const { EX, S, flushSave } = NoemaCore.studyUi.subject(); const A = NoemaCore.studyUi.current().app; A.record(EX['ch01-e001'], true); A.xp(12); flushSave(); S.settings.apiKey = 'CLOUDKEY'; S.settings.goal = 150; flushSave(); });
  await pA.evaluate(() => { NoemaTutor.current().session.openTutor({ kind: 'chapter', id: 'ch05' }, 'quiz'); }); await pA.evaluate(() => NoemaTutor.current().session.send('quiz me')); await pA.evaluate(() => NoemaTutor.current().session.close());
  await wait(4200);
  const uidA = Object.keys(srv.state.users)[0];
  ok(Object.values(srv.state.convs[uidA] || {}).some(r => r.kind === 'tutor' && r.mode === 'quiz' && r.record.schema === 'noema.conversation/v1'), 'conversation pushed to the cloud (noema_conversations)');
  // folder auto-backup layout (OPFS stands in for a user-chosen folder)
  const fsLayout = await pA.evaluate(async () => { const { ACCOUNT } = NoemaCore.studyUi.subject();
    const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('chosen', { create: true });
    // the folder handle is handed to the backup directly: Chromium (headless or not, sandboxed) crashes the browser when an
    // OPFS directory handle is written to IndexedDB, so storing the handle is the browser's part and not tested here
    const AB = Noema.autoBackup, was = AB.handle; AB.handle = async () => d;
    try { await AB.run(ACCOUNT.id, true); } finally { AB.handle = was; }
    const names = async (dir) => { const out = []; for await (const [n, hnd] of dir.entries()) out.push(hnd.kind === 'directory' ? { [n]: await names(hnd) } : n); return out; };
    return JSON.stringify(await names(d));
  });
  ok(/backups/.test(fsLayout) && /noema-academy-backup_u_.*_latest\.json/.test(fsLayout) && /conversations/.test(fsLayout) && /cv_[0-9a-z]+\.json/.test(fsLayout) && /cv_[0-9a-z]+\.md/.test(fsLayout) && /index\.json/.test(fsLayout), 'folder backup: backups/ + conversations/<subject>/<YYYY-MM>/<id>.json|.md + index.json');
  console.log('     ' + fsLayout.slice(0, 220));
  const kvA = srv.state.kv[Object.keys(srv.state.users)[0]] || {};
  ok(!kvA['s:databricks:state'] && !kvA['a:stats'] && !kvA['a:settings'], 'progress and settings are no longer key/value rows (docs/SYNC.md: the learning log, the settings registers)');
  const setA = Object.fromEntries(srv.state.settings.filter(r => r.user_id === uidA).map(r => [r.key, r]));
  ok(setA['settings.goal']?.value === 150 && /^\d{15}-\d{5}-/.test(setA['settings.goal'].hlc) && !JSON.stringify(srv.state.settings).includes('CLOUDKEY') && await pA.evaluate(() => { const { ACCOUNT } = NoemaCore.studyUi.subject(); return NoemaCore.storage.kv.get('noema-device:geminiKey:' + ACCOUNT.id) === 'CLOUDKEY'; }), 'settings pushed field by field (noema_settings, with the clock stamp), the Gemini key stays on this device');
  ok(srv.state.snaps.length >= 1, 'daily auto-snapshot created');
  ok(await pA.$eval('#syncdot', d => d.className.includes('ok')), 'sync indicator shows synced');
  // results inbox: other apps (Meletee) append a:inbox:<app>:<id> rows; the open subject applies its own once, then deletes them
  { const inbox = srv.state.kv[uidA]; const at = new Date().toISOString();
    const put = (key, value) => { inbox[key] = { value: typeof value === 'string' ? value : JSON.stringify(value), updated_at: at }; };
    const before = await pA.evaluate(() => { const { CH, S } = NoemaCore.studyUi.subject(); return ({ n: S.res['ch01-e004']?.n || 0, card: CH.ch02.flashcards[0]._key, reps: NoemaCore.study.fsrs.memory(S.fc[CH.ch02.flashcards[0]._key])?.reps || 0, read: !!S.read['ch01-s02'] }); });
    const row = { schema: 'noema.results/v1', app: 'meletee', subject: 'databricks', at, items: [
      { kind: 'section', id: 'ch01-s02', event: 'studied', at }, { kind: 'chapter', id: 'ch01', event: 'review', rating: 'hard', date: at.slice(0, 10), at },
      { kind: 'exercise', id: 'ch01-e004', ok: true, at }, { kind: 'card', id: before.card, grade: 2, at },
      { kind: 'exercise', id: 'ch01-e005', ok: 'yes' }, { kind: 'card', id: 'nope#9', grade: 1 }, { kind: 'exercise', id: 'ch99-e001', ok: true }, null, 'junk'] };
    put('a:inbox:meletee:001', row); put('a:inbox:meletee:002', '{not json'); put('a:inbox:meletee:003', { ...row, subject: 'demo-physics' }); put('a:inbox:other:004', { schema: 'noema.results/v9', subject: 'databricks', items: [] });
    put('a:inbox:meletee:005', { schema: 'noema.results/v1', app: 'meletee', subject: 'databricks', items: 'not a list' });
    const n1 = await pA.evaluate(() => { const { checkInbox } = NoemaCore.studyUi.subject(); return checkInbox(); });
    const after = await pA.evaluate(k => { const { S } = NoemaCore.studyUi.subject(); return ({ n: S.res['ch01-e004']?.n || 0, ok: S.res['ch01-e005'], card: NoemaCore.study.fsrs.memory(S.fc[k]), due: NoemaCore.study.fsrs.isDue(S.fc[k]), read: !!S.read['ch01-s02'], ext: S.ext?.meletee }); }, before.card);
    ok(n1 === 4 && after.read && after.n === before.n + 1 && after.card?.reps === before.reps + 1 && after.card.phase === 'review' && !after.due && after.ext?.length === 1 && after.ext[0].rating === 'hard', 'inbox row applied: section read, exercise recorded, card rated, review kept in S.ext.meletee (' + n1 + ' items)');
    ok(await pA.evaluate(async () => NoemaCore.learning.pending() === 0 && (await NoemaCore.learning.events()).filter(e => e.origin === 'inbox').length === 4), 'its items are events of the learning log (origin inbox), stored before the row was deleted');
    ok(!after.ok, 'malformed items in a row are skipped');
    ok(!inbox['a:inbox:meletee:001'] && !inbox['a:inbox:meletee:002'] && !inbox['a:inbox:meletee:005'], 'applied, unreadable and empty rows are deleted from the inbox');
    ok(!!inbox['a:inbox:meletee:003'] && !!inbox['a:inbox:other:004'], 'rows of another subject or an unknown format stay in the inbox');
    put('a:inbox:meletee:001', row);   // the same row again (a delete that failed, another tab): counted once
    const n2 = await pA.evaluate(() => { const { checkInbox } = NoemaCore.studyUi.subject(); return checkInbox(); });
    ok(n2 === 0 && await pA.evaluate(n => { const { S } = NoemaCore.studyUi.subject(); return S.res['ch01-e004'].n === n; }, after.n) && !inbox['a:inbox:meletee:001'], 'a row applied twice does not count twice (and is deleted)');
    put('a:inbox:meletee:006', { schema: 'noema.results/v1', app: 'meletee', subject: 'databricks', at, items: [{ kind: 'exercise', id: 'ch01-e004', ok: false, at }] });
    await pA.evaluate(() => { const { ACCOUNT } = NoemaCore.studyUi.subject(); return NoemaCloud.pull(ACCOUNT.id); }); await wait(800);
    ok(await pA.evaluate(n => { const { S } = NoemaCore.studyUi.subject(); return S.res['ch01-e004'].n === n + 1; }, after.n) && !inbox['a:inbox:meletee:006'], 'rows arriving later are applied after a pull');
    ok(await pA.evaluate(() => !NoemaCore.storage.kv.keys().some(k => k.includes(':a:inbox:'))), 'inbox rows are never mirrored into localStorage');
    ok(JSON.parse(inbox['a:caps']?.value || '{}').resultsInbox === 1, 'a:caps announces resultsInbox to other apps');
  }
  await pA.evaluate(() => { const { openAccountMenu } = NoemaCore.studyUi.engine(); return openAccountMenu('cloud'); }); await wait(600); await pA.screenshot({ path: SHOTS + '/b2_cloud_menu.png' });
  // pack upload to private storage
  await pA.evaluate(async txt => { const { ACCOUNT } = NoemaCore.studyUi.subject(); const f = new File([txt], 'p.json', { type: 'application/json' }); await Noema.importPackFile(ACCOUNT.id, f); }, packJSON); await wait(4000);
  ok(Object.keys(srv.state.files).some(k => k.endsWith('packs/demo-imported.json')), 'imported pack stored in private cloud storage');
  // the cloud's rows from before the log and the registers (an older version): taken in once, never written back
  kvA['a:settings'] = { value: JSON.stringify({ goal: 90, oldOnly: 'kept', apiKey: 'OLDKEY' }), updated_at: new Date(Date.now() - 86400e3).toISOString() };   // a day old, with the key an older version synced
  kvA['s:databricks:state'] = { value: JSON.stringify({ xp: 7, res: { 'ch01-e002': { n: 2, ok: 1, last: true, t: Date.now() - 86400e3 } }, read: {}, fc: {}, pb: {}, boss: {} }), updated_at: new Date(Date.now() - 86400e3).toISOString() };
  await pA.keyboard.press('Shift'); await wait(600);   // the learner is using device A right now
  // device B
  const devB = await browser.newContext({ viewport: { width: 390, height: 844 } }); const pB = await devB.newPage(); const EB = []; errs(pB, EB);
  await pB.goto('http://localhost:54329/'); await wait(800);
  await pB.click('text=Sign in / create a cloud account'); await wait(300);
  await pB.fill('input[type=email]', 'anr@example.com'); await pB.fill('input[type=password]', 'secret123'); await pB.click('button:has-text("Sign in")'); await wait(1200);
  // one device at a time: A is in use right now → B asks first, and saves nothing until "Use here"
  ok(await pB.isVisible('.noema-inuse') && /Noema is open on/.test(await pB.textContent('.noema-inuse')), 'device B shows "Noema is open on …" while device A is in use');
  await pB.screenshot({ path: SHOTS + '/b2b_in_use.png' });
  ok(await pB.evaluate(() => Noema.kv.set(Noema.kv.accountKey('probe'), '1') === false), 'nothing is saved on the waiting device');
  await pB.click('.noema-inuse button:has-text("Use here")'); await wait(1200);
  ok(!(await pB.isVisible('.noema-inuse')) && await pB.evaluate(() => NoemaCore.sync.lease.state === 'mine'), '"Use here" continues on device B');
  ok(await pA.evaluate(() => NoemaCore.sync.lease.check()) === 'other' && await pA.isVisible('.noema-inuse') && await pA.evaluate(() => !Noema.kv.set(Noema.kv.accountKey('probe'), '1')) && await pA.evaluate(() => NoemaCore.sync.status().state === 'paused'), 'device A pauses with the same card, saves nothing and holds its sync');
  ok(await pA.evaluate(() => [...document.body.children].filter(x => !x.classList.contains('noema-inuse-ov')).every(x => x.inert) && document.activeElement?.closest('.noema-inuse')), '… the app underneath is inert and the focus is on “Use here”');
  const chipsB = await pB.$$eval('.noema-chip', c => c.map(x => x.textContent));
  ok(chipsB.some(c => c.includes('Imported Demo')), 'device B sees the pack imported on device A');
  await pB.click('.noema-chip:has-text("Databricks")'); await wait(1600);
  ok(await pB.evaluate(() => { const { S } = NoemaCore.studyUi.subject(); return S.settings.goal === 150 && S.settings.oldOnly === 'kept'; }), 'device B pulled the settings: the later choice per field (goal from device A), what only the old row had (oldOnly)');
  ok(await pB.evaluate(() => { const { S } = NoemaCore.studyUi.subject(); return S.res['ch01-e002']?.n === 2 && S.res['ch01-e001']?.n === 1; }), 'the cloud’s old progress row is taken in on a device that had none (the learning log’s migration); device A’s answer arrives as its event');
  ok(await pB.evaluate(() => { const { ACCOUNT, S } = NoemaCore.studyUi.subject(); return S.settings.apiKey === 'OLDKEY' && NoemaCore.storage.kv.get('noema-device:geminiKey:' + ACCOUNT.id) === 'OLDKEY' && !NoemaCore.storage.kv.get(Noema.kv.accountKey('settings')).includes('OLDKEY'); }), 'a key synced by an older version is moved to this device');
  ok(await pB.evaluate(() => NoemaTutor.current().session.list.some(c => c.mode === 'quiz' && c.msgs.length >= 2)), 'device B has the conversation from device A');
  await pB.screenshot({ path: SHOTS + '/b3_deviceB_mobile.png' });
  await wait(3500); ok(!srv.state.kv[uidA]['a:settings'].value.includes('OLDKEY') && JSON.parse(srv.state.kv[uidA]['a:settings'].value).goal === 90 && !srv.state.settings.some(r => r.key === 'settings.apiKey'), '… and removed from the cloud row (the row stays for older apps; the key never goes to the registers)');
  ok(srv.state.settings.find(r => r.key === 'settings.oldOnly')?.value === 'kept' && srv.state.settings.find(r => r.key === 'settings.goal')?.value === 150, 'the old row’s fields reach the registers; a newer choice is never replaced by it');
  await pB.evaluate(() => { const { ACCOUNT } = NoemaCore.studyUi.subject(); return Noema.switchTo(ACCOUNT.id, 'demo-imported'); }); await wait(1800);
  ok(await pB.evaluate(() => { const { SUBJ } = NoemaCore.studyUi.subject(); return SUBJ.id === 'demo-imported'; }), 'device B downloads the private pack from cloud storage');
  // compare-and-swap on the key/value rows: a copy changed elsewhere meanwhile (an offline device with a wrong clock, the connector) is combined, never overwritten
  { const rk = 'a:probe-cas';
    await pB.evaluate(async k => { const { ACCOUNT } = NoemaCore.studyUi.subject(); Noema.kv.set(Noema.kv.accountKey(k.slice(2)), JSON.stringify({ a: 1 })); await NoemaCloud.push(ACCOUNT.id); }, rk);
    const other = JSON.parse(srv.state.kv[uidA][rk].value); other.b = 2;
    srv.state.kv[uidA][rk] = { value: JSON.stringify(other), updated_at: '2020-01-01T00:00:00.000Z' };   // written by a device whose clock is years behind
    await pB.evaluate(async k => { const { ACCOUNT } = NoemaCore.studyUi.subject(); Noema.kv.set(Noema.kv.accountKey(k.slice(2)), JSON.stringify({ a: 1, c: 3 })); await NoemaCloud.push(ACCOUNT.id); }, rk);
    const got = JSON.parse(srv.state.kv[uidA][rk].value);
    ok(got.a === 1 && got.b === 2 && got.c === 3, 'a push never overwrites a newer copy: the fields of both devices are kept (whatever the clocks say)');
    ok(await pB.evaluate(k => JSON.parse(Noema.kv.get(Noema.kv.accountKey(k.slice(2)))).b === 2, rk), '… and this device takes the combined copy in');
    ok(await pB.evaluate(() => { const { ACCOUNT } = NoemaCore.studyUi.subject(); return !Object.keys(JSON.parse(NoemaCore.storage.kv.get('noema1:' + ACCOUNT.id + ':meta:unsynced') || '{}')).length && NoemaCore.sync.status().pending === 0; }), 'nothing left waiting to sync');
  }
  // device A comes back: one tap, and it carries on with what B did
  await pA.click('.noema-inuse button:has-text("Use here")'); await wait(1200);
  ok(await pA.evaluate(() => NoemaCore.sync.lease.state === 'mine') && await pB.evaluate(() => NoemaCore.sync.lease.check()) === 'other', 'device A takes over again, device B pauses');
  // isolation: a second user sees nothing of the first
  const devC = await browser.newContext(); const pC = await devC.newPage();
  await pC.goto('http://localhost:54329/'); await wait(700); await pC.click('text=Sign in / create a cloud account'); await pC.click('text=No account yet? Create one');
  await pC.fill('input[placeholder="Display name"]', 'Eve'); await pC.fill('input[type=email]', 'eve@example.com'); await pC.fill('input[type=password]', 'secret123'); await pC.click('button:has-text("Create account")'); await wait(900);
  ok(!(await pC.$$eval('.noema-chip', c => c.map(x => x.textContent))).some(c => c.includes('Imported')), 'another user cannot see ANR’s private pack');
  await pC.click('.noema-chip:has-text("Databricks")'); await wait(1500);
  ok(await pC.evaluate(() => { const { S } = NoemaCore.studyUi.subject(); return !S.res['ch01-e001'] && S.settings.apiKey !== 'CLOUDKEY'; }), 'another user gets none of ANR’s progress or key');
  ok(!EA.length && !EB.length, 'no console errors in cloud mode ' + JSON.stringify([...EA, ...EB].slice(0, 5)));
  await devA.close(); await devB.close(); await devC.close(); srv.close();

  await browser.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();
