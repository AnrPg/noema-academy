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

## `tutor.add_package`

Sell a client of yours a package of lessons at one price (charged now), with an optional expiry. Each lesson charged without an amount then uses up one of them.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/add-package` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `ChargeRecorded` |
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
    "lessons": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "amount": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100000000
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "clientId",
    "lessons",
    "amount",
    "currency"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "package": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^pk_[A-Za-z0-9_-]{6,64}$"
        },
        "clientId": {
          "type": "string",
          "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
        },
        "lessons": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "left": {
          "type": "integer",
          "minimum": 0,
          "maximum": 200
        },
        "amount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100000000
        },
        "currency": {
          "type": "string",
          "pattern": "^[A-Z]{3}$"
        },
        "boughtAt": {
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
        "clientId",
        "lessons",
        "left",
        "amount",
        "currency",
        "boughtAt"
      ],
      "additionalProperties": false
    },
    "charge": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
        },
        "clientId": {
          "type": "string",
          "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "charge",
            "payment",
            "refund"
          ]
        },
        "category": {
          "enum": [
            "lesson",
            "late_cancel",
            "package",
            "other",
            "cash",
            "bank_transfer",
            "card",
            "online",
            "other"
          ]
        },
        "amount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100000000
        },
        "currency": {
          "type": "string",
          "pattern": "^[A-Z]{3}$"
        },
        "bookingId": {
          "type": "string",
          "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
        },
        "packageId": {
          "type": "string",
          "pattern": "^pk_[A-Za-z0-9_-]{6,64}$"
        },
        "paymentId": {
          "type": "string",
          "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
        },
        "provider": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "providerRef": {
          "type": "string",
          "maxLength": 200
        },
        "description": {
          "type": "string",
          "maxLength": 500
        },
        "recordedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "recordedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "clientId",
        "kind",
        "category",
        "amount",
        "currency",
        "provider",
        "recordedBy",
        "recordedAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "package",
    "charge"
  ],
  "additionalProperties": false
}
```

Example (teacher): Ten lessons for 220 euros

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","lessons":10,"amount":22000,"currency":"EUR"}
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
    "chargePercent": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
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

Cancel a booking: its tutor, its learner or their guardian. When the learner’s side cancels after the free time of the tutor’s policy, it is late and the policy’s share of the lesson is charged, as the policy says at that moment; a tutor’s cancelling is never late. Once the lesson has started, only its tutor cancels it.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/cancel` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `BookingCancelled` |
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
    "chargePercent": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "reason": {
      "type": "string",
      "maxLength": 500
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

## `tutor.get_availability`

A tutor’s weekly hours and cancellation policy as saved (yours, without a tutor): any member of the tenant reads them. When none are saved yet (`saved` false), the tenant’s settings give the lesson’s length, the free time to cancel and the time zone, with no window. `defaults` always holds the policy and time zone a new week starts from (from the tenant’s settings), saved or not.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/get-availability` |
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
    "tutorId": {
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
    },
    "saved": {
      "type": "boolean"
    },
    "defaults": {
      "type": "object",
      "properties": {
        "timeZone": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64,
          "pattern": "^[A-Za-z0-9_+/-]+$"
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
        "timeZone",
        "lessonMinutes",
        "bufferMinutes",
        "noticeHours",
        "horizonDays",
        "freeCancelHours",
        "lateCancelPercent"
      ],
      "additionalProperties": false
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
    "saved",
    "defaults"
  ],
  "additionalProperties": false
}
```

Example (teacher): My hours

```json
{"tenantId":"tn_abc123"}
```

## `tutor.get_balance`

A client’s balance with their tutor, per currency (charged, paid, refunded and owed; owed below zero is credit), their lesson packages with the lessons left, and every entry of the ledger, oldest first. The tutor, the client’s learner, a paying guardian and the tenant’s managers read it.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/get-balance` |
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
    "tenantId",
    "clientId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "balances": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "currency": {
            "type": "string",
            "pattern": "^[A-Z]{3}$"
          },
          "charged": {
            "type": "integer"
          },
          "paid": {
            "type": "integer"
          },
          "refunded": {
            "type": "integer"
          },
          "owed": {
            "type": "integer"
          }
        },
        "required": [
          "currency",
          "charged",
          "paid",
          "refunded",
          "owed"
        ],
        "additionalProperties": false
      }
    },
    "packages": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pk_[A-Za-z0-9_-]{6,64}$"
          },
          "clientId": {
            "type": "string",
            "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
          },
          "lessons": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "left": {
            "type": "integer",
            "minimum": 0,
            "maximum": 200
          },
          "amount": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100000000
          },
          "currency": {
            "type": "string",
            "pattern": "^[A-Z]{3}$"
          },
          "boughtAt": {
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
          "clientId",
          "lessons",
          "left",
          "amount",
          "currency",
          "boughtAt"
        ],
        "additionalProperties": false
      }
    },
    "entries": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
          },
          "clientId": {
            "type": "string",
            "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "charge",
              "payment",
              "refund"
            ]
          },
          "category": {
            "enum": [
              "lesson",
              "late_cancel",
              "package",
              "other",
              "cash",
              "bank_transfer",
              "card",
              "online",
              "other"
            ]
          },
          "amount": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100000000
          },
          "currency": {
            "type": "string",
            "pattern": "^[A-Z]{3}$"
          },
          "bookingId": {
            "type": "string",
            "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
          },
          "packageId": {
            "type": "string",
            "pattern": "^pk_[A-Za-z0-9_-]{6,64}$"
          },
          "paymentId": {
            "type": "string",
            "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
          },
          "provider": {
            "type": "string",
            "minLength": 1,
            "maxLength": 40
          },
          "providerRef": {
            "type": "string",
            "maxLength": 200
          },
          "description": {
            "type": "string",
            "maxLength": 500
          },
          "recordedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "recordedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "clientId",
          "kind",
          "category",
          "amount",
          "currency",
          "provider",
          "recordedBy",
          "recordedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "clientId",
    "balances",
    "packages",
    "entries"
  ],
  "additionalProperties": false
}
```

Example (guardian): What Ana owes

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123"}
```

