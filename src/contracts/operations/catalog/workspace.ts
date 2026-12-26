/**
 * Terminal workspaces (docs/adr/072 "Phase 4b"), context C13 (learning), on the server (noema-api): a learner's small Linux
 * machine with a terminal for a tool task (terminal@1), on the server runner under gVisor, without network; one per learner,
 * closed after 15 minutes without typing and after 2 hours at most. The terminal itself is a WebSocket of the API
 * (GET /v1/workspaces/terminal?ticket=…) that takes the one-time ticket code.open_workspace answers with (a browser cannot put
 * a token on a WebSocket). The operations are code.* (the area of the server runner, scope code:write).
 *
 * Phase 4c (docs/adr/072 "Phase 4c: streamed programs"): a desktop workspace (kind desktop, image desktop) is a GUI program
 * streamed to the browser, by Selkies (WebRTC: code.stream_ice gives the ICE servers) or KasmVNC (a WebSocket); each stream
 * is a WebSocket of the API (GET /v1/workspaces/stream/<kind>?ticket=…) with a one-time ticket of code.stream_ticket.
 */
import { command } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { ALL_WORKSPACE_IMAGE_IDS, WORKSPACE_CWD_RE, WORKSPACE_ID_RE, WORKSPACE_LIM, WORKSPACE_PATH_RE } from '../../workspaces.ts';
import { STREAM_KINDS } from '../../streams.ts';

