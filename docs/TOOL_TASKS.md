# Tool tasks (tool-task@1): the learner's work in the real software

A tool task asks the learner to do something in a real program or service (AWS first; later Blender, Docker, Kubernetes,
Git…) and checks it by looking at the program's state, never at a picture of it and never with an LLM. The decisions are in
[ADR 057](adr/057-tool-tasks.md); this page is the working guide for authors and for whoever adds a tool.

## 1. How it fits

- **The Tool port** (`src/ports/tool.ts`): `describe`, `prepare`, `observe`, `check`, `highlight?`, `reset`. One adapter per tool
  (`src/adapters/aws/`, the fake one in `src/adapters/memory/tool.ts`); every adapter passes `src/ports/contract/tool.contract.ts`.
- **The catalogue** (`TOOL_CATALOG` in `src/contracts/tool-task.ts`): each tool's id, channel (A plugin/scripting, B official API,
  C files; D and E are not graded), environments, what it observes and prepares, and the hosts it may call.
- **The engine** (`evaluate` in `src/contracts/tool-task.ts`): pure, the same on the device and on the server.
- **The runtime** (`src/runtimes/tool-task/`): the activity in a lesson, opt-in until its screens are accepted.
- **The check through our API** (`learn.check_tool_task`, `src/features/tool-tasks/application/check.ts`): for a real or free
  account only.

## 2. The task (`activities/<id>/task.json`)

```json
{
  "tool": "aws@1",
  "environments": ["localstack", "free-account"],
  "costNote": "engine.lessons.aws1.cost",
  "goal": "engine.lessons.aws1.goal",
  "region": "eu-central-1",
  "prepare": { "buckets": [{ "name": "noema-logs", "objects": [{ "key": "readme.txt", "text": "hello" }] }] },
  "steps": [
    { "id": "versioning", "text": "…", "hints": ["…", "…"], "checks": ["versioned"] },
    { "id": "lambda", "text": "…", "hints": ["…"], "checks": ["fn", "fn-role"], "needs": ["localstack", "free-account"] }
  ],
  "checks": [
    { "id": "versioned", "path": "s3.buckets[name=noema-logs].versioning", "op": "equals", "value": "Enabled" },
    { "id": "fn", "path": "lambda.functions[name=resize].runtime", "op": "matches", "pattern": "^python3\\.1[0-9]$" },
    { "id": "fn-role", "path": "iam.roles[name=resize-role].trustServices", "op": "includes", "value": "lambda.amazonaws.com", "weight": 2 }
  ],
  "pass": 1
}
```

- `environments` lists where the learner may work. LocalStack comes first when the tool has it; an environment that may cost
  money (`real`) or needs an account (`free-account`) needs a `costNote`, which the learner reads before choosing it.
- Each step has 1–5 hints and closes some checks; every check is closed by some step. A step that only works in some
  environments says so with `needs`.
- A step with `needs` may also give `expected`: a key whose text says what the step's result looks like. On LocalStack such a
  step is only watched (§16): the learner reads its text and `expected`, and its checks leave the score. `expected` without
  `needs` is refused.
- `tools/noema_lib.py` merges `task.json` into the item when the pack is built; the pack validator
  (`src/features/content/domain/activities/tool-task.ts`) checks all of the above.
- **`needs` is one string** (review T26): the environment the step needs, such as `"needs": "free-account"`, never
  `localstack`; the list in the example above is refused by the validator.
- **The example's step, as the validator takes it** (review 2, T26): the `lambda` step with `needs` as one string, and the
  `expected` key that tells a learner on LocalStack what the step's result looks like:

```json
{ "id": "lambda", "text": "…", "hints": ["…"], "checks": ["fn", "fn-role"], "needs": "free-account", "expected": "engine.lessons.aws1.lambdaExpected" }
```
- A built pack holds the activities as the registry `{format, items, parts?}`; the item of a tool task is its
  `activities.json` entry with `task.json` merged in. This is the shape the server reads for §14.

## 3. Assertions

An assertion is data: `{id, label?, weight?, path, op, value?, pattern?, min?, max?, quantifier?}`, at most 40 a task.

**Paths** select values of the snapshot: keys joined by `.`, each followed by filters: `[0]` (first), `[-1]` (last), `[*]` (every
item), `[name=logs]` or `[name="a]b"]` (the items whose field equals the text). At most 200 characters and 12 segments. The first
key must be a part the tool observes (`s3`, `iam`, `lambda`, `dynamodb` for AWS).

**Ops**

| op | holds when |
|---|---|
| `exists` | some selected value is not null |
| `absent` | nothing is selected, or only nulls |
| `equals` | the selected values equal `value` (JSON equality) |
| `includes` | the selected lists contain `value` |
| `matches` | the selected strings match `pattern` (first 1024 characters) |
| `range` | the selected numbers are within `min`/`max` |
| `count` | the number of selected values is within `min`/`max`; the path ends with `[*]` or a `[key=value]` filter (`s3.buckets[*]`, not `s3.buckets`) |

With several selected values, `equals`, `includes`, `matches` and `range` need every one to hold, or any one with
`"quantifier": "any"`; nothing selected never holds.

**Patterns** are bounded: at most 200 characters, valid with the `u` flag, no back-references and no repeated groups (`(…)+`),
so no pattern can run for long.

**Patterns run in linear time** (review T1, ADR 057). A pattern is never run with `RegExp`: `src/contracts/tool-pattern.ts`
runs it with a Thompson NFA, whose time grows with the value's length times the pattern's size, never more, with a step
budget shared by all the values an assertion selects. It takes literals, `.`, `\d \D \w \W \s \S`, classes `[a-z0-9-]`
and `[^…]`, the anchors `^ $ \b \B`, the quantifiers `? * + {n} {n,} {n,m}` (n, m ≤ 100) after one atom, and groups `(…)` or
`(?:…)` with `|` inside, never followed by a quantifier. It refuses back-references, look-arounds, named groups, `\p{…}`, a
quantified group and a quantifier after a quantifier. `^\w*\w*\w*!$` is fine now; `(a|b)+` is written `[ab]+`.

**Grading**: the weight of the assertions that hold over the total weight, times 0.85 per hint used (never below ×0.5), as
code@1. `passed` when the raw share reaches `pass`. The report gives `detail` (`+versioned -fn`) and each result with what was
found.

## 4. Prepare

`prepare` describes the starting state; the tool creates it in LocalStack only, and `reset` removes what it created (and only
that). For AWS (`src/contracts/tool-prepare.ts`):

- `buckets` (≤ 20): `name` (S3 rules), `versioning?` (true or false), `objects?` (≤ 20: `key` ≤ 512 characters, `text` ≤ 16 KB);
- `tables` (≤ 20): `name`, `key` `{name, type: S|N|B}`, `sort?` (pay per request);
- `users` (≤ 20): `name`.

Prepare is idempotent (a second run creates nothing new). Reset keeps a bucket that holds objects the learner added and says
so (`kept`).

## 5. AWS (`aws@1`)

Channel B (the official APIs), signed with SigV4 (`src/adapters/aws/sigv4.ts`, no SDK). What the snapshot holds:

- `s3.buckets[]`: `name`, `region` (real accounts), `versioning` (`Enabled`, `Suspended` or null), `objects[]` (`key`, `size`;
  the first 100), `objectCount`, `truncated`;
