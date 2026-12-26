/**
 * Workspaces in memory (docs/adr/072 "Phase 4b"): a fake for unit tests. Nothing runs: a terminal echoes what it gets (a
 * prompt after Enter, `exit` ends it), and `exec` answers what `run(argv, workspace)` says (default: exit 0, nothing
 * printed); a tunnel echoes what it gets, or answers what `tunnel(port, bytes)` says. It keeps the port's rules: create needs a fresh id, attach and exec on a removed workspace answer
 * workspace.closed, remove is idempotent, list shows what is left; a paused terminal or tunnel keeps what it would print until
 * it is resumed (write always takes the bytes: its buffer never fills). An upload is kept in `uploaded` as noema-put would
 * write it: a wrong sha256 is input.invalid and leaves nothing, an existing file is refused unless replace.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID } from '../../kernel/result.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import { WORKSPACE_ID_RE, WORKSPACE_PATH_RE } from '../../contracts/workspaces.ts';
import type { ByteStream, ExecResult, TerminalStream, Workspaces, WorkspaceSpec } from '../../ports/workspaces.ts';

export interface MemoryWorkspace {
  readonly spec: WorkspaceSpec;
  /** everything typed into its terminals, as text */
  typed: string;
  /** the terminals' sizes, in order */
  readonly sizes: { readonly cols: number; readonly rows: number }[];
  /** terminals open now */
  open: number;
  /** the ports of the tunnels opened, in order */
  readonly tunnels: number[];
  /** the files uploaded (Workspaces.upload), by path */
  readonly uploaded: Map<string, Uint8Array>;
  /** the commands exec ran, in order */
  readonly ran: (readonly string[])[];
}

