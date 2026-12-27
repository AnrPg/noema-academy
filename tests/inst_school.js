/* Gate of phase 4's school setup and enrolment (areas "school" and "enrol"; ADR 075, 076, 077, 079, 073): their screens in
   a real browser over noema-api in memory (tests/inst_harness.js, the demo school plus src/composition/inst-school-seed.ts),
   as the owner chose them (phase 4 CHOICES: "School setup", "Enrolment & records"):
     1 · 320 px: every screen and every view it can switch to opens, nothing scrolls sideways (a calendar may pan in its own
         box), axe finds no serious or critical violation (WCAG 2.2 AA);
     2 · 390×844: the main actions once each, over the fake server — a unit added and a role given, the calendar saved,
         the look saved and an address kept, a room booked and a free room found, a sign-in connection made and tested,
         children's cards issued and one reset, an import applied, an application decided, a record edited, an
         enrolment changed;
     3 · 1280×800: every screen and view again, axe;
     4 · every screen's heading and the Organisation sub-tabs in en, el, ru, de, fr: translated (no key, not the English).
   Usage: node tests/inst_school.js [prepared-repo-dir]
   SHOTS=<dir>: a phone (390×844) and a computer (1280×800) picture of each screen's first view, device scale 1, into
   <dir>/school and <dir>/enrol */
