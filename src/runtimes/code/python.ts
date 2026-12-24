/* code@1: the Python runner (an adapter of the port in types.ts, docs/INTERACTIVE_CODE.md §6). It reuses py-module@1's Python
   service (src/runtimes/py-module/runner.ts): the same pinned Pyodide download, the same sandboxed frame with no network, the same
   budget that stops a run that never ends. What runs there is our harness (HARNESS below) as the "activity".
   · At start (under the runner's start budget, not the learner's time) the harness imports the item's packages, so the first
     `import pandas` of a run costs nothing; a restart after a timeout pays that again at start, never inside a run.
   · Each step() is ONE run or ONE test, so every run and every test has its own budget of timeMs. A run gets no tests (the hidden
     tests never reach a plain Run); an output test gets only its stdin (the expected text stays here, and the whole output, up to
     OUT_MAX characters, comes back to be compared here).
   · Each run starts from a clean slate: one work folder, emptied; the item's modules forgotten; builtins, sys.modules, sys.path,
     the environment, warnings, the import hooks and the modules the harness itself relies on (their attributes, the code of their
     functions, their classes) put back as they were at start; the random generators seeded afresh. The interpreter itself is
     shared between runs (a restart costs seconds).
   · What grades a code test does not depend on what the learner's code can rebind: the harness holds its own exec, compile and
     builtins (a private copy, put back after the learner's code), compiles the test before the learner's code runs, puts builtins
     and the harness's modules back before the test runs, and counts the test as run only when the test's own last line set a
     marker whose name and value are new for each test. An exit (exit(), sys.exit()) during a code test is a failure.
   · Harness state lives in closures and immutable snapshots (tuples), not in module globals; after each step the harness's
     globals and py-module's step table are put back, so a step the learner's code put there is not called by the next job.
   · Each reply carries the step's nonce, a random value made here for that step. A reply without it (a message the learner's code
     posted itself) is not taken: the interpreter is restarted and the run or test fails. While the learner's code runs, the
     modules js, pyodide_js, _noema_bridge, pyodide, _pyodide and _pyodide_core (and their submodules) are refused by an import
     finder placed first, set to None in sys.modules and taken out of Pyodide's own registry of JavaScript modules (so
     `del sys.modules['js']; import js` fails too), and the JavaScript objects that modules hold (py-module's __main__._noema_bridge,
     Pyodide's own) are taken out of them; all are put back after.
   · What remains possible, for a determined learner (the tests travel in the pack anyway, ADR 052, so this guards against
     accidents and casual forging, not against a determined learner): code that walks the stack or the garbage collector can read
     the harness's frames and closures (the nonce, the marker of the running test, the JavaScript objects it keeps aside, the js
     module among them, which can post a reply of its own: the nonce check still refuses one without the nonce, not one with it)
     and rewrite closure cells (cell_contents), and a trace function can jump over a test's lines; a test runs in the learner's module namespace, so a name the learner's module defines
     shadows a builtin the test uses, and a value whose __eq__ always answers True passes `==`.
   · The reply fits the runner's limit (60,000 characters of JSON): output past it is cut (and marked "…", truncated: true).
   · The debugger (src/runtimes/code/debug, trace() below): a "trace" step runs the entry as Run does, with a trace function on the
     item's own files, and records every step (line, frames, variables, objects); the trace comes back in pages of base64 (each
     inside the 60,000 characters), the first with the trace step and the rest with "trace-page" steps. Run and the tests never
     set the trace function: their steps are as before. The trace function follows only the item's own files (library frames are
     not followed) and records per event (call, line, return, exception) the line, the stack of the item's frames with their
     variables, and the objects reachable from them. Frames and objects are interned (an equal snapshot is stored once, a step holds
     their indices, a heap equal to the step before is left out), so the text stays small. A step shows at most FRAMES frames (the
     global one and the innermost calls; k: how many between them are left out). A trace stops at MAXS steps, at 60 % of the time
     budget, or at TBYTES characters; its text goes back in pages of PAGE characters (base64), the first with the trace step, the
     rest with trace-page steps that name its token. */
