/**
 * Pedagogy at run time with the teacher, and teacher predictions (plan LX-PED, contexts C17, C5, C16; docs/adr/027,
 * docs/adr/064), on the server (noema-api): a tenant's bindings (what a term of the catalogue makes the app do) over the
 * defaults of «noema self-study», their coverage per term, the policies it publishes, the automatic selector's preview of
 * a plan's pedagogy with every move's reason and every rejection's code, and a teacher's private predictions for a class.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { JsonSchema, OperationDescriptor } from '../descriptor.ts';
import { AXIS_IDS, PEDAGOGY_ID_PATTERN, RELEASE_VERSION_PATTERN } from '../../pedagogy.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { LOG_KEY_PATTERN } from '../../insight.ts';
import {
  CATALOGUE_DEFAULTS,
  CONSTRAINT_LEVELS,
  LESSON_REF_PATTERN,
  MAX_BINDINGS,
  MAX_PENDING_REASON,
  MAX_PREDICTION_SET,
  MAX_PREDICTIONS_LISTED,
  MAX_PRIORITY,
  MAX_RULES,
  POLICY_ID_PATTERN,
  POLICY_NAME_PATTERN,
  PREDICTION_ID_PATTERN,
  PRIORITY_LEVELS,
  REASON_CODES,
  RULE_CODE_PATTERN,
  RUNTIME_COVERAGE,
  TERM_STANDINGS,
} from '../../pedagogy-runtime.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const TERM = str({ pattern: PEDAGOGY_ID_PATTERN, maxLength: 80 });
const RULE = str({ pattern: RULE_CODE_PATTERN });
const AXIS = oneOf([...AXIS_IDS]);
const LEVEL = oneOf([...PRIORITY_LEVELS]);
const REASON = oneOf([...REASON_CODES]);
const COVERAGE = oneOf([...RUNTIME_COVERAGE]);
const RELEASE = str({ pattern: RELEASE_VERSION_PATTERN });
const POLICY_ID = str({ pattern: POLICY_ID_PATTERN, maxLength: 120 });
/** the bindings an answer is of: the tenant's draft, or a policy's id */
const POLICY_REF = str({ pattern: `^(draft|${CATALOGUE_DEFAULTS}|${POLICY_ID_PATTERN.slice(1, -1)})$`, maxLength: 120 });
const PRIORITY = int({ minimum: 1, maximum: MAX_PRIORITY });
const BP = int({ minimum: 0, maximum: 10_000 });
const COUNT = int({ minimum: 0 });
const KEY = str({ pattern: LOG_KEY_PATTERN });
const SOURCE = str({ pattern: '^[a-z][a-z0-9_]{0,63}$' });
const PENDING = str({ minLength: 1, maxLength: MAX_PENDING_REASON });

const binding = obj(
  {
    term: TERM,
    rules: arr(RULE, { maxItems: MAX_RULES }),
    priority: PRIORITY,
    coverage: COVERAGE,
    pendingReason: PENDING,
    origin: oneOf(['default', 'tenant']),
    revision: int({ minimum: 1 }),
    savedAt: WHEN,
  },
  ['term', 'rules', 'priority', 'coverage'],
);
const coverageCounts = obj({ executable: COUNT, constraint: COUNT, rationale: COUNT, counterexample: COUNT, pending: COUNT }, [
  'executable',
  'constraint',
  'rationale',
  'counterexample',
  'pending',
]);
const policyBrief = obj({ id: POLICY_ID, release: RELEASE, coverage: coverageCounts, complete: bool(), publishedAt: WHEN }, [
  'id',
  'release',
  'coverage',
  'complete',
  'publishedAt',
]);
/** which bindings: the tenant's draft (absent) or a published policy (its id, or the platform's default) */
/** the policy a read names: a published one, or the catalogue's defaults (absent: the tenant's draft) */
const POLICY_NAMED = str({ pattern: `^(${CATALOGUE_DEFAULTS}|${POLICY_ID_PATTERN.slice(1, -1)})$`, maxLength: 120 });
const which = { tenantId: TENANT_ID, policy: POLICY_NAMED, release: RELEASE };

