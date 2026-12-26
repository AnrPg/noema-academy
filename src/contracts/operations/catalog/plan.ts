/**
 * Lesson plans with their pedagogy and the dimension check (plan PD2-PLAN, contexts C5 and C17, docs/adr/060), on the
 * server (noema-api): learning outcomes (one by one, or a framework imported whole) placed on an objective taxonomy and
 * mapped to items and to each other; lesson plans with phases, minutes, outcomes and catalogue terms per axis, under a
 * template (the catalogue's or «Αυτομελέτη noema») whose locked and restricted axes are kept or departed from by a
 * declared variant; the dimension check and the lesson plan check, whose findings carry stable codes and i18n keys;
 * publishing, a person's decision; and pedagogy suggested from the class picture, never applied by itself.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, open, str } from '../schemas.ts';
import type { JsonSchema, OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { LOG_KEY_PATTERN, RETEACH_ID_PATTERN } from '../../insight.ts';
import {
  AXIS_IDS,
  AXIS_RULE_MODES,
  PEDAGOGY_ID_PATTERN,
  PEDAGOGY_LANGS,
  RELEASE_VERSION_PATTERN,
  TEMPLATE_FAMILIES,
  FIELD_ID_PATTERN,
  HASH_PATTERN,
} from '../../pedagogy.ts';
import {
  CHECK_CODES,
  FINDING_SEVERITIES,
  FRAMEWORK_ID_PATTERN,
  FRAMEWORK_VERSION_PATTERN,
  LESSON_PLAN_ID_PATTERN,
  MAX_FRAMEWORK_NAME,
  MAX_FRAMEWORK_OUTCOMES,
  MAX_ITEM_VALUES,
  MAX_OUTCOME_TEXT,
  MAX_ITEM_TITLE,
  MAX_PHASE_ITEMS,
  MAX_PHASES,
  MAX_PLAN_MINUTES,
  MAX_PLAN_OUTCOMES,
  MAX_PLAN_TEXT,
  MAX_PLAN_TITLE,
  MAX_REASON,
  MAX_TERMS_PER_AXIS,
  MAX_VARIANTS,
  OUTCOME_CODE_PATTERN,
  OUTCOME_ID_PATTERN,
  OUTCOME_MAP_ID_PATTERN,
  PLAN_STATUSES,
  REVIEW_STATUSES,
} from '../../planning.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const KEY = str({ pattern: LOG_KEY_PATTERN });
const ID = str({ pattern: PEDAGOGY_ID_PATTERN, maxLength: 80 });
const AXIS = oneOf([...AXIS_IDS]);
const VERSION = str({ pattern: RELEASE_VERSION_PATTERN });
const PLAN_ID = str({ pattern: LESSON_PLAN_ID_PATTERN });
const OUTCOME_ID = str({ pattern: OUTCOME_ID_PATTERN });
const FRAMEWORK_ID = str({ pattern: FRAMEWORK_ID_PATTERN });
const REVISION = int({ minimum: 1 });
const LIMIT = int({ minimum: 1, maximum: 200 });
/** a page's cursor (plan.list_outcomes, plan.list_lesson_plans): where the page's last row stands in the order */
const CURSOR = str({ minLength: 1, maxLength: 300 });
const COUNT = int({ minimum: 0 });
const text = (max: number): JsonSchema => str({ minLength: 1, maxLength: max });
const LANG = oneOf([...PEDAGOGY_LANGS]);
const TERMS = arr(ID, { maxItems: MAX_TERMS_PER_AXIS });
const NAME = obj(Object.fromEntries(PEDAGOGY_LANGS.map(l => [l, text(200)])), ['en']);

/* ---------- outcomes ---------- */
const level = obj({ dimension: ID, value: ID }, ['dimension', 'value']);
const LEVELS = arr(level, { maxItems: 8 });
const outcomeFields = {
  code: str({ pattern: OUTCOME_CODE_PATTERN }),
  text: text(MAX_OUTCOME_TEXT),
  lang: LANG,
  subject: KEY,
  taxonomy: ID,
  levels: LEVELS,
};
const outcome = obj(
  {
    id: OUTCOME_ID,
    tenantId: TENANT_ID,
    frameworkId: FRAMEWORK_ID,
    ...outcomeFields,
    release: VERSION,
    madeBy: PERSON,
    madeAt: WHEN,
  },
  ['id', 'tenantId', 'text', 'levels', 'madeBy', 'madeAt'],
);
const framework = obj(
  {
    id: FRAMEWORK_ID,
    tenantId: TENANT_ID,
    name: text(MAX_FRAMEWORK_NAME),
    version: str({ pattern: FRAMEWORK_VERSION_PATTERN }),
    source: text(500),
    hash: str({ pattern: HASH_PATTERN }),
    outcomes: COUNT,
    importedBy: PERSON,
    importedAt: WHEN,
  },
  ['id', 'tenantId', 'name', 'version', 'hash', 'outcomes', 'importedBy', 'importedAt'],
);
const outcomeMap = obj(
  {
    id: str({ pattern: OUTCOME_MAP_ID_PATTERN }),
    tenantId: TENANT_ID,
    outcomeId: OUTCOME_ID,
    kind: oneOf(['item', 'outcome']),
    subject: KEY,
    item: KEY,
    target: OUTCOME_ID,
    madeBy: PERSON,
    madeAt: WHEN,
  },
  ['id', 'tenantId', 'outcomeId', 'kind', 'madeBy', 'madeAt'],
);

