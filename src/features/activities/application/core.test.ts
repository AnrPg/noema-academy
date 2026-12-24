/* The activity core with fakes for every port: a missing or switched-off activity shows its fallback; a typed runtime is loaded
   once and mounted with its init; what the activity says is checked, limited and saved; at most two run at once (the oldest
   explorer is parked); a silent one is stopped; an attempt is kept when the exercise leaves; the exercises an app cannot run
   leave a chapter; the capabilities and what a pack lacks. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIVITY_PROTOCOL } from '../domain/protocol.ts';
import type { ActivityItem } from '../domain/activity.ts';
import { createActivityCore, type CoreHost } from './core.ts';
import type { ActivityDeps, BarButton, RuntimeCatalog, RuntimeDef, SessionView } from './ports.ts';

type Box = { kids: string[] };

class FakeView implements SessionView<Box> {
  box: Box = { kids: [] };
  root = this;
  notes: string[] = [];
  buttons: readonly BarButton[] = [];
  shown: { media: string | null; text: string; why: string | null } | null = null;
  state = 'teardown';
  sizes: unknown[] = [];
  on = true;
  seen: ((v: boolean) => void) | null = null;
  fallback(o: { media: string | null; text: string; why: string | null }): void {
    this.shown = o;
    if (o.why) this.notes.push(o.why);
  }
  clear(how: string): void {
    this.state = how;
    this.box.kids = [];
  }
  size(o: unknown): void {
    this.sizes.push(o);
  }
  note(t: string): void {
    this.notes.push(t);
  }
  announce(): void {
    /* not read here */
  }
  bar(b: readonly BarButton[]): void {
    this.buttons = b;
  }
  connected(): boolean {
    return this.on;
  }
  readonly fullscreen = null;
  watch(seen: (v: boolean) => void): () => void {
    this.seen = seen;
    return () => {
      this.seen = null;
    };
  }
  get lastNote(): string | undefined {
    return this.notes[this.notes.length - 1];
  }
}

const flush = (): Promise<void> => new Promise(r => setImmediate(r));

