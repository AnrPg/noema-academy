# tutor

Generated from the operation registry. Do not edit.

## `tutor.add_client`

A client of yours, as a tutor (a teacher or a manager of the tenant): a learner of the tenant, the name you call them, and who pays, the learner or their guardian. Once per learner.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/add-client` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `ClientAdded` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "payer": {
      "enum": [
        "learner",
        "guardian"
      ]
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "learnerId",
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
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "tutorId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "payer": {
      "enum": [
        "learner",
        "guardian"
      ]
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "tutorId",
    "learnerId",
    "name",
    "payer",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Ana, paid by her mother

```json
{"tenantId":"tn_abc123","learnerId":"u_ana","name":"Ana","payer":"guardian","guardianId":"u_maria"}
```

## `tutor.book`

Book a lesson of a client: its tutor at any time, the client’s learner or their guardian at a free slot. Two bookings of the same tutor never overlap: the second is refused, however close together they come.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/book` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `BookingConfirmed` |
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
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "startsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 15,
      "maximum": 240
    }
  },
  "required": [
    "tenantId",
    "clientId",
    "startsAt"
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
      "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "tutorId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "startsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "status": {
      "enum": [
        "confirmed",
        "cancelled"
      ]
    },
    "bookedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "bookedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "late": {
      "type": "boolean"
    },
    "reason": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "id",
    "tenantId",
    "tutorId",
    "clientId",
    "learnerId",
    "startsAt",
    "endsAt",
    "status",
    "bookedBy",
    "bookedAt",
    "late"
  ],
  "additionalProperties": false
}
```

Example (learner): Monday at five

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","startsAt":"2027-01-11T15:00:00Z"}
```

## `tutor.cancel`

Cancel a booking: its tutor, its learner or their guardian. When the learner’s side cancels after the free time of the tutor’s policy, it is late and the policy’s share of the lesson is charged; a tutor’s cancelling is never late.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/cancel` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `BookingCancelled` |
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
    "bookingId": {
      "type": "string",
      "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "tenantId",
    "bookingId"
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
      "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "tutorId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "startsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "status": {
      "enum": [
        "confirmed",
        "cancelled"
      ]
    },
    "bookedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "bookedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "late": {
      "type": "boolean"
    },
    "reason": {
      "type": "string",
      "maxLength": 500
    },
    "chargePercent": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "tenantId",
    "tutorId",
    "clientId",
    "learnerId",
    "startsAt",
    "endsAt",
    "status",
    "bookedBy",
    "bookedAt",
    "late",
    "chargePercent",
    "already"
  ],
  "additionalProperties": false
}
```

Example (learner): Ill today

```json
{"tenantId":"tn_abc123","bookingId":"bk_abc123","reason":"Ill"}
```

## `tutor.find_slots`

A tutor’s free slots between two times (at most 62 days), worked out from their weekly hours in their time zone, the lesson’s length and pause, their notice and horizon, and their bookings. Any member of the tenant.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/find-slots` |
| MCP | — |
| Scopes | `tutor:read` |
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
    "tutorId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "tutorId",
    "from",
    "to"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "tutorId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64,
      "pattern": "^[A-Za-z0-9_+/-]+$"
    },
    "lessonMinutes": {
      "type": "integer"
    },
    "slots": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "startsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "endsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "startsAt",
          "endsAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tutorId",
    "timeZone",
    "lessonMinutes",
    "slots"
  ],
  "additionalProperties": false
}
```

Example (learner): Next week

```json
{"tenantId":"tn_abc123","tutorId":"u_tutor","from":"2027-01-11T00:00:00Z","to":"2027-01-18T00:00:00Z"}
```

## `tutor.get_client`

A client, with its coming bookings, and your notes when you are its tutor; without a client, your clients as a tutor. The client’s learner and their guardian read it too, never the notes.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/get-client` |
| MCP | — |
| Scopes | `tutor:read` |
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
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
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
    "client": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "tutorId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 100
        },
        "payer": {
          "enum": [
            "learner",
            "guardian"
          ]
        },
        "guardianId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "tutorId",
        "learnerId",
        "name",
        "payer",
        "createdAt"
      ],
      "additionalProperties": false
    },
    "clients": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "tutorId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          },
          "payer": {
            "enum": [
              "learner",
              "guardian"
            ]
          },
          "guardianId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "tutorId",
          "learnerId",
          "name",
          "payer",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "notes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
          },
          "clientId": {
            "type": "string",
            "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 5000
          },
          "writtenAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "clientId",
          "text",
          "writtenAt"
        ],
        "additionalProperties": false
      }
    },
    "bookings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "tutorId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "clientId": {
            "type": "string",
            "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "startsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "endsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "status": {
            "enum": [
              "confirmed",
              "cancelled"
            ]
          },
          "bookedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "bookedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "cancelledBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "cancelledAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "late": {
            "type": "boolean"
          },
          "reason": {
            "type": "string",
            "maxLength": 500
          }
        },
        "required": [
          "id",
          "tenantId",
          "tutorId",
          "clientId",
          "learnerId",
          "startsAt",
          "endsAt",
          "status",
          "bookedBy",
          "bookedAt",
          "late"
        ],
        "additionalProperties": false
      }
    }
  },
  "additionalProperties": false
}
```

