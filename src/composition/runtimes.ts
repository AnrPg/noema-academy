/**
 * The entry of build/runtimes.js (tools/esbuild.mjs, kind "lazy"): the code of every activity runtime (src/runtimes), in one
 * piece the page loads the first time an activity needs a runtime (ACT.runtime(id), src/runtimes/library.ts, wired in
 * src/composition/browser.ts). It hands them over on self.__noemaRuntimesPiece, which the loader reads right after the
 * script has run.
 */
import { RUNTIME_PLUGINS } from '../runtimes/plugins.ts';
import type { RuntimesPiece } from '../runtimes/library.ts';
import type { RuntimeHost, RuntimePlugin } from '../runtimes/types.ts';
import * as codeEditorDoor from '../runtimes/code/editor-door.ts';
import * as codePython from '../runtimes/code/python.ts';
import * as codeSandbox from '../runtimes/code/sandbox.ts';
import * as codeSqlPlan from '../runtimes/code/sqlplan.ts';
import * as codeServer from '../runtimes/code/server.ts';
import * as codeServerLine from '../runtimes/code/server-line.ts';
import * as deviceCodeServer from '../adapters/device/code-server.ts';
import * as runContracts from '../contracts/code-runner.ts';
import * as pyRunner from '../runtimes/py-module/runner.ts';
import { lazyToolTask, toolsLoader, toolsUrlNextTo } from './tools-door.ts';

// tool-task@1 is its own piece, build/tools.js (src/composition/tools-piece.ts: its runtime, styles and the device's tools —
// the AWS adapter, the vault of keys, the linked tools — on the path of no other activity, review T22). The build leaves its
// code out of this file (tools/esbuild.mjs `without`); its entry here loads build/tools.js, next to this script.
const loadTools = toolsLoader(
  toolsUrlNextTo(((globalThis as { document?: Document }).document?.currentScript as HTMLScriptElement | null | undefined)?.src),
);
/** code@1 gets the device's code.run_server for its server languages (src/adapters/device/code-server.ts; docs/INTERACTIVE_CODE.md
    "The server runner: the screens"): the host the core made, with runServer and the device's connection added */
const withRunServer = (p: RuntimePlugin): RuntimePlugin =>
  Object.freeze({
    ...p,
    entry: () =>
      p.entry().then(m => ({
        create: (host: RuntimeHost) => m.create(Object.freeze({ ...host, runServer: deviceCodeServer.deviceRunServer })),
      })),
  });
const piece: RuntimesPiece = Object.freeze({
  plugins: RUNTIME_PLUGINS.map(p =>
    p.manifest.id === 'tool-task@1' ? lazyToolTask(p, loadTools) : p.manifest.id === 'code@1' ? withRunServer(p) : p,
  ),
});
(globalThis as { __noemaRuntimesPiece?: RuntimesPiece }).__noemaRuntimesPiece = piece;

/** the code@1 modules the code workshop reuses (build/workshop.js, tools/esbuild.mjs runtimesShared, ADR 056): one copy, here.
 * The editor door is one of them because it keeps the loading of build/editor.js (one CodeMirror on the page); the SQL plan's
 * helpers because the sandbox already brings them. One key per line, `'src/…/x.ts': name,`: the build reads this table, and it
 * fails when the workshop bundles again a module that is in build/runtimes.js but not listed here. */
export const RUNTIMES_SHARED = {
  'src/runtimes/code/sandbox.ts': codeSandbox,
  'src/runtimes/code/python.ts': codePython,
  'src/runtimes/code/editor-door.ts': codeEditorDoor,
  'src/runtimes/code/sqlplan.ts': codeSqlPlan,
  'src/runtimes/code/server.ts': codeServer,
  'src/runtimes/code/server-line.ts': codeServerLine,
  'src/adapters/device/code-server.ts': deviceCodeServer,
  'src/contracts/code-runner.ts': runContracts,
  'src/runtimes/py-module/runner.ts': pyRunner,
};
declare const __NOEMA_RUNTIMES_STAMP__: string | undefined;
/** the build's stamp of the shared modules (tools/esbuild.mjs runtimesStamp, defined at build time): build/workshop.js carries the
    same one and refuses to run beside a build/runtimes.js of another build (a cached older file) instead of failing later */
export const RUNTIMES_STAMP: string = typeof __NOEMA_RUNTIMES_STAMP__ === 'string' ? __NOEMA_RUNTIMES_STAMP__ : '';
Object.assign(globalThis, { __noemaRuntimesShared: Object.freeze({ ...RUNTIMES_SHARED }), __noemaRuntimesStamp: RUNTIMES_STAMP });
