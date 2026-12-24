/**
 * Workspaces in memory (docs/adr/072 "Phase 4b"): a fake for unit tests. Nothing runs: a terminal echoes what it gets (a
 * prompt after Enter, `exit` ends it), and `exec` answers what `run(argv, workspace)` says (default: exit 0, nothing
 * printed). It keeps the port's rules: create needs a fresh id, attach and exec on a removed workspace answer
 * workspace.closed, remove is idempotent, list shows what is left.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID } from '../../kernel/result.ts';
import { WORKSPACE_ID_RE } from '../../contracts/workspaces.ts';
import type { ExecResult, TerminalStream, Workspaces, WorkspaceSpec } from '../../ports/workspaces.ts';

export interface MemoryWorkspace {
  readonly spec: WorkspaceSpec;
  /** everything typed into its terminals, as text */
  typed: string;
  /** the terminals' sizes, in order */
  readonly sizes: { readonly cols: number; readonly rows: number }[];
  /** terminals open now */
  open: number;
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
      all.set(spec.id, { spec, typed: '', sizes: [], open: 0 });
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
      const emit = (t: string): void => {
        for (const l of data) l(enc.encode(t));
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
          if (ended || !all.has(id)) return;
          const t = dec.decode(b);
          ws.typed += t;
          if (t === 'exit\r') {
            end();
            return;
          }
          emit(t.replace(/\r/g, '\r\n$ '));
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
      const r = o.run?.(argv, ws) ?? {};
      const stdout = r.stdout ?? '';
      return Promise.resolve(
        ok({
          exitCode: r.exitCode === undefined ? 0 : r.exitCode,
          stdout: stdout.slice(0, x.maxBytes),
          stderr: (r.stderr ?? '').slice(0, x.maxBytes),
          truncated: stdout.length > x.maxBytes,
          timedOut: r.timedOut ?? false,
        }),
      );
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
