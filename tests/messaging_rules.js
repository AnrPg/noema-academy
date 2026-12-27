#!/usr/bin/env node
// Gate of plan TH1-COMM (docs/adr/082): a school's announcements and conversations over the operation bus, in memory.
// Announcements go to the school, a unit (S1-HIER: the unit and every unit below it, by a role given there) or a class, to
// its staff, learners and/or their guardians; sent now or scheduled, a scheduled one changed or cancelled until it goes,
// then sent by the worker as its author; each recipient is told through TH1-NOT. Conversations keep docs/SOCIAL.md (4000
// characters, 30 a minute, anyone may answer) and the institution's rules: a message to a learner under 18 follows the
// school's and the guardians' rules (the acceptance of the plan), the rule in force comes back with the conversation, a
// guardian reads their ward's conversations with staff by default (opt-out per guardian), and any hour is fine. The
// tenant's switch `comm`. Every command emits its event and is audited; every refusal has its words in five languages.
// An agent's message, announcement or scheduled announcement waits in the oversight queue for a person (review S2-07).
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
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleNotifyOperations } = await src('features/communication/application/notify.ts');
  const { handleMessagingOperations, publishDueAnnouncements } = await src('features/communication/application/messaging.ts');
  const { oversightGuard, decideOversight, handleOversightOperations } = await src('features/compliance/application/audit.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryDueAnnouncements } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { COMM_RULES, COMM_LIMITS } = await src('contracts/messaging.ts');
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
  // the server's human oversight (docs/adr/024), as the API wires it: an agent's message waits for a person (S2-07)
  const bus = createOperationBus({ registry, clock: { now: clock }, newId: () => `op${++n}`, guard: oversightGuard(deps) });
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
  handleNotifyOperations(bus, { ...deps, vapidPublicKey: null });
  handleMessagingOperations(bus, deps);
  handleOversightOperations(bus, deps);
  const worker = { ...deps, due: memoryDueAnnouncements(store) };

  const who = id => ({ principal: { id, kind: 'person', scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);
  const commands = new Set(
    registry
      .list()
      .filter(d => d.kind === 'command')
      .map(d => d.name),
  );
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await call(op, input, asker);
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const data = r => (r.ok ? r.value.data : null);
  const arb = (comp, loc) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];
  const refusals = new Set();
  const refused = (r, rule, what) => {
    if (!r.ok && r.error.params?.rule) refusals.add(r.error.params.rule);
    ok(why(r) === rule, `${what} (got ${why(r)})`);
  };

  /* a school: o owns it; t teaches 2B (l, under 18, whose guardian is g; a, an adult), u teaches Greek A (m, under 18,
     whose guardian is k); s works in the office; d is a teacher who heads maths; e is a second guardian of l */
  const tenantId = 'tn_lyceum2';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      {
        id: tenantId,
        kind: 'school',
        name: 'Lyceum',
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
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['d', 'teacher'],
    ['s', 'staff'],
    ['g', 'guardian'],
    ['e', 'guardian'],
    ['k', 'guardian'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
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
    ok(
      code(await call('iam.add_relation', { tenantId, kind: 'guardian_of', from: g, to: w }, 'o')) === 'ok',
      `${g} is the guardian of ${w}`,
    );
  // the tree (S1-HIER): the school, maths with 2B, languages with Greek A; d heads maths with a role that may announce
  const mk = async (parentId, kind, name, extra = {}) =>
    data(await call('org.create_unit', { tenantId, ...(parentId ? { parentId } : {}), kind, name, ...extra }, 'o'));
  const root = await mk(null, 'school', 'Lyceum');
  const maths = await mk(root.id, 'department', 'Mathematics');
  const lang = await mk(root.id, 'department', 'Languages');
  await mk(maths.id, 'class', '2B', { classId: c2b });
  await mk(lang.id, 'class', 'Greek A', { classId: cgr });
  const head = data(
    await call('iam.define_role', { tenantId, name: 'Head of department', actions: ['announcement.publish', 'learner.view'] }, 'o'),
  );
  const headRole = await call('iam.assign_role', { tenantId, unitId: maths.id, personId: 'd', role: head.id }, 'o');
  ok(code(headRole) === 'ok', 'd heads maths');
  const inbox = async p => data(await call('comm.get_notifications', {}, p))?.notifications ?? [];
  const told = async (p, kind, key, id) => (await inbox(p)).some(x => x.kind === kind && x.params?.[key] === id);

  /* 1 · announcements now: who they reach, who may make them */
  const toClass = await run(
    'comm.announce',
    {
      tenantId,
      scope: 'class',
      classId: c2b,
      audience: ['learners', 'guardians'],
      title: 'Museum trip',
      body: 'We go to the museum on Friday; bring a packed lunch.',
    },
    't',
  );
  ok(
    code(toClass) === 'ok' && data(toClass).status === 'published' && data(toClass).recipients === 4,
    'the teacher of 2B announces to its learners and their guardians: l, a, g, e (AnnouncementPublished)',
  );
  const an1 = data(toClass).id;
  // review S2-07: an agent writes to nobody without a person's approval — a message, an announcement or a scheduled one
  const asAgent = (op, input) =>
    bus.call(op, input, { principal: { id: 'd', kind: 'agent', scopes: PERSON_SCOPES }, correlationId: `corr-agent-${++n}` });
  const agentMsg = { tenantId, to: 's', body: 'Please print the late-work letters.' };
  const waits = await asAgent('comm.send_message', agentMsg);
  ok(code(waits) === 'human.approval_required', 'd’s agent writes to the office: the message waits for a person (human.approval_required)');
  ok(
    code(
      await asAgent('comm.announce', {
        tenantId,
        scope: 'class',
        classId: c2b,
        audience: ['guardians'],
        title: 'Late work',
        body: 'Several pieces are late.',
      }),
    ) === 'human.approval_required',
    '… and so does an announcement',
  );
  ok(
    code(
      await asAgent('comm.schedule_announcement', {
        tenantId,
        scope: 'class',
        classId: c2b,
        audience: ['guardians'],
        title: 'Later',
        body: 'Soon.',
        sendAt: new Date(now + 2 * H).toISOString(),
      }),
    ) === 'human.approval_required',
    '… and a scheduled one',
  );
  ok(
    !(await store.transact('s', tx => tx.messaging.conversations(tenantId, { limit: 50 }))).some(c => c.partyA === 'd' || c.partyB === 'd'),
    'nothing reached s',
  );
  const item = waits.error.params.itemId;
  // review S2-R2-05: the approver reads what they approve — whom it goes to and its text — and the person the agent acted
  // for may approve it themselves; what was read goes once it is decided
  const managerSees = data(await call('audit.list_oversight', { tenantId }, 'o')).items.find(i => i.id === item);
  ok(
    managerSees?.input?.to === 's' && managerSees.input.body === agentMsg.body && managerSees.requesterDecides === true,
    'the waiting item shows its approver whom the message goes to and its text',
  );
  const annItem = data(await call('audit.list_oversight', { tenantId }, 'd')).items.find(i => i.operation === 'comm.announce');
  ok(
    annItem?.input?.audience?.join() === 'guardians' &&
      annItem.input.classId === c2b &&
      annItem.input.title === 'Late work' &&
      annItem.input.body === 'Several pieces are late.',
    '… and of an announcement its audience, its class and its text, to the person the agent acted for',
  );
  ok(!data(await call('audit.list_oversight', { tenantId }, 't')).items.some(i => i.id === item), 'another teacher sees none of it');
  ok(
    code(await call('audit.decide_oversight', { tenantId, itemId: item, decision: 'approved' }, 't')) !== 'ok',
    'another teacher approves nothing of it',
  );
  const own = await call('audit.decide_oversight', { tenantId, itemId: annItem.id, decision: 'rejected' }, 'd');
  ok(code(own) === 'ok', 'd, whose agent wrote the announcement, reads it and rejects it themselves');
  ok(
    code(
      await asAgent('comm.announce', {
        tenantId,
        scope: 'class',
        classId: c2b,
        audience: ['guardians'],
        title: 'Late work',
        body: 'Several pieces are late.',
      }),
    ) === 'auth.forbidden',
    '… so it is not queued again for a day',
  );
  ok(!(await store.transact('o', tx => tx.oversight.pending(tenantId))).some(i => i.id === annItem.id), '… nothing of it waits any more');
  const { inputHash } = await src('features/compliance/domain/oversight.ts');
  const annInput = {
    tenantId,
    scope: 'class',
    classId: c2b,
    audience: ['guardians'],
    title: 'Late work',
    body: 'Several pieces are late.',
  };
  const gone = await store.transact('d', tx => tx.oversight.lastRejected(tenantId, 'comm.announce', inputHash('comm.announce', annInput)));
  ok(gone?.id === annItem.id && gone.decidedBy === 'd' && !gone.copy, '… decided by d, and what was read of it is gone');
  const decided = await decideOversight(
    deps,
    { principal: { id: 'o', kind: 'person', scopes: PERSON_SCOPES }, correlationId: 'corr-o-ov' },
    tenantId,
    item,
    'approved',
  );
  ok(decided.ok, 'the school’s manager approves that very message');
  const agentSent = await asAgent('comm.send_message', agentMsg);
  ok(code(agentSent) === 'ok' && data(agentSent).message.body === agentMsg.body, '… and then it goes, once');
  ok(code(await asAgent('comm.send_message', agentMsg)) === 'human.approval_required', 'the same message again waits again');
  ok(
    (await Promise.all(['l', 'a', 'g', 'e'].map(p => told(p, 'comm.announcement', 'announcementId', an1)))).every(Boolean),
    '… each is told through the notifications (comm.announcement)',
  );
  ok(
    !(await told('m', 'comm.announcement', 'announcementId', an1)) && !(await told('k', 'comm.announcement', 'announcementId', an1)),
    '… nobody of Greek A is',
  );
  ok(
    data(await call('comm.get_announcement', { tenantId, announcementId: an1 }, 'g'))?.title === 'Museum trip',
    'a guardian it reached reads it',
  );
  ok(
    code(await call('comm.get_announcement', { tenantId, announcementId: an1 }, 'm')) === 'state.not_found',
    'someone it did not reach does not',
  );
  ok(
    code(await run('comm.announce', { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'x', body: 'y' }, 'u')) ===
      'auth.forbidden',
    'a teacher of another class may not announce to 2B',
  );
  ok(
    code(await run('comm.announce', { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'x', body: 'y' }, 'l')) ===
      'auth.forbidden',
    'a learner announces nothing',
  );
  const toUnit = await run(
    'comm.announce',
    { tenantId, scope: 'unit', unitId: maths.id, audience: ['learners'], title: 'Maths week', body: 'Puzzles every break.' },
    'd',
  );
  ok(
    code(toUnit) === 'ok' && data(toUnit).recipients === 2,
    'the head of maths announces to the learners of maths and every unit below it (l, a), through S1-HIER’s roles per unit',
  );
  ok(!(await told('m', 'comm.announcement', 'announcementId', data(toUnit)?.id)), '… not to the learners of languages');
  ok(
    code(await run('comm.announce', { tenantId, scope: 'unit', unitId: lang.id, audience: ['learners'], title: 'x', body: 'y' }, 'd')) ===
      'auth.forbidden',
    '… and their role holds there and below, not beside',
  );
  ok(
    code(await run('comm.announce', { tenantId, scope: 'school', audience: ['learners'], title: 'x', body: 'y' }, 'd')) ===
      'auth.forbidden',
    '… nor above',
  );
  const toStaff = await run(
    'comm.announce',
    { tenantId, scope: 'school', audience: ['staff'], title: 'Staff meeting', body: 'Monday at 14:00 in the library.' },
    'o',
  );
  ok(code(toStaff) === 'ok' && data(toStaff).recipients === 4, 'the owner announces to the whole staff (t, u, d, s; not themselves)');
  refused(
    await run('comm.announce', { tenantId, scope: 'unit', audience: ['learners'], title: 'x', body: 'y' }, 'o'),
    'scope_unit',
    'a unit announcement names its unit',
  );
  refused(
    await run('comm.announce', { tenantId, scope: 'class', audience: ['learners'], title: 'x', body: 'y' }, 'o'),
    'scope_class',
    'a class announcement names its class',
  );
  refused(
    await run('comm.announce', { tenantId, scope: 'unit', unitId: 'ou_nothere1', audience: ['learners'], title: 'x', body: 'y' }, 'o'),
    'unit_unknown',
    'an unknown unit',
  );
  ok(
    code(await run('comm.announce', { tenantId, scope: 'school', audience: [], title: 'x', body: 'y' }, 'o')) === 'input.invalid',
    'nobody chosen: refused',
  );
  refused(
    await run('comm.announce', { tenantId, scope: 'class', classId: cgr, audience: ['staff'], title: 'x', body: 'y' }, 'u'),
    'no_recipients',
    'an announcement that would reach nobody (u is its only staff)',
  );

  /* 2 · scheduled: changed or cancelled until it goes; the worker sends it as its author */
  const at = h => new Date(now + h * H).toISOString();
  refused(
    await run(
      'comm.schedule_announcement',
      { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'x', body: 'y', sendAt: at(-1) },
      't',
    ),
    'send_at_past',
    'not in the past',
  );
  refused(
    await run(
      'comm.schedule_announcement',
      { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'x', body: 'y', sendAt: at(24 * 400) },
      't',
    ),
    'send_at_far',
    'not more than a year ahead',
  );
  const sch = await run(
    'comm.schedule_announcement',
    {
      tenantId,
      scope: 'class',
      classId: c2b,
      audience: ['learners', 'guardians'],
      title: 'Test on Monday',
      body: 'Chapter 3.',
      sendAt: at(2),
    },
    't',
  );
  ok(
    code(sch) === 'ok' && data(sch).status === 'scheduled' && data(sch).editable === true && data(sch).recipients === 0,
    'the teacher schedules one for two hours from now (AnnouncementScheduled)',
  );
  const an2 = data(sch).id;
  ok(
    code(await call('comm.get_announcement', { tenantId, announcementId: an2 }, 'l')) === 'state.not_found',
    'until it goes, its learners do not see it',
  );
  const changed = await run(
    'comm.schedule_announcement',
    { tenantId, announcementId: an2, revision: 1, body: 'Chapters 3 and 4.', sendAt: at(3) },
    't',
  );
  ok(
    code(changed) === 'ok' &&
      data(changed).body === 'Chapters 3 and 4.' &&
      data(changed).revision === 2 &&
      data(changed).title === 'Test on Monday',
    'it is changed while it waits: text and time (the rest stays)',
  );
  ok(
    code(await run('comm.schedule_announcement', { tenantId, announcementId: an2, revision: 1, body: 'stale', sendAt: at(3) }, 't')) ===
      'state.stale_revision',
    'a change at an old revision is refused',
  );
  ok(
    code(await run('comm.schedule_announcement', { tenantId, announcementId: an2, revision: 2, body: 'mine', sendAt: at(3) }, 'u')) !==
      'ok',
    'another teacher cannot change it',
  );
  const sch3 = data(
    await run(
      'comm.schedule_announcement',
      { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'Not needed', body: 'x', sendAt: at(2) },
      't',
    ),
  );
  ok(
    code(await run('comm.cancel_announcement', { tenantId, announcementId: sch3.id }, 't')) === 'ok',
    'another is cancelled before it goes (AnnouncementCancelled)',
  );
  const listed = data(await call('comm.list_announcements', { tenantId, managed: true }, 't')).announcements;
  ok(
    listed.some(x => x.id === an2 && x.editable) && listed.some(x => x.id === sch3.id && x.status === 'cancelled' && !x.editable),
    'the teacher lists what they manage: the scheduled one may still change, the cancelled one not',
  );
  ok((await publishDueAnnouncements(worker)).published === 0, 'nothing is due yet');
  now += 3 * H + 60_000;
  const swept = await publishDueAnnouncements(worker);
  ok(swept.published === 1 && swept.failed === 0, 'at its time the worker sends it (the cancelled one never goes)');
  const sent = data(await call('comm.get_announcement', { tenantId, announcementId: an2 }, 'l'));
  ok(
    sent?.status === 'published' && sent.recipients === 4 && sent.body === 'Chapters 3 and 4.',
    'its learners and guardians now read it, as last changed',
  );
  ok(await told('e', 'comm.announcement', 'announcementId', an2), '… and are told');
  refused(
    await run(
      'comm.schedule_announcement',
      { tenantId, announcementId: an2, revision: data(changed).revision + 1, body: 'late', sendAt: at(5) },
      't',
    ),
    'not_scheduled',
    'once it went it is no longer changed',
  );
  refused(await run('comm.cancel_announcement', { tenantId, announcementId: an2 }, 't'), 'not_scheduled', '… nor cancelled');
  ok(
    data(await call('comm.list_announcements', { tenantId, received: true }, 'l'))
      .announcements.map(x => x.id)
      .includes(an2),
    'a learner lists what reached them',
  );
  // an author who lost the right: the announcement goes to nobody, marked failed
  const sch4 = data(
    await run(
      'comm.schedule_announcement',
      { tenantId, scope: 'unit', unitId: maths.id, audience: ['learners'], title: 'Olympiad', body: 'Sign up.', sendAt: at(1) },
      'd',
    ),
  );
  const revoked = await call('iam.revoke_role', { tenantId, unitRoleId: data(headRole).id }, 'o');
  now += 2 * H;
  const swept2 = await publishDueAnnouncements(worker);
  ok(
    code(revoked) === 'ok' &&
      swept2.failed === 1 &&
      data(await call('comm.get_announcement', { tenantId, announcementId: sch4.id }, 'd'))?.status === 'failed',
    'its author lost the right to announce in maths before it was due: it went to nobody, marked failed',
  );
  // the switch comm off: what is scheduled waits, and is not even due, so it holds up no other school (phase-4 review S1-03)
  const sch5 = data(
    await run(
      'comm.schedule_announcement',
      { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'Trip', body: 'Friday.', sendAt: at(1) },
      't',
    ),
  );
  await run('org.set_feature', { tenantId, feature: 'comm', enabled: false }, 'o');
  now += 2 * H;
  ok((await worker.due.due(now, 100)).length === 0, 'switched off: nothing of the tenant is due');
  const swept3 = await publishDueAnnouncements(worker);
  ok(swept3.published === 0 && swept3.failed === 0, '… nothing goes, nothing fails');
  await run('org.set_feature', { tenantId, feature: 'comm', enabled: true }, 'o');
  // a passing error (a dropped connection): tried again later, not failed (S1-13)
  let breaks = 1;
  const flaky = {
    ...worker,
    transact: (p, f) => (breaks-- > 0 ? Promise.reject(new Error('connection terminated')) : worker.transact(p, f)),
  };
  const swept4 = await publishDueAnnouncements(flaky);

  ok(swept4.retried === 1 && swept4.failed === 0 && swept4.published === 0, 'a passing error: it waits for another try');
  ok(data(await call('comm.get_announcement', { tenantId, announcementId: sch5.id }, 't'))?.status === 'scheduled', '… still scheduled');
  ok((await worker.due.due(now, 100)).length === 0, '… and not due before its next try');
  now += 60_000;
  const swept5 = await publishDueAnnouncements(flaky);
  ok(
    swept5.published === 1 && data(await call('comm.get_announcement', { tenantId, announcementId: sch5.id }, 'l'))?.status === 'published',
    'the next try sends it',
  );
  // an error every time: failed only after the last try
  const sch6 = data(
    await run(
      'comm.schedule_announcement',
      { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'Quiz', body: 'Monday.', sendAt: at(1) },
      't',
    ),
  );
  const broken = { ...worker, transact: () => Promise.reject(new Error('could not serialize access')) };
  now += 2 * H;
  let tries = 0;
  let last = null;
  for (; tries < 10; tries++) {
    last = await publishDueAnnouncements(broken);
    if (last.failed) break;
    now += 2 * H;
  }
  ok(
    tries + 1 === 5 && data(await call('comm.get_announcement', { tenantId, announcementId: sch6.id }, 't'))?.status === 'failed',
    `failed after five tries (${tries + 1})`,
  );

  /* 3 · conversations: the rules of docs/SOCIAL.md and the institution's; the rule in force comes back */
  const send = (from, to, body = 'Hello') => run('comm.send_message', { tenantId, to, body }, from);
  const tl = await send('t', 'l', 'Your homework was very good.');
  ok(code(tl) === 'ok' && data(tl).started === true, 'the teacher writes to their learner under 18 (MessageSent)');
  const rule = data(tl)?.conversation.rule;
  ok(
    rule?.code === 'minor' &&
      rule.allowed &&
      rule.contact === 'teachers' &&
      rule.by === 'school' &&
      rule.guardianSees &&
      rule.observers.slice().sort().join() === 'e,g' &&
      rule.outsideSchoolHours === 'allowed',
    'the rule in force comes back: a minor, their teachers may write (the school’s rule), both guardians read it, any hour',
  );
  const cid = data(tl).conversation.id;
  ok(await told('l', 'comm.message', 'conversationId', cid), 'the learner is told');
  const gView = data(await call('comm.list_conversations', { tenantId }, 'g'))?.conversations ?? [];
  ok(
    gView.length === 1 && gView[0].id === cid && gView[0].watching === true && gView[0].rule.rule === 'observer',
    'the guardian sees it by default, as a reader',
  );
  ok(data(await call('comm.get_conversation', { tenantId, conversationId: cid }, 'g'))?.messages.length === 1, '… and reads its messages');
  refused(
    await run('comm.send_message', { tenantId, conversationId: cid, body: 'Thanks!' }, 'g'),
    'observer',
    '… but does not write in it',
  );
  ok(
    code(await call('comm.get_conversation', { tenantId, conversationId: cid }, 'u')) === 'state.not_found',
    'another teacher does not read it',
  );
  now += 60_000;
  const lt = await run('comm.send_message', { tenantId, conversationId: cid, body: 'Thank you!' }, 'l');
  ok(code(lt) === 'ok' && data(lt).started === false, 'the learner answers in the same conversation (one per pair)');
  ok(data(await call('comm.list_conversations', { tenantId }, 't')).conversations[0].unread === 1, 'the teacher has one unread');
  ok(
    code(await run('comm.mark_conversation_read', { tenantId, conversationId: cid }, 't')) === 'ok' &&
      data(await call('comm.list_conversations', { tenantId }, 't')).conversations[0].unread === 0,
    '… marked read (ConversationRead)',
  );

  // a message to a learner under 18 follows the school's rules …
  refused(
    await send('u', 'l'),
    'minor_teachers_only',
    'a teacher who does not teach the minor may not write to them (the school: their teachers)',
  );
  ok(
    data(await call('comm.get_conversation', { tenantId, with: 'l' }, 'u'))?.rule.rule === 'minor_teachers_only',
    '… and the screen can show why before writing',
  );
  ok(code(await send('s', 'l', 'Your bus pass is ready.')) === 'ok', 'the school office may');
  ok(
    code(await run('comm.set_messaging_rules', { tenantId, minorContact: 'staff' }, 't')) === 'auth.forbidden',
    'a teacher does not set the school’s rules',
  );
  ok(
    code(await run('comm.set_messaging_rules', { tenantId, minorContact: 'staff' }, 'o')) === 'ok',
    'the owner lets any staff write to minors (MessagingRulesSet)',
  );
  ok(code(await send('u', 'l')) === 'ok', '… so now u may');
  // … narrowed by each guardian's: the strictest wins
  ok(
    code(await run('comm.set_guardian_rules', { tenantId, wardId: 'l', staffContact: 'teachers' }, 'e')) === 'ok',
    'a guardian narrows it to the learner’s teachers (GuardianMessagingRulesSet)',
  );
  const narrowed = await send('u', 'l');
  refused(narrowed, 'minor_teachers_only', 'u may no more: the guardian’s rule wins over the school’s');
  ok(!narrowed.ok && narrowed.error.params.by === 'guardian', '… and the refusal says a guardian set it');
  ok(code(await send('t', 'l')) === 'ok', 'their teacher still may');
  ok(
    code(await run('comm.set_guardian_rules', { tenantId, wardId: 'm', staffContact: 'none' }, 'e')) === 'state.not_found',
    'a guardian sets rules for their own wards only',
  );
  ok(
    code(await run('comm.set_guardian_rules', { tenantId, wardId: 'l', staffContact: 'none' }, 'g')) === 'ok',
    'the other guardian turns staff messages off',
  );
  refused(await send('t', 'l'), 'minor_no_staff', 'now not even their teacher writes to them');
  refused(
    await run('comm.send_message', { tenantId, conversationId: cid, body: 'Hi' }, 'l'),
    'minor_no_staff',
    '… nor do they write to staff',
  );
  await run('comm.set_guardian_rules', { tenantId, wardId: 'l', staffContact: 'school' }, 'g');
  ok(code(await send('t', 'l')) === 'ok', 'back to the school’s rule (narrowed by e to teachers): the teacher writes again');
  // the guardian opts out of reading
  ok(
    code(await run('comm.set_guardian_rules', { tenantId, wardId: 'l', sees: false }, 'g')) === 'ok',
    'a guardian opts out of reading the ward’s conversations',
  );
  ok(code(await call('comm.get_conversation', { tenantId, conversationId: cid }, 'g')) === 'state.not_found', '… and no longer reads them');
  ok(
    data(await call('comm.get_conversation', { tenantId, conversationId: cid }, 'e'))?.messages.length > 0,
    '… the other guardian still does',
  );
  ok(
    data(await call('comm.get_conversation', { tenantId, conversationId: cid }, 't'))?.rule.observers.join() === 'e',
    'the rule in force names who reads now',
  );
  const rulesG = data(await call('comm.get_messaging_rules', { tenantId }, 'g'));
  ok(
    rulesG?.school.minorContact === 'staff' && rulesG.wards.length === 1 && rulesG.wards[0].sees === false,
    'a guardian reads the school’s rules and theirs for each ward',
  );

  // an adult learner: no guardian's rules; the school may keep learners from starting, never from answering
  ok(data(await send('u', 'a'))?.conversation.rule.code === 'adult', 'staff write to an adult learner');
  await run('comm.set_messaging_rules', { tenantId, learnersMayStart: false }, 'o');
  refused(await send('a', 't'), 'learners_may_not_start', 'when the school says so, a learner does not start a conversation with staff');
  ok(code(await send('a', 'u', 'Thanks for the note')) === 'ok', '… but answers one staff started (docs/SOCIAL.md: anyone may answer)');
  await run('comm.set_messaging_rules', { tenantId, learnersMayStart: true }, 'o');

  // learners among themselves, guardians
  refused(await send('l', 'a'), 'peers_off', 'learners do not write to each other unless the school allows it');
  await run('comm.set_messaging_rules', { tenantId, learnersMayMessageLearners: true }, 'o');
  await run('comm.set_guardian_rules', { tenantId, wardId: 'l', peers: false }, 'g');
  refused(await send('l', 'a'), 'minor_peers_off', 'allowed by the school: still, a minor’s guardian may say no');
  await run('comm.set_guardian_rules', { tenantId, wardId: 'l', peers: true }, 'g');
  ok(data(await send('a', 'l'))?.conversation.rule.code === 'peers', '… and when no guardian says no, classmates write to each other');
  refused(await send('l', 'm'), 'no_relation', 'learners of different classes do not');
  ok(code(await send('g', 't', 'When is the test?')) === 'ok', 'a guardian writes to their ward’s teacher');
  ok(code(await send('g', 's')) === 'ok', '… and to the school office');
  refused(await send('g', 'u'), 'no_relation', '… not to a teacher who does not teach their ward');
  ok(code(await send('g', 'l')) === 'ok', '… writes to their ward');
  refused(await send('g', 'm'), 'no_relation', '… not to someone else’s child');
  refused(await send('g', 'k'), 'no_relation', 'guardians do not write to each other');
  refused(await send('t', 't'), 'self', 'nobody writes to themselves');
  refused(await send('t', 'zz'), 'not_member', 'nor to someone who is not a member');
  ok(code(await send('t', 'u', 'Coffee?')) === 'ok', 'colleagues write to each other');

  // any hour (owner's decision): at 23:30 in Athens a message goes, the rule says so
  now = Date.UTC(2027, 0, 8, 21, 30);
  const late = await send('t', 'a', 'One more thing for tomorrow.');
  ok(
    code(late) === 'ok' && data(late).conversation.rule.outsideSchoolHours === 'allowed',
    'a message outside school hours goes; the rule in force says any hour is fine',
  );
  ok(
    code(await run('comm.send_message', { tenantId, to: 'u', body: 'x'.repeat(COMM_LIMITS.maxBody + 1) }, 't')) !== 'ok',
    'a message is at most 4000 characters (docs/SOCIAL.md)',
  );
  ok(code(await send('t', 'u', '   ')) === 'input.invalid', 'an empty message is refused');
  // the rate (docs/SOCIAL.md): 30 a minute
  now += H;
  let r30 = 0;
  for (let i = 0; i < COMM_LIMITS.messagesPerMinute; i++) if ((await send('s', 'u', `note ${i}`)).ok) r30++;
  const over = await send('s', 'u', 'one too many');
  ok(r30 === 30, 'thirty messages in a minute go');
  refused(over, 'rate', 'the thirty-first is refused');
  now += 61_000;
  ok(code(await send('s', 'u', 'a minute later')) === 'ok', 'a minute later it goes again');

  /* 4 · the tenant's switch */
  const waiting = data(
    await run(
      'comm.schedule_announcement',
      { tenantId, scope: 'school', audience: ['staff'], title: 'Holiday', body: 'Closed on Monday.', sendAt: at(1) },
      'o',
    ),
  );
  ok(
    code(await run('org.set_feature', { tenantId, feature: 'comm', enabled: false }, 'o')) === 'ok',
    'the owner switches announcements and messages off',
  );
  ok(
    why(await call('comm.list_conversations', { tenantId }, 't')) === 'switched_off' && why(await send('t', 'u')) === 'switched_off',
    'off: no conversations, no messages',
  );
  now += 2 * H;
  await publishDueAnnouncements(worker);
  ok(data(await call('comm.get_announcement', { tenantId, announcementId: waiting.id }, 'o')) === null, '(off, nothing is read)');
  ok(
    (await store.transact('o', tx => tx.messaging.announcement(tenantId, waiting.id)))?.status === 'scheduled',
    'off, a scheduled announcement waits (the data stays)',
  );
  await run('org.set_feature', { tenantId, feature: 'comm', enabled: true }, 'o');
  await publishDueAnnouncements(worker);
  ok(data(await call('comm.get_announcement', { tenantId, announcementId: waiting.id }, 't'))?.status === 'published', 'on again, it goes');
  ok(data(await call('comm.list_conversations', { tenantId }, 't'))?.conversations.length >= 3, '… and every conversation is there');
  const switchOps = FEATURE_OPERATIONS?.comm ?? [];
  ok(
    switchOps.length === 0 ||
      registry
        .list()
        .filter(
          d =>
            d.name.startsWith('comm.') &&
            !(FEATURE_OPERATIONS?.office ?? []).includes(d.name) &&
            ![
              'comm.get_notifications',
              'comm.mark_read',
              'comm.get_preferences',
              'comm.set_preferences',
              'comm.get_push_key',
              'comm.subscribe_push',
              'comm.get_push_state',
              'comm.unsubscribe_push',
            ].includes(d.name),
        )
        .every(d => switchOps.includes(d.name)),
    'every operation of announcements and conversations is behind the switch',
  );

  /* 5 · events, audit, words */
  const ops = [
    'comm.announce',
    'comm.schedule_announcement',
    'comm.cancel_announcement',
    'comm.send_message',
    'comm.mark_conversation_read',
    'comm.set_messaging_rules',
    'comm.set_guardian_rules',
  ];
  ok(
    ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '),
  );
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(
    named.length >= ops.length && named.every(t => types.has(t)),
    'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '),
  );
  ok(
    ['AnnouncementPublished', 'AnnouncementScheduled', 'MessageSent'].every(e => [...types].some(t => t === `noema.comm.${e}.v1`)),
    'the plan’s three events: AnnouncementPublished, AnnouncementScheduled, MessageSent',
  );
  const leaky = (await all()).filter(
    e => e.type.startsWith('noema.comm.') && /museum|homework|Chapter|bus pass|Coffee/i.test(JSON.stringify(e.data)),
  );
  ok(!leaky.length, 'the events carry ids, never what was written');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(
    [
      'comm.announce',
      'comm.schedule_announcement',
      'comm.cancel_announcement',
      'comm.set_messaging_rules',
      'comm.set_guardian_rules',
    ].every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change of announcements and rules is audited',
  );
  ok(
    audit.some(r => r.action === 'comm.send_message' && r.outcome === 'denied' && r.reasons.join() === 'minor_no_staff'),
    'a refused message to a minor is audited with its rule',
  );
  for (const loc of LOCS) {
    const cat = arb('inst-comm', loc);
    const absent = COMM_RULES.filter(r => typeof cat[`inst.comm.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule has its message (${absent.join(', ')})`);
    const codes = [
      'staff',
      'adult',
      'minor',
      'guardian',
      'peers',
      'none',
      'guardianSees',
      'watching',
      'anyHour',
      'contact.teachers',
      'contact.staff',
      'contact.none',
      'by.school',
      'by.guardian',
    ];
    ok(
      codes.every(c => typeof cat[`inst.comm.rule.${c}`] === 'string'),
      `${loc}: every rule in force has its words`,
    );
    const msg = new IMF(cat['inst.comm.problem.rate'], loc).format({ max: 30 });
    ok(/30/.test(msg), `${loc}: a refusal's message is filled in (${msg})`);
  }
  ok([...refusals].length >= 15, `the refusals met here (${[...refusals].sort().join(', ')})`);

  /* phase-4 review, round 2: the worker and a scheduled announcement (last: it moves the clock a day on) */
  // S1-R2-11: a person changed it while the worker sent it (the revision moved on): nothing of the send is kept, no failure
  const sch8 = data(await run('comm.schedule_announcement', { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'Race', body: 'x', sendAt: new Date(now + H).toISOString() }, 't'));
  now += 2 * H;
  const racing = {
    ...worker,
    transact: (p, f) => worker.transact(p, tx => f(new Proxy(tx, { get: (t, k) => (k === 'messaging' ? { ...t.messaging, saveAnnouncement: () => Promise.resolve(false) } : t[k]) }))),
  };
  const raced = await publishDueAnnouncements(racing);
  const after8 = data(await call('comm.get_announcement', { tenantId, announcementId: sch8.id }, 't'));
  ok(raced.published === 0 && raced.failed === 0 && raced.retried === 0 && after8?.status === 'scheduled' && after8.recipients === 0,
    `S1-R2-11: a revision lost to a person's change is no failure; nothing of the send is kept (${JSON.stringify(raced)})`);
  ok((await publishDueAnnouncements(worker)).published === 1, 'S1-R2-11: … and it goes as it now is');
  // S1-R2-14: switched off past its time by more than a day: not sent with its old words; failed, and its author told
  const sch7 = data(await run('comm.schedule_announcement', { tenantId, scope: 'class', classId: c2b, audience: ['learners'], title: 'Old news', body: 'x', sendAt: new Date(now + H).toISOString() }, 't'));
  await run('org.set_feature', { tenantId, feature: 'comm', enabled: false }, 'o');
  now += 30 * H;
  await run('org.set_feature', { tenantId, feature: 'comm', enabled: true }, 'o');
  const tooLate = await publishDueAnnouncements(worker);
  ok(tooLate.published === 0 && tooLate.failed === 1 && data(await call('comm.get_announcement', { tenantId, announcementId: sch7.id }, 't'))?.status === 'failed',
    'S1-R2-14: switched on again past its time by a day: not sent, marked failed');
  ok(await told('t', 'comm.announcement_missed', 'announcementId', sch7.id), 'S1-R2-14: … and its author is told');

  console.log(`messaging_rules: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
