#!/usr/bin/env node
// Gate of plan G1-DASH (docs/adr/051): the dashboards per role over the operation bus, in memory. Every tile names
// the operation and input that show the records behind its number, and calling it shows them (the number is worked
// out again the same from what it returns); a number about fewer than 5 learners is left out; a learner reads their
// own, a guardian their ward's (never another's), a class's teachers the class, a manager every class and the tenant.
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0, passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else { fails++; console.log('  ❌ ' + what); }
};

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleSubmissionOperations } = await src('features/assignments/application/submissions.ts');
  const { handleFeedbackOperations } = await src('features/assignments/application/feedback.ts');
  const { handleGradebookOperations } = await src('features/gradebook/application/gradebook.ts');
  const { handlePendingOperations } = await src('features/analytics/application/pending.ts');
  const { handleDashboardOperations } = await src('features/analytics/application/dashboard.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 1, 1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const store = memoryTenancy(memoryOutbox(clock));
  const files = memoryFiles();
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleNotifyOperations(bus, deps);
  handleAssignmentOperations(bus, deps);
  handleSubmissionOperations(bus, { ...deps, files });
  handleFeedbackOperations(bus, { ...deps, files });
  handleGradebookOperations(bus, deps);
  handlePendingOperations(bus, deps);
  handleDashboardOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write', 'grade:read', 'grade:write', 'report:read'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const iso = t => new Date(t).toISOString();

  // a school: owner o; teacher t with class M (learners a–f), teacher u with class H (learners p, q); g is a's guardian
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'School', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [['t', 'teacher'], ['u', 'teacher'], ['g', 'guardian']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'a', createdBy: 'o', createdAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const M = (await call('class.create_space', { tenantId, title: 'Maths' }, 't')).value.data.id;
  const H = (await call('class.create_space', { tenantId, title: 'History' }, 'u')).value.data.id;
  const invM = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: M }, 't')).value.data;
  for (const p of ['a', 'b', 'c', 'd', 'e', 'f']) await call('enrol.accept_invitation', { code: invM.code }, p);
  const invH = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: H }, 'u')).value.data;
  for (const p of ['p', 'q']) await call('enrol.accept_invitation', { code: invH.code }, p);
  const cats = [
    { key: 'homework', name: 'Homework', weight: 30 },
    { key: 'tests', name: 'Tests', weight: 70 },
  ];
  await call('grade.define_categories', { tenantId, classId: M, categories: cats, scale: 'gr20' }, 't');
  await call('grade.define_categories', { tenantId, classId: H, categories: cats, scale: 'gr20' }, 'u');
  // grades in M: tests (with outcome fractions) and homework; f has none yet
  const marks = { a: ['18', '16'], b: ['14', '12'], c: ['9', '8'], d: ['15', '17'], e: ['11', '13'] };
  for (const [l, [test, hw]] of Object.entries(marks)) {
    await call('grade.record', { tenantId, classId: M, learnerId: l, category: 'tests', value: test, outcomes: ['fractions'] }, 't');
    await call('grade.record', { tenantId, classId: M, learnerId: l, category: 'homework', value: hw }, 't');
  }
  for (const l of ['p', 'q']) await call('grade.record', { tenantId, classId: H, learnerId: l, category: 'tests', value: '15' }, 'u');
  // work in M: an essay due yesterday (late work accepted); a and b handed in
  const essay = (await call('assign.create_from_bank', { tenantId, classId: M, title: 'Essay', dueAt: iso(now + DAY), items: ['q1'], points: 20, latePolicy: { kind: 'accept' } }, 't')).value.data.id;
  await call('assign.publish', { tenantId, assignmentId: essay }, 't');
  for (const l of ['a', 'b']) await call('assign.submit', { tenantId, assignmentId: essay, clientKey: `key-${l}-0000001`, text: 'essay' }, l);
  now += 2 * DAY;

  const dash = (asker, extra = {}) => call('report.get_dashboard', { tenantId, ...extra }, asker);
  const tile = (tiles, key) => tiles.find(t => t.key === key);
  const book = (asker, input) => call('grade.get_gradebook', input, asker);

  // 1 · who reads what
  ok(code(await dash('x')) === 'state.not_found', 'someone outside the tenant reads no dashboard');
  ok(code(await dash('t', { classId: 'cl_nothing01' })) === 'state.not_found', 'a class that is not there');
  const td = (await dash('t')).value.data;
  ok(td.teaching.length === 1 && td.teaching[0].classId === M && td.own.length === 0 && td.wards.length === 0 && td.tenant === undefined, 'the teacher: their class only, no tenant part');
  const ad = (await dash('a')).value.data;
  ok(ad.teaching.length === 0 && ad.own.length === 1 && ad.own[0].classId === M, 'a learner: their own class');
  const gd = (await dash('g')).value.data;
  ok(gd.wards.length === 1 && gd.wards[0].learnerId === 'a' && gd.own.length === 0 && gd.teaching.length === 0, 'the guardian: their ward only');
  ok(JSON.stringify(gd.wards[0].classes.map(({ title, ...c }) => c)) === JSON.stringify(ad.own), 'the guardian sees what the learner sees of themselves, nothing more');
  ok(gd.wards[0].classes.map(c => c.title).join() === 'Maths', 'with the titles of the ward’s classes, which a guardian reads nowhere else');
  const od = (await dash('o')).value.data;
  ok(od.teaching.length === 2 && od.tenant !== undefined, 'a manager: every class and the tenant');

  // 2 · the class's numbers, each from its records
  const mt = td.teaching[0].tiles;
  ok(tile(mt, 'learners').value === 6 && tile(mt, 'graded').value === 5, 'M: 6 learners, 5 graded (f has no grade yet)');
  const gb = (await book('t', tile(mt, 'mean_final').source.input)).value.data;
  const finals = gb.learners.filter(l => l.final !== undefined).map(l => l.final);
  const mean = Math.round(finals.reduce((s, x) => s + x, 0) / finals.length);
  ok(tile(mt, 'mean_final').value === mean && tile(mt, 'mean_final').source.records === finals.length, `the mean final grade (${mean}) is worked out again the same from the gradebook its tile names`);
  const passing = Math.round((gb.learners.filter(l => l.passes === true).length / finals.length) * 10000);
  ok(tile(mt, 'passing').value === passing, `the share passing (${passing}) too`);
  const prog = (await call(tile(mt, 'outcome:fractions').source.op, tile(mt, 'outcome:fractions').source.input, 't')).value.data;
  const withF = prog.learners.filter(l => l.outcomes.some(o => o.outcome === 'fractions'));
  const share = Math.round((withF.filter(l => l.outcomes.find(o => o.outcome === 'fractions').mastered).length / withF.length) * 10000);
  ok(tile(mt, 'outcome:fractions').value === share && tile(mt, 'outcome:fractions').source.op === 'report.get_outcome_progress', `fractions mastered by ${share / 100} % of those tested, from the outcome progress`);
  const pw = (await call('report.get_pending_work', { tenantId, classId: M }, 't')).value.data.teaching[0].counts;
  ok(tile(mt, 'to_grade').value === pw.toGrade && tile(mt, 'late').value === pw.late && pw.toGrade === 2 && pw.late === 4, 'work: 2 to grade, 4 late, as on the board its tile names');
  ok(mt.every(t => t.source && t.source.op && t.source.input.tenantId === tenantId && Number.isInteger(t.source.records)), 'every tile names its operation, input, formula and records');

  // 3 · small cells
  const hu = (await dash('u')).value.data.teaching[0].tiles;
  ok(tile(hu, 'learners').value === 2 && tile(hu, 'mean_final').value === undefined && tile(hu, 'mean_final').missing === 'small_cell', 'H: 2 learners, so no mean grade (small cell)');
  ok(tile(hu, 'passing').missing === 'small_cell', 'nor a share passing');

  // 4 · the learner's own, and the guardian's view of it
  const at = ad.own[0].tiles;
  const aBook = (await book('a', { tenantId, classId: M })).value.data.learners[0];
  ok(tile(at, 'final').value === aBook.final && tile(at, 'final').source.input.learnerId === 'a', `a's final grade (${aBook.final}) is the gradebook's`);
  ok(tile(at, 'outcomes_mastered').of === 1 && tile(at, 'to_grade').value === 1 && tile(at, 'late').value === 0, 'a: 1 outcome tested; their essay waits for a grade');
  const ct = (await dash('c')).value.data.own[0].tiles;
  ok(tile(ct, 'late').value === 1 && tile(ct, 'outcomes_mastered').value === 0, 'c: the essay is late; fractions not mastered');
  ok((await dash('g', { classId: H })).value.data.wards[0].classes.length === 0, 'a class the ward is not in: nothing');

  // 5 · the tenant, for a manager
  const tt = od.tenant.tiles;
  ok(tile(tt, 'classes').value === 2 && tile(tt, 'learners').value === 8, 'the tenant: 2 classes, 8 learners');
  ok(tile(tt, 'mean_final').source.records === 7 && Number.isInteger(tile(tt, 'mean_final').value), 'its mean over the 7 graded learners');
  ok(tile(tt, 'late').value === 4 && tile(tt, 'to_grade').value === 2, 'and the work in all');
  ok((await dash('o', { classId: M })).value.data.tenant === undefined, 'one class asked: no tenant part');

  // 6 · it moves with the records: a correction changes the number at the next read
  const cEntry = (await book('t', { tenantId, classId: M, learnerId: 'c' })).value.data.learners[0].entries.find(e => e.category === 'tests');
  await call('grade.record', { tenantId, classId: M, learnerId: 'c', category: 'tests', value: '19', replaces: cEntry.id, reason: 'marked wrong' }, 't');
  const after = tile((await dash('t')).value.data.teaching[0].tiles, 'mean_final').value;
  ok(after > tile(mt, 'mean_final').value, 'a correction raises the mean at the next read: nothing was stored');

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
