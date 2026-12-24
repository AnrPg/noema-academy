# Handoff: bookmarks, multimedia and animations (branch `claude/project-thread-mtmsbt`)

Paused on 2026-12-16 at the owner's request. This note lets an agent who has never seen noema-academy finish the work
exactly as planned. Read `README.md` (layout, commands) and `CLAUDE.md` first. Nothing here touches language courses,
so `docs/LANGUAGE_RULES.md` does not apply unless you go into `library/languages/` or `engine/lang*`.

## 1. What the owner asked for (verbatim)

> Bookmark either whole entity (paragraph block, card, lesson section, exercise, lesson etc) or selected text. With
> tooltip popover. See bookmarks in a new ui screen/page. Able to upload multimedia and youtube videos and others. Either
> in lessons or exercises/activities. They are shown in app as canonical entities, in-line or in frames. Also animations
> should be supported if they help teach the material better or give insights to reader. Actually, make it mandatory to
> have at least one animation in each lesson with explanation of it. Make this a quality check rule as well. Make it a
> skill for llm agent to search for relevant videos (preferably youtube) or other multimedia and insert it in the
> lesson, if it helps, but should consider this option in every lesson

Deliverable: one pull request from this branch into `main` of `AnrPg/noema-academy`.

## 2. App background you need

- `src/` is TypeScript in layers (eslint boundaries): `domain/` and `application/` are pure (no `window`, no
  `Date.now()`; time is passed in), `ui/` holds Lit light-DOM elements (`StudyElement`, `redraw()`, `tag()` registry).
- `engine/` is the older JS app; `engine/src/*.js|css` are concatenated into `engine.js/css` by the build.
- Subjects are "packs" (`noema.pack.v3`) of chapters (`noema.chapter.v1`) made of blocks. JSON schemas live in
  `src/contracts/schemas/` and are compiled by `npm run contracts`. Quality rules: `QUALITY` in
  `src/features/content/domain/rules.ts`, checked in `pack.ts` / `chapter.ts`; a rule with a `since` date is an error
  only for packs built after it by Claude/connector, a warning for older packs.
- Per-account data are `a:<name>` records through `Noema.kv`, synced as `noema_kv` rows; `engine/cloud.js` `mergeValue`
  merges them.
- UI words: ARB files. Write `i18n/shell/en.arb` by hand with descriptions, plus drafts in `i18n/shell/drafts/{el,ru,fr}.arb`;
  keys built at run time are listed in `i18n/shell/dynamic_keys.txt`. In code `app.L('bm_x')` reads `sh.bm_x`.
- Bundle budgets are in `tools/esbuild.mjs` (study.js and ui.js are close to their limits; bump with a comment if needed).

## 3. Done (all committed on this branch)

**Bookmarks**

- Domain `src/features/bookmarks/domain/bookmarks.ts` (+13 tests): kinds text|block|section|chapter|exercise|card|trap|
  drill|media|subject; store keyed by id with tombstones (`{del:true, upd}`), `put/edit/remove/compact/merge`,
  `locate()` re-finds a text quote by context, `filter()` is accent-insensitive, `bySubject()`.
- Study UI `src/features/study/ui/bookmarks.ts`: `study-bm` 🏷️/🔖 button on chapters, sections, blocks, exercises,
  traps; popover (note, colour, remove, "All bookmarks"); text selection popover (🔖 Bookmark, 💡 Explain); highlights
  as `mark.bm-hl.bm-<colour>`.
- Page `src/features/bookmarks/ui/page.ts` (`#/bookmarks`): search, subject filter, kind chips, grouped list, open,
  note, remove with undo. Route in `src/composition/community-ui.ts`, `engine/app/community.js` PAGES.bookmarks,
  shell routes, top-bar 🔖 button (`src/ui/kit/icons.ts`, `frame.ts`), `docs/UI_MAP.md`.
- Storage: `a:bookmarks` (engine/app/study.js `accountRecord`), merged per entry in `engine/cloud.js`.

**Multimedia**

- Domain `src/features/content/domain/multimedia.ts` (+7 tests): kinds youtube|vimeo|video|audio|animation; link
  parsing, privacy-friendly embeds (youtube-nocookie, vimeo dnt), item checks (title, alt ≥20 chars, credit, licence,
  kind rules, ≤40 frames), refs from `media`/`animation` blocks and exercise `attach`.
