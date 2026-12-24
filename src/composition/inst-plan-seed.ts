/**
 * The demo of the lesson-planning screens' tests (src/composition/inst-plan.test.ts, tests/inst_phase3_plan.js): the
 * class demo of seedClassDemo (src/composition/inst-class-seed.ts), whose learners answered q1–q7 of "maths-s01", and on
 * top of it —
 *
 *  · the pedagogy catalogue of library/pedagogy (importPedagogy: the platform's service imports it, as in production);
 *  · a framework of three outcomes (imported by the owner) and one outcome of the school's own;
 *  · "Fractions 1", published, for Maths B: two phases with q1 and q2, serving FR.1, with retrieval practice chosen;
 *  · "Fractions 2", a draft for Maths B with three phases (q3, q4, q5) and FR.2, following the template named by
 *    `template` (whatever the catalogue holds first), not yet checked;
 *  · "Fractions 2 (Claude)", Claude's draft of the same lesson (plan.draft_with_ai), waiting for the teacher's review;
 *  · the exercises named as the plans give them (q5 and q7 by their id only);
 *  · predictions of the teacher for "Fractions 1" on q1 and q2, before the answers (so they are compared).
 */
import { readFileSync } from 'node:fs';
import type { PedagogyImportReleaseInput } from '../contracts/generated/ops-sdk.ts';
import type { Plan } from '../features/planning/ui/inst-plan-kit.ts';
import { DEMO, type FakeInstitutions } from './inst-fake.ts';
import { seedClassDemo, type ClassDemo } from './inst-class-seed.ts';

export interface PlanDemo extends ClassDemo {
  readonly frameworkId: string;
  /** the outcomes, by code (FR.1, FR.2, FR.3) and 'own' */
  readonly outcomes: Readonly<Record<string, string>>;
  readonly published: Plan;
  readonly draft: Plan;
  readonly ai: Plan;
  /** the template the draft follows ('' when the catalogue has none) */
  readonly template: string;
}

const SUBJECT = 'maths-s01';
const RELEASE = new URL('../../library/pedagogy/1.2.0.json', import.meta.url);

/** The pedagogy catalogue 1.2.0 imported by the platform's service (pedagogy.import_release); once per fake is enough. */
export async function importPedagogy(fake: FakeInstitutions): Promise<void> {
  const release = JSON.parse(readFileSync(RELEASE, 'utf8')) as PedagogyImportReleaseInput['release'];
  await fake.client('platform', true).pedagogyImportRelease({ release });
}
/** an exercise of the demo's subject; most with the name the plan gives it (q5 and q7 with none: shown by their id) */
const NAMES: Readonly<Record<string, string>> = {
  q1: 'Which is bigger: 1/2 or 1/4?',
  q2: 'Compare 3/8 and 5/8',
  q3: 'What does 3/4 mean?',
  q4: '1/5 + 2/5 = ?',
  q6: '2/7 + 3/7 = ?',
};
const item = (id: string) => ({ subject: SUBJECT, item: id, ...(NAMES[id] ? { title: NAMES[id] } : {}), dims: [] });

