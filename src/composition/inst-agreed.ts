/**
 * The client side of the operations agreed in the phase-2 review's second round that the generated SDK may not have yet
 * (src/composition/inst-fake-contracts.ts has their server side in the fake): their kind for the transport, and their
 * method on the typed client. Once the registry has an operation, the SDK's own kind and method are used and this adds
 * nothing.
 */
import { OPERATION_KINDS, type NoemaOpsClient, type Transport } from '../contracts/generated/ops-sdk.ts';

/** the agreed operations the SDK does not know yet, by kind */
export const AGREED_KINDS: Readonly<Record<string, 'query' | 'command'>> =
  'comm.get_push_state' in OPERATION_KINDS ? {} : { 'comm.get_push_state': 'query' };

/** an operation's kind: the SDK's, else an agreed one's */
export const kindOfOp = (name: string): 'query' | 'command' | 'job' | undefined => OPERATION_KINDS[name] ?? AGREED_KINDS[name];

/** the typed client with the agreed operations the generated SDK does not have yet */
export function withAgreedOps(client: NoemaOpsClient, t: Transport): NoemaOpsClient {
  if (!AGREED_KINDS['comm.get_push_state']) return client;
  return Object.assign(Object.create(Object.getPrototypeOf(client) as object) as NoemaOpsClient, client, {
    commGetPushState: (input: { readonly tenantId: string; readonly endpoint: string }) =>
      t.call<{ readonly subscribed: boolean; readonly accountMatches: boolean }>('comm.get_push_state', input),
  });
}
