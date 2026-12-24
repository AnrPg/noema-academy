/**
 * The server runner (docs/adr/072), context C13 (learning), on the server (noema-api): a program in a language the
 * browser cannot run (Go, Rust, Java, C/C++, C#, Kotlin, Ruby, PHP, R, Bash, Python with PyTorch/TensorFlow/JAX/PySpark),
 * run in its own container under gVisor, without network, within the language's limits, removed after. The API calls the
 * runner service (noema runner) over the cluster's network with a signed request; it never starts a container itself.
 */
import { command } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { RUN_JOB_LIM, RUN_LIMITS_MAX, RUN_PATH_RE, SERVER_LANGUAGES } from '../../code-runner.ts';

const runResult = obj(
  {
    phase: oneOf(['compile', 'run'], { description: 'the step the run ended in: a compile error ends in compile' }),
    exitCode: { type: ['integer', 'null'], description: 'null: killed before it said (time, memory)' },
    signal: str({ description: 'the signal that killed it (SIGKILL)' }),
    stdout: str(),
    stderr: str(),
    truncated: bool({ description: 'stdout or stderr was cut at the output limit' }),
    timedOut: bool(),
    oom: bool({ description: 'it ran out of memory' }),
    wallMs: int({ minimum: 0 }),
    compileMs: int({ minimum: 0 }),
    runMs: int({ minimum: 0 }),
  },
  ['phase', 'exitCode', 'stdout', 'stderr', 'truncated', 'timedOut', 'oom', 'wallMs'],
);

export const CODE_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'code.run_server',
    context: 'C13',
    summary:
      'Run a program in a language the browser cannot run (Go, Rust, Java, C/C++ …) on the server runner and answer what it printed.',
    description:
      'Each run gets its own container under gVisor with no network, the language’s CPU, memory, process and time limits (a job may ask for less, never more), and is removed after. A compile error, a non-zero exit, a timeout (timedOut) or running out of memory (oom) are results, not errors. Files are path → text, at most 64 files and 900 KB with stdin and args. At most 30 runs in 10 minutes and two at a time per person. No runner configured or none answering: runner.unavailable.',
    audiences: ['learner'],
    runs: 'server',
    mcp: false,
    input: obj(
      {
        language: oneOf(SERVER_LANGUAGES),
        files: arr(
          obj(
            {
              path: str({ pattern: RUN_PATH_RE.source, maxLength: RUN_JOB_LIM.pathChars }),
              text: str({ maxLength: RUN_LIMITS_MAX.filesKb * 1024 }),
            },
            ['path', 'text'],
          ),
          { minItems: 1, maxItems: RUN_JOB_LIM.files },
        ),
        entry: str({
          pattern: RUN_PATH_RE.source,
          maxLength: RUN_JOB_LIM.pathChars,
          description: 'the file to run (default: the language’s entry, main.go, Main.java …)',
        }),
        stdin: str({ maxLength: RUN_JOB_LIM.stdinKb * 1024 }),
        args: arr(str({ maxLength: RUN_JOB_LIM.argChars }), { maxItems: RUN_JOB_LIM.args }),
        limits: obj(
          {
            wallMs: int({ minimum: 100, maximum: RUN_LIMITS_MAX.wallMs }),
            compileMs: int({ minimum: 0, maximum: RUN_LIMITS_MAX.compileMs }),
            memoryMb: int({ minimum: 16, maximum: RUN_LIMITS_MAX.memoryMb }),
            outputKb: int({ minimum: 1, maximum: RUN_LIMITS_MAX.outputKb }),
          },
          [],
          { description: 'less than the language allows; more is lowered to its limit' },
        ),
        activityId: str({ pattern: '^[a-z0-9][a-z0-9-]{1,60}$', description: 'the coding activity the run belongs to, for the event' }),
      },
      ['language', 'files'],
    ),
    output: runResult,
    errors: ['input.constraint', 'rate.limited', 'runner.unavailable', 'runner.busy', 'sandbox.failed', 'dependency.timeout'],
    emits: ['CodeRanOnServer'],
    idempotent: true,
    timeoutMs: 180_000,
    costClass: 'high',
    examples: [
      {
        title: 'Hello in Go',
        audience: 'learner',
        input: {
          language: 'go',
          files: [{ path: 'main.go', text: 'package main\n\nimport "fmt"\n\nfunc main() { fmt.Println("hello") }\n' }],
        },
        output: {
          phase: 'run',
          exitCode: 0,
          stdout: 'hello\n',
          stderr: '',
          truncated: false,
          timedOut: false,
          oom: false,
          wallMs: 1840,
          compileMs: 1210,
          runMs: 4,
        },
      },
      {
        title: 'No runner in this deployment',
        audience: 'learner',
        input: { language: 'rust', files: [{ path: 'main.rs', text: 'fn main() {}\n' }] },
        error: 'runner.unavailable',
      },
    ],
  }),
];
