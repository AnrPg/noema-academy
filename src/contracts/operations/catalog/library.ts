/**
 * Content quality from mistakes (plan LX-QUAL, feature Ξ27, docs/adr/048), contexts C6 and C19, on the server
 * (noema-api): the statistics of a class's or a tenant's exercises from the answers its learners share, and the signs
 * of a defect. Counts only, never a learner; read by a class's teachers and the tenant's managers.
 */
import { query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { SHARE_SUBJECT_PATTERN } from '../../share.ts';
import { BP, ITEM_PATTERN, QUALITY_FLAGS } from '../../quality.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const SUBJECT = str({ pattern: SHARE_SUBJECT_PATTERN });
const ITEM = str({ pattern: ITEM_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const SHARE = int({ minimum: 0, maximum: BP });
const flag = oneOf([...QUALITY_FLAGS]);

const option = obj(
  {
    option: str({ maxLength: 100 }),
    key: bool(),
    n: int({ minimum: 0 }),
    share: SHARE,
    upper: SHARE,
    lower: SHARE,
    flags: arr(flag),
  },
  ['option', 'key', 'n', 'share', 'upper', 'lower', 'flags'],
);
const item = obj(
  {
    item: ITEM,
    n: int({ minimum: 0 }),
    p: SHARE,
    d: int({ minimum: -BP, maximum: BP }),
    medianMs: int({ minimum: 0 }),
    helped: SHARE,
    options: arr(option),
    flags: arr(flag),
    voided: bool(),
  },
  ['item', 'n', 'p', 'd', 'helped', 'options', 'flags', 'voided'],
);
const scope = obj(
  {
    subject: SUBJECT,
    learners: int({ minimum: 0 }),
    answers: int({ minimum: 0 }),
    hidden: int({ minimum: 0 }),
    rounds: int({ minimum: 0 }),
    computedAt: WHEN,
  },
  ['subject', 'learners', 'answers', 'hidden', 'rounds', 'computedAt'],
);

export const LIBRARY_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'library.get_distractor_stats',
    context: 'C6',
    summary:
      'The statistics of a class’s exercises (or, for a manager, the whole tenant’s) from the answers its learners share: per exercise the learners, the share right (p), how well it tells the stronger from the weaker (D), and per option who chose it; flags for a person to check: unused, chosen_by_best (its answers then stop counting and the rest are worked out again), negative_discrimination, leak_suspect, help_first. Shares in basis points. Without a subject, the subjects analysed.',
    description:
      'Worked out by the worker from raw answer.given events of share contracts, a few minutes after they arrive; only each learner’s first answer counts. No learner is named, and an exercise answered by fewer than five learners is not shown (counted in hidden). A class’s teachers read their class; the tenant’s managers every class and the whole tenant (no classId). Nothing here changes a pack.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, subject: SUBJECT, item: ITEM, flaggedOnly: bool() }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        subject: SUBJECT,
        learners: int({ minimum: 0 }),
        answers: int({ minimum: 0 }),
        hidden: int({ minimum: 0 }),
        rounds: int({ minimum: 0 }),
        computedAt: WHEN,
        items: arr(item),
        subjects: arr(scope),
      },
      ['tenantId'],
    ),
    errors: ['state.not_found'],
    runs: 'server',
    examples: [
      {
        title: 'A wrong option the strongest choose',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', subject: 'physics', flaggedOnly: true },
        output: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          subject: 'physics',
          learners: 24,
          answers: 410,
          hidden: 2,
          rounds: 2,
          computedAt: '2027-02-01T09:00:00.000Z',
          items: [
            {
              item: 'ch3-q7',
              n: 22,
              p: 4091,
              d: -3333,
              medianMs: 14000,
              helped: 0,
              options: [
                { option: '1', key: true, n: 9, share: 4091, upper: 1667, lower: 6667, flags: [] },
                { option: '2', key: false, n: 10, share: 4545, upper: 8333, lower: 1667, flags: ['chosen_by_best'] },
                { option: '0', key: false, n: 3, share: 1364, upper: 0, lower: 1667, flags: [] },
              ],
              flags: ['chosen_by_best', 'negative_discrimination'],
              voided: true,
            },
          ],
        },
      },
      {
        title: 'The subjects analysed in the whole tenant',
        audience: 'admin',
        input: { tenantId: 'tn_abc123' },
        output: {
          tenantId: 'tn_abc123',
          subjects: [{ subject: 'physics', learners: 61, answers: 1180, hidden: 0, rounds: 1, computedAt: '2027-02-01T09:00:00.000Z' }],
        },
      },
      {
        title: 'A learner asks for the class’s statistics',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', subject: 'physics' },
        error: 'auth.forbidden',
      },
    ],
  }),
];
