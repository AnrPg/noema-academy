/**
 * The demo of the exams screens' tests (tests/inst_exam.js, src/features/assessment/ui/inst-view.test.ts): the demo school
 * of seedDemoSchool (src/composition/inst-fake.ts) and on top of it, through the real operations of S1-ASM, S1-MARK and
 * LX-EXAM (docs/adr/087, 089, 090) —
 *
 *  · the school's tree (a root unit, Maths B as a class unit) and its calendar: the spring term and a mid-term exam period;
 *  · three learning outcomes of the school's own and an item bank of choice, short and open items;
 *  · "Physics mid-term": written, scheduled in the exam period, a blueprint with one cell the bank cannot fill twice, a
 *    variant per learner, the accommodations of two learners (extra time and larger text; a reader, which changes what a
 *    reading exam measures and waits for a person's decision);
 *  · "Forces practical": a practical exam with a rubric of three criteria, Ana's sheet started with one level marked;
 *  · "Energy test": blind marking by question with two markers (the teacher and the owner), a second mark on every script,
 *    some answers marked by both (two that disagree), the rest waiting;
 *  · "Forces quiz": marked, finalised, the names revealed and the results released into the gradebook; appeals (one
 *    submitted by Ben, one under review filed by Ana, one decided), the item analysis and the diagnosis map,
 *    every learner's diagnosis made and Ana's approved;
 *  · "Greek mid-term": a draft without a day.
 */
