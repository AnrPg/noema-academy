# ADR 057 · Tool tasks (tool-task@1) and the Tool port: the learner's work in the real software, checked by exact assertions

* **Status:** proposed (2026-12-24; revised the same day after the first review of phase 3, findings T1–T30, and after the
  second, findings U1–U18 and T26, T28); PR 3 of the
  plan "teach software tools inside the app" (plan doc "Πλάνο: κώδικας και εργαλεία", the strategy matrix of tools; design
  doc of the Tool port). The screens follow the owner's picks 1 C, 2 C, 3 B, 4 A (below); the runtime stays opt-in until the
  owner accepts them, and this ADR is accepted with it.
* **See:** ADR 001 (interactive activities, the protocol), ADR 011 (the operation registry), ADR 052 (code@1: hints ×0.85,
  the runtime as a plugin), ADR 056 (the code workshop), docs/TOOL_TASKS.md, docs/INTERACTIVE_CODE.md
* **See also:** ADR 074 (Blender and Wireshark: `blender@1` and `wireshark@1`, desktop tools checked by their images' probes, and their binary starting files).
* **See also:** ADR 083 (the Noema Companion: the `Companion` port, pairing, `learn.tool_nonce`) and ADR 084 (`fusion@1` and the environment `companion`: a program on the learner's own computer).

## Context

After code (ADR 052, 056) the plan moves to the real tools: AWS first, then Blender, Docker, Kubernetes, Git, Databricks,
Fabric, Palantir. The owner's rules:

1. The learner uses the **real** software, not an imitation of it.
2. **No LLM at learner time.** What looks at the learner's work is deterministic code (a plugin per tool).
3. Checks through channels A–C of the strategy matrix (A: the tool's plugin or scripting, B: its official API, C: reading its
   files) are exact and graded like sim-spec; channels D (screen) and E (self-report) are not graded by this runtime.
4. Learners link their **own** accounts. A token stays encrypted on the device and goes through our API only for one check.
5. For a paid tool (AWS) the default is a free local emulator (LocalStack); Noema says when a step needs a real account and what
   it may cost. The same pattern holds for other paid tools.
6. Hexagonal: runtimes do not import the domain (eslint boundaries); composition wires.

## Decision

### The Tool port (`src/ports/tool.ts`)

One port per tool, implemented by an adapter (`src/adapters/<tool>/`), picked by a registry (`ToolRegistry`, built in
`src/composition/tool-tasks.ts`):

- `describe(): ToolDescriptor` — the tool's id (`aws@1`), its channel, its environments (each: `where` it is observed —
  `device` or `api` —, its `cost` — none, free-tier, paid — and whether it needs a `credential`), the parts of the state it
  `observes` and the kinds of thing it `prepares`. The catalogue of descriptors is data in `src/contracts/tool-task.ts`
  (`TOOL_CATALOG`), so the pack validator knows the tools without importing an adapter.
- `prepare(spec, session)` — creates the task's starting state (buckets, tables, users…) from a declarative spec, idempotently;
  returns a receipt of what it created.
- `observe(session)` — a JSON snapshot of the state (`ToolSnapshot`), read with calls that change nothing (list, get,
  describe; for Databricks also the author's fixed SELECT statements, below): the same state gives the same snapshot,
  sorted, bounded (lists ≤ 200), with no secret in it. A part the account may not read is left out and the snapshot marked
  `partial`; a refused key fails the whole observation (`tool.denied`); a tool that does not answer fails with
  `tool.unreachable`.
- `check(assertions, snapshot, opts)` — pure: the shared engine (below). No network.
- `highlight?(target)` — optional: where in the tool's own UI to look (a console URL, a menu path), for a hint.
- `reset(receipt, session)` — removes what `prepare` created and only that; reports removed, missing and kept (a learner's
  object inside our bucket keeps the bucket).

Every adapter passes the contract tests `src/ports/contract/tool.contract.ts` (as for every port: a new method is implemented
in every adapter and covered there): `fakeTool` (memory) and `awsTool` (LocalStack, recorded and live).

### The activity contract tool-task@1

An item of a pack with `runtime: "tool-task@1"` reads `activities/<id>/task.json`:

- `tool` (a catalogue id), `environments` (LocalStack first when the tool has it; a paid or free-account environment needs a
  `costNote` the learner sees before choosing it), `goal`, `title`, `region?`;
- `prepare` — the declarative starting state (for AWS: buckets with objects and versioning, DynamoDB tables, IAM users);
- `steps` (1–20): each with its text, 1–5 hints, the ids of the checks it closes, and the environments it `needs` (a step that
  only works in a real account says so);
- `checks` — **declarative assertions over the observed snapshot**, never code: `{id, label?, weight?, path, op, …}` with the
  ops `exists`, `absent`, `equals`, `matches` (a pattern of a linear-time subset of regular expressions, ≤ 200 characters,
  matched against ≤ 1024 characters: "Patterns run in linear time" below), `range` (numeric min/max), `count` (of the values a `[*]` or `[key=value]` path selects, with min/max), `includes`;
  paths are a small JSONPath-like language (`s3.buckets[name=logs].versioning`, `[0]`, `[-1]`, `[*]` with a quantifier
  `any` (every value by default));
- `pass` — the share of weight that passes (default 1).

The pack validator (`src/features/content/domain/activities/tool-task.ts`) refuses an unknown tool, a tool whose channel is not
graded (D, E), a missing cost note, a bad prepare spec, a bad assertion (unknown op, a path outside what the tool observes, an
unsafe pattern, a duplicate id), a step without hints or with a hint key that does not exist, a check no step closes.

### Grading

The same engine on the device and on the server (`evaluate` in `src/contracts/tool-task.ts`): the score is the weight of the
assertions that hold over the total, times **0.85 per hint used** (at least ×0.5), as code@1. `passed` when the raw share reaches
`pass`. The runtime reports `{score, passed, detail}` ("+id -id") to the core, which grades it as every reported activity.

### Patterns run in linear time (added 2026-12-24, review T1)

A `matches` pattern is never run with JavaScript's `RegExp`: a backtracking engine takes polynomial or exponential time on
patterns such as `^\w*\w*\w*\w*\w*!$`, and one such check froze the API's event loop for minutes (and a pack's pattern the
learner's tab). `src/contracts/tool-pattern.ts` parses the pattern into a small language and runs it with a Thompson NFA (a
Pike VM without captures): time ≤ the value's length × the program's size, plus a step budget (a match out of budget fails).
**One budget per check** (review U2: a budget per assertion let one legal check of 40 patterns take 2.2 s of the event loop):
all the matches of one `evaluate` share `PATTERN_LIM.checkSteps` (1 000 000 steps) and, where the caller gives its clock (the
server does), `PATTERN_LIM.checkMs` (25 ms); a match that would start after either is spent fails. A task has at most
`TOOL_LIM.patterns` (10) `matches` checks, refused by the validator and by the operation. The language: literals, `.`, `\d \D \w \W \s \S`, classes `[…]`, the anchors
`^ $ \b \B`, the quantifiers `? * + {n} {n,} {n,m}` (n, m ≤ 100) on one atom, groups `(…)` `(?:…)` with `|`, never quantified.
Refused: back-references, look-arounds, named groups, `\p{…}`, a quantified group, a quantifier after a quantifier. The pattern
must also compile as a `RegExp` with the `u` flag (only compiled, never run), and both say the same yes or no on the subset
(a differential test checks it). The pack validator and the operation refuse what the matcher refuses.

### Where it runs: the browser and our API

- **LocalStack** (cost none): observed **on the device**. The browser talks to the learner's own LocalStack
  (`http://localhost:4566`, keys `test/test`); nothing goes through our servers.
- **A real or free account**: observed **through our API** (browsers cannot call most AWS APIs: no CORS). The device sends the
  learner's key with one call of the operation `learn.check_tool_task`; the server observes, checks and answers.
- `prepare` and `reset` run only against LocalStack; in a real account Noema creates and removes nothing (the steps tell the
  learner what to create, and what it may cost).

### The operation learn.check_tool_task

A command of the registry (ADR 011), context C13, audience learner, runs on the server, not on MCP:

- input: `activityId`, `subject?`, `tenantId?`, `tool`, `environment` (real or free-account), `region?`, `host?`, `scope?`,
  `queries?`, `publisher?`, `packVersion?`, `assertions`, `hintsUsed`, `pass?`, `probe?`; output: the report and `observedAt`,
  `partial?`, `assertionsFrom`, `pack?` (`{sha256, version?, differs}`, a published grade: review U6), `probe?`;
- **the token is not in the input**: it comes in the HTTP header `Noema-Tool-Credential` (base64url JSON, `aws-keys`, `token`
  or `entra-client`; a secret ≤ 6 144, a session token ≤ 4 096, an id ≤ 256 and a tenant ≤ 253, each printable ASCII without a
  space, `"` or `\`, which fits a delegated Entra token and an AWS SSO session token — review T13; the header's cap, 14 503
  characters, is derived from the fields' at their largest, so a credential whose fields pass always fits — review U18; the
  Node server takes 32 KB of request headers in all, `maxHeaderSize` in `src/composition/api-node.ts`, as Node's default 16 KB
  leaves too little room beside the JWT), accepted only for operations listed in `TOOL_CREDENTIAL_OPERATIONS`, put in the call's context
  (`CallContext.toolCredential`) and dropped with the call. So the operation bus's idempotency receipt, the audit log, the
  event and the logs never hold it;
- idempotent: a repeated `Idempotency-Key` answers the first receipt without a second observation;
- emits `ToolTaskChecked` (ids and counts only, and `assertionsFrom`); an institution's task (`tenantId`) also writes an entry
  in the tenant's audit log, a failed check too (its reason code only), and only from the published checks (below); the
  snapshot is not kept, only its sha256 in the provenance;
- the idempotency receipt keeps **no value read from the learner's account** (review T28): the handler gives the operation bus
  a reduced `replayData`, the answer with ok and found per assertion and without `got` (the first value read: a bucket or table
  name, a query's cell), and the bus keeps only that for its receipt time (24 h, in the API's memory), marked
  `receipt.reduced: true`. The first answer, and a concurrent duplicate that waited for it, get `got`; a later replay does not.
  The provenance keeps the snapshot's hash;
- the adapter reads only the top-level parts the assertions' paths name (`ToolSession.parts`), a few at once, each within
  its share of the deadline (`ToolSession.until`); the snapshot is capped at 2 MB of JSON; a part not read in time, or over
  the cap, is `partial` (`dependency.timeout`, `snapshot.too_large`); Databricks keeps ≤ 100 columns a table and gives each
  query the time left (its wait 5–10 s) — review T7. Each reader gets its part's own deadline (`until` of its session): the
  Databricks queries budget against it, and when the time runs out the finished ones stay and the rest are `NOT_RUN`; AWS reads
  its services four at a time, in a real account too, and one at a time only in the tests that replay recorded answers in
  order (`awsTool({concurrency: 1})`) — review U11;
- a person may run 30 checks a minute and two at a time (`rate.limited` with `retryAfterMs`), beside the API's global limit
  (review T29);
- a link test (`probe: true`, Linked tools) has one assertion, observes the part it names only, emits no event, writes no
  audit entry (the bus's `noop`), and takes no `tenantId` or `publisher` (review T19);
- errors: `tool.credential_missing`, `tool.denied`, `tool.unreachable`, `dependency.timeout`, `plugin.unknown`,
  `input.constraint`, `dependency.unavailable`, `rate.limited`; deadline 25 s under the operation's 30 s.

### The token rule

A learner's key is kept **only on the device, encrypted** (the vault and its screen come with the UI of this PR), sent only in
the header of one check call over HTTPS, never in a request body, a query, a receipt, an event, an audit entry, a log or a
snapshot. The contract tests check that no secret appears in a snapshot, a receipt or a report (`holdsNoSecret`). The key
should be read-only (the docs give the AWS policy: `ReadOnlyAccess` or the list/describe actions the plugin calls).

**What the device's encryption does not do** (review T12, T26). The browser's AES-GCM key is non-extractable: no script can
read or copy the key itself, and a copy of IndexedDB taken off the device does not decrypt. But a script that runs on our
origin (an XSS, a compromised dependency of the page) can still ask WebCrypto to decrypt with that key, and so read every
linked key on this device while it runs. The defence against that is the page's: a strict Content-Security-Policy, no
third-party scripts on the app's origin, and escaping everything a tool or a pack shows. Unlink and log out wipe the records.

### Offline and fallback

LocalStack needs no network beyond the device. Without a reachable tool the runtime says so (`tool.unreachable`: "Is LocalStack
running?") and the task can be retried; a host without tools (`RuntimeHost.tools` absent) shows `noTools` and the item is not
graded. The runtime is opt-in (`manifests.ts`) until its screens are accepted.

### The AWS plugin and SigV4, without a new dependency

`src/adapters/aws/` observes S3 (buckets, region, versioning, objects), IAM (users, roles with their trusted services, local
policies, attached policies), Lambda (functions) and DynamoDB (tables, keys, billing, indexes) through the REST/query/JSON APIs,
signed by a small SigV4 signer (`sigv4.ts`, about 120 lines over the kernel's `sha256Hex`/`hmacSha256Hex`) and parsing XML with a
minimal safe parser (no DTD, no entities beyond the five). **No AWS SDK** is added: the SDK v3 clients would add megabytes to
the bundle and dependencies to audit, for four read-mostly APIs; the signer is checked against AWS's published test vectors and
against signatures computed by botocore.

Server-side request forgery is closed: the adapter calls only fixed hosts (`iam.amazonaws.com`,
`<service>.<region>.amazonaws.com`, the bucket's virtual host), the region must match `^[a-z]{2}(-[a-z]+)+-\d{1,2}$`, and the server's
fetch refuses redirects. The regions of AWS's other partitions (`cn-*`, `us-gov-*`, `us-iso*-`, `eu-iso*-`) are refused with a
clear message (their hosts are not `amazonaws.com`), in the pack validator and the adapter; a bucket whose `GetBucketLocation`
answers the legacy `EU` is read in `eu-west-1`, an empty answer in `us-east-1` (review T20).

### Tests

Unit tests of the engine, the prepare reader, the credential header, the signer, the session and the validator; the tool
contract on the fake tool and on AWS. AWS runs against **recorded exchanges of a real LocalStack 3.8** (Docker,
`src/adapters/aws/fixtures/localstack.json`) by default, against a live LocalStack with `NOEMA_LOCALSTACK=http://localhost:4566`,
and re-records with `NOEMA_RECORD=1`; the real-account path is tested against a fake AWS that checks the hosts and the
signatures.

### Tools without an emulator: Databricks, Microsoft Fabric, Palantir Foundry (added 2026-12-24)

Three more adapters of the same port, each observing the learner's **own** account through the vendor's official REST API (channel
B) and graded by the same engine; the endpoints were checked against the vendors' current references and are cited in
docs/TOOL_TASKS.md §10–12:

- `databricks@1` (`src/adapters/databricks/`): Unity Catalog's catalogs, schemas and tables (type, format, columns, properties),
  SQL warehouses, jobs (tasks, schedule), all-purpose clusters, the learner's home folder, and the results of the task's
  author-declared queries. Environments `free-account` (Free Edition, cost none) and `real` (paid). Credential: a personal access
  token (`token`).
- `fabric@1` (`src/adapters/fabric/`): workspaces, their items (lakehouses, warehouses, notebooks, pipelines, semantic models…)
  and each lakehouse's tables. Environments `free-account` (a trial capacity, free-tier) and `real` (paid). Credential: a
  delegated Entra token (`token`) or an Entra app (`entra-client`: client id, secret, tenant), exchanged by the server for a token
  with the client credentials flow for that one check.
- `foundry@1` (`src/adapters/foundry/`): the ontologies' object types and properties, and the datasets (branches, schema) of the
  folder or project the learner names (`scope`). Environments `free-account` (the Developer Tier) and `real`. Credential: `token`.

None has an emulator Noema could prepare and wipe, and a learner's real account is theirs: **their `prepares` is empty**,
`prepare` accepts only `{}` and makes nothing, offline, and `reset` removes nothing (`src/adapters/tool-http/prepare-nothing.ts`);
the steps say what the learner makes. The tool contract takes such a tool with an empty sample spec and `learner` (the learner's
work that makes the sample hold); a tool that prepares nothing needs no answer to prepare.

The port's `ToolSession` gains `host` (a learner's own host), `scope` (where inside the tool to look) and `queries`; the catalogue's
descriptor gains `learnerHost`, `scopePattern`, `queries` (how many, how many rows) and `paths`, the key paths of the snapshot. The
pack validator and the operation check every assertion's path, and the key of every `[key=value]` filter, against `paths`
(`pathShapeProblem`), so a typo in a path is refused when the pack is checked rather than failing for every learner. The
credential header takes the kind `entra-client` with its `tenant` (a GUID or a domain name), only with a client id.

Shared pieces: `src/adapters/tool-http/rest.ts` (a JSON client with the token in the Authorization header only; 401 refuses the
credential and stops the observation, 403 makes a part `partial`, a redirect, 429 or 5xx is `tool.unreachable`, any other answer
`dependency.unavailable` with the vendor's code and never its message; answers over 4 MB are not read).

### Hosts that differ per learner (server-side request forgery)

A Databricks workspace and a Foundry stack have the learner's own host, so the host is input. It is accepted only as a bare
lower-case DNS name under one of the tool's `apiHosts` (`*.cloud.databricks.com`, `*.azuredatabricks.net`, `*.gcp.databricks.com`;
`*.palantirfoundry.com`, `*.palantirfoundry.co.uk`; Fabric's hosts are fixed: `api.fabric.microsoft.com`,
`login.microsoftonline.com`): no scheme, user, port, path or IP literal (`hostProblem`, checked by the operation, the adapter and
its REST client). The server's fetch for tools (`src/adapters/tool-http/pinned-fetch.ts`, the webhook sender's pattern) resolves
the name, refuses it when any address is private, loopback, link-local, CGNAT or multicast, connects to the address it checked
(so a name cannot be re-pointed between the check and the call), https on port 443 only, and follows no redirect. It replaces
the platform fetch for every tool on the server, AWS included. Since review T16 the check is IANA's special-purpose registries
as CIDR ranges on the parsed bytes (`src/adapters/tool-http/addresses.ts`): beside the webhook sender's list, IPv4-compatible
and IPv4-mapped IPv6 in every spelling, NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), 6to4 `2002::/16`, Teredo and the other IETF
assignments `2001::/23`, `100::/64`, the documentation ranges (192.0.2/24, 198.51.100/24, 203.0.113/24, 2001:db8::/32,
3fff::/20), 192.88.99/24, 198.18/15, 240/4 and site-local `fec0::/10`; a text that is not an address is refused. When every
address of the name is public, they are tried in turn: an address that cannot be reached (`ENETUNREACH`, `ECONNREFUSED`…)
gives way to the next checked one, any other failure does not.

