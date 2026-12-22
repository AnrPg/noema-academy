/**
 * The learning agents' operations of phase 1 (plan tasks L2-AGT, L2-EVAL, LX-OUT; ADR 019, 024): the blackboard, the
 * proposals and their decision records, a human's decision or override, today's session plan and its blueprint, the
 * rollout mode of an agent, and the outcomes measured afterwards. They run on the device in phase 1; every decision is a
 * record the learner can read in their language ("why this").
 */
import { AGENT_IDS } from '../../settings/index.ts';
import { command, query } from '../define.ts';
import { arr, int, num, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';

const AGENT = oneOf([...AGENT_IDS]);
const STATUS = oneOf(['applied', 'observed', 'deferred', 'rejected']);
const ROLLOUT = oneOf(['disabled', 'observe_only', 'soft_block', 'hard_block']);
const SUBJECT = str({ minLength: 1, maxLength: 200 });
const reason = obj({ code: str(), key: str(), params: open('the reason’s params'), refs: arr(str()) }, ['code', 'key']);
const proposal = obj(
  {
    id: str(),
    at: str(),
    agent: str(),
    action: str(),
    target: str(),
    subject: str(),
    status: STATUS,
    reasons: arr(reason),
    overridden: int(),
  },
  ['id', 'at', 'agent', 'action', 'status', 'reasons', 'overridden'],
);
const blueprint = open('a Blueprint (src/features/agents/domain/session.ts): day, minutes, lanes, phases with their steps');
const arm = obj({ n: int(), mean: num() }, ['n']);
const reasonOut = obj({ code: str(), key: str(), params: open('the reason’s params (its text’s placeholders)') }, ['code', 'key']);
const HIGH_RISK = { aiActHighRisk: true, humanOversight: 'review' } as const;

export const AGENT_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'agents.get_blackboard',
    context: 'C16',
    summary:
      'What the learning agents read now: the state of the last session, the metacognition stage, open hypotheses, the model’s plan, and every proposal.',
    input: obj({ subject: SUBJECT }),
    output: obj(
      {
        day: str(),
        state: open('the cognitive state of the last session and its indicators'),
        stage: int(),
        hypotheses: int(),
        plan: open('the learner model’s L4 plan: check, independent, remediate'),
        proposals: arr(
          open('a Proposal: agent, action, target, subject, reasons, detail (no score: it carries the model’s probabilities)'),
        ),
      },
      ['day', 'state', 'stage', 'hypotheses', 'plan', 'proposals'],
    ),
    examples: [{ title: 'What the helpers see', audience: 'learner', input: {} }],
    mcp: true,
  }),
  query({
    name: 'agents.list_proposals',
    context: 'C16',
    summary: 'The agents’ decisions on the device, newest first: what each proposed, what the governor did with it, and why.',
    input: obj({ agent: AGENT, status: STATUS, since: str(), limit: int({ minimum: 1, maximum: 500 }) }),
    output: obj({ proposals: arr(proposal) }, ['proposals']),
    examples: [{ title: 'What was put off today', audience: 'learner', input: { status: 'deferred' } }],
    mcp: true,
  }),
  command({
    name: 'agents.decide_proposal',
    context: 'C16',
    summary: 'A person decides a proposal that was only observed or put off: apply it now, or turn it down (recorded as an override).',
    audiences: ['learner', 'teacher'],
    input: obj({ id: str({ minLength: 1 }), decision: oneOf(['apply', 'reject']), note: str({ maxLength: 500 }) }, ['id', 'decision']),
    output: obj({ record: open('the DecisionRecord with the override') }, ['record']),
    errors: ['records.not_found', 'input.constraint'],
    emits: ['ProposalDecided'],
    examples: [
      { title: 'Yes, show me that recheck', audience: 'learner', input: { id: 'dr_20261222080000000_0a1b2c3d4e5f', decision: 'apply' } },
    ],
  }),
  command({
    name: 'agents.override',
    context: 'C16',
    summary:
      'A person changes an agent’s decision (another action, or none); the record keeps the decision and the override (AI Act art. 14).',
    audiences: ['learner', 'teacher', 'admin'],
    input: obj({ id: str({ minLength: 1 }), to: str({ minLength: 1, maxLength: 120 }), note: str({ maxLength: 500 }) }, ['id', 'to']),
    output: obj({ record: open('the DecisionRecord with the override') }, ['record']),
    errors: ['records.not_found'],
    emits: ['AgentDecisionOverridden'],
    examples: [{ title: 'Not this today', audience: 'learner', input: { id: 'dr_20261222080000000_0a1b2c3d4e5f', to: 'none' } }],
  }),
  command({
    name: 'agents.plan_session',
    context: 'C16',
    summary:
      'Plan today’s session: every agent proposes, the governor decides (limits, budget, quiet mode, rollout) and records each decision; the blueprint follows.',
    input: obj({ subject: SUBJECT, minutes: oneOf([5, 10, 15, 25, 40]) }),
    output: obj(
      {
        blueprint,
        records: arr(str()),
        counts: obj({ applied: int(), observed: int(), deferred: int(), rejected: int() }, ['applied', 'observed', 'deferred', 'rejected']),
      },
      ['blueprint', 'records', 'counts'],
    ),
    emits: ['SessionPlanned'],
    risk: HIGH_RISK,
    examples: [{ title: 'A 15-minute session', audience: 'learner', input: { minutes: 15 } }],
    mcp: true,
  }),
  query({
    name: 'agents.get_session_blueprint',
    context: 'C16',
    summary: 'Today’s session blueprint from the decisions already recorded (phases, lanes, each step with its reason and pedagogy term).',
    input: obj({ subject: SUBJECT, minutes: oneOf([5, 10, 15, 25, 40]) }),
    output: obj({ blueprint, planned: str({ description: 'when today’s plan was made, or empty' }) }, ['blueprint', 'planned']),
    examples: [{ title: 'What today’s session looks like', audience: 'learner', input: {} }],
    mcp: true,
  }),
  query({
    name: 'agents.get_next_activity',
    context: 'C16',
    summary:
      'The next activity of today’s session (Today › Continue): the first step not done yet, why it comes now, 2–3 alternatives, and the context (placement, back after an absence, stage).',
    input: obj({ subject: SUBJECT, minutes: oneOf([5, 10, 15, 25, 40]) }),
    output: obj(
      {
        step: {
          type: ['object', 'null'],
          description: 'a Step of the blueprint (kind, target, subject, why, params, term, record), or null when the session is done',
        },
        phase: str(),
        why: reasonOut,
        alternatives: arr(obj({ kind: str(), target: str(), subject: str(), why: reasonOut }, ['kind', 'why'])),
        done: int(),
        total: int(),
        context: obj({ stage: int(), state: str(), absentDays: int(), placement: { type: 'boolean' } }, ['stage', 'state', 'placement']),
      },
      ['why', 'alternatives', 'done', 'total', 'context'],
    ),
    examples: [{ title: 'What next', audience: 'learner', input: {} }],
    mcp: true,
  }),
  command({
    name: 'agents.choose_alternative',
    context: 'C16',
    summary:
      'The learner takes one of the alternatives instead of the proposed step: kept as an override on the decision’s record and in the learning log. Only a step with a record (an agent’s decision) is a decision to override: a step without one (a daily habit, a fallback) has nothing to override, and the app just opens the alternative.',
    input: obj(
      {
        decision: str({ pattern: '^dr_[0-9]{17}_[0-9a-f]{12}$' }),
        chose: str({ pattern: '^[a-z][a-z0-9_.-]{0,60}$' }),
        target: str({ minLength: 1, maxLength: 200, description: 'the alternative’s target, when it has one' }),
      },
      ['decision', 'chose'],
    ),
    output: obj({ record: open('the DecisionRecord with the override'), event: str() }, ['record', 'event']),
    errors: ['records.not_found', 'dependency.unavailable'],
    emits: ['AlternativeChosen'],
    examples: [
      {
        title: 'Another angle instead',
        audience: 'learner',
        input: { decision: 'dr_20261222080000000_0a1b2c3d4e5f', chose: 'change_representation' },
      },
    ],
  }),
  query({
    name: 'agents.explain_decision',
    context: 'C16',
    summary:
      'Why a learning helper did what it did, as the learner reads it: what happened, each reason, what held it back, and how to change it (i18n keys).',
    audiences: ['learner', 'teacher', 'agent'],
    input: obj({ id: str({ minLength: 1 }) }, ['id']),
    output: obj(
      {
        agent: str(),
        action: str(),
        status: STATUS,
        lines: arr(obj({ key: str(), params: open('the line’s params') }, ['key', 'params'])),
      },
      ['agent', 'status', 'lines'],
    ),
    errors: ['records.not_found'],
    examples: [{ title: 'Why this exercise', audience: 'learner', input: { id: 'dr_20261222080000000_0a1b2c3d4e5f' } }],
    mcp: true,
  }),
  command({
    name: 'agents.set_rollout_mode',
    context: 'C16',
    summary: 'The rollout mode of one learning agent for this learner: off, only watching, or suggesting (soft or hard).',
    audiences: ['learner', 'teacher', 'admin'],
    input: obj({ agent: AGENT, mode: ROLLOUT }, ['agent', 'mode']),
    output: obj({ event: str(), agent: str(), mode: ROLLOUT }, ['event', 'agent', 'mode']),
    errors: ['settings.locked', 'settings.out_of_range', 'dependency.unavailable'],
    emits: ['RolloutModeSet'],
    examples: [
      {
        title: 'Let the memory helper suggest',
        audience: 'learner',
        input: { agent: 'memory', mode: 'soft_block' },
        output: { event: 'set_1', agent: 'memory', mode: 'soft_block' },
      },
    ],
  }),
  query({
    name: 'agents.get_outcomes',
    context: 'C16',
    summary:
      'Per agent, the measured outcome of what it applied against its shadow (what it only observed), and whether a promotion would be allowed.',
    input: obj({ agent: AGENT }),
    output: obj(
      {
        outcomes: arr(obj({ agent: str(), applied: arm, observed: arm, lift: num() }, ['agent', 'applied', 'observed'])),
        measured: int(),
      },
      ['outcomes', 'measured'],
    ),
    examples: [{ title: 'Does the memory helper help', audience: 'learner', input: { agent: 'memory' } }],
  }),
  query({
    name: 'agents.compare_interventions',
    context: 'C16',
    summary: 'The interventions compared on their declared measure (applied ones only), by action and card, with a 95 % interval.',
    input: obj({ action: str({ maxLength: 60 }) }),
    output: obj(
      {
        interventions: arr(
          obj({ action: str(), detail: str(), n: int(), mean: num(), low: num(), high: num() }, ['action', 'detail', 'n']),
        ),
      },
      ['interventions'],
    ),
    examples: [{ title: 'Which repairs worked', audience: 'teacher', input: { action: 'remediate' } }],
  }),
];
