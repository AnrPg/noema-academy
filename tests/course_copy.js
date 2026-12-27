#!/usr/bin/env node
// Gate of plan S1-LIB (docs/adr/078): the institution's library and copying a course to a new term, over the operation bus,
// in memory. A teacher makes a library item from a lesson plan, an assignment with its rubric, a Roadmap or a whole course
// (a course template), shared in a unit of the school; a version is sent for approval, someone who holds library.approve in
// the item's unit (there or above, never below or beside) approves it or returns it with a note, never its own maker; an
// approved version is published and supersedes the one before. A class finds what its unit and every unit above it share.
// A course is copied into a class for a term of its calendar: plans and assignments as drafts, Roadmaps attached, every
// due time moved to the same day of the new term (the next school day when that one is not, the term's last school day
// past its end). Acceptance: copying a course carries NOTHING about learners — no enrolment, submission, grade, feedback,
// variant, extension, group or reteaching lesson. Learners never see the library; an agent never decides; the tenant's
// switch `library` hides it with the data kept. Every command emits its event and is audited; every rule has its words.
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
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleSubmissionOperations } = await src('features/assignments/application/submissions.ts');
  const { handleFeedbackOperations } = await src('features/assignments/application/feedback.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handlePedagogyOperations, catalogReader } = await src('features/pedagogy/application/catalog.ts');
  const { handleLessonPlanOperations } = await src('features/planning/application/lesson.ts');
  const { handleSchoolLibraryOperations } = await src('features/library/application/school-library.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { LIBRARY_RULES, NEVER_COPIED, LIBRARY_KINDS, VERSION_STATUSES, DUE_ADJUSTMENTS } = await src('contracts/school-library.ts');

  // the tenant's clock: Monday 25 January 2027, Athens (UTC+2 in winter, +3 in summer)
  let now = Date.parse('2027-01-25T09:00:00+02:00');
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => require('crypto').randomBytes(k);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleUnitRoleOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleNotifyOperations(bus, deps);
  handleAssignmentOperations(bus, deps);
  handleSubmissionOperations(bus, { ...deps, files: null });
  handleFeedbackOperations(bus, deps);
  const pedagogy = memoryPedagogyTx(memoryPedagogyCatalog(), outbox);
  const reader = catalogReader();
  handlePedagogyOperations(bus, { transact: pedagogy, now: clock, newId }, reader);
  handleLessonPlanOperations(bus, { transact: store.transact, catalog: pedagogy, reader, now: clock, newId });
  handleSchoolLibraryOperations(bus, deps);

  let k = 0;
  const who = (id, kind = 'teacher') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++k}` });
  const commands = new Set(defaultRegistry().list().filter(d => d.kind === 'command').map(d => d.name));
  const emitted = new Map();
  const run = async (op, input, asker, kind) => {
    const r = await bus.call(op, input, who(asker, kind));
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  // a class someone does not teach: hidden from them (not found) or refused
  const hidden = r => ['state.not_found', 'auth.forbidden'].includes(code(r));
  const all = async () => (await outbox.pending(20000)).map(r => r.event);
  const arb = (comp, loc) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];
  const at = (day, hhmm) => new Date(Date.parse(`${day}T${hhmm}:00${day < '2027-03-28' || day > '2027-10-31' ? '+02:00' : '+03:00'}`)).toISOString();

  // the pedagogy catalogue lesson plans are read in
  const dir = path.join(ROOT, 'library/pedagogy');
  const latest = fs.readdirSync(dir).filter(f => /^\d+\.\d+\.\d+\.json$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
  const release = JSON.parse(fs.readFileSync(path.join(dir, latest), 'utf8'));
  ok(code(await bus.call('pedagogy.import_release', { release }, { principal: { id: 'svc', kind: 'service', scopes: ['*'] } })) === 'ok', 'the pedagogy catalogue is imported');

  /* a school: owner o; t teaches 9A and 9B (Science), u teaches Greek (Languages), h teaches and heads Science, s works in
     the office; learners ana1 and ben1 are in 9A, cleo1 in 9B */
  const tenantId = 'tn_lyceum2';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      { id: tenantId, kind: 'school', name: 'Lyceum', country: 'GR', status: 'active', enabled: true, maxMembers: 3000, structure: 'units', createdBy: 'o', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['h', 'teacher'],
    ['s', 'staff'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c9a = (await run('class.create_space', { tenantId, title: '9A physics' }, 't')).value.data.id;
  const c9b = (await run('class.create_space', { tenantId, title: '9B physics' }, 't')).value.data.id;
  const cgr = (await run('class.create_space', { tenantId, title: 'Greek A' }, 'u')).value.data.id;
  const join = async (classId, teacher, learners) => {
    const inv = (await run('enrol.create_invitation', { tenantId, role: 'learner', classId }, teacher)).value.data;
    for (const p of learners) await run('enrol.accept_invitation', { code: inv.code }, p, 'learner');
  };
  await join(c9a, 't', ['ana1', 'ben1']);
  await join(c9b, 't', ['cleo1']);

  const rootId = (await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum' }, 'o')).value.data.id;
  const mk = async (parentId, kind, name, extra = {}) => (await run('org.create_unit', { tenantId, parentId, kind, name, ...extra }, 'o')).value.data.id;
  const science = await mk(rootId, 'department', 'Science');
  const languages = await mk(rootId, 'department', 'Languages');
  await mk(science, 'class', '9A', { classId: c9a });
  await mk(science, 'class', '9B', { classId: c9b });
  await mk(languages, 'class', 'Greek A', { classId: cgr });
  ok(code(await run('iam.assign_role', { tenantId, unitId: science, personId: 'h', role: 'admin' }, 'o')) === 'ok', 'h is an admin of the Science department (a built-in unit role that holds library.approve)');
  const cal = await run(
    'org.define_calendar',
    {
      tenantId,
      unitId: rootId,
      revision: 0,
      periods: [
        { kind: 'term', name: 'Spring 2027', startsOn: '2027-02-01', endsOn: '2027-06-15' },
        { kind: 'term', name: 'Autumn 2027', startsOn: '2027-09-13', endsOn: '2027-12-22' },
        { kind: 'holiday', name: 'Christmas', startsOn: '2027-12-20', endsOn: '2027-12-31' },
        { kind: 'event', name: 'Open day', startsOn: '2027-03-25', endsOn: '2027-03-25' },
      ],
    },
    'o',
  );
  const periods = cal.value.data.periods;
  const spring = periods.find(p => p.name === 'Spring 2027').id;
  const autumn = periods.find(p => p.name === 'Autumn 2027').id;
  const christmas = periods.find(p => p.name === 'Christmas').id;

  /* the course 9A runs in spring: two plans (one published), a Roadmap, three assignments with a rubric, the learners' work */
  const phases = [
    { title: 'Predict', minutes: 10, text: 'Will the heavy ball land first? Write a guess.', items: [{ subject: 'phys', item: 'q1', dims: [] }] },
    { title: 'Observe', minutes: 30, text: 'Drop both balls; note what you see.', items: [{ subject: 'phys', item: 'q2', dims: [] }] },
  ];
  const p1 = (await run('plan.create_lesson_plan', { tenantId, classId: c9a, title: 'Falling bodies', subject: 'phys', minutes: 40, phases }, 't')).value.data;
  const p2 = (await run('plan.create_lesson_plan', { tenantId, classId: c9a, title: 'Forces', subject: 'phys', minutes: 45, phases }, 't')).value.data;
  ok(p1.status === 'draft' && p2.status === 'draft', '9A has two lesson plans (drafts)');
  ok(code(await run('class.attach_roadmap', { tenantId, classId: c9a, roadmapId: 'cmechanics', title: 'Mechanics' }, 't')) === 'ok', '9A follows the Roadmap Mechanics');
  const mkAssign = async (title, dueAt, extra = {}) =>
    (await run('assign.create_from_bank', { tenantId, classId: c9a, title, dueAt, items: ['bank:q1', 'bank:q2'], points: 10, ...extra }, 't')).value.data;
  const lv = (id, points) => ({ id, label: id, points });
  const criteria = [{ id: 'reasoning', title: 'Reasoning', levels: [lv('missing', 0), lv('partial', 2), lv('full', 4)] }];
  const a1 = await mkAssign('Speed', at('2027-02-10', '18:30'));
  const a2 = await mkAssign('Weekend lab', at('2027-03-06', '12:00'));
  const a3 = await mkAssign('Final project', at('2027-06-14', '20:00'), { learners: ['ana1'] });
  ok(code(await run('assign.set_rubric', { tenantId, assignmentId: a1.id, criteria }, 't')) === 'ok', 'Speed has a rubric');
  for (const a of [a1, a2, a3]) await run('assign.publish', { tenantId, assignmentId: a.id }, 't');
  ok(code(await run('assign.submit', { tenantId, assignmentId: a1.id, clientKey: 'key-ana1-00001', text: 'v = d / t, Ana' }, 'ana1', 'learner')) === 'ok', 'ana1 hands in Speed');
  await run('assign.submit', { tenantId, assignmentId: a1.id, clientKey: 'key-ben1-00001', text: 'by Ben' }, 'ben1', 'learner');
  ok(code(await run('assign.grade_with_rubric', { tenantId, assignmentId: a1.id, learnerId: 'ana1', choices: [{ criterion: 'reasoning', level: 'full' }] }, 't')) === 'ok', 't grades ana1 with the rubric');
  ok(code(await run('assign.grant_extension', { tenantId, assignmentId: a2.id, learnerId: 'ben1', dueAt: at('2027-03-08', '12:00') }, 't')) === 'ok', 'ben1 gets extra days for the lab');

  /* 1 · who: the staff, never a learner; a person, never an agent */
  ok(why(await run('library.search', { tenantId }, 'ana1', 'learner')) === 'not_staff', 'a learner never sees the library');
  ok(why(await run('library.create_item', { tenantId, unitId: science, title: 'Falling bodies', from: { planId: p1.id } }, 't', 'agent')) === 'person_acts', 'an agent makes no library item');
  ok(code(await run('library.search', { tenantId }, 'zz')) === 'state.not_found', 'an outsider finds no tenant');

  /* 2 · a lesson plan into the library, sent, decided by someone else who may approve there */
  const made = await run('library.create_item', { tenantId, unitId: science, title: 'Falling bodies', summary: 'Galileo’s experiment', from: { planId: p1.id } }, 't');
  ok(code(made) === 'ok' && made.value.data.item.kind === 'lesson_plan' && made.value.data.version.status === 'draft' && made.value.data.version.version === 1, 't puts the plan in the Science library: version 1, a draft (LibraryItemCreated)');
  const item = made.value.data.item;
  const content = JSON.stringify(made.value.data.version.content);
  ok(!content.includes(c9a) && !content.includes('ana1') && made.value.data.version.content.plan.title === 'Falling bodies', 'its content is the plan’s body: no class, no learner');
  ok(why(await run('library.create_item', { tenantId, unitId: 'ou_nothere1', title: 'x', from: { planId: p1.id } }, 't')) === 'unit_unknown', 'a unit the school has');
  ok(why(await run('library.create_item', { tenantId, title: 'x', from: { planId: p1.id, assignmentId: a1.id } }, 't')) === 'source_unknown', 'made from one thing');
  ok(hidden(await run('library.create_item', { tenantId, title: 'x', from: { classId: cgr } }, 't')), 'not from a class t does not teach');
  const ref = v => ({ tenantId, itemId: item.id, version: v });
  ok(why(await run('library.approve', ref(1), 'h')) === 'not_submitted', 'a draft is not decided on');
  ok(why(await run('library.submit_for_approval', ref(1), 'h')) === 'not_maker', 'only its maker sends it');
  const sent = await run('library.submit_for_approval', ref(1), 't');
  ok(code(sent) === 'ok' && sent.value.data.version.status === 'submitted', 't sends it for approval (LibraryItemSubmitted)');
  ok(why(await run('library.save_version', { tenantId, itemId: item.id, from: { planId: p2.id } }, 't')) === 'version_open', 'one version on its way at a time');
  ok(why(await run('library.approve', ref(1), 't')) === 'own_submission', 'never by its own maker (four eyes)');
  ok(hidden(await run('library.approve', ref(1), 'u')), 'not by a teacher with no role in Science (a version on its way is not even there for them)');
  ok(why(await run('library.approve', ref(1), 'h', 'agent')) === 'person_acts', 'never by an agent');
  const queue = (await run('library.list_reviews', { tenantId }, 'h')).value.data.reviews;
  ok(queue.length === 1 && queue[0].item.id === item.id, 'it waits in h’s queue of reviews');
  ok((await run('library.list_reviews', { tenantId }, 'u')).value.data.reviews.length === 0, '… not in u’s');
  ok(code(await run('library.reject', ref(1), 'h')) === 'input.invalid' && code(await run('library.reject', { ...ref(1), note: '   ' }, 'h')) === 'input.invalid', 'a return says what to change (no note, a blank one)');
  const back = await run('library.reject', { ...ref(1), note: 'Add a safety note to Observe.' }, 'h');
  ok(code(back) === 'ok' && back.value.data.version.status === 'returned' && back.value.data.version.decisionNote === 'Add a safety note to Observe.', 'h returns it with a note (LibraryItemRejected)');
  const v2 = await run('library.save_version', { tenantId, itemId: item.id, note: 'Safety note added', from: { planId: p1.id } }, 't');
  ok(code(v2) === 'ok' && v2.value.data.version.version === 2 && v2.value.data.version.status === 'draft', 't makes version 2 (LibraryVersionSaved)');
  await run('library.submit_for_approval', ref(2), 't');
  ok(code(await run('library.approve', ref(2), 'h')) === 'ok', 'h approves version 2 (LibraryItemApproved)');
  ok(why(await run('library.use_item', { tenantId, itemId: item.id, classId: c9b }, 't')) === 'not_published', 'approved is not published yet');
  const pub = await run('library.publish', ref(2), 't');
  ok(code(pub) === 'ok' && pub.value.data.item.publishedVersion === 2, 'its maker publishes the approved version (LibraryItemPublished)');
  // version 3 supersedes 2
  await run('library.save_version', { tenantId, itemId: item.id, from: { planId: p1.id } }, 't');
  await run('library.submit_for_approval', ref(3), 't');
  await run('library.approve', ref(3), 'o');
  await run('library.publish', ref(3), 'o');
  const got = (await run('library.get_item', { tenantId, itemId: item.id }, 't')).value.data;
  ok(got.item.publishedVersion === 3 && got.versions.map(v => v.status).join() === 'published,superseded,returned', 'newest first: a newer published version supersedes the one before; the returned one stays as it was');
  ok(got.path.map(p => p.name).join(' › ') === 'Lyceum › Science' && got.mayApprove === false, 'the item’s place in the tree; t may not approve there');

  /* 3 · scoped to a unit, inherited below it */
  const in9b = (await run('library.search', { tenantId, classId: c9b }, 't')).value.data.items;
  ok(in9b.some(i => i.id === item.id && i.inherited === true && i.unitName === 'Science'), '9B (under Science) finds it, inherited from Science');
  ok(!(await run('library.search', { tenantId, classId: cgr }, 'u')).value.data.items.some(i => i.id === item.id), 'Greek A (under Languages, beside Science) does not');
  ok((await run('library.search', { tenantId, unitId: rootId }, 'u')).value.data.items.length === 0, 'nor does the school as a whole: items reach down, never up');
  ok((await run('library.search', { tenantId, q: 'falling' }, 's')).value.data.items.length === 1, 'the office finds it by its words');

  /* 4 · using an item in a class */
  const used = await run('library.use_item', { tenantId, itemId: item.id, classId: c9b }, 't');
  ok(code(used) === 'ok' && used.value.data.planId && used.value.data.version === 3, 't uses it in 9B: a draft plan of 9B (LibraryItemUsed)');
  const usedPlan = (await run('plan.get_lesson_plan', { tenantId, planId: used.value.data.planId }, 't')).value.data;
  ok((usedPlan.plan ?? usedPlan).status === 'draft' && (usedPlan.plan ?? usedPlan).classId === c9b, '… a draft of 9B, in t’s name');
  const aItem = (await run('library.create_item', { tenantId, unitId: science, title: 'Speed', from: { assignmentId: a1.id } }, 't')).value.data;
  ok(aItem.version.content.assignment.rubric.length === 1 && !JSON.stringify(aItem.version.content).includes('ana1'), 'an assignment goes in with its rubric, never its learners or their work');
  await run('library.submit_for_approval', { tenantId, itemId: aItem.item.id, version: 1 }, 't');
  await run('library.approve', { tenantId, itemId: aItem.item.id, version: 1 }, 'h');
  await run('library.publish', { tenantId, itemId: aItem.item.id, version: 1 }, 'h');
  ok(why(await run('library.use_item', { tenantId, itemId: aItem.item.id, classId: c9b }, 't')) === 'due_required', 'an assignment needs its due time');
  ok(why(await run('library.use_item', { tenantId, itemId: aItem.item.id, classId: c9b, dueAt: at('2027-01-20', '10:00') }, 't')) === 'due_in_past', '… in the future');
  ok(hidden(await run('library.use_item', { tenantId, itemId: aItem.item.id, classId: cgr, dueAt: at('2027-02-20', '10:00') }, 't')), 'not in a class t does not teach');

  /* 5 · a course template from 9A's spring */
  const course = await run('library.create_item', { tenantId, unitId: science, title: 'Physics 9', from: { classId: c9a } }, 't');
  ok(code(course) === 'ok' && course.value.data.item.kind === 'course', 't makes a course template from 9A');
  const cb = course.value.data.version.content.course;
  ok(cb.plans.length === 2 && cb.roadmaps.length === 1 && cb.assignments.length === 3 && cb.termDays === 135, 'its plans, Roadmap and assignments; its term (spring) had 135 days');
  ok(cb.assignments.map(a => `${a.due.day}@${a.due.minute}`).join() === '9@1110,33@720,133@1200', 'each due time is a day of the term at a local time');
  ok(!JSON.stringify(cb).match(/ana1|ben1|cleo1|v = d \/ t/), 'nothing of a learner is in it');

  /* 6 · copying 9A's spring into 9B's autumn: preview, copy, nothing about learners */
  const copyIn = { tenantId, fromClassId: c9a, toClassId: c9b, toTermId: autumn };
  ok(why(await run('plan.preview_copy', { ...copyIn, toTermId: christmas }, 't')) === 'not_a_term', 'into a term, not a holiday');
  ok(why(await run('plan.preview_copy', { ...copyIn, toClassId: c9a }, 't')) === 'same_class', 'not into itself');
  ok(hidden(await run('plan.preview_copy', { ...copyIn, toClassId: cgr }, 't')), 'not into a class t does not teach');
  const pre = (await run('plan.preview_copy', copyIn, 't')).value.data;
  ok(pre.fromTerm.id === spring && pre.toTerm.id === autumn && pre.timeZone === 'Europe/Athens', 'from spring to autumn, in the school’s time zone');
  const moved = Object.fromEntries(pre.assignments.map(a => [a.title, a]));
  ok(moved.Speed.from === '2027-02-10' && moved.Speed.to === '2027-09-22' && !moved.Speed.adjusted && moved.Speed.dueAt === at('2027-09-22', '18:30'), 'Speed: day 9 of spring (Wed 10 Feb, 18:30) → day 9 of autumn (Wed 22 Sep, 18:30 Athens summer time)');
  ok(moved['Weekend lab'].to === '2027-10-18' && moved['Weekend lab'].adjusted === 'not_school_day', 'Weekend lab: day 33 is a Saturday in autumn → the next school day, Monday 18 Oct');
  ok(moved['Final project'].to === '2027-12-17' && moved['Final project'].adjusted === 'after_term', 'Final project: day 133 is past autumn’s end, and its last days are Christmas → its last school day, Friday 17 Dec');
  ok(pre.plans.length === 2 && pre.roadmaps[0].attached === false && pre.rubrics === 1, 'two plans as drafts, the Roadmap to attach, one rubric');
  ok(pre.learners === 0 && NEVER_COPIED.every(x => pre.never.includes(x)), 'it names what never copies: everything about learners (learners: 0)');
  const some = (await run('plan.preview_copy', { ...copyIn, parts: ['roadmaps', 'assignments'] }, 't')).value.data;
  ok(some.plans.length === 0 && some.roadmaps.length === 1 && some.assignments.length === 3 && some.learners === 0, 'parts: the checklist leaves the plans out of the preview (phase 4 screens)');
  ok(code(await run('plan.preview_copy', { ...copyIn, parts: [] }, 't')) !== 'ok', 'parts: at least one when named');
  const before9b = await store.transact('t', async tx => ({ members: (await tx.classroom.members(c9b)).length, assignments: (await tx.assign.forClass(c9b)).length }));
  const copied = await run('plan.copy_course_to_term', copyIn, 't');
  ok(code(copied) === 'ok' && copied.value.data.plans.length === 2 && copied.value.data.assignments.length === 3 && copied.value.data.roadmaps.join() === 'cmechanics' && copied.value.data.rubrics === 1, 't copies the course into 9B for autumn (CourseCopied)');
  const c = copied.value.data;
  const after = await store.transact('t', async tx => {
    const assignments = (await tx.assign.forClass(c9b)).filter(a => c.assignments.includes(a.id));
    const plans = await Promise.all(c.plans.map(id => tx.plans.plan(id)));
    const subs = await Promise.all(assignments.map(a => tx.submit.forAssignment ? tx.submit.forAssignment(a.id) : []));
    const rubrics = await Promise.all(assignments.map(a => tx.feedback.rubric(a.id)));
    return { members: (await tx.classroom.members(c9b)).map(m => m.personId ?? m.learnerId), assignments, plans, subs, rubrics, roadmaps: await tx.classroom.roadmaps(c9b) };
  });
  ok(after.members.length === before9b.members && !after.members.includes('ana1') && !after.members.includes('ben1'), 'ACCEPTANCE: no learner of 9A came along; 9B keeps its own one');
  ok(after.assignments.every(a => a.status === 'draft' && a.learners === null && a.classId === c9b && a.createdBy === 't'), 'the assignments are drafts for the whole of 9B in t’s name (never the learners the source named)');
  ok(after.subs.every(s => !s.length), '… with no submission');
  ok(after.plans.every(p => p.status === 'draft' && p.classId === c9b && p.reteachId === null && p.aiRef === null), 'the plans are drafts of 9B, no reteaching lesson, no AI mark');
  ok(after.rubrics.filter(Boolean).length === 1, 'the rubric came with its assignment');
  ok(after.roadmaps.some(r => r.roadmapId === 'cmechanics'), 'the Roadmap is attached to 9B');
  const everything = JSON.stringify([after.assignments, after.plans, after.rubrics, c]);
  ok(!everything.match(/ana1|ben1|v = d \/ t|by Ben/), 'ACCEPTANCE: nothing made by the copy names a learner of 9A or holds their work');
  const grades = await store.transact('t', tx => (tx.gradebook.forClass ? tx.gradebook.forClass(c9b) : []));
  ok(!JSON.stringify(grades ?? []).includes('ana1'), 'no grade of 9A in 9B');
  const copyEvent = (await all()).find(e => e.type === 'noema.plan.CourseCopied.v1');
  ok(copyEvent && copyEvent.data.toClassId === c9b && copyEvent.data.assignments === 3 && !JSON.stringify(copyEvent.data).match(/ana1|Speed|Physics/), 'CourseCopied carries ids and counts only');
  ok(why(await run('plan.copy_course_to_term', copyIn, 't')) === 'already_copied', 'the same course is not copied twice into the same class and term');
  ok((await run('plan.preview_copy', copyIn, 't')).value.data.copiedBefore === true, '… and the preview says so');

  /* 7 · a published course template into a class */
  await run('library.submit_for_approval', { tenantId, itemId: course.value.data.item.id, version: 1 }, 't');
  await run('library.approve', { tenantId, itemId: course.value.data.item.id, version: 1 }, 'h');
  await run('library.publish', { tenantId, itemId: course.value.data.item.id, version: 1 }, 't');
  ok(why(await run('library.use_item', { tenantId, itemId: course.value.data.item.id, classId: c9b }, 't')) === 'use_copy', 'a course is copied, not used');
  const c3 = (await run('class.create_space', { tenantId, title: '9C physics' }, 'h')).value.data.id;
  const fromLib = await run('plan.copy_course_to_term', { tenantId, itemId: course.value.data.item.id, toClassId: c3, toTermId: autumn }, 'h');
  ok(code(fromLib) === 'ok' && fromLib.value.data.assignments.length === 3 && fromLib.value.data.moved.find(m => m.title === 'Speed').to === '2027-09-22', 'h copies the course template into 9C for autumn: the same days');

  /* 8 · the tenant's switch */
  ok(code(await run('org.set_feature', { tenantId, feature: 'library', enabled: false }, 'o')) === 'ok', 'the owner switches the library off');
  ok(why(await run('library.search', { tenantId }, 't')) === 'switched_off' && why(await run('plan.preview_copy', copyIn, 't')) === 'switched_off', 'off: no library, no copy');
  await run('org.set_feature', { tenantId, feature: 'library', enabled: true }, 'o');
  ok((await run('library.get_item', { tenantId, itemId: item.id }, 't')).value?.data.versions.length === 3, 'on again: every item and version is there');
  ok(code(await run('library.archive_item', { tenantId, itemId: item.id, revision: got.item.revision }, 'u')) === 'auth.forbidden', 'u archives nothing of Science');
  const arch = await run('library.archive_item', { tenantId, itemId: item.id, revision: (await run('library.get_item', { tenantId, itemId: item.id }, 't')).value.data.item.revision }, 'h');
  ok(code(arch) === 'ok' && arch.value.data.status === 'archived', 'h archives it (LibraryItemArchived)');
  ok(why(await run('library.use_item', { tenantId, itemId: item.id, classId: c9b }, 't')) === 'item_archived', 'an archived item is not used');

  /* every command emits its event, of the type the catalogue names; events carry ids; changes are audited */
  const ops = ['library.create_item', 'library.save_version', 'library.submit_for_approval', 'library.approve', 'library.reject', 'library.publish', 'library.archive_item', 'library.use_item', 'plan.copy_course_to_term'];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(named.length >= ops.length && named.every(t => types.has(t)), 'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '));
  const leaky = (await all()).filter(e => /library|CourseCopied/.test(e.type) && JSON.stringify(e.data).match(/Falling|Physics|Safety|ana1|Galileo/));
  ok(!leaky.length, 'the events carry ids, not titles, notes or learners');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 2000 }));
  ok(ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change is audited');
  ok(audit.some(r => r.action === 'library.create_item' && r.outcome === 'denied' && r.reasons.join() === 'person_acts'), 'an agent refused is audited');

  /* the words: every rule, kind, state, what never copies and why a day moved, in five languages */
  for (const loc of LOCS) {
    const cat = arb('inst-library', loc);
    const keys = [
      ...LIBRARY_RULES.map(r => `inst.library.problem.${r}`),
      ...LIBRARY_KINDS.map(r => `inst.library.kind.${r}`),
      ...VERSION_STATUSES.map(r => `inst.library.status.${r}`),
      ...NEVER_COPIED.map(r => `inst.library.never.${r}`),
      ...DUE_ADJUSTMENTS.map(r => `inst.library.adjusted.${r}`),
    ];
    const absent = keys.filter(key => typeof cat[key] !== 'string');
    ok(!absent.length, `${loc}: every word of the library is there (${absent.join(', ')})`);
    const msg = new IMF(cat['inst.library.problem.already_copied'], loc).format({ classWord: loc === 'en' ? 'form' : 'X' });
    ok(msg.includes(loc === 'en' ? 'form' : 'X'), `${loc}: the class is named in the tenant’s own word: “${msg}”`);
  }

  console.log(`course_copy: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
