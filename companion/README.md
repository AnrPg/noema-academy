# Noema Helper (the Companion)

A small desktop program (Tauri 2) that lets a Noema page in the learner's browser check work done in **Autodesk Fusion**
and **Blender** on the learner's own computer. Plan: phase 6 (`plans/phase6-companion-fusion.md`), ADR 083/084.
The learner sees it as **Noema Helper** (owner's pick O1: window titles, tray, installers, catalogue); the code, the binary
(`noema-companion`), its data folder, the deep-link scheme and the bundle identifier keep the name "Companion".

It runs in the tray (menu bar on macOS) and has no main window (owner's pick M6 B): each thing the learner has to decide (a
pairing code, consent to install the Fusion add-in, a folder for task files) opens its own small dialog that names the site.
A start by hand (not the login item's, which passes `--autostart`) opens a small window that says the Helper is running and
where its icon is (review 2 D8); where there is no tray, starting it again opens "Sites and devices", which then has Quit.

## Layout

```
companion/
  app/                 the small windows (vanilla TS, no framework): main.ts, i18n.ts (catalogue + a small ICU formatter), style.css
  build.mjs            app/ → dist/ (esbuild) and i18n/companion/*.arb → i18n/<locale>.json → dist/i18n/
  BRIDGE.md            the protocol between the Companion and the add-in inside Fusion (both sides follow it)
  SECURITY.md          what the Companion may and may not do, and how each rule is enforced
  schema/              companion-api.v1.json, emitted by Rust (cargo run -- --print-schema), compared with src/contracts/companion.ts
  src-tauri/           the Rust core
    src/api/           the local HTTP API v1 (axum): guard (Host, Origin, sizes, content type), handlers, router tests
    src/core.rs        pairing, grants, consent requests, observe, files, open, events — the one place the rules live
    src/programs/      blender.rs (detect, version, the fixed probe argv), fusion.rs (add-in folders, install, bridge.json)
    src/bridge.rs      the bridge listener the Fusion add-in dials (HMAC handshake, BRIDGE.md)
    src/app.rs         the tray menu, the dialogs and their commands, the native pickers; headless.rs: the debug test mode
    src/identity.rs    the Helper's own key pair: every /v1/hello is signed over the page's nonce (review C4)
    resources/blender_probe.py   byte for byte cloud/runner/images/blender/probe/blender_probe.py (build.rs copies it, CI compares)
  fusion-addin/        NoemaBridge, the add-in inside Fusion (its own README; embedded into the Companion by build.rs)
  tests/               schema.test.mjs, i18n.test.mjs; e2e/local-api.test.mjs (+ fake_fusion.py), e2e/contract.test.mjs (the web
                       port's contract suite against the real Helper), e2e/gui-smoke.sh (the windows under Xvfb)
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
node --test --experimental-strip-types companion/tests/e2e/contract.test.mjs   # src/ports/contract/companion.contract.ts, live
xvfb-run -a -s "-screen 0 1024x768x24" dbus-run-session -- companion/tests/e2e/gui-smoke.sh companion/src-tauri/target/debug/noema-companion
```

A release build downloads a published task's files from the packs bucket compiled in: set `NOEMA_PACKS_URL`
(`https://<supabase>/storage/v1/object/public/noema-public`, as the API server's) when building it; CI takes it from the
repository variable of the same name and refuses a tagged build without it.

Debug builds only accept the test flags (`--headless --store memory --test-origin http://127.0.0.1:<port> --port <first>
--test-packs-url … --auto-consent allow|deny --auto-grant <dir> --test-addin-base <dir> --test-fusion --control`); a release
build exits with code 2 when it sees one. `--control` reads test commands on stdin (`answer allow|deny [folder]`,
`unpair-all`, `clock <ms>`, `sync <n>`) so a test can play the learner's part in the dialogs (`tests/e2e/contract.test.mjs`).

## The local API v1

Loopback only (`127.0.0.1` and `[::1]`), first free port of 47613–47616. Shapes, limits and error codes are
`src/contracts/companion.ts`; Rust mirrors them in `src/shapes.rs`, `src/limits.rs`, `src/error.rs`, and `tests/schema.test.mjs`
compares the two. Routes: `GET /v1/hello`, `POST /v1/pair/start`, `POST /v1/pair/finish`, `DELETE /v1/pair`,
`GET /v1/programs`, `POST /v1/programs/fusion/addin`, `GET|POST /v1/grants`, `POST /v1/observe`, `POST /v1/files`,
`POST /v1/open`, `GET /v1/events`. Every error code the Companion sends is in `COMPANION_WIRE_ERRORS`, among them
`unsupported` (501: a build without the packs host, or an op that waits for phase 6b), `unavailable` (502: the packs host
did not give the file) and `internal` (500).

## The windows and the tray (mockup M6 B)

- **A dialog per request** (`ask-<id>`): "Pair with a site" (the site, the code, the code's time left, the Helper's key
  fingerprint the page shows too, Deny), "Install the Fusion add-in?" (Not now / Install, then installed or "close Fusion
  and try again"), "Choose a folder" (what for, Refuse / Choose folder…). It opens on top, names the site, moves the focus to
  its heading (never to a button), and closes itself once answered or once what it asked about is over. The pairing dialog
  is the exception to "on top": the code is typed into the browser, so it opens without the focus and not on top (review 2
  D9).
- **The tray menu**: Noema Helper and its version; "Paired sites: n · reachable from this computer only"; a warning when
  another program holds port 47613; "Waiting for you: n…" (brings the dialogs back); the programs (Fusion and its add-in,
  Blender) and Locate Blender…; Sites and devices… and Folders… (two small windows: Unpair, with a confirmation, and Remove);
  Start at login (a check mark); Quit Noema Helper. Closing a window never quits the Helper. When the kept key could not be
  read at start (a locked keychain), a line says so: this run signs with a key of its own, pages ask to pair again, and a
  restart with the keychain unlocked brings the kept key back (review 2 D1).
- **Buttons in a list** name their row to screen readers: "Unpair https://…", "Remove Blender tasks" (review 2 D12).
- **Screen readers** (review C13): only the status line under a dialog is a live region (a wrong code, the code's last minute
  and last half minute, the result); the per-second countdown is not announced; the code is read digit by digit.

The windows read `dist/i18n/<locale>.json` for the OS language (English per missing key); the tray and the window titles read
the same files (plain `{name}` arguments only there).

## CI

`.github/workflows/companion.yml`: `rust` (fmt, clippy, test, probe identity, schema, cargo deny, cargo audit), `rust-os`
(`cargo test` on Windows and macOS: drives, system folders, paths), `addin` (unittest with the fake design), `e2e-linux`
(Blender 4.2 LTS and 5.2 LTS, sha256-pinned; the web port's contract suite against the real Helper; the windows' smoke test),
and on `companion-v*` tags or by hand `bundle` (after all of these; Linux x64/arm64, Windows, macOS arm64/x64; unsigned;
`NOEMA_PACKS_URL` from the repository variable) and a draft release.
