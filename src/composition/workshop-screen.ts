/**
 * The code workshop's page (#/playground; docs/INTERACTIVE_CODE.md "The code workshop", docs/UI_MAP.md "Code workshop"): the learner's projects
 * and their files in a side list (it folds into one button on a phone), the language, Run, Debug (Python), Stop, the Input box,
 * and the output beside the editor (below it under 640 px). It reuses code@1's parts: the editor door (createEditor), the browser
 * sandbox (JavaScript, TypeScript, SQL) and the Python runner on the app's Pyodide service; the SQL view (Result · Plan · Schema)
 * and the Python debugger (the memory picture) come in as plugins (workshop-piece.ts). Projects are pure data
 * (src/features/workshop/domain): this file draws them and keeps them through the store the page gives it.
 */
import { EXAMPLES, examplesOf, isSqlSetup, type Example } from '../features/workshop/domain/examples.ts';
import {
  EXT,
  LANGUAGES,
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
  renameFile,
  renameProject,
  restoreFile,
  restoreSnapshot,
  runsIn,
  setEntry,
  setFile,
  setLanguage,
  withBack,
  type ActivityFiles,
  type Project,
  type WorkshopLanguage,
} from '../features/workshop/domain/projects.ts';
import { createPyService } from '../runtimes/py-module/runner.ts';
import { createEditor, type CodeEditor } from '../runtimes/code/editor-door.ts';
import type { mountDebugger, traceRun } from '../runtimes/code/debug/index.ts';
import { createPythonRunner } from '../runtimes/code/python.ts';
import { createSandboxRunner, type SandboxRunner } from '../runtimes/code/sandbox.ts';
import type { SqlViewData, SqlView } from '../runtimes/code/sqlview.ts';
import type { CodeJob, CodeRunner, CodeRunResult } from '../runtimes/code/types.ts';
import type { RuntimeHost } from '../runtimes/types.ts';
import { h } from './shell/dom.ts';
import type { MenuEntry } from './shell/dom.ts';

/** the projects on this device (the page keeps them in the account's store: shell/workshop-page.ts) */
export interface WorkshopStore {
  list(): Project[];
  get(id: string): Project | null;
  /** false: it could not be saved (the device's storage is full) */
  put(p: Project): boolean;
  remove(id: string): void;
  current(): string | null;
  setCurrent(id: string | null): void;
  newId(): string;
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
  opts: { t: (key: string, vars?: Record<string, unknown>) => string; num: (n: number) => string },
) => SqlView;

export interface WorkshopDeps {
  readonly store: WorkshopStore;
  /** the app's words (engine.* keys) */
  readonly t: (key: string, vars?: Record<string, unknown>) => string;
  readonly num: (n: number) => string;
  readonly now: () => number;
  /** the frame's ⋮ menu button */
  readonly menuButton: (items: () => readonly MenuEntry[], o: { label: string; cls?: string }) => HTMLElement;
  readonly go: (hash: string) => void;
  /** what the runners need of the app (the engine's files, the deployment's settings, the activity protocol's envelope) */
  readonly host: Pick<RuntimeHost, 'asset' | 'warn' | 'config' | 'message'>;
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
  const { store, t } = deps;
  const k = (key: string, vars?: Record<string, unknown>): string => t('engine.workshop.' + key, vars);
  const kc = (key: string, vars?: Record<string, unknown>): string => t('engine.act.code.' + key, vars);
  let project: Project | null = null,
    file = '',
    editor: CodeEditor | null = null,
    editorLang = '',
    saveT: ReturnType<typeof setTimeout> | undefined,
    undoT: ReturnType<typeof setTimeout> | undefined,
    busy = false,
    view: 'out' | 'debug' | 'history' = 'out',
    lastResult: CodeRunResult | null = null,
    lastSql: SqlViewData | null = null,
    sqlView: SqlView | null = null,
    dbg: { destroy(): void } | null = null,
    sideOpen = false,
    renaming: { kind: 'project' | 'file'; id: string } | null = null;
  /** the activity's files as "Open in workshop" handed them over this visit (for "Take the exercise's code again") */
  const handed = new Map<string, ActivityFiles>();
  const life = { over: false };
  const gone = (): boolean => life.over;

