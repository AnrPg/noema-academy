/* tool-task@1 in the app (docs/TOOL_TASKS.md, docs/adr/057-tool-tasks.md): the learner works in the REAL software (AWS first) and
   Noema watches through a Tool adapter. The screens follow the owner's picks of the mockups (2026-12-24):
     1 C  a card in the lesson; "Start task" opens the task in full screen: one step at a time, a rail of the steps (down the left on
          a wide screen, across the top on a phone) with Check as its last stop, hints (each × 0.85, the score's maths in a tooltip)
          and Back to the lesson;
     2 C  the first time a tool needs the learner's own account, a two-step helper inside the task (get the key, then paste and
          test); afterwards ⋮ › Linked tools opens Settings › Data and sync › Linked tools (link.ts, settings.ts);
     3 B  for AWS, where the course's tasks run (LocalStack or my AWS) is asked once per subject (course.ts), shown as a chip, and
          changed from ⋮ or Settings; on LocalStack the steps that need a real account are watched (their text and the result to
          expect, out of the score: session.ts watchedSteps);
     4 A  the result: the list of conditions, ✓/✗ with "found … · want …", the API call in a tooltip, a score bar, a dot per
          attempt (result.ts).
   The session (session.ts) does the work; the result is reported like code@1's ({score, passed, detail}) and a sim exercise grades
   it with {"mode": "reported"}. Nothing here asks an AI or runs the learner's or the author's code. The runtime stays opt-in
   (config.js NOEMA_CONFIG.activities["tool-task@1"] = true) until the owner accepts these screens. */
import type { NoemaError } from '../../kernel/errors.ts';
import { TOOL_CATALOG, type Assertion, type ToolEnvironment } from '../../contracts/tool-task.ts';
import type { ToolLinks } from '../../ports/tool.ts';
import type { ActivityRuntime, FailText, MountContext, RuntimeHost, RuntimeModule, RuntimePort } from '../types.ts';
import { h } from '../dom.ts';
import { asksPlace, courseTasks, environmentFor } from './course.ts';
import { icon } from './icons.ts';
import { btn, chip, spinner, tile, toolName, tooltips, type T } from './kit.ts';
import { linkError, linkHelper } from './link.ts';
import { resultList } from './result.ts';
import { createTaskSession, gradedChecks, readTask } from './session.ts';

export const RUNTIME = 'tool-task@1';
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the words of an error the tool gave (keys of i18n/engine: engine.act.tool.*) */
export const ERROR_WORDS: Readonly<Record<string, string>> = {
  'tool.unreachable': 'engine.act.tool.unreachable',
  'tool.denied': 'engine.act.tool.denied',
  'tool.credential_missing': 'engine.act.tool.credentialMissing',
};
/** the chip of where the learner works */
const ENV_CHIP: Readonly<Record<ToolEnvironment, string>> = {
  localstack: 'engine.act.tool.chip.localstack',
  real: 'engine.act.tool.chip.account',
  'free-account': 'engine.act.tool.chip.freeAccount',
};

/** the place in the full-screen task */
type View =
  { readonly kind: 'place' } | { readonly kind: 'link' } | { readonly kind: 'step'; readonly i: number } | { readonly kind: 'check' };

