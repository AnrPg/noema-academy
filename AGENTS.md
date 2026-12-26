# noema-academy — notes for Claude and other code agents

**Language courses (🌍):** before you change anything under `library/languages/`, `src/adapters/lang-legacy/`, `src/ui/screens/languages/`, `src/features/languages/`,
`tools/*lang*`, `tools/lang_sources/`, `tests/lang*` or `docs/LANGUAGES.md`, read **`docs/LANGUAGE_RULES.md`** — the
binding rules for every agent (decisions D1–D29: the common order of all language paths, catalogues of phenomena, the
facade of every word, every meaning a concept, no built-in point of view, the open-ended course, the languages the
learner chooses to study). Briefs you write for other agents start with `tools/lang_sources/AGENT_BRIEF.md`. A plan
change goes into `docs/LANGUAGES.md` and `docs/LANGUAGE_RULES.md` first; `tests/lang_rules.py` checks they agree.

**Agent docs (skills, references, CONTENT_SPEC, docs/*.md, steps.json, the connector's tool texts):** no sentence is lost.
`python3 tools/doc_directives.py --check` (in CI) finds every sentence of `docs/audits/directives.json` by hash; move text
word for word, and list a deliberate rewording or removal, approved by the owner, under "merged" in
`docs/audits/directives_review.json`, then refresh the register with `python3 tools/doc_directives.py`.

Everything else: see `README.md` (layout, commands) and the docs it links.