- `iam.users[]` (`name`, `path`, `policies`), `iam.roles[]` (`name`, `path`, `trustServices`, `policies`; AWS's own service roles
  left out), `iam.policies[]` (the account's own: `name`, `attachments`);
- `lambda.functions[]`: `name`, `runtime`, `handler`, `memory`, `timeout`, `role` (its name), `packageType`, `architectures`;
- `dynamodb.tables[]`: `name`, `status`, `billingMode`, `keys[]` and `attributes[]` (`name`, `type`), `indexes`.

Lists are sorted and bounded (200). A service the key may not read is left out and listed in `partial`.

**Environments**

- `localstack` — the learner runs LocalStack on their computer (`docker run -p 4566:4566 localstack/localstack`); the browser
  observes `http://localhost:4566` with the keys `test`/`test`. Free; nothing goes through our servers.
- `free-account`, `real` — the learner's own AWS account, observed through our API (`learn.check_tool_task`, §7). The key should
  be read-only: the managed policy `ReadOnlyAccess`, or only `s3:ListAllMyBuckets`, `s3:GetBucketLocation`,
  `s3:GetBucketVersioning`, `s3:ListBucket`, `iam:List*`, `lambda:ListFunctions`, `dynamodb:ListTables`,
  `dynamodb:DescribeTable`. Noema creates and removes nothing in a real account.

The regions of AWS's other partitions (`cn-…`, `us-gov-…`, the ISO clouds) are refused with a clear message: their hosts are
not `amazonaws.com`. A bucket that `GetBucketLocation` places in the legacy `EU` is read in `eu-west-1`.

## 6. The session in the lesson

`src/runtimes/tool-task/session.ts` keeps where the learner works, the current step, the hints shown and the last report, and
saves them with the activity's state. The runtime (`runtime.ts`) needs the host's `tools` (a `ToolGateway`, wired in
`src/composition/tool-tasks.ts`): LocalStack is observed and checked on the device, an account through the API. It reports
`{score, passed, detail}` to the core like every reported activity; without tools it says the task is not available here, and
a tool that does not answer can be checked again.

## 7. The check through our API

`learn.check_tool_task` (a command, audience learner, idempotent, 30 s): the input has the activity, the tool, the environment,
the region, the assertions, the hints used and `pass`; the learner's key comes **only** in the header `Noema-Tool-Credential`
(base64url JSON: `{"kind":"aws-keys","id":"AKIA…","secret":"…","session?":"…"}`), which the API accepts for this operation only.
The key is not in the input, so the idempotency receipt does not hold it; it is not logged, stored or put in the event
`ToolTaskChecked` (ids and counts only) or the tenant's audit entry. The answer is the report with `observedAt` and `partial?`.
Errors: `tool.credential_missing`, `tool.denied`, `tool.unreachable`, `plugin.unknown`, `input.constraint`,
`dependency.unavailable`, `rate.limited`.

Since the first review of phase 3:

- **Which checks are graded (T3).** A check with `tenantId` (an institution's task) or with `publisher` and `subject` (a
  published pack) is graded with the published task's checks, `pass` and `queries` only, and `hintsUsed` is clamped to the
  hints the task has. When the published task cannot be read the check is refused (`input.constraint`, rule `tool.published`,
  or `dependency.unavailable`), never graded with the device's list. Only a learner's own local pack (neither `tenantId` nor
  `publisher`) is graded with the assertions sent, marked `assertionsFrom: "device"` in the answer and in `ToolTaskChecked`:
  such a grade proves nothing to anyone else and never reaches an audit log.
- **What is read (T7).** Only the snapshot's top-level parts that the assertions' paths name, a few at once, each within its
  share of the 25 s deadline; at most 2 MB of snapshot. A part not read in time or over the cap is in `partial`
  (`dependency.timeout`, `snapshot.too_large`); `partial` can also say `tool.denied`, `warehouse.not_running`,
  `scope.missing` and `scope.not_found`.
- **A link test (T19).** `probe: true` with one assertion on the part to read: no event, no audit entry; refused with
  `tenantId` or `publisher`.
- **A rate per person (T29).** 30 checks a minute and two at a time, beside the API's global limit (`rate.limited`,
  `retryAfterMs`).
- **The header's size (T13).** At most 12 288 characters (secret ≤ 6 144, session token ≤ 4 096): a delegated Entra token and
  an AWS SSO session token fit.
- **The receipt (T28).** The idempotency receipt is the answer, so for 24 h it holds each result's `got` (≤ 200 characters);
  keeping only ok/fail and the snapshot hash needs a change of the operation bus, still open.

## 8. Adding a tool

1. A descriptor in `TOOL_CATALOG` (id `name@n`, a graded channel, environments with `where`, `cost`, `credential`, what it
   observes and prepares, the hosts it calls), and its prepare reader in `src/contracts/tool-prepare.ts`.
2. An adapter `src/adapters/<tool>/tool.ts` implementing every method of the port; observation read-only, sorted, bounded,
   without secrets.
3. A run of the tool contract for it (`toolContract(...)`), against recorded exchanges by default.
4. A line in `TOOL_ADAPTERS` (`src/composition/tool-tasks.ts`), and the ADR updated.

## 9. Tests

`npm run test:unit` runs the engine, the prepare reader, the signer (AWS's published vectors and botocore's signatures), the
session, the validator, the operation and the tool contract on the fake tool and on AWS against recorded LocalStack 3.8
exchanges (`src/adapters/aws/fixtures/localstack.json`). With a LocalStack running:

```sh
NOEMA_LOCALSTACK=http://localhost:4566 node --test --experimental-strip-types src/adapters/aws/tool.test.ts   # live
NOEMA_LOCALSTACK=http://localhost:4566 NOEMA_RECORD=1 node --test --experimental-strip-types src/adapters/aws/tool.test.ts   # re-record
```

## 10. Databricks (`databricks@1`)

Channel B (the REST API), in the learner's own workspace: `free-account` is Databricks Free Edition (no cost, no card; serverless
compute only, one 2X-Small SQL warehouse, a daily quota after which compute stops until the next day), `real` a paid workspace
(a running warehouse or cluster costs money: the task's `costNote` says so). Both are observed through our API with the learner's
personal access token (`{"kind":"token","secret":"dapi…"}`) and the workspace's host (`host`: `<name>.cloud.databricks.com`,
`adb-<id>.<n>.azuredatabricks.net` or `<id>.<n>.gcp.databricks.com`, §13). There is no emulator, so `prepare` accepts only `{}`
and Noema creates and removes nothing; the steps tell the learner what to make. What the snapshot holds:

- `unity.catalogs[]`: `name`, `type`, `comment`, `schemas[]` (`name`, `comment`, `tables[]`: `name`, `type` such as `MANAGED`,
  `format` such as `DELTA`, `comment`, `columns[]` in their order (`name`, `type`, `nullable`, `position`), `properties[]`
  (`key`, `value`)). The catalogues `system` and `samples` are listed without their schemas; at most 10 catalogues and 40
  schemas are read table by table, 50 tables a schema;
