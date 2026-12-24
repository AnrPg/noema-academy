/**
 * The languages of coding and where each runs (docs/adr/072, docs/INTERACTIVE_CODE.md "The server runner"): ONE table.
 *
 *   · `where: 'browser'` — code@1 and the workshop run it in the learner's browser (ADR 052, 056); the validator's list of
 *     code@1 languages (CODE_LANGS in src/features/content/domain/activities/code.ts) is exactly these (a unit test keeps
 *     them equal).
 *   · `where: 'server'` — the server runner runs it (noema runner, src/composition/runner-node.ts): one container per run
 *     under gVisor, no network, the limits below, removed after. `image` is the image's short name: the runner turns it into
 *     `<NOEMA_RUNNER_IMAGE_PREFIX><image>:<NOEMA_RUNNER_IMAGE_TAG>` (default ghcr.io/anrpg/noema-run-<image>:<RUNNER_IMAGE_TAG>),
 *     built from cloud/runner/images/<image>/ by .github/workflows/image.yml.
 *
 * The limits of a run: RUN_LIMITS are the defaults; a language may raise or lower them (`limits`); a job may ask for less,
 * never for more (clampLimits). Pure data: no I/O.
 */

/** what bounds one run on the server (all integers) */
export interface RunLimits {
  /** the program's own run time (wall clock), in ms */
  readonly wallMs: number;
  /** the compile step's time (wall clock), in ms; 0 for a language without one */
  readonly compileMs: number;
  /** CPU cores (a fraction is fine: 0.5) */
  readonly cpus: number;
  readonly memoryMb: number;
  /** processes and threads together */
  readonly pids: number;
  /** what is kept of each stream (stdout, stderr), in KB */
  readonly outputKb: number;
  /** the job's files together (text), in KB: the Kubernetes ConfigMap that carries them holds at most 1 MB */
  readonly filesKb: number;
  /** the size of /work (where the entry copies the files and compiles), in MB */
  readonly workMb: number;
}

export const RUN_LIMITS: RunLimits = Object.freeze({
  wallMs: 10_000,
  compileMs: 30_000,
  cpus: 1,
  memoryMb: 256,
  pids: 64,
  outputKb: 64,
  filesKb: 900,
  workMb: 64,
});

/** the most any job may ask for, whatever its language says (a language's own limits stay under these) */
export const RUN_LIMITS_MAX: RunLimits = Object.freeze({
  wallMs: 60_000,
  compileMs: 120_000,
  cpus: 2,
  memoryMb: 4096,
  pids: 256,
  outputKb: 256,
  filesKb: 900,
  workMb: 512,
});

export interface RunLanguage {
  readonly id: string;
  /** what people call it */
  readonly name: string;
  readonly where: 'browser' | 'server';
  /** server: the image's short name (cloud/runner/images/<image>) */
  readonly image?: string;
  /** server: the entry file when the job names none (the image's entry also looks for it) */
  readonly entry?: string;
  /** server: the file extensions a job's code files may have (data files .txt .csv .json are always fine) */
  readonly exts?: readonly string[];
  /** server: this language's own limits over RUN_LIMITS */
  readonly limits?: Partial<RunLimits>;
}

/** the tag of the images this version of the runner expects (NOEMA_RUNNER_IMAGE_TAG replaces it) */
export const RUNNER_IMAGE_TAG = '1';
export const RUNNER_IMAGE_PREFIX = 'ghcr.io/anrpg/noema-run-';

const L = (l: RunLanguage): RunLanguage => Object.freeze(l);
export const RUN_LANGUAGES: readonly RunLanguage[] = Object.freeze([
  L({ id: 'python', name: 'Python', where: 'browser' }),
  L({ id: 'javascript', name: 'JavaScript', where: 'browser' }),
  L({ id: 'typescript', name: 'TypeScript', where: 'browser' }),
  L({ id: 'sql', name: 'SQL', where: 'browser' }),
  L({ id: 'go', name: 'Go', where: 'server', image: 'go', entry: 'main.go', exts: ['.go', '.mod', '.sum'] }),
  L({ id: 'rust', name: 'Rust', where: 'server', image: 'rust', entry: 'main.rs', exts: ['.rs', '.toml'], limits: { memoryMb: 512 } }),
  L({
    id: 'java',
    name: 'Java',
    where: 'server',
    image: 'java',
    entry: 'Main.java',
    exts: ['.java'],
    limits: { memoryMb: 512, pids: 128 },
  }),
  L({ id: 'c', name: 'C', where: 'server', image: 'c-cpp', entry: 'main.c', exts: ['.c', '.h'] }),
  L({ id: 'cpp', name: 'C++', where: 'server', image: 'c-cpp', entry: 'main.cpp', exts: ['.cpp', '.cc', '.hpp', '.h'] }),
  L({
    id: 'csharp',
    name: 'C#',
    where: 'server',
    image: 'csharp',
    entry: 'Program.cs',
    exts: ['.cs', '.csproj'],
    limits: { memoryMb: 512, pids: 128 },
  }),
  L({
    id: 'kotlin',
    name: 'Kotlin',
    where: 'server',
    image: 'kotlin',
    entry: 'Main.kt',
    exts: ['.kt'],
    limits: { memoryMb: 512, pids: 128 },
  }),
  L({ id: 'ruby', name: 'Ruby', where: 'server', image: 'ruby', entry: 'main.rb', exts: ['.rb'], limits: { compileMs: 0 } }),
  L({ id: 'php', name: 'PHP', where: 'server', image: 'php', entry: 'main.php', exts: ['.php'], limits: { compileMs: 0 } }),
  L({ id: 'r', name: 'R', where: 'server', image: 'r', entry: 'main.R', exts: ['.R', '.r'], limits: { compileMs: 0, memoryMb: 512 } }),
  L({ id: 'bash', name: 'Bash', where: 'server', image: 'bash', entry: 'main.sh', exts: ['.sh'], limits: { compileMs: 0 } }),
  L({
    id: 'python-ml',
    name: 'Python (PyTorch, TensorFlow, JAX, PySpark)',
    where: 'server',
    image: 'python-ml',
    entry: 'main.py',
    exts: ['.py'],
    limits: { compileMs: 0, memoryMb: 2048, wallMs: 30_000, pids: 128, cpus: 2 },
  }),
]);

