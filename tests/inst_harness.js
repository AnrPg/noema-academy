/* The institutions area in a real browser without a server (docs/adr/054, docs/handoff/ui2-screens.md §Tests): the app,
   served as the browser suites serve it (tests/serve.js), with
     · /config.js answered with the area switched on (institutions: true, apiUrl: the fake's address, German on too);
     · every call to that address answered by noema-api itself, in this Node process, with the memory adapters
       (src/composition/inst-fake.ts: the real operation bus and handlers, the demo school of seedDemoSchool);
     · the cloud session of a demo person (NoemaCloud.token / .session answer "fake:<person>", which the fake takes as them).
   A screen's browser test:
     const { instFake, openInst } = require('./inst_harness');
     const { fake, demo } = await instFake();
     const page = await openInst(ctx, url, { fake, person: demo.people.teacher, hash: '#/inst/class/' + demo.classId, lang: 'el' });
   Usage of the helpers only; the gate of the area is tests/inst_shell.js. */
const path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(pathToFileURL(path.join(ROOT, 'src', f)).href);
const wait = ms => new Promise(r => setTimeout(r, ms));

/** a fresh fake server with the demo school → { fake, demo, FAKE_API_URL } */
/** how far the fake's clock moves on with each request (the fake's FAKE_TICK_MS, read by instFake; round 2 S3-R2-16) */
let tickMs = 100;
async function instFake() {
  const m = await src('composition/inst-fake.ts');
  tickMs = m.FAKE_TICK_MS;
  const fake = m.fakeInstitutions();
  const demo = await m.seedDemoSchool(fake);
  return { fake, demo, FAKE_API_URL: m.FAKE_API_URL, DEMO: m.DEMO };
}

/** answers /config.js with the area on (or off) and every call to the fake's address with the fake API */
async function routeInst(ctx, { fake, on = true, apiUrl = 'https://api.inst.test' }) {
  await ctx.route(/\/config\.js(\?.*)?$/, async route => {
    const r = await route.fetch();
    const extra = on
      ? `\nwindow.NOEMA_CONFIG.institutions = true;\nwindow.NOEMA_CONFIG.apiUrl = ${JSON.stringify(apiUrl)};\nwindow.NOEMA_CONFIG.locales = Object.assign({}, window.NOEMA_CONFIG.locales, { de: 'on' });\n`
      : '';
    await route.fulfill({ response: r, body: (await r.text()) + extra, headers: { ...r.headers(), 'cache-control': 'no-store' } });
  });
  if (!fake) return;
  await ctx.route(
    url => url.href.startsWith(apiUrl + '/'),
    async route => {
      const q = route.request();
      if (q.method() === 'OPTIONS')
        return route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': 'authorization, content-type, idempotency-key, if-none-match, accept-language',
            'access-control-allow-methods': 'GET, POST',
          },
        });
      const headers = await q.allHeaders();
      const body = q.method() === 'GET' || q.method() === 'HEAD' ? undefined : (q.postDataBuffer() ?? undefined);
      // phase-4 review S3-28: the fake's clock moves on 100 ms with every request of the page (deterministic, as the ids
      // are), so a gate's calls fall in the minutes a person's would, never all in one rate-limit window
      fake.setNow(fake.now() + tickMs);
      const res = await fake.api.fetch(new Request(q.url(), { method: q.method(), headers, body }));
      const out = {};
      res.headers.forEach((v, k) => {
        out[k] = v;
      });
      // the page's origin differs from the API's: let it read the answer (the server's CORS needs an Origin it was told of)
      out['access-control-allow-origin'] = '*';
      out['access-control-expose-headers'] = 'etag, retry-after, x-correlation-id';
      await route.fulfill({ status: res.status, headers: out, body: Buffer.from(await res.arrayBuffer()) });
    },
  );
}