const path = require('path'),
  fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, wait } = require('./inst_harness');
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
  await page.evaluate(() => window.scrollTo(0, 0));
  await wait(900);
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
const shot = async (page, area, name) => {
  if (!SHOTS) return;
  const dir = path.join(SHOTS, area);
  fs.mkdirSync(dir, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await wait(300);
  await require('./inst_harness').shot(page, path.join(dir, name + '.png'));
};
const go = async (page, hash, sel) => {
  await page.evaluate(h => {
    location.hash = h;
  }, hash);
  return page.waitForSelector(sel, { timeout: 20000 }).then(
    () => true,
    () => false,
  );
};
const seen = (page, sel, t = 10000) =>
  page.waitForSelector(sel, { timeout: t }).then(
    () => true,
    () => false,
  );
const view = async (page, group, v, sel) => {
  await page.click(`${group} button[data-view="${v}"]`);
  return seen(page, sel);
};
const tab = async (page, el, id, sel) => {
  await page.click(`${el} noema-tabs [role=tab][data-id="${id}"]`);
  return page.waitForSelector(sel, { state: 'visible', timeout: 10000 }).then(
    () => true,
    () => false,
  );
};

/** [area, name, hash, the selector that says it is there, its other views: [label, () => action that shows it]] */
function screens(s, demo) {
  const ana = demo.people.learners[0];
  const T = 'noema-inst-school-tree',
    K = 'noema-inst-school-calendar',
    R = 'noema-inst-school-rooms',
    S = 'noema-inst-school-signin';
  const Y = 'noema-inst-school-roster',
    A = 'noema-inst-enrol-apps',
    E = 'noema-inst-enrol-record',
    C = 'noema-inst-enrol-change';
  return [
    [
      'school',
      'structure',
      '#/inst/school/structure/' + s.upperId,
      `${T} .st-unit`,
      [['roles', p => tab(p, T, 'roles', `${T} .st-assign`)]],
    ],
    [
      'school',
      'calendar',
      '#/inst/school/calendar',
      `${K} .sk-table tbody tr`,
      [
        ['week', p => view(p, `${K} .sk-preview`, 'week', `${K} .sk-week`)],
        ['month', p => view(p, `${K} .sk-preview`, 'month', `${K} .sk-month`)],
      ],
    ],
    ['school', 'branding', '#/inst/school/branding', 'noema-inst-school-brand #sb-accent', []],
    [
      'school',
      'rooms',
      '#/inst/school/rooms',
      `${R} .sr-week .sr-day`,
      [
        ['map', p => view(p, `${R} .sr-pickhow`, 'map', `${R} .sr-tile, ${R} .sr-pin`)],
        ['find', p => view(p, `${R} .sr-view`, 'find', `${R} #sf-day`)],
        ['week', p => view(p, `${R} .sr-view`, 'week', `${R} .sr-week`)],
        ['list', p => view(p, `${R} .sr-pickhow`, 'list', `${R} #sr-room`)],
      ],
    ],
    ['school', 'sign-in', '#/inst/school/sign-in', `${S} .ss-conn`, [['cards', p => tab(p, S, 'cards', `${S} .ss-card`)]]],
    [
      'school',
      'import',
      '#/inst/school/import',
      'noema-inst-school-roster .sy-source',
      [
        [
          'preview',
          async p => {
            await p.click(`${Y} .sy-open >> nth=0`);
            return seen(p, `${Y} .sy-preview .sy-filter`);
          },
        ],
        ['problems', p => view(p, `${Y} .sy-filter`, 'problem', `${Y} [data-kind="problem"]`)],
        ['add', p => view(p, `${Y} .sy-filter`, 'add', `${Y} [data-kind="add"]`)],
        ['all', p => view(p, `${Y} .sy-filter`, 'all', `${Y} .sy-changes`)],
      ],
    ],
    [
      'enrol',
      'applications',
      '#/inst/enrol/applications',
      `${A} .ea-table tbody tr`,
      [
        ['waitlisted', p => view(p, `${A} .ea-status`, 'waitlisted', `${A} tr[data-status="waitlisted"]`)],
        ['all', p => view(p, `${A} .ea-status`, 'all', `${A} tr[data-status="offered"]`)],
        [
          'open',
          async p => {
            await p.click(`${A} .ea-name`);
            return seen(p, `${A} .ea-open`);
          },
        ],
      ],
    ],
    ['enrol', 'learners', '#/inst/enrol/learners', 'noema-inst-enrol-learners .el-list a', []],
    [
      'enrol',
      'record',
      '#/inst/enrol/learner/' + ana,
      `${E} .er-details`,
      [
        ['guardians', p => tab(p, E, 'guardians', `${E} .er-guardians`)],
        ['support', p => tab(p, E, 'support', `${E} .er-acc`)],
        ['history', p => tab(p, E, 'history', `${E} .er-history li`)],
      ],
    ],
    [
      'enrol',
      'change',
      '#/inst/enrol/learner/' + ana + '/change',
      `${C} input[name="ec-action"]`,
      [
        [
          'details',
          async p => {
            await p.check(`${C} input[name="ec-action"][value="transfer"]`);
            await p.click(`${C} .ec-next`);
            return seen(p, `${C} #ec-reason`);
          },
        ],
      ],
    ],
  ];
}

async function everyScreen(page, list, size, pics) {
  for (const [area, name, hash, sel, views] of list) {
    ok(await go(page, hash, sel), `${area} › ${name} opens (${size})`);
    if (pics) await shot(page, area, `${name}-${pics}`);
    // phase-4 review S3-10: at every size, nothing cut or broken and its section lit (at 320 px: nothing sideways too)
    ok(await noSideways(page), `${name}: fits at ${size} (nothing sideways, cut or broken; its section lit)`);
    await axe(page, `${name}, ${size}`);
    for (const [label, show] of views) {
      ok(await show(page), `${name} · ${label} shows (${size})`);
      ok(await noSideways(page), `${name} · ${label}: fits at ${size}`);
      await axe(page, `${name} · ${label}, ${size}`);
    }
  }
}

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const seed = await import(pathToFileURL(path.join(ROOT, 'src', 'composition', 'inst-school-seed.ts')).href);
  const s = await seed.seedSchool(fake, demo);
  const browser = await chromium.launch();
  const owner = demo.people.owner,
    tenantId = demo.school.id,
    ops = fake.client(owner);
  const list = screens(s, demo);

  console.log('— 1 · 320 px, every screen and view');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/school/structure' });
    await everyScreen(page, list, '320');
    // the Organisation section's pages on a phone: one list, grouped (Setup, People …), in one row (round 2 S3-R2-11)
    await go(page, '#/inst/school/calendar', 'noema-inst-area #ia-subpick');
    ok(await page.$eval('noema-inst-area #ia-subgroup', x => x.value === 'setup'), 'the calendar sits in the Setup group');
    ok(
      await page.$eval('noema-inst-area #ia-subpick', x => x.selectedOptions[0]?.parentElement?.tagName === 'OPTGROUP' && x.options.length > 6),
      'one list holds every page of the section, by group',
    );
    ok(
      await page.$eval('noema-inst-area nav.ia-subgrouped', n => {
        const shown = [...n.children].filter(c => !c.classList.contains('ia-vh') && c.getBoundingClientRect().height > 1);
        return shown.length === 1 && n.getBoundingClientRect().height < 64;
      }),
      'the pages take one row at 320 px (no links over three rows)',
    );
    await page.selectOption('noema-inst-area #ia-subpick', 'enrol.apps');
    await page.waitForFunction(() => location.hash.startsWith('#/inst/enrol/applications'), null, { timeout: 10000 }).catch(() => null);
    ok(await page.evaluate(() => location.hash.startsWith('#/inst/enrol/applications')), 'picking a page of the People group opens it');
    ok(await noSideways(page), 'the section’s page list fits at 320 px');
    await ctx.close();
  }

  console.log('— 2 · 390×844, the main actions');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/school/structure' });
    for (const [area, name, hash, sel] of list) if (await go(page, hash, sel)) await shot(page, area, `${name}-phone`);
    const T = 'noema-inst-school-tree';
    // a unit added under the upper school, a role given there
    await go(page, '#/inst/school/structure/' + s.upperId, `${T} .st-unit`);
    await page.click(`${T} .st-add > summary`);
    await page.selectOption(`${T} #st-kind`, 'department');
    await page.fill(`${T} #st-name`, 'Arts department');
    await page.click(`${T} .st-add button[type=submit]`);
    ok(await seen(page, `${T} .st-unit:has-text("Arts department")`), 'a unit is added and listed');
    await tab(page, T, 'roles', `${T} .st-assign`);
    await page.click(`${T} .st-assign > summary`);
    const helper = demo.people.learners[1];
    await page.selectOption(`${T} #st-person`, helper);
    await page.selectOption(`${T} #st-role`, { index: 0 });
    await page.click(`${T} .st-assign button[type=submit]`);
    await wait(900);
    ok(
      (await ops.orgGetUnit({ tenantId, unitId: s.upperId })).roles.some(r => r.personId === helper),
      'a role is given at that unit',
    );
    // the calendar: a period added and the whole list saved
    const K = 'noema-inst-school-calendar';
    await go(page, '#/inst/school/calendar', `${K} .sk-table tbody tr`);
    const before = (await ops.orgGetCalendar({ tenantId })).periods.length;
    await page.click(`${K} .sk-add`);
    const last = `${K} .sk-table tbody tr:last-child`;
    await page.fill(`${last} input[type=text], ${last} input:not([type])`, 'Open day');
    await page.fill(`${last} input[type=date] >> nth=0`, '2027-03-05');
    await page.fill(`${last} input[type=date] >> nth=1`, '2027-03-05');
    await page.click(`${K} .sk-save`);
    await wait(900);
    ok((await ops.orgGetCalendar({ tenantId })).periods.length === before + 1, 'the calendar is saved with the new period');
    // phase-4 review S3-10: a keyboard path — Tab into the calendar, a period's ⋮ opened with Enter, Escape gives the focus back
    await go(page, '#/inst/school/calendar', 'noema-inst-school-calendar .ia-menu-w > button');
    const kb = await require('./inst_harness').keyboardPath(page, {
      opener: 'noema-inst-school-calendar .ia-menu-w > button',
      overlay: 'noema-inst-school-calendar .ia-menu-w .ia-menu-list',
    });
    ok(!kb.length, `a keyboard path through the calendar${kb.length ? ' — ' + kb.join('; ') : ''}`);
    // branding: the look saved, an address kept, the preview
    const B = 'noema-inst-school-brand';
    await go(page, '#/inst/school/branding', `${B} #sb-accent`);
    // S3-19: the logo uploaded as a picture beside its address (the fake's file store takes the device's bytes by token)
    if (!page.fakeUploadSet) {
      await page.exposeFunction('fakeUpload', (token, size, mime) => fake.files.put(token, size, mime, fake.now()));
      page.fakeUploadSet = true;
    }
    await page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async (u, o = {}) => {
        const url = String(u);
        const h = new Headers(o.headers);
        if (url.startsWith('memory://upload'))
          return new Response(null, { status: 201, headers: { location: 'https://upload.test/' + h.get('x-signature') } });
        if (!url.startsWith('https://upload.test/')) return real(u, o);
        const size = o.body?.size ?? 0;
        await window.fakeUpload(url.slice('https://upload.test/'.length), size, 'image/png');
        return new Response(null, { status: 204, headers: { 'upload-offset': String(size) } });
      };
    });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await page.setInputFiles(`${B} .sb-file`, { name: 'crest.png', mimeType: 'image/png', buffer: png });
    ok(await seen(page, `${B} .sb-uploaded`), 'Upload a picture sends the logo; the step names it');
    await page.click(`${B} .sb-next`);
    ok(await seen(page, `${B} #sb-domain`), 'the look is saved and the address step opens');
    await page.fill(`${B} #sb-domain`, 'learn.demo-school.example.org');
    await page.click(`${B} .sb-savedomain`);
    ok(await seen(page, `${B} .sb-check`), 'the address is kept with its record to add');
    // S3-03: who can add the record, with the record to copy and the way to the Noema Academy team
    ok(
      (await seen(page, `${B} .sb-notsure`)) && (await seen(page, `${B} .sb-copy`)),
      'under the record: ask your IT or the Noema Academy team, and Copy the record',
    );
    // phase-4 review round 2 S3-R2-07: asking the team is a message to its support address with the domain and the record,
    // not the problem report
    const ask = await page.$eval(`${B} a.sb-askteam`, a => a.getAttribute('href') ?? '').catch(() => '');
    ok(
      ask.startsWith('mailto:support@noema-academy.com?') && decodeURIComponent(ask).includes('learn.demo-school.example.org'),
      'Ask the Noema Academy team writes to the support address about this domain and its record',
    );
    await page.click(`${B} .sb-skip`);
    ok(await seen(page, `${B} .sb-preview`), 'the preview is the last step');
    // rooms: a free slot booked, a free room found
    const R = 'noema-inst-school-rooms';
    await go(page, '#/inst/school/rooms', `${R} .sr-week .sr-day`);
    const evs = await page.$$eval(`${R} .sr-ev`, x => x.length);
    // tomorrow's free day (today's first hour may already have passed on the fake's clock, which moves on with every request)
    await page.click(`${R} .sr-free >> nth=1`);
    await page.fill(`${R} #sr-title`, 'Club');
    await page.click(`${R} .sr-book button[type=submit]`);
    ok(
      await page
        .waitForFunction(([sel, k]) => document.querySelectorAll(sel).length > k, [`${R} .sr-ev`, evs], { timeout: 10000 })
        .then(
          () => true,
          () => false,
        ),
      'a room is booked and the booking shows in its week',
    );
    await view(page, `${R} .sr-view`, 'find', `${R} #sf-day`);
    await page.click(`${R} .sf-go`);
    ok(await seen(page, `${R} .sf-free li`), 'free rooms are found');
    // sign-in: a connection made and tested; cards issued and one reset
    const S = 'noema-inst-school-signin';
    await go(page, '#/inst/school/sign-in', `${S} .ss-conn`);
    await page.click(`${S} .ss-add > summary`);
    await page.selectOption(`${S} #ss-kind`, 'microsoft');
    await page.fill(`${S} #ss-name`, 'Microsoft');
    await page.fill(`${S} #ss-domains`, 'staff.demo-school.example.org');
    if (await page.$(`${S} #ss-dir`)) await page.fill(`${S} #ss-dir`, '00000000-0000-0000-0000-000000000001');
    await page.click(`${S} .ss-add button[type=submit]`);
    ok(
      await page
        .waitForFunction(sel => document.querySelectorAll(sel).length === 2, `${S} .ss-conn`, { timeout: 10000 })
        .then(
          () => true,
          () => false,
        ),
      'a second sign-in connection is made',
    );
    await page.click(`${S} .ss-test >> nth=0`);
    ok(await seen(page, `${S} .ss-checks li`), 'its test shows the checks');
    await tab(page, S, 'cards', `${S} .ss-card`);
    await page.click(`${S} .ss-reset >> nth=0`);
    await wait(700);
    ok(await seen(page, `${S} .ss-card`), 'a child’s card is reset and the cards stay');
    // import: the preview applied
    const Y = 'noema-inst-school-roster';
    await go(page, '#/inst/school/import', `${Y} .sy-source`);
    if (!(await page.$(`${Y} .sy-apply`))) await page.click(`${Y} .sy-open >> nth=0`).catch(() => null);
    await page.click(`${Y} .sy-apply`);
    await wait(900);
    const sync = await ops.integGetSyncStatus({ tenantId });
    ok(
      sync.sources.some(x => x.lastRun && x.lastRun.status === 'applied'),
      'the import is applied',
    );
    // an application decided
    const A = 'noema-inst-enrol-apps';
    await go(page, '#/inst/enrol/applications', `${A} .ea-table tbody tr`);
    await page.click(`${A} tr[data-status="submitted"] .ea-name >> nth=0`);
    await page.check(`${A} .ea-open input[name=decision][value="waitlist"]`).catch(() => null);
    await page.fill(`${A} #ea-reason`, 'Full for now');
    await page.click(`${A} .ea-go`);
    await wait(900);
    const apps = (await ops.enrolListApplications({ tenantId })).applications;
    ok(apps.filter(a => a.status === 'waitlisted').length === 2, 'an application is decided (waitlisted)');
    // a record edited
    const E = 'noema-inst-enrol-record',
      ana = demo.people.learners[0];
    await go(page, '#/inst/enrol/learner/' + ana, `${E} .er-details`);
    await page.click(`${E} .er-edit > summary`);
    await page.fill(`${E} .er-edit input[name="preferredName"]`, 'Annie');
    await page.click(`${E} .er-edit button[type=submit]`);
    await wait(900);
    ok(JSON.stringify(await ops.enrolGetRecord({ tenantId, personId: ana })).includes('Annie'), 'the record is edited');
    // an enrolment changed: the learner moved to another class? the first action the screen allows
    const C = 'noema-inst-enrol-change';
    await go(page, '#/inst/enrol/learner/' + ana + '/change', `${C} input[name="ec-action"]`);
    await page.check(`${C} input[name="ec-action"][value="suspend"]`);
    await page.click(`${C} .ec-next`);
    await page.fill(`${C} #ec-reason`, 'Family request');
    if (await page.$(`${C} #ec-until`)) await page.fill(`${C} #ec-until`, '2027-02-20');
    await page.click(`${C} .ec-next`);
    ok(await seen(page, `${C} .ec-confirm`), 'the last step lists what follows');
    await page.click(`${C} .ec-confirm`);
    ok(await seen(page, `${E} .er-details`), 'the change is made and the record opens again');
    ok(JSON.stringify(await ops.enrolGetRecord({ tenantId, personId: ana })).includes('suspended'), 'the enrolment is suspended');
    await ctx.close();
  }

  console.log('— 3 · 1280×800, every screen and view');
  // a fresh school: part 2 applied the import, reset a card and changed the record
  const fresh = await instFake();
  await seed.seedSchool(fresh.fake, fresh.demo);
  {
    const fake = fresh.fake;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/school/structure' });
    await everyScreen(page, list, '1280', 'computer');
    await ctx.close();
  }

  console.log('— 4 · five languages');
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const fake = fresh.fake;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/school/structure', lang });
    const heads = [];
    for (const [, name, hash, sel] of list) {
      await go(page, hash, sel);
      heads.push(await page.$eval('main .sc-page h1', h => h.textContent.trim()).catch(() => ''));
      const words = await page.$$eval('main .sc-page label, main .sc-page h2, main .sc-page button span, main .sc-page th', ls =>
        ls.map(l => l.textContent.trim()).filter(Boolean),
      );
      const keys = words.filter(w => /^inst\./.test(w));
      if (keys.length) ok(false, `${lang} ${name}: keys shown — ${keys.join(', ')}`);
    }
    const subs = await page.$$eval('noema-inst-area nav.ia-sub a', as => as.map(a => a.textContent.trim()));
    // the structure's heading is the school's name in the unit view, so the screen's own words are compared on the rest
    // the record's heading is the learner's name (and a deep screen's crumb too); "Import" is also German and French
    const name = heads[list.findIndex(x => x[1] === 'record')];
    const all = [...heads.slice(1), ...subs].filter(w => w !== name && !(lang !== 'en' && w === 'Import'));
    if (lang === 'en') english.all = all;
    const keys = all.filter(w => !w || /^inst\./.test(w));
    const same = lang === 'en' ? [] : all.filter(w => english.all.includes(w));
    ok(
      !keys.length && !same.length,
      `${lang}: headings and sub-tabs are translated (${all.join(' · ')})${keys.length || same.length ? ' — not: ' + [...keys, ...same].join(', ') : ''}`,
    );
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
