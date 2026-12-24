/**
 * The code workshop (#/playground, docs/INTERACTIVE_CODE.md "The code workshop"): the learner's projects as data. A project is a few files in one
 * language that the learner edits and runs, kept on this device in the account's store. A project opened from a code@1 activity
 * ("Open in workshop") remembers where it came from and the address to go back to; the same activity always opens the same
 * project. Every Run keeps a snapshot of the files (the last SNAPSHOTS_MAX, an unchanged run adds none), so earlier versions can
 * be brought back. Everything here is pure: the time and the ids come from the caller; what is read from storage is checked here
 * (parseProject) before use.
 */

export type WorkshopLanguage = 'python' | 'javascript' | 'typescript' | 'sql';
export const LANGUAGES: readonly WorkshopLanguage[] = ['python', 'javascript', 'typescript', 'sql'];
/** the extension of a language's code files */
export const EXT: Readonly<Record<WorkshopLanguage, string>> = { python: 'py', javascript: 'js', typescript: 'ts', sql: 'sql' };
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

export interface Snapshot {
  /** when it was taken (ms) */
  readonly at: number;
  readonly files: Readonly<Record<string, string>>;
  /** what took it: a run, the files put back from another snapshot, the activity's files brought in again */
  readonly label: 'run' | 'restore' | 'activity';
}

/** where a project opened from a code@1 activity came from */
export interface ProjectOrigin {
  readonly activityId: string;
  readonly subjectId: string | null;
  /** the address of the exercise or the lesson to go back to (a hash, #/…) */
  readonly back: string;
}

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
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly snapshots: readonly Snapshot[];
}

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
  return l === lang || (lang === 'typescript' && l === 'javascript') || (l === null && DATA_EXT.includes(extOf(name)));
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
const sameFiles = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean => {
  const ka = Object.keys(a),
    kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
};

/** the starting text of a new code file in a language: an empty program (no words: the learner writes them) */
/* i18n-ignore-start (program text) */
export const STARTER: Readonly<Record<WorkshopLanguage, string>> = {
  python: 'print("Hello")\n',
  javascript: 'console.log("Hello");\n',
  typescript: 'const greeting: string = "Hello";\nconsole.log(greeting);\n',
  sql: 'SELECT 1 AS answer;\n',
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
  const files = o.files && Object.keys(o.files).length ? { ...o.files } : { [`main.${EXT[o.language]}`]: STARTER[o.language] };
  const entry = Object.keys(files).find(n => languageOf(n) === o.language) ?? Object.keys(files)[0] ?? `main.${EXT[o.language]}`;
  return {
    id: o.id,
    name: cleanProjectName(o.name) || o.id,
    language: o.language,
    files,
    entry,
    stdin: '',
    createdAt: o.now,
    updatedAt: o.now,
    snapshots: [],
  };
}

