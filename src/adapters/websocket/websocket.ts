/**
 * WebSockets (RFC 6455) over node:http's upgrade, without a dependency (docs/adr/072 "Phase 4b"): the terminal goes
 * browser ⇄ API ⇄ runner, and the runner ⇄ the Kubernetes API (pods/exec), over this one small implementation.
 *
 *   acceptUpgrade(req, socket, head, o)   the server's side of the handshake (GET, Upgrade: websocket, version 13, a key of
 *                                         16 bytes; a sub-protocol of o.protocols when the client offers one) → a WsConn
 *   refuseUpgrade(socket, status, body)   an HTTP answer instead, and the socket closed
 *   clientHandshake(open, o)              the client's side: `open` sends the GET with the headers given (node:http or
 *                                         node:https request), the 101 and its Sec-WebSocket-Accept are checked → the socket
 *   WsConn                                frames in and out: text and binary messages (fragmented ones joined, at most
 *                                         maxBytes), ping answered with pong, the close handshake; a client masks what it
 *                                         sends, a server refuses what is not masked (1002), too large is 1009
 * No extension is ever negotiated (no permessage-deflate), so two connections can be joined byte for byte (the API's proxy).
 */
import { createHash, randomBytes } from 'node:crypto';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const acceptKey = (key: string): string =>
  createHash('sha1')
    .update(key + GUID)
    .digest('base64');

export const OP = { cont: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 } as const;

/**
 * XOR `len` bytes of `buf` from `start` with the 4-byte key (RFC 6455 §5.3), in place: a 32-bit word at a time where the
 * bytes are aligned (they are in the buffers encodeFrame and FrameReader make), byte by byte for the rest. A stream of
 * hundreds of KB per frame (a KasmVNC framebuffer) goes through here on the runner.
 */
export function maskInPlace(buf: Uint8Array, start: number, len: number, key: Uint8Array): void {
  const k0 = key[0] ?? 0,
    k1 = key[1] ?? 0,
    k2 = key[2] ?? 0,
    k3 = key[3] ?? 0;
  let i = 0;
  const off = buf.byteOffset + start;
  if ((off & 3) === 0 && len >= 16) {
    const words = len >>> 2;
    const w = new Uint32Array(buf.buffer, off, words);
    // the key as the platform reads 4 bytes: the same order as the words it is applied to
    const k = new Uint32Array(Uint8Array.of(k0, k1, k2, k3).buffer)[0] ?? 0;
    for (let j = 0; j < words; j++) w[j] = (w[j] ?? 0) ^ k;
    i = words << 2;
  }
  for (; i < len; i++) {
    const at = start + i;
    const m = (i & 3) === 0 ? k0 : (i & 3) === 1 ? k1 : (i & 3) === 2 ? k2 : k3;
    buf[at] = (buf[at] ?? 0) ^ m;
  }
}

/** one frame: FIN set; masked with a random key when `mask` (a client's frames). `prefix`: one byte put before the payload
    (the channel byte of Kubernetes' exec streams), so the caller need not copy the payload to add it. One buffer, one copy
    of the payload, its start aligned for maskInPlace. */
export function encodeFrame(opcode: number, payload: Uint8Array, mask: boolean, fin = true, prefix?: number): Buffer {
  const pre = prefix === undefined ? 0 : 1;
  const len = payload.length + pre;
  const ext = len < 126 ? 0 : len < 65536 ? 2 : 8;
  const headLen = 2 + ext + (mask ? 4 : 0);
  const raw = Buffer.allocUnsafe(headLen + len + 3);
  const pad = (4 - ((raw.byteOffset + headLen) & 3)) & 3;
  const out = raw.subarray(pad, pad + headLen + len);
  out[0] = (fin ? 0x80 : 0) | (opcode & 0x0f);
  out[1] = (mask ? 0x80 : 0) | (ext === 0 ? len : ext === 2 ? 126 : 127);
  if (ext === 2) out.writeUInt16BE(len, 2);
  else if (ext === 8) out.writeBigUInt64BE(BigInt(len), 2);
  if (pre) out[headLen] = (prefix ?? 0) & 0xff;
  out.set(payload, headLen + pre);
  if (mask) {
    const key = randomBytes(4);
    key.copy(out, 2 + ext);
    maskInPlace(out, headLen, len, key);
  }
  return out;
}

