/**
 * Terminal workspaces on the runner (docs/adr/072 "Phase 4b"), over the Workspaces port: the sessions, their limits and
 * their terminal.
 *
 *   open     one workspace per learner (the owner: a hash of the person's id, never the id) and activity: the same
 *            activity again gets the same workspace back; another activity closes the first ("replaced"). The task's files
 *            go to /in with the runner's own rc file (/in/.noema/bashrc); at most `max` workspaces on this runner,
 *            of them at most maxPerImage of one image (Blender: 4) (runner.busy past either, retryable)
 *   connect  the terminal of a WebSocket: one shell per workspace, kept while the browser is away (a dropped connection
 *            reconnects to the same shell, and the last 64 KB it printed are replayed); a second connection replaces the
 *            first; typing (or Stay) is what keeps it open; a shell that ends (exit) is started again
 *   probe    the fixed read-only probe (PROBE_SCRIPT) with a fresh nonce → the snapshot of terminal@1; a desktop's files with
 *            their sha256; an image with a probe of its own (phase 5: Blender, Wireshark) runs it at the same time, with a
 *            nonce of its own and the task's probe targets as argv, and its parts (blender; wireshark, captures) join the
 *            snapshot. Its output cut at its cap, or without its one line, is refused (workspace.probe), never graded
 *   upload   a file into the home (phase 5: a task's blobs, after the open): Workspaces.upload, whose noema-put checks the
 *            sha256; once the open's announced uploads are all there, the runner writes ~/.noema/uploaded and the desktop's
 *            program starts (noema-desktop waits for it)
 *   stream   a desktop's stream (phase 4c, docs/adr/072 "Phase 4c"): a tunnel to one of its streamers (KasmVNC, Selkies'
 *            signalling) on the sandbox's loopback; what the browser sends on it, and a stream that is open, keep the desktop
 *            open as typing keeps a terminal (closed 15 min after the last stream went away, 2 h at most)
 *   sweep    closes a workspace 15 min after the last typing ("idle", said 2 min before: "Closes in 2 min") and 2 h
 *            after it opened ("cap"); removes at once every workspace of the backend that is not one of these sessions:
 *            what a runner that stopped left (its sessions were in its memory; one runner per backend, docs/adr/072). The
 *            composition runs it at start too
 * Opens of one owner run one after the other (review R6): a second open waits for the first, then reuses or replaces it, so
 * two quick opens never leave a sandbox nobody holds; a session closed while it started has its sandbox removed once
 * create returns.
 * Flow control (review R1): a browser that falls behind pauses the shell's or the streamer's stream until its socket
 * drains, so the runner holds at most a socket's buffer for it, whatever the program prints. The other way (review 2 S2):
 * a shell whose TTY takes no more input (its program reads no stdin) pauses the browser's WebSocket until the TTY drains,
 * so a flood of input waits in the sockets' buffers, whatever the browser sends. The scrollback is a ring of
 * SCROLLBACK_BYTES per terminal (review 2 S3).
 * A desktop's image (kind desktop) runs its own main process (DESKTOP_MAIN) and is ready when DESKTOP_READY exists; it serves
 * kasmvnc always and selkies only when the API can serve it (a TURN server) and the backend can put it on the stream network.
 * The test desktop of Test my connection (activity STREAM_TEST_ACTIVITY) neither replaces the learner's workspace nor is
 * replaced by it; it is lighter (DESKTOP_LIM.testCpus, testMemoryMb), closes DESKTOP_LIM.testGraceMs after its last stream
 * went away and after DESKTOP_LIM.testMs at the latest.
 * Every refusal for a workspace that is not the owner's is workspace.closed, the same as one that is gone: nobody learns
 * that another learner's workspace exists.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, OK_VOID, type AsyncResult, type Result } from '../../../kernel/result.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import {
  OWNER_RE,
  SHA256_RE,
  UPLOADED_MARK,
  WORKSPACE_BASHRC,
  WORKSPACE_HOME,
  WORKSPACE_IMAGES,
  WORKSPACE_LIM,
  WORKSPACE_PATH_RE,
  needsImageProbe,
  parseProbe,
  probeCommand,
  probeOptionsProblem,
  probeTargetsProblem,
  workspaceFilesProblem,
  type ProbeOptions,
  type TerminalClientMessage,
  type TerminalServerMessage,
  type WorkspaceEnd,
  type WorkspaceImage,
  type WorkspaceSnapshot,
  type WorkspaceState,
} from '../../../contracts/workspaces.ts';
import type { ByteStream, TerminalStream, WorkspaceSpec, Workspaces } from '../../../ports/workspaces.ts';
import { DESKTOP_LIM, DESKTOP_MAIN, DESKTOP_READY, STREAM_ENDPOINTS, STREAM_TEST_ACTIVITY } from '../../../contracts/desktops.ts';
import type { StreamKind } from '../../../contracts/streams.ts';
import { imageProbeCommand, parseImageProbe } from '../../../contracts/probes.ts';
import { wiresharkQueriesProblem } from '../../../contracts/probe-wireshark.ts';

export interface WorkspaceManagerDeps {
  readonly workspaces: Workspaces;
  /** the whole image reference of a workspace image */
  readonly imageOf: (image: WorkspaceImage) => string;
  readonly now: () => number;
  /** a new workspace id: 20 of [a-z0-9] */
  readonly newId: () => string;
  /** a new probe nonce: 32 hex */
  readonly newNonce: () => string;
  /** workspaces at once on this runner (default 20); the test desktops are counted apart: at most ceil(max / 4) more */
  readonly max?: number;
  /** at most this many workspaces of one image at once, within `max` (default MAX_PER_IMAGE: 4 Blender desktops, 3 CPUs
      and 4 GB each; runner-node.ts: NOEMA_RUNNER_MAX_BLENDER). The quota component is computed with it
      (cloud/runner/k8s/components/quota) */
  readonly maxPerImage?: Readonly<Record<string, number>>;
  readonly idleMs?: number;
  readonly maxMs?: number;
  readonly report?: (what: string, e: NoemaError) => void;
  /** the backend can put a desktop on the stream network, where the TURN server reaches it (Selkies' WebRTC) */
  readonly streamNetwork?: boolean;
  /** the sha256 (hex) of an upload's bytes (review P7: runner-node.ts gives node:crypto's, which does not hold the event loop
      that carries every terminal and stream; default the pure-JS sha256Hex) */
  readonly sha256?: (bytes: Uint8Array) => string;
}

