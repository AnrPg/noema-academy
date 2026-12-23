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
  /** the time the whole job may take (ms) */
  readonly timeMs: number;
}

/** where a problem in the learner's code is */
export interface CodeError {
  /** the kind of error as the language names it (SyntaxError, NameError, AssertionError…) */
  readonly type: string;
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
}

/** a result set of a SQL statement */
export interface CodeTable {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
}

export interface CodeTestResult {
  readonly ok: boolean;
  /** what failed (an error of the test's code, or what the program printed against what was expected) */
  readonly error?: CodeError;
  readonly got?: string;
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
}

/** a language runner (an adapter of the port) */
export interface CodeRunner {
  run(job: CodeJob): Promise<CodeRunResult>;
  close(): void;
}
