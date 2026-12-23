/**
 * The `manual` PaymentProvider (plan T1-TUT, docs/adr/043; TD-15): the tutor records money they received (cash, a bank
 * transfer, a card on their own terminal) or gave back; nothing is collected online and no vendor is called, so every
 * request is settled at once with no vendor reference. It takes no notifications. The registry holds the providers by
 * id; a vendor's adapter joins it the day the owner subscribes to that vendor.
 */
import type { PaymentProvider, PaymentProviders } from '../../ports/payments.ts';

export const manualProvider: PaymentProvider = Object.freeze({
  id: 'manual',
  methods: Object.freeze(['cash', 'bank_transfer', 'card', 'other'] as const),
  collect: () => Promise.resolve({ status: 'settled' as const, ref: null }),
  refund: () => Promise.resolve({ status: 'settled' as const, ref: null }),
  notification: () => Promise.resolve(null),
});

/** A registry of the providers given (the first one with an id wins). */
export function paymentProviders(...providers: readonly PaymentProvider[]): PaymentProviders {
  const by = new Map<string, PaymentProvider>();
  for (const p of providers) if (!by.has(p.id)) by.set(p.id, p);
  return { get: id => by.get(id) ?? null, ids: () => [...by.keys()] };
}
