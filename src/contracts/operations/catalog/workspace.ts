/**
 * Terminal workspaces (docs/adr/072 "Phase 4b"), context C13 (learning), on the server (noema-api): a learner's small Linux
 * machine with a terminal for a tool task (terminal@1), on the server runner under gVisor, without network; one per learner,
 * closed after 15 minutes without typing and after 2 hours at most. The terminal itself is a WebSocket of the API
 * (GET /v1/workspaces/terminal?ticket=…) that takes the one-time ticket code.open_workspace answers with (a browser cannot put
 * a token on a WebSocket). The operations are code.* (the area of the server runner, scope code:write).
 */
import { command } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { WORKSPACE_CWD_RE, WORKSPACE_ID_RE, WORKSPACE_IMAGE_IDS, WORKSPACE_LIM, WORKSPACE_PATH_RE } from '../../workspaces.ts';

const workspace = obj(
  {
    id: str({ pattern: WORKSPACE_ID_RE.source }),
    status: oneOf(['starting', 'on', 'idle', 'closed'], { description: 'idle: no typing for 13 min, it closes in 2 min' }),
    image: oneOf(WORKSPACE_IMAGE_IDS),
    activity: str(),
    startedAt: int({ minimum: 0 }),
    lastActiveAt: int({ minimum: 0 }),
    idleAt: int({ minimum: 0, description: 'when it closes if nobody types (epoch ms)' }),
    closesAt: int({ minimum: 0, description: 'when it closes in any case, 2 h after it opened (epoch ms)' }),
    end: oneOf(['idle', 'cap', 'closed', 'replaced', 'failed']),
  },
  ['id', 'status', 'image', 'activity', 'startedAt', 'lastActiveAt', 'idleAt', 'closesAt'],
);
const sample = {
  id: 'k3j9x0q2m8w1v7c5b4n6',
  status: 'on',
  image: 'workspace',
  activity: 'git-first-commit',
  startedAt: 1798100000000,
  lastActiveAt: 1798100000000,
  idleAt: 1798100900000,
  closesAt: 1798107200000,
};

export const WORKSPACE_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'code.open_workspace',
    context: 'C13',
    summary: 'Open the learner’s terminal workspace for a tool task (or get the open one back) and a one-time ticket for its terminal.',
    description:
      'One workspace per learner: the same activity gets its workspace back, another activity closes the first. It is a small Linux machine on the server runner under gVisor with no network, its home holding the task’s files; it closes after 15 minutes without typing and after 2 hours at most. The answer carries a ticket for the terminal’s WebSocket (path): bound to the person and the workspace, good for 30 seconds, taken once; open again to reconnect. With workspaceId, only that workspace is reconnected: one that has closed answers workspace.closed. At most 10 new workspaces in 10 minutes and 30 tickets a minute per person. No runner configured or none answering: runner.unavailable.',
    audiences: ['learner'],
    scope: 'code:write',
    runs: 'server',
    mcp: false,
    input: obj(
      {
        activityId: str({ pattern: '^[a-z0-9][a-z0-9-]{1,60}$' }),
        workspaceId: str({ pattern: WORKSPACE_ID_RE.source, description: 'reconnect to this workspace only (Reconnect)' }),
        image: oneOf(WORKSPACE_IMAGE_IDS, { description: 'the workspace image the task names (default workspace)' }),
        files: arr(
          obj(
            {
              path: str({ pattern: WORKSPACE_PATH_RE.source, maxLength: WORKSPACE_LIM.pathChars }),
              text: str({ maxLength: WORKSPACE_LIM.filesKb * 1024 }),
            },
            ['path', 'text'],
          ),
          { maxItems: WORKSPACE_LIM.files, description: `the task’s starting files (at most ${String(WORKSPACE_LIM.filesKb)} KB in all)` },
        ),
        cwd: str({
          pattern: WORKSPACE_CWD_RE.source,
          maxLength: WORKSPACE_LIM.pathChars,
          description: 'where the terminal starts, under the home',
        }),
      },
      ['activityId'],
    ),
    output: obj(
      {
        workspace,
        reused: bool({ description: 'the workspace was open already (its files are as the learner left them)' }),
        ticket: str(),
        path: str({ description: 'the terminal WebSocket’s path on the API, with the ticket' }),
        expiresAt: int({ minimum: 0, description: 'the ticket is good until then (epoch ms)' }),
      },
      ['workspace', 'reused', 'ticket', 'path', 'expiresAt'],
    ),
    errors: ['rate.limited', 'runner.unavailable', 'runner.busy', 'sandbox.failed', 'workspace.closed'],
    emits: ['WorkspaceOpened'],
    idempotent: false,
    timeoutMs: 120_000,
    costClass: 'high',
    examples: [
      {
        title: 'A Git task',
        audience: 'learner',
        input: {
          activityId: 'git-first-commit',
          image: 'workspace',
          files: [{ path: 'project/README.md', text: '# My project\n' }],
          cwd: 'project',
        },
        output: {
          workspace: sample,
          reused: false,
          ticket: 'v1.e30.c2ln',
          path: '/v1/workspaces/terminal?ticket=v1.e30.c2ln',
          expiresAt: 1798100030000,
        },
      },
      {
        title: 'Reconnect to a workspace that closed',
        audience: 'learner',
        input: { activityId: 'git-first-commit', workspaceId: sample.id },
        error: 'workspace.closed',
      },
      {
        title: 'No runner in this deployment',
        audience: 'learner',
        input: { activityId: 'git-first-commit' },
        error: 'runner.unavailable',
      },
    ],
  }),
  command({
    name: 'code.close_workspace',
    context: 'C13',
    summary: 'Close the learner’s workspace: it is removed with its files (Restart workspace closes it and opens a new one).',
    audiences: ['learner'],
    scope: 'code:write',
    runs: 'server',
    mcp: false,
    input: obj({ workspaceId: str({ pattern: WORKSPACE_ID_RE.source }) }, ['workspaceId']),
    output: obj({ closed: bool() }, ['closed']),
    errors: ['runner.unavailable'],
    emits: ['WorkspaceClosed'],
    idempotent: true,
    timeoutMs: 30_000,
    examples: [{ title: 'Close', audience: 'learner', input: { workspaceId: sample.id }, output: { closed: true } }],
  }),
];