export interface Frame {
  readonly fin: boolean;
  readonly opcode: number;
  readonly masked: boolean;
  readonly payload: Buffer;
}

/** frames out of a byte stream; `onError` with a close code when the stream breaks the protocol. The chunks of a frame
    that has not all come are kept in a list and joined once, when the frame is whole (not one Buffer.concat per chunk). */
export class FrameReader {
  private chunks: Buffer[] = [];
  private len = 0;
  /** the bytes needed before the next frame can be read further */
  private need = 2;
  private readonly maxFrame: number;
  private readonly onFrame: (f: Frame) => void;
  private readonly onError: (code: number, why: string) => void;
  private failed = false;
  constructor(maxFrame: number, onFrame: (f: Frame) => void, onError: (code: number, why: string) => void) {
    this.maxFrame = maxFrame;
    this.onFrame = onFrame;
    this.onError = onError;
  }
  push(chunk: Buffer): void {
    if (this.failed || !chunk.length) return;
    this.chunks.push(chunk);
    this.len += chunk.length;
    if (this.len < this.need) return;
    let b = this.chunks.length === 1 ? (this.chunks[0] ?? Buffer.alloc(0)) : Buffer.concat(this.chunks, this.len);
    this.chunks = [];
    this.len = 0;
    const keep = (need: number): void => {
      if (b.length) {
        this.chunks = [b];
        this.len = b.length;
      }
      this.need = need;
    };
    for (;;) {
      if (b.length < 2) {
        keep(2);
        return;
      }
      const b0 = b[0] ?? 0,
        b1 = b[1] ?? 0;
      if (b0 & 0x70) {
        this.fail(1002, 'reserved bits set (no extension was negotiated)');
        return;
      }
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let at = 2;
      if (len === 126) {
        if (b.length < 4) {
          keep(4);
          return;
        }
        len = b.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (b.length < 10) {
          keep(10);
          return;
        }
        const big = b.readBigUInt64BE(2);
        if (big > BigInt(this.maxFrame)) {
          this.fail(1009, 'frame too large');
          return;
        }
        len = Number(big);
        at = 10;
      }
      if (len > this.maxFrame) {
        this.fail(1009, 'frame too large');
        return;
      }
      const need = at + (masked ? 4 : 0) + len;
      if (b.length < need) {
        keep(need);
        return;
      }
      let payload: Buffer;
      if (masked) {
        // a copy (the socket's chunk stays as it came), unmasked in place
        payload = Buffer.from(b.subarray(at + 4, need));
        maskInPlace(payload, 0, len, b.subarray(at, at + 4));
      } else payload = b.subarray(at, need);
      b = b.subarray(need);
      const opcode = b0 & 0x0f;
      const fin = (b0 & 0x80) !== 0;
      if (opcode >= 8 && (!fin || len > 125)) {
        this.fail(1002, 'a control frame is short and whole');
        return;
      }
      this.onFrame({ fin, opcode, masked, payload });
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- onFrame may have called fail()
      if (this.failed) return;
    }
  }
  private fail(code: number, why: string): void {
    this.failed = true;
    this.chunks = [];
    this.len = 0;
    this.onError(code, why);
  }
}

export type WsMessage = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'binary'; readonly bytes: Buffer };

export interface WsConnOptions {
  readonly role: 'server' | 'client';
  /** the largest message taken (frames joined); bigger closes with 1009 */
  readonly maxBytes: number;
  /** bytes that came with the handshake, before the first read */
  readonly head?: Buffer;
}