### Author-declared queries (Databricks)

A Databricks task may declare up to 5 fixed SQL queries whose results its checks read (`sql.results[id=…]`). They stay read-only
and cheap by six guards: (1) only the author writes them, in the pack; (2) the validator (`src/contracts/tool-sql.ts`) tokenises
the statement first (review T4: plain texts `'…'` `"…"`, ASCII words, numbers, symbols) and refuses outright a backslash
anywhere, a raw or prefixed text (`r'…'`, `R"…"`, `x'…'`), a triple quote, a backtick-quoted name (which also closes path
reads such as ``json.`s3://…` ``) and any non-ASCII character outside a text; it accepts one statement starting with SELECT
or WITH, with no comment, no inner `;`, no template, none of the words that write (INSERT, UPDATE, DELETE, MERGE, CREATE,
DROP, ALTER, COPY, CALL, EXECUTE, INTO, OVERWRITE, OPTIMIZE, VACUUM, GRANT…) as a bare word — a word inside a text, after a
`.` or called as a function is not one, so `replace(…)` and a column `comment` are fine (review T21) — and no call of a
function that reaches outside the tables (secret, try_secret, http_request, every `read_…`, the `ai_…` functions,
vector_search, reflect, java_method, `IDENTIFIER(…)`, which names a function or table by a text); the same check runs in the
pack validator, the operation and the adapter; (3) the server takes them from the published pack when it can (below); (4) they
run only on a warehouse that is already RUNNING: Noema starts no compute, so no cost and no Free Edition quota comes from Noema;
(5) each runs with `row_limit` ≤ 50, `byte_limit` 64 KB, `wait_timeout` 10 s and `on_wait_timeout` CANCEL; (6) the token's own
grants apply (the docs advise a principal with only USE and SELECT). What remains: a SELECT can call a function the learner
defined in their own workspace (it runs as the learner, in their account), and a warehouse may auto-stop between the check of
its state and the statement, which would start it again (a seconds-wide window).

