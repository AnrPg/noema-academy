/**
 * An exam's final results as the diagnosis reads them (plan LX-EXAM, docs/adr/090): FinalResultsSource built over S1-ASM's
 * ExamStore and S1-MARK's MarkingExtension (src/ports/exam-results.ts). Read only.
 *
 *  · From S1-ASM: each sitting (absent learners have none to read), its variant's items with the versions they used (kind,
 *    outcomes, points), and the levels of the exam's rubric (the plan's: an oral or practical exam's) on the sheet `exam`. The
 *    oral check of a written exam (sheet `check`) is about authenticity, not learning: it is never read here.
 *  · From S1-MARK (the extension): whether the scores are final, and the final marked responses of written items (the
 *    points, the option chosen, whether help was given). Without an extension nothing is final.
 */
import type { FinalCriterionMark, FinalItemResponse, FinalSitting } from '../../contracts/exam-diagnosis.ts';
import type { ExamItemVersion } from '../../contracts/exams.ts';
import type { FinalResultsSource, MarkingExtension, WrittenResponse } from '../../ports/exam-results.ts';

const key = (itemId: string, version: number): string => `${itemId}|${String(version)}`;

export function examFinalResults(marking: MarkingExtension | null): FinalResultsSource {
  return {
    finalisation: (tx, tenantId, examId) => (marking ? marking.finalisation(tx, tenantId, examId) : Promise.resolve(null)),
    regradedAfter: (tx, tenantId, examId, learnerId, since) =>
      marking ? marking.regradedAfter(tx, tenantId, examId, learnerId, since) : Promise.resolve(false),
    async results(tx, tenantId, examId) {
      const exam = await tx.exams.exam(tenantId, examId);
      if (!exam) return [];
      const plan = await tx.exams.plan(tenantId, examId);
      const sittings = (await tx.exams.sittings(tenantId, examId)).filter(s => s.status !== 'absent');
      const written = marking ? await marking.written(tx, tenantId, examId) : [];
      const answers = new Map<string, WrittenResponse>(written.map(w => [`${w.learnerId}|${key(w.itemId, w.version)}`, w]));
      // the exam's rubric (an oral or practical exam's, or a written one's practical part): its sheet `exam`
      const rubric = plan?.rubric ?? [];
      const marks = rubric.length ? await tx.exams.marks(tenantId, examId, { sheet: 'exam' }) : [];
      const versions = new Map<string, ExamItemVersion>();
      const out: FinalSitting[] = [];
      for (const s of sittings) {
        const items: FinalItemResponse[] = [];
        const v = s.variantId !== null ? await tx.exams.variant(tenantId, s.variantId) : null;
        if (v) {
          const missing = v.items.filter(i => !versions.has(key(i.itemId, i.version)));
          if (missing.length) for (const x of await tx.exams.itemVersions(tenantId, missing)) versions.set(key(x.itemId, x.version), x);
          for (const [n, i] of v.items.entries()) {
            const content = versions.get(key(i.itemId, i.version))?.content;
            const r = answers.get(`${s.learnerId}|${key(i.itemId, i.version)}`);
            items.push({
              position: n + 1,
              itemId: i.itemId,
              version: i.version,
              kind: content?.kind ?? 'open',
              outcomes: [...new Set([i.outcomeId, ...(content?.outcomes ?? [])])],
              level: i.level,
              family: i.family,
              points: r?.points ?? null,
              maxPoints: i.points,
              choice: content?.kind === 'choice' ? (r?.choice ?? null) : null,
              supported: r?.supported ?? false,
            });
          }
        }
        const criteria: FinalCriterionMark[] = [];
        for (const c of rubric) {
          const m = marks.find(x => x.learnerId === s.learnerId && x.criterion === c.id);
          if (!m) continue;
          criteria.push({
            criterion: c.id,
            title: c.title,
            level: m.level,
            levelLabel: c.levels.find(l => l.id === m.level)?.label ?? m.level,
            points: m.points,
            maxPoints: Math.max(0, ...c.levels.map(l => l.points)),
          });
        }
        out.push({ learnerId: s.learnerId, classId: s.classId, unitId: s.unitId, comparable: s.comparable, items, criteria });
      }
      return out;
    },
  };
}
