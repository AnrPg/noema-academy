/**
 * The entry of build/runtimes.js (tools/esbuild.mjs, kind "lazy"): the code of every activity runtime (src/runtimes), in one
 * piece the page loads the first time an activity needs a runtime (ACT.runtime(id), src/runtimes/library.ts, wired in
 * src/composition/browser.ts). It hands them over on self.__noemaRuntimesPiece, which the loader reads right after the
 * script has run.
 */
import { RUNTIME_PLUGINS } from '../runtimes/plugins.ts';
import type { RuntimesPiece } from '../runtimes/library.ts';
import * as codePython from '../runtimes/code/python.ts';
import * as codeSandbox from '../runtimes/code/sandbox.ts';
import * as pyRunner from '../runtimes/py-module/runner.ts';

const piece: RuntimesPiece = Object.freeze({ plugins: RUNTIME_PLUGINS });
(globalThis as { __noemaRuntimesPiece?: RuntimesPiece }).__noemaRuntimesPiece = piece;

/** the code@1 runners the code workshop reuses (build/workshop.js, tools/esbuild.mjs runtimesShared, ADR 056): one copy, here.
 * One key per line: the build reads this table. */
export const RUNTIMES_SHARED = {
  'src/runtimes/code/sandbox.ts': codeSandbox,
  'src/runtimes/code/python.ts': codePython,
  'src/runtimes/py-module/runner.ts': pyRunner,
};
(globalThis as { __noemaRuntimesShared?: unknown }).__noemaRuntimesShared = RUNTIMES_SHARED;
