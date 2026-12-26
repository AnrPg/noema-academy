"""Shared helpers for noema-academy tools (stdlib only — runs anywhere Python 3.8+ runs)."""
import base64, json, os, glob, hashlib, datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
LIB = os.path.join(ROOT, 'library')
ACC = os.path.join(ROOT, 'accounts')

def rj(p, default=None):
    if default is not None and not os.path.exists(p): return default
    with open(p, encoding='utf-8') as f: return json.load(f)

def wj(p, obj, compact=False):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        if compact: json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        else: json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, p)

def wt(p, text):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f: f.write(text)
    os.replace(tmp, p)

def now_iso(): return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()

def subject_dirs():
    """Yield (subject_dir, owner) for shared subjects and every account's private subjects."""
    for d in sorted(glob.glob(os.path.join(LIB, 'subjects', '*', 'subject.json'))):
        yield os.path.dirname(d), None
    for d in sorted(glob.glob(os.path.join(ACC, '*', 'packs', '*', 'subject.json'))):
        yield os.path.dirname(d), os.path.basename(os.path.dirname(os.path.dirname(os.path.dirname(d))))

def find_subject(sid):
    for d, owner in subject_dirs():
        if os.path.basename(d) == sid: return d, owner
    raise SystemExit(f'subject "{sid}" not found')

def load_subject(sdir):
    """Return (meta, sources, chapters, report): base chapters + additive patches, every item tagged with its source."""
    meta = rj(os.path.join(sdir, 'subject.json'))
    SRC = rj(os.path.join(sdir, 'sources.json'), {'sources': [], 'chapters': {}, 'patches': {}})
    chs = {}
    for f in sorted(glob.glob(os.path.join(sdir, 'chapters', 'ch*.json'))):
        c = rj(f); chs[c['id']] = c
        src = SRC.get('chapters', {}).get(c['id']) or (SRC['sources'][0]['id'] if SRC.get('sources') else None)
        if src: c.setdefault('src', src)   # a subject without sources: no src at all (the contract: a source id, a string)
    report = []
    for pf in sorted(glob.glob(os.path.join(sdir, 'patches', '*.json'))):
        P = rj(pf); psrc = SRC.get('patches', {}).get(os.path.basename(pf))
        for p in P['patches']:
            if psrc:
                for k in ('appendBlocks', 'appendExercises', 'appendFlashcards', 'appendPitfalls', 'appendDebug'):
                    for it in p.get(k, []): it.setdefault('src', psrc)
            c = chs.get(p['chapter'])
            if not c: report.append(f'ERROR {pf}: unknown chapter {p["chapter"]}'); continue
            if p.get('appendBlocks'):
                sec = next((s for s in c['sections'] if s['id'] == p.get('section')), None)
                if not sec: report.append(f'ERROR {pf}: unknown section {p.get("section")}'); continue
                sec['blocks'].extend(p['appendBlocks'])
            c['exercises'].extend(p.get('appendExercises', []))
            c['flashcards'].extend(p.get('appendFlashcards', []))
            c['pitfalls'].extend(p.get('appendPitfalls', []))
            c['debug'].extend(p.get('appendDebug', []))
            for err in revise(c, p, psrc): report.append(f'ERROR {pf}: {err}')
            report.append(f'{os.path.basename(pf)} -> {p["chapter"]}/{p.get("section")}')
    for c in chs.values(): fill_card_ids(c)
    return meta, SRC, [chs[k] for k in sorted(chs)], report

def revise(c, p, psrc=None):
    """Rewrite items IN PLACE, keeping their ids (so the learner's progress and SRS stay): reviseExercises /
    reviseFlashcards = whole items with an existing id; reviseBlocks = [{section, index, block}] (CONTENT_SPEC.md
    "Additive updates"). Returns the problems (unknown ids / sections / indexes)."""
    errs = []
    for key, k in (('reviseExercises', 'exercises'), ('reviseFlashcards', 'flashcards')):
        pos = {it.get('id'): i for i, it in enumerate(c.get(k, []))}
        for it in p.get(key, []):
            i = pos.get(it.get('id'))
            if i is None: errs.append(f'{key}: no {k[:-1]} {it.get("id")!r} in {c["id"]} to revise'); continue
            new, src = dict(it), c[k][i].get('src') or psrc
            if src: new.setdefault('src', src)   # the revised item keeps the source it came from
            c[k][i] = new
    for r in p.get('reviseBlocks', []):
        sec = next((x for x in c['sections'] if x['id'] == r.get('section')), None)
        if not sec or not isinstance(r.get('index'), int) or not 0 <= r['index'] < len(sec['blocks']) or not isinstance(r.get('block'), dict):
            errs.append(f'reviseBlocks: no block {r.get("index")!r} in section {r.get("section")!r}'); continue
        sec['blocks'][r['index']] = r['block']
    return errs

def fill_card_ids(c):
    """Give every flashcard of a merged chapter a stable id (chNN-fNNN). Cards without one get the id of their position
    (card k → chNN-f{k+1:03d}, or the next free number if an author already used it), so packs written before cards
    had ids keep their order — and the app moves old positional progress (chNN#k) to these ids once."""
    used = {f['id'] for f in c.get('flashcards', []) if f.get('id')}
    for k, f in enumerate(c.get('flashcards', [])):
        if f.get('id'): continue
        n = k + 1; cand = f"{c['id']}-f{n:03d}"
        while cand in used: n += 1; cand = f"{c['id']}-f{n:03d}"
        f['id'] = cand; used.add(cand)
    return c

# ---------------- subject packs in several languages (tools/CONTENT_SPEC.md, docs/i18n.md §10) ----------------
def load_translations(sdir, chapters):
    """translations/<locale>/chNN.json → {locale: [chapters]}: each file is a whole chapter in that language with the SAME
    ids as the built chapter (base + patches). The source chapter's `src` (and every item's `src`) is copied over, so the
    source filter and "what's new" work the same in every language; flashcards get their ids like the source's.
    A translation's knowledge map, translations/<locale>/map/chNN.json (same ids as map/chNN.json, only the words in that
    language), goes into its chapter (chapter.map: the Info window, concept definitions); without it the app shows the source map."""
    out = {}
    base = {c['id']: c for c in chapters}
    for d in sorted(glob.glob(os.path.join(sdir, 'translations', '*'))):
        if not os.path.isdir(d): continue
        chs = []
        for f in sorted(glob.glob(os.path.join(d, 'ch*.json'))):
            c = fill_card_ids(rj(f)); b = base.get(c.get('id'))
            if b:
                if b.get('src') is not None: c['src'] = b['src']
                for k in ('exercises', 'flashcards', 'debug', 'pitfalls'):
                    srcs = {x.get('id'): x['src'] for x in b.get(k, []) if x.get('id') and x.get('src') is not None}
                    for x in c.get(k, []):
                        if x.get('id') in srcs: x['src'] = srcs[x['id']]
            mf = os.path.join(d, 'map', str(c.get('id')) + '.json')
            if os.path.exists(mf): c['map'] = rj(mf)
            chs.append(c)
        if chs: out[os.path.basename(d)] = chs
    return out