/** the app's frame past the first-time questions, in this language; the device's account id */
async function bootApp(page, url, { lang = 'en', character = 'robot' } = {}) {
  await page.goto(url);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('noema-test:newUI', '1');
  });
  await page.reload();
  await page.waitForFunction(() => !!window.Noema?.account && !!window.NoemaShell?.mounted, null, { timeout: 30000 });
  await page.evaluate(
    ([l, c]) => {
      const id = window.Noema.account.id;
      NoemaCore.storage.kv.set(`noema1:${id}:a:settings`, JSON.stringify({ lang: l, world: 'know', character: c, onboarded: Date.now() }));
    },
    [lang, character],
  );
  await page.reload();
  await page.waitForFunction(() => !!window.NoemaShell?.mounted, null, { timeout: 30000 });
  await wait(300);
}

/** signs the page in as a demo person (the fake reads "fake:<id>" as them); null signs out */
async function signInAs(page, person) {
  await page.evaluate(p => {
    const C = window.NoemaCloud;
    if (!C) return;
    C.token = () => Promise.resolve(p ? 'fake:' + p : null);
    C.session = () => (p ? { access_token: 'fake:' + p, user: { id: p } } : null);
  }, person);
}

/** a new page of ctx with the area on, the app booted, signed in as `person`, at `hash` → page */
async function openInst(ctx, url, { fake, person, hash = '#/inst', lang = 'en', on = true }) {
  await routeInst(ctx, { fake, on });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('  [pageerror] ' + e.message));
  await bootApp(page, url, { lang });
  await signInAs(page, person);
  await page.evaluate(h => {
    location.hash = h;
  }, hash);
  if (on) await page.waitForSelector('noema-inst-area', { timeout: 20000 }).catch(() => null);
  return page;
}

/** the institutions the frame's switcher offers (the space's name at the start of the top bar, docs/adr/073) →
    [{ name, current }]; [] while the person has no space */
async function tenantOptions(page) {
  const btn = await page.waitForSelector('#ns-space', { timeout: 20000 }).catch(() => null);
  if (!btn) return [];
  await btn.click();
  await page.waitForSelector('.ns-pop.ns-fixpop', { timeout: 5000 }).catch(() => null);
  const out = await page.$$eval('.ns-pop.ns-fixpop button[role="menuitem"]', bs =>
    bs
      .filter(b => b.querySelector('.mt small'))
      .map(b => ({ name: (b.querySelector('.mt')?.firstChild?.textContent ?? '').trim(), current: b.classList.contains('on') })),
  );
  await page.keyboard.press('Escape');
  return out;
}

/** chooses an institution by its name in the frame's switcher (opens it, presses the name) */
async function pickTenant(page, name) {
  await page.waitForSelector('#ns-space', { timeout: 20000 });
  await page.click('#ns-space');
  await page.waitForSelector('.ns-pop.ns-fixpop', { timeout: 5000 });
  for (const b of await page.$$('.ns-pop.ns-fixpop button[role="menuitem"]')) {
    const n = await b.evaluate(x => (x.querySelector('.mt')?.firstChild?.textContent ?? '').trim());
    if (n === name) {
      await b.click();
      return true;
    }
  }
  return false;
}

/* ── phase-4 review S3-10: what every gate checks besides "drawn" ─────────────────────────────────────────────────── */

let regP = null;
/** the frame's section a screen's address belongs to, for a kind of space ('work', 'tutor', 'school', 'family') → 'inst:<key>' */
async function sectionFor(hash, kind = 'work') {
  regP ??= Promise.all([src('composition/inst-screens.ts'), src('ui/screens/inst/spaces.ts')]);
  const [screens, spaces] = await regP;
  const reg = screens.instScreens();
  const m = reg.match(hash);
  return 'inst:' + spaces.sectionOf(reg, kind, m?.screen).key;
}

/** the kind of space a person has in a tenant ('work', 'tutor', 'school', 'family'), as the area works it out */
async function spaceKind(fake, person, tenantId) {
  const spaces = await src('ui/screens/inst/spaces.ts');
  const m = (await fake.client(person).iamListMyMemberships({})).memberships.find(x => x.tenantId === tenantId);
  return m ? spaces.spaceKindOf({ roles: m.roles, kind: m.tenantKind ?? null }) : null;
}
/** the section a person's screen must light: 'inst:<key>' */
async function sectionOf(fake, person, tenantId, hash) {
  return sectionFor(hash, (await spaceKind(fake, person, tenantId)) ?? 'work');
}