- Pack format: `pack.multimedia` registry; chapter blocks `media` and `animation`; exercise `attach: [ids]`;
  `map.mediaSearch {queries, verdict used|none, why, used[]}`. Schemas updated; `npm run contracts` passes.
- App: `src/features/study/ui/media.ts` (`study-media` frame/inline with click-to-load YouTube/Vimeo, video/audio with
  start/end; `study-animation` player: frame stepper, sandboxed SVG, mp4/webm/gif, play/pause/restart/speed, respects
  reduced motion). Styles `engine/src/38_media.css`.
- Learner uploads: `src/features/study/domain/learner-media.ts` + `ui/learner-media.ts` — "Add a video or media" in the
  section ⋮ menu and 🎬 on exercises; links or files (≤250 MB, stored in NoemaSrcFiles as `um-<id>`, never shared),
  record `a:usermedia:<subject>`, synced per entry.
- Build tools: `tools/noema_lib.py load_multimedia` reads `media/multimedia.json`; `tools/build.py`, skill
  `make_pack.py`, `unpack.py` carry it.

**Quality rules** (`rules.ts` QUALITY): `pack.animations` — every chapter needs ≥1 `animation` block with ≥200 chars of
explanation; `pack.mediaSearch` — every chapter records `map.mediaSearch` (≥1 query, reason ≥30 chars). Both errors
for packs built since 2026-12-16T14:00Z, warnings for older packs.

**i18n**: 83 keys `sh.bm_*`/`sh.mm_*` in en.arb with drafts in el/ru/fr; dynamic keys listed.

**Checks at pause**: `tsc` ✓, `npm run lint` ✓ (0 warnings), `npm run format:check` ✓, `npm run test:unit` 849/850
pass, 0 fail. Not yet run: `node tools/i18n/check.js` (slow, >2 min), `npm run build` (budgets), `python3 tools/build.py`.

## 4. Pending, in order

1. Run `node tools/i18n/check.js` (background, long timeout), `npm run build` (bump budgets in `tools/esbuild.mjs` with
   a comment if over), `python3 tools/build.py` (library packs must still build; new rules only warn for them),
   `npm run check`.
2. Browser check with Playwright (preinstalled; do not reinstall): open a library subject, bookmark a section and a
   text selection, open `#/bookmarks`, add a YouTube link through "Add a video or media", play an animation.
3. Rule text in `QUALITY.animations` mentions `tools/svgkit.py anim`: either add an `anim` helper to `tools/svgkit.py`
   (SVG with SMIL/CSS animation, frames → `media/<id>/frame-N.svg`) or reword the rule to not name it.
4. New skill `skill/noema-media-scout/SKILL.md`: for EVERY chapter, search for useful videos (YouTube first, then
   Vimeo/open courseware/PhET-like simulations), verify each candidate exists via oEmbed
   (`https://www.youtube.com/oembed?url=…`), pick start/end seconds, write `media/multimedia.json` entries (title, alt,
   credit, licence, url, start/end, display frame|inline) and place `media` blocks, and always record
   `map.mediaSearch` (queries, verdict used|none, why) even when nothing fits; also design one explained `animation`
   per chapter. Wire it into `skill/noema-pack-builder/SKILL.md` (a step before checks) and, if steps are listed there,
   `tools/pipeline.py`; make sure the skill zip packaging in `tools/build.py` (SKILL_TOOLS / skill list) includes it.
5. Docs: `docs/MULTIMEDIA.md` (format, kinds, display, learner uploads, privacy, rules — rule text cites §3–§6),
   `docs/BOOKMARKS.md`, `CONTENT_SPEC.md` (blocks media/animation, attach, map.mediaSearch), README links,
   `docs/PIPELINES.md` quality rules list.
6. Commit, push `git push -u origin claude/project-thread-mtmsbt`, open the PR against `main` (mirror any PR template),
   assign AnrPg and request review.

## 5. Known gaps / decisions

- Animations from authors: SVG runs in a `sandbox="allow-scripts"` srcdoc iframe controlled by postMessage; no
  same-origin access.
- Bookmarks of text survive content edits through quote + context matching; if a quote cannot be found the bookmark
  still opens its section.
- (Superseded 2026-12-16, at the owner's question.) Bookmarks and learner media first rode one `noema_kv` row each (the whole
  list per row). They now have their own entry tables, `noema_bookmarks` and `noema_user_media` (cloud/supabase.sql §17c,
  one row per entry, the later change wins), synced by `engine/cloud.js`; see docs/BOOKMARKS.md §4.
