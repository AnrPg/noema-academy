/**
 * The learner's operations of phase 1 (plan tasks L1-ATT, L2-MOD, LX-EVD, LX-ERR): recording what the learner does (attempt
 * v2, the end of a session, how they feel), and reading what the learner model derives from it (signals, evidence, the
 * model's layers, one exercise's failure trace, the misconception map), its rebuild, and proposing an error tag for a
 * distractor. All run on the device in phase 1; the personal ones stay there (no share contract covers them).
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
