/* code@1: the port every language runner implements (docs/INTERACTIVE_CODE.md §6, ADR 052). The activity (runtime.ts) never knows
   where code runs: in the browser (sandbox.ts: JavaScript, TypeScript, SQL; python.ts: Python on Pyodide) or, later, on the
   project's own server (the code workshop's runner). A runner gets a job and answers with what the program printed and, for a test
   run, which tests passed. A runner never shows words: failures are codes. */

/** one test as a runner gets it (the item's tests, by index; labels stay with the activity) */
export interface CodeTest {
  readonly code?: string;
  readonly stdin?: string;
  readonly output?: string;
  readonly match?: string;
  readonly rows?: readonly (readonly (string | number | null)[])[];
  readonly columns?: readonly string[];
  readonly ordered?: boolean;
  readonly query?: string;
  /** a server language's output test may also ask for the program's exit code (docs/INTERACTIVE_CODE.md "The server runner: the
      screens"); a test with only exitCode passes on the exit code alone */
  readonly exitCode?: number;
}

/** what a runner is asked to do */
export interface CodeJob {
  /** run: the entry with stdin, show what it prints; test: every test, each from a fresh start */
  readonly mode: 'run' | 'test';
  readonly language: string;
  /** the files as the learner has them now (name → text); the entry is one of them */
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  readonly stdin: string;
  /** code run before every test (python, javascript, typescript) */
  readonly setup: string;
  /** sql: the tables and rows every run starts from */
  readonly sqlSetup: string;
  readonly tests: readonly CodeTest[];
  /** the time budget (ms, clampTime), docs/INTERACTIVE_CODE.md §6: Python, each run and each test (package imports not counted);
   * JavaScript, TypeScript and SQL, the whole job (a run, or all its tests together, Worker start not counted) */
  readonly timeMs: number;
}

/** the bounds of an item's timeMs (ms): the one clamp the activity and every runner use */
export const TIME_MS = { min: 500, max: 10_000, default: 5000 } as const;
/** an item's timeMs within TIME_MS (missing or not a number: the default) */
export const clampTime = (ms: unknown): number => Math.max(TIME_MS.min, Math.min(Number(ms) || TIME_MS.default, TIME_MS.max));

/** where a problem in the learner's code is */
export interface CodeError {
  /** the kind of error as the language names it (SyntaxError, NameError, AssertionError…) */
  readonly type: string;
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
  /** the error came from the test's own code, not from the learner's files */
  readonly inTest?: boolean;
  /** an assertion that compared two values and has no message of its own: the two values as text (the activity words it) */
  readonly expected?: string;
  readonly got?: string;
  /** python, ModuleNotFoundError: true when the module is a package the app knows (one this item does not list), false when it
      is not (a misspelled module, one of the item's own files) */
  readonly known?: boolean;
}

/** a result set of a SQL statement */
export interface CodeTable {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
  /** how many rows the statement returned (rows holds at most ROWS_MAX of them, grade.ts) */
  readonly rowCount?: number;
  /** rows were left out (more than ROWS_MAX, or over TABLE_CHARS_MAX) */
  readonly cut?: boolean;
}

/** how the result of a rows test differs from what it expects (for the learner: shown under a visible failed test) */
export interface RowsDiff {
  /** the test names columns and the result has others */
  readonly columns?: { readonly want: readonly string[]; readonly got: readonly string[] };
  /** how many rows the test expects and how many the statement returned */
  readonly count: { readonly want: number; readonly got: number };
  /** rows the test expects that the result does not have (at most 5) */
  readonly missing: readonly (readonly unknown[])[];
  /** rows of the result the test does not expect (at most 5) */
  readonly extra: readonly (readonly unknown[])[];
  /** an ordered test whose rows all came, in another order: the first position (0-based) that holds the wrong row */
  readonly order?: number;
  /** the result was cut (too many rows, or too large), so it was not compared row by row */
  readonly cut?: boolean;
}

export interface CodeTestResult {
  readonly ok: boolean;
  /** what failed (an error of the test's code, or what the program printed against what was expected) */
  readonly error?: CodeError;
  readonly got?: string;
  /** sql: a rows test that failed, how its rows differ */
  readonly diff?: RowsDiff;
}

/** what a runner answers */
export interface CodeRunResult {
  readonly stdout: string;
  readonly stderr: string;
  /** the error that stopped the program (run), or that stopped every test (a syntax error) */
  readonly error?: CodeError;
  /** python: the figures the program drew (matplotlib), PNG in base64 (run) */
  readonly images?: readonly string[];
  /** sql: the result sets of the statements (run) */
  readonly tables?: readonly CodeTable[];
  /** test: one per test, in order */
  readonly tests?: readonly CodeTestResult[];
  /** the program ran past timeMs and was stopped */
  readonly timeout?: boolean;
  /** the runner could not run it at all: a code (offline, unavailable, build…) */
  readonly fail?: string;
  /** stdout / stderr (or a Python reply) were cut to fit; the output ends with a mark */
  readonly truncated?: boolean;
  /** a server language (server.ts): how the run on our server went, for the console's status line (server-line.ts) */
  readonly server?: ServerRun;
}

