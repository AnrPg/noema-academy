/**
 * The code workshop (#/playground, docs/INTERACTIVE_CODE.md "The code workshop"): the learner's projects as data. A project is a few files in one
 * language that the learner edits and runs, kept on this device in the account's store. A project opened from a code@1 activity
 * ("Open in workshop") remembers where it came from and the address to go back to; the same activity always opens the same
 * project. Every Run keeps a snapshot of the files in the project's history (the last SNAPSHOTS_MAX, an unchanged run adds none),
 * so earlier versions can be brought back; the history is kept apart from the project (it is read only when needed, and a save
 * while typing does not write it). Everything here is pure: the time and the ids come from the caller; what is read from storage
 * is checked here (parseProject, parseHistory) before use.
 */

import { runLanguage } from '../../../contracts/code-runner.ts';

/** the languages of the workshop: the four the browser runs, then the ones our server runs (docs/INTERACTIVE_CODE.md "The server
    runner: the screens"; the server languages of RUN_LANGUAGES whose image is built, SERVER_LANGUAGES_READY — a unit test keeps
    SERVER_LANGUAGES equal to it) */
export type BrowserLanguage = 'python' | 'javascript' | 'typescript' | 'sql';
export type ServerLanguage = 'go' | 'rust' | 'java' | 'c' | 'cpp' | 'ruby' | 'php' | 'r' | 'bash';
export type WorkshopLanguage = BrowserLanguage | ServerLanguage;
export const BROWSER_LANGUAGES: readonly BrowserLanguage[] = ['python', 'javascript', 'typescript', 'sql'];
export const SERVER_LANGUAGES: readonly ServerLanguage[] = ['go', 'rust', 'java', 'c', 'cpp', 'ruby', 'php', 'r', 'bash'];
export const LANGUAGES: readonly WorkshopLanguage[] = [...BROWSER_LANGUAGES, ...SERVER_LANGUAGES];
/** a language our server runs (a Run goes there, through code.run_server) */
export const isServerLanguage = (l: string): l is ServerLanguage => (SERVER_LANGUAGES as readonly string[]).includes(l);
/** the extension of a language's code files (the main one: a server language's other code files are in RUN_LANGUAGES' exts) */
export const EXT: Readonly<Record<WorkshopLanguage, string>> = {
  python: 'py',
  javascript: 'js',
  typescript: 'ts',
  sql: 'sql',
  go: 'go',
  rust: 'rs',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  ruby: 'rb',
  php: 'php',
  r: 'r',
  bash: 'sh',
};
/** the name of a language's first file: a server language's entry (Main.java, main.R), else main.<ext> */
export const mainFile = (l: WorkshopLanguage): string => runLanguage(l)?.entry ?? `main.${EXT[l]}`;
/** the files a project may hold besides code (data the program reads) */
export const DATA_EXT: readonly string[] = ['txt', 'csv', 'json', 'md'];

/** the most snapshots a project keeps (the oldest go first) */
export const SNAPSHOTS_MAX = 20;
/** the most files in one project */
export const FILES_MAX = 16;
/** the most characters of all a project's files together (what a snapshot may hold too) */
export const PROJECT_CHARS_MAX = 200_000;
/** the longest name of a project or a file */
export const NAME_MAX = 60;
/** the most characters a project's history key holds (its snapshots and the activity's files); the oldest snapshots go past it,
    so a Run rewrites at most this much (review W3) */
export const HISTORY_CHARS_MAX = 1_000_000;
/** the most characters the histories of all the account's projects hold together; past it a Run keeps fewer snapshots and says so */
export const HISTORY_TOTAL_MAX = 4_000_000;

export interface Snapshot {
  /** when it was taken (ms) */
  readonly at: number;
  readonly files: Readonly<Record<string, string>>;
  /** what took it: a run, the files put back from another snapshot, the activity's files brought in again, or the version
      another device or tab saved while this page held other changes (review X2) */
  readonly label: 'run' | 'restore' | 'activity' | 'other';
}

