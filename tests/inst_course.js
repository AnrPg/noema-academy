/* Gate of the courses and timetable screens of phase 4 (docs/adr/078, 080, 081, 085; UI brief of phase 4): every screen
   and every view it toggles in a real browser over noema-api in memory (tests/inst_harness.js), on the course demo
   (src/composition/inst-course-seed.ts).
     1 · the main actions, on a phone (390 × 844): the owner approves and publishes the course waiting in the library; the
         teacher copies Maths B to Physics for the autumn with the checklist, moves a step of the syllabus in its overlay,
         makes a group in its overlay and has the app propose groups and uses them, connects the calendar link, starts a
         live lesson and asks a question that a learner answers, then shows the answers (bars, on the board too), takes the
         roll and saves it, opens the check-in QR that a learner checks in with, and records an excuse; a guardian
         connects their calendar link in the Family space;
     2 · every screen and view at 320 × 720, 390 × 844 and 1280 × 800 for the person it is for: drawn, nothing scrolls
         sideways, and (at 320 and 1280) axe finds no serious or critical violation (WCAG 2.2 AA);
     3 · where the screens are: the library's tile on the Teaching page and the Timetable section in the workspace, the class page's
         links to its course screens, the timetable in the learner's Classes and the Family space;
     4 · the words of the screens in en, el, ru, de, fr: no key, nothing left in English.
   Usage: node tests/inst_course.js [prepared-repo-dir]   SHOTS=<dir>: a phone and a computer screenshot of each screen's
   default view (device scale 1) */
const path = require('path'),
  fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const H0 = require('./inst_harness');
const { wait } = H0;
/** a page as this person; once more when the app is slow to boot on a busy machine */
const openInst = (ctx, url, o) =>
  H0.openInst(ctx, url, o).catch(e => {
    console.log('     (booting again: ' + e.message.split('\n')[0] + ')');
    return H0.openInst(ctx, url, o);
  });
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0,
  n = 0;
const ok = (c, m) => {
  n++;
  console.log((c ? '  ✅ ' : '  ❌ ') + m);
  if (!c) fails++;
};
const SIZES = { narrow: { width: 320, height: 720 }, phone: { width: 390, height: 844 }, computer: { width: 1280, height: 800 } };

/** the serious and critical violations axe finds in the page's main (WCAG 2.2 AA) */
async function axe(page) {
  await wait(600);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  return res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
}
// phase-4 review S3-10: the page and every control of the screen fit, and the open section is lit (tests/inst_harness.js fits)
const noSideways = page => require('./inst_harness').fits(page);
const go = async (page, hash, sel) => {
  await page.evaluate(h => {
    location.hash = h;
  }, hash);
  return page.waitForSelector(sel, { timeout: 40000 }).then(
    () => true,
    () => false,
  );
};
const seen = (page, sel, timeout = 15000) =>
  page.waitForSelector(sel, { timeout }).then(
    () => true,
    () => false,
  );
const until = (page, fn, arg, timeout = 15000) =>
  page.waitForFunction(fn, arg, { timeout }).then(
    () => true,
    () => false,
  );
