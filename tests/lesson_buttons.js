/* 🔖 💡 The lesson's buttons (docs/BOOKMARKS.md §2a): with a mouse, a rail in the margin beside the part you point at or Tab
   into; on a touch screen nothing on the parts — a tap opens a bar at the foot of the screen (Bookmark, Explain), a kept
   bookmark is a ribbon, the hint shows once, a text selection's bar docks at the foot 1.5 s after the selection settles;
   the setting "Always show …" brings the buttons back.
   Usage: node tests/lesson_buttons.js <prepared-repo-dir>   (needs the demo-physics fixture, see tests/run_e2e.sh) */
const { chromium, devices } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const path = require('path');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = '/tmp/noema_shots'; require('fs').mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { } await wait(100); } return false; };

async function lesson(browser, ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  const p = await ctx.newPage(); const E = [];
  p.on('pageerror', e => E.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) E.push(m.text()); });
  await p.goto(await appUrl(ROOT)); await p.evaluate(() => localStorage.clear()); await p.reload(); await wait(900);
  await p.click('.noema-chip:has-text("Demo Physics")'); await wait(1500);
  await p.evaluate(() => { location.hash = '#/s/' + COURSE[0].sections[0].id; }); await wait(1200);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.continue button')].find(x => /show all/i.test(x.textContent)); b && b.click(); }); await wait(400);
  return { p, E, ctx };
}
const opacity = (p, sel) => p.$eval(sel, b => +getComputedStyle(b).opacity);