def pack_i18n(pack, translations, external=False):
    """The translations of a pack (src/contracts/schemas/noema.pack.v3.schema.json; every pack the tools write is "v": 3):
    "translations": {locale: {"chapters": [...]}}.
    external=True: each translation goes in its own file (translation_file) and the pack only names it,
    {locale: {"file": true, "chapters": n}} — a learner downloads only the language they read (docs/i18n.md §10).
    Returns what the content hash adds for the translations (None when there are none, so older hashes stay the same)."""
    if translations: pack['translations'] = {loc: ({'file': True, 'chapters': len(chs)} if external else {'chapters': chs}) for loc, chs in translations.items()}
    return translations or None

def load_glossary(sdir):
    """glossary.json and ontology.json of a subject folder (src/contracts/schemas/noema.glossary.v1.schema.json, docs/GLOSSARY.md)
    → (glossary, ontology, {locale: translated glossary}, problems). Each translation's cards are translations/<locale>/glossary.json
    (same ids, the words in that language). Missing files are None / {}: the app then derives a glossary from the knowledge maps."""
    probs = []
    def read(f, what):
        if not os.path.exists(f): return None
        try: x = rj(f)
        except Exception as e: probs.append(f'ERROR {what}: invalid JSON ({e})'); return None
        if not isinstance(x, dict): probs.append(f'ERROR {what}: must be a JSON object'); return None
        return x
    g = read(os.path.join(sdir, 'glossary.json'), 'glossary.json')
    o = read(os.path.join(sdir, 'ontology.json'), 'ontology.json')
    if g is not None and not g.get('entries'): g = None   # an empty glossary.json (a new subject) is no glossary yet
    if o is not None and not (o.get('nodes') or o.get('relations')): o = None
    tr = {}
    for f in sorted(glob.glob(os.path.join(sdir, 'translations', '*', 'glossary.json'))):
        loc = os.path.basename(os.path.dirname(f)); x = read(f, f'translations/{loc}/glossary.json')
        if x and x.get('entries'): tr[loc] = {'entries': x['entries'], **({'nodes': x['nodes']} if x.get('nodes') else {})}   # + the ontology's broader ideas in that language
    return g, o, tr, probs

def glossary_part(glossary, ontology, tr_glossaries=None):
    """what the content hash adds for a glossary (None without one, so older hashes stay the same)"""
    if not glossary and not ontology: return None
    return {'g': glossary, 'o': ontology, **({'t': tr_glossaries} if tr_glossaries else {})}

SUBJECT_I18N = ('title', 'appTitle', 'description', 'searchExamples', 'hero', 'tutor')
def translation_file(pack, loc, chapters, glossary=None):
    """One noema-translation file: the chapters of one language, with the pack's ids (docs/i18n.md §10), and the subject's
    name in it ("subject" = subject.i18n.<loc>: title, description, hero, …) — saved with it, the pack's card, title and
    tagline are in that language too."""
    t = {'format': 'noema-translation', 'v': 1, 'pack': pack['subject']['id'], 'locale': loc, 'source': pack['subject'].get('language') or 'en',
         'version': pack.get('version'), 'chapters': chapters}
    sub = {k: v for k, v in (((pack['subject'].get('i18n') or {}).get(loc)) or {}).items() if k in SUBJECT_I18N and v}
    if sub: t['subject'] = sub
    if glossary and glossary.get('entries'): t['glossary'] = {'entries': glossary['entries'], **({'nodes': glossary['nodes']} if glossary.get('nodes') else {})}   # the glossary cards in that language (docs/GLOSSARY.md)
    return t

def content_hash(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode('utf-8')).hexdigest()[:16]

# ---------------- interactive activities (docs/INTERACTIVE.md — noema.activities/v1) ----------------
# The subject's activities/ folder read into the pack's registry; their RULES are the app's (src/features/content, through
# noema_core.py: check_activities, check_packages, requires).
ACTIVITIES_FORMAT = "noema.activities/v1"
def _str(x): return isinstance(x, str) and x.strip() != ""
def sha256(text): return hashlib.sha256(text.encode("utf-8")).hexdigest()

# phase 5 (docs/adr/072 "Phase 5"): a workspace task's binary starting files (a Blender scene, a capture) are
# activities/<id>/files/<path>; the pack names them by workspace.blobs {path: {sha256, bytes}} and does not embed them
# (publishing puts each at <owner>/<subject>/tool-files/<sha256>). The caps = WORKSPACE_LIM (src/contracts/workspaces.ts).
TOOL_BLOBS, TOOL_BLOB_BYTES, TOOL_BLOBS_BYTES = 8, 32 * 1024 * 1024, 64 * 1024 * 1024
_WORKSPACE_PATH = __import__("re").compile(r"^(?!\.noema(?:/|$))(?!.*(?:^|/)\.\.?(?:/|$))[A-Za-z0-9._+-]+(?:/[A-Za-z0-9._+-]+)*$")


def tool_blob_files(sdir, aid):
    """activities/<aid>/files/** → [(home-relative path, absolute file, is a link)], sorted"""
    root = os.path.join(sdir, "activities", aid, "files")
    out = []
    if not os.path.isdir(root): return out
    for d, dirs, fs in os.walk(root, followlinks=False):
        dirs.sort()
        for n in sorted(fs):
            f = os.path.join(d, n)
            out.append((os.path.relpath(f, root).replace(os.sep, "/"), f, os.path.islink(f)))
    return out


_HELPER_EXTS = []


def helper_file_exts():
    """the extensions the Noema Helper writes on the learner's computer (its own allow-list, emitted by the Helper as
    `x-file-exts` in companion/schema/companion-api.v1.json; phase 6 review 2, D2), lower case without the dot; None where the
    schema is not beside this script (the app's content check, src/features/content/domain/activities/tool-task.ts, refuses
    the same files)"""
    if not _HELPER_EXTS:
        try:
            with open(os.path.join(ROOT, "companion", "schema", "companion-api.v1.json"), encoding="utf-8") as fh:
                _HELPER_EXTS.append([str(x).lower() for x in json.load(fh).get("x-file-exts") or []])
        except (OSError, ValueError):
            _HELPER_EXTS.append(None)
    return _HELPER_EXTS[0]