/** the frame's lit section ('inst:<key>'; 'more' when it sits in the phone's ⋮ tab), or null */
const sectionOn = page =>
  page.evaluate(() => {
    const on = document.querySelector('.ns-tabs .ns-tab.on[data-tab]');
    if (on) return on.getAttribute('data-tab');
    return document.querySelector('.ns-tabs .ns-moretab.on') ? 'more' : null;
  });

/**
 * What a screen must not show (S3-10, S3-11, S3-13): a select whose chosen words are wider than its box, a word broken
 * across two lines in a heading, a header cell, a label or a button although it fits the box whole, a control whose words
 * are cut off; and, when `section` is given, another section lit in the frame (S3-01). → [] or the problems in words
 * Also (S3-R2-08): a word wider than its box, a text box too narrow for a few characters or cutting its short value, and
 * a section name of the frame cut off.
 */
async function probe(page, { section, scope = 'noema-inst-area .ia-outlet' } = {}) {
  const out = await page.evaluate(sc => {
    const bad = [];
    const root = document.querySelector(sc) || document.body;
    const seen = el => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && !el.closest('[hidden], .ia-vh');
    };
    const ctx = document.createElement('canvas').getContext('2d');
    const name = el =>
      el.id
        ? '#' + el.id
        : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '');
    for (const s of root.querySelectorAll('select')) {
      if (!seen(s) || s.multiple || s.size > 1) continue;
      const st = getComputedStyle(s);
      ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      const text = s.options[s.selectedIndex]?.text ?? '';
      const room = s.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - 18;
      if (ctx.measureText(text).width > room + 1) bad.push(`select ${name(s)} cut: “${text}” in ${Math.round(s.clientWidth)} px`);
    }
    const words = 'h1, h2, h3, th, legend, label, button, a.ia-btn, .ia-pill, .ns-tab .lb, .gr-tile-head > span, dt';
    for (const el of root.querySelectorAll(words)) {
      if (!seen(el)) continue;
      const framed = !!el.closest('.ns-tabs, .ns-fab, .ns-railme'); // the frame's own names: checked below
      const box = el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight);
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        // words only for screen readers (.ia-vh, or clipped to 1 px) are not on screen
        if (n.parentElement.closest('.ia-vh') || n.parentElement.getBoundingClientRect().width <= 1) continue;
        const re = /\S{3,}/g;
        let m;
        while ((m = re.exec(n.data))) {
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          const rects = [...r.getClientRects()].filter(x => x.width > 0);
          const tops = new Set(rects.map(x => Math.round(x.top)));
          if (tops.size > 1) {
            const st = getComputedStyle(n.parentElement);
            ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
            if (ctx.measureText(m[0]).width <= box) bad.push(`“${m[0]}” broken in ${name(el)} (${Math.round(box)} px)`);
          }
          // a word wider than its box is broken or overflows whatever the box does (S3-R2-08: the collapsed column, the
          // section names cut in the rail): its box must give it room
          if (!framed && m[0].length >= 4 && box > 0) {
            const st = getComputedStyle(n.parentElement);
            ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
            if (ctx.measureText(m[0]).width > box + 2) bad.push(`“${m[0]}” too long for ${name(el)} (${Math.round(box)} px)`);
          }
        }
      }
    }
    // a text box too narrow to show a few characters, or one that cuts a short value it holds (S3-R2-08, S3-R2-01)
    const typed = 'input:not([type]), input[type=text], input[type=search], input[type=email], input[type=url], input[type=tel], ' +
      'input[type=number], input[type=date], input[type=time], input[type=datetime-local], textarea';
    for (const el of root.querySelectorAll(typed)) {
      if (!seen(el)) continue;
      const st = getComputedStyle(el);
      ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      const room = el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
      const ch = ctx.measureText('0').width;
      const dated = /^(date|time|datetime-local)$/.test(el.type);
      // a number (a weight, a mark) needs room for three digits; a text box for five characters
      const need = dated ? ctx.measureText(el.type === 'time' ? '00:00' : '00/00/0000').width : (el.type === 'number' ? 3 : 5) * ch;
      if (room + 1 < need) bad.push(`${name(el)} too narrow (${Math.round(room)} px)`);
      else if (!dated && el.tagName === 'INPUT' && el.value && el.value.length <= 24 && ctx.measureText(el.value).width > room + 1)
        bad.push(`${name(el)} cuts “${el.value}” (${Math.round(room)} px)`);
    }
    for (const el of root.querySelectorAll(
      'button, a.ia-btn, .ia-pill, select, input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=file])',
    )) {
      if (!seen(el)) continue;
      const st = getComputedStyle(el);
      if (el.tagName !== 'SELECT' && el.tagName !== 'INPUT' && /hidden|clip/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1)
        bad.push(`${name(el)} cut off (${el.scrollWidth} > ${el.clientWidth} px)`);
      let scroller = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement)
        if (/auto|scroll/.test(getComputedStyle(a).overflowX)) {
          scroller = true;
          break;
        }
      if (!scroller && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
        bad.push(`${name(el)} past the screen's edge`);
    }
    // the frame's section names (S3-R2-02): whole on a computer, never cut to an ellipsis or a clamped line
    // (on a phone the foot bar's short names may end in "…": the section's whole name is in the page's heading)
    for (const lb of document.documentElement.clientWidth >= 760 ? document.querySelectorAll('.ns-tabs .ns-tab .lb') : []) {
      if (!seen(lb)) continue;
      if (lb.scrollHeight > lb.clientHeight + 1 || lb.scrollWidth > lb.clientWidth + 1)
        bad.push(`section name “${(lb.querySelector(".lb-full") ?? lb).textContent.trim()}” cut in the frame`);
    }
    return bad;
  }, scope);
  if (section) {
    const on = await sectionOn(page);
    // a screen reached by address whose section the person's space leaves out (nothing there to open): no section is lit
    const has = await page.evaluate(
      k => !!document.querySelector(`.ns-tabs [data-tab="${k}"]`) || !!document.querySelector('.ns-tabs .ns-moretab'),
      section,
    );
    if (!has) {
      if (on && on !== 'more') out.push(`section ${on} lit, though ${section} is not in the frame`);
    } else if (on !== section && !(on === 'more' && (await page.viewportSize()).width < 760)) out.push(`section ${on} lit, not ${section}`);
  }
  return [...new Set(out)];
}

