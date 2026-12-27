#!/usr/bin/env node
// Gate of plan S1-ASG (docs/adr/086): the homework load across a learner's classes, and the short oral check of
// authenticity, over the operation bus, in memory. The school sets limits per year group (minutes a day and a week, tests
// a day and a week); a unit below only lowers them, never raises them (the domain and the data refuse it alike). A piece of
// work is weighed across every class of each learner it goes to, by its estimated time and their own due day; over a limit
// it is not refused: the teacher sees the warning (assign.check_workload), publishes only by acknowledging it, and that is
// recorded with its event. The load reads per class, per learner and per year group (a heat map, counts only). An oral
// check: no proctoring, camera, voice or AI verdict — the teacher flags handed-in work, schedules a short talk (the learner
// sees when and where only), and records notes and their own judgement with its reason after it; nothing reaches the family.
// The tenant's switches `workload` and `oral_checks`. Every command emits its event and is audited; every refusal has its
// words in five languages.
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
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleSubmissionOperations } = await src('features/assignments/application/submissions.ts');
  const { handleWorkloadOperations } = await src('features/assignments/application/workload.ts');
  const { handleOralCheckOperations } = await src('features/assignments/application/oral-checks.ts');
  const { handleOrgSettingsOperations } = await src('features/org/application/settings.ts');
  const { COUNTRY_ZONES } = await src('contracts/org.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { WORKLOAD_RULES, WORKLOAD_LIMITS, LOAD_MEASURES, ORAL_CHECK_STATES, ORAL_OUTCOMES } = await src('contracts/workload.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');

  // Thursday 7 January 2027, 10:00 UTC (12:00 in Athens)
  const H = 3_600_000;
  const DAY = 24 * H;
  let now = Date.UTC(2027, 0, 7, 10);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => require('crypto').randomBytes(k);
  const registry = defaultRegistry();
  const bus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleMemberOperations(bus, deps);
  handleUnitRoleOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleNotifyOperations(bus, { ...deps, vapidPublicKey: null });
  handleAssignmentOperations(bus, deps);
  handleSubmissionOperations(bus, { ...deps, files: memoryFiles() });
  handleWorkloadOperations(bus, deps);
  handleOralCheckOperations(bus, deps);
  handleOrgSettingsOperations(bus, deps);

  const who = id => ({ principal: { id, kind: 'person', scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);
  const commands = new Set(registry.list().filter(d => d.kind === 'command').map(d => d.name));
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await call(op, input, asker);
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const data = r => (r.ok ? r.value.data : null);
  const iso = t => new Date(t).toISOString();
  const arb = (comp, loc) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];
  const refusals = new Set();
  const refused = (r, rule, what) => {
    if (!r.ok && r.error.params?.rule) refusals.add(r.error.params.rule);
    ok(why(r) === rule, `${what} (got ${why(r)})`);
  };

  /* a school: o owns it; t teaches maths 2A, u teaches physics 2P; l and m learn in both, k only in maths; s heads 2A
     (may manage its unit), h heads year 2 (may see its learners); g is l's guardian */
  const tenantId = 'tn_lyceum3';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      { id: tenantId, kind: 'school', name: 'Lyceum', country: 'GR', status: 'active', enabled: true, maxMembers: 3000, structure: 'units', createdBy: 'o', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['s', 'teacher'],
    ['h', 'teacher'],
    ['g', 'guardian'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2a = data(await call('class.create_space', { tenantId, title: '2A maths' }, 't')).id;
  const c2p = data(await call('class.create_space', { tenantId, title: '2P physics' }, 'u'));
  const cp = c2p.id;
  const invA = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c2a }, 't'));
  const invP = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cp }, 'u'));
  for (const p of ['l', 'm', 'k']) await call('enrol.accept_invitation', { code: invA.code }, p);
  for (const p of ['l', 'm']) await call('enrol.accept_invitation', { code: invP.code }, p);
  ok(code(await call('iam.add_relation', { tenantId, kind: 'guardian_of', from: 'g', to: 'l' }, 'o')) === 'ok', 'g is the guardian of l');
  const mk = async (parentId, kind, name, extra = {}) => data(await call('org.create_unit', { tenantId, ...(parentId ? { parentId } : {}), kind, name, ...extra }, 'o'));
  const root = await mk(null, 'school', 'Lyceum');
  const year2 = await mk(root.id, 'section', 'Year 2');
  const unitA = await mk(year2.id, 'class', '2A', { classId: c2a });
  const unitP = await mk(year2.id, 'class', '2P', { classId: cp });
  ok(Boolean(root && year2 && unitA && unitP), 'the tree: the school, year 2, its two classes');
  const headOfClass = data(await call('iam.define_role', { tenantId, name: 'Class head', actions: ['unit.manage'] }, 'o'));
  const headOfYear = data(await call('iam.define_role', { tenantId, name: 'Year head', actions: ['learner.view'] }, 'o'));
  ok(code(await call('iam.assign_role', { tenantId, unitId: unitA.id, personId: 's', role: headOfClass.id }, 'o')) === 'ok', 's heads 2A');
  ok(code(await call('iam.assign_role', { tenantId, unitId: year2.id, personId: 'h', role: headOfYear.id }, 'o')) === 'ok', 'h heads year 2');

  /* 1 · limits: the school's per year group; a unit only lowers them */
  const setL = (unitId, scope, limits, p) => run('assign.set_load_limits', { tenantId, unitId, scope, ...limits }, p);
  ok(code(await setL(year2.id, 'school', { minutesPerDay: 60, testsPerWeek: 1 }, 't')) === 'auth.forbidden', 'a teacher sets no limit');
  ok(code(await setL(year2.id, 'school', { minutesPerDay: 60, testsPerWeek: 1 }, 'o')) === 'ok', 'a manager sets year 2’s: 60 minutes a day, one test a week (LoadLimitsSet)');
  ok(code(await setL(unitA.id, 'school', { minutesPerDay: 40 }, 's')) === 'auth.forbidden', 'the head of 2A sets none of the school’s defaults');
  refused(await setL(unitA.id, 'unit', { minutesPerDay: 90 }, 's'), 'limit_raises', 'nor raises year 2’s for 2A');
  refused(await setL(unitA.id, 'unit', { minutesPerDay: 90 }, 'o'), 'limit_raises', 'not even a manager raises it below');
  ok(code(await setL(unitP.id, 'unit', { minutesPerDay: 50 }, 's')) === 'auth.forbidden', 'the head of 2A sets nothing for 2P');
  ok(code(await setL(unitA.id, 'unit', { minutesPerDay: 50 }, 's')) === 'ok', 'the head of 2A lowers it to 50 minutes a day');
  refused(await setL(unitA.id, 'unit', {}, 's'), 'limit_empty', 'limits with no value are cleared, not saved');
  ok(code(await setL(unitA.id, 'unit', { minutesPerDay: 2000 }, 's')) === 'input.invalid', 'a value out of range is refused by the schema');
  const got = data(await call('assign.get_load_limits', { tenantId, unitId: unitA.id }, 'l'));
  ok(got?.effective.minutesPerDay === 50 && got.effective.testsPerWeek === 1 && got.from.minutesPerDay.unitId === unitA.id && got.from.testsPerWeek.unitId === year2.id,
     'what holds in 2A: its own 50 minutes, year 2’s one test a week (any member reads it)');
  ok(code(await run('assign.clear_load_limits', { tenantId, unitId: unitA.id, scope: 'unit' }, 's')) === 'ok', 'the head of 2A clears its own (LoadLimitsCleared)');
  ok(data(await call('assign.get_load_limits', { tenantId, unitId: unitA.id }, 't'))?.effective.minutesPerDay === 60, '… and year 2’s 60 holds again');
  await setL(unitA.id, 'unit', { minutesPerDay: 50 }, 's');

  /* 2 · weighing work across classes; the warning; publishing over a limit only acknowledged */
  const monday = Date.UTC(2027, 0, 11, 15);
  const create = (p, classId, title, dueAt, extra) =>
    run('assign.create_from_bank', { tenantId, classId, title, dueAt: iso(dueAt), items: ['q1'], ...extra }, p).then(data);
  const phys = await create('u', cp, 'Optics', monday, { estimatedMinutes: 40 });
  ok(phys?.estimatedMinutes === 40 && phys.workKind === 'homework', 'physics homework due Monday, estimated at 40 minutes');
  ok(code(await run('assign.publish', { tenantId, assignmentId: phys.id }, 'u')) === 'ok', 'it is under every limit: published as ever');
  const maths = await create('t', c2a, 'Fractions', monday, {});
  ok(maths?.estimatedMinutes === undefined || maths?.estimatedMinutes === null, 'maths homework due the same Monday, not estimated yet');
  ok(code(await run('assign.set_estimate', { tenantId, assignmentId: maths.id, estimatedMinutes: 20, workKind: 'homework' }, 'u')) !== 'ok', 'another class’s teacher estimates nothing here');
  ok(code(await run('assign.set_estimate', { tenantId, assignmentId: maths.id, estimatedMinutes: 20, workKind: 'homework' }, 't')) === 'ok', 'its teacher estimates it at 20 minutes (AssignmentEstimateSet)');
  const check = data(await call('assign.check_workload', { tenantId, assignmentId: maths.id }, 't'));
  ok(check?.overLimit === true && check.learnersOver === 2 && check.days.join() === '2027-01-11' && check.measures.join() === 'minutesPerDay' && check.weighed === 3,
     `the warning: l and m (in both classes) would have 60 minutes on Monday, over 2A’s 50; k is fine (${JSON.stringify(check && { o: check.learnersOver, d: check.days, m: check.measures })})`);
  ok(check?.conflicts.every(c => ['l', 'm'].includes(c.learnerId) && c.value === 60 && c.limit === 50), '… each conflict per learner and day, with the value and the limit');
  ok(code(await call('assign.check_workload', { tenantId, assignmentId: maths.id }, 'l')) !== 'ok', 'a learner weighs no work before it is published');
  const plain = await run('assign.publish', { tenantId, assignmentId: maths.id }, 't');
  refused(plain, 'over_load_limit', 'publishing it is not refused outright: it asks for the acknowledgement');
  ok(plain.error?.params?.learners === 2 && plain.error?.params?.days === 1, '… and says how many learners on how many days');
  const acked = await run('assign.publish', { tenantId, assignmentId: maths.id, acknowledgeOverLimit: true }, 't');
  ok(code(acked) === 'ok' && data(acked).status === 'published' && data(acked).overLimit?.learners === 2, 'acknowledged, it is published, the summary in its answer');
  ok((await all()).some(e => e.type === 'noema.assign.AssignmentPublishedOverLimit.v1' && e.data.assignmentId === maths.id), '… and recorded with its event (AssignmentPublishedOverLimit)');
  // tests: one a week in year 2
  const quiz = await create('u', cp, 'Lenses quiz', Date.UTC(2027, 0, 12, 9), { estimatedMinutes: 30, workKind: 'test' });
  ok(code(await run('assign.publish', { tenantId, assignmentId: quiz.id }, 'u')) === 'ok', 'a physics test on Tuesday: the week’s one');
  const test2 = await create('t', c2a, 'Fractions test', Date.UTC(2027, 0, 13, 9), { estimatedMinutes: 30, workKind: 'test' });
  const c2 = data(await call('assign.check_workload', { tenantId, assignmentId: test2.id }, 't'));
  ok(c2?.measures.join() === 'testsPerWeek' && c2.learnersOver === 2, 'a maths test on Wednesday is the second of the week for l and m');
  ok(code(await run('assign.publish', { tenantId, assignmentId: test2.id, acknowledgeOverLimit: true }, 't')) === 'ok', '… published, acknowledged');
  const light = await create('t', c2a, 'Warm-up', Date.UTC(2027, 0, 14, 9), { estimatedMinutes: 10 });
  const lightCheck = data(await call('assign.check_workload', { tenantId, assignmentId: light.id }, 't'));
  ok(lightCheck?.overLimit === false && lightCheck.conflicts.length === 0, 'ten minutes on Thursday: nothing over, nothing to acknowledge');
  // a learner excused from a piece of work does not carry it
  await run('assign.publish', { tenantId, assignmentId: light.id }, 't');

  /* 3 · the views: per class, per learner, per year group */
  const span = { from: '2027-01-11', days: 7 };
  const cls = data(await call('assign.get_class_load', { tenantId, classId: c2a, ...span }, 't'));
  const rowL = cls?.learners.find(x => x.learnerId === 'l');
  const mon = rowL?.days.find(d => d.day === '2027-01-11');
  ok(cls?.learners.length === 3 && mon?.minutes === 60 && mon.over.includes('minutesPerDay'), 'the class calendar: l has 60 minutes on Monday, over a limit');
  const foreign = mon?.items.find(i => i.classId === cp);
  ok(foreign && foreign.title === undefined && foreign.assignmentId === undefined && foreign.minutes === 40, '… physics shows by its class, minutes and kind, no title (t does not teach it)');
  ok(rowL?.weeks[0]?.tests === 2 && rowL.weeks[0].over.includes('testsPerWeek'), '… and the week: two tests, over the one allowed');
  ok(code(await call('assign.get_class_load', { tenantId, classId: c2a, ...span }, 'u')) !== 'ok', 'a teacher of another class reads no class calendar of 2A');
  ok(data(await call('assign.get_class_load', { tenantId, classId: c2a, ...span }, 'h'))?.learners.length === 3, 'the head of year 2 does (learner.view there)');
  const mine = data(await call('assign.get_learner_load', { tenantId, ...span }, 'l'));
  ok(mine?.learnerId === 'l' && mine.days.find(d => d.day === '2027-01-11')?.items.length === 2, 'a learner reads their own week across their classes');
  ok(code(await call('assign.get_learner_load', { tenantId, learnerId: 'm', ...span }, 'l')) !== 'ok', '… not a classmate’s');
  ok(code(await call('assign.get_learner_load', { tenantId, learnerId: 'l', ...span }, 'g')) !== 'ok', 'a guardian reads no load view (nothing goes to the family)');
  ok(code(await call('assign.get_learner_load', { tenantId, learnerId: 'k', ...span }, 'u')) !== 'ok', 'u, who does not teach k, reads nothing of k');
  ok(data(await call('assign.get_learner_load', { tenantId, learnerId: 'k', ...span }, 't'))?.learnerId === 'k', 't, who teaches k, does');
  ok(code(await call('assign.get_class_load', { tenantId, classId: c2a, from: '2027-01-11', days: WORKLOAD_LIMITS.maxDays + 1 }, 't')) === 'input.invalid', `no span over ${WORKLOAD_LIMITS.maxDays} days`);
  const heatR = await call('assign.get_unit_load', { tenantId, unitId: year2.id, ...span }, 'h');
  const heat = data(heatR);
  const heatA = heat?.classes.find(c => c.classId === c2a);
  ok(heatA?.days.find(d => d.day === '2027-01-11')?.learnersOver === 2 && heatA.learners === 3, 'the year group’s heat map: two learners of 2A over on Monday');
  ok(!JSON.stringify(heat).includes('"l"') && !JSON.stringify(heat).includes('Fractions'), '… counts only: nobody named, no titles');
  ok(heat?.overrides.length === 2 && heat.overrides.every(o => o.classId === c2a), '… and the work published over a limit there');
  ok(code(await call('assign.get_unit_load', { tenantId, unitId: year2.id, ...span }, 't')) === 'auth.forbidden', 'a teacher with no role in year 2 reads no heat map');

  /* 4 · the oral check: flag, schedule, talk, record */
  const ref = { tenantId, assignmentId: maths.id };
  const sub = await call('assign.submit', { ...ref, clientKey: 'key-l-0000001', text: 'a/b + c/d = (ad + bc)/bd' }, 'l');
  ok(code(sub) === 'ok', 'l hands in the maths homework');
  const sid = data(sub).id;
  const ask = (p, extra = {}) => run('assign.request_oral_check', { tenantId, submissionId: sid, reason: 'Much beyond what we did in class; ask how it was found.', ...extra }, p);
  ok(code(await ask('u')) !== 'ok', 'a teacher of another class asks for no talk');
  ok(code(await ask('l')) !== 'ok', 'nor the learner');
  ok(code(await ask('t', { reason: '' })) === 'input.invalid', 'a reason is required');
  const asked = await ask('t');
  ok(code(asked) === 'ok' && data(asked).state === 'flagged', 'the teacher flags it for a short talk (OralCheckRequested)');
  const oc = data(asked).id;
  refused(await ask('o'), 'oral_check_open', 'one open talk per piece of work');
  ok((data(await call('assign.list_oral_checks', { tenantId }, 'l'))?.oralChecks ?? []).length === 0, 'while it is only flagged the learner sees nothing');
  ok(data(await call('assign.list_oral_checks', { tenantId, classId: c2a }, 't'))?.oralChecks.map(x => x.id).join() === oc, 'the teacher’s list of open talks has it, with its state');
  refused(await run('assign.schedule_oral_check', { tenantId, oralCheckId: oc, at: iso(now - H), minutes: 10, place: 'Room 12' }, 't'), 'talk_in_past', 'not in the past');
  ok(code(await run('assign.schedule_oral_check', { tenantId, oralCheckId: oc, at: iso(now + DAY), minutes: 3, place: 'Room 12' }, 't')) === 'input.invalid', `a talk lasts ${WORKLOAD_LIMITS.minTalk} to ${WORKLOAD_LIMITS.maxTalk} minutes`);
  refused(await run('assign.record_oral_check', { tenantId, oralCheckId: oc, notes: 'x', outcome: 'explained', outcomeReason: 'y' }, 't'), 'oral_check_state', 'no notes before it is scheduled');
  const sch = await run('assign.schedule_oral_check', { tenantId, oralCheckId: oc, at: iso(now + DAY), minutes: 10, place: 'Room 12' }, 't');
  ok(code(sch) === 'ok' && data(sch).state === 'scheduled' && data(sch).revision === 2, 'scheduled for tomorrow, ten minutes, room 12 (OralCheckScheduled)');
  ok(code(await run('assign.cancel_oral_check', { tenantId, oralCheckId: oc, expectedRevision: 1 }, 't')) === 'state.stale_revision', 'a change at an old revision is refused');
  const seen = data(await call('assign.list_oral_checks', { tenantId }, 'l'))?.oralChecks ?? [];
  ok(seen.length === 1 && seen[0].place === 'Room 12' && seen[0].minutes === 10 && seen[0].reason === undefined && seen[0].notes === undefined && seen[0].submissionId === undefined,
     'now the learner sees when and where — never why it was asked');
  ok((data(await call('assign.list_oral_checks', { tenantId }, 'g'))?.oralChecks ?? []).length === 0, 'the guardian sees nothing of it');
  refused(await run('assign.record_oral_check', { tenantId, oralCheckId: oc, notes: 'x', outcome: 'explained', outcomeReason: 'y' }, 't'), 'talk_in_past', 'notes come after the talk, not before');
  const hist = data(await call('assign.get_writing_history', { tenantId, submissionId: sid }, 't'));
  ok(hist?.events.some(e => e.kind === 'handed_in') && !JSON.stringify(hist).includes('ad + bc'), 'before the talk, the teacher reads how the work came together: facts, not the text, and no verdict');
  ok(code(await call('assign.get_writing_history', { tenantId, submissionId: sid }, 'u')) !== 'ok', 'another class’s teacher does not');
  now += DAY + H;
  ok(code(await run('assign.record_oral_check', { tenantId, oralCheckId: oc, notes: 'Explained each step.', outcome: 'explained', outcomeReason: '' }, 't')) === 'input.invalid', 'a judgement needs its reason');
  const rec = await run('assign.record_oral_check', { tenantId, oralCheckId: oc, notes: 'Explained each step and found the common denominator again.', outcome: 'explained', outcomeReason: 'Knew the method well.' }, 't');
  ok(code(rec) === 'ok' && data(rec).state === 'done' && data(rec).outcome === 'explained', 'after the talk: the notes and the teacher’s judgement with its reason (OralCheckRecorded)');
  refused(await run('assign.cancel_oral_check', { tenantId, oralCheckId: oc }, 't'), 'oral_check_state', 'a done talk is not called off');
  const again = await ask('t', { reason: 'One more question.' });
  ok(code(again) === 'ok', 'a new talk about the same work may open once the last is closed');
  ok(code(await run('assign.cancel_oral_check', { tenantId, oralCheckId: data(again).id }, 't')) === 'ok', '… and is called off (OralCheckCancelled)');
  const otherWork = await create('t', c2a, 'Decimals', Date.UTC(2027, 0, 20, 9), { estimatedMinutes: 10 });
  await run('assign.publish', { tenantId, assignmentId: otherWork.id }, 't');
  const started = await call('assign.start_submission', { tenantId, assignmentId: otherWork.id }, 'k');
  refused(await run('assign.request_oral_check', { tenantId, submissionId: data(started)?.id, reason: 'x' }, 't'), 'not_handed_in', 'only handed-in work is talked about');
  const inboxG = data(await call('comm.get_notifications', {}, 'g'))?.notifications ?? [];
  ok(!inboxG.length, 'nothing went to the family');

  /* 5 · the switches */
  ok(code(await run('org.set_feature', { tenantId, feature: 'workload', enabled: false }, 'o')) === 'ok', 'the owner switches the homework load off');
  ok(why(await call('assign.get_class_load', { tenantId, classId: c2a, ...span }, 't')) === 'switched_off', 'off: no load views');
  const heavy = await create('t', c2a, 'Long essay', monday, { estimatedMinutes: 120 });
  ok(code(await run('assign.publish', { tenantId, assignmentId: heavy.id }, 't')) === 'ok', 'off: work is published with no weighing');
  await run('org.set_feature', { tenantId, feature: 'workload', enabled: true }, 'o');
  ok(code(await run('org.set_feature', { tenantId, feature: 'oral_checks', enabled: false }, 'o')) === 'ok', 'the owner switches oral checks off');
  ok(why(await ask('t', { reason: 'z' })) === 'switched_off' && why(await call('assign.list_oral_checks', { tenantId }, 't')) === 'switched_off', 'off: none asked for, none listed');
  await run('org.set_feature', { tenantId, feature: 'oral_checks', enabled: true }, 'o');
  ok((data(await call('assign.list_oral_checks', { tenantId, open: false }, 't'))?.oralChecks ?? []).length === 2, 'on again, every talk is there');
  for (const f of ['workload', 'oral_checks']) {
    const ops = FEATURE_OPERATIONS?.[f] ?? [];
    ok(ops.length > 0 && ops.every(op => registry.list().some(d => d.name === op)), `every operation behind the switch ${f} is in the registry`);
  }

  /* 5b · the tenant's calendar (S2-21): extra days keep the time of day; a week starts on the tenant's first day */
  const spring = await create('t', c2a, 'Before the clocks change', Date.UTC(2027, 2, 26, 16), { estimatedMinutes: 15 });
  await run('assign.publish', { tenantId, assignmentId: spring.id }, 't');
  ok(code(await run('assign.set_variant_for', { tenantId, assignmentId: spring.id, learnerId: 'l', extraDays: 3 }, 't')) === 'ok', 'l gets three extra days on work due Friday 26 March at 18:00');
  const dueL = (data(await call('assign.get_due_for', { tenantId }, 'l'))?.assignments ?? []).find(a => a.id === spring.id);
  ok(dueL?.dueAt === iso(Date.UTC(2027, 2, 29, 15)), `… due Monday 29 March at 18:00 in Athens, after the clocks went forward (${dueL?.dueAt})`);
  const assignees = data(await call('assign.list_assignees', { tenantId, assignmentId: spring.id }, 't'))?.assignees ?? [];
  ok(assignees.find(a => a.learnerId === 'l')?.dueAt === iso(Date.UTC(2027, 2, 29, 15)), '… and so in the teacher’s list of who it went to');
  const lateMarch = data(await call('assign.get_learner_load', { tenantId, from: '2027-03-29', days: 1 }, 'l'));
  ok(lateMarch?.days[0]?.day === '2027-03-29' && lateMarch.days[0].minutes === 15, '… and in their load on that Monday');
  const weeksOf = async () => (data(await call('assign.get_learner_load', { tenantId, ...span }, 'l'))?.weeks ?? []).map(w => w.week).join();
  ok((await weeksOf()) === '2027-01-11', 'a Monday-first tenant: the span’s week starts on Monday the 11th');
  const settingsNow = data(await call('org.get_settings', { tenantId }, 'o'));
  const sunday = await run('org.update_settings', { tenantId, revision: settingsNow?.revision ?? 0, weekStart: 7 }, 'o');
  ok(code(sunday) === 'ok', 'the owner starts the week on Sunday');
  ok((await weeksOf()) === '2027-01-10,2027-01-17', `then the load’s weeks start on Sundays, the 10th and the 17th (${await weeksOf()})`);
  const sqlZones = Object.fromEntries(
    [...fs.readFileSync(path.join(ROOT, 'cloud/sql/institutions/013_assignments.sql'), 'utf8').matchAll(/when '([A-Z]{2})' then '([^']+)'/g)].map(m => [m[1], m[2]]),
  );
  ok(JSON.stringify(sqlZones) === JSON.stringify(COUNTRY_ZONES), 'the database’s country zones (inst.tenant_zone) are the API’s');

  /* 6 · events, audit, words */
  const ops = ['assign.set_load_limits', 'assign.clear_load_limits', 'assign.set_estimate', 'assign.request_oral_check', 'assign.schedule_oral_check', 'assign.record_oral_check', 'assign.cancel_oral_check'];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = [...ops, 'assign.publish'].flatMap(op => catalog.filter(e => e.from.includes(op) && /Limit|Estimate|OralCheck/.test(e.type)).map(e => e.type));
  ok(named.length >= 8 && named.every(t => types.has(`noema.assign.${t}.v1`) || types.has(t)), 'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(`noema.assign.${t}.v1`) && !types.has(t)).join(', '));
  const leaky = (await all()).filter(e => /OralCheck|Limit|Estimate/.test(e.type) && /Room 12|denominator|Much beyond|Knew the method/i.test(JSON.stringify(e.data)));
  ok(!leaky.length, 'the events carry ids, never what was written');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change is audited: ' + ops.filter(op => !audit.some(r => r.action === op && r.outcome === 'ok')).join(', '));
  ok(audit.some(r => r.action === 'assign.publish' && r.outcome === 'ok' && r.reasons.includes('over_load_limit')), 'publishing over a limit is audited as such');
  ok(audit.some(r => r.action === 'assign.set_load_limits' && r.outcome === 'denied' && r.reasons.includes('limit_raises')), 'a refused raise is audited with its rule');
  for (const loc of LOCS) {
    const cat = arb('inst-assign', loc);
    const absent = [
      ...WORKLOAD_RULES.map(r => `inst.assign.load.problem.${r}`),
      ...LOAD_MEASURES.map(m => `inst.assign.load.measure.${m}`),
      ...ORAL_CHECK_STATES.map(s => `inst.assign.oral.state.${s}`),
      ...ORAL_OUTCOMES.map(o => `inst.assign.oral.outcome.${o}`),
    ].filter(k => typeof cat[k] !== 'string');
    ok(!absent.length, `${loc}: every rule, measure, state and outcome has its words (${absent.join(', ')})`);
    const msg = new IMF(cat['inst.assign.load.problem.over_load_limit'], loc).format({ learners: 2 });
    ok(/2/.test(msg), `${loc}: a refusal's message is filled in (${msg})`);
    ok(!/\bclass\b/i.test(cat['inst.assign.load.otherWork']) || loc !== 'en', `${loc}: the class is the tenant's own word ({classWord})`);
  }
  ok([...refusals].length >= 7, `the refusals met here (${[...refusals].sort().join(', ')})`);

  console.log(`homework_load: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
