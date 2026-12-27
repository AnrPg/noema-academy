/**
 * Normalisation on the operation bus (plan S1-GRD, docs/adr/091): grade.preview_normalisation, grade.apply_normalisation,
 * grade.get_normalisation, grade.revert_normalisation. Behind the tenant's switch `normalisation`; people only.
 *
 *  · A run adjusts the standing grade entries of one assessment — one category of one or more classes, of one assignment
 *    or dated in a span — one entry per learner, at least MIN_GROUP learners. The method is a Strategy
 *    (src/features/gradebook/domain/normalise.ts): z or T score, percentile, a curve, or IRT over the item responses of
 *    an exam (src/features/gradebook/domain/irt.ts, read through the ItemResponseSource port). IRT adjusts only grades
 *    the exam's results wrote (the port's `entries`): a scope with any other grade is refused (irt_exam_scope).
 *  · Preview first: the same numbers, nothing kept. Applying keeps the run and each adjusted value apart from the entry:
 *    the raw grade never changes. At most one run in force adjusts an entry; reverting a run (with a reason) puts every
 *    entry back to its raw grade, and the run stays in the history.
 *  · Who: the school's rules for each class say (src/contracts/grades.ts NORMALISERS): the managers; or also whoever has a
 *    role allowing learner.assess in the class's unit or above; or also the class's teachers.
 *  · The gradebook shows the adjusted value beside the raw one, and the final grade worked out from the adjusted values
 *    beside the raw final (grade.get_gradebook).
 */
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { Scale } from '../../../contracts/gradebook.ts';
import {
  GRADES_LIMITS as GL,
  MIN_GROUP,
  type IrtModel,
  type NormMethod,
  type NormParams,
  type NormalisationRun,
  type NormalisedMark,
  type RunScope,
  type RunSummary,
} from '../../../contracts/grades.ts';
import type { ItemResponseSource } from '../../../ports/item-responses.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { standing } from '../domain/book.ts';
import { estimate } from '../domain/irt.ts';
import { adjust, adjustByIrt, paramsProblem, statsOf, type Adjusted, type RawMark } from '../domain/normalise.ts';
import { builtinScale, toLabel } from '../domain/scales.ts';
import { classStanding, iso, kit, notFound, rulesFor, safeId, type GradesDeps } from './access.ts';

export interface NormalisationDeps extends GradesDeps {
  /** where IRT reads an exam's item responses (src/ports/item-responses.ts) */
  readonly itemResponses: ItemResponseSource;
}

interface ScopeInput {
  readonly classIds: readonly string[];
  readonly category: string;
  readonly assignmentId?: string;
  readonly from?: string;
  readonly to?: string;
}
interface RunInput {
  readonly tenantId: string;
  readonly scope: ScopeInput;
  readonly method: NormMethod;
  readonly params?: NormParams;
}

const round = (x: number): number => Math.round(x * 100) / 100;

export const runView = (r: NormalisationRun): Record<string, unknown> => ({
  id: r.id,
  scope: {
    classIds: r.scope.classIds,
    category: r.scope.category,
    ...(r.scope.assignmentId !== null ? { assignmentId: r.scope.assignmentId } : {}),
    ...(r.scope.from !== null ? { from: iso(r.scope.from) } : {}),
    ...(r.scope.to !== null ? { to: iso(r.scope.to) } : {}),
  },
  method: r.method,
  params: r.params,
  summary: r.summary,
  status: r.status,
  appliedBy: r.appliedBy,
  appliedAt: iso(r.appliedAt),
  ...(r.revertedBy !== null && r.revertedAt !== null
    ? { revertedBy: r.revertedBy, revertedAt: iso(r.revertedAt), revertReason: r.revertReason }
    : {}),
});

