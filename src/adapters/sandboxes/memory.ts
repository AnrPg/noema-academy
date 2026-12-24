/**
 * Sandboxes in memory (docs/adr/072): a fake for unit tests. Nothing runs: `script(spec)` says what the sandbox would have
 * done (its exit, its output, whether it ran past its time or out of memory); the fake keeps the rules of the port —
 * logs cut at maxBytes with the tail of stderr apart, a kill at `until`, remove is idempotent, list shows what is left.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID } from '../../kernel/result.ts';
import { SANDBOX_ID_RE, STDERR_TAIL_BYTES, type SandboxSpec, type Sandboxes } from '../../ports/sandboxes.ts';

export interface ScriptedRun {
  readonly exitCode?: number;
  readonly stdout?: string;
  readonly stderr?: string;
  /** it runs for ever: wait answers timedOut at `until` */
  readonly hang?: boolean;
  readonly oom?: boolean;
  /** how long it ran, in ms (default 5) */
  readonly ms?: number;
}

export interface MemorySandboxes extends Sandboxes {
  /** the specs started so far, in order */
  readonly started: readonly SandboxSpec[];
  /** the ids still there */
  alive(): readonly string[];
}

const enc = new TextEncoder();
const dec = new TextDecoder();
/** the first n bytes of a text (a cut character is dropped) */
export const headBytes = (t: string, n: number): string => {
  const b = enc.encode(t);
  return b.length <= n ? t : dec.decode(b.slice(0, n)).replace(/\uFFFD$/, '');
};
export const tailBytes = (t: string, n: number): string => {
  const b = enc.encode(t);
  return b.length <= n ? t : dec.decode(b.slice(b.length - n)).replace(/^\uFFFD/, '');
};

export function memorySandboxes(o: {
  readonly script: (spec: SandboxSpec) => ScriptedRun | NoemaError;
  readonly now: () => number;
  /** images it knows (default: any) */
  readonly images?: readonly string[];
}): MemorySandboxes {
  const boxes = new Map<string, { spec: SandboxSpec; run: ScriptedRun; startedAt: number }>();
  const started: SandboxSpec[] = [];
  const gone = (id: string) => err(new NoemaError('sandbox.failed', `no sandbox ${id}`, { params: { id } }));
  return {
    started,
    alive: () => [...boxes.keys()],
    start(spec) {
      if (!SANDBOX_ID_RE.test(spec.id)) return Promise.resolve(err(new NoemaError('invariant.failed', `bad sandbox id ${spec.id}`)));
      if (boxes.has(spec.id)) return Promise.resolve(err(new NoemaError('sandbox.failed', `sandbox ${spec.id} exists`)));
      if (o.images && !o.images.includes(spec.image))
        return Promise.resolve(err(new NoemaError('sandbox.failed', `no such image ${spec.image}`, { params: { image: spec.image } })));
      const run = o.script(spec);
      if (run instanceof NoemaError) return Promise.resolve(err(run));
      started.push(spec);
      const startedAt = o.now();
      boxes.set(spec.id, { spec, run, startedAt });
      return Promise.resolve(ok({ id: spec.id, startedAt }));
    },
    wait(id, until) {
      const b = boxes.get(id);
      if (!b) return Promise.resolve(gone(id));
      const end = b.startedAt + (b.run.ms ?? 5);
      const timedOut = b.run.hang === true || end > until;
      return Promise.resolve(
        ok({
          exitCode: timedOut || b.run.oom ? 137 : (b.run.exitCode ?? 0),
          timedOut,
          oom: !timedOut && b.run.oom === true,
          ...(timedOut || b.run.oom ? { signal: 'SIGKILL' } : {}),
          endedAt: timedOut ? Math.max(until, b.startedAt) : end,
        }),
      );
    },
    logs(id, { maxBytes }) {
      const b = boxes.get(id);
      if (!b) return Promise.resolve(gone(id));
      const out = b.run.stdout ?? '';
      const errs = b.run.stderr ?? '';
      return Promise.resolve(
        ok({
          stdout: headBytes(out, maxBytes),
          stderr: headBytes(errs, maxBytes),
          stderrTail: tailBytes(errs, STDERR_TAIL_BYTES),
          truncated: enc.encode(out).length > maxBytes || enc.encode(errs).length > maxBytes,
        }),
      );
    },
    remove(id) {
      boxes.delete(id);
      return Promise.resolve(OK_VOID);
    },
    list() {
      return Promise.resolve(ok([...boxes.values()].map(b => ({ id: b.spec.id, deadlineAt: b.spec.deadlineAt }))));
    },
  };
}