def _tool_blobs(sdir, aid, a, probs):
    """workspace.blobs from activities/<aid>/files/ (a blobs field already in task.json is checked against the files); a task on the
    learner's own computer (environment companion, docs/adr/084) gets the same files as local.blobs"""
    found = tool_blob_files(sdir, aid)
    if not found: return
    w, l = a.get("workspace"), a.get("local")
    if not isinstance(w, dict) and not isinstance(l, dict):
        probs.append(f"ERROR activity {aid}: activities/{aid}/files/ holds files but the task names no workspace (nor local)"); return
    blobs, total = {}, 0
    for path, f, link in found:
        where = f"activities/{aid}/files/{path}"
        if link: probs.append(f"ERROR activity {aid}: {where} is a link (a starting file must be a file)"); continue
        if not _WORKSPACE_PATH.match(path) or path.startswith("-"):
            probs.append(f"ERROR activity {aid}: {where}: not a safe path under the home (letters, digits, . _ + -)"); continue
        size = os.path.getsize(f)
        if size > TOOL_BLOB_BYTES:
            probs.append(f"ERROR activity {aid}: {where} is {size} bytes, more than {TOOL_BLOB_BYTES >> 20} MB"); continue
        total += size
        h = hashlib.sha256()
        with open(f, "rb") as fh:  # streamed and closed (review P19)
            for chunk in iter(lambda: fh.read(1 << 20), b""): h.update(chunk)
        blobs[path] = {"sha256": h.hexdigest(), "bytes": size}
    if len(blobs) > TOOL_BLOBS: probs.append(f"ERROR activity {aid}: activities/{aid}/files/ holds {len(blobs)} files, at most {TOOL_BLOBS}")
    if total > TOOL_BLOBS_BYTES: probs.append(f"ERROR activity {aid}: activities/{aid}/files/ holds {total} bytes, at most {TOOL_BLOBS_BYTES >> 20} MB in all")
    # a task on the learner's computer: the Helper writes only the files of its allow-list, so a starting file it would refuse
    # is refused here, when the pack is built, not on the learner's computer (phase 6 review 2, D2)
    exts = helper_file_exts() if isinstance(l, dict) else None
    if exts:
        for p in blobs:
            name = p.rsplit("/", 1)[-1]
            ext = name.rsplit(".", 1)[-1].lower() if "." in name[1:] else ""
            if ext not in exts:
                probs.append(f"ERROR activity {aid}: activities/{aid}/files/{p}: the Noema Helper does not write "
                             f"{'.' + ext if ext else 'a file without an extension'} files on the learner's computer (local.blobs; "
                             f"it writes {', '.join(exts)})")
    for name, x in (("workspace", w), ("local", l)):
        if not isinstance(x, dict): continue
        for p in blobs:
            if isinstance(x.get("files"), dict) and p in x["files"]:
                probs.append(f"ERROR activity {aid}: {p} is both a text file of {name}.files and a file of activities/{aid}/files/")
        given = x.get("blobs")
        if isinstance(given, dict) and given != blobs:
            probs.append(f"ERROR activity {aid}: {name}.blobs does not match activities/{aid}/files/ (leave it out: it is built from the files)")
        x["blobs"] = blobs

