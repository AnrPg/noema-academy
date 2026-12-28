/* noema-academy — the TypeScript build (npm run build): every bundle of src/ with esbuild, into build/ (git-ignored).

   THE ENTRY LIST lives here and only here (ENTRIES below, plus every src/**\/*.worker.ts found on disk). An entry whose source
   file does not exist yet is skipped with a notice, never an error: helpers add their composition roots over time.

   Output (build/):
     app.js        src/composition/app.ts — the page's core. A classic IIFE script: it runs synchronously, in order, before the
                   older engine/*.js scripts, and sets window.NoemaCore (the phase bridge, deleted in phase 3).
     pwa.js        src/composition/pwa.ts — registers the service worker and shows "update ready" (the site only).
     worker.js     src/composition/worker.ts and every <name>.worker.ts — one self-contained IIFE per Worker.
     sw.js         src/composition/sw.ts — the ONE service worker (app shell + Python files). tools/build.py writes the site's
                   /sw.js from it, with the precache list and the build hash in front.
     harness.js    src/composition/harness.ts — window.NoemaCore = { contracts, engines } for a page that is not the app: the
                   skill's activity host (activity_host/noema-core.js) and the test pages that host one activity. Not in the site.
     ui.js         src/composition/ui.ts — the app's UI root (src/composition/ui-root.ts: Lit, the kit, the frame and the shell's
                   screens, window.Noema / NoemaThemes / NoemaShell; the areas' screens of src/features/<name>/ui with their data
                   ports, e.g. src/composition/roadmaps-ui.ts), right after app.js (which holds the i18n runtime, NoemaI18n) and the English catalog.
     engines.js, contracts.js, author.js  the lazy pieces (kind "lazy", below): every engine's code; the compiled data contracts
                   and the content checks (src/composition/contracts.ts) — app.js keeps only the learning log's event contract
                   (src/contracts/page.ts, pageContracts below); the activity author (src/composition/author.ts, #/author).
     community.js  the lazy piece of the community screens (src/composition/community-piece.ts: search, vault, people, ⚑
                   reports, #/engines, Explore and sharing, Lit on the kit), run the first time one of them opens.
     ui-kit.js     src/composition/ui-kit.ts — the kit's demo on #/ui-kit (a local host only; kind "dev").
     lang-activities.js  src/composition/lang-activities.ts — the screens of area 5 (languages and activities, src/ui/screens/
                   languages-activities.ts), kind "lazy": the shell loads it on the first language page (NoemaShell.area5). It
                   brings no Lit and no kit of its own: those are build/ui.js's (src/composition/ui-shared.ts, uiShared below).
     lesson-updates.js  src/composition/lesson-updates-piece.ts — 💬→📖 the windows and the service of lesson updates, kind "lazy"
                   on build/ui.js's Lit: NoemaShell.lessonUpdates loads it the first time one is opened.
     learner.js    src/composition/learner-piece.ts — the learning loop and the learning helpers' operations (learn.*, agents.*,
                   src/composition/learner-loop.ts), kind "lazy": NoemaCore.learner loads it the first time Today or Progress asks.
     inst.js       src/composition/inst-piece.ts — the institutions area (#/inst, docs/adr/054), kind "lazy" on build/ui.js's Lit
                   and kit: the door in build/ui.js (src/composition/inst-door.ts) runs it the first time the page opens, only
                   when the site's config switches the area on.
     workshop.js   src/composition/workshop-piece.ts — the code workshop (#/playground, docs/adr/056), kind "lazy" with
                   `shared: 'runtimes'`: the code@1 modules it reuses are read from build/runtimes.js (runtimesShared below), which the
                   page runs first; both carry the stamp of those modules, and the piece refuses another build's runtimes.js.
     roadmap-services.js  src/composition/roadmap-services-piece.ts — 📥 importing a map, 📚 From your sources and the owner's
                   side of sharing, kind "lazy" with `shared: 'app'`: the kernel and the Roadmaps domain it builds on are read
                   from build/app.js (src/composition/app-shared.ts, uiShared below with its table), so one NoemaError class.
     roadmap-dialogs.js  src/composition/roadmap-dialogs-piece.ts — 🧭 the Roadmap dialogs (src/features/roadmaps/ui/dialogs),
                   kind "lazy" on build/ui.js's Lit: NoemaShell.roadmaps (window.NoemaCurMap) loads it the first time one opens.
     art.js        src/composition/art.ts — the characters' pictures (src/ui/art), kind "lazy": build/ui.js starts it while the page
                   loads and the app's start waits for it before the first face (src/composition/art-door.ts, window.NoemaArt).
     images.js     src/composition/images-piece.ts — the picture finder (src/features/images), kind "lazy": window.NoemaImgLib loads
                   it at the first picture search in the browser (src/composition/images-door.ts).
     authoring.js  src/composition/authoring-piece.ts — the content contract's texts (tools/CONTENT_SPEC.md, docs/VISUAL.md), kind
                   "lazy": NoemaCore.authoring.spec() runs it the first time a pack is generated in the browser.
     viewer.js     src/composition/viewer.ts — 👁 the file viewer (src/features/viewer: its readers, libraries' loader and screen),
                   kind "lazy" on build/ui.js's Lit: NoemaCore.viewer loads it the first time a file is opened or read.
     art.js        src/composition/art.ts — the characters' pictures (src/ui/art), kind "lazy": build/ui.js starts it while the page
                   loads and the app's start waits for it before the first face (src/composition/art-door.ts, window.NoemaArt).
     images.js     src/composition/images-piece.ts — the picture finder (src/features/images), kind "lazy": window.NoemaImgLib loads
                   it at the first picture search in the browser (src/composition/images-door.ts).
     ai.js         src/composition/ai-piece.ts — the AI providers' adapters (Claude, Gemini), kind "lazy" with `shared: 'app'`: the
                   app's AI port (src/composition/ai-door.ts) runs it the first time an AI is asked something.
     account.js    src/composition/account-piece.ts — the account pages (Me › Profile, AI, Data and sync, Help:
                   src/features/account), kind "lazy" on build/ui.js's Lit: NoemaCore.accountUi loads it the first time one opens.
     roadmaps-node.cjs  src/composition/roadmaps-node.ts — the Roadmaps domain and the bridges' lookup, CommonJS, for the node
                   suites that run the older Roadmap files in a vm (tests/roadmaps_core.js). Not in the site.
     engines-node.cjs  src/engines/node.ts — the engine library with every engine in hand, CommonJS, for the node suites
                   (tests/engines.cjs). Not in the site.
     langcore.js   src/composition/langcore.ts — the language runtime (src/features/languages/domain, the port of engine/langcore.js)
                   as an IIFE that sets globalThis.NoemaLang, its words through NoemaI18n. Kind "lazy": NoemaCore.languages.runtime()
                   runs it the first time a language course opens (engine/app/languages.js); engine/langcore.js is deleted.
     langcore-node.cjs  src/composition/langcore-node.ts — the same for Node: require(…) is the NoemaLang object, its words English
                   (tools/i18n/node.js): the node suites, the tools (tools/lang_stamp.js, lang_readback.js, lang_strict_report.js)
                   and the skill noema-language-builder (as scripts/langcore.js); tools/lang_golden.mjs compares it with the golden
                   fixtures of the old runtime (tests/fixtures/lang-golden). Not in the site.
     noema-tools.cjs  src/composition/noema-tools.ts — the Node bridge of the Python tools (tools/noema_core.py): the content
                   checks (src/features/content) as a CLI. The skill zip carries it as scripts/noema-tools.cjs. Not in the site.
     engine/tokens.css  the design tokens (src/ui/tokens, tools/tokens.mjs), written next to engine.css on every build.
     (the Claude connector, src/composition/connector.ts, is bundled by tools/connector_bundle.mjs: it needs the data
      tools/build.py collects, so build.py runs it → dist/functions/mcp.mjs)
     *.map         source maps (linked); meta.json (esbuild's metafile); manifest.json (what was built, sizes, the build hash).

   Why IIFE and no code splitting for the browser bundles: the app bundle must run synchronously before the older scripts
   (a module script is deferred, so window.NoemaCore would not exist yet when build/ui.js and the older scripts start).
   esbuild bundles every import() of a string literal INTO the IIFE (it resolves to a promise of the module, as with
   splitting), so engine code may already use import() for lazy parts: the day the app becomes an ES module (phase 3, no
   bridge), turning on `splitting` here makes those imports real chunks without a change in src/. Workers are classic
   IIFE scripts the page starts from their URL (build/<name>.js); the app is served over http(s) only (ADR 003).
   (The connector stays one ESM file: Netlify treats every top-level file of the functions directory as a function.)

   The engine library (src/engines) is split: build/app.js holds the expression language, the catalogue and every engine's
   manifest (NoemaCore.engines answers at once); the code of every engine, its Worker bundle (a string: noemaWorkers below)
   and the schema kernel are build/engines.js (kind "lazy"), which the page runs the first time NoemaCore.engines.load() or
   schema() needs it (src/engines/lazy.ts) — the start path never downloads or parses them (docs/ARCHITECTURE.md).

   Minification is whitespace and names only, never syntax (minifySyntax): it would rewrite arithmetic (constant folding,
   reordered operands), and the engines must compute every double exactly as their source writes it (the golden outputs of
   tests/fixtures/parity hold them to their numbers bit for bit).

   Every bundle has a size budget (KB, minified) and the build FAILS when one is exceeded: raise a budget only on purpose.

   Usage: node tools/esbuild.mjs [--quiet]     (npm run build; npm run dev rebuilds with watch()) */
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeTokensCss } from './tokens.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.join(ROOT, 'build');
const BROWSERS = ['chrome111', 'edge111', 'firefox114', 'safari16.4']; // Baseline 2023: the oldest browsers the site supports

/** kind: page = a script of the site; worker = a Worker of the app; sw = the service worker;
    harness = a browser script for pages other than the app (not in the site); dev = a browser script the development pages load
    on demand (not in the site); node = a bundle for Node (format esm | cjs); a lazy piece is an IIFE script unless its format is esm (a module the page loads with import())
    @typedef {{ name: string, in: string, kind: 'page' | 'lazy' | 'worker' | 'sw' | 'harness' | 'dev' | 'node', out: string, budgetKB: number, format?: 'esm' | 'cjs', shared?: 'ui' | 'inst' | 'runtimes' | 'app', templates?: 'collapse', defaultExport?: true, without?: string[] }} Entry */
/** defaultExport (a cjs node bundle): module.exports is the entry's default export itself (require(…) gives that object, as the older
    CommonJS files did), not a namespace with a `default` field */
