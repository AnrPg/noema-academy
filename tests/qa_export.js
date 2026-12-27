#!/usr/bin/env node
// Gate of plan U1-QA (docs/adr/106): a programme's quality-assurance pack over the operation bus and the worker, in
// memory. Templates are plugins (ESG 2015, HAHE's; a deployment registers its own; an invalid one is not offered); every
// field declares the measure it holds and where it comes from. The pack reproduces identically: the same request on the
// same data gives the same bytes (a manifest with each file's size and sha-256, fields and files in a fixed order, no
// instant but the as-of day's), whoever of its readers makes it and whenever; what happened after the as-of day does not
// count. Numbers about fewer than five learners are suppressed and marked; teachers are counted together and never
// named; the gap check lists every field with no value and why. A manager or the programme's unit admin reads it, nobody
// else. Behind the tenant's switch; the export is audited, queues its job with its event, and its receipt keeps the
// checksum (the history) from which integ.get_export makes it again. Every refusal has its words in five languages.
'use strict';
const fs = require('fs');
const path = require('path');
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
  const { handleLessonOperations } = await src('features/classroom/application/lessons.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleGradebookOperations } = await src('features/gradebook/application/gradebook.ts');
  const { handleEvaluationOperations } = await src('features/analytics/application/evaluations.ts');
  const { handleExportOperations } = await src('features/integrations/application/exports.ts');
  const { handleGraduationOperations } = await src('features/credentials/application/rules/rules.ts');
  const { handleJobOperations } = await src('features/platform/application/jobs.ts');
  const qa = await src('features/analytics/application/qa/qa-exports.ts');
  const { qaTemplateCatalog, qaTemplatePlugin } = await src('plugins/qa/catalog.ts');
  const { createWorker } = await src('composition/noema-worker.ts');
  const { discardTracer } = await src('adapters/otel/tracer.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryQueue, memoryInbox, memoryJobStore, memoryPlatformTx, memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { ringSigner, ephemeralSigningKeys } = await src('adapters/signer/ed25519.ts');
  const { pdfPrinter } = await src('adapters/pdf/pdf.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const Q = await src('contracts/qa-exports.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');

  const DAY = 86_400_000;
  // Monday 11 January 2027, 09:00 UTC
  let now = Date.UTC(2027, 0, 11, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const jobs = memoryJobStore();
  const store = memoryTenancy(outbox, { forgetJobs: jobs.forget });
  const platform = memoryPlatformTx(jobs, outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => crypto.randomBytes(k);
  const registry = defaultRegistry();
  const bus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleEnrolmentLifeOperations(bus, { ...deps, random, cipher: ephemeralCipher() });
  handleProgrammeOperations(bus, { ...deps, cipher: ephemeralCipher() });
  handleClassroomOperations(bus, deps);
  handleLessonOperations(bus, {
    ...deps,
    random,
    hmac: async (key, msg) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(msg).digest('hex'),
  });
  handleFeatureSwitchOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleUnitRoleOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleGradebookOperations(bus, deps);
  handleEvaluationOperations(bus, { ...deps, random });
  const words = { en: JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-cred/en.arb'), 'utf8')) };
  handleGraduationOperations(bus, {
    ...deps,
    signer: ringSigner(await ephemeralSigningKeys()),
    printer: pdfPrinter(),
    words,
    checkBase: 'https://noema.test/#/check/',
    apiBase: 'https://api.noema.test',
  });
  handleJobOperations(bus, { store: jobs, transact: platform, now: clock, newId });
  // as src/composition/api.ts and noema-worker-node.ts wire them
  const qaDeps = { ...deps, templates: qaTemplateCatalog() };
  qa.handleQaOperations(bus, { ...qaDeps, platform });
  handleExportOperations(bus, { ...deps, regenerate: { qa_pack: qa.qaRegenerate(qaDeps) } });
  const worker = createWorker({
    outbox,
    queue: memoryQueue(clock),
    inbox: memoryInbox(),
    jobs,
    tracer: discardTracer(clock, b => crypto.getRandomValues(b)),
    now: clock,
    worker: 'w1',
  });
  worker.handleJob('report.export_qa_pack', qa.qaPackJob(qaDeps));

  const who = (id, kind = 'person') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker, kind) => bus.call(op, input, who(asker, kind));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const data = r => (r.ok ? r.value.data : null);
  const iso = t => new Date(t).toISOString();
  const all = async () => (await outbox.pending(100000)).map(r => r.event);
  const audits = () => store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }));
  const refusals = new Set();
  const refused = (r, rule, what) => {
    if (!r.ok && r.error.params?.rule) refusals.add(r.error.params.rule);
    ok(why(r) === rule, `${what} (got ${why(r)})`);
  };

  /* a university: o owns it and a is an admin (the managers); s works in the office; d is the department's admin; h may
     only see its learners; t and u teach; l1–l7 study physics, l8 comes later */
  const tenantId = 'tn_qa000001';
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
  const L = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7'];
  for (const [p, role] of [
    ['a', 'admin'],
    ['s', 'staff'],
    ['d', 'teacher'],
    ['h', 'teacher'],
    ['t', 'teacher'],
    ['u', 'teacher'],
    ...L.map(l => [l, 'learner']),
    ['l8', 'learner'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const mk = async (parentId, kind, name, extra = {}) =>
    data(await call('org.create_unit', { tenantId, ...(parentId ? { parentId } : {}), kind, name, ...extra }, 'o'));
  const root = await mk(null, 'school', 'Polytechnic');
  const faculty = await mk(root.id, 'department', 'Physics');
  ok(!!faculty?.id, 'the tree: the university and its faculty of physics');
  await call('iam.assign_role', { tenantId, unitId: faculty.id, personId: 'd', role: 'admin' }, 'o');
  const viewer = data(await call('iam.define_role', { tenantId, name: 'Viewer', actions: ['learner.view'] }, 'o'));
  await call('iam.assign_role', { tenantId, unitId: faculty.id, personId: 'h', role: viewer.id }, 'o');
  const cal = data(
    await call(
      'org.define_calendar',
      {
        tenantId,
        unitId: root.id,
        revision: 0,
        periods: [
          { kind: 'term', name: 'Autumn', startsOn: '2026-09-01', endsOn: '2027-01-31' },
          { kind: 'term', name: 'Spring', startsOn: '2027-02-15', endsOn: '2027-06-30' },
        ],
      },
      'o',
    ),
  );
  const [autumn, spring] = ['Autumn', 'Spring'].map(x => cal?.periods.find(p => p.name === x)?.id);
  ok(!!autumn && !!spring, 'the calendar: autumn and spring terms');

  /* the programme: two compulsory courses and an elective, offered as sections in the autumn */
  const C = {};
  for (const [k, ects] of [
    ['PH101', 6],
    ['PH102', 6],
    ['PH210', 5],
  ])
    C[k] = data(await call('enrol.define_course', { tenantId, code: k, title: `Course ${k}`, ects, unitId: faculty.id }, 's'));
  const prog = data(
    await call(
      'enrol.define_programme',
      {
        tenantId,
        code: 'BSC-PH',
        name: 'Physics',
        ects: 240,
        maxTermEcts: 36,
        unitId: faculty.id,
        courses: [
          { courseId: C.PH101.id, kind: 'compulsory' },
          { courseId: C.PH102.id, kind: 'compulsory' },
          { courseId: C.PH210.id, kind: 'elective' },
        ],
      },
      's',
    ),
  );
  ok(!!prog?.id, 'the office defines the programme');
  const cls = {};
  for (const [k, teacher] of [
    ['PH101', 't'],
    ['PH102', 'u'],
  ]) {
    cls[k] = data(await call('class.create_space', { tenantId, title: k }, teacher)).id;
    await mk(faculty.id, 'class', k, { classId: cls[k] });
    const off = await call('enrol.offer_section', { tenantId, classId: cls[k], courseId: C[k].id, places: 30, termId: autumn }, 's');
    ok(off.ok, `${k} is offered in the autumn: ${why(off)}`);
  }
  await call(
    'enrol.set_registration_setting',
    { tenantId, key: 'enrolment.window', level: 'tenant', value: { opens: '2027-01-01', closes: '2027-12-31' } },
    's',
  );
  for (const l of L) await call('enrol.admit_to_programme', { tenantId, programmeId: prog.id, personId: l }, 's');
  for (const l of L) {
    const r = await call('enrol.enrol_in_section', { tenantId, classId: cls.PH101, personId: l }, 's');
    ok(r.ok, `${l} registers in PH101: ${why(r)}`);
  }
  for (const l of L.slice(0, 6)) await call('enrol.enrol_in_section', { tenantId, classId: cls.PH102, personId: l }, 's');
  // PH101's gradebook (0–10); attendance at three lessons; l7 is absent from all
  await call(
    'grade.define_categories',
    { tenantId, classId: cls.PH101, categories: [{ key: 'exam', name: 'Exam', weight: 100 }], scale: 'gr10' },
    't',
  );
  const marks = { l1: '9', l2: '8', l3: '7', l4: '6', l5: '6', l6: '5', l7: '3' };
  for (const l of L)
    await call(
      'grade.record',
      { tenantId, classId: cls.PH101, learnerId: l, category: 'exam', value: marks[l], takenAt: iso(now - 2 * DAY) },
      't',
    );
  for (const d of [3, 5, 7])
    await call(
      'class.record_attendance',
      {
        tenantId,
        classId: cls.PH101,
        startsAt: iso(now - d * DAY),
        marks: L.map(l => ({ learnerId: l, mark: l === 'l7' ? 'absent' : 'present' })),
      },
      't',
    );
  // an anonymous evaluation of PH101, answered by six, closed after a week
  const form = data(
    await call(
      'report.save_evaluation_form',
      {
        tenantId,
        title: 'End of course',
        questions: [{ id: 'q1', kind: 'likert', prompt: 'Clear lessons', options: [], multiple: false, required: true }],
        revision: 0,
      },
      'o',
    ),
  );
  const ev = data(
    await call('report.open_evaluation', { tenantId, formId: form?.id, classId: cls.PH101, closesAt: iso(now + 7 * DAY) }, 'o'),
  );
  for (const [i, l] of L.slice(0, 6).entries())
    await call('report.submit_evaluation', { tenantId, evaluationId: ev?.id, answers: { q1: [5, 4, 4, 3, 5, 4][i] } }, l);
  // l1–l6 complete PH101
  for (const l of L.slice(0, 6)) {
    const reg = data(await call('enrol.get_programme_progress', { tenantId, personId: l }, 's'))?.courses?.find(
      c => c.courseId === C.PH101.id,
    );
    const g = await call('enrol.graduate', { tenantId, enrolmentId: reg?.enrolmentId, revision: 1, reason: 'Passed' }, 's');
    ok(code(g) === 'ok', `${l} completes PH101: ${why(g)}`);
  }
  now += 9 * DAY; // 20 January: the evaluation closed
  // the graduation rule (PH101 passed) and transcripts for three
  const rule = data(
    await call(
      'cred.define_rule',
      { tenantId, programmeId: prog.id, name: 'BSc', tree: { kind: 'course_passed', courseId: C.PH101.id } },
      's',
    ),
  );
  await call('cred.publish_rule_version', { tenantId, ruleId: rule?.id, revision: 1, intakeYear: 2026 }, 's');
  const iss = await call(
    'cred.issue_transcript',
    { tenantId, programmeId: prog.id, personIds: ['l1', 'l2', 'l3'], language: 'en', onlyMet: true },
    'o',
  );
  ok(iss.ok, `three transcripts are issued: ${why(iss)}`);
  now = Date.UTC(2027, 0, 26, 12); // 26 January

  const req = { tenantId, templateId: 'esg-2015@1', programmeId: prog.id, termIds: [autumn], asOf: '2027-01-25' };
  const byKey = (fields, key) => fields.find(f => f.key === key);

  /* 1 · the switch */
  ok(
    ['report.list_qa_templates', 'report.preview_qa_pack', 'report.export_qa_pack', 'report.list_qa_exports'].every(o =>
      FEATURE_OPERATIONS.qa_exports.includes(o),
    ),
    'the switch qa_exports names its four operations',
  );
  await call('org.set_feature', { tenantId, feature: 'qa_exports', enabled: false }, 'o');
  ok(why(await call('report.list_qa_templates', { tenantId }, 'o')) === 'switched_off', 'off: the templates are refused (switched_off)');
  ok(why(await call('report.export_qa_pack', req, 'o')) === 'switched_off', 'off: no export');
  await call('org.set_feature', { tenantId, feature: 'qa_exports', enabled: true }, 'o');

  /* 2 · templates as plugins: every field declares where it comes from */
  const list = data(await call('report.list_qa_templates', { tenantId }, 'o'));
  ok(
    JSON.stringify(list?.templates.map(t => t.id)) === JSON.stringify(['esg-2015@1', 'hahe-programme@1']),
    'two templates: ESG 2015 and HAHE’s',
  );
  ok(
    list?.templates.every(t => t.fields.every(f => Q.QA_SOURCES.includes(f.source) && Q.QA_MEASURES[f.measure].source === f.source)),
    'every field declares its measure and the source it comes from',
  );
  ok(
    list?.templates.every(t => ['en', 'el', 'ru', 'de', 'fr'].every(l => typeof t.title[l] === 'string')),
    'each template speaks five languages',
  );
  ok(list?.minGroup === 5 && list?.sources.every(s => s.available), 'the minimum group is five; every source is on');

  /* 3 · the preview: values, suppression and the gap check */
  const pre = await call('report.preview_qa_pack', req, 'o');
  const P = data(pre);
  ok(pre.ok, `the manager previews the pack: ${why(pre)} ${pre.ok ? '' : pre.error.message}`);
  const v = k => byKey(P?.fields ?? [], k);
  ok(v('s1_4.learners_active')?.value === 7 && v('s1_4.learners_admitted')?.value === 7, 'seven learners admitted and active');
  ok(v('s1_4.learners_left')?.status === 'ok' && v('s1_4.learners_left')?.value === 0, 'nobody left: 0 is a value, not a gap');
  ok(v('s1_4.course_registrations')?.value === 13 && v('s1_7.sections_offered')?.value === 2, 'thirteen registrations in two sections');
  ok(v('s1_4.course_completion_rate')?.value === 10_000, 'the registrations ended by then were all completed');
  ok(v('s1_4.ects_earned_per_learner')?.value === 5.1, 'ECTS earned per learner registered (36 / 7)');
  ok(v('s1_3.final_grades')?.value === 7 && v('s1_3.pass_rate')?.value === 8571, 'seven final grades, six of seven pass (gr10)');
  const bins = v('s1_3.grade_distribution')?.bins ?? [];
  ok(bins.length > 0 && bins.every(b => b.count === 0 || b.count >= 5), 'the distribution’s small bins are merged');
  ok(v('s1_3.attendance_rate')?.value === 8571 && v('s1_7.lessons_held')?.value === 3, 'attendance: 6 of 7 at three lessons');
  ok(
    v('s1_3.evaluation_answers')?.value === 6 && v('s1_3.evaluation_likert_mean')?.value === 417,
    'the evaluation: six answers, mean 4.17',
  );
  ok(v('s1_9.evaluations_held')?.value === 1 && v('s1_9.evaluations_shown')?.value === 1, 'one evaluation held and shown');
  ok(v('s1_5.teaching_staff')?.value === 2 && v('s1_5.learners_per_teacher')?.value === 350, 'two teachers, 3.5 learners each');
  const grads = v('s1_4.graduates');
  ok(grads?.status === 'suppressed' && grads.reason === 'min_group' && grads.value === null, 'three graduates: suppressed and marked');
  ok(v('s1_4.time_to_degree_months')?.status === 'suppressed', 'their time to degree too');
  ok(v('s1_2.graduation_rule_published')?.value === 1 && v('s1_9.graduation_rule_versions')?.value === 1, 'the rule is published');
  ok(
    v('s1_2.ects_required')?.value === 240 && v('s1_2.ects_compulsory')?.value === 12 && v('s1_2.ects_elective')?.value === 5,
    'the structure',
  );
  const gapKeys = P?.manifest.gaps.map(g => `${g.key}:${g.reason}`);
  ok(
    JSON.stringify(gapKeys) ===
      JSON.stringify([
        's1_1.policy:manual',
        's1_6.resources:manual',
        's1_8.public_information:manual',
        's1_9.review:manual',
        's1_10.external_review:manual',
      ]),
    `the gap check lists the fields with no value in the template’s order: ${JSON.stringify(gapKeys)}`,
  );
  ok(
    P?.manifest.counts.fields === Q.QA_MEASURE_IDS.length - 1 + 5 && P.manifest.counts.suppressed === 2 && P.manifest.counts.gaps === 5,
    `the counts: ${JSON.stringify(P?.manifest.counts)}`,
  );
  ok(
    P?.manifest.scope.until === '2027-01-25T22:00:00.000Z' && P.manifest.scope.asOf === '2027-01-25',
    'the data stop at the end of the as-of day (Athens)',
  );
  // no person is named anywhere: not the teachers, not the learners
  const people = new Set(['o', 'a', 's', 'd', 'h', 't', 'u', 'l8', ...L]);
  const strings = [];
  const walk = x =>
    Array.isArray(x)
      ? x.forEach(walk)
      : x && typeof x === 'object'
        ? Object.values(x).forEach(walk)
        : typeof x === 'string' && strings.push(x);
  walk(P);
  ok(!strings.some(s => people.has(s)), 'the pack names no one: teachers are counted, never ranked');

  /* 4 · who */
  ok(data(await call('report.preview_qa_pack', req, 'a'))?.checksum === P?.checksum, 'another manager gets the same bytes');
  for (const [p, what] of [
    ['d', 'a department’s admin (the grades are not theirs to read whole)'],
    ['s', 'the office'],
    ['h', 'a role that only sees learners'],
    ['t', 'a teacher'],
    ['l1', 'a learner'],
  ])
    ok(code(await call('report.preview_qa_pack', req, p)) === 'auth.forbidden', `${what} may not`);
  ok(code(await call('report.export_qa_pack', req, 't')) === 'auth.forbidden', 'a teacher exports nothing');

  /* 5 · refusals */
  refused(await call('report.preview_qa_pack', { ...req, templateId: 'nobody@1' }, 'o'), 'template_unknown', 'an unknown template');
  refused(await call('report.preview_qa_pack', { ...req, programmeId: 'pg_nowhere1' }, 'o'), 'programme_unknown', 'an unknown programme');
  refused(await call('report.preview_qa_pack', { ...req, termIds: ['cp_nowhere1'] }, 'o'), 'term_unknown', 'an unknown term');
  refused(await call('report.export_qa_pack', { ...req, asOf: '2027-01-27' }, 'o'), 'as_of_future', 'an as-of day in the future');
  refused(await call('report.preview_qa_pack', { ...req, asOf: '2026-08-31' }, 'o'), 'as_of_before', 'an as-of day before the first term');
  ok((await audits()).filter(e => e.action === 'report.preview_qa_pack' && e.outcome === 'denied').length >= 4, 'each refusal is audited');

  /* 6 · the export: a job, its event, the worker, the receipt */
  const before = (await all()).length;
  const ex = await call('report.export_qa_pack', req, 'o');
  ok(ex.ok && data(ex)?.state === 'queued' && ex.value.receipt.events.length === 1, `the export is queued with its event: ${why(ex)}`);
  const queued = (await all()).slice(before);
  ok(
    queued.some(
      e => e.type === 'noema.report.QaPackExportRequested.v1' && e.data.jobId === data(ex)?.id && !JSON.stringify(e.data).includes('"o"'),
    ),
    'QaPackExportRequested names ids only',
  );
  ok(
    (await audits()).some(e => e.action === 'report.export_qa_pack' && e.outcome === 'ok'),
    'the request is audited',
  );
  ok(await worker.runJob(), 'the worker runs the job');
  const job1 = data(await call('jobs.get', { id: data(ex)?.id }, 'o'));
  const R1 = job1?.result;
  ok(
    job1?.state === 'done' && R1?.checksum === P?.checksum,
    `the job is done; its checksum is the preview’s: ${job1?.state} ${JSON.stringify(job1?.error ?? '')}`,
  );
  ok(
    JSON.stringify(R1?.files.map(f => f.name)) === JSON.stringify(['manifest.json', 'data.json', 'fields.csv', 'gaps.csv']),
    'the files in a fixed order',
  );
  const sha = t => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
  ok(
    sha(R1?.files[0].content ?? '') === R1?.checksum && R1?.receipt.sha256 === R1?.checksum,
    'the checksum is the manifest’s sha-256, kept on the receipt',
  );
  const manifest = JSON.parse(R1?.files[0].content ?? '{}');
  ok(
    manifest.files?.length === 3 &&
      manifest.files.every(f => {
        const file = R1.files.find(x => x.name === f.name);
        return file && sha(file.content) === f.sha256 && Buffer.byteLength(file.content, 'utf8') === f.bytes;
      }),
    'the manifest lists every other file with its size and sha-256',
  );
  ok(!R1?.files.some(f => f.content.includes('2027-01-26')), 'no instant of the clock in the pack');
  ok(
    (await all()).some(e => e.type === 'noema.integ.ExportReady.v1' && e.data.exportId === R1?.receipt.id),
    'ExportReady when it is kept',
  );
  ok((await audits()).filter(e => e.action === 'report.export_qa_pack' && e.outcome === 'ok').length === 2, 'the receipt is audited too');

  /* 7 · reproduces identically: later, by another reader, from the receipt */
  now += 3 * DAY;
  // after the as-of day: a learner is admitted, a grade recorded
  await call('enrol.admit_to_programme', { tenantId, programmeId: prog.id, personId: 'l8' }, 's');
  await call('grade.record', { tenantId, classId: cls.PH101, learnerId: 'l7', category: 'exam', value: '10', takenAt: iso(now) }, 't');
  const ex2 = await call('report.export_qa_pack', req, 'a');
  await worker.runJob();
  const R2 = data(await call('jobs.get', { id: data(ex2)?.id }, 'a'))?.result;
  ok(R2?.checksum === R1?.checksum, 'made again days later by another manager: the same checksum');
  ok(JSON.stringify(R2?.files) === JSON.stringify(R1?.files), '… byte for byte');
  ok(R2?.receipt.id !== R1?.receipt.id, '… with a receipt of its own');
  const later = data(await call('report.preview_qa_pack', { ...req, asOf: '2027-01-29' }, 'o'));
  ok(later?.checksum !== P?.checksum && byKey(later.fields, 's1_4.learners_active')?.value === 8, 'a later as-of day sees the change');
  const again = data(await call('integ.get_export', { tenantId, exportId: R1?.receipt.id }, 'o'));
  ok(again?.same === true && again.files?.length === 4, 'integ.get_export makes it again from its receipt: the same');
  const hist = data(await call('report.list_qa_exports', { tenantId, programmeId: prog.id }, 'o'));
  ok(
    hist?.exports.length === 2 &&
      hist.exports.every(e => e.checksum === R1?.checksum && e.asOf === '2027-01-25' && e.templateId === 'esg-2015@1'),
    'the history: two packs with their checksums',
  );
  ok(code(await call('report.list_qa_exports', { tenantId }, 't')) === 'auth.forbidden', 'a teacher reads no history');

  /* 8 · a source switched off is a gap, never a guess */
  await call('org.set_feature', { tenantId, feature: 'graduation', enabled: false }, 'o');
  const off = data(await call('report.preview_qa_pack', req, 'o'));
  ok(
    ['s1_4.graduates', 's1_2.graduation_rule_published'].every(k => byKey(off?.fields ?? [], k)?.reason === 'switched_off'),
    'graduation off: its fields are gaps (switched_off)',
  );
  ok(
    data(await call('report.list_qa_templates', { tenantId }, 'o'))?.sources.find(s => s.source === 'graduation.graduates')?.available ===
      false,
    'the list says so',
  );
  await call('org.set_feature', { tenantId, feature: 'graduation', enabled: true }, 'o');

  /* 9 · the HAHE template, and one a deployment registers */
  const hahe = data(await call('report.preview_qa_pack', { ...req, templateId: 'hahe-programme@1' }, 'o'));
  ok(
    hahe?.manifest.template.standard.name === 'HAHE' && byKey(hahe.fields, 'p8.success')?.value === 8571,
    'HAHE’s template: success is the pass rate',
  );
  const mine = {
    id: 'senate-board@1',
    version: '1.2.0',
    standard: { name: 'Senate', version: '2027', url: 'https://example.org/senate' },
    title: { en: 'Senate board', el: 'Σύγκλητος' },
    sections: [{ id: 'A', title: { en: 'Intake' } }],
    fields: [
      { key: 'a.intake', section: 'A', measure: 'learners_admitted', required: true },
      { key: 'a.graduates', section: 'A', measure: 'graduates', required: true },
    ],
  };
  const broken = { ...mine, id: 'broken@1', version: '1.0.0', fields: [{ key: 'a.x', section: 'B', measure: 'salary', required: true }] };
  const bus2 = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleFeatureSwitchOperations(bus2, deps);
  qa.handleQaOperations(bus2, {
    ...deps,
    platform,
    templates: qaTemplateCatalog([
      qaTemplatePlugin('senate-board@1', '1.2.0', () => Promise.resolve(mine), ['en', 'el']),
      qaTemplatePlugin('broken@1', '1.0.0', () => Promise.resolve(broken), ['en']),
    ]),
  });
  const ids2 = data(await bus2.call('report.list_qa_templates', { tenantId }, who('o')))?.templates.map(t => t.id);
  ok(
    JSON.stringify(ids2) === JSON.stringify(['esg-2015@1', 'hahe-programme@1', 'senate-board@1']),
    `a registered template is offered, an invalid one not: ${JSON.stringify(ids2)}`,
  );
  const sen = data(await bus2.call('report.preview_qa_pack', { ...req, templateId: 'senate-board@1' }, who('o')));
  ok(
    sen?.fields.length === 2 && sen.fields[0].value === 7 && sen.fields[1].status === 'suppressed',
    'its pack is made by the same measures',
  );
  ok(
    why(await bus2.call('report.preview_qa_pack', { ...req, templateId: 'broken@1' }, who('o'))) === 'template_unknown',
    'the invalid one is unknown',
  );

  /* 10 · every refusal has its words, and every measure, source, status, reason and unit, in five languages */
  const arb = loc => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-qa', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const cat = arb(loc);
    const missing = [
      ...[...refusals, ...Q.QA_RULES].map(r => `inst.qa.problem.${r}`),
      ...Q.QA_MEASURE_IDS.map(m => `inst.qa.measure.${m}`),
      ...Q.QA_SOURCES.map(s => `inst.qa.source.${s.replace('.', '_')}`),
      ...Q.QA_FIELD_STATUSES.map(s => `inst.qa.status.${s}`),
      ...Q.QA_REASONS.map(r => `inst.qa.reason.${r}`),
      ...Q.QA_UNITS.map(u => `inst.qa.unit.${u}`),
    ].filter(k => typeof cat[k] !== 'string' || !cat[k].trim());
    ok(missing.length === 0, `${loc}: every word is there (${missing.slice(0, 5).join(', ')})`);
  }
  ok(refusals.size >= 5, 'five refusals by rule were seen');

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

  console.log(`qa_export: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
