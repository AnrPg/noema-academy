/**
 * SchoolReportsStore in memory, as cloud/sql/institutions/058_school_reports.sql: the generated row rules (policyOf), the
 * triggers (an answer or a text only while the evaluation is open and never more than the learners who answered; a text
 * reviewed once; an evaluation keeps its class and questions, a closed one never changes) and the security-definer answers
 * inst.evaluation_answer_count, evaluation_answer_rows and evaluation_comment_rows, worked out from the tables. Its tables
 * live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { MIN_GROUP, evaluationClosed, snapshotAudience } from '../../contracts/school-reports.ts';
import type {
  Evaluation,
  EvaluationAnswer,
  EvaluationComment,
  EvaluationForm,
  ExportReceipt,
  ReportSnapshot,
} from '../../contracts/school-reports.ts';
import type { SchoolReportsStore } from '../../ports/school-reports.ts';

export interface SchoolReportsTables {
  reportSnapshots: Map<string, ReportSnapshot>;
  evaluationForms: Map<string, EvaluationForm>;
  evaluations: Map<string, Evaluation>;
  /** evaluation|person */
  evaluationLedger: Set<string>;
  evaluationAnswers: EvaluationAnswer[];
  evaluationComments: Map<string, EvaluationComment>;
  reportExports: Map<string, ExportReceipt>;
}

export const emptySchoolReportsTables = (): SchoolReportsTables => ({
  reportSnapshots: new Map(),
  evaluationForms: new Map(),
  evaluations: new Map(),
  evaluationLedger: new Set(),
  evaluationAnswers: [],
  evaluationComments: new Map(),
  reportExports: new Map(),
});

export const copySchoolReportsTables = (t: SchoolReportsTables): SchoolReportsTables => ({
  reportSnapshots: new Map(t.reportSnapshots),
  evaluationForms: new Map(t.evaluationForms),
  evaluations: new Map(t.evaluations),
  evaluationLedger: new Set(t.evaluationLedger),
  evaluationAnswers: [...t.evaluationAnswers],
  evaluationComments: new Map(t.evaluationComments),
  reportExports: new Map(t.reportExports),
});

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const snapKey = (s: Pick<ReportSnapshot, 'tenantId' | 'kind' | 'unitId' | 'termId'>): string =>
  `${s.tenantId}|${s.kind}|${s.unitId ?? ''}|${s.termId}`;
const ledgerKey = (evaluationId: string, person: string): string => `${evaluationId}|${person}`;

const snapshotRow = (s: ReportSnapshot) => ({
  tenant_id: s.tenantId,
  unit_id: s.unitId,
  audience: snapshotAudience(s.kind),
  refreshed_by: s.refreshedBy,
});
const formRow = (f: EvaluationForm) => ({
  tenant_id: f.tenantId,
  unit_id: f.unitId,
  scope: f.unitId === null ? 'school' : 'unit',
  created_by: f.createdBy,
  updated_by: f.updatedBy,
});
const evaluationRow = (e: Evaluation) => ({ tenant_id: e.tenantId, class_id: e.classId, unit_id: e.unitId, opened_by: e.openedBy });
const answerRow = (a: EvaluationAnswer) => ({ tenant_id: a.tenantId, class_id: a.classId });
const commentRow = (c: EvaluationComment) => ({
  tenant_id: c.tenantId,
  class_id: c.classId,
  unit_id: c.unitId,
  status: c.status,
  reviewed_by: c.reviewedBy,
});
const exportRow = (r: ExportReceipt) => ({ tenant_id: r.tenantId, requested_by: r.requestedBy });

