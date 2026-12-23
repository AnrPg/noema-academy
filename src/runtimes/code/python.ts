/* code@1: the Python runner (an adapter of the port in types.ts, docs/INTERACTIVE_CODE.md §6). It reuses py-module@1's Python
   service (src/runtimes/py-module/runner.ts): the same pinned Pyodide download, the same sandboxed frame with no network, the same
   budget that stops a run that never ends. What runs there is our harness (HARNESS below) as the "activity".
   · At start (under the runner's start budget, not the learner's time) the harness imports the item's packages, so the first
     `import pandas` of a run costs nothing; a restart after a timeout pays that again at start, never inside a run.
   · Each step() is ONE run or ONE test, so every run and every test has its own budget of timeMs. A run gets no tests (the hidden
     tests never reach a plain Run); an output test gets only its stdin (the expected text stays here).
   · Each run starts from a clean slate: one work folder, emptied; the item's modules forgotten; builtins, sys.modules, sys.path,
     the environment, warnings, the import hooks and a few modules the harness itself relies on put back as they were at start; the
     random generators seeded afresh. The interpreter itself is shared between runs (a restart costs seconds).
   · Each reply carries the step's nonce, a random value made here for that step. A reply without it (a message the learner's code
     posted itself through js) is not taken: the interpreter is restarted and the run or test fails. The modules js, pyodide_js and
     _noema_bridge cannot be imported by the learner's code. What remains possible: code that reads the harness's own frames can find
     the nonce of the step it runs in; the tests travel in the pack anyway (ADR 052), so this guards against accidents and casual
     forging, not against a determined learner.
   · The reply fits the runner's limit (60,000 characters of JSON): output past it is cut (and marked "…", truncated: true). */
import type { PyService, RunnerPort } from '../py-module/runner.ts';
import type { ActivityItem } from '../types.ts';
import type { CodeError, CodeJob, CodeRunner, CodeRunResult, CodeTestResult } from './types.ts';
import { outputMatches } from './sandbox.ts';

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
/** a result that may say its output was cut (the port gains `truncated` with R4; until then this is its shape here) */
type Result = CodeRunResult & { readonly truncated?: boolean };

/** the modules a package is imported by, where they differ from its name (as PY_IMPORTS in the domain's activities/rules.ts, which a
    runtime may not import); matplotlib: pyplot, so that its font cache is built at start */
const IMPORTS: Readonly<Record<string, readonly string[]>> = {
  'scikit-learn': ['sklearn'],
  'scikit-image': ['skimage'],
  pywavelets: ['pywt'],
  biopython: ['Bio'],
  beautifulsoup4: ['bs4'],
  pillow: ['PIL'],
  'cvxpy-base': ['cvxpy'],
  'opencv-python': ['cv2'],
  matplotlib: ['matplotlib', 'matplotlib.pyplot'],
  micropip: [],
};
export const importsOf = (packages: readonly string[]): string[] => [
  ...new Set(packages.flatMap(p => IMPORTS[p] ?? [p.replace(/-/g, '_')])),
];

