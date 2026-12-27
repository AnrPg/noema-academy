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

## `enrol.admit_to_programme`

Admit a learner of the institution to a programme (its term limit and window then apply to them). Admitting again while they are in it answers already. The office, or a role that manages enrolments in the programme’s unit.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/admit-to-programme` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `ProgrammeAdmitted` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "programmeId",
    "personId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "status": {
      "enum": [
        "admitted",
        "already"
      ]
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "programmeId",
    "personId",
    "status"
  ],
  "additionalProperties": false
}
```

Example (admin): Admit a student

```json
{"tenantId":"tn_abc123","programmeId":"pg_bscmath","personId":"p_42"}
```

## `enrol.archive`

Archive an enrolment that has ended (withdrawn, graduated, transferred or moved), with a reason; it is kept for the record and changes no more.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/archive` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentArchived` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
    "reason",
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
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "change": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
        },
        "enrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "enrol",
            "drop",
            "suspend",
            "resume",
            "withdraw",
            "graduate",
            "transfer",
            "change_section",
            "archive"
          ]
        },
        "fromState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "toState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "fromClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "toClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "nextEnrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "destination": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "changedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "changedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "enrolmentId",
        "action",
        "toState",
        "changedBy",
        "changedAt"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "enrolment",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): Close the file

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1,"reason":"End of the school year"}
```

## `enrol.change_section`

Move a learner to another section (class) in the same part of the school, with a reason: this enrolment ends as moved and a new one in the other class continues it. Classes in different parts: transfer instead.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/change-section` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentChanged`, `WaitlistPromoted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "toClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
    "reason",
    "revision",
    "toClassId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "change": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
        },
        "enrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "enrol",
            "drop",
            "suspend",
            "resume",
            "withdraw",
            "graduate",
            "transfer",
            "change_section",
            "archive"
          ]
        },
        "fromState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "toState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "fromClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "toClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "nextEnrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "destination": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "changedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "changedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "enrolmentId",
        "action",
        "toState",
        "changedBy",
        "changedAt"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "enrolment",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): From 2B to 2C

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1,"reason":"Timetable clash with music","toClassId":"cl_abc124"}
```

## `enrol.check_eligibility`

Whether a learner may register in a section now, and why not: every reason (the registration window, a retired course, already registered or completed, a prerequisite not completed, the term’s ECTS over the programme’s limit, a full section), each with its rule and the words’ key; the seats as the capacity policy counts them; and what registering would do (enrol, waitlist or refuse). For oneself; the office for any learner.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/check-eligibility` |
| MCP | `noema_enrol_check_eligibility` |
| Scopes | `enrol:read` |
| Emits | — |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "classId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "eligible": {
      "type": "boolean"
    },
    "outcome": {
      "enum": [
        "enrol",
        "waitlist",
        "refuse"
      ]
    },
    "reasons": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "rule": {
            "enum": [
              "not_a_section",
              "course_retired",
              "window_unset",
              "window_not_open",
              "window_closed",
              "drop_closed",
              "already_registered",
              "already_completed",
              "prerequisite_missing",
              "ects_over_limit",
              "section_full",
              "not_registered"
            ]
          },
          "key": {
            "type": "string"
          },
          "params": {
            "type": "object"
          },
          "message": {
            "type": "string"
          }
        },
        "required": [
          "rule",
          "key",
          "params",
          "message"
        ],
        "additionalProperties": false
      }
    },
    "seats": {
      "type": "object",
      "properties": {
        "capacity": {
          "type": "integer",
          "minimum": 0
        },
        "taken": {
          "type": "integer",
          "minimum": 0
        },
        "free": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "capacity",
        "taken",
        "free"
      ],
      "additionalProperties": false
    },
    "policy": {
      "enum": [
        "hard",
        "waitlist",
        "overbook_percent"
      ]
    },
    "window": {
      "type": "object",
      "properties": {
        "opens": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "closes": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "dropUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "opens",
        "closes"
      ],
      "additionalProperties": false
    },
    "termEcts": {
      "type": "number"
    },
    "termLimit": {
      "type": "number"
    }
  },
  "required": [
    "classId",
    "personId",
    "eligible",
    "outcome",
    "reasons",
    "seats",
    "policy",
    "termEcts",
    "termLimit"
  ],
  "additionalProperties": false
}
```

Example (learner): May I take Linear algebra?

```json
{"tenantId":"tn_abc123","classId":"cl_la2027a"}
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

## `enrol.decide_application`

Decide an application, with a reason: offer a place (a one-use learner invitation the family accepts; with classId, into that class of the intake’s unit), put it on the waitlist (the line is the order applications join it), or decline it (an open offer is taken back). An offer with no free place is refused: waitlist instead. A person decides; nothing is decided automatically except offering a freed place to the first in line.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/decide-application` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `ApplicationDecided`, `WaitlistPromoted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "applicationId": {
      "type": "string",
      "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
    },
    "decision": {
      "enum": [
        "offer",
        "waitlist",
        "decline"
      ]
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "applicationId",
    "decision",
    "reason",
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
      "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "admission",
        "registration"
      ]
    },
    "applicantId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "submitted",
        "waitlisted",
        "offered",
        "enrolled",
        "declined",
        "lapsed"
      ]
    },
    "details": {
      "type": "object",
      "properties": {
        "learner": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120,
              "pattern": "\\S"
            },
            "dateOfBirth": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "currentSchool": {
              "type": "string",
              "maxLength": 120
            }
          },
          "required": [
            "name"
          ],
          "additionalProperties": false
        },
        "guardian": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120,
              "pattern": "\\S"
            },
            "relationship": {
              "enum": [
                "parent",
                "legal_guardian",
                "carer",
                "grandparent",
                "sibling",
                "other"
              ]
            },
            "phone": {
              "type": "string",
              "maxLength": 40
            },
            "email": {
              "type": "string",
              "maxLength": 254
            }
          },
          "required": [
            "name",
            "relationship"
          ],
          "additionalProperties": false
        },
        "notes": {
          "type": "string",
          "maxLength": 4000
        }
      },
      "required": [
        "learner",
        "guardian"
      ],
      "additionalProperties": false
    },
    "submittedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "waitlistPosition": {
      "type": "integer",
      "minimum": 1
    },
    "decidedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "decidedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "reason": {
      "type": "string"
    },
    "offer": {
      "type": "object",
      "properties": {
        "code": {
          "type": "string",
          "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
        },
        "path": {
          "type": "string"
        },
        "expiresAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "code",
        "path"
      ],
      "additionalProperties": false
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "intakeId",
    "applicantId",
    "status",
    "submittedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Offer Maria a place

```json
{"tenantId":"tn_abc123","applicationId":"ap_abc123","decision":"offer","reason":"Sibling already at the school","revision":1}
```

## `enrol.define_course`

Add a course to the institution's catalogue, or change one from the revision read: its code (once in the catalogue), title, ECTS credits (0.5 to 60, in halves) and the courses a learner must have completed first (never in a circle). Its kinds of work (lecture, lab, project, exam …; absent: unchanged). A retired course takes no new sections or registrations. The office, or a role that manages enrolments in the unit that keeps it.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/define-course` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `CourseDefined` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "code": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "ects": {
      "type": "number",
      "minimum": 0.5,
      "maximum": 60
    },
    "prerequisites": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 20
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "components": {
      "type": "array",
      "items": {
        "enum": [
          "lecture",
          "tutorial",
          "lab",
          "seminar",
          "project",
          "fieldwork",
          "coursework",
          "exam",
          "thesis"
        ]
      },
      "maxItems": 9
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    }
  },
  "required": [
    "tenantId",
    "code",
    "title",
    "ects"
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
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
    },
    "title": {
      "type": "string"
    },
    "ects": {
      "type": "number"
    },
    "prerequisites": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "components": {
      "type": "array",
      "items": {
        "enum": [
          "lecture",
          "tutorial",
          "lab",
          "seminar",
          "project",
          "fieldwork",
          "coursework",
          "exam",
          "thesis"
        ]
      }
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    },
    "sections": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "code",
    "title",
    "ects",
    "prerequisites",
    "components",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Linear algebra, 6 ECTS, after Calculus I

```json
{"tenantId":"tn_abc123","code":"MATH201","title":"Linear algebra","ects":6,"prerequisites":["co_calc101"]}
```