### Assertions from the published pack (revised 2026-12-24, review T2, T3, T6)

The server can read published packs: they are public files of Supabase Storage (`noema-public/<publisher>/<subject>.json`,
cloud/supabase.sql §8). A new port, `ToolTaskSource` (`src/ports/tool.ts`; adapters `publicToolTasks` over the bucket's public
URL, `NOEMA_PACKS_URL`, and `memoryToolTasks`; contract `src/ports/contract/tool-task-source.contract.ts`), finds the activity
by publisher, subject and id. A built pack's `activities` is the registry `{format, items, parts?}` that `tools/noema_lib.py`
writes (an older pack's plain list is read too); the contract's fixture has that shape and a test reads a pack built by
`noema_lib.load_activities`.

**When the published checks are required.** Whenever a grade can count for someone else, the server grades with the published
task's `checks`, `pass` and `queries` and never with the device's list: an institution's task (`tenantId`, which writes the
tenant's audit log) and any task that names its pack (`publisher` and `subject`). If the pack, or the task in it, cannot be
read — no `NOEMA_PACKS_URL`, no such pack or task, the store failing — the check is **refused** (`input.constraint`, rule
`tool.published`, or `dependency.unavailable`), with a `failed` audit entry for a tenant; a published task for another tool is
refused too. **The refusal says why** (review U5): `params.reason` is `unnamed`, `no-source` (no `NOEMA_PACKS_URL`),
`unreadable` (over 8 MB, not JSON, refused by the store), `no-task` or `other-tool`, and it is never retryable, so the device
says "update the course or ask its author", not "Try again"; only a store that is down for now answers `dependency.unavailable`,
retryable. The API warns at start when it checks tool tasks without `NOEMA_PACKS_URL`.
**A copy that drifted** (review U6). A learner keeps the copy of a course they added from Explore, and its author may publish
another version. The device sends its copy's `packVersion`; a published grade answers `pack: {sha256, version?, differs}`, and
`differs` is true when that version, or the device's list of checks without their labels, is not the published one. The device
then asks the learner to update the course, since its steps, labels and "want" come from the older copy. `hintsUsed` is clamped to the hints the published task has. The answer says `assertionsFrom: "published"`, with
the pack's sha256 in the provenance.

**A learner's own pack.** A check with neither `tenantId` nor `publisher` (an unpublished or locally imported pack) is graded
with the assertions the device sends, through the same validation, and marked `assertionsFrom: "device"` in the answer and
in the event. **A device grade proves nothing to anyone but the learner** (a script can send `exists` and pass): it never
reaches an audit log, and nothing that reads `ToolTaskChecked` for someone else should count one.

The device must send the pack's `publisher` and `subject` for a published pack (the runtime's host knows where the pack came
from); a runtime that leaves them out of a published pack's task is graded as a local pack, which is why only `device`
grades are trusted by no one.

