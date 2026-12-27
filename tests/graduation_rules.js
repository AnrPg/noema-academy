#!/usr/bin/env node
// Gate of plan U1-GRAD (docs/adr/101, docs/adr/102): graduation rules as data, the degree audit, what-if and transcripts
// over the operation bus, in memory. The office keeps a programme's rule as a tree (all of, any of, at least n, courses
// passed, grades, ECTS overall and per set with caps, an average on a scale, another programme) and publishes it in
// versions, one per intake year; a learner is bound to the version of the year they were admitted, so a later version
// never changes an older learner's audit. The audit explains every node, and what it says is missing is exactly what
// keeps it from being met; what-if changes the facts and writes nothing. A transcript is a signed snapshot whose PDF is
// made again, byte for byte, from what was kept. A learner reads their own, a guardian their child's, a manager any;
// nobody else. The tenant's switch `graduation`. Every command emits its event; every refusal has its words in five
// languages.
'use strict';
const fs = require('fs');
const path = require('path');
const v8 = require('v8');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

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
  const { handleEnrolmentLifeOperations } = await src('features/enrolment/application/life.ts');
  const { handleProgrammeOperations } = await src('features/enrolment/application/programmes.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleGraduationOperations } = await src('features/credentials/application/rules/rules.ts');
  const { flatten } = await src('features/credentials/domain/rules/evaluate.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { ringSigner, ephemeralSigningKeys } = await src('adapters/signer/ed25519.ts');
  const { pdfPrinter } = await src('adapters/pdf/pdf.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { GRAD_RULES, TRANSCRIPT_WORDS } = await src('contracts/graduation.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');

  // Monday 11 January 2027, 09:00 UTC
  let now = Date.UTC(2027, 0, 11, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => crypto.randomBytes(k);
  const cipher = ephemeralCipher();
  const registry = defaultRegistry();
  const bus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleEnrolmentLifeOperations(bus, { ...deps, random, cipher });
  handleProgrammeOperations(bus, { ...deps, cipher });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  const signer = ringSigner(await ephemeralSigningKeys());
  const words = { en: JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-cred/en.arb'), 'utf8')) };
  handleGraduationOperations(bus, {
    ...deps,
    signer,
    printer: pdfPrinter(),
    words,
    checkBase: 'https://noema.test/#/check/',
    apiBase: 'https://api.noema.test',
  });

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
  const arb = loc => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-cred', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));

  /* a university: owner o (a manager); s works in the registry office; t teaches; l, m, x study; g is l's guardian */
  const tenantId = 'tn_grad0001';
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
    ['g', 'guardian'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await store.transact('o', tx =>
    tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: now }),
  );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');

  /* the catalogue: four compulsory courses, two electives, a specialisation's course */
  const C = {};
  for (const [k, ects] of [
    ['CS101', 6],
    ['CS102', 6],
    ['CS201', 6],
    ['CS301', 6],
    ['EL210', 5],
    ['EL220', 5],
    ['AI310', 6],
  ])
    C[k] = data(await run('enrol.define_course', { tenantId, code: k, title: `Course ${k}`, ects }, 's'));
  const compulsory = ['CS101', 'CS102', 'CS201', 'CS301'];
  const bsc = data(
    await run(
      'enrol.define_programme',
      {
        tenantId,
        code: 'BSC-CS',
        name: 'Computer Science',
        ects: 240,
        maxTermEcts: 60,
        courses: [
          ...compulsory.map(k => ({ courseId: C[k].id, kind: 'compulsory' })),
          ...['EL210', 'EL220'].map(k => ({ courseId: C[k].id, kind: 'elective' })),
        ],
      },
      's',
    ),
  );
  const ai = data(
    await run(
      'enrol.define_programme',
      { tenantId, code: 'SPEC-AI', name: 'Artificial intelligence', ects: 30, courses: [{ courseId: C.AI310.id, kind: 'compulsory' }] },
      's',
    ),
  );
  ok(Object.values(C).every(c => c?.id) && bsc?.id && ai?.id, 'setup: seven courses, the BSc and a specialisation');
  for (const p of ['l', 'm']) await run('enrol.admit_to_programme', { tenantId, programmeId: bsc.id, personId: p }, 's');

  /* l completes CS101, CS102, CS201 and EL210 with grades (0–10); CS301 stays open */
  const cls = {};
  const root = data(await call('org.create_unit', { tenantId, kind: 'school', name: 'Polytechnic' }, 'o'))?.id;
  for (const k of Object.keys(C)) {
    cls[k] = data(await call('class.create_space', { tenantId, title: k }, 't')).id;
    await call('org.create_unit', { tenantId, parentId: root, kind: 'class', name: k, classId: cls[k] }, 'o');
    const off = await run('enrol.offer_section', { tenantId, classId: cls[k], courseId: C[k].id, places: 20 }, 's');
    ok(off.ok, `${k} is offered: ${why(off)}`);
  }
  await run(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.window', level: 'tenant', value: { opens: '2027-01-01', closes: '2027-12-31' } },
    's',
  );
  const grades = { CS101: 8, CS102: 7, CS201: 9, EL210: 6 };
  for (const [k, g] of Object.entries(grades)) {
    const er = await run('enrol.enrol_in_section', { tenantId, classId: cls[k] }, 'l');
    ok(code(er) === 'ok', `l registers in ${k}: ${why(er)} ${er.ok ? '' : er.error.message}`);
    await store.transact('t', async tx => {
      await tx.gradebook.setBook({
        tenantId,
        classId: cls[k],
        categories: [{ key: 'exam', name: 'Exam', weight: 100 }],
        scale: 'gr10',
        mastery: 6000,
        lockedUntil: null,
        setBy: 't',
        setAt: now,
      });
      await tx.gradebook.record({
        id: `ge_${k}`,
        tenantId,
        classId: cls[k],
        learnerId: 'l',
        category: 'exam',
        score: g * 1000,
        raw: String(g),
        outcomes: [],
        assignmentId: null,
        takenAt: now,
        replaces: null,
        reason: '',
        recordedBy: 't',
        recordedAt: now,
      });
    });
    const reg = data(await run('enrol.get_programme_progress', { tenantId, personId: 'l' }, 's'))?.courses?.find(
      c => c.courseId === C[k].id,
    );
    ok(
      code(await run('enrol.graduate', { tenantId, enrolmentId: reg.enrolmentId, revision: 1, reason: 'Passed' }, 's')) === 'ok',
      `l completes ${k}`,
    );
  }
  await run('enrol.enrol_in_section', { tenantId, classId: cls.CS301 }, 'l');

  /* 1 · the switch */
  ok(FEATURE_OPERATIONS.graduation.includes('cred.check_progress'), 'the switch graduation names its operations');
  await run('org.set_feature', { tenantId, feature: 'graduation', enabled: false }, 'o');
  ok(why(await run('cred.check_progress', { tenantId }, 'l')) === 'switched_off', 'off: refused (switched_off)');
  await run('org.set_feature', { tenantId, feature: 'graduation', enabled: true }, 'o');

  /* 2 · the rule: a tree, checked */
  const tree1 = {
    kind: 'all_of',
    label: 'BSc Computer Science',
    children: [
      { id: 'core', kind: 'all_passed', from: { programmeId: bsc.id, kind: 'compulsory' } },
      { id: 'ects', kind: 'min_ects', min: 28, caps: [{ from: { programmeId: bsc.id, kind: 'elective' }, max: 5 }] },
      { id: 'avg', kind: 'min_average', min: '6', scale: 'gr10', weighting: 'ects' },
      { id: 'lvl2', kind: 'min_ects', min: 6, from: { level: 2, codePrefixes: ['CS'] } },
    ],
  };
  ok(
    code(await run('cred.define_rule', { tenantId, programmeId: bsc.id, name: 'BSc CS', tree: tree1 }, 't')) === 'auth.forbidden',
    'a teacher keeps no rule',
  );
  ok(
    code(await run('cred.define_rule', { tenantId, programmeId: bsc.id, name: 'BSc CS', tree: tree1 }, 'l')) === 'auth.forbidden',
    'nor does a learner',
  );
  const badTree = await run(
    'cred.define_rule',
    {
      tenantId,
      programmeId: bsc.id,
      name: 'x',
      tree: { kind: 'at_least', n: 3, children: [{ kind: 'course_passed', courseId: C.CS101.id }] },
    },
    's',
  );
  ok(
    why(badTree) === 'tree_invalid' && typeof badTree.error.params.path === 'string',
    'at least 3 of 1 is refused, with where (tree_invalid)',
  );
  ok(
    why(
      await run(
        'cred.define_rule',
        { tenantId, programmeId: bsc.id, name: 'x', tree: { kind: 'course_passed', courseId: 'co_nowhere1' } },
        's',
      ),
    ) === 'node_unknown_course',
    'a course not in the catalogue (node_unknown_course)',
  );
  ok(
    why(
      await run(
        'cred.define_rule',
        { tenantId, programmeId: bsc.id, name: 'x', tree: { kind: 'course_grade', courseId: C.CS101.id, min: 'Z', scale: 'letter_af' } },
        's',
      ),
    ) === 'grade_not_in_scale',
    'a grade not of its scale (grade_not_in_scale)',
  );
  const noScale = await run(
    'cred.define_rule',
    { tenantId, programmeId: bsc.id, name: 'x', tree: { kind: 'min_average', min: '5', scale: 'gs_nowhere1', weighting: 'plain' } },
    's',
  );
  ok(
    why(noScale) === 'node_unknown_scale',
    'an unknown scale (node_unknown_scale): ' + why(noScale) + JSON.stringify(noScale.error?.params),
  );
  const rule = data(await run('cred.define_rule', { tenantId, programmeId: bsc.id, name: 'BSc CS', tree: tree1 }, 's'));
  ok(
    rule?.id && rule.revision === 1 && rule.draft.id === 'n1' && rule.draftChanged === true,
    'the office defines the rule; a node without an id gets one (CredentialRuleDefined)',
  );
  ok(
    why(await run('cred.define_rule', { tenantId, programmeId: bsc.id, name: 'Again', tree: tree1 }, 's')) === 'programme_has_rule',
    'one rule a programme',
  );
  ok(data(await run('cred.get_rule', { tenantId, programmeId: bsc.id }, 'l'))?.rule?.id === rule.id, 'every member reads the rule');

  /* 3 · versions bound to intake years */
  ok(why(await run('cred.check_progress', { tenantId }, 'l')) === 'ok', 'before a version the audit answers');
  ok(data(await run('cred.check_progress', { tenantId }, 'l'))?.audits?.[0]?.unavailable === 'no_version', '… with no_version');
  ok(
    code(await run('cred.publish_rule_version', { tenantId, ruleId: rule.id, revision: 1, intakeYear: 2027 }, 't')) === 'auth.forbidden',
    'a teacher publishes nothing',
  );
  const v1 = data(
    await run('cred.publish_rule_version', { tenantId, ruleId: rule.id, revision: 1, intakeYear: 2027, note: 'First regulations' }, 's'),
  );
  ok(v1?.version === 1 && v1.intakeYear === 2027 && v1.evaluator === 1, 'version 1 for the intake of 2027 (RuleVersionPublished)');
  const lBefore = data(await run('cred.check_progress', { tenantId }, 'l'))?.audits?.[0];
  ok(
    lBefore?.version === 1 && lBefore.intakeYear === 2027 && lBefore.met === false,
    'l (admitted 2027) is checked against version 1, not met yet',
  );

  // the draft changes: one elective at least is now needed; published for 2028
  const tree2 = {
    ...rule.draft,
    children: [
      ...rule.draft.children,
      {
        id: 'el',
        kind: 'at_least',
        n: 2,
        children: [
          { id: 'e1', kind: 'course_passed', courseId: C.EL210.id },
          { id: 'e2', kind: 'course_passed', courseId: C.EL220.id },
        ],
      },
    ],
  };
  const r2 = data(
    await run('cred.define_rule', { tenantId, ruleId: rule.id, revision: 1, programmeId: bsc.id, name: 'BSc CS', tree: tree2 }, 's'),
  );
  ok(r2?.revision === 2 && r2.draftChanged, 'the draft changes (revision 2)');
  ok(
    why(await run('cred.publish_rule_version', { tenantId, ruleId: rule.id, revision: 2, intakeYear: 2027 }, 's')) === 'intake_year_bound',
    'a year already bound is refused (intake_year_bound)',
  );
  ok(
    code(await run('cred.publish_rule_version', { tenantId, ruleId: rule.id, revision: 1, intakeYear: 2028 }, 's')) ===
      'state.stale_revision',
    'publishing an old draft is stale',
  );
  const v2 = data(await run('cred.publish_rule_version', { tenantId, ruleId: rule.id, revision: 2, intakeYear: 2028 }, 's'));
  ok(v2?.version === 2 && v2.intakeYear === 2028, 'version 2 for the intake of 2028');
  const lAfter = data(await run('cred.check_progress', { tenantId }, 'l'))?.audits?.[0];
  ok(
    JSON.stringify(lAfter) === JSON.stringify(lBefore),
    'a later version never changes an older learner’s audit (deterministic, the same tree)',
  );
  const cmp = data(await run('cred.get_rule', { tenantId, ruleId: rule.id, compareFrom: 1, compareTo: 2 }, 's'))?.compare;
  ok(
    cmp?.changes?.some(c => c.change === 'added' && c.id === 'el'),
    'versions compare: the elective requirement was added',
  );
  const withCounts = data(await run('cred.get_rule', { tenantId, ruleId: rule.id }, 's'))?.rule;
  ok(
    withCounts?.versions?.[0]?.learners === 2 && withCounts.versions[1].learners === 0,
    'the office sees how many learners each version binds',
  );
  ok(
    data(await run('cred.get_rule', { tenantId, ruleId: rule.id }, 'l'))?.rule?.versions?.[0]?.learners === undefined,
    '… a learner does not',
  );
  now = Date.UTC(2028, 1, 1, 9);
  await run('enrol.admit_to_programme', { tenantId, programmeId: bsc.id, personId: 'x' }, 's');
  const xa = data(await run('cred.check_progress', { tenantId }, 'x'))?.audits?.[0];
  ok(xa?.version === 2 && xa.intakeYear === 2028, 'x (admitted 2028) is bound to version 2');
  ok(
    JSON.stringify(data(await run('cred.check_progress', { tenantId }, 'l'))?.audits?.[0]) === JSON.stringify(lBefore),
    '… and l still to version 1, a year on',
  );

  /* 4 · the explanation tree: complete, and what it says is missing is what keeps it from being met */
  const nodes = flatten(lBefore.tree);
  ok(
    nodes.length === 5 && nodes.every(e => typeof e.met === 'boolean' && e.progress >= 0 && e.progress <= 10000),
    'every node is explained, with its progress',
  );
  ok(
    nodes.every(e => e.met === (e.missing.length === 0)),
    'a node is met exactly when it misses nothing',
  );
  const core = nodes.find(e => e.id === 'core');
  ok(
    core && !core.met && core.missing.length === 1 && core.missing[0].kind === 'course' && core.missing[0].courseId === C.CS301.id,
    'core: CS301 is missing, nothing else',
  );
  const ects = nodes.find(e => e.id === 'ects');
  ok(ects?.met === false && ects.have === 23 && ects.need === 28, 'ECTS: 6 + 6 + 6 + 5 (the electives’ cap 5) = 23 of 28');
  ok(
    ects.missing.length === 1 && ects.missing[0].kind === 'ects' && ects.missing[0].ects === 5 && lBefore.ectsLeft === 5,
    '… 5 ECTS missing, and the audit says 5 are left',
  );
  const avg = nodes.find(e => e.id === 'avg');
  ok(avg?.met === true && avg.shown?.have === '7.6', 'the weighted average on 0–10 is 7.6 ((8·6 + 7·6 + 9·6 + 6·5) / 23)');
  const lv = nodes.find(e => e.id === 'lvl2');
  ok(lv?.met === true && lv.counted.includes(C.CS201.id), 'level 2 counts CS201');
  ok(
    lBefore.missing.length === nodes.filter(e => !e.children).reduce((s, e) => s + e.missing.length, 0),
    'the root misses exactly what its leaves miss',
  );
  ok(typeof lBefore.ectsLeft === 'number', 'the audit tells the ECTS still needed');
  const lCourses = data(await run('cred.check_progress', { tenantId }, 'l'))?.courses;
  ok(
    lCourses?.find(c => c.courseId === C.CS101.id)?.grade === '8.0' &&
      lCourses.find(c => c.courseId === C.CS101.id).countedIn.includes('core'),
    'each course says its grade and the requirements it counts in',
  );

  /* 5 · what-if writes nothing; its answer agrees with the audit */
  const before = v8.serialize(store.db.t);
  const outBefore = JSON.stringify(outbox.pending?.() ?? null);
  const wi = data(
    await run('cred.what_if', { tenantId, changes: { planned: [{ courseId: C.CS301.id, grade: '9', scale: 'gr10' }] } }, 'l'),
  );
  ok(wi?.now?.met === false && wi.after?.met === true && wi.after.missing.length === 0, 'what-if CS301 passed with 9: then l graduates');
  ok(
    wi.compare.some(c => c.id === 'core' && c.changed && c.after?.met === true),
    'the compare names the requirement that would be met',
  );
  ok(
    wi.courses.some(c => c.courseId === C.CS301.id && c.hypothetical),
    'the planned course is marked hypothetical',
  );
  ok(
    Buffer.compare(before, v8.serialize(store.db.t)) === 0 && outBefore === JSON.stringify(outbox.pending?.() ?? null),
    'what-if wrote nothing: the store is byte for byte the same (no audit entry either)',
  );
  // a refused what-if is written only to the audit log, as every refusal is
  const spec = data(await run('cred.what_if', { tenantId, changes: { programmeId: ai.id } }, 'l'));
  ok(spec === null, 'a programme without a rule: what-if says so');
  ok(why(await run('cred.what_if', { tenantId, changes: { programmeId: ai.id } }, 'l')) === 'no_rule', '… (no_rule)');
  ok(
    why(await run('cred.what_if', { tenantId, changes: { grades: [{ courseId: C.CS101.id, grade: 'Q', scale: 'letter_af' }] } }, 'l')) ===
      'grade_not_in_scale',
    'an assumed grade not of its scale is refused',
  );
  const real = data(await run('cred.check_progress', { tenantId }, 'l'))?.audits?.[0];
  ok(JSON.stringify(real) === JSON.stringify(lBefore), 'the audit after what-if is the audit before');
  // "what am I missing" agrees with the final check: doing exactly what is missing makes it met
  const plan = lBefore.missing.filter(m => m.kind === 'course').map(m => ({ courseId: m.courseId, grade: '6', scale: 'gr10' }));
  ok(
    data(await run('cred.what_if', { tenantId, changes: { planned: plan } }, 'l'))?.after?.met === true,
    'doing what the audit says is missing meets the rule',
  );

  /* 6 · scenarios */
  const sc = data(
    await run('cred.save_scenario', { tenantId, name: 'CS301 in spring', changes: { planned: [{ courseId: C.CS301.id }] } }, 'l'),
  );
  ok(sc?.scenario?.id && sc.scenario.result?.met === true, 'l saves a scenario, with its result (WhatIfScenarioSaved)');
  ok(
    data(await run('cred.list_scenarios', { tenantId, evaluate: true }, 'l'))?.scenarios?.[0]?.result?.met === true,
    'the list evaluates each scenario',
  );
  ok(data(await run('cred.what_if', { tenantId, scenarioId: sc.scenario.id }, 'l'))?.after?.met === true, 'a saved scenario runs again');
  ok(
    code(await run('cred.save_scenario', { tenantId, personId: 'l', name: 'mine', changes: {} }, 'g')) === 'auth.forbidden',
    'a guardian keeps no scenario for the child',
  );
  ok(data(await run('cred.list_scenarios', { tenantId, personId: 'l' }, 'g'))?.scenarios?.length === 1, '… but reads them');
  ok(
    data(await run('cred.save_scenario', { tenantId, scenarioId: sc.scenario.id, revision: 1, delete: true }, 'l'))?.deleted === true,
    'l deletes it',
  );

  /* 7 · who reads whose audit */
  ok(code(await run('cred.check_progress', { tenantId, personId: 'l' }, 'm')) === 'auth.forbidden', 'a learner reads no one else’s audit');
  ok(code(await run('cred.check_progress', { tenantId, personId: 'l' }, 't')) === 'auth.forbidden', 'nor does a teacher');
  ok(
    code(await run('cred.check_progress', { tenantId, personId: 'l' }, 's')) === 'auth.forbidden',
    'nor the office’s staff, who read no grades (docs/adr/101)',
  );
  ok(code(await run('cred.what_if', { tenantId, personId: 'l', changes: {} }, 'm')) === 'auth.forbidden', 'nor tries another’s what-if');
  ok(
    JSON.stringify(data(await run('cred.check_progress', { tenantId, personId: 'l' }, 'g'))?.audits?.[0]) === JSON.stringify(lBefore),
    'the guardian reads the child’s, the same',
  );
  ok(
    JSON.stringify(data(await run('cred.check_progress', { tenantId, personId: 'l' }, 'o'))?.audits?.[0]) === JSON.stringify(lBefore),
    'a manager reads any learner’s, the same',
  );

  /* 8 · transcripts */
  const pv = data(await run('cred.preview_transcript', { tenantId, programmeId: bsc.id, pdf: true }, 'l'));
  ok(
    pv?.transcript?.preview === true &&
      pv.transcript.snapshot.lines.length === 4 &&
      Buffer.from(pv.transcript.pdf, 'base64').subarray(0, 5).toString() === '%PDF-',
    'l previews their transcript: the four completed courses, a PDF',
  );
  ok(pv.transcript.snapshot.totals.average === '7.6' && pv.transcript.snapshot.totals.ects === 23, 'its totals: 23 ECTS, average 7.6');
  ok(
    code(await run('cred.issue_transcript', { tenantId, programmeId: bsc.id, personIds: ['l'], language: 'en' }, 'l')) === 'auth.forbidden',
    'a learner issues none',
  );
  ok(
    code(await run('cred.issue_transcript', { tenantId, programmeId: bsc.id, personIds: ['l'], language: 'en' }, 't')) === 'auth.forbidden',
    'nor a teacher',
  );
  // the office's staff (the owner's pending decision; ADR 102 "The office's staff issue")
  const spv = data(await run('cred.preview_transcript', { tenantId, programmeId: bsc.id, personId: 'l' }, 's'))?.transcript;
  ok(
    spv?.preview === true && JSON.stringify(spv.snapshot) === JSON.stringify(pv.transcript.snapshot),
    'the office’s staff preview l’s transcript: the same record, its grades read (inst.record_grades)',
  );
  ok(
    code(await run('cred.preview_transcript', { tenantId, programmeId: bsc.id, personId: 'l' }, 't')) === 'auth.forbidden',
    'a teacher previews no learner’s',
  );
  ok(
    data(await run('cred.preview_transcript', { tenantId, programmeId: bsc.id, batch: true }, 's'))?.batch?.length === 3,
    'the staff get the office’s batch list',
  );
  const onlyMet = data(
    await run('cred.issue_transcript', { tenantId, programmeId: bsc.id, personIds: ['l', 'm'], language: 'en', onlyMet: true }, 'o'),
  );
  ok(
    onlyMet?.transcripts?.length === 0 && onlyMet.skipped.length === 2,
    'only those who met the rule: none yet, both skipped with a reason',
  );
  const iss = data(await run('cred.issue_transcript', { tenantId, programmeId: bsc.id, personIds: ['l'], language: 'en' }, 'o'));
  const t1 = iss?.transcripts?.[0];
  const t1kept = (await store.transact('o', tx => tx.graduation.transcripts(tenantId, { ids: [t1?.id ?? ''] })))[0];
  ok(
    t1?.id &&
      t1.kid &&
      t1.pdf &&
      JSON.stringify({ ...t1kept?.snapshot, status: null }) === JSON.stringify(pv.transcript.snapshot) &&
      t1.digest !== pv.transcript.digest,
    'a manager issues l’s transcript, signed; its snapshot is the preview’s with its status entry (TranscriptIssued)',
  );
  ok(
    t1kept?.snapshot.status?.statusListCredential === `https://api.noema.test/cred/v1/status/${tenantId}/${t1kept.status.list}` &&
      t1kept.snapshot.status.statusListIndex === t1kept.status.index,
    'S1-09: the signed snapshot names its place in the institution’s status list',
  );
  const again = data(await run('cred.preview_transcript', { tenantId, transcriptId: t1.id, pdf: true }, 'o'))?.transcript;
  ok(
    again?.reproduced === true && again.signatureValid === true && again.pdf === t1.pdf,
    'the transcript is made again from what was kept: the same PDF, byte for byte, its signature valid',
  );
  ok(
    data(await run('cred.preview_transcript', { tenantId, transcriptId: t1.id }, 'l'))?.transcript?.reproduced === true,
    'l reads their issued transcript',
  );
  ok(data(await run('cred.preview_transcript', { tenantId, transcriptId: t1.id }, 'g'))?.transcript?.id === t1.id, 'so does the guardian');
  ok(
    code(await run('cred.preview_transcript', { tenantId, transcriptId: t1.id }, 'm')) === 'state.not_found',
    'another learner does not see it',
  );
  ok(code(await run('cred.preview_transcript', { tenantId, transcriptId: t1.id }, 't')) === 'state.not_found', 'nor a teacher');
  const gview = data(await run('cred.preview_transcript', { tenantId, personId: 'l' }, 'g'));
  ok(gview?.issued?.length === 1 && !gview.transcript, 'a guardian lists the issued ones, previews none');
  const batch = data(await run('cred.preview_transcript', { tenantId, programmeId: bsc.id, batch: true }, 'o'))?.batch;
  ok(
    batch?.length === 3 && batch.find(b => b.personId === 'l')?.lastIssued,
    'the office’s batch list: every learner of the programme, with the last issued',
  );
  ok(
    code(await run('cred.preview_transcript', { tenantId, programmeId: bsc.id, batch: true }, 'l')) === 'auth.forbidden',
    'a learner gets no batch',
  );
  // signed, so a changed byte is found
  const kept = (await store.transact('o', tx => tx.graduation.transcripts(tenantId, { ids: [t1.id] })))[0];
  const forged = {
    ...kept.signature,
    value: Buffer.from(Buffer.from(kept.signature.value, 'base64url').map((b, i) => (i ? b : b ^ 1))).toString('base64url'),
  };
  const { signingInput } = await src('features/credentials/domain/rules/transcript.ts');
  ok(!(await signer.verify(tenantId, new TextEncoder().encode(signingInput(kept.digest)), forged)), 'a changed signature does not verify');
  // no key: refused, nothing written
  const bus2 = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleGraduationOperations(bus2, {
    ...deps,
    signer: null,
    printer: pdfPrinter(),
    words,
    checkBase: 'x/',
    apiBase: 'https://api.noema.test',
  });
  const nokey = await bus2.call('cred.issue_transcript', { tenantId, programmeId: bsc.id, personIds: ['l'], language: 'en' }, who('o'));
  ok(
    !nokey.ok && nokey.error.code === 'dependency.unavailable' && nokey.error.params.rule === 'no_signing_key',
    'no signing key: dependency.unavailable (no_signing_key)',
  );

  /* 8b · revocation (review 1, S1-09) */
  const t2 = data(await run('cred.issue_transcript', { tenantId, programmeId: bsc.id, personIds: ['l'], language: 'en' }, 'o'))
    ?.transcripts?.[0];
  const t2kept = (await store.transact('o', tx => tx.graduation.transcripts(tenantId, { ids: [t2?.id ?? ''] })))[0];
  ok(
    t2kept && `${t2kept.status.list}:${t2kept.status.index}` !== `${t1kept.status.list}:${t1kept.status.index}`,
    'S1-09: each transcript its own place',
  );
  const rv = { tenantId, transcriptId: t1.id, reason: 'replaced', supersededBy: t2?.id, note: 'a grade corrected' };
  ok(code(await run('cred.revoke_transcript', rv, 'l')) === 'auth.forbidden', 'S1-09: a learner revokes none');
  ok(code(await run('cred.revoke_transcript', rv, 's')) === 'auth.forbidden', 'S1-09: nor the staff');
  ok(
    why(await run('cred.revoke_transcript', { ...rv, supersededBy: 'tr_nosuchone' }, 'o')) === 'supersede_unknown',
    'S1-09: the replacement must be a transcript of the learner',
  );
  const revoked = data(await run('cred.revoke_transcript', rv, 'o'));
  ok(revoked?.transcriptId === t1.id && revoked.supersededBy === t2?.id && revoked.visibleBy, 'S1-09: the office revokes it, replaced');
  ok(why(await run('cred.revoke_transcript', rv, 'o')) === 'already_revoked', 'S1-09: once');
  ok(
    why(await run('cred.revoke_transcript', { tenantId, transcriptId: t2.id, reason: 'replaced', supersededBy: t1.id }, 'o')) ===
      'supersede_unknown',
    'S1-09: a revoked transcript replaces nothing',
  );
  const facts = await store.transact('nobody', tx => tx.credentials.publicFacts(t1.id));
  const bits = await store.transact('nobody', tx => tx.credentials.revokedIndexes(tenantId, t1kept.status.list));
  ok(
    facts?.revokedAt === now && facts.revokeReason === 'replaced' && facts.supersededBy === t2.id && bits?.includes(t1kept.status.index),
    'S1-09: its check page answers revoked and replaced; its bit is set in the status list',
  );
  const listed = data(await run('cred.preview_transcript', { tenantId, personId: 'l' }, 'g'))?.issued ?? [];
  ok(
    listed.find(t => t.id === t1.id)?.revokeReason === 'replaced' && !listed.find(t => t.id === t2.id)?.revokedAt,
    'S1-09: the list shows which is revoked',
  );
  // docs/adr/102: the learner's own transcripts for life, in My credentials (no institution named, none needed)
  const mineT = data(await run('cred.preview_transcript', { mine: true }, 'l'))?.issued ?? [];
  ok(
    mineT.length === 2 &&
      mineT.every(t => t.tenantId === tenantId && t.institution && t.programmeName) &&
      mineT.find(t => t.id === t1.id)?.revokedAt &&
      !mineT.find(t => t.id === t2.id)?.revokedAt,
    'ADR 102: mine lists my transcripts, each with its institution and programme, the revoked one marked',
  );
  ok((data(await run('cred.preview_transcript', { mine: true }, 'g'))?.issued ?? []).length === 0, 'ADR 102: mine is mine alone (a guardian has none)');
  const myPdf = data(await run('cred.preview_transcript', { mine: true, transcriptId: t2.id, pdf: true }, 'l'))?.transcript;
  ok(myPdf?.pdf && myPdf.reproduced === true && myPdf.signatureValid === true && myPdf.preview === false, 'ADR 102: mine, one with its signed PDF');
  ok(
    code(await run('cred.preview_transcript', { mine: true, transcriptId: t2.id }, 'm')) === 'state.not_found',
    'ADR 102: another learner gets none of mine',
  );
  const told = await store.transact('l', tx => tx.notify.mine(null, 50, false));
  ok(
    (told ?? []).some(x => x.kind === 'cred.revoked' && x.params?.transcriptId === t1.id),
    'S1-09: the learner is told',
  );

  const st = data(await run('cred.issue_transcript', { tenantId, programmeId: bsc.id, personIds: ['l'], language: 'en' }, 's'))
    ?.transcripts?.[0];
  const stkept = (await store.transact('s', tx => tx.graduation.transcripts(tenantId, { ids: [st?.id ?? ''] })))[0];
  ok(
    st?.pdf && stkept?.issuedBy === 's' && stkept.snapshot.totals.average === '7.6',
    'the office’s staff issue l’s transcript, signed, with its grades',
  );

  /* 9 · events, words */
  const ops = FEATURE_OPERATIONS.graduation.filter(op => commands.has(op));
  ok(
    ops.length === 5 && ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !(emitted.get(op) > 0)).join(', '),
  );
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const cat = arb(loc);
    const absent = [...GRAD_RULES.map(r => `inst.cred.problem.${r}`), ...TRANSCRIPT_WORDS.map(w => `inst.cred.transcript.${w}`)].filter(
      k => typeof cat[k] !== 'string',
    );
    ok(!absent.length, `${loc}: every refusal and every word of a transcript has its words (${absent.join(', ')})`);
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

  console.log(`graduation_rules: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
