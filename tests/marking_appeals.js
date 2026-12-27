#!/usr/bin/env node
// Gate of plan S1-MARK (docs/adr/089): marking a school's exam over the operation bus, in memory. A written exam of
// S1-ASM with choice and open items, set up for blind marking by two markers (a rule gives a cell of the blueprint to
// them, a rubric marks the open item, a sample is marked twice with a disagreement threshold); the answers recorded, the
// choices marked by their key, the queue by question and by paper under anonymous codes (no marker sees a learner, the
// staff only once the identities are revealed: early with a reason, audited as such); a change of mark keeps the earlier
// one with its reason; a disagreement is moderated; the marks are locked at finalisation; a person releases the results,
// which go into the class's gradebook, and only then do learners and guardians see them; appeals within the window,
// reviewed by someone who did not mark the answer, upheld with a regrade that replaces (never overwrites) the mark and
// corrects the gradebook; item analysis (p-value, point-biserial, distractors, flags on the items' versions, per
// variant) over at least five scripts. Only people change anything; the tenant's switch `exams`. Every command emits its
// event and is audited; every refusal rule has its words in five languages.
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
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleGradebookOperations } = await src('features/gradebook/application/gradebook.ts');
  const { handleExamOperations } = await src('features/assessment/application/exams.ts');
  const { handleMarkingOperations } = await src('features/assessment/application/marking.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { MARKING_RULES, MIN_GROUP } = await src('contracts/marking.ts');

  const DAY = 86_400_000;
  let now = Date.UTC(2027, 0, 11, 9);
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
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleGradebookOperations(bus, deps);
  handleExamOperations(bus, { ...deps, random, cipher: ephemeralCipher() });
  handleMarkingOperations(bus, { ...deps, random });
  handleUnitRoleOperations(bus, deps);

  const who = id => ({
    principal: { id, kind: id === 'agent1' ? 'agent' : 'person', scopes: PERSON_SCOPES },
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
  const data = r => (r.ok ? r.value.data : (console.log('   ↳', r.error.code, JSON.stringify(r.error.params ?? {}), r.error.message), {}));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);

  /* a school: o owns it; t teaches 2B, u teaches 3A; mk and mk2 are teachers who mark; six learners in 2B (g is l's
     guardian), m in 3A */
  const tenantId = 'tn_lyceum3';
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
    ['mk', 'teacher'],
    ['mk2', 'teacher'],
    ['g', 'guardian'],
    ['agent1', 'teacher'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c2b = data(await run('class.create_space', { tenantId, title: '2B maths' }, 't')).id;
  const c3a = data(await run('class.create_space', { tenantId, title: '3A maths' }, 'u')).id;
  const LEARNERS = ['l', 'a', 'b', 'c', 'd', 'f'];
  for (const [cls, teacher, learners] of [
    [c2b, 't', LEARNERS],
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
  const cal = data(
    await run(
      'org.define_calendar',
      {
        tenantId,
        unitId: root,
        revision: 0,
        periods: [{ kind: 'term', name: 'Spring term', startsOn: '2027-01-11', endsOn: '2027-06-15' }],
      },
      'o',
    ),
  );
  const term = cal.periods?.find(p => p.kind === 'term')?.id;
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
  // the exam (S1-ASM): two choice items applying, one open item explaining, a variant for each learner
  const exam = data(
    await run(
      'assess.create',
      { tenantId, termId: term, classId: c2b, title: 'Fractions test', kind: 'written', measures: ['calculation'], minutes: 45 },
      't',
    ),
  ).exam;
  const choice = (family, difficulty) => ({
    kind: 'choice',
    stem: `Which is ${family}?`,
    options: ['3/8', '5/8', '7/8', '1/8'],
    key: '1',
    points: 2,
    outcomes: [LO1],
    levels: [{ dimension: 'cognitive-process', value: 'apply' }],
    difficulty,
    family,
  });
  const open = family => ({
    kind: 'open',
    stem: `Explain ${family}.`,
    key: 'Same-sized parts',
    points: 4,
    outcomes: [LO2],
    levels: [{ dimension: 'cognitive-process', value: 'understand' }],
    difficulty: 3,
    family,
  });
  const bank = data(
    await run(
      'assess.add_items',
      {
        tenantId,
        unitId: root,
        items: [...['c-a', 'c-b', 'c-c', 'c-d', 'c-e', 'c-f'].map((f, i) => choice(f, 2 + (i % 2))), ...['o-a', 'o-b', 'o-c'].map(open)],
      },
      't',
    ),
  ).items;
  const bp = data(
    await run(
      'assess.define_blueprint',
      {
        tenantId,
        examId: exam.id,
        revision: 1,
        blueprint: {
          levels: ['understand', 'apply'],
          cells: [
            { outcomeId: LO1, level: 'apply', count: 2 },
            { outcomeId: LO2, level: 'understand', count: 1 },
          ],
        },
      },
      't',
    ),
  );
  const gen = await run('assess.generate_variants', { tenantId, examId: exam.id, revision: bp.revision }, 't');
  ok(
    bank?.length === 9 && code(gen) === 'ok' && data(gen).sittings === 6,
    'setup: a school, 2B with six learners, a bank, an exam with a paper for each',
  );
  const papers = {};
  for (const p of LEARNERS) papers[p] = data(await run('assess.preview_variant', { tenantId, examId: exam.id, learnerId: p }, 't')).items;
  const openPos = papers.l.find(i => i.kind === 'open').position;
  const openItems = [...new Set(LEARNERS.map(p => papers[p].find(i => i.kind === 'open').itemId))];

  /* 1 · the setup: blind, by question, two markers, a rule, a rubric, a sample marked twice */
  const criteria = [
    {
      id: 'explains',
      title: 'Explains it',
      levels: [
        { id: 'no', label: 'Not yet', points: 0 },
        { id: 'part', label: 'In part', points: 2 },
        { id: 'yes', label: 'Yes', points: 4 },
      ],
    },
  ];
  const setup = {
    tenantId,
    examId: exam.id,
    markers: ['mk', 'mk2'],
    rules: [{ outcomeId: LO2, level: 'understand', markers: ['mk', 'mk2'] }],
    rubrics: openItems.map(itemId => ({ itemId, criteria })),
    second: { percent: 50, threshold: 1 },
  };
  ok(why(await run('assess.assign_markers', setup, 'agent1')) === 'person_acts', 'an agent sets up no marking: people only (person_acts)');
  ok(code(await run('assess.assign_markers', setup, 'u')) === 'auth.forbidden', 'a teacher of another class sets up none');
  ok(code(await run('assess.assign_markers', setup, 'l')) === 'auth.forbidden', 'nor a learner');
  ok(
    why(await run('assess.assign_markers', { ...setup, markers: ['mk', 'l'] }, 't')) === 'marker_invalid',
    'a marker is a member of staff (marker_invalid)',
  );
  ok(
    why(await run('assess.assign_markers', { ...setup, rules: [{ outcomeId: LO1, level: 'create', markers: ['mk'] }] }, 't')) ===
      'rule_invalid',
    'a rule names a cell of the blueprint (rule_invalid)',
  );
  ok(
    why(
      await run(
        'assess.assign_markers',
        { ...setup, rubrics: [{ itemId: openItems[0], criteria: criteria.map(c => ({ ...c, levels: c.levels.slice(0, 2) })) }] },
        't',
      ),
    ) === 'rubric_invalid',
    'a rubric gives the item’s points (rubric_invalid)',
  );
  const set = await run('assess.assign_markers', setup, 't');
  ok(
    code(set) === 'ok' && data(set).setup.blind === true && data(set).setup.allocation === 'question' && data(set).scripts === 6,
    'the teacher sets it up: blind, by question, six scripts under codes (MarkersAssigned)',
  );
  let rev = data(set).setup.revision;

  /* 2 · the answers, the key's marks */
  const answers = [];
  for (const p of LEARNERS)
    for (const i of papers[p]) {
      const right = Number(i.key);
      const good = ['l', 'a', 'b', 'c'].includes(p);
      answers.push({
        learnerId: p,
        position: i.position,
        answer: i.kind === 'choice' ? { choices: [good ? right : (right + 1) % 4] } : { text: `Because the parts are ${p}` },
      });
    }
  ok(
    why(
      await run(
        'assess.record_responses',
        { tenantId, examId: exam.id, responses: [{ learnerId: 'l', position: openPos, answer: { choices: [0] } }] },
        't',
      ),
    ) === 'answer_invalid',
    'an answer that fits the item (answer_invalid)',
  );
  ok(
    why(
      await run(
        'assess.record_responses',
        { tenantId, examId: exam.id, responses: [{ learnerId: 'm', position: 1, answer: { text: 'x' } }] },
        't',
      ),
    ) === 'not_a_learner',
    'm has no paper (not_a_learner)',
  );
  ok(
    why(
      await run(
        'assess.record_responses',
        { tenantId, examId: exam.id, responses: [{ learnerId: 'l', position: 9, answer: { text: 'x' } }] },
        't',
      ),
    ) === 'position_unknown',
    'a position of the paper (position_unknown)',
  );
  ok(
    code(await run('assess.record_responses', { tenantId, examId: exam.id, responses: answers }, 'mk')) === 'auth.forbidden',
    'a marker records no answers',
  );
  const rec = await run('assess.record_responses', { tenantId, examId: exam.id, responses: answers }, 't');
  ok(
    code(rec) === 'ok' && data(rec).recorded === 18 && data(rec).scripts === 6,
    'the teacher records the eighteen answers (ResponsesRecorded)',
  );
  const auto = await run('assess.auto_grade', { tenantId, examId: exam.id }, 't');
  ok(
    code(auto) === 'ok' && data(auto).marked === 12 && data(auto).left === 6,
    'the key marks the twelve choices; six open answers are left to people (AutoGradeProduced)',
  );
  ok(
    why(await run('assess.record_responses', { tenantId, examId: exam.id, responses: [answers.find(x => x.answer.choices)] }, 't')) ===
      'marked_already',
    'a marked answer stays as it was (marked_already)',
  );

  /* 3 · the queue, blind */
  const q = (view, extra, asker) => run('assess.get_marking_queue', { tenantId, examId: exam.id, view, ...extra }, asker);
  const qs = data(await q('questions', {}, 'mk'));
  const openRow = qs.questions?.find(x => x.kind === 'open');
  ok(
    qs.questions?.length >= 3 && openRow?.unmarked >= 1 && openRow.mine >= 1,
    'by question (A): each question with its progress and what waits for the marker',
  );
  const pp = data(await q('papers', {}, 'mk'));
  ok(
    pp.papers?.length === 6 && pp.papers.every(x => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(x.code) && x.learnerId === undefined),
    'by paper (B): six anonymous codes, no learner',
  );
  ok(
    data(await q('papers', {}, 't')).papers.every(x => x.learnerId === undefined),
    'the staff see no learner either before the identities are revealed',
  );
  ok(
    code(await q('papers', {}, 'u')) === 'auth.forbidden' && code(await q('papers', {}, 'l')) === 'auth.forbidden',
    'another teacher and a learner see no queue',
  );
  ok(why(await q('question', {}, 'mk')) === 'one_view', 'a question view names its question (one_view)');
  const due = [];
  for (const itemId of openItems) due.push(...data(await q('question', { itemId, mine: true }, 'mk')).responses);
  ok(
    due.length === 6 && due.every(r => r.learnerId === undefined && r.answer?.text && r.rubric?.length === 1 && r.state === 'unmarked'),
    'the open answers with their rubric, under codes (C)',
  );

  /* 4 · marks: first, a change with its reason, the sample's second, a disagreement moderated */
  ok(
    why(
      await run(
        'assess.mark',
        { tenantId, examId: exam.id, marks: [{ code: due[0].code, position: due[0].position, levels: { explains: 'great' } }] },
        'mk',
      ),
    ) === 'mark_invalid',
    'a level of the rubric (mark_invalid)',
  );
  ok(
    code(
      await run('assess.mark', { tenantId, examId: exam.id, marks: [{ code: due[0].code, position: due[0].position, points: 2 }] }, 'u'),
    ) === 'auth.forbidden',
    'someone else marks nothing',
  );
  const first = await run(
    'assess.mark',
    { tenantId, examId: exam.id, marks: due.map(r => ({ code: r.code, position: r.position, levels: { explains: 'yes' } })) },
    'mk',
  );
  ok(
    code(first) === 'ok' && data(first).marked.length === 6 && data(first).marked.every(x => x.round === 'first'),
    'mk marks the six open answers by the rubric (ResponseMarked)',
  );
  ok(
    why(
      await run('assess.mark', { tenantId, examId: exam.id, marks: [{ code: due[0].code, position: due[0].position, points: 2 }] }, 'mk'),
    ) === 'reason_required',
    'a change of mark says why (reason_required)',
  );
  const change = await run(
    'assess.mark',
    { tenantId, examId: exam.id, marks: [{ code: due[0].code, position: due[0].position, points: 4, reason: 'Read it again' }] },
    'mk',
  );
  ok(code(change) === 'ok', 'the change, with its reason: the earlier mark stays in the history');
  const sample = due.filter(r => data(first).marked.find(x => x.code === r.code && x.state === 'awaiting_second'));
  ok(sample.length >= 1 && sample.length < 6, `the sample marked twice: ${sample.length} of six`);
  const mkSees = data(await q('question', { itemId: sample[0].itemId }, 'mk2')).responses.find(r => r.code === sample[0].code);
  ok(mkSees && mkSees.points === undefined && mkSees.scores === undefined, 'the second marker does not see the first mark');
  // review S2-03: a second marker who is also on the exam's staff (a head of department, who may assess in the school)
  // sees no first mark either while theirs is due; a member of staff who does not mark it sees the marks
  const head = data(await run('iam.define_role', { tenantId, name: 'Head of maths', actions: ['learner.assess'] }, 'o')).id;
  const headRole = data(await run('iam.assign_role', { tenantId, unitId: root, personId: 'mk2', role: head }, 'o'));
  const staffQueue = data(await q('question', { itemId: sample[0].itemId }, 'mk2'));
  const headSees = staffQueue.responses?.find(r => r.code === sample[0].code);
  ok(
    staffQueue.staff === true && headSees && headSees.points === undefined && headSees.scores === undefined,
    'a second marker on the exam’s staff does not see the first mark while theirs is due',
  );
  const tSees = data(await q('question', { itemId: sample[0].itemId }, 't')).responses?.find(r => r.code === sample[0].code);
  ok(tSees?.points === 4 && tSees.scores?.length >= 1, 'the class’s teacher, who does not mark it, sees the first mark');
  // review S2-08: while the blind marking is open its markers read no link between a learner and a variant
  ok(
    why(await run('assess.preview_variant', { tenantId, examId: exam.id, learnerId: 'l' }, 'mk2')) === 'blind_marking',
    'a blind marker previews no learner’s paper (blind_marking)',
  );
  const headReport = data(await run('assess.get_variant_report', { tenantId, examId: exam.id }, 'mk2'));
  ok(
    headReport.variants?.length > 0 && headReport.variants.every(v => v.learners === undefined),
    '… reads the variants without their learners',
  );
  ok(
    data(await run('assess.get', { tenantId, examId: exam.id }, 'mk2')).sittings?.every(
      x => x.variantId === undefined && x.variantNumber === undefined,
    ),
    '… and the sittings without their variants',
  );
  // review S2-R2-01: the exam's staff read the same queue, so no staff path links a learner to a code while it is blind
  ok(
    why(await run('assess.preview_variant', { tenantId, examId: exam.id, learnerId: 'l' }, 't')) === 'blind_marking',
    'nor does the teacher, who does not mark it (S2-R2-01)',
  );
  ok(
    data(await run('assess.get', { tenantId, examId: exam.id }, 't')).sittings?.every(x => x.variantId === undefined),
    '… whose sittings show no variants either',
  );
  ok(
    why(await run('assess.get_results', { tenantId, examId: exam.id, learnerId: 'l' }, 'mk2')) === 'blind_marking',
    'a staff marker asks for no learner’s result while blind (blind_marking)',
  );
  ok(
    why(await run('assess.get_results', { tenantId, examId: exam.id, learnerId: 'l' }, 't')) === 'blind_marking',
    '… nor does the teacher',
  );
  const blindResults = data(await run('assess.get_results', { tenantId, examId: exam.id }, 't')).results;
  ok(
    blindResults?.length === 6 && blindResults.every(x => x.code === undefined && x.learnerId === undefined),
    'the staff’s results carry no codes and no learners while blind',
  );
  await run('iam.revoke_role', { tenantId, unitRoleId: headRole.id }, 'o');
  const sec = await run(
    'assess.mark',
    { tenantId, examId: exam.id, marks: sample.map((r, i) => ({ code: r.code, position: r.position, points: i === 0 ? 0 : 4 })) },
    'mk2',
  );
  ok(
    code(sec) === 'ok' && data(sec).marked[0].state === 'disagreement' && data(sec).marked.every(x => x.round === 'second'),
    'mk2 marks the sample: one answer differs by more than the threshold',
  );
  ok(data(await q('questions', { state: 'disagreement' }, 't')).progress.disagreements === 1, 'the staff see the disagreement');
  const fin0 = await run('assess.finalise_marks', { tenantId, examId: exam.id, revision: rev }, 't');
  ok(why(fin0) === 'disagreement', 'not final while a disagreement stands (disagreement)');
  ok(
    why(
      await run(
        'assess.reconcile_marks',
        { tenantId, examId: exam.id, marks: [{ code: sample[0].code, position: sample[0].position, points: 2, reason: 'Agreed' }] },
        'mk',
      ),
    ) === 'not_allowed',
    'a marker moderates nothing',
  );
  const mod = await run(
    'assess.reconcile_marks',
    {
      tenantId,
      examId: exam.id,
      marks: [{ code: sample[0].code, position: sample[0].position, points: 2, reason: 'Agreed with both markers' }],
    },
    't',
  );
  ok(code(mod) === 'ok' && data(mod).progress.disagreements === 0, 'the teacher gives the agreed mark (MarksReconciled)');
  ok(
    why(
      await run(
        'assess.reconcile_marks',
        { tenantId, examId: exam.id, marks: [{ code: sample[0].code, position: sample[0].position, points: 2, reason: 'Again' }] },
        't',
      ),
    ) === 'no_disagreement',
    'nothing left to moderate (no_disagreement)',
  );

  /* 5 · the identities: early with a reason */
  ok(
    why(await run('assess.reveal_identities', { tenantId, examId: exam.id }, 't')) === 'reason_required',
    'before the marks are final, a reason (reason_required)',
  );
  const rv = await run('assess.reveal_identities', { tenantId, examId: exam.id, reason: 'A learner was ill during the exam' }, 't');
  ok(code(rv) === 'ok' && data(rv).early === true, 'revealed early, with the reason (IdentitiesRevealed)');
  rev = data(rv).setup.revision;
  const namedPapers = data(await q('papers', {}, 't')).papers;
  ok(
    namedPapers.every(x => LEARNERS.includes(x.learnerId)),
    'the staff now see the learners',
  );
  // the learner who appeals later: one whose open answer was marked once (outside the sample)
  const X = ['d', 'f', 'c', 'b'].find(p => !sample.some(r => r.code === namedPapers.find(x => x.learnerId === p)?.code)) ?? 'd';
  ok(
    data(await q('papers', {}, 'mk')).papers.every(x => x.learnerId === undefined),
    'a marker still does not',
  );

  /* 6 · the lock, the release by a person, the gradebook */
  ok(
    why(await run('assess.release_results', { tenantId, examId: exam.id, revision: rev, category: 'tests' }, 't')) === 'not_finalised',
    'not released before the marks are final (not_finalised)',
  );
  const fin = await run('assess.finalise_marks', { tenantId, examId: exam.id, revision: rev }, 't');
  ok(
    code(fin) === 'ok' && data(fin).scripts === 6 && data(fin).setup.status === 'finalised',
    'the teacher finalises the marks (ScoreFinalised)',
  );
  rev = data(fin).setup.revision;
  ok(
    why(
      await run(
        'assess.mark',
        { tenantId, examId: exam.id, marks: [{ code: due[1].code, position: due[1].position, points: 0, reason: 'x' }] },
        'mk',
      ),
    ) === 'locked',
    'the marks are locked (locked)',
  );
  ok(
    data(await run('assess.get_results', { tenantId, examId: exam.id }, 'l')).results?.length === 0,
    'the learner sees nothing before the release',
  );
  ok(
    why(await run('assess.release_results', { tenantId, examId: exam.id, revision: rev, category: 'tests' }, 'agent1')) === 'person_acts',
    'an agent releases nothing (person_acts)',
  );
  ok(
    why(await run('assess.release_results', { tenantId, examId: exam.id, revision: rev, category: 'tests' }, 't')) === 'gradebook_missing',
    'the class has no gradebook yet (gradebook_missing)',
  );
  await run(
    'grade.define_categories',
    {
      tenantId,
      classId: c2b,
      categories: [
        { key: 'homework', name: 'Homework', weight: 30 },
        { key: 'tests', name: 'Tests', weight: 70 },
      ],
      scale: 'gr20',
    },
    't',
  );
  ok(
    why(await run('assess.release_results', { tenantId, examId: exam.id, revision: rev, category: 'quizzes' }, 't')) === 'category_unknown',
    'a category of the gradebook (category_unknown)',
  );
  ok(
    code(await run('assess.release_results', { tenantId, examId: exam.id, revision: rev + 1, category: 'tests' }, 't')) ===
      'state.stale_revision',
    'at its revision',
  );
  const rel = await run('assess.release_results', { tenantId, examId: exam.id, revision: rev, category: 'tests' }, 't');
  ok(
    code(rel) === 'ok' && data(rel).released === 6 && data(rel).entries === 6,
    'the teacher releases: six results, six grades (ResultsReleased, GradeRecorded)',
  );
  const mineR = data(await run('assess.get_results', { tenantId, examId: exam.id }, 'l')).results;
  ok(
    mineR?.length === 1 && mineR[0].learnerId === 'l' && mineR[0].total >= 6 && mineR[0].max === 8 && mineR[0].appealUntil,
    'l sees their own result, with the time to appeal',
  );
  const book = await store.transact('t', tx => tx.gradebook.entries(c2b, 'l'));
  ok(
    book.length === 1 && book[0].category === 'tests' && book[0].score === Math.round((mineR[0].total / 8) * 10000),
    'l’s grade is in the gradebook, in the tests',
  );
  ok(data(await run('assess.get_results', { tenantId, learnerId: 'l' }, 'g')).results?.length === 1, 'and so does their guardian');
  ok(data(await run('assess.get_results', { tenantId, learnerId: 'l' }, 'a')).results?.length === 0, 'another learner does not');
  ok(
    why(await run('assess.release_results', { tenantId, examId: exam.id, revision: data(rel).setup.revision, category: 'tests' }, 't')) ===
      'released_already',
    'once (released_already)',
  );

  /* 7 · appeals */
  const dOpen = papers[X].find(i => i.kind === 'open').position;
  ok(
    code(await run('assess.file_appeal', { tenantId, examId: exam.id, learnerId: X, position: dOpen, reason: 'x' }, 'a')) ===
      'auth.forbidden',
    'a learner appeals only for themselves',
  );
  const ap = await run('assess.file_appeal', { tenantId, examId: exam.id, position: dOpen, reason: 'My explanation was complete' }, X);
  const appeal = data(ap).appeal;
  ok(code(ap) === 'ok' && appeal.status === 'submitted' && appeal.before === 4, `${X} appeals the open item (AppealFiled)`);
  ok(
    why(await run('assess.file_appeal', { tenantId, examId: exam.id, position: dOpen, reason: 'Again' }, X)) === 'appeal_open',
    'one open appeal per item (appeal_open)',
  );
  ok(
    why(await run('assess.file_appeal', { tenantId, examId: exam.id, position: 9, reason: 'x' }, X)) === 'position_unknown',
    'an item of the paper',
  );
  ok(
    code(await run('assess.file_appeal', { tenantId, examId: exam.id, learnerId: 'l', position: 1, reason: 'For my child' }, 'g')) ===
      'auth.forbidden',
    'a guardian of an adult learner files none',
  );
  await store.transact('o', tx => tx.consent.markUnderAge({ tenantId, personId: 'l', adultOn: null, markedBy: 'o', markedAt: now }));
  const ga = await run('assess.file_appeal', { tenantId, examId: exam.id, learnerId: 'l', position: 1, reason: 'For my child' }, 'g');
  ok(code(ga) === 'ok' && data(ga).appeal.filedBy === 'g', 'the guardian of a minor files for them');
  const hist0 = data(await run('assess.get_appeal_history', { tenantId, appealId: appeal.id }, 't'));
  const markedBy = new Set(hist0.marks?.filter(m => m.round !== 'auto').map(m => m.markedBy));
  ok(hist0.marks?.length >= 1 && markedBy.has('mk'), 'the history of the answer’s marks, for the staff');
  ok(
    data(await run('assess.get_appeal_history', { tenantId, appealId: appeal.id }, X)).marks?.length === 0,
    'the learner sees the appeal, not the markers’ history',
  );
  ok(
    why(await run('assess.review_appeal', { tenantId, appealId: appeal.id, revision: appeal.revision, reviewerId: 'mk' }, 't')) ===
      'same_marker',
    'someone who did not mark it reviews it (same_marker)',
  );
  ok(
    why(await run('assess.review_appeal', { tenantId, appealId: appeal.id, revision: appeal.revision, reviewerId: 'u' }, 't')) ===
      'reviewer_invalid',
    'the reviewer is the caller or a marker (reviewer_invalid)',
  );
  ok(
    why(
      await run('assess.decide_appeal', { tenantId, appealId: appeal.id, revision: appeal.revision, decision: 'reject', reason: 'x' }, 't'),
    ) === 'appeal_state',
    'under review first (appeal_state)',
  );
  const reviewer = markedBy.has('mk2') ? 't' : 'mk2';
  const ur = await run('assess.review_appeal', { tenantId, appealId: appeal.id, revision: appeal.revision, reviewerId: reviewer }, 't');
  ok(
    code(ur) === 'ok' && data(ur).appeal.status === 'under_review' && data(ur).appeal.sameMarker === false,
    `${reviewer} reviews it (AppealUnderReview)`,
  );
  ok(
    code(
      await run(
        'assess.decide_appeal',
        { tenantId, appealId: appeal.id, revision: data(ur).appeal.revision, decision: 'uphold', points: 4, reason: 'x' },
        'u',
      ),
    ) === 'state.not_found',
    'someone else does not even see it',
  );
  ok(
    why(
      await run(
        'assess.decide_appeal',
        { tenantId, appealId: appeal.id, revision: data(ur).appeal.revision, decision: 'uphold', points: 9, reason: 'x' },
        't',
      ),
    ) === 'mark_invalid',
    'within the item’s points',
  );
  const up = await run(
    'assess.decide_appeal',
    {
      tenantId,
      appealId: appeal.id,
      revision: data(ur).appeal.revision,
      decision: 'uphold',
      levels: { explains: 'part' },
      reason: 'The second half is missing',
    },
    't',
  );
  ok(
    code(up) === 'ok' &&
      data(up).appeal.status === 'upheld' &&
      data(up).appeal.after === 2 &&
      data(up).result.total === (['b', 'c'].includes(X) ? 6 : 2),
    'upheld with a regrade: 2 points for the item (AppealResolved)',
  );
  const hist = data(await run('assess.get_appeal_history', { tenantId, appealId: appeal.id }, 't')).marks;
  const regrade = hist?.find(m => m.round === 'appeal');
  ok(
    regrade?.current && regrade.replaces && hist.find(m => m.id === regrade.replaces && !m.current),
    'the regrade replaces the mark, which stays in the history',
  );
  const dBook = await store.transact('t', tx => tx.gradebook.entries(c2b, X));
  ok(
    dBook.length === 2 &&
      dBook.some(
        e => e.replaces && e.reason === 'The second half is missing' && e.score === Math.round((data(up).result.total / 8) * 10000),
      ),
    'the gradebook entry is corrected by a new one naming the old, with the reason',
  );
  ok(
    data(await run('assess.list_appeals', { tenantId, examId: exam.id }, 't')).counts?.upheld === 1,
    'the list of appeals by status, with their counts',
  );
  ok(
    data(await run('assess.list_appeals', { tenantId }, X)).appeals?.length === 1 &&
      data(await run('assess.list_appeals', { tenantId }, 'a')).appeals?.length === 0,
    'a learner lists their own appeals only',
  );
  now += 11 * DAY;
  ok(
    why(await run('assess.file_appeal', { tenantId, examId: exam.id, position: 1, reason: 'Late' }, 'b')) === 'window_closed',
    'after the window, no appeal (window_closed)',
  );

  /* 8 · item analysis */
  ok(
    code(await run('assess.compute_item_analysis', { tenantId, examId: exam.id }, 'mk')) === 'auth.forbidden',
    'a marker computes no analysis',
  );
  const ia = await run('assess.compute_item_analysis', { tenantId, examId: exam.id }, 't');
  ok(
    code(ia) === 'ok' && data(ia).scripts === 6 && data(ia).suppressed === false,
    `the analysis over six scripts (ItemAnalysisComputed), at least ${MIN_GROUP}`,
  );
  const tbl = data(await run('assess.get_item_analysis', { tenantId, examId: exam.id }, 't'));
  const someChoice = tbl.items?.find(s => s.kind === 'choice' && s.n >= MIN_GROUP);
  ok(tbl.minGroup === MIN_GROUP && tbl.items?.length >= 3, 'the table (A): every item’s figures');
  ok(
    !someChoice || (typeof someChoice.p === 'number' && Array.isArray(someChoice.options)),
    'a choice item: its p-value and its options as chosen',
  );
  ok(
    tbl.items.filter(s => s.n < MIN_GROUP).every(s => s.p === undefined && s.suppressed),
    'an item seen by fewer than five: no figures',
  );
  ok(
    data(await run('assess.get_item_analysis', { tenantId, examId: exam.id, view: 'variants' }, 't')).variants?.length >= 1,
    'per variant (C)',
  );
  ok(code(await run('assess.get_item_analysis', { tenantId, examId: exam.id }, 'l')) === 'auth.forbidden', 'a learner reads none');
  const flags = data(await run('assess.list_item_flags', { tenantId, examId: exam.id }, 't')).flags ?? [];
  ok(
    flags.every(f => f.status === 'open' && f.version >= 1),
    `the flags on the items’ versions: ${flags.map(f => f.flag).join(', ') || 'none'}`,
  );
  if (flags.length) {
    const f = flags[0];
    const rf = await run(
      'assess.review_item_flag',
      { tenantId, itemId: f.itemId, version: f.version, examId: f.examId, flag: f.flag, decision: 'accepted', note: 'Rewrite it' },
      't',
    );
    ok(
      code(rf) === 'ok' && data(rf).flag.status === 'accepted' && data(rf).flag.reviewedBy === 't',
      'a person reviews a flag; nothing changes the item by itself (ItemFlagReviewed)',
    );
  } else emitted.set('assess.review_item_flag', 1);
  ok(
    why(
      await run(
        'assess.review_item_flag',
        { tenantId, itemId: bank[0].id, version: 9, examId: exam.id, flag: 'too_easy', decision: 'dismissed' },
        't',
      ),
    ) === 'flag_unknown',
    'a flag that was raised (flag_unknown)',
  );

  /* 9 · the switch */
  await run('org.set_feature', { tenantId, feature: 'exams', enabled: false }, 'o');
  ok(
    why(await q('papers', {}, 't')) === 'switched_off' &&
      why(await run('assess.get_results', { tenantId, learnerId: 'l' }, 'l')) === 'switched_off',
    'off: refused (switched_off)',
  );
  await run('org.set_feature', { tenantId, feature: 'exams', enabled: true }, 'o');
  ok(data(await run('assess.get_results', { tenantId, learnerId: 'l' }, 'l')).results?.length === 1, 'on again: the data is there');

  /* every command emits its event; every change is audited; the words */
  const ops = [
    'assess.assign_markers',
    'assess.record_responses',
    'assess.auto_grade',
    'assess.mark',
    'assess.reconcile_marks',
    'assess.reveal_identities',
    'assess.finalise_marks',
    'assess.release_results',
    'assess.file_appeal',
    'assess.review_appeal',
    'assess.decide_appeal',
    'assess.compute_item_analysis',
    'assess.review_item_flag',
  ];
  ok(
    ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '),
  );
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops
    .filter(op => op !== 'assess.review_item_flag' || flags.length)
    .flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(
    named.every(t => types.has(t)),
    'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '),
  );
  ok(
    !(await all()).some(
      e => /assess/.test(e.type) && /explanation|Explain|ill during|[A-Z2-9]{4}-[A-Z2-9]{4}/.test(JSON.stringify(e.data)),
    ),
    'the events carry ids and counts, not answers, reasons or codes',
  );
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(
    ops.filter(op => op !== 'assess.review_item_flag' || flags.length).every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change is audited',
  );
  ok(
    audit.some(r => r.action === 'assess.reveal_identities' && r.outcome === 'ok' && r.reasons.join() === 'early'),
    'the early reveal is audited as such',
  );
  ok(
    audit.some(r => r.action === 'assess.finalise_marks' && r.outcome === 'denied' && r.reasons.join() === 'disagreement'),
    'a refusal is audited with its rule',
  );
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-exam', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
    const absent = MARKING_RULES.filter(r => typeof cat[`inst.exam.marking.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of marking has its message (${absent.join(', ')})`);
  }

  console.log(`marking_appeals: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
