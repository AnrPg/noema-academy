/// <reference types="node" />
/** The stream's policy (src/runtimes/tool-task/stream-policy.ts; docs/TOOL_TASKS.md §20) on a manual clock with the memory
    gateway and fake clients: auto takes Selkies when its first picture comes in time, KasmVNC when Selkies fails or is too
    slow (fellBack, so the screen shows the toast), a forced kind is the only one tried, and Test my connection says what Auto
    will use. Also the setting's reading and the signal's bars. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manualClock } from '../adapters/memory/clock.ts';
import { fakeStreamClient, memoryStreamGateway, type FakeBehaviour, type FakeStreamClient } from '../adapters/memory/stream-gateway.ts';
import { STREAM_LIM, readStreamMode, signalBars, streamOrder, withTicket, type StreamKind, type StreamMode } from '../contracts/streams.ts';
import { connectStream, testConnection } from '../runtimes/tool-task/stream-policy.ts';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise<void>(r => setImmediate(r));
};
/** a box the fake clients can draw in, without a DOM */
const box = (): HTMLElement => {
  const kids: unknown[] = [];
  return {
    kids,
    ownerDocument: { createElement: () => ({ className: '', remove() {} }) },
    append: (k: unknown) => kids.push(k),
  } as unknown as HTMLElement;
};

function setup(mode: StreamMode, b: Record<StreamKind, FakeBehaviour>, o: Parameters<typeof memoryStreamGateway>[0] = {}) {
  const clock = manualClock();
  const timers = {
    setTimeout: (f: () => void, ms: number) => clock.setTimeout(f, ms),
    clearTimeout: (h: unknown) => {
      clock.clearTimeout(h as never);
    },
  };
  const gateway = memoryStreamGateway(o);
  const clients: Record<StreamKind, FakeStreamClient> = {
    selkies: fakeStreamClient('selkies', b.selkies, timers),
    kasmvnc: fakeStreamClient('kasmvnc', b.kasmvnc, timers),
  };
  const events: string[] = [];
  const deps = {
    gateway,
    client: (k: StreamKind) => Promise.resolve(clients[k]),
    timers,
    now: () => clock.now(),
    box: box(),
    viewOnly: false,
    label: 'Blender',
    mode,
    workspaceId: 'dk000000000000000001',
    offered: ['selkies', 'kasmvnc'] as StreamKind[],
    on: (e: { k: string; kind: StreamKind; fallback?: boolean }) => events.push(`${e.k}:${e.kind}${e.fallback ? ':fb' : ''}`),
  };
  return { clock, gateway, clients, events, deps };
}

test('auto: Selkies within the time → Selkies, no fallback', async () => {
  const s = setup('auto', { selkies: { k: 'works', connectMs: 500, frameMs: 900 }, kasmvnc: { k: 'works', connectMs: 100, frameMs: 200 } });
  const run = connectStream(s.deps);
  await flush();
  s.clock.advance(1000);
  const r = await run.done;
  assert.ok(r.ok);
  assert.equal(r.kind, 'selkies');
  assert.equal(r.fellBack, false);
  assert.deepEqual(s.events, ['trying:selkies', 'connected:selkies']);
  assert.equal(s.clients.kasmvnc.urls.length, 0, 'KasmVNC is never opened');
  assert.match(s.clients.selkies.urls[0] ?? '', /^wss:\/\/stream\.test\/selkies\/dk0+1\?ticket=t-/);
  assert.ok(
    s.gateway.calls.some(c => c.op === 'ice'),
    'Selkies asks for the ICE servers',
  );
});

test('auto: Selkies fails → KasmVNC, fellBack (the toast)', async () => {
  const s = setup('auto', { selkies: { k: 'fails', afterMs: 300 }, kasmvnc: { k: 'works', connectMs: 100, frameMs: 400 } });
  const run = connectStream(s.deps);
  await flush();
  s.clock.advance(300);
  await flush();
  s.clock.advance(400);
  const r = await run.done;
  assert.ok(r.ok);
  assert.equal(r.kind, 'kasmvnc');
  assert.equal(r.fellBack, true);
  assert.deepEqual(s.events, ['trying:selkies', 'trying:kasmvnc:fb', 'connected:kasmvnc']);
  assert.equal(s.clients.selkies.sessions[0]?.closed, true, 'the failed stream is closed');
});

