#!/usr/bin/env python3
"""Which content flow am I in, which step comes next, and did it pass? (docs/PIPELINES.md)
  python3 pipeline.py flows                                   every flow (tools/pipelines/<id>.json) and when it applies
  python3 pipeline.py detect [--sources N] [--topics N] [--goal] [--step] [--queue] [--grow] [--extend] [--bridge] [--translate] [--corpus]
                             [--import] [--lang-task] [--new-language]          → the flow for what the learner gave and asked
  python3 pipeline.py start FLOW DIR [--course C] [--lang L] [--locale X] [--handoff stops|subagents|off] [--model M]
                                                              write DIR/run.json (DIR = the subject folder, or the course folder
                                                              of a language flow). --handoff (docs/PIPELINES.md §3b): stops =
                                                              stop between model segments (Claude Desktop / claude.ai, the
                                                              default), subagents = hand each step to the plugin's pinned
                                                              subagent (Claude Code), off = one model throughout
  python3 pipeline.py segments DIR|FLOW                       the flow's model segments (Opus / Sonnet) and their steps
  python3 pipeline.py handoff DIR                             the end of a segment: zip DIR into <DIR>.handoff.zip and print the
                                                              arguments of noema_pipeline action "handoff"
  python3 pipeline.py resume DIR --segment N [--model M]      in the new chat, after noema_pipeline "resume": go on with segment N
  python3 pipeline.py status DIR                              every step: todo / done / stale / failed / planned
  python3 pipeline.py next DIR                                the next step: what to do, the doc, how it is checked
  python3 pipeline.py check DIR STEP [--same ID,ID]           run the step's check; on success record the hash of every entity
                                                              it saw (section, exercise, card, pitfall, playbook, map point,
                                                              concept, each translation of them): a later change makes stale
                                                              only what changed — status/next name it, the rest stays done.
                                                              translate and review pass only once each changed
                                                              entity is redone (--same: ids the change does not touch)
  python3 pipeline.py done DIR STEP [--note "…"]              record a connector call (mcp) or a judgement (manual)
  python3 pipeline.py card STEP                               the step's rules card: every must / never rule of its docs, quoted
  python3 pipeline.py defer DIR upload --note "why"           the upload failed (network): record it as waiting and go on
                                                              with the rest of the flow — it is retried at the end
  python3 pipeline.py pending ROOT                            every subject under ROOT (e.g. work) whose upload still waits,
                                                              with what to upload: retry them all together at the end
The upload is the last step and never a prerequisite: translations, bridges and the checks are all made locally first.
Exit code 1 when a check fails or a strict step is missing (a deferred upload counts as missing until it is done). The steps are tools/pipelines/steps.json."""
import glob, hashlib, json, os, subprocess, sys, tempfile, datetime
for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception: pass
HERE = os.path.dirname(os.path.abspath(__file__))
PIPES = os.path.join(HERE, "pipelines")
ROOT = os.path.dirname(HERE) if os.path.basename(HERE) == "tools" else HERE
sys.path.insert(0, HERE)

def rj(p, d=None):
    try: return json.load(open(p, encoding="utf-8"))
    except Exception: return d

def rules_cards():
    """the rules cards of the steps (references/cards.json in the skill, built by tools/build.py from docs/audits' register): {} in the repo"""
    f = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "references", "cards.json")
    return rj(f) if os.path.exists(f) else {}
def steps(): return rj(os.path.join(PIPES, "steps.json"))["steps"]
def flows(): return {f["id"]: f for f in (rj(p) for p in sorted(glob.glob(os.path.join(PIPES, "*.json")))) if f and f.get("format") == "noema.pipeline/v1"}

def find(name):
    for d in (HERE, os.path.join(ROOT, "tools"), os.path.join(ROOT, "skill", "noema-pack-builder", "scripts")):
        if os.path.exists(os.path.join(d, name)): return os.path.join(d, name)
    return None

def detect(a):
    """The flow, from facts about the request (not from wording). Order matters: the most specific first."""
    n = lambda k: int(a[a.index(k) + 1]) if k in a else 0
    if "--new-language" in a: return "L2", "a whole new language for a course"
    if "--lang-task" in a: return "L1", "a task of an existing language course"
    if "--import" in a: return "8", "the learner brings a Roadmap file or a pack"
    if "--corpus" in a: return "10", "ONE Roadmap over a corpus of indexed sources, its coverage proven page by page"
    if "--bridge" in a: return "6", "language help for an existing pack"
    if "--translate" in a: return "7", "a translation of an existing pack"
    if "--grow" in a: return "9", "new material for a Roadmap that exists: a new part, joined to its steps"
    if "--extend" in a: return "5", "new material for a subject that exists"
    if "--step" in a: return "2", "a Roadmap step handed over by noema_curriculum_task"
    if "--queue" in a: return "3", "a Roadmap whose steps need chapter plans"
    if "--goal" in a and not n("--sources"): return "1b", "a goal and no sources"
    if n("--topics") > 1: return "1", "several topics building on each other: a Roadmap"
    if n("--sources") or "--goal" in a: return "4", "material that fits one subject"
    return None, "say what the learner gave: --sources N --topics N, --goal, --step, --grow, --extend, --bridge, --translate, --import, --corpus, --lang-task, --new-language"

def now(): return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()

def subject_id(d): return (rj(os.path.join(d, "subject.json")) or {}).get("id", "")

# ── model handoff (docs/PIPELINES.md §3b): the flow's steps grouped into runs of one model; the same grouping as the connector's
# segmentsOf (src/connector/services/handoff.ts). A step that needs no particular model (tier none / any) joins the segment it
# stands in, so it never causes a stop.
MODEL_NAME = {"opus": "Claude Opus 5.5", "sonnet": "Claude Sonnet 5.5"}
MODEL_ID = {"opus": "claude-opus-5-5", "sonnet": "claude-sonnet-5-5"}   # what /model takes in Claude Code

def in_claude_code():
    """Claude Code sets CLAUDECODE=1 in the shell of its Bash tool: there the model is switched in the same session (/model)."""
    return os.environ.get("CLAUDECODE") == "1" or bool(os.environ.get("CLAUDE_CODE_ENTRYPOINT"))