const BY_ID: ReadonlyMap<string, RunLanguage> = new Map(RUN_LANGUAGES.map(l => [l.id, l]));
/** the language of that id, or null */
export const runLanguage = (id: string): RunLanguage | null => BY_ID.get(id) ?? null;
/** the languages the server runner runs */
export const SERVER_LANGUAGES: readonly string[] = Object.freeze(RUN_LANGUAGES.filter(l => l.where === 'server').map(l => l.id));
/** the files every job may carry beside its code */
export const RUN_DATA_EXTS: readonly string[] = Object.freeze(['.txt', '.csv', '.json', '.md', '.in']);
/** a job's file path: folders and a name, no "..", no leading "/" or "." (the image's control files start with ".") */
export const RUN_PATH_RE = /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\/){0,4}[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
/** what a job carries at most, besides its files' bytes */
export const RUN_JOB_LIM = Object.freeze({ files: 64, pathChars: 200, stdinKb: 64, args: 32, argChars: 256 });

/** a language's limits: the defaults with its own over them */
export function languageLimits(lang: RunLanguage): RunLimits {
  return Object.freeze({ ...RUN_LIMITS, ...(lang.limits ?? {}) });
}

/** what a job asked for, never above its language's limits (and so never above RUN_LIMITS_MAX); a bad number is ignored */
export function clampLimits(base: RunLimits, asked: Partial<RunLimits> | undefined): RunLimits {
  const out: Record<string, number> = { ...base };
  for (const k of Object.keys(base) as (keyof RunLimits)[]) {
    const top = Math.min(base[k], RUN_LIMITS_MAX[k]);
    const v = asked?.[k];
    out[k] = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, top) : top;
  }
  return Object.freeze(out as unknown as RunLimits);
}

/**
 * The image contract (docs/adr/072 "The image contract", cloud/runner/images/common/noema-run): the last thing the image's
 * entry writes on stderr is a newline and one line `NOEMA-RESULT {…}`. The program's own stderr is everything before the
 * last "\nNOEMA-RESULT " (that newline is the entry's, so a program's stderr without a final newline still ends the line).
 * The runner strips it and reads the run's phase, exit code and times from it.
 */
export const RESULT_MARKER = 'NOEMA-RESULT ';
export interface ResultLine {
  readonly phase: 'compile' | 'run';
  readonly exitCode: number;
  readonly compileMs: number;
  readonly runMs: number;
}

/** stderr without its result line, and the line read (null: there was none, or it is not one) */
export function splitResultLine(stderr: string): { readonly stderr: string; readonly result: ResultLine | null } {
  const body = stderr.endsWith('\n') ? stderr.slice(0, -1) : stderr;
  const at = body.lastIndexOf('\n') + 1;
  const last = body.slice(at);
  if (!last.startsWith(RESULT_MARKER)) return { stderr, result: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(last.slice(RESULT_MARKER.length));
  } catch {
    // a marker followed by text that is not JSON is not a result line: stderr is kept as written
    return { stderr, result: null };
  }
  const o = parsed as Partial<Record<keyof ResultLine, unknown>> | null;
  const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
  if (!o || (o.phase !== 'compile' && o.phase !== 'run') || !int(o.exitCode) || !int(o.compileMs) || !int(o.runMs))
    return { stderr, result: null };
  return {
    stderr: at > 0 ? body.slice(0, at - 1) : '',
    result: Object.freeze({ phase: o.phase, exitCode: o.exitCode, compileMs: o.compileMs, runMs: o.runMs }),
  };
}

/**
 * The server languages whose image is built (cloud/runner/images/<image>/, .github/workflows/image.yml): the ones the code
 * workshop and code@1 offer (docs/INTERACTIVE_CODE.md "The server runner: the screens"). A server language of RUN_LANGUAGES
 * without an image (C#, Kotlin, python-ml so far) is left out of every list until its image comes; a unit test keeps this list
 * and the image folders equal.
 */
export const SERVER_LANGUAGES_READY: readonly string[] = Object.freeze(['go', 'rust', 'java', 'c', 'cpp', 'ruby', 'php', 'r', 'bash']);
/** a server language the screens offer (one of SERVER_LANGUAGES_READY), or null */
export const readyServerLanguage = (id: string): RunLanguage | null => (SERVER_LANGUAGES_READY.includes(id) ? runLanguage(id) : null);
