/**
 * The activity core (docs/INTERACTIVE.md, docs/adr/001-interactive-activities.md): the trusted host of a pack's activities —
 * mini-apps, minigames and simulations. A theory block { t: 'interactive', activity } shows an explorer (not graded); an exercise
 * { type: 'sim', activity, task, grade, hints } an activity that is graded. The core knows only the RuntimeDef port, never a
 * runtime by name:
 *   registerRuntime({ id, version, mount(box, ctx) → port, autoHeight? })   a runtime (the typed ones of src/runtimes, loaded by
 *                                                                         runtime(id) the first time an activity needs one)
 *   registerEngine({ id, check?(spec), create(spec, {seed, task}) → { run(inputs) }, workerSource? })   an engine of sim-spec@1
 *                                                                         (formula@1 built in; the engine library's, wasm@1)
 *   registerGrader({ id, grade(...) })                                    reported, checks (domain/grading.ts)
 * Everything an activity says goes through the protocol's anti-corruption layer (domain/protocol.ts) first. A session draws
 * through the SessionView port; the core keeps how many run at once, starts them when seen, parks the oldest, watches that they
 * answer, and saves explorer states and attempts in the learning log.
 */
import {
  boxSize,
  capabilities,
  fallbackMedia,
  fallbackText,
  fixedHeight,
  isRunnable,
  missingRequires,
  readActivities,
  resized,
  restoredState,
  runtimesNeeded,
  SIM_SPEC,
  splitRunnable,
  stringsFor,
  type ActivityItem,
  type ExerciseRef,
  type Placement,
} from '../domain/activity.ts';
import { checksGrader, reportedGrader, type ActivityResult, type Grade, type Grader } from '../domain/grading.ts';
import { LIMITS, type InMessage } from '../domain/protocol.ts';
import type { ActivityDeps, BarButton, EngineDef, RuntimeDef, RuntimePort, SessionView } from './ports.ts';

/* i18n-ignore-start */ // runtime ids, event names, the words' keys: not text

/** what a typed runtime gets from the app (src/runtimes/types.ts RuntimeHost; the composition hands it over as that) */
export interface CoreHost {
  t(key: string, vars?: Readonly<Record<string, string | number>>): string;
  message(type: string, payload?: Readonly<Record<string, unknown>>, extra?: Readonly<Record<string, unknown>>): unknown;
  setting(key: string): unknown;
  setSetting(key: string, value: unknown): void;
  flags(): Readonly<Record<string, unknown>>;
  warn(...what: readonly unknown[]): void;
  now(): number;
  check(raw: unknown): unknown;
  asset(path: string): string;
  readonly compute: {
    engine(id: string): EngineDef | null;
    engines(): readonly string[];
    library(): readonly string[];
    compile(src: string): unknown;
    content(): unknown;
    parts(): Readonly<Record<string, unknown>>;
  };
  items(): Readonly<Record<string, ActivityItem>>;
  expr(): unknown;
  loadedRuntime(id: string): unknown;
  config(key: string): unknown;
  /** the open subject's id (the course a tool task's choice belongs to), or null */
  subject(): string | null;
  num(n: number, o?: Intl.NumberFormatOptions): string;
  simView(box: unknown, c: unknown, o: unknown): unknown;
  /** code@1's "Open in workshop", only where the frame has the code workshop */
  openWorkshop?(payload: Readonly<Record<string, unknown>>): void;
}

/** where and how an activity is mounted */
export interface MountOptions extends Placement {
  /** an exercise (graded): its id, type, task, grade and hints */
  readonly ex?: (Readonly<Record<string, unknown>> & { readonly id: string }) | null;
  readonly task?: { readonly seed?: unknown; readonly params?: unknown } | null;
  /** the section an explorer is in (its saved state is per place) */
  readonly place?: string;
  /** mount now, not when it comes into view */
  readonly start?: boolean;
}

/** a recorded event of the activity */
export interface ActivityEvent {
  readonly t: number;
  readonly name: unknown;
  readonly data: unknown;
}

