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
 *
 * What the page never loses (review 2, X1 and X2): typing the store refused stays in the store's memory per project (opening any
 * project hands that copy back, and it is written once it can be); a change another device or tab made to the open project is
 * loaded when this page holds no change of its own, else this page's version stays and the other one goes to History (with "Load
 * the other version" and "Keep both"); a project deleted elsewhere is closed with "Keep a copy", never written back by a keystroke.
 */
import { EXAMPLES, isSqlSetup, type Example } from '../features/workshop/domain/examples.ts';
import {
  BROWSER_LANGUAGES,
  LANGUAGES,
  SERVER_LANGUAGES,
  activityCopy,
  addFile,
  addSnapshot,
  byRecent,
  deleteFile,
  duplicateFile,
  duplicateProject,
  freeName,
  fromActivity,
  isServerLanguage,
  languageOf,
  mainFile,
  newProject,
  projectOfActivity,
  relink,
  renameFile,
  renameProject,
  restoreFile,
  restoreSnapshot,
  runsIn,
  sameFiles,
  sameProject,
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
import { browserTip, cloudMark, cutMark, langName, serverLine, serverTip, serverVerdict, srvIcon } from '../runtimes/code/server-line.ts';
import { h } from './shell/dom.ts';
import type { MenuEntry } from './shell/dom.ts';

/** how a write went: saved, refused because the account is paused (in use on another device, just restored), or no space */
export type SaveResult = 'ok' | 'paused' | 'full';
/** how a history's write went: as a save, or saved with fewer snapshots because the account's histories are full (review W3) */
export type HistoryResult = SaveResult | 'trimmed';
/** the projects on this device (the piece keeps them in the account's store: workshop-store.ts, one store a page load) */
export interface WorkshopStore {
  /** the projects (without their histories); a project the store refused to write comes as it was given */
  list(): Project[];
  /** a project: the copy the store refused to write, if there is one, else the stored one */
  get(id: string): Project | null;
  /** the stored copy only (what another device or tab may have changed) */
  stored(id: string): Project | null;
  /** the project's key exists */
  has(id: string): boolean;
  /** writes a project; refused, the copy is kept in memory (get, unsaved, retry) unless keep is false (a project not made yet) */
  put(p: Project, o?: { keep?: boolean }): SaveResult;
  /** the ids of the projects with a copy the store refused (they stay until written, forgotten or removed: review X1) */
  unsaved(): string[];
  /** drops the refused copy of a project (it was deleted elsewhere and the page offered it as a copy) */
  forget(id: string): void;
  /** writes the refused copies whose projects still exist; the worst result */
  retry(): SaveResult;
  /** a project's snapshots and the activity's files as last handed over (read only when needed) */
  history(id: string): ProjectHistory;
  /** writes a project's history (only while the project exists), within the caps of the history (review W3) */
  putHistory(id: string, h: ProjectHistory): HistoryResult;
  remove(id: string): void;
  /** the project open on this device (not synced) */
  current(): string | null;
  setCurrent(id: string | null): void;
  count(): number;
  newId(): string;
  /** f hears the ids of the projects whose keys (project or history) changed elsewhere: the sync or another tab (review X2) */
  watch(f: (ids: readonly string[]) => void): () => void;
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
  /** the runner of the languages our server runs (code.run_server through our API: src/runtimes/code/server.ts) */
  server(): CodeRunner;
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
const LANG_NAME: Readonly<Record<WorkshopLanguage, string>> = Object.fromEntries(LANGUAGES.map(l => [l, langName(l)])) as Record<
  WorkshopLanguage,
  string
>;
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
    /** the stored copy of the open project as this page last read or wrote it: a change elsewhere is one that differs from it */
    base: Project | null = null,
    /** the files the trace ran: an edit since makes it out of date (review X6) */
    dbgFiles: Readonly<Record<string, string>> | null = null,
    dbgStale = false,
    /** the plan being asked that the learner stopped (any other stop, such as leaving the project, keeps no answer: X8) */
    userStopped: AbortController | null = null,
    /** the last Run kept fewer snapshots because the account's histories are full (said when it ends: W3) */
    trimNote = false,
    sideOpen = false,
    pyFirst = false,
    renaming: { kind: 'project' | 'file'; id: string } | null = null;
  /** each project's last result this visit (a run that ends after the learner opened another project waits for its own) */
  const results = new Map<string, { r: CodeRunResult; sql: SqlViewData | null; ask?: { setup: string; query: string } }>();
  const life = { over: false };
  const gone = (): boolean => life.over;
  /** the open project's id (read after an await: the learner may have opened another one meanwhile) */
  const openId = (): string | undefined => project?.id;
  /** the open project, read again (after a flush or an await, which may have closed it) */
  const openNow = (): Project | null => project;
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
  // two groups (the owner's pick 1 A): what runs in the browser, and what runs on our server (a cloud beside the picked one)
  const srvK = (key: string, vars?: Record<string, unknown>): string => t('engine.act.code.srv.' + key, vars);
  const tw = (key: string, vars?: Record<string, string | number>): string => t(key, vars);
  langSel.append(
    h('optgroup', { label: srvK('groupBrowser') }, ...BROWSER_LANGUAGES.map(l => h('option', { value: l }, LANG_NAME[l]))),
    h('optgroup', { label: '☁ ' + srvK('groupServer') }, ...SERVER_LANGUAGES.map(l => h('option', { value: l }, LANG_NAME[l]))), // i18n-ignore (a mark)
  );
  /** beside the list: the cloud of a server language, and the ⓘ of where the picked language runs (its limits on our server) */
  const langInfo = h('button', { type: 'button', class: 'ws-langinfo' }, srvIcon('info', 'ws-ic'));
  const langMark = h('span', { class: 'ws-langmark' }, langInfo);
  const markLang = (): void => {
    const l = langSel.value as WorkshopLanguage;
    const srv = isServerLanguage(l);
    const tip = srv ? serverTip(tw, deps.num, l) : browserTip(tw);
    langInfo.title = tip;
    langInfo.setAttribute('aria-label', tip);
    langMark.querySelector('.code-cloud')?.remove(); // i18n-ignore (a selector)
    if (srv) langMark.prepend(cloudMark(tw));
    langMark.classList.toggle('srv', srv);
  };
  // a tap (a phone has no tooltip): the status line says it
  langInfo.addEventListener('click', () => {
    status.textContent = langInfo.title;
  });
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
  const actBox = h('div', { class: 'ws-act' }, langSel, langMark, runBtn, debugBtn, stopBtn);
  const bar = h('div', { class: 'ws-bar' }, h('div', { class: 'ws-nav' }, backBtn, sideBtn), actBox);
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
  /** the trace no longer matches the code (an edit since): said above the memory picture, with Debug again (review X6) */
  const dbgAgain = h('button', { type: 'button', class: 'btn small ws-dbgagain' }, k('debugAgain'));
  const dbgNote = h('div', { class: 'ws-dbgold', role: 'status', hidden: true }, h('span', {}, k('debugOld')), dbgAgain);
  const outCol = h('div', { class: 'ws-outcol' }, stdinBox, tabs, dbgNote, outBox);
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
  /** with no project the language list moves here, beside New, labelled (it picks the language of New: review X12) */
  const emptyLang = h('label', { class: 'ws-emptylang' }, h('span', {}, k('language')));
  const empty = h(
    'section',
    { class: 'ws-empty', hidden: true },
    h('h2', {}, k('emptyTitle')),
    h('p', { class: 'muted' }, k('emptyLine')),
    h('div', { class: 'ws-emptyrow' }, emptyLang, emptyNew),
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
  /** what a save came to: the other projects the store refused are tried again too, the status says the worst, and while any
      stays unwritten a retry waits */
  function settle(r: SaveResult): void {
    const rest = store.unsaved().some(id => id !== project?.id) ? store.retry() : 'ok';
    dirty = !!project && store.unsaved().includes(project.id);
    sayFailed(r !== 'ok' ? r : rest);
    if (store.unsaved().length && saveT === undefined) saveT = setTimeout(flush, RETRY_MS); // tried again a little later too
  }
  /** the open project as it is now, written to the store (a refusal keeps it in the store's memory, dirty, and says why); a
      project whose key is gone was deleted elsewhere: it is closed with "Keep a copy", never written back (review X2) */
  function save(p: Project): void {
    if (!store.has(p.id)) {
      goneElsewhere(p);
      return;
    }
    project = p;
    if (dbg && dbgFiles && !sameFiles(p.files, dbgFiles)) markStale();
    const r = store.put(p);
    if (r === 'ok') base = p;
    settle(r);
  }
  /** the open project with the editor's text and the Input box in it (nothing written) */
  function withTyping(p: Project): Project {
    let next = p;
    if (editor && file) {
      const n = setFile(next, file, editor.get(), deps.now());
      if (n !== null) next = n;
    }
    if (stdin.value !== next.stdin) next = { ...next, stdin: stdin.value, updatedAt: deps.now() };
    return next;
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
    else if (store.unsaved().length) settle('ok'); // the other projects' refused copies
  }
  const onHide = (): void => {
    if (document.visibilityState === 'hidden') flush();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onHide);

  /* ---------- the undo bar (and the notices of changes made elsewhere) ---------- */
  function notice(text: string, actions: readonly (readonly [label: string, cls: string, run: () => void])[], ms = UNDO_MS): void {
    clearTimeout(undoT);
    const btns = actions.map(([label, cls, run]) => {
      const b = h('button', { type: 'button', class: 'btn small ' + cls }, label);
      b.addEventListener('click', () => {
        clearTimeout(undoT);
        undoBar.hidden = true;
        run();
      });
      return b;
    });
    undoBar.replaceChildren(h('span', {}, text), ...btns);
    undoBar.hidden = false;
    undoT = setTimeout(() => {
      undoBar.hidden = true;
    }, ms);
  }
  const offerUndo = (text: string, undo: () => void): void => {
    notice(text, [[k('undo'), 'ws-undobtn', undo]]);
  };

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
        onChange: () => {
          saveSoon();
          if (dbg && !dbgStale) markStale();
        },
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
            disabled: busy,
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
    markLang();
    exList.replaceChildren(...(p ? exampleItems() : [])); // with none, the empty card lists them
    sideLabel.textContent = p ? (file ? `${p.name} · ${file}` : p.name) : k('projects');
    filesHead.hidden = !p;
    fileList.hidden = !p;
    exBox.hidden = !p; // with no project the empty card lists the examples (once: review X12)
    backBtn.hidden = !p?.from;
    stdinBox.hidden = !p || p.language === 'sql'; // SQL reads no input
    debugBtn.hidden = p?.language !== 'python';
    debugBtn.toggleAttribute('disabled', !deps.debugger || busy);
    if (!deps.debugger) debugBtn.title = k('debugSoon');
    runBtn.toggleAttribute('disabled', busy || !p);
    runBtn.hidden = !p; // nothing to run (review X12)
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
    // the language list: in the bar for a project, beside New (labelled) with none
    if (none && langSel.parentElement !== emptyLang) emptyLang.append(langSel, langMark);
    else if (!none && langSel.parentElement !== actBox) actBox.prepend(langSel, langMark);
    markLang();
    if (none) {
      emptyNewLabel.textContent = k('langNew', { lang: LANG_NAME[langSel.value as WorkshopLanguage] });
      emptyList.replaceChildren(...exampleItems());
    }
  }

  /* ---------- projects ---------- */
  function open(id: string): void {
    flush(); // first: the typing of the last moments is saved before the project is read again
    // the copy the store refused, if any (the open project's own typing too): it is never dropped for the stored one (review X1)
    const p = store.get(id);
    if (!p) return;
    const same = project?.id === p.id;
    if (!same) leaveProject();
    hideAsk();
    project = p;
    base = store.stored(p.id);
    dirty = store.unsaved().includes(p.id);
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
    // the plan and the schema of the last Run were still being asked when the learner left: asked again (review X8)
    if (!same && res?.ask && !res.sql && p.language === 'sql') void sqlInfo(p.id, res.ask.setup, res.ask.query, res.r);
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
    store.setCurrent(null);
    lastResult = null;
    lastSql = null;
    dropEditor();
    drawMain();
    drawSide();
  }
  function create(p: Project, h0?: ProjectHistory): boolean {
    flush();
    const r = store.put(p, { keep: false }); // refused, it is not made: nothing to write later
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
    if (busy) return; // not under a Run (review X5)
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

  /* ---------- changes made elsewhere: the sync, another tab (review X2) ---------- */
  /** the open project's key is gone (deleted on another device or in another tab): closed, never written back; the version this
      page held is offered as a copy */
  function goneElsewhere(p: Project): void {
    const mine = project?.id === p.id ? withTyping(project) : p;
    clearTimeout(saveT);
    saveT = undefined;
    store.forget(p.id);
    results.delete(p.id);
    if (project?.id === p.id) {
      project = null;
      dirty = false;
      const next = byRecent(store.list())[0];
      if (next) open(next.id);
      else showEmpty();
    }
    deps.changed();
    offerCopy(mine);
  }
  function offerCopy(mine: Project): void {
    notice(
      k('goneElsewhere', { name: mine.name }),
      [
        [
          k('keepCopy'),
          'ws-keepcopy',
          () => {
            create({ ...mine, id: store.newId(), name: freeName(mine.name, names()), updatedAt: deps.now() });
          },
        ],
      ],
      UNDO_MS * 4,
    );
  }
  /** the open project changed elsewhere: loaded when this page holds no change of its own; else this page's version stays and
      the other one goes to History, with "Load the other version" and "Keep both" */
  function changedElsewhere(p: Project, theirs: Project): void {
    if (base && sameProject(theirs, base)) return; // the project's key holds what it held (its history changed, or nothing)
    const mine = withTyping(p);
    if (sameProject(theirs, mine)) {
      // the same as here (this page's own write, or the same edit): nothing to do but forget a refused copy that is now stored
      base = theirs;
      if (dirty) {
        store.forget(p.id);
        project = theirs;
        dirty = false;
        settle('ok');
      }
      return;
    }
    const clean = !dirty && sameProject(mine, p);
    if (clean) {
      load(theirs);
      return;
    }
    const at = deps.now();
    store.putHistory(p.id, addSnapshot(store.history(p.id), theirs.files, at, 'other'));
    clearTimeout(saveT);
    saveT = undefined;
    save({ ...mine, updatedAt: Math.max(at, theirs.updatedAt + 1) }); // this page's version stays, newer than the other
    notice(
      k('changedElsewhere', { name: mine.name }),
      [
        [
          k('loadOther'),
          'ws-loadother',
          () => {
            flush();
            const cur = project;
            if (cur?.id !== p.id) return;
            store.putHistory(cur.id, addSnapshot(store.history(cur.id), cur.files, deps.now(), 'restore'));
            const back: Project = { ...theirs, updatedAt: deps.now() };
            save(back);
            if (project?.id === p.id) load(back);
          },
        ],
        [
          k('keepBoth'),
          'ws-keepboth',
          () => {
            create(duplicateProject(theirs, { id: store.newId(), name: freeName(theirs.name, names()), now: deps.now() }));
          },
        ],
      ],
      UNDO_MS * 4,
    );
  }
  /** shows another copy of the open project (the editor keeps its caret when the open file's text is the same) */
  function load(next: Project): void {
    const was = file;
    project = next;
    base = next;
    dirty = false;
    if (dbg && dbgFiles && !sameFiles(next.files, dbgFiles)) markStale();
    if (stdin.value !== next.stdin) stdin.value = next.stdin;
    const f = next.files[was] !== undefined ? was : next.entry;
    if (f === was && editor && editor.get() !== next.files[f]) editor.set(next.files[f] ?? '', false);
    else if (f !== was) {
      file = '';
      showFile(f);
    }
    drawSide();
    if (view === 'history') drawOut();
  }
  function elsewhere(ids: readonly string[]): void {
    const p = project;
    if (p && ids.includes(p.id)) {
      const theirs = store.stored(p.id);
      if (!store.has(p.id)) goneElsewhere(p);
      else if (theirs) changedElsewhere(p, theirs);
    }
    // a refused copy of another project that was deleted elsewhere: offered as a copy, not written back
    for (const id of store.unsaved())
      if (id !== project?.id && ids.includes(id) && !store.has(id)) {
        const c = store.get(id);
        store.forget(id);
        if (c) offerCopy(c);
      }
    if (!project) {
      const next = byRecent(store.list())[0];
      if (next) open(next.id);
      else drawMain();
    }
    if (!renaming) drawSide();
    if (view === 'history' && project && ids.includes(project.id)) drawOut();
    deps.changed();
  }
  const unwatch = store.watch(ids => {
    if (!gone()) elsewhere(ids);
  });

  /* ---------- the language list: a new project in that language, or convert the open one (asked, never by itself) ---------- */
  function hideAsk(): void {
    ask.hidden = true;
    ask.replaceChildren();
    if (project) langSel.value = project.language;
    markLang();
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
    if (busy) return; // not under a Run: its result would show on the other language (review X5)
    flush();
    const p = project;
    if (!p) return;
    const r = setLanguage(p, to, deps.now());
    if (!r) {
      status.textContent = k('full');
      langSel.value = p.language;
      markLang();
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
    markLang();
    askLanguage(langSel.value as WorkshopLanguage);
  });

  /* ---------- files ---------- */
  function newFile(): void {
    flush();
    const p = project;
    if (!p) return;
    const a = addFile(p, mainFile(p.language), deps.now());
    if (!a) {
      status.textContent = k('full');
      return;
    }
    save(a.project);
    showFile(a.name);
    startRename('file', a.name);
  }
  function dupFile(name: string): void {
    flush();
    if (!project) return;
    const d = duplicateFile(project, name, deps.now());
    if (!d) {
      status.textContent = k('full');
      return;
    }
    save(d.project);
    showFile(d.name);
  }
  function delFile(name: string): void {
    flush();
    const p = project;
    if (!p) return;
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
    drawDbgNote();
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
        const b = h('button', { type: 'button', class: 'btn small ws-restore', title: k('restoreTip') }, k('restore')) as HTMLButtonElement;
        b.disabled = busy; // not under a Run (review X5)
        b.addEventListener('click', () => {
          if (busy) return;
          flush();
          const cur = project;
          if (!cur) return;
          const r = restoreSnapshot(cur, store.history(cur.id), s.at, deps.now());
          if (!r) return;
          const was = file; // the open file stays open when the snapshot has it
          const kept = store.putHistory(cur.id, r.history);
          save(r.project);
          if (project?.id !== cur.id) return; // deleted elsewhere meanwhile
          file = '';
          showFile(r.project.files[was] !== undefined ? was : r.project.entry);
          status.textContent = k('restored') + (kept === 'trimmed' ? ' ' + k('historyFull') : '');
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
    if (r.server) {
      // a run on our server: one status line at the top of the console (the owner's pick 2 B), then what the program printed
      box.append(serverLine(r.server, { t: tw, num: deps.num, goto: goLine }));
      if (r.stdout) box.append(h('pre', { class: 'code-stream' }, r.stdout));
      if (r.stderr) box.append(h('pre', { class: 'code-stream e' }, r.stderr));
      if (r.server.truncated) box.append(h('p', { class: 'code-none code-cut' }, cutMark(r.server, tw, deps.num)));
      if (!r.server.blocked && !r.stdout && !r.stderr) box.append(h('p', { class: 'code-none' }, kc('noOutput')));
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
  /** "Go to line N" of a compile error: that file open, the line marked and scrolled to, the caret in the editor */
  function goLine(line: number, at?: string): void {
    const p = project;
    if (!p) return;
    const f = at && p.files[at] !== undefined ? at : p.entry;
    if (file !== f) showFile(f);
    editor?.mark(line, 'error');
    editor?.focus();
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
    // what would change the project's language or files under the Run is closed or off until it ends (review X5)
    if (on) hideAsk();
    for (const b of outBox.querySelectorAll<HTMLButtonElement>('.ws-restore')) b.disabled = on;
    if (!on) {
      prog.hidden = true;
      pyFirst = false;
    }
  }
  /** a Run keeps a snapshot of the files (none when nothing changed since the last one) */
  function snapshot(p: Project): void {
    const h0 = store.history(p.id);
    const h1 = addSnapshot(h0, p.files, deps.now(), 'run');
    trimNote = h1 !== h0 && store.putHistory(p.id, h1) === 'trimmed';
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
    const p = openNow();
    if (!p) return; // deleted elsewhere: the flush closed it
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
    const srv = isServerLanguage(p.language);
    if (srv) {
      // the console says it at once: the program went to our server (its phases' times come with the answer)
      status.textContent = srvK('running');
      for (const c of [...outBox.children]) if (c !== sqlBox && !c.classList.contains('ws-dbg')) c.remove();
      outBox.append(h('div', { class: 'code-out ws-result' }, serverLine('busy', { t: tw, num: deps.num })));
    }
    if (p.language === 'python') runner = await python(p);
    else if (srv) runner = runners.server();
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
    // the result belongs to the project as it ran: not to it once converted to another language meanwhile (review X5)
    const nowP = openNow();
    if (nowP?.id === p.id && nowP.language !== p.language) {
      status.textContent = '';
      drawSide();
      return;
    }
    const sqlAsk =
      p.language === 'sql' && deps.sqlView && !r.fail && !r.timeout && r.error?.type !== 'SetupError'
        ? { setup: j.sqlSetup, query: j.files[entry] ?? '' }
        : undefined;
    results.set(p.id, { r, sql: null, ...(sqlAsk ? { ask: sqlAsk } : {}) });
    if (openId() !== p.id) {
      // another project is open now: this result waits for its own project
      status.textContent = '';
      drawSide();
      return;
    }
    runBtn.focus({ preventScroll: true });
    lastResult = r;
    lastSql = null;
    const srvTone = r.server ? serverVerdict(r.server, tw, deps.num) : null;
    status.textContent =
      (r.fail === 'stopped'
        ? kc('stopped')
        : r.server?.blocked && srvTone
          ? srvTone.text
          : r.error || r.fail || r.timeout || (srvTone && srvTone.tone !== 'ok')
            ? kc('runFailed')
            : kc('runDone')) + (trimNote ? ' ' + k('historyFull') : '');
    if (r.error?.line && (r.error.file ?? entry) === file) editor?.mark(r.error.line, 'error');
    view = 'out';
    drawOut();
    drawSide();
    // the SQL view: the result is shown now; the plan and the schema follow (not after a run that left no database to read)
    if (sqlAsk) void sqlInfo(p.id, sqlAsk.setup, sqlAsk.query, r);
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
    // stopped by anything but the learner's Stop (a new Run, leaving the project): no answer is kept, so the plan is asked again
    // when the learner comes back (review X8)
    if (gone() || (ac.signal.aborted && userStopped !== ac)) return;
    if (userStopped === ac) userStopped = null;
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
    dbgFiles = null;
    dbgStale = false;
    drawDbgNote();
    outBox.querySelector(':scope > .ws-dbg')?.remove(); // i18n-ignore (a selector)
    tlBox.replaceChildren();
    tlBox.hidden = true;
    editor?.mark(null);
  }
  async function debug(): Promise<void> {
    const D = deps.debugger;
    if (busy || !project || project.language !== 'python' || !D) return;
    flush();
    const p = openNow();
    if (!p) return; // deleted elsewhere: the flush closed it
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
    if (openId() !== p.id || openNow()?.language !== 'python') {
      drawSide(); // another project is open now (or it is no longer Python): this trace is not its own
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
    dbgFiles = p.files;
    dbgStale = false;
    // the debugger marks the step's line; out of date (an edit since), it marks nothing (review X6)
    const marks: CodeEditor = {
      ...ed,
      mark: (line, kind) => {
        if (!dbgStale) editor?.mark(line, kind);
      },
    };
    dbg = D.mountDebugger(box, trace, {
      editor: marks,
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
    const typed = openNow();
    if (typed && !sameFiles(withTyping(typed).files, p.files)) markStale(); // typed while it traced
    drawOut();
    drawSide();
  }
  /** the trace no longer matches the code: it says so, its lines are no longer marked, and Debug again is offered */
  function markStale(): void {
    if (!dbg || dbgStale) return;
    dbgStale = true;
    editor?.mark(null);
    drawDbgNote();
  }
  function drawDbgNote(): void {
    const on = !!dbg && dbgStale && view === 'debug';
    dbgNote.hidden = !on;
    outBox.classList.toggle('ws-stale', !!dbg && dbgStale);
    tlBox.classList.toggle('ws-stale', !!dbg && dbgStale);
  }
  dbgAgain.addEventListener('click', () => {
    void debug();
  });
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
    if (info) userStopped = info;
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
  // copies the store refused before this visit: tried again now (the status says what came of it); one whose project was deleted
  // meanwhile is offered as a copy
  for (const id of store.unsaved())
    if (!store.has(id)) {
      const c = store.get(id);
      store.forget(id);
      if (c) offerCopy(c);
    }
  if (store.unsaved().length) flush();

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
      unwatch();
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
