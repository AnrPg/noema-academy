# audit

Generated from the operation registry. Do not edit.

## `audit.search`

Entries of a tenant’s audit log, oldest first: who did what, to which id, with what outcome and why (ids and reason codes, never names). Only its owner or an admin.

| | |
|---|---|
| Kind | query |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `GET /v1/audit/search` |
| MCP | `noema_audit_search` |
| Scopes | `audit:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "actorId": {
      "type": "string",
      "minLength": 1
    },
    "action": {
      "type": "string",
      "minLength": 1
    },
    "outcome": {
      "enum": [
        "ok",
        "failed",
        "denied",
        "queued"
      ]
    },
    "afterSeq": {
      "type": "integer",
      "minimum": 0
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    }
  },
  "required": [
    "tenantId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "entries": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "at": {
            "type": "string"
          },
          "actorId": {
            "type": "string"
          },
          "actorKind": {
            "enum": [
              "person",
              "service"
            ]
          },
          "action": {
            "type": "string"
          },
          "target": {
            "type": "string"
          },
          "outcome": {
            "enum": [
              "ok",
              "failed",
              "denied",
              "queued"
            ]
          },
          "reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "correlationId": {
            "type": "string"
          },
          "prevHash": {
            "type": "string",
            "pattern": "^[0-9a-f]{64}$"
          },
          "hash": {
            "type": "string",
            "pattern": "^[0-9a-f]{64}$"
          }
        },
        "required": [
          "seq",
          "at",
          "actorId",
          "actorKind",
          "action",
          "outcome",
          "reasons",
          "prevHash",
          "hash"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "entries"
  ],
  "additionalProperties": false
}
```

Example (admin): What was refused today?

```json
{"tenantId":"tn_abc123","outcome":"denied"}
```

## `audit.verify_chain`

Check a tenant’s audit log end to end: every entry follows the one before, none is missing, and each hash matches its fields. Names the first entry where the chain breaks. Only its owner or an admin.

| | |
|---|---|
| Kind | query |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `GET /v1/audit/verify-chain` |
| MCP | `noema_audit_verify_chain` |
| Scopes | `audit:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "checked": {
      "type": "integer",
      "minimum": 0
    },
    "head": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "broken": {
      "type": "object",
      "properties": {
        "seq": {
          "type": "integer",
          "minimum": 1
        },
        "problem": {
          "enum": [
            "hash",
            "link",
            "gap",
            "tenant"
          ]
        }
      },
      "required": [
        "seq",
        "problem"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "ok",
    "checked",
    "head"
  ],
  "additionalProperties": false
}
```

Example (admin): Has anyone changed our log?

```json
{"tenantId":"tn_abc123"}
```