/** lazy = a script of the site the page runs only when it needs it (build/<name>.js, loaded by URL) */
const APP_KB = 944; // 944: P4 review 2 S10's 928 + main's 16 KB below; the built 919.7 KB + 8 KB of room, since the AI adapters left for build/ai.js (review 1 R5); + 16 KB the language courses through Claude (NoemaCore.languages.courseJobs: src/features/languages/application/course-jobs.ts; engine/lang/95_claude.js deleted, P2 G5); + 8 KB (P4 rebased onto #212): main's language-progress fixes took the room left above the P4 stack (app.js 931.7 KB); + 56 KB (P4, ADR 068): the account's cloud (sign-in, files, snapshots, sharing), its key/value and conversation channels and the subject's files (NoemaCloud, NoemaSrcFiles: src/composition/cloud.ts, source-files.ts), from the deleted engine/cloud.js and engine/srcfiles.js (95 KB of start-path scripts gone; the generator of engine/packgen.js is the lazy build/packgen.js); + 16 KB (P4, ADR 066): the learner's own AI (NoemaCore.ai, window.NoemaLLM / NoemaClaude: keys, JSON answers, the reply language, src/features/ai; engine/llm.js and engine/claude.js, 66 KB of start-path scripts, deleted; the pack builder is build/pack-builder.js); + 24 KB (P4, ADR 065): the 文A word-finding core (NoemaCore.bridges.wordlink), NoemaCore.authoring, the conversation store (NoemaCore.conversations) and the i18n runtime (window.NoemaI18n), from the deleted engine/wordlink.js, engine/convos.js and engine/i18n.js (41 KB of start-path scripts); − 40 KB (review L-2 of P3): importing a map, From your sources and the owner's and the invitations' side of sharing moved to the lazy build/roadmap-services.js (src/composition/roadmap-services-door.ts; app.js 840.6 → 783.9 KB), the budget lowered to keep 16 KB of room; + 16 KB the language courses' progress on the learning log (LanguageProgress, its fold, the SM-2 → FSRS-6 replay: NoemaCore.languages.progress and the runtime's hook; ADR 053); + 16 KB the services of an open language course (NoemaCore.languages.speech, .translit, .claude, phase P1 wave 3: synchronous at the learner's click); 840: + 104 KB (TD-13, P3 L2): the Roadmaps' services — jobs for the Claude app, sharing, importing a map, From your sources (src/features/roadmaps/application, NoemaCore.roadmaps.jobs/share/import/sourcePlan) — from engine/curjobs.js, curshare.js, curimport.js and sourceplan.js (172 KB of start-path scripts deleted); + 56 KB (TD-13, P3 L1): the Roadmap builder, its step generator and its map editor (src/features/roadmaps/application curriculum.ts, generation.ts, editing.ts; NoemaCore.roadmaps.curriculum = window.NoemaCurriculum), from engine/curriculum.js (75 KB of start-path script deleted); + 40 KB the 6 language-progress event types of the learning log (lang.*, noema.events/v1: a language course's progress as events, FSRS-6; ADR 053), whose compiled contract is on the start path like every event's; + 54 KB attempt v2 and the 9 learner-action event types of the learning log (noema.events/v1: error.cause_reported, hint.used, self_explanation.given, prediction.recorded, reflection.recorded, study_method.chosen, alternative.chosen, disagreement.recorded, tutor.exercise_graded; ADR 025), whose compiled contract is on the start path like every event's; + 2 KB indexed sources (rag:<id> pp. a–b) counted in a step's material coverage (roadmaps/domain/agents.ts indexedFiles); + 4 KB the Roadmap chapters lined up with their pack (roadmaps/domain/chapters.ts alignPackChapters, matchChapters); + 8 KB the device store (src/adapters/browser/kv-mirror.ts: the account in IndexedDB, no 5 MB cap); + 20 KB (TD-13 C): the 🌐 translator, the 文A bridges' service and the viewer's door (NoemaCore.mt, .bridges, .viewer), from engine/mt.js and engine/bridge.js (64 KB of start-path scripts deleted); + 8 KB the Roadmaps domain's chapters added to a step and its languages (chapters.ts); + 24 KB (area 4, phase 3): the community's eager half (the search's, the vault's and the reports' models, the host; the screens are build/community.js); + 8 KB the language courses service (NoemaCore.languages). The core of the start path (with build/ui.js): phase 2's core (the learning log, sync, read models, Roadmaps
// with the agents' prompts that left engine/curriculum.js, community: about 360 KB) and the learning log's event contract
// (about 140 KB), the engines' catalogue (about 28 KB) and the language courses before one is loaded (NoemaCore.languages, about 5 KB); the engines, the other contracts and the content checks are lazy pieces.
// 520 since the runtimes' manifests (src/runtimes) and the study pages' bridge and route table (src/composition/study-ui.ts) joined it
/** @type {Entry[]} the bundles (the one place that names them) */
export const ENTRIES = [
  { name: 'app', in: 'src/composition/app.ts', kind: 'page', out: 'app.js', budgetKB: APP_KB }, // the core, the expression language and the engines' catalogue
  { name: 'engines', in: 'src/composition/engines.ts', kind: 'lazy', out: 'engines.js', budgetKB: 4096 }, // every engine's code and Worker text + the schema kernel: loaded when first needed (src/engines/lazy.ts)
  { name: 'community', in: 'src/composition/community-piece.ts', kind: 'lazy', shared: 'app', out: 'community.js', budgetKB: 640 }, // the community screens (Lit and the UI kit with them): loaded when one is first opened (src/composition/community-app.ts)
  {
    name: 'runtimes',
    in: 'src/composition/runtimes.ts',
    kind: 'lazy',
    out: 'runtimes.js',
    budgetKB: 528,
    without: ['src/runtimes/tool-task/runtime.ts'],
  }, // the activity runtimes' code (src/runtimes): loaded when an activity first needs one (ACT.runtime) (528: the server runner's screens, ADR 072 "The screens" — code@1's server languages through code.run_server, the device's operations transport for it, the console's status line and the compilers' messages, 515.8 KB built; 504 since review T22 of tool tasks: tool-task@1 is build/tools.js below, `without` leaves its code out of this file, 585 → 486 KB — 600 while it was here)
  { name: 'tools', in: 'src/composition/tools-piece.ts', kind: 'lazy', out: 'tools.js', budgetKB: 324 }, // tool-task@1 (324: phase 4's marking, the diagnosis after the score and S1-GRD merged, the typed client of noema-api grew by their operations to 320.2 KB built; 320: this budget and phase 4 of the institutions plan's 240 met in one merge, the typed client of noema-api added about 4 KB on top of 312; 312: the screens of a program on the learner's computer, docs/adr/084 "The screens" — the task with its strip, the blocker card, Pop out, the Noema Helper's three steps, Settings › Devices and the place per course, with their styles, 303.5 KB built; 264: the Noema Companion and fusion@1, docs/adr/083 and 084 — the Companion's contracts and its loopback adapter, the companion probe tool, Fusion's probe parser and the device gateway's checks on the learner's computer with learn.tool_nonce, 259.2 KB built; 236: blender@1 and wireshark@1, docs/adr/072 "Phase 5" — their descriptors with the probes' snapshot paths and the images they may name, 230.3 KB built; 228: the second review of phase 4, ADR 072 — a refused desktop's words by the server's rule, the test's refusal, a TURN renewal with the same expiry skipped (S7, S11), 224.2 KB built; 224: desktop@1's screen, docs/TOOL_TASKS.md §20, owner's picks 4 B and 5 A — the pill, the fallback toast, view only on a phone, the stream policy and the Selkies client (WebRTC signalling, the data channel's input, the keysyms), Settings › Advanced with Test my connection, the stream gateway and the loader of build/vnc.js, with their styles, 218.5 KB built; 184: terminal@1's screen, ADR 072 "Phase 4b" — the folded step, the session's states and overlays, Restart, the terminal's gateway and the loader of build/terminal.js, with its styles, 175.6 KB built; review T22, ADR 057 "The screens"; 151.5 KB after review 2 — the stale result, the kept menu, the masked field's fallback, the storage errors told from bugs —, 8.5 KB of room; 145 KB: the styles 20, the runtime and its screens 55, the AWS adapter with SigV4 and XML 17, the assertion engine and the catalogue 17, the errors and the HTTP transport 14): its runtime and screens (the full-screen task, linking, Settings › Accounts), its styles as text (put into the page once, not in engine.css), and the device's tools — the AWS adapter at the learner's LocalStack with SigV4 and the XML reader, the DeviceSecrets vault, the linked tools' service, the check through our API with its HTTP transport and the operations' kinds; loaded by build/runtimes.js (src/composition/tools-door.ts) the first time a tool task or #/me/tools needs it
  { name: 'terminal', in: 'src/composition/terminal-piece.ts', kind: 'lazy', out: 'terminal.js', budgetKB: 352 }, // the terminal of a terminal task (terminal@1, docs/adr/072 "Phase 4b"): xterm.js 6 with its fit add-on (MIT, pinned) and xterm's styles as text, about 345 KB of it xterm's own; run by build/tools.js (src/composition/tools-piece.ts) the first time a terminal task opens its terminal, never on another page
  { name: 'vnc', in: 'src/composition/vnc-piece.ts', kind: 'lazy', format: 'esm', out: 'vnc.js', budgetKB: 200 }, // (200: 193.9 KB built, nearly all of it noVNC's own — its decoders, inflator and the RA2 crypto) the compatible stream of a desktop task (desktop@1, docs/TOOL_TASKS.md §20): noVNC's RFB client (@novnc/novnc 1.7.0, MPL-2.0, pinned, bundled unchanged) behind the KasmVNC adapter; an ES module (noVNC has a top-level await), loaded with import() by build/tools.js the first time a desktop task or Test my connection needs KasmVNC, never on another page
  { name: 'contracts', in: 'src/composition/contracts.ts', kind: 'lazy', out: 'contracts.js', budgetKB: 2344 }, // (2344: blender@1 and wireshark@1, docs/adr/074 — their descriptors with the probes' snapshot paths, the probe targets, blobs and dissections, and the desktop workspace's rules and warnings in the pack validator, 2320.9 KB built; 2320: terminal workspaces, ADR 072 "Phase 4b" — code.open_workspace and code.close_workspace, WorkspaceOpened and WorkspaceClosed, terminal@1's descriptor and the task's workspace in the pack validator, 2306.6 KB built; 2304: tool-task@1's Databricks, Fabric and Foundry descriptors with their snapshot paths, and the read-only SQL guard of the pack validator, ADR 057; 2288: the 6 language-progress event types lang.* of noema.events/v1, ADR 053; 2240: the error tags of distractors and the chapter's misconception library, with the error ontology they are checked against, CONTENT_SPEC Q4d, ADR 026; 2144: Q5d, the checks of picture exercises, cues, layout, variants and axes, docs/VISUAL.md §5 rule 9; 2112: the app's glossary — Wikidata items, the field of a pack, how a lookup answers each term, docs/GLOSSARY.md §3b; 2080: one card per idea (glossary.merge), DNA sequences are not acronyms and the drill builder of the glossary kit, docs/GLOSSARY.md; 2048: the multimedia registry, media/animation blocks and the animation and media-search rules, docs/MULTIMEDIA.md; 2016: the glossary rule (Q11), its schema and the lesson update's glossary op, docs/GLOSSARY.md; 1952: the four tools of tutor mode in noema.mcp-tools.v1, docs/TUTOR_MODE.md; 1920: the six tools of the index of sources in noema.mcp-tools.v1, docs/RAG.md; 1888: the answer-leak checks and bots; 1856: Q0 mentions, inherited known, the chapter checks in the audit; number prefixes, axis ticks, expression lines on series plots, the pictures' and fallbacks' words per language, map.plainText) the compiled data contracts and the content checks: loaded after the first screen, before a subject opens (src/contracts/lazy.ts)
  { name: 'study', in: 'src/composition/study-pages.ts', kind: 'lazy', shared: 'ui', out: 'study.js', budgetKB: 472 }, // the study area's pages (src/features/study/ui): loaded before the first subject opens (src/composition/study-ui.ts); 472 (P4 review 2 S10): the built 462.5 KB + 9.5 KB of room, since it reads build/app.js's and build/ui.js's modules instead of its own copies (review 1 R5); 512 since the subject engine (src/composition/subject-engine.ts, src/features/study/domain/open-subject.ts) left engine/src/40_views.js and the subject's start moved here from engine.js (P4, 2026-12-24, ADR 071); 504 since the activity core and its host left engine/src/32_activities.js for src/features/activities (P4, 2026-12-24, ADR 070); 480 since the open subject's page (src/features/subject: its state, settings, results inbox, help, ⚑ locator) moved here from engine/src/05–90 (P4 2026-12-24, ADR 069; engine.js 27 KB lighter); 472 since the #/run look-back and the traps' fix label met Q5d on main (2026-12-20); 440 since the ontology map's filters (a type of node alone, families of relation, the relations' filters) and the per-chapter view in the field's classification (2026-12-17, docs/GLOSSARY.md §5); 424 since the bookmarks, media frames, animation player and learner uploads (2026-12-16, docs/BOOKMARKS.md, docs/MULTIMEDIA.md); 400 since the glossary, the term drills and the ontology map (2026-12-16); 340 since the tutor chat's branches, files and formulas (2026-11-21)
  { name: 'author', in: 'src/composition/author.ts', kind: 'lazy', shared: 'app', out: 'author.js', budgetKB: 160 },
  { name: 'workshop', in: 'src/composition/workshop-piece.ts', kind: 'lazy', shared: 'runtimes', out: 'workshop.js', budgetKB: 96 }, // the code workshop (#/playground): its page, the SQL view and debugger, loaded on the first visit after build/runtimes.js (src/composition/shell/workshop-page.ts). The code@1 runners (the sandbox with sucrase, the Python harness, the py runner) are build/runtimes.js's, listed in RUNTIMES_SHARED of src/composition/runtimes.ts (runtimesShared below: 64 KB instead of about 380 KB, ADR 056)
  { name: 'editor', in: 'src/composition/editor-piece.ts', kind: 'lazy', out: 'editor.js', budgetKB: 640 }, // the code editor (CodeMirror 6 with Python, JavaScript/TypeScript and SQL): run by the editor door the first time a code editor opens (src/runtimes/code/editor-door.ts; docs/INTERACTIVE_CODE.md §5)
  {
    name: 'roadmap-services',
    in: 'src/composition/roadmap-services-piece.ts',
    kind: 'lazy',
    shared: 'app',
    out: 'roadmap-services.js',
    budgetKB: 80,
  }, // 📥 importing a map, 📚 From your sources and 👥 the owner's and the invitations' side of sharing (src/features/roadmaps/application import.ts, source-plan.ts, share-owner.ts and their domain), off the start path since review L-2 of P3: loaded the first time one is used (NoemaCore.roadmaps.import / .sourcePlan / .share, src/composition/roadmap-services-door.ts)
  { name: 'learner', in: 'src/composition/learner-piece.ts', kind: 'lazy', shared: 'app', out: 'learner.js', budgetKB: 272 }, // (272: phase-4 review 2 S1-R2-01 — every event marked for webhooks declares its whole data in src/contracts/events/catalog.json, which the bus carries (33 KB more of it), 260.1 KB built; 240: phase-3 review S1-14 — the bus carries only the learning loop's descriptors, learn.* and agents.* (src/contracts/operations/learner-registry.ts), not the whole registry: 212 KB built, 418 before; 418: the three phase-3 additions together, 413.4 KB built — the lesson plans' operations in the registry — plan.create_lesson_plan … plan.list_templates, pedagogy.suggest_from_class_data, with the outcomes, phases and pedagogy they carry, ADR 060; teacher development's eleven operations in the registry — rehearsals, simulations, replay, diagnoses, the profile, suggestions and the switch, ADR 062, 063; pedagogy at run time and teacher predictions in the registry — pedagogy.list_bindings, get_coverage, save_binding, publish_policy, preview_plan, explain_decision, plan.record_class_prediction, plan.list_class_predictions, ADR 064; 372: the phase-2 review round 2's operations and fields in the registry — iam.revoke_grant, comm.get_push_state, a notification's subject and link, iam.list_members q, paged relations, a tenant's named owner, the GrantRevoked event, R2-S1-01/04/11/14; 368: the operation learn.check_tool_task in the registry, a tool task checked in the learner's own account, with the assertion schema it carries, ADR 057; 360: the phase 2 review's operations and fields in the registry — tutor.list_my_clients, tutor.get_availability, tutor.list_bookings, pedagogy.list_my_corrections, an import's decisions, an excused learner, a ward's class titles; ADR 042, 046, 055; the IAM operations of members, roles, relations and names, audit.resume_erasure and export v2 in the registry, phase-2 review S1-04, S1-12, S1-13; 352: the learner's local day in the streak freeze, kernel/day.ts, P4 2026-12-24; 344: the pedagogy catalogue's five operations in the registry, ADR 055) the learning loop and the learning helpers' operations (learn.*, agents.*: the learner model, diagnosis, the session's next step, progress): loaded the first time Today or Progress asks (NoemaCore.learner, src/composition/learner-door.ts); 336 since the class picture's operations joined the registry it carries (2026-12-23, ADR 047), with room for the other phase-2 analytics   // the activity author (#/author): its forms, checks and files; loaded on the first visit (src/composition/shell/author-page.ts)
  { name: 'pwa', in: 'src/composition/pwa.ts', kind: 'page', out: 'pwa.js', budgetKB: 16 },
  { name: 'worker', in: 'src/composition/worker.ts', kind: 'worker', out: 'worker.js', budgetKB: 600 },
  { name: 'sw', in: 'src/composition/sw.ts', kind: 'sw', out: 'sw.js', budgetKB: 24 },
  { name: 'harness', in: 'src/composition/harness.ts', kind: 'harness', out: 'harness.js', budgetKB: 6544 }, // the contracts + the engine library (6544: the screens of a program on the learner's computer, docs/adr/084 "The screens", 6534.3 KB built; 6512: fusion@1 and the environment companion, docs/adr/084 — its descriptor and paths, Fusion's probe shape and parser, the pack's local in the validator, 6503.7 KB built; 6496: blender@1 and wireshark@1, docs/adr/072 "Phase 5" — their descriptors, the probes' shapes and parsers, the probe targets, blobs and dissections, 6481.4 KB built; 6480: desktop@1 and the streams' contracts and policy, docs/TOOL_TASKS.md §20, 6472 KB built; 6464: terminal workspaces, ADR 072 "Phase 4b" — terminal@1 and its contracts, 6451.5 KB built; 6448: code@1's server languages, the status line and the compilers' messages, ADR 072 "The screens", 6431 KB built; 6424: tool-task@1's review round 1 — on the screens' side the kept last result, the parts not read, the refused key, LocalStack's help, focus and the live region; on the server's side the safer pattern and SQL guards; 6400: tool-task@1's screens, the course's place and the watched steps, ADR 057 "The screens"; 6368: tool-task@1 — its runtime, the assertion engine, the tool catalogue and the AWS prepare reader, the event ToolTaskChecked, ADR 057; 6344: the debugger's guards and weak references, review 2 of the workshop X3/X4/X9; 6336: the 6 language-progress event types lang.* of noema.events/v1, ADR 053; 6272: code@1 — its runtime inline with sucrase, the TypeScript → JavaScript step, ADR 052; 5984: attempt v2, the learner-action events, the error tags and the misconception library, ADR 025–026; 5888: Q5d, the checks of picture exercises (visual.ts); 5856: the app's glossary; 5824: glossary.merge and the drill builder; 5792: the multimedia contracts and rules; 5760: the glossary rule and schema; 5696: tutor mode's tool contracts; 5664: the index of sources' tool contracts)
  { name: 'ui', in: 'src/composition/ui.ts', kind: 'page', shared: 'app', out: 'ui.js', budgetKB: 648 }, // (648: the visible part of the screen and every dialog, menu and popover kept inside it, src/ui/core/viewport.ts, 645.9 KB built; 640: Settings › Devices, its item and the page's door, src/composition/shell/devices-page.ts, docs/adr/084 "The screens", 636.2 KB built; 636: the spaces of model Γ, docs/adr/073 — the switcher on the space's name, a space's sections as the tabs, "More" on phones and #/spaces, src/composition/inst-door.ts; 628: P2's +8 KB, the Languages tab in the frame, src/composition/shell/languages.ts, from the deleted engine/app/languages.js; 620, P4 review 2 S10: the built 610.9 KB + 9 KB of room, since it reads build/app.js's modules instead of its own copies, review 1 R5; 648: P4, ADRs 065–071: 文A word linking, the reactions, the engine scope and the doors of the lazy P4 pieces, from the deleted engine/wordlink.js, react.js, art.js and engine/src; 636: 636: Settings › Accounts of tool tasks, ADR 057; 628, review L2-4 of P3: the typed areas reach the Roadmap services by their own types — the views of the services' values and the checks of what the screens hand back, src/composition/roadmaps-ui-views.ts — instead of unchecked casts; 620: Settings › Linked tools, the tools page #/me/tools of tool tasks, ADR 057; 612, TD-13 A/B: the library, the Shelf's chips, the subject picker, sharing, Explore and the study area's adapter — src/features/library, community, study and src/composition/{library,community,study}-area.ts — from the deleted engine/app/library.js, community.js and study.js, 109 KB of start-path scripts gone; 528, TD-13 B: the Roadmaps and Claude area — Knowledge, a map's page and overlays, ✨ the Claude guides, the connector's consent — from the deleted engine/app/roadmaps.js (51 KB loaded beside it before); 480: the Roadmap dialogs' door and data port, NoemaShell.roadmaps, whose dialogs are build/roadmap-dialogs.js, from the deleted engine/curmap.js; 472: the learning loop on Today and Progress — the next step and why, the alternatives, the quiet helpers, the skills, mistakes and metacognition stages, src/ui/screens/shell/learning.ts; their operations are build/learner.js; 456: the 🔔 rows and news of lesson updates, src/composition/lesson-updates-door.ts, 2026-11-21; 448: the treasure map laid out across its room — measured titles, crossing minimisation, lanes for long paths; 440, TD-13 C: the 🌐 and 文A screens, NoemaShell.mt and .bridge, from the deleted engine/mt.js and engine/bridge.js) the app's UI root: Lit, the kit, the frame and the shell's screens (src/ui), the Roadmap screens (src/features/roadmaps/ui), the tutor's conversations window (src/features/tutor/ui/conversations.ts; 400 since it joined; 408: the public Roadmaps and the review of a shared Roadmap's changes, from engine/curmap.js); 480: the code workshop's page, its Workshop tab and who sees it, and the Settings switch, src/composition/shell/workshop-page.ts, 2026-12-24 — its screen is build/workshop.js; 472: the learning loop on Today and Progress — the next step and why, the alternatives, the quiet helpers, the skills, mistakes and metacognition stages, src/ui/screens/shell/learning.ts; their operations are build/learner.js; 456: the 🔔 rows and news of lesson updates, src/composition/lesson-updates-door.ts, 2026-11-21; 448: the treasure map laid out across its room — measured titles, crossing minimisation, lanes for long paths; 440, TD-13 C: the 🌐 and 文A screens, NoemaShell.mt and .bridge, from the deleted engine/mt.js and engine/bridge.js) the app's UI root: Lit, the kit, the frame and the shell's screens (src/ui), the Roadmap screens (src/features/roadmaps/ui), the tutor's conversations window (src/features/tutor/ui/conversations.ts; 400 since it joined; 408: the public Roadmaps and the review of a shared Roadmap's changes, from engine/curmap.js)
  { name: 'ui-kit', in: 'src/composition/ui-kit.ts', kind: 'dev', out: 'ui-kit.js', budgetKB: 256 }, // the kit's demo; loaded only on #/ui-kit
  {
    name: 'lang-activities',
    in: 'src/composition/lang-activities.ts',
    kind: 'lazy',
    shared: 'ui',
    out: 'lang-activities.js',
    budgetKB: 512, // 544 → 512 KB, review 1 of the P2 base (P2-R1-01, -08): the course's whole page goes and its sheets are minified as text (tools/esbuild.mjs textEol), 489.5 KB built after review 2 (the screens make the adapter's parts); 256 → 384 KB: P2 moved the course's old views into this piece (engine/lang/*.js 433 → 208 KB, engine/langui.js shrinks as much); 384 → 448 KB: the lead step moves the course's shell, router, home, lanes, aspects and frame here (engine/lang 1,539 → 555 lines); 448 → 544 KB: the last step moves the course runtime (engine/lang/00_base.js → src/adapters/lang-legacy/base*.ts) and the language courses' sheet (engine/langui.css, 85 KB as text: src/composition/lang-css.ts) here, engine/langui.js and .css are no longer built (541.4 KB built)
  }, // the screens of languages and activities on build/ui.js's Lit and kit; loaded on the first language page
  { name: 'authoring', in: 'src/composition/authoring-piece.ts', kind: 'lazy', shared: 'app', out: 'authoring.js', budgetKB: 128 }, // the content contract for packs generated in the browser (tools/CONTENT_SPEC.md + docs/VISUAL.md as text, ~105 KB): NoemaCore.authoring.spec(), loaded the first time a pack is generated
  { name: 'art', in: 'src/composition/art.ts', kind: 'lazy', shared: 'app', out: 'art.js', budgetKB: 192 }, // the characters' pictures (src/ui/art: mascots, landscapes, glyphs, collections, line icons), from the deleted engine/art.js (198 KB): build/ui.js starts it while the page loads (src/composition/art-door.ts)
  { name: 'images', in: 'src/composition/images-piece.ts', kind: 'lazy', shared: 'app', out: 'images.js', budgetKB: 32 }, // the picture finder for window.NoemaImgLib's search (src/features/images), from the deleted engine/imglib.js (19 KB): loaded at the first search in the browser (src/composition/images-door.ts)
  { name: 'packgen', in: 'src/composition/packgen-piece.ts', kind: 'lazy', shared: 'app', out: 'packgen.js', budgetKB: 48 }, // the generator of browser-made packs (Gemini) for a Roadmap step, from the deleted engine/packgen.js: loaded the first time a step is built without a Claude key (NoemaCore.packgen, src/composition/packgen-door.ts)
  { name: 'ai', in: 'src/composition/ai-piece.ts', kind: 'lazy', shared: 'app', out: 'ai.js', budgetKB: 24 }, // the AI providers' adapters (src/adapters/claude, src/adapters/gemini, about 15 KB): off the start path since P4 review 1 R5, loaded the first time an AI is asked something (src/composition/ai-door.ts)
  { name: 'pack-builder', in: 'src/composition/pack-builder.ts', kind: 'lazy', shared: 'app', out: 'pack-builder.js', budgetKB: 48 }, // "Create with Claude" (src/features/pack-builder: its prompts, the Claude agent, the web pictures, the jobs' store): loaded the first time a job is made, run or listed (NoemaCore.ai.claude)
  { name: 'xapi', in: 'src/composition/xapi-piece.ts', kind: 'lazy', shared: 'app', out: 'xapi.js', budgetKB: 32 }, // the learning record as xAPI 1.0.3 and the course as a cmi5 package (src/adapters/xapi, ADR 021), from the deleted engine/src/43_xapi.js: loaded after the page (window.NoemaXAPI) or the first time NoemaCore.xapi exports
  { name: 'viewer', in: 'src/composition/viewer.ts', kind: 'lazy', shared: 'ui', out: 'viewer.js', budgetKB: 64 },
  {
    name: 'roadmap-dialogs',
    in: 'src/composition/roadmap-dialogs-piece.ts',
    kind: 'lazy',
    shared: 'ui',
    out: 'roadmap-dialogs.js',
    budgetKB: 128,
  }, // 🧭 the Roadmap dialogs (src/features/roadmaps/ui/dialogs: a new Roadmap and its planning, subjects on steps, the step editor and sources, importing a map, the settings), from the deleted engine/curmap.js (89 KB of start-path script); loaded the first time one opens (NoemaShell.roadmaps, alias window.NoemaCurMap)
  {
    name: 'lesson-updates',
    in: 'src/composition/lesson-updates-piece.ts',
    kind: 'lazy',
    shared: 'ui',
    out: 'lesson-updates.js',
    budgetKB: 96,
  }, // 💬→📖 a chat used to improve a lesson (docs/LESSON_UPDATES.md): the windows, the service, the gate; loaded the first time one is opened (NoemaShell.lessonUpdates)   // 👁 the file viewer (src/features/viewer: readers, libraries' loader, screen) on build/ui.js's Lit; loaded the first time a file is opened or read (NoemaCore.viewer)
  { name: 'account', in: 'src/composition/account-piece.ts', kind: 'lazy', shared: 'ui', out: 'account.js', budgetKB: 64 }, // the account pages (Me › Profile, AI, Data and sync, Help: src/features/account, from engine/src/70_account.js) on build/ui.js's Lit; loaded the first time one opens (NoemaCore.accountUi)
  { name: 'inst', in: 'src/composition/inst-piece.ts', kind: 'lazy', shared: 'ui', templates: 'collapse', out: 'inst.js', budgetKB: 124 }, // (124: 121.4 KB built when phase 4's screens met phase 5's (UI-5: the areas prog, lms, grad, cred and qa, their lists of screens, the Organisation's academic groups and the learner's Grades in groups) in one merge; 116: 112.4 KB built with phase 4's review round 2 (S3-R2-11 the phone's list of a section's pages, S3-R2-12 a screen the role can't open, S3-R2-09/10 the institution's words in every message, S3-R2-14 the head of a week's day); 112: phase 4's screens (UI-4: the areas school, enrol, course, comm, load, exam, reports, their lists of screens and the spaces' new sections) and UI-6's training screens met in one merge, 104.9 KB built; 106: review 1 of phase 5's screens — the line of the learning platform a tab came from (S2-12), the learner's Grades and Organisation's academic pages in groups and a teacher's catalogue under Teaching (S2-16), the base of the screens shown in views (S2-19), 104.9 KB built; 104: the phase-3 review round 4 (sub-tab short names, the tucked tutor) with S1-HIER's units on main; 96: each area's screens are their own piece below since the phase-2 review, S3-16; 256 while it held them all) the institutions area (docs/adr/054): its frame, the typed client of noema-api and its HTTP transport, and every area's list of screens (src/features/*/ui/inst.ts; their elements are the pieces below) on build/ui.js's Lit and kit; loaded the first time #/inst opens (src/composition/inst-door.ts), only when the site switches the area on
  // each area's screens of the institutions area (phase-2 review S3-16, docs/adr/054): build/inst-<area>.js, on build/inst.js's
  // frame and kit (src/composition/inst-shared.ts) and build/ui.js's Lit, loaded the first time a screen of that area opens
  // (teach, catalog, training: phase 3's Teaching page and lesson plans, the pedagogy catalogue, teacher training; UI-3)
  // (reports, UI-4: the school's reports, learning across the school, course evaluations, exports and the LRS, wellbeing alerts)
  // (prog, lms: phase 5's programmes and registration, and the learning platforms, docs/adr/103; grad, cred, qa: its
  // graduation and transcripts, certificates and credentials with the public check and My learning's credentials, and
  // quality assurance)
  ...[
    'tutor',
    'class',
    'assign',
    'grades',
    'admin',
    'notify',
    'teach',
    'catalog',
    'training',
    'school',
    'enrol',
    'course',
    'comm',
    'load',
    'exam',
    'reports',
    'prog',
    'lms',
    'grad',
    'cred',
    'qa',
  ].map(area => ({
    name: 'inst-' + area,
    in: `src/composition/inst-${area}-piece.ts`,
    kind: 'lazy',
    shared: 'inst',
    templates: 'collapse',
    out: `inst-${area}.js`,
    // teach, 104: 96.1 KB built with the dead ends of a plan (phase-3 review S3-05: the head's title and minutes, Duplicate,
    // Archive and Unarchive, Delete draft with its question, the list's Archived filter, the archive offer after a draft
    // review; 88.6 before), with room for the Teaching tiles and the list's own/all filter (S3-08); 92 before: the Teaching page and the seven lesson-planning screens (the editor with its check and fixes, the three
    // steps of the pedagogy, outcomes and coverage, Claude's draft beside the plan, predictions, the policy and "Why this?"),
    // opened together when a teacher plans (UI-3); 86.5 KB built since the phase-3 review round 1 (S3-01 the publish
    // question and the review first, S3-02 unsaved phases kept, S3-03 exercises by name and their picker, S3-07 Take all,
    // S3-10 the template's preview, S3-15 minutes checked; 76.9 before, budget 80); admin, 76: each term's ⓘ on Edit Ontology terms
    // with its two worked examples (72.8 KB built; 72 before: Edit Ontology terms, the institution's own words, docs/adr/073); school, 92: 88.9 KB built with phase 4's review round 2 (S3-R2-01 the
    // calendar's table that stacks, S3-R2-04 a failed shared read not kept, S3-R2-07 the team's address); 88 before: phase 4's six setup screens (UI-4: structure with its tree and
    // roles, the calendar's table and month/week preview, branding's three steps, rooms with the week, the free-room search
    // and the plan, sign-in's two tabs, import with its preview; 80.3 KB built) on the admin area's form rules; every
    // other area 64
    // course, 96: phase 4's courses and timetable (UI-4, docs/adr/078, 080, 081, 085) — the library with its approvals,
    // copying a course with its checklist, the dated syllabus and its edit overlay, the timetable's three views and the
    // calendar feed, groups with their overlay, the live lesson's control, learner and projector views, attendance with its
    // check-in QR (a QR encoder of its own) and its summary; 83.8 KB built;
    // comm, 64: phase 4's announcements, conversations, office hours with their
    // week grid and the public profile (docs/adr/082, 088); load, 64: the homework load's week, meters and heat map and the
    // oral checks with a hand-in's writing history (docs/adr/086), on comm's screen kit; every other area 64
    // exam, 96: phase 4's exams (src/features/assessment/ui, UI-4: the exams of a term
    // as a list and as days, the blueprint's grid, variants, accommodations, the rubric sheet, blind marking, appeals, item
    // analysis and the diagnosis after the score is final, with the learner's and family's pages), each screen in two or
    // three views; every other area 64
    // grades, 92: 88.3 KB built when phase 4's gradebook met phase 5's marks sent to a learning platform (docs/adr/103) in
    // one merge; 84: phase 4's "Grades & reports" — the gradebook's early warnings and
    // their digest, progress reports (list, one by one, the family's view), normalisation with its undo and the portfolio,
    // 78 KB built; every other area 64
    // and the plan, sign-in's two tabs, import with its preview; 80.3 KB built) on the admin area's form rules; training,
    // 176 (166 KB built): UI-6's screens (docs/adr/098–100): the training home in three groups, the advisor's week,
    // reflecting on a lesson, insights, progress & reviews, badges, a virtual class and its debrief, the practicum,
    // difficult conversations, observations and practice groups; cred, 80: phase 5's seven screens of credentials with the
    // public check and My learning's credentials, and the QR encoder the PDF prints with (src/features/credentials/domain/vc/
    // qr.ts) for the check and wallet QR codes on screen (docs/adr/103); every other area 64
    budgetKB:
      area === 'teach'
        ? 104
        : area === 'grades'
          ? 92
          : area === 'course'
            ? 96
            : area === 'admin'
              ? 76
              : area === 'school'
                ? 92
                : area === 'exam'
                  ? 96
                  : area === 'training'
                    ? 176
                    : area === 'cred'
                      ? 80
                      : 64,
  })),
  // a piece of screens that are not their area's everyday ones (InstScreenDef.piece, src/ui/screens/inst/registry.ts
  // INST_PIECES): prog-setup, the registration window and the CASE 1.1 import, set up once a term — out of build/inst-prog.js,
  // which was at 98 % of its budget (phase-5 review 2 S2-R2-13); 48, with room under it as every area's
  {
    name: 'inst-prog-setup',
    in: 'src/composition/inst-prog-setup-piece.ts',
    kind: 'lazy',
    shared: 'inst',
    templates: 'collapse',
    out: 'inst-prog-setup.js',
    budgetKB: 48,
  },
  { name: 'engines-node', in: 'src/engines/node.ts', kind: 'node', format: 'cjs', out: 'engines-node.cjs', budgetKB: 4096 },
  { name: 'noema-tools', in: 'src/composition/noema-tools.ts', kind: 'node', format: 'cjs', out: 'noema-tools.cjs', budgetKB: 6160 }, // (6160: fusion@1 and the environment companion, docs/adr/084 — its descriptor, Fusion's probe parser, the pack's local in the validator, 6150.9 KB built; 6144: the explanation facades' extract, parity, lint, tasks and round trip, src/features/languages/domain/facade-*.ts, which replace tools/lang_facade.py; 6080: the 6 language-progress event types lang.* of noema.events/v1, ADR 053; 6016: the language courses' validator, script check and langlib, src/features/languages/domain, which replace tools/validate_lang.py; 5888: the error tags of distractors and the misconception library with the error ontology, CONTENT_SPEC Q4d; 5792: Q5d, the checks of picture exercises; 5760: glossary.merge and the drill builder of the glossary kit, glossary_drills.py) the engine library + the content checks + the runtimes' checks (src/runtimes) + engine/src/38
  { name: 'runtimes-node', in: 'src/runtimes/node.ts', kind: 'node', format: 'cjs', out: 'runtimes-node.cjs', budgetKB: 744 }, // the runtimes' checks and code for the node suites (744: the screens of a program on the learner's computer, docs/adr/084 "The screens", 733.4 KB built; 704: blender@1 and wireshark@1 in the tool catalogue with their probes' shapes, docs/adr/072 "Phase 5", 693.6 KB built; 688: desktop@1's screen and Settings › Advanced, docs/TOOL_TASKS.md §20, 684.3 KB built; 672: terminal@1's screen, ADR 072 "Phase 4b", 660.2 KB built; 656: code@1's server languages, ADR 072 "The screens", 645.6 KB built; 636, review 2 U10 of tool tasks: 629.3 KB built with round 2's screens — the stale result, the kept menu, the masked field's fallback, the published refusal — plus about 6 KB of room; 640: tool-task@1's review round 1 — the kept last result, the parts not read, the key refused, LocalStack's help, the focus and the one live region; 624: tool-task@1's screens and its course and result modules, ADR 057 "The screens"; 600: code@1's sandbox, grading, Python harness with its tracer and the SQL info, ADR 052 / 056)
  { name: 'roadmaps-node', in: 'src/composition/roadmaps-node.ts', kind: 'node', format: 'cjs', out: 'roadmaps-node.cjs', budgetKB: 288 }, // + 8 KB (review L-2 of P3): the facades of build/roadmap-services.js and the kit of sharing's lazy half, which the node suites' services build eagerly; + 24 KB (TD-13, P3 L2): the Roadmaps' services (jobs, sharing, import, From your sources) the node suites hand the vm, beside the Roadmap builder
  // the language runtime (src/features/languages/domain, the port of engine/langcore.js, phase P1): NoemaLang for a page or a script
  // (IIFE, globalThis.NoemaLang: a lazy piece of the site, run the first time a course opens) and for Node (require(…) is NoemaLang)
  { name: 'langcore', in: 'src/composition/langcore.ts', kind: 'lazy', out: 'langcore.js', budgetKB: 384 }, // (384: the whole runtime, about 300 KB minified, replaces the 473 KB engine/langcore.js the site served)
  {
    name: 'langcore-node',
    in: 'src/composition/langcore-node.ts',
    kind: 'node',
    format: 'cjs',
    defaultExport: true,
    out: 'langcore-node.cjs',
    budgetKB: 512,
  },
];
const WORKER_BUDGET_KB = 600; // each src/**/<name>.worker.ts

