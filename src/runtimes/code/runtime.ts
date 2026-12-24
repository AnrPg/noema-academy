/* code@1 in the app: the coding activity (docs/INTERACTIVE_CODE.md, docs/adr/052-code-activities.md). The learner reads the task,
   edits the starter files, runs the program (what it prints, its errors with their line; SQL: the result tables) and runs the tests.
   Hidden tests show only whether they passed. "Run tests" reports the result (score = the weight of the tests that pass, passed = all
   pass), which a sim exercise with grade {"mode": "reported"} grades on Check. The learner's files are saved as the activity's state.
   Where the code runs is a runner of the port (types.ts): sandbox.ts (JavaScript, TypeScript, SQL) or python.ts (Python). Nothing
   here asks an AI: the tests decide. */
import { createPyService } from '../py-module/runner.ts';
import type { ActivityRuntime, FailText, MountContext, RuntimeHost, RuntimeModule, RuntimePort } from '../types.ts';
import { createEditor } from './editor-door.ts';
import { createPythonRunner, type RegexMatcher } from './python.ts';
import { createSandboxRunner } from './sandbox.ts';
import { createServerRunner, isServerLanguage, serverLimits } from './server.ts';
import { cloudMark, cutMark, infoButton, langName, serverLine, serverTip, serverVerdict } from './server-line.ts';
import { type CodeError, type CodeJob, type CodeRunner, type CodeRunResult, type CodeTest, type RowsDiff, clampTime } from './types.ts';

type Rows = RowsDiff['missing'];
/** the errors the runners make up (not the language's): each has its own sentence for the learner; the raw text goes to host.warn */
const MADE_UP: Readonly<Record<string, string>> = {
  OutputError: 'engine.act.code.outputTooBig',
  PythonError: 'engine.act.code.pythonCrashed',
  CheckError: 'engine.act.code.checkError',
  SetupError: 'engine.act.code.setupError',
};
const ANSWER = '\u0000answer';
const isMac = (): boolean => {
  const n = typeof navigator === 'undefined' ? null : (navigator as Navigator & { userAgentData?: { platform?: string } });
  return /mac|iphone|ipad|ipod/i.test(n?.userAgentData?.platform ?? n?.platform ?? '');
};

