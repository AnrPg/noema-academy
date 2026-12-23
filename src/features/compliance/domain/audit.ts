/**
 * The audit log's hash chain (plan X1-AUD, docs/adr/023): the hash of an entry, and the check of a whole chain. A changed
 * field, a removed or an inserted entry is found at the first entry where the chain no longer holds. Pure.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import { canonicalEntry, GENESIS, type AuditEntry } from '../../../contracts/audit.ts';

export { canonicalEntry, GENESIS } from '../../../contracts/audit.ts';
export type { AuditEntry, AuditOutcome, NewAuditEntry } from '../../../contracts/audit.ts';

export const entryHash = (e: Omit<AuditEntry, 'hash'>): string => sha256Hex(canonicalEntry(e));

export type ChainProblem = 'hash' | 'link' | 'gap' | 'tenant';
export interface ChainCheck {
  readonly ok: boolean;
  /** how many entries were checked */
  readonly checked: number;
  /** the hash of the last entry checked (the head of the chain) */
  readonly head: string;
  /** the first entry where the chain breaks, and how */
  readonly broken?: { readonly seq: number; readonly problem: ChainProblem };
}

/**
 * Check entries of one tenant in sequence order. `from` is where they start: the previous entry's seq and hash (the
 * genesis by default), so a long log can be checked in pages.
 */
export function verifyChain(
  tenantId: string,
  entries: readonly AuditEntry[],
  from: { readonly seq: number; readonly hash: string } = { seq: 0, hash: GENESIS },
): ChainCheck {
  let prev = from;
  let checked = 0;
  for (const e of entries) {
    const broken = (problem: ChainProblem): ChainCheck => ({ ok: false, checked, head: prev.hash, broken: { seq: e.seq, problem } });
    if (e.tenantId !== tenantId) return broken('tenant');
    if (e.seq !== prev.seq + 1) return broken('gap');
    if (e.prevHash !== prev.hash) return broken('link');
    if (entryHash(e) !== e.hash) return broken('hash');
    prev = { seq: e.seq, hash: e.hash };
    checked++;
  }
  return { ok: true, checked, head: prev.hash };
}
