/**
 * The diagnosis after an exam's score is final (plan LX-EXAM, docs/adr/090), on the server (noema-api), contexts C8 and
 * C15: the diagnosis map of an exam (assess.set_diagnosis_map: the misconceptions its distractors show, the outcomes its
 * rubric's criteria show), each learner's diagnosis from their final results (assess.diagnose), a person's approval that
 * lets the learner and their guardians see it (assess.approve_diagnosis), and the report (assess.get_diagnosis: one learner
 * in two columns, the class, one outcome across the class). Nothing runs before the scores are final (rule not_final) and
 * nothing changes a mark. The tenant's switches `exams` and `exam_diagnosis` (docs/adr/016) govern them: off, they are
 * refused with the reason switched_off and the data stays. Only people change any of it (an agent's call is refused, reason
 * person_acts).
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { RUBRIC_KEY_PATTERN } from '../../feedback.ts';
import { OUTCOME_ID_PATTERN } from '../../planning.ts';
import { EXAM_ID_PATTERN, EXAM_ITEM_ID_PATTERN, EXAM_LIMITS } from '../../exams.ts';
import { LIBRARY_ITEM_ID_PATTERN } from '../../school-library.ts';
import {
  DIAGNOSIS_LIMITS as L,
  DIAGNOSIS_STATES,
  DIAGNOSIS_STATUSES,
  DIAGNOSIS_VIEWS,
  MISCONCEPTION_PATTERN,
  NEXT_STEP_KINDS,
  SUGGESTION_KINDS,
  SUPPORT_LEVELS,
} from '../../exam-diagnosis.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const EXAM_ID = str({ pattern: EXAM_ID_PATTERN });
const ITEM_ID = str({ pattern: EXAM_ITEM_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const OUTCOME_ID = str({ pattern: OUTCOME_ID_PATTERN });
const KEY = str({ pattern: RUBRIC_KEY_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const MISCONCEPTION = str({ pattern: MISCONCEPTION_PATTERN });
const SUBTYPE = str({ pattern: '^[a-z][a-z0-9_]{0,63}$' });
const STAFF = ['admin', 'teacher'] as const;
const READERS = ['admin', 'teacher', 'learner', 'guardian', 'agent'] as const;
const errors = ['state.not_found', 'input.constraint'] as const;
const changes = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

const distractor = obj(
  {
    itemId: ITEM_ID,
    version: int({ minimum: 1 }),
    option: int({ minimum: 0, maximum: EXAM_LIMITS.maxOptions - 1 }),
    misconception: MISCONCEPTION,
    subtype: SUBTYPE,
  },
  ['itemId', 'version', 'option', 'misconception'],
);
const criterionLink = obj({ criterion: KEY, outcomes: arr(OUTCOME_ID, { minItems: 1, maxItems: 10 }) }, ['criterion', 'outcomes']);
const result = obj({ points: num({ minimum: 0 }), max: num({ minimum: 0 }), pieces: int({ minimum: 0 }) }, ['points', 'max', 'pieces']);
const misconception = obj(
  {
    misconception: MISCONCEPTION,
    subtype: SUBTYPE,
    support: oneOf([...SUPPORT_LEVELS]),
    families: int({ minimum: 1 }),
    positions: arr(int({ minimum: 1 })),
  },
  ['misconception', 'support', 'families'],
);
const outcome = obj(
  {
    outcomeId: OUTCOME_ID,
    state: oneOf([...DIAGNOSIS_STATES]),
    independent: result,
    supported: result,
    misconceptions: arr(misconception),
    nextStep: oneOf([...NEXT_STEP_KINDS]),
  },
  ['outcomeId', 'state', 'misconceptions'],
);
const criterion = obj(
  {
    criterion: KEY,
    title: str(),
    level: KEY,
    levelLabel: str(),
    points: num(),
    maxPoints: num(),
    outcomes: arr(OUTCOME_ID),
    supported: bool(),
    strength: bool(),
    nextStep: bool(),
  },
  ['criterion'],
);
const cell = obj({ outcome, criterion }, []);
const report = obj(
  {
    examId: EXAM_ID,
    learnerId: PERSON,
    classId: CLASS_ID,
    status: oneOf([...DIAGNOSIS_STATUSES]),
    round: int({ minimum: 1 }),
    finalisedAt: WHEN,
    comparable: bool(),
    strengths: arr(cell),
    nextSteps: arr(cell),
    outcomes: arr(outcome),
    note: str(),
    approvedAt: WHEN,
    approvedBy: PERSON,
    computedAt: WHEN,
    stale: bool(),
    revision: int({ minimum: 1 }),
  },
  ['examId', 'learnerId', 'status', 'round', 'finalisedAt', 'comparable', 'strengths', 'nextSteps', 'outcomes', 'revision'],
);
const outcomeWords = obj({ id: OUTCOME_ID, code: str(), text: str(), subject: str() }, ['id', 'text']);
const suggestion = obj(
  {
    kind: oneOf([...SUGGESTION_KINDS]),
    outcomeId: OUTCOME_ID,
    subject: str(),
    item: str(),
    libraryItemId: str({ pattern: LIBRARY_ITEM_ID_PATTERN }),
    title: str(),
  },
  ['kind', 'outcomeId'],
);
const counts = (keys: readonly string[]) => obj(Object.fromEntries(keys.map(k => [k, int({ minimum: 0 })])), []);
const summary = obj(
  {
    outcomeId: OUTCOME_ID,
    states: counts(DIAGNOSIS_STATES),
    nextSteps: counts(NEXT_STEP_KINDS),
    misconceptions: arr(
      obj({ misconception: MISCONCEPTION, learners: arr(PERSON), supported: arr(PERSON) }, ['misconception', 'learners', 'supported']),
    ),
  },
  ['outcomeId', 'states', 'nextSteps', 'misconceptions'],
);
const logEvent = obj(
  {
    type: oneOf(['tutor.exercise_graded']),
    id: str(),
    subject: str(),
    item: str(),
    hlc: str(),
    data: obj({ ok: bool(), score: num({ minimum: 0, maximum: 1 }) }, ['ok', 'score']),
  },
  ['type', 'id', 'subject', 'item', 'hlc', 'data'],
);

export const EXAM_DIAGNOSIS_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'assess.set_diagnosis_map',
    context: 'C8',
    summary:
      'Set what reads an exam’s results as a diagnosis: the wrong options of its choice items tagged with the misconception choosing them shows (the same code on two items: the same wrong model; optionally a learner’s error subtype of the ontology), and its rubric’s criteria linked to the learning outcomes they show. Given parts replace the map’s; any time, before or after the exam. The exam’s staff.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        distractors: arr(distractor, { maxItems: L.maxDistractors }),
        criteria: arr(criterionLink, { maxItems: L.maxCriterionLinks }),
        revision: int({ minimum: 0 }),
      },
      ['tenantId', 'examId'],
    ),
    output: obj({ examId: EXAM_ID, distractors: arr(distractor), criteria: arr(criterionLink), revision: int({ minimum: 1 }) }, [
      'examId',
      'distractors',
      'criteria',
      'revision',
    ]),
    errors: [...changes],
    emits: ['DiagnosisMapSet'],
    expectedRevision: true,
    examples: [
      {
        title: 'Two distractors that add the denominators',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          examId: 'ex_abc123',
          distractors: [
            { itemId: 'xi_frac001', version: 1, option: 2, misconception: 'adds-denominators', subtype: 'surface_feature_anchoring' },
            { itemId: 'xi_frac002', version: 1, option: 0, misconception: 'adds-denominators' },
          ],
        },
      },
    ],
    nextActions: ['assess.diagnose'],
    runs: 'server',
  }),
  command({
    name: 'assess.diagnose',
    context: 'C8',
    summary:
      'Work out each learner’s diagnosis from their final results, once the exam’s scores are final (refused before: rule not_final): per learning outcome the independent and the supported performance apart, its state, the misconceptions the distractors chosen point to and the next step; the rubric’s criteria at their top and low levels. Rules, not an AI model; it never changes a mark. A draft only the staff read until a person approves it; run again after a regrade, a changed diagnosis is a draft again. The exam’s staff.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, learnerIds: arr(PERSON, { minItems: 1, maxItems: L.maxApprove }) }, [
      'tenantId',
      'examId',
    ]),
    output: obj(
      {
        examId: EXAM_ID,
        round: int({ minimum: 1 }),
        finalisedAt: WHEN,
        diagnosed: int({ minimum: 0 }),
        unchanged: int({ minimum: 0 }),
        withdrawn: int({ minimum: 0 }),
        learners: arr(obj({ learnerId: PERSON, status: oneOf([...DIAGNOSIS_STATUSES]) }, ['learnerId', 'status'])),
      },
      ['examId', 'round', 'finalisedAt', 'diagnosed', 'unchanged', 'withdrawn', 'learners'],
    ),
    errors: [...changes],
    emits: ['ExamDiagnosed'],
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    examples: [{ title: 'Diagnose the whole class', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } }],
    nextActions: ['assess.get_diagnosis', 'assess.approve_diagnosis'],
    runs: 'server',
  }),
  command({
    name: 'assess.approve_diagnosis',
    context: 'C8',
    summary:
      'Approve learners’ diagnoses, each with a note for them if wanted: only then do the learner and their guardians see the report (without the staff’s suggestions), and the learner’s learning log takes its graded evidence where their share contract allows. Refused for a diagnosis made before the scores were finalised again. A person of the exam’s staff, never an agent.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        learners: arr(obj({ learnerId: PERSON, note: str({ maxLength: L.maxNote }) }, ['learnerId']), {
          minItems: 1,
          maxItems: L.maxApprove,
        }),
      },
      ['tenantId', 'examId', 'learners'],
    ),
    output: obj({ examId: EXAM_ID, round: int({ minimum: 1 }), approved: arr(PERSON) }, ['examId', 'round', 'approved']),
    errors: [...changes],
    emits: ['ExamDiagnosisApproved'],
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [
      {
        title: 'Maria’s report, with a word',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', examId: 'ex_abc123', learners: [{ learnerId: 'p_maria', note: 'Well done on ratios.' }] },
      },
    ],
    nextActions: ['assess.get_diagnosis'],
    runs: 'server',
  }),
  query({
    name: 'assess.get_diagnosis',
    context: 'C8',
    summary:
      'The diagnosis after the score is final. view learner (A): one learner’s report in two columns, strengths and next steps, independent and supported performance apart; view class (B): each outcome’s states and misconceptions across the class and each learner’s states; view outcome (C): one outcome across the class with who needs which next step. The staff get suggestions of next work (items mapped to the outcome, lesson plans of the library) and drafts; a learner and their guardians read only their own approved report (view learner), and the learner’s own read carries the events their learning log takes.',
    audiences: [...READERS],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        view: oneOf([...DIAGNOSIS_VIEWS]),
        learnerId: PERSON,
        outcomeId: OUTCOME_ID,
      },
      ['tenantId', 'examId'],
    ),
    output: obj(
      {
        view: oneOf([...DIAGNOSIS_VIEWS]),
        examId: EXAM_ID,
        round: int({ minimum: 1 }),
        finalisedAt: WHEN,
        report,
        outcome: outcomeWords,
        outcomes: arr(outcomeWords),
        summary,
        summaries: arr(summary),
        learners: arr({
          type: 'object',
          description: 'a learner’s row: their states per outcome (class), or the outcome’s diagnosis (outcome)',
        }),
        suggestions: arr(suggestion),
        logEvents: arr(logEvent),
      },
      ['view'],
    ),
    errors: [...errors],
    examples: [
      { title: 'The class at a glance', audience: 'teacher', input: { tenantId: 'tn_abc123', examId: 'ex_abc123', view: 'class' } },
      { title: 'My report', audience: 'learner', input: { tenantId: 'tn_abc123', examId: 'ex_abc123' } },
    ],
    runs: 'server',
    mcp: true,
  }),
];
