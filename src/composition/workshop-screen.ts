/**
 * The code workshop's page (#/playground; docs/INTERACTIVE_CODE.md "The code workshop", docs/UI_MAP.md "Code workshop"): the learner's projects
 * and their files in a side list (it folds into one button on a phone), the language, Run, Debug (Python), Stop, the Input box,
 * and the output beside the editor (below it under 640 px). It reuses code@1's parts: the editor door (createEditor), and the
 * runners the piece keeps for the whole page load (workshop-piece.ts: the browser sandbox for JavaScript, TypeScript and SQL, the
 * Python runner on the app's Pyodide service); the SQL view (Result · Plan · Schema) and the Python debugger (the memory picture)
 * come in as plugins. Projects are pure data (src/features/workshop/domain): this file draws them and keeps them through the store
 * the piece gives it.
 *
 * What the page never does by itself: make a project (a first visit shows an empty page with New and the examples), change a
 * project's language (the language list asks: a new project in that language, or convert this one), or move the file Run starts
 * (Run starts the project's entry; "Run <file>" runs the open file once).
 */
import { EXAMPLES, isSqlSetup, type Example } from '../features/workshop/domain/examples.ts';
import {
  EXT,
  LANGUAGES,
  activityCopy,
  addFile,
  addSnapshot,
  byRecent,
  deleteFile,
  duplicateFile,
  duplicateProject,
  freeName,
  fromActivity,
  languageOf,
  newProject,
  projectOfActivity,
  relink,
  renameFile,
  renameProject,
  restoreFile,
  restoreSnapshot,
  runsIn,
  setEntry,
  setFile,
  setLanguage,
  type ActivityFiles,
  type Project,
  type ProjectHistory,
  type WorkshopLanguage,
} from '../features/workshop/domain/projects.ts';
import { createEditor, type CodeEditor } from '../runtimes/code/editor-door.ts';
import type { mountDebugger, traceRun } from '../runtimes/code/debug/index.ts';
import type { createPythonRunner } from '../runtimes/code/python.ts';
import type { SandboxRunner } from '../runtimes/code/sandbox.ts';
import type { SqlViewData, SqlView } from '../runtimes/code/sqlview.ts';
import type { CodeJob, CodeRunner, CodeRunResult } from '../runtimes/code/types.ts';
import { h } from './shell/dom.ts';
import type { MenuEntry } from './shell/dom.ts';

/** how a write went: saved, refused because the account is paused (in use on another device, just restored), or no space */
export type SaveResult = 'ok' | 'paused' | 'full';
/** the projects on this device (the piece keeps them in the account's store: workshop-store.ts) */
export interface WorkshopStore {
  /** the projects (without their histories) */
  list(): Project[];
  get(id: string): Project | null;
  put(p: Project): SaveResult;
  /** a project's snapshots and the activity's files as last handed over (read only when needed) */
  history(id: string): ProjectHistory;
  putHistory(id: string, h: ProjectHistory): SaveResult;
  remove(id: string): void;
  /** the project open on this device (not synced) */
  current(): string | null;
  setCurrent(id: string | null): void;
  count(): number;
  newId(): string;
}
/** the Python runner the workshop uses */
export type PyRunner = ReturnType<typeof createPythonRunner>;
/** the runners of the page load (workshop-piece.ts): made when first needed, kept across visits */
export interface WorkshopRunners {
  sandbox(): SandboxRunner;
  pyAvailable(): boolean;
  /** the bytes Python and these packages still have to download (0: all on the device), or null when unknown */
  pyMissing(packages: readonly string[]): Promise<number | null>;
  /** the Python runner with these packages (made again when they change) */
  python(packages: readonly string[]): PyRunner;
  /** the Python runner's progress (py:status) goes to f; null: nowhere */
  onPyStatus(f: ((p: Readonly<Record<string, unknown>>) => void) | null): void;
  /** stops what runs now */
  stop(): void;
  /** the page is open: the runners stay */
  hold(): void;
  /** the page was left: the runners close after a while */
  release(): void;
}
/** the Python debugger (src/runtimes/code/debug): a trace of a run, and the memory picture that steps through it */
export interface WorkshopDebugger {
  readonly traceRun: typeof traceRun;
  readonly mountDebugger: typeof mountDebugger;
}
/** the SQL view (src/runtimes/code/sqlview.ts) */
export type MountSqlView = (
  box: HTMLElement,
  data: SqlViewData,
  opts: { t: (key: string, vars?: Record<string, unknown>) => string; num: (n: number) => string; insert?: (text: string) => void },
) => SqlView;

export interface WorkshopDeps {
  readonly store: WorkshopStore;
  readonly runners: WorkshopRunners;
  /** the app's words (engine.* keys) */
  readonly t: (key: string, vars?: Record<string, unknown>) => string;
  readonly num: (n: number) => string;
  readonly now: () => number;
  /** the frame's ⋮ menu button */
  readonly menuButton: (items: () => readonly MenuEntry[], o: { label: string; cls?: string }) => HTMLElement;
  readonly go: (hash: string) => void;
  /** the number of projects changed: the Workshop tab may show now */
  readonly changed: () => void;
  readonly debugger: WorkshopDebugger | null;
  readonly sqlView: MountSqlView | null;
}
export interface WorkshopScreen {
  readonly el: HTMLElement;
  /** "Open in workshop" from a code@1 activity: its project (made the first time) */
  openActivity(a: ActivityFiles): void;
  destroy(): void;
}

/* i18n-ignore-start (the languages' own names, and SVG paths) */
const LANG_NAME: Readonly<Record<WorkshopLanguage, string>> = {
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  sql: 'SQL',
};
const ICON: Readonly<Record<string, string>> = {
  play: 'M7 5l12 7-12 7z',
  stop: 'M6 6h12v12H6z',
  bug: 'M8 10h8v5a4 4 0 0 1-8 0zM9.5 10V8a2.5 2.5 0 0 1 5 0v2M4 13h4M16 13h4M5 8l3 2M19 8l-3 2M5 19l3-2M19 19l-3-2',
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  files: 'M7 3h7l5 5v13H7zM14 3v5h5',
  down: 'M6 9l6 6 6-6',
};
/* i18n-ignore-end */
const RUN_MS = 10_000;
const SAVE_MS = 400;
const UNDO_MS = 8000;
/** how long a refused save waits before it is tried again (ms) */
const RETRY_MS = 5000;
let seq = 0;