const text = (page, sel = 'main') => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ')).catch(() => '');
const has = (page, sel, re) => until(page, ([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent || ''), [sel, re.source]);
const press = (page, sel) =>
  page.click(sel, { timeout: 10000 }).then(
    () => true,
    e => {
      console.log('     ' + e.message.split('\n')[0]);
      return false;
    },
  );

(async () => {
  const url = await appUrl(ROOT);
  const F = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const S = await import(pathToFileURL(path.join(SRC, 'composition/inst-course-seed.ts')).href);
  const fake = F.fakeInstitutions();
  const demo = await S.seedCourseDemo(fake);
  const P = demo.people,
    C = demo.classId,
    L0 = P.learners[0];
  const browser = await chromium.launch();
  // the device's clock at the server's (the fake's day, Monday 1 February 2027): the screens start from the device's today
  const ctxOf = async size => {
    const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 1 });
    await ctx.clock.setSystemTime(fake.now());
    return ctx;
  };
  const H = {
    library: '#/inst/course/library',
    timetable: '#/inst/course/timetable',
    copy: `#/inst/class/${C}/copy`,
    syllabus: `#/inst/class/${C}/syllabus`,
    groups: `#/inst/class/${C}/groups`,
    live: `#/inst/class/${C}/live`,
    board: `#/inst/class/${C}/live/board`,
    attendance: `#/inst/class/${C}/attendance`,
  };
  const T = tag => 'noema-inst-course-' + tag;

  console.log('— 1 · the main actions, 390 × 844');
  let checkIn = null;
  {
    const ctx = await ctxOf('phone');
    const owner = await openInst(ctx, url, { fake, person: P.owner });
    ok(
      await go(owner, H.library, `${T('library')} [data-item="${demo.items.waiting}"]`),
      'library: the course waiting for approval is listed',
    );
    ok(await press(owner, `${T('library')} [data-item="${demo.items.waiting}"] button:has-text("Approve")`), 'library: Approve');
    ok(await seen(owner, `${T('library')} [data-item="${demo.items.waiting}"][data-status="approved"]`), 'library: approved');
    ok(await press(owner, `${T('library')} [data-item="${demo.items.waiting}"] button:has-text("Publish")`), 'library: Publish');
    ok(await seen(owner, `${T('library')} [data-item="${demo.items.waiting}"][data-status="published"]`), 'library: published');
    await owner.click(`${T('library')} [data-filter="published"]`);
    ok(
      await until(
        owner,
        t =>
          document.querySelectorAll(`${t} [data-item]`).length === 2 &&
          document.querySelectorAll(`${t} [data-status="published"]`).length === 2,
        T('library'),
      ),
      'library: the Published filter shows the two published (another teacher’s draft is never there)',
    );
    await owner.close();

    const teacher = await openInst(ctx, url, { fake, person: P.teacher });
    // copy Maths B into Physics for the autumn, without its plans
    ok(await go(teacher, H.copy, `${T('copy')} input[name="part"]`), 'copy: the checklist');
    // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
    {
      const kb = await require('./inst_harness').keyboardHere(teacher);
      ok(!kb.length, 'copy: by keyboard, Tab, Enter, Escape' + (kb.length ? ' — ' + kb.join('; ') : ''));
    }
    await teacher.selectOption(`${T('copy')} select[name="toClassId"]`, demo.physicsId);
    await until(teacher, ([t, id]) => [...document.querySelectorAll(`${t} select[name="toTermId"] option`)].some(o => o.value === id), [
      T('copy'),
      demo.terms.autumn,
    ]);
    await teacher.selectOption(`${T('copy')} select[name="toTermId"]`, demo.terms.autumn);
    await teacher.uncheck(`${T('copy')} input[name="part"][value="plans"]`);
    ok(await has(teacher, T('copy'), /Autumn 2027/), 'copy: the dates line names the new term');
    ok(await press(teacher, `${T('copy')} button[type="submit"]`), 'copy: Copy');
    ok(await seen(teacher, `${T('copy')} a[href*="${demo.physicsId}"]`), 'copy: done, with a link to Physics');
    const space = (await fake.client(P.teacher).classGetSpace({ tenantId: demo.school.id, classId: demo.physicsId })).roadmaps ?? [];
    ok(
      space.some(r => r.roadmapId === 'cfractions01'),
      'copy: Physics follows the Roadmap Fractions now',
    );

    // the syllabus: move the second step
    ok(await go(teacher, H.syllabus, `${T('syllabus')} [data-step="s-step-2"] button`), 'syllabus: the dated list with ✎');
    await teacher.click(`${T('syllabus')} [data-step="s-step-2"] button`);
    ok(await seen(teacher, `${T('syllabus')} noema-dialog input[name="on"]`), 'syllabus: the edit overlay');
    await teacher.fill(`${T('syllabus')} noema-dialog input[name="on"]`, '2027-02-10');
    await teacher.click(`${T('syllabus')} noema-dialog button[type="submit"]`);
    ok(
      (await until(teacher, async () => true)) &&
        (await until(teacher, t => /10/.test(document.querySelector(`${t} [data-step="s-step-2"] b`)?.textContent || ''), T('syllabus'))),
      'syllabus: the step moved to the 10th',
    );
    const syl = await fake.client(P.teacher).planGetSyllabus({ tenantId: demo.school.id, classId: C });
    ok(syl.syllabi[0]?.steps.find(s => s.stepId === 's-step-2')?.on === '2027-02-10', 'syllabus: saved on the server');

    // groups: a new group in the overlay, then proposed ones used
    ok(await go(teacher, H.groups, `${T('groups')} [data-group]`), 'groups: the groups now');
    ok(await press(teacher, `${T('groups')} button:has-text("New group")`), 'groups: New group');
    ok(await seen(teacher, `${T('groups')} noema-dialog .co-cols`), 'groups: the overlay with two columns');
    const adds = await teacher.$$(`${T('groups')} noema-dialog .co-col:last-child button`);
    for (const b of adds.slice(0, 2)) await b.click();
    await teacher.fill(`${T('groups')} noema-dialog input[name="name"]`, 'Table 2');
    await teacher.click(`${T('groups')} noema-dialog button[type="submit"]`);
    ok(await has(teacher, T('groups'), /Table 2/), 'groups: Table 2 is made');
    await teacher.click(`${T('groups')} [role="tab"]:nth-child(2)`);
    ok(await press(teacher, `${T('groups')} button:has-text("Propose")`), 'groups: Propose');
    ok(await seen(teacher, `${T('groups')} [data-proposed]`), 'groups: proposed groups, each with its reason');
    ok(await press(teacher, `${T('groups')} button:has-text("Use these")`), 'groups: Use these');
    ok(
      await until(
        teacher,
        t => document.querySelectorAll(`${t} [data-group]`).length >= 2 && !/Table 2/.test(document.querySelector(t)?.textContent || ''),
        T('groups'),
      ),
      'groups: the proposed groups replace the ones before',
    );

    // the calendar link
    ok(await go(teacher, H.timetable, `${T('timetable')} .co-week`), 'timetable: the week grid');
    ok(await press(teacher, `${T('timetable')} .co-feed button:has-text("Connect my calendar")`), 'calendar link: Connect');
    ok(await seen(teacher, `${T('timetable')} .co-feed code`), 'calendar link: the secret address shows');
    ok(/^webcal:|^https:/.test(await text(teacher, `${T('timetable')} .co-feed code`)), 'calendar link: a webcal or https address');

    // live: start, ask, a learner answers, reveal; the board
    ok(await go(teacher, H.live, `${T('live')} form button[type="submit"]`), 'live: the start form');
    await teacher.fill(`${T('live')} input[name="url"]`, 'https://meet.example.org/maths-b');
    await teacher.click(`${T('live')} form button[type="submit"]`);
    ok(await seen(teacher, `${T('live')} .ic-code`), 'live: the control view with its join code');
    await teacher.click(`${T('live')} button:has-text("Ask a question")`);
    await teacher.fill(`${T('live')} textarea[name="prompt"]`, 'What is half of 8?');
    await teacher.fill(`${T('live')} textarea[name="options"]`, '2\n4\n6');
    await teacher.fill(`${T('live')} input[name="correct"]`, '2');
    await teacher.click(`${T('live')} form button[type="submit"]`);
    ok(await has(teacher, T('live'), /What is half of 8\?/), 'live: the question is open');
    const lctx = await ctxOf('phone');
    const learner = await openInst(lctx, url, { fake, person: L0 });
    ok(await go(learner, H.live, `${T('live')} button:has-text("Join")`), 'live, learner: Join');
    await learner.click(`${T('live')} button:has-text("Join")`);
    ok(await seen(learner, `${T('live')} .co-marks button:has-text("4")`), 'live, learner: the options as buttons');
    await learner.click(`${T('live')} .co-marks button:has-text("4")`);
    ok(await has(learner, T('live'), /You answered: 4/), 'live, learner: my answer');
    ok(await has(teacher, T('live'), /Answers: 1 of 1/, 20000), 'live: the answer counted');
    await teacher.click(`${T('live')} [data-view="grid"]`);
    ok(await seen(teacher, `${T('live')} .co-tile[data-state="answered"]`), 'live: who answered (grid)');
    await teacher.click(`${T('live')} [data-view="bars"]`);
    await teacher.click(`${T('live')} button:has-text("Show answers")`);
    ok(await seen(teacher, `${T('live')} .co-bar[data-right]`), 'live: the bars, the right one marked');
    ok(await seen(learner, `${T('live')} .co-bar`, 20000), 'live, learner: the bars once shown');
    await learner.close();
    await lctx.close();
    ok(await go(teacher, H.board, `${T('board')} .co-qr .co-qr-img`), 'board: the QR to join');
    ok(await seen(teacher, `${T('board')} .co-bar`), 'board: the bars');

    // attendance: the roll, the check-in QR, a learner checks in, an excuse
    ok(await go(teacher, H.attendance, `${T('attendance')} [data-learner]`), 'attendance: the tap list');
    await teacher.click(`${T('attendance')} [data-learner="${P.learners[5]}"] [data-set="absent"]`);
    await teacher.click(`${T('attendance')} [data-learner="${P.learners[4]}"] [data-set="late"]`);
    ok(await press(teacher, `${T('attendance')} button:has-text("Save attendance")`), 'attendance: Save');
    await wait(800);
    const day = await fake
      .client(P.teacher)
      .classGetAttendance({ tenantId: demo.school.id, classId: C, from: '2027-01-31T12:00:00Z', to: '2027-02-01T23:00:00Z' });
    ok(
      day.marks.some(m => m.learnerId === P.learners[5] && m.mark === 'absent') &&
        day.marks.some(m => m.learnerId === P.learners[4] && m.mark === 'late'),
      'attendance: saved on the server',
    );
    await teacher.click(`${T('attendance')} [data-view="qr"]`);
    ok(await press(teacher, `${T('attendance')} button:has-text("Show the QR")`), 'attendance: Show the QR');
    ok(await seen(teacher, `${T('attendance')} .co-qr .co-qr-img`), 'attendance: the check-in QR and its code');
    checkIn = await teacher.evaluate(t => {
      const svg = document.querySelector(`${t} .co-qr .co-qr-img`);
      return { code: document.querySelector(`${t} .co-big`)?.textContent?.trim() ?? '', link: svg?.getAttribute('data-link') ?? '' };
    }, T('attendance'));
    ok(/^[a-z0-9]{8}$/i.test(checkIn.code), 'attendance: an eight-character code');
    const kctx = await ctxOf('phone');
    const k = await openInst(kctx, url, { fake, person: P.learners[3] });
    const lessonId = (
      await fake
        .client(P.teacher)
        .classGetAttendance({ tenantId: demo.school.id, classId: C, from: '2027-01-31T12:00:00Z', to: '2027-02-01T23:00:00Z' })
    ).lessons?.find(l => l.checkInUntil)?.id;
    ok(
      await go(k, `#/inst/class/${C}/checkin?lesson=${lessonId ?? ''}&code=${checkIn.code}`, `${T('checkin')} form`),
      'check-in: the learner’s page, the code filled in',
    );
    await k.click(`${T('checkin')} button[type="submit"]`);
    ok(await has(k, T('checkin'), /Checked in/), 'check-in: done');
    await k.close();
    await kctx.close();
    ok(
      await until(teacher, t => !/\b4 of 6\b|\b0 of 6\b/.test(document.querySelector(t)?.textContent || ''), T('attendance')),
      'attendance: the count of checked in moves',
    );
    await teacher.click(`${T('attendance')} [data-view="summary"]`);
    ok(await seen(teacher, `${T('attendance')} .co-table`), 'attendance: the week’s summary');
    ok(await press(teacher, `${T('attendance')} button:has-text("Record an excuse")`), 'attendance: Record an excuse');
    await teacher.selectOption(`${T('attendance')} noema-dialog select[name="learnerId"]`, P.learners[5]);
    await teacher.click(`${T('attendance')} noema-dialog button[type="submit"]`);
    await wait(800);
    const mine = await fake.client(P.teacher).classGetAttendance({ tenantId: demo.school.id, classId: C, learnerId: P.learners[5] });
    ok(
      mine.marks.some(m => m.status === 'excused'),
      'attendance: the absence is excused',
    );
    ok(await has(teacher, T('attendance'), /Excused/), 'attendance: the week shows it excused');
    await teacher.close();

    const guardian = await openInst(ctx, url, { fake, person: P.guardian });
    ok(await go(guardian, H.timetable, `${T('timetable')} .co-feed`), 'family: the calendar link card');
    ok(await press(guardian, `${T('timetable')} .co-feed button:has-text("Connect my calendar")`), 'family: Connect');
    ok(await seen(guardian, `${T('timetable')} .co-feed code`), 'family: the address shows');
    await guardian.close();
    await ctx.close();
  }

  console.log('— 2 · every screen and view at 320, 390 and 1280 px');
  const VIEWS = [
    { what: 'library', who: P.owner, hash: H.library, sel: `${T('library')} [data-item]`, shot: 'library' },
    { what: 'copy to a new term', who: P.teacher, hash: H.copy, sel: `${T('copy')} input[name="part"]`, shot: 'copy' },
    { what: 'syllabus', who: P.teacher, hash: H.syllabus, sel: `${T('syllabus')} [data-step]`, shot: 'syllabus' },
    {
      what: 'syllabus, edit overlay',
      who: P.teacher,
      hash: H.syllabus,
      sel: `${T('syllabus')} [data-step]`,
      then: async p => {
        await p.click(`${T('syllabus')} [data-step] button`);
        return seen(p, `${T('syllabus')} noema-dialog input[name="on"]`);
      },
    },
    { what: 'syllabus, learner', who: L0, hash: H.syllabus, sel: `${T('syllabus')} [data-step]` },
    { what: 'timetable, classes (admin)', who: P.owner, hash: H.timetable, sel: `${T('timetable')} .co-table`, shot: 'timetable' },
    { what: 'timetable, week', who: P.teacher, hash: H.timetable, sel: `${T('timetable')} .co-week`, shot: 'timetable-week' },
    {
      what: 'timetable, day',
      who: P.teacher,
      hash: H.timetable,
      sel: `${T('timetable')} .co-week`,
      then: async p => {
        await p.click(`${T('timetable')} [data-view="day"]`);
        return seen(p, `${T('timetable')} section[data-view="day"] .co-ev`);
      },
    },
    { what: 'timetable, learner', who: L0, hash: H.timetable, sel: `${T('timetable')} .co-week` },
    { what: 'calendar link, guardian', who: P.guardian, hash: H.timetable, sel: `${T('timetable')} .co-feed` },
    { what: 'groups', who: P.teacher, hash: H.groups, sel: `${T('groups')} [data-group]`, shot: 'groups' },
    {
      what: 'groups, overlay',
      who: P.teacher,
      hash: H.groups,
      sel: `${T('groups')} [data-group]`,
      then: async p => {
        await p.click(`${T('groups')} [data-group] button`);
        return seen(p, `${T('groups')} noema-dialog .co-cols`);
      },
    },
    {
      what: 'groups, make them for me',
      who: P.teacher,
      hash: H.groups,
      sel: `${T('groups')} [data-group]`,
      then: async p => {
        await p.click(`${T('groups')} [role="tab"]:nth-child(2)`);
        await p.click(`${T('groups')} button:has-text("Propose")`);
        return seen(p, `${T('groups')} [data-proposed]`);
      },
    },
    { what: 'live, teacher', who: P.teacher, hash: H.live, sel: `${T('live')} .ic-code`, shot: 'live-teacher' },
    {
      what: 'live, teacher, grid',
      who: P.teacher,
      hash: H.live,
      sel: `${T('live')} .ic-code`,
      then: async p => {
        await p.click(`${T('live')} [data-view="grid"]`);
        return seen(p, `${T('live')} .co-tiles`);
      },
    },
    { what: 'live, learner', who: P.learners[1], hash: H.live, sel: `${T('live')} button:has-text("Join")`, shot: 'live-learner' },
    { what: 'live, board', who: P.teacher, hash: H.board, sel: `${T('board')} .co-qr .co-qr-img`, shot: 'live-board' },
    { what: 'attendance, roll call', who: P.teacher, hash: H.attendance, sel: `${T('attendance')} [data-learner]`, shot: 'attendance' },
    {
      what: 'attendance, QR',
      who: P.teacher,
      hash: H.attendance,
      sel: `${T('attendance')} [data-learner]`,
      then: async p => {
        await p.click(`${T('attendance')} [data-view="qr"]`);
        return seen(p, `${T('attendance')} .co-qr, ${T('attendance')} button:has-text("Show the QR")`);
      },
    },
    {
      what: 'attendance, week',
      who: P.teacher,
      hash: H.attendance,
      sel: `${T('attendance')} [data-learner]`,
      then: async p => {
        await p.click(`${T('attendance')} [data-view="summary"]`);
        return seen(p, `${T('attendance')} .co-table`);
      },
    },
    { what: 'attendance, learner', who: L0, hash: H.attendance, sel: `${T('attendance')} h1`, shot: 'attendance-learner' },
    { what: 'check-in', who: L0, hash: `#/inst/class/${C}/checkin?lesson=x&code=abcd2345`, sel: `${T('checkin')} form`, shot: 'checkin' },
  ];
  for (const size of ['narrow', 'phone', 'computer']) {
    const ctx = await ctxOf(size);
    // one page at a time (a browser of many pages runs out of memory on a small machine)
    let current = null,
      page = null;
    const pageOf = async who => {
      if (current !== who) {
        if (page) await page.close();
        page = await openInst(ctx, url, { fake, person: who });
        current = who;
      }
      return page;
    };
    const look = async v => {
      await pageOf(v.who);
      const what = `${v.what} @${SIZES[size].width}`;
      let drawn = (await go(page, '#/inst', 'noema-inst-area')) && (await go(page, v.hash, v.sel));
      if (drawn && v.then) drawn = await v.then(page);
      const fits = await noSideways(page);
      const bad = size !== 'phone' ? await axe(page) : [];
      ok(drawn, `${what}: drawn`);
      ok(fits, `${what}: nothing scrolls sideways`);
      if (size !== 'phone') {
        for (const x of bad)
          console.log(
            `     ${x.id} (${x.impact}): ${x.nodes
              .slice(0, 3)
              .map(y => y.target.join(' '))
              .join(' | ')} — ${x.help}`,
          );
        ok(!bad.length, `${what}: axe finds no serious or critical violation`);
      }
      if (SHOTS && v.shot && size !== 'narrow') {
        fs.mkdirSync(SHOTS, { recursive: true });
        await require('./inst_harness').shot(page, path.join(SHOTS, `${v.shot}-${size}.png`));
      }
      if (v.then) await page.keyboard.press('Escape');
    };
    for (const v of VIEWS)
      // a page that crashed (a busy machine short of memory) is opened once more
      await look(v).catch(async e => {
        console.log(`     (${v.what}: ${e.message.split('\n')[0]}; once more on a new page)`);
        current = null;
        page = null;
        await look(v);
      });
    await ctx.close();
  }

  console.log('— 3 · where the screens are');
  {
    const ctx = await ctxOf('computer');
    const teacher = await openInst(ctx, url, { fake, person: P.teacher });
    ok(await go(teacher, `#/inst/class/${C}`, 'noema-inst-class-space .ic-course'), 'the class page: a row of links to its course screens');
    const links = await teacher.$$eval('noema-inst-class-space .ic-course a', as => as.map(a => a.getAttribute('href')));
    ok(
      ['/syllabus', '/live', '/attendance', '/groups'].every(s => links.some(h => h.endsWith(s))),
      'the class page: syllabus, live lesson, attendance, groups',
    );
    await teacher.close();
    const owner = await openInst(ctx, url, { fake, person: P.owner });
    await go(owner, '#/inst', 'noema-inst-area');
    ok(/course\/timetable/.test(await owner.evaluate(() => document.body.innerHTML)), 'the workspace links the timetable (its section)');
    ok(await go(owner, '#/inst/teaching', 'main a[href$="course/library"]'), 'the Teaching page has the library’s tile');
    await owner.close();
    const learner = await openInst(ctx, url, { fake, person: L0 });
    await go(learner, '#/inst', 'noema-inst-area');
    ok(/course\/timetable/.test(await learner.evaluate(() => document.body.innerHTML)), 'the learner’s space links the timetable');
    await learner.close();
    const guardian = await openInst(ctx, url, { fake, person: P.guardian });
    await go(guardian, '#/inst', 'noema-inst-area');
    ok(/course\/timetable/.test(await guardian.evaluate(() => document.body.innerHTML)), 'the Family space links the calendar link');
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await ctxOf('computer');
    const page = await openInst(ctx, url, { fake, person: P.teacher, lang });
    for (const v of [
      { what: 'syllabus', hash: H.syllabus, sel: `${T('syllabus')} [data-step]` },
      { what: 'timetable', hash: H.timetable, sel: `${T('timetable')} .co-week` },
      { what: 'groups', hash: H.groups, sel: `${T('groups')} [data-group]` },
      { what: 'attendance', hash: H.attendance, sel: `${T('attendance')} [data-learner]` },
      { what: 'copy', hash: H.copy, sel: `${T('copy')} input[name="part"]` },
    ]) {
      await go(page, '#/inst', 'noema-inst-area');
      await go(page, v.hash, v.sel);
      await wait(300);
      const words = await page.$$eval('main h1, main h2, main legend, main label, main button, main th, main .ia-muted', es => [
        ...new Set(es.map(e => (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean)),
      ]);
      const keyLike = words.filter(w => /\binst\.[a-z]/.test(w));
      if (lang === 'en') english[v.what] = words;
      const same =
        lang === 'en'
          ? []
          : words.filter(
              w =>
                (english[v.what] || []).includes(w) &&
                /[a-z]{4}/i.test(w) &&
                !/^(Roadmap|Maths|Fractions|Table|Halves|Equivalent|Adding|Physics|Demo|Europe|Code|Absent)/.test(w) &&
                !/\d/.test(w),
            );
      ok(
        words.length > 3 && !keyLike.length && !same.length,
        `${lang}, ${v.what}: ${words.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
      );
    }
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
