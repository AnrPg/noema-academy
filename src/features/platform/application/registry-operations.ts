/**
 * ops.describe and ops.search (docs/adr/011): the registry answers for itself, so an agent reads one descriptor or finds
 * operations by words without loading the whole catalogue. `visible` limits both to what this server serves (noema-api
 * answers only for the operations it handles).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { OperationRegistry, SearchQuery } from '../../../contracts/operations/registry.ts';
import type { OperationBus } from './operation-bus.ts';

export function handleRegistryOperations(
  bus: OperationBus,
  registry: OperationRegistry,
  visible: (name: string) => boolean = () => true,
): void {
  bus.handle('ops.describe', (input: { name: string }) => {
    const d = visible(input.name) ? registry.describe(input.name) : null;
    if (!d?.ok) return Promise.resolve(err(new NoemaError('ops.unknown', `no operation ${input.name}`, { params: { name: input.name } })));
    return Promise.resolve(ok({ data: { descriptor: d.value } }));
  });
  bus.handle('ops.search', (input: SearchQuery) => Promise.resolve(ok({ data: registry.search(input, visible) })));
}
