#!/usr/bin/env node
// Gate of plan LX-INST (docs/adr/096): the school's learning aggregates, over the operation bus, in memory.
// A school with a section, two departments and four classes; learners share their answers (share contracts, E1-SHARE),
// lesson plans name outcomes, an exam diagnosis approved by a person outranks practice (a draft one counts for nothing).
// The worker works the read model out (ProgrammeWork over the memory tables) and emits ProgrammeLearningRefreshed; the
// managers read every unit, a head whose role allows learning.overview reads their unit and those below it; a teacher
// without such a role, a learner, a guardian and an outsider read nothing. Every result keeps at least five learners,
// a unit whose learners all have one teacher is held back (no teacher is ranked through it), a unit whose learners
// differ from a unit shown by one to four is held back (differencing); a class unit has coverage only, never results;
// no learner's or teacher's id is in any answer. The three views (coverage A, heat map B, trend C), the tenant's switch
// `programme_learning`, the refresh asked for, and the words of every refusal rule in five languages. Phase-4 review S3-04:
// the misconceptions that persist (approved diagnoses only, one teacher held back) and the policies in force with the change.
'use strict';
const fs = require('fs');
const path = require('path');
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
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleProgrammeLearningOperations, refreshProgrammeLearning, requestProgrammeRefresh } = await src(
    'features/analytics/application/programme.ts',
  );
  const { handleSchoolReportOperations } = await src('features/analytics/application/school-reports.ts');
  const { handleExportOperations } = await src('features/integrations/application/exports.ts');
  const { REPORT_KINDS } = await src('contracts/school-reports.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryProgrammeWork } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { PROGRAMME_RULES, HIDDEN_REASONS, GAP_KINDS, PROGRAMME_REPORT } = await src('contracts/programme.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 1, 1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const random = k => require('crypto').randomBytes(k);
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };

  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleShareOperations(bus, deps);
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleUnitRoleOperations(bus, deps);
  handleProgrammeLearningOperations(bus, { transact: store.transact, now: clock });
  // S1-REP's reports and exports, where this report is a tab (docs/adr/095, 096)
  handleSchoolReportOperations(bus, deps);
  handleExportOperations(bus, deps);
  const work = memoryProgrammeWork(store);
  const refresh = () => refreshProgrammeLearning({ work, now: clock, newId });

  const who = id => ({ principal: { id, kind: 'person', scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const run = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const data = r => (r.ok ? r.value.data : (console.log('   ↳', r.error.code, JSON.stringify(r.error.params ?? {})), {}));
  const types = async () => (await outbox.pending(100000)).map(r => r.event.type);

  /* the school: o owns it; teachers tch_one (classes A and D), tch_two (B), tch_three (C); hd heads maths */
  const tenantId = 'tn_school01';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      {
        id: tenantId,
        kind: 'school',
        name: 'Lyceum',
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
  const TEACHERS = ['tch_one', 'tch_two', 'tch_three'];
  for (const [p, role] of [...TEACHERS.map(t => [t, 'teacher']), ['hd', 'teacher'], ['grd', 'guardian']])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');

  // the report before the school has a tree: nothing is due
  ok((await refresh()).tenants === 0, 'a tenant without a tree of units is not worked out');

  const unit = async (kind, name, parentId, classId) =>
    data(await run('org.create_unit', { tenantId, kind, name, ...(parentId ? { parentId } : {}), ...(classId ? { classId } : {}) }, 'o'))
      .id;
  const root = await unit('school', 'Lyceum');
  const upper = await unit('section', 'Upper school', root);
  const maths = await unit('department', 'Mathematics', upper);
  const science = await unit('department', 'Science', upper);
  ok(root && upper && maths && science, 'setup: the school, a section and two departments');

  // classes: A and B in maths, C in science, D right below the school
  const CLASSES = { A: ['tch_one', 3], B: ['tch_two', 3], C: ['tch_three', 6], D: ['tch_one', 2] };
  const classOf = {};
  const unitOf = {};
  const learnersOf = {};
  const contracts = {};
  const terms = { subjects: ['math'], types: ['answer.given'], detail: 'raw', from: '2027-02-01T00:00:00Z' };
  for (const [k, [teacher, size]] of Object.entries(CLASSES)) {
    classOf[k] = data(await run('class.create_space', { tenantId, title: `Maths ${k}` }, teacher)).id;
    unitOf[k] = await unit('class', `Class ${k}`, { A: maths, B: maths, C: science, D: root }[k], classOf[k]);
    const inv = data(await run('enrol.create_invitation', { tenantId, role: 'learner', classId: classOf[k] }, teacher));
    learnersOf[k] = [];
    for (let i = 1; i <= size; i++) {
      const p = `lrn_${k.toLowerCase()}${i}`;
      learnersOf[k].push(p);
      const en = data(await run('enrol.accept_invitation', { code: inv.code }, p)).enrolmentId;
      await run('iam.record_consent', { tenantId, learnerId: p, purpose: 'learning_data', textVersion: 'learning_data@2027-02-01' }, p);
      const sc = data(await run('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: en, terms }, teacher));
      ok(code(await run('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, p)) === 'ok', `setup: ${p} shares`);
      contracts[p] = sc.id;
    }
  }
  await store.transact('o', tx =>
    tx.access.addRelation({ tenantId, subjectId: 'grd', relation: 'guardian_of', objectId: 'lrn_a1', createdBy: 'o', createdAt: now }),
  );
  const ALL = Object.values(learnersOf).flat();

  // hd heads maths: a role of the school's own that allows learning.overview, given at the department
  const role = data(await run('iam.define_role', { tenantId, name: 'Head of department', actions: ['learning.overview'] }, 'o'));
  ok(code(await run('iam.assign_role', { tenantId, unitId: maths, personId: 'hd', role: role.id }, 'o')) === 'ok', 'hd heads maths');

  /* outcomes: lo1 mapped to q1 and q2, lo2 to q3 and q4, lo3 mapped to nothing and taught nowhere */
  const t = store.db.t;
  const outcome = (id, code_) => ({
    id,
    tenantId,
    frameworkId: null,
    code: code_,
    text: `Outcome ${code_}`,
    lang: 'en',
    subject: 'math',
    taxonomy: null,
    levels: [],
    release: null,
    madeBy: 'o',
    madeAt: now,
  });
  t.learningOutcomes.push(outcome('lo_one00001', 'M1'), outcome('lo_two00001', 'M2'), outcome('lo_three0001', 'M3'));
  for (const [o, item] of [
    ['lo_one00001', 'q1'],
    ['lo_one00001', 'q2'],
    ['lo_two00001', 'q3'],
    ['lo_two00001', 'q4'],
  ])
    t.outcomeMaps.push({
      id: `om_${o}${item}`,
      tenantId,
      outcomeId: o,
      kind: 'item',
      subject: 'math',
      item,
      target: null,
      madeBy: 'o',
      madeAt: now,
    });
  // A's and C's published plans teach lo1; B's draft plan names lo2 (a draft is not taught)
  for (const [id, k, status, outcomes] of [
    ['lp_a0000001', 'A', 'published', ['lo_one00001']],
    ['lp_c0000001', 'C', 'published', ['lo_one00001']],
    ['lp_b0000001', 'B', 'draft', ['lo_two00001']],
  ])
    t.lessonPlans.set(id, { id, tenantId, classId: classOf[k], status, outcomes });

  /* answers in February: everyone gets q1 and q2 right (lo1), q3 and q4 wrong (lo2) */
  let k = 0;
  const answer = (item, right, at) => {
    k++;
    return {
      eventId: `ev_${String(k).padStart(5, '0')}`,
      type: 'answer.given',
      subject: 'math',
      item,
      day: new Date(at).toISOString().slice(0, 10),
      hlc: `${String(at).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev`,
      data: { ok: right },
    };
  };
  now = Date.UTC(2027, 1, 20, 9);
  const T = Date.UTC(2027, 1, 10, 10);
  for (const [i, p] of ALL.entries()) {
    const evs = [
      answer('q1', true, T + i),
      answer('q2', true, T + 100 + i),
      answer('q3', false, T + 200 + i),
      answer('q4', false, T + 300 + i),
    ];
    ok(code(await run('learn.share_events', { tenantId, contractId: contracts[p], events: evs }, p)) === 'ok', `setup: ${p} sends answers`);
  }
  // a person approved lrn_a1's exam diagnosis (lo1 not yet): it outranks their practice; lrn_a2's is only a draft
  const dx = (learnerId, status) => ({
    id: `dx_${learnerId}`,
    tenantId,
    examId: 'ex_maths001',
    classId: classOf.A,
    learnerId,
    status,
    finalisedAt: Date.UTC(2027, 1, 12, 9),
    outcomes: [{ outcomeId: 'lo_one00001', state: 'not_yet', misconceptions: [] }],
  });
  t.examDiagnoses.set(`${tenantId}\u0000ex_maths001\u0000lrn_a1`, dx('lrn_a1', 'approved'));
  t.examDiagnoses.set(`${tenantId}\u0000ex_maths001\u0000lrn_a2`, dx('lrn_a2', 'draft'));
  // the misconceptions that persist (phase-4 review S3-04): a quiz of maths' six learners shows "heavier_faster", a later
  // one still shows it for four of them; science's six (one teacher) show "used_up"; a draft never counts
  const mis = (examId, learnerId, classId, at, codes, status = 'approved') =>
    t.examDiagnoses.set(`${tenantId}\u0000${examId}\u0000${learnerId}`, {
      id: `dx_${examId}_${learnerId}`,
      tenantId,
      examId,
      classId,
      learnerId,
      status,
      finalisedAt: at,
      outcomes: [
        {
          outcomeId: 'lo_three0001',
          state: 'no_evidence',
          misconceptions: codes.map(m => ({ misconception: m, subtype: null, families: 2, support: 'moderate', positions: [1] })),
        },
      ],
    });
  for (const k of ['A', 'B'])
    for (const [i, l] of learnersOf[k].entries()) {
      mis('ex_quiz00001', l, classOf[k], Date.UTC(2027, 1, 8, 9), ['heavier_faster']);
      mis('ex_quiz00002', l, classOf[k], Date.UTC(2027, 1, 15, 9), i === 0 ? [] : ['heavier_faster']);
    }
  for (const l of learnersOf.C) mis('ex_quiz00003', l, classOf.C, Date.UTC(2027, 1, 8, 9), ['used_up']);
  mis('ex_quiz00004', learnersOf.A[0], classOf.A, Date.UTC(2027, 1, 16, 9), ['used_up'], 'draft');

  /* before the worker ran: pending */
  const get = (input, asker) => run('report.get_programme_learning', { tenantId, ...input }, asker);
  const before = data(await get({}, 'o'));
  ok(before.pending === true && before.view === 'coverage', 'before the first run the report says pending (coverage is the default view)');
  ok(
    PROGRAMME_REPORT.defaultView === 'coverage' && PROGRAMME_REPORT.operation === 'report.get_programme_learning',
    'S1-REP’s hook names it',
  );

  /* the worker */
  ok((await refresh()).tenants === 1, 'the worker works the school out');
  ok((await types()).filter(x => x === 'noema.report.ProgrammeLearningRefreshed.v1').length === 1, 'ProgrammeLearningRefreshed emitted');
  ok((await refresh()).tenants === 0, 'not again before a day passes');

  /* A — coverage, the default view, at the school */
  const cov = data(await get({}, 'o'));
  const row = (d, id) => d.outcomes?.find(x => x.outcome.id === id);
  const lo1 = row(cov, 'lo_one00001');
  const lo2 = row(cov, 'lo_two00001');
  const lo3 = row(cov, 'lo_three0001');
  ok(cov.pending === false && cov.unit?.id === root && cov.outcomes?.length === 3, 'coverage: every outcome of the school, at its root');
  ok(lo1?.classes === 4 && lo1?.planned === 2 && lo1?.taught === 2, 'lo1: planned and taught in 2 of 4 classes (published plans only)');
  ok(lo2?.planned === 0 && lo2?.gaps.includes('not_taught'), 'lo2: a draft plan teaches nothing, a gap');
  ok(lo3?.gaps.includes('not_taught') && lo3?.gaps.includes('not_assessed'), 'lo3: neither taught nor assessed');

  /* results: k-anonymous, one teacher, differencing */
  const at = async (unitId, asker = 'o') => data(await get({ unitId, outcomeId: 'lo_one00001' }, asker));
  const mathsLo1 = await at(maths);
  const res = mathsLo1.outcomes?.[0]?.result;
  ok(res && res.n === 6 && res.counted === 6, 'maths: six learners of two teachers are shown');
  ok(
    res?.mastered === 5 && res?.notYet === 1 && res?.fromExams === 1 && res?.fromPractice === 5,
    'an approved exam diagnosis outranks practice; a draft counts for nothing',
  );
  ok(
    row(await at(science), 'lo_one00001')?.result?.hidden === 'one_teacher',
    'science: six learners all taught by one teacher are held back (no teacher ranked)',
  );
  const upperR = row(await at(upper), 'lo_one00001')?.result;
  const rootR = row(await at(root), 'lo_one00001')?.result;
  ok(
    [upperR?.hidden, rootR?.hidden].includes('differencing') && !(upperR?.hidden === undefined && rootR?.hidden === undefined),
    'the school and its section differ by two learners: one of them is held back (differencing)',
  );
  ok(
    mathsLo1.byClass?.length === 2 && mathsLo1.byClass.every(c => c.result === undefined && c.n === undefined),
    'by class: coverage only, no results',
  );
  for (const r of [res, upperR, rootR].filter(x => x && x.hidden === undefined))
    ok(r.n >= 5, 'every result shown has at least five learners');

  /* class units: coverage only */
  const clsCov = data(await get({ unitId: unitOf.A }, 'o'));
  ok(
    clsCov.outcomes?.every(o => o.result === undefined && !o.gaps.includes('low_mastery')),
    'a class unit’s coverage carries no result',
  );
  for (const view of ['heatmap', 'trend', 'policies'])
    ok(why(await get({ unitId: unitOf.A, view }, 'o')) === 'class_unit', `a class unit has no ${view}`);

  /* B — heat map: the unit and the units right below it (no class), outcomes as columns */
  const hm = data(await get({ unitId: upper, view: 'heatmap' }, 'o'));
  ok(hm.units?.map(u => u.id).join() === [upper, maths, science].join(), 'heat map rows: the section, then its departments by name');
  ok(hm.columns?.length === 3 && hm.cells?.length === 9, 'heat map: a cell per unit and outcome');
  ok(
    hm.cells?.find(c => c.unitId === science && c.outcomeId === 'lo_one00001')?.hidden === 'one_teacher',
    'heat map: the held back cell says only why',
  );

  /* C — trend: week by week, the fixed cohort */
  const tr = data(await get({ unitId: maths, view: 'trend', outcomeId: 'lo_one00001' }, 'o'));
  const all = tr.series?.find(s => s.outcomeId === '');
  const one = tr.series?.find(s => s.outcomeId === 'lo_one00001');
  ok(all && one && one.weeks.length === tr.run.weeks && one.n === 6, 'trend: every week for the same six learners');
  const w = one?.weeks ?? [];
  ok(
    w.length > 1 &&
      w[0].mastered + w[0].developing + w[0].notYet <= w[w.length - 1].mastered + w[w.length - 1].developing + w[w.length - 1].notYet,
    'trend: evidence only grows over the weeks',
  );

  /* the owner's B: the misconceptions that persist (S3-04) */
  const mc = data(await get({ unitId: maths, view: 'misconceptions' }, 'o'));
  const hf = mc.misconceptions?.find(m => m.code === 'heavier_faster');
  ok(
    hf &&
      hf.classes === 2 &&
      hf.ofClasses === 2 &&
      hf.seen === 6 &&
      hf.stillFew === true &&
      hf.still === undefined &&
      hf.stillShare === undefined,
    'misconceptions: seen in both maths classes by six learners; four still after the second quiz, shown as fewer than five (S2-R2-09)',
  );
  ok(!mc.misconceptions?.some(m => m.code === 'used_up'), 'a draft diagnosis counts for nothing');
  const sci = data(await get({ unitId: science, view: 'misconceptions' }, 'o'));
  ok(
    sci.misconceptions?.find(m => m.code === 'used_up')?.hidden === 'one_teacher',
    'science: one teacher’s classes, held back with the reason only',
  );
  ok(why(await get({ unitId: unitOf.A, view: 'misconceptions' }, 'o')) === 'class_unit', 'a class unit has no misconceptions');
  ok(code(await get({ unitId: maths, view: 'misconceptions' }, 'hd')) === 'ok', 'the head of maths reads them');
  ok(code(await get({ unitId: maths, view: 'misconceptions' }, 'tch_one')) !== 'ok', 'a teacher without the role reads none');

  /* the owner's C, third tab: the policies in force and the change while each was (S3-04) */
  const pol = data(await get({ unitId: maths, view: 'policies' }, 'o'));
  ok(
    pol.policies?.length === 1 && pol.policies[0].policy === 'catalogue-defaults' && pol.policies[0].weeks === pol.run.weeks,
    'policies: no published policy, the catalogue’s defaults the whole window',
  );
  ok(
    typeof pol.policies?.[0]?.change === 'number' || pol.policies?.[0]?.hidden,
    'policies: a change of the share mastered, or why it is held back',
  );
  // review S2-R2-12: a policy published after the run's window (an hour after it was worked out, inside the last week's
  // seven days) is not in force in it: the last week ends with the window
  const after = Date.parse(pol.run.computedAt) + 3_600_000;
  await store.transact('o', tx =>
    tx.policy.publish({
      tenantId,
      id: 'late@1.0.0',
      name: 'late',
      version: '1.0.0',
      release: 'r',
      bindings: [],
      coverage: { bound: 0, pending: 0, total: 0 },
      complete: true,
      publishedBy: 'o',
      publishedAt: after,
    }),
  );
  const pol2 = data(await get({ unitId: maths, view: 'policies' }, 'o'));
  ok(
    pol2.policies?.length === 1 && pol2.policies[0].policy === 'catalogue-defaults',
    'policies: one published after the window is not in force in its last week (S2-R2-12)',
  );

  /* no individual and no teacher in any answer */
  const answers = JSON.stringify([cov, mathsLo1, hm, tr, clsCov, mc, sci, pol]);
  ok(!ALL.some(p => answers.includes(p)) && !TEACHERS.some(p => answers.includes(p)), 'no learner’s and no teacher’s id in any answer');

  /* readers */
  ok(code(await get({ unitId: maths }, 'hd')) === 'ok', 'the head reads their department');
  ok(code(await get({ unitId: unitOf.A }, 'hd')) === 'ok', 'and a class below it (coverage)');
  for (const u of [root, upper, science]) ok(code(await get({ unitId: u }, 'hd')) !== 'ok', 'but not a unit above or beside it');
  ok(code(await get({}, 'hd')) !== 'ok', 'nor the school (the root is the default)');
  for (const p of ['tch_one', 'lrn_a1', 'grd', 'stranger']) ok(code(await get({ unitId: maths }, p)) !== 'ok', `${p} reads nothing`);

  /* refusals */
  ok(why(await get({ outcomeId: 'lo_nothing01' }, 'o')) === 'outcome_unknown', 'an unknown outcome');
  ok(why(await get({ frameworkId: 'fw_nothing01' }, 'o')) === 'framework_unknown', 'an unknown framework');
  ok(why(await get({ after: 'lo_nothing01' }, 'o')) === 'cursor_unknown', 'an unknown page');
  const page = data(await get({ limit: 2 }, 'o'));
  ok(page.outcomes?.length === 2 && page.next, 'a page of two, and the next');
  ok(data(await get({ after: page.next }, 'o')).outcomes?.length === 1, 'the next page');

  /* a refresh asked for: due once an hour has passed since the last run */
  ok(
    (await store.transact('hd', tx => requestProgrammeRefresh(tx, tenantId, now))) === false,
    'the head of a department may not ask for the school’s refresh',
  );
  ok((await store.transact('o', tx => requestProgrammeRefresh(tx, tenantId, now))) === true, 'a manager asks for a refresh');
  ok(data(await get({}, 'o')).run?.refreshAsked === true, 'the report says a refresh was asked for');
  ok((await refresh()).tenants === 0, 'not within the hour');
  now += 61 * 60_000;
  ok((await refresh()).tenants === 1, 'an hour later it runs');
  ok(data(await get({}, 'o')).run?.refreshAsked === false, 'and the request is done');
  now += 4 * DAY;
  ok(data(await get({}, 'o')).run?.stale === true, 'a run older than three days is stale');

  /* S1-REP's tab (docs/adr/095): kept as a report snapshot, exported, and its refresh asks the worker for the next run */
  const cal = data(
    await run(
      'org.define_calendar',
      {
        tenantId,
        unitId: root,
        revision: 0,
        periods: [{ kind: 'term', name: 'Spring term', startsOn: '2027-01-11', endsOn: '2027-06-30' }],
      },
      'o',
    ),
  );
  const termId = cal.periods?.find(p => p.kind === 'term')?.id;
  ok(!!termId && REPORT_KINDS.includes(PROGRAMME_REPORT.id), 'S1-REP lists this report as a tab; the school has a term');
  const tab = await run('report.refresh', { tenantId, kind: PROGRAMME_REPORT.id, termId }, 'o');
  const table = data(tab).report;
  ok(
    code(tab) === 'ok' && table?.kind === 'programme_learning' && table.rows[0]?.level === 'school',
    'o keeps the tab of the whole school',
  );
  const mathsRow = table?.rows.find(r => r.id === maths);
  const mathsAll = mathsLo1.all;
  ok(
    mathsRow?.cells.outcomes === 3 && mathsRow?.cells.learners === (mathsAll && mathsAll.hidden === undefined ? mathsAll.n : null),
    'the department’s row: the school’s outcomes and its learners as the worker kept them',
  );
  ok(table?.rows.find(r => r.id === science)?.suppressed.includes('mastered'), 'a unit the worker held back is suppressed in the tab');
  ok(
    !table?.rows.some(r => r.level === 'class') && table?.rows.filter(r => r.id === root).length === 0,
    'no class row, the root once (as the school)',
  );
  ok(
    (table?.rows ?? []).every(r => r.cells.learners === null || r.cells.learners >= 5),
    'every number about learners stands on at least five',
  );
  ok(data(await get({}, 'o')).run?.refreshAsked === true, 'refreshing the tab asks the worker for its next run');
  ok(
    code(await run('report.refresh', { tenantId, kind: PROGRAMME_REPORT.id, unitId: maths, termId }, 'hd')) === 'ok',
    'the head keeps their department’s',
  );
  ok(
    why(await run('report.refresh', { tenantId, kind: PROGRAMME_REPORT.id, unitId: upper, termId }, 'hd')) === 'not_allowed',
    'not the section above',
  );
  ok(
    why(await run('report.refresh', { tenantId, kind: PROGRAMME_REPORT.id, termId }, 'tch_one')) === 'not_allowed',
    'a teacher keeps none',
  );
  const exp = await run('integ.export_report', { tenantId, report: PROGRAMME_REPORT.id, termId, format: 'csv' }, 'o');
  ok(
    code(exp) === 'ok' && data(exp).receipt?.snapshotId === data(tab).snapshot?.id && data(exp).receipt?.rows > 0,
    'exported from the kept tab, with a receipt',
  );
  ok(data(await run('integ.get_export', { tenantId, exportId: data(exp).receipt?.id }, 'o')).same === true, 'made again: the same');
  const tabText = JSON.stringify([table, data(exp).content]);
  ok(
    !ALL.some(p => tabText.includes(p)) && !TEACHERS.some(p => tabText.includes(p)),
    'no learner’s and no teacher’s id in the tab or its export',
  );
  await run('org.set_feature', { tenantId, feature: 'programme_learning', enabled: false }, 'o');
  ok(
    why(await run('report.refresh', { tenantId, kind: PROGRAMME_REPORT.id, termId }, 'o')) === 'switched_off',
    'the tab follows this switch',
  );
  await run('org.set_feature', { tenantId, feature: 'programme_learning', enabled: true }, 'o');

  /* the switch */
  ok(
    code(await run('org.set_feature', { tenantId, feature: 'programme_learning', enabled: false }, 'o')) === 'ok',
    'the school switches it off',
  );
  ok(why(await get({}, 'o')) === 'switched_off' || code(await get({}, 'o')) === 'state.switched_off', 'switched off: refused');
  ok((await refresh()).tenants === 0, 'switched off: not worked out');
  await run('org.set_feature', { tenantId, feature: 'programme_learning', enabled: true }, 'o');
  ok(code(await get({}, 'o')) === 'ok', 'on again');

  /* refusals audited */
  const denied = (t.audit.get(tenantId) ?? []).filter(a => a.action === 'report.get_programme_learning' && a.outcome === 'denied');
  ok(denied.length >= 4, 'refusals are audited');

  /* words in five languages for every rule, reason, gap */
  const words = loc => {
    const f = loc === 'en' ? 'en.arb' : path.join('drafts', `${loc}.arb`);
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'inst-programme', f), 'utf8'));
  };
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const w_ = words(loc);
    for (const r of PROGRAMME_RULES) ok(typeof w_[`inst.programme.problem.${r}`] === 'string', `${loc}: words for ${r}`);
    for (const r of HIDDEN_REASONS) ok(typeof w_[`inst.programme.hidden.${r}`] === 'string', `${loc}: words for ${r}`);
    for (const g of GAP_KINDS) ok(typeof w_[`inst.programme.gap.${g}`] === 'string', `${loc}: words for ${g}`);
    ok(typeof w_['inst.programme.never_ranked'] === 'string', `${loc}: no teacher is ranked, in words`);
  }

  console.log(`school_learning: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
