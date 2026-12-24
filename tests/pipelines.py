#!/usr/bin/env python3
"""The content pipelines (tools/pipelines/, tools/pipeline.py, docs/PIPELINES.md).
  python3 tests/pipelines.py
1. Every flow names only steps of steps.json, every step's needs come earlier in each flow that has them, every command a
   check runs exists. 2. detect picks the right flow. 3. A whole subject goes through flow 4 in a temporary folder:
   start_subject → map → write → blind re-solve → review → make_pack, each step checked; a change makes the steps after it stale."""
import glob, hashlib, json, os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOOLS = os.path.join(ROOT, "tools"); SCRIPTS = os.path.join(ROOT, "skill", "noema-pack-builder", "scripts")
sys.path.insert(0, TOOLS)
import pipeline
n = 0
def ok(c, m):
    global n
    if not c: print("✗ " + m); sys.exit(1)
    n += 1; print("✓ " + m)

S = pipeline.steps(); F = pipeline.flows()
ok(set(F) == {"1", "1b", "2", "3", "4", "5", "6", "7", "8", "9", "10", "L1", "L2"}, "the 11 knowledge flows and the 2 language flows (Γ1, Γ2)")
for f in F.values():
    ok(all(s in S for s in f["steps"]) and f["steps"][0] == "classify", f"flow {f['id']}: known steps, classify first")
    bad = [(s, need) for i, s in enumerate(f["steps"]) for need in S[s].get("needs", []) if need in f["steps"] and f["steps"].index(need) > i]
    ok(not bad, f"flow {f['id']}: every step's needs come before it")
for sid, st in S.items():
    ck = st.get("check") or {}
    ok(len([k for k in ("local", "run", "mcp", "manual") if k in ck]) == 1 and st.get("gate", "strict") in ("strict", "review", "planned"), f"step {sid}: one kind of check, a known gate")
    if "run" in ck:
        exe = ck["run"][1].replace("{lt}", TOOLS).replace("{root}", ROOT)
        ok(os.path.exists(exe), f"step {sid}: its command exists ({os.path.relpath(exe, ROOT)})")
for k in ("map", "write", "pictures", "activities", "blind_solve", "review", "glossary", "checks", "upload", "bridges"):
    ok(all(k in F[f]["steps"] for f in ("1", "2", "4")), f"the flows that build a pack all have the step {k}")
ok([k for k, v in S.items() if v.get("deferrable")] == ["upload"] and not [k for k, v in S.items() if "upload" in v.get("needs", [])]
   and all(f["steps"].index("upload") > f["steps"].index(x) for f in F.values() if "upload" in f["steps"] for x in ("translate", "bridges", "checks") if x in f["steps"]),
   "the upload is never a prerequisite: only it may wait (deferrable) and nothing needs it")
ok(all(s in F["L2"]["steps"] for s in ("L.phenomena", "L.params", "L.order", "L.words", "L.grounding", "L.notes", "L.sentences", "L.package")), "Γ2: the steps of docs/LANGUAGE_RULES.md checklist §C (phenomena, R3, D13, D14/D15, grounding, D19, D22–D24, package)")

D = lambda *a: pipeline.detect(list(a))[0]
ok(D("--sources", "3", "--topics", "5") == "1" and D("--goal") == "1b" and D("--step") == "2" and D("--queue") == "3" and D("--sources", "2") == "4"
   and D("--extend", "--sources", "1") == "5" and D("--bridge") == "6" and D("--translate") == "7" and D("--import") == "8" and D("--grow", "--sources", "3", "--topics", "2") == "9" and D("--corpus") == "10"
   and D("--lang-task") == "L1" and D("--new-language") == "L2" and D() is None, "detect: each set of facts → its flow")