/** one activity on the page */
export interface Session<Box> {
  readonly act: ActivityItem | undefined;
  readonly ex: MountOptions['ex'];
  readonly root: unknown;
  readonly key: string | null;
  attemptId: string;
  t0: number;
  seed: number | null;
  events: ActivityEvent[];
  result: ActivityResult | null;
  hintsUsed: number;
  state: { version: unknown; data: unknown } | null;
  port: RuntimePort | null;
  strikes: number;
  alive: boolean;
  misses: number;
  destroyed: boolean;
  /** a token while its runtime or engines load */
  loading: object | null;
  onResult: ((r: ActivityResult) => void) | null;
  nextHint: (() => string | null) | null;
  readonly view: SessionView<Box>;
  park(): void;
  destroy(): void;
  restart(): void;
  grade(): Grade | null;
  saveAttempt(): void;
  send(type: string, payload?: unknown): void;
  values(): unknown;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v != null && typeof v === 'object' && !Array.isArray(v);
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const KEEP_EVENTS = 200;

export type ActivityCore<Box> = ReturnType<typeof createActivityCore<Box>>;

export function createActivityCore<Box>(deps: ActivityDeps<CoreHost, Box>) {
  const { page, time, log } = deps;
  const t = (k: string, v?: Readonly<Record<string, string | number>>): string => deps.t(k, v);
  const { items: ITEMS, parts: PARTS } = readActivities(page.activities());
  // a pack with a coding activity: the learner may want the code workshop (its tab shows; src/features/workshop/domain/projects.ts workshopEligible)
  const workshop = page.workshop?.() ?? null;
  if (workshop && Object.values(ITEMS).some(a => a.runtime === 'code@1')) {
    try {
      workshop.noteCode();
    } catch (e) {
      deps.errors.report(e, { where: 'activities.workshop', severity: 'warning' });
    }
  }
  const RUNTIMES: Record<string, RuntimeDef<Box>> = {},
    GRADERS: Record<string, Grader> = {},
    ENGINES: Record<string, EngineDef> = {};
  // every runtime is on unless config.js switches it off (docs/adr/001 §4 "Feature flags"): NOEMA_CONFIG.activities['py-module@1'] = false;
  // py-module@1 still needs the website (its descriptor's rule in src/runtimes/manifests.ts)
  const flags = (): Readonly<Record<string, unknown>> => {
    const c = page.config('activities');
    return { 'html-app@1': true, 'py-module@1': true, ...(isObj(c) ? c : {}) };
  };
  const RTL = deps.runtimes,
    LIBR = deps.engines;
  const own = (id: string): boolean => has(RUNTIMES, id);
  /** switched on by the deployment: a typed runtime by its own rule ('opt-in': only when config.js says true), the others unless false */
  const switchedOn = (id: string): boolean => {
    const R = RTL();
    return R?.has(id) ? R.isOn(id, flags()) : flags()[id] !== false;
  };
  /** a runtime that is registered (or a typed one not loaded yet), switched on and can run here (py-module@1 only on the website) */
  const enabled = (id: string): boolean => {
    const R = RTL(),
      def = RUNTIMES[id];
    if (!(def || R?.has(id)) || !switchedOn(id)) return false;
    if (def) return typeof def.available !== 'function' || def.available();
    return !!R?.available(id);
  };
  /** the words the fallback shows where a runtime that is switched on cannot run (its own, or a typed runtime's descriptor's) */
  const unavailableNote = (id: string): string | null => {
    if (!switchedOn(id)) return null;
    const def = RUNTIMES[id];
    if (def) return typeof def.unavailable === 'function' ? def.unavailable() : null;
    const k = RTL()?.unavailableNote(id);
    return k ? t(k) : null;
  };
  /** every engine this app has: the registered ones, the library's and those a typed runtime brings (wasm@1), loaded or not */
  const engines = (): string[] => {
    const R = RTL();
    return [
      ...new Set([
        ...Object.keys(ENGINES),
        ...(LIBR()?.ids() ?? []),
        ...(R?.engines().filter(e => {
          const o = R.engineOwner(e);
          return !!o && switchedOn(o);
        }) ?? []),
      ]),
    ];
  };
  /** the capabilities of this app (pack.requires): the core + every runtime that is registered and switched on */
  const caps = (): Set<string> =>
    new Set([
      'activities/v1',
      ...[...new Set([...Object.keys(RUNTIMES), ...(RTL()?.ids() ?? [])])].filter(enabled).map(id => 'runtime:' + id),
      ...engines().map(id => 'engine:' + id),
    ]);
  const canRun = (a: unknown): boolean => isObj(a) && typeof a['runtime'] === 'string' && enabled(a['runtime']);

  const LIVE: Session<Box>[] = []; // the activities running now (at most liveMax())
  const liveMax = (): number => (page.viewport().width < 720 ? 1 : 2);
  // the activities on their way to LIVE (their runtime or engines still loading): they hold a slot too, so blocks that come into
  // view together never start more than liveMax() at once (else the last to finish loading parks the first, which never restarts)
  const STARTING = new Set<Session<Box>>();
  const starting = (except: Session<Box>): number => {
    let n = 0;
    for (const s of STARTING) {
      if (!s.loading || s.destroyed || !s.view.connected()) STARTING.delete(s);
      else if (s !== except) n++;
    }
    return n;
  };

  function registerRuntime(def: RuntimeDef<Box> | null | undefined): void {
    if (def && def.id && typeof def.mount === 'function') RUNTIMES[def.id] = def;
  }
  function registerGrader(def: Grader | null | undefined): void {
    if (def && def.id && typeof def.grade === 'function') GRADERS[def.id] = def;
  }
  function registerEngine(def: EngineDef | null | undefined): void {
    if (def && typeof def.id === 'string' && /^[a-z][a-z0-9-]*@\d+$/.test(def.id) && typeof def.create === 'function')
      ENGINES[def.id] = def;
  }
  registerEngine({ id: 'formula@1', check: () => [], create: () => ({ run: () => ({}) }) }); // sim-spec@1's built-in engine: the derived values are the model
  /** an engine ready to run: one registered here, or one of the library once it is loaded (null before) */
  const engine = (id: string): EngineDef | null => (has(ENGINES, id) ? (ENGINES[id] ?? null) : (LIBR()?.engine(id) ?? null));

  /** what a typed runtime gets from the app */
  const HOST: CoreHost = Object.freeze({
    t: (k: string, v?: Readonly<Record<string, string | number>>) => t(k, v),
    message: (type: string, payload?: Readonly<Record<string, unknown>>, extra?: Readonly<Record<string, unknown>>) =>
      deps.protocol.out(type, payload, extra),
    setting: (k: string) => page.setting(k),
    setSetting: (k: string, v: unknown) => {
      page.setSetting(k, v);
    },
    flags,
    warn: (...w: readonly unknown[]) => {
      deps.warn(...w);
    },
    now: () => time.now(),
    check: (raw: unknown) => deps.protocol.check(raw),
    asset: (p: string) => page.asset(p),
    // the engines (this core's and the library's), the expression language, the content checks and the pack's parts
    compute: Object.freeze({
      engine,
      engines,
      library: () => [...(LIBR()?.catalog.LIBRARY ?? [])],
      compile: (src: string) => {
        const L = LIBR();
        if (!L) throw new Error('the expression language is not loaded');
        return L.expr.compile(src);
      },
      content: () => deps.content(),
      parts: () => PARTS,
    }),
    items: () => ITEMS,
    expr: () => LIBR()?.expr ?? null,
    loadedRuntime: (id: string) => RUNTIMES[id] ?? null,
    subject: () => page.subject?.() || null,
    config: (k: string) => page.config(k),
    num: (n: number, o?: Intl.NumberFormatOptions) => page.num(n, o),
    // loaded before the item mounts (runtimesNeeded)
    simView: (box: unknown, c: unknown, o: unknown) => (deps.simView ? deps.simView(RUNTIMES[SIM_SPEC] ?? null, box as Box, c, o) : null),
    // the code workshop (#/playground): code@1's "Open in workshop", only where the frame has it
    ...(workshop
      ? {
          openWorkshop: (p: Readonly<Record<string, unknown>>) => {
            workshop.open(p);
          },
        }
      : {}),
  });

  const pendingRt = new Map<string, Promise<RuntimeDef<Box> | null>>();
  /** a runtime ready to mount: one registered here, or a typed one loaded now (once) and made for this app → null when it cannot */
  function runtime(id: string): Promise<RuntimeDef<Box> | null> {
    const mine = RUNTIMES[id];
    if (mine) return Promise.resolve(mine);
    const L = RTL();
    if (!L?.has(id) || !switchedOn(id)) return Promise.resolve(null);
    const pending = pendingRt.get(id);
    if (pending) return pending;
    const p = L.load(id).then(
      m => {
        const def = m.create(HOST);
        if (def) {
          registerRuntime(def);
          for (const e of def.engines ?? []) registerEngine(e);
        }
        pendingRt.delete(id);
        return def ?? null;
      },
      (e: unknown) => {
        pendingRt.delete(id);
        deps.errors.report(e, { where: 'engine.act.runtime', severity: 'warning', context: { runtime: id } });
        return null;
      },
    );
    pendingRt.set(id, p);
    return p;
  }

  const needs = (a: ActivityItem): readonly string[] => deps.content()?.needRequires?.([a], PARTS) ?? [];
  /** the library engines an activity needs (its spec's engine, its parts', a mini-app's) and not loaded yet */
  function unloaded(a: ActivityItem): string[] {
    const L = LIBR();
    if (!L) return [];
    return needs(a)
      .filter(r => r.startsWith('engine:'))
      .map(r => r.slice(7))
      .filter(id => !has(ENGINES, id) && L.has(id) && !L.loaded(id));
  }
  /** the typed runtimes whose engines an activity needs (wasm@1 of wasm-module@1) and that are not here yet */
  function owners(a: ActivityItem): string[] {
    const R = RTL();
    if (!R) return [];
    const ids = needs(a)
      .filter(r => r.startsWith('engine:'))
      .map(r => r.slice(7))
      .filter(id => !has(ENGINES, id))
      .map(id => R.engineOwner(id))
      .filter((x): x is string => !!x);
    return [...new Set(ids)];
  }

  /* ---------- persistence, in the learning log: activity.saved (an explorer's state per activity and place) and
     activity.attempted (the last attempt of each sim exercise) ---------- */
  function saveState(key: string, version: unknown, data: unknown): void {
    log.record('activity.saved', key, { v: Math.max(1, Math.floor(Number(version)) || 1), state: data === undefined ? null : data });
  }
  function saveAttempt(sess: Session<Box>): void {
    if (!sess.ex) return;
    // the last attempt wins: a session that is torn down later (its card left the page) never overwrites an attempt begun after it
    const had = log.attempt(sess.ex.id);
    if (had && had.id !== sess.attemptId && (had.t0 ?? 0) > sess.t0) return;
    const a: Record<string, unknown> = { t: time.now(), result: sess.result ?? null, events: sess.events.slice(-KEEP_EVENTS) };
    a['id'] = sess.attemptId;
    if (sess.seed !== null) a['seed'] = sess.seed;
    if (Number.isInteger(sess.t0) && sess.t0 >= 0) a['t0'] = sess.t0;
    if (Number.isInteger(sess.hintsUsed) && sess.hintsUsed >= 0) a['hints'] = sess.hintsUsed;
    log.record('activity.attempted', sess.ex.id, { attempt: a });
  }

  registerGrader(reportedGrader);
  registerGrader(
    checksGrader(() => {
      const X = LIBR()?.expr;
      return X ? (src, vals) => X.evaluate(src, vals) : null;
    }),
  );

  /** Mount an activity into a view. → the session (destroy, restart, grade) — always, even when the activity cannot run (it then
      shows its fallback). */
  function mount(view: SessionView<Box>, actId: string, ctx: MountOptions = {}): Session<Box> {
    const a = ITEMS[actId];
    const fb = (why: string | null): void => {
      view.fallback({ media: fallbackMedia(a), text: fallbackText(a, page.shownIn()), why });
    };
    const noop = (): void => {
      /* nothing runs: nothing to stop */
    };
    const sess: Session<Box> = {
      act: a,
      ex: ctx.ex ?? null,
      root: view.root ?? null,
      key: ctx.ex ? null : 'blk:' + (ctx.place ?? '') + ':' + actId,
      attemptId: time.uid(),
      t0: time.now(),
      seed: null,
      events: [],
      result: null,
      hintsUsed: 0,
      state: null,
      port: null,
      strikes: 0,
      alive: false,
      misses: 0,
      destroyed: false,
      loading: null,
      onResult: null,
      nextHint: null,
      view,
      park: noop,
      destroy: noop,
      restart: noop,
      grade: () => null,
      saveAttempt: () => {
        saveAttempt(sess);
      },
      send: (type, payload) => sess.port?.send(type, payload),
      values: () => (sess.port && typeof sess.port.values === 'function' ? sess.port.values() : null),
    };
    if (!a) {
      fb(t('engine.act.missing'));
      return sess;
    }
    if (!canRun(a)) {
      fb(unavailableNote(a.runtime) ?? t('engine.act.notHere'));
      return sess;
    }
    const seedOf = (): number => {
      const s = ctx.task?.seed;
      return typeof s === 'number' && Number.isInteger(s) ? s >>> 0 : time.seed();
    };
    let evWin: number[] = [];
    const stops: (() => void)[] = [];
    let unwatch: (() => void) | null = null;
    const btn = (label: string, run: () => void, kind: BarButton['kind'] = 'ghost'): BarButton => ({ label, kind, run });
    function stop(reason: string, offerRestart = true): void {
      teardown();
      fb(reason);
      view.bar(
        offerRestart
          ? [
              btn(
                '↻ ' + t('engine.act.restart'),
                () => {
                  start();
                },
                'plain',
              ),
            ]
          : [],
      );
    }
    function teardown(): void {
      sess.alive = false;
      for (const s of stops.splice(0)) s();
      try {
        sess.port?.send('destroy');
      } catch (e) {
        deps.errors.report(e, { where: 'engine.act.destroy', severity: 'debug' }); // the frame is already gone: nothing left to tell it
      }
      try {
        sess.port?.close();
      } catch (e) {
        deps.errors.report(e, { where: 'engine.act.close', severity: 'debug' }); // the port is already closed
      }
      sess.port = null;
      const i = LIVE.indexOf(sess);
      if (i >= 0) LIVE.splice(i, 1);
      view.clear('teardown');
    }
    function strike(why: string): void {
      sess.strikes++;
      deps.warn('[noema] activity', actId, why);
      if (sess.strikes >= LIMITS.strikes) stop(t('engine.act.misbehaved'));
    }
    function makeRoom(): void {
      while (LIVE.length >= liveMax()) {
        const old = LIVE.find(s => s !== sess && !s.ex) ?? LIVE.find(s => s !== sess);
        if (!old) break;
        old.park();
      }
    }
    let saveT: (() => void) | null = null;
    /** a message from the activity, already checked by the protocol's layer */
    function onMessage(m: InMessage): void {
      const p = m.payload;
      switch (m.type) {
        case 'ready':
          sess.alive = true;
          view.note('');
          return;
        case 'pong':
          sess.misses = 0;
          return;
        case 'resize': {
          if (fixedHeight(ctx) || (a && RUNTIMES[a.runtime]?.autoHeight)) return;
          view.size({ height: String(resized(Number(p['h']), page.viewport().height)) + 'px', aspectRatio: '' });
          return;
        }
        case 'state': {
          sess.state = { version: p['version'], data: p['data'] };
          const key = sess.key;
          if (!key) return;
          saveT?.();
          saveT = time.after(400, () => {
            saveState(key, p['version'], p['data']);
          });
          return;
        }
        case 'event': {
          const now = time.now();
          evWin = evWin.filter(x => now - x < 1000);
          evWin.push(now);
          if (evWin.length > LIMITS.eventsPerSec) {
            strike('too many events');
            return;
          }
          if (sess.events.length >= LIMITS.eventsPerAttempt) return;
          sess.events.push({ t: now, name: p['name'], data: p['data'] });
          return;
        }
        case 'result':
          sess.result = {
            score: Number(p['score']),
            passed: p['passed'] === true,
            detail: typeof p['detail'] === 'string' && p['detail'] ? p['detail'] : null,
            t: time.now(),
          };
          sess.onResult?.(sess.result);
          return;
        case 'hint:request': {
          const r = sess.nextHint?.() ?? null;
          sess.port?.send('hint', { text: r }, { re: m.id });
          return;
        }
        case 'a11y:announce':
          view.announce(String(p['text']));
          return;
        case 'py:out':
        case 'py:status':
          return; // the Python runtime's own traffic (src/runtimes/py-module reads it)
        case 'error': {
          const code = String(p['code']);
          if (code === 'runaway') {
            stop(t('engine.act.stopped'));
            return;
          }
          view.note(t('engine.act.error', { code }));
          deps.warn('[noema] activity error', actId, code, p['message'] ?? '');
          return;
        }
      }
    }
    // a runtime that first shows a card and no frame (external-embed@1 before consent) does not count toward the live activities
    // until it says so (onLive): a card holds no slot and parks nothing (docs/INTERACTIVE_EMBED.md)
    const waits = (): boolean => {
      try {
        return !!RUNTIMES[a.runtime]?.waits?.(a);
      } catch (e) {
        deps.errors.report(e, { where: 'engine.act.waits', severity: 'debug' });
        return false;
      }
    };
    function goLive(): void {
      if (sess.destroyed || !sess.port || LIVE.includes(sess)) return;
      makeRoom();
      LIVE.push(sess);
    }
    /** start: first the library engines the activity needs (each loaded once, on demand), then the runtime. A failed load shows as
        the runtime's own failure (its engine is missing) */
    function start(): void {
      if (sess.destroyed || !a) return;
      const want = unloaded(a);
      // the typed runtimes it needs: its own, the sim-spec view it draws with, the owners of the engines it uses (wasm-module@1: wasm@1)
      const rts = [...new Set([...runtimesNeeded(a), ...owners(a)])].filter(id => !own(id));
      if (!want.length && !rts.length) {
        begin();
        return;
      }
      teardown();
      view.clear('loading');
      view.note(t('engine.act.loading'));
      const tok = (sess.loading = {});
      STARTING.add(sess);
      const L = LIBR();
      void Promise.all([want.length && L ? L.load(want) : null, ...rts.map(runtime)]).then(([, ...rt]) => {
        if (sess.loading !== tok || sess.destroyed) return;
        if (!own(a.runtime) || rt.some(x => !x)) {
          sess.loading = null;
          stop(t('engine.act.failed'));
          return;
        }
        begin();
      });
    }
    function begin(): void {
      sess.loading = null;
      if (sess.destroyed || !a) return;
      const rt = RUNTIMES[a.runtime];
      if (!rt) {
        stop(t('engine.act.failed'));
        return;
      }
      const waiting = waits();
      teardown();
      if (!waiting) makeRoom();
      view.clear('running');
      view.note(t('engine.act.loading'));
      view.bar([
        btn('↻ ' + t('engine.act.restart'), () => {
          sess.attemptId = time.uid();
          sess.events = [];
          sess.result = null;
          start();
        }),
        ...(view.fullscreen ? [btn('⛶ ' + t('engine.act.fullscreen'), () => view.fullscreen?.toggle())] : []),
      ]);
      view.size(boxSize(a, ctx, !!rt.autoHeight));
      if (sess.seed === null || !ctx.ex) sess.seed = seedOf();
      const st = stringsFor(a, page.shownIn());
      const { state, newer } = restoredState(sess.key ? log.saved(sess.key) : null, a['stateVersion']);
      const stateVersion = typeof a['stateVersion'] === 'number' && a['stateVersion'] ? a['stateVersion'] : 1;
      const init = {
        activityId: a.id,
        exerciseId: sess.ex?.id ?? null,
        attemptId: sess.attemptId,
        seed: sess.seed,
        task: isObj(ctx.task?.params) ? ctx.task.params : {},
        locale: st.locale,
        strings: st.table,
        theme: page.theme(),
        state,
        stateVersion,
        capabilities: capabilities(a),
        limits: { msgBytes: LIMITS.msg, stateBytes: LIMITS.state, eventsPerSec: LIMITS.eventsPerSec },
      };
      sess.misses = 0;
      const fail = (why: string): void => {
        const mine = rt.failText?.(why, a);
        if (mine) stop(mine.text, mine.restart);
        else if (why === 'unsupported') stop(t('engine.act.notHere'), false);
        else if (why === 'spec') stop(t('engine.act.failed'), false);
        else if (why === 'runaway') stop(t('engine.act.stopped'));
        else stop(why === 'navigated' ? t('engine.act.misbehaved') : t('engine.act.failed'));
      };
      try {
        sess.port = rt.mount(view.box, {
          act: a,
          init,
          title: t('engine.act.frameTitle', { id: a.id }),
          onLive: () => {
            void Promise.resolve().then(goLive);
          },
          onMessage: raw => {
            const r = deps.protocol.check(raw);
            if (r.ok) onMessage(r.msg);
            else if (r.version) stop(t('engine.act.newerProtocol'), false);
            else if (!r.ignore) strike(r.why);
          },
          onFail: fail,
        });
      } catch (e) {
        deps.errors.report(e, { where: 'engine.act.mount', severity: 'warning', context: { activity: actId } });
        stop(t('engine.act.failed'));
        return;
      }
      if (newer) view.note(t('engine.act.newerState')); // kept untouched for the newer app; this one starts clean
      if (!waiting) LIVE.push(sess);
      // watchdog: ping every 2 s; three missed answers → stopped, with Restart (the loop guard trips sooner, src/runtimes/loop-guard.ts)
      stops.push(
        time.every(2000, () => {
          if (!view.connected()) {
            destroy();
            return;
          }
          if (!sess.port) return;
          if (sess.misses >= 3) {
            stop(t('engine.act.stopped'));
            return;
          }
          sess.misses++;
          sess.port.send('ping');
        }),
      );
      // a frame that never says hello: its start timed out
      stops.push(
        time.after(15000, () => {
          if (!sess.alive) stop(t('engine.act.failed'));
        }),
      );
      stops.push(() => {
        saveT?.();
        saveT = null;
      });
    }
    sess.park = () => {
      if (!sess.port) return;
      teardown();
      fb('');
      view.bar([
        btn(
          '▶ ' + t('engine.act.start'),
          () => {
            start();
          },
          'primary',
        ),
      ]);
    };
    function destroy(): void {
      if (sess.destroyed) return;
      if (sess.ex && (sess.events.length || sess.result)) saveAttempt(sess);
      teardown();
      sess.destroyed = true;
      unwatch?.();
      unwatch = null;
    }
    sess.destroy = destroy;
    sess.restart = () => {
      start();
    };
    sess.grade = () => {
      const mode = isObj(sess.ex?.['grade']) && typeof sess.ex['grade']['mode'] === 'string' ? sess.ex['grade']['mode'] : 'reported';
      const g = GRADERS[mode];
      if (!g) return null;
      const r = g.grade(
        {
          result: sess.result,
          events: sess.events.length,
          hintsUsed: sess.hintsUsed,
          values: () => {
            const v = sess.values();
            return isObj(v) ? v : null;
          },
        },
        isObj(sess.ex?.['grade']) ? sess.ex['grade'] : null,
        time.now(),
      );
      if (!r) return null;
      if (r.result) sess.result = r.result;
      return r.grade;
    };
    // lazy: an explorer starts when it comes into view (and only while there is room); offscreen it is paused
    if (ctx.start) start();
    else {
      unwatch = view.watch(visible => {
        if (visible && !sess.port && (LIVE.length + starting(sess) < liveMax() || waits())) start();
        else if (sess.port && sess.alive) sess.port.send(visible ? 'resume' : 'pause');
      });
      if (unwatch) {
        fb('');
        view.bar([
          btn(
            '▶ ' + t('engine.act.start'),
            () => {
              start();
            },
            'primary',
          ),
        ]);
      } else start();
    }
    return sess;
  }

  /** Leaving a page: every activity whose view left the page is destroyed. */
  function sweep(): void {
    for (const s of [...LIVE]) if (!s.view.connected()) s.destroy();
  }
  /** the app's look changed (a dark system theme): every running activity gets the new tokens */
  function retheme(): void {
    for (const s of LIVE) s.send('theme', page.theme());
  }

  /* ---------- content the app cannot show: never a crash (docs/adr/001 D1) ---------- */
  const knownType = (ty: string): boolean => !!deps.content()?.TYPES?.has(ty);
  /** an exercise this app can show (a known type; a sim whose runtime is on here) */
  const runnable = (e: ExerciseRef): boolean => isRunnable(e, knownType, x => typeof x === 'string' && canRun(ITEMS[x]));
  /** A chapter's exercises without the ones this app cannot run: they stay in the pack and come back once the app can show them.
      → the ones hidden */
  function keepRunnable<E extends ExerciseRef>(c: { exercises?: E[]; _hidden?: number }): E[] {
    const { keep, hidden } = splitRunnable(c.exercises ?? [], runnable);
    if (hidden.length) {
      c.exercises = keep;
      c._hidden = (c._hidden ?? 0) + hidden.length;
    }
    return hidden;
  }
  /** pack.requires this app lacks */
  const lacks = (requires: unknown): string[] => missingRequires(requires, caps());

  return {
    ITEMS,
    PARTS,
    LIVE,
    mount,
    sweep,
    retheme,
    registerRuntime,
    runtime,
    loadedRuntime: (id: string): RuntimeDef<Box> | null => RUNTIMES[id] ?? null,
    hasRuntime: enabled,
    enabled,
    registerGrader,
    registerEngine,
    engine,
    engines,
    caps,
    canRun,
    runnable,
    keepRunnable,
    lacks,
    strings: (a: ActivityItem | undefined) => stringsFor(a, page.shownIn()),
    theme: () => page.theme(),
  };
}
/* i18n-ignore-end */
