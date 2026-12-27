#!/usr/bin/env node
// Gate of plan S1-SSO (docs/adr/079): a school's accounts and rosters over the operation bus, in memory, offline (fakes for
// Supabase Auth's admin API, the DNS and the remote sources). Roster import from a CSV of the school's own: see what will
// change before it does (preview → apply), an apply of a plan that moved on is refused, a second import of the same data
// changes nothing (the ExternalIdMap), a person left out is removed, one back is restored. OneRoster 1.2 as CSV files and
// over REST, a source that keeps in sync and a sync that would remove too much waits for a person. Single sign-on: a
// connection with the school's own domains (never a public mail service), proved by a DNS record, found by an address
// before anyone is signed in. SCIM 2.0 provisioning from the identity provider with a token shown once. Children sign in
// without a password: a picture code and a QR card each, wrong codes from three addresses lock a card, many addresses' wrong tries pause the class's
// page, a card can be rotated. The tenant's switch `sso`. Every command emits its event and is audited; every rule has
// its words in five languages.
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
  const { handleSsoOperations } = await src('features/identity/application/sso.ts');
  const { handleRosterOperations, syncDue, noMailAddress } = await src('features/integrations/application/roster.ts');
  const { handleEnrolmentLifeOperations } = await src('features/enrolment/application/life.ts');
  const { scimEndpoint, SCIM_MAX_BODY } = await src('features/integrations/application/roster-scim.ts');
  const { readBody, bodyBudget } = await src('interfaces/body.ts');
  const { NoemaError } = await src('kernel/errors.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryRosterDue } = await src('adapters/memory/tenancy.ts');
  const { memoryAuthAdmin } = await src('adapters/memory/auth-admin.ts');
  const { aesSecretBox } = await src('adapters/crypto/secret-box.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { ROSTER_END_REASON } = await src('contracts/enrolment.ts');
  const { rosterConnector } = await src('adapters/roster/index.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { SSO_RULES, PICTURES } = await src('contracts/sso.ts');
  const { ROSTER_RULES } = await src('contracts/roster.ts');

  const D = (m, d, h = 10) => Date.UTC(2027, m - 1, d, h);
  let now = D(1, 4, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => require('crypto').randomBytes(k);
  const dns = fixedDns();
  const auth = memoryAuthAdmin({ now: clock });
  const secrets = aesSecretBox(new Uint8Array(32).fill(7));

  // a OneRoster 1.2 REST server, offline: its token and three lists, which the test changes between syncs
  const sis = {
    users: [],
    classes: [],
    enrollments: [],
    secret: 'sis-secret',
    down: false,
  };
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(url);
    const answer = (status, body) => ({ status, text: async () => JSON.stringify(body) });
    if (sis.down) throw new Error('connect ECONNREFUSED');
    if (url === 'https://sis.example.edu/oauth/token') {
      const basic = Buffer.from(`noema:${sis.secret}`).toString('base64');
      return init.headers.authorization === `Basic ${basic}` ? answer(200, { access_token: 'tok' }) : answer(401, {});
    }
    const m = /^https:\/\/sis\.example\.edu\/ims\/oneroster\/rostering\/v1p2\/(users|classes|enrollments)\?limit=(\d+)&offset=(\d+)$/.exec(
      url,
    );
    if (m && init.headers.authorization === 'Bearer tok')
      return answer(200, { [m[1]]: sis[m[1]].slice(Number(m[3]), Number(m[3]) + Number(m[2])) });
    return answer(404, {});
  };
  const connector = rosterConnector({ fetch, now: clock });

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
  handleSchoolOperations(bus, { ...deps, random, dns });
  const { metadataReader } = await src('adapters/sso/metadata.ts');
  handleSsoOperations(bus, {
    ...deps,
    random,
    dns,
    auth,
    secrets,
    metadata: metadataReader(fetch),
    scimUrl: 'https://api.example.test/scim/v2',
  });
  const cipher = ephemeralCipher();
  const rosters = handleRosterOperations(bus, { ...deps, connector, auth, secrets, cipher });
  handleEnrolmentLifeOperations(bus, { ...deps, random, cipher });
  const scimBudget = bodyBudget(64 * 1024 * 1024);
  const scimLog = [];
  const scim = scimEndpoint({
    ...deps,
    service: rosters,
    readBody: r => readBody(r, SCIM_MAX_BODY, scimBudget, 'scim'),
    failed: e => scimLog.push(e.code),
  });

  const who = (id, kind = 'teacher') =>
    id === 'anonymous'
      ? { principal: { id, kind: 'learner', scopes: [] }, correlationId: `corr-anon-${++n}` }
      : { principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` };
  const commands = new Set(
    defaultRegistry()
      .list()
      .filter(d => d.kind === 'command')
      .map(d => d.name),
  );
  const emitted = new Map();
  const run = async (op, input, asker, client) => {
    const r = await bus.call(op, input, client === undefined ? who(asker) : { ...who(asker), client });
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const data = r => (r.ok ? r.value.data : null);
  const all = async () => (await outbox.pending(100000)).map(r => r.event);
  const arb = (comp, loc) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];
  const members = tenantId => store.transact('o', tx => tx.tenancy.members(tenantId, { limit: 10000 }));
  const active = async tenantId => (await members(tenantId)).filter(m => m.status === 'active');
  const acct = email => auth.accounts.get(email.toLowerCase());

  /* a school whose owner o is there; t teaches by hand */
  const tenantId = 'tn_lyceum1';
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
  await store.transact('o', tx =>
    tx.tenancy.addMembership({ tenantId, personId: 't', roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }),
  );
  const root = data(await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum of Athens' }, 'o'));
  const upper = data(await run('org.create_unit', { tenantId, parentId: root.id, kind: 'section', name: 'Upper school' }, 'o'));

  /* 1 · a CSV of the school's own: preview, then apply */
  ok(
    why(await run('integ.connect_roster_source', { tenantId, kind: 'csv', name: 'Office CSV' }, 't')) === 'auth.forbidden',
    'a teacher connects no source',
  );
  ok(
    why(await run('integ.connect_roster_source', { tenantId, kind: 'csv', name: 'Office CSV', parentUnitId: 'ou_nothere1' }, 'o')) ===
      'unit_unknown',
    'new classes go under a unit of the tree',
  );
  const csvSrc = data(await run('integ.connect_roster_source', { tenantId, kind: 'csv', name: 'Office CSV', parentUnitId: upper.id }, 'o'));
  ok(csvSrc && csvSrc.kind === 'csv' && csvSrc.secretKept === false, 'the owner connects the office’s CSV (RosterSourceConnected)');
  const CSV1 = [
    'id;role;given_name;family_name;email;grade;class_id;class;guardian_of',
    'L1;learner;Lena;Kara;lena@school.example.org;2;C2B;2B maths;',
    'L2;learner;Nikos;Papas;nikos@school.example.org;2;C2B;2B maths;',
    'L2;learner;Nikos;Papas;nikos@school.example.org;2;CGR;Greek A;',
    'L3;pupil;Maria;Ioannou;;2;CGR;Greek A;',
    'T1;teacher;Eleni;Dimou;eleni@school.example.org;;C2B;2B maths;',
    'G1;parent;Anna;Kara;anna@mail.example.com;;;;L1',
    'X1;learner;Bad;Mail;not-an-address;;C2B;2B maths;',
    'Y1;wizard;Merlin;Old;merlin@school.example.org;;;;',
  ].join('\n');
  const pre1 = await run('integ.preview_roster_import', { tenantId, sourceId: csvSrc.id, csv: CSV1 }, 'o');
  const p1 = data(pre1);
  ok(p1 && p1.status === 'previewed' && p1.counts.add >= 7, `the preview says what will be added (${JSON.stringify(p1?.counts)})`);
  ok(
    p1 && p1.problems.some(x => x.code === 'bad_email') && p1.problems.some(x => x.code === 'bad_role'),
    `a bad address and an unknown role are problems, not changes (${JSON.stringify(p1?.problems)})`,
  );
  ok(
    p1 && p1.changes.some(c => c.kind === 'class' && c.action === 'add' && c.label === '2B maths'),
    'a class to add is named in the preview',
  );
  ok((await active(tenantId)).length === 2 && auth.accounts.size === 0, 'a preview changes nothing: no member, no account');
  ok(
    why(await run('integ.apply_roster_import', { tenantId, runId: p1.id, digest: p1.digest }, 'o')) === 'no_dpa',
    'no import before the school signed the DPA',
  );
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  ok(
    why(await run('integ.apply_roster_import', { tenantId, runId: p1.id, digest: 'f'.repeat(64) }, 'o')) === 'plan_changed',
    'an apply of another plan than the one seen is refused',
  );
  const ap1 = await run('integ.apply_roster_import', { tenantId, runId: p1.id, digest: p1.digest }, 'o');
  ok(code(ap1) === 'ok' && data(ap1).status === 'applied', 'the plan seen is applied (RosterImported)');
  const lena = acct('lena@school.example.org');
  const eleni = acct('eleni@school.example.org');
  ok(lena && eleni && auth.accounts.size === 5, `an account for each person with or without an address (${auth.accounts.size})`);
  ok((await active(tenantId)).length === 7, `five new members (${(await active(tenantId)).length - 2})`);
  const spaces = await store.transact('o', tx => tx.classroom.spaces(tenantId));
  const c2b = spaces.find(s => s.title === '2B maths');
  const cgr = spaces.find(s => s.title === 'Greek A');
  ok(c2b && cgr, 'its classes are there');
  const tree = data(await run('org.get_tree', { tenantId }, 'o'));
  ok(tree && tree.units.filter(u => u.kind === 'class' && u.parentId === upper.id).length === 2, 'under the unit the source names');
  const inC2b = await store.transact('o', tx => tx.classroom.members(c2b.id));
  ok(
    inC2b.some(e => e.personId === lena && e.role === 'learner') && inC2b.some(e => e.personId === eleni && e.role === 'teacher'),
    'learners and the teacher enrolled in 2B',
  );
  const anna = acct('anna@mail.example.com');
  const rel = await store.transact('o', tx => tx.access.relations(tenantId));
  ok(
    rel.some(r => r.subjectId === anna && r.relation === 'guardian_of' && r.objectId === lena),
    'the guardian is Lena’s guardian',
  );
  ok(
    why(await run('integ.apply_roster_import', { tenantId, runId: p1.id, digest: p1.digest }, 'o')) === 'run_closed',
    'a run is applied once',
  );

  /* 2 · the same data again changes nothing */
  const p2 = data(await run('integ.preview_roster_import', { tenantId, sourceId: csvSrc.id, csv: CSV1 }, 'o'));
  ok(
    p2 && p2.counts.add === 0 && p2.counts.update === 0 && p2.counts.remove === 0 && p2.counts.unchanged > 0,
    `a second import of the same data changes nothing (${JSON.stringify(p2?.counts)})`,
  );
  const ap2 = await run('integ.apply_roster_import', { tenantId, runId: p2.id, digest: p2.digest }, 'o');
  ok(code(ap2) === 'ok' && (await active(tenantId)).length === 7 && auth.accounts.size === 5, 'and applying it changes nothing');

  /* 3 · a learner left out is removed; one back is restored; a grade changes */
  const CSV2 = CSV1.split('\n')
    .filter(l => !l.startsWith('L3;'))
    .map(l => l.replace('L2;learner;Nikos;Papas;nikos@school.example.org;2;', 'L2;learner;Nikos;Papas;nikos@school.example.org;3;'))
    .join('\n');
  const p3 = data(await run('integ.preview_roster_import', { tenantId, sourceId: csvSrc.id, csv: CSV2 }, 'o'));
  ok(
    p3 && p3.counts.remove >= 1 && p3.counts.update >= 1,
    `Maria left out: removed; Nikos’s grade: updated (${JSON.stringify(p3?.counts)})`,
  );
  await run('integ.apply_roster_import', { tenantId, runId: p3.id, digest: p3.digest }, 'o');
  ok((await active(tenantId)).length === 6, 'Maria’s membership ended');
  {
    // S1-ENR: every change of an enrolment has a reason and a line of history, a source's end too (withdraw, roster_sync)
    const maria = acct(noMailAddress(tenantId, csvSrc.id, 'L3'));
    const history = await store.transact('o', tx => tx.enrolment.changes(tenantId, maria));
    const ends = history.filter(c => c.action === 'withdraw' && c.toState === 'withdrawn' && c.changedBy === 'o');
    const reasons = await Promise.all(ends.map(async c => JSON.parse(await cipher.open(c.reasonSealed, `${tenantId}|${c.id}|reason`))));
    ok(
      ends.length === 1 && ends[0].fromState === 'active' && reasons[0] === ROSTER_END_REASON,
      `Maria’s enrolment ended by the source keeps its line of history, reason ${ROSTER_END_REASON} (${JSON.stringify(history.map(c => [c.action, c.fromState, c.toState]))})`,
    );
    const record = data(await run('enrol.get_history', { tenantId, personId: maria }, 'o'));
    ok(
      record?.changes?.some?.(c => c.action === 'withdraw' && c.reason === ROSTER_END_REASON),
      `enrol.get_history shows it with its reason (${JSON.stringify(record)?.slice(0, 200)})`,
    );
  }
  const p4 = data(await run('integ.preview_roster_import', { tenantId, sourceId: csvSrc.id, csv: CSV1 }, 'o'));
  ok(p4 && p4.counts.restore >= 1, `Maria back: restored (${JSON.stringify(p4?.counts)})`);
  // the plan moved on: an older preview no longer applies
  const p4b = data(await run('integ.preview_roster_import', { tenantId, sourceId: csvSrc.id, csv: CSV1 }, 'o'));
  await run('integ.apply_roster_import', { tenantId, runId: p4b.id, digest: p4b.digest }, 'o');
  ok(
    why(await run('integ.apply_roster_import', { tenantId, runId: p4.id, digest: p4.digest }, 'o')) === 'plan_changed',
    'a preview older than an apply is refused (plan_changed)',
  );
  ok((await active(tenantId)).length === 7 && auth.accounts.size === 5, 'Maria is a member again, with the same account');
  const report = data(await run('integ.get_import_report', { tenantId, runId: p1.id }, 'o'));
  ok(
    report && report.status === 'applied' && Array.isArray(report.changes) && report.changes.length > 0,
    'the report of a run names its changes',
  );

  {
    // S1-06: a person the school took out by hand stays out: their add is held in the report until a manager readmits them
    const maria = acct(noMailAddress(tenantId, csvSrc.id, 'L3'));
    ok(
      code(await run('iam.remove_member', { tenantId, personId: maria }, 'o')) === 'ok',
      'S1-06: the owner ends Maria’s membership by hand',
    );
    const mapNow = await store.transact('o', tx => tx.roster.map(tenantId, csvSrc.id));
    const onList = await store.transact('o', tx => tx.roster.held(tenantId, csvSrc.id, [{ externalId: 'L3', email: null }], Date.now()));
    ok(
      !mapNow.some(e => e.personId === maria || e.externalId.includes('L3')) && onList.length === 1 && onList[0] === 'L3',
      'S1-06: the source forgets her; the tenant’s suppression list holds her (S1-R2-06)',
    );
    const h1 = data(await run('integ.preview_roster_import', { tenantId, sourceId: csvSrc.id, csv: CSV1 }, 'o'));
    ok(
      h1 &&
        h1.counts.held === 2 &&
        h1.counts.add === 0 &&
        h1.changes.some(c => c.kind === 'person' && c.action === 'held' && c.externalId === 'L3'),
      `S1-06: the CSV that still lists her plans a held change, not an add (${JSON.stringify(h1?.counts)})`,
    );
    ok(
      code(await run('integ.apply_roster_import', { tenantId, runId: h1.id, digest: h1.digest }, 'o')) === 'ok' &&
        !(await active(tenantId)).some(m => m.personId === maria),
      'S1-06: applying it does not bring her back',
    );
    ok(
      why(await run('integ.readmit_roster_person', { tenantId, sourceId: csvSrc.id, externalId: 'L3' }, 't')) === 'auth.forbidden',
      'S1-06: a teacher readmits nobody',
    );
    const no = data(await run('integ.readmit_roster_person', { tenantId, sourceId: csvSrc.id, externalId: 'L1' }, 'o'));
    ok(no && no.readmitted === false, 'S1-06: readmitting someone not held changes nothing');
    const yes = data(await run('integ.readmit_roster_person', { tenantId, sourceId: csvSrc.id, externalId: 'L3' }, 'o'));
    ok(
      yes &&
        yes.readmitted === true &&
        (await all()).some(e => e.type === 'noema.integ.RosterPersonReadmitted.v1' && !JSON.stringify(e.data).includes('L3')),
      'S1-06: a manager readmits her (RosterPersonReadmitted, ids only)',
    );
    const h2 = data(await run('integ.preview_roster_import', { tenantId, sourceId: csvSrc.id, csv: CSV1 }, 'o'));
    ok(
      h2 && h2.counts.held === 0 && h2.counts.add === 2,
      `S1-06: the next import adds her and her enrolment (${JSON.stringify(h2?.counts)})`,
    );
    await run('integ.apply_roster_import', { tenantId, runId: h2.id, digest: h2.digest }, 'o');
    ok(
      (await active(tenantId)).some(m => m.personId === maria) && auth.accounts.size === 5,
      'S1-06: she is a member again, with the same account',
    );
  }

  /* 4 · OneRoster 1.2 CSV files */
  const orSrc = data(await run('integ.connect_roster_source', { tenantId, kind: 'oneroster_csv', name: 'SIS export' }, 'o'));
  const files = {
    'users.csv':
      'sourcedId,status,enabledUser,role,givenName,familyName,email,grades,agentSourcedIds\nu1,active,true,student,Petros,Alexiou,petros@school.example.org,05,\nu2,active,true,teacher,Sofia,Nikolaou,sofia@school.example.org,,\nu3,tobedeleted,true,student,Old,Gone,old@school.example.org,05,\n',
    'classes.csv': 'sourcedId,status,title\nk1,active,5A science\n',
    'enrollments.csv': 'sourcedId,status,classSourcedId,userSourcedId,role\ne1,active,k1,u1,student\ne2,active,k1,u2,teacher\n',
  };
  const or1 = await run('integ.sync_oneroster', { tenantId, sourceId: orSrc.id, files }, 'o');
  ok(code(or1) === 'ok' && ['previewed', 'applied'].includes(data(or1).status), `OneRoster CSV files are read (${data(or1)?.status})`);
  if (data(or1)?.status === 'previewed')
    await run('integ.apply_roster_import', { tenantId, runId: data(or1).id, digest: data(or1).digest }, 'o');
  ok(acct('petros@school.example.org') && !acct('old@school.example.org'), 'a user to be deleted is not brought');
  const or2 = data(await run('integ.sync_oneroster', { tenantId, sourceId: orSrc.id, files }, 'o'));
  ok(or2 && or2.counts.add === 0 && or2.counts.remove === 0, 'the same files again change nothing');

  /* 5 · OneRoster REST that keeps in sync */
  ok(
    why(
      await run(
        'integ.connect_roster_source',
        {
          tenantId,
          kind: 'oneroster_rest',
          name: 'SIS',
          baseUrl: 'https://sis.example.edu',
          tokenUrl: 'https://sis.example.edu/oauth/token',
          clientId: 'noema',
        },
        'o',
      ),
    ) === 'secret_missing',
    'a remote source needs its secret',
  );
  const restSrc = data(
    await run(
      'integ.connect_roster_source',
      {
        tenantId,
        kind: 'oneroster_rest',
        name: 'SIS',
        baseUrl: 'https://sis.example.edu',
        tokenUrl: 'https://sis.example.edu/oauth/token',
        clientId: 'noema',
        secret: 'sis-secret',
        everyHours: 6,
        autoApply: true,
      },
      'o',
    ),
  );
  ok(restSrc && restSrc.secretKept && !JSON.stringify(restSrc).includes('sis-secret'), 'its secret is kept sealed and never shown');
  {
    // S1-04: a change that would send the secret to another host needs it again; the same host keeps it
    const moved = over =>
      run(
        'integ.connect_roster_source',
        { tenantId, sourceId: restSrc.id, revision: restSrc.revision, kind: 'oneroster_rest', name: 'SIS', ...over },
        'o',
      );
    ok(
      why(await moved({ baseUrl: 'https://evil.example.net' })) === 'secret_missing',
      'S1-04: a base address on another host needs the secret again',
    );
    ok(
      why(await moved({ tokenUrl: 'https://evil.example.net/oauth/token' })) === 'secret_missing',
      'S1-04: so does a token address on another host',
    );
    const samePlace = data(await moved({ tokenUrl: 'https://SIS.example.edu:443/oauth2/token' }));
    ok(samePlace && samePlace.secretKept, 'S1-04: another path on the same origin keeps it');
    const back = data(
      await run(
        'integ.connect_roster_source',
        {
          tenantId,
          sourceId: restSrc.id,
          revision: samePlace.revision,
          kind: 'oneroster_rest',
          name: 'SIS',
          tokenUrl: 'https://sis.example.edu/oauth/token',
        },
        'o',
      ),
    );
    restSrc.revision = back.revision;
  }
  for (let i = 1; i <= 20; i++)
    sis.users.push({
      sourcedId: `r${i}`,
      status: 'active',
      roles: [{ roleType: 'primary', role: 'student' }],
      givenName: `Kid${i}`,
      familyName: 'Rest',
      email: `kid${i}@school.example.org`,
      grades: ['04'],
    });
  sis.classes.push({ sourcedId: 'rk1', status: 'active', title: '4C' });
  for (let i = 1; i <= 20; i++)
    sis.enrollments.push({
      sourcedId: `re${i}`,
      status: 'active',
      role: 'student',
      class: { sourcedId: 'rk1' },
      user: { sourcedId: `r${i}` },
    });
  const s1 = await run('integ.sync_roster', { tenantId, sourceId: restSrc.id }, 'o');
  ok(
    code(s1) === 'ok' && data(s1).status === 'applied' && data(s1).counts.add === 41,
    `a sync applies by itself: 20 people, a class, 20 enrolments (${JSON.stringify(data(s1)?.counts ?? s1.error)})`,
  );
  const s2 = data(await run('integ.sync_roster', { tenantId, sourceId: restSrc.id }, 'o'));
  ok(s2 && s2.counts.add === 0 && s2.counts.update === 0 && s2.counts.remove === 0, 'a second sync of the same data changes nothing');
  sis.users.splice(0, 15);
  const s3 = data(await run('integ.sync_roster', { tenantId, sourceId: restSrc.id }, 'o'));
  ok(s3 && s3.status === 'held' && s3.heldFor, `a sync that would remove too much waits for a person (${s3?.status})`);
  ok(
    acct('kid1@school.example.org') && (await active(tenantId)).some(m => m.personId === acct('kid1@school.example.org')),
    'and removed nobody',
  );
  const status = data(await run('integ.get_sync_status', { tenantId }, 'o'));
  const restView = status.sources.find(s => s.id === restSrc.id);
  ok(restView && restView.waiting.length === 1 && restView.nextSyncAt, 'the sync status shows the run that waits and the next sync');
  await run('integ.apply_roster_import', { tenantId, runId: s3.id, digest: s3.digest }, 'o');
  ok(!(await active(tenantId)).some(m => m.personId === acct('kid1@school.example.org')), 'a person applies it');
  sis.down = true;
  const s4 = await run('integ.sync_roster', { tenantId, sourceId: restSrc.id }, 'o');
  ok(why(s4) === 'source_unreachable', 'a source that does not answer: source_unreachable');
  ok(
    data(await run('integ.get_sync_status', { tenantId }, 'o')).sources.find(s => s.id === restSrc.id).lastError,
    'its last error is shown',
  );
  sis.down = false;
  now += 7 * 3_600_000;
  const due = memoryRosterDue(store);
  const before = calls.length;
  ok((await syncDue(rosters, due, now)) === 1 && calls.length > before, 'the schedule syncs a source that is due');

  /* 5b · the worker's queue never starves on a source that fails every time (phase-4 review S1-03) */
  const sourceOf = async id => await store.transact('o', tx => tx.roster.source(tenantId, id));
  const bad = data(
    await run(
      'integ.connect_roster_source',
      {
        tenantId,
        kind: 'oneroster_rest',
        name: 'Old SIS',
        baseUrl: 'https://old.example.edu',
        tokenUrl: 'https://old.example.edu/oauth/token',
        clientId: 'noema',
        secret: 'x-secret',
        everyHours: 1,
        autoApply: true,
      },
      'o',
    ),
  );
  now += 7 * 3_600_000;
  const logged = [];
  ok((await due.due(now, 1)).map(x => x.sourceId).join() === bad.id, 'the failing source is the oldest: first in the queue');
  ok((await syncDue(rosters, due, now, 1, (x, e) => logged.push(`${x.sourceId}:${e}`))) === 0, 'it fails');
  const bad1 = await sourceOf(bad.id);
  ok(
    bad1.failures === 1 && bad1.lastError && bad1.lastTriedAt === now && logged.length === 1,
    `its failure is kept and logged (${logged.join()})`,
  );
  ok(bad1.lastSyncAt === null, 'S1-R2-04: a failed try is not shown as the last sync (lastTriedAt apart)');
  const attention = async reason =>
    (await store.transact('o', tx => tx.notify.mine(null, 200, false))).filter(
      x => x.kind === 'roster.attention' && x.params.reason === reason && x.params.sourceId === bad.id,
    ).length;
  ok((await attention('failing')) === 1, 'S1-R2-04: the managers are told its syncs are failing');
  ok((await syncDue(rosters, due, now, 1)) === 1, 'the next pass, with room for one source only, syncs the healthy one: nothing starves');
  // each failure in a row doubles the wait before the next try, up to a day (S1-R2-04)
  ok(
    !(await due.due(now + 3_600_000, 100)).some(x => x.sourceId === bad.id) &&
      (await due.due(now + 2 * 3_600_000, 100)).some(x => x.sourceId === bad.id),
    'S1-R2-04: after one failure it waits two periods',
  );
  const view = (await run('integ.get_sync_status', { tenantId }, 'o')).value.data.sources.find(x => x.id === bad.id);
  ok(
    view && view.lastTriedAt && !view.lastSyncAt && view.nextSyncAt === new Date(now + 2 * 3_600_000).toISOString(),
    `S1-R2-04: the screen shows the try and the next one apart (${JSON.stringify(view && [view.lastTriedAt, view.lastSyncAt, view.nextSyncAt])})`,
  );
  for (let i = 0; i < 4; i++) {
    now += 24 * 3_600_000;
    await syncDue(rosters, due, now, 20);
  }
  const bad5 = await sourceOf(bad.id);
  ok(
    bad5.failures === 5 && bad5.status === 'paused' && bad5.pausedBy === 'failures',
    `five failures in a row pause it (${bad5.failures}, ${bad5.status}, ${bad5.pausedBy})`,
  );
  ok(
    (await attention('failing')) === 1 && (await attention('paused')) === 1,
    'S1-R2-04: … and the managers are told it paused (once each)',
  );
  ok(
    (await run('integ.get_sync_status', { tenantId }, 'o')).value.data.sources.find(x => x.id === bad.id).pausedBy === 'failures',
    'S1-R2-04: paused by its failures, apart from a manager’s pause',
  );
  ok(!(await due.due(now + 24 * 3_600_000, 100)).some(x => x.sourceId === bad.id), 'a paused source is never due');
  const resumed = data(
    await run(
      'integ.connect_roster_source',
      { tenantId, sourceId: bad.id, revision: bad5.revision, kind: 'oneroster_rest', name: 'Old SIS', status: 'active' },
      'o',
    ),
  );
  ok(
    resumed && (await sourceOf(bad.id)).failures === 0 && resumed.status === 'active' && !resumed.pausedBy,
    'a manager resumes it: the count starts again',
  );
  // S1-R2-04: a source whose manager left says so once, and the managers are told; a manager's change makes it theirs
  await store.transact('o', tx =>
    tx.tenancy.addMembership({ tenantId, personId: 'a2', roles: ['admin'], status: 'active', createdAt: now, updatedAt: now }),
  );
  const left = data(
    await run(
      'integ.connect_roster_source',
      {
        tenantId,
        kind: 'oneroster_rest',
        name: 'Left SIS',
        baseUrl: 'https://left.example.edu',
        tokenUrl: 'https://left.example.edu/oauth/token',
        clientId: 'noema',
        secret: 'x-secret',
        everyHours: 1,
      },
      'a2',
    ),
  );
  ok(left && left.status === 'active', 'another manager connects a source');
  await store.transact('o', tx => tx.tenancy.endMembership(tenantId, 'a2', now));
  ok(!(await due.due(now + 2 * 3_600_000, 100)).some(x => x.sourceId === left.id), 'S1-R2-04: its manager left: it is not synced');
  await due.due(now + 3 * 3_600_000, 100);
  const leftNow = await sourceOf(left.id);
  const toldLeft = (await store.transact('o', tx => tx.notify.mine(null, 200, false))).filter(
    x => x.kind === 'roster.attention' && x.params.sourceId === left.id && x.params.reason === 'manager_left',
  );
  ok(
    leftNow.lastError === 'manager_left' && toldLeft.length === 1,
    `S1-R2-04: … it says why, and the managers are told once (${leftNow.lastError}, ${toldLeft.length})`,
  );
  const leftView = (await run('integ.get_sync_status', { tenantId }, 'o')).value.data.sources.find(x => x.id === left.id);
  ok(leftView.lastError === 'manager_left' && !leftView.nextSyncAt, 'S1-R2-04: the screen shows why and no next sync');
  const rebound = data(
    await run(
      'integ.connect_roster_source',
      { tenantId, sourceId: left.id, revision: leftNow.revision, kind: 'oneroster_rest', name: 'Left SIS' },
      'o',
    ),
  );
  ok(
    rebound && !rebound.lastError && (await due.due(now + 24 * 3_600_000, 100)).some(x => x.sourceId === left.id),
    'S1-R2-04: a manager’s change makes it theirs and it syncs again',
  );
  await run(
    'integ.connect_roster_source',
    { tenantId, sourceId: left.id, revision: rebound.revision, kind: 'oneroster_rest', name: 'Left SIS', status: 'paused' },
    'o',
  );
  ok((await sourceOf(left.id)).pausedBy === 'manager', 'S1-R2-04: a manager’s pause says so');
  await run('org.set_feature', { tenantId, feature: 'sso', enabled: false }, 'o');
  ok(
    (await due.due(now + 24 * 3_600_000, 100)).length === 0,
    'the switch sso off: none of the tenant’s sources is due (they hold up no one)',
  );
  await run('org.set_feature', { tenantId, feature: 'sso', enabled: true }, 'o');
  ok((await due.due(now + 24 * 3_600_000, 100)).length === 2, 'on again: both are due (the paused one is not)');

  /* 6 · single sign-on */
  ok(
    why(await run('iam.configure_sso', { tenantId, kind: 'google', name: 'Google', domains: ['gmail.com'] }, 'o')) === 'domain_public',
    'a public mail service is nobody’s domain',
  );
  ok(
    why(await run('iam.configure_sso', { tenantId, kind: 'google', name: 'Google', domains: ['not a domain'] }, 'o')) === 'domain_invalid',
    'a domain is a host name',
  );
  ok(
    code(await run('iam.configure_sso', { tenantId, kind: 'google', name: 'Google', domains: ['school.example.org'] }, 't')) ===
      'auth.forbidden',
    'a teacher configures no sign-in',
  );
  const g = data(
    await run(
      'iam.configure_sso',
      { tenantId, kind: 'google', name: 'Google', domains: ['School.Example.org'], defaultRole: 'learner' },
      'o',
    ),
  );
  ok(
    g &&
      g.domains[0].domain === 'school.example.org' &&
      g.domains[0].verified === false &&
      g.domains[0].record.name === '_noema-verify.school.example.org',
    'the domain waits for its DNS record (SsoConfigured)',
  );
  ok(!data(await run('iam.find_sso', { email: 'lena@school.example.org' }, 'anonymous')).found, 'an unproved domain signs nobody in');
  const t1 = data(await run('iam.test_sso', { tenantId, connectionId: g.id }, 'o'));
  ok(
    t1 && t1.checks.some(c => c.code === 'domain' && c.status === 'warning') && t1.checks.some(c => c.code === 'no_verified_domain'),
    'the test says the record is missing (SsoTested)',
  );
  dns.records.set(g.domains[0].record.name, [g.domains[0].record.value]);
  const t2 = data(await run('iam.test_sso', { tenantId, connectionId: g.id }, 'o'));
  ok(t2 && t2.ok && t2.connection.domains[0].verified, 'the record found: the domain is proved');
  const f = data(await run('iam.find_sso', { email: 'Lena@School.example.org' }, 'anonymous'));
  ok(f && f.found && f.provider === 'google', 'an address of the domain finds Google, before anyone signs in');
  const other = 'tn_lyceum2';
  await store.transact('p', tx =>
    tx.tenancy.createTenant(
      {
        id: other,
        kind: 'school',
        name: 'Other',
        country: 'GR',
        status: 'active',
        enabled: true,
        maxMembers: 3000,
        structure: 'single',
        createdBy: 'p',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      },
      { tenantId: other, personId: 'p', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  const claim = data(
    await run('iam.configure_sso', { tenantId: other, kind: 'microsoft', name: 'Entra', domains: ['school.example.org'] }, 'p'),
  );
  dns.records.set(g.domains[0].record.name, [g.domains[0].record.value, claim.domains[0].record.value]);
  ok(
    why(await run('iam.test_sso', { tenantId: other, connectionId: claim.id }, 'p')) === 'domain_taken',
    'a domain proved by one school is no other’s, even with its record',
  );
  ok(
    data(await run('iam.find_sso', { email: 'lena@school.example.org' }, 'anonymous')).provider === 'google',
    'it still signs in with the first',
  );
  ok(
    why(
      await run('iam.configure_sso', { tenantId, connectionId: g.id, revision: t2.connection.revision, kind: 'saml', name: 'x' }, 'o'),
    ) === 'kind_changed',
    'a connection keeps its kind',
  );
  ok(
    code(await run('iam.configure_sso', { tenantId, connectionId: g.id, revision: 1, kind: 'google', name: 'x' }, 'o')) ===
      'state.stale_revision',
    'a stale revision is refused',
  );
  ok(why(await run('iam.configure_sso', { tenantId, kind: 'saml', name: 'ADFS' }, 'o')) === 'metadata_missing', 'SAML needs its metadata');
  const saml = data(
    await run(
      'iam.configure_sso',
      { tenantId, kind: 'saml', name: 'ADFS', saml: { metadataUrl: 'https://idp.example.org/metadata' } },
      'o',
    ),
  );
  ok(saml && saml.kind === 'saml', 'a SAML connection by its metadata address');
  const oidc = data(
    await run(
      'iam.configure_sso',
      {
        tenantId,
        kind: 'oidc',
        name: 'Keycloak',
        oidc: { issuer: 'https://id.example.org/realms/s', clientId: 'noema', clientSecret: 'oidc-secret' },
      },
      'o',
    ),
  );
  ok(oidc && oidc.oidc.secretKept && !JSON.stringify(oidc).includes('oidc-secret'), 'an OIDC client secret is kept sealed');
  // S1-04: the secret goes only where it went
  const oidcSame = data(
    await run('iam.configure_sso', { tenantId, connectionId: oidc.id, revision: oidc.revision, kind: 'oidc', name: 'Keycloak 2' }, 'o'),
  );
  ok(oidcSame && oidcSame.oidc.secretKept, 'S1-04: a change that keeps the issuer keeps the client secret');
  const oidcMoved = data(
    await run(
      'iam.configure_sso',
      {
        tenantId,
        connectionId: oidc.id,
        revision: oidcSame.revision,
        kind: 'oidc',
        name: 'Keycloak 2',
        oidc: { issuer: 'https://evil.example.net/realms/s', clientId: 'noema' },
      },
      'o',
    ),
  );
  ok(oidcMoved && oidcMoved.oidc.secretKept === false, 'S1-04: a new issuer does not get the old client secret: it is dropped');
  const st = data(await run('iam.get_sso_status', { tenantId }, 'o'));
  ok(
    st && st.connections.length === 3 && st.providersOn.includes('google'),
    'the status lists the connections and the providers switched on',
  );

  /* 7 · SCIM 2.0 */
  const sc = data(
    await run(
      'iam.configure_sso',
      { tenantId, connectionId: g.id, revision: t2.connection.revision, kind: 'google', name: 'Google', scim: 'issue' },
      'o',
    ),
  );
  const token = sc?.scim?.token;
  ok(typeof token === 'string' && token.startsWith('nscim_'), 'a SCIM token is shown once');
  ok(!JSON.stringify(data(await run('iam.get_sso_status', { tenantId }, 'o'))).includes(token), 'and never again');
  const req = (method, p, body, bearer = token) =>
    scim(
      new Request(`https://api.example.test/scim/v2${p}`, {
        method,
        headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/scim+json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
  ok((await req('GET', '/Users', null, 'nscim_wrong')).status === 401, 'a wrong token: 401');
  ok((await req('GET', '/ServiceProviderConfig')).status === 200, 'the service provider’s configuration');
  const u1 = await req('POST', '/Users', {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
    userName: 'zoe@school.example.org',
    externalId: 'z-1',
    name: { givenName: 'Zoe', familyName: 'Mavro' },
    emails: [{ value: 'zoe@school.example.org', primary: true }],
    active: true,
  });
  ok(u1.status === 201, `a user is provisioned (${u1.status})`);
  const zoe = acct('zoe@school.example.org');
  ok(
    zoe && (await active(tenantId)).some(m => m.personId === zoe && m.roles.includes('learner')),
    'with an account and a membership of the connection’s role',
  );
  const list = await (await req('GET', '/Users?filter=' + encodeURIComponent('userName eq "zoe@school.example.org"'))).json();
  ok(list.totalResults === 1 && list.Resources[0].id === 'z-1', 'found by a filter');
  ok(
    (
      await req('POST', '/Users', {
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
        userName: 'zoe@school.example.org',
        externalId: 'z-1',
      })
    ).status === 409,
    'twice: 409',
  );
  const grp = await req('POST', '/Groups', {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'],
    displayName: '6D',
    members: [{ value: 'z-1' }],
  });
  ok(grp.status === 201, `a group becomes a class (${grp.status})`);
  ok(
    (await store.transact('o', tx => tx.classroom.spaces(tenantId))).some(s => s.title === '6D'),
    'the class is there',
  );
  const off = await req('PATCH', '/Users/z-1', {
    schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
    Operations: [{ op: 'replace', path: 'active', value: false }],
  });
  ok(off.status === 200 && !(await active(tenantId)).some(m => m.personId === zoe), 'active false ends the membership');
  ok((await req('DELETE', '/Groups/nothere')).status === 404, 'an unknown group: 404');
  {
    // S1-05: requests that arrive together go one after the other, each on the map the last one left: none undoes another
    const user = id => ({
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
      userName: `${id}@school.example.org`,
      externalId: id,
      name: { givenName: id, familyName: 'Par' },
      emails: [{ value: `${id}@school.example.org`, primary: true }],
      active: true,
    });
    const together = await Promise.all(['p-1', 'p-2', 'p-3'].map(id => req('POST', '/Users', user(id))));
    const scimSource = (await store.transact('o', tx => tx.roster.sources(tenantId))).find(x => x.kind === 'scim');
    const mapNow = await store.transact('o', tx => tx.roster.map(tenantId, scimSource.id));
    ok(
      together.every(r => r.status === 201) &&
        ['p-1', 'p-2', 'p-3'].every(id => mapNow.some(e => e.kind === 'person' && e.externalId === id && e.state === 'active')),
      `S1-05: three users pushed together are all kept (${together.map(r => r.status).join()})`,
    );
    // S1-09: a SCIM change is applied at once and keeps no copy of the roster; one that changes nothing leaves no run
    const runs = await store.transact('o', tx => tx.roster.runs(tenantId, scimSource.id, 50));
    ok(
      runs.length > 0 && runs.every(r => r.trigger === 'scim' && r.status === 'applied' && r.roster === null),
      'S1-09: every SCIM run is applied at once and keeps no roster',
    );
    const before = runs.length;
    ok(
      (await req('PUT', '/Users/p-1', user('p-1'))).status === 200 &&
        (await store.transact('o', tx => tx.roster.runs(tenantId, scimSource.id, 50))).length === before,
      'S1-09: a request that changes nothing leaves no run',
    );
    const touched = runs.find(r => r.counts.add === 1);
    ok(
      touched && (await store.transact('o', tx => tx.roster.changes(tenantId, touched.id, 0, 100))).length === 1,
      'S1-09: a run plans the one record changed',
    );
    // S1-06: a user the school took out is held: 403 to the identity provider until a manager readmits them
    ok(
      code(await run('iam.remove_member', { tenantId, personId: acct('p-2@school.example.org') }, 'o')) === 'ok',
      'S1-06: p-2 removed by hand',
    );
    const again = await req('POST', '/Users', user('p-2'));
    ok(
      again.status === 403 && !(await active(tenantId)).some(m => m.personId === acct('p-2@school.example.org')),
      `S1-06: pushed again: held, 403 (${again.status})`,
    );
    // S1-R2-06: a source connected later, with its own ids, holds them by their address
    const later = data(await run('integ.connect_roster_source', { tenantId, kind: 'csv', name: 'Later CSV' }, 'o'));
    const laterCsv = [
      'id;role;given_name;family_name;email;grade;class_id;class;guardian_of',
      'Z9;learner;Pia;Two;P-2@School.example.org;3;;;',
      'Z8;learner;Ola;New;ola@school.example.org;3;;;',
    ].join('\n');
    const lp = data(await run('integ.preview_roster_import', { tenantId, sourceId: later && later.id, csv: laterCsv }, 'o'));
    ok(
      lp && lp.counts.held === 1 && lp.counts.add === 1 && lp.changes.some(c => c.action === 'held' && c.externalId === 'Z9'),
      `S1-R2-06: a source connected later holds them by their address (${JSON.stringify(lp && lp.counts)})`,
    );
    const listed = await (await req('GET', '/Users')).json();
    ok(
      listed.Resources.every(r => r.id !== 'p-2'),
      'S1-06: the user list does not show them',
    );
    await run('integ.readmit_roster_person', { tenantId, sourceId: scimSource.id, externalId: 'p-2' }, 'o');
    ok(
      (await req('POST', '/Users', user('p-2'))).status === 201 &&
        (await active(tenantId)).some(m => m.personId === acct('p-2@school.example.org')),
      'S1-06: readmitted, the next push adds them',
    );
    // S1-10: a body past SCIM_MAX_BODY is refused before it is parsed
    const big = await req('POST', '/Users', { ...user('p-big'), padding: 'x'.repeat(SCIM_MAX_BODY) });
    ok(big.status === 413 && scimBudget.inFlight() === 0, `S1-10: a body past 1 MiB: 413, nothing held (${big.status})`);
    // S1-05: a change that met another one's is answered 503 with Retry-After (an identity provider retries it), not 400
    const raced = scimEndpoint({
      ...deps,
      service: {
        ...rosters,
        applyNow: async () => ({ ok: false, error: new NoemaError('input.constraint', 'x', { params: { rule: 'plan_changed' } }) }),
      },
      readBody: r => readBody(r, SCIM_MAX_BODY, scimBudget, 'scim'),
    });
    const r503 = await raced(
      new Request('https://api.example.test/scim/v2/Users', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(user('p-4')),
      }),
    );
    ok(r503.status === 503 && r503.headers.get('retry-after') === '2', `S1-05: plan_changed: 503 with Retry-After (${r503.status})`);
    const broken = scimEndpoint({
      ...deps,
      service: { ...rosters, applyNow: async () => ({ ok: false, error: new NoemaError('internal.unexpected', 'boom') }) },
      readBody: r => readBody(r, SCIM_MAX_BODY, scimBudget, 'scim'),
      failed: e => scimLog.push(e.code),
    });
    const r500 = await broken(
      new Request('https://api.example.test/scim/v2/Users', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(user('p-5')),
      }),
    );
    ok(r500.status === 500 && scimLog.includes('internal.unexpected'), 'S1-10: an internal error is answered 500 and logged');
    // S1-R2-12: a change plans on the part of the map it names, not on the whole roster
    const seen = [];
    const sliced = scimEndpoint({
      ...deps,
      service: {
        ...rosters,
        applyNow: (c, t, s, make, ev, want) =>
          rosters.applyNow(
            c,
            t,
            s,
            m => {
              seen.push(m.map(e => `${e.kind}:${e.externalId}`));
              return make(m);
            },
            ev,
            want,
          ),
      },
      readBody: r => readBody(r, SCIM_MAX_BODY, scimBudget, 'scim'),
    });
    const sreq = (method, p, body) =>
      sliced(
        new Request(`https://api.example.test/scim/v2${p}`, {
          method,
          headers: { authorization: `Bearer ${token}` },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      );
    const whole = (await store.transact('o', tx => tx.roster.map(tenantId, scimSource.id))).length;
    const renamed = await sreq('PUT', '/Users/p-3', { ...user('p-3'), name: { givenName: 'Pia', familyName: 'Three' } });
    ok(
      renamed.status === 200 &&
        (await renamed.json()).name.familyName === 'Three' &&
        seen.length === 2 &&
        seen.every(m => m.length === 1 && m[0] === 'person:p-3'),
      `S1-R2-12: a user's change plans on that user alone (${JSON.stringify(seen)}; the map holds ${whole})`,
    );
    ok(
      (await sreq('POST', '/Users', { ...user('p-6'), emails: [{ value: 'p-1@school.example.org', primary: true }] })).status === 409,
      'S1-R2-12: an address another user has is still found: 409',
    );
    seen.length = 0;
    const g7 = await sreq('POST', '/Groups', {
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'],
      externalId: 'g-7',
      displayName: '7A',
      members: [{ value: 'p-1' }, { value: 'p-3' }],
    });
    ok(g7.status === 201 && (await g7.json()).members.length === 2, `S1-R2-12: a group with its members (${g7.status})`);
    seen.length = 0;
    const g7b = await sreq('PATCH', '/Groups/g-7', {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [{ op: 'add', path: 'members', value: [{ value: 'p-2' }] }],
    });
    const g7j = await g7b.json();
    ok(
      g7b.status === 200 &&
        g7j.members
          .map(m => m.value)
          .sort()
          .join() === 'p-1,p-2,p-3',
      `S1-R2-12: a member added by PATCH joins those the group had (${JSON.stringify(g7j.members)})`,
    );
    ok(
      seen.every(m => !m.includes('person:z-1') && m.includes('class:g-7') && m.includes('person:p-2')),
      `S1-R2-12: the group's change reads its class, its members and the one it names (${JSON.stringify(seen)})`,
    );
    seen.length = 0;
    ok(
      (await sreq('DELETE', '/Users/p-3')).status === 204 &&
        (await store.transact('o', tx => tx.roster.map(tenantId, scimSource.id))).some(
          e => e.kind === 'enrolment' && e.externalId === 'g-7|p-3' && e.state === 'removed',
        ) &&
        (await store.transact('o', tx => tx.roster.map(tenantId, scimSource.id))).some(
          e => e.kind === 'enrolment' && e.externalId === 'g-7|p-1' && e.state === 'active',
        ),
      'S1-R2-12: a user deleted: their enrolments end, the class’s others stay',
    );
    ok(
      (await (await sreq('GET', '/Groups/g-7')).json()).members
        .map(m => m.value)
        .sort()
        .join() === 'p-1,p-2',
      'S1-R2-12: one group read by its part of the map',
    );
  }

  /* 8 · children's cards */
  const t = await run('iam.issue_child_credentials', { tenantId, classId: cgr.id }, 't');
  ok(['auth.forbidden', 'state.not_found'].includes(code(t)), 'a teacher of another class gives no cards (as if it were not there)');
  const cardsR = await run('iam.issue_child_credentials', { tenantId, classId: c2b.id }, eleni);
  const cards = data(cardsR);
  ok(
    cards && cards.issued.length === 2 && cards.code && cards.signInPath.includes(cards.code),
    `the class’s teacher gives its learners their cards (${cards?.issued.length})`,
  );
  const lc = cards.issued.find(c => c.personId === lena);
  ok(
    lc && lc.cardName === 'Lena K.' && lc.pictures.length === 4 && lc.pictures.every(p => PICTURES.includes(p)),
    'a first name and an initial, four pictures of sixteen',
  );
  const again = await run('iam.issue_child_credentials', { tenantId, classId: c2b.id }, eleni);
  ok(code(again) === 'ok' && data(again).issued.length === 0 && data(again).kept === 2, 'learners who have a card keep it');
  ok(
    why(await run('iam.issue_child_credentials', { tenantId, classId: c2b.id, personIds: [anna] }, eleni)) === 'not_in_class',
    'cards only for the class’s learners',
  );
  const printed = data(await run('iam.print_login_cards', { tenantId, classId: c2b.id }, eleni));
  ok(printed && printed.cards.length === 2 && printed.cards.every(c => c.qrPath), 'the cards to print, each with its QR address');
  const page = data(await run('iam.child_sign_in_page', { code: cards.code }, 'anonymous'));
  ok(
    page && page.classTitle === '2B maths' && page.cards.length === 2 && !JSON.stringify(page).includes(lena),
    'the class’s page shows names on cards, never ids',
  );
  const ref = page.cards.find(c => c.cardName === 'Lena K.').card;
  const wrong = PICTURES.filter(p => !lc.pictures.includes(p)).slice(0, 4);
  // each client's tries are counted on their own too (S1-19): one address stops short of the card's lock
  const kid = (input, client = '10.0.0.1') => run('iam.child_sign_in', { code: cards.code, ...input }, 'anonymous', client);
  for (let i = 0; i < 3; i++) await kid({ card: ref, pictures: wrong }, '203.0.113.9');
  const fourth = await kid({ card: ref, pictures: wrong }, '203.0.113.9');
  ok(why(fourth) === 'wrong_code' && fourth.error.params.lockedUntil, 'S1-19: one address’s fourth wrong code makes that address wait');
  ok(why(await kid({ card: ref, pictures: lc.pictures }, '203.0.113.9')) === 'locked', 'S1-19: … even with the right code');
  ok(
    !data(await run('iam.child_sign_in_page', { code: cards.code }, 'anonymous')).cards.find(c => c.card === ref).locked,
    'S1-19: … while the card itself is not locked',
  );
  const fifth = await kid({ card: ref, pictures: wrong });
  ok(why(fifth) === 'wrong_code' && !fifth.error.params.lockedUntil, 'S1-R2-03: a second address’s wrong code does not lock the card');
  const third = await kid({ card: ref, pictures: wrong }, '198.51.100.3');
  ok(
    why(third) === 'wrong_code' && third.error.params.lockedUntil,
    'S1-R2-03: a third different address’s wrong code locks the card for everyone',
  );
  ok(why(await kid({ card: ref, pictures: lc.pictures })) === 'locked', 'locked: even the right code waits');
  const heldFor = async who =>
    (await store.transact(who, tx => tx.notify.mine(null, 100, false))).filter(n => n.kind === 'sso.sign_in_held');
  ok(
    (await heldFor(eleni)).some(n => n.params.event === 'card_locked' && n.params.personId === lena),
    'S1-R2-03: the class’s teacher is told the card locked',
  );
  const unlocked = data(await run('iam.reset_child_credential', { tenantId, classId: c2b.id, personId: lena, what: 'unlock' }, eleni));
  ok(
    unlocked && unlocked.version === 1 && !unlocked.locked,
    'S1-19: the teacher unlocks the card in one action, its codes kept (ChildCredentialReset)',
  );
  ok(
    why(await run('iam.reset_child_credential', { tenantId, classId: c2b.id, personId: lena, what: 'unlock' }, 't')) !== 'ok',
    'S1-19: a teacher of another class unlocks nothing',
  );
  const inn = await kid({ card: ref, pictures: lc.pictures }, '203.0.113.9');
  ok(
    code(inn) === 'ok' && data(inn).accessToken && auth.sessions.at(-1).personId === lena,
    'unlocked, the right code signs Lena in, from either address (ChildSignedIn)',
  );
  const qr = new URL(lc.qrPath, 'https://x.test').hash.split('t=')[1];
  ok(code(await kid({ qr })) === 'ok', 'her QR card signs her in');
  const reset = data(await run('iam.reset_child_credential', { tenantId, classId: c2b.id, personId: lena, what: 'qr' }, eleni));
  ok(reset && reset.version === 2, 'a lost card is rotated (ChildCredentialReset)');
  ok(why(await kid({ qr })) !== 'ok', 'the old QR card no longer signs in');
  const ref2 = data(await run('iam.child_sign_in_page', { code: cards.code }, 'anonymous')).cards.find(c => c.cardName === 'Lena K.').card;
  ok(ref2 !== ref && code(await kid({ card: ref2, pictures: lc.pictures })) === 'ok', 'the pictures kept still sign in on the new card');
  const nikos = acct('nikos@school.example.org');
  const flood = async client => {
    for (let i = 0; i < 40; i++) {
      const r = await kid(i % 2 ? { qr: 'A'.repeat(22) } : { card: 'f'.repeat(16), pictures: wrong }, client);
      if (why(r) === 'paused') return r;
    }
    return null;
  };
  now += 11 * 60_000; // a fresh window for the page
  ok(
    (await flood('198.51.100.7')) && !data(await run('iam.child_sign_in_page', { code: cards.code }, 'anonymous')).pausedUntil,
    'S1-19: one address’s many wrong tries make that address wait, not the class',
  );
  ok(code(await kid({ card: ref2, pictures: lc.pictures })) === 'ok', 'S1-19: … the others still sign in');
  for (const c of ['198.51.100.8', '198.51.100.11']) await kid({ qr: 'A'.repeat(22) }, c);
  ok(
    !data(await run('iam.child_sign_in_page', { code: cards.code }, 'anonymous')).pausedUntil,
    'S1-R2-03: past thirty tries, a few addresses do not pause the page',
  );
  for (const c of ['198.51.100.12', '198.51.100.13']) await kid({ qr: 'A'.repeat(22) }, c);
  ok(
    data(await run('iam.child_sign_in_page', { code: cards.code }, 'anonymous')).pausedUntil,
    'many addresses’ wrong tries pause the class’s page',
  );
  ok(
    (await heldFor(eleni)).some(n => n.params.event === 'page_paused'),
    'S1-R2-03: … and the teacher is told',
  );
  ok(why(await kid({ card: ref2, pictures: lc.pictures })) === 'paused', 'paused: even the right code waits');
  now += 11 * 60_000;
  ok(code(await kid({ card: ref2, pictures: lc.pictures })) === 'ok', 'ten minutes later the page is open again');
  await flood('198.51.100.9');
  for (const c of ['198.51.100.10', '198.51.100.14', '198.51.100.15', '198.51.100.16']) await kid({ qr: 'A'.repeat(22) }, c);
  ok(why(await kid({ card: ref2, pictures: lc.pictures })) === 'paused', 'S1-19: paused again');
  ok(
    code(await run('iam.reset_child_credential', { tenantId, classId: c2b.id, personId: lena, what: 'unlock' }, eleni)) === 'ok',
    'S1-19: the teacher resumes the page',
  );
  ok(code(await kid({ card: ref2, pictures: lc.pictures })) === 'ok', 'S1-19: … and the children sign in at once');
  ok(nikos, 'Nikos has an account');

  /* 9 · the switch `sso` */
  ok(
    code(await run('org.set_feature', { tenantId, feature: 'sso', enabled: false }, 'o')) === 'ok',
    'the owner switches sign-in and rosters off',
  );
  ok(why(await run('integ.get_sync_status', { tenantId }, 'o')) === 'switched_off', 'off: no sync status');
  ok(why(await run('iam.issue_child_credentials', { tenantId, classId: c2b.id }, eleni)) === 'switched_off', 'off: no cards');
  ok(!data(await run('iam.find_sso', { email: 'lena@school.example.org' }, 'anonymous')).found, 'off: the domain signs nobody in');
  ok(code(await run('iam.child_sign_in_page', { code: cards.code }, 'anonymous')) === 'state.not_found', 'off: no class page');
  ok((await req('GET', '/Users')).status === 401, 'off: no SCIM');
  await run('org.set_feature', { tenantId, feature: 'sso', enabled: true }, 'o');
  ok(data(await run('iam.find_sso', { email: 'lena@school.example.org' }, 'anonymous')).found, 'on again: as it was');

  /* every command emits its event, of the type the catalogue names */
  const ops = [
    'integ.connect_roster_source',
    'integ.preview_roster_import',
    'integ.apply_roster_import',
    'integ.sync_roster',
    'integ.sync_oneroster',
    'iam.configure_sso',
    'iam.test_sso',
    'iam.issue_child_credentials',
    'iam.reset_child_credential',
    'iam.child_sign_in',
  ];
  ok(
    ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '),
  );
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(
    named.length >= ops.length && named.every(x => types.has(x)),
    'each of their events in the catalogue was emitted: ' + named.filter(x => !types.has(x)).join(', '),
  );
  const leaky = (await all()).filter(
    e => /Sso|Roster|Child|OneRoster/.test(e.type) && /lena@|Kara|Lena|sis-secret|oidc-secret|nscim_/.test(JSON.stringify(e.data)),
  );
  ok(!leaky.length, 'the events carry ids and counts, not names, addresses or secrets: ' + leaky.map(e => e.type).join(', '));
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  const audited = [
    'integ.connect_roster_source',
    'integ.apply_roster_import',
    'iam.configure_sso',
    'iam.test_sso',
    'iam.issue_child_credentials',
    'iam.print_login_cards',
    'iam.reset_child_credential',
  ];
  ok(
    audited.every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change, and every print of cards, is audited: ' +
      audited.filter(op => !audit.some(r => r.action === op && r.outcome === 'ok')).join(', '),
  );
  // every rule has its words
  for (const loc of LOCS) {
    const cat = arb('inst-sso', loc);
    const absent = [...SSO_RULES, ...ROSTER_RULES].filter(r => typeof cat[`inst.sso.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of sign-in and rosters has its message (${absent.join(', ')})`);
    const pics = PICTURES.filter(p => typeof cat[`inst.sso.picture.${p}`] !== 'string');
    ok(!pics.length, `${loc}: every picture has its name (${pics.join(', ')})`);
  }

  console.log(`roster_import: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
