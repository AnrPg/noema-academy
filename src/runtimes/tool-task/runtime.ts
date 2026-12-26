/* tool-task@1 in the app (docs/TOOL_TASKS.md, docs/adr/057-tool-tasks.md): the learner works in the REAL software (AWS first) and
   Noema watches through a Tool adapter. The screens follow the owner's picks of the mockups (2026-12-24):
     1 C  a card in the lesson; "Start task" opens the task in full screen: one step at a time, a rail of the steps (down the left on
          a wide screen, across the top on a phone) with Check as its last stop, hints (each × 0.85, the score's maths in a tooltip)
          and Back to the lesson;
     2 C  the first time a tool needs the learner's own account, a two-step helper inside the task (get the key, then paste and
          test); afterwards ⋮ › Linked tools opens Settings › Accounts at the tool's page (link.ts, settings.ts);
     3 B  for AWS, where the course's tasks run (LocalStack or my AWS) is asked once per subject (course.ts), shown as a chip, and
          changed from ⋮ or Settings; on LocalStack the steps that need a real account are watched (their text and the result to
          expect, out of the score: session.ts watchedSteps);
     4 A  the result: the list of conditions, ✓/✗ with "found … · want …", the API call in a tooltip, a score bar, a dot per
          attempt (result.ts).
   Accessibility (review T8, T24): the page behind the open task is inert; Tab stays inside; a redraw keeps the focus on the
   control the learner used (the same data-k) and a check moves it to the verdict's heading; ONE live region per task (its text
   changed in place) announces a check's verdict and errors; Esc asks before it throws away a key typed in the linking form.
   The session (session.ts) does the work; the result is reported like code@1's ({score, passed, detail}) and a sim exercise grades
   it with {"mode": "reported"}. Nothing here asks an AI or runs the learner's or the author's code. The runtime stays opt-in
   (config.js NOEMA_CONFIG.activities["tool-task@1"] = true) until the owner accepts these screens. */
import type { NoemaError } from '../../kernel/errors.ts';
import { TOOL_CATALOG, type Assertion, type ToolEnvironment } from '../../contracts/tool-task.ts';
import type { ToolLinks } from '../../ports/tool.ts';
import type { ActivityRuntime, FailText, MountContext, RuntimeHost, RuntimeModule, RuntimePort } from '../types.ts';
import { h } from '../dom.ts';
import { asksComputer, asksPlace, courseTasks, environmentFor } from './course.ts';
import { icon } from './icons.ts';
import { btn, chip, spinner, tile, timeText, toolName, tooltips, type T } from './kit.ts';
import { keyRefused, linkError, linkHelper, localstackHelp, typedIn } from './link.ts';
import { resultList, scoreWords, verdictWords } from './result.ts';
import { createTaskSession, gradedChecks, readTask } from './session.ts';
import { mountTerminalTask } from './terminal.ts';
import { mountDesktopTask } from './desktop.ts';
import { mountLocalTask } from './local.ts';
import type { HelperDownloads, LocalHelper } from './helper.ts';
import { STREAM_MODE_KEY, readStreamMode } from '../../contracts/streams.ts';
import type { ToolLinkInfo } from '../../ports/tool.ts';

export const RUNTIME = 'tool-task@1';
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the words of an error the tool gave (keys of i18n/engine: engine.act.tool.*) */
export const ERROR_WORDS: Readonly<Record<string, string>> = {
  'tool.unreachable': 'engine.act.tool.unreachable',
  'tool.denied': 'engine.act.tool.denied',
  'tool.credential_missing': 'engine.act.tool.credentialMissing',
};
/** the words of a check refused because the course's published checks cannot be read (input.constraint, rule tool.published,
    params.reason: src/features/tool-tasks/application/check.ts; review 2 U5). Never "Try again": trying again cannot help — the
    learner updates the course or asks its author, or, where this server reads no published courses, knows that it cannot */
export const publishedWords = (e: NoemaError): string =>
  e.params.reason === 'no-source' ? 'engine.act.tool.publishedNoSource' : 'engine.act.tool.publishedRefused';

/** the chip of where the learner works */
const ENV_CHIP: Readonly<Record<Exclude<ToolEnvironment, 'companion'>, string>> = {
  localstack: 'engine.act.tool.chip.localstack',
  real: 'engine.act.tool.chip.account',
  'free-account': 'engine.act.tool.chip.freeAccount',
  workspace: 'engine.act.tool.chip.workspace',
};

/** the place in the full-screen task */
type View =
  | { readonly kind: 'place' }
  | { readonly kind: 'link'; readonly replace?: boolean }
  | { readonly kind: 'step'; readonly i: number }
  | { readonly kind: 'check' };

/** a token that expires within this time is announced before Check (Entra tokens last about an hour) */
const EXPIRES_SOON_MS = 10 * 60_000;

/** what only the app that hosts the runtime knows (not a port's: review T15) */
export interface ToolTaskOptions {
  /** opens Settings › Accounts at one tool's page (an address of the frame), where the app has it */
  readonly manage?: (tool: string) => void;
  /** opens Settings › Advanced (the stream of streamed programs, desktop@1), where the app has it */
  readonly advanced?: () => void;
  /** the Noema Helper on this computer (environment companion, docs/adr/077, 078), where the page can reach one */
  readonly local?: LocalHelper | null;
  /** where the Helper's installers are */
  readonly downloads?: HelperDownloads;
  /** opens Settings › Devices, where the app has it */
  readonly devices?: () => void;
}

/* i18n-ignore-start */ // the Helper's installers when the app names none (config.js NOEMA_CONFIG.tools.helper)
const NO_DOWNLOADS: HelperDownloads = {
  url: () => 'https://github.com/AnrPg/noema-lite/releases',
  all: 'https://github.com/AnrPg/noema-lite/releases',
};
/* i18n-ignore-end */