/** where a project opened from a code@1 activity came from */
export interface ProjectOrigin {
  readonly activityId: string;
  readonly subjectId: string | null;
  /** the address of the exercise or the lesson to go back to (a hash, #/…) */
  readonly back: string;
}
/** the most packages a project names (Python: what the activity imports, as code@1 loads them) */
export const PACKAGES_MAX = 20;

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly language: WorkshopLanguage;
  /** name → text, in the order the list shows them */
  readonly files: Readonly<Record<string, string>>;
  /** the file Run starts (one of files) */
  readonly entry: string;
  /** what the Input box holds (input() reads it) */
  readonly stdin: string;
  readonly from?: ProjectOrigin;
  /** code run before the entry, not shown as a file (a code@1 activity's hidden setup: the helpers its task uses) */
  readonly setup?: string;
  /** Python packages the runner loads (a code@1 activity's packages: numpy, pandas…) */
  readonly packages?: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** what a project keeps apart from its files: its snapshots, and the activity's files as "Open in workshop" last handed them
    (for "Take the exercise's code again") */
export interface ProjectHistory {
  readonly snapshots: readonly Snapshot[];
  readonly activity?: ActivityCopy;
}
export const NO_HISTORY: ProjectHistory = Object.freeze({ snapshots: [] });
/** an activity's files as handed over (what "Take the exercise's code again" brings back) */
export type ActivityCopy = Pick<ActivityFiles, 'language' | 'files' | 'entry' | 'sqlSetup' | 'setup' | 'packages' | 'stdin'>;

/** what "Open in workshop" hands over (RuntimeHost.openWorkshop, with the subject and the address the app adds) */
export interface ActivityFiles {
  readonly activityId: string;
  readonly subjectId?: string | null;
  readonly back: string;
  readonly title?: string;
  readonly language: string;
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  readonly sqlSetup?: string;
  /** the activity's hidden setup code (run before the learner's code) */
  readonly setup?: string;
  /** the Python packages the activity loads */
  readonly packages?: readonly string[];
  readonly stdin?: string;
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
export const isLanguage = (v: unknown): v is WorkshopLanguage => typeof v === 'string' && (LANGUAGES as readonly string[]).includes(v);

/** the extension of a file name, lower case ('' when it has none) */
export const extOf = (name: string): string => {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
};
/** the language a file's code is in, or null for a data file */
export const languageOf = (name: string): WorkshopLanguage | null => {
  const e = extOf(name);
  return LANGUAGES.find(l => EXT[l] === e) ?? null;
};
/** files a language's runner reads: its code files (TypeScript also JavaScript ones) and the data files */
export const runsIn = (name: string, lang: WorkshopLanguage): boolean => {
  const l = languageOf(name);
  // a server language's other code files: headers of C and C++, go.mod, Cargo.toml …
  const more = isServerLanguage(lang) && l === null && (runLanguage(lang)?.exts ?? []).some(e => e.slice(1).toLowerCase() === extOf(name));
  return l === lang || (lang === 'typescript' && l === 'javascript') || more || (l === null && DATA_EXT.includes(extOf(name)));
};

/** a name a learner typed, made safe as a file name: no folders, no control characters, trimmed, at most NAME_MAX; '' when nothing
    usable is left */
export function cleanFileName(raw: string): string {
  const s = raw
    .replace(/[\\/:*?"<>|]/g, '')
    .split('')
    .filter(c => c.charCodeAt(0) >= 32)
    .join('')
    .trim()
    .slice(0, NAME_MAX);
  return s === '.' || s === '..' || s.startsWith('.') ? '' : s;
}
/** a project's name as typed: trimmed, one line, at most NAME_MAX */
export const cleanProjectName = (raw: string): string => raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

/** a name not taken yet: "main.py" → "main 2.py", "main 3.py"… (projects: "Sorting" → "Sorting 2") */
export function freeName(want: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(want)) return want;
  const i = want.lastIndexOf('.'),
    stem = i > 0 ? want.slice(0, i) : want,
    ext = i > 0 ? want.slice(i) : '';
  for (let n = 2; ; n++) {
    const c = `${stem} ${String(n)}${ext}`;
    if (!used.has(c)) return c;
  }
}

const size = (files: Readonly<Record<string, string>>): number => Object.entries(files).reduce((n, [k, v]) => n + k.length + v.length, 0);
/** the files fit a project's bounds (count and size) */
export const filesFit = (files: Readonly<Record<string, string>>): boolean =>
  Object.keys(files).length <= FILES_MAX && size(files) <= PROJECT_CHARS_MAX;
/** the same files, in the same order */
export const sameFiles = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean => {
  const ka = Object.keys(a),
    kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
};
/** two copies of a project hold the same (what the learner sees and runs; the times aside): a change that arrived from another
    device or tab is a change only when this says no */
export function sameProject(a: Project, b: Project): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.language === b.language &&
    a.entry === b.entry &&
    a.stdin === b.stdin &&
    (a.setup ?? '') === (b.setup ?? '') &&
    (a.packages ?? []).join(',') === (b.packages ?? []).join(',') &&
    JSON.stringify(a.from ?? null) === JSON.stringify(b.from ?? null) &&
    sameFiles(a.files, b.files)
  );
}

