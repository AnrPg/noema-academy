# ADR 011 · One operation registry drives UI, HTTP, MCP, SDK and docs

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §8.1, src/contracts/operations/

## Context

The same capability is reached by the app's screens, the connector (MCP), later the HTTP API, scheduled jobs and the
learning agents. Without one description, each channel restates the input, the checks and the errors, and they drift.

## Decision

- Every capability is declared once as an **OperationDescriptor** in `src/contracts/operations/`: name, version, owning
  context, kind (`query`, `command`, `job`), audiences, authorisation (scopes, relation, purpose, consent), input and output
  JSON Schema 2020-12, error codes, capabilities (idempotent, side effects, dry run, async, timeout, cost class,
  consistency), risk and human oversight, the events it emits, next actions, examples, deprecation, transports.
- **CQS.** A query emits no event and changes nothing; a command and a job emit at least one event (ADR 013). The
  registry refuses a descriptor that breaks this.
- `ops.describe` and `ops.search` expose the registry itself, so an agent can find an operation without loading the whole
  list.
- **Generators** (`tools/gen/`) turn the registry into OpenAPI 3.2, MCP tool definitions (inputSchema, outputSchema,
  annotations), a TypeScript SDK and Markdown docs (`docs/api/`). Their output is deterministic: the same registry gives
  the same bytes.

## Consequences

- A new operation is a descriptor plus a handler; its HTTP route, its MCP tool and its SDK method come for free.
- The connector's existing hand-written tools stay as they are; new learning tools are generated from the registry.