- `warehouses[]`: `name`, `state` (`RUNNING`, `STOPPED`…), `size`, `type`, `serverless`, `autoStopMins`;
- `jobs[]`: `name`, `tasks[]` (`key`, `kind`: `notebook`, `python`, `sql`, `pipeline`, `dbt`…, `notebook` as `~/path`, `dependsOn`),
  `schedule` (`cron`, `timezone`, `paused`) or null;
- `clusters[]` (none in Free Edition): `name`, `state`, `sparkVersion`, `nodeType`, `workers`, `autoterminationMinutes`; a job's
  own clusters are left out;
- `workspace.objects[]`: the learner's home folder, two levels, as paths relative to it (`etl/ingest`), with `type` and `language`;
- `sql`: `warehouse` and `results[]` (`id`, `state`, `columns`, `rows[]` keyed by column name, numbers as numbers, `rowCount`,
  `truncated`) of the task's queries.

**Author-declared queries.** A Databricks task may declare up to 5 fixed queries, `"queries": [{"id": "n", "sql": "SELECT count(*)
AS n FROM main.default.orders", "rows": 1}]`, and check their results (`sql.results[id=n].rows[0].n`). Name every column with
`AS`: a path reaches only a column whose name is a key of the path language. The guards (ADR 057 "Author-declared queries"):

1. the pack validator and the server accept only one statement that starts with `SELECT` or `WITH`, with no comment, no `;`
   inside, no word that writes or changes the session (`INSERT`, `MERGE`, `CREATE`, `SET`, `COPY`, `CALL`, `INTO`…) and no
   function that reaches outside the tables (`secret()`, `http_request()`, `read_files()`, `ai_…()`, `reflect()`…)
   (`src/contracts/tool-sql.ts`);
2. the statements come from the published pack when the server can read it (§14), never from the learner;
3. they run only on a warehouse that is already `RUNNING` (Noema starts none: the learner starts it, so no cost comes from
   Noema); otherwise the snapshot marks `sql` partial with `warehouse.not_running`;
4. each runs with `row_limit` (≤ 50), `byte_limit` 64 KB, `wait_timeout` 10 s and `on_wait_timeout` `CANCEL`, inline JSON;
5. the token's own permissions apply: a token of a user or service principal with only `USE` and `SELECT` is the safest.

**How the guard reads a statement (review T4, T21).** It tokenises first: plain texts `'…'` and `"…"`, ASCII words, numbers and
symbols. It refuses outright a backslash anywhere, a raw or prefixed text (`r'…'`, `R"…"`, `x'…'`), a triple quote, any
backtick-quoted name (so a column named like a keyword cannot be written, and path reads such as ``json.`s3://…` `` are
closed) and non-ASCII characters outside a text. A word that writes is refused only as a bare word of the statement: inside a
text, after a `.` (`t.comment`) or called as a function (`replace(name, 'a', 'b')`) it is fine, and so is a column `comment`,
`set` or `use`. Every called function is checked on its last name: `secret`, `try_secret`, `http_request`, every `read_…`,
every `ai_…`, `vector_search`, `reflect`, `java_method`, `IDENTIFIER(…)` are refused. Each query gets the time left of the
deadline (a wait of 5–10 s); with less than that it is not run, and `sql` is `partial` (`dependency.timeout`). A table keeps
its first 100 columns.

**The token.** A personal access token (Settings → Developer → Access tokens) with a short lifetime. It can do what the learner
can do in the workspace; Noema uses it for `GET` calls and the statements above only.

