/**
 * Teacher development (context C18; plans TD0-BASE, docs/adr/062, and LX-TDX, docs/adr/063), on the server (noema-api):
 * rehearsals before a lesson, short simulations of teaching run by engines from a seed (they replay exactly), the
 * teacher's progress, diagnoses of virtual learners with a hidden misconception graded by the four criteria of
 * diagnostic competence, and private training suggestions from patterns in the teacher's own classes. Everything is the
 * teacher's own: no operation takes another person, and nobody else reads it; events carry ids only.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { PEDAGOGY_ID_PATTERN } from '../../pedagogy.ts';
import { LESSON_PLAN_ID_PATTERN } from '../../planning.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { LESSON_ID_PATTERN } from '../../lessons.ts';
import { CHOICE_PATTERN, LOG_KEY_PATTERN, MAX_TAGS, MISCONCEPTION_PATTERN } from '../../insight.ts';
import {
  ADVICE_ID_PATTERN,
  ADVISOR_HISTORY,
  HELD_BACK_REASONS,
  INSIGHT_COMPARISONS,
  INSIGHT_MEASURES,
  ISO_WEEK_PATTERN,
  MAX_REFLECTION_NOTE,
  MAX_TAUGHT_LESSON_DAYS,
  MAX_TAUGHT_LESSONS,
  REFLECTION_ID_PATTERN,
  REFLECTION_NEXT,
  REFLECTION_WENT,
  TRAINING_PATTERNS,
} from '../../tdev-reflection.ts';
import {
  AUDIENCES,
  CONVERSATION_PARTNERS,
  DIAGNOSTIC_CRITERIA,
  ENGINE_IDS,
  MAX_ACTIONS,
  MAX_REHEARSAL_SCENARIOS,
  MAX_REHEARSAL_TERMS,
  MAX_REHEARSAL_TITLE,
  MAX_SEED,
  PART_ID_PATTERN,
  REHEARSAL_ID_PATTERN,
  SCENARIO_ID_PATTERN,
  SIMULATION_ID_PATTERN,
  TDEV_LOCALES,
} from '../../tdev.ts';
import {
  BADGE_ID_PATTERN,
  MAX_COMMENT,
  MAX_EVIDENCE,
  MAX_FOCUS,
  MAX_FOUND_COLLEAGUES,
  MAX_SUBJECT,
  OBSERVATION_ID_PATTERN,
  OBSERVATION_KINDS,
  OBSERVATION_STATUSES,
  PRACTICE_GROUP_ID_PATTERN,
  PROGRESS_RECORD_ID_PATTERN,
  REVIEW_DAYS,
  RUBRIC_LEVELS,
  STUDY_ID_PATTERN,
  STUDY_KINDS,
} from '../../tdev-community.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const SIM_ID = str({ pattern: SIMULATION_ID_PATTERN });
const RH_ID = str({ pattern: REHEARSAL_ID_PATTERN });
const PLAN_ID = str({ pattern: LESSON_PLAN_ID_PATTERN });
const SCENARIO = str({ pattern: SCENARIO_ID_PATTERN });
const TERM = str({ pattern: PEDAGOGY_ID_PATTERN, maxLength: 80 });
const PART = str({ pattern: PART_ID_PATTERN });
const LOCALE = str({ enum: [...TDEV_LOCALES] });
const SEED = int({ minimum: 0, maximum: MAX_SEED });
const BP = int({ minimum: 0, maximum: 10_000 });
const COUNT = int({ minimum: 0 });
const FAILURE = str({ pattern: '^[a-z][a-z0-9_]{0,63}$' });
const SUGGESTION = str({ enum: [...TRAINING_PATTERNS] });
const AXIS = str({ pattern: '^[a-z][a-z0-9-]{1,79}$' });
/** a technique to learn: a catalogue term and the unit that teaches it (the catalogue axis it belongs to) */
const technique = obj({ term: TERM, unit: obj({ axis: AXIS, term: TERM }, ['axis', 'term']) }, ['term', 'unit']);