/** the starting text of a new code file in a language: an empty program (no words: the learner writes them) */
/* i18n-ignore-start (program text) */
export const STARTER: Readonly<Record<WorkshopLanguage, string>> = {
  python: 'print("Hello")\n',
  javascript: 'console.log("Hello");\n',
  typescript: 'const greeting: string = "Hello";\nconsole.log(greeting);\n',
  sql: 'SELECT 1 AS answer;\n',
  go: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello")\n}\n',
  rust: 'fn main() {\n    println!("Hello");\n}\n',
  java: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello");\n    }\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello\\n");\n    return 0;\n}\n',
  cpp: '#include <iostream>\n\nint main() {\n    std::cout << "Hello\\n";\n}\n',
  ruby: 'puts "Hello"\n',
  php: '<?php\necho "Hello\\n";\n',
  r: 'print("Hello")\n',
  bash: 'echo "Hello"\n',
};
/* i18n-ignore-end */

/** a new free project with one file of the language */
export function newProject(o: {
  id: string;
  name: string;
  language: WorkshopLanguage;
  now: number;
  files?: Readonly<Record<string, string>>;
}): Project {
  const files = o.files && Object.keys(o.files).length ? { ...o.files } : { [mainFile(o.language)]: STARTER[o.language] };
  const entry = Object.keys(files).find(n => languageOf(n) === o.language) ?? Object.keys(files)[0] ?? mainFile(o.language);
  return {
    id: o.id,
    name: cleanProjectName(o.name) || o.id,
    language: o.language,
    files,
    entry,
    stdin: '',
    createdAt: o.now,
    updatedAt: o.now,
  };
}

/** the packages as storage or an activity gave them: names only, at most PACKAGES_MAX */
const cleanPackages = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9][\w.-]{0,60}$/.test(x)))].slice(0, PACKAGES_MAX)
    : [];
/** the setup and the packages of an activity or a stored project, only when there are some */
const extras = (setup: unknown, packages: unknown): Pick<Project, 'setup' | 'packages'> => {
  const pk = cleanPackages(packages);
  return {
    ...(typeof setup === 'string' && setup.trim() && setup.length <= PROJECT_CHARS_MAX ? { setup } : {}),
    ...(pk.length ? { packages: pk } : {}),
  };
};

/** the project of a code@1 activity, made from its files the first time (the activity's SQL setup becomes setup.sql; its hidden
    setup and its packages come along, so what runs in the lesson runs here) */
