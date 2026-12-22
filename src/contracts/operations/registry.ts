/**
 * The operation registry (docs/adr/011): register, describe, search, list. Deterministic: list and search answer in name
 * order (ties of a search's score too), so the generators and the MCP tool list are stable byte for byte.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type Result } from '../../kernel/result.ts';
import { checkDescriptor, type Audience, type OperationDescriptor, type OperationKind } from './descriptor.ts';
import { unknownKeywords } from './schema-check.ts';

export interface SearchQuery {
  readonly q?: string;
  readonly context?: string;
  readonly kind?: OperationKind;
  readonly audience?: string;
  readonly limit?: number;
}
export interface SearchHit {
  readonly name: string;
  readonly kind: OperationKind;
  readonly context: string;
  readonly summary: string;
}

export interface OperationRegistry {
  register(d: OperationDescriptor): Result<OperationDescriptor>;
  describe(name: string): Result<OperationDescriptor>;
  has(name: string): boolean;
  list(): readonly OperationDescriptor[];
  /** `only` keeps the operations a server serves (noema-api answers only for what it handles) */
  search(query: SearchQuery, only?: (name: string) => boolean): { readonly operations: readonly SearchHit[]; readonly total: number };
}

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(w => w.length > 1);

export function createOperationRegistry(options: { readonly events?: ReadonlySet<string> } = {}): OperationRegistry {
  const ops = new Map<string, OperationDescriptor>();
  const sorted = (): OperationDescriptor[] => [...ops.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    register(d) {
      const problems = checkDescriptor(d, options.events);
      for (const [where, s] of [
        ['input', d.input],
        ['output', d.output],
      ] as const)
        for (const k of unknownKeywords(s)) problems.push({ name: d.name, problem: `${where} keyword ${k}` });
      if (problems.length)
        return err(
          new NoemaError('ops.invalid_descriptor', `${d.name}: ${problems.map(p => p.problem).join('; ')}`, {
            params: { name: d.name, problem: problems[0]?.problem ?? '' },
          }),
        );
      if (ops.has(d.name))
        return err(
          new NoemaError('ops.invalid_descriptor', `${d.name}: registered twice`, { params: { name: d.name, problem: 'duplicate' } }),
        );
      ops.set(d.name, d);
      return ok(d);
    },
    describe(name) {
      const d = ops.get(name);
      return d ? ok(d) : err(new NoemaError('ops.unknown', `no operation ${name}`, { params: { name } }));
    },
    has: name => ops.has(name),
    list: sorted,
    search(query, only) {
      const want = words(query.q ?? '');
      const hits: Array<[number, OperationDescriptor]> = [];
      for (const d of sorted()) {
        if (only && !only(d.name)) continue;
        if (query.context && d.context !== query.context) continue;
        if (query.kind && d.kind !== query.kind) continue;
        if (query.audience && !d.audiences.includes(query.audience as Audience)) continue;
        let score = 1;
        if (want.length) {
          const name = new Set(words(d.name));
          const text = new Set(words(d.summary + ' ' + (d.description ?? '') + ' ' + d.emits.join(' ')));
          score = 0;
          for (const w of want)
            score += name.has(w)
              ? 3
              : [...name].some(n => n.startsWith(w))
                ? 2
                : text.has(w) || [...text].some(t => t.startsWith(w))
                  ? 1
                  : 0;
        }
        if (score > 0) hits.push([score, d]);
      }
      hits.sort((a, b) => b[0] - a[0] || (a[1].name < b[1].name ? -1 : 1));
      const limit = Math.min(Math.max(query.limit ?? 20, 1), 50);
      return {
        operations: hits.slice(0, limit).map(([, d]) => ({ name: d.name, kind: d.kind, context: d.context, summary: d.summary })),
        total: hits.length,
      };
    },
  };
}
