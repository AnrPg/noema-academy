/**
 * Reports read across contexts (context C19, analytics), on the server (noema-api): the pending-work board (plan
 * A1-BOARD, docs/adr/046), read from the assignments' own tables when asked.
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
const counts = obj({ toGrade: COUNT, open: COUNT, late: COUNT, missing: COUNT }, ['toGrade', 'open', 'late', 'missing']);
const item = obj(
  {
    kind: oneOf(['to_grade', 'open', 'late', 'missing']),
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
  ['kind', 'classId', 'assignmentId', 'title', 'started'],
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

export const REPORT_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'report.get_pending_work',
    context: 'C19',
    summary:
      'The pending-work board, read when asked: for each class the person teaches (every class, for a manager) what waits for a grade, who is late and whose work is missing; their own open, late and missing work and the peer reviews to write; and where each ward’s work stands, for a guardian (never the work itself). Counts are whole; each list holds at most 200 items.',
    audiences: ['teacher', 'admin', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        at: WHEN,
        teaching: arr(obj({ classId: CLASS_ID, counts, items: arr(item) }, ['classId', 'counts', 'items'])),
        own: obj({ counts, items: arr(item), reviews: arr(review) }, ['counts', 'items', 'reviews']),
        wards: arr(obj({ learnerId: PERSON, counts, items: arr(item) }, ['learnerId', 'counts', 'items'])),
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
];