import type { PyService, RunnerPort } from '../py-module/runner.ts';
import type { ActivityItem } from '../types.ts';
import { OUT_MAX, outputMatches } from './grade.ts';
import { type CodeError, type CodeJob, type CodeRunner, type CodeRunResult, type CodeTestResult, clampTime } from './types.ts';

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
/** the text of base64 that holds UTF-8 (an output test's output, when that is shorter than JSON's \u escapes) */
const fromB64 = (b: string): string => {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0)));
  } catch {
    return ''; // not base64: nothing printed that could match
  }
};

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
__builtins__ = dict(__import__('builtins').__dict__)   # the harness's own builtins: rebinding builtins.exec does not reach it
import sys, io, os, json, traceback, builtins, importlib, base64, shutil, random, time, warnings, types
import noema
os.environ['MPLBACKEND'] = 'Agg'   # matplotlib draws into pictures: the runner has no page
warnings.filterwarnings('ignore', message='.*non-interactive.*cannot be shown')   # plt.show(): the figures are shown under the output
sys.dont_write_bytecode = True     # no stale .pyc of a file the learner changed within the same second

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

def _known():
    # the import names of the packages Pyodide offers (its lock file): a module the learner may not import here, not a misspelling
    try:
        import pyodide_js
        return frozenset(str(k) for k in pyodide_js._api._import_name_to_package_name.keys())
    except BaseException:
        return frozenset()

def _jsproxies():
    # Pyodide's registry of JavaScript modules (import js finds js there even when sys.modules forgot it)
    try:
        from _pyodide._importhook import jsfinder
        d = jsfinder.jsproxies
        return d if type(d) is dict else None
    except BaseException:
        return None

