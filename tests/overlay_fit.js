/* Every dialog, sheet, window, menu and popover fits the part of the screen that shows (src/ui/core/viewport.ts,
   src/ui/styles/fit.css, docs/UI_MAP.md "Small screens"), Playwright + Chromium, on a 320 px phone, a phone whose browser
   bars take 104 px of the window (simulated: visualViewport smaller than the window, the bars drawn over the page), a phone
   held sideways and a desktop window:
     A. the older screens' window (NoemaShell.modal) with a long text: inside the visible area, its buttons in view at its foot
     B. the engine's dialog box (.modal › .box): the same
     C. a side sheet (NoemaShell.sheet): inside the visible area
     D. the kit's <noema-dialog>: inside, its actions in view
     E. a ⋮ list (NoemaShell.menuButton) opened at the foot of the screen: opens upwards, whole, inside
     F. the kit's <noema-menu> at the foot: inside
     G. a panel that floats (data-fit) pushed past the foot: moved back inside, with its own scroll when taller
   Usage: node tests/overlay_fit.js <prepared-repo-dir> */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { } await wait(200); } return false; };

const LONG = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of a long explanation that does not fit a small screen.`).join(' ');

/** the browser's bars over the page: visualViewport says only the part between them shows (as on a phone) */
const bars = ({ top, bottom }) => {
  const vv = window.visualViewport;
  Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => top });
  Object.defineProperty(vv, 'height', { configurable: true, get: () => window.innerHeight - top - bottom });
  const draw = () => {
    if (!document.body) return requestAnimationFrame(draw);
    for (const [at, h] of [['top', top], ['bottom', bottom]]) {
      const d = document.createElement('div');
      d.className = 'test-bar';
      d.style.cssText = `position:fixed;${at}:0;left:0;right:0;height:${h}px;background:#3c4043;z-index:2147483647;pointer-events:none;opacity:.92`;
      document.body.append(d);
    }
    vv.dispatchEvent(new Event('resize'));
  };
  draw();
};

/** where the element and its last button are, against the visible area */
const measure = (page, sel) => page.evaluate(sel => {
  const all = []; const walk = r => { for (const el of r.querySelectorAll('*')) { all.push(el); if (el.shadowRoot) walk(el.shadowRoot); } }; walk(document);
  const el = all.find(e => e.matches(sel) && e.getClientRects().length);
  if (!el) return null;
  const vv = visualViewport, top = vv.offsetTop, bottom = top + vv.height;
  const r = el.getBoundingClientRect();
  const inside = r.top >= top - 1 && r.bottom <= bottom + 1 && r.left >= -1 && r.right <= innerWidth + 1;
  const btns = all.filter(b => b.matches('button, noema-button') && el.contains(b) || (el.shadowRoot && el.shadowRoot.contains(b)));
  const host = el.getRootNode().host;
  const acts = host ? [...host.querySelectorAll('[slot="actions"]')] : btns;
  const last = acts[acts.length - 1] || btns[btns.length - 1];
  let lastIn = null;
  if (last) { const b = last.getBoundingClientRect(); lastIn = b.top >= top - 1 && b.bottom <= bottom + 1 && b.height > 0; }
  return { inside, top: Math.round(r.top), bottom: Math.round(r.bottom), view: [Math.round(top), Math.round(bottom)], lastIn };
}, sel);

const SIZES = [
  { name: 'phone-320', w: 320, h: 480 },
  { name: 'phone-bars', w: 390, h: 720, bars: { top: 56, bottom: 48 } },
  { name: 'sideways', w: 740, h: 340 },
  { name: 'desktop', w: 1280, h: 640 },
];

