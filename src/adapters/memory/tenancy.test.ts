/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleTenant, tenancyContract } from '../../ports/contract/tenancy.contract.ts';
import { accessContract } from '../../ports/contract/access.contract.ts';
import { auditAnchorContract, auditContract } from '../../ports/contract/audit.contract.ts';
import { consentContract } from '../../ports/contract/consent.contract.ts';
import { retentionContract } from '../../ports/contract/retention.contract.ts';
import { enrolmentContract } from '../../ports/contract/enrolment.contract.ts';
import { programmesContract } from '../../ports/contract/programmes.contract.ts';
import { graduationContract } from '../../ports/contract/graduation.contract.ts';
import { credentialsContract } from '../../ports/contract/credentials.contract.ts';
import { memoryMicroSweepDue } from './credentials.ts';
import { classroomContract } from '../../ports/contract/classroom.contract.ts';
import { shareContract } from '../../ports/contract/share.contract.ts';
import { notifyContract } from '../../ports/contract/notify.contract.ts';
import { webhooksContract } from '../../ports/contract/webhooks.contract.ts';
import { assignmentsContract } from '../../ports/contract/assignments.contract.ts';
import { submissionsContract } from '../../ports/contract/submissions.contract.ts';
import { feedbackContract } from '../../ports/contract/feedback.contract.ts';
import { peerContract } from '../../ports/contract/peer.contract.ts';
import { tutoringContract } from '../../ports/contract/tutoring.contract.ts';
import { orgContract } from '../../ports/contract/org.contract.ts';
import { pedagogyRuntimeContract } from '../../ports/contract/pedagogy-runtime.contract.ts';
import { ledgerContract } from '../../ports/contract/ledger.contract.ts';
import { gradebookContract } from '../../ports/contract/gradebook.contract.ts';
import { pendingContract } from '../../ports/contract/pending.contract.ts';
import { insightContract } from '../../ports/contract/insight.contract.ts';
import { planningContract } from '../../ports/contract/planning.contract.ts';
import { trainingContract } from '../../ports/contract/tdev.contract.ts';
import { reflectionContract } from '../../ports/contract/tdev-reflection.contract.ts';
import { communityContract } from '../../ports/contract/tdev-community.contract.ts';
import { featuresContract } from '../../ports/contract/features.contract.ts';
import { schoolContract } from '../../ports/contract/school.contract.ts';
import { schoolLibraryContract } from '../../ports/contract/school-library.contract.ts';
import { ssoContract } from '../../ports/contract/sso.contract.ts';
import { calendarContract } from '../../ports/contract/calendar.contract.ts';
import { scheduleContract } from '../../ports/contract/schedule.contract.ts';
import { lessonsContract } from '../../ports/contract/lessons.contract.ts';
import { messagingContract } from '../../ports/contract/messaging.contract.ts';
import { workloadContract } from '../../ports/contract/workload.contract.ts';
import { examsContract } from '../../ports/contract/exams.contract.ts';
import { markingContract } from '../../ports/contract/marking.contract.ts';
import { examDiagnosisContract } from '../../ports/contract/exam-diagnosis.contract.ts';
import { examFinalResults } from '../exam-results/final-results.ts';
import { officeContract } from '../../ports/contract/office.contract.ts';
import { gradesContract } from '../../ports/contract/grades.contract.ts';
import { ltiContract } from '../../ports/contract/lti.contract.ts';
import { memoryLtiRosterDue, memoryLtiScoreQueue } from './lti.ts';
import { schoolReportsContract } from '../../ports/contract/school-reports.contract.ts';
import { lrsContract } from '../../ports/contract/lrs.contract.ts';
import { wellbeingContract } from '../../ports/contract/wellbeing.contract.ts';
import { qualityContract } from '../../ports/contract/quality.contract.ts';
import { programmeContract } from '../../ports/contract/programme.contract.ts';
import { tutorReportsContract } from '../../ports/contract/tutor-reports.contract.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import { memoryOutbox } from './dispatch.ts';
import {
  memoryAuditAnchors,
  memoryDueAnnouncements,
  memoryItemStatsWork,
  memoryLrsQueue,
  memoryOfficeReminders,
  memoryProgrammeWork,
  memoryTenancy,
} from './tenancy.ts';

const T0 = Date.UTC(2026, 11, 22);
tenancyContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);

const ev = (id: string): CloudEvent => ({
  specversion: '1.0',
  id,
  source: '/noema/org',
  type: 'noema.org.TenantCreated.v1',
  time: new Date(T0).toISOString(),
  datacontenttype: 'application/json',
  data: {},
});