/**
 * The gates' "fits" (S3-10): nothing scrolls the page sideways, nothing of the screen is cut or broken (probe), and the
 * frame lights the section the open screen belongs to (from the registry, for the area's kind of space). Logs what is
 * wrong. → true when all is well
 */
async function fits(page) {
  const doc = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  const at = await page.evaluate(() => ({ hash: location.hash, kind: document.querySelector('noema-inst-area')?.dataset.space ?? '' }));
  const section = at.kind && at.hash.startsWith('#/inst') ? await sectionFor(at.hash.split('?')[0], at.kind) : undefined;
  const bad = await probe(page, section ? { section } : {});
  if (!doc) bad.unshift('the page scrolls sideways');
  if (bad.length) console.log('     ' + at.hash + ': ' + bad.join('; '));
  return !bad.length;
}

/**
 * The page at rest for the owner's screenshots (S3-10): its animations ended, the frame's view faded in, and no
 * leftover message of an earlier action (toasts and the area's flash are hidden while the picture is taken).
 */
async function settle(page) {
  await page
    .evaluate(() =>
      Promise.race([Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))), new Promise(r => setTimeout(r, 3000))]),
    )
    .catch(() => null);
  await page
    .waitForFunction(() => [...document.querySelectorAll('.ns-view')].every(v => getComputedStyle(v).opacity === '1'), null, {
      timeout: 3000,
    })
    .catch(() => null);
}
async function shot(page, file, opts = {}) {
  await settle(page);
  const style = await page.addStyleTag({ content: '.toasts, .toast, .ia-area .ia-flash { visibility: hidden !important; }' });
  await wait(150);
  await page.screenshot({ path: file, fullPage: true, ...opts });
  await style.evaluate(s => s.remove());
}