## `enrol.define_programme`

Define a programme of study, or change one from the revision read: its code, name, the ECTS it asks for in all (up to 720), the most a learner registers for in one term (default 30, up to 90) and its courses, each compulsory or elective, once, with the semester it is taken in and (an elective) its group; its elective groups with the credits each asks for (absent: unchanged). The office, or a role that manages enrolments in its unit.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/define-programme` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `ProgrammeDefined` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "code": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "ects": {
      "type": "number",
      "minimum": 1,
      "maximum": 720
    },
    "maxTermEcts": {
      "type": "number",
      "minimum": 1,
      "maximum": 90
    },
    "courses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "compulsory",
              "elective"
            ]
          },
          "semester": {
            "type": "integer",
            "minimum": 1,
            "maximum": 24
          },
          "group": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9_-]{0,31}$"
          }
        },
        "required": [
          "courseId",
          "kind"
        ],
        "additionalProperties": false
      },
      "maxItems": 500
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9_-]{0,31}$"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          },
          "minEcts": {
            "type": "number",
            "minimum": 0,
            "maximum": 720
          },
          "maxEcts": {
            "type": "number",
            "minimum": 0,
            "maximum": 720
          }
        },
        "required": [
          "key",
          "name"
        ],
        "additionalProperties": false
      },
      "maxItems": 40
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    }
  },
  "required": [
    "tenantId",
    "code",
    "name",
    "ects",
    "courses"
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
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
    },
    "name": {
      "type": "string"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "ects": {
      "type": "number"
    },
    "maxTermEcts": {
      "type": "number"
    },
    "courses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "compulsory",
              "elective"
            ]
          },
          "semester": {
            "type": "integer",
            "minimum": 1,
            "maximum": 24
          },
          "group": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9_-]{0,31}$"
          }
        },
        "required": [
          "courseId",
          "kind"
        ],
        "additionalProperties": false
      }
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9_-]{0,31}$"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          },
          "minEcts": {
            "type": "number",
            "minimum": 0,
            "maximum": 720
          },
          "maxEcts": {
            "type": "number",
            "minimum": 0,
            "maximum": 720
          }
        },
        "required": [
          "key",
          "name"
        ],
        "additionalProperties": false
      }
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "code",
    "name",
    "ects",
    "maxTermEcts",
    "courses",
    "groups",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): A bachelor in mathematics

```json
{"tenantId":"tn_abc123","code":"BSc-MATH","name":"BSc Mathematics","ects":240,"courses":[{"courseId":"co_calc101","kind":"compulsory"}]}
```

## `enrol.drop_section`

Drop a section within the drop period (the window’s last day to drop, else its close): the enrolment ends dropped and never counts as taken; its history keeps the line, the reason sealed. After the drop period the office withdraws the learner instead (enrol.withdraw), which stays on the record. For oneself; the office for any learner.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/drop-section` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentDropped` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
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
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "enrolment",
    "courseId"
  ],
  "additionalProperties": false
}
```

Example (learner): Drop a course

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1}
```

## `enrol.enrol_in_section`

Register in a section of a course: within the registration window, with every prerequisite completed, within the term’s ECTS limit, while a seat is free — the seats are counted under the section’s lock, so two learners for the last seat never both get it, and a seat others wait for is theirs, not a newcomer’s. A full section under the policy waitlist puts the learner on its waitlist, behind everyone waiting (they are offered a seat that frees up). One registration of a learner at a time. A refusal says why (input.constraint, params.rule and params.rules). For oneself; the office registers any learner.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/enrol-in-section` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentActivated`, `RegistrationWaitlisted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "classId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "status": {
      "enum": [
        "enrolled",
        "waitlisted"
      ]
    },
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "applicationId": {
      "type": "string",
      "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
    },
    "waitlistPosition": {
      "type": "integer",
      "minimum": 1
    },
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    },
    "ects": {
      "type": "number"
    }
  },
  "required": [
    "status",
    "courseId",
    "ects"
  ],
  "additionalProperties": false
}
```

Example (learner): Register in Linear algebra, section A

```json
{"tenantId":"tn_abc123","classId":"cl_la2027a"}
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

## `enrol.get_history`

A learner’s enrolments (each with its state and the actions it allows now) and every change, oldest first, with who changed it and why. The learner, their guardians, the office and roles in the learner’s unit.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/get-history` |
| MCP | — |
| Scopes | `enrol:read` |
| Emits | — |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid`, `state.not_found` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "personId"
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "enrolments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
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
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "state": {
            "enum": [
              "active",
              "suspended",
              "withdrawn",
              "graduated",
              "transferred",
              "moved",
              "dropped",
              "archived"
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
          "suspendedUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "applicationId": {
            "type": "string",
            "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
          },
          "previousId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "allowed": {
            "type": "array",
            "items": {
              "enum": [
                "suspend",
                "resume",
                "withdraw",
                "graduate",
                "transfer",
                "change_section",
                "archive"
              ]
            }
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "personId",
          "role",
          "state",
          "from",
          "allowed",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
          },
          "enrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "action": {
            "enum": [
              "enrol",
              "drop",
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          },
          "fromState": {
            "enum": [
              "active",
              "suspended",
              "withdrawn",
              "graduated",
              "transferred",
              "moved",
              "dropped",
              "archived"
            ]
          },
          "toState": {
            "enum": [
              "active",
              "suspended",
              "withdrawn",
              "graduated",
              "transferred",
              "moved",
              "dropped",
              "archived"
            ]
          },
          "fromClassId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "toClassId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "nextEnrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "destination": {
            "type": "string"
          },
          "reason": {
            "type": "string"
          },
          "changedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "changedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "enrolmentId",
          "action",
          "toState",
          "changedBy",
          "changedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "personId",
    "enrolments",
    "changes"
  ],
  "additionalProperties": false
}
```

Example (admin): What happened to Maria’s enrolment?

```json
{"tenantId":"tn_abc123","personId":"p_maria"}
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

## `enrol.get_programme_progress`

A learner’s programmes, every course they registered for (running, completed, dropped or ended otherwise), the courses completed and the ECTS earned, and per programme the compulsory courses still to complete. For oneself; their guardians, the office and a role in a unit of theirs too. With the institution’s registration window in force (registrationWindow), so a learner’s pages open on the term it registers for.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/get-programme-progress` |
| MCP | `noema_enrol_get_programme_progress` |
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
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "programmes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "programmeId": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
          },
          "ects": {
            "type": "number"
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "until": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "compulsoryLeft": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
            }
          }
        },
        "required": [
          "programmeId",
          "from"
        ],
        "additionalProperties": false
      }
    },
    "courses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
          },
          "ects": {
            "type": "number"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "enrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "termId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "state": {
            "enum": [
              "active",
              "suspended",
              "withdrawn",
              "graduated",
              "transferred",
              "moved",
              "dropped",
              "archived"
            ]
          },
          "completed": {
            "type": "boolean"
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "until": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "courseId",
          "code",
          "ects",
          "classId",
          "enrolmentId",
          "state",
          "completed",
          "from"
        ],
        "additionalProperties": false
      }
    },
    "completed": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "ectsEarned": {
      "type": "number"
    },
    "registrationWindow": {
      "type": "object",
      "properties": {
        "opens": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "closes": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "dropUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "opens",
        "closes"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "personId",
    "programmes",
    "courses",
    "completed",
    "ectsEarned"
  ],
  "additionalProperties": false
}
```

Example (learner): How far am I?

```json
{"tenantId":"tn_abc123"}
```

## `enrol.get_record`