/** the browser's end of a terminal, as the runner's WebSocket gives it */
export interface TerminalClient {
  /** false: the browser is behind (its socket's buffer is full); onDrain's listener runs when it has caught up */
  sendBytes(b: Uint8Array): boolean;
  onDrain(l: () => void): void;
  sendMessage(m: TerminalServerMessage): void;
  close(code: number, reason: string): void;
  /** read nothing more from the browser until resume: the shell takes no more input now (review 2 S2) */
  pause(): void;
  resume(): void;
}
/** what the WebSocket hands the terminal */
export interface TerminalSink {
  input(b: Uint8Array): void;
  message(m: TerminalClientMessage): void;
  /** the browser went away (the shell stays) */
  gone(): void;
}

export interface OpenInput {
  readonly owner: string;
  readonly activity: string;
  readonly image: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly cwd?: string;
  /** a desktop: the streams the API can serve */
  readonly streams?: readonly StreamKind[];
  /** closes this long after it opened when that is before the cap */
  readonly capMs?: number;
  /** a desktop: the home-relative file its program opens at start (NOEMA_DESKTOP_OPEN) */
  readonly open?: string;
  /** a desktop: the files the API uploads after the open; its program starts once they are all there */
  readonly uploads?: number;
}

/** how much of what the shell printed is kept for a reconnect */
export const SCROLLBACK_BYTES = 64 * 1024;
export const ACTIVITY_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;

interface Session {
  readonly id: string;
  readonly owner: string;
  readonly activity: string;
  readonly image: string;
  readonly kind: 'terminal' | 'desktop';
  readonly streams: readonly StreamKind[];
  readonly cwd: string;
  readonly startedAt: number;
  readonly closesAt: number;
  lastActiveAt: number;
  status: 'starting' | 'on' | 'closed';
  /** the state last told the client (on / idle) */
  told: 'on' | 'idle' | null;
  term: TerminalStream | null;
  attaching: Promise<Result<TerminalStream>> | null;
  /** what the shell printed lately: a ring of SCROLLBACK_BYTES, made at the first output (review 2 S3: one copy per chunk,
      never a JS object per chunk kept), read in order only for a reconnect */
  ring: Uint8Array | null;
  /** where the next byte goes in the ring, and how many of its bytes are the shell's */
  ringAt: number;
  ringLen: number;
  /** the shell's stream is paused: the browser is behind */
  paused: boolean;
  /** the browser's input is paused: the shell's TTY takes no more (a program that reads no stdin; review 2 S2) */
  inputPaused: boolean;
  /** the test desktop has had a stream (it closes DESKTOP_LIM.testGraceMs after the last one went away) */
  streamed: boolean;
  client: TerminalClient | null;
  size: { cols: number; rows: number };
  ready: Promise<Result<void>>;
  /** a desktop's streams open now */
  tunnels: Set<ByteStream>;
  /** the uploads the open announced, the paths uploaded so far (with their sha256), the ones going now, and whether
      ~/.noema/uploaded is written */
  readonly uploads: number;
  readonly uploaded: Map<string, string>;
  readonly uploading: Map<string, Promise<Result<void>>>;
  marked: boolean;
}

