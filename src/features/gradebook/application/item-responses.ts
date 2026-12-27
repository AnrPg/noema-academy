/**
 * The item responses IRT reads (plan S1-GRD, docs/adr/091; the port: src/ports/item-responses.ts).
 *
 * Now: an exam's oral and practical sheets (S1-ASM) — each criterion of the exam's rubric is an item, its levels the
 * categories in the order of their points (the lowest 0), the mark a learner was given on the exam's sheet (not the short
 * oral check's) the category they reached. Read as the caller, so only an exam's staff read them.
 *
 * S1-MARK adds the written answers' scores per item: its integrator passes `combinedResponses(examSheetResponses, <its
 * source>)` to handleGradesOperations (src/composition/api.ts), each written item's points as its max (whole points).
 */
import type { ItemResponse } from '../../../contracts/grades.ts';
import type { ItemResponseSource } from '../../../ports/item-responses.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';

export const examSheetResponses: ItemResponseSource = {
  async responses(tx, tenantId, examId) {
    const [exam, plan] = await Promise.all([tx.exams.exam(tenantId, examId), tx.exams.plan(tenantId, examId)]);
    if (!exam || !plan) return null;
    const marks = await tx.exams.marks(tenantId, examId, { sheet: 'exam' });
    const out: ItemResponse[] = [];
    for (const c of plan.rubric) {
      const points = [...new Set(c.levels.map(l => l.points))].sort((a, b) => a - b);
      if (points.length < 2) continue;
      const rank = new Map(c.levels.map(l => [l.id, points.indexOf(l.points)]));
      for (const m of marks) {
        if (m.criterion !== c.id) continue;
        const score = rank.get(m.level) ?? points.indexOf(m.points);
        if (score >= 0) out.push({ learnerId: m.learnerId, item: c.id, score, max: points.length - 1 });
      }
    }
    return out;
  },
  entries: resultEntries,
};

/**
 * The gradebook entries an exam's results wrote: S1-MARK's release records one per script (and an upheld appeal one more,
 * replacing it), and the script keeps their ids — for an oral or practical exam too, whose results come from its sheets.
 */
export async function resultEntries(tx: TenancyTx, tenantId: string, examId: string): Promise<ReadonlySet<string> | null> {
  if (!(await tx.exams.exam(tenantId, examId))) return null;
  return new Set((await tx.marking.scripts(tenantId, examId)).flatMap(s => s.entries));
}

/** Several sources as one: the responses of each that knows the exam (null when none does). */
export const combinedResponses = (...sources: readonly ItemResponseSource[]): ItemResponseSource => ({
  async responses(tx, tenantId, examId) {
    let any = false;
    const out: ItemResponse[] = [];
    for (const s of sources) {
      const rs = await s.responses(tx, tenantId, examId);
      if (rs === null) continue;
      any = true;
      out.push(...rs);
    }
    return any ? out : null;
  },
  async entries(tx, tenantId, examId) {
    let any = false;
    const out = new Set<string>();
    for (const s of sources) {
      const es = await s.entries(tx, tenantId, examId);
      if (es === null) continue;
      any = true;
      for (const e of es) out.add(e);
    }
    return any ? out : null;
  },
});
