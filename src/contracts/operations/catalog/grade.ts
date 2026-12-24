/**
 * The gradebook (plan G1-BOOK, docs/adr/045), context C8, on the server (noema-api): a class's categories, scale and
 * mastery threshold, a tenant's own scales, grade entries and corrections, locking a period, the gradebook worked out
 * from the entries, converting between scales, and the progress on learning outcomes. Recording is not served to
 * agents.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { ASSIGNMENT_ID_PATTERN } from '../../assignments.ts';
import {
  CATEGORY_KEY_PATTERN,
  ENTRY_ID_PATTERN,
  FULL,
  MAX_BANDS,
  MAX_CATEGORIES,
  MAX_MASTERY,
  MAX_NAME,
  MAX_OUTCOMES,
  MAX_RAW,
  MAX_REASON,
  MIN_MASTERY,
  OUTCOME_KEY_PATTERN,
  SCALE_ID_PATTERN,
} from '../../gradebook.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const SCALE = str({ pattern: SCALE_ID_PATTERN });
const BP = int({ minimum: 0, maximum: FULL });
const RAW = str({ minLength: 1, maxLength: MAX_RAW });
const OUTCOME = str({ pattern: OUTCOME_KEY_PATTERN });
const category = obj(
  {
    key: str({ pattern: CATEGORY_KEY_PATTERN }),
    name: str({ minLength: 1, maxLength: MAX_NAME }),
    weight: int({ minimum: 0, maximum: 1000 }),
  },
  ['key', 'name', 'weight'],
);
const MASTERY = int({ minimum: MIN_MASTERY, maximum: MAX_MASTERY });
const gradebook = obj(
  {
    tenantId: TENANT_ID,
    classId: CLASS_ID,
    categories: arr(category, { minItems: 1, maxItems: MAX_CATEGORIES }),
    scale: SCALE,
    mastery: MASTERY,
    lockedUntil: WHEN,
    setBy: PERSON,
    setAt: WHEN,
  },
  ['tenantId', 'classId', 'categories', 'scale', 'mastery', 'setBy', 'setAt'],
);
const band = obj({ label: str({ minLength: 1, maxLength: MAX_RAW }), min: BP }, ['label', 'min']);
const scaleDef = obj(
  {
    kind: oneOf(['bands', 'numeric']),
    bands: arr(band, { minItems: 2, maxItems: MAX_BANDS }),
    pass: { description: 'bands: the label that passes (a string); numbers: the number that passes' },
    min: int({ minimum: -1000, maximum: 1000 }),
    max: int({ minimum: -1000, maximum: 1000 }),
    decimals: int({ minimum: 0, maximum: 2 }),
  },
  ['kind', 'pass'],
);
const scale = obj({ id: SCALE, name: str({ minLength: 1, maxLength: MAX_NAME }), def: scaleDef, builtin: bool() }, [
  'id',
  'name',
  'def',
  'builtin',
]);
const entry = obj(
  {
    id: str({ pattern: ENTRY_ID_PATTERN }),
    classId: CLASS_ID,
    learnerId: PERSON,
    category: str({ pattern: CATEGORY_KEY_PATTERN }),
    score: BP,
    raw: str({ maxLength: MAX_RAW }),
    outcomes: arr(OUTCOME, { maxItems: MAX_OUTCOMES }),
    assignmentId: str({ pattern: ASSIGNMENT_ID_PATTERN }),
    takenAt: WHEN,
    replaces: str({ pattern: ENTRY_ID_PATTERN }),
    reason: str({ maxLength: MAX_REASON }),
    recordedBy: PERSON,
    recordedAt: WHEN,
  },
  ['id', 'classId', 'learnerId', 'category', 'score', 'raw', 'outcomes', 'takenAt', 'recordedBy', 'recordedAt'],
);
const categoryMean = obj(
  { key: str({ pattern: CATEGORY_KEY_PATTERN }), weight: int(), entries: int({ minimum: 0 }), mean: BP, label: str() },
  ['key', 'weight', 'entries'],
);
const learnerBook = obj(
  {
    learnerId: PERSON,
    categories: arr(categoryMean),
    final: BP,
    finalLabel: str(),
    passes: bool(),
    entries: arr(entry),
    excusedFrom: arr(str({ pattern: ASSIGNMENT_ID_PATTERN })),
  },
  ['learnerId', 'categories', 'entries', 'excusedFrom'],
);
const progress = obj({ outcome: OUTCOME, entries: int({ minimum: 0 }), mean: BP, mastered: bool() }, [
  'outcome',
  'entries',
  'mean',
  'mastered',
]);

export const GRADE_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'grade.define_categories',
    context: 'C8',
    summary:
      'Set a class’s gradebook, as one of its teachers or a manager: its categories with relative weights (homework 30, tests 70), the scale its grades are read in (gr20, gr10, percent, letter_af, ects or one of the tenant’s own), and the mastery threshold of its learning outcomes in basis points (7 500–9 500, 8 500 unless set). Replaces the earlier one; the final grade is always worked out again from the entries.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        categories: arr(category, { minItems: 1, maxItems: MAX_CATEGORIES }),
        scale: SCALE,
        mastery: MASTERY,
      },
      ['tenantId', 'classId', 'categories'],
    ),
    output: gradebook,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['GradeCategoriesDefined'],
    idempotent: true,
    nextActions: ['grade.record'],
    examples: [
      {
        title: 'Homework 30, tests 70, out of 20',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          categories: [
            { key: 'homework', name: 'Homework', weight: 30 },
            { key: 'tests', name: 'Tests', weight: 70 },
          ],
          scale: 'gr20',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'grade.define_scale',
    context: 'C8',
    summary:
      'A grading scale of the tenant’s own, as a teacher or a manager: bands of labels, each from its lowest basis points (the lowest band from 0), with the label that passes; or numbers from a minimum to a maximum with the number that passes and the decimals shown.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, name: str({ minLength: 1, maxLength: MAX_NAME }), def: scaleDef }, ['tenantId', 'name', 'def']),
    output: scale,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['GradeScaleDefined'],
    examples: [
      {
        title: 'Excellent to fail',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          name: 'Words',
          def: {
            kind: 'bands',
            pass: 'Good',
            bands: [
              { label: 'Excellent', min: 8500 },
              { label: 'Very good', min: 6500 },
              { label: 'Good', min: 5000 },
              { label: 'Fail', min: 0 },
            ],
          },
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'grade.convert',
    context: 'C8',
    summary:
      'A grade written in one scale, in another (17 out of 20 is 85 percent, B in A–F, B in ECTS): through basis points; a label stands for the middle of its band. With a tenant, its own scales too.',
    audiences: ['teacher', 'admin', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, value: RAW, from: SCALE, to: SCALE }, ['value', 'from', 'to']),
    output: obj({ value: str(), score: BP, passes: bool() }, ['value', 'score', 'passes']),
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: '17/20 as a letter', audience: 'teacher', input: { value: '17', from: 'gr20', to: 'letter_af' } }],
    runs: 'server',
  }),
  command({
    name: 'grade.record',
    context: 'C8',
    summary:
      'Record a learner’s grade in a category of a class’s gradebook, as one of its teachers or a manager: written in the class’s scale, or taken from the learner’s newest grade on an assignment of the class; tagged with the learning outcomes it shows. Never changed: to correct one, record a new one that replaces it, with a reason. Work dated before the period’s lock needs a reason too.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        learnerId: PERSON,
        category: str({ pattern: CATEGORY_KEY_PATTERN }),
        value: RAW,
        assignmentId: str({ pattern: ASSIGNMENT_ID_PATTERN }),
        outcomes: arr(OUTCOME, { maxItems: MAX_OUTCOMES }),
        takenAt: WHEN,
        replaces: str({ pattern: ENTRY_ID_PATTERN }),
        reason: str({ maxLength: MAX_REASON }),
      },
      ['tenantId', 'classId', 'learnerId', 'category'],
    ),
    output: entry,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['GradeRecorded'],
    nextActions: ['grade.get_gradebook'],
    examples: [
      {
        title: '17 in the March test',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', learnerId: 'u_ana', category: 'tests', value: '17', outcomes: ['fractions'] },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'grade.lock_period',
    context: 'C8',
    summary:
      'Lock a class’s grades of work done before a time, as one of its teachers or a manager: afterwards they are corrected, and late ones added, only with a reason, which the audit keeps. A lock never moves back.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, until: WHEN }, ['tenantId', 'classId', 'until']),
    output: gradebook,
    errors: ['state.not_found', 'input.constraint', 'auth.forbidden'],
    emits: ['GradesLocked'],
    idempotent: true,
    examples: [
      { title: 'End of term', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123', until: '2027-02-01T00:00:00Z' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'grade.get_gradebook',
    context: 'C8',
    summary:
      'A class’s gradebook worked out from its entries: per learner, each category’s mean, the final grade (the weighted mean of the categories with entries) in basis points and in the class’s scale, whether it passes, and the entries that count. A class’s teachers and the tenant’s managers read every learner; a learner their own; a guardian their child’s. Each learner comes with the published assignments of the class the teacher excused them from (excusedFrom), and the book with the class’s title.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, learnerId: PERSON }, ['tenantId', 'classId']),
    output: obj({ classTitle: str({ maxLength: 200 }), gradebook, scale, learners: arr(learnerBook) }, ['learners']),
    errors: ['state.not_found'],
    examples: [{ title: 'My grades', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'report.get_outcome_progress',
    context: 'C8',
    summary:
      'Progress on the learning outcomes the grades of a class are tagged with: per learner and outcome, how many entries, their mean in basis points, and whether it is mastered (at or above the class’s threshold). Read as the gradebook is.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, learnerId: PERSON }, ['tenantId', 'classId']),
    output: obj({ mastery: MASTERY, learners: arr(obj({ learnerId: PERSON, outcomes: arr(progress) }, ['learnerId', 'outcomes'])) }, [
      'mastery',
      'learners',
    ]),
    errors: ['state.not_found'],
    examples: [{ title: 'The class’s outcomes', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
  }),
];
