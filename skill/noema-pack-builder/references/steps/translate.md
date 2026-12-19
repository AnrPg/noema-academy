# noema-pack-builder — translate

## Translations — every pack in English, Greek, Russian, German and French (flow step `translate`)
A pack is written in one language (`subject.language`). **Every new pack also gets full translations into English, Greek,
Russian, German and French — each of them that is not its own language** (the learner's rule; the pack rules' `languages`,
`references/PIPELINES.md` §4b). A learner whose app speaks one of them sees it, everyone else sees the original with a
small language tag. Other languages only when the user asks. `pipeline.py check work/<id> translate` says which chapters
— and which names — are still missing. **Translate everything the learner sees of the pack**: the chapters (terms in
brackets too), its name and tagline, and in a Roadmap everything its step's panel shows.
- **Name and description (required for each translation)**: in `subject.json` add `"i18n": { "el": { "title": "…",
  "appTitle": "…", "description": "…", "hero": {…} } }` (also `searchExamples`, `tutor` — only fields the subject has).
  `make_pack.py` puts it in each translation file (`"subject"`), so `noema_save_translation` gives the pack's card, title
  and tagline in that language. Without it the card stays in the original language. Locale codes: `el ru fr de it es-ES pt-PT sq
  tr ar-EG hi ja zh-Hans zh-Hant en` or a bare language (`es`, `pt`).
- **Chapters**: `translations/<locale>/chNN.json` = the whole chapter (as built: base + patches) translated, with the
  SAME ids, sections, blocks, exercises, cards, playbooks, pitfalls and answers — only the words change. Translate
  naturally for learners of that language, keep `$…$` math and code unchanged. A chapter you do not translate stays in
  the original language. Updating a translated pack: add the new items to every translation too.
- `make_pack.py` validates both (same ids/structure/answers/code) and builds the pack with `"v": 3`; each translation is
  its own file, `build/<id>.tr.<locale>.json` (and `translations/<locale>.json` in the package). `noema_finish_upload`
  asks for each one with ready `curl` commands; `noema_save_translation` adds one later. `unpack.py` gives the
  translations back in `translations/`. Contract: `references/CONTENT_SPEC.md` → "Packs in several languages".
- **A step of a Roadmap**: the Roadmap is translated with its packs, into the same languages. With the pack's
  translations, translate the step's own words on the map — everything its panel shows: title, summary, learning goals
  (one per goal, same order), domains, and every chapter's title, teaching goals and coverage (by chapter ref) — and save
  them with `noema_save_roadmap_translation` (curriculum_id, locale, `{ "nodes": { "<step id>": { "title", "summary",
  "learningGoals": [...], "domains": [...], "chapters": { "<ref>": { "title", "goals": [...], "coverage": [...] } } } } }`). A new
  Roadmap (`noema_create_roadmap`) gets its title, goal and every step's title and summary translated right away.
  `noema_finish_upload` / `noema_save_translation` print the exact texts still untranslated.
