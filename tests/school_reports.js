#!/usr/bin/env node
// Gate of plan S1-REP (docs/adr/095): the school's reports, the staff's workload, the anonymous course evaluation and the
// exports over the operation bus, in memory. The tabs (attendance, results, homework load, exam calendar) read a unit's
// subtree and a term; no number stands on fewer than five learners (suppressed, small bins merged). The workload is a fact
// sheet listed by person, never a ranking and never beside their learners' results; a member of the staff reads their own
// row. A kept snapshot (report.refresh) is what the tabs and the exports read. An evaluation is opened for a class for a
// window; its learners answer once and anonymously (the answers name no one, a separate ledger keeps only who answered);
// the results show once it is closed with at least five answers; free text reaches the teachers only once a person who
// does not teach the course approved it, and never an agent. Every export is audited and keeps a receipt (its rows and a
// sha-256), never its content; made again it says whether it came out the same. Each part behind its tenant's switch;
// every command emits its event and is audited; every refusal has its words in five languages.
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
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleLessonOperations } = await src('features/classroom/application/lessons.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleGradebookOperations } = await src('features/gradebook/application/gradebook.ts');
  const { handleSchoolReportOperations } = await src('features/analytics/application/school-reports.ts');
  const { handleEvaluationOperations } = await src('features/analytics/application/evaluations.ts');
  const { handleExportOperations } = await src('features/integrations/application/exports.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const R = await src('contracts/school-reports.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');

  // Monday 1 February 2027, 10:00 UTC
  const DAY = 86_400_000;
  let now = Date.UTC(2027, 1, 1, 10);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => require('crypto').randomBytes(k);
  const hmac = async (key, msg) => require('crypto').createHmac('sha256', Buffer.from(key, 'hex')).update(msg).digest('hex');
  const registry = defaultRegistry();
  const bus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleClassroomOperations(bus, deps);
  handleLessonOperations(bus, { ...deps, random, hmac });
  handleFeatureSwitchOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleMemberOperations(bus, deps);
  handleUnitRoleOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleNotifyOperations(bus, { ...deps, vapidPublicKey: null });
  handleGradebookOperations(bus, deps);
  // as src/composition/api.ts wires them
  handleSchoolReportOperations(bus, deps);
  handleEvaluationOperations(bus, { ...deps, random });
  handleExportOperations(bus, deps);

  const who = (id, kind = 'person') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker, kind) => bus.call(op, input, who(asker, kind));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);
  const commands = new Set(
    registry
      .list()
      .filter(d => d.kind === 'command')
      .map(d => d.name),
  );
  const emitted = new Map();
  const run = async (op, input, asker, kind) => {
    const r = await call(op, input, asker, kind);
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const data = r => (r.ok ? r.value.data : null);
  const arb = (comp, loc) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];
  const refusals = new Set();
  const refused = (r, rule, what) => {
    if (!r.ok && r.error.params?.rule) refusals.add(r.error.params.rule);
    ok(why(r) === rule, `${what} (got ${why(r)})`);
  };
  const iso = t => new Date(t).toISOString();

  /* a school: o owns it; t teaches 7A (learners l1–l6), u teaches 7B (m1–m3); h heads year 7 (may see its learners),
     s runs year 7 (may manage it and see its learners) */
  const tenantId = 'tn_school92';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      {
        id: tenantId,
        kind: 'school',
        name: 'School 92',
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
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['h', 'teacher'],
    ['s', 'teacher'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c7a = data(await call('class.create_space', { tenantId, title: '7A maths' }, 't')).id;
  const c7b = data(await call('class.create_space', { tenantId, title: '7B maths' }, 'u')).id;
  const invA = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c7a }, 't'));
  const invB = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c7b }, 'u'));
  const LA = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6'];
  const LB = ['m1', 'm2', 'm3'];
  for (const p of LA) await call('enrol.accept_invitation', { code: invA.code }, p);
  for (const p of LB) await call('enrol.accept_invitation', { code: invB.code }, p);
  const mk = async (parentId, kind, name, extra = {}) =>
    data(await call('org.create_unit', { tenantId, ...(parentId ? { parentId } : {}), kind, name, ...extra }, 'o'));
  const root = await mk(null, 'school', 'School 92');
  const year7 = await mk(root.id, 'section', 'Year 7');
  await mk(year7.id, 'class', '7A', { classId: c7a });
  await mk(year7.id, 'class', '7B', { classId: c7b });
  ok(!!root?.id && !!year7?.id, 'the school’s tree: the school, year 7, its two classes');
  const viewer = data(await call('iam.define_role', { tenantId, name: 'Year head', actions: ['learner.view'] }, 'o'));
  const runner = data(await call('iam.define_role', { tenantId, name: 'Year lead', actions: ['unit.manage', 'learner.view'] }, 'o'));
  await call('iam.assign_role', { tenantId, unitId: year7.id, personId: 'h', role: viewer.id }, 'o');
  await call('iam.assign_role', { tenantId, unitId: year7.id, personId: 's', role: runner.id }, 'o');
  const cal = data(
    await call(
      'org.define_calendar',
      {
        tenantId,
        unitId: root.id,
        revision: 0,
        periods: [{ kind: 'term', name: 'Second term', startsOn: '2027-01-11', endsOn: '2027-03-31' }],
      },
      'o',
    ),
  );
  const termId = cal?.periods.find(p => p.kind === 'term')?.id;
  ok(!!termId, 'the school’s calendar has its second term');
  // attendance: three lessons of 7A (l1 absent at all), two of 7B
  for (const d of [3, 6, 9])
    await call(
      'class.record_attendance',
      {
        tenantId,
        classId: c7a,
        startsAt: iso(now - d * DAY),
        marks: LA.map(p => ({ learnerId: p, mark: p === 'l1' ? 'absent' : 'present' })),
      },
      't',
    );
  for (const d of [4, 8])
    await call(
      'class.record_attendance',
      { tenantId, classId: c7b, startsAt: iso(now - d * DAY), marks: LB.map(p => ({ learnerId: p, mark: 'present' })) },
      'u',
    );
  // results: 7A's gradebook (0–20) with a test each
  ok(
    code(
      await call(
        'grade.define_categories',
        { tenantId, classId: c7a, categories: [{ key: 'tests', name: 'Tests', weight: 100 }], scale: 'gr20' },
        't',
      ),
    ) === 'ok',
    't sets up 7A’s gradebook',
  );
  const marks = { l1: '8', l2: '11', l3: '13', l4: '14', l5: '16', l6: '19' };
  for (const p of LA)
    await call(
      'grade.record',
      { tenantId, classId: c7a, learnerId: p, category: 'tests', value: marks[p], takenAt: iso(now - 5 * DAY) },
      't',
    );

  /* 1 · the tabs: a unit's subtree and a term, nothing about fewer than five */
  const scope = { tenantId, termId };
  const att = await call('report.get_institution_report', { ...scope, kind: 'attendance' }, 'o');
  const rows = data(att)?.report.rows ?? [];
  ok(
    code(att) === 'ok' &&
      rows[0]?.level === 'school' &&
      rows.some(r => r.id === year7.id) &&
      rows.filter(r => r.level === 'class').length === 2,
    'attendance for the whole school: the top, year 7 and both classes, in the tree’s order',
  );
  const learnerCols = (data(att)?.report.columns ?? []).filter(c => c.learners).map(c => c.key);
  const small = rows.filter(r => r.learners < R.MIN_GROUP);
  ok(
    small.length >= 1 && small.every(r => learnerCols.every(k => r.cells[k] === null) && r.suppressed.length > 0),
    'a row of fewer than five learners (7B) shows no number about them: suppressed and named so',
  );
  const a7 = rows.find(r => r.id === c7a);
  ok(data(att)?.report.minGroup === 5 && a7 && rows.every(r => r.learners >= 5 || r.suppressed.length), 'the minimum group is five');
  const shownRows = rows.filter(r => !r.suppressed.length);
  ok(
    shownRows.length + small.length <= rows.length && rows.filter(r => r.suppressed.length).length >= 2,
    'and one more cell beside the lone small one, so that it cannot be worked out by difference',
  );
  // review S2-05: 7A is t's class alone, so its attendance is not shown (teachers are never compared); review S2-04: the
  // school, its root and year 7 (three levels above the classes) stay shown, each with both classes hidden beneath it
  ok(
    a7?.hidden === 'one_teacher' && learnerCols.every(k => a7.cells[k] === null),
    '7A is one teacher’s: its attendance is not shown (one_teacher)',
  );
  ok(
    rows.find(r => r.id === c7b)?.hidden === 'few_learners' && rows.filter(r => r.level !== 'class').every(r => !r.hidden),
    'year 7 and the levels above stand on two teachers and nine learners: shown',
  );
  const res = data(await call('report.get_institution_report', { ...scope, kind: 'results', unitId: year7.id }, 'o'));
  const resRow = id => res?.report.rows.find(r => r.id === id);
  ok(
    resRow(c7a)?.hidden === 'one_teacher' && resRow(year7.id)?.hidden === 'differencing' && resRow(year7.id).cells.mean === null,
    'results: 7A is t’s alone, and year 7, whose only grades are 7A’s, would give them away by difference: both hidden',
  );
  const resTop = res?.report.rows[0];
  ok(res?.report.unitId === year7.id && resTop?.level === 'unit', 'results of year 7: the unit at the top');
  ok(
    (res?.report.rows ?? []).every(r => (r.distribution ?? []).every(b => b.count === 0 || b.count >= 5)),
    'the distribution’s bins hold five learners or none (small ones merged)',
  );
  // review S2-R2-02: Year 8 with one class of two learners. In the school's report Year 8 is hidden (few_learners) and
  // Year 7 with it (differencing: the school's root less Year 7 would be Year 8). Asked for at Year 7 alone, the old
  // report showed Year 7's row at its top, and the root less it gave Year 8's two learners: now the manager's report of
  // Year 7 is suppressed over the whole school, as the school's is, and Year 7's row stays hidden
  const c8a = data(await call('class.create_space', { tenantId, title: '8A maths' }, 'h')).id;
  const inv8 = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c8a }, 'h'));
  for (const p of ['n1', 'n2']) await call('enrol.accept_invitation', { code: inv8.code }, p);
  const year8 = await mk(root.id, 'section', 'Year 8');
  await mk(year8.id, 'class', '8A', { classId: c8a });
  await call(
    'class.record_attendance',
    { tenantId, classId: c8a, startsAt: iso(now - 2 * DAY), marks: ['n1', 'n2'].map(p => ({ learnerId: p, mark: 'present' })) },
    'h',
  );
  const wide = data(await call('report.get_institution_report', { ...scope, kind: 'attendance' }, 'o'))?.report;
  const wideRow = id => wide?.rows.find(r => r.id === id);
  ok(
    wideRow(year8.id)?.hidden === 'few_learners' && wideRow(year7.id)?.hidden === 'differencing' && wideRow(root.id)?.cells.rate !== null,
    'the school’s attendance: Year 8 is two learners, Year 7 its complement under the root: both hidden',
  );
  const narrow = data(await call('report.get_institution_report', { ...scope, kind: 'attendance', unitId: year7.id }, 'o'))?.report;
  ok(
    narrow?.rows[0]?.id === year7.id &&
      narrow.rows[0].hidden === 'differencing' &&
      narrow.rows[0].cells.rate === null &&
      narrow.over === null,
    'asked for at Year 7, the manager’s report hides Year 7 too: worked out over the whole school (S2-R2-02)',
  );
  const readable = [...(wide?.rows ?? []), ...(narrow?.rows ?? [])].filter(r => r.cells.rate !== null).map(r => r.id);
  ok(!readable.includes(year7.id) && !readable.includes(year8.id), 'no two reports the manager can read give Year 8 by their difference');
  const head = data(await call('report.get_institution_report', { ...scope, kind: 'attendance', unitId: year7.id }, 'h'))?.report;
  ok(
    head?.over === year7.id && head.rows[0]?.hidden === undefined,
    'the year head, who reads Year 7 and nothing above, gets Year 7 worked out over Year 7: the widest tree they can ask about',
  );
  for (const kind of ['homework', 'exams'])
    ok(code(await call('report.get_institution_report', { ...scope, kind }, 'o')) === 'ok', `the ${kind} tab`);
  ok(
    code(await call('report.get_institution_report', { ...scope, kind: 'workload' }, 'o')) === 'input.invalid',
    'the workload is not a tab about learners',
  );
  ok(
    code(await call('report.get_institution_report', { ...scope, kind: 'attendance', unitId: year7.id }, 'h')) === 'ok',
    'h (learner.view in year 7) reads year 7',
  );
  ok(
    code(await call('report.get_institution_report', { ...scope, kind: 'attendance' }, 'h')) === 'auth.forbidden',
    'but not the whole school',
  );
  ok(
    code(await call('report.get_institution_report', { ...scope, kind: 'attendance', unitId: year7.id }, 't')) === 'auth.forbidden',
    'a teacher without a role reads no report',
  );
  ok(code(await call('report.get_institution_report', { ...scope, kind: 'attendance' }, 'l1')) === 'auth.forbidden', 'nor a learner');
  refused(
    await call('report.get_institution_report', { ...scope, kind: 'attendance', unitId: 'ou_nowhere1' }, 'o'),
    'unit_unknown',
    'an unknown unit is refused',
  );
  refused(
    await call('report.get_institution_report', { tenantId, termId: 'cp_nowhere1', kind: 'attendance' }, 'o'),
    'term_unknown',
    'an unknown term too',
  );
  ok(
    code(await call('report.get_institution_report', { ...scope, kind: 'attendance' }, 'stranger')) === 'state.not_found',
    'a stranger finds no school',
  );

  /* 2 · the staff's workload: a fact sheet, never a ranking */
  const wl = data(await call('report.get_teacher_workload', scope, 'o'));
  const staffRows = (wl?.report.rows ?? []).filter(r => r.level === 'staff');
  ok(
    staffRows.map(r => r.id).join() === [...staffRows.map(r => r.id)].sort().join() &&
      ['t', 'u'].every(p => staffRows.some(r => r.id === p)),
    'one row per member of the staff, listed by person (never by a number)',
  );
  ok(
    (wl?.report.columns ?? []).every(c => !c.learners) && !JSON.stringify(wl).match(/"(rank|ranking|mean|passing|rate)"/),
    'no column about learners’ results beside the staff, no rank',
  );
  ok(staffRows.find(r => r.id === 't')?.cells.classes === 1, 't teaches one class');
  const mine = data(await call('report.get_teacher_workload', { ...scope, personId: 't' }, 't'));
  ok(
    mine?.report.rows
      .filter(r => r.level === 'staff')
      .map(r => r.id)
      .join() === 't',
    't reads their own row',
  );
  ok(code(await call('report.get_teacher_workload', scope, 't')) === 'auth.forbidden', 'but nobody else’s');
  ok(code(await call('report.get_teacher_workload', { ...scope, personId: 'u' }, 't')) === 'auth.forbidden', 'not u’s');
  ok(
    code(await call('report.get_teacher_workload', { ...scope, unitId: year7.id }, 's')) === 'ok',
    's (unit.manage in year 7) reads year 7’s',
  );
  ok(
    code(await call('report.get_teacher_workload', { ...scope, unitId: year7.id }, 'h')) === 'auth.forbidden',
    'h (learner.view) does not',
  );

  /* 3 · a kept snapshot */
  const refreshed = await run('report.refresh', { ...scope, kind: 'attendance' }, 'o');
  const snap = data(refreshed)?.snapshot;
  ok(code(refreshed) === 'ok' && /^sn_/.test(snap?.id ?? ''), 'the owner keeps the attendance report (ReportRefreshed)');
  ok(code(await run('report.refresh', { ...scope, kind: 'workload' }, 'o')) === 'ok', 'and the workload');
  ok(
    data(await call('report.get_institution_report', { ...scope, kind: 'attendance' }, 'o'))?.snapshot?.id === snap?.id,
    'the tab reads the snapshot',
  );
  ok(
    data(await call('report.get_institution_report', { ...scope, kind: 'attendance', fresh: true }, 'o'))?.snapshot === null,
    'fresh: worked out again',
  );
  // review S2-R2-02: a kept report answers a reader whose widest tree is the one it was worked out over
  const headSnap = await run('report.refresh', { ...scope, kind: 'attendance', unitId: year7.id }, 'h');
  ok(
    code(headSnap) === 'ok' &&
      data(await call('report.get_institution_report', { ...scope, kind: 'attendance', unitId: year7.id }, 'h'))?.snapshot?.id ===
        data(headSnap).snapshot?.id,
    'the year head keeps Year 7’s report over Year 7, and reads it back',
  );
  const mgrRead = data(await call('report.get_institution_report', { ...scope, kind: 'attendance', unitId: year7.id }, 'o'));
  ok(
    mgrRead?.snapshot === null && mgrRead.report.rows[0]?.hidden === 'differencing',
    'the manager is not given it: worked out over the whole school instead, Year 7 hidden',
  );
  ok(
    code(await run('report.refresh', { ...scope, kind: 'attendance', unitId: year7.id }, 't')) === 'auth.forbidden',
    'a teacher keeps none',
  );

  /* 4 · the anonymous course evaluation */
  const qs = [
    { id: 'q1', kind: 'likert', prompt: 'The lessons were clear', options: [], multiple: false, required: true },
    { id: 'q2', kind: 'choice', prompt: 'The pace was', options: ['Slow', 'Right', 'Fast'], multiple: false, required: true },
    { id: 'q3', kind: 'text', prompt: 'What would you change?', options: [], multiple: false, required: false },
  ];
  refused(
    await run('report.save_evaluation_form', { tenantId, title: 'Bad', questions: [{ ...qs[1], options: ['Only'] }], revision: 0 }, 'o'),
    'questions',
    'a choice has two options at least',
  );
  ok(
    code(await run('report.save_evaluation_form', { tenantId, title: 'End of term', questions: qs, revision: 0 }, 't')) ===
      'auth.forbidden',
    'a teacher writes no questionnaire of the school',
  );
  const form = data(await run('report.save_evaluation_form', { tenantId, title: 'End of term', questions: qs, revision: 0 }, 'o'));
  ok(/^evf_/.test(form?.id ?? '') && form.revision === 1, 'the owner writes the questionnaire (EvaluationFormSaved)');
  ok(data(await call('report.list_evaluation_forms', { tenantId }, 't'))?.forms.length === 1, 'the staff read it');
  refused(
    await run('report.open_evaluation', { tenantId, formId: form.id, classId: c7a, closesAt: iso(now - DAY) }, 'o'),
    'window',
    'an evaluation closes in the future',
  );
  ok(
    code(await run('report.open_evaluation', { tenantId, formId: form.id, classId: c7a, closesAt: iso(now + 7 * DAY) }, 't')) ===
      'auth.forbidden',
    'a teacher opens none of their own course',
  );
  const evAr = await run('report.open_evaluation', { tenantId, formId: form.id, classId: c7a, closesAt: iso(now + 7 * DAY) }, 's');
  const evA = data(evAr);
  ok(evA?.state === 'open' && evA.teacherIds.includes('t'), 's opens it for 7A; t’s course is evaluated (EvaluationOpened)');
  const evB = data(await run('report.open_evaluation', { tenantId, formId: form.id, classId: c7b, closesAt: iso(now + 7 * DAY) }, 'o'));
  const toAnswer = data(await call('report.list_evaluations', { tenantId }, 'l1'));
  ok(toAnswer?.toAnswer.length === 1 && toAnswer.toAnswer[0].id === evA.id && toAnswer.toAnswer[0].done === false, 'l1 has one to answer');
  ok(data(await call('report.get_evaluation', { tenantId, evaluationId: evA.id }, 'l1'))?.questions.length === 3, 'with its questions');
  ok(
    why(await call('report.submit_evaluation', { tenantId, evaluationId: evA.id, answers: { q1: 4, q2: 1 } }, 'l1', 'agent')) ===
      'person_acts',
    'an agent answers for nobody',
  );
  refused(
    await run('report.submit_evaluation', { tenantId, evaluationId: evA.id, answers: { q1: 4, q2: 1 } }, 't'),
    'not_learner',
    'the course’s teacher does not answer',
  );
  ok(
    code(await run('report.submit_evaluation', { tenantId, evaluationId: evA.id, answers: { q1: 4, q2: 1 } }, 'm1')) === 'state.not_found',
    'a learner of another class finds no such evaluation',
  );
  refused(
    await run('report.submit_evaluation', { tenantId, evaluationId: evA.id, answers: { q1: 7, q2: 1 } }, 'l1'),
    'answers',
    'a Likert answer is 1–5',
  );
  refused(
    await run('report.submit_evaluation', { tenantId, evaluationId: evA.id, answers: { q2: 1 } }, 'l1'),
    'answers',
    'a required question is answered',
  );
  const texts = { l1: 'More worked examples please', l2: 'Slower on Fridays' };
  for (const [i, p] of LA.entries()) {
    const r = await run(
      'report.submit_evaluation',
      { tenantId, evaluationId: evA.id, answers: { q1: 1 + (i % 5), q2: i % 3, ...(texts[p] ? { q3: texts[p] } : {}) } },
      p,
    );
    ok(code(r) === 'ok' && data(r).done, `${p} answers (EvaluationSubmitted)`);
  }
  refused(
    await run('report.submit_evaluation', { tenantId, evaluationId: evA.id, answers: { q1: 5, q2: 0 } }, 'l1'),
    'already_answered',
    'once each',
  );
  ok(data(await call('report.list_evaluations', { tenantId }, 'l1'))?.toAnswer[0].done === true, 'l1 sees it done');
  for (const p of LB) await run('report.submit_evaluation', { tenantId, evaluationId: evB.id, answers: { q1: 3, q2: 1 } }, p);
  // what is kept: no answer names who gave it, or when
  const kept = await store.transact('o', tx => tx.schoolReports.shownAnswers(tenantId, evA.id, now + 30 * DAY));
  ok(
    kept.length === 6 && !JSON.stringify(kept).match(/"(l[1-6]|personId|learnerId|createdAt|at)"/),
    'the answers keep no person and no time',
  );
  const shut = await call('report.get_evaluation_results', { tenantId, evaluationId: evA.id }, 't');
  ok(
    data(shut)?.shown === false && data(shut).reason === 'not_closed' && data(shut).answered === 6,
    'while open: how many answered, no results',
  );
  ok(
    data(await call('report.list_evaluations', { tenantId }, 't'))?.staff.some(e => e.id === evA.id && e.answered === 6),
    't sees how many answered, never who',
  );
  refused(
    await run('report.close_evaluation', { tenantId, evaluationId: evA.id }, 'o').then(async r =>
      code(r) === 'ok' ? run('report.close_evaluation', { tenantId, evaluationId: evA.id }, 'o') : r,
    ),
    'already_closed',
    'closed (EvaluationClosed), and only once',
  );
  await run('report.close_evaluation', { tenantId, evaluationId: evB.id }, 'o');
  refused(
    await run('report.submit_evaluation', { tenantId, evaluationId: evA.id, answers: { q1: 5, q2: 0 } }, 'l6'),
    'not_open',
    'closed: no more answers',
  );
  const resA = data(await call('report.get_evaluation_results', { tenantId, evaluationId: evA.id }, 't'));
  const q1 = resA?.results.find(r => r.questionId === 'q1');
  ok(
    resA?.shown === true && q1?.counts.reduce((s, c) => s + c, 0) === 6 && typeof q1.mean === 'number',
    'closed with six answers: t reads the spread and the mean',
  );
  ok(resA?.results.find(r => r.questionId === 'q3')?.texts?.length === 0, 'free text not reviewed yet: none reaches the teacher');
  ok(
    code(await call('report.get_evaluation_results', { tenantId, evaluationId: evA.id }, 'u')) === 'state.not_found',
    'another teacher reads none of t’s course',
  );
  ok(code(await call('report.get_evaluation_results', { tenantId, evaluationId: evA.id }, 'l1')) === 'state.not_found', 'nor a learner');
  const resB = data(await call('report.get_evaluation_results', { tenantId, evaluationId: evB.id }, 'u'));
  ok(resB?.shown === false && resB.reason === 'too_few_answers' && !resB.results, 'three answers in 7B: no results shown');
  // free text: a person who does not teach the course reviews it
  ok(
    (data(await call('report.list_evaluation_comments', { tenantId }, 't'))?.comments.length ?? 0) === 0,
    't is never given their course’s texts to review',
  );
  ok(why(await call('report.list_evaluation_comments', { tenantId }, 's', 'agent')) === 'person_acts', 'an agent reads none');
  const pending = data(await call('report.list_evaluation_comments', { tenantId }, 's'))?.comments ?? [];
  ok(pending.length === 2 && pending.every(c => /^evc_/.test(c.id) && !('learnerId' in c)), 's has the two texts to review, without names');
  const keep = pending.find(c => c.body === texts.l1);
  const drop = pending.find(c => c.body === texts.l2);
  ok(
    data(await run('report.moderate_evaluation_comment', { tenantId, commentId: keep.id, decision: 'approve' }, 's'))?.status ===
      'approved',
    's approves one (EvaluationCommentModerated)',
  );
  ok(
    data(await run('report.moderate_evaluation_comment', { tenantId, commentId: drop.id, decision: 'reject' }, 's'))?.status === 'rejected',
    'and rejects the other',
  );
  refused(
    await run('report.moderate_evaluation_comment', { tenantId, commentId: keep.id, decision: 'reject' }, 'o'),
    'comment_reviewed',
    'reviewed once',
  );
  const withText = data(await call('report.get_evaluation_results', { tenantId, evaluationId: evA.id }, 't'));
  ok(
    JSON.stringify(withText?.results.find(r => r.questionId === 'q3')?.texts) === JSON.stringify([texts.l1]),
    't reads the approved text only',
  );
  const byAgent = data(await call('report.get_evaluation_results', { tenantId, evaluationId: evA.id }, 't', 'agent'));
  ok(
    byAgent?.textsWithheld === true && !JSON.stringify(byAgent).includes(texts.l1),
    'an agent never receives free text (no AI summary unseen)',
  );
  const pooled = data(await call('report.get_evaluation_results', { tenantId, formId: form.id }, 'o'));
  ok(
    pooled?.evaluations === 1 && pooled.answered === 6 && pooled.results.every(r => r.kind !== 'text'),
    'pooled: only evaluations shown on their own, no free text, no course beside course',
  );
  refused(await call('report.get_evaluation_results', { tenantId }, 'o'), 'which', 'an evaluation or a questionnaire is named');
  ok(
    code(await call('report.get_evaluation_results', { tenantId, formId: form.id }, 't')) === 'auth.forbidden',
    'a teacher reads no pooled results',
  );

  /* 5 · exports: audited, a receipt, never the content */
  const csv = await run('integ.export_report', { ...scope, report: 'attendance', format: 'csv' }, 'o');
  const rc = data(csv)?.receipt;
  ok(
    code(csv) === 'ok' && /^[0-9a-f]{64}$/.test(rc?.sha256 ?? '') && rc.snapshotId === snap?.id && rc.rows > 0,
    'attendance as CSV, from the kept snapshot, with its receipt (ReportExportRequested)',
  );
  ok(!/\b(l[1-6]|m[1-3])\b/.test(data(csv)?.content ?? 'l1'), 'the CSV names no learner');
  const sheet = data(await run('integ.export_report', { ...scope, report: 'workload', format: 'sheet' }, 'o'));
  ok(sheet?.sheet && sheet.mediaType === 'application/json', 'the workload as rows for a spreadsheet');
  ok(
    code(await run('integ.export_report', { ...scope, report: 'attendance', format: 'csv' }, 't')) === 'auth.forbidden',
    'a teacher exports no report',
  );
  const hx = data(await run('integ.export_report', { ...scope, unitId: year7.id, report: 'results', format: 'csv' }, 'h'));
  ok(!!hx?.receipt, 'h exports year 7’s results');
  const or = await run('integ.export_oneroster_results', { tenantId, classId: c7a }, 'o');
  const names = (data(or)?.files ?? [])
    .map(f => f.name)
    .sort()
    .join();
  ok(code(or) === 'ok' && names === 'categories.csv,lineItems.csv,results.csv', '7A’s grades as OneRoster 1.2 (OneRosterExportRequested)');
  ok(!/More worked|Tests,.*@/.test(JSON.stringify(data(or)?.files)), 'with no name, e-mail or comment');
  refused(
    await run('integ.export_oneroster_results', { tenantId, classId: c7b }, 'o'),
    'no_gradebook',
    'a class without a gradebook has nothing to export',
  );
  ok(code(await run('integ.export_oneroster_results', { tenantId, classId: c7a }, 's')) === 'auth.forbidden', 'OneRoster: a manager’s');
  const again = data(await call('integ.get_export', { tenantId, exportId: rc.id }, 'o'));
  ok(
    again?.same === true && again.receipt.sha256 === rc.sha256 && again.content === data(csv).content,
    'made again, it comes out the same',
  );
  ok(data(await call('integ.list_exports', { tenantId }, 'o'))?.exports.length === 4, 'the owner lists every receipt');
  ok(data(await call('integ.list_exports', { tenantId }, 'h'))?.exports.length === 1, 'h, their own');
  ok(code(await call('integ.get_export', { tenantId, exportId: rc.id }, 'h')) === 'state.not_found', 'h reads no one else’s export');
  const xp = (await store.transact('o', tx => tx.schoolReports.exports(tenantId, 100))) ?? [];
  ok(xp.length === 4 && !JSON.stringify(xp).includes('7A maths'), 'a receipt keeps no content');

  /* 6 · switches */
  for (const [f, op, input] of [
    ['school_reports', 'report.get_institution_report', { ...scope, kind: 'attendance' }],
    ['course_evaluation', 'report.list_evaluations', { tenantId }],
    ['report_exports', 'integ.list_exports', { tenantId }],
  ]) {
    ok(code(await run('org.set_feature', { tenantId, feature: f, enabled: false }, 'o')) === 'ok', `the owner switches ${f} off`);
    ok(why(await call(op, input, 'o')) === 'switched_off', `off: ${op} is refused`);
    await run('org.set_feature', { tenantId, feature: f, enabled: true }, 'o');
  }
  ok(code(await call('report.get_institution_report', { ...scope, kind: 'attendance' }, 'o')) === 'ok', 'on again: the data stayed');
  const switched = FEATURE_OPERATIONS.school_reports.concat(FEATURE_OPERATIONS.course_evaluation, FEATURE_OPERATIONS.report_exports);
  const declared = registry
    .list()
    .filter(d =>
      /^(report\.(get_institution_report|get_teacher_workload|refresh|\w*evaluation\w*)|integ\.(export_report|export_oneroster_results|list_exports|get_export))$/.test(
        d.name,
      ),
    );
  ok(
    declared.length === 17 && declared.every(d => switched.includes(d.name) && d.runs === 'server'),
    `every operation is in the registry, on the server and behind its switch (${declared.length})`,
  );

  /* 7 · events, audit, words */
  const ops = [
    'report.refresh',
    'report.save_evaluation_form',
    'report.open_evaluation',
    'report.close_evaluation',
    'report.submit_evaluation',
    'report.moderate_evaluation_comment',
    'integ.export_report',
    'integ.export_oneroster_results',
  ];
  ok(
    ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '),
  );
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(
    named.length >= ops.length && named.every(t => types.has(t)),
    'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '),
  );
  const evts = await all();
  ok(!evts.some(e => /More worked|Slower on Fridays/.test(JSON.stringify(e.data))), 'the events carry ids, never what was written');
  ok(
    evts
      .filter(e => e.type === 'noema.report.EvaluationSubmitted.v1')
      .every(e => Object.keys(e.data).sort().join() === 'evaluationId,tenantId'),
    'an answer’s event names the evaluation only',
  );
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(
    ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change is audited: ' + ops.filter(op => !audit.some(r => r.action === op && r.outcome === 'ok')).join(', '),
  );
  ok(
    audit.some(r => r.action === 'integ.get_export' && r.outcome === 'ok'),
    'an export made again is audited too',
  );
  ok(!audit.some(r => /More worked|Slower on Fridays/.test(JSON.stringify(r))), 'the audit keeps codes, never the text');
  ok(
    audit.some(r => r.action === 'report.submit_evaluation' && r.outcome === 'denied' && r.reasons.join() === 'already_answered'),
    'a refusal is audited with its rule',
  );
  for (const loc of LOCS) {
    const cat = arb('inst-reports', loc);
    const absent = [
      ...R.REPORTS_RULES.map(r => `inst.reports.problem.${r}`),
      ...R.REPORT_KINDS.map(s => `inst.reports.kind.${s}`),
      ...R.ROW_LEVELS.map(s => `inst.reports.level.${s}`),
      ...R.QUESTION_KINDS.map(s => `inst.reports.question.kind.${s}`),
      ...R.EXPORT_KINDS.map(s => `inst.reports.export.kind.${s}`),
      ...Array.from({ length: R.LIKERT_POINTS }, (_, i) => `inst.reports.likert.${i + 1}`),
      'inst.reports.suppressed',
      'inst.reports.notRanking',
      'inst.reports.evaluation.anonymous',
    ].filter(k => typeof cat[k] !== 'string');
    ok(!absent.length, `${loc}: every refusal, tab, level, question kind and export has its words (${absent.join(', ')})`);
    ok(
      !Object.entries(cat).some(([k, v]) => k.startsWith('inst.reports.problem.') && /\bclass(es)?\b/i.test(v)),
      `${loc}: no refusal says “class”: the school’s word comes in {classWord}`,
    );
  }
  const cols = new Set([...(data(att)?.report.columns ?? []), ...(wl?.report.columns ?? [])].map(c => c.key));
  ok(
    [...cols].every(c => typeof arb('inst-reports', 'en')[`inst.reports.column.${c}`] === 'string'),
    'every column has its words',
  );
  ok([...refusals].length >= 12, `the refusals met here (${[...refusals].sort().join(', ')})`);

  console.log(`school_reports: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