def load_activities(sdir):
    """activities/ of a subject folder → (registry for the pack, problems). Bundles and string tables are read in."""
    p = os.path.join(sdir, "activities", "activities.json")
    if not os.path.exists(p): return None, []
    probs = []
    try: reg = json.load(open(p, encoding="utf-8"))
    except Exception as e: return None, [f"ERROR activities/activities.json: {e}"]
    items = []
    for a in reg.get("items") or []:
        a = dict(a); aid = a.get("id", "?")
        entry = a.get("entry")
        if a.get("runtime") == "html-app@1":
            f = os.path.join(sdir, entry) if _str(entry) else None
            if not f or not os.path.exists(f): probs.append(f"ERROR activity {aid}: entry {entry!r} not found"); a["html"] = ""
            else: a["html"] = open(f, encoding="utf-8", newline="").read()
            a["sha256"] = sha256(a["html"]); a["bytes"] = len(a["html"].encode("utf-8"))
            if isinstance(a.get("models"), dict):   # its 3D models (model_new.py): activities/<id>/models/<key>.glb → base64 + sha256 + bytes; the app checks the approval
                ms = {}
                for k, m in a["models"].items():
                    m = dict(m) if isinstance(m, dict) else {}
                    f = os.path.join(sdir, m.pop("file", "") or f"activities/{aid}/models/{k}.glb")
                    if not os.path.isfile(f): probs.append(f"ERROR activity {aid}: model {k}: {os.path.relpath(f, sdir)} not found"); continue
                    b = open(f, "rb").read(); m["glb"] = base64.b64encode(b).decode("ascii"); m["sha256"] = hashlib.sha256(b).hexdigest(); m["bytes"] = len(b)
                    ms[k] = m
                a["models"] = ms
        elif a.get("runtime") == "py-module@1":   # Python (activities/<id>/main.py) + the spec the app draws (activities/<id>/spec.json)
            if not _str(entry): entry = a["entry"] = f"activities/{aid}/main.py"
            f = os.path.join(sdir, entry)
            if not os.path.exists(f): probs.append(f"ERROR activity {aid}: entry {entry!r} not found"); a["python"] = ""
            else: a["python"] = open(f, encoding="utf-8", newline="").read()
            a["sha256"] = sha256(a["python"]); a["bytes"] = len(a["python"].encode("utf-8"))
            f = os.path.join(sdir, "activities", aid, "spec.json")
            if not os.path.exists(f): probs.append(f"ERROR activity {aid}: activities/{aid}/spec.json not found")
            else:
                try: a["spec"] = json.load(open(f, encoding="utf-8"))
                except Exception as e: probs.append(f"ERROR activity {aid}: activities/{aid}/spec.json: {e}")
        elif a.get("runtime") == "sim-spec@1":
            if not _str(entry): entry = a["entry"] = f"activities/{aid}/spec.json"
            f = os.path.join(sdir, entry)
            if not os.path.exists(f): probs.append(f"ERROR activity {aid}: entry {entry!r} not found")
            else:
                try: a["spec"] = json.load(open(f, encoding="utf-8"))
                except Exception as e: probs.append(f"ERROR activity {aid}: {entry}: {e}")
        elif a.get("runtime") == "wasm-module@1":   # the module: activities/<id>/module.wasm → base64 + sha256 + bytes; its own spec (optional): spec.json
            if not _str(entry): entry = a["entry"] = f"activities/{aid}/module.wasm"
            f = os.path.join(sdir, entry)
            if not os.path.exists(f): probs.append(f"ERROR activity {aid}: entry {entry!r} not found")
            else:
                b = open(f, "rb").read(); a["wasm"] = base64.b64encode(b).decode("ascii"); a["sha256"] = hashlib.sha256(b).hexdigest(); a["bytes"] = len(b)
            f = os.path.join(sdir, "activities", aid, "spec.json")
            if os.path.exists(f):
                try: a["spec"] = json.load(open(f, encoding="utf-8"))
                except Exception as e: probs.append(f"ERROR activity {aid}: activities/{aid}/spec.json: {e}")
        elif a.get("runtime") == "code@1":   # code (docs/INTERACTIVE_CODE.md §3): activities/<id>/code/* the starter files the learner edits,
            # solution/* the model answer, checks.json the tests, setup.<ext> code run before each test (setup.sql: the tables of a sql item)
            d = os.path.join(sdir, "activities", aid)
            ext = {"python": ".py", "javascript": ".js", "typescript": ".ts", "sql": ".sql"}.get(a.get("language"), "")
            # the languages our server runs (src/contracts/code-runner.ts RUN_LANGUAGES): their entry file when the item names none
            main = {"go": "main.go", "rust": "main.rs", "java": "Main.java", "c": "main.c", "cpp": "main.cpp", "ruby": "main.rb",
                    "php": "main.php", "r": "main.R", "bash": "main.sh"}.get(a.get("language"), f"main{ext}")
            def folder(name):
                fs = sorted(f for f in glob.glob(os.path.join(d, name, "*")) if os.path.isfile(f))
                return {os.path.basename(f): open(f, encoding="utf-8", newline="").read() for f in fs}
            if a.get("files") is None:
                a["files"] = folder("code")
                if not a["files"]: probs.append(f"ERROR activity {aid}: activities/{aid}/code/ has no files (the starter files the learner edits)")
            if a.get("solution") is None and os.path.isdir(os.path.join(d, "solution")): a["solution"] = folder("solution")
            if not _str(entry): entry = a["entry"] = f"activities/{aid}/code/{main}"
            if a.get("tests") is None:
                f = os.path.join(d, "checks.json")
                if not os.path.exists(f): probs.append(f"ERROR activity {aid}: activities/{aid}/checks.json not found (the tests that grade the code)")
                else:
                    try: a["tests"] = json.load(open(f, encoding="utf-8"))
                    except Exception as e: probs.append(f"ERROR activity {aid}: activities/{aid}/checks.json: {e}")
            f = os.path.join(d, "setup" + ext)
            if ext and os.path.exists(f):
                t = open(f, encoding="utf-8", newline="").read()
                if ext == ".sql": a["sql"] = {"engine": "sqlite", **(a.get("sql") or {}), "setup": t}
                elif a.get("setup") is None: a["setup"] = t
            a["sha256"] = sha256(json.dumps([a.get("files"), a.get("tests"), a.get("setup"), a.get("sql")], sort_keys=True, ensure_ascii=False))
        elif a.get("runtime") == "tool-task@1":   # a task in the real software (docs/TOOL_TASKS.md, docs/adr/057): activities/<id>/task.json
            # holds tool, environments, goal, prepare, steps and checks; a field already in activities.json wins
            if not _str(entry): entry = a["entry"] = f"activities/{aid}/task.json"
            f = os.path.join(sdir, entry)
            if not os.path.exists(f): probs.append(f"ERROR activity {aid}: entry {entry!r} not found (the task: tool, goal, steps, checks)")
            else:
                try:
                    t = json.load(open(f, encoding="utf-8"))
                    if isinstance(t, dict):
                        for k, v in t.items(): a.setdefault(k, v)
                    else: probs.append(f"ERROR activity {aid}: {entry} must be an object")
                except Exception as e: probs.append(f"ERROR activity {aid}: {entry}: {e}")
            _tool_blobs(sdir, aid, a, probs)
            # "local" (docs/adr/084) counts only when the task has one: the hashes of the tasks before it stay the same
            a["sha256"] = sha256(json.dumps([a.get(k) for k in ("tool", "environments", "prepare", "steps", "checks", "pass", "queries", "workspace")] + ([a["local"]] if "local" in a else []), sort_keys=True, ensure_ascii=False))
        elif a.get("runtime") == "h5p@1":
            if not _str(entry): entry = a["entry"] = f"activities/{aid}/item.h5p"
            f = os.path.join(sdir, entry)
            if not os.path.isfile(f): probs.append(f"ERROR activity {aid}: entry {entry!r} not found")
            else:
                b = open(f, "rb").read(); a["sha256"] = hashlib.sha256(b).hexdigest(); a["bytes"] = len(b)
            by = dict(a.get("h5pByLocale") or {}) if isinstance(a.get("h5pByLocale"), (dict, type(None))) else a.get("h5pByLocale")
            for kind in ("content", "l10n"):   # activities/<id>/content.<locale>.json (+ l10n.<locale>.json: H5P's own strings) → inline
                for f2 in sorted(glob.glob(os.path.join(sdir, "activities", aid, kind + ".*.json"))):
                    loc = os.path.basename(f2)[len(kind) + 1:-5]
                    if not isinstance(by, dict): continue
                    try: by[loc] = {**(by.get(loc) or {}), kind: json.load(open(f2, encoding="utf-8"))}
                    except Exception as e: probs.append(f"ERROR activity {aid}: {os.path.relpath(f2, sdir)}: {e}")
            if by: a["h5pByLocale"] = by
        tables = {}
        pat = ((a.get("strings") or {}).get("file") if isinstance(a.get("strings"), dict) else None) or f"activities/{aid}/strings.{{locale}}.json"
        pre, suf = os.path.basename(pat).split("{locale}", 1) if "{locale}" in pat else (os.path.basename(pat), "")
        for f in sorted(glob.glob(os.path.join(sdir, pat.replace("{locale}", "*")))):
            name = os.path.basename(f); loc = name[len(pre):len(name) - len(suf)]
            try: tables[loc] = json.load(open(f, encoding="utf-8"))
            except Exception as e: probs.append(f"ERROR activity {aid}: {os.path.relpath(f, sdir)}: {e}")
        a["strings"] = tables
        items.append(a)
    parts = {}   # activities/_parts/<name>.json: part definitions a spec reuses with "use" (docs/INTERACTIVE.md §12.8)
    for f in sorted(glob.glob(os.path.join(sdir, "activities", "_parts", "*.json"))):
        try: parts[os.path.basename(f)[:-5]] = json.load(open(f, encoding="utf-8"))
        except Exception as e: probs.append(f"ERROR activities/_parts/{os.path.basename(f)}: {e}")
    return {"format": reg.get("format"), "items": items, **({"parts": parts} if parts else {})}, probs

def fallback_media(reg):
    """the pictures the activities show when they cannot run (they need no exercises of their own)"""
    return {(a.get("fallback") or {}).get("media") for a in (reg or {}).get("items") or [] if isinstance(a, dict) and isinstance(a.get("fallback"), dict)} - {None}

def hash_part(reg):
    """what of the activities goes into pack.version: each bundle's sha256, its strings and its settings"""
    h = {a.get("id"): {k: v for k, v in a.items() if k not in ("html", "wasm", "python", "h5p")} for a in (reg or {}).get("items") or [] if isinstance(a, dict)}
    if isinstance(reg, dict) and reg.get("parts"): h["_parts"] = reg["parts"]   # activities/_parts (§12.8): a changed part is a new version
    return h


