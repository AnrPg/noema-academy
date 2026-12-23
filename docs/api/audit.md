# audit

Generated from the operation registry. Do not edit.

## `audit.get_dpa`

Whether the tenant signed the data processing agreement: the newest version signed, by whom and when. Any member of the tenant.

| | |
|---|---|
| Kind | query |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `GET /v1/audit/get-dpa` |
| MCP | `noema_audit_get_dpa` |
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
    "signed": {
      "type": "boolean"
    },
    "textVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "signedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "signerName": {
      "type": "string"
    },
    "signerRole": {
      "type": "string"
    },
    "signedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "signed"
  ],
  "additionalProperties": false
}
```

Example (admin): Is the DPA signed?

```json
{"tenantId":"tn_abc123"}
```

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

## `audit.sign_dpa`

Sign one version of the data processing agreement for the tenant (GDPR art. 28), with the signer’s name and role. Only the tenant’s owner; a version is signed once.

| | |
|---|---|
| Kind | command |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `POST /v1/audit/sign-dpa` |
| MCP | — |
| Scopes | `audit:write` |
| Emits | `DpaSigned` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found` |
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
    "textVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "signerName": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "signerRole": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "textVersion",
    "signerName",
    "signerRole"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "signed": {
      "type": "boolean"
    },
    "textVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "signedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "signerName": {
      "type": "string"
    },
    "signerRole": {
      "type": "string"
    },
    "signedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "signed"
  ],
  "additionalProperties": false
}
```

Example (admin): Sign the DPA

```json
{"tenantId":"tn_abc123","textVersion":"dpa@2026-12-23","signerName":"Maria P.","signerRole":"Director"}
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