/**
 * One keyboard path (S3-10): Tab reaches a control of the screen, every stop is visible; Enter on `opener` opens
 * `overlay` with the focus inside, Escape closes it and gives the focus back. → [] or the problems in words
 */
async function keyboardPath(page, { opener, overlay, tabs = 20, focusIn = true }) {
  const bad = [];
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  });
  await page.evaluate(() => {
    const h = document.querySelector('noema-inst-area .ia-outlet h1');
    if (!h) return;
    if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
    h.focus();
  });
  let inScreen = false;
  for (let i = 0; i < tabs; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return null;
      const r = a.getBoundingClientRect();
      return {
        inScreen: !!a.closest('noema-inst-area .ia-outlet'),
        seen: r.width > 0 && r.height > 0,
        what: a.tagName + (a.className ? '.' + String(a.className).split(' ')[0] : ''),
      };
    });
    if (!at) continue;
    if (!at.seen) bad.push(`Tab stops on an unseen ${at.what}`);
    if (at.inScreen) inScreen = true;
  }
  if (!inScreen) bad.push(`Tab never reaches the screen's controls in ${tabs} presses`);
  if (opener) {
    const o = await page.$(opener);
    if (!o) return [...bad, `no ${opener} to open`];
    await o.focus();
    await page.keyboard.press('Enter');
    const opened = await page
      .waitForFunction(
        sel => {
          const x = document.querySelector(sel);
          return !!x && !x.hidden && x.getBoundingClientRect().height > 0;
        },
        overlay,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
    if (!opened) return [...bad, `Enter on ${opener} opens no ${overlay}`];
    if (focusIn && !(await page.evaluate(sel => !!document.querySelector(sel)?.contains(document.activeElement), overlay)))
      bad.push(`the focus is not inside ${overlay} once it opens`);
    await page.keyboard.press('Escape');
    const closed = await page
      .waitForFunction(
        sel => {
          const x = document.querySelector(sel);
          return !x || x.hidden || x.getBoundingClientRect().height === 0;
        },
        overlay,
        { timeout: 5000 },
      )
      .then(
        () => true,
        () => false,
      );
    if (!closed) bad.push(`Escape does not close ${overlay}`);
    else if (!(await page.evaluate(sel => document.activeElement === document.querySelector(sel), opener)))
      bad.push(`the focus does not come back to ${opener}`);
  }
  return bad;
}

/** keyboardPath on the screen shown: its first ⋮ (or a tip, else Tab alone) is the opener (phase-4 review S3-10) */
async function keyboardHere(page) {
  const pick = await page.evaluate(() => {
    const seen = e => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const ws = [...document.querySelectorAll('noema-inst-area .ia-outlet .ia-menu-w')].filter(
      w => w.querySelector(':scope > button') && seen(w.querySelector(':scope > button')),
    );
    if (ws[0]) {
      ws[0].setAttribute('data-kb', '1');
      return { opener: '[data-kb="1"] > button', overlay: '[data-kb="1"] .ia-menu-list' };
    }
    const ts = [...document.querySelectorAll('noema-inst-area .ia-outlet .ia-tipw')].filter(
      w => w.querySelector('.ia-tip') && seen(w.querySelector('.ia-tip')),
    );
    if (ts[0]) {
      ts[0].setAttribute('data-kb', '1');
      return { opener: '[data-kb="1"] .ia-tip', overlay: '[data-kb="1"] .ia-tipbox', focusIn: false };
    }
    return {};
  });
  const bad = await keyboardPath(page, pick);
  await page.evaluate(() => document.querySelectorAll('[data-kb]').forEach(e => e.removeAttribute('data-kb')));
  return bad;
}

module.exports = {
  keyboardHere,
  instFake,
  routeInst,
  bootApp,
  signInAs,
  openInst,
  wait,
  tenantOptions,
  pickTenant,
  sectionFor,
  sectionOf,
  spaceKind,
  sectionOn,
  probe,
  fits,
  settle,
  shot,
  keyboardPath,
};
