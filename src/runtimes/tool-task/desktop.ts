/* tool-task@1's desktop screen (desktop@1: docs/TOOL_TASKS.md §20, docs/adr/072 "The screens"), the owner's pick 4 B of the
   server runner's mockups (2026-12-24): "A floating pill over the picture; phone: view only". Inside the full-screen task, as
   the terminal task's (pick 3 C):
     · a slim rail of the steps' numbers with Check as its last stop, and the step folded into one line above the picture;
     · the program's picture (Selkies over WebRTC, or KasmVNC over a WebSocket: stream-policy.ts, by Settings › Advanced) with
       a small pill in its corner: a dot for the state and the delay in ms with signal bars (the stream's kind and frames a
       second in its tooltip); hovered or focused it opens on the kind, Full screen and ⋮ (Reconnect, Restart workspace…,
       Stream settings);
     · when Selkies could not connect and KasmVNC took over: the toast "Switched to a compatible stream" (ⓘ says why);
     · the overlays: opening, trying a compatible stream, connection lost (Reconnect now; reconnects by itself after a few
       seconds), no stream got through, the workspace closed;
     · on a phone (a touch screen without hover, narrower than 700 px) the stream shows at once, view only: no input reaches
       the program, a banner says so; a wider touch screen (a tablet) starts view only too, and ⋮ › Use anyway lets its
       keyboard and touches through (review R21: a narrow window on a computer is not a phone);
     · Check my work: the runner's read-only probe through our API (learn.check_tool_task, desktop@1, the workspace as scope);
     · Selkies' TURN credentials are short-lived (review R4): before they expire the screen asks code.stream_ice again and gives
       them to the live connection (an ICE restart); when the desktop does not take a restart, a fresh Selkies stream opens out
       of sight with them and is swapped in at its first picture, so the picture never stops.
   The workspace stays on the server when the screen closes. Every word comes through the host's t() (engine.act.tool.desk.*;
   the session's shared words are terminal@1's engine.act.tool.term.*). */
import type { NoemaError } from '../../kernel/errors.ts';
import { STREAM_LIM, signalBars, type StreamKind, type StreamMode } from '../../contracts/streams.ts';
import type { Assertion, SavedProblem } from '../../contracts/tool-task.ts';
import type { OpenedDesktop, StreamClient, StreamGateway, StreamIce, StreamSession, StreamStats } from '../../ports/stream.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { TOOL_NAMES, btn, chip, dayAndTime, info, spinner, tile, type T } from './kit.ts';
import { resultList, scoreWords, verdictWords } from './result.ts';
import { gradedChecks, type TaskModel, type TaskSession } from './session.ts';
import { ICE_RENEW_MIN_MS, connectStream, iceRenewInMs, type PolicyTimers, type Run, type Outcome } from './stream-policy.ts';

export interface DesktopTaskDeps {
  readonly t: T;
  readonly tt: (key: string | null) => string;
  readonly num: (n: number) => string;
  readonly now: () => number;
  readonly at: (ms: number) => string;
  readonly title: string;
  readonly task: TaskModel;
  readonly session: TaskSession;
  readonly gateway: StreamGateway | null;
  readonly client: ((kind: StreamKind) => Promise<StreamClient>) | null;
  /** the learner's setting (Settings › Advanced), read at each connection */
  readonly mode: () => StreamMode;
  readonly label: (key: string | null, a: Assertion | undefined) => string;
  readonly saveState: () => void;
  readonly out: (type: string, payload?: Readonly<Record<string, unknown>>) => void;
  readonly say: (words: string) => void;
  readonly shut: () => void;
  readonly warn: (code: string) => void;
  /** Stream settings (⋮, and the overlay when no stream got through): Settings › Advanced */
  readonly settings: (() => void) | null;
  readonly timers?: PolicyTimers;
}

/* i18n-ignore-start */ // the streams' own names
const KIND_NAME: Readonly<Record<StreamKind, string>> = { selkies: 'Selkies', kasmvnc: 'KasmVNC' };
/* i18n-ignore-end */
/** a touch screen (review R21: decided by the pointer, not by the width alone) */
export const TOUCH_QUERY = '(hover: none) and (pointer: coarse)';
/** a phone's width (a touch screen narrower than this is a phone) */
export const NARROW_QUERY = '(max-width: 699px)';
/** the picture lost: reconnect by itself after this */
const RECONNECT_MS = 3_000;
/** a save older than this, when the check read it, is shaded (Q2 A: the learner may have changes they have not saved) */
const SAVED_OLD_MS = 10 * 60_000;
/** the toast goes by itself after this */
const TOAST_MS = 15_000;
/** a renewal of the TURN credentials that failed is tried again after this (the old ones still have time: ICE_RENEW_LEAD_MS) */
const RENEW_RETRY_MS = 20_000;

type Phase =
  | { readonly k: 'starting' }
  | { readonly k: 'connecting'; readonly kind: StreamKind; readonly fallback: boolean }
  | { readonly k: 'on'; readonly kind: StreamKind }
  | { readonly k: 'lost' }
  | { readonly k: 'closed' }
  | { readonly k: 'failed'; readonly words: string; readonly settings: boolean };

