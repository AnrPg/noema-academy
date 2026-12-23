/* code@1 in the app: the coding activity (docs/INTERACTIVE_CODE.md, docs/adr/052-code-activities.md). The learner reads the task,
   edits the starter files, runs the program (what it prints, its errors with their line; SQL: the result tables) and runs the tests.
   Hidden tests show only whether they passed. "Run tests" reports the result (score = the weight of the tests that pass, passed = all
   pass), which a sim exercise with grade {"mode": "reported"} grades on Check. The learner's files are saved as the activity's state.
   Where the code runs is a runner of the port (types.ts): sandbox.ts (JavaScript, TypeScript, SQL) or python.ts (Python). Nothing
   here asks an AI: the tests decide. */
import { createPyService } from '../py-module/runner.ts';
import type { ActivityRuntime, FailText, MountContext, RuntimeHost, RuntimeModule, RuntimePort } from '../types.ts';
import { createPythonRunner } from './python.ts';
import { createSandboxRunner } from './sandbox.ts';
import type { CodeError, CodeJob, CodeRunner, CodeRunResult, CodeTest } from './types.ts';

export const RUNTIME = 'code@1';
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const strMap = (v: unknown): Record<string, string> =>
  isObj(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
const INDENT: Readonly<Record<string, string>> = { python: '    ', javascript: '  ', typescript: '  ', sql: '  ' };

interface Test extends CodeTest {
  readonly label: string;
  readonly weight: number;
  readonly hidden: boolean;
}

/** the runtime code@1 for one host */
export function createCodeRuntime(host: RuntimeHost): ActivityRuntime {
  let py: ReturnType<typeof createPyService> | null = null;
  const pyService = (): ReturnType<typeof createPyService> => (py = py ?? createPyService(host));

  function mount(box: HTMLElement, ctx: MountContext): RuntimePort {
    const { act } = ctx;
    const init = (ctx.init ?? {}) as Obj;
    const T = isObj(init.strings) ? init.strings : {};
    const tt = (k: unknown): string => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(T, k) ? String(T[k]) : '');
    const out = (type: string, payload?: Obj): void => {
      ctx.onMessage(host.message(type, payload));
    };
    const lang = typeof act.language === 'string' ? act.language : '';
    const starter = strMap(act.files);
    const entry = typeof act.entry === 'string' ? act.entry.slice(act.entry.lastIndexOf('/') + 1) : '';
    const readonly = new Set(Array.isArray(act.readonly) ? act.readonly.filter((x): x is string => typeof x === 'string') : []);
    const solution = strMap(act.solution);
    const tests: Test[] = (Array.isArray(act.tests) ? act.tests : []).filter(isObj).map(t => ({
      label: typeof t.label === 'string' ? t.label : '',
      weight: typeof t.weight === 'number' && t.weight > 0 ? t.weight : 1,
      hidden: t.hidden === true,
      ...(typeof t.code === 'string' ? { code: t.code } : {}),
      ...(typeof t.stdin === 'string' ? { stdin: t.stdin } : {}),
      ...(typeof t.output === 'string' ? { output: t.output } : {}),
      ...(typeof t.match === 'string' ? { match: t.match } : {}),
      ...(Array.isArray(t.rows) ? { rows: t.rows as NonNullable<CodeTest['rows']> } : {}),
      ...(Array.isArray(t.columns) ? { columns: t.columns as string[] } : {}),
      ...(typeof t.ordered === 'boolean' ? { ordered: t.ordered } : {}),
      ...(typeof t.query === 'string' ? { query: t.query } : {}),
    }));
    const timeMs = Math.max(500, Math.min(Number(act.timeMs) || 5000, 10000));
    const sqlSetup = isObj(act.sql) && typeof act.sql.setup === 'string' ? act.sql.setup : '';

    // the learner's files: the saved state, else the starter files
    const st = isObj(init.state) ? init.state : null;
    const saved = st && isObj(st.data) ? strMap(st.data.files) : {};
    const files: Record<string, string> = { ...starter };
    for (const n of Object.keys(starter)) if (!readonly.has(n) && typeof saved[n] === 'string') files[n] = saved[n];
    let current = entry,
      closed = false,
      busy = false,
      runner: CodeRunner | null = null,
      saveT: ReturnType<typeof setTimeout> | undefined,
      revealed = false;

    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    const button = (text: string, cls: string, f: () => void): HTMLButtonElement => {
      const b = el('button', 'btn small ' + cls, text);
      b.type = 'button';
      b.addEventListener('click', f);
      return b;
    };

    const root = el('div', 'code-act');
    root.setAttribute('lang', typeof init.locale === 'string' ? init.locale : 'en');
    const title = tt(act.title);
    if (title) root.append(el('h4', 'code-title', title));
    const task = tt(act.task);
    if (task) root.append(el('p', 'code-task', task));
    const status = el('div', 'code-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.hidden = true;

    // the files: tabs when there are several
    const names = Object.keys(starter).sort((a, b) => (a === entry ? -1 : b === entry ? 1 : a.localeCompare(b)));
    const tabs = el('div', 'code-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', host.t('engine.act.code.files'));
    const tabOf: Record<string, HTMLButtonElement> = {};
    for (const n of names) {
      const b = el('button', 'code-tab', n);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      if (readonly.has(n)) b.title = host.t('engine.act.code.readonly');
      b.addEventListener('click', () => {
        show(n);
      });
      tabOf[n] = b;
      tabs.append(b);
    }
    if (names.length > 1 || Object.keys(solution).length) root.append(tabs);

    // the editor: line numbers beside a plain text area (Tab indents, Shift+Tab unindents, Ctrl/Cmd+Enter runs)
    const ed = el('div', 'code-ed');
    const gutter = el('pre', 'code-gutter');
    gutter.setAttribute('aria-hidden', 'true');
    const area = el('textarea', 'code-area');
    area.spellcheck = false;
    area.setAttribute('autocapitalize', 'off');
    area.setAttribute('autocomplete', 'off');
    area.setAttribute('autocorrect', 'off');
    area.wrap = 'off';
    ed.append(gutter, area);
    root.append(ed);
    const lines = (): void => {
      const n = area.value.split('\n').length;
      gutter.textContent = Array.from({ length: n }, (_, i) => String(i + 1)).join('\n');
      area.rows = Math.max(6, Math.min(n + 1, 28));
    };
    area.addEventListener('scroll', () => {
      gutter.scrollTop = area.scrollTop;
    });
    area.addEventListener('input', () => {
      if (current === '\u0000answer' || readonly.has(current)) return;
      files[current] = area.value;
      lines();
      saveSoon();
    });
    area.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void go('run');
        return;
      }
      if (e.key !== 'Tab' || area.readOnly || e.altKey || e.ctrlKey || e.metaKey) return;
      // Tab indents the selected lines (Escape first, then Tab, leaves the editor: the area keeps keyboard users free)
      if (escaped) return;
      e.preventDefault();
      const ind = INDENT[lang] ?? '  ',
        v = area.value,
        a = area.selectionStart,
        b = area.selectionEnd;
      const ls = v.lastIndexOf('\n', a - 1) + 1;
      if (a === b && !e.shiftKey) {
        area.setRangeText(ind, a, b, 'end');
      } else {
        const block = v.slice(ls, b);
        const next = e.shiftKey ? block.replace(new RegExp('^' + ind.replace(/ /g, ' ?'), 'gm'), '') : block.replace(/^/gm, ind);
        area.setRangeText(next, ls, b, 'select');
      }
      area.dispatchEvent(new Event('input'));
    });
    let escaped = false;
    area.addEventListener('keyup', e => {
      if (e.key === 'Escape') escaped = true;
      else if (e.key !== 'Tab') escaped = false;
    });
    area.addEventListener('blur', () => {
      escaped = false;
    });

    function show(n: string): void {
      current = n;
      const answer = n === '\u0000answer';
      area.value = answer
        ? Object.entries(solution)
            .map(([f, t]) => (Object.keys(solution).length > 1 ? `# ${f}\n` : '') + t)
            .join('\n')
        : (files[n] ?? '');
      area.readOnly = answer || readonly.has(n);
      area.setAttribute('aria-label', host.t('engine.act.code.editor', { file: answer ? host.t('engine.act.code.answer') : n }));
      for (const [k, b] of Object.entries(tabOf)) {
        b.setAttribute('aria-selected', String(k === n));
        b.classList.toggle('on', k === n);
      }
      lines();
    }

    // the input Run gives the program
    const stdinBox = el('details', 'code-stdin');
    const sum = el('summary', '', host.t('engine.act.code.input'));
    const stdinArea = el('textarea', 'code-area code-in');
    stdinArea.rows = 3;
    stdinArea.spellcheck = false;
    stdinArea.value = typeof act.stdin === 'string' ? act.stdin : '';
    stdinArea.setAttribute('aria-label', host.t('engine.act.code.input'));
    stdinBox.append(sum, stdinArea);

    const bar = el('div', 'code-bar');
    const runB = button(host.t('engine.act.code.run'), 'primary', () => void go('run'));
    runB.title = host.t('engine.act.code.runKey');
    const testB = button(host.t('engine.act.code.runTests'), '', () => void go('test'));
    const resetB = button(host.t('engine.act.code.reset'), 'ghost', () => {
      if (!confirm(host.t('engine.act.code.resetAsk'))) return;
      for (const n of Object.keys(starter)) files[n] = starter[n] ?? '';
      show(current === '\u0000answer' ? entry : current);
      saveSoon();
    });
    runB.dataset.code = 'run';
    testB.dataset.code = 'tests';
    resetB.dataset.code = 'reset';
    bar.append(runB, testB, resetB);
    root.append(bar, status);
    if (lang !== 'sql') root.append(stdinBox);

    const outBox = el('div', 'code-out');
    outBox.setAttribute('aria-live', 'polite');
    outBox.hidden = true;
    const testsBox = el('ol', 'code-tests');
    testsBox.setAttribute('aria-label', host.t('engine.act.code.tests'));
    root.append(outBox, testsBox);
    box.append(root);
    const holder = el('div', 'code-runner');
    root.append(holder);

    // the visible tests are listed from the start, so the learner sees what is asked
    function paintTests(res: CodeRunResult['tests'] | null): void {
      testsBox.replaceChildren();
      let hiddenN = 0;
      tests.forEach((t, i) => {
        const r = res?.[i];
        const li = el('li', 'code-test' + (r ? (r.ok ? ' ok' : ' bad') : ''));
        const mark = el('span', 'code-mark', r ? (r.ok ? '✓' : '✗') : '·');
        mark.setAttribute('aria-hidden', 'true');
        const name = t.hidden ? host.t('engine.act.code.hiddenTest', { n: ++hiddenN }) : tt(t.label) || t.label;
        const text = el('span', 'code-tname', name);
        li.append(mark, text);
        if (r) {
          const sr = el('span', 'sr-only', ' ' + host.t(r.ok ? 'engine.act.code.passed' : 'engine.act.code.failed'));
          li.append(sr);
        }
        if (r && !r.ok && !t.hidden) {
          const why = el('div', 'code-why');
          if (r.error) why.textContent = errText(r.error);
          else if (t.output != null) why.textContent = host.t('engine.act.code.expectedGot', { expected: t.output, got: r.got ?? '' });
          else if (t.rows) why.textContent = host.t('engine.act.code.rowsDiffer');
          else if (t.query != null) why.textContent = host.t('engine.act.code.checkFalse');
          if (why.textContent) li.append(why);
        }
        testsBox.append(li);
      });
    }
    function errText(e: CodeError): string {
      if (e.type === 'Timeout') return host.t('engine.act.code.timeout', { s: host.num(timeMs / 1000) });
      const where =
        e.file && e.line
          ? host.t('engine.act.code.at', { file: e.file, line: host.num(e.line) })
          : (e as CodeError & { inTest?: boolean }).inTest
            ? host.t('engine.act.code.inTest')
            : '';
      return `${e.type}: ${e.message}${where ? ' · ' + where : ''}`;
    }
    function say(text: string): void {
      status.textContent = text;
      status.hidden = !text;
    }
    function paintRun(r: CodeRunResult): void {
      outBox.replaceChildren();
      outBox.hidden = false;
      const add = (cls: string, text: string): void => {
        if (text) outBox.append(el('pre', 'code-stream ' + cls, text));
      };
      add('o', r.stdout);
      add('e', r.stderr);
      for (const tb of r.tables ?? []) {
        const wrap = el('div', 'code-table');
        const table = el('table');
        const head = el('tr');
        for (const c of tb.columns) head.append(el('th', '', c));
        table.append(head);
        for (const row of tb.rows) {
          const tr = el('tr');
          for (const v of row) tr.append(el('td', v == null ? 'null' : '', v == null ? 'NULL' : String(v as string | number)));
          table.append(tr);
        }
        wrap.append(table, el('div', 'code-rows', host.t('engine.act.code.rows', { n: tb.rows.length })));
        outBox.append(wrap);
      }
      for (const png of r.images ?? []) {
        const img = el('img', 'code-fig');
        img.src = 'data:image/png;base64,' + png;
        img.alt = host.t('engine.act.code.figure');
        outBox.append(img);
      }
      if (r.timeout) add('e', host.t('engine.act.code.timeout', { s: host.num(timeMs / 1000) }));
      if (r.error) add('e', errText(r.error));
      if (!outBox.childElementCount) outBox.append(el('p', 'code-none', host.t('engine.act.code.noOutput')));
    }
    function getRunner(): CodeRunner | null {
      if (runner) return runner;
      if (lang === 'python') {
        const P = pyService();
        if (!P.available()) {
          ctx.onFail('unavailable');
          return null;
        }
        runner = createPythonRunner(P, act, holder, p => {
          if (p.phase === 'loading' && p.totalBytes)
            say(host.t('engine.act.py.loading', { done: mb(Number(p.bytes) || 0), total: mb(Number(p.totalBytes)) }));
          else if (p.phase === 'starting' || p.phase === 'loading') say(host.t('engine.act.py.starting'));
          else if (p.phase === 'ready') say('');
        });
      } else runner = createSandboxRunner(host, holder);
      return runner;
    }
    const mb = (n: number): string => host.t('engine.common.sizeMB', { size: host.num(n / 1e6, { maximumFractionDigits: 1 }) });

    async function go(mode: 'run' | 'test'): Promise<void> {
      if (busy || closed) return;
      const R = getRunner();
      if (!R) return;
      busy = true;
      runB.disabled = testB.disabled = true;
      say(host.t(mode === 'run' ? 'engine.act.code.running' : 'engine.act.code.testing'));
      const job: CodeJob = {
        mode,
        language: lang,
        files: { ...files },
        entry,
        stdin: stdinArea.value,
        setup: typeof act.setup === 'string' ? act.setup : '',
        sqlSetup,
        tests,
        timeMs,
      };
      let r: CodeRunResult;
      try {
        r = await R.run(job);
      } catch (e) {
        host.warn('[noema] code@1', act.id, e);
        r = { stdout: '', stderr: '', fail: 'build' };
      }
      busy = false;
      if (isClosed()) return;
      runB.disabled = testB.disabled = false;
      say('');
      if (r.fail) {
        say(host.t(r.fail === 'offline' || r.fail === 'fetch' ? 'engine.act.code.offline' : 'engine.act.code.cannotRun'));
        return;
      }
      if (mode === 'run') {
        paintRun(r);
        out('event', { name: 'code.run', data: { ok: !r.error && !r.timeout } });
        return;
      }
      const res = r.tests ?? [];
      paintTests(res);
      if (r.error) paintRun({ stdout: '', stderr: '', error: r.error });
      const total = tests.reduce((s, t) => s + t.weight, 0) || 1;
      const got = tests.reduce((s, t, i) => s + (res[i]?.ok ? t.weight : 0), 0);
      const pass = res.filter(x => x.ok).length;
      const all = pass === tests.length;
      say(host.t(all ? 'engine.act.code.allPass' : 'engine.act.code.score', { passed: pass, total: tests.length }));
      out('event', { name: 'code.tests', data: { passed: pass, total: tests.length } });
      out('result', { score: Math.round((got / total) * 1000) / 1000, passed: all, detail: `${String(pass)}/${String(tests.length)}` });
    }
    function isClosed(): boolean {
      return closed; // close() may have run while a job ran
    }
    function saveSoon(): void {
      clearTimeout(saveT);
      saveT = setTimeout(() => {
        const mine = Object.fromEntries(Object.entries(files).filter(([n, t]) => !readonly.has(n) && t !== starter[n]));
        out('state', { version: Number(act.stateVersion) || 1, data: { files: mine } });
      }, 400);
    }

    show(entry);
    paintTests(null);
    void Promise.resolve().then(() => {
      if (!closed) out('ready', { protocols: [1] });
    });

    function close(): void {
      if (closed) return;
      closed = true;
      clearTimeout(saveT);
      runner?.close();
      root.remove();
    }
    return {
      send(type) {
        if (type === 'ping') out('pong');
        else if (type === 'destroy') close();
      },
      close,
      reveal() {
        // after Check: the model answer, read-only, beside the learner's files
        if (closed || revealed || !Object.keys(solution).length) return;
        revealed = true;
        const b = el('button', 'code-tab code-answer', host.t('engine.act.code.answer'));
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.addEventListener('click', () => {
          show('\u0000answer');
        });
        tabOf['\u0000answer'] = b;
        tabs.append(b);
        if (!tabs.isConnected) root.insertBefore(tabs, ed);
      },
    };
  }

  return {
    id: RUNTIME,
    version: 1,
    autoHeight: true,
    startTimeoutMs: 20000,
    mount,
    failText: (code, act): FailText | null =>
      code === 'unavailable' && act?.language === 'python'
        ? { text: host.t('engine.act.py.noHere'), restart: false }
        : code === 'offline'
          ? { text: host.t('engine.act.code.offline'), restart: true }
          : null,
  };
}

/** the module the registry loads (src/runtimes/plugins.ts) */
const codeModule: RuntimeModule = { create: host => createCodeRuntime(host) };
export default codeModule;