def _make(H, PB, KNOWN, JSP):
    # the harness, built once, before any learner code: everything it needs after the learner's code ran is bound here (closure
    # cells and tuples), not looked up in builtins or in module globals the learner's code can reach
    LIM = 20000          # characters of stdout / stderr kept while the program runs
    OUT = ${String(OUT_MAX)}          # characters of output an output test compares (OUT_MAX, grade.ts)
    BUDGET = 56000       # characters of the reply as JSON (the runner refuses more than 60000)
    WORK = '/tmp/noema_code/work'
    # the ways out to the worker (JavaScript), not for the learner's code: these modules (and their submodules) while it runs
    BLOCK = ('js', 'pyodide_js', '_noema_bridge', 'pyodide', '_pyodide', '_pyodide_core')
    exec_, compile_, isinstance_, type_, str_, getattr_, setattr_, delattr_, len_ = exec, compile, isinstance, type, str, getattr, setattr, delattr, len
    tuple_, dict_, list_, repr_, any_ = tuple, dict, list, repr, any
    dclear, dupdate, dget, dkeys, lappend = dict.clear, dict.update, dict.get, dict.keys, list.append
    sEq = str.__eq__
    SysExit, BaseExc, ModNotFound, SyntaxErr, Exc = SystemExit, BaseException, ModuleNotFoundError, SyntaxError, Exception
    ModuleType, FunctionType = types.ModuleType, types.FunctionType
    getvalue, StringIO = io.StringIO.getvalue, io.StringIO
    settrace, setprofile, urandom = sys.settrace, sys.setprofile, os.urandom
    dumps = json.dumps
    BMOD = builtins
    os.makedirs(WORK, exist_ok=True)

    # the clean slate every run starts from (and every run ends with): immutable snapshots
    MODS = tuple_(sys.modules.items())
    KEEP = tuple_(m for m in ('builtins', 'sys', 'json', 'json.encoder', 'json.decoder', 'math', 'random', 're', 'io', 'os',
                              'posixpath', 'traceback', 'importlib', 'shutil', 'time', 'warnings', 'base64', 'types', 'noema',
                              '__main__') if m in sys.modules)
    DICTS = tuple_((sys.modules[m], tuple_(sys.modules[m].__dict__.items()), frozenset(sys.modules[m].__dict__)) for m in KEEP)
    FNS, CLS = [], []
    def seal_of(v, depth):
        # the code of a function, the attributes of a class (and of its methods): what the learner's code could swap in place
        if isinstance_(v, FunctionType):
            lappend(FNS, (v, v.__code__, v.__defaults__, v.__kwdefaults__))
        elif isinstance_(v, type) and not (v.__flags__ & 256) and depth < 2:   # a class of Python code (not immutable)
            items = tuple_((k, x) for k, x in v.__dict__.items() if k not in ('__dict__', '__weakref__'))
            lappend(CLS, (v, items))
            for k, x in items: seal_of(x, depth + 1)
    for mod, items, _ in DICTS:
        for k, v in items: seal_of(v, 0)
    FNS, CLS = tuple_(FNS), tuple_(CLS)
    PB0 = tuple_(PB.items())
    ENV = tuple_(os.environ.items())
    WARN = tuple_(warnings.filters)
    REC = sys.getrecursionlimit()
    PATH, META, HOOKS = tuple_(sys.path), tuple_(sys.meta_path), tuple_(sys.path_hooks)
    CWD = os.getcwd()
    SYS = (sys.stdout, sys.stderr, sys.stdin, sys.excepthook, sys.displayhook, tuple_(sys.argv))
    JSP0 = tuple_((k, JSP[k]) for k in BLOCK if JSP is not None and k in JSP)
    # and the JavaScript objects modules hold (py-module's __main__._noema_bridge, Pyodide's own): taken out while it runs
    HIDE = []
    for k, m in MODS:
        for a, v in tuple_(getattr_(m, '__dict__', None).items()) if isinstance_(m, ModuleType) else ():
            if type_(type_(v)).__name__ == '_JsProxyMetaClass': lappend(HIDE, (m.__dict__, a, v))
    HIDE = tuple_(HIDE)
    MAIN = sys.modules.get('__main__')
    ACT = getattr_(MAIN, '_ACT', None)
    H0 = None   # the harness's globals, taken at the first step (they are complete then)

    class Refuse:
        # the first import finder while the learner's code runs: the modules that lead to the worker are not found
        @staticmethod
        def find_spec(name, path=None, target=None):
            if name.split('.')[0] in BLOCK: raise ModNotFound("No module named '%s'" % name, name=name)
            return None
    REFUSE = Refuse()

    def block():
        if JSP is not None:
            for k in BLOCK: JSP.pop(k, None)
        mods = sys.modules
        for k in BLOCK: mods[k] = None
        for k in [k for k in mods if k.split('.')[0] in BLOCK]: mods[k] = None
        for d, a, _ in HIDE: d.pop(a, None)
        mp = sys.meta_path
        if not (len_(mp) and mp[0] is REFUSE): mp.insert(0, REFUSE)

    def seal():
        # what the learner's code changed in builtins and in the modules the harness relies on goes back; first, with no lookup
        # the learner's code could have changed
        if PB is not None: dclear(PB); dupdate(PB, PB0)
        settrace(None); setprofile(None)
        for mod, items, keys in DICTS:
            d = mod.__dict__
            # what the learner's code added goes (a submodule imported on first use stays: its package must still name it)
            for a in [a for a in dkeys(d) if a not in keys and not isinstance_(dget(d, a), ModuleType)]: del d[a]
            dupdate(d, items)
        for f, c, df, kw in FNS:
            try:
                if f.__code__ is not c: f.__code__ = c
                if f.__defaults__ is not df: f.__defaults__ = df
                if f.__kwdefaults__ is not kw: f.__kwdefaults__ = kw
            except Exc: pass
        for c, items in CLS:
            try:
                keep = set(k for k, _ in items)
                for k in [k for k in c.__dict__ if k not in keep]: delattr_(c, k)
                for k, v in items:
                    if c.__dict__.get(k, None) is not v: setattr_(c, k, v)
            except Exc: pass
        if H0 is not None: dclear(H); dupdate(H, H0)
        if isinstance_(ACT, dict): ACT['g'] = H   # py-module calls this harness's step(), not one the learner's code put there

    def restore():
        seal()
        sys.stdout, sys.stderr, sys.stdin, sys.excepthook, sys.displayhook = SYS[:5]
        sys.argv = list_(SYS[5])
        sys.setrecursionlimit(REC)
        sys.dont_write_bytecode = True
        sys.path[:] = PATH; sys.meta_path[:] = META; sys.path_hooks[:] = HOOKS
        sys.path_importer_cache.clear()
        if JSP is not None: dupdate(JSP, JSP0)
        for d, a, v in HIDE: d[a] = v
        mods, snap = sys.modules, dict_(MODS)
        for k in list_(mods):
            if k in snap:
                if mods[k] is not snap[k]: mods[k] = snap[k]
                continue
            m = mods[k]
            f = str_(getattr_(m, '__file__', None) or '')
            # the learner's own modules (and modules made by hand) go; a package's submodule imported on first use stays
            if m is None or not isinstance_(m, ModuleType) or f.startswith(WORK) or getattr_(m, '__spec__', None) is None:
                del mods[k]
        for k, v in MODS:
            if k not in mods: mods[k] = v
        os.environ.clear(); os.environ.update(dict_(ENV))
        warnings.filters[:] = list_(WARN)
        try: warnings._filters_mutated()
        except Exc: pass
        try: os.chdir(CWD)
        except Exc: pass
        random.seed()
        np = mods.get('numpy')
        if np is not None:
            try: np.random.seed()
            except Exc: pass
        mpl = mods.get('matplotlib')
        if mpl is not None and 'matplotlib.pyplot' in mods:
            try: mods['matplotlib.pyplot'].close('all'); mpl.rcdefaults()
            except Exc: pass

    class Cap(StringIO):
        cut = False
        def write(self, s):
            n = self.tell()
            if n < LIM: super().write(s[: LIM - n])
            if n + len(s) > LIM: self.cut = True
            return len(s)

    def where(tb, files):
        file, line = None, None
        for fr in traceback.extract_tb(tb):
            b = os.path.basename(fr.filename)
            if b in files: file, line = b, fr.lineno
        return file, line

    def own(name, files):
        # one of the item's own modules (a file or a folder of files)
        return any_(f == name + '.py' or f.startswith(name + '/') for f in files)

    def err(e, files):
        file, line = where(e.__traceback__, files)
        if isinstance_(e, SyntaxErr) and e.filename and os.path.basename(str(e.filename)) in files:
            file, line = os.path.basename(e.filename), e.lineno
        try: msg = str(e) if not isinstance_(e, SyntaxErr) else (e.msg or str(e))
        except BaseExc: msg = ''
        d = {'type': type(e).__name__, 'message': msg[:2000]}
        if isinstance_(e, ModNotFound):
            name = e.name if isinstance_(e.name, str) else ''
            if name:
                # Python's words (Pyodide's advice about micropip is no use here); known: a package Pyodide offers, not a misspelling
                top = name.split('.')[0]
                d['message'] = "No module named '%s'" % name
                d['known'] = top in KNOWN and not own(top, files)
        if file: d['file'] = file
        if line: d['line'] = line
        return d

    def exit_text(e):
        # what Python prints for an exit: nothing for exit() / exit(0), the message for exit("…"), the code otherwise
        c = e.code
        if c is None or c == 0 or c is False: return ''
        if isinstance(c, int): return 'SystemExit: %d\n' % c
        try: return str(c) + '\n'
        except BaseException: return 'SystemExit\n'

    def quiet(t):
        return ''.join(l for l in t.splitlines(True) if not l.startswith('Matplotlib is building the font cache'))

    def figures():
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

    def run(job, stdin, as_main, test, figs, tr=None):
        # one run of the learner's files from a clean slate: as __main__ (a run, an output test) or as the module "solution", then
        # the test's code (a code test), which counts as run only when its own last line set this step's marker
        files = dict_(job['files'])
        restore()
        shutil.rmtree(WORK, ignore_errors=True)
        os.makedirs(WORK, exist_ok=True)
        for n, t in files.items():
            with open(os.path.join(WORK, n), 'w', encoding='utf-8') as f: f.write(t)
        importlib.invalidate_caches()
        entry, setup = job['entry'], job.get('setup') or ''
        mark = ('__noema_done_%s__' % urandom(8).hex(), urandom(8).hex()) if test is not None else None
        out, errs, stdin_ = Cap(), Cap(), StringIO(stdin)
        caught, exited, done = None, None, False
        sys.stdout, sys.stderr, sys.stdin = out, errs, stdin_
        sys.argv = [entry]
        sys.path.insert(0, WORK)
        os.chdir(WORK)
        block()
        try:
            tc = compile_(test + '\n%s = %s\n' % (mark[0], repr_(mark[1])), 'test.py', 'exec') if mark else None
            g = {'__name__': '__main__' if as_main else 'solution', '__builtins__': BMOD}
            if setup: exec_(compile_(setup, 'setup.py', 'exec'), g)
            if tr is not None: tr[1](out); settrace(tr[0])   # the debugger (trace_step): the entry's frames on
            exec_(compile_(files[entry], os.path.join(WORK, entry), 'exec'), g)
            if tc is None: done = True
            else:
                # the test runs with the builtins and the modules of the start, whatever the learner's code rebound
                seal()
                setattr_(sys, 'stdout', out); setattr_(sys, 'stderr', errs); setattr_(sys, 'stdin', stdin_)
                block()
                g['__builtins__'] = BMOD
                exec_(tc, g)
                v = dget(g, mark[0])
                done = type_(v) is str_ and sEq(v, mark[1]) is True
        except SysExit as e:
            exited = e
        except BaseExc as e:
            caught = e
        finally:
            seal()
            sys.stdout, sys.stderr, sys.stdin = SYS[:3]
        error = None
        if caught is not None:
            error = err(caught, files)
            if error.get('file') is None and test is not None and any(fr.filename == 'test.py' for fr in traceback.extract_tb(caught.__traceback__)):
                error['inTest'] = True
        images = figures() if figs else []
        restore()
        r = {'stdout': quiet(getvalue(out)), 'stderr': quiet(getvalue(errs)), 'error': error, 'images': images,
             'cut': bool(out.cut or errs.cut)}
        if exited is not None:
            if test is not None:
                # a code test passes only when its own code ran to its end: exit(), quit(), sys.exit() is a failure
                d = err(exited, files)
                c = exited.code
                d['message'] = '' if c is None else str(c)[:2000]
                r['error'] = d
            else:
                r['stderr'] += exit_text(exited)
        elif error is None and not done:
            r['error'] = {'type': 'RuntimeError', 'message': ''}
        return r

    def enc(s):
        return len(dumps(s)) - 2

    def fit(s, budget):
        # the longest start of s whose JSON (ascii, as the runner sends it) takes at most budget characters
        if enc(s) <= budget: return s, False
        lo, hi = 0, len(s)
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if enc(s[:mid]) <= budget - 2: lo = mid
            else: hi = mid - 1
        return s[:lo] + ' …', True

    def reply(r, n, whole=False):
        # what goes back, within the runner's limit: the error first, then stderr, stdout, the figures. whole (an output test): the
        # output alone, all of it up to OUT characters, as base64 of its UTF-8 when that is shorter than its JSON
        rep = {'n': n}
        if r.get('error'): rep['error'] = r['error']
        cut = bool(r.get('cut'))
        avail = BUDGET - len(dumps(rep)) - 60
        so, se = r.get('stdout') or '', r.get('stderr') or ''
        if whole:
            if len(so) > OUT: so, cut = so[:OUT], True
            if enc(so) > avail:
                b = base64.b64encode(so.encode('utf-8', 'surrogatepass')).decode('ascii')
                if len(b) <= avail: rep['stdout64'], so = b, ''
                else: so, cut = fit(so, avail)[0], True
            rep['stdout'], rep['stderr'] = so, ''
            if cut: rep['truncated'] = True
            return rep
        imgs = []
        for t in r.get('images') or []:
            if len(t) + 4 > avail - 4000: cut = True; break
            imgs.append(t); avail -= len(t) + 4
        if imgs: rep['images'] = imgs
        eo, ee = enc(so), enc(se)
        if eo + ee > avail:
            se, c1 = fit(se, min(ee, max(avail - eo, avail // 3)))
            so, c2 = fit(so, avail - enc(se))
            cut = cut or c1 or c2
        rep['stdout'], rep['stderr'] = so, se
        if cut: rep['truncated'] = True
        return rep

    # ---- the debugger: trace_step, page_step (see the note at the top of python.ts) ----
    MAXS, TBYTES, PAGE = 1000, 1500000, 40000
    OBJS, ITEMS, DEPTH, TEXT, FRAMES = 120, 40, 12, 80, 40
    mono, ascii_ = time.monotonic, base64.b64encode
    TR = {'tok': '', 'pages': ()}

    class TraceStop(BaseException):
        pass

    def tracer(files, budget):
        WD = WORK + '/'
        seps = (',', ':')
        st = {'steps': [], 'F': [], 'O': [], 'size': 0, 'stop': None, 'h': None, 'out': None, 't0': mono()}
        Fi, Oi, refs, fids, keep, pend = {}, {}, {}, {}, [], set()
        names = sorted(files)
        PRIM = (int, float, complex)

        def short(s, n):
            return s if len(s) <= n else s[:n - 1] + '…'

        def text(v, n=TEXT):
            # repr, short; the repr of a class of the learner's own (its __repr__ could loop or fail) is not called
            t = type(v)
            if not (t.__flags__ & 256) and t.__repr__ is not object.__repr__: return '<%s object>' % t.__name__
            try: return short(repr(v[:n] if t is str else v), n)
            except BaseException: return '?'

        def first(it, k):
            # the first k items of an iterable (a set, a dict's items) without copying all of it
            out = []
            for x in it:
                if len(out) >= k: break
                out.append(x)
            return out

        def val(v, q):
            t = type(v)
            if v is None or t is bool: return [t.__name__, repr(v)]
            if t in PRIM: return [t.__name__, text(v, 40)]
            if t is str: return ['str', text(v)]
            if t in (list, tuple, dict, set, frozenset) or t is FunctionType or (isinstance(v, type) and not (v.__flags__ & 256)) \
                    or (not isinstance(v, (ModuleType, type)) and hasattr(v, '__dict__') and not callable(v)):
                r = refs.get(id(v))
                if r is None:
                    r = refs[id(v)] = len(refs) + 1
                    keep.append(v)   # alive until the trace ends: its id is not reused by another object
                q.append(v)
                return r
            if t is ModuleType: return ['module', getattr(v, '__name__', '?')]
            return [t.__name__, text(v, 60)]

        def attrs(d, q):
            # an instance's or a class's own attributes (not the dunder ones), at most ITEMS
            return [[['str', repr(k)], val(x, q)] for k, x in first(((k, x) for k, x in d.items()
                    if type(k) is str and not (k.startswith('__') and k.endswith('__'))), ITEMS)]

        def obj(v, q):
            t = type(v)
            o = {'r': refs[id(v)], 't': t.__name__}
            if t in (list, tuple, set, frozenset):
                o['k'] = t.__name__
                o['i'] = [val(x, q) for x in (v[:ITEMS] if t in (list, tuple) else first(v, ITEMS))]
                if len(v) > ITEMS: o['m'] = len(v) - ITEMS
            elif t is dict:
                o['k'] = 'dict'
                o['d'] = [[val(k, q), val(x, q)] for k, x in first(v.items(), ITEMS)]
                if len(v) > ITEMS: o['m'] = len(v) - ITEMS
            elif t is FunctionType:
                c = v.__code__
                o['k'] = 'function'
                o['s'] = '%s(%s)' % (v.__name__, ', '.join(c.co_varnames[:c.co_argcount + c.co_kwonlyargcount]))
            elif isinstance(v, type):
                o['k'] = 'class'
                o['s'] = v.__name__
                o['d'] = attrs(v.__dict__, q)
            else:
                o['k'] = 'instance'
                try: d = vars(v)
                except BaseException: d = {}
                o['d'] = attrs(d if type(d) is dict else {}, q)
            return o

        def intern(table, index, o):
            s = dumps(o, separators=seps)
            i = index.get(s)
            if i is None:
                i = index[s] = len(table)
                table.append(s)
                st['size'] += len(s) + 1
            return i

        def own(f):
            return f.f_code.co_filename.startswith(WD)

        def record(frame, event, arg):
            n = len(st['steps'])
            if n >= MAXS: st['stop'] = 'steps'; raise TraceStop()
            if mono() - st['t0'] > budget: st['stop'] = 'time'; raise TraceStop()
            if st['size'] > TBYTES: st['stop'] = 'size'; raise TraceStop()
            stack, f = [], frame
            while f is not None:
                if own(f): stack.append(f)
                f = f.f_back
            stack.reverse()
            hid = len(stack) - FRAMES
            if hid > 0: stack = stack[:1] + stack[hid + 1:]   # deep recursion: the global frame and the FRAMES - 1 innermost calls
            q, fr = [], []
            for f in stack:
                fid = fids.get(id(f))
                if fid is None:
                    fid = fids[id(f)] = len(fids) + 1
                    keep.append(f)
                g = f.f_code.co_name == '<module>'
                try: loc = f.f_globals if g else f.f_locals
                except BaseException: loc = {}
                vs = [[k, val(x, q)] for k, x in list(loc.items())
                      if isinstance(k, str) and not (k.startswith('__') and k.endswith('__')) and type(x) is not ModuleType
                      and not (g and k.startswith('_noema'))]
                d = {'i': fid, 'n': f.f_code.co_name, 'l': f.f_lineno, 'v': vs}
                if f is frame and event == 'return': d['r'] = val(arg, q)
                fr.append(intern(st['F'], Fi, d))
            # the objects reachable from the frames, breadth first, at most OBJS of them and DEPTH links deep
            hs, seen, lvl = [], set(), 0
            while q and len(hs) < OBJS and lvl <= DEPTH:
                nq = []
                for v in q:
                    if id(v) in seen or len(hs) >= OBJS: continue
                    seen.add(id(v))
                    hs.append(intern(st['O'], Oi, obj(v, nq)))
                q, lvl = nq, lvl + 1
            hs.sort()
            rel = os.path.relpath(frame.f_code.co_filename, WORK)
            s = {'e': event, 'l': frame.f_lineno, 'f': names.index(rel) if rel in names else 0, 's': fr,
                 'o': st['out'].tell() if st['out'] is not None else 0}
            if hs != st['h']: s['h'] = hs; st['h'] = hs
            if hid > 0: s['k'] = hid
            if event == 'exception':
                try: s['x'] = short('%s: %s' % (arg[0].__name__, arg[1]), 300)
                except BaseException: s['x'] = '?'
            st['size'] += 60 + 4 * len(fr) + (4 * len(hs) if 'h' in s else 0)
            st['steps'].append(s)

        def local(frame, event, arg):
            if st['stop']: return None
            if event == 'exception': pend.add(id(frame))
            elif event == 'line': pend.discard(id(frame))
            elif event == 'return' and id(frame) in pend:
                pend.discard(id(frame))   # the frame is left by an exception that goes on: no step of its own
                return local
            if event == 'return' and frame.f_code.co_name == '<module>':
                event = 'line'   # a module's end: the last state, with no return value of its own
            record(frame, event, arg)
            return local

        def glob(frame, event, arg):
            if st['stop'] or not own(frame): return None
            if frame.f_code.co_name != '<module>': record(frame, event, arg)   # a module's start is its first line, not a call
            return local

        def bind(out):
            st['out'] = out
            st['t0'] = mono()

        return glob, bind, st, names

    def trace_step(job, n):
        # one traced run (job: files, entry, setup, stdin, timeMs): the first page of the trace and how many pages it has
        files = dict_(job['files'])
        t0 = mono()
        budget = max(0.2, min(float(job.get('timeMs') or 5000), 10000.0) / 1000.0 * 0.6)
        g, bind, st, names = tracer(files, budget)
        r = run(job, job.get('stdin') or '', True, None, False, (g, bind))
        error = r.get('error')
        if st['stop'] and error and error.get('type') == 'TraceStop': error = None
        so = r.get('stdout') or ''
        steps = st['steps']
        if error and steps:
            last = dict_(steps[-1])
            last.pop('h', None); last.pop('x', None)
            last['e'] = 'error'
            last['o'] = len(so)
            if error.get('file') in names and error.get('line'):
                last['f'] = names.index(error['file']); last['l'] = error['line']
            steps.append(last)
        head = {'v': 1, 'files': names, 'entry': job['entry'], 'stdout': so[:20000], 'max': MAXS,
                'ms': int((mono() - t0) * 1000)}
        if error: head['error'] = error
        if st['stop']: head['stop'] = st['stop']
        h = dumps(head)
        body = (h[:-1] + ',"steps":[' + ','.join(dumps(s, separators=(',', ':')) for s in steps) + '],"F":[' + ','.join(st['F']) +
                '],"O":[' + ','.join(st['O']) + ']}')
        pages = tuple_(ascii_(body[i:i + PAGE].encode('ascii')).decode('ascii') for i in range(0, max(1, len(body)), PAGE))
        TR['tok'], TR['pages'] = urandom(8).hex(), pages
        return {'n': n, 'tok': TR['tok'], 'k': len(pages), 'p': pages[0]}

    def page_step(job, n):
        # another page of the last trace (job: tok, i)
        i = job.get('i')
        if job.get('tok') != TR['tok'] or type(i) is not int or not 0 <= i < len(TR['pages']):
            return {'n': n, 'error': {'type': 'TraceGone', 'message': ''}}
        return {'n': n, 'p': TR['pages'][i]}

    def step(job, state):
        # one run, or one test (job['test']); the nonce goes back with the reply, as it came
        nonlocal H0
        if H0 is None: H0 = tuple_(H.items())
        n = job.pop('nonce', None)
        if job.get('mode') == 'trace': return trace_step(job, n)
        if job.get('mode') == 'trace-page': return page_step(job, n)
        t = job.get('test')
        if job.get('mode') != 'test' or not isinstance(t, dict):
            return reply(run(job, job.get('stdin') or '', True, None, True), n)
        if t.get('output'):
            # an output test: no figures drawn (nobody sees them), the whole output compared on the page
            return reply(run(job, t.get('stdin') or '', True, None, False), n, True)
        r = run(job, '', False, t.get('code') or '', False)
        return reply({'error': r['error'], 'cut': False}, n)

    return step

step = _make(globals(), __builtins__ if type(__builtins__) is dict else None, _known(), _jsproxies())
del _make, _preload, _known, _jsproxies
`;

/** matches an output test's regular expression off the page (the sandbox's matchRegex) */
export interface RegexMatcher {
  match(pattern: string, text: string, timeMs: number): Promise<boolean | 'timeout' | 'unavailable'>;
  close(): void;
}

/** what the debugger (src/runtimes/code/debug) asks the Python runner to follow step by step: the files as the learner has them
    now, the entry, the setup code and the input */
export interface PyTraceJob {
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  readonly setup?: string;
  readonly stdin?: string;
}
/** what a traced run answers: the trace as the harness wrote it (raw JSON, decoded and checked by debug/trace.ts decodeTrace), or
    why there is none: timeout (the run passed timeMs), error (the runner's own words for a failed step), fail (a code: offline…) */
export interface PyTraceReply {
  readonly raw?: unknown;
  readonly timeout?: boolean;
  readonly error?: CodeError;
  readonly fail?: string;
}
/** the most pages (of 40,000 characters) one trace may come back in: the harness stops a trace at 1,500,000 characters */
const TRACE_PAGES = 60;

/** the Python runner on one Python service; box holds the hidden runner frame */
export function createPythonRunner(
  py: PyService,
  act: ActivityItem,
  box: HTMLElement,
  onStatus?: (p: Obj) => void,
  /** output tests with match "regex": matched off the page, in the sandbox's Worker, under the test's time (sandbox.ts
   * matchRegex; one regex flavour, JavaScript's, in every language). Without it the page matches (a slow pattern could stall it). */
  regex?: RegexMatcher,
): CodeRunner & { stop(): void; trace(job: PyTraceJob): Promise<PyTraceReply> } {
  let R: RunnerPort | null = null,
    closed = false,
    queue: Promise<unknown> = Promise.resolve(),
    abort: (() => void) | null = null,
    stops = 0;
  const timeMs = clampTime(act.timeMs);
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
          ...(typeof x.known === 'boolean' ? { known: x.known } : {}),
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

  async function once(job: CodeJob): Promise<CodeRunResult> {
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
        // the whole output (up to OUT_MAX characters); base64 of its UTF-8 when that was shorter than its JSON
        const got = typeof s.o.stdout64 === 'string' && s.o.stdout64 ? fromB64(s.o.stdout64) : str(s.o.stdout);
        if (t.match === 'regex' && regex) {
          const m = await regex.match(t.output ?? '', got, timeMs);
          if (m === 'timeout') tests.push({ ok: false, error: { type: 'Timeout', message: '' } });
          else tests.push(m === true ? { ok: true } : { ok: false, got: got.slice(0, 2000) });
          continue;
        }
        const ok = outputMatches(got, t.output ?? '', t.match);
        tests.push(ok ? { ok } : { ok, got: got.slice(0, 2000) });
      } else tests.push({ ok: true });
    }
    return { stdout: '', stderr: '', tests };
  }
  /** one traced run (the debugger): a trace step, then the trace's other pages; their base64 joined is the trace's JSON */
  async function traceOnce(job: PyTraceJob): Promise<PyTraceReply> {
    if (closed) return { fail: 'closed' };
    const gen = stops;
    const s = await step({ mode: 'trace', files: job.files, entry: job.entry, setup: job.setup ?? '', stdin: job.stdin ?? '', timeMs });
    if (!('o' in s)) {
      if (s.code === 'runaway') return { timeout: true };
      const e = stepError(s);
      return e ? { error: e } : { fail: failCode(s.code) };
    }
    const k = typeof s.o.k === 'number' && Number.isInteger(s.o.k) ? s.o.k : 0;
    const tok = str(s.o.tok);
    if (k < 1 || k > TRACE_PAGES || typeof s.o.p !== 'string') return { fail: 'build' };
    const pages = [s.o.p];
    for (let i = 1; i < k; i++) {
      if (stops !== gen) return { fail: 'stopped' };
      const sp = await step({ mode: 'trace-page', tok, i });
      if (!('o' in sp) || typeof sp.o.p !== 'string') return { fail: 'o' in sp ? 'build' : failCode(sp.code) };
      pages.push(sp.o.p);
    }
    try {
      return { raw: JSON.parse(pages.map(p => atob(p)).join('')) as unknown };
    } catch {
      return { fail: 'build' };
    }
  }
  return {
    /** the debugger: one run of the entry followed step by step (queued after the jobs before it, like run) */
    trace(job) {
      const p = queue.then(() => traceOnce(job));
      queue = p.catch(() => undefined);
      return p;
    },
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
      regex?.close();
    },
  };
}
