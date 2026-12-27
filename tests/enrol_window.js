#!/usr/bin/env node
// Gate of plan U1-PROG (docs/adr/093, docs/adr/094): programmes, ECTS and course registration over the operation bus, in
// memory. The office keeps a catalogue of courses (ECTS in halves, prerequisites never in a circle) and programmes, offers
// classes as sections with their seats (an intake of S1-ENR), and sets the registration window, the capacity policy and
// the overbooking. A learner registers in a section only inside the window (the acceptance of the plan: outside it the
// refusal has an i18n'd reason code), with the prerequisites completed and within the ECTS of a term; two learners for the
// last seat: exactly one gets it; a full section refuses, waitlists or overbooks as the policy says; a learner drops in
// the drop period, never after. A course is completed when its section's enrolment ends graduated (U1-GRAD reads the
// progress). A CASE 1.1 package becomes a framework of learning outcomes, the same package again changes nothing. The
// tenant's switch `programmes`. Every command emits its event; every refusal has its words in five languages.
// With NOEMA_TEST_DATABASE_URL (and NOEMA_TEST_ADMIN_URL) the race for the last seat runs on postgres too.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));
const { IMF } = require(path.join(ROOT, 'tools/i18n/icu.js'));

let fails = 0,
  passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else {
    fails++;
    console.log('  ❌ ' + what);
  }
};

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleEnrolmentLifeOperations } = await src('features/enrolment/application/life.ts');
  const { handleProgrammeOperations } = await src('features/enrolment/application/programmes.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { handleLessonPlanOperations } = await src('features/planning/application/lesson.ts');
  const { catalogReader } = await src('features/pedagogy/application/catalog.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { REGISTRATION_RULES, CATALOGUE_RULES } = await src('contracts/programmes.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');
  const { BULK_BODY_OPERATIONS } = await src('interfaces/body.ts');

  const DAY = 86_400_000;
  // Monday 11 January 2027, 09:00 UTC (11:00 in Athens)
  let now = Date.UTC(2027, 0, 11, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => require('crypto').randomBytes(k);
  const cipher = ephemeralCipher();
  const registry = defaultRegistry();
  const bus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleEnrolmentLifeOperations(bus, { ...deps, random, cipher });
  handleProgrammeOperations(bus, { ...deps, cipher });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  const pedagogy = memoryPedagogyTx(memoryPedagogyCatalog(), outbox);
  handleLessonPlanOperations(bus, { transact: store.transact, catalog: pedagogy, reader: catalogReader(), now: clock, newId });

  const who = id => ({ principal: { id, kind: 'person', scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const commands = new Set(
    registry
      .list()
      .filter(d => d.kind === 'command')
      .map(d => d.name),
  );
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await call(op, input, asker);
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const data = r => (r.ok ? r.value.data : null);
  const arb = (comp, loc) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];

  /* a university: owner o; s works in the registry office; t teaches; l, m, x, y study */
  const tenantId = 'tn_uni00001';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      {
        id: tenantId,
        kind: 'university',
        name: 'Polytechnic',
        country: 'GR',
        status: 'active',
        enabled: true,
        maxMembers: 3000,
        structure: 'units',
        createdBy: 'o',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role] of [
    ['s', 'staff'],
    ['t', 'teacher'],
    ['l', 'learner'],
    ['m', 'learner'],
    ['x', 'learner'],
    ['y', 'learner'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = {};
  for (const k of ['phy101a', 'phy201a', 'thesis', 'chem']) cls[k] = data(await call('class.create_space', { tenantId, title: k }, 't')).id;
  // the classes are placed in the university's tree, where the office finds them
  const root = data(await call('org.create_unit', { tenantId, kind: 'school', name: 'Polytechnic' }, 'o'))?.id;
  for (const [k, classId] of Object.entries(cls))
    await call('org.create_unit', { tenantId, parentId: root, kind: 'class', name: k, classId }, 'o');
  ok(root && Object.values(cls).every(Boolean), 'setup: a university, its office, a teacher with four classes in its tree, four learners');

  /* 1 · the switch */
  ok(
    code(await run('org.set_feature', { tenantId, feature: 'programmes', enabled: false }, 'o')) === 'ok',
    'the owner switches programmes off',
  );
  ok(why(await run('enrol.list_courses', { tenantId }, 's')) === 'switched_off', 'off: its operations are refused (switched_off)');
  ok(code(await run('org.set_feature', { tenantId, feature: 'programmes', enabled: true }, 'o')) === 'ok', '… and on again');
  ok(FEATURE_OPERATIONS.programmes.includes('enrol.enrol_in_section'), 'the switch names its operations');

  /* 2 · the catalogue */
  ok(
    code(await run('enrol.define_course', { tenantId, code: 'PHY101', title: 'Mechanics', ects: 6 }, 't')) === 'auth.forbidden',
    'a teacher keeps no catalogue',
  );
  ok(
    why(await run('enrol.define_course', { tenantId, code: 'PHY101', title: 'Mechanics', ects: 6.3 }, 's')) !== 'ok',
    'ECTS come in halves',
  );
  const phy101 = data(await run('enrol.define_course', { tenantId, code: 'PHY101', title: 'Mechanics', ects: 6 }, 's'));
  ok(phy101?.id && phy101.ects === 6 && phy101.revision === 1, 'the office adds PHY101, 6 ECTS (CourseDefined)');
  ok(
    why(await run('enrol.define_course', { tenantId, code: 'PHY101', title: 'Again', ects: 5 }, 's')) === 'code_taken',
    'a code once in the catalogue',
  );
  const phy201 = data(
    await run('enrol.define_course', { tenantId, code: 'PHY201', title: 'Electromagnetism', ects: 7.5, prerequisites: [phy101.id] }, 's'),
  );
  ok(phy201?.prerequisites?.[0] === phy101.id, 'PHY201 (7.5 ECTS) builds on PHY101');
  ok(
    why(
      await run(
        'enrol.define_course',
        { tenantId, courseId: phy101.id, revision: 1, code: 'PHY101', title: 'Mechanics', ects: 6, prerequisites: [phy201.id] },
        's',
      ),
    ) === 'prerequisite_cycle',
    'prerequisites never make a circle',
  );
  const thesis = data(await run('enrol.define_course', { tenantId, code: 'THESIS', title: 'Thesis', ects: 25 }, 's'));
  const chem = data(await run('enrol.define_course', { tenantId, code: 'CHEM100', title: 'Chemistry', ects: 5 }, 's'));
  ok(data(await run('enrol.list_courses', { tenantId }, 'l'))?.courses?.length === 4, 'a learner reads the catalogue');
  ok(
    why(
      await run(
        'enrol.define_programme',
        {
          tenantId,
          code: 'BSC-PHY',
          name: 'Physics',
          ects: 240,
          courses: [
            { courseId: phy101.id, kind: 'compulsory' },
            { courseId: phy101.id, kind: 'elective' },
          ],
        },
        's',
      ),
    ) === 'course_twice',
    'a course is once in a programme',
  );
  const prog = data(
    await run(
      'enrol.define_programme',
      {
        tenantId,
        code: 'BSC-PHY',
        name: 'Physics',
        ects: 240,
        maxTermEcts: 30,
        courses: [phy101, phy201, thesis, chem].map(c => ({ courseId: c.id, kind: 'compulsory' })),
      },
      's',
    ),
  );
  ok(prog?.id && prog.maxTermEcts === 30, 'the office defines BSc Physics: 240 ECTS, at most 30 a term (ProgrammeDefined)');
  for (const p of ['l', 'm', 'x', 'y']) await run('enrol.admit_to_programme', { tenantId, programmeId: prog.id, personId: p }, 's');
  const again = await run('enrol.admit_to_programme', { tenantId, programmeId: prog.id, personId: 'l' }, 's');
  ok(data(again)?.status === 'already' && !again.value.receipt.events.length, 'admitted once (ProgrammeAdmitted, none the second time)');

  /* 3 · sections and settings */
  const sec = {};
  for (const [k, c, places] of [
    ['phy101a', phy101, 1],
    ['phy201a', phy201, 5],
    ['thesis', thesis, 5],
    ['chem', chem, 5],
  ]) {
    const r = await run('enrol.offer_section', { tenantId, classId: cls[k], courseId: c.id, places }, 's');
    sec[k] = data(r);
  }
  ok(
    sec.phy101a?.intakeId && sec.phy101a.places === 1,
    'the office offers the classes as sections; PHY101-A has one seat (SectionOffered)',
  );
  ok(
    code(await run('enrol.offer_section', { tenantId, classId: cls.chem, courseId: chem.id, places: 5 }, 't')) === 'auth.forbidden',
    'a teacher offers none',
  );

  /* 4 · the window: none, not open yet, open */
  const refused = await run('enrol.enrol_in_section', { tenantId, classId: cls.chem }, 'l');
  ok(why(refused) === 'window_unset' && refused.error.code === 'input.constraint', 'no window set: registration is closed (window_unset)');
  ok(
    why(
      await run(
        'enrol.set_registration_setting',
        { tenantId, key: 'enrolment.window', level: 'tenant', value: { opens: '2027-01-20', closes: '2027-01-10' } },
        's',
      ),
    ) === 'setting_invalid',
    'a window opens before it closes',
  );
  ok(
    code(
      await run(
        'enrol.set_registration_setting',
        {
          tenantId,
          key: 'enrolment.window',
          level: 'tenant',
          value: { opens: '2027-01-15', closes: '2027-01-29', dropUntil: '2027-02-05' },
        },
        's',
      ),
    ) === 'ok',
    'the office sets the term’s window (RegistrationSettingSet)',
  );
  ok(
    code(await run('enrol.set_registration_setting', { tenantId, key: 'enrolment.window', level: 'tenant', value: null }, 't')) ===
      'auth.forbidden',
    'a teacher sets none',
  );
  const early = await run('enrol.enrol_in_section', { tenantId, classId: cls.chem }, 'l');
  ok(
    why(early) === 'window_not_open' && early.error.params.opens === '2027-01-15',
    'before it opens: window_not_open, with the day it opens',
  );
  const elig = data(await run('enrol.check_eligibility', { tenantId, classId: cls.chem }, 'l'));
  ok(
    elig && !elig.eligible && elig.reasons[0].key === 'inst.enrol.problem.window_not_open',
    'check_eligibility tells the reasons with their words’ keys',
  );
  now = Date.UTC(2027, 0, 14, 22, 30); // 00:30 on the 15th in Athens: the tenant's day, not UTC's
  ok(
    code(await run('enrol.enrol_in_section', { tenantId, classId: cls.chem }, 'l')) === 'ok',
    'the window opens on the tenant’s day (EnrolmentActivated)',
  );
  now = Date.UTC(2027, 0, 18, 9);

  /* 5 · prerequisites, the ECTS of a term */
  ok(
    why(await run('enrol.enrol_in_section', { tenantId, classId: cls.phy201a }, 'l')) === 'prerequisite_missing',
    'PHY201 before PHY101: prerequisite_missing',
  );
  ok(why(await run('enrol.enrol_in_section', { tenantId, classId: cls.chem }, 'l')) === 'already_registered', 'once in a course');
  ok(code(await run('enrol.enrol_in_section', { tenantId, classId: cls.thesis }, 'l')) === 'ok', 'l takes the thesis: 30 ECTS this term');
  const heavy = await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a }, 'l');
  ok(
    why(heavy) === 'ects_over_limit' && heavy.error.params.ects === 36 && heavy.error.params.limit === 30,
    'one course more passes the term’s 30 ECTS (ects_over_limit)',
  );

  /* 6 · the last seat: two learners at once, exactly one gets it */
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.capacity_policy', level: 'section', target: cls.phy101a, value: 'hard' },
    's',
  );
  const race = await Promise.all(['m', 'x'].map(p => run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a }, p)));
  ok(
    race.filter(r => r.ok).length === 1 && race.filter(r => why(r) === 'section_full').length === 1,
    'two learners for the last seat: exactly one gets it, the other is told section_full',
  );
  const winner = race[0].ok ? 'm' : 'x';
  const loser = winner === 'm' ? 'x' : 'm';
  /* 7 · the waitlist and overbooking */
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.capacity_policy', level: 'section', target: cls.phy101a, value: 'waitlist' },
    's',
  );
  const waited = await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a }, loser);
  ok(
    data(waited)?.status === 'waitlisted' && data(waited).waitlistPosition === 1,
    'policy waitlist: a full section puts the learner on its waitlist (RegistrationWaitlisted)',
  );
  ok(why(await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a }, loser)) === 'already_registered', '… once');
  const forOther = await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a, personId: 'y' }, 's');
  ok(
    why(forOther) === 'section_full' && forOther.error.params.waitlist === true,
    'the office registers no one onto a waitlist: the learner joins it',
  );
  const apps = data(await run('enrol.list_applications', { tenantId, intakeId: sec.phy101a.intakeId }, 's'));
  ok(
    apps?.applications?.length === 1 && apps.applications[0].kind === 'registration',
    'the waitlist is S1-ENR’s, an application of kind registration',
  );
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.capacity_policy', level: 'section', target: cls.phy101a, value: 'overbook_percent' },
    's',
  );
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.overbook_percent', level: 'section', target: cls.phy101a, value: 100 },
    's',
  );
  // S1-08: the overbooked seat is the waiting learner's, in line, before y's
  const behind = await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a, personId: 'y' }, 's');
  ok(
    why(behind) === 'section_full' && behind.error.params.waiting === 1,
    'S1-08: a seat someone waits for is not free to a newcomer (section_full, waiting 1)',
  );
  const in101 = await store.transact('s', tx => tx.enrolment.intake(tenantId, sec.phy101a.intakeId));
  await store.transact('s', tx =>
    tx.enrolment.saveIntake({ ...in101, places: 2, updatedBy: 's', revision: in101.revision + 1 }, in101.revision),
  );
  ok(
    code(await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a, personId: 'y' }, 's')) === 'ok',
    'two places, overbooking by 100 %: the office registers y into a seat nobody waits for',
  );
  ok(
    why(await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a, personId: 'l' }, 'm')) === 'auth.forbidden' ||
      why(await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a, personId: 'l' }, 'm')) === 'not_allowed',
    'a learner registers no one else',
  );

  /* 7b · what the screens read (docs/adr/103): sections with seats, the settings kept, who registered and who waits */
  const secs = data(await run('enrol.list_sections', { tenantId }, 'l'));
  const s101 = secs?.sections?.find(x => x.classId === cls.phy101a);
  ok(
    s101 && s101.courseId === phy101.id && s101.taken >= 2 && s101.policy === 'overbook_percent' && s101.waiting === undefined,
    'a learner reads the sections, their seats and policy (not who waits)',
  );
  ok(
    data(await run('enrol.list_sections', { tenantId }, 's'))?.sections?.find(x => x.classId === cls.phy101a)?.waiting === 1,
    'the office reads how many wait',
  );
  const kept = data(await run('enrol.get_registration_settings', { tenantId }, 's'));
  ok(
    kept?.effective?.window?.opens === '2027-01-15' &&
      kept.settings.some(x => x.key === 'enrolment.capacity_policy' && x.level === 'section'),
    'the office reads the settings kept and the window that holds',
  );
  ok(why(await run('enrol.get_registration_settings', { tenantId }, 'l')) !== 'ok', 'a learner reads no settings');
  const regs = data(await run('enrol.list_registrations', { tenantId }, 's'));
  const lRow = regs?.learners?.find(x => x.personId === 'l');
  ok(
    lRow && lRow.ects === 30 && lRow.limit === 30 && regs.learners.some(x => x.waiting.length === 1 && x.waiting[0].position === 1),
    'the office reads each learner’s ECTS, limit and waitlist places',
  );
  ok(why(await run('enrol.list_registrations', { tenantId }, 't')) !== 'ok', 'a teacher reads none');
  // S1-10: the reads do not grow with the tenant: no per-section intake, seats or waiting line; eligibility reads the
  // section, its course and prerequisites and the learner's running sections, never the whole catalogue
  const reads = [];
  const spy = (area, o) =>
    new Proxy(o, {
      get(t, k) {
        const v = t[k];
        return typeof v === 'function' ? (...a) => (reads.push({ op: `${area}.${String(k)}`, args: a }), v.apply(t, a)) : v;
      },
    });
  const spyBus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleProgrammeOperations(spyBus, {
    ...deps,
    cipher,
    transact: (p, fn) =>
      store.transact(p, tx => fn(new Proxy(tx, { get: (t, k) => (k === 'enrolment' || k === 'programmes' ? spy(k, t[k]) : t[k]) }))),
  });
  const spyCall = (op, input, asker) => spyBus.call(op, input, { principal: { id: asker, kind: 'person', scopes: PERSON_SCOPES } });
  const count = op => reads.filter(r => r.op === op).length;
  reads.length = 0;
  ok(
    (await spyCall('enrol.list_sections', { tenantId }, 's')).ok &&
      count('enrolment.intake') + count('enrolment.intakeTaken') === 0 &&
      count('enrolment.applications') === 0 &&
      count('enrolment.intakeSeats') === 1,
    'S1-10: the sections, their seats and waiting lines in a fixed number of reads',
  );
  reads.length = 0;
  ok(
    (await spyCall('enrol.list_registrations', { tenantId }, 's')).ok &&
      count('programmes.members') === 0 &&
      count('programmes.membersOf') === 1 &&
      count('enrolment.applications') === 1,
    'S1-10: who registered and who waits, in a fixed number of reads',
  );
  reads.length = 0;
  await spyCall('enrol.check_eligibility', { tenantId, classId: cls.phy201a }, 'l');
  ok(
    reads.length > 0 &&
      !reads.some(r => (r.op === 'programmes.courses' && !r.args[1]) || (r.op === 'programmes.sections' && !r.args[1]?.classIds)),
    'S1-10: eligibility reads only the courses and sections it needs',
  );

  /* 8 · dropping */
  const mine = data(await run('enrol.get_programme_progress', { tenantId }, winner));
  const reg = mine?.courses?.find(c => c.courseId === phy101.id);
  ok(reg && reg.state === 'active', 'the progress lists the running registration');
  ok(
    why(await run('enrol.drop_section', { tenantId, enrolmentId: reg.enrolmentId, revision: 1 }, 'l')) !== 'ok',
    'another learner drops none',
  );
  const dropped = await run('enrol.drop_section', { tenantId, enrolmentId: reg.enrolmentId, revision: 1 }, winner);
  ok(data(dropped)?.enrolment?.state === 'dropped', 'in the drop period the learner drops (EnrolmentDropped)');
  ok(why(await run('enrol.drop_section', { tenantId, enrolmentId: reg.enrolmentId, revision: 2 }, winner)) === 'not_registered', 'once');
  // S1-08: A waits, B drops, C registers → C waits behind A (the freed seat is A's, offered by the office)
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.capacity_policy', level: 'section', target: cls.phy101a, value: 'waitlist' },
    's',
  );
  const after = await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a }, winner);
  ok(
    data(after)?.status === 'waitlisted' && data(after).waitlistPosition === 2,
    'S1-08: a seat freed by a drop is not taken by whoever registers next: they wait behind the first in line',
  );
  ok(
    data(await run('enrol.list_sections', { tenantId }, 'l'))?.sections?.find(x => x.classId === cls.phy101a)?.free === 0,
    'S1-08: the catalogue shows no free seat while learners wait',
  );
  const hist = data(await run('enrol.get_history', { tenantId, personId: winner }, 's'));
  ok(
    hist?.changes?.some(c => c.action === 'drop' && c.reason === 'section_dropped'),
    'the history keeps the drop with its (sealed) reason code',
  );

  /* 9 · completion: graduated in a section; the prerequisite is met; U1-GRAD reads ECTS earned */
  const yReg = data(await run('enrol.get_programme_progress', { tenantId, personId: 'y' }, 's'))?.courses?.find(
    c => c.courseId === phy101.id,
  );
  ok(
    code(await run('enrol.graduate', { tenantId, enrolmentId: yReg.enrolmentId, revision: 1, reason: 'Passed' }, 's')) === 'ok',
    'the office graduates y in PHY101',
  );
  const yp = data(await run('enrol.get_programme_progress', { tenantId }, 'y'));
  ok(
    yp?.ectsEarned === 6 && yp.completed?.includes(phy101.id) && yp.programmes?.[0]?.programmeId === prog.id,
    'y’s progress: BSc Physics, PHY101 completed, 6 ECTS earned',
  );
  ok(why(await run('enrol.get_programme_progress', { tenantId, personId: 'y' }, 'l')) !== 'ok', 'a learner reads no one else’s progress');
  ok(
    why(await run('enrol.enrol_in_section', { tenantId, classId: cls.phy101a }, 'y')) === 'already_completed',
    'a completed course is not taken again',
  );
  ok(code(await run('enrol.enrol_in_section', { tenantId, classId: cls.phy201a }, 'y')) === 'ok', 'now PHY201 is open to y');

  /* 10 · after the window and the drop period */
  now = Date.UTC(2027, 0, 30, 9);
  const late = await run('enrol.enrol_in_section', { tenantId, classId: cls.chem }, 'm');
  ok(
    why(late) === 'window_closed' && late.error.params.closes === '2027-01-29',
    'after the window: window_closed (the acceptance of U1-PROG)',
  );
  const lChem = data(await run('enrol.get_programme_progress', { tenantId }, 'l'))?.courses?.find(c => c.courseId === chem.id);
  ok(
    code(await run('enrol.drop_section', { tenantId, enrolmentId: lChem.enrolmentId, revision: 1 }, 'l')) === 'ok',
    'until dropUntil the learner still drops',
  );
  now = Date.UTC(2027, 1, 6, 9);
  const lThesis = data(await run('enrol.get_programme_progress', { tenantId }, 'l'))?.courses?.find(c => c.courseId === thesis.id);
  ok(
    why(await run('enrol.drop_section', { tenantId, enrolmentId: lThesis.enrolmentId, revision: 1 }, 'l')) === 'drop_closed',
    'after it: drop_closed (the office withdraws instead)',
  );
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.window', level: 'section', target: cls.chem, value: { opens: '2027-02-01', closes: '2027-02-10' } },
    's',
  );
  ok(
    code(await run('enrol.enrol_in_section', { tenantId, classId: cls.chem }, 'm')) === 'ok',
    'a section’s own window wins over the tenant’s',
  );

  /* 11 · CASE 1.1 */
  const T = '2025-01-24T10:00:00+00:00';
  const link = id => ({ title: id, identifier: id, uri: `https://example.org/uri/${id}` });
  const pkg = (version, extra = []) => ({
    CFDocument: {
      identifier: 'doc-phy',
      uri: 'https://example.org/uri/doc-phy',
      creator: 'Ministry',
      title: 'Physics standards',
      lastChangeDateTime: T,
      version,
    },
    CFItems: [
      {
        identifier: 'it-1',
        uri: 'u',
        fullStatement: 'Forces and motion',
        humanCodingScheme: 'PHY.1',
        CFDocumentURI: link('doc-phy'),
        lastChangeDateTime: T,
      },
      {
        identifier: 'it-2',
        uri: 'u',
        fullStatement: 'Applies Newton’s second law',
        humanCodingScheme: 'PHY.1.a',
        CFDocumentURI: link('doc-phy'),
        lastChangeDateTime: T,
      },
      ...extra,
    ],
    CFAssociations: [
      {
        identifier: 'as-1',
        uri: 'u',
        associationType: 'isChildOf',
        originNodeURI: link('it-2'),
        destinationNodeURI: link('it-1'),
        lastChangeDateTime: T,
      },
      {
        identifier: 'as-2',
        uri: 'u',
        associationType: 'exactMatchOf',
        originNodeURI: link('it-2'),
        destinationNodeURI: link('it-1'),
        lastChangeDateTime: T,
      },
    ],
  });
  ok(BULK_BODY_OPERATIONS.includes('plan.import_case_framework'), 'a CASE package takes the bulk body limits');
  ok(
    why(await run('plan.import_case_framework', { tenantId, package: pkg('2025') }, 't')) === 'not_allowed',
    'a teacher imports no framework',
  );
  ok(
    why(await run('plan.import_case_framework', { tenantId, package: { CFDocument: {} } }, 'o')) === 'case_invalid',
    'a package that is not CASE says where',
  );
  const dry0r = await run('plan.import_case_framework', { tenantId, package: pkg('2025'), dryRun: true }, 'o');
  const dry0 = data(dry0r);
  ok(
    dry0?.status === 'preview' &&
      dry0.preview.outcome === 'new' &&
      dry0.preview.items.every(i => i.change === 'new') &&
      !(await run('plan.list_frameworks', { tenantId }, 'o')).value?.frameworks?.length,
    'a dry run previews a new framework and writes nothing (docs/adr/103)',
  );
  const imp = data(await run('plan.import_case_framework', { tenantId, package: pkg('2025') }, 'o'));
  ok(
    imp?.status === 'created' && imp.outcomes === 2 && imp.mapped === 1,
    'a CFPackage becomes a framework of 2 outcomes, its exactMatchOf an outcome map (FrameworkImported)',
  );
  const same = await run('plan.import_case_framework', { tenantId, package: pkg('2025') }, 'o');
  ok(
    data(same)?.status === 'unchanged' && data(same).framework.id === imp.framework.id,
    'the same package again changes nothing (keyed by its CASE identifiers)',
  );
  const extra = [
    {
      identifier: 'it-3',
      uri: 'u',
      fullStatement: 'Energy',
      humanCodingScheme: 'PHY.2',
      CFDocumentURI: link('doc-phy'),
      lastChangeDateTime: T,
    },
  ];
  ok(
    why(await run('plan.import_case_framework', { tenantId, package: pkg('2025', extra) }, 'o')) === 'version_taken',
    'other content under the same version is refused',
  );
  const changed = JSON.parse(JSON.stringify(pkg('2026', extra)));
  changed.CFItems[0].fullStatement = 'Forces, motion and momentum';
  changed.CFItems.splice(1, 1);
  const dry = data(await run('plan.import_case_framework', { tenantId, package: changed, dryRun: true }, 'o'));
  const ch = Object.fromEntries((dry?.preview?.items ?? []).map(i => [i.caseId, i.change]));
  ok(
    dry?.preview?.outcome === 'update' &&
      ch['it-1'] === 'changed' &&
      ch['it-3'] === 'new' &&
      dry.preview.gone.map(g => g.caseId).join() === 'it-2' &&
      dry.preview.items[0].before.text === 'Forces and motion',
    'a dry run of a new version: changed, new and gone, item by item',
  );
  ok(
    data(await run('plan.import_case_framework', { tenantId, package: pkg('2025'), dryRun: true }, 'o'))?.preview?.outcome === 'unchanged',
    'a dry run of the same package: unchanged',
  );
  const v2 = data(await run('plan.import_case_framework', { tenantId, package: pkg('2026', extra) }, 'o'));
  ok(v2?.status === 'created' && v2.outcomes === 3 && v2.framework.id !== imp.framework.id, 'a new version is a new framework');

  /* 12 · events, words */
  const ops = FEATURE_OPERATIONS.programmes.filter(op => commands.has(op)).concat(['plan.import_case_framework']);
  ok(
    ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !(emitted.get(op) > 0)).join(', '),
  );
  for (const loc of LOCS) {
    const cat = arb('inst-enrol', loc);
    const absent = [...REGISTRATION_RULES, ...CATALOGUE_RULES].filter(r => typeof cat[`inst.enrol.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of registration has its words (${absent.join(', ')})`);
    const msg = new IMF(cat['inst.enrol.problem.window_closed'], loc).format({ closes: '2027-01-29', courseWord: 'X' });
    ok(typeof msg === 'string' && msg.includes('2027-01-29'), `${loc}: window_closed reads in plain words: ${msg}`);
    const terms = arb('inst', loc);
    ok(
      ['programme', 'programmes', 'course', 'courses'].every(
        t => typeof terms[`inst.term.${t}`] === 'string' && typeof terms[`inst.term.${t}.university`] === 'string',
      ),
      `${loc}: the words programme and course, a university’s own too`,
    );
  }

  // every event the gate's commands wrote is a catalogue type in a valid CloudEvents envelope, so its consumers and
  // webhooks match it (phase-5 review 2 S1-R2-07)
  {
    const { EVENT_CATALOG, checkEnvelope } = await src('contracts/events/cloudevents.ts');
    const known = new Set(EVENT_CATALOG.map(e => e.type));
    const events = outbox.rows().map(r => r.event);
    const bad = events.filter(e => !known.has(e.type) || checkEnvelope(e).length);
    ok(
      events.length > 0 && !bad.length,
      `S1-R2-07: every event in the outbox (${events.length}) is a catalogue type in a valid envelope` +
        (bad.length ? `: ${[...new Set(bad.map(e => `${e.type} ${e.source} [${checkEnvelope(e).join(',')}]`))].join('; ')}` : ''),
    );
  }

  /* 13 · postgres: the race for the last seat under the section's row lock */
  const url = process.env.NOEMA_TEST_DATABASE_URL;
  if (url) {
    const { pgClient } = await src('adapters/postgres/client.ts');
    const { pgTenancyTx } = await src('adapters/postgres/tenancy.ts');
    const db = pgClient(url, { application: 'noema-gate' });
    const admin = pgClient(process.env.NOEMA_TEST_ADMIN_URL ?? url, { application: 'noema-gate-admin' });
    const pg = pgTenancyTx(db, outbox);
    const TP = 'tn_pgrace01';
    const T0 = Date.now();
    try {
      await admin.query("delete from inst.tenants where id = 'tn_pgrace01'");
      await pg('o', tx =>
        tx.tenancy.createTenant(
          {
            id: TP,
            kind: 'university',
            name: 'Race',
            country: 'GR',
            status: 'active',
            enabled: true,
            maxMembers: 100,
            structure: 'units',
            createdBy: 'o',
            createdAt: T0,
            updatedAt: T0,
            revision: 1,
          },
          { tenantId: TP, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: T0, updatedAt: T0 },
        ),
      );
      for (const [p, role] of [['s', 'staff'], ['t', 'teacher'], ...Array.from({ length: 8 }, (_, i) => [`r${i}`, 'learner'])])
        await pg('o', tx =>
          tx.tenancy.addMembership({ tenantId: TP, personId: p, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await pg('t', tx =>
        tx.classroom.createSpace({ id: 'cl_pgrace01', tenantId: TP, title: 'A', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      await pg('s', tx =>
        tx.programmes.saveCourse(
          {
            id: 'co_pgrace01',
            tenantId: TP,
            code: 'R1',
            title: 'R',
            ects: 5,
            prerequisites: [],
            components: [],
            unitId: null,
            status: 'active',
            updatedBy: 's',
            updatedAt: T0,
            revision: 1,
          },
          0,
        ),
      );
      await pg('s', tx =>
        tx.enrolment.saveIntake(
          {
            id: 'in_pgrace01',
            tenantId: TP,
            name: 'R',
            unitId: null,
            classId: 'cl_pgrace01',
            places: 1,
            open: false,
            offerDays: 7,
            updatedBy: 's',
            updatedAt: T0,
            revision: 1,
          },
          0,
        ),
      );
      await pg('s', tx =>
        tx.programmes.saveSection(
          {
            tenantId: TP,
            classId: 'cl_pgrace01',
            courseId: 'co_pgrace01',
            intakeId: 'in_pgrace01',
            termId: null,
            offeredBy: 's',
            offeredAt: T0,
            revision: 1,
          },
          0,
        ),
      );
      const e = p => ({
        id: `en_pgrace_${p}`,
        tenantId: TP,
        personId: p,
        invitationId: null,
        role: 'learner',
        classId: 'cl_pgrace01',
        from: T0,
        until: null,
        state: 'active',
        unitId: null,
        applicationId: null,
        previousId: null,
        suspendedUntil: null,
        revision: 1,
        updatedAt: T0,
      });
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => pg(`r${i}`, tx => tx.programmes.enrolInSection(e(`r${i}`), 1))),
      );
      ok(
        results.filter(r => r.status === 'enrolled').length === 1 && results.filter(r => r.status === 'full').length === 7,
        'postgres: eight learners at once for the last seat, exactly one gets it',
      );
      ok((await pg('s', tx => tx.enrolment.intakeTaken(TP, 'in_pgrace01', T0 + 1))) === 1, 'postgres: one seat taken');
      // tests/rls_isolation.py runs this gate on its PostgreSQL and asks for this line (phase-5 review 2 S1-R2-13)
      console.log('  postgres race: ran');
    } finally {
      await admin.query("delete from inst.tenants where id = 'tn_pgrace01'").catch(() => undefined);
      await db.end();
      await admin.end();
    }
  } else console.log('  (postgres race skipped: no NOEMA_TEST_DATABASE_URL)');

  console.log(`enrol_window: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
