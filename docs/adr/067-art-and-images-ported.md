# ADR 067 · The characters' pictures and the picture finder in TypeScript (engine/art.js, engine/imglib.js retired)

* **Status:** accepted (2026-12-23); phase 4 of the redesign (P4, "art" part).
* **See:** ADR 002 (ports and adapters), ADR 004 (Result and NoemaError), docs/ARCHITECTURE.md §6.1 (lazy pieces), docs/VISUAL.md §6

## Context

`engine/art.js` (NoemaArt, about 198 KB: the mascots, the landscapes, the map's glyphs, the collections and the line icons) and
`engine/imglib.js` (NoemaImgLib, about 19 KB: Wikimedia links, a page's main picture, picture sizes, one search over many
sources, fetching one picture safely) were the last untyped files of their kind. Both were loaded on every page, and imglib was
also pasted in front of the picture service (`cloud/img/proxy.mjs`) and loaded as text by the connector. `build/ui.js` and
`build/app.js` are at their budgets.

## Decision

- **The pictures are typed data in `src/ui/art`** (one module per kind: icons, mascots, lands, glyphs, items, collection, the
  serious theme), frozen into one `ART` (`src/ui/art/index.ts`). They are the lazy piece **`build/art.js`**
  (`src/composition/art.ts`, about 175 KB): `build/ui.js` starts it while the page loads and `start()` awaits it before the frame
  draws its first face, so no screen shows an empty character and the budgets of `build/ui.js` and `build/app.js` do not grow.
  The shell reads it through its host (`HostCore.art()`); `window.NoemaArt` stays for the older screens with the same API
  (`src/composition/art-door.ts`). **Every drawing is the same markup** as before: the unit test records a hash of each
  character's outputs; before/after screenshots of every mascot (deviceScaleFactor 1) were compared pixel by pixel.
- **The picture finder is the feature `src/features/images`**: the domain (links → the file, a page → its picture, sizes,
  blocked addresses, each source's hits, interleaving) is pure; the application (`searchImages`, `fetchPicture`) reads the web
  through the new **Web port** (`src/ports/web.ts`, adapter `src/adapters/web/fetch-web.ts`) and waits through the Clock port.
  `fetchPicture` returns a `Result` with an `img.*` NoemaError (its English message is what Claude reads); a page within a page
  within a page is `img.no_main_picture`, and a site that cannot be reached is `img.unreachable` / `img.timeout`.
- **One wiring, three users** (`src/composition/images.ts`): the connector gets it from its composition root (`engineFrom`'s new
  argument; imglib is no longer one of its legacy files), the picture service imports it and `tools/build.py` bundles
  `cloud/img/proxy.mjs` with esbuild, and the browser keeps `window.NoemaImgLib` (`src/composition/images-door.ts`): the link
  helpers in `build/ui.js`, the search and the fetcher in the lazy piece **`build/images.js`**, loaded at the first search. Tests
  still script the web with `globalThis.NOEMA_IMG_FETCH` and allow local servers with `globalThis.NOEMA_IMG_ALLOW_LOCAL`, read
  only by that composition module.

## Consequences

- Two more lazy pieces (`build/art.js` 192 KB budget, `build/images.js` 32 KB); the one-file bundle inlines them like the others.
- `window.NoemaImgLib` in the browser now has the functions the app uses (resolvePictureUrl, isWikimediaFile, previewUrl,
  searchImages, fetchPicture); pageImage and imageSize are for the server and the connector.
- Since the P3 and P1 ports (2026-12-24) the connector runs no engine file at all (`src/connector/engine/sources.ts` is gone),
  and `window.NoemaImgLib` has no caller left: the pack builder gets the same object from the browser root
  (`src/composition/browser.ts` over `images-door.ts`), and the global is deleted.
- Since P4 review 1 (2026-12-24) the browser's door (`images-door.ts`) offers only what the page calls: `resolvePictureUrl`
  and `searchImages` (the pack builder's fallback search). `isWikimediaFile`, `previewUrl` and `fetchPicture` stay for the
  connector and the picture service (`images.ts`), where `fetchPicture` is a `Result` that `noema_image_fetch` handles.
- The JavaScript checks of `tests/imglib.js` moved to unit tests (`src/features/images/**.test.ts`); the suite keeps the Python
  scripts' checks.