Endpoints (each checked against the official reference in December 2026):
[catalogs](https://docs.databricks.com/api/uc-catalogs/v1/list-catalogs),
[schemas](https://docs.databricks.com/api/uc-schemas/v1/list-schemas),
[tables](https://docs.databricks.com/api/uc-tables/v1/list-tables),
[warehouses](https://docs.databricks.com/api/warehouses/v1/list-warehouses),
[jobs (2.2)](https://docs.databricks.com/api/jobs/v2/list-jobs),
[clusters](https://docs.databricks.com/api/clusters/v2/list-clusters),
[current user](https://docs.databricks.com/api/scim/v1/me),
[workspace list](https://docs.databricks.com/api/workspace-objects/v1/list),
[statement execution](https://docs.databricks.com/api/statement-execution/v1/execute-statement);
Free Edition's limits: [docs.databricks.com/aws/en/getting-started/free-edition-limitations](https://docs.databricks.com/aws/en/getting-started/free-edition-limitations).

## 11. Microsoft Fabric (`fabric@1`)

Channel B (the Fabric REST API), in the learner's own tenant: `free-account` is a Fabric trial capacity (60 days, free; it needs a
work or school tenant where the trial may be started), `real` a paid capacity. Observed through our API at the fixed hosts
`api.fabric.microsoft.com` and `login.microsoftonline.com`. The credential is either a Microsoft Entra token for Fabric
(`{"kind":"token","secret":"eyJ…"}`, delegated, scopes `Workspace.Read.All` and `Lakehouse.Read.All`) or an Entra app
(`{"kind":"entra-client","id":"<client id>","secret":"<client secret>","tenant":"<tenant id or domain>"}`), which the server
exchanges for a token with the client credentials flow (scope `https://api.fabric.microsoft.com/.default`) for that one check and
forgets. An app needs the tenant setting "Service principals can use Fabric APIs" and the Viewer role on the workspaces it
should see. Noema prepares nothing and removes nothing. What the snapshot holds:

- `workspaces[]`: `name`, `type` (`Personal` or `Workspace`), `capacity` (whether a capacity backs it), `items[]` (null when the
  credential may not see them, and `partial` says so): `name`, `type` (`Lakehouse`, `Warehouse`, `Notebook`, `DataPipeline`,
  `SemanticModel` and every other type as Fabric names it), `description`, and for a lakehouse `tables[]` (`name`, `type`
  `Managed` or `External`, `format` such as `Delta`), or null when Fabric does not list them (a lakehouse with schemas).

At most 20 workspaces are read item by item and 20 lakehouses table by table. Endpoints:
[client credentials](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow),
[workspaces](https://learn.microsoft.com/en-us/rest/api/fabric/core/workspaces/list-workspaces),
[items](https://learn.microsoft.com/en-us/rest/api/fabric/core/items/list-items),
[lakehouse tables (preview)](https://learn.microsoft.com/en-us/rest/api/fabric/lakehouse/tables/list-tables),
[identities](https://learn.microsoft.com/en-us/rest/api/fabric/articles/identity-support),
[the trial](https://learn.microsoft.com/en-us/fabric/fundamentals/fabric-trial).

## 12. Palantir Foundry (`foundry@1`)

Channel B (the public Foundry platform APIs, v2), on the learner's own stack: `free-account` is the free Developer Tier, `real`
an organisation's stack. Observed through our API with the learner's token (`{"kind":"token","secret":"…"}`) at the stack's host
(`host`: `<name>.<region>.palantirfoundry.com` or `….palantirfoundry.co.uk`, §13). Datasets are looked for in the folder or
project the learner names (`scope`: its RID, `ri.compass.main.folder.<uuid>`) and its sub-folders; without a scope the snapshot
marks `datasets` partial (`scope.missing`). Noema prepares nothing and removes nothing. What the snapshot holds:

- `ontologies[]`: `apiName`, `displayName`, `objectTypes[]` (`apiName`, `displayName`, `status`, `primaryKey`, `properties[]`:
  `apiName`, `dataType`);
- `datasets[]`: `name`, `path` (inside the scope: `clean/offices`), `branches[]` (`name`), `schema[]` (`name`, `type`,
  `nullable`) of the default branch, or null for a dataset never built.

No RID or user id is in the snapshot. Endpoints:
[ontologies](https://palantir.com/docs/foundry/api/v2/ontologies-v2-resources/ontologies/list-ontologies/),
[object types](https://www.palantir.com/docs/foundry/api/ontologies-v2-resources/object-types/list-object-types),
[folder children](https://palantir.com/docs/foundry/api/v2/filesystem-v2-resources/folders/list-children-of-folder/),
[branches](https://www.palantir.com/docs/foundry/api/v2/datasets-v2-resources/branches/list-branches/),
[dataset schema](https://palantir.com/docs/foundry/api/v2/datasets-v2-resources/datasets/get-dataset-schema/).

## 13. Hosts that differ per learner

Databricks and Foundry answer at the learner's own host, which comes in the check's input (`host`), so the server must not become
a way to reach anything else (server-side request forgery). Four guards:

1. `hostProblem` (`src/contracts/tool-task.ts`): a bare lower-case DNS name, no scheme, user, port, path or IP literal, under one
   of the tool's `apiHosts` (`*.cloud.databricks.com`, `*.azuredatabricks.net`, `*.gcp.databricks.com`, `*.palantirfoundry.com`,
   `*.palantirfoundry.co.uk`), where `*.` stands for one or more labels. The operation, the adapter and its REST client each
   check it;
2. the URL is always `https://<host><a path the adapter builds>`, each variable part encoded;
3. the server's fetch (`src/adapters/tool-http/pinned-fetch.ts`) resolves the name, refuses it when any of its addresses is
   private, loopback, link-local or of the cluster, and connects to the address it checked (no second lookup), port 443 only;
4. no redirect is followed: a 3xx answer is `tool.unreachable`.

Since review T16 guard 3 checks IANA's special-purpose ranges on the parsed address (`src/adapters/tool-http/addresses.ts`):
IPv4-mapped and IPv4-compatible IPv6 in any spelling, NAT64, 6to4, Teredo and the other `2001::/23` assignments, the
documentation ranges, CGNAT `100.64/10`, benchmarking `198.18/15`, multicast and the reserved ranges. When all the addresses are
public they are tried in turn: one that cannot be reached gives way to the next.

## 14. Assertions from the published pack

When the check names the public pack the task comes from (`publisher` and `subject`) and the deployment can read published packs
(`NOEMA_PACKS_URL`, the public bucket `noema-public`), the server grades with that pack's `checks`, `pass` and `queries`, not with
the list the device sends. The answer says where the checks came from (`assertionsFrom`: `published` or `device`), and the
provenance holds the pack's sha256. An unpublished or local pack, or a deployment without `NOEMA_PACKS_URL`, is graded with the
device's list, marked `device`; both go through the same validation. A published task for another tool is refused
(`input.constraint`).

**Revised after review T2, T3 and T6.** The sentences above now hold for a learner's own pack only. A check that names its
pack, or an institution's check (`tenantId`), must be graded with the published checks: if the pack, or its task, cannot be
read (no `NOEMA_PACKS_URL`, not published, the store failing), the check is refused (§7), so the device's list can never stand
in for a published task. The server reads the pack's `activities.items` (the built registry), stops a download past 8 MB, and
keeps a pack's tool tasks (never the pack) 5 minutes, then asks again with the ETag. The device must send the pack's
`publisher` and `subject` for a published pack, and `tenantId` for an institution's task.

## 15. Tests of the tools without an emulator

Databricks, Fabric and Foundry run the tool contract against answers **hand-built from the example responses of the vendors'
official docs** (`src/adapters/<tool>/fixtures/docs-examples.json`, each with a `$comment` that says so and the pages it was built
from), served by route (`src/adapters/tool-http/fixture.test-util.ts`): an `empty` account, then a `done` state after the
learner's work (the contract's `learner`). They are to be checked against a live free account before the tools leave opt-in.

## 16. The screens and the linked tools

The owner's picks among the mockups (`mockups/tool-tasks/index.html`), built in `src/runtimes/tool-task/`:

- **The task (pick 1 C).** `runtime.ts` draws a card in the lesson; "Start task" opens the task full screen (a modal dialog with
  the rail of steps: left from 700 px, across the top on phones, the check as its last stop). One step at a time, "Done, next"
  moves on, "Hint" shows the next hint (×0.85; the tooltip says how many are left). "Back to the lesson" or Esc closes it and
  the card shows the last result. The ⋮ menu: where the tool's tasks run, Linked tools, start over.
- **Linking (pick 2 C).** `link.ts`: the first time a task needs the learner's own account, a two-step helper inside the task
  (1 get the key, the vendor's steps and a link to its console; 2 paste and test). AWS: access key id and secret (a user with
  only `ReadOnlyAccess`). Databricks: workspace URL and a personal access token. Fabric: an Entra token, or an app (tenant,
  client id, secret). Foundry: stack URL, token and an optional folder RID (the scope). A test call must succeed before the key is
  kept. `settings.ts` is the page **Settings › Data and sync › Linked tools** (`#/me/tools`): the four tools, each with its
  masked key, host, scope, tenant, expiry, last use and the tasks that used it; test again, replace key, unlink (asked first).
  The AWS page also holds the LocalStack address and where each course's AWS tasks run.
- **The place (pick 3 B).** `course.ts`: the first AWS task of a course asks once, for the whole course: LocalStack
  (recommended; "n of m tasks fully", counted from the pack's tasks) or the learner's AWS account (the authors' cost notes,
  listed as written). The choice is kept per subject in the account setting `toolPlaces`. Tasks show it as a chip. On LocalStack
  a step with `needs` is **watched**: shown with its `expected` result, not graded, left out of the score
  (`session.ts` `watchedSteps`, `gradedChecks`).
- **The result (pick 4 A).** `result.ts`: each check with ✓ or ✗, "found … · want …", the API call in a tooltip, a score bar
  with the sum in a tooltip, and a dot per attempt.

**Keys on the device.** The port `DeviceSecrets` (`src/ports/device-secrets.ts`) keeps secrets only on this device. The browser
adapter encrypts them with AES-GCM under a non-extractable WebCrypto key kept in IndexedDB. They are never synced to the
account, never logged, and leave the device only in the header `Noema-Tool-Credential` of one check (§7). `ToolLinks`
(`src/composition/tool-links.ts`) stores with each key its host, scope and Fabric tenant, sends host and scope with the check,
and wipes the key on unlink. A link on one device is not on another.

**LocalStack's address.** Where LocalStack runs is still the owner's decision. For now the address is a setting (default
`http://localhost:4566`), and a LocalStack that does not answer is named with its address. A pod in the cluster workspace comes
with PR 4.

**Tests.** `src/runtimes/tool-task/session.test.ts` (watched steps, attempts),
`src/adapters/browser/device-secrets.test.ts` (the contract on both adapters, a non-extractable key),
`src/composition/tool-tasks-device.test.ts` (linking, the header, host and scope, unlink, the fake tool on the device) and the
browser test `tests/tool_tasks.js` (an AWS task against LocalStack answers replayed from `src/adapters/aws/fixtures/localstack.json`
and a routed API: the course choice, the rail, a hint, a watched step, a failed then a passed check, linking inline and in
Settings, unlink; screenshots at 320 px and on a desktop).

## 17. Since the first review of the screens

- Start LocalStack with this site allowed: `docker run --rm -p 4566:4566 -e LOCALSTACK_AUTH_TOKEN=<token> -e EXTRA_CORS_ALLOWED_ORIGINS=<the app's origin> localstack/localstack`. Current LocalStack images need a (free) auth token. Chrome may ask whether the site may reach the local network; the learner allows it. When LocalStack's health answers but its API does not, the task says it refuses this site and shows this command.
- tool-task@1 and its styles ship in build/tools.js, loaded by build/runtimes.js the first time a tool task or #/me/tools needs it. Its CSS (src/runtimes/tool-task/css/) is not in engine.css; the piece puts it into the page once.
- ToolPlaces (src/ports/tool-places.ts) keeps each course's place per tool in the account setting `toolPlaces`, written in one read-modify-write on Noema.kv. The linked tools are an application service (src/features/tool-tasks/application/links.ts) over DeviceSecrets and ToolPlaces.
- Every device record is named by the account (`<account>|tool:<tool>`). Log out removes that account's records from the device; switching accounts keeps them but lists only the open account's.
- A link's test is a probe (`probe: true`): one assertion, only its part read, no event and no audit, and never with a published pack.
- The last result is saved with the task's state, its time from the snapshot's `observedAt`, shown in the UI language. A part the tool could not read is named above the list and on each of its conditions.
- A refused key (wrong, revoked, expired: AWS credential codes or HTTP 401) is told apart from a missing permission and offers Replace key inline. For Fabric the Entra app (client credentials) is preferred; a pasted token lasts about an hour, and its expiry is shown.
- The page behind the task is inert. Focus goes to the verdict after Check. One aria-live region per task says verdicts and errors. Esc asks before a typed key is discarded. Key fields are text fields drawn as dots, never a form or a password field.
- The HTTP transport adds a call's own headers but never lets them replace the ones it sets (accept, accept-language, authorization, content-type, idempotency-key, if-none-match), in any spelling.

## 18. Since the second review (the server's side)

- **One pattern budget per check** (review U2). All the `matches` of one check share one budget: 1 000 000 steps of the pattern
  VM in all (`PATTERN_LIM.checkSteps`), and 25 ms of the server's clock (`PATTERN_LIM.checkMs`); a match that would start
  after either is spent fails, as a match out of budget always did. One match alone may take at most 1 000 000 steps. A task
  has at most 10 checks with `op: "matches"` (`TOOL_LIM.patterns`): the validator and `learn.check_tool_task` refuse more, the
  device's list and the published one alike. The review's probe (40 patterns of 118 characters over 200 values of 1024
  characters) took 2242 ms; one check of 10 such patterns now takes a few tens of milliseconds at most.
- **A check refused for its published pack says why** (review U5). The sentence in §14 that a deployment without
  `NOEMA_PACKS_URL` grades with the device's list no longer holds: a check that names its pack, or an institution's check, is
  then refused. Every such refusal is `input.constraint` with rule `tool.published` and `params.reason`: `unnamed` (an
  institution's task without its pack), `no-source` (the server cannot read published packs: no `NOEMA_PACKS_URL`),
  `unreadable` (the pack is over 8 MB, not JSON or refused by the store), `no-task` (no such pack, or no such task in it: the
  course was renamed or unpublished) or `other-tool`. None is retryable, so the device tells the learner to update the course
  or ask its author instead of "Try again". Only a store that is down for now answers `dependency.unavailable`, retryable. The
  API logs a warning at start (`noema.api.tool_tasks`, `packs_url_unset`) when it checks tool tasks without `NOEMA_PACKS_URL`.
- **The device's copy of a course and the published pack** (review U6). The device may send `packVersion`, the `version` of
  its copy of the pack. A published grade answers `pack`: `{sha256, version?, differs}`. `differs` is true when the device's
  `packVersion` is not the published pack's, or its list of checks (labels left out, since a translated copy words them
  otherwise) is not the published one. Then the steps, labels and "want" the device shows come from an older copy, and the
  device asks the learner to update the course.
- **The receipt keeps no values** (review T28). A replay of the same `Idempotency-Key` answers ok and found per assertion and
  never `got`: the operation bus keeps the handler's reduced `replayData` in the receipt, marked `receipt.reduced: true`. The
  first answer, and a duplicate that waited for it, still show `got`. The sentence on the receipt in §7 no longer holds.
- **The header's size** (review U18). A credential's fields are printable ASCII without a space, `"` or `\`; the header's cap
  is derived from them: every field at its largest (secret 6 144, session 4 096, id 256, tenant 253) plus the JSON around them,
  in base64url, is 14 503 characters, so a credential whose fields pass is never refused as a whole. The API server takes
  32 KB of request headers in all (`src/composition/api-node.ts`, Node's default is 16 KB), room for the header, a Supabase
  JWT in `Authorization` and the browser's own headers.
- **The SQL guard** (review U8). `list_secrets()` and any function whose name holds `secret` are refused, and so is a quoted
  text called like a function or next to `.` (`"secret"(…)`, `json."s3://…"`): where a workspace reads `"…"` as a name it would
  be a call or a path, and with string literals it is never valid.
- **How the parts are read** (review U11). AWS reads S3, IAM, Lambda and DynamoDB at once (four at a time) in a real account and
  on LocalStack; only the tests that replay recorded LocalStack answers read one at a time, to keep the calls' order. Each part
  gets its own deadline (`ToolSession.until` of the reader): the Databricks queries budget against their part's, and when the
  time runs out the queries that finished stay; the rest are listed with the state `NOT_RUN`.
- **Where the linked tools are.** The page is **Settings › Accounts** (`#/me/tools`, docs/UI_MAP.md), the owner's pick of an
  own item; the sentences above that say "Settings › Data and sync › Linked tools" name where it was before. Its code is in
  build/tools.js, loaded by build/runtimes.js.

**What a failed condition wants (owner's pick, 2026-12-24):** a failed condition shows what was found, and what the task wants only once the learner has taken a hint of a step that closes it, so a hint's ×0.85 keeps its meaning.

## 19. Terminal workspaces (`terminal@1`)

A task with `"tool": "terminal@1"` is done in a terminal in the browser, on a small Linux machine of the learner's own on our
server runner (docs/adr/072 "Phase 4b"). Its only environment is `workspace` (observed through our API, no credential, no
cost); it needs the network and a signed-in learner.

- **`workspace`** (required for this tool, refused for any other): `image` (`workspace`, the default, with git; or `bash`),
  `files` (the starting files: an object of relative paths to their text, at most 64 files and 256 KB, nothing under
  `.noema`) and `cwd` (the folder the terminal starts in, relative to the home).
- **A step's `command`** (this tool only): one line of at most 200 characters, shown in the step with Paste, which types it
  into the terminal without Enter.
- **The paths** a check reads: `files.path`, `files.type`, `files.size`; `history.command`, `history.exit`, `history.cwd`
  (relative to the home: `.` for the home itself); `git.repos.path`, `.branch`, `.branches`, `.commitCount`, `.commits.id`,
  `.commits.message` (newest first), `.tree`, `.staged`, `.modified`, `.untracked`, `.clean`.
- **The check** runs the runner's probe in the learner's workspace (scope: its id); a workspace that has closed cannot be
  checked, and the learner starts a new one.
- **The sample task** `tools/activities_examples/git-first-commit/`: git init, a first commit of README.md and git status, with
  six checks (a repository in `project`, at least one commit, README.md in the tree, a message, a clean tree, git status run).
- **Tests:** `src/adapters/sandboxes/workspaces.test.ts` (the contract on memory and the Kubernetes fake, and on Docker with
  `NOEMA_TEST_WORKSPACE_IMAGE`), `src/composition/workspace-manager.test.ts`, `src/composition/workspace-terminal.test.ts`,
  `tests/runner_workspace.js` (Docker and gVisor for real) and `tests/terminal_tasks.js` (the screen at 320 px and on
  desktop, with a fake WebSocket).
- **The closing time on the browser's clock** (review R25): the terminal's `state` message also carries `idleInMs` and
  `closesInMs`, the runner's time from now, and the screen counts "Closes in n min" from them, so a laptop whose clock is
  off still shows the right minutes; "No typing for n min" counts from `WORKSPACE_LIM.idleMs`.

## 20. Streamed programs (`desktop@1`)

A task with `"tool": "desktop@1"` is done in a program with windows (Blender, an office suite, a desktop) running on our
server runner and streamed to the browser (docs/adr/072 "The screens"). Like `terminal@1`, its only environment is
`workspace` (observed through our API, no credential, no cost); it needs the network and a signed-in learner.

- **`workspace`**: `image` (`desktop`, the default: the runner's images of kind desktop, `DESKTOP_IMAGE_IDS` in `src/contracts/streams.ts`), `files`
  and `cwd` as for `terminal@1`. A step's `command` is refused: there is no terminal to paste it into.
- **The paths** a check reads: `files.path`, `files.type`, `files.size`.
- **Two streams.** Selkies (WebRTC: the picture as video, input over the data channel) is fast and smooth, but some networks
  block it; KasmVNC (RFB over an ordinary WebSocket, drawn by noVNC, `@novnc/novnc` 1.7.0, MPL-2.0, pinned, in its own lazy
  piece `build/vnc.js`, loaded only when it is needed) works on strict networks and is a little slower.
- **Auto** (the default) tries Selkies first and takes it if it is connected and shows a first picture within 8 s; otherwise
  it takes KasmVNC and says so with the toast "Switched to a compatible stream". After a fallback the screen stays with
  KasmVNC for that task. Settings › Advanced › Streamed programs (the setting `streamMode`) forces one kind; **Test my
  connection** there tries each kind and says which works and what Auto will use (`src/runtimes/tool-task/stream-policy.ts`).
- **The operations** the browser calls (`src/composition/stream-gateway.ts`): `code.open_workspace {kind: 'desktop',
  activityId, image, files, cwd?, workspaceId?}` → `{workspaceId, streams}`; `code.stream_ticket {workspaceId, purpose}` →
  `{path, ticket}` (a one-time ticket, in the stream's address on the API); `code.stream_ice` → `{iceServers,
  iceTransportPolicy}` (relay: only through our TURN server); `code.close_workspace`; `code.stream_test {purpose}` → `{path,
  ticket}` for Test my connection (a small test desktop of the learner's own).
- **The screen** (`src/runtimes/tool-task/desktop.ts`, owner's pick 4 B): the picture fills the screen under the folded step;
  a floating pill shows the state, the delay in ms with signal bars, and on hover the kind, Full screen and ⋮ (Reconnect,
  Restart workspace…, Stream settings). A lost stream reconnects by itself after 3 s. On a phone the stream is view only.
  Since review R21 a phone is a touch screen (no hover, a coarse pointer) narrower than 700 px: a wider touch screen (a
  tablet) starts view only too, and ⋮ › **Use anyway** lets its keyboard and taps through (and **Back to view only**); a
  computer's window is interactive at any width.
- **Fresh TURN credentials** (review R4): `code.stream_ice` also answers `expiresAt`. Before it, the screen asks again for its
  desktop and restarts ICE in place over the stream's signalling (`StreamSession.updateIce`: `setConfiguration`, then the
  browser's offer with `iceRestart`); a desktop that does not answer within 5 s keeps the connection as it was, and the screen
  opens a fresh Selkies stream out of sight and swaps it in at its first picture. The picture does not stop for it.
- **The device's adapters** (review R22) are in `src/adapters/device/`: `stream-gateway.ts` (the operations above),
  `terminal-gateway.ts` and `code-server.ts`. Their contracts: `src/ports/contract/stream.contract.ts` (memory and device),
  `workspace-runner.contract.ts` and `turn.contract.ts`.
- **The check** runs the runner's probe in the learner's workspace (scope: its id), as for `terminal@1`.
- **Tests:** `src/composition/stream-policy.test.ts` (the auto policy's timing on a manual clock, a forced kind, Test my
  connection, the setting) and `tests/stream_frame.js` (the screen and Settings › Advanced in a browser: a refused Selkies
  and the fallback to a tiny RFB server, Selkies over WebRTC with a peer page, 320 px view only). Since the first review of
  phase 4 also `src/adapters/stream/selkies.test.ts` (the ICE restart) and `tests/stream_frame.js` D2 (a tablet, a narrow
  window with a mouse) and G (the credentials renewed in place, or by a fresh stream).
- **When the server opens no desktops** (docs/adr/072, the second review, S11): a refused desktop says why in the
  learner's words. The rule `workspace.desktops` reads "Streamed programs are switched off on this server."
  (`engine.act.tool.desk.off`) or, for a task of a course that is not published, "This program runs on our server only for
  published courses. Open the task in the published course to use it." (`engine.act.tool.desk.publishedOnly`). noema-web
  writes the API's `NOEMA_RUNNER_DESKTOPS` into `/config.js` as `tools.desktops`; where it is `off` the app does not show
  Settings › Advanced, and a Test my connection the server refuses shows the first words.
- **Credentials that outlive the desktop** (the second review, S7) are renewed 2 minutes before they expire, not a fifth
  of their life before, so a desktop's own credentials are not renewed while it is open; a renewal that gets the same
  `expiresAt` back restarts nothing.

## 21. Blender (`blender@1`)

A task with `"tool": "blender@1"` is done in Blender 5.2 LTS, streamed from our server runner like a `desktop@1` task (§20,
docs/adr/074). Its only environment is `workspace` (observed through our API, no credential, no cost); it needs the network
and a signed-in learner, and the server opens it only for a task of a published course.

- **`workspace`**: `image` `blender` (the only one this tool takes, `ToolDescriptor.images`); `files` (text) and `cwd` as
  for `desktop@1`; `blobs`, the binary starting files: put each at `activities/<id>/files/<path>` and `tools/noema_lib.py`
  writes `{"<path>": {sha256, bytes}}` (leave `blobs` out of task.json), at most 8 files of at most 32 MB, 64 MB in all, with
  Blender's extensions (`.blend`, pictures, `.obj`, `.fbx`, `.glb`, `.gltf`, `.stl`, `.ply`, `.mtl`); `open`, the starting
  .blend that Blender opens; `probe.targets` (required), the .blend files the check opens, the first one the main one, each
  a starting file or a file the learner makes under `exports/` or `renders/`. A step's `command` is refused.
- **What a check reads** (cloud/runner/images/blender/PROBE.md, `src/contracts/probe-blender.ts`): `files.*` with
  `files.sha256`, and `blender.main`, `blender.files[…]` (each target: `path`, `savedAt`, `size`, `version`, `ok`, `error`,
  `scenes` with `render`, `objects` with `modifiers`, `mesh`, `light`, `camera`, `materials` with `principled`, `nodes`,
  `images`, and `collections`) and `blender.renders[…]` (the pictures under `renders/`: `path`, `width`, `height`,
  `format`, `size`, `savedAt`). `blender.files[0]` is the main file whatever its name. Only the saved file is read: the
  learner saves before Check my work.
- **The saved line** (phase 5, review 1): the check's result shows one added line, "Checked <file> as saved at <time>",
  from the probe's `savedAt` of the main target, shaded when the save is older than the last check by a while or the
  file could not be read; when the main target is missing it says "We found no saved <file>. Save it in the program, then
  check again." A check that reads only `files.*` runs no Blender probe and shows no saved line.
- **The saved line after review 2** (phase 5): the file it names is the learner's work among the probe targets: the first
  target that is not a starting file (`workspace.blobs` or `workspace.files`, such as a Wireshark export), else the first
  target, taken from the published task by the server. A save of another day says "as saved on <date> at <time>"; an old
  save also says so in words ("This save is over 10 minutes old: …") and shows a warning icon, not the shading alone. Each
  other target that could not be read gets a line of its own: not saved yet, too large, unreadable, or not read in this
  check (a capture past the probe's time or byte budget: checking again reads it). A probe that ran out of its time says
  "Reading your saved work took too long"; any other timeout says the server took too long.
- **The validator** warns of a check that asks for a render over 640 × 360 or over 32 samples: Blender renders on the CPU
  here (llvmpipe, 3 CPUs). It reads render settings from the checks only, never from the .blend.
- **Starting files reach the learner from the published course only:** publishing copies each blob beside the published pack
  (`tool-files/<sha256>`), and the server uploads it into the new desktop before Blender starts. The validator warns of
  blobs in every pack, and the connector's `noema_finish_upload` asks for each beside the pack in the account first.
- **The sample task** `tools/activities_examples/blender-first-mug/`: the starter `starter-mug.blend` (a cylinder named Mug),
  and eight checks: a Solidify modifier with a thin wall, a Subdivision Surface of level 2 or more, the material Glaze on the
  mug with a strong red Base Color, and a 640-pixel PNG at `renders/mug.png`.
- **Tests:** `src/contracts/probes.test.ts` (the parser on the recorded probe outputs), `src/adapters/blender/tool.test.ts`
  (the Tool contract over the memory runner, the published targets only),
  `src/features/content/domain/activities/tool-task.test.ts` (the validator's rules) and
  `src/features/content/domain/activities/tool-task-examples.test.ts` (the sample task passes the validator, passes on
  `tests/fixtures/blender/probe-done.json` and fails on `probe-starter.json`), and `tools/runner_images_test.sh blender`.

## 22. Wireshark (`wireshark@1`)

A task with `"tool": "wireshark@1"` is done in Wireshark 4.4, streamed from our server runner like a `desktop@1` task (§20,
docs/adr/074), with no live capture: the lesson's traffic is the task's own captures. Its only environment is `workspace`.

- **`workspace`**: `image` `wireshark` (the only one this tool takes); `files`, `cwd` and `blobs` as for `blender@1`, with
  the capture extensions (`.pcapng`, `.pcap`, `.cap`, `.ntar`, `.gz`); `open`, the starting capture Wireshark opens;
  `probe.targets` (optional, may be empty: without targets the probe reads every capture under the home), each a starting
  capture or one the learner makes under `exports/`; `probe.queries`, at most 5 dissections `{id, capture, filter, fields}`
  (a display filter of at most 200 printable characters without macros, 1–8 tshark fields, at most 50 rows kept), each on a
  starting capture or an export. The top-level `queries` field is Databricks' and is refused here.
- **"Lesson traffic"**: a capture placed in `~/captures/live/` is offered as a capture interface that replays it with its
  original gaps (cloud/runner/images/wireshark/PROBE.md); capture filters are not supported on it.
- **What a check reads** (`src/contracts/probe-wireshark.ts`): `files.*` with `files.sha256` (an exported object such as a
  picture), `wireshark.profiles[…]` (`columns` with `field` and `hidden`, `filterButtons`, `displayFilters`, `colorRules`,
  `prefs`), `wireshark.dissected[id=…]` (`count`, `columns[field=…].values`), and `captures[…]` (`path`, `format`, `frames`,
  `linkType`, `comments`, `digest`). `wireshark.lastProfile` and `recentFilters` are written only when Wireshark exits: a
  task must not depend on them. The display filter applied in the live window is not observable: check what the learner
  produced with it.
- **The digest** of a capture is the sha256 over the sorted sha256 of its frames: the file format, timestamps and frame order
  do not change it. `tools/tool_capture_digest.py <capture> "<display filter>"` computes what an export of the displayed
  packets holds, for a check's `value`.
- **Two passes** (phase 5, review 1): the probe's dissections and `tools/tool_capture_digest.py` run tshark with `-n -2`, so a
  filter or field that needs a later frame (`http.response_in`, `tcp.analysis.*`) gives what Wireshark's window shows.
- **Name `probe.targets`** (phase 5, review 1): without targets the probe reads every capture under the home within a time
  and byte budget (12 s, 128 MB; a capture past it is an entry with `error` `noTime` or `noBudget`), so the validator warns
  of a task without targets. The check's result shows the saved line of §21 for the main target.
- **The sample task** `tools/activities_examples/wireshark-find-the-login/`: the starting capture `captures/login.pcapng`,
  and four checks: a column of `http.host`, a filter button for the POST requests, `exports/logins.pcapng` holding exactly
  the form post (by its digest) and `exports/logo.png` exported from the HTTP objects (by its sha256).
- **Tests:** `src/contracts/probes.test.ts`, `src/adapters/blender/tool.test.ts` (the Wireshark Tool contract too),
  `python3 tests/tool_capture_digest.py` (the reader, the probe and the extcap),
  `src/features/content/domain/activities/tool-task-examples.test.ts` (the sample task passes on
  `tests/fixtures/wireshark/probe-output.json` with the learner's two exports, and fails without them) and
  `tools/runner_images_test.sh wireshark`.

## 23. The Noema Companion (programs on the learner's computer)

Some programs run only on the learner's own computer (Autodesk Fusion, under the learner's own licence) or are better there
(the Blender the learner has). The **Noema Companion** (docs/adr/083, `companion/`) is a small app on that computer: the page
talks to it over loopback (`http://127.0.0.1:47613`, then 47614–47616), and it runs a program's fixed probe and answers the
probe's line, unparsed. It never calls our API, never uploads a snapshot and reads only folders the learner granted.

- **Environment `companion`** (`ToolEnvironment`, `ToolWhere`): a tool that can run on the learner's computer says so in
  `ToolDescriptor.local {programs, os}` (`fusion@1`, `blender@1`). A course's place may be `computer` (`ToolPlace`) beside
  emulator and account; the screens that pick it wait for the owner's mockup picks.
- **The port** `Companion` (`src/ports/companion.ts`): `status`, `pair`, `confirm`, `unpair`, `programs`, `installBridge`,
  `grants`, `requestGrant`, `observe`, `fetchFile`, `open`, `events`; adapters `companion-http` (loopback `fetch` with
  `targetAddressSpace: 'loopback'`) and `memory`; the contract suite `src/ports/contract/companion.contract.ts`. The shapes
  and limits are `src/contracts/companion.ts` (`companionSchema()` for the Companion's own tests).
- **Pairing:** a 6-digit code the Companion shows, typed in the page (5 tries, 2 minutes); the token is kept in
  `DeviceSecrets` as `<account>|companion:<origin>`, the Companion keeps its SHA-256. One origin and one account per pairing.
- **Where it is checked:** the device gateway offers `companion` when the Companion is paired and has the program. For a
  published task while online the device asks `learn.tool_nonce` (a query: 32 hex, 5 minutes, single-use), the Companion's
  probe with that nonce, and `learn.check_tool_task` with `environment: "companion"`, `probeLine` and `nonce`; the server
  parses the line with the same parser, grades with the published checks and answers `observedOn: "learner-device"`.
  Offline, or for the learner's own pack, the device grades with its copy. A wrong or used nonce is refused
  (`input.constraint`, rule `tool.nonce`), and so is a cut line or one over its cap (`workspace.probe`).
- **Errors** of the Companion are the internal `companion.*` codes (`absent`, `blocked`, `unpaired`, `outdated`, `denied`,
  `program_missing`, `bridge_missing`, `pair_code`, `pair_expired`); their words come with the screens.
- **Tests:** `src/contracts/companion.test.ts`, `src/adapters/memory/companion.test.ts` and
  `src/adapters/companion-http/companion.test.ts` (the contract), `src/composition/tool-tasks-device-companion.test.ts` (the
  gateway: nonce, observe, the server's grade, the offline grade) and `src/composition/tool-check-companion.test.ts` (the
  server: the nonce, the published checks, `observedOn`).

- **Since review 1 of phase 6 (2026-12-26)** (docs/adr/083 "Review 1 of phase 6"): the screens are built, and the
  learner reads "Noema Helper"; the `companion.*` codes are user-facing, with their words in `i18n/errors` in 15 languages. A
  Helper that answers but does not serve this site is the state `refused`, not `blocked`. `learn.tool_nonce` is sent as a
  query with no headers of its own, as POST and never cached; its nonce is bound to the person and
  `<publisher>|<subject>|<activity>`, keyed with `NOEMA_TOOL_NONCE_SECRET` (else `NOEMA_RUNNER_SECRET`) so every replica
  takes what another issued; single use holds per process (the accepted limit). A published task is graded only in an
  environment its published task lists (none listed: the tool's default), else `input.constraint`, rule `tool.where`,
  reason `not-offered`; a probe line's cap counts bytes. While the Helper's window asks (an add-in, a folder) the page reads
  `/v1/events`. Tests: `src/composition/tool-api.test.ts` (the nonce through the real HTTP transport) and the task that does
  not offer the computer in `src/composition/tool-check-companion.test.ts`.

## 24. Fusion (`fusion@1`)

A task with `"tool": "fusion@1"` is done in Autodesk Fusion on the learner's own computer (Windows or macOS), read by our
add-in `NoemaBridge` through the Noema Companion (§23, docs/adr/084). Its only environment is `companion`.

- **`costNote` is required:** the licence the learner needs (their own Fusion, signed in: Personal Use or Education).
- **What a check reads** (`src/contracts/probe-fusion.ts`, `FUSION_PATHS`): the design open in Fusion — `fusion.app`,
  `fusion.document` (`name`, `designType`, `intent`, `units`, `modified`, `version`, `savedAt`), `fusion.parameters[…]`
  (`name`, `expression`, `value`, `unit`, `user`, `comment`, `favorite`), `fusion.components[…]` with `bodies[…]`
  (`volume`, `area`, `mass`, `faces`, `edges`, `bbox`), `fusion.sketches[…]` (`fullyConstrained`, `dimensionValues`, …),
  `fusion.timeline[…]` in order (`type`, `health`, `suppressed`, `rolledBack`) and `fusion.timelineMarker`,
  `fusion.features[…]` (an allow-list per type: `distance`, `distanceExpression`, `size`, `diameter`, `depth`, `thickness`,
  `count`, …), `fusion.joints[…]` and `fusion.mass`. Lengths in mm, areas in mm², volumes in mm³, masses in g, angles in
  degrees, rounded to 4 decimals: check a measured value with `range`, not `equals` (the validator warns).
- **The result line** names the design open in Fusion and the time of the check (`SavedFile.live`), and says when it has
  unsaved changes (`modified`). A busy Fusion (a command in progress), a timeout or no open design is not graded.
- **`local`:** only `folder` and `minVersion` (a build month such as `"2026.11"`). Starting designs (`blobs`, `open`) and
  `highlight` wait for phase 6b; a step's `command` is refused.
- **The sample task** `tools/activities_examples/fusion-first-bracket/`: user parameters `width` 40 mm and `thickness` 5 mm,
  a fully constrained sketch Base, Extrude1 as deep as `thickness`, a volume of about 11 800 mm³, a 2 mm Fillet1, a 6 mm
  Hole1 and no feature with an error. It passes on `tests/fixtures/fusion/first-bracket.json`
  (`src/features/content/domain/activities/tool-task-examples.test.ts`).

- **Since review 1 of phase 6:** on a system Fusion does not run on (Linux, `ToolDescriptor.local.os`) the task says so
  first, with Skip this task, before any download or pairing; a failed add-in install (the learner allowed it, Fusion held
  its folder) says to close Fusion and try again.

## 25. Blender on your computer (`blender@1`, environment `companion`)

The same `blender@1` task may list `companion` beside `workspace`: one parser and one set of paths (§21), and the learner
chooses where to work. The Companion runs the server image's own probe file with the learner's Blender (4.2 or later) on the
targets the task names, inside the task's folder `<grant>/<subject>/<activity>`.

- **`local`** (required with `companion`): `probe.targets` (required: starting files, or files the learner makes under
  `exports/` or `renders/`), `open` (a starting .blend), `blobs` (built by `tools/noema_lib.py` from
  `activities/<id>/files/`, the same files as `workspace.blobs`, published the same way and downloaded by the Companion by
  sha256), `folder` and `minVersion` (a release such as `"4.2"`, at least 4.2). A task with `companion` alone needs no
  `workspace`.
- **Versions:** a check of what reads differently before Blender 5.0 (a material's `useNodes`, the render engine) warns
  unless `local.minVersion` is 5.0 or later.
- **The sample task** `blender-first-mug` lists `workspace` and `companion`.

- **Since review 1 of phase 6:** the starting files are put into the task folder before the learner starts: for a published
  task the page asks the Helper to download each `local.blobs` file (`/v1/files`, never replacing a file there), then offers
  **Open in Blender** for `local.open`; for a course that is not published it says which files to put in which folder. The
  sample task saves its render as `renders/mug.png` next to `starter-mug.blend`. The folder's purpose is `blender-tasks`.
