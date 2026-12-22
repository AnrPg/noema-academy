/**
 * The foundation's operations (F0-OPS, F2-SET, F2-PLG, X1-REC): the registry itself (ops.*), jobs, the settings registry,
 * plugins, and decision records. Names, kinds, scopes and events follow the contracts catalogue (C §1).
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';

const LEVELS = ['platform', 'tenant', 'unit', 'programme', 'section', 'group', 'person'] as const;
const ROLLOUT = ['disabled', 'observe_only', 'soft_block', 'hard_block'] as const;
const OP_NAME = str({ pattern: '^[a-z][a-z0-9]*\\.[a-z][a-z0-9_]*$' });
const summaryRow = obj({ name: str(), kind: oneOf(['query', 'command', 'job']), context: str(), summary: str() }, [
  'name',
  'kind',
  'context',
  'summary',
]);
const effective = obj(
  {
    key: str(),
    value: { description: 'the effective value (its type is the setting schema)' },
    level: oneOf([...LEVELS]),
    setBy: str(),
    setAt: str(),
    locked: bool(),
    ignored: arr(
      obj({ level: oneOf([...LEVELS]), reason: oneOf(['level', 'locked', 'out_of_range', 'not_allowed', 'direction', 'invalid']) }, [
        'level',
        'reason',
      ]),
    ),
  },
  ['key', 'value', 'level', 'locked', 'ignored'],
);

export const FOUNDATION_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'ops.describe',
    context: 'C22',
    summary: 'The full descriptor of one operation: input and output schemas, errors, events, examples.',
    audiences: ['learner', 'teacher', 'admin', 'agent', 'service'],
    input: obj({ name: OP_NAME }, ['name']),
    output: obj({ descriptor: open('an OperationDescriptor') }, ['descriptor']),
    errors: ['ops.unknown'],
    examples: [{ title: 'Describe a query', audience: 'agent', input: { name: 'platform.get_effective_setting' } }],
    nextActions: ['ops.search'],
    runs: 'both',
    mcp: true,
  }),
  query({
    name: 'ops.search',
    context: 'C22',
    summary: 'Find operations by words, context, kind or audience, without loading the whole registry.',
    audiences: ['learner', 'teacher', 'admin', 'agent', 'service'],
    input: obj({
      q: str({ maxLength: 200 }),
      context: str({ pattern: '^C[0-9]{1,2}$' }),
      kind: oneOf(['query', 'command', 'job']),
      audience: str(),
      limit: int({ minimum: 1, maximum: 50 }),
    }),
    output: obj({ operations: arr(summaryRow), total: int({ minimum: 0 }) }, ['operations', 'total']),
    examples: [{ title: 'Settings operations', audience: 'agent', input: { q: 'setting' } }],
    nextActions: ['ops.describe'],
    runs: 'both',
    mcp: true,
  }),
  query({
    name: 'jobs.get',
    context: 'C22',
    summary: 'The state, progress and result of a job (an operation of kind job returns its handle).',
    input: obj({ id: str({ minLength: 1 }) }, ['id']),
    output: obj(
      {
        id: str(),
        operation: str(),
        state: oneOf(['queued', 'running', 'done', 'failed', 'cancelled']),
        progress: { type: 'number', minimum: 0, maximum: 1 },
        result: open('the operation result when done'),
        error: open('problem details when failed'),
      },
      ['id', 'operation', 'state'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'A running rebuild', audience: 'learner', input: { id: 'job_1' } }],
    runs: 'both',
  }),
  query({
    name: 'jobs.list',
    context: 'C22',
    summary: 'The jobs of the caller, newest first.',
    input: obj({
      state: oneOf(['queued', 'running', 'done', 'failed', 'cancelled']),
      cursor: str(),
      limit: int({ minimum: 1, maximum: 100 }),
    }),
    output: obj({ jobs: arr(obj({ id: str(), operation: str(), state: str() }, ['id', 'operation', 'state'])), next: str() }, ['jobs']),
    pagination: 'cursor',
    examples: [{ title: 'Running jobs', audience: 'learner', input: { state: 'running' } }],
    runs: 'both',
  }),
  command({
    name: 'jobs.cancel',
    context: 'C22',
    summary: 'Cancel a queued or running job; a finished job is left as it is.',
    input: obj({ id: str({ minLength: 1 }) }, ['id']),
    output: obj({ id: str(), state: oneOf(['cancelled', 'done', 'failed']) }, ['id', 'state']),
    errors: ['state.not_found'],
    emits: ['JobCancelled'],
    examples: [{ title: 'Cancel a rebuild', audience: 'learner', input: { id: 'job_1' } }],
    runs: 'both',
  }),
  query({
    name: 'platform.get_effective_setting',
    context: 'C22',
    summary: 'The effective value of a setting for a scope, with its provenance (which level, by whom, when, what was ignored).',
    audiences: ['learner', 'teacher', 'admin', 'agent', 'service'],
    input: obj(
      {
        key: str({ minLength: 1, maxLength: 120 }),
        scope: obj({ tenant: str(), unit: arr(str()), programme: str(), section: str(), group: str(), person: str() }),
      },
      ['key'],
    ),
    output: effective,
    errors: ['settings.unknown'],
    examples: [
      {
        title: 'The mastery threshold of a learner',
        audience: 'learner',
        input: { key: 'learning.mastery.autonomous_threshold' },
        output: { key: 'learning.mastery.autonomous_threshold', value: 0.85, level: 'platform', locked: false, ignored: [] },
      },
      { title: 'An unknown key', audience: 'agent', input: { key: 'nope' }, error: 'settings.unknown' },
    ],
    runs: 'both',
    mcp: true,
  }),
  command({
    name: 'platform.set_setting',
    context: 'C22',
    summary:
      'Set (or clear, with value null) a setting at one level; refused when the level is not allowed, locked above, or out of range.',
    audiences: ['learner', 'teacher', 'admin'],
    input: obj(
      {
        key: str({ minLength: 1, maxLength: 120 }),
        level: oneOf([...LEVELS]),
        target: str(),
        value: { description: 'the new value, or null to clear it' },
        lock: bool(),
      },
      ['key', 'level', 'value'],
    ),
    output: effective,
    errors: ['settings.unknown', 'settings.level', 'settings.locked', 'settings.out_of_range', 'settings.invalid'],
    emits: ['SettingChanged'],
    examples: [
      {
        title: 'A learner picks a 25-minute session',
        audience: 'learner',
        input: { key: 'learning.session.default_minutes', level: 'person', value: 25 },
      },
    ],
    runs: 'both',
  }),
  command({
    name: 'platform.set_flag',
    context: 'C22',
    summary: 'Set the rollout mode of a feature flag (disabled, observe_only, soft_block, hard_block) at one level.',
    audiences: ['admin', 'teacher', 'learner'],
    scope: 'platform:write',
    input: obj({ key: str({ minLength: 1, maxLength: 120 }), level: oneOf([...LEVELS]), target: str(), mode: oneOf([...ROLLOUT]) }, [
      'key',
      'level',
      'mode',
    ]),
    output: effective,
    errors: ['settings.unknown', 'settings.level', 'settings.locked', 'settings.out_of_range'],
    emits: ['FlagChanged'],
    examples: [
      {
        title: 'Run the wellbeing agent in the shadow',
        audience: 'admin',
        input: { key: 'agents.wellbeing.rollout', level: 'tenant', mode: 'observe_only' },
      },
    ],
    runs: 'both',
  }),
  query({
    name: 'platform.list_plugins',
    context: 'C22',
    summary: 'The plugins this app knows, with their kind, version, permissions, origin and whether they are enabled.',
    audiences: ['learner', 'admin', 'agent'],
    input: obj({ kind: str() }),
    output: obj(
      {
        plugins: arr(
          obj(
            {
              id: str(),
              kind: str(),
              version: str(),
              origin: oneOf(['first-party', 'third-party']),
              permissions: arr(str()),
              enabled: bool(),
            },
            ['id', 'kind', 'version', 'origin', 'permissions', 'enabled'],
          ),
        ),
      },
      ['plugins'],
    ),
    examples: [{ title: 'The signal detectors', audience: 'admin', input: { kind: 'signal-detector' } }],
    runs: 'both',
  }),
  command({
    name: 'platform.enable_plugin',
    context: 'C22',
    summary: 'Enable or disable a plugin for a scope (its manifest and sandbox are checked first).',
    audiences: ['admin', 'learner'],
    input: obj({ id: str({ pattern: '^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$' }), enabled: bool(), level: oneOf([...LEVELS]) }, [
      'id',
      'enabled',
    ]),
    output: obj({ id: str(), enabled: bool() }, ['id', 'enabled']),
    errors: ['plugin.unknown', 'plugin.sandbox'],
    emits: ['PluginEnabled'],
    examples: [{ title: 'Turn a detector off', audience: 'learner', input: { id: 'pace@1', enabled: false } }],
    runs: 'both',
  }),
  query({
    name: 'agents.get_decision_record',
    context: 'C16',
    summary: "One agent decision's record: inputs, versions, candidates, checks, reasons, outcome and overrides (AI Act art. 12).",
    audiences: ['learner', 'teacher', 'admin', 'agent'],
    input: obj({ id: str({ minLength: 1 }) }, ['id']),
    output: obj({ record: open('a DecisionRecord (src/features/compliance/domain/decision-record.ts)') }, ['record']),
    errors: ['records.not_found'],
    examples: [{ title: 'Why was this exercise chosen', audience: 'learner', input: { id: 'dr_0001' } }],
    runs: 'device',
    mcp: true,
  }),
];
