# noema-pack-builder — read_map, grow

## 0c. Grow a Roadmap in parts (new material for a Roadmap that exists)
Courses are not known ahead: the learner brings the next lectures week by week. New material for a Roadmap that exists
(the same course or subject area, or the learner says *add this to my Roadmap* — the app's ⋮ → *Add a part with Claude*
message) **grows that Roadmap by a new part — never a second Roadmap** (flow 9: `pipeline.py detect --grow`).
1. `noema_roadmap_map(curriculum_id)`: every step in study order with its **`@id` — its permanent connection point** —
   its state, its chapters and the parts so far. Note what the map already teaches.
2. Read every new file (pages, outline), as in §0b.
3. `noema_extend_roadmap(curriculum_id, plan_json)` with only the NEW steps: `{ "part": "Week 5 — Thermodynamics",
   "summary": "…", "steps": [{ "ref": "n1", "title": "…", "role": "…", "prerequisites": ["@heat_and_work"],
   "files": ["week5/lecture9.pdf pp. 1–30"] }, { "ref": "n2", …, "prerequisites": ["n1"], "before": ["@exam_revision"] }],
   "files": [{ "path": "week5/lecture9.pdf", "pages": 30 }] }`. The one canonical way to name a connection: **`"@<step id>"`**
   — in `prerequisites` for what a new step builds on, in `before` for a step on the map (not prepared yet) that must come
   after it; plain refs (`n1`) name the part's own steps. A topic the map already has is linked, never added again; every
   part is joined to the map (`independent: true` only when it truly builds on nothing there). Fix every listed problem and
   send the whole part again. Nothing already prepared changes; the new steps are queued for you in study order.
4. Go on as in *Curricula* below: `noema_curriculum_task` hands you the chapter plans of the new steps, then each step. In
   each new step's knowledge map, points the map already teaches go to `taughtIn` (exhaustive, never re-taught).
5. Translate the new steps' titles and summaries with `noema_save_roadmap_translation` (the tool's answer lists them).
6. A missing link between two steps that are **already on the map** (e.g. the new material shows an older step builds on
   another): `noema_link_roadmap_steps(curriculum_id, links_json)` with `{ "links": [{ "from": "@prerequisite", "to":
   "@dependent", "why": "…" }], "remove": [{ "from": "@a", "to": "@b" }] }` (`remove` optional, for a wrong link). Prepared
   steps may be the `to` side: only the map changes (order, arrows), never a subject or the learner's progress.
7. **🪜 Levels.** A part may bring the next level (`"levels": "semester:3"` adds `s3` at the top; the ladder keeps its kind)
   and each new step its `"level"` (`noema_roadmap_map` lists the ladder and every step's level). When the levels of what is
   already there should change — the learner's syllabus moves a topic to another semester, a step spans two levels, two
   small steps of one level belong together, or a Roadmap without levels should get them — propose it with
   `noema_restructure_levels(curriculum_id, plan_json)`: `{ "why": "one or two sentences for the learner", "levels"?,
   "steps": [{ "step": "@id", "level": "s3" }], "chapters": [{ "step": "@id", "chapter": "c4", "level": "s3" }],
   "split": [{ "step": "@id", "parts": [{ "title": "…", "level": "s1", "chapters": ["c1", "c2"] }, { "title": "…", "level":
   "s2", "chapters": ["c3"] }] }], "merge": [{ "into": "@id", "steps": ["@other"] }], "links"?, "unlink"? }` — only what
   changes. It is a **proposal**: nothing changes until the learner (in a shared Roadmap its owner) approves it in the app;
   say so, and that `action: "status"` shows the decision. Ids are kept, so the learner's progress, translations and
   bridges follow the material; the learner's own subjects are never rewritten.