/** every <name>.worker.ts under src/ (a Worker entry of its own: build/<name>.worker.js) */
function workerEntries() {
  const out = [],
    walk = dir => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, d.name);
        if (d.isDirectory()) walk(p);
        else if (d.name.endsWith('.worker.ts')) out.push(p);
      }
    };
  if (existsSync(path.join(ROOT, 'src'))) walk(path.join(ROOT, 'src'));
  return out.sort().map(p => {
    const name = path.basename(p, '.ts');
    return /** @type {Entry} */ ({
      name,
      in: path.relative(ROOT, p).split(path.sep).join('/'),
      kind: 'worker',
      out: name + '.js',
      budgetKB: WORKER_BUDGET_KB,
    });
  });
}

/** the entries whose source exists now; the others are listed as skipped */
export function entries() {
  const all = [...ENTRIES, ...workerEntries()];
  const names = new Set();
  for (const e of all) {
    if (names.has(e.name)) throw new Error(`two bundles are named ${e.name}`);
    names.add(e.name);
  }
  return { present: all.filter(e => existsSync(path.join(ROOT, e.in))), skipped: all.filter(e => !existsSync(path.join(ROOT, e.in))) };
}

/** whitespace and names only, never syntax (the engines' arithmetic stays exactly as written: see the header) */
const MINIFY = { minifyWhitespace: true, minifyIdentifiers: true, minifySyntax: false };
const ENGINES = path.join(ROOT, 'src', 'engines');
/** the modules of src/engines built once as their own piece and shared by the Worker bundles that import them (by module name: the path
    under src/engines without its extension, the key of self.__noemaShared) */
