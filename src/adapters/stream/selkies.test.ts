/// <reference types="node" />
/** Selkies' client (src/adapters/stream/selkies.ts) without a browser: a fake signalling socket and a fake peer connection.
    Review R4: fresh TURN credentials reach the live connection (setConfiguration) and an ICE restart is offered over the
    signalling; the desktop's answer completes it, while no answer or an ERROR leaves the connection as it was (rolled back,
    not ended) and says false, so the screen opens a fresh stream instead. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StreamEnd } from '../../ports/stream.ts';
import { selkiesClient } from './selkies.ts';

type Listener = (e: unknown) => void;
class Emitter {
  private readonly ls = new Map<string, Listener[]>();
  addEventListener(type: string, l: Listener): void {
    this.ls.set(type, [...(this.ls.get(type) ?? []), l]);
  }
  emit(type: string, e: unknown = {}): void {
    for (const l of this.ls.get(type) ?? []) l(e);
  }
}

class FakeSocket extends Emitter {
  readyState = 0;
  readonly sent: string[] = [];
  send(t: string): void {
    this.sent.push(t);
  }
  close(): void {
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.emit('open');
  }
  say(text: string): void {
    this.emit('message', { data: text });
  }
}

class FakePeer extends Emitter {
  signalingState: RTCSignalingState = 'stable';
  connectionState: RTCPeerConnectionState = 'new';
  localDescription: { toJSON(): RTCSessionDescriptionInit } | null = null;
  readonly configs: RTCConfiguration[] = [];
  readonly offers: (RTCOfferOptions | undefined)[] = [];
  readonly remote: RTCSessionDescriptionInit[] = [];
  rollbacks = 0;
  constructor(c: RTCConfiguration) {
    super();
    this.configs.push(c);
  }
  setConfiguration(c: RTCConfiguration): void {
    this.configs.push(c);
  }
  setRemoteDescription(d: RTCSessionDescriptionInit): Promise<void> {
    this.remote.push(d);
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
    return Promise.resolve();
  }
  createAnswer(): Promise<RTCSessionDescriptionInit> {
    return Promise.resolve({ type: 'answer', sdp: 'v=0 answer' });
  }
  createOffer(o?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
    this.offers.push(o);
    return Promise.resolve({ type: 'offer', sdp: 'v=0 restart' });
  }
  setLocalDescription(d: RTCSessionDescriptionInit): Promise<void> {
    if (d.type === 'rollback') {
      this.rollbacks++;
      this.signalingState = 'stable';
      return Promise.resolve();
    }
    this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
    this.localDescription = { toJSON: () => d };
    return Promise.resolve();
  }
  addIceCandidate(): Promise<void> {
    return Promise.resolve();
  }
  getStats(): Promise<Map<string, unknown>> {
    return Promise.resolve(new Map<string, unknown>());
  }
  close(): void {
    this.connectionState = 'closed';
  }
  connect(): void {
    this.connectionState = 'connected';
    this.emit('connectionstatechange');
  }
}

/** a box whose document makes an inert <video> */
const box = (): HTMLElement => {
  const video = Object.assign(new Emitter(), {
    setAttribute: () => undefined,
    remove: () => undefined,
    focus: () => undefined,
    play: () => Promise.resolve(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  });
  return {
    ownerDocument: { createElement: () => video },
    append: () => undefined,
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
  } as unknown as HTMLElement;
};
const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise<void>(r => setImmediate(r));
};

async function connected(restartMs = 50) {
  let ws: FakeSocket | null = null;
  let pc: FakePeer | null = null;
  const client = selkiesClient({
    restartMs,
    socket: () => (ws = new FakeSocket()) as unknown as WebSocket,
    peer: c => (pc = new FakePeer(c)) as unknown as RTCPeerConnection,
  });
  const s = client.connect(box(), {
    url: 'wss://api.example.org/v1/workspaces/stream/selkies?ticket=t',
    iceServers: [{ urls: ['turn:turn.example.org:3478'], username: '100:old', credential: 'old' }],
    iceTransportPolicy: 'relay',
    viewOnly: false,
    label: 'Blender',
  });
  const ends: StreamEnd[] = [];
  s.onEnd(w => ends.push(w));
  const sock = ws as unknown as FakeSocket;
  const peer = pc as unknown as FakePeer;
  sock.open();
  sock.say('HELLO');
  sock.say('SESSION_OK 1');
  sock.say('1 ' + JSON.stringify({ sdp: { type: 'offer', sdp: 'v=0 desktop' } }));
  await flush();
  peer.connect();
  return { s, sock, peer, ends };
}
const FRESH = {
  iceServers: [{ urls: ['turn:turn.example.org:3478'], username: '200:new', credential: 'new' }],
  iceTransportPolicy: 'relay' as const,
  expiresAt: 200_000,
};

test('fresh credentials in place: setConfiguration, an ICE restart offered over the signalling, the answer completes it', async () => {
  const { s, sock, peer, ends } = await connected();
  assert.equal(typeof s.updateIce, 'function', 'Selkies can take fresh ICE servers');
  const p = s.updateIce?.(FRESH);
  await flush();
  assert.deepEqual(
    peer.configs.at(-1),
    { iceServers: FRESH.iceServers, iceTransportPolicy: 'relay' },
    'the new servers reach the peer connection',
  );
  assert.deepEqual(peer.offers.at(-1), { iceRestart: true });
  const offer = sock.sent.at(-1) ?? '';
  assert.match(offer, /^1 \{"sdp":\{"type":"offer"/, 'the restart offer goes to the desktop’s peer: ' + offer);
  sock.say('1 ' + JSON.stringify({ sdp: { type: 'answer', sdp: 'v=0 restarted' } }));
  assert.equal(await p, true);
  assert.equal(peer.remote.at(-1)?.sdp, 'v=0 restarted');
  assert.equal(peer.rollbacks, 0);
  assert.deepEqual(ends, [], 'the stream goes on');
});

test('a desktop that does not answer the restart: rolled back after restartMs, false, the stream goes on', async () => {
  const { s, peer, ends } = await connected(30);
  const yes = await s.updateIce?.(FRESH);
  assert.equal(yes, false);
  assert.equal(peer.rollbacks, 1);
  assert.equal(peer.signalingState, 'stable');
  assert.deepEqual(ends, []);
});

test('an ERROR while the restart waits refuses the restart, not the stream', async () => {
  const { s, sock, peer, ends } = await connected(5_000);
  const p = s.updateIce?.(FRESH);
  await flush();
  sock.say('ERROR unexpected offer');
  assert.equal(await p, false);
  assert.equal(peer.rollbacks, 1);
  assert.deepEqual(ends, []);
  // later an ERROR is the stream's refusal, as before
  sock.say('ERROR peer gone');
  assert.deepEqual(ends, ['failed']);
});

test('the desktop answers a restart with an offer of its own: answered, and the restart is done', async () => {
  const { s, sock, peer } = await connected(5_000);
  const p = s.updateIce?.(FRESH);
  await flush();
  sock.say('1 ' + JSON.stringify({ sdp: { type: 'offer', sdp: 'v=0 desktop again' } }));
  assert.equal(await p, true);
  assert.equal(peer.remote.at(-1)?.sdp, 'v=0 desktop again');
  assert.match(sock.sent.at(-1) ?? '', /^1 \{"sdp":\{"type":"answer"/);
});

test('a closed stream takes no fresh credentials', async () => {
  const { s } = await connected();
  s.close();
  assert.equal(await s.updateIce?.(FRESH), false);
});
