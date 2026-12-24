/// <reference types="node" />
/** The WebSocket of the terminal (RFC 6455, docs/adr/072 "Phase 4b"): the accept key, frames (masked, long, fragmented,
    split anywhere), the reader's limits, ping and close, and a real handshake over node:http both ways. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { OP, FrameReader, WsConn, acceptKey, acceptUpgrade, clientHandshake, encodeFrame, refuseUpgrade, upgradeVia } from './websocket.ts';

test('acceptKey: the example of RFC 6455 §1.3', () => {
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
});

test('frames: short, 16-bit and 64-bit lengths, masked or not, read back however the bytes are split', () => {
  for (const size of [0, 5, 125, 126, 300, 65_535, 70_000]) {
    for (const mask of [false, true]) {
      const payload = Buffer.alloc(size, 0x61 + (size % 20));
      const f = encodeFrame(OP.binary, payload, mask);
      const got: Buffer[] = [];
      const r = new FrameReader(
        1 << 20,
        fr => {
          assert.equal(fr.opcode, OP.binary);
          assert.equal(fr.masked, mask);
          got.push(fr.payload);
        },
        code => assert.fail(`refused ${String(code)}`),
      );
      for (let at = 0; at < f.length; at += 7) r.push(f.subarray(at, at + 7));
      assert.equal(got.length, 1, `one frame of ${String(size)}`);
      assert.ok(got[0]?.equals(payload), `payload of ${String(size)} (mask ${String(mask)})`);
    }
  }
});

test('the reader refuses: reserved bits (1002), a frame over the limit (1009), a long or fragmented control frame (1002)', () => {
  const refused = (max: number, frame: Buffer): number | null => {
    let code: number | null = null;
    new FrameReader(
      max,
      () => undefined,
      c => {
        code = c;
      },
    ).push(frame);
    return code;
  };
  const rsv = encodeFrame(OP.text, Buffer.from('x'), false);
  rsv[0] = (rsv[0] ?? 0) | 0x40;
  assert.equal(refused(100, rsv), 1002);
  assert.equal(refused(10, encodeFrame(OP.binary, Buffer.alloc(11), false)), 1009);
  assert.equal(refused(1000, encodeFrame(OP.ping, Buffer.alloc(126), false)), 1002);
  assert.equal(refused(1000, encodeFrame(OP.ping, Buffer.alloc(1), false, false)), 1002);
  assert.equal(refused(1000, encodeFrame(OP.text, Buffer.from('ok'), false)), null);
});

async function pair(maxBytes = 1024): Promise<{ server: WsConn; client: WsConn; stop: () => void }> {
  const srv = createServer();
  const got = new Promise<WsConn>(resolve => {
    srv.on('upgrade', (req, socket, head) => {
      const c = acceptUpgrade(req, socket, head, { maxBytes });
      if (c) resolve(c.conn);
    });
  });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as AddressInfo).port;
  const r = await clientHandshake(upgradeVia(headers => request({ host: '127.0.0.1', port, path: '/t', headers, agent: false })));
  assert.ok('socket' in r, JSON.stringify(r));
  const client = new WsConn(r.socket, { role: 'client', maxBytes, head: r.head });
  const server = await got;
  return {
    server,
    client,
    stop: () => {
      client.socket.destroy();
      server.socket.destroy();
      srv.close();
    },
  };
}

test('a real handshake: text and bytes both ways, a message in fragments, ping answered, close with its code', async () => {
  const { server, client, stop } = await pair();
  try {
    const atServer: string[] = [];
    const atClient: string[] = [];
    server.onMessage(m => atServer.push(m.kind === 'text' ? `t:${m.text}` : `b:${m.bytes.toString()}`));
    client.onMessage(m => atClient.push(m.kind === 'text' ? `t:${m.text}` : `b:${m.bytes.toString()}`));
    client.sendText('{"t":"stay"}');
    client.sendBinary(Buffer.from('ls\r'));
    // a message in two fragments, a ping between them (control frames may come inside a fragmented message)
    client.socket.write(encodeFrame(OP.text, Buffer.from('he'), true, false));
    client.socket.write(encodeFrame(OP.ping, Buffer.from('p'), true));
    client.socket.write(encodeFrame(OP.cont, Buffer.from('llo'), true));
    server.sendBinary(Buffer.from('$ '));
    await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(atServer, ['t:{"t":"stay"}', 'b:ls\r', 't:hello']);
    assert.deepEqual(atClient, ['b:$ ']);
    const closed = new Promise<[number, string]>(resolve => {
      client.onClose((code, reason) => {
        resolve([code, reason]);
      });
    });
    server.close(4001, 'replaced');
    assert.deepEqual(await closed, [4001, 'replaced']);
  } finally {
    stop();
  }
});

test('a server refuses an unmasked frame from a client (1002) and a message over its limit (1009)', async () => {
  for (const [frame, code] of [
    [encodeFrame(OP.text, Buffer.from('x'), false), 1002],
    [encodeFrame(OP.binary, Buffer.alloc(2000), true), 1009],
  ] as const) {
    const { client, stop } = await pair(1024);
    try {
      // the client hears the server's close frame with the code
      const closed = new Promise<number>(resolve => {
        client.onClose(c => {
          resolve(c);
        });
      });
      client.socket.write(frame);
      assert.equal(await closed, code);
    } finally {
      stop();
    }
  }
});

test('refuseUpgrade: a problem+json answer, then the socket ends', async () => {
  const srv = createServer();
  srv.on('upgrade', (_req, socket) => {
    refuseUpgrade(socket, 401, 'no ticket', 'workspace.ticket');
  });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as AddressInfo).port;
  try {
    const r = await clientHandshake(upgradeVia(headers => request({ host: '127.0.0.1', port, path: '/', headers, agent: false })));
    assert.ok(!('socket' in r));
    assert.equal(r.status, 401);
    assert.match(r.body, /workspace\.ticket/);
  } finally {
    srv.close();
  }
});
