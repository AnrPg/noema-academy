/**
 * Terminal workspaces on the runner (docs/adr/072 "Phase 4b"), over the Workspaces port: the sessions, their limits and
 * their terminal.
 *
 *   open     one workspace per learner (the owner: a hash of the person's id, never the id) and activity: the same
 *            activity again gets the same workspace back; another activity closes the first ("replaced"). The task's files
 *            go to /in with the runner's own rc file (/in/.noema/bashrc); at most `max` workspaces on this runner
 *            (runner.busy past that, retryable)
 *   connect  the terminal of a WebSocket: one shell per workspace, kept while the browser is away (a dropped connection
 *            reconnects to the same shell, and the last 64 KB it printed are replayed); a second connection replaces the
 *            first; typing (or Stay) is what keeps it open; a shell that ends (exit) is started again
 *   probe    the fixed read-only probe (PROBE_SCRIPT) with a fresh nonce → the snapshot of terminal@1
 *   stream   a desktop's stream (phase 4c, docs/adr/072 "Phase 4c"): a tunnel to one of its streamers (KasmVNC, Selkies'
 *            signalling) on the sandbox's loopback; what the browser sends on it, and a stream that is open, keep the desktop
 *            open as typing keeps a terminal (closed 15 min after the last stream went away, 2 h at most)
 *   sweep    closes a workspace 15 min after the last typing ("idle", said 2 min before: "Closes in 2 min") and 2 h
 *            after it opened ("cap"); removes what a dead runner left (60 s past its cap)
 * A desktop's image (kind desktop) runs its own main process (DESKTOP_MAIN) and is ready when DESKTOP_READY exists; it serves
 * kasmvnc always and selkies only when the API can serve it (a TURN server) and the backend can put it on the stream network.
 * The test desktop of Test my connection (activity STREAM_TEST_ACTIVITY) neither replaces the learner's workspace nor is
 * replaced by it, and closes after DESKTOP_LIM.testMs.
 * Every refusal for a workspace that is not the owner's is workspace.closed, the same as one that is gone: nobody learns
 * that another learner's workspace exists.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, OK_VOID, type AsyncResult, type Result } from '../../../kernel/result.ts';
import {
  OWNER_RE,
  WORKSPACE_BASHRC,
  WORKSPACE_IMAGES,
  WORKSPACE_LIM,
  parseProbe,
  probeCommand,
  workspaceFilesProblem,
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

export interface WorkspaceManagerDeps {
  readonly workspaces: Workspaces;
  /** the whole image reference of a workspace image */
  readonly imageOf: (image: WorkspaceImage) => string;
  readonly now: () => number;
  /** a new workspace id: 20 of [a-z0-9] */
  readonly newId: () => string;
  /** a new probe nonce: 32 hex */
  readonly newNonce: () => string;
  /** workspaces at once on this runner (default 20) */
  readonly max?: number;
  readonly idleMs?: number;
  readonly maxMs?: number;
  readonly report?: (what: string, e: NoemaError) => void;
  /** the backend can put a desktop on the stream network, where the TURN server reaches it (Selkies' WebRTC) */
  readonly streamNetwork?: boolean;
}

/** the browser's end of a terminal, as the runner's WebSocket gives it */
export interface TerminalClient {
  sendBytes(b: Uint8Array): void;
  sendMessage(m: TerminalServerMessage): void;
  close(code: number, reason: string): void;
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
  scroll: Uint8Array;
  client: TerminalClient | null;
  size: { cols: number; rows: number };
  ready: Promise<Result<void>>;
  /** a desktop's streams open now */
  tunnels: Set<ByteStream>;
}

export interface WorkspaceManager {
  open(input: OpenInput): AsyncResult<WorkspaceState>;
  state(id: string, owner: string): Result<WorkspaceState>;
  close(id: string, owner: string): AsyncResult<void>;
  probe(id: string, owner: string): AsyncResult<WorkspaceSnapshot>;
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

const closedError = (id: string): NoemaError =>
  new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', {
    params: { workspace: id },
    status: 410,
  });

