/* code@1, the debugger: the trace of one Python run, step by step (the code workshop, docs/INTERACTIVE_CODE.md). The Python runner (python.ts,
   trace()) runs the learner's entry under a trace function and sends back what it recorded as compact JSON: every frame snapshot
   and every object snapshot is stored once (tables F and O), each step names the snapshots it shows by index, and a step whose
   objects are those of the step before leaves them out. decodeTrace checks that text (it comes from the learner's sandbox: any
   field may be wrong) and expands it into steps the view can draw; the snapshots stay shared between steps, so 1,000 steps cost
   little memory. No words here: the view (view.ts) says everything. */
import type { CodeError } from '../types.ts';
import type { PyTraceJob, PyTraceReply } from '../python.ts';

/** a value as a frame or an object holds it: a primitive shown as text, or a reference to an object of the step's heap */
export type TraceValue =
  { readonly kind: 'prim'; readonly type: string; readonly text: string } | { readonly kind: 'ref'; readonly ref: number };

export type TraceObjectKind = 'list' | 'tuple' | 'set' | 'frozenset' | 'dict' | 'instance' | 'function' | 'class';

/** an object at one step (its ref is the same at every step: the object's identity during the run) */
export interface TraceObject {
  readonly ref: number;
  /** Python's name of its type (list, dict, Node…) */
  readonly type: string;
  readonly kind: TraceObjectKind;
  /** list, tuple, set, frozenset: the items (the first 40) */
  readonly items?: readonly TraceValue[];
  /** dict: key and value; instance and class: attribute name (a prim str) and value */
  readonly pairs?: readonly (readonly [TraceValue, TraceValue])[];
  /** how many items or pairs were left out */
  readonly more?: number;
  /** function: its name with its parameters, fact(n); class: its name */
  readonly label?: string;
}

/** one frame of the item's code on the stack */
export interface TraceFrame {
  /** the same number for the same call at every step (recursion: each call its own) */
  readonly id: number;
  /** the function's name; '<module>' for the global frame */
  readonly name: string;
  readonly line: number;
  readonly vars: readonly (readonly [string, TraceValue])[];
  /** how many more names the frame holds than it shows (at most 60 are shown) */
  readonly more?: number;
  /** the value the call returns (a return step, top frame only) */
  readonly ret?: TraceValue;
}

export type TraceEvent = 'call' | 'line' | 'return' | 'exception' | 'error';

export interface TraceStep {
  /** call: a function starts (its def line); line: the line about to run; return: a call ends (ret on the top frame); exception:
      an exception is raised here; error: the last step of a program an uncaught exception stopped (Trace.error) */
  readonly event: TraceEvent;
  readonly file: string;
  readonly line: number;
  /** the item's frames, the outermost (the global frame) first, the running one last */
  readonly frames: readonly TraceFrame[];
  /** the objects reachable from the frames, by ref */
  readonly heap: ReadonlyMap<number, TraceObject>;
  /** how much of Trace.stdout had been printed at this step (characters) */
  readonly out: number;
  /** exception: "ZeroDivisionError: division by zero" */
  readonly exception?: string;
  /** a deep recursion: how many calls between the global frame and frames[1] are not shown (at most 40 frames are) */
  readonly hidden?: number;
}

/** why a trace ends before the program does */
export type TraceStop = 'steps' | 'time' | 'size' | 'cut';

export interface Trace {
  readonly files: readonly string[];
  readonly entry: string;
  readonly steps: readonly TraceStep[];
  /** everything the program printed while it was followed */
  readonly stdout: string;
  /** the uncaught exception (or syntax error) that ended the program */
  readonly error?: CodeError;
  /** the trace stopped early: at maxSteps steps, at its time, at its size, or cut (Python turned the trace function off: the
      program at its recursion limit, or a trace function of its own) */
  readonly stop?: TraceStop;
  /** the most steps a trace records (1,000) */
  readonly maxSteps: number;
  /** no trace at all: the run passed its time budget */
  readonly timeout?: boolean;
  /** no trace at all: a code of the runner (offline, unavailable, build, stopped, closed…) */
  readonly fail?: string;
}