const result = obj({ criteria: obj(Object.fromEntries(DIAGNOSTIC_CRITERIA.map(c => [c, BP]))), total: BP }, ['total'], {
  description: 'Each criterion of the scenario 0 … 10 000, and their mean.',
});
// a dialogue's criteria are its own (ids of the scenario), a virtual class's and a practicum's their engine's: their
// scores are an open map
const anyResult = obj({ criteria: open('criterion → 0 … 10 000'), total: BP }, ['criteria', 'total']);
const simulation = obj(
  {
    id: SIM_ID,
    tenantId: TENANT_ID,
    rehearsalId: RH_ID,
    scenarioId: SCENARIO,
    scenarioVersion: str({ pattern: '^\\d+\\.\\d+\\.\\d+$' }),
    engine: str({ enum: [...ENGINE_IDS] }),
    seed: SEED,
    actions: arr(PART, { maxItems: MAX_ACTIONS }),
    status: str({ enum: ['running', 'completed'] }),
    result: anyResult,
    startedAt: WHEN,
    completedAt: WHEN,
    revision: int({ minimum: 1 }),
    view: open(
      'The run now, as its engine shows it in the language asked: dialogue@1 a situation and its moves; diagnosis@1 the probes, the learner’s answers and what the diagnosis asks; classroom@1 the room (seats on or off task, hands up, answers shown after a check, the noise), the segment and the menu of moves; practicum@1 the week, the three learners with their histories, what was found by asking and each week’s log, the questions and what a plan costs.',
    ),
    debrief: open(
      'Once the run is over: each step, what was best and why; for a diagnosis the hidden misconception and what each probe told apart; for a virtual class every learner’s hidden traits, each segment’s effects with their catalogue terms, the exit ticket and the criteria against the reference plays; for a practicum each learner’s model, hidden information (found when, used or not), units remembered at the end and every week.',
    ),
  },
  ['id', 'tenantId', 'scenarioId', 'scenarioVersion', 'engine', 'seed', 'actions', 'status', 'startedAt', 'revision', 'view'],
);
const rehearsal = obj(
  {
    id: RH_ID,
    tenantId: TENANT_ID,
    title: str({ minLength: 1, maxLength: MAX_REHEARSAL_TITLE }),
    planId: PLAN_ID,
    terms: arr(TERM, { maxItems: MAX_REHEARSAL_TERMS }),
    scenarios: arr(
      obj(
        {
          scenarioId: SCENARIO,
          title: str(),
          engine: str({ enum: [...ENGINE_IDS] }),
          minutes: COUNT,
          simulationId: SIM_ID,
          status: str({ enum: ['open', 'running', 'completed'] }),
          total: BP,
        },
        ['scenarioId', 'title', 'engine', 'minutes', 'status'],
      ),
      { maxItems: MAX_REHEARSAL_SCENARIOS },
    ),
    seed: SEED,
    createdAt: WHEN,
    completed: bool(),
  },
  ['id', 'tenantId', 'title', 'terms', 'scenarios', 'seed', 'createdAt', 'completed'],
);
const scenarioProgress = arr(
  obj({ scenarioId: SCENARIO, runs: COUNT, completed: COUNT, best: BP, last: BP, lastAt: WHEN }, ['scenarioId', 'runs', 'completed']),
);
const progress = obj(
  {
    completed: COUNT,
    rehearsals: COUNT,
    minutes: COUNT,
    terms: arr(TERM),
    scenarios: scenarioProgress,
  },
  ['completed', 'rehearsals', 'minutes', 'terms', 'scenarios'],
);
const unfinished = obj(
  {
    simulationId: SIM_ID,
    scenarioId: SCENARIO,
    title: str(),
    engine: str({ enum: [...ENGINE_IDS] }),
    step: COUNT,
    rehearsalId: RH_ID,
    updatedAt: WHEN,
  },
  ['simulationId', 'scenarioId', 'title', 'engine', 'step', 'updatedAt'],
  { description: 'A run not yet over, to continue.' },
);
const scenarioCard = obj(
  {
    id: SCENARIO,
    version: str(),
    engine: str({ enum: [...ENGINE_IDS] }),
    title: str(),
    summary: str(),
    terms: arr(TERM),
    minutes: COUNT,
    audience: str({
      enum: [...AUDIENCES],
      description: 'Whom it fits: class (a class teacher: the virtual class), tutor (the practicum), any.',
    }),
    partner: str({
      enum: [...CONVERSATION_PARTNERS],
      description: 'A difficult conversation (a dialogue@1 scenario): whom it is with. Absent: not a conversation.',
    }),
  },
  ['id', 'version', 'engine', 'title', 'summary', 'terms', 'minutes', 'audience'],
);

