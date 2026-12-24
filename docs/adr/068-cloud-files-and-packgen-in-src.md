# ADR 068 · The account's cloud, the subject's files and the browser's pack generator in typed code

* **Status:** accepted (2026-12-23); redesign finish, phase P4.
* **See:** ADR 002 (hexagonal architecture), ADR 004 (Result and NoemaError), ADR 006 (anti-corruption layers), ADR 031
  (Google sign-in), docs/SYNC.md, docs/ARCHITECTURE.md §6

## Context

Three old scripts still ran on the start path: `engine/cloud.js` (sign-in, the key/value sync with compare-and-swap, the entry
tables, conversations, files, snapshots, sharing, the self-test; 68 KB), `engine/srcfiles.js` (the subject's files on the device,
in the account and in packages; 27 KB) and `engine/packgen.js` (the generator of browser-made packs with Gemini; 37 KB). Many older
scripts and typed modules call them by their global names, and the browser suites stand in for some of their methods.

## Decision

- **Domain and application in `src/features`.** `src/features/sync` gains the key/value channel (`kv-channel.ts`), the
  conversations channel and the pure rules (`kv-merge.ts`, `kv-keys.ts`, `entry-tables.ts`); `src/features/cloud` holds the
  account's use cases (sign-up and sign-in, the UI language in the account, files of any size in parts, snapshots, publishing,
  shares, the public page, the self-test); `src/features/source-files` the files; `src/features/packgen` the generator (the
  diagram kit, the prompts, the schemas, the quantity rules, the assembly) over its own small ports.
- **Ports.** `src/ports/cloud.ts` (`CloudServer`, `EntryTableServer`, `ConversationServer`), `src/ports/source-files.ts`
  (`DeviceFiles`, `Packages`, `FileHost`), and `RemoteRows.heads` / `getMany` (a pull reads keys and versions, then only the rows
  that changed), implemented in the memory and Supabase adapters and covered by the contract test.
- **Nothing a device holds is lost.** The sync keeps its meta keys (`meta:base`, `meta:unsynced`, `meta:legacy`, `meta:rowbox`,
  `meta:rowsync`, `meta:convoPulledAt`, `meta:lastSnapshot`), the session key and the IndexedDB stores (`noema-files`,
  `noema-packgen`) in the old form; compare-and-swap, the merged copies with a restore point first, the "in use" lease (the sync
  service's) and the page events `noema:remote` and `noema:pulled` are unchanged.
- **The old names stay through the bridge** (until no caller is left: since the P3 port `window.NoemaPackGen` has none, and the
  Roadmap builder calls `NoemaCore.packgen`). `NoemaCore.cloud`, `.sourceFiles` and `.packgen` are published as `window.NoemaCloud`,
  `window.NoemaSrcFiles` and `window.NoemaPackGen` with the old API; their methods reject with NoemaErrors (the English catalog
  text as message, `.network` on a network failure). `NoemaCloud` is a plain writable object, so the suites can stand in for its
  methods and `NoemaSrcFiles` reaches the cloud through it at call time. The generator rejects with the AI's own error, so a stop
  (kind `aborted`) still pauses a Roadmap step.
- **Bundles.** The cloud and the files are on the start path (`build/app.js`, budget 704 KB); the generator is the lazy piece
  `build/packgen.js`, loaded the first time a step is built without a Claude key.

## Consequences

The three old files and their script tags are gone; the start path loads 95 KB less of old script and 60 KB more of
`build/app.js`. Callers move from the old names to `NoemaCore.*` as their own files are ported; the globals go when no caller is
left. The prompts of the generator are unchanged word for word.