  /* ---------- the runners: made when first needed ---------- */
  const hidden = h('div', { class: 'code-runner ws-hidden', 'aria-hidden': 'true' });
  let sandbox: SandboxRunner | null = null;
  let py: ReturnType<typeof createPythonRunner> | null = null;
  let pyService: ReturnType<typeof createPyService> | null = null;
  const sb = (): SandboxRunner => (sandbox ??= createSandboxRunner(deps.host, hidden));
  const pyS = (): ReturnType<typeof createPyService> => (pyService ??= createPyService(deps.host));
  const pyR = (): ReturnType<typeof createPythonRunner> =>
    (py ??= createPythonRunner(pyS(), { id: 'workshop', runtime: 'code@1', timeMs: RUN_MS }, hidden, undefined, {
      match: (p, s, ms) => sb().matchRegex(p, s, ms),
      close: () => undefined,
    }));

  /* ---------- the page ---------- */
  const status = h('div', { class: 'ws-status', role: 'status', 'aria-live': 'polite' });
  const undoBar = h('div', { class: 'ws-undo', role: 'status', 'aria-live': 'polite', hidden: true });
  const backBtn = h('button', { type: 'button', class: 'btn small ws-back', hidden: true, title: k('backTip') }, icon('back'), k('back'));
  backBtn.addEventListener('click', () => {
    const b = project?.from?.back;
    if (b) deps.go(b);
  });
  const sideBtn = h(
    'button',
    { type: 'button', class: 'btn small ws-sidebtn', 'aria-expanded': 'false', title: k('sideTip') },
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
  const debugBtn = h('button', { type: 'button', class: 'btn small ws-debug', title: k('debugTip') }, icon('bug'), k('debug'));
  const stopBtn = h('button', { type: 'button', class: 'btn small ws-stop', hidden: true }, icon('stop'), kc('stop'));
  const bar = h('div', { class: 'ws-bar' }, backBtn, sideBtn, langSel, h('span', { class: 'ws-grow' }), runBtn, debugBtn, stopBtn);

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
  const exList = h('ul', { class: 'ws-list ws-examples' });
  const exBox = h('details', { class: 'ws-ex' }, h('summary', {}, k('examples')), exList);
  const side = h(
    'aside',
    { class: 'ws-side', 'aria-label': k('sideTip') },
    h('div', { class: 'ws-head' }, h('h2', {}, k('projects')), newProjBtn),
    projList,
    h('div', { class: 'ws-head' }, h('h2', {}, k('files')), newFileBtn),
    fileList,
    exBox,
  );
  const edBox = h('div', { class: 'code-ed ws-ed' });
  /** the debugger's timeline, above the editor (decision 4 B: the memory picture) */
  const tlBox = h('div', { class: 'ws-tl', hidden: true });
  const stdin = h('textarea', { class: 'code-in', rows: 3, spellcheck: 'false', 'aria-label': kc('input') }) as HTMLTextAreaElement;
  const stdinBox = h('details', { class: 'code-stdin ws-stdin' }, h('summary', {}, kc('input')), stdin) as HTMLDetailsElement;
  const tabs = h('div', { class: 'ws-tabs', role: 'tablist', 'aria-label': k('views') });
  const outBox = h('div', { class: 'ws-out', role: 'tabpanel', tabindex: '0' });
  const outCol = h('div', { class: 'ws-outcol' }, stdinBox, tabs, outBox);
  const split = h('div', { class: 'ws-split' }, h('div', { class: 'ws-edcol' }, tlBox, edBox, status), outCol);
  const el = h('div', { class: 'ws' }, bar, h('div', { class: 'ws-body' }, side, split), undoBar, hidden);

  /* ---------- saving ---------- */
  function save(p: Project): void {
    project = p;
    if (!store.put(p)) status.textContent = k('saveFailed');
  }
  const saveSoon = (): void => {
    clearTimeout(saveT);
    saveT = setTimeout(flush, SAVE_MS);
  };
  function flush(): void {
    clearTimeout(saveT);
    saveT = undefined;
    if (!project || !editor || !file) return;
    const next = setFile(project, file, editor.get(), deps.now());
    if (next === null) {
      status.textContent = k('full');
      return;
    }
    if (next !== project) save(next);
  }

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
    const got = p.from ? handed.get(p.id) : undefined;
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
      got
        ? {
            label: k('refresh'),
            sub: k('refreshSub'),
            run: () => {
              refreshFromActivity(p, got);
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
    const code = languageOf(name) === p.language;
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
              save(setEntry(p, name, deps.now()));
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

  function drawSide(): void {
    const list = byRecent(store.list());
    projList.replaceChildren(
      ...list.map(p => {
        const on = p.id === project?.id;
        const li = h('li', { class: 'ws-row' + (on ? ' on' : ''), 'data-project': p.id });
        if (renaming?.kind === 'project' && renaming.id === p.id)
          li.append(
            renameInput(p.name, v => {
              const r = v === null ? null : renameProject(p, v, deps.now());
              if (r && r !== p) {
                store.put(r);
                if (project?.id === r.id) project = r;
              } else if (v !== null && v.trim() === '') status.textContent = k('badName');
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
              const b = h(
                'button',
                { type: 'button', class: 'ws-item', 'aria-current': n === file ? 'true' : null, title: n === p.entry ? k('runsFirst') : n },
                h('span', { class: 'ws-name' }, n),
                n === p.entry ? h('span', { class: 'ws-entry', 'aria-label': k('runsFirst') }, icon('play')) : null,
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
    const lang = p?.language ?? 'python';
    exList.replaceChildren(
      ...examplesOf(lang).map(ex => {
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
    );
    sideLabel.textContent = p ? (file ? `${p.name} · ${file}` : p.name) : k('projects');
    if (p) langSel.value = p.language;
    backBtn.hidden = !p?.from;
    stdinBox.hidden = p?.language === 'sql'; // SQL reads no input
    debugBtn.hidden = p?.language !== 'python';
    debugBtn.toggleAttribute('disabled', !deps.debugger || busy);
    if (!deps.debugger) debugBtn.title = k('debugSoon');
  }

  /* ---------- projects ---------- */
  function open(id: string): void {
    const p = store.get(id);
    if (!p) return;
    flush();
    const same = project?.id === p.id;
    project = p;
    store.setCurrent(p.id);
    stdin.value = p.stdin;
    stdinBox.open = !!p.stdin;
    lastResult = null;
    lastSql = null;
    clearDebug();
    const f = same && file && p.files[file] !== undefined ? file : p.entry;
    file = '';
    showFile(f);
    if (view === 'debug') view = 'out';
    drawOut();
    drawSide();
  }
  function create(p: Project): void {
    if (!store.put(p)) {
      status.textContent = k('saveFailed');
      return;
    }
    deps.changed();
    open(p.id);
  }
  const names = (): string[] => store.list().map(p => p.name);
  function newFree(): void {
    const lang = project?.language ?? 'python';
    create(newProject({ id: store.newId(), name: freeName(k('newName'), names()), language: lang, now: deps.now() }));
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
    store.remove(p.id);
    if (project?.id === p.id) {
      project = null;
      file = '';
      const next = byRecent(store.list())[0];
      if (next) open(next.id);
      else create(newProject({ id: store.newId(), name: k('newName'), language: kept.language, now: deps.now() }));
    }
    drawSide();
    deps.changed();
    offerUndo(k('deleted', { name: kept.name }), () => {
      store.put(kept);
      deps.changed();
      open(kept.id);
    });
  }
  function refreshFromActivity(p: Project, a: ActivityFiles): void {
    flush();
    const cur = store.get(p.id) ?? p;
    const fresh = fromActivity(a, { id: cur.id, name: cur.name, now: deps.now() });
    if (!fresh) return;
    save({
      ...addSnapshot(cur, deps.now(), 'activity'),
      files: fresh.files,
      entry: fresh.entry,
      language: fresh.language,
      updatedAt: deps.now(),
    });
    file = '';
    showFile(fresh.entry);
    status.textContent = k('refreshed');
  }

  /* ---------- files ---------- */
  function newFile(): void {
    const p = project;
    if (!p) return;
    flush();
    const a = addFile(p, `main.${EXT[p.language]}`, deps.now());
    if (!a) {
      status.textContent = k('full');
      return;
    }
    save(a.project);
    showFile(a.name);
    startRename('file', a.name);
  }
  function dupFile(name: string): void {
    const p = project;
    if (!p) return;
    flush();
    const d = duplicateFile(p, name, deps.now());
    if (!d) {
      status.textContent = k('full');
      return;
    }
    save(d.project);
    showFile(d.name);
  }
  function delFile(name: string): void {
    const p = project;
    if (!p) return;
    flush();
    const d = deleteFile(p, name, deps.now());
    if (!d) return;
    save(d.project);
    if (file === name) {
      file = '';
      showFile(d.project.entry);
    } else drawSide();
    const pid = p.id;
    offerUndo(k('fileDeleted', { name }), () => {
      const cur = store.get(pid);
      if (!cur) return;
      const back = restoreFile(cur, d.undo, deps.now());
      store.put(back);
      if (project?.id === pid) {
        project = back;
        showFile(d.undo.name in back.files ? d.undo.name : file);
      }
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
  }
  function drawOut(): void {
    drawTabs();
    for (const c of [...outBox.children]) if (!c.classList.contains('ws-dbg')) c.remove();
    const dbgEl = outBox.querySelector<HTMLElement>(':scope > .ws-dbg'); // i18n-ignore (a selector)
    if (dbgEl) dbgEl.hidden = view !== 'debug';
    tlBox.hidden = view !== 'debug' || !dbg;
    if (view !== 'out') {
      sqlView?.destroy();
      sqlView = null;
    }
    if (view === 'history') {
      outBox.append(historyEl());
      return;
    }
    if (view === 'debug') return;
    if (project?.language === 'sql' && deps.sqlView) {
      const box = h('div', { class: 'ws-sql' });
      outBox.append(box);
      sqlView?.destroy();
      sqlView = deps.sqlView(box, lastSql ?? { result: lastResult }, { t, num: deps.num });
      return;
    }
    outBox.append(resultEl(lastResult));
  }
  function historyEl(): HTMLElement {
    const p = project;
    const snaps = p ? [...p.snapshots].reverse() : [];
    if (!snaps.length) return h('p', { class: 'code-none' }, k('historyEmpty'));
    const fmt = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'short', timeStyle: 'medium' });
    return h(
      'ol',
      { class: 'ws-history' },
      ...snaps.map(s => {
        const b = h('button', { type: 'button', class: 'btn small ws-restore', title: k('restoreTip') }, k('restore'));
        b.addEventListener('click', () => {
          const cur = project;
          if (!cur) return;
          flush();
          const r = restoreSnapshot(store.get(cur.id) ?? cur, s.at, deps.now());
          if (!r) return;
          save(r);
          file = '';
          showFile(r.files[file] !== undefined ? file : r.entry);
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
    return { mode: 'run', language: lang, files, entry, stdin: stdin.value, setup: '', sqlSetup: '', tests: [], timeMs: RUN_MS };
  }
  /** the file Run starts: the open file when it is code of the project's language, else the project's entry */
  function entryNow(): string {
    const p = project;
    if (!p) return '';
    if (
      file &&
      languageOf(file) === p.language &&
      !(p.language === 'sql' && isSqlSetup(file) && p.files[p.entry] !== undefined && file !== p.entry && !isSqlSetup(p.entry))
    )
      return file;
    return p.entry;
  }
  function setBusy(on: boolean): void {
    busy = on;
    runBtn.toggleAttribute('disabled', on);
    debugBtn.toggleAttribute('disabled', on || !deps.debugger);
    stopBtn.hidden = !on;
    langSel.disabled = on;
  }
  async function run(): Promise<void> {
    if (busy || !project) return;
    flush();
    const p0 = project,
      entry = entryNow();
    if (entry !== p0.entry) save(setEntry(p0, entry, deps.now()));
    const p = addSnapshot(project, deps.now(), 'run');
    if (p !== project) save(p);
    const j = job(p, entry);
    let runner: CodeRunner;
    if (p.language === 'python') {
      if (!pyS().available()) {
        lastResult = { stdout: '', stderr: '', fail: 'unavailable' };
        setView('out');
        return;
      }
      runner = pyR();
    } else runner = sb();
    setBusy(true);
    status.textContent = kc('running');
    stopBtn.focus({ preventScroll: true });
    editor?.mark(null);
    let r: CodeRunResult;
    try {
      r = await runner.run(j);
    } catch (e) {
      deps.host.warn('[noema] workshop run', e); // i18n-ignore (a console line)
      r = { stdout: '', stderr: '', fail: 'build' };
    }
    if (gone()) return;
    setBusy(false);
    runBtn.focus({ preventScroll: true });
    lastResult = r;
    lastSql = null;
    status.textContent = r.fail === 'stopped' ? kc('stopped') : r.error || r.fail || r.timeout ? kc('runFailed') : kc('runDone');
    if (r.error?.line && (r.error.file ?? entry) === file) editor?.mark(r.error.line, 'error');
    if (p.language === 'sql' && deps.sqlView && !r.fail) {
      const info = await sb().sqlInfo(j.sqlSetup, j.files[entry] ?? '');
      if (gone()) return;
      lastSql =
        'fail' in info
          ? { result: r, infoFail: info.fail }
          : { result: r, plan: info.plan, schema: info.schema, ...(info.planError ? { planError: info.planError } : {}) };
    }
    view = 'out';
    drawOut();
    drawSide();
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
    if (!pyS().available()) {
      lastResult = { stdout: '', stderr: '', fail: 'unavailable' };
      setView('out');
      return;
    }
    const p = addSnapshot(project, deps.now(), 'run');
    if (p !== project) save(p);
    const entry = entryNow();
    const j = job(p, entry);
    setBusy(true);
    status.textContent = k('tracing');
    clearDebug();
    let trace: Awaited<ReturnType<typeof traceRun>>;
    try {
      trace = await D.traceRun(pyR(), { files: j.files, entry, stdin: j.stdin });
    } catch (e) {
      deps.host.warn('[noema] workshop debug', e); // i18n-ignore (a console line)
      trace = { files: [], entry, steps: [], stdout: '', maxSteps: 0, fail: 'build' };
    }
    if (gone()) return;
    setBusy(false);
    status.textContent = '';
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
        if (step.file && step.file !== file && project?.files[step.file] !== undefined) {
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
  debugBtn.addEventListener('click', () => {
    void debug();
  });
  stopBtn.addEventListener('click', () => {
    sandbox?.stop();
    py?.stop();
  });
  langSel.addEventListener('change', () => {
    const p = project;
    if (!p) return;
    flush();
    const r = setLanguage(p, langSel.value as WorkshopLanguage, deps.now());
    if (!r) {
      status.textContent = k('full');
      langSel.value = p.language;
      return;
    }
    save(r);
    clearDebug();
    lastResult = null;
    lastSql = null;
    view = 'out';
    file = '';
    showFile(r.entry);
    drawOut();
  });
  stdin.addEventListener('input', () => {
    const p = project;
    if (p && p.stdin !== stdin.value) save({ ...p, stdin: stdin.value, updatedAt: deps.now() });
  });
  newProjBtn.addEventListener('click', newFree);
  newFileBtn.addEventListener('click', newFile);

  /* ---------- the first project ---------- */
  const first = (): void => {
    const cur = store.current();
    const p = (cur ? store.get(cur) : null) ?? byRecent(store.list())[0];
    if (p) open(p.id);
    else {
      const ex = EXAMPLES[0];
      if (ex) fromExample(ex);
    }
  };
  first();

  return {
    el,
    openActivity(a) {
      const had = projectOfActivity(store.list(), a.activityId, a.subjectId ?? null);
      if (had) {
        const p = withBack(had, a.back);
        store.put(p);
        handed.set(p.id, a);
        open(p.id);
        return;
      }
      const p = fromActivity(a, { id: store.newId(), name: freeName(a.title?.trim() || a.activityId, names()), now: deps.now() });
      if (!p) {
        status.textContent = k('cannotOpen');
        return;
      }
      handed.set(p.id, a);
      create(p);
    },
    destroy() {
      flush();
      life.over = true;
      clearTimeout(undoT);
      clearDebug();
      sqlView?.destroy();
      editor?.destroy();
      sandbox?.close();
      py?.close();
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