test('memory: a failed unit of work leaves no event in the outbox; a committed one does', async () => {
  const outbox = memoryOutbox(() => T0);
  const { transact } = memoryTenancy(outbox);
  const a = sampleTenant('tn_mem001', 'a');
  await assert.rejects(
    transact('a', async tx => {
      await tx.tenancy.createTenant(a.tenant, a.owner);
      await tx.outbox.append([ev('e1')]);
      throw new Error('boom');
    }),
  );
  assert.equal(outbox.rows().length, 0);
  await transact('a', async tx => {
    await tx.tenancy.createTenant(a.tenant, a.owner);
    await tx.outbox.append([ev('e2')]);
  });
  assert.deepEqual(
    outbox.rows().map(r => r.event.id),
    ['e2'],
  );
});

test('memory: a unit of work that fails does not undo another one that committed meanwhile', async () => {
  const { transact } = memoryTenancy(memoryOutbox(() => T0));
  const a = sampleTenant('tn_mem002', 'a');
  const b = sampleTenant('tn_mem003', 'b');
  let release: () => void = () => undefined;
  const gate = new Promise<void>(r => (release = r));
  const failing = transact('a', async tx => {
    await tx.tenancy.createTenant(a.tenant, a.owner);
    await gate;
    throw new Error('boom');
  });
  const other = transact('b', tx => tx.tenancy.createTenant(b.tenant, b.owner));
  release();
  await assert.rejects(failing);
  await other;
  assert.equal((await transact('b', tx => tx.tenancy.getTenant('tn_mem003')))?.id, 'tn_mem003');
  assert.equal(await transact('a', tx => tx.tenancy.getTenant('tn_mem002')), null);
});

accessContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
auditContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
consentContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
retentionContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
enrolmentContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
programmesContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
graduationContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
let lastCred = memoryTenancy(memoryOutbox(() => T0));
credentialsContract(
  'memory',
  () => {
    lastCred = memoryTenancy(memoryOutbox(() => T0));
    return lastCred.transact;
  },
  () => memoryMicroSweepDue(lastCred.db),
);
classroomContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
shareContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
notifyContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
webhooksContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
assignmentsContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
submissionsContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
feedbackContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
peerContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
tutoringContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
orgContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
pedagogyRuntimeContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
ledgerContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
gradebookContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
pendingContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
insightContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
planningContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
trainingContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
reflectionContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
communityContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
featuresContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
schoolContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
schoolLibraryContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
ssoContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
calendarContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
scheduleContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
lessonsContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
workloadContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
examsContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
markingContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
examDiagnosisContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact, examFinalResults);
messagingContract('memory', () => {
  const t = memoryTenancy(memoryOutbox(() => T0));
  return Promise.resolve({ transact: t.transact, due: memoryDueAnnouncements(t) });
});
officeContract('memory', () => {
  const t = memoryTenancy(memoryOutbox(() => T0));
  return Promise.resolve({ transact: t.transact, reminders: memoryOfficeReminders(t) });
});
gradesContract('memory', () => Promise.resolve(memoryTenancy(memoryOutbox(() => T0)).transact));
{
  // the worker's queue reads the tables of the store the test made last
  let lastLti = memoryTenancy(memoryOutbox(() => T0));
  ltiContract(
    'memory',
    () => {
      lastLti = memoryTenancy(memoryOutbox(() => T0));
      return lastLti.transact;
    },
    () => memoryLtiScoreQueue(lastLti.db),
    () => memoryLtiRosterDue(lastLti.db),
  );
}
schoolReportsContract('memory', () => Promise.resolve(memoryTenancy(memoryOutbox(() => T0)).transact));
lrsContract('memory', () => {
  const t = memoryTenancy(memoryOutbox(() => T0));
  return Promise.resolve({ transact: t.transact, queue: memoryLrsQueue(t) });
});
wellbeingContract('memory', () => Promise.resolve(memoryTenancy(memoryOutbox(() => T0)).transact));
tutorReportsContract('memory', () => memoryTenancy(memoryOutbox(() => T0)).transact);
programmeContract('memory', () => {
  const t = memoryTenancy(memoryOutbox(() => T0));
  return Promise.resolve({ transact: t.transact, work: memoryProgrammeWork(t) });
});
qualityContract('memory', () => {
  const t = memoryTenancy(memoryOutbox(() => T0));
  return Promise.resolve({ transact: t.transact, work: memoryItemStatsWork(t) });
});
auditAnchorContract('memory', () => {
  const t = memoryTenancy(memoryOutbox(() => T0));
  return Promise.resolve({ transact: t.transact, queue: memoryAuditAnchors(t) });
});