const workspace = obj(
  {
    id: str({ pattern: WORKSPACE_ID_RE.source }),
    status: oneOf(['starting', 'on', 'idle', 'closed'], { description: 'idle: no typing for 13 min, it closes in 2 min' }),
    image: oneOf(ALL_WORKSPACE_IMAGE_IDS),
    activity: str(),
    startedAt: int({ minimum: 0 }),
    lastActiveAt: int({ minimum: 0 }),
    idleAt: int({ minimum: 0, description: 'when it closes if nobody types (epoch ms)' }),
    closesAt: int({ minimum: 0, description: 'when it closes in any case, 2 h after it opened (epoch ms)' }),
    end: oneOf(['idle', 'cap', 'closed', 'replaced', 'failed']),
    kind: oneOf(['terminal', 'desktop'], { description: 'left out: terminal' }),
    streams: arr(oneOf(STREAM_KINDS), { description: 'a desktop: the streams it serves, the preferred first' }),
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

const desktopSample = { ...sample, id: 'd3j9x0q2m8w1v7c5b4n6', image: 'desktop', activity: 'blender-first-cube', kind: 'desktop' };
const purpose = oneOf(STREAM_KINDS, { description: 'selkies (WebRTC) or kasmvnc (RFB over a WebSocket)' });
const streamTicket = {
  path: str({ description: 'the stream WebSocket’s path on the API, with the ticket (/v1/workspaces/stream/<kind>?ticket=…)' }),
  ticket: str(),
  expiresAt: int({ minimum: 0, description: 'the ticket is good until then (epoch ms), once' }),
  purpose,
  workspaceId: str({ pattern: WORKSPACE_ID_RE.source }),
};
const iceServer = obj(
  { urls: arr(str()), username: str(), credential: str({ description: 'the TURN REST scheme’s: good until expiresAt' }) },
  ['urls'],
);

export const WORKSPACE_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'code.open_workspace',
    context: 'C13',
    summary: 'Open the learner’s terminal workspace for a tool task (or get the open one back) and a one-time ticket for its terminal.',
    description:
      'One workspace per learner: the same activity gets its workspace back, another activity closes the first. A task of a published pack names it (publisher, subject): the server reads the task from the published pack and opens the image, files and folder the pack names, not those sent; a task that is not there, or not a workspace task, is refused (input.constraint, rule workspace.published). A local pack’s task cannot be checked: it may open a terminal workspace, and a desktop only where the deployment allows it (NOEMA_RUNNER_DESKTOPS=all; by default a desktop needs a published task). It is a small Linux machine on the server runner under gVisor with no network, its home holding the task’s files; it closes after 15 minutes without typing and after 2 hours at most. The answer carries a ticket for the terminal’s WebSocket (path): bound to the person and the workspace, good for 30 seconds, taken once; open again to reconnect. With workspaceId, only that workspace is reconnected: one that has closed answers workspace.closed. At most 10 new workspaces in 10 minutes and 30 tickets a minute per person. No runner configured or none answering: runner.unavailable. A desktop task of a published pack may also name the file its program opens (workspace.open) and binary starting files (workspace.blobs), which the server reads from the published pack before it opens anything and uploads into the new desktop before its program starts; a file that cannot be read opens nothing (input.constraint, rule workspace.published), and a file that cannot be uploaded closes the new desktop and answers why.',
    audiences: ['learner'],
    scope: 'code:write',
    runs: 'server',
    mcp: false,
    input: obj(
      {
        activityId: str({ pattern: '^[a-z0-9][a-z0-9-]{1,60}$' }),
        publisher: str({
          pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
          description: 'the published pack the task comes from (its publisher), with subject',
        }),
        subject: str({ pattern: '^[a-z0-9][a-z0-9-]{1,60}$', description: 'the published pack’s id, with publisher' }),
        kind: oneOf(['terminal', 'desktop'], {
          description: 'when given, the image must be of this kind (desktop: default image desktop)',
        }),
        workspaceId: str({ pattern: WORKSPACE_ID_RE.source, description: 'reconnect to this workspace only (Reconnect)' }),
        image: oneOf(ALL_WORKSPACE_IMAGE_IDS, {
          description: 'the workspace image the task names (default workspace; a desktop task: desktop)',
        }),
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
        workspaceId: str({ pattern: WORKSPACE_ID_RE.source }),
        reused: bool({ description: 'the workspace was open already (its files are as the learner left them)' }),
        ticket: str({ description: 'a terminal’s (a desktop gets a ticket per stream: code.stream_ticket)' }),
        path: str({ description: 'the terminal WebSocket’s path on the API, with the ticket' }),
        expiresAt: int({ minimum: 0, description: 'the ticket is good until then (epoch ms)' }),
        streams: arr(oneOf(STREAM_KINDS), {
          description: 'a desktop: the streams it serves here (selkies only where the API has a TURN server)',
        }),
      },
      ['workspace', 'workspaceId', 'reused'],
    ),
    errors: [
      'input.invalid',
      'input.constraint',
      'rate.limited',
      'runner.unavailable',
      'runner.busy',
      'sandbox.failed',
      'workspace.closed',
      'dependency.unavailable',
    ],
    emits: ['WorkspaceOpened'],
    idempotent: false,
    // above the API's own wait for the runner (OPEN_TIMEOUT_MS, 150 s: a cold pod on Kubernetes), so a client that honours
    // this never gives up first (review 2 S8); phase 5: plus the uploads of a desktop's starting files (UPLOAD_BUDGET_MS,
    // 90 s) after it opened
    timeoutMs: 250_000,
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
          workspaceId: sample.id,
          reused: false,
          ticket: 'v1.e30.c2ln',
          path: '/v1/workspaces/terminal?ticket=v1.e30.c2ln',
          expiresAt: 1798100030000,
        },
      },
      {
        title: 'A desktop (a streamed program)',
        audience: 'learner',
        input: { activityId: 'blender-first-cube', kind: 'desktop', image: 'desktop' },
        output: {
          workspace: { ...desktopSample, streams: ['selkies', 'kasmvnc'] },
          workspaceId: desktopSample.id,
          reused: false,
          streams: ['selkies', 'kasmvnc'],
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
  command({
    name: 'code.stream_ticket',
    context: 'C13',
    summary: 'A one-time ticket for one stream of the learner’s desktop workspace (Selkies’ signalling or KasmVNC’s WebSocket).',
    description:
      'The ticket is bound to the person, the workspace and the stream’s kind, good for 30 seconds and taken once by the stream’s WebSocket on the API (path); a ticket of another kind, or a terminal’s, opens nothing there. Only for the person’s own open desktop and a kind it serves (workspace.closed, input.invalid). 30 tickets a minute per person, the terminal’s included.',
    audiences: ['learner'],
    scope: 'code:write',
    runs: 'server',
    mcp: false,
    input: obj({ workspaceId: str({ pattern: WORKSPACE_ID_RE.source }), purpose }, ['workspaceId', 'purpose']),
    output: obj(streamTicket, ['path', 'ticket', 'expiresAt', 'purpose', 'workspaceId']),
    errors: ['input.invalid', 'rate.limited', 'runner.unavailable', 'workspace.closed'],
    emits: ['StreamTicketIssued'],
    idempotent: false,
    timeoutMs: 30_000,
    examples: [
      {
        title: 'KasmVNC',
        audience: 'learner',
        input: { workspaceId: desktopSample.id, purpose: 'kasmvnc' },
        output: {
          path: '/v1/workspaces/stream/kasmvnc?ticket=v1.e30.c2ln',
          ticket: 'v1.e30.c2ln',
          expiresAt: 1798100030000,
          purpose: 'kasmvnc',
          workspaceId: desktopSample.id,
        },
      },
      {
        title: 'A workspace that closed',
        audience: 'learner',
        input: { workspaceId: desktopSample.id, purpose: 'selkies' },
        error: 'workspace.closed',
      },
    ],
  }),
  command({
    name: 'code.stream_ice',
    context: 'C13',
    summary: 'The ICE servers of a desktop’s WebRTC stream (Selkies): our TURN server with credentials good while the desktop is open.',
    description:
      'For the person’s own open desktop that offers selkies (workspaceId; else workspace.closed or input.invalid). TURN credentials of the TURN REST scheme (username "<expiry>:<label>", password an HMAC of the TURN server’s secret), labelled with no person’s id, good until the desktop closes and 10 minutes more, so that the TURN server keeps relaying while the stream lasts; the same desktop gets the same username every time. iceTransportPolicy is relay: the browser reaches the desktop only through the TURN server. Without a TURN server the list is empty (and no desktop offers selkies). Counts against the 30 tickets a minute.',
    audiences: ['learner'],
    scope: 'code:write',
    runs: 'server',
    mcp: false,
    input: obj({ workspaceId: str({ pattern: WORKSPACE_ID_RE.source, description: 'the desktop the stream is of' }) }, ['workspaceId']),
    output: obj(
      {
        iceServers: arr(iceServer),
        iceTransportPolicy: oneOf(['relay', 'all']),
        expiresAt: int({ minimum: 0, description: 'the credentials are good until then (epoch ms)' }),
      },
      ['iceServers', 'iceTransportPolicy', 'expiresAt'],
    ),
    errors: ['input.invalid', 'rate.limited', 'runner.unavailable', 'workspace.closed'],
    emits: ['TurnCredentialsIssued'],
    idempotent: false,
    timeoutMs: 10_000,
    examples: [
      {
        title: 'TURN over UDP and over TLS on 443',
        audience: 'learner',
        input: { workspaceId: desktopSample.id },
        output: {
          iceServers: [
            {
              urls: ['turn:turn.example.org:3478?transport=udp', 'turns:turn.example.org:443?transport=tcp'],
              username: '1798107800:b0123456789abcdef',
              credential: 'c2FtcGxlLW9ubHk=',
            },
          ],
          iceTransportPolicy: 'relay',
          expiresAt: 1798107800000,
        },
      },
    ],
  }),
  command({
    name: 'code.stream_test',
    context: 'C13',
    summary: 'Test my connection: a stream of a small test desktop of the learner’s own, and a one-time ticket for it.',
    description:
      'Opens (or gets back) a test desktop that belongs to no task: it leaves the learner’s workspace open and closes after 10 minutes. Answers a ticket for the stream of the kind asked, as code.stream_ticket does. Counts as a new workspace (10 in 10 minutes) and as a ticket.',
    audiences: ['learner'],
    scope: 'code:write',
    runs: 'server',
    mcp: false,
    input: obj({ purpose }, ['purpose']),
    output: obj({ ...streamTicket, streams: arr(oneOf(STREAM_KINDS)) }, [
      'path',
      'ticket',
      'expiresAt',
      'purpose',
      'workspaceId',
      'streams',
    ]),
    errors: ['input.invalid', 'input.constraint', 'rate.limited', 'runner.unavailable', 'runner.busy', 'sandbox.failed'],
    emits: ['WorkspaceOpened', 'StreamTicketIssued'],
    idempotent: false,
    timeoutMs: 120_000,
    costClass: 'high',
    examples: [
      {
        title: 'KasmVNC',
        audience: 'learner',
        input: { purpose: 'kasmvnc' },
        output: {
          path: '/v1/workspaces/stream/kasmvnc?ticket=v1.e30.c2ln',
          ticket: 'v1.e30.c2ln',
          expiresAt: 1798100030000,
          purpose: 'kasmvnc',
          workspaceId: desktopSample.id,
          streams: ['kasmvnc'],
        },
      },
      { title: 'No runner in this deployment', audience: 'learner', input: { purpose: 'kasmvnc' }, error: 'runner.unavailable' },
    ],
  }),
];
