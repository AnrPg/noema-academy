# enrol

Generated from the operation registry. Do not edit.

## `enrol.accept_invitation`

Join with an invitation’s code: the membership (when there is none) and the enrolment, in one go. The same invitation accepted again enrols once. A learner under the age of consent says so, and a guardian is asked next. displayName is the name the person is shown by in the tenant (their own; iam.set_display_name changes it).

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
    },
    "displayName": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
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

## `enrol.export_my_learning`

Take your learning with you: your enrolments, share contracts and the events they let through in a tenant, as JSON (GDPR art. 20), in pages: each page holds the enrolments, the contracts and up to “limit” events (default 500); ask again with “next” as the cursor until no “next” comes, and join the pages’ events.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/export-my-learning` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `LearningExportRequested` |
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
    "cursor": {
      "type": "string",
      "minLength": 1,
      "maxLength": 600
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 2000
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
    "exportedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "enrolments": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "an enrolment"
      }
    },
    "contracts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "enrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{1,64}$"
          },
          "personId": {
            "type": "string"
          },
          "classId": {
            "type": "string"
          },
          "subjects": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "types": {
            "type": "array",
            "items": {
              "enum": [
                "activity.attempted",
                "answer.given",
                "boss.won",
                "card.reviewed",
                "chapter.finished",
                "chapter.opened",
                "day.active",
                "drill.scored",
                "exercise.flagged",
                "exercise.unflagged",
                "external.studied",
                "hint.used",
                "playbook.reviewed",
                "roadmap.level.reached",
                "roadmap.level.tested",
                "roadmap.restructured",
                "section.opened",
                "section.read",
                "source.seen",
                "streak.frozen",
                "subject.finished",
                "subject.reset",
                "tutor.exercise_graded",
                "xp.earned"
              ]
            }
          },
          "detail": {
            "enum": [
              "raw",
              "aggregate"
            ]
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "until": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "state": {
            "enum": [
              "proposed",
              "active",
              "paused",
              "declined",
              "ended"
            ]
          },
          "proposedBy": {
            "type": "string"
          },
          "proposedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "acceptedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "endedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "seen": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "type": {
                  "enum": [
                    "activity.attempted",
                    "answer.given",
                    "boss.won",
                    "card.reviewed",
                    "chapter.finished",
                    "chapter.opened",
                    "day.active",
                    "drill.scored",
                    "exercise.flagged",
                    "exercise.unflagged",
                    "external.studied",
                    "hint.used",
                    "playbook.reviewed",
                    "roadmap.level.reached",
                    "roadmap.level.tested",
                    "roadmap.restructured",
                    "section.opened",
                    "section.read",
                    "source.seen",
                    "streak.frozen",
                    "subject.finished",
                    "subject.reset",
                    "tutor.exercise_graded",
                    "xp.earned"
                  ]
                },
                "count": {
                  "type": "integer",
                  "minimum": 0
                },
                "lastAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "type",
                "count",
                "lastAt"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "tenantId",
          "enrolmentId",
          "personId",
          "subjects",
          "types",
          "detail",
          "from",
          "state",
          "proposedBy",
          "proposedAt"
        ],
        "additionalProperties": false
      }
    },
    "events": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "contractId": {
            "type": "string",
            "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
          },
          "enrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{1,64}$"
          },
          "eventId": {
            "type": "string"
          },
          "type": {
            "enum": [
              "activity.attempted",
              "answer.given",
              "boss.won",
              "card.reviewed",
              "chapter.finished",
              "chapter.opened",
              "day.active",
              "drill.scored",
              "exercise.flagged",
              "exercise.unflagged",
              "external.studied",
              "hint.used",
              "playbook.reviewed",
              "roadmap.level.reached",
              "roadmap.level.tested",
              "roadmap.restructured",
              "section.opened",
              "section.read",
              "source.seen",
              "streak.frozen",
              "subject.finished",
              "subject.reset",
              "tutor.exercise_graded",
              "xp.earned"
            ]
          },
          "subject": {
            "type": "string"
          },
          "item": {
            "type": "string"
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "hlc": {
            "type": "string"
          },
          "detail": {
            "enum": [
              "raw",
              "aggregate"
            ]
          },
          "data": {
            "type": "object",
            "description": "as sent"
          },
          "receivedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "contractId",
          "enrolmentId",
          "eventId",
          "type",
          "day",
          "hlc",
          "detail",
          "data",
          "receivedAt"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "minLength": 1,
      "maxLength": 600
    }
  },
  "required": [
    "tenantId",
    "exportedAt",
    "enrolments",
    "contracts",
    "events"
  ],
  "additionalProperties": false
}
```

Example (learner): Export my learning

```json
{"tenantId":"tn_abc123"}
```

Example (learner): The next page

```json
{"tenantId":"tn_abc123","cursor":"sc_abc123|001766400000000-00000-dev1|ev_abc123"}
```

## `enrol.get_invitation`

An invitation: by its code, what it leads to (the tenant’s name and kind, the role, whether it can still be used), for anyone signed in; by its id, the whole invitation, for the one who made it or a manager.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/get-invitation` |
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

## `enrol.portability_preview`

What the server holds of the caller’s learning in a tenant (enrolments, share contracts, shared events) before they take it with them; their own learning log stays theirs on their device whatever happens.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/portability-preview` |
| MCP | — |
| Scopes | `enrol:read` |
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
    "enrolments": {
      "type": "integer",
      "minimum": 0
    },
    "contracts": {
      "type": "integer",
      "minimum": 0
    },
    "sharedEvents": {
      "type": "integer",
      "minimum": 0
    },
    "logStaysOnDevice": {
      "type": "boolean"
    }
  },
  "required": [
    "enrolments",
    "contracts",
    "sharedEvents",
    "logStaysOnDevice"
  ],
  "additionalProperties": false
}
```

Example (learner): Before I leave the school

```json
{"tenantId":"tn_abc123"}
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