/** the harness: a py-module@1 "activity" whose step(job) runs the learner's code (no network: the runner's sandbox) */
export const HARNESS = String.raw`
import sys, io, os, json, traceback, builtins, importlib, base64, shutil, random, time, warnings, types
import noema
os.environ['MPLBACKEND'] = 'Agg'   # matplotlib draws into pictures: the runner has no page
warnings.filterwarnings('ignore', message='.*non-interactive.*cannot be shown')   # plt.show(): the figures are shown under the output
sys.dont_write_bytecode = True     # no stale .pyc of a file the learner changed within the same second

_LIM = 20000        # characters of stdout / stderr kept while the program runs
_BUDGET = 56000     # characters of the reply as JSON (the runner refuses more than 60000)
_WORK = '/tmp/noema_code/work'
_BLOCK = ('js', 'pyodide_js', '_noema_bridge')   # the ways out to the worker: not for the learner's code
_dumps = json.dumps

def _preload():
    # the item's packages, imported now (the runner's start budget), not in the learner's first run; at most about 12 s
    t0 = time.monotonic()
    task = noema.task if isinstance(noema.task, dict) else {}
    for m in task.get('imports') or []:
        if time.monotonic() - t0 > 12: return
        try: importlib.import_module(str(m))
        except BaseException: pass
    plt = sys.modules.get('matplotlib.pyplot')
    if plt is not None and time.monotonic() - t0 < 12:
        try:
            f = plt.figure(); f.text(0.5, 0.5, 'x'); f.savefig(io.BytesIO(), format='png', dpi=20)
        except Exception: pass
        finally: plt.close('all')
_preload()
os.makedirs(_WORK, exist_ok=True)

# the clean slate every run starts from (and every run ends with)
_MODS = dict(sys.modules)
_KEEP = [m for m in ('builtins', 'json', 'json.encoder', 'json.decoder', 'math', 'random', 're', 'io', 'os', 'posixpath', 'traceback',
                     'importlib', 'shutil', 'time', 'warnings', 'base64', 'types', 'noema', '__main__') if m in sys.modules]
_DICTS = {m: dict(sys.modules[m].__dict__) for m in _KEEP}
_ENV = dict(os.environ)
_WARN = list(warnings.filters)
_REC = sys.getrecursionlimit()
_PATH = list(sys.path)
_META = list(sys.meta_path)
_HOOKS = list(sys.path_hooks)
_CWD = os.getcwd()
_SYS = (sys.stdout, sys.stderr, sys.stdin, sys.excepthook, sys.displayhook, list(sys.argv))
_SELF = None   # this module's own globals, taken at the end

def _restore():
    sys.settrace(None); sys.setprofile(None)
    sys.stdout, sys.stderr, sys.stdin, sys.excepthook, sys.displayhook = _SYS[:5]
    sys.argv = list(_SYS[5])
    sys.setrecursionlimit(_REC)
    sys.dont_write_bytecode = True
    sys.path[:] = _PATH; sys.meta_path[:] = _META; sys.path_hooks[:] = _HOOKS
    sys.path_importer_cache.clear()
    mods = sys.modules
    for k in list(mods):
        if k in _MODS:
            if mods[k] is not _MODS[k]: mods[k] = _MODS[k]
            continue
        m = mods[k]
        f = str(getattr(m, '__file__', None) or '')
        # the learner's own modules (and modules made by hand) go; a package's submodule imported on first use stays
        if m is None or not isinstance(m, types.ModuleType) or f.startswith(_WORK) or getattr(m, '__spec__', None) is None:
            del mods[k]
    for k, v in _MODS.items():
        if k not in mods: mods[k] = v
    for k, snap in _DICTS.items():
        d = _MODS[k].__dict__
        # what the learner's code added goes (a submodule imported on first use stays: its package must still name it)
        for a in [a for a in d if a not in snap and not isinstance(d[a], types.ModuleType)]: del d[a]
        d.update(snap)
    if _SELF is not None:
        g = globals()
        for a in [a for a in g if a not in _SELF]: del g[a]
        g.update(_SELF)
        a = getattr(_MODS.get('__main__'), '_ACT', None)
        if isinstance(a, dict): a['g'] = g   # the runner calls this harness's step(), not one the learner's code put there
    os.environ.clear(); os.environ.update(_ENV)
    warnings.filters[:] = _WARN
    try: warnings._filters_mutated()
    except Exception: pass
    try: os.chdir(_CWD)
    except Exception: pass
    random.seed()
    np = mods.get('numpy')
    if np is not None:
        try: np.random.seed()
        except Exception: pass
    mpl = mods.get('matplotlib')
    if mpl is not None and 'matplotlib.pyplot' in mods:
        try: mods['matplotlib.pyplot'].close('all'); mpl.rcdefaults()
        except Exception: pass

class _Cap(io.StringIO):
    cut = False
    def write(self, s):
        n = self.tell()
        if n < _LIM: super().write(s[: _LIM - n])
        if n + len(s) > _LIM: self.cut = True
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
    try: msg = str(e) if not isinstance(e, SyntaxError) else (e.msg or str(e))
    except BaseException: msg = ''
    d = {'type': type(e).__name__, 'message': msg[:2000]}
    if file: d['file'] = file
    if line: d['line'] = line
    return d

def _exit_text(e):
    # what Python prints for an exit: nothing for exit() / exit(0), the message for exit("…"), the code otherwise
    c = e.code
    if c is None or c == 0 or c is False: return ''
    if isinstance(c, int): return 'SystemExit: %d\n' % c
    try: return str(c) + '\n'
    except BaseException: return 'SystemExit\n'

def _quiet(t):
    return ''.join(l for l in t.splitlines(True) if not l.startswith('Matplotlib is building the font cache'))

def _exec(job, stdin, as_main, test):
    # one run of the learner's files from a clean slate: as __main__ (a run, an output test) or as the module "solution", then the
    # test's code (a code test). done: the test's code ran to its end (an exit before that is no pass)
    restore, files = _restore, dict(job['files'])
    restore()
    shutil.rmtree(_WORK, ignore_errors=True)
    os.makedirs(_WORK, exist_ok=True)
    for n, t in files.items():
        with open(os.path.join(_WORK, n), 'w', encoding='utf-8') as f: f.write(t)
    importlib.invalidate_caches()
    entry, setup = job['entry'], job.get('setup') or ''
    out, err = _Cap(), _Cap()
    error, exited, done = None, None, False
    o0, e0, i0 = _SYS[:3]
    sys.stdout, sys.stderr, sys.stdin = out, err, io.StringIO(stdin)
    sys.argv = [entry]
    sys.path.insert(0, _WORK)
    os.chdir(_WORK)
    for k in _BLOCK: sys.modules[k] = None
    try:
        g = {'__name__': '__main__' if as_main else 'solution', '__builtins__': builtins}
        if setup: exec(compile(setup, 'setup.py', 'exec'), g)
        exec(compile(files[entry], os.path.join(_WORK, entry), 'exec'), g)
        if test is not None: exec(compile(test, 'test.py', 'exec'), g)
        done = True
    except SystemExit as e:
        exited = e
    except BaseException as e:
        error = _err(e, files)
        if error.get('file') is None and test is not None and any(fr.filename == 'test.py' for fr in traceback.extract_tb(e.__traceback__)):
            error['inTest'] = True
    finally:
        sys.stdout, sys.stderr, sys.stdin = o0, e0, i0
    images = _figures() if as_main and test is None else []
    restore()
    r = {'stdout': _quiet(out.getvalue()), 'stderr': _quiet(err.getvalue()), 'error': error, 'images': images,
         'cut': out.cut or err.cut}
    if exited is not None:
        if test is not None and not done:
            # a code test passes only when its own code ran to its end: exit(), quit(), sys.exit() before that is a failure
            d = _err(exited, files)
            c = exited.code
            d['message'] = '' if c is None else str(c)[:2000]
            r['error'] = d
        else:
            r['stderr'] += _exit_text(exited)
    elif error is None and not done:
        r['error'] = {'type': 'RuntimeError', 'message': ''}
    return r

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
    except Exception:
        pass
    finally:
        try: plt.close('all')
        except Exception: pass
    return out

def _enc(s):
    return len(_dumps(s)) - 2

def _fit(s, budget):
    # the longest start of s whose JSON (ascii, as the runner sends it) takes at most budget characters
    if _enc(s) <= budget: return s, False
    lo, hi = 0, len(s)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if _enc(s[:mid]) <= budget - 2: lo = mid
        else: hi = mid - 1
    return s[:lo] + ' …', True

def _reply(r, n):
    # what goes back, within the runner's limit: the error first, then stderr, stdout, the figures
    rep = {'n': n}
    if r.get('error'): rep['error'] = r['error']
    cut = bool(r.get('cut'))
    avail = _BUDGET - len(_dumps(rep)) - 60
    imgs = []
    for t in r.get('images') or []:
        if len(t) + 4 > avail - 4000: cut = True; break
        imgs.append(t); avail -= len(t) + 4
    if imgs: rep['images'] = imgs
    so, se = r.get('stdout') or '', r.get('stderr') or ''
    eo, ee = _enc(so), _enc(se)
    if eo + ee > avail:
        se, c1 = _fit(se, min(ee, max(avail - eo, avail // 3)))
        so, c2 = _fit(so, avail - _enc(se))
        cut = cut or c1 or c2
    rep['stdout'], rep['stderr'] = so, se
    if cut: rep['truncated'] = True
    return rep

def step(job, state):
    # one run, or one test (job['test']); the nonce goes back with the reply, as it came
    n = job.pop('nonce', None)
    t = job.get('test')
    if job.get('mode') != 'test' or not isinstance(t, dict):
        return _reply(_exec(job, job.get('stdin') or '', True, None), n)
    if t.get('output'):
        r = _exec(job, t.get('stdin') or '', True, None)
        r['stdout'], r['stderr'], r['images'] = r['stdout'][:4000], '', []
        return _reply(r, n)
    r = _exec(job, '', False, t.get('code') or '')
    return _reply({'error': r['error'], 'cut': False}, n)

_SELF = dict(globals())
_SELF['_SELF'] = _SELF
`;