export function handleNormalisationOperations(bus: OperationBus, d: NormalisationDeps): void {
  const k = kit(d, '/noema/grade');

  /** may the caller normalise in every class named (the school's rules for each), and their scales; or a refusal */
  const mayRun = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, classIds: readonly string[]) => {
    const scales = new Map<string, Scale>();
    for (const classId of classIds) {
      const s = await classStanding(tx, ctx.principal.id, tenantId, classId);
      if (!s || !(s.teacher || s.manager || s.oversees)) {
        await k.denied(tx, ctx, tenantId, op, classId, 'not_found');
        return { error: notFound('class', classId) } as const;
      }
      const { normalisers } = await rulesFor(tx, tenantId, classId);
      const may = s.manager || (normalisers !== 'managers' && s.assessor) || (normalisers === 'teachers' && s.teacher);
      if (!may) return { refused: await k.notAllowed(tx, ctx, tenantId, op, classId) } as const;
      const book = await tx.gradebook.book(tenantId, classId);
      const scale = book ? (builtinScale(book.scale) ?? (await tx.gradebook.scale(book.scale))) : null;
      if (book && scale) scales.set(classId, scale);
    }
    return { scales } as const;
  };

  /** the scope's entries (one per learner), the marks a method adjusts, and the method's result; or a refusal */
  const work = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    input: RunInput,
  ): Promise<
    Result<{
      scope: RunScope;
      params: NormParams;
      adjusted: readonly Adjusted[];
      summary: RunSummary;
      scales: ReadonlyMap<string, Scale>;
      conflicts: readonly string[];
    }>
  > => {
    const t = input.tenantId;
    const classIds = [...new Set(input.scope.classIds)].sort();
    const params = input.params ?? {};
    const from = input.scope.from !== undefined ? Date.parse(input.scope.from) : null;
    const to = input.scope.to !== undefined ? Date.parse(input.scope.to) : null;
    const byAssignment = input.scope.assignmentId !== undefined;
    if (
      !classIds.length ||
      classIds.length > GL.maxRunClasses ||
      byAssignment === (from !== null && to !== null) ||
      (!byAssignment && !((to ?? 0) > (from ?? 0)))
    )
      return k.refuse(tx, ctx, t, op, null, 'scope', 'Name one assessment: an assignment, or a span of days, of one category.');
    if ((from === null) !== (to === null) && !byAssignment)
      return k.refuse(tx, ctx, t, op, null, 'scope', 'Name one assessment: an assignment, or a span of days, of one category.');
    if (paramsProblem(input.method, params)) return k.refuse(tx, ctx, t, op, null, 'params', 'These settings don’t fit the method.');
    const who = await mayRun(tx, ctx, op, t, classIds);
    if ('error' in who) return err(who.error);
    if ('refused' in who) return who.refused;
    const scope: RunScope = { classIds, category: input.scope.category, assignmentId: input.scope.assignmentId ?? null, from, to };
    // the standing entries of the assessment, one per learner
    const marks: RawMark[] = [];
    const twice: string[] = [];
    for (const classId of classIds) {
      const book = await tx.gradebook.book(t, classId);
      if (!book || !book.categories.some(c => c.key === scope.category))
        return k.refuse(tx, ctx, t, op, classId, 'scope', 'Every class of the run has that category in its gradebook.', { classId });
      const counted = standing(await tx.gradebook.entries(classId, null)).filter(
        e =>
          e.category === scope.category &&
          (byAssignment ? e.assignmentId === scope.assignmentId : e.takenAt >= (from as number) && e.takenAt < (to as number)),
      );
      const seen = new Set<string>();
      for (const e of counted) {
        if (seen.has(e.learnerId) || marks.some(m => m.learnerId === e.learnerId)) twice.push(e.learnerId);
        seen.add(e.learnerId);
        marks.push({ entryId: e.id, learnerId: e.learnerId, classId, raw: e.score });
      }
    }
    if (twice.length)
      return k.refuse(tx, ctx, t, op, null, 'one_entry_each', 'Each learner has one grade in the assessment: narrow it down.', {
        learners: [...new Set(twice)].sort(),
      });
    if (marks.length < MIN_GROUP)
      return k.refuse(tx, ctx, t, op, null, 'group_too_small', `A group needs at least ${String(MIN_GROUP)} learners.`, { min: MIN_GROUP });
    const active = new Set<string>();
    for (const classId of classIds) for (const m of await tx.grades.marks(t, { classId, active: true })) active.add(m.entryId);
    const conflicts = marks.filter(m => active.has(m.entryId)).map(m => m.entryId);
    const raw = statsOf(marks.map(m => m.raw));
    let adjusted: readonly Adjusted[];
    let irt: RunSummary['irt'];
    const warnings: string[] = [];
    if (input.method === 'irt') {
      const responses = await d.itemResponses.responses(tx, t, params.examId as string);
      if (responses === null) return err(notFound('exam', params.examId));
      // IRT adjusts only the grades the exam's own results wrote (S2-02): every entry in scope is one of them
      const linked = (await d.itemResponses.entries(tx, t, params.examId as string)) ?? new Set<string>();
      const foreign = marks.filter(m => !linked.has(m.entryId)).map(m => m.entryId);
      if (foreign.length)
        return k.refuse(
          tx,
          ctx,
          t,
          op,
          null,
          'irt_exam_scope',
          'These grades are not that exam’s results: IRT adjusts only the exam’s own grades.',
          {
            entries: foreign.slice(0, 50),
          },
        );
      if (responses.length > GL.maxResponses) return k.refuse(tx, ctx, t, op, null, 'params', 'Too many responses for one run.');
      if (!responses.length) return k.refuse(tx, ctx, t, op, null, 'irt_no_responses', 'The exam has no item responses yet.');
      const model = params.model as IrtModel;
      const res = estimate(model, responses);
      if (typeof res === 'string') {
        const rule = res === 'params' ? 'irt_items' : res;
        return k.refuse(tx, ctx, t, op, null, rule, 'IRT can’t be estimated from these responses.');
      }
      if (!res.converged)
        return k.refuse(tx, ctx, t, op, null, 'irt_no_convergence', 'The estimation did not settle: try the other model or more data.', {
          iterations: res.iterations,
        });
      const by = adjustByIrt(res, marks);
      if (by.adjusted.length < MIN_GROUP)
        return k.refuse(tx, ctx, t, op, null, 'group_too_small', `A group needs at least ${String(MIN_GROUP)} learners.`, {
          min: MIN_GROUP,
        });
      adjusted = by.adjusted;
      // few learners, or few items (a short exam's estimates are rough even after the bias correction, S2-13)
      if (res.persons.size < (model === '2pl' ? 100 : 30) || res.items.length < GL.fewIrtItems) warnings.push('small_sample');
      if (res.items.some(x => x.infit !== undefined && (x.infit < 0.5 || x.infit > 1.5))) warnings.push('item_misfit');
      if (by.skipped.length) warnings.push('skipped');
      irt = {
        model,
        iterations: res.iterations,
        converged: res.converged,
        logLikelihood: round(res.logLikelihood),
        items: res.items.map(x => ({
          ...x,
          difficulty: round(x.difficulty),
          ...(x.discrimination !== undefined ? { discrimination: round(x.discrimination) } : {}),
          ...(x.thresholds !== undefined ? { thresholds: x.thresholds.map(round) } : {}),
          ...(x.infit !== undefined ? { infit: round(x.infit) } : {}),
          ...(x.outfit !== undefined ? { outfit: round(x.outfit) } : {}),
        })),
        excludedItems: res.excludedItems,
        skipped: by.skipped,
      };
    } else {
      const a = adjust(input.method, params, marks);
      if (typeof a === 'string') return k.refuse(tx, ctx, t, op, null, a, 'These grades can’t be adjusted that way.');
      adjusted = a;
    }
    const adj = statsOf(adjusted.map(m => m.adjusted));
    const clipped = adjusted.filter(m => m.clipped).length;
    if (clipped) warnings.push('clipped');
    const summary: RunSummary = {
      n: marks.length,
      mean: round(raw.mean),
      sd: round(raw.sd),
      adjustedN: adjusted.length,
      adjustedMean: round(adj.mean),
      adjustedSd: round(adj.sd),
      clipped,
      ...(irt ? { irt } : {}),
      warnings,
    };
    return ok({ scope, params, adjusted, summary, scales: who.scales, conflicts });
  };

  const markView = (m: Adjusted | NormalisedMark, scales: ReadonlyMap<string, Scale>): Record<string, unknown> => {
    const s = scales.get(m.classId);
    return {
      entryId: m.entryId,
      learnerId: m.learnerId,
      classId: m.classId,
      raw: m.raw,
      adjusted: m.adjusted,
      value: m.value,
      ...(s ? { rawLabel: toLabel(s.def, m.raw), adjustedLabel: toLabel(s.def, m.adjusted) } : {}),
    };
  };

  bus.handle('grade.preview_normalisation', async (input: RunInput, ctx) => {
    const op = 'grade.preview_normalisation';
    return d.transact(ctx.principal.id, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'normalisation', { person: true });
      if (!g.ok) return g;
      const w = await work(tx, ctx, op, input);
      if (!w.ok) return w;
      return ok({
        data: {
          method: input.method,
          params: w.value.params,
          marks: w.value.adjusted.map(m => markView(m, w.value.scales)),
          summary: w.value.summary,
          alreadyNormalised: w.value.conflicts,
        },
      });
    });
  });

  bus.handle('grade.apply_normalisation', async (input: RunInput, ctx) => {
    const op = 'grade.apply_normalisation';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'normalisation', { write: true, person: true });
      if (!g.ok) return g;
      const w = await work(tx, ctx, op, input);
      if (!w.ok) return w;
      if (w.value.conflicts.length)
        return k.refuse(
          tx,
          ctx,
          input.tenantId,
          op,
          null,
          'already_normalised',
          'Some of these grades are adjusted by a run in force: revert it first.',
          {
            entries: w.value.conflicts,
          },
        );
      const run: NormalisationRun = {
        id: safeId('nr_', d.newId()),
        tenantId: input.tenantId,
        scope: w.value.scope,
        method: input.method,
        params: w.value.params,
        summary: w.value.summary,
        status: 'active',
        appliedBy: person,
        appliedAt: now,
        revertedBy: null,
        revertedAt: null,
        revertReason: '',
      };
      const marks: NormalisedMark[] = w.value.adjusted.map(m => ({
        runId: run.id,
        tenantId: input.tenantId,
        classId: m.classId,
        entryId: m.entryId,
        learnerId: m.learnerId,
        raw: m.raw,
        adjusted: m.adjusted,
        value: m.value,
        status: 'active',
        appliedBy: person,
      }));
      await tx.grades.addRun(run, marks);
      await audited(tx, ctx, now, input.tenantId, op, run.id, [run.method, String(marks.length), ...w.value.summary.warnings]);
      const ids = await k.emit(tx, [
        k.event(ctx, 'noema.grade.NormalisationApplied.v1', run.id, input.tenantId, {
          tenantId: input.tenantId,
          runId: run.id,
          classIds: run.scope.classIds,
        }),
      ]);
      return ok({ data: { run: runView(run), marks: marks.map(m => markView(m, w.value.scales)) }, events: ids });
    });
  });

  bus.handle('grade.get_normalisation', async (input: { tenantId: string; runId?: string; classId?: string }, ctx) => {
    const op = 'grade.get_normalisation';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'normalisation');
      if (!g.ok) return g;
      const readable = async (classId: string) => {
        const s = await classStanding(tx, person, input.tenantId, classId);
        return !!s && (s.teacher || s.manager || s.oversees);
      };
      if (input.runId !== undefined) {
        const run = await tx.grades.run(input.tenantId, input.runId);
        if (!run || !(await Promise.all(run.scope.classIds.map(readable))).some(Boolean)) return err(notFound('run', input.runId));
        const scales = new Map<string, Scale>();
        for (const classId of run.scope.classIds) {
          const book = await tx.gradebook.book(input.tenantId, classId);
          const s = book ? (builtinScale(book.scale) ?? (await tx.gradebook.scale(book.scale))) : null;
          if (s) scales.set(classId, s);
        }
        const marks = await tx.grades.marks(input.tenantId, { runId: run.id });
        return ok({ data: { run: runView(run), marks: marks.map(m => ({ ...markView(m, scales), status: m.status })) } });
      }
      if (input.classId === undefined || !(await readable(input.classId))) return err(notFound('class', input.classId));
      return ok({ data: { runs: (await tx.grades.runs(input.tenantId, input.classId)).map(runView) } });
    });
  });

  bus.handle('grade.revert_normalisation', async (input: { tenantId: string; runId: string; reason?: string }, ctx) => {
    const op = 'grade.revert_normalisation';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'normalisation', { write: true, person: true });
      if (!g.ok) return g;
      const run = await tx.grades.run(input.tenantId, input.runId);
      if (!run) return err(notFound('run', input.runId));
      const who = await mayRun(tx, ctx, op, input.tenantId, run.scope.classIds);
      if ('error' in who) return err(who.error);
      if ('refused' in who) return who.refused;
      if (run.status !== 'active') return k.refuse(tx, ctx, input.tenantId, op, run.id, 'run_reverted', 'That run was reverted already.');
      // the undo record is part of the high-risk audit trail: it says why (S2-14)
      const reason = (input.reason ?? '').trim();
      if (!reason) return k.refuse(tx, ctx, input.tenantId, op, run.id, 'reason_missing', 'Say why this adjustment is undone.');
      if (!(await tx.grades.revertRun(input.tenantId, run.id, person, now, reason)))
        return k.refuse(tx, ctx, input.tenantId, op, run.id, 'run_reverted', 'That run was reverted already.');
      await audited(tx, ctx, now, input.tenantId, op, run.id, [run.method]);
      const ids = await k.emit(tx, [
        k.event(ctx, 'noema.grade.NormalisationReverted.v1', run.id, input.tenantId, { tenantId: input.tenantId, runId: run.id }),
      ]);
      const back = { ...run, status: 'reverted' as const, revertedBy: person, revertedAt: now, revertReason: reason };
      return ok({ data: { run: runView(back) }, events: ids });
    });
  });
}
