/* The open subject's page over its ports: S reads the log's fold and refuses writes, a save is one write 150 ms later
   that keeps a key changed elsewhere, the copy follows other writers, leaving the page saves, a redraw only for other
   devices; the results inbox records, flushes, pushes and only then deletes, once at a time. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LocalDay } from '../../../kernel/day.ts';
import type { Clock, TimerHandle } from '../../../ports/clock.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { Lifecycle } from '../../../ports/lifecycle.ts';
import { createInbox } from './inbox.ts';
import { createPageState } from './page-state.ts';
import type { EventDraft, SubjectLog } from './ports.ts';

function fakeClock(): Clock & { advance(ms: number): void } {
  let now = 0,
    n = 0;
  const timers = new Map<number, { at: number; f: () => void }>();
  const clock = {
    now: () => now,
    today: () => '2026-12-24' as LocalDay,
    timeZone: () => 'UTC',
    setTimeout(f: () => void, ms: number): TimerHandle {
      timers.set(++n, { at: now + ms, f });
      return n as unknown as TimerHandle;
    },
    clearTimeout(h: TimerHandle) {
      timers.delete(h as unknown as number);
    },
    setInterval: () => 0 as unknown as TimerHandle,
    clearInterval: () => undefined,
    sleep: () => Promise.resolve(),
    onDayChange: () => () => undefined,
    advance(ms: number) {
      now += ms;
      for (const [k, x] of [...timers])
        if (x.at <= now) {
          timers.delete(k);
          x.f();
        }
    },
  };
  return clock;
}
function reporter(): ErrorReporter & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    report(_e: unknown, o?: { where?: string }) {
      seen.push(o?.where ?? '');
      return {} as never;
    },
    catcher: (where: string) => () => {
      seen.push(where);
      return undefined;
    },
    journal: () => [],
    clearJournal: () => undefined,
    onReport: () => () => undefined,
  };
}
function lifecycle(): Lifecycle & { leave(): void } {
  const leaves: (() => void)[] = [];
  return {
    onLeave(f: () => void) {
      leaves.push(f);
      return () => undefined;
    },
    leave() {
      for (const f of leaves) f();
    },
  } as unknown as Lifecycle & { leave(): void };
}
function fakeLog(): SubjectLog & {
  recorded: EventDraft[];
  fireSettings(s: Record<string, unknown>): void;
  fireChange(why: string): void;
  subjectSettings: Record<string, unknown>;
} {
  const recorded: EventDraft[] = [];
  let onS: (s: Readonly<Record<string, unknown>>) => void = () => undefined,
    onC: (e: readonly unknown[], why: string) => void = () => undefined;
  const subjectSettings: Record<string, unknown> = {};
  const progress = { fc: { 'ch01#0': { due: 5 } }, res: {} };
  return {
    recorded,
    subjectSettings,
    progress: () => progress,
    settings: () => subjectSettings,
    record(d) {
      recorded.push(d);
      return d;
    },
    recordOnce: drafts => Promise.resolve(drafts),
    setSubjectSetting(_s, k, v) {
      subjectSettings[k] = v;
      return true;
    },
    onSettings(f) {
      onS = f;
      return () => undefined;
    },
    onChange(f) {
      onC = f;
      return () => undefined;
    },
    flush: () => Promise.resolve(true),
    idFor: (p, parts) => p + ':' + parts.join('|'),
    cardRating: g => g,
    fireSettings: s => {
      onS(s);
    },
    fireChange: why => {
      onC([], why);
    },
  };
}

test('the page state: S, the diff-save, the copy that follows, leaving saves, a redraw for other devices only', () => {
  const log = fakeLog(),
    clock = fakeClock(),
    errors = reporter(),
    life = lifecycle();
  let stored: string | null = JSON.stringify({ theme: 'dark', character: 'owl', apiKey: 'leak' }),
    device = 'dev-key',
    redraws = 0;
  const p = createPageState({
    subject: 'phys',
    log,
    settingsKey: {
      get: () => stored,
      set: v => {
        stored = v;
      },
    },
    deviceKey: {
      get: () => device,
      set: v => {
        device = v;
      },
    },
    defaultKey: 'site',
    course: [{ id: 'ch01', flashcards: [{ id: 'ch01-f1', q: 'q', a: 'a' }] }],
    errors,
    clock,
    lifecycle: life,
    redraw: () => {
      redraws++;
    },
  });
  assert.equal(p.S.settings.apiKey, 'dev-key');
  assert.equal(p.S.settings.theme, 'dark');
  assert.deepEqual(log.recorded[0], {
    type: 'card.imported',
    subject: 'phys',
    item: 'ch01-f1',
    data: { state: { due: 5 }, from: 'ch01#0' },
  });
  (p.S as unknown as Record<string, unknown>).res = {}; // never written: reported
  assert.deepEqual(errors.seen, ['engine.state.write']);
  // a choice made in the frame meanwhile (another writer of a:settings), then a change here
  stored = JSON.stringify({ theme: 'dark', character: 'fox' });
  p.S.settings.theme = 'light';
  p.S.settings.srcOn = ['b'];
  p.save();
  p.save();
  assert.equal((JSON.parse(stored) as Record<string, unknown>).theme, 'dark'); // not yet
  clock.advance(150);
  const after = JSON.parse(stored) as Record<string, unknown>;
  assert.equal(after.theme, 'light');
  assert.equal(after.character, 'fox');
  assert.equal('apiKey' in after, false);
  assert.equal(p.S.settings.character, 'fox'); // the copy follows
  assert.deepEqual(log.subjectSettings.srcOn, ['b']);
  // another tab changed the settings: the copy follows and a later save does not put the old value back
  stored = JSON.stringify({ theme: 'auto', character: 'fox' });
  log.fireSettings({ theme: 'auto', apiKey: 'no' });
  assert.equal(p.S.settings.theme, 'auto');
  assert.equal(p.S.settings.apiKey, 'dev-key');
  p.S.settings.apiKey = '';
  life.leave();
  assert.equal(device, '');
  assert.equal((JSON.parse(stored) as Record<string, unknown>).theme, 'auto');
  // goal was written by the first save, and the other tab's copy has it no longer: removed there, not put back (R17)
  assert.equal('goal' in (JSON.parse(stored) as Record<string, unknown>), false);
  log.fireChange('local');
  log.fireChange('tab');
  log.fireChange('remote');
  assert.equal(redraws, 1);
  assert.equal(p.learnt('xp.earned', null, { amount: 3 }) !== null, true);
  assert.deepEqual(log.recorded.at(-1), { type: 'xp.earned', subject: 'phys', data: { amount: 3 } });
  p.dispose();
});

test('the page state: a key removed elsewhere is not written back, a key deleted here is deleted', () => {
  const log = fakeLog(),
    clock = fakeClock();
  let stored: string | null = JSON.stringify({ theme: 'dark', course: 'greek', voice: 'x' });
  const p = createPageState({
    subject: 'phys',
    log,
    settingsKey: {
      get: () => stored,
      set: v => {
        stored = v;
      },
    },
    deviceKey: { get: () => '', set: () => undefined },
    defaultKey: '',
    course: [],
    errors: reporter(),
    clock,
    lifecycle: lifecycle(),
    redraw: () => undefined,
  });
  const read = (): Record<string, unknown> => JSON.parse(stored ?? '{}') as Record<string, unknown>;
  // another writer removes course while the subject is open; this page changes the theme
  stored = JSON.stringify({ theme: 'dark', voice: 'x' });
  p.S.settings.theme = 'light';
  p.save();
  clock.advance(150);
  assert.equal('course' in read(), false, 'not put back');
  assert.equal(read().theme, 'light');
  assert.equal('course' in p.S.settings, false, 'the copy follows the removal');
  // a key deleted on this page is deleted from the store
  Reflect.deleteProperty(p.S.settings, 'voice');
  p.save();
  clock.advance(150);
  assert.equal('voice' in read(), false);
  // a removal told by the log (another tab): the copy follows, and the next save keeps it removed
  stored = JSON.stringify({ voice: 'y' });
  log.fireSettings({ voice: 'y' });
  assert.equal(p.S.settings.theme, 'auto');
  p.save();
  clock.advance(150);
  assert.equal('theme' in read(), false);
  assert.equal(read().voice, 'y');
  p.dispose();
});

test('the results inbox: records, flushes, pushes, then deletes; once at a time; nothing without a cloud session', async () => {
  const log = fakeLog(),
    errors = reporter(),
    removed: string[] = [];
  let pushes = 0,
    told = 0,
    ready = true;
  const row = { schema: 'noema.results/v1', subject: 'phys', items: [{ kind: 'exercise', id: 'e1', ok: true }] };
  const inbox = createInbox({
    subject: 'phys',
    account: 'acc',
    log,
    clock: fakeClock(),
    errors,
    dayOf: () => '2026-12-24' as LocalDay,
    has: { section: () => false, chapter: () => false, exercise: id => id === 'e1', card: () => false },
    store: {
      ready: () => ready,
      rows: () => Promise.resolve([{ key: 'a:inbox:m:1', value: JSON.stringify(row) }]),
      remove: k => {
        removed.push(k);
        return Promise.resolve();
      },
      push: () => {
        pushes++;
        return Promise.resolve();
      },
    },
    applied: n => {
      told += n;
    },
  });
  const [a, b] = await Promise.all([inbox.check(), inbox.check()]);
  assert.deepEqual([a, b], [1, 0]);
  assert.equal(pushes, 1);
  assert.deepEqual(removed, ['a:inbox:m:1']);
  assert.equal(told, 1);
  ready = false;
  assert.equal(await inbox.check(), 0);
  // the log could not store them: the rows stay for the next check
  ready = true;
  log.flush = () => Promise.resolve(false);
  removed.length = 0;
  assert.equal(await inbox.check(), 1);
  assert.deepEqual(removed, []);
});