# ---------------- media (docs/VISUAL.md — noema.media/v1) ----------------
# Licences. noema-academy is a PERSONAL study app: any picture may be used as long as its source is recorded
# (url + credit + licence text). Openly licensed pictures ("open") can also be shared/published freely;
# the others ("restricted": NC, ND, all rights reserved, unknown) are marked so the app warns before a pack
# containing them is published or shared (docs/VISUAL.md §6).
OPEN_LICENSES = ['own', 'CC0', 'Public domain', 'PDM', 'CC BY', 'CC BY-SA', 'Apache-2.0', 'MIT', 'BSD', 'OGL', 'U.S. Government work', 'NASA', 'Etalab']
ALLOWED_LICENSES = OPEN_LICENSES          # backwards-compatible name
ORIGINS = {'drawn': 'drawn for noema-academy (svgkit / by hand)', 'plot': 'function graph generated by svgkit.Plot', 'source': 'extracted from the subject’s own sources', 'web': 'found online (source url + credit required)'}
def license_open(lic):
    import re
    l = (lic or '').strip().lower()
    toks = set(re.split(r'[\s\-_/]+', l))
    return any(l.startswith(a.lower()) for a in OPEN_LICENSES) and not toks & {'nc', 'nd', 'noncommercial', 'noderivatives'}
license_ok = license_open                 # backwards-compatible name

MIME = {'.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp'}

def image_size(path):
    """(w, h) of an svg/png/jpeg/webp file, or None — stdlib only."""
    import re, struct
    ext = os.path.splitext(path)[1].lower()
    data = open(path, 'rb').read()
    try:
        if ext == '.svg':
            t = data[:4000].decode('utf-8', 'ignore')
            m = re.search(r'viewBox\s*=\s*"\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"', t)
            if m: return float(m.group(1)), float(m.group(2))
            mw, mh = re.search(r'\bwidth\s*=\s*"([\d.]+)', t), re.search(r'\bheight\s*=\s*"([\d.]+)', t)
            return (float(mw.group(1)), float(mh.group(1))) if mw and mh else None
        if ext == '.png': return struct.unpack('>II', data[16:24])
        if ext == '.webp':
            if data[12:16] == b'VP8X': return 1 + int.from_bytes(data[24:27], 'little'), 1 + int.from_bytes(data[27:30], 'little')
            if data[12:16] == b'VP8L': b = data[21:25]; v = int.from_bytes(b, 'little'); return (v & 0x3FFF) + 1, ((v >> 14) & 0x3FFF) + 1
            if data[12:16] == b'VP8 ': return struct.unpack('<HH', data[26:30])[0] & 0x3FFF, struct.unpack('<HH', data[26:30])[1] & 0x3FFF
        if ext in ('.jpg', '.jpeg'):
            i = 2
            while i < len(data):
                if data[i] != 0xFF: i += 1; continue
                mk = data[i + 1]
                if mk in (0xC0, 0xC1, 0xC2): h, w = struct.unpack('>HH', data[i + 5:i + 9]); return w, h
                i += 2 + struct.unpack('>H', data[i + 2:i + 4])[0]
    except Exception: return None
    return None

# what the checks of a picture read besides its size and regions (Q5d: src/features/content/domain/visual.ts)
PICTURE_FIELDS = ('origin', 'layout', 'layoutWhy', 'derivedFrom', 'derivedWhy', 'credit', 'license', 'axes', 'sha')

def load_media(sdir, embed=True, stills=()):
    """Return ({id: item}, report). Items carry mime, w, h and (embed=True) a data: URI.
    stills: the ids of the activities' still pictures (fallback_media): one registered with origin "own" (a license value,
    not an origin) is read as "drawn", with a warning."""
    reg = rj(os.path.join(sdir, 'media', 'media.json'), {'format': 'noema.media/v1', 'items': []})
    out, report = {}, []
    if reg.get('format') != 'noema.media/v1': report.append('ERROR media.json: format must be "noema.media/v1"')
    for it in reg.get('items', []):
        mid = it.get('id', '?'); f = os.path.join(sdir, 'media', it.get('file', ''))
        if mid in out: report.append(f'ERROR media {mid}: duplicate id'); continue
        if it.get('fetch') == 'app' and not it.get('file'):
            # a web picture the noema-academy app downloads itself when the pack is imported (used when the
            # builder's sandbox has no internet, e.g. "Create with Claude" inside the app): url + size, no file
            bad = [k for k in ('url', 'retrieved', 'alt', 'credit', 'license') if not str(it.get(k, '')).strip()]
            if it.get('origin') != 'web': bad.append('origin "web"')
            if not (isinstance(it.get('w'), (int, float)) and isinstance(it.get('h'), (int, float)) and it['w'] > 0 and it['h'] > 0): bad.append('w and h (pixels)')
            if bad: report.append(f'ERROR media {mid}: a "fetch": "app" picture needs ' + ', '.join(bad)); continue
            if max(it['w'], it['h']) < 800 and not it.get('lowResOk'): report.append(f'ERROR media {mid}: {it["w"]:g}×{it["h"]:g} px is too small (≥ 800 px on the long side)')
            ext = os.path.splitext(it['url'].split('?')[0])[1].lower()
            item = dict(it, mime=it.get('mime') or MIME.get(ext, 'image/jpeg'), origin='web')
            if not license_open(it.get('license')): item['restricted'] = True
            out[mid] = item; continue
        if not os.path.isfile(f): report.append(f'ERROR media {mid}: file {it.get("file")} not found'); continue
        ext = os.path.splitext(f)[1].lower()
        if ext not in MIME: report.append(f'ERROR media {mid}: unsupported file type {ext}'); continue
        for k in ('alt', 'credit', 'license'):
            if not str(it.get(k, '')).strip(): report.append(f'ERROR media {mid}: missing {k}')
        size = os.path.getsize(f)
        if ext != '.svg' and size > 600_000: report.append(f'WARN media {mid}: {size // 1024} KB (keep rasters ≤ 600 KB: crop / JPEG quality 85)')
        wh = (it.get('w'), it.get('h')) if it.get('w') and it.get('h') else image_size(f)
        if not wh: report.append(f'ERROR media {mid}: cannot detect the image size — add "w" and "h"'); continue
        # provenance + quality (docs/VISUAL.md §6)
        origin = it.get('origin') or ('drawn' if ext == '.svg' else None)
        if origin == 'own' and mid in stills:
            report.append(f'WARN media {mid}: origin "own" is read as "drawn" (an activity\'s still picture you made: origin "drawn", or "plot" '
                          f'for a graph as activity_new.py writes it; "own" is a value of license) — write "origin": "drawn" in media/media.json')
            origin = 'drawn'
        if origin not in ORIGINS:
            hint = (' — "own" is a value of license ("license": "own"), not of origin: a picture you made is origin "drawn" (a diagram) or "plot" (a graph, '
                    'what activity_new.py writes for an activity\'s still)' if origin == 'own' else '')
            report.append(f'ERROR media {mid}: "origin" is {origin!r}; it must be one of ' + ', '.join(f'{k} ({v})' for k, v in sorted(ORIGINS.items())) + hint)
        if origin == 'web':
            for k in ('url', 'retrieved'):
                if not str(it.get(k, '')).strip(): report.append(f'ERROR media {mid}: web picture needs "{k}" (always record where it came from)')
        restricted = not license_open(it.get('license')) and origin in ('web', 'source')
        if ext != '.svg' and max(wh) < 800 and not it.get('lowResOk'):
            report.append(f'ERROR media {mid}: {wh[0]:g}×{wh[1]:g} px is too small (≥ 800 px on the long side, or set "lowResOk": "why it is still sharp enough")')
        item = dict(it, mime=MIME[ext], w=wh[0], h=wh[1], origin=origin)
        if restricted: item['restricted'] = True        # personal use only → the app warns before sharing/publishing
        item.pop('file', None)
        raw = open(f, 'rb').read()
        item['sha'] = hashlib.sha256(raw).hexdigest()[:16]
        if embed: item['data'] = f'data:{MIME[ext]};base64,' + base64.b64encode(raw).decode('ascii')
        # the picture in another language (its words drawn inside: labels, a legend): i18n.<locale>.file, the same size, so
        # its regions fit both; the app shows it with that language's chapters
        for loc, L in list((it.get('i18n') or {}).items()):
            if not (isinstance(L, dict) and L.get('file')): continue
            lf = os.path.join(sdir, 'media', L['file']); lext = os.path.splitext(lf)[1].lower()
            if not os.path.isfile(lf): report.append(f'ERROR media {mid}: i18n.{loc}.file {L["file"]} not found'); continue
            if lext not in MIME: report.append(f'ERROR media {mid}: i18n.{loc}.file has an unsupported file type {lext}'); continue
            lwh = image_size(lf)
            if lwh and wh and (abs(lwh[0] / lwh[1] - wh[0] / wh[1]) > 0.01):
                report.append(f'ERROR media {mid}: i18n.{loc}.file is {lwh[0]:g}×{lwh[1]:g}, not the shape of the picture ({wh[0]:g}×{wh[1]:g}): its regions would not fit'); continue
            lraw = open(lf, 'rb').read()
            L2 = {k: v for k, v in L.items() if k != 'file'}
            L2['sha'] = hashlib.sha256(lraw).hexdigest()[:16]
            if embed: L2['data'] = f'data:{MIME[lext]};base64,' + base64.b64encode(lraw).decode('ascii')
            item['i18n'] = {**item['i18n'], loc: L2}
        out[mid] = item
    return out, report

