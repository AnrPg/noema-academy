# audit

Generated from the operation registry. Do not edit.

## `audit.decide_oversight`

Approve or reject one waiting call of an agent (human oversight, AI Act art. 14): approved, the next identical call runs once; rejected, it never runs. Only a person who is the tenant’s owner or an admin; the decision is audited. The person an agent acted for may also decide that agent’s message, announcement or scheduled announcement (requesterDecides), having read it.

| | |
|---|---|
| Kind | command |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `POST /v1/audit/decide-oversight` |
| MCP | — |
| Scopes | `audit:write` |
| Emits | `OversightDecided` |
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
    "itemId": {
      "type": "string",
      "pattern": "^ov_[A-Za-z0-9_-]{1,80}$"
    },
    "decision": {
      "enum": [
        "approved",
        "rejected"
      ]
    }
  },
  "required": [
    "tenantId",
    "itemId",
    "decision"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "itemId": {
      "type": "string",
      "pattern": "^ov_[A-Za-z0-9_-]{1,80}$"
    },
    "decision": {
      "enum": [
        "approved",
        "rejected"
      ]
    }
  },
  "required": [
    "itemId",
    "decision"
  ],
  "additionalProperties": false
}
```

Example (admin): Let it run

```json
{"tenantId":"tn_abc123","itemId":"ov_abc123","decision":"approved"}
```

## `audit.get_dpa`

Whether the tenant signed the data processing agreement in force (`signed`, `currentVersion`), and the newest version it signed, by whom and when. Any member of the tenant; the signer’s name and id only for its managers.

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
    "currentVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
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
    },
    "textSha256": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    }
  },
  "required": [
    "signed",
    "currentVersion"
  ],
  "additionalProperties": false
}
```

Example (admin): Is the DPA signed?

```json
{"tenantId":"tn_abc123"}
```

## `audit.get_erasure`

An erasure and its receipt: each context’s step (rows deleted, anonymised, and what was kept and why) and the contexts still to run. The person who asked, or a manager.

| | |
|---|---|
| Kind | query |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `GET /v1/audit/get-erasure` |
| MCP | `noema_audit_get_erasure` |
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
    "requestId": {
      "type": "string",
      "pattern": "^er_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "requestId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "requestId": {
      "type": "string",
      "pattern": "^er_[A-Za-z0-9_-]{6,64}$"
    },
    "subjectId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "requestedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "status": {
      "enum": [
        "requested",
        "running",
        "done",
        "failed"
      ]
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "finishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "context": {
            "enum": [
              "consent",
              "oversight",
              "platform",
              "audit",
              "enrolment",
              "identity"
            ]
          },
          "erased": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "integer",
              "minimum": 0
            }
          },
          "anonymised": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "integer",
              "minimum": 0
            }
          },
          "retained": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "at": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "context",
          "erased",
          "anonymised",
          "retained",
          "at"
        ],
        "additionalProperties": false
      }
    },
    "pending": {
      "type": "array",
      "items": {
        "enum": [
          "consent",
          "oversight",
          "platform",
          "audit",
          "enrolment",
          "identity"
        ]
      }
    }
  },
  "required": [
    "requestId",
    "subjectId",
    "requestedBy",
    "status",
    "createdAt",
    "steps",
    "pending"
  ],
  "additionalProperties": false
}
```

Example (learner): Is it done?

```json
{"tenantId":"tn_abc123","requestId":"er_abc123"}
```

## `audit.get_retention`

How long the tenant keeps each category of server data: the period in force, the default, the range it may be set in and why. Any member of the tenant.

| | |
|---|---|
| Kind | query |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `GET /v1/audit/get-retention` |
| MCP | `noema_audit_get_retention` |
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
    "categories": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "enum": [
              "audit_log",
              "oversight_items",
              "withdrawn_consents",
              "guardian_requests",
              "erasure_receipts",
              "shared_learning",
              "notifications",
              "webhook_deliveries",
              "submissions",
              "grades",
              "class_posts",
              "tutor_ledger",
              "oral_checks",
              "wellbeing_alerts",
              "lrs_statements",
              "applications",
              "roster_runs",
              "messages",
              "attendance",
              "live_answers",
              "office_bookings",
              "wallet_offers",
              "lti_scores"
            ]
          },
          "days": {
            "type": "integer",
            "minimum": 1
          },
          "defaultDays": {
            "type": "integer",
            "minimum": 1
          },
          "minDays": {
            "type": "integer",
            "minimum": 1
          },
          "maxDays": {
            "type": "integer",
            "minimum": 1
          },
          "basis": {
            "type": "string"
          },
          "setBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          },
          "setAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "days",
          "defaultDays",
          "minDays",
          "maxDays",
          "basis"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "categories"
  ],
  "additionalProperties": false
}
```

