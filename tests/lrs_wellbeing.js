#!/usr/bin/env node
// Gate of plan S1-LRS (docs/adr/097): a school's learning record store and its wellbeing alerts over the operation bus, in
// memory, with the worker's side as noema-worker wires it.
//  · The LRS: the managers configure it (an https public address, the key and secret sealed and never shown back), choose
//    what is sent and how a learner is named (a pseudonym of the school by default); the learning events become xAPI
//    statements in the send queue, which the worker sends with retries; the record of what was sent, a switch to stop and
//    the removal of the configuration.
//  · Wellbeing alerts: two unit roles only — the school counsellor and the wellbeing alert reviewer; signals worked out
//    from the times of hand-ins and the attendance marks against the school's thresholds; an alert is a draft (an agent's
//    too) until a person reviews it, and nothing leaves the two roles before a counsellor decides; nobody else (a manager,
//    a teacher, the learner, the family) ever sees one. Every command emits its event and is audited (codes, never a note);
//    every refusal has its words in five languages.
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
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleSubmissionOperations } = await src('features/assignments/application/submissions.ts');
  const { handleLrsOperations } = await src('features/integrations/application/lrs/operations.ts');
  const { deliverLrs, LRS_SUBSCRIBER, lrsConsumer } = await src('features/integrations/application/lrs/deliver.ts');
  const { handleWellbeingOperations } = await src('features/agents/application/wellbeing/operations.ts');
  const { handleExportOperations } = await src('features/integrations/application/exports.ts');
  const { handleXapiExportOperations, xapiRegenerate } = await src('features/integrations/application/lrs/export.ts');
  const { eventName } = await src('features/platform/application/dispatch.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { secretBoxFrom } = await src('adapters/crypto/secret-box.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryLrsQueue } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const LRS = await src('contracts/lrs.ts');
  const W = await src('contracts/wellbeing.ts');
  const { FEATURE_OPERATIONS } = await src('contracts/features.ts');

  // Monday 1 February 2027, 10:00 UTC; the term's work starts four weeks before
  const DAY = 86_400_000;
  const NOW = Date.UTC(2027, 1, 1, 10);
  let now = NOW - 30 * DAY;
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => new Uint8Array(require('crypto').randomBytes(k));
  const secrets = secretBoxFrom(Buffer.alloc(32, 7).toString('base64'));
  const hmac = async (key, msg) => require('crypto').createHmac('sha256', Buffer.from(key, 'hex')).update(msg).digest('hex');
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
  handleAssignmentOperations(bus, deps);
  handleSubmissionOperations(bus, { ...deps, files: memoryFiles() });
  handleLrsOperations(bus, { ...deps, secrets, random });
  handleWellbeingOperations(bus, deps);
  // the xAPI export (S1-LRS in S1-REP's exports): integ.export_xapi, and integ.get_export makes it again
  const xdeps = { ...deps, secrets, hmac };
  handleExportOperations(bus, { ...deps, regenerate: { xapi: xapiRegenerate(xdeps) } });
  handleXapiExportOperations(bus, xdeps);

  const who = (id, kind = 'person') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker, kind) => bus.call(op, input, who(asker, kind));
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
  const run = async (op, input, asker, kind) => {
    const r = await call(op, input, asker, kind);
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
  const iso = t => new Date(t).toISOString();
  const mine = async p => store.transact(p, tx => tx.notify.mine(null, 100, false));
  const told = async p => (await mine(p)).filter(x => x.kind.startsWith('wellbeing.') && x.kind !== 'wellbeing.role');
  const roleNews = async p => (await mine(p)).filter(x => x.kind === 'wellbeing.role');

  /* a school in a tree: o owns it; t teaches 3B (l1, l2) in the maths department; u teaches 3C (m) under the root; c is the
     school's counsellor (at the root), r a wellbeing alert reviewer of the maths department; g is l1's guardian */
  const tenantId = 'tn_school94';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      {
        id: tenantId,
        kind: 'school',
        name: 'School 94',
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
    ['c', 'staff'],
    ['r', 'staff'],
    ['g', 'guardian'],
    ['a', 'admin'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c3b = data(await call('class.create_space', { tenantId, title: '3B maths' }, 't')).id;
  const c3c = data(await call('class.create_space', { tenantId, title: '3C maths' }, 'u')).id;
  const inv = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c3b }, 't'));
  const invC = data(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c3c }, 'u'));
  for (const p of ['l1', 'l2']) await call('enrol.accept_invitation', { code: inv.code }, p);
  await call('enrol.accept_invitation', { code: invC.code }, 'm');
  ok(code(await call('iam.add_relation', { tenantId, kind: 'guardian_of', from: 'g', to: 'l1' }, 'o')) === 'ok', 'g is the guardian of l1');
  const root = data(await call('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum' }, 'o')).id;
  const maths = data(await call('org.create_unit', { tenantId, parentId: root, kind: 'department', name: 'Maths' }, 'o')).id;
  await call('org.create_unit', { tenantId, parentId: maths, kind: 'class', name: '3B', classId: c3b }, 'o');
  await call('org.create_unit', { tenantId, parentId: root, kind: 'class', name: '3C', classId: c3c }, 'o');

  /* 1 · the two wellbeing roles, and only they; nobody gives one to themselves, and giving or ending one is told
     (phase-4 review S1-01) */
  for (const [p, role] of [
    ['o', 'counsellor'],
    ['a', 'counsellor'],
    ['o', 'wellbeing_reviewer'],
  ])
    refused(
      await run('iam.assign_role', { tenantId, unitId: root, personId: p, role }, p),
      'wellbeing_self',
      `${p} (a manager) gives themselves no ${role} role`,
    );
  ok(
    (await store.transact('o', tx => tx.audit.search(tenantId, { action: 'iam.assign_role', limit: 500 }))).some(
      x => x.action === 'iam.assign_role' && x.outcome === 'denied' && x.reasons.includes('wellbeing_self'),
    ),
    'the refusal is audited',
  );
  ok((await store.transact('o', tx => tx.school.unitRoles(tenantId, { personId: 'o' }))).length === 0, 'o holds no wellbeing role');
  // S1-R2-07: with no counsellor, a grant only its giver would hear of (here o to a, as a sole owner to an account of
  // their own) is told to the person given the role
  const own = data(await run('iam.assign_role', { tenantId, unitId: root, personId: 'a', role: 'counsellor' }, 'o'));
  const toA = await roleNews('a');
  ok(own && toA.length === 1 && toA[0].params.event === 'given' && toA[0].params.personId === 'a' && toA[0].params.by === 'o',
    'S1-R2-07: nobody else to tell: the person given the role is told, with who gave it');
  ok(code(await run('iam.revoke_role', { tenantId, unitRoleId: own.id }, 'o')) === 'ok' && (await roleNews('a')).length === 2 && (await roleNews('o')).length === 0,
    'S1-R2-07: … and that it ended; the giver is never told');
  ok(code(await run('iam.assign_role', { tenantId, unitId: root, personId: 'c', role: 'counsellor' }, 'a')) === 'ok', 'a makes c the school counsellor');
  const toO = await roleNews('o');
  ok(
    toO.length === 1 && toO[0].params.event === 'given' && toO[0].params.personId === 'c' && toO[0].params.role === 'counsellor',
    'the school had no counsellor: its owner o is told',
  );
  ok((await roleNews('a')).length === 2 && (await roleNews('c')).length === 0, 'neither the giver nor c is told');
  ok(
    (await store.transact('o', tx => tx.audit.search(tenantId, { action: 'iam.assign_role', limit: 500 }))).some(
      x => x.action === 'iam.assign_role' && x.outcome === 'ok' && x.target === 'c' && x.reasons.includes('told:1'),
    ),
    'the audit records whom it was told to (how many)',
  );
  ok(
    code(await run('iam.assign_role', { tenantId, unitId: maths, personId: 'r', role: 'wellbeing_reviewer' }, 'o')) === 'ok',
    'o makes r a wellbeing alert reviewer of the maths department',
  );
  const toC0 = await roleNews('c');
  ok(toC0.length === 1 && toC0[0].params.event === 'given' && toC0[0].params.personId === 'r', 'the counsellor c is told');
  ok((await roleNews('o')).length === 1, 'the owner is not told again: the school has a counsellor');
  const extra = data(await run('iam.assign_role', { tenantId, unitId: maths, personId: 'u', role: 'wellbeing_reviewer' }, 'o'));
  ok(code(await run('iam.revoke_role', { tenantId, unitRoleId: extra.id }, 'o')) === 'ok', 'o ends u’s reviewer role');
  ok(
    (await roleNews('c')).some(x => x.params.event === 'ended' && x.params.personId === 'u'),
    'the counsellor is told that it ended too',
  );
  refused(
    await run('iam.define_role', { tenantId, name: 'Pastoral', actions: ['learner.view', 'wellbeing.review'] }, 'o'),
    'wellbeing_roles',
    'no role the school defines may allow a wellbeing action',
  );

  /* 2 · the learning record store (screen "Exports and learning record store": its card) */
  const lrsIn = { tenantId, endpoint: 'https://lrs.example.org/xapi/', version: '2.0.0', revision: 0 };
  refused(await run('integ.configure_lrs', { ...lrsIn, key: 'k-1234', secret: 's-very-secret' }, 't'), 'not_allowed', 'a teacher configures no LRS');
  refused(await run('integ.configure_lrs', lrsIn, 'o'), 'credentials_needed', 'a new LRS needs its key and secret');
  refused(
    await run('integ.configure_lrs', { ...lrsIn, endpoint: 'https://10.1.2.3/xapi', key: 'k-1234', secret: 's-very-secret' }, 'o'),
    'endpoint',
    'a private address is refused',
  );
  refused(
    await run('integ.configure_lrs', { ...lrsIn, key: 'k-1234', secret: 's-very-secret' }, 'o', 'agent'),
    'person_acts',
    'an agent configures no LRS',
  );
  const made = await run('integ.configure_lrs', { ...lrsIn, key: 'k-1234-key', secret: 's-very-secret' }, 'o');
  ok(
    code(made) === 'ok' &&
      data(made).config.endpoint === 'https://lrs.example.org/xapi' &&
      data(made).config.actor === 'pseudonym' &&
      data(made).config.kinds.join() === LRS.DEFAULT_LRS_KINDS.join(),
    'o configures the LRS: a pseudonym of the school and hand-ins and attendance by default (LrsConfigured)',
  );
  const status = await run('integ.get_lrs_status', { tenantId }, 'o');
  ok(code(status) === 'ok' && data(status).configured === true, 'the card reads the configuration');
  ok(!JSON.stringify(data(status)).includes('s-very-secret') && !JSON.stringify(data(status)).includes('k-1234-key'), 'the secret is never shown back');
  ok(code(await run('integ.get_lrs_status', { tenantId }, 't')) === 'auth.forbidden', 'a teacher reads no LRS');
  const conf = await store.transact('o', tx => tx.lrs.config(tenantId));
  ok(
    code(
      await run('integ.configure_lrs', { ...lrsIn, kinds: ['submitted', 'attended', 'scored'], revision: conf.revision }, 'o'),
    ) === 'ok',
    'o sends grades too, keeping the key and secret',
  );
  {
    // S1-04: the credentials go only where they went
    const c1 = await store.transact('o', tx => tx.lrs.config(tenantId));
    refused(
      await run('integ.configure_lrs', { ...lrsIn, endpoint: 'https://evil.example.net/xapi', revision: c1.revision }, 'o'),
      'credentials_needed',
      'S1-04: an endpoint on another host needs the key and secret again',
    );
    const same = await run('integ.configure_lrs', { ...lrsIn, endpoint: 'https://lrs.example.org/xapi/v2', revision: c1.revision }, 'o');
    ok(code(same) === 'ok', 'S1-04: another path on the same origin keeps them');
    const c2 = await store.transact('o', tx => tx.lrs.config(tenantId));
    ok(
      code(await run('integ.configure_lrs', { ...lrsIn, kinds: ['submitted', 'attended', 'scored'], revision: c2.revision }, 'o')) === 'ok',
      'and back',
    );
  }

  /* the term's work: six assignments; l1 hands in four in the first fortnight, then nothing; l2 two early and four late at
     night (03:00 in Athens) in the second fortnight; m keeps an even pace */
  const due = iso(NOW + 10 * DAY);
  const as = [];
  for (let i = 1; i <= 6; i++) {
    const a = data(await call('assign.create_from_pack', { tenantId, classId: c3b, title: `Sheet ${String(i)}`, dueAt: due, packId: 'phys-mech' }, 't'));
    await call('assign.publish', { tenantId, assignmentId: a.id }, 't');
    as.push(a.id);
  }
  const am = [];
  for (let i = 1; i <= 4; i++) {
    const a = data(await call('assign.create_from_pack', { tenantId, classId: c3c, title: `Sheet ${String(i)}`, dueAt: due, packId: 'phys-mech' }, 'u'));
    await call('assign.publish', { tenantId, assignmentId: a.id }, 'u');
    am.push(a.id);
  }
  const hand = async (p, assignmentId, at) => {
    now = at;
    return call('assign.submit', { tenantId, assignmentId, clientKey: `key-${p}-${assignmentId}`.slice(0, 60), text: `Work by ${p}` }, p);
  };
  let handed = 0;
  for (const [i, d] of [27, 25, 23, 21].entries()) handed += code(await hand('l1', as[i], NOW - d * DAY)) === 'ok' ? 1 : 0;
  for (const [i, d] of [26, 24].entries()) handed += code(await hand('l2', as[i], NOW - d * DAY)) === 'ok' ? 1 : 0;
  for (const [i, d] of [10, 8, 6, 4].entries()) handed += code(await hand('l2', as[i + 2], NOW - d * DAY - 9 * 3_600_000)) === 'ok' ? 1 : 0;
  for (const [i, d] of [25, 18, 11, 4].entries()) handed += code(await hand('m', am[i], NOW - d * DAY)) === 'ok' ? 1 : 0;
  ok(handed === 14, `the hand-ins of the term (${String(handed)})`);
  now = NOW;

  /* 3 · the worker: the learning events become statements, sent with retries */
  const queue = memoryLrsQueue(store);
  const consume = lrsConsumer({ queue, now: clock });
  const wanted = new Set(LRS_SUBSCRIBER.events);
  for (const e of await all()) if (wanted.has(eventName(e.type))) await consume(e);
  const queued = await store.transact('o', tx => tx.lrs.statements(tenantId, { limit: 100 }));
  ok(queued.length === 14 && queued.every(s => s.kind === 'submitted' && s.status === 'pending'), `one statement per hand-in (${String(queued.length)})`);
  for (const e of await all()) if (wanted.has(eventName(e.type))) await consume(e);
  ok((await store.transact('o', tx => tx.lrs.statements(tenantId, { limit: 100 }))).length === 14, 'an event consumed twice gives its statements once');
  const sent = [];
  let answer = 503;
  const sender = {
    send: (endpoint, version, key, secret, statements) => {
      sent.push({ endpoint, version, key, secret, statements });
      return Promise.resolve({ status: answer });
    },
  };
  const pass = await deliverLrs({ queue, sender, secrets, hmac, now: clock }, 200);
  ok(pass.retried === 14 && sent.length === 1, 'the LRS answers 503: tried again later');
  ok(
    sent[0].endpoint === 'https://lrs.example.org/xapi' && sent[0].version === '2.0.0' && sent[0].key === 'k-1234-key' && sent[0].secret === 's-very-secret',
    'sent to the school’s LRS with its own key and secret, opened by the worker',
  );
  const body = JSON.stringify(sent[0].statements);
  ok(!/"(l1|l2|m)"/.test(body) && !body.includes('Work by'), 'no learner’s id and no work in what leaves: a pseudonym and ids of activities');
  const st = sent[0].statements[0];
  ok(
    st.verb.id === LRS.LRS_VERBS.submitted.id &&
      st.actor.account.homePage === LRS.defaultHomePage(tenantId) &&
      /^[0-9a-f]{64}$/.test(st.actor.account.name) &&
      new RegExp(LRS.LRS_STATEMENT_ID_PATTERN).test(st.id),
    'an xAPI statement: the verb, the pseudonym account of the school, a stable id',
  );
  ok((await deliverLrs({ queue, sender, secrets, hmac, now: clock }, 200)).sent === 0, 'nothing before it is due');
  now = NOW + 2 * 60_000;
  answer = 200;
  ok((await deliverLrs({ queue, sender, secrets, hmac, now: clock }, 200)).sent === 14, 'sent once due again');
  ok(sent[1].statements[0].actor.account.name === sent[0].statements.find(x => x.id === sent[1].statements[0].id)?.actor.account.name, 'a learner’s pseudonym is stable');
  const card = data(await run('integ.get_lrs_status', { tenantId }, 'o'));
  ok(card.counts.sent === 14 && card.config.lastSentAt !== undefined, 'the card counts what was sent');
  const record = data(await run('integ.list_lrs_statements', { tenantId, status: 'sent' }, 'o'));
  ok(record.statements.length === 14, 'the record of what was sent');
  ok(code(await run('integ.list_lrs_statements', { tenantId }, 'c')) === 'auth.forbidden', 'nobody but a manager reads the record');
  ok(
    code(await run('integ.set_lrs_sending', { tenantId, sending: false, revision: (await store.transact('o', tx => tx.lrs.config(tenantId))).revision }, 'o')) === 'ok',
    'o stops the sending (LrsSendingSet)',
  );
  ok(code(await run('integ.retry_lrs_statements', { tenantId: 'tn_nowhere' }, 'o')) === 'state.not_found', 'another tenant’s record is not there');

  /* 3b · the xAPI export of a class: the LRS's own statements as a file, a receipt among S1-REP's exports */
  const cal = data(
    await call(
      'org.define_calendar',
      { tenantId, unitId: root, revision: 0, periods: [{ kind: 'term', name: 'Second term', startsOn: '2027-01-01', endsOn: '2027-03-31' }] },
      'o',
    ),
  );
  const termId = cal?.periods.find(p => p.kind === 'term')?.id;
  ok(!!termId, 'the school’s calendar has its term');
  const xIn = { tenantId, classId: c3b, termId };
  refused(await run('integ.export_xapi', xIn, 't'), 'not_allowed', 'a teacher exports no learning records');
  refused(await run('integ.export_xapi', xIn, 'o', 'agent'), 'person_acts', 'an agent exports none: a person does');
  refused(await run('integ.export_xapi', { ...xIn, termId: 'cp_nowhere1' }, 'o'), 'term_unknown', 'a term the calendar does not have');
  const xp = await run('integ.export_xapi', xIn, 'o');
  const xs = xp.ok ? JSON.parse(data(xp).content) : [];
  const ofClass = queued.filter(q => q.classId === c3b);
  ok(
    code(xp) === 'ok' && data(xp).mediaType === 'application/json' && data(xp).statements === 10 && data(xp).withoutRosterId === 0,
    `o exports 3B’s term: its ten hand-ins as xAPI statements (XapiExportRequested) (${String(data(xp)?.statements)})`,
  );
  ok(xs.length === ofClass.length && xs.every(x => ofClass.some(q => q.id === x.id)), 'the same statements, with the same ids, as the LRS’s queue');
  const sentName = new Map(sent[1].statements.map(x => [x.id, x.actor.account.name]));
  ok(xs.every(x => sentName.get(x.id) === x.actor.account.name), 'each learner under the same pseudonym of the school as the LRS has them');
  ok(!/"(l1|l2|m)"/.test(data(xp)?.content ?? '') && !(data(xp)?.content ?? '').includes('Work by'), 'no learner’s id, name or work in the file');
  ok(data(xp)?.receipt.kind === 'xapi' && data(xp)?.receipt.rows === 10 && /^[0-9a-f]{64}$/.test(data(xp)?.receipt.sha256), 'a receipt: rows and sha-256');
  const again = await run('integ.get_export', { tenantId, exportId: data(xp)?.receipt.id }, 'o');
  ok(code(again) === 'ok' && data(again).same === true && data(again).mediaType === 'application/json', 'made again from its receipt: the same');
  const conf2 = await store.transact('o', tx => tx.lrs.config(tenantId));
  await run('integ.configure_lrs', { ...lrsIn, basis: 'consent', revision: conf2.revision }, 'o');
  const asked = await run('integ.export_xapi', xIn, 'o');
  ok(code(asked) === 'ok' && data(asked).statements === 0, 'on the basis of consent: nobody who did not give it');
  ok(data(await run('integ.get_export', { tenantId, exportId: data(xp)?.receipt.id }, 'o')).same === false, 'made again now: not the same');
  const conf3 = await store.transact('o', tx => tx.lrs.config(tenantId));
  await run('integ.configure_lrs', { ...lrsIn, basis: 'school', revision: conf3.revision }, 'o');
  for (const f of ['report_exports', 'lrs']) {
    await run('org.set_feature', { tenantId, feature: f, enabled: false }, 'o');
    refused(await run('integ.export_xapi', xIn, 'o'), 'switched_off', `${f} off: no xAPI export`);
    await run('org.set_feature', { tenantId, feature: f, enabled: true }, 'o');
  }

  /* 4 · wellbeing: the thresholds */
  refused(await run('agents.set_wellbeing_rules', { tenantId, thresholds: { lateNights: 4 }, revision: 0 }, 't'), 'not_allowed', 'a teacher sets no thresholds');
  refused(await run('agents.set_wellbeing_rules', { tenantId, thresholds: { lateNights: 4 }, revision: 0 }, 'r'), 'not_allowed', 'nor a reviewer');
  ok(code(await run('agents.set_wellbeing_rules', { tenantId, thresholds: { windowDays: 1000 }, revision: 0 }, 'c')) === 'input.invalid', 'a threshold out of range');
  const rules = await run('agents.set_wellbeing_rules', { tenantId, thresholds: { lateNights: 4 }, revision: 0 }, 'c');
  ok(code(rules) === 'ok' && data(rules).thresholds.windowDays === 28, 'the school’s counsellor sets the thresholds (WellbeingRulesSet)');
  ok(code(await run('agents.get_wellbeing_rules', { tenantId }, 't')) === 'ok', 'every member may read them');

  /* 5 · a scan: drafts for the two roles only */
  for (const p of ['o', 't', 'l1', 'g']) refused(await run('agents.scan_wellbeing', { tenantId }, p), 'not_allowed', `${p} scans nothing`);
  const byAgent = await run('agents.scan_wellbeing', { tenantId }, 'r', 'agent');
  ok(code(byAgent) === 'ok' && data(byAgent).learners === 2 && data(byAgent).raised === 2, 'an agent scans for r: the learners of the maths department, two drafts (WellbeingScanned)');
  const scan = await run('agents.scan_wellbeing', { tenantId }, 'c');
  ok(code(scan) === 'ok' && data(scan).learners === 3 && data(scan).raised === 0 && data(scan).updated === 0, 'c scans the whole school: nothing new');
  const list = data(await run('agents.list_wellbeing_alerts', { tenantId }, 'c'));
  ok(list.alerts.length === 2 && list.alerts.every(a => a.status === 'new' && a.reviewed === false && a.origin === 'agent'), 'two alerts, drafts no person has reviewed');
  const alertOf = p => list.alerts.find(a => a.learnerId === p);
  const a1 = alertOf('l1');
  const a2 = alertOf('l2');
  ok(a1?.signals.map(s => s.kind).join() === 'activity_drop' && a1.signals[0].refs.length === 4, 'l1: a sudden drop of hand-ins, with the hand-ins it rests on');
  ok(a2?.signals.map(s => s.kind).join() === 'late_nights' && a2.signals[0].params.count === 4, 'l2: many late nights of work');
  ok(!alertOf('m'), 'm, at an even pace, has none');
  for (const p of ['o', 't', 'u', 'l1', 'g']) {
    const r = await run('agents.list_wellbeing_alerts', { tenantId }, p);
    ok(why(r) === 'not_allowed', `${p} lists no alert`);
    ok(code(await run('agents.get_wellbeing_alert', { tenantId, alertId: a1.id }, p)) === 'state.not_found', `to ${p} an alert does not exist`);
  }
  ok(code(await run('agents.list_wellbeing_alerts', { tenantId }, 'c', 'agent')) === 'auth.forbidden', 'an agent reads no alert: a person does');
  const card1 = data(await run('agents.get_wellbeing_alert', { tenantId, alertId: a1.id }, 'r'));
  ok(
    card1.explanation.key === 'inst.wellbeing.explain' && card1.explanation.not === 'inst.wellbeing.explain_not' && card1.youMay.contact === false,
    'the card explains how the alert was made and what it is not; a reviewer may not invite anyone',
  );
  // S3-05 (phase-4 review): the reviewer may hand it on; the counsellor is never offered to hand it to themselves
  const cardC = data(await run('agents.get_wellbeing_alert', { tenantId, alertId: a1.id }, 'c'));
  ok(card1.youMay.escalate === true && cardC.youMay.escalate === false, 'a reviewer may hand it to the counsellor; the counsellor is not offered that');

  /* 6 · review: nothing leaves before a person; only a counsellor invites someone to talk */
  refused(
    await run('agents.route_wellbeing_alert', { tenantId, alertId: a1.id, to: 'learner', note: 'Talk', revision: 1 }, 'c'),
    'review_first',
    'nothing leaves before a person reviewed the alert',
  );
  refused(
    await run('agents.route_wellbeing_alert', { tenantId, alertId: a1.id, to: 'guardians', note: 'Talk', revision: 1 }, 'r'),
    'counsellor_only',
    'a reviewer invites nobody',
  );
  refused(await run('agents.review_wellbeing_alert', { tenantId, alertId: a1.id, decision: 'note', revision: 1 }, 'r'), 'note_needed', 'a note has its text');
  const ack = await run('agents.review_wellbeing_alert', { tenantId, alertId: a1.id, decision: 'acknowledge', note: 'Missed the last sheets', revision: 1 }, 'r');
  ok(code(ack) === 'ok' && data(ack).alert.status === 'acknowledged', 'r acknowledges it, with a note (WellbeingAlertReviewed)');
  ok(code(await run('agents.review_wellbeing_alert', { tenantId, alertId: a1.id, decision: 'dismiss', revision: 1 }, 'r')) === 'state.stale_revision', 'a stale revision');
  const esc = await run('agents.route_wellbeing_alert', { tenantId, alertId: a1.id, to: 'counsellor', revision: 2 }, 'r');
  ok(code(esc) === 'ok' && data(esc).alert.status === 'escalated' && data(esc).review.recipients === 1, 'r hands it to the counsellor (WellbeingAlertRouted)');
  const toC = await told('c');
  ok(toC.length === 1 && toC[0].kind === 'wellbeing.escalated' && toC[0].params.alertId === a1.id, 'c is told, with the alert’s id only');
  for (const p of ['l1', 'g', 't', 'o']) ok((await told(p)).length === 0, `${p} is told nothing`);
  refused(
    await run('agents.route_wellbeing_alert', { tenantId, alertId: a1.id, to: 'learner', revision: 3 }, 'c'),
    'note_needed',
    'an invitation is written down: why',
  );
  const inv1 = await run('agents.route_wellbeing_alert', { tenantId, alertId: a1.id, to: 'learner', note: 'Check in after class', revision: 3 }, 'c');
  ok(code(inv1) === 'ok' && data(inv1).alert.status === 'contacted', 'c invites l1 to talk');
  const toL = await told('l1');
  ok(
    toL.length === 1 && toL[0].kind === 'wellbeing.contact' && JSON.stringify(toL[0].params) === JSON.stringify({ from: 'c', learnerId: 'l1' }),
    'l1 is invited: who would like to talk and about whom — no signal, no note, no alert',
  );
  const inv2 = await run('agents.route_wellbeing_alert', { tenantId, alertId: a1.id, to: 'teachers', note: 'Ask t to keep an eye', revision: 4 }, 'c');
  ok(code(inv2) === 'ok' && (await told('t')).length === 1, 'c invites l1’s teacher to talk');
  ok((await told('g')).length === 0 && (await told('u')).length === 0, 'nobody else');
  const history = data(await run('agents.get_wellbeing_alert', { tenantId, alertId: a1.id }, 'c')).history;
  ok(history.map(h => h.action).join() === 'acknowledge,escalate,contact,contact', 'the history of the alert, with who did what');
  const dis = await run('agents.review_wellbeing_alert', { tenantId, alertId: a2.id, decision: 'dismiss', note: 'Exam week', revision: 1 }, 'c');
  ok(code(dis) === 'ok' && data(dis).alert.status === 'dismissed', 'c dismisses l2’s');
  refused(
    await run('agents.route_wellbeing_alert', { tenantId, alertId: a2.id, to: 'counsellor', revision: 2 }, 'c'),
    'closed',
    'a dismissed alert goes nowhere',
  );
  ok(data(await run('agents.scan_wellbeing', { tenantId }, 'c')).raised === 0, 'a scan does not raise again what a person dismissed');
  ok(
    data(await run('agents.list_wellbeing_alerts', { tenantId, open: false }, 'r')).alerts.every(a => a.learnerId !== 'm'),
    'r sees only the alerts of the department’s learners',
  );

  /* 7 · the switches */
  for (const f of ['wellbeing_alerts', 'lrs']) {
    ok(code(await run('org.set_feature', { tenantId, feature: f, enabled: false }, 'o')) === 'ok', `the owner switches ${f} off`);
    for (const op of FEATURE_OPERATIONS[f]) {
      const r = await call(op, { tenantId }, f === 'lrs' ? 'o' : 'c');
      ok(why(r) === 'switched_off' || code(r) === 'input.invalid', `${op}: off (got ${why(r)})`);
    }
    await run('org.set_feature', { tenantId, feature: f, enabled: true }, 'o');
  }

  /* 8 · the LRS stops and goes */
  const retried = await run('integ.retry_lrs_statements', { tenantId, cancelled: true }, 'o');
  ok(code(retried) === 'ok' || (retried.ok && retried.value.noop), 'o asks for what failed to be tried again');
  const removed = await run('integ.remove_lrs', { tenantId }, 'o');
  ok(code(removed) === 'ok' && data(removed).removed === true, 'o removes the LRS (LrsRemoved); the record stays');
  ok(data(await run('integ.get_lrs_status', { tenantId }, 'o')).configured === false, 'no LRS any more');
  refused(await run('integ.set_lrs_sending', { tenantId, sending: true, revision: 1 }, 'o'), 'not_configured', 'nothing to switch on');
  ok((await store.transact('o', tx => tx.lrs.statements(tenantId, { limit: 100 }))).length === 14, 'the record of what was sent stays for its retention');

  /* every command emits, is audited; the events carry ids */
  const ops = [
    'integ.configure_lrs',
    'integ.set_lrs_sending',
    'integ.remove_lrs',
    'integ.export_xapi',
    'agents.set_wellbeing_rules',
    'agents.scan_wellbeing',
    'agents.review_wellbeing_alert',
    'agents.route_wellbeing_alert',
  ];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(named.length >= ops.length && named.every(t => types.has(t)), 'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '));
  ok(types.has('noema.integ.LrsConfigured.v1') && types.has('noema.agents.WellbeingAlertRouted.v1'), 'the plan’s events');
  const leaky = (await all()).filter(e => /Missed the last|Check in after|keep an eye|Exam week|very-secret|k-1234/i.test(JSON.stringify(e.data)));
  ok(!leaky.length, 'the events carry ids, never a note or a secret');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(
    ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change is audited: ' + ops.filter(op => !audit.some(r => r.action === op && r.outcome === 'ok')).join(', '),
  );
  ok(audit.some(r => r.action === 'agents.route_wellbeing_alert' && r.outcome === 'denied' && r.reasons.join() === 'review_first'), 'a refusal is audited with its rule');
  ok(!audit.some(r => /Missed the last|Check in after|very-secret/.test(JSON.stringify(r))), 'the audit keeps codes, never a note or a secret');
  for (const loc of LOCS) {
    const lrs = arb('inst-lrs', loc);
    const wb = arb('inst-wellbeing', loc);
    const absent = [
      ...LRS.LRS_RULES.map(r => [lrs, `inst.lrs.problem.${r}`]),
      ...LRS.LRS_KINDS.map(r => [lrs, `inst.lrs.kind.${r}`]),
      ...LRS.LRS_STATEMENT_STATUSES.map(r => [lrs, `inst.lrs.statement.${r}`]),
      ...W.WELLBEING_RULES.map(r => [wb, `inst.wellbeing.problem.${r}`]),
      ...W.WELLBEING_SIGNALS.map(r => [wb, `inst.wellbeing.signal.${r}`]),
      ...W.ALERT_STATUSES.map(r => [wb, `inst.wellbeing.status.${r}`]),
      ...W.ALERT_ACTIONS.map(r => [wb, `inst.wellbeing.action.${r}`]),
      ...W.ROUTE_TARGETS.map(r => [wb, `inst.wellbeing.target.${r}`]),
      [wb, 'inst.wellbeing.explain'],
      [wb, 'inst.wellbeing.explain_not'],
    ]
      .filter(([cat, k]) => typeof cat[k] !== 'string')
      .map(([, k]) => k);
    ok(!absent.length, `${loc}: every refusal, signal, status, action and target has its words (${absent.join(', ')})`);
    const school = arb('inst-school', loc);
    ok(
      typeof school['inst.school.role.counsellor'] === 'string' && typeof school['inst.school.role.wellbeing_reviewer'] === 'string',
      `${loc}: the two roles have their names`,
    );
    ok(
      ['wellbeing.escalated', 'wellbeing.contact', 'wellbeing.role'].every(k => typeof arb('inst-notify', loc)[`inst.notify.kind.${k}.title`] === 'string'),
      `${loc}: the notifications have their words`,
    );
    ok(!/alert|Hinweis|ειδοποίηση|alerte|сигнал/i.test(arb('inst-notify', loc)['inst.notify.kind.wellbeing.contact.title']), `${loc}: an invitation never says “alert”`);
  }
  ok([...refusals].length >= 8, `the refusals met here (${[...refusals].sort().join(', ')})`);

  console.log(`lrs_wellbeing: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