export const SHARED_PIECES = ['kernel/simexpr', 'kernel/simkit', 'kernel/core', 'kernel/space', 'logic/logic', 'med/med'];

/** The esbuild plugin of the engines' Worker bundles (src/engines/plugins.ts, node.ts):
    `import src from 'noema-worker:./prob/prob.ts#simEngine'` is the Worker bundle of that engine as TEXT — the module and what
    it imports, as one IIFE script that sets self.noemaEngine to the named export. The kernels several engines share
    (SHARED_PIECES) are built once each as a piece that sets self.__noemaShared[<path>]: a Worker's text is the pieces it needs,
    each after its own dependencies, then its own part, and a bundle holds each piece's text once. One instance per build()
    keeps the pieces for every entry of that build (the app, the harness, the node bundle and the connector). */
export function noemaWorkers() {
  const keyOf = abs => {
    const r = path
      .relative(ENGINES, abs)
      .split(path.sep)
      .join('/')
      .replace(/\.[jt]s$/, '');
    return SHARED_PIECES.includes(r) ? r : null;
  };
  const pieces = new Map(); // key → Promise<{ text, deps }>
  /** an import of a shared module (other than the piece being built) reads it from self.__noemaShared */
  const shared = (own, used) => ({
    name: 'noema-shared',
    setup(b) {
      b.onResolve({ filter: /^\.{1,2}\// }, a => {
        const k = keyOf(path.resolve(a.resolveDir, a.path));
        if (!k || k === own) return undefined;
        used.add(k);
        return { path: k, namespace: 'noema-shared' };
      });
      b.onLoad({ filter: /.*/, namespace: 'noema-shared' }, a => ({
        contents: `export default self.__noemaShared[${JSON.stringify(a.path)}];`,
        loader: 'js',
      }));
    },
  });
  async function text(contents, own) {
    const used = new Set();
    const r = await esbuild.build({
      ...MINIFY,
      bundle: true,
      format: 'iife',
      write: false,
      platform: 'browser',
      target: BROWSERS,
      legalComments: 'none',
      logLevel: 'silent',
      stdin: { contents, resolveDir: ENGINES, sourcefile: own ? 'shared-piece:' + own : 'worker-part', loader: 'js' },
      plugins: [shared(own, used)],
    });
    return { text: r.outputFiles[0].text, deps: [...used] };
  }
  const piece = k => {
    if (!pieces.has(k))
      pieces.set(
        k,
        text(`import M from ${JSON.stringify('./' + k)};\n(self.__noemaShared = self.__noemaShared || {})[${JSON.stringify(k)}] = M;\n`, k),
      );
    return pieces.get(k);
  };
  async function order(deps, out = [], seen = new Set()) {
    for (const k of deps) {
      if (seen.has(k)) continue;
      seen.add(k);
      await order((await piece(k)).deps, out, seen);
      out.push(k);
    }
    return out;
  }
  return {
    name: 'noema-workers',
    setup(b) {
      b.onResolve({ filter: /^noema-worker:/ }, a => {
        const [mod, exp] = a.path.slice('noema-worker:'.length).split('#');
        if (!mod || !exp || !/^[A-Za-z_$][\w$]*$/.test(exp))
          return { errors: [{ text: `noema-worker: "${a.path}" must be <module>#<export>` }] };
        return { path: path.resolve(a.resolveDir, mod) + '#' + exp, namespace: 'noema-worker' };
      });
      b.onLoad({ filter: /.*/, namespace: 'noema-worker' }, async a => {
        const [abs, exp] = a.path.split('#'),
          rel = './' + path.relative(ENGINES, abs).split(path.sep).join('/');
        const part = await text(`import M from ${JSON.stringify(rel)};\nself.noemaEngine = M[${JSON.stringify(exp)}];\n`, null);
        const ks = await order(part.deps),
          names = ks.map((_, i) => 's' + i);
        const contents =
          ks.map((k, i) => `import ${names[i]} from ${JSON.stringify('noema-shared-text:' + k)};\n`).join('') +
          `export default ${[...names, JSON.stringify(part.text)].join(' + ')};\n`;
        return { contents, loader: 'js', resolveDir: ENGINES, watchFiles: [abs] };
      });
      b.onResolve({ filter: /^noema-shared-text:/ }, a => ({
        path: a.path.slice('noema-shared-text:'.length),
        namespace: 'noema-shared-text',
      }));
      b.onLoad({ filter: /.*/, namespace: 'noema-shared-text' }, async a => ({
        contents: `export default ${JSON.stringify((await piece(a.path)).text)};\n`,
        loader: 'js',
      }));
    },
  };
}