function rig(items: ActivityItem[], o: { width?: number } = {}) {
  const timers: { at: number; every: number; f: () => void; on: boolean }[] = [];
  let now = 1000;
  const records: { type: string; item: string; data: Readonly<Record<string, unknown>> }[] = [];
  const mounts: {
    id: string;
    init: Readonly<Record<string, unknown>> | null;
    send: (raw: unknown) => void;
    fail: (c: string) => void;
    got: string[];
  }[] = [];
  let loads = 0;
  const runtime = (id: string): RuntimeDef<Box> => ({
    id,
    version: 1,
    mount: (box, ctx) => {
      box.kids.push(id);
      const m = {
        id: ctx.act.id,
        init: ctx.init,
        send: (raw: unknown) => {
          ctx.onMessage(raw);
        },
        fail: (c: string) => {
          ctx.onFail(c);
        },
        got: [] as string[],
      };
      mounts.push(m);
      return {
        send: t => {
          m.got.push(t);
        },
        close: () => {
          m.got.push('closed');
        },
        values: () => ({ x: 1 }),
      };
    },
  });
  const catalog: RuntimeCatalog<CoreHost, Box> = {
    ids: () => ['sim-spec@1', 'opt@1'],
    has: id => id === 'sim-spec@1' || id === 'opt@1',
    isOn: (id, flags) => (id === 'opt@1' ? flags[id] === true : flags[id] !== false),
    available: () => true,
    unavailableNote: () => null,
    engines: () => [],
    engineOwner: () => null,
    load: id => {
      loads++;
      return Promise.resolve({ create: () => runtime(id) });
    },
  };
  const deps: ActivityDeps<CoreHost, Box> = {
    runtimes: () => catalog,
    engines: () => null,
    content: () => ({ TYPES: new Set(['mcq', 'sim']), needRequires: () => [] }),
    log: {
      saved: k => (k === 'blk:s1:a' ? { v: 1, data: { kept: true } } : null),
      attempt: () => null,
      record: (type, item, data) => {
        records.push({ type, item, data });
      },
    },
    page: {
      activities: () => ({ items }),
      shownIn: () => ({ language: 'en' }),
      config: () => undefined,
      setting: () => undefined,
      setSetting: () => undefined,
      asset: p => p,
      num: n => String(n),
      viewport: () => ({ width: o.width ?? 1200, height: 800 }),
      theme: () => ({ scheme: 'light' }),
    },
    time: {
      now: () => now,
      after: (ms, f) => {
        const t = { at: now + ms, every: 0, f, on: true };
        timers.push(t);
        return () => {
          t.on = false;
        };
      },
      every: (ms, f) => {
        const t = { at: now + ms, every: ms, f, on: true };
        timers.push(t);
        return () => {
          t.on = false;
        };
      },
      seed: () => 42,
      uid: () => 'u' + String(now),
    },
    errors: { report: () => ({}) as never },
    t: (k, v) => k + (v ? JSON.stringify(v) : ''),
    warn: () => undefined,
    protocol: ACTIVITY_PROTOCOL,
  };
  const advance = (ms: number): void => {
    const end = now + ms;
    for (;;) {
      const due = timers.filter(t => t.on && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      now = due.at;
      if (due.every) due.at += due.every;
      else due.on = false;
      due.f();
    }
    now = end;
  };
  const core = createActivityCore<Box>(deps);
  const msg = (type: string, payload: Record<string, unknown> = {}): unknown => ACTIVITY_PROTOCOL.out(type, payload);
  return { core, mounts, records, advance, msg, loads: () => loads };
}

const A = (id: string, o: Record<string, unknown> = {}): ActivityItem => ({
  id,
  runtime: 'sim-spec@1',
  fallback: { text: 'what ' + id + ' shows' },
  ...o,
});

test('an activity that is missing or cannot run here shows its fallback, with why', () => {
  const { core } = rig([A('a'), A('off', { runtime: 'opt@1' })]);
  const v1 = new FakeView(),
    v2 = new FakeView();
  core.mount(v1, 'nope', { start: true });
  assert.equal(v1.shown?.why, 'engine.act.missing');
  core.mount(v2, 'off', { start: true });
  assert.deepEqual(v2.shown, { media: null, text: 'what off shows', why: 'engine.act.notHere' });
  assert.equal(core.canRun(core.ITEMS['off']), false);
});

test('a typed runtime is loaded once and mounted with its init; what the activity says is checked and kept', async () => {
  const r = rig([A('a', { capabilities: ['state', 'evil'], strings: { en: { k: 'K' } } })]);
  const v = new FakeView();
  const s = r.core.mount(v, 'a', { place: 's1', start: true });
  assert.equal(v.lastNote, 'engine.act.loading');
  await flush();
  assert.equal(r.loads(), 1);
  assert.equal(v.state, 'running');
  const m = r.mounts[0];
  assert.ok(m);
  assert.equal(m.init?.['seed'], 42);
  assert.deepEqual(m.init['state'], { version: 1, data: { kept: true } });
  assert.deepEqual(m.init['capabilities'], ['state']);
  assert.deepEqual(m.init['strings'], { k: 'K' });
  assert.deepEqual(r.core.LIVE, [s]);
  m.send(r.msg('ready'));
  assert.equal(s.alive, true);
  m.send(r.msg('state', { version: 1, data: { n: 1 } }));
  m.send(r.msg('state', { version: 1, data: { n: 2 } }));
  r.advance(500);
  assert.deepEqual(r.records, [{ type: 'activity.saved', item: 'blk:s1:a', data: { v: 1, state: { n: 2 } } }], 'one save, the last state');
  m.send(r.msg('result', { score: 0.5, passed: false }));
  assert.equal(s.result?.score, 0.5);
  for (let i = 0; i < 4; i++) m.send({ p: 'noema.activity', v: 1, type: 'result', payload: { score: 9 } });
  assert.equal(s.strikes, 4);
  m.send({ p: 'noema.activity', v: 1, type: 'result', payload: { score: 9 } });
  assert.equal(v.shown?.why, 'engine.act.misbehaved', 'five bad messages: stopped');
  assert.deepEqual(
    v.buttons.map(b => b.kind),
    ['plain'],
  );
  assert.deepEqual(r.core.LIVE, []);
  // Restart mounts it again (the runtime is registered now: no second load)
  v.buttons[0]?.run();
  assert.equal(r.mounts.length, 2);
  assert.equal(r.loads(), 1);
  r.mounts[1]?.send({ p: 'noema.activity', v: 2, type: 'ready', payload: {} });
  assert.equal(v.shown.why, 'engine.act.newerProtocol');
  assert.equal(v.buttons.length, 0, 'a newer protocol: no Restart');
});

test('at most two run at once: a third parks the oldest explorer; one that stops answering is stopped', async () => {
  const r = rig([A('a'), A('b'), A('c')]);
  const views = [new FakeView(), new FakeView(), new FakeView()];
  const ss = ['a', 'b', 'c'].map((id, i) => r.core.mount(views[i] as FakeView, id, { start: true }));
  await flush();
  assert.equal(r.core.LIVE.length, 2);
  assert.ok(!r.core.LIVE.includes(ss[0] as never), 'the first explorer is parked');
  assert.deepEqual(
    views[0]?.buttons.map(b => b.kind),
    ['primary'],
  );
  for (const m of r.mounts.slice(1)) m.send(r.msg('ready'));
  r.advance(2000 * 4);
  assert.equal(views[1]?.shown?.why, 'engine.act.stopped', 'three pings without a pong');
});

test('an explorer starts when seen; an exercise keeps its attempt when it leaves', async () => {
  const r = rig([A('a')]);
  const v = new FakeView();
  r.core.mount(v, 'a', { place: 'x' });
  assert.equal(r.mounts.length, 0);
  assert.equal(v.buttons[0]?.kind, 'primary');
  v.seen?.(true);
  await flush();
  assert.equal(r.mounts.length, 1);
  const e = new FakeView();
  const s = r.core.mount(e, 'a', { ex: { id: 'ch1-e1', grade: { mode: 'reported' } }, task: { seed: 7 }, start: true });
  assert.equal(s.key, null);
  const m = r.mounts[1];
  assert.equal(m?.init?.['seed'], 7);
  m.send(r.msg('event', { name: 'tap' }));
  m.send(r.msg('result', { score: 1, passed: true }));
  assert.deepEqual(s.grade(), { ok: true, score: 1 });
  s.destroy();
  const att = r.records.find(x => x.type === 'activity.attempted');
  assert.equal(att?.item, 'ch1-e1');
  assert.equal((att.data['attempt'] as { seed: number }).seed, 7);
});

test('what this app can show, and what a pack asks that it lacks', () => {
  const r = rig([A('a'), A('off', { runtime: 'opt@1' })]);
  const c = {
    exercises: [
      { id: '1', type: 'mcq' },
      { id: '2', type: 'sim', activity: 'off' },
      { id: '3', type: 'sim', activity: 'a' },
      { id: '4', type: 'newer' },
    ],
    _hidden: 0,
  };
  const hidden = r.core.keepRunnable(c);
  assert.deepEqual(
    hidden.map(e => e.id),
    ['2', '4'],
  );
  assert.deepEqual(
    c.exercises.map(e => e.id),
    ['1', '3'],
  );
  assert.equal(c._hidden, 2);
  assert.ok(r.core.caps().has('runtime:sim-spec@1') && !r.core.caps().has('runtime:opt@1') && r.core.caps().has('engine:formula@1'));
  assert.deepEqual(r.core.lacks(['activities/v1', 'runtime:opt@1']), ['runtime:opt@1']);
});
