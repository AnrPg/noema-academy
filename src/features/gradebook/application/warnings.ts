/**
 * The school's grade rules and early warnings on the operation bus (plan S1-GRD, docs/adr/091): grade.set_rules,
 * grade.get_rules, agents.list_warnings, agents.acknowledge_warning. Every call runs as the signed-in person in one unit
 * of work, so row-level security applies and a change commits with its event and its audit entry.
 *
 *  · Rules: the school's are a manager's; a unit's also whoever may manage the unit (S1-HIER). The tenant's staff read
 *    them. Not behind a switch: they are settings, kept while a feature is off.
 *  · Early warnings (switch `early_warning`): suggestions to staff only — a teacher of the class, whoever oversees it
 *    (learner.view in its unit or above) and the managers. To anyone else a class's warnings do not exist (not found):
 *    the learner and the family never see them. They are worked out when asked from the class's attendance (S1-CLS),
 *    work (the pending-work read model) and grades (the gradebook), against the rules in force for the class, never
 *    stored; a digest counts them per class, never per teacher. A person (never an agent) reviews one and decides: act
 *    (and how), seen, or not a concern; the review keeps the signals they saw, and nothing is sent or changed by it.
 */
import { err, ok } from '../../../kernel/result.ts';
import {
  GRADES_LIMITS as GL,
  NORMALISERS,
  type GradeRules,
  type Normalisers,
  type Signal,
  type WarningAction,
  type WarningDecision,
  type WarningReview,
  type WarningThresholds,
} from '../../../contracts/grades.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { reviewOf, signalsOf, thresholdsProblem, withDefaults } from '../domain/warnings.ts';
import {
  DAY_MS,
  classStanding,
  isManager,
  isStaff,
  iso,
  kit,
  learnersOf,
  mayInUnit,
  notFound,
  rulesFor,
  safeId,
  stale,
  type GradesDeps,
} from './access.ts';

const rulesView = (r: GradeRules): Record<string, unknown> => ({
  unitId: r.unitId,
  warnings: r.warnings,
  normalisers: r.normalisers,
  setBy: r.setBy,
  setAt: iso(r.setAt),
  revision: r.revision,
});
const reviewView = (r: WarningReview): Record<string, unknown> => ({
  id: r.id,
  decision: r.decision,
  ...(r.action !== null ? { action: r.action } : {}),
  note: r.note,
  signals: r.signals.map(s => s.kind),
  reviewedBy: r.reviewedBy,
  reviewedAt: iso(r.reviewedAt),
});
const signalView = (s: Signal): Record<string, unknown> => ({ kind: s.kind, key: s.key, params: s.params, refs: s.refs });

/** The warnings of a class's learners now (learners with none: null). */
async function classWarnings(tx: TenancyTx, tenantId: string, classId: string, now: number) {
  const { warnings: t } = await rulesFor(tx, tenantId, classId);
  const from = now - t.windowDays * DAY_MS;
  const [learners, records, excuses, work, entries, reviews] = await Promise.all([
    learnersOf(tx, classId),
    tx.lessons.records(classId, from, now + 1, null),
    tx.lessons.excuses(classId, from, now + 1, null),
    tx.pending.work({ tenantId, classIds: [classId], learnerId: null, since: from }),
    tx.gradebook.entries(classId, null),
    tx.grades.reviews(tenantId, classId, null),
  ]);
  return {
    thresholds: t,
    learners: learners.map(learnerId => {
      const signals = signalsOf(
        {
          records: records.filter(r => r.learnerId === learnerId),
          excuses: excuses.filter(x => x.learnerId === learnerId),
          work: work.filter(w => w.learnerId === learnerId && w.classId === classId),
          entries: entries.filter(e => e.learnerId === learnerId),
        },
        t,
        now,
      );
      if (!signals.length) return { learnerId, signals, review: null };
      return {
        learnerId,
        signals,
        review: reviewOf(
          signals,
          reviews.filter(r => r.learnerId === learnerId),
          t,
          now,
        ),
      };
    }),
  };
}