const openWords = (e: NoemaError): string =>
  e.code === 'runner.unavailable' || e.code === 'dependency.unavailable'
    ? 'engine.act.tool.desk.noServer'
    : e.code === 'runner.busy'
      ? 'engine.act.tool.term.busy'
      : e.code === 'rate.limited'
        ? 'engine.act.tool.term.rateLimited'
        : e.code === 'auth.not_signed_in'
          ? 'engine.act.tool.term.signIn'
          : // the server's rule for desktops (review 2 S11): none here, or only for a published course's task
            e.code === 'input.constraint' && e.params['rule'] === 'workspace.desktops'
            ? e.params['reason'] === 'off'
              ? 'engine.act.tool.desk.off'
              : 'engine.act.tool.desk.publishedOnly'
            : // phase 5: the published task's starting files (workspace.blobs) could not be read beside its pack
              e.code === 'input.constraint' && e.params['rule'] === 'workspace.published' && e.params['reason'] === 'unreadable'
              ? 'engine.act.tool.desk.filesMissing'
              : 'engine.act.tool.desk.cannotOpen';

/** draws the desktop task into the full-screen dialog `fs` → what closes it */
export function mountDesktopTask(fs: HTMLElement, d: DesktopTaskDeps): { close(): void } {
  const { t, tt, task, session } = d;
  /** the program's name where the tool has one (Blender, Wireshark): the overlay says what opens */
  const program = Object.prototype.hasOwnProperty.call(TOOL_NAMES, task.tool) ? TOOL_NAMES[task.tool] : undefined;
  const doc = fs.ownerDocument;
  const win = doc.defaultView;
  const timers: PolicyTimers = d.timers ?? {
    setTimeout: (f, ms) => setTimeout(f, ms),
    clearTimeout: x => {
      clearTimeout(x as ReturnType<typeof setTimeout>);
    },
  };
  const n = task.steps.length;
  let step = Math.min(session.state().step, n - 1);
  let checkView = false;
  let shown = false;
  let phase: Phase = { k: 'starting' };
  let opened: OpenedDesktop | null = null;
  let stream: StreamSession | null = null;
  let run: Run<Outcome> | null = null;
  /** auto fell back to KasmVNC here: a reconnect goes straight to it */
  let sticky: StreamKind | null = null;
  let stats: StreamStats = { delayMs: null, fps: null };
  let toast = false;
  let toastTimer: unknown = null;
  let lostTimer: unknown = null;
  let checking = false;
  let error = '';
  let gone = false;
  const isGone = (): boolean => gone;
  const query = (q: string): MediaQueryList | null => (win?.matchMedia ? win.matchMedia(q) : null);
  /** a touch screen: no hover and a coarse pointer (a phone or a tablet; not a computer, however narrow its window) */
  const touchQ = query(TOUCH_QUERY);
  const narrowQ = query(NARROW_QUERY);
  const touch = (): boolean => !!touchQ?.matches;
  /** a phone: a narrow touch screen, always view only (the owner's pick 4 B) */
  const phone = (): boolean => touch() && !!narrowQ?.matches;
  /** a tablet's Use anyway (⋮): its keyboard and touches reach the program */
  let anyway = false;
  const viewOnly = (): boolean => phone() || (touch() && !anyway);

  /* ---------- the parts drawn once ---------- */
  const closeBtn = btn(t('engine.act.tool.backToLesson'), {
    cls: 'ghost',
    ico: 'close',
    iconOnly: true,
    on: () => {
      d.shut();
    },
  });
  closeBtn.dataset.k = 'close';
  const top = h('div', { class: 'tt-fs-top' }, tile(task.tool), h('h2', { class: 't', id: `tt-t-${task.id}` }, d.title), closeBtn);
  const rail = h('nav', { class: 'tt-rail slim', 'aria-label': t('engine.act.tool.railLabel') });
  const stepbar = h('div', { class: 'tt-stepbar' });
  const more = h('div', { class: 'tt-stepmore', id: `tt-sm-${task.id}` });
  const voBanner = h('div', { class: 'tt-idlebar tt-vobar', role: 'note', hidden: true });
  /** the picture's box (a renewal swaps in a new one: see renew) */
  let box = h('div', { class: 'tt-streambox' });
  const overlay = h('div', { class: 'tt-termover', hidden: true });
  const toastEl = h('div', { class: 'tt-sttoast', role: 'status', hidden: true });
  const pill = h('div', { class: 'tt-pill', role: 'group', tabindex: '0', 'data-k': 'pill', hidden: true });
  const voChip = h('span', { class: 'tt-vochip', hidden: true });
  const exitFull = btn(t('engine.act.tool.desk.exitFull'), { cls: 'sm tt-exitfull', ico: 'shrink' });
  exitFull.dataset.k = 'exit-full';
  exitFull.hidden = true;
  const wrap = h('div', { class: 'tt-stwrap' }, box, exitFull, overlay, toastEl, pill, voChip);
  const area = h('div', { class: 'tt-termarea' }, stepbar, more, voBanner, wrap);
  const checkArea = h('div', { class: 'tt-checkarea', hidden: true });
  const main = h('div', { class: 'tt-main tt-termmain', tabindex: '-1' }, area, checkArea);
  const foot = h('div', { class: 'tt-foot' });
  fs.classList.add('tt-term', 'tt-desk');
  const live = fs.querySelector(':scope > .tt-announce');
  fs.prepend(top, rail, main, foot);
  if (live) fs.append(live);

  /* ---------- full screen (the picture alone; Esc or Exit full screen leaves) ---------- */
  let full = false;
  const setFull = (on: boolean): void => {
    full = on;
    if (on) {
      // full screen is missing in some browsers (iPhone Safari): the class alone fills the window then
      if (typeof (wrap as Partial<HTMLElement>).requestFullscreen === 'function') wrap.requestFullscreen().catch(() => undefined);
    } else if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
    wrap.classList.toggle('full', on);
    exitFull.hidden = !on;
    drawPill();
    stream?.focus();
  };
  exitFull.addEventListener('click', () => {
    setFull(false);
  });
  const onFsChange = (): void => {
    if (full && !doc.fullscreenElement && wrap.classList.contains('full')) setFull(false);
  };
  doc.addEventListener('fullscreenchange', onFsChange);

  /* ---------- the pill, the toast, view only and the overlays ---------- */
  const stateWords = (): { words: string; cls: string } => {
    const p = phase;
    if (p.k === 'on') {
      const bars = signalBars(stats.delayMs, stats.fps);
      return bars === 1
        ? { words: t('engine.act.tool.desk.slow'), cls: 'warn' }
        : { words: t('engine.act.tool.desk.connected'), cls: 'ok' };
    }
    if (p.k === 'connecting') return { words: t(p.fallback ? 'engine.act.tool.desk.trying' : 'engine.act.tool.desk.connecting'), cls: '' };
    if (p.k === 'starting') return { words: t('engine.act.tool.desk.connecting'), cls: '' };
    return { words: t('engine.act.tool.desk.lost'), cls: 'bad' };
  };
  let menuOpen = false;
  function drawPill(): void {
    const p = phase;
    pill.hidden = !(p.k === 'on' || p.k === 'connecting');
    if (pill.hidden) {
      pill.replaceChildren();
      return;
    }
    const sw = stateWords();
    const bars = p.k === 'on' ? signalBars(stats.delayMs, stats.fps) : 0;
    const kind = p.k === 'on' || p.k === 'connecting' ? p.kind : 'selkies';
    const tip =
      p.k === 'on'
        ? [
            t(kind === 'selkies' ? 'engine.act.tool.desk.kindSelkies' : 'engine.act.tool.desk.kindKasm', { name: KIND_NAME[kind] }),
            stats.delayMs !== null ? t('engine.act.tool.desk.delay', { ms: d.num(stats.delayMs) }) : t('engine.act.tool.desk.noDelay'),
            stats.fps !== null ? t('engine.act.tool.desk.fps', { n: d.num(stats.fps) }) : '',
            bars === 1 ? t('engine.act.tool.desk.slowTip') : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : sw.words;
    pill.setAttribute('aria-label', `${t('engine.act.tool.desk.pill')}: ${tip}`);
    const sig = h('span', { class: 'tt-bars', 'aria-hidden': 'true', 'data-bars': String(bars) }, h('i', {}), h('i', {}), h('i', {}));
    const fullB = btn(t(full ? 'engine.act.tool.desk.exitFull' : 'engine.act.tool.desk.full'), {
      cls: 'ghost sm',
      ico: full ? 'shrink' : 'expand',
      iconOnly: true,
      on: () => {
        setFull(!full);
      },
    });
    fullB.dataset.k = 'full';
    const menuB = btn(t('engine.act.tool.more'), { cls: 'ghost sm', ico: 'dots', iconOnly: true });
    menuB.dataset.k = 'menu';
    menuB.setAttribute('aria-haspopup', 'menu');
    menuB.setAttribute('aria-expanded', String(menuOpen));
    menuB.addEventListener('click', () => {
      menuOpen = !menuOpen;
      drawPill();
      if (menuOpen) pill.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    });
    const item = (k: string, ico: string, words: string, on: () => void, disabled = false): HTMLButtonElement => {
      const b = h('button', { type: 'button', role: 'menuitem', class: 'tt-mi', 'data-k': k }, icon(doc, ico), words);
      b.disabled = disabled;
      b.addEventListener('click', () => {
        menuOpen = false;
        drawPill();
        on();
      });
      return b;
    };
    const list = h(
      'div',
      { class: 'tt-menu', role: 'menu', hidden: !menuOpen },
      item('mi-reconnect', 'refresh', t('engine.act.tool.term.reconnect'), () => void reconnect(), !opened),
      item(
        'mi-restart',
        'refresh',
        t('engine.act.tool.term.restart'),
        () => {
          askRestart();
        },
        !opened,
      ),
      // a tablet: Use anyway lets its keyboard and touches through, and back (a phone stays view only)
      touch() && !phone()
        ? item('mi-input', 'eye', t(anyway ? 'engine.act.tool.desk.backToViewOnly' : 'engine.act.tool.desk.useAnyway'), () => {
            anyway = !anyway;
            drawViewOnly();
            drawPill();
            stream?.focus();
          })
        : '',
      d.settings
        ? item('mi-settings', 'gear', t('engine.act.tool.desk.streamSettings'), () => {
            d.settings?.();
          })
        : '',
    );
    list.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        menuOpen = false;
        drawPill();
        pill.querySelector<HTMLElement>('[data-k=menu]')?.focus();
      }
    });
    pill.classList.toggle('open', menuOpen);
    pill.replaceChildren(
      h('span', { class: 'tt-pdot ' + sw.cls, 'aria-hidden': 'true' }, p.k === 'connecting' ? spinner() : ''),
      h(
        'span',
        { class: 'tt-pms', 'data-tip': tip },
        p.k === 'on' && stats.delayMs !== null ? t('engine.act.tool.desk.ms', { ms: d.num(stats.delayMs) }) : p.k === 'on' ? sw.words : '…',
      ),
      p.k === 'on' ? sig : '',
      h(
        'span',
        { class: 'tt-pmore' },
        h('span', { class: 'tt-pkind' }, p.k === 'on' ? KIND_NAME[kind] : ''),
        fullB,
        h('span', { class: 'tt-menuwrap' }, menuB, list),
      ),
    );
  }
  pill.addEventListener('focusout', e => {
    if (menuOpen && !(e.relatedTarget instanceof Node && pill.contains(e.relatedTarget))) {
      menuOpen = false;
      drawPill();
    }
  });
  const drawToast = (): void => {
    toastEl.hidden = !(toast && phase.k === 'on');
    if (toastEl.hidden) {
      toastEl.replaceChildren();
      return;
    }
    const x = btn(t('engine.act.tool.desk.dismiss'), {
      cls: 'ghost sm',
      ico: 'close',
      iconOnly: true,
      on: () => {
        toast = false;
        drawToast();
        stream?.focus();
      },
    });
    x.dataset.k = 'toast-close';
    toastEl.replaceChildren(
      icon(doc, 'refresh'),
      h('span', { class: 'tx' }, t('engine.act.tool.desk.switched')),
      info(t('engine.act.tool.desk.switchedTip')),
      x,
    );
  };
  const drawViewOnly = (): void => {
    const vo = viewOnly();
    voBanner.hidden = !vo;
    voChip.hidden = !(vo && phase.k === 'on');
    if (vo)
      voBanner.replaceChildren(
        icon(doc, 'eye'),
        h('span', { class: 'grow' }, t(phone() ? 'engine.act.tool.desk.phoneBanner' : 'engine.act.tool.desk.touchBanner')),
      );
    voChip.replaceChildren(icon(doc, 'eye'), h('span', {}, t('engine.act.tool.desk.viewOnly')));
    voChip.dataset.tip = t(phone() ? 'engine.act.tool.desk.viewOnlyTip' : 'engine.act.tool.desk.viewOnlyTouchTip');
    voChip.tabIndex = vo ? 0 : -1;
    stream?.setViewOnly(vo);
  };
  const drawOverlay = (): void => {
    const p = phase;
    if (p.k === 'on') {
      overlay.hidden = true;
      overlay.replaceChildren();
      return;
    }
    overlay.hidden = false;
    const ob = h('div', { class: 'tt-overbox', role: p.k === 'starting' || p.k === 'connecting' ? 'status' : 'alert' });
    if (p.k === 'starting' || p.k === 'connecting') {
      ob.append(
        h(
          'p',
          { class: 'hd' },
          spinner(),
          p.k === 'connecting' && p.fallback
            ? t('engine.act.tool.desk.tryingText')
            : // a program with a name (blender@1, wireshark@1) is named; desktop@1's is any program
              program
              ? t('engine.act.tool.desk.openingProgram', { program })
              : t('engine.act.tool.desk.opening'),
        ),
      );
    } else if (p.k === 'lost') {
      const r = btn(t('engine.act.tool.desk.reconnectNow'), { cls: 'pri', ico: 'refresh' });
      r.dataset.k = 'reconnect';
      r.addEventListener('click', () => void reconnect());
      ob.append(
        h('p', { class: 'hd' }, icon(doc, 'wifioff'), t('engine.act.tool.desk.lost')),
        h('p', {}, t('engine.act.tool.desk.lostText')),
        h('div', { class: 'tt-acts' }, r),
      );
    } else if (p.k === 'closed') {
      const r = btn(t('engine.act.tool.term.newWorkspace'), { cls: 'pri', ico: 'refresh' });
      r.dataset.k = 'new';
      r.addEventListener('click', () => void start(null));
      ob.append(
        h('p', { class: 'hd' }, icon(doc, 'info'), t('engine.act.tool.term.closedTitle')),
        h('p', {}, t('engine.act.tool.term.closedOther')),
        h('div', { class: 'tt-acts' }, r),
      );
    } else {
      const r = btn(t('engine.act.tool.term.tryAgain'), { cls: 'pri', ico: 'refresh' });
      r.dataset.k = 'retry';
      r.addEventListener('click', () => void (opened ? reconnect() : start(null)));
      const s = btn(t('engine.act.tool.desk.streamSettings'), { cls: 'ghost', ico: 'gear' });
      s.dataset.k = 'settings';
      s.addEventListener('click', () => {
        d.settings?.();
      });
      ob.append(h('p', { class: 'hd' }, icon(doc, 'alert'), p.words), h('div', { class: 'tt-acts' }, r, p.settings && d.settings ? s : ''));
    }
    overlay.replaceChildren(ob);
  };
  const setPhase = (p: Phase, announce = true): void => {
    const was = phase.k;
    phase = p;
    if (p.k !== 'on') menuOpen = false;
    drawPill();
    drawToast();
    drawOverlay();
    drawViewOnly();
    if (!announce || was === p.k) return;
    if (p.k === 'on') d.say(t('engine.act.tool.desk.connected'));
    else if (p.k === 'lost') d.say(t('engine.act.tool.desk.lost'));
    else if (p.k === 'closed') d.say(t('engine.act.tool.term.closedTitle'));
    else if (p.k === 'failed') d.say(p.words);
    else if (p.k === 'connecting' && p.fallback) d.say(t('engine.act.tool.desk.trying'));
  };
  touchQ?.addEventListener('change', drawViewOnly);
  narrowQ?.addEventListener('change', drawViewOnly);

  /* ---------- the delay and frames a second, while connected ---------- */
  const statsTick = setInterval(() => {
    if (phase.k !== 'on' || !stream) return;
    const s = stream;
    void s.stats().then(
      v => {
        if (s !== stream || gone) return;
        stats = v;
        drawPill();
      },
      () => undefined,
    );
  }, STREAM_LIM.statsMs);

  /* ---------- the workspace and its stream ---------- */
  /** the connection's generation: an older one's events and answer are dropped */
  let gen = 0;
  const dropStream = (): void => {
    gen++;
    run?.cancel();
    run = null;
    stopRenew();
    stream?.close();
    stream = null;
    stats = { delayMs: null, fps: null };
    if (lostTimer !== null) timers.clearTimeout(lostTimer);
    lostTimer = null;
  };
  const failWords = (o: Extract<Outcome, { ok: false }>, mode: StreamMode): Phase => {
    if (o.why === 'ticket' && o.code === 'workspace.closed') return { k: 'closed' };
    if (o.why === 'client') return { k: 'failed', words: t('engine.act.tool.desk.noClient'), settings: false };
    if (mode !== 'auto' || o.why === 'none')
      return {
        k: 'failed',
        words: t('engine.act.tool.desk.forcedFailed', { name: KIND_NAME[mode === 'kasmvnc' ? 'kasmvnc' : 'selkies'] }),
        settings: true,
      };
    return { k: 'failed', words: t('engine.act.tool.desk.noStream'), settings: true };
  };
  async function connect(): Promise<void> {
    if (gone || !opened || !d.gateway || !d.client) return;
    dropStream();
    const mine = gen;
    const set = d.mode();
    const mode: StreamMode = set === 'auto' && sticky ? sticky : set;
    // the ICE servers come after this (counted from here, a renewal is a little early, never late)
    const began = d.now();
    const r = connectStream({
      gateway: d.gateway,
      client: d.client,
      timers,
      now: d.now,
      box,
      viewOnly: viewOnly(),
      label: t('engine.act.tool.desk.label', { title: d.title }),
      mode,
      workspaceId: opened.workspaceId,
      offered: opened.streams,
      on: e => {
        if (mine === gen && e.k === 'trying') setPhase({ k: 'connecting', kind: e.kind, fallback: e.fallback }, true);
      },
    });
    run = r;
    const o = await r.done;
    if (mine !== gen || isGone()) {
      if (o.ok) o.session.close();
      return;
    }
    run = null;
    if (!o.ok) {
      if (o.why === 'cancelled') return;
      if (o.code) d.warn(o.code);
      setPhase(failWords(o, mode));
      return;
    }
    stream = o.session;
    if (o.fellBack && set === 'auto') {
      sticky = o.kind;
      toast = true;
      if (toastTimer !== null) timers.clearTimeout(toastTimer);
      toastTimer = timers.setTimeout(() => {
        toast = false;
        drawToast();
      }, TOAST_MS);
    }
    const s = o.session;
    watch(s);
    renewLater(s, o.ice, { got: began });
    setPhase({ k: 'on', kind: o.kind });
    if (o.fellBack) d.say(t('engine.act.tool.desk.switched'));
    void s.stats().then(
      v => {
        if (s === stream) {
          stats = v;
          drawPill();
        }
      },
      () => undefined,
    );
    s.focus();
  }
  /** the stream on the screen: its end shows Connection lost */
  function watch(s: StreamSession): void {
    s.onEnd(why => {
      if (s !== stream || gone) return;
      stream = null;
      stopRenew();
      setPhase({ k: 'lost' });
      // the picture went: try again by itself once, after a moment (the overlay offers Reconnect now meanwhile)
      if (why !== 'failed') lostTimer = timers.setTimeout(() => void reconnect(), RECONNECT_MS);
    });
  }

  /* ---------- fresh TURN credentials before they expire (review R4) ---------- */
  let renewTimer: unknown = null;
  let renewRun: Run<Outcome> | null = null;
  /** the desktop took an ICE restart in place; once it did not, renewals open a fresh stream */
  let inPlace = true;
  function stopRenew(): void {
    if (renewTimer !== null) timers.clearTimeout(renewTimer);
    renewTimer = null;
    renewRun?.cancel();
    renewRun = null;
    for (const b of wrap.querySelectorAll('.tt-renew')) b.remove();
  }
  /** renews s's credentials before they expire; got: when they came (the time since counts against them) */
  function renewLater(s: StreamSession, ice: StreamIce | undefined, o: { readonly ms?: number; readonly got?: number } = {}): void {
    if (renewTimer !== null) timers.clearTimeout(renewTimer);
    renewTimer = null;
    if (s.kind !== 'selkies' || !ice || ice.expiresAt === undefined || !ice.iceServers.length) return;
    const got = o.got ?? d.now();
    const ms = o.ms ?? Math.max(ICE_RENEW_MIN_MS, iceRenewInMs(ice.expiresAt, got) - (d.now() - got));
    renewTimer = timers.setTimeout(() => void renew(s, ice), ms);
  }
  async function renew(s: StreamSession, was: StreamIce): Promise<void> {
    renewTimer = null;
    const g = d.gateway,
      c = d.client,
      w = opened;
    if (s !== stream || gone || !g || !c || !w) return;
    const mine = gen;
    const still = (): boolean => mine === gen && s === stream && !gone;
    const r = await g.ice(w.workspaceId);
    const got = d.now();
    if (!still()) return;
    if (!r.ok) {
      renewLater(s, was, { ms: RENEW_RETRY_MS });
      return;
    }
    // the server gave the same credentials again (they already last until the desktop closes): nothing to restart, and
    // nothing more to ask for (review 2 S7)
    if (r.value.expiresAt !== undefined && r.value.expiresAt === was.expiresAt) return;
    if (inPlace && s.updateIce) {
      const yes = await s.updateIce(r.value);
      if (!still()) return;
      if (yes) {
        renewLater(s, r.value, { got });
        return;
      }
      inPlace = false;
    }
    // a fresh Selkies stream with the fresh credentials, drawn out of sight over the picture; swapped in at its first frame
    const nb = h('div', { class: 'tt-streambox tt-renew', inert: '' });
    box.after(nb);
    const rr = connectStream({
      gateway: g,
      client: c,
      timers,
      now: d.now,
      box: nb,
      viewOnly: viewOnly(),
      label: t('engine.act.tool.desk.label', { title: d.title }),
      mode: 'selkies',
      workspaceId: w.workspaceId,
      offered: ['selkies'],
      ice: r.value,
    });
    renewRun = rr;
    const o = await rr.done;
    if (renewRun === rr) renewRun = null;
    if (!still()) {
      if (o.ok) o.session.close();
      nb.remove();
      return;
    }
    if (!o.ok) {
      // the picture still runs on the old credentials for a while: try again
      nb.remove();
      renewLater(s, was, { ms: RENEW_RETRY_MS });
      return;
    }
    const focused = box.contains(doc.activeElement);
    stream = o.session;
    watch(o.session);
    s.close();
    box.remove();
    nb.classList.remove('tt-renew');
    nb.removeAttribute('inert');
    box = nb;
    o.session.setViewOnly(viewOnly());
    if (focused) o.session.focus();
    renewLater(o.session, o.ice, { got });
  }

  /** opens (or gets back) the task's workspace; with an id, that one only */
  async function start(workspaceId: string | null): Promise<void> {
    if (gone) return;
    dropStream();
    if (!d.gateway || !d.client) {
      setPhase({ k: 'failed', words: t('engine.act.tool.desk.noServer'), settings: false });
      return;
    }
    setPhase({ k: 'starting' }, false);
    const w = task.workspace ?? { image: 'desktop', files: {}, cwd: null };
    const r = await d.gateway.open({
      activityId: task.id,
      image: w.image,
      files: w.files,
      ...(w.cwd ? { cwd: w.cwd } : {}),
      ...(workspaceId ? { workspaceId } : {}),
    });
    if (isGone()) return;
    if (!r.ok) {
      d.warn(r.error.code);
      if (r.error.code === 'workspace.closed') {
        opened = null;
        setPhase({ k: 'closed' });
      } else setPhase({ k: 'failed', words: t(openWords(r.error)), settings: false });
      return;
    }
    opened = r.value;
    await connect();
  }
  const reconnect = (): Promise<void> => start(opened?.workspaceId ?? null);

  const askRestart = (): void => {
    fs.querySelector('.tt-restartq')?.remove();
    const cancel = btn(t('engine.act.tool.term.cancel'), { cls: 'sm ghost' });
    const go = btn(t('engine.act.tool.term.restartGo'), { cls: 'sm danger', ico: 'refresh' });
    cancel.dataset.k = 'restart-cancel';
    go.dataset.k = 'restart-go';
    const ask = h(
      'div',
      {
        class: 'tt-confirm tt-restartq',
        role: 'alertdialog',
        'aria-labelledby': `tt-rq-${task.id}`,
        'aria-describedby': `tt-rd-${task.id}`,
      },
      h('div', { class: 'hd', id: `tt-rq-${task.id}` }, icon(doc, 'alert'), t('engine.act.tool.term.restartQ')),
      h('p', { id: `tt-rd-${task.id}` }, t('engine.act.tool.term.restartText')),
      h('div', { class: 'tt-acts' }, h('span', { class: 'grow' }), cancel, go),
    );
    const done = (): void => {
      ask.remove();
      stream?.focus();
    };
    cancel.addEventListener('click', done);
    ask.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        done();
      }
    });
    go.addEventListener('click', () => {
      ask.remove();
      const id = opened?.workspaceId;
      dropStream();
      opened = null;
      sticky = null;
      setPhase({ k: 'starting' }, false);
      void (async () => {
        if (id && d.gateway) {
          const r = await d.gateway.close(id);
          if (!r.ok) d.warn(r.error.code);
        }
        await start(null);
      })();
    });
    main.prepend(ask);
    cancel.focus();
  };

  /* ---------- the rail, the folded step, the check ---------- */
  const drawRail = (): void => {
    const st = session.state();
    const allOk = !!st.last && st.last.passed;
    rail.replaceChildren();
    task.steps.forEach((s, i) => {
      const done = st.closed.includes(s.id);
      const on = !checkView && step === i;
      const b = h(
        'button',
        { type: 'button', class: (on ? 'on ' : '') + (done ? 'done' : ''), 'data-k': `rail-${String(i)}` },
        h('span', { class: 'rn' }, done ? icon(doc, 'check') : String(i + 1)),
      );
      b.setAttribute(
        'aria-label',
        [t('engine.act.tool.stepOf', { i: i + 1, n }), done ? t('engine.act.tool.stepDone') : '', tt(s.text)].filter(Boolean).join('. '),
      );
      b.dataset.tip = tt(s.text);
      if (on) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', () => {
        step = i;
        show(false);
      });
      rail.append(b);
    });
    const c = h(
      'button',
      { type: 'button', class: (checkView ? 'on ' : '') + (allOk ? 'done' : ''), 'data-k': 'rail-check' },
      h('span', { class: 'rn' }, icon(doc, allOk ? 'check' : 'flag')),
    );
    c.setAttribute('aria-label', t('engine.act.tool.checkStop'));
    c.dataset.tip = t('engine.act.tool.checkStop');
    if (checkView) c.setAttribute('aria-current', 'step');
    c.addEventListener('click', () => {
      show(true);
    });
    rail.append(c);
  };
  const drawStep = (): void => {
    const st = session.state();
    const s = task.steps[step];
    if (!s) return;
    const toggle = btn(t(shown ? 'engine.act.tool.term.hide' : 'engine.act.tool.term.show'), { cls: 'ghost sm' });
    toggle.dataset.k = 'fold';
    toggle.setAttribute('aria-expanded', String(shown));
    toggle.setAttribute('aria-controls', `tt-sm-${task.id}`);
    toggle.addEventListener('click', () => {
      shown = !shown;
      drawStep();
      fs.querySelector<HTMLElement>('[data-k=fold]')?.focus();
    });
    stepbar.replaceChildren(
      chip(t('engine.act.tool.stepOf', { i: step + 1, n }), st.closed.includes(s.id) ? { ico: 'check', cls: 'ok' } : {}),
      h('h3', { class: 'tt-steptext', tabindex: '-1', title: tt(s.text) }, tt(s.text)),
      toggle,
    );
    more.hidden = !shown;
    if (!shown) {
      more.replaceChildren();
      return;
    }
    const hintsLeft = s.hints.length - session.hintsOf(step).length;
    const hintTip = t('engine.act.tool.hintTip', { n: hintsLeft });
    const hint = btn(t('engine.act.tool.hint'), { cls: 'ghost sm', ico: 'bulb', tip: hintTip });
    hint.setAttribute('aria-label', `${t('engine.act.tool.hint')}. ${hintTip}`);
    hint.dataset.k = 'hint';
    hint.disabled = hintsLeft <= 0;
    hint.addEventListener('click', () => {
      const k = session.hint(step);
      if (!k) return;
      d.saveState();
      drawStep();
      d.say(tt(k));
      fs.querySelector<HTMLElement>('[data-k=hint]')?.focus();
    });
    const back = btn(t('engine.act.tool.back'), { cls: 'ghost sm', ico: 'back' });
    back.dataset.k = 'back';
    back.disabled = step === 0;
    back.addEventListener('click', () => {
      step = Math.max(0, step - 1);
      show(false);
    });
    const next = btn(t(step + 1 < n ? 'engine.act.tool.next' : 'engine.act.tool.toCheck'), { cls: 'sm' });
    next.dataset.k = 'next';
    next.append(icon(doc, 'next'));
    next.addEventListener('click', () => {
      if (step + 1 < n) {
        step++;
        show(false);
      } else show(true);
    });
    more.replaceChildren(
      h('p', { class: 'tt-stepfull' }, tt(s.text)),
      step === 0 ? h('p', { class: 'tt-goalnote' }, t('engine.act.tool.goal', { goal: tt(task.goal) })) : '',
      ...session.hintsOf(step).map(k => h('div', { class: 'tt-hint' }, icon(doc, 'bulb'), h('span', {}, tt(k)))),
      h('div', { class: 'tt-acts' }, hint, h('span', { class: 'grow' }), back, next),
    );
  };
  const drawCheck = (): void => {
    const st = session.state();
    const go = btn(t(st.last ? 'engine.act.tool.checkAgain' : 'engine.act.tool.term.check'), {
      cls: 'pri',
      ico: st.last ? 'refresh' : 'check',
    });
    go.dataset.k = 'check';
    if (checking) {
      go.setAttribute('aria-disabled', 'true');
      go.replaceChildren(spinner(), t('engine.act.tool.checking'));
    }
    go.addEventListener('click', () => void check());
    const toPic = btn(t('engine.act.tool.desk.toProgram'), { cls: 'ghost', ico: 'monitor' });
    toPic.dataset.k = 'to-program';
    toPic.addEventListener('click', () => {
      show(false);
    });
    const res = h('div', { class: 'tt-live' + (checking || error ? ' stale' : '') });
    // Q2 A of phase 5: which saved file the check read (the learner's work among the targets: review 2 Q1), and when it
    // was saved; a file that is not saved yet, or cannot be read, says so instead, and so do the task's other targets that
    // could not be read (review P13). An old save is told by its icon and its words, not by the colour alone (review 2 Q7)
    const saved = st.last?.saved;
    if (saved) {
      const savedMs = saved.at ? Date.parse(saved.at) : NaN;
      const problemLine = (file: string, p: SavedProblem): string =>
        t(
          p === 'missing'
            ? 'engine.act.tool.desk.notSaved'
            : p === 'too-big'
              ? 'engine.act.tool.desk.fileTooBig'
              : p === 'not-read'
                ? 'engine.act.tool.desk.notRead'
                : 'engine.act.tool.desk.fileUnreadable',
          { file },
        );
      const when = Number.isFinite(savedMs) ? dayAndTime(savedMs, d.now()) : null;
      const line = saved.problem
        ? problemLine(saved.file, saved.problem)
        : when
          ? when.today
            ? t('engine.act.tool.desk.savedAt', { file: saved.file, time: when.time })
            : t('engine.act.tool.desk.savedAtOn', { file: saved.file, date: when.date, time: when.time })
          : '';
      const lines: { text: string; problem: boolean; old: boolean }[] = [];
      if (line) lines.push({ text: line, problem: !!saved.problem, old: !saved.problem && st.last.at - savedMs > SAVED_OLD_MS });
      for (const o of saved.others ?? []) lines.push({ text: problemLine(o.file, o.problem), problem: true, old: false });
      for (const [i, l] of lines.entries())
        res.append(
          h(
            'p',
            { class: 'tt-saved' + (l.problem || l.old ? ' old' : ''), 'data-k': i ? 'saved-other' : 'saved' },
            icon(doc, l.problem || l.old ? 'alert' : 'clock'),
            h('span', {}, l.text, l.old ? ' ' + t('engine.act.tool.desk.savedOld') : ''),
            i ? '' : info(t('engine.act.tool.desk.savedTip')),
          ),
        );
    }
    if (st.last)
      res.append(
        resultList(t, d.num, st.last, gradedChecks(task, 'workspace'), d.label, {
          at: d.at(st.last.at),
          where: t('engine.act.tool.term.where'),
          hintsUsed: Object.values(st.hints).reduce((a, b) => a + b, 0),
          attempts: st.attempts,
          wantShown: id => task.steps.some(s => s.checks.includes(id) && (st.hints[s.id] ?? 0) > 0),
          ...(checking || error ? {} : { headingId: `tt-v-${task.id}` }),
        }),
      );
    checkArea.replaceChildren(
      h('h3', { tabindex: '-1' }, t('engine.act.tool.checkTitle')),
      h('p', { class: 'tt-ctx' }, t('engine.act.tool.desk.checkIntro')),
      h('div', { class: 'tt-acts' }, go, toPic),
      error ? h('div', { class: 'tt-err', role: 'alert' }, h('p', {}, error)) : '',
      res,
    );
  };
  async function check(): Promise<void> {
    if (checking) return;
    const id = opened?.workspaceId;
    if (!id || phase.k === 'closed') {
      error = t(phase.k === 'closed' ? 'engine.act.tool.term.checkClosed' : 'engine.act.tool.term.checkNoWorkspace');
      drawCheck();
      d.say(error);
      return;
    }
    checking = true;
    error = '';
    drawCheck();
    d.say(t('engine.act.tool.checking'));
    const r = await session.check({ scope: id });
    checking = false;
    if (gone) return;
    if (!r.ok) {
      d.warn(r.error.code);
      error = t(
        r.error.code === 'workspace.closed'
          ? 'engine.act.tool.term.checkClosed'
          : r.error.code === 'rate.limited'
            ? 'engine.act.tool.term.rateLimited'
            : r.error.code === 'runner.unavailable' || r.error.code === 'dependency.unavailable'
              ? 'engine.act.tool.desk.noServer'
              : // phase 5: an image's probe that did not finish in time, or whose reading of the saved file is refused
                // (review P13: an output cut at its cap is a file too large to check; no line, two or a wrong shape is the
                // probe's own failure, which saving again does not mend)
                // (review 2 P13: the probes running out of their time in the sandbox, reason probe, is the learner's work
                // taking long to read; any other timeout is the server's)
                r.error.code === 'dependency.timeout'
                ? r.error.params['reason'] === 'probe'
                  ? 'engine.act.tool.desk.probeSlow'
                  : 'engine.act.tool.desk.serverSlow'
                : r.error.code === 'workspace.probe'
                  ? r.error.params['reason'] === 'truncated'
                    ? 'engine.act.tool.desk.probeTooBig'
                    : 'engine.act.tool.desk.probeFailed'
                  : 'engine.act.tool.cannotCheck',
      );
      if (r.error.code === 'workspace.closed') {
        dropStream();
        setPhase({ k: 'closed' }, false);
      }
      drawCheck();
      d.say(error);
      return;
    }
    d.out('event', { name: 'tool.check', data: { passed: r.value.passed } });
    d.out('result', { score: r.value.score, passed: r.value.passed, detail: r.value.detail });
    d.saveState();
    drawRail();
    drawCheck();
    const head = fs.querySelector<HTMLElement>(`#tt-v-${task.id}`);
    if (head && checkView) {
      head.focus();
      d.say(scoreWords(t, d.num, r.value));
    } else d.say(verdictWords(t, d.num, r.value));
  }
  const drawFoot = (): void => {
    const toCheck = btn(t('engine.act.tool.term.check'), { cls: checkView ? 'ghost' : 'pri', ico: 'check' });
    toCheck.dataset.k = 'foot-check';
    toCheck.addEventListener('click', () => {
      if (checkView) void check();
      else show(true);
    });
    foot.replaceChildren(h('span', { class: 'tt-ctx grow' }, t('engine.act.tool.desk.foot')), toCheck);
  };
  function show(toCheck: boolean): void {
    checkView = toCheck;
    area.hidden = toCheck;
    checkArea.hidden = !toCheck;
    drawRail();
    drawStep();
    drawFoot();
    if (toCheck) {
      drawCheck();
      checkArea.querySelector<HTMLElement>('h3')?.focus();
    } else if (phase.k === 'on') stream?.focus();
    else stepbar.querySelector<HTMLElement>('h3')?.focus();
  }

  show(false);
  setPhase({ k: 'starting' }, false);
  void start(null);
  return {
    close: () => {
      gone = true;
      clearInterval(statsTick);
      if (toastTimer !== null) timers.clearTimeout(toastTimer);
      touchQ?.removeEventListener('change', drawViewOnly);
      narrowQ?.removeEventListener('change', drawViewOnly);
      doc.removeEventListener('fullscreenchange', onFsChange);
      if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
      dropStream();
    },
  };
}