/* ---------- plans ---------- */
const dimValues = obj({ dimension: ID, values: arr(ID, { minItems: 1, maxItems: MAX_ITEM_VALUES }) }, ['dimension', 'values']);
const planItem = obj({ subject: KEY, item: KEY, title: text(MAX_ITEM_TITLE), dims: arr(dimValues, { maxItems: 30 }) }, [
  'subject',
  'item',
  'dims',
]);
const phase = obj(
  {
    title: text(MAX_PLAN_TITLE),
    minutes: int({ minimum: 1, maximum: MAX_PLAN_MINUTES }),
    text: text(MAX_PLAN_TEXT),
    outcomes: arr(OUTCOME_ID, { maxItems: MAX_PLAN_OUTCOMES }),
    items: arr(planItem, { maxItems: MAX_PHASE_ITEMS }),
  },
  ['title', 'minutes'],
);
const PHASES = arr(phase, { maxItems: MAX_PHASES });
const OUTCOMES = arr(OUTCOME_ID, { maxItems: MAX_PLAN_OUTCOMES });
const termsByAxis = obj(Object.fromEntries(AXIS_IDS.map(a => [a, TERMS])));
const variant = obj({ axis: AXIS, terms: TERMS, reason: text(MAX_REASON), declaredAt: WHEN }, ['axis', 'terms', 'reason', 'declaredAt']);
const pedagogy = obj({ terms: termsByAxis, template: ID, variants: arr(variant, { maxItems: MAX_VARIANTS }) }, ['terms', 'variants']);
const plan = obj(
  {
    id: PLAN_ID,
    tenantId: TENANT_ID,
    classId: CLASS_ID,
    reteachId: str({ pattern: RETEACH_ID_PATTERN }),
    title: text(MAX_PLAN_TITLE),
    subject: KEY,
    release: VERSION,
    minutes: int({ minimum: 1, maximum: MAX_PLAN_MINUTES }),
    outcomes: OUTCOMES,
    phases: PHASES,
    pedagogy,
    status: oneOf([...PLAN_STATUSES]),
    aiDrafted: bool(),
    aiRejected: bool(),
    madeBy: PERSON,
    madeAt: WHEN,
    updatedAt: WHEN,
    revision: REVISION,
    publishedBy: PERSON,
    publishedAt: WHEN,
    archivedAt: WHEN,
  },
  ['id', 'tenantId', 'title', 'release', 'minutes', 'outcomes', 'phases', 'status', 'revision'],
);
const finding = obj(
  {
    code: oneOf([...CHECK_CODES]),
    severity: oneOf([...FINDING_SEVERITIES]),
    key: str({ pattern: '^inst\\.plan\\.check\\.[a-z_]+$' }),
    params: open('the values the message names (ids, English names, counts)'),
    path: str({ maxLength: 200 }),
  },
  ['code', 'severity', 'key', 'params'],
);
const FINDINGS = arr(finding);
const template = obj(
  {
    id: ID,
    name: NAME,
    family: oneOf([...TEMPLATE_FAMILIES]),
    field: str({ pattern: FIELD_ID_PATTERN, maxLength: 120 }),
    rules: arr(obj({ axis: AXIS, mode: oneOf([...AXIS_RULE_MODES]), terms: arr(ID) }, ['axis', 'mode', 'terms'])),
    origin: oneOf(['catalogue', 'noema']),
  },
  ['id', 'name', 'family', 'field', 'rules', 'origin'],
);
const draft = obj(
  {
    plan,
    findings: FINDINGS,
    review: obj(
      {
        ref: str({ minLength: 1, maxLength: 200 }),
        status: oneOf([...REVIEW_STATUSES]),
        queueItem: str({ minLength: 1, maxLength: 80 }),
        approvedBy: PERSON,
        approvedAt: WHEN,
      },
      ['ref', 'status'],
    ),
  },
  ['plan', 'findings', 'review'],
);
const planRef = { tenantId: TENANT_ID, planId: PLAN_ID };
const changeRef = { ...planRef, revision: REVISION };
const AUD = ['teacher', 'admin', 'agent'] as const;
const PLAN_ERRORS = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;
const example = (title: string, input: unknown) => [{ title, audience: 'teacher' as const, input }];
const SAMPLE_PHASES = [
  {
    title: 'Predict',
    minutes: 10,
    items: [{ subject: 'phys', item: 'ch3-q2', dims: [{ dimension: 'poe-phase', values: ['predict'] }] }],
  },
  {
    title: 'Observe and explain',
    minutes: 30,
    items: [{ subject: 'phys', item: 'ch3-q3', dims: [{ dimension: 'poe-phase', values: ['observe', 'explain'] }] }],
  },
];

