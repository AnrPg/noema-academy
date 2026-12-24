# ADR 057 · Tool tasks (tool-task@1) and the Tool port: the learner's work in the real software, checked by exact assertions

* **Status:** proposed (2026-12-24); the non-UI core of PR 3 of the plan "teach software tools inside the app" (plan doc
  "Πλάνο: κώδικας και εργαλεία", the strategy matrix of tools; design doc of the Tool port). The screens wait for the owner's
  picks among the UI mockups; the runtime stays opt-in until then.
* **See:** ADR 001 (interactive activities, the protocol), ADR 011 (the operation registry), ADR 052 (code@1: hints ×0.85,
  the runtime as a plugin), ADR 056 (the code workshop), docs/TOOL_TASKS.md, docs/INTERACTIVE_CODE.md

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
- `observe(session)` — a **read-only** JSON snapshot of the state (`ToolSnapshot`): the same state gives the same snapshot,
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
  ops `exists`, `absent`, `equals`, `matches` (a bounded regular expression: no back-references, no repeated groups, ≤ 200
  characters, matched against ≤ 1024 characters), `range` (numeric min/max), `count` (of the values a `[*]` or `[key=value]` path selects, with min/max), `includes`;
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

### Where it runs: the browser and our API

- **LocalStack** (cost none): observed **on the device**. The browser talks to the learner's own LocalStack
  (`http://localhost:4566`, keys `test/test`); nothing goes through our servers.
- **A real or free account**: observed **through our API** (browsers cannot call most AWS APIs: no CORS). The device sends the
  learner's key with one call of the operation `learn.check_tool_task`; the server observes, checks and answers.
- `prepare` and `reset` run only against LocalStack; in a real account Noema creates and removes nothing (the steps tell the
  learner what to create, and what it may cost).

### The operation learn.check_tool_task

A command of the registry (ADR 011), context C13, audience learner, runs on the server, not on MCP:

- input: `activityId`, `subject?`, `tenantId?`, `tool`, `environment` (real or free-account), `region?`, `assertions`,
  `hintsUsed`, `pass?`; output: the report and `observedAt`, `partial?`;
- **the token is not in the input**: it comes in the HTTP header `Noema-Tool-Credential` (base64url JSON, `aws-keys` or
  `token`), accepted only for operations listed in `TOOL_CREDENTIAL_OPERATIONS`, put in the call's context
  (`CallContext.toolCredential`) and dropped with the call. So the operation bus's idempotency receipt, the audit log, the
  event and the logs never hold it;
- idempotent: a repeated `Idempotency-Key` answers the first receipt without a second observation;
- emits `ToolTaskChecked` (ids and counts only); an institution's task (`tenantId`) also writes an entry in the tenant's audit
  log, a failed check too (its reason code only); the snapshot is not kept, only its sha256 in the provenance;
- errors: `tool.credential_missing`, `tool.denied`, `tool.unreachable`, `plugin.unknown`, `input.constraint`,
  `dependency.unavailable`, `rate.limited`; deadline 25 s under the operation's 30 s.

### The token rule

A learner's key is kept **only on the device, encrypted** (the vault and its screen come with the UI of this PR), sent only in
the header of one check call over HTTPS, never in a request body, a query, a receipt, an event, an audit entry, a log or a
snapshot. The contract tests check that no secret appears in a snapshot, a receipt or a report (`holdsNoSecret`). The key
should be read-only (the docs give the AWS policy: `ReadOnlyAccess` or the list/describe actions the plugin calls).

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
fetch refuses redirects.

### Tests

Unit tests of the engine, the prepare reader, the credential header, the signer, the session and the validator; the tool
contract on the fake tool and on AWS. AWS runs against **recorded exchanges of a real LocalStack 3.8** (Docker,
`src/adapters/aws/fixtures/localstack.json`) by default, against a live LocalStack with `NOEMA_LOCALSTACK=http://localhost:4566`,
and re-records with `NOEMA_RECORD=1`; the real-account path is tested against a fake AWS that checks the hosts and the
signatures.

## Consequences

- A new tool is a descriptor in `TOOL_CATALOG`, an adapter that passes the tool contract and a line in `TOOL_ADAPTERS`; packs
  can use it as soon as the validator knows the descriptor.
- The server never runs code of the learner or the author for a check: assertions are data, validated by the same rules on
  both sides.
- Open: the encrypted vault and the account-linking screen; how a browser on our https site reaches `http://localhost:4566`
  (Private Network Access); a LocalStack in the learner's workspace (PR 4); whether the server should accept assertions sent by
  the device or load them from the published pack.
