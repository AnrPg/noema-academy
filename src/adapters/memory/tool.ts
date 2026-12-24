/**
 * A fake tool in memory (src/ports/tool.ts): the reference adapter of the Tool port and the stand-in of every test that needs a
 * tool without one (the runtime, the gateway, the API's handler). Its state is a list of named items; prepare adds items,
 * `act` plays the learner working in the tool, reset removes what prepare made. It can be made unreachable or made to refuse
 * every credential but one, like a real tool.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { evaluate, type Json, type ToolDescriptor, type ToolSnapshot } from '../../contracts/tool-task.ts';
import type { PrepareReceipt, ResetReport, Tool, ToolSession } from '../../ports/tool.ts';

export const FAKE_TOOL: ToolDescriptor = Object.freeze({
  id: 'fake@1',
  channel: 'A',
  environments: Object.freeze([
    Object.freeze({ id: 'localstack' as const, where: 'device' as const, cost: 'none' as const, credential: false }),
    Object.freeze({ id: 'real' as const, where: 'api' as const, cost: 'paid' as const, credential: true }),
  ]),
  observes: Object.freeze(['items']),
  prepares: Object.freeze(['items']),
  apiHosts: Object.freeze([]),
});

export interface FakeItem {
  readonly name: string;
  readonly value: Json;
}

export interface FakeTool extends Tool {
  /** the learner works in the tool: changes its items */
  act(change: (items: FakeItem[]) => FakeItem[]): void;
  /** the tool stops (or starts) answering */
  setReachable(on: boolean): void;
  /** how many calls reached it (observe, prepare, reset) */
  calls(): number;
  /** the parts the last observation was asked for (ToolSession.parts; undefined: all) */
  lastParts(): readonly string[] | undefined;
}

export function fakeTool(opts: { readonly now?: () => number; readonly secret?: string } = {}): FakeTool {
  let items: FakeItem[] = [];
  let reachable = true;
  let calls = 0;
  let lastParts: readonly string[] | undefined;
  const now = opts.now ?? (() => 0);
  const gate = (s: ToolSession): NoemaError | null => {
    if (s.signal?.aborted) return new NoemaError('compute.cancelled', 'the call was stopped');
    if (!reachable) return new NoemaError('tool.unreachable', 'the fake tool does not answer', { retryable: true });
    const env = FAKE_TOOL.environments.find(e => e.id === s.environment);
    if (!env) return new NoemaError('input.invalid', `fake@1 has no environment ${s.environment}`);
    if (env.credential) {
      if (!s.credential) return new NoemaError('tool.credential_missing', 'this environment needs the learner’s credential');
      if (opts.secret !== undefined && s.credential.secret !== opts.secret)
        return new NoemaError('tool.denied', 'the fake tool refused the credential');
    }
    calls++;
    return null;
  };
  const specItems = (spec: Readonly<Record<string, unknown>>): FakeItem[] | NoemaError => {
    for (const k of Object.keys(spec))
      if (!FAKE_TOOL.prepares.includes(k))
        return new NoemaError('input.invalid', `fake@1 cannot prepare ${k}`, { params: { path: '/' + k } });
    const list = Array.isArray(spec.items) ? (spec.items as unknown[]) : [];
    const out: FakeItem[] = [];
    for (const x of list) {
      const o = x as { name?: unknown; value?: unknown } | null;
      if (!o || typeof o.name !== 'string')
        return new NoemaError('input.invalid', 'an item is {name, value}', { params: { path: '/items' } });
      out.push({ name: o.name, value: (o.value ?? null) as Json });
    }
    return out;
  };
  return {
    describe: () => FAKE_TOOL,
    prepare(spec, session): AsyncResult<PrepareReceipt> {
      const g = gate(session);
      if (g) return Promise.resolve(err(g));
      const want = specItems(spec);
      if (want instanceof NoemaError) return Promise.resolve(err(want));
      for (const w of want) if (!items.some(i => i.name === w.name)) items.push(w);
      return Promise.resolve(ok({ tool: FAKE_TOOL.id, created: want.map(w => ({ kind: 'item', id: w.name })) }));
    },
    observe(session): AsyncResult<ToolSnapshot> {
      const g = gate(session);
      if (g) return Promise.resolve(err(g));
      lastParts = session.parts;
      // only the parts asked for (ToolSession.parts)
      const data = !session.parts || session.parts.includes('items') ? { items: items.map(i => ({ name: i.name, value: i.value })) } : {};
      return Promise.resolve(
        ok({ tool: FAKE_TOOL.id, environment: session.environment, at: now(), data: JSON.parse(JSON.stringify(data)) as typeof data }),
      );
    },
    check: (assertions, snapshot, o = {}) => ok(evaluate(assertions, snapshot, o)),
    highlight(target, session) {
      const g = gate(session);
      if (g) return Promise.resolve(err(g));
      return Promise.resolve(ok(items.some(i => i.name === target.id)));
    },
    reset(receipt, session): AsyncResult<ResetReport> {
      const g = gate(session);
      if (g) return Promise.resolve(err(g));
      const removed: { kind: string; id: string }[] = [],
        missing: { kind: string; id: string }[] = [];
      for (const c of receipt.created) {
        const had = items.some(i => i.name === c.id);
        items = items.filter(i => i.name !== c.id);
        (had ? removed : missing).push(c);
      }
      return Promise.resolve(ok({ removed, missing, kept: [] }));
    },
    act(change) {
      items = change(items.map(i => ({ ...i })));
    },
    setReachable(on) {
      reachable = on;
    },
    calls: () => calls,
    lastParts: () => lastParts,
  };
}
