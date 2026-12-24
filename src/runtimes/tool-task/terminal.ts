/* tool-task@1's terminal screen (terminal@1: docs/TOOL_TASKS.md §19, docs/adr/072 "Phase 4b"), the owner's pick 3 C of the
   server runner's mockups (2026-12-24): "Terminal first, the step folded". Inside the full-screen task:
     · a slim rail of the steps' numbers (down the left; across the top on a phone) with Check as its last stop;
     · the step folded into one line above the terminal ("Step 2/3 · …" with Show/Hide): shown, its whole text, the hints and
       the step's command with Paste (put at the prompt, never run by itself);
     · the terminal (xterm.js, build/terminal.js, loaded the first time) scrolls in its own box: the page never scrolls
       sideways, down to 320 px;
     · the session's state as a chip: "Starting workspace…", "Connected", "Closes in 2 min" (with Stay), "Disconnected"
       (Reconnect: the workspace and its files wait 15 min), "Closed" (after 15 min without typing or 2 h: Start a new
       workspace); ⋮ › Restart workspace… asks first (its files are deleted; ticked steps and score stay);
     · Check my work: the runner's read-only probe through our API (learn.check_tool_task, terminal@1, the workspace as scope),
       the same result list as every tool task.
   The workspace stays on the server when the screen closes (Back to the lesson): coming back within 15 min finds it as it
   was. Every word comes through the host's t() (engine.act.tool.term.*). */
import type { NoemaError } from '../../kernel/errors.ts';
import { WORKSPACE_LIM, type TerminalServerMessage, type WorkspaceEnd } from '../../contracts/workspaces.ts';
import type { Assertion } from '../../contracts/tool-task.ts';
import type { OpenedWorkspace, TerminalGateway, TerminalSocket } from '../../ports/terminal.ts';
import type { TerminalScreen, TerminalView } from '../types.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { btn, chip, spinner, tile, type T } from './kit.ts';
import { resultList, scoreWords, verdictWords } from './result.ts';
import { gradedChecks, type TaskModel, type TaskSession } from './session.ts';

export interface TerminalTaskDeps {
  readonly t: T;
  /** the activity's own strings (keys of its tables) */
  readonly tt: (key: string | null) => string;
  readonly num: (n: number) => string;
  readonly now: () => number;
  readonly at: (ms: number) => string;
  readonly title: string;
  readonly task: TaskModel;
  readonly session: TaskSession;
  readonly gateway: TerminalGateway | null;
  readonly screen: (() => Promise<TerminalScreen>) | null;
  readonly label: (key: string | null, a: Assertion | undefined) => string;
  readonly saveState: () => void;
  readonly out: (type: string, payload?: Readonly<Record<string, unknown>>) => void;
  readonly say: (words: string) => void;
  readonly shut: () => void;
  readonly warn: (code: string) => void;
}

/** where the session is */
type Phase =
  | { readonly k: 'starting' }
  | { readonly k: 'on' }
  | { readonly k: 'idle'; readonly idleAt: number }
  | { readonly k: 'lost' }
  | { readonly k: 'elsewhere' }
  | { readonly k: 'closed'; readonly why: WorkspaceEnd }
  | { readonly k: 'failed'; readonly words: string };

/** the words of an open that failed */
const openWords = (e: NoemaError): string =>
  e.code === 'runner.unavailable' || e.code === 'dependency.unavailable'
    ? 'engine.act.tool.term.noServer'
    : e.code === 'runner.busy'
      ? 'engine.act.tool.term.busy'
      : e.code === 'rate.limited'
        ? 'engine.act.tool.term.rateLimited'
        : e.code === 'auth.not_signed_in'
          ? 'engine.act.tool.term.signIn'
          : 'engine.act.tool.term.cannotOpen';

