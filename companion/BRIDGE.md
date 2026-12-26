# The bridge: the Noema Helper (the Companion) ↔ NoemaBridge, the add-in inside Fusion

Plan phase 6 §1a, §1d, §3b; ADR 083/084. This file is the protocol. Both sides follow it:

- the Companion: `companion/src-tauri/src/bridge.rs` (listener), `programs/fusion.rs` (install, `bridge.json`);
- the add-in: `companion/fusion-addin/NoemaBridge/bridge_client.py`;
- the page: `src/adapters/companion-http/companion.ts` (how long it waits for `POST /v1/observe`), with the numbers of
  `COMPANION_LIM` in `src/contracts/companion.ts`.

If code and this file disagree, this file wins and the code is fixed. The cross test `bridge_cross_the_add_in_itself`
(`companion/src-tauri/src/bridge.rs`, run with `NOEMA_BRIDGE_CROSS=require` by CI job e2e-linux) runs the add-in itself —
NoemaBridge.py with the fake adsk and the fake bracket (`companion/fusion-addin/fakes/fake_fusion.py`) — against the
Companion's listener and the `bridge.json` the Companion writes.

## Why a bridge

Fusion's API works only inside Fusion, on its main thread. The add-in runs there, and the Companion cannot call into it. So
the add-in **dials out** to the Companion over loopback TCP. Fusion never listens on a port, and the Companion's HTTP API
(the one web pages use) is a different listener with different rules.

## `bridge.json`

The Companion writes it into the installed add-in folder (`…/API/AddIns/NoemaBridge/bridge.json`):

- at install, after the learner says yes in the Companion's own window;
- again at every start of the Companion, because the bridge port can change.

The file has mode 0600 on macOS and Linux. Windows keeps it in the user's own `%APPDATA%`.

```json
{ "bridge": 2, "auth": "hmac", "host": "127.0.0.1", "port": 47614, "secret": "<64 hex>", "companion": "0.1.0" }
```

- `port`: the bridge listener's port. It is the first free one of 47613–47616 that the HTTP API did not take, else the
  first free one of 47617–47620.
- `secret`: 32 random bytes in hex, made once and kept in the OS keychain (Keychain, Credential Manager, Secret Service).
  Without a keychain it goes in a 0600 file. It authorises **only** this bridge, never the HTTP API.
- `auth`: always `"hmac"`, the only handshake there is. The add-in reads a file without `auth` as `"hmac"` and refuses
  one with any other value (it stays `no-config`): there is no plain-secret hello, so the secret never crosses the socket.
- The add-in ignores keys it does not know (`bridge`, `host`, `companion`). It always dials `127.0.0.1`, whatever `host`
  says. It rereads the file before every connection.

## Transport

- TCP to `127.0.0.1:<port>`. The Companion binds 127.0.0.1 only and drops a peer that is not loopback.
- One JSON object per line (`\n`), UTF-8.
- Before authentication, a line may be at most 4 KiB, and the hello must arrive within 1 s. Otherwise the Companion
  closes the connection.
- After authentication, the Companion's requests are at most 64 KiB (the add-in's limit). An answer is at most 1 MiB of
  line plus 64 KiB of envelope. A longer line closes the connection.
- At most 4 connections may wait for their handshake at once. One more closes the oldest waiting one, never itself
  (review D10): a local program that keeps idle connections open cannot keep the add-in out, because the add-in's
  handshake takes milliseconds and the add-in's own connection is always the newest.
- One add-in at a time. A new connection that authenticates replaces the old one, and the old one is closed (its pending
  requests fail as `bridge_missing`).

## Handshake (HMAC; the secret never crosses the socket)

`proof(role)` = HMAC-SHA256 with the UTF-8 secret as key, over the UTF-8 text
`noema-bridge/2 <role> <the Companion's challenge> <the add-in's challenge> <port>`, written in lowercase hex. `<port>` is
the bridge port in decimal: for the add-in, the `port` of `bridge.json` it dialled; for the Companion, the port its listener
is bound to. Both challenges and the port are in both proofs, so a program squatting the port in `bridge.json` cannot relay
the real Companion's challenge from another port (protocol 1 bound only one challenge; review C15).

1. Companion → add-in, as soon as the connection is accepted:
   `{"challenge":"<32 hex>"}`
