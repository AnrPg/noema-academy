/* tool-task@1 in the app (docs/TOOL_TASKS.md, docs/adr/057-tool-tasks.md): the learner works in the REAL software (AWS first) and
   Noema watches through a Tool adapter. This is the runtime's skeleton: the session (session.ts) does the work, and the view below
   is the plainest one that lets the session be tried (goal, where to work, the steps, Hint, Check, the result). The screens come
   with the owner's picks of the mockups and replace this view; the runtime stays opt-in (config.js
   NOEMA_CONFIG.activities["tool-task@1"] = true) until then. The result is reported like code@1's ({score, passed, detail}), and a
   sim exercise grades it with {"mode": "reported"}. Nothing here asks an AI or runs the learner's or the author's code. */
import type { NoemaError } from '../../kernel/errors.ts';
import type { ToolEnvironment } from '../../contracts/tool-task.ts';
import type { ActivityRuntime, FailText, MountContext, RuntimeHost, RuntimeModule, RuntimePort } from '../types.ts';
import { createTaskSession, readTask } from './session.ts';

export const RUNTIME = 'tool-task@1';
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the words of an error the tool gave (keys of i18n/engine: engine.act.tool.*) */
export const ERROR_WORDS: Readonly<Record<string, string>> = {
  'tool.unreachable': 'engine.act.tool.unreachable',
  'tool.denied': 'engine.act.tool.denied',
  'tool.credential_missing': 'engine.act.tool.credentialMissing',
};
const ENV_WORDS: Readonly<Record<ToolEnvironment, string>> = {
  localstack: 'engine.act.tool.env.localstack',
  real: 'engine.act.tool.env.real',
  'free-account': 'engine.act.tool.env.freeAccount',
};

export function createToolTaskRuntime(host: RuntimeHost): ActivityRuntime {
  function mount(box: HTMLElement, ctx: MountContext): RuntimePort {
    const tools = host.tools;
    const task = readTask(ctx.act);
    let closed = false;
    if (!tools || !task) {
      ctx.onFail(tools ? 'invalid' : 'noTools');
      return { send: () => undefined, close: () => undefined };
    }
    const init = (ctx.init ?? {}) as Obj;
    const T = isObj(init.strings) ? init.strings : {};
    const tt = (k: string | null): string => (k && Object.prototype.hasOwnProperty.call(T, k) ? String(T[k]) : '');
    const out = (type: string, payload?: Obj): void => {
      if (!closed) ctx.onMessage(host.message(type, payload));
    };
    const session = createTaskSession(task, tools, init.state);
    const doc = box.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => {
      const e = doc.createElement(tag);
      e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const root = el('div', 'tt');
    const goal = el('p', 'tt-goal', tt(task.goal));
    const where = el('select', 'tt-env');
    where.setAttribute('aria-label', host.t('engine.act.tool.where'));
    for (const e of task.environments) {
      const o = el('option', '', host.t(ENV_WORDS[e]));
      o.value = e;
      where.append(o);
    }
    const steps = el('ol', 'tt-steps');
    const notice = el('p', 'tt-notice');
    const hintBox = el('div', 'tt-hints');
    const bar = el('div', 'tt-bar');
    const hint = el('button', 'tt-hint', host.t('engine.act.tool.hint'));
    const check = el('button', 'tt-check', host.t('engine.act.tool.check'));
    hint.type = check.type = 'button';
    const status = el('p', 'tt-status');
    status.setAttribute('role', 'status');
    bar.append(hint, check);
    root.append(goal, where, steps, notice, hintBox, bar, status);
    box.append(root);

    const draw = (): void => {
      const st = session.state();
      where.value = st.environment;
      steps.replaceChildren(
        ...task.steps.map((s, i) => {
          const li = el('li', 'tt-step' + (st.closed.includes(s.id) ? ' done' : i === st.step ? ' now' : ''), tt(s.text));
          if (i === st.step) li.setAttribute('aria-current', 'step');
          return li;
        }),
      );
      const n = session.notice();
      notice.textContent = n ? [host.t('engine.act.tool.needsAccount'), tt(n.costNote)].filter(Boolean).join(' ') : '';
      if (st.last) {
        const held = st.last.results.filter(r => r.ok).length;
        status.textContent = host.t('engine.act.tool.held', { n: held, total: st.last.results.length });
      }
    };
    const fail = (e: NoemaError): void => {
      // an account's service, not LocalStack, did not answer; a workspace address that is not the tool's own
      const words =
        e.code === 'tool.unreachable' && session.state().environment !== 'localstack'
          ? 'engine.act.tool.unreachableAccount'
          : e.code === 'input.invalid' && e.params.rule === 'tool.host'
            ? 'engine.act.tool.hostRefused'
            : ERROR_WORDS[e.code];
      status.textContent = host.t(words ?? 'engine.act.tool.cannotCheck');
      host.warn('[tool-task]', e.code, e.message);
    };
    where.addEventListener('change', () => {
      if (session.choose(where.value as ToolEnvironment))
        out('state', { version: Number(ctx.act.stateVersion) || 1, data: session.save() });
      draw();
    });
    hint.addEventListener('click', () => {
      const h = session.hint();
      if (h) hintBox.append(el('p', 'tt-hint-text', tt(h)));
      out('state', { version: Number(ctx.act.stateVersion) || 1, data: session.save() });
    });
    check.addEventListener('click', () => {
      check.disabled = true;
      void session.check().then(r => {
        check.disabled = false;
        if (!r.ok) {
          fail(r.error);
          return;
        }
        out('event', { name: 'tool.check', data: { passed: r.value.passed } });
        out('result', { score: r.value.score, passed: r.value.passed, detail: r.value.detail });
        out('state', { version: Number(ctx.act.stateVersion) || 1, data: session.save() });
        draw();
      });
    });
    draw();
    // the starting state, where Noema may make it (LocalStack); a failure is shown and the task can still be checked
    if (!session.state().receipt && task.prepare)
      void session.prepare().then(r => {
        if (!r.ok) fail(r.error);
        else out('state', { version: Number(ctx.act.stateVersion) || 1, data: session.save() });
      });
    out('ready', { protocols: [1] });
    return {
      send: () => undefined,
      close: () => {
        closed = true;
        root.remove();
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

/** the module the registry loads (src/runtimes/plugins.ts) */
const toolTaskModule: RuntimeModule = { create: host => createToolTaskRuntime(host) };
export default toolTaskModule;
