/* Gate of UI-2's foundation (docs/adr/054): the institutions area of the app, in a real browser, over noema-api in memory
   (tests/inst_harness.js: the demo school of src/composition/inst-fake.ts).
     1 · the flag off (the default): no tab, #/inst opens Today, build/inst.js is never loaded — no trace of the area;
     2 · the flag on, a teacher in two tenants, at 320 px: the spaces (docs/adr/073) — the switcher on the space's name,
         the space's sections as the frame's tabs (at most five on a phone, the rest under More, which shows the open
         one's name), the home, nothing scrolls sideways, axe finds no serious or critical violation (WCAG 2.2 AA), the
         switch shows the other tenant and is remembered after a reload; the same at desktop width;
     3 · signed out: the area says to sign in;
     4 · every section's tab and the switcher's words in en, el, ru, de, fr: translated (no key, not the English);
     5 · people by name (phase-2 review S3-30, R2-S3-15): the owner, the teacher (school and practice), the learner (school
         and practice), a learner with no name and the guardian walk every section (the frame's tabs) and its sub-tabs by keyboard,
         then the demo's deep screens — no screen shows a raw id, an i18n key or "A class", every move sets the title and
         focuses the heading, nothing scrolls sideways at 320 px; a newcomer with no membership joins with a code and
         their name, and lands in the institution.
   Usage: node tests/inst_shell.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look (deviceScaleFactor 1) */
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, routeInst, bootApp, wait, tenantOptions, pickTenant } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };

async function axe(page, what) {
  await wait(1200);   // the page's entry (a short fade) is over
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad) console.log(`     ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(x => x.target.join(' ')).join(' | ')} — ${v.help}`);
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const browser = await chromium.launch();

  console.log('— 1 · the flag off');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await routeInst(ctx, { fake, on: false });
    const page = await ctx.newPage();
    await bootApp(page, url);
    ok(!(await page.$('.ns-tab[data-tab^="inst"], #ns-space')), 'no tab, no switcher');
    await page.evaluate(() => { location.hash = '#/inst'; });
    await wait(800);
    ok(!(await page.$('noema-inst-area')), '#/inst draws no area');
    ok(await page.evaluate(() => !performance.getEntriesByType('resource').some(e => /\/build\/inst\.js/.test(e.name)) && !window.__noemaInstPiece), 'build/inst.js is never loaded');
    await ctx.close();
  }

  for (const vp of [{ label: '320 px', width: 320, height: 720 }, { label: 'desktop', width: 1280, height: 900 }]) {
    console.log(`— 2 · the flag on, a teacher in two tenants, ${vp.label}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher });
    const h1 = await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).then(e => e.textContent(), () => null);
    ok(!!h1, `the home shows a tenant (${h1})`);
    ok(!!(await page.waitForSelector('#ns-space', { timeout: 10000 }).catch(() => null)), "the space's name leads the top bar (the switcher)");
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, `the area's home, ${vp.label}`);
    await shot(page, `inst-home-${vp.width}`);
    // the space's sections are the frame's tabs: on a phone at most five places (four and More past five), on a desktop all
    await page.waitForSelector('.ns-tab[data-tab^="inst:"]', { timeout: 10000 }).catch(() => null);
    const frame = await page.evaluate(() => {
      const shown = el => !!el && getComputedStyle(el).display !== 'none';
      const tabs = [...document.querySelectorAll('.ns-tabs .ns-tab')];
      return {
        all: tabs.filter(t => t.dataset.tab?.startsWith('inst:')).length,
        shown: tabs.filter(shown).length,
        more: shown(document.querySelector('.ns-moretab')),
        own: !!document.querySelector('noema-inst-area .ia-title, noema-inst-area nav.ia-top, noema-inst-area .ia-tenant-pick'),
        current: document.querySelector('.ns-tab.on')?.dataset.tab ?? '',
      };
    });
    ok(frame.all >= 4 && !frame.own, `the sections are the frame's tabs and the area draws no bar of its own (${frame.all} sections)`);
    ok(frame.current === 'inst:today', `Today is the section shown (${frame.current})`);
    if (vp.width < 760) {
      ok(frame.shown <= 5, `a phone shows at most five places (${frame.shown})`);
      if (frame.more) {
        await page.click('.ns-moretab');
        const opened = await page.waitForSelector('.ns-pop.ns-fixpop a, .ns-pop.ns-fixpop button', { state: 'visible', timeout: 5000 }).then(() => true, () => false);
        ok(opened, 'More opens the other sections');
        ok(await noSideways(page), 'nothing scrolls sideways with More open');
        await shot(page, `inst-more-${vp.width}`);
        await page.keyboard.press('Escape');
        ok(await page.evaluate(() => !document.querySelector('.ns-pop.ns-fixpop')), 'Escape closes More');
        // a section under More, open: "More" shows its icon and name, marked, and still opens the list (ADR 073 §Phones)
        const over = await page.evaluate(() => {
          const t = document.querySelector('.ns-tabs .ns-tab.ns-over');
          return t ? { href: t.dataset.href, label: t.querySelector('.lb')?.textContent.trim() } : null;
        });
        if (over) {
          await page.evaluate(h => { location.hash = h; }, over.href);
          const shows = await page.waitForFunction(l => {
            const m = document.querySelector('.ns-moretab.on');
            return !!m && m.querySelector('.lb')?.textContent.trim() === l && (m.getAttribute('aria-label') || '').startsWith(l + ', ');
          }, over.label, { timeout: 10000 }).then(() => true, () => false);
          ok(shows, `a section under More, open (${over.label}): More shows its name, marked as current`);
          await shot(page, `inst-more-on-${vp.width}`);
          await page.evaluate(() => { location.hash = '#/inst'; });
          await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).catch(() => null);
        }
      }
    } else ok(frame.shown >= frame.all && !frame.more, 'a desktop shows every section on the rail, no More');
    const options = await tenantOptions(page);
    ok(options.length === 2 && options.filter(o => o.current).length === 1, `the switcher offers both tenants, the chosen one marked (${options.map(o => o.name).join(', ')})`);
    const other = options.find(o => o.name !== h1);
    if (other) {
      await pickTenant(page, other.name);
      other.t = other.name;
      const now = await page.waitForFunction(t => document.querySelector('noema-inst-home h1')?.textContent === t, other.t, { timeout: 10000 }).then(() => true, () => false);
      ok(now, `switching shows ${other.t}`);
      await page.reload();
      await page.waitForFunction(() => !!window.NoemaShell?.mounted, null, { timeout: 30000 });
      await page.evaluate(p => { NoemaCloud.token = () => Promise.resolve('fake:' + p); NoemaCloud.session = () => ({ user: { id: p } }); }, demo.people.teacher);
      await page.evaluate(() => { location.hash = '#/'; });
      await wait(200);
      await page.evaluate(() => { location.hash = '#/inst'; });
      const kept = await page.waitForFunction(t => document.querySelector('noema-inst-home h1')?.textContent === t, other.t, { timeout: 15000 }).then(() => true, () => false);
      ok(kept, 'the choice is remembered after a reload');
      await shot(page, `inst-switched-${vp.width}`);
    }
    await page.evaluate(() => { location.hash = '#/inst/nowhere'; });
    await page.waitForSelector('noema-inst-area .ia-empty', { timeout: 10000 }).catch(() => null);
    ok(/does not exist/.test(await page.textContent('main')), 'an address that is no screen says so');
    await axe(page, `the area's "no such page", ${vp.label}`);
    await ctx.close();
  }

  console.log('— 3 · signed out');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: null });
    await page.waitForSelector('noema-inst-area .ia-empty', { timeout: 10000 }).catch(() => null);
    ok(/Sign in/.test(await page.textContent('main')), 'the area asks to sign in');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, 'signed out, 320 px');
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher, lang });
    await page.waitForSelector('.ns-tab[data-tab^="inst:"]', { timeout: 20000 }).catch(() => null);
    const words = await page.evaluate(() => ({
      tab: document.querySelector('#ns-space')?.getAttribute('title') ?? '',
      nav: [...document.querySelectorAll('.ns-tab[data-tab^="inst:"] .lb')].map(a => a.textContent.trim()),
      navLabel: document.querySelector('.ns-tabs')?.getAttribute('aria-label') ?? '',
      tenant: document.querySelector('#ns-space small')?.textContent?.trim() ?? '',
      lang: document.documentElement.lang,
    }));
    const all = [words.tab, words.navLabel, words.tenant, ...words.nav];
    const keyLike = all.filter(w => !w || /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z]+)+$/.test(w));
    if (lang === 'en') Object.assign(english, words);
    // words the same in English and this language (French "Classes", "Messages") are translated all the same
    const SAME = { fr: ['Classes', 'Messages'], de: [], el: [], ru: [] };
    const same = lang === 'en' ? [] : all.filter((w, i) => w === [english.tab, english.navLabel, english.tenant, ...(english.nav || [])][i] && !SAME[lang].includes(w));
    ok(!keyLike.length && !same.length && words.nav.length > 0, `${lang}: the sections, the tabs' label and the switcher are translated (${all.join(' · ')})${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`);
    await ctx.close();
  }

  console.log('— 5 · people by name, the title and the focus, a newcomer (S3-30)');
  // every screen of every area per persona (R2-S3-15): the nav's entries and their sub-entries, reached by keyboard (the
  // link focused, Enter pressed), then the deep screens of the demo by address; on every move: no raw id, no i18n key, no
  // "A class" for a class whose title is known, a heading the title names, the focus on that heading (no tolerance), and
  // nothing scrolling sideways at 320 px
  const RAW = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-|\b(cl|tn|ct|as|cs|bk|sb|ge|tc)_[a-z0-9]{4,}/;
  const KEY = /\binst\.[a-z]+\.[a-zA-Z.]+/;
  const P = demo.people, S = demo.school.id, T = demo.practice.id, C = demo.classId, A = demo.assignmentId, K = demo.clientId;
  const L0 = P.learners[0], L5 = P.learners[5];
  const PERSONAS = [
    ['owner', P.owner, S, [`#/inst/class/${C}`, `#/inst/class/${C}/invite`, `#/inst/class/${C}/picture`, `#/inst/assign/c/${C}/${A}`, `#/inst/assign/c/${C}/${A}/work`, `#/inst/assign/c/${C}/${A}/work/${L0}`, `#/inst/grades/class/${C}`, `#/inst/grades/class/${C}/record`, `#/inst/grades/class/${C}/setup`, `#/inst/grades/class/${C}/lock`, `#/inst/grades/class/${C}/outcomes`, `#/inst/grades/class/${C}/learner/${L0}`]],
    ['teacher (school)', P.teacher, S, [`#/inst/class/${C}`, `#/inst/class/${C}/picture`, `#/inst/assign/c/${C}/${A}/work`, `#/inst/grades/class/${C}`]],
    ['teacher (practice)', P.teacher, T, [`#/inst/tutor/client/${K}`, `#/inst/tutor/client/${K}/ledger`, `#/inst/tutor/client/${K}/report`]],
    ['learner (school)', L0, S, [`#/inst/class/${C}`, `#/inst/assign/mine/${A}`, `#/inst/grades/class/${C}/learner/${L0}`]],
    ['learner (practice)', L0, T, ['#/inst/tutor/mine', `#/inst/tutor/lessons/${K}`]],
    ['learner with no name', L5, S, [`#/inst/class/${C}`, `#/inst/assign/mine/${A}`]],
    ['guardian', P.guardian, S, [`#/inst/grades/class/${C}/learner/${L0}`, '#/inst/tutor/mine']],
  ];
  const settled = page => page.waitForFunction(() => {
    const a = document.querySelector('noema-inst-area');
    return !!a && !a.querySelector('.ia-loading, .ia-spin') && !!a.querySelector('.ia-outlet h1, .ia-empty h1, h1');
  }, null, { timeout: 15000 }).catch(() => null);
  const look = page => page.evaluate(() => {
    const a = document.querySelector('noema-inst-area');
    const h1 = a?.querySelector('h1');
    return { text: a?.innerText || '', head: h1?.textContent?.trim() || '', focused: !!h1 && document.activeElement === h1, title: document.title };
  });
  let walked = 0;
  for (const [who, person, tenant, deep] of PERSONAS) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person, hash: '#/' });
    await page.evaluate(([k, t]) => localStorage.setItem(k, t), ['noema-inst:tenant:' + person, tenant]);
    await page.evaluate(() => { location.hash = '#/inst'; });
    await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).catch(() => null);
    const bad = { leak: [], key: [], aClass: [], untitled: [], unfocused: [], sideways: [] };
    const check = async (h) => {
      await settled(page);
      await wait(250);
      const v = await look(page);
      walked++;
      const leak = (v.text.match(RAW) || [])[0], key = (v.text.match(KEY) || [])[0];
      if (leak) bad.leak.push(`${h} → ${leak}`);
      if (key) bad.key.push(`${h} → ${key}`);
      if (/(^|\n)A class(\n|$)|· A class\b/.test(v.text)) bad.aClass.push(h);
      if (!v.head || !v.title.includes(v.head)) bad.untitled.push(h);
      if (!v.focused) bad.unfocused.push(h);
    };
    const seen = new Set();
    // the nav and its sub-entries, by keyboard
    const links = sel => page.$$eval(sel, as => [...new Set(as.map(a => a.getAttribute('href') ?? a.getAttribute('data-href')).filter(Boolean))]);
    await page.waitForSelector('.ns-tab[data-tab^="inst:"]', { timeout: 10000 }).catch(() => null);
    const TOP = '.ns-tabs .ns-tab[data-tab^="inst:"]';
    const tops = await links(TOP);
    const enter = async (sel, h) => {
      const a = await page.$(sel);
      // a link to the screen already shown moves nowhere (and the area's first screen keeps the focus where it was)
      if (!a || (await page.evaluate(() => location.hash)) === h) return false;
      await a.focus();
      await page.keyboard.press('Enter');
      await check(h);
      seen.add(h);
      return true;
    };
    for (const top of tops) {
      await enter(`${TOP}[data-href="${top}"]`, top);
      for (const h of (await links('noema-inst-area nav.ia-sub a')).filter(x => !seen.has(x))) {
        await enter(`noema-inst-area nav.ia-sub a[href="${h}"]`, h);
      }
    }
    for (const top of tops.filter(x => !seen.has(x))) await enter(`${TOP}[data-href="${top}"]`, top);
    // the deep screens of the demo, by address
    for (const h of deep) {
      await page.evaluate(x => { location.hash = x; }, h);
      await check(h);
      seen.add(h);
    }
    // the same screens at 320 px: nothing scrolls sideways
    await page.setViewportSize({ width: 320, height: 720 });
    for (const h of seen) {
      await page.evaluate(x => { location.hash = x; }, h);
      await settled(page);
      await wait(150);
      if (!(await noSideways(page))) bad.sideways.push(h);
    }
    const n = seen.size, say = xs => (xs.length ? ' — ' + xs.slice(0, 6).join(', ') : '');
    ok(!bad.leak.length, `${who}: no raw id on ${n} screens${say(bad.leak)}`);
    ok(!bad.key.length, `${who}: no i18n key${say(bad.key)}`);
    ok(!bad.aClass.length, `${who}: every class is named, never "A class"${say(bad.aClass)}`);
    ok(!bad.untitled.length, `${who}: every screen has a heading and the title names it${say(bad.untitled)}`);
    ok(!bad.unfocused.length, `${who}: after every move the focus is on the screen's heading${say(bad.unfocused)}`);
    ok(!bad.sideways.length, `${who}: nothing scrolls sideways at 320 px${say(bad.sideways)}`);
    await ctx.close();
  }
  console.log(`     (${walked} moves walked)`);
  {
    const inv = await fake.client(demo.people.owner).enrolCreateInvitation({ tenantId: demo.school.id, role: 'learner' }, { idempotencyKey: 'gate-newcomer' });
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.outsider });
    await page.waitForSelector('noema-inst-area .ia-join input[name="code"]', { timeout: 20000 });
    ok(true, 'a newcomer is asked for a code, not told they have no institution');
    await axe(page, 'a newcomer, 320 px');
    await page.fill('noema-inst-area .ia-join input[name="code"]', inv.code);
    await page.click('noema-inst-area .ia-join button');
    await page.waitForSelector('noema-inst-class-join input[name="displayName"]', { timeout: 15000 });
    await page.fill('noema-inst-class-join input[name="displayName"]', 'Nora Newcomer');
    await page.click('noema-inst-class-join button[type="submit"]');
    const home = await page.waitForSelector('noema-inst-home h1', { timeout: 15000 }).then(e => e.textContent(), () => '');
    ok(home === demo.school.name || /School|school|Σχολ/.test(home), `the newcomer lands in the institution (${home})`);
    const names = await fake.client(demo.people.owner).iamGetPeople({ tenantId: demo.school.id, personIds: [demo.people.outsider] });
    ok(names.items[0]?.displayName === 'Nora Newcomer', 'their name is the one they gave');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