(async () => {
  const browser = await chromium.launch();
  const url = await appUrl(ROOT);
  for (const S of SIZES) {
    console.log(`${S.name} (${S.w}×${S.h}${S.bars ? `, bars ${S.bars.top}+${S.bars.bottom} px` : ''})`);
    const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, isMobile: S.w < 760, hasTouch: S.w < 760 });
    if (S.bars) await ctx.addInitScript(bars, S.bars);
    const page = await ctx.newPage(); const E = []; page.on('pageerror', e => E.push(e.message));
    await page.goto(url); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await page.reload();
    ok(await until(() => page.evaluate(() => !!(window.NoemaShell && window.NoemaShell.modal && customElements.get('noema-dialog')))), 'the frame is up');
    // the first-time questions: both kinds of learning, the first companion
    if (await until(() => page.$('.ns-onb [data-pick]'), 8000)) {
      await page.click('.ns-onb [data-pick="both"]'); await wait(400);
      await page.click('.ns-onb .btn.primary'); await wait(600);
    }
    ok(!(await page.$('.ns-onb')), 'the first-time questions are answered');
    if (S.bars) ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vvh').trim() === `${visualViewport.height}px`), '--vvh is the visible height, not the window\'s');

    // A. the older screens' window
    await page.evaluate(LONG => { const N = window.NoemaShell; window.__close = N.modal('A long window', ({ body, close }) => { body.append(N.h('p', {}, LONG), N.fitRow(N.h('button', { class: 'btn', onclick: close }, 'Cancel'), N.h('button', { class: 'btn primary', onclick: close }, 'Save'))); }); }, LONG);
    await wait(400);
    let m = await measure(page, '.ns-modal.ns-mdwin');
    ok(m && m.inside, `A. the window is inside the visible area ${JSON.stringify(m)}`);
    ok(m && m.lastIn, 'A. its buttons are in view at its foot (the text scrolls)');
    await page.screenshot({ path: `${SHOTS}/fit_${S.name}_A_window.png` });
    await page.evaluate(() => window.__close());

    // B. the engine's dialog box
    await page.evaluate(LONG => { const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="box"><h2>A long dialog</h2><p>${LONG}</p><p>${LONG}</p><div class="row"><button class="btn">Close</button><button class="btn primary">Continue</button></div></div>`; document.body.append(m); }, LONG);
    await wait(400);
    m = await measure(page, '.modal .box');
    ok(m && m.inside, `B. the dialog box is inside the visible area ${JSON.stringify(m)}`);
    ok(m && m.lastIn, 'B. its buttons are in view at its foot');
    await page.screenshot({ path: `${SHOTS}/fit_${S.name}_B_box.png` });
    await page.evaluate(() => document.querySelector('.modal').remove());

    // C. a sheet
    await page.evaluate(LONG => { const N = window.NoemaShell; window.__close = N.sheet('A sheet', body => { body.append(N.h('p', {}, LONG), N.h('p', {}, LONG)); }); }, LONG);
    await wait(500);
    m = await measure(page, '.ns-sheet');
    ok(m && m.inside, `C. the sheet is inside the visible area ${JSON.stringify(m)}`);
    await page.evaluate(() => window.__close());

    // D. the kit's dialog
    await page.evaluate(LONG => { const d = document.createElement('noema-dialog'); d.heading = 'A kit dialog'; d.innerHTML = `<p>${LONG}</p><p>${LONG}</p><button slot="actions">Cancel</button><button slot="actions">OK</button>`; document.body.append(d); d.show(); window.__dlg = d; }, LONG);
    await wait(500);
    m = await measure(page, 'dialog[open]');
    ok(m && m.inside, `D. the kit's dialog is inside the visible area ${JSON.stringify(m)}`);
    ok(m && m.lastIn, 'D. its actions are in view');
    await page.screenshot({ path: `${SHOTS}/fit_${S.name}_D_dialog.png` });
    await page.evaluate(() => { window.__dlg.close(); window.__dlg.remove(); });

    // E. a ⋮ list at the foot of the screen
    await page.evaluate(() => {
      const N = window.NoemaShell;
      const items = Array.from({ length: 8 }, (_, i) => ({ label: `Item ${i + 1}`, sub: 'what it does, in a few words', icon: 'dots', run: () => undefined }));
      const holder = N.h('div', { id: 'test-foot', style: { position: 'fixed', insetInlineEnd: '12px', bottom: `${String(innerHeight - visualViewport.offsetTop - visualViewport.height + 8)}px`, zIndex: '60' } }, N.menuButton(items, { label: 'More' }));
      document.body.append(holder);
    });
    await page.click('#test-foot button'); await wait(600);
    m = await measure(page, '.ns-pop');
    ok(m && m.inside, `E. the ⋮ list opened at the foot is inside the visible area ${JSON.stringify(m)}`);
    ok(await page.evaluate(() => { const p = document.querySelector('.ns-pop'), b = document.querySelector('#test-foot button'); return p.getBoundingClientRect().bottom <= b.getBoundingClientRect().top + 1; }), 'E. it opens upwards, above its button');
    await page.screenshot({ path: `${SHOTS}/fit_${S.name}_E_menu.png` });
    await page.keyboard.press('Escape'); await page.evaluate(() => { document.querySelectorAll('.ns-pop').forEach(p => p.remove()); document.getElementById('test-foot').remove(); });

    // F. the kit's menu at the foot
    await page.evaluate(() => {
      const m = document.createElement('noema-menu'); m.label = 'More'; m.id = 'test-kitmenu';
      for (let i = 1; i <= 10; i++) { const it = document.createElement('noema-menu-item'); it.value = String(i); it.textContent = `Choice ${i}`; m.append(it); }
      m.style.cssText = `position:fixed;left:12px;bottom:${innerHeight - visualViewport.offsetTop - visualViewport.height + 8}px;z-index:60`;
      document.body.append(m);
    });
    await wait(300);
    await page.evaluate(() => document.getElementById('test-kitmenu').shadowRoot.querySelector('button').click()); await wait(500);
    m = await page.evaluate(() => { const p = document.getElementById('test-kitmenu').shadowRoot.querySelector('.panel'); const r = p.getBoundingClientRect(), vv = visualViewport; return { inside: r.height > 0 && r.top >= vv.offsetTop - 1 && r.bottom <= vv.offsetTop + vv.height + 1, top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
    ok(m.inside, `F. the kit's menu at the foot is inside the visible area ${JSON.stringify(m)}`);
    await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('test-kitmenu').remove());

    // G. any floating panel (data-fit) drawn past the foot
    await page.evaluate(LONG => { const b = document.createElement('button'); b.id = 'test-anchor'; b.textContent = 'Open'; b.style.cssText = 'position:fixed;left:20px;top:40%;z-index:60'; b.onclick = () => { const p = document.createElement('div'); p.dataset.fit = ''; p.id = 'test-pop'; p.style.cssText = `position:fixed;left:20px;top:${b.getBoundingClientRect().bottom + 6}px;width:260px;background:#fff;border:1px solid #888;z-index:61`; p.innerHTML = `<p>${LONG}</p>`; document.body.append(p); }; document.body.append(b); }, LONG);
    await page.click('#test-anchor'); await wait(500);
    m = await measure(page, '#test-pop');
    ok(m && m.inside, `G. a floating panel past the foot is moved inside ${JSON.stringify(m)}`);
    ok(await page.evaluate(() => { const p = document.getElementById('test-pop'); return p.scrollHeight <= p.clientHeight + 1 || getComputedStyle(p).overflowY === 'auto'; }), 'G. taller than the room it gets: it scrolls inside');
    await page.evaluate(() => { document.getElementById('test-pop').remove(); document.getElementById('test-anchor').remove(); });

    ok(!E.length, 'no page errors' + (E.length ? ': ' + E.slice(0, 3).join(' | ') : ''));
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
  process.exit(fails ? 1 : 0);
})();