# ---------------- videos, audio and animations (docs/MULTIMEDIA.md, noema.multimedia/v1) ----------------
MULTIMEDIA_FORMAT = 'noema.multimedia/v1'
MM_KINDS = ('youtube', 'vimeo', 'video', 'audio', 'animation')
MM_MIME = {'.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.wav': 'audio/wav',
           '.svg': 'image/svg+xml', '.gif': 'image/gif', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'}
MM_FILES = {'video': ('.mp4', '.webm'), 'audio': ('.mp3', '.m4a', '.ogg', '.oga', '.wav'), 'animation': ('.svg', '.gif', '.webp', '.png', '.mp4', '.webm')}
MM_SIZE = {'video': (4 << 20, 12 << 20), 'audio': (3 << 20, 8 << 20), 'animation': (int(1.5 * (1 << 20)), 4 << 20)}   # (warn, max) bytes of an embedded file
MM_FRAMES_MAX = 40

def youtube_id(u):
    """the 11-character id of a YouTube video in any of its addresses, or None (src/features/content/domain/multimedia.ts youtubeId)"""
    import re
    u = str(u or '').strip()
    if re.fullmatch(r'[\w-]{11}', u): return u
    m = re.search(r'(?:youtu\.be/|youtube(?:-nocookie)?\.com/(?:watch\?(?:[^#]*&)?v=|embed/|shorts/|live/|v/))([\w-]{11})', u)
    return m.group(1) if m else None

def vimeo_id(u):
    import re
    m = re.search(r'vimeo\.com/(?:video/|channels/[\w-]+/|groups/[\w-]+/videos/)?(\d{6,12})(?:[/?#]|$)', str(u or '').strip())
    return m.group(1) if m else None

def _mm_seconds(v):
    import re
    if isinstance(v, (int, float)) and not isinstance(v, bool): return int(v) if v >= 0 else None
    t = str(v or '').strip()
    if re.fullmatch(r'\d+(\.\d+)?s?', t): return int(float(t.rstrip('s')))
    m = re.fullmatch(r'(?:(\d+):)?(\d{1,2}):(\d{2})', t)
    if m: return (int(m.group(1) or 0) * 60 + int(m.group(2))) * 60 + int(m.group(3))
    m = re.fullmatch(r'(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?', t)
    if m and any(m.groups()): return (int(m.group(1) or 0) * 60 + int(m.group(2) or 0)) * 60 + int(m.group(3) or 0)
    return None

def multimedia_version(mm):
    """What of pack.multimedia goes into pack.version: every field of every item (its clip, title, caption, credit…),
    with the embedded files by their hash: data by its sha, each frame's caption and duration with its sha, the poster's content."""
    h = lambda s: hashlib.sha256(s.encode('utf-8')).hexdigest() if isinstance(s, str) else None
    return {k: {x: y for x, y in v.items() if x not in ('data', 'frames', 'poster')}
               | ({'f': [{x: y for x, y in f.items() if x != 'data'} | ({} if f.get('sha') else {'d': h(f.get('data'))}) for f in v['frames']]} if v.get('frames') else {})
               | ({'p': h(v['poster'])} if v.get('poster') else {})
               | ({'d': h(v['data'])} if v.get('data') and not v.get('sha') else {})
            for k, v in mm.items()}

def load_multimedia(sdir, embed=True):
    """media/multimedia.json → ({id: item as built}, report). Videos (youtube, vimeo, a file, a web file), audio and animations
    (a file, or frames: [{file, caption, ms}]); files are embedded as data: URIs (embed=True), with their sha256."""
    import re
    f0 = os.path.join(sdir, 'media', 'multimedia.json')
    if not os.path.exists(f0): return {}, []
    reg = rj(f0, {})
    out, report = {}, []
    if reg.get('format') != MULTIMEDIA_FORMAT: report.append(f'ERROR multimedia.json: format must be "{MULTIMEDIA_FORMAT}"')
    pics = {it.get('id') for it in rj(os.path.join(sdir, 'media', 'media.json'), {'items': []}).get('items', [])}
    def read_file(mid, name, kinds, what):
        fp = os.path.join(sdir, 'media', name or '')
        if not name or not os.path.isfile(fp): report.append(f'ERROR multimedia {mid}: {what} {name!r} not found in media/'); return None
        ext = os.path.splitext(fp)[1].lower()
        if ext not in kinds: report.append(f'ERROR multimedia {mid}: {what} {name}: a {ext or "file without extension"} does not fit (use ' + ', '.join(kinds) + ')'); return None
        raw = open(fp, 'rb').read()
        return {'mime': MM_MIME[ext], 'sha': hashlib.sha256(raw).hexdigest()[:16], 'size': len(raw), **({'data': f'data:{MM_MIME[ext]};base64,' + base64.b64encode(raw).decode('ascii')} if embed else {})}
    for it in reg.get('items', []):
        mid = it.get('id', '?')
        if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,60}', str(mid)): report.append(f'ERROR multimedia {mid}: the id must be lower-case letters, digits and hyphens'); continue
        if mid in out: report.append(f'ERROR multimedia {mid}: duplicate id'); continue
        if mid in pics: report.append(f'ERROR multimedia {mid}: the id of a picture of media.json too (ids are unique across both)'); continue
        kind = it.get('kind')
        if kind not in MM_KINDS: report.append(f'ERROR multimedia {mid}: kind {kind!r} is not one of ' + ', '.join(MM_KINDS)); continue
        for k in ('title', 'alt', 'credit', 'license'):
            if not str(it.get(k, '')).strip(): report.append(f'ERROR multimedia {mid}: missing {k}')
        item = {k: v for k, v in it.items() if k not in ('file', 'frames', 'poster')}
        for k in ('start', 'end'):
            if k in it:
                v = _mm_seconds(it[k])
                if v is None: report.append(f'ERROR multimedia {mid}: {k} {it[k]!r} is not a time (seconds, "1:30" or "1m30s")')
                else: item[k] = v
        if kind in ('youtube', 'vimeo'):
            vid = youtube_id(it.get('yt') or it.get('url')) if kind == 'youtube' else vimeo_id(it.get('url'))
            if not vid: report.append(f'ERROR multimedia {mid}: url is not the address of a {"YouTube" if kind == "youtube" else "Vimeo"} video'); continue
            item['yt' if kind == 'youtube' else 'vimeo'] = vid
            if kind == 'youtube' and 'start' not in item:
                m = re.search(r'[?&#](?:t|start)=([\dhms:.]+)', str(it.get('url', '')))
                if m and _mm_seconds(m.group(1)): item['start'] = _mm_seconds(m.group(1))
            if not str(it.get('url', '')).startswith('http'): item['url'] = (f'https://www.youtube.com/watch?v={vid}' if kind == 'youtube' else f'https://vimeo.com/{vid}')
            if not str(it.get('retrieved', '')).strip(): report.append(f'WARN multimedia {mid}: no "retrieved" (the day you watched it)')
        elif it.get('frames'):
            if kind != 'animation': report.append(f'ERROR multimedia {mid}: frames are for an animation'); continue
            fr = []
            for k, F in enumerate(it['frames']):
                F = F if isinstance(F, dict) else {'file': F}
                got = read_file(mid, F.get('file'), ('.svg', '.png', '.jpg', '.jpeg', '.webp'), f'frame {k + 1}')
                if not got: continue
                fr.append({**{x: y for x, y in F.items() if x != 'file'}, **got})
            if not 2 <= len(fr) <= MM_FRAMES_MAX: report.append(f'ERROR multimedia {mid}: an animation of frames has 2–{MM_FRAMES_MAX} frames')
            if sum(x['size'] for x in fr) > MM_SIZE['animation'][1]: report.append(f'ERROR multimedia {mid}: its frames are {sum(x["size"] for x in fr) >> 10} KB (≤ {MM_SIZE["animation"][1] >> 20} MB: draw them as SVG)')
            for x in fr: x.pop('size', None)
            item['frames'] = fr
        elif it.get('file'):
            got = read_file(mid, it['file'], MM_FILES.get(kind, ()), 'file')
            if not got: continue
            warn, mx = MM_SIZE[kind]
            if got['size'] > mx: report.append(f'ERROR multimedia {mid}: {got["size"] >> 10} KB is too big to travel in the pack (≤ {mx >> 20} MB): put it on the web (stream) or on YouTube'); continue
            if got['size'] > warn: report.append(f'WARN multimedia {mid}: {got["size"] >> 10} KB (keep a {kind} ≤ {warn >> 10} KB: shorten it, lower the resolution or the bit rate)')
            got.pop('size'); item.update(got)
        elif kind in ('video', 'audio') and str(it.get('stream', '')).startswith('https://'):
            if not str(it.get('url', '')).strip(): report.append(f'ERROR multimedia {mid}: a web file needs "url" (the page it comes from) and "retrieved"')
        else:
            report.append(f'ERROR multimedia {mid}: a {kind} needs its file' + (' or frames' if kind == 'animation' else ' (file) or its https address (stream)')); continue
        if it.get('poster'):
            got = read_file(mid, it['poster'], ('.svg', '.png', '.jpg', '.jpeg', '.webp'), 'poster')
            if got: item['poster'] = got.get('data', '')
        if it.get('origin') == 'web' and not (str(it.get('url', '')).strip() and str(it.get('retrieved', '')).strip()):
            report.append(f'ERROR multimedia {mid}: a web file needs "url" and "retrieved" (always record where it came from)')
        if not license_open(it.get('license')) and kind not in ('youtube', 'vimeo') and it.get('origin') in ('web', 'source'): item['restricted'] = True
        out[mid] = item
    return out, report

