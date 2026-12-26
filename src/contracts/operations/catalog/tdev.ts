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
  HELD_BACK_REASONS,
  INSIGHT_COMPARISONS,
  INSIGHT_MEASURES,
  ISO_WEEK_PATTERN,
  MAX_REFLECTION_NOTE,
  REFLECTION_ID_PATTERN,
  REFLECTION_NEXT,
  REFLECTION_WENT,
  TRAINING_PATTERNS,
} from '../../tdev-reflection.ts';
import {
  AUDIENCES,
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
const progress = obj(
  {
    completed: COUNT,
    rehearsals: COUNT,
    minutes: COUNT,
    terms: arr(TERM),
    scenarios: arr(
      obj({ scenarioId: SCENARIO, runs: COUNT, completed: COUNT, best: BP, last: BP, lastAt: WHEN }, ['scenarioId', 'runs', 'completed']),
    ),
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
  },
  ['id', 'version', 'engine', 'title', 'summary', 'terms', 'minutes', 'audience'],
);
const ids = { tenantId: TENANT_ID, simulationId: SIM_ID };

/* ── reflection with data and the teacher's advisor (TD1-SIM, docs/adr/093) ── */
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
  { description: 'One side of the comparison: its lessons (and those counted, over at least 5 learners), learner-lessons, answers or learners (n), the share and its 95 % Wilson interval.' },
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
    emits: ['SimulationCompleted', 'RehearsalCompleted'],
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
    emits: ['DiagnosisSubmitted', 'RehearsalCompleted'],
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
        input: { tenantId: 'tn_abc123', lessonId: 'al_abc123', planId: 'lp_abc123', went: 'partly', next: 'adjust', note: 'The warm-up ran long.' },
      },
    ],
    runs: 'server',
    expectedRevision: true,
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
        advisor: obj(
          { agent: str(), version: str(), rollout: str(), measured: COUNT, followed: COUNT },
          ['agent', 'version', 'rollout', 'measured', 'followed'],
          { description: 'The outcome loop: of the advisor’s suggestions measured, how many were followed by practice or planning with the term within 14 days.' },
        ),
      },
      ['week', 'timeZone', 'weekStart', 'weekEnd', 'advisor'],
    ),
    errors: ['state.not_found'],
    nextActions: ['tdev.start_simulation', 'tdev.start_rehearsal'],
    examples: [{ title: 'This week’s technique', audience: 'teacher', input: { tenantId: 'tn_abc123', locale: 'el' } }],
    runs: 'server',
  }),
];
