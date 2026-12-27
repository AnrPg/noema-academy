/**
 * The gradebook's school part (plan S1-GRD, docs/adr/091), on the server (noema-api): the school's grade rules, early
 * warnings as suggestions to staff, progress reports for families, normalisation, and each learner's portfolio. Each
 * behind its tenant's switch (early_warning, progress_reports, normalisation, portfolio; docs/adr/016): off, refused
 * with the reason switched_off, and the data stays.
 *
 * High-risk uses under the EU AI Act (Annex III point 3(b), docs/compliance/high_risk.json Ζ5–Ζ7): the warnings, the
 * AI's draft of a report's text and IRT normalisation evaluate learning outcomes. A person always decides: a warning is a
 * suggestion to the staff with its reasons, never shown to the learner or the family, and a person reviews it; an AI
 * writes a report's text only as a draft a teacher edits and approves, and only a person sends it; a normalisation is
 * previewed, applied by a person allowed by the school's rules, and undone at will; the raw grades never change. Only
 * the drafting of a report's text is served to agents over MCP.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { ASSIGNMENT_ID_PATTERN } from '../../assignments.ts';
import { EXAM_ID_PATTERN } from '../../exams.ts';
import { UNIT_ID_PATTERN } from '../../school.ts';
import {
  CURVES,
  GRADES_LIMITS as GL,
  IRT_MODELS,
  NORM_METHODS,
  NORMALISERS,
  PIECE_ID_PATTERN,
  PIECE_KINDS,
  PIECE_VISIBILITIES,
  REPORT_ID_PATTERN,
  REPORT_STATUSES,
  REPORT_STEPS,
  RUN_ID_PATTERN,
  SIGNAL_KINDS,
  THRESHOLD_LIMITS as TL,
  WARNING_ACTIONS,
  WARNING_DECISIONS,
} from '../../grades.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const REPORT_ID = str({ pattern: REPORT_ID_PATTERN });
const RUN_ID = str({ pattern: RUN_ID_PATTERN });
const PIECE_ID = str({ pattern: PIECE_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const REVISION = int({ minimum: 0 });
const OUTCOME = str({ pattern: '^[A-Za-z0-9_.:-]{1,80}$' });
const CATEGORY = str({ pattern: '^[a-z][a-z0-9_]{0,39}$' });
const STAFF = ['admin', 'teacher'] as const;
const FAMILY = ['admin', 'teacher', 'learner', 'guardian'] as const;
const HIGH_RISK = { aiActHighRisk: true, humanOversight: 'none' } as const;
const errors = ['state.not_found', 'input.constraint'] as const;

const count = (max: number = TL.maxCount) => ({ type: ['integer', 'null'], minimum: 1, maximum: max });
const thresholds = obj(
  {
    windowDays: int({ minimum: TL.minWindowDays, maximum: TL.maxWindowDays }),
    attendanceRate: { type: ['integer', 'null'], minimum: 1, maximum: 10_000 },
    absences: count(),
    lateArrivals: count(),
    missingWork: count(),
    lateWork: count(),
    gradeDrop: { type: ['integer', 'null'], minimum: 1, maximum: 10_000 },
    minSignals: int({ minimum: 1, maximum: TL.maxSignals }),
  },
  [],
);
const rules = obj(
  {
    tenantId: TENANT_ID,
    unitId: UNIT_ID,
    warnings: thresholds,
    normalisers: oneOf([...NORMALISERS]),
    setBy: PERSON,
    setAt: WHEN,
    revision: int(),
  },
  ['tenantId', 'warnings', 'normalisers', 'setBy', 'setAt', 'revision'],
);
const signal = obj(
  { kind: oneOf([...SIGNAL_KINDS]), key: str(), params: open('what was measured and the threshold it crossed'), refs: arr(str()) },
  ['kind', 'key', 'params', 'refs'],
);
const review = obj(
  {
    id: str(),
    classId: CLASS_ID,
    learnerId: PERSON,
    signals: arr(signal),
    decision: oneOf([...WARNING_DECISIONS]),
    action: oneOf([...WARNING_ACTIONS]),
    note: str(),
    reviewedBy: PERSON,
    reviewedAt: WHEN,
  },
  ['id', 'classId', 'learnerId', 'signals', 'decision', 'reviewedBy', 'reviewedAt'],
);
const period = obj({ label: str(), from: WHEN, to: WHEN }, ['label', 'from', 'to']);
const report = open(
  'A progress report: id, classId, learnerId, period {label, from, to}, facts (the gradebook, attendance and work of the period), comment, and for the staff aiDrafted, status, recipients, who made, approved and sent it, revision.',
);
const scope = obj(
  {
    classIds: arr(CLASS_ID, { minItems: 1, maxItems: GL.maxRunClasses }),
    category: CATEGORY,
    assignmentId: str({ pattern: ASSIGNMENT_ID_PATTERN }),
    from: WHEN,
    to: WHEN,
  },
  ['classIds', 'category'],
);
const params = obj(
  {
    mean: int({ minimum: 0, maximum: 10_000 }),
    spread: int({ minimum: 1, maximum: 5_000 }),
    curve: oneOf([...CURVES]),
    points: int({ minimum: 1, maximum: 10_000 }),
    top: int({ minimum: 1, maximum: 10_000 }),
    model: oneOf([...IRT_MODELS]),
    examId: str({ pattern: EXAM_ID_PATTERN }),
  },
  [],
);
const runInput = obj({ tenantId: TENANT_ID, scope, method: oneOf([...NORM_METHODS]), params }, ['tenantId', 'scope', 'method']);
const markOut = open(
  'An entry’s raw and adjusted grade: entryId, learnerId, classId, raw, adjusted (basis points), value (z, T, percentile or θ), their labels in the class’s scale.',
);
const summary = open(
  'The group’s statistics before and after (n, mean, sd, adjustedMean, adjustedSd), IRT’s estimation (model, iterations, converged, items, excluded, skipped) and warnings. adjustedN counts the grades adjusted (IRT leaves the learners it did not measure raw); clipped counts the adjusted grades held at 0 or full marks (warning clipped).',
);
const run = open(
  'A normalisation run: id, scope, method, params, summary, status (active, reverted), who applied it and when, who reverted it, when and why.',
);
const piece = open(
  'A portfolio piece: id, learnerId, kind, classId, refId (the assignment or exam), title, note, url, outcomes, takenAt, visibility, starred, revision, comments [{id, authorId, body, createdAt}]. An exam piece carries result {total, max} once the exam’s result is released, where you may read it.',
);
const pieceFields = {
  title: str({ minLength: 1, maxLength: GL.maxTitle, pattern: '\\S' }),
  note: str({ maxLength: GL.maxPieceNote }),
  url: { type: ['string', 'null'], pattern: '^https://', maxLength: GL.maxUrl },
  outcomes: arr(OUTCOME, { maxItems: GL.maxOutcomes }),
  takenAt: WHEN,
  visibility: oneOf([...PIECE_VISIBILITIES]),
  starred: bool(),
  refId: str({ minLength: 1, maxLength: 80 }),
  classId: CLASS_ID,
};

export const GRADES_OPERATIONS: readonly OperationDescriptor[] = [
  // ── the school's grade rules ───────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'grade.set_rules',
    context: 'C9',
    summary:
      'Set the school’s grade rules (a manager), or a unit’s own (also whoever may manage the unit): the thresholds of the early warnings (the days looked back on; attendance below a rate; absences, late arrivals, missing and late work from a count; a drop of the grades) — a null switches a signal off — how many signals make a warning, and who may normalise grades (managers; also whoever may assess in the unit; also the class’s teachers). The nearest unit up the tree with its own rules wins, else the school’s. Give the revision you read (0: none yet).',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, warnings: thresholds, normalisers: oneOf([...NORMALISERS]), revision: REVISION }, [
      'tenantId',
      'revision',
    ]),
    output: rules,
    errors: [...errors, 'state.stale_revision'],
    emits: ['GradeRulesSet'],
    idempotent: true,
    expectedRevision: true,
    examples: [
      {
        title: 'Warn on two missing pieces of work or attendance under 80%',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', warnings: { missingWork: 2, attendanceRate: 8000 }, normalisers: 'assessors', revision: 0 },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'grade.get_rules',
    context: 'C9',
    summary: 'The school’s grade rules, each unit’s own, and the rules in force for a class (the staff).',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId']),
    output: obj(
      {
        school: rules,
        units: arr(rules),
        inForce: obj(
          { unitId: { type: ['string', 'null'], pattern: UNIT_ID_PATTERN }, warnings: thresholds, normalisers: oneOf([...NORMALISERS]) },
          ['unitId', 'warnings', 'normalisers'],
        ),
      },
      ['units', 'inForce'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'What our thresholds are', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
  // ── early warnings: suggestions to the staff ──────────────────────────────────────────────────────────────────────
  query({
    name: 'agents.list_warnings',
    context: 'C16',
    summary:
      'Early warnings, as suggestions to the staff only (never shown to the learner or the family): for a class (its teachers, whoever oversees it, a manager), each learner’s warning — new or reviewed — with its explainable signals (attendance, missing or late work, a drop of the grades, each with what was measured, the school’s threshold and the records it rests on); without a class, the weekly digest: how many suggestions each class you teach has (a manager: every class), counts only. No emotion, camera or voice is read. A person decides what to do (agents.acknowledge_warning).',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId']),
    output: obj(
      {
        classes: arr(
          obj(
            {
              classId: CLASS_ID,
              title: str(),
              suggestions: int({ minimum: 0 }),
              new: int({ minimum: 0 }),
              learners: arr(
                obj(
                  {
                    learnerId: PERSON,
                    warning: obj({ status: oneOf(['new', 'reviewed']), signals: arr(signal), review }, ['status', 'signals'], {
                      type: ['object', 'null'],
                    }),
                  },
                  ['learnerId', 'warning'],
                ),
              ),
            },
            ['classId', 'title', 'suggestions', 'new'],
          ),
        ),
        thresholds,
        at: WHEN,
      },
      ['classes', 'at'],
    ),
    errors: ['state.not_found'],
    risk: HIGH_RISK,
    examples: [
      { title: 'Who needs a look in 3B', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } },
      { title: 'This week’s digest', audience: 'admin', input: { tenantId: 'tn_abc123' } },
    ],
    nextActions: ['agents.acknowledge_warning'],
    runs: 'server',
  }),
  command({
    name: 'agents.acknowledge_warning',
    context: 'C16',
    summary:
      'Review a learner’s early warning (a person of the class’s staff): name the signals you saw (refused if the warning changed since), and decide — act (saying what you will do: talk with the learner, contact the family, refer to support, adjust the teaching, other), seen, or not a concern — with a note of your own. Nothing is sent or changed by it; you do what you decided. The review is kept; the learner and the family never see it.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        learnerId: PERSON,
        seen: arr(oneOf([...SIGNAL_KINDS]), { minItems: 1, maxItems: SIGNAL_KINDS.length }),
        decision: oneOf([...WARNING_DECISIONS]),
        action: oneOf([...WARNING_ACTIONS]),
        note: str({ maxLength: GL.maxNote }),
      },
      ['tenantId', 'classId', 'learnerId', 'seen', 'decision'],
    ),
    output: review,
    errors: [...errors],
    emits: ['EarlyWarningReviewed'],
    idempotent: false,
    risk: { aiActHighRisk: true, humanOversight: 'review' },
    examples: [
      {
        title: 'I’ll talk with them tomorrow',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          learnerId: 'p_learner1',
          seen: ['missing_work', 'absences'],
          decision: 'act',
          action: 'talk_with_learner',
        },
      },
    ],
    runs: 'server',
  }),
  // ── progress reports ──────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'grade.create_progress_report',
    context: 'C9',
    summary:
      'Make a period’s progress reports of a class (a teacher of it or a manager): one draft per learner (or those named), its facts taken from the gradebook, the attendance and the work of the period. A learner who has one for the period keeps it (existing).',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        period: obj({ label: str({ minLength: 1, maxLength: GL.maxPeriodLabel, pattern: '\\S' }), from: WHEN, to: WHEN }, [
          'label',
          'from',
          'to',
        ]),
        learnerIds: arr(PERSON, { minItems: 1, maxItems: GL.maxLearners }),
      },
      ['tenantId', 'classId', 'period'],
    ),
    output: obj({ created: arr(REPORT_ID), existing: arr(REPORT_ID) }, ['created', 'existing']),
    errors: [...errors],
    emits: ['ProgressReportCreated'],
    idempotent: true,
    examples: [
      {
        title: 'The autumn term’s reports',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          period: { label: 'Autumn term', from: '2026-09-01T00:00:00Z', to: '2026-12-23T00:00:00Z' },
        },
      },
    ],
    nextActions: ['grade.list_reports', 'grade.draft_report_text', 'grade.update_report'],
    runs: 'server',
  }),
  query({
    name: 'grade.list_reports',
    context: 'C9',
    summary:
      'The progress reports of a class with their status (draft, in review, approved, sent), whether a comment is missing and whether an AI drafted it, and how many are in each status (its teachers, whoever oversees it, a manager).',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, periodFrom: WHEN, periodTo: WHEN, status: oneOf([...REPORT_STATUSES]) }, [
      'tenantId',
      'classId',
    ]),
    output: obj(
      {
        reports: arr(
          obj(
            {
              id: REPORT_ID,
              learnerId: PERSON,
              period,
              status: oneOf([...REPORT_STATUSES]),
              commentMissing: bool(),
              aiDrafted: bool(),
              updatedAt: WHEN,
              revision: int(),
            },
            ['id', 'learnerId', 'period', 'status', 'commentMissing', 'aiDrafted', 'updatedAt', 'revision'],
          ),
        ),
        counts: obj(Object.fromEntries(REPORT_STATUSES.map(s => [s, int({ minimum: 0 })])), [...REPORT_STATUSES]),
      },
      ['reports', 'counts'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Where 3B’s reports stand', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'grade.get_report',
    context: 'C9',
    summary:
      'A progress report. The staff read it whole, or preview it as the learner or a guardian will see it (as); the learner and the guardians it went to read it once sent.',
    audiences: [...FAMILY],
    input: obj({ tenantId: TENANT_ID, reportId: REPORT_ID, as: oneOf(['learner', 'guardian']) }, ['tenantId', 'reportId']),
    output: obj({ report, preview: oneOf(['learner', 'guardian']) }, ['report']),
    errors: ['state.not_found'],
    examples: [
      { title: 'What the family will see', audience: 'teacher', input: { tenantId: 'tn_abc123', reportId: 'pr_abc12345', as: 'guardian' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'grade.update_report',
    context: 'C9',
    summary:
      'Write a report’s comment, or take its facts again (refresh), as a person of the class’s staff. An approved report goes back to draft; a sent one never changes. A comment an AI drafted stays marked so.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        reportId: REPORT_ID,
        revision: int({ minimum: 1 }),
        comment: str({ maxLength: GL.maxComment }),
        refresh: bool(),
      },
      ['tenantId', 'reportId', 'revision'],
    ),
    output: report,
    errors: [...errors, 'state.stale_revision'],
    emits: ['ProgressReportUpdated'],
    idempotent: false,
    expectedRevision: true,
    examples: [
      {
        title: 'The comment',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          reportId: 'pr_abc12345',
          revision: 1,
          comment: 'Steady progress in algebra; keep practising proofs.',
        },
      },
    ],
    nextActions: ['grade.review_report'],
    runs: 'server',
  }),
  command({
    name: 'grade.draft_report_text',
    context: 'C9',
    summary:
      'Draft a report’s comment from its facts (Claude, for a teacher of the class or a manager): the report stays a draft, marked as drafted by AI, until a person edits and approves it; an agent never approves or sends a report. Write from the report’s facts only, in the school’s language, about learning (no diagnosis, no guess at feelings or character).',
    audiences: ['agent', 'teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        reportId: REPORT_ID,
        revision: int({ minimum: 1 }),
        comment: str({ minLength: 1, maxLength: GL.maxComment }),
        refresh: bool(),
      },
      ['tenantId', 'reportId', 'revision', 'comment'],
    ),
    output: report,
    errors: [...errors, 'state.stale_revision'],
    emits: ['ReportTextDrafted'],
    idempotent: false,
    expectedRevision: true,
    risk: { aiActHighRisk: true, humanOversight: 'review' },
    examples: [
      {
        title: 'A draft for the teacher to edit',
        audience: 'agent',
        input: {
          tenantId: 'tn_abc123',
          reportId: 'pr_abc12345',
          revision: 1,
          comment: 'Handed in all work this term; grades in tests rose from 14 to 16.',
        },
      },
    ],
    nextActions: ['grade.get_report'],
    mcp: true,
    runs: 'server',
  }),
  command({
    name: 'grade.review_report',
    context: 'C9',
    summary:
      'Move a report on, as a person of the class’s staff: submit (a draft for review), approve (a draft or one in review; it needs a comment), return (back to draft).',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, reportId: REPORT_ID, revision: int({ minimum: 1 }), step: oneOf([...REPORT_STEPS]) }, [
      'tenantId',
      'reportId',
      'revision',
      'step',
    ]),
    output: report,
    errors: [...errors, 'state.stale_revision'],
    emits: ['ProgressReportReviewed'],
    idempotent: false,
    expectedRevision: true,
    examples: [
      { title: 'Approve it', audience: 'teacher', input: { tenantId: 'tn_abc123', reportId: 'pr_abc12345', revision: 2, step: 'approve' } },
    ],
    nextActions: ['grade.publish_report'],
    runs: 'server',
  }),
  command({
    name: 'grade.publish_report',
    context: 'C9',
    summary:
      'Send approved reports (named, or every approved one of a class and period), as a person: each goes to its learner and the guardians who receive reports (the school’s guardian links), each told by a notification. Once sent a report never changes.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        reportIds: arr(REPORT_ID, { minItems: 1, maxItems: GL.maxPublish }),
        classId: CLASS_ID,
        periodFrom: WHEN,
        periodTo: WHEN,
      },
      ['tenantId'],
    ),
    output: obj(
      { sent: arr(obj({ id: REPORT_ID, learnerId: PERSON, recipients: int({ minimum: 0 }) }, ['id', 'learnerId', 'recipients'])) },
      ['sent'],
    ),
    errors: [...errors],
    emits: ['ProgressReportPublished'],
    idempotent: true,
    examples: [{ title: 'Send 3B’s approved reports', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
  // ── normalisation ─────────────────────────────────────────────────────────────────────────────────────────────────
  query({
    name: 'grade.preview_normalisation',
    context: 'C9',
    summary:
      'Preview a normalisation of one assessment (the standing grades of one category of up to 20 classes, of an assignment or dated in a span, one per learner, at least 5 learners): z or T score (a mean and spread), percentile rank, a curve (add points, scale the best to a top, the root curve) or IRT over an exam’s item responses (Rasch’s partial credit model by JML, or 2PL by marginal maximum likelihood) — each grade raw and adjusted, the group’s statistics before and after, IRT’s items and warnings. Nothing is kept. Who may: the school’s grade rules. IRT adjusts only the grades that exam’s own results wrote (irt_exam_scope); Rasch’s JML estimates carry Wright’s (L−1)/L correction for their bias.',
    audiences: [...STAFF],
    input: runInput,
    output: obj(
      {
        method: oneOf([...NORM_METHODS]),
        params: open('the method’s settings'),
        marks: arr(markOut),
        summary,
        alreadyNormalised: arr(str()),
      },
      ['method', 'params', 'marks', 'summary', 'alreadyNormalised'],
    ),
    errors: [...errors],
    risk: HIGH_RISK,
    timeoutMs: 30_000,
    costClass: 'medium',
    examples: [
      {
        title: 'T scores for the mid-term test of both sections',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          scope: { classIds: ['cl_abc123', 'cl_abc124'], category: 'tests', assignmentId: 'as_midterm1' },
          method: 't',
        },
      },
    ],
    nextActions: ['grade.apply_normalisation'],
    runs: 'server',
  }),
  command({
    name: 'grade.apply_normalisation',
    context: 'C9',
    summary:
      'Apply a normalisation you previewed (as a person the school’s grade rules allow): the run is kept with its method, settings and statistics, and each adjusted grade beside its raw one, which never changes. A grade adjusted by a run in force is refused (revert that run first). The gradebook then shows both.',
    audiences: [...STAFF],
    input: runInput,
    output: obj({ run, marks: arr(markOut) }, ['run', 'marks']),
    errors: [...errors],
    emits: ['NormalisationApplied'],
    idempotent: false,
    risk: { aiActHighRisk: true, humanOversight: 'review' },
    timeoutMs: 30_000,
    costClass: 'medium',
    examples: [
      {
        title: 'Apply the Rasch adjustment of the final exam',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          scope: { classIds: ['cl_abc123'], category: 'exams', from: '2027-06-01T00:00:00Z', to: '2027-06-15T00:00:00Z' },
          method: 'irt',
          params: { model: 'rasch', examId: 'ex_final001' },
        },
      },
    ],
    nextActions: ['grade.get_normalisation', 'grade.revert_normalisation'],
    runs: 'server',
  }),
  query({
    name: 'grade.get_normalisation',
    context: 'C9',
    summary: 'A normalisation run with each grade raw and adjusted, or the runs of a class, newest first (the class’s staff).',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, runId: RUN_ID, classId: CLASS_ID }, ['tenantId']),
    output: obj({ run, marks: arr(markOut), runs: arr(run) }, []),
    errors: ['state.not_found'],
    examples: [{ title: 'The history of 3B’s runs', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'grade.revert_normalisation',
    context: 'C9',
    summary:
      'Undo a normalisation run in force, with a reason (as a person the school’s grade rules allow): every grade it adjusted is read raw again; the run stays in the history as reverted.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, runId: RUN_ID, reason: str({ minLength: 1, maxLength: GL.maxNote, pattern: '\\S' }) }, [
      'tenantId',
      'runId',
      'reason',
    ]),
    output: obj({ run }, ['run']),
    errors: [...errors],
    emits: ['NormalisationReverted'],
    idempotent: false,
    examples: [{ title: 'Undo it', audience: 'teacher', input: { tenantId: 'tn_abc123', runId: 'nr_abc12345', reason: 'Wrong group' } }],
    runs: 'server',
  }),
  // ── the portfolio ─────────────────────────────────────────────────────────────────────────────────────────────────
  query({
    name: 'report.get_portfolio',
    context: 'C19',
    summary:
      'A learner’s portfolio (yours without learnerId): as a timeline, newest first, narrowed by kind (work, exam, project, evidence), class, goal, span or starred; or grouped by goal, with the gradebook’s progress on each where you may read it. The learner reads every piece of theirs; the staff who may see the learner those shown to the school or the family; a guardian those shown to the family. With the staff’s comments.',
    audiences: [...FAMILY],
    input: obj(
      {
        tenantId: TENANT_ID,
        learnerId: PERSON,
        view: oneOf(['timeline', 'goals']),
        kind: oneOf([...PIECE_KINDS]),
        classId: CLASS_ID,
        outcome: OUTCOME,
        from: WHEN,
        to: WHEN,
        starred: bool(),
      },
      ['tenantId'],
    ),
    output: obj(
      {
        learnerId: PERSON,
        view: oneOf(['timeline', 'goals']),
        pieces: arr(piece),
        kinds: arr(oneOf([...PIECE_KINDS])),
        goals: arr(
          obj(
            {
              outcome: { type: ['string', 'null'], pattern: '^[A-Za-z0-9_.:-]{1,80}$' },
              progress: obj({ mean: int(), mastered: bool(), entries: int() }, ['mean', 'mastered', 'entries']),
              pieces: arr(piece),
            },
            ['outcome', 'pieces'],
          ),
        ),
      },
      ['learnerId', 'view'],
    ),
    errors: ['state.not_found'],
    examples: [
      { title: 'My projects', audience: 'learner', input: { tenantId: 'tn_abc123', kind: 'project' } },
      { title: 'By goal', audience: 'teacher', input: { tenantId: 'tn_abc123', learnerId: 'p_learner1', view: 'goals' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'report.add_portfolio_piece',
    context: 'C19',
    summary:
      'Add a piece to your portfolio (a learner): work of an assignment you were set (refId), an exam you sat (refId), or a project or evidence of your own (in a class you are in, or none) — a title, your note, an https link, the goals it shows, a date, and who reads it: you only (the default), the school too, or the family too.',
    audiences: ['learner'],
    input: obj({ tenantId: TENANT_ID, kind: oneOf([...PIECE_KINDS]), ...pieceFields }, ['tenantId', 'kind', 'title']),
    output: piece,
    errors: [...errors],
    emits: ['PortfolioPieceAdded'],
    idempotent: false,
    examples: [
      {
        title: 'My bridge model',
        audience: 'learner',
        input: {
          tenantId: 'tn_abc123',
          kind: 'project',
          title: 'Bridge model',
          url: 'https://example.org/bridge',
          outcomes: ['design'],
          visibility: 'school',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'report.update_portfolio_piece',
    context: 'C19',
    summary:
      'Change a piece of your portfolio — its words, link, goals, date, who reads it, the star — or remove it with its comments (remove).',
    audiences: ['learner'],
    input: obj(
      {
        tenantId: TENANT_ID,
        pieceId: PIECE_ID,
        revision: int({ minimum: 1 }),
        kind: oneOf([...PIECE_KINDS]),
        remove: bool(),
        ...pieceFields,
      },
      ['tenantId', 'pieceId', 'revision'],
    ),
    output: obj({ pieceId: PIECE_ID, removed: bool() }, [], { additionalProperties: true }),
    errors: [...errors, 'state.stale_revision'],
    emits: ['PortfolioPieceChanged'],
    idempotent: true,
    expectedRevision: true,
    examples: [
      {
        title: 'Show it to my family',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', pieceId: 'pf_abc12345', revision: 1, visibility: 'family' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'report.comment_portfolio_piece',
    context: 'C19',
    summary:
      'Comment on a piece of a learner’s portfolio shown to the school (a person who may see the learner: a teacher of a class they are in, a role allowing it, a manager). Comments are never changed; the learner reads them.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, pieceId: PIECE_ID, body: str({ minLength: 1, maxLength: GL.maxCommentBody, pattern: '\\S' }) }, [
      'tenantId',
      'pieceId',
      'body',
    ]),
    output: obj({ id: str(), pieceId: PIECE_ID, authorId: PERSON, body: str(), createdAt: WHEN }, [
      'id',
      'pieceId',
      'authorId',
      'body',
      'createdAt',
    ]),
    errors: [...errors],
    emits: ['PortfolioCommented'],
    idempotent: false,
    examples: [
      {
        title: 'Well argued',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', pieceId: 'pf_abc12345', body: 'Well argued; cite your sources next time.' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'report.export_portfolio',
    context: 'C19',
    summary: 'Take a portfolio as data (the learner theirs; a guardian what is shown to the family): every piece with its comments.',
    audiences: ['learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, learnerId: PERSON }, ['tenantId']),
    output: obj({ learnerId: PERSON, exportedAt: WHEN, format: oneOf(['noema.portfolio.v1']), pieces: arr(piece) }, [
      'learnerId',
      'exportedAt',
      'format',
      'pieces',
    ]),
    errors: ['state.not_found'],
    emits: ['PortfolioExportRequested'],
    idempotent: true,
    examples: [{ title: 'My portfolio to keep', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
];