export function fromActivity(a: ActivityFiles, o: { id: string; name: string; now: number }): Project | null {
  if (!isLanguage(a.language)) return null;
  const files: Record<string, string> = {};
  if (a.language === 'sql' && a.sqlSetup) files['setup.sql'] = a.sqlSetup;
  for (const [n, t] of Object.entries(a.files)) {
    const name = cleanFileName(n);
    if (name && typeof t === 'string') files[name] = t;
  }
  if (!Object.keys(files).length || !filesFit(files)) return null;
  const entry = files[a.entry] !== undefined ? a.entry : (Object.keys(files).find(n => languageOf(n) === a.language) ?? '');
  if (!entry) return null;
  return {
    ...newProject({ id: o.id, name: o.name, language: a.language, now: o.now, files }),
    entry,
    stdin: typeof a.stdin === 'string' ? a.stdin : '',
    from: { activityId: a.activityId, subjectId: a.subjectId ?? null, back: safeBack(a.back) },
    ...extras(a.setup, a.packages),
  };
}
/** what the history keeps of the activity's files (the parts fromActivity reads) */
export const activityCopy = (a: ActivityCopy): ActivityCopy => ({
  language: a.language,
  files: { ...a.files },
  entry: a.entry,
  ...(a.sqlSetup ? { sqlSetup: a.sqlSetup } : {}),
  ...extras(a.setup, a.packages),
  ...(a.stdin ? { stdin: a.stdin } : {}),
});
/** the address to go back to: only an address of this app (#/…), else Today */
export const safeBack = (h: unknown): string => (typeof h === 'string' && /^#\/[^\s]*$/.test(h) && h.length <= 500 ? h : '#/');

/** the project that an activity opens: the one made from it before (the same activity of the same subject), else null */
export const projectOfActivity = (list: readonly Project[], activityId: string, subjectId: string | null | undefined): Project | null =>
  list.find(p => p.from?.activityId === activityId && (p.from.subjectId ?? null) === (subjectId ?? null)) ?? null;

/** the project with the address to go back to brought up to date (the same activity opened from another page) */
export const withBack = (p: Project, back: string): Project => (p.from ? { ...p, from: { ...p.from, back: safeBack(back) } } : p);
/** the activity's project opened again from it: the address to go back to, and the activity's hidden setup and packages (not the
    learner's to edit) brought up to date; the same project when nothing changed */
export function relink(p: Project, a: ActivityFiles): Project {
  if (!p.from) return p;
  const x = extras(a.setup, a.packages);
  if (p.from.back === safeBack(a.back) && p.setup === x.setup && (p.packages ?? []).join() === (x.packages ?? []).join()) return p;
  const b = withBack(p, a.back);
  const rest = Object.fromEntries(Object.entries(b).filter(([key]) => key !== 'setup' && key !== 'packages')) as unknown as Project;
  return { ...rest, ...x };
}

const touched = (p: Project, now: number, change: Partial<Project>): Project => ({ ...p, ...change, updatedAt: now });

/** one file's new text (null: too large, or no such file) */
export function setFile(p: Project, name: string, text: string, now: number): Project | null {
  if (p.files[name] === undefined) return null;
  if (p.files[name] === text) return p;
  const files = { ...p.files, [name]: text };
  return filesFit(files) ? touched(p, now, { files }) : null;
}
/** a new file (its name made free) with the starter text of its language; null when the project is full */
export function addFile(p: Project, rawName: string, now: number): { project: Project; name: string } | null {
  const base = cleanFileName(rawName) || mainFile(p.language);
  const name = freeName(base, Object.keys(p.files));
  const l = languageOf(name);
  const files = { ...p.files, [name]: l ? STARTER[l] : '' };
  if (!filesFit(files)) return null;
  return { project: touched(p, now, { files, entry: p.files[p.entry] !== undefined ? p.entry : name }), name };
}
/** renames a file, keeping its place in the list (and the entry with it); null: a bad or taken name */
export function renameFile(p: Project, from: string, rawTo: string, now: number): Project | null {
  const to = cleanFileName(rawTo);
  if (!to || p.files[from] === undefined) return null;
  if (to === from) return p;
  if (p.files[to] !== undefined) return null;
  const files = Object.fromEntries(Object.entries(p.files).map(([k, v]) => [k === from ? to : k, v]));
  return touched(p, now, { files, entry: p.entry === from ? to : p.entry });
}
/** a copy of a file next to it ("main 2.py"); null when the project is full */
export function duplicateFile(p: Project, name: string, now: number): { project: Project; name: string } | null {
  const text = p.files[name];
  if (text === undefined) return null;
  const copy = freeName(name, Object.keys(p.files));
  const files: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.files)) {
    files[k] = v;
    if (k === name) files[copy] = text;
  }
  return filesFit(files) ? { project: touched(p, now, { files }), name: copy } : null;
}
/** removes a file (never the last one); the entry moves to another code file of the language. → the project and what Undo
    needs to put it back */
