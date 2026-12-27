/**
 * TeacherReflectionStore in memory, as cloud/sql/institutions/061_tdev_reflection.sql: the generated row rules (policyOf:
 * a person's reflections and suggestions are theirs alone) and the triggers (a reflection keeps its teacher, class,
 * lesson, plan and creation and moves its revision on by one; a suggestion changes only by its outcome, once). Its tables
 * live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import {
  ADVICE_ID_PATTERN,
  MAX_REFLECTION_NOTE,
  REFLECTION_ID_PATTERN,
  type AdvisorSuggestion,
  type Reflection,
} from '../../contracts/tdev-reflection.ts';
import type { TeacherReflectionStore } from '../../ports/tdev-reflection.ts';

export interface ReflectionTables {
  tdevReflections: Reflection[];
  tdevAdvice: AdvisorSuggestion[];
}

export const emptyReflectionTables = (): ReflectionTables => ({ tdevReflections: [], tdevAdvice: [] });
export const copyReflectionTables = (t: ReflectionTables): ReflectionTables => ({
  tdevReflections: [...t.tdevReflections],
  tdevAdvice: [...t.tdevAdvice],
});

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));
const own = (x: { tenantId: string; personId: string }) => ({ tenant_id: x.tenantId, person_id: x.personId });
const frozen = (r: Reflection): Reflection => Object.freeze({ ...r, terms: Object.freeze([...r.terms]) });

export function reflectionFor(db: { t: ReflectionTables }, f: RowFacts): TeacherReflectionStore {
  const pr = policyOf('tdev_reflections');
  const ps = policyOf('tdev_advisor_suggestions');
  const sees = (x: { tenantId: string; personId: string }, p = pr) => rowAllowed(p.select, own(x), f);
  return {
    saveReflection(r, expected) {
      if (!new RegExp(REFLECTION_ID_PATTERN).test(r.id)) return fails(`bad reflection id ${r.id}`);
      if (r.lessonId === null && r.planId === null) return fails('a reflection is on a lesson or a plan');
      if (r.note !== null && (r.note.length < 1 || r.note.length > MAX_REFLECTION_NOTE)) return fails('a note has 1 to 500 characters');
      if (expected === 0) {
        if (!rowAllowed(pr.insert, own(r), f)) return refused('this reflection');
        if (r.revision !== 1) return fails('a reflection starts at revision 1');
        if (db.t.tdevReflections.some(x => x.id === r.id)) return fails(`reflection ${r.id} exists`);
        const clash = db.t.tdevReflections.some(
          x =>
            x.tenantId === r.tenantId &&
            x.personId === r.personId &&
            (r.lessonId !== null ? x.lessonId === r.lessonId : x.lessonId === null && x.planId === r.planId),
        );
        // as `on conflict do nothing`: the first of two saves at once is kept, the second is told
        if (clash) return Promise.resolve(false);
        db.t.tdevReflections = [...db.t.tdevReflections, frozen(r)];
        return Promise.resolve(true);
      }
      const i = db.t.tdevReflections.findIndex(x => x.id === r.id);
      const was = db.t.tdevReflections[i];
      // an update sees only the rows it may change: another's reflection looks absent
      if (!was || !pr.update || !rowAllowed(pr.update, own(was), f) || was.revision !== expected) return Promise.resolve(false);
      if (
        r.personId !== was.personId ||
        r.tenantId !== was.tenantId ||
        r.classId !== was.classId ||
        r.lessonId !== was.lessonId ||
        r.planId !== was.planId ||
        r.createdAt !== was.createdAt
      )
        return fails('a reflection keeps its teacher, lesson and plan');
      if (r.revision !== expected + 1) return fails('a save moves the revision on by one');
      const next = [...db.t.tdevReflections];
      next[i] = frozen(r);
      db.t.tdevReflections = next;
      return Promise.resolve(true);
    },
    reflection(id) {
      const r = db.t.tdevReflections.find(x => x.id === id);
      return Promise.resolve(r && sees(r) ? r : null);
    },
    reflectionOn(tenantId, lessonId, planId) {
      const r = db.t.tdevReflections.find(
        x =>
          x.tenantId === tenantId && sees(x) && (lessonId !== null ? x.lessonId === lessonId : x.lessonId === null && x.planId === planId),
      );
      return Promise.resolve(r ?? null);
    },
    reflections(tenantId, q) {
      return Promise.resolve(
        db.t.tdevReflections
          .filter(
            r =>
              r.tenantId === tenantId &&
              sees(r) &&
              (q.from === undefined || r.taughtAt >= q.from) &&
              (q.to === undefined || r.taughtAt < q.to),
          )
          .sort((a, b) => b.taughtAt - a.taughtAt || (a.id < b.id ? 1 : -1))
          .slice(0, q.limit),
      );
    },
    addSuggestion(s) {
      if (!new RegExp(ADVICE_ID_PATTERN).test(s.id)) return fails(`bad suggestion id ${s.id}`);
      if (!rowAllowed(ps.insert, own(s), f)) return refused('this suggestion');
      if (s.outcome !== null) return fails('a suggestion starts unmeasured');
      if (db.t.tdevAdvice.some(x => x.id === s.id)) return fails(`suggestion ${s.id} exists`);
      if (db.t.tdevAdvice.some(x => x.tenantId === s.tenantId && x.personId === s.personId && x.week === s.week))
        return Promise.resolve(false);
      db.t.tdevAdvice = [...db.t.tdevAdvice, Object.freeze(structuredClone(s))];
      return Promise.resolve(true);
    },
    suggestion(tenantId, week) {
      const s = db.t.tdevAdvice.find(x => x.tenantId === tenantId && x.week === week && sees(x, ps));
      return Promise.resolve(s ?? null);
    },
    suggestions(tenantId, limit) {
      return Promise.resolve(
        db.t.tdevAdvice
          .filter(x => x.tenantId === tenantId && sees(x, ps))
          .sort((a, b) => b.weekStart - a.weekStart || (a.id < b.id ? 1 : -1))
          .slice(0, limit),
      );
    },
    setOutcome(id, outcome) {
      const i = db.t.tdevAdvice.findIndex(x => x.id === id);
      const was = db.t.tdevAdvice[i];
      if (!was || !ps.update || !rowAllowed(ps.update, own(was), f) || was.outcome !== null) return Promise.resolve(false);
      const next = [...db.t.tdevAdvice];
      next[i] = Object.freeze({ ...was, outcome: { value: outcome.value, at: outcome.at } });
      db.t.tdevAdvice = next;
      return Promise.resolve(true);
    },
  };
}

/** Erasure (as 006_retention.sql): the person's own reflections and suggestions go; every count is reported, zeros too. */
export function eraseReflections(db: { t: ReflectionTables }, tenantId: string, who: string): Record<string, number> {
  const mine = (x: { tenantId: string; personId: string }) => x.tenantId === tenantId && x.personId === who;
  const r = db.t.tdevReflections.filter(mine).length;
  const s = db.t.tdevAdvice.filter(mine).length;
  db.t.tdevReflections = db.t.tdevReflections.filter(x => !mine(x));
  db.t.tdevAdvice = db.t.tdevAdvice.filter(x => !mine(x));
  return { tdev_reflections: r, tdev_advisor_suggestions: s };
}

/** The person's export (as inst.export_parts): their reflections with their notes, and their advisor's suggestions. */
export function exportReflections(
  db: { t: ReflectionTables },
  tenantId: string,
  who: string,
): { tdev_reflections: Record<string, unknown>[]; tdev_advisor_suggestions: Record<string, unknown>[] } {
  const mine = (x: { tenantId: string; personId: string }) => x.tenantId === tenantId && x.personId === who;
  return {
    tdev_reflections: db.t.tdevReflections.filter(mine).map(x => ({ ...x, terms: [...x.terms] })),
    tdev_advisor_suggestions: db.t.tdevAdvice.filter(mine).map(x => structuredClone(x) as unknown as Record<string, unknown>),
  };
}