A learner’s record, each part only for the people it is for: the details and guardians for the learner, their guardians and the office; the accommodations also for the learner’s teachers; the individual plan for support staff, and for the teachers only when it is shared with them. `readable` and `writable` name the parts the caller may read and change.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/get-record` |
| MCP | — |
| Scopes | `enrol:read` |
| Emits | — |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid`, `state.not_found` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "personId"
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "details": {
      "type": "object",
      "properties": {
        "value": {
          "type": "object",
          "properties": {
            "legalName": {
              "type": "string",
              "maxLength": 120
            },
            "preferredName": {
              "type": "string",
              "maxLength": 120
            },
            "dateOfBirth": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "studentNumber": {
              "type": "string",
              "maxLength": 40
            },
            "address": {
              "type": "string",
              "maxLength": 400
            },
            "phone": {
              "type": "string",
              "maxLength": 40
            },
            "email": {
              "type": "string",
              "maxLength": 254
            },
            "homeLanguages": {
              "type": "array",
              "items": {
                "type": "string",
                "maxLength": 60
              },
              "maxItems": 20
            },
            "emergencyContacts": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "name": {
                    "type": "string",
                    "maxLength": 120
                  },
                  "phone": {
                    "type": "string",
                    "maxLength": 40
                  },
                  "relationship": {
                    "type": "string",
                    "maxLength": 60
                  }
                },
                "required": [
                  "name",
                  "phone"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            },
            "notes": {
              "type": "string",
              "maxLength": 4000
            }
          },
          "additionalProperties": false
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "value",
        "revision"
      ],
      "additionalProperties": false
    },
    "accommodations": {
      "type": "object",
      "properties": {
        "value": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
              },
              "kind": {
                "enum": [
                  "extra_time",
                  "larger_text",
                  "reader",
                  "scribe",
                  "separate_room",
                  "rest_breaks",
                  "assistive_technology",
                  "alternative_format",
                  "other"
                ]
              },
              "extraTimePercent": {
                "type": "integer",
                "minimum": 5,
                "maximum": 200
              },
              "textScalePercent": {
                "type": "integer",
                "minimum": 110,
                "maximum": 400
              },
              "breakMinutesPerHour": {
                "type": "integer",
                "minimum": 1,
                "maximum": 30
              },
              "tool": {
                "type": "string",
                "maxLength": 120
              },
              "description": {
                "type": "string",
                "maxLength": 2000
              },
              "appliesTo": {
                "type": "array",
                "items": {
                  "enum": [
                    "exams",
                    "classwork"
                  ]
                },
                "maxItems": 2
              },
              "alters": {
                "type": "array",
                "items": {
                  "enum": [
                    "reading",
                    "writing",
                    "spelling",
                    "calculation",
                    "speaking",
                    "listening",
                    "speed"
                  ]
                },
                "maxItems": 7
              },
              "from": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
              },
              "until": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
              },
              "basis": {
                "type": "string",
                "maxLength": 2000
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "value",
        "revision"
      ],
      "additionalProperties": false
    },
    "plan": {
      "type": "object",
      "properties": {
        "value": {
          "type": "object",
          "properties": {
            "kind": {
              "enum": [
                "learning_support",
                "iep",
                "behaviour",
                "health",
                "language",
                "other"
              ]
            },
            "needs": {
              "type": "string",
              "maxLength": 2000
            },
            "goals": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "text": {
                    "type": "string",
                    "maxLength": 2000
                  },
                  "by": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                  }
                },
                "required": [
                  "text"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            },
            "strategies": {
              "type": "array",
              "items": {
                "type": "string",
                "maxLength": 2000
              },
              "maxItems": 20
            },
            "reviewOn": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "contact": {
              "type": "string",
              "maxLength": 120
            }
          },
          "required": [
            "kind",
            "needs"
          ],
          "additionalProperties": false
        },
        "audience": {
          "enum": [
            "support",
            "teachers"
          ]
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "value",
        "audience",
        "revision"
      ],
      "additionalProperties": false
    },
    "guardians": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^gl_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "guardianId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "relationship": {
            "enum": [
              "parent",
              "legal_guardian",
              "carer",
              "grandparent",
              "sibling",
              "other"
            ]
          },
          "responsibility": {
            "type": "boolean"
          },
          "receivesReports": {
            "type": "boolean"
          },
          "emergency": {
            "type": "boolean"
          },
          "priority": {
            "type": "integer",
            "minimum": 1,
            "maximum": 9
          },
          "contact": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120,
                "pattern": "\\S"
              },
              "phone": {
                "type": "string",
                "maxLength": 40
              },
              "email": {
                "type": "string",
                "maxLength": 254
              },
              "address": {
                "type": "string",
                "maxLength": 400
              }
            },
            "required": [
              "name"
            ],
            "additionalProperties": false
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "learnerId",
          "relationship",
          "responsibility",
          "receivesReports",
          "emergency",
          "priority",
          "contact",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "enrolments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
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
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "state": {
            "enum": [
              "active",
              "suspended",
              "withdrawn",
              "graduated",
              "transferred",
              "moved",
              "dropped",
              "archived"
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
          "suspendedUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "applicationId": {
            "type": "string",
            "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
          },
          "previousId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "allowed": {
            "type": "array",
            "items": {
              "enum": [
                "suspend",
                "resume",
                "withdraw",
                "graduate",
                "transfer",
                "change_section",
                "archive"
              ]
            }
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "personId",
          "role",
          "state",
          "from",
          "allowed",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "readable": {
      "type": "array",
      "items": {
        "enum": [
          "details",
          "accommodations",
          "plan",
          "guardians"
        ]
      }
    },
    "writable": {
      "type": "array",
      "items": {
        "enum": [
          "details",
          "accommodations",
          "plan",
          "guardians"
        ]
      }
    }
  },
  "required": [
    "tenantId",
    "personId",
    "readable",
    "writable"
  ],
  "additionalProperties": false
}
```

Example (teacher): Maria’s record

```json
{"tenantId":"tn_abc123","personId":"p_maria"}
```

## `enrol.get_registration_settings`

The settings of registration kept for the institution, its programmes and sections (enrolment.window, enrolment.capacity_policy, enrolment.overbook_percent), each with its level, target and lock, and what holds for the institution as a whole. The office.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/get-registration-settings` |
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
    "settings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "enum": [
              "enrolment.window",
              "enrolment.capacity_policy",
              "enrolment.overbook_percent"
            ]
          },
          "level": {
            "enum": [
              "tenant",
              "programme",
              "section"
            ]
          },
          "target": {
            "type": "string"
          },
          "value": {
            "description": "the value, as the setting’s own schema in the settings registry takes it (null: taken away)"
          },
          "lock": {
            "type": "boolean"
          },
          "setAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "key",
          "level",
          "target",
          "value",
          "lock",
          "setAt"
        ],
        "additionalProperties": false
      }
    },
    "effective": {
      "type": "object",
      "properties": {
        "window": {
          "type": "object",
          "properties": {
            "opens": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "closes": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "dropUntil": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            }
          },
          "required": [
            "opens",
            "closes"
          ],
          "additionalProperties": false
        },
        "policy": {
          "enum": [
            "hard",
            "waitlist",
            "overbook_percent"
          ]
        },
        "overbookPercent": {
          "type": "number"
        }
      },
      "required": [
        "policy",
        "overbookPercent"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "settings",
    "effective"
  ],
  "additionalProperties": false
}
```

Example (admin): When registration opens

```json
{"tenantId":"tn_abc123"}
```

## `enrol.graduate`

Graduate a learner: the enrolment ends as completed, with a reason (resume a suspended one first).

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/graduate` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `StudentGraduated`, `WaitlistPromoted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
    "reason",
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
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "change": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
        },
        "enrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "enrol",
            "drop",
            "suspend",
            "resume",
            "withdraw",
            "graduate",
            "transfer",
            "change_section",
            "archive"
          ]
        },
        "fromState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "toState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "fromClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "toClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "nextEnrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "destination": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "changedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "changedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "enrolmentId",
        "action",
        "toState",
        "changedBy",
        "changedAt"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "enrolment",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): Finished year 6

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1,"reason":"Completed primary school"}
```

## `enrol.link_guardian`