/* ── the teacher's progress and community (TD1-SIM, docs/adr/100) ─────────────────────────────────────────────────── */
const PERSON = str({ minLength: 1, maxLength: 200 });
const OBS_ID = str({ pattern: OBSERVATION_ID_PATTERN });
const GROUP_ID = str({ pattern: PRACTICE_GROUP_ID_PATTERN });
const CRITERION = str({ pattern: '^[a-z][a-z0-9-]{1,40}$' });
const LEVEL = int({ minimum: 1, maximum: RUBRIC_LEVELS });
const sourcesOut = obj(
  {
    runs: arr(SIM_ID, { description: 'counted runs (each scenario and seed once) of scenarios that name the unit' }),
    plans: arr(PLAN_ID, { description: 'your published lesson plans that name it' }),
    studies: arr(str({ pattern: STUDY_ID_PATTERN }), { description: 'your study entries of it (learned, reviewed)' }),
  },
  ['runs', 'plans', 'studies'],
);
const recordMeta = {
  recordId: str({ pattern: PROGRESS_RECORD_ID_PATTERN }),
  engine: str({ description: 'the engine version that computed the record' }),
  computedAt: WHEN,
  through: WHEN,
};
const reviewStep = obj(
  {
    step: int({ minimum: 1, maximum: REVIEW_DAYS.length }),
    day: int({ enum: [...REVIEW_DAYS] }),
    dueAt: WHEN,
    doneAt: WHEN,
  },
  ['step', 'day'],
  { description: 'A step of the spaced review: due at the start of its UTC day; absent dueAt while an earlier step is open.' },
);
const unitOut = obj(
  {
    unit: TERM,
    name: str({ description: 'the term’s name in the language asked (its id when the catalogue has none)' }),
    learnedAt: WHEN,
    practised: COUNT,
    applied: COUNT,
    reviewed: int({ minimum: 0, maximum: REVIEW_DAYS.length }),
    steps: arr(reviewStep, { maxItems: REVIEW_DAYS.length }),
    nextReviewAt: WHEN,
    due: bool({ description: 'its next review is due now' }),
    badgeId: str({ pattern: BADGE_ID_PATTERN }),
    ...recordMeta,
    sources: sourcesOut,
  },
  ['unit', 'name', 'practised', 'applied', 'reviewed', 'steps', 'due', 'recordId', 'engine', 'computedAt', 'through', 'sources'],
  { description: 'A training unit (a catalogue term) as a derived record: counts and dates, never a score.' },
);
const badgeOut = obj(
  {
    id: str({ pattern: BADGE_ID_PATTERN }),
    unit: TERM,
    name: str(),
    criteria: str({ description: 'the version of the badge’s criteria' }),
    issuedAt: WHEN,
    credential: open('The unsigned Open Badges 3.0 AchievementCredential (C1-CRED signs and offers it).'),
  },
  ['id', 'unit', 'name', 'criteria', 'issuedAt', 'credential'],
);
const progressRecordOut = obj(
  { ...recordMeta, state: open('the record’s state: counts, dates and the review steps'), sources: sourcesOut },
  ['recordId', 'engine', 'computedAt', 'through', 'state', 'sources'],
);
const noteOut = obj(
  {
    criterion: CRITERION,
    label: str(),
    level: LEVEL,
    levelName: str(),
    descriptor: str({ description: 'the rubric’s descriptor of that level (absent when the rubric moved to another version)' }),
    evidence: str({ maxLength: MAX_EVIDENCE }),
  },
  ['criterion', 'label', 'level', 'levelName', 'evidence'],
);
const observationOut = obj(
  {
    id: OBS_ID,
    tenantId: TENANT_ID,
    role: str({ enum: ['observed', 'observer'], description: 'what the reader is in it' }),
    personId: PERSON,
    personName: str(),
    observerId: PERSON,
    observerName: str(),
    kind: str({ enum: [...OBSERVATION_KINDS] }),
    classId: str({ pattern: CLASS_ID_PATTERN }),
    lessonAt: WHEN,
    classTitle: str({ description: 'the class’s title, copied when asked' }),
    planId: PLAN_ID,
    planTitle: str({ description: 'the plan’s title, copied when asked' }),
    focus: arr(obj({ criterion: CRITERION, label: str(), summary: str() }, ['criterion', 'label', 'summary']), { maxItems: MAX_FOCUS }),
    rubric: str(),
    rubricVersion: str(),
    status: str({ enum: [...OBSERVATION_STATUSES] }),
    notes: arr(noteOut, { maxItems: MAX_FOCUS }),
    comment: str({ maxLength: MAX_COMMENT }),
    requestedAt: WHEN,
    answeredAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'role', 'personId', 'observerId', 'kind', 'focus', 'rubric', 'rubricVersion', 'status', 'requestedAt', 'revision'],
  { description: 'A peer observation, read only by the teacher observed and the observer. No overall score.' },
);
const rubricOut = obj(
  {
    id: str(),
    version: str(),
    title: str(),
    levels: arr(str(), { minItems: RUBRIC_LEVELS, maxItems: RUBRIC_LEVELS }),
    criteria: arr(
      obj(
        {
          id: CRITERION,
          label: str(),
          summary: str(),
          terms: arr(TERM),
          levels: arr(str(), { minItems: RUBRIC_LEVELS, maxItems: RUBRIC_LEVELS }),
        },
        ['id', 'label', 'summary', 'terms', 'levels'],
      ),
    ),
  },
  ['id', 'version', 'title', 'levels', 'criteria'],
  { description: 'The common rubric in the language asked: four descriptive levels per criterion.' },
);
const colleagueOut = obj({ personId: PERSON, displayName: str() }, ['personId']);
const groupOut = obj(
  {
    id: GROUP_ID,
    subject: str({ maxLength: MAX_SUBJECT }),
    createdAt: WHEN,
    mine: bool({ description: 'you are in it' }),
    members: arr(obj({ personId: PERSON, displayName: str(), joinedAt: WHEN }, ['personId', 'joinedAt'])),
  },
  ['id', 'subject', 'createdAt', 'mine', 'members'],
  { description: 'A practice group: who is in it, nothing of their training.' },
);
const ids = { tenantId: TENANT_ID, simulationId: SIM_ID };

/* ── reflection with data and the teacher's advisor (TD1-SIM, docs/adr/099) ── */
const REFLECTION_ID = str({ pattern: REFLECTION_ID_PATTERN });
const BP_SIGNED = int({ minimum: -10_000, maximum: 10_000 });
const RANGE = arr(BP, { minItems: 2, maxItems: 2, description: '95 % interval, basis points' });
const reflection = obj(
  {
    id: REFLECTION_ID,
    tenantId: TENANT_ID,
    classId: str({ pattern: CLASS_ID_PATTERN }),
    lessonId: str({ pattern: LESSON_ID_PATTERN }),
    planId: PLAN_ID,
    taughtAt: WHEN,
    subject: str({ pattern: LOG_KEY_PATTERN }),
    terms: arr(TERM),
    went: str({ enum: [...REFLECTION_WENT] }),
    next: str({ enum: [...REFLECTION_NEXT] }),
    note: str({ minLength: 1, maxLength: MAX_REFLECTION_NOTE, description: 'your private note: yours alone' }),
    createdAt: WHEN,
    updatedAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'taughtAt', 'terms', 'went', 'next', 'createdAt', 'updatedAt', 'revision'],
);
const wentCounts = obj(Object.fromEntries(REFLECTION_WENT.map(w => [w, COUNT])), [...REFLECTION_WENT]);
const nextCounts = obj(Object.fromEntries(REFLECTION_NEXT.map(w => [w, COUNT])), [...REFLECTION_NEXT]);
const taps = obj({ lessons: COUNT, went: wentCounts, next: nextCounts }, ['lessons', 'went', 'next'], {
  description: 'your taps: how many lessons, how they went, what you will do next time',
});
const side = obj(
  {
    lessons: COUNT,
    counted: COUNT,
    learners: COUNT,
    n: COUNT,
    rate: BP,
    range: RANGE,
  },
  ['lessons', 'counted', 'learners', 'n'],
  {
    description:
      'One side of the comparison: its lessons (and those counted, over at least 5 learners), learner-lessons, answers or learners (n), the share and its 95 % Wilson interval.',
  },
);
const optionTag = obj(
  {
    subject: str({ pattern: LOG_KEY_PATTERN }),
    item: str({ pattern: LOG_KEY_PATTERN }),
    choice: str({ pattern: CHOICE_PATTERN }),
    misconception: str({ pattern: MISCONCEPTION_PATTERN }),
    failure: FAILURE,
  },
  ['item', 'choice'],
);