Example (admin): How long is the log kept?

```json
{"tenantId":"tn_abc123"}
```

## `audit.list_oversight`

The calls of agents that wait for a person in a tenant (human oversight, AI Act art. 14), oldest first: which operation, asked by whom (an id), and whether it waits to run (approve) or for its result to be seen (review). Its owner or an admin sees all; anyone else only their own. An agent’s message, announcement or scheduled announcement shows what its approver approves: whom it goes to, and its text (input), kept only until it is decided.

| | |
|---|---|
| Kind | query |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `GET /v1/audit/list-oversight` |
| MCP | — |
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ov_[A-Za-z0-9_-]{1,80}$"
          },
          "kind": {
            "enum": [
              "approve",
              "review"
            ]
          },
          "operation": {
            "type": "string"
          },
          "requestedBy": {
            "type": "string"
          },
          "createdAt": {
            "type": "string"
          },
          "resultRef": {
            "type": "string"
          },
          "input": {
            "type": "object",
            "description": "what its approver reads of the call while it waits (whom an agent’s message goes to, and its text)"
          },
          "requesterDecides": {
            "type": "boolean",
            "description": "the person the agent acted for may decide it too"
          }
        },
        "required": [
          "id",
          "kind",
          "operation",
          "requestedBy",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (admin): What waits for me?

```json
{"tenantId":"tn_abc123"}
```

## `audit.request_erasure`

Erase what the server holds about a person in the tenant (GDPR art. 17): every context deletes it, or anonymises what must stay as proof, and the request ends with a receipt. The person themselves, a guardian of a learner under the age of consent, or a manager. An owner hands the tenant over first.

| | |
|---|---|
| Kind | command |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `POST /v1/audit/request-erasure` |
| MCP | — |
| Scopes | `audit:write` |
| Emits | `ErasureRequested` |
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
    "subjectId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    }
  },
  "required": [
    "tenantId",
    "subjectId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "requestId": {
      "type": "string",
      "pattern": "^er_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "requested",
        "running",
        "done",
        "failed"
      ]
    }
  },
  "required": [
    "requestId",
    "status"
  ],
  "additionalProperties": false
}
```

Example (learner): Erase me

```json
{"tenantId":"tn_abc123","subjectId":"p_learner"}
```

## `audit.request_export`

Export what the server holds about a person in the tenant as one JSON document (noema.export/v2; GDPR art. 15, 20): memberships, relations, consents, the under-age mark, guardian requests and erasures, and under parts what every other context holds about them (notifications, enrolments and sharing, class posts, assignments, submissions with their versions, grades and comments, peer reviews, tutoring, gradebook entries and reteach groups). The person themselves, or a guardian of a learner under the age of consent. A job: its result is the document.

| | |
|---|---|
| Kind | job |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `POST /v1/audit/request-export` |
| MCP | — |
| Scopes | `audit:write` |
| Emits | `DataExportRequested` |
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
    "subjectId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    }
  },
  "required": [
    "tenantId",
    "subjectId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string"
    },
    "state": {
      "enum": [
        "queued",
        "running",
        "done",
        "failed"
      ]
    }
  },
  "required": [
    "id",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): Download my data

```json
{"tenantId":"tn_abc123","subjectId":"p_learner"}
```

## `audit.resume_erasure`

Run an open erasure again from where it stopped (a step that failed for good, for example while the database was away). Steps already done are not repeated. The person who asked, or a manager.

| | |
|---|---|
| Kind | command |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `POST /v1/audit/resume-erasure` |
| MCP | — |
| Scopes | `audit:write` |
| Emits | `ErasureRequested` |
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
    "requestId": {
      "type": "string",
      "pattern": "^er_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "requestId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "requestId": {
      "type": "string",
      "pattern": "^er_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "requested",
        "running",
        "done",
        "failed"
      ]
    }
  },
  "required": [
    "requestId",
    "status"
  ],
  "additionalProperties": false
}
```