/** the project of a code@1 activity, made from its files the first time (the activity's SQL setup becomes setup.sql) */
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
  };
}
/** the address to go back to: only an address of this app (#/…), else Today */
export const safeBack = (h: unknown): string => (typeof h === 'string' && /^#\/[^\s]*$/.test(h) && h.length <= 500 ? h : '#/');

/** the project that an activity opens: the one made from it before (the same activity of the same subject), else null */
export const projectOfActivity = (list: readonly Project[], activityId: string, subjectId: string | null | undefined): Project | null =>
  list.find(p => p.from?.activityId === activityId && (p.from.subjectId ?? null) === (subjectId ?? null)) ?? null;

/** the project with the address to go back to brought up to date (the same activity opened from another page) */
export const withBack = (p: Project, back: string): Project => (p.from ? { ...p, from: { ...p.from, back: safeBack(back) } } : p);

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
  const base = cleanFileName(rawName) || `main.${EXT[p.language]}`;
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

/** the project's language; the entry becomes a code file of it (made from the starter when it has none) */
export function setLanguage(p: Project, lang: WorkshopLanguage, now: number): Project | null {
  if (lang === p.language) return p;
  const have = Object.keys(p.files).find(n => languageOf(n) === lang);
  if (have) return touched(p, now, { language: lang, entry: have });
  const name = freeName(`main.${EXT[lang]}`, Object.keys(p.files));
  const files = { ...p.files, [name]: STARTER[lang] };
  return filesFit(files) ? touched(p, now, { language: lang, files, entry: name }) : null;
}
/** the file Run starts: a code file of the project's language */
export function setEntry(p: Project, name: string, now: number): Project {
  return p.files[name] !== undefined && runsIn(name, p.language) && languageOf(name) !== null && p.entry !== name
    ? touched(p, now, { entry: name })
    : p;
}

/** keeps a snapshot of the files as they are (none when they equal the newest one); the oldest go past SNAPSHOTS_MAX */
export function addSnapshot(p: Project, now: number, label: Snapshot['label'] = 'run'): Project {
  const last = p.snapshots[p.snapshots.length - 1];
  if (last && sameFiles(last.files, p.files)) return p;
  const snapshots = [...p.snapshots, { at: now, files: { ...p.files }, label }].slice(-SNAPSHOTS_MAX);
  return { ...p, snapshots };
}
/** puts back the files of a snapshot (the files of now are kept as a snapshot first, so the step can be taken back) */
export function restoreSnapshot(p: Project, at: number, now: number): Project | null {
  const s = p.snapshots.find(x => x.at === at);
  if (!s) return null;
  const kept = addSnapshot(p, now, 'restore');
  const files = { ...s.files };
  const entry =
    files[p.entry] !== undefined ? p.entry : (Object.keys(files).find(n => languageOf(n) === p.language) ?? Object.keys(files)[0] ?? '');
  return touched(kept, now, { files, entry });
}

/** renames a project (null: an empty name) */
export function renameProject(p: Project, raw: string, now: number): Project | null {
  const name = cleanProjectName(raw);
  return name ? (name === p.name ? p : touched(p, now, { name })) : null;
}
/** a copy of a project: a free project (it no longer belongs to the activity), its snapshots not copied */
export function duplicateProject(p: Project, o: { id: string; name: string; now: number }): Project {
  return {
    id: o.id,
    name: cleanProjectName(o.name) || p.name,
    language: p.language,
    files: { ...p.files },
    entry: p.entry,
    stdin: p.stdin,
    createdAt: o.now,
    updatedAt: o.now,
    snapshots: [],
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
  const snaps: Snapshot[] = [];
  for (const s of Array.isArray(raw.snapshots) ? raw.snapshots : []) {
    const f = isObj(s) ? strRec(s.files) : null;
    if (!isObj(s) || !f || typeof s.at !== 'number') continue;
    snaps.push({ at: s.at, files: f, label: s.label === 'restore' || s.label === 'activity' ? s.label : 'run' });
  }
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
    createdAt: created,
    updatedAt: num(raw.updatedAt, created),
    snapshots: snaps.slice(-SNAPSHOTS_MAX),
  };
}

/* ---------- who sees the Workshop tab ---------- */
/** the subject groups that are fields of programming, computer science or data (library/groups.json) */
export const CODE_GROUPS: readonly string[] = ['ai-cs', 'data-cloud'];

export interface EligibilityInput {
  /** Settings › What I learn › Code workshop: 'on' or 'off' forces it, anything else is automatic */
  readonly override: unknown;
  /** subjects (Roadmap steps are subjects too) whose pack has a code@1 activity, as the app noted them when it opened them */
  readonly codeSubjects: readonly string[];
  /** the subjects the learner studies (their recent places and the open subject) */
  readonly studied: readonly string[];
  /** a subject's group and features, as the registry or the subject itself says */
  readonly subjectInfo: (id: string) => { readonly group?: string | null; readonly code?: boolean } | null;
  /** how many projects the learner has */
  readonly projects: number;
}
/** why the tab shows (null: it does not) */
export type EligibleWhy = 'on' | 'activity' | 'field' | 'projects';
/** The Workshop tab shows for a learner it makes sense for: forced on in Settings; or they have met a code@1 activity (a subject
    or Roadmap step that has one); or a subject they study is in a field of programming, computer science or data (its group, or
    a pack that teaches code); or they already have projects. Forced off hides it (the page stays reachable by its address). */
export function workshopEligible(i: EligibilityInput): EligibleWhy | null {
  if (i.override === 'on') return 'on';
  if (i.override === 'off') return null;
  if (i.codeSubjects.length) return 'activity';
  for (const s of i.studied) {
    const info = i.subjectInfo(s);
    if (info && ((info.group && CODE_GROUPS.includes(info.group)) || info.code === true)) return 'field';
  }
  return i.projects > 0 ? 'projects' : null;
}
