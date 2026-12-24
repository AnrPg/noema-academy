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
 *   sweep    closes a workspace 15 min after the last typing ("idle", said 2 min before: "Closes in 2 min") and 2 h
 *            after it opened ("cap"); removes what a dead runner left (60 s past its cap)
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
import type { TerminalStream, Workspaces } from '../../../ports/workspaces.ts';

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
}

/** how much of what the shell printed is kept for a reconnect */
export const SCROLLBACK_BYTES = 64 * 1024;
export const ACTIVITY_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;

interface Session {
  readonly id: string;
  readonly owner: string;
  readonly activity: string;
  readonly image: string;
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
}

export interface WorkspaceManager {
  open(input: OpenInput): AsyncResult<WorkspaceState>;
  state(id: string, owner: string): Result<WorkspaceState>;
  close(id: string, owner: string): AsyncResult<void>;
  probe(id: string, owner: string): AsyncResult<WorkspaceSnapshot>;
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
      // one per learner: the same task gets its workspace back, another task replaces it
      for (const s of [...sessions.values()]) {
        if (s.owner !== input.owner || s.status === 'closed') continue;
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
      let settle: (r: Result<void>) => void = () => undefined;
      const s: Session = {
        id,
        owner: input.owner,
        activity: input.activity,
        image: image.id,
        cwd,
        startedAt: now,
        closesAt: now + maxMs,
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
      };
      sessions.set(id, s);
      const made = await d.workspaces
        .create({
          id,
          image: d.imageOf(image),
          files: { ...(input.files ?? {}), '.noema/bashrc': WORKSPACE_BASHRC },
          env: { NOEMA_CWD: cwd },
          limits: { cpus: image.cpus, memoryMb: image.memoryMb, pids: image.pids, homeMb: image.homeMb },
          deadlineAt: s.closesAt,
        })
        .catch((e: unknown) => err(NoemaError.from(e, 'sandbox.failed')));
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
        } else if (now >= s.lastActiveAt + idleMs) {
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
