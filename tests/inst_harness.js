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
async function instFake() {
  const m = await src('composition/inst-fake.ts');
  const fake = m.fakeInstitutions();
  const demo = await m.seedDemoSchool(fake);
  return { fake, demo, FAKE_API_URL: m.FAKE_API_URL, DEMO: m.DEMO };
}

/** answers /config.js with the area on (or off) and every call to the fake's address with the fake API */
async function routeInst(ctx, { fake, on = true, apiUrl = 'https://api.inst.test' }) {
  await ctx.route(/\/config\.js(\?.*)?$/, async route => {
    const r = await route.fetch();
    const extra = on ? `\nwindow.NOEMA_CONFIG.institutions = true;\nwindow.NOEMA_CONFIG.apiUrl = ${JSON.stringify(apiUrl)};\nwindow.NOEMA_CONFIG.locales = Object.assign({}, window.NOEMA_CONFIG.locales, { de: 'on' });\n` : '';
    await route.fulfill({ response: r, body: (await r.text()) + extra, headers: { ...r.headers(), 'cache-control': 'no-store' } });
  });
  if (!fake) return;
  await ctx.route(url => url.href.startsWith(apiUrl + '/'), async route => {
    const q = route.request();
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key, if-none-match, accept-language', 'access-control-allow-methods': 'GET, POST' } });
    const headers = await q.allHeaders();
    const body = q.method() === 'GET' || q.method() === 'HEAD' ? undefined : q.postDataBuffer() ?? undefined;
    const res = await fake.api.fetch(new Request(q.url(), { method: q.method(), headers, body }));
    const out = {};
    res.headers.forEach((v, k) => { out[k] = v; });
    // the page's origin differs from the API's: let it read the answer (the server's CORS needs an Origin it was told of)
    out['access-control-allow-origin'] = '*';
    out['access-control-expose-headers'] = 'etag, retry-after, x-correlation-id';
    await route.fulfill({ status: res.status, headers: out, body: Buffer.from(await res.arrayBuffer()) });
  });
}

/** the app's frame past the first-time questions, in this language; the device's account id */
async function bootApp(page, url, { lang = 'en', character = 'robot' } = {}) {
  await page.goto(url);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); });
  await page.reload();
  await page.waitForFunction(() => !!window.Noema?.account && !!window.NoemaShell?.mounted, null, { timeout: 30000 });
  await page.evaluate(([l, c]) => {
    const id = window.Noema.account.id;
    NoemaCore.storage.kv.set(`noema1:${id}:a:settings`, JSON.stringify({ lang: l, world: 'know', character: c, onboarded: Date.now() }));
  }, [lang, character]);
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
  await page.evaluate(h => { location.hash = h; }, hash);
  if (on) await page.waitForSelector('noema-inst-area', { timeout: 20000 }).catch(() => null);
  return page;
}

/** the tenants the title's switcher offers (its ⋮ menu) → [{ name, current }]; [] with one tenant */
async function tenantOptions(page) {
  return page.$$eval('noema-inst-area .ia-tenant-pick .ia-tenant-opt', os => os.map(o => ({ name: o.textContent.trim(), current: o.getAttribute('aria-current') === 'true' })));
}

/** chooses a tenant by its name in the title's switcher (opens the ⋮ menu, presses the name) */
async function pickTenant(page, name) {
  await page.waitForSelector('noema-inst-area .ia-tenant-pick > button', { timeout: 20000 });
  await page.click('noema-inst-area .ia-tenant-pick > button');
  const opts = await page.$$('noema-inst-area .ia-tenant-pick .ia-tenant-opt');
  for (const o of opts) if ((await o.textContent()).trim() === name) { await o.click(); return true; }
  return false;
}

module.exports = { instFake, routeInst, bootApp, signInAs, openInst, wait, tenantOptions, pickTenant };