Link a guardian to a learner’s record: their contact (sealed), relationship, parental responsibility, whether they receive reports and are an emergency contact, and the order to call them. With guardianId (a member of the tenant) they also get the relation guardian_of. With linkId, a change at its revision. The office, or a role in the learner’s unit.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/link-guardian` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `GuardianLinked` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
      "maxLength": 200
    },
    "linkId": {
      "type": "string",
      "pattern": "^gl_[A-Za-z0-9_-]{6,64}$"
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "contact": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120,
          "pattern": "\\S"
        },
        "phone": {
          "type": "string",
          "maxLength": 40
        },
        "email": {
          "type": "string",
          "maxLength": 254
        },
        "address": {
          "type": "string",
          "maxLength": 400
        }
      },
      "required": [
        "name"
      ],
      "additionalProperties": false
    },
    "relationship": {
      "enum": [
        "parent",
        "legal_guardian",
        "carer",
        "grandparent",
        "sibling",
        "other"
      ]
    },
    "responsibility": {
      "type": "boolean"
    },
    "receivesReports": {
      "type": "boolean"
    },
    "emergency": {
      "type": "boolean"
    },
    "priority": {
      "type": "integer",
      "minimum": 1,
      "maximum": 9
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "learnerId",
    "contact",
    "relationship"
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
      "pattern": "^gl_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "relationship": {
      "enum": [
        "parent",
        "legal_guardian",
        "carer",
        "grandparent",
        "sibling",
        "other"
      ]
    },
    "responsibility": {
      "type": "boolean"
    },
    "receivesReports": {
      "type": "boolean"
    },
    "emergency": {
      "type": "boolean"
    },
    "priority": {
      "type": "integer",
      "minimum": 1,
      "maximum": 9
    },
    "contact": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120,
          "pattern": "\\S"
        },
        "phone": {
          "type": "string",
          "maxLength": 40
        },
        "email": {
          "type": "string",
          "maxLength": 254
        },
        "address": {
          "type": "string",
          "maxLength": 400
        }
      },
      "required": [
        "name"
      ],
      "additionalProperties": false
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "learnerId",
    "relationship",
    "responsibility",
    "receivesReports",
    "emergency",
    "priority",
    "contact",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Maria’s mother

```json
{"tenantId":"tn_abc123","learnerId":"p_maria","guardianId":"p_eleni","contact":{"name":"Eleni P.","phone":"+30 210 000 0000"},"relationship":"parent"}
```

## `enrol.list_applications`

Applications, filtered by intake and status (submitted, waitlisted, offered, enrolled, declined, lapsed), oldest first, each waitlisted one with its place in the line. The office and roles in the unit see those they may decide; a family sees its own (mine), with the offer’s code once a place is offered. Also by kind (admission or registration) and by term (termId: the requests for that term’s sections only).

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/list-applications` |
| MCP | — |
| Scopes | `enrol:read` |
| Emits | — |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid`, `state.not_found` |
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
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "submitted",
        "waitlisted",
        "offered",
        "enrolled",
        "declined",
        "lapsed"
      ]
    },
    "mine": {
      "type": "boolean"
    },
    "kind": {
      "enum": [
        "admission",
        "registration"
      ]
    },
    "termId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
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
    "applications": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "intakeId": {
            "type": "string",
            "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "admission",
              "registration"
            ]
          },
          "applicantId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "status": {
            "enum": [
              "submitted",
              "waitlisted",
              "offered",
              "enrolled",
              "declined",
              "lapsed"
            ]
          },
          "details": {
            "type": "object",
            "properties": {
              "learner": {
                "type": "object",
                "properties": {
                  "name": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 120,
                    "pattern": "\\S"
                  },
                  "dateOfBirth": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                  },
                  "currentSchool": {
                    "type": "string",
                    "maxLength": 120
                  }
                },
                "required": [
                  "name"
                ],
                "additionalProperties": false
              },
              "guardian": {
                "type": "object",
                "properties": {
                  "name": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 120,
                    "pattern": "\\S"
                  },
                  "relationship": {
                    "enum": [
                      "parent",
                      "legal_guardian",
                      "carer",
                      "grandparent",
                      "sibling",
                      "other"
                    ]
                  },
                  "phone": {
                    "type": "string",
                    "maxLength": 40
                  },
                  "email": {
                    "type": "string",
                    "maxLength": 254
                  }
                },
                "required": [
                  "name",
                  "relationship"
                ],
                "additionalProperties": false
              },
              "notes": {
                "type": "string",
                "maxLength": 4000
              }
            },
            "required": [
              "learner",
              "guardian"
            ],
            "additionalProperties": false
          },
          "submittedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "waitlistPosition": {
            "type": "integer",
            "minimum": 1
          },
          "decidedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "decidedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "reason": {
            "type": "string"
          },
          "offer": {
            "type": "object",
            "properties": {
              "code": {
                "type": "string",
                "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
              },
              "path": {
                "type": "string"
              },
              "expiresAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "code",
              "path"
            ],
            "additionalProperties": false
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "enrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "intakeId",
          "applicantId",
          "status",
          "submittedAt",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "applications"
  ],
  "additionalProperties": false
}
```

Example (admin): The waitlist of year 1

```json
{"tenantId":"tn_abc123","intakeId":"in_abc123","status":"waitlisted"}
```

## `enrol.list_courses`

The institution’s course catalogue, by code: each course’s credits, prerequisites and the classes offered as its sections. Any member.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/list-courses` |
| MCP | `noema_enrol_list_courses` |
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
    "courses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
          },
          "title": {
            "type": "string"
          },
          "ects": {
            "type": "number"
          },
          "prerequisites": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "components": {
            "type": "array",
            "items": {
              "enum": [
                "lecture",
                "tutorial",
                "lab",
                "seminar",
                "project",
                "fieldwork",
                "coursework",
                "exam",
                "thesis"
              ]
            }
          },
          "status": {
            "enum": [
              "active",
              "retired"
            ]
          },
          "sections": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "code",
          "title",
          "ects",
          "prerequisites",
          "components",
          "status",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "courses"
  ],
  "additionalProperties": false
}
```

Example (learner): The catalogue

```json
{"tenantId":"tn_abc123"}
```

## `enrol.list_intakes`

The intakes of a tenant: every one, with places taken, free and waiting, for its members; the open ones (name and target only) for anyone signed in, so a family can see where to apply.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/list-intakes` |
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "intakes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "name": {
            "type": "string"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "places": {
            "type": "integer",
            "minimum": 0
          },
          "taken": {
            "type": "integer",
            "minimum": 0
          },
          "free": {
            "type": "integer",
            "minimum": 0
          },
          "waiting": {
            "type": "integer",
            "minimum": 0
          },
          "open": {
            "type": "boolean"
          },
          "offerDays": {
            "type": "integer",
            "minimum": 1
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
          "places",
          "open",
          "offerDays",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "intakes"
  ],
  "additionalProperties": false
}
```

Example (guardian): Where can we apply?

```json
{"tenantId":"tn_abc123"}
```

## `enrol.list_programmes`

The institution’s programmes of study, by code, with their credits, term limit and courses. Any member.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/list-programmes` |
| MCP | `noema_enrol_list_programmes` |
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
    "programmes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
          },
          "name": {
            "type": "string"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "ects": {
            "type": "number"
          },
          "maxTermEcts": {
            "type": "number"
          },
          "courses": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "courseId": {
                  "type": "string",
                  "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                },
                "kind": {
                  "enum": [
                    "compulsory",
                    "elective"
                  ]
                },
                "semester": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 24
                },
                "group": {
                  "type": "string",
                  "pattern": "^[a-z0-9][a-z0-9_-]{0,31}$"
                }
              },
              "required": [
                "courseId",
                "kind"
              ],
              "additionalProperties": false
            }
          },
          "groups": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[a-z0-9][a-z0-9_-]{0,31}$"
                },
                "name": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200,
                  "pattern": "\\S"
                },
                "minEcts": {
                  "type": "number",
                  "minimum": 0,
                  "maximum": 720
                },
                "maxEcts": {
                  "type": "number",
                  "minimum": 0,
                  "maximum": 720
                }
              },
              "required": [
                "key",
                "name"
              ],
              "additionalProperties": false
            }
          },
          "status": {
            "enum": [
              "active",
              "retired"
            ]
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "code",
          "name",
          "ects",
          "maxTermEcts",
          "courses",
          "groups",
          "status",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "programmes"
  ],
  "additionalProperties": false
}
```

Example (admin): Our programmes

```json
{"tenantId":"tn_abc123"}
```

## `enrol.list_registrations`