2. add-in → Companion:
   `{"hello":"fusion","v":2,"fusion":"<app.version>","addin":"<manifest version>","proof":proof("fusion"),"challenge":"<16–256 chars [0-9A-Za-z_-], the add-in's own>"}`
3. Companion → add-in, if the proof is right (constant-time compare), `hello` is `"fusion"` and `v` is 2:
   `{"welcome":proof("companion"),"companion":"<version>"}`

   The add-in checks `welcome` with `hmac.compare_digest` and hangs up if it is wrong. A program squatting the port learns
   nothing it could replay. The add-in waits 5 s for the challenge and for the welcome; without them it hangs up and
   dials again later (back-off 1, 2, 4, 8, 15, 30 s; 1 s again after a session that authenticated).
4. Anything else (a wrong proof, a browser's `GET / HTTP/1.1`, a port scan): the Companion closes the connection and sends
   no answer. A browser cannot get past step 2: it does not have the secret, and it cannot speak raw TCP.

## Requests (Companion → add-in) and answers

Every request has a string `id` (`[A-Za-z0-9_.:-]{1,64}`; the Companion sends `r1`, `r2`, …). The answer carries the same
`id`.

- **ping**: `{"id":"r1","op":"ping"}` → `{"id":"r1","pong":true,"fusion":"…","addin":"…"}`
- **snapshot**: `{"id":"r2","op":"snapshot","nonce":"<32 hex>","until":<ms>,"parts"?:["parameters",…]}`
  → `{"id":"r2","line":"NOEMA-PROBE <nonce> <json>"}`
  - `until` is the add-in's time box: **always a budget in ms**, never a deadline (the two processes share no clock).
    The Companion sends what the page asked (`ms` of `POST /v1/observe`) clamped to 1000–8000 ms (`COMPANION_LIM.probeMinMs`,
    `FUSION_LIM.ms`; `companionProbeMs` in the contract, `probe::budget` in Rust). The add-in clamps what it gets to
    250–8000 ms, keeps 0.3 s of it to write the answer, and answers a missing or non-numeric `until` with the 8 s box and
    0 or less with the timeout line at once. The Companion waits 1.5 s longer than the box (`COMPANION_LIM.bridgeSlackMs`),
    and the page waits the box, plus those 1.5 s, plus 1 s for the loopback.
  - `parts`: only when the page named them. These are the snapshot's own parts (app, document, parameters, timeline,
    features, sketches, components, joints, mass); the add-in ignores names it does not know.
  - The line is exactly one line, for this nonce, at most 1 MiB (`FUSION_LIM.bytes`). The Companion checks all three and
    hands it to the page **unparsed**. The page (and, for a published pack, the server) parses it with `parseFusionProbe`.
  - Busy (the learner is inside a command), out of time or too big is not an error: it is a line whose JSON has
    `partial: [{key, code}]` (`fusion.busy`, `fusion.timeout`, `fusion.too_big`, `fusion.no_design`).
- **Errors**: `{"id":"r2","error":"bad-request"|"bad-nonce"|"unknown-op"}`. The `id` is `null` when the request had no
  valid id. The Companion answers the page `probe` (502).
- The add-in only reads. There is no op that edits, saves or opens a document in 6a. `open` (a starting `.f3d`) and
  `highlight` wait for phase 6b (plan O3, O12).

## What the page sees

`POST /v1/observe {"program":"fusion","nonce","parts"?,"ms"}`:

| Situation | Answer |
|---|---|
| The add-in answered a line | `{"line": "NOEMA-PROBE …"}` |
| No add-in connected | `bridge_missing` (409) |
| The add-in did not answer in time | `timeout` (504) |
| A wrong nonce, two lines, over 1 MiB, an `error` | `probe` (502) |
| Fusion on Linux | `program_missing` (404) |
| A second check while one runs | `busy` (409) |

The add-in's state shows in `GET /v1/programs` as `bridge`: `connected`, `installed`, `outdated` or `absent`. Each
connect and disconnect is also an event: `{"kind":"bridge","program":"fusion","state":"connected"|"installed"}`.

## Versioning

`v` / `bridge` is 2 (add-in 1.1.0; protocol 1 was add-in 1.0.0). A change that an older add-in cannot follow raises it. The
Companion refuses another `v`, and the add-in shows as `outdated` until the Companion installs the newer one, with the
learner's consent.