export function handleWarningOperations(bus: OperationBus, d: GradesDeps): void {
  const k = kit(d, '/noema/grade');

  /** may the caller see a class's warnings: a teacher of it, whoever oversees it, a manager */
  const staffOfClass = async (tx: TenancyTx, ctx: CallContext, tenantId: string, classId: string) => {
    const s = await classStanding(tx, ctx.principal.id, tenantId, classId);
    return s && (s.teacher || s.manager || s.oversees) ? s : null;
  };

  bus.handle(
    'grade.set_rules',
    async (
      input: {
        tenantId: string;
        unitId?: string;
        warnings?: Partial<WarningThresholds>;
        normalisers?: Normalisers;
        revision: number;
      },
      ctx,
    ) => {
      const op = 'grade.set_rules';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, null, { write: true, person: true });
        if (!g.ok) return g;
        const unitId = input.unitId ?? null;
        if (unitId !== null && !(await tx.school.unit(input.tenantId, unitId)))
          return k.refuse(tx, ctx, input.tenantId, op, unitId, 'unit_unknown', 'There’s no such unit in your school.');
        const may =
          (await isManager(tx, input.tenantId)) ||
          (unitId !== null && (await mayInUnit(tx, person, input.tenantId, unitId, 'unit.manage')));
        if (!may) return k.notAllowed(tx, ctx, input.tenantId, op, unitId);
        const was = (await tx.grades.rules(input.tenantId)).find(r => r.unitId === unitId) ?? null;
        if ((was?.revision ?? 0) !== input.revision) return err(stale(was?.revision ?? 0));
        const base = was ?? (unitId !== null ? await rulesFor(tx, input.tenantId, null) : null);
        const warnings = withDefaults({ ...(base?.warnings ?? {}), ...(input.warnings ?? {}) });
        if (thresholdsProblem(warnings))
          return k.refuse(tx, ctx, input.tenantId, op, unitId, 'thresholds', 'Each threshold is a whole number in its range.');
        const normalisers = input.normalisers ?? base?.normalisers ?? 'assessors';
        if (!NORMALISERS.includes(normalisers)) return k.refuse(tx, ctx, input.tenantId, op, unitId, 'thresholds', 'No such choice.');
        const r: GradeRules = {
          tenantId: input.tenantId,
          unitId,
          warnings,
          normalisers,
          setBy: person,
          setAt: now,
          revision: input.revision + 1,
        };
        if (!(await tx.grades.saveRules(r, input.revision))) return err(stale(input.revision));
        await audited(tx, ctx, now, input.tenantId, op, unitId, [unitId === null ? 'school' : 'unit', normalisers]);
        const ids = await k.emit(tx, [
          k.event(ctx, 'noema.grade.GradeRulesSet.v1', unitId ?? input.tenantId, input.tenantId, { tenantId: input.tenantId, unitId }),
        ]);
        return ok({ data: rulesView(r), events: ids });
      });
    },
  );

  bus.handle('grade.get_rules', async (input: { tenantId: string; classId?: string }, ctx) => {
    const op = 'grade.get_rules';
    return d.transact(ctx.principal.id, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, null);
      if (!g.ok) return g;
      if (!(await isStaff(tx, input.tenantId))) return k.notAllowed(tx, ctx, input.tenantId, op, null);
      const all = await tx.grades.rules(input.tenantId);
      const school = all.find(r => r.unitId === null);
      const inForce = await rulesFor(tx, input.tenantId, input.classId ?? null);
      return ok({
        data: {
          ...(school ? { school: rulesView(school) } : {}),
          units: all.filter(r => r.unitId !== null).map(rulesView),
          inForce: { unitId: inForce.unitId, warnings: inForce.warnings, normalisers: inForce.normalisers },
        },
      });
    });
  });

  bus.handle('agents.list_warnings', async (input: { tenantId: string; classId?: string }, ctx) => {
    const op = 'agents.list_warnings';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'early_warning', { person: true });
      if (!g.ok) return g;
      if (input.classId !== undefined) {
        const s = await staffOfClass(tx, ctx, input.tenantId, input.classId);
        if (!s) {
          await k.denied(tx, ctx, input.tenantId, op, input.classId, 'not_found');
          return err(notFound('class', input.classId));
        }
        const w = await classWarnings(tx, input.tenantId, input.classId, now);
        const rows = w.learners.map(l => ({
          learnerId: l.learnerId,
          warning: l.signals.length
            ? {
                status: l.review ? 'reviewed' : 'new',
                signals: l.signals.map(signalView),
                ...(l.review ? { review: reviewView(l.review) } : {}),
              }
            : null,
        }));
        const flagged = rows.filter(r => r.warning !== null);
        return ok({
          data: {
            classes: [
              {
                classId: input.classId,
                title: s.title,
                suggestions: flagged.length,
                new: flagged.filter(r => r.warning?.status === 'new').length,
                learners: rows,
              },
            ],
            thresholds: w.thresholds,
            at: iso(now),
          },
        });
      }
      // the digest: every class the caller teaches (a manager: every class), counts only
      const manager = await isManager(tx, input.tenantId);
      const standings = await tx.classroom.standings(input.tenantId);
      const classIds = [...standings.entries()]
        .filter(([, s]) => manager || s.teacher)
        .map(([c]) => c)
        .sort()
        .slice(0, GL.maxDigestClasses);
      const classes = [];
      for (const classId of classIds) {
        const space = await tx.classroom.space(classId);
        if (!space) continue;
        const w = await classWarnings(tx, input.tenantId, classId, now);
        const flagged = w.learners.filter(l => l.signals.length);
        classes.push({ classId, title: space.title, suggestions: flagged.length, new: flagged.filter(l => !l.review).length });
      }
      return ok({ data: { classes, at: iso(now) } });
    });
  });

  bus.handle(
    'agents.acknowledge_warning',
    async (
      input: {
        tenantId: string;
        classId: string;
        learnerId: string;
        seen: readonly string[];
        decision: WarningDecision;
        action?: WarningAction;
        note?: string;
      },
      ctx,
    ) => {
      const op = 'agents.acknowledge_warning';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'early_warning', { write: true, person: true });
        if (!g.ok) return g;
        if (!(await staffOfClass(tx, ctx, input.tenantId, input.classId))) {
          await k.denied(tx, ctx, input.tenantId, op, input.classId, 'not_found');
          return err(notFound('class', input.classId));
        }
        if ((input.decision === 'act') !== (input.action !== undefined))
          return k.refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.learnerId,
            'action_needed',
            'Say what you will do when you act, and only then.',
          );
        const w = await classWarnings(tx, input.tenantId, input.classId, now);
        const l = w.learners.find(x => x.learnerId === input.learnerId);
        if (!l || !l.signals.length)
          return k.refuse(tx, ctx, input.tenantId, op, input.learnerId, 'no_warning', 'There’s no warning about this learner now.');
        const kinds = [...l.signals.map(s => s.kind)].sort();
        if (kinds.join() !== [...new Set(input.seen)].sort().join())
          return k.refuse(
            tx,
            ctx,
            input.tenantId,
            op,
            input.learnerId,
            'warning_changed',
            'The warning changed since you opened it: look again.',
            {
              signals: kinds,
            },
          );
        const r: WarningReview = {
          id: safeId('wr_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          learnerId: input.learnerId,
          signals: l.signals,
          decision: input.decision,
          action: input.action ?? null,
          note: (input.note ?? '').trim(),
          reviewedBy: person,
          reviewedAt: now,
        };
        await tx.grades.addReview(r);
        // the audit keeps codes, never the note
        await audited(tx, ctx, now, input.tenantId, op, r.id, [r.decision, ...(r.action ? [r.action] : []), ...kinds]);
        const ids = await k.emit(tx, [
          k.event(ctx, 'noema.agents.EarlyWarningReviewed.v1', r.id, input.tenantId, {
            tenantId: input.tenantId,
            classId: input.classId,
            reviewId: r.id,
          }),
        ]);
        return ok({ data: reviewView(r), events: ids });
      });
    },
  );
}