(async () => {
  const browser = await chromium.launch();

  console.log('— a mouse on a wide screen: the rail in the margin');
  {
    const { p, E, ctx } = await lesson(browser, { viewport: { width: 1280, height: 900 } });
    const blk = '.reader .blk:has(> .xbtn:not(.docked)):has(> .bm-blk)';
    const r = await p.$eval(blk, b => ({ blk: b.getBoundingClientRect().left, x: b.querySelector(':scope > .xbtn').getBoundingClientRect().right, bm: b.querySelector(':scope > .bm-blk').getBoundingClientRect().right, svg: !!b.querySelector(':scope > .xbtn svg.i') && !!b.querySelector(':scope > .bm-blk svg.i'), emoji: /💡|🏷️|🔖/.test(b.querySelector(':scope > .xbtn').textContent + b.querySelector(':scope > .bm-blk').textContent) }));
    ok(r.x <= r.blk && r.bm <= r.blk, `🔖 and 💡 sit in the margin, not on the text (block at ${Math.round(r.blk)}, buttons end at ${Math.round(r.x)} / ${Math.round(r.bm)})`);
    ok(r.svg && !r.emoji, 'both are line icons (no emoji)');
    const o0 = await opacity(p, `${blk} > .xbtn`);
    await p.hover(`${blk} >> nth=0`); await wait(250);
    const o1 = await opacity(p, `${blk} > .xbtn`), b1 = await opacity(p, `${blk} > .bm-blk .bmbtn`);
    ok(o0 === 0 && o1 > 0.5 && b1 > 0.5, `hidden, shown while the pointer is on the part (💡 ${o0} → ${o1}, 🔖 ${b1})`);
    await p.mouse.move(5, 5); await wait(250);
    await p.focus(`${blk} > .bm-blk .bmbtn`); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab'); await wait(250);
    ok(await opacity(p, `${blk} > .xbtn`) > 0.5, 'shown too while the keyboard is in the part (focus-within)');
    ok(!(await p.evaluate(() => document.documentElement.classList.contains('lb-tap'))), 'no tap bar with a mouse');
    await p.screenshot({ path: SHOTS + '/lb_rail.png' });

    console.log('— a text selected in an exercise: the same bar, kept as a highlight (docs/BOOKMARKS.md §1)');
    const exId = await p.evaluate(() => COURSE.flatMap(c => c.exercises || []).find(e => e.q && e.q.length > 20 && !e._ai).id);
    await p.evaluate(id => { location.hash = '#/ex/' + id; }, exId); await wait(1200);
    const card = `study-ex-card[data-ex="${exId}"]`;
    ok(!(await p.$(`${card} .exmm`)), 'no 🎬 "add a video" button on the exercise');
    const q = await p.locator(`${card} .q`).boundingBox();
    await p.mouse.move(q.x + 2, q.y + q.height / 2); await p.mouse.down(); await p.mouse.move(q.x + Math.min(160, q.width - 4), q.y + q.height / 2, { steps: 8 }); await p.mouse.up();
    ok(await until(() => p.$('.bm-pop .bm-selbar'), 2500), 'selecting words of the question shows 🔖 Bookmark · 💡 Explain');
    await p.click('.bm-selbar .btn.primary'); await wait(400);
    const kept = await p.evaluate(c => { const m = document.querySelector(c + ' .q mark.bm-hl'); const all = JSON.parse(Noema.kv.get(Noema.kv.accountKey('bookmarks')) || '{}'); const b = Object.values(all).find(x => x.kind === 'text' && !x.del); return { mark: !!m, bid: b && b.bid, h: b && b.h, sec: b && b.sec }; }, card);
    ok(kept.mark && kept.bid === `ex:${exId}/q` && kept.h === `#/ex/${exId}` && !kept.sec, 'kept: highlighted in the question, opens at the exercise ' + JSON.stringify(kept));
    await p.keyboard.press('Escape');
    await p.evaluate(() => { location.hash = '#/subject'; }); await wait(400);
    await p.evaluate(id => { location.hash = '#/ex/' + id; }, exId); await wait(1000);
    ok(!!(await p.$(`${card} .q mark.bm-hl`)), 'and drawn again when the exercise is opened again');
    await p.evaluate(id => { const k = Noema.kv.accountKey('bookmarks'), all = JSON.parse(Noema.kv.get(k)); const b = Object.values(all).find(x => x.kind === 'text' && !x.del); all.x2 = { ...b, id: 'x2', key: b.key + '-explain', bid: `ex:${id}/explain` }; Noema.kv.set(k, JSON.stringify(all)); location.hash = '#/subject'; }, exId); await wait(400);
    await p.evaluate(id => { location.hash = '#/ex/' + id; }, exId); await wait(1000);
    { const n = await p.$$eval(`${card} mark.bm-hl`, l => l.map(m => m.dataset.bm + ':' + (m.closest('[data-nf]') || {dataset:{}}).dataset.nf)); ok(new Set(n).size === 1 && !n.some(x => x.startsWith('x2')), 'a text kept in the explanation is not drawn in the question before the exercise is answered ' + JSON.stringify(n)); }
    await p.screenshot({ path: SHOTS + '/lb_ex_text.png' });
    ok(!E.length, 'no errors: ' + E.slice(0, 3).join(' | '));
    await ctx.close();
  }

  console.log('— a touch screen: tap a part, the bar at the foot');
  {
    const { p, E, ctx } = await lesson(browser, { ...devices['iPhone 13'] });
    ok(await p.evaluate(() => document.documentElement.classList.contains('lb-tap')), 'touch screen: the page is in tap mode');
    const visible = await p.$$eval('.reader :is(.xbtn,.bmbtn,.exask)', l => l.filter(b => +getComputedStyle(b).opacity > 0.05).length);
    ok(visible === 0, `no 🔖 or 💡 shows on the parts (${visible} visible)`);
    ok(await until(() => p.$('.lb-hint')), 'the hint shows once: ' + (await p.$eval('.lb-hint', e => e.innerText).catch(() => '')));
    await p.evaluate(() => { location.hash = '#/subject'; }); await wait(300);
    ok(!(await p.$('.lb-hint')) && await p.evaluate(() => NoemaCore.studyUi.current().app.state.settings.lbHint !== true), 'leaving the lesson takes the hint away, unacknowledged');
    await p.evaluate(() => { location.hash = '#/s/' + COURSE[0].sections[0].id; }); await wait(300);
    await p.evaluate(() => { const b = [...document.querySelectorAll('.continue button')].find(x => /show all/i.test(x.textContent)); b && b.click(); });
    ok(await until(() => p.$('.lb-hint')), 'and it is back in the next lesson');
    await p.click('.lb-hint button'); await wait(200);
    ok(!(await p.$('.lb-hint')) && await p.evaluate(() => NoemaCore.studyUi.current().app.state.settings.lbHint === true), '“Got it” closes it for good');

    const tapOn = async sel => { const b = await p.locator(sel).first().boundingBox(); await p.touchscreen.tap(b.x + Math.min(150, b.width - 10), b.y + 8); await wait(500); };
    const plain = '.reader .blk:has(> .xbtn:not(.docked)):has(> .bm-blk):not(:has(a,.gl))';
    await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), plain); await wait(200);
    { const b = await p.locator(plain).first().boundingBox(), x = b.x + Math.min(150, b.width - 10), y = b.y + 8;
      await p.touchscreen.tap(x, y); await wait(60); await p.touchscreen.tap(x, y); await wait(600);
      ok(!(await p.$('.lb-bar')), 'a double tap is not a tap: no bar');
      await p.evaluate(() => getSelection().removeAllRanges());
      const cdp = await ctx.newCDPSession(p), T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
      await T('touchStart', [{ x, y }]); for (let k = 1; k <= 6; k++) await T('touchMove', [{ x, y: y - 8 * k }]); await T('touchEnd', []); await wait(600);
      ok(!(await p.$('.lb-bar')), 'a drag is not a tap: no bar');
      await T('touchStart', [{ x, y }]); await wait(700); await T('touchEnd', []); await wait(600);
      ok(!(await p.$('.lb-bar')), 'a long press is not a tap: no bar');
      await p.evaluate(() => getSelection().removeAllRanges()); }
    await tapOn(plain);
    const bar = await p.evaluate(() => { const b = document.querySelector('.lb-bar'); if (!b) return null; const r = b.getBoundingClientRect(); return { acts: [...b.querySelectorAll('.lb-act span')].map(s => s.textContent), bottom: innerHeight - r.bottom, tabsHidden: document.body.classList.contains('ns-barshid'), sel: !!document.querySelector('.lb-sel'), role: b.getAttribute('role'), tall: Math.min(...[...b.querySelectorAll('.lb-act')].map(x => x.getBoundingClientRect().height)) }; });
    ok(bar && bar.acts.join() === 'Bookmark,Explain,Close' && bar.role === 'toolbar', 'a tap opens the bar with named buttons: ' + JSON.stringify(bar?.acts));
    ok(bar && bar.sel && bar.bottom >= (bar.tabsHidden ? 8 : 60) && bar.tall >= 44, `the part is outlined; the bar sits above the tabs, or the edge when they slid away (${bar && Math.round(bar.bottom)} px from the bottom, tabs ${bar && bar.tabsHidden ? 'hidden' : 'shown'}), buttons ≥ 44 px`);
    await p.screenshot({ path: SHOTS + '/lb_bar.png' });
    await p.click('.lb-bar .lb-bookmark'); await wait(400);
    ok(!(await p.$('.lb-bar')) && await p.$('.bm-pop'), 'Bookmark keeps the part and opens its card (the bar closes)');
    await p.keyboard.press('Escape'); await wait(200);
    const rib = await p.$eval('.reader .bmbtn.on', b => { const r = b.getBoundingClientRect(), s = getComputedStyle(b); return { o: +s.opacity, w: r.width, left: r.left, blk: b.closest('.blk').getBoundingClientRect().left }; }).catch(() => null);
    ok(rib && rib.o === 1 && rib.w <= 12 && rib.left < rib.blk, 'a kept bookmark shows as a small ribbon at the part’s edge: ' + JSON.stringify(rib));
    await tapOn(plain);
    ok(await p.$eval('.lb-bar .lb-bookmark span', s => s.textContent).catch(() => '') === 'Bookmarked', 'its bar says Bookmarked');
    await tapOn(plain);
    ok(!(await p.$('.lb-bar')), 'a second tap on the same part closes the bar');
    await tapOn(plain); await p.keyboard.press('Escape'); await wait(150);
    ok(!(await p.$('.lb-bar')) && !(await p.$('.lb-sel')), 'Escape closes it');
    await tapOn(plain); await p.click('.lb-bar .lb-explain'); await wait(600);
    ok(await p.evaluate(() => document.querySelector('.drawer')?.classList.contains('open') && NoemaTutor.current().session.mode === 'explain'), 'Explain opens the tutor on that part');
    await p.evaluate(() => NoemaTutor.current().session.close()); await wait(300);
    { const fig = await p.$('.reader .blk .vx-stage:not([role="application"])');
      if (fig) { await p.evaluate(() => document.querySelector('.reader .blk .vx-stage:not([role="application"])').scrollIntoView({ block: 'center' })); const b = await fig.boundingBox(); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await wait(350);
        ok(await p.$('.lb-bar'), 'a tap on a static picture opens its bar'); await p.keyboard.press('Escape'); } }
    const link = await p.$('.reader .blk a');
    if (link) { await p.evaluate(() => document.querySelector('.reader .blk a').scrollIntoView({ block: 'center' })); const b = await link.boundingBox(); await p.touchscreen.tap(b.x + 3, b.y + 3); await wait(300); ok(!(await p.$('.lb-bar')), 'a tap on a link or a term is theirs, not the bar’s'); await p.keyboard.press('Escape'); }

    console.log('— a text selection on a touch screen: docked, after it settles');
    await p.evaluate(() => document.querySelectorAll('.bm-pop').forEach(x => x.remove()));
    await p.evaluate(s => { const pp = document.querySelector(s + ' p') || document.querySelector(s); pp.scrollIntoView({ block: 'center' }); const t = document.createTreeWalker(pp, NodeFilter.SHOW_TEXT); let n; while ((n = t.nextNode()) && n.data.trim().length < 8); const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, Math.min(8, n.data.length)); getSelection().removeAllRanges(); getSelection().addRange(r); }, plain);
    await wait(700);
    ok(!(await p.$('.bm-selbar')), 'not yet while the selection may still change (0.7 s)');
    ok(await until(() => p.$('.bm-pop.lb-dock .bm-selbar'), 2500), 'then its bar, docked at the foot of the screen');
    await wait(300);
    const d = await p.$eval('.bm-pop.lb-dock', b => innerHeight - b.getBoundingClientRect().bottom).catch(() => -1);
    const hid = await p.evaluate(() => document.body.classList.contains('ns-barshid'));
    ok(d >= (hid ? 8 : 60), `away from the selection and above the tabs, or the edge when they slid away (${Math.round(d)} px from the bottom)`);
    await p.screenshot({ path: SHOTS + '/lb_selection.png' });
    await p.evaluate(() => getSelection().removeAllRanges()); await wait(300);
    ok(!(await p.$('.bm-selbar')), 'gone with the selection');

    console.log('— the setting: always show the buttons');
    await p.evaluate(() => { NoemaCore.studyUi.current().app.state.settings.lessonButtons = true; location.hash = '#/subject'; }); await wait(600);
    await p.evaluate(() => { location.hash = '#/s/' + COURSE[0].sections[0].id; }); await wait(900);
    const shown = await p.$$eval('.reader .blk > .xbtn:not(.docked)', l => l.filter(b => +getComputedStyle(b).opacity > 0.3).length);
    ok(!(await p.evaluate(() => document.documentElement.classList.contains('lb-tap'))) && shown > 0, `with the setting on, the buttons show on the parts again (${shown})`);
    ok(!E.length, 'no errors: ' + E.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `\n❌ ${fails} failed` : '\n✅ all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
