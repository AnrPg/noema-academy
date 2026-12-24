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

## 14. Assertions from the published pack

When the check names the public pack the task comes from (`publisher` and `subject`) and the deployment can read published packs
(`NOEMA_PACKS_URL`, the public bucket `noema-public`), the server grades with that pack's `checks`, `pass` and `queries`, not with
the list the device sends. The answer says where the checks came from (`assertionsFrom`: `published` or `device`), and the
provenance holds the pack's sha256. An unpublished or local pack, or a deployment without `NOEMA_PACKS_URL`, is graded with the
device's list, marked `device`; both go through the same validation. A published task for another tool is refused
(`input.constraint`).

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
