/**
 * library.search with a misconception (phase-4 review round 2 S3-R2-06): School-wide learning's "See lesson plans for it"
 * opens the published lesson plans that teach the outcomes of the exam items whose wrong options the diagnosis maps tag
 * with the code — the maps, not a search of the code's words. Over the fake institutions (the exam demo: the quiz's
 * distractors are tagged heavier-falls-faster).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO, fakeInstitutions } from './inst-fake.ts';
import { seedExamDemo } from './inst-exam-seed.ts';
import { importPedagogy } from './inst-plan-seed.ts';

test('S3-R2-06: the lesson plans for a misconception are those teaching the outcomes its tagged items show', async () => {
  const fake = fakeInstitutions();
  const demo = await seedExamDemo(fake);
  await importPedagogy(fake);
  const tenantId = demo.school.id,
    classId = demo.classId;
  const teacher = fake.client(DEMO.teacher),
    owner = fake.client(DEMO.owner);
  const [o1 = '', , o3 = ''] = demo.outcomes;
  const publish = async (title: string, outcome: string): Promise<string> => {
    const plan = await teacher.planCreateLessonPlan({
      tenantId,
      classId,
      title,
      minutes: 40,
      outcomes: [outcome],
      phases: [{ title: 'Talk', minutes: 40, text: 'Talk it through.', outcomes: [outcome] }],
    });
    const item = (await teacher.libraryCreateItem({ tenantId, title, from: { planId: plan.id } })).item;
    await teacher.librarySubmitForApproval({ tenantId, itemId: item.id, version: 1 });
    await owner.libraryApprove({ tenantId, itemId: item.id, version: 1 });
    await owner.libraryPublish({ tenantId, itemId: item.id, version: 1 });
    return item.id;
  };
  const free = await publish('Free fall with two balls', o1);
  const judge = await publish('Judging an experiment', o3);
  const found = await owner.librarySearch({ tenantId, misconception: 'heavier-falls-faster' });
  const ids = found.items.map(i => i.id);
  assert.ok(ids.includes(free), 'the plan teaching an outcome of a tagged item is offered');
  assert.ok(!ids.includes(judge), 'a plan of another outcome is not');
  assert.equal(found.next, undefined);
  // no map tags the code: nothing, not a search of its words
  assert.deepEqual((await owner.librarySearch({ tenantId, misconception: 'free-fall' })).items, []);
});