function icon(name: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'ws-ic');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICON[name] ?? '');
  s.append(p);
  return s;
}

/** the workshop in a page; it keeps its projects through deps.store */
export function mountWorkshop(deps: WorkshopDeps): WorkshopScreen {
  const { store, t, runners } = deps;
  const k = (key: string, vars?: Record<string, unknown>): string => t('engine.workshop.' + key, vars);
  const kc = (key: string, vars?: Record<string, unknown>): string => t('engine.act.code.' + key, vars);
  const uid = 'ws' + String(++seq);
  let project: Project | null = null,
    file = '',
    editor: CodeEditor | null = null,
    editorLang = '',
    saveT: ReturnType<typeof setTimeout> | undefined,
    undoT: ReturnType<typeof setTimeout> | undefined,
    /** the open project holds changes the store refused (tried again with the next change, and when the tab is hidden) */
    dirty = false,
    /** the status line says a save failed (cleared by the next save that works) */
    saveMsg = false,
    busy = false,
    /** what the busy job is: a Run, or a Debug's trace */
    doing: 'run' | 'debug' = 'run',
    view: 'out' | 'debug' | 'history' = 'out',
    lastResult: CodeRunResult | null = null,
    lastSql: SqlViewData | null = null,
    sqlView: SqlView | null = null,
    /** the SQL view's plan and schema being asked (Stop, another Run or another project ends it) */
    info: AbortController | null = null,
    dbg: { destroy(): void } | null = null,
    sideOpen = false,
    pyFirst = false,
    renaming: { kind: 'project' | 'file'; id: string } | null = null;
  /** each project's last result this visit (a run that ends after the learner opened another project waits for its own) */
  const results = new Map<string, { r: CodeRunResult; sql: SqlViewData | null }>();
  const life = { over: false };
  const gone = (): boolean => life.over;
  /** the open project's id (read after an await: the learner may have opened another one meanwhile) */
  const openId = (): string | undefined => project?.id;
  runners.hold();

  /* ---------- the page ---------- */
  const status = h('div', { class: 'ws-status', role: 'status', 'aria-live': 'polite' });
  const prog = h('progress', { class: 'ws-prog', hidden: true, 'aria-hidden': 'true' }) as HTMLProgressElement;
  const undoBar = h('div', { class: 'ws-undo', role: 'status', 'aria-live': 'polite', hidden: true });
  const backBtn = h(
    'button',
    { type: 'button', class: 'btn small ws-back', hidden: true, title: k('backTip'), 'aria-label': k('back') },
    icon('back'),
    h('span', { class: 'ws-lbl' }, k('back')),
  );
  backBtn.addEventListener('click', () => {
    const b = project?.from?.back;
    if (b) deps.go(b);
  });
  const sideBtn = h(
    'button',
    { type: 'button', class: 'btn small ws-sidebtn', 'aria-expanded': 'false', 'aria-controls': uid + '-side', title: k('sideTip') },
    icon('files'),
  );
  const sideLabel = h('span', { class: 'ws-sidename' });
  sideBtn.append(sideLabel, icon('down'));
  const langSel = h('select', { class: 'noema-input ws-lang', 'aria-label': k('language'), title: k('language') }) as HTMLSelectElement;
  for (const l of LANGUAGES) langSel.append(h('option', { value: l }, LANG_NAME[l]));
  const runBtn = h(
    'button',
    { type: 'button', class: 'btn small primary ws-run', title: kc(isMac() ? 'runKeyMac' : 'runKey') },
    icon('play'),
    kc('run'),
  );
  const debugBtn = h(
    'button',
    { type: 'button', class: 'btn small ws-debug', title: k('debugTip'), 'aria-label': k('debug') },
    icon('bug'),
    h('span', { class: 'ws-lbl' }, k('debug')),
  );
  const stopBtn = h('button', { type: 'button', class: 'btn small ws-stop', hidden: true, title: kc('stop') }, icon('stop'), kc('stop'));
  const bar = h(
    'div',
    { class: 'ws-bar' },
    h('div', { class: 'ws-nav' }, backBtn, sideBtn),
    h('div', { class: 'ws-act' }, langSel, runBtn, debugBtn, stopBtn),
  );
  /** the language list's question: a new project in that language, or convert the open one */
  const ask = h('div', { class: 'ws-ask', role: 'group', hidden: true });

  const projList = h('ul', { class: 'ws-list ws-projects', 'aria-label': k('projects') });
  const fileList = h('ul', { class: 'ws-list ws-files', 'aria-label': k('files') });
  const newProjBtn = h(
    'button',
    { type: 'button', class: 'ns-iconbtn ws-add ws-newproject', title: k('newProject'), 'aria-label': k('newProject') },
    icon('plus'),
  );
  const newFileBtn = h(
    'button',
    { type: 'button', class: 'ns-iconbtn ws-add ws-newfile', title: k('newFile'), 'aria-label': k('newFile') },
    icon('plus'),
  );
  const filesHead = h('div', { class: 'ws-head' }, h('h2', {}, k('files')), newFileBtn);
  const exList = h('ul', { class: 'ws-list ws-examples' });
  const exBox = h('details', { class: 'ws-ex' }, h('summary', {}, k('examples')), exList);
  const side = h(
    'aside',
    { class: 'ws-side', id: uid + '-side', 'aria-label': k('sideTip') },
    h('div', { class: 'ws-head' }, h('h2', {}, k('projects')), newProjBtn),
    projList,
    filesHead,
    fileList,
    exBox,
  );
  const edBox = h('div', { class: 'code-ed ws-ed' });
  /** the debugger's timeline, above the editor (decision 4 B: the memory picture) */
  const tlBox = h('div', { class: 'ws-tl', hidden: true });
  /** "Run <file>": the open file once, when it is not the one Run starts */
  const runThisBtn = h('button', { type: 'button', class: 'btn small ghost ws-runthis', hidden: true });
  const stdin = h('textarea', { class: 'code-in', rows: 3, spellcheck: 'false', 'aria-label': kc('input') }) as HTMLTextAreaElement;
  const stdinBox = h('details', { class: 'code-stdin ws-stdin' }, h('summary', {}, kc('input')), stdin) as HTMLDetailsElement;
  const tabs = h('div', { class: 'ws-tabs', role: 'tablist', 'aria-label': k('views') });
  const outBox = h('div', { class: 'ws-out', role: 'tabpanel', tabindex: '0', id: uid + '-out' });
  /** the SQL view stays while the project stays (its chosen tab too): Run updates it */
  const sqlBox = h('div', { class: 'ws-sql', hidden: true });
  const outCol = h('div', { class: 'ws-outcol' }, stdinBox, tabs, outBox);
  const split = h(
    'div',
    { class: 'ws-split' },
    h('div', { class: 'ws-edcol' }, tlBox, edBox, h('div', { class: 'ws-edfoot' }, status, runThisBtn), prog),
    outCol,
  );
  /** no project yet: New and the examples (the workshop makes none by itself) */
  const emptyList = h('ul', { class: 'ws-list ws-examples' });
  const emptyNew = h('button', { type: 'button', class: 'btn small primary ws-emptynew' }, icon('plus'));
  const emptyNewLabel = h('span', {});
  emptyNew.append(emptyNewLabel);
  const empty = h(
    'section',
    { class: 'ws-empty', hidden: true },
    h('h2', {}, k('emptyTitle')),
    h('p', { class: 'muted' }, k('emptyLine')),
    emptyNew,
    h('h3', {}, k('examples')),
    emptyList,
  );
  const el = h('div', { class: 'ws' }, bar, ask, h('div', { class: 'ws-body' }, side, split, empty), undoBar);

  /* ---------- saving ---------- */
  function sayFailed(r: SaveResult): void {
    if (r === 'ok') {
      if (saveMsg) status.textContent = '';
      saveMsg = false;
      return;
    }
    saveMsg = true;
    status.textContent = k(r === 'paused' ? 'savePaused' : 'saveFailed');
  }
  /** the open project as it is now, written to the store (a refusal keeps it here, dirty, and says why) */
  function save(p: Project): void {
    project = p;
    const r = store.put(p);
    dirty = r !== 'ok';
    sayFailed(r);
    if (dirty && saveT === undefined) saveT = setTimeout(flush, RETRY_MS); // tried again a little later too
  }
  const saveSoon = (): void => {
    clearTimeout(saveT);
    saveT = setTimeout(flush, SAVE_MS);
  };
  /** the editor's text and the Input box into the open project, saved now */
  function flush(): void {
    clearTimeout(saveT);
    saveT = undefined;
    if (!project) return;
    let next: Project = project;
    if (editor && file) {
      const n = setFile(next, file, editor.get(), deps.now());
      if (n === null) status.textContent = k('full');
      else next = n;
    }
    if (stdin.value !== next.stdin) next = { ...next, stdin: stdin.value, updatedAt: deps.now() };
    if (next !== project || dirty) save(next);
  }
  const onHide = (): void => {
    if (document.visibilityState === 'hidden') flush();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onHide);

  /* ---------- the undo bar ---------- */
  function offerUndo(text: string, undo: () => void): void {
    clearTimeout(undoT);
    const b = h('button', { type: 'button', class: 'btn small ws-undobtn' }, k('undo'));
    b.addEventListener('click', () => {
      clearTimeout(undoT);
      undoBar.hidden = true;
      undo();
    });
    undoBar.replaceChildren(h('span', {}, text), b);
    undoBar.hidden = false;
    undoT = setTimeout(() => {
      undoBar.hidden = true;
    }, UNDO_MS);
  }

  /* ---------- the editor ---------- */
  function showFile(name: string): void {
    if (!project) return;
    flush();
    const text = project.files[name];
    if (text === undefined) return;
    file = name;
    const lang = languageOf(name) ?? 'text';
    if (!editor || editorLang !== lang) {
      editor?.destroy();
      edBox.replaceChildren();
      editorLang = lang;
      editor = createEditor(edBox, {
        lang,
        label: kc('editor', { file: name }),
        onChange: saveSoon,
        onRun: () => {
          void run();
        },
      });
    }
    editor.set(text, false);
    editor.label(kc('editor', { file: name }));
    drawSide();
  }
  function dropEditor(): void {
    editor?.destroy();
    editor = null;
    editorLang = '';
    edBox.replaceChildren();
    file = '';
  }

  /* ---------- the side list: projects, files, examples ---------- */
  const startRename = (kind: 'project' | 'file', id: string): void => {
    renaming = { kind, id };
    drawSide();
    side.querySelector<HTMLInputElement>('.ws-rename')?.focus();
  };
  function renameInput(value: string, done: (v: string | null) => void): HTMLInputElement {
    const inp = h('input', { class: 'noema-input ws-rename', value, 'aria-label': k('rename'), maxlength: 60 }) as HTMLInputElement;
    let over = false;
    const end = (v: string | null): void => {
      if (over) return;
      over = true;
      renaming = null;
      done(v);
    };
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        end(inp.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        end(null);
      }
    });
    inp.addEventListener('blur', () => {
      end(inp.value);
    });
    queueMicrotask(() => {
      inp.select();
    });
    return inp;
  }

  function projectMenu(p: Project): readonly MenuEntry[] {
    const again = p.from ? store.history(p.id).activity : undefined;
    return [
      {
        label: k('rename'),
        run: () => {
          startRename('project', p.id);
        },
      },
      {
        label: k('duplicate'),
        run: () => {
          duplicate(p);
        },
      },
      {
        label: k('history'),
        sub: k('historySub'),
        run: () => {
          open(p.id);
          setView('history');
        },
      },
      again
        ? {
            label: k('refresh'),
            sub: k('refreshSub'),
            run: () => {
              refreshFromActivity(p.id);
            },
          }
        : null,
      '-',
      {
        label: k('delete'),
        danger: true,
        run: () => {
          removeProject(p);
        },
      },
    ];
  }
  function fileMenu(name: string): readonly MenuEntry[] {
    const p = project;
    if (!p) return [];
    const code = languageOf(name) === p.language && !(p.language === 'sql' && isSqlSetup(name));
    return [
      {
        label: k('rename'),
        run: () => {
          startRename('file', name);
        },
      },
      {
        label: k('duplicate'),
        run: () => {
          dupFile(name);
        },
      },
      code && p.entry !== name
        ? {
            label: k('runFirst'),
            run: () => {
              flush();
              if (project) save(setEntry(project, name, deps.now()));
              drawSide();
            },
          }
        : null,
      '-',
      {
        label: k('delete'),
        danger: true,
        disabled: Object.keys(p.files).length <= 1,
        run: () => {
          delFile(name);
        },
      },
    ];
  }
  /** the examples of every language, grouped, the chosen language first */
  function exampleItems(): HTMLElement[] {
    const first = langSel.value as WorkshopLanguage;
    const order = [first, ...LANGUAGES.filter(l => l !== first)];
    return order.flatMap(l => {
      const list = EXAMPLES.filter(e => e.language === l);
      if (!list.length) return [];
      return [
        h('li', { class: 'ws-exlang', role: 'presentation' }, LANG_NAME[l]),
        ...list.map(ex => {
          const b = h(
            'button',
            { type: 'button', class: 'ws-item ws-exitem', 'data-example': ex.id, title: k('ex.' + ex.id + '.line') },
            h('span', { class: 'ws-name' }, k('ex.' + ex.id + '.title')),
          );
          b.addEventListener('click', () => {
            fromExample(ex);
          });
          return h('li', { class: 'ws-row' }, b);
        }),
      ];
    });
  }

  function drawSide(): void {
    const list = byRecent(store.list());
    projList.replaceChildren(
      ...list.map(p => {
        const on = p.id === project?.id;
        const li = h('li', { class: 'ws-row' + (on ? ' on' : ''), 'data-project': p.id });
        if (renaming?.kind === 'project' && renaming.id === p.id)
          li.append(
            renameInput(p.name, v => {
              const r = v === null ? null : renameProject(project?.id === p.id ? project : p, v, deps.now());
              if (r && r.id === project?.id) save(r);
              else if (r) sayFailed(store.put(r));
              else if (v !== null && v.trim() === '') status.textContent = k('badName');
              drawSide();
            }),
          );
        else {
          const b = h(
            'button',
            { type: 'button', class: 'ws-item', 'aria-current': on ? 'true' : null, title: p.from ? k('fromTip') : p.name },
            h('span', { class: 'ws-name' }, p.name),
            h('span', { class: 'ws-chip' }, LANG_NAME[p.language]),
          );
          b.addEventListener('click', () => {
            open(p.id);
          });
          li.append(
            b,
            deps.menuButton(() => projectMenu(p), { label: k('projectMenu', { name: p.name }), cls: 'ns-iconbtn ws-more' }),
          );
        }
        return li;
      }),
    );
    const p = project;
    fileList.replaceChildren(
      ...(p
        ? Object.keys(p.files).map(n => {
            const li = h('li', { class: 'ws-row' + (n === file ? ' on' : ''), 'data-file': n });
            if (renaming?.kind === 'file' && renaming.id === n)
              li.append(
                renameInput(n, v => {
                  flush();
                  const cur = project;
                  if (cur && v !== null) {
                    const r = renameFile(cur, n, v, deps.now());
                    if (r) {
                      save(r);
                      const to = Object.keys(r.files)[Object.keys(cur.files).indexOf(n)] ?? n;
                      if (file === n && to !== n) {
                        file = to;
                        editor?.label(kc('editor', { file: to }));
                        if (languageOf(to) !== languageOf(n)) {
                          file = '';
                          showFile(to);
                        }
                      }
                    } else status.textContent = k('badName');
                  }
                  drawSide();
                }),
              );
            else {
              const entry = n === p.entry;
              const b = h(
                'button',
                { type: 'button', class: 'ws-item', 'aria-current': n === file ? 'true' : null, title: entry ? k('runsFirst') : n },
                h('span', { class: 'ws-name' }, n),
                entry ? h('span', { class: 'ws-entry' }, icon('play'), h('span', { class: 'code-sr' }, k('runsFirst'))) : null,
              );
              b.addEventListener('click', () => {
                showFile(n);
                closeSide();
              });
              li.append(
                b,
                deps.menuButton(() => fileMenu(n), { label: k('fileMenu', { name: n }), cls: 'ns-iconbtn ws-more' }),
              );
            }
            return li;
          })
        : []),
    );
    if (p) langSel.value = p.language;
    exList.replaceChildren(...exampleItems());
    sideLabel.textContent = p ? (file ? `${p.name} · ${file}` : p.name) : k('projects');
    filesHead.hidden = !p;
    fileList.hidden = !p;
    backBtn.hidden = !p?.from;
    stdinBox.hidden = !p || p.language === 'sql'; // SQL reads no input
    debugBtn.hidden = p?.language !== 'python';
    debugBtn.toggleAttribute('disabled', !deps.debugger || busy);
    if (!deps.debugger) debugBtn.title = k('debugSoon');
    runBtn.toggleAttribute('disabled', busy || !p);
    runBtn.title = p ? k('runTip', { file: p.entry, keys: kc(isMac() ? 'runKeyMac' : 'runKey') }) : kc(isMac() ? 'runKeyMac' : 'runKey');
    const other = thisFile();
    runThisBtn.hidden = !other || busy;
    if (other) {
      runThisBtn.textContent = k('runThis', { file: other });
      runThisBtn.title = k('runThisTip', { file: other, entry: p?.entry ?? '' });
    }
  }
  /** the open file, when it is code of the project's language that Run would not start (it can run once by itself) */
  function thisFile(): string | null {
    const p = project;
    if (!p || !file || file === p.entry || languageOf(file) !== p.language) return null;
    if (p.language === 'sql' && isSqlSetup(file)) return null;
    return file;
  }
  /** the editor and the output, or the empty page */
  function drawMain(): void {
    const none = !project;
    split.hidden = none;
    empty.hidden = !none;
    if (none) {
      emptyNewLabel.textContent = k('langNew', { lang: LANG_NAME[langSel.value as WorkshopLanguage] });
      emptyList.replaceChildren(...exampleItems());
    }
  }

  /* ---------- projects ---------- */
  function open(id: string): void {
    flush(); // first: the typing of the last moments is saved before the project is read again
    const p = store.get(id);
    if (!p) return;
    const same = project?.id === p.id;
    if (!same) leaveProject();
    hideAsk();
    project = p;
    dirty = false;
    store.setCurrent(p.id);
    stdin.value = p.stdin;
    stdinBox.open = !!p.stdin;
    const res = results.get(p.id);
    lastResult = res?.r ?? null;
    lastSql = res?.sql ?? null;
    const f = same && file && p.files[file] !== undefined ? file : p.entry;
    file = '';
    showFile(f);
    drawMain();
    drawOut();
    drawSide();
  }
  /** what belongs to the open project only: its debugger, its SQL view, the plan being asked */
  function leaveProject(): void {
    info?.abort();
    info = null;
    clearDebug();
    sqlView?.destroy();
    sqlView = null;
    sqlBox.replaceChildren();
    if (view === 'debug') view = 'out';
  }
  function showEmpty(): void {
    leaveProject();
    hideAsk();
    project = null;
    dirty = false;
    lastResult = null;
    lastSql = null;
    dropEditor();
    drawMain();
    drawSide();
  }
  function create(p: Project, h0?: ProjectHistory): boolean {
    flush();
    const r = store.put(p);
    if (r !== 'ok') {
      sayFailed(r);
      return false;
    }
    if (h0) store.putHistory(p.id, h0);
    deps.changed();
    open(p.id);
    return true;
  }
  const names = (): string[] => store.list().map(p => p.name);
  function newFree(lang: WorkshopLanguage = (project?.language ?? langSel.value) as WorkshopLanguage): void {
    if (create(newProject({ id: store.newId(), name: freeName(k('newName'), names()), language: lang, now: deps.now() })))
      startRename('project', project?.id ?? '');
  }
  function fromExample(ex: Example): void {
    const p = newProject({
      id: store.newId(),
      name: freeName(k('ex.' + ex.id + '.title'), names()),
      language: ex.language,
      now: deps.now(),
      files: ex.files,
    });
    create({ ...p, entry: ex.entry, stdin: ex.stdin ?? '' });
    closeSide();
  }
  function duplicate(p: Project): void {
    flush();
    const cur = store.get(p.id) ?? p;
    create(duplicateProject(cur, { id: store.newId(), name: freeName(cur.name, names()), now: deps.now() }));
  }
  function removeProject(p: Project): void {
    flush();
    const kept = store.get(p.id) ?? p;
    const keptH = store.history(p.id);
    store.remove(p.id);
    results.delete(p.id);
    if (project?.id === p.id) {
      project = null;
      const next = byRecent(store.list())[0];
      if (next) open(next.id);
      else showEmpty();
    }
    drawSide();
    deps.changed();
    offerUndo(k('deleted', { name: kept.name }), () => {
      if (!create(kept)) return;
      store.putHistory(kept.id, keptH);
    });
  }
  /** "Take the exercise's code again": the activity's files as last handed over; the learner's files are kept in History */
  function refreshFromActivity(id: string): void {
    open(id);
    const cur = project;
    const a = cur?.from ? store.history(cur.id).activity : undefined;
    if (!cur?.from || !a) return;
    const fresh = fromActivity(
      { ...a, activityId: cur.from.activityId, subjectId: cur.from.subjectId, back: cur.from.back },
      { id: cur.id, name: cur.name, now: deps.now() },
    );
    if (!fresh) return;
    const h0 = store.history(cur.id);
    store.putHistory(cur.id, addSnapshot(h0, cur.files, deps.now(), 'activity'));
    save({ ...fresh, from: cur.from, createdAt: cur.createdAt });
    stdin.value = fresh.stdin;
    file = '';
    showFile(fresh.entry);
    status.textContent = k('refreshed');
    if (view === 'history') drawOut();
  }

  /* ---------- the language list: a new project in that language, or convert the open one (asked, never by itself) ---------- */
  function hideAsk(): void {
    ask.hidden = true;
    ask.replaceChildren();
    if (project) langSel.value = project.language;
  }
  function askLanguage(to: WorkshopLanguage): void {
    const p = project;
    if (!p) {
      drawMain(); // no project: the list picks the language of New and the examples' order
      drawSide();
      return;
    }
    if (to === p.language) {
      hideAsk();
      return;
    }
    const q = h('p', { id: uid + '-ask' }, k('langAsk', { name: p.name, from: LANG_NAME[p.language], to: LANG_NAME[to] }));
    const mk = h('button', { type: 'button', class: 'btn small primary ws-asknew' }, k('langNew', { lang: LANG_NAME[to] }));
    const cv = h('button', { type: 'button', class: 'btn small ws-askconvert' }, k('langConvert'));
    const no = h('button', { type: 'button', class: 'btn small ghost ws-askno' }, t('engine.core.cancel'));
    mk.addEventListener('click', () => {
      hideAsk();
      newFree(to);
    });
    cv.addEventListener('click', () => {
      hideAsk();
      convert(to);
    });
    no.addEventListener('click', () => {
      hideAsk();
      langSel.focus();
    });
    ask.setAttribute('aria-labelledby', uid + '-ask');
    ask.replaceChildren(q, h('div', { class: 'ws-askbtns' }, mk, cv, no));
    ask.hidden = false;
  }
  function convert(to: WorkshopLanguage): void {
    flush();
    const p = project;
    if (!p) return;
    const r = setLanguage(p, to, deps.now());
    if (!r) {
      status.textContent = k('full');
      langSel.value = p.language;
      return;
    }
    save(r);
    leaveProject();
    results.delete(r.id);
    lastResult = null;
    lastSql = null;
    view = 'out';
    file = '';
    showFile(r.entry);
    drawOut();
  }
  langSel.addEventListener('change', () => {
    askLanguage(langSel.value as WorkshopLanguage);
  });

  /* ---------- files ---------- */
  function newFile(): void {
    const p = project;
    if (!p) return;
    flush();
    const a = addFile(project ?? p, `main.${EXT[p.language]}`, deps.now());
    if (!a) {
      status.textContent = k('full');
      return;
    }
    save(a.project);
    showFile(a.name);
    startRename('file', a.name);
  }
  function dupFile(name: string): void {
    if (!project) return;
    flush();
    const d = duplicateFile(project, name, deps.now());
    if (!d) {
      status.textContent = k('full');
      return;
    }
    save(d.project);
    showFile(d.name);
  }
  function delFile(name: string): void {
    if (!project) return;
    flush();
    const p = project;
    const d = deleteFile(p, name, deps.now());
    if (!d) return;
    save(d.project);
    if (file === name) {
      file = '';
      showFile(d.project.entry);
    } else drawSide();
    const pid = p.id;
    offerUndo(k('fileDeleted', { name }), () => {
      if (project?.id === pid) flush();
      const cur = project?.id === pid ? project : store.get(pid);
      if (!cur) return;
      const back = restoreFile(cur, d.undo, deps.now());
      if (project?.id === pid) {
        save(back);
        showFile(d.undo.name in back.files ? d.undo.name : file);
      } else sayFailed(store.put(back));
    });
  }

  /* ---------- the narrow layout: the side list folds into one button ---------- */
  function closeSide(): void {
    sideOpen = false;
    el.classList.remove('ws-sideopen');
    sideBtn.setAttribute('aria-expanded', 'false');
  }
  sideBtn.addEventListener('click', () => {
    sideOpen = !sideOpen;
    el.classList.toggle('ws-sideopen', sideOpen);
    sideBtn.setAttribute('aria-expanded', String(sideOpen));
  });

  /* ---------- the output side: Output (the SQL view for SQL) · Debug · History ---------- */
  function setView(v: typeof view): void {
    view = v;
    drawOut();
  }
  function drawTabs(): void {
    const list: [typeof view, string][] = [['out', k('output')]];
    if (project?.language === 'python' && (dbg || view === 'debug')) list.push(['debug', k('debug')]);
    list.push(['history', k('history')]);
    tabs.replaceChildren(
      ...list.map(([v, label]) => {
        const b = h(
          'button',
          {
            type: 'button',
            role: 'tab',
            id: `${uid}-tab-${v}`,
            'aria-controls': uid + '-out',
            class: 'ws-tab' + (v === view ? ' on' : ''),
            'aria-selected': String(v === view),
            'data-view': v,
            tabindex: v === view ? '0' : '-1',
          },
          label,
        );
        b.addEventListener('click', () => {
          setView(v);
        });
        b.addEventListener('keydown', e => {
          const i = list.findIndex(x => x[0] === v);
          const j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1;
          const next = list[(j + list.length) % list.length];
          if (j !== -1 && next) {
            e.preventDefault();
            setView(next[0]);
            tabs.querySelector<HTMLElement>(`[data-view="${next[0]}"]`)?.focus();
          }
        });
        return b;
      }),
    );
    outBox.setAttribute('aria-labelledby', `${uid}-tab-${view}`);
  }
  function drawOut(): void {
    drawTabs();
    for (const c of [...outBox.children]) if (c !== sqlBox && !c.classList.contains('ws-dbg')) c.remove();
    const dbgEl = outBox.querySelector<HTMLElement>(':scope > .ws-dbg'); // i18n-ignore (a selector)
    if (dbgEl) dbgEl.hidden = view !== 'debug';
    tlBox.hidden = view !== 'debug' || !dbg;
    const mountSql = view === 'out' && project?.language === 'sql' ? deps.sqlView : null;
    sqlBox.hidden = !mountSql;
    if (view === 'history') {
      outBox.append(historyEl());
      return;
    }
    if (view === 'debug') return;
    if (mountSql) {
      const data = lastSql ?? { result: lastResult };
      if (!sqlBox.isConnected) outBox.prepend(sqlBox);
      if (sqlView) sqlView.update(data);
      else
        sqlView = mountSql(sqlBox, data, {
          t,
          num: deps.num,
          insert: text => {
            editor?.insert?.(text);
          },
        });
      return;
    }
    outBox.append(resultEl(lastResult));
  }
  function historyEl(): HTMLElement {
    const p = project;
    const snaps = p ? [...store.history(p.id).snapshots].reverse() : [];
    if (!snaps.length) return h('p', { class: 'code-none' }, k('historyEmpty'));
    const fmt = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'short', timeStyle: 'medium' });
    return h(
      'ol',
      { class: 'ws-history' },
      ...snaps.map(s => {
        const b = h('button', { type: 'button', class: 'btn small ws-restore', title: k('restoreTip') }, k('restore'));
        b.addEventListener('click', () => {
          flush();
          const cur = project;
          if (!cur) return;
          const r = restoreSnapshot(cur, store.history(cur.id), s.at, deps.now());
          if (!r) return;
          const was = file; // the open file stays open when the snapshot has it
          store.putHistory(cur.id, r.history);
          save(r.project);
          file = '';
          showFile(r.project.files[was] !== undefined ? was : r.project.entry);
          status.textContent = k('restored');
          drawOut();
        });
        return h(
          'li',
          { class: 'ws-snap' },
          h('span', { class: 'ws-when' }, fmt.format(s.at)),
          h('span', { class: 'ws-what' }, k('snap.' + s.label), ' · ', k('fileCount', { n: Object.keys(s.files).length })),
          b,
        );
      }),
    );
  }
  function resultEl(r: CodeRunResult | null): HTMLElement {
    const box = h('div', { class: 'code-out ws-result' });
    if (!r) {
      box.append(h('p', { class: 'code-none' }, k('nothingYet')));
      return box;
    }
    if (r.fail) {
      box.append(h('p', { class: 'code-stream e' }, failText(r.fail)));
      return box;
    }
    if (r.stdout) box.append(h('pre', { class: 'code-stream' }, r.stdout));
    if (r.stderr) box.append(h('pre', { class: 'code-stream e' }, r.stderr));
    for (const tb of r.tables ?? []) {
      const table = h('table', {}, h('thead', {}, h('tr', {}, ...tb.columns.map(c => h('th', { scope: 'col' }, c)))));
      table.append(h('tbody', {}, ...tb.rows.map(row => h('tr', {}, ...row.map(v => h('td', {}, cell(v)))))));
      box.append(
        h('div', { class: 'code-table' }, table),
        h('div', { class: 'code-rows' }, kc('rows', { n: tb.rowCount ?? tb.rows.length })),
      );
    }
    for (const img of r.images ?? []) box.append(h('img', { class: 'code-fig', src: 'data:image/png;base64,' + img, alt: kc('figure') }));
    if (r.error) {
      const where = r.error.line ? ' (' + kc('at', { file: r.error.file ?? file, line: r.error.line }) + ')' : '';
      box.append(h('pre', { class: 'code-stream e ws-error' }, `${r.error.type}: ${r.error.message}${where}`));
    }
    if (r.timeout) box.append(h('p', { class: 'code-stream e' }, kc('timeout', { s: deps.num(RUN_MS / 1000) })));
    if (r.truncated) box.append(h('p', { class: 'code-none' }, kc('outputCut')));
    if (!box.childElementCount) box.append(h('p', { class: 'code-none' }, kc('noOutput')));
    return box;
  }
  const failText = (code: string): string =>
    code === 'stopped' ? kc('stopped') : code === 'offline' ? kc('offline') : code === 'unavailable' ? k('pyUnavailable') : kc('cannotRun');

  /* ---------- Run, Debug, Stop ---------- */
  function job(p: Project, entry: string): CodeJob {
    const lang = p.language;
    if (lang === 'sql') {
      const setup = Object.entries(p.files)
        .filter(([n]) => n !== entry && isSqlSetup(n))
        .map(([, v]) => v)
        .join('\n');
      return {
        mode: 'run',
        language: 'sql',
        files: { [entry]: p.files[entry] ?? '' },
        entry,
        stdin: '',
        setup: '',
        sqlSetup: setup,
        tests: [],
        timeMs: RUN_MS,
      };
    }
    const files = Object.fromEntries(Object.entries(p.files).filter(([n]) => runsIn(n, lang)));
    // the activity's hidden setup runs before the learner's code, as in the lesson (code@1)
    return { mode: 'run', language: lang, files, entry, stdin: p.stdin, setup: p.setup ?? '', sqlSetup: '', tests: [], timeMs: RUN_MS };
  }
  function setBusy(on: boolean): void {
    busy = on;
    runBtn.toggleAttribute('disabled', on || !project);
    debugBtn.toggleAttribute('disabled', on || !deps.debugger);
    stopBtn.hidden = !on && !info;
    langSel.disabled = on;
    runThisBtn.hidden = on || !thisFile();
    if (!on) {
      prog.hidden = true;
      pyFirst = false;
    }
  }
  /** a Run keeps a snapshot of the files (none when nothing changed since the last one) */
  function snapshot(p: Project): void {
    const h0 = store.history(p.id);
    const h1 = addSnapshot(h0, p.files, deps.now(), 'run');
    if (h1 !== h0) store.putHistory(p.id, h1);
  }
  const mb = (n: number): string => t('engine.common.sizeMB', { size: deps.num(Math.round(n / 1e5) / 10) });
  /** Python's first download: what it costs is said before, its progress shown while it comes */
  runners.onPyStatus(p => {
    if (gone() || !busy) return;
    if (p.phase === 'loading' && p.totalBytes && pyFirst) {
      prog.hidden = false;
      prog.max = Number(p.totalBytes);
      prog.value = Number(p.bytes) || 0;
      status.textContent = t('engine.act.py.loading', { done: mb(Number(p.bytes) || 0), total: mb(Number(p.totalBytes)) });
    } else if (p.phase === 'starting' || p.phase === 'loading') {
      if (!pyFirst) status.textContent = t('engine.act.py.starting');
      else prog.removeAttribute('value');
    } else if (p.phase === 'ready') {
      prog.hidden = true;
      status.textContent = doing === 'debug' ? k('tracing') : kc('running');
    }
  });
  /** the Python runner for the project, or null (said why) when Python cannot run here */
  async function python(p: Project): Promise<PyRunner | null> {
    if (!runners.pyAvailable()) {
      results.set(p.id, { r: { stdout: '', stderr: '', fail: 'unavailable' }, sql: null });
      lastResult = { stdout: '', stderr: '', fail: 'unavailable' };
      setView('out');
      return null;
    }
    const missing = await runners.pyMissing(p.packages ?? []);
    if (gone()) return null;
    if (missing) {
      pyFirst = true;
      status.textContent = k('pyFirst', { size: t('engine.common.sizeMB', { size: deps.num(Math.max(1, Math.round(missing / 1e6))) }) });
    }
    return runners.python(p.packages ?? []);
  }
  async function run(only?: string): Promise<void> {
    if (busy || !project) return;
    flush();
    const p = project;
    const entry = only && p.files[only] !== undefined ? only : p.entry;
    if (p.files[entry] === undefined) return;
    info?.abort();
    snapshot(p);
    const j = job(p, entry);
    doing = 'run';
    setBusy(true);
    status.textContent = kc('running');
    stopBtn.focus({ preventScroll: true });
    editor?.mark(null);
    let runner: CodeRunner | null;
    if (p.language === 'python') runner = await python(p);
    else runner = runners.sandbox();
    if (gone()) return;
    if (!runner) {
      setBusy(false);
      status.textContent = '';
      return;
    }
    let r: CodeRunResult;
    try {
      r = await runner.run(j);
    } catch (e) {
      console.warn('[noema] workshop run', e); // i18n-ignore (a console line)
      r = { stdout: '', stderr: '', fail: 'build' };
    }
    if (gone()) return;
    setBusy(false);
    results.set(p.id, { r, sql: null });
    if (openId() !== p.id) {
      // another project is open now: this result waits for its own project
      status.textContent = '';
      drawSide();
      return;
    }
    runBtn.focus({ preventScroll: true });
    lastResult = r;
    lastSql = null;
    status.textContent = r.fail === 'stopped' ? kc('stopped') : r.error || r.fail || r.timeout ? kc('runFailed') : kc('runDone');
    if (r.error?.line && (r.error.file ?? entry) === file) editor?.mark(r.error.line, 'error');
    view = 'out';
    drawOut();
    drawSide();
    // the SQL view: the result is shown now; the plan and the schema follow (not after a run that left no database to read)
    if (p.language === 'sql' && deps.sqlView && !r.fail && !r.timeout && r.error?.type !== 'SetupError')
      void sqlInfo(p.id, j.sqlSetup, j.files[entry] ?? '', r);
  }
  async function sqlInfo(pid: string, setup: string, query: string, r: CodeRunResult): Promise<void> {
    info?.abort();
    const ac = new AbortController();
    info = ac;
    stopBtn.hidden = false;
    let got: Awaited<ReturnType<SandboxRunner['sqlInfo']>>;
    try {
      got = await runners.sandbox().sqlInfo(setup, query, { signal: ac.signal });
    } catch (e) {
      console.warn('[noema] workshop sql info', e); // i18n-ignore (a console line)
      got = { fail: 'build' };
    }
    if (info === ac) {
      info = null;
      stopBtn.hidden = !busy;
    }
    if (gone() || (ac.signal.aborted && !('fail' in got && got.fail === 'stopped'))) return;
    const sql: SqlViewData =
      'fail' in got
        ? { result: r, infoFail: got.fail }
        : { result: r, plan: got.plan, schema: got.schema, ...(got.planError ? { planError: got.planError } : {}) };
    const res = results.get(pid);
    if (res?.r !== r) return; // a newer run of the project
    res.sql = sql;
    if (project?.id !== pid) return;
    lastSql = sql;
    if (view === 'out') drawOut();
  }
  function clearDebug(): void {
    dbg?.destroy();
    dbg = null;
    outBox.querySelector(':scope > .ws-dbg')?.remove(); // i18n-ignore (a selector)
    tlBox.replaceChildren();
    tlBox.hidden = true;
    editor?.mark(null);
  }
  async function debug(): Promise<void> {
    const D = deps.debugger;
    if (busy || !project || project.language !== 'python' || !D) return;
    flush();
    const p = project;
    info?.abort();
    snapshot(p);
    const entry = p.entry;
    const j = job(p, entry);
    doing = 'debug';
    setBusy(true);
    status.textContent = k('tracing');
    clearDebug();
    const runner = await python(p);
    if (gone()) return;
    if (!runner) {
      setBusy(false);
      status.textContent = '';
      return;
    }
    let trace: Awaited<ReturnType<typeof traceRun>>;
    try {
      trace = await D.traceRun(runner, { files: j.files, entry, stdin: j.stdin, setup: j.setup });
    } catch (e) {
      console.warn('[noema] workshop debug', e); // i18n-ignore (a console line)
      trace = { files: [], entry, steps: [], stdout: '', maxSteps: 0, fail: 'build' };
    }
    if (gone()) return;
    setBusy(false);
    status.textContent = '';
    if (openId() !== p.id) {
      drawSide(); // another project is open now: this trace is not its own
      return;
    }
    const ed = editor;
    if (!ed) return;
    if (!trace.steps.length) {
      // no trace at all: say why as Run would (the time, the runner, an error before the first line)
      lastResult = {
        stdout: trace.stdout,
        stderr: '',
        ...(trace.error ? { error: trace.error } : {}),
        ...(trace.timeout ? { timeout: true } : {}),
        ...(trace.fail ? { fail: trace.fail } : {}),
      };
      results.set(p.id, { r: lastResult, sql: null });
      setView('out');
      return;
    }
    const box = h('div', { class: 'ws-dbg' });
    outBox.append(box);
    tlBox.hidden = false;
    view = 'debug';
    dbg = D.mountDebugger(box, trace, {
      editor: ed,
      file: () => file,
      timelineBox: tlBox,
      // a step in another file of the project: the editor shows that file, with the step's line
      onStep: (_i, step) => {
        if (project?.id !== p.id) return;
        if (step.file && step.file !== file && project.files[step.file] !== undefined) {
          showFile(step.file);
          editor?.mark(step.line > 0 ? step.line : null, step.event === 'error' ? 'error' : 'step');
        }
      },
      t,
      num: deps.num,
    });
    drawOut();
    drawSide();
  }
  runBtn.addEventListener('click', () => {
    void run();
  });
  runThisBtn.addEventListener('click', () => {
    const f = thisFile();
    if (f) void run(f);
  });
  debugBtn.addEventListener('click', () => {
    void debug();
  });
  stopBtn.addEventListener('click', () => {
    info?.abort();
    if (busy) runners.stop();
  });
  stdin.addEventListener('input', saveSoon);
  newProjBtn.addEventListener('click', () => {
    newFree();
  });
  emptyNew.addEventListener('click', () => {
    newFree(langSel.value as WorkshopLanguage);
  });
  newFileBtn.addEventListener('click', newFile);

  /* ---------- the first project: the one open on this device, else the latest; none → the empty page ---------- */
  const cur = store.current();
  const first = (cur ? store.get(cur) : null) ?? byRecent(store.list())[0];
  if (first) open(first.id);
  else showEmpty();

  return {
    el,
    openActivity(a) {
      flush();
      const copy = activityCopy(a);
      const had = projectOfActivity(store.list(), a.activityId, a.subjectId ?? null);
      if (had) {
        const p = relink(had, a);
        if (p !== had) sayFailed(store.put(p));
        store.putHistory(p.id, { ...store.history(p.id), activity: copy });
        open(p.id);
        return;
      }
      const p = fromActivity(a, { id: store.newId(), name: freeName(a.title?.trim() || a.activityId, names()), now: deps.now() });
      if (!p) {
        status.textContent = k('cannotOpen');
        return;
      }
      create(p, { snapshots: [], activity: copy });
    },
    destroy() {
      flush();
      if (busy || info) {
        info?.abort();
        runners.stop();
      }
      life.over = true;
      clearTimeout(saveT);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      runners.onPyStatus(null);
      runners.release();
      clearTimeout(undoT);
      clearDebug();
      sqlView?.destroy();
      editor?.destroy();
    },
  };
}

/** a value of a result table as text */
const cell = (v: unknown): string =>
  v === null
    ? 'NULL'
    : typeof v === 'string'
      ? v
      : typeof v === 'number' || typeof v === 'bigint' || typeof v === 'boolean'
        ? String(v)
        : JSON.stringify(v);

function isMac(): boolean {
  const n = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(n.userAgentData?.platform ?? n.platform);
}
