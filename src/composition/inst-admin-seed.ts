/**
 * What the admin screens' tests need beyond the demo (src/composition/inst-fake.ts seedDemoSchool): an agent's call that
 * waits in the school's oversight queue (docs/adr/024), as the oversight guard would have queued it for the teacher.
 */
import type { DemoSchool, FakeInstitutions } from './inst-fake.ts';

export async function seedAdmin(fake: FakeInstitutions, demo: DemoSchool, id = 'ov_demo000001'): Promise<string> {
  await fake.store.transact(demo.people.teacher, tx =>
    tx.oversight.enqueue({
      id,
      tenantId: demo.school.id,
      kind: 'approve',
      operation: 'learn.set_metacog_stage',
      inputHash: '0'.repeat(64),
      requestedBy: demo.people.teacher,
      status: 'pending',
      resultRef: null,
      decidedBy: null,
      createdAt: fake.now(),
      decidedAt: null,
    }),
  );
  return id;
}