/** how one run on our server went (code.run_server's RunResult, read by server.ts) or why it did not run */
export interface ServerRun {
  /** the language's id (go, rust …) */
  readonly language: string;
  /** why it did not run at all: no connection (or no API here), not signed in, too many runs, the runner not reachable */
  readonly blocked?: 'offline' | 'signin' | 'rate' | 'unavailable';
  /** rate: how long to wait (ms) */
  readonly retryAfterMs?: number;
  /** the step the run ended in: a compile error ends in 'compile' */
  readonly phase?: 'compile' | 'run';
  /** null: killed before it said (a limit, a signal) */
  readonly exitCode?: number | null;
  readonly signal?: string;
  readonly timedOut?: boolean;
  readonly oom?: boolean;
  /** stdout or stderr was cut at the output limit */
  readonly truncated?: boolean;
  /** from the press of Run to the start of the compile step (the queue, the container's start and the network), ms */
  readonly queuedMs?: number;
  readonly compileMs?: number;
  readonly runMs?: number;
  /** the language's limits on our server (RUN_LANGUAGES), for the words of a limit that stopped it */
  readonly limits: { readonly wallMs: number; readonly compileMs: number; readonly memoryMb: number; readonly outputKb: number };
  /** a compile error: the compiler's first message with its place, when the message says it (compile-errors.ts) */
  readonly compile?: { readonly message: string; readonly file?: string; readonly line?: number; readonly col?: number };
}

/** code.run_server through the device's operations client (src/adapters/device/code-server.ts): the input → the RunResult, or a
    throw (a NoemaError-like { code, params }: offline is dependency.unavailable, then runner.unavailable, rate.limited …) */
export type ServerCall = (input: Readonly<Record<string, unknown>>) => Promise<unknown>;

/** a language runner (an adapter of the port) */
export interface CodeRunner {
  run(job: CodeJob): Promise<CodeRunResult>;
  /** ends the job that runs now; that run() resolves with fail 'stopped' (the Stop button). With no job: nothing. */
  stop?(): void;
  close(): void;
}

/* ---------- the SQL view of the code workshop (sqlview.ts, sqlplan.ts; sandbox.ts sqlInfo) ---------- */

/** one step of SQLite's EXPLAIN QUERY PLAN, with the steps under it (sqlplan.ts planTree builds them from the plan's rows) */
export interface PlanNode {
  /** the row's id (EXPLAIN QUERY PLAN's first column) */
  readonly id: number;
  /** SQLite's own text of the step, as it gives it (SCAN t, SEARCH t USING INDEX i (a=?), USE TEMP B-TREE FOR ORDER BY…) */
  readonly detail: string;
  readonly children: readonly PlanNode[];
}

/** a column of a table as PRAGMA table_info gives it */
export interface SchemaColumn {
  readonly name: string;
  /** the declared type ('' when none was declared) */
  readonly type: string;
  /** its place in the primary key (1, 2…), 0 when it is not part of it */
  readonly pk: number;
  readonly notNull: boolean;
  /** a foreign key: the table and column it points to ("students.id") */
  readonly ref?: string;
}

/** an index of a table (PRAGMA index_list / index_info) */
export interface SchemaIndex {
  readonly name: string;
  readonly columns: readonly string[];
  readonly unique: boolean;
  /** SQLite made it for a PRIMARY KEY or UNIQUE constraint (not a CREATE INDEX) */
  readonly auto: boolean;
}

/** a table (or view) of the database after the setup and the query's statements */
export interface SchemaTable {
  readonly name: string;
  readonly kind: 'table' | 'view';
  readonly columns: readonly SchemaColumn[];
  readonly indexes: readonly SchemaIndex[];
  /** how many rows it holds (tables only; missing for a view) */
  readonly rows?: number;
}

/** what sqlInfo answers: the plan of the query's last statement and the tables, or why there is nothing (a code: offline, build,
    unavailable, timeout, setup, closed). planError: SQLite's message when the last statement cannot be planned (a syntax error) or an
    earlier statement failed; the schema is then the database as far as it got. */
export type SqlInfo =
  { readonly plan: readonly PlanNode[]; readonly schema: readonly SchemaTable[]; readonly planError?: string } | { readonly fail: string };