test('auto: Selkies connected but no picture within autoMs → KasmVNC; a picture at autoMs − 1 is in time', async () => {
  const slow = setup('auto', {
    selkies: { k: 'works', connectMs: 200, frameMs: STREAM_LIM.autoMs + 500 },
    kasmvnc: { k: 'works', connectMs: 100, frameMs: 200 },
  });
  const run = connectStream(slow.deps);
  await flush();
  slow.clock.advance(STREAM_LIM.autoMs - 1);
  await flush();
  assert.deepEqual(slow.events, ['trying:selkies', 'connected:selkies'], 'still waiting for Selkies just before autoMs');
  slow.clock.advance(1);
  await flush();
  slow.clock.advance(200);
  const r = await run.done;
  assert.ok(r.ok && r.kind === 'kasmvnc' && r.fellBack);
  assert.equal(slow.clients.selkies.sessions[0]?.closed, true);

  const just = setup('auto', {
    selkies: { k: 'works', connectMs: 200, frameMs: STREAM_LIM.autoMs - 1 },
    kasmvnc: { k: 'works', connectMs: 100, frameMs: 200 },
  });
  const run2 = connectStream(just.deps);
  await flush();
  just.clock.advance(STREAM_LIM.autoMs);
  const r2 = await run2.done;
  assert.ok(r2.ok && r2.kind === 'selkies' && !r2.fellBack);
});

test('auto: a silent Selkies (no answer at all) falls back at autoMs; both failing says why', async () => {
  const s = setup('auto', { selkies: { k: 'silent' }, kasmvnc: { k: 'fails', afterMs: 50 } });
  const run = connectStream(s.deps);
  await flush();
  s.clock.advance(STREAM_LIM.autoMs);
  await flush();
  s.clock.advance(50);
  const r = await run.done;
  assert.ok(!r.ok);
  assert.equal(r.why, 'failed');
  assert.deepEqual(r.tried, ['selkies', 'kasmvnc']);
});

test('a forced kind is the only one tried, with connectMs', async () => {
  const s = setup('selkies', { selkies: { k: 'silent' }, kasmvnc: { k: 'works', connectMs: 1, frameMs: 2 } });
  const run = connectStream(s.deps);
  await flush();
  s.clock.advance(STREAM_LIM.autoMs);
  await flush();
  assert.equal(s.events.length, 1, 'no fallback when Selkies is forced');
  s.clock.advance(STREAM_LIM.connectMs - STREAM_LIM.autoMs);
  const r = await run.done;
  assert.ok(!r.ok && r.why === 'timeout');
  assert.equal(s.clients.kasmvnc.urls.length, 0);

  const k = setup('kasmvnc', { selkies: { k: 'works', connectMs: 1, frameMs: 2 }, kasmvnc: { k: 'works', connectMs: 10, frameMs: 20 } });
  const run2 = connectStream(k.deps);
  await flush();
  k.clock.advance(20);
  const r2 = await run2.done;
  assert.ok(r2.ok && r2.kind === 'kasmvnc' && !r2.fellBack);
  assert.ok(!k.gateway.calls.some(c => c.op === 'ice'), 'KasmVNC needs no ICE');
});

test('a refused ticket is a failed attempt (auto goes on); a kind not offered is none', async () => {
  const s = setup(
    'auto',
    { selkies: { k: 'works', connectMs: 1, frameMs: 2 }, kasmvnc: { k: 'works', connectMs: 1, frameMs: 2 } },
    { refuse: { selkies: 'runner.unavailable' } },
  );
  const run = connectStream(s.deps);
  await flush();
  s.clock.advance(5);
  const r = await run.done;
  assert.ok(r.ok && r.kind === 'kasmvnc' && r.fellBack);

  const n = setup('selkies', { selkies: { k: 'silent' }, kasmvnc: { k: 'silent' } });
  const r2 = await connectStream({ ...n.deps, offered: ['kasmvnc'] }).done;
  assert.ok(!r2.ok && r2.why === 'none');
});

test('cancel stops the run and closes what it opened', async () => {
  const s = setup('auto', { selkies: { k: 'works', connectMs: 100, frameMs: 200 }, kasmvnc: { k: 'silent' } });
  const run = connectStream(s.deps);
  await flush();
  run.cancel();
  s.clock.advance(200);
  const r = await run.done;
  assert.ok(!r.ok && r.why === 'cancelled');
  assert.equal(s.clients.selkies.sessions[0]?.closed, true);
});

