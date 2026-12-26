/**
 * ExamStore in memory, as cloud/sql/institutions/051_exams.sql: the generated row rules (policyOf), the keys (an item's
 * versions, an exam's plan, variants, sittings and marks lean on it), a version never changed, a sitting's variant let go
 * when the variants are drawn again (on delete set null), and a mark kept only when it is the latest given. Its tables
 * live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { CriterionMark, Exam, ExamItem, ExamItemVersion, ExamPlan, Sitting, Variant } from '../../contracts/exams.ts';
import type { ExamQuery, ExamStore } from '../../ports/exams.ts';

export interface ExamTables {
  examItems: Map<string, ExamItem>;
  /** key: tenant \u0000 item \u0000 version */
  examItemVersions: Map<string, ExamItemVersion>;
  exams: Map<string, Exam>;
  /** key: tenant \u0000 exam */
  examPlans: Map<string, ExamPlan>;
  examVariants: Map<string, Variant>;
  /** key: tenant \u0000 exam \u0000 learner */
  examSittings: Map<string, Sitting>;
  /** key: tenant \u0000 exam \u0000 learner \u0000 sheet \u0000 criterion */
  examMarks: Map<string, CriterionMark>;
}

export const emptyExamTables = (): ExamTables => ({
  examItems: new Map(),
  examItemVersions: new Map(),
  exams: new Map(),
  examPlans: new Map(),
  examVariants: new Map(),
  examSittings: new Map(),
  examMarks: new Map(),
});

/** A copy of the exams' tables (a unit of work's rollback point). */
export const copyExamTables = (t: ExamTables): ExamTables => ({
  examItems: new Map(t.examItems),
  examItemVersions: new Map(t.examItemVersions),
  exams: new Map(t.exams),
  examPlans: new Map(t.examPlans),
  examVariants: new Map(t.examVariants),
  examSittings: new Map(t.examSittings),
  examMarks: new Map(t.examMarks),
});

const k = (...parts: (string | number)[]): string => parts.map(String).join('\u0000');
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const freeze = <T extends object>(x: T): T => Object.freeze(structuredClone(x));

