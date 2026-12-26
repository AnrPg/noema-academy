# ADR 083 · The Noema Companion: a local helper on the learner's computer, its API, pairing and limits

* **Status:** accepted (2026-12-26), with the owner's picks among the phase 6 mockups (M1 A, M2 C, M3 A, M4 B, M5 A, M6 B,
  M7 B) and the open questions: O1 the app is called **Noema Helper** in every word a learner reads (code, ids and logs keep
  `companion`), O2 unsigned builds with no updater for a closed test, O7 the nonce and `observedOn: "learner-device"`, O9 local
  programs for a learner's own packs too, O11 a Linux build. First written as proposed (2026-12-26): phase 6a of the plan
  "teach software tools inside the app" (the phase 6 plan, "Noema Companion + Fusion"); the defaults it named until the picks
  ("no words of it on screen yet", O1) no longer hold: see "Review 1 of phase 6" below.
* **See:** ADR 057 (tool tasks, the Tool port, `DeviceSecrets`, the device gateway), ADR 072 (the server runner: what a
  probe line is, the accepted risk of a probe output), ADR 074 (the Blender probe, starting files by sha256), ADR 084
  (`fusion@1` and the programs on the learner's computer), ADR 029 (body limits by operation), docs/TOOL_TASKS.md §23.

## Context

Some programs a course teaches cannot be streamed from our server: Autodesk Fusion runs only on Windows and macOS under the
learner's own Autodesk licence, and a learner may prefer the Blender they already have. A page in the browser cannot read a
program's state on the computer. The owner's rules hold: the learner uses the real program; checks are plain code with no AI
at learner time; every port method is in every adapter with contract tests; the screens wait for the owner's pick among
clickable mockups.

## Decision

### A local helper, not a browser extension

- **The Noema Companion** (`companion/`, Tauri 2, a tray app with no main window, installed per user without admin rights)
  runs a small HTTP server on **loopback only** (`127.0.0.1` and `[::1]`, port 47613, then 47614–47616 when taken:
  `COMPANION_PORTS`). It never signs in to Noema and never calls our API; the page does. It downloads only published
  starting files from the packs host, and updates.
- **The shapes are TypeScript's** (`src/contracts/companion.ts`): the API version (`COMPANION_API` 1), the ports, the allowed
  origins, the limits (`COMPANION_LIM`), the requests and answers, the wire errors and `companionSchema()`, a JSON Schema
  2020-12 the Companion's own tests compare with their Rust types.

### How the page talks to it

- `fetch` to `http://127.0.0.1:<port>/v1/…` with `targetAddressSpace: 'loopback'` (Chrome's Local Network Access from 142,
  Edge's from 143). A public HTTPS page reaching loopback needs the learner's local network permission; with it the http://
  loopback URL is not mixed content. Before a call the adapter asks `navigator.permissions.query({name: 'loopback-network'})`
  (an unknown name counts as `prompt`; the legacy `local-network-access` name is never queried, it crashed older Chrome).
  While the browser would still ask, `status()` answers `unasked` without a request: the first request comes from the
  learner's click (`status({ask: true})`).
- No WebSocket (Local Network Access does not cover it yet), no native messaging (it needs an extension), no relay through
  our server (only if Safari or Firefox cannot reach loopback: O4). A `noema-companion://` link only brings the Companion's
  window forward; it is never trusted for data.
- The page finds the port with `GET /v1/hello` (no token): the first port that answers `{app: "noema-companion", api}`
  for this origin is the Companion's; another program on the port is skipped.

### Pairing: one browser origin and one Noema account with one computer

- `POST /v1/pair/start` → a pairing id; the Companion shows a 6-digit code and the origin from the `Origin` header. The
  learner types the code in the page: `POST /v1/pair/finish {pairingId, code, accountTag}` → a token of 32 random bytes,
  base64url, shown once. At most 5 tries and 2 minutes per pairing id (`companion.pair_code`, `companion.pair_expired`).
- The page keeps the token in `DeviceSecrets` as `<account>|companion:<origin>` (`companionSecretName`); the Companion keeps
  only its SHA-256. The account tag is `sha256("noema-companion|<origin>|<account>")` (`companionAccountTag`): never an
  email, and another account on the same browser pairs on its own, with its own grants.
- A 401 makes the page forget its token (`companion.unpaired`); `DELETE /v1/pair` or the Companion's list unpairs both sides.

### What it may do, and what it never does

- **Origins:** exactly `https://noema.anr.4kq.net` and `https://noema-staging.anr.4kq.net` (`COMPANION_ORIGINS`); debug
  builds add `http://localhost:<port>` and `http://127.0.0.1:<port>`. Another origin, or none, gets 403 with no CORS
  headers. **DNS rebinding:** a `Host` other than `127.0.0.1:<port>`, `[::1]:<port>` or `localhost:<port>` gets 421.
- **Sizes and rates:** request bodies ≤ 64 KB; a probe line ≤ 1 MB; one probe at a time per program; 60 calls a minute per
  token and 10 pairings an hour.
- **Grants:** it reads only inside folders the learner picked in the native folder dialog (`POST /v1/grants` asks; the answer
  comes through `/v1/events`). Targets are relative paths (`WORKSPACE_PATH_RE`) inside the task's folder
  `<grant>/<subject>/<activity>` (`localTaskFolder`); leaving the grant is refused (`outside_grant`).
- **Installing into another program** (the Fusion add-in, ADR 084) needs the learner's consent in the Companion's own window;
  the page may only ask (`POST /v1/programs/fusion/addin`).
- **It never** runs author or learner code, runs a shell, writes into or saves a learner's design, captures the screen,
  keystrokes or the accessibility tree, reads outside grants, holds a tool's credential, listens on a non-loopback address,
  or uploads a snapshot anywhere: the probe line goes back to the page that asked, which decides (ADR 084).

### The port and its adapters

- **`Companion`** (`src/ports/companion.ts`): `status`, `pair`, `confirm`, `unpair`, `programs`, `installBridge`, `grants`,
  `requestGrant`, `observe` (the raw probe line, unparsed), `fetchFile`, `open`, `events`. Its states: `absent`, `blocked`
  (the browser refused loopback), `unasked`, `unpaired`, `paired`, `outdated` (another API version).
- **Adapters:** `src/adapters/memory/companion.ts` (an in-memory Companion app and a port over it, for tests and the
  device-side e2e), `src/adapters/companion-http/companion.ts` (loopback HTTP, wired in `src/composition/tools-piece.ts`);
  `src/adapters/testing/fake-companion.ts` serves the memory app as `fetch`. Both adapters pass
  `src/ports/contract/companion.contract.ts`.
- **Errors:** the wire errors (`COMPANION_WIRE_ERRORS`) map to `companion.*` codes: `absent`, `blocked`, `unpaired`,
  `outdated`, `denied`, `program_missing`, `bridge_missing`, `pair_code`, `pair_expired`, and to `rate.limited`,
  `dependency.timeout`, `dependency.unavailable`, `input.invalid`, `input.constraint`, `tool.unreachable` and
  `internal.unexpected` for the rest (`companionWireError`). Every code the Companion sends is in the contract (CI compares
  error.rs `WIRE` with `COMPANION_WIRE_ERRORS`): `unsupported` (501) reads as `companion.outdated` (a newer Companion can),
  `unavailable` (502, the packs host did not give a file) as `dependency.unavailable`, `internal` (500) as
  `internal.unexpected`. The `companion.*` codes are **internal** codes for now (like `tool.*`,
  `INTERNAL_ERROR_CODES` with their rules in `src/kernel/failure.ts`): the words a learner reads for them come with the
  screens after the mockup picks (W11), and then the codes move to the user-facing table of docs/i18n.md §6 with their
  texts in i18n/errors.

### Grading on the server: a nonce, not a signature

- A published task's snapshot is graded by the server: the page asks `learn.tool_nonce` (a query: a nonce for this person
  and activity, 32 hex, an HMAC of the server's secret, 5 minutes, taken once per process), the Companion runs the probe
  with it, and the page sends the line to `learn.check_tool_task` (`probeLine`, `nonce`). The server parses it with the
  same pure parser as the device (`LOCAL_PROBES`), refuses a wrong, stale or used nonce (`input.constraint`, rule
  `tool.nonce`), a cut line or one over its cap, and grades with the published checks. The answer and the event say
  `observedOn: "learner-device"`.
- Forgery is possible: the learner controls the computer. It is the accepted risk of LocalStack and of ADR 072's probe
  output; the nonce stops a replay. A signature by a key registered at pairing waits for the owner (O7).
- `learn.check_tool_task` declares its own body limit, 3 MiB (`CHECK_BODY_BYTES`): a probe line of up to 1 MB with its
  quotes escaped, and the task's checks (docs/adr/029 "Body limits by operation").
- Offline, or for a learner's own pack, the device grades with its copy (`assertionsFrom: "device"`). Queuing an offline
  line of a published task for the server (≤ 7 days, `COMPANION_LIM.offlineLineMs`) is not built yet.

## Consequences

- A program the server cannot stream is taught with the learner's own copy, and its state is checked as plainly as a
  streamed one; a learner without the Companion keeps every other environment.
- Builds and signing (Apple Developer ID, Windows signing, the updater key: O2) are the owner's; unsigned builds warn.
- The Companion's own code, its add-in and its CI live under `companion/` and `.github/workflows/companion.yml`.

## Review 1 of phase 6 (2026-12-26): what holds now

This section supersedes the sentences above where they differ.

- **The name.** The learner reads "Noema Helper" on the page and in the Helper's own windows, tray and installers (O1); the
  pair of verbs is Pair / Unpair on both sides, and "Connect" names only the page's step that opens the loopback (the browser
  may ask its permission there).
- **The `companion.*` codes are user-facing** (`USER_ERROR_CODES` in `src/kernel/errors.ts`, their rules in
  `src/kernel/failure.ts`, docs/i18n.md §6.2), with their words in `i18n/errors` in the 15 languages of the app. The sentence
  above that calls them internal codes "for now" no longer holds.
- **A Helper that does not serve this site** has its own state: a Helper that answers `GET /v1/hello` with 403 `origin` (its
  build does not list this origin) is `refused`, not `blocked`. `blocked` stays the browser's own refusal of the loopback
  permission. The page says "download the Noema Helper from this page", never "turn on the browser's switch", for `refused`.
- **The nonce is a query and is never kept.** `learn.tool_nonce` is sent with no headers of its own (the transport refuses
  headers on a query) and as POST with its input in the body, never cached (`sensitiveInput`, `BODY_QUERIES`), so a used
  nonce never comes back from a kept copy (`src/composition/tool-api.ts`, tested through the real HTTP transport in
  `src/composition/tool-api.test.ts`).
- **The nonce is bound to the pack:** the HMAC covers the person and `<publisher>|<subject>|<activity>`, so a nonce taken for
  one course's task is refused for another's of the same id.
- **The nonce's key is shared by the replicas:** `NOEMA_TOOL_NONCE_SECRET` (at least 32 characters, the same on every API
  replica), else `NOEMA_RUNNER_SECRET`; with neither, a key of this process (a development server, one replica), and the API
  logs `noema.api.tool_nonce` (`nonce_secret_unset`) at start. Single use holds per process: the replicas share the key, not
  the memory of the nonces taken, so on two replicas, or across a restart, one nonce could be taken twice within its 5
  minutes by its own person for the same task. That is the accepted limit (the same as the terminal's tickets, ADR 072); a
  shared store of taken nonces is not built.
- **Only where the author lets the learner work.** `learn.check_tool_task` grades a published task only in one of the
  environments its published task lists (`PublishedToolTask.environments`; none listed: the tool's default only), for every
  environment: any other is refused (`input.constraint`, rule `tool.where`, reason `not-offered`), so a task its author has
  observed by our runner is never graded from a line of the learner's computer. A probe line's cap is counted in bytes
  (UTF-8), as the Helper counts it.
- **Starting files are downloaded.** For a published Blender task on the computer the page asks the Helper to put each of
  the task's `local.blobs` into the task folder (`/v1/files`, never `replace`: a file there already is the learner's and
  stays) before the learner starts, then offers **Open in Blender** (`/v1/open`). A course that is not published has no
  files the Helper may fetch: the page says which files to put in which folder. The sentence above "it downloads only
  published starting files from the packs host, and updates" holds for the files; there is **no updater** (O2: unsigned
  builds for a closed test), so a new Helper is a new download.
- **The Helper's key at pairing.** When the adapter's `pair()` answers the Helper's key fingerprint (the signed hello of the
  Helper's side of this review), step 3 shows it beside the code field ("The Noema Helper's key: 3F2A 91C0 7B1E 0D44"), the
  same words the Helper's pairing window shows, so a code typed for another program is a red flag.
- **Events are read while the Helper's window asks.** After the page asks for an add-in install or a folder, it reads
  `/v1/events` every 2.5 s for at most 10 minutes: an answer `allowed` reads the Helper again, `denied` says so, `failed`
  (the learner allowed, the install failed) says to close Fusion and try again, and `unpaired` reads the Helper again.
- **A program the computer's system cannot run** (Fusion on Linux, `ToolDescriptor.local.os`) is said first, with the way
  out (skip), never through download and pairing.
- **A device copy older than the published pack:** after a published grade said `pack.differs`, the next probe of that task
  reads every part of the tool, so the published checks on parts the device's copy never names are graded.
