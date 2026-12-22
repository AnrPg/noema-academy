/** The operation registry (docs/adr/011): descriptors, the registry, the input checker, the catalogue. */
import { EVENT_NAMES } from '../events/cloudevents.ts';
import { OPERATIONS } from './catalog/index.ts';
import { createOperationRegistry, type OperationRegistry } from './registry.ts';

export * from './descriptor.ts';
export * from './registry.ts';
export * from './schema-check.ts';
export * from './transport.ts';
export { OPERATIONS } from './catalog/index.ts';

/** A registry holding every declared operation (each checked against the event catalogue). Throws on a bad descriptor:
    that is a bug of the catalogue, caught by the unit tests before any build. */
export function defaultRegistry(): OperationRegistry {
  const r = createOperationRegistry({ events: EVENT_NAMES });
  for (const d of OPERATIONS) {
    const x = r.register(d);
    if (!x.ok) throw x.error;
  }
  return r;
}
