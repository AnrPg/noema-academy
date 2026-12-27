/**
 * AssignmentStore in memory, as cloud/sql/institutions/013_assignments.sql: the generated row rules (policyOf), the
 * column grants (once made, only the state and the late policy change) and the state trigger (draft → published, once).
 * An agent's draft (018_ai_draft.sql) is approved by the person who publishes it. Groups (016_groups.sql): replaced only before work started, a learner in one group. Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import {
  draftRefOfAssignment,
  laterOnCalendar,
  type Assignment,
  type AssignmentVariant,
  type Extension,
} from '../../contracts/assignments.ts';
import type { Group } from '../../contracts/groups.ts';
import type { OversightItem } from '../../contracts/audit.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { AssignmentStore } from '../../ports/assignments.ts';
import { tenantZone, type OrgTables } from './org.ts';

export interface AssignmentTables extends Pick<OrgTables, 'tenants' | 'orgSettings'> {
  assignments: Map<string, Assignment>;
  variants: AssignmentVariant[];
  extensions: Extension[];
  groups: Group[];
  /** the submissions' assignments, to tell whether work started */
  submissions: Map<string, { assignmentId: string; learnerId: string; members: readonly string[] | null; status: string; version: number }>;
  /** the oversight queue: publishing an agent's draft settles its review item (018_ai_draft.sql) */
  oversight: Map<string, OversightItem>;
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