export function schoolReportsFor(db: { t: SchoolReportsTables }, f: RowFacts): SchoolReportsStore {
  const P = {
    snap: policyOf('report_snapshots'),
    form: policyOf('evaluation_forms'),
    ev: policyOf('evaluations'),
    ledger: policyOf('evaluation_ledger'),
    answer: policyOf('evaluation_answers'),
    comment: policyOf('evaluation_comments'),
    exp: policyOf('report_exports'),
  };
  const may = (r: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean => !!r && rowAllowed(r, row, f);
  const managers = ['owner', 'admin'] as const;

  /** inst.evaluation_reader: a teacher of the course, a manager, whoever may manage the class's unit */
  const reader = (e: Evaluation): boolean =>
    f.holds(e.tenantId) &&
    ((f.person !== null && e.teacherIds.includes(f.person)) ||
      f.holds(e.tenantId, managers) ||
      (e.unitId !== null && f.mayInUnit(e.tenantId, e.unitId, 'unit.manage')));
  const count = (evaluationId: string): number => db.t.evaluationAnswers.filter(a => a.evaluationId === evaluationId).length;
  /** inst.evaluation_shown */
  const shown = (tenantId: string, evaluationId: string, now: number): boolean => {
    const e = db.t.evaluations.get(evaluationId);
    return !!e && e.tenantId === tenantId && reader(e) && evaluationClosed(e, now) && count(e.id) >= MIN_GROUP;
  };

  return {
    saveSnapshot(s) {
      const k = snapKey(s);
      const was = db.t.reportSnapshots.get(k);
      if (was) {
        if (!may(P.snap.select, snapshotRow(was)) || !may(P.snap.update, snapshotRow(was))) return refused('this snapshot');
        if (!may(P.snap.updateCheck ?? P.snap.update, snapshotRow(s))) return refused('this snapshot');
      } else if (!may(P.snap.insert, snapshotRow(s))) return refused('this snapshot');
      db.t.reportSnapshots.set(k, s);
      return Promise.resolve();
    },
    snapshot(tenantId, kind, unitId, termId) {
      const s = db.t.reportSnapshots.get(snapKey({ tenantId, kind, unitId, termId }));
      return Promise.resolve(s && may(P.snap.select, snapshotRow(s)) ? s : null);
    },
    snapshotById(tenantId, id) {
      const s = [...db.t.reportSnapshots.values()].find(x => x.tenantId === tenantId && x.id === id);
      return Promise.resolve(s && may(P.snap.select, snapshotRow(s)) ? s : null);
    },

    saveForm(form, expected) {
      const was = db.t.evaluationForms.get(form.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!may(P.form.insert, formRow(form))) return refused('this form');
        db.t.evaluationForms.set(form.id, { ...form, revision: 1 });
        return Promise.resolve(true);
      }
      if (!was || was.tenantId !== form.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!may(P.form.select, formRow(was)) || !may(P.form.update, formRow(was))) return Promise.resolve(false);
      if (!may(P.form.updateCheck ?? P.form.update, formRow(form))) return refused('this form');
      db.t.evaluationForms.set(form.id, { ...form, revision: expected + 1 });
      return Promise.resolve(true);
    },
    form(tenantId, id) {
      const x = db.t.evaluationForms.get(id);
      return Promise.resolve(x && x.tenantId === tenantId && may(P.form.select, formRow(x)) ? x : null);
    },
    forms(tenantId) {
      return Promise.resolve(
        [...db.t.evaluationForms.values()]
          .filter(x => x.tenantId === tenantId && may(P.form.select, formRow(x)))
          .sort((a, b) => byText(a.title, b.title) || byText(a.id, b.id)),
      );
    },

    addEvaluation(e) {
      if (!may(P.ev.insert, evaluationRow(e))) return refused('this evaluation');
      if (db.t.evaluations.has(e.id)) return fails('duplicate evaluation');
      if (!(e.closesAt > e.opensAt) || e.closesAt - e.opensAt > 60 * 86_400_000) return fails('an evaluation window is 60 days at most');
      db.t.evaluations.set(e.id, { ...e, revision: 1 });
      return Promise.resolve();
    },
    evaluation(tenantId, id) {
      const e = db.t.evaluations.get(id);
      return Promise.resolve(e && e.tenantId === tenantId && may(P.ev.select, evaluationRow(e)) ? e : null);
    },
    evaluations(tenantId, q) {
      return Promise.resolve(
        [...db.t.evaluations.values()]
          .filter(
            e =>
              e.tenantId === tenantId &&
              (q.classIds === undefined || q.classIds.includes(e.classId)) &&
              (q.formId === undefined || e.formId === q.formId) &&
              may(P.ev.select, evaluationRow(e)),
          )
          .sort((a, b) => b.opensAt - a.opensAt || byText(a.id, b.id)),
      );
    },
    saveEvaluation(e, expected) {
      const was = db.t.evaluations.get(e.id);
      if (!was || was.tenantId !== e.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!may(P.ev.select, evaluationRow(was)) || !may(P.ev.update, evaluationRow(was))) return Promise.resolve(false);
      if (was.status === 'closed') return Promise.resolve(false);
      if (
        was.classId !== e.classId ||
        was.formId !== e.formId ||
        JSON.stringify(was.questions) !== JSON.stringify(e.questions) ||
        was.teacherIds.join() !== e.teacherIds.join() ||
        was.opensAt !== e.opensAt
      )
        return fails('an evaluation keeps its class and questions');
      db.t.evaluations.set(e.id, { ...e, revision: expected + 1 });
      return Promise.resolve(true);
    },

    answered(tenantId, evaluationId) {
      const e = db.t.evaluations.get(evaluationId);
      return Promise.resolve(
        !!e && e.tenantId === tenantId && f.person !== null && db.t.evaluationLedger.has(ledgerKey(evaluationId, f.person)),
      );
    },
    submit(tenantId, evaluationId, answer, comments) {
      const e = db.t.evaluations.get(evaluationId);
      if (!e || e.tenantId !== tenantId || f.person === null) return refused('this answer');
      if (e.status !== 'open') return Promise.resolve('closed');
      const k = ledgerKey(evaluationId, f.person);
      if (db.t.evaluationLedger.has(k)) return Promise.resolve('answered');
      const lineRow = { tenant_id: tenantId, class_id: e.classId, person_id: f.person };
      if (!may(P.ledger.insert, lineRow)) return refused('this answer');
      if (answer.evaluationId !== e.id || answer.classId !== e.classId || !may(P.answer.insert, answerRow(answer)))
        return refused('this answer');
      for (const c of comments)
        if (c.evaluationId !== e.id || c.classId !== e.classId || c.status !== 'pending' || !may(P.comment.insert, commentRow(c)))
          return refused('this text');
      db.t.evaluationLedger = new Set([...db.t.evaluationLedger, k]);
      db.t.evaluationAnswers = [...db.t.evaluationAnswers, answer];
      for (const c of comments) db.t.evaluationComments.set(c.id, c);
      return Promise.resolve('ok');
    },
    answerCount(tenantId, evaluationId) {
      const e = db.t.evaluations.get(evaluationId);
      if (!e || e.tenantId !== tenantId) return Promise.resolve(null);
      const may = reader(e) || f.inClass(tenantId, e.classId, true) || f.oversees(tenantId, e.classId);
      return Promise.resolve(may ? count(evaluationId) : null);
    },
    shownAnswers(tenantId, evaluationId, now) {
      if (!shown(tenantId, evaluationId, now)) return Promise.resolve([]);
      return Promise.resolve(
        db.t.evaluationAnswers
          .filter(a => a.tenantId === tenantId && a.evaluationId === evaluationId)
          .sort((a, b) => byText(a.id, b.id))
          // the rows carry no id on the way out (as inst.evaluation_answer_rows): a reader sees values only
          .map((a, i) => ({ ...a, id: `eva_row${String(i).padStart(6, '0')}` })),
      );
    },
    shownComments(tenantId, evaluationId, now) {
      if (!shown(tenantId, evaluationId, now)) return Promise.resolve([]);
      return Promise.resolve(
        [...db.t.evaluationComments.values()]
          .filter(c => c.tenantId === tenantId && c.evaluationId === evaluationId && c.status === 'approved')
          .sort((a, b) => byText(a.questionId, b.questionId) || byText(a.id, b.id)),
      );
    },
    comments(tenantId, q) {
      return Promise.resolve(
        [...db.t.evaluationComments.values()]
          .filter(
            c =>
              c.tenantId === tenantId &&
              (q.evaluationId === undefined || c.evaluationId === q.evaluationId) &&
              (q.status === undefined || c.status === q.status) &&
              may(P.comment.select, commentRow(c)),
          )
          .sort((a, b) => byText(a.evaluationId, b.evaluationId) || byText(a.questionId, b.questionId) || byText(a.id, b.id)),
      );
    },
    reviewComment(tenantId, id, status, by, at) {
      const c = db.t.evaluationComments.get(id);
      if (!c || c.tenantId !== tenantId || c.status !== 'pending') return Promise.resolve(false);
      if (!may(P.comment.select, commentRow(c)) || !may(P.comment.update, commentRow(c))) return Promise.resolve(false);
      const next: EvaluationComment = { ...c, status, reviewedBy: by, reviewedAt: at };
      if (!may(P.comment.updateCheck ?? P.comment.update, commentRow(next))) return refused('this review');
      db.t.evaluationComments.set(id, next);
      return Promise.resolve(true);
    },

    addExport(r) {
      if (!may(P.exp.insert, exportRow(r))) return refused('this export');
      if (db.t.reportExports.has(r.id)) return fails('duplicate export');
      db.t.reportExports.set(r.id, r);
      return Promise.resolve();
    },
    exportReceipt(tenantId, id) {
      const r = db.t.reportExports.get(id);
      return Promise.resolve(r && r.tenantId === tenantId && may(P.exp.select, exportRow(r)) ? r : null);
    },
    exports(tenantId, limit, kind) {
      return Promise.resolve(
        [...db.t.reportExports.values()]
          .filter(r => r.tenantId === tenantId && (kind === undefined || r.kind === kind) && may(P.exp.select, exportRow(r)))
          .sort((a, b) => b.requestedAt - a.requestedAt || byText(b.id, a.id))
          .slice(0, limit),
      );
    },
  };
}