export const RUNTIME = 'code@1';
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const strMap = (v: unknown): Record<string, string> =>
  isObj(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
const COMMENT: Readonly<Record<string, string>> = { python: '#', javascript: '//', typescript: '//', sql: '--' };
/** the edit distance of two short names (a misspelled import) */
function dist(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] ?? 0;
}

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
      ...(typeof t.exitCode === 'number' ? { exitCode: t.exitCode } : {}),
    }));
    /** a language our server runs (docs/INTERACTIVE_CODE.md "The server runner: the screens"): its runs go there */
    const onServer = isServerLanguage(lang);
    const tw = (k: string, v?: Readonly<Record<string, string | number>>): string => host.t(k, v);
    const nm = (n: number): string => host.num(n);
    const timeMs = clampTime(act.timeMs);
    const sqlSetup = isObj(act.sql) && typeof act.sql.setup === 'string' ? act.sql.setup : '';

    // the learner's files: the saved state, else the starter files
    const st = isObj(init.state) ? init.state : null;
    const saved = st && isObj(st.data) ? strMap(st.data.files) : {};
    const files: Record<string, string> = { ...starter };
    for (const n of Object.keys(starter)) if (!readonly.has(n) && typeof saved[n] === 'string') files[n] = saved[n];
    let current = entry,
      closed = false,
      busy = false,
      mode: 'run' | 'test' = 'run',
      job = 0,
      runner: CodeRunner | null = null,
      saveT: ReturnType<typeof setTimeout> | undefined,
      // the test result the engine holds for this activity: 'fresh' (this mount's test run, for the code on screen), 'unknown' (a
      // result from before this mount may exist: the engine keeps it when the activity is parked and started again), 'none'
      reported: 'fresh' | 'unknown' | 'none' = 'unknown',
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
    const uid = 'code-' + Math.random().toString(36).slice(2, 9);
    const ed = el('div', 'code-ed');
    ed.id = uid + '-panel';
    // the ARIA tabs pattern: one Tab stop (the selected tab), the arrow keys, Home and End move between the files
    function addTab(n: string, text: string, cls = ''): void {
      const b = el('button', 'code-tab' + cls, text);
      b.type = 'button';
      b.id = uid + '-tab-' + String(Object.keys(tabOf).length);
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', ed.id);
      b.tabIndex = -1;
      b.setAttribute('aria-selected', 'false');
      if (readonly.has(n)) b.append(el('span', 'code-ro', host.t('engine.act.code.readonly')));
      b.addEventListener('click', () => {
        show(n);
      });
      b.addEventListener('keydown', e => {
        const all = Object.keys(tabOf),
          i = all.indexOf(n);
        const to =
          e.key === 'ArrowRight'
            ? (i + 1) % all.length
            : e.key === 'ArrowLeft'
              ? (i - 1 + all.length) % all.length
              : e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? all.length - 1
                  : -1;
        const next = all[to];
        if (to < 0 || next == null) return;
        e.preventDefault();
        show(next);
        tabOf[next]?.focus();
      });
      tabOf[n] = b;
      tabs.append(b);
    }
    for (const n of names) addTab(n, n);
    const tabbed = (): void => {
      ed.setAttribute('role', 'tabpanel');
      root.insertBefore(tabs, ed);
      const on = tabOf[current];
      if (on) ed.setAttribute('aria-labelledby', on.id);
    };

    // the editor (editor.ts: CodeMirror with the language's syntax; Ctrl/Cmd+Enter runs); under it, how to leave it with the keyboard
    root.append(ed);
    const hint = el('p', 'code-hint', host.t('engine.act.code.tabHint'));
    hint.id = uid + '-hint';
    root.append(hint);
    if (names.length > 1 || Object.keys(solution).length) tabbed();
    const editor = createEditor(ed, {
      lang,
      label: host.t('engine.act.code.editor', { file: entry }),
      describedBy: hint.id,
      onRun: () => void go('run'),
      onChange: text => {
        if (current === ANSWER || readonly.has(current) || files[current] === text) return;
        files[current] = text;
        saveSoon();
        stale();
      },
    });

    function show(n: string): void {
      current = n;
      const answer = n === ANSWER;
      editor.set(
        answer
          ? Object.entries(solution)
              .map(([f, t]) => (Object.keys(solution).length > 1 ? `${COMMENT[lang] ?? '#'} ${f}\n` : '') + t)
              .join('\n')
          : (files[n] ?? ''),
        answer || readonly.has(n),
      );
      const file = answer ? host.t('engine.act.code.answer') : n;
      editor.label(host.t(answer || readonly.has(n) ? 'engine.act.code.editorReadonly' : 'engine.act.code.editor', { file }));
      for (const [k, b] of Object.entries(tabOf)) {
        b.setAttribute('aria-selected', String(k === n));
        b.tabIndex = k === n ? 0 : -1;
        b.classList.toggle('on', k === n);
        if (k === n && tabs.isConnected) ed.setAttribute('aria-labelledby', b.id);
      }
      // one file and no model answer: no tab list on the page, the editor's own label names it
      if (!tabs.isConnected) ed.removeAttribute('aria-labelledby');
    }

    // the input Run gives the program
    const stdinBox = el('details', 'code-stdin');
    const sum = el('summary', '', host.t('engine.act.code.input'));
    const stdinArea = el('textarea', 'code-in');
    stdinArea.rows = 3;
    stdinArea.spellcheck = false;
    stdinArea.value = typeof act.stdin === 'string' ? act.stdin : '';
    stdinArea.setAttribute('aria-label', host.t('engine.act.code.input'));
    stdinBox.append(sum, stdinArea);

    const bar = el('div', 'code-bar');
    const runB = button(host.t('engine.act.code.run'), 'primary', () => void go('run'));
    runB.title = host.t(isMac() ? 'engine.act.code.runKeyMac' : 'engine.act.code.runKey');
    const testB = button(host.t('engine.act.code.runTests'), '', () => void go('test'));
    const stopB = button(host.t('engine.act.code.stop'), '', stop);
    stopB.hidden = true;
    const resetB = button(host.t('engine.act.code.reset'), 'ghost', askReset);
    runB.dataset.code = 'run';
    testB.dataset.code = 'tests';
    stopB.dataset.code = 'stop';
    resetB.dataset.code = 'reset';
    bar.append(runB, testB, stopB, resetB);
    // the code workshop (#/playground, ADR 056): the learner takes this exercise's files there, and Back to exercise brings them here
    if (host.openWorkshop) {
      const wsB = button(host.t('engine.act.code.openWorkshop'), 'ghost code-workshop', () => {
        host.openWorkshop?.({
          activityId: act.id,
          title,
          language: lang,
          files: { ...files },
          entry,
          ...(sqlSetup ? { sqlSetup } : {}),
          ...(typeof act.setup === 'string' && act.setup ? { setup: act.setup } : {}),
          ...(Array.isArray(act.packages) && act.packages.length
            ? { packages: act.packages.filter((x): x is string => typeof x === 'string') }
            : {}),
          stdin: stdinArea.value,
        });
      });
      wsB.title = host.t('engine.act.code.openWorkshopTip');
      bar.append(wsB);
    }
    // Start over asks in place (the app's own words and buttons, no browser dialog)
    const ask = el('div', 'code-ask');
    ask.setAttribute('role', 'group');
    const askText = el('p', 'code-ask-q', host.t('engine.act.code.resetAsk'));
    askText.id = uid + '-ask';
    ask.setAttribute('aria-labelledby', askText.id);
    const yesB = button(host.t('engine.act.code.resetYes'), 'danger', () => {
      endAsk();
      for (const n of Object.keys(starter)) files[n] = starter[n] ?? '';
      show(current === ANSWER ? entry : current);
      saveSoon();
      stale();
      resetB.focus();
    });
    const noB = button(host.t('engine.act.code.resetNo'), 'ghost', () => {
      endAsk();
      resetB.focus();
    });
    yesB.dataset.code = 'reset-yes';
    noB.dataset.code = 'reset-no';
    ask.append(askText, yesB, noB);
    ask.hidden = true;
    ask.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      endAsk();
      resetB.focus();
    });
    function askReset(): void {
      ask.hidden = false;
      resetB.hidden = true;
      noB.focus();
    }
    function endAsk(): void {
      ask.hidden = true;
      resetB.hidden = false;
    }
    // a server language keeps its cloud: the language, "on our server", and the ⓘ with its limits (pick 1 A)
    if (onServer) {
      const where = el('p', 'code-where');
      const info = infoButton(serverTip(tw, nm, lang));
      where.append(
        cloudMark(tw),
        el('span', 'code-wheretext', host.t('engine.act.code.srv.where', { language: langName(lang) })),
        info.button,
      );
      root.append(where, info.text);
    }
    // the input comes before the buttons: it is set before Run
    if (lang !== 'sql') root.append(stdinBox);
    root.append(bar, ask, status);

    const outBox = el('div', 'code-out');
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
        const name = t.hidden ? host.t('engine.act.code.hiddenTest', { n: host.num(++hiddenN) }) : tt(t.label) || t.label;
        const text = el('span', 'code-tname', name);
        li.append(mark, text);
        if (r) {
          const sr = el('span', 'code-sr', ' ' + host.t(r.ok ? 'engine.act.code.passed' : 'engine.act.code.failed'));
          li.append(sr);
        }
        if (r && !r.ok && !t.hidden) {
          const why = el('div', 'code-why');
          if (r.error) why.textContent = errText(r.error);
          else if (t.output != null) why.textContent = host.t('engine.act.code.expectedGot', { expected: t.output, got: r.got ?? '' });
          else if (t.rows) why.textContent = host.t('engine.act.code.rowsDiffer');
          else if (t.query != null) why.textContent = host.t('engine.act.code.checkFalse');
          if (why.textContent) li.append(why);
          const diff = r.diff;
          if (t.rows && diff && !r.error) {
            const note = (text: string): void => {
              li.append(el('div', 'code-why', text));
            };
            const list = (c: readonly string[]): string => c.join(', ');
            if (diff.cut) note(host.t('engine.act.code.rowsCut'));
            if (diff.columns) note(host.t('engine.act.code.rowsColumns', { want: list(diff.columns.want), got: list(diff.columns.got) }));
            if (diff.count.want !== diff.count.got)
              note(host.t('engine.act.code.rowsCount', { want: host.num(diff.count.want), got: host.num(diff.count.got) }));
            if (typeof diff.order === 'number') note(host.t('engine.act.code.rowsOrder', { n: host.num(diff.order + 1) }));
            if (diff.missing.length)
              li.append(rowsTable(host.t('engine.act.code.rowsMissing'), diff.missing, diff.columns?.want ?? t.columns));
            if (diff.extra.length) li.append(rowsTable(host.t('engine.act.code.rowsExtra'), diff.extra, diff.columns?.got ?? t.columns));
          }
        }
        testsBox.append(li);
      });
    }
    /** a small table of rows under a failed SQL test (at most 10), with its caption */
    function rowsTable(caption: string, rows: Rows, columns?: readonly string[]): HTMLElement {
      const wrap = el('div', 'code-table code-diff');
      const table = el('table');
      table.append(el('caption', '', caption));
      if (columns?.length) {
        const head = el('tr');
        for (const c of columns) head.append(el('th', '', c));
        table.append(head);
      }
      for (const row of rows.slice(0, 10)) {
        const tr = el('tr');
        for (const v of Array.isArray(row) ? row : [row]) tr.append(cell(v));
        table.append(tr);
      }
      wrap.append(table);
      if (rows.length > 10) wrap.append(el('div', 'code-rows', host.t('engine.act.code.rowsMore', { n: host.num(rows.length - 10) })));
      return wrap;
    }
    const cell = (v: unknown): HTMLElement =>
      el('td', v == null ? 'null' : '', v == null ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v as string | number));
    function errText(e: CodeError): string {
      if (e.type === 'Timeout')
        // JavaScript, TypeScript and SQL tests share one budget: the test that ran out did not get all of it
        return host.t(mode === 'test' && lang !== 'python' ? 'engine.act.code.timeoutTests' : 'engine.act.code.timeout', {
          s: host.num(timeMs / 1000),
        });
      if (e.type === 'NotRun') return host.t('engine.act.code.notRun');
      // a server language's test stopped by a limit of our server, or a compile error (its message is in the console)
      if (e.type === 'RunLimit' && onServer)
        return serverVerdict(
          {
            language: lang,
            limits: serverLimits(lang),
            phase: 'run',
            exitCode: null,
            ...(e.message === 'memory' ? { oom: true } : { timedOut: true }),
          },
          tw,
          nm,
        ).text;
      if (e.type === 'CompileError')
        return (
          (e.line ? host.t('engine.act.code.srv.compile', { line: host.num(e.line) }) : host.t('engine.act.code.srv.compileNoLine')) +
          (e.message ? ': ' + e.message : '')
        );
      if (e.type === 'Tampered') return host.t('engine.act.code.tampered');
      if (e.type === 'Ended') return host.t('engine.act.code.ended');
      const made = MADE_UP[e.type];
      if (made) {
        if (e.message) host.warn('[noema] code@1', act.id, e.type, e.message);
        return host.t(made);
      }
      const where =
        e.file && e.line
          ? host.t('engine.act.code.at', { file: e.file, line: host.num(e.line) })
          : e.inTest
            ? host.t('engine.act.code.inTest')
            : '';
      const tail = where ? ' · ' + where : '';
      // Python: a module that is not there. A package the app knows but this activity does not list: say so, not Pyodide's advice
      // about micropip. Anything else (a misspelled module, one of the item's own files): not among the activity's files or packages
      const mod = e.type === 'ModuleNotFoundError' ? /No module named '([^']+)'/.exec(e.message)?.[1] : undefined;
      if (mod) {
        if (e.known === true) return host.t('engine.act.code.noModule', { name: mod });
        const near = nearFile(mod);
        return (
          host.t('engine.act.code.moduleNotFound', { name: mod }) +
          (near ? ' ' + host.t('engine.act.code.didYouMean', { file: near }) : '') +
          tail
        );
      }
      // an assertion with no message of its own: the app's words. assertEqual's two values come apart (expected, got); a bare
      // assert (Python's, JavaScript's) has an empty message
      if (e.type === 'AssertionError' && typeof e.expected === 'string' && typeof e.got === 'string')
        return host.t('engine.act.code.assertEqual', { expected: e.expected, got: e.got }) + tail;
      if (e.type === 'AssertionError' && !e.message.trim()) return host.t('engine.act.code.assertFailed') + tail;
      if (!e.message.trim()) return (e.type === 'RuntimeError' ? host.t('engine.act.code.stoppedEarly') : e.type) + tail;
      return `${e.type}: ${e.message}${tail}`;
    }
    /** one of the item's Python files whose name is close to a module that was not found (helpers → helper.py), or '' */
    function nearFile(mod: string): string {
      const top = mod.split('.')[0]?.toLowerCase() ?? '';
      const own = Object.keys(starter).filter(f => f.endsWith('.py') && f !== entry);
      return own.find(f => dist(f.slice(0, -3).toLowerCase(), top) <= (top.length > 4 ? 2 : 1)) ?? '';
    }
    function say(text: string): void {
      status.textContent = text;
      status.hidden = !text;
    }
    /** "Go to line N" of a compile error: that file in the editor, the line marked and scrolled to, the caret there */
    function goLine(line: number, file?: string): void {
      const f = file && Object.prototype.hasOwnProperty.call(files, file) ? file : entry;
      if (current !== f) show(f);
      editor.mark(line, 'error');
      editor.focus();
    }
    function paintRun(r: CodeRunResult): void {
      outBox.replaceChildren();
      outBox.hidden = false;
      const add = (cls: string, text: string): void => {
        if (text) outBox.append(el('pre', 'code-stream ' + cls, text));
      };
      if (r.server) {
        // one status line at the top of the console (pick 2 B), then the program's own output
        outBox.append(serverLine(r.server, { t: tw, num: nm, goto: goLine }));
        add('o', r.stdout);
        add('e', r.stderr);
        if (r.server.truncated) outBox.append(el('p', 'code-none code-cut', cutMark(r.server, tw, nm)));
        if (!r.server.blocked && !r.stdout && !r.stderr) outBox.append(el('p', 'code-none', host.t('engine.act.code.noOutput')));
        if (r.error?.line && (r.error.file ?? entry) === current) editor.mark(r.error.line, 'error');
        return;
      }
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
          for (const v of row) tr.append(cell(v));
          table.append(tr);
        }
        const count = typeof tb.rowCount === 'number' ? tb.rowCount : tb.rows.length;
        wrap.append(
          table,
          el(
            'div',
            'code-rows',
            count > tb.rows.length
              ? host.t('engine.act.code.rowsShown', { n: host.num(count), shown: host.num(tb.rows.length) })
              : host.t('engine.act.code.rows', { n: host.num(count) }),
          ),
        );
        outBox.append(wrap);
      }
      for (const png of r.images ?? []) {
        const img = el('img', 'code-fig');
        img.src = 'data:image/png;base64,' + png;
        img.alt = host.t('engine.act.code.figure');
        outBox.append(img);
      }
      if (r.truncated) outBox.append(el('p', 'code-none', host.t('engine.act.code.outputCut')));
      if (r.timeout) add('e', errText({ type: 'Timeout', message: '' }));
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
        runner = createPythonRunner(
          P,
          act,
          holder,
          p => {
            if (p.phase === 'loading' && p.totalBytes)
              say(host.t('engine.act.py.loading', { done: mb(Number(p.bytes) || 0), total: mb(Number(p.totalBytes)) }));
            else if (p.phase === 'starting' || p.phase === 'loading') say(host.t('engine.act.py.starting'));
            else if (p.phase === 'ready') say(busy ? host.t(mode === 'run' ? 'engine.act.code.running' : 'engine.act.code.testing') : '');
          },
          regexMatcher(),
        );
      } else if (onServer)
        runner = createServerRunner({
          call: host.runServer ?? null,
          online: () => typeof navigator === 'undefined' || navigator.onLine,
          now: () => host.now(),
          activityId: act.id,
        });
      else runner = createSandboxRunner(host, holder);
      return runner;
    }
    /** Python output tests with match "regex" are matched in the sandbox's Worker (made only when the first such test runs) */
    function regexMatcher(): RegexMatcher | undefined {
      if (!tests.some(t => t.match === 'regex')) return undefined;
      let sb: ReturnType<typeof createSandboxRunner> | null = null;
      return {
        match: (pattern, text, ms) => (sb ??= createSandboxRunner(host, holder)).matchRegex(pattern, text, ms),
        close: () => {
          sb?.close();
          sb = null;
        },
      };
    }
    const mb = (n: number): string => host.t('engine.common.sizeMB', { size: host.num(n / 1e6, { maximumFractionDigits: 1 }) });

    function setBusy(on: boolean): void {
      busy = on;
      runB.disabled = testB.disabled = on;
      stopB.hidden = !on;
    }
    /** the button a keyboard run started from: focus waits on Stop while the job runs and comes back to it after (S7) */
    let from: HTMLButtonElement | null = null;
    function focusBack(): void {
      const b = from;
      from = null;
      if (b && !closed && (document.activeElement === stopB || !root.contains(document.activeElement))) b.focus();
    }
    /** Stop: the job is dropped (its answer, if one comes, is not shown); the runner stops it, or is closed and made again */
    function stop(): void {
      if (!busy || closed) return;
      job++;
      const R = runner;
      if (R?.stop) R.stop();
      else {
        runner = null;
        R?.close();
      }
      setBusy(false);
      say(host.t('engine.act.code.stopped'));
      if (!from) from = runB;
      focusBack();
    }

    async function go(m: 'run' | 'test'): Promise<void> {
      if (busy || closed) return;
      const R = getRunner();
      if (!R) return;
      mode = m;
      const mine = ++job;
      const fb = document.activeElement;
      from = fb === runB ? runB : fb === testB ? testB : null;
      setBusy(true);
      if (from) stopB.focus();
      say(host.t(mode === 'run' ? 'engine.act.code.running' : 'engine.act.code.testing'));
      if (onServer) {
        editor.mark(null);
        outBox.replaceChildren(serverLine('busy', { t: tw, num: nm }));
        outBox.hidden = false;
      }
      const sent: CodeJob = {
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
      const code = { ...files };
      let r: CodeRunResult;
      try {
        r = await R.run(sent);
      } catch (e) {
        host.warn('[noema] code@1', act.id, e);
        r = { stdout: '', stderr: '', fail: 'build' };
      }
      if (isClosed() || mine !== job) return; // closed, or stopped: this answer is not wanted
      setBusy(false);
      focusBack();
      say('');
      if (r.server?.blocked) {
        // no run: the console's line says why (no connection, sign in, too many runs), the status line says it too
        paintRun(r);
        say(serverVerdict(r.server, tw, nm).text);
        return;
      }
      if (onServer && !r.server) outBox.replaceChildren();
      if (r.fail) {
        outBox.hidden = !outBox.childElementCount;
        say(host.t(r.fail === 'offline' || r.fail === 'fetch' ? 'engine.act.code.offline' : 'engine.act.code.cannotRun'));
        return;
      }
      if (mode === 'run') {
        paintRun(r);
        const srvBad = r.server ? serverVerdict(r.server, tw, nm).tone !== 'ok' : false;
        say(host.t(r.error || r.timeout || srvBad ? 'engine.act.code.runFailed' : 'engine.act.code.runDone'));
        out('event', { name: 'code.run', data: { ok: !r.error && !r.timeout } });
        return;
      }
      const res = r.tests ?? [];
      paintTests(res);
      if (r.server) paintRun({ stdout: '', stderr: r.stderr, ...(r.error ? { error: r.error } : {}), server: r.server });
      else if (r.error) paintRun({ stdout: '', stderr: '', error: r.error });
      else if (onServer) outBox.hidden = true;
      const total = tests.reduce((s, t) => s + t.weight, 0) || 1;
      const got = tests.reduce((s, t, i) => s + (res[i]?.ok ? t.weight : 0), 0);
      const pass = res.filter(x => x.ok).length;
      const all = pass === tests.length;
      const score = Math.round((got / total) * 1000) / 1000;
      // the weights differ: the score is not "passed of total", so it is shown beside it
      const weighted = tests.some(t => t.weight !== tests[0]?.weight);
      const n = { passed: host.num(pass), total: host.num(tests.length) };
      say(
        all
          ? host.t('engine.act.code.allPass')
          : weighted
            ? host.t('engine.act.code.scoreWeighted', { ...n, pct: host.num(Math.round(score * 100)) })
            : host.t('engine.act.code.score', n),
      );
      out('event', { name: 'code.tests', data: { passed: pass, total: tests.length } });
      // the code changed while the tests ran: the result is already stale
      const same = Object.keys(code).every(k => code[k] === files[k]);
      out('result', same ? { score, passed: all, detail: `${String(pass)}/${String(tests.length)}` } : STALE);
      reported = same ? 'fresh' : 'none';
      testsBox.classList.toggle('stale', !same);
      if (!same) say(host.t('engine.act.code.stale'));
    }
    /** the tests' result no longer matches the code on screen: Check must not grade it (R6). The grade becomes "not passed" until
        the tests run again, and the status says why */
    const STALE = { score: 0, passed: false, detail: 'stale' } as const;
    function stale(): void {
      if (reported === 'none' || closed) return;
      const shown = reported === 'fresh';
      reported = 'none';
      out('result', STALE);
      // a result from before this mount is not on screen: it is withdrawn without a word (S3)
      if (!shown) return;
      testsBox.classList.add('stale');
      say(host.t('engine.act.code.stale'));
    }
    function isClosed(): boolean {
      return closed; // close() may have run while a job ran
    }
    function save(): void {
      saveT = undefined;
      const mine = Object.fromEntries(Object.entries(files).filter(([n, t]) => !readonly.has(n) && t !== starter[n]));
      out('state', { version: Number(act.stateVersion) || 1, data: { files: mine } });
    }
    function saveSoon(): void {
      clearTimeout(saveT);
      saveT = setTimeout(save, 400);
    }

    show(entry);
    paintTests(null);
    void Promise.resolve().then(() => {
      if (!closed) out('ready', { protocols: [1] });
    });

    function close(): void {
      if (closed) return;
      // the last edits are written before the activity goes (a pending save is not dropped)
      if (saveT !== undefined) {
        clearTimeout(saveT);
        save();
      }
      closed = true;
      runner?.close();
      editor.destroy();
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
        addTab(ANSWER, host.t('engine.act.code.answer'), ' code-answer');
        if (!tabs.isConnected) tabbed();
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