export interface WorkspaceManager {
  open(input: OpenInput): AsyncResult<WorkspaceState>;
  state(id: string, owner: string): Result<WorkspaceState>;
  close(id: string, owner: string): AsyncResult<void>;
  probe(id: string, owner: string, opts?: ProbeOptions): AsyncResult<WorkspaceSnapshot>;
  /** a file into the home (a task's blob); the open's last one marks the uploads done */
  upload(
    id: string,
    owner: string,
    file: { readonly path: string; readonly sha256: string; readonly bytes: Uint8Array },
  ): AsyncResult<void>;
  /** a desktop's stream of this kind: a tunnel to its streamer (workspace.closed when it is not the owner's open desktop) */
  stream(id: string, owner: string, kind: StreamKind): AsyncResult<ByteStream>;
  connect(
    id: string,
    owner: string,
    client: TerminalClient,
    size?: { readonly cols: number; readonly rows: number },
  ): AsyncResult<TerminalSink>;
  sweep(): AsyncResult<number>;
  /** the runner stops: every workspace is closed and removed (its sessions live in this runner's memory) */
  closeAll(): Promise<void>;
  load(): { readonly open: number; readonly max: number };
}

/** an image probe's reading that cannot be graded (review: never graded on a cut or forged output) */
const probeRefused = (reason: string, detail: string): NoemaError =>
  new NoemaError('workspace.probe', `the workspace's probe gave no reading (${reason}): ${detail}`, { params: { reason } });

const closedError = (id: string): NoemaError =>
  new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', {
    params: { workspace: id },
    status: 410,
  });

/** the problems of a task's dissections for an image's probe (only Wireshark's takes them) */
const queriesWhy = (kind: string | undefined, qs: unknown): string | null =>
  kind === 'wireshark' ? wiresharkQueriesProblem(qs) : 'this image’s probe takes no queries';

/** the images with a cap of their own on a runner (WorkspaceManagerDeps.maxPerImage) */
export const MAX_PER_IMAGE: Readonly<Record<string, number>> = Object.freeze({ blender: 4 });