def tell_user(tier, why, cont, chat=""):
    """The words the agent must give the user when the model has to change: that they must switch, the suggested model and how.
    Printed by start, next and resume, so no stop is ever silent about the model. chat = what to do in the new chat outside
    Claude Code (where picking another model opens one)."""
    name, mid = MODEL_NAME[tier], MODEL_ID[tier]
    how = (f"type  /model {mid}  here (or pick {name} in the model menu) — this same session goes on with it — then write: {cont}"
           if in_claude_code() else
           f"pick {name} in the model menu (that opens a new chat) and there {chat or 'ask me again for the same thing'}")
    return ("\n>>> TELL THE USER NOW — in these words, as your whole reply, then end your turn (start no step of the next part):\n"
            f"    “⏸ You need to change the model. Suggested model: {name} ({mid}). {why} Please {how}.”\n")

def tier_of(st): return st.get("tier") if st.get("tier") in ("opus", "sonnet") else None

SNAP_PART = 45 * 2**20   # the private bucket takes ≤ 50 MiB per object (cloud/supabase.sql §6)
SNAP_SIBLINGS = ("_phenomena", "_typology")   # a language run's shared workspace beside work/lang/<course> (language builder §2)

def snapshot(d):
    """DIR → (DIR.handoff.zip, [the parts to upload], the folder to unzip in): DIR and the shared language workspace beside it,
    entries relative to DIR's parent; split in parts of ≤ 45 MiB when bigger."""
    import zipfile
    d = os.path.abspath(d).rstrip(os.sep); parent = os.path.dirname(d); z = d + ".handoff.zip"
    for old in glob.glob(z + ".p[0-9][0-9]"): os.remove(old)
    roots = [d] + [os.path.join(parent, x) for x in SNAP_SIBLINGS if os.path.isdir(os.path.join(parent, x))]
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        for r in roots:
            for dp, dn, fs in os.walk(r):
                dn[:] = [x for x in dn if x not in ("build", "__pycache__", "node_modules")]
                for f in fs:
                    full = os.path.join(dp, f)
                    if not full.endswith(".handoff.zip"): zf.write(full, os.path.relpath(full, parent))
    if os.path.getsize(z) <= SNAP_PART: return z, [z], parent
    parts = []
    with open(z, "rb") as fh:
        while True:
            b = fh.read(SNAP_PART)
            if not b: break
            p = f"{z}.p{len(parts) + 1:02d}"; open(p, "wb").write(b); parts.append(p)
    return z, parts, parent

def segments(flow):
    S = steps(); out = []; lead = []
    for sid in flows()[flow]["steps"]:
        t = tier_of(S[sid])
        if t is None:
            (out[-1]["steps"] if out else lead).append(sid)
        elif out and out[-1]["tier"] == t: out[-1]["steps"].append(sid)
        else: out.append({"tier": t, "steps": (lead + [sid]) if not out else [sid]}); lead = [] if len(out) == 1 else lead
    if not out: out.append({"tier": "opus", "steps": lead})
    return [{"n": i + 1, **g} for i, g in enumerate(out)]

def segment_of(flow, sid):
    for g in segments(flow):
        if sid in g["steps"]: return g["n"]
    return 1

def tier_of_model(m):
    m = (m or "").lower()
    return "opus" if "opus" in m else "sonnet" if "sonnet" in m else None

def produced(d, st, run):
    """The files a step produced (its 'produces' templates; {ch} and {locale} = every chapter / locale)."""
    out = []
    for t in st.get("produces", []):
        pat = t.replace("{ch}", "*").replace("{locale}", "*").replace("{id}", subject_id(d) or "*")
        out += sorted(glob.glob(os.path.join(d, pat)))
    return out

def hashes(files): return {os.path.basename(os.path.dirname(f)) + "/" + os.path.basename(f): hashlib.sha256(open(f, "rb").read()).hexdigest()[:16] for f in files}

# ── what a step saw: every entity of the subject folder, hashed one by one ───────────────────────────────────────────────
# A check records the hash of every section, exercise, flashcard, pitfall, playbook, map point and concept (by id) and of each
# translated one; later only what changed since is stale — for that step and the steps after it, never the untouched rest.
FAMILIES = ("subject.json", "map/", "chapters/", "review/", "glossary.json", "ontology.json", "translations/", "media/media.json", "media/multimedia.json", "activities/activities.json")
LISTS = ("sections", "exercises", "debug", "flashcards", "pitfalls", "points", "concepts", "known", "learnables", "sourceQuestions", "entries", "nodes", "relations")

TERM_LIST = ("id", "kind", "term", "aliases", "concepts", "expansion", "parts", "domain")

