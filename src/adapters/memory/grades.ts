/**
 * GradesStore and PortfolioStore in memory, as cloud/sql/institutions/055_grades_reports.sql: the generated row rules
 * (policyOf), the triggers (a sent report never changes and keeps its AI mark; a run and its marks are only reverted, once;
 * a mark copies its entry's raw score; at most one mark in force per entry; a comment is on a piece shown to the school)
 * and the security-definer answer inst.report_recipients, worked out from the tables. Its tables live in the memory
 * tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { RelationTuple } from '../../ports/access.ts';
import type { Enrolment, GuardianLink } from '../../contracts/enrolment.ts';
import type { GradeEntry } from '../../contracts/gradebook.ts';
import type {
  GradeRules,
  NormalisationRun,
  NormalisedMark,
  PortfolioComment,
  PortfolioPiece,
  ProgressReport,
  WarningReview,
} from '../../contracts/grades.ts';
import type { GradesStore } from '../../ports/grades.ts';
import type { PortfolioStore } from '../../ports/portfolio.ts';

export interface GradesTables {
  gradeRules: GradeRules[];
  warningReviews: WarningReview[];
  progressReports: Map<string, ProgressReport>;
  normRuns: Map<string, NormalisationRun>;
  normMarks: NormalisedMark[];
  portfolioPieces: Map<string, PortfolioPiece>;
  portfolioComments: PortfolioComment[];
}

export const emptyGradesTables = (): GradesTables => ({
  gradeRules: [],
  warningReviews: [],
  progressReports: new Map(),
  normRuns: new Map(),
  normMarks: [],
  portfolioPieces: new Map(),
  portfolioComments: [],
});

export const copyGradesTables = (t: GradesTables): GradesTables => ({
  gradeRules: [...t.gradeRules],
  warningReviews: [...t.warningReviews],
  progressReports: new Map(t.progressReports),
  normRuns: new Map(t.normRuns),
  normMarks: [...t.normMarks],
  portfolioPieces: new Map(t.portfolioPieces),
  portfolioComments: [...t.portfolioComments],
});

/** What the answers read besides these tables (the memory tenancy's). */
interface World extends GradesTables {
  members: Map<string, Membership>;
  relations: RelationTuple[];
  guardianLinks: Map<string, GuardianLink>;
  enrolments: Enrolment[];
  gradeEntries: GradeEntry[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const rulesRow = (r: GradeRules) => ({
  tenant_id: r.tenantId,
  unit_id: r.unitId,
  scope: r.unitId === null ? 'school' : 'unit',
  set_by: r.setBy,
});
const reviewRow = (r: WarningReview) => ({
  tenant_id: r.tenantId,
  class_id: r.classId,
  learner_id: r.learnerId,
  reviewed_by: r.reviewedBy,
});
const reportRow = (r: ProgressReport) => ({
  tenant_id: r.tenantId,
  class_id: r.classId,
  learner_id: r.learnerId,
  status: r.status,
  recipients: r.recipients,
  created_by: r.createdBy,
  updated_by: r.updatedBy,
});
const runRow = (r: NormalisationRun) => ({ tenant_id: r.tenantId, status: r.status, applied_by: r.appliedBy, reverted_by: r.revertedBy });
const markRow = (m: NormalisedMark) => ({
  tenant_id: m.tenantId,
  class_id: m.classId,
  learner_id: m.learnerId,
  status: m.status,
  applied_by: m.appliedBy,
});
const pieceRow = (p: PortfolioPiece) => ({ tenant_id: p.tenantId, learner_id: p.learnerId, visibility: p.visibility });
const commentRow = (c: PortfolioComment) => ({ tenant_id: c.tenantId, learner_id: c.learnerId, author_id: c.authorId });

export function gradesFor(db: { t: World }, f: RowFacts): GradesStore {
  const P = {
    rules: policyOf('grade_rules'),
    review: policyOf('warning_reviews'),
    report: policyOf('progress_reports'),
    run: policyOf('normalisation_runs'),
    mark: policyOf('normalised_marks'),
  };
  const may = (r: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean => !!r && rowAllowed(r, row, f);
  return {
    rules(tenantId) {
      return Promise.resolve(
        db.t.gradeRules
          .filter(r => r.tenantId === tenantId && may(P.rules.select, rulesRow(r)))
          .sort((a, b) => byText(a.unitId ?? '', b.unitId ?? '')),
      );
    },
    saveRules(r, expected) {
      const i = db.t.gradeRules.findIndex(x => x.tenantId === r.tenantId && x.unitId === r.unitId);
      const was = i >= 0 ? db.t.gradeRules[i] : undefined;
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!may(P.rules.insert, rulesRow(r))) return refused('these rules');
        db.t.gradeRules = [...db.t.gradeRules, { ...r, revision: 1 }];
        return Promise.resolve(true);
      }
      if (!was || was.revision !== expected || !may(P.rules.select, rulesRow(was)) || !may(P.rules.update, rulesRow(was)))
        return Promise.resolve(false);
      if (!may(P.rules.updateCheck ?? P.rules.update, rulesRow(r))) return refused('these rules');
      const next = [...db.t.gradeRules];
      next[i] = { ...r, revision: expected + 1 };
      db.t.gradeRules = next;
      return Promise.resolve(true);
    },
    addReview(r) {
      if (!may(P.review.insert, reviewRow(r))) return refused('this review');
      if ((r.decision === 'act') !== (r.action !== null)) return fails('an action goes with a decision to act');
      db.t.warningReviews = [...db.t.warningReviews, r];
      return Promise.resolve();
    },
    reviews(tenantId, classId, learnerId) {
      return Promise.resolve(
        db.t.warningReviews
          .filter(
            r =>
              r.tenantId === tenantId &&
              r.classId === classId &&
              (learnerId === null || r.learnerId === learnerId) &&
              may(P.review.select, reviewRow(r)),
          )
          .sort((a, b) => b.reviewedAt - a.reviewedAt || byText(b.id, a.id)),
      );
    },
    addReports(rs) {
      for (const r of rs) {
        if (!may(P.report.insert, reportRow(r))) return refused('this report');
        const clash = [...db.t.progressReports.values()].some(
          x =>
            x.tenantId === r.tenantId &&
            x.classId === r.classId &&
            x.learnerId === r.learnerId &&
            x.periodFrom === r.periodFrom &&
            x.periodTo === r.periodTo,
        );
        if (clash || db.t.progressReports.has(r.id)) return fails('a report of that learner and period exists');
      }
      for (const r of rs) db.t.progressReports.set(r.id, r);
      return Promise.resolve();
    },
    report(tenantId, id) {
      const r = db.t.progressReports.get(id);
      return Promise.resolve(r && r.tenantId === tenantId && may(P.report.select, reportRow(r)) ? r : null);
    },
    reports(tenantId, q) {
      return Promise.resolve(
        [...db.t.progressReports.values()]
          .filter(
            r =>
              r.tenantId === tenantId &&
              (q.classId === undefined || r.classId === q.classId) &&
              (q.learnerId === undefined || r.learnerId === q.learnerId) &&
              (q.periodFrom === undefined || r.periodFrom === q.periodFrom) &&
              (q.periodTo === undefined || r.periodTo === q.periodTo) &&
              (q.status === undefined || r.status === q.status) &&
              may(P.report.select, reportRow(r)),
          )
          .sort((a, b) => byText(a.classId, b.classId) || a.periodFrom - b.periodFrom || byText(a.learnerId, b.learnerId)),
      );
    },
    saveReport(r, expected) {
      const was = db.t.progressReports.get(r.id);
      if (!was || was.tenantId !== r.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!may(P.report.select, reportRow(was)) || !may(P.report.update, reportRow(was))) return Promise.resolve(false);
      if (was.status === 'sent') return fails('a sent report never changes');
      if (was.aiDrafted && !r.aiDrafted) return fails('the mark of an AI draft stays');
      if (
        was.classId !== r.classId ||
        was.learnerId !== r.learnerId ||
        was.periodFrom !== r.periodFrom ||
        was.periodTo !== r.periodTo ||
        was.createdBy !== r.createdBy
      )
        return fails('a report keeps its learner, class and period');
      if (!may(P.report.updateCheck ?? P.report.update, reportRow(r))) return refused('this report');
      db.t.progressReports.set(r.id, { ...r, revision: expected + 1 });
      return Promise.resolve(true);
    },
    reportRecipients(tenantId, learnerId) {
      const asker = f.person ?? '';
      const writes =
        f.holds(tenantId, ['owner', 'admin']) ||
        db.t.enrolments.some(
          e =>
            e.tenantId === tenantId &&
            e.personId === learnerId &&
            e.until === null &&
            e.classId !== null &&
            f.inClass(tenantId, e.classId, true),
        );
      if (!asker || !writes) return Promise.resolve([]);
      const out = db.t.relations
        .filter(r => r.tenantId === tenantId && r.relation === 'guardian_of' && r.objectId === learnerId)
        .map(r => r.subjectId)
        .filter(g => db.t.members.get(`${tenantId}|${g}`)?.status === 'active')
        .filter(
          g =>
            ![...db.t.guardianLinks.values()].some(
              l => l.tenantId === tenantId && l.learnerId === learnerId && l.guardianId === g && !l.receivesReports,
            ),
        );
      return Promise.resolve([...new Set(out)].sort(byText));
    },
    addRun(run, marks) {
      if (!may(P.run.insert, runRow(run))) return refused('this run');
      if (db.t.normRuns.has(run.id)) return fails(`run ${run.id} exists`);
      for (const m of marks) {
        if (!may(P.mark.insert, markRow(m))) return refused('this mark');
        const e = db.t.gradeEntries.find(x => x.id === m.entryId);
        if (!e || e.tenantId !== m.tenantId || e.classId !== m.classId || e.learnerId !== m.learnerId || e.score !== m.raw)
          return fails("a mark copies its entry's raw score");
        if (
          db.t.normMarks.some(x => x.entryId === m.entryId && x.status === 'active') ||
          marks.filter(x => x.entryId === m.entryId).length > 1
        )
          return fails('an entry has one mark in force');
      }
      db.t.normRuns.set(run.id, run);
      db.t.normMarks = [...db.t.normMarks, ...marks];
      return Promise.resolve();
    },
    run(tenantId, id) {
      const r = db.t.normRuns.get(id);
      return Promise.resolve(r && r.tenantId === tenantId && may(P.run.select, runRow(r)) ? r : null);
    },
    runs(tenantId, classId) {
      return Promise.resolve(
        [...db.t.normRuns.values()]
          .filter(
            r => r.tenantId === tenantId && (classId === undefined || r.scope.classIds.includes(classId)) && may(P.run.select, runRow(r)),
          )
          .sort((a, b) => b.appliedAt - a.appliedAt || byText(b.id, a.id)),
      );
    },
    revertRun(tenantId, id, by, at, reason) {
      const r = db.t.normRuns.get(id);
      if (!r || r.tenantId !== tenantId || !may(P.run.select, runRow(r)) || !may(P.run.update, runRow(r))) return Promise.resolve(false);
      const next: NormalisationRun = { ...r, status: 'reverted', revertedBy: by, revertedAt: at, revertReason: reason };
      if (!may(P.run.updateCheck ?? P.run.update, runRow(next))) return refused('this run');
      db.t.normRuns.set(id, next);
      db.t.normMarks = db.t.normMarks.map(m => (m.runId === id ? { ...m, status: 'reverted' } : m));
      return Promise.resolve(true);
    },
    marks(tenantId, q) {
      return Promise.resolve(
        db.t.normMarks
          .filter(
            m =>
              m.tenantId === tenantId &&
              (q.runId === undefined || m.runId === q.runId) &&
              (q.classId === undefined || m.classId === q.classId) &&
              (q.learnerId === undefined || m.learnerId === q.learnerId) &&
              (!q.active || m.status === 'active') &&
              may(P.mark.select, markRow(m)),
          )
          .sort((a, b) => byText(a.classId, b.classId) || byText(a.learnerId, b.learnerId) || byText(a.entryId, b.entryId)),
      );
    },
  };
}

export function portfolioFor(db: { t: World }, f: RowFacts): PortfolioStore {
  const P = { piece: policyOf('portfolio_pieces'), comment: policyOf('portfolio_comments') };
  const may = (r: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean => !!r && rowAllowed(r, row, f);
  return {
    addPiece(p) {
      if (!may(P.piece.insert, pieceRow(p))) return refused('this piece');
      if (db.t.portfolioPieces.has(p.id)) return fails(`piece ${p.id} exists`);
      if ((p.kind === 'work' || p.kind === 'exam') !== (p.refId !== null)) return fails('work and exams name what they are');
      db.t.portfolioPieces.set(p.id, p);
      return Promise.resolve();
    },
    piece(tenantId, id) {
      const p = db.t.portfolioPieces.get(id);
      return Promise.resolve(p && p.tenantId === tenantId && may(P.piece.select, pieceRow(p)) ? p : null);
    },
    pieces(tenantId, learnerId) {
      return Promise.resolve(
        [...db.t.portfolioPieces.values()]
          .filter(p => p.tenantId === tenantId && p.learnerId === learnerId && may(P.piece.select, pieceRow(p)))
          .sort((a, b) => b.takenAt - a.takenAt || byText(a.id, b.id)),
      );
    },
    savePiece(p, expected) {
      const was = db.t.portfolioPieces.get(p.id);
      if (!was || was.tenantId !== p.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!may(P.piece.select, pieceRow(was)) || !may(P.piece.update, pieceRow(was))) return Promise.resolve(false);
      if (!may(P.piece.update, pieceRow(p))) return refused('this piece');
      db.t.portfolioPieces.set(p.id, { ...p, revision: expected + 1 });
      return Promise.resolve(true);
    },
    removePiece(tenantId, id) {
      const p = db.t.portfolioPieces.get(id);
      if (!p || p.tenantId !== tenantId || !may(P.piece.select, pieceRow(p)) || !may(P.piece.delete, pieceRow(p)))
        return Promise.resolve(false);
      db.t.portfolioPieces.delete(id);
      db.t.portfolioComments = db.t.portfolioComments.filter(c => c.pieceId !== id);
      return Promise.resolve(true);
    },
    addComment(c) {
      if (!may(P.comment.insert, commentRow(c))) return refused('this comment');
      const p = db.t.portfolioPieces.get(c.pieceId);
      if (!p || p.tenantId !== c.tenantId || p.learnerId !== c.learnerId || p.visibility === 'self' || !may(P.piece.select, pieceRow(p)))
        return fails('a comment is on a piece shown to the school');
      db.t.portfolioComments = [...db.t.portfolioComments, c];
      return Promise.resolve();
    },
    comments(tenantId, learnerId) {
      return Promise.resolve(
        db.t.portfolioComments
          .filter(c => c.tenantId === tenantId && c.learnerId === learnerId && may(P.comment.select, commentRow(c)))
          .sort((a, b) => a.createdAt - b.createdAt || byText(a.id, b.id)),
      );
    },
  };
}

/** inst.erase_step for these tables: the person's own rows go; their name on the rest stays, anonymised. */
export function eraseGrades(
  db: { t: GradesTables },
  t: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const erased: Record<string, number> = {};
  const anonymised: Record<string, number> = {};
  const inT = (x: { tenantId: string }) => x.tenantId === t;
  let before = db.t.warningReviews.length;
  db.t.warningReviews = db.t.warningReviews.filter(r => !(inT(r) && r.learnerId === who));
  erased['warning_reviews'] = before - db.t.warningReviews.length;
  let n = 0;
  for (const [k, r] of db.t.progressReports)
    if (inT(r) && r.learnerId === who) {
      db.t.progressReports.delete(k);
      n++;
    }
  erased['progress_reports'] = n;
  before = db.t.normMarks.length;
  db.t.normMarks = db.t.normMarks.filter(m => !(inT(m) && m.learnerId === who));
  erased['normalised_marks'] = before - db.t.normMarks.length;
  const gone = new Set([...db.t.portfolioPieces.values()].filter(p => inT(p) && p.learnerId === who).map(p => p.id));
  for (const id of gone) db.t.portfolioPieces.delete(id);
  erased['portfolio_pieces'] = gone.size;
  before = db.t.portfolioComments.length;
  db.t.portfolioComments = db.t.portfolioComments.filter(
    c => !(inT(c) && (c.learnerId === who || c.authorId === who || gone.has(c.pieceId))),
  );
  erased['portfolio_comments'] = before - db.t.portfolioComments.length;
  // their name on what stays
  const count = { rules: 0, reviews: 0, created: 0, updated: 0, approved: 0, sent: 0, recipients: 0, applied: 0, reverted: 0, marks: 0 };
  db.t.gradeRules = db.t.gradeRules.map(r => (inT(r) && r.setBy === who ? (count.rules++, { ...r, setBy: anon }) : r));
  db.t.warningReviews = db.t.warningReviews.map(r => (inT(r) && r.reviewedBy === who ? (count.reviews++, { ...r, reviewedBy: anon }) : r));
  for (const [k, r] of db.t.progressReports) {
    if (!inT(r)) continue;
    const x = {
      ...r,
      createdBy: r.createdBy === who ? (count.created++, anon) : r.createdBy,
      updatedBy: r.updatedBy === who ? (count.updated++, anon) : r.updatedBy,
      approvedBy: r.approvedBy === who ? (count.approved++, anon) : r.approvedBy,
      sentBy: r.sentBy === who ? (count.sent++, anon) : r.sentBy,
      recipients: r.recipients.includes(who) ? (count.recipients++, r.recipients.filter(g => g !== who)) : r.recipients,
    };
    db.t.progressReports.set(k, x);
  }
  for (const [k, r] of db.t.normRuns) {
    if (!inT(r)) continue;
    db.t.normRuns.set(k, {
      ...r,
      appliedBy: r.appliedBy === who ? (count.applied++, anon) : r.appliedBy,
      revertedBy: r.revertedBy === who ? (count.reverted++, anon) : r.revertedBy,
    });
  }
  db.t.normMarks = db.t.normMarks.map(m => (inT(m) && m.appliedBy === who ? (count.marks++, { ...m, appliedBy: anon }) : m));
  Object.assign(anonymised, {
    grade_rules_set_by: count.rules,
    warning_reviews_reviewed_by: count.reviews,
    progress_reports_created_by: count.created,
    progress_reports_updated_by: count.updated,
    progress_reports_approved_by: count.approved,
    progress_reports_sent_by: count.sent,
    progress_reports_recipients: count.recipients,
    normalisation_runs_applied_by: count.applied,
    normalisation_runs_reverted_by: count.reverted,
    normalised_marks_applied_by: count.marks,
  });
  return { erased, anonymised };
}

/** inst.export_parts for these tables. */
export function exportGrades(
  db: { t: GradesTables },
  tenantId: string,
  s: string,
): Record<'progress_reports' | 'normalised_marks' | 'portfolio_pieces' | 'portfolio_comments', Record<string, unknown>[]> {
  const rows = <T extends object>(list: Iterable<T>, keep: (x: T) => boolean): Record<string, unknown>[] =>
    [...list].filter(keep).map(x => ({ ...x }) as Record<string, unknown>);
  return {
    progress_reports: rows(db.t.progressReports.values(), r => r.tenantId === tenantId && r.learnerId === s),
    normalised_marks: rows(db.t.normMarks, m => m.tenantId === tenantId && m.learnerId === s),
    portfolio_pieces: rows(db.t.portfolioPieces.values(), p => p.tenantId === tenantId && p.learnerId === s),
    portfolio_comments: rows(db.t.portfolioComments, c => c.tenantId === tenantId && (c.learnerId === s || c.authorId === s)),
  };
}
