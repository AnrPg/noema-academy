#!/usr/bin/env node
// Gate of plan G1-BOOK (docs/adr/045): a class's gradebook over the operation bus, in memory. Categories with weights;
// grades written in the class's scale or taken from an assignment's rubric grade, kept in basis points; the final grade
// worked out again from the entries every time (the weighted mean of the categories' means), never stored; scales as
// plugins (0–20, 0–10, percent, A–F, ECTS and the tenant's own) and converting between them; corrections and grades
// for a locked period only with a reason, which the audit keeps; a lock never moves back; outcomes mastered at the
// class's threshold. The class's teachers and the managers write; the learner reads their own, a guardian their
// child's, never another's. (The same refusals by the database: the GradebookStore contract in tests/rls_isolation.py.)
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
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 1, 1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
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
  handleAuditOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write', 'grade:read', 'grade:write', 'report:read'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a school: owner o, teachers t (the class's) and u; learners a, b, c in t's class; g is a's guardian
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'School', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [['t', 'teacher'], ['u', 'teacher'], ['g', 'guardian']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'a', createdBy: 'o', createdAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const classId = (await call('class.create_space', { tenantId, title: 'Maths B' }, 't')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId }, 't')).value.data;
  for (const p of ['a', 'b', 'c']) await call('enrol.accept_invitation', { code: inv.code }, p);
  const cls = { tenantId, classId };
  const categories = [
    { key: 'homework', name: 'Homework', weight: 30 },
    { key: 'tests', name: 'Tests', weight: 70 },
  ];

  // 1 · the gradebook: the class's teacher or a manager sets it
  ok(why(await call('grade.record', { ...cls, learnerId: 'a', category: 'tests', value: '17' }, 't')) === 'state.not_found', 'no gradebook yet: nothing to record in');
  ok(why(await call('grade.define_categories', { ...cls, categories }, 'a')) === 'not_allowed', 'a learner sets no gradebook');
  ok(code(await call('grade.define_categories', { ...cls, categories }, 'u')) === 'state.not_found', 'nor another class’s teacher (not their class)');
  ok(why(await call('grade.define_categories', { ...cls, categories: [...categories, categories[0]] }, 't')) === 'category_keys', 'each category once');
  ok(why(await call('grade.define_categories', { ...cls, categories: [{ key: 'x', name: 'X', weight: 0 }] }, 't')) === 'weights', 'some weight');
  ok(code(await call('grade.define_categories', { ...cls, categories, scale: 'gs_nothing1' }, 't')) === 'state.not_found', 'a scale that exists');
  ok(!(await call('grade.define_categories', { ...cls, categories, mastery: 9900 }, 't')).ok, 'the threshold stays within 0.75–0.95');
  const set = await call('grade.define_categories', { ...cls, categories, scale: 'gr20' }, 't');
  ok(code(set) === 'ok' && set.value.data.mastery === 8500 && set.value.receipt.events.length === 1, 'homework 30, tests 70, out of 20; mastery 0.85 unless set (GradeCategoriesDefined)');

  // 2 · grades: written in the scale, kept in basis points
  const rec = (learnerId, category, value, extra = {}, asker = 't') => call('grade.record', { ...cls, learnerId, category, value, ...extra }, asker);
  ok(why(await rec('a', 'tests', '17', {}, 'a')) === 'not_allowed', 'a learner grades nobody');
  ok(code(await rec('a', 'tests', '17', {}, 'u')) === 'state.not_found', 'nor another class’s teacher (not their class)');
  ok(why(await rec('x', 'tests', '17')) === 'not_learner', 'only the class’s learners');
  ok(why(await rec('a', 'exams', '17')) === 'category', 'only the gradebook’s categories');
  ok(why(await rec('a', 'tests', '21')) === 'value', '21 is no grade out of 20');
  ok(why(await rec('a', 'tests', 'B')) === 'value', 'nor a letter');
  ok(why(await call('grade.record', { ...cls, learnerId: 'a', category: 'tests' }, 't')) === 'value_or_assignment', 'a grade or its assignment');
  const t1 = await rec('a', 'tests', '17,5', { outcomes: ['fractions'] });
  ok(code(t1) === 'ok' && t1.value.data.score === 8750 && t1.value.data.raw === '17,5' && t1.value.receipt.events.length === 1, 'a: 17,5 in a test = 8 750 basis points (GradeRecorded)');
  await rec('a', 'homework', '14', { outcomes: ['fractions', 'ratios'] });
  await rec('a', 'homework', '16/20', { outcomes: ['ratios'] });
  await rec('b', 'tests', '9');
  await rec('b', 'homework', '12', {}, 'o');

  // 3 · the final grade, worked out from the entries
  const gb = async (asker, extra = {}) => call('grade.get_gradebook', { ...cls, ...extra }, asker);
  const all = (await gb('t')).value.data;
  const la = all.learners.find(l => l.learnerId === 'a');
  const lb = all.learners.find(l => l.learnerId === 'b');
  const lc = all.learners.find(l => l.learnerId === 'c');
  ok(all.learners.length === 3, 'the teacher sees every learner of the class, c with no grade yet too');
  ok(la.categories[0].mean === 7500 && la.categories[1].mean === 8750, 'a: homework (14 and 16) 7 500, tests 8 750');
  ok(la.final === 8375 && la.finalLabel === '16.8' && la.passes === true, 'a: 0.3 × 7 500 + 0.7 × 8 750 = 8 375 = 16.8 out of 20, passes');
  ok(lb.final === 4950 && lb.finalLabel === '9.9' && lb.passes === false, 'b: 0.3 × 6 000 + 0.7 × 4 500 = 4 950 = 9.9, does not pass');
  ok(lc.final === undefined && lc.categories.every(c => c.entries === 0), 'c: no grade, no final grade');
  const conv = await call('grade.convert', { value: la.finalLabel, from: 'gr20', to: 'letter_af' }, 'a');
  ok(conv.ok && conv.value.data.value === 'B' && conv.value.data.score === 8400, '16.8 out of 20 is a B');

  // 4 · who reads what
  const mine = (await gb('a')).value.data;
  ok(mine.learners.length === 1 && mine.learners[0].learnerId === 'a' && mine.learners[0].final === 8375, 'a reads their own gradebook, the same final grade');
  ok(code(await gb('a', { learnerId: 'b' })) === 'state.not_found', 'never another learner’s');
  const child = (await gb('g', { learnerId: 'a' })).value.data;
  ok(child.learners.length === 1 && child.learners[0].final === 8375 && child.gradebook.scale === 'gr20', 'the guardian reads their child’s');
  ok(code(await gb('g', { learnerId: 'b' })) === 'state.not_found', 'and no other child’s');
  ok(code(await gb('u')) === 'state.not_found' || (await gb('u')).value.data.learners.every(l => l.learnerId === 'u'), 'another class’s teacher reads no learner’s');
  ok((await gb('o')).value.data.learners.length === 3, 'a manager reads them all');
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 'z', roles: ['learner'], status: 'active', createdAt: now, updatedAt: now }));
  ok(code(await gb('z')) === 'state.not_found', 'a learner of the school outside the class reads no gradebook of it (S2-32)');
  ok(code(await call('report.get_outcome_progress', cls, 'z')) === 'state.not_found', 'nor its outcomes');

  // 5 · corrections: a new entry, with a reason; the final grade follows
  const fix = { replaces: t1.value.data.id };
  ok(why(await rec('a', 'tests', '19', fix)) === 'reason', 'a correction says why');
  ok(code(await rec('a', 'homework', '19', { ...fix, reason: 'typo' })) === 'state.not_found', 'in the same category');
  const f1 = await rec('a', 'tests', '19', { ...fix, reason: 'marked a right answer wrong' });
  ok(code(f1) === 'ok' && f1.value.data.replaces === t1.value.data.id, 'corrected: 19');
  ok(why(await rec('a', 'tests', '18', { ...fix, reason: 'again' })) === 'replaced', 'corrected once: correct the newer one');
  const after = (await gb('a')).value.data.learners[0];
  ok(after.final === 8900 && after.entries.length === 3, 'a: 0.3 × 7 500 + 0.7 × 9 500 = 8 900; the corrected entry no longer counts');
  const audit = (await call('audit.search', { tenantId, action: 'grade.record' }, 'o')).value.data.entries;
  const fixed = audit.find(x => x.target === f1.value.data.id);
  ok(fixed && fixed.reasons.join(' ') === `correction ${t1.value.data.id}` && !JSON.stringify(audit).includes('right answer'), 'the audit names the correction by codes; the reason stays on the entry');
  ok(after.entries.find(x => x.id === f1.value.data.id).reason === 'marked a right answer wrong' && after.entries.find(x => x.id === f1.value.data.id).outcomes[0] === 'fractions', 'with the outcomes of the entry it corrects');

  // 6 · locking a period
  now += 10 * DAY;
  const lock = iso(now - DAY);
  ok(why(await call('grade.lock_period', { ...cls, until: lock }, 'a')) === 'not_allowed', 'a learner locks nothing');
  const lk = await call('grade.lock_period', { ...cls, until: lock }, 't');
  ok(code(lk) === 'ok' && lk.value.data.lockedUntil === lock && lk.value.receipt.events.length === 1, 'the term is locked (GradesLocked)');
  ok(why(await call('grade.lock_period', { ...cls, until: iso(now - 2 * DAY) }, 't')) === 'lock_back', 'a lock never moves back');
  ok(why(await call('grade.lock_period', { ...cls, until: iso(now + DAY) }, 't')) === 'lock_future', 'a period is locked once it is over (S2-33)');
  ok(why(await rec('c', 'tests', '15', { takenAt: iso(now - 3 * DAY) })) === 'locked', 'work of the locked period: only with a reason');
  const late = await rec('c', 'tests', '15', { takenAt: iso(now - 3 * DAY), reason: 'took the test late' });
  ok(code(late) === 'ok' && late.value.data.reason === 'took the test late', 'with a reason, on the entry');
  ok((await call('audit.search', { tenantId, action: 'grade.record' }, 'o')).value.data.entries.some(x => x.target === late.value.data.id && x.reasons.includes('locked_period')), 'the audit marks it as for a locked period');
  ok(code(await rec('c', 'homework', '15')) === 'ok', 'work after the lock as usual');
  const lateFix = await rec('c', 'tests', '16', { replaces: late.value.data.id, reason: 'added a point' });
  ok(code(lateFix) === 'ok' && lateFix.value.data.takenAt === late.value.data.takenAt, 'a correction keeps the date of the work it corrects: it stays in its period (S2-20)');
  ok((await call('audit.search', { tenantId, action: 'grade.record' }, 'o')).value.data.entries.some(x => x.target === lateFix.value.data.id && x.reasons.includes('locked_period')), 'and so counts as a grade of the locked period');
  const keep = await call('grade.define_categories', { ...cls, categories: [...categories, { key: 'oral', name: 'Oral', weight: 0 }] }, 't');
  ok(code(keep) === 'ok' && keep.value.data.lockedUntil === lock, 'changing the categories keeps the lock');
  const reweighed = (await call('audit.search', { tenantId, action: 'grade.define_categories' }, 'o')).value.data.entries;
  ok(reweighed.filter(x => x.outcome !== 'denied').length === 2 && reweighed.filter(x => x.reasons.includes('locked_period')).length === 1, 'new weights after a lock move the locked finals too: the audit marks it (S2-20)');
  ok(why(await call('grade.define_categories', { ...cls, categories: [categories[1]] }, 't')) === 'category_in_use', 'a category with grades stays');

  // 7 · from an assignment's rubric grade
  const asg = (await call('assign.create_from_bank', { tenantId, classId, title: 'Quiz', dueAt: iso(now + 2 * DAY), items: ['q1'], points: 20, latePolicy: { kind: 'accept' } }, 't')).value.data.id;
  const ref = { tenantId, assignmentId: asg };
  await call('assign.set_rubric', { ...ref, criteria: [{ id: 'c1', title: 'C', levels: [{ id: 'lo', label: 'lo', points: 0 }, { id: 'hi', label: 'hi', points: 4 }, { id: 'mid', label: 'mid', points: 3 }] }] }, 't');
  await call('assign.publish', ref, 't');
  ok(code(await call('grade.record', { ...cls, learnerId: 'b', category: 'tests', assignmentId: asg }, 't')) === 'state.not_found', 'no grade on it yet');
  await call('assign.submit', { ...ref, clientKey: 'key-b-0000001', text: 'answers' }, 'b');
  await call('assign.grade_with_rubric', { ...ref, learnerId: 'b', choices: [{ criterion: 'c1', level: 'mid' }] }, 't');
  const fa = await call('grade.record', { ...cls, learnerId: 'b', category: 'tests', assignmentId: asg, outcomes: ['ratios'] }, 't');
  ok(code(fa) === 'ok' && fa.value.data.score === 7500 && fa.value.data.raw === '15.0' && fa.value.data.assignmentId === asg, 'b: 3 of 4 on the quiz = 7 500 = 15.0 out of 20');
  ok(why(await call('grade.record', { ...cls, learnerId: 'b', category: 'tests', value: '15', assignmentId: asg }, 't')) === 'value_or_assignment', 'not both');

  // 7b · excused work and the class's title in the book (R2-S2-09, R2-S3-08)
  ok(code(await call('assign.set_variant_for', { ...ref, learnerId: 'a', excused: true }, 't')) === 'ok', 'the teacher excuses a from the quiz');
  const exT = (await gb('t')).value.data;
  ok(exT.classTitle === 'Maths B' && exT.learners.find(l => l.learnerId === 'a').excusedFrom.join() === asg && exT.learners.find(l => l.learnerId === 'b').excusedFrom.length === 0,
    'the teacher’s book names the class and says a is excused from the quiz, b not');
  const exG = (await gb('g', { learnerId: 'a' })).value.data;
  ok(exG.classTitle === 'Maths B' && exG.learners[0].excusedFrom.join() === asg, 'the guardian reads the class’s title and that their child is excused');
  const exA = (await gb('a')).value.data;
  ok(exA.classTitle === 'Maths B' && exA.learners[0].excusedFrom.join() === asg, 'and so does the learner');

  // 8 · scales of the tenant's own, and converting
  const bands = { kind: 'bands', pass: 'Good', bands: [{ label: 'Excellent', min: 8500 }, { label: 'Very good', min: 6500 }, { label: 'Good', min: 5000 }, { label: 'Fail', min: 0 }] };
  ok(why(await call('grade.define_scale', { tenantId, name: 'Words', def: bands }, 'a')) === 'not_allowed', 'a learner makes no scale');
  ok(why(await call('grade.define_scale', { tenantId, name: 'Bad', def: { ...bands, pass: 'Fine' } }, 't')) === 'scale_pass', 'passing at one of its bands');
  ok(why(await call('grade.define_scale', { tenantId, name: 'Bad', def: { kind: 'numeric', min: 1, max: 6, pass: '4' } }, 't')) === 'scale_kind', 'a number passes a numeric scale');
  const sc = await call('grade.define_scale', { tenantId, name: 'Words', def: bands }, 't');
  ok(code(sc) === 'ok' && /^gs_/.test(sc.value.data.id) && sc.value.receipt.events.length === 1, 'a scale of the school’s own (GradeScaleDefined)');
  const six = (await call('grade.define_scale', { tenantId, name: '1–6', def: { kind: 'numeric', min: 1, max: 6, pass: 4, decimals: 1 } }, 'o')).value.data;
  const cv = (v, from, to, asker = 'a', t = tenantId) => call('grade.convert', { ...(t ? { tenantId: t } : {}), value: v, from, to }, asker);
  ok((await cv('17', 'gr20', 'percent')).value?.data.value === '85', '17 out of 20 is 85 %');
  ok((await cv('17', 'gr20', 'ects')).value?.data.value === 'B', 'and a B in ECTS');
  ok((await cv('8,5', 'gr10', sc.value.data.id)).value?.data.value === 'Excellent', '8,5 out of 10 is Excellent in the school’s words');
  ok((await cv('Very good', sc.value.data.id, 'gr20')).value?.data.value === '15.0', 'Very good is 15 out of 20 (the middle of its band)');
  ok((await cv('3', six.id, 'gr10')).value?.data.value === '4.0' && (await cv('3', six.id, 'gr10')).value?.data.passes === false, '3 of 1–6 is 4.0 out of 10, not passing');
  ok(code(await cv('17', 'gr20', sc.value.data.id, 'a', null)) === 'state.not_found', 'a tenant’s scale only with the tenant');
  ok(code(await cv('17', 'gr20', sc.value.data.id, 'x')) === 'state.not_found', 'and only for its members');
  ok(why(await cv('Great', sc.value.data.id, 'gr20')) === 'value', 'a label the scale has not');
  const fine = (await call('grade.define_scale', { tenantId, name: '0–20 fine', def: { kind: 'numeric', min: 0, max: 20, pass: 10, decimals: 2 } }, 't')).value.data;
  const edge = (await cv('9.99', fine.id, 'gr20')).value?.data;
  ok(edge?.score === 4995 && edge.value === '10.0' && edge.passes === true, '9.99 shows as 10.0 out of 20, and 10.0 passes: the label and the verdict agree (S2-10)');
  const pct = (await cv('9.9', fine.id, 'percent')).value?.data;
  ok(pct?.value === '50' && pct.passes === true, '9.9 out of 20 shows as 50 %, which passes');
  const under = (await cv('9.94', fine.id, 'gr20')).value?.data;
  ok(under?.value === '9.9' && under.passes === false, '9.94 shows as 9.9: not passed');
  const switched = await call('grade.define_categories', { ...cls, categories: [...categories, { key: 'oral', name: 'Oral', weight: 0 }], scale: sc.value.data.id, mastery: 8000 }, 't');
  ok(code(switched) === 'ok', 'the class switches to the school’s scale');
  const inWords = (await gb('a')).value.data;
  ok(inWords.scale.id === sc.value.data.id && inWords.learners[0].finalLabel === 'Excellent' && inWords.learners[0].final === 8900, 'the same entries, read in the new scale: Excellent, still 8 900');

  // 9 · outcomes, mastered at the class's threshold (now 0.80)
  const prog = (asker, extra = {}) => call('report.get_outcome_progress', { ...cls, ...extra }, asker);
  const pa = (await prog('a')).value.data;
  const byKey = k => pa.learners[0].outcomes.find(o => o.outcome === k);
  ok(pa.mastery === 8000 && byKey('fractions').entries === 2 && byKey('fractions').mean === 8250 && byKey('fractions').mastered === true, 'a: fractions (19 and 14) 8 250, mastered at 0.80');
  ok(byKey('ratios').mean === 7500 && byKey('ratios').mastered === false, 'a: ratios (14 and 16) 7 500, not yet');
  const pt = (await prog('t')).value.data;
  ok(pt.learners.length === 3 && pt.learners.find(l => l.learnerId === 'b').outcomes[0].mean === 7500, 'the teacher sees the class’s');
  ok(code(await prog('g', { learnerId: 'b' })) === 'state.not_found' && (await prog('g', { learnerId: 'a' })).value.data.learners[0].outcomes.length === 2, 'the guardian their child’s only');

  // 10 · nothing is stored but entries: the store has no final grade
  const raw = await store.transact('t', tx => tx.gradebook.entries(classId, 'a'));
  ok(raw.every(e => !('final' in e)) && raw.length === 4, 'four entries for a, and no stored grade');

  console.log(`\n${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