export async function seedPlanDemo(fake: FakeInstitutions): Promise<PlanDemo> {
  const demo = await seedClassDemo(fake);
  await importPedagogy(fake);
  const tenantId = demo.school.id,
    classId = demo.classId;
  const owner = fake.client(DEMO.owner);
  const teacher = fake.client(DEMO.teacher);

  const fw = await owner.planImportFramework({
    tenantId,
    name: 'Fractions standard',
    version: '1',
    outcomes: [
      { code: 'FR.1', text: 'Compare two fractions with the same denominator' },
      { code: 'FR.2', text: 'Add fractions with the same denominator' },
      { code: 'FR.3', text: 'Place a fraction on the number line' },
    ],
  });
  const listed = await teacher.planListOutcomes({ tenantId, limit: 50 });
  const outcomes: Record<string, string> = {};
  for (const o of listed.outcomes) if (o.code) outcomes[o.code] = o.id;
  outcomes['own'] = (await teacher.planDefineOutcome({ tenantId, text: 'Explain why a half is more than a third' })).id;
  const fr1 = outcomes['FR.1'] ?? '',
    fr2 = outcomes['FR.2'] ?? '';

  let published = await teacher.planCreateLessonPlan({
    tenantId,
    classId,
    title: 'Fractions 1',
    minutes: 45,
    outcomes: [fr1],
    phases: [
      { title: 'Warm-up', minutes: 10, text: 'Recall halves and quarters.', items: [item('q1')], outcomes: [fr1] },
      { title: 'Compare', minutes: 35, text: 'Pairs compare fractions on cards.', items: [item('q2')], outcomes: [fr1] },
    ],
  });
  for (const [axis, terms] of [
    ['instructional-strategy', ['retrieval-based-learning']],
    ['principle', ['metacognition']],
  ] as const)
    published = await teacher.planSetPedagogy({ tenantId, planId: published.id, revision: published.revision, axis, terms: [...terms] });
  published = (await teacher.planPublishLessonPlan({ tenantId, planId: published.id, revision: published.revision })).plan;

  // a day later, the next lesson (the screens tell the newest plan by its last change)
  fake.setNow(fake.now() + 86_400_000);
  const templates = (await teacher.planListTemplates({})).templates;
  const template = (templates.find(t => t.id === '5e-model-bscs') ?? templates[0])?.id ?? '';
  let draft = await teacher.planCreateLessonPlan({
    tenantId,
    classId,
    title: 'Fractions 2',
    minutes: 45,
    outcomes: [fr2],
    phases: [
      { title: 'Recall', minutes: 10, text: 'What is a fraction?', items: [item('q3')] },
      { title: 'Add', minutes: 25, text: 'Add fractions with strips.', items: [item('q4')], outcomes: [fr2] },
      { title: 'Check', minutes: 5, items: [item('q5')] },
    ],
  });
  if (template)
    draft = (await teacher.planApplyTemplate({ tenantId, planId: draft.id, revision: draft.revision, templateId: template })).plan;
  for (const [axis, terms] of [
    ['technique', ['socratic-questioning']],
    ['learner-strategy', ['self-explanation']],
  ] as const)
    draft = await teacher.planSetPedagogy({ tenantId, planId: draft.id, revision: draft.revision, axis, terms: [...terms] });

  const ai = (
    await teacher.planDraftWithAi({
      tenantId,
      classId,
      title: 'Fractions 2 (Claude)',
      minutes: 50,
      outcomes: [fr2],
      phases: [
        { title: 'Recall', minutes: 10, text: 'Three quick questions on halves.', items: [item('q3')] },
        {
          title: 'Add with strips',
          minutes: 30,
          text: 'Pairs add fractions with paper strips, then explain.',
          items: [item('q4'), item('q6')],
          outcomes: [fr2],
        },
        { title: 'Exit ticket', minutes: 10, items: [item('q7')] },
      ],
      pedagogy: { technique: ['socratic-questioning'], 'instructional-strategy': ['interleaved-practice'] },
    })
  ).plan;

  // the teacher's predictions for the first lesson, made before it (a prediction never names a past lesson, ADR 064;
  // phase-3 review S1-17, S2-14):
  // the clock goes back to the lesson's start for them, then on again
  const today = fake.now();
  const lessonStart = today - 86_400_000 - 3 * 3_600_000;
  fake.setNow(lessonStart);
  await teacher.planRecordClassPrediction({
    tenantId,
    classId,
    lessonRef: published.id,
    from: new Date(lessonStart).toISOString(),
    predictions: [
      { subject: SUBJECT, item: 'q1', predictedBp: 8_000 },
      { subject: SUBJECT, item: 'q2', predictedBp: 6_000 },
    ],
  });
  fake.setNow(today);

  return { ...demo, frameworkId: fw.framework.id, outcomes, published, draft, ai, template };
}