/** the Python runner on one Python service; box holds the hidden runner frame */
export function createPythonRunner(
  py: PyService,
  act: ActivityItem,
  box: HTMLElement,
  onStatus?: (p: Obj) => void,
): CodeRunner & { stop(): void } {
  let R: RunnerPort | null = null,
    closed = false,
    queue: Promise<unknown> = Promise.resolve(),
    abort: (() => void) | null = null,
    stops = 0;
  const timeMs = Math.max(500, Math.min(Number(act.timeMs) || 5000, 10000));
  const packages = Array.isArray(act.packages) ? act.packages.filter((p): p is string => typeof p === 'string') : [];
  const start = (): RunnerPort => {
    let me: RunnerPort | null = null;
    const r = py.mountRunner(box, {
      act: {
        id: act.id,
        python: HARNESS,
        packages,
        stepMs: timeMs, // one run or one test: each has its own budget
        requiresNetwork: act.requiresNetwork === true,
      },
      init: { activityId: act.id, strings: {}, locale: 'en', state: null, task: { imports: importsOf(packages) } },
      title: 'python',
      onMessage: () => undefined, // the harness sends nothing of its own
      onFail: () => {
        // the runner failed (start, navigation, …): its frame goes, the next job makes a new one
        queueMicrotask(() => {
          if (R === me) R = null;
          me?.close();
        });
      },
    });
    me = r;
    if (onStatus) r.on('py:status', onStatus);
    return r;
  };
  const nonce = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

  type Step = { readonly o: Obj } | { readonly code: string; readonly message: string };
  /** one step (one run or one test) with its own nonce; a reply without it is not the harness's: the interpreter is restarted */
  async function step(payload: Obj): Promise<Step> {
    if (closed) return { code: 'closed', message: '' };
    const r0 = (R = R ?? start());
    const n = nonce();
    const stopped = new Promise<Obj>(res => {
      abort = () => {
        res({ error: { code: 'stopped' } });
      };
    });
    const r = await Promise.race([r0.step({ ...payload, nonce: n }), stopped]);
    abort = null;
    if (!isObj(r.outputs)) {
      const e = isObj(r.error) ? r.error : {};
      const code = typeof e.code === 'string' ? e.code : 'python';
      // the worker was stopped (a run past its time) or Python broke (os._exit, a crash): the next step starts Python again
      if ((code === 'runaway' || code === 'python') && R === r0) r0.restart();
      return { code, message: str(e.message) };
    }
    if (r.outputs.n !== n) {
      if (R === r0) r0.restart();
      return { code: 'forged', message: '' };
    }
    return { o: r.outputs };
  }
  const err = (x: unknown): CodeError | undefined =>
    isObj(x)
      ? {
          type: str(x.type, 'Error'),
          message: str(x.message),
          ...(typeof x.file === 'string' ? { file: x.file } : {}),
          ...(typeof x.line === 'number' ? { line: x.line } : {}),
          ...(x.inTest === true ? { inTest: true } : {}),
        }
      : undefined;
  const failCode = (code: string): string =>
    ['offline', 'fetch', 'unavailable', 'timeout', 'closed', 'stopped'].includes(code) ? code : 'build';
  /** what a step that did not answer means for the learner: an error of theirs, or a failure of the runner (fail) */
  const stepError = (s: { code: string; message: string }): CodeError | null =>
    s.code === 'runaway'
      ? { type: 'Timeout', message: '' }
      : s.code === 'forged'
        ? { type: 'Tampered', message: '' }
        : s.code === 'python'
          ? { type: 'PythonError', message: s.message.slice(0, 2000) }
          : s.code === 'too-big'
            ? { type: 'OutputError', message: '' }
            : null;

  async function once(job: CodeJob): Promise<Result> {
    if (closed) return { stdout: '', stderr: '', fail: 'closed' };
    const gen = stops;
    const base = { mode: job.mode, files: job.files, entry: job.entry, setup: job.setup };
    if (job.mode === 'run') {
      const s = await step({ ...base, stdin: job.stdin });
      if (!('o' in s)) {
        if (s.code === 'runaway') return { stdout: '', stderr: '', timeout: true };
        const e = stepError(s);
        return e ? { stdout: '', stderr: '', error: e } : { stdout: '', stderr: '', fail: failCode(s.code) };
      }
      const o = s.o;
      const e = err(o.error);
      const images = Array.isArray(o.images)
        ? o.images.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9+/=]+$/.test(x))
        : [];
      return {
        stdout: str(o.stdout),
        stderr: str(o.stderr),
        ...(e ? { error: e } : {}),
        ...(images.length ? { images } : {}),
        ...(o.truncated === true ? { truncated: true } : {}),
      };
    }
    // test: one step per test, each with its own budget; after a timeout the rest are not run (each would wait as long)
    const tests: CodeTestResult[] = [];
    let after: CodeError | null = null;
    for (const t of job.tests) {
      if (stops !== gen) return { stdout: '', stderr: '', fail: 'stopped' };
      if (after) {
        tests.push({ ok: false, error: after });
        continue;
      }
      const isOut = t.output != null;
      const s = await step({ ...base, test: isOut ? { output: true, stdin: t.stdin ?? '' } : { code: t.code ?? '' } });
      if (!('o' in s)) {
        const e = stepError(s);
        if (!e) return { stdout: '', stderr: '', fail: failCode(s.code) };
        tests.push({ ok: false, error: e });
        if (s.code === 'runaway') after = { type: 'NotRun', message: '' };
        continue;
      }
      const e = err(s.o.error);
      if (e) {
        tests.push({ ok: false, error: e });
        continue;
      }
      if (isOut) {
        const got = str(s.o.stdout);
        const ok = outputMatches(got, t.output ?? '', t.match);
        tests.push(ok ? { ok } : { ok, got: got.slice(0, 2000) });
      } else tests.push({ ok: true });
    }
    return { stdout: '', stderr: '', tests };
  }
  return {
    run(job) {
      const p = queue.then(() => once(job));
      queue = p.catch(() => undefined);
      return p;
    },
    /** Stop: the job in progress ends now (its run() resolves with fail 'stopped'), Python starts again for the next one */
    stop() {
      stops++;
      const a = abort;
      if (!a) return;
      a();
      R?.restart();
    },
    close() {
      closed = true;
      abort?.();
      const r = R;
      R = null;
      r?.close();
    },
  };
}