/** what traceRun needs of the Python runner (createPythonRunner's trace) */
export interface TraceRunner {
  trace(job: PyTraceJob): Promise<PyTraceReply>;
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const int = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isInteger(v) ? v : d);
const KINDS: ReadonlySet<string> = new Set(['list', 'tuple', 'set', 'frozenset', 'dict', 'instance', 'function', 'class']);
const EVENTS: ReadonlySet<string> = new Set(['call', 'line', 'return', 'exception', 'error']);
const STOPS: ReadonlySet<string> = new Set(['steps', 'time', 'size', 'cut']);
const EMPTY_HEAP: ReadonlyMap<number, TraceObject> = new Map();
export const MAX_STEPS = 1000;

/** a value of the wire: a number is a reference, [type, text] a primitive; anything else is shown as "?" */
export function decodeValue(v: unknown): TraceValue {
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return { kind: 'ref', ref: v };
  if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string')
    return { kind: 'prim', type: v[0].slice(0, 60), text: v[1].slice(0, 400) };
  return { kind: 'prim', type: '?', text: '?' };
}

const pairsOf = (v: unknown): (readonly [TraceValue, TraceValue])[] | undefined =>
  Array.isArray(v)
    ? v.filter((p): p is unknown[] => Array.isArray(p) && p.length === 2).map(p => [decodeValue(p[0]), decodeValue(p[1])] as const)
    : undefined;

function decodeObject(o: unknown): TraceObject | null {
  if (!isObj(o) || !KINDS.has(str(o.k))) return null;
  const ref = int(o.r);
  if (ref < 1) return null;
  const items = Array.isArray(o.i) ? o.i.map(decodeValue) : undefined;
  const pairs = pairsOf(o.d);
  const more = int(o.m);
  return {
    ref,
    type: str(o.t, '?').slice(0, 80),
    kind: str(o.k) as TraceObjectKind,
    ...(items ? { items } : {}),
    ...(pairs ? { pairs } : {}),
    ...(more > 0 ? { more } : {}),
    ...(typeof o.s === 'string' ? { label: o.s.slice(0, 200) } : {}),
  };
}