export function deleteFile(
  p: Project,
  name: string,
  now: number,
): { project: Project; undo: { name: string; text: string; index: number } } | null {
  const names = Object.keys(p.files),
    index = names.indexOf(name),
    text = p.files[name];
  if (index < 0 || text === undefined || names.length <= 1) return null;
  const files = Object.fromEntries(Object.entries(p.files).filter(([k]) => k !== name));
  const entry = p.entry !== name ? p.entry : (Object.keys(files).find(n => languageOf(n) === p.language) ?? Object.keys(files)[0] ?? '');
  return { project: touched(p, now, { files, entry }), undo: { name, text, index } };
}
/** puts a deleted file back at its place (its name made free if taken meanwhile) */
export function restoreFile(p: Project, u: { name: string; text: string; index: number }, now: number): Project {
  const entries = Object.entries(p.files);
  const name = freeName(u.name, Object.keys(p.files));
  entries.splice(Math.min(u.index, entries.length), 0, [name, u.text]);
  return touched(p, now, { files: Object.fromEntries(entries) });
}

/** converts the project to another language (the learner asked for it): the entry becomes a code file of it (made from the
    starter when it has none); code files of the old language that still hold only its starter go, so switching back and forth
    leaves no stray files */
export function setLanguage(p: Project, lang: WorkshopLanguage, now: number): Project | null {
  if (lang === p.language) return p;
  const old = p.language;
  const kept = Object.fromEntries(Object.entries(p.files).filter(([n, t]) => !(languageOf(n) === old && t === STARTER[old])));
  const have = Object.keys(kept).find(n => languageOf(n) === lang);
  if (have) return touched(p, now, { language: lang, files: kept, entry: have });
  const name = freeName(mainFile(lang), Object.keys(kept));
  const files = { ...kept, [name]: STARTER[lang] };
  return filesFit(files) ? touched(p, now, { language: lang, files, entry: name }) : null;
}
/** the file Run starts: a code file of the project's language */
export function setEntry(p: Project, name: string, now: number): Project {
  return p.files[name] !== undefined && runsIn(name, p.language) && languageOf(name) !== null && p.entry !== name
    ? touched(p, now, { entry: name })
    : p;
}

/** keeps a snapshot of the files as they are (none when they equal the newest one: the same history comes back); the oldest go
    past SNAPSHOTS_MAX */
export function addSnapshot(
  h: ProjectHistory,
  files: Readonly<Record<string, string>>,
  now: number,
  label: Snapshot['label'] = 'run',
): ProjectHistory {
  const last = h.snapshots[h.snapshots.length - 1];
  if (last && sameFiles(last.files, files)) return h;
  return { ...h, snapshots: [...h.snapshots, { at: now, files: { ...files }, label }].slice(-SNAPSHOTS_MAX) };
}
/** a history that fits in max characters as the store writes it (JSON with v: 1): the oldest snapshots go first; the activity's
    files always stay. dropped: how many snapshots went (review W3) */