export function createToolTaskRuntime(host: RuntimeHost): ActivityRuntime {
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
    const session = createTaskSession(task, tools, init.state);
    const subject = host.subject?.() ?? null;
    const name = toolName(task.tool);
    const title = tt(task.title) || ctx.title || tt(task.goal);
    const desc = TOOL_CATALOG[task.tool];
    const whereOf = (e: ToolEnvironment) => desc?.environments.find(x => x.id === e);
    /** the course's choice, when the task asks it */
    const place = () => (subject && links && asksPlace(task) ? links.place(subject, task.tool) : null);
    if (asksPlace(task) && place()) session.choose(environmentFor(task, place()));
    const env = (): ToolEnvironment => session.state().environment;
    const needsLink = (): boolean => {
      const e = whereOf(env());
      return !!e && e.where === 'api' && e.credential && !!links && !links.has(task.tool);
    };
    const whereWords = (): string =>
      env() === 'localstack' ? t('engine.act.tool.whereLocalstack') : t('engine.act.tool.whereAccount', { tool: name });
    const label = (key: string | null, a: Assertion | undefined): string => tt(key) || a?.path || '';
    let lastAt = '';
    let error = '';

    /* ---------- the card in the lesson ---------- */
    const card = h('section', { class: 'tt-card', 'aria-label': title });
    box.append(card);
    let startBtn: HTMLButtonElement | null = null;
    const envChip = (): HTMLElement => {
      const e = env();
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
        asksPlace(task) && !place() ? null : envChip(),
      );
      const last = st.last
        ? h(
            'p',
            { class: 'tt-lastline' },
            h('span', { class: 'tt-dot ' + (st.last.passed ? 'ok' : 'bad') }, icon(document, st.last.passed ? 'check' : 'x')),
            st.last.passed
              ? t('engine.act.tool.allPass')
              : t('engine.act.tool.somePass', { n: st.last.results.filter(r => r.ok).length, total: st.last.results.length }),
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
    let pick: 'emulator' | 'account' = 'emulator';
    const firstView = (): View =>
      asksPlace(task) && !place() && subject && links
        ? { kind: 'place' }
        : needsLink()
          ? { kind: 'link' }
          : { kind: 'step', i: Math.min(session.state().step, task.steps.length - 1) };
    const open = (): void => {
      if (fs) return;
      view = firstView();
      fs = h('div', { class: 'tt-fs', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `tt-t-${task.id}` });
      fs.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !(e.target instanceof HTMLElement && e.target.closest('.tt-menu'))) {
          e.preventDefault();
          shut();
        } else if (e.key === 'Tab' && fs) trap(fs, e);
      });
      (box.ownerDocument.body as HTMLElement | null)?.append(fs);
      box.ownerDocument.documentElement.classList.add('tt-open');
      dropTips = tooltips(fs);
      draw(true);
      // the starting state, where Noema may make it (LocalStack); a failure is shown and the task can still be checked
      if (!session.state().receipt && task.prepare && whereOf(env())?.where === 'device')
        void session.prepare().then(r => {
          if (!r.ok) fail(r.error);
          else saveState();
        });
    };
    const shut = (): void => {
      if (!fs) return;
      dropTips?.();
      fs.remove();
      fs = null;
      box.ownerDocument.documentElement.classList.remove('tt-open');
      drawCard();
      startBtn?.focus();
    };
    const go = (v: View): void => {
      view = v;
      error = '';
      draw(true);
    };
    const fail = (e: NoemaError): void => {
      // an account's service, not LocalStack, did not answer; a workspace address that is not the tool's own
      const words =
        e.code === 'tool.unreachable' && env() !== 'localstack'
          ? 'engine.act.tool.unreachableAccount'
          : e.code === 'tool.unreachable'
            ? null
            : e.code === 'input.invalid' && e.params.rule === 'tool.host'
              ? 'engine.act.tool.hostRefused'
              : e.code === 'input.constraint' && e.params.rule === 'watched'
                ? 'engine.act.tool.allWatched'
                : (ERROR_WORDS[e.code] ?? null);
      error =
        e.code === 'tool.unreachable' && env() === 'localstack'
          ? t('engine.act.tool.unreachableAt', { url: links?.localstack() ?? 'http://localhost:4566' })
          : words
            ? t(words)
            : e.code === 'dependency.unavailable' || e.code === 'auth.not_signed_in'
              ? linkError(t, e)
              : t('engine.act.tool.cannotCheck');
      host.warn('[tool-task]', e.code);
      if (fs) draw(false);
    };

    /** the ⋮ menu of the task */
    const menu = (): HTMLElement => {
      const wrap = h('div', { class: 'tt-menuwrap' });
      const b = btn(t('engine.act.tool.more'), { cls: 'ghost', ico: 'dots', iconOnly: true });
      b.setAttribute('aria-haspopup', 'menu');
      b.setAttribute('aria-expanded', 'false');
      const list = h('div', { class: 'tt-menu', role: 'menu', hidden: true });
      const item = (words: string, ico: string, run: () => void): HTMLButtonElement => {
        const i = h('button', { type: 'button', role: 'menuitem', class: 'tt-mi' }, icon(document, ico), words);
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
      if (links?.manage) {
        const l = links;
        list.append(
          item(t('engine.act.tool.manage'), 'gear', () => {
            shut();
            l.manage?.(task.tool);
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
      const close = (): void => {
        list.hidden = true;
        b.setAttribute('aria-expanded', 'false');
      };
      b.addEventListener('click', () => {
        list.hidden = !list.hidden;
        b.setAttribute('aria-expanded', String(!list.hidden));
        if (!list.hidden) list.querySelector<HTMLElement>('[role=menuitem]')?.focus();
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
        if (!(e.relatedTarget instanceof Node && wrap.contains(e.relatedTarget))) close();
      });
      wrap.append(b, list);
      if (!list.childElementCount) return h('span');
      return wrap;
    };

    const draw = (moveFocus: boolean): void => {
      if (!fs) return;
      const st = session.state();
      const n = task.steps.length;
      const top = h(
        'div',
        { class: 'tt-fs-top' },
        tile(task.tool),
        h('h2', { class: 't', id: `tt-t-${task.id}` }, title),
        view.kind === 'place' ? null : envChip(),
        menu(),
        btn(t('engine.act.tool.backToLesson'), { cls: 'ghost', ico: 'close', iconOnly: true, on: shut }),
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
            { type: 'button', class: (on ? 'on ' : '') + (done ? 'done' : watched ? 'watch' : '') },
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
          { type: 'button', class: (on ? 'on ' : '') + (allOk ? 'done' : '') },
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
      if (view.kind === 'place') drawPlace(main, foot);
      else if (view.kind === 'link') drawLink(main, foot);
      else if (view.kind === 'step') drawStep(main, foot, view.i);
      else drawCheck(main, foot);
      fs.className = 'tt-fs' + (railHidden ? ' norail' : '');
      const tips = [...fs.querySelectorAll<HTMLElement>('.tt-tip')];
      for (const x of tips) x.hidden = true;
      fs.replaceChildren(top, railHidden ? '' : rail, main, foot, ...tips);
      if (moveFocus) (main.querySelector<HTMLElement>('h3') ?? main).focus();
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
        const hint = btn(t('engine.act.tool.hint'), {
          cls: 'ghost sm',
          ico: 'bulb',
          tip: t('engine.act.tool.hintTip', { n: hintsLeft }),
        });
        hint.disabled = hintsLeft <= 0;
        hint.addEventListener('click', () => {
          const k = session.hint(i);
          if (k) {
            saveState();
            draw(false);
            fs?.querySelector<HTMLElement>('.tt-hint:last-child')?.setAttribute('tabindex', '-1');
            fs?.querySelector<HTMLElement>('.tt-main .tt-hint:last-child')?.focus();
          }
        });
        main.append(h('div', { class: 'tt-acts' }, hint));
      }
      if (i === 0) main.append(h('p', { class: 'tt-goalnote' }, t('engine.act.tool.goal', { goal: tt(task.goal) })));
      if (error) main.append(h('p', { class: 'tt-err', role: 'alert' }, error));
      const back = btn(t('engine.act.tool.back'), {
        cls: 'ghost',
        ico: 'back',
        on: () => {
          go({ kind: 'step', i: Math.max(0, i - 1) });
        },
      });
      back.disabled = i === 0;
      const next = btn(t(i + 1 < n ? 'engine.act.tool.next' : 'engine.act.tool.toCheck'), {
        on: () => {
          go(i + 1 < n ? { kind: 'step', i: i + 1 } : { kind: 'check' });
        },
      });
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
      const go2 = btn(t(st.last ? 'engine.act.tool.checkAgain' : 'engine.act.tool.check'), {
        cls: 'pri',
        ico: st.last ? 'refresh' : 'check',
        tip: t('engine.act.tool.checkTip', { where: whereWords() }),
      });
      if (checking) {
        go2.disabled = true;
        go2.replaceChildren(spinner(), t('engine.act.tool.checking'));
      }
      go2.addEventListener('click', () => {
        if (checking) return;
        checking = true;
        error = '';
        draw(false);
        void session.check().then(r => {
          checking = false;
          if (!r.ok) {
            fail(r.error);
            return;
          }
          const d = new Date(host.now());
          lastAt = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          out('event', { name: 'tool.check', data: { passed: r.value.passed } });
          out('result', { score: r.value.score, passed: r.value.passed, detail: r.value.detail });
          saveState();
          draw(false);
          fs?.querySelector<HTMLElement>('.tt-live')?.focus();
        });
      });
      main.append(h('div', { class: 'tt-acts' }, go2));
      if (error) main.append(h('p', { class: 'tt-err', role: 'alert' }, error));
      const live = h('div', { class: 'tt-live', 'aria-live': 'polite', tabindex: '-1' });
      if (st.last)
        live.append(
          resultList(t, num, st.last, gradedChecks(task, env()), label, {
            at: lastAt || '—',
            where: whereWords(),
            hintsUsed: Object.values(st.hints).reduce((a, b) => a + b, 0),
            attempts: st.attempts,
          }),
        );
      main.append(live);
      const back = btn(t('engine.act.tool.back'), {
        cls: 'ghost',
        ico: 'back',
        on: () => {
          go({ kind: 'step', i: task.steps.length - 1 });
        },
      });
      foot.append(back, btn(t('engine.act.tool.backToLesson'), { on: shut }));
    };

    const drawLink = (main: HTMLElement, foot: HTMLElement): void => {
      if (!links) return;
      main.append(
        h('h3', { tabindex: '-1', class: 'tt-sr' }, t('engine.act.tool.link.title', { tool: name })),
        linkHelper({
          t,
          links,
          tool: task.tool,
          settingsWhere: t('engine.act.tool.link.settingsWhere'),
          onLinked: () => {
            go({ kind: 'step', i: Math.min(session.state().step, task.steps.length - 1) });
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
      pick = place() ?? 'emulator';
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
        go(firstView());
        if (!session.state().receipt && task.prepare && whereOf(env())?.where === 'device')
          void session.prepare().then(r => {
            if (r.ok) saveState();
          });
      });
      foot.append(h('span', { class: 'tt-ctx grow' }, t('engine.act.tool.place.later')), cont);
    };

    drawCard();
    out('ready', { protocols: [1] });
    return {
      send: () => undefined,
      close: () => {
        closed = true;
        if (fs) {
          dropTips?.();
          fs.remove();
          fs = null;
          box.ownerDocument.documentElement.classList.remove('tt-open');
        }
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
  if (e.shiftKey && document.activeElement === first) {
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