# ---------------- source files packaged with the pack (docs/SOURCES.md §3) ----------------
SOURCE_FILE_MAX = 2 * 1024 * 1024 * 1024  # a practical limit (the cloud stores big files in parts, so no 50 MB limit any more)
def _mime(fn):
    import mimetypes
    ext = os.path.splitext(fn)[1].lower()
    extra = {'.md': 'text/markdown', '.epub': 'application/epub+zip', '.ipynb': 'application/x-ipynb+json', '.heic': 'image/heic', '.heif': 'image/heif', '.eml': 'message/rfc822',
             '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
             '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.odt': 'application/vnd.oasis.opendocument.text', '.webp': 'image/webp'}
    return extra.get(ext) or mimetypes.guess_type(fn)[0] or 'application/octet-stream'

def pdf_page_count(path):
    """Number of pages of a PDF (pdfinfo, pypdf or PyMuPDF), or None."""
    import subprocess, re
    try:
        out = subprocess.run(['pdfinfo', path], capture_output=True, text=True, timeout=60).stdout
        m = re.search(r'^Pages:\s+(\d+)', out, re.M)
        if m: return int(m.group(1))
    except Exception: pass
    try:
        from pypdf import PdfReader; return len(PdfReader(path).pages)
    except Exception: pass
    try:
        try: import pymupdf as fitz
        except ImportError: import fitz
        return fitz.open(path).page_count
    except Exception: return None

