/* Gate of the LMS screens of UI-5 (docs/adr/103, docs/adr/092): the learning platforms in a real browser over noema-api in
   memory (tests/inst_harness.js) with a fake platform behind it (src/composition/inst-fake-lms.ts: Moodle linked to the
   demo school's class, its course's members, a line item with grades sent, waiting and refused, two launches waiting).
     1 · at 320 and at 1280 px: the platforms (a card each, its four services, amber or red where something needs a look);
         connecting one in Moodle's own words (any step at any time, the usual addresses filled, what is missing named,
         saved); changing it (opens at "Paste back" with its values); a class's list (compare then Apply, automatic with
         its log, people with their source); the gradebook's marks with Send again; #/lti taking the handed-over session
         out of the address, then the learner's welcome the first time; a teacher's pick with its preview, Add sending the
         signed answer to the platform's form — each fits (nothing scrolls sideways) and axe finds no serious or critical
         violation (WCAG 2.2 AA);
     2 · the words of the platforms page, the steps, the class list and the pick in en, el, ru, de, fr: no key shown.
   Usage: node tests/inst_phase5_lms.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const { openInst, wait } = require('./inst_harness');
const { gate } = require('./inst_phase5_kit');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
const g = gate();
const { ok, axe, fits, go, until, text, noKeys, view, shot } = g;
const SHOTS = process.env.SHOTS || '';
(async () => {
  const url = await appUrl(ROOT);
  const F = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const L = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake-lms.ts')).href);
  const browser = await chromium.launch();
  const sized = w => browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 720 }, deviceScaleFactor: SHOTS ? 2 : 1 });

  for (const w of [320, 1280]) {
    g.width = w;
    const fake = F.fakeInstitutions();
    const demo = await F.seedDemoSchool(fake);
    const lms = await L.seedDemoLms(fake, demo);
    const P = demo.people;
    const T = demo.school.id;
    console.log(`— 1 · ${w} px`);

    // the owner: the platforms, connecting one, changing one
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.owner, hash: '#/inst' });
      ok(await go(page, '#/inst/lms', 'noema-inst-lms-home [data-platform]'), 'the platforms: a card for Moodle');
      ok((await page.$$('noema-inst-lms-home [data-platform] [data-svc]')).length === 4, 'the card has its four services');
      ok(!!(await page.$('noema-inst-lms-home [data-svc="grades"][data-level="bad"]')), 'grades back: a refused grade shows red');
      ok(
        (
          await page.$$eval('noema-inst-lms-home [data-svc="grades"] .lm-classes a', l =>
            l.map(a => [a.textContent.trim(), a.getAttribute('href')]),
          )
        ).join() === `Maths B,#/inst/grades/class/${demo.classId}`,
        'grades back: the class whose grade was refused, a link to its gradebook (review 2 S2-R2-16)',
      );
      ok(/Moodle · moodle\.demo-school\.test/.test(await text(page)), 'the platform is named by its kind and host');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', s => s.selectedOptions[0]?.textContent.trim()).catch(() => '')) === 'Setup',
        'Organisation › Setup holds it (the group chosen)',
      );
      await fits(page, 'the platforms', 'lms-home');

      ok(await go(page, '#/inst/lms/connect', 'noema-inst-lms-connect .lm-steps'), 'connect: the steps');
      ok(await g.railIs(page, 'inst:org'), 'the rail shows Organisation while connecting (review 1 S2-04)');
      await fits(page, 'connect, step 1', 'lms-connect-1');
      await page.click('noema-inst-lms-connect [data-kind="moodle"]');
      ok(
        await until(page, () => !!document.querySelector('noema-inst-lms-connect .lm-step[data-step="copy"] .lm-copy')),
        'picking Moodle opens “Copy to it”',
      );
      ok(/Site administration › Plugins/.test(await text(page)), 'where to click, in Moodle’s words');
      await fits(page, 'connect, copy to Moodle', 'lms-connect-2');
      await page.click('noema-inst-lms-connect [data-step="save"]');
      ok(
        await until(page, () => document.querySelectorAll('noema-inst-lms-connect .lm-step[data-step="save"] .lm-warn').length === 6),
        'any step at any time: “Save” at once names the six missing fields',
      );
      await page.click('noema-inst-lms-connect .lm-steps [data-step="paste"]');
      await page.waitForSelector('noema-inst-lms-connect #lm-f-issuer', { timeout: 5000 });
      ok(/Platform ID/.test(await text(page, 'noema-inst-lms-connect label[for="lm-f-issuer"]')), 'each field named as Moodle names it');
      await page.fill('noema-inst-lms-connect #lm-f-issuer', 'https://moodle.uni.test');
      await page.click('noema-inst-lms-connect button:has-text("Fill in the usual addresses")');
      ok(
        (await page.inputValue('noema-inst-lms-connect #lm-f-authTokenUrl')) === 'https://moodle.uni.test/mod/lti/token.php',
        'the usual addresses filled from the issuer',
      );
      await page.fill('noema-inst-lms-connect #lm-f-clientId', 'abc123');
      await page.fill('noema-inst-lms-connect #lm-f-deploymentIds', '7, 8');
      await fits(page, 'connect, paste back', 'lms-connect-3');
      await page.click('noema-inst-lms-connect .lm-steps [data-step="save"]');
      await page.waitForSelector('noema-inst-lms-connect .lm-save', { timeout: 5000 });
      await fits(page, 'connect, check and save', 'lms-connect-4');
      await page.click('noema-inst-lms-connect .lm-save');
      ok(
        await until(page, () => /is connected/.test(document.querySelector('noema-inst-lms-connect')?.textContent || '')),
        'saved: Moodle is connected, with what comes next',
      );
      // back to "Paste back", a field fixed: Save again, and the server keeps the change (review 1 S2-14)
      await page.click('noema-inst-lms-connect .lm-steps [data-step="paste"]');
      await page.fill('noema-inst-lms-connect #lm-f-deploymentIds', '7, 8, 9');
      await page.click('noema-inst-lms-connect .lm-steps [data-step="save"]');
      ok(await until(page, () => !!document.querySelector('noema-inst-lms-connect .lm-save')), 'a change after saving: Save again');
      await page.click('noema-inst-lms-connect .lm-save');
      ok(await until(page, () => /is connected/.test(document.querySelector('noema-inst-lms-connect')?.textContent || '')), 'saved again');
      const list = await fake.client(P.owner).integListLtiPlatforms({ tenantId: T });
      const made = list.platforms.find(p => p.issuer === 'https://moodle.uni.test');
      ok(!!made && made.deploymentIds.join() === '7,8,9' && made.clientId === 'abc123', 'the server keeps it, with its three deployments');
      ok(
        (await go(page, '#/inst/lms', 'noema-inst-lms-home [data-platform]')) &&
          (await until(page, () => document.querySelectorAll('noema-inst-lms-home [data-platform]').length === 2)),
        'the platforms: two cards now',
      );
      ok(
        await go(page, `#/inst/lms/connect?platform=${lms.platformId}`, 'noema-inst-lms-connect #lm-f-issuer'),
        'Edit opens at “Paste back”',
      );
      ok((await page.inputValue('noema-inst-lms-connect #lm-f-issuer')) === L.DEMO_LMS.issuer, 'with the platform’s values');
      await ctx.close();
    }

    // review 2 S2-R2-05 / S1-R2-04: an admin reads the cards but is not led into steps only an owner may save
    {
      const t0 = fake.now();
      await fake.store.transact(P.owner, tx =>
        tx.tenancy.addMembership({ tenantId: T, personId: P.outsider, roles: ['admin'], status: 'active', createdAt: t0, updatedAt: t0 }),
      );
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.outsider, hash: '#/inst' });
      ok(await go(page, '#/inst/lms', 'noema-inst-lms-home [data-platform]'), 'an admin: the platforms, a card each');
      ok(
        !(await page.$('noema-inst-lms-home a[href*="lms/connect"]')) && !!(await page.$('noema-inst-lms-home .lm-owners')),
        'an admin: no Connect and no Edit, a line saying only an owner connects one',
      );
      ok(/Only an owner connects/.test(await text(page, 'noema-inst-lms-home .lm-owners')), 'the line says why');
      ok(
        (await page.$eval('noema-inst-lms-home .lm-owners svg', e => e.getBoundingClientRect().height)) <= 24,
        'its lock is an icon’s size, not the page’s',
      );
      await fits(page, 'an admin on the platforms', 'lms-home-admin');
      await go(page, '#/inst/lms/connect', 'noema-inst-area .ia-outlet');
      await wait(500);
      ok(!(await page.$('noema-inst-lms-connect .lm-steps')), 'an admin who types the address is not shown the steps');
      await ctx.close();
    }

    // the teacher: the class list, the gradebook's marks
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
      const cl = 'noema-inst-lms-classlist';
      await page.evaluate(() => localStorage.removeItem('noema-inst:view:lms.classlist'));
      ok(await go(page, `#/inst/lms/class/${demo.classId}`, `${cl} .lm-apply`), 'the class list: compare first');
      ok(await g.railIs(page, 'inst:classes'), 'the rail shows Classes on the class list (review 1 S2-04)');
      ok(/2 join/.test(await text(page, cl)) && /1 leaves/.test(await text(page, cl)), 'two join, one leaves (gone from the course)');
      ok(/Dan Kostas/.test(await text(page, cl)), 'each by the name the teacher may see');
      await fits(page, 'the class list, compare', 'lms-classlist-compare');
      // review 1 S2-13: people (C) tells those added here (they stay) from those who left the platform (they leave)
      await page.click(`${cl} [data-view="people"]`);
      ok(await until(page, s => !!document.querySelector(s), `${cl} .lm-src-left`), 'people: a group of those who left Moodle');
      ok(
        (await page.$$(`${cl} .lm-src-left li`)).length === 1 && (await page.$$(`${cl} .lm-src-here li`)).length === 2,
        'one left Moodle (leaves at the next sync), two added here (stay)',
      );
      ok(
        /1 left Moodle/.test(await text(page, `${cl} .lm-src-left h2`)) && /2 added here/.test(await text(page, `${cl} .lm-src-here h2`)),
        'each group says so',
      );
      ok(!!(await page.$(`${cl} .lm-sync-now`)), 'Sync now at the top of people');
      await fits(page, 'the class list, people before a sync', 'lms-classlist-people-before');
      ok(
        /Apply Moodle’s list: 2 join, 1 leaves/.test(await text(page, `${cl} .lm-sync-now`)),
        'Sync now names what it applies (review 2 S2-R2-02): 2 join, 1 leaves',
      );
      ok((await page.$$(`${cl} .lm-src-join li`)).length === 2, 'people: the two who join from Moodle');
      await page.click(`${cl} [data-view="compare"]`);
      await page.waitForSelector(`${cl} .lm-apply`, { timeout: 10000 });
      // review 2 S2-R2-02 / S1-R2-03: the course's list moves between the preview and Apply → nothing applied, the new plan shown
      const gone = fake.lms.members.find(m => m.status === 'Inactive');
      gone.status = 'Active';
      await page.click(`${cl} .lm-apply`);
      ok(
        await until(page, s => /changed since you looked/.test(document.querySelector(s)?.textContent || ''), `${cl} .ia-err`),
        'Apply after the list moved: “changed since you looked”, nothing applied',
      );
      ok(
        await until(page, s => !document.querySelector(s + ' .lm-left') && !!document.querySelector(s + ' .lm-joined'), cl),
        'the new comparison: nobody leaves now',
      );
      ok(
        (await fake.client(P.teacher).classGetSpace({ tenantId: T, classId: demo.classId })).members.some(
          m => m.personId === P.learners[3],
        ),
        'the server applied nothing',
      );
      gone.status = 'Inactive';
      await page.click(`${cl} .lm-apply`);
      ok(await until(page, s => !!document.querySelector(s + ' .lm-left'), cl), 'moved back: the leave shown again, not applied');
      await page.click(`${cl} .lm-apply`);
      ok(await until(page, s => /Everyone matches/.test(document.querySelector(s)?.textContent || ''), cl), 'Apply: everyone matches now');
      const space = await fake.client(P.teacher).classGetSpace({ tenantId: T, classId: demo.classId });
      ok(
        space.members.some(m => m.personId === L.DEMO_LMS.joiner) && !space.members.some(m => m.personId === P.learners[3]),
        'the server: the joiner is in the class, the one who left is not',
      );
      await page.click(`${cl} [data-view="auto"]`);
      await page.waitForSelector(`${cl} #lm-auto`, { timeout: 5000 });
      const at = await page.$$eval(`${cl} .lm-log li`, l => l.map(e => Date.parse(e.dataset.at)));
      ok(at.length === 3, 'automatic: the log of three syncs');
      ok(
        at.every(Number.isFinite) && at.every((x, i) => i === 0 || at[i - 1] >= x),
        'newest first: the sync just applied at the top (review 1 S2-09)',
      );
      await page.click(`${cl} #lm-auto`);
      ok(
        await until(page, s => document.querySelector(s)?.checked === true, `${cl} #lm-auto`),
        'the switch: the list follows the platform',
      );
      ok(
        (await fake.client(P.teacher).integLtiClassStatus({ tenantId: T, classId: demo.classId })).rosterSync === true,
        'the server keeps it on',
      );
      await fits(page, 'the class list, automatic', 'lms-classlist-auto');
      await page.click(`${cl} [data-view="people"]`);
      ok(await until(page, s => !!document.querySelector(s), `${cl} .lm-src-both`), 'people: grouped by where they come from');
      ok(
        !!(await page.$(`${cl} .lm-src-here`)) && !(await page.$(`${cl} .lm-src-left`)) && !!(await page.$(`${cl} .lm-src-lms`)),
        'after the sync: added here stay, no one left; on the platform not yet in Noema',
      );
      ok(
        (await page.$eval(`${cl} .lm-sync-now`, b => b.disabled)) && /nothing to apply/.test(await text(page, `${cl} .lm-sync-now`)),
        'Sync now: nothing to apply, so it is not offered',
      );
      await fits(page, 'the class list, people', 'lms-classlist-people');
      ok(
        (await go(page, '#/inst', 'noema-inst-home')) && (await go(page, `#/inst/lms/class/${demo.classId}`, `${cl} .lm-src-both`)),
        'the view chosen is kept on this device',
      );

      ok(
        await go(page, `#/inst/grades/class/${demo.classId}`, '.lm-marks .lm-resend'),
        'the gradebook: grades back to Moodle, Send again for the refused ones of a column',
      );
      // each cell its own mark, in the column of the work the platform keeps (review 1 S2-05)
      ok(
        !!(await page.$('[data-learner] td[data-lti] [data-mark="sent"]')) &&
          !!(await page.$('[data-learner] td[data-lti] [data-mark="failed"]')) &&
          !!(await page.$('[data-learner] td[data-lti] [data-mark="waiting"]')),
        'marks in the cells of the work’s column: sent, waiting, refused',
      );
      ok(/Fractions → Moodle/.test(await text(page, 'thead')), 'the column named: the work → Moodle');
      ok(!(await page.$('td:not([data-lti]) [data-mark]')), 'no mark beside the final grade');
      await fits(page, 'the gradebook with its marks', 'lms-gradebook-marks');
      const failedRow = await page.$eval(
        '[data-learner] td[data-lti] [data-mark="failed"]',
        e => e.closest('[data-learner]').dataset.learner,
      );
      await page.click(`[data-learner="${failedRow}"] .lm-failed summary`);
      ok(
        await until(
          page,
          s => /Moodle answered 422/.test(document.querySelector(s)?.textContent || ''),
          `[data-learner="${failedRow}"] .lm-answer`,
        ),
        'a refused one opens to the platform’s answer',
      );
      await fits(page, 'a refused grade opened', 'lms-gradebook-refused');
      await page.click(`[data-learner="${failedRow}"] .lm-resend-one`);
      ok(
        await until(page, s => !!document.querySelector(s), `[data-learner="${failedRow}"] td[data-lti] [data-mark="waiting"]`),
        'Send again for that learner: their grade waits again',
      );
      const st = await fake.client(P.teacher).integLtiClassStatus({ tenantId: T, classId: demo.classId });
      ok(
        st.scores.filter(x => x.status === 'failed').every(x => x.learnerId !== failedRow),
        'the server: that learner’s grade queued',
      );
      await ctx.close();
    }

    // a learner's first launch, through #/lti
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: L.DEMO_LMS.newcomer, hash: '#/inst' });
      await page.evaluate(() => {
        window.NoemaCore.cloud.adoptSession = t => {
          window.__adopted = t;
          return Promise.resolve();
        };
      });
      await page.evaluate(
        ([t, l]) => {
          location.hash = `#/lti?tenant=${t}&launch=${l}&access_token=AT&refresh_token=RT-secret&expires_at=1&token_type=bearer`;
        },
        [T, lms.learnerLaunch],
      );
      ok(
        await page.waitForSelector('noema-inst-lms-launch .lm-welcome', { timeout: 20000 }).then(
          () => true,
          () => false,
        ),
        '#/lti opens the launch: a welcome, the first time',
      );
      ok((await page.evaluate(() => window.__adopted)) === 'RT-secret', 'the handed-over session is adopted');
      ok(!(await page.evaluate(() => location.href)).includes('RT-secret'), 'the tokens left the address');
      ok(/Back to the course/.test(await text(page, 'noema-inst-lms-launch')), 'Back to the course');
      // review 1 S2-12: the learner's own title, and what the platform shared (name, e-mail, role)
      const welcome = await text(page, 'noema-inst-lms-launch .lm-welcome');
      ok(/Welcome to your course in Noema/.test(welcome), 'the learner’s welcome title: ' + welcome.slice(0, 60));
      ok(
        /What Moodle shared with Noema/.test(welcome) &&
          welcome.includes(L.DEMO_LMS.newcomerName) &&
          /gia\.nikolaou@/.test(welcome) &&
          /Learner/.test(welcome),
        'the welcome says what Moodle shared: name, e-mail, role',
      );
      await fits(page, 'the welcome', 'lms-launch-welcome');
      // the platform opened Noema in a window of its own (not in its frame): Start carries where it came from
      const startHref = (await page.getAttribute('noema-inst-lms-launch .lm-start', 'href')) || '';
      ok(
        new RegExp(`[?&]lti=${lms.learnerLaunch}$`).test(startHref) && !/from=|https/.test(startHref),
        'Start carries the launch’s id only, never an address (review 2 S2-R2-06)',
      );
      await page.click('noema-inst-lms-launch .lm-start');
      ok(
        await page.waitForSelector('noema-inst-class-space', { timeout: 20000 }).then(
          () => true,
          () => false,
        ),
        'Start opens the class',
      );
      ok(
        await until(
          page,
          s => /From Moodle · grades go back there/.test(document.querySelector(s)?.textContent || ''),
          'noema-inst-area .ia-origin',
        ),
        'the class says where the tab came from (the owner’s C)',
      );
      const ico = await page.$eval('noema-inst-area .ia-origin svg', e => e.getBoundingClientRect().height).catch(() => 999);
      ok(ico <= 24, `the line's icon is a small line icon (${Math.round(ico)} px high)`);
      const back = await page.$('noema-inst-area .ia-origin a');
      ok(
        back &&
          /Back to Moodle/.test(await back.textContent()) &&
          (await back.getAttribute('href')) === L.DEMO_LMS.issuer + '/course/view.php?id=101',
        'Back to Moodle leads to the course',
      );
      // for the session: another screen of the tab keeps the line; an address that is not https is never taken
      await go(page, '#/inst', 'noema-inst-area .ia-outlet');
      ok(!!(await page.$('noema-inst-area .ia-origin')), 'the line stays on the tab’s other screens');
      await fits(page, 'the origin line', 'lms-origin');
      await ctx.close();
    }
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
      await go(page, '#/inst?from=' + encodeURIComponent('javascript:alert(1)'), 'noema-inst-area .ia-outlet');
      ok(!(await page.$('noema-inst-area .ia-origin')), 'an address that is not https is never shown');
      // review 2 S2-R2-06: a crafted link cannot plant a "Back to Moodle" that leads elsewhere
      await go(
        page,
        `#/inst/class/${demo.classId}?from=` + encodeURIComponent('https://moodle.attacker.example/login'),
        'noema-inst-area .ia-outlet',
      );
      await go(page, '#/inst', 'noema-inst-area .ia-outlet');
      ok(!(await page.$('noema-inst-area .ia-origin')), 'a forged ?from= https address plants no line');
      await go(page, `#/inst/class/${demo.classId}?lti=ll_never_taken`, 'noema-inst-area .ia-outlet');
      ok(!(await page.$('noema-inst-area .ia-origin')), 'a launch this browser never took shows no line');
      await ctx.close();
    }
    // the teacher's new tab: the launch page hands the platform to the tab it opens, which shows the line (once)
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
      await page.evaluate(
        ([id, l]) => {
          localStorage.setItem('noema-lti:handoff:' + id, JSON.stringify({ ...l, at: Date.now() }));
        },
        ['ll_tab', { url: L.DEMO_LMS.issuer + '/course/view.php?id=101', issuer: L.DEMO_LMS.issuer, grades: false }],
      );
      await go(page, `#/inst/class/${demo.classId}?lti=ll_tab`, 'noema-inst-area .ia-origin');
      ok(
        /From Moodle/.test(await text(page, 'noema-inst-area .ia-origin')) &&
          !/grades/.test(await text(page, 'noema-inst-area .ia-origin')),
        'a hand-off from the launch page: “From Moodle”, without “grades go back” when the course takes none',
      );
      ok((await page.evaluate(() => localStorage.getItem('noema-lti:handoff:ll_tab'))) === null, 'the hand-off is taken once');
      await ctx.close();
    }

    // a teacher's pick of content
    {
      const ctx = await sized(w);
      let posted = '';
      await ctx.route(/deep-link-return/, async route => {
        posted = route.request().postData() || '';
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<p>sent</p>' });
      });
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
      const lp = 'noema-inst-lms-launch';
      ok(await go(page, `#/inst/lms/launch?launch=${lms.teacherPick}`, `${lp} .lm-pick`), 'the pick: what can be added');
      ok((await page.$$(`${lp} .lm-pick`)).length === 2, 'the class and its published work');
      await page.click(`${lp} .lm-pick[data-pick="${demo.assignmentId}"]`);
      ok(await until(page, s => /Fractions/.test(document.querySelector(s)?.textContent || ''), `${lp} .lm-preview h2`), 'its preview');
      ok((await page.inputValue(`${lp} #lm-points`)) === '20', 'its points: the work’s');
      await page.click(`${lp} .lm-choose`);
      ok(/Add 1 to Moodle/.test(await text(page, `${lp} .lm-add`)), 'chosen: Add 1 to Moodle');
      await fits(page, 'the pick with its preview', 'lms-pick');
      await page.click(`${lp} .lm-add`);
      ok(await until(page, () => /sent/.test(document.body.textContent || '')), 'Add posts the answer to the platform’s form');
      ok(/^JWT=ey/.test(posted), 'with the signed answer');
      await ctx.close();
    }
  }

  console.log('— 2 · five languages');
  {
    g.width = 320;
    const fake = F.fakeInstitutions();
    const demo = await F.seedDemoSchool(fake);
    await L.seedDemoLms(fake, demo);
    for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
      const ctx = await sized(320);
      const page = await openInst(ctx, url, { fake, person: demo.people.owner, hash: '#/inst', lang });
      ok(await go(page, '#/inst/lms', 'noema-inst-lms-home [data-platform]'), `${lang}: the platforms`);
      await noKeys(page, `${lang}: the platforms`);
      ok(await go(page, '#/inst/lms/connect', 'noema-inst-lms-connect .lm-steps'), `${lang}: connect`);
      await page.click('noema-inst-lms-connect [data-kind="canvas"]');
      await wait(300);
      await noKeys(page, `${lang}: connect, copy`);
      await page.click('noema-inst-lms-connect .lm-steps [data-step="paste"]');
      await wait(300);
      await noKeys(page, `${lang}: connect, paste`);
      // review 1 S2-18: a field is named in the interface's language; in another than English, Canvas's own English name beside it
      const label = await text(page, 'noema-inst-lms-connect label[for="lm-f-issuer"]');
      const own = await page.$('noema-inst-lms-connect .lm-own [lang="en"]');
      ok(
        lang === 'en' ? /canvas\.instructure\.com/.test(label) && !own : !/instructure/.test(label) && !!own,
        `${lang}: the issuer's field named “${label}”${own ? ' with Canvas’s own name' : ''}`,
      );
      await fits(page, `${lang}: connect, paste`, `lms-connect-paste-${lang}`);
      ok(await go(page, `#/inst/lms/class/${demo.classId}`, 'noema-inst-lms-classlist .ia-views'), `${lang}: the class list`);
      await wait(600);
      await noKeys(page, `${lang}: the class list`);
      if (lang !== 'en') await shot(page, `lms-classlist-${lang}`);
      await ctx.close();
    }
  }

  await browser.close();
  g.end();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
