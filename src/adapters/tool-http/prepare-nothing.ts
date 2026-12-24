/**
 * prepare() and reset() of a tool that has no emulator, only the learner's own account (Databricks, Fabric, Foundry:
 * docs/adr/057 "Tools without an emulator"). Noema creates nothing and removes nothing in a real account, so prepare accepts
 * only an empty spec and makes nothing, offline; reset has nothing of its own to remove and keeps whatever a receipt names.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import type { ToolDescriptor } from '../../contracts/tool-task.ts';
import type { PrepareReceipt, ResetReport, ToolSession } from '../../ports/tool.ts';

export function prepareNothing(d: ToolDescriptor, spec: Readonly<Record<string, unknown>>, s: ToolSession): AsyncResult<PrepareReceipt> {
  if (s.signal?.aborted) return Promise.resolve(err(new NoemaError('compute.cancelled', 'the call was stopped')));
  const keys = Object.keys(spec);
  if (keys.length)
    return Promise.resolve(
      err(
        new NoemaError('input.invalid', `prepare: ${d.id} prepares nothing (the learner works in their own account)`, {
          params: { path: '/' + (keys[0] ?? '') },
        }),
      ),
    );
  return Promise.resolve(ok({ tool: d.id, created: [] }));
}

export function resetNothing(receipt: PrepareReceipt, s: ToolSession): AsyncResult<ResetReport> {
  if (s.signal?.aborted) return Promise.resolve(err(new NoemaError('compute.cancelled', 'the call was stopped')));
  return Promise.resolve(ok({ removed: [], missing: [], kept: [...receipt.created] }));
}
