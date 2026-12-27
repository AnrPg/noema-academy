/**
 * The school's learning aggregates (plan LX-INST, docs/adr/096), on the server (noema-api): for a school's managers and
 * the heads of its units, how the unit's classes cover each learning outcome and where its learners stand on it, as a
 * goal coverage table (A, the default), a heat map of units × outcomes (B) and a trend over the term (C). Counts only,
 * worked out by the worker; a cell under 5 learners, one teacher's alone, or one that would give a small group away by
 * subtraction is held back; results are never per class or per teacher. Not served to agents.
 */
import { query } from '../define.ts';
import { arr, bool, int, obj, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { FRAMEWORK_ID_PATTERN, OUTCOME_CODE_PATTERN, OUTCOME_ID_PATTERN } from '../../planning.ts';
import { UNIT_ID_PATTERN, UNIT_KINDS } from '../../school.ts';
import { GAP_KINDS, HIDDEN_REASONS, PROGRAMME_LIMITS as L, PROGRAMME_VIEWS } from '../../programme.ts';
import { MISCONCEPTION_PATTERN } from '../../exam-diagnosis.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const OUTCOME_ID = str({ pattern: OUTCOME_ID_PATTERN });
const DAY = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const COUNT = int({ minimum: 0 });
const BP = int({ minimum: 0, maximum: 10_000 });

const unit = obj({ id: UNIT_ID, name: str({ minLength: 1, maxLength: 120 }), kind: str({ enum: [...UNIT_KINDS] }), code: str() }, [
  'id',
  'name',
  'kind',
]);
const outcome = obj(
  {
    id: OUTCOME_ID,
    code: str({ pattern: OUTCOME_CODE_PATTERN }),
    frameworkId: str({ pattern: FRAMEWORK_ID_PATTERN }),
    text: str({ maxLength: 1000 }),
  },
  ['id', 'text'],
);
const coverage = {
  classes: COUNT,
  syllabus: COUNT,
  planned: COUNT,
  taught: COUNT,
  assigned: COUNT,
  examined: COUNT,
};
/** a result at the end of the window: counts and shares (basis points) of the cohort; held back: its reason only */
const result = obj(
  {
    n: COUNT,
    counted: COUNT,
    mastered: COUNT,
    developing: COUNT,
    notYet: COUNT,
    shares: obj({ mastered: BP, developing: BP, notYet: BP }, ['mastered', 'developing', 'notYet']),
    fromExams: COUNT,
    fromPractice: COUNT,
    hidden: str({ enum: [...HIDDEN_REASONS] }),
  },
  [],
);
const week = obj({ week: int({ minimum: 1 }), from: DAY, mastered: COUNT, developing: COUNT, notYet: COUNT, none: COUNT }, [
  'week',
  'from',
  'mastered',
  'developing',
  'notYet',
  'none',
]);

export const PROGRAMME_LEARNING_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'report.get_programme_learning',
    context: 'C19',
    // 1.1.0: the views misconceptions and policies (phase-4 review S3-04)
    version: '1.1.0',
    summary:
      'The school’s learning aggregates for a unit (default: the whole school), worked out by the worker once a day. view coverage (A, the default): per learning outcome, how many of the unit’s classes teach it (syllabus, lesson plans), set work on it (assignments) and examine it (exam blueprints), where the unit’s learners stand on it at the end of the window (mastered, developing, not yet: person-approved exam diagnoses first, else the answers learners share) and its gaps; with outcomeId, the classes one by one (coverage only). view heatmap (B): the unit and the units right below it × a page of outcomes, the share mastered and the share of classes teaching it. view trend (C): week by week over the term, every outcome together and, with outcomeId, one outcome, for one fixed group of learners. view misconceptions: the codes staff tagged the distractors chosen with (approved exam diagnoses of the window), the unit’s classes where each was seen of those diagnosed, the learners who showed it and those whose latest diagnosis still shows it, the most widely seen first. view policies: the pedagogy policies in force week by week (the last published, else catalogue-defaults) and the unit’s share mastered (every outcome together) at the first and last week of each one’s stretch — a change while it was in force, not a cause. Counts only, never a learner; results never per class or teacher, in a fixed order (never ranked); a cell under 5 learners, of one teacher’s classes alone, or that would give a small group away by subtraction is held back with its reason. For the tenant’s managers and whoever’s role in the unit or above it allows learning.overview. Of a misconception, the learners who still show it are counted only when none or at least 5 do (else stillFew). A policy’s stretch is measured from the end of the week before it (the window’s opening for the first) to the end of its last week, the last week ending with the window.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        unitId: UNIT_ID,
        view: str({ enum: [...PROGRAMME_VIEWS] }),
        frameworkId: str({ pattern: FRAMEWORK_ID_PATTERN }),
        outcomeId: OUTCOME_ID,
        after: OUTCOME_ID,
        limit: int({ minimum: 1, maximum: L.pageMax }),
      },
      ['tenantId'],
    ),
    output: obj(
      {
        view: str({ enum: [...PROGRAMME_VIEWS] }),
        unit,
        run: obj(
          {
            from: DAY,
            to: DAY,
            weeks: int({ minimum: 1 }),
            term: bool(),
            timeZone: str(),
            computedAt: WHEN,
            stale: bool(),
            cut: bool(),
            refreshAsked: bool(),
          },
          ['from', 'to', 'weeks', 'term', 'timeZone', 'computedAt', 'stale', 'cut', 'refreshAsked'],
        ),
        pending: bool(),
        outcomes: arr(
          obj({ outcome, ...coverage, result, gaps: arr(str({ enum: [...GAP_KINDS] })) }, [
            'outcome',
            'classes',
            'syllabus',
            'planned',
            'taught',
            'assigned',
            'examined',
            'gaps',
          ]),
        ),
        byClass: arr(obj({ unit, ...coverage }, ['unit', 'classes', 'syllabus', 'planned', 'taught', 'assigned', 'examined'])),
        all: result,
        units: arr(unit),
        columns: arr(outcome),
        cells: arr(
          obj(
            {
              unitId: UNIT_ID,
              outcomeId: OUTCOME_ID,
              classes: COUNT,
              taught: BP,
              mastered: BP,
              n: COUNT,
              hidden: str({ enum: [...HIDDEN_REASONS] }),
            },
            ['unitId', 'outcomeId', 'classes', 'taught'],
          ),
        ),
        series: arr(
          obj({ outcomeId: str(), n: COUNT, counted: COUNT, hidden: str({ enum: [...HIDDEN_REASONS] }), weeks: arr(week) }, [
            'outcomeId',
            'weeks',
          ]),
        ),
        misconceptions: arr(
          obj(
            {
              code: str({ pattern: MISCONCEPTION_PATTERN }),
              classes: COUNT,
              ofClasses: COUNT,
              counted: COUNT,
              seen: COUNT,
              still: COUNT,
              stillShare: BP,
              stillFew: { type: 'boolean', description: 'fewer than five still show it: no count is given (review S2-R2-09)' },
              hidden: str({ enum: [...HIDDEN_REASONS] }),
            },
            ['code'],
          ),
        ),
        policies: arr(
          obj(
            {
              policy: str({ minLength: 1, maxLength: 200 }),
              from: DAY,
              weeks: int({ minimum: 1 }),
              startBp: BP,
              endBp: BP,
              change: int({ minimum: -10_000, maximum: 10_000 }),
              hidden: str({ enum: [...HIDDEN_REASONS] }),
            },
            ['policy', 'from', 'weeks'],
          ),
        ),
        next: OUTCOME_ID,
      },
      ['view', 'unit', 'pending'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    examples: [
      { title: 'The school’s goal coverage table', audience: 'admin', input: { tenantId: 'tn_abc123' } },
      { title: 'A department’s heat map', audience: 'admin', input: { tenantId: 'tn_abc123', unitId: 'ou_maths01', view: 'heatmap' } },
      {
        title: 'One outcome over the term',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', unitId: 'ou_maths01', view: 'trend', outcomeId: 'lo_fracs001' },
      },
      { title: 'The misconceptions that persist', audience: 'admin', input: { tenantId: 'tn_abc123', view: 'misconceptions' } },
      {
        title: 'The policies in force and the change while each was',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', view: 'policies' },
      },
    ],
    runs: 'server',
  }),
];
