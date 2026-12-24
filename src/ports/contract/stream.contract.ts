/// <reference types="node" />
/**
 * The StreamGateway contract (src/ports/stream.ts; docs/adr/072 "Phase 4c", review R22). `make()` gives a gateway and a
 * clock. Every adapter passes it: the tests' memory gateway (src/adapters/memory/stream-gateway.ts) and the device's
 * (src/adapters/device/stream-gateway.ts) over a fake operations client that serves the operations as the catalogue
 * describes them (src/composition/stream-contract.test.ts).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { STREAM_KINDS } from '../../contracts/streams.ts';
import type { StreamGateway } from '../stream.ts';

export interface StreamGatewayHarness {
  readonly gateway: StreamGateway;
  readonly now: () => number;
}

const DESKTOP = { activityId: 'blender-first-cube', image: 'desktop', files: { 'notes.txt': 'a cube\n' } } as const;

export function streamGatewayContract(name: string, make: () => StreamGatewayHarness): void {
  describe(`StreamGateway contract: ${name}`, () => {
    test('open gives a desktop and the kinds of stream it offers; its id opens the same one again', async () => {
      const h = make();
      const a = await h.gateway.open(DESKTOP);
      assert.ok(a.ok, 'opened');
      assert.ok(a.value.workspaceId.length > 0);
      assert.ok(a.value.streams.length > 0 && a.value.streams.every(k => STREAM_KINDS.includes(k)), 'streams: known kinds');
      const b = await h.gateway.open({ ...DESKTOP, workspaceId: a.value.workspaceId });
      assert.ok(b.ok);
      assert.equal(b.value.workspaceId, a.value.workspaceId);
    });

    test('a ticket of each offered kind is a WebSocket address that carries a one-time ticket', async () => {
      const h = make();
      const a = await h.gateway.open(DESKTOP);
      assert.ok(a.ok);
      for (const kind of a.value.streams) {
        const t = await h.gateway.ticket(a.value.workspaceId, kind);
        assert.ok(t.ok, `a ${kind} ticket`);
        assert.match(t.value.url, /^wss?:\/\//);
        assert.ok(t.value.ticket.length > 0 || /[?&]ticket=/.test(t.value.url), 'the ticket, beside the address or in it');
      }
    });

    test('ice: the servers for the desktop; when they expire, it is later than now', async () => {
      const h = make();
      const a = await h.gateway.open(DESKTOP);
      assert.ok(a.ok);
      if (a.value.streams.includes('selkies')) assert.ok((await h.gateway.ticket(a.value.workspaceId, 'selkies')).ok);
      const r = await h.gateway.ice(a.value.workspaceId);
      assert.ok(r.ok);
      assert.ok(Array.isArray(r.value.iceServers));
      if (r.value.iceTransportPolicy !== undefined) assert.ok(['relay', 'all'].includes(r.value.iceTransportPolicy));
      if (r.value.expiresAt !== undefined) {
        assert.ok(r.value.iceServers.length > 0, 'credentials that expire come with servers');
        assert.ok(r.value.expiresAt > h.now(), 'they expire later');
      }
    });

    test('close: the desktop is gone, opening it by its id is workspace.closed', async () => {
      const h = make();
      const a = await h.gateway.open(DESKTOP);
      assert.ok(a.ok);
      assert.ok((await h.gateway.close(a.value.workspaceId)).ok);
      const again = await h.gateway.open({ ...DESKTOP, workspaceId: a.value.workspaceId });
      assert.ok(!again.ok);
      assert.equal(again.error.code, 'workspace.closed');
    });

    test('Test my connection (when offered): a test stream of each kind, without a task', async () => {
      const h = make();
      if (!h.gateway.test) return;
      for (const kind of STREAM_KINDS) {
        const t = await h.gateway.test(kind);
        assert.ok(t.ok, `a ${kind} test`);
        assert.match(t.value.url, /^wss?:\/\//);
      }
    });
  });
}
