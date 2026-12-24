# ADR 003 · TypeScript 6 strict, run by Node's type stripping, bundled by esbuild

* **Status:** accepted (phase 1, 2026-11-07). The toolchain files (package.json, tsconfig.json, tools/esbuild.mjs) belong
  to the toolkit area. This record states what the core requires of them.
  **Updated 2026-12-23 (owner decision):** the `file://` (double-click) mode and the one-file bundle
  (`dist/noema-academy.html`, `tools/build.py bundle`) are dropped. The app is served over http(s) only.

## Context

The new core must be type-checked strictly, so that a missing case, an unchecked index or an optional field set to
`undefined` is a compile error. It must also meet three conditions:

- **Fast tests.** It must run in Node tests without a build step, so that each test takes milliseconds.
- **Old pages.** It must load into the old pages as one classic script, because `index.html` has no module loader.
- **Workers.** It must run in a Web Worker.

## Decision

- **TypeScript 6** with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax`.
  `tsc --noEmit` is a check only. It never emits code.
- **Code that Node can strip.** Tests run with `node --test --experimental-strip-types "src/**/*.test.ts"`. The source
  therefore follows these rules:
  - imports are relative and name the `.ts` extension;
  - type-only imports use `import type`;
  - there are no `enum`s, no `namespace`s and no constructor parameter properties (use `as const` objects and
    explicit fields);
  - private state uses `#fields`.
- **esbuild** bundles each root to an IIFE for ES2022:
  - `src/composition/app.ts` → `build/app.js`;
  - `src/composition/worker.ts` → `build/worker.js`.

  `tools/build.py` copies them into the site. Workers and lazy pieces always load `build/<name>.js` by URL, next to
  `build/app.js` or `build/ui.js`.
- **Served over http(s) only** (2026-12-23, owner decision). There is no `file://` mode and no one-file bundle: no
  inline copies of Workers or lazy pieces (`noema-worker:` / `noema-lazy:` script ids), no branch on
  `location.protocol === 'file:'`. Offline use is the site's service worker (`build/sw.js`). The browser suites open
  the app over http (`tests/serve.js`).
- **No import-time platform access.** Importing a module never touches `document`, `localStorage`, `setTimeout` and
  the like, so the bundle also loads in a bare `vm` and in Workers.
- **Node types for tests only.** Test files start with `/// <reference types="node" />`. `@types/node` is a dev
  dependency.

## Consequences

- The tests need no transpiler, no Jest and no ts-node. A contributor needs Node ≥ 22.
- A syntax that the type stripper cannot erase is rejected at test time, so the rules above are enforced in practice.
- Generated files are in git. CI must check that `build/app.js` and `build/worker.js` match `npm run build`,
  the same way it checks `engine/engine.js` (toolkit area).
- esbuild does not type-check. `npm run typecheck` is a separate step of `npm run check` and CI.

## Alternatives

- **Plain JavaScript with JSDoc types.** The checks are weaker: `exactOptionalPropertyTypes`, branded types and
  discriminated unions are awkward in JSDoc.
- **tsc emit or Rollup with Babel.** Both are slower and need more configuration. esbuild bundles an IIFE with one
  command.
- **ES modules in the page (`<script type="module">`).** They are deferred, so `window.NoemaCore` would not exist when
  the older classic scripts start. (Until 2026-12-23 they also did not load from `file://`, which the one-file bundle
  needed.)
- **Keep the one-file bundle and `file://`.** Rejected 2026-12-23 (owner decision): it kept a second loading path
  for every Worker and lazy piece, inline copies of the `.h5p` files and fonts from Google, and Python never ran there.
- **ts-node or tsx for tests.** That is one more dependency, and Node's built-in type stripping covers the need.