export const PLAN_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'plan.define_outcome',
    context: 'C5',
    summary:
      'Define a learning outcome of the tenant, optionally on an objective taxonomy (revised Bloom, SOLO, Webb’s DOK, Fink, Marzano) with a level along each dimension it declares. By a teacher or a manager, in their own name; never changed.',
    audiences: [...AUD],
    input: obj({ tenantId: TENANT_ID, ...outcomeFields, release: VERSION }, ['tenantId', 'text']),
    output: outcome,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['OutcomeDefined'],
    examples: example('Understand why bodies fall together', {
      tenantId: 'tn_abc123',
      text: 'Explain why a heavier body does not fall faster',
      subject: 'phys',
      taxonomy: 'revised-bloom-taxonomy',
      levels: [
        { dimension: 'cognitive-process', value: 'understand' },
        { dimension: 'knowledge-type', value: 'conceptual' },
      ],
    }),
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'plan.import_framework',
    context: 'C5',
    summary:
      'Import a framework of learning outcomes (a curriculum, a standard) whole: once per name and version; the same framework again changes nothing, other content under a version already kept is refused. By a manager.',
    audiences: ['admin'],
    // its input carries bulk data: the large body limits (src/interfaces/body.ts, docs/adr/029)
    bulkBody: true,
    input: obj(
      {
        tenantId: TENANT_ID,
        name: text(MAX_FRAMEWORK_NAME),
        version: str({ pattern: FRAMEWORK_VERSION_PATTERN }),
        source: text(500),
        release: VERSION,
        outcomes: arr(obj(outcomeFields, ['code', 'text']), { minItems: 1, maxItems: MAX_FRAMEWORK_OUTCOMES }),
      },
      ['tenantId', 'name', 'version', 'outcomes'],
    ),
    output: obj({ framework, status: oneOf(['created', 'unchanged']), outcomes: COUNT }, ['framework', 'status', 'outcomes']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['FrameworkImported'],
    examples: [
      {
        title: 'Two outcomes of a physics curriculum',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          name: 'Physics, lower secondary',
          version: '2024',
          outcomes: [
            { code: 'P.1', text: 'Describe motion with distance and time' },
            {
              code: 'P.2',
              text: 'Explain why bodies fall together',
              taxonomy: 'solo-taxonomy',
              levels: [{ dimension: 'solo-level', value: 'relational' }],
            },
          ],
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'plan.import_case_framework',
    context: 'C5',
    summary:
      'Import a CASE 1.1 framework package (1EdTech Competencies and Academic Standards Exchange: its CFDocument, CFItems and CFAssociations, as the JSON binding gives them) as a framework of learning outcomes: each CFItem an outcome (its fullStatement, its humanCodingScheme as the code when it fits), the CASE identifiers kept, isChildOf as each item’s parent, and the associations that align two statements (exactMatchOf, isRelatedTo, isPeerOf, isPartOf, isTranslationOf, replacedBy) as outcome maps where both ends are outcomes here. The same package again changes nothing; other content under a version already kept is refused. dryRun: nothing is written; the answer says, item by item, what is new, changed or the same against the newest framework the same CASE document became, and what is gone (the screens’ preview, docs/adr/100). By a manager.',
    audiences: ['admin'],
    // its input carries bulk data: the large body limits (src/interfaces/body.ts, docs/adr/029)
    bulkBody: true,
    input: obj({ tenantId: TENANT_ID, package: { type: 'object', description: 'a CASE 1.1 CFPackage' }, dryRun: bool() }, [
      'tenantId',
      'package',
    ]),
    output: obj(
      {
        framework,
        status: oneOf(['created', 'unchanged', 'preview']),
        outcomes: COUNT,
        associations: COUNT,
        mapped: COUNT,
        /** dryRun: what the import would do against the newest framework this CASE document became (docs/adr/100) */
        preview: obj(
          {
            name: str(),
            version: str(),
            /** new: never imported; update: a new version of a document imported before; unchanged; version_taken */
            outcome: oneOf(['new', 'update', 'unchanged', 'version_taken']),
            previous: obj({ id: FRAMEWORK_ID, version: str() }, ['id', 'version']),
            items: arr(
              obj(
                {
                  caseId: str(),
                  code: str(),
                  text: str(),
                  change: oneOf(['new', 'changed', 'same']),
                  before: obj({ code: str(), text: str() }, ['code', 'text']),
                },
                ['caseId', 'code', 'text', 'change'],
              ),
            ),
            gone: arr(obj({ caseId: str(), code: str(), text: str() }, ['caseId', 'code', 'text'])),
          },
          ['name', 'version', 'outcome', 'items', 'gone'],
        ),
      },
      ['status', 'outcomes', 'associations'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['FrameworkImported'],
    idempotent: true,
    nextActions: ['plan.list_outcomes', 'plan.get_outcome_coverage'],
    examples: [
      {
        title: 'A CASE framework with one item',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          package: {
            CFDocument: {
              identifier: '9b2f1c3e-0000-4000-8000-000000000001',
              uri: 'https://case.example.org/uri/9b2f1c3e-0000-4000-8000-000000000001',
              creator: 'Ministry',
              title: 'Mathematics, upper secondary',
              lastChangeDateTime: '2026-06-01T00:00:00+00:00',
              version: '2026',
            },
            CFItems: [
              {
                identifier: '9b2f1c3e-0000-4000-8000-000000000002',
                uri: 'https://case.example.org/uri/9b2f1c3e-0000-4000-8000-000000000002',
                fullStatement: 'Solve linear equations in one unknown',
                humanCodingScheme: 'M.1.1',
                lastChangeDateTime: '2026-06-01T00:00:00+00:00',
              },
            ],
            CFAssociations: [],
          },
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'plan.map_outcome',
    context: 'C5',
    summary:
      'Map a learning outcome to an item that serves it, or align it to another outcome (of another framework). By a teacher or a manager; never changed, once each.',
    audiences: [...AUD],
    input: obj({ tenantId: TENANT_ID, outcomeId: OUTCOME_ID, subject: KEY, item: KEY, target: OUTCOME_ID }, ['tenantId', 'outcomeId']),
    output: outcomeMap,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['OutcomeMapped'],
    examples: example('An exercise that serves an outcome', {
      tenantId: 'tn_abc123',
      outcomeId: 'lo_abc123',
      subject: 'phys',
      item: 'ch3-q2',
    }),
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.list_outcomes',
    context: 'C5',
    summary: 'The tenant’s learning outcomes, by framework and code; optionally one framework’s or one subject’s. Any member reads them.',
    description: 'A page at a time (next: the cursor of the next page; a framework holds up to 2000 outcomes).',
    version: '1.1.0',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ tenantId: TENANT_ID, frameworkId: FRAMEWORK_ID, subject: KEY, cursor: CURSOR, limit: LIMIT }, ['tenantId']),
    output: obj({ outcomes: arr(outcome), next: CURSOR }, ['outcomes']),
    errors: ['state.not_found', 'input.invalid'],
    pagination: 'cursor',
    examples: example('A framework’s outcomes', { tenantId: 'tn_abc123', frameworkId: 'fw_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.list_frameworks',
    context: 'C5',
    summary:
      'The frameworks of learning outcomes the tenant imported (name, version, how many outcomes), the newest import first. Any member reads them.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ frameworks: arr(framework) }, ['frameworks']),
    errors: ['state.not_found'],
    nextActions: ['plan.get_outcome_coverage', 'plan.list_outcomes'],
    examples: example('The tenant’s frameworks', { tenantId: 'tn_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.get_outcome_coverage',
    context: 'C5',
    summary:
      'Which learning outcomes the published lesson plans and the mapped items serve, and which none does yet (a framework’s, a subject’s, or the tenant’s; optionally counting one class’s plans).',
    audiences: [...AUD],
    input: obj({ tenantId: TENANT_ID, frameworkId: FRAMEWORK_ID, subject: KEY, classId: CLASS_ID }, ['tenantId']),
    output: obj(
      {
        outcomes: arr(
          obj(
            {
              outcome: OUTCOME_ID,
              code: str({ pattern: OUTCOME_CODE_PATTERN }),
              text: text(MAX_OUTCOME_TEXT),
              published: COUNT,
              drafts: COUNT,
              items: COUNT,
              placed: COUNT,
              aligned: arr(OUTCOME_ID),
              covered: bool(),
            },
            ['outcome', 'text', 'published', 'drafts', 'items', 'placed', 'aligned', 'covered'],
          ),
        ),
        covered: COUNT,
        uncovered: COUNT,
        cut: bool(),
      },
      ['outcomes', 'covered', 'uncovered'],
    ),
    errors: ['state.not_found'],
    examples: example('A framework’s coverage', { tenantId: 'tn_abc123', frameworkId: 'fw_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'plan.create_lesson_plan',
    context: 'C5',
    summary:
      'Make a lesson plan (a draft): its minutes, phases with their items, the outcomes it serves, for a class or not yet, optionally working out a reteaching lesson of the class picture, read in a catalogue release (the newest when none is named). By a teacher of the class or a manager, in their own name.',
    audiences: [...AUD],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        reteachId: str({ pattern: RETEACH_ID_PATTERN }),
        title: text(MAX_PLAN_TITLE),
        subject: KEY,
        minutes: int({ minimum: 1, maximum: MAX_PLAN_MINUTES }),
        outcomes: OUTCOMES,
        phases: PHASES,
        release: VERSION,
      },
      ['tenantId', 'title', 'minutes'],
    ),
    output: plan,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LessonPlanCreated'],
    nextActions: ['plan.apply_template', 'plan.set_pedagogy', 'plan.check_lesson_plan'],
    examples: example('A lesson on falling bodies', {
      tenantId: 'tn_abc123',
      classId: 'cl_abc123',
      title: 'Falling bodies',
      subject: 'phys',
      minutes: 45,
      phases: SAMPLE_PHASES,
    }),
    // an agent's change marks the plan as AI-written and waits for a person's review (phase-3 review S1R2-08)
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'plan.update_lesson_plan',
    context: 'C5',
    summary:
      'Change a draft lesson plan from the revision read: its title, subject, minutes, outcomes or phases (its pedagogy changes with plan.set_pedagogy, plan.apply_template and plan.declare_variant). A published plan never changes.',
    audiences: [...AUD],
    input: obj(
      {
        ...changeRef,
        title: text(MAX_PLAN_TITLE),
        subject: KEY,
        minutes: int({ minimum: 1, maximum: MAX_PLAN_MINUTES }),
        outcomes: OUTCOMES,
        phases: PHASES,
      },
      ['tenantId', 'planId', 'revision'],
    ),
    output: plan,
    errors: [...PLAN_ERRORS],
    emits: ['LessonPlanUpdated'],
    examples: example('Ten more minutes', { tenantId: 'tn_abc123', planId: 'lp_abc123', revision: 2, minutes: 55 }),
    // an agent's change marks the plan as AI-written and waits for a person's review (phase-3 review S1R2-08)
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    runs: 'server',
    mcp: true,
    expectedRevision: true,
  }),
  query({
    name: 'plan.get_lesson_plan',
    // 1.1.0: a plan may be discarded, and an AI draft rejected (aiRejected), phase-3 review S1-03, S1-11
    // 1.2.0: a plan may be archived (archivedAt), phase-3 review S3-05
    version: '1.2.0',
    context: 'C5',
    summary:
      'A lesson plan: its author, the teachers of its class and the managers read it; the class’s learners read it once it is published.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj(planRef, ['tenantId', 'planId']),
    output: plan,
    errors: ['state.not_found'],
    examples: example('A plan', { tenantId: 'tn_abc123', planId: 'lp_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.list_lesson_plans',
    context: 'C5',
    summary:
      'The lesson plans the caller may read in the tenant, the newest change first; optionally one class’s, drafts or published only.',
    description:
      'A page at a time (next: the cursor of the next page). Discarded drafts only with status discarded; for a teacher or a manager, archived plans only with archived: true (and then only those); a learner’s list keeps the published plans of their classes, archived or not (archiving is the staff’s tidying). mine: true lists only the plans the caller made.',
    // 1.2.0: archived plans leave the list unless asked for (archived), phase-3 review S3-05
    // 1.3.0: mine (the caller's own plans, chosen by the server), round 3 S2-3-05; a learner's list keeps archived
    // published plans, round 3 S1R3-07
    version: '1.3.0',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        status: oneOf([...PLAN_STATUSES]),
        archived: bool(),
        mine: bool(),
        cursor: CURSOR,
        limit: LIMIT,
      },
      ['tenantId'],
    ),
    output: obj({ plans: arr(plan), next: CURSOR }, ['plans']),
    errors: ['state.not_found', 'input.invalid'],
    pagination: 'cursor',
    examples: example('A class’s plans', { tenantId: 'tn_abc123', classId: 'cl_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.list_templates',
    context: 'C17',
    summary:
      'The templates a lesson plan may follow: «Αυτομελέτη noema» (the self-study policy as a template) and the catalogue’s, each a rule per axis (locked or restricted terms; every other axis open).',
    audiences: [...AUD],
    input: obj({ release: VERSION, field: str({ pattern: FIELD_ID_PATTERN, maxLength: 120 }) }),
    output: obj({ release: VERSION, templates: arr(template) }, ['release', 'templates']),
    errors: ['state.not_found'],
    examples: example('Every template', {}),
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'plan.set_pedagogy',
    context: 'C17',
    summary:
      'Choose the catalogue terms of one axis of a draft plan (an empty list leaves the axis open). A term is on that axis and never a myth; an axis the template locks is not chosen (declare a variant), and on a restricted axis only its terms.',
    audiences: [...AUD],
    input: obj({ ...changeRef, axis: AXIS, terms: TERMS }, ['tenantId', 'planId', 'revision', 'axis', 'terms']),
    output: plan,
    errors: [...PLAN_ERRORS],
    emits: ['PedagogySet'],
    nextActions: ['plan.check_dimensions', 'plan.check_lesson_plan'],
    examples: example('Predict, observe, explain', {
      tenantId: 'tn_abc123',
      planId: 'lp_abc123',
      revision: 1,
      axis: 'technique',
      terms: ['predict-observe-explain'],
    }),
    // an agent's change marks the plan as AI-written and waits for a person's review (phase-3 review S1R2-08)
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    runs: 'server',
    mcp: true,
    expectedRevision: true,
  }),
  command({
    name: 'plan.apply_template',
    context: 'C17',
    summary:
      'Follow a template in a draft plan: its locked axes get its terms, its restricted axes keep only the terms it allows (the others are named in the answer), open axes stay. The variants of the template followed before go with it.',
    audiences: [...AUD],
    input: obj({ ...changeRef, templateId: ID }, ['tenantId', 'planId', 'revision', 'templateId']),
    output: obj({ plan, set: arr(AXIS), dropped: arr(obj({ axis: AXIS, term: ID }, ['axis', 'term'])) }, ['plan', 'set', 'dropped']),
    errors: [...PLAN_ERRORS],
    emits: ['PedagogyTemplateApplied'],
    examples: example('noema self-study', { tenantId: 'tn_abc123', planId: 'lp_abc123', revision: 1, templateId: 'noema-self-study' }),
    // an agent's change marks the plan as AI-written and waits for a person's review (phase-3 review S1R2-08)
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    runs: 'server',
    mcp: true,
    expectedRevision: true,
  }),
  command({
    name: 'plan.declare_variant',
    context: 'C17',
    summary:
      'Depart from the template’s rule on one axis of a draft plan, with the reason: the axis takes these terms, and the check names the variant instead of a fault.',
    audiences: [...AUD],
    input: obj({ ...changeRef, axis: AXIS, terms: TERMS, reason: text(MAX_REASON) }, [
      'tenantId',
      'planId',
      'revision',
      'axis',
      'terms',
      'reason',
    ]),
    output: plan,
    errors: [...PLAN_ERRORS],
    emits: ['PedagogyVariantDeclared'],
    examples: example('Pair work in a template that locks whole-class teaching', {
      tenantId: 'tn_abc123',
      planId: 'lp_abc123',
      revision: 3,
      axis: 'interaction-pattern',
      terms: ['pair-work'],
      reason: 'The class is small and works in pairs well',
    }),
    // an agent's change marks the plan as AI-written and waits for a person's review (phase-3 review S1R2-08)
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    runs: 'server',
    mcp: true,
    expectedRevision: true,
  }),
  query({
    name: 'plan.check_dimensions',
    context: 'C17',
    summary:
      'The dimension check: the item schema the chosen terms produce (what each term needs from every item) and every item against it, with each finding’s stable code and i18n key. For a plan, or for terms and items given (an assignment, a bank).',
    audiences: [...AUD],
    input: obj(
      {
        tenantId: TENANT_ID,
        planId: PLAN_ID,
        release: VERSION,
        terms: arr(ID, { maxItems: 100 }),
        items: arr(planItem, { maxItems: 1000 }),
      },
      [],
    ),
    output: obj(
      {
        release: VERSION,
        schema: arr(
          obj(
            {
              dimension: ID,
              values: arr(ID),
              required: bool(),
              coverage: arr(
                obj({ term: ID, rule: oneOf(['every_item', 'each_value', 'any_item']), min: int({ minimum: 1 }), required: bool() }, [
                  'term',
                  'rule',
                  'min',
                  'required',
                ]),
              ),
            },
            ['dimension', 'values', 'required', 'coverage'],
          ),
        ),
        findings: FINDINGS,
        covered: bool(),
      },
      ['release', 'schema', 'findings', 'covered'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    examples: example('A plan’s items', { tenantId: 'tn_abc123', planId: 'lp_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.check_lesson_plan',
    context: 'C17',
    summary:
      'The lesson plan check: the dimension check, the template’s rules (or the declared variants), time, outcomes, the release; errors first. A plan is published only without errors.',
    audiences: [...AUD],
    input: obj(planRef, ['tenantId', 'planId']),
    output: obj({ findings: FINDINGS, publishable: bool(), revision: REVISION }, ['findings', 'publishable', 'revision']),
    errors: ['state.not_found'],
    examples: example('Before publishing', { tenantId: 'tn_abc123', planId: 'lp_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'plan.publish_lesson_plan',
    // 1.1.0: an AI draft whose review a manager rejected is refused (ai_draft_rejected), phase-3 review S1-03
    // 1.2.0: an AI draft is published by its author or a teacher of its class only (ai_draft_author), phase-3 review S3-08
    version: '1.2.0',
    context: 'C5',
    summary:
      'Publish a draft lesson plan from the revision read, once it passes the lesson plan check: the class’s learners read it from then on, and it never changes. A person’s decision: an agent’s or a service’s call is refused.',
    description:
      'A plan for a class is published by a teacher of the class or a manager (its author too only while they teach it). An AI draft whose review item a manager rejected in the oversight queue is never published (rule ai_draft_rejected): discard it with plan.discard_draft. An AI draft is published only by its author or a teacher of its class now, not by a manager who is neither (reason ai_draft_author).',
    audiences: ['teacher', 'admin'],
    input: obj(changeRef, ['tenantId', 'planId', 'revision']),
    output: obj({ plan, already: bool() }, ['plan', 'already']),
    errors: [...PLAN_ERRORS],
    emits: ['LessonPlanPublished'],
    examples: example('Publish', { tenantId: 'tn_abc123', planId: 'lp_abc123', revision: 4 }),
    runs: 'server',
    expectedRevision: true,
  }),
  command({
    name: 'plan.discard_draft',
    // 1.1.0: output { plan, already }; a retry from the revision read answers the first discard (round 2 S1R2-11)
    version: '1.1.0',
    context: 'C5',
    summary:
      'Discard a draft lesson plan from the revision read: it is never published and leaves the lists of plans (it stays as a record). An AI draft’s pending review item is settled as rejected by the person who discards it. Its author or a manager; a person’s decision: an agent’s or a service’s call is refused. Sent again from the same revision, it answers the first discard (already: true).',
    audiences: ['teacher', 'admin'],
    input: obj(changeRef, ['tenantId', 'planId', 'revision']),
    output: obj({ plan, already: bool() }, ['plan', 'already']),
    errors: [...PLAN_ERRORS],
    emits: ['LessonPlanDiscarded'],
    examples: example('An abandoned draft', { tenantId: 'tn_abc123', planId: 'lp_abc123', revision: 2 }),
    runs: 'server',
    // not on MCP (phase-3 review round 2 S1R2-09): every MCP call is an agent's, and discarding is a person's decision
    expectedRevision: true,
  }),
  /* ---------- archive, delete, duplicate (phase-3 review S3-05) ---------- */
  command({
    name: 'plan.archive_lesson_plan',
    context: 'C5',
    summary:
      'Put a draft or a published plan aside: it leaves the teachers’ and managers’ lists of plans and their counts, and shows under the list’s Archived filter; an archived draft leaves the outcomes’ coverage. Nothing else about it changes: a published plan stays published, its learners still read and list it, and it still covers its outcomes (it was taught); an archived draft changes only once unarchived. Claude’s draft is not archived before a person decides on it (publish, discard or delete it: rule ai_draft_unpublished), so its review never waits unseen. By whoever may change it.',
    // 1.1.0: Claude's unpublished draft is refused (ai_draft_unpublished), round 3 S2-3-14
    version: '1.1.0',
    audiences: ['teacher', 'admin'],
    input: obj(planRef, ['tenantId', 'planId']),
    output: obj({ plan, already: bool() }, ['plan', 'already']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LessonPlanArchived'],
    examples: example('Last term’s plan', { tenantId: 'tn_abc123', planId: 'lp_abc123' }),
    runs: 'server',
  }),
  command({
    name: 'plan.unarchive_lesson_plan',
    context: 'C5',
    summary:
      'Bring an archived plan back into the lists of plans and their counts (a draft: into the coverage too), as it was. By whoever may change it.',
    audiences: ['teacher', 'admin'],
    input: obj(planRef, ['tenantId', 'planId']),
    output: obj({ plan, already: bool() }, ['plan', 'already']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LessonPlanUnarchived'],
    examples: example('Back to the list', { tenantId: 'tn_abc123', planId: 'lp_abc123' }),
    runs: 'server',
  }),
  command({
    name: 'plan.delete_draft',
    // 1.1.0: output already; a retry for a draft no longer there answers already: true (round 3 S2-3-12)
    version: '1.1.0',
    context: 'C5',
    summary:
      'Delete a draft lesson plan that was never published, from the revision read: its phases, outcomes and pedagogy are gone for good. A published plan is never deleted (archive it). An AI draft’s pending review item is settled as rejected by the person who deletes it. Its author or a manager; a person’s decision: an agent’s or a service’s call is refused. Sent again once the draft is gone (a retry after a lost answer), it answers already: true and changes nothing.',
    audiences: ['teacher', 'admin'],
    input: obj(changeRef, ['tenantId', 'planId', 'revision']),
    output: obj({ planId: PLAN_ID, deleted: { const: true }, already: bool() }, ['planId', 'deleted', 'already']),
    errors: [...PLAN_ERRORS],
    emits: ['LessonPlanDeleted'],
    examples: example('A draft made by mistake', { tenantId: 'tn_abc123', planId: 'lp_abc123', revision: 1 }),
    runs: 'server',
    // not on MCP: every MCP call is an agent's, and deleting is a person's decision
    expectedRevision: true,
  }),
  command({
    name: 'plan.duplicate_lesson_plan',
    context: 'C5',
    summary:
      'Copy a plan (a draft, a published or an archived one) into a new draft with the title given, for the same class or another the caller teaches (a manager: any): its minutes, phases, outcomes and pedagogy, in the source’s release, never its review items nor its reteaching lesson. Claude’s draft is copied only once a person published it, which approved it: one pending review is refused (rule ai_draft_unpublished: publish it first, a copy is no way around the review), one discarded or rejected is never copied (rule ai_draft_discarded, or ai_draft_rejected). A person’s copy is a plain plan of theirs; an agent’s copy is marked as AI-written and waits for review.',
    // 1.1.0: Claude's unpublished draft is not copied (ai_draft_unpublished), round 3 S2-3-01..03, S1R3-04; 1.2.0: a
    // discarded one has its own rule (ai_draft_discarded), round 4 R4-07
    version: '1.2.0',
    audiences: ['teacher', 'admin'],
    input: obj({ ...planRef, title: text(MAX_PLAN_TITLE), classId: CLASS_ID }, ['tenantId', 'planId', 'title']),
    output: plan,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LessonPlanDuplicated'],
    nextActions: ['plan.update_lesson_plan', 'plan.check_lesson_plan'],
    examples: example('Next term’s lesson', {
      tenantId: 'tn_abc123',
      planId: 'lp_abc123',
      title: 'Falling bodies (copy)',
      classId: 'cl_abc123',
    }),
    // an agent's copy marks the plan as AI-written and waits for a person's review, as plan.create_lesson_plan
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    runs: 'server',
  }),
  /* ---------- an AI draft for review (PD2-AI, docs/adr/061) ---------- */
  command({
    name: 'plan.draft_with_ai',
    context: 'C5',
    summary:
      'Claude drafts a lesson plan for a teacher: the texts it wrote (title, phases and their texts), the items, outcomes and catalogue terms it proposes, optionally under a template. The server checks the structure (the lesson plan check, as plan.check_lesson_plan) and keeps it as a draft marked as Claude’s, in the oversight queue for review; the class’s learners see nothing of it. Only a person publishes it (plan.publish_lesson_plan), which is their approval. Run as a teacher of the class or a manager.',
    audiences: [...AUD],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        reteachId: str({ pattern: RETEACH_ID_PATTERN }),
        title: text(MAX_PLAN_TITLE),
        subject: KEY,
        minutes: int({ minimum: 1, maximum: MAX_PLAN_MINUTES }),
        outcomes: OUTCOMES,
        phases: arr(phase, { minItems: 1, maxItems: MAX_PHASES }),
        release: VERSION,
        template: ID,
        pedagogy: termsByAxis,
      },
      ['tenantId', 'title', 'minutes', 'phases'],
    ),
    output: draft,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['DraftProduced'],
    // not a high-risk use (it neither evaluates nor steers a learner); a person approves it before learners see it
    risk: { aiActHighRisk: false, humanOversight: 'review' },
    nextActions: ['plan.get_draft', 'plan.update_lesson_plan', 'plan.set_pedagogy', 'plan.publish_lesson_plan'],
    examples: [
      {
        title: 'A lesson on falling bodies, drafted',
        audience: 'agent',
        input: {
          tenantId: 'tn_abc123',
          classId: 'cl_abc123',
          title: 'Falling bodies',
          subject: 'phys',
          minutes: 40,
          phases: SAMPLE_PHASES,
          pedagogy: { technique: ['predict-observe-explain'] },
        },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'plan.get_draft',
    // 1.1.0: the review may be rejected (by a manager) or discarded, phase-3 review S1-03, S1-11
    version: '1.1.0',
    context: 'C5',
    summary:
      'A lesson plan Claude drafted, for its review: the plan, its lesson plan check, and whether a person has approved it (by publishing it) or it still waits. Its author, the teachers of its class and the managers; never a learner.',
    audiences: [...AUD],
    input: obj(planRef, ['tenantId', 'planId']),
    output: draft,
    errors: ['state.not_found'],
    nextActions: ['plan.update_lesson_plan', 'plan.publish_lesson_plan', 'plan.discard_draft'],
    examples: example('Claude’s draft', { tenantId: 'tn_abc123', planId: 'lp_abc123' }),
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'pedagogy.suggest_from_class_data',
    context: 'C17',
    summary:
      'Catalogue terms suggested by the class picture (a wrong answer many still give, items the class is stuck on, learners who need help, what it knows): fixed rules over the cells the picture shows (5 learners or more). Suggestions only: nothing is applied; the teacher chooses with plan.set_pedagogy. A teacher of the class or a manager.',
    audiences: ['teacher', 'admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, planId: PLAN_ID, subject: KEY, from: WHEN }, ['tenantId', 'classId']),
    output: obj(
      {
        release: VERSION,
        suggestions: arr(
          obj(
            {
              axis: AXIS,
              term: ID,
              termName: text(200),
              reason: oneOf(['common_wrong_answer', 'stuck', 'teach_again', 'needs_help', 'knows_most']),
              key: str({ pattern: '^inst\\.plan\\.suggest\\.[a-z_]+$' }),
              params: open('the counts of the picture that led to it'),
              chosen: bool(),
            },
            ['axis', 'term', 'termName', 'reason', 'key', 'params', 'chosen'],
          ),
        ),
        applied: { const: false },
        basis: obj({ learners: COUNT, sharing: COUNT, hidden: COUNT }, ['learners', 'sharing', 'hidden']),
      },
      ['release', 'suggestions', 'applied', 'basis'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    version: '1.1.0',
    nextActions: ['plan.set_pedagogy'],
    examples: example('What the picture suggests', { tenantId: 'tn_abc123', classId: 'cl_abc123', subject: 'phys' }),
    runs: 'server',
    mcp: true,
  }),
];