# ---- flow 4 end to end, with the scripts as the skill ships them (tools/build.py SKILL_TOOLS + pipelines/) ----
import re
work = tempfile.mkdtemp(prefix="pipe-"); sk = os.path.join(work, "_skill"); os.makedirs(os.path.join(sk, "pipelines"))
for f in os.listdir(SCRIPTS): shutil.copy(os.path.join(SCRIPTS, f), sk) if f.endswith((".py", ".js")) else None   # the scripts and the activity harness
for t in re.search(r"SKILL_TOOLS = \[([^\]]*)\]", open(os.path.join(TOOLS, "build.py"), encoding="utf-8").read()).group(1).replace("'", "").split(", "): shutil.copy(os.path.join(TOOLS, t), sk)
shutil.copy(os.path.join(ROOT, "build", "noema-tools.cjs"), sk)   # the content checks the scripts call (tools/noema_core.py), as build_skill puts them in scripts/
for f in os.listdir(pipeline.PIPES): shutil.copy(os.path.join(pipeline.PIPES, f), os.path.join(sk, "pipelines"))
# outside Claude Code by default (its shell sets CLAUDECODE / CLAUDE_CODE_ENTRYPOINT, which change the stop's words); PC = inside it
_ENV = lambda **x: {**{k: v for k, v in os.environ.items() if k not in ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT")}, **x}
P = lambda *a: subprocess.run([sys.executable, os.path.join(sk, "pipeline.py"), *a], capture_output=True, text=True, env=_ENV())
PC = lambda *a: subprocess.run([sys.executable, os.path.join(sk, "pipeline.py"), *a], capture_output=True, text=True, env=_ENV(CLAUDECODE="1"))
# the rules pack.glossary and pack.games / pack.engines as they work when they are on (their switches, src/features/content/
# domain/switches.ts RULE_SWITCHES, on since 2026-12-20): every step below checks them on; P_OFF with them off
SW_ON = json.dumps({"glossary": True, "minigames": True}); SW_OFF = json.dumps({"glossary": False, "minigames": False})
os.environ["NOEMA_RULE_SWITCHES"] = SW_ON
P_OFF = lambda *a: subprocess.run([sys.executable, os.path.join(sk, "pipeline.py"), *a], capture_output=True, text=True, env={**os.environ, "NOEMA_RULE_SWITCHES": SW_OFF})
try:
    subprocess.run([sys.executable, os.path.join(sk, "start_subject.py"), work, "demo-coulomb", "Coulomb", "--lang", "en"], check=True, capture_output=True)
    d = os.path.join(work, "demo-coulomb")
    sj = json.load(open(os.path.join(d, "subject.json"), encoding="utf-8"))
    sj["description"] = "Forces between charges."; sj["i18n"] = {"el": {"title": "Νόμος του Coulomb", "appTitle": "Coulomb Quest", "description": "Δυνάμεις μεταξύ φορτίων."}, "ru": {"title": "Закон Кулона", "appTitle": "Coulomb Quest", "description": "Силы между зарядами."}, "de": {"title": "Coulombsches Gesetz", "appTitle": "Coulomb Quest", "description": "Kräfte zwischen Ladungen."}, "fr": {"title": "Loi de Coulomb", "appTitle": "Coulomb Quest", "description": "Les forces entre les charges."}}   # the subject's name in each translation
    json.dump(sj, open(os.path.join(d, "subject.json"), "w", encoding="utf-8"), ensure_ascii=False)
    ok(sj["authoring"]["rules"] == 6 and sj["authoring"]["by"] == "claude" and os.path.isdir(os.path.join(d, "map")) and os.path.isdir(os.path.join(d, "review")), "start_subject.py: authoring.rules 6 (error tags on every distractor, CONTENT_SPEC Q4d), by claude, map/ and review/")
    ok(P("start", "4", d, "--handoff", "off").returncode == 0 and P("status", d).returncode == 1, "start 4 → run.json; status fails while strict steps are open")
    ok(P("check", d, "map").returncode == 1, "map: refused before start_subject is checked (needs)")
    ok(P("check", d, "start_subject").returncode == 0, "start_subject: checked")
    r = P("check", d, "map"); ok(r.returncode == 1 and "no map/chNN.json" in r.stdout, "map: no map yet → fails")
    # the chapter, its map and its review (the same good chapter as tests/pack_rules.js)
    T9 = ["mcq", "tf", "odd", "order", "match", "bucket", "cloze", "scenario", "free"]; TG = ["concept", "pitfall", "debug", "exam", "interview", "compare"]
    import noema_core; Q = noema_core.rules()["quality"]; M6 = Q["vocab"]["modes"][:6]
    SHAPE = {"tf": {"answer": True}, "order": {"items": ["a", "b", "c"]}, "match": {"pairs": [["a", "1"], ["b", "2"], ["c", "3"]]}, "bucket": {"buckets": ["x", "y"], "items": [{"text": f"t{i}", "bucket": i % 2} for i in range(4)]},
             "cloze": {"text": "At five times the distance, the force is [[a twenty-fifth]] of what it was."}, "scenario": {"steps": [{"prompt": "p", "options": [{"text": "a", "ok": True, "fb": "f"}, {"text": "b", "ok": False, "fb": "g"}]}]}, "free": {"model": "m", "rubric": ["r"]}}
    EX = "The rule holds because the force falls with the square of the distance. The tempting answer forgets the square and halves it."
    exs = []
    for i in range(40):
        t = T9[i % 9]
        e = {"id": f"ch01-e{i + 1:03d}", "type": t, "section": "ch01-s01", "difficulty": 1 if i < 8 else 2 if i < 18 else 3, "tags": [TG[i % 6]], "q": f"Question number {i + 1} about the distance and the force?",
             "lr": f"ch01-l{i // 2 + 1:02d}", "think": "recall" if i < 10 else "explain" if i < 20 else "apply" if i < 30 else "analyze", "cite": {"src": "s1", "loc": "ch 1"}, "explain": EX}
        if i < 12: e["mode"] = M6[i % 6]
        if i == 0: e["cite"]["sq"] = "ch01-q01"
        if t in ("mcq", "odd"): e.update(options=["a short one", "another one", "a third one", "a fourth one"], answer=0, why=[f"Option {k + 1} is {'right' if k == 0 else 'wrong'} because of the rule." for k in range(4)], whyTags=[None, {"failure": "near_neighbor_swap"}, {"failure": "rule_misfire"}, {"failure": "negation_blindness"}])   # Q4d
        else: e.update(SHAPE[t])
        # honest labels (CONTENT_SPEC Q4, Q4c): a difficulty-3 exercise names its steps beyond the text, an exam trap its trap
        if e["difficulty"] == 3: e["beyond"] = ["Turn the change of distance into a ratio of the two distances", "Square that ratio and invert it to get the factor"]
        if "exam" in e["tags"]: e["trap"] = {**({"option": 1} if t in ("mcq", "odd") else {}), "misconception": "Halving the force when the distance doubles: the square is forgotten.", "evidence": "a common error in introductory physics exams"}
        exs.append(e)
    points = [{"id": f"ch01-k{i + 1:02d}", "text": f"Point {i + 1}", "level": ["foundation", "core", "advanced"][i % 3], "cite": {"src": "s1"}} for i in range(20)]
    m = {"format": "noema.map/v1", "chapter": "ch01", "points": points, "learnables": [{"id": f"ch01-l{i + 1:02d}", "kp": [points[i]["id"]], "goal": "g"} for i in range(20)],
         "fits": {"types": T9, "focus": TG, "modes": M6}, "unfit": {**{x: "nothing to argue about here" for x in Q["vocab"]["modes"][6:]}, **{t: "this short sample chapter has no use for it" for t in ("flaw", "case", "predict", "tree", "inquiry", "debate")}},
         "sourceQuestions": [{"id": "ch01-q01", "text": "The full question.", "answer": "Its checked answer.", "answerFrom": "claude", "check": "solved twice, compared", "cite": {"src": "s1", "loc": "Q1"}}],
         # Q0: what the chapter introduces (and where), and what it uses without introducing it
         "concepts": [{"id": "inverse-square", "terms": ["inverse square", "square of the distance"], "in": "ch01-s01", "def": "A quantity that falls with the square of the distance: twice as far, a quarter as strong.", "needs": ["force", "distance"]}],
         "known": [{"id": k, "terms": [k], "from": "everyday"} for k in ("force", "distance", "charge", "gravity", "mass", "spring")]}
    json.dump(m, open(os.path.join(d, "map", "ch01.json"), "w"))
    r = P("check", d, "map"); ok(r.returncode == 0, "map: a complete knowledge map passes" + ("" if r.returncode == 0 else "\n" + r.stdout))
    DEPTH = [{"t": "p", "text": f"Step {k + 1} of the picture: imagine the influence of one charge spreading out evenly in every direction, like light from a small lamp in a dark room. The same total influence is shared over a sphere whose surface grows with the square of its radius, so each patch of that surface gets a smaller share as the sphere grows wider and wider."} for k in range(8)]
    ch = {"id": "ch01", "num": 1, "title": "Coulomb", "subtitle": "Force and distance", "emoji": "⚡", "sourcePages": "1-3", "mantra": "Square the distance.", "objectives": ["You can explain the inverse square law"],
          "sections": [{"id": "ch01-s01", "title": "The law", "focus": "How the force between two charges falls with distance.", "blocks": [{"t": "table", "kind": "compare", "head": ["", "Gravity", "Coulomb"], "rows": [["Acts on", "masses", "charges"], ["Sign", "attracts", "attracts or repels"]]}, {"t": "table", "kind": "summary", "head": ["Force", "Falls with"], "rows": [["Gravity", "r squared"], ["Coulomb", "r squared"], ["Spring", "grows with x"]]}, {"t": "table", "kind": "breakdown", "head": ["Force", "Carrier", "Range", "Strength"], "rows": [["Gravity", "mass", "infinite", "weakest"], ["Coulomb", "charge", "infinite", "strong"]]}, {"t": "p", "text": "The force between two charges follows an **inverse square** rule: it falls with the square of the distance."}, {"t": "p", "text": "Double the distance, a quarter of the force."}, {"t": "p", "text": "Halve it, four times the force."},
                                                                          {"t": "reveal", "label": "Think first: what happens at three times the distance?", "text": "The force drops to one ninth, because three squared is nine."}] + DEPTH}],
          "debug": [], "pitfalls": [], "flashcards": [{"id": "ch01-f001", "q": "Force at twice the distance?", "a": "A quarter."}], "exercises": exs}
    json.dump(ch, open(os.path.join(d, "chapters", "ch01.json"), "w"))
    r = P("check", d, "write"); ok(r.returncode == 0, "write: the chapter is valid" + ("" if r.returncode == 0 else "\n" + r.stdout))
    # media (skill noema-media-scout, docs/MULTIMEDIA.md §4–§5): an explained animation in every chapter and the search for videos
    r = P("check", d, "media"); ok(r.returncode == 1 and "no animation block" in r.stdout and "no map.mediaSearch" in r.stdout, "media: no animation and no recorded search → fails" + ("" if r.returncode == 1 else "\n" + r.stdout))
    sys.path.insert(0, sk); import svgkit
    an = svgkit.Anim(600, 240, dur=6, title="Twice as far")
    with an.step(0.0, 0.5): an.text(300, 120, "F", size=40, anchor="middle")
    with an.step(0.5): an.text(300, 120, "F / 4", size=40, anchor="middle")
    svgkit.write_multimedia(os.path.join(d, "media"), [an.save(os.path.join(d, "media"), "inverse-square", title="Twice as far, a quarter of the force", alt="The force label shrinks from F to F over four as the distance doubles")])
    ch["sections"][0]["blocks"][4:4] = [{"t": "animation", "media": "inverse-square"}, {"t": "p", "text": "What moves: the label of the force. At the start the two charges sit one unit apart and the force reads F; halfway through the loop the distance doubles and the label drops to F/4, not F/2, because the same influence now spreads over a sphere four times as large. Watch the moment of the change: nothing else differs."}]
    m["mediaSearch"] = {"queries": ["coulomb law inverse square animation"], "verdict": "none", "why": "The videos found repeat the text at a slower pace and add nothing the animation does not show."}
    json.dump(m, open(os.path.join(d, "map", "ch01.json"), "w")); json.dump(ch, open(os.path.join(d, "chapters", "ch01.json"), "w"))
    ok(P("check", d, "map").returncode == 0 and P("check", d, "write").returncode == 0, "map, write: checked again after the media were added")
    r = P("check", d, "media"); ok(r.returncode == 0, "media: an animation explained right after it (svgkit.Anim) and map.mediaSearch → passes" + ("" if r.returncode == 0 else "\n" + r.stdout))
    # the animation may come in a patch (flow 5: additive updates): the audit reads the chapters as the pack will have them
    pd = os.path.join(tempfile.mkdtemp(), "c"); shutil.copytree(d, pd); pch = json.load(open(os.path.join(pd, "chapters", "ch01.json")))
    sec = pch["sections"][0]; moved = sec["blocks"][4:6]; del sec["blocks"][4:6]; json.dump(pch, open(os.path.join(pd, "chapters", "ch01.json"), "w"))
    audit = lambda: subprocess.run([sys.executable, os.path.join(TOOLS, "media_scout.py"), "audit", pd], capture_output=True, text=True)
    r = audit(); ok(r.returncode == 1 and "no animation block" in r.stdout, "media audit: without the animation the chapter fails" + ("" if r.returncode else "\n" + r.stdout))
    os.makedirs(os.path.join(pd, "patches"), exist_ok=True)
    json.dump({"patches": [{"chapter": "ch01", "section": sec["id"], "appendBlocks": moved}]}, open(os.path.join(pd, "patches", "p1.json"), "w"))
    r = audit(); ok(r.returncode == 0, "media audit: an animation and its explanation added by a patch (appendBlocks) count" + ("" if r.returncode == 0 else "\n" + r.stdout + r.stderr))
    # a change of media/multimedia.json makes the media step stale (pipeline FAMILIES / entities)
    mmf = os.path.join(d, "media", "multimedia.json"); mm = json.load(open(mmf)); keep = json.dumps(mm)
    mm["items"][0]["title"] += " (v2)"; json.dump(mm, open(mmf, "w"))
    st = P("status", d).stdout; ok("media/multimedia" in st and any(l.split()[1:3] == ["media", "stale"] for l in st.splitlines()), "a change of media/multimedia.json makes the media step stale" + ("" if "media          stale" in st else "\n" + st))
    open(mmf, "w").write(keep); ok(P("check", d, "media").returncode == 0, "media: checked again with the registry as it was")
    r = P("check", d, "blind_solve"); ok(r.returncode == 1 and "review/ch01.json" in r.stdout, "blind_solve: no review file → fails")
    rv = {"format": "noema.review/v1", "chapter": "ch01", "rubric": [], "blind": {"solved": 40, "mismatches": [{"id": "ch01-e003", "fixed": True}]}}
    json.dump(rv, open(os.path.join(d, "review", "ch01.json"), "w"))
    ok(P("check", d, "blind_solve").returncode == 0, "blind_solve: every exercise solved blind, every mismatch fixed")
    ok(P("check", d, "review").returncode == 1, "review: an empty rubric fails")
    rv["rubric"] = [{"lr": f"ch01-l{i + 1:02d}", "ok": True} for i in range(15)]; json.dump(rv, open(os.path.join(d, "review", "ch01.json"), "w"))
    ok(P("check", d, "review").returncode == 0, "review: rubric on 15 learnables")
    # the glossary and the ontology map (Q11, docs/GLOSSARY.md): a card for every concept of the map, placed in the field
    # the term list and the ontology first (step ontology, the Opus half of Q11), then the cards (step glossary)
    r = P("check", d, "ontology"); ok(r.returncode == 1 and "[glossary.present]" in r.stdout, "ontology: start_subject.py's empty glossary.json fails (Q11)" + ("" if "[glossary.present]" in r.stdout else "\n" + r.stdout))
    r = P("check", d, "glossary"); ok(r.returncode == 1 and "first: ontology" in r.stdout, "glossary: waits for the term list and the ontology (step ontology)" + ("" if "first: ontology" in r.stdout else "\n" + r.stdout))
    r = P_OFF("check", d, "ontology"); ok(r.returncode == 0 and "[paused] rule pack.glossary" in r.stdout, "ontology, switch off: passes, its issues listed as paused" + ("" if r.returncode == 0 else "\n" + r.stdout))
    r = P_OFF("check", d, "glossary"); ok(r.returncode == 0 and "[paused] rule pack.glossary" in r.stdout and "[glossary.present]" in r.stdout, "glossary, switch off (RULE_SWITCHES.glossary): the empty glossary.json passes, its issues listed as paused" + ("" if r.returncode == 0 else "\n" + r.stdout))
    r = P("check", d, "glossary"); ok(r.returncode == 1 and "[glossary.present]" in r.stdout and "[paused]" not in r.stdout, "glossary: start_subject.py's empty glossary.json fails (Q11)" + ("" if "[glossary.present]" in r.stdout else "\n" + r.stdout))
    DR = [{"q": "How does the force between two charges change when their distance doubles?", "a": "It falls to a quarter", "options": ["It halves", "It falls to a quarter", "It doubles"], "why": "Two squared is four."},
          {"q": "Which power of the distance divides the electric force between two charges?", "a": "The second", "options": ["The first", "The second", "The third"], "why": "Square of the distance."},
          {"q": "At three times the distance, what share of the force is left?", "a": "One ninth", "why": "Three squared is nine."},
          {"q": "Which of these forces does not follow this law?", "a": "A spring's pull", "options": ["Gravity", "A spring's pull", "The electric force"], "why": "A spring pulls harder as it stretches."},
          {"q": "Why does a quantity that spreads evenly from a point fall with the square of the distance?", "a": "A sphere's area grows so", "options": ["A sphere's area grows so", "Air absorbs it", "The source tires"], "why": "The area of a sphere grows with r²."},
          {"q": "At half the distance, how many times stronger is the force?", "a": "Four", "why": "One over a half squared is four."}]
    GL = {"format": "noema-glossary", "entries": [{"id": "inverse-square", "kind": "term", "term": "inverse square", "concepts": ["inverse-square"],
          "short": "A quantity that falls with the square of the distance: twice as far, a quarter as strong.",
          "explain": "An **inverse square** law says that a quantity falls with the square of the distance from its source. The reason is geometric: whatever spreads out evenly from a point is shared over a sphere whose area grows with the square of its radius, so twice as far means a quarter of the share and three times as far a ninth. Gravity, the electric force between charges, light and sound all follow it; a spring does not.",
          "refs": [{"title": "Inverse-square law (Wikipedia)", "url": "https://en.wikipedia.org/wiki/Inverse-square_law"}],
          "drills": DR}]}
    json.dump(GL, open(os.path.join(d, "glossary.json"), "w"))
    r = P("check", d, "ontology"); ok(r.returncode == 1 and "[ontology.map]" in r.stdout and "[glossary.coverage]" not in r.stdout, "ontology: every concept has its entry, but the map of the field is still missing" + ("" if "[ontology.map]" in r.stdout else "\n" + r.stdout))
    # a map of the field, not of the lesson: a root, classes with definitions, >= 3 levels, >= 5 kinds of relation, cards linked across branches
    N = lambda i, l, df: {"id": i, "label": l, "def": df}
    json.dump({"root": "physics", "nodes": [
        N("physics", "Physics", "The natural science that studies matter, energy, motion and the forces between them."),
        N("physical-law", "Physical law", "A statement of physics that holds for every case of its kind, found by experiment."),
        N("force-law", "Force law", "A physical law that gives the force between bodies from their properties and positions."),
        N("hookes-law", "Hooke's law", "A force law in which a spring's force grows in proportion to its stretch."),
        N("electrostatics", "Electrostatics", "The branch of physics that studies electric charges at rest and their forces."),
        N("gravitation", "Gravitation", "The branch of physics that studies the attraction between masses across a distance."),
        N("point-source", "Point source", "A physical model of a source small enough that it spreads evenly from one point.")],
      "relations": [
        {"from": "physical-law", "rel": "part_of", "to": "physics"}, {"from": "force-law", "rel": "is_a", "to": "physical-law"},
        {"from": "hookes-law", "rel": "is_a", "to": "force-law"}, {"from": "inverse-square", "rel": "is_a", "to": "force-law"},
        {"from": "electrostatics", "rel": "part_of", "to": "physics"}, {"from": "gravitation", "rel": "part_of", "to": "physics"},
        {"from": "point-source", "rel": "part_of", "to": "physics"},
        {"from": "inverse-square", "rel": "occurs_in", "to": "electrostatics"}, {"from": "inverse-square", "rel": "occurs_in", "to": "gravitation"},
        {"from": "inverse-square", "rel": "requires", "to": "point-source"}, {"from": "inverse-square", "rel": "contrasts_with", "to": "hookes-law"}]},
      open(os.path.join(d, "ontology.json"), "w"))
    r = P("check", d, "ontology"); ok(r.returncode == 0, "ontology: one entry per idea, one connected map of the field" + ("" if r.returncode == 0 else "\n" + r.stdout))
    r = P("check", d, "glossary"); ok(r.returncode == 0, "glossary: every card whole, every concept covered, one connected map of the field" + ("" if r.returncode == 0 else "\n" + r.stdout))
    # the drill kit (docs/GLOSSARY.md "The drill kit"): the author writes what needs research, glossary_drills.py the drills
    json.dump({"format": "noema.glossary-kit/v1", "cards": {"inverse-square": {
        "gist": "A rule where a quantity drops with the distance multiplied by itself",
        "wrongGists": ["A rule where a quantity drops evenly with each metre of distance", "A rule where a quantity grows with the distance multiplied by itself", "A rule where a quantity stays the same at every distance from it"],
        "does": "It tells how fast a field from a small source weakens far away",
        "wrongDoes": ["It tells how fast a spring pulls back as it is stretched", "It tells how much heat a body loses each second to the air", "It tells how far a ball rolls on a slope before it stops"],
        "example": "The pull of the Sun on a planet farther out",
        "wrongExamples": ["The pull of a stretched spring on a hand", "The drag of air on a falling feather"],
        "nearTerms": ["linear law", "Hooke's law", "exponential decay"],
        "cue": "the law of gravity and light that falls as one over r squared"}}},
      open(os.path.join(d, "glossary.kit.json"), "w"))
    r = subprocess.run([sys.executable, os.path.join(SCRIPTS, "glossary_drills.py"), d, "--write"], capture_output=True, text=True)
    built = (json.load(open(os.path.join(d, "glossary.json")))["entries"][0].get("drills") or [])
    ok(r.returncode == 0 and len(built) >= 6 and sum(1 for x in built if x.get("options")) * 2 >= len(built), "glossary_drills.py: >= 6 drills built from the kit, mostly choices, no NOTE or LEAK left" + ("" if r.returncode == 0 else "\n" + r.stdout))
    r = P("check", d, "glossary"); ok(r.returncode == 0, "glossary: still whole with the built drills" + ("" if r.returncode == 0 else "\n" + r.stdout))
    ok(P("done", d, "pictures", "--note", "no picture teaches here; none kept").returncode == 0, "pictures: a judgement, recorded with a note")
    r = P_OFF("check", d, "activities"); ok(r.returncode == 0 and "[paused] rule pack.games / pack.engines" in r.stdout, "activities, switch off (RULE_SWITCHES.minigames): a pack without activities/ passes the step, said as paused" + ("" if r.returncode == 0 else "\n" + r.stdout))
    r = P("check", d, "activities"); ok(r.returncode != 0 and "every pack has them" in r.stdout and "[paused]" not in r.stdout, "activities: mandatory — a pack without activities/ fails the step (rules pack.games, pack.engines; with activities/ the lint and the browser test run)" + ("" if r.returncode != 0 else "\n" + r.stdout))
    a = subprocess.run([sys.executable, os.path.join(SCRIPTS, "activity_new.py"), d, "orbit", "--from", "newton-cannon"], capture_output=True, text=True)
    r = P("check", d, "activities"); ok(a.returncode == 0 and r.returncode == 0, "activities: with a minigame (activity_new.py --from newton-cannon) the lint and the browser test run and pass" + ("" if r.returncode == 0 else "\n" + a.stdout + a.stderr + r.stdout))
    # the languages every new pack gets (the pack rules' languages): an English pack → translations el, ru, de, fr; bridges el, ru, ar, de, fr
    r = P("check", d, "translate"); ok(r.returncode == 1 and all(f"{l}: missing ch01" in r.stdout for l in ("el", "ru", "de", "fr")) and "en:" not in r.stdout, "translate: an English pack needs el, ru, de and fr (never its own language)")
    for loc in ("el", "ru"):
        os.makedirs(os.path.join(d, "translations", loc), exist_ok=True); json.dump(ch, open(os.path.join(d, "translations", loc, "ch01.json"), "w"))
    r = P("check", d, "translate"); ok(r.returncode == 1 and "de: missing ch01" in r.stdout and "fr: missing ch01" in r.stdout and "el: missing" not in r.stdout, "translate: el and ru are not enough — de and fr too")
    for loc in ("de", "fr"):
        os.makedirs(os.path.join(d, "translations", loc), exist_ok=True); json.dump(ch, open(os.path.join(d, "translations", loc, "ch01.json"), "w"))
    r = P_OFF("check", d, "translate"); ok(r.returncode == 0 and "[paused] el: the glossary is not translated" in r.stdout, "translate, glossary switch off: the untranslated glossary is listed as paused, not failing" + ("" if r.returncode == 0 else "\n" + r.stdout))
    r = P("check", d, "translate"); ok(r.returncode == 1 and "el: the glossary is not translated" in r.stdout, "translate: the chapters alone are not enough — the glossary cards too" + ("" if "glossary is not translated" in r.stdout else "\n" + r.stdout))
    for loc in ("el", "ru", "de", "fr"): json.dump({"entries": GL["entries"]}, open(os.path.join(d, "translations", loc, "glossary.json"), "w"))
    r = P("check", d, "translate"); ok(r.returncode == 0, "translate: every chapter and the subject's name in el, ru, de and fr" + ("" if r.returncode == 0 else "\n" + r.stdout))
    d2 = os.path.join(work, "noname"); shutil.copytree(d, d2); sj2 = dict(sj); sj2.pop("i18n", None); json.dump(sj2, open(os.path.join(d2, "subject.json"), "w", encoding="utf-8"))
    okk, L = pipeline.local_check("translations", d2, {}); ok(not okk and any("el: the subject's name is not translated" in x for x in L), "translate: the chapters alone are not enough — the subject's name too")
    r = P("check", d, "bridges"); ok(r.returncode == 1 and "no bridges/core.json" in r.stdout, "bridges: none yet → fails")
    sys.path.insert(0, sk); import bridge as BR
    pk0 = {"subject": sj, "chapters": [ch]}
    words = BR.todo(pk0, [], (), None, 5000)
    core = {"format": "noema-bridge-core", "v": 1, "pack": "demo-coulomb", "source": "en", "entries": [{"k": w["word"], "band": 1, "senses": [{"id": "1", "gloss": "g"}]} for w in words]}
    os.makedirs(os.path.join(d, "bridges"), exist_ok=True); json.dump(core, open(os.path.join(d, "bridges", "core.json"), "w"))
    loc = lambda nat, part=1.0: {"format": "noema-bridge-locale", "v": 1, "native": nat, "status": "draft", "t": {f"{w['word']}#1": {"t": "x"} for w in words[:max(1, int(len(words) * part))]}}
    for nat in ("el", "ru", "de", "fr"): json.dump(loc(nat), open(os.path.join(d, "bridges", nat + ".json"), "w"))
    r = P("check", d, "bridges"); ok(r.returncode == 1 and "no bridge into ar" in r.stdout, "bridges: el, ru, de and fr are not enough — ar too")
    json.dump(loc("ar", 0.3), open(os.path.join(d, "bridges", "ar.json"), "w"))
    r = P("check", d, "bridges"); ok(r.returncode == 1 and "ar: covers" in r.stdout and "everyday words" in r.stdout, "bridges: a bridge with a third of the words is below the minimum (all and everyday words)")
    json.dump(loc("ar"), open(os.path.join(d, "bridges", "ar.json"), "w"))
    r = P("check", d, "bridges"); ok(r.returncode == 1 and "from el: no bridges/from-el/core.json" in r.stdout and all(f"from {l}:" in r.stdout for l in ("ru", "de", "fr")) and "no bridge into" not in r.stdout.replace("from el", "").split("from")[0], "bridges: en → el, ru, ar, de, fr are not enough — a learner reading the el, ru, de or fr translation gets help too")
    for src in ("el", "ru", "de", "fr"):   # the translation's own words (here the same text, ch copied), its own pairs
        tp, tdir = BR.load(d, src); twords = BR.todo(tp, [], (), None, 5000)
        os.makedirs(tdir, exist_ok=True); json.dump({**core, "source": src, "entries": [{"k": w["word"], "band": 1, "senses": [{"id": "1", "gloss": "g"}]} for w in twords]}, open(os.path.join(tdir, "core.json"), "w"))
        for nat in [x for x in ("en", "el", "ru", "ar", "de", "fr") if x != src]: json.dump({**loc(nat), "t": {f"{w['word']}#1": {"t": "x"} for w in twords}}, open(os.path.join(tdir, nat + ".json"), "w"))
    json.dump({**loc("en"), "native": "en"}, open(os.path.join(d, "bridges", "from-ru", "en.json"), "w"))
    r = P("check", d, "bridges"); ok(r.returncode == 1 and "from ru: en: covers" in r.stdout, "bridges: a translation's bridge is measured on the translation's words")
    json.dump({**loc("en"), "t": {f"{w['word']}#1": {"t": "x"} for w in BR.todo(BR.load(d, "ru")[0], [], (), None, 5000)}}, open(os.path.join(d, "bridges", "from-ru", "en.json"), "w"))
    r = P("check", d, "bridges"); ok(r.returncode == 0, "bridges: all 25 pairs (en, el, ru, de, fr → each of the other five of en, el, ru, ar, de, fr), each covering the content and the everyday words" + ("" if r.returncode == 0 else "\n" + r.stdout))
    b_el = BR.build(*BR.load(d, "el"), "ru"); ok(b_el["source"] == "el" and b_el["native"] == "ru" and BR.pair_key("el", "ru", "en") == "el.ru" and BR.pair_key("en", "ru", "en") == "ru", "bridge.py --from el builds el → ru (pair key el.ru; from the own language just the native)")
    ok(P("defer", d, "upload", "--note", "403").stdout.startswith("first: checks"), "defer: the upload waits only once everything before it is made")
    r = P("check", d, "checks"); ok(r.returncode == 0 and "✓" in r.stdout, "checks: make_pack.py builds the pack with every quality rule" + ("" if r.returncode == 0 else "\n" + r.stdout))
    pk = json.load(open(os.path.join(d, "build", "demo-coulomb.json"), encoding="utf-8"))
    ok(pk["chapters"][0]["map"]["format"] == "noema.map/v1" and pk["chapters"][0]["review"]["blind"]["solved"] == 40, "the pack carries chapter.map (Info window) and chapter.review")
    t_el = json.load(open(os.path.join(d, "build", "demo-coulomb.tr.el.json"), encoding="utf-8"))
    ok({l: {k: v for k, v in t.items() if k != "sha256"} for l, t in pk["translations"].items()} == {l: {"file": True, "chapters": 1} for l in ("el", "ru", "de", "fr")}
       and all(t["sha256"] == hashlib.sha256(open(os.path.join(d, "build", f"{pk['subject']['id']}.tr.{l}.json"), "rb").read()).hexdigest() for l, t in pk["translations"].items()) and t_el["format"] == "noema-translation" and t_el["version"] == pk["version"] and t_el["chapters"][0]["id"] == "ch01",
       "make_pack.py: each translation in its own file (build/<id>.tr.<locale>.json), the pack only names them")
    ok(t_el.get("subject", {}).get("title") == "Νόμος του Coulomb" and pk["subject"]["i18n"]["ru"]["title"] == "Закон Кулона", "the translation file carries the subject's name in its language (subject.i18n.<locale>)")
    # make_pack's "still to do" follows the pack's Roadmap languages (subject.authoring.languages; limits report 2026-11-22, item 7)
    d4 = os.path.join(tempfile.mkdtemp(prefix="langs-"), "demo-coulomb"); shutil.copytree(d, d4); shutil.rmtree(os.path.join(d4, "translations", "ru"))
    mk = lambda: subprocess.run([sys.executable, os.path.join(sk, "make_pack.py"), d4, os.path.join(d4, "build")], capture_output=True, text=True).stdout
    todo = [l for l in mk().splitlines() if "still to do" in l]
    ok(todo and "translations ru" in todo[0], "make_pack.py without Roadmap languages: still to do lists the default ones (ru)" + ("" if todo else "\n" + mk()[-600:]))
    sj4 = json.load(open(os.path.join(d4, "subject.json"), encoding="utf-8")); sj4["authoring"]["languages"] = {"translations": ["el", "de", "fr"], "bridges": []}
    json.dump(sj4, open(os.path.join(d4, "subject.json"), "w", encoding="utf-8"), ensure_ascii=False)
    out4 = mk(); ok("still to do" not in out4 and "✗" not in out4, "make_pack.py: an en + el, de, fr Roadmap without bridges asks for no ru and no bridges" + ("" if "still to do" not in out4 else "\n" + out4[-600:]))
    # one bridge file per pair: built one after another (their uploads may all wait for the end), none overwrites another
    outs = []; d3 = os.path.join(tempfile.mkdtemp(prefix="pairs-"), "demo-coulomb"); shutil.copytree(d, d3)
    for extra in ([], ["--from", "el"], ["--from", "ru"]):
        r = subprocess.run([sys.executable, os.path.join(sk, "bridge.py"), "build", d3, "--native", "ar"] + extra, capture_output=True, text=True); outs.append(r)
    made = sorted(os.path.relpath(f, d3) for f in glob.glob(os.path.join(d3, "bridges", "**", "*.bridge.json"), recursive=True))
    ok(all(x.returncode == 0 for x in outs) and made == ["bridges/demo-coulomb.ar.bridge.json", "bridges/from-el/demo-coulomb.el.ar.bridge.json", "bridges/from-ru/demo-coulomb.ru.ar.bridge.json"],
       "bridge.py build: each pair goes to its own file by default (en→ar, el→ar, ru→ar side by side, none overwritten)" + ("" if made else "\n" + "\n".join(x.stdout + x.stderr for x in outs)))
    # the network blocks the upload: it waits, the flow goes on, every waiting upload is listed for the retry at the end
    ok(P("defer", d, "map", "--note", "x").returncode == 1 and P("defer", d, "upload").returncode == 1, "defer: only the upload, and only with a note saying why")
    r = P("defer", d, "upload", "--note", "curl: 403 from the storage"); ok(r.returncode == 0 and "go on" in r.stdout, "defer: a blocked upload waits and the flow goes on")
    ok("stays reserved" in r.stdout and "72 h" in r.stdout, "defer: says the Roadmap step stays reserved while its upload waits (no other run builds it again)")
    st = P("status", d); ok("upload         deferred" in st.stdout and "403" in st.stdout and st.returncode == 1, "status: the upload is shown as waiting (⏸, with why) and still counts as open")
    ok(P("next", d).stdout.startswith("every other step is done; waiting: upload"), "next: a waiting upload does not hold the flow back")
    r = P("pending", work); ok(f"pipeline.py next {d2}" in r.stdout, "pending: a subject not built yet names its next step with a path that works from anywhere")
    shutil.rmtree(d2)   # the copy without a name (a run of its own) is not needed any more
    r = P("pending", work); ok(r.returncode == 1 and "demo-coulomb" in r.stdout and "build/demo-coulomb.json" in r.stdout and "build/demo-coulomb.tr.el.json" in r.stdout and "bridge files" in r.stdout and "1 upload(s) waiting" in r.stdout,
       "pending: every subject whose upload waits, with the pack, its translation files and its bridges, ready for one retry at the end")
    ok(P("done", d, "upload", "--note", "noema_finish_upload ok on retry").returncode == 0 and P("pending", work).returncode == 0 and P("status", d).returncode == 0, "the retry succeeds: done, nothing waiting, every step done")
    ex = json.load(open(os.path.join(d, "chapters", "ch01.json"))); ex["exercises"][4]["q"] = "As in Q14 of the source, what happens?"; json.dump(ex, open(os.path.join(d, "chapters", "ch01.json"), "w"))
    st = P("status", d).stdout
    ok("write          stale" in st and "checks         stale" in st and "map            done" in st, "a change to the chapter makes write and every later step stale, not the map")
    ok("changed since: chapters/ch01: ch01-e005 — redo only these" in st and st.count("changed since:") == 10 and "ch01-e004" not in st and "ch01-s01" not in st,
       "status: each stale step names exactly what changed since it was done (one exercise), nothing else is to redo" + ("" if "ch01-e005 — redo" in st else "\n" + st))
    r = P("next", d); ok("only what changed since it was done" in r.stdout and "ch01-e005" in r.stdout, "next: names only the changed exercise")
    r = P("check", d, "checks"); ok(r.returncode == 1 and r.stdout.startswith("first: review"), "checks: refused while an earlier step is stale")
    ok(P("check", d, "write").returncode == 0, "write: checked again")
    ok(P("check", d, "media").returncode == 0, "media: checked again")
    ok(P("check", d, "blind_solve").returncode == 0, "blind_solve: checked again")
    r = P("check", d, "review"); ok(r.returncode == 1 and "ch01: exercises changed since the review (ch01-e005)" in r.stdout, "review: a changed exercise must be solved blind again (only it)" + ("" if "e005" in r.stdout else "\n" + r.stdout))
    rv["blind"]["mismatches"].append({"id": "ch01-e005", "fixed": True, "note": "re-solved after the change"}); json.dump(rv, open(os.path.join(d, "review", "ch01.json"), "w"))
    ok(all(P("check", d, x).returncode == 0 for x in ("blind_solve", "review", "ontology", "glossary")), "blind_solve, review, ontology, glossary: pass once the review covers the changed exercise (it brings no new term)")
    r = P("check", d, "translate"); ok(r.returncode == 1 and all(f"{l}: ch01 ch01-e005 changed since it was translated" in r.stdout for l in ("el", "ru", "de", "fr")) and "ch01-e004" not in r.stdout,
       "translate: each translation of the changed exercise must be updated (only it, in every language)" + ("" if r.returncode else "\n" + r.stdout))
    for l in ("el", "ru", "de"):
        f = os.path.join(d, "translations", l, "ch01.json"); tc = json.load(open(f)); tc["exercises"][4]["q"] = f"[{l}] what happens?"; json.dump(tc, open(f, "w"))
    r = P("check", d, "translate"); ok(r.returncode == 1 and "fr: ch01 ch01-e005" in r.stdout and "el: ch01" not in r.stdout, "translate: a failed check remembers what is still to redo (fr)")
    ok(P("check", d, "translate", "--same", "ch01-e005").returncode == 0, "translate: --same accepts a change that does not touch the translation")
    ok(P("check", d, "bridges").returncode == 0, "bridges: checked again")
    r = P("check", d, "checks"); ok(r.returncode == 1 and "[self.contained]" in r.stdout, "checks: make_pack.py refuses the pointer to the source (self.contained)" + ("" if "[self.contained]" in r.stdout else "\n" + r.stdout + r.stderr))
    ok(P("next", d).stdout.startswith("next: checks"), "next: the first step that is not done")
    # repair: the work folder is gone (or the upload refused the pack) — the pack itself gives every file back, fixed in place
    rep = os.path.join(work, "repair"); shutil.copy(os.path.join(d, "build", "demo-coulomb.json"), os.path.join(work, "got.json"))
    for l in ("el", "ru", "de", "fr"): shutil.copy(os.path.join(d, "build", f"demo-coulomb.tr.{l}.json"), os.path.join(work, f"demo-coulomb.tr.{l}.json"))
    r = subprocess.run([sys.executable, os.path.join(sk, "unpack.py"), os.path.join(work, "got.json"), rep, "--repair"], capture_output=True, text=True); rd = os.path.join(rep, "demo-coulomb")
    ok(r.returncode == 0 and "repair: fix only what the errors name" in r.stdout and json.load(open(os.path.join(rd, "map", "ch01.json")))["format"] == "noema.map/v1"
       and json.load(open(os.path.join(rd, "review", "ch01.json")))["blind"]["solved"] == 40 and "map" not in json.load(open(os.path.join(rd, "chapters", "ch01.json")))
       and json.load(open(os.path.join(rd, ".unpacked.json")))["chapters"] == [] and os.path.exists(os.path.join(rd, "translations", "fr", "ch01.json")),
       "unpack.py --repair: chapters, map/, review/, translations/ back as files; no chapter is a base (every rule holds again)" + ("" if r.returncode == 0 else "\n" + r.stdout + r.stderr))
    ok(P("start", "4", rd).returncode == 0 and all(P("check", rd, x).returncode == 0 for x in ("start_subject", "map", "write", "blind_solve", "review")),
       "repair: the steps whose parts are right pass at once (nothing is made again)")
    r = subprocess.run([sys.executable, os.path.join(sk, "audit.py"), rd], capture_output=True, text=True)
    ok(r.stdout.startswith("Quality audit: ") and "## depth" in r.stdout and "## interactivity" in r.stdout and "# Judgement" in r.stdout and r.returncode in (0, 1),
       "audit.py (as the skill ships it): the deep audit of a subject folder — today's rules and the five measures per chapter" + ("" if r.stdout.startswith("Quality") else "\n" + r.stdout + r.stderr))
    # DNA upgrade handoff (2026-11-22): a downloaded pack whose cards lack ids, in a Roadmap of its own language only
    got = json.load(open(os.path.join(work, "got.json"))); cards = got["chapters"][0]["flashcards"]
    for f_ in cards[:2]: f_.pop("id", None)
    json.dump(got, open(os.path.join(work, "got2.json"), "w"))
    for l in ("el", "ru", "de", "fr"): shutil.copy(os.path.join(work, f"demo-coulomb.tr.{l}.json"), os.path.join(work, f"got2.tr.{l}.json"))
    rep2 = os.path.join(work, "repair2")
    r = subprocess.run([sys.executable, os.path.join(sk, "unpack.py"), os.path.join(work, "got2.json"), rep2, "--repair", "--languages", '{"translations": []}'], capture_output=True, text=True); rd2 = os.path.join(rep2, "demo-coulomb")
    c2 = json.load(open(os.path.join(rd2, "chapters", "ch01.json")))
    k2 = len(cards[:2])
    ok(r.returncode == 0 and k2 >= 1 and [x["id"] for x in c2["flashcards"][:k2]] == [f"ch01-f{i + 1:03d}" for i in range(k2)] and f"{k2} flashcard(s) had no valid id" in r.stdout
       and len({x["id"] for x in c2["flashcards"]}) == len(c2["flashcards"]),
       "unpack.py --repair: cards without an id get a stable one by their place (ch01-f001…), every id unique" + ("" if r.returncode == 0 else "\n" + r.stdout + r.stderr))
    ok(json.load(open(os.path.join(rd2, "subject.json")))["authoring"]["languages"] == {"translations": []}, "unpack.py --languages: the Roadmap's languages go into subject.json authoring.languages")
    P("start", "4", rd2); [P("check", rd2, x) for x in ("start_subject", "map", "pictures", "activities", "write", "blind_solve", "review")]; r = P("check", rd2, "translate")
    ok(r.returncode == 0 and "not needed" in r.stdout, "translate: not needed in a Roadmap of the pack's own language only" + ("" if r.returncode == 0 else "\n" + r.stdout))
    ok(json.load(open(os.path.join(ROOT, "tools", "pipelines", "steps.json")))["steps"]["checks"]["needs"] == ["review"], "checks needs only the review: it (and the upload) can be recorded while translations are made")
    # 📇 the app's glossary (docs/GLOSSARY.md "The app's glossary"): glossary_shared.py copies the entries a lookup found
    gs = os.path.join(work, "shared"); os.makedirs(os.path.join(gs, "translations", "el"))
    json.dump({"id": "p1", "language": "en"}, open(os.path.join(gs, "subject.json"), "w"))
    json.dump({"format": "noema-glossary", "entries": [
        {"id": "orc", "kind": "acronym", "term": "ORC", "concepts": ["ch01-c03"]},
        {"id": "helicase", "kind": "term", "term": "helicase", "concepts": []},
        {"id": "okazaki", "kind": "term", "term": "Okazaki fragment", "short": "Own words of this pack.", "explain": "Own explanation."},
        {"id": "primer", "kind": "term", "term": "primer"},
        {"id": "ligase", "kind": "term", "term": "ligase"},
        {"id": "cell", "kind": "term", "term": "cell", "wikidata": "Q7868"}, {"id": "k-rate", "kind": "symbol", "term": "k"}]}, open(os.path.join(gs, "glossary.json"), "w"))
    json.dump({"entries": [{"id": "helicase", "term": "ελικάση"}]}, open(os.path.join(gs, "translations", "el", "glossary.json"), "w"))
    E = lambda i, card, h, lang="en", qid=None, i18n=None, field="Q420", exp=None: {"id": i, "qid": qid, "provisional": qid is None, "kind": card.get("kind", "term"), "term": card["term"],
        "expansion": exp, "field": field, "lang": lang, "card": card, "i18n": i18n or {}, "hash": h, "uses": 1, "onto": {"up": [{"rel": "is_a", "to": "complex", "label": "Protein complex"}]}}
    U = lambda n: f"{n:08x}-0000-4000-8000-000000000000"
    src_orc = {"id": "orc", "kind": "acronym", "term": "ORC", "expansion": "origin recognition complex", "short": "s", "explain": "e", "related": ["mcm", "helicase"],
               "parts": [{"part": "O", "stands": "origin", "ref": "origin"}], "concepts": ["p2-c1"]}
    ents = [E(U(1), src_orc, "h-orc", qid="Q7102374", i18n={"el": {"id": "orc", "term": "ORC", "short": "Ελληνικά"}}, exp="origin recognition complex"),
            E(U(2), {"id": "okazaki", "kind": "term", "term": "Okazaki fragment", "short": "s2", "explain": "e2"}, "h-ok"),
            E(U(3), {"id": "primer", "term": "primer", "short": "a"}, "h-p2"), E(U(4), {"id": "rna-primer", "term": "primer", "short": "b"}, "h-p3", field="Q11351"),
            E(U(5), {"id": "hel", "term": "ελικάση", "short": "ελληνικά", "concepts": ["x"]}, "h-hel", lang="el", i18n={"en": {"term": "helicase", "short": "unwinds DNA", "explain": "e"}}),
            E(U(6), {"id": "lig", "term": "λιγάση", "short": "μόνο ελληνικά"}, "h-lig", lang="el"),
            E(U(7), {"id": "cell", "term": "cell", "short": "unit of life"}, "h-cell", qid="Q7868"), E(U(8), {"id": "cell2", "term": "cell", "short": "battery"}, "h-c2", field="Q2329"),
            E(U(9), {"id": "kelvin", "kind": "symbol", "term": "K", "short": "kelvin"}, "h-k")]
    items = [{"term": "ORC", "qid": "Q7102374", "match": U(1), "likely": None, "meanings": [U(1)]},
             {"term": "Okazaki fragment", "qid": None, "match": None, "likely": U(2), "meanings": [U(2)]},
             {"term": "primer", "qid": None, "match": None, "likely": None, "meanings": [U(3), U(4)]},
             {"term": "helicase", "qid": None, "match": None, "likely": U(5), "meanings": [U(5)]},
             {"term": "ligase", "qid": None, "match": None, "likely": U(6), "meanings": [U(6)]},
             {"term": "cell", "qid": None, "match": None, "likely": None, "meanings": [U(7), U(8)]},
             {"term": "K", "qid": None, "match": None, "likely": U(9), "meanings": [U(9)]}]
    json.dump({"format": "noema-glossary-lookup", "v": 2, "items": items, "entries": ents}, open(os.path.join(gs, "glossary.lookup.json"), "w"))
    GS = [sys.executable, os.path.join(ROOT, "skill", "noema-pack-builder", "scripts", "glossary_shared.py"), gs]
    r = subprocess.run(GS, capture_output=True, text=True)
    ok(r.returncode == 1 and "3 card(s) to copy" in r.stdout and f"copy  orc ← {U(1)[:8]} (its Wikidata item Q7102374)" in r.stdout and "own   okazaki" in r.stdout and "?     primer" in r.stdout
       and "lang  ligase" in r.stdout and f"copy  cell ← {U(7)[:8]}" in r.stdout and "copy  helicase" in r.stdout and "k-rate" not in r.stdout
       and json.load(open(os.path.join(gs, "glossary.json")))["entries"][0].get("shared") is None,
       "glossary_shared.py: a dry run copies the Wikidata matches and the likely meanings, names a card with its own words, a word of two meanings (exit 1) and an entry without words in the pack's language; K is not k; nothing written\n" + r.stdout)
    r = subprocess.run(GS + ["--write", "--pick", f"primer={U(4)[:8]}"], capture_output=True, text=True)
    G2 = json.load(open(os.path.join(gs, "glossary.json")))["entries"]; T2 = json.load(open(os.path.join(gs, "translations", "el", "glossary.json")))["entries"]
    ok(r.returncode == 0 and G2[0]["shared"] == {"id": U(1), "hash": "h-orc"} and G2[0]["concepts"] == ["ch01-c03"] and G2[0]["related"] == ["helicase"] and G2[0]["wikidata"] == "Q7102374"
       and "ref" not in G2[0]["parts"][0] and G2[0]["expansion"] == "origin recognition complex" and G2[3]["shared"]["id"] == U(4) and G2[3]["id"] == "primer" and "concepts" not in G2[3]
       and G2[1]["term"] == "helicase" and G2[1]["short"] == "unwinds DNA" and G2[1]["concepts"] == [] and G2[4].get("shared") is None
       and G2[2]["short"] == "Own words of this pack." and [x["id"] for x in T2] == ["orc", "helicase"] and T2[0]["short"] == "Ελληνικά",
       "glossary_shared.py --write --pick: copies keep this pack's id and its own concepts (also empty, never the source's), get the link and the item, are in the pack's language, drop links to cards it lacks, bring their translations in the pack's order; own words stay\n" + r.stdout)
    r = subprocess.run(GS, capture_output=True, text=True)
    ok(r.returncode == 0 and "=     orc: already copied" in r.stdout and "=     primer: already copied" in r.stdout, "glossary_shared.py again: an unchanged copy is left as it is (the entry picked before stays picked)\n" + r.stdout)
    # model handoff stops (docs/PIPELINES.md §3b): Opus decides, Sonnet writes; a chat cannot pin its model, so the run stops between
    r = P("segments", "4"); ok(r.returncode == 0 and r.stdout.splitlines()[0].startswith("1. Claude Opus 5.5: classify, start_subject, map")
       and r.stdout.splitlines()[1].startswith("2. Claude Sonnet 5.5: pictures") and "3. Claude Opus 5.5: blind_solve (blind-solver), review (reviewer), ontology (ontologist)" in r.stdout
       and "4. Claude Sonnet 5.5: glossary (glossary-writer), translate (translator), bridges (translator), checks, upload" in r.stdout, "segments 4: Opus, Sonnet, Opus, Sonnet — steps without a model join their segment" + ("" if r.returncode == 0 else "\n" + r.stdout))
    rd3 = os.path.join(work, "handoff", "demo-coulomb"); shutil.copytree(rd, rd3); os.remove(os.path.join(rd3, "run.json"))
    r = P("start", "4", rd3); ok(r.returncode == 0 and "model handoff: stops" in r.stdout, "start: stops between model segments by default")
    ok(all(P("check", rd3, x).returncode == 0 for x in ("start_subject", "map")), "segment 1 (Opus): start_subject and map")
    r = P("next", rd3); ok("STOP — model handoff" in r.stdout and "needs Claude Sonnet 5.5" in r.stdout and "next: pictures" not in r.stdout, "next: STOP at the end of segment 1, the step of segment 2 not handed out" + ("" if "STOP" in r.stdout else "\n" + r.stdout))
    c = ("TELL THE USER NOW" in r.stdout and "You need to change the model. Suggested model: Claude Sonnet 5.5 (claude-sonnet-5-5)" in r.stdout and "pipeline.py handoff" in r.stdout
         and "the connector's stop text" in r.stdout and "never without that prompt" in r.stdout)
    ok(c, "next: the STOP gives the words for the user — that the model must change, and the suggested model" + ("" if c else "\n" + r.stdout))
    r = PC("next", rd3); c = ("STOP — model handoff" in r.stdout and "You need to change the model. Suggested model: Claude Sonnet 5.5" in r.stdout and "/model claude-sonnet-5-5" in r.stdout
       and "pipeline.py resume" in r.stdout and "--segment 2" in r.stdout and "pipeline.py handoff" not in r.stdout and "next: pictures" not in r.stdout)
    ok(c, "next in Claude Code: the user is told to switch with /model in the same session, then resume — no snapshot, no new chat" + ("" if c else "\n" + r.stdout))
    r = PC("start", "4", os.path.join(work, "handoff-cc", "x"), "--model", "Claude Sonnet 5.5")
    c = "You need to change the model. Suggested model: Claude Opus 5.5" in r.stdout and "/model claude-opus-5-5" in r.stdout
    ok(c, "start on the wrong model: the user is told which model to switch to" + ("" if c else "\n" + r.stdout))
    r = PC("start", "7", os.path.join(work, "handoff-cc", "t"), "--model", "Claude Opus 5.5"); c = "Suggested model: Claude Sonnet 5.5" in r.stdout
    ok(c, "start of a one-segment flow (7, Sonnet) on the wrong model: the user is told too" + ("" if c else "\n" + r.stdout))
    r = P("start", "7", os.path.join(work, "handoff-cc", "t2"), "--model", "Claude Opus 5.5"); c = "Suggested model: Claude Sonnet 5.5" in r.stdout and "new chat" in r.stdout and "/model" not in r.stdout
    ok(c, "start outside Claude Code: pick the model (a new chat) and ask again" + ("" if c else "\n" + r.stdout))
    r = rh = P("handoff", rd3); z = rd3 + ".handoff.zip"
    ok(r.returncode == 0 and os.path.exists(z) and '"segment": 2' in r.stdout and '"action": "handoff"' in r.stdout, "handoff: the work folder zipped, the connector's arguments printed (segment 2)" + ("" if r.returncode == 0 else "\n" + r.stdout))
    import zipfile as _zf
    ok(any(x.startswith("demo-coulomb/map/") for x in _zf.ZipFile(z).namelist()) and not any("/build/" in x for x in _zf.ZipFile(z).namelist()), "handoff: the zip holds the folder under its name, without build/")
    r = P("resume", rd3, "--segment", "2", "--model", "Claude Opus 5.5"); ok(r.returncode == 1 and "needs Claude Sonnet 5.5" in r.stdout and "Suggested model: Claude Sonnet 5.5" in r.stdout, "resume: refused on the wrong model, the user told which model to pick")
    r = P("resume", rd3, "--segment", "2", "--model", "Claude Sonnet 5.5"); ok(r.returncode == 0, "resume: segment 2 on Sonnet")
    r = P("next", rd3); ok("next: pictures" in r.stdout and "STOP" not in r.stdout, "next: the first step of segment 2" + ("" if "next: pictures" in r.stdout else "\n" + r.stdout))
    ok('"archive": "' in rh.stdout and '"parts": 1' in rh.stdout and '"unzip_in": "' in rh.stdout, "handoff: prints the archive, its parts and the folder to unzip in, for the connector")
    # a language run: the shared workspace beside the course travels too; a big snapshot comes in parts of <= 45 MiB
    import pipeline as _pp
    lw = os.path.join(work, "lw", "lang"); os.makedirs(os.path.join(lw, "polyglot", "lang")); os.makedirs(os.path.join(lw, "_phenomena")); os.makedirs(os.path.join(lw, "_typology"))
    open(os.path.join(lw, "polyglot", "course.json"), "w").write("{}"); open(os.path.join(lw, "_phenomena", "fa.json"), "w").write("{}"); open(os.path.join(lw, "_typology", "languages.json"), "w").write("{}")
    old_part = _pp.SNAP_PART; _pp.SNAP_PART = 200
    try:
        open(os.path.join(lw, "polyglot", "big.bin"), "wb").write(os.urandom(700))
        zz, parts, into = _pp.snapshot(os.path.join(lw, "polyglot"))
    finally: _pp.SNAP_PART = old_part
    names = _zf.ZipFile(zz).namelist()
    ok(into == lw and {"polyglot/course.json", "_phenomena/fa.json", "_typology/languages.json"} <= set(names) and len(parts) >= 4 and all(os.path.getsize(x) <= 200 for x in parts)
       and b"".join(open(x, "rb").read() for x in parts) == open(zz, "rb").read(),
       "snapshot: a language course with its _phenomena / _typology, unzipped in work/lang; split in parts that join back to the zip")
    rd4 = os.path.join(work, "subagents", "demo-coulomb"); shutil.copytree(rd, rd4); os.remove(os.path.join(rd4, "run.json"))
    P("start", "4", rd4, "--handoff", "subagents"); [P("check", rd4, x) for x in ("start_subject", "map")]
    r = P("next", rd4); ok("STOP" not in r.stdout and "noema-academy:chapter-writer" in r.stdout, "subagents (Claude Code): no stop, the step handed to its pinned role" + ("" if "chapter-writer" in r.stdout else "\n" + r.stdout))
    sys.path.insert(0, TOOLS); import plugins as _pl
    ag = dict(_pl.agent_files(ROOT))
    ok("agents/blind-solver.md" in ag and "\nmodel: opus\n" in ag["agents/blind-solver.md"] and "\nmodel: sonnet\n" in ag["agents/glossary-writer.md"] and "agents/orchestrator.md" not in ag,
       "the Claude plugin's role subagents: one per role of steps.json, pinned to its tier's model")
    _r = subprocess.run([sys.executable, "-c", "import json, doc_directives as D; p = open('../docs/PIPELINES.md', encoding='utf-8').read(); L = open('../docs/LANGUAGE_RULES.md', encoding='utf-8').read(); "
                         "print(json.dumps([D.defines(p, '§4b'), D.defines(p.replace('## 4b.', '## 4c.'), '§4b'), D.expand_anchor('D22–D24'), D.defines(L, 'D23'), D.defines(L, 'D99')]))"],
                        cwd=TOOLS, capture_output=True, text=True, encoding="utf-8")
    ok(_r.returncode == 0 and json.loads(_r.stdout) == [True, False, ["D22", "D23", "D24"], True, False],
       "a step's doc anchor must be a heading or a rule's definition, not a mere mention; a range of rules is checked rule by rule" + ("" if _r.returncode == 0 else "\n" + _r.stderr[-500:]))
    _r = subprocess.run([sys.executable, "-c", "import json, build; print(json.dumps([build.engines_catalogue(), build.LIB_DOCS, build.ENGINE_DOCS]))"],
                        cwd=TOOLS, capture_output=True, text=True, encoding="utf-8")   # the repository's own tools/build.py, from the repository
    cat, _lib, _eng = json.loads(_r.stdout) if _r.returncode == 0 else ("", [], [])
    ok(_lib and all(f"section docs/library/{f} (" in cat for f in _lib) and all(f"`references/{f}`" in cat for f in _eng) and "`formula@1`" in cat and "an **ordinary `.h5p` file**" in cat and len(cat) < 40000,
       "the full list of engines (references/ENGINES_CATALOGUE.md, the guide's part \"engines\"): every library chapter and every other engine doc, each with its opening, in < 40k characters")
    _r = subprocess.run([sys.executable, "-c", "import json, doc_directives as D; print(json.dumps([D.names_doc('references/steps/map.md', 'skill/noema-pack-builder/references/steps/map.md'), D.names_doc('references/steps/map.md', 'docs/library/map.md'), D.rules_cards()]))"],
                        cwd=TOOLS, capture_output=True, text=True, encoding="utf-8")
    _same, _lib_map, _cards = json.loads(_r.stdout) if _r.returncode == 0 else (False, True, {})
    ok(_same and not _lib_map and "docs/library" not in _cards.get("map", "x docs/library") and "LIBRARY_ENGINES.md §library/map.md" not in _cards.get("map", "")
       and "Transliteration is always shown" in _cards.get("L.sentences", ""),
       "rules cards: a step's doc is matched by its whole path (references/steps/map.md is not docs/library/map.md), and a range of rules (D22–D24) brings every sentence of each rule" + ("" if _r.returncode == 0 else "\n" + _r.stderr[-500:]))
    _r = subprocess.run([sys.executable, "-c", "import json, build, inspect; print(json.dumps([[b for a, b in build.lang_builder_files()], inspect.getsource(build.build_lang_skill)]))"],
                        cwd=TOOLS, capture_output=True, text=True, encoding="utf-8")
    _lf, _src = json.loads(_r.stdout) if _r.returncode == 0 else ([], "")
    ok("references/steps/languages.md" in _lf and "references/cards.json" in _src and any(k.startswith("L.") for k in _cards),
       "the language builder alone ships the first doc of every L.* step (references/steps/languages.md) and their rules cards" + ("" if _r.returncode == 0 else "\n" + _r.stderr[-500:]))
finally:
    shutil.rmtree(work, ignore_errors=True)
print(f"\n{n} checks passed")