test('Test my connection: each kind, the delay, and what Auto will use', async () => {
  const s = setup('auto', {
    selkies: { k: 'fails', afterMs: 100 },
    kasmvnc: { k: 'works', connectMs: 50, frameMs: 120, stats: { delayMs: 61, fps: 30 } },
  });
  const run = testConnection(s.deps);
  await flush();
  s.clock.advance(100);
  await flush();
  s.clock.advance(120);
  const r = await run.done;
  assert.deepEqual(r.selkies, { ok: false, why: 'failed' });
  assert.ok(r.kasmvnc.ok);
  assert.equal(r.kasmvnc.delayMs, 61);
  assert.equal(r.auto, 'kasmvnc');
  assert.ok(
    s.clients.kasmvnc.sessions.every(x => x.closed),
    'the test streams are closed',
  );
  assert.deepEqual(
    s.gateway.calls.filter(c => c.op === 'test').map(c => (c.input as { purpose: string }).purpose),
    ['selkies', 'kasmvnc'],
  );

  const none = setup('auto', { selkies: { k: 'silent' }, kasmvnc: { k: 'silent' } }, { test: false });
  const r2 = await testConnection(none.deps).done;
  assert.equal(r2.auto, null);
});

test('the setting, the order, the ticket in the address and the bars', () => {
  assert.equal(readStreamMode(undefined), 'auto');
  assert.equal(readStreamMode('kasmvnc'), 'kasmvnc');
  assert.equal(readStreamMode('vnc'), 'auto');
  assert.deepEqual(streamOrder('auto', ['kasmvnc', 'selkies']), ['selkies', 'kasmvnc']);
  assert.deepEqual(streamOrder('auto', ['kasmvnc']), ['kasmvnc']);
  assert.deepEqual(streamOrder('selkies', ['kasmvnc']), []);
  assert.equal(withTicket('wss://a.test/x?ticket=1', '2'), 'wss://a.test/x?ticket=1');
  assert.equal(withTicket('wss://a.test/x', 'a b'), 'wss://a.test/x?ticket=a+b');
  assert.equal(signalBars(32), 3);
  assert.equal(signalBars(90), 2);
  assert.equal(signalBars(240), 1);
  assert.equal(signalBars(null), 3);
  assert.equal(signalBars(30, 10), 1);
});

/* ---------- fresh TURN credentials before they expire (review R4) ---------- */

test('iceRenewInMs: two minutes before the credentials expire (half a short life); a skewed clock never late', async () => {
  const { iceRenewInMs, ICE_RENEW_MIN_MS } = await import('../runtimes/tool-task/stream-policy.ts');
  const { DESKTOP_LIM } = await import('../contracts/desktops.ts');
  const now = 1_000_000;
  assert.equal(iceRenewInMs(now + 10 * 60_000, now), 8 * 60_000, '10 min: renewed 2 min before');
  assert.equal(iceRenewInMs(now + 6_000, now), ICE_RENEW_MIN_MS, 'a short life: half of it, not sooner than the minimum');
  // review 2 S7: a fixed lead, so the credentials of a 2 h desktop (closesAt + 10 min) are not renewed while it is open
  const desk = DESKTOP_LIM.iceMarginMs + 2 * 60 * 60_000;
  assert.equal(iceRenewInMs(now + desk, now), desk - 2 * 60_000, 'two hours and the margin: 2 min before they expire');
  assert.ok(iceRenewInMs(now + desk, now) > 2 * 60 * 60_000, 'after the desktop closed');
  // a browser clock far behind the server's sees a life longer than the server ever mints: counted at most iceMaxMs
  assert.ok(iceRenewInMs(now + 10 * DESKTOP_LIM.iceMaxMs, now) < DESKTOP_LIM.iceMaxMs);
  // a browser clock far ahead sees them expired: counted as the longest life, not renewed in a loop
  assert.ok(iceRenewInMs(now - 60_000, now) > 60 * 60_000);
});

test('the outcome of a Selkies connection carries its ICE servers and when they expire; a given ICE is not asked again', async () => {
  const servers = [{ urls: ['turn:turn.example.org:3478'], username: '1:b', credential: 'c' }];
  const s = setup(
    'selkies',
    { selkies: { k: 'works', connectMs: 100, frameMs: 200 }, kasmvnc: { k: 'works', connectMs: 100, frameMs: 200 } },
    { ice: servers, iceExpiresAt: 123_456 },
  );
  const run = connectStream(s.deps);
  await flush();
  s.clock.advance(300);
  const r = await run.done;
  assert.ok(r.ok);
  assert.deepEqual(r.ice, { iceServers: servers, expiresAt: 123_456 });
  const asked = s.gateway.calls.filter(c => c.op === 'ice').length;
  const again = connectStream({ ...s.deps, ice: { iceServers: servers, expiresAt: 999 } });
  await flush();
  s.clock.advance(300);
  const r2 = await again.done;
  assert.ok(r2.ok);
  assert.equal(r2.ice?.expiresAt, 999);
  assert.equal(s.gateway.calls.filter(c => c.op === 'ice').length, asked, 'a renewal brings its own ICE servers');
});