/** The esbuild plugin of the files bundled as TEXT (an import `with { type: 'text' }`, such as tool-task@1's stylesheet in
    build/tools.js, and the `.md` files): their line ends become \n. A Windows checkout has \r\n (git's core.autocrlf), and
    the text loader keeps every byte, so each line cost 2 more bytes in the bundle ("\r" in a string): build/tools.js was
    3.5 KB larger on Windows than on Linux (227.7 against 224.2 KB, 1796 lines of CSS), build/authoring.js 1.9 KB. With
    this plugin every system builds the same bytes. A stylesheet imported as text is minified too (review P2-R1-08: the
    language courses' 15 sheets in build/lang-activities.js were 89 KB with their comments and indentation). */
export function textEol() {
  return {
    name: 'noema-text-eol',
    setup(b) {
      b.onLoad({ filter: /\.(css|md)$/, namespace: 'file' }, async a => {
        if (a.with?.type !== 'text' && !a.path.endsWith('.md')) return undefined;
        const text = readFileSync(a.path, 'utf8').replace(/\r\n/g, '\n');
        // a sheet imported as text goes into the page as it is: minified alone (no target, so nothing is lowered; each
        // sheet keeps its own cascade), without its comments and indentation
        const contents = a.path.endsWith('.css') ? (await esbuild.transform(text, { loader: 'css', minify: true })).code : text;
        return { contents, loader: 'text', watchFiles: [a.path] };
      });
    },
  };
}