export function examsFor(db: { t: ExamTables }, f: RowFacts): ExamStore {
  const P = {
    item: policyOf('exam_items'),
    ver: policyOf('exam_item_versions'),
    exam: policyOf('exams'),
    plan: policyOf('exam_plans'),
    variant: policyOf('exam_variants'),
    sitting: policyOf('exam_sittings'),
    mark: policyOf('exam_marks'),
  };
  const ok = (rule: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean =>
    rule !== undefined && rowAllowed(rule, row, f);
  const itemRow = (i: ExamItem) => ({ tenant_id: i.tenantId, unit_id: i.unitId, created_by: i.createdBy, updated_by: i.updatedBy });
  const verRow = (v: ExamItemVersion) => ({ tenant_id: v.tenantId, made_by: v.madeBy });
  const examRow = (e: Exam) => ({
    tenant_id: e.tenantId,
    class_id: e.classId,
    unit_id: e.unitId,
    created_by: e.createdBy,
    updated_by: e.updatedBy,
  });
  const planRow = (p: ExamPlan) => ({ tenant_id: p.tenantId, class_id: p.classId, unit_id: p.unitId, updated_by: p.updatedBy });
  const varRow = (v: Variant) => ({ tenant_id: v.tenantId, class_id: v.classId, unit_id: v.unitId, generated_by: v.generatedBy });
  const sitRow = (s: Sitting) => ({
    tenant_id: s.tenantId,
    class_id: s.classId,
    unit_id: s.unitId,
    learner_id: s.learnerId,
    updated_by: s.updatedBy,
  });
  const markRow = (m: CriterionMark) => ({
    tenant_id: m.tenantId,
    class_id: m.classId,
    unit_id: m.unitId,
    learner_id: m.learnerId,
    marked_by: m.markedBy,
  });
  const examOf = (tenantId: string, id: string): Exam | undefined => {
    const e = db.t.exams.get(id);
    return e && e.tenantId === tenantId ? e : undefined;
  };

  return {
    addItem(item, first) {
      if (db.t.examItems.has(item.id)) return Promise.reject(new Error('duplicate key: exam_items'));
      if (!ok(P.item.insert, itemRow(item))) return refused('this item');
      if (first.itemId !== item.id || first.version !== item.version || !ok(P.ver.insert, verRow(first))) return refused('this version');
      db.t.examItems.set(item.id, freeze(item));
      db.t.examItemVersions.set(k(first.tenantId, first.itemId, first.version), freeze(first));
      return Promise.resolve();
    },
    saveItem(item, expected, next) {
      const was = db.t.examItems.get(item.id);
      if (!was || was.tenantId !== item.tenantId || was.version !== expected) return Promise.resolve(false);
      if (!ok(P.item.select, itemRow(was)) || !ok(P.item.update, itemRow(was))) return Promise.resolve(false);
      if (!ok(P.item.updateCheck ?? P.item.update, itemRow(item))) return refused('this item');
      if (next) {
        if (next.version !== expected + 1 || item.version !== next.version || next.itemId !== item.id)
          return Promise.reject(new Error('a version follows the current one'));
        if (db.t.examItemVersions.has(k(next.tenantId, next.itemId, next.version)))
          return Promise.reject(new Error('duplicate key: exam_item_versions'));
        if (!ok(P.ver.insert, verRow(next))) return refused('this version');
        db.t.examItemVersions.set(k(next.tenantId, next.itemId, next.version), freeze(next));
      } else if (item.version !== expected) return Promise.reject(new Error('the version changes only with a new one'));
      db.t.examItems.set(item.id, freeze(item));
      return Promise.resolve(true);
    },
    item(tenantId, id) {
      const i = db.t.examItems.get(id);
      return Promise.resolve(i && i.tenantId === tenantId && ok(P.item.select, itemRow(i)) ? i : null);
    },
    itemVersions(tenantId, refs) {
      const out: ExamItemVersion[] = [];
      for (const r of refs) {
        const v = db.t.examItemVersions.get(k(tenantId, r.itemId, r.version));
        if (v && ok(P.ver.select, verRow(v))) out.push(v);
      }
      return Promise.resolve(out);
    },
    bank(tenantId, q) {
      const units = new Set(q.units);
      const out = [];
      for (const i of db.t.examItems.values()) {
        if (i.tenantId !== tenantId || !ok(P.item.select, itemRow(i))) continue;
        if (!q.retired && i.status !== 'active') continue;
        if (!units.has(i.unitId) && !i.sharedWith.some(u => units.has(u))) continue;
        const v = db.t.examItemVersions.get(k(tenantId, i.id, i.version));
        if (v && ok(P.ver.select, verRow(v))) out.push(Object.freeze({ item: i, content: v.content }));
      }
      return Promise.resolve(out.sort((a, b) => a.item.id.localeCompare(b.item.id)));
    },

    createExam(exam, plan) {
      if (db.t.exams.has(exam.id)) return Promise.reject(new Error('duplicate key: exams'));
      if (!ok(P.exam.insert, examRow(exam))) return refused('this exam');
      if (plan.examId !== exam.id || plan.tenantId !== exam.tenantId || !ok(P.plan.insert, planRow(plan))) return refused('this plan');
      db.t.exams.set(exam.id, freeze(exam));
      db.t.examPlans.set(k(plan.tenantId, plan.examId), freeze(plan));
      return Promise.resolve();
    },
    exam(tenantId, id) {
      const e = examOf(tenantId, id);
      return Promise.resolve(e && ok(P.exam.select, examRow(e)) ? e : null);
    },
    exams(tenantId, q: ExamQuery) {
      const classes = q.classIds ? new Set(q.classIds) : null;
      const units = q.unitIds ? new Set(q.unitIds) : null;
      const list = [...db.t.exams.values()].filter(
        e =>
          e.tenantId === tenantId &&
          ok(P.exam.select, examRow(e)) &&
          (q.termId === undefined || e.termId === q.termId) &&
          (q.kind === undefined || e.kind === q.kind) &&
          (!classes || (e.classId !== null && classes.has(e.classId))) &&
          (!units || (e.unitId !== null && units.has(e.unitId))) &&
          (q.from === undefined || (e.startsAt !== null && e.startsAt >= q.from)) &&
          (q.to === undefined || (e.startsAt !== null && e.startsAt < q.to)),
      );
      return Promise.resolve(list.sort((a, b) => (a.startsAt ?? Infinity) - (b.startsAt ?? Infinity) || a.id.localeCompare(b.id)));
    },
    saveExam(exam, expected) {
      const was = examOf(exam.tenantId, exam.id);
      if (!was || was.revision !== expected || !ok(P.exam.select, examRow(was)) || !ok(P.exam.update, examRow(was)))
        return Promise.resolve(false);
      if (!ok(P.exam.updateCheck ?? P.exam.update, examRow(exam))) return refused('this exam');
      db.t.exams.set(exam.id, freeze({ ...exam, revision: expected + 1 }));
      return Promise.resolve(true);
    },
    plan(tenantId, examId) {
      const p = db.t.examPlans.get(k(tenantId, examId));
      return Promise.resolve(p && ok(P.plan.select, planRow(p)) ? p : null);
    },
    savePlan(plan, expected) {
      const key = k(plan.tenantId, plan.examId);
      const was = db.t.examPlans.get(key);
      if (!was || was.revision !== expected || !ok(P.plan.select, planRow(was)) || !ok(P.plan.update, planRow(was)))
        return Promise.resolve(false);
      if (!ok(P.plan.updateCheck ?? P.plan.update, planRow(plan))) return refused('this plan');
      db.t.examPlans.set(key, freeze({ ...plan, revision: expected + 1 }));
      return Promise.resolve(true);
    },

    replaceVariants(tenantId, examId, variants) {
      if (!examOf(tenantId, examId)) return Promise.reject(new Error('no such exam'));
      const old = [...db.t.examVariants.values()].filter(v => v.tenantId === tenantId && v.examId === examId);
      for (const v of old) if (!ok(P.variant.delete, varRow(v))) return refused('removing a variant');
      for (const v of variants)
        if (v.tenantId !== tenantId || v.examId !== examId || !ok(P.variant.insert, varRow(v))) return refused('this variant');
      const numbers = new Set(variants.map(v => v.number));
      if (numbers.size !== variants.length) return Promise.reject(new Error('duplicate key: exam_variants number'));
      const gone = new Set(old.map(v => v.id));
      for (const id of gone) db.t.examVariants.delete(id);
      // on delete set null: the sittings let their variant go
      for (const [key, s] of db.t.examSittings)
        if (s.variantId !== null && gone.has(s.variantId)) db.t.examSittings.set(key, Object.freeze({ ...s, variantId: null }));
      for (const v of variants) db.t.examVariants.set(v.id, freeze(v));
      return Promise.resolve();
    },
    variants(tenantId, examId) {
      return Promise.resolve(
        [...db.t.examVariants.values()]
          .filter(v => v.tenantId === tenantId && v.examId === examId && ok(P.variant.select, varRow(v)))
          .sort((a, b) => a.number - b.number),
      );
    },
    variant(tenantId, id) {
      const v = db.t.examVariants.get(id);
      return Promise.resolve(v && v.tenantId === tenantId && ok(P.variant.select, varRow(v)) ? v : null);
    },

    saveSitting(s, expected) {
      const key = k(s.tenantId, s.examId, s.learnerId);
      const was = db.t.examSittings.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!examOf(s.tenantId, s.examId)) return Promise.reject(new Error('no such exam'));
        if (!ok(P.sitting.insert, sitRow(s))) return refused('this sitting');
      } else {
        if (!was || was.revision !== expected || !ok(P.sitting.select, sitRow(was)) || !ok(P.sitting.update, sitRow(was)))
          return Promise.resolve(false);
        if (!ok(P.sitting.updateCheck ?? P.sitting.update, sitRow(s))) return refused('this sitting');
      }
      if (s.variantId !== null && !db.t.examVariants.has(s.variantId)) return Promise.reject(new Error('no such variant'));
      db.t.examSittings.set(key, freeze({ ...s, revision: expected + 1 }));
      return Promise.resolve(true);
    },
    sitting(tenantId, examId, learnerId) {
      const s = db.t.examSittings.get(k(tenantId, examId, learnerId));
      return Promise.resolve(s && ok(P.sitting.select, sitRow(s)) ? s : null);
    },
    sittings(tenantId, examId) {
      return Promise.resolve(
        [...db.t.examSittings.values()]
          .filter(s => s.tenantId === tenantId && s.examId === examId && ok(P.sitting.select, sitRow(s)))
          .sort((a, b) => a.learnerId.localeCompare(b.learnerId)),
      );
    },
    sittingsOf(tenantId, learnerId) {
      return Promise.resolve(
        [...db.t.examSittings.values()]
          .filter(s => s.tenantId === tenantId && s.learnerId === learnerId && ok(P.sitting.select, sitRow(s)))
          .sort((a, b) => a.examId.localeCompare(b.examId)),
      );
    },

    saveMark(m) {
      if (!db.t.examSittings.has(k(m.tenantId, m.examId, m.learnerId))) return Promise.reject(new Error('no such sitting'));
      const key = k(m.tenantId, m.examId, m.learnerId, m.sheet, m.criterion);
      const was = db.t.examMarks.get(key);
      if (!was) {
        if (!ok(P.mark.insert, markRow(m))) return refused('this mark');
      } else {
        if (!ok(P.mark.select, markRow(was)) || !ok(P.mark.update, markRow(was))) return refused('changing this mark');
        if (was.markedAt > m.markedAt) return Promise.resolve(false);
        if (!ok(P.mark.updateCheck ?? P.mark.update, markRow(m))) return refused('this mark');
      }
      db.t.examMarks.set(key, freeze(m));
      return Promise.resolve(true);
    },
    marks(tenantId, examId, q = {}) {
      return Promise.resolve(
        [...db.t.examMarks.values()]
          .filter(
            m =>
              m.tenantId === tenantId &&
              m.examId === examId &&
              (q.learnerId === undefined || m.learnerId === q.learnerId) &&
              (q.sheet === undefined || m.sheet === q.sheet) &&
              ok(P.mark.select, markRow(m)),
          )
          .sort(
            (a, b) => a.learnerId.localeCompare(b.learnerId) || a.sheet.localeCompare(b.sheet) || a.criterion.localeCompare(b.criterion),
          ),
      );
    },
  };
}