Example (teacher): My clients

```json
{"tenantId":"tn_abc123"}
```

## `tutor.note`

A note on a client of yours. Only you read your notes.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/note` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `ClientNoteAdded` |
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
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "text": {
      "type": "string",
      "minLength": 1,
      "maxLength": 5000
    }
  },
  "required": [
    "tenantId",
    "clientId",
    "text"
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
      "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
    },
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "text": {
      "type": "string",
      "minLength": 1,
      "maxLength": 5000
    },
    "writtenAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "clientId",
    "text",
    "writtenAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): After the lesson

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","text":"Fractions next."}
```

## `tutor.set_availability`

Your weekly hours as a tutor, as wall-clock times in your time zone (a 17:00 lesson stays at 17:00 when summer time starts or ends), the lesson’s length, the pause after it, the least notice, how far ahead learners book, and your cancellation policy: free until so many hours before, later this percent of the lesson is charged. Replaces the earlier one.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/set-availability` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `TutorAvailabilitySet` |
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
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64,
      "pattern": "^[A-Za-z0-9_+/-]+$"
    },
    "rules": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "day": {
            "type": "integer",
            "minimum": 1,
            "maximum": 7
          },
          "start": {
            "type": "string",
            "pattern": "^(([01]\\d|2[0-3]):[0-5]\\d|24:00)$"
          },
          "end": {
            "type": "string",
            "pattern": "^(([01]\\d|2[0-3]):[0-5]\\d|24:00)$"
          }
        },
        "required": [
          "day",
          "start",
          "end"
        ],
        "additionalProperties": false
      },
      "maxItems": 50
    },
    "lessonMinutes": {
      "type": "integer",
      "minimum": 15,
      "maximum": 240
    },
    "bufferMinutes": {
      "type": "integer",
      "minimum": 0,
      "maximum": 120
    },
    "noticeHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 168
    },
    "horizonDays": {
      "type": "integer",
      "minimum": 1,
      "maximum": 365
    },
    "freeCancelHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 168
    },
    "lateCancelPercent": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    }
  },
  "required": [
    "tenantId",
    "timeZone",
    "rules",
    "lessonMinutes"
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
    "tutorId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64,
      "pattern": "^[A-Za-z0-9_+/-]+$"
    },
    "rules": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "day": {
            "type": "integer",
            "minimum": 1,
            "maximum": 7
          },
          "start": {
            "type": "string",
            "pattern": "^(([01]\\d|2[0-3]):[0-5]\\d|24:00)$"
          },
          "end": {
            "type": "string",
            "pattern": "^(([01]\\d|2[0-3]):[0-5]\\d|24:00)$"
          }
        },
        "required": [
          "day",
          "start",
          "end"
        ],
        "additionalProperties": false
      },
      "maxItems": 50
    },
    "lessonMinutes": {
      "type": "integer",
      "minimum": 15,
      "maximum": 240
    },
    "bufferMinutes": {
      "type": "integer",
      "minimum": 0,
      "maximum": 120
    },
    "noticeHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 168
    },
    "horizonDays": {
      "type": "integer",
      "minimum": 1,
      "maximum": 365
    },
    "freeCancelHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 168
    },
    "lateCancelPercent": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "tutorId",
    "timeZone",
    "rules",
    "lessonMinutes",
    "bufferMinutes",
    "noticeHours",
    "horizonDays",
    "freeCancelHours",
    "lateCancelPercent",
    "setAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Weekday afternoons, 60-minute lessons

```json
{"tenantId":"tn_abc123","timeZone":"Europe/Athens","rules":[{"day":1,"start":"16:00","end":"20:00"},{"day":3,"start":"16:00","end":"20:00"}],"lessonMinutes":60,"bufferMinutes":10,"noticeHours":12,"freeCancelHours":24,"lateCancelPercent":50}
```