Who registered for the sections (of a term, or all) and who waits: per learner, the sections they are registered in and their ECTS for the term with their limit, and the sections they wait for (with their place in line). The office. A page of 100 learners at a time, by person id after the cursor (after; next while more), with each learner's problems (over the ECTS limit, waiting, two sections at the same time; with a term, also a programme's learner with no course in it), how many learners there are and how many have a problem; only those with a problem (problems), or only one section's people (classId), when asked.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/list-registrations` |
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
    },
    "termId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "problems": {
      "type": "boolean"
    },
    "after": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "learners": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "programmeIds": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "ects": {
            "type": "number"
          },
          "limit": {
            "type": "number"
          },
          "sections": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "courseId": {
                  "type": "string",
                  "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                },
                "enrolmentId": {
                  "type": "string",
                  "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
                }
              },
              "required": [
                "classId",
                "courseId",
                "enrolmentId"
              ],
              "additionalProperties": false
            }
          },
          "waiting": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "courseId": {
                  "type": "string",
                  "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                },
                "applicationId": {
                  "type": "string",
                  "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
                },
                "position": {
                  "type": "integer",
                  "minimum": 1
                },
                "since": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "classId",
                "courseId",
                "applicationId",
                "position",
                "since"
              ],
              "additionalProperties": false
            }
          },
          "problems": {
            "type": "array",
            "items": {
              "enum": [
                "over",
                "waiting",
                "none",
                "clash"
              ]
            }
          }
        },
        "required": [
          "personId",
          "programmeIds",
          "ects",
          "limit",
          "sections",
          "waiting",
          "problems"
        ],
        "additionalProperties": false
      }
    },
    "total": {
      "type": "integer",
      "minimum": 0
    },
    "withProblems": {
      "type": "integer",
      "minimum": 0
    },
    "next": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "learners",
    "total",
    "withProblems"
  ],
  "additionalProperties": false
}
```

Example (admin): Registrations this term

```json
{"tenantId":"tn_abc123","termId":"tm_2027s"}
```

## `enrol.list_sections`

The sections offered (of a term, or of a course, or all): each with its course, term, the class’s title, its weekly slots and who teaches it, its places and the seats taken and free (a seat someone waits for is not free), and its capacity policy; the office also reads how many wait. What a member reads to choose a section (docs/adr/103). Any member.

| | |
|---|---|
| Kind | query |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `GET /v1/enrol/list-sections` |
| MCP | `noema_enrol_list_sections` |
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
    },
    "termId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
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
    "sections": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "termId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "title": {
            "type": "string"
          },
          "slots": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "weekday": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 7
                },
                "starts": {
                  "type": "string"
                },
                "ends": {
                  "type": "string"
                }
              },
              "required": [
                "weekday",
                "starts",
                "ends"
              ],
              "additionalProperties": false
            }
          },
          "teacherIds": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "places": {
            "type": "integer",
            "minimum": 0
          },
          "taken": {
            "type": "integer",
            "minimum": 0
          },
          "free": {
            "type": "integer",
            "minimum": 0
          },
          "waiting": {
            "type": "integer",
            "minimum": 0
          },
          "policy": {
            "enum": [
              "hard",
              "waitlist",
              "overbook_percent"
            ]
          }
        },
        "required": [
          "classId",
          "courseId",
          "title",
          "slots",
          "teacherIds",
          "places",
          "taken",
          "free",
          "policy"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "sections"
  ],
  "additionalProperties": false
}
```

Example (learner): This term’s sections

```json
{"tenantId":"tn_abc123","termId":"tm_2027s"}
```

## `enrol.offer_section`

Offer a class as a section of a course, for a term of the calendar, with its places (an intake of the enrolment office: it counts the running enrolments and open offers, and keeps the waitlist), or change the places, term or course from the revision read. The office, or a role that manages enrolments where the class counts.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/offer-section` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `SectionOffered` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    },
    "places": {
      "type": "integer",
      "minimum": 0,
      "maximum": 10000
    },
    "termId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "offerDays": {
      "type": "integer",
      "minimum": 1,
      "maximum": 60
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "classId",
    "courseId",
    "places"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    },
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    },
    "termId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "places": {
      "type": "integer",
      "minimum": 0
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "classId",
    "courseId",
    "intakeId",
    "places",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Section A of Linear algebra, 40 seats

```json
{"tenantId":"tn_abc123","classId":"cl_la2027a","courseId":"co_math201","places":40}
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

## `enrol.promote_from_waitlist`

Offer the free places of an intake to the first on its waitlist, in order (offers that ran out lapse first and free their place). The same happens by itself when a place frees up (a withdrawal, a graduation, a transfer, more places); this asks for it now.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/promote-from-waitlist` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `WaitlistPromoted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid`, `state.not_found` |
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
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "intakeId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "lapsed": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "free": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "intakeId",
    "offered",
    "lapsed",
    "free"
  ],
  "additionalProperties": false
}
```

Example (admin): Fill the free places of year 1

```json
{"tenantId":"tn_abc123","intakeId":"in_abc123"}
```

## `enrol.resume`

Resume a suspended enrolment, with a reason.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/resume` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentChanged` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
    "reason",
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
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "change": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
        },
        "enrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "enrol",
            "drop",
            "suspend",
            "resume",
            "withdraw",
            "graduate",
            "transfer",
            "change_section",
            "archive"
          ]
        },
        "fromState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "toState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "fromClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "toClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "nextEnrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "destination": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "changedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "changedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "enrolmentId",
        "action",
        "toState",
        "changedBy",
        "changedAt"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "enrolment",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): Back at school

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1,"reason":"Recovered"}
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

## `enrol.set_accommodation`

