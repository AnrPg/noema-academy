/**
 * Marking a school's exams (plan S1-MARK, docs/adr/089), on the server (noema-api), contexts C8 and C19: the marking setup
 * and blind marking under anonymous codes (assess.assign_markers, record_responses, auto_grade, get_marking_queue, mark,
 * reconcile_marks), the marks locked and the identities revealed (finalise_marks, reveal_identities), results released to
 * learners and families by a person and written into the gradebook (release_results, get_results), appeals and regrades
 * (file_appeal, review_appeal, decide_appeal, list_appeals, get_appeal_history), and item analysis with its flags for the
 * bank (compute_item_analysis, get_item_analysis, list_item_flags, review_item_flag). The tenant's switch `exams`
 * (docs/adr/016) governs them all with S1-ASM's operations. Only people change any of it: an agent's call is refused
 * (reason person_acts), so no mark, result or regrade an AI made reaches a learner.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { MAX_CRITERIA, MAX_LEVEL_POINTS, MAX_LEVEL_TEXT, MAX_LEVELS, MAX_RUBRIC_TEXT, RUBRIC_KEY_PATTERN } from '../../feedback.ts';
import { OUTCOME_ID_PATTERN } from '../../planning.ts';
import { CATEGORY_KEY_PATTERN } from '../../gradebook.ts';
import { EXAM_ID_PATTERN, EXAM_ITEM_ID_PATTERN, ITEM_KINDS } from '../../exams.ts';
import {
  ALLOCATIONS,
  APPEAL_ID_PATTERN,
  APPEAL_STATUSES,
  FLAG_STATUSES,
  ITEM_FLAGS,
  MARKING_LIMITS as L,
  MARKING_STATUSES,
  ROUNDS,
  SCRIPT_CODE_PATTERN,
  SCRIPT_STATUSES,
} from '../../marking.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const EXAM_ID = str({ pattern: EXAM_ID_PATTERN });
const ITEM_ID = str({ pattern: EXAM_ITEM_ID_PATTERN });
const APPEAL_ID = str({ pattern: APPEAL_ID_PATTERN });
const OUTCOME_ID = str({ pattern: OUTCOME_ID_PATTERN });
const CODE = str({ pattern: SCRIPT_CODE_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const KEY = str({ pattern: RUBRIC_KEY_PATTERN });
const LEVEL = str({ minLength: 1, maxLength: 80, pattern: '^[A-Za-z0-9_.:-]+$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const POSITION = int({ minimum: 1, maximum: 200 });
const POINTS = num({ minimum: 0, maximum: 1000 });
const STATES = ['unmarked', 'awaiting_second', 'disagreement', 'marked'] as const;
const STAFF = ['admin', 'teacher'] as const;
const READERS = ['admin', 'teacher', 'learner', 'guardian'] as const;
const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const errors = ['state.not_found', 'input.constraint'] as const;
const changes = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

const rubric = arr(
  obj(
    {
      id: KEY,
      title: text(MAX_RUBRIC_TEXT),
      levels: arr(
        obj(
          {
            id: KEY,
            label: text(MAX_RUBRIC_TEXT),
            points: num({ minimum: 0, maximum: MAX_LEVEL_POINTS }),
            description: str({ maxLength: MAX_LEVEL_TEXT }),
          },
          ['id', 'label', 'points'],
        ),
        { minItems: 2, maxItems: MAX_LEVELS },
      ),
    },
    ['id', 'title', 'levels'],
  ),
  { minItems: 1, maxItems: MAX_CRITERIA },
);
const levels = { type: 'object', description: 'by rubric: criterion id → level id (each a key of the rubric)' };
const answer = obj({ choices: arr(int({ minimum: 0, maximum: 9 }), { maxItems: 10 }), text: str({ maxLength: L.maxAnswer }) });
const second = obj({ percent: int({ minimum: 1, maximum: L.maxSecondPercent }), threshold: num({ minimum: 0, maximum: L.maxThreshold }) }, [
  'percent',
  'threshold',
]);
const setupView = obj(
  {
    examId: EXAM_ID,
    blind: bool(),
    allocation: oneOf([...ALLOCATIONS]),
    markers: arr(PERSON),
    rules: arr(obj({ outcomeId: OUTCOME_ID, level: LEVEL, markers: arr(PERSON) }, ['outcomeId', 'level', 'markers'])),
    rubrics: arr(obj({ itemId: ITEM_ID, criteria: rubric }, ['itemId', 'criteria'])),
    second,
    appealDays: int({ minimum: 1 }),
    status: oneOf([...MARKING_STATUSES]),
    revealed: bool(),
    revealedAt: WHEN,
    revealedEarly: bool(),
    finalisedAt: WHEN,
    releasedAt: WHEN,
    category: str(),
    revision: int({ minimum: 1 }),
  },
  ['examId', 'blind', 'allocation', 'status', 'revealed', 'revision'],
);
const progress = obj(
  {
    responses: int({ minimum: 0 }),
    unmarked: int({ minimum: 0 }),
    awaitingSecond: int({ minimum: 0 }),
    disagreements: int({ minimum: 0 }),
    marked: int({ minimum: 0 }),
  },
  ['responses', 'unmarked', 'awaitingSecond', 'disagreements', 'marked'],
);
const scoreView = obj(
  {
    id: str(),
    round: oneOf([...ROUNDS]),
    points: num(),
    levels,
    note: str(),
    reason: str(),
    replaces: str(),
    current: bool(),
    markedBy: PERSON,
    markedAt: WHEN,
  },
  ['id', 'round', 'points', 'current', 'markedAt'],
);
const resultView = obj(
  {
    examId: EXAM_ID,
    examTitle: str(),
    code: CODE,
    learnerId: PERSON,
    status: oneOf([...SCRIPT_STATUSES]),
    total: num(),
    max: num(),
    comparable: bool(),
    items: arr(obj({ position: POSITION, itemId: ITEM_ID, version: int(), points: num(), max: num() }, ['position', 'points', 'max'])),
    released: bool(),
  },
  ['examId', 'status', 'comparable', 'released'],
);
const appealView = obj(
  {
    id: APPEAL_ID,
    examId: EXAM_ID,
    learnerId: PERSON,
    position: POSITION,
    reason: str(),
    filedBy: PERSON,
    filedAt: WHEN,
    status: oneOf([...APPEAL_STATUSES]),
    reviewerId: PERSON,
    sameMarker: bool(),
    before: num(),
    after: num(),
    decision: str(),
    decidedBy: PERSON,
    decidedAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'examId', 'learnerId', 'position', 'reason', 'filedAt', 'status', 'before', 'revision'],
);
const flagView = obj(
  {
    itemId: ITEM_ID,
    version: int({ minimum: 1 }),
    examId: EXAM_ID,
    flag: oneOf([...ITEM_FLAGS]),
    value: int(),
    status: oneOf([...FLAG_STATUSES]),
    note: str(),
    raisedAt: WHEN,
    reviewedBy: PERSON,
    reviewedAt: WHEN,
  },
  ['itemId', 'version', 'examId', 'flag', 'value', 'status', 'raisedAt'],
);
const itemStat = obj(
  {
    itemId: ITEM_ID,
    version: int({ minimum: 1 }),
    kind: oneOf([...ITEM_KINDS]),
    outcomeId: OUTCOME_ID,
    level: LEVEL,
    difficulty: int({ minimum: 1, maximum: 5 }),
    n: int({ minimum: 0 }),
    suppressed: bool(),
    p: int(),
    pointBiserial: int(),
    upperLower: int(),
    options: arr(
      obj({ option: int({ minimum: 0 }), key: bool(), chosen: int(), upper: int(), lower: int() }, [
        'option',
        'key',
        'chosen',
        'upper',
        'lower',
      ]),
    ),
    flags: arr(oneOf([...ITEM_FLAGS])),
    review: arr(obj({ flag: oneOf([...ITEM_FLAGS]), status: oneOf([...FLAG_STATUSES]) }, ['flag', 'status'])),
  },
  ['itemId', 'version', 'kind', 'n', 'suppressed', 'flags'],
);
const variantStat = obj(
  { variantId: str(), number: int({ minimum: 1 }), n: int({ minimum: 0 }), suppressed: bool(), mean: int(), difficulty: int() },
  ['variantId', 'number', 'n', 'suppressed', 'difficulty'],
);

const EX = { tenantId: 'tn_abc123', examId: 'ex_abc123' };

export const MARKING_OPERATIONS: readonly OperationDescriptor[] = [
  // ── the setup and blind marking ─────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.assign_markers',
    context: 'C8',
    summary:
      'Set up the marking of a written exam: blind (markers see anonymous codes, never learners, until the identities are revealed) or not; who marks — by question (a cell of the blueprint to its markers, the rest to the pool) or by paper (whole scripts dealt in turns); a second marking of a sample with the difference that sends a response to a moderator; rubrics for items; the appeal window. Every learner’s script gets its anonymous code. Markers are members of staff; the exam’s staff set it up, until the marks are finalised. revision: the setup’s, once there is one.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        revision: int({ minimum: 1 }),
        blind: bool(),
        allocation: oneOf([...ALLOCATIONS]),
        markers: arr(PERSON, { minItems: 1, maxItems: L.maxMarkers }),
        rules: arr(
          obj({ outcomeId: OUTCOME_ID, level: LEVEL, markers: arr(PERSON, { minItems: 1, maxItems: L.maxMarkers }) }, [
            'outcomeId',
            'level',
            'markers',
          ]),
          {
            maxItems: L.maxRules,
          },
        ),
        rubrics: arr(obj({ itemId: ITEM_ID, criteria: rubric }, ['itemId', 'criteria']), { maxItems: L.maxRubrics }),
        second: { ...second, type: ['object', 'null'] },
        appealDays: int({ minimum: 1, maximum: L.maxAppealDays }),
      },
      ['tenantId', 'examId', 'markers'],
    ),
    output: obj({ setup: setupView, scripts: int({ minimum: 0 }) }, ['setup', 'scripts']),
    errors: [...changes],
    emits: ['MarkersAssigned'],
    expectedRevision: true,
    examples: [
      {
        title: 'Blind, by question, a tenth marked twice',
        audience: 'teacher',
        input: { ...EX, markers: ['p_anna', 'p_nikos'], allocation: 'question', second: { percent: 10, threshold: 1 } },
      },
    ],
    nextActions: ['assess.record_responses', 'assess.get_marking_queue'],
    runs: 'server',
  }),
  command({
    name: 'assess.record_responses',
    context: 'C8',
    summary:
      'Record learners’ answers to the items of their variants (from the paper scripts or an exam delivery): a choice item’s options as positions in the learner’s order (from 0), any other as a text; null for an item left unanswered. Each goes under the learner’s anonymous code, never their name, to the markers of its question or paper. An answer already marked stays as it is. The exam’s staff, until the marks are finalised.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        responses: arr(
          obj({ learnerId: PERSON, position: POSITION, answer: { ...answer, type: ['object', 'null'] } }, ['learnerId', 'position']),
          {
            minItems: 1,
            maxItems: L.maxResponsesPerCall,
          },
        ),
      },
      ['tenantId', 'examId', 'responses'],
    ),
    output: obj({ recorded: int({ minimum: 0 }), scripts: int({ minimum: 0 }) }, ['recorded', 'scripts']),
    errors: [...errors],
    emits: ['ResponsesRecorded'],
    maxBodyBytes: 4 * 1024 * 1024,
    examples: [
      {
        title: 'Maria’s first two answers',
        audience: 'teacher',
        input: {
          ...EX,
          responses: [
            { learnerId: 'p_maria', position: 1, answer: { choices: [2] } },
            { learnerId: 'p_maria', position: 2, answer: { text: '3/4' } },
          ],
        },
      },
    ],
    nextActions: ['assess.auto_grade'],
    runs: 'server',
  }),
  command({
    name: 'assess.auto_grade',
    context: 'C8',
    summary:
      'Mark by the key what needs no judgement: a choice item (right only with exactly its right options), a short answer that reads as one of its key’s answers (separated by |, case and spaces aside), and an item left unanswered (no points). Anything else waits for a marker. Not an AI: the key decides, and a person can mark it again with a reason. The exam’s staff, until the marks are finalised.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID }, ['tenantId', 'examId']),
    output: obj({ marked: int({ minimum: 0 }), left: int({ minimum: 0 }) }, ['marked', 'left']),
    errors: [...errors],
    emits: ['AutoGradeProduced'],
    examples: [{ title: 'Mark the multiple choice', audience: 'teacher', input: EX }],
    nextActions: ['assess.get_marking_queue'],
    runs: 'server',
  }),
  query({
    name: 'assess.get_marking_queue',
    context: 'C8',
    summary:
      'The marking queue, by question or by paper: questions (each item of the exam with how many of its responses are unmarked, waiting for a second mark, in disagreement, marked, and how many are the caller’s), question (one item’s responses to mark one after another: the stem with the learner’s values, the options in their order, the key or marking guide, the rubric, the answer, its state and the caller’s own mark — never another marker’s while a second mark is due), papers (each script by its code) and paper (one script’s responses). Blind: codes only, until the identities are revealed (then the exam’s staff see the learners). state and mine narrow it. A marker sees what is given to them; the exam’s staff everything.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        view: oneOf(['questions', 'question', 'papers', 'paper']),
        itemId: ITEM_ID,
        code: CODE,
        state: oneOf([...STATES]),
        mine: bool(),
        limit: int({ minimum: 1, maximum: L.maxQueue }),
      },
      ['tenantId', 'examId', 'view'],
    ),
    output: obj(
      {
        setup: setupView,
        staff: bool(),
        progress,
        questions: arr(
          open(
            'an item: itemId, outcomeId, level, kind, max, and its progress (responses, unmarked, awaitingSecond, disagreements, marked, mine)',
          ),
        ),
        papers: arr(open('a script: code (learnerId once revealed, to the staff), and its progress')),
        responses: arr(
          open(
            'a response: code, position, itemId, version, kind, max, stem, options, key, rubric, answer, state, points (the staff), mine (the caller’s own score), scores (the staff)',
          ),
        ),
      },
      ['setup', 'staff', 'progress'],
    ),
    errors: [...errors],
    examples: [
      { title: 'What is left to mark, by question', audience: 'teacher', input: { ...EX, view: 'questions' } },
      {
        title: 'My next answers of question 3',
        audience: 'teacher',
        input: { ...EX, view: 'question', itemId: 'xi_abc123', state: 'unmarked', mine: true },
      },
      { title: 'The disagreements to moderate', audience: 'teacher', input: { ...EX, view: 'papers', state: 'disagreement' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'assess.mark',
    context: 'C8',
    summary:
      'Mark responses: points (in halves, up to the item’s) or levels of the item’s rubric, with a note. The first mark, or the second of a script in the sample by another marker; marking again a response that has a mark replaces it with a reason, and the earlier mark stays in its history. A marker the response was given to, or the exam’s staff, until the marks are finalised.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        marks: arr(
          obj(
            {
              code: CODE,
              position: POSITION,
              points: POINTS,
              levels,
              note: str({ maxLength: L.maxNote }),
              reason: str({ maxLength: L.maxReason }),
            },
            ['code', 'position'],
          ),
          { minItems: 1, maxItems: L.maxMarksPerCall },
        ),
      },
      ['tenantId', 'examId', 'marks'],
    ),
    output: obj(
      {
        marked: arr(
          obj({ code: CODE, position: POSITION, round: oneOf([...ROUNDS]), state: oneOf([...STATES]) }, [
            'code',
            'position',
            'round',
            'state',
          ]),
        ),
        progress,
      },
      ['marked', 'progress'],
    ),
    errors: [...errors],
    emits: ['ResponseMarked'],
    examples: [
      {
        title: 'Two of three, with a note',
        audience: 'teacher',
        input: { ...EX, marks: [{ code: 'K7QM-3F2A', position: 4, points: 2, note: 'Method right, slip at the end' }] },
      },
    ],
    nextActions: ['assess.get_marking_queue'],
    runs: 'server',
  }),
  command({
    name: 'assess.reconcile_marks',
    context: 'C8',
    summary:
      'Moderate: for a response whose two marks differ by more than the threshold, give the agreed mark (points or rubric levels) with a reason; both markers’ marks stay in its history. The exam’s staff, until the marks are finalised.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        marks: arr(
          obj({ code: CODE, position: POSITION, points: POINTS, levels, reason: text(L.maxReason) }, ['code', 'position', 'reason']),
          { minItems: 1, maxItems: L.maxMarksPerCall },
        ),
      },
      ['tenantId', 'examId', 'marks'],
    ),
    output: obj({ reconciled: int({ minimum: 0 }), progress }, ['reconciled', 'progress']),
    errors: [...errors],
    emits: ['MarksReconciled'],
    examples: [
      {
        title: 'The agreed mark',
        audience: 'teacher',
        input: { ...EX, marks: [{ code: 'K7QM-3F2A', position: 4, points: 1.5, reason: 'Second step only partly shown' }] },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assess.finalise_marks',
    context: 'C8',
    summary:
      'Lock the marks: every response marked (none waiting for a second mark or in disagreement), each learner’s result worked out from the marks that stand, with the comparability flag of their sitting; an oral or practical exam’s results from its sheets. After this no mark changes except through an appeal. Nothing reaches a learner yet: a person releases the results. The exam’s staff.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, revision: int({ minimum: 1 }) }, ['tenantId', 'examId']),
    output: obj({ setup: setupView, scripts: int({ minimum: 0 }) }, ['setup', 'scripts']),
    errors: [...changes],
    emits: ['ScoreFinalised'],
    expectedRevision: true,
    examples: [{ title: 'Lock the marks', audience: 'teacher', input: { ...EX, revision: 4 } }],
    nextActions: ['assess.reveal_identities', 'assess.release_results', 'assess.compute_item_analysis'],
    runs: 'server',
  }),
  command({
    name: 'assess.reveal_identities',
    context: 'C8',
    summary:
      'Reveal which learner wrote which script. After the marks are finalised, as a step of its own; before that only with a reason, recorded as an early reveal in the audit and the event. The exam’s staff.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, reason: str({ maxLength: L.maxReason }) }, ['tenantId', 'examId']),
    output: obj({ setup: setupView, early: bool() }, ['setup', 'early']),
    errors: [...errors],
    emits: ['IdentitiesRevealed'],
    examples: [
      { title: 'After the lock', audience: 'teacher', input: EX },
      {
        title: 'Early, for a suspected copy',
        audience: 'admin',
        input: { ...EX, reason: 'Two scripts identical: the oral check needs the names' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'assess.release_results',
    context: 'C8',
    summary:
      'Release the finalised results to the learners and their families — only ever by this person’s action — and write each into the gradebook of their class, in the category named (the score as a share of the paper’s points, in the class’s scale). A period of the gradebook locked before the exam needs a reason. The identities are revealed with it. A teacher of every class concerned, or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        revision: int({ minimum: 1 }),
        category: str({ pattern: CATEGORY_KEY_PATTERN }),
        reason: str({ maxLength: L.maxReason }),
      },
      ['tenantId', 'examId', 'revision', 'category'],
    ),
    output: obj({ setup: setupView, released: int({ minimum: 0 }), entries: int({ minimum: 0 }) }, ['setup', 'released', 'entries']),
    errors: [...changes],
    emits: ['ResultsReleased', 'GradeRecorded'],
    expectedRevision: true,
    examples: [{ title: 'Release into “tests”', audience: 'teacher', input: { ...EX, revision: 5, category: 'tests' } }],
    nextActions: ['assess.get_results'],
    runs: 'server',
  }),
  query({
    name: 'assess.get_results',
    context: 'C8',
    summary:
      'Results: of an exam (examId: the exam’s staff see every script — by code until the identities are revealed, then by learner — with each item’s points; a learner or guardian only their own, once released), or of a learner (learnerId: their released results). Each with whether it is comparable (an accommodation changed what was measured: not). While a blind marking’s names are hidden, the staff’s results carry no codes and no learner’s results are given (blind_marking).',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, learnerId: PERSON }, ['tenantId']),
    output: obj({ view: oneOf(['exam', 'learner']), results: arr(resultView) }, ['view', 'results']),
    errors: [...errors],
    examples: [
      { title: 'The class’s results', audience: 'teacher', input: EX },
      { title: 'My results', audience: 'learner', input: { tenantId: 'tn_abc123', learnerId: 'p_maria' } },
    ],
    runs: 'server',
  }),
  // ── appeals and regrades ───────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.file_appeal',
    context: 'C8',
    summary:
      'Ask for an item of a released result to be marked again, saying why, within the exam’s appeal window. The learner, or a guardian of a learner under the age of consent; one open appeal per item.',
    audiences: ['learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, learnerId: PERSON, position: POSITION, reason: text(L.maxReason) }, [
      'tenantId',
      'examId',
      'position',
      'reason',
    ]),
    output: obj({ appeal: appealView }, ['appeal']),
    errors: [...errors],
    emits: ['AppealFiled'],
    idempotent: false,
    examples: [
      {
        title: 'My answer to 4 is the same fraction',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', examId: 'ex_abc123', position: 4, reason: '6/8 is 3/4 written another way.' },
      },
    ],
    nextActions: ['assess.list_appeals'],
    runs: 'server',
  }),
  command({
    name: 'assess.review_appeal',
    context: 'C8',
    summary:
      'Take an appeal under review, by a reviewer who did not mark the item — the caller, or the member of the exam’s staff named. Only when nobody else can, one who marked it reviews, and the appeal says so. The exam’s staff.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, appealId: APPEAL_ID, revision: int({ minimum: 1 }), reviewerId: PERSON }, [
      'tenantId',
      'appealId',
      'revision',
    ]),
    output: obj({ appeal: appealView }, ['appeal']),
    errors: [...changes],
    emits: ['AppealUnderReview'],
    expectedRevision: true,
    examples: [
      {
        title: 'Nikos reviews it',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', appealId: 'xa_abc123', revision: 1, reviewerId: 'p_nikos' },
      },
    ],
    nextActions: ['assess.get_appeal_history', 'assess.decide_appeal'],
    runs: 'server',
  }),
  command({
    name: 'assess.decide_appeal',
    context: 'C8',
    summary:
      'Decide an appeal under review, with a reason: uphold (the item’s new mark, points or rubric levels; the old mark stays in its history, the result is worked out again and, once released, the gradebook entry is corrected) or reject. The reviewer, or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        appealId: APPEAL_ID,
        revision: int({ minimum: 1 }),
        decision: oneOf(['uphold', 'reject']),
        points: POINTS,
        levels,
        reason: text(L.maxReason),
      },
      ['tenantId', 'appealId', 'revision', 'decision', 'reason'],
    ),
    output: obj({ appeal: appealView, result: resultView }, ['appeal']),
    errors: [...changes],
    emits: ['AppealResolved', 'GradeRecorded'],
    expectedRevision: true,
    examples: [
      {
        title: 'Upheld: full marks',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          appealId: 'xa_abc123',
          revision: 2,
          decision: 'uphold',
          points: 2,
          reason: 'An equivalent fraction is right.',
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'assess.list_appeals',
    context: 'C8',
    summary:
      'The appeals as a status list — submitted, under review, upheld, rejected — of an exam or a learner, newest first, with the count in each status. The exam’s staff and the reviewers; a learner and their guardians their own.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID, learnerId: PERSON, status: oneOf([...APPEAL_STATUSES]) }, ['tenantId']),
    output: obj(
      {
        appeals: arr(appealView),
        counts: obj(
          { submitted: int({ minimum: 0 }), under_review: int({ minimum: 0 }), upheld: int({ minimum: 0 }), rejected: int({ minimum: 0 }) },
          ['submitted', 'under_review', 'upheld', 'rejected'],
        ),
      },
      ['appeals', 'counts'],
    ),
    errors: [...errors],
    examples: [
      { title: 'Open appeals of the test', audience: 'teacher', input: { ...EX, status: 'submitted' } },
      { title: 'My appeals', audience: 'learner', input: { tenantId: 'tn_abc123', learnerId: 'p_maria' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'assess.get_appeal_history',
    context: 'C8',
    summary:
      'An appeal and the history of its item’s marks: every mark given, in order, with its round (automatic, first, second, agreed, appeal), who gave it, its reason and which stands — none is ever overwritten. The exam’s staff and the reviewer; a learner and their guardians see the appeal with the mark before and after.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, appealId: APPEAL_ID }, ['tenantId', 'appealId']),
    output: obj({ appeal: appealView, marks: arr(scoreView) }, ['appeal', 'marks']),
    errors: [...errors],
    examples: [{ title: 'What happened to item 4', audience: 'teacher', input: { tenantId: 'tn_abc123', appealId: 'xa_abc123' } }],
    runs: 'server',
  }),
  // ── item analysis ──────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'assess.compute_item_analysis',
    context: 'C8',
    summary:
      'Analyse the items of a finalised exam: each item’s difficulty (p-value), discrimination (point-biserial with the rest of the paper; upper 27 % − lower 27 %), a choice item’s options (chosen overall, by the upper and lower groups), flags (too easy, too hard, negative or low discrimination, an option nobody chose) raised on the item’s version for the bank — never a change to the item — and the variants compared. Figures in thousandths; none for a group under 5. The exam’s staff.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, examId: EXAM_ID }, ['tenantId', 'examId']),
    output: obj({ run: int({ minimum: 1 }), scripts: int({ minimum: 0 }), suppressed: bool(), flags: int({ minimum: 0 }) }, [
      'run',
      'scripts',
      'suppressed',
      'flags',
    ]),
    errors: [...errors],
    emits: ['ItemAnalysisComputed'],
    examples: [{ title: 'How did the items do?', audience: 'teacher', input: EX }],
    nextActions: ['assess.get_item_analysis'],
    runs: 'server',
  }),
  query({
    name: 'assess.get_item_analysis',
    context: 'C19',
    summary:
      'The latest item analysis: table (every item with its figures and flags; flagged only, sorted by position on the blueprint, p or discrimination), item (one item with its options) or variants (each variant’s mean against its drawn difficulty). Each flag with what a person made of it. The exam’s staff.',
    audiences: ['admin', 'teacher', 'agent'],
    input: obj(
      {
        tenantId: TENANT_ID,
        examId: EXAM_ID,
        view: oneOf(['table', 'item', 'variants']),
        itemId: ITEM_ID,
        flagged: bool(),
        sort: oneOf(['blueprint', 'p', 'discrimination']),
      },
      ['tenantId', 'examId'],
    ),
    output: obj(
      {
        examId: EXAM_ID,
        run: int({ minimum: 1 }),
        computedAt: WHEN,
        scripts: int({ minimum: 0 }),
        suppressed: bool(),
        minGroup: int(),
        items: arr(itemStat),
        variants: arr(variantStat),
      },
      ['examId', 'run', 'scripts', 'suppressed', 'minGroup'],
    ),
    errors: [...errors],
    examples: [
      { title: 'The flagged items', audience: 'teacher', input: { ...EX, flagged: true, sort: 'discrimination' } },
      { title: 'One item’s options', audience: 'teacher', input: { ...EX, view: 'item', itemId: 'xi_abc123' } },
    ],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'assess.list_item_flags',
    context: 'C19',
    summary:
      'The flags item analyses raised on the bank’s items, by item and version: what the figure was, in which exam, and what a person made of it (open, accepted, dismissed; cleared when a later analysis no longer raises it). The tenant’s staff.',
    audiences: ['admin', 'teacher', 'agent'],
    input: obj({ tenantId: TENANT_ID, itemId: ITEM_ID, examId: EXAM_ID, status: oneOf([...FLAG_STATUSES]) }, ['tenantId']),
    output: obj({ flags: arr(flagView) }, ['flags']),
    errors: [...errors],
    examples: [{ title: 'What is still open', audience: 'teacher', input: { tenantId: 'tn_abc123', status: 'open' } }],
    runs: 'server',
  }),
  command({
    name: 'assess.review_item_flag',
    context: 'C8',
    summary:
      'Say what a flag on an item’s version means: accepted (the item needs a new version or retiring — made in the bank with assess.add_items, never by itself) or dismissed, with a note. A member of staff.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        itemId: ITEM_ID,
        version: int({ minimum: 1 }),
        examId: EXAM_ID,
        flag: oneOf([...ITEM_FLAGS]),
        decision: oneOf(['accepted', 'dismissed']),
        note: str({ maxLength: L.maxNote }),
      },
      ['tenantId', 'itemId', 'version', 'examId', 'flag', 'decision'],
    ),
    output: obj({ flag: flagView }, ['flag']),
    errors: [...errors],
    emits: ['ItemFlagReviewed'],
    examples: [
      {
        title: 'A warm-up item: meant to be easy',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          itemId: 'xi_abc123',
          version: 2,
          examId: 'ex_abc123',
          flag: 'too_easy',
          decision: 'dismissed',
          note: 'Warm-up',
        },
      },
    ],
    nextActions: ['assess.add_items'],
    runs: 'server',
  }),
];
