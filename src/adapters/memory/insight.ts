/**
 * ClassInsightStore in memory, as cloud/sql/institutions/024_class_insight.sql: the generated row rules (policyOf) and
 * the trigger (each learner of a plan enrolled in its class as a learner when it is made). Plans are never changed. Its
 * tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import { RETEACH_ID_PATTERN, type Reteach } from '../../contracts/insight.ts';
import type { SharedEvent } from '../../contracts/share.ts';
import type { ClassInsightStore } from '../../ports/insight.ts';

export interface InsightTables {
  enrolments: Enrolment[];
  sharedEvents: SharedEvent[];
  classReteach: Reteach[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));
const padded = (ms: number): string => String(ms).padStart(15, '0');

export function insightFor(db: { t: InsightTables }, f: RowFacts): ClassInsightStore {
  const pe = policyOf('shared_events');
  const pr = policyOf('class_reteach');
  const erow = (e: SharedEvent) => ({ tenant_id: e.tenantId, person_id: e.personId, class_id: e.classId });
  const rrow = (r: Reteach) => ({ tenant_id: r.tenantId, class_id: r.classId, made_by: r.madeBy });
  const key = (e: SharedEvent) => `${e.hlc}\u0000${e.eventId}`;
  return {
    answers(tenantId, classId, q) {
      const rows = db.t.sharedEvents
        .filter(
          e =>
            e.tenantId === tenantId &&
            e.classId === classId &&
            e.type === 'answer.given' &&
            (q.subject === null ||
              (e.subject !== null &&
                (e.subject === q.subject || e.subject.startsWith(`${q.subject}-`) || e.subject.startsWith(`${q.subject}:`)))) &&
            (q.from === null || e.hlc >= padded(q.from)) &&
            (q.to === undefined || q.to === null || e.hlc < padded(q.to)) &&
            rowAllowed(pe.select, erow(e), f),
        )
        .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
      return Promise.resolve(rows.slice(Math.max(0, rows.length - q.limit)));
    },
    addReteach(r) {
      if (!new RegExp(RETEACH_ID_PATTERN).test(r.id)) return fails(`bad plan id ${r.id}`);
      if (!rowAllowed(pr.insert, rrow(r), f)) return refused('this plan');
      if (db.t.classReteach.some(x => x.id === r.id)) return fails(`plan ${r.id} exists`);
      for (const l of r.learners)
        if (
          !db.t.enrolments.some(
            e =>
              e.tenantId === r.tenantId &&
              e.classId === r.classId &&
              e.personId === l &&
              e.role === 'learner' &&
              (e.until === null || e.until > r.madeAt),
          )
        )
          return fails('a plan is for the class’s learners');
      db.t.classReteach = [...db.t.classReteach, r];
      return Promise.resolve();
    },
    reteaches(tenantId, classId, limit) {
      return Promise.resolve(
        db.t.classReteach
          .filter(r => r.tenantId === tenantId && r.classId === classId && rowAllowed(pr.select, rrow(r), f))
          .sort((a, b) => b.madeAt - a.madeAt || (a.id < b.id ? 1 : -1))
          .slice(0, limit),
      );
    },
  };
}