/** The esbuild plugin of `legacy:<path>` imports: the TEXT of that file of the repository (one of the app's engine/*.js
    scripts, run by src/connector/engine/legacy.ts in a scope of its own: one copy, the app's own file). The connector
    (tools/connector_bundle.mjs) and the Node tools (src/composition/noema-tools.ts) use it. */
export function legacyText(root = ROOT) {
  return {
    name: 'noema-legacy',
    setup(build) {
      build.onResolve({ filter: /^legacy:/ }, a => {
        const abs = path.resolve(root, a.path.slice('legacy:'.length));
        if (!abs.startsWith(root + path.sep)) return { errors: [{ text: `legacy import outside the repository: ${a.path}` }] };
        return { path: abs, namespace: 'legacy' };
      });
      build.onLoad({ filter: /.*/, namespace: 'legacy' }, a => ({
        contents: 'export default ' + JSON.stringify(readFileSync(a.path, 'utf8')) + ';\n',
        loader: 'js',
        watchFiles: [a.path],
      }));
    },
  };
}

/** The esbuild plugin of the page's scripts (kind "page"): src/contracts/index.ts is bundled as src/contracts/page.ts, which
    checks the learning log's events with its own few validators (src/contracts/validate-start.ts) and every other contract
    with those of the lazy piece build/contracts.js once NoemaCore.contracts.ready() has handed it over. The domain modules
    that check a shape import ./index.ts everywhere; only the page leaves its 1.4 MB of validators out of the start path. */
export function pageContracts(root = ROOT) {
  const index = path.join(root, 'src', 'contracts', 'index.ts'),
    page = path.join(root, 'src', 'contracts', 'page.ts');
  return {
    name: 'noema-page-contracts',
    setup(b) {
      b.onResolve({ filter: /(^|\/)index\.ts$/ }, a =>
        path.resolve(a.resolveDir, a.path) === index && a.importer !== page ? { path: page } : undefined,
      );
    },
  };
}

/** The esbuild plugin of a lazy piece of screens (an entry with `shared: 'ui'`, e.g. build/lang-activities.js): an import of a
    module that build/ui.js shares (src/composition/ui-shared.ts, UI_SHARED) reads it from globalThis.__noemaUiShared, so
    the page keeps one Lit, one kit and one class per element; an import of any other module of Lit or of
    src/ui/{core,kit,frame,router} fails the build (it would be a second copy: add it to ui-shared.ts). base: the table and
    its global (build/roadmap-services.js: ['app-shared.ts', '__noemaAppShared'], build/app.js's modules). */
export function uiShared(
  root = ROOT,
  also = [],
  base = ['ui-shared.ts', '__noemaUiShared'],
  { guard = true, stamps = {}, out = 'this piece' } = {},
) {
  const tableKeys = file => new Set(sharedTableKeys(root, file));
  const keys = tableKeys(base[0]);
  // the tables of other pieces this one is built on (an area's piece on build/inst.js: src/composition/inst-shared.ts)
  const more = also.map(([file, global]) => ({ keys: tableKeys(file), global }));
  const globalOf = key => more.find(t => t.keys.has(key))?.global ?? base[1];
  const OWNERS = { __noemaUiShared: 'build/ui.js', __noemaInstShared: 'build/inst.js', __noemaAppShared: 'build/app.js' };
  const guarded = abs => {
    const r = path.relative(root, abs).split(path.sep).join('/');
    return /^node_modules\/(lit|lit-html|lit-element|@lit)\//.test(r) || /^src\/ui\/(core|kit|frame|router)\//.test(r);
  };
  const names = new Map(); // key → Promise<string[]> (the module's exports)
  const exportsOf = (key, abs) => {
    if (!names.has(key))
      names.set(
        key,
        esbuild
          .build({
            stdin: { contents: `export * from ${JSON.stringify(abs)};`, resolveDir: root, loader: 'ts' },
            bundle: true,
            write: false,
            format: 'esm',
            metafile: true,
            logLevel: 'silent',
            tsconfig: path.join(root, 'tsconfig.json'),
            platform: 'browser',
          })
          .then(r => Object.values(r.metafile.outputs)[0].exports),
      );
    return names.get(key);
  };
  const CHECK = 'noema-ui-shared-check';
  return {
    name: 'noema-ui-shared',
    setup(b) {
      // the stamp check of one table, once per piece (stamps: the build's stamp of each table, sharedTable)
      b.onResolve({ filter: /^noema-stamp-check:/ }, a => ({ path: a.path.slice('noema-stamp-check:'.length), namespace: CHECK }));
      b.onLoad({ filter: /.*/, namespace: CHECK }, a => {
        const g = a.path,
          owner = OWNERS[g] ?? g,
          want = stamps[g];
        const say = text => JSON.stringify(`build/${out}: ${text}`);
        return {
          contents:
            `const s = globalThis.${g}Stamp;\n` +
            `if (s !== ${JSON.stringify(want)}) { const e = new Error(${say(`${owner} on this page is of another build (stamp `)} + (s || 'none') + ${JSON.stringify(`, this piece needs ${want}): reload the page`)}); e.name = 'NoemaError'; e.code = 'piece.stale'; throw e; }\n`,
          loader: 'js',
        };
      });
      b.onResolve({ filter: /.*/ }, async a => {
        if (a.pluginData?.uiShared || a.kind === 'entry-point') return undefined;
        const r = await b.resolve(a.path, { resolveDir: a.resolveDir, kind: a.kind, importer: a.importer, pluginData: { uiShared: true } });
        if (r.errors.length) return { errors: r.errors };
        const rel = path.relative(root, r.path).split(path.sep).join('/');
        const shared = k => keys.has(k) || more.some(t => t.keys.has(k));
        const key = shared(a.path) ? a.path : shared(rel) ? rel : null;
        if (key) return { path: key, namespace: 'noema-ui-shared', pluginData: { abs: r.path } };
        if (guard && guarded(r.path))
          return { errors: [{ text: `${a.path} (${rel}) is not shared by build/ui.js: add it to src/composition/ui-shared.ts` }] };
        return r;
      });
      b.onLoad({ filter: /.*/, namespace: 'noema-ui-shared' }, async a => {
        const ex = await exportsOf(a.path, a.pluginData.abs);
        const g = globalOf(a.path);
        const m = `(globalThis.${g} || {})[${JSON.stringify(a.path)}]`;
        const owner = OWNERS[g] ?? g;
        return {
          contents:
            (stamps[g] ? `import ${JSON.stringify('noema-stamp-check:' + g)};\n` : '') +
            `const m = ${m};\nif (!m) throw new Error(${JSON.stringify(owner + ' shares no ' + a.path)});\n` +
            (ex.length ? `export const { ${ex.join(', ')} } = m;\n` : ''),
          loader: 'js',
        };
      });
    },
  };
}

