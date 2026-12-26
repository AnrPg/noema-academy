# Noema Companion

A small desktop program (Tauri 2) that lets a Noema page in the learner's browser check work done in **Autodesk Fusion**
and **Blender** on the learner's own computer. Plan: phase 6 (`plans/phase6-companion-fusion.md`), ADR 077/078.
The product name is not final (O1).

It runs in the tray (menu bar on macOS) and opens one small window only when the learner has to decide something: a pairing
code, consent to install the Fusion add-in, or a folder for task files.

## Layout

```
companion/
  app/                 the window (vanilla TS, no framework): main.ts, i18n.ts (catalogue + a small ICU formatter), style.css
  build.mjs            app/ → dist/ (esbuild) and i18n/companion/*.arb → i18n/<locale>.json → dist/i18n/
  BRIDGE.md            the protocol between the Companion and the add-in inside Fusion (both sides follow it)
  SECURITY.md          what the Companion may and may not do, and how each rule is enforced
  schema/              companion-api.v1.json, emitted by Rust (cargo run -- --print-schema), compared with src/contracts/companion.ts
  src-tauri/           the Rust core
    src/api/           the local HTTP API v1 (axum): guard (Host, Origin, sizes, content type), handlers, router tests
    src/core.rs        pairing, grants, consent requests, observe, files, open, events — the one place the rules live
    src/programs/      blender.rs (detect, version, the fixed probe argv), fusion.rs (add-in folders, install, bridge.json)
    src/bridge.rs      the bridge listener the Fusion add-in dials (HMAC handshake, BRIDGE.md)
    src/app.rs         the tray, the window's commands, the native folder picker; headless.rs: the debug test mode
    resources/blender_probe.py   byte for byte cloud/runner/images/blender/probe/blender_probe.py (build.rs copies it, CI compares)
  fusion-addin/        NoemaBridge, the add-in inside Fusion (its own README; embedded into the Companion by build.rs)
  tests/               schema.test.mjs, i18n.test.mjs; e2e/local-api.test.mjs (+ fake_fusion.py)
i18n/companion/        the window's words: en.arb + drafts/ for the 14 other UI languages (keys helper.*)
```

## Commands

```sh
cd companion
npm ci                       # esbuild, typescript, the Tauri CLI (pinned in package-lock.json)
npm run build                # the window into dist/, the catalogues into i18n/ and dist/i18n/
npm run typecheck
npm test                     # schema vs src/contracts/companion.ts; the catalogues and the formatter
npx tauri build --no-bundle  # a release binary (Linux needs libwebkit2gtk-4.1-dev, libayatana-appindicator3-dev, librsvg2-dev)
npx tauri build              # installers: deb/AppImage, NSIS/MSI, .app/.dmg (unsigned until O2)

cd src-tauri
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
cargo run -- --print-schema > ../schema/companion-api.v1.json   # or NOEMA_WRITE_SCHEMA=1 cargo test schema

# end to end (a debug build; Blender optional): from the repository root
NOEMA_E2E_BLENDER_DIR=/path/to/blender-5.2 node --test --experimental-strip-types companion/tests/e2e/local-api.test.mjs
```

Debug builds only accept the test flags (`--headless --store memory --test-origin http://127.0.0.1:<port> --port <first>
--test-packs-url … --auto-consent allow|deny --auto-grant <dir> --test-addin-base <dir> --test-fusion`); a release build
exits with code 2 when it sees one.

## The local API v1

Loopback only (`127.0.0.1` and `[::1]`), first free port of 47613–47616. Shapes, limits and error codes are
`src/contracts/companion.ts`; Rust mirrors them in `src/shapes.rs`, `src/limits.rs`, `src/error.rs`, and `tests/schema.test.mjs`
compares the two. Routes: `GET /v1/hello`, `POST /v1/pair/start`, `POST /v1/pair/finish`, `DELETE /v1/pair`,
`GET /v1/programs`, `POST /v1/programs/fusion/addin`, `GET|POST /v1/grants`, `POST /v1/observe`, `POST /v1/files`,
`POST /v1/open`, `GET /v1/events`. Every error code the Companion sends is in `COMPANION_WIRE_ERRORS`, among them
`unsupported` (501: a build without the packs host, or an op that waits for phase 6b), `unavailable` (502: the packs host
did not give the file) and `internal` (500).

## The window

One window with the waiting requests on top, then connected browsers, folders, programs and the autostart switch. Its layout
is a placeholder until the owner picks mockup M6 (one window, a dialog per event, or the tray with notifications); the
commands in `src-tauri/src/app.rs` stay the same whichever layout wins. The window reads `dist/i18n/<locale>.json` for the OS
language (English per missing key); the tray's two items read the same files.

## CI

`.github/workflows/companion.yml`: `rust` (fmt, clippy, test, probe identity, schema, cargo deny, cargo audit), `addin`
(unittest with the fake design), `e2e-linux` (Blender 4.2 LTS and 5.2 LTS, sha256-pinned), and on `companion-v*` tags or by
hand `bundle` (Linux x64/arm64, Windows, macOS arm64/x64; unsigned) and a draft release.
