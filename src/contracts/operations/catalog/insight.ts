/**
 * The class picture (plan LX-CLASS part 1, docs/adr/047), on the server (noema-api): what a class knows, where it gets
 * stuck, who needs help and what to teach again; the wrong answers and misconceptions it picks; and the reteaching
 * lessons its teachers plan. Worked out from what the learners share with the class (docs/adr/018); a cell counted over
 * fewer than 5 learners is held back. Read by the class's teachers and the tenant's managers; not served to agents.
 */
import { command, query } from '../define.ts';
import { arr, int, obj, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import {
  CHOICE_PATTERN,
  LOG_KEY_PATTERN,
  MAX_RETEACH_LEARNERS,
  MAX_RETEACH_TITLE,
  MAX_TAGS,
  MISCONCEPTION_PATTERN,
  RETEACH_ID_PATTERN,
} from '../../insight.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const KEY = str({ pattern: LOG_KEY_PATTERN });
const CHOICE = str({ pattern: CHOICE_PATTERN });
const MISCONCEPTION = str({ pattern: MISCONCEPTION_PATTERN });
const FAILURE = str({ pattern: '^[a-z][a-z0-9_]{0,63}$' });
const BP = int({ minimum: 0, maximum: 10_000 });
const COUNT = int({ minimum: 0 });
/** a share's 95 % interval, low and high (basis points) */
const RANGE = arr(BP, { minItems: 2, maxItems: 2 });

const reteach = obj(
  {
    id: str({ pattern: RETEACH_ID_PATTERN }),
    tenantId: TENANT_ID,
    classId: CLASS_ID,
    title: str({ minLength: 1, maxLength: MAX_RETEACH_TITLE }),
    subject: KEY,
    item: KEY,
    choice: CHOICE,
    misconception: MISCONCEPTION,
    failure: FAILURE,
    learners: arr(PERSON, { maxItems: MAX_RETEACH_LEARNERS }),
    plannedFor: WHEN,
    madeBy: PERSON,
    madeAt: WHEN,
  },
  ['id', 'tenantId', 'classId', 'title', 'learners', 'madeBy', 'madeAt'],
);
const filter = {
  tenantId: TENANT_ID,
  classId: CLASS_ID,
  subject: KEY,
  from: WHEN,
};
const item = obj({ subject: KEY, item: KEY, learners: COUNT, right: BP, range: RANGE }, ['subject', 'item', 'learners', 'right', 'range']);
const stuck = obj(
  {
    subject: KEY,
    item: KEY,
    learners: COUNT,
    right: BP,
    range: RANGE,
    commonWrong: obj({ choice: CHOICE, learners: COUNT }, ['choice', 'learners']),
  },
  ['subject', 'item', 'learners', 'right', 'range'],
);
const tag = obj({ subject: KEY, item: KEY, choice: CHOICE, misconception: MISCONCEPTION, failure: FAILURE }, ['item', 'choice']);
const wrong = obj({ choice: CHOICE, learners: COUNT, answers: COUNT, misconception: MISCONCEPTION, failure: FAILURE }, [
  'choice',
  'learners',
  'answers',
]);

export const INSIGHT_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'report.get_class_insight',
    context: 'C19',
    summary:
      'The class picture from what its learners share with it: what the class knows (items most got right last, subjects), where it gets stuck (and the wrong answer most give), each share with its 95 % range, who needs help (by id, never ranked), and which wrong answers enough learners still give to teach again, with the lessons planned. A cell counted over fewer than 5 learners is held back (hidden). Exercises the content-quality analysis voided for the class (a wrong key) count for nothing. For the class’s teachers and the tenant’s managers.',
    audiences: ['teacher', 'admin'],
    input: obj(filter, ['tenantId', 'classId']),
    output: obj(
      {
        learners: COUNT,
        sharing: COUNT,
        knows: obj(
          {
            items: arr(item),
            subjects: arr(
              obj({ subject: KEY, learners: COUNT, answers: COUNT, right: BP, range: RANGE }, [
                'subject',
                'learners',
                'answers',
                'right',
                'range',
              ]),
            ),
          },
          ['items', 'subjects'],
        ),
        stuck: arr(stuck),
        needHelp: arr(
          obj({ learnerId: PERSON, basis: str({ enum: ['items', 'answers'] }), n: COUNT, right: BP }, ['learnerId', 'basis', 'n', 'right']),
        ),
        reteach: arr(obj({ subject: KEY, item: KEY, choice: CHOICE, learners: arr(PERSON) }, ['subject', 'item', 'choice', 'learners'])),
        planned: arr(reteach),
        hidden: COUNT,
        cut: str({ enum: ['oldest'] }),
      },
      ['learners', 'sharing', 'knows', 'stuck', 'needHelp', 'reteach', 'planned', 'hidden'],
    ),
    errors: ['state.not_found'],
    nextActions: ['report.get_class_misconception_map', 'plan.add_reteach'],
    examples: [
      {
        title: 'The class this month',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', from: '2027-02-01T00:00:00Z' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'report.get_class_misconception_map',
    context: 'C19',
    summary:
      'Which wrong answers the class picks, per exercise and option (how many learners, how often), and, with the options’ tags from the pack, per misconception and per failure subtype of the error ontology. A cell counted over fewer than 5 learners is held back (hidden). A misconception names only the options whose own cells are shown and counts the others (hiddenOptions). For the class’s teachers and the tenant’s managers.',
    audiences: ['teacher', 'admin'],
    input: obj({ ...filter, tags: arr(tag, { maxItems: MAX_TAGS }) }, ['tenantId', 'classId']),
    output: obj(
      {
        items: arr(
          obj({ subject: KEY, item: KEY, learners: COUNT, answers: COUNT, wrong: arr(wrong) }, [
            'subject',
            'item',
            'learners',
            'answers',
            'wrong',
          ]),
        ),
        misconceptions: arr(
          obj(
            {
              misconception: MISCONCEPTION,
              learners: COUNT,
              answers: COUNT,
              options: arr(obj({ subject: KEY, item: KEY, choice: CHOICE }, ['subject', 'item', 'choice'])),
              hiddenOptions: COUNT,
            },
            ['misconception', 'learners', 'answers', 'options'],
          ),
        ),
        failures: arr(obj({ failure: FAILURE, learners: COUNT, answers: COUNT }, ['failure', 'learners', 'answers'])),
        hidden: COUNT,
        cut: str({ enum: ['oldest'] }),
      },
      ['items', 'misconceptions', 'failures', 'hidden'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['plan.add_reteach'],
    examples: [
      {
        title: 'With the pack’s tags',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          subject: 'phys',
          tags: [{ item: 'ch3-q2', choice: '1', misconception: 'heat-is-a-substance', failure: 'near_neighbor_swap' }],
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'plan.add_reteach',
    context: 'C5',
    summary:
      'Plan a lesson to teach something again (a subject, an exercise and its wrong answer, a misconception or a failure subtype) for a group of the class’s learners, or the whole class. By a teacher of the class or a manager; never changed.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        title: str({ minLength: 1, maxLength: MAX_RETEACH_TITLE }),
        subject: KEY,
        item: KEY,
        choice: CHOICE,
        misconception: MISCONCEPTION,
        failure: FAILURE,
        learners: arr(PERSON, { maxItems: MAX_RETEACH_LEARNERS }),
        plannedFor: WHEN,
      },
      ['tenantId', 'classId', 'title'],
    ),
    output: reteach,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ReteachAdded'],
    examples: [
      {
        title: 'Five learners who still pick option 1',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          title: 'Heat is not a substance',
          subject: 'phys',
          item: 'ch3-q2',
          choice: '1',
          learners: ['u_a', 'u_b', 'u_c', 'u_d', 'u_e'],
          plannedFor: '2027-02-08T09:00:00Z',
        },
      },
    ],
    runs: 'server',
  }),
];