Add, change or remove one accommodation of a learner’s record at the revision of its accommodations (0 for the first): without an id a new one; with the id of one kept, its new form; remove: the id to take away. Structured as an exam applies it (S1-ASM): extra time in percent, text size, rest breaks, a reader, a scribe, a separate room… with where it applies and what of the measured skill it may change. Support staff (record.support) or a manager. Sealed like the rest of the record.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/set-accommodation` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `AccommodationChanged` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "accommodation": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "extra_time",
            "larger_text",
            "reader",
            "scribe",
            "separate_room",
            "rest_breaks",
            "assistive_technology",
            "alternative_format",
            "other"
          ]
        },
        "extraTimePercent": {
          "type": "integer",
          "minimum": 5,
          "maximum": 200
        },
        "textScalePercent": {
          "type": "integer",
          "minimum": 110,
          "maximum": 400
        },
        "breakMinutesPerHour": {
          "type": "integer",
          "minimum": 1,
          "maximum": 30
        },
        "tool": {
          "type": "string",
          "maxLength": 120
        },
        "description": {
          "type": "string",
          "maxLength": 2000
        },
        "appliesTo": {
          "type": "array",
          "items": {
            "enum": [
              "exams",
              "classwork"
            ]
          },
          "maxItems": 2
        },
        "alters": {
          "type": "array",
          "items": {
            "enum": [
              "reading",
              "writing",
              "spelling",
              "calculation",
              "speaking",
              "listening",
              "speed"
            ]
          },
          "maxItems": 7
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "until": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "basis": {
          "type": "string",
          "maxLength": 2000
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "remove": {
      "type": "string",
      "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "personId",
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
    "record": {
      "type": "object",
      "properties": {
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "details": {
          "type": "object",
          "properties": {
            "value": {
              "type": "object",
              "properties": {
                "legalName": {
                  "type": "string",
                  "maxLength": 120
                },
                "preferredName": {
                  "type": "string",
                  "maxLength": 120
                },
                "dateOfBirth": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                },
                "studentNumber": {
                  "type": "string",
                  "maxLength": 40
                },
                "address": {
                  "type": "string",
                  "maxLength": 400
                },
                "phone": {
                  "type": "string",
                  "maxLength": 40
                },
                "email": {
                  "type": "string",
                  "maxLength": 254
                },
                "homeLanguages": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "maxLength": 60
                  },
                  "maxItems": 20
                },
                "emergencyContacts": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "name": {
                        "type": "string",
                        "maxLength": 120
                      },
                      "phone": {
                        "type": "string",
                        "maxLength": 40
                      },
                      "relationship": {
                        "type": "string",
                        "maxLength": 60
                      }
                    },
                    "required": [
                      "name",
                      "phone"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 20
                },
                "notes": {
                  "type": "string",
                  "maxLength": 4000
                }
              },
              "additionalProperties": false
            },
            "revision": {
              "type": "integer",
              "minimum": 1
            },
            "updatedAt": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            }
          },
          "required": [
            "value",
            "revision"
          ],
          "additionalProperties": false
        },
        "accommodations": {
          "type": "object",
          "properties": {
            "value": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "id": {
                    "type": "string",
                    "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
                  },
                  "kind": {
                    "enum": [
                      "extra_time",
                      "larger_text",
                      "reader",
                      "scribe",
                      "separate_room",
                      "rest_breaks",
                      "assistive_technology",
                      "alternative_format",
                      "other"
                    ]
                  },
                  "extraTimePercent": {
                    "type": "integer",
                    "minimum": 5,
                    "maximum": 200
                  },
                  "textScalePercent": {
                    "type": "integer",
                    "minimum": 110,
                    "maximum": 400
                  },
                  "breakMinutesPerHour": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 30
                  },
                  "tool": {
                    "type": "string",
                    "maxLength": 120
                  },
                  "description": {
                    "type": "string",
                    "maxLength": 2000
                  },
                  "appliesTo": {
                    "type": "array",
                    "items": {
                      "enum": [
                        "exams",
                        "classwork"
                      ]
                    },
                    "maxItems": 2
                  },
                  "alters": {
                    "type": "array",
                    "items": {
                      "enum": [
                        "reading",
                        "writing",
                        "spelling",
                        "calculation",
                        "speaking",
                        "listening",
                        "speed"
                      ]
                    },
                    "maxItems": 7
                  },
                  "from": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                  },
                  "until": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                  },
                  "basis": {
                    "type": "string",
                    "maxLength": 2000
                  }
                },
                "required": [
                  "kind"
                ],
                "additionalProperties": false
              }
            },
            "revision": {
              "type": "integer",
              "minimum": 1
            },
            "updatedAt": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            }
          },
          "required": [
            "value",
            "revision"
          ],
          "additionalProperties": false
        },
        "plan": {
          "type": "object",
          "properties": {
            "value": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "learning_support",
                    "iep",
                    "behaviour",
                    "health",
                    "language",
                    "other"
                  ]
                },
                "needs": {
                  "type": "string",
                  "maxLength": 2000
                },
                "goals": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "text": {
                        "type": "string",
                        "maxLength": 2000
                      },
                      "by": {
                        "type": "string",
                        "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                      }
                    },
                    "required": [
                      "text"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 20
                },
                "strategies": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "maxLength": 2000
                  },
                  "maxItems": 20
                },
                "reviewOn": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                },
                "contact": {
                  "type": "string",
                  "maxLength": 120
                }
              },
              "required": [
                "kind",
                "needs"
              ],
              "additionalProperties": false
            },
            "audience": {
              "enum": [
                "support",
                "teachers"
              ]
            },
            "revision": {
              "type": "integer",
              "minimum": 1
            },
            "updatedAt": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            }
          },
          "required": [
            "value",
            "audience",
            "revision"
          ],
          "additionalProperties": false
        },
        "guardians": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^gl_[A-Za-z0-9_-]{6,64}$"
              },
              "learnerId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "guardianId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "relationship": {
                "enum": [
                  "parent",
                  "legal_guardian",
                  "carer",
                  "grandparent",
                  "sibling",
                  "other"
                ]
              },
              "responsibility": {
                "type": "boolean"
              },
              "receivesReports": {
                "type": "boolean"
              },
              "emergency": {
                "type": "boolean"
              },
              "priority": {
                "type": "integer",
                "minimum": 1,
                "maximum": 9
              },
              "contact": {
                "type": "object",
                "properties": {
                  "name": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 120,
                    "pattern": "\\S"
                  },
                  "phone": {
                    "type": "string",
                    "maxLength": 40
                  },
                  "email": {
                    "type": "string",
                    "maxLength": 254
                  },
                  "address": {
                    "type": "string",
                    "maxLength": 400
                  }
                },
                "required": [
                  "name"
                ],
                "additionalProperties": false
              },
              "revision": {
                "type": "integer",
                "minimum": 1
              }
            },
            "required": [
              "id",
              "learnerId",
              "relationship",
              "responsibility",
              "receivesReports",
              "emergency",
              "priority",
              "contact",
              "revision"
            ],
            "additionalProperties": false
          }
        },
        "enrolments": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
              },
              "tenantId": {
                "type": "string",
                "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
              },
              "personId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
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
              "unitId": {
                "type": "string",
                "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
              },
              "state": {
                "enum": [
                  "active",
                  "suspended",
                  "withdrawn",
                  "graduated",
                  "transferred",
                  "moved",
                  "dropped",
                  "archived"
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
              "suspendedUntil": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "applicationId": {
                "type": "string",
                "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
              },
              "previousId": {
                "type": "string",
                "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
              },
              "allowed": {
                "type": "array",
                "items": {
                  "enum": [
                    "suspend",
                    "resume",
                    "withdraw",
                    "graduate",
                    "transfer",
                    "change_section",
                    "archive"
                  ]
                }
              },
              "revision": {
                "type": "integer",
                "minimum": 1
              }
            },
            "required": [
              "id",
              "tenantId",
              "personId",
              "role",
              "state",
              "from",
              "allowed",
              "revision"
            ],
            "additionalProperties": false
          }
        },
        "readable": {
          "type": "array",
          "items": {
            "enum": [
              "details",
              "accommodations",
              "plan",
              "guardians"
            ]
          }
        },
        "writable": {
          "type": "array",
          "items": {
            "enum": [
              "details",
              "accommodations",
              "plan",
              "guardians"
            ]
          }
        }
      },
      "required": [
        "tenantId",
        "personId",
        "readable",
        "writable"
      ],
      "additionalProperties": false
    },
    "accommodationId": {
      "type": "string",
      "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
    },
    "change": {
      "enum": [
        "added",
        "changed",
        "removed"
      ]
    }
  },
  "required": [
    "record",
    "accommodationId",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): A quarter more time in exams

```json
{"tenantId":"tn_abc123","personId":"p_maria","accommodation":{"kind":"extra_time","extraTimePercent":25,"appliesTo":["exams"],"basis":"Report of 2026-11-02"},"revision":0}
```

## `enrol.set_intake`

Open, change or close an intake: the places a class or a unit (a year group, a section) offers, whether families may apply to it, and how many days an offered place waits. The office, or a role in the unit that allows managing enrolments. Without intakeId a new one; with it, the change at its revision. More places offer them to the waitlist at once.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/set-intake` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `IntakeSet`, `WaitlistPromoted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "places": {
      "type": "integer",
      "minimum": 0,
      "maximum": 10000
    },
    "open": {
      "type": "boolean"
    },
    "offerDays": {
      "type": "integer",
      "minimum": 1,
      "maximum": 60
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "places",
    "open"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "intake": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "places": {
          "type": "integer",
          "minimum": 0
        },
        "taken": {
          "type": "integer",
          "minimum": 0
        },
        "free": {
          "type": "integer",
          "minimum": 0
        },
        "waiting": {
          "type": "integer",
          "minimum": 0
        },
        "open": {
          "type": "boolean"
        },
        "offerDays": {
          "type": "integer",
          "minimum": 1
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
        "places",
        "open",
        "offerDays",
        "revision"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "intake"
  ],
  "additionalProperties": false
}
```

Example (admin): Twenty-five places in year 1, open to applications

```json
{"tenantId":"tn_abc123","name":"Year 1, 2027","unitId":"ou_abc123","places":25,"open":true}
```

## `enrol.set_registration_setting`

