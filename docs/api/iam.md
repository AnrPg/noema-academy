# iam

Generated from the operation registry. Do not edit.

## `iam.list_my_memberships`

The caller’s memberships in every tenant, with their roles, and which one is active.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/list-my-memberships` |
| MCP | `noema_iam_list_my_memberships` |
| Scopes | `iam:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {},
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "memberships": {
      "type": "array",
      "items": {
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
          "roles": {
            "type": "array",
            "items": {
              "enum": [
                "owner",
                "admin",
                "teacher",
                "staff",
                "learner",
                "guardian"
              ]
            },
            "minItems": 1
          },
          "status": {
            "enum": [
              "active",
              "invited",
              "suspended",
              "ended"
            ]
          },
          "active": {
            "type": "boolean"
          }
        },
        "required": [
          "tenantId",
          "roles",
          "status",
          "active"
        ],
        "additionalProperties": false
      }
    },
    "active": {
      "type": "string"
    }
  },
  "required": [
    "memberships"
  ],
  "additionalProperties": false
}
```

Example (learner): Where do I belong?

```json
{}
```

## `iam.switch_membership`

Make one of the caller’s active memberships the one they work in.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/switch-membership` |
| MCP | `noema_iam_switch_membership` |
| Scopes | `iam:write` |
| Emits | `MembershipChanged` |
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
    "roles": {
      "type": "array",
      "items": {
        "enum": [
          "owner",
          "admin",
          "teacher",
          "staff",
          "learner",
          "guardian"
        ]
      },
      "minItems": 1
    },
    "status": {
      "enum": [
        "active",
        "invited",
        "suspended",
        "ended"
      ]
    },
    "active": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "roles",
    "status",
    "active"
  ],
  "additionalProperties": false
}
```

Example (teacher): Switch to my school

```json
{"tenantId":"tn_abc123"}
```