## `tutor.get_calendar`

An iCalendar (.ics) file of lessons, to import into a calendar: with a client, that client’s lessons (its tutor, its learner, a guardian, a manager); without, your own lessons as a tutor, each named by its client. Each event is named by `title` when given (in your own words). From 30 days back to 180 ahead unless given, at most 366 days.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/get-calendar` |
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
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "title": {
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
    "events": {
      "type": "integer",
      "minimum": 0
    },
    "ics": {
      "type": "string"
    }
  },
  "required": [
    "events",
    "ics"
  ],
  "additionalProperties": false
}
```

Example (teacher): My lessons

```json
{"tenantId":"tn_abc123"}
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
          "chargePercent": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100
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

## `tutor.get_public_profile`

A member of the staff’s public profile: in the school (tenantId and personId), the parts you may see; through its link (token), before anyone is signed in, its public parts. For your own, `as` previews what an audience sees (school, families, public). Your own also comes with `own`: every part’s level and value, the link and the revision a change names.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/get-public-profile` |
| MCP | — |
| Scopes |  |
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
    },
    "token": {
      "type": "string",
      "pattern": "^pp_[A-Za-z0-9_-]{16,64}$"
    },
    "as": {
      "enum": [
        "school",
        "families",
        "public"
      ]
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "audience": {
      "enum": [
        "school",
        "families",
        "public"
      ]
    },
    "profile": {
      "type": "object",
      "description": "The parts the reader may see, by name: name, role {roles, title}, photo, subjects, bio, officeHours (true: read it with comm.get_office_hours; through a link, the days and times), contact (true: write through comm.send_message), email, phone, qualifications, languages, classes {term, list}."
    },
    "own": {
      "type": "object",
      "properties": {
        "levels": {
          "type": "object",
          "properties": {
            "name": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "role": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "photo": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "subjects": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "bio": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "officeHours": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "contact": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "email": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "phone": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "qualifications": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "languages": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            },
            "classes": {
              "enum": [
                "off",
                "school",
                "families",
                "public"
              ]
            }
          },
          "additionalProperties": false
        },
        "values": {
          "type": "object",
          "description": "Every part’s value as you set it (also those that are off)."
        },
        "link": {
          "type": "string",
          "pattern": "^pp_[A-Za-z0-9_-]{16,64}$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "levels",
        "values",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "personId",
    "audience",
    "profile"
  ],
  "additionalProperties": false
}
```

Example (guardian): The maths teacher

```json
{"tenantId":"tn_abc123","personId":"p_teacher1"}
```

Example (public): Through the link

```json
{"token":"pp_abcdefghijklmnop"}
```

## `tutor.get_report`

A progress report, or a client’s reports, newest first. The tutor reads their drafts too; the client’s learner, their guardian and the tenant’s managers read the sent ones.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/get-report` |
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
    "reportId": {
      "type": "string",
      "pattern": "^rp_[A-Za-z0-9_-]{6,64}$"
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
    "report": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^rp_[A-Za-z0-9_-]{6,64}$"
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
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "to": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "figures": {
          "type": "object",
          "properties": {
            "lessons": {
              "type": "integer",
              "minimum": 0
            },
            "minutes": {
              "type": "integer",
              "minimum": 0
            },
            "cancelled": {
              "type": "integer",
              "minimum": 0
            },
            "lateCancelled": {
              "type": "integer",
              "minimum": 0
            },
            "upcoming": {
              "type": "integer",
              "minimum": 0
            },
            "balances": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "currency": {
                    "type": "string",
                    "pattern": "^[A-Z]{3}$"
                  },
                  "owed": {
                    "type": "integer"
                  }
                },
                "required": [
                  "currency",
                  "owed"
                ],
                "additionalProperties": false
              }
            }
          },
          "required": [
            "lessons",
            "minutes",
            "cancelled",
            "lateCancelled",
            "upcoming",
            "balances"
          ],
          "additionalProperties": false
        },
        "message": {
          "type": "string",
          "maxLength": 4000
        },
        "status": {
          "enum": [
            "draft",
            "sent"
          ]
        },
        "recipients": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "sentAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "tutorId",
        "clientId",
        "from",
        "to",
        "figures",
        "status",
        "createdAt"
      ],
      "additionalProperties": false
    },
    "reports": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rp_[A-Za-z0-9_-]{6,64}$"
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
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "to": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "figures": {
            "type": "object",
            "properties": {
              "lessons": {
                "type": "integer",
                "minimum": 0
              },
              "minutes": {
                "type": "integer",
                "minimum": 0
              },
              "cancelled": {
                "type": "integer",
                "minimum": 0
              },
              "lateCancelled": {
                "type": "integer",
                "minimum": 0
              },
              "upcoming": {
                "type": "integer",
                "minimum": 0
              },
              "balances": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "currency": {
                      "type": "string",
                      "pattern": "^[A-Z]{3}$"
                    },
                    "owed": {
                      "type": "integer"
                    }
                  },
                  "required": [
                    "currency",
                    "owed"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "lessons",
              "minutes",
              "cancelled",
              "lateCancelled",
              "upcoming",
              "balances"
            ],
            "additionalProperties": false
          },
          "message": {
            "type": "string",
            "maxLength": 4000
          },
          "status": {
            "enum": [
              "draft",
              "sent"
            ]
          },
          "recipients": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "sentAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "tutorId",
          "clientId",
          "from",
          "to",
          "figures",
          "status",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "additionalProperties": false
}
```

Example (guardian): The reports on Ana

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123"}
```

