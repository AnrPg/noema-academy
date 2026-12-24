/**
 * PedagogyPolicyStore and PredictionStore in memory, as cloud/sql/institutions/035_pedagogy_runtime.sql: the generated
 * row rules (policyOf), the primary keys (one draft binding per tenant and term, one policy per tenant and id, one
 * prediction per id), the trigger (a binding's save moves its revision on by one) and the checks. Their tables live in the
 * memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import {
  ACTING_COVERAGE,
  FORBIDDEN_RULES,
  PREDICTION_ID_PATTERN,
  PREDICTION_AHEAD_MAX_MS,
  PREDICTION_SLACK_MS,
  PREDICTION_WINDOW_MAX_MS,
  type ClassPrediction,
  type PublishedPolicy,
  type SavedBinding,
} from '../../contracts/pedagogy-runtime.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { PedagogyPolicyStore, PredictionStore } from '../../ports/pedagogy-runtime.ts';

export interface PedagogyRuntimeTables {
  /** key: tenant|term */
  pedagogyBindings: Map<string, SavedBinding>;
  pedagogyPolicies: PublishedPolicy[];
  classPredictions: ClassPrediction[];
  spaces: Map<string, ClassSpace>;
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));

export function policyStoreFor(db: { t: PedagogyRuntimeTables }, f: RowFacts): PedagogyPolicyStore {
  const pb = policyOf('pedagogy_bindings');
  const pp = policyOf('pedagogy_policies');
  const brow = (b: SavedBinding) => ({ tenant_id: b.tenantId, saved_by: b.savedBy });
  const prow = (p: PublishedPolicy) => ({ tenant_id: p.tenantId, published_by: p.publishedBy });
  return {
    bindings(tenantId) {
      return Promise.resolve(
        [...db.t.pedagogyBindings.values()]
          .filter(b => b.tenantId === tenantId && rowAllowed(pb.select, brow(b), f))
          .sort((a, b) => (a.term < b.term ? -1 : 1)),
      );
    },
    saveBinding(b, expected) {
      const k = `${b.tenantId}|${b.term}`;
      const stored = db.t.pedagogyBindings.get(k);
      // the table's checks
      if (b.rules.some(r => FORBIDDEN_RULES.includes(r))) return fails('the law’s rules never run');
      if (ACTING_COVERAGE.includes(b.coverage) && !b.rules.length) return fails('a binding that acts names its rules');
      if ((b.coverage === 'pending') !== (b.pendingReason !== undefined)) return fails('a pending binding says why');
      if (!Number.isInteger(b.priority) || b.priority < 1 || b.priority > 999) return fails('priority 1–999');
      if (expected === 0) {
        if (!rowAllowed(pb.insert, brow(b), f)) return refused('saving this binding');
        if (b.revision !== 1) return fails('a binding starts at revision 1');
        if (stored) return Promise.resolve(false);
      } else {
        // an update sees only the rows it may change
        if (!stored || !rowAllowed(pb.update ?? pb.insert, brow(stored), f) || stored.revision !== expected) return Promise.resolve(false);
        if (!rowAllowed(pb.updateCheck ?? pb.insert, brow(b), f)) return refused('saving this binding');
        if (b.revision !== expected + 1) return fails('a save moves the revision on by one');
      }
      db.t.pedagogyBindings.set(k, Object.freeze({ ...b, rules: Object.freeze([...b.rules]) }));
      return Promise.resolve(true);
    },
    policies(tenantId) {
      return Promise.resolve(
        db.t.pedagogyPolicies
          .filter(p => p.tenantId === tenantId && rowAllowed(pp.select, prow(p), f))
          .sort((a, b) => a.publishedAt - b.publishedAt),
      );
    },
    publish(p) {
      if (!rowAllowed(pp.insert, prow(p), f)) return refused('publishing this policy');
      if (p.id !== `${p.name}@${p.version}`) return fails('a policy is named name@version');
      if (db.t.pedagogyPolicies.some(x => x.tenantId === p.tenantId && x.id === p.id)) return Promise.resolve(false);
      db.t.pedagogyPolicies = [...db.t.pedagogyPolicies, Object.freeze({ ...p })];
      return Promise.resolve(true);
    },
  };
}

export function predictionStoreFor(db: { t: PedagogyRuntimeTables }, f: RowFacts): PredictionStore {
  const pc = policyOf('class_predictions');
  const row = (p: ClassPrediction) => ({ tenant_id: p.tenantId, class_id: p.classId, made_by: p.madeBy });
  return {
    record(p) {
      if (!new RegExp(PREDICTION_ID_PATTERN).test(p.id)) return fails(`bad prediction id ${p.id}`);
      if (!Number.isInteger(p.predictedBp) || p.predictedBp < 0 || p.predictedBp > 10_000) return fails('a prediction is 0–10 000 bp');
      const space = db.t.spaces.get(p.classId);
      if (!space || space.tenantId !== p.tenantId) return fails('no such class in the tenant');
      if (!rowAllowed(pc.insert, row(p), f)) return refused('this prediction');
      if (db.t.classPredictions.some(x => x.id === p.id)) return fails(`prediction ${p.id} exists`);
      // a question of a lesson once per teacher and class, before the lesson, at most a year ahead, over a window of at
      // most 30 days (038, phase-3 review S1-17, S2-R2-01, S2-R2-02, S2-R2-16)
      if (p.from < p.recordedAt - PREDICTION_SLACK_MS) return fails('a prediction is made before the lesson');
      if (p.from > p.recordedAt + PREDICTION_AHEAD_MAX_MS) return fails('a prediction is made at most a year ahead');
      if (!(p.to > p.from && p.to <= p.from + PREDICTION_WINDOW_MAX_MS)) return fails('a prediction’s window is up to 30 days');
      if (
        p.lessonRef !== null &&
        db.t.classPredictions.some(
          x =>
            x.tenantId === p.tenantId &&
            x.classId === p.classId &&
            x.madeBy === p.madeBy &&
            x.lessonRef === p.lessonRef &&
            x.subject === p.subject &&
            (x.item ?? '') === (p.item ?? ''),
        )
      )
        return fails('this question of the lesson is predicted already');
      db.t.classPredictions = [...db.t.classPredictions, Object.freeze({ ...p })];
      return Promise.resolve();
    },
    mine(tenantId, classId, limit, lessonRef = null) {
      return Promise.resolve(
        db.t.classPredictions
          .filter(
            p =>
              p.tenantId === tenantId &&
              (classId === null || p.classId === classId) &&
              (lessonRef === null || p.lessonRef === lessonRef) &&
              rowAllowed(pc.select, row(p), f),
          )
          .sort((a, b) => b.recordedAt - a.recordedAt || (a.id < b.id ? 1 : -1))
          .slice(0, limit),
      );
    },
  };
}
