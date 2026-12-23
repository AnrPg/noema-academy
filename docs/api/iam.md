# Identity and access

Generated from the operation registry. Do not edit.

## `iam.create_service_principal`

Create a service principal for a tenant (an identity for a scheduled job or an agent of the institution). Only an owner or admin, who becomes its sponsor; it may do nothing until granted.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/create-service-principal` |
| MCP | `noema_iam_create_service_principal` |
| Scopes | `iam:write` |
| Emits | `ServicePrincipalCreated` |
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
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "name"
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
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "sponsorId": {
      "type": "string"
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "name",
    "sponsorId",
    "status",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): An identity for the nightly class report

```json
{"tenantId":"tn_abc123","name":"Nightly class report"}
```

## `iam.disable_service_principal`

Disable a service principal: from now on every action it tries is refused. Only an owner or admin of its tenant.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/disable-service-principal` |
| MCP | `noema_iam_disable_service_principal` |
| Scopes | `iam:write` |
| Emits | `ServicePrincipalDisabled` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found`, `state.stale_revision` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "servicePrincipalId",
    "revision"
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
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "sponsorId": {
      "type": "string"
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "name",
    "sponsorId",
    "status",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Stop the nightly report

```json
{"servicePrincipalId":"sp_abc123","revision":1}
```

## `iam.get_consents`

A learner’s consents: the one in force for each purpose, the history, whether they are under the age of consent and the requests to guardians. The learner, a guardian of theirs, or a manager of the tenant.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/get-consents` |
| MCP | `noema_iam_get_consents` |
| Scopes | `iam:read` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    }
  },
  "required": [
    "tenantId",
    "learnerId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "underAge": {
      "type": "boolean"
    },
    "adultOn": {
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "inForce": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
          },
          "purpose": {
            "enum": [
              "learning_data",
              "ai_features",
              "communications",
              "media",
              "research"
            ]
          },
          "textVersion": {
            "type": "string",
            "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
          },
          "basis": {
            "enum": [
              "self",
              "guardian"
            ]
          },
          "givenBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          },
          "status": {
            "enum": [
              "given",
              "withdrawn"
            ]
          },
          "givenAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "withdrawnAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "purpose",
          "textVersion",
          "basis",
          "givenBy",
          "status",
          "givenAt"
        ],
        "additionalProperties": false
      }
    },
    "history": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
          },
          "purpose": {
            "enum": [
              "learning_data",
              "ai_features",
              "communications",
              "media",
              "research"
            ]
          },
          "textVersion": {
            "type": "string",
            "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
          },
          "basis": {
            "enum": [
              "self",
              "guardian"
            ]
          },
          "givenBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          },
          "status": {
            "enum": [
              "given",
              "withdrawn"
            ]
          },
          "givenAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "withdrawnAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "purpose",
          "textVersion",
          "basis",
          "givenBy",
          "status",
          "givenAt"
        ],
        "additionalProperties": false
      }
    },
    "requests": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "guardianId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          },
          "purposes": {
            "type": "array",
            "items": {
              "enum": [
                "learning_data",
                "ai_features",
                "communications",
                "media",
                "research"
              ]
            }
          },
          "requestedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "guardianId",
          "purposes",
          "requestedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "learnerId",
    "underAge",
    "inForce",
    "history",
    "requests"
  ],
  "additionalProperties": false
}
```

Example (learner): What did I agree to?

```json
{"tenantId":"tn_abc123","learnerId":"p_learner"}
```

## `iam.issue_grant`

Allow a service principal some actions in its tenant, until a time. Only an owner or admin, and only actions the issuer may do themselves.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/issue-grant` |
| MCP | `noema_iam_issue_grant` |
| Scopes | `iam:write` |
| Emits | `GrantIssued` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "tenant.read",
          "tenant.update",
          "member.list",
          "member.manage",
          "relation.manage",
          "role.list",
          "service_principal.manage",
          "grant.issue",
          "learner.view",
          "learner.assess",
          "audit.read",
          "oversight.decide",
          "consent.manage",
          "dpa.sign",
          "retention.manage",
          "erasure.request",
          "webhook.manage"
        ]
      },
      "minItems": 1,
      "maxItems": 17
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "servicePrincipalId",
    "actions"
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
      "pattern": "^gr_[A-Za-z0-9_-]{6,64}$"
    },
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "tenant.read",
          "tenant.update",
          "member.list",
          "member.manage",
          "relation.manage",
          "role.list",
          "service_principal.manage",
          "grant.issue",
          "learner.view",
          "learner.assess",
          "audit.read",
          "oversight.decide",
          "consent.manage",
          "dpa.sign",
          "retention.manage",
          "erasure.request",
          "webhook.manage"
        ]
      }
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "servicePrincipalId",
    "actions",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Let the report read the tenant