export function createWorkspaceManager(d: WorkspaceManagerDeps): WorkspaceManager {
  const max = Math.max(1, d.max ?? 20);
  const perImage = d.maxPerImage ?? MAX_PER_IMAGE;
  const maxTests = Math.max(1, Math.ceil(max / 4));
  const idleMs = d.idleMs ?? WORKSPACE_LIM.idleMs;
  const maxMs = d.maxMs ?? WORKSPACE_LIM.maxMs;
  const warnMs = Math.min(WORKSPACE_LIM.warnMs, Math.floor(idleMs / 2));
  const report = d.report ?? ((): void => undefined);
  const sessions = new Map<string, Session>();

  const stateOf = (s: Session, end?: WorkspaceEnd): WorkspaceState => {
    const now = d.now();
    const idleAt = Math.min(s.lastActiveAt + idleMs, s.closesAt);
    return {
      id: s.id,
      status: s.status === 'closed' ? 'closed' : s.status === 'starting' ? 'starting' : now >= idleAt - warnMs ? 'idle' : 'on',
      image: s.image,
      activity: s.activity,
      startedAt: s.startedAt,
      lastActiveAt: s.lastActiveAt,
      idleAt,
      closesAt: s.closesAt,
      ...(end ? { end } : {}),
      ...(s.kind === 'desktop' ? { kind: 'desktop' as const, streams: s.streams } : {}),
      ...(s.uploads && !s.marked ? { uploadsPending: Math.max(0, s.uploads - s.uploaded.size) } : {}),
    };
  };
  const mine = (id: string, owner: string): Session | null => {
    const s = sessions.get(id);
    return s && s.owner === owner && s.status !== 'closed' ? s : null;
  };
  const tell = (s: Session): void => {
    const st = stateOf(s);
    if (!s.client || (st.status !== 'on' && st.status !== 'idle')) return;
    if (s.told === st.status) return;
    s.told = st.status;
    // relative times too: the browser's clock is not the runner's (review R25)
    const now = d.now();
    s.client.sendMessage({
      t: 'state',
      status: st.status,
      idleAt: st.idleAt,
      closesAt: st.closesAt,
      idleInMs: Math.max(0, st.idleAt - now),
      closesInMs: Math.max(0, st.closesAt - now),
    });
  };
  /** the bytes go into the ring (copied: the chunk may be a view into a larger frame, and is not kept) */
  const keep = (s: Session, b: Uint8Array): void => {
    const cap = SCROLLBACK_BYTES;
    const ring = (s.ring ??= new Uint8Array(cap));
    const src = b.length > cap ? b.subarray(b.length - cap) : b;
    const first = Math.min(src.length, cap - s.ringAt);
    ring.set(src.subarray(0, first), s.ringAt);
    if (first < src.length) ring.set(src.subarray(first), 0);
    s.ringAt = (s.ringAt + src.length) % cap;
    s.ringLen = Math.min(cap, s.ringLen + src.length);
  };
  /** the ring's bytes, oldest first */
  const scrollback = (s: Session): Uint8Array => {
    const cap = SCROLLBACK_BYTES;
    const out = new Uint8Array(s.ringLen);
    if (!s.ring || !s.ringLen) return out;
    const start = (s.ringAt - s.ringLen + cap) % cap;
    const first = Math.min(s.ringLen, cap - start);
    out.set(s.ring.subarray(start, start + first), 0);
    if (first < s.ringLen) out.set(s.ring.subarray(0, s.ringLen - first), first);
    return out;
  };
  /** the browser may send again (the shell drained its input, a new shell, a new browser) */
  const unpauseInput = (s: Session): void => {
    if (!s.inputPaused) return;
    s.inputPaused = false;
    s.client?.resume();
  };
  /** the shell may print again (the browser caught up, went away or was replaced) */
  const unpause = (s: Session): void => {
    if (!s.paused) return;
    s.paused = false;
    s.term?.resume();
  };
  const touch = (s: Session): void => {
    s.lastActiveAt = d.now();
    tell(s);
  };

  async function end(s: Session, why: WorkspaceEnd): Promise<void> {
    if (s.status === 'closed') return;
    s.status = 'closed';
    sessions.delete(s.id);
    s.client?.sendMessage({ t: 'closed', why });
    s.client?.close(4000, why);
    s.client = null;
    s.term?.close();
    s.term = null;
    for (const t of [...s.tunnels]) t.close();
    s.tunnels.clear();
    const r = await d.workspaces.remove(s.id).catch((e: unknown) => err(NoemaError.from(e, 'sandbox.failed')));
    if (!r.ok) report('remove', r.error);
  }

  /** the shell of a session: the one there, or a new one */
  async function shell(s: Session): Promise<Result<TerminalStream>> {
    if (s.term) return ok(s.term);
    if (s.attaching) return s.attaching;
    s.attaching = (async () => {
      const a = await d.workspaces.attach(s.id, { cols: s.size.cols, rows: s.size.rows });
      s.attaching = null;
      if (!a.ok) return a;
      const t = a.value;
      s.term = t;
      s.paused = false;
      t.onData(b => {
        keep(s, b);
        const c = s.client;
        // the browser is behind: the shell waits (its TTY's flow control) until the browser's socket drains
        if (c && !c.sendBytes(b) && !s.paused && s.term === t) {
          s.paused = true;
          t.pause();
        }
      });
      // the TTY took the input that waited: the browser may send again (review 2 S2)
      t.onDrain(() => {
        if (s.term === t) unpauseInput(s);
      });
      t.onEnd(() => {
        if (s.term !== t) return;
        s.term = null;
        s.paused = false;
        unpauseInput(s);
        // the learner typed exit (or the shell died): a new one at once while someone is connected
        if (s.client && s.status === 'on') void shell(s);
      });
      return ok(t);
    })();
    return s.attaching;
  }

  /** opens of one owner one after the other (review R6): a second open waits for the first instead of racing it */
  const queues = new Map<string, Promise<unknown>>();
  function serial<T>(owner: string, fn: () => Promise<T>): Promise<T> {
    const run = (queues.get(owner) ?? Promise.resolve()).then(fn, fn);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    queues.set(owner, tail);
    void tail.then(() => {
      if (queues.get(owner) === tail) queues.delete(owner);
    });
    return run;
  }

  async function openNow(input: OpenInput): AsyncResult<WorkspaceState> {
    if (!OWNER_RE.test(input.owner))
      return err(new NoemaError('input.invalid', 'owner is a sha256 in hex', { params: { path: '/owner' } }));
    if (!ACTIVITY_RE.test(input.activity))
      return err(new NoemaError('input.invalid', 'activity is an activity id', { params: { path: '/activity' } }));
    const image = Object.prototype.hasOwnProperty.call(WORKSPACE_IMAGES, input.image) ? WORKSPACE_IMAGES[input.image] : undefined;
    if (!image)
      return err(
        new NoemaError('input.invalid', `no workspace image ${input.image} (${Object.keys(WORKSPACE_IMAGES).join(', ')})`, {
          params: { path: '/image' },
        }),
      );
    const why = workspaceFilesProblem(input.files ?? {}, input.cwd);
    if (why) return err(new NoemaError('input.invalid', why, { params: { path: '/files' } }));
    if (input.open !== undefined && !(image.kind === 'desktop' && WORKSPACE_PATH_RE.test(input.open) && !input.open.startsWith('-')))
      return err(new NoemaError('input.invalid', 'open is a file under the home, of a desktop', { params: { path: '/open' } }));
    const uploads = input.uploads ?? 0;
    if (!(Number.isInteger(uploads) && uploads >= 0 && uploads <= WORKSPACE_LIM.blobs))
      return err(new NoemaError('input.invalid', `uploads is 0–${String(WORKSPACE_LIM.blobs)}`, { params: { path: '/uploads' } }));
    const test = input.activity === STREAM_TEST_ACTIVITY;
    if (test && image.kind !== 'desktop')
      return err(new NoemaError('input.invalid', 'the connection test opens a desktop', { params: { path: '/image' } }));
    // one per learner: the same task gets its workspace back, another task replaces it (the connection test is apart)
    for (const s of [...sessions.values()]) {
      if (s.owner !== input.owner || s.status === 'closed') continue;
      if ((s.activity === STREAM_TEST_ACTIVITY) !== test) continue;
      if (s.activity === input.activity && s.image === image.id && s.closesAt > d.now()) {
        const r = await s.ready;
        if (!r.ok) return r;
        return ok(stateOf(s));
      }
      await end(s, 'replaced');
    }
    // the test desktops are counted apart, at most a quarter of `max` of them (they are lighter and close within minutes)
    const taken = [...sessions.values()].filter(s => (s.activity === STREAM_TEST_ACTIVITY) === test).length;
    if (taken >= (test ? maxTests : max))
      return err(
        new NoemaError('runner.busy', 'every workspace of the runner is taken: try again in a few minutes', {
          retryable: true,
          params: { retryAfterMs: 30_000 },
        }),
      );
    // an image with a cap of its own (Blender: 3 CPUs, 4 GB each) has at most that many of the learners' workspaces at once
    const ofImage = !test && Object.hasOwn(perImage, image.id) ? perImage[image.id] : undefined;
    if (
      ofImage !== undefined &&
      [...sessions.values()].filter(s => s.activity !== STREAM_TEST_ACTIVITY && s.image === image.id).length >= ofImage
    )
      return err(
        new NoemaError('runner.busy', `every ${image.id} workspace of the runner is taken: try again in a few minutes`, {
          retryable: true,
          params: { retryAfterMs: 30_000, image: image.id },
        }),
      );
    const now = d.now();
    const id = d.newId();
    const cwd = input.cwd ?? '';
    const desktop = image.kind === 'desktop';
    // selkies needs the API's TURN server and the backend's stream network; kasmvnc goes over the WebSocket alone
    const streams: StreamKind[] = desktop
      ? [...(input.streams?.includes('selkies') && d.streamNetwork ? (['selkies'] as const) : []), 'kasmvnc']
      : [];
    const cap = Math.min(maxMs, test ? DESKTOP_LIM.testMs : maxMs, input.capMs && input.capMs > 0 ? input.capMs : maxMs);
    const limits = test
      ? { cpus: DESKTOP_LIM.testCpus, memoryMb: DESKTOP_LIM.testMemoryMb, pids: image.pids, homeMb: DESKTOP_LIM.testHomeMb }
      : { cpus: image.cpus, memoryMb: image.memoryMb, pids: image.pids, homeMb: image.homeMb };
    let settle: (r: Result<void>) => void = () => undefined;
    const s: Session = {
      id,
      owner: input.owner,
      activity: input.activity,
      image: image.id,
      kind: image.kind,
      streams,
      cwd,
      startedAt: now,
      closesAt: now + cap,
      lastActiveAt: now,
      status: 'starting',
      told: null,
      term: null,
      attaching: null,
      ring: null,
      ringAt: 0,
      ringLen: 0,
      paused: false,
      inputPaused: false,
      streamed: false,
      client: null,
      size: { cols: 80, rows: 24 },
      ready: new Promise(r => {
        settle = r;
      }),
      tunnels: new Set(),
      uploads,
      uploaded: new Map(),
      uploading: new Map(),
      marked: false,
    };
    sessions.set(id, s);
    const spec: WorkspaceSpec = {
      id,
      image: d.imageOf(image),
      files: { ...(input.files ?? {}), '.noema/bashrc': WORKSPACE_BASHRC },
      env: desktop
        ? {
            NOEMA_CWD: cwd,
            NOEMA_STREAMERS: [...streams].reverse().join(' '),
            ...(input.open ? { NOEMA_DESKTOP_OPEN: input.open } : {}),
            ...(uploads ? { NOEMA_WAIT_UPLOADS: '1' } : {}),
          }
        : { NOEMA_CWD: cwd },
      limits,
      deadlineAt: s.closesAt,
      ...(desktop
        ? {
            command: DESKTOP_MAIN,
            readyPath: DESKTOP_READY,
            network: streams.includes('selkies') ? ('stream' as const) : ('none' as const),
            shmMb: image.shmMb ?? 256,
          }
        : {}),
    };
    const made = await d.workspaces.create(spec).catch((e: unknown) => err(NoemaError.from(e, 'sandbox.failed')));
    if (!made.ok) {
      sessions.delete(id);
      s.status = 'closed';
      settle(made);
      const r = await d.workspaces.remove(id).catch((e: unknown) => err(NoemaError.from(e, 'sandbox.failed')));
      if (!r.ok) report('remove', r.error);
      return made;
    }
    if (s.status === 'closed') {
      // closed while it started (replaced, closed, the runner stopping): end() removed it before it existed, so it goes now
      settle(err(closedError(id)));
      const r = await d.workspaces.remove(id).catch((e: unknown) => err(NoemaError.from(e, 'sandbox.failed')));
      if (!r.ok) report('remove', r.error);
      return err(closedError(id));
    }
    s.status = 'on';
    s.lastActiveAt = d.now();
    settle(OK_VOID);
    return ok(stateOf(s));
  }

  const hashOf = d.sha256 ?? sha256Hex;
  /** once the open's announced uploads are all there, ~/.noema/uploaded: the desktop's program may start (noema-desktop waits
      for this file) */
  const markIfDone = async (s: Session): AsyncResult<void> => {
    if (!s.uploads || s.marked || s.uploaded.size < s.uploads) return OK_VOID;
    const m = await d.workspaces.exec(s.id, ['touch', `${WORKSPACE_HOME}/${UPLOADED_MARK}`], { timeoutMs: 10_000, maxBytes: 4096 });
    if (!m.ok) return m;
    if (m.value.exitCode !== 0)
      return err(new NoemaError('sandbox.failed', 'the uploads could not be marked done', { params: { step: 'upload' }, retryable: true }));
    s.marked = true;
    return OK_VOID;
  };

  return {
    open: input => serial(input.owner, () => openNow(input)),

    state(id, owner) {
      const s = mine(id, owner);
      return s ? ok(stateOf(s)) : err(closedError(id));
    },

    async close(id, owner) {
      const s = mine(id, owner);
      if (s) await end(s, 'closed');
      return OK_VOID;
    },

    async probe(id, owner, opts = {}) {
      const s = mine(id, owner);
      if (!s || s.status !== 'on') return err(closedError(id));
      const image = WORKSPACE_IMAGES[s.image];
      const t = opts.targets;
      if (t) {
        const why = probeTargetsProblem(image, t.targets) ?? (t.queries ? queriesWhy(image?.probe?.kind, t.queries) : null);
        if (why) return err(new NoemaError('input.invalid', why, { params: { path: '/targets' } }));
      }
      const owhy = probeOptionsProblem(opts);
      if (owhy) return err(new NoemaError('input.invalid', owhy, { params: { path: '/parts' } }));
      const nonce = d.newNonce();
      const common = d.workspaces.exec(
        id,
        probeCommand(nonce, { hash: s.kind === 'desktop', ...(opts.hashFirst ? { hashFirst: opts.hashFirst } : {}) }),
        { timeoutMs: WORKSPACE_LIM.probeMs, maxBytes: WORKSPACE_LIM.probeBytes },
      );
      // the image's own probe at the same time, with a nonce of its own (its output never mixes with the common probe's);
      // only when the checks read its parts (review P4: a check of files.* never starts a second Blender)
      const own = image?.probe && needsImageProbe(image.probe.kind, opts.parts) ? image.probe : undefined;
      const nonce2 = own ? d.newNonce() : '';
      const special = own ? d.workspaces.exec(id, imageProbeCommand(own, nonce2, t), { timeoutMs: own.ms, maxBytes: own.bytes }) : null;
      const [r, x] = await Promise.all([common, special]);
      for (const a of [r, x]) {
        if (a && !a.ok) {
          if (a.error.code === 'workspace.closed') await end(s, 'failed');
          return a;
        }
      }
      if (!r.ok) return r;
      // the probes ran out of their time in the learner's sandbox: reading their saved work took long (review 2 P13: told
      // apart from a server that did not answer, which has no reason)
      if (r.value.timedOut || (x?.ok === true && x.value.timedOut))
        return err(
          new NoemaError('dependency.timeout', 'the workspace did not answer the check in time', {
            retryable: true,
            params: { reason: 'probe' },
          }),
        );
      const snap = parseProbe(r.value.stdout, nonce);
      if (!own || !x?.ok) return ok(snap);
      if (x.value.truncated) return err(probeRefused('truncated', `its output passed ${String(own.bytes)} bytes`));
      const read = parseImageProbe(own.kind, x.value.stdout, nonce2);
      if (!read.ok) return err(probeRefused(read.why, `exit ${String(x.value.exitCode)}: ${x.value.stderr.trim().slice(-200)}`));
      return ok({ ...snap, ...read.value });
    },

    async upload(id, owner, file) {
      const s = mine(id, owner);
      if (!s) return err(closedError(id));
      const r0 = await s.ready;
      if (!r0.ok || s.status !== 'on') return err(closedError(id));
      if (!SHA256_RE.test(file.sha256) || hashOf(file.bytes) !== file.sha256)
        return err(new NoemaError('input.invalid', `the bytes of ${file.path} are not of that sha256`, { params: { path: '/sha256' } }));
      // the same file again (an open that sends its files again after its uploads were cut, or two opens at once: review P8)
      // is ok once it is there, and waits for the one going now; another file under that path is refused as before
      const going = s.uploading.get(file.path);
      if (going) {
        const r = await going;
        if (!r.ok) return r;
      }
      const had = s.uploaded.get(file.path);
      if (had !== undefined)
        return had === file.sha256
          ? markIfDone(s)
          : err(
              new NoemaError('input.constraint', `${file.path} is there already`, {
                params: { rule: 'workspace.exists', path: file.path },
              }),
            );
      const put = (async (): Promise<Result<void>> => {
        const r = await d.workspaces.upload(id, file.path, file.bytes, { sha256: file.sha256, timeoutMs: WORKSPACE_LIM.uploadMs });
        if (!r.ok) {
          if (r.error.code === 'workspace.closed') await end(s, 'failed');
          return r;
        }
        s.uploaded.set(file.path, file.sha256);
        s.lastActiveAt = d.now();
        return OK_VOID;
      })();
      s.uploading.set(file.path, put);
      const r = await put.finally(() => s.uploading.delete(file.path));
      if (!r.ok) return r;
      return markIfDone(s);
    },

    async stream(id, owner, kind) {
      const s = mine(id, owner);
      if (!s) return err(closedError(id));
      const r0 = await s.ready;
      if (!r0.ok || s.status !== 'on') return err(closedError(id));
      if (s.kind !== 'desktop' || !s.streams.includes(kind))
        return err(
          new NoemaError('input.invalid', `this workspace serves no ${kind} stream (${s.streams.join(', ') || 'none'})`, {
            params: { path: '/purpose', streams: s.streams.join(',') },
          }),
        );
      const t = await d.workspaces.tunnel(id, STREAM_ENDPOINTS[kind].port);
      if (!t.ok) {
        if (t.error.code === 'workspace.closed') await end(s, 'failed');
        return t;
      }
      const inner = t.value;
      s.tunnels.add(inner);
      s.streamed = true;
      s.lastActiveAt = d.now();
      let touched = d.now();
      inner.onEnd(() => {
        s.tunnels.delete(inner);
        // the 15 minutes start when the last stream went away
        if (s.status === 'on') s.lastActiveAt = d.now();
      });
      const stream: ByteStream = {
        write(b) {
          const now = d.now();
          if (now - touched >= DESKTOP_LIM.activityThrottleMs) {
            touched = now;
            s.lastActiveAt = now;
          }
          return inner.write(b);
        },
        onData: l => {
          inner.onData(l);
        },
        onEnd: l => {
          inner.onEnd(l);
        },
        onDrain: l => {
          inner.onDrain(l);
        },
        pause: () => {
          inner.pause();
        },
        resume: () => {
          inner.resume();
        },
        close: () => {
          inner.close();
        },
      };
      return ok(stream);
    },

    async connect(id, owner, client, size) {
      const s = mine(id, owner);
      if (!s) return err(closedError(id));
      const r0 = await s.ready;
      if (!r0.ok || s.status !== 'on') return err(closedError(id));
      if (size) s.size = { cols: size.cols, rows: size.rows };
      if (s.client && s.client !== client) s.client.close(4001, 'replaced');
      s.client = client;
      s.told = null;
      // the browser before may have been paused for input; this one starts reading
      s.inputPaused = false;
      // the shell waited for the browser that is gone: it prints again (to this one)
      unpause(s);
      client.onDrain(() => {
        if (s.client === client) unpause(s);
      });
      const had = !!s.term;
      const t = await shell(s);
      if (!t.ok) {
        s.client = null;
        if (t.error.code === 'workspace.closed') await end(s, 'failed');
        return t;
      }
      if (had) {
        // the same shell after a reconnect: what it printed lately, then its size again
        if (s.ringLen) client.sendBytes(scrollback(s));
        t.value.resize(s.size.cols, s.size.rows);
      }
      tell(s);
      const sink: TerminalSink = {
        input(b) {
          if (s.client !== client || s.status !== 'on') return;
          touch(s);
          // a TTY that takes no more (its program reads no stdin): the browser is read no more until it drains, so its
          // bytes wait in the sockets' buffers between, never in the runner's memory (review 2 S2)
          const put = (t: TerminalStream): void => {
            if (!t.write(b) && s.client === client && s.term === t && !s.inputPaused) {
              s.inputPaused = true;
              client.pause();
            }
          };
          if (s.term) put(s.term);
          else
            void shell(s).then(r => {
              if (r.ok) put(r.value);
            });
        },
        message(m) {
          if (s.client !== client) return;
          if (m.t === 'stay') touch(s);
          else {
            s.size = { cols: m.cols, rows: m.rows };
            s.term?.resize(m.cols, m.rows);
          }
        },
        gone() {
          if (s.client !== client) return;
          s.client = null;
          s.inputPaused = false;
          // nobody to wait for: what the shell prints goes to the scrollback only
          unpause(s);
        },
      };
      return ok(sink);
    },

    async sweep() {
      const now = d.now();
      let n = 0;
      for (const s of [...sessions.values()]) {
        if (s.status !== 'on') continue;
        if (now >= s.closesAt) {
          await end(s, 'cap');
          n++;
          continue;
        }
        // a desktop with a stream open is in use (its input may go over WebRTC, which the runner does not see)
        if (s.tunnels.size) s.lastActiveAt = now;
        // the test of the connection is over once its streams have gone (review R11)
        else if (s.activity === STREAM_TEST_ACTIVITY && s.streamed && now >= s.lastActiveAt + DESKTOP_LIM.testGraceMs) {
          await end(s, 'closed');
          n++;
          continue;
        }
        if (now >= s.lastActiveAt + idleMs) {
          await end(s, 'idle');
          n++;
        } else tell(s);
      }
      // what a runner that stopped left behind (review R2): its sessions were in its memory, nobody can reach those
      // workspaces any more and they would count against no limit, so they go at once, whatever their deadline (one
      // runner per backend: docs/adr/072; a session of this runner is in `sessions` from before its sandbox is made)
      const all = await d.workspaces.list();
      if (!all.ok) return all;
      for (const w of all.value)
        if (!sessions.has(w.id)) {
          const r = await d.workspaces.remove(w.id);
          if (!r.ok) report('remove', r.error);
          n++;
        }
      return ok(n);
    },

    async closeAll() {
      for (const s of [...sessions.values()]) await end(s, 'failed');
    },

    load: () => ({ open: sessions.size, max }),
  };
}
