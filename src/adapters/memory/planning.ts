/**
 * LessonPlanStore in memory, as cloud/sql/institutions/033_lesson_plans.sql: the generated row rules (policyOf), the keys
 * (a framework once per name and version, an outcome's code once in its framework, a map once), the plan's trigger (a
 * draft changes with its revision growing by one, is published once by the person who asks, then never changes; who made
 * it, where and what AI wrote into it stay) and the reteaching lesson's class. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import type { OversightItem } from '../../contracts/audit.ts';
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Reteach } from '../../contracts/insight.ts';
import { NoemaError } from '../../kernel/errors.ts';
import {
  draftRefOf,
  FRAMEWORK_ID_PATTERN,
  LESSON_PLAN_ID_PATTERN,
  OUTCOME_ID_PATTERN,
  OUTCOME_MAP_ID_PATTERN,
  PLAN_REVIEW_OPERATIONS,
  type LearningOutcome,
  type LessonPlan,
  type OutcomeFramework,
  type OutcomeMap,
} from '../../contracts/planning.ts';
import type { LessonPlanStore, OutcomeKey } from '../../ports/planning.ts';

export interface PlanningTables {
  spaces: Map<string, ClassSpace>;
  classReteach: Reteach[];
  outcomeFrameworks: OutcomeFramework[];
  learningOutcomes: LearningOutcome[];
  outcomeMaps: OutcomeMap[];
  lessonPlans: Map<string, LessonPlan>;
  oversight: Map<string, OversightItem>;
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));
const ok = (re: string, id: string): boolean => new RegExp(re).test(id);

export function planningFor(db: { t: PlanningTables }, f: RowFacts): LessonPlanStore {
  const po = policyOf('learning_outcomes');
  const pf = policyOf('outcome_frameworks');
  const pm = policyOf('outcome_maps');
  const pp = policyOf('lesson_plans');
  const orow = (o: LearningOutcome) => ({ tenant_id: o.tenantId, made_by: o.madeBy, framework_id: o.frameworkId });
  const frow = (x: OutcomeFramework) => ({ tenant_id: x.tenantId, imported_by: x.importedBy });
  const mrow = (m: OutcomeMap) => ({ tenant_id: m.tenantId, made_by: m.madeBy });
  const prow = (p: LessonPlan) => ({ tenant_id: p.tenantId, class_id: p.classId, made_by: p.madeBy, status: p.status });
  const seen = (p: LessonPlan | undefined): p is LessonPlan => !!p && rowAllowed(pp.select, prow(p), f);
  const updatable = (p: LessonPlan | undefined): p is LessonPlan => seen(p) && pp.update !== undefined && rowAllowed(pp.update, prow(p), f);
  /** a draft the person may change; an archived one changes only once unarchived (041_plan_archive.sql, S3-05) */
  const changeable = (p: LessonPlan | undefined): p is LessonPlan => updatable(p) && p.status === 'draft' && !p.archivedAt;
  /** the pending review items its maker's agent calls left under the plan's ref, and only those, settled by the person (033) */
  const settle = (p: LessonPlan, status: 'approved' | 'rejected', at: number): void => {
    if (p.aiRef === null) return;
    for (const [k, i] of db.t.oversight)
      if (
        i.tenantId === p.tenantId &&
        i.kind === 'review' &&
        PLAN_REVIEW_OPERATIONS.includes(i.operation) &&
        i.status === 'pending' &&
        i.resultRef === p.aiRef &&
        // the item its maker's drafting call left, never one another member wrote naming the ref (S1R2-02)
        i.requestedBy === p.madeBy
      )
        db.t.oversight.set(k, { ...i, status, decidedBy: f.person, decidedAt: at });
  };
  const outcomeIn = (tenantId: string, id: string): boolean => db.t.learningOutcomes.some(o => o.tenantId === tenantId && o.id === id);

  const outcomeProblem = (o: LearningOutcome, among: readonly LearningOutcome[]): string | null => {
    if (!ok(OUTCOME_ID_PATTERN, o.id)) return `bad outcome id ${o.id}`;
    if (among.some(x => x.id === o.id)) return `outcome ${o.id} exists`;
    if (o.taxonomy === null && o.levels.length) return 'a level needs its taxonomy';
    if (o.taxonomy !== null && o.release === null) return 'a taxonomy needs its release';
    if (
      o.frameworkId !== null &&
      o.code !== null &&
      among.some(x => x.tenantId === o.tenantId && x.frameworkId === o.frameworkId && x.code === o.code)
    )
      return `code ${o.code} twice in its framework`;
    return null;
  };

  return {
    addOutcome(o) {
      if (!rowAllowed(po.insert, orow(o), f)) return refused('this outcome');
      // an outcome of a framework comes only with its import (addFramework; 038, phase-3 review S1-09)
      if (o.frameworkId !== null) return fails('an outcome of a framework comes with its import');
      const no = outcomeProblem(o, db.t.learningOutcomes);
      if (no) return fails(no);
      db.t.learningOutcomes = [...db.t.learningOutcomes, o];
      return Promise.resolve();
    },
    outcomesById(tenantId, ids) {
      const want = new Set(ids);
      return Promise.resolve(
        db.t.learningOutcomes.filter(o => o.tenantId === tenantId && want.has(o.id) && rowAllowed(po.select, orow(o), f)),
      );
    },
    outcomes(tenantId, q) {
      const key = (o: LearningOutcome) =>
        `${o.frameworkId ?? ''}\u0000${o.code ?? ''}\u0000${String(o.madeAt).padStart(15, '0')}\u0000${o.id}`;
      const afterKey = (k: OutcomeKey) => `${k.frameworkId}\u0000${k.code}\u0000${String(k.madeAt).padStart(15, '0')}\u0000${k.id}`;
      return Promise.resolve(
        db.t.learningOutcomes
          .filter(
            o =>
              o.tenantId === tenantId &&
              (q.frameworkId === undefined || o.frameworkId === q.frameworkId) &&
              (q.subject === undefined || o.subject === q.subject) &&
              rowAllowed(po.select, orow(o), f),
          )
          .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
          .filter(o => q.after === undefined || key(o) > afterKey(q.after))
          .slice(0, q.limit),
      );
    },
    framework(tenantId, name, version) {
      const x = db.t.outcomeFrameworks.find(y => y.tenantId === tenantId && y.name === name && y.version === version);
      return Promise.resolve(x && rowAllowed(pf.select, frow(x), f) ? x : null);
    },
    frameworks(tenantId) {
      return Promise.resolve(
        db.t.outcomeFrameworks
          .filter(y => y.tenantId === tenantId && rowAllowed(pf.select, frow(y), f))
          .sort((a, b) => b.importedAt - a.importedAt || (a.id < b.id ? 1 : -1)),
      );
    },
    addFramework(x, outcomes) {
      if (!ok(FRAMEWORK_ID_PATTERN, x.id)) return fails(`bad framework id ${x.id}`);
      if (!rowAllowed(pf.insert, frow(x), f)) return refused('this framework');
      if (db.t.outcomeFrameworks.some(y => y.id === x.id || (y.tenantId === x.tenantId && y.name === x.name && y.version === x.version)))
        return fails(`framework ${x.name} ${x.version} exists`);
      let all = db.t.learningOutcomes;
      for (const o of outcomes) {
        if (o.tenantId !== x.tenantId || o.frameworkId !== x.id) return fails('an outcome of a framework names it');
        if (!rowAllowed(po.insert, orow(o), f)) return refused('this outcome');
        const no = outcomeProblem(o, all);
        if (no) return fails(no);
        all = [...all, o];
      }
      db.t.outcomeFrameworks = [...db.t.outcomeFrameworks, x];
      db.t.learningOutcomes = all;
      return Promise.resolve();
    },
    addMap(m) {
      if (!ok(OUTCOME_MAP_ID_PATTERN, m.id)) return fails(`bad map id ${m.id}`);
      if (!rowAllowed(pm.insert, mrow(m), f)) return refused('this map');
      if (!outcomeIn(m.tenantId, m.outcomeId) || (m.target !== null && !outcomeIn(m.tenantId, m.target))) return fails('no such outcome');
      const shape =
        m.kind === 'item'
          ? m.subject !== null && m.item !== null && m.target === null
          : m.target !== null && m.target !== m.outcomeId && m.subject === null && m.item === null;
      if (!shape) return fails('a map names an item, or another outcome');
      const same = (y: OutcomeMap) =>
        y.tenantId === m.tenantId &&
        y.outcomeId === m.outcomeId &&
        y.kind === m.kind &&
        y.subject === m.subject &&
        y.item === m.item &&
        y.target === m.target;
      if (db.t.outcomeMaps.some(y => y.id === m.id || same(y))) return fails('this map exists');
      db.t.outcomeMaps = [...db.t.outcomeMaps, m];
      return Promise.resolve();
    },
    maps(tenantId, outcomeIds) {
      const want = new Set(outcomeIds);
      return Promise.resolve(
        db.t.outcomeMaps.filter(
          m =>
            m.tenantId === tenantId &&
            (want.has(m.outcomeId) || (m.target !== null && want.has(m.target))) &&
            rowAllowed(pm.select, mrow(m), f),
        ),
      );
    },
    createPlan(p) {
      if (!ok(LESSON_PLAN_ID_PATTERN, p.id)) return fails(`bad plan id ${p.id}`);
      // an AI mark is the plan's own draft ref (038: never another plan's or another item's)
      if (p.aiRef !== null && p.aiRef !== draftRefOf(p.id)) return fails('an AI mark is the plan’s own draft ref');
      // made a draft at revision 1, published by no one, not rejected (the trigger)
      const made: LessonPlan = {
        ...p,
        status: 'draft',
        aiRejected: false,
        revision: 1,
        publishedBy: null,
        publishedAt: null,
        archivedAt: null,
      };
      if (!rowAllowed(pp.insert, prow(made), f)) return refused('this plan');
      if (db.t.lessonPlans.has(p.id)) return fails(`plan ${p.id} exists`);
      if (p.classId !== null) {
        const c = db.t.spaces.get(p.classId);
        if (c?.tenantId !== p.tenantId) return fails('no such class');
      }
      if (
        p.reteachId !== null &&
        !db.t.classReteach.some(r => r.id === p.reteachId && r.tenantId === p.tenantId && r.classId === p.classId)
      )
        return fails('a plan for a reteaching lesson is for its class');
      db.t.lessonPlans.set(p.id, made);
      return Promise.resolve();
    },
    plan(id) {
      const p = db.t.lessonPlans.get(id);
      return Promise.resolve(seen(p) ? p : null);
    },
    plans(tenantId, q) {
      return Promise.resolve(
        [...db.t.lessonPlans.values()]
          .filter(
            p =>
              p.tenantId === tenantId &&
              (q.classId === undefined || p.classId === q.classId) &&
              (q.status === undefined ? p.status !== 'discarded' : p.status === q.status) &&
              (q.archived === null || !!p.archivedAt === (q.archived === true)) &&
              (q.madeBy === undefined || p.madeBy === q.madeBy) &&
              (q.after === undefined || p.updatedAt < q.after.updatedAt || (p.updatedAt === q.after.updatedAt && p.id > q.after.id)) &&
              seen(p),
          )
          .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1))
          .slice(0, q.limit),
      );
    },
    coverage(tenantId, outcomeIds, q) {
      const wanted = new Set(outcomeIds);
      const counts = new Map<string, { published: number; drafts: number }>();
      for (const p of db.t.lessonPlans.values()) {
        if (
          p.tenantId !== tenantId ||
          (q.classId !== undefined && p.classId !== q.classId) ||
          p.status === 'discarded' ||
          (p.archivedAt && p.status !== 'published') ||
          !seen(p)
        )
          continue;
        for (const o of new Set(p.outcomes))
          if (wanted.has(o)) {
            const c = counts.get(o) ?? { published: 0, drafts: 0 };
            counts.set(o, p.status === 'published' ? { ...c, published: c.published + 1 } : { ...c, drafts: c.drafts + 1 });
          }
      }
      return Promise.resolve([...counts].map(([outcomeId, c]) => ({ outcomeId, ...c })));
    },
    placed(tenantId, items, q) {
      const key = (subject: string, item: string) => `${subject}\u0000${item}`;
      const taught = new Set<string>();
      for (const p of db.t.lessonPlans.values())
        if (p.tenantId === tenantId && p.status === 'published' && (q.classId === undefined || p.classId === q.classId) && seen(p))
          for (const ph of p.phases) for (const i of ph.items) taught.add(key(i.subject, i.item));
      const out = new Map<string, { subject: string; item: string }>();
      for (const i of items) if (taught.has(key(i.subject, i.item))) out.set(key(i.subject, i.item), { subject: i.subject, item: i.item });
      return Promise.resolve([...out.values()]);
    },
    savePlan(p, expectedRevision) {
      const old = db.t.lessonPlans.get(p.id);
      if (!changeable(old) || old.revision !== expectedRevision) return Promise.resolve(false);
      if (old.aiRef !== null && p.aiRef !== old.aiRef) return fails('what AI wrote into a plan stays named');
      if (p.aiRef !== null && p.aiRef !== draftRefOf(p.id)) return fails('an AI mark is the plan’s own draft ref');
      db.t.lessonPlans.set(p.id, {
        ...p,
        aiRejected: old.aiRejected,
        tenantId: old.tenantId,
        classId: old.classId,
        reteachId: old.reteachId,
        madeBy: old.madeBy,
        madeAt: old.madeAt,
        status: 'draft',
        revision: old.revision + 1,
        publishedBy: null,
        publishedAt: null,
        archivedAt: null,
      });
      return Promise.resolve(true);
    },
    publishPlan(id, at, expectedRevision) {
      const old = db.t.lessonPlans.get(id);
      if (!changeable(old) || old.revision !== expectedRevision) return Promise.resolve(false);
      // a manager rejected this AI draft: never published (038_phase3_r1.sql, phase-3 review S1-03)
      if (old.aiRejected)
        return Promise.reject(
          new NoemaError('input.constraint', 'a manager rejected this AI draft: it is not published', {
            params: { rule: 'ai_draft_rejected' },
          }),
        );
      db.t.lessonPlans.set(id, {
        ...old,
        status: 'published',
        publishedBy: f.person,
        publishedAt: at,
        updatedAt: at,
        revision: old.revision + 1,
      });
      // an AI draft: publishing it is the person's approval, which settles the review item its drafting call left
      // (the trigger inst.lesson_plan_ai_settle of 038_phase3_r1.sql; docs/adr/061)
      settle(old, 'approved', at);
      return Promise.resolve(true);
    },
    discardPlan(id, at, expectedRevision) {
      const old = db.t.lessonPlans.get(id);
      if (!changeable(old) || old.revision !== expectedRevision) return Promise.resolve(false);
      db.t.lessonPlans.set(id, { ...old, status: 'discarded', updatedAt: at, revision: old.revision + 1 });
      // an AI draft discarded: its review item is settled as rejected by the person (038_phase3_r1.sql)
      settle(old, 'rejected', at);
      return Promise.resolve(true);
    },
    setArchived(id, at) {
      const old = db.t.lessonPlans.get(id);
      // a draft or a published plan; nothing else changes (033's guard, 041_plan_archive.sql)
      if (!updatable(old) || old.status === 'discarded' || !!old.archivedAt === (at !== null)) return Promise.resolve(false);
      db.t.lessonPlans.set(id, { ...old, archivedAt: at });
      return Promise.resolve(true);
    },
    deletePlan(id, at, expectedRevision) {
      const old = db.t.lessonPlans.get(id);
      if (!seen(old) || old.status !== 'draft' || old.revision !== expectedRevision) return Promise.resolve(false);
      if (pp.delete === undefined || !rowAllowed(pp.delete, prow(old), f)) return Promise.resolve(false);
      db.t.lessonPlans.delete(id);
      // an AI draft deleted: its review item is settled as rejected by the person (041_plan_archive.sql)
      settle(old, 'rejected', at);
      return Promise.resolve(true);
    },
  };
}
