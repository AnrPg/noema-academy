/**
 * Reports read across contexts (context C19, analytics), on the server (noema-api): the pending-work board (plan
 * A1-BOARD, docs/adr/046), read from the assignments' own tables when asked; the dashboards per role (plan G1-DASH,
 * docs/adr/051), worked out from the gradebook and the board when asked.
 */
import { query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { ASSIGNMENT_ID_PATTERN } from '../../assignments.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const COUNT = int({ minimum: 0 });
/** the counts of each kind of pending work; `excused`: the work the teacher excused, counted apart from the kinds */
const counts = obj({ toGrade: COUNT, open: COUNT, late: COUNT, missing: COUNT, excused: COUNT }, [
  'toGrade',
  'open',
  'late',
  'missing',
  'excused',
]);
const item = obj(
  {
    kind: oneOf(['to_grade', 'open', 'late', 'missing']),
    excused: bool(),
    classId: CLASS_ID,
    assignmentId: str({ pattern: ASSIGNMENT_ID_PATTERN }),
    title: str({ maxLength: 200 }),
    learners: arr(PERSON),
    dueAt: WHEN,
    submissionId: str({ pattern: '^sb_[A-Za-z0-9_-]{6,64}$' }),
    groupId: str({ pattern: '^gp_[A-Za-z0-9_-]{6,64}$' }),
    started: bool(),
    version: int({ minimum: 1 }),
    submittedAt: WHEN,
    late: bool(),
  },
  ['kind', 'excused', 'classId', 'assignmentId', 'title', 'started'],
);
const review = obj(
  {
    reviewId: str({ pattern: '^pr_[A-Za-z0-9_-]{6,64}$' }),
    classId: CLASS_ID,
    assignmentId: str({ pattern: ASSIGNMENT_ID_PATTERN }),
    title: str({ maxLength: 200 }),
    assignedAt: WHEN,
  },
  ['reviewId', 'classId', 'assignmentId', 'title', 'assignedAt'],
);

const tile = obj(
  {
    key: str({ pattern: '^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$' }),
    value: int({ minimum: 0 }),
    unit: oneOf(['bp', 'count']),
    missing: oneOf(['small_cell', 'no_data']),
    of: COUNT,
    source: obj(
      {
        op: str({ minLength: 1, maxLength: 80 }),
        input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, learnerId: PERSON }, ['tenantId']),
        formula: oneOf(['count', 'mean', 'share', 'final_grade', 'mastered_of']),
        records: COUNT,
      },
      ['op', 'input', 'formula', 'records'],
    ),
  },
  ['key', 'unit', 'source'],
);
/** a class's tiles; a ward's classes carry their titles too, since a guardian reads no class otherwise */
const classTiles = obj({ classId: CLASS_ID, title: str({ maxLength: 200 }), tiles: arr(tile) }, ['classId', 'tiles']);

export const REPORT_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'report.get_pending_work',
    context: 'C19',
    summary:
      'The pending-work board, read when asked: for each class the person teaches (every class, for a manager) what waits for a grade, who is late and whose work is missing; their own open, late and missing work and the peer reviews to write; and where each ward’s work stands, for a guardian (never the work itself). Counts are whole; each list holds at most 200 items. Each ward comes with the classes they are enrolled in and their titles. Work due more than 60 days ago and never handed in, and work the teacher excused, is no longer pending; work waiting for a grade stays until it is graded. Excused work is listed with excused: true (its kind says where it would stand) and counted only under excused.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        at: WHEN,
        teaching: arr(obj({ classId: CLASS_ID, counts, items: arr(item) }, ['classId', 'counts', 'items'])),
        own: obj({ counts, items: arr(item), reviews: arr(review) }, ['counts', 'items', 'reviews']),
        wards: arr(
          obj(
            {
              learnerId: PERSON,
              classes: arr(obj({ classId: CLASS_ID, title: str({ maxLength: 200 }) }, ['classId', 'title'])),
              counts,
              items: arr(item),
            },
            ['learnerId', 'classes', 'counts', 'items'],
          ),
        ),
      },
      ['tenantId', 'at', 'teaching', 'own', 'wards'],
    ),
    errors: ['state.not_found'],
    examples: [
      { title: 'What waits in my classes', audience: 'teacher', input: { tenantId: 'tn_abc123' } },
      { title: 'One class', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'report.get_dashboard',
    context: 'C19',
    summary:
      'A dashboard per role, worked out when asked from the gradebook and the pending-work board: for each class the person learns in, their final grade, outcomes mastered and work; the same for each ward, for a guardian; for each class they teach (every class, for a manager), its learners, mean final grade, share passing, each outcome’s share mastered and the work waiting; for a manager, the tenant in all. Every tile names the operation and input that show the records behind its number, the formula and how many records it counts; a number about fewer than 5 learners is left out (missing: small_cell). Grades and shares are basis points. A ward’s classes come with their titles.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        at: WHEN,
        own: arr(classTiles),
        wards: arr(obj({ learnerId: PERSON, classes: arr(classTiles) }, ['learnerId', 'classes'])),
        teaching: arr(classTiles),
        tenant: obj({ tiles: arr(tile) }, ['tiles']),
      },
      ['tenantId', 'at', 'own', 'wards', 'teaching'],
    ),
    errors: ['state.not_found'],
    examples: [
      { title: 'My dashboard', audience: 'learner', input: { tenantId: 'tn_abc123' } },
      { title: 'One class', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } },
    ],
    runs: 'server',
  }),
];