export const TDEV_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'tdev.start_rehearsal',
    context: 'C18',
    summary:
      'Rehearse a lesson before teaching it: one of the lesson plans you may read (its title and its pedagogy’s terms are taken from it, and you walk through its phases), or a lesson named by its title and the pedagogy catalogue’s terms it uses; get up to four short simulations that practise them (dialogues and diagnoses; with no term shared, one of each kind; a virtual class’s lesson and a practicum are played on their own). For the teacher alone.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        planId: PLAN_ID,
        title: str({ minLength: 1, maxLength: MAX_REHEARSAL_TITLE }),
        terms: arr(TERM, { maxItems: MAX_REHEARSAL_TERMS }),
        seed: SEED,
        locale: LOCALE,
      },
      ['tenantId'],
      { description: 'A planId, or a title (with the terms); with both, the title and terms given replace the plan’s.' },
    ),
    output: rehearsal,
    emits: ['RehearsalStarted'],
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tdev.start_simulation', 'tdev.get_rehearsal'],
    examples: [
      {
        title: 'A lesson with a warm-up and a prediction',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', title: 'Falling bodies', terms: ['retrieval-warm-up', 'predict-observe-explain'] },
      },
      { title: 'Rehearse my lesson plan', audience: 'teacher', input: { tenantId: 'tn_abc123', planId: 'lp_abc123' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'tdev.get_rehearsal',
    context: 'C18',
    summary:
      'One of your rehearsals with the state of each of its simulations, or (without an id) your latest rehearsals; with your progress in training (runs completed, rehearsals, minutes, terms practised, best and last score per scenario), your runs not yet over (the latest first) and the scenarios there are. Only you read it.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, rehearsalId: RH_ID, locale: LOCALE }, ['tenantId']),
    output: obj({ rehearsal, rehearsals: arr(rehearsal), progress, unfinished: arr(unfinished), scenarios: arr(scenarioCard) }, [
      'progress',
      'unfinished',
      'scenarios',
    ]),
    errors: ['state.not_found'],
    nextActions: ['tdev.start_simulation', 'tdev.start_rehearsal'],
    examples: [{ title: 'My training', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'tdev.start_simulation',
    context: 'C18',
    summary:
      'Start a short simulation of a scenario, from a seed (given, or drawn): the same seed and the same actions always give the same run. Optionally as part of one of your rehearsals. Answers the first view in the language asked.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, scenarioId: SCENARIO, seed: SEED, rehearsalId: RH_ID, locale: LOCALE }, ['tenantId', 'scenarioId']),
    output: simulation,
    emits: ['SimulationStarted'],
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tdev.act', 'tdev.get_simulation_view'],
    examples: [
      {
        title: 'Silence after a question, seed 7',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', scenarioId: 'wait-time', seed: 7 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tdev.act',
    context: 'C18',
    summary:
      'Take one action in a running simulation: a teaching move of the beat (dialogue@1), an exercise of the bank asked as a probe (diagnosis@1), a move of the virtual class’s menu for the segment, with its target after `--` when it has one (classroom@1: `cold-call--s07`, `proximity--t3`), or a week’s plan for the three learners (practicum@1: content n r s x, feedback e c v o, question 0–9, per learner, joined by `-`: `ne1-rc0-xo0`). Answers the next view, with what happened.',
    audiences: ['teacher', 'admin'],
    input: obj({ ...ids, choice: PART, expectedRevision: int({ minimum: 1 }), locale: LOCALE }, ['tenantId', 'simulationId', 'choice']),
    output: simulation,
    emits: ['SimulationActionTaken'],
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    nextActions: ['tdev.act', 'tdev.complete_episode', 'tdev.submit_diagnosis'],
    examples: [
      { title: 'Wait a little longer', audience: 'teacher', input: { tenantId: 'tn_abc123', simulationId: 'sim_abc123', choice: 'wait' } },
    ],
    runs: 'server',
    idempotent: false,
    // If-Match and the SDK's concurrency apply (phase-3 review S1-19)
    expectedRevision: true,
  }),
  query({
    name: 'tdev.get_simulation_view',
    context: 'C18',
    summary:
      'One of your simulations as it stands, in the language asked; once it is over, with its result and its debrief. Only you read it.',
    audiences: ['teacher', 'admin'],
    input: obj({ ...ids, locale: LOCALE }, ['tenantId', 'simulationId']),
    output: simulation,
    errors: ['state.not_found'],
    nextActions: ['tdev.act', 'tdev.complete_episode', 'tdev.replay'],
    examples: [{ title: 'Where was I?', audience: 'teacher', input: { tenantId: 'tn_abc123', simulationId: 'sim_abc123', locale: 'el' } }],
    runs: 'server',
  }),
  command({
    name: 'tdev.complete_episode',
    context: 'C18',
    summary:
      'End a simulation whose last step is played — a dialogue’s last beat, a virtual class’s last segment, a practicum’s twelfth week: its criteria are scored (0 … 10 000; a dialogue from the moves chosen, a virtual class and a practicum against the engine’s reference plays of the same seed) and it gets its debrief. A diagnosis ends with tdev.submit_diagnosis instead.',
    audiences: ['teacher', 'admin'],
    input: obj({ ...ids, locale: LOCALE }, ['tenantId', 'simulationId']),
    output: simulation,
    emits: ['SimulationCompleted', 'RehearsalCompleted', 'CredentialIssued'],
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tdev.replay', 'tdev.get_rehearsal'],
    examples: [{ title: 'Done', audience: 'teacher', input: { tenantId: 'tn_abc123', simulationId: 'sim_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'tdev.replay',
    context: 'C18',
    summary:
      'Play one of your simulations again from its seed and its actions, step by step, and check that it gives the same views and the same result (deterministic replay). Changes nothing.',
    audiences: ['teacher', 'admin'],
    input: obj({ ...ids, locale: LOCALE }, ['tenantId', 'simulationId']),
    output: obj(
      {
        simulationId: SIM_ID,
        seed: SEED,
        steps: arr(open('the view after each action, the first before any'), { maxItems: MAX_ACTIONS + 1 }),
        result: anyResult,
        same: bool({ description: 'the replay gives the stored result' }),
      },
      ['simulationId', 'seed', 'steps', 'same'],
    ),
    emits: ['SimulationReplayed'],
    errors: ['state.not_found'],
    examples: [{ title: 'Watch it again', audience: 'teacher', input: { tenantId: 'tn_abc123', simulationId: 'sim_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'tdev.submit_diagnosis',
    context: 'C18',
    summary:
      'End a diagnosis of a virtual learner: your hypothesis (a misconception of the library, or none), the error reconstructed (what the learner would answer on the exercises kept back, and optionally the failure subtype of the error ontology behind it) and your judgements of which exercises tell which hypotheses apart. Graded by the four criteria of diagnostic competence — accuracy, probing (what your probes discriminate, so any good probe earns it), reconstruction and assessment of assessment — each 0 … 10 000, with the debrief. Only you see it.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        ...ids,
        hypothesis: PART,
        predictions: arr(int({ minimum: 0, maximum: 20 }), { maxItems: 20 }),
        failure: FAILURE,
        judgements: arr(bool(), { maxItems: 20 }),
        locale: LOCALE,
      },
      ['tenantId', 'simulationId', 'hypothesis', 'predictions', 'judgements'],
    ),
    output: simulation,
    emits: ['DiagnosisSubmitted', 'RehearsalCompleted', 'CredentialIssued'],
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tdev.get_diagnostic_profile', 'tdev.replay'],
    examples: [
      {
        title: 'Longer is larger',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          simulationId: 'sim_abc123',
          hypothesis: 'longer-is-larger',
          predictions: [1, 0],
          failure: 'proactive_interference',
          judgements: [true, false, true],
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'tdev.get_diagnostic_profile',
    context: 'C18',
    summary:
      'Your diagnostic competence over the diagnoses you made: per criterion (accuracy, probing, reconstruction, assessment) the mean, the mean of the latest three and the latest, and the weakest. Only you read it; nobody else can ask for it.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      {
        diagnoses: COUNT,
        criteria: arr(obj({ criterion: str({ enum: [...DIAGNOSTIC_CRITERIA] }), mean: BP, recent: BP, latest: BP }, ['criterion'])),
        weakest: str({ enum: [...DIAGNOSTIC_CRITERIA] }),
        last: result,
      },
      ['diagnoses', 'criteria'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tdev.get_training_suggestions', 'tdev.start_simulation'],
    examples: [{ title: 'How do I diagnose?', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'tdev.get_training_suggestions',
    context: 'C18',
    summary:
      'Private suggestions for your own training, from patterns in the classes you teach (the class picture as you may read it, cells under five learners held back) and from your own training: each names the pattern by its code, how many of your classes and cells show it, and scenarios and catalogue terms to practise. Worked out for you alone when you ask; never stored, never shown to anyone else (no head teacher, no manager).',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, locale: LOCALE }, ['tenantId']),
    output: obj(
      {
        suggestions: arr(
          obj(
            {
              code: SUGGESTION,
              scenarios: arr(obj({ id: SCENARIO, title: str() }, ['id', 'title'])),
              terms: arr(TERM),
              technique,
              classes: COUNT,
              cells: COUNT,
              evidence: COUNT,
            },
            ['code', 'scenarios', 'terms', 'classes', 'cells', 'evidence'],
          ),
        ),
        classes: COUNT,
      },
      ['suggestions', 'classes'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tdev.start_simulation', 'tdev.start_rehearsal'],
    examples: [{ title: 'What should I practise?', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'tdev.record_reflection',
    context: 'C18',
    summary:
      'After a lesson, two taps — how it went (as planned, partly, not as planned) and what you will do next time (keep, adjust, change) — and an optional private note (up to 500 characters; yours alone, never in an event, an audit entry or a log). On a lesson of a class you teach (its attendance lesson), on a lesson plan you made or one of a class you teach, or both; the plan’s pedagogy terms and subject are kept with it. One per lesson: recording again replaces yours (its revision moves on; give expectedRevision to be sure you replace the one you read). Only you read it.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        lessonId: str({ pattern: LESSON_ID_PATTERN }),
        planId: PLAN_ID,
        taughtAt: WHEN,
        went: str({ enum: [...REFLECTION_WENT] }),
        next: str({ enum: [...REFLECTION_NEXT] }),
        note: str({ maxLength: MAX_REFLECTION_NOTE, description: 'empty: no note' }),
        expectedRevision: int({ minimum: 1 }),
      },
      ['tenantId', 'went', 'next'],
      { description: 'A lessonId, a planId or both; taughtAt only without a lesson (default: now).' },
    ),
    output: reflection,
    emits: ['ReflectionRecorded'],
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    nextActions: ['tdev.get_insights', 'tdev.get_weekly_suggestion'],
    examples: [
      {
        title: 'Partly; adjust next time',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          lessonId: 'al_abc123',
          planId: 'lp_abc123',
          went: 'partly',
          next: 'adjust',
          note: 'The warm-up ran long.',
        },
      },
    ],
    runs: 'server',
    expectedRevision: true,
  }),
  query({
    name: 'tdev.list_taught_lessons',
    context: 'C18',
    summary:
      'The lessons you taught lately, to reflect on: the lessons of the classes you teach (their attendance lessons) that started in the last days (14 unless given, at most 31) and before now, the newest first, each with its class and, once you reflected on it, your reflection. Only lessons of classes you teach; only you read your reflections.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, days: int({ minimum: 1, maximum: MAX_TAUGHT_LESSON_DAYS }) }, ['tenantId']),
    output: obj(
      {
        from: WHEN,
        lessons: arr(
          obj(
            {
              lessonId: str({ pattern: LESSON_ID_PATTERN }),
              classId: str({ pattern: CLASS_ID_PATTERN }),
              classTitle: str(),
              title: str(),
              startsAt: WHEN,
              reflection,
            },
            ['lessonId', 'classId', 'classTitle', 'startsAt'],
          ),
          { maxItems: MAX_TAUGHT_LESSONS },
        ),
      },
      ['from', 'lessons'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tdev.record_reflection'],
    examples: [{ title: 'What can I reflect on?', audience: 'teacher', input: { tenantId: 'tn_abc123', days: 1 } }],
    runs: 'server',
  }),
  query({
    name: 'tdev.get_insights',
    context: 'C18',
    summary:
      'For the lessons you reflected on in the classes you teach (the last 26 weeks): each pedagogy term of their plans against what happened afterwards in the class — retention at about 7 days (the share right of each learner’s first answer to the lesson’s items 5 to 10 days later), errors (the share wrong of the first answers on the lesson’s day; with the pack’s option tags, their failure subtypes) and engagement (the share of the class’s learners who answered in the week after) — the lessons with the term against those without, each side with its sample and 95 % interval and the difference with its interval. An indication, not a cause: nothing is shown when a side has fewer than 2 lessons counted over at least 5 learners (heldBack says why). With your own taps alongside. Worked out when you ask; never stored; only you read it.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, tags: arr(optionTag, { maxItems: MAX_TAGS }), locale: LOCALE }, ['tenantId']),
    output: obj(
      {
        notice: str({ description: 'the i18n key of the words every indication carries: an indication, not a cause' }),
        classes: COUNT,
        lessons: COUNT,
        from: WHEN,
        cut: bool({ description: 'a class had more answers than one read takes: the newest were kept' }),
        indications: arr(
          obj(
            {
              term: TERM,
              measure: str({ enum: [...INSIGHT_MEASURES] }),
              comparison: str({ enum: [...INSIGHT_COMPARISONS] }),
              shown: bool(),
              with: side,
              without: side,
              difference: BP_SIGNED,
              differenceRange: arr(BP_SIGNED, { minItems: 2, maxItems: 2 }),
              heldBack: str({ enum: [...HELD_BACK_REASONS] }),
              notice: str(),
            },
            ['term', 'measure', 'comparison', 'shown', 'with', 'without', 'notice'],
          ),
        ),
        errorTags: arr(obj({ failure: FAILURE, family: str(), learners: COUNT, answers: COUNT }, ['failure', 'learners', 'answers'])),
        hiddenTags: COUNT,
        reflections: obj(
          {
            taps,
            byTerm: arr(obj({ term: TERM, lessons: COUNT, went: wentCounts, next: nextCounts }, ['term', 'lessons', 'went', 'next'])),
            recent: arr(reflection, { maxItems: 10 }),
          },
          ['taps', 'byTerm', 'recent'],
        ),
      },
      ['notice', 'classes', 'lessons', 'from', 'cut', 'indications', 'errorTags', 'hiddenTags', 'reflections'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tdev.record_reflection', 'tdev.get_weekly_suggestion'],
    examples: [{ title: 'What did my choices go with?', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'tdev.get_weekly_suggestion',
    context: 'C18',
    summary:
      'Your advisor’s one technique for this ISO week (Monday to Sunday in your tenant’s time zone, UTC when it has none): the pattern in your own data that led to it and how much evidence shows it, the catalogue term and the unit that teaches it, and a scenario to practise it. The same all week: it is kept once made, from data up to the week’s start. The advisor proposes and never grades you: no score, rank or grade, and it changes nothing (it runs observe-only). With how often its earlier suggestions were taken up — a measure of the advisor, not of you. Only you read it.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, locale: LOCALE }, ['tenantId']),
    output: obj(
      {
        week: str({ pattern: ISO_WEEK_PATTERN }),
        timeZone: str(),
        weekStart: WHEN,
        weekEnd: WHEN,
        suggestion: obj(
          {
            id: str({ pattern: ADVICE_ID_PATTERN }),
            pattern: SUGGESTION,
            reason: obj(
              { code: SUGGESTION, key: str(), evidence: obj({ size: int({ minimum: 1 }), classes: COUNT }, ['size', 'classes']) },
              ['code', 'key', 'evidence'],
            ),
            technique,
            scenario: obj({ id: SCENARIO, title: str(), minutes: COUNT }, ['id', 'title', 'minutes']),
            evidenceIds: arr(str({ pattern: '^[a-z]{2,4}_[A-Za-z0-9_-]{6,64}$' }), { maxItems: 50 }),
            engineVersion: str({ pattern: '^advisor@\\d+\\.\\d+\\.\\d+$' }),
            decision: obj(
              {
                id: str(),
                agent: str(),
                version: str(),
                rollout: str({ enum: ['observe_only', 'soft_block', 'hard_block'] }),
                status: str({ enum: ['applied', 'observed', 'deferred', 'rejected'] }),
                outcome: obj({ measure: str(), due: str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }) }, ['measure', 'due']),
              },
              ['id', 'agent', 'version', 'rollout', 'status', 'outcome'],
            ),
            createdAt: WHEN,
          },
          ['id', 'pattern', 'reason', 'technique', 'scenario', 'evidenceIds', 'engineVersion', 'decision', 'createdAt'],
        ),
        none: str({ enum: ['no_pattern'], description: 'why there is no suggestion this week' }),
        history: arr(
          obj(
            {
              week: str({ pattern: ISO_WEEK_PATTERN }),
              weekStart: WHEN,
              pattern: SUGGESTION,
              technique,
              scenario: obj({ id: SCENARIO, title: str(), minutes: COUNT }, ['id', 'title', 'minutes']),
              outcome: str({
                enum: ['taken_up', 'not_taken_up', 'open'],
                description: 'whether the technique was practised or planned within 14 days of its week; open until then',
              }),
              due: str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'the day the outcome is measured' }),
            },
            ['week', 'weekStart', 'pattern', 'technique', 'scenario', 'outcome', 'due'],
          ),
          { maxItems: ADVISOR_HISTORY, description: 'the earlier weeks’ suggestions, the newest first (this week’s is `suggestion`)' },
        ),
        advisor: obj(
          { agent: str(), version: str(), rollout: str(), measured: COUNT, followed: COUNT },
          ['agent', 'version', 'rollout', 'measured', 'followed'],
          {
            description:
              'The outcome loop: of the advisor’s suggestions measured, how many were followed by practice or planning with the term within 14 days.',
          },
        ),
      },
      ['week', 'timeZone', 'weekStart', 'weekEnd', 'history', 'advisor'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tdev.start_simulation', 'tdev.start_rehearsal'],
    examples: [{ title: 'This week’s technique', audience: 'teacher', input: { tenantId: 'tn_abc123', locale: 'el' } }],
    runs: 'server',
  }),
  query({
    name: 'tdev.get_progress',
    context: 'C18',
    summary:
      'Your progress in training as derived records: per training unit (a term of the pedagogy catalogue) whether you learned it, how many counted simulations practised it, how many of your published lesson plans apply it and its spaced review (1, 3, 7, 16 and 35 days), with the units due for review; the overall progress of your simulations; your badges. Each record says the engine version that computed it, when, and the runs, plans and study entries it came from; records are recomputed when the engine changes or new data exists, the earlier ones kept as history (`unit` asks for one unit’s). Never a score of you, no ranking; only you read it.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, unit: TERM, locale: LOCALE }, ['tenantId']),
    output: obj(
      {
        engine: str(),
        refreshedAt: WHEN,
        overall: obj({ ...recordMeta, completed: COUNT, minutes: COUNT, terms: arr(TERM), scenarios: scenarioProgress }, [
          'recordId',
          'engine',
          'computedAt',
          'through',
          'completed',
          'minutes',
          'terms',
          'scenarios',
        ]),
        units: arr(unitOut),
        due: arr(obj({ unit: TERM, name: str(), dueAt: WHEN }, ['unit', 'name', 'dueAt']), {
          description: 'the units due for review now, the earliest first',
        }),
        badges: arr(badgeOut),
        history: arr(progressRecordOut, { description: 'with `unit`: its records, the newest first' }),
      },
      ['engine', 'refreshedAt', 'overall', 'units', 'due', 'badges'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tdev.record_study', 'tdev.start_simulation'],
    examples: [
      { title: 'My progress', audience: 'teacher', input: { tenantId: 'tn_abc123' } },
      { title: 'How wait time came along', audience: 'teacher', input: { tenantId: 'tn_abc123', unit: 'wait-time', locale: 'el' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'tdev.record_study',
    context: 'C18',
    summary:
      'Record that you studied a training unit (a term of the pedagogy catalogue: `learned`) or reviewed it (`reviewed`). A review done when its step is due moves the spaced review on (1, 3, 7, 16, 35 days after learning). When the unit’s badge criteria are met (learned, practised in at least two counted simulations, the first review done) its badge is issued. Answers the unit’s record. Only you read it.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, unit: TERM, kind: str({ enum: [...STUDY_KINDS] }), locale: LOCALE }, ['tenantId', 'unit', 'kind']),
    output: obj({ studyId: str({ pattern: STUDY_ID_PATTERN }), unit: unitOut, badge: badgeOut }, ['studyId', 'unit']),
    emits: ['TrainingUnitStudied', 'CredentialIssued'],
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tdev.get_progress', 'tdev.start_simulation'],
    examples: [
      { title: 'I studied wait time', audience: 'teacher', input: { tenantId: 'tn_abc123', unit: 'wait-time', kind: 'learned' } },
      { title: 'I reviewed it', audience: 'teacher', input: { tenantId: 'tn_abc123', unit: 'wait-time', kind: 'reviewed' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'tdev.request_observation',
    context: 'C18',
    summary:
      'Ask a colleague (a teacher, admin or owner of the tenant; `peer`) or a mentor (`mentor`) to observe one of your lessons with the common rubric: optionally a lesson of a class you teach (`classId` and when it starts, `lessonAt`: a meeting of its timetable, or any time within 400 days of today) or a lesson plan (one you made or of a class you teach; not a discarded one; of the lesson’s class when a lesson is named too), and the rubric’s criteria to look at (all of them when none are named). The class’s and the plan’s titles are copied for the observer. The observer is told. Only the two of you read the observation.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        observerId: PERSON,
        kind: str({ enum: [...OBSERVATION_KINDS] }),
        classId: str({ pattern: CLASS_ID_PATTERN }),
        lessonAt: WHEN,
        planId: PLAN_ID,
        focus: arr(CRITERION, { maxItems: MAX_FOCUS }),
        locale: LOCALE,
      },
      ['tenantId', 'observerId', 'kind'],
    ),
    output: observationOut,
    emits: ['ObservationRequested'],
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tdev.list_observations'],
    examples: [
      {
        title: 'Watch my feedback and my class’s climate',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', observerId: 'p_colleague', kind: 'peer', focus: ['feedback', 'climate'] },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'tdev.submit_observation',
    context: 'C18',
    summary:
      'As the observer, answer an observation asked of you: per criterion of its focus a level of the common rubric (1 … 4, each with its descriptor) and what you saw, and a free comment; or decline it (`decline`). Once. No overall score. Only you and the teacher observed read it; they are told.',
    audiences: ['teacher', 'admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        observationId: OBS_ID,
        decline: bool(),
        notes: arr(
          obj({ criterion: CRITERION, level: LEVEL, evidence: str({ minLength: 1, maxLength: MAX_EVIDENCE }) }, [
            'criterion',
            'level',
            'evidence',
          ]),
          {
            maxItems: MAX_FOCUS,
          },
        ),
        comment: str({ maxLength: MAX_COMMENT }),
        expectedRevision: int({ minimum: 1 }),
        locale: LOCALE,
      },
      ['tenantId', 'observationId'],
    ),
    output: observationOut,
    emits: ['ObservationSubmitted', 'ObservationDeclined'],
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    nextActions: ['tdev.list_observations'],
    examples: [
      {
        title: 'What I saw',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          observationId: 'tob_abc123',
          notes: [{ criterion: 'feedback', level: 3, evidence: 'Each pair heard what to fix next.' }],
          comment: 'Thank you for having me.',
        },
      },
      { title: 'I cannot this time', audience: 'teacher', input: { tenantId: 'tn_abc123', observationId: 'tob_abc123', decline: true } },
    ],
    runs: 'server',
    idempotent: false,
    expectedRevision: true,
  }),
  query({
    name: 'tdev.list_observations',
    context: 'C18',
    summary:
      'The observations you asked for and those asked of you (the latest first), the common rubric in your language, and colleagues from your practice groups to ask. Only the two people of an observation read it; nobody else, no manager.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, locale: LOCALE }, ['tenantId']),
    output: obj({ asked: arr(observationOut), askedOfMe: arr(observationOut), rubric: rubricOut, suggested: arr(colleagueOut) }, [
      'asked',
      'askedOfMe',
      'rubric',
      'suggested',
    ]),
    errors: ['state.not_found'],
    nextActions: ['tdev.request_observation', 'tdev.submit_observation'],
    examples: [{ title: 'My observations', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'tdev.find_colleagues',
    context: 'C18',
    summary:
      'Colleagues of the tenant’s teaching staff (owners, admins, teachers) whose name holds the text asked, to ask one of them to observe a lesson: their names only, nothing of their training; you are left out.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, q: str({ minLength: 2, maxLength: 80 }) }, ['tenantId', 'q']),
    output: obj({ colleagues: arr(colleagueOut, { maxItems: MAX_FOUND_COLLEAGUES }) }, ['colleagues']),
    errors: ['state.not_found'],
    nextActions: ['tdev.request_observation'],
    examples: [{ title: 'Find Maria', audience: 'teacher', input: { tenantId: 'tn_abc123', q: 'maria' } }],
    runs: 'server',
  }),
  command({
    name: 'tdev.join_practice_group',
    context: 'C18',
    summary:
      'Join the tenant’s practice group for a subject (one of the tenant’s subjects, or your own label; the same subject written another way is the same group, made by its first member). Its members see who is in it, never anything of each other’s training.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, subject: str({ minLength: 1, maxLength: MAX_SUBJECT }) }, ['tenantId', 'subject']),
    output: obj({ group: groupOut, joined: bool({ description: 'false: you were in it already' }) }, ['group', 'joined']),
    emits: ['PracticeGroupJoined'],
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['tdev.list_practice_groups', 'tdev.request_observation'],
    examples: [{ title: 'Physics teachers', audience: 'teacher', input: { tenantId: 'tn_abc123', subject: 'Physics' } }],
    runs: 'server',
  }),
  command({
    name: 'tdev.leave_practice_group',
    context: 'C18',
    summary: 'Leave a practice group. The group stays for its other members.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID, groupId: GROUP_ID }, ['tenantId', 'groupId']),
    output: obj({ groupId: GROUP_ID, left: bool({ description: 'false: you were not in it' }) }, ['groupId', 'left']),
    emits: ['PracticeGroupLeft'],
    errors: ['state.not_found'],
    nextActions: ['tdev.list_practice_groups'],
    examples: [{ title: 'Leave', audience: 'teacher', input: { tenantId: 'tn_abc123', groupId: 'tpg_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'tdev.list_practice_groups',
    context: 'C18',
    summary:
      'The tenant’s practice groups by subject, who is in each and whether you are, and the tenant’s subjects (its settings) to start one. Nothing of anyone’s training.',
    audiences: ['teacher', 'admin'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ groups: arr(groupOut), subjects: arr(str()) }, ['groups', 'subjects']),
    errors: ['state.not_found'],
    nextActions: ['tdev.join_practice_group', 'tdev.leave_practice_group'],
    examples: [{ title: 'Practice groups', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
];
