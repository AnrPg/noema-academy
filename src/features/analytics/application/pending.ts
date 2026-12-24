/**
 * The pending-work board on the operation bus (plan A1-BOARD, docs/adr/046): report.get_pending_work, in the caller's
 * unit of work. One board per person, with a part for each way they stand in the tenant:
 *
 *  · teaching: for each class they teach (every class, for a manager), what waits for a grade, who is late and whose
 *    work is missing, with the counts of each kind and of the work still open;
 *  · own: their own work on what was published to them (open, late, missing, waiting for a grade) and the peer reviews
 *    they were asked to write;
 *  · wards: for each learner they are the guardian of, where that learner's work stands (never the work itself).
 * The board is read from the assignments' own tables when asked (a CQRS read model with no copy), so it is as fresh as
 * the work: a hand-in shows at the next read. Row-level security keeps the same readers.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import type { ReviewFact } from '../../../contracts/pending.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { mayReadAssignments } from '../../assignments/domain/assignment.ts';
import { classBoards, learnerBoard, pendingSince, type Counts, type PendingItem } from '../domain/pending.ts';

export interface PendingDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
}

const iso = (t: number): string => new Date(t).toISOString();

const countsView = (c: Counts) => ({ toGrade: c.to_grade, open: c.open, late: c.late, missing: c.missing, excused: c.excused });

/** an item of the board; `teaching` names the learners it stands for, a learner's and a guardian's need not */
const itemView = (i: PendingItem, teaching: boolean): Record<string, unknown> => ({
  kind: i.kind,
  excused: i.excused,
  classId: i.fact.classId,
  assignmentId: i.fact.assignmentId,
  title: i.fact.title,
  ...(teaching ? { learners: i.learners } : {}),
  ...(i.fact.dueAt !== null ? { dueAt: iso(i.fact.dueAt) } : {}),
  ...(i.fact.submissionId !== null ? { submissionId: i.fact.submissionId } : {}),
  ...(i.fact.groupId !== null ? { groupId: i.fact.groupId } : {}),
  started: i.fact.status !== 'none',
  ...(i.fact.version > 0 ? { version: i.fact.version } : {}),
  ...(i.fact.submittedAt !== null ? { submittedAt: iso(i.fact.submittedAt), late: i.fact.late } : {}),
});

const reviewView = (r: ReviewFact): Record<string, unknown> => ({
  reviewId: r.reviewId,
  classId: r.classId,
  assignmentId: r.assignmentId,
  title: r.title,
  assignedAt: iso(r.assignedAt),
});

export function handlePendingOperations(bus: OperationBus, d: PendingDeps): void {
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });

  /** the classes the person teaches in the tenant (a manager: all of them, null), or only `classId` when given */
  const teachingClasses = async (tx: TenancyTx, tenantId: string, manager: boolean, classId: string | undefined) => {
    if (manager) return classId === undefined ? null : [classId];
    // the person's standing in every class at once (S2-16)
    const standings = await tx.classroom.standings(tenantId);
    const ids = classId !== undefined ? [classId] : [...standings.keys()].sort();
    return ids.filter(id => standings.get(id)?.teacher === true);
  };

  bus.handle('report.get_pending_work', async (input: { tenantId: string; classId?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      // a member of the tenant; once it is switched off, only a manager (the rollback of the plan: the board hides)
      if (mayReadAssignments(person, tenant, m) !== null || !m) return err(noTenant());
      const manager = holds(m, MANAGERS);
      if (input.classId !== undefined) {
        const space = await tx.classroom.space(input.classId);
        if (!space || space.tenantId !== input.tenantId) return err(noClass(input.classId));
      }
      const only = <T extends { classId: string }>(xs: readonly T[]) =>
        input.classId === undefined ? xs : xs.filter(x => x.classId === input.classId);

      const classes = await teachingClasses(tx, input.tenantId, manager, input.classId);
      const wardIds = (await tx.access.relations(input.tenantId))
        .filter(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId !== person)
        .map(r => r.objectId)
        .sort();
      // the board reads a window (S2-13): work due longer ago and never handed in is no longer pending
      const since = pendingSince(now);
      const [taught, mine, reviews, wards] = await Promise.all([
        classes === null || classes.length > 0
          ? tx.pending.work({ tenantId: input.tenantId, classIds: classes, learnerId: null, since })
          : Promise.resolve([]),
        tx.pending.work({
          tenantId: input.tenantId,
          classIds: input.classId === undefined ? null : [input.classId],
          learnerId: person,
          since,
        }),
        tx.pending.reviewsToWrite(input.tenantId),
        Promise.all(
          [...new Set(wardIds)].map(async id => {
            const [facts, classes] = await Promise.all([
              tx.pending.wardWork(input.tenantId, id, since),
              tx.pending.wardClasses(input.tenantId, id),
            ]);
            return { learnerId: id, facts: only(facts), classes: only(classes) };
          }),
        ),
      ]);
      const own = learnerBoard(mine, now);
      return ok({
        data: {
          tenantId: input.tenantId,
          at: iso(now),
          teaching: classBoards(taught, now).map(b => ({
            classId: b.classId,
            counts: countsView(b.counts),
            items: b.items.map(i => itemView(i, true)),
          })),
          own: {
            counts: countsView(own.counts),
            items: own.items.map(i => itemView(i, false)),
            reviews: only(reviews).map(reviewView),
          },
          wards: wards.map(w => {
            const b = learnerBoard(w.facts, now);
            // the titles of the ward's classes, so the guardian reads names, not ids
            return {
              learnerId: w.learnerId,
              classes: w.classes.map(c => ({ classId: c.classId, title: c.title })),
              counts: countsView(b.counts),
              items: b.items.map(i => itemView(i, false)),
            };
          }),
        },
      });
    });
  });
}
