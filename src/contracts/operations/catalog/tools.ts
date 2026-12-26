/**
 * A tool task's check in the learner's own account (docs/adr/057, docs/TOOL_TASKS.md §7), context C13 (learning), on the
 * server (noema-api). The device observes LocalStack itself; a real or free account answers only to the learner's own key,
 * and AWS's APIs answer no browser, so that check goes through our API: the key travels in the call's credential header
 * (Noema-Tool-Credential), never in the input, and is used for that one call only — not kept with the idempotency receipt,
 * not logged, not stored. The answer is the same report the device's engine gives; the event names ids and counts only.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { ASSERTION_OPS, TOOL_LIM } from '../../tool-task.ts';
import { CHECK_BODY_BYTES, COMPANION_LIM, LOCAL_NONCE_RE } from '../../companion.ts';

/** the operations that take the learner's tool credential (the HTTP adapter refuses the header on any other) */
export const TOOL_CREDENTIAL_OPERATIONS: ReadonlySet<string> = new Set(['learn.check_tool_task']);

const ID = str({ pattern: '^[a-z0-9][a-z0-9-]{1,60}$' });
const assertion = obj(
  {
    id: str({ pattern: '^[a-z][a-z0-9-]{0,40}$' }),
    label: str({ maxLength: 64 }),
    weight: num({ minimum: 0 }),
    path: str({ minLength: 1, maxLength: TOOL_LIM.path }),
    op: oneOf(ASSERTION_OPS),
    value: { description: 'equals, includes: a JSON value' },
    pattern: str({ maxLength: TOOL_LIM.pattern }),
    min: num(),
    max: num(),
    quantifier: oneOf(['all', 'any']),
  },
  ['id', 'path', 'op'],
);
const result = obj(
  { id: str(), label: { type: ['string', 'null'] }, ok: bool(), weight: num(), found: int({ minimum: 0 }), got: str({ maxLength: 200 }) },
  ['id', 'label', 'ok', 'weight', 'found'],
);