import type { NoemaOpsClient } from '../contracts/generated/ops-sdk.ts';
import { DEMO, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';

export interface ExamDemo extends DemoSchool {
  readonly termId: string;
  readonly outcomes: readonly string[];
  /** the exams by their role in the demo */
  readonly exams: {
    readonly midterm: string;
    readonly practical: string;
    readonly marking: string;
    readonly quiz: string;
    readonly draft: string;
  };
  /** the appeals of the quiz: submitted (Ben's), under review (Ana's), decided */
  readonly appeals: { readonly submitted: string; readonly review: string; readonly decided: string };
}

const choice = (outcome: string, family: string, stem: string, options: string[], key: string, difficulty = 2) => ({
  kind: 'choice' as const,
  stem,
  options,
  key,
  points: 2,
  outcomes: [outcome],
  levels: [{ dimension: 'cognitive-process', value: 'apply' }],
  difficulty,
  family,
});
const open = (outcome: string, family: string, stem: string, level = 'understand') => ({
  kind: 'open' as const,
  stem,
  key: 'Names the force and what it does.',
  points: 4,
  outcomes: [outcome],
  levels: [{ dimension: 'cognitive-process', value: level }],
  difficulty: 3,
  family,
});

export async function seedExamDemo(fake: FakeInstitutions, base?: DemoSchool): Promise<ExamDemo> {
  const demo = base ?? (await seedDemoSchool(fake));
  const tenantId = demo.school.id,
    classId = demo.classId;
  const owner = fake.client(DEMO.owner),
    teacher = fake.client(DEMO.teacher);
  const as = (p: string): NoemaOpsClient => fake.client(p);
  const L = DEMO.learners;

  // the tree and the calendar: the spring term, its mid-term exam period
  const root = await owner.orgCreateUnit({ tenantId, kind: 'school', name: 'Demo School' });
  await owner.orgCreateUnit({ tenantId, parentId: root.id, kind: 'class', name: 'Maths B', classId });
  const cal = await owner.orgDefineCalendar({
    tenantId,
    unitId: root.id,
    revision: 0,
    periods: [
      { kind: 'term', name: 'Spring term', startsOn: '2027-01-11', endsOn: '2027-06-15' },
      { kind: 'exam_period', name: 'Mid-terms', startsOn: '2027-03-08', endsOn: '2027-03-19' },
    ],
  });
  const termId = cal.periods.find(p => p.kind === 'term')?.id ?? '';

  // the outcomes and the bank
  const outcomes: string[] = [];
  for (const [code, text] of [
    ['PH.1', 'Explain free fall'],
    ['PH.2', 'Use F = ma'],
    ['PH.3', 'Judge an experiment'],
  ] as const)
    outcomes.push((await teacher.planDefineOutcome({ tenantId, code, text })).id);
  const [o1 = '', o2 = '', o3 = ''] = outcomes;
  const bank = (
    await teacher.assessAddItems({
      tenantId,
      unitId: root.id,
      items: [
        choice(
          o1,
          'fall-a',
          'Two balls of different mass fall from 2 m. Which lands first?',
          ['The heavier', 'Both together', 'The lighter'],
          '1',
        ),
        choice(
          o1,
          'fall-b',
          'A feather and a coin fall in a vacuum. Which lands first?',
          ['The coin', 'The feather', 'Both together'],
          '2',
          3,
        ),
        choice(o1, 'fall-c', 'What pulls a falling ball down?', ['Air', 'Gravity', 'Its speed'], '1'),
        choice(o2, 'fma-a', 'A cart of 2 kg is pushed with 6 N. Its acceleration?', ['3 m/s²', '12 m/s²', '4 m/s²', '8 m/s²'], '0'),
        choice(o2, 'fma-b', 'A crate of 5 kg is pushed with 20 N. Its acceleration?', ['100 m/s²', '4 m/s²', '25 m/s²', '15 m/s²'], '1', 3),
        choice(o2, 'fma-c', 'A force of 10 N moves 2 kg. Its acceleration?', ['5 m/s²', '20 m/s²', '12 m/s²', '8 m/s²'], '0'),
        open(o3, 'judge-a', 'Was this experiment fair? Say why.', 'evaluate'),
        open(o1, 'explain-a', 'Explain why both balls land together.'),
        open(o1, 'explain-b', 'Explain what air resistance does to a falling sheet of paper.'),
      ],
    })
  ).items;

  // ── the mid-term: blueprint, variants, accommodations ─────────────────────────────────────────────────────────────
  let mid = (
    await teacher.assessCreate({
      tenantId,
      termId,
      classId,
      title: 'Physics mid-term',
      kind: 'written',
      measures: ['reading', 'calculation'],
      minutes: 60,
    })
  ).exam;
  mid = (await teacher.assessSchedule({ tenantId, examId: mid.id, revision: mid.revision, day: '2027-03-12', starts: '09:00' })).exam;
  // the blueprint has a cell the bank fills once only (Judge an experiment · evaluate): a gap the screen marks
  const bp = await teacher.assessDefineBlueprint({
    tenantId,
    examId: mid.id,
    revision: (await teacher.assessGet({ tenantId, examId: mid.id })).planRevision ?? 1,
    blueprint: {
      levels: ['understand', 'apply', 'evaluate'],
      cells: [
        { outcomeId: o1, level: 'apply', count: 1 },
        { outcomeId: o1, level: 'understand', count: 1 },
        { outcomeId: o2, level: 'apply', count: 1 },
        { outcomeId: o3, level: 'evaluate', count: 1 },
      ],
    },
  });
  await teacher.assessGenerateVariants({ tenantId, examId: mid.id, revision: bp.revision });
  const accommodate = async (
    person: string,
    accommodation: NonNullable<Parameters<NoemaOpsClient['enrolSetAccommodation']>[0]['accommodation']>,
  ) => {
    const rec = await owner.enrolGetRecord({ tenantId, personId: person });
    await owner.enrolSetAccommodation({ tenantId, personId: person, accommodation, revision: rec.accommodations?.revision ?? 0 });
  };
  await accommodate(L[2] ?? '', { kind: 'extra_time', extraTimePercent: 25, appliesTo: ['exams'] });
  await accommodate(L[2] ?? '', { kind: 'larger_text', textScalePercent: 150, appliesTo: ['exams'] });
  await accommodate(L[4] ?? '', { kind: 'reader', alters: ['reading'], appliesTo: ['exams'] });
  await teacher.assessApplyAccommodations({ tenantId, examId: mid.id });

  // ── the practical: a rubric sheet ──────────────────────────────────────────────────────────────────────────────────
  const lv = (a: string, b: string, c: string) => [
    { id: 'little', label: 'Little', points: 1, description: a },
    { id: 'some', label: 'Some', points: 2, description: b },
    { id: 'clear', label: 'Clear', points: 3, description: c },
  ];
  const prac = (
    await teacher.assessCreate({
      tenantId,
      termId,
      classId,
      title: 'Forces practical',
      kind: 'practical',
      minutes: 12,
      rubric: [
        { id: 'plans', title: 'Plans a fair test', levels: lv('One variable named', 'Variables named', 'Variables named and controlled') },
        { id: 'measures', title: 'Measures with care', levels: lv('Measures once', 'Repeats twice', 'Repeats 3 times') },
        { id: 'explains', title: 'Explains the result', levels: lv('Says what happened', 'Says why', 'Uses air resistance') },
      ],
    })
  ).exam;
  await teacher.assessSchedule({ tenantId, examId: prac.id, revision: prac.revision, day: '2027-03-15', starts: '11:00' });
  await teacher.assessStartOral({ tenantId, examId: prac.id, learnerId: L[0] ?? '' });
  await teacher.assessMarkCriterion({
    tenantId,
    examId: prac.id,
    learnerId: L[0] ?? '',
    marks: [{ criterion: 'plans', level: 'some', note: 'Named the variables' }],
  });

  // a written exam with a paper per learner: two choice items and an open one
  const written = async (title: string, day: string) => {
    let e = (await teacher.assessCreate({ tenantId, termId, classId, title, kind: 'written', measures: ['calculation'], minutes: 40 }))
      .exam;
    e = (await teacher.assessSchedule({ tenantId, examId: e.id, revision: e.revision, day, starts: '10:00' })).exam;
    const b = await teacher.assessDefineBlueprint({
      tenantId,
      examId: e.id,
      revision: (await teacher.assessGet({ tenantId, examId: e.id })).planRevision ?? 1,
      blueprint: {
        levels: ['understand', 'apply'],
        cells: [
          { outcomeId: o1, level: 'apply', count: 1 },
          { outcomeId: o2, level: 'apply', count: 1 },
          { outcomeId: o1, level: 'understand', count: 1 },
        ],
      },
    });
    // one paper for the whole class (one seat), so every question has an answer from each learner
    const dl = await teacher.assessConfigureDelivery({ tenantId, examId: e.id, revision: b.revision, delivery: { per: 'seat', seats: 1 } });
    await teacher.assessGenerateVariants({ tenantId, examId: e.id, revision: dl.revision });
    const papers: Record<string, Awaited<ReturnType<NoemaOpsClient['assessPreviewVariant']>>['items']> = {};
    for (const p of L) papers[p] = (await teacher.assessPreviewVariant({ tenantId, examId: e.id, learnerId: p })).items;
    return { id: e.id, papers };
  };
  // the answers: the first four learners mostly right, the last two mostly wrong
  const answers = (papers: Record<string, readonly { position: number; kind?: string; key?: string; options?: readonly string[] }[]>) =>
    L.flatMap((p, li) =>
      (papers[p] ?? []).map(i => {
        const right = Number(i.key ?? '0');
        const good = li < 4 || (li === 4 && i.position === 1);
        return {
          learnerId: p,
          position: i.position,
          answer:
            i.kind === 'choice'
              ? { choices: [good ? right : (right + 1) % (i.options?.length ?? 2)] }
              : { text: li < 3 ? 'Gravity pulls each the same per kilogram, so both land together.' : 'The heavier one is faster.' },
        };
      }),
    );

  // ── the quiz: marked, final, released; appeals, item analysis, diagnosis ──────────────────────────────────────────
  const quiz = await written('Forces quiz', '2027-02-10');
  await teacher.assessAssignMarkers({ tenantId, examId: quiz.id, blind: true, markers: [DEMO.teacher], appealDays: 30 });
  await teacher.assessRecordResponses({ tenantId, examId: quiz.id, responses: answers(quiz.papers) });
  await teacher.assessAutoGrade({ tenantId, examId: quiz.id });
  const due = (await teacher.assessGetMarkingQueue({ tenantId, examId: quiz.id, view: 'papers' })).papers ?? [];
  const codes = due.map(x => String(x['code']));
  const openMarks: { code: string; position: number; points: number }[] = [];
  for (const code of codes) {
    const r = await teacher.assessGetMarkingQueue({ tenantId, examId: quiz.id, view: 'paper', code });
    for (const x of r.responses ?? [])
      if (x['state'] === 'unmarked') {
        const text = (x['answer'] as { text?: string } | null)?.text ?? '';
        openMarks.push({ code, position: Number(x['position']), points: text.startsWith('Gravity') ? 3 : 1 });
      }
  }
  if (openMarks.length) await teacher.assessMark({ tenantId, examId: quiz.id, marks: openMarks });
  let qs = (await teacher.assessFinaliseMarks({ tenantId, examId: quiz.id })).setup;
  qs = (await teacher.assessRevealIdentities({ tenantId, examId: quiz.id })).setup;
  await teacher.assessReleaseResults({ tenantId, examId: quiz.id, revision: qs.revision, category: 'tests' });
  const openPos = (p: string) => quiz.papers[p]?.find(i => i.kind === 'open')?.position ?? 3;
  const ap1 = (
    await as(L[1] ?? '').assessFileAppeal({
      tenantId,
      examId: quiz.id,
      position: openPos(L[1] ?? ''),
      reason: 'I named gravity but got 1 of 4.',
    })
  ).appeal;
  const ap2 = (
    await as(L[0] ?? '').assessFileAppeal({
      tenantId,
      examId: quiz.id,
      position: openPos(L[0] ?? ''),
      reason: 'I mentioned air resistance but got 3 of 4.',
    })
  ).appeal;
  await owner.assessReviewAppeal({ tenantId, appealId: ap2.id, revision: ap2.revision });
  const ap3 = (
    await as(L[3] ?? '').assessFileAppeal({
      tenantId,
      examId: quiz.id,
      position: openPos(L[3] ?? ''),
      reason: 'My answer explains the forces.',
    })
  ).appeal;
  const r3 = (await owner.assessReviewAppeal({ tenantId, appealId: ap3.id, revision: ap3.revision })).appeal;
  await owner.assessDecideAppeal({
    tenantId,
    appealId: ap3.id,
    revision: r3.revision,
    decision: 'uphold',
    points: 2,
    reason: 'Names the force.',
  });
  await teacher.assessComputeItemAnalysis({ tenantId, examId: quiz.id });
  // the options in the bank's order (a paper may shuffle them): the first wrong one of each choice item on the quiz
  const onQuiz = new Set((quiz.papers[L[0] ?? ''] ?? []).map(i => i.itemId));
  const distractors = bank
    .filter(i => i.kind === 'choice' && onQuiz.has(i.id))
    .flatMap(i =>
      (i.options ?? [])
        .map((_, n) => n)
        .filter(n => String(n) !== i.key)
        .slice(0, 1)
        .map(n => ({ itemId: i.id, version: i.version, option: n, misconception: 'heavier-falls-faster' })),
    );
  await teacher.assessSetDiagnosisMap({ tenantId, examId: quiz.id, distractors });
  await teacher.assessDiagnose({ tenantId, examId: quiz.id });
  await teacher.assessApproveDiagnosis({
    tenantId,
    examId: quiz.id,
    learners: [{ learnerId: L[0] ?? '', note: 'Well done on free fall.' }],
  });

  // ── blind marking under way: two markers, a second mark on every script ───────────────────────────────────────────
  const energy = await written('Energy test', '2027-02-24');
  await teacher.assessAssignMarkers({
    tenantId,
    examId: energy.id,
    blind: true,
    markers: [DEMO.teacher, DEMO.owner],
    second: { percent: 100, threshold: 1 },
  });
  await teacher.assessRecordResponses({ tenantId, examId: energy.id, responses: answers(energy.papers) });
  await teacher.assessAutoGrade({ tenantId, examId: energy.id });
  const eq = await teacher.assessGetMarkingQueue({ tenantId, examId: energy.id, view: 'papers' });
  const eCodes = (eq.papers ?? []).map(x => String(x['code']));
  const openOf = async (ops: NoemaOpsClient, code: string) =>
    ((await ops.assessGetMarkingQueue({ tenantId, examId: energy.id, view: 'paper', code })).responses ?? []).find(
      x => x['kind'] === 'open',
    );
  // the teacher gives the first mark of three open answers; the owner a second mark of two, both far from the first
  for (const [i, code] of eCodes.slice(0, 3).entries()) {
    const r = await openOf(teacher, code);
    if (r) await teacher.assessMark({ tenantId, examId: energy.id, marks: [{ code, position: Number(r['position']), points: 1 + i }] });
  }
  for (const code of eCodes.slice(0, 2)) {
    const r = await openOf(owner, code);
    if (r) await owner.assessMark({ tenantId, examId: energy.id, marks: [{ code, position: Number(r['position']), points: 4 }] });
  }

  // ── a draft ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const draft = (await teacher.assessCreate({ tenantId, termId, classId, title: 'Greek mid-term', kind: 'written', minutes: 45 })).exam;

  return {
    ...demo,
    termId,
    outcomes,
    exams: { midterm: mid.id, practical: prac.id, marking: energy.id, quiz: quiz.id, draft: draft.id },
    appeals: { submitted: ap1.id, review: ap2.id, decided: ap3.id },
  };
}