Set a setting of registration for the institution, a programme or a section: enrolment.window (the days registration is open, both included, in the institution’s time zone, and the last day to drop; none set: registration is closed), enrolment.capacity_policy (a full section refuses: hard; puts the learner on its waitlist: waitlist; or takes more first: overbook_percent) or enrolment.overbook_percent. A value null takes it away; a lock binds the levels below. The narrowest level set wins, as the settings registry resolves it. The office.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/set-registration-setting` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `RegistrationSettingSet` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "key": {
      "enum": [
        "enrolment.window",
        "enrolment.capacity_policy",
        "enrolment.overbook_percent"
      ]
    },
    "level": {
      "enum": [
        "tenant",
        "programme",
        "section"
      ]
    },
    "target": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "value": {
      "description": "the value, as the setting’s own schema in the settings registry takes it (null: taken away)"
    },
    "lock": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "key",
    "level",
    "value"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "key": {
      "enum": [
        "enrolment.window",
        "enrolment.capacity_policy",
        "enrolment.overbook_percent"
      ]
    },
    "level": {
      "type": "string"
    },
    "target": {
      "type": "string"
    },
    "value": {
      "description": "the value, as the setting’s own schema in the settings registry takes it (null: taken away)"
    },
    "lock": {
      "type": "boolean"
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "key",
    "level",
    "target",
    "value",
    "lock",
    "setAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Registration for the autumn term

```json
{"tenantId":"tn_abc123","key":"enrolment.window","level":"tenant","value":{"opens":"2027-09-01","closes":"2027-09-14","dropUntil":"2027-09-28"}}
```

## `enrol.submit_application`

A family applies online for a place in an open intake: the learner (name, date of birth, current school), the guardian (name, relationship, phone or email) and notes. Anyone signed in; they need not belong to the tenant. The details are sealed and read only by the family and the office.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/submit-application` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `ApplicationSubmitted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found` |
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
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    },
    "details": {
      "type": "object",
      "properties": {
        "learner": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120,
              "pattern": "\\S"
            },
            "dateOfBirth": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "currentSchool": {
              "type": "string",
              "maxLength": 120
            }
          },
          "required": [
            "name"
          ],
          "additionalProperties": false
        },
        "guardian": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120,
              "pattern": "\\S"
            },
            "relationship": {
              "enum": [
                "parent",
                "legal_guardian",
                "carer",
                "grandparent",
                "sibling",
                "other"
              ]
            },
            "phone": {
              "type": "string",
              "maxLength": 40
            },
            "email": {
              "type": "string",
              "maxLength": 254
            }
          },
          "required": [
            "name",
            "relationship"
          ],
          "additionalProperties": false
        },
        "notes": {
          "type": "string",
          "maxLength": 4000
        }
      },
      "required": [
        "learner",
        "guardian"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "intakeId",
    "details"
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
      "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "intakeId": {
      "type": "string",
      "pattern": "^in_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "admission",
        "registration"
      ]
    },
    "applicantId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "submitted",
        "waitlisted",
        "offered",
        "enrolled",
        "declined",
        "lapsed"
      ]
    },
    "details": {
      "type": "object",
      "properties": {
        "learner": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120,
              "pattern": "\\S"
            },
            "dateOfBirth": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "currentSchool": {
              "type": "string",
              "maxLength": 120
            }
          },
          "required": [
            "name"
          ],
          "additionalProperties": false
        },
        "guardian": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120,
              "pattern": "\\S"
            },
            "relationship": {
              "enum": [
                "parent",
                "legal_guardian",
                "carer",
                "grandparent",
                "sibling",
                "other"
              ]
            },
            "phone": {
              "type": "string",
              "maxLength": 40
            },
            "email": {
              "type": "string",
              "maxLength": 254
            }
          },
          "required": [
            "name",
            "relationship"
          ],
          "additionalProperties": false
        },
        "notes": {
          "type": "string",
          "maxLength": 4000
        }
      },
      "required": [
        "learner",
        "guardian"
      ],
      "additionalProperties": false
    },
    "submittedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "waitlistPosition": {
      "type": "integer",
      "minimum": 1
    },
    "decidedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "decidedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "reason": {
      "type": "string"
    },
    "offer": {
      "type": "object",
      "properties": {
        "code": {
          "type": "string",
          "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
        },
        "path": {
          "type": "string"
        },
        "expiresAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "code",
        "path"
      ],
      "additionalProperties": false
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "intakeId",
    "applicantId",
    "status",
    "submittedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (guardian): Apply for Maria

```json
{"tenantId":"tn_abc123","intakeId":"in_abc123","details":{"learner":{"name":"Maria P.","dateOfBirth":"2020-03-14"},"guardian":{"name":"Eleni P.","relationship":"parent","email":"eleni@example.org"}}}
```

## `enrol.suspend`

Suspend a learner’s enrolment for a while (until, when known), with a reason; they stay on the roster. Only an active one.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/suspend` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentSuspended` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "until": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
    "reason",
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
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "change": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
        },
        "enrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "enrol",
            "drop",
            "suspend",
            "resume",
            "withdraw",
            "graduate",
            "transfer",
            "change_section",
            "archive"
          ]
        },
        "fromState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "toState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "fromClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "toClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "nextEnrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "destination": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "changedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "changedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "enrolmentId",
        "action",
        "toState",
        "changedBy",
        "changedAt"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "enrolment",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): Suspend for two weeks

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1,"reason":"Hospital stay","until":"2027-02-01T00:00:00Z"}
```

## `enrol.transfer`

Transfer a learner, with a reason: to a class in another part of the school (toClassId; a new enrolment continues this one, and the caller may manage enrolments there too), or out to another school (destination; the enrolment ends).

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/transfer` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentTransferred`, `WaitlistPromoted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "toClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "destination": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
    "reason",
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
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "change": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
        },
        "enrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "enrol",
            "drop",
            "suspend",
            "resume",
            "withdraw",
            "graduate",
            "transfer",
            "change_section",
            "archive"
          ]
        },
        "fromState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "toState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "fromClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "toClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "nextEnrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "destination": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "changedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "changedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "enrolmentId",
        "action",
        "toState",
        "changedBy",
        "changedAt"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "enrolment",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): To the upper school

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1,"reason":"Moves up","toClassId":"cl_abc123"}
```

## `enrol.update_record`

Change one part of a learner’s record at its revision (0 for a new one): the details (the office), the accommodations (support staff: structured, so an exam applies them — extra time in percent, text size, a reader, a scribe — each with what of the measured skill it may change) or the individual plan (support staff; audience support, or teachers to share it with the learner’s teachers).

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/update-record` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `StudentRecordUpdated` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "part": {
      "enum": [
        "details",
        "accommodations",
        "plan"
      ]
    },
    "details": {
      "type": "object",
      "properties": {
        "legalName": {
          "type": "string",
          "maxLength": 120
        },
        "preferredName": {
          "type": "string",
          "maxLength": 120
        },
        "dateOfBirth": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "studentNumber": {
          "type": "string",
          "maxLength": 40
        },
        "address": {
          "type": "string",
          "maxLength": 400
        },
        "phone": {
          "type": "string",
          "maxLength": 40
        },
        "email": {
          "type": "string",
          "maxLength": 254
        },
        "homeLanguages": {
          "type": "array",
          "items": {
            "type": "string",
            "maxLength": 60
          },
          "maxItems": 20
        },
        "emergencyContacts": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "maxLength": 120
              },
              "phone": {
                "type": "string",
                "maxLength": 40
              },
              "relationship": {
                "type": "string",
                "maxLength": 60
              }
            },
            "required": [
              "name",
              "phone"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "notes": {
          "type": "string",
          "maxLength": 4000
        }
      },
      "additionalProperties": false
    },
    "accommodations": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "extra_time",
              "larger_text",
              "reader",
              "scribe",
              "separate_room",
              "rest_breaks",
              "assistive_technology",
              "alternative_format",
              "other"
            ]
          },
          "extraTimePercent": {
            "type": "integer",
            "minimum": 5,
            "maximum": 200
          },
          "textScalePercent": {
            "type": "integer",
            "minimum": 110,
            "maximum": 400
          },
          "breakMinutesPerHour": {
            "type": "integer",
            "minimum": 1,
            "maximum": 30
          },
          "tool": {
            "type": "string",
            "maxLength": 120
          },
          "description": {
            "type": "string",
            "maxLength": 2000
          },
          "appliesTo": {
            "type": "array",
            "items": {
              "enum": [
                "exams",
                "classwork"
              ]
            },
            "maxItems": 2
          },
          "alters": {
            "type": "array",
            "items": {
              "enum": [
                "reading",
                "writing",
                "spelling",
                "calculation",
                "speaking",
                "listening",
                "speed"
              ]
            },
            "maxItems": 7
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "until": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "basis": {
            "type": "string",
            "maxLength": 2000
          }
        },
        "required": [
          "kind"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "plan": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "learning_support",
            "iep",
            "behaviour",
            "health",
            "language",
            "other"
          ]
        },
        "needs": {
          "type": "string",
          "maxLength": 2000
        },
        "goals": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "text": {
                "type": "string",
                "maxLength": 2000
              },
              "by": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
              }
            },
            "required": [
              "text"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "strategies": {
          "type": "array",
          "items": {
            "type": "string",
            "maxLength": 2000
          },
          "maxItems": 20
        },
        "reviewOn": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "contact": {
          "type": "string",
          "maxLength": 120
        }
      },
      "required": [
        "kind",
        "needs"
      ],
      "additionalProperties": false
    },
    "audience": {
      "enum": [
        "support",
        "teachers"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "personId",
    "part",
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "details": {
      "type": "object",
      "properties": {
        "value": {
          "type": "object",
          "properties": {
            "legalName": {
              "type": "string",
              "maxLength": 120
            },
            "preferredName": {
              "type": "string",
              "maxLength": 120
            },
            "dateOfBirth": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "studentNumber": {
              "type": "string",
              "maxLength": 40
            },
            "address": {
              "type": "string",
              "maxLength": 400
            },
            "phone": {
              "type": "string",
              "maxLength": 40
            },
            "email": {
              "type": "string",
              "maxLength": 254
            },
            "homeLanguages": {
              "type": "array",
              "items": {
                "type": "string",
                "maxLength": 60
              },
              "maxItems": 20
            },
            "emergencyContacts": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "name": {
                    "type": "string",
                    "maxLength": 120
                  },
                  "phone": {
                    "type": "string",
                    "maxLength": 40
                  },
                  "relationship": {
                    "type": "string",
                    "maxLength": 60
                  }
                },
                "required": [
                  "name",
                  "phone"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            },
            "notes": {
              "type": "string",
              "maxLength": 4000
            }
          },
          "additionalProperties": false
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "value",
        "revision"
      ],
      "additionalProperties": false
    },
    "accommodations": {
      "type": "object",
      "properties": {
        "value": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
              },
              "kind": {
                "enum": [
                  "extra_time",
                  "larger_text",
                  "reader",
                  "scribe",
                  "separate_room",
                  "rest_breaks",
                  "assistive_technology",
                  "alternative_format",
                  "other"
                ]
              },
              "extraTimePercent": {
                "type": "integer",
                "minimum": 5,
                "maximum": 200
              },
              "textScalePercent": {
                "type": "integer",
                "minimum": 110,
                "maximum": 400
              },
              "breakMinutesPerHour": {
                "type": "integer",
                "minimum": 1,
                "maximum": 30
              },
              "tool": {
                "type": "string",
                "maxLength": 120
              },
              "description": {
                "type": "string",
                "maxLength": 2000
              },
              "appliesTo": {
                "type": "array",
                "items": {
                  "enum": [
                    "exams",
                    "classwork"
                  ]
                },
                "maxItems": 2
              },
              "alters": {
                "type": "array",
                "items": {
                  "enum": [
                    "reading",
                    "writing",
                    "spelling",
                    "calculation",
                    "speaking",
                    "listening",
                    "speed"
                  ]
                },
                "maxItems": 7
              },
              "from": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
              },
              "until": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
              },
              "basis": {
                "type": "string",
                "maxLength": 2000
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "value",
        "revision"
      ],
      "additionalProperties": false
    },
    "plan": {
      "type": "object",
      "properties": {
        "value": {
          "type": "object",
          "properties": {
            "kind": {
              "enum": [
                "learning_support",
                "iep",
                "behaviour",
                "health",
                "language",
                "other"
              ]
            },
            "needs": {
              "type": "string",
              "maxLength": 2000
            },
            "goals": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "text": {
                    "type": "string",
                    "maxLength": 2000
                  },
                  "by": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                  }
                },
                "required": [
                  "text"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            },
            "strategies": {
              "type": "array",
              "items": {
                "type": "string",
                "maxLength": 2000
              },
              "maxItems": 20
            },
            "reviewOn": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "contact": {
              "type": "string",
              "maxLength": 120
            }
          },
          "required": [
            "kind",
            "needs"
          ],
          "additionalProperties": false
        },
        "audience": {
          "enum": [
            "support",
            "teachers"
          ]
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "value",
        "audience",
        "revision"
      ],
      "additionalProperties": false
    },
    "guardians": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^gl_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "guardianId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "relationship": {
            "enum": [
              "parent",
              "legal_guardian",
              "carer",
              "grandparent",
              "sibling",
              "other"
            ]
          },
          "responsibility": {
            "type": "boolean"
          },
          "receivesReports": {
            "type": "boolean"
          },
          "emergency": {
            "type": "boolean"
          },
          "priority": {
            "type": "integer",
            "minimum": 1,
            "maximum": 9
          },
          "contact": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120,
                "pattern": "\\S"
              },
              "phone": {
                "type": "string",
                "maxLength": 40
              },
              "email": {
                "type": "string",
                "maxLength": 254
              },
              "address": {
                "type": "string",
                "maxLength": 400
              }
            },
            "required": [
              "name"
            ],
            "additionalProperties": false
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "learnerId",
          "relationship",
          "responsibility",
          "receivesReports",
          "emergency",
          "priority",
          "contact",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "enrolments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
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
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "state": {
            "enum": [
              "active",
              "suspended",
              "withdrawn",
              "graduated",
              "transferred",
              "moved",
              "dropped",
              "archived"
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
          "suspendedUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "applicationId": {
            "type": "string",
            "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
          },
          "previousId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
          },
          "allowed": {
            "type": "array",
            "items": {
              "enum": [
                "suspend",
                "resume",
                "withdraw",
                "graduate",
                "transfer",
                "change_section",
                "archive"
              ]
            }
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "personId",
          "role",
          "state",
          "from",
          "allowed",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "readable": {
      "type": "array",
      "items": {
        "enum": [
          "details",
          "accommodations",
          "plan",
          "guardians"
        ]
      }
    },
    "writable": {
      "type": "array",
      "items": {
        "enum": [
          "details",
          "accommodations",
          "plan",
          "guardians"
        ]
      }
    }
  },
  "required": [
    "tenantId",
    "personId",
    "readable",
    "writable"
  ],
  "additionalProperties": false
}
```

Example (admin): A quarter more time and a reader in exams

```json
{"tenantId":"tn_abc123","personId":"p_maria","part":"accommodations","accommodations":[{"kind":"extra_time","extraTimePercent":25},{"kind":"reader","appliesTo":["exams"]}],"revision":0}
```

## `enrol.withdraw`

Withdraw a learner (the enrolment ends now), with a reason. A place freed in an intake goes to the first on its waitlist.

| | |
|---|---|
| Kind | command |
| Context | C3 |
| Version | 1.0.0 |
| HTTP | `POST /v1/enrol/withdraw` |
| MCP | — |
| Scopes | `enrol:write` |
| Emits | `EnrolmentWithdrawn`, `WaitlistPromoted` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "enrolmentId",
    "reason",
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
    "enrolment": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "state": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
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
        "suspendedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "applicationId": {
          "type": "string",
          "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
        },
        "previousId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "allowed": {
          "type": "array",
          "items": {
            "enum": [
              "suspend",
              "resume",
              "withdraw",
              "graduate",
              "transfer",
              "change_section",
              "archive"
            ]
          }
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "role",
        "state",
        "from",
        "allowed",
        "revision"
      ],
      "additionalProperties": false
    },
    "change": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ec_[A-Za-z0-9_-]{6,64}$"
        },
        "enrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "enrol",
            "drop",
            "suspend",
            "resume",
            "withdraw",
            "graduate",
            "transfer",
            "change_section",
            "archive"
          ]
        },
        "fromState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "toState": {
          "enum": [
            "active",
            "suspended",
            "withdrawn",
            "graduated",
            "transferred",
            "moved",
            "dropped",
            "archived"
          ]
        },
        "fromClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "toClassId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "nextEnrolmentId": {
          "type": "string",
          "pattern": "^en_[A-Za-z0-9_-]{6,64}$"
        },
        "destination": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "changedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "changedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "enrolmentId",
        "action",
        "toState",
        "changedBy",
        "changedAt"
      ],
      "additionalProperties": false
    },
    "offered": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ap_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "enrolment",
    "change"
  ],
  "additionalProperties": false
}
```

Example (admin): The family moves away

```json
{"tenantId":"tn_abc123","enrolmentId":"en_abc123","revision":1,"reason":"The family moves abroad"}
```
