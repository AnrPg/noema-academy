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
     global one and the innermost calls; k: how many between them are left out) and at most VARS names a frame (m: how many more).
     A trace stops at MAXS steps, at 60 % of the time budget, or before the step that would pass TBYTES characters (stop "size":
     the steps so far come back, never more than PAGES pages); its text goes back in pages of PAGE characters (base64), the first
     with the trace step, the rest with trace-page steps that name its token.
     The tracer reads objects without running the learner's code: values by their exact builtin type (a str, bytes or bytearray
     sliced before its repr, a huge int by its size), containers (list, tuple, dict, set, deque, array, dict views, and their
     subclasses) through the builtin type's own C methods, instances of Python classes through their __dict__ and __slots__ found
     in the classes' own dicts, exceptions through their args; a C type's repr only when it cannot reach another object (range,
     Decimal, date, a numpy array of numbers…), any other value as "<Type object>"; names (attributes, keys, a type's) are sliced
     before their repr. An object that can be weakly referenced (an instance of a Python class, a function, a class, a set) is
     held weakly: it dies when the program lets go of it (its __del__ and weakref callbacks run when they would in a Run), its
     weakref's callback drops its id, and a lookup checks it is the same object, so a new object at a dead one's id gets a new
     number. Only the builtin containers that cannot be weakly referenced (list, tuple, dict…, which have no __del__) are held
     (their id must not go to another object) until it holds HOLD bytes, then it lets go of the ones only it holds; a frame's
     number is forgotten at its return. Every read is guarded: a slip of the tracer's own (an exception inside its code) shows
     the value as "<Type object>" or leaves the step out, and never reaches the program. When Python turns the trace function
     off before the program's end (it cannot call it at the recursion limit, or the program set its own), the trace says so
     (stop "cut"). After the run it drops everything and collects the garbage, so nothing of a Debug stays alive for the next
     Run. */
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
import sys, io, os, json, traceback, builtins, importlib, base64, shutil, random, time, warnings, types, gc, collections, array, weakref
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
    MAXS, TBYTES, PAGE, PAGES = 1000, 1500000, 40000, 60
    OBJS, ITEMS, DEPTH, TEXT, FRAMES, VARS = 120, 40, 12, 80, 40, 60
    HOLD = 64 << 20   # bytes of objects the trace may keep alive after the program let go of them (for their identity)
    mono, ascii_ = time.monotonic, base64.b64encode
    TR = {'tok': '', 'pages': ()}
    # how the tracer reads an object: through the C slots of the builtin types, never through a method (or a property, a
    # __getattribute__, a metaclass) that the learner's code could define
    TNAME, TFLAGS, TMRO, TDICT, TMOD = (type.__dict__[k].__get__ for k in ('__name__', '__flags__', '__mro__', '__dict__',
                                                                         '__module__'))
    BARGS = BaseException.__dict__['args'].__get__
    MPITEMS = types.MappingProxyType.items
    issub, refcount, gc_collect, osize = issubclass, sys.getrefcount, gc.collect, object.__sizeof__
    wref = weakref.ref   # bound now: the learner's code may rebind weakref.ref, not this
    GetSet, Member, MethodType = types.GetSetDescriptorType, types.MemberDescriptorType, types.MethodType
    Deque, Array = collections.deque, array.array
    _d = {}
    DKEYS, DVALS, DITEMS = type(_d.keys()), type(_d.values()), type(_d.items())
    # the builtin containers: the kind the picture draws, the size, the first ITEMS items (or pairs), each by the C type's own slots
    SEQS = ((list, 'list', list.__len__, lambda v: list.__getitem__(v, slice(0, ITEMS))),
            (tuple, 'tuple', tuple.__len__, lambda v: tuple.__getitem__(v, slice(0, ITEMS))),
            (Deque, 'list', Deque.__len__, Deque.__iter__),
            (Array, 'list', Array.__len__, lambda v: Array.__getitem__(v, slice(0, ITEMS))),
            (set, 'set', set.__len__, set.__iter__),
            (frozenset, 'frozenset', frozenset.__len__, frozenset.__iter__),
            (DKEYS, 'set', DKEYS.__len__, DKEYS.__iter__),
            (DVALS, 'list', DVALS.__len__, DVALS.__iter__))
    SIZED = (list, tuple, dict, set, frozenset, Deque, Array)
    MAPS = ((dict, dict.__len__, dict.items), (DITEMS, DITEMS.__len__, DITEMS.__iter__))
    # the C types whose repr shows only their own numbers or names (it cannot reach an object of the learner's classes)
    SAFE = frozenset((('builtins', n) for n in ('range', 'memoryview', 'ellipsis', 'NotImplementedType', 'generator',
                     'coroutine', 'async_generator', 'builtin_function_or_method', 'method-wrapper', 'wrapper_descriptor',
                     'method_descriptor', 'cell'))) | frozenset((('decimal', 'Decimal'), ('datetime', 'date'),
                     ('datetime', 'timedelta'), ('datetime', 'timezone')))

    class TraceStop(BaseException):
        pass

    def short(s, n):
        return s if len_(s) <= n else s[:n - 1] + '…'

    def tname(t):
        # a type's name, cut (it can have millions of characters)
        n = TNAME(t)
        return n if len_(n) <= 60 else n[:59] + '…'

    def bigint(v):
        # an int (or subclass) by its size past 3,000 bits (str() past 4,300 digits raises ValueError)
        b = int.bit_length(v)
        return int.__repr__(v) if b < 3000 else ('-' if v < 0 else '') + '≈10^%d' % int(b * 0.30103)

    def seq_of(t):
        for c, k, ln, it in SEQS:
            if t is c or issub(t, c): return k, ln, it
        return None

    def map_of(t):
        for c, ln, it in MAPS:
            if t is c or issub(t, c): return ln, it
        return None

    def leaf(v, t, n=TEXT):
        # the text of a value that is no object of the picture, or None: built from the value's own data, its repr cut before
        # it is made (a slice of a long text, the size of a huge number)
        if v is None: return 'None'
        if t is bool: return 'True' if v else 'False'
        if t is int: return bigint(v)
        if t is float: return float.__repr__(v)
        if t is complex: return complex.__repr__(v)
        if t is str: return short(repr_(v[:n]), n)
        if t is bytes or t is bytearray: return short(repr_(v[:n]), n)
        return None

    def first(it, k):
        # the first k items of an iterator (a set, a dict's items) without copying all of it
        out = []
        for x in it:
            if len_(out) >= k: break
            out.append(x)
        return out

    def exc_text(e):
        # "Name: message" of an exception from its args (its __str__, which the learner's class may define, is not called)
        n = tname(type_(e))
        try: a = BARGS(e)
        except BaseException: a = ()
        if type_(a) is not tuple_ or not a: return n
        parts = []
        for x in a[:4]:
            tx = type_(x)
            s = x[:300] if tx is str_ and len_(a) == 1 and not issub(type_(e), KeyError) else leaf(x, tx, 120)
            parts.append(s if s is not None else '<%s object>' % tname(tx))
        return short(n + ': ' + ', '.join(parts), 300)

    def other(v, t):
        # a value of any other type: a C type known to be safe by its repr, else its type's name
        n = TNAME(t)
        if issub(t, BaseException): return exc_text(v)
        if TFLAGS(t) & 256:   # a type of C code (a class of Python code, the learner's or a library's, is never immutable)
            m = TMOD(t)
            if type_(m) is str_:
                if issub(t, type): return "<class '%s'>" % n
                ok = (m, n) in SAFE
                try:
                    if m == 'numpy':
                        # numpy's own numbers; an array of numbers (not of objects), small enough for its repr
                        if n == 'ndarray':
                            if v.dtype.hasobject: ok = False
                            elif v.size > 200: return 'array(shape=%s, dtype=%s)' % (v.shape, v.dtype)
                            else: ok = True
                        else: ok = n != 'object_' and any_(TNAME(c) == 'generic' for c in TMRO(t))
                    elif m == 'datetime' and (n == 'datetime' or n == 'time'):
                        tz = v.tzinfo   # its repr shows its tzinfo's: only Python's own timezone
                        tt = type_(tz)
                        ok = tz is None or (TFLAGS(tt) & 256 and TNAME(tt) == 'timezone')
                    if ok: return short(repr_(v), TEXT)
                except BaseException:
                    return '?'
        if t is MethodType:
            f = v.__func__
            if type_(f) is FunctionType: return '<bound method %s>' % short(f.__qualname__, 60)
        return '<%s object>' % tname(t)

    def tracer(files, budget, entry):
        WD = WORK + '/'
        EF = WD + entry   # the entry's file: its module's end is the program's (done)
        seps = (',', ':')
        st = {'steps': [], 'last': None, 'F': [], 'O': [], 'size': 0, 'stop': None, 'h': None, 'out': None, 't0': mono(),
              'n': 0, 'held': 0, 'cap': HOLD, 'view': (), 'lost': 0, 'done': False}
        # refs: id → (number, object or weakref, size, weak) (see the note at the top); fids: a running frame's id → its number;
        # knames: a short name → its text
        Fi, Oi, refs, fids, pend, layouts, knames = {}, {}, {}, {}, set(), {}, {}
        names = sorted(files)

        def layout(t):
            # how an instance of a class of Python code keeps its attributes: the C slot of its __dict__ (or None) and its
            # __slots__, found in the classes' own dicts (no lookup the class could intercept); cached by the type (held)
            e = layouts.get(id(t))
            if e is not None and e[0] is t: return e
            dd, slots = None, []
            for c in TMRO(t):
                for k, x in MPITEMS(TDICT(c)):
                    if type_(k) is not str_: continue
                    if k == '__dict__':
                        if dd is None and type_(x) is GetSet: dd = x
                    elif type_(x) is Member and not (k.startswith('__') and k.endswith('__')) and len_(slots) < ITEMS:
                        slots.append((k, x))
            e = layouts[id(t)] = (t, dd, tuple_(slots))
            return e

        def size(v, t):
            # what holding the object costs (shallow: a list's slots, not its items, which are counted as objects of their own)
            try:
                for c in SIZED:
                    if t is c or issub(t, c): return c.__sizeof__(v)
                return osize(v)
            except BaseException:
                return 64

        def ref(v, t, q):
            i = id(v)
            e = refs.get(i)
            if e is not None and e[3] and e[1]() is not v: e = None   # that object died: its id went to this one
            if e is None:
                st['n'] += 1
                try:
                    def gone(w, i=i):
                        x = refs.get(i)
                        if x is not None and x[1] is w: del refs[i]
                    e = refs[i] = (st['n'], wref(v, gone), 0, True)
                except TypeError:   # cannot be weakly referenced: held
                    z = size(v, t)
                    e = refs[i] = (st['n'], v, z, False)
                    st['held'] += z
            q.append(v)
            return e[0]

        def callable_inst(t):
            # an instance of the class can be called (read in the classes' own dicts, not looked up on the object)
            # (a Python class's dict by its str keys: a lookup could call the __eq__ of a key of the learner's type)
            for c in TMRO(t):
                if TFLAGS(c) & 256:
                    if '__call__' in TDICT(c): return True
                else:
                    for k in TDICT(c):
                        if type_(k) is str_ and len_(k) == 8 and k == '__call__': return True
            return False

        def val(v, q):
            # a value as the picture shows it; a slip of the tracer's own shows "<Type object>" (never the program's error)
            try: return val_(v, q)
            except MemoryError: raise
            except Exception: n = tname(type_(v)); return [n, '<%s object>' % n]

        def val_(v, q):
            t = type_(v)
            s = leaf(v, t)
            if s is not None: return [tname(t), s if t is not int else short(s, 40)]
            if t is FunctionType or seq_of(t) or map_of(t): return ref(v, t, q)
            if issub(t, type):
                if not (TFLAGS(v) & 256): return ref(v, t, q)   # a class of Python code
                return ['type', "<class '%s'>" % tname(v)]
            if t is ModuleType:
                try: d = ModuleType.__dict__['__dict__'].__get__(v)
                except BaseException: d = None
                nm = dget(d, '__name__') if type_(d) is dict_ else None
                return ['module', nm if type_(nm) is str_ else '?']
            if not (TFLAGS(t) & 256):
                if issub(t, str_): return [tname(t), short(repr_(str_.__getitem__(v, slice(0, TEXT))), TEXT)]
                if issub(t, int) and not issub(t, bool): return [tname(t), short(bigint(v), 40)]
                if issub(t, float): return [tname(t), float.__repr__(v)]
                if not issub(t, BaseException) and not callable_inst(t): return ref(v, t, q)
            return [tname(t), short(other(v, t), TEXT)]

        def kname(k):
            # a name sliced before its repr; short ones cached
            if len_(k) > TEXT: return short(repr_(k[:TEXT]), TEXT)
            s = knames.get(k)
            if s is None:
                if len_(knames) >= 4096: knames.clear()
                s = knames[k] = short(repr_(k), TEXT)
            return s

        def attrs(items, q):
            # an instance's or a class's own attributes (not the dunder ones), at most ITEMS; how many more
            out, more = [], 0
            for k, x in items:
                if type_(k) is not str_ or (k.startswith('__') and k.endswith('__')): continue
                if len_(out) < ITEMS: out.append([['str', kname(k)], val(x, q)])
                else: more += 1
            return out, more

        def obj(v, q):
            # an object of the picture (one that cannot be read: its type's name only)
            try: return obj_(v, q)
            except MemoryError: raise
            except Exception: return {'r': refs[id(v)][0], 't': tname(type_(v)), 'k': 'instance'}

        def obj_(v, q):
            t = type_(v)
            o = {'r': refs[id(v)][0], 't': tname(t)}
            s, m = seq_of(t), map_of(t)
            if s:
                k, ln, it = s
                o['k'] = k
                o['i'] = [val(x, q) for x in first(it(v), ITEMS)]
                n = ln(v)
                if n > ITEMS: o['m'] = n - ITEMS
            elif m:
                ln, it = m
                o['k'] = 'dict'
                o['d'] = [[val(a, q), val(b, q)] for a, b in first(it(v), ITEMS)]
                n = ln(v)
                if n > ITEMS: o['m'] = n - ITEMS
            elif t is FunctionType:
                c = v.__code__
                o['k'] = 'function'
                o['s'] = short('%s(%s)' % (short(v.__name__, 60), ', '.join(short(a, 40) for a in
                                                                          c.co_varnames[:min(c.co_argcount + c.co_kwonlyargcount, 12)])), 160)
            elif issub(t, type):
                o['k'] = 'class'
                o['s'] = tname(v)
                o['d'], mo = attrs(MPITEMS(TDICT(v)), q)
                if mo: o['m'] = mo
            else:
                o['k'] = 'instance'
                _, dd, slots = layout(t)
                items = []
                for k, x in slots:
                    try: items.append((k, x.__get__(v, t)))
                    except BaseException: pass
                d = None
                if dd is not None:
                    try: d = dd.__get__(v, t)
                    except BaseException: d = None
                if d is not None and issub(type_(d), dict_): items.extend(dict.items(d))
                o['d'], mo = attrs(items, q)
                if mo: o['m'] = mo
            return o

        def intern(table, index, o):
            s = dumps(o, separators=seps)
            i = index.get(s)
            if i is None:
                i = index[s] = len_(table)
                table.append(s)
                st['size'] += len_(s) + 1
            return i

        def own(f):
            return f.f_code.co_filename.startswith(WD)

        def release():
            # the trace holds more than it may: first the objects that only the trace still holds (the program let go of them),
            # then, still past HOLD, every object the last step did not show; a released object that shows up again is new
            # (only the objects held strongly)
            for _ in range(4):
                gone = [i for i, e in refs.items() if not e[3] and refcount(e[1]) <= 2]
                if not gone: break
                for i in gone:
                    e = refs.pop(i, None)
                    if e is not None: st['held'] -= e[2]
                    e = None
            if st['held'] > HOLD:
                view = st['view']
                for i in [i for i, e in refs.items() if not e[3] and i not in view]:
                    e = refs.pop(i, None)
                    if e is not None: st['held'] -= e[2]
                    e = None
            st['cap'] = max(HOLD, st['held'] + HOLD // 2)

        def undo(mF, mO, size0):
            # the snapshots a step added go (the step is not kept)
            for x in st['F'][mF:]: del Fi[x]
            for x in st['O'][mO:]: del Oi[x]
            del st['F'][mF:], st['O'][mO:]
            st['size'] = size0

        def record(frame, event, arg):
            if len_(st['steps']) >= MAXS: st['stop'] = 'steps'; raise TraceStop()
            if mono() - st['t0'] > budget: st['stop'] = 'time'; raise TraceStop()
            mF, mO, size0 = len_(st['F']), len_(st['O']), st['size']
            try:
                if st['held'] > st['cap']: release()
                snap(frame, event, arg, mF, mO, size0)
            except MemoryError:
                raise
            except Exception:   # a slip of the tracer's own: the step is left out, never the program's error (TraceStop and
                # KeyboardInterrupt are no Exception)
                undo(mF, mO, size0)
                st['lost'] += 1

        def snap(frame, event, arg, mF, mO, size0):
            stack, f = [], frame
            while f is not None:
                if own(f): stack.append(f)
                f = f.f_back
            stack.reverse()
            hid = len_(stack) - FRAMES
            if hid > 0: stack = stack[:1] + stack[hid + 1:]   # deep recursion: the global frame and the FRAMES - 1 innermost calls
            q, fr = [], []
            for f in stack:
                fid = fids.get(id(f))
                if fid is None:
                    st['n'] += 1
                    fid = fids[id(f)] = st['n']
                g = f.f_code.co_name == '<module>'
                try: loc = f.f_globals if g else f.f_locals
                except BaseException: loc = {}
                vs, more = [], 0
                tl = type_(loc)   # a dict (Python 3.12), or 3.13's FrameLocalsProxy (C): read by its type's own items
                its = dict.items(loc) if issub(tl, dict_) else tl.items(loc) if TFLAGS(tl) & 256 and TNAME(tl) == 'FrameLocalsProxy' \
                    else ()
                for k, x in its:
                    if type_(k) is not str_ or (k.startswith('__') and k.endswith('__')) or type_(x) is ModuleType \
                            or (g and k.startswith('_noema')): continue
                    if len_(vs) < VARS: vs.append([k if len_(k) <= 120 else k[:119] + '…', val(x, q)])
                    else: more += 1
                d = {'i': fid, 'n': f.f_code.co_name, 'l': f.f_lineno, 'v': vs}
                if more: d['m'] = more
                if f is frame and event == 'return': d['r'] = val(arg, q)
                fr.append(intern(st['F'], Fi, d))
            # the objects reachable from the frames, breadth first, at most OBJS of them and DEPTH links deep
            hs, seen, lvl = [], set(), 0
            while q and len_(hs) < OBJS and lvl <= DEPTH:
                nq = []
                for v in q:
                    if id(v) in seen or len_(hs) >= OBJS: continue
                    seen.add(id(v))
                    hs.append(intern(st['O'], Oi, obj(v, nq)))
                q, lvl = nq, lvl + 1
            q = nq = v = None
            hs.sort()
            fn = frame.f_code.co_filename
            rel = fn[len_(WD):] if fn.startswith(WD) else ''   # (not os.path: the learner's code may rebind it)
            s = {'e': event, 'l': frame.f_lineno, 'f': names.index(rel) if rel in names else 0, 's': fr,
                 'o': st['out'].tell() if st['out'] is not None else 0}
            if hs != st['h']: s['h'] = hs
            if hid > 0: s['k'] = hid
            if event == 'exception':
                try: s['x'] = exc_text(arg[1])
                except BaseException: s['x'] = '?'
            js = dumps(s, separators=seps)
            if st['size'] + len_(js) + 1 > TBYTES:
                # this step would pass the size: the trace ends with the step before (its snapshots go)
                undo(mF, mO, size0)
                st['stop'] = 'size'
                raise TraceStop()
            st['size'] += len_(js) + 1
            st['steps'].append(js)
            st['last'], st['h'], st['view'] = s, hs, seen

        def local(frame, event, arg):
            if st['stop']: return None
            if event == 'return' and frame.f_code.co_name == '<module>' and frame.f_code.co_filename == EF: st['done'] = True
            if event == 'exception': pend.add(id(frame))
            elif event == 'line': pend.discard(id(frame))
            elif event == 'return':
                if id(frame) in pend:
                    pend.discard(id(frame))   # the frame is left by an exception that goes on: no step of its own
                    fids.pop(id(frame), None)
                    return local
            ev = 'line' if event == 'return' and frame.f_code.co_name == '<module>' else event   # a module's end: its last state
            try: record(frame, ev, arg)
            except MemoryError: st['stop'] = 'size'; raise TraceStop()
            if event == 'return': fids.pop(id(frame), None)   # its id may go to another frame now
            return local

        def glob(frame, event, arg):
            if st['stop'] or not own(frame): return None
            if frame.f_code.co_name != '<module>':   # a module's start is its first line, not a call
                try: record(frame, event, arg)
                except MemoryError: st['stop'] = 'size'; raise TraceStop()
            return local

        def bind(out):
            st['out'] = out
            st['t0'] = mono()

        def close():
            # after the run: the trace lets go of everything it held (its tables are text; the objects and frames are not)
            refs.clear(); fids.clear(); Fi.clear(); Oi.clear(); pend.clear(); layouts.clear()
            st['view'] = (); st['out'] = None

        return glob, bind, st, names, close

    def trace_step(job, n):
        # one traced run (job: files, entry, setup, stdin, timeMs): the first page of the trace and how many pages it has
        files = dict_(job['files'])
        t0 = mono()
        budget = max(0.2, min(float(job.get('timeMs') or 5000), 10000.0) / 1000.0 * 0.6)
        g, bind, st, names, close = tracer(files, budget, job['entry'])
        try:
            r = run(job, job.get('stdin') or '', True, None, False, (g, bind))
            g = bind = None
            close()
            error = r.get('error')
            if st['stop'] and error and error.get('type') == 'TraceStop': error = None
            # Python turned the trace off (no room at the recursion limit, or the program's own settrace): stop "cut"
            if not st['stop'] and not st['done'] and st['steps']: st['stop'] = 'cut'
            so = r.get('stdout') or ''
            r = None
            steps, last = st['steps'], st['last']
            if error and steps and last is not None:
                last = dict_(last)
                last.pop('h', None); last.pop('x', None)
                last['e'] = 'error'
                last['o'] = len_(so)
                if error.get('file') in names and error.get('line'):
                    last['f'] = names.index(error['file']); last['l'] = error['line']
                steps.append(dumps(last, separators=(',', ':')))
            if error and type_(error.get('message')) is str_: error['message'] = error['message'][:2000]
            head = {'v': 1, 'files': names, 'entry': job['entry'], 'stdout': so[:20000], 'max': MAXS,
                    'ms': int((mono() - t0) * 1000)}
            if error: head['error'] = error

            def body():
                if st['stop']: head['stop'] = st['stop']
                h = dumps(head)
                return (h[:-1] + ',"steps":[' + ','.join(steps) + '],"F":[' + ','.join(st['F']) + '],"O":[' + ','.join(st['O']) +
                        ']}')
            b = body()
            while len_(b) > PAGE * PAGES and steps:
                # never more pages than the page takes (it would read as a failure): the trace so far, said to stop at its size
                if len_(steps) > 1: del steps[max(1, len_(steps) * 3 // 4):]
                else: del steps[:]
                st['stop'] = 'size'
                b = body()
            pages = tuple_(ascii_(b[i:i + PAGE].encode('ascii')).decode('ascii') for i in range(0, max(1, len_(b)), PAGE))
            b = None
        finally:
            st['steps'] = st['F'] = st['O'] = None
            close()
            gc_collect()   # the cycles the learner's objects (and their frames, through the trace function) made go now
        TR['tok'], TR['pages'] = urandom(8).hex(), pages
        return {'n': n, 'tok': TR['tok'], 'k': len_(pages), 'p': pages[0]}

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
