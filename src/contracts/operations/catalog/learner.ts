/**
 * The learner's operations of phase 1 (plan tasks L1-ATT, L2-MOD, LX-EVD, LX-ERR): recording what the learner does (attempt
 * v2, the end of a session, how they feel), and reading what the learner model derives from it (signals, evidence, the
 * model's layers, one exercise's failure trace, the misconception map), its rebuild, and proposing an error tag for a
 * distractor. All run on the device in phase 1; the personal ones stay there (no share contract covers them).
 * Then the diagnosis, metacognition, feedback and wellbeing of LX-DIAG, LX-META, LX-FB and LX-WELL: answering a probe and
 * "what happened?", the hypotheses and their explanation (observation and next step first), the study method, the
 * metacognition profile, predictions and reflections, the stage, hints after time to think, self-explanations, quiet mode
 * and the streak freeze.
 */
import { command, job, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';

const ID = str({ minLength: 1, maxLength: 200 });
const CONF = oneOf(['sure', 'think', 'guess']);
const MODE = oneOf(['round', 'boss', 'lightning', 'mixed', 'mistakes', 'exam', 'review', 'search']);
const recorded = obj({ event: str() }, ['event']);
const signal = obj(
  {
    signal: str(),
    version: int(),
    scope: str(),
    value: num(),
    level: oneOf(['low', 'typical', 'high', 'unknown']),
    n: int(),
    through: str(),
  },
  ['signal', 'version', 'scope', 'value', 'level', 'n', 'through'],
);
const evidence = obj(
  {
    id: str(),
    subject: str(),
    item: str(),
    learnable: str(),
    kind: oneOf(['answer', 'activity', 'card', 'tutor']),
    at: int(),
    day: str(),
    ok: bool(),
    condition: oneOf(['independent', 'supported', 'after_reveal', 'repeat', 'diagnostic', 'graded', 'self_report', 'invalid']),
    help: int(),
    family: str(),
    counted: bool(),
    w: num(),
    invalid: oneOf(['item_defect', 'interface_barrier']),
  },
  ['id', 'subject', 'item', 'learnable', 'kind', 'at', 'day', 'ok', 'condition', 'help', 'family', 'counted', 'w'],
);
const misconception = obj(
  {
    misconception: str(),
    subject: str(),
    n: int(),
    items: arr(str()),
    learnables: arr(str()),
    first: str(),
    last: str(),
  },
  ['misconception', 'subject', 'n', 'items', 'learnables', 'first', 'last'],
);
const SUBJECT_ONLY = obj({ subject: ID });

export const LEARNER_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'learn.record_attempt',
    context: 'C13',
    summary: 'Record an answer to an exercise with attempt v2: the option chosen, the time, the hints, the changes, the mode, a probe.',
    input: obj(
      {
        subject: ID,
        item: ID,
        ok: bool(),
        firstTry: bool(),
        conf: CONF,
        option: int({ minimum: 0, description: 'the option chosen (its index)' }),
        answer: str({ maxLength: 100, description: 'the answer typed, for an open exercise' }),
        ms: int({ minimum: 0, maximum: 86_400_000 }),
        hints: int({ minimum: 0, maximum: 5 }),
        changes: int({ minimum: 0, maximum: 1000 }),
        mode: MODE,
        probe: bool(),
      },
      ['subject', 'item', 'ok'],
    ),
    output: recorded,
    emits: ['AttemptRecorded'],
    examples: [
      {
        title: 'A wrong answer, given sure and fast',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch2-q4', ok: false, firstTry: true, conf: 'sure', option: 2, ms: 3100, mode: 'round' },
        output: { event: 'evt-000123' },
      },
    ],
  }),
  command({
    name: 'learn.record_session',
    context: 'C13',
    summary: 'Close a study session with the learner’s reflection (all optional: mood and energy 1–5, tags from a list, a note).',
    input: obj({
      subject: ID,
      mood: int({ minimum: 1, maximum: 5 }),
      energy: int({ minimum: 1, maximum: 5 }),
      tags: arr(str({ pattern: '^[a-z][a-z0-9_.-]{0,60}$' }), { maxItems: 10 }),
      note: str({ maxLength: 1000, description: 'the learner’s own words: kept on the device, never in the log' }),
    }),
    output: recorded,
    errors: ['input.constraint'],
    emits: ['SessionEnded'],
    examples: [
      {
        title: 'Tired after a long session',
        audience: 'learner',
        input: { energy: 2, tags: ['too_long'] },
        output: { event: 'evt-000124' },
      },
    ],
  }),
  command({
    name: 'learn.record_mood',
    context: 'C13',
    summary: 'How the learner says they feel (mood 1–5, energy 1–5): self-report only, never inferred from a camera or a voice.',
    input: obj({ mood: int({ minimum: 1, maximum: 5 }), energy: int({ minimum: 1, maximum: 5 }) }, ['mood']),
    output: recorded,
    emits: ['MoodRecorded'],
    examples: [{ title: 'A good day', audience: 'learner', input: { mood: 4, energy: 4 }, output: { event: 'evt-000125' } }],
  }),
  query({
    name: 'learn.get_signals',
    context: 'C14',
    summary: 'The learner’s signals (retention, pace, kind of errors, gaps, calibration, fatigue, boredom), rebuilt from the log.',
    input: SUBJECT_ONLY,
    output: obj({ signals: arr(signal) }, ['signals']),
    examples: [
      {
        title: 'Signals of one subject',
        audience: 'learner',
        input: { subject: 'dna' },
        output: {
          signals: [
            { signal: 'metacog', version: 1, scope: 'dna', value: 0.82, level: 'high', n: 40, through: '001765000000000-00001-dev1' },
          ],
        },
      },
    ],
  }),
  query({
    name: 'learn.get_evidence',
    context: 'C14',
    summary: 'The evidence behind the learner’s state, each piece with its observation condition (independent, supported, invalid …).',
    input: obj({ subject: ID, item: ID, learnable: ID }),
    output: obj({ evidence: arr(evidence) }, ['evidence']),
    examples: [
      {
        title: 'The evidence of one exercise',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch2-q4' },
        output: {
          evidence: [
            {
              id: 'evt-000123',
              subject: 'dna',
              item: 'ch2-q4',
              learnable: 'L-base-pairing',
              kind: 'answer',
              at: 1765000000000,
              day: '2026-12-06',
              ok: true,
              condition: 'supported',
              help: 4,
              family: 'dna|ch2-q4|0',
              counted: true,
              w: 0,
            },
          ],
        },
      },
    ],
  }),
  query({
    name: 'learn.get_learner_model',
    context: 'C15',
    summary: 'The learner model, layer by layer (L1 signals, L2 evidence and mastery, L3 errors and misconceptions, L4 proposals).',
    input: SUBJECT_ONLY,
    output: obj(
      { format: str(), versions: open('the version of each layer'), through: str(), layers: open('L1–L4 of the learner model') },
      ['format', 'versions', 'through'],
    ),
    examples: [
      {
        title: 'The model of one subject',
        audience: 'learner',
        input: { subject: 'dna' },
        output: { format: 'noema.learner-model/v1', versions: { l0: 1, l1: 1, l2: 101, l3: 1, l4: 1 }, through: '' },
      },
    ],
    mcp: true,
  }),
  query({
    name: 'learn.get_failure_trace',
    context: 'C15',
    summary:
      'Why an exercise keeps going wrong: its evidence with conditions, how each wrong answer reads in the error ontology, its learnable’s state.',
    input: obj({ subject: ID, item: ID }, ['subject', 'item']),
    output: obj(
      {
        subject: str(),
        item: str(),
        learnable: str(),
        steps: arr(open('one piece of evidence and how it reads')),
        state: open('the learnable’s mastery'),
      },
      ['subject', 'item', 'learnable', 'steps'],
    ),
    errors: ['state.not_found'],
    examples: [
      {
        title: 'An exercise never answered',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch9-q1' },
        output: { subject: 'dna', item: 'ch9-q1', learnable: 'ch9-q1', steps: [] },
      },
    ],
    mcp: true,
  }),
  query({
    name: 'learn.get_misconception_map',
    context: 'C15',
    summary: 'The misconceptions the learner’s wrong answers point at (tagged distractors and exam traps), most frequent first.',
    input: SUBJECT_ONLY,
    output: obj({ misconceptions: arr(misconception) }, ['misconceptions']),
    examples: [
      {
        title: 'One misconception, seen twice',
        audience: 'learner',
        input: { subject: 'physics' },
        output: {
          misconceptions: [
            {
              misconception: 'heat-is-a-substance',
              subject: 'physics',
              n: 2,
              items: ['ch3-q2', 'ch3-q7'],
              learnables: ['L-heat'],
              first: '2026-12-01',
              last: '2026-12-04',
            },
          ],
        },
      },
    ],
  }),
  job({
    name: 'learn.rebuild_projection',
    context: 'C15',
    summary: 'Rebuild the learner model from the learning log (after a rule or a detector changed); the log stays the source.',
    input: SUBJECT_ONLY,
    output: obj({ id: str(), state: oneOf(['queued', 'running', 'done', 'failed']), through: str() }, ['id', 'state']),
    emits: ['ProjectionRebuilt'],
    examples: [{ title: 'Rebuild everything', audience: 'agent', input: {}, output: { id: 'job_1', state: 'done', through: '' } }],
  }),
  command({
    name: 'library.tag_distractor',
    context: 'C6',
    summary:
      'Propose an error tag for a wrong option (a failure subtype and/or a misconception); a person approves it before the pack changes.',
    audiences: ['agent', 'teacher', 'learner'],
    input: obj(
      {
        subject: ID,
        exercise: ID,
        option: int({ minimum: 0 }),
        failure: str({ pattern: '^[a-z][a-z0-9_]*$' }),
        misconception: str({ minLength: 1, maxLength: 120 }),
        why: str({ maxLength: 1000 }),
      },
      ['subject', 'exercise', 'option'],
    ),
    output: obj({ id: str(), status: oneOf(['proposed', 'approved', 'rejected']) }, ['id', 'status']),
    errors: ['input.constraint', 'state.not_found'],
    emits: ['DistractorTagged'],
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [
      {
        title: 'The Quality agent proposes a tag',
        audience: 'agent',
        input: { subject: 'dna', exercise: 'ch2-q4', option: 2, failure: 'near_neighbor_swap' },
        output: { id: 'tag_dna_ch2-q4_2', status: 'proposed' },
      },
      {
        title: 'A tag naming nothing',
        audience: 'agent',
        input: { subject: 'dna', exercise: 'ch2-q4', option: 2 },
        error: 'input.constraint',
      },
    ],
  }),
];