export function createWorkspaceManager(d: WorkspaceManagerDeps): WorkspaceManager {
  const max = Math.max(1, d.max ?? 20);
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
    s.client.sendMessage({ t: 'state', status: st.status, idleAt: st.idleAt, closesAt: st.closesAt });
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
      t.onData(b => {
        const joined = new Uint8Array(s.scroll.length + b.length);
        joined.set(s.scroll);
        joined.set(b, s.scroll.length);
        s.scroll = joined.length > SCROLLBACK_BYTES ? joined.slice(joined.length - SCROLLBACK_BYTES) : joined;
        s.client?.sendBytes(b);
      });
      t.onEnd(() => {
        if (s.term !== t) return;
        s.term = null;
        // the learner typed exit (or the shell died): a new one at once while someone is connected
        if (s.client && s.status === 'on') void shell(s);
      });
      return ok(t);
    })();
    return s.attaching;
  }

  return {
    async open(input) {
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
      if (sessions.size >= max)
        return err(
          new NoemaError('runner.busy', 'every workspace of the runner is taken: try again in a few minutes', {
            retryable: true,
            params: { retryAfterMs: 30_000 },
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
        scroll: new Uint8Array(0),
        client: null,
        size: { cols: 80, rows: 24 },
        ready: new Promise(r => {
          settle = r;
        }),
        tunnels: new Set(),
      };
      sessions.set(id, s);
      const spec: WorkspaceSpec = {
        id,
        image: d.imageOf(image),
        files: { ...(input.files ?? {}), '.noema/bashrc': WORKSPACE_BASHRC },
        env: desktop ? { NOEMA_CWD: cwd, NOEMA_STREAMERS: [...streams].reverse().join(' ') } : { NOEMA_CWD: cwd },
        limits: { cpus: image.cpus, memoryMb: image.memoryMb, pids: image.pids, homeMb: image.homeMb },
        deadlineAt: s.closesAt,
        ...(desktop
          ? {
              command: DESKTOP_MAIN,
              readyPath: DESKTOP_READY,
              network: streams.includes('selkies') ? ('stream' as const) : ('none' as const),
              shmMb: 256,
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
        // closed while it started
        settle(err(closedError(id)));
        return err(closedError(id));
      }
      s.status = 'on';
      s.lastActiveAt = d.now();
      settle(OK_VOID);
      return ok(stateOf(s));
    },

    state(id, owner) {
      const s = mine(id, owner);
      return s ? ok(stateOf(s)) : err(closedError(id));
    },

    async close(id, owner) {
      const s = mine(id, owner);
      if (s) await end(s, 'closed');
      return OK_VOID;
    },

    async probe(id, owner) {
      const s = mine(id, owner);
      if (!s || s.status !== 'on') return err(closedError(id));
      const nonce = d.newNonce();
      const r = await d.workspaces.exec(id, probeCommand(nonce), { timeoutMs: WORKSPACE_LIM.probeMs, maxBytes: WORKSPACE_LIM.probeBytes });
      if (!r.ok) {
        if (r.error.code === 'workspace.closed') await end(s, 'failed');
        return r;
      }
      if (r.value.timedOut)
        return err(new NoemaError('dependency.timeout', 'the workspace did not answer the check in time', { retryable: true }));
      return ok(parseProbe(r.value.stdout, nonce));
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
          inner.write(b);
        },
        onData: l => {
          inner.onData(l);
        },
        onEnd: l => {
          inner.onEnd(l);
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
      const had = !!s.term;
      const t = await shell(s);
      if (!t.ok) {
        s.client = null;
        if (t.error.code === 'workspace.closed') await end(s, 'failed');
        return t;
      }
      if (had) {
        // the same shell after a reconnect: what it printed lately, then its size again
        if (s.scroll.length) client.sendBytes(s.scroll);
        t.value.resize(s.size.cols, s.size.rows);
      }
      tell(s);
      const sink: TerminalSink = {
        input(b) {
          if (s.client !== client || s.status !== 'on') return;
          touch(s);
          if (s.term) s.term.write(b);
          else
            void shell(s).then(r => {
              if (r.ok) r.value.write(b);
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
          if (s.client === client) s.client = null;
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
        if (now >= s.lastActiveAt + idleMs) {
          await end(s, 'idle');
          n++;
        } else tell(s);
      }
      // what a runner that died left behind (its sessions were in its memory)
      const all = await d.workspaces.list();
      if (!all.ok) return all;
      for (const w of all.value)
        if (!sessions.has(w.id) && w.deadlineAt + 60_000 < now) {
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
