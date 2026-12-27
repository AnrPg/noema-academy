/**
 * A school's reports, its staff's workload, the anonymous course evaluation and the exports (plan S1-REP, docs/adr/095),
 * on the server (noema-api). Each behind its tenant's switch (school_reports, course_evaluation, report_exports;
 * docs/adr/016): off, refused with the reason switched_off, and the data stays.
 *
 * Any number about learners stands on at least five of them (smaller cells suppressed, small bins merged); the staff's
 * workload is a fact sheet, never a ranking and never beside their learners' results; an evaluation's answers name no
 * one, are shown once it is closed with at least five answers, and its free text reaches the teacher only once a person
 * approved it (never an agent); every export is audited and keeps a receipt, never its content.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { JsonSchema, OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { PERIOD_ID_PATTERN, UNIT_ID_PATTERN } from '../../school.ts';
import { ROSTER_SOURCE_ID_PATTERN } from '../../roster.ts';
import { HIDDEN_REASONS } from '../../programme.ts';
import {
  CELL_UNITS,
  EVAL_COMMENT_ID_PATTERN,
  EVALUATION_ID_PATTERN,
  EXPORT_ID_PATTERN,
  EXPORT_KINDS,
  FORM_ID_PATTERN,
  FORM_STATUSES,
  LEARNER_REPORT_KINDS,
  QUESTION_ID_PATTERN,
  QUESTION_KINDS,
  REPORT_KINDS,
  ROW_LEVELS,
  SCHOOL_REPORT_LIMITS as L,
  SNAPSHOT_ID_PATTERN,
} from '../../school-reports.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const TERM_ID = str({ pattern: PERIOD_ID_PATTERN });
const FORM_ID = str({ pattern: FORM_ID_PATTERN });
const EVALUATION_ID = str({ pattern: EVALUATION_ID_PATTERN });
const COMMENT_ID = str({ pattern: EVAL_COMMENT_ID_PATTERN });
const EXPORT_ID = str({ pattern: EXPORT_ID_PATTERN });
const QUESTION_ID = str({ pattern: QUESTION_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const DAY = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const REVISION = int({ minimum: 0 });
const MANAGERS = ['admin'] as const;
const errors = ['state.not_found', 'input.constraint'] as const;

const nullable = (s: JsonSchema): JsonSchema => ({ ...s, type: [s['type'] as string, 'null'] });
const bin = obj({ from: int({ minimum: 0 }), to: int({ minimum: 0 }), count: int({ minimum: 0 }) }, ['from', 'to', 'count']);
const reportTable = obj(
  {
    kind: oneOf(REPORT_KINDS),
    unitId: nullable(UNIT_ID),
    termId: TERM_ID,
    from: DAY,
    to: DAY,
    minGroup: int({ minimum: 1 }),
    over: {
      ...nullable(UNIT_ID),
      description: 'the top of the tree the suppression was worked out over (null: the whole school), the same for every scope under it',
    },
    columns: arr(obj({ key: str({ maxLength: 40 }), unit: oneOf(CELL_UNITS), learners: bool() }, ['key', 'unit', 'learners'])),
    rows: arr(
      obj(
        {
          level: oneOf(ROW_LEVELS),
          id: nullable(PERSON),
          parentId: nullable(PERSON),
          label: str({ maxLength: 200 }),
          learners: int({ minimum: 0 }),
          // a cell: an integer, a day (YYYY-MM-DD) or null (suppressed: fewer than five learners, or none to count)
          cells: { type: 'object', additionalProperties: { description: 'an integer, a day (YYYY-MM-DD) or null' } },
          suppressed: arr(str({ maxLength: 40 })),
          hidden: oneOf([...HIDDEN_REASONS]),
          distribution: arr(bin),
        },
        ['level', 'id', 'parentId', 'label', 'learners', 'cells', 'suppressed'],
      ),
    ),
  },
  ['kind', 'unitId', 'termId', 'from', 'to', 'minGroup', 'columns', 'rows'],
);
const snapshot = nullable(
  obj({ id: str({ pattern: SNAPSHOT_ID_PATTERN }), refreshedBy: PERSON, refreshedAt: WHEN }, ['id', 'refreshedBy', 'refreshedAt']),
);
const reportOut = obj({ report: reportTable, snapshot, at: WHEN }, ['report', 'snapshot']);

const question = obj(
  {
    id: QUESTION_ID,
    kind: oneOf(QUESTION_KINDS),
    prompt: str({ minLength: 1, maxLength: L.maxPrompt }),
    options: arr(str({ minLength: 1, maxLength: L.maxOption }), { maxItems: L.maxOptions }),
    multiple: bool(),
    required: bool(),
  },
  ['id', 'kind', 'prompt', 'options', 'multiple', 'required'],
);
const form = obj(
  {
    id: FORM_ID,
    unitId: nullable(UNIT_ID),
    title: str({ maxLength: L.maxTitle }),
    questions: arr(question),
    status: oneOf(FORM_STATUSES),
    updatedAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'unitId', 'title', 'questions', 'status', 'updatedAt', 'revision'],
);
const evaluation = obj(
  {
    id: EVALUATION_ID,
    formId: FORM_ID,
    title: str({ maxLength: L.maxTitle }),
    classId: CLASS_ID,
    opensAt: WHEN,
    closesAt: WHEN,
    state: oneOf(['scheduled', 'open', 'closed']),
    answered: int({ minimum: 0 }),
    teacherIds: arr(PERSON),
    done: bool(),
    questions: arr(question),
  },
  ['id', 'formId', 'title', 'classId', 'opensAt', 'closesAt', 'state'],
);
const result = obj(
  {
    questionId: QUESTION_ID,
    kind: oneOf(QUESTION_KINDS),
    answered: int({ minimum: 0 }),
    suppressed: bool(),
    counts: arr(int({ minimum: 0 })),
    mean: int({ minimum: 100, maximum: 500 }),
    texts: arr(str({ maxLength: L.maxText })),
  },
  ['questionId', 'kind', 'answered', 'suppressed'],
);
/** an export's receipt (S1-LRS's integ.export_xapi gives it too) */
export const EXPORT_RECEIPT = obj(
  {
    id: EXPORT_ID,
    kind: oneOf(EXPORT_KINDS),
    params: { type: 'object', additionalProperties: { type: 'string' } },
    snapshotId: nullable(str({ pattern: SNAPSHOT_ID_PATTERN })),
    rows: int({ minimum: 0 }),
    sha256: str({ pattern: '^[0-9a-f]{64}$' }),
    requestedBy: PERSON,
    requestedAt: WHEN,
  },
  ['id', 'kind', 'params', 'snapshotId', 'rows', 'sha256', 'requestedBy', 'requestedAt'],
);
const sheet = { type: 'object', description: 'noema.sheet.v1: typed columns and rows per sheet, ready for an XLSX file' };
const files = arr(
  obj({ name: str({ maxLength: 60 }), content: str(), mediaType: oneOf(['text/csv', 'application/json']) }, ['name', 'content']),
);
const receipt = EXPORT_RECEIPT;
const exportOut = obj({ receipt, same: bool(), content: str(), sheet, files, mediaType: oneOf(['text/csv', 'application/json']) }, [
  'receipt',
]);
const scopeInput = { tenantId: TENANT_ID, unitId: UNIT_ID, termId: TERM_ID };