/** The erasure of a person (006_retention.sql): their lines of the ledger go; their name on what stays is anonymised. */
export function eraseSchoolReports(
  db: { t: SchoolReportsTables },
  t: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const inT = (x: { tenantId: string }) => x.tenantId === t;
  const before = db.t.evaluationLedger.size;
  const evs = new Set([...db.t.evaluations.values()].filter(inT).map(e => e.id));
  db.t.evaluationLedger = new Set([...db.t.evaluationLedger].filter(k => !(k.endsWith(`|${who}`) && evs.has(k.slice(0, k.indexOf('|'))))));
  const erased = { evaluation_ledger: before - db.t.evaluationLedger.size };
  const n = { snap: 0, fc: 0, fu: 0, eo: 0, ec: 0, et: 0, cr: 0, xp: 0 };
  for (const [k, s] of db.t.reportSnapshots)
    if (inT(s) && s.refreshedBy === who) {
      n.snap++;
      db.t.reportSnapshots.set(k, { ...s, refreshedBy: anon });
    }
  for (const [k, x] of db.t.evaluationForms) {
    if (!inT(x)) continue;
    const y = {
      ...x,
      createdBy: x.createdBy === who ? (n.fc++, anon) : x.createdBy,
      updatedBy: x.updatedBy === who ? (n.fu++, anon) : x.updatedBy,
    };
    db.t.evaluationForms.set(k, y);
  }
  for (const [k, e] of db.t.evaluations) {
    if (!inT(e)) continue;
    db.t.evaluations.set(k, {
      ...e,
      openedBy: e.openedBy === who ? (n.eo++, anon) : e.openedBy,
      closedBy: e.closedBy === who ? (n.ec++, anon) : e.closedBy,
      teacherIds: e.teacherIds.includes(who) ? (n.et++, e.teacherIds.filter(p => p !== who)) : e.teacherIds,
    });
  }
  for (const [k, c] of db.t.evaluationComments)
    if (inT(c) && c.reviewedBy === who) {
      n.cr++;
      db.t.evaluationComments.set(k, { ...c, reviewedBy: anon });
    }
  for (const [k, r] of db.t.reportExports)
    if (inT(r) && r.requestedBy === who) {
      n.xp++;
      db.t.reportExports.set(k, { ...r, requestedBy: anon });
    }
  return {
    erased,
    anonymised: {
      report_snapshots_refreshed_by: n.snap,
      evaluation_forms_created_by: n.fc,
      evaluation_forms_updated_by: n.fu,
      evaluations_opened_by: n.eo,
      evaluations_closed_by: n.ec,
      evaluations_teacher_ids: n.et,
      evaluation_comments_reviewed_by: n.cr,
      report_exports_requested_by: n.xp,
    },
  };
}

/** What the person's export holds (028_iam.sql inst.export_parts): the evaluations they answered, the exports they made. */
export function exportSchoolReports(
  db: { t: SchoolReportsTables },
  tenantId: string,
  s: string,
): Record<'evaluation_ledger' | 'report_exports', Record<string, unknown>[]> {
  const ledger = [...db.t.evaluationLedger]
    .map(k => ({ evaluationId: k.slice(0, k.indexOf('|')), personId: k.slice(k.indexOf('|') + 1) }))
    .filter(x => x.personId === s && db.t.evaluations.get(x.evaluationId)?.tenantId === tenantId)
    .map(x => ({
      evaluation_id: x.evaluationId,
      tenant_id: tenantId,
      class_id: db.t.evaluations.get(x.evaluationId)?.classId,
      person_id: s,
    }));
  return {
    evaluation_ledger: ledger,
    report_exports: [...db.t.reportExports.values()].filter(r => r.tenantId === tenantId && r.requestedBy === s).map(r => ({ ...r })),
  };
}
