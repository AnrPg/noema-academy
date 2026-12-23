# enrol

Generated from the operation registry. Do not edit.

## `enrol.accept_invitation`

Join with an invitation’s code: the membership (when there is none) and the enrolment, in one go. The same invitation accepted again enrols once. A learner under the age of consent says so, and a guardian is asked next.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/accept-invitation` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `InvitationAccepted` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `rate.limited`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "code": {
      "type": "string",
      "minLength": 8,
      "maxLength": 16,
      "pattern": "^[A-Za-z0-9 -]+$"
    },
    "underAge": {
      "type": "boolean"
    }
  },
  "required": [
    "code"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "invitationId": {
      "type": "string",
      "pattern": "^iv_[A-Za-z0-9_-]{6,64}$"
    },
    "enrolmentId": {
      "type": "string"
    },
    "role": {
      "enum": [
        "teacher",
        "staff",
        "learner",
        "guardian"
      ]
    },
    "joined": {
      "type": "boolean"
    },
    "already": {
      "type": "boolean"
    },
    "guardianNeeded": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "invitationId",
    "enrolmentId",
    "role",
    "joined",
    "already",
    "guardianNeeded"
  ],
  "additionalProperties": false
}
```

Example (learner): Join a class

```json
{"code":"K7MX3QPA"}
```

## `enrol.create_invitation`

Invite people into the tenant with one role (and a class, when given): a link, an 8-character code and a QR code the app draws from the link. A manager invites to any role but owner and admin, a teacher invites learners. At most 500 uses and 90 days.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/create-invitation` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `InvitationCreated` |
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
    "role": {
      "enum": [
        "teacher",
        "staff",
        "learner",
        "guardian"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "maxUses": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    },
    "days": {
      "type": "integer",
      "minimum": 1,
      "maximum": 90
    }
  },
  "required": [
    "tenantId",
    "role"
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
      "type": "string",
      "pattern": "^iv_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
    },
    "path": {
      "type": "string"
    },
    "role": {
      "enum": [
        "teacher",
        "staff",
        "learner",
        "guardian"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "maxUses": {
      "type": "integer",
      "minimum": 1
    },
    "uses": {
      "type": "integer",
      "minimum": 0
    },
    "state": {
      "enum": [
        "active",
        "used_up",
        "expired",
        "revoked"
      ]
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "code",
    "path",
    "role",
    "maxUses",
    "uses",
    "state",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Invite a class of learners

```json
{"tenantId":"tn_abc123","role":"learner","maxUses":25,"days":14}
```

## `enrol.get_invitation`

An invitation: by its code, what it leads to (the tenant’s name and kind, the role, whether it can still be used), for anyone signed in; by its id, the whole invitation, for the one who made it or a manager.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/get-invitation` |
| MCP | `noema_enrol_get_invitation` |
| Scopes | `enrol:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `rate.limited`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "code": {
      "type": "string",
      "minLength": 8,
      "maxLength": 16,
      "pattern": "^[A-Za-z0-9 -]+$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "invitationId": {
      "type": "string",
      "pattern": "^iv_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantName": {
      "type": "string"
    },
    "tenantKind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "role": {
      "enum": [
        "teacher",
        "staff",
        "learner",
        "guardian"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "state": {
      "enum": [
        "active",
        "used_up",
        "expired",
        "revoked"
      ]
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "invitation": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^iv_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "code": {
          "type": "string",
          "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
        },
        "path": {
          "type": "string"
        },
        "role": {
          "enum": [
            "teacher",
            "staff",
            "learner",
            "guardian"
          ]
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "maxUses": {
          "type": "integer",
          "minimum": 1
        },
        "uses": {
          "type": "integer",
          "minimum": 0
        },
        "state": {
          "enum": [
            "active",
            "used_up",
            "expired",
            "revoked"
          ]
        },
        "expiresAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "createdBy": {
          "type": "string"
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "code",
        "path",
        "role",
        "maxUses",
        "uses",
        "state",
        "createdBy",
        "createdAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "role",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): Where does this code lead?

```json
{"code":"K7MX-3QPA"}
```

## `enrol.revoke_invitation`

Stop an invitation: nobody joins with it any more (who joined stays). Its maker or a manager.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/revoke-invitation` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `InvitationRevoked` |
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
    "invitationId": {
      "type": "string",
      "pattern": "^iv_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "invitationId"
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
      "type": "string",
      "pattern": "^iv_[A-Za-z0-9_-]{6,64}$"
    },
    "state": {
      "enum": [
        "active",
        "used_up",
        "expired",
        "revoked"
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

Example (teacher): Close the link

```json
{"tenantId":"tn_abc123","invitationId":"iv_abc123"}
```
