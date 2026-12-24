/// <reference types="node" />
/** The StreamGateway contract (src/ports/contract/stream.contract.ts, review R22) for each adapter: the tests' memory
    gateway, and the device's (src/adapters/device/stream-gateway.ts) over a fake operations client that serves the
    operations as the catalogue (src/contracts/operations/catalog/workspace.ts) answers them. */
import { NoemaError } from '../kernel/errors.ts';
import { memoryStreamGateway } from '../adapters/memory/stream-gateway.ts';
import { deviceStreams } from '../adapters/device/stream-gateway.ts';
import type { OpsCall } from '../adapters/device/terminal-gateway.ts';
import { streamGatewayContract } from '../ports/contract/stream.contract.ts';

/** code.open_workspace, code.stream_ticket, code.stream_ice, code.close_workspace and code.stream_test, in memory */
function fakeOps(now: () => number): OpsCall {
  const open = new Set<string>();
  let n = 0;
  const closed = (): NoemaError => new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.');
  const answer = (op: string, input: Record<string, unknown>): unknown => {
    const id = typeof input['workspaceId'] === 'string' ? input['workspaceId'] : null;
    if (op === 'code.open_workspace') {
      if (id && !open.has(id)) throw closed();
      const w = id ?? `dk${String(++n).padStart(18, '0')}`;
      open.add(w);
      return {
        workspace: { id: w, kind: 'desktop', streams: ['selkies', 'kasmvnc'] },
        workspaceId: w,
        streams: ['selkies', 'kasmvnc'],
        reused: !!id,
      };
    }
    if (op === 'code.stream_ticket' || op === 'code.stream_test') {
      const w = op === 'code.stream_test' ? 'dktest0000000000000' : id;
      if (!w || (op === 'code.stream_ticket' && !open.has(w))) throw closed();
      const purpose = String(input['purpose']);
      return {
        path: `/v1/workspaces/stream/${purpose}?ticket=v1.t${String(++n)}`,
        ticket: `v1.t${String(n)}`,
        expiresAt: now() + 30_000,
        purpose,
        workspaceId: w,
      };
    }
    if (op === 'code.stream_ice') {
      if (!id || !open.has(id)) throw closed();
      return {
        iceServers: [{ urls: ['turn:turn.example.org:3478?transport=udp'], username: '1798100600:b0123', credential: 'x' }],
        iceTransportPolicy: 'relay',
        expiresAt: now() + 2 * 60 * 60_000,
      };
    }
    if (op === 'code.close_workspace') {
      if (id) open.delete(id);
      return { closed: true };
    }
    throw new NoemaError('state.not_found', `no operation ${op}`);
  };
  return {
    call<T>(op: string, input: unknown): Promise<T> {
      try {
        return Promise.resolve(answer(op, input as Record<string, unknown>) as T);
      } catch (e) {
        return Promise.reject(e instanceof Error ? e : new Error(String(e)));
      }
    },
  };
}

streamGatewayContract('memory', () => ({ gateway: memoryStreamGateway(), now: Date.now }));
streamGatewayContract('device (over the operations)', () => {
  const ops = fakeOps(Date.now);
  return { gateway: deviceStreams({ api: () => ops, apiUrl: () => 'https://api.example.org' }), now: Date.now };
});