def _first_page(txt):
    import re
    m = re.search(r'(?:σελ\.?|σσ\.|σ\.|pp?\.|pages?|S\.)\s*(\d{1,5})', str(txt or ''), re.I) or re.match(r'\s*(\d{1,5})\b', str(txt or ''))
    return int(m.group(1)) if m else None

def package_sources(sdir, sources, chapters, base_ids=()):
    """Check the original files of the sources and describe them for the pack.
    Every source with a local "file" (sources/<name>) must have that file in SDIR/sources/ (any size); every file in
    SDIR/sources/ must belong to a source (so nothing the learner gave is left out — a split PDF = one source per part).
    Returns (sources_json, files, errors, warnings); files = [(source_id, abs_path, 'sources/<name>')].
    base_ids: sources of the previous version (unpacked from a .json without files) — their file is already in the
    learner's account, so a missing file there is only a warning."""
    import copy, hashlib as H
    out = copy.deepcopy(sources or {'sources': [], 'chapters': {}, 'patches': {}})
    errs, warns, files = [], [], []
    sdir_src = os.path.join(sdir, 'sources')
    used_paths = set(); ids = set()
    cited = {}
    for c in chapters:
        for r in c.get('sources') or []:
            if isinstance(r, dict) and r.get('id'): cited.setdefault(r['id'], []).append((c['id'], r.get('pages', '')))
        if c.get('src'): cited.setdefault(c['src'], []).append((c['id'], ''))
    for s in out.get('sources', []):
        sid = s.get('id'); ids.add(sid)
        if not sid: errs.append('ERROR sources.json: a source without "id"'); continue
        f = str(s.get('file') or '').strip()
        if not f or f.startswith(('http://', 'https://')):
            for k in ('size', 'sha256', 'fileName', 'mime', 'pageCount'): s.pop(k, None)
            continue
        rel = f.replace('\\', '/').lstrip('./')
        if not rel.startswith('sources/') or '..' in rel.split('/'):
            if sid in base_ids:
                warns.append(f'WARN source {sid}: "file" {f} is kept from the previous version (the learner already has it)'); [s.pop(k, None) for k in ('size', 'sha256')]; continue
            errs.append(f'ERROR source {sid}: "file" must be "sources/<file name>" (the file inside {os.path.basename(sdir)}/sources/), not "{f}"'); continue
        p = os.path.join(sdir, *rel.split('/'))
        if not os.path.isfile(p):
            if sid in base_ids:
                warns.append(f'WARN source {sid}: {rel} is not in the folder — kept from the previous version (the learner already has it)')
                for k in ('size', 'sha256'): s.pop(k, None)
            else:
                errs.append(f'ERROR source {sid}: its file {rel} is missing — copy the original (or the split part) into {os.path.basename(sdir)}/sources/')
            continue
        size = os.path.getsize(p)
        if size > SOURCE_FILE_MAX: errs.append(f'ERROR source {sid}: {rel} is {size // 1048576} MB — over 2 GB is too big for a browser to keep: split it with scripts/split_pdf.py'); continue
        if size == 0: errs.append(f'ERROR source {sid}: {rel} is empty'); continue
        h = H.sha256()
        with open(p, 'rb') as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b''): h.update(chunk)
        s['file'] = rel; s['fileName'] = s.get('fileName') or os.path.basename(rel); s['size'] = size; s['sha256'] = h.hexdigest(); s['mime'] = _mime(rel)
        used_paths.add(os.path.normcase(os.path.abspath(p))); files.append((sid, p, rel))
        if rel.lower().endswith('.pdf'):
            n = pdf_page_count(p)
            if n:
                s['pageCount'] = n
                first = int(s.get('firstPage') or 1)
                for ch, pg in cited.get(sid, []):
                    fp = _first_page(pg)
                    if fp is not None and not (first <= fp <= first + n - 1):
                        warns.append(f'WARN {ch}: cites {sid} "{pg}" but {rel} has pages {first}–{first + n - 1}' + (' (set "firstPage" on a split part: the page number your citations use for its first page)' if first == 1 else ''))
        if sid not in cited: warns.append(f'WARN source {sid}: no chapter uses it (add it to the chapters\' "sources")')
    if os.path.isdir(sdir_src):
        for root, _, fns in os.walk(sdir_src):
            for fn in fns:
                if fn.startswith('.'): continue
                p = os.path.normcase(os.path.abspath(os.path.join(root, fn)))
                if p not in used_paths:
                    errs.append(f'ERROR {os.path.relpath(os.path.join(root, fn), sdir).replace(os.sep, "/")}: no source in sources.json points to this file — every file the learner gave (or each part of a split PDF) needs its own source with "file": "sources/{fn}"; remove files that are not sources (e.g. the unsplit original when you use its parts)')
    for ch, src in (out.get('chapters') or {}).items():
        if src not in ids: errs.append(f'ERROR sources.json: chapter {ch} → unknown source "{src}"')
    for c in chapters:
        for r in c.get('sources') or []:
            if isinstance(r, dict) and r.get('id') and r['id'] not in ids: errs.append(f'ERROR {c["id"]}: "sources" names unknown source "{r["id"]}"')
    return out, files, errs, warns

def write_bundle(path, pack, files, extra=None):
    """The package the app imports: a zip with pack.json + sources/<file> for every packaged source file
    (+ extra: {"translations/<locale>.json": object} — the translations in their own files; {"activities/<id>/item.h5p": bytes} — the
    .h5p file of an h5p@1 activity, which travels beside the pack, stored as it is)."""
    import zipfile
    os.makedirs(os.path.dirname(os.path.abspath(path)) or '.', exist_ok=True)
    tmp = path + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('pack.json', json.dumps(pack, ensure_ascii=False, separators=(',', ':')))
        for name, obj in (extra or {}).items():
            if isinstance(obj, (bytes, bytearray)): z.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), bytes(obj), compress_type=zipfile.ZIP_STORED)
            else: z.writestr(name, json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
        for sid, p, rel in files:
            # PDFs / pictures / media are already compressed: store them (fast, no size gain lost)
            comp = zipfile.ZIP_STORED if os.path.splitext(rel)[1].lower() in ('.pdf', '.png', '.jpg', '.jpeg', '.webp', '.zip', '.mp4', '.mp3', '.m4a', '.docx', '.pptx', '.xlsx', '.epub', '.heic') else zipfile.ZIP_DEFLATED
            z.write(p, rel, compress_type=comp)
    os.replace(tmp, path)