export function fitHistory(h: ProjectHistory, max: number): { history: ProjectHistory; dropped: number } {
  const base = JSON.stringify({ v: 1, ...h, snapshots: [] }).length;
  const sizes = h.snapshots.map(s => JSON.stringify(s).length);
  let total = base + sizes.reduce((n, x) => n + x, 0) + Math.max(0, sizes.length - 1);
  let drop = 0;
  while (drop < sizes.length && total > max) {
    total -= (sizes[drop] ?? 0) + (drop < sizes.length - 1 ? 1 : 0);
    drop++;
  }
  return drop ? { history: { ...h, snapshots: h.snapshots.slice(drop) }, dropped: drop } : { history: h, dropped: 0 };
}
/** puts back the files of a snapshot (the files of now are kept as a snapshot first, so the step can be taken back) */
export function restoreSnapshot(
  p: Project,
  h: ProjectHistory,
  at: number,
  now: number,
): { project: Project; history: ProjectHistory } | null {
  const s = h.snapshots.find(x => x.at === at);
  if (!s) return null;
  const files = { ...s.files };
  const entry =
    files[p.entry] !== undefined ? p.entry : (Object.keys(files).find(n => languageOf(n) === p.language) ?? Object.keys(files)[0] ?? '');
  return { project: touched(p, now, { files, entry }), history: addSnapshot(h, p.files, now, 'restore') };
}

/** renames a project (null: an empty name) */
export function renameProject(p: Project, raw: string, now: number): Project | null {
  const name = cleanProjectName(raw);
  return name ? (name === p.name ? p : touched(p, now, { name })) : null;
}
/** a copy of a project: a free project (it no longer belongs to the activity; its setup and packages stay, so it still runs);
    its history is not copied */
export function duplicateProject(p: Project, o: { id: string; name: string; now: number }): Project {
  return {
    id: o.id,
    name: cleanProjectName(o.name) || p.name,
    language: p.language,
    files: { ...p.files },
    entry: p.entry,
    stdin: p.stdin,
    ...extras(p.setup, p.packages),
    createdAt: o.now,
    updatedAt: o.now,
  };
}

/** the list order: the most recently changed first */
export const byRecent = (list: readonly Project[]): Project[] =>
  [...list].sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));

/* ---------- what storage gave back: checked before use (another version, another tab, a hand edit) ---------- */
const strRec = (v: unknown): Record<string, string> | null => {
  if (!isObj(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, t] of Object.entries(v)) {
    const n = cleanFileName(k);
    if (typeof t === 'string' && n === k) out[k] = t;
  }
  return out;
};
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** a project as storage held it, or null when it is not one */
export function parseProject(raw: unknown): Project | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !/^[\w-]{1,40}$/.test(raw.id) || !isLanguage(raw.language)) return null;
  const files = strRec(raw.files);
  if (!files || !Object.keys(files).length) return null;
  const entry = typeof raw.entry === 'string' && files[raw.entry] !== undefined ? raw.entry : (Object.keys(files)[0] ?? '');
  const from =
    isObj(raw.from) && typeof raw.from.activityId === 'string'
      ? {
          activityId: raw.from.activityId,
          subjectId: typeof raw.from.subjectId === 'string' ? raw.from.subjectId : null,
          back: safeBack(raw.from.back),
        }
      : null;
  const created = num(raw.createdAt, 0);
  return {
    id: raw.id,
    name: (typeof raw.name === 'string' && cleanProjectName(raw.name)) || raw.id,
    language: raw.language,
    files,
    entry,
    stdin: typeof raw.stdin === 'string' ? raw.stdin : '',
    ...(from ? { from } : {}),
    ...extras(raw.setup, raw.packages),
    createdAt: created,
    updatedAt: num(raw.updatedAt, created),
  };
}
/** a project's history as storage held it (a project saved by an older version held its snapshots itself: they are read too) */
export function parseHistory(raw: unknown): ProjectHistory {
  if (!isObj(raw)) return NO_HISTORY;
  const snaps: Snapshot[] = [];
  for (const s of Array.isArray(raw.snapshots) ? raw.snapshots : []) {
    const f = isObj(s) ? strRec(s.files) : null;
    if (!isObj(s) || !f || typeof s.at !== 'number') continue;
    snaps.push({ at: s.at, files: f, label: s.label === 'restore' || s.label === 'activity' || s.label === 'other' ? s.label : 'run' });
  }
  const a = raw.activity;
  const files = isObj(a) ? strRec(a.files) : null;
  const activity =
    isObj(a) && files && Object.keys(files).length && typeof a.language === 'string' && typeof a.entry === 'string'
      ? activityCopy({
          language: a.language,
          files,
          entry: a.entry,
          ...(typeof a.sqlSetup === 'string' ? { sqlSetup: a.sqlSetup } : {}),
          ...(typeof a.setup === 'string' ? { setup: a.setup } : {}),
          ...(Array.isArray(a.packages) ? { packages: cleanPackages(a.packages) } : {}),
          ...(typeof a.stdin === 'string' ? { stdin: a.stdin } : {}),
        })
      : null;
  return { snapshots: snaps.slice(-SNAPSHOTS_MAX), ...(activity ? { activity } : {}) };
}