const choice = obj(
  {
    axis: AXIS,
    mode: oneOf(['locked', 'restricted', 'open']),
    terms: arr(TERM, { maxItems: 100 }),
    chosen: arr(TERM, { maxItems: 100 }),
  },
  ['axis', 'mode', 'terms'],
);
const suggestion = obj({ term: TERM, source: SOURCE }, ['term']);
const planInput: Record<string, JsonSchema> = {
  ...which,
  // absent: the tenant's policy in force (its last published, else the catalogue's defaults); draft: the tenant's draft
  policy: POLICY_REF,
  // the lesson plan the choices are of (an opaque id of the planning feature; echoed, never read)
  plan: str({ pattern: LESSON_REF_PATTERN }),
  choices: arr(choice, { maxItems: AXIS_IDS.length }),
  constraints: arr(obj({ level: oneOf([...CONSTRAINT_LEVELS]), forbid: arr(RULE, { minItems: 1, maxItems: 50 }) }, ['level', 'forbid']), {
    maxItems: 20,
  }),
  suggestions: arr(suggestion, { maxItems: 50 }),
  preferences: arr(suggestion, { maxItems: 20 }),
};
const chosenTerm = obj({ axis: AXIS, term: TERM, level: LEVEL, by: oneOf(['teacher', 'selector']), source: SOURCE }, [
  'axis',
  'term',
  'level',
  'by',
]);
const move = obj({ rule: RULE, term: TERM, level: LEVEL, priority: PRIORITY, coverage: COVERAGE, alsoFrom: arr(TERM) }, [
  'rule',
  'term',
  'level',
  'priority',
  'coverage',
]);
const rejection = obj(
  {
    what: oneOf(['term', 'move', 'constraint']),
    term: TERM,
    rule: RULE,
    axis: AXIS,
    from: LEVEL,
    by: LEVEL,
    code: REASON,
    teacher: bool(),
    alsoFrom: arr(TERM),
  },
  ['what', 'from', 'code', 'teacher'],
);
const decision = {
  policy: POLICY_REF,
  release: RELEASE,
  plan: str({ pattern: LESSON_REF_PATTERN }),
  terms: arr(chosenTerm),
  moves: arr(move),
  rejected: arr(rejection),
  labels: arr(TERM),
  undecided: arr(AXIS),
  /** the selector's promise, checked on every answer: no choice of the teacher was changed */
  teacherChoicesKept: bool(),
};

const prediction = obj(
  {
    id: str({ pattern: PREDICTION_ID_PATTERN }),
    tenantId: TENANT_ID,
    classId: CLASS_ID,
    lessonRef: str({ pattern: LESSON_REF_PATTERN }),
    subject: KEY,
    item: KEY,
    predictedBp: BP,
    from: WHEN,
    to: WHEN,
    recordedAt: WHEN,
  },
  ['id', 'tenantId', 'classId', 'subject', 'predictedBp', 'from', 'to', 'recordedAt'],
);
const outcome = obj(
  {
    status: oneOf(['waiting', 'compared']),
    learners: COUNT,
    actualBp: BP,
    range: arr(BP, { minItems: 2, maxItems: 2 }),
    gapBp: int({ minimum: -10_000, maximum: 10_000 }),
    close: bool(),
    cut: bool(),
    final: bool(),
  },
  ['status', 'learners'],
);

const EXAMPLE_TENANT = 'tn_abc123';
const OVERSIGHT = { aiActHighRisk: false, humanOversight: 'approve' } as const;

