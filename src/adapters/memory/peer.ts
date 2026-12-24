/**
 * PeerStore in memory, as cloud/sql/institutions/017_peer.sql: the generated row rules (policyOf) and the triggers (a
 * review only of handed-in work of the assignment, never by one of its authors, copied from the submission; submitted
 * once), and inst.peer_work for the reviewer. Its table lives in the memory tenancy's (src/adapters/memory/tenancy.ts),
 * so a unit of work's rollback undoes it; reviews go with their submission.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { PeerReview } from '../../contracts/peer.ts';
import type { Submission, SubmissionPart, SubmissionVersion } from '../../contracts/submissions.ts';
import type { PeerStore } from '../../ports/peer.ts';

export interface PeerTables {
  submissions: Map<string, Submission>;
  parts: SubmissionPart[];
  versions: SubmissionVersion[];
  peerReviews: PeerReview[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

/** The authors of a submission: its learner and its group's members. */
export const authorsOf = (s: Submission): string[] => [...(s.members ?? []).filter(m => m !== s.learnerId), s.learnerId];

/** The reviews of submissions that go (the foreign key's cascade). */
export function dropPeerReviews(t: PeerTables, gone: ReadonlySet<string>): void {
  t.peerReviews = t.peerReviews.filter(r => !gone.has(r.submissionId));
}

export function peerFor(db: { t: PeerTables }, f: RowFacts): PeerStore {
  const pr = policyOf('peer_reviews');
  const row = (r: PeerReview) => ({
    tenant_id: r.tenantId,
    class_id: r.classId,
    reviewer_id: r.reviewerId,
    assigned_by: r.assignedBy,
    authors: r.authors,
    status: r.status,
  });
  const seen = (r: PeerReview) => rowAllowed(pr.select, row(r), f);
  return {
    assign(reviews) {
      const out: PeerReview[] = [];
      for (const r of reviews) {
        const s = db.t.submissions.get(r.submissionId);
        if (!s || s.tenantId !== r.tenantId || s.classId !== r.classId || s.assignmentId !== r.assignmentId || s.status !== 'submitted')
          return refused('a review of this work');
        const x: PeerReview = { ...r, authors: authorsOf(s), version: s.version };
        if (!rowAllowed(pr.insert, row(x), f)) return refused('this review');
        if (x.authors.includes(x.reviewerId)) return Promise.reject(new Error('nobody reviews their own work'));
        if ([...db.t.peerReviews, ...out].some(y => y.id === x.id || (y.submissionId === x.submissionId && y.reviewerId === x.reviewerId)))
          return Promise.reject(new Error(`review ${x.id} exists`));
        out.push(x);
      }
      db.t.peerReviews = [...db.t.peerReviews, ...out];
      return Promise.resolve();
    },
    reviews(assignmentId) {
      return Promise.resolve(
        db.t.peerReviews
          .filter(r => r.assignmentId === assignmentId && seen(r))
          .sort((a, b) =>
            a.submissionId < b.submissionId ? -1 : a.submissionId > b.submissionId ? 1 : a.reviewerId < b.reviewerId ? -1 : 1,
          ),
      );
    },
    submit(x) {
      const i = db.t.peerReviews.findIndex(r => r.id === x.id);
      const r = db.t.peerReviews[i];
      // as row-level security: a row the person may not change is not found
      if (!r || !seen(r) || pr.update === undefined || !rowAllowed(pr.update, row(r), f)) return Promise.resolve(false);
      if (r.status !== 'assigned') return Promise.resolve(false);
      db.t.peerReviews[i] = { ...r, status: 'submitted', choices: x.choices, comment: x.comment, submittedAt: x.at };
      return Promise.resolve(true);
    },
    feedbackOn(assignmentId) {
      const p = f.person;
      return Promise.resolve(
        db.t.peerReviews
          .filter(
            r => r.assignmentId === assignmentId && r.status === 'submitted' && p !== null && r.authors.includes(p) && f.holds(r.tenantId),
          )
          .map(r => ({
            ...r,
            reviewerId: r.anonymous ? '' : r.reviewerId,
            assignedBy: r.anonymous ? '' : r.assignedBy,
            authors: [],
          }))
          .sort((a, b) =>
            a.submissionId < b.submissionId
              ? -1
              : a.submissionId > b.submissionId
                ? 1
                : (a.submittedAt ?? 0) - (b.submittedAt ?? 0) || (a.id < b.id ? -1 : 1),
          ),
      );
    },
    work(reviewId) {
      const r = db.t.peerReviews.find(x => x.id === reviewId);
      if (!r || r.reviewerId !== f.person || !f.inClass(r.tenantId, r.classId, false)) return Promise.resolve(null);
      const now = db.t.submissions.get(r.submissionId);
      if (!now) return Promise.resolve(null);
      // the version handed in when the review was assigned, kept as a version once the teacher asked for the work again
      let s: Submission = now;
      if (now.version !== r.version) {
        const v = db.t.versions.find(x => x.submissionId === now.id && x.version === r.version);
        if (!v) return Promise.resolve(null);
        s = {
          ...now,
          status: 'submitted',
          text: v.text,
          results: v.results,
          receivedAt: v.receivedAt,
          deviceAt: v.deviceAt,
          submittedAt: v.submittedAt,
          timeSource: v.timeSource,
          offline: v.offline,
          late: v.late,
          penalty: v.penalty,
          version: v.version,
          dueAt: v.dueAt,
        };
      }
      return Promise.resolve({
        submission: { ...s, learnerId: '', members: null, clientKey: null },
        parts: db.t.parts
          .filter(p => p.submissionId === s.id && p.version === r.version)
          .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
          .map(p => ({ ...p, learnerId: '' })),
      });
    },
  };
}
