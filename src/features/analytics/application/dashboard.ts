/**
 * The dashboards on the operation bus (plan G1-DASH, docs/adr/051): report.get_dashboard, in the caller's unit of work.
 * One dashboard per person, with a part for each way they stand in the tenant, like the pending-work board:
 *
 *  · own: for each class they learn in, their final grade, the outcomes they mastered and their work;
 *  · wards: the same for each learner they are the guardian of (the relation guardian_of), never another's;
 *  · teaching: for each class they teach (every class, for a manager), its learners, their mean final grade, who
 *    passes, each outcome's share mastered and the work waiting;
 *  · tenant: for a manager, the classes, learners, the mean final grade and the work in all.
 * Every tile names the operation that shows the records behind its number (src/features/analytics/domain/dashboard.ts);
 * a number about fewer than five learners is not shown. Nothing is stored: the dashboard is worked out from the
 * gradebook's entries and the board's facts when asked, and row-level security keeps the same readers.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import { DEFAULT_MASTERY, type GradeEntry } from '../../../contracts/gradebook.ts';
import type { WorkFact } from '../../../contracts/pending.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { mayReadAssignments } from '../../assignments/domain/assignment.ts';
import { builtinScale, passes } from '../../gradebook/domain/scales.ts';
import { finalGrade, outcomeProgress } from '../../gradebook/domain/book.ts';
import { classBoards, learnerBoard, pendingSince, type Counts } from '../domain/pending.ts';
import { classTiles, learnerTiles, tenantTiles, type LearnerFigures, type PendingCounts, type Tile } from '../domain/dashboard.ts';

export interface DashboardDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
}

const iso = (t: number): string => new Date(t).toISOString();
const pc = (c: Counts): PendingCounts => ({ toGrade: c.to_grade, open: c.open, late: c.late, missing: c.missing });

export const tileView = (t: Tile): Record<string, unknown> => ({
  key: t.key,
  ...(t.value !== null ? { value: t.value } : {}),
  unit: t.unit,
  ...(t.missing !== undefined ? { missing: t.missing } : {}),
  ...(t.of !== undefined ? { of: t.of } : {}),
  source: { op: t.source.op, input: t.source.input, formula: t.source.formula, records: t.source.records },
});

export function handleDashboardOperations(bus: OperationBus, d: DashboardDeps): void {
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });

  /** a class's gradebook, read once: its categories, mastery and scale (null: none yet) */
  const bookOf = async (tx: TenancyTx, tenantId: string, classId: string) => {
    const b = await tx.gradebook.book(tenantId, classId);
    if (!b) return null;
    const s = builtinScale(b.scale) ?? (await tx.gradebook.scale(b.scale));
    return { book: b, def: s?.def ?? null };
  };
  type Book = Awaited<ReturnType<typeof bookOf>>;

  /** what the gradebook says of one learner from their entries in a class */
  const figures = (learnerId: string, entries: readonly GradeEntry[], b: Book): LearnerFigures => {
    const mine = entries.filter(e => e.learnerId === learnerId);
    const counted = new Set(mine.map(e => e.replaces).filter((x): x is string => x !== null));
    const outcomes = outcomeProgress(mine, b?.book.mastery ?? DEFAULT_MASTERY).map(o => ({ outcome: o.outcome, mastered: o.mastered }));
    if (!b) return { learnerId, final: null, passes: null, entries: mine.length - counted.size, outcomes };
    const final = finalGrade(b.book.categories, mine).final;
    return {
      learnerId,
      final,
      passes: final === null || !b.def ? null : passes(b.def, final),
      entries: mine.length - counted.size,
      outcomes,
    };
  };

  /** a learner's classes, each with its tiles (their own, or their ward's) */
  const learnerPart = async (
    tx: TenancyTx,
    tenantId: string,
    learnerId: string,
    facts: readonly WorkFact[],
    classIds: readonly string[],
    now: number,
  ) => {
    const entries = await tx.gradebook.entriesOf(tenantId, learnerId);
    const ids = [...new Set([...classIds, ...entries.map(e => e.classId), ...facts.map(f => f.classId)])].sort();
    return Promise.all(
      ids.map(async classId => {
        const b = await bookOf(tx, tenantId, classId);
        const f = figures(
          learnerId,
          entries.filter(e => e.classId === classId),
          b,
        );
        const pending = pc(
          learnerBoard(
            facts.filter(x => x.classId === classId),
            now,
          ).counts,
        );
        return { classId, tiles: learnerTiles({ tenantId, classId, learnerId }, f, pending).map(tileView) };
      }),
    );
  };

  bus.handle('report.get_dashboard', async (input: { tenantId: string; classId?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      if (mayReadAssignments(person, tenant, m) !== null || !m) return err(noTenant());
      const manager = holds(m, MANAGERS);
      const relations = await tx.access.relations(input.tenantId);
      const only = (ids: readonly string[]) => (input.classId === undefined ? ids : ids.filter(id => id === input.classId));

      // teaching: the classes the person teaches (a manager: all)
      const spaces = (await tx.classroom.spaces(input.tenantId)).map(s => s.id);
      const standings = manager ? null : await tx.classroom.standings(input.tenantId);
      const taught = [...only(standings === null ? spaces : spaces.filter(id => standings.get(id)?.teacher))].sort();
      const work = taught.length
        ? await tx.pending.work({ tenantId: input.tenantId, classIds: taught, learnerId: null, since: pendingSince(now) })
        : [];
      const boards = new Map(classBoards(work, now).map(b => [b.classId, pc(b.counts)]));
      const classes = await Promise.all(
        taught.map(async classId => {
          const [b, entries, members] = await Promise.all([
            bookOf(tx, input.tenantId, classId),
            tx.gradebook.entries(classId, null),
            tx.classroom.members(classId),
          ]);
          const ids = new Set([
            ...members.filter(e => e.role === 'learner' && e.until === null).map(e => e.personId),
            ...entries.map(e => e.learnerId),
          ]);
          const learners = [...ids].sort().map(id => figures(id, entries, b));
          const pending = boards.get(classId) ?? { toGrade: 0, open: 0, late: 0, missing: 0 };
          return { classId, learners, pending };
        }),
      );

      // own: the classes the person learns in now, and those they have grades or work in (a class left or finished
      // with nothing of theirs is no longer theirs to read: review 1 S2-17, a university's past sections)
      const mine = (await tx.enrolment.myEnrolments(input.tenantId))
        .filter(e => e.personId === person && e.role === 'learner' && e.classId !== null && (e.until === null || e.until > now))
        .map(e => e.classId as string);
      const myFacts = await tx.pending.work({
        tenantId: input.tenantId,
        classIds: input.classId === undefined ? null : [input.classId],
        learnerId: person,
        since: pendingSince(now),
      });
      const ownEntries = await tx.gradebook.entriesOf(input.tenantId, person);
      const learning = only([...new Set([...mine, ...ownEntries.map(e => e.classId), ...myFacts.map(f => f.classId)])]).filter(
        id => !taught.includes(id),
      );
      const own = learning.length ? await learnerPart(tx, input.tenantId, person, myFacts, learning, now) : [];

      // wards: each learner the person is the guardian of
      // a class asked for: one the person may see, or (a guardian, who sees no class) one their ward's numbers are kept to
      if (input.classId !== undefined) {
        const space = await tx.classroom.space(input.classId);
        if ((!space || space.tenantId !== input.tenantId) && !relations.some(r => r.subjectId === person && r.relation === 'guardian_of'))
          return err(noClass(input.classId));
      }
      const wardIds = [
        ...new Set(
          relations.filter(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId !== person).map(r => r.objectId),
        ),
      ].sort();
      const wards = await Promise.all(
        wardIds.map(async learnerId => {
          const [work, enrolled] = await Promise.all([
            tx.pending.wardWork(input.tenantId, learnerId, pendingSince(now)),
            tx.pending.wardClasses(input.tenantId, learnerId),
          ]);
          const facts = work.filter(f => input.classId === undefined || f.classId === input.classId);
          // the ward's classes now, with their titles (a guardian reads no class otherwise), and those with work or grades
          const titles = new Map(enrolled.map(c => [c.classId, c.title]));
          const part = await learnerPart(
            tx,
            input.tenantId,
            learnerId,
            facts,
            enrolled.map(c => c.classId),
            now,
          );
          return {
            learnerId,
            classes: part
              .filter(c => input.classId === undefined || c.classId === input.classId)
              .map(c => {
                const title = titles.get(c.classId);
                return title !== undefined ? { ...c, title } : c;
              }),
          };
        }),
      );

      return ok({
        data: {
          tenantId: input.tenantId,
          at: iso(now),
          own: own.filter(c => input.classId === undefined || c.classId === input.classId),
          wards,
          teaching: classes.map(c => ({
            classId: c.classId,
            tiles: classTiles({ tenantId: input.tenantId, classId: c.classId }, c.learners, c.pending).map(tileView),
          })),
          ...(manager && input.classId === undefined ? { tenant: { tiles: tenantTiles(input.tenantId, classes).map(tileView) } } : {}),
        },
      });
    });
  });
}