export const TOOL_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'learn.check_tool_task',
    context: 'C13',
    summary:
      'Check a tool task in the learner’s own account (AWS, Databricks, Fabric, Foundry): observe the tool with the learner’s key and grade the task’s assertions.',
    description:
      'The key comes in the Noema-Tool-Credential header (base64url of {kind, id, secret, session?, tenant?}; kind aws-keys, token or entra-client), for this call only: it is not part of the input, not kept with the idempotency receipt, not logged and not stored. The server reaches only the tool’s own hosts (TOOL_CATALOG apiHosts) in a checked region; a learner’s own host (Databricks, Foundry) must match them and resolve to a public address. With publisher and subject, or with tenantId (which then needs them), the checks, pass and queries come from the published pack and never from the input: such a check is refused (input.constraint, rule tool.published, params.reason unnamed, no-source, unreadable, no-task or other-tool; not retryable) when the published task cannot be read, and a published grade answers pack {sha256, version?, differs} (differs: the device’s copy, packVersion or its checks, is not the published one: update the course). Only a learner’s own local pack is graded with the assertions sent (assertionsFrom device). Patterns of matches run in linear time, at most 10 per task, sharing one step budget and a time bound per check; the published pack is read with a size cap and cached a few minutes. At most 30 checks a minute and two at a time per person. LocalStack is checked on the device, not here. A terminal task (terminal@1, environment workspace) is observed in the learner’s own workspace on the server runner (scope: its id; another person’s is refused as closed) by a fixed read-only probe, and needs no key. A Blender or Wireshark task (blender@1, wireshark@1) is observed the same way and also by its image’s own probe of the files its published task names (workspace.probe), never of files the device names; a probe output that is cut or unreadable is refused (workspace.probe), never graded. On the learner’s own computer (environment companion: fusion@1, blender@1) the Noema Companion takes the snapshot and the device sends its probe line (probeLine) with a nonce of learn.tool_nonce for this person and activity, taken once: only a published task is graded here (with its published checks), the line is parsed with the same parser as on the device, a wrong or used nonce, a cut line or one over its cap is refused, never graded, and the answer and the event say observedOn learner-device.',
    audiences: ['learner'],
    runs: 'server',
    mcp: false,
    input: obj(
      {
        activityId: ID,
        subject: str({ maxLength: 200 }),
        tenantId: str({
          pattern: '^tn_[A-Za-z0-9_-]{6,64}$',
          description: 'the institution the task was given in (its audit log records the check)',
        }),
        tool: str({ pattern: '^[a-z][a-z0-9-]{0,30}@[1-9][0-9]{0,2}$' }),
        environment: oneOf(['real', 'free-account', 'workspace', 'companion']),
        region: str({ pattern: '^[a-z]{2}(-[a-z]+)+-\\d{1,2}$' }),
        host: str({
          pattern: '^[a-z0-9][a-z0-9.-]{2,252}$',
          description:
            'the learner’s own host, for a tool whose hosts differ per learner (a Databricks workspace, a Foundry stack): one of the tool’s apiHosts, never an address',
        }),
        scope: str({
          maxLength: 120,
          description: 'where inside the tool to look (a Foundry folder or project RID; the learner’s own workspace id for terminal@1)',
        }),
        queries: arr(
          obj(
            {
              id: str({ pattern: '^[a-z][a-z0-9-]{0,40}$' }),
              sql: str({ minLength: 1, maxLength: 4000 }),
              rows: int({ minimum: 1, maximum: 50 }),
            },
            ['id', 'sql'],
          ),
          {
            maxItems: 5,
            description:
              'the task’s fixed read-only SELECT statements (Databricks), as the pack declares them; refused unless each is one read-only SELECT',
          },
        ),
        publisher: str({
          pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
          description:
            'the publisher of the public pack the task comes from: with subject, the server grades with the published task’s checks',
        }),
        packVersion: str({
          maxLength: 64,
          description:
            'the version of the device’s copy of the pack (its "version"): the answer’s pack.differs says when the published one is another',
        }),
        assertions: arr(assertion, { minItems: 1, maxItems: TOOL_LIM.assertions }),
        hintsUsed: int({ minimum: 0, maximum: 100 }),
        pass: num({ minimum: 0, maximum: 1 }),
        probe: bool({
          description:
            'a link test (Linked tools): one assertion, only the part of the tool it names is read; no event and no audit entry, and never with tenantId or publisher',
        }),
        probeLine: str({
          maxLength: COMPANION_LIM.lineBytes,
          description:
            'environment companion (docs/adr/083): the probe’s output the Companion gave the learner’s device (one line NOEMA-PROBE <nonce> <json>), unparsed; the server parses it with the tool’s own parser',
        }),
        nonce: str({
          pattern: LOCAL_NONCE_RE.source,
          description: 'environment companion: the nonce learn.tool_nonce issued for this person and activity (single-use, 5 minutes)',
        }),
      },
      ['activityId', 'tool', 'environment', 'assertions', 'hintsUsed'],
    ),
    output: obj(
      {
        score: num({ minimum: 0, maximum: 1 }),
        passed: bool(),
        detail: str({ maxLength: 500 }),
        results: arr(result),
        observedAt: str(),
        partial: arr(obj({ key: str(), code: str() }, ['key', 'code'])),
        observedOn: oneOf(['learner-device'], {
          description:
            'environment companion: the snapshot was taken on the learner’s own computer (by the Companion) and sent by their device; graded here with the published checks',
        }),
        assertionsFrom: oneOf(['published', 'device'], {
          description:
            'where the checks graded came from: the published pack, or (a learner’s own unpublished or local pack) the device — a device grade proves nothing to anyone else and never reaches an audit log',
        }),
        probe: bool({ description: 'the answer of a link test: nothing was recorded' }),
        pack: obj(
          {
            sha256: str({ pattern: '^[0-9a-f]{64}$' }),
            version: str({ maxLength: 64 }),
            differs: bool({
              description:
                'the device’s copy of the course (packVersion, or its checks without their labels) is not the published pack: ask the learner to update the course',
            }),
          },
          ['sha256', 'differs'],
          { description: 'a published grade: the pack its checks were read from' },
        ),
        saved: obj(
          {
            file: str({
              maxLength: 256,
              description:
                'the home-relative path of the learner’s work among the task’s probe targets: the first that is not a starting file (a Wireshark export), else the first (a .blend)',
            }),
            at: str({ description: 'when that file was saved (ISO 8601), as its probe read it' }),
            problem: oneOf(['missing', 'unreadable', 'too-big', 'not-read'], {
              description:
                'the file could not be read: missing (not saved yet), unreadable (not a file of the program, or one that crashed its probe), too-big, not-read (the probe ran out of time or bytes before it: check again)',
            }),
            others: arr(
              obj(
                {
                  file: str({ maxLength: 256 }),
                  problem: oneOf(['missing', 'unreadable', 'too-big', 'not-read']),
                },
                ['file', 'problem'],
              ),
              { maxItems: 7, description: 'the task’s other probe targets that could not be read, and why' },
            ),
          },
          ['file'],
          {
            description:
              'a Blender or Wireshark task (blender@1, wireshark@1): the saved file its image’s probe read, so the device can say “Checked <file> as saved at <time>” (the live program is never read)',
          },
        ),
      },
      ['score', 'passed', 'detail', 'results', 'observedAt'],
    ),
    errors: [
      'tool.credential_missing',
      'tool.denied',
      'tool.unreachable',
      'dependency.timeout',
      'plugin.unknown',
      'input.constraint',
      'dependency.unavailable',
      'rate.limited',
      'workspace.probe',
    ],
    emits: ['ToolTaskChecked'],
    idempotent: true,
    // a probe line of up to 1 MiB, every character escaped, and the task's checks (docs/adr/083, docs/adr/029)
    maxBodyBytes: CHECK_BODY_BYTES,
    // above a workspace tool's own time (phase 5: Blender's probes 40 s in all, workspaceCheckMs), so a client that honours
    // this never gives up first
    timeoutMs: 45_000,
    costClass: 'medium',
    examples: [
      {
        title: 'A versioned bucket in the learner’s own account',
        audience: 'learner',
        input: {
          activityId: 's3-versioning',
          tool: 'aws@1',
          environment: 'real',
          region: 'eu-central-1',
          assertions: [{ id: 'versioned', path: 's3.buckets[name=noema-logs].versioning', op: 'equals', value: 'Enabled' }],
          hintsUsed: 0,
        },
        output: {
          score: 1,
          passed: true,
          detail: '+versioned',
          results: [{ id: 'versioned', label: null, ok: true, weight: 1, found: 1, got: 'Enabled' }],
          observedAt: '2026-12-24T09:00:00.000Z',
        },
      },
      {
        title: 'No key in the header',
        audience: 'learner',
        input: {
          activityId: 's3-versioning',
          tool: 'aws@1',
          environment: 'real',
          assertions: [{ id: 'b', path: 's3.buckets', op: 'exists' }],
          hintsUsed: 0,
        },
        error: 'tool.credential_missing',
      },
    ],
  }),
  query({
    name: 'learn.tool_nonce',
    context: 'C13',
    summary: 'A single-use nonce for one check of a published tool task on the learner’s own computer (the Noema Companion’s probe).',
    description:
      'The learner’s device asks for it just before the Companion runs the program’s probe, hands it to the probe, and sends it back with the probe’s line to learn.check_tool_task (environment companion). It is bound to the person, the pack (publisher and subject, as sent here and to the check) and the activity, good for 5 minutes and taken once, so a line cannot be replayed across checks; it holds nothing secret and nothing is stored when it is issued (a hash keyed with a secret the API replicas share; each API keeps the nonces it has taken until they expire). Sent as POST and never cached. At most 30 a minute per person.',
    audiences: ['learner'],
    scope: 'learn:write',
    runs: 'server',
    mcp: false,
    // not a secret, but never answered from a kept copy: sent as POST with the input in the body and never cached, so a
    // used nonce can never come back from a validator's 304 (phase 6 review 1, C1)
    sensitiveInput: true,
    input: obj(
      {
        activityId: ID,
        publisher: str({ pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' }),
        subject: str({ maxLength: 200 }),
      },
      ['activityId'],
    ),
    output: obj(
      {
        nonce: str({ pattern: LOCAL_NONCE_RE.source }),
        expiresAt: int({ minimum: 0, description: 'it is good until then (epoch ms), once' }),
      },
      ['nonce', 'expiresAt'],
    ),
    errors: ['rate.limited', 'dependency.unavailable'],
    timeoutMs: 5_000,
    examples: [
      {
        title: 'Before Fusion’s check',
        audience: 'learner',
        input: { activityId: 'fusion-first-bracket', publisher: '0f8fad5b-d9cb-469f-a165-70867728950e', subject: 'fusion' },
        output: { nonce: '5f3a9c0e1b2d4f6a8c0e2b4d6f8a0c1e', expiresAt: 1798100300000 },
      },
    ],
  }),
];
