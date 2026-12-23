/* code@1: the Python runner (an adapter of the port in types.ts, docs/INTERACTIVE_CODE.md §6). It reuses py-module@1's Python
   service (src/runtimes/py-module/runner.ts): the same pinned Pyodide download, the same sandboxed frame with no network, the same
   budget that stops a run that never ends. What runs there is our harness (HARNESS below) as the "activity": each step() is one job
   — it writes the learner's files into a fresh folder, runs the entry as __main__ with stdin (run), or, for each test, runs the
   setup and the files as a module, then the test's code (it passes when nothing fails) or compares what the program printed. */
import type { PyService, RunnerPort } from '../py-module/runner.ts';
import type { ActivityItem } from '../types.ts';
import type { CodeError, CodeJob, CodeRunner, CodeRunResult } from './types.ts';
import { outputMatches } from './sandbox.ts';

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);

/** the harness: a py-module@1 "activity" whose step(job) runs the learner's code (no network, no js: the runner's sandbox) */
export const HARNESS = String.raw`
import sys, io, os, json, traceback, builtins, importlib, base64
import warnings
os.environ['MPLBACKEND'] = 'Agg'   # matplotlib draws into pictures: the runner has no page
warnings.filterwarnings('ignore', message='.*non-interactive.*cannot be shown')   # plt.show(): the figures are shown under the output

_N = [0]
_LIM = 20000

class _Cap(io.StringIO):
    def write(self, s):
        if self.tell() < _LIM: return super().write(s[: _LIM - self.tell()])
        return len(s)

def _where(tb, files):
    file, line = None, None
    for fr in traceback.extract_tb(tb):
        b = os.path.basename(fr.filename)
        if b in files: file, line = b, fr.lineno
    return file, line

def _err(e, files):
    file, line = _where(e.__traceback__, files)
    if isinstance(e, SyntaxError) and e.filename and os.path.basename(str(e.filename)) in files:
        file, line = os.path.basename(e.filename), e.lineno
    msg = str(e) if not isinstance(e, SyntaxError) else (e.msg or str(e))
    d = {'type': type(e).__name__, 'message': msg[:2000]}
    if file: d['file'] = file
    if line: d['line'] = line
    return d

def _fresh(files):
    _N[0] += 1
    d = '/tmp/noema_code/%d' % _N[0]
    os.makedirs(d, exist_ok=True)
    for n, t in files.items():
        with open(os.path.join(d, n), 'w', encoding='utf-8') as f: f.write(t)
    mods = [n[:-3] for n in files if n.endswith('.py')]
    for m in mods: sys.modules.pop(m, None)
    importlib.invalidate_caches()
    return d

def _exec(job, stdin, as_main, extra):
    files = job['files']
    d = _fresh(files)
    out, err = _Cap(), _Cap()
    o0, e0, i0, p0, c0 = sys.stdout, sys.stderr, sys.stdin, list(sys.path), os.getcwd()
    sys.stdout, sys.stderr, sys.stdin = out, err, io.StringIO(stdin)
    sys.path.insert(0, d)
    os.chdir(d)
    error = None
    try:
        g = {'__name__': '__main__' if as_main else 'solution', '__builtins__': builtins}
        if job.get('setup'): exec(compile(job['setup'], 'setup.py', 'exec'), g)
        entry = job['entry']
        exec(compile(files[entry], os.path.join(d, entry), 'exec'), g)
        if extra: exec(compile(extra, 'test.py', 'exec'), g)
    except SystemExit:
        pass
    except BaseException as e:
        error = _err(e, files)
        if error.get('file') is None and extra and any(fr.filename == 'test.py' for fr in traceback.extract_tb(e.__traceback__)):
            error['inTest'] = True
    finally:
        sys.stdout, sys.stderr, sys.stdin = o0, e0, i0
        sys.path[:] = p0
        os.chdir(c0)
    quiet = lambda t: ''.join(l for l in t.splitlines(True) if not l.startswith('Matplotlib is building the font cache'))
    return {'stdout': quiet(out.getvalue()), 'stderr': quiet(err.getvalue()), 'error': error}

def _figures():
    # the figures the program drew with matplotlib, as small PNG pictures (at most 2, about 40 KB together)
    plt = sys.modules.get('matplotlib.pyplot')
    if plt is None: return []
    out, size = [], 0
    try:
        for n in plt.get_fignums()[:2]:
            b = io.BytesIO()
            plt.figure(n).savefig(b, format='png', dpi=60, bbox_inches='tight')
            t = base64.b64encode(b.getvalue()).decode('ascii')
            if size + len(t) > 40000: break
            out.append(t); size += len(t)
    finally:
        plt.close('all')
    return out

def step(job, state):
    if job.get('mode') == 'run':
        r = _exec(job, job.get('stdin') or '', True, None)
        r['images'] = _figures()
        return {k: v for k, v in r.items() if v is not None}
    tests = []
    for t in job.get('tests') or []:
        if t.get('output') is not None:
            r = _exec(job, t.get('stdin') or '', True, None)
            tests.append({'stdout': r['stdout'][:4000], 'error': r['error']})
        else:
            r = _exec(job, '', False, t.get('code') or '')
            tests.append({'error': r['error']})
        _figures()
    return {'tests': tests}
`;