export const SCHOOL_REPORT_OPERATIONS: readonly OperationDescriptor[] = [
  /* ── reports ── */
  query({
    name: 'report.get_institution_report',
    context: 'C19',
    summary:
      'A tab of the school’s reports — attendance, results (final grades and their distribution), homework load or exam calendar coverage — for a unit’s subtree (absent: the whole school, a manager’s) and a term: a row for the top, each unit and each class, in the tree’s order. A number about fewer than five learners is suppressed (null, named in suppressed; a second one beside a lone one), small bins of a distribution merged. Complements are suppressed at every level of the tree, so no hidden cell can be worked out by differencing; in results and attendance a row of one teacher’s classes alone (a class, as a rule) shows no learners’ numbers, so no teacher is compared by their learners’ results (hidden: few_learners, one_teacher, differencing). The kept snapshot when there is one (fresh: work it out again, keeping nothing). A manager, or a role allowing learner.view in the unit or above.',
    audiences: [...MANAGERS],
    input: obj({ ...scopeInput, kind: oneOf(LEARNER_REPORT_KINDS), fresh: bool() }, ['tenantId', 'kind', 'termId']),
    output: reportOut,
    errors: [...errors],
    examples: [
      { title: 'Attendance this term', audience: 'admin', input: { tenantId: 'tn_abc123', kind: 'attendance', termId: 'cp_term0001' } },
      {
        title: 'Results of year 7',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', kind: 'results', unitId: 'ou_year0007', termId: 'cp_term0001' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'report.get_teacher_workload',
    context: 'C19',
    summary:
      'The staff’s workload as a fact sheet for a unit’s subtree (absent: the whole school) and a term: per person, the classes they teach there, minutes taught and still to teach (the timetable’s meetings), exam responses waiting for their mark, office hours a week and their bookings — listed by person, never ranked, never beside their learners’ results. A manager, or a role allowing unit.manage in the unit or above; a member of the staff reads their own row (personId: themselves).',
    audiences: ['admin', 'teacher'],
    input: obj({ ...scopeInput, personId: PERSON, fresh: bool() }, ['tenantId', 'termId']),
    output: reportOut,
    errors: [...errors],
    examples: [
      { title: 'The staff this term', audience: 'admin', input: { tenantId: 'tn_abc123', termId: 'cp_term0001' } },
      { title: 'My own sheet', audience: 'teacher', input: { tenantId: 'tn_abc123', termId: 'cp_term0001', personId: 'u_me' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'report.refresh',
    context: 'C19',
    summary:
      'Work a report out again and keep it (the read model), replacing the last of its kind, unit and term; the tabs and the exports then read it, so an export can be made again the same. Who may read the report.',
    audiences: [...MANAGERS],
    input: obj({ ...scopeInput, kind: oneOf(REPORT_KINDS) }, ['tenantId', 'kind', 'termId']),
    output: obj({ report: reportTable, snapshot }, ['report', 'snapshot']),
    errors: [...errors],
    emits: ['ReportRefreshed'],
    idempotent: true,
    examples: [
      { title: 'Refresh attendance', audience: 'admin', input: { tenantId: 'tn_abc123', kind: 'attendance', termId: 'cp_term0001' } },
    ],
    runs: 'server',
  }),

  /* ── the anonymous course evaluation ── */
  command({
    name: 'report.save_evaluation_form',
    context: 'C19',
    summary:
      'Write a questionnaire of the school (a manager) or of a unit (also whoever may manage it): Likert (1–5), choice (2–10 options, one or several) and free-text questions, 1 to 30. Without formId a new one (revision 0); with it, a change at its revision, or retire it. An evaluation already opened keeps the questions it opened with.',
    audiences: [...MANAGERS],
    input: obj(
      {
        tenantId: TENANT_ID,
        formId: FORM_ID,
        unitId: UNIT_ID,
        title: str({ minLength: 1, maxLength: L.maxTitle }),
        questions: arr(question, { minItems: 1, maxItems: L.maxQuestions }),
        status: oneOf(FORM_STATUSES),
        revision: REVISION,
      },
      ['tenantId', 'title', 'questions', 'revision'],
    ),
    output: form,
    errors: [...errors, 'state.stale_revision'],
    emits: ['EvaluationFormSaved'],
    expectedRevision: true,
    examples: [
      {
        title: 'End of term',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          title: 'End of term',
          questions: [
            { id: 'q1', kind: 'likert', prompt: 'The lessons were clear', options: [], multiple: false, required: true },
            { id: 'q2', kind: 'text', prompt: 'What would you change?', options: [], multiple: false, required: false },
          ],
          revision: 0,
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'report.list_evaluation_forms',
    context: 'C19',
    summary: 'The school’s questionnaires, for its staff.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ forms: arr(form) }, ['forms']),
    errors: ['state.not_found'],
    examples: [{ title: 'Our questionnaires', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'report.open_evaluation',
    context: 'C19',
    summary:
      'Open a questionnaire for a class for a window (from opensAt, default now, to closesAt; at most 60 days): its learners answer it anonymously; the class’s teachers then are whose course it evaluates. A manager, or whoever may manage the class’s unit.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, formId: FORM_ID, classId: CLASS_ID, opensAt: WHEN, closesAt: WHEN }, [
      'tenantId',
      'formId',
      'classId',
      'closesAt',
    ]),
    output: evaluation,
    errors: [...errors],
    emits: ['EvaluationOpened'],
    idempotent: false,
    examples: [
      {
        title: 'Open for two weeks',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', formId: 'evf_abc12345', classId: 'cl_abc123', closesAt: '2027-02-15T18:00:00Z' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'report.close_evaluation',
    context: 'C19',
    summary: 'Close an evaluation before its window ends; its results are shown from then on, if at least five learners answered.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, evaluationId: EVALUATION_ID }, ['tenantId', 'evaluationId']),
    output: evaluation,
    errors: [...errors, 'state.stale_revision'],
    emits: ['EvaluationClosed'],
    idempotent: false,
    examples: [{ title: 'Close it now', audience: 'admin', input: { tenantId: 'tn_abc123', evaluationId: 'ev_abc12345' } }],
    runs: 'server',
  }),
  query({
    name: 'report.list_evaluations',
    context: 'C19',
    summary:
      'Evaluations: for a learner, those of their classes that opened, with whether they answered (done); for the staff, those of the classes they teach, oversee or run, with how many answered — never who.',
    audiences: ['learner', 'teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId']),
    output: obj({ toAnswer: arr(evaluation), staff: arr(evaluation), at: WHEN }, ['toAnswer', 'staff', 'at']),
    errors: ['state.not_found'],
    examples: [{ title: 'What I can answer', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'report.get_evaluation',
    context: 'C19',
    summary: 'An evaluation with its questions (the learner’s form to answer).',
    audiences: ['learner', 'teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, evaluationId: EVALUATION_ID }, ['tenantId', 'evaluationId']),
    output: evaluation,
    errors: ['state.not_found'],
    examples: [{ title: 'The form', audience: 'learner', input: { tenantId: 'tn_abc123', evaluationId: 'ev_abc12345' } }],
    runs: 'server',
  }),
  command({
    name: 'report.submit_evaluation',
    context: 'C19',
    summary:
      'Answer an open evaluation of one’s class, once, anonymously: the answer keeps no name, time or link to who answered (a separate ledger keeps only that one answered); free text goes to a person to review before the teacher reads it. A Likert answer is 1–5, a choice the index of an option (several: a list), free text up to 2000 characters. A learner themselves, never an agent.',
    audiences: ['learner'],
    input: obj(
      {
        tenantId: TENANT_ID,
        evaluationId: EVALUATION_ID,
        // a Likert point or an option's index, several indexes, or a text (the questions decide which: unknown ids are refused)
        answers: {
          type: 'object',
          additionalProperties: { description: 'a Likert point (1–5), an option’s index (0–9), a list of indexes or a text' },
        },
      },
      ['tenantId', 'evaluationId', 'answers'],
    ),
    output: obj({ evaluationId: EVALUATION_ID, done: bool() }, ['evaluationId', 'done']),
    errors: [...errors],
    emits: ['EvaluationSubmitted'],
    idempotent: false,
    examples: [
      {
        title: 'My answers',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', evaluationId: 'ev_abc12345', answers: { q1: 4, q2: 'More worked examples, please.' } },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'report.get_evaluation_results',
    context: 'C19',
    summary:
      'Results of an evaluation (evaluationId) for its course’s teachers, a manager or whoever may manage its unit: shown once it is closed and at least five learners answered (else shown: false with the reason), per question the spread and the Likert mean; a question fewer than five answered shows no numbers; free text only as approved by a person, and never to an agent. Or the pooled results of a questionnaire (formId) over a unit’s subtree (absent: the whole school), for whoever runs evaluations there: only evaluations shown on their own count; no free text; never course beside course.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, evaluationId: EVALUATION_ID, formId: FORM_ID, unitId: UNIT_ID }, ['tenantId']),
    output: obj(
      {
        evaluationId: EVALUATION_ID,
        formId: FORM_ID,
        unitId: nullable(UNIT_ID),
        title: str({ maxLength: L.maxTitle }),
        classId: CLASS_ID,
        evaluations: int({ minimum: 0 }),
        answered: int({ minimum: 0 }),
        minGroup: int({ minimum: 1 }),
        shown: bool(),
        reason: oneOf(['not_closed', 'too_few_answers']),
        questions: arr(question),
        results: arr(result),
        textsWithheld: bool(),
      },
      ['answered', 'shown'],
    ),
    errors: [...errors],
    examples: [
      { title: 'My course’s results', audience: 'teacher', input: { tenantId: 'tn_abc123', evaluationId: 'ev_abc12345' } },
      { title: 'The school in all', audience: 'admin', input: { tenantId: 'tn_abc123', formId: 'evf_abc12345' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'report.list_evaluation_comments',
    context: 'C19',
    summary:
      'Free text waiting for review, for a manager or whoever may manage the class’s unit — never a teacher of that course. A person reads them (never an agent).',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, evaluationId: EVALUATION_ID }, ['tenantId']),
    output: obj(
      {
        comments: arr(
          obj(
            {
              id: COMMENT_ID,
              evaluationId: EVALUATION_ID,
              classId: CLASS_ID,
              questionId: QUESTION_ID,
              body: str({ maxLength: L.maxText }),
            },
            ['id', 'evaluationId', 'classId', 'questionId', 'body'],
          ),
        ),
      },
      ['comments'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'To review', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'report.moderate_evaluation_comment',
    context: 'C19',
    summary:
      'Approve a free-text answer (the course’s teachers then read it with the results) or reject it (nobody else reads it). Once; a person, never a teacher of that course.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, commentId: COMMENT_ID, decision: oneOf(['approve', 'reject']) }, [
      'tenantId',
      'commentId',
      'decision',
    ]),
    output: obj({ id: COMMENT_ID, status: oneOf(['approved', 'rejected']) }, ['id', 'status']),
    errors: [...errors],
    emits: ['EvaluationCommentModerated'],
    idempotent: false,
    examples: [{ title: 'Approve', audience: 'admin', input: { tenantId: 'tn_abc123', commentId: 'evc_abc12345', decision: 'approve' } }],
    runs: 'server',
  }),

  /* ── exports ── */
  command({
    name: 'integ.export_report',
    context: 'C20',
    summary:
      'Export a tab of the school’s reports (its kept snapshot when there is one) as CSV, or as rows ready for a spreadsheet (format sheet: noema.sheet.v1, turned into XLSX by a screen): numbers past the minimum group only, no learner named. Audited; a receipt keeps what was asked, its rows and a sha-256 of the content, never the content. Who may read the report.',
    audiences: [...MANAGERS],
    input: obj({ ...scopeInput, report: oneOf(REPORT_KINDS), format: oneOf(['csv', 'sheet']) }, ['tenantId', 'report', 'termId', 'format']),
    output: exportOut,
    errors: [...errors],
    emits: ['ReportExportRequested'],
    idempotent: false,
    examples: [
      {
        title: 'Attendance as CSV',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', report: 'attendance', termId: 'cp_term0001', format: 'csv' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'integ.export_oneroster_results',
    context: 'C20',
    summary:
      'Export a class’s standing grades as OneRoster 1.2 CSV (categories.csv, lineItems.csv, results.csv): sourcedIds (the roster source’s, when sourceId names one that brought the class and its learners), scores in percent and dates — no name, e-mail or comment. Audited, with a receipt. A manager.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, sourceId: str({ pattern: ROSTER_SOURCE_ID_PATTERN }) }, ['tenantId', 'classId']),
    output: exportOut,
    errors: [...errors],
    emits: ['OneRosterExportRequested'],
    idempotent: false,
    examples: [{ title: 'Results to the SIS', audience: 'admin', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'integ.list_exports',
    context: 'C20',
    summary: 'The receipts of exports: one’s own; a manager’s, everyone’s. Newest first.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, limit: int({ minimum: 1, maximum: 200 }) }, ['tenantId']),
    output: obj({ exports: arr(receipt) }, ['exports']),
    errors: ['state.not_found'],
    examples: [{ title: 'Our exports', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'integ.get_export',
    context: 'C20',
    summary:
      'An export by its receipt, worked out again from what it was made of (same: whether it came out identical to the hash on the receipt). Audited, as the export was. Who made it, or a manager — and only while they may still read its source.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, exportId: EXPORT_ID }, ['tenantId', 'exportId']),
    output: exportOut,
    errors: [...errors],
    examples: [{ title: 'Again', audience: 'admin', input: { tenantId: 'tn_abc123', exportId: 'xp_abc12345' } }],
    runs: 'server',
  }),
];
