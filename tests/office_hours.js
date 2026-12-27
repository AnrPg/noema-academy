#!/usr/bin/env node
// Gate of plan S1-OFF (docs/adr/088): office hours, their bookings and the public profiles of the staff over the
// operation bus, in memory. A member of the staff publishes weekly windows cut into slots (a room of the school or a link
// to an outside video call, never a call of the app's own), with days off; the school's calendar (S1-HIER) holds: no
// slot on a holiday, a day that is not a school day or outside the terms (the acceptance of the plan: booking respects
// the calendar). Learners and guardians (for themselves or a ward) book from a week grid, cancel and reschedule; a person
// is never booked twice at once and a slot never holds more than it takes; a booking of a learner under 18 follows the
// rules of the school's conversations (TH1-COMM) and their guardians read it unless they opted out; everyone in it is
// told and reminded (TH1-NOT). A profile shows each part to the audience its person chose, everything off at first but
// the name and the role; a public link shows the public parts to anyone. The tenant's switch `office`. Every command
// emits its event and is audited; every refusal has its words in five languages.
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
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleMessagingOperations } = await src('features/communication/application/messaging.ts');
  const { handleOfficeOperations, officeBookingsOf } = await src('features/communication/application/office.ts');
  const { handleProfileOperations } = await src('features/tutoring/application/profile.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryOfficeReminders } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { OFFICE_RULES, SLOT_STATES, DAY_CLOSURES, PROFILE_LEVELS, PROFILE_PARTS } = await src('contracts/office.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');

  // Thursday 7 January 2027, 10:00 UTC (12:00 in Athens)
  const H = 3_600_000;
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
  handleConsentOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleNotifyOperations(bus, { ...deps, vapidPublicKey: null });
  handleMessagingOperations(bus, deps);
  handleOfficeOperations(bus, deps);
  handleProfileOperations(bus, deps);
  const reminders = memoryOfficeReminders(store);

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
  const arb = (comp, loc) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];
  const refusals = new Set();
  const refused = (r, rule, what) => {
    if (!r.ok && r.error.params?.rule) refusals.add(r.error.params.rule);
    ok(why(r) === rule, `${what} (got ${why(r)})`);
  };
  const inbox = async p => data(await call('comm.get_notifications', {}, p))?.notifications ?? [];
  const told = async (p, kind, id) => (await inbox(p)).some(x => x.kind === kind && x.params?.bookingId === id);

  /* a school: o owns it; t teaches 2B (l, under 18, whose guardians are g and e; a, an adult); u teaches Greek A (m, under
     18, whose guardian is k); s works in the office */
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
    ['s', 'staff'],
    ['g', 'guardian'],
    ['e', 'guardian'],
    ['k', 'guardian'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2b = data(await call('class.create_space', { tenantId, title: '2B maths' }, 't')).id;
  const cgr = data(await call('class.create_space', { tenantId, title: 'Greek A' }, 'u')).id;
  const inv = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c2b }, 't'));
  const invG = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cgr }, 'u'));
  for (const p of ['l', 'a']) await call('enrol.accept_invitation', { code: inv.code }, p);
  await call('enrol.accept_invitation', { code: invG.code }, 'm');
  for (const [g, w] of [
    ['g', 'l'],
    ['e', 'l'],
    ['k', 'm'],
  ])
    ok(code(await call('iam.add_relation', { tenantId, kind: 'guardian_of', from: g, to: w }, 'o')) === 'ok', `${g} is the guardian of ${w}`);
  // the school's tree and calendar (S1-HIER): Monday to Friday; the spring term from 7 January; a holiday on 18–19 January
  const root = data(await call('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum' }, 'o'));
  const cal = await call('org.define_calendar', {
    tenantId,
    unitId: root.id,
    revision: 0,
    schoolDays: [1, 2, 3, 4, 5],
    periods: [
      { kind: 'term', name: 'Spring term', startsOn: '2027-01-07', endsOn: '2027-04-30' },
      { kind: 'holiday', name: 'Three Hierarchs', startsOn: '2027-01-18', endsOn: '2027-01-19' },
    ],
  }, 'o');
  ok(code(cal) === 'ok', 'the school keeps its calendar: Monday to Friday, the spring term, a holiday');
  const term = data(cal)?.periods.find(p => p.kind === 'term');
  if (term) await call('org.open_term', { tenantId, periodId: term.id }, 'o');
  const room = data(await call('org.add_resource', { tenantId, kind: 'room', name: 'Room 12', capacity: 4 }, 'o'));
  ok(room?.id, 'a room of the school: Room 12');

  /* 1 · office hours: published by a member of the staff, a room or a video link */
  const video = { kind: 'video', url: 'https://meet.example.org/office-t' };
  const monday = { day: 1, start: '15:00', end: '16:00', slotMinutes: 20, place: { kind: 'room', resourceId: room.id } };
  const wednesday = { day: 3, start: '17:00', end: '18:00', slotMinutes: 30, capacity: 2, place: video };
  refused(await run('comm.publish_office_hours', { tenantId, windows: [monday] }, 'l'), 'not_staff', 'a learner keeps no office hours');
  refused(await run('comm.publish_office_hours', { tenantId, windows: [{ ...wednesday, place: { kind: 'video', url: 'not a link' } }] }, 't'), 'place_video', 'a video call is a link to an outside service');
  refused(await run('comm.publish_office_hours', { tenantId, windows: [{ ...monday, place: { kind: 'room', resourceId: 'rs_nothere1' } }] }, 't'), 'place_room', 'a room of the school');
  refused(await run('comm.publish_office_hours', { tenantId, windows: [monday, { ...monday, start: '15:30', end: '16:30' }] }, 't'), 'window_overlap', 'windows do not overlap');
  refused(await run('comm.publish_office_hours', { tenantId, windows: [{ ...monday, slotMinutes: 90 }] }, 't'), 'window_slot', 'a slot fits its window');
  refused(await run('comm.publish_office_hours', { tenantId, windows: [monday], exceptions: [{ on: '2027-02-30' }] }, 't'), 'exception_day', 'a day off is a real day');
  const pub = await run('comm.publish_office_hours', { tenantId, windows: [monday, wednesday], exceptions: [{ on: '2027-01-27' }], noticeHours: 2, horizonDays: 30 }, 't');
  ok(code(pub) === 'ok' && data(pub).officeHours.timeZone === 'Europe/Athens' && data(pub).officeHours.revision === 1, 't publishes office hours on the school’s clock (OfficeHoursPublished)');
  ok(code(await run('comm.publish_office_hours', { tenantId, windows: [monday] }, 't')) === 'input.invalid', 'a change names its revision');
  ok(code(await run('comm.publish_office_hours', { tenantId, windows: [monday], revision: 5 }, 't')) === 'state.stale_revision', '… the one it read');
  const seen = data(await call('comm.get_office_hours', { tenantId, staffId: 't' }, 'l'));
  ok(seen?.windows[0].place.roomName === 'Room 12' && seen.windows[1].place.kind === 'video' && !seen.windows[1].place.url, 'a learner reads them: the room’s name; the call’s link only once booked');
  ok(data(await call('comm.get_office_hours', { tenantId }, 't'))?.windows[1].place.url === video.url, 'the staff member reads their own link');
  ok(code(await run('comm.publish_office_hours', { tenantId, windows: [{ day: 1, start: '15:00', end: '16:00', slotMinutes: 20, place: video }] }, 's')) === 'ok', 's (office staff) publishes Monday 15:00–16:00 too');

  /* 2 · the week grid, and the calendar it respects */
  const grid = data(await call('comm.find_slots', { tenantId, staffId: 't', date: '2027-01-13' }, 'a'));
  ok(grid?.weekStart === '2027-01-11' && grid.days.length === 7, 'the week grid: seven days from the school’s first day of the week (Monday)');
  const mon11 = grid?.days.find(x => x.date === '2027-01-11');
  ok(mon11?.slots.length === 3 && mon11.slots.every(s => s.state === 'open') && mon11.slots[0].startsAt === '2027-01-11T13:00:00.000Z', 'Monday: three slots of 20 minutes from 15:00 Athens time, open');
  ok(grid?.days.find(x => x.date === '2027-01-13')?.slots.length === 2 && grid.days.find(x => x.date === '2027-01-13').slots[0].capacity === 2, 'Wednesday: two slots for two people');
  ok(grid?.days.find(x => x.date === '2027-01-16')?.closed === 'not_school_day', 'Saturday is not a school day');
  const hol = data(await call('comm.find_slots', { tenantId, staffId: 't', date: '2027-01-18' }, 'a'));
  ok(hol?.days.find(x => x.date === '2027-01-18')?.closed === 'holiday' && hol.days.find(x => x.date === '2027-01-18').slots.length === 0, 'on the holiday no slot is offered');
  ok(data(await call('comm.find_slots', { tenantId, staffId: 't', date: '2027-01-27' }, 'a'))?.days.find(x => x.date === '2027-01-27')?.closed === 'exception', 'nor on the person’s day off');
  const far = data(await call('comm.find_slots', { tenantId, staffId: 't', date: '2027-03-01' }, 'a'));
  ok(far?.days.find(x => x.date === '2027-03-01')?.slots.every(s => s.state === 'horizon'), 'beyond the horizon, slots show but are not bookable');
  ok(code(await call('comm.find_slots', { tenantId, staffId: 'u', date: '2027-01-13' }, 'a')) === 'state.not_found', 'no office hours: nothing to find');

  // review S2-17: the school's timetable gives t a lesson of 2B on Monday 25th at 15:40–16:30 Athens time: that slot is busy
  await store.transact('t', tx =>
    tx.schedule.addMeeting({ id: 'mt_s217test1', tenantId, classId: c2b, slotId: 'ts_s217test1', day: '2027-01-25', startsAt: Date.UTC(2027, 0, 25, 13, 40), endsAt: Date.UTC(2027, 0, 25, 14, 30), teacherId: 't', resourceId: null, reservationId: null, status: 'active', cancelledBy: null, cancelledAt: null }),
  );
  const taught = data(await call('comm.find_slots', { tenantId, staffId: 't', date: '2027-01-25' }, 'a'))?.days.find(x => x.date === '2027-01-25');
  ok(taught?.slots.map(x => x.state).join() === 'open,open,full', 'the slot during t’s timetabled lesson is not offered (full): office hours respect the timetable');
  refused(await run('comm.book_slot', { tenantId, staffId: 't', startsAt: '2027-01-25T13:40:00.000Z', endsAt: '2027-01-25T14:00:00.000Z' }, 'a'), 'full', '… nor booked');

  /* 3 · booking: for oneself or a ward, the calendar, capacity, no double booking, the rules for minors */
  const book = (asker, input) => run('comm.book_slot', { tenantId, staffId: 't', ...input }, asker);
  const slot = (h, m, len = 20) => ({ startsAt: new Date(Date.UTC(2027, 0, 11, h, m)).toISOString(), endsAt: new Date(Date.UTC(2027, 0, 11, h, m + len)).toISOString() });
  const b1 = await book('a', { ...slot(13, 0), note: 'About the test' });
  ok(code(b1) === 'ok' && data(b1).status === 'confirmed' && data(b1).place.roomName === 'Room 12', 'a books Monday 15:00 in Room 12 (SlotBooked)');
  ok(await told('t', 'office.booked', data(b1)?.id), '… t is told');
  refused(await book('g', { ...slot(13, 0), forId: 'l' }), 'full', 'a one-person slot holds one');
  const b2 = await book('g', { ...slot(13, 20), forId: 'l' });
  ok(code(b2) === 'ok' && data(b2).attendeeId === 'l' && data(b2).bookedBy === 'g', 'a guardian books for their ward');
  ok(await told('l', 'office.booked', data(b2)?.id), '… the learner is told');
  refused(await book('g', { ...slot(13, 40), forId: 'm' }), 'not_guardian', 'not for someone else’s child');
  refused(await run('comm.book_slot', { tenantId, staffId: 's', ...slot(13, 20) }, 'l'), 'clash', 'a person is never booked twice at once');
  refused(await book('a', slot(13, 10)), 'not_offered', 'only a slot that is offered');
  refused(await book('a', { startsAt: '2027-01-18T13:00:00.000Z', endsAt: '2027-01-18T13:20:00.000Z' }), 'not_offered', 'booking respects the calendar: not on the holiday');
  refused(await book('a', { startsAt: '2027-03-01T13:00:00.000Z', endsAt: '2027-03-01T13:20:00.000Z' }), 'too_far', 'not beyond the horizon');
  refused(await book('m', slot(13, 40)), 'contact', 'm (under 18) may not meet a teacher who does not teach them: the rules of the school’s conversations');
  const w1 = await book('a', { startsAt: '2027-01-13T15:00:00.000Z', endsAt: '2027-01-13T15:30:00.000Z' });
  const w2 = await book('l', { startsAt: '2027-01-13T15:00:00.000Z', endsAt: '2027-01-13T15:30:00.000Z' });
  ok(code(w1) === 'ok' && code(w2) === 'ok' && data(w2).place.url === video.url, 'a slot for two takes two; whoever booked reads the link to the call');
  refused(await run('comm.book_slot', { tenantId, staffId: 't', startsAt: '2027-01-13T15:00:00.000Z', endsAt: '2027-01-13T15:30:00.000Z' }, 's'), 'full', '… not three');
  ok(data(await call('comm.find_slots', { tenantId, staffId: 't', date: '2027-01-11' }, 'a'))?.days[0].slots[0].state === 'mine', 'in the grid, a’s own slot is theirs');
  now = Date.UTC(2027, 0, 11, 12);
  refused(await book('s', slot(13, 40)), 'too_soon', 'not within the notice the staff member asks');
  now = Date.UTC(2027, 0, 7, 10);

  // who reads a booking of a learner under 18: both guardians by default; one opts out
  const lb = { tenantId, from: '2027-01-11T00:00:00.000Z', to: '2027-01-12T00:00:00.000Z' };
  const listE = data(await call('comm.list_bookings', lb, 'e'))?.bookings ?? [];
  ok(listE.length === 1 && listE[0].attendeeId === 'l' && listE[0].watching === true, 'the other guardian reads the ward’s booking by default, as a reader');
  ok(code(await run('comm.set_guardian_rules', { tenantId, wardId: 'l', sees: false }, 'e')) === 'ok', 'e opts out of reading the ward’s conversations');
  ok((data(await call('comm.list_bookings', lb, 'e'))?.bookings ?? []).length === 0, '… and no longer reads the ward’s bookings');
  ok((data(await call('comm.list_bookings', lb, 'u'))?.bookings ?? []).length === 0, 'another teacher reads none');
  ok((data(await call('comm.list_bookings', { ...lb, staffId: 't' }, 'o'))?.bookings ?? []).length === 2, 'the owner reads t’s');
  ok(code(await call('comm.list_bookings', { ...lb, staffId: 't' }, 'u')) === 'auth.forbidden', 'a teacher lists only their own office hours');
  refused(await call('comm.list_bookings', { tenantId, from: '2027-01-01T00:00:00.000Z', to: '2027-06-01T00:00:00.000Z' }, 't'), 'span', 'a list is at most 92 days');
  const ics = await store.transact('l', tx => officeBookingsOf(tx, tenantId, 'l', Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1)));
  ok(ics.length === 2, 'L4-ICS’s extension point: a person’s bookings in a range');

  /* 4 · reschedule, cancel */
  const rs = await run('comm.reschedule_slot', { tenantId, bookingId: data(b2).id, ...slot(13, 40) }, 'g');
  ok(code(rs) === 'ok' && data(rs).replaced.status === 'cancelled' && data(rs).replaced.cause === 'rescheduled' && data(rs).replaced.rescheduledTo === data(rs).booking.id && data(rs).booking.rescheduledFrom === data(b2).id, 'the guardian moves it to 15:40 (SlotRescheduled): the old one points to the new');
  refused(await run('comm.reschedule_slot', { tenantId, bookingId: data(rs).booking.id, ...slot(13, 0) }, 'l'), 'full', 'not to a full slot (the booking stays)');
  ok((await store.transact('l', tx => tx.office.booking(tenantId, data(rs).booking.id)))?.status === 'confirmed', '… still confirmed');
  ok(code(await run('comm.reschedule_slot', { tenantId, bookingId: data(rs).booking.id, ...slot(13, 20) }, 'u')) !== 'ok', 'someone else does not move it');
  ok(code(await run('comm.cancel_slot', { tenantId, bookingId: data(b1).id }, 'l')) !== 'ok', 'someone else does not cancel it');
  const cx = await run('comm.cancel_slot', { tenantId, bookingId: data(b1).id, reason: 'I am ill' }, 'a');
  ok(code(cx) === 'ok' && data(cx).status === 'cancelled' && data(cx).cancelledBy === 'a', 'a cancels (SlotCancelled)');
  ok(await told('t', 'office.cancelled', data(b1)?.id), '… t is told');
  refused(await run('comm.cancel_slot', { tenantId, bookingId: data(b1).id }, 'a'), 'not_confirmed', 'a cancelled booking is not cancelled again');
  ok(data(await call('comm.find_slots', { tenantId, staffId: 't', date: '2027-01-11' }, 'l'))?.days[0].slots[0].state === 'open', 'its slot is open again');

  /* 5 · reminders: a day before, once, to everyone in it */
  now = Date.UTC(2027, 0, 10, 14);
  ok((await reminders.remind(now, 24 * H, 100)) === 1, 'the day before, the worker reminds of l’s booking on Monday');
  ok((await reminders.remind(now + 60_000, 24 * H, 100)) === 0, '… once');
  ok((await Promise.all(['l', 'g', 't'].map(p => told(p, 'office.reminder', data(rs).booking.id)))).every(Boolean), '… l, g who booked and t are reminded');
  now = Date.UTC(2027, 0, 7, 10);

  /* 6 · new office hours withdraw the bookings whose slot is gone */
  const rev = data(await call('comm.get_office_hours', { tenantId }, 't')).revision;
  const re = await run('comm.publish_office_hours', { tenantId, windows: [wednesday], revision: rev }, 't');
  ok(code(re) === 'ok' && data(re).withdrawn.length === 1, 't drops Monday: l’s Monday booking is withdrawn (SlotCancelled), the Wednesday ones stay');
  ok(await told('l', 'office.cancelled', data(rs).booking.id) && await told('g', 'office.cancelled', data(rs).booking.id), '… l and g are told');

  /* 7 · the public profile */
  const first = await run('tutor.publish_profile', { tenantId, name: 'Tina Teacher', subjects: ['Mathematics'] }, 't');
  ok(code(first) === 'ok' && Object.entries(data(first).levels).filter(([, v]) => v !== 'off').map(([k]) => k).sort().join() === 'name,role' && !data(first).link, 'by default everything is off but the name and the role (ProfilePublished)');
  ok(JSON.stringify(Object.keys(data(first).preview.school).sort()) === '["name","role"]' && Object.keys(data(first).preview.families).length === 0, 'the preview shows what each audience sees');
  refused(await run('tutor.publish_profile', { tenantId }, 'l'), 'not_staff', 'a learner has no profile');
  refused(await run('tutor.publish_profile', { tenantId, revision: 1, levels: { bio: 'families' } }, 't'), 'part_value', 'a part switched on holds something');
  refused(await run('tutor.publish_profile', { tenantId, revision: 1, levels: { email: 'families' }, email: 'nope' }, 't'), 'email', 'an e-mail address is one');
  refused(await run('tutor.publish_profile', { tenantId, revision: 1, levels: { name: 'off' } }, 't'), 'name_level', 'the name is always shown');
  ok(code(await call('tutor.get_public_profile', { tenantId, personId: 't' }, 'g')) === 'state.not_found', 'a guardian sees nothing yet (school only)');
  const second = await run('tutor.publish_profile', { tenantId, revision: 1, bio: 'Maths is a game.', levels: { name: 'public', bio: 'families', subjects: 'school', officeHours: 'public', contact: 'families', classes: 'families' } }, 't');
  ok(code(second) === 'ok' && /^pp_/.test(data(second).link) && data(second).values.classes.list.map(c => c.title).join() === '2B maths' && data(second).values.classes.term === 'Spring term', 'option B: the classes taught this term come with it; a public part gives a link');
  const gView = data(await call('tutor.get_public_profile', { tenantId, personId: 't' }, 'g'));
  ok(gView?.audience === 'families' && gView.profile.bio === 'Maths is a game.' && gView.profile.contact === true && !('subjects' in gView.profile) && !('email' in gView.profile), 'the families see what is for the families: no subjects (school only), never an e-mail address unless switched on');
  ok(data(await call('tutor.get_public_profile', { tenantId, personId: 't' }, 'l'))?.profile.subjects?.[0] === 'Mathematics', 'a learner sees the school’s parts');
  ok(code(await call('tutor.get_public_profile', { tenantId, personId: 't', as: 'public' }, 'l')) === 'input.invalid', 'a preview is of one’s own profile');
  // one's own (UI-4, the profile's screen): every part's level and value, the link and the revision; nobody else gets it
  const ownView = data(await call('tutor.get_public_profile', { tenantId, personId: 't', as: 'public' }, 't'));
  ok(ownView?.own?.revision === 2 && ownView.own.levels.bio === 'families' && ownView.own.levels.email === 'off' && ownView.own.values.bio === 'Maths is a game.' && ownView.own.link === data(second).link, 'one’s own profile answers its levels, values, link and revision');
  ok(!('own' in (gView ?? {})), 'another reader gets no `own`');
  const anon = await call('tutor.get_public_profile', { token: data(second).link }, 'anonymous');
  ok(code(anon) === 'ok' && Object.keys(anon.value.data.profile).sort().join() === 'name,officeHours' && anon.value.data.profile.officeHours.windows[0].place === 'video' && !JSON.stringify(anon.value.data).includes('meet.example.org'), 'anyone with the link sees the public parts: the name and office hours (the kind of place, never the link)');
  ok(code(await call('tutor.get_public_profile', { token: 'pp_nothingnothing00000' }, 'anonymous')) === 'state.not_found', 'an unknown link shows nothing');

  /* 8 · the tenant's switch */
  ok(code(await run('org.set_feature', { tenantId, feature: 'office', enabled: false }, 'o')) === 'ok', 'the owner switches office hours off');
  ok(why(await call('comm.find_slots', { tenantId, staffId: 't' }, 'a')) === 'switched_off' && why(await call('tutor.publish_profile', { tenantId, revision: 2 }, 't')) === 'switched_off', 'off: no slots, no profile');
  ok(code(await call('tutor.get_public_profile', { token: data(second).link }, 'anonymous')) === 'state.not_found', 'off: the link shows nothing');
  ok((await reminders.remind(Date.UTC(2027, 0, 12, 16), 24 * H, 100)) === 0, 'off: nobody is reminded');
  await run('org.set_feature', { tenantId, feature: 'office', enabled: true }, 'o');
  ok(data(await call('comm.list_bookings', { tenantId, from: '2027-01-13T00:00:00.000Z', to: '2027-01-14T00:00:00.000Z' }, 't'))?.bookings.length === 2, 'on again, the bookings are there');
  const offOps = FEATURE_OPERATIONS?.office ?? [];
  const mine = registry.list().filter(d => ['comm.publish_office_hours', 'comm.get_office_hours', 'comm.find_slots', 'comm.book_slot', 'comm.cancel_slot', 'comm.reschedule_slot', 'comm.list_bookings', 'tutor.publish_profile', 'tutor.get_public_profile'].includes(d.name));
  ok(mine.length === 9 && mine.every(d => offOps.includes(d.name)), 'every operation of office hours and profiles is in the registry and behind the switch');

  /* 9 · events, audit, words */
  const ops = ['comm.publish_office_hours', 'comm.book_slot', 'comm.cancel_slot', 'comm.reschedule_slot', 'tutor.publish_profile'];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(named.length >= ops.length && named.every(t => types.has(t)), 'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '));
  ok(['OfficeHoursPublished', 'SlotBooked', 'SlotCancelled', 'SlotRescheduled', 'ProfilePublished'].every(e => types.has(`noema.${e === 'ProfilePublished' ? 'tutor' : 'comm'}.${e}.v1`)), 'the plan’s events: OfficeHoursPublished, SlotBooked, SlotCancelled, SlotRescheduled, ProfilePublished');
  const leaky = (await all()).filter(e => /About the test|I am ill|Maths is a game|meet\.example/i.test(JSON.stringify(e.data)));
  ok(!leaky.length, 'the events carry ids, never what was written or a link');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change is audited');
  ok(audit.some(r => r.action === 'comm.book_slot' && r.outcome === 'denied' && r.reasons.join() === 'contact'), 'a refused booking is audited with its rule');
  for (const loc of LOCS) {
    const cat = arb('inst-comm', loc);
    const absent = [
      ...OFFICE_RULES.map(r => `inst.comm.office.problem.${r}`),
      ...SLOT_STATES.map(s => `inst.comm.office.state.${s}`),
      ...DAY_CLOSURES.map(c => `inst.comm.office.closed.${c}`),
      ...PROFILE_LEVELS.map(l => `inst.comm.office.level.${l}`),
      ...PROFILE_PARTS.map(p => `inst.comm.office.part.${p}`),
    ].filter(k => typeof cat[k] !== 'string');
    ok(!absent.length, `${loc}: every refusal, state, closed day, level and part has its words (${absent.join(', ')})`);
  }
  ok([...refusals].length >= 15, `the refusals met here (${[...refusals].sort().join(', ')})`);

  console.log(`office_hours: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