## `tutor.list_bookings`

Your lessons as a tutor between two times (at most 62 days), confirmed and cancelled, each with its client’s name: one read for a week of your calendar.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/list-bookings` |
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
    "items": {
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
          "chargePercent": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100
          },
          "reason": {
            "type": "string",
            "maxLength": 500
          },
          "clientName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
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
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): This week

```json
{"tenantId":"tn_abc123","from":"2027-01-11T00:00:00Z","to":"2027-01-18T00:00:00Z"}
```

## `tutor.list_my_clients`

Your own private lessons in the tenant, as a learner or as a guardian: each client record whose learner you are or are the guardian of, with its tutor and its next lesson. Never the tutor’s notes.

| | |
|---|---|
| Kind | query |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tutor/list-my-clients` |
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
          },
          "nextBooking": {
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
              "chargePercent": {
                "type": "integer",
                "minimum": 0,
                "maximum": 100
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
      "maxItems": 200
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (learner): My lessons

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

## `tutor.preview_progress_report`

Preview a progress report to a client of yours, as their tutor: the period’s lessons held and their minutes, cancellings (late ones among them), lessons still to come and what is owed, with your message. It is kept as a draft that only you read; send it with tutor.send_progress_report.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/preview-progress-report` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `ReportPreviewed` |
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "message": {
      "type": "string",
      "maxLength": 4000
    }
  },
  "required": [
    "tenantId",
    "clientId",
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
    "id": {
      "type": "string",
      "pattern": "^rp_[A-Za-z0-9_-]{6,64}$"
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "figures": {
      "type": "object",
      "properties": {
        "lessons": {
          "type": "integer",
          "minimum": 0
        },
        "minutes": {
          "type": "integer",
          "minimum": 0
        },
        "cancelled": {
          "type": "integer",
          "minimum": 0
        },
        "lateCancelled": {
          "type": "integer",
          "minimum": 0
        },
        "upcoming": {
          "type": "integer",
          "minimum": 0
        },
        "balances": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "currency": {
                "type": "string",
                "pattern": "^[A-Z]{3}$"
              },
              "owed": {
                "type": "integer"
              }
            },
            "required": [
              "currency",
              "owed"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "lessons",
        "minutes",
        "cancelled",
        "lateCancelled",
        "upcoming",
        "balances"
      ],
      "additionalProperties": false
    },
    "message": {
      "type": "string",
      "maxLength": 4000
    },
    "status": {
      "enum": [
        "draft",
        "sent"
      ]
    },
    "recipients": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "sentAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "tutorId",
    "clientId",
    "from",
    "to",
    "figures",
    "status",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): December, with a word to the parents

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","from":"2027-12-01T00:00:00Z","to":"2028-01-01T00:00:00Z","message":"Fractions are much better now."}
```

## `tutor.publish_profile`

Set your public profile (a member of the staff): each part’s value and who sees it — off, the school (staff and learners), the families too, or anyone with the profile’s link. Everything is off until you switch it on, except your name and role, which the school sees; a personal e-mail or phone only if you switch it on (contact otherwise goes through the app). Parts: name, role (title), photo, subjects, bio, officeHours, contact, email, phone, qualifications, languages, classes (those you teach now, refreshed on every publish). resetLink makes a new link. What you leave out stays as it was.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/publish-profile` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `ProfilePublished` |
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
    "levels": {
      "type": "object",
      "properties": {
        "name": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "role": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "photo": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "subjects": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "bio": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "officeHours": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "contact": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "email": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "phone": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "qualifications": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "languages": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "classes": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        }
      },
      "additionalProperties": false
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "title": {
      "type": "string",
      "maxLength": 120
    },
    "photo": {
      "type": "string",
      "maxLength": 500
    },
    "subjects": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200,
        "pattern": "\\S"
      },
      "maxItems": 20
    },
    "bio": {
      "type": "string",
      "maxLength": 2000
    },
    "email": {
      "type": "string",
      "maxLength": 254
    },
    "phone": {
      "type": "string",
      "maxLength": 32
    },
    "qualifications": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200,
        "pattern": "\\S"
      },
      "maxItems": 20
    },
    "languages": {
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 35
      },
      "maxItems": 20
    },
    "resetLink": {
      "type": "boolean"
    },
    "revision": {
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "levels": {
      "type": "object",
      "properties": {
        "name": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "role": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "photo": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "subjects": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "bio": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "officeHours": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "contact": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "email": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "phone": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "qualifications": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "languages": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        },
        "classes": {
          "enum": [
            "off",
            "school",
            "families",
            "public"
          ]
        }
      },
      "additionalProperties": false
    },
    "values": {
      "type": "object",
      "description": "Every part’s value as you set it (also those that are off)."
    },
    "link": {
      "type": "string",
      "pattern": "^pp_[A-Za-z0-9_-]{16,64}$"
    },
    "preview": {
      "type": "object",
      "properties": {
        "school": {
          "type": "object",
          "description": "The parts the reader may see, by name: name, role {roles, title}, photo, subjects, bio, officeHours (true: read it with comm.get_office_hours; through a link, the days and times), contact (true: write through comm.send_message), email, phone, qualifications, languages, classes {term, list}."
        },
        "families": {
          "type": "object",
          "description": "The parts the reader may see, by name: name, role {roles, title}, photo, subjects, bio, officeHours (true: read it with comm.get_office_hours; through a link, the days and times), contact (true: write through comm.send_message), email, phone, qualifications, languages, classes {term, list}."
        },
        "public": {
          "type": "object",
          "description": "The parts the reader may see, by name: name, role {roles, title}, photo, subjects, bio, officeHours (true: read it with comm.get_office_hours; through a link, the days and times), contact (true: write through comm.send_message), email, phone, qualifications, languages, classes {term, list}."
        }
      },
      "required": [
        "school",
        "families",
        "public"
      ],
      "additionalProperties": false
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "personId",
    "levels",
    "values",
    "preview",
    "publishedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Show families my subjects and office hours

```json
{"tenantId":"tn_abc123","subjects":["Mathematics"],"levels":{"subjects":"families","officeHours":"families","contact":"families"}}
```

## `tutor.record_charge`

Charge a client of yours, as their tutor: a lesson (its booking; with no amount, the package that expires first covers it), a late cancelling (its booking cancelled late; with no amount, your policy’s share of the lesson’s price), or something else. Amounts are whole minor units (cents) with the currency. A booking is charged once; nothing is changed later, a mistake is put right by a payment or a refund.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/record-charge` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `ChargeRecorded` |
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
    "for": {
      "enum": [
        "lesson",
        "late_cancel",
        "other"
      ]
    },
    "bookingId": {
      "type": "string",
      "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
    },
    "amount": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100000000
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "lessonPrice": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100000000
    },
    "description": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "tenantId",
    "clientId",
    "for"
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
      "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
    },
    "clientId": {
      "type": "string",
      "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "charge",
        "payment",
        "refund"
      ]
    },
    "category": {
      "enum": [
        "lesson",
        "late_cancel",
        "package",
        "other",
        "cash",
        "bank_transfer",
        "card",
        "online",
        "other"
      ]
    },
    "amount": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100000000
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "bookingId": {
      "type": "string",
      "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
    },
    "packageId": {
      "type": "string",
      "pattern": "^pk_[A-Za-z0-9_-]{6,64}$"
    },
    "paymentId": {
      "type": "string",
      "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
    },
    "provider": {
      "type": "string",
      "minLength": 1,
      "maxLength": 40
    },
    "providerRef": {
      "type": "string",
      "maxLength": 200
    },
    "description": {
      "type": "string",
      "maxLength": 500
    },
    "recordedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "recordedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "packageLeft": {
      "type": "integer",
      "minimum": 0,
      "maximum": 200
    }
  },
  "required": [
    "id",
    "clientId",
    "kind",
    "category",
    "amount",
    "currency",
    "provider",
    "recordedBy",
    "recordedAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Monday’s lesson, 25 euros

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","for":"lesson","bookingId":"bk_abc123","amount":2500,"currency":"EUR"}
```

Example (teacher): A lesson of the package

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","for":"lesson","bookingId":"bk_abc123"}
```

## `tutor.record_payment`

A payment from a client of yours, through a payment provider: `manual` (the default) records money you received yourself, in cash, by bank transfer or on your own card terminal. Settled, it is in the ledger; pending, the provider will confirm it later.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/record-payment` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `PaymentRecorded`, `PaymentPending` |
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
    "amount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100000000
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "method": {
      "enum": [
        "cash",
        "bank_transfer",
        "card",
        "online",
        "other"
      ]
    },
    "provider": {
      "type": "string",
      "minLength": 1,
      "maxLength": 40
    },
    "reference": {
      "type": "string",
      "maxLength": 200
    },
    "description": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "tenantId",
    "clientId",
    "amount",
    "currency",
    "method"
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
        "settled",
        "pending"
      ]
    },
    "entry": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
        },
        "clientId": {
          "type": "string",
          "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "charge",
            "payment",
            "refund"
          ]
        },
        "category": {
          "enum": [
            "lesson",
            "late_cancel",
            "package",
            "other",
            "cash",
            "bank_transfer",
            "card",
            "online",
            "other"
          ]
        },
        "amount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100000000
        },
        "currency": {
          "type": "string",
          "pattern": "^[A-Z]{3}$"
        },
        "bookingId": {
          "type": "string",
          "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
        },
        "packageId": {
          "type": "string",
          "pattern": "^pk_[A-Za-z0-9_-]{6,64}$"
        },
        "paymentId": {
          "type": "string",
          "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
        },
        "provider": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "providerRef": {
          "type": "string",
          "maxLength": 200
        },
        "description": {
          "type": "string",
          "maxLength": 500
        },
        "recordedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "recordedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "clientId",
        "kind",
        "category",
        "amount",
        "currency",
        "provider",
        "recordedBy",
        "recordedAt"
      ],
      "additionalProperties": false
    },
    "providerRef": {
      "type": "string",
      "maxLength": 200
    }
  },
  "required": [
    "status"
  ],
  "additionalProperties": false
}
```

Example (teacher): 50 euros in cash

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","amount":5000,"currency":"EUR","method":"cash"}
```

## `tutor.refund`

Give back a payment of a client of yours, all that is left of it or a part, through the provider that took it. Never more than was paid.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/refund` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `RefundRecorded`, `PaymentPending` |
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
    "paymentId": {
      "type": "string",
      "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
    },
    "amount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100000000
    },
    "description": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "tenantId",
    "clientId",
    "paymentId"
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
        "settled",
        "pending"
      ]
    },
    "entry": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
        },
        "clientId": {
          "type": "string",
          "pattern": "^ct_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "charge",
            "payment",
            "refund"
          ]
        },
        "category": {
          "enum": [
            "lesson",
            "late_cancel",
            "package",
            "other",
            "cash",
            "bank_transfer",
            "card",
            "online",
            "other"
          ]
        },
        "amount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100000000
        },
        "currency": {
          "type": "string",
          "pattern": "^[A-Z]{3}$"
        },
        "bookingId": {
          "type": "string",
          "pattern": "^bk_[A-Za-z0-9_-]{6,64}$"
        },
        "packageId": {
          "type": "string",
          "pattern": "^pk_[A-Za-z0-9_-]{6,64}$"
        },
        "paymentId": {
          "type": "string",
          "pattern": "^le_[A-Za-z0-9_-]{6,64}$"
        },
        "provider": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "providerRef": {
          "type": "string",
          "maxLength": 200
        },
        "description": {
          "type": "string",
          "maxLength": 500
        },
        "recordedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "recordedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "clientId",
        "kind",
        "category",
        "amount",
        "currency",
        "provider",
        "recordedBy",
        "recordedAt"
      ],
      "additionalProperties": false
    },
    "providerRef": {
      "type": "string",
      "maxLength": 200
    }
  },
  "required": [
    "status"
  ],
  "additionalProperties": false
}
```

Example (teacher): 20 euros back

```json
{"tenantId":"tn_abc123","clientId":"ct_abc123","paymentId":"le_abc123","amount":2000}
```

## `tutor.send_progress_report`

Send a report you previewed, as it is, to the client’s learner and the guardian who pays: they are notified and read it in the app. Sent once and never changed. Refused when the lessons or the money it describes changed since the preview: preview it again.

| | |
|---|---|
| Kind | command |
| Context | C12 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tutor/send-progress-report` |
| MCP | — |
| Scopes | `tutor:write` |
| Emits | `ReportSent` |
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
    "reportId": {
      "type": "string",
      "pattern": "^rp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "reportId"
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
      "pattern": "^rp_[A-Za-z0-9_-]{6,64}$"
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "figures": {
      "type": "object",
      "properties": {
        "lessons": {
          "type": "integer",
          "minimum": 0
        },
        "minutes": {
          "type": "integer",
          "minimum": 0
        },
        "cancelled": {
          "type": "integer",
          "minimum": 0
        },
        "lateCancelled": {
          "type": "integer",
          "minimum": 0
        },
        "upcoming": {
          "type": "integer",
          "minimum": 0
        },
        "balances": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "currency": {
                "type": "string",
                "pattern": "^[A-Z]{3}$"
              },
              "owed": {
                "type": "integer"
              }
            },
            "required": [
              "currency",
              "owed"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "lessons",
        "minutes",
        "cancelled",
        "lateCancelled",
        "upcoming",
        "balances"
      ],
      "additionalProperties": false
    },
    "message": {
      "type": "string",
      "maxLength": 4000
    },
    "status": {
      "enum": [
        "draft",
        "sent"
      ]
    },
    "recipients": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "sentAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "tutorId",
    "clientId",
    "from",
    "to",
    "figures",
    "status",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Send it

```json
{"tenantId":"tn_abc123","reportId":"rp_abc123"}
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