/** one WebSocket connection over a socket whose handshake is done */
export class WsConn {
  readonly socket: Duplex;
  private readonly role: 'server' | 'client';
  private readonly maxBytes: number;
  private parts: Buffer[] = [];
  private partsLen = 0;
  private partOp = 0;
  private closing = false;
  private ended = false;
  private messageListeners: ((m: WsMessage) => void)[] = [];
  private closeListeners: ((code: number, reason: string) => void)[] = [];
  private readonly reader: FrameReader;
  constructor(socket: Duplex, o: WsConnOptions) {
    this.socket = socket;
    this.role = o.role;
    this.maxBytes = o.maxBytes;
    this.reader = new FrameReader(
      o.maxBytes,
      f => {
        this.frame(f);
      },
      (code, why) => {
        this.close(code, why);
      },
    );
    socket.on('data', (c: Buffer) => {
      this.reader.push(c);
    });
    socket.on('close', () => {
      this.end(1006, '');
    });
    socket.on('error', () => {
      this.end(1006, '');
    });
    socket.on('end', () => {
      this.end(1006, '');
    });
    // the bytes that came with the handshake are read once the caller has added its listeners (they may hold a whole message)
    const head = o.head;
    if (head?.length)
      queueMicrotask(() => {
        this.reader.push(head);
      });
  }
  onMessage(l: (m: WsMessage) => void): void {
    this.messageListeners.push(l);
  }
  onClose(l: (code: number, reason: string) => void): void {
    if (this.ended) l(1006, '');
    else this.closeListeners.push(l);
  }
  get open(): boolean {
    return !this.closing && !this.ended;
  }
  /** false when the socket's buffer is past its high-water mark: send no more until onDrain (flow control, docs/adr/072) */
  sendText(text: string): boolean {
    return this.raw(OP.text, Buffer.from(text, 'utf8'));
  }
  /** `prefix`: one byte before the bytes, in the same frame (a Kubernetes exec channel), without copying them first */
  sendBinary(bytes: Uint8Array, prefix?: number): boolean {
    return this.raw(OP.binary, bytes, prefix);
  }
  /** the bytes written and not yet taken by the socket */
  get bufferedAmount(): number {
    return this.socket.writableLength;
  }
  /** the socket's buffer has emptied after a send answered false */
  onDrain(l: () => void): void {
    this.socket.on('drain', l);
  }
  /** no more messages are read until resume: the peer then blocks once the buffers between fill */
  pause(): void {
    this.socket.pause();
  }
  resume(): void {
    this.socket.resume();
  }
  /** the close handshake: our close frame, then the socket ends when theirs comes (or after 2 s) */
  close(code = 1000, reason = ''): void {
    if (this.closing || this.ended) return;
    this.closing = true;
    const r = Buffer.from(reason.slice(0, 100), 'utf8');
    const p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code, 0);
    r.copy(p, 2);
    this.write(encodeFrame(OP.close, p, this.role === 'client'));
    setTimeout(() => {
      this.socket.destroy();
    }, 2000).unref();
  }
  private raw(op: number, payload: Uint8Array, prefix?: number): boolean {
    if (!this.open) return true;
    return this.write(encodeFrame(op, payload, this.role === 'client', true, prefix));
  }
  private write(b: Buffer): boolean {
    if (!this.socket.destroyed && this.socket.writable) return this.socket.write(b);
    return true;
  }
  private end(code: number, reason: string): void {
    if (this.ended) return;
    this.ended = true;
    this.socket.destroy();
    const ls = this.closeListeners;
    this.closeListeners = [];
    for (const l of ls) l(code, reason);
  }
  private frame(f: Frame): void {
    if (this.role === 'server' && !f.masked) {
      this.close(1002, 'a client masks its frames');
      return;
    }
    if (this.role === 'client' && f.masked) {
      this.close(1002, 'a server does not mask its frames');
      return;
    }
    if (f.opcode === OP.ping) {
      if (this.open) this.write(encodeFrame(OP.pong, f.payload, this.role === 'client'));
      return;
    }
    if (f.opcode === OP.pong) return;
    if (f.opcode === OP.close) {
      const code = f.payload.length >= 2 ? f.payload.readUInt16BE(0) : 1005;
      const reason = f.payload.subarray(2).toString('utf8');
      if (!this.closing) {
        this.closing = true;
        this.write(encodeFrame(OP.close, f.payload.subarray(0, 2), this.role === 'client'));
      }
      this.socket.end();
      this.end(code, reason);
      return;
    }
    if (f.opcode === OP.text || f.opcode === OP.binary) {
      if (this.partOp) {
        this.close(1002, 'a new message inside a fragmented one');
        return;
      }
      this.partOp = f.opcode;
    } else if (f.opcode !== OP.cont || !this.partOp) {
      this.close(1002, `opcode ${String(f.opcode)}`);
      return;
    }
    this.partsLen += f.payload.length;
    if (this.partsLen > this.maxBytes) {
      this.close(1009, 'message too large');
      return;
    }
    this.parts.push(f.payload);
    if (!f.fin) return;
    const all = this.parts.length === 1 ? (this.parts[0] ?? Buffer.alloc(0)) : Buffer.concat(this.parts, this.partsLen);
    const op = this.partOp;
    this.parts = [];
    this.partsLen = 0;
    this.partOp = 0;
    const m: WsMessage = op === OP.text ? { kind: 'text', text: all.toString('utf8') } : { kind: 'binary', bytes: all };
    for (const l of this.messageListeners) l(m);
  }
}

