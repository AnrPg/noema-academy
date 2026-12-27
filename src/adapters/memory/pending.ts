/**
 * PendingWorkStore in memory, as cloud/sql/institutions/023_pending.sql: the board read from the assignments' own tables
 * when asked, through the generated row rules of each table (policyOf), as inst.pending_work runs as the caller; a
 * guardian's view of their ward reads past them (inst.pending_ward_work is a security definer) and leaves out the
 * work's ids. Its tables are the memory tenancy's (src/adapters/memory/tenancy.ts).
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { laterOnCalendar, type Assignment, type AssignmentVariant, type Extension } from '../../contracts/assignments.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { Grade } from '../../contracts/feedback.ts';
import type { PeerReview } from '../../contracts/peer.ts';
import type { WardClass, WorkFact } from '../../contracts/pending.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Submission } from '../../contracts/submissions.ts';
import type { PendingScope, PendingWorkStore } from '../../ports/pending.ts';
import { tenantZone, type OrgTables } from './org.ts';

export interface PendingTables extends Pick<OrgTables, 'tenants' | 'orgSettings'> {
  assignments: Map<string, Assignment>;
  variants: AssignmentVariant[];
  extensions: Extension[];
  enrolments: Enrolment[];
  submissions: Map<string, Submission>;
  grades: Grade[];
  peerReviews: PeerReview[];
  spaces: Map<string, ClassSpace>;
}

/** what the reader may see of each table (null: everything, as the tables' owner) */
type Sees = {
  readonly assignment: (a: Assignment) => boolean;
  readonly enrolment: (e: Enrolment) => boolean;
  readonly submission: (s: Submission) => boolean;
  readonly variant: (v: AssignmentVariant) => boolean;
  readonly extension: (x: Extension) => boolean;
  readonly grade: (g: Grade) => boolean;
};

function seesAs(db: { t: PendingTables }, f: RowFacts): Sees {
  const pa = policyOf('assignments');
  const pe = policyOf('enrolments');
  const ps = policyOf('submissions');
  const pv = policyOf('assignment_variants');
  const px = policyOf('assignment_extensions');
  const pg = policyOf('submission_grades');
  return {
    assignment: a =>
      rowAllowed(
        pa.select,
        { tenant_id: a.tenantId, class_id: a.classId, status: a.status, learners: a.learners, created_by: a.createdBy },
        f,
      ),
    enrolment: e => rowAllowed(pe.select, { tenant_id: e.tenantId, class_id: e.classId, person_id: e.personId }, f),
    submission: s => rowAllowed(ps.select, { tenant_id: s.tenantId, class_id: s.classId, learner_id: s.learnerId, members: s.members }, f),
    variant: v => rowAllowed(pv.select, { tenant_id: v.tenantId, class_id: v.classId, learner_id: v.learnerId, set_by: v.setBy }, f),
    extension: x =>
      rowAllowed(px.select, { tenant_id: x.tenantId, class_id: x.classId, learner_id: x.learnerId, granted_by: x.grantedBy }, f),
    grade: g =>
      rowAllowed(
        pg.select,
        {
          tenant_id: g.tenantId,
          class_id: g.classId,
          learner_id: g.learnerId,
          graded_by: g.gradedBy,
          members: db.t.submissions.get(g.submissionId)?.members ?? null,
        },
        f,
      ),
  };
}

const OWNER: Sees = {
  assignment: () => true,
  enrolment: () => true,
  submission: () => true,
  variant: () => true,
  extension: () => true,
  grade: () => true,
};

