#!/usr/bin/env node
// Gate of plan A1-ASG, part 1 (docs/adr/035): assignments over the operation bus, in memory. A class's teacher makes a
// draft from a pack or a bank, to the whole class or some of its learners; learners see it only once published to
// them, and are told; publishing again changes nothing. Per learner: a variant (other items, extra days, never a
// reason) and an extension (only later). The late policy decides what a late submission gets: accepted, with a penalty,
// or closed. A learner never learns who else it went to; an erasure takes their variants and extensions.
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
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 0, 11, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleNotifyOperations(bus, deps);
  handleAssignmentOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write', 'comm:read', 'comm:write', 'assign:read', 'assign:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const iso = t => new Date(t).toISOString();

  // a practice: owner o, teacher t; class with learners a, b, c; teacher u of another class
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, r] of [['t', 'teacher'], ['u', 'teacher']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [r], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const cls = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data;
  const other = (await call('class.create_space', { tenantId, title: 'Chemistry' }, 'u')).value.data;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cls.id }, 't')).value.data;
  for (const p of ['a', 'b', 'c']) await call('enrol.accept_invitation', { code: inv.code }, p);
  const due = iso(now + 4 * DAY); // Friday 09:00Z

  // 1 · making drafts
  const base = { tenantId, classId: cls.id, title: 'Newton’s laws', dueAt: due };
  ok(why(await call('assign.create_from_pack', { ...base, packId: 'phys-mech', chapter: 3 }, 'a')) === 'not_allowed', 'a learner makes none');
  ok(code(await call('assign.create_from_pack', { ...base, packId: 'phys-mech', chapter: 3 }, 'u')) === 'state.not_found', 'a teacher of another class makes none here (to them it does not exist)');
  ok(why(await call('assign.create_from_pack', { ...base, dueAt: iso(now - 1000), packId: 'phys-mech' }, 't')) === 'due_in_past', 'a due time already past is refused');
  ok(why(await call('assign.create_from_pack', { ...base, title: '   ', packId: 'phys-mech' }, 't')) === 'title', 'a title made only of spaces is refused (S2-30)');
  ok(why(await call('class.create_space', { tenantId, title: '  ' }, 't')) === 'title', 'and a class’s');
  ok((await call('class.create_space', { tenantId, title: '  Biology  ' }, 't')).value?.data.title === 'Biology', 'a class’s title is trimmed');
  ok(why(await call('assign.create_from_pack', { ...base, packId: 'phys-mech', section: 's02' }, 't')) === 'section_without_chapter', 'a section needs its chapter');
  ok(why(await call('assign.create_from_bank', { ...base, items: ['q1'], learners: ['a', 'zz'] }, 't')) === 'not_in_class', 'only learners of the class are named');
  ok(why(await call('assign.create_from_bank', { ...base, items: ['q1'], latePolicy: { kind: 'penalty', perDay: 20, max: 10 } }, 't')) === 'penalty_range', 'a penalty larger per day than in all is refused');
  const packR = await call('assign.create_from_pack', { ...base, packId: 'phys-mech', chapter: 3, section: 's02', exercises: ['e1', 'e2', 'e2'] }, 't');
  ok(code(packR) === 'ok' && packR.value.receipt.events.length === 1, 'a teacher makes a draft from a pack (AssignmentCreated)');
  const whole = packR.value.data;
  ok(whole.status === 'draft' && whole.source.kind === 'pack' && whole.source.chapter === 3 && whole.source.items.join() === 'e1,e2' && whole.latePolicy.kind === 'accept' && !('learners' in whole), '… to the whole class, chapter 3 § s02, its exercises once each, late work accepted');
  const two = (await call('assign.create_from_bank', { ...base, title: 'Catch-up', items: ['q1', 'q2', 'q3'], learners: ['a', 'b'], points: 20 }, 't')).value.data;
  ok(two.learners.join() === 'a,b' && two.points === 20, 'and one from a bank for a and b, worth 20 points');

  // 2 · drafts stay with the teachers; publishing tells the learners it goes to, once
  ok((await call('assign.list_for_class', { tenantId, classId: cls.id }, 'a')).value.data.assignments.length === 0, 'a learner sees no draft');
  ok((await call('assign.list_for_class', { tenantId, classId: cls.id }, 't')).value.data.assignments.length === 2, 'the teacher sees both');
  ok((await call('assign.list_for_class', { tenantId, classId: cls.id }, 'o')).value.data.assignments.length === 2, 'and so does the owner');
  ok(code(await call('assign.publish', { tenantId, assignmentId: whole.id }, 'a')) === 'state.not_found', 'a learner publishes nothing (a draft is not there for them)');
  const pub = await call('assign.publish', { tenantId, assignmentId: whole.id }, 't');
  ok(code(pub) === 'ok' && pub.value.data.status === 'published' && pub.value.data.recipients === 3 && pub.value.data.already === false, 'published to the 3 learners');
  const again = await call('assign.publish', { tenantId, assignmentId: whole.id }, 't');
  ok(again.value.data.already === true && again.value.receipt.events[0] === pub.value.receipt.events[0], 'publishing again changes nothing (the same event)');
  const told = async p => (await call('comm.get_notifications', {}, p)).value.data.notifications.filter(x => x.kind === 'assign.published');
  ok((await told('a')).length === 1 && (await told('c')).length === 1 && (await told('t')).length === 0, 'each learner is told once; the teacher is not');
  ok((await told('a'))[0].params.assignmentId === whole.id && (await told('a'))[0].deliveries[0]?.channel === 'email', '… with its id only, by e-mail by default');
  ok((await told('a'))[0].subject === 'Newton’s laws' && (await told('a'))[0].link === `#/inst/assign/mine/${whole.id}`, '… the inbox names the assignment by its title and opens it (R2-S3-06)');
  await call('assign.publish', { tenantId, assignmentId: two.id }, 't');
  ok((await told('c')).length === 1 && (await told('b')).length === 2, 'the catch-up set tells a and b only');

  // 3 · what each learner sees
  const dueFor = async (p, extra = {}) => (await call('assign.get_due_for', { tenantId, ...extra }, p)).value.data.assignments;
  const cSees = await dueFor('c');
  ok(cSees.length === 1 && cSees[0].id === whole.id, 'c has one assignment to do; the catch-up set is not theirs');
  const aSees = await dueFor('a');
  ok(aSees.length === 2 && aSees.every(x => !('learners' in x)) && aSees.every(x => x.phase === 'open'), 'a has both, open, and never sees who else has them');
  ok((await call('assign.list_for_class', { tenantId, classId: cls.id }, 'c')).value.data.assignments.length === 1, 'the class list shows c what is theirs');

  // 4 · a variant and an extension, only for a learner it goes to
  ok(why(await call('assign.set_variant_for', { tenantId, assignmentId: two.id, learnerId: 'c', extraDays: 1 }, 't')) === 'not_addressed', 'no variant for a learner it does not go to');
  ok(why(await call('assign.set_variant_for', { tenantId, assignmentId: two.id, learnerId: 'zz', extraDays: 1 }, 't')) === 'not_in_class', 'nor for someone outside the class');
  ok(why(await call('assign.set_variant_for', { tenantId, assignmentId: two.id, learnerId: 'a', extraDays: 1 }, 'a')) === 'not_allowed', 'a learner sets none');
  const va = await call('assign.set_variant_for', { tenantId, assignmentId: two.id, learnerId: 'a', items: ['q1e', 'q2e'], extraDays: 2 }, 't');
  ok(code(va) === 'ok' && va.value.data.dueAt === iso(now + 6 * DAY) && va.value.data.source.items.join() === 'q1e,q2e', 'a gets two extra days and easier items (AssignmentVariantSet)');
  const aTwo = (await dueFor('a')).find(x => x.id === two.id);
  ok(aTwo.dueAt === iso(now + 6 * DAY) && aTwo.classDueAt === due && aTwo.adjusted === true && aTwo.source.items.join() === 'q1e,q2e', 'a sees their own due time and items');
  ok((await dueFor('b')).find(x => x.id === two.id).source.items.join() === 'q1,q2,q3', 'b sees the class’s');
  ok(why(await call('assign.grant_extension', { tenantId, assignmentId: two.id, learnerId: 'a', dueAt: iso(now + 5 * DAY) }, 't')) === 'not_later', 'an extension earlier than a’s due time is refused');
  const xa = await call('assign.grant_extension', { tenantId, assignmentId: two.id, learnerId: 'a', dueAt: iso(now + 8 * DAY) }, 't');
  ok(code(xa) === 'ok' && xa.value.data.dueAt === iso(now + 8 * DAY), 'a later one is granted (ExtensionGranted)');
  const who2 = (await call('assign.list_assignees', { tenantId, assignmentId: two.id }, 't')).value.data.assignees;
  ok(who2.length === 2 && who2[0].learnerId === 'a' && who2[0].variant && who2[0].extendedTo === iso(now + 8 * DAY) && who2[1].learnerId === 'b' && !who2[1].variant, 'the teacher sees who has it, each with their own due time');
  ok(why(await call('assign.list_assignees', { tenantId, assignmentId: two.id }, 'a')) === 'not_allowed', 'a learner does not');
  const pv = (await call('assign.preview', { tenantId, assignmentId: two.id, learnerId: 'a' }, 't')).value.data;
  ok(pv.dueAt === iso(now + 8 * DAY) && pv.source.items.join() === 'q1e,q2e', 'the preview shows it as a will see it');
  ok(why(await call('assign.preview', { tenantId, assignmentId: two.id }, 'b')) === 'not_allowed', 'a learner previews nothing');

  // 5 · the late policy
  ok(code(await call('assign.set_late_policy', { tenantId, assignmentId: whole.id, policy: { kind: 'penalty', perDay: 0, max: 10 } }, 't')) === 'input.invalid', 'a penalty of 0 a day is refused');
  now += 5 * DAY; // Saturday: past the class’s due time
  ok((await dueFor('c')).find(x => x.id === whole.id).phase === 'late', 'past due, late work accepted: late');
  const closed = await call('assign.set_late_policy', { tenantId, assignmentId: whole.id, policy: { kind: 'closed' } }, 't');
  ok(code(closed) === 'ok' && closed.value.receipt.events.length === 1, 'the teacher closes it to late work (LatePolicySet)');
  ok(!(await dueFor('c')).some(x => x.id === whole.id) && (await dueFor('c', { includeClosed: true })).find(x => x.id === whole.id).phase === 'closed', 'closed: gone from what is due, there when asked');
  ok((await dueFor('a')).find(x => x.id === two.id).phase === 'open', 'a’s extension keeps the catch-up open for them');
  ok((await dueFor('b')).find(x => x.id === two.id).phase === 'late', 'b is late on it');

  // 6 · someone else’s list
  ok((await dueFor('t', { learnerId: 'a' })).length >= 1, 'the teacher reads what a has to do');
  ok(why(await call('assign.get_due_for', { tenantId, learnerId: 'a' }, 'b')) === 'not_allowed', 'a learner does not read another’s');
  ok((await dueFor('u', { learnerId: 'a', includeClosed: true })).length === 0, 'a teacher of another class sees none of a’s here');
  ok(code(await call('assign.list_for_class', { tenantId, classId: other.id }, 'a')) === 'state.not_found', 'another class’s list is not there for a');

  // 7 · erasure: a’s variants and extensions go; the catch-up names them no more
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_a00001', tenantId, subjectId: 'a', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  ok(why(await call('assign.create_from_bank', { ...base, dueAt: iso(now + DAY), items: ['q1'] }, 't')) === 'ok', 'others still work while a’s erasure is open');
  const step = await store.transact('o', tx => tx.retention.eraseStep('er_a00001', 'enrolment', now));
  ok(step.erased.assignment_variants === 1 && step.erased.assignment_extensions === 1 && step.anonymised.assignments_learners === 1, `the erasure takes a’s variant and extension and their name on the list (${JSON.stringify(step.erased)})`);
  const after = (await call('assign.list_for_class', { tenantId, classId: cls.id }, 't')).value.data.assignments.find(x => x.id === two.id);
  ok(after.learners.includes('b') && !after.learners.includes('a') && after.learners.length === 2, 'the list keeps its size, with the erased id in a’s place');

  const types = new Set(outbox.rows().map(r => r.event.type));
  ok(['AssignmentCreated', 'AssignmentPublished', 'AssignmentVariantSet', 'ExtensionGranted', 'LatePolicySet'].every(t => types.has(`noema.assign.${t}.v1`)), 'the outbox has the events');
  console.log(`assignments: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
