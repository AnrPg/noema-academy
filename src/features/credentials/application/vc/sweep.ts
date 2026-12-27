/**
 * The automatic award of micro-credentials (docs/adr/104; phase-5 review S1-05: the owner's "Automatic, with review").
 * The worker sweeps every active micro-credential whose award mode is auto (issued) or review (held for a person):
 *
 *  · once a day, each claimed by one replica (MicroSweepDue.claim), a page of learners at a time (one unit of work each);
 *  · and at once for the learners an event names: a grade recorded (GradeRecorded), an exam's diagnoses approved
 *    (ExamDiagnosisApproved), a course completed (StudentGraduated: an enrolment graduates when its course is done).
 *
 * Each sweep is cred.award_micro (action sweep) called as the person who defined the micro-credential last, so the
 * operation's own rules hold: their membership and office in its unit, the switch `credentials`, the grades they read
 * (S1-11), one open award per learner (S1-07); an award it makes says made by `auto`. Someone who may no longer award
 * it sweeps nothing (refused, and the refusal is in the audit log).
 */
import type { Result } from '../../../../kernel/result.ts';
import { CRED_LIMITS as CL } from '../../../../contracts/credentials.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import type { MicroSweepDue } from '../../../../ports/credentials.ts';
import type { EventHandler, Subscriber } from '../../../platform/application/dispatch.ts';

/** cred.award_micro as a person (the composition gives the operation bus with the person's scopes). */
export type AwardAs = (
  personId: string,
  input: { tenantId: string; microId: string; action: 'sweep'; personIds?: string[]; after?: string },
) => Promise<Result<{ data: { next?: string } }>>;

export interface MicroSweepDeps {
  readonly due: MicroSweepDue;
  readonly awardAs: AwardAs;
  readonly now: () => number;
}

/** the most pages of learners one micro-credential's daily sweep goes through in one run (then the next day goes on) */
const MAX_PAGES = 200;

/** The daily sweep: the micro-credentials due, each over every page of the tenant's learners. */
export async function sweepDueMicros(d: MicroSweepDeps, limit: number): Promise<{ swept: number; refused: number }> {
  let swept = 0;
  let refused = 0;
  for (const m of await d.due.claim(d.now(), CL.sweepEveryMs, limit)) {
    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await d.awardAs(m.updatedBy, { tenantId: m.tenantId, microId: m.microId, action: 'sweep', ...(after ? { after } : {}) });
      if (!r.ok) {
        refused++;
        break;
      }
      after = r.value.data.next;
      if (!after) break;
    }
    swept++;
  }
  return { swept, refused };
}

export const CRED_SWEEP_SUBSCRIBER: Subscriber = {
  id: 'cred_sweep',
  kind: 'context',
  events: ['GradeRecorded', 'ExamDiagnosisApproved', 'StudentGraduated'],
};

/** the tenant and the learners an event names */
function learnersOf(e: CloudEvent): { tenantId: string; people: string[] } | null {
  const data = (e.data ?? {}) as { tenantId?: unknown; learnerId?: unknown; learnerIds?: unknown; personId?: unknown };
  const tenantId = typeof data.tenantId === 'string' ? data.tenantId : e.tenantid;
  if (typeof tenantId !== 'string' || !tenantId) return null;
  const people = [
    ...(typeof data.learnerId === 'string' ? [data.learnerId] : []),
    ...(Array.isArray(data.learnerIds) ? data.learnerIds.filter((x): x is string => typeof x === 'string') : []),
    ...(typeof data.personId === 'string' ? [data.personId] : []),
  ];
  return people.length ? { tenantId, people: [...new Set(people)] } : null;
}

/** For the learners an event names: every automatic micro-credential of their tenant, swept for them. */
export function microSweepConsumer(d: MicroSweepDeps): EventHandler {
  return async e => {
    const who = learnersOf(e);
    if (!who) return;
    for (const m of await d.due.micros(who.tenantId))
      for (let i = 0; i < who.people.length; i += CL.maxBatch)
        await d.awardAs(m.updatedBy, {
          tenantId: m.tenantId,
          microId: m.microId,
          action: 'sweep',
          personIds: who.people.slice(i, i + CL.maxBatch),
        });
  };
}
