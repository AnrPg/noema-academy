#!/usr/bin/env node
// Gate of plan S1-HIER (docs/adr/075, 076): a school's structure over the operation bus, in memory. The unit tree
// (school → sections → departments → classes, a class unit standing for a phase-2 class); roles given in a unit hold there
// and below, never above or beside, and iam.explain_access says why in plain words (en, el, ru, de, fr); nobody gives more
// than they may do there themselves. The academic calendar in the tenant's time zone: terms, holidays, exam periods, which
// may overlap, each with a colour (a random one of the palette when none is picked); "is this a school day, an exam
// period?". Branding: an accent must carry white text at WCAG AA (a refusal suggests a darker one), it never replaces a
// person's own theme; a domain of the tenant's own is verified by a DNS record. Rooms: no double booking. A class's
// co-teachers and assistants. The tenant's switch `school`. Every command emits its event and is audited.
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
  const { handleSchoolOperations, calendarDay } = await src('features/org/application/school.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryFiles } = await src('adapters/storage/memory-files.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy, memoryGarbage } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { PERIOD_PALETTE, SCHOOL_RULES } = await src('contracts/school.ts');
  const { accentPasses } = await src('features/org/domain/branding.ts');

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
  const files = memoryFiles();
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
  handleSchoolOperations(bus, { ...deps, random, dns, files });

  const who = (id, kind = 'teacher') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const all = async () => (await outbox.pending(10000)).map(r => r.event);
  // every command emits its event (or changes nothing)
  const commands = new Set(defaultRegistry().list().filter(d => d.kind === 'command').map(d => d.name));
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await call(op, input, asker);
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const arb = (comp, loc) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', comp, loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  const LOCS = ['en', 'el', 'ru', 'de', 'fr'];

  /* a school: the platform makes it for its owner o; h, t and u teach, s works in the office; l learns in 2B, m in Greek A */
  // (the platform makes a school for its owner; here straight in the store, as the platform's service would)
  const tenantId = 'tn_lyceum1';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      { id: tenantId, kind: 'school', name: 'Lyceum', country: 'GR', status: 'active', enabled: true, maxMembers: 3000, structure: 'units', createdBy: 'o', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  for (const [p, role] of [
    ['h', 'teacher'],
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['s', 'staff'],
  ])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2b = (await call('class.create_space', { tenantId, title: '2B maths' }, 't')).value.data.id;
  const cgr = (await call('class.create_space', { tenantId, title: 'Greek A' }, 'u')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: c2b }, 't')).value.data;
  const invG = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: cgr }, 'u')).value.data;
  ok(code(await call('enrol.accept_invitation', { code: inv.code }, 'l')) === 'ok' && code(await call('enrol.accept_invitation', { code: invG.code }, 'm')) === 'ok', 'l joins 2B, m joins Greek A');

  /* 1 · the tree */
  ok(why(await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum' }, 't')) === 'auth.forbidden', 'a teacher makes no root');
  ok(why(await run('org.create_unit', { tenantId, kind: 'section', name: 'Upper' }, 'o')) === 'no_root', 'the school itself comes first');
  const root = await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum of Athens' }, 'o');
  ok(code(root) === 'ok' && root.value.data.depth === 0, 'the owner makes the school itself (OrgUnitCreated)');
  const rootId = root.value.data.id;
  ok(why(await run('org.create_unit', { tenantId, kind: 'school', name: 'Second' }, 'o')) === 'root_exists', 'one school at the top');
  const mk = async (parentId, kind, name, extra = {}) => (await run('org.create_unit', { tenantId, parentId, kind, name, ...extra }, 'o')).value.data;
  const upper = await mk(rootId, 'section', 'Upper school');
  const maths = await mk(upper.id, 'department', 'Mathematics');
  const lang = await mk(upper.id, 'department', 'Languages');
  const u2b = await mk(maths.id, 'class', '2B', { classId: c2b });
  const ugr = await mk(lang.id, 'class', 'Greek A', { classId: cgr });
  ok(u2b.classId === c2b && u2b.depth === 3, 'a class unit stands for the class 2B, three levels down');
  ok(why(await run('org.create_unit', { tenantId, parentId: maths.id, kind: 'class', name: '2B again', classId: c2b }, 'o')) === 'class_linked', 'a class has one place in the tree');
  ok(why(await run('org.create_unit', { tenantId, parentId: u2b.id, kind: 'other', name: 'Under' }, 'o')) === 'parent_class', 'nothing goes under a class');
  const tree = (await run('org.get_tree', { tenantId }, 'l')).value.data;
  ok(tree.rootId === rootId && tree.units.map(x => `${x.name}:${x.depth}`).join() === 'Lyceum of Athens:0,Upper school:1,Languages:2,Greek A:3,Mathematics:2,2B:3', 'any member reads the tree, parents first, siblings by name');
  ok(code(await run('org.get_tree', { tenantId }, 'zz')) === 'state.not_found', 'an outsider finds no tenant');
  const unit2b = (await run('org.get_unit', { tenantId, unitId: u2b.id }, 't')).value.data;
  ok(unit2b.path.map(p => p.name).join(' › ') === 'Lyceum of Athens › Upper school › Mathematics › 2B', 'a unit comes with its path from the root (the breadcrumb)');

  /* 2 · roles per unit: down, never up or beside */
  const head = await run('iam.define_role', { tenantId, name: 'Head of department', actions: ['unit.manage', 'role.assign', 'calendar.manage', 'learner.view'] }, 'o');
  ok(code(head) === 'ok' && head.value.data.id.startsWith('rl_'), 'the owner defines a role of the school (RoleDefined)');
  ok(why(await run('iam.define_role', { tenantId, name: 'head of DEPARTMENT', actions: ['learner.view'] }, 'o')) === 'role_name_taken', 'a name is used once');
  ok(why(await run('iam.define_role', { tenantId, name: 'Mine', actions: ['learner.view'] }, 'h')) === 'auth.forbidden', 'a teacher defines no role');
  const headId = head.value.data.id;
  const given = await run('iam.assign_role', { tenantId, unitId: maths.id, personId: 'h', role: headId }, 'o');
  ok(code(given) === 'ok' && given.value.data.roleName === 'Head of department', 'h heads Mathematics (RoleAssigned)');
  ok(given.value && (await run('iam.assign_role', { tenantId, unitId: maths.id, personId: 'h', role: headId }, 'o')).value?.receipt.events.length === 0, 'given again: nothing changes');
  ok(code(await run('org.create_unit', { tenantId, parentId: maths.id, kind: 'other', name: 'Algebra' }, 'h')) === 'ok', 'h makes a unit inside Mathematics');
  ok(code(await run('org.create_unit', { tenantId, parentId: upper.id, kind: 'department', name: 'History' }, 'h')) === 'auth.forbidden', 'not above it (Upper school)');
  ok(code(await run('org.create_unit', { tenantId, parentId: lang.id, kind: 'other', name: 'Latin' }, 'h')) === 'auth.forbidden', 'not beside it (Languages)');
  // explain access, in plain words
  const explain = async (unitId, action = 'unit.manage', extra = {}) => (await run('iam.explain_access', { tenantId, action, unitId, ...extra }, 'h')).value.data;
  const in2b = await explain(u2b.id);
  const r2b = in2b.reasons.find(r => r.code === 'unit_role');
  ok(in2b.allow && r2b?.fromUnitName === 'Mathematics' && r2b.unitRoleName === 'Head of department' && r2b.depth === 1, 'in 2B: allowed, by the role given in Mathematics one level up');
  ok(in2b.unit.path.map(p => p.name).join(' › ') === 'Lyceum of Athens › Upper school › Mathematics › 2B', '… with the unit’s path');
  const inLang = await explain(lang.id);
  const rLang = inLang.reasons.find(r => r.code === 'role_elsewhere');
  ok(!inLang.allow && rLang?.fromUnitName === 'Mathematics', 'in Languages: refused, the role given in Mathematics does not reach beside');
  const inUpper = await explain(upper.id);
  ok(!inUpper.allow && inUpper.reasons.some(r => r.code === 'role_elsewhere'), 'in Upper school: refused, it does not reach up');
  for (const loc of LOCS) {
    const cat = arb('inst-admin', loc);
    const say = r => new IMF(cat[`inst.admin.why.code.${r.code}`], loc).format({ role: r.unitRoleName, unit: r.fromUnitName, depth: r.depth ?? 0 });
    const yes = say(r2b);
    const no = say(rLang);
    ok(yes.includes('Head of department') && yes.includes('Mathematics') && no.includes('Mathematics') && yes !== no, `${loc}: “${yes}” / “${no}”`);
  }
  // learners: h sees 2B's learner l, not Greek A's m
  const seesL = await explain(maths.id, 'learner.view', { personId: 'l', purpose: 'teaching' });
  const seesM = await explain(maths.id, 'learner.view', { personId: 'm', purpose: 'teaching' });
  ok(seesL.allow && !seesM.allow && seesM.reasons.some(r => r.code === 'not_in_unit'), 'h sees a learner of a class below Mathematics, not one elsewhere (not_in_unit)');
  // no escalation
  ok(why(await run('iam.assign_role', { tenantId, unitId: u2b.id, personId: 't', role: 'teacher' }, 'h')) === 'role_actions', 'h gives no role allowing more than h may do there (teacher: reserve, assess)');
  const viewer = (await run('iam.define_role', { tenantId, name: 'Viewer', actions: ['learner.view'] }, 'o')).value.data.id;
  const tView = await run('iam.assign_role', { tenantId, unitId: u2b.id, personId: 't', role: viewer }, 'h');
  ok(code(tView) === 'ok', 'h gives a narrower role in 2B, below Mathematics');
  ok(code(await run('iam.assign_role', { tenantId, unitId: ugr.id, personId: 't', role: viewer }, 'h')) === 'auth.forbidden', '… not in Greek A, beside it');
  ok(why(await run('iam.assign_role', { tenantId, unitId: u2b.id, personId: 'zz', role: viewer }, 'o')) === 'role_not_member', 'a role goes to a member only');
  ok(why(await run('iam.assign_role', { tenantId, unitId: u2b.id, personId: 't', role: 'rl_nothing1' }, 'o')) === 'role_unknown', 'a known role only');
  const roles = (await run('iam.list_roles', { tenantId }, 't')).value.data.unitRoles;
  ok(['admin', 'teacher', 'staff', 'Head of department', 'Viewer'].every(r => roles.some(x => x.name === r)), 'the roles of a unit: built-in and the school’s own');
  // a move keeps the roles flowing down
  const mv = await run('org.move_unit', { tenantId, unitId: ugr.id, parentId: maths.id, revision: ugr.revision }, 'o');
  ok(code(mv) === 'ok' && (await explain(ugr.id)).allow, 'Greek A moves under Mathematics: h’s role reaches it now (OrgUnitMoved)');
  ok(why(await run('org.move_unit', { tenantId, unitId: maths.id, parentId: ugr.id, revision: maths.revision }, 'o')) === 'parent_class', 'never under a class');
  ok(code(await run('org.move_unit', { tenantId, unitId: ugr.id, parentId: lang.id, revision: ugr.revision }, 'o')) === 'state.stale_revision', 'a move names the revision it saw');
  await run('org.move_unit', { tenantId, unitId: ugr.id, parentId: lang.id, revision: mv.value.data.revision }, 'o');
  ok(why(await run('org.archive_unit', { tenantId, unitId: lang.id, revision: lang.revision }, 'o')) === 'has_active_children', 'a unit with units below stays');
  const empty = await mk(lang.id, 'other', 'Old club');
  ok(code(await run('org.archive_unit', { tenantId, unitId: empty.id, revision: 1 }, 'o')) === 'ok', 'an empty one is archived (OrgUnitArchived)');
  const ended = await run('iam.revoke_role', { tenantId, unitRoleId: given.value.data.id }, 'o');
  ok(code(ended) === 'ok' && ended.value.data.revokedAt, 'h no longer heads Mathematics (RoleRevoked)');
  ok(code(await run('org.create_unit', { tenantId, parentId: maths.id, kind: 'other', name: 'Geometry' }, 'h')) === 'auth.forbidden', '… and makes nothing there now');
  await run('iam.assign_role', { tenantId, unitId: maths.id, personId: 'h', role: headId }, 'o');

  /* 3 · the calendar */
  const cal = await run(
    'org.define_calendar',
    {
      tenantId,
      unitId: rootId,
      revision: 0,
      periods: [
        { kind: 'term', name: 'Spring term', startsOn: '2027-01-11', endsOn: '2027-06-15' },
        { kind: 'holiday', name: 'Easter', startsOn: '2027-04-26', endsOn: '2027-05-07' },
        { kind: 'exam_period', name: 'June exams', startsOn: '2027-06-01', endsOn: '2027-06-25' },
        { kind: 'event', name: 'Open day', startsOn: '2027-03-25', endsOn: '2027-03-25', colour: '#AA3377' },
      ],
    },
    'o',
  );
  ok(code(cal) === 'ok' && cal.value.data.revision === 1 && cal.value.data.timeZone === 'Europe/Athens', 'the owner sets the school’s calendar, in its time zone (CalendarDefined)');
  const periods = cal.value.data.periods;
  const colours = periods.map(p => p.colour);
  ok(periods.filter(p => p.name !== 'Open day').every(p => PERIOD_PALETTE.includes(p.colour)) && new Set(colours).size === colours.length && colours.includes('#aa3377'), 'a period with no colour gets one of the palette nobody uses yet; a picked one is kept');
  const term = periods.find(p => p.kind === 'term');
  ok(term.status === 'planned', 'a term starts planned');
  const days = (await run('org.get_calendar', { tenantId, unitId: u2b.id, from: '2027-04-23', to: '2027-04-27' }, 'l')).value.data.days;
  ok(days[0].schoolDay && !days[1].schoolDay && !days[2].schoolDay && !days[3].schoolDay && days[3].holiday, 'Friday is a school day; the weekend and Easter Monday are not');
  const june = (await run('org.get_calendar', { tenantId, unitId: u2b.id, from: '2027-06-14', to: '2027-06-16' }, 'l')).value.data.days;
  ok(june[0].schoolDay && june[0].examPeriod && june[0].periods.length === 2 && !june[2].inTerm && june[2].examPeriod, 'exams overlap the term’s end: both hold, and the exams go on after it');
  ok((await store.transact('t', tx => calendarDay(tx, tenantId, u2b.id, '2027-06-02'))).examPeriod === true, 'other features ask: is this day in an exam period?');
  const mathsCal = await run('org.define_calendar', { tenantId, unitId: maths.id, revision: 0, periods: [{ kind: 'event', name: 'Maths olympiad', startsOn: '2027-06-02', endsOn: '2027-06-02' }] }, 'h');
  ok(code(mathsCal) === 'ok', 'the head of Mathematics keeps its own calendar');
  const inherited = (await run('org.get_calendar', { tenantId, unitId: u2b.id }, 't')).value.data.periods;
  ok(inherited.length === 5 && inherited.filter(p => p.inherited).length === 5, '2B reads the school’s periods and Mathematics’ (all inherited)');
  ok(code(await run('org.define_calendar', { tenantId, unitId: lang.id, revision: 0, periods: [] }, 'h')) === 'auth.forbidden', 'not Languages’ calendar');
  ok(why(await run('org.define_calendar', { tenantId, unitId: rootId, revision: 1, periods: [{ kind: 'term', name: 'x', startsOn: '2027-02-01', endsOn: '2027-01-01' }] }, 'o')) === 'period_dates', 'a period ends after it starts');
  ok(code(await run('org.open_term', { tenantId, periodId: term.id }, 'o')) === 'ok', 'the term opens (TermOpened)');
  const other = await run('org.define_calendar', { tenantId, unitId: rootId, revision: 1, periods: [...periods.map(({ id, kind, name, startsOn, endsOn, colour }) => ({ id, kind, name, startsOn, endsOn, colour })), { kind: 'term', name: 'Autumn term', startsOn: '2027-09-11', endsOn: '2027-12-20' }] }, 'o');
  ok(code(other) === 'ok' && other.value.data.periods.find(p => p.id === term.id)?.status === 'open', 'a period added; the open term keeps its id and state');
  const autumn = other.value.data.periods.find(p => p.name === 'Autumn term');
  ok(why(await run('org.open_term', { tenantId, periodId: autumn.id }, 'o')) === 'term_open_elsewhere', 'one open term at a time');
  ok(why(await run('org.define_calendar', { tenantId, unitId: rootId, revision: 2, periods: [] }, 'o')) === 'term_removed_open', 'an open term is not removed');
  ok(code(await run('org.close_term', { tenantId, periodId: term.id }, 'o')) === 'ok' && code(await run('org.open_term', { tenantId, periodId: autumn.id }, 'o')) === 'ok', 'closed (TermClosed), the next one opens');
  ok(why(await run('org.close_term', { tenantId, periodId: term.id }, 'o')) === 'term_not_open', 'closed once');

  /* 4 · branding and the tenant's own domain */
  const bad = await run('platform.set_branding', { tenantId, revision: 0, accent: '#ffcc00' }, 'o');
  ok(why(bad) === 'contrast' && accentPasses(bad.error.params.suggestion) && bad.error.params.ratio < 4.5, `a yellow accent fails WCAG AA for white text (${bad.error?.params?.ratio}:1); ${bad.error?.params?.suggestion} is suggested and passes`);
  for (const loc of LOCS) {
    const msg = new IMF(arb('inst-school', loc)['inst.school.problem.contrast'], loc).format(bad.error.params);
    ok(msg.includes(bad.error.params.suggestion) && msg.includes('4.5'), `${loc}: “${msg}”`);
  }
  ok(code(await run('platform.set_branding', { tenantId, revision: 0, accent: '#1a4f8b' }, 't')) === 'auth.forbidden', 'a teacher sets no branding');
  const brand = await run('platform.set_branding', { tenantId, revision: 0, accent: '#1A4F8B', logo: 'vault:branding/logo.svg', domain: 'Learn.Lyceum.example.org' }, 'o');
  const b = brand.value?.data;
  ok(code(brand) === 'ok' && b.accent === '#1a4f8b' && b.contrast.withWhiteText >= 4.5 && b.keepsOwnTheme === true, 'logo and accent kept; each person’s own character and theme stay (BrandingChanged)');
  ok(b.domain === 'learn.lyceum.example.org' && b.domainStatus === 'pending' && b.record.name === '_noema-verify.learn.lyceum.example.org' && b.record.value.startsWith('noema-verify='), 'the domain waits for its DNS record, which is named');
  ok(why(await run('platform.verify_domain', { tenantId }, 'o')) === 'domain_unverified', 'no record yet: not verified (ask IT or the Noema Academy team)');
  dns.records.set(b.record.name, ['v=spf1 -all', b.record.value]);
  const verified = await run('platform.verify_domain', { tenantId }, 'o');
  ok(code(verified) === 'ok' && verified.value.data.domainStatus === 'verified', 'the record is there: verified (DomainVerified)');
  ok((await run('platform.get_branding', { tenantId }, 'l')).value.data.accent === '#1a4f8b', 'every member reads the branding');
  // phase-4 review S3-19: a logo uploaded as a picture, beside an https address
  ok(code(await run('platform.upload_logo', { tenantId, mime: 'image/png', size: 40_000 }, 't')) === 'auth.forbidden', 'a teacher uploads no logo');
  ok(code(await run('platform.upload_logo', { tenantId, mime: 'image/gif', size: 40_000 }, 'o')) === 'input.invalid' && code(await run('platform.upload_logo', { tenantId, mime: 'image/png', size: 600_000 }, 'o')) === 'input.invalid', 'a logo is a PNG, JPEG or WebP picture of at most 512 KB');
  const up = await run('platform.upload_logo', { tenantId, mime: 'image/png', size: 40_000 }, 'o');
  const logo = up.value?.data.logo;
  ok(code(up) === 'ok' && logo.startsWith(`vault:branding/${tenantId}/`) && up.value.data.upload.bucket === 'branding' && up.value.data.upload.token, 'the owner gets a signed upload and the logo it will be (LogoUploadStarted)');
  const rev = (await run('platform.get_branding', { tenantId }, 'o')).value.data.revision;
  ok(why(await run('platform.set_branding', { tenantId, revision: rev, logo }, 'o')) === 'logo', 'a logo that has not arrived is refused');
  ok(why(await run('platform.set_branding', { tenantId, revision: rev, logo: `vault:branding/${tenantId}/../x.png` }, 'o')) === 'logo', 'a path out of the tenant’s own logos is refused');
  ok(files.put(up.value.data.upload.token, 40_000, 'image/png', now), 'the device sends the picture with its token');
  ok(code(await run('platform.set_branding', { tenantId, revision: rev, logo }, 'o')) === 'ok', 'then the logo is saved');
  const seen = (await run('platform.get_branding', { tenantId }, 'l')).value.data;
  ok(seen.logo === logo && seen.logoUrl?.startsWith(`memory://branding/${tenantId}/`), 'every member reads it with a link to show it');
  // S1-R2-10: a logo replaced goes to the worker; the one shown never; uploads waiting are counted and capped
  const up2 = await run('platform.upload_logo', { tenantId, mime: 'image/webp', size: 30_000 }, 'o');
  files.put(up2.value.data.upload.token, 30_000, 'image/webp', now);
  const rev2 = (await run('platform.get_branding', { tenantId }, 'o')).value.data.revision;
  ok(code(await run('platform.set_branding', { tenantId, revision: rev2, logo: up2.value.data.logo }, 'o')) === 'ok', 'S1-R2-10: a new logo replaces the first');
  const due = await memoryGarbage(store).take(100);
  ok(due.some(g => g.bucket === 'branding' && `vault:branding/${g.path}` === logo) && !due.some(g => `vault:branding/${g.path}` === up2.value.data.logo),
    'S1-R2-10: the replaced logo waits for the worker to remove it; the one shown is never removed');
  await memoryGarbage(store).done(due.map(g => g.id));
  let refusedAt = 0;
  for (let i = 0; i < 25 && !refusedAt; i++) {
    const r = await run('platform.upload_logo', { tenantId, mime: 'image/png', size: 1_000 }, 'o');
    if (code(r) !== 'ok') refusedAt = why(r) === 'too_many_uploads' ? i + 1 : -1;
  }
  ok(refusedAt > 0 && refusedAt <= 20, `S1-R2-10: uploads that wait are capped (refused at the ${refusedAt}th more)`);

  /* 5 · rooms and reservations */
  const roomA = await run('org.add_resource', { tenantId, kind: 'room', name: 'Room 12', capacity: 28, place: { campus: 'Main', building: 'A', floor: '1', plan: 'vault:plans/a1.svg', x: 0.25, y: 0.6 } }, 'o');
  ok(code(roomA) === 'ok' && roomA.value.data.place.plan === 'vault:plans/a1.svg', 'a room with its spot on the floor plan (ResourceAdded)');
  ok(why(await run('org.add_resource', { tenantId, kind: 'room', name: 'Lost', place: { x: 0.2, y: 0.3 } }, 'o')) === 'place', 'a spot needs its plan');
  ok(code(await run('org.add_resource', { tenantId, kind: 'lab', name: 'Lab 2' }, 't')) === 'auth.forbidden', 'a teacher keeps no rooms');
  const lab = (await run('org.add_resource', { tenantId, unitId: maths.id, kind: 'lab', name: 'Maths lab', capacity: 16 }, 'o')).value.data;
  const listed = (await run('org.list_resources', { tenantId }, 't')).value.data;
  ok(listed.resources.length === 2 && listed.plans.length === 1 && listed.plans[0].building === 'A', 'the rooms and the floor plans to pick them on');
  const at = (h, m = 0) => new Date(D(3, 1, h) + m * 60000).toISOString();
  const r1 = await run('org.reserve_resource', { tenantId, resourceId: roomA.value.data.id, from: at(10), to: at(11), title: 'Parents’ meeting' }, 's');
  ok(code(r1) === 'ok', 'the office books Room 12, 10–11 (ResourceReserved)');
  const clash = await run('org.reserve_resource', { tenantId, resourceId: roomA.value.data.id, from: at(10, 30), to: at(11, 30), title: '2B', classId: c2b }, 't');
  ok(why(clash) === 'double_booking' && clash.error.params.reservationId === r1.value.data.id, 'an overlapping booking is refused, naming the one in the way');
  ok(code(await run('org.reserve_resource', { tenantId, resourceId: roomA.value.data.id, from: at(11), to: at(12), title: '2B', classId: c2b }, 't')) === 'ok', 'back to back is fine');
  ok(code(await run('org.reserve_resource', { tenantId, resourceId: lab.id, from: at(10), to: at(11), title: 'Mine' }, 'l')) === 'auth.forbidden', 'a learner books nothing');
  ok(why(await run('org.reserve_resource', { tenantId, resourceId: lab.id, from: new Date(now - 3600000).toISOString(), to: new Date(now).toISOString(), title: 'Late' }, 't')) === 'reservation_past', 'not in the past');
  const free = (await run('org.find_free_resource', { tenantId, from: at(10), to: at(11) }, 't')).value.data.resources.map(r => r.name);
  ok(free.join() === 'Maths lab', 'free 10–11: only the Maths lab');
  ok(code(await run('org.cancel_reservation', { tenantId, reservationId: r1.value.data.id }, 't')) === 'auth.forbidden', 'a teacher does not cancel the office’s booking');
  ok(code(await run('org.cancel_reservation', { tenantId, reservationId: r1.value.data.id }, 's')) === 'ok', 'the office cancels its own (ReservationCancelled)');
  ok(code(await run('org.reserve_resource', { tenantId, resourceId: roomA.value.data.id, from: at(10), to: at(11), title: '2B' }, 't')) === 'ok', 'the slot is free again');
  const week = (await run('org.list_reservations', { tenantId, resourceIds: [roomA.value.data.id], from: at(0), to: at(23) }, 'l')).value.data.reservations;
  ok(week.length === 2, 'a room’s day: its two active bookings');

  /* 6 · a class's staff */
  ok(code(await run('class.add_coteacher', { tenantId, classId: c2b, personId: 'u' }, 't')) === 'ok', '2B’s teacher adds u as co-teacher (CoteacherAdded)');
  ok(code(await run('class.add_assistant', { tenantId, classId: c2b, personId: 's' }, 'u')) === 'ok', '… who now adds an assistant as a teacher of 2B (AssistantAdded)');
  ok(code(await run('class.add_assistant', { tenantId, classId: cgr, personId: 's' }, 't')) === 'auth.forbidden', 'not to a class t does not teach');
  ok(code(await run('class.add_assistant', { tenantId, classId: c2b, personId: 'h' }, 'h')) === 'auth.forbidden', 'the head of Mathematics with no class.staff in their role adds nobody');
  await run('iam.assign_role', { tenantId, unitId: lang.id, personId: 's', role: 'admin' }, 'o');
  ok(code(await run('class.add_assistant', { tenantId, classId: cgr, personId: 's' }, 's')) === 'ok', 'a unit admin of Languages adds staff to Greek A through its unit');
  const staff = (await run('class.list_staff', { tenantId, classId: c2b }, 'l')).value.data.staff;
  ok(staff.map(x => `${x.personId}:${x.role}`).join() === 't:maker,u:coteacher,s:assistant', 'its learners see who teaches and helps');

  /* 7 · the tenant's switch */
  ok(code(await run('org.set_feature', { tenantId, feature: 'school', enabled: false }, 'o')) === 'ok', 'the owner switches the school’s structure off');
  ok(why(await run('org.get_tree', { tenantId }, 't')) === 'switched_off', 'off: no tree');
  ok(why(await run('org.reserve_resource', { tenantId, resourceId: lab.id, from: at(14), to: at(15), title: 'x' }, 't')) === 'switched_off', 'off: no booking');
  ok(!(await explain(u2b.id)).allow, 'off: a role given in a unit counts nowhere');
  ok((await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }))).some(r => r.action === 'org.get_tree' && r.outcome === 'denied' && r.reasons.join() === 'switched_off'), 'a refusal while off is audited');
  await run('org.set_feature', { tenantId, feature: 'school', enabled: true }, 'o');
  ok((await run('org.get_tree', { tenantId }, 't')).value?.data.units.length === 7 && (await explain(u2b.id)).allow, 'on again: every unit and role is there');

  /* every command of the school emits its event, of the type the catalogue names */
  const ops = ['org.create_unit', 'org.move_unit', 'org.archive_unit', 'iam.define_role', 'iam.assign_role', 'iam.revoke_role', 'org.define_calendar', 'org.open_term', 'org.close_term', 'platform.set_branding', 'platform.upload_logo', 'platform.verify_domain', 'org.add_resource', 'org.reserve_resource', 'org.cancel_reservation', 'class.add_coteacher', 'class.add_assistant'];
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(named.length >= ops.length && named.every(t => types.has(t)), 'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '));
  const leaky = (await all()).filter(e => /school|unit|org|iam|platform|class/.test(e.type) && JSON.stringify(e.data).match(/Head of department|Lyceum|Room 12|example\.org/));
  ok(!leaky.length, 'the events carry ids, not names');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }));
  ok(ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change is audited');
  ok(audit.some(r => r.action === 'org.reserve_resource' && r.outcome === 'denied' && r.reasons.join() === 'double_booking'), 'a double booking refused is audited');
  // every rule has its words
  for (const loc of LOCS) {
    const cat = arb('inst-school', loc);
    const absent = SCHOOL_RULES.filter(r => typeof cat[`inst.school.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of the school has its message (${absent.join(', ')})`);
  }

  console.log(`org_tree: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