export function assignmentsFor(db: { t: AssignmentTables }, f: RowFacts): AssignmentStore {
  const pa = policyOf('assignments');
  const pv = policyOf('assignment_variants');
  const px = policyOf('assignment_extensions');
  const pg = policyOf('assignment_groups');
  const grow = (g: Group) => ({ tenant_id: g.tenantId, class_id: g.classId, formed_by: g.formedBy });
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
      // an agent's draft carries its own ref (038: assignments_ai_draft_own)
      if (a.aiDraft && a.aiDraft.ref !== draftRefOfAssignment(a.id)) return Promise.reject(new Error('a draft carries its own ref'));
      // made with no approval (the trigger of 018_ai_draft.sql)
      db.t.assignments.set(a.id, a.aiDraft ? { ...a, aiDraft: { ref: a.aiDraft.ref, approvedBy: null, approvedAt: null } } : a);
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
      const review = (i: OversightItem): boolean =>
        i.tenantId === a.tenantId &&
        i.kind === 'review' &&
        i.operation === 'assign.draft_from_lesson' &&
        i.resultRef === a.aiDraft?.ref &&
        // its maker's own item (038, phase-3 review S1R2-02)
        i.requestedBy === a.createdBy;
      // a draft whose review item a manager rejected is never published (038_phase3_r1.sql, phase-3 review S1-03)
      if (a.aiDraft && [...db.t.oversight.values()].some(i => review(i) && i.status === 'rejected'))
        return Promise.reject(
          new NoemaError('input.constraint', 'a manager rejected this AI draft: it is not published', {
            params: { rule: 'ai_draft_rejected' },
          }),
        );
      // an agent's draft: publishing it is the person's approval (the trigger of 018_ai_draft.sql), which settles the
      // review item its drafting call left, only that one (038_phase3_r1.sql)
      const aiDraft = a.aiDraft ? { ...a.aiDraft, approvedBy: f.person, approvedAt: at } : null;
      db.t.assignments.set(id, { ...a, status: 'published', publishedAt: at, aiDraft });
      if (aiDraft)
        for (const [k, i] of db.t.oversight)
          if (review(i) && i.status === 'pending') {
            db.t.oversight.set(k, { ...i, status: 'approved', decidedBy: f.person, decidedAt: at });
            break;
          }
      return Promise.resolve(true);
    },
    setLatePolicy(id, policy) {
      const a = db.t.assignments.get(id);
      if (!changeable(a)) return refused('this change');
      db.t.assignments.set(id, { ...a, latePolicy: policy });
      return Promise.resolve();
    },
    setEstimate(id, minutes, kind) {
      const a = db.t.assignments.get(id);
      if (!changeable(a)) return refused('this change');
      db.t.assignments.set(id, { ...a, estimatedMinutes: minutes, workKind: kind });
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
    publishedFor(tenantId, learnerId, bound = {}) {
      const since = bound.since ?? null;
      // as the SQL (S2-16): the learner's own due time may still be at or after `since`, or a version asked for again
      const inBound = (a: Assignment) =>
        since === null ||
        a.dueAt >= since ||
        db.t.variants.some(
          v =>
            v.assignmentId === a.id &&
            v.learnerId === learnerId &&
            laterOnCalendar(a.dueAt, v.extraDays, tenantZone(db.t, a.tenantId)) >= since,
        ) ||
        db.t.extensions.some(x => x.assignmentId === a.id && x.learnerId === learnerId && x.dueAt >= since) ||
        [...db.t.submissions.values()].some(
          s =>
            s.assignmentId === a.id &&
            (s.learnerId === learnerId || (s.members ?? []).includes(learnerId)) &&
            s.status !== 'submitted' &&
            s.version > 1,
        );
      const out = [...db.t.assignments.values()]
        .filter(
          a =>
            a.tenantId === tenantId &&
            a.status === 'published' &&
            (a.learners === null || a.learners.includes(learnerId)) &&
            seen(a) &&
            inBound(a),
        )
        .sort(byDue);
      return Promise.resolve(bound.limit === undefined ? out : out.slice(0, bound.limit));
    },
    termsOf(tenantId, learnerId) {
      const byAssignment = (a: { assignmentId: string }, b: { assignmentId: string }) => (a.assignmentId < b.assignmentId ? -1 : 1);
      return Promise.resolve({
        variants: db.t.variants
          .filter(v => v.tenantId === tenantId && v.learnerId === learnerId && rowAllowed(pv.select, vrow(v), f))
          .sort(byAssignment),
        extensions: db.t.extensions
          .filter(x => x.tenantId === tenantId && x.learnerId === learnerId && rowAllowed(px.select, xrow(x), f))
          .sort(byAssignment),
      });
    },
    setGroups(assignmentId, groups) {
      const was = db.t.groups.filter(g => g.assignmentId === assignmentId);
      if (pg.delete === undefined || was.some(g => !rowAllowed(pg.select, grow(g), f) || !rowAllowed(pg.delete as never, grow(g), f)))
        return refused('removing these groups');
      for (const g of groups)
        if (g.assignmentId !== assignmentId || !parent(g) || !rowAllowed(pg.insert, grow(g), f)) return refused('this group');
      // the triggers: not once work started; a learner in one group; a group of 1 to 10
      if ((was.length || groups.length) && [...db.t.submissions.values()].some(s => s.assignmentId === assignmentId))
        return Promise.reject(new Error('the groups stay as they are once work started'));
      const all = groups.flatMap(g => g.members);
      if (new Set(all).size !== all.length || groups.some(g => g.members.length < 1 || g.members.length > 10))
        return Promise.reject(new Error('a learner in one group, a group of 1 to 10'));
      if (new Set(groups.map(g => g.number)).size !== groups.length || groups.some(g => g.number < 1 || g.number > 250))
        return Promise.reject(new Error('a group number once'));
      if (
        new Set(groups.map(g => g.id)).size !== groups.length ||
        groups.some(g => db.t.groups.some(x => x.id === g.id && x.assignmentId !== assignmentId))
      )
        return Promise.reject(new Error('group exists'));
      db.t.groups = [...db.t.groups.filter(g => g.assignmentId !== assignmentId), ...groups];
      return Promise.resolve();
    },
    groups(assignmentId) {
      return Promise.resolve(
        db.t.groups.filter(g => g.assignmentId === assignmentId && rowAllowed(pg.select, grow(g), f)).sort((a, b) => a.number - b.number),
      );
    },
  };
}