/**
 * Erasure of a person in a tenant, as 006_retention.sql: the learner's sittings and the marks of their sheets go; the
 * items, versions, exams, plans and variants the person made, and the sittings and marks they recorded for others, stay,
 * anonymised.
 */
export function eraseExams(
  t: ExamTables,
  tenant: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const erased = { exam_marks: 0, exam_sittings: 0 };
  for (const [key, m] of [...t.examMarks])
    if (m.tenantId === tenant && m.learnerId === who) {
      t.examMarks.delete(key);
      erased.exam_marks++;
    }
  for (const [key, s] of [...t.examSittings])
    if (s.tenantId === tenant && s.learnerId === who) {
      t.examSittings.delete(key);
      erased.exam_sittings++;
    }
  const a: Record<string, number> = {
    exam_items_created_by: 0,
    exam_items_updated_by: 0,
    exam_item_versions_made_by: 0,
    exams_created_by: 0,
    exams_updated_by: 0,
    exam_plans_updated_by: 0,
    exam_variants_generated_by: 0,
    exam_sittings_updated_by: 0,
    exam_marks_marked_by: 0,
  };
  const tick = (key: string): void => {
    a[key] = (a[key] ?? 0) + 1;
  };
  const swap = <T extends { readonly tenantId: string }>(
    map: Map<string, T>,
    fields: readonly (keyof T & string)[],
    prefix: string,
  ): void => {
    for (const [key, x] of map) {
      if (x.tenantId !== tenant) continue;
      let next = x;
      for (const f of fields)
        if (x[f] === who) {
          tick(`${prefix}_${f.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)}`);
          next = { ...next, [f]: anon };
        }
      if (next !== x) map.set(key, Object.freeze(next));
    }
  };
  swap(t.examItems, ['createdBy', 'updatedBy'], 'exam_items');
  swap(t.examItemVersions, ['madeBy'], 'exam_item_versions');
  swap(t.exams, ['createdBy', 'updatedBy'], 'exams');
  swap(t.examPlans, ['updatedBy'], 'exam_plans');
  swap(t.examVariants, ['generatedBy'], 'exam_variants');
  swap(t.examSittings, ['updatedBy'], 'exam_sittings');
  swap(t.examMarks, ['markedBy'], 'exam_marks');
  return { erased, anonymised: a };
}

/** A person's export parts of the exams, as 028's inst.export_parts: their sittings (without the sealed accommodations) and marks. */
export function exportExams(
  t: ExamTables,
  tenant: string,
  s: string,
): { exam_sittings: Record<string, unknown>[]; exam_marks: Record<string, unknown>[] } {
  return {
    exam_sittings: [...t.examSittings.values()]
      .filter(x => x.tenantId === tenant && x.learnerId === s)
      .map(x => {
        // the sealed accommodations are not part of an export (the record's own export has them)
        const row: Record<string, unknown> = { ...x };
        delete row['accommodationsSealed'];
        return row;
      }),
    exam_marks: [...t.examMarks.values()].filter(x => x.tenantId === tenant && x.learnerId === s).map(x => ({ ...x })),
  };
}
