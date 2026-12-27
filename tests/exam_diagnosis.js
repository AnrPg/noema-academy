#!/usr/bin/env node
// Gate of plan LX-EXAM (docs/adr/090): the diagnosis after an exam's score is final, over the operation bus, in memory.
// Nothing runs before the scores are final (no diagnosis, no probe, no help: rule not_final) and nothing changes a mark;
// once a person released the results (S1-MARK's marking, run here for real: responses recorded, marked by the key and by
// a person, finalised, released into the gradebook; read through the MarkingExtension of the narrow port), each learner's final responses give a diagnosis per learning outcome: the independent and the supported
// performance apart (only independent evidence decides the state), misconceptions from the distractors chosen (tagged in
// the exam's diagnosis map; one isomorph family is weak, two moderate), rubric criteria linked to outcomes; the report in
// two columns (A), the class (B) and one outcome (C), with suggestions of next work for the teacher only. The learner and
// their guardians see it only once a person approved it (an agent never approves); the learner's own read carries the
// events their learning log takes when their share contract lets them through. A regrade finalises again: the old
// diagnosis is stale, approval is refused until it is made again, and a changed one is withdrawn from the learner. The
// tenant's switch `exam_diagnosis`. Every command emits its event and is audited; every refusal rule has its words in
// five languages.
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
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleExamDiagnosisOperations } = await src('features/assessment/application/postfinal/diagnosis.ts');
  const { handleGradebookOperations } = await src('features/gradebook/application/gradebook.ts');
  const { handleMarkingOperations } = await src('features/assessment/application/marking.ts');
  const { examFinalResults } = await src('adapters/exam-results/final-results.ts');
  const { markingExtension } = await src('adapters/exam-results/marking.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { DIAGNOSIS_RULES } = await src('contracts/exam-diagnosis.ts');
  const { DEFAULT_DELIVERY } = await src('contracts/exams.ts');

  let now = Date.UTC(2027, 2, 18, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };

  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleShareOperations(bus, deps);
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleGradebookOperations(bus, deps);
  handleMarkingOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  // S1-MARK's release and final responses, as the composition root wires them (src/composition/api.ts)
  handleExamDiagnosisOperations(bus, { ...deps, results: examFinalResults(markingExtension) });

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
  const data = r => (r.ok ? r.value.data : (console.log('   ↳', r.error.code, JSON.stringify(r.error.params ?? {})), {}));
  const types = async () => (await outbox.pending(100000)).map(r => r.event.type);

  /* a school: o owns it; t teaches 7A (learners l — g is l's guardian — a and b), u teaches another class */
  const tenantId = 'tn_lyceum7';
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
    ['g', 'guardian'],
    ['agent1', 'teacher'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const c7a = data(await run('class.create_space', { tenantId, title: '7A maths' }, 't')).id;
  await run('class.create_space', { tenantId, title: '7B maths' }, 'u');
  const inv = data(await run('enrol.create_invitation', { tenantId, role: 'learner', classId: c7a }, 't'));
  const enrol = {};
  for (const p of ['l', 'a', 'b']) enrol[p] = data(await run('enrol.accept_invitation', { code: inv.code }, p)).enrolmentId;
  await store.transact('o', tx =>
    tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: now }),
  );
  // l shares graded work in maths with the class (the share contract of E1-SHARE)
  await run('iam.record_consent', { tenantId, learnerId: 'l', purpose: 'learning_data', textVersion: 'learning_data@2027-02-01' }, 'l');
  const terms = { subjects: ['math'], types: ['tutor.exercise_graded'], detail: 'raw', from: '2027-02-01T00:00:00Z' };
  const sc = data(await run('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: enrol.l, terms }, 't'));
  ok(
    code(await run('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, 'l')) === 'ok',
    'setup: l shares graded maths with 7A',
  );

  /* the school's outcomes (PD2-PLAN), an item mapped to one, and an exam of S1-ASM (bank, variants, sittings) */
  const LO1 = 'lo_addfracs1';
  const LO2 = 'lo_ratios001';
  const LO3 = 'lo_explains1';
  await store.transact('o', async tx => {
    for (const [id, text] of [
      [LO1, 'Add fractions with different denominators'],
      [LO2, 'Simplify a ratio'],
      [LO3, 'Explain a method in words'],
    ])
      await tx.plans.addOutcome({
        id,
        tenantId,
        frameworkId: null,
        code: id.slice(3, 6),
        text,
        lang: 'en',
        subject: 'math',
        taxonomy: null,
        levels: [],
        release: null,
        madeBy: 'o',
        madeAt: now,
      });
    await tx.plans.addMap({
      id: 'om_fracprac',
      tenantId,
      outcomeId: LO1,
      kind: 'item',
      subject: 'math',
      item: 'fractions-common-denominator',
      target: null,
      madeBy: 'o',
      madeAt: now,
    });
  });
  const EX = 'ex_fracexam1';
  const content = (kind, outcomes, options = [], key = '') => ({
    kind,
    stem: 'Work it out.',
    options,
    key,
    points: 2,
    outcomes,
    levels: [{ dimension: 'cognitive-process', value: 'apply' }],
    difficulty: 2,
    params: [],
    tags: [],
  });
  const ITEMS = [
    ['xi_frac0001', content('choice', [LO1], ['5/6', '2/5', '1/5'], '0'), 'fa'],
    ['xi_frac0002', content('choice', [LO1], ['3/5', '7/12', '2/9'], '1'), 'fb'],
    ['xi_frac0003', content('short', [LO1]), 'fc'],
    ['xi_ratio001', content('short', [LO2]), 'fd'],
  ];
  const rubric = [
    {
      id: 'method',
      title: 'Explains the method',
      levels: [
        { id: 'no', label: 'Not yet', points: 0, description: '' },
        { id: 'yes', label: 'Clearly', points: 2, description: '' },
      ],
    },
  ];
  await store.transact('t', async tx => {
    for (const [id, c, family] of ITEMS)
      await tx.exams.addItem(
        {
          id,
          tenantId,
          unitId: null,
          sharedWith: [],
          family,
          status: 'active',
          version: 1,
          createdBy: 't',
          createdAt: now,
          updatedBy: 't',
          updatedAt: now,
        },
        { tenantId, itemId: id, version: 1, content: c, madeBy: 't', madeAt: now },
      );
    await tx.exams.createExam(
      {
        id: EX,
        tenantId,
        termId: 'cp_springterm',
        classId: c7a,
        unitId: null,
        title: 'Fractions test',
        kind: 'written',
        measures: ['calculation'],
        minutes: 45,
        day: null,
        starts: null,
        startsAt: null,
        timeZone: null,
        rooms: [],
        reservations: [],
        status: 'scheduled',
        createdBy: 't',
        createdAt: now,
        updatedBy: 't',
        updatedAt: now,
        revision: 1,
      },
      {
        tenantId,
        examId: EX,
        classId: c7a,
        unitId: null,
        blueprint: null,
        delivery: DEFAULT_DELIVERY,
        rubric,
        seed: 'seed-frac-0001',
        generation: 1,
        updatedBy: 't',
        updatedAt: now,
        revision: 1,
      },
    );
    await tx.exams.replaceVariants(
      tenantId,
      EX,
      ['l', 'a', 'b'].map((p, i) => ({
        id: `xv_frac000${i + 1}`,
        tenantId,
        examId: EX,
        classId: c7a,
        unitId: null,
        generation: 1,
        number: i + 1,
        seed: `seed-frac-0001|learner|${p}`,
        items: ITEMS.map(([itemId, c, family]) => ({
          itemId,
          version: 1,
          outcomeId: c.outcomes[0],
          level: 'apply',
          difficulty: 2,
          points: 2,
          family,
          values: {},
          order: [0, 1, 2],
        })),
        difficulty: 200,
        points: 8,
        generatedBy: 't',
        generatedAt: now,
      })),
    );
    for (const [i, p] of ['l', 'a', 'b'].entries())
      await tx.exams.saveSitting(
        {
          tenantId,
          examId: EX,
          classId: c7a,
          unitId: null,
          learnerId: p,
          variantId: `xv_frac000${i + 1}`,
          minutes: 45,
          roomId: null,
          accommodationsSealed: null,
          accommodated: p === 'b',
          comparable: p !== 'b',
          pending: false,
          oralCheck: false,
          status: 'done',
          oralStartedAt: null,
          updatedBy: 't',
          updatedAt: now,
          revision: 1,
        },
        0,
      );
  });
  const marksBefore = JSON.stringify(
    await store.transact('t', async tx => [await tx.exams.sittings(tenantId, EX), await tx.exams.marks(tenantId, EX)]),
  );
  // S1-MARK's marking: the answers recorded, the choices marked by the key, the short answers by the teacher (the release
  // comes later). Positions follow ITEMS; a choice is a position in the variant's order (here the original order).
  const want = {
    // l adds the denominators twice (two families), gets the short one and the ratio right
    l: [{ choices: [1] }, { choices: [0] }, 2, 2],
    // a: fractions right, the ratio wrong
    a: [{ choices: [0] }, { choices: [1] }, 2, 0],
    // b sat with a reader in a test of reading (an accommodation that changes what is measured: every response is supported)
    b: [{ choices: [0] }, { choices: [1] }, 0, 2],
  };
  const setupM = await run('assess.assign_markers', { tenantId, examId: EX, blind: false, markers: ['t'] }, 't');
  ok(code(setupM) === 'ok' && data(setupM).scripts === 3, 'S1-MARK: the marking is set up, three scripts');
  const answers = Object.entries(want).flatMap(([learnerId, xs]) =>
    xs.map((x, i) => ({ learnerId, position: i + 1, answer: typeof x === 'number' ? { text: `my answer ${learnerId}${i}` } : x })),
  );
  ok(code(await run('assess.record_responses', { tenantId, examId: EX, responses: answers }, 't')) === 'ok', 'S1-MARK: the answers recorded');
  ok(code(await run('assess.auto_grade', { tenantId, examId: EX }, 't')) === 'ok', 'S1-MARK: the choices marked by the key');
  const queue = [];
  for (const [itemId] of ITEMS.slice(2))
    queue.push(...(data(await run('assess.get_marking_queue', { tenantId, examId: EX, view: 'question', itemId }, 't')).responses ?? []));
  const given = queue.map(x => ({ code: x.code, position: x.position, points: want[x.learnerId][x.position - 1] }));
  ok(
    given.length === 6 && code(await run('assess.mark', { tenantId, examId: EX, marks: given }, 't')) === 'ok',
    'S1-MARK: the teacher marks the six short answers',
  );
  const marking = () => store.transact('t', tx => tx.marking.setup(tenantId, EX));

  /* 1 · the diagnosis map (any time) */
  const map = (over, asker = 't') => run('assess.set_diagnosis_map', { tenantId, examId: EX, ...over }, asker);
  const D = (itemId, option, misconception = 'adds-denominators', extra = {}) => ({ itemId, version: 1, option, misconception, ...extra });
  ok(why(await map({ distractors: [D('xi_nosuchitm', 1)] })) === 'item_unknown', 'a distractor of an item of the bank (item_unknown)');
  ok(why(await map({ distractors: [D('xi_frac0001', 0)] })) === 'option_unknown', 'the right option is no distractor (option_unknown)');
  ok(why(await map({ distractors: [D('xi_frac0003', 1)] })) === 'option_unknown', 'a distractor of a choice item');
  ok(
    why(await map({ distractors: [D('xi_frac0001', 1, 'x', { subtype: 'item_defect' })] })) === 'subtype_unknown',
    'a learner’s error of the ontology (subtype_unknown)',
  );
  ok(
    why(await map({ criteria: [{ criterion: 'nosuch', outcomes: [LO3] }] })) === 'criterion_unknown',
    'a criterion of the exam’s rubric (criterion_unknown)',
  );
  ok(
    why(await map({ criteria: [{ criterion: 'method', outcomes: ['lo_nosuchone'] }] })) === 'outcome_unknown',
    'linked to the school’s outcomes (outcome_unknown)',
  );
  ok(
    code(await map({ distractors: [] }, 'u')) === 'auth.forbidden' && code(await map({ distractors: [] }, 'l')) === 'auth.forbidden',
    'another class’s teacher and a learner set no map',
  );
  ok(why(await map({ distractors: [] }, 'agent1')) === 'person_acts', 'an agent sets none: people only');
  const set = await map({
    distractors: [
      D('xi_frac0001', 1, 'adds-denominators', { subtype: 'surface_feature_anchoring' }),
      D('xi_frac0001', 2, 'multiplies-across'),
      D('xi_frac0002', 0),
    ],
    criteria: [{ criterion: 'method', outcomes: [LO3] }],
    revision: 0,
  });
  ok(
    code(set) === 'ok' && data(set).revision === 1 && data(set).distractors.length === 3,
    'the teacher tags three distractors and links a criterion (DiagnosisMapSet)',
  );
  ok(code(await map({ revision: 0 })) === 'state.stale_revision', 'at its revision');

  /* 2 · nothing before the score is final */
  const typesBefore = (await types()).length;
  ok(
    why(await run('assess.diagnose', { tenantId, examId: EX }, 't')) === 'not_final',
    'no diagnosis before the scores are final (not_final)',
  );
  ok(why(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'class' }, 't')) === 'not_final', 'no view of it either');
  ok(
    why(await run('assess.approve_diagnosis', { tenantId, examId: EX, learners: [{ learnerId: 'l' }] }, 't')) === 'not_final',
    'nothing to approve',
  );
  ok(
    code(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l')) === 'state.not_found',
    'a learner finds nothing: no probe, no help, no hint of it',
  );
  ok((await types()).length === typesBefore, 'and no event left');
  const fin = await run('assess.finalise_marks', { tenantId, examId: EX, revision: (await marking()).revision }, 't');
  ok(code(fin) === 'ok', 'S1-MARK: the marks are finalised (locked)');
  ok(
    why(await run('assess.diagnose', { tenantId, examId: EX }, 't')) === 'not_final',
    'finalised is not yet final for the diagnosis: a person releases the results first',
  );

  /* 3 · released by a person: the diagnosis, which never changes a mark */
  await run(
    'grade.define_categories',
    { tenantId, classId: c7a, categories: [{ key: 'tests', name: 'Tests', weight: 100 }], scale: 'gr20' },
    't',
  );
  const rel = await run('assess.release_results', { tenantId, examId: EX, revision: (await marking()).revision, category: 'tests' }, 't');
  ok(code(rel) === 'ok' && data(rel).released === 3, 'S1-MARK: the teacher releases the results (ResultsReleased)');
  now += 60_000;
  // the oral part of the written exam: a criterion level for l (sheet exam: S1-ASM's marks)
  await store.transact('t', tx =>
    tx.exams.saveMark({
      tenantId,
      examId: EX,
      classId: c7a,
      unitId: null,
      learnerId: 'l',
      sheet: 'exam',
      criterion: 'method',
      level: 'yes',
      points: 2,
      note: '',
      markedBy: 't',
      markedAt: now,
      recordedAt: now,
    }),
  );
  const marksNow = JSON.stringify(
    await store.transact('t', async tx => [await tx.exams.sittings(tenantId, EX), await tx.exams.marks(tenantId, EX)]),
  );
  ok(code(await run('assess.diagnose', { tenantId, examId: EX }, 'u')) === 'auth.forbidden', 'another class’s teacher diagnoses nobody');
  ok(why(await run('assess.diagnose', { tenantId, examId: EX }, 'agent1')) === 'person_acts', 'an agent runs none');
  ok(
    why(await run('assess.diagnose', { tenantId, examId: EX, learnerIds: ['zz'] }, 't')) === 'not_a_learner',
    'a learner with final results (not_a_learner)',
  );
  const dg = await run('assess.diagnose', { tenantId, examId: EX }, 't');
  ok(
    code(dg) === 'ok' && data(dg).diagnosed === 3 && data(dg).round === 1 && data(dg).learners.every(x => x.status === 'draft'),
    'diagnosed: three drafts from round 1 (ExamDiagnosed)',
  );
  ok(
    JSON.stringify(await store.transact('t', async tx => [await tx.exams.sittings(tenantId, EX), await tx.exams.marks(tenantId, EX)])) ===
      marksNow,
    'no sitting and no mark changed',
  );
  ok(marksBefore !== marksNow, '(the oral mark above was S1-ASM’s own, before)');
  const again = await run('assess.diagnose', { tenantId, examId: EX }, 't');
  ok(data(again).unchanged === 3 && data(again).diagnosed === 0, 'the same results give the same diagnosis: unchanged');

  /* 4 · the views: A (two columns), B (class), C (one outcome) */
  const A = data(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'learner', learnerId: 'l' }, 't'));
  const lFrac = A.report?.outcomes.find(o => o.outcomeId === LO1);
  ok(
    lFrac?.state === 'not_yet' && lFrac.independent.points === 2 && lFrac.independent.max === 6,
    'l on adding fractions: 2 of 6 on their own, not yet',
  );
  ok(
    lFrac?.misconceptions[0]?.misconception === 'adds-denominators' &&
      lFrac.misconceptions[0].support === 'moderate' &&
      lFrac.misconceptions[0].subtype === 'surface_feature_anchoring',
    'the distractors chosen in two families point to adding the denominators (moderate)',
  );
  ok(lFrac?.nextStep === 'replace_misconception', 'next step: replace the misconception');
  ok(
    A.report?.strengths.some(c => c.outcome?.outcomeId === LO2) &&
      A.report.strengths.some(c => c.outcome?.outcomeId === LO3) &&
      A.report.strengths.some(c => c.criterion?.criterion === 'method'),
    'strengths: ratios, explaining (linked criterion at its top level)',
  );
  ok(A.report?.nextSteps.length === 1 && A.report.nextSteps[0].outcome.outcomeId === LO1, 'next steps: adding fractions');
  ok(
    A.suggestions?.some(s => s.kind === 'practice_item' && s.item === 'fractions-common-denominator'),
    'the teacher gets a suggestion of next work (an item mapped to the outcome)',
  );
  ok(
    A.outcomes?.some(o => o.id === LO1 && o.text.startsWith('Add fractions')),
    'with the outcomes’ words',
  );
  const Ab = data(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'learner', learnerId: 'b' }, 't'));
  const bFrac = Ab.report?.outcomes.find(o => o.outcomeId === LO1);
  ok(
    Ab.report?.comparable === false &&
      bFrac?.state === 'no_evidence' &&
      !bFrac.independent &&
      bFrac.supported?.points === 4 &&
      bFrac.nextStep === 'check_again',
    'b (an accommodation that changes what is measured): supported performance shown apart, no state from it, check again',
  );
  const B = data(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'class' }, 't'));
  const sFrac = B.summaries?.find(s => s.outcomeId === LO1);
  ok(
    sFrac?.states.mastered === 1 && sFrac.states.not_yet === 1 && sFrac.states.no_evidence === 1,
    'the class: adding fractions mastered by one, not yet by one, no independent evidence for one',
  );
  ok(
    sFrac?.misconceptions[0]?.misconception === 'adds-denominators' && sFrac.misconceptions[0].supported.join() === 'l',
    'the misconception seen, with whom',
  );
  ok(B.learners?.length === 3 && B.learners.every(x => x.status === 'draft'), 'each learner’s row, drafts');
  const C = data(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'outcome', outcomeId: LO2 }, 't'));
  ok(
    C.summary?.states.mastered === 1 &&
      C.summary.states.not_yet === 1 &&
      C.learners?.find(x => x.learnerId === 'a')?.nextStep === 'teach_again',
    'one outcome across the class: a needs ratios taught again',
  );
  ok(
    why(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'outcome' }, 't')) === 'view_invalid',
    'an outcome is named (view_invalid)',
  );
  ok(
    why(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'class' }, 'u')) === 'view_invalid',
    'another class’s teacher reads no class view',
  );

  /* 5 · a person approves: then the learner and their guardians see it */
  ok(code(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l')) === 'state.not_found', 'a draft is not the learner’s');
  ok(code(await run('assess.get_diagnosis', { tenantId, examId: EX, learnerId: 'l' }, 'g')) === 'state.not_found', 'nor their guardian’s');
  ok(
    why(await run('assess.approve_diagnosis', { tenantId, examId: EX, learners: [{ learnerId: 'l' }] }, 'agent1')) === 'person_acts',
    'an agent approves nothing: nothing reaches a family without a person',
  );
  ok(
    code(await run('assess.approve_diagnosis', { tenantId, examId: EX, learners: [{ learnerId: 'l' }] }, 'l')) === 'auth.forbidden',
    'a learner approves nothing',
  );
  const ap = await run(
    'assess.approve_diagnosis',
    { tenantId, examId: EX, learners: [{ learnerId: 'l', note: 'Look at the bottom numbers again.' }] },
    't',
  );
  ok(code(ap) === 'ok' && data(ap).approved.join() === 'l', 'the teacher approves l’s with a word (ExamDiagnosisApproved)');
  const mine = data(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l'));
  ok(
    mine.report?.status === 'approved' && mine.report.note === 'Look at the bottom numbers again.' && mine.report.strengths.length === 3,
    'l reads their report in two columns, with the teacher’s word',
  );
  ok(
    mine.suggestions === undefined &&
      mine.report.approvedBy === undefined &&
      mine.report.outcomes.every(o => o.misconceptions.every(m => m.positions === undefined)),
    'without the staff’s suggestions and bookkeeping',
  );
  ok(
    mine.logEvents?.length === 3 &&
      mine.logEvents.every(e => e.type === 'tutor.exercise_graded' && e.subject === 'math') &&
      mine.logEvents.find(e => e.item === `exam:${EX}:${LO1}`)?.data.ok === false,
    'their learning log takes graded evidence per outcome (shared maths)',
  );
  const ward = data(await run('assess.get_diagnosis', { tenantId, examId: EX, learnerId: 'l' }, 'g'));
  ok(ward.report?.learnerId === 'l' && ward.logEvents === undefined, 'g reads their ward’s report (their own log takes nothing)');
  ok(
    code(await run('assess.get_diagnosis', { tenantId, examId: EX, learnerId: 'l' }, 'a')) === 'state.not_found',
    'another learner reads nothing of l',
  );
  ok(code(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'a')) === 'state.not_found', 'a’s is still a draft');
  ok(
    why(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'class' }, 'l')) === 'view_invalid',
    'a learner reads no class view',
  );

  /* 6 · a regrade finalises again: l appeals the first item, the teacher upholds it (S1-MARK) */
  now += 60_000;
  const fa = await run('assess.file_appeal', { tenantId, examId: EX, position: 1, reason: 'Both readings of the question work' }, 'l');
  ok(code(fa) === 'ok', 'l appeals the first item (AppealFiled)');
  const rv = await run('assess.review_appeal', { tenantId, appealId: data(fa).appeal.id, revision: data(fa).appeal.revision }, 't');
  const up = await run(
    'assess.decide_appeal',
    { tenantId, appealId: data(fa).appeal.id, revision: data(rv).appeal?.revision, decision: 'uphold', points: 2, reason: 'Fair point' },
    't',
  );
  ok(code(up) === 'ok' && data(up).appeal.status === 'upheld', 'the teacher upholds it: a regrade (AppealResolved)');
  const st = data(await run('assess.get_diagnosis', { tenantId, examId: EX, view: 'learner', learnerId: 'l' }, 't'));
  ok(st.report?.stale === true, 'the teacher sees the diagnosis is stale');
  // review S2-11: l and their guardian no longer read the round-1 report, whose numbers the regrade changed
  ok(code(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l')) === 'state.not_found', 'l reads no report from before the regrade');
  ok(
    why(await run('assess.approve_diagnosis', { tenantId, examId: EX, learners: [{ learnerId: 'a' }] }, 't')) === 'finalisation_moved',
    'an old diagnosis is not approved (finalisation_moved)',
  );
  const re = data(await run('assess.diagnose', { tenantId, examId: EX }, 't'));
  ok(re.round === 2 && re.diagnosed === 3 && re.withdrawn === 1, 'diagnosed again from round 2: l’s approval is withdrawn');
  ok(code(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l')) === 'state.not_found', 'until a person approves the new one');
  ok(
    why(await run('assess.approve_diagnosis', { tenantId, examId: EX, learners: [{ learnerId: 'zz' }] }, 't')) === 'not_diagnosed',
    'a learner without one (not_diagnosed)',
  );
  ok(
    code(await run('assess.approve_diagnosis', { tenantId, examId: EX, learners: [{ learnerId: 'l' }, { learnerId: 'a' }] }, 't')) === 'ok',
    'approved again',
  );
  const l2 = data(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l'));
  ok(
    l2.report?.round === 2 && l2.report.outcomes.find(o => o.outcomeId === LO1)?.independent?.points === 4,
    'l reads round 2: the regraded item counts (4 of 6 on adding fractions)',
  );

  /* 7 · the switch */
  await store.transact('o', tx => tx.features.setSwitch({ tenantId, feature: 'exam_diagnosis', enabled: false, setBy: 'o', setAt: now }));
  ok(
    why(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l')) === 'switched_off' &&
      why(await run('assess.diagnose', { tenantId, examId: EX }, 't')) === 'switched_off',
    'switched off: refused',
  );
  await store.transact('o', tx => tx.features.setSwitch({ tenantId, feature: 'exam_diagnosis', enabled: true, setBy: 'o', setAt: now }));
  ok(data(await run('assess.get_diagnosis', { tenantId, examId: EX }, 'l')).report?.round === 2, 'on again: the data stayed');

  /* events, audit, words */
  const diag = ['assess.set_diagnosis_map', 'assess.diagnose', 'assess.approve_diagnosis'];
  ok(
    diag.every(op => (emitted.get(op) ?? 0) > 0),
    'every command emitted its event: ' + diag.map(op => `${op} ${emitted.get(op) ?? 0}`).join(', '),
  );
  const evs = await types();
  ok(
    ['DiagnosisMapSet', 'ExamDiagnosed', 'ExamDiagnosisApproved'].every(t => evs.includes(`noema.assess.${t}.v1`)),
    'the events are in the outbox',
  );
  const rows = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }));
  ok(
    rows.some(e => e.action === 'assess.diagnose' && e.outcome === 'denied' && e.reasons.includes('not_final')) &&
      rows.some(e => e.action === 'assess.approve_diagnosis' && e.outcome === 'ok'),
    'refusals and changes are audited',
  );
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const f = path.join(ROOT, 'i18n/inst-diagnosis', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`);
    const words = JSON.parse(fs.readFileSync(f, 'utf8'));
    const missing = DIAGNOSIS_RULES.filter(rule => typeof words[`inst.diagnosis.problem.${rule}`] !== 'string');
    ok(!missing.length, `${loc}: every refusal rule has its words${missing.length ? ': missing ' + missing.join(', ') : ''}`);
  }

  console.log(`exam_diagnosis: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