export function createToolTaskRuntime(host: RuntimeHost, o: ToolTaskOptions = {}): ActivityRuntime {
  const manageTools = o.manage ?? null;
  function mount(box: HTMLElement, ctx: MountContext): RuntimePort {
    const tools = host.tools;
    const task = readTask(ctx.act);
    let closed = false;
    if (!tools || !task) {
      ctx.onFail(tools ? 'invalid' : 'noTools');
      return { send: () => undefined, close: () => undefined };
    }
    const links: ToolLinks | null = host.toolLinks ?? null;
    const init = (ctx.init ?? {}) as Obj;
    const T0 = isObj(init.strings) ? init.strings : {};
    const tt = (k: string | null): string => (k && Object.prototype.hasOwnProperty.call(T0, k) ? String(T0[k]) : '');
    const t: T = (k, v) => host.t(k, v);
    const num = (n: number): string => host.num(n);
    const out = (type: string, payload?: Obj): void => {
      if (!closed) ctx.onMessage(host.message(type, payload));
    };
    const saveState = (): void => {
      out('state', { version: Number(ctx.act.stateVersion) || 1, data: session.save() });
    };
    const session = createTaskSession(task, tools, init.state, () => host.now());
    const subject = host.subject?.() ?? null;
    const name = toolName(task.tool);
    const title = tt(task.title) || ctx.title || tt(task.goal);
    const desc = TOOL_CATALOG[task.tool];
    const whereOf = (e: ToolEnvironment) => desc?.environments.find(x => x.id === e);
    /** the course asks where its tasks run: LocalStack or my AWS (pick 3 B), this computer or our server (M5 A) */
    const asksWhere = (): boolean => asksPlace(task) || asksComputer(task);
    /** the course's choice, when the task asks it */
    const place = () => (subject && links && asksWhere() ? links.place(subject, task.tool) : null);
    if (asksWhere() && place()) session.choose(environmentFor(task, place()));
    const localHelper: LocalHelper | null = o.local ?? null;
    const env = (): ToolEnvironment => session.state().environment;
    const needsLink = (): boolean => {
      const e = whereOf(env());
      return !!e && e.where === 'api' && e.credential && !!links && !links.has(task.tool);
    };
    const whereWords = (): string =>
      env() === 'localstack' ? t('engine.act.tool.whereLocalstack') : t('engine.act.tool.whereAccount', { tool: name });
    const label = (key: string | null, a: Assertion | undefined): string => tt(key) || a?.path || '';
    let error = '';
    /** the error's extra: an inline "Replace key", or how to start LocalStack for this site */
    let errorFix: 'replace' | 'localstack' | 'localstack-cors' | null = null;
    /** the link of this task's tool as Settings shows it (its expiry), read when the task opens and after a link */
    let linkInfo: ToolLinkInfo | null = null;
    const readLink = (): void => {
      if (!links || !(whereOf(env())?.credential ?? false)) return;
      links.list().then(
        all => {
          linkInfo = all.find(l => l.tool === task.tool) ?? null;
          if (fs && view.kind === 'check') draw(false);
        },
        () => undefined,
      );
    };
    const at = (ms: number): string => timeText(ms, host.now());

    /* ---------- the card in the lesson ---------- */
    const card = h('section', { class: 'tt-card', 'aria-label': title });
    box.append(card);
    let startBtn: HTMLButtonElement | null = null;
    const envChip = (): HTMLElement => {
      const e = env();
      if (e === 'workspace') return chip(t(ENV_CHIP.workspace), { ico: 'term', tip: t('engine.act.tool.chip.workspaceTip') });
      // the program on the learner's computer (docs/adr/078)
      if (e === 'companion')
        return chip(t('engine.act.tool.local.chip'), { ico: 'laptop', tip: t('engine.act.tool.local.chipTip', { program: name }) });
      return chip(e === 'localstack' ? t(ENV_CHIP.localstack) : t(ENV_CHIP[e], { tool: name }), {
        ico: e === 'localstack' ? 'server' : 'cloud',
        cls: e === 'localstack' ? '' : 'warn',
        tip: e === 'localstack' ? t('engine.act.tool.chip.localstackTip') : t('engine.act.tool.chip.accountTip', { tool: name }),
      });
    };
    const drawCard = (): void => {
      const st = session.state();
      const sub = h(
        'div',
        { class: 'tt-sub' },
        h('span', {}, t('engine.act.tool.steps', { n: task.steps.length, tool: name })),
        asksWhere() && !place() ? null : envChip(),
      );
      const last = st.last
        ? h(
            'p',
            { class: 'tt-lastline' },
            h('span', { class: 'tt-dot ' + (st.last.passed ? 'ok' : 'bad') }, icon(document, st.last.passed ? 'check' : 'x')),
            st.last.passed
              ? t('engine.act.tool.allPass')
              : t('engine.act.tool.somePass', { n: st.last.results.filter(r => r.ok).length, total: st.last.results.length }),
            st.last.at
              ? h('span', { class: 'tt-ctx' }, ' · ', h('time', { datetime: new Date(st.last.at).toISOString() }, at(st.last.at)))
              : null,
          )
        : null;
      const started = st.attempts.length > 0 || Object.keys(st.hints).length > 0 || st.closed.length > 0;
      startBtn = btn(t(started ? 'engine.act.tool.continue' : 'engine.act.tool.start'), { cls: 'pri', ico: 'expand' });
      startBtn.addEventListener('click', () => {
        open();
      });
      card.replaceChildren(
        h('div', { class: 'tt-head' }, tile(task.tool), h('div', { class: 'grow' }, h('h4', {}, title), sub)),
        h('p', { class: 'tt-goal' }, tt(task.goal)),
        last ?? '',
        h('div', { class: 'tt-acts' }, h('span', { class: 'grow' }), startBtn),
      );
    };

    /* ---------- the task in full screen ---------- */
    let fs: HTMLElement | null = null;
    let view: View = { kind: 'step', i: 0 };
    let dropTips: (() => void) | null = null;
    let checking = false;
    /** the ⋮ menu is open: a redraw (a check that ends) keeps it open, and the focus on its item (review 2 U3) */
    let menuOpen = false;
    /** while a redraw swaps the nodes: the old menu losing the focus does not close the menu */
    let redrawing = false;
    let pick: 'emulator' | 'account' = 'emulator';
    const firstView = (): View =>
      asksPlace(task) && !place() && subject && links
        ? { kind: 'place' }
        : needsLink()
          ? { kind: 'link' }
          : { kind: 'step', i: Math.min(session.state().step, task.steps.length - 1) };
    /** the page behind the task, made inert while it is open (and given back as it was) */
    let inerted: HTMLElement[] = [];
    /** the one live region of the task: its text changes in place (a region made with its words in it is not announced) */
    let live: HTMLElement | null = null;
    const say = (words: string): void => {
      if (!live) return;
      // the same words twice are announced twice: clear first, then set on the next frame
      live.textContent = '';
      const set = (): void => {
        if (live) live.textContent = words;
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(set);
      else set();
    };
    /** Esc in the linking form with a key typed in: asked first */
    let asking = false;
    /** the terminal task's screen (terminal@1), while it is open */
    let term: { close(): void } | null = null;
    // the terminal's box, and a streamed program's picture (desktop@1): their keys are the program's
    const inTerminal = (x: EventTarget | null): boolean => x instanceof Element && !!x.closest('.tt-termbox, .tt-streambox');
    const onDocKey = (e: KeyboardEvent): void => {
      if (!fs || e.key !== 'Tab') return;
      if (inTerminal(e.target)) {
        // in the terminal Tab completes (the shell's); Shift+Tab leaves it, to the step's Show/Hide
        if (!e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        fs.querySelector<HTMLElement>('[data-k=fold]')?.focus();
        return;
      }
      trap(fs, e);
    };
    const open = (): void => {
      if (fs) return;
      view = firstView();
      const doc = box.ownerDocument;
      fs = h('div', { class: 'tt-fs', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `tt-t-${task.id}` });
      fs.addEventListener('keydown', e => {
        // Esc in the terminal is the program's (nano, less): it never closes the task
        if (e.key !== 'Escape' || (e.target instanceof HTMLElement && e.target.closest('.tt-menu')) || inTerminal(e.target)) return;
        e.preventDefault();
        if (asking) {
          keepTyping();
          return;
        }
        if (view.kind === 'link' && fs && typedIn(fs)) {
          askDiscard();
          return;
        }
        shut();
      });
      live = h('div', { class: 'tt-sr tt-announce', 'aria-live': 'polite', 'aria-atomic': 'true' });
      const body = doc.body as HTMLElement | null;
      inerted = body ? [...body.children].filter((x): x is HTMLElement => x instanceof HTMLElement && !x.inert) : [];
      for (const x of inerted) x.inert = true;
      body?.append(fs);
      doc.documentElement.classList.add('tt-open');
      doc.addEventListener('keydown', onDocKey, true);
      dropTips = tooltips(fs);
      // a course that runs its tasks on this computer or on our server asks first, once (M5 A; ⋮ asks again)
      if (asksComputer(task) && subject && links && (!place() || askAgain)) {
        askAgain = false;
        view = { kind: 'place' };
        draw(true);
        return;
      }
      if (env() === 'companion') {
        // the program on the learner's computer (docs/adr/078): its own screen, drawn once
        fs.append(live);
        term = mountLocalTask(fs, {
          t,
          tt,
          num,
          now: () => host.now(),
          at,
          title,
          task,
          session,
          helper: localHelper,
          downloads: o.downloads ?? NO_DOWNLOADS,
          subject,
          label,
          saveState,
          out,
          say,
          shut,
          warn: code => {
            host.warn('[tool-task]', code);
          },
          toServer:
            task.environments.includes('workspace') && subject && links
              ? () => {
                  moveTo('server');
                }
              : null,
          reask: asksComputer(task) && subject && links ? reask : null,
          devices: o.devices
            ? () => {
                shut();
                o.devices?.();
              }
            : null,
        });
        return;
      }
      if (task.workspace && task.desktop) {
        // a streamed program (desktop@1): its own screen, drawn once (the stream lives as long as the screen)
        fs.append(live);
        term = mountDesktopTask(fs, {
          t,
          tt,
          num,
          now: () => host.now(),
          at,
          title,
          task,
          session,
          gateway: host.streams ?? null,
          client: host.streamClient ?? null,
          mode: () => readStreamMode(host.setting(STREAM_MODE_KEY)),
          label,
          saveState,
          out,
          say,
          shut,
          warn: code => {
            host.warn('[tool-task]', code);
          },
          settings: o.advanced
            ? () => {
                shut();
                o.advanced?.();
              }
            : null,
          reask: asksComputer(task) && subject && links ? reask : null,
        });
        return;
      }
      if (task.workspace) {
        // a terminal task: its own screen, drawn once (the terminal lives as long as the screen)
        fs.append(live);
        term = mountTerminalTask(fs, {
          t,
          tt,
          num,
          now: () => host.now(),
          at,
          title,
          task,
          session,
          gateway: host.terminals ?? null,
          screen: host.terminalScreen ?? null,
          label,
          saveState,
          out,
          say,
          shut,
          warn: code => {
            host.warn('[tool-task]', code);
          },
        });
        return;
      }
      readLink();
      draw(true);
      // the starting state, where Noema may make it (LocalStack), once the learner is where they work: never while the course's
      // question is still open (review T14: no LocalStack call, no browser prompt, before the learner picked their own account)
      if (view.kind !== 'place') prepareHere();
    };
    /** ⋮ › Where I do the tasks…: the course's question again, in a fresh screen */
    let askAgain = false;
    const reask = (): void => {
      unmount();
      askAgain = true;
      open();
    };
    /** the course's tasks run elsewhere from now on (this computer or our server): its screen opens there */
    const moveTo = (p: 'computer' | 'server'): void => {
      if (!subject || !links) return;
      links.setPlace(subject, task.tool, p);
      session.choose(environmentFor(task, p));
      saveState();
      unmount();
      drawCard();
      open();
    };
    const prepareHere = (): void => {
      if (session.state().receipt || !task.prepare || whereOf(env())?.where !== 'device') return;
      void session.prepare().then(r => {
        if (!r.ok) fail(r.error);
        else saveState();
      });
    };
    const unmount = (): void => {
      if (!fs) return;
      term?.close();
      term = null;
      dropTips?.();
      fs.remove();
      fs = null;
      live = null;
      asking = false;
      menuOpen = false;
      for (const x of inerted) x.inert = false;
      inerted = [];
      box.ownerDocument.removeEventListener('keydown', onDocKey, true);
      box.ownerDocument.documentElement.classList.remove('tt-open');
    };
    const shut = (): void => {
      if (!fs) return;
      unmount();
      drawCard();
      startBtn?.focus();
    };
    /** "Throw away the key you typed?" — Keep typing · Discard */
    const askDiscard = (): void => {
      if (!fs || asking) return;
      asking = true;
      const keep = btn(t('engine.act.tool.link.keepTyping'), { cls: 'sm ghost' });
      const drop = btn(t('engine.act.tool.link.discard'), { cls: 'sm danger', ico: 'trash' });
      const ask = h(
        'div',
        { class: 'tt-confirm tt-ask', role: 'alertdialog', 'aria-labelledby': `tt-ask-${task.id}` },
        h('div', { class: 'hd', id: `tt-ask-${task.id}` }, icon(document, 'key'), t('engine.act.tool.link.discardQ')),
        h('div', { class: 'tt-acts' }, h('span', { class: 'grow' }), keep, drop),
      );
      keep.addEventListener('click', keepTyping);
      drop.addEventListener('click', () => {
        asking = false;
        shut();
      });
      fs.querySelector('.tt-main')?.prepend(ask);
      keep.focus();
    };
    const keepTyping = (): void => {
      asking = false;
      const ask = fs?.querySelector('.tt-ask');
      ask?.remove();
      fs?.querySelector<HTMLInputElement>('.tt-form input:not([hidden])')?.focus();
    };
    const go = (v: View): void => {
      view = v;
      error = '';
      errorFix = null;
      asking = false;
      draw(true);
    };
    const fail = (e: NoemaError): void => {
      const local = env() === 'localstack';
      const url = typeof e.params.url === 'string' ? e.params.url : (links?.localstack() ?? 'http://localhost:4566');
      errorFix = null;
      if (e.code === 'tool.unreachable' && local) {
        // LocalStack: not running, or running and refusing this site (its CORS origin check: review T5)
        const cors = e.params.rule === 'cors';
        error = t(cors ? 'engine.act.tool.lsRefused' : 'engine.act.tool.unreachableAt', { url });
        errorFix = cors ? 'localstack-cors' : 'localstack';
      } else if (keyRefused(e)) {
        // the key itself was refused (wrong, revoked, expired): say so, and offer to replace it here (review T10)
        error = t('engine.act.tool.keyRefused');
        errorFix = links ? 'replace' : null;
      } else if (e.code === 'tool.credential_missing') {
        error = t('engine.act.tool.credentialMissing');
        errorFix = links ? 'replace' : null;
      } else {
        const words =
          e.code === 'tool.unreachable'
            ? 'engine.act.tool.unreachableAccount'
            : e.code === 'input.invalid' && e.params.rule === 'tool.host'
              ? 'engine.act.tool.hostRefused'
              : e.code === 'input.constraint' && e.params.rule === 'watched'
                ? 'engine.act.tool.allWatched'
                : e.code === 'input.constraint' && e.params.rule === 'tool.published'
                  ? publishedWords(e)
                  : (ERROR_WORDS[e.code] ?? null);
        error = words
          ? t(words)
          : e.code === 'dependency.unavailable' || e.code === 'auth.not_signed_in' || e.code.startsWith('storage.')
            ? linkError(t, e)
            : t('engine.act.tool.cannotCheck');
      }
      host.warn('[tool-task]', e.code);
      if (fs) {
        draw(false);
        say(error);
      }
    };
    /** the error with what fixes it: an inline Replace key, or how to start LocalStack for this site */
    const errorBox = (): HTMLElement | null => {
      if (!error) return null;
      const box2 = h('div', { class: 'tt-err', role: 'alert' }, h('p', {}, error));
      if (errorFix === 'replace') {
        const r = btn(t('engine.act.tool.replaceKey'), { cls: 'sm', ico: 'key' });
        r.dataset.k = 'replace';
        r.addEventListener('click', () => {
          go({ kind: 'link', replace: true });
        });
        box2.append(h('div', { class: 'tt-acts' }, r));
      } else if (errorFix === 'localstack' || errorFix === 'localstack-cors') {
        box2.append(localstackHelp(t, box.ownerDocument.location.origin, errorFix === 'localstack-cors'));
      }
      return box2;
    };

    /** the ⋮ menu of the task */
    const menu = (): HTMLElement => {
      const wrap = h('div', { class: 'tt-menuwrap' });
      const b = btn(t('engine.act.tool.more'), { cls: 'ghost', ico: 'dots', iconOnly: true });
      b.setAttribute('aria-haspopup', 'menu');
      b.setAttribute('aria-expanded', 'false');
      const list = h('div', { class: 'tt-menu', role: 'menu', hidden: true });
      const item = (words: string, ico: string, run: () => void): HTMLButtonElement => {
        const i = h(
          'button',
          { type: 'button', role: 'menuitem', class: 'tt-mi', 'data-k': `mi-${String(list.childElementCount)}` },
          icon(document, ico),
          words,
        );
        i.addEventListener('click', () => {
          close();
          run();
        });
        return i;
      };
      if (asksPlace(task) && subject && links)
        list.append(
          item(t('engine.act.tool.changePlace', { tool: name }), 'server', () => {
            go({ kind: 'place' });
          }),
        );
      if (manageTools) {
        const m = manageTools;
        list.append(
          item(t('engine.act.tool.manage'), 'gear', () => {
            shut();
            m(task.tool);
          }),
        );
      }
      if (session.state().receipt)
        list.append(
          item(t('engine.act.tool.startOver'), 'refresh', () => {
            void session.reset().then(r => {
              if (!r.ok) {
                fail(r.error);
                return;
              }
              saveState();
              void session.prepare().then(p => {
                if (p.ok) saveState();
                else fail(p.error);
                go({ kind: 'step', i: 0 });
              });
            });
          }),
        );
      b.dataset.k = 'menu';
      const close = (): void => {
        menuOpen = false;
        list.hidden = true;
        b.setAttribute('aria-expanded', 'false');
      };
      const show = (): void => {
        menuOpen = true;
        list.hidden = false;
        b.setAttribute('aria-expanded', 'true');
      };
      if (menuOpen) show();
      b.addEventListener('click', () => {
        if (list.hidden) {
          show();
          list.querySelector<HTMLElement>('[role=menuitem]')?.focus();
        } else close();
      });
      list.addEventListener('keydown', e => {
        const items = [...list.querySelectorAll<HTMLElement>('[role=menuitem]')];
        const at = items.indexOf(e.target as HTMLElement);
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
          b.focus();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
        }
      });
      wrap.addEventListener('focusout', e => {
        if (redrawing || !wrap.isConnected) return; // the redraw's copy of the menu takes over
        if (!(e.relatedTarget instanceof Node && wrap.contains(e.relatedTarget))) close();
      });
      wrap.append(b, list);
      if (!list.childElementCount) {
        menuOpen = false;
        return h('span');
      }
      return wrap;
    };

    const draw = (moveFocus: boolean): void => {
      if (!fs) return;
      const st = session.state();
      const n = task.steps.length;
      // the control the learner was on, to give the focus back to its new copy (a redraw replaces the nodes: review T8)
      const was = fs.contains(box.ownerDocument.activeElement)
        ? (box.ownerDocument.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-k]')?.dataset.k
        : undefined;
      const close = btn(t('engine.act.tool.backToLesson'), { cls: 'ghost', ico: 'close', iconOnly: true, on: shut });
      close.dataset.k = 'close';
      const top = h(
        'div',
        { class: 'tt-fs-top' },
        tile(task.tool),
        h('h2', { class: 't', id: `tt-t-${task.id}` }, title),
        view.kind === 'place' ? null : envChip(),
        menu(),
        close,
      );
      const railHidden = view.kind === 'place' || view.kind === 'link';
      const rail = h('nav', { class: 'tt-rail', 'aria-label': t('engine.act.tool.railLabel') });
      if (!railHidden) {
        const allOk = !!st.last && st.last.passed;
        task.steps.forEach((s, i) => {
          const watched = st.watched.includes(s.id),
            done = st.closed.includes(s.id);
          const on = view.kind === 'step' && view.i === i;
          const b = h(
            'button',
            { type: 'button', class: (on ? 'on ' : '') + (done ? 'done' : watched ? 'watch' : ''), 'data-k': `rail-${String(i)}` },
            h('span', { class: 'rn' }, done ? icon(document, 'check') : watched ? icon(document, 'film') : String(i + 1)),
            h('span', { class: 'rl' }, tt(s.text)),
          );
          b.setAttribute(
            'aria-label',
            [
              t('engine.act.tool.stepOf', { i: i + 1, n }),
              done ? t('engine.act.tool.stepDone') : watched ? t('engine.act.tool.watchChip') : '',
              tt(s.text),
            ]
              .filter(Boolean)
              .join('. '),
          );
          if (on) b.setAttribute('aria-current', 'step');
          b.addEventListener('click', () => {
            go({ kind: 'step', i });
          });
          rail.append(b);
        });
        const on = view.kind === 'check';
        const c = h(
          'button',
          { type: 'button', class: (on ? 'on ' : '') + (allOk ? 'done' : ''), 'data-k': 'rail-check' },
          h('span', { class: 'rn' }, icon(document, allOk ? 'check' : 'flag')),
          h('span', { class: 'rl' }, t('engine.act.tool.checkStop')),
        );
        if (on) c.setAttribute('aria-current', 'step');
        c.addEventListener('click', () => {
          go({ kind: 'check' });
        });
        rail.append(c);
      }
      const main = h('div', { class: 'tt-main' });
      const foot = h('div', { class: 'tt-foot' });
      if (view.kind === 'place') (asksComputer(task) ? drawWhere : drawPlace)(main, foot);
      else if (view.kind === 'link') drawLink(main, foot, view.replace === true);
      else if (view.kind === 'step') drawStep(main, foot, view.i);
      else drawCheck(main, foot);
      fs.className = 'tt-fs' + (railHidden ? ' norail' : '');
      // the drawn parts are replaced; the tooltip and the one live region stay where they are, never detached (review 2 U17:
      // a region removed and put back is dropped by some screen readers)
      const stay = new Set<Element>([...fs.querySelectorAll(':scope > .tt-tip'), ...(live ? [live] : [])]);
      for (const x of stay) if (x.classList.contains('tt-tip')) (x as HTMLElement).hidden = true;
      redrawing = true;
      try {
        for (const x of [...fs.children]) if (!stay.has(x)) x.remove();
        fs.prepend(top, ...(railHidden ? [] : [rail]), main, foot);
        if (live && live.parentNode !== fs) fs.append(live);
      } finally {
        redrawing = false;
      }
      // on a phone the rail scrolls sideways: the current stop in view
      rail.querySelector<HTMLElement>('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (moveFocus) (main.querySelector<HTMLElement>('h3') ?? main).focus();
      else if (was) (fs.querySelector<HTMLElement>(`[data-k="${was}"]`) ?? main.querySelector<HTMLElement>('h3') ?? main).focus();
      else if (!fs.contains(box.ownerDocument.activeElement)) (main.querySelector<HTMLElement>('h3') ?? main).focus();
    };

    const drawStep = (main: HTMLElement, foot: HTMLElement, i: number): void => {
      const st = session.state();
      const s = task.steps[i];
      if (!s) return;
      const n = task.steps.length;
      const watched = st.watched.includes(s.id);
      const hintsLeft = s.hints.length - session.hintsOf(i).length;
      main.append(
        h(
          'div',
          { class: 'tt-chips' },
          chip(t('engine.act.tool.stepOf', { i: i + 1, n })),
          watched ? chip(t('engine.act.tool.watchChip'), { ico: 'film' }) : null,
          st.closed.includes(s.id) ? chip(t('engine.act.tool.stepDone'), { ico: 'check', cls: 'ok' }) : null,
        ),
        h('h3', { tabindex: '-1' }, tt(s.text)),
      );
      if (watched) {
        const expected = s.expected
          ? h('p', {}, tt(s.expected))
          : h('ul', {}, ...task.checks.filter(c => s.checks.includes(c.id)).map(c => h('li', {}, label(c.label ?? null, c))));
        const box2 = h(
          'div',
          { class: 'tt-watch', role: 'note' },
          h('div', { class: 'hd' }, icon(document, 'film'), h('span', {}, t('engine.act.tool.watchTitle'))),
          h('p', { class: 'tt-ctx' }, t('engine.act.tool.watchWhy')),
          h('b', {}, t('engine.act.tool.watchExpected')),
          expected,
          h('p', { class: 'tt-ctx' }, t('engine.act.tool.watchNotGraded')),
        );
        if (subject && links && asksPlace(task)) {
          const sw = h('button', { type: 'button', class: 'tt-lnk' }, t('engine.act.tool.watchSwitch', { tool: name }));
          sw.addEventListener('click', () => {
            go({ kind: 'place' });
          });
          box2.append(sw);
        }
        main.append(box2);
      } else {
        const notice = session.notice();
        if (notice && notice.step === s.id && env() !== 'localstack') {
          main.append(
            h(
              'div',
              { class: 'tt-cost', role: 'note' },
              h('div', { class: 'hd' }, icon(document, 'coin'), h('span', {}, t('engine.act.tool.needsAccount'))),
              tt(notice.costNote) ? h('p', {}, tt(notice.costNote)) : null,
            ),
          );
        } else if (s.needs && env() !== 'localstack' && task.costNote) {
          main.append(
            h(
              'div',
              { class: 'tt-cost', role: 'note' },
              h('div', { class: 'hd' }, icon(document, 'coin'), h('span', {}, t('engine.act.tool.mayCost'))),
              h('p', {}, tt(task.costNote)),
            ),
          );
        }
        const shown = session.hintsOf(i);
        if (shown.length)
          main.append(
            h(
              'div',
              { class: 'tt-hints' },
              ...shown.map(k => h('div', { class: 'tt-hint' }, icon(document, 'bulb'), h('span', {}, tt(k)))),
            ),
          );
        const hintTip = t('engine.act.tool.hintTip', { n: hintsLeft });
        const hint = btn(t('engine.act.tool.hint'), { cls: 'ghost sm', ico: 'bulb', tip: hintTip });
        // the tooltip's words (how many are left, × 0.85 each) are in the button's accessible name too (review T24)
        hint.setAttribute('aria-label', `${t('engine.act.tool.hint')}. ${hintTip}`);
        hint.dataset.k = 'hint';
        hint.disabled = hintsLeft <= 0;
        hint.addEventListener('click', () => {
          const k = session.hint(i);
          if (k) {
            saveState();
            draw(false);
            const last = fs?.querySelector<HTMLElement>('.tt-main .tt-hint:last-child');
            last?.setAttribute('tabindex', '-1');
            last?.focus();
            say(tt(k));
          }
        });
        main.append(h('div', { class: 'tt-acts' }, hint));
      }
      if (i === 0) main.append(h('p', { class: 'tt-goalnote' }, t('engine.act.tool.goal', { goal: tt(task.goal) })));
      const eb = errorBox();
      if (eb) main.append(eb);
      const back = btn(t('engine.act.tool.back'), {
        cls: 'ghost',
        ico: 'back',
        on: () => {
          go({ kind: 'step', i: Math.max(0, i - 1) });
        },
      });
      back.disabled = i === 0;
      back.dataset.k = 'back';
      const next = btn(t(i + 1 < n ? 'engine.act.tool.next' : 'engine.act.tool.toCheck'), {
        on: () => {
          go(i + 1 < n ? { kind: 'step', i: i + 1 } : { kind: 'check' });
        },
      });
      next.dataset.k = 'next';
      next.append(icon(document, 'next'));
      foot.append(back, next);
    };

    const drawCheck = (main: HTMLElement, foot: HTMLElement): void => {
      const st = session.state();
      main.append(
        h('h3', { tabindex: '-1' }, t('engine.act.tool.checkTitle')),
        h('p', { class: 'tt-ctx' }, t('engine.act.tool.checkIntro', { where: whereWords() })),
      );
      if (st.watched.length)
        main.append(h('p', { class: 'tt-note' }, icon(document, 'film'), t('engine.act.tool.watchedOut', { n: st.watched.length })));
      // a token that has expired, or soon will (an Entra token lasts about an hour): said before Check, with Replace key
      const exp = linkInfo?.expiresAt;
      if (exp && exp - host.now() < EXPIRES_SOON_MS && whereOf(env())?.credential) {
        const gone = exp <= host.now();
        const r = btn(t('engine.act.tool.replaceKey'), { cls: 'sm', ico: 'key' });
        r.dataset.k = 'replace-soon';
        r.addEventListener('click', () => {
          go({ kind: 'link', replace: true });
        });
        main.append(
          h(
            'div',
            { class: 'tt-cost', role: 'note' },
            h(
              'div',
              { class: 'hd' },
              icon(document, 'clock'),
              h('span', {}, t(gone ? 'engine.act.tool.expired' : 'engine.act.tool.expiresSoon', { time: at(exp) })),
            ),
            h('div', { class: 'tt-acts' }, r),
          ),
        );
      }
      const go2 = btn(t(st.last ? 'engine.act.tool.checkAgain' : 'engine.act.tool.check'), {
        cls: 'pri',
        ico: st.last ? 'refresh' : 'check',
        tip: t('engine.act.tool.checkTip', { where: whereWords() }),
      });
      go2.dataset.k = 'check';
      if (checking) {
        // aria-disabled, not disabled: the button keeps the focus while the check runs (a disabled one drops it to the page)
        go2.setAttribute('aria-disabled', 'true');
        go2.replaceChildren(spinner(), t('engine.act.tool.checking'));
      }
      go2.addEventListener('click', () => {
        if (checking) return;
        checking = true;
        error = '';
        errorFix = null;
        draw(false);
        say(t('engine.act.tool.checking'));
        void session.check().then(r => {
          checking = false;
          if (!r.ok) {
            fail(r.error);
            return;
          }
          out('event', { name: 'tool.check', data: { passed: r.value.passed } });
          out('result', { score: r.value.score, passed: r.value.passed, detail: r.value.detail });
          saveState();
          draw(false);
          // the verdict's heading takes the focus, so a screen reader reads it: the live region adds only the score (review 2
          // U17: never the verdict twice); a learner who left the check meanwhile (the ⋮ menu) hears the whole verdict
          const head = view.kind === 'check' && !menuOpen ? fs?.querySelector<HTMLElement>(`#tt-v-${task.id}`) : null;
          if (head) {
            head.focus();
            say(scoreWords(t, num, r.value));
          } else say(verdictWords(t, num, r.value));
        });
      });
      main.append(h('div', { class: 'tt-acts' }, go2));
      const eb = errorBox();
      if (eb) main.append(eb);
      // the last result while a check runs, or beside an error: dimmed and named as the earlier one, so the screen never shows two
      // diagnoses as if they were one (review 2 U3)
      const stale = !!st.last && (checking || !!error);
      const res = h('div', { class: 'tt-live' + (stale ? ' stale' : '') });
      if (stale) res.setAttribute('aria-busy', String(checking));
      if (st.last && stale)
        res.append(
          h(
            'p',
            { class: 'tt-stale' },
            icon(document, checking ? 'refresh' : 'clock'),
            t(checking ? 'engine.act.tool.staleChecking' : 'engine.act.tool.staleError', { time: at(st.last.at) }),
          ),
        );
      if (st.last) {
        res.append(
          resultList(t, num, st.last, gradedChecks(task, env()), label, {
            at: at(st.last.at),
            where: whereWords(),
            hintsUsed: Object.values(st.hints).reduce((a, b) => a + b, 0),
            attempts: st.attempts,
            // what a failed condition wants shows only after a hint of a step that closes it (the owner's pick, 2026-12-24)
            wantShown: id => task.steps.some(s => s.checks.includes(id) && (st.hints[s.id] ?? 0) > 0),
            ...(st.last.partial ? { partial: st.last.partial } : {}),
            ...(st.last.packDiffers ? { outdated: true } : {}),
            ...(manageTools
              ? {
                  manage: () => {
                    shut();
                    manageTools(task.tool);
                  },
                }
              : {}),
            ...(stale ? {} : { headingId: `tt-v-${task.id}` }),
          }),
        );
      }
      main.append(res);
      const back = btn(t('engine.act.tool.back'), {
        cls: 'ghost',
        ico: 'back',
        on: () => {
          go({ kind: 'step', i: task.steps.length - 1 });
        },
      });
      back.dataset.k = 'back';
      const toLesson = btn(t('engine.act.tool.backToLesson'), { on: shut });
      toLesson.dataset.k = 'lesson';
      foot.append(back, toLesson);
    };

    const drawLink = (main: HTMLElement, foot: HTMLElement, replace: boolean): void => {
      if (!links) return;
      main.append(
        h('h3', { tabindex: '-1', class: 'tt-sr' }, t('engine.act.tool.link.title', { tool: name })),
        linkHelper({
          t,
          links,
          tool: task.tool,
          settingsWhere: t('engine.act.tool.link.settingsWhere'),
          ...(replace ? { start: 2 as const } : {}),
          onLinked: info => {
            linkInfo = info;
            say(t('engine.act.tool.set.nowLinked', { tool: name }));
            go(replace ? { kind: 'check' } : { kind: 'step', i: Math.min(session.state().step, task.steps.length - 1) });
          },
        }),
      );
      if (asksPlace(task) && subject) {
        const sw = h('button', { type: 'button', class: 'tt-lnk' }, t('engine.act.tool.useEmulator'));
        sw.addEventListener('click', () => {
          links.setPlace(subject, task.tool, 'emulator');
          session.choose(environmentFor(task, 'emulator'));
          saveState();
          go({ kind: 'step', i: 0 });
        });
        foot.append(sw);
      }
      foot.append(btn(t('engine.act.tool.backToLesson'), { cls: 'ghost', on: shut }));
    };

    const drawPlace = (main: HTMLElement, foot: HTMLElement): void => {
      if (!links || !subject) return;
      const c = courseTasks(host.items(), task.tool, typeof init.locale === 'string' ? init.locale : null);
      // the AWS question has two answers; a course's computer choice (docs/adr/078) is asked by the screens of mockup M5
      const had = place();
      pick = had === 'account' ? 'account' : 'emulator';
      const group = h('div', { class: 'tt-pick', role: 'radiogroup', 'aria-labelledby': `tt-pq-${task.id}` });
      const card2 = (value: 'emulator' | 'account', head: (string | Node)[], lines: (string | Node | null)[]): HTMLElement => {
        const input = h('input', { type: 'radio', name: `tt-place-${task.id}`, value, class: 'tt-sr' });
        input.checked = pick === value;
        const lab = h(
          'label',
          { class: 'tt-pc' + (pick === value ? ' on' : '') },
          input,
          h('span', { class: 'h' }, h('span', { class: 'radio', 'aria-hidden': 'true' }), ...head),
          h('ul', {}, ...lines.filter(Boolean).map(l => h('li', {}, l as string | Node))),
        );
        input.addEventListener('change', () => {
          pick = value;
          for (const x of group.querySelectorAll('.tt-pc')) x.classList.toggle('on', x === lab);
        });
        return lab;
      };
      const costs = c.costs.length
        ? h(
            'details',
            { class: 'tt-fold' },
            h('summary', {}, icon(document, 'chev', 'chev'), t('engine.act.tool.place.costs', { n: c.costs.length })),
            h('ul', {}, ...c.costs.map(x => h('li', {}, h('b', {}, x.title), ': ', x.note))),
          )
        : null;
      group.append(
        card2(
          'emulator',
          [icon(document, 'server'), t('engine.act.tool.place.emulator'), chip(t('engine.act.tool.place.recommended'), { cls: 'c' })],
          [
            t('engine.act.tool.place.free'),
            t('engine.act.tool.place.full', { n: c.full, total: c.total }),
            c.watched ? t('engine.act.tool.place.watched', { n: c.watched }) : null,
          ],
        ),
        card2(
          'account',
          [icon(document, 'cloud'), t('engine.act.tool.place.account', { tool: name })],
          [
            t('engine.act.tool.place.all', { total: c.total }),
            c.costs.length ? t('engine.act.tool.place.mayCost') : t('engine.act.tool.place.noCostNotes'),
            t('engine.act.tool.place.key'),
          ],
        ),
      );
      main.append(
        h('p', { class: 'tt-ctx' }, t('engine.act.tool.place.course')),
        h('h3', { tabindex: '-1', id: `tt-pq-${task.id}` }, t('engine.act.tool.place.question', { tool: name })),
        group,
        costs ?? '',
      );
      const cont = btn(t('engine.act.tool.place.continue'), { cls: 'pri' });
      cont.append(icon(document, 'next'));
      cont.addEventListener('click', () => {
        links.setPlace(subject, task.tool, pick);
        session.choose(environmentFor(task, pick));
        saveState();
        readLink();
        go(firstView());
        prepareHere();
      });
      foot.append(h('span', { class: 'tt-ctx grow' }, t('engine.act.tool.place.later')), cont);
    };

    /** M5 A: where this course's tasks run, this computer (Recommended, once the Helper is paired) or our server */
    const drawWhere = (main: HTMLElement, foot: HTMLElement): void => {
      if (!links || !subject) return;
      const r = localHelper?.state() ?? null;
      const paired = r?.status.state === 'paired';
      const prog = r?.programs.find(p => p.found && TOOL_CATALOG[task.tool]?.local?.programs.includes(p.id));
      const had = place();
      let pickW: 'computer' | 'server' = had === 'computer' || had === 'server' ? had : paired ? 'computer' : 'server';
      if (!paired) pickW = 'server';
      const group = h('div', { class: 'tt-pick', role: 'radiogroup', 'aria-labelledby': `tt-pq-${task.id}` });
      const card3 = (value: 'computer' | 'server', head: (string | Node)[], line: string, off: boolean): HTMLElement => {
        const input = h('input', { type: 'radio', name: `tt-place-${task.id}`, value, class: 'tt-sr' });
        input.checked = pickW === value;
        input.disabled = off;
        const lab = h(
          'label',
          { class: 'tt-pc' + (pickW === value ? ' on' : '') + (off ? ' dis' : ''), 'data-k': `where-${value}` },
          input,
          h('span', { class: 'h' }, h('span', { class: 'radio', 'aria-hidden': 'true' }), ...head),
          h('ul', {}, h('li', {}, line)),
        );
        input.addEventListener('change', () => {
          pickW = value;
          for (const x of group.querySelectorAll('.tt-pc')) x.classList.toggle('on', x === lab);
        });
        return lab;
      };
      group.append(
        card3(
          'computer',
          [icon(document, 'laptop'), t('engine.act.tool.local.where.computer'), chip(t('engine.act.tool.place.recommended'), { cls: 'c' })],
          !paired
            ? t('engine.act.tool.local.where.computerSetup')
            : prog
              ? t('engine.act.tool.local.where.computerOk', { program: name, version: prog.version ?? '' })
              : t('engine.act.tool.local.where.computerNoProgram', { program: name }),
          !paired,
        ),
        card3(
          'server',
          [icon(document, 'server'), t('engine.act.tool.local.where.server')],
          t('engine.act.tool.local.where.serverText', { program: name }),
          false,
        ),
      );
      main.append(
        h('p', { class: 'tt-ctx' }, t('engine.act.tool.place.course')),
        h('h3', { tabindex: '-1', id: `tt-pq-${task.id}` }, t('engine.act.tool.local.where.question', { program: name })),
        group,
      );
      const cont = btn(t('engine.act.tool.place.continue'), { cls: 'pri' });
      cont.dataset.k = 'where-go';
      cont.append(icon(document, 'next'));
      cont.addEventListener('click', () => {
        moveTo(pickW);
      });
      foot.append(h('span', { class: 'tt-ctx grow' }, t('engine.act.tool.local.where.lead')), cont);
      // a fresh reading of the Helper (never asking the browser): the first card says what it finds
      if (localHelper && !r)
        void localHelper.refresh().then(
          () => {
            if (fs && view.kind === 'place') draw(false);
          },
          () => undefined,
        );
    };

    drawCard();
    out('ready', { protocols: [1] });
    return {
      send: () => undefined,
      close: () => {
        closed = true;
        unmount();
        card.remove();
      },
    };
  }

  return {
    id: RUNTIME,
    version: 1,
    mount,
    autoHeight: true,
    available: () => !!host.tools,
    unavailable: () => (host.tools ? null : 'engine.act.tool.noTools'),
    failText: (code): FailText | null =>
      code === 'noTools'
        ? { text: host.t('engine.act.tool.noTools'), restart: false }
        : code === 'invalid'
          ? { text: host.t('engine.act.tool.cannotCheck'), restart: false }
          : null,
  };
}

/** keeps Tab inside the full-screen task */
function trap(root: HTMLElement, e: KeyboardEvent): void {
  const f = [
    ...root.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex="0"], summary, select'),
  ].filter(x => x.offsetParent !== null || x === document.activeElement);
  const first = f[0],
    last = f[f.length - 1];
  if (!first || !last) return;
  if (!root.contains(document.activeElement)) {
    // the focus fell out of the task (onto the page): back to its first control
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** the module the registry loads (src/runtimes/plugins.ts) */
const toolTaskModule: RuntimeModule = { create: host => createToolTaskRuntime(host) };
export default toolTaskModule;