function decodeFrame(f: unknown): TraceFrame | null {
  if (!isObj(f)) return null;
  const vars = Array.isArray(f.v)
    ? f.v
        .filter((p): p is unknown[] => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string')
        .map(p => [String(p[0]).slice(0, 120), decodeValue(p[1])] as const)
    : [];
  return {
    id: int(f.i),
    name: str(f.n, '?').slice(0, 120),
    line: int(f.l),
    vars,
    ...(int(f.m) > 0 ? { more: int(f.m) } : {}),
    ...('r' in f ? { ret: decodeValue(f.r) } : {}),
  };
}

function decodeError(e: unknown): CodeError | undefined {
  if (!isObj(e)) return undefined;
  return {
    type: str(e.type, 'Error'),
    message: str(e.message).slice(0, 2000),
    ...(typeof e.file === 'string' ? { file: e.file } : {}),
    ...(typeof e.line === 'number' ? { line: e.line } : {}),
  };
}

/** the harness's JSON → a Trace. Bad entries are left out (a step naming a frame that is not there loses that frame), never thrown */
export function decodeTrace(raw: unknown): Trace {
  if (!isObj(raw) || raw.v !== 1) return { files: [], entry: '', steps: [], stdout: '', maxSteps: MAX_STEPS, fail: 'build' };
  const files = Array.isArray(raw.files) ? raw.files.filter((x): x is string => typeof x === 'string') : [];
  const F = Array.isArray(raw.F) ? raw.F.map(decodeFrame) : [];
  const O = Array.isArray(raw.O) ? raw.O.map(decodeObject) : [];
  const stdout = str(raw.stdout);
  const steps: TraceStep[] = [];
  let heap = EMPTY_HEAP,
    lastOut = 0;
  for (const s of Array.isArray(raw.steps) ? raw.steps : []) {
    if (!isObj(s)) continue;
    if (Array.isArray(s.h)) {
      // a new heap; a step without h has the heap of the step before
      const m = new Map<number, TraceObject>();
      for (const i of s.h) {
        const o = O[int(i, -1)];
        if (o) m.set(o.ref, o);
      }
      heap = m;
    }
    const frames = Array.isArray(s.s) ? s.s.map(i => F[int(i, -1)]).filter((f): f is TraceFrame => f != null) : [];
    // what was printed never shrinks and never passes the text that came back
    lastOut = Math.min(stdout.length, Math.max(lastOut, int(s.o)));
    const event = EVENTS.has(str(s.e)) ? (str(s.e) as TraceEvent) : 'line';
    steps.push({
      event,
      file: files[int(s.f)] ?? str(raw.entry),
      line: Math.max(0, int(s.l)),
      frames,
      heap,
      out: lastOut,
      ...(typeof s.x === 'string' ? { exception: s.x.slice(0, 400) } : {}),
      ...(int(s.k) > 0 ? { hidden: int(s.k) } : {}),
    });
  }
  const error = decodeError(raw.error);
  const stop = str(raw.stop);
  return {
    files,
    entry: str(raw.entry),
    steps,
    stdout,
    maxSteps: Math.max(1, int(raw.max, MAX_STEPS)),
    ...(error ? { error } : {}),
    ...(STOPS.has(stop) ? { stop: stop as TraceStop } : {}),
  };
}

/** runs the job on the Python runner under the debugger's trace function; always resolves (fail / timeout when there is no trace) */
export async function traceRun(runner: TraceRunner, job: PyTraceJob): Promise<Trace> {
  const empty = { files: Object.keys(job.files), entry: job.entry, steps: [], stdout: '', maxSteps: MAX_STEPS } as const;
  let r: PyTraceReply;
  try {
    r = await runner.trace(job);
  } catch {
    return { ...empty, fail: 'build' };
  }
  if (r.timeout) return { ...empty, timeout: true };
  if (r.error) return { ...empty, error: r.error };
  if (r.fail || r.raw === undefined) return { ...empty, fail: r.fail ?? 'build' };
  return decodeTrace(r.raw);
}

/** what step i printed: the text that came out between the step before and this one */
export function printedAt(trace: Trace, i: number): string {
  const s = trace.steps[i];
  if (!s) return '';
  const before = i > 0 ? (trace.steps[i - 1]?.out ?? 0) : 0;
  return trace.stdout.slice(before, s.out);
}

/** the objects of a step in the order the picture shows them: depth first from the frames (outermost first, names in order), so an
    object comes right after the first one that refers to it and a chain (a linked list, a tree's left branch) stays together;
    objects nothing reaches at this step are left out */
export function objectOrder(step: TraceStep): TraceObject[] {
  const out: TraceObject[] = [];
  const seen = new Set<number>();
  const refsOf = (o: TraceObject): TraceValue[] => [...(o.items ?? []), ...(o.pairs ?? []).flatMap(([a, b]) => [a, b])];
  const visit = (root: TraceValue | undefined): void => {
    // an explicit stack (no recursion: a long chain is as deep as it is long)
    const stack: (TraceValue | undefined)[] = [root];
    while (stack.length) {
      const v = stack.pop();
      if (v?.kind !== 'ref' || seen.has(v.ref)) continue;
      const o = step.heap.get(v.ref);
      if (!o) continue;
      seen.add(v.ref);
      out.push(o);
      stack.push(...refsOf(o).reverse());
    }
  };
  for (const f of step.frames) {
    for (const [, v] of f.vars) visit(v);
    visit(f.ret);
  }
  return out;
}

/** the names that hold another value than at the step before, in the same call (frame id; a name that refers to the same object
    is not changed, even when the object is: changedObjects says that): what the picture marks as changed */
export function changedVars(trace: Trace, i: number): ReadonlyMap<number, ReadonlySet<string>> {
  const out = new Map<number, Set<string>>();
  const s = trace.steps[i],
    p = trace.steps[i - 1];
  if (!s || !p) return out;
  const show = (v: TraceValue): string => (v.kind === 'prim' ? 'p' + v.type + ':' + v.text : 'r' + String(v.ref));
  for (const f of s.frames) {
    const before = p.frames.find(x => x.id === f.id);
    if (!before) continue; // a new call: everything in it is new, nothing is marked
    const old = new Map(before.vars.map(([k, v]) => [k, show(v)]));
    const set = new Set<string>();
    for (const [k, v] of f.vars) if (old.get(k) !== show(v)) set.add(k);
    if (set.size) out.set(f.id, set);
  }
  return out;
}

/** the objects whose content differs from the step before (a new object is not marked): snapshots are shared, so a changed object
    is another snapshot */
export function changedObjects(trace: Trace, i: number): ReadonlySet<number> {
  const out = new Set<number>();
  const s = trace.steps[i],
    p = trace.steps[i - 1];
  if (!s || !p || s.heap === p.heap) return out;
  for (const [ref, o] of s.heap) {
    const before = p.heap.get(ref);
    if (before && before !== o) out.add(ref);
  }
  return out;
}

/** how deep the calls go at a step (1: the global frame only) */
export const depthOf = (s: TraceStep): number => Math.max(1, s.frames.length);