export interface MemoryWorkspaces extends Workspaces {
  readonly made: readonly WorkspaceSpec[];
  get(id: string): MemoryWorkspace | undefined;
  alive(): readonly string[];
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function memoryWorkspaces(
  o: {
    readonly now?: () => number;
    readonly run?: (argv: readonly string[], ws: MemoryWorkspace) => Partial<ExecResult>;
    /** create fails (the backend refuses) */
    readonly refuse?: boolean;
    /** a server behind a tunnel to this port: for each tunnel, what it answers to each write (default: the bytes back) */
    readonly tunnel?: (port: number, ws: MemoryWorkspace) => (bytes: Uint8Array) => Uint8Array | null;
  } = {},
): MemoryWorkspaces {
  const now = o.now ?? Date.now;
  const all = new Map<string, MemoryWorkspace>();
  const made: WorkspaceSpec[] = [];
  const closed = (id: string): NoemaError =>
    new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', {
      params: { workspace: id },
      status: 410,
    });
  return {
    made,
    get: id => all.get(id),
    alive: () => [...all.keys()],
    create(spec) {
      if (!WORKSPACE_ID_RE.test(spec.id)) return Promise.resolve(err(new NoemaError('invariant.failed', `bad workspace id ${spec.id}`)));
      if (o.refuse) return Promise.resolve(err(new NoemaError('sandbox.failed', 'memory: refused', { params: { step: 'create' } })));
      if (all.has(spec.id))
        return Promise.resolve(err(new NoemaError('sandbox.failed', `memory: ${spec.id} exists`, { params: { step: 'create' } })));
      made.push(spec);
      all.set(spec.id, { spec, typed: '', sizes: [], open: 0, tunnels: [], uploaded: new Map(), ran: [] });
      return Promise.resolve(ok({ id: spec.id, startedAt: now() }));
    },
    attach(id, a) {
      const ws = all.get(id);
      if (!ws) return Promise.resolve(err(closed(id)));
      ws.sizes.push({ cols: a.cols, rows: a.rows });
      ws.open++;
      const data: ((b: Uint8Array) => void)[] = [];
      const ends: (() => void)[] = [];
      let ended = false;
      let paused = false;
      const held: Uint8Array[] = [];
      const emit = (t: string): void => {
        const b = enc.encode(t);
        if (paused) held.push(b);
        else for (const l of data) l(b);
      };
      const end = (): void => {
        if (ended) return;
        ended = true;
        ws.open--;
        for (const l of ends) l();
      };
      queueMicrotask(() => {
        emit('$ ');
      });
      const s: TerminalStream = {
        write(b) {
          if (ended || !all.has(id)) return true;
          const t = dec.decode(b);
          ws.typed += t;
          if (t === 'exit\r') {
            end();
            return true;
          }
          emit(t.replace(/\r/g, '\r\n$ '));
          return true;
        },
        onDrain() {
          // never full
        },
        pause() {
          paused = true;
        },
        resume() {
          paused = false;
          for (const b of held.splice(0)) for (const l of data) l(b);
        },
        resize(cols, rows) {
          ws.sizes.push({ cols, rows });
        },
        onData(l) {
          data.push(l);
        },
        onEnd(l) {
          if (ended) l();
          else ends.push(l);
        },
        close: end,
      };
      return Promise.resolve(ok(s));
    },
    exec(id, argv, x) {
      const ws = all.get(id);
      if (!ws) return Promise.resolve(err(closed(id)));
      ws.ran.push([...argv]);
      const r = o.run?.(argv, ws) ?? {};
      const stdout = r.stdout ?? '';
      return Promise.resolve(
        ok({
          exitCode: r.exitCode === undefined ? 0 : r.exitCode,
          stdout: stdout.slice(0, x.maxBytes),
          stderr: (r.stderr ?? '').slice(0, x.maxBytes),
          truncated: r.truncated ?? stdout.length > x.maxBytes,
          timedOut: r.timedOut ?? false,
        }),
      );
    },
    tunnel(id, port) {
      const ws = all.get(id);
      if (!ws) return Promise.resolve(err(closed(id)));
      ws.tunnels.push(port);
      const data: ((b: Uint8Array) => void)[] = [];
      const ends: (() => void)[] = [];
      let ended = false;
      const end = (): void => {
        if (ended) return;
        ended = true;
        for (const l of ends) l();
      };
      const server = o.tunnel?.(port, ws) ?? ((b: Uint8Array): Uint8Array => b);
      let paused = false;
      const held: Uint8Array[] = [];
      const t: ByteStream = {
        write(b) {
          if (ended || !all.has(id)) return true;
          const back = server(b);
          if (back)
            queueMicrotask(() => {
              if (paused) held.push(back);
              else for (const l of data) l(back);
            });
          return true;
        },
        onDrain() {
          // never full
        },
        pause() {
          paused = true;
        },
        resume() {
          paused = false;
          for (const b of held.splice(0)) for (const l of data) l(b);
        },
        onData(l) {
          data.push(l);
        },
        onEnd(l) {
          if (ended) l();
          else ends.push(l);
        },
        close: end,
      };
      return Promise.resolve(ok(t));
    },
    upload(id, path, bytes, u) {
      const ws = all.get(id);
      if (!ws) return Promise.resolve(err(closed(id)));
      if (!WORKSPACE_PATH_RE.test(path) || path.startsWith('-'))
        return Promise.resolve(err(new NoemaError('input.invalid', `not a path under the home: ${path}`, { params: { path: '/path' } })));
      if (sha256Hex(bytes) !== u.sha256)
        return Promise.resolve(
          err(new NoemaError('input.invalid', `the bytes of ${path} are not of that sha256`, { params: { path: '/sha256' } })),
        );
      if (ws.uploaded.has(path) && !u.replace)
        return Promise.resolve(
          err(new NoemaError('input.constraint', `${path} is there already`, { params: { rule: 'workspace.exists', path } })),
        );
      ws.uploaded.set(path, bytes.slice());
      return Promise.resolve(OK_VOID);
    },
    remove(id) {
      all.delete(id);
      return Promise.resolve(OK_VOID);
    },
    list() {
      return Promise.resolve(ok([...all.values()].map(w => ({ id: w.spec.id, deadlineAt: w.spec.deadlineAt }))));
    },
  };
}