Example (admin): Try again

```json
{"tenantId":"tn_abc123","requestId":"er_abc123"}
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
              "agent",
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

## `audit.set_retention`

Set how many days the tenant keeps one category of data, within the range the law allows for it. A manager of the tenant.

| | |
|---|---|
| Kind | command |
| Context | C21 |
| Version | 1.0.0 |
| HTTP | `POST /v1/audit/set-retention` |
| MCP | — |
| Scopes | `audit:write` |
| Emits | `SettingChanged` |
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
    "category": {
      "enum": [
        "audit_log",
        "oversight_items",
        "withdrawn_consents",
        "guardian_requests",
        "erasure_receipts",
        "shared_learning",
        "notifications",
        "webhook_deliveries",
        "submissions",
        "grades",
        "class_posts",
        "tutor_ledger",
        "oral_checks",
        "wellbeing_alerts",
        "lrs_statements",
        "applications",
        "roster_runs",
        "messages",
        "attendance",
        "live_answers",
        "office_bookings",
        "wallet_offers",
        "lti_scores"
      ]
    },
    "days": {
      "type": "integer",
      "minimum": 1,
      "maximum": 36500
    }
  },
  "required": [
    "tenantId",
    "category",
    "days"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "enum": [
        "audit_log",
        "oversight_items",
        "withdrawn_consents",
        "guardian_requests",
        "erasure_receipts",
        "shared_learning",
        "notifications",
        "webhook_deliveries",
        "submissions",
        "grades",
        "class_posts",
        "tutor_ledger",
        "oral_checks",
        "wellbeing_alerts",
        "lrs_statements",
        "applications",
        "roster_runs",
        "messages",
        "attendance",
        "live_answers",
        "office_bookings",
        "wallet_offers",
        "lti_scores"
      ]
    },
    "days": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "days"
  ],
  "additionalProperties": false
}
```

Example (admin): Keep oversight decisions three years

```json
{"tenantId":"tn_abc123","category":"oversight_items","days":1095}
```

Example (admin): Below the legal minimum

```json
{"tenantId":"tn_abc123","category":"audit_log","days":30}
```

## `audit.sign_dpa`

Sign the data processing agreement in force for the tenant (GDPR art. 28), with the signer’s name and role. Only the tenant’s owner; only the version in force (`currentVersion` of audit.get_dpa), once. No learner is admitted before it is signed.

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
    "currentVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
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
    },
    "textSha256": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    }
  },
  "required": [
    "signed",
    "currentVersion"
  ],
  "additionalProperties": false
}
```

Example (admin): Sign the DPA

```json
{"tenantId":"tn_abc123","textVersion":"dpa@2026-12-23","signerName":"Maria P.","signerRole":"Director"}
```

## `audit.verify_chain`

Check a tenant’s audit log end to end: every entry follows the one before, none is missing, and each hash matches its fields. Names the first entry where the chain breaks. Each anchor, signed by the worker with a key the database never sees, shows a chain rewritten inside the database too (problem anchor), and an entry whose anchor never came or came hours late shows anchors removed to hide one (problem unanchored). Only its owner or an admin. A long chain is checked in parts: while the answer has next, call again with afterSeq = next.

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
    },
    "afterSeq": {
      "type": "integer",
      "minimum": 1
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
    "next": {
      "type": "integer",
      "minimum": 1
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
            "tenant",
            "anchor",
            "unanchored"
          ]
        }
      },
      "required": [
        "seq",
        "problem"
      ],
      "additionalProperties": false
    },
    "anchor": {
      "type": "object",
      "properties": {
        "seq": {
          "type": "integer",
          "minimum": 1
        },
        "at": {
          "type": "string"
        },
        "ok": {
          "type": "boolean"
        }
      },
      "required": [
        "seq",
        "at",
        "ok"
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