/* ---------- who sees the Workshop tab ---------- */
/** the subject groups that are fields of programming, computer science or data (library/groups.json) */
export const CODE_GROUPS: readonly string[] = ['ai-cs', 'data-cloud'];

/** why a subject made the workshop fit: its pack has a code@1 activity, or it is in a field of programming or data */
export type MetWhy = 'activity' | 'field';
/** a subject's group and features, as the registry or the subject itself says */
export interface SubjectInfo {
  readonly group?: string | null;
  readonly code?: boolean;
}
/** a subject is in a field of programming, computer science or data (its group, or a pack that teaches code) */
export const isCodeField = (info: SubjectInfo | null): boolean =>
  !!info && ((!!info.group && CODE_GROUPS.includes(info.group)) || info.code === true);

export interface EligibilityInput {
  /** Settings › What I learn › Code workshop: 'on' or 'off' forces it, anything else is automatic */
  readonly override: unknown;
  /** the subjects (Roadmap steps are subjects too) that made the workshop fit when the learner opened them, and why */
  readonly met: Readonly<Record<string, MetWhy>>;
  /** the subject is still one the learner studies (not hidden, not removed) */
  readonly current: (id: string) => boolean;
  /** how many projects the learner has */
  readonly projects: number;
}
/** why the tab shows (null: it does not) */
export type EligibleWhy = 'on' | 'activity' | 'field' | 'projects';
/** The Workshop tab shows for a learner it makes sense for: forced on in Settings; or a subject they still study has a code@1
    activity, or is in a field of programming, computer science or data; or they already have projects (made or opened by them:
    the workshop never makes one by itself). A subject counts from the time the learner opens it until they hide or remove it.
    Forced off hides it (the page stays reachable by its address). */
export function workshopEligible(i: EligibilityInput): EligibleWhy | null {
  if (i.override === 'on') return 'on';
  if (i.override === 'off') return null;
  const now = Object.entries(i.met).filter(([id]) => i.current(id));
  if (now.some(([, w]) => w === 'activity')) return 'activity';
  if (now.length) return 'field';
  return i.projects > 0 ? 'projects' : null;
}
/** the subjects noted as storage held them: { id: why } (an older version kept a list of the subjects with a code@1 activity) */
export function parseMet(raw: unknown): Record<string, MetWhy> {
  const out: Record<string, MetWhy> = {};
  const ok = (id: unknown): id is string => typeof id === 'string' && id !== '__proto__' && id.length <= 200;
  if (Array.isArray(raw)) for (const id of raw) if (ok(id)) out[id] = 'activity';
  if (isObj(raw)) for (const [id, w] of Object.entries(raw)) if (ok(id) && (w === 'activity' || w === 'field')) out[id] = w;
  return out;
}