```json
{"servicePrincipalId":"sp_abc123","actions":["tenant.read"],"expiresAt":"2027-06-30T00:00:00Z"}
```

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

## `iam.list_roles`

The built-in roles and what each may do: everywhere in the tenant, or only towards the people it stands in a relation to (teacher_of, guardian_of, co_teacher).

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/list-roles` |
| MCP | `noema_iam_list_roles` |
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
    "roles": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "role": {
            "enum": [
              "owner",
              "admin",
              "teacher",
              "staff",
              "learner",
              "guardian"
            ]
          },
          "summary": {
            "type": "string"
          },
          "permissions": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "action": {
                  "enum": [
                    "tenant.read",
                    "tenant.update",
                    "member.list",
                    "member.manage",
                    "relation.manage",
                    "role.list",
                    "service_principal.manage",
                    "grant.issue",
                    "learner.view",
                    "learner.assess",
                    "audit.read",
                    "oversight.decide",
                    "consent.manage",
                    "dpa.sign",
                    "retention.manage",
                    "erasure.request",
                    "webhook.manage"
                  ]
                },
                "via": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "teacher_of",
                      "guardian_of",
                      "co_teacher"
                    ]
                  }
                }
              },
              "required": [
                "action"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "role",
          "summary",
          "permissions"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "roles"
  ],
  "additionalProperties": false
}
```

Example (guardian): What may a guardian see?

```json
{}
```

## `iam.record_consent`

Give consent for one purpose, to one version of its text: the learner for themselves, or a guardian for a learner under the age of consent.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/record-consent` |
| MCP | — |
| Scopes | `iam:write` |
| Emits | `ConsentRecorded` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    },
    "textVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    }
  },
  "required": [
    "tenantId",
    "learnerId",
    "purpose",
    "textVersion"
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
      "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
    },
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    },
    "textVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "basis": {
      "enum": [
        "self",
        "guardian"
      ]
    },
    "givenBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "status": {
      "enum": [
        "given",
        "withdrawn"
      ]
    },
    "givenAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "withdrawnAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "purpose",
    "textVersion",
    "basis",
    "givenBy",
    "status",
    "givenAt"
  ],
  "additionalProperties": false
}
```

Example (learner): Consent to learning data

```json
{"tenantId":"tn_abc123","learnerId":"p_learner","purpose":"learning_data","textVersion":"learning_data@2026-12-23"}
```

## `iam.request_guardian_consent`

Mark a learner as under the age of consent (until a day, when given) and ask one of their guardians to consent for them. A manager of the tenant, or the learner themselves.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/request-guardian-consent` |
| MCP | — |
| Scopes | `iam:write` |
| Emits | `GuardianConsentRequested` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purposes": {
      "type": "array",
      "items": {
        "enum": [
          "learning_data",
          "ai_features",
          "communications",
          "media",
          "research"
        ]
      },
      "minItems": 1,
      "maxItems": 5
    },
    "adultOn": {
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    }
  },
  "required": [
    "tenantId",
    "learnerId",
    "guardianId",
    "purposes"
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
      "pattern": "^gq_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purposes": {
      "type": "array",
      "items": {
        "enum": [
          "learning_data",
          "ai_features",
          "communications",
          "media",
          "research"
        ]
      }
    },
    "adultOn": {
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    }
  },
  "required": [
    "requestId",
    "learnerId",
    "guardianId",
    "purposes"
  ],
  "additionalProperties": false
}
```

Example (admin): Ask a parent

```json
{"tenantId":"tn_abc123","learnerId":"p_learner","guardianId":"p_parent","purposes":["learning_data"],"adultOn":"2029-09-01"}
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

## `iam.withdraw_consent`

Withdraw consent for one purpose: from the next event on, nothing is processed for it. The learner or a guardian of theirs, at any time.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/withdraw-consent` |
| MCP | — |
| Scopes | `iam:write` |
| Emits | `ConsentWithdrawn` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    }
  },
  "required": [
    "tenantId",
    "learnerId",
    "purpose"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    },
    "withdrawn": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "purpose",
    "withdrawn"
  ],
  "additionalProperties": false
}
```

Example (guardian): Stop AI features

```json
{"tenantId":"tn_abc123","learnerId":"p_learner","purpose":"ai_features"}
```