**Size and cache (T6).** The download stops past 8 MB (a declared `content-length` is not read at all, a stream is cancelled);
the tool tasks of a pack (never the pack) are kept 5 minutes by publisher/subject and then asked again with `If-None-Match`
(a 304 keeps them), "no such pack" for 1 minute; at most 200 packs are kept.
Institution packs given through assignments are not read yet (they do not live in the public bucket), so an institution's
task of such a pack cannot be checked through the API until they are.

### The screens: the owner's picks 1 C, 2 C, 3 B, 4 A (added 2026-12-24)

The owner chose among the mockups of the tool-task screens (`mockups/tool-tasks/index.html`):

1. **C · Full-screen task mode with a step rail.** The card in the lesson shows the tool, the title, the number of steps, the
   chosen place and the last result, with "Start task". The task then takes the whole screen (a modal dialog: focus kept inside,
   Esc and "Back to the lesson" return to the card): a rail of the steps (left from 700 px, across the top on phones, the
   check as its last stop) and one step at a time. A hint lowers the score ×0.85; the button's tooltip says how many are left and
   the score's tooltip shows the sum. The ⋮ menu changes the place, opens Linked tools and starts over.
2. **C · Linking both inline and in Settings.** The first time a task needs the learner's own account it shows a two-step
   helper inside the task (1 get the key, with the vendor's steps; 2 paste and test). The key is kept only when a test call
   succeeds. Afterwards **Settings › Accounts** (`#/me/tools`, `#/me/tools/<tool>`; an own item, the owner's pick of the
   first review, where it was Data and sync › Linked tools) lists AWS, Databricks,
   Fabric and Foundry with the masked key, host, scope, tenant, expiry when the token says it, last use and the tasks that used
   it; each can be tested again, replaced or unlinked (asked first). No other control moved. The words of the item, the page's
   title and the ⋮ entry ("Accounts", "Linked tools") are still to be made one (review U4, the owner's question). It shows when tool-task@1 is switched on; the page answers its address always.
3. **B · LocalStack or my AWS, chosen once per course.** The first AWS task of a course asks where its AWS tasks run:
   LocalStack (recommended; it says how many of the course's tasks run fully there, counted from the pack's tasks) or the
   learner's own account (it lists the authors' cost notes, never a figure of its own). The choice is kept per subject in the
   account setting `toolPlaces` and changed from the task's ⋮ or in Settings. On LocalStack a step that `needs` a real account
   is **watched**: its text and its `expected` result are shown, it is not graded and its checks leave the score.
4. **A · The result as a list of conditions.** Each check with ✓ or ✗, "found … · want …", the API call it read in a tooltip,
   a score bar and a dot per attempt (at most 20 kept with the state). The result is in an `aria-live` region.

**Contract:** a step may carry `expected` (a key: what the step's result looks like), only beside `needs`. The validator
refuses `expected` without `needs`. Nothing else changes in tool-task@1.

**The device's secrets: the `DeviceSecrets` port.** The app had no store for device secrets (only digests through
`crypto.subtle`), so a new port `src/ports/device-secrets.ts` (`put`, `get`, `remove`, `names`) has two adapters: memory (tests)
and browser (`src/adapters/browser/device-secrets.ts`). The browser adapter keeps one AES-GCM-256 key made with WebCrypto as
**non-extractable** in IndexedDB (`noema-device-secrets`, store `key`) and every secret as `{iv, data}` with a fresh 12-byte IV
(store `secrets`). A secret that cannot be decrypted (the key was cleared) reads as absent. The contract
(`src/ports/contract/device-secrets.contract.ts`) runs on both and checks that the raw store never holds the plain text.
Secrets are never synced to the account kv and never logged.

**Linked tools: `ToolLinks`** (`src/ports/tool.ts`, made by `src/composition/tool-links.ts`). One record per account and tool
on the device (`<account>|tool:<tool>`): the credential, the **host, the scope and the Fabric tenant** (inside an `entra-client`
credential) stored with it, when it was linked, when it expires (a JWT's `exp`), its last use and the tasks that used it.
A remote check sends host and scope in the input and the key only in `Noema-Tool-Credential`. This closes the open point
"where the device keeps the learner's host and scope". Unlink removes the record. The screens see `ToolLinkInfo` only, never the
secret. The HTTP transport gained `callWith(kind, input, {headers})` for the header; a query cannot carry headers, and a
caller's header cannot replace `accept`, `authorization` or the idempotency key when the transport sets them. Review T26
found that a caller's `authorization` survives when there is no session token and that the names are not compared
case-insensitively (`Authorization`); the callers are internal, and the fix (drop those names, in any case, from the caller's
headers) belongs to `src/adapters/http-ops/transport.ts`.

**Where LocalStack is.** An open decision of the owner. For now a setting under Linked tools › AWS gives the address
(default `http://localhost:4566`, kept per account on the device), and a tool that does not answer says "LocalStack does not
answer at <address>. Is LocalStack running?". A LocalStack pod in the learner's cluster workspace is left for PR 4.

**Wiring.** `src/composition/tool-tasks-device.ts` builds the gateway and the links of a device. `src/composition/tools-piece.ts`
does it once per page in `build/tools.js` (a lazy piece that `build/runtimes.js` loads the first time a tool task or
`#/me/tools` needs it, review T22), wraps the tool-task@1 plugin so its host carries `tools` and `toolLinks`, and
lends the settings view to the shell's `#/me/tools` (`src/composition/shell/tools-page.ts`). `RuntimeHost` gained
`toolLinks?` and `subject?()`. An API environment needs no adapter on the device (only device environments do), so the gateway
works for Databricks, Fabric and Foundry with only the remote call. The runtime stays opt-in until the owner accepts the
screens.

## Consequences

- A new tool is a descriptor in `TOOL_CATALOG`, an adapter that passes the tool contract and a line in `TOOL_ADAPTERS`; packs
  can use it as soon as the validator knows the descriptor.
- The server never runs code of the learner or the author for a check: assertions are data, validated by the same rules on
  both sides.
- Decided since: the encrypted vault and the account-linking screen (`DeviceSecrets`, `ToolLinks`, above); where the device
  keeps the learner's host and scope (with the key); which assertions the server grades ("Assertions from the published pack":
  the published ones whenever a grade counts for someone else, the device's only for a learner's own pack).
- Open: how a browser on our https site reaches `http://localhost:4566` (Private Network Access, LocalStack's own CORS
  allowlist: review T5); a LocalStack in the learner's workspace (PR 4). Closed since: a receipt without `got` (T28: the bus
  keeps the handler's `replayData`).
- Databricks, Fabric and Foundry are tested against answers hand-built from the vendors' documented example responses
  (`src/adapters/<tool>/fixtures/docs-examples.json`, marked so), not recorded from live accounts: before they leave opt-in, a
  run against a Free Edition workspace, a Fabric trial and a Developer Tier stack should confirm the shapes (Foundry's folder
  type `FOLDER` and the 404 of a dataset never built are assumptions).
- Open: the institution packs' tool tasks (read through the assignment, not the public bucket); other Foundry domains
  (government stacks).
- The screens (added 2026-12-24) follow the owner's picks 1 C, 2 C, 3 B, 4 A. Still open: where LocalStack runs (the device's
  address for now; a pod in the cluster workspace in PR 4); whether the authors' cost notes should carry a number so they can be
  summed (they are listed now); a learner who changes device links again there (keys never leave the device).
