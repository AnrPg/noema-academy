/**
 * Human oversight on the server (plan X1-AUD, docs/adr/024, AI Act art. 14): an operation whose descriptor says
 * `humanOversight: 'approve'` does not run for an agent or a service principal until a person approved that very call;
 * `review` lets it run, and its result waits for a person before a learner sees it. A person calling such an operation is
 * the human in the loop and is not queued. Pure.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import type { OperationDescriptor } from '../../../contracts/operations/descriptor.ts';

export type { OversightItem } from '../../../contracts/audit.ts';

/** Agents and services wait for a person; people are the person. */
const AUTOMATED: ReadonlySet<string> = new Set(['agent', 'service']);

/** Which queue a call goes through, if any. */
export function oversightOf(d: Pick<OperationDescriptor, 'risk'>, principalKind: string): 'approve' | 'review' | null {
  const level = d.risk?.humanOversight ?? 'none';
  if (level === 'none' || !AUTOMATED.has(principalKind)) return null;
  return level;
}

/** JSON with its keys sorted, so the same input always gives the same text. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map(k => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return v === undefined ? 'null' : JSON.stringify(v);
}

/** The fingerprint of a call: an approval is for this operation with exactly this input. */
export const inputHash = (operation: string, input: unknown): string => sha256Hex(`${operation}\u001f${canonicalJson(input)}`);
