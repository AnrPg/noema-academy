# ADR 065 · The interface language, the conversations, word linking and the content contract in typed `src`

* **Status:** accepted (2026-12-23); phase P4 of "finish the redesign" (the owner's decision: no old JS left, no shims).
* **See:** ADR 002 (hexagonal), ADR 003 (the bundles), ADR 004 (Result and NoemaError), docs/i18n.md, docs/CONVERSATIONS.md,
  docs/BRIDGE.md, docs/ARCHITECTURE.md §6.7

## Context

Four engine scripts were still loaded by every page as globals: `engine/i18n.js` (the interface-language runtime,
`window.NoemaI18n`), `engine/convos.js` (the conversation store, `window.NoemaConvos`), `engine/wordlink.js` (文A: finding a
dictionary's words in a page, `window.NoemaWordlink`) and the generated `engine/authoring.js` (`window.NOEMA_AUTHORING`: the
content contract's texts for packs generated in the browser). The I18n and ConversationStore ports already existed, but their
browser adapters only wrapped the old globals.

## Decision

- **One i18n runtime, in the core.** The locales and their rules (chains, flags, matching, drafts, bidi isolation) are pure
  domain code (`src/features/i18n/domain/locales.ts`); the runtime (catalogs along the chain, ICU through intl-messageformat,
  Intl helpers, the locale switch) is application code (`src/features/i18n/application/runtime.ts`) over a new port,
  `I18nHost` (`src/ports/i18n.ts`), whose browser adapter (`src/adapters/browser/i18n-host.ts`) owns the page: the catalog
  scripts, the vendored intl-messageformat, the device's languages, `<html lang dir>`. `build/app.js` makes it and publishes it
  as `window.NoemaI18n` with the older API (the language screens of phase P2 call it heavily); the I18n port reads it. The
  catalogs stay what they were: ARB sources built by `tools/i18n/build.js` into `engine/i18n/<locale>.js`, English with the
  page, the others lazily. Node gets the same runtime in English from `build/noema-tools.cjs` (`englishI18n`).
- **The conversation store is the tutor's.** The record's rules (`normalize`, `mergeNodes`, the Markdown, the folder index) are
  `src/features/tutor/domain/record.ts`; the store (`application/conversation-store.ts`) works on the DocumentStore and
  KeyValueStore ports and a new `ConversationFolder` port (the backup folder; adapter
  `src/adapters/browser/conversation-folder.ts`). It is `NoemaCore.conversations`, and `window.NoemaConvos` (same API) while
  older scripts (engine/cloud.js, engine/app/library.js, engine/lang/85_prod.js) call it.
- **Word linking is the bridges' feature.** Finding words is domain code (`src/features/bridges/domain/words.ts`,
  `NoemaCore.bridges.wordlink` for Node), wrapping them in a page is the help's UI (`src/features/bridges/ui/words.ts`). No
  global.
- **The content contract is a lazy piece, not a generated file.** esbuild bundles `tools/CONTENT_SPEC.md` and `docs/VISUAL.md`
  as text (loader `.md` = text) into `build/authoring.js`; `NoemaCore.authoring.spec()` loads it the first time a pack is
  generated. No global, nothing generated in `engine/`.

## Consequences

- `engine/i18n.js`, `engine/convos.js`, `engine/wordlink.js` and the generated `engine/authoring.js` are deleted, with their
  `<script>` lines, build.py's copies and the one-file bundle's lines; about 41 KB of start-path scripts become about 32 KB of
  `build/app.js` (its budget rose with that reason).
- `window.NoemaI18n` and `window.NoemaConvos` stay until no older script calls them; then only the ports remain.
- A page that brings its own `NoemaI18n` before `build/app.js` (a test page) keeps it: the runtime is published only when the
  name is free, and the I18n port reads the global at each call.
