/* code@1, the debugger (Python, step by step): traceRun follows one run on the Python runner (python.ts trace()), mountDebugger
   draws the trace as the memory picture (view.ts). The workshop and the activity import it from here. */
export {
  changedObjects,
  changedVars,
  decodeTrace,
  depthOf,
  MAX_STEPS,
  objectOrder,
  printedAt,
  traceRun,
  type Trace,
  type TraceEvent,
  type TraceFrame,
  type TraceObject,
  type TraceObjectKind,
  type TraceRunner,
  type TraceStep,
  type TraceStop,
  type TraceValue,
} from './trace.ts';
export { mountDebugger, type DebuggerOptions, type DebuggerView } from './view.ts';
export type { PyTraceJob, PyTraceReply } from '../python.ts';