/** the Python runner on one Python service; box holds the hidden runner frame */
export function createPythonRunner(py: PyService, act: ActivityItem, box: HTMLElement, onStatus?: (p: Obj) => void): CodeRunner {
  let R: RunnerPort | null = null,
    closed = false,
    queue: Promise<unknown> = Promise.resolve();
  const timeMs = Math.max(500, Math.min(Number(act.timeMs) || 5000, 10000));
  const start = (): RunnerPort => {
    const r = py.mountRunner(box, {
      act: {
        id: act.id,
        python: HARNESS,
        packages: Array.isArray(act.packages) ? act.packages : [],
        stepMs: timeMs,
        requiresNetwork: act.requiresNetwork === true,
      },
      init: { activityId: act.id, strings: {}, locale: 'en', state: null },
      title: 'python',
      onMessage: () => undefined, // the harness sends nothing of its own
      onFail: () => {
        R = null;
      },
    });
    if (onStatus) r.on('py:status', onStatus);
    return r;
  };
  async function once(job: CodeJob): Promise<CodeRunResult> {
    if (closed) return { stdout: '', stderr: '', fail: 'closed' };
    R = R ?? start();
    const payload = {
      mode: job.mode,
      files: job.files,
      entry: job.entry,
      stdin: job.stdin,
      setup: job.setup,
      tests: job.tests.map(t => ({ code: t.code ?? null, output: t.output ?? null, stdin: t.stdin ?? null })),
    };
    const r = await R.step(payload);
    if (!isObj(r.outputs)) {
      const e = isObj(r.error) ? r.error : {};
      const code = typeof e.code === 'string' ? e.code : 'python';
      if (code === 'runaway') {
        R.restart(); // the worker was stopped: the next job starts Python again
        return job.mode === 'run'
          ? { stdout: '', stderr: '', timeout: true }
          : { stdout: '', stderr: '', tests: job.tests.map(() => ({ ok: false, error: { type: 'Timeout', message: '' } })) };
      }
      return { stdout: '', stderr: '', fail: ['offline', 'fetch', 'unavailable', 'timeout', 'closed'].includes(code) ? code : 'build' };
    }
    const o = r.outputs;
    const err = (x: unknown): CodeError | undefined =>
      isObj(x)
        ? {
            type: str(x.type, 'Error'),
            message: str(x.message),
            ...(typeof x.file === 'string' ? { file: x.file } : {}),
            ...(typeof x.line === 'number' ? { line: x.line } : {}),
          }
        : undefined;
    if (job.mode === 'run') {
      const e = err(o.error);
      const images = Array.isArray(o.images)
        ? o.images.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9+/=]+$/.test(x))
        : [];
      return { stdout: str(o.stdout), stderr: str(o.stderr), ...(e ? { error: e } : {}), ...(images.length ? { images } : {}) };
    }
    const list = Array.isArray(o.tests) ? (o.tests as unknown[]) : [];
    return {
      stdout: '',
      stderr: '',
      tests: job.tests.map((t, i) => {
        const x = isObj(list[i]) ? list[i] : {};
        const e = err(x.error);
        if (e) return { ok: false, error: e };
        if (t.output != null) {
          const got = str(x.stdout);
          const ok = outputMatches(got, t.output, t.match);
          return ok ? { ok } : { ok, got: got.slice(0, 2000) };
        }
        return { ok: true };
      }),
    };
  }
  return {
    run(job) {
      const p = queue.then(() => once(job));
      queue = p.catch(() => undefined);
      return p;
    },
    close() {
      closed = true;
      const r = R;
      R = null;
      r?.close();
    },
  };
}
