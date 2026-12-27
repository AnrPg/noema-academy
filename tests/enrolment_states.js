#!/usr/bin/env node
// Gate of plan S1-ENR (docs/adr/077): applications and the waitlist, the enrolment lifecycle as a state machine and the
// student record over the operation bus, in memory. Families apply online to an open intake; the office offers a place,
// waitlists or declines, each with a reason; when a place frees up (a withdrawal, an offer that runs out) the first on the
// waitlist is offered it. An enrolment is suspended, resumed, withdrawn, graduated, transferred, moved to another section
// and archived, each with a reason; a change the lifecycle does not allow is refused with a reason in plain words (en, el,
// ru, de, fr). The record's details, accommodations (structured: extra time, larger text, a reader … each saying what of
// the measured skill it may change) and individual plan are sealed in the store and shown only to the people each part is
// for; guardians are linked; the history says who changed what and why. The tenant's switch `enrolment`. Every command
// emits its event (ids only) and is audited.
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
  const { handleEnrolmentLifeOperations, readAccommodations } = await src('features/enrolment/application/life.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { ENROL_RULES } = await src('contracts/enrolment.ts');
  const { measurementFlags, accommodationsOn } = await src('features/enrolment/domain/record.ts');
  const { transition, allowedActions } = await src('features/enrolment/domain/lifecycle.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 0, 11, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => require('crypto').randomBytes(k);
  const cipher = ephemeralCipher();
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleEnrolmentLifeOperations(bus, { ...deps, random, cipher });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleMemberOperations(bus, deps);
  handleUnitRoleOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });

  const who = (id, kind = 'teacher') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const all = async () => (await outbox.pending(10000)).map(r => r.event);
  const commands = new Set(defaultRegistry().list().filter(d => d.kind === 'command').map(d => d.name));
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await call(op, input, asker);
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const data = r => (r.ok ? r.value.data : null);
  const arb = (comp, loc) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];

  /* a school: owner o; t teaches 2B and 2C (Lower school), u teaches 3A (Upper school); s works in the office; k is a
     teacher who also holds the school's own role "Learning support"; l and m learn in 2B; g is l's mother */
  const tenantId = 'tn_school01';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      { id: tenantId, kind: 'school', name: 'Lyceum', country: 'GR', status: 'active', enabled: true, maxMembers: 3000, structure: 'units', createdBy: 'o', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['k', 'teacher'],
    ['s', 'staff'],
    ['g', 'guardian'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2b = data(await call('class.create_space', { tenantId, title: '2B' }, 't')).id;
  const c2c = data(await call('class.create_space', { tenantId, title: '2C' }, 't')).id;
  const c3a = data(await call('class.create_space', { tenantId, title: '3A' }, 'u')).id;
  const root = data(await call('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum' }, 'o')).id;
  const lower = data(await call('org.create_unit', { tenantId, parentId: root, kind: 'section', name: 'Lower school' }, 'o')).id;
  const upper = data(await call('org.create_unit', { tenantId, parentId: root, kind: 'section', name: 'Upper school' }, 'o')).id;
  for (const [parentId, classId, name] of [
    [lower, c2b, '2B'],
    [lower, c2c, '2C'],
    [upper, c3a, '3A'],
  ])
    await call('org.create_unit', { tenantId, parentId, kind: 'class', name, classId }, 'o');
  const inv = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c2b }, 't'));
  for (const p of ['l', 'm']) await call('enrol.accept_invitation', { code: inv.code }, p);
  const support = data(await call('iam.define_role', { tenantId, name: 'Learning support', actions: ['record.support', 'learner.view'] }, 'o')).id;
  ok(code(await call('iam.assign_role', { tenantId, unitId: root, personId: 'k', role: support }, 'o')) === 'ok', 'setup: a school with two parts, three classes, l and m in 2B, k in Learning support');
  // the office (staff) invites learners, into any class, as the database lets it; never a teacher (S1-ENR, docs/adr/077)
  const byOffice = await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c3a }, 's');
  ok(code(byOffice) === 'ok' && byOffice.value.data.createdBy === 's', 'the office invites a learner into a class it does not teach');
  ok(why(await call('enrol.create_invitation', { tenantId, role: 'teacher' }, 's')) === 'not_allowed', 'the office invites no teacher');
  ok(code(await call('enrol.revoke_invitation', { tenantId, invitationId: byOffice.value.data.id }, 's')) === 'ok', 'and takes its invitation back');
  const enrolmentOf = async p => (await store.transact('o', tx => tx.enrolment.myEnrolments(tenantId))) && (await store.transact(p, tx => tx.enrolment.myEnrolments(tenantId)))[0];
  const eL = await enrolmentOf('l');
  const eM = await enrolmentOf('m');
  ok(eL?.unitId && eL.state === 'active' && eL.revision === 1, 'an enrolment counts in its class’s unit, active at revision 1');

  /* 1 · intakes */
  ok(code(await run('enrol.set_intake', { tenantId, name: 'Year 2, 2027', unitId: lower, places: 3, open: true }, 't')) === 'auth.forbidden', 'a teacher opens no intake');
  ok(why(await run('enrol.set_intake', { tenantId, name: 'Nowhere', places: 3, open: true }, 's')) === 'no_target', 'an intake admits to a part of the school or a class (no_target)');
  const set = await run('enrol.set_intake', { tenantId, name: 'Year 2, 2027', unitId: lower, places: 3, open: true, offerDays: 7 }, 's');
  const intake = data(set)?.intake;
  ok(intake && intake.taken === 2 && intake.free === 1 && intake.waiting === 0, 'the office opens an intake for the Lower school: 3 places, 2 taken by l and m, 1 free (IntakeSet)');
  const family = data(await run('enrol.list_intakes', { tenantId }, 'f1'));
  ok(family?.intakes.length === 1 && family.intakes[0].taken === undefined, 'a family (not a member) sees the open intake, without the counts');
  ok(code(await run('enrol.list_intakes', { tenantId: 'tn_nowhere1' }, 'f1')) === 'state.not_found', '… and no tenant that does not exist');

  /* 2 · applications */
  const details = name => ({ learner: { name, dateOfBirth: '2019-05-02' }, guardian: { name: `${name}’s mother`, relationship: 'parent', email: 'family@example.org' } });
  ok(why(await run('enrol.submit_application', { tenantId, intakeId: intake.id, details: { learner: { name: 'X', dateOfBirth: '2019-02-31' }, guardian: { name: 'Y', relationship: 'parent' } } }, 'f1')) === 'details_invalid', 'a date that is no date is refused (details_invalid)');
  const apps = [];
  for (const [f, name] of [
    ['f1', 'Anna'],
    ['f2', 'Boris'],
    ['f3', 'Chloe'],
  ]) {
    const r = await run('enrol.submit_application', { tenantId, intakeId: intake.id, details: details(name) }, f);
    apps.push(data(r));
    now += 1000;
  }
  ok(apps.every(a => a?.status === 'submitted'), 'three families apply online (ApplicationSubmitted)');
  const sealedApp = await store.transact('s', tx => tx.enrolment.application(tenantId, apps[0].id));
  ok(sealedApp && !sealedApp.detailsSealed.includes('Anna') && sealedApp.detailsSealed.startsWith('fe1.'), 'the store keeps the details sealed: no name in it');
  ok(data(await run('enrol.list_applications', { tenantId }, 't'))?.applications.length === 0, 'a teacher sees no application');
  ok(code(await run('enrol.decide_application', { tenantId, applicationId: apps[0].id, decision: 'offer', reason: 'Sibling here', revision: 1 }, 't')) === 'state.not_found', '… nor finds one to decide');
  ok(why(await run('enrol.decide_application', { tenantId, applicationId: apps[0].id, decision: 'offer', reason: 'Sibling at the school', classId: c3a, revision: 1 }, 's')) === 'class_outside', 'an offer into a class outside the intake’s part of the school is refused');
  const offered = data(await run('enrol.decide_application', { tenantId, applicationId: apps[0].id, decision: 'offer', reason: 'Sibling at the school', classId: c2b, revision: 1 }, 's'));
  ok(offered?.status === 'offered' && offered.offer?.code && offered.reason === 'Sibling at the school', 'the office offers Anna the free place in 2B, with a reason (ApplicationDecided)');
  const noPlace = await run('enrol.decide_application', { tenantId, applicationId: apps[1].id, decision: 'offer', reason: 'Next', revision: 1 }, 's');
  ok(why(noPlace) === 'no_place' && /waitlist/.test(noPlace.error.message), 'no place left: the offer is refused, in plain words (waitlist instead)');
  for (const a of apps.slice(1)) await run('enrol.decide_application', { tenantId, applicationId: a.id, decision: 'waitlist', reason: 'No place yet', revision: 1 }, 's');
  const line = data(await run('enrol.list_applications', { tenantId, intakeId: intake.id, status: 'waitlisted' }, 's'))?.applications;
  ok(line?.map(a => `${a.details.learner.name}:${a.waitlistPosition}`).join() === 'Boris:1,Chloe:2', 'the waitlist in the order they joined it, with their places');
  ok(why(await run('enrol.decide_application', { tenantId, applicationId: apps[1].id, decision: 'waitlist', reason: 'Again', revision: 2 }, 's')) === 'already_waitlisted', 'on the waitlist once');
  const mine = data(await run('enrol.list_applications', { tenantId, mine: true }, 'f1'))?.applications;
  ok(mine?.length === 1 && mine[0].offer?.code === offered.offer.code && mine[0].reason === undefined, 'the family sees its own application and the offer’s code, not the school’s note');
  ok(data(await run('enrol.list_applications', { tenantId, mine: true }, 'f2'))?.applications.map(a => a.id).join() === apps[1].id, 'each family only its own');
  const anna = await call('enrol.accept_invitation', { code: offered.offer.code }, 'p_anna');
  ok(code(anna) === 'ok', 'Anna accepts the offer');
  const annaApp = data(await run('enrol.list_applications', { tenantId, mine: true }, 'f1'))?.applications[0];
  ok(annaApp?.status === 'enrolled' && annaApp.learnerId === 'p_anna' && annaApp.enrolmentId === data(anna).enrolmentId, 'the application is enrolled and names the learner and the enrolment');
  const eAnna = await enrolmentOf('p_anna');
  ok(eAnna?.applicationId === apps[0].id && eAnna.classId === c2b, 'her enrolment in 2B names its application');

  /* 3 · the lifecycle: a place frees up, the first on the waitlist is offered it */
  const withdrawn = await run('enrol.withdraw', { tenantId, enrolmentId: eM.id, reason: 'The family moves abroad', revision: 1 }, 's');
  ok(data(withdrawn)?.enrolment.state === 'withdrawn' && data(withdrawn).enrolment.until && data(withdrawn).change.reason === 'The family moves abroad', 'm is withdrawn, with a reason (EnrolmentWithdrawn)');
  ok(data(withdrawn)?.offered?.join() === apps[1].id, '… the freed place goes to Boris, first on the waitlist (WaitlistPromoted)');
  ok(data(await run('enrol.list_applications', { tenantId, mine: true }, 'f2'))?.applications[0].status === 'offered', 'Boris’s family sees the offer');
  ok(code(await run('enrol.withdraw', { tenantId, enrolmentId: eL.id, reason: 'x', revision: 1 }, 't')) === 'auth.forbidden', 'a teacher changes no enrolment');
  ok(why(await run('enrol.suspend', { tenantId, enrolmentId: eL.id, reason: 'x', revision: 9 }, 's')) === 'state.stale_revision', 'a stale revision is refused');
  ok(code(await run('enrol.suspend', { tenantId, enrolmentId: eL.id, revision: 1 }, 's')) === 'input.invalid', 'a change without a reason is refused');
  ok(why(await run('enrol.suspend', { tenantId, enrolmentId: eL.id, reason: 'Hospital', until: new Date(now - DAY).toISOString(), revision: 1 }, 's')) === 'until_past', 'a suspension ends in the future');
  const susp = data(await run('enrol.suspend', { tenantId, enrolmentId: eL.id, reason: 'Hospital stay', until: new Date(now + 14 * DAY).toISOString(), revision: 1 }, 's'));
  ok(susp?.enrolment.state === 'suspended' && susp.enrolment.suspendedUntil && susp.enrolment.allowed.join() === 'resume,withdraw', 'l is suspended for two weeks (EnrolmentSuspended); resume and withdraw are what it allows now');
  const grad = await run('enrol.graduate', { tenantId, enrolmentId: eL.id, reason: 'Done', revision: 2 }, 's');
  ok(why(grad) === 'suspended_first' && /resume it first/.test(grad.error.message) && grad.error.params.state === 'suspended', 'graduating a suspended learner is refused: resume first, in plain words');
  ok(why(await run('enrol.suspend', { tenantId, enrolmentId: eL.id, reason: 'Again', revision: 2 }, 's')) === 'already_suspended', 'suspended once');
  ok(data(await run('enrol.resume', { tenantId, enrolmentId: eL.id, reason: 'Recovered', revision: 2 }, 's'))?.enrolment.state === 'active', 'resumed (EnrolmentChanged)');
  ok(why(await run('enrol.archive', { tenantId, enrolmentId: eL.id, reason: 'Tidy', revision: 3 }, 's')) === 'still_running', 'a running enrolment is not archived (still_running)');
  ok(why(await run('enrol.change_section', { tenantId, enrolmentId: eL.id, reason: 'x', toClassId: c2b, revision: 3 }, 's')) === 'same_class', 'not into the class they are in');
  ok(why(await run('enrol.change_section', { tenantId, enrolmentId: eL.id, reason: 'x', toClassId: c3a, revision: 3 }, 's')) === 'other_part', 'a change of section stays in one part of the school (transfer instead)');
  const moved = data(await run('enrol.change_section', { tenantId, enrolmentId: eL.id, reason: 'Timetable clash with music', toClassId: c2c, revision: 3 }, 's'));
  ok(moved?.enrolment.state === 'moved' && moved.next?.classId === c2c && moved.next.previousId === eL.id && moved.next.state === 'active', 'l moves from 2B to 2C: this enrolment ends as moved, a new one continues it');
  const transferred = data(await run('enrol.transfer', { tenantId, enrolmentId: moved.next.id, reason: 'Moves up', toClassId: c3a, revision: 1 }, 's'));
  ok(transferred?.enrolment.state === 'transferred' && transferred.next?.classId === c3a, '… then transfers to 3A in the Upper school (EnrolmentTransferred)');
  ok(transferred?.offered?.join() === apps[2].id, '… which frees a place in the Lower school: Chloe, next in line, is offered it');
  ok(why(await run('enrol.transfer', { tenantId, enrolmentId: transferred.next.id, reason: 'x', revision: 1 }, 's')) === 'no_target', 'a transfer says where to');
  const archived = data(await run('enrol.archive', { tenantId, enrolmentId: eL.id, reason: 'End of the year', revision: 4 }, 's'));
  ok(archived?.enrolment.state === 'archived' && archived.enrolment.allowed.length === 0, 'an ended enrolment is archived (EnrolmentArchived) and allows nothing more');
  ok(why(await run('enrol.resume', { tenantId, enrolmentId: eL.id, reason: 'x', revision: 5 }, 's')) === 'archived', 'nothing changes an archived one');
  ok(why(await run('enrol.suspend', { tenantId, enrolmentId: eM.id, reason: 'x', revision: 2 }, 's')) === 'ended', 'nor an ended one but archiving');
  // the state machine itself: every pair of state and action, refused with a rule or allowed
  const STATES = ['active', 'suspended', 'withdrawn', 'graduated', 'transferred', 'moved', 'archived'];
  const ACTIONS = ['suspend', 'resume', 'withdraw', 'graduate', 'transfer', 'change_section', 'archive'];
  const table = STATES.map(s => ACTIONS.map(a => (transition({ state: s, role: 'learner' }, a, 'r').ok ? '✓' : '·')).join('')).join(' ');
  ok(table === '✓·✓✓✓✓· ·✓✓···· ······✓ ······✓ ······✓ ······✓ ·······', `the lifecycle’s table (${table})`);
  ok(STATES.every(s => ACTIONS.every(a => { const t = transition({ state: s, role: 'learner' }, a, 'r'); return t.ok || (ENROL_RULES.includes(t.rule) && t.message.length > 10); })), 'every refusal names its rule and says why');
  ok(!transition({ state: 'active', role: 'teacher' }, 'withdraw', 'r').ok && allowedActions({ state: 'active', role: 'learner' }).length === 5, 'only a learner’s enrolment has the lifecycle');
  // the history
  const hist = data(await run('enrol.get_history', { tenantId, personId: 'l' }, 'l'));
  ok(hist?.enrolments.map(e => e.state).join() === 'archived,transferred,active' && hist.changes.map(c => c.action).join() === 'suspend,resume,change_section,transfer,archive', 'l sees their enrolments and every change, oldest first');
  ok(hist?.changes.every(c => c.reason && c.changedBy === 's'), '… each with who changed it and why');
  const rawChanges = await store.transact('l', tx => tx.enrolment.changes(tenantId, 'l'));
  ok(rawChanges.every(c => !c.reasonSealed.includes('Hospital') && c.reasonSealed.startsWith('fe1.')), 'the reasons are sealed in the store');
  ok(code(await run('enrol.get_history', { tenantId, personId: 'l' }, 'm')) === 'auth.forbidden', 'another learner does not see it');

  /* 4 · offers that run out, an offer taken back */
  now += 8 * DAY;
  const promote = data(await run('enrol.promote_from_waitlist', { tenantId, intakeId: intake.id }, 's'));
  ok(promote?.lapsed.join() === [apps[1].id, apps[2].id].join() && promote.offered.length === 0 && promote.free === 2, 'after 7 days Boris’s and Chloe’s offers ran out (lapsed): two places free, nobody waiting');
  ok(why(await run('enrol.decide_application', { tenantId, applicationId: apps[1].id, decision: 'offer', reason: 'x', revision: 4 }, 's')) === 'application_closed', 'a lapsed application takes no more decisions');
  const dora = data(await run('enrol.submit_application', { tenantId, intakeId: intake.id, details: details('Dora') }, 'f4'));
  const doraOffer = data(await run('enrol.decide_application', { tenantId, applicationId: dora.id, decision: 'offer', reason: 'Place free', revision: 1 }, 's'));
  const back = data(await run('enrol.decide_application', { tenantId, applicationId: dora.id, decision: 'decline', reason: 'Family chose another school', revision: doraOffer.revision }, 's'));
  ok(back?.status === 'declined', 'the office takes an offer back (declined)');
  ok(code(await call('enrol.accept_invitation', { code: doraOffer.offer.code }, 'p_dora')) === 'input.constraint', '… and its code no longer works');
  ok(code(await run('enrol.set_intake', { tenantId, intakeId: intake.id, places: 4, open: false, revision: 1 }, 's')) === 'ok', 'the office closes the intake');
  ok(why(await run('enrol.submit_application', { tenantId, intakeId: intake.id, details: details('Emil') }, 'f5')) === 'state.not_found', 'a closed intake is not there for a family');

  /* 5 · the record */
  const L = 'p_anna';
  await run('enrol.link_guardian', { tenantId, learnerId: L, guardianId: 'g', contact: { name: 'Eleni P.', phone: '+30 210 000 0000' }, relationship: 'parent' }, 's');
  ok(why(await run('enrol.link_guardian', { tenantId, learnerId: L, guardianId: 't', contact: { name: 'T' }, relationship: 'parent' }, 's')) === 'guardian_unknown', 'a guardian is a member who is a guardian');
  const det = await run('enrol.update_record', { tenantId, personId: L, part: 'details', details: { legalName: 'Anna Papadopoulou', dateOfBirth: '2019-05-02', homeLanguages: ['Greek', 'Albanian'], emergencyContacts: [{ name: 'Eleni', phone: '+30 210 000 0000' }] }, revision: 0 }, 's');
  ok(data(det)?.details?.value.legalName === 'Anna Papadopoulou' && data(det).writable.join() === 'details,guardians', 'the office keeps the details (StudentRecordUpdated)');
  ok(code(await run('enrol.update_record', { tenantId, personId: L, part: 'accommodations', accommodations: [{ kind: 'reader' }], revision: 0 }, 's')) === 'auth.forbidden', '… not the accommodations');
  ok(why(await run('enrol.update_record', { tenantId, personId: L, part: 'accommodations', accommodations: [{ kind: 'extra_time' }], revision: 0 }, 'k')) === 'accommodation_invalid', 'extra time needs its amount (accommodation_invalid)');
  const acc = data(await run('enrol.update_record', { tenantId, personId: L, part: 'accommodations', accommodations: [{ kind: 'extra_time', extraTimePercent: 25 }, { kind: 'reader', appliesTo: ['exams'], basis: 'Report of 2026-10' }, { kind: 'larger_text', textScalePercent: 150 }], revision: 0 }, 'k'));
  ok(acc?.accommodations?.value.length === 3 && acc.accommodations.value.every(a => /^ac_/.test(a.id)), 'support staff (a role given at the school) record three accommodations (StudentRecordUpdated)');
  const plan = data(await run('enrol.update_record', { tenantId, personId: L, part: 'plan', plan: { kind: 'learning_support', needs: 'Reading fluency', goals: [{ text: 'Reads a page aloud', by: '2027-06-30' }], strategies: ['Paired reading'] }, revision: 0 }, 'k'));
  ok(plan?.plan?.audience === 'support', 'the individual plan, for support staff only');
  const asTeacher = data(await run('enrol.get_record', { tenantId, personId: L }, 't'));
  ok(asTeacher && asTeacher.readable.join() === 'accommodations' && !asTeacher.details && !asTeacher.plan && asTeacher.accommodations.value.length === 3, 'her teacher reads the accommodations, not the details nor the plan');
  await run('enrol.update_record', { tenantId, personId: L, part: 'plan', plan: plan.plan.value, audience: 'teachers', revision: 1 }, 'k');
  ok(data(await run('enrol.get_record', { tenantId, personId: L }, 't'))?.plan?.value.needs === 'Reading fluency', 'shared with the teachers, they read the plan too');
  const asGuardian = data(await run('enrol.get_record', { tenantId, personId: L }, 'g'));
  ok(asGuardian?.details?.value.legalName && asGuardian.guardians[0].contact.name === 'Eleni P.' && asGuardian.writable.length === 0, 'her mother (linked) reads the record and changes nothing');
  ok(code(await run('enrol.get_record', { tenantId, personId: L }, 'u')) === 'auth.forbidden', 'a teacher who does not teach her sees nothing');
  ok(why(await run('enrol.update_record', { tenantId, personId: L, part: 'details', details: { legalName: 'A' }, revision: 0 }, 's')) === 'state.stale_revision', 'a part changes at its revision');
  const sealedAcc = await store.transact('o', tx => tx.enrolment.recordPart(tenantId, L, 'accommodations'));
  ok(sealedAcc && !sealedAcc.sealed.includes('reader') && !sealedAcc.sealed.includes('extra'), 'the accommodations are sealed in the store');
  // for exams (S1-ASM): what applies on a day and what changes what is measured
  const read = await store.transact('t', tx => readAccommodations(tx, cipher, tenantId, L));
  const inExam = accommodationsOn(read.accommodations, '2027-02-01', 'exams');
  const flags = measurementFlags(inExam, ['reading']);
  ok(flags.length === 3 && flags.filter(f => f.changesWhatIsMeasured).map(f => f.accommodation.kind).join() === 'reader', 'a reading test: the reader changes what is measured, extra time and larger text do not');
  ok(measurementFlags(inExam, ['speed']).filter(f => f.changesWhatIsMeasured).map(f => f.accommodation.kind).join() === 'extra_time', 'a timed test: extra time does');

  /* 6 · the switch, and a server without its key */
  await run('org.set_feature', { tenantId, feature: 'enrolment', enabled: false }, 'o');
  ok(why(await run('enrol.get_record', { tenantId, personId: L }, 's')) === 'switched_off', 'off: refused (switched_off)');
  await run('enrol.set_intake', { tenantId, intakeId: intake.id, places: 4, open: true, revision: 2 }, 'o');
  ok(why(await run('enrol.submit_application', { tenantId, intakeId: intake.id, details: details('Emil') }, 'f5')) !== 'ok', '… and no family applies');
  await run('org.set_feature', { tenantId, feature: 'enrolment', enabled: true }, 'o');
  ok(data(await run('enrol.get_record', { tenantId, personId: L }, 's'))?.details?.value.legalName === 'Anna Papadopoulou', 'on again: the data is all there');
  ok(code(await run('enrol.set_intake', { tenantId, intakeId: intake.id, places: 4, open: true, revision: 2 }, 's')) === 'ok', 'reopened');
  ok(code(await run('enrol.submit_application', { tenantId, intakeId: intake.id, details: details('Emil') }, 'f5')) === 'ok', '… families apply again');
  const keyless = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleEnrolmentLifeOperations(keyless, { ...deps, random, cipher: null });
  const nk = await keyless.call('enrol.get_record', { tenantId, personId: L }, who('s'));
  ok(code(nk) === 'dependency.unavailable' && why(nk) === 'no_key', 'a server without the record keys opens no record (no_key)');

  /* every command emits its event, of the type the catalogue names; ids only; audited; every rule has its words */
  const ops = ['enrol.set_intake', 'enrol.submit_application', 'enrol.decide_application', 'enrol.promote_from_waitlist', 'enrol.suspend', 'enrol.resume', 'enrol.withdraw', 'enrol.transfer', 'enrol.change_section', 'enrol.archive', 'enrol.update_record', 'enrol.link_guardian'];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const graduate = data(await run('enrol.graduate', { tenantId, enrolmentId: transferred.next.id, reason: 'Finished', revision: 1 }, 's'));
  ok(graduate?.enrolment.state === 'graduated' && emitted.get('enrol.graduate') > 0, 'l graduates from 3A (StudentGraduated)');
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ['IntakeSet', 'ApplicationSubmitted', 'ApplicationDecided', 'WaitlistPromoted', 'EnrolmentSuspended', 'EnrolmentChanged', 'EnrolmentWithdrawn', 'StudentGraduated', 'EnrolmentTransferred', 'EnrolmentArchived', 'StudentRecordUpdated', 'GuardianLinked'].map(x => catalog.find(e => e.name === x)?.type);
  ok(named.every(t => t && types.has(t)), 'each event was emitted: ' + named.filter(t => !types.has(t)).join(', '));
  const leaky = (await all()).filter(e => /enrol/.test(e.type) && JSON.stringify(e.data).match(/Anna|Boris|Chloe|Dora|Emil|Hospital|abroad|Reading|reader|Eleni|example\.org/));
  ok(!leaky.length, 'the events carry ids, not names, reasons or needs: ' + leaky.map(e => e.type).join());
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 2000 }));
  // (a family that is not a member yet leaves no entry in the tenant's chain: inst.audit_append; its application is the record)
  const audited = ops.filter(op => op !== 'enrol.submit_application');
  ok(audited.every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change of a member is audited: ' + audited.filter(op => !audit.some(r => r.action === op && r.outcome === 'ok')).join(', '));
  ok(audit.some(r => r.action === 'enrol.graduate' && r.outcome === 'denied' && r.reasons.join() === 'suspended_first'), 'a refusal by the lifecycle is audited with its rule');
  for (const loc of LOCS) {
    const cat = arb('inst-enrol', loc);
    const absent = ENROL_RULES.filter(r => typeof cat[`inst.enrol.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of enrolment has its words (${absent.join(', ')})`);
    const msg = new IMF(cat['inst.enrol.problem.application_closed'], loc).format({ status: 'lapsed' });
    ok(typeof msg === 'string' && msg.length > 20, `${loc}: a refusal reads in plain words: ${msg}`);
  }

  console.log(`enrolment_states: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
