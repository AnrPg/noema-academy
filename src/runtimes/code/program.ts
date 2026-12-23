/* code@1: the pure helpers that turn the learner's JavaScript or TypeScript files into one program and map its lines back to the files
   (no DOM; unit tests in program.test.ts). TypeScript is turned into JavaScript with sucrase: types removed, the lines kept. */
import { transform } from 'sucrase';
import type { CodeError, CodeJob } from './types.ts';

/** TypeScript → JavaScript with the same lines (types removed); a syntax error → the error with its line */
export function toJs(language: string, src: string, file: string): { js: string } | { error: CodeError } {
  if (language !== 'typescript' || !/\.ts$/.test(file)) return { js: src };
  try {
    return { js: transform(src, { transforms: ['typescript'], disableESTransforms: true, keepUnusedImports: true }).code };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    const at = /\((\d+):(\d+)\)/.exec(m);
    return { error: { type: 'SyntaxError', message: m.replace(/\s*\(\d+:\d+\)\s*$/, ''), file, ...(at ? { line: Number(at[1]) } : {}) } };
  }
}

/** the program of a JavaScript or TypeScript job: the files in order, the entry last, and where each file starts (its first line - 1) */
export function joinProgram(
  job: Pick<CodeJob, 'language' | 'files' | 'entry'>,
): { program: string; starts: readonly (readonly [string, number])[] } | { error: CodeError } {
  const names = Object.keys(job.files).filter(n => /\.(js|ts)$/.test(n) && n !== job.entry);
  names.push(job.entry);
  let program = '',
    line = 0;
  const starts: [string, number][] = [];
  for (const n of names) {
    const r = toJs(job.language, job.files[n] ?? '', n);
    if ('error' in r) return r;
    starts.push([n, line]);
    program += r.js + '\n';
    line += r.js.split('\n').length;
  }
  return { program, starts };
}

/** a line of the joined program → the file and its line */
export function whereIs(starts: readonly (readonly [string, number])[], line: number): { file?: string; line?: number } {
  let hit: readonly [string, number] | undefined;
  for (const s of starts) if (line > s[1]) hit = s;
  return hit ? { file: hit[0], line: line - hit[1] } : {};
}