/** the server's side of the handshake → the connection, or null after an HTTP refusal */
export function acceptUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  o: { readonly maxBytes: number; readonly protocols?: readonly string[] },
): { readonly conn: WsConn; readonly protocol: string | null } | null {
  const protocol = acceptHandshake(req, socket, o.protocols);
  if (protocol === false) return null;
  return { conn: new WsConn(socket, { role: 'server', maxBytes: o.maxBytes, head }), protocol };
}

/** the handshake is a WebSocket's (version 13, a key of 16 bytes) */
export function isWebSocketHandshake(req: IncomingMessage): boolean {
  const key = req.headers['sec-websocket-key'];
  const upgrade = (req.headers.upgrade ?? '').toLowerCase();
  const connection = (req.headers.connection ?? '').toLowerCase();
  return (
    req.method === 'GET' &&
    upgrade === 'websocket' &&
    connection.split(/\s*,\s*/).includes('upgrade') &&
    req.headers['sec-websocket-version'] === '13' &&
    typeof key === 'string' &&
    Buffer.from(key, 'base64').length === 16
  );
}

/** the 101 of the server's side, nothing more (a proxy then joins the socket to another): the protocol chosen (null: none),
    or false after an HTTP refusal */
export function acceptHandshake(req: IncomingMessage, socket: Duplex, protocols?: readonly string[]): string | null | false {
  const key = req.headers['sec-websocket-key'];
  const upgrade = (req.headers.upgrade ?? '').toLowerCase();
  const connection = (req.headers.connection ?? '').toLowerCase();
  const version = req.headers['sec-websocket-version'];
  if (
    req.method !== 'GET' ||
    upgrade !== 'websocket' ||
    !connection.split(/\s*,\s*/).includes('upgrade') ||
    version !== '13' ||
    typeof key !== 'string' ||
    Buffer.from(key, 'base64').length !== 16
  ) {
    refuseUpgrade(socket, 400, 'a WebSocket handshake (version 13) was expected');
    return false;
  }
  const offered = (req.headers['sec-websocket-protocol'] ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const protocol = offered.find(p => protocols?.includes(p)) ?? null;
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(key)}`,
      ...(protocol ? [`Sec-WebSocket-Protocol: ${protocol}`] : []),
      '',
      '',
    ].join('\r\n'),
  );
  return protocol;
}

const REASON: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  410: 'Gone',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};
/** an HTTP answer to an upgrade request that is refused (JSON problem details), then the socket ends */
export function refuseUpgrade(socket: Duplex, status: number, detail: string, code = 'input.invalid'): void {
  const body = JSON.stringify({ type: 'about:blank', title: code, status, code, detail });
  if (socket.writable)
    socket.end(
      `HTTP/1.1 ${String(status)} ${REASON[status] ?? 'Error'}\r\nContent-Type: application/problem+json\r\nContent-Length: ${String(
        Buffer.byteLength(body),
      )}\r\nConnection: close\r\n\r\n${body}`,
    );
  socket.destroy();
}

/** what a client's request gives back: the 101's socket, or the answer that refused it */
export type UpgradeOutcome =
  | { readonly ok: true; readonly socket: Duplex; readonly head: Buffer; readonly headers: IncomingMessage['headers'] }
  | { readonly ok: false; readonly status: number; readonly body: string };

/** the client's side: `open(headers)` sends the GET with these headers and resolves with what came back */
export async function clientHandshake(
  open: (headers: Record<string, string>) => Promise<UpgradeOutcome>,
  o: { readonly protocols?: readonly string[]; readonly headers?: Record<string, string> } = {},
): Promise<
  { readonly socket: Duplex; readonly head: Buffer; readonly protocol: string | null } | { readonly status: number; readonly body: string }
> {
  const key = randomBytes(16).toString('base64');
  const outcome = await open({
    ...(o.headers ?? {}),
    connection: 'Upgrade',
    upgrade: 'websocket',
    'sec-websocket-version': '13',
    'sec-websocket-key': key,
    ...(o.protocols?.length ? { 'sec-websocket-protocol': o.protocols.join(', ') } : {}),
  });
  if (!outcome.ok) return { status: outcome.status, body: outcome.body };
  if (outcome.headers['sec-websocket-accept'] !== acceptKey(key)) {
    outcome.socket.destroy();
    return { status: 502, body: 'the server answered the handshake with a wrong Sec-WebSocket-Accept' };
  }
  const p = outcome.headers['sec-websocket-protocol'];
  const protocol = typeof p === 'string' && p ? p : null;
  if (protocol && !o.protocols?.includes(protocol)) {
    outcome.socket.destroy();
    return { status: 502, body: `the server chose a sub-protocol that was not offered (${protocol})` };
  }
  return { socket: outcome.socket, head: outcome.head, protocol };
}

/**
 * An `open` for clientHandshake over node:http(s): the request made by `make`, its upgrade or its answer. Within
 * `timeoutMs` (default 30 s), and within the request's own `timeout` option of silence, or the request is destroyed and
 * the answer is 504: a peer that takes the connection and never answers holds nobody's socket (or a count of open
 * terminals) for ever. The socket of a 101 has its idle timeout cleared (a terminal may be quiet for minutes).
 */
export function upgradeVia(
  make: (headers: Record<string, string>) => ClientRequest,
  o: { readonly timeoutMs?: number } = {},
): (headers: Record<string, string>) => Promise<UpgradeOutcome> {
  return headers =>
    new Promise(resolve => {
      let done = false;
      const finish = (r: UpgradeOutcome): boolean => {
        if (done) return false;
        done = true;
        clearTimeout(timer);
        resolve(r);
        return true;
      };
      const req = make(headers);
      const late = (): void => {
        if (finish({ ok: false, status: 504, body: 'no answer in time' })) req.destroy();
      };
      const timer = setTimeout(late, o.timeoutMs ?? 30_000);
      timer.unref();
      req.on('timeout', late);
      req.on('upgrade', (res, socket, head) => {
        socket.setTimeout(0);
        if (!finish({ ok: true, socket, head, headers: res.headers })) socket.destroy();
      });
      req.on('response', res => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size <= 4000) chunks.push(c);
        });
        res.on('end', () => {
          finish({ ok: false, status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8').slice(0, 2000) });
        });
        res.on('error', () => {
          finish({ ok: false, status: res.statusCode ?? 0, body: '' });
        });
      });
      req.on('error', e => {
        finish({ ok: false, status: 0, body: e.message });
      });
      req.end();
    });
}

/** a stream of bytes both ways that is not a socket (a tunnel into a sandbox: src/ports/workspaces.ts ByteStream) */
export interface ByteChannel {
  write(bytes: Uint8Array): unknown;
  onData(listener: (bytes: Uint8Array) => void): void;
  onEnd(listener: () => void): void;
  close(): void;
}

/**
 * The client's side of a handshake over a ByteChannel (phase 4c: the runner to a desktop's streamer, through the tunnel):
 * the GET with Host 127.0.0.1, the Origin when given and the sub-protocols offered, then the answer read up to its blank
 * line. A 101 with the right Sec-WebSocket-Accept (and a sub-protocol that was offered, or none) → the chosen protocol and
 * the bytes that came after the headers; anything else → the status and the start of the answer. No extension is offered,
 * so the connection can be joined byte for byte to another.
 */
export function handshakeOver(
  ch: ByteChannel,
  o: { readonly path: string; readonly origin?: string; readonly protocols?: readonly string[]; readonly timeoutMs?: number },
): Promise<
  | { readonly ok: true; readonly protocol: string | null; readonly head: Buffer }
  | { readonly ok: false; readonly status: number; readonly body: string }
> {
  const key = randomBytes(16).toString('base64');
  return new Promise(resolve => {
    let got = Buffer.alloc(0);
    let done = false;
    const finish = (r: Parameters<typeof resolve>[0]): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      finish({ ok: false, status: 504, body: 'the server inside did not answer the handshake in time' });
    }, o.timeoutMs ?? 15_000);
    ch.onEnd(() => {
      finish({ ok: false, status: 502, body: got.toString('latin1').slice(0, 300) || 'the server inside closed the connection' });
    });
    ch.onData(b => {
      if (done) return;
      got = Buffer.concat([got, Buffer.from(b)]);
      const at = got.indexOf('\r\n\r\n');
      if (at < 0) {
        if (got.length > 16 * 1024) finish({ ok: false, status: 502, body: 'the answer’s headers are too long' });
        return;
      }
      const lines = got.subarray(0, at).toString('latin1').split('\r\n');
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(lines[0] ?? '')?.[1] ?? 0);
      const headers = new Map<string, string>();
      for (const l of lines.slice(1)) {
        const i = l.indexOf(':');
        if (i > 0) headers.set(l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim());
      }
      if (status !== 101) {
        finish({ ok: false, status: status || 502, body: got.subarray(0, 300).toString('latin1') });
        return;
      }
      if (headers.get('sec-websocket-accept') !== acceptKey(key)) {
        finish({ ok: false, status: 502, body: 'the server inside answered with a wrong Sec-WebSocket-Accept' });
        return;
      }
      if (headers.has('sec-websocket-extensions')) {
        finish({ ok: false, status: 502, body: 'the server inside chose an extension that was not offered' });
        return;
      }
      const protocol = headers.get('sec-websocket-protocol') || null;
      if (protocol && !o.protocols?.includes(protocol)) {
        finish({ ok: false, status: 502, body: `the server inside chose a sub-protocol that was not offered (${protocol})` });
        return;
      }
      finish({ ok: true, protocol, head: got.subarray(at + 4) });
    });
    ch.write(
      Buffer.from(
        [
          `GET ${o.path} HTTP/1.1`,
          'Host: 127.0.0.1',
          ...(o.origin ? [`Origin: ${o.origin}`] : []),
          'Upgrade: websocket',
          'Connection: Upgrade',
          'Sec-WebSocket-Version: 13',
          `Sec-WebSocket-Key: ${key}`,
          ...(o.protocols?.length ? [`Sec-WebSocket-Protocol: ${o.protocols.join(', ')}`] : []),
          '',
          '',
        ].join('\r\n'),
        'latin1',
      ),
    );
  });
}

/** the sub-protocols a client's handshake offers (a proxy passes them on) */
export const offeredProtocols = (req: IncomingMessage): readonly string[] =>
  (req.headers['sec-websocket-protocol'] ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(s => /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(s))
    .slice(0, 8);
