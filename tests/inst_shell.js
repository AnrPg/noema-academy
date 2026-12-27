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
const path = require('path'),
  fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, routeInst, bootApp, wait, tenantOptions, pickTenant } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0,
  n = 0;
const ok = (c, m) => {
  n++;
  console.log((c ? '  ✅ ' : '  ❌ ') + m);
  if (!c) fails++;
};

async function axe(page, what) {
  await wait(1200); // the page's entry (a short fade) is over
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad)
    console.log(
      `     ${v.id} (${v.impact}): ${v.nodes
        .slice(0, 3)
        .map(x => x.target.join(' '))
        .join(' | ')} — ${v.help}`,
    );
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
// phase-4 review S3-10: the page and every control of the screen fit, and the open section is lit (tests/inst_harness.js fits)
const noSideways = page => require('./inst_harness').fits(page);
const shot = async (page, name) => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await require('./inst_harness').shot(page, path.join(SHOTS, name + '.png'));
  }
};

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
    await page.evaluate(() => {
      location.hash = '#/inst';
    });
    await wait(800);
    ok(!(await page.$('noema-inst-area')), '#/inst draws no area');
    ok(
      await page.evaluate(
        () => !performance.getEntriesByType('resource').some(e => /\/build\/inst\.js/.test(e.name)) && !window.__noemaInstPiece,
      ),
      'build/inst.js is never loaded',
    );
    await ctx.close();
  }

  for (const vp of [
    { label: '320 px', width: 320, height: 720 },
    { label: 'desktop', width: 1280, height: 900 },
  ]) {
    console.log(`— 2 · the flag on, a teacher in two tenants, ${vp.label}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher });
    const h1 = await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).then(
      e => e.textContent(),
      () => null,
    );
    ok(!!h1, `the home shows a tenant (${h1})`);
    ok(
      !!(await page.waitForSelector('#ns-space', { timeout: 10000 }).catch(() => null)),
      "the space's name leads the top bar (the switcher)",
    );
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, `the area's home, ${vp.label}`);
    await shot(page, `inst-home-${vp.width}`);
    // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
    {
      const kb = await require('./inst_harness').keyboardHere(page);
      ok(!kb.length, `the area’s home, ${vp.label}: by keyboard, Tab, Enter, Escape` + (kb.length ? ' — ' + kb.join('; ') : ''));
    }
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
        const opened = await page
          .waitForSelector('.ns-pop.ns-fixpop a, .ns-pop.ns-fixpop button', { state: 'visible', timeout: 5000 })
          .then(
            () => true,
            () => false,
          );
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
          await page.evaluate(h => {
            location.hash = h;
          }, over.href);
          const shows = await page
            .waitForFunction(
              l => {
                const m = document.querySelector('.ns-moretab.on');
                return !!m && m.querySelector('.lb')?.textContent.trim() === l && (m.getAttribute('aria-label') || '').startsWith(l + ', ');
              },
              over.label,
              { timeout: 10000 },
            )
            .then(
              () => true,
              () => false,
            );
          ok(shows, `a section under More, open (${over.label}): More shows its name, marked as current`);
          await shot(page, `inst-more-on-${vp.width}`);
          await page.evaluate(() => {
            location.hash = '#/inst';
          });
          await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).catch(() => null);
        }
      }
    } else ok(frame.shown >= frame.all && !frame.more, 'a desktop shows every section on the rail, no More');
    const options = await tenantOptions(page);
    ok(
      options.length === 2 && options.filter(o => o.current).length === 1,
      `the switcher offers both tenants, the chosen one marked (${options.map(o => o.name).join(', ')})`,
    );
    const other = options.find(o => o.name !== h1);
    if (other) {
      await pickTenant(page, other.name);
      other.t = other.name;
      const now = await page
        .waitForFunction(t => document.querySelector('noema-inst-home h1')?.textContent === t, other.t, { timeout: 10000 })
        .then(
          () => true,
          () => false,
        );
      ok(now, `switching shows ${other.t}`);
      await page.reload();
      await page.waitForFunction(() => !!window.NoemaShell?.mounted, null, { timeout: 30000 });
      await page.evaluate(p => {
        NoemaCloud.token = () => Promise.resolve('fake:' + p);
        NoemaCloud.session = () => ({ user: { id: p } });
      }, demo.people.teacher);
      await page.evaluate(() => {
        location.hash = '#/';
      });
      await wait(200);
      await page.evaluate(() => {
        location.hash = '#/inst';
      });
      const kept = await page
        .waitForFunction(t => document.querySelector('noema-inst-home h1')?.textContent === t, other.t, { timeout: 15000 })
        .then(
          () => true,
          () => false,
        );
      ok(kept, 'the choice is remembered after a reload');
      await shot(page, `inst-switched-${vp.width}`);
    }
    await page.evaluate(() => {
      location.hash = '#/inst/nowhere';
    });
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
    // words the same in English and this language (French "Classes", "Messages", French and German "Organisation") are translated all the same
    const SAME = { fr: ['Classes', 'Messages', 'Organisation'], de: ['Organisation'], el: [], ru: [] };
    const same =
      lang === 'en'
        ? []
        : all.filter((w, i) => w === [english.tab, english.navLabel, english.tenant, ...(english.nav || [])][i] && !SAME[lang].includes(w));
    ok(
      !keyLike.length && !same.length && words.nav.length > 0,
      `${lang}: the sections, the tabs' label and the switcher are translated (${all.join(' · ')})${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
    );
    await ctx.close();
  }

  console.log('— 4a · every section name is whole in the rail, in five languages and on a short screen (round 2 S3-R2-02)');
  for (const lang of ['en', 'el', 'ru', 'de', 'fr'])
    for (const [person, height] of [
      ['teacher', 900],
      ['owner', 900],
      ['owner', 600],
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height }, deviceScaleFactor: 1 });
      const page = await openInst(ctx, url, { fake, person: demo.people[person], lang });
      await page.waitForSelector('.ns-tab[data-tab^="inst:"]', { timeout: 20000 }).catch(() => null);
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll('.ns-tabs .ns-tab .lb')]
          .filter(l => l.getBoundingClientRect().width > 0 && (l.scrollWidth > l.clientWidth + 1 || l.scrollHeight > l.clientHeight + 1))
          .map(l => (l.querySelector('.lb-full') ?? l).textContent.trim()),
      );
      ok(
        !cut.length,
        `${lang}, ${person}, 1280×${height}: no section name cut in the rail${cut.length ? ' — cut: ' + cut.join(', ') : ''}`,
      );
      await ctx.close();
    }

  console.log('— 4b · the rail’s ⚑ covers no section on a short computer screen (phase-4 review S3-06)');
  for (const height of [800, 720, 660]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.owner });
    await page.waitForSelector('.ns-tab[data-tab^="inst:"]', { timeout: 20000 }).catch(() => null);
    await page.waitForSelector('#ns-report', { timeout: 10000 }).catch(() => null);
    const hit = await page.evaluate(() => {
      const f = document.querySelector('#ns-report');
      if (!f) return ['no ⚑'];
      const fr = f.getBoundingClientRect();
      const tabs = [...document.querySelectorAll('.ns-tab')].filter(t => {
        const r = t.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(t).visibility !== 'hidden';
      });
      // a tab is covered where the flag lies over it, or where the flag takes the clicks at its middle
      return tabs
        .filter(t => {
          const r = t.getBoundingClientRect();
          const over = r.left < fr.right && r.right > fr.left && r.top < fr.bottom && r.bottom > fr.top;
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return over || (top && f.contains(top));
        })
        .map(t => t.textContent.trim().replace(/\s+/g, ' '));
    });
    ok(!hit.length, `1280×${height}: ⚑ covers no section` + (hit.length ? ' — ' + hit.join(', ') : ''));
    await ctx.close();
  }

  console.log('— 5 · people by name, the title and the focus, a newcomer (S3-30)');
  // every screen of every area per persona (R2-S3-15): the nav's entries and their sub-entries, reached by keyboard (the
  // link focused, Enter pressed), then the deep screens of the demo by address; on every move: no raw id, no i18n key, no
  // "A class" for a class whose title is known, a heading the title names, the focus on that heading (no tolerance), and
  // nothing scrolling sideways at 320 px
  const RAW = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-|\b(cl|tn|ct|as|cs|bk|sb|ge|tc)_[a-z0-9]{4,}/;
  const KEY = /\binst\.[a-z]+\.[a-zA-Z.]+/;
  const P = demo.people,
    S = demo.school.id,
    T = demo.practice.id,
    C = demo.classId,
    A = demo.assignmentId,
    K = demo.clientId;
  const L0 = P.learners[0],
    L5 = P.learners[5];
  const PERSONAS = [
    [
      'owner',
      P.owner,
      S,
      [
        `#/inst/class/${C}`,
        `#/inst/class/${C}/invite`,
        `#/inst/class/${C}/picture`,
        `#/inst/assign/c/${C}/${A}`,
        `#/inst/assign/c/${C}/${A}/work`,
        `#/inst/assign/c/${C}/${A}/work/${L0}`,
        `#/inst/grades/class/${C}`,
        `#/inst/grades/class/${C}/record`,
        `#/inst/grades/class/${C}/setup`,
        `#/inst/grades/class/${C}/lock`,
        `#/inst/grades/class/${C}/outcomes`,
        `#/inst/grades/class/${C}/learner/${L0}`,
      ],
    ],
    [
      'teacher (school)',
      P.teacher,
      S,
      [`#/inst/class/${C}`, `#/inst/class/${C}/picture`, `#/inst/assign/c/${C}/${A}/work`, `#/inst/grades/class/${C}`],
    ],
    [
      'teacher (practice)',
      P.teacher,
      T,
      [`#/inst/tutor/client/${K}`, `#/inst/tutor/client/${K}/ledger`, `#/inst/tutor/client/${K}/report`],
    ],
    ['learner (school)', L0, S, [`#/inst/class/${C}`, `#/inst/assign/mine/${A}`, `#/inst/grades/class/${C}/learner/${L0}`]],
    ['learner (practice)', L0, T, ['#/inst/tutor/mine', `#/inst/tutor/lessons/${K}`]],
    ['learner with no name', L5, S, [`#/inst/class/${C}`, `#/inst/assign/mine/${A}`]],
    ['guardian', P.guardian, S, [`#/inst/grades/class/${C}/learner/${L0}`, '#/inst/tutor/mine']],
  ];
  const settled = page =>
    page
      .waitForFunction(
        () => {
          const a = document.querySelector('noema-inst-area');
          return !!a && !a.querySelector('.ia-loading, .ia-spin') && !!a.querySelector('.ia-outlet h1, .ia-empty h1, h1');
        },
        null,
        { timeout: 15000 },
      )
      .catch(() => null);
  const look = page =>
    page.evaluate(() => {
      const a = document.querySelector('noema-inst-area');
      const h1 = a?.querySelector('h1');
      return {
        text: a?.innerText || '',
        head: h1?.textContent?.trim() || '',
        focused: !!h1 && document.activeElement === h1,
        title: document.title,
      };
    });
  let walked = 0;
  for (const [who, person, tenant, deep] of PERSONAS) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person, hash: '#/' });
    await page.evaluate(([k, t]) => localStorage.setItem(k, t), ['noema-inst:tenant:' + person, tenant]);
    await page.evaluate(() => {
      location.hash = '#/inst';
    });
    await page.waitForSelector('noema-inst-home h1', { timeout: 20000 }).catch(() => null);
    const bad = { leak: [], key: [], aClass: [], untitled: [], unfocused: [], sideways: [] };
    const check = async h => {
      await settled(page);
      await wait(250);
      const v = await look(page);
      walked++;
      const leak = (v.text.match(RAW) || [])[0],
        key = (v.text.match(KEY) || [])[0];
      if (leak) bad.leak.push(`${h} → ${leak}`);
      if (key) bad.key.push(`${h} → ${key}`);
      if (/(^|\n)A class(\n|$)|· A class\b/.test(v.text)) bad.aClass.push(h);
      if (!v.head || !v.title.includes(v.head)) bad.untitled.push(h);
      if (!v.focused) bad.unfocused.push(h);
    };
    const seen = new Set();
    // the nav and its sub-entries, by keyboard
    const links = sel =>
      page.$$eval(sel, as => [...new Set(as.map(a => a.getAttribute('href') ?? a.getAttribute('data-href')).filter(Boolean))]);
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
      await page.evaluate(x => {
        location.hash = x;
      }, h);
      await check(h);
      seen.add(h);
    }
    // the same screens at 320 px: nothing scrolls sideways
    await page.setViewportSize({ width: 320, height: 720 });
    for (const h of seen) {
      await page.evaluate(x => {
        location.hash = x;
      }, h);
      await settled(page);
      await wait(150);
      if (!(await noSideways(page))) bad.sideways.push(h);
    }
    const n = seen.size,
      say = xs => (xs.length ? ' — ' + xs.slice(0, 6).join(', ') : '');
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
    const inv = await fake
      .client(demo.people.owner)
      .enrolCreateInvitation({ tenantId: demo.school.id, role: 'learner' }, { idempotencyKey: 'gate-newcomer' });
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
    const home = await page.waitForSelector('noema-inst-home h1', { timeout: 15000 }).then(
      e => e.textContent(),
      () => '',
    );
    ok(home === demo.school.name || /School|school|Σχολ/.test(home), `the newcomer lands in the institution (${home})`);
    const names = await fake.client(demo.people.owner).iamGetPeople({ tenantId: demo.school.id, personIds: [demo.people.outsider] });
    ok(names.items[0]?.displayName === 'Nora Newcomer', 'their name is the one they gave');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await ctx.close();
  }

  console.log(
    '— 6 · phase-3 review round 3: the top bar, sub-tabs, states, focus and the tutor at 320/375 px (S3R3-03, -05, -08, -13, -15, -17); round 4: the foot bar and the sub-tabs in five languages at 320 px (R4-13)',
  );
  {
    const P = demo.people;
    // the space's name whole in the top bar, no empty bookmarks button, the Teaching sub-tabs in one row, nothing sideways
    const bar = page =>
      page.evaluate(() => {
        const b = document.querySelector('#ns-space b');
        const lis = [...document.querySelectorAll('noema-inst-area nav.ia-sub li')].map(l => Math.round(l.getBoundingClientRect().top));
        const bms = document.querySelector('#ns-bms');
        return {
          name: b?.textContent.trim() ?? '',
          whole: !!b && b.getBoundingClientRect().width > 0 && b.scrollWidth <= b.clientWidth + 1,
          emptyBms: !!bms && !bms.querySelector('svg :is(path, circle, rect, line, polyline, polygon)'),
          rows: new Set(lis).size,
          subNames: [...document.querySelectorAll('noema-inst-area nav.ia-sub a')].map(a => a.textContent.replace(/\s+/g, ' ').trim()),
          sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        };
      });
    for (const w of [320, 375, 1280]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 720 }, deviceScaleFactor: 1 });
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/' });
      await page.evaluate(([k, t]) => localStorage.setItem(k, t), ['noema-inst:tenant:' + P.teacher, demo.school.id]);
      await page.evaluate(() => {
        location.hash = '#/inst/teaching';
      });
      await page.waitForSelector('noema-inst-teach-home .lp-tile', { timeout: 20000 }).catch(() => null);
      await wait(400);
      const t = await bar(page);
      ok(t.name === demo.school.name && t.whole, `${w} px: the space's name is whole in the top bar (${t.name})`);
      ok(!t.emptyBms, `${w} px: no empty bookmarks button in the top bar`);
      ok(
        t.rows === 1 && t.subNames.length === 4 && /Lesson plans/.test(t.subNames[1]) && /Pedagogy catalogue/.test(t.subNames[2]),
        `${w} px: the Teaching sub-tabs in one row, the full names their names (${t.subNames.join(' · ')})`,
      );
      ok(!t.sideways, `${w} px: the Teaching page scrolls nothing sideways`);
      await shot(page, `r3-teaching-${w}`);
      // every screen of the space's sections at this width: nothing sideways (320 px is checked in section 5)
      if (w === 375) {
        const side = [];
        for (const h of await page.$$eval('.ns-tabs .ns-tab[data-tab^="inst:"]', ts => ts.map(x => x.dataset.href))) {
          await page.evaluate(x => {
            location.hash = x;
          }, h);
          await wait(700);
          for (const s of await page.$$eval('noema-inst-area nav.ia-sub a', as => as.map(a => a.getAttribute('href')))) {
            await page.evaluate(x => {
              location.hash = x;
            }, s);
            await wait(500);
            if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) side.push(s);
          }
          if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) side.push(h);
        }
        ok(!side.length, `375 px: no screen of the space scrolls sideways${side.length ? ' — ' + side.join(', ') : ''}`);
      }
      // My learning's top bar: the space's name (My learning) whole too
      await page.evaluate(() => {
        location.hash = '#/progress';
      });
      await page.waitForFunction(() => !document.querySelector('noema-inst-area')?.isConnected, null, { timeout: 10000 }).catch(() => null);
      await wait(600);
      const m = await bar(page);
      ok(
        m.name === 'My learning' && m.whole && !m.emptyBms && !m.sideways,
        `${w} px: My learning's top bar shows its space's name whole, nothing sideways (${m.name})`,
      );
      await shot(page, `r3-mylearning-${w}`);
      await ctx.close();
    }

    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/' });
    await page.evaluate(([k, t]) => localStorage.setItem(k, t), ['noema-inst:tenant:' + P.teacher, demo.school.id]);
    const focusedH1 = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        return a?.tagName === 'H1' ? a.textContent.trim() : (a?.tagName ?? '') + ':' + (a?.textContent ?? '').trim().slice(0, 20);
      });
    // S3R3-05: counts that cannot be read are said once, with Try again; the tiles stay
    await page.route(
      u => u.pathname.endsWith('/v1/plan/list-lesson-plans'),
      r => r.fulfill({ status: 503, body: '' }),
    );
    await page.evaluate(() => {
      location.hash = '#/inst/teaching';
    });
    const lost = await page.waitForSelector('noema-inst-teach-home .lp-lost', { timeout: 20000 }).then(
      () => true,
      () => false,
    );
    await page.waitForSelector('noema-inst-teach-home .lp-tile[data-tile="teach.review"]', { timeout: 20000 }).catch(() => null);
    const tiles = await page.$$eval('noema-inst-teach-home .lp-tile', ts => ts.map(x => x.dataset.tile));
    ok(
      lost && tiles.includes('teach.plans') && tiles.includes('teach.review'),
      `the Teaching page says counts could not be read, keeps the tiles (${tiles.join(', ')})`,
    );
    ok((await page.$$('noema-inst-teach-home .lp-retry')).length === 1, '… with one Try again');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.click('noema-inst-teach-home .lp-retry');
    const gone = await page
      .waitForFunction(() => !document.querySelector('noema-inst-teach-home .lp-lost'), null, { timeout: 15000 })
      .then(
        () => true,
        () => false,
      );
    await wait(300);
    ok(
      gone && (await focusedH1()) === 'Teaching',
      `Try again reads the counts; the line goes and the focus is on the heading (${await focusedH1()})`,
    );
    // S3R3-08: a screen that cannot be read keeps its name as its h1, focused after the move
    for (const [what, hash, title] of [
      ['a plan not found', '#/inst/teaching/plans/lp_nope000', 'Lesson plan'],
      ['its predictions', '#/inst/teaching/plans/lp_nope000/predict', null],
      ['an axis not in the catalogue', '#/inst/teaching/catalog/axis/no-such-axis', null],
      ['a term not in the catalogue', '#/inst/teaching/catalog/term/no-such-term', null],
    ]) {
      await page.evaluate(() => {
        location.hash = '#/inst/teaching';
      });
      await page.waitForSelector('noema-inst-teach-home h1', { timeout: 15000 }).catch(() => null);
      await page.evaluate(h => {
        location.hash = h;
      }, hash);
      await page.waitForSelector('noema-inst-area .ia-outlet .ia-error', { timeout: 20000 }).catch(() => null);
      await wait(400);
      const h = await page.$$eval('noema-inst-area .ia-outlet h1', hs => hs.map(x => x.textContent.trim()));
      const f = await focusedH1();
      ok(h.length === 1 && (!title || h[0] === title) && f === h[0], `${what}: one h1 (${h.join(' | ')}), focused (${f})`);
    }
    // S3R3-17: a change of the query alone puts the focus on the heading, not on the page's body
    await page.evaluate(() => {
      location.hash = '#/inst/teaching/plans';
    });
    await page.waitForSelector('noema-inst-teach-plans h1', { timeout: 15000 }).catch(() => null);
    await wait(500);
    await page.evaluate(() => {
      document.activeElement?.blur();
      location.hash = '#/inst/teaching/plans?show=ai';
    });
    await wait(800);
    const q = await focusedH1();
    ok(!/^BODY/.test(q) && q !== ':', `a change of the query alone: the focus is not left on the page's body (${q})`);
    // S3R3-15: the tutor is small on a space's page and steps aside while a field has the focus
    await page.evaluate(() => {
      location.hash = '#/inst/teaching/catalog/search';
    });
    await page.waitForSelector('noema-inst-catalog-search .pc-q', { timeout: 20000 }).catch(() => null);
    const fab = () =>
      page.$eval('#ns-fab', b => ({ op: getComputedStyle(b).opacity, h: Math.round(b.getBoundingClientRect().height) })).catch(() => null);
    const before = await fab();
    await page.focus('noema-inst-catalog-search .pc-q');
    await wait(500);
    const typing = await fab();
    ok(
      !!before && before.h <= 64 && before.op === '1' && !!typing && Number(typing.op) < 0.05,
      `320 px: the tutor is small on a space's page (${before?.h} px) and steps aside while typing (opacity ${typing?.op})`,
    );
    await shot(page, 'r3-typing-320');
    await ctx.close();

    // R4-13, S3R3-13: at 320 px in five languages, every section's name in the foot bar, while it is the open one, is whole
    // and inside the screen; the Teaching sub-tabs' short names never break a word
    for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
      // (phase-4 review S3-28: the fake's clock moves on with every request, so no minute of its own is needed here)
      const lc = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
      const lp = await openInst(lc, url, { fake, person: P.teacher, hash: '#/', lang });
      await lp.evaluate(([k, t]) => localStorage.setItem(k, t), ['noema-inst:tenant:' + P.teacher, demo.school.id]);
      await lp.evaluate(() => {
        location.hash = '#/inst/teaching';
      });
      await lp.waitForSelector('noema-inst-teach-home .lp-tile', { timeout: 20000 }).catch(() => null);
      await wait(400);
      const subs = await lp.$$eval('noema-inst-area nav.ia-subtabs a', as =>
        as.map(a => {
          const s = a.querySelector('.ia-subshort') ?? a.querySelector('.ia-subname');
          const r = document.createRange();
          if (s) r.selectNodeContents(s);
          const lines = s ? new Set([...r.getClientRects()].filter(q => q.width > 0).map(q => Math.round(q.top))).size : 0;
          const words = s ? s.textContent.trim().split(/\s+/).length : 0;
          return { t: s?.textContent.trim() ?? '', lines, words, whole: !!s && s.scrollWidth <= s.clientWidth + 1 };
        }),
      );
      // a name of two words may take two lines («Vue d’ensemble»); a word is never broken («Трени-ровка»)
      const badSubs = subs.filter(x => x.lines < 1 || x.lines > x.words || !x.whole).map(x => `${x.t} (${x.lines} lines)`);
      ok(
        subs.length === 4 && !badSubs.length,
        `${lang}, 320 px: the Teaching sub-tabs' short names never break a word, whole (${subs.map(x => x.t).join(' · ')})${badSubs.length ? ' — ' + badSubs.join(', ') : ''}`,
      );
      const cut = [],
        seen = [];
      for (const h of await lp.$$eval('.ns-tabs .ns-tab[data-tab^="inst:"]', ts => ts.map(x => x.dataset.href))) {
        await lp.evaluate(x => {
          location.hash = x;
        }, h);
        await wait(600);
        const lb = await lp.evaluate(() => {
          const t = [...document.querySelectorAll('.ns-tabs .ns-tab.on')].find(x => getComputedStyle(x).display !== 'none');
          // the name shown: a long one's short form where the foot bar is narrow (phase-4 review S3-15)
          const sh = t?.querySelector('.lb-short');
          const l = sh && getComputedStyle(sh).display !== 'none' ? sh.parentElement : t?.querySelector('.lb');
          if (!l) return null;
          const q = l.getBoundingClientRect();
          return {
            t: (sh && getComputedStyle(sh).display !== 'none' ? sh : l).textContent.trim(),
            l: Math.round(q.left),
            r: Math.round(q.right),
            whole: l.scrollWidth <= l.clientWidth + 1,
          };
        });
        if (!lb) continue;
        seen.push(lb.t);
        if (lb.l < 0 || lb.r > 320 || !lb.whole) cut.push(`${lb.t} (${lb.l}–${lb.r}${lb.whole ? '' : ', cut'})`);
      }
      ok(
        seen.length >= 3 && !cut.length,
        `${lang}, 320 px: the open section's name in the foot bar is whole and on the screen (${seen.join(' · ')})${cut.length ? ' — ' + cut.join(', ') : ''}`,
      );
      if (lang === 'ru') await shot(lp, 'r4-footbar-ru-320');
      await lc.close();
    }
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
