# The Noema Helper's security rules (the Companion)

Plan phase 6 §1d. Each rule names where it is enforced and which test proves it. A change to a rule changes this file, the
code and the test together.

| Rule | Where | Test |
|---|---|---|
| Listens on loopback only (`127.0.0.1`, `[::1]`), API and bridge alike | `server.rs` | e2e "who may call" |
| `Host` must be `127.0.0.1:<port>`, `[::1]:<port>` or `localhost:<port>`, else 421 (DNS rebinding) | `origin.rs::host_ok`, `api::guard` | `api/tests.rs` host cases, e2e |
| `Origin` must match the allow-list exactly (`https://noema.anr.4kq.net`, `https://noema-staging.anr.4kq.net`; debug builds add only the `--test-origin` given), else 403 with no CORS headers; a missing `Origin` is 403 | `origin.rs`, `api::guard` | `api/tests.rs`, e2e |
| Preflight only for allowed origins: `Access-Control-Allow-Origin: <origin>`, `Vary: Origin`, `Access-Control-Allow-Private-Network: true` | `origin.rs::preflight` | `api/tests.rs` |
| Bodies ≤ 64 KB, POST only as `application/json`, unknown fields refused, every answer `Cache-Control: no-store` | `api::guard`, `shapes.rs` (`deny_unknown_fields`) | `api/tests.rs` |
| Pairing: a 6-digit code shown only in the Helper's own dialog, 5 tries, 2 minutes, 10 starts an hour per origin, at most 2 codes waiting per origin (a third replaces the oldest); the learner can deny | `pair.rs` | `pair.rs` tests, e2e pairing |
| The Helper proves who it is (review C4): a key pair made at first start (Ed25519, the private key in the keychain); every `/v1/hello?nonce=` answer carries the public key and a signature over `noema-companion/1 hello`, the page's origin, the port called, the nonce and the answer's fields. The page pins the key when it pairs (the learner compares its fingerprint in the dialog and on the page) and from then on ignores an unsigned or wrongly signed hello, or one signed for another port (a relay); another program on 47613 gets no token. When no port signs with the pinned key but one signs validly with another (the Helper lost its key, or a squatter with a key of its own), the page forgets its token and says `rekeyed`: the learner pairs again, comparing the new fingerprint (review 2 D1). A hello may carry `tokenCheck`, a hash of the kept token hash that authorises nothing, so `paired` is about this browser's own pairing (review 1 C18) | `identity.rs`, `core.rs::hello`, `src/adapters/companion-http` | `identity.rs`, `api/tests.rs` signed hello, `companion.test.ts` impostor and relay, e2e signed hello |
| Several pairings per account (one per browser profile, at most 4; the least recently used goes); grants and requests go only with the account's last pairing | `core.rs::pair_finish`, `forget` | `core.rs` tests |
| Tokens: 32 random bytes, only their SHA-256 is stored, compared in constant time; per origin and account; revocable from the page and the window | `token.rs`, `store.rs`, `core.rs` | `token.rs`, e2e unpair |
| 60 calls a minute per token, 120 `hello` a minute per origin | `ratelimit.rs`, `core.rs` | e2e rate limit |
| Files: only inside grants, folders the learner picked in the native dialog (never the root, a drive, the home folder or one of its parents, a hidden folder of the home folder, an app-data folder or one inside it, a top-level system folder); relative paths only (`WORKSPACE_PATH_RE`, no `..`, no reserved Windows names); symlinks resolved and leaving the grant refused | `paths.rs`, `core.rs::answer_grant`, `too_wide` | `paths.rs` tests, `core.rs` too-wide cases, e2e symlink escapes |
| Grants belong to one origin and account; unpairing removes them | `core.rs` | e2e "another account" |
| Downloads only from the packs host compiled in (`NOEMA_PACKS_URL`, https), no redirects, size cap, sha256 checked before the file appears; only task file types (`COMPANION_FILE_EXTS`: models, images, data; never a script or program); an existing file stays (`exists`) unless `replace` is asked and the Helper wrote that file itself (its ledger of downloaded hashes): the learner's own files are never overwritten | `files.rs`, `core.rs::fetch_file` | `files.rs` tests, e2e, contract suite |
| No shell, ever. Blender runs with a fixed argv (`-b --factory-startup --disable-autoexec --offline-mode --python-exit-code 3 --python <probe> -- …`), a cleared environment, its own temporary HOME, a time box and a 1 MB output cap; its process group is killed on timeout. `open` starts Blender in its own process group with only the desktop's environment, and the Helper reaps it (no zombie) | `programs/blender.rs` | `blender.rs` tests (fake Blender), e2e with real Blender |
| The probe is the server's file, byte for byte | `build.rs`, `resources/blender_probe.py` | `blender.rs` test, CI `cmp` |
| One probe at a time per program | `probe.rs::ProbeLocks` | `probe.rs` tests |
| Installing the Fusion add-in needs the learner's yes in the Helper's own dialog; a page can only ask; an install that fails is said (`failed`) | `core.rs::ask_addin/answer_addin` | `api/tests.rs` consent |
| The bridge: its own listener, a secret in the add-in's `bridge.json` (0600), an HMAC challenge in both directions bound to the listener's port (protocol 2: a relay from another port fails), at most 4 connections waiting for their handshake, each for 1 s, a new one closing the oldest waiting one (never itself: idle connections cannot keep the add-in out, review 2 D10), a replaced add-in's connection closed; it never answers HTTP and never authorises the API | `bridge.rs`, `programs/fusion.rs`, `BRIDGE.md` | `bridge.rs` tests, e2e "bridge silent to the browser" |
| Secrets in the OS keychain (Keychain, Credential Manager, Secret Service); a 0600 file only where there is none, and the window says so. A keychain that is locked or refuses access is an error, never "no secret": the kept key and bridge secret are never overwritten for it; that run signs with a key of its own and the tray says so (review 2 D1) | `secrets.rs`, `identity.rs`, `core.rs::new` | `secrets.rs` tests |
| The windows: CSP `default-src 'self'` (no inline script or style), `freezePrototype`, only the eight commands of `app.rs` allowed, for the Helper's own windows only (`capabilities/default.json`); text from pages set with `textContent`; Start at login and Locate Blender… live in the tray menu (Rust), not in a page | `tauri.conf.json`, `capabilities/`, `app/main.ts` | `tests/i18n.test.mjs`, e2e `gui-smoke.sh`, review |
| Logs: local, 7 days; no tokens, snapshots or paths outside grants | `main.rs` | review |
| Supply chain: `Cargo.lock` and `package-lock.json` pinned, exact versions in `Cargo.toml`, `cargo deny`, `cargo audit` | `Cargo.toml`, `deny.toml` | CI `rust` |

## What it never does

Run author or learner code; run a shell; write into or save a learner's design; capture the screen, keys or the
accessibility tree; read outside grants; hold an Autodesk or other tool credential; listen on a non-loopback address; upload
files anywhere (a snapshot goes back only to the page that asked).

## Reporting

Report a security problem privately to the owner (see the repository's security policy), not in a public issue.