export const PEDAGOGY_RUNTIME_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'pedagogy.list_bindings',
    context: 'C17',
    summary:
      'The bindings a tenant runs on: what each term of the pedagogy catalogue makes the app do (rule codes), its priority (lower first) and coverage. Without policy, the tenant’s draft: the defaults of «noema self-study» with the tenant’s own bindings over them (origin); with policy, a published one. Also lists the tenant’s published policies and names the one in force (inForce).',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj(which, ['tenantId']),
    output: obj(
      {
        policy: POLICY_REF,
        // the tenant's policy in force: its last published, else the catalogue's defaults (pedagogy.policy_version)
        inForce: POLICY_NAMED,
        base: POLICY_ID,
        release: RELEASE,
        bindings: arr(binding, { maxItems: MAX_BINDINGS }),
        published: arr(policyBrief),
      },
      ['policy', 'inForce', 'base', 'release', 'bindings', 'published'],
    ),
    errors: ['state.not_found'],
    runs: 'server',
    nextActions: ['pedagogy.get_coverage', 'pedagogy.save_binding', 'pedagogy.publish_policy'],
    examples: [{ title: 'The draft of a school', audience: 'admin', input: { tenantId: EXAMPLE_TENANT } }],
  }),
  query({
    name: 'pedagogy.get_coverage',
    context: 'C17',
    summary:
      'Coverage per term: which terms change what the app does (executable, constraint), which only explain (rationale) or show what a thing is not (counterexample), which are pending (with the reason), which are only a design label (no binding) and which are myths (never). Counts for the whole catalogue; the bound terms, or every term of one axis.',
    description: 'A policy says its coverage is complete only when no binding is pending (learning experience §6.5).',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ ...which, axis: AXIS }, ['tenantId']),
    output: obj(
      {
        policy: POLICY_REF,
        release: RELEASE,
        counts: obj(Object.fromEntries(TERM_STANDINGS.map(s => [s, COUNT])), [...TERM_STANDINGS]),
        complete: bool(),
        terms: arr(
          obj(
            { term: TERM, axis: AXIS, standing: oneOf([...TERM_STANDINGS]), rules: arr(RULE), priority: PRIORITY, pendingReason: PENDING },
            ['term', 'axis', 'standing'],
          ),
        ),
      },
      ['policy', 'release', 'counts', 'complete', 'terms'],
    ),
    errors: ['state.not_found'],
    runs: 'server',
    examples: [{ title: 'What the techniques do', audience: 'teacher', input: { tenantId: EXAMPLE_TENANT, axis: 'technique' } }],
  }),
  command({
    name: 'pedagogy.save_binding',
    context: 'C17',
    summary:
      'Save one binding in the tenant’s draft: a term of the catalogue, the rule codes it makes the app follow, its priority and coverage (a pending one says why). By the tenant’s owner or admins. A myth is never bound (input.constraint, rule myth); the law’s rules never run (rule law); an unknown term is refused (rule unknown_term).',
    description:
      'expectedRevision: 0 for a term the tenant has not bound yet (it replaces the default), the stored revision otherwise (state.stale_revision when it moved on). The event names the tenant and the term only.',
    audiences: ['admin', 'agent'],
    risk: OVERSIGHT,
    input: obj(
      {
        tenantId: TENANT_ID,
        term: TERM,
        rules: arr(RULE, { maxItems: MAX_RULES }),
        priority: PRIORITY,
        coverage: COVERAGE,
        pendingReason: PENDING,
        expectedRevision: int({ minimum: 0 }),
        release: RELEASE,
      },
      ['tenantId', 'term', 'rules', 'priority', 'coverage', 'expectedRevision'],
    ),
    output: binding,
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    emits: ['PedagogyBindingSaved'],
    expectedRevision: true,
    runs: 'server',
    nextActions: ['pedagogy.get_coverage', 'pedagogy.preview_plan', 'pedagogy.publish_policy'],
    examples: [
      {
        title: 'Retrieval first, before every other move',
        audience: 'admin',
        input: {
          tenantId: EXAMPLE_TENANT,
          term: 'retrieval-based-learning',
          rules: ['question_before_reveal', 'warm_up_with_recall'],
          priority: 5,
          coverage: 'executable',
          expectedRevision: 0,
        },
      },
      {
        title: 'Learning styles: a myth, refused',
        audience: 'admin',
        input: {
          tenantId: EXAMPLE_TENANT,
          term: 'learning-styles',
          rules: ['match_style'],
          priority: 30,
          coverage: 'executable',
          expectedRevision: 0,
        },
      },
    ],
  }),
  command({
    name: 'pedagogy.publish_policy',
    context: 'C17',
    summary:
      'Publish the tenant’s draft as a policy name@version, checked against the catalogue (no myth, no unknown term, no rule of the law) and never changed after; its version must come after the tenant’s earlier ones of that name. It says whether its coverage is complete (no binding pending). Once published it is the tenant’s policy in force (derived from the tenant’s published policies, its last one; event PedagogyPolicyPublished, no setting is written): pedagogy.preview_plan and pedagogy.explain_decision run on it unless a call names another policy or the draft.',
    audiences: ['admin', 'agent'],
    risk: OVERSIGHT,
    input: obj(
      {
        tenantId: TENANT_ID,
        name: str({ pattern: POLICY_NAME_PATTERN, maxLength: 80 }),
        version: RELEASE,
        release: RELEASE,
      },
      ['tenantId', 'name', 'version'],
    ),
    description:
      'Published again with the same name@version, release and draft (a retry), it answers the first publish (already: true) with the first event’s id; a retry that names no release is compared with the release the first publish used, even if a newer one was imported since. A published policy is read where it is named (pedagogy.list_bindings, pedagogy.get_coverage take its id), and the last one published is the tenant’s policy in force, on which the preview and the explanation run by default. The agents on a learner’s own device keep their own setting (they see no tenant’s policies; docs/adr/064).',
    // 1.2.0: emits no SettingChanged (the policy in force is derived; the settings hold no tenant level), round 3 S2-3-10
    version: '1.2.0',
    output: obj({ id: POLICY_ID, release: RELEASE, coverage: coverageCounts, complete: bool(), publishedAt: WHEN, already: bool() }, [
      'id',
      'release',
      'coverage',
      'complete',
      'publishedAt',
    ]),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['PedagogyPolicyPublished'],
    runs: 'server',
    nextActions: ['pedagogy.list_bindings', 'pedagogy.preview_plan'],
    examples: [
      { title: 'The school’s first policy', audience: 'admin', input: { tenantId: EXAMPLE_TENANT, name: 'school', version: '1.0.0' } },
    ],
  }),
  query({
    name: 'pedagogy.preview_plan',
    context: 'C16',
    summary:
      'What the automatic selector makes of a plan’s pedagogy: the terms per axis (the teacher’s, kept as they are, and those the policy or the learner fill in where the teacher left room), the moves (rule codes) with the term and level that led to each, and every rejection with its reason code. Seven levels, the first wins: law, accommodation, locked, assessment, restricted, policy, learner_preference. It never changes a teacher’s choice silently.',
    description:
      'The bindings: the tenant’s policy in force (its last published policy, else the catalogue’s defaults), unless policy names another or draft. Choices: per axis, locked (these terms), restricted (among these; chosen: the teacher’s pick) or open. Constraints: rules the law, the learner’s accommodations or the assessment forbid. Suggestions: terms the learner model or the class’s data propose (the policy level). Preferences: the learner’s. Nothing is stored; the plan is named by its opaque id.',
    audiences: ['teacher', 'admin', 'agent'],
    input: obj(planInput, ['tenantId', 'choices']),
    output: obj(decision, ['policy', 'release', 'terms', 'moves', 'rejected', 'labels', 'undecided', 'teacherChoicesKept']),
    errors: ['state.not_found'],
    runs: 'server',
    nextActions: ['pedagogy.explain_decision'],
    examples: [
      {
        title: 'A locked technique and a learner who prefers learning styles',
        audience: 'teacher',
        input: {
          tenantId: EXAMPLE_TENANT,
          plan: 'lp_week1',
          choices: [{ axis: 'technique', mode: 'locked', terms: ['socratic-questioning'] }],
          constraints: [{ level: 'accommodation', forbid: ['timed_challenge'] }],
          preferences: [{ term: 'learning-styles' }],
        },
      },
    ],
  }),
  query({
    name: 'pedagogy.explain_decision',
    // 1.1.0: decision kept_without_moves (a chosen term whose every move was removed); a term's rejections include the
    // moves it asked for too (alsoFrom), phase-3 review round 2 S2-R2-15
    version: '1.1.0',
    context: 'C16',
    summary:
      'Why the selector applied or rejected one term or one move of a plan: the entries that name it, with their level, the term that led to it and every reason code; a chosen term whose every move was removed is kept_without_moves (it stays in the plan as a label). The same input as pedagogy.preview_plan, and the term or rule asked about.',
    audiences: ['teacher', 'admin', 'learner', 'agent'],
    input: obj({ ...planInput, term: TERM, rule: RULE }, ['tenantId', 'choices']),
    output: obj(
      {
        policy: POLICY_REF,
        release: RELEASE,
        about: obj({ term: TERM, rule: RULE }),
        decision: oneOf(['applied', 'partly', 'kept_without_moves', 'rejected', 'absent']),
        terms: arr(chosenTerm),
        moves: arr(move),
        rejected: arr(rejection),
      },
      ['policy', 'release', 'about', 'decision', 'terms', 'moves', 'rejected'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    runs: 'server',
    examples: [
      {
        title: 'Why no time pressure',
        audience: 'teacher',
        input: {
          tenantId: EXAMPLE_TENANT,
          choices: [{ axis: 'principle', mode: 'open', terms: [] }],
          constraints: [{ level: 'accommodation', forbid: ['timed_challenge'] }],
          rule: 'timed_challenge',
        },
      },
    ],
  }),
  command({
    name: 'plan.record_class_prediction',
    // 2.0.0: a set of predictions (predictions: […], answered as { predictions }) instead of one (subject, item,
    // predictedBp), phase-3 review S1-08; `from` at most a few minutes in the past (rule from_past, S1-17)
    version: '2.0.0',
    context: 'C5',
    summary:
      'Before a lesson, a teacher of the class predicts how many of the class will get a subject or an exercise (basis points): a set of one to five questions of the lesson at once, each once (a question of the lesson already predicted is refused, rule predicted). After it, plan.list_class_predictions compares each prediction with the class’s shared answers. Private: only that teacher reads it, never a manager; never a grade.',
    description:
      'One event ClassPredictionRecorded per prediction of the set; the set is kept whole or not at all. A prediction is made before its lesson: from lies at most 5 minutes before now (rule from_past) and at most a year ahead (rule from_far). It is compared over its window [from, to): to defaults to a week after from, and lies after from and at most 30 days after it (rule to); once to has passed the comparison is final. A question of a lesson is predicted once per class (the same lesson for two classes is two predictions). A subject’s prediction counts learners: the share of the class’s learners whose share right on the subject’s exercises (the subject named exactly or by its prefix) reaches 80 %.',
    audiences: ['teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        lessonRef: str({ pattern: LESSON_REF_PATTERN }),
        from: WHEN,
        to: WHEN,
        predictions: arr(obj({ subject: KEY, item: KEY, predictedBp: BP }, ['subject', 'predictedBp']), {
          minItems: 1,
          maxItems: MAX_PREDICTION_SET,
        }),
      },
      ['tenantId', 'classId', 'predictions'],
    ),
    output: obj({ predictions: arr(prediction, { minItems: 1, maxItems: MAX_PREDICTION_SET }) }, ['predictions']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ClassPredictionRecorded'],
    runs: 'server',
    nextActions: ['plan.list_class_predictions'],
    examples: [
      {
        title: 'Six in ten will get the second exercise, eight in ten the third',
        audience: 'teacher',
        input: {
          tenantId: EXAMPLE_TENANT,
          classId: 'cl_abc123',
          lessonRef: 'lp_week1',
          from: '2027-02-08T09:00:00Z',
          predictions: [
            { subject: 'phys-s01', item: 'q2', predictedBp: 6000 },
            { subject: 'phys-s01', item: 'q3', predictedBp: 8000 },
          ],
        },
      },
    ],
  }),
  query({
    name: 'plan.list_class_predictions',
    context: 'C5',
    summary:
      'A teacher’s own predictions, newest first, each compared with what the class’s shared answers in its window [from, to) show (waiting while fewer than 5 learners answered; final once the window has ended), and their calibration: mean gap and bias. Only the teacher who predicted reads them; optionally one class’s, one lesson’s.',
    audiences: ['teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        lessonRef: str({ pattern: LESSON_REF_PATTERN }),
        limit: int({ minimum: 1, maximum: MAX_PREDICTIONS_LISTED }),
      },
      ['tenantId'],
    ),
    output: obj(
      {
        items: arr(obj({ prediction, outcome }, ['prediction', 'outcome'])),
        calibration: obj({ compared: COUNT, meanGapBp: BP, biasBp: int({ minimum: -10_000, maximum: 10_000 }), close: COUNT }, [
          'compared',
          'meanGapBp',
          'biasBp',
          'close',
        ]),
      },
      ['items'],
    ),
    errors: ['state.not_found'],
    runs: 'server',
    examples: [{ title: 'How close I was this month', audience: 'teacher', input: { tenantId: EXAMPLE_TENANT, classId: 'cl_abc123' } }],
  }),
];
