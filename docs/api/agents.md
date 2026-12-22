# Agents

Generated from the operation registry. Do not edit.

## `agents.get_decision_record`

One agent decision's record: inputs, versions, candidates, checks, reasons, outcome and overrides (AI Act art. 12).

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-decision-record` |
| MCP | `noema_agents_get_decision_record` |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `records.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 1
    }
  },
  "required": [
    "id"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "record": {
      "type": "object",
      "description": "a DecisionRecord (src/features/compliance/domain/decision-record.ts)"
    }
  },
  "required": [
    "record"
  ],
  "additionalProperties": false
}
```

Example (learner): Why was this exercise chosen

```json
{"id":"dr_0001"}
```
