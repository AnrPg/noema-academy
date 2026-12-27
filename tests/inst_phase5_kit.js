/* What the gates of the phase-5 screens share (tests/inst_phase5_lms.js, _prog.js, _grad.js, _cred.js, _qa.js; docs/adr/103):
   a count of checks, axe (WCAG 2.2 AA, serious and critical), nothing wider than the page, screenshots at the width of
   the moment, going to an address and waiting for a selector, pressing a view, and "no key shown". */
const path = require('path'),
  fs = require('fs');
const { AxeBuilder } = require('@axe-core/playwright');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const wait = ms => new Promise(r => setTimeout(r, ms));

function gate(shots = process.env.SHOTS || '') {
  const g = { fails: 0, n: 0, width: 320 };
  g.ok = (c, m) => {
    g.n++;
    console.log((c ? '  ✅ ' : '  ❌ ') + m);
    if (!c) g.fails++;
  };
  g.axe = async (page, what, include = 'main') => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await wait(500);
    const res = await new AxeBuilder({ page }).include(include).withTags(TAGS).analyze();
    const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
    for (const v of bad)
      console.log(
        `     ${v.id} (${v.impact}): ${v.nodes
          .slice(0, 3)
          .map(x => x.target.join(' '))
          .join(' | ')} — ${v.help}`,
      );
    g.ok(!bad.length, `${what}: axe finds no serious or critical violation`);
  };
  /**
   * nothing wider than the page (review 1 S2-08): the body's own width (html and body clip what overflows, so the
   * document's width never says), and every element shown in <main> and in an open dialog — text, lists, pictures and
   * controls alike — ends inside the viewport, unless an ancestor below <main> clips or scrolls it on purpose (a truncated
   * line, a scroller of its own); → { ok, bad: ['TAG#id.class right', …] }
   */
  g.overflow = page =>
    page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const bad = [];
      if (document.body.scrollWidth > w + 1) bad.push(`BODY ${document.body.scrollWidth}`);
      const clipped = e => {
        for (let a = e.parentElement; a && a.tagName !== 'MAIN' && a !== document.body; a = a.parentElement) {
          const o = getComputedStyle(a).overflowX;
          if (o !== 'visible') return true;
        }
        return false;
      };
      for (const e of document.querySelectorAll('main *, noema-dialog[open] *, dialog[open] *')) {
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height || r.right <= w + 1) continue;
        if (getComputedStyle(e).position === 'fixed' || clipped(e)) continue;
        bad.push(
          `${e.tagName}${e.id ? '#' + e.id : ''}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : ''} ${Math.round(r.right)}`,
        );
      }
      return { ok: !bad.length, bad: bad.slice(0, 5) };
    });
  g.noSideways = async page => (await g.overflow(page)).ok;
  g.shot = async (page, name) => {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, `${g.width}-${name}.png`), fullPage: true });
  };
  g.fits = async (page, what, name) => {
    const o = await g.overflow(page);
    g.ok(o.ok, `${what}: nothing scrolls sideways${o.ok ? '' : ' — ' + o.bad.join(', ')}`);
    await g.axe(page, what);
    await g.shot(page, name);
  };
  g.go = async (page, hash, sel) => {
    await page.evaluate(h => {
      location.hash = h;
    }, hash);
    return page.waitForSelector(sel, { timeout: 20000 }).then(
      () => true,
      () => false,
    );
  };
  g.until = (page, f, arg, timeout = 15000) =>
    page.waitForFunction(f, arg, { timeout }).then(
      () => true,
      () => false,
    );
  g.seen = (page, sel, timeout = 10000) =>
    page.waitForSelector(sel, { timeout }).then(
      () => true,
      () => false,
    );
  g.text = (page, sel = 'main') => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ')).catch(() => '');
  g.view = async (page, el, key, sel) => {
    await page.click(`${el} .ia-views [data-view="${key}"]`);
    return g.seen(page, `${el} ${sel}`, 10000);
  };
  /** no key of any component (inst.<…>) and no placeholder left unfilled ({name}) in the page's text (review 1 S2-08) */
  g.KEYS = /\binst\.[a-z][a-zA-Z0-9_]*\.[a-zA-Z0-9_.]+|\{[a-zA-Z]+\}/g;
  g.noKeys = async (page, what, re = g.KEYS) => {
    const t = await g.text(page);
    const keys = t.match(re);
    g.ok(!keys, `${what}: no key shown${keys ? ' — ' + keys.slice(0, 3).join(', ') : ''}`);
  };
  /** the frame's section shown as current (the rail on a computer, the bar at the foot on a phone) is `key` */
  g.railIs = (page, key) =>
    g.until(page, k => document.querySelector('.ns-tabs .ns-tab.on[data-tab^="inst:"]')?.dataset.tab === k, key, 8000);
  g.forget = page =>
    page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith('noema-inst:view:')) localStorage.removeItem(k);
    });
  g.end = () => {
    console.log(`\n${g.n - g.fails}/${g.n} passed`);
    process.exit(g.fails ? 1 : 0);
  };
  return g;
}

module.exports = { gate, wait };
