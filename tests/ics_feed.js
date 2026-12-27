#!/usr/bin/env node
// Gate of plan L4-ICS (docs/adr/085): a person's calendar feed, over the operation bus and the feed's own transport, in
// memory. A person makes a secret address (integ.connect_calendar), reads it (integ.get_feed_url), resets it (the old
// address stops at once) and disconnects it; a calendar app that holds it gets valid iCalendar (RFC 5545: CRLF, folded
// lines, escaped text, UTC times, all-day dates with an exclusive end, unique and stable UIDs, a DTSTAMP each) with the
// person's lessons (D1-SYL's timetable), syllabus days, content openings, due times and school calendar (S1-HIER) — as
// they may read them: a learner their classes', a teacher the published work they set, a guardian their ward's (named),
// nobody anyone else's. Each kind follows its feature's switch; the switch `calendar` governs the operations and the
// feed (off: 404). The address answers 404 the same way for every reason; the ETag ignores DTSTAMP (304); a fetch is
// rate-limited. A person's own: an agent or a service is refused. Exams (S1-ASM) and office-hour bookings (S1-OFF) are
// kinds of their own, each behind its feature's switch (`exams`, `office`).
// Every command emits its event (schemas checked; ids, never the address) and is audited; the words exist in five
// languages and the feed speaks the person's.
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
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleScheduleOperations } = await src('features/planning/application/schedule.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleOfficeOperations } = await src('features/communication/application/office.ts');
  const { handleExamOperations } = await src('features/assessment/application/exams.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { handleCalendarOperations, calendarFeedEndpoint } = await src('features/integrations/application/calendar.ts');
  const { icsProblems } = await src('features/integrations/domain/calendar/ics.ts');
  // review S2-16: an independent strict RFC 5545 checker, written from the RFC and not from the writer
  const { rfc5545Problems } = require('./lib_rfc5545.js');
  const bothProblems = body => [...icsProblems(body), ...rfc5545Problems(body).map(p => `independent: ${p}`)];
  const { CALENDAR_RULES, CALENDAR_KINDS, FEED_STATES, CALENDAR_TOKEN_PATTERN } = await src('contracts/calendar.ts');
  const { PERIOD_KINDS } = await src('contracts/school.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryRateLimiter } = await src('adapters/memory/rate-limiter.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 0, 4, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => crypto.randomBytes(k);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleMemberOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleScheduleOperations(bus, deps);
  handleAssignmentOperations(bus, deps);
  handleNotifyOperations(bus, deps);
  handleOfficeOperations(bus, deps);
  handleExamOperations(bus, { ...deps, random, cipher: ephemeralCipher() });

  // the calendar: a key of the server, the feeds' address, the words of all five languages (en reviewed, the rest drafts)
  const hmac = key => m => Promise.resolve(crypto.createHmac('sha256', key).update(m).digest('base64url'));
  const KEY = crypto.randomBytes(32);
  const words = {};
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-calendar', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
    words[loc] = Object.fromEntries(Object.entries(raw).filter(([k, v]) => !k.startsWith('@') && typeof v === 'string'));
  }
  const BASE = 'https://api.example.test/calendar/v1';
  const calDeps = { ...deps, sign: hmac(KEY), feedBase: BASE, words };
  handleCalendarOperations(bus, calDeps);
  const feedEndpoint = calendarFeedEndpoint(calDeps);

  const who = (id, kind = 'learner') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const commands = new Set(defaultRegistry().list().filter(d => d.kind === 'command').map(d => d.name));
  const emitted = new Map();
  const run = async (op, input, asker, kind) => {
    const r = await bus.call(op, input, who(asker, kind));
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const data = r => (r.ok ? r.value.data : (console.log('   ↳', r.error.code, JSON.stringify(r.error.params ?? {})), {}));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);
  const iso = t => new Date(t).toISOString();

  /** GET (or another method) a feed's address: status, headers, body */
  const fetchFeed = async (url, { method = 'GET', etag, endpoint = feedEndpoint } = {}) => {
    const headers = etag ? { 'if-none-match': etag } : {};
    const res = await endpoint(new Request(url, { method, headers }));
    return { status: res.status, headers: res.headers, body: await res.text() };
  };
  /** the events of an iCalendar text: unfolded properties by name (the first of each) */
  const eventsOf = ics => {
    const lines = ics.split('\r\n').reduce((acc, l) => (l.startsWith(' ') ? ((acc[acc.length - 1] += l.slice(1)), acc) : (acc.push(l), acc)), []);
    const out = [];
    let cur = null;
    for (const l of lines) {
      if (l === 'BEGIN:VEVENT') cur = {};
      else if (l === 'END:VEVENT') (out.push(cur), (cur = null));
      else if (cur) {
        const i = l.indexOf(':');
        const name = l.slice(0, i);
        const key = name.split(';')[0];
        if (!(key in cur)) cur[key] = { params: name.slice(key.length), value: l.slice(i + 1) };
      }
    }
    return out;
  };
  const text = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const summaries = evs => evs.map(e => text(e.SUMMARY.value));

  /* a school in Athens: o owns it; t teaches 2B maths (l, k learn there), u teaches Greek A (m learns there);
     g is l's guardian; s is staff */
  const tenantId = 'tn_lyceum1';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      { id: tenantId, kind: 'school', name: 'Lyceum; Athens', country: 'GR', status: 'active', enabled: true, maxMembers: 3000, structure: 'units', createdBy: 'o', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['s', 'staff'],
    ['g', 'guardian'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2b = data(await run('class.create_space', { tenantId, title: '2B maths' }, 't')).id;
  const cgr = data(await run('class.create_space', { tenantId, title: 'Greek A' }, 'u')).id;
  for (const [cls, teacher, learners] of [
    [c2b, 't', ['l', 'k']],
    [cgr, 'u', ['m']],
  ]) {
    const inv = data(await run('enrol.create_invitation', { tenantId, role: 'learner', classId: cls }, teacher));
    for (const learner of learners) await run('enrol.accept_invitation', { code: inv.code }, learner);
  }
  await store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: now }));
  await store.transact('l', tx => tx.tenancy.setDisplayName(tenantId, 'Lena', now));
  await store.transact('k', tx => tx.tenancy.setDisplayName(tenantId, 'Kostas', now));
  await store.transact('m', tx => tx.tenancy.setDisplayName(tenantId, 'Maria', now));
  const root = data(await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum of Athens' }, 'o')).id;
  const u2b = data(await run('org.create_unit', { tenantId, parentId: root, kind: 'class', name: '2B', classId: c2b }, 'o')).id;
  await run('org.create_unit', { tenantId, parentId: root, kind: 'class', name: 'Greek A', classId: cgr }, 'o');
  const rootCal = await run(
    'org.define_calendar',
    {
      tenantId,
      unitId: root,
      revision: 0,
      periods: [
        { kind: 'term', name: 'Spring term', startsOn: '2027-01-11', endsOn: '2027-06-15' },
        { kind: 'holiday', name: 'Independence Day', startsOn: '2027-03-25', endsOn: '2027-03-25' },
      ],
    },
    'o',
  );
  // 2B has a trip of its own (its unit's calendar): only 2B's people see it
  await run('org.define_calendar', { tenantId, unitId: u2b, revision: 0, periods: [{ kind: 'event', name: '2B trip, Delphi', startsOn: '2027-02-10', endsOn: '2027-02-10' }] }, 'o');
  const room = data(await run('org.add_resource', { tenantId, kind: 'room', name: 'Room 12', capacity: 30 }, 'o')).id;
  const steps = [
    { id: 'fractions', title: 'Fractions' },
    { id: 'decimals', title: 'Decimals' },
  ];
  await run('class.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', title: 'Maths of 2B' }, 't');
  await run('plan.attach_roadmap', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 0, steps }, 't');
  const tt = await run('class.set_timetable', { tenantId, classId: c2b, revision: 0, from: '2027-01-11', until: '2027-02-05', slots: [{ weekday: 1, starts: '08:15', ends: '09:00', resourceId: room }] }, 't');
  ok(code(tt) === 'ok' && data(tt).meetings === 4, `2B: Mondays 08:15 Athens, four lessons: ${data(tt).meetings}`);
  await run('class.set_timetable', { tenantId, classId: cgr, revision: 0, from: '2027-01-11', until: '2027-02-05', slots: [{ weekday: 2, starts: '09:00', ends: '09:45' }] }, 'u');
  await run('plan.schedule_steps', { tenantId, classId: c2b, roadmapId: 'cmaths01', revision: 1, steps: [{ stepId: 'fractions', on: '2027-01-11' }, { stepId: 'decimals', on: '2027-01-18' }] }, 't');
  await run('plan.schedule_release', { tenantId, classId: c2b, roadmapId: 'cmaths01', stepId: 'decimals', on: '2027-01-18', at: '08:00' }, 't');
  const assign = async (classId, teacher, title, dueAt, publish = true) => {
    const id = data(await run('assign.create_from_bank', { tenantId, classId, title, dueAt: iso(dueAt), items: ['q1'], points: 10, latePolicy: { kind: 'accept' } }, teacher)).id;
    if (publish) await run('assign.publish', { tenantId, assignmentId: id }, teacher);
    return id;
  };
  const essay = await assign(c2b, 't', 'Essay: fractions, decimals; more', Date.UTC(2027, 0, 15, 15));
  await assign(c2b, 't', 'Draft quiz', Date.UTC(2027, 0, 22, 15), false);
  await assign(cgr, 'u', 'Greek letters', Date.UTC(2027, 0, 16, 15));
  // an exam of 2B on Thursday 21 January, 10:00 Athens, in Room 12 (S1-ASM)
  const termId = data(rootCal).periods.find(p => p.kind === 'term').id;
  const exam = data(await run('assess.create', { tenantId, termId, classId: c2b, title: 'Fractions test', kind: 'written', measures: ['calculation'], minutes: 60 }, 't')).exam;
  const examSched = await run('assess.schedule', { tenantId, examId: exam.id, revision: exam.revision, day: '2027-01-21', starts: '10:00', rooms: [room] }, 't');
  ok(code(examSched) === 'ok', '2B’s exam: Thursday 21 January, 10:00 Athens, Room 12');
  // l sits it with 15 minutes more in a room of their own (their sitting, as S1-ASM's accommodations make it)
  const room3 = data(await run('org.add_resource', { tenantId, kind: 'room', name: 'Room 3', capacity: 4 }, 'o')).id;
  const sit = { tenantId, examId: exam.id, classId: c2b, unitId: u2b, learnerId: 'l', variantId: null, minutes: 75, roomId: room3, accommodationsSealed: null, accommodated: true, comparable: true, pending: false, oralCheck: false, status: 'planned', oralStartedAt: null, updatedBy: 't', updatedAt: now, revision: 1 };
  ok(await store.transact('t', tx => tx.exams.saveSitting(sit, 0)), 'l’s sitting: 75 minutes in Room 3');
  // t's office hours, Mondays 15:00–16:00 Athens in Room 12 (S1-OFF); g books Monday 11 January 15:20 for l
  ok(code(await run('comm.publish_office_hours', { tenantId, windows: [{ day: 1, start: '15:00', end: '16:00', slotMinutes: 20, place: { kind: 'room', resourceId: room } }] }, 't')) === 'ok', 't publishes office hours');
  const booking = await run('comm.book_slot', { tenantId, staffId: 't', forId: 'l', startsAt: '2027-01-11T13:20:00.000Z', endsAt: '2027-01-11T13:40:00.000Z' }, 'g');
  ok(code(booking) === 'ok', 'the guardian books a slot of t’s office hours for l');

  /* 1 · the operations: none, connect, connect again, read */
  ok(data(await run('integ.get_feed_url', { tenantId }, 'l')).state === 'none', 'no feed yet: state none');
  const made = await run('integ.connect_calendar', { tenantId }, 'l');
  const lFeed = data(made);
  ok(code(made) === 'ok' && lFeed.state === 'connected' && lFeed.version === 1 && lFeed.kinds.join() === CALENDAR_KINDS.join(), 'the learner connects: every kind by default (CalendarConnected)');
  const tokenOf = url => /\/([^/]+)\.ics$/.exec(url)?.[1] ?? '';
  ok(lFeed.url.startsWith(BASE + '/') && new RegExp(CALENDAR_TOKEN_PATTERN).test(tokenOf(lFeed.url)) && lFeed.webcalUrl === lFeed.url.replace('https://', 'webcal://'), `a secret address, and the same for webcal: ${lFeed.url}`);
  const again = await run('integ.connect_calendar', { tenantId }, 'l');
  ok(code(again) === 'ok' && data(again).url === lFeed.url && again.value.receipt.events.length === 0, 'connecting again changes nothing (no event)');
  ok(data(await run('integ.get_feed_url', { tenantId }, 'l')).url === lFeed.url, 'get_feed_url gives the same address');
  ok(why(await run('integ.connect_calendar', { tenantId }, 'l', 'agent')) === 'not_a_person' && why(await run('integ.get_feed_url', { tenantId }, 'l', 'service')) === 'not_a_person', 'an agent or a service is refused (not_a_person): the address is a secret');
  ok(code(await run('integ.get_feed_url', { tenantId }, 'x')) !== 'ok', 'someone outside the tenant has no feed in it');
  ok(['integ.connect_calendar', 'integ.get_feed_url', 'integ.disconnect_calendar'].every(op => defaultRegistry().list().find(d => d.name === op)?.transports?.mcp === false), 'not over MCP');

  /* 2 · the learner's feed: valid iCalendar with what they may read */
  now = Date.UTC(2027, 0, 5, 9);
  const lr = await fetchFeed(lFeed.url);
  ok(lr.status === 200 && lr.headers.get('content-type') === 'text/calendar; charset=utf-8', `200 text/calendar: ${lr.status}`);
  ok(lr.headers.get('cache-control') === 'private, no-cache' && lr.headers.get('referrer-policy') === 'no-referrer' && /noindex/.test(lr.headers.get('x-robots-tag') ?? ''), 'never kept by a shared cache, sent to a referrer or indexed');
  const problems = bothProblems(lr.body);
  ok(problems.length === 0, 'RFC 5545: the feed passes the validator and the independent checker: ' + problems.slice(0, 5).join('; '));
  const bad = [
    [lr.body.replace('\r\nEND:VCALENDAR', '\nEND:VCALENDAR'), 'not CRLF'],
    [lr.body.replace(/DTSTAMP:[^\r]*\r\n/, ''), 'DTSTAMP missing'],
    [lr.body.replace('SUMMARY:', 'SUMMARY:a,b '), 'an unescaped ","'],
    [lr.body.replace('VERSION:2.0', 'VERSION:3.0'), 'VERSION 3.0'],
    [lr.body.replace(/DTSTART:(\d{8})T/, 'DTSTART:$1X'), 'not a DATE-TIME'],
    [lr.body.replace('SUMMARY:', 'SUMMARY:' + 'é'.repeat(60)), 'more than 75'],
    [lr.body.replace('END:VEVENT', 'END:VTODO'), 'does not close'],
  ];
  ok(bad.every(([b, what]) => rfc5545Problems(b).some(p => p.includes(what))), 'the independent checker catches what breaks the RFC: ' + bad.filter(([b, what]) => !rfc5545Problems(b).some(p => p.includes(what))).map(x => x[1]).join(', '));
  ok(lr.body.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && lr.body.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(lr.body), 'CRLF lines, VCALENDAR around it');
  ok(lr.body.split('\r\n').every(l => Buffer.byteLength(l, 'utf8') <= 75), 'no line longer than 75 octets (folded)');
  ok(lr.body.includes('X-WR-CALNAME:Lyceum\\; Athens · Noema Academy'), 'the calendar is named after the school (escaped)');
  const lev = eventsOf(lr.body);
  const lSum = summaries(lev);
  const lessons = lev.filter(e => e.UID.value.startsWith('lesson.'));
  ok(lessons.length === 4 && lessons[0].DTSTART.value === '20270111T061500Z' && lessons[0].DTEND.value === '20270111T070000Z' && text(lessons[0].LOCATION.value) === 'Room 12' && text(lessons[0].SUMMARY.value) === '2B maths', `the learner's lessons, in UTC, with the room: ${lessons.length} ${lessons[0]?.DTSTART.value}`);
  const step = lev.find(e => e.UID.value.startsWith('step.'));
  ok(step && step.DTSTART.params === ';VALUE=DATE' && step.DTSTART.value === '20270111' && step.DTEND?.params === ';VALUE=DATE' && step.DTEND.value === '20270112' && text(step.SUMMARY.value) === 'Fractions · 2B maths' && step.TRANSP?.value === 'TRANSPARENT', 'a syllabus day: all day, free');
  const opens = lev.find(e => e.UID.value.startsWith('opens.'));
  ok(opens && opens.DTSTART.value === '20270118T060000Z' && !opens.DTEND && text(opens.SUMMARY.value) === 'Opens: Decimals · 2B maths', 'content opening at 08:00 Athens, an instant');
  const due = lev.find(e => e.UID.value.startsWith(`due.${essay}`));
  ok(due && due.DTSTART.value === '20270115T150000Z' && text(due.SUMMARY.value) === 'Due: Essay: fractions, decimals; more · 2B maths' && due.SUMMARY.value.includes('decimals\\; more'), 'the due time of the work they hand in (text escaped)');
  ok(!lSum.some(s => s.includes('Draft quiz') || s.includes('Greek')), 'no draft, nothing of another class');
  const term = lev.find(e => text(e.SUMMARY.value) === 'Spring term');
  ok(term && term.DTSTART.value === '20270111' && term.DTEND.params === ';VALUE=DATE' && term.DTEND.value === '20270616' && text(term.CATEGORIES.value) === 'Term', 'the term: all-day, its end exclusive');
  ok(lSum.includes('2B trip, Delphi') && lSum.includes('Independence Day'), "the school's calendar and their class's own");
  const lExam = lev.find(e => e.UID.value.startsWith(`exam.${exam.id}@`));
  ok(lExam && lExam.DTSTART.value === '20270121T080000Z' && lExam.DTEND.value === '20270121T091500Z' && text(lExam.SUMMARY.value) === 'Exam: Fractions test' && text(lExam.LOCATION.value) === 'Room 3' && text(lExam.CATEGORIES.value) === 'Exams', 'the learner’s exam (S1-ASM): its time, and their own sitting’s length and room');
  const lOffice = lev.find(e => e.UID.value.startsWith('office.'));
  ok(lOffice && lOffice.DTSTART.value === '20270111T132000Z' && lOffice.DTEND.value === '20270111T134000Z' && text(lOffice.SUMMARY.value) === 'Office hours appointment' && text(lOffice.LOCATION.value) === 'Room 12' && text(lOffice.CATEGORIES.value) === 'Office hours', 'the office-hours slot booked for them (S1-OFF), without anyone’s name');
  ok(!/Kostas|Maria|Lena/.test(lr.body), 'no one’s name: not a classmate’s, not even their own');
  ok(new Set(lev.map(e => e.UID.value)).size === lev.length && lev.every(e => e.DTSTAMP.value.endsWith('Z')), 'UIDs unique; a DTSTAMP in UTC each');

  /* 3 · stable: the same UIDs later; the ETag ignores DTSTAMP; HEAD; the methods and addresses that are not */
  now += 3_600_000;
  const lr2 = await fetchFeed(lFeed.url);
  ok(eventsOf(lr2.body).map(e => e.UID.value).join() === lev.map(e => e.UID.value).join(), 'the same UIDs on every fetch');
  ok(lr2.headers.get('etag') === lr.headers.get('etag') && lr2.body !== lr.body, 'the same calendar, the same ETag (only DTSTAMP moved)');
  ok((await fetchFeed(lFeed.url, { etag: lr.headers.get('etag') })).status === 304, 'If-None-Match: 304');
  const head = await fetchFeed(lFeed.url, { method: 'HEAD' });
  ok(head.status === 200 && head.body === '', 'HEAD: the headers, no body');
  ok((await fetchFeed(lFeed.url, { method: 'POST' })).status === 405, 'POST: 405');
  ok((await fetchFeed(`${BASE}/${'A'.repeat(43)}.ics`)).status === 404 && (await fetchFeed(`${BASE}/short.ics`)).status === 404, 'an unknown address: 404');
  ok(data(await run('integ.get_feed_url', { tenantId }, 'l')).lastReadAt === iso(Date.UTC(2027, 0, 5, 10)), 'when a calendar app last fetched it (noted at most once an hour)');

  /* 4 · what it holds: kinds; a reset; the old address stops */
  const only = await run('integ.connect_calendar', { tenantId, kinds: ['lessons'] }, 'l');
  ok(code(only) === 'ok' && data(only).url === lFeed.url && data(only).kinds.join() === 'lessons', 'kinds: lessons only, the same address');
  const lessonsOnly = eventsOf((await fetchFeed(lFeed.url)).body);
  ok(lessonsOnly.every(e => e.UID.value.startsWith('lesson.')) && lessonsOnly.length === 4, `only the lessons: ${lessonsOnly.length}`);
  ok(code(await run('integ.connect_calendar', { tenantId, kinds: [] }, 'l')) === 'input.invalid', 'at least one kind');
  const reset = await run('integ.connect_calendar', { tenantId, kinds: [...CALENDAR_KINDS], reset: true }, 'l');
  ok(code(reset) === 'ok' && data(reset).url !== lFeed.url && data(reset).version === 2, 'a reset: a new address (version 2)');
  ok((await fetchFeed(lFeed.url)).status === 404 && (await fetchFeed(data(reset).url)).status === 200, 'the old address stops at once; the new one works');
  const lUrl = data(reset).url;

  /* 5 · others: the other class's learner, the teacher, the guardian, the staff */
  const feedOfPerson = async p => {
    const f = data(await run('integ.connect_calendar', { tenantId }, p, p === 'l' || p === 'm' || p === 'k' ? 'learner' : 'teacher'));
    const r = await fetchFeed(f.url);
    return { url: f.url, body: r.body, events: eventsOf(r.body), problems: bothProblems(r.body) };
  };
  const m = await feedOfPerson('m');
  ok(m.problems.length === 0 && summaries(m.events).includes('Greek A') && summaries(m.events).some(s => s.startsWith('Due: Greek letters')), "m: Greek A's lessons and work");
  ok(!/2B|Essay|Fractions|Delphi|Lena|Kostas/.test(m.body), "m: nothing of 2B, not its trip, nobody's name");
  ok(!m.events.some(e => /^(exam|office)\./.test(e.UID.value)), 'm: not 2B’s exam, nobody’s booking');
  const t = await feedOfPerson('t');
  const tSum = summaries(t.events);
  ok(t.problems.length === 0 && tSum.filter(s => s === '2B maths').length === 4 && tSum.some(s => s.startsWith('Due: Essay')) && !tSum.some(s => s.includes('Draft quiz')), 'the teacher: their lessons and the published work they set, no draft');
  ok(!/Lena|Kostas|Maria|Greek/.test(t.body), "the teacher: no learner's name, nothing of a class they do not teach");
  const tExam = t.events.find(e => e.UID.value.startsWith(`exam.${exam.id}@`));
  ok(tExam && tExam.DTEND.value === '20270121T090000Z' && text(tExam.LOCATION.value) === 'Room 12' && tSum.includes('Office hours appointment'), 'the teacher: the exam of the class they teach (its own length and room), the slot booked with them');
  const k = await feedOfPerson('k');
  const kExam = k.events.find(e => e.UID.value.startsWith(`exam.${exam.id}@`));
  ok(kExam && kExam.DTEND.value === '20270121T090000Z' && text(kExam.LOCATION.value) === 'Room 12' && !k.events.some(e => e.UID.value.startsWith('office.')), 'k (2B, no sitting yet): the exam’s date, its length and room; not l’s booking');
  const g = await feedOfPerson('g');
  const gSum = summaries(g.events);
  ok(g.problems.length === 0 && gSum.filter(s => s === 'Lena: 2B maths').length === 4, `the guardian: their ward's lessons, named: ${gSum.filter(s => s.startsWith('Lena')).length}`);
  ok(gSum.includes('Lena: Due: Essay: fractions, decimals; more · 2B maths'), "the guardian: the ward's due times (as on the guardian's board)");
  ok(gSum.includes('2B trip, Delphi') && gSum.includes('Spring term'), "the guardian: the ward's school calendar");
  const gExam = g.events.find(e => e.UID.value.startsWith(`exam.${exam.id}.`));
  ok(gExam && text(gExam.SUMMARY.value) === 'Lena: Exam: Fractions test' && gExam.DTEND.value === '20270121T091500Z' && gSum.includes('Lena: Office hours appointment'), "the guardian: the ward's exam as the ward sits it and the slot they booked for them, named");
  ok(!/Kostas|Maria|Greek|Fractions ·|Opens:/.test(g.body) && !g.events.some(e => /^(step|opens)\./.test(e.UID.value)), 'the guardian: nothing of another learner, no syllabus or openings (what a guardian reads)');
  const gLessonUids = g.events.filter(e => e.UID.value.startsWith('lesson.')).map(e => e.UID.value);
  ok(gLessonUids.every(u => !lev.some(e => e.UID.value === u)) && gLessonUids.every(u => !u.includes('.l@') && !u.includes('.l.')), "a ward's events have UIDs of their own, without the ward's id");
  const s = await feedOfPerson('s');
  ok(s.problems.length === 0 && s.events.length === 2 && summaries(s.events).sort().join() === 'Independence Day,Spring term', `the staff: the school's own calendar only: ${summaries(s.events).join()}`);

  /* 6 · the switches: schedule, school, calendar */
  await run('org.set_feature', { tenantId, feature: 'schedule', enabled: false }, 'o');
  const noSchedule = eventsOf((await fetchFeed(lUrl)).body);
  ok(!noSchedule.some(e => /^(lesson|step|opens)\./.test(e.UID.value)) && noSchedule.some(e => e.UID.value.startsWith('due.')), 'schedule off: no lessons, syllabus or openings; due times stay');
  await run('org.set_feature', { tenantId, feature: 'schedule', enabled: true }, 'o');
  await run('org.set_feature', { tenantId, feature: 'school', enabled: false }, 'o');
  ok(!eventsOf((await fetchFeed(lUrl)).body).some(e => e.UID.value.startsWith('period.')), 'school off: no school calendar');
  await run('org.set_feature', { tenantId, feature: 'school', enabled: true }, 'o');
  await run('org.set_feature', { tenantId, feature: 'exams', enabled: false }, 'o');
  const noExams = eventsOf((await fetchFeed(lUrl)).body);
  ok(!noExams.some(e => e.UID.value.startsWith('exam.')) && noExams.some(e => e.UID.value.startsWith('office.')), 'exams off: no exams; the rest stays');
  await run('org.set_feature', { tenantId, feature: 'exams', enabled: true }, 'o');
  await run('org.set_feature', { tenantId, feature: 'office', enabled: false }, 'o');
  const noOffice = eventsOf((await fetchFeed(lUrl)).body);
  ok(!noOffice.some(e => e.UID.value.startsWith('office.')) && noOffice.some(e => e.UID.value.startsWith('exam.')), 'office off: no office-hour bookings; the rest stays');
  await run('org.set_feature', { tenantId, feature: 'office', enabled: true }, 'o');
  await run('org.set_feature', { tenantId, feature: 'calendar', enabled: false }, 'o');
  ok((await fetchFeed(lUrl)).status === 404, 'calendar off: the address answers 404');
  ok(why(await run('integ.get_feed_url', { tenantId }, 'l')) === 'switched_off' && why(await run('integ.connect_calendar', { tenantId }, 'l')) === 'switched_off', 'calendar off: the operations are refused (switched_off)');
  await run('org.set_feature', { tenantId, feature: 'calendar', enabled: true }, 'o');
  ok((await fetchFeed(lUrl)).status === 200, 'on again: the same address works (the feeds stay)');

  /* 7 · the person's language */
  await run('comm.set_preferences', { locale: 'el' }, 'l');
  const el = await fetchFeed(lUrl);
  ok(bothProblems(el.body).length === 0 && summaries(eventsOf(el.body)).some(x => x.startsWith('Προθεσμία: Essay')) && el.body.includes('X-WR-CALNAME:Lyceum\\; Athens · Noema Academy'), 'in Greek, the learner’s language (the school’s names stay its own)');
  await run('comm.set_preferences', { locale: 'en' }, 'l');
  const enKeys = Object.keys(words.en);
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const absent = enKeys.filter(k => typeof words[loc][k] !== 'string' || !words[loc][k].trim());
    ok(!absent.length, `${loc}: every word of the feed (${absent.join(', ')})`);
    const rules = CALENDAR_RULES.filter(r => typeof words[loc][`inst.calendar.problem.${r}`] !== 'string');
    const states = FEED_STATES.filter(x => typeof words[loc][`inst.calendar.state.${x}`] !== 'string');
    const kinds = CALENDAR_KINDS.filter(x => typeof words[loc][`inst.calendar.kind.${x}`] !== 'string');
    const periods = PERIOD_KINDS.filter(x => typeof words[loc][`inst.calendar.period.${x}`] !== 'string');
    ok(!rules.length && !states.length && !kinds.length && !periods.length, `${loc}: every rule, state, kind and period has its words (${[...rules, ...states, ...kinds, ...periods].join(', ')})`);
  }

  /* 8 · disconnect; connect again; a person who leaves; another key; too many fetches */
  const off = await run('integ.disconnect_calendar', { tenantId }, 'l');
  ok(code(off) === 'ok' && data(off).state === 'disconnected' && !data(off).url && (await fetchFeed(lUrl)).status === 404, 'disconnected: no address, 404 (CalendarDisconnected)');
  const off2 = await run('integ.disconnect_calendar', { tenantId }, 'l');
  ok(code(off2) === 'ok' && off2.value.receipt.events.length === 0, 'disconnecting again changes nothing');
  const back = data(await run('integ.connect_calendar', { tenantId }, 'l'));
  ok(back.state === 'connected' && back.url !== lUrl && back.version === 3 && (await fetchFeed(back.url)).status === 200, 'connected again: a new address');
  await store.transact('o', tx => tx.tenancy.endMembership(tenantId, 'm', now));
  ok((await fetchFeed(m.url)).status === 404, 'a person who left the school: their address answers 404');
  const otherKey = { ...calDeps, sign: hmac(crypto.randomBytes(32)) };
  ok((await fetchFeed(back.url, { endpoint: calendarFeedEndpoint(otherKey) })).status === 404, 'another server key: 404');
  {
    const bus2 = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
    handleCalendarOperations(bus2, otherKey);
    const st = await bus2.call('integ.get_feed_url', { tenantId }, who('l'));
    ok(st.ok && st.value.data.state === 'key_changed' && !st.value.data.url, 'the key changed: state key_changed, no address');
    const renewed = await bus2.call('integ.connect_calendar', { tenantId }, who('l'));
    ok(renewed.ok && renewed.value.data.state === 'connected' && renewed.value.data.version === 4, 'connect makes a new address under the new key');
    await bus2.call('integ.connect_calendar', { tenantId }, who('l')).then(() => undefined);
  }
  const limited = calendarFeedEndpoint({ ...calDeps, limiter: memoryRateLimiter({ name: 'calendar_feeds', limit: 2, windowSec: 3600 }, clock) });
  const tries = [];
  for (let i = 0; i < 3; i++) tries.push((await fetchFeed(t.url, { endpoint: limited })).status);
  ok(tries.join() === '200,200,429', `too many fetches of one address: 429 (${tries.join()})`);
  {
    // S1-11: a client trying addresses is counted before any is looked up; an address that is none takes no counter
    let looked = 0;
    const counting = { ...calDeps, transact: (p, w) => { looked++; return calDeps.transact(p, w); } };
    const byClient = calendarFeedEndpoint({
      ...counting,
      limiter: memoryRateLimiter({ name: 'calendar_feeds', limit: 1000, windowSec: 3600 }, clock),
      clientLimiter: memoryRateLimiter({ name: 'calendar_clients', limit: 3, windowSec: 3600 }, clock),
      clientOf: r => r.headers.get('x-test-client') ?? 'unknown',
    });
    const guess = i => byClient(new Request(`${BASE}/${String.fromCharCode(65 + i).repeat(43)}.ics`, { headers: { 'x-test-client': '198.51.100.9' } }));
    const st = [];
    for (let i = 0; i < 5; i++) st.push((await guess(i)).status);
    ok(st.join() === '404,404,404,429,429' && looked === 3, `S1-11: one client guessing addresses: 429 before the database (${st.join()}, ${looked} lookups)`);
    const other = await byClient(new Request(t.url, { headers: { 'x-test-client': '203.0.113.1' } }));
    ok(other.status === 200, 'S1-11: … another client is not held up');
    // S1-R2-02: misses (addresses that are none) per client, and from everyone: once everyone's are spent, only a client that
    // missed is refused; a calendar app with good addresses still gets its feeds, so the fallback cannot lock everyone out
    {
      const byMiss = calendarFeedEndpoint({
        ...calDeps,
        missLimiter: memoryRateLimiter({ name: 'calendar_misses', limit: 2, windowSec: 3600 }, clock),
        allMisses: memoryRateLimiter({ name: 'calendar_all_misses', limit: 3, windowSec: 3600, maxKeys: 1 }, clock),
        clientOf: r => r.headers.get('x-test-client') ?? 'unknown',
      });
      const miss = (who, i) => byMiss(new Request(`${BASE}/${String.fromCharCode(70 + i).repeat(43)}.ics`, { headers: { 'x-test-client': who } }));
      const a = [];
      for (let i = 0; i < 3; i++) a.push((await miss('192.0.2.1', i)).status);
      ok(a.join() === '404,404,429', `S1-R2-02: a client past its own misses is refused before any look-up (${a.join()})`);
      const b = [(await miss('192.0.2.2', 0)).status, (await miss('192.0.2.2', 1)).status];
      ok(b.join() === '404,429', `S1-R2-02: everyone's misses spent: a client that missed is refused (${b.join()})`);
      const good = await byMiss(new Request(t.url, { headers: { 'x-test-client': '192.0.2.3' } }));
      ok(good.status === 200, 'S1-R2-02: … a client that never missed still gets its feed');
    }
    // S1-12: no key in production: no address made, none answered
    const keyless = { ...calDeps, sign: null };
    ok((await fetchFeed(t.url, { endpoint: calendarFeedEndpoint(keyless) })).status === 503, 'S1-12: no calendar key: the feeds answer 503, never a 404 a calendar app would drop');
    const bus3 = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
    handleCalendarOperations(bus3, keyless);
    const refusedNoKey = await bus3.call('integ.connect_calendar', { tenantId }, who('l'));
    ok(!refusedNoKey.ok && refusedNoKey.error.code === 'dependency.unavailable', `S1-12: … and no address is made (${refusedNoKey.ok ? 'ok' : refusedNoKey.error.code})`);
  }

  /* 9 · events, audit */
  const ops = ['integ.connect_calendar', 'integ.disconnect_calendar'];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  const evs = await all();
  ok(named.length === 2 && named.every(type => evs.some(e => e.type === type)), 'each of their events in the catalogue was emitted');
  {
    const Ajv2020 = require(path.join(ROOT, 'node_modules/ajv/dist/2020.js')).default;
    const ajv = new Ajv2020({ strict: true });
    const mine = catalog.filter(e => named.includes(e.type));
    ok(mine.every(e => e.schema.required?.length), 'their schemas name the fields of their data');
    const checks = new Map(mine.map(e => [e.type, ajv.compile(e.schema)]));
    const bad = evs.filter(e => checks.has(e.type) && !checks.get(e.type)(e.data));
    ok(!bad.length, 'every event emitted passes its schema: ' + bad.map(e => `${e.type} ${JSON.stringify(e.data)}`).join('; '));
    const resets = evs.filter(e => e.type === 'noema.integ.CalendarConnected.v1' && e.data.reset);
    ok(resets.length >= 1, 'a reset says so in its event');
  }
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change is audited');
  ok(audit.some(r => r.action === 'integ.connect_calendar' && r.outcome === 'denied' && r.reasons.join() === 'not_a_person'), 'an agent refused is on record');
  const secrets = [lFeed.url, lUrl, back.url, t.url, g.url].map(tokenOf);
  const kept = JSON.stringify([evs, audit]);
  ok(!secrets.some(x => kept.includes(x)), 'no address in an event or the audit');

  console.log(`ics_feed: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
