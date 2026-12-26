# The bridge: the Noema Companion ↔ NoemaBridge, the add-in inside Fusion

Plan phase 6 §1a, §1d, §3b; ADR 077/078. This file is the protocol. Both sides follow it:

- the Companion: `companion/src-tauri/src/bridge.rs` (listener), `programs/fusion.rs` (install, `bridge.json`);
- the add-in: `companion/fusion-addin/NoemaBridge/bridge_client.py`.

If code and this file disagree, this file wins and the code is fixed.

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
{ "bridge": 1, "auth": "hmac", "host": "127.0.0.1", "port": 47614, "secret": "<64 hex>", "companion": "0.1.0" }
```

- `port`: the bridge listener's port. It is the first free one of 47613–47616 that the HTTP API did not take, else the
  first free one of 47617–47620.
- `secret`: 32 random bytes in hex, made once and kept in the OS keychain (Keychain, Credential Manager, Secret Service).
  Without a keychain it goes in a 0600 file. It authorises **only** this bridge, never the HTTP API.
- `auth`: always `"hmac"`. The add-in also knows `"secret"` and `"auto"` (W3's fallbacks); the Companion never asks for
  them.
- The add-in ignores keys it does not know (`bridge`, `host`, `companion`). It always dials `127.0.0.1`, whatever `host`
  says. It rereads the file before every connection.

## Transport

- TCP to `127.0.0.1:<port>`. The Companion binds 127.0.0.1 only and drops a peer that is not loopback.
- One JSON object per line (`\n`), UTF-8.
- Before authentication, a line may be at most 4 KiB, and the hello must arrive within 5 s. Otherwise the Companion
  closes the connection.
- After authentication, the Companion's requests are at most 64 KiB (the add-in's limit). An answer is at most 1 MiB of
  line plus 64 KiB of envelope. A longer line closes the connection.
- One add-in at a time. A new connection that authenticates replaces the old one.

## Handshake (HMAC; the secret never crosses the socket)

`proof(role, challenge)` = HMAC-SHA256 with the UTF-8 secret as key, over the UTF-8 text
`noema-bridge/1 <role> <challenge>`, written in lowercase hex.

1. Companion → add-in, as soon as the connection is accepted:
   `{"challenge":"<32 hex>"}`
2. add-in → Companion:
   `{"hello":"fusion","v":1,"fusion":"<app.version>","addin":"<manifest version>","proof":proof("fusion", <Companion's challenge>),"challenge":"<16–256 chars, the add-in's own>"}`
3. Companion → add-in, if the proof is right (constant-time compare), `hello` is `"fusion"` and `v` is 1 or absent:
   `{"welcome":proof("companion", <add-in's challenge>),"companion":"<version>"}`

   The add-in checks `welcome` with `hmac.compare_digest` and hangs up if it is wrong. A program squatting the port learns
   nothing it could replay.
4. Anything else (a wrong proof, a browser's `GET / HTTP/1.1`, a port scan): the Companion closes the connection and sends
   no answer. A browser cannot get past step 2: it does not have the secret, and it cannot speak raw TCP.

## Requests (Companion → add-in) and answers

Every request has a string `id` (`[A-Za-z0-9_.:-]{1,64}`; the Companion sends `r1`, `r2`, …). The answer carries the same
`id`.

- **ping**: `{"id":"r1","op":"ping"}` → `{"id":"r1","pong":true,"fusion":"…","addin":"…"}`
- **snapshot**: `{"id":"r2","op":"snapshot","nonce":"<32 hex>","until":<ms>,"parts"?:["parameters",…]}`
  → `{"id":"r2","line":"NOEMA-PROBE <nonce> <json>"}`
  - `until` is the add-in's time box. A value below 10¹² is a budget in ms; above it, an epoch-ms deadline. The Companion
    sends a budget: what the page asked (`ms` of `POST /v1/observe`), capped at 8000 (`FUSION_LIM.ms`). The add-in clamps
    it to 250–8000 ms. The Companion waits 1.5 s longer than the box.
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

`v` / `bridge` is 1. A change that an older add-in cannot follow raises it. The Companion refuses another `v`, and the
add-in shows as `outdated` until the Companion installs the newer one, with the learner's consent.
