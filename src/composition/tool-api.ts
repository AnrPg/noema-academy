/**
 * The device's two calls to our API for a tool task (docs/adr/057, 083), on the page's HTTP transport:
 *   · learn.check_tool_task, a command, with the learner's tool key in Noema-Tool-Credential (`callWith` and its headers);
 *   · learn.tool_nonce, a **query**: sent with `call`, never with headers of its own (the transport refuses any on a query,
 *     phase 6 review 1 C1); the operation is in BODY_QUERIES (sensitiveInput), so it goes as POST and is never kept: a used
 *     nonce never comes back from a cached copy.
 * Kept apart from tools-piece.ts so a test wires them through the real transport (src/composition/tool-api.test.ts).
 */
import type { HttpOpsTransport } from '../adapters/http-ops/transport.ts';
import type { RemoteCall } from './tool-tasks-device.ts';

export interface ToolApiCalls {
  readonly call: RemoteCall;
  readonly nonceCall: (input: Readonly<Record<string, unknown>>) => Promise<unknown>;
}

/** the two calls on the transport `api()` gives (null: no API at this deployment, the calls refuse) */
export function toolApiCalls(api: () => Pick<HttpOpsTransport, 'call' | 'callWith'> | null): ToolApiCalls {
  return {
    call: (input, headers) => {
      const t = api();
      return t ? t.callWith('learn.check_tool_task', input, { headers }) : Promise.reject(new Error('no API'));
    },
    nonceCall: input => {
      const t = api();
      return t ? t.call('learn.tool_nonce', input) : Promise.reject(new Error('no API'));
    },
  };
}
