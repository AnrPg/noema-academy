#!/usr/bin/env node
// Gate of plan S1-ASM (docs/adr/087): a school's exams over the operation bus, in memory. An exam of a term for a class,
// scheduled on a school day of its term in a room nobody else has then; an item bank tagged with the school's learning
// outcomes and levels, in versions; a blueprint (outcomes × levels) and the report of its gaps; variants per learner from a
// seed — the same seed gives the same variant, every variant fills every cell with items of different families, their
// difficulties stay within the tolerance (the comparability report, two variants compared cell by cell), and no proctoring
// (a short oral check of some learners, chosen by the seed); accommodations read from the student record of S1-ENR (and
// enrol.set_accommodation, AccommodationChanged), applied to the exam: extra time lengthens the learner's minutes and the
// room's booking, one that changes what is measured waits for a person and then flags the result not comparable; only
// someone who may read the record sees it; oral sheets (criteria × levels) whose marks taken offline reconcile by their
// time, hidden from the learner until results are released. Only people change anything; the tenant's switch `exams`.
// Every command emits its event and is audited; every refusal rule has its words in five languages.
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
  const { handleEnrolmentLifeOperations } = await src('features/enrolment/application/life.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleExamOperations } = await src('features/assessment/application/exams.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { EXAM_RULES } = await src('contracts/exams.ts');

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
  handleExamOperations(bus, { ...deps, random, cipher });

  const who = (id, kind) => ({
    principal: { id, kind: kind ?? (id === 'agent1' ? 'agent' : 'person'), scopes: PERSON_SCOPES },
    correlationId: `corr-${id}-${++n}`,
  });
  const commands = new Set(
    defaultRegistry()
      .list()
      .filter(d => d.kind === 'command')
      .map(d => d.name),
  );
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

  /* a school in Athens: o owns it; t teaches 2B, u teaches 3A; e is an exam officer (learner.assess and learner.view in the
     school, no record.support); s works in the office; l, a, b learn in 2B (g is l's guardian), m in 3A */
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
    ['e', 'teacher'],
    ['s', 'staff'],
    ['g', 'guardian'],
    ['agent1', 'teacher'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2b = data(await run('class.create_space', { tenantId, title: '2B maths' }, 't')).id;
  const c3a = data(await run('class.create_space', { tenantId, title: '3A maths' }, 'u')).id;
  for (const [cls, teacher, learners] of [
    [c2b, 't', ['l', 'a', 'b']],
    [c3a, 'u', ['m']],
  ]) {
    const inv = data(await run('enrol.create_invitation', { tenantId, role: 'learner', classId: cls }, teacher));
    for (const p of learners) await run('enrol.accept_invitation', { code: inv.code }, p);
  }
  await store.transact('o', tx =>
    tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: now }),
  );
  const root = data(await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum of Athens' }, 'o')).id;
  await run('org.create_unit', { tenantId, parentId: root, kind: 'class', name: '2B', classId: c2b }, 'o');
  await run('org.create_unit', { tenantId, parentId: root, kind: 'class', name: '3A', classId: c3a }, 'o');
  const officer = data(
    await run('iam.define_role', { tenantId, name: 'Exam officer', actions: ['learner.assess', 'learner.view'] }, 'o'),
  ).id;
  await run('iam.assign_role', { tenantId, unitId: root, personId: 'e', role: officer }, 'o');
  const cal = data(
    await run(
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
    ),
  );
  const term = cal.periods?.find(p => p.kind === 'term')?.id;
  const holiday = cal.periods?.find(p => p.kind === 'holiday')?.id;
  const room = data(await run('org.add_resource', { tenantId, kind: 'room', name: 'Room 12', capacity: 30 }, 'o')).id;
  const room2 = data(await run('org.add_resource', { tenantId, kind: 'room', name: 'Room 3', capacity: 4 }, 'o')).id;
  // the school's learning outcomes (PD2-PLAN)
  const LO1 = 'lo_fractions1';
  const LO2 = 'lo_fractions2';
  for (const [id, text] of [
    [LO1, 'Add fractions with the same denominator'],
    [LO2, 'Explain why fractions need a common denominator'],
  ])
    await store.transact('o', tx =>
      tx.plans.addOutcome({
        id,
        tenantId,
        frameworkId: null,
        code: id.slice(-1),
        text,
        lang: 'en',
        subject: null,
        taxonomy: null,
        levels: [],
        release: null,
        madeBy: 'o',
        madeAt: now,
      }),
    );
  ok(!!term && !!holiday && !!room, 'setup: a school with 2B and 3A, a spring term, rooms, two learning outcomes');

  /* 1 · an exam of a term */
  const base = {
    tenantId,
    termId: term,
    classId: c2b,
    title: 'Fractions test',
    kind: 'written',
    measures: ['reading', 'calculation'],
    minutes: 60,
  };
  ok(why(await run('assess.create', { ...base, unitId: root }, 't')) === 'class_or_unit', 'a class or a unit, not both (class_or_unit)');
  ok(why(await run('assess.create', { ...base, termId: holiday }, 't')) === 'not_a_term', 'a term, not a holiday (not_a_term)');
  ok(code(await run('assess.create', base, 'u')) === 'auth.forbidden', 'a teacher of another class sets no exam for 2B');
  ok(code(await run('assess.create', base, 'l')) === 'auth.forbidden', 'a learner sets none');
  ok(why(await run('assess.create', base, 'agent1')) === 'person_acts', 'an agent sets none: people only (person_acts)');
  const made = await run('assess.create', base, 't');
  const exam = data(made).exam;
  ok(
    code(made) === 'ok' && exam.status === 'draft' && exam.unitId && exam.revision === 1,
    'the teacher of 2B sets it: a draft, counted in 2B’s unit (AssessmentCreated)',
  );
  const { classId: _c, ...school } = base;
  const mock = await run('assess.create', { ...school, unitId: root, title: 'Mock exam' }, 'e');
  ok(code(mock) === 'ok', 'an exam officer sets one for every class of the school');

  /* 2 · its day and its room */
  const sched = (over, asker = 't') =>
    run(
      'assess.schedule',
      { tenantId, examId: exam.id, revision: exam.revision, day: '2027-03-18', starts: '09:00', rooms: [room], ...over },
      asker,
    );
  ok(why(await sched({ day: '2027-03-25' })) === 'not_school_day', 'not on a holiday (not_school_day)');
  ok(why(await sched({ day: '2027-03-20' })) === 'not_school_day', 'not on a Saturday');
  ok(why(await sched({ day: '2027-06-20' })) === 'outside_term', 'inside its term (outside_term)');
  ok(
    code(
      await run(
        'org.reserve_resource',
        { tenantId, resourceId: room, from: '2027-03-18T07:30:00Z', to: '2027-03-18T07:45:00Z', title: 'Staff meeting' },
        's',
      ),
    ) === 'ok',
    'the office books Room 12 at 09:30 Athens time',
  );
  const clash = await sched({});
  ok(why(clash) === 'room_clash' && clash.error.params.roomId === room, 'a room booked then is refused, naming it (room_clash)');
  ok(why(await sched({ rooms: ['rs_nosuchroom'] })) === 'room_unknown', 'a room of the school (room_unknown)');
  const s1 = await sched({ starts: '10:00' });
  ok(
    code(s1) === 'ok' && data(s1).exam.status === 'scheduled' && data(s1).exam.startsAt === '2027-03-18T08:00:00.000Z',
    'scheduled at 10:00 Athens time, an hour after the meeting (AssessmentScheduled)',
  );
  ok(why(await sched({ starts: '10:00' })) === 'state.stale_revision', 'at its revision');
  exam.revision = data(s1).exam.revision;
  const cal1 = data(await run('assess.get_calendar', { tenantId, from: '2027-03-15', to: '2027-03-21' }, 'l'));
  ok(
    cal1.days?.length === 1 && cal1.days[0].day === '2027-03-18' && cal1.days[0].exams[0].id === exam.id,
    'the calendar view: a learner of 2B sees it on Thursday',
  );
  ok(
    data(await run('assess.get_calendar', { tenantId, from: '2027-03-15', to: '2027-03-21' }, 'm')).days?.length === 0,
    'a learner of 3A does not',
  );
  ok(
    why(await run('assess.get_calendar', { tenantId, from: '2027-03-15', to: '2028-06-21' }, 'm')) === 'range',
    'at most 400 days (range)',
  );
  const list = data(await run('assess.list', { tenantId, termId: term }, 'o'));
  ok(list.exams?.length === 2 && list.exams[0].id === exam.id, 'the list view: the term’s exams, the scheduled first');
  ok(data(await run('assess.list', { tenantId, classId: c3a }, 'o')).exams?.length === 1, 'of 3A: the school-wide mock exam only');
  ok(
    data(await run('assess.get_calendar', { tenantId, from: '2027-03-15', to: '2027-03-21', roomId: room }, 's')).days?.[0]?.exams
      .length === 1,
    'a room’s calendar',
  );

  /* 3 · the item bank */
  const item = (family, outcome, level, difficulty, extra = {}) => ({
    kind: 'short',
    stem: `Work out ${family}.`,
    key: '1',
    points: 2,
    outcomes: [outcome],
    levels: [{ dimension: 'cognitive-process', value: level }],
    difficulty,
    family,
    ...extra,
  });
  const applyItems = ['add-a', 'add-b', 'add-c', 'add-d', 'add-e', 'add-f'].map((f, i) => item(f, LO1, 'apply', 2 + (i % 2)));
  const whyItems = ['why-a', 'why-b', 'why-c'].map(f => item(f, LO2, 'understand', 3, { kind: 'open' }));
  ok(
    why(await run('assess.add_items', { tenantId, items: [item('x', 'lo_nosuchone1', 'apply', 2)] }, 't')) === 'outcome_unknown',
    'an item shows the school’s outcomes (outcome_unknown)',
  );
  ok(
    why(await run('assess.add_items', { tenantId, items: [item('x', LO1, 'apply', 2, { stem: 'Work out {{a}} + 1.' })] }, 't')) ===
      'item_invalid',
    'every {{name}} of a stem is a declared parameter (item_invalid)',
  );
  ok(code(await run('assess.add_items', { tenantId, items: applyItems }, 'l')) === 'auth.forbidden', 'a learner adds no item');
  ok(
    why(await run('assess.add_items', { tenantId, items: applyItems }, 'agent1')) === 'person_acts',
    'an agent adds no item: nothing an AI drafted is in the bank',
  );
  const added = await run(
    'assess.add_items',
    {
      tenantId,
      unitId: root,
      items: [
        ...applyItems,
        ...whyItems,
        item('frac-param', LO1, 'apply', 2, { stem: 'Work out {{a}}/7 + 2/7.', params: [{ name: 'a', min: 1, max: 4 }] }),
      ],
    },
    't',
  );
  const items = data(added).items ?? [];
  ok(
    code(added) === 'ok' && items.length === 10 && items.every(i => i.version === 1),
    'the teacher adds ten items to the school’s bank (ItemsAdded)',
  );
  const v2 = await run(
    'assess.add_items',
    { tenantId, items: [{ itemId: items[0].id, version: 1, ...item('add-a', LO1, 'apply', 2, { stem: 'Work out 3/8 + 4/8.' }) }] },
    't',
  );
  ok(code(v2) === 'ok' && data(v2).items[0].version === 2 && data(v2).items[0].stem === 'Work out 3/8 + 4/8.', 'a change is a new version');
  ok(
    code(await run('assess.add_items', { tenantId, items: [{ itemId: items[0].id, version: 1, retire: true }] }, 't')) ===
      'state.stale_revision',
    'at its version',
  );
  ok(code(await run('assess.list_items', { tenantId, classId: c2b }, 'l')) === 'auth.forbidden', 'a learner reads no item');
  ok(
    data(await run('assess.list_items', { tenantId, classId: c2b, outcomeId: LO2 }, 'u')).items?.length === 3,
    'the bank of 2B by outcome: three items',
  );
  const sh = await run('assess.share_items', { tenantId, itemIds: [items[1].id], remove: [root] }, 'u');
  ok(code(sh) === 'auth.forbidden', 'someone else’s item is shared only by whoever may assess in its unit');

  /* 4 · the blueprint and its gaps */
  const bp = (cells, revision) =>
    run('assess.define_blueprint', { tenantId, examId: exam.id, revision, blueprint: { levels: ['understand', 'apply'], cells } }, 't');
  ok(
    why(await bp([{ outcomeId: LO1, level: 'create', count: 1 }], 1)) === 'blueprint_invalid',
    'a cell on a declared level (blueprint_invalid)',
  );
  ok(
    why(await bp([{ outcomeId: 'lo_nosuchone1', level: 'apply', count: 1 }], 1)) === 'outcome_unknown',
    'a cell on one of the school’s outcomes',
  );
  ok(
    why(await run('assess.generate_variants', { tenantId, examId: exam.id, revision: 1 }, 't')) === 'blueprint_missing',
    'no blueprint, no variants (blueprint_missing)',
  );
  const wide = await bp(
    [
      { outcomeId: LO1, level: 'apply', count: 2 },
      { outcomeId: LO2, level: 'understand', count: 4 },
    ],
    1,
  );
  ok(code(wide) === 'ok' && data(wide).revision === 2, 'the teacher defines the grid (BlueprintDefined)');
  const gaps = data(await run('assess.check_blueprint', { tenantId, examId: exam.id }, 't'));
  const under = gaps.cells?.find(c => c.outcomeId === LO2);
  ok(
    gaps.complete === false && under?.families === 3 && under.needed === 5 && under.short === 2 && gaps.variants === 3,
    'the gaps report: understanding needs 4 (and one to spare for 3 variants), the bank has 3 families',
  );
  ok(
    gaps.outcomes?.some(o => o.id === LO2 && o.text.startsWith('Explain')),
    'with the outcomes’ words',
  );
  ok(code(await run('assess.check_blueprint', { tenantId, examId: exam.id }, 'l')) === 'auth.forbidden', 'a learner reads no blueprint');
  const short = await run('assess.generate_variants', { tenantId, examId: exam.id, revision: 2 }, 't');
  ok(
    why(short) === 'bank_short' && short.error.params.cells[0].outcomeId === LO2,
    'the bank cannot fill it: refused, naming the cell (bank_short)',
  );
  const grid = await bp(
    [
      { outcomeId: LO1, level: 'apply', count: 2 },
      { outcomeId: LO2, level: 'understand', count: 1 },
    ],
    2,
  );
  ok(
    data(await run('assess.check_blueprint', { tenantId, examId: exam.id }, 't')).distinct === true,
    'two items applying, one explaining: enough families for different papers',
  );

  /* 5 · delivery and variants */
  const oralCheck = {
    minutes: 5,
    percent: 33,
    criteria: [
      {
        id: 'explains',
        title: 'Explains their answer',
        levels: [
          { id: 'no', label: 'Not yet', points: 0 },
          { id: 'yes', label: 'Yes', points: 2 },
        ],
      },
    ],
  };
  ok(
    why(
      await run('assess.configure_delivery', { tenantId, examId: exam.id, revision: 3, delivery: { releaseAfterApproval: false } }, 't'),
    ) === 'delivery_invalid',
    'results are never released by themselves (delivery_invalid)',
  );
  const dlv = await run(
    'assess.configure_delivery',
    { tenantId, examId: exam.id, revision: data(grid).revision, delivery: { mode: 'parametric', tolerance: 50, oralCheck } },
    't',
  );
  ok(
    code(dlv) === 'ok' && data(dlv).delivery.releaseAfterApproval === true,
    'parametric variants, a 5-minute oral check for a third of the class (DeliveryConfigured)',
  );
  let planRev = data(dlv).revision;
  const gen = await run('assess.generate_variants', { tenantId, examId: exam.id, revision: planRev }, 't');
  const report = data(gen).report;
  ok(
    code(gen) === 'ok' && report.variants.length === 3 && data(gen).sittings === 3 && data(gen).oralChecks === 1,
    'a variant for each of l, a and b; one chosen by the seed for the oral check (VariantsGenerated)',
  );
  ok(report.cellsMatch && report.variants.every(v => v.cellsMatch && v.items === 3), 'every variant fills every cell of the blueprint');
  ok(report.comparable && report.spread <= report.tolerance, `comparable: spread ${report.spread} within ${report.tolerance}`);
  ok(report.distinct >= 2, 'the papers differ');
  const paperOf = async p => data(await run('assess.preview_variant', { tenantId, examId: exam.id, learnerId: p }, 't'));
  const l1 = await paperOf('l');
  ok(l1.items?.length === 3 && new Set(l1.items.map(i => i.family)).size === 3, 'l’s paper: three items of three families, in print');
  ok(!l1.items.some(i => /\{\{/.test(i.stem)), 'a parametric stem carries the variant’s own values');
  planRev++;
  const again = await run('assess.generate_variants', { tenantId, examId: exam.id, revision: planRev }, 't');
  const l2 = await paperOf('l');
  ok(code(again) === 'ok' && JSON.stringify(l2.items) === JSON.stringify(l1.items), 'drawn again from the same seed: the same paper for l');
  planRev++;
  ok(
    code(await run('assess.preview_variant', { tenantId, examId: exam.id, learnerId: 'l' }, 'l')) === 'auth.forbidden',
    'a learner previews no paper',
  );
  const vs = data(again).report.variants;
  const cmp = data(await run('assess.compare_variants', { tenantId, examId: exam.id, a: vs[0].id, b: vs[1].id }, 't'));
  ok(
    cmp.cells?.length === 2 && cmp.cells.every(c => c.a.length === c.b.length) && cmp.difference <= cmp.tolerance && cmp.comparable,
    'two variants side by side: the same cells, within the tolerance',
  );
  const rep = data(await run('assess.get_variant_report', { tenantId, examId: exam.id }, 'e'));
  ok(
    rep.generation === 2 && typeof rep.bankDifficulty === 'number' && rep.variants.every(v => v.learners?.length === 1),
    'the comparability report, for the exam officer too',
  );

  /* 6 · accommodations from the student record (S1-ENR) */
  const acc1 = await run(
    'enrol.set_accommodation',
    { tenantId, personId: 'l', accommodation: { kind: 'extra_time', extraTimePercent: 25, appliesTo: ['exams'], alters: [] }, revision: 0 },
    'o',
  );
  ok(code(acc1) === 'ok' && data(acc1).change === 'added', 'the school adds l’s extra time to the record (AccommodationChanged)');
  ok(
    code(
      await run(
        'enrol.set_accommodation',
        { tenantId, personId: 'l', accommodation: { kind: 'reader', appliesTo: ['exams'], alters: ['reading'] }, revision: 1 },
        't',
      ),
    ) === 'auth.forbidden',
    'a teacher changes no record',
  );
  const acc2 = await run(
    'enrol.set_accommodation',
    { tenantId, personId: 'l', accommodation: { kind: 'reader', appliesTo: ['exams'], alters: ['reading'] }, revision: 1 },
    'o',
  );
  const readerId = data(acc2).accommodationId;
  ok(code(acc2) === 'ok' && /^ac_/.test(readerId), '… and a reader, which changes reading');
  const unr = await run('assess.apply_accommodations', { tenantId, examId: exam.id }, 'e');
  ok(why(unr) === 'accommodations_unreadable', 'the exam officer may not read the records (accommodations_unreadable)');
  ok(
    code(await run('assess.apply_accommodations', { tenantId, examId: exam.id }, 'u')) === 'auth.forbidden',
    'another teacher applies nothing',
  );
  const ap = await run('assess.apply_accommodations', { tenantId, examId: exam.id }, 't');
  const sl = data(ap).sittings?.find(x => x.learnerId === 'l');
  ok(
    code(ap) === 'ok' && sl.minutes === 75 && sl.pending && sl.comparable,
    'the teacher applies what the records say: l has 75 minutes; the reader waits for a decision (AccommodationApplied)',
  );
  ok(
    sl.accommodations.find(a => a.kind === 'reader')?.changesWhatIsMeasured === true &&
      sl.accommodations.find(a => a.kind === 'extra_time')?.decision === 'applied',
    'extra time applied at once; the reader flagged as changing what is measured',
  );
  ok(data(ap).sittings.find(x => x.learnerId === 'a')?.accommodated === false, 'a has none');
  ok(
    why(
      await run(
        'assess.apply_accommodations',
        { tenantId, examId: exam.id, decisions: [{ learnerId: 'l', accommodationId: 'ac_nosuchone1', decision: 'apply' }] },
        't',
      ),
    ) === 'decision_invalid',
    'a decision on an accommodation that holds (decision_invalid)',
  );
  ok(
    why(await run('assess.apply_accommodations', { tenantId, examId: exam.id, learnerIds: ['m'] }, 't')) === 'not_a_learner',
    'm does not sit it (not_a_learner)',
  );
  const dec = await run(
    'assess.apply_accommodations',
    { tenantId, examId: exam.id, decisions: [{ learnerId: 'l', accommodationId: readerId, decision: 'apply' }] },
    't',
  );
  const sl2 = data(dec).sittings?.[0];
  ok(
    code(dec) === 'ok' &&
      sl2.comparable === false &&
      sl2.pending === false &&
      sl2.accommodations.find(a => a.kind === 'reader').decidedBy === 't',
    'the teacher gives l the reader: l’s result is flagged not comparable',
  );
  const perExam = data(await run('assess.get_effective_accommodations', { tenantId, examId: exam.id }, 't'));
  ok(
    perExam.view === 'exam' && perExam.sittings.length === 3 && perExam.sittings.find(x => x.learnerId === 'l').accommodations.length === 2,
    'the view per exam: every sitting, with l’s accommodations',
  );
  const officerView = data(await run('assess.get_effective_accommodations', { tenantId, examId: exam.id }, 'e'));
  ok(
    officerView.sittings.find(x => x.learnerId === 'l')?.recorded === false &&
      officerView.sittings.find(x => x.learnerId === 'l').minutes === 75,
    'the exam officer sees the minutes and the flag, not what is on the record',
  );
  const mine = data(await run('assess.get_effective_accommodations', { tenantId, learnerId: 'l' }, 'l'));
  ok(
    mine.view === 'learner' &&
      mine.sittings.length === 1 &&
      mine.sittings[0].comparable === false &&
      mine.sittings[0].accommodations.length === 2,
    'the view per learner: l sees their own',
  );
  ok(
    data(await run('assess.get_effective_accommodations', { tenantId, learnerId: 'l' }, 'g')).sittings?.length === 1,
    'and so does their guardian',
  );
  ok(
    code(await run('assess.get_effective_accommodations', { tenantId, learnerId: 'l' }, 'a')) === 'auth.forbidden',
    'another learner does not',
  );
  ok(
    why(await run('assess.get_effective_accommodations', { tenantId, examId: exam.id, learnerId: 'l' }, 't')) === 'one_view',
    'one view at a time (one_view)',
  );
  const ex2 = data(await run('assess.get', { tenantId, examId: exam.id }, 't')).exam;
  const held = await run('assess.schedule', { tenantId, examId: exam.id, revision: ex2.revision, starts: '10:00' }, 't');
  const booked = await store.transact('o', tx =>
    tx.school.reservations(tenantId, [room], Date.UTC(2027, 2, 18, 0), Date.UTC(2027, 2, 19, 0)),
  );
  ok(
    code(held) === 'ok' && booked.some(r => r.endsAt - r.startsAt === 75 * 60_000),
    'the room is held for the longest sitting: 75 minutes',
  );
  ok(
    !(await all()).some(e => /assess|AccommodationChanged/.test(e.type) && /reader|extra_time|Fractions/.test(JSON.stringify(e.data))),
    'the events carry ids, not the accommodations or titles',
  );

  /* 7 · the get view: staff see every sitting, a learner their own */
  ok(data(await run('assess.get', { tenantId, examId: exam.id }, 't')).sittings?.length === 3, 'the exam’s staff see every sitting');
  const lv = data(await run('assess.get', { tenantId, examId: exam.id }, 'l'));
  ok(
    lv.staff === false && lv.sittings.length === 1 && lv.sittings[0].learnerId === 'l' && lv.blueprint === undefined,
    'l sees their own sitting, not the blueprint',
  );

  /* 8 · the oral check's sheet, marked offline */
  const checked = data(await run('assess.get', { tenantId, examId: exam.id }, 't')).sittings.find(x => x.oralCheck).learnerId;
  ok(
    why(
      await run(
        'assess.mark_criterion',
        { tenantId, examId: exam.id, learnerId: checked, marks: [{ criterion: 'explains', level: 'yes' }] },
        't',
      ),
    ) === 'oral_not_started',
    'marks once the oral has started (oral_not_started)',
  );
  now = Date.UTC(2027, 2, 18, 9, 10);
  const st = await run('assess.start_oral', { tenantId, examId: exam.id, learnerId: checked }, 't');
  ok(code(st) === 'ok' && data(st).sheet === 'check' && data(st).learners[0].started, 'the oral check starts (OralStarted)');
  const late = await run(
    'assess.mark_criterion',
    {
      tenantId,
      examId: exam.id,
      learnerId: checked,
      marks: [{ criterion: 'explains', level: 'yes', note: 'Clear', markedAt: '2027-03-18T09:14:00Z' }],
    },
    't',
  );
  ok(code(late) === 'ok' && data(late).kept === 1, 'a mark (CriterionMarked)');
  const offline = await run(
    'assess.mark_criterion',
    { tenantId, examId: exam.id, learnerId: checked, marks: [{ criterion: 'explains', level: 'no', markedAt: '2027-03-18T09:12:00Z' }] },
    't',
  );
  ok(
    code(offline) === 'ok' && data(offline).kept === 0 && data(offline).superseded.join() === 'explains',
    'a mark taken offline earlier, sent later: the later one stands',
  );
  ok(
    why(
      await run(
        'assess.mark_criterion',
        { tenantId, examId: exam.id, learnerId: checked, marks: [{ criterion: 'explains', level: 'great' }] },
        't',
      ),
    ) === 'mark_invalid',
    'a level of the rubric (mark_invalid)',
  );
  const sheet = data(await run('assess.get_oral_sheet', { tenantId, examId: exam.id }, 't'));
  ok(
    sheet.learners?.length === 1 && sheet.learners[0].points === 2 && sheet.learners[0].complete && sheet.maxPoints === 2,
    'the sheet: criteria × levels, the level given, complete',
  );
  const own = data(await run('assess.get_oral_sheet', { tenantId, examId: exam.id }, checked));
  ok(
    own.learners?.length === 1 && own.learners[0].marks.length === 0,
    'the learner sees their sheet without marks until a person releases the results',
  );
  ok(
    why(
      await run(
        'assess.define_blueprint',
        {
          tenantId,
          examId: exam.id,
          revision: planRev,
          blueprint: { levels: ['apply'], cells: [{ outcomeId: LO1, level: 'apply', count: 1 }] },
        },
        't',
      ),
    ) === 'variants_locked',
    'the exam has begun: its papers stay (variants_locked)',
  );

  /* 9 · the switch: off refuses it all, the data stays */
  await run('org.set_feature', { tenantId, feature: 'exams', enabled: false }, 'o');
  ok(
    why(await run('assess.get', { tenantId, examId: exam.id }, 't')) === 'switched_off' &&
      why(await run('assess.list', { tenantId }, 'l')) === 'switched_off',
    'off: refused (switched_off)',
  );
  await run('org.set_feature', { tenantId, feature: 'exams', enabled: true }, 'o');
  ok(data(await run('assess.get', { tenantId, examId: exam.id }, 't')).sittings?.length === 3, 'on again: the data is there');
  const cancel = await run('assess.schedule', { tenantId, examId: exam.id, revision: data(held).exam.revision, cancel: true }, 't');
  const freed = await store.transact('o', tx =>
    tx.school.reservations(tenantId, [room, room2], Date.UTC(2027, 2, 18, 0), Date.UTC(2027, 2, 19, 0)),
  );
  ok(
    code(cancel) === 'ok' && data(cancel).exam.status === 'cancelled' && freed.every(r => r.title !== 'Fractions test'),
    'called off: its rooms are given back',
  );

  /* 10 · cells that share isomorph families (review S2-01): explaining LO1 may use add-a, add-b or share-x, applying it any
     of add-a … add-f and frac-param; a greedy fill that gives add-a and add-b to the scarcer cell leaves applying short,
     a matching of cells to families never does, for any learner's seed */
  const shared = ['add-a', 'add-b', 'share-x'].map(f => item(f, LO1, 'understand', 2, { stem: `Explain ${f}.` }));
  ok(
    code(await run('assess.add_items', { tenantId, unitId: root, items: shared }, 't')) === 'ok',
    'three explaining items, two of families that applying uses too',
  );
  const mockId = data(mock).exam.id;
  const mockPlan = data(
    await run(
      'assess.define_blueprint',
      {
        tenantId,
        examId: mockId,
        revision: 1,
        blueprint: {
          levels: ['understand', 'apply'],
          cells: [
            { outcomeId: LO1, level: 'understand', count: 2 },
            { outcomeId: LO1, level: 'apply', count: 6 },
          ],
        },
      },
      'e',
    ),
  );
  const mockCheck = data(await run('assess.check_blueprint', { tenantId, examId: mockId, variants: 1 }, 'e'));
  ok(
    mockCheck.complete === true && mockCheck.cells?.every(c => c.unfilled === 0),
    'the check runs the same matching: complete, nothing unfilled',
  );
  const mockGen = await run('assess.generate_variants', { tenantId, examId: mockId, revision: mockPlan.revision }, 'e');
  ok(
    code(mockGen) === 'ok' &&
      data(mockGen).report.variants.length === 4 &&
      data(mockGen).report.variants.every(v => v.items === 8 && v.cellsMatch),
    'a variant for each of the four learners, every one filling both cells',
  );
  const tooMany = data(
    await run(
      'assess.define_blueprint',
      {
        tenantId,
        examId: mockId,
        revision: mockPlan.revision + 1,
        blueprint: {
          levels: ['understand', 'apply'],
          cells: [
            { outcomeId: LO1, level: 'understand', count: 3 },
            { outcomeId: LO1, level: 'apply', count: 6 },
          ],
        },
      },
      'e',
    ),
  );
  const over = await run('assess.generate_variants', { tenantId, examId: mockId, revision: tooMany.revision }, 'e');
  ok(
    why(over) === 'bank_short' && over.error.params.cells.reduce((s, c) => s + c.short, 0) === 1,
    'nine places over eight families: refused, naming the one place no matching fills (bank_short)',
  );

  /* 11 · cells that mix 1-, 2- and 3-mark items (review S2-R2-03): every variant is drawn to one marks plan, so every
     learner's paper carries the same total, and the check says how each cell's places split by points */
  const marks = [1, 1, 1, 2, 3, 2, 3].map((p, i) =>
    item(`mix-${String(i)}`, LO2, 'remember', 2, { points: p, stem: `Recall ${String(i)}.` }),
  );
  ok(
    code(await run('assess.add_items', { tenantId, unitId: root, items: marks }, 't')) === 'ok',
    'seven recall items worth 1, 2 or 3 marks',
  );
  const mixPlan = data(
    await run(
      'assess.define_blueprint',
      {
        tenantId,
        examId: mockId,
        revision: tooMany.revision,
        blueprint: {
          levels: ['remember', 'apply'],
          cells: [
            { outcomeId: LO2, level: 'remember', count: 3 },
            { outcomeId: LO1, level: 'apply', count: 2 },
          ],
        },
      },
      'e',
    ),
  );
  const mixCheck = data(await run('assess.check_blueprint', { tenantId, examId: mockId }, 'e'));
  const recall = mixCheck.cells?.find(c => c.level === 'remember');
  ok(
    mixCheck.complete === true && typeof mixCheck.total === 'number' && recall?.points.reduce((s, x) => s + x.count, 0) === 3,
    'the check gives the marks every variant carries and each cell’s share of them',
  );
  const mixGen = await run('assess.generate_variants', { tenantId, examId: mockId, revision: mixPlan.revision }, 'e');
  const mixReport = data(mixGen).report;
  ok(
    code(mixGen) === 'ok' &&
      mixReport.pointsSpread === 0 &&
      mixReport.variants.every(v => v.points === mixCheck.total) &&
      mixReport.distinct > 1,
    'generated: every learner’s paper carries the same total, and the papers differ (no points_unequal)',
  );

  /* every command emits its event, of the type the catalogue names; every change is audited; the words */
  const ops = [
    'assess.create',
    'assess.schedule',
    'assess.add_items',
    'assess.define_blueprint',
    'assess.configure_delivery',
    'assess.generate_variants',
    'assess.apply_accommodations',
    'assess.start_oral',
    'assess.mark_criterion',
    'enrol.set_accommodation',
  ];
  ok(
    ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '),
  );
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(
    named.length === ops.length && named.every(t => types.has(t)),
    'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '),
  );
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(
    ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change is audited',
  );
  ok(
    audit.some(r => r.action === 'assess.schedule' && r.outcome === 'denied' && r.reasons.join() === 'room_clash'),
    'a refusal is audited with its rule',
  );
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-exam', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
    const absent = EXAM_RULES.filter(r => typeof cat[`inst.exam.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of the exams has its message (${absent.join(', ')})`);
  }

  console.log(`exam_blueprint: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
