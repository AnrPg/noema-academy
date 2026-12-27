#!/usr/bin/env node
// Gate of plan S1-GRD (docs/adr/091): early warnings, progress reports, normalisation and the portfolio over the operation
// bus, in memory. The school sets its grade rules (the warnings' thresholds, who may normalise). An early warning is a
// suggestion to the staff only, with explainable signals (attendance from S1-CLS, grades from the gradebook; missing and
// late work in the unit tests) — never shown to the learner or the family, never an agent's to act on; a person reviews it
// and decides. Progress reports go draft → in review → approved → sent; an AI drafts a comment only as a draft a person
// approves; a person sends it to the learner and the guardians who receive reports, who read it once sent and never see
// who drafted it. Normalisation is previewed, applied by whom the rules allow, recorded and undone; the raw grades never
// change (the acceptance of the plan), groups under five are never compared, teachers are never ranked; IRT reads the
// item scores of an exam's released results (S1-MARK) as the composition root wires them. The learner
// curates their portfolio and chooses who reads each piece; the staff comment. Each part behind its tenant's switch;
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
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleGradebookOperations } = await src('features/gradebook/application/gradebook.ts');
  const { handleGradesOperations } = await src('features/gradebook/application/grades.ts');
  const { handlePortfolioOperations } = await src('features/analytics/application/portfolio.ts');
  const { combinedResponses, examSheetResponses } = await src('features/gradebook/application/item-responses.ts');
  const { markedResponses } = await src('adapters/exam-results/marking.ts');
  const { DEFAULT_DELIVERY } = await src('contracts/exams.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const G = await src('contracts/grades.ts');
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
  handleConsentOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleNotifyOperations(bus, { ...deps, vapidPublicKey: null });
  handleGradebookOperations(bus, deps);
  // as src/composition/api.ts wires it: IRT reads the exams' sheets and S1-MARK's released item scores
  handleGradesOperations(bus, { ...deps, itemResponses: combinedResponses(examSheetResponses, markedResponses) });
  handlePortfolioOperations(bus, deps);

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

  /* a school: o owns it; t teaches 3B (learners l1–l6; g is l1's guardian); u teaches 3C (m) */
  const tenantId = 'tn_school91';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      {
        id: tenantId,
        kind: 'school',
        name: 'School 91',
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
    ['g', 'guardian'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c3b = data(await call('class.create_space', { tenantId, title: '3B maths' }, 't')).id;
  const c3c = data(await call('class.create_space', { tenantId, title: '3C maths' }, 'u')).id;
  const inv = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c3b }, 't'));
  const invC = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c3c }, 'u'));
  const L = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6'];
  for (const p of L) await call('enrol.accept_invitation', { code: inv.code }, p);
  await call('enrol.accept_invitation', { code: invC.code }, 'm');
  ok(code(await call('iam.add_relation', { tenantId, kind: 'guardian_of', from: 'g', to: 'l1' }, 'o')) === 'ok', 'g is the guardian of l1');
  const cls = { tenantId, classId: c3b };
  const categories = [
    { key: 'tests', name: 'Tests', weight: 60 },
    { key: 'exam', name: 'Exam', weight: 40 },
  ];
  ok(code(await call('grade.define_categories', { ...cls, categories, scale: 'gr20' }, 't')) === 'ok', 't sets up 3B’s gradebook (0–20)');
  ok(code(await call('grade.define_categories', { tenantId, classId: c3c, categories, scale: 'gr20' }, 'u')) === 'ok', 'u sets up 3C’s');
  const rec = (learnerId, category, value, daysAgo, by = 't', classId = c3b) =>
    call('grade.record', { tenantId, classId, learnerId, category, value, takenAt: iso(now - daysAgo * DAY) }, by);
  // l1's tests fall from 16 to 10 over the last four weeks; the others hold steady
  for (const [v, d] of [
    ['16', 25],
    ['16', 20],
    ['10', 5],
    ['10', 2],
  ])
    await rec('l1', 'tests', v, d);
  for (const p of L.slice(1)) for (const d of [25, 20, 5, 2]) await rec(p, 'tests', '14', d);
  // the term's exam, one grade each
  const exam = { l1: '9', l2: '12', l3: '13', l4: '15', l5: '17', l6: '19' };
  for (const p of L) await rec(p, 'exam', exam[p], 10);
  await rec('m', 'exam', '15', 10, 'u', c3c);
  // attendance (S1-CLS): l1 absent at three lessons of the last two weeks
  for (const d of [3, 6, 9])
    await call(
      'class.record_attendance',
      { ...cls, startsAt: iso(now - d * DAY), marks: L.map(p => ({ learnerId: p, mark: p === 'l1' ? 'absent' : 'present' })) },
      't',
    );
  const rawOf = async () =>
    JSON.stringify((await store.transact('o', tx => tx.gradebook.entries(c3b, null))).map(e => [e.id, e.score, e.raw]));
  const rawBefore = await rawOf();

  /* 1 · the school's grade rules */
  refused(
    await run('grade.set_rules', { tenantId, warnings: { absences: 2 }, revision: 0 }, 't'),
    'not_allowed',
    'a teacher sets no school rules',
  );
  ok(
    code(await run('grade.set_rules', { tenantId, warnings: { windowDays: 3 }, revision: 0 }, 'o')) === 'input.invalid',
    'thresholds are in range',
  );
  const set = await run('grade.set_rules', { tenantId, warnings: { lateArrivals: 2 }, revision: 0 }, 'o');
  ok(
    code(set) === 'ok' &&
      data(set).warnings.absences === 3 &&
      data(set).warnings.lateArrivals === 2 &&
      data(set).normalisers === 'assessors',
    'the owner sets the school’s rules: the defaults, late arrivals switched on (GradeRulesSet)',
  );
  ok(
    code(await run('grade.set_rules', { tenantId, normalisers: 'teachers', revision: 0 }, 'o')) === 'state.stale_revision',
    'a change names the revision it read',
  );
  ok(data(await call('grade.get_rules', cls, 't'))?.inForce.warnings.absences === 3, 'a teacher reads the rules in force for 3B');
  ok(code(await call('grade.get_rules', { tenantId }, 'l1')) === 'auth.forbidden', 'a learner reads none');

  /* 2 · early warnings: suggestions to the staff, with their reasons */
  const list = await call('agents.list_warnings', cls, 't');
  const rows = data(list)?.classes[0].learners ?? [];
  const w1 = rows.find(r => r.learnerId === 'l1')?.warning;
  const kinds = (w1?.signals ?? []).map(s => s.kind).sort();
  ok(
    JSON.stringify(kinds) === '["absences","attendance_rate","grade_drop"]',
    `l1’s warning: three absences, attendance under the threshold, a drop of the grades (${kinds})`,
  );
  ok(rows.filter(r => r.warning).length === 1 && w1?.status === 'new', 'only l1 is flagged; the warning is new');
  const abs = w1?.signals.find(s => s.kind === 'absences');
  ok(
    abs?.params.count === 3 && abs.params.threshold === 3 && abs.refs.length === 3 && abs.key === 'inst.grades.signal.absences',
    'each signal says what was measured, the school’s threshold and the lessons it rests on',
  );
  ok(data(list)?.thresholds.lateArrivals === 2, 'with the thresholds it was measured against');
  const digest = data(await call('agents.list_warnings', { tenantId }, 't'));
  ok(
    digest?.classes.length === 1 && digest.classes[0].suggestions === 1 && digest.classes[0].new === 1 && !digest.classes[0].learners,
    'the weekly digest: counts per class taught, no names',
  );
  ok(data(await call('agents.list_warnings', { tenantId }, 'o'))?.classes.length === 2, 'a manager’s digest: every class');
  for (const p of ['l1', 'g', 'u'])
    ok(code(await call('agents.list_warnings', cls, p)) === 'state.not_found', `${p} never sees 3B’s warnings`);
  ok(why(await call('agents.list_warnings', cls, 't', 'agent')) === 'person_acts', 'an agent does not read the warnings: a person decides');
  refused(
    await run('agents.acknowledge_warning', { ...cls, learnerId: 'l1', seen: ['absences'], decision: 'seen' }, 't'),
    'warning_changed',
    'a review names every signal it saw',
  );
  refused(
    await run('agents.acknowledge_warning', { ...cls, learnerId: 'l1', seen: kinds, decision: 'act' }, 't'),
    'action_needed',
    'acting says what one will do',
  );
  refused(
    await run('agents.acknowledge_warning', { ...cls, learnerId: 'l2', seen: ['absences'], decision: 'seen' }, 't'),
    'no_warning',
    'no warning, nothing to review',
  );
  const ack = await run(
    'agents.acknowledge_warning',
    { ...cls, learnerId: 'l1', seen: kinds, decision: 'act', action: 'talk_with_learner', note: 'Talk on Tuesday' },
    't',
  );
  ok(code(ack) === 'ok' && data(ack).decision === 'act', 't decides to talk with l1 (EarlyWarningReviewed)');
  const after = data(await call('agents.list_warnings', cls, 't'))?.classes[0].learners.find(r => r.learnerId === 'l1')?.warning;
  ok(after?.status === 'reviewed' && after.review?.action === 'talk_with_learner', 'the warning reads as reviewed, with the decision');
  ok(!JSON.stringify(digest).match(/"(teacherId|rank|ranking)"/), 'the digest ranks no teacher');

  /* 3 · progress reports */
  const period = { label: 'Winter', from: iso(now - 30 * DAY), to: iso(now + DAY) };
  refused(
    await run('grade.create_progress_report', { ...cls, period: { ...period, to: period.from } }, 't'),
    'period',
    'a period ends after it starts',
  );
  ok(code(await run('grade.create_progress_report', { ...cls, period }, 'u')) === 'state.not_found', 'u writes no reports of 3B');
  const made = await run('grade.create_progress_report', { ...cls, period }, 't');
  ok(code(made) === 'ok' && data(made).created.length === 6, 'a draft for each of the six learners (ProgressReportCreated)');
  const again = await run('grade.create_progress_report', { ...cls, period }, 't');
  ok(code(again) === 'ok' && data(again).created.length === 0 && data(again).existing.length === 6, 'made again, the drafts are kept');
  const listed = data(await call('grade.list_reports', cls, 't'));
  ok(listed?.counts.draft === 6 && listed.reports.every(r => r.commentMissing), 'the class list: six drafts, each without a comment');
  const r1 = listed?.reports.find(r => r.learnerId === 'l1');
  const r2 = listed?.reports.find(r => r.learnerId === 'l2');
  const full = data(await call('grade.get_report', { tenantId, reportId: r1.id }, 't'))?.report;
  ok(
    full?.facts.attendance.absent === 3 && full.facts.final !== null && full.facts.categories.length === 2,
    'its facts: the attendance and the grades of the period',
  );
  ok(
    code(await call('grade.get_report', { tenantId, reportId: r1.id }, 'l1')) === 'state.not_found' &&
      code(await call('grade.get_report', { tenantId, reportId: r1.id }, 'g')) === 'state.not_found',
    'a draft is the staff’s',
  );
  const drafted = await run(
    'grade.draft_report_text',
    { tenantId, reportId: r1.id, revision: 1, comment: 'Grades in tests fell this month; three lessons missed.' },
    't',
    'agent',
  );
  ok(
    code(drafted) === 'ok' && data(drafted).aiDrafted === true && data(drafted).status === 'draft',
    'an AI drafts the comment: still a draft, marked as drafted by AI (ReportTextDrafted)',
  );
  ok(
    why(await call('grade.review_report', { tenantId, reportId: r1.id, revision: 2, step: 'approve' }, 't', 'agent')) === 'person_acts',
    'an agent never approves',
  );
  const edited = await run(
    'grade.update_report',
    {
      tenantId,
      reportId: r1.id,
      revision: 2,
      comment: 'Tests fell this month and three lessons were missed; we will meet to plan the catch-up.',
    },
    't',
  );
  ok(code(edited) === 'ok' && data(edited).aiDrafted === true, 't edits it; the AI’s mark stays (ProgressReportUpdated)');
  refused(
    await run('grade.review_report', { tenantId, reportId: r2.id, revision: 1, step: 'approve' }, 't'),
    'comment_missing',
    'approved only with a comment',
  );
  refused(
    await run('grade.review_report', { tenantId, reportId: r1.id, revision: 3, step: 'return' }, 't'),
    'report_step',
    'a draft is not returned',
  );
  ok(
    data(await run('grade.review_report', { tenantId, reportId: r1.id, revision: 3, step: 'submit' }, 't'))?.status === 'in_review',
    'submitted for review (ProgressReportReviewed)',
  );
  ok(
    data(await run('grade.review_report', { tenantId, reportId: r1.id, revision: 4, step: 'approve' }, 'o'))?.status === 'approved',
    'the head approves it',
  );
  const preview = data(await call('grade.get_report', { tenantId, reportId: r1.id, as: 'guardian' }, 't'));
  ok(
    preview?.preview === 'guardian' && !('aiDrafted' in preview.report) && !('createdBy' in preview.report),
    'the staff preview what the family will see',
  );
  refused(await run('grade.publish_report', { tenantId, reportIds: [r2.id] }, 't'), 'not_approved', 'only approved reports go');
  ok(
    why(await call('grade.publish_report', { tenantId, reportIds: [r1.id] }, 't', 'agent')) === 'person_acts',
    'an agent never sends a report',
  );
  const sent = await run('grade.publish_report', { ...cls }, 't');
  ok(
    code(sent) === 'ok' && data(sent).sent.length === 1 && data(sent).sent[0].recipients === 1,
    'a person sends the approved report: to l1 and g (ProgressReportPublished)',
  );
  const famL = data(await call('grade.get_report', { tenantId, reportId: r1.id }, 'l1'))?.report;
  const famG = data(await call('grade.get_report', { tenantId, reportId: r1.id }, 'g'))?.report;
  ok(
    famL?.comment.includes('catch-up') && famG?.comment === famL.comment && !('aiDrafted' in famG) && !('status' in famG),
    'the learner and the guardian read it once sent, as the family sees it',
  );
  ok(code(await call('grade.get_report', { tenantId, reportId: r2.id }, 'l2')) === 'state.not_found', 'l2’s, not sent, stays the staff’s');
  const inbox = async p => data(await call('comm.get_notifications', {}, p))?.notifications ?? [];
  ok(
    (await inbox('l1')).some(x => x.kind === 'grades.report' && x.params?.reportId === r1.id) &&
      (await inbox('g')).some(x => x.kind === 'grades.report'),
    'both are told (grades.report)',
  );
  refused(
    await run('grade.update_report', { tenantId, reportId: r1.id, revision: 6, comment: 'x' }, 't'),
    'report_sent',
    'a sent report never changes',
  );
  ok(data(await call('grade.list_reports', cls, 't'))?.counts.sent === 1, 'the class list counts it as sent');

  /* 4 · normalisation */
  const scope = { classIds: [c3b], category: 'exam', from: iso(now - 12 * DAY), to: iso(now - 8 * DAY) };
  refused(
    await run('grade.preview_normalisation', { tenantId, scope, method: 'z' }, 't'),
    'not_allowed',
    'the rules say: managers and assessors only (the default)',
  );
  ok(
    code(await call('grade.preview_normalisation', { tenantId, scope, method: 'z' }, 'l1')) === 'state.not_found',
    'a learner normalises nothing',
  );
  const rules = data(await call('grade.get_rules', { tenantId }, 'o'))?.school;
  ok(
    code(await run('grade.set_rules', { tenantId, normalisers: 'teachers', revision: rules?.revision ?? 0 }, 'o')) === 'ok',
    'the owner lets teachers normalise',
  );
  refused(
    await run('grade.preview_normalisation', { tenantId, scope: { ...scope, classIds: [c3c] }, method: 'z' }, 'u'),
    'group_too_small',
    'a group under five is never compared',
  );
  refused(
    await run(
      'grade.preview_normalisation',
      { tenantId, scope: { ...scope, from: iso(now - 30 * DAY), category: 'tests', to: iso(now) }, method: 'z' },
      't',
    ),
    'one_entry_each',
    'one grade per learner',
  );
  refused(
    await run('grade.preview_normalisation', { tenantId, scope, method: 'curve', params: { curve: 'top', top: 5000 } }, 't'),
    'curve_lowers',
    'a curve never lowers a grade',
  );
  refused(
    await run('grade.preview_normalisation', { tenantId, scope, method: 'curve', params: { curve: 'add' } }, 't'),
    'params',
    'each method its settings',
  );
  ok(
    code(
      await call(
        'grade.preview_normalisation',
        { tenantId, scope, method: 'irt', params: { model: 'rasch', examId: 'ex_nothing01' } },
        't',
      ),
    ) === 'state.not_found',
    'IRT reads an exam’s item responses: no such exam',
  );
  // S1-MARK's released results of 3B's term exam: six right-or-wrong items and one open item marked in half points
  const EXM = 'ex_term3b001';
  const ITEMS = ['xi_term0001', 'xi_term0002', 'xi_term0003', 'xi_term0004', 'xi_term0005', 'xi_term0006'];
  const right = {
    l1: [1, 0, 0, 0, 0, 0],
    l2: [1, 1, 0, 0, 0, 0],
    l3: [1, 0, 1, 1, 0, 0],
    l4: [1, 1, 1, 0, 0, 0],
    l5: [1, 1, 0, 1, 1, 0],
    l6: [1, 1, 1, 1, 0, 1],
  };
  const open = { l1: 0.5, l2: 1, l3: 1.5, l4: 2, l5: 2.5, l6: 3 };
  await store.transact('t', async tx => {
    const at = now - 10 * DAY;
    const tag = { tenantId, examId: EXM, classId: c3b, unitId: null };
    // the grade each script's release wrote: the learner's exam entry (S2-02 ties IRT to them)
    const examEntries = new Map();
    for (const p of L) examEntries.set(p, (await tx.gradebook.entries(c3b, p)).filter(e => e.category === 'exam').map(e => e.id));
    await tx.exams.createExam(
      {
        id: EXM,
        ...tag,
        termId: 'cp_term3b001',
        title: 'Term exam',
        kind: 'written',
        measures: ['calculation'],
        minutes: 45,
        day: null,
        starts: null,
        startsAt: null,
        timeZone: null,
        rooms: [],
        reservations: [],
        status: 'scheduled',
        createdBy: 't',
        createdAt: at,
        updatedBy: 't',
        updatedAt: at,
        revision: 1,
      },
      {
        ...tag,
        blueprint: null,
        delivery: DEFAULT_DELIVERY,
        rubric: [],
        seed: 'seed-term-0001',
        generation: 1,
        updatedBy: 't',
        updatedAt: at,
        revision: 1,
      },
    );
    await tx.marking.saveSetup(
      {
        ...tag,
        blind: false,
        allocation: 'question',
        markers: ['t'],
        rules: [],
        rubrics: [],
        second: null,
        appealDays: 10,
        status: 'released',
        revealedAt: at,
        revealedBy: 't',
        revealedEarly: false,
        revealedReason: '',
        finalisedAt: at,
        finalisedBy: 't',
        releasedAt: at,
        releasedBy: 't',
        category: 'exam',
        updatedBy: 't',
        updatedAt: at,
        revision: 1,
      },
      0,
    );
    for (const [k, p] of L.entries()) {
      await tx.exams.saveSitting(
        {
          ...tag,
          learnerId: p,
          variantId: null,
          minutes: 45,
          roomId: null,
          accommodationsSealed: null,
          accommodated: false,
          comparable: true,
          pending: false,
          oralCheck: false,
          status: 'done',
          oralStartedAt: null,
          updatedBy: 't',
          updatedAt: at,
          revision: 1,
        },
        0,
      );
      const code = `TERM-AB${String(k + 2)}A`;
      const items = [
        ...ITEMS.map((itemId, i) => ({ position: i + 1, itemId, version: 1, points: right[p][i] ? 2 : 0, max: 2 })),
        { position: 7, itemId: 'xi_term0007', version: 1, points: open[p], max: 4 },
      ];
      const total = items.reduce((a, x) => a + x.points, 0);
      await tx.marking.saveScript(
        {
          ...tag,
          learnerId: p,
          code,
          variantId: null,
          status: 'released',
          items,
          total,
          max: 16,
          comparable: true,
          entries: examEntries.get(p),
          releasedAt: at,
          appealUntil: at + 10 * DAY,
          updatedBy: 't',
          updatedAt: at,
          revision: 1,
        },
        0,
      );
      for (const it of items)
        await tx.marking.saveResponse(
          {
            ...tag,
            code,
            position: it.position,
            itemId: it.itemId,
            version: 1,
            kind: it.position === 7 ? 'open' : 'choice',
            outcomeId: 'lo_term0001',
            level: 'apply',
            max: it.max,
            values: {},
            order: [0, 1, 2],
            answer: null,
            markers: ['t'],
            second: false,
            recordedBy: 't',
            recordedAt: at,
            revision: 1,
          },
          0,
        );
    }
  });
  const irtRun = await call(
    'grade.preview_normalisation',
    { tenantId, scope, method: 'irt', params: { model: 'rasch', examId: EXM } },
    't',
  );
  const irtItems = data(irtRun)?.summary?.irt?.items ?? [];
  ok(
    code(irtRun) === 'ok' &&
      data(irtRun).marks.length === 6 &&
      irtItems.length + (data(irtRun).summary.irt.excludedItems?.length ?? 0) === 7 &&
      data(irtRun).summary.irt.converged === true,
    'IRT runs on S1-MARK’s released item scores: six right-or-wrong items and an open one in half points, six learners',
  );
  // review S2-02: IRT adjusts only the grades that exam's results wrote — not the tests of another span
  const testsScope = { classIds: [c3b], category: 'tests', from: iso(now - 6 * DAY), to: iso(now - 3 * DAY) };
  const foreign = await run('grade.preview_normalisation', { tenantId, scope: testsScope, method: 'irt', params: { model: 'rasch', examId: EXM } }, 't');
  refused(foreign, 'irt_exam_scope', 'IRT over the term exam cannot adjust the tests of another week');
  ok(!foreign.ok && foreign.error.params.entries.length === 6, '… naming the six grades that are not the exam’s');
  ok(data(irtRun)?.summary?.adjustedN === 6 && data(irtRun).summary.n === 6, 'the summary counts the grades adjusted beside those in scope (adjustedN)');
  // review S2-15: a wide spread holds grades at 0 or full marks, and the run says how many
  const wide = data(await call('grade.preview_normalisation', { tenantId, scope, method: 'z', params: { spread: 5000 } }, 't'));
  ok(wide?.summary?.clipped > 0 && wide.summary.warnings.includes('clipped'), `a z score with a spread of 5 000: ${String(wide?.summary?.clipped)} grades clipped, and a warning`);
  const prev = data(await call('grade.preview_normalisation', { tenantId, scope, method: 't' }, 't'));
  ok(
    prev?.marks.length === 6 &&
      prev.summary.n === 6 &&
      Math.round(prev.summary.adjustedMean) === 5000 &&
      prev.marks.every(m => typeof m.rawLabel === 'string'),
    'the preview: six grades raw and adjusted (T scores), the group’s statistics',
  );
  ok((await rawOf()) === rawBefore, 'a preview keeps nothing');
  const applied = await run('grade.apply_normalisation', { tenantId, scope, method: 't' }, 't');
  const runId = data(applied)?.run.id;
  ok(
    code(applied) === 'ok' && /^nr_/.test(runId) && data(applied).run.status === 'active',
    't applies it: the run is recorded (NormalisationApplied)',
  );
  ok((await rawOf()) === rawBefore, 'the raw grades never change');
  const book = data(await call('grade.get_gradebook', cls, 't'));
  const l6 = book?.learners.find(l => l.learnerId === 'l6');
  const examEntry = l6?.entries.find(e => e.category === 'exam');
  ok(
    examEntry?.score === 9500 &&
      examEntry.adjusted > 5000 &&
      examEntry.normalisationRun === runId &&
      l6.adjustedFinal !== undefined &&
      l6.final !== l6.adjustedFinal,
    'the gradebook shows raw and adjusted side by side, and both finals',
  );
  ok(
    data(await call('grade.get_gradebook', cls, 'l6'))?.learners[0].entries.some(e => e.adjusted !== undefined),
    'the learner sees their adjusted grade too',
  );
  refused(
    await run('grade.apply_normalisation', { tenantId, scope, method: 'z' }, 't'),
    'already_normalised',
    'one run in force per grade',
  );
  const hist = data(await call('grade.get_normalisation', { tenantId, classId: c3b }, 't'));
  ok(
    hist?.runs.length === 1 && hist.runs[0].method === 't' && !JSON.stringify(hist).match(/"(teacherId|rank|ranking)"/),
    'the runs’ history, ranking no teacher',
  );
  ok(code(await call('grade.get_normalisation', { tenantId, runId }, 'l1')) === 'state.not_found', 'a learner reads no run');
  ok(code(await run('grade.revert_normalisation', { tenantId, runId }, 't')) === 'input.invalid', 'undone only with a reason (S2-14)');
  ok(code(await run('grade.revert_normalisation', { tenantId, runId, reason: '   ' }, 't')) === 'input.invalid', '… one that says something');
  const back = await run('grade.revert_normalisation', { tenantId, runId, reason: 'Wrong exam' }, 't');
  ok(
    code(back) === 'ok' && data(back).run.status === 'reverted' && data(back).run.revertReason === 'Wrong exam',
    'undone, with a reason (NormalisationReverted)',
  );
  refused(await run('grade.revert_normalisation', { tenantId, runId, reason: 'Again' }, 't'), 'run_reverted', 'undone once');
  const book2 = data(await call('grade.get_gradebook', cls, 't'));
  ok(
    book2?.learners.every(l => l.entries.every(e => e.adjusted === undefined) && l.adjustedFinal === undefined),
    'undone: the gradebook reads raw again',
  );
  ok((await rawOf()) === rawBefore, 'and the raw grades are the same as before');
  ok(
    data(await call('grade.get_normalisation', { tenantId, runId }, 't'))?.marks.every(m => m.status === 'reverted'),
    'the run stays in the history',
  );
  ok(
    code(await run('grade.apply_normalisation', { tenantId, scope, method: 'percentile' }, 't')) === 'ok',
    'a new run may then be applied',
  );

  /* 5 · the portfolio */
  const piece = {
    tenantId,
    kind: 'project',
    title: 'Bridge model',
    note: 'Balsa wood',
    url: 'https://example.org/bridge',
    outcomes: ['design'],
  };
  ok(code(await run('report.add_portfolio_piece', { ...piece, url: 'http://example.org/x' }, 'l1')) === 'input.invalid', 'links are https');
  refused(
    await run('report.add_portfolio_piece', { ...piece, url: 'https://me:secret@example.org/x' }, 'l1'),
    'url',
    '… and carry no password',
  );
  refused(
    await run('report.add_portfolio_piece', { ...piece, kind: 'work', refId: 'as_nothing01' }, 'l1'),
    'piece_ref',
    'work points at an assignment one was set',
  );
  ok(why(await call('report.add_portfolio_piece', piece, 'l1', 'agent')) === 'person_acts', 'an agent adds nothing to a portfolio');
  const p1 = data(await run('report.add_portfolio_piece', piece, 'l1'));
  ok(p1?.visibility === 'self', 'l1 adds a piece; only they read it at first (PortfolioPieceAdded)');
  await run(
    'report.add_portfolio_piece',
    { ...piece, title: 'Essay', kind: 'evidence', classId: c3b, outcomes: ['writing'], takenAt: iso(now - 5 * DAY) },
    'l1',
  );
  ok(
    code(await call('report.get_portfolio', { tenantId, learnerId: 'l1' }, 't')) === 'ok' &&
      data(await call('report.get_portfolio', { tenantId, learnerId: 'l1' }, 't')).pieces.length === 0,
    'the teacher sees nothing the learner kept to themselves',
  );
  refused(
    await run('report.comment_portfolio_piece', { tenantId, pieceId: p1.id, body: 'Nice' }, 't'),
    'state.not_found',
    'nor comments on it',
  );
  const shown = await run(
    'report.update_portfolio_piece',
    { tenantId, pieceId: p1.id, revision: 1, visibility: 'school', starred: true },
    'l1',
  );
  ok(data(shown)?.visibility === 'school' && data(shown).revision === 2, 'l1 shows it to the school (PortfolioPieceChanged)');
  ok(
    code(await run('report.comment_portfolio_piece', { tenantId, pieceId: p1.id, body: 'Strong design; add your load test.' }, 't')) ===
      'ok',
    't comments (PortfolioCommented)',
  );
  ok(
    code(await call('report.comment_portfolio_piece', { tenantId, pieceId: p1.id, body: 'Hi' }, 'u')) === 'state.not_found',
    'u, who does not teach l1, does not',
  );
  ok(
    data(await call('report.get_portfolio', { tenantId, learnerId: 'l1' }, 'g'))?.pieces.length === 0,
    'the guardian sees what is shown to the family only',
  );
  await run('report.update_portfolio_piece', { tenantId, pieceId: p1.id, revision: 2, visibility: 'family' }, 'l1');
  const gp = data(await call('report.get_portfolio', { tenantId, learnerId: 'l1' }, 'g'));
  ok(
    gp?.pieces.length === 1 && gp.pieces[0].comments.length === 0,
    'shown to the family, the guardian reads it; the staff’s comments stay between the school and the learner',
  );
  ok(
    data(await call('report.get_portfolio', { tenantId }, 'l1'))?.pieces.find(p => p.id === p1.id)?.comments.length === 1,
    'the learner reads the comment',
  );
  const mine = data(await call('report.get_portfolio', { tenantId }, 'l1'));
  ok(mine?.pieces.map(p => p.title).join() === 'Bridge model,Essay', 'the learner’s timeline, newest first');
  ok(
    data(await call('report.get_portfolio', { tenantId, kind: 'evidence' }, 'l1'))?.pieces.length === 1 &&
      data(await call('report.get_portfolio', { tenantId, starred: true }, 'l1'))?.pieces.length === 1,
    'filtered by kind, by star',
  );
  const goals = data(await call('report.get_portfolio', { tenantId, view: 'goals' }, 'l1'));
  ok(goals?.view === 'goals' && goals.goals.map(x => x.outcome).join() === 'design,writing', 'seen by goal');
  ok(code(await call('report.get_portfolio', { tenantId, learnerId: 'l1' }, 'm')) === 'state.not_found', 'another learner sees nothing');
  const ex = await run('report.export_portfolio', { tenantId }, 'l1');
  ok(
    code(ex) === 'ok' && data(ex).pieces.length === 2 && data(ex).format === 'noema.portfolio.v1',
    'the learner takes their portfolio as data (PortfolioExportRequested)',
  );
  ok(
    data(await run('report.export_portfolio', { tenantId, learnerId: 'l1' }, 'g'))?.pieces.length === 1,
    'a guardian takes what the family sees',
  );
  ok(
    code(await call('report.export_portfolio', { tenantId, learnerId: 'l1' }, 't')) === 'state.not_found',
    'the staff export no portfolio',
  );
  const removed = await run('report.update_portfolio_piece', { tenantId, pieceId: p1.id, revision: 3, remove: true }, 'l1');
  ok(
    data(removed)?.removed === true && data(await call('report.get_portfolio', { tenantId }, 'l1'))?.pieces.length === 1,
    'the learner removes a piece, with its comments',
  );

  // a released exam result as evidence: l2's piece points at the term exam; its result is read through S1-MARK's script
  const p2 = data(await run('report.add_portfolio_piece', { tenantId, kind: 'exam', refId: EXM, title: 'Term exam' }, 'l2'));
  ok(
    p2?.classId === c3b &&
      data(await call('report.get_portfolio', { tenantId }, 'l2'))?.pieces.find(p => p.id === p2.id)?.result?.total === 5 &&
      data(await call('report.get_portfolio', { tenantId }, 'l2')).pieces.find(p => p.id === p2.id).result.max === 16,
    'an exam piece shows the released result (S1-MARK) to whoever may read it',
  );

  /* 6 · the tenant's switches */
  for (const f of ['early_warning', 'progress_reports', 'normalisation', 'portfolio'])
    ok(code(await run('org.set_feature', { tenantId, feature: f, enabled: false }, 'o')) === 'ok', `the owner switches ${f} off`);
  ok(why(await call('agents.list_warnings', cls, 't')) === 'switched_off', 'off: no warnings');
  ok(why(await call('grade.get_report', { tenantId, reportId: r1.id }, 'l1')) === 'switched_off', 'off: no reports');
  ok(why(await call('grade.get_normalisation', { tenantId, classId: c3b }, 't')) === 'switched_off', 'off: no normalisation');
  ok(
    data(await call('grade.get_gradebook', cls, 't'))?.learners.every(l => l.entries.every(e => e.adjusted === undefined)),
    'off: the gradebook reads raw',
  );
  ok(why(await call('report.get_portfolio', { tenantId }, 'l1')) === 'switched_off', 'off: no portfolio');
  for (const f of ['early_warning', 'progress_reports', 'normalisation', 'portfolio'])
    await run('org.set_feature', { tenantId, feature: f, enabled: true }, 'o');
  ok(data(await call('grade.get_report', { tenantId, reportId: r1.id }, 'l1'))?.report.id === r1.id, 'on again, the data is there');
  const switched = Object.entries(FEATURE_OPERATIONS)
    .filter(([f]) => ['early_warning', 'progress_reports', 'normalisation', 'portfolio'].includes(f))
    .flatMap(([, ops]) => ops);
  const declared = registry
    .list()
    .filter(d =>
      /^(agents\.(list_warnings|acknowledge_warning)|grade\.(create_progress_report|list_reports|get_report|update_report|draft_report_text|review_report|publish_report|preview_normalisation|apply_normalisation|get_normalisation|revert_normalisation)|report\.(get|export)_portfolio|report\.(add|update|comment)_portfolio_piece)$/.test(
        d.name,
      ),
    );
  ok(
    declared.length === 18 && declared.every(d => switched.includes(d.name) && d.runs === 'server'),
    'every operation is in the registry, on the server and behind its switch',
  );
  const risky = [
    'agents.list_warnings',
    'agents.acknowledge_warning',
    'grade.draft_report_text',
    'grade.preview_normalisation',
    'grade.apply_normalisation',
  ];
  ok(
    risky.every(op => registry.list().find(d => d.name === op)?.risk?.aiActHighRisk === true),
    'the high-risk uses are marked so (AI Act Annex III 3(b))',
  );
  ok(
    registry
      .list()
      .filter(d => declared.includes(d) && d.transports.mcp)
      .map(d => d.name)
      .join() === 'grade.draft_report_text',
    'only drafting a report’s text is served to agents',
  );

  /* 7 · events, audit, words */
  const ops = [
    'grade.set_rules',
    'agents.acknowledge_warning',
    'grade.create_progress_report',
    'grade.update_report',
    'grade.draft_report_text',
    'grade.review_report',
    'grade.publish_report',
    'grade.apply_normalisation',
    'grade.revert_normalisation',
    'report.add_portfolio_piece',
    'report.update_portfolio_piece',
    'report.comment_portfolio_piece',
    'report.export_portfolio',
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
  ok(
    ['NormalisationApplied', 'NormalisationReverted', 'ProgressReportCreated', 'ProgressReportPublished'].every(e =>
      types.has(`noema.grade.${e}.v1`),
    ) &&
      types.has('noema.report.PortfolioExportRequested.v1') &&
      types.has('noema.agents.EarlyWarningReviewed.v1'),
    'the plan’s events',
  );
  const leaky = (await all()).filter(e =>
    /Talk on Tuesday|catch-up|Balsa|Strong design|example\.org|Wrong exam/i.test(JSON.stringify(e.data)),
  );
  ok(!leaky.length, 'the events carry ids, never what was written');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(
    ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change is audited: ' + ops.filter(op => !audit.some(r => r.action === op && r.outcome === 'ok')).join(', '),
  );
  ok(
    audit.some(r => r.action === 'grade.preview_normalisation' && r.outcome === 'denied' && r.reasons.join() === 'group_too_small'),
    'a refusal is audited with its rule',
  );
  ok(!audit.some(r => JSON.stringify(r).includes('Talk on Tuesday')), 'the audit keeps codes, never the note');
  for (const loc of LOCS) {
    const cat = arb('inst-grades', loc);
    const absent = [
      ...G.GRADES_RULES.map(r => `inst.grades.problem.${r}`),
      ...G.SIGNAL_KINDS.map(s => `inst.grades.signal.${s}`),
      ...G.WARNING_DECISIONS.map(s => `inst.grades.decision.${s}`),
      ...G.WARNING_ACTIONS.map(s => `inst.grades.action.${s}`),
      ...G.REPORT_STATUSES.map(s => `inst.grades.report.status.${s}`),
      ...G.NORM_METHODS.map(s => `inst.grades.method.${s}`),
      ...G.PIECE_KINDS.map(s => `inst.grades.piece.kind.${s}`),
      ...G.PIECE_VISIBILITIES.map(s => `inst.grades.piece.visibility.${s}`),
    ].filter(k => typeof cat[k] !== 'string');
    ok(!absent.length, `${loc}: every refusal, signal, decision, status, method and kind has its words (${absent.join(', ')})`);
    ok(typeof arb('inst-notify', loc)['inst.notify.kind.grades.report.title'] === 'string', `${loc}: the notification has its words`);
    ok(
      !Object.entries(cat).some(([k, v]) => k.startsWith('inst.grades.problem.') && /\bclass(es)?\b/i.test(v)),
      `${loc}: no refusal says “class”: the school’s word comes in {classWord}`,
    );
  }
  ok([...refusals].length >= 16, `the refusals met here (${[...refusals].sort().join(', ')})`);

  console.log(`grades_reports: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
