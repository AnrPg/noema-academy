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