def _h(x): return hashlib.sha256(json.dumps(x, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:16]

def entities(d):
    """{"chapters/ch03#ch03-e004": hash, "translations/el/ch03#ch03-s02": hash, "map/ch03#concepts:current": hash, "chapters/ch03#flashcards[2]": …,
    "chapters/ch03#": the rest of the file, "subject.json#": …}"""
    out = {}
    for f in ["subject.json", "media/media.json", "media/multimedia.json", "activities/activities.json", "glossary.json", "ontology.json"] + [os.path.relpath(x, d) for x in sorted(
            glob.glob(os.path.join(d, "map", "ch*.json")) + glob.glob(os.path.join(d, "chapters", "ch*.json"))
            + glob.glob(os.path.join(d, "review", "ch*.json")) + glob.glob(os.path.join(d, "translations", "*", "ch*.json"))
            + glob.glob(os.path.join(d, "translations", "*", "glossary.json")))]:
        full = os.path.join(d, f)
        if not os.path.isfile(full): continue
        base = f[:-5] if f.endswith(".json") else f
        x = rj(full)
        if not isinstance(x, dict): out[base + "#"] = hashlib.sha256(open(full, "rb").read()).hexdigest()[:16]; continue
        rest = {}
        for k, v in x.items():
            if k in LISTS and isinstance(v, list) and not f.startswith(("subject", "media", "activities")):
                for i, e in enumerate(v):
                    eid = e.get("id") if isinstance(e, dict) and isinstance(e.get("id"), str) else None
                    key = (eid if k in ("sections", "exercises", "debug") and eid else (f"{k}:{eid}" if eid else f"{k}[{i}]"))
                    if f == "glossary.json" and k == "entries" and isinstance(e, dict):
                        # the term list (step ontology, Opus) apart from the cards' words (step glossary, Sonnet): writing the
                        # words never re-opens the term list (docs/PIPELINES.md §3b)
                        out[f"{base}#{key}"] = _h({**{x: e.get(x) for x in TERM_LIST}, "parts": [{y: q.get(y) for y in ("part", "stands", "ref")} for q in e.get("parts") or [] if isinstance(q, dict)]})
                        out[f"{base}#words:{eid or i}"] = _h({**{x: v for x, v in e.items() if x not in TERM_LIST}, "parts": [q.get("what") for q in e.get("parts") or [] if isinstance(q, dict)]}); continue
                    out[f"{base}#{key}"] = _h(e)
            else: rest[k] = v
        out[base + "#"] = _h(rest)
    return out

def families_upto(flow, sid):
    """the folders a step depends on: what it and the steps before it in the flow produce (+ subject.json, always)"""
    S = steps(); fl = flows()[flow]["steps"]; fam = {"subject.json"}
    for x in fl[:fl.index(sid) + 1]:
        for t in S[x].get("produces") or []:
            fam.add(t.split("{")[0] if "{" in t else t)
    return tuple(f for f in FAMILIES if any(f.startswith(g) or g.startswith(f) for g in fam))

def changed_since(d, run, sid, now_=None):
    """the entities changed, removed or added (in the step's folders) since the step was checked: [] when it saw everything as it is"""
    seen = (run["steps"].get(sid) or {}).get("seen")
    if seen is None: return None
    fam = families_upto(run["flow"], sid); cur = now_ if now_ is not None else entities(d)
    mine = lambda k: (k.startswith(fam) or k.split("#")[0] + ".json" in fam) and not (sid == "ontology" and k.startswith("glossary#words:"))
    keys = sorted({k for k in list(seen) + list(cur) if mine(k)})
    return [k for k in keys if seen.get(k) != cur.get(k)]

def scope(keys, limit=12):
    """["chapters/ch03#ch03-e004", …] → "ch03: ch03-e004, ch03-s02 · translations/el ch03: …" (what to redo, by file)"""
    by = {}
    for k in keys:
        f, _, e = k.partition("#"); by.setdefault(f, []).append(e or "(the rest of the file)")
    parts = [f"{f}: " + ", ".join(v[:limit]) + (f" … +{len(v) - limit}" if len(v) > limit else "") for f, v in by.items()]
    return " · ".join(parts)

def vars_(d, run):
    v = dict(run.get("vars") or {}); v.setdefault("course", d); v.setdefault("lang", ""); v.setdefault("locale", "en")
    v["lt"] = os.path.dirname(find("validate_lang.py") or os.path.join(HERE, "validate_lang.py")); v["root"] = ROOT
    return v

def chapters_of(d, sub):
    return {os.path.basename(f)[:-5]: f for f in sorted(glob.glob(os.path.join(d, sub, "ch*.json")))}

def local_check(kind, d, run):
    """→ (ok, lines). The checks pipeline.py runs itself, with the same code as make_pack.py and the app (the quality rules of
    src/features/content, through noema_core.py)."""
    import noema_core
    # the switches of the rules pack.glossary and pack.games / pack.engines (src/features/content/domain/switches.ts
    # RULE_SWITCHES): a paused rule's step passes, its issues listed as [paused]
    rule_on = lambda k: (noema_core.call("rules.switches") or {}).get(k, True) is not False
    PAUSE = lambda k, rule: f"[paused] rule {rule} is switched off for now (RULE_SWITCHES.{k} = false in src/features/content/domain/switches.ts): its issues below do not fail this step"
    check_quality = lambda ch, feats, place=None: [(x["level"], x["rule"], x["msg"]) for x in noema_core.check_quality(ch, {"features": {f: True for f in feats}}, place)]
    L = []
    if kind == "run": return True, ["run.json is here"]
    if kind == "subject":
        s = rj(os.path.join(d, "subject.json"))
        if not s: return False, ["no subject.json: run start_subject.py"]
        if int((s.get("authoring") or {}).get("rules", 0)) < 2: return False, ["subject.json authoring.rules must be >= 2 (start_subject.py writes 3)"]
        return True, [f"subject.json with authoring.rules {(s.get('authoring') or {}).get('rules')}"]
    if kind == "map":
        maps = chapters_of(d, "map")
        if not maps: return False, ["no map/chNN.json yet: write the knowledge map of every chapter before its exercises"]
        ok = True
        # Q0 reads the other chapters' concepts: a need may be a concept another chapter introduces (its order is checked
        # when the pack is built)
        order = sorted(maps); slim = {c: {"id": c, "map": {"concepts": (rj(maps[c]) or {}).get("concepts") or []}} for c in order}
        for cid, f in maps.items():
            m = rj(f)
            if m is None: ok = False; L.append(f"{cid}: map/{cid}.json is not valid JSON"); continue
            feats = {k for k, v in ((rj(os.path.join(d, "subject.json")) or {}).get("features") or {}).items() if v}
            rules = int(((rj(os.path.join(d, "subject.json")) or {}).get("authoring") or {}).get("rules", 0))
            # Q0 (rules >= 3): the concept list is part of the map — every concept the chapter introduces (terms, in, def,
            # needs) and every one it uses without introducing it (known); its sections exist only once the chapter is written
            k = order.index(cid); place = {"before": [slim[c] for c in order[:k]], "after": [slim[c] for c in order[k + 1:]]}
            iss = [x for x in check_quality({"id": cid, "map": m, "exercises": [], "sections": []}, feats, place)
                   if x[1] in ("map.present", "map.refs", "map.exhaustive") or (x[1] == "fit.declared" and "unknown value" in x[2])
                   or (rules >= 3 and x[1] == "concept.map" and "is not a section of the chapter" not in x[2])]
            for _, _, msg in iss: L.append(msg)
            ok = ok and not iss
            L.append(f"{cid}: {len(m.get('points') or [])} knowledge points, {len(m.get('learnables') or [])} learnables, {len(m.get('sourceQuestions') or [])} source questions")
        missing = [c for c in chapters_of(d, "chapters") if c not in maps]
        if missing: ok = False; L.append("chapters without a map: " + ", ".join(missing))
        return ok, L
    if kind == "write":
        chs = chapters_of(d, "chapters")
        if not chs: return False, ["no chapters/chNN.json yet"]
        ok = True
        for cid, f in chs.items():
            r = subprocess.run([sys.executable, find("validate.py"), f], capture_output=True, text=True)
            errs = [l for l in r.stdout.splitlines() if l.startswith("ERROR")]
            ok = ok and not errs; L += [f"{cid}: {e}" for e in errs] or [f"{cid}: {r.stdout.splitlines()[0] if r.stdout else 'ok'}"]
        return ok, L
    if kind in ("blind", "review"):
        chs = chapters_of(d, "chapters"); ok = bool(chs)
        if not chs: return False, ["no chapters yet"]
        for cid, f in chs.items():
            c = rj(f) or {}; c["map"] = rj(os.path.join(d, "map", cid + ".json")); c["review"] = rj(os.path.join(d, "review", cid + ".json"))
            iss = [x for x in check_quality(c, set()) if x[1] == "review.done" and (kind == "review" or "blind" in x[2] or "no second-pass" in x[2])]
            for _, _, msg in iss: L.append(msg)
            ok = ok and not iss
        return ok, L or ["every chapter: " + ("blind re-solve recorded, every mismatch fixed" if kind == "blind" else "rubric and blind re-solve done")]
    if kind == "pack":
        with tempfile.TemporaryDirectory() as td:
            r = subprocess.run([sys.executable, find("make_pack.py"), d, td], capture_output=True, text=True)
        tail = (r.stdout + r.stderr).strip().splitlines()[-25:]
        return r.returncode == 0, tail
    if kind == "translations":   # a full translation of every chapter into en, el, ru, de, fr minus the pack's language (the pack rules' languages), or only its Roadmap's (subject.authoring.languages)
        s = rj(os.path.join(d, "subject.json")) or {}; scope = (s.get("authoring") or {}).get("languages"); own = (s.get("language") or "en").split("-")[0].lower()
        need = noema_core.required_locales(s.get("language", "en"), scope)[0]
        chs = sorted(chapters_of(d, "chapters")); ok = bool(chs)
        if not chs: return False, ["no chapters yet"]
        if not need: return True, [f"not needed: the languages of this pack's Roadmap are only its own ({own}) — subject.json authoring.languages"]
        if scope is None and not os.path.isdir(os.path.join(d, "translations")):   # said once, plainly: the default is every language
            L.append(f"subject.json names no languages (authoring.languages), so the pack rules' default holds: every pack is translated into {', '.join(need)} "
                     f"(CONTENT_SPEC.md). If its Roadmap is meant to stay in {own} only, set that once — noema_set_roadmap_languages "
                     f"{{\"translations\": []}} — and put \"authoring\": {{\"languages\": {{\"translations\": []}}}} into subject.json "
                     f"(unpack.py --languages '{{\"translations\": []}}' does it); translate and bridges then pass as not needed")
        for loc in need:
            miss = [c for c in chs if not os.path.exists(os.path.join(d, "translations", loc, c + ".json"))]
            ok = ok and not miss
            L.append(f"{loc}: " + (f"missing {', '.join(miss)} (translations/{loc}/chNN.json)" if miss else f"all {len(chs)} chapters"))
            name = ((s.get("i18n") or {}).get(loc) or {})   # the subject's name in it: its card, title and tagline (subject.json "i18n")
            lack = [k for k in ("title", "appTitle", "description") if s.get(k) and not name.get(k)]
            if os.path.exists(os.path.join(d, "glossary.json")) and ((rj(os.path.join(d, "glossary.json")) or {}).get("entries")) and not os.path.exists(os.path.join(d, "translations", loc, "glossary.json")):
                gl_on = rule_on("glossary"); ok = ok and not gl_on
                L.append(("" if gl_on else "[paused] ") + f"{loc}: the glossary is not translated (translations/{loc}/glossary.json: every card, same ids)")
            if lack: ok = False; L.append(f"{loc}: the subject's name is not translated — {', '.join(lack)} (subject.json \"i18n\": {{\"{loc}\": {{\"title\", \"description\", \"hero\", …}}}})")
        return ok, L + ["each is checked against its chapter by make_pack.py (step checks)"]
    if kind == "bridges":   # every pair (own language and each translation → en, el, ru, ar, de, fr minus the language read), with enough of the content and everyday words
        r = subprocess.run([sys.executable, find("bridge.py"), "require", d], capture_output=True, text=True)
        return r.returncode == 0, (r.stdout + r.stderr).strip().splitlines()[-20:]
    if kind == "ontology":   # the term list and the ontology (the Opus half of Q11): one entry per idea for every term, the map of the field — the cards' texts come in the step glossary
        from noema_lib import load_subject, load_glossary
        meta, _src, chs, rep = load_subject(d)
        if not chs: return False, ["no chapters yet: the term list is made after the chapters and their review"]
        for c in chs:
            m = rj(os.path.join(d, "map", c["id"] + ".json"))
            if m: c["map"] = m
        g, o, gtr, probs = load_glossary(d)
        L += [x for x in probs if x.startswith("ERROR")]
        pack = {"subject": meta, "chapters": chs, **({"glossary": g} if g else {}), **({"ontology": o} if o else {})}
        keep = ("[glossary.present]", "[glossary.coverage]", "[glossary.merge]", "[glossary.notword]", "[glossary.acronyms]", "[ontology.")
        # an acronym part's "what" is a text of the card (next step); its ref or stands is the decision made here
        msgs = [x for x in noema_core.call("glossary.check", pack) if x.startswith(keep) and "say what it is (what, a sentence)" not in x]
        L += msgs   # every one: a step is fixed from the whole list
        ok = not msgs and not probs
        if not ok and not rule_on("glossary"):
            ok = not [x for x in probs if x.startswith("ERROR")]
            L.insert(0, PAUSE("glossary", "pack.glossary (Q11)"))
        elif ok: L.append(f"term list: {len((g or {}).get('entries') or [])} entries, one per idea · ontology.json: {len((o or {}).get('nodes') or [])} broader ideas, {len((o or {}).get('relations') or [])} relations — the cards' texts and drill kits come next (step glossary)")
        return ok, L
    if kind == "glossary":   # the glossary and the acronym appendix, the ontology map (CONTENT_SPEC.md Q11): the rule pack.glossary of the app's own checks
        from noema_lib import load_subject, load_glossary
        meta, _src, chs, rep = load_subject(d)
        if not chs: return False, ["no chapters yet: the glossary is written after the chapters"]
        for c in chs:
            m = rj(os.path.join(d, "map", c["id"] + ".json"))
            if m: c["map"] = m
        g, o, gtr, probs = load_glossary(d)
        L += [x for x in probs if x.startswith("ERROR")]
        pack = {"subject": meta, "chapters": chs, **({"glossary": g} if g else {}), **({"ontology": o} if o else {})}
        msgs = noema_core.call("glossary.check", pack)
        L += msgs   # every one: a step is fixed from the whole list
        ok = not msgs and not probs
        if not ok and not rule_on("glossary"):   # paused: listed, never failing (problems reading the files still fail)
            ok = not [x for x in probs if x.startswith("ERROR")]
            L.insert(0, PAUSE("glossary", "pack.glossary (Q11)"))
        elif ok: L.append(f"glossary.json: {len((g or {}).get('entries') or [])} cards ({sum(1 for e in (g or {}).get('entries') or [] if e.get('kind') == 'acronym')} acronyms) · ontology.json: {len((o or {}).get('nodes') or [])} broader ideas, {len((o or {}).get('relations') or [])} relations")
        return ok, L
    if kind == "activities":   # interactive activities (docs/INTERACTIVE.md): every pack has them (rules pack.games, pack.engines): the lint, then the browser test where Node + Playwright are here
        if not os.path.exists(os.path.join(d, "activities", "activities.json")): return not rule_on("minigames"), ([] if rule_on("minigames") else [PAUSE("minigames", "pack.games / pack.engines")]) + ["no activities: every pack has them — a minigame in every chapter (or map.noGame says why none fits), the other activities on the engine that fits each idea best, varied (>= 5 kinds of engine) and many (>= 2 per chapter, one per 3 sections): python3 scripts/activity_new.py (references/INTERACTIVE.md)"]
        r = subprocess.run([sys.executable, find("activity_lint.py"), d], capture_output=True, text=True)
        L = (r.stdout + r.stderr).strip().splitlines()[-20:]
        if r.returncode != 0: return False, L
        t = subprocess.run([sys.executable, find("activity_test.py"), d], capture_output=True, text=True)
        if t.returncode == 2: return True, L + ["(activity_test.py could not run here: " + ((t.stdout + t.stderr).strip().splitlines() or ["?"])[-1] + " — run it where it can)"]
        return t.returncode == 0, L + (t.stdout + t.stderr).strip().splitlines()[-25:]
    return False, [f"unknown local check {kind}"]

def run_check(d, sid, run):
    st = steps()[sid]; ck = st.get("check") or {}
    if "local" in ck: return local_check(ck["local"], d, run)
    if "run" in ck:
        v = vars_(d, run)
        with tempfile.TemporaryDirectory() as td:
            v["tmp"] = td
            cmd = [x.format(**v) for x in ck["run"]]
            # outside the repository (a skill's sandbox) a repository-only check gives way to the one the skill carries
            if ck.get("fallback") and any(x.endswith((".py", ".js")) and not os.path.exists(x) for x in cmd[1:2]): cmd = [x.format(**v) for x in ck["fallback"]]
            if cmd[0] == "python3": cmd[0] = sys.executable
            try: r = subprocess.run(cmd, capture_output=True, text=True)
            except FileNotFoundError as e: return False, [f"cannot run {' '.join(cmd)}: {e}"]
        return r.returncode == 0, [" ".join(cmd)] + (r.stdout + r.stderr).strip().splitlines()[-20:]
    if "mcp" in ck: return False, [f"a connector step: call {ck['mcp']}, then: pipeline.py done {d} {sid} --note \"…\""]
    if "manual" in ck: return False, [f"a judgement: {ck['manual']} — then: pipeline.py done {d} {sid} --note \"…\""]
    return False, ["this step has no check"]

def load_run(d):
    run = rj(os.path.join(d, "run.json"))
    if not run: sys.exit(f"no run.json in {d}: python3 pipeline.py start FLOW {d}")
    return run

def save_run(d, run): json.dump(run, open(os.path.join(d, "run.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

def states(d, run, why=None):
    """Each step's state. A step checked with its entities ("seen") is stale only when something it depends on (its folders and
    those of the steps before it) changed since — `why` gets those entities, so only they are redone. An older run.json
    without them: a done step whose files changed, and every step after it, becomes stale."""
    S = steps(); out = {}; stale = False; cur = entities(d)
    for sid in flows()[run["flow"]]["steps"]:
        r = run["steps"].get(sid) or {}; st = S[sid]
        if st.get("gate") == "planned" and r.get("status") != "done": out[sid] = "planned"; continue
        s = r.get("status", "todo")
        ch = changed_since(d, run, sid, cur) if s in ("done", "deferred") else None
        if ch is not None:
            if ch and s == "done": s = "stale"
            if ch and why is not None: why[sid] = ch
        else:
            if s == "done" and r.get("hashes") is not None and hashes(produced(d, st, run)) != r["hashes"]: s = "stale"
            if s in ("done", "deferred") and stale: s = "stale"
            if s == "stale": stale = True
        out[sid] = s
    return out

def follow_up(d, run, sid, same):
    """A step that redoes work per entity must redo exactly what changed: each translation of a section or exercise changed
    since `translate` was checked, and the review (blind re-solve) of each chapter whose exercises changed since `review`.
    `same`: ids the learner-facing change does not touch (pipeline.py check … --same ID,ID: a typo in a comment, a tag)."""
    ch = changed_since(d, run, sid)
    if not ch: return []
    seen = run["steps"][sid]["seen"]; cur = entities(d); bad = []
    src = [k for k in ch if k.startswith("chapters/") and k.split("#")[1] not in same]
    if sid == "translate":
        s = rj(os.path.join(d, "subject.json")) or {}
        import noema_core
        need = noema_core.required_locales(s.get("language", "en"), (s.get("authoring") or {}).get("languages"))[0]
        for k in src:
            f, _, e = k.partition("#"); c = f.split("/")[1]
            if k not in cur: continue   # removed: make_pack.py checks that no translation keeps it
            for loc in need:
                t = f"translations/{loc}/{c}#{e}"
                if cur.get(t) is not None and cur.get(t) == seen.get(t): bad.append(f"{loc}: {c} {e or '(the chapter itself)'} changed since it was translated — update translations/{loc}/{c}.json ({e or 'title, objectives…'})")
    if sid == "review":
        for c in sorted({k.split("/")[1].split("#")[0] for k in src if "-e" in k.split("#")[1]}):
            r = f"review/{c}#"
            if cur.get(r) is not None and cur.get(r) == seen.get(r):
                ids = [k.split("#")[1] for k in src if k.startswith(f"chapters/{c}#") and "-e" in k.split("#")[1]]
                bad.append(f"{c}: exercises changed since the review ({', '.join(ids[:12])}) — solve them blind again and update review/{c}.json for them (the rest stays)")
    return bad

def pending(root):
    """Every run under root (root itself, root/*, root/*/*) whose upload step is not done yet, with what is ready to upload."""
    out = []
    dirs = [root] + sorted(glob.glob(os.path.join(root, "*"))) + sorted(glob.glob(os.path.join(root, "*", "*")))
    for d in dirs:
        run = rj(os.path.join(d, "run.json"))
        if not run or run.get("flow") not in flows(): continue
        fl = flows()[run["flow"]]["steps"]
        if "upload" not in fl: continue
        st = states(d, run)
        if st.get("upload") == "done": continue
        sid = subject_id(d) or os.path.basename(d)
        files = [os.path.relpath(f, d) for f in sorted(glob.glob(os.path.join(d, "build", f"{sid}.json")) + glob.glob(os.path.join(d, "build", f"{sid}.tr.*.json")))]
        nb = len(glob.glob(os.path.join(d, "bridges", "*.json")) + glob.glob(os.path.join(d, "bridges", "from-*", "*.json")))
        why = (run["steps"].get("upload") or {}).get("note", "")
        ready = st.get("checks") == "done" if "checks" in fl else True
        out.append(f"{'⏸' if st.get('upload') == 'deferred' else '○'} {sid}  ({os.path.relpath(d, root) if d != root else '.'})"
                   + (f" — {why}" if why else "") + (f"\n    ready: {', '.join(files)}" if files else "") + (f"; bridge files in bridges/: {nb}" if nb else "")
                   + ("" if ready else f"\n    not ready yet: the checks step is not done (python3 pipeline.py next {d})"))
    return out

def main(a):
    if not a or a[0] in ("-h", "--help"): print(__doc__); return 0
    cmd = a[0]
    if cmd == "card":   # the rules card of a step: its must / never rules, each quoted from its doc with the place
        c = rules_cards().get(a[1] if len(a) > 1 else "")
        if c is None: print(f"no rules card for {a[1] if len(a) > 1 else '?'} (the cards travel in the skill: references/cards.json)"); return 1
        print(c, end=""); return 0
    if cmd == "flows":
        for f in flows().values(): print(f"{f['id']:>3}  {f['title']} — {f['when']}\n     {' → '.join(f['steps'])}")
        return 0
    if cmd == "detect":
        fid, why = detect(a[1:])
        if not fid: print(why); return 1
        f = flows()[fid]; print(f"flow {fid}: {f['title']} ({why})\nsteps: {' → '.join(f['steps'])}\nnext: python3 pipeline.py start {fid} <dir>"); return 0
    if len(a) < 2: print(__doc__); return 1
    d = os.path.abspath(a[1])
    if cmd == "start":
        if len(a) < 3 or a[1] not in flows(): print("start FLOW DIR — flows: " + ", ".join(flows())); return 1
        fid, d = a[1], os.path.abspath(a[2]); os.makedirs(d, exist_ok=True)
        opt = lambda k: a[a.index(k) + 1] if k in a else None
        mode = opt("--handoff") or "stops"
        if mode not in ("stops", "subagents", "off"): print("--handoff: stops, subagents or off"); return 1
        run = {"format": "noema.run/v1", "flow": fid, "started": now(), "vars": {k: opt("--" + k) for k in ("course", "lang", "locale") if opt("--" + k)},
               "handoff": {"mode": mode, "segment": 1, **({"model": opt("--model")} if opt("--model") else {})},
               "steps": {"classify": {"status": "done", "at": now(), "note": "pipeline.py start " + fid}}}
        save_run(d, run); print(f"run.json → {d}\nflow {fid}: {' → '.join(flows()[fid]['steps'])}")
        segs = segments(fid)
        print(f"model handoff: {mode} — " + " · ".join(f"{g['n']}. {MODEL_NAME[g['tier']]}: {', '.join(g['steps'])}" for g in segs))
        if mode == "stops" and any(tier_of(steps()[x]) for x in flows()[fid]["steps"]):   # one segment too: it still has a model
            t0 = segs[0]["tier"]; m = opt("--model")
            print(f"segment 1 needs {MODEL_NAME[t0]}: if this chat is another model, stop now and ask the learner to start it on {MODEL_NAME[t0]}")
            if tier_of_model(m) != t0:
                print(("" if m else f"(no --model given: if you are {MODEL_NAME[t0]}, go on; otherwise)") +
                      tell_user(t0, f"The first part of this run (segment 1 of {len(segs)}: {', '.join(segs[0]['steps'])}) needs it"
                                    + (f", and this session is {m}." if m else "."), "continue"))
        return 0
    if cmd == "segments":
        fid = a[1] if a[1] in flows() else (rj(os.path.join(d, "run.json")) or {}).get("flow")
        if fid not in flows(): print("segments FLOW|DIR — flows: " + ", ".join(flows())); return 1
        S = steps()
        for g in segments(fid): print(f"{g['n']}. {MODEL_NAME[g['tier']]}: " + ", ".join(f"{x}" + (f" ({S[x]['role']})" if S[x].get("role") else "") for x in g["steps"]))
        return 0
    if cmd == "pending":
        rows = pending(d)
        for r in rows: print(r)
        print(f"{len(rows)} upload(s) waiting — retry them together now (noema_start_upload → curl → noema_finish_upload, then each bridge); "
              "if the network still blocks them, give the learner each <id>.noema.zip and the bridge files" if rows else "no upload waiting")
        return 1 if rows else 0
    run = load_run(d); S = steps()
    if cmd == "status":
        why = {}; st = states(d, run, why); bad = False
        for sid, s in st.items():
            mark = {"done": "✓", "stale": "↻", "failed": "✗", "planned": "·", "deferred": "⏸"}.get(s, "○")
            note = f"  ({(run['steps'].get(sid) or {}).get('note', '')})" if s == "deferred" else ""
            print(f"{mark} {sid:<14} {s:<8} {S[sid]['title']}{note}"); bad = bad or (s != "done" and S[sid].get("gate") == "strict")
            if sid in why: print(f"    changed since: {scope(why[sid])} — redo only these")
        return 1 if bad else 0
    if cmd == "next":
        why = {}; st = states(d, run, why)
        for sid, s in st.items():
            if s in ("done", "planned", "deferred"): continue
            x = S[sid]; ck = x.get("check") or {}
            # a run.json written before model handoffs has none: it runs as "off"
            ho = run.get("handoff") or {"mode": "off"}; seg = segment_of(run["flow"], sid); cur = int(ho.get("segment") or 1)
            if ho.get("mode", "stops") == "stops" and seg != cur and tier_of(S[sid]) and segments(run["flow"])[seg - 1]["tier"] != segments(run["flow"])[cur - 1]["tier"]:
                g = segments(run["flow"])[seg - 1]; total = len(segments(run["flow"]))
                print(f"STOP — model handoff: {'segment ' + str(cur) + ' of ' + str(total) + ' is done' if seg > cur else 'a step of an earlier segment must be redone (' + sid + ')'}; segment {seg} ({', '.join(g['steps'])}) needs {MODEL_NAME[g['tier']]}.")
                why = f"The next part (segment {seg} of {total}: {', '.join(g['steps'])}) is done best by that model."
                if in_claude_code():
                    # Claude Code switches the model in the same session and keeps the folder: no snapshot, no new chat
                    print(tell_user(g["tier"], why, "continue") +
                          f"When the user writes back after switching: python3 pipeline.py resume {a[1]} --segment {seg} --model \"<the model you are>\", then next.\n"
                          "(To run without these stops in Claude Code, start the run with --handoff subagents: the plugin's subagents pin each step's model.)")
                else:
                    print(f"1. python3 pipeline.py handoff {a[1]}\n2. call noema_pipeline action \"handoff\" with the arguments it prints, run the curl it gives,"
                          f" show the learner its text, and stop: segment {seg} runs in a new chat on {MODEL_NAME[g['tier']]}\n"
                          f">>> TELL THE USER NOW — after the curl, as your whole reply, then end your turn: the connector's stop text. It opens with"
                          f" “⏸ You need to change the model. Suggested model: {MODEL_NAME[g['tier']]} ({MODEL_ID[g['tier']]}).” and holds the"
                          " prompt to paste in the new chat (the run id in it): give it whole, never without that prompt.")
                return 0
            if ho.get("mode") == "subagents" and x.get("role") and x.get("role") != "orchestrator":
                print(f"role: hand this step to the subagent noema-academy:{x['role']} ({MODEL_NAME.get(x.get('tier'), 'any model')}) — the plugin pins its model")
            card = sid in rules_cards()
            print(f"next: {sid} — {x['title']} ({s})\n{x['what']}\ndoc: {x.get('doc', '')} — read the doc of this step (its first file in full) rather than every reference"
                  + (f"\nrules card: python3 scripts/pipeline.py card {sid} — every must / never rule of this step, quoted; go through it before the check" if card else "")
                  + "\ncheck: python3 pipeline.py " + ("check" if ("local" in ck or "run" in ck) else "done") + f" {a[1]} {sid}")
            if sid in why: print(f"only what changed since it was done (everything else stays as it is): {scope(why[sid])}")
            return 0
        waiting = [sid for sid, s in st.items() if s == "deferred"]
        if waiting: print(f"every other step is done; waiting: {', '.join(waiting)} — retry at the end of the run, all together (python3 pipeline.py pending <root>)"); return 0
        ho = run.get("handoff") or {}
        print("every step is done" + (f"\nclose the model handoff run: noema_pipeline action \"finish\" with run_id \"{ho['run_id']}\" and run (run.json)" if ho.get("mode") == "stops" and ho.get("run_id") else
                                       ("\nclose the model handoff run: noema_pipeline action \"finish\" with its run_id and run (run.json)" if ho.get("mode") == "stops" and ho.get("segment", 1) > 1 and not ho.get("local") else ""))); return 0
    if cmd == "handoff":
        ho = run.setdefault("handoff", {"mode": "stops", "segment": 1}); cur = int(ho.get("segment") or 1); segs = segments(run["flow"])
        st = states(d, run); todo = [x for x, v in st.items() if v not in ("done", "planned", "deferred")]
        if not todo: print("every step is done: no handoff"); return 1
        target = segment_of(run["flow"], todo[0])
        if target == cur or segs[target - 1]["tier"] == segs[cur - 1]["tier"]:
            print(f"no handoff needed: the next step ({todo[0]}) runs on this model (python3 pipeline.py next {a[1]})"); return 1
        if "--run-id" in a: ho["run_id"] = a[a.index("--run-id") + 1]
        z, parts, unzip_in = snapshot(d)
        ho["stopped"] = now(); save_run(d, run)
        rel = lambda x: os.path.relpath(x).replace(os.sep, "/")
        args = {"action": "handoff", "flow": run["flow"], "subject_id": subject_id(d) or os.path.basename(os.path.abspath(d)), "segment": target,
                "model": "<the model you are>", "mode": ho.get("mode", "stops"), "run": "<the contents of run.json>",
                "archive": rel(z), "parts": len(parts), "unzip_in": rel(unzip_in)}
        if ho.get("run_id"): args["run_id"] = ho["run_id"]
        print(f"→ {rel(z)} ({os.path.getsize(z) // 1024} KB" + (f", in {len(parts)} parts of ≤ {SNAP_PART // 2**20} MB: " + ", ".join(rel(x) for x in parts) if len(parts) > 1 else "") + ")\n"
              f"noema_pipeline: {json.dumps(args, ensure_ascii=False)}\n"
              f"segment {target} is next (send this segment, even when it goes back to an earlier one). A failed upload: run this again and call handoff again with the same run_id and segment.")
        return 0
    if cmd == "resume":
        if "--segment" not in a: print("--segment N: the segment noema_pipeline \"resume\" handed out"); return 1
        n_ = int(a[a.index("--segment") + 1]); segs = segments(run["flow"])
        if not 1 <= n_ <= len(segs): print(f"--segment: 1 … {len(segs)}"); return 1
        ho = run.setdefault("handoff", {"mode": "stops"}); m = a[a.index("--model") + 1] if "--model" in a else ""
        if m and tier_of_model(m) != segs[n_ - 1]["tier"] and ho.get("mode", "stops") == "stops":
            t = segs[n_ - 1]["tier"]
            print(f"segment {n_} needs {MODEL_NAME[t]} and this chat is {m}: ask the learner to open it on {MODEL_NAME[t]}"
                  + tell_user(t, f"This session is still {m}, and the next part (segment {n_} of {len(segs)}: {', '.join(segs[n_ - 1]['steps'])}) needs {MODEL_NAME[t]}.", "continue",
                              "paste the same prompt you pasted here")); return 1
        ho["segment"] = n_; ho["resumed"] = now()
        if in_claude_code() and not ho.get("run_id") and "--run-id" not in a: ho["local"] = True   # /model in the same session: no server run to finish
        if m: ho["model"] = m
        if "--run-id" in a: ho["run_id"] = a[a.index("--run-id") + 1]
        save_run(d, run); print(f"segment {n_} of {len(segs)} on {MODEL_NAME[segs[n_ - 1]['tier']]}: {', '.join(segs[n_ - 1]['steps'])}\nnext: python3 pipeline.py next {a[1]}")
        return 0
    if cmd == "defer":
        if len(a) < 3 or a[2] not in S: print("which step? " + ", ".join(x for x in flows()[run["flow"]]["steps"] if S[x].get("deferrable"))); return 1
        sid = a[2]
        if not S[sid].get("deferrable"): print(f"{sid} cannot wait: only the upload can (it is the last step, never a prerequisite)"); return 1
        if sid not in flows()[run["flow"]]["steps"]: print(f"{sid} is not a step of flow {run['flow']}"); return 1
        st = states(d, run); before = flows()[run["flow"]]["steps"][:flows()[run["flow"]]["steps"].index(sid)]
        miss = [n for n in S[sid].get("needs", []) if n in before and st.get(n) not in ("done", "planned")]
        if miss: print(f"first: {', '.join(miss)} (everything is made locally before the upload)"); return 1
        note = a[a.index("--note") + 1] if "--note" in a else ""
        if not note.strip(): print("--note: why it waits (e.g. \"curl: 403 from the storage — network blocked\")"); return 1
        run["steps"][sid] = {"status": "deferred", "at": now(), "note": note}; save_run(d, run)
        print(f"⏸ {sid} waits: go on with the rest of the flow; at the end retry every waiting upload together (python3 pipeline.py pending <root>)"
              "\n  a Roadmap step stays reserved meanwhile (72 h): the noema_start_upload call before the blocked curl marked it waiting; each retry renews it"); return 0
    if cmd in ("check", "done"):
        if len(a) < 3 or a[2] not in S: print("which step? " + ", ".join(flows()[run["flow"]]["steps"])); return 1
        sid = a[2]
        if sid not in flows()[run["flow"]]["steps"]: print(f"{sid} is not a step of flow {run['flow']}"); return 1
        st = states(d, run); before = flows()[run["flow"]]["steps"][:flows()[run["flow"]]["steps"].index(sid)]
        miss = [n for n in S[sid].get("needs", []) if n in before and st.get(n) not in ("done", "planned")]
        if miss: print(f"first: {', '.join(miss)}"); return 1
        if cmd == "done":
            ck = S[sid].get("check") or {}
            if "local" in ck or "run" in ck: print(f"{sid} is checked by its command: python3 pipeline.py check {a[1]} {sid}"); return 1
            note = a[a.index("--note") + 1] if "--note" in a else ""
            if not note.strip(): print("--note: what was done (the connector's answer, or what you checked)"); return 1
            run["steps"][sid] = {"status": "done", "at": now(), "note": note, "seen": entities(d)}; save_run(d, run); print(f"✓ {sid}"); return 0
        ok, lines = run_check(d, sid, run)
        same = {x for x in (a[a.index("--same") + 1].split(",") if "--same" in a else []) if x}
        if ok and (run["steps"].get(sid) or {}).get("status") in ("done", "failed") and (run["steps"].get(sid) or {}).get("seen") is not None:
            fu = follow_up(d, run, sid, same)
            if fu: ok = False; lines += fu + ["(only these: the rest is done. A change that does not touch them: --same ID,ID)"]
        for l in lines: print("  " + l)
        prev = run["steps"].get(sid) or {}
        # a failed check keeps what the step saw when it last passed, so the next check still knows what changed since
        run["steps"][sid] = {"status": "done" if ok else "failed", "at": now(), **({"hashes": hashes(produced(d, S[sid], run)), "seen": entities(d)} if ok else {k: prev[k] for k in ("seen",) if k in prev})}
        save_run(d, run); print(("✓ " if ok else "✗ ") + sid); return 0 if ok else 1
    print(__doc__); return 1

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