/** The keys of RUNTIMES_SHARED in the text of src/composition/runtimes.ts: inside `export const RUNTIMES_SHARED = { … }`, one
    `'src/…/x.ts': name,` per line (comments and blank lines aside). → the keys; null when the file has no such table. A line of the
    table in any other shape fails (a reformat must not leave the table read as empty and the piece silently holding its own copy). */
export function runtimesTableKeys(text) {
  const at = text.search(/^export const RUNTIMES_SHARED\b/m);
  if (at < 0) return null;
  const open = text.indexOf('{', at),
    close = text.indexOf('\n}', open);
  if (open < 0 || close < 0)
    throw new Error('src/composition/runtimes.ts: RUNTIMES_SHARED is not an object literal closed by `}` at the start of a line');
  const keys = [];
  for (const raw of text.slice(open + 1, close).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    const m = /^'(src\/[\w./-]+\.ts)': \w+,$/.exec(line);
    if (!m)
      throw new Error(
        `src/composition/runtimes.ts: a line of RUNTIMES_SHARED the build cannot read (one \`'src/…/x.ts': name,\` per line): ${line}`,
      );
    keys.push(m[1]);
  }
  if (new Set(keys).size !== keys.length) throw new Error('src/composition/runtimes.ts: a module is listed twice in RUNTIMES_SHARED');
  return keys;
}

/** What one build knows of build/runtimes.js's shared modules: the keys of RUNTIMES_SHARED, each module's exports, and the stamp
    of them (a hash of the keys and of each module's bundled code). The stamp is put into build/runtimes.js (`define`) and into
    every `shared: 'runtimes'` piece, which refuses to run beside a build/runtimes.js of another stamp. */
export function runtimesTable(root = ROOT) {
  const file = path.join(root, 'src', 'composition', 'runtimes.ts');
  const keys = (existsSync(file) && runtimesTableKeys(readFileSync(file, 'utf8'))) || [];
  for (const k of keys)
    if (!existsSync(path.join(root, k))) throw new Error(`src/composition/runtimes.ts: RUNTIMES_SHARED lists ${k}, which does not exist`);
  return moduleTable(root, keys);
}

/** The keys of a table of shared modules (src/composition/<file>: app-shared.ts, ui-shared.ts, inst-shared.ts), one
    `'key': name,` per line: the path from the repository's root, or a package's module ('lit/directives/ref.js'). */
export function sharedTableKeys(root, file) {
  return [...readFileSync(path.join(root, 'src', 'composition', file), 'utf8').matchAll(/^\s+'?([\w@./-]+)'?: \w+,$/gm)].map(m => m[1]);
}

/** A table of shared modules as one build knows it: its keys, each module's exports, and the stamp of them (a hash of the keys
    and of each module's bundled code, '' with no key). A key is a path from the repository's root or a package's module. */
export function moduleTable(root, keys) {
  const bundles = new Map(); // key → Promise<{ exports: string[], text: string }>
  const bundle = key => {
    if (!bundles.has(key))
      bundles.set(
        key,
        esbuild
          .build({
            stdin: {
              contents: `export * from ${JSON.stringify(key.startsWith('src/') ? path.join(root, key) : key)};`,
              resolveDir: root,
              loader: 'ts',
            },
            absWorkingDir: root,
            bundle: true,
            write: false,
            format: 'esm',
            metafile: true,
            logLevel: 'silent',
            tsconfig: path.join(root, 'tsconfig.json'),
            platform: 'browser',
          })
          .then(r => ({ exports: Object.values(r.metafile.outputs)[0].exports, text: r.outputFiles[0].text })),
      );
    return bundles.get(key);
  };
  let stamp = null;
  return {
    keys: new Set(keys),
    exportsOf: key => bundle(key).then(b => b.exports),
    /** → the stamp ('' with no table) */
    stamp: () =>
      (stamp ??= Promise.all(keys.map(bundle)).then(bs => {
        if (!keys.length) return '';
        const h = createHash('sha256');
        keys.forEach((k, i) => h.update(k).update('\0').update(bs[i].text).update('\0'));
        return h.digest('hex').slice(0, 16);
      })),
  };
}

/** The tables build/app.js, build/ui.js and build/inst.js share with the pieces that run after them (uiShared): their file and
    their global. The owner puts the table on globalThis[global] and its stamp on globalThis[global + 'Stamp']
    (src/composition/shared-stamps.ts); a piece built on a table refuses to run beside an owner of another stamp. */
export const SHARED_TABLES = [
  ['app-shared.ts', '__noemaAppShared'],
  ['ui-shared.ts', '__noemaUiShared'],
  ['inst-shared.ts', '__noemaInstShared'],
];

/** → { [global]: stamp } of SHARED_TABLES (the tables that exist) */
export async function sharedStamps(root = ROOT) {
  const out = {};
  for (const [file, g] of SHARED_TABLES)
    if (existsSync(path.join(root, 'src', 'composition', file))) out[g] = await moduleTable(root, sharedTableKeys(root, file)).stamp();
  return out;
}

/** The modules a `shared: 'runtimes'` piece bundles again although build/runtimes.js holds them (`duplicates`: the build fails), and
    the keys of RUNTIMES_SHARED the piece does not import (`unused`: a warning). pieceInputs and runtimesInputs are the inputs of the
    two outputs in esbuild's metafile; a shared module is an input `noema-runtimes-shared:<key>` of the piece. */
export function runtimesOverlap(pieceInputs, runtimesInputs, keys) {
  const NS = 'noema-runtimes-shared:';
  const inRuntimes = new Set(runtimesInputs);
  const piece = [...pieceInputs];
  return {
    duplicates: piece.filter(i => !i.startsWith(NS) && inRuntimes.has(i)).sort(),
    unused: [...keys].filter(k => !piece.includes(NS + k)).sort(),
  };
}

/** The esbuild plugin of a lazy piece that reuses the runtimes' code (an entry with `shared: 'runtimes'`, build/workshop.js;
    docs/adr/056-code-workshop.md): an import of a module that build/runtimes.js shares — the keys of RUNTIMES_SHARED in
    src/composition/runtimes.ts, written `'src/…/x.ts': name,` one per line — reads it from globalThis.__noemaRuntimesShared, so the
    page keeps one copy of the code@1 modules (the sandbox with sucrase, the Python harness, the py runner, the editor door with its
    one loading of build/editor.js). The page runs build/runtimes.js before such a piece (src/composition/shell/workshop-page.ts).
    The piece checks first, once (the module `#check`), and throws an Error named NoemaError with the code 'compute.unavailable'
    when build/runtimes.js has not run, when its stamp (globalThis.__noemaRuntimesStamp) is not this build's (a cached older file),
    or when a shared module or one of its exports is missing; the page's loader then refuses the piece. build() fails when the piece
    bundles again a module that build/runtimes.js holds but does not share (runtimesOverlap), and warns about a key the piece does
    not import. With no such table in runtimes.ts, nothing is shared and the piece holds its own copy, as before. */
export function runtimesShared(root = ROOT, table = runtimesTable(root), stamp = '', out = 'this piece') {
  const NS = 'noema-runtimes-shared',
    CHECK = '#check';
  const say = text => JSON.stringify(`build/${out}: ${text}`);
  return {
    name: 'noema-runtimes-shared',
    setup(b) {
      if (!table.keys.size) return;
      b.onResolve({ filter: /.*/ }, async a => {
        if (a.path === CHECK && a.namespace === NS) return { path: CHECK, namespace: NS };
        if (a.pluginData?.runtimesShared || a.kind === 'entry-point') return undefined;
        const r = await b.resolve(a.path, {
          resolveDir: a.resolveDir,
          kind: a.kind,
          importer: a.importer,
          pluginData: { runtimesShared: true },
        });
        if (r.errors.length) return { errors: r.errors };
        const rel = path.relative(root, r.path).split(path.sep).join('/');
        return table.keys.has(rel) ? { path: rel, namespace: NS, pluginData: { abs: r.path } } : r;
      });
      b.onLoad({ filter: /.*/, namespace: NS }, async a => {
        if (a.path === CHECK)
          return {
            contents:
              `export const fail = m => { const e = new Error(m); e.name = 'NoemaError'; e.code = 'compute.unavailable'; throw e; };\n` +
              `const g = globalThis;\n` +
              `if (!g.__noemaRuntimesShared) fail(${say('build/runtimes.js has not run on this page (the page runs it first)')});\n` +
              `if (g.__noemaRuntimesStamp !== ${JSON.stringify(stamp)}) fail(${say(`build/runtimes.js on this page is of another build (stamp `)} + (g.__noemaRuntimesStamp || 'none') + ${JSON.stringify(`, this piece needs ${stamp}): reload the page`)});\n`,
            loader: 'js',
          };
        const ex = await table.exportsOf(a.path);
        return {
          contents:
            `import { fail } from ${JSON.stringify(CHECK)};\n` +
            `const m = globalThis.__noemaRuntimesShared[${JSON.stringify(a.path)}];\n` +
            `if (!m) fail(${say('build/runtimes.js shares no ' + a.path)});\n` +
            (ex.length
              ? `const missing = ${JSON.stringify(ex)}.filter(n => !(n in m));\n` +
                `if (missing.length) fail(${say(`build/runtimes.js's ${a.path} lacks `)} + missing.join(', '));\n` +
                `export const { ${ex.join(', ')} } = m;\n`
              : ''),
          loader: 'js',
        };
      });
    },
  };
}

/** The whitespace of Lit templates (an entry with `templates: 'collapse'`): in the static parts of every html``, svg`` and
    css`` tagged template of src/, a run of spaces and tabs becomes one space, and a run with line breaks keeps only its line
    breaks (the source map's lines stay where they were). HTML and CSS read any run of white space as one, so nothing
    rendered changes; a template that holds <pre> or <textarea> is left as written, and so is a run after a backslash (a
    line continuation), and a quoted string of a css`` template (content: "a  b" keeps its two spaces: phase-2 review
    S3-32). One caveat: text that a style shows with white-space: pre, pre-wrap or pre-line outside <pre>/<textarea>
    would lose its runs too — none does today; such text belongs in a <pre> or in an expression (${…}), which is never
    touched. esbuild's minifier never touches a template's text: the indentation of the screens' templates was about a
    tenth of build/inst.js. */
