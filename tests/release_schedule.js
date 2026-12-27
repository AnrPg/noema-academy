#!/usr/bin/env node
// Gate of plan D1-SYL (docs/adr/080): a class's schedule over the operation bus, in memory. "Content appears exactly at
// the tenant's time": a Roadmap attached to a class becomes its syllabus with a day for each step (by hand, or spread over
// its lessons, skipping holidays); a Roadmap or a step opens to the learners at a day and a wall-clock time of the
// tenant's time zone (LocalDay semantics: the tenant's day, not UTC's), exactly from that instant on, DST-safe (a skipped
// time opens when the clock jumps over it, a repeated one the first time), and two tenants in two zones open the same
// wall-clock time at their own instants. The timetable: weekly slots with a teacher and a room give lessons on the school
// days of the class's calendar only (S1-HIER: holidays skipped), at the same wall-clock time across a change of DST; a
// lesson reserves its room (no double booking), a teacher is never in two lessons at once; each person's week, a class's,
// a teacher's, a room's; an iCalendar export. The tenant's switch `schedule`. Every command emits its event and is
// audited; every refusal rule has its words in five languages.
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
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleScheduleOperations, meetingsOfPerson } = await src('features/planning/application/schedule.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { SCHEDULE_RULES } = await src('contracts/schedule.ts');

  let now = Date.UTC(2027, 0, 4, 9);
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
  handleMemberOperations(bus, deps);
  handleUnitRoleOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleScheduleOperations(bus, deps);

  const who = (id, kind = 'teacher') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const commands = new Set(defaultRegistry().list().filter(d => d.kind === 'command').map(d => d.name));
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await bus.call(op, input, who(asker));
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const data = r => (r.ok ? r.value.data : (console.log('   ↳', r.error.code, JSON.stringify(r.error.params ?? {})), {}));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);
  const UTC = (m, d, h, mi = 0) => Date.UTC(2027, m - 1, d, h, mi);

  /* a school in Athens (structure: units): o owns it; t teaches 2B maths, u teaches Greek A; l learns in 2B, m in Greek A */
  const tenantId = 'tn_lyceum1';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      { id: tenantId, kind: 'school', name: 'Lyceum', country: 'GR', status: 'active', enabled: true, maxMembers: 3000, structure: 'units', createdBy: 'o', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['s', 'staff'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2b = data(await run('class.create_space', { tenantId, title: '2B maths' }, 't')).id;
  const cgr = data(await run('class.create_space', { tenantId, title: 'Greek A' }, 'u')).id;
  for (const [cls, teacher, learner] of [
    [c2b, 't', 'l'],
    [cgr, 'u', 'm'],
  ]) {
    const inv = data(await run('enrol.create_invitation', { tenantId, role: 'learner', classId: cls }, teacher));
    await run('enrol.accept_invitation', { code: inv.code }, learner);
  }
  // the school's tree and calendar (S1-HIER): a term from 11 January to 15 June, 25 March and Easter Monday off
  const root = data(await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum of Athens' }, 'o')).id;
  await run('org.create_unit', { tenantId, parentId: root, kind: 'class', name: '2B', classId: c2b }, 'o');
  await run('org.create_unit', { tenantId, parentId: root, kind: 'class', name: 'Greek A', classId: cgr }, 'o');
  await run(
    'org.define_calendar',
    {
      tenantId,
      unitId: root,
      revision: 0,
      periods: [
        { kind: 'term', name: 'Spring term', startsOn: '2027-01-11', endsOn: '2027-06-15' },
        { kind: 'holiday', name: 'Independence Day', startsOn: '2027-03-25', endsOn: '2027-03-25' },
        { kind: 'holiday', name: 'Easter', startsOn: '2027-04-30', endsOn: '2027-05-10' },
      ],
    },
    'o',
  );
  const room = data(await run('org.add_resource', { tenantId, kind: 'room', name: 'Room 12', capacity: 30 }, 'o')).id;

  /* 1 · the syllabus: a Roadmap of the class, its steps in order */
  const steps = [
    { id: 'fractions', title: 'Fractions' },
    { id: 'decimals', title: 'Decimals' },
    { id: 'percent', title: 'Percentages' },
    { id: 'ratio', title: 'Ratio' },
  ];
  ok(why(await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 0, steps }, 't')) === 'not_attached', 'only a Roadmap attached to the class (class.attach_roadmap) becomes its syllabus');
  await run('class.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', title: 'Maths of 2B' }, 't');
  ok(code(await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 0, steps }, 'l')) === 'auth.forbidden', 'a learner plans nothing');
  ok(code(await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 0, steps }, 'u')) === 'state.not_found', 'a teacher of another class does not see this one');
  ok(why(await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 0, steps: [...steps, steps[0]] }, 't')) === 'steps', 'a step once');
  const att = await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 0, steps }, 't');
  ok(code(att) === 'ok' && data(att).revision === 1 && data(att).steps.map(s => s.position).join() === '1,2,3,4' && data(att).open, 'the teacher makes it the syllabus (PlanRoadmapAttached); nothing held back yet');
  ok(code(await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 0, steps }, 't')) === 'state.stale_revision', 'by revision');

  /* 2 · the timetable: lessons on school days only, rooms reserved, no clash */
  const tt = await run(
    'class.set_timetable',
    {
      tenantId,
      classId: c2b,
      revision: 0,
      from: '2027-01-11',
      until: '2027-04-08',
      slots: [
        { weekday: 1, starts: '08:15', ends: '09:00', resourceId: room },
        { weekday: 4, starts: '10:10', ends: '10:55', resourceId: room },
      ],
    },
    't',
  );
  const ttd = data(tt);
  // Mondays 11 Jan – 5 Apr: 13; Thursdays 14 Jan – 8 Apr: 13, minus 25 March
  ok(code(tt) === 'ok' && ttd.meetings === 25 && ttd.skippedDays === 1 && ttd.timetable.slots.every(s => s.teacherId === 't'), `the timetable gives 25 lessons, 25 March skipped (TimetableChanged): ${ttd.meetings}, ${ttd.skippedDays}`);
  const week = r => data(r).meetings ?? [];
  const lWeek = week(await run('class.get_timetable', { tenantId, from: '2027-01-11', to: '2027-01-17' }, 'l'));
  ok(lWeek.length === 2 && lWeek[0].starts === '08:15' && lWeek[0].from === new Date(UTC(1, 11, 6, 15)).toISOString() && lWeek[0].room === 'Room 12' && lWeek[0].classTitle === '2B maths', "l's own week: Monday 08:15 Athens (06:15 UTC) in Room 12, and Thursday");
  const march = week(await run('class.get_timetable', { tenantId, classId: c2b, from: '2027-03-22', to: '2027-03-31' }, 't'));
  ok(march.map(m => m.day).join() === '2027-03-22,2027-03-29', `no lesson on the holiday of 25 March: ${march.map(m => m.day).join()}`);
  ok(march[1]?.starts === '08:15' && march[1]?.from === new Date(UTC(3, 29, 5, 15)).toISOString(), 'after the change to summer time the lesson stays at 08:15 in Athens (05:15 UTC)');
  const booked = data(await run('org.list_reservations', { tenantId, resourceIds: [room], from: '2027-01-11T00:00:00Z', to: '2027-02-10T00:00:00Z' }, 's')).reservations ?? [];
  ok(booked.length === 9 && booked.every(r => r.classId === c2b), `each lesson holds Room 12 (a reservation of S1-HIER): ${booked.length}`);
  ok(why(await run('org.reserve_resource', { tenantId, resourceId: room, from: '2027-01-14T08:30:00Z', to: '2027-01-14T09:00:00Z', title: 'Meeting' }, 's')) === 'double_booking', 'nobody else books the room then');
  ok(why(await run('class.set_timetable', { tenantId, classId: cgr, revision: 0, from: '2027-01-11', until: '2027-04-08', slots: [{ weekday: 4, starts: '10:30', ends: '11:15', resourceId: room }] }, 'u')) === 'room_clash', 'Greek A cannot have Room 12 on Thursday at 10:30 (room_clash)');
  ok(why(await run('class.set_timetable', { tenantId, classId: cgr, revision: 0, from: '2027-01-11', until: '2027-04-08', slots: [{ weekday: 6, starts: '10:30', ends: '11:15' }] }, 'u')) === 'not_school_day', 'nor a lesson on Saturday');
  ok(why(await run('class.set_timetable', { tenantId, classId: cgr, revision: 0, from: '2027-01-11', until: '2027-04-08', slots: [{ weekday: 2, starts: '10:30', ends: '11:15', teacherId: 't' }] }, 'u')) === 'teacher_not_staff', 'a teacher of the class teaches its lessons');
  ok(code(await run('class.set_timetable', { tenantId, classId: cgr, revision: 0, from: '2027-01-11', until: '2027-04-08', slots: [{ weekday: 2, starts: '09:00', ends: '09:45' }] }, 'u')) === 'ok', 'Greek A: Tuesdays at nine, taught by u');
  // u co-teaches 2B too: never in two lessons at once
  await run('class.add_coteacher', { tenantId, classId: c2b, personId: 'u' }, 't');
  const clash = await run(
    'class.set_timetable',
    { tenantId, classId: c2b, revision: 1, from: '2027-01-11', until: '2027-04-08', slots: [{ weekday: 2, starts: '09:30', ends: '10:15', teacherId: 'u' }] },
    't',
  );
  ok(why(clash) === 'teacher_clash' && clash.error.params.classId === cgr && clash.error.params.day === '2027-01-12', 'u cannot teach 2B on Tuesday at 09:30: Greek A then (teacher_clash, the first clash named)');
  ok(week(await run('class.get_timetable', { tenantId, classId: c2b, from: '2027-01-11', to: '2027-01-17' }, 't')).length === 2, 'a refused change changes nothing');
  ok(why(await run('class.get_timetable', { tenantId, classId: c2b, teacherId: 't', from: '2027-01-11', to: '2027-01-17' }, 't')) === 'one_view', 'one view at a time');
  ok(why(await run('class.get_timetable', { tenantId, from: '2027-01-01', to: '2027-04-01' }, 't')) === 'range', 'at most 62 days');
  ok(code(await run('class.get_timetable', { tenantId, classId: c2b, from: '2027-01-11', to: '2027-01-17' }, 'm')) === 'state.not_found', "m does not see 2B's timetable");
  ok(code(await run('class.get_timetable', { tenantId, teacherId: 't', from: '2027-01-11', to: '2027-01-17' }, 'l')) === 'auth.forbidden', "a learner does not read a teacher's week");
  ok(week(await run('class.get_timetable', { tenantId, teacherId: 'u', from: '2027-01-11', to: '2027-01-17' }, 's')).length === 1, "the staff read u's week");
  ok(week(await run('class.get_timetable', { tenantId, resourceId: room, from: '2027-01-11', to: '2027-01-17' }, 'm')).length === 2, "anyone reads a room's week");
  const uMine = await store.transact('u', tx => meetingsOfPerson(tx, tenantId, 'u', UTC(1, 11, 0), UTC(1, 18, 0)));
  ok(uMine.length === 3, `a person's lessons for the ICS feed (L4-ICS): u co-teaches 2B and teaches Greek A: ${uMine.length}`);
  const ics = data(await run('class.export_ics', { tenantId, from: '2027-01-11', to: '2027-01-17' }, 'l'));
  ok(ics.count === 2 && ics.ics.split('BEGIN:VEVENT').length === 3 && ics.ics.includes('DTSTART:20270111T061500Z') && ics.ics.includes('LOCATION:Room 12') && ics.ics.endsWith('END:VCALENDAR\r\n'), 'an iCalendar file of the week');

  /* 3 · the syllabus dated: spread over the lessons, holidays skipped */
  const spread = await run('plan.schedule_steps', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 1, spread: { from: '2027-03-22', perLesson: 1 } }, 't');
  ok(code(spread) === 'ok' && data(spread).steps.map(s => s.on).join() === '2027-03-22,2027-03-29,2027-04-01,2027-04-05' && data(spread).left === 0, `one step a lesson, over Mondays and Thursdays, not on 25 March (StepsScheduled): ${data(spread).steps?.map(s => s.on).join()}`);
  ok(why(await run('plan.schedule_steps', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 2, steps: [{ stepId: 'nope', on: null }] }, 't')) === 'step_unknown', 'a step of the syllabus only');
  const byHand = await run('plan.schedule_steps', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 2, steps: [{ stepId: 'ratio', on: '2027-04-08' }] }, 't');
  ok(code(byHand) === 'ok' && data(byHand).steps[3].on === '2027-04-08', 'or by hand');
  // the Roadmap grew: days of the steps it still has stay
  const grown = await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 3, steps: [...steps, { id: 'algebra', title: 'Algebra' }] }, 't');
  ok(code(grown) === 'ok' && data(grown).steps[0].on === '2027-03-22' && data(grown).steps[4].on === undefined, 'the Roadmap grew: the steps keep their days, the new one has none yet');

  /* 4 · the publication schedule: exactly at the tenant's time */
  const rel = await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', stepId: 'decimals', on: '2027-01-18', at: '08:00' }, 't');
  ok(code(rel) === 'ok' && data(rel).opensAt === new Date(UTC(1, 18, 6)).toISOString() && data(rel).timeZone === 'Europe/Athens' && !data(rel).open, 'Decimals open on 18 January at 08:00 Athens time: 06:00 UTC (ContentReleaseScheduled)');
  const stepOpen = async () => data(await run('plan.get_syllabus', { tenantId, classId: c2b }, 'l')).syllabi[0].steps.find(s => s.stepId === 'decimals').open;
  now = UTC(1, 18, 5, 59) + 59_999;
  ok((await stepOpen()) === false, 'a millisecond before: closed for the learner');
  now = UTC(1, 18, 6);
  ok((await stepOpen()) === true, 'at 08:00:00.000 Athens time: open, exactly');
  // LocalDay: the tenant's day, not UTC's
  now = UTC(1, 18, 22, 30);
  ok(data(await run('plan.get_syllabus', { tenantId, classId: c2b }, 'l')).today === '2027-01-19', 'at 22:30 UTC it is already the 19th in Athens: today is the tenant’s day');
  // DST: a time the clock skips (28 March, 03:00 → 04:00) and one it passes twice (31 October, 04:00 → 03:00)
  const gap = data(await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', stepId: 'percent', on: '2027-03-28', at: '03:30' }, 't'));
  ok(gap.opensAt === new Date(UTC(3, 28, 1, 30)).toISOString(), `03:30 does not exist on 28 March in Athens: it opens when the clock jumps over it, at 04:30 summer time (01:30 UTC): ${gap.opensAt}`);
  const twice = data(await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', stepId: 'algebra', on: '2027-10-31', at: '03:30' }, 't'));
  ok(twice.opensAt === new Date(UTC(10, 31, 0, 30)).toISOString(), `03:30 happens twice on 31 October: it opens the first time (00:30 UTC): ${twice.opensAt}`);
  const whole = data(await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', on: '2027-01-25', at: '08:00' }, 't'));
  ok(!whole.open && whole.stepId === undefined, 'the whole Roadmap can be held back too');
  const syl = data(await run('plan.get_syllabus', { tenantId, classId: c2b }, 'l')).syllabi[0];
  ok(!syl.open && syl.steps.every(s => !s.open) && syl.steps[1].opensAt === new Date(UTC(1, 25, 6)).toISOString(), 'held back as a whole: every step waits for it, even one whose own time passed');
  const listed = async who => (data(await run('class.get_space', { tenantId, classId: c2b }, who)).roadmaps ?? []).map(r => r.roadmapId).join();
  ok((await listed('l')) === '' && (await listed('t')) === 'cmaths01', 'held back as a whole: the learner’s class does not list it yet; its teacher sees it');
  ok(why(await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', on: '2027-02-30', at: '08:00' }, 't')) === 'release_time', 'a real day');
  ok(code(await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', stepId: 'decimals', on: '2027-01-18', at: '24:00' }, 't')) === 'input.invalid', 'a real time');
  const sched = data(await run('plan.get_release_schedule', { tenantId, classId: c2b }, 'l'));
  ok(sched.releases.map(r => r.stepId ?? '*').join() === 'decimals,*,percent,algebra' && sched.next === new Date(UTC(1, 25, 6)).toISOString(), `the schedule in the order things open, with what opens next: ${sched.releases.map(r => r.stepId ?? '*').join()}`);
  ok(code(await run('plan.get_release_schedule', { tenantId, classId: c2b }, 'm')) === 'state.not_found', "another class's learner reads nothing");
  const cleared = await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', clear: true }, 't');
  ok(code(cleared) === 'ok' && data(cleared).cleared && data(await run('plan.get_syllabus', { tenantId, classId: c2b }, 'l')).syllabi[0].open, 'cleared: open at once');
  ok(code(await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', clear: true }, 't')) === 'ok', 'cleared again: nothing to do');
  ok((await listed('l')) === 'cmaths01', 'and the learner’s class lists it');

  // a second tenant in another zone: the same wall-clock time, its own instant
  const tutor = 'tn_london01';
  await store.transact('p', tx =>
    tx.tenancy.createTenant(
      { id: tutor, kind: 'tutor', name: 'London tutor', country: 'GB', status: 'active', enabled: true, maxMembers: 30, structure: 'single', createdBy: 'p', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId: tutor, personId: 'p', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  await run('audit.sign_dpa', { tenantId: tutor, textVersion: 'dpa@2026-12-23', signerName: 'P', signerRole: 'Owner' }, 'p');
  const cp = data(await run('class.create_space', { tenantId: tutor, title: 'GCSE maths' }, 'p')).id;
  await run('class.attach_roadmap', { tenantId: tutor, classId: cp, roadmapId: 'cmaths01', title: 'Maths' }, 'p');
  await run('plan.attach_roadmap', { tenantId: tutor, classId: cp, roadmapId: 'cmaths01', revision: 0, steps }, 'p');
  const london = data(await run('plan.schedule_release', { tenantId: tutor, classId: cp, roadmapId: 'cmaths01', stepId: 'decimals', on: '2027-01-18', at: '08:00' }, 'p'));
  ok(london.timeZone === 'Europe/London' && london.opensAt === new Date(UTC(1, 18, 8)).toISOString(), '08:00 in London opens two hours after 08:00 in Athens');
  const lgap = data(await run('plan.schedule_release', { tenantId: tutor, classId: cp, roadmapId: 'cmaths01', stepId: 'percent', on: '2027-03-28', at: '01:30' }, 'p'));
  ok(lgap.opensAt === new Date(UTC(3, 28, 1, 30)).toISOString(), "London's own skipped hour (01:00 → 02:00): 01:30 opens at 02:30 summer time");
  // a single-level tenant has no calendar: Monday to Friday
  const ptt = data(await run('class.set_timetable', { tenantId: tutor, classId: cp, revision: 0, from: '2027-03-22', until: '2027-04-04', slots: [{ weekday: 5, starts: '17:00', ends: '18:00' }] }, 'p'));
  ok(ptt.meetings === 2 && ptt.skippedDays === 0, 'no units, no calendar: the lessons fall on Fridays');
  const pw = week(await run('class.get_timetable', { tenantId: tutor, classId: cp, from: '2027-03-22', to: '2027-04-04' }, 'p'));
  ok(pw[0]?.from === new Date(UTC(3, 26, 17)).toISOString() && pw[1]?.from === new Date(UTC(4, 2, 16)).toISOString() && pw.every(m => m.starts === '17:00'), '17:00 London before and after its change to summer time');

  /* 5 · a new timetable mid-term: lessons given stay, later ones go and give their rooms back */
  // Monday 15 February, 14:00 in Athens: that morning's lesson was given; 7 Mondays and 7 Thursdays (25 March aside) are
  // still to come, and the new timetable gives the 8 Wednesdays from 17 February to 7 April
  now = UTC(2, 15, 12);
  const re = await run(
    'class.set_timetable',
    { tenantId, classId: c2b, revision: 1, from: '2027-01-11', until: '2027-04-08', slots: [{ weekday: 3, starts: '11:00', ends: '11:45', resourceId: room }] },
    't',
  );
  ok(code(re) === 'ok' && data(re).replaced === 14 && data(re).meetings === 8 && data(re).timetable.revision === 2, `from 15 February, 14:00 on: 14 lessons replaced by 8 on Wednesdays: ${data(re).replaced}, ${data(re).meetings}`);
  const jan = week(await run('class.get_timetable', { tenantId, classId: c2b, from: '2027-01-11', to: '2027-01-17' }, 't'));
  const feb = week(await run('class.get_timetable', { tenantId, classId: c2b, from: '2027-02-15', to: '2027-02-21' }, 't'));
  ok(jan.length === 2 && feb.map(m => m.day).join() === '2027-02-15,2027-02-17', `January and that Monday morning keep their lessons; then Wednesdays only: ${feb.map(m => m.day).join()}`);
  ok(code(await run('org.reserve_resource', { tenantId, resourceId: room, from: '2027-02-18T08:30:00Z', to: '2027-02-18T09:00:00Z', title: 'Meeting' }, 's')) === 'ok', 'Thursday’s room is free again');

  /* 6 · the switch: off hides it all, the data stays */
  await run('org.set_feature', { tenantId, feature: 'schedule', enabled: false }, 'o');
  ok(why(await run('plan.get_syllabus', { tenantId, classId: c2b }, 'l')) === 'switched_off' && why(await run('class.get_timetable', { tenantId, from: '2027-02-15', to: '2027-02-21' }, 't')) === 'switched_off', 'off: refused (switched_off)');
  await run('org.set_feature', { tenantId, feature: 'schedule', enabled: true }, 'o');
  ok(data(await run('plan.get_syllabus', { tenantId, classId: c2b }, 'l')).syllabi?.[0]?.steps.length === 5, 'on again: the syllabus is there');

  /* every command emits its event, of the type the catalogue names; the events carry ids; every change is audited */
  const ops = ['plan.attach_roadmap', 'plan.schedule_steps', 'plan.schedule_release', 'class.set_timetable'];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(named.length === 4 && named.every(t => types.has(t)), 'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '));
  {
    // each emitted event's data passes its schema in the catalogue (not a stub: the schema names the data's fields)
    const Ajv2020 = require(path.join(ROOT, 'node_modules/ajv/dist/2020.js')).default;
    const ajv = new Ajv2020({ strict: true });
    const mine = catalog.filter(e => named.includes(e.type));
    ok(mine.every(e => e.schema.required?.length), 'their schemas in the catalogue name the fields of their data');
    const checks = new Map(mine.map(e => [e.type, ajv.compile(e.schema)]));
    const bad = (await all()).filter(e => checks.has(e.type) && !checks.get(e.type)(e.data));
    ok(!bad.length, 'every event emitted passes its schema: ' + bad.map(e => `${e.type} ${JSON.stringify(e.data)}`).join('; '));
  }
  ok(!(await all()).some(e => /plan\.|Timetable/.test(e.type) && JSON.stringify(e.data).match(/Fractions|Decimals|Room 12|2B maths/)), 'the events carry ids, not names');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change is audited');
  ok(audit.some(r => r.action === 'class.set_timetable' && r.outcome === 'denied' && r.reasons.join() === 'teacher_clash'), 'a clash refused is audited');
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-plan', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
    const absent = SCHEDULE_RULES.filter(r => typeof cat[`inst.plan.schedule.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of the schedule has its message (${absent.join(', ')})`);
  }

  console.log(`release_schedule: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
