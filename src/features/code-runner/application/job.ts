/**
 * A job for the server runner, checked, and the sandbox spec it becomes (docs/adr/072). The API checks a job with the same
 * function before it calls the runner, and the runner again before it starts anything: the runner trusts no caller.
 *
 *   · the language is one of RUN_LANGUAGES with where 'server';
 *   · at most RUN_JOB_LIM.files files, each path RUN_PATH_RE (no "..", no absolute path, no control file of the image);
 *   · the entry is one of the files, with an extension of its language (default: the language's entry, or the only file
 *     with such an extension);
 *   · files, stdin and args together at most limits.filesKb (UTF-8): the Kubernetes ConfigMap holds at most 1 MB;
 *   · the limits are the language's, lowered by the job where it asks (clampLimits), never raised.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import {
  RUN_JOB_LIM,
  RUN_PATH_RE,
  clampLimits,
  languageLimits,
  runLanguage,
  type RunLanguage,
  type RunLimits,
} from '../../../contracts/code-runner.ts';
import type { RunJob } from '../../../ports/code-runner.ts';
import type { SandboxSpec } from '../../../ports/sandboxes.ts';

export interface CheckedJob {
  readonly job: RunJob;
  readonly lang: RunLanguage;
  readonly entry: string;
  readonly limits: RunLimits;
  /** files, stdin and args, in bytes */
  readonly bytes: number;
}

const enc = new TextEncoder();
const size = (t: string): number => enc.encode(t).length;
const extOf = (p: string): string => {
  const name = p.slice(p.lastIndexOf('/') + 1);
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i) : '';
};
const invalid = (path: string, message: string): NoemaError => new NoemaError('input.invalid', message, { params: { path } });
const constraint = (rule: string, message: string, params: Record<string, string | number> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...params } });

/** the job checked, with its entry and limits; or why it is refused */
export function checkJob(job: RunJob): Result<CheckedJob> {
  const lang = typeof job.language === 'string' ? runLanguage(job.language) : null;
  if (lang?.where !== 'server')
    return err(
      lang
        ? constraint('runner.language', `${lang.id} runs in the browser, not on the server runner`, { language: lang.id })
        : invalid('/language', 'not a language of the server runner'),
    );
  if (typeof job.files !== 'object' || Array.isArray(job.files)) return err(invalid('/files', 'files must be path → text'));
  const paths = Object.keys(job.files);
  if (!paths.length) return err(invalid('/files', 'a job has at least one file'));
  if (paths.length > RUN_JOB_LIM.files) return err(invalid('/files', `at most ${String(RUN_JOB_LIM.files)} files`));
  let bytes = 0;
  for (const p of paths) {
    const text = job.files[p];
    if (p.length > RUN_JOB_LIM.pathChars || !RUN_PATH_RE.test(p) || p.split('/').some(s => s === '.' || s === '..'))
      return err(invalid(`/files/${p}`, `not a file path a job may use: ${p}`));
    if (typeof text !== 'string') return err(invalid(`/files/${p}`, 'a file is text'));
    bytes += size(text);
  }
  const exts = lang.exts ?? [];
  let entry = job.entry;
  if (entry === undefined) {
    if (lang.entry && paths.includes(lang.entry)) entry = lang.entry;
    else {
      const code = paths.filter(p => exts.includes(extOf(p)));
      if (code.length === 1) entry = code[0];
    }
  }
  if (entry === undefined) return err(invalid('/entry', `which file runs? name the entry (${lang.entry ?? 'main'} by default)`));
  if (!paths.includes(entry)) return err(invalid('/entry', `the entry ${entry} is not one of the files`));
  if (exts.length && !exts.includes(extOf(entry)))
    return err(invalid('/entry', `the entry of a ${lang.name} job ends in ${exts.join(' or ')}`));
  if (job.stdin !== undefined) {
    if (typeof job.stdin !== 'string') return err(invalid('/stdin', 'stdin is text'));
    if (size(job.stdin) > RUN_JOB_LIM.stdinKb * 1024)
      return err(invalid('/stdin', `stdin holds at most ${String(RUN_JOB_LIM.stdinKb)} KB`));
    bytes += size(job.stdin);
  }
  if (job.args !== undefined) {
    if (!Array.isArray(job.args) || job.args.length > RUN_JOB_LIM.args)
      return err(invalid('/args', `at most ${String(RUN_JOB_LIM.args)} arguments`));
    for (const [i, a] of job.args.entries()) {
      if (typeof a !== 'string' || a.length > RUN_JOB_LIM.argChars || a.includes('\0'))
        return err(invalid(`/args/${String(i)}`, `an argument is text of at most ${String(RUN_JOB_LIM.argChars)} characters`));
      bytes += size(a) + 3;
    }
  }
  const limits = clampLimits(languageLimits(lang), job.limits);
  if (bytes > limits.filesKb * 1024)
    return err(
      constraint('runner.size', `the job carries ${String(Math.ceil(bytes / 1024))} KB: at most ${String(limits.filesKb)} KB`, {
        kb: Math.ceil(bytes / 1024),
        limit: limits.filesKb,
      }),
    );
  return ok({ job, lang, entry, limits, bytes });
}

/** the time a sandbox gets beyond compile and run (its start, copying the files, the result line) */
export const START_GRACE_MS = 5000;

/** the sandbox spec of a checked job: the files at /in with the image's control files .stdin, .args and .entry */
export function sandboxSpec(c: CheckedJob, d: { readonly id: string; readonly image: string; readonly now: number }): SandboxSpec {
  const { job, limits } = c;
  return {
    id: d.id,
    image: d.image,
    files: {
      ...job.files,
      '.stdin': job.stdin ?? '',
      '.args': JSON.stringify(job.args ?? []),
      '.entry': c.entry,
    },
    // the image's entry kills the compiler and the program at these (whole seconds, rounded up: cloud/runner/images/common/
    // noema-run), so a timeout names its phase; the sandbox's own deadline is the backstop
    env: {
      NOEMA_LANGUAGE: c.lang.id,
      ...(limits.compileMs > 0 ? { NOEMA_COMPILE_TIMEOUT_S: String(Math.ceil(limits.compileMs / 1000)) } : {}),
      NOEMA_RUN_TIMEOUT_S: String(Math.ceil(limits.wallMs / 1000)),
      NOEMA_COMPILE_MS: String(limits.compileMs),
      NOEMA_RUN_MS: String(limits.wallMs),
      NOEMA_OUTPUT_BYTES: String(limits.outputKb * 1024),
    },
    limits: { cpus: limits.cpus, memoryMb: limits.memoryMb, pids: limits.pids, workMb: limits.workMb },
    deadlineAt: d.now + limits.compileMs + limits.wallMs + START_GRACE_MS,
  };
}
