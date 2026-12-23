/**
 * AssignmentStore in memory, as cloud/sql/institutions/013_assignments.sql: the generated row rules (policyOf), the
 * column grants (once made, only the state and the late policy change) and the state trigger (draft → published, once).
 * Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Assignment, AssignmentVariant, Extension } from '../../contracts/assignments.ts';
import type { AssignmentStore } from '../../ports/assignments.ts';

export interface AssignmentTables {
  assignments: Map<string, Assignment>;
  variants: AssignmentVariant[];
  extensions: Extension[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

export function assignmentsFor(db: { t: AssignmentTables }, f: RowFacts): AssignmentStore {
  const pa = policyOf('assignments');
  const pv = policyOf('assignment_variants');
  const px = policyOf('assignment_extensions');
  const row = (a: Assignment) => ({
    tenant_id: a.tenantId,
    class_id: a.classId,
    status: a.status,
    learners: a.learners,
    created_by: a.createdBy,
  });
  const vrow = (v: AssignmentVariant) => ({ tenant_id: v.tenantId, class_id: v.classId, learner_id: v.learnerId, set_by: v.setBy });
  const xrow = (x: Extension) => ({ tenant_id: x.tenantId, class_id: x.classId, learner_id: x.learnerId, granted_by: x.grantedBy });
  const seen = (a: Assignment | undefined): a is Assignment => !!a && rowAllowed(pa.select, row(a), f);
  const byDue = (a: Assignment, b: Assignment) => b.dueAt - a.dueAt || (a.id < b.id ? -1 : 1);
  /** the assignment a variant or an extension names, with its class and tenant (the composite key of the SQL) */
  const parent = (v: { tenantId: string; classId: string; assignmentId: string }) => {
    const a = db.t.assignments.get(v.assignmentId);
    return !!a && a.tenantId === v.tenantId && a.classId === v.classId;
  };
  const changeable = (a: Assignment | undefined): a is Assignment =>
    !!a && pa.update !== undefined && rowAllowed(pa.select, row(a), f) && rowAllowed(pa.update, row(a), f);
  return {
    create(a) {
      if (!rowAllowed(pa.insert, row(a), f)) return refused('this assignment');
      if (db.t.assignments.has(a.id)) return Promise.reject(new Error(`assignment ${a.id} exists`));
      db.t.assignments.set(a.id, a);
      return Promise.resolve();
    },
    get(id) {
      const a = db.t.assignments.get(id);
      return Promise.resolve(seen(a) ? a : null);
    },
    forClass(classId) {
      return Promise.resolve([...db.t.assignments.values()].filter(a => a.classId === classId && seen(a)).sort(byDue));
    },
    forTenant(tenantId) {
      return Promise.resolve([...db.t.assignments.values()].filter(a => a.tenantId === tenantId && seen(a)).sort(byDue));
    },
    publish(id, at) {
      const a = db.t.assignments.get(id);
      if (!changeable(a) || a.status !== 'draft') return Promise.resolve(false);
      db.t.assignments.set(id, { ...a, status: 'published', publishedAt: at });
      return Promise.resolve(true);
    },
    setLatePolicy(id, policy) {
      const a = db.t.assignments.get(id);
      if (!changeable(a)) return refused('this change');
      db.t.assignments.set(id, { ...a, latePolicy: policy });
      return Promise.resolve();
    },
    setVariant(v) {
      if (!parent(v) || !rowAllowed(pv.insert, vrow(v), f)) return refused('this variant');
      db.t.variants = [...db.t.variants.filter(x => !(x.assignmentId === v.assignmentId && x.learnerId === v.learnerId)), v];
      return Promise.resolve();
    },
    grantExtension(x) {
      if (!parent(x) || !rowAllowed(px.insert, xrow(x), f)) return refused('this extension');
      db.t.extensions = [...db.t.extensions.filter(y => !(y.assignmentId === x.assignmentId && y.learnerId === x.learnerId)), x];
      return Promise.resolve();
    },
    variants(assignmentId) {
      return Promise.resolve(
        db.t.variants
          .filter(v => v.assignmentId === assignmentId && rowAllowed(pv.select, vrow(v), f))
          .sort((a, b) => (a.learnerId < b.learnerId ? -1 : 1)),
      );
    },
    extensions(assignmentId) {
      return Promise.resolve(
        db.t.extensions
          .filter(x => x.assignmentId === assignmentId && rowAllowed(px.select, xrow(x), f))
          .sort((a, b) => (a.learnerId < b.learnerId ? -1 : 1)),
      );
    },
  };
}