const STATE = oneOf(['investigating', 'supported', 'remediating', 'rechecking', 'resolved', 'rejected', 'invalidated']);
const hypothesis = obj(
  {
    id: str(),
    subject: str(),
    learnable: str(),
    kind: oneOf(['gap', 'misconception', 'interference', 'prerequisite', 'slip']),
    target: str(),
    state: STATE,
    support: oneOf(['weak', 'moderate', 'strong']),
    evidence: arr(str()),
    against: arr(str()),
    since: str(),
    last: str(),
    relapses: int(),
    recheckDue: str(),
    disputed: bool(),
  },
  ['id', 'subject', 'learnable', 'kind', 'target', 'state', 'support', 'evidence', 'against', 'since', 'last', 'relapses', 'disputed'],
);
const line = obj({ key: str(), params: open('the line’s params (a value starting with "@" is itself a key)') }, ['key', 'params']);
const CODE = str({ pattern: '^[a-z][a-z0-9_.-]{0,60}$' });

export const LEARNER_LOOP_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'learn.answer_probe',
    context: 'C15',
    summary: 'Answer a discriminating probe the diagnosis chose: an answer that counts as diagnostic evidence, never as a grade.',
    input: obj(
      {
        subject: ID,
        item: ID,
        ok: bool(),
        conf: CONF,
        option: int({ minimum: 0 }),
        answer: str({ maxLength: 100 }),
        ms: int({ minimum: 0, maximum: 86_400_000 }),
      },
      ['subject', 'item', 'ok'],
    ),
    output: recorded,
    errors: ['input.constraint'],
    emits: ['ProbeAnswered'],
    examples: [
      {
        title: 'The probe that separates two hypotheses',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch2-q9', ok: true, option: 0, conf: 'think' },
        output: { event: 'evt-000130' },
      },
    ],
  }),
  command({
    name: 'learn.answer_what_happened',
    context: 'C15',
    summary: 'The learner’s own answer to “what happened?” after a wrong answer (one tap): it weighs on the diagnosis, never decides it.',
    input: obj(
      {
        subject: ID,
        item: ID,
        cause: oneOf(['didnt_know', 'confused', 'not_noticed', 'thought_other', 'interface', 'other']),
        answer: str({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{7,99}$', description: 'the wrong answer’s event id' }),
        with: str({ maxLength: 120, description: 'what it was confused with (an id)' }),
      },
      ['subject', 'item', 'cause'],
    ),
    output: recorded,
    emits: ['ErrorCauseReported'],
    examples: [
      {
        title: 'Confused two neighbours',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch2-q4', cause: 'confused', with: 'L-transcription' },
        output: { event: 'evt-000131' },
      },
    ],
  }),
  query({
    name: 'learn.list_hypotheses',
    context: 'C15',
    summary:
      'The hypotheses about the causes of the learner’s errors (gap, misconception, interference, prerequisite, slip) and their state.',
    input: obj({ subject: ID, open: bool({ description: 'only those still open (default: all)' }), state: STATE }),
    output: obj({ hypotheses: arr(hypothesis) }, ['hypotheses']),
    examples: [{ title: 'What is still open in a subject', audience: 'learner', input: { subject: 'dna', open: true } }],
    mcp: true,
  }),
  query({
    name: 'learn.explain_hypothesis',
    context: 'C15',
    summary:
      'One hypothesis explained: the observation and the next step first, then the evidence for and against (i18n keys, the learner’s language).',
    input: obj({ id: str({ minLength: 3, maxLength: 300 }) }, ['id']),
    output: obj(
      {
        hypothesis,
        next: obj(
          { intervention: str(), card: str(), technique: str(), material: arr(obj({ kind: str(), ref: str() }, ['kind', 'ref'])) },
          ['intervention'],
        ),
        explanation: arr(line),
      },
      ['hypothesis', 'next', 'explanation'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Why the app thinks so', audience: 'learner', input: { id: 'h:dna|L-force|misconception|heat-fluid' } }],
    mcp: true,
  }),
  command({
    name: 'learn.choose_study_method',
    context: 'C15',
    summary:
      'The study method of the next session (metacognition stage 3): one of the practice modes the app has; its outcome is measured.',
    input: obj(
      {
        method: oneOf(['round', 'boss', 'lightning', 'mixed', 'mistakes', 'review', 'cards', 'reading', 'exam']),
        subject: ID,
      },
      ['method'],
    ),
    output: recorded,
    emits: ['StudyMethodChosen'],
    examples: [{ title: 'Mixed practice today', audience: 'learner', input: { method: 'mixed' }, output: { event: 'evt-000132' } }],
  }),
  query({
    name: 'learn.get_metacog_profile',
    context: 'C15',
    summary:
      'The learner’s metacognition: stage and where it comes from, calibration (Brier, ECE, bias, resolution), JOL, help seeking, study methods, micro-lessons, timeline.',
    input: SUBJECT_ONLY,
    output: obj(
      {
        profile: open('a MetacogProfile (src/features/study/domain/learner/l3/metacog.ts)'),
        lessons: arr(obj({ lesson: str(), why: str() }, ['lesson', 'why'])),
        timeline: arr(open('a TimelineWeek')),
      },
      ['profile', 'lessons', 'timeline'],
    ),
    examples: [{ title: 'How well do I know what I know', audience: 'learner', input: {} }],
    mcp: true,
  }),
  query({
    name: 'learn.get_progress',
    context: 'C15',
    summary:
      'The learner’s progress (Progress tabs): each learnable’s state (mastered, learning, needs a check, not started), open mistakes by kind, retention, this week against last, and whether a level test is due.',
    input: SUBJECT_ONLY,
    output: obj(
      {
        skills: arr(
          obj(
            {
              subject: str(),
              learnable: str(),
              chapter: str(),
              status: oneOf(['mastered', 'learning', 'needs_check', 'not_started']),
              label: str(),
              n: int(),
            },
            ['subject', 'learnable', 'status', 'n'],
          ),
        ),
        mistakes: arr(obj({ kind: str(), open: int() }, ['kind', 'open'])),
        retention: obj({ learnt: int(), held: int(), share: num() }, ['learnt', 'held']),
        week: open('this week and last: answers, right, days with study'),
        mastery: obj({ mastered: int(), total: int(), levelTest: bool() }, ['mastered', 'total', 'levelTest']),
      },
      ['skills', 'mistakes', 'retention', 'week', 'mastery'],
    ),
    examples: [{ title: 'How am I doing in this subject', audience: 'learner', input: { subject: 'dna' } }],
    mcp: true,
  }),
  command({
    name: 'learn.record_prediction',
    context: 'C15',
    summary: 'A prediction before a session or an item (score %, confidence, time in seconds), compared later with what happened.',
    input: obj(
      {
        kind: oneOf(['score', 'sure', 'time']),
        value: num({ minimum: 0, maximum: 100_000 }),
        of: str({ maxLength: 120 }),
        subject: ID,
      },
      ['kind', 'value'],
    ),
    output: recorded,
    emits: ['PredictionRecorded'],
    examples: [
      { title: 'I think I will get 70 %', audience: 'learner', input: { kind: 'score', value: 70 }, output: { event: 'evt-000133' } },
    ],
  }),
  command({
    name: 'learn.record_reflection',
    context: 'C15',
    summary: 'A reflection after a session, a chapter or a week: tags chosen from a list, mood and energy 1–5 (no free text in the log).',
    input: obj(
      {
        at: oneOf(['session_end', 'chapter_end', 'week']),
        subject: ID,
        mood: int({ minimum: 1, maximum: 5 }),
        energy: int({ minimum: 1, maximum: 5 }),
        tags: arr(CODE, { maxItems: 10 }),
      },
      ['at'],
    ),
    output: recorded,
    emits: ['LearnerReflectionRecorded'],
    examples: [
      {
        title: 'The week in two tags',
        audience: 'learner',
        input: { at: 'week', tags: ['spaced_well', 'm5_interleaving'] },
        output: { event: 'evt-000134' },
      },
    ],
  }),
  command({
    name: 'learn.set_metacog_stage',
    context: 'C15',
    summary: 'The learner moves their metacognition stage (0–5) forward or back; a teacher’s minimum still holds.',
    input: obj({ stage: int({ minimum: 0, maximum: 5 }) }, ['stage']),
    output: obj({ event: str(), stage: int(), stageFrom: oneOf(['auto', 'learner', 'minimum']) }, ['event', 'stage', 'stageFrom']),
    emits: ['MetacogStageChanged'],
    examples: [
      {
        title: 'Ask me for predictions',
        audience: 'learner',
        input: { stage: 2 },
        output: { event: 'evt-000135', stage: 2, stageFrom: 'learner' },
      },
    ],
  }),
  command({
    name: 'learn.request_hint',
    context: 'C14',
    summary:
      'The next hint of an exercise, one level at a time (notice, element, principle, worked example, solution), after time to think.',
    input: obj(
      {
        subject: ID,
        item: ID,
        current: int({ minimum: 0, maximum: 5, description: 'the hint level shown so far (0: none)' }),
        thinkingMs: int({ minimum: 0, maximum: 86_400_000, description: 'time since the exercise was shown' }),
        mode: MODE,
      },
      ['subject', 'item', 'current', 'thinkingMs'],
    ),
    output: obj({ event: str(), level: int(), form: oneOf(['notice', 'element', 'principle', 'worked_example', 'solution']) }, [
      'event',
      'level',
      'form',
    ]),
    errors: ['input.constraint'],
    emits: ['HintUsed'],
    examples: [
      {
        title: 'A first hint after thinking',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch2-q4', current: 0, thinkingMs: 20000 },
        output: { event: 'evt-000136', level: 1, form: 'notice' },
      },
      {
        title: 'Too soon: think first',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch2-q4', current: 0, thinkingMs: 2000 },
        error: 'input.constraint',
      },
    ],
  }),
  command({
    name: 'learn.submit_self_explanation',
    context: 'C14',
    summary: 'A self-explanation given without typing (a reason or causes chosen, tiles, a ranking …): its choice and whether it held.',
    input: obj({ subject: ID, item: ID, choice: CODE, ok: bool() }, ['subject', 'item', 'choice']),
    output: recorded,
    emits: ['SelfExplanationGiven'],
    examples: [
      {
        title: 'The reason behind a lucky right answer',
        audience: 'learner',
        input: { subject: 'dna', item: 'ch2-q4', choice: 'rule_applies', ok: true },
        output: { event: 'evt-000137' },
      },
    ],
  }),
  command({
    name: 'learn.set_quiet_mode',
    context: 'C15',
    summary: 'Quiet mode on or off: the helpers keep watching but suggest nothing until it is off (wellbeing.quiet_mode).',
    input: obj({ on: bool() }, ['on']),
    output: obj({ event: str(), on: bool() }, ['event', 'on']),
    errors: ['dependency.unavailable'],
    emits: ['QuietModeSet'],
    examples: [{ title: 'Leave me alone today', audience: 'learner', input: { on: true }, output: { event: 'set_1', on: true } }],
  }),
  command({
    name: 'learn.use_streak_freeze',
    context: 'C15',
    summary: 'Freeze one day of the streak that was missed (one a week, within the last 7 days): the streak goes on, with no guilt.',
    input: obj({ day: str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }) }, ['day']),
    output: recorded,
    errors: ['input.constraint'],
    emits: ['StreakFrozen'],
    examples: [{ title: 'Freeze yesterday', audience: 'learner', input: { day: '2026-12-21' }, output: { event: 'evt-000138' } }],
  }),
];