/** draws the terminal task into the full-screen dialog `fs` (its live region stays where it is) → what closes it */
export function mountTerminalTask(fs: HTMLElement, d: TerminalTaskDeps): { close(): void } {
  const { t, tt, task, session } = d;
  const doc = fs.ownerDocument;
  const n = task.steps.length;
  let step = Math.min(session.state().step, n - 1);
  let checkView = false;
  let shown = false;
  let phase: Phase = { k: 'starting' };
  let opened: OpenedWorkspace | null = null;
  let socket: TerminalSocket | null = null;
  let view: TerminalView | null = null;
  let checking = false;
  let error = '';
  let gone = false;
  /** read again after an await: close() may have come meanwhile */
  const isGone = (): boolean => gone;
  /** the end the server said, before it closed the connection */
  let lastWhy: WorkspaceEnd | null = null;

  /* ---------- the parts drawn once ---------- */
  const stateChip = h('span', { class: 'tt-termstate' });
  const menuWrap = h('div', { class: 'tt-menuwrap' });
  const closeBtn = btn(t('engine.act.tool.backToLesson'), {
    cls: 'ghost',
    ico: 'close',
    iconOnly: true,
    on: () => {
      d.shut();
    },
  });
  closeBtn.dataset.k = 'close';
  const top = h(
    'div',
    { class: 'tt-fs-top' },
    tile(task.tool),
    h('h2', { class: 't', id: `tt-t-${task.id}` }, d.title),
    stateChip,
    menuWrap,
    closeBtn,
  );
  const rail = h('nav', { class: 'tt-rail slim', 'aria-label': t('engine.act.tool.railLabel') });
  const stepbar = h('div', { class: 'tt-stepbar' });
  const more = h('div', { class: 'tt-stepmore', id: `tt-sm-${task.id}` });
  const banner = h('div', { class: 'tt-idlebar', role: 'status', hidden: true });
  const termBox = h('div', { class: 'tt-termbox' });
  const overlay = h('div', { class: 'tt-termover', hidden: true });
  const termWrap = h('div', { class: 'tt-termwrap' }, termBox, overlay);
  const termArea = h('div', { class: 'tt-termarea' }, stepbar, more, banner, termWrap);
  const checkArea = h('div', { class: 'tt-checkarea', hidden: true });
  const main = h('div', { class: 'tt-main tt-termmain', tabindex: '-1' }, termArea, checkArea);
  const foot = h('div', { class: 'tt-foot' });
  fs.classList.add('tt-term');
  const live = fs.querySelector(':scope > .tt-announce');
  fs.prepend(top, rail, main, foot);
  if (live) fs.append(live);

  /* ---------- the chip, the banner and the overlay of the session's state ---------- */
  const minutesLeft = (at: number): number => Math.max(1, Math.ceil((at - d.now()) / 60_000));
  /** minutes without typing so far, out of the runner's WORKSPACE_LIM.idleMs (review R25: not a fixed 15) */
  const idleWords = (at: number): string => {
    const left = minutesLeft(at);
    return t('engine.act.tool.term.idleBanner', { idle: Math.max(0, Math.round(WORKSPACE_LIM.idleMs / 60_000) - left), left });
  };
  const drawState = (): void => {
    const p = phase;
    const words =
      p.k === 'starting'
        ? t('engine.act.tool.term.starting')
        : p.k === 'on'
          ? t('engine.act.tool.term.connected')
          : p.k === 'idle'
            ? t('engine.act.tool.term.closesIn', { n: minutesLeft(p.idleAt) })
            : p.k === 'lost' || p.k === 'elsewhere'
              ? t('engine.act.tool.term.disconnected')
              : p.k === 'closed'
                ? t('engine.act.tool.term.closed')
                : t('engine.act.tool.term.notStarted');
    const cls = p.k === 'on' ? 'ok' : p.k === 'idle' ? 'warn' : p.k === 'starting' ? '' : 'bad';
    const tip =
      p.k === 'starting'
        ? t('engine.act.tool.term.startingTip')
        : p.k === 'on' || p.k === 'idle'
          ? t('engine.act.tool.term.connectedTip')
          : p.k === 'lost'
            ? t('engine.act.tool.term.lostText')
            : undefined;
    const c = chip(words, { ico: p.k === 'starting' ? 'refresh' : p.k === 'idle' ? 'clock' : 'term', cls, ...(tip ? { tip } : {}) });
    c.dataset.k = 'state';
    stateChip.replaceChildren(c);
    // the idle warning, with Stay
    if (p.k === 'idle') {
      const stay = btn(t('engine.act.tool.term.stay'), { cls: 'sm pri' });
      stay.dataset.k = 'stay';
      stay.addEventListener('click', () => {
        socket?.send({ t: 'stay' });
        view?.focus();
      });
      banner.replaceChildren(icon(doc, 'clock'), h('span', { class: 'grow' }, idleWords(p.idleAt)), stay);
      banner.hidden = false;
    } else banner.hidden = true;
    // the overlay over the terminal: starting, lost, elsewhere, closed, failed
    if (p.k === 'on' || p.k === 'idle') {
      overlay.hidden = true;
      overlay.replaceChildren();
      return;
    }
    overlay.hidden = false;
    const box = h('div', { class: 'tt-overbox', role: p.k === 'starting' ? 'status' : 'alert' });
    if (p.k === 'starting')
      box.append(h('p', { class: 'hd' }, spinner(), t('engine.act.tool.term.starting')), h('p', {}, t('engine.act.tool.term.startingTip')));
    else if (p.k === 'lost' || p.k === 'elsewhere') {
      const r = btn(t(p.k === 'lost' ? 'engine.act.tool.term.reconnect' : 'engine.act.tool.term.useHere'), { cls: 'pri', ico: 'refresh' });
      r.dataset.k = 'reconnect';
      r.addEventListener('click', () => {
        void reconnect();
      });
      box.append(
        h(
          'p',
          { class: 'hd' },
          icon(doc, 'alert'),
          t(p.k === 'lost' ? 'engine.act.tool.term.lostTitle' : 'engine.act.tool.term.elsewhereTitle'),
        ),
        h('p', {}, t(p.k === 'lost' ? 'engine.act.tool.term.lostText' : 'engine.act.tool.term.elsewhereText')),
        h('div', { class: 'tt-acts' }, r),
      );
    } else if (p.k === 'closed') {
      const r = btn(t('engine.act.tool.term.newWorkspace'), { cls: 'pri', ico: 'refresh' });
      r.dataset.k = 'new';
      r.addEventListener('click', () => {
        view?.clear();
        void start(null);
      });
      box.append(
        h('p', { class: 'hd' }, icon(doc, 'info'), t('engine.act.tool.term.closedTitle')),
        h(
          'p',
          {},
          t(
            p.why === 'idle'
              ? 'engine.act.tool.term.closedIdle'
              : p.why === 'cap'
                ? 'engine.act.tool.term.closedCap'
                : 'engine.act.tool.term.closedOther',
          ),
        ),
        h('div', { class: 'tt-acts' }, r),
      );
    } else {
      const r = btn(t('engine.act.tool.term.tryAgain'), { cls: 'pri', ico: 'refresh' });
      r.dataset.k = 'retry';
      r.addEventListener('click', () => {
        void start(null);
      });
      box.append(h('p', { class: 'hd' }, icon(doc, 'alert'), p.words), h('div', { class: 'tt-acts' }, r));
    }
    overlay.replaceChildren(box);
  };
  const setPhase = (p: Phase, announce = true): void => {
    const was = phase.k;
    phase = p;
    drawState();
    drawMenu();
    // Paste works only while connected
    if (shown && !checkView && (was === 'on' || was === 'idle') !== (p.k === 'on' || p.k === 'idle')) drawStep();
    if (!announce || was === p.k) return;
    if (p.k === 'on') d.say(t('engine.act.tool.term.connected'));
    else if (p.k === 'idle') d.say(idleWords(p.idleAt));
    else if (p.k === 'lost') d.say(t('engine.act.tool.term.lostTitle'));
    else if (p.k === 'closed') d.say(t('engine.act.tool.term.closedTitle'));
    else if (p.k === 'failed') d.say(p.words);
  };
  // "Closes in n min" counts down while it is shown
  const tick = setInterval(() => {
    if (phase.k === 'idle') drawState();
  }, 15_000);

  /* ---------- the connection ---------- */
  const workspaceOf = (): { image: string; files: Readonly<Record<string, string>>; cwd: string | null } =>
    task.workspace ?? { image: 'workspace', files: {}, cwd: null };
  const connect = (o: OpenedWorkspace): void => {
    if (gone || !d.gateway) return;
    socket?.close();
    lastWhy = null;
    const size = view?.fit() ?? { cols: 80, rows: 24 };
    const s = d.gateway.connect(o.path, size);
    socket = s;
    s.onOpen(() => {
      if (socket === s) setPhase({ k: 'on' });
    });
    s.onOutput(b => {
      if (socket === s) view?.write(b);
    });
    s.onMessage((m: TerminalServerMessage) => {
      if (socket !== s) return;
      if (m.t === 'closed') lastWhy = m.why;
      // the idle close on this browser's clock: the runner's time from now (its idleAt is another clock's; an older runner
      // sends only that)
      else if (m.status === 'idle') setPhase({ k: 'idle', idleAt: typeof m.idleInMs === 'number' ? d.now() + m.idleInMs : m.idleAt });
      else setPhase({ k: 'on' });
    });
    s.onClose(code => {
      if (socket !== s || gone) return;
      socket = null;
      if (code === 4001) setPhase({ k: 'elsewhere' });
      else if (code === 4000 || lastWhy) setPhase({ k: 'closed', why: lastWhy ?? 'closed' });
      else setPhase({ k: 'lost' });
    });
  };
  /** opens (or gets back) the task's workspace; with an id, reconnects to that one only */
  async function start(workspaceId: string | null): Promise<void> {
    if (gone) return;
    if (!d.gateway) {
      setPhase({ k: 'failed', words: t('engine.act.tool.term.noServer') });
      return;
    }
    setPhase({ k: 'starting' }, false);
    if (!view) {
      if (!d.screen) {
        setPhase({ k: 'failed', words: t('engine.act.tool.term.noTerminal') });
        return;
      }
      try {
        const screen = await d.screen();
        if (isGone()) return;
        view = screen.mount(termBox, { label: t('engine.act.tool.term.label') });
        view.onData(text => {
          socket?.input(text);
        });
        view.onResize((cols, rows) => {
          socket?.send({ t: 'resize', cols, rows });
        });
      } catch {
        setPhase({ k: 'failed', words: t('engine.act.tool.term.noTerminal') });
        return;
      }
    }
    const w = workspaceOf();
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
      if (r.error.code === 'workspace.closed') setPhase({ k: 'closed', why: 'closed' });
      else setPhase({ k: 'failed', words: t(openWords(r.error)) });
      return;
    }
    opened = r.value;
    connect(r.value);
    view.focus();
  }
  const reconnect = (): Promise<void> => start(opened?.workspace.id ?? null);

  /* ---------- the ⋮ menu: Restart workspace… ---------- */
  let menuOpen = false;
  const drawMenu = (): void => {
    const b = btn(t('engine.act.tool.more'), { cls: 'ghost', ico: 'dots', iconOnly: true });
    b.dataset.k = 'menu';
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', String(menuOpen));
    const list = h('div', { class: 'tt-menu', role: 'menu', hidden: !menuOpen });
    const restart = h(
      'button',
      { type: 'button', role: 'menuitem', class: 'tt-mi', 'data-k': 'mi-restart' },
      icon(doc, 'refresh'),
      t('engine.act.tool.term.restart'),
    );
    restart.disabled = phase.k === 'starting' || !opened;
    restart.addEventListener('click', () => {
      menuOpen = false;
      drawMenu();
      askRestart();
    });
    list.append(restart);
    b.addEventListener('click', () => {
      menuOpen = !menuOpen;
      drawMenu();
      if (menuOpen) menuWrap.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    });
    list.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        menuOpen = false;
        drawMenu();
        menuWrap.querySelector<HTMLElement>('[data-k=menu]')?.focus();
      }
    });
    menuWrap.replaceChildren(b, list);
  };
  menuWrap.addEventListener('focusout', e => {
    if (menuOpen && !(e.relatedTarget instanceof Node && menuWrap.contains(e.relatedTarget))) {
      menuOpen = false;
      drawMenu();
    }
  });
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
      view?.focus();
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
      const id = opened?.workspace.id;
      socket?.close();
      socket = null;
      opened = null;
      view?.clear();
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
      s.command ? commandBox(s.command) : '',
      h('div', { class: 'tt-acts' }, hint, h('span', { class: 'grow' }), back, next),
    );
  };
  /** the step's command, with Paste: put at the prompt (the learner presses Enter) */
  const commandBox = (command: string): HTMLElement => {
    const paste = btn(t('engine.act.tool.term.paste'), { cls: 'sm', ico: 'copy', tip: t('engine.act.tool.term.pasteTip') });
    paste.dataset.k = 'paste';
    paste.setAttribute('aria-label', `${t('engine.act.tool.term.paste')}: ${command}. ${t('engine.act.tool.term.pasteTip')}`);
    paste.disabled = !(phase.k === 'on' || phase.k === 'idle');
    paste.addEventListener('click', () => {
      view?.paste(command);
      view?.focus();
    });
    return h('div', { class: 'tt-cmd' }, h('code', { translate: 'no' }, command), paste);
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
    go.addEventListener('click', () => {
      void check();
    });
    const toTerm = btn(t('engine.act.tool.term.toTerminal'), { cls: 'ghost', ico: 'term' });
    toTerm.dataset.k = 'to-term';
    toTerm.addEventListener('click', () => {
      show(false);
    });
    const res = h('div', { class: 'tt-live' + (checking || error ? ' stale' : '') });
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
      h('p', { class: 'tt-ctx' }, t('engine.act.tool.term.checkIntro')),
      h('div', { class: 'tt-acts' }, go, toTerm),
      error ? h('div', { class: 'tt-err', role: 'alert' }, h('p', {}, error)) : '',
      res,
    );
  };
  async function check(): Promise<void> {
    if (checking) return;
    const id = opened?.workspace.id;
    if (!id || !(phase.k === 'on' || phase.k === 'idle')) {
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
              ? 'engine.act.tool.term.noServer'
              : 'engine.act.tool.cannotCheck',
      );
      if (r.error.code === 'workspace.closed') setPhase({ k: 'closed', why: 'closed' }, false);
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
    foot.replaceChildren(h('span', { class: 'tt-ctx grow' }, t('engine.act.tool.term.foot')), toCheck);
  };
  /** the terminal (with the step) or the check */
  function show(toCheck: boolean): void {
    checkView = toCheck;
    termArea.hidden = toCheck;
    checkArea.hidden = !toCheck;
    drawRail();
    drawStep();
    drawFoot();
    if (toCheck) {
      drawCheck();
      checkArea.querySelector<HTMLElement>('h3')?.focus();
    } else {
      view?.fit();
      if (phase.k === 'on' || phase.k === 'idle') view?.focus();
      else stepbar.querySelector<HTMLElement>('h3')?.focus();
    }
  }

  show(false);
  drawState();
  drawMenu();
  void start(null);
  return {
    close: () => {
      gone = true;
      clearInterval(tick);
      socket?.close();
      socket = null;
      view?.dispose();
      view = null;
    },
  };
}