export function collapseTemplates(root = ROOT) {
  const SRC = path.join(root, 'src') + path.sep;
  const TAGS = new Set(['html', 'svg', 'css']);
  const runs = text =>
    text.replace(/(\\?)([ \t\r\n]+)/g, (m, bs, ws) => (bs ? m : ws.includes('\n') ? '\n'.repeat(ws.split('\n').length - 1) : ' '));
  // a css`` template: its quoted strings stay as written (the odd parts of the split are the strings)
  const squeeze = (text, tag) =>
    tag === 'css'
      ? text
          .split(/("[^"\n]*"|'[^'\n]*')/)
          .map((x, i) => (i % 2 ? x : runs(x)))
          .join('')
      : runs(text);
  return {
    name: 'noema-collapse-templates',
    async setup(b) {
      const ts = (await import('typescript')).default;
      b.onLoad({ filter: /\.ts$/ }, a => {
        if (!a.path.startsWith(SRC) || a.path.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
        const text = readFileSync(a.path, 'utf8');
        if (!/\b(html|svg|css)`/.test(text)) return undefined;
        const file = ts.createSourceFile(a.path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
        const edits = []; // [start, end) of a template's static text
        const visit = node => {
          if (ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && TAGS.has(node.tag.text)) {
            const t = node.template;
            const parts = ts.isNoSubstitutionTemplateLiteral(t)
              ? [[t.getStart(file) + 1, t.end - 1]]
              : [
                  [t.head.getStart(file) + 1, t.head.end - 2],
                  ...t.templateSpans.map(sp => [sp.literal.getStart(file) + 1, sp.literal.end - (ts.isTemplateTail(sp.literal) ? 1 : 2)]),
                ];
            if (!parts.some(([s, e]) => /<(pre|textarea)\b/i.test(text.slice(s, e)))) edits.push(...parts.map(p => [...p, node.tag.text]));
          }
          ts.forEachChild(node, visit);
        };
        visit(file);
        if (!edits.length) return undefined;
        edits.sort((x, y) => x[0] - y[0]);
        let out = '',
          at = 0;
        for (const [s, e, tag] of edits) {
          out += text.slice(at, s) + squeeze(text.slice(s, e), tag);
          at = e;
        }
        return { contents: out + text.slice(at), loader: 'ts' };
      });
    },
  };
}

/** The esbuild plugin of an entry that leaves modules to a piece of their own (`without`: build/runtimes.js leaves tool-task@1's
    runtime to build/tools.js, review T22 of tool tasks): an import of one of them becomes a stub whose default export throws
    if it is ever used, so neither the module nor what only it imports is bundled. The entry's own code reaches the real one
    another way (src/composition/tools-door.ts). */
export function without(root, files, out = 'this piece') {
  const abs = new Set(files.map(f => path.join(root, f)));
  return {
    name: 'noema-without',
    setup(b) {
      b.onResolve({ filter: /\.ts$/ }, a => {
        const p = path.resolve(a.resolveDir, a.path);
        return abs.has(p) ? { path: path.relative(root, p).split(path.sep).join('/'), namespace: 'noema-without' } : undefined;
      });
      b.onLoad({ filter: /.*/, namespace: 'noema-without' }, a => ({
        contents: `export default { create() { throw new Error(${JSON.stringify(`${a.path} is not in ${out}: its own piece loads it`)}); } };\n`,
        loader: 'js',
      }));
    },
  };
}

/** build/app.js's table of shared modules and its global (src/composition/app-shared.ts) */
const APP_TABLE = ['app-shared.ts', '__noemaAppShared'];

/** esbuild options of one entry */
function options(e, workers, shared = { table: runtimesTable(), stamp: '', stamps: {} }) {
  const st = { stamps: shared.stamps ?? {}, out: e.out };
  const common = {
    entryPoints: [path.join(ROOT, e.in)],
    outfile: path.join(OUT, e.out),
    bundle: true,
    ...MINIFY,
    sourcemap: 'linked',
    metafile: true,
    legalComments: 'eof',
    charset: 'utf8',
    loader: { '.md': 'text' },
    logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    plugins: [workers, legacyText(), textEol()],
  };
  if (e.kind === 'node') {
    const format = e.format ?? 'esm';
    return {
      ...common,
      platform: 'node',
      format,
      target: 'node22',
      packages: 'bundle',
      ...(format === 'esm'
        ? {
            banner: {
              js: "import { createRequire as __noemaRequire } from 'node:module'; const require = __noemaRequire(import.meta.url);",
            },
          }
        : {}),
      ...(e.defaultExport ? { footer: { js: 'module.exports = module.exports.default;' } } : {}),
    };
  }
  return {
    ...common,
    platform: 'browser',
    // a lazy piece may be an ES module (build/vnc.js: noVNC's top-level await), loaded with import()
    format: e.kind === 'lazy' && e.format === 'esm' ? 'esm' : 'iife',
    target: BROWSERS,
    // the stamps of the shared tables: their owners publish them (src/composition/shared-stamps.ts)
    define: { __NOEMA_SHARED_STAMPS__: JSON.stringify(shared.stamps ?? {}) },
    ...(e.kind === 'page'
      ? {
          plugins: [
            ...common.plugins,
            pageContracts(),
            // build/ui.js reads build/app.js's modules (it brings Lit and the kit: no guard)
            ...(e.shared === 'app' ? [uiShared(ROOT, [], APP_TABLE, { guard: false, ...st })] : []),
          ],
        }
      : e.shared === 'ui' || e.shared === 'inst'
        ? {
            plugins: [
              ...common.plugins,
              // the screens' pieces: Lit and the kit from build/ui.js (and build/inst.js), the kernel from build/app.js
              uiShared(ROOT, [...(e.shared === 'inst' ? [['inst-shared.ts', '__noemaInstShared']] : []), APP_TABLE], undefined, st),
              ...(e.templates === 'collapse' ? [collapseTemplates()] : []),
            ],
          }
        : e.shared === 'app'
          ? { plugins: [...common.plugins, uiShared(ROOT, [], APP_TABLE, { guard: false, ...st })] } // (a piece of its own Lit, e.g. build/community.js, keeps it)
          : e.shared === 'runtimes'
            ? { plugins: [...common.plugins, runtimesShared(ROOT, shared.table, shared.stamp, e.out)] }
            : e.name === 'runtimes'
              ? {
                  define: {
                    __NOEMA_SHARED_STAMPS__: JSON.stringify(shared.stamps ?? {}),
                    __NOEMA_RUNTIMES_STAMP__: JSON.stringify(shared.stamp),
                  },
                  plugins: [...common.plugins, ...(e.without?.length ? [without(ROOT, e.without, e.out)] : [])],
                }
              : {}),
  };
}

const kb = n => Math.round(n / 102.4) / 10;

/** Builds every present entry. → the manifest { hash, entries: { name: { file, map, bytes, gzip, budgetKB, kind } }, skipped } */
export async function build({ quiet = false } = {}) {
  const { present, skipped } = entries();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const meta = { inputs: {}, outputs: {} },
    manifest = { format: 'noema.build-manifest/v1', hash: '', entries: {}, skipped: skipped.map(e => e.in) };
  const over = [],
    h = createHash('sha256');
  const workers = noemaWorkers();
  const tokens = writeTokensCss(); // engine/tokens.css (the page links it beside engine.css)
  const table = runtimesTable(),
    shared = { table, stamp: await table.stamp(), stamps: await sharedStamps() }; // build/runtimes.js's shared modules and their stamp (runtimesShared); the stamps of the app's, ui's and inst's tables (uiShared)
  manifest.runtimesStamp = shared.stamp;
  manifest.sharedStamps = shared.stamps;
  const results = await Promise.all(
    present.map(e =>
      esbuild.build(options(e, workers, shared)).then(
        r => ({ e, r }),
        err => ({ e, err }),
      ),
    ),
  );
  await tokens;
  const failed = results.filter(x => x.err);
  if (failed.length)
    throw new Error(
      failed
        .map(
          x =>
            `${x.e.in}:\n${(x.err.errors || []).map(m => '  ' + (m.location ? `${m.location.file}:${m.location.line}: ` : '') + m.text).join('\n') || x.err.message}`,
        )
        .join('\n'),
    );
  for (const { e, r } of results) {
    Object.assign(meta.inputs, r.metafile.inputs);
    Object.assign(meta.outputs, r.metafile.outputs);
    const body = readFileSync(path.join(OUT, e.out)),
      gz = gzipSync(body).length;
    h.update(e.name).update(body);
    manifest.entries[e.name] = {
      file: e.out,
      map: e.out + '.map',
      kind: e.kind,
      source: e.in,
      bytes: body.length,
      gzip: gz,
      budgetKB: e.budgetKB,
    };
    if (body.length > e.budgetKB * 1024) over.push(`${e.out}: ${kb(body.length)} KB > budget ${e.budgetKB} KB (tools/esbuild.mjs ENTRIES)`);
    if (r.warnings.length && !quiet) for (const w of r.warnings) console.warn(`  ⚠ ${e.in}: ${w.text}`);
  }
  // a `shared: 'runtimes'` piece: no module of build/runtimes.js bundled again, no key of RUNTIMES_SHARED it does not need
  const rt = results.find(x => x.e.name === 'runtimes');
  const inputsOf = x => Object.keys(Object.entries(x.r.metafile.outputs).find(([o]) => o.endsWith(x.e.out))?.[1].inputs ?? {});
  if (rt)
    for (const x of results.filter(x => x.e.shared === 'runtimes')) {
      const { duplicates, unused } = runtimesOverlap(inputsOf(x), inputsOf(rt), table.keys);
      if (duplicates.length)
        over.push(
          `${x.e.out} bundles again what build/runtimes.js holds: ${duplicates.join(', ')} — add each to RUNTIMES_SHARED (src/composition/runtimes.ts) so the page keeps one copy`,
        );
      if (unused.length && !quiet)
        console.warn(`  ⚠ ${x.e.in}: RUNTIMES_SHARED lists modules it does not import (src/composition/runtimes.ts): ${unused.join(', ')}`);
    }
  manifest.hash = h.digest('hex').slice(0, 16);
  writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta));
  writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  if (!quiet) {
    for (const [n, x] of Object.entries(manifest.entries))
      console.log(
        `esbuild: ${x.file.padEnd(16)} ${String(kb(x.bytes)).padStart(7)} KB (gzip ${kb(x.gzip)} KB, budget ${x.budgetKB} KB)  ← ${x.source}${n === 'app' ? ' · window.NoemaCore' : ''}`,
      );
    for (const s of skipped) console.log(`esbuild: (not yet in the tree, skipped) ${s.in}`);
  }
  if (over.length) throw new Error('size budget exceeded or a module bundled twice:\n  ' + over.join('\n  '));
  return manifest;
}

/** watch mode for npm run dev: rebuilds on every change, calls onBuild(manifest | null, error | null) */
export async function watch(onBuild) {
  let timer = null;
  const run = () =>
    build({ quiet: true }).then(
      m => onBuild(m, null),
      err => onBuild(null, err),
    );
  const { watch: fsWatch } = await import('node:fs');
  fsWatch(path.join(ROOT, 'src'), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(run, 120);
  });
  await run();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const quiet = process.argv.includes('--quiet');
  build({ quiet }).catch(err => {
    console.error('✗ esbuild: ' + (err && err.message ? err.message : String(err)));
    process.exit(1);
  });
}