/** inst.pending_work: a fact per published assignment of the scope and learner it addresses, as `sees` lets read */
function workOf(t: PendingTables, sees: Sees, scope: PendingScope): WorkFact[] {
  const since = scope.since ?? null;
  const submissions = [...t.submissions.values()].filter(sees.submission);
  /** the newest version of a submission that has a grade, as the reader sees (null: none) */
  const gradedOf = (s: Submission): number | null => {
    const graded = t.grades.filter(g => g.submissionId === s.id && sees.grade(g)).map(g => g.version);
    return graded.length ? Math.max(...graded) : null;
  };
  const waitsForGrade = (s: Submission) => s.status === 'submitted' && (gradedOf(s) ?? 0) < s.version;
  // as the SQL (R2-S2-02): due within the window (the assignment's, an extension's, or with a variant's extra days), or
  // with an asked-again version due in it, or with work handed in that waits for its grade, as the reader sees
  const recent = (a: Assignment) =>
    since === null ||
    a.dueAt >= since ||
    t.extensions.some(x => x.assignmentId === a.id && x.dueAt >= since && sees.extension(x)) ||
    t.variants.some(
      v => v.assignmentId === a.id && laterOnCalendar(a.dueAt, v.extraDays, tenantZone(t, a.tenantId)) >= since && sees.variant(v),
    ) ||
    submissions.some(
      s =>
        s.assignmentId === a.id &&
        (waitsForGrade(s) || (s.status !== 'submitted' && s.version > 1 && (s.dueAt === null || s.dueAt >= since))),
    );
  const assignments = [...t.assignments.values()].filter(
    a =>
      a.tenantId === scope.tenantId &&
      a.status === 'published' &&
      (scope.classIds === null || scope.classIds.includes(a.classId)) &&
      (scope.learnerId === null || a.learners === null || a.learners.includes(scope.learnerId)) &&
      sees.assignment(a) &&
      recent(a),
  );
  const out: WorkFact[] = [];
  for (const a of assignments) {
    const roster = new Set<string>(a.learners ?? []);
    if (a.learners === null)
      for (const e of t.enrolments)
        if (e.tenantId === a.tenantId && e.classId === a.classId && e.role === 'learner' && e.until === null && sees.enrolment(e))
          roster.add(e.personId);
    const ofA = submissions.filter(s => s.assignmentId === a.id);
    for (const s of ofA) for (const m of s.members ?? [s.learnerId]) roster.add(m);
    for (const lid of roster) {
      if (scope.learnerId !== null && lid !== scope.learnerId) continue;
      const s = ofA.find(y => y.learnerId === lid) ?? ofA.find(y => (y.members ?? []).includes(lid)) ?? null;
      const v = t.variants.find(y => y.assignmentId === a.id && y.learnerId === lid && sees.variant(y)) ?? null;
      const x = t.extensions.find(y => y.assignmentId === a.id && y.learnerId === lid && sees.extension(y)) ?? null;
      const fact: WorkFact = {
        tenantId: a.tenantId,
        classId: a.classId,
        assignmentId: a.id,
        title: a.title,
        learnerId: lid,
        // an asked-again version's due time, or a later extension (null: none)
        dueAt:
          s && s.version > 1
            ? s.dueAt === null
              ? null
              : Math.max(s.dueAt, x?.dueAt ?? s.dueAt)
            : x
              ? x.dueAt
              : laterOnCalendar(a.dueAt, v?.extraDays ?? 0, tenantZone(t, a.tenantId)),
        latePolicy: a.latePolicy,
        submissionId: s?.id ?? null,
        groupId: s?.groupId ?? null,
        status: s?.status ?? 'none',
        version: s?.version ?? 0,
        submittedAt: s?.submittedAt ?? null,
        late: s?.late ?? false,
        gradedVersion: s ? gradedOf(s) : null,
        excused: v?.excused === true,
      };
      // the window bounds the rows too (R2-S2-02): the learner's own due time in it, or work that waits for its grade
      const waits = fact.status === 'submitted' && (fact.gradedVersion ?? 0) < fact.version;
      if (since === null || fact.dueAt === null || fact.dueAt >= since || waits) out.push(fact);
    }
  }
  // as the SQL orders: class, the assignment's due time, assignment, learner (byte order, as the database's C collation)
  const byte = (p: string, q: string) => (p < q ? -1 : p > q ? 1 : 0);
  const due = new Map(assignments.map(a => [a.id, a.dueAt]));
  return out.sort(
    (p, q) =>
      byte(p.classId, q.classId) ||
      (due.get(p.assignmentId) ?? 0) - (due.get(q.assignmentId) ?? 0) ||
      byte(p.assignmentId, q.assignmentId) ||
      byte(p.learnerId, q.learnerId),
  );
}

export function pendingFor(db: { t: PendingTables }, f: RowFacts): PendingWorkStore {
  const pr = policyOf('peer_reviews');
  return {
    work(scope) {
      return Promise.resolve(workOf(db.t, seesAs(db, f), scope));
    },
    wardWork(tenantId, learnerId, since = null) {
      if (!f.related(tenantId, 'guardian_of', learnerId)) return Promise.resolve([]);
      return Promise.resolve(
        workOf(db.t, OWNER, { tenantId, classIds: null, learnerId, since }).map(w => ({ ...w, submissionId: null, groupId: null })),
      );
    },
    wardClasses(tenantId, learnerId) {
      if (!f.related(tenantId, 'guardian_of', learnerId)) return Promise.resolve([]);
      const ids = new Set(
        db.t.enrolments
          .filter(
            e => e.tenantId === tenantId && e.personId === learnerId && e.role === 'learner' && e.until === null && e.classId !== null,
          )
          .map(e => e.classId),
      );
      const out: WardClass[] = [];
      for (const id of ids) {
        const c = id === null ? undefined : db.t.spaces.get(id);
        if (c && c.tenantId === tenantId) out.push({ classId: c.id, title: c.title });
      }
      return Promise.resolve(out.sort((p, q) => (p.title < q.title ? -1 : p.title > q.title ? 1 : p.classId < q.classId ? -1 : 1)));
    },
    reviewsToWrite(tenantId) {
      const sees = seesAs(db, f);
      return Promise.resolve(
        db.t.peerReviews
          .filter(
            r =>
              r.tenantId === tenantId &&
              r.reviewerId === f.person &&
              r.status === 'assigned' &&
              rowAllowed(
                pr.select,
                {
                  tenant_id: r.tenantId,
                  class_id: r.classId,
                  reviewer_id: r.reviewerId,
                  authors: r.authors,
                  status: r.status,
                  assigned_by: r.assignedBy,
                },
                f,
              ),
          )
          .sort((p, q) => p.assignedAt - q.assignedAt || (p.id < q.id ? -1 : 1))
          .map(r => {
            const a = db.t.assignments.get(r.assignmentId);
            return {
              tenantId: r.tenantId,
              classId: r.classId,
              assignmentId: r.assignmentId,
              title: a && sees.assignment(a) ? a.title : '',
              reviewId: r.id,
              assignedAt: r.assignedAt,
            };
          }),
      );
    },
  };
}
