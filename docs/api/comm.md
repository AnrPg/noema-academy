# comm

Generated from the operation registry. Do not edit.

## `comm.announce`

Send an announcement now: to the school, a unit (and every unit below it) or a class, and there to its staff, its learners and/or the guardians of those learners. A manager, whoever holds announcement.publish in that unit or above it, or a teacher of the class. Each recipient is told in the app (and by e-mail or push as they chose, after their quiet hours). An agent’s call waits until a person approves that very call (human oversight): nothing an AI writes reaches people without a person’s approval.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/announce` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `AnnouncementPublished` |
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
    "scope": {
      "enum": [
        "school",
        "unit",
        "class"
      ]
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "audience": {
      "type": "array",
      "items": {
        "enum": [
          "staff",
          "learners",
          "guardians"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "body": {
      "type": "string",
      "minLength": 1,
      "maxLength": 4000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "scope",
    "audience",
    "title",
    "body"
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
      "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "scope": {
      "enum": [
        "school",
        "unit",
        "class"
      ]
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "audience": {
      "type": "array",
      "items": {
        "enum": [
          "staff",
          "learners",
          "guardians"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "title": {
      "type": "string"
    },
    "body": {
      "type": "string"
    },
    "status": {
      "enum": [
        "scheduled",
        "published",
        "cancelled",
        "failed"
      ]
    },
    "sendAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "recipients": {
      "type": "integer",
      "minimum": 0
    },
    "createdBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "editable": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "scope",
    "audience",
    "title",
    "body",
    "status",
    "sendAt",
    "recipients",
    "createdBy",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): The school closes early on Friday

```json
{"tenantId":"tn_abc123","scope":"school","audience":["staff","learners","guardians"],"title":"Early closing on Friday","body":"Lessons end at 12:00 on Friday 5 March."}
```

## `comm.book_slot`

Book a slot of a member of the staff’s office hours: for yourself, or as a guardian for a ward of yours (forId). Who may book whom follows the school’s rules for conversations (for a learner under 18, also their guardians’); a learner’s guardians see the booking unless they opted out. One place in a slot; never two bookings of yours at once.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/book-slot` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `SlotBooked` |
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
    "staffId": {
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
    "forId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "note": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "tenantId",
    "staffId",
    "startsAt",
    "endsAt"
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
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "staffId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "attendeeId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "bookedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "watching": {
      "type": "boolean"
    },
    "startsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "capacity": {
      "type": "integer",
      "minimum": 1
    },
    "place": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "room",
            "video"
          ]
        },
        "resourceId": {
          "type": "string",
          "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
        },
        "roomName": {
          "type": "string"
        },
        "url": {
          "type": "string",
          "maxLength": 2000
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "note": {
      "type": "string"
    },
    "status": {
      "enum": [
        "confirmed",
        "cancelled"
      ]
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
    "cause": {
      "enum": [
        "cancelled",
        "rescheduled",
        "withdrawn"
      ]
    },
    "reason": {
      "type": "string"
    },
    "rescheduledFrom": {
      "type": "string",
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
    },
    "rescheduledTo": {
      "type": "string",
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "staffId",
    "attendeeId",
    "bookedBy",
    "watching",
    "startsAt",
    "endsAt",
    "capacity",
    "place",
    "status",
    "bookedAt"
  ],
  "additionalProperties": false
}
```

Example (guardian): A parent books the maths teacher for their child

```json
{"tenantId":"tn_abc123","staffId":"p_teacher1","startsAt":"2027-01-12T14:00:00+02:00","endsAt":"2027-01-12T14:15:00+02:00","forId":"p_child1","note":"The test on fractions"}
```

## `comm.cancel_announcement`

Cancel a scheduled announcement before it goes. Cancelling twice changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/cancel-announcement` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `AnnouncementCancelled` |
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
    "announcementId": {
      "type": "string",
      "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "announcementId"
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
      "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "scope": {
      "enum": [
        "school",
        "unit",
        "class"
      ]
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "audience": {
      "type": "array",
      "items": {
        "enum": [
          "staff",
          "learners",
          "guardians"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "title": {
      "type": "string"
    },
    "body": {
      "type": "string"
    },
    "status": {
      "enum": [
        "scheduled",
        "published",
        "cancelled",
        "failed"
      ]
    },
    "sendAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "recipients": {
      "type": "integer",
      "minimum": 0
    },
    "createdBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "editable": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "scope",
    "audience",
    "title",
    "body",
    "status",
    "sendAt",
    "recipients",
    "createdBy",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Not needed after all

```json
{"tenantId":"tn_abc123","announcementId":"an_abc12345"}
```

## `comm.cancel_slot`

Cancel a booking before it starts: its member of the staff (any time), the person it is for, whoever booked it, or a guardian of theirs. The other side is told. A booking already cancelled is refused (not_confirmed).

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/cancel-slot` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `SlotCancelled` |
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
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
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
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "staffId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "attendeeId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "bookedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "watching": {
      "type": "boolean"
    },
    "startsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "capacity": {
      "type": "integer",
      "minimum": 1
    },
    "place": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "room",
            "video"
          ]
        },
        "resourceId": {
          "type": "string",
          "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
        },
        "roomName": {
          "type": "string"
        },
        "url": {
          "type": "string",
          "maxLength": 2000
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "note": {
      "type": "string"
    },
    "status": {
      "enum": [
        "confirmed",
        "cancelled"
      ]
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
    "cause": {
      "enum": [
        "cancelled",
        "rescheduled",
        "withdrawn"
      ]
    },
    "reason": {
      "type": "string"
    },
    "rescheduledFrom": {
      "type": "string",
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
    },
    "rescheduledTo": {
      "type": "string",
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "staffId",
    "attendeeId",
    "bookedBy",
    "watching",
    "startsAt",
    "endsAt",
    "capacity",
    "place",
    "status",
    "bookedAt"
  ],
  "additionalProperties": false
}
```

Example (guardian): We cannot come

```json
{"tenantId":"tn_abc123","bookingId":"ob_abc12345"}
```

## `comm.find_slots`

The week grid of a member of the staff’s office hours: each day of the week that holds `date` (the school’s week), with why it is closed (holiday, not a school day, outside the term, a day off) or its slots — how many places each has left and whether you may book it (open, full, past, within the notice, beyond the horizon, or yours already).

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/find-slots` |
| MCP | — |
| Scopes | `comm:read` |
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
    "staffId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "date": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    }
  },
  "required": [
    "tenantId",
    "staffId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "staffId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "timeZone": {
      "type": "string"
    },
    "weekStart": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "days": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "date": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "weekday": {
            "type": "integer",
            "minimum": 1,
            "maximum": 7
          },
          "closed": {
            "enum": [
              "holiday",
              "not_school_day",
              "outside_term",
              "exception"
            ]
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
                },
                "capacity": {
                  "type": "integer",
                  "minimum": 1
                },
                "taken": {
                  "type": "integer",
                  "minimum": 0
                },
                "left": {
                  "type": "integer",
                  "minimum": 0
                },
                "state": {
                  "enum": [
                    "open",
                    "full",
                    "past",
                    "notice",
                    "horizon",
                    "mine"
                  ]
                },
                "place": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "room",
                        "video"
                      ]
                    },
                    "resourceId": {
                      "type": "string",
                      "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
                    },
                    "roomName": {
                      "type": "string"
                    },
                    "url": {
                      "type": "string",
                      "maxLength": 2000
                    }
                  },
                  "required": [
                    "kind"
                  ],
                  "additionalProperties": false
                },
                "bookingId": {
                  "type": "string",
                  "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
                }
              },
              "required": [
                "startsAt",
                "endsAt",
                "capacity",
                "taken",
                "left",
                "state",
                "place"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "date",
          "weekday",
          "slots"
        ],
        "additionalProperties": false
      },
      "minItems": 7,
      "maxItems": 7
    }
  },
  "required": [
    "staffId",
    "timeZone",
    "weekStart",
    "days"
  ],
  "additionalProperties": false
}
```

Example (learner): This week

```json
{"tenantId":"tn_abc123","staffId":"p_teacher1","date":"2027-01-12"}
```

## `comm.get_announcement`

One announcement you may read (one that reached you, or one you may manage).

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-announcement` |
| MCP | — |
| Scopes | `comm:read` |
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
    "announcementId": {
      "type": "string",
      "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "announcementId"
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
      "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "scope": {
      "enum": [
        "school",
        "unit",
        "class"
      ]
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "audience": {
      "type": "array",
      "items": {
        "enum": [
          "staff",
          "learners",
          "guardians"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "title": {
      "type": "string"
    },
    "body": {
      "type": "string"
    },
    "status": {
      "enum": [
        "scheduled",
        "published",
        "cancelled",
        "failed"
      ]
    },
    "sendAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "recipients": {
      "type": "integer",
      "minimum": 0
    },
    "createdBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "editable": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "scope",
    "audience",
    "title",
    "body",
    "status",
    "sendAt",
    "recipients",
    "createdBy",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (learner): Open it

```json
{"tenantId":"tn_abc123","announcementId":"an_abc12345"}
```

## `comm.get_conversation`

One conversation: its rule in force, and its messages newest first, in pages. To see whether you may write to someone before you do, give `with` (a person) instead: the rule in force between you, and the conversation if there is one.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-conversation` |
| MCP | — |
| Scopes | `comm:read` |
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
    "conversationId": {
      "type": "string",
      "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
    },
    "with": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "cursor": {
      "type": "string",
      "maxLength": 120
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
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
    "conversation": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "with": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "parties": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "minItems": 2,
          "maxItems": 2
        },
        "watching": {
          "type": "boolean"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "lastMessageAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "unread": {
          "type": "integer",
          "minimum": 0
        },
        "rule": {
          "type": "object",
          "properties": {
            "code": {
              "enum": [
                "staff",
                "adult",
                "minor",
                "guardian",
                "peers",
                "none"
              ]
            },
            "allowed": {
              "type": "boolean"
            },
            "rule": {
              "enum": [
                "self",
                "not_member",
                "no_relation",
                "learners_may_not_start",
                "peers_off",
                "minor_peers_off",
                "minor_teachers_only",
                "minor_no_staff",
                "rate",
                "empty",
                "observer",
                "scope_unit",
                "scope_class",
                "unit_unknown",
                "class_unknown",
                "no_audience",
                "no_recipients",
                "too_many_recipients",
                "send_at_past",
                "send_at_far",
                "not_scheduled",
                "erasing"
              ]
            },
            "contact": {
              "enum": [
                "teachers",
                "staff",
                "none"
              ]
            },
            "by": {
              "enum": [
                "school",
                "guardian"
              ]
            },
            "guardianSees": {
              "type": "boolean"
            },
            "observers": {
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "outsideSchoolHours": {
              "enum": [
                "allowed"
              ]
            }
          },
          "required": [
            "code",
            "allowed",
            "guardianSees",
            "observers",
            "outsideSchoolHours"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "with",
        "parties",
        "watching",
        "lastMessageAt",
        "unread",
        "rule"
      ],
      "additionalProperties": false
    },
    "rule": {
      "type": "object",
      "properties": {
        "code": {
          "enum": [
            "staff",
            "adult",
            "minor",
            "guardian",
            "peers",
            "none"
          ]
        },
        "allowed": {
          "type": "boolean"
        },
        "rule": {
          "enum": [
            "self",
            "not_member",
            "no_relation",
            "learners_may_not_start",
            "peers_off",
            "minor_peers_off",
            "minor_teachers_only",
            "minor_no_staff",
            "rate",
            "empty",
            "observer",
            "scope_unit",
            "scope_class",
            "unit_unknown",
            "class_unknown",
            "no_audience",
            "no_recipients",
            "too_many_recipients",
            "send_at_past",
            "send_at_far",
            "not_scheduled",
            "erasing"
          ]
        },
        "contact": {
          "enum": [
            "teachers",
            "staff",
            "none"
          ]
        },
        "by": {
          "enum": [
            "school",
            "guardian"
          ]
        },
        "guardianSees": {
          "type": "boolean"
        },
        "observers": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "outsideSchoolHours": {
          "enum": [
            "allowed"
          ]
        }
      },
      "required": [
        "code",
        "allowed",
        "guardianSees",
        "observers",
        "outsideSchoolHours"
      ],
      "additionalProperties": false
    },
    "messages": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ms_[A-Za-z0-9_-]{6,64}$"
          },
          "conversationId": {
            "type": "string",
            "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
          },
          "authorId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "body": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "mine": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "conversationId",
          "authorId",
          "body",
          "createdAt",
          "mine"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "maxLength": 120
    }
  },
  "required": [
    "rule",
    "messages"
  ],
  "additionalProperties": false
}
```

Example (learner): Read it

```json
{"tenantId":"tn_abc123","conversationId":"cn_abc12345"}
```

## `comm.get_messaging_rules`

The school’s rules for conversations (every member reads them) and, for a guardian, their own rules for each ward of theirs (the defaults where they set none).

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-messaging-rules` |
| MCP | — |
| Scopes | `comm:read` |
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
    "school": {
      "type": "object",
      "properties": {
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "learnersMayMessageLearners": {
          "type": "boolean"
        },
        "learnersMayStart": {
          "type": "boolean"
        },
        "minorContact": {
          "enum": [
            "teachers",
            "staff"
          ]
        },
        "outsideSchoolHours": {
          "enum": [
            "allowed"
          ]
        },
        "revision": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "tenantId",
        "learnersMayMessageLearners",
        "learnersMayStart",
        "minorContact",
        "outsideSchoolHours",
        "revision"
      ],
      "additionalProperties": false
    },
    "wards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "wardId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "staffContact": {
            "enum": [
              "school",
              "teachers",
              "none"
            ]
          },
          "peers": {
            "type": "boolean"
          },
          "sees": {
            "type": "boolean"
          }
        },
        "required": [
          "wardId",
          "staffContact",
          "peers",
          "sees"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "school",
    "wards"
  ],
  "additionalProperties": false
}
```

Example (guardian): The rules

```json
{"tenantId":"tn_abc123"}
```

## `comm.get_notifications`

Your notifications, newest first, in pages, with how many are unread and what became of their e-mails: each names its kind and the ids it is about; the app says it in your language.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-notifications` |
| MCP | — |
| Scopes | `comm:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "unreadOnly": {
      "type": "boolean"
    },
    "cursor": {
      "type": "string",
      "maxLength": 120
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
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
    "notifications": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^nt_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "share.proposed",
              "share.ended",
              "class.posted",
              "enrol.joined",
              "assign.published",
              "assign.graded",
              "assign.resubmit",
              "assign.peer_review",
              "tutor.report",
              "tutor.reminder",
              "comm.announcement",
              "comm.message",
              "office.booked",
              "office.cancelled",
              "office.reminder",
              "grades.report",
              "tdev.observation",
              "wellbeing.escalated",
              "wellbeing.contact",
              "wellbeing.role",
              "sso.sign_in_held",
              "roster.attention",
              "comm.announcement_missed",
              "cred.issued",
              "cred.revoked",
              "integ.lti_platform"
            ]
          },
          "params": {
            "type": "object",
            "description": "the ids the notification is about (a contract, a class and a post, an invitation)"
          },
          "subject": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "link": {
            "type": "string",
            "pattern": "^#/inst/[A-Za-z0-9_/-]{0,200}$"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "readAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "deliveries": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "channel": {
                  "enum": [
                    "email",
                    "push"
                  ]
                },
                "status": {
                  "enum": [
                    "pending",
                    "sending",
                    "sent",
                    "failed",
                    "skipped"
                  ]
                },
                "dueAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "sentAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "channel",
                "status",
                "dueAt"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "tenantId",
          "kind",
          "params",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "unread": {
      "type": "integer",
      "minimum": 0
    },
    "next": {
      "type": "string",
      "maxLength": 120
    }
  },
  "required": [
    "notifications",
    "unread"
  ],
  "additionalProperties": false
}
```

Example (learner): What is new

```json
{"unreadOnly":true}
```

## `comm.get_office_hours`

A member of the staff’s office hours (yours without staffId): their windows, days off, notice and horizon. Links to video calls are shown only to the person; others see them on their bookings.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-office-hours` |
| MCP | — |
| Scopes | `comm:read` |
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
    "staffId": {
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
    "staffId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "timeZone": {
      "type": "string"
    },
    "windows": {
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
          },
          "slotMinutes": {
            "type": "integer",
            "minimum": 5,
            "maximum": 240
          },
          "capacity": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50
          },
          "place": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "room",
                  "video"
                ]
              },
              "resourceId": {
                "type": "string",
                "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
              },
              "roomName": {
                "type": "string"
              },
              "url": {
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
        "required": [
          "day",
          "start",
          "end",
          "slotMinutes",
          "capacity",
          "place"
        ],
        "additionalProperties": false
      }
    },
    "exceptions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "on": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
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
          "on"
        ],
        "additionalProperties": false
      }
    },
    "noticeHours": {
      "type": "integer",
      "minimum": 0
    },
    "horizonDays": {
      "type": "integer",
      "minimum": 1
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
    "staffId",
    "timeZone",
    "windows",
    "exceptions",
    "noticeHours",
    "horizonDays",
    "publishedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (guardian): When does the maths teacher see families?

```json
{"tenantId":"tn_abc123","staffId":"p_teacher1"}
```

## `comm.get_preferences`

Your choices: per kind, the channels besides the app; your quiet hours and time zone; the language of your e-mails.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-preferences` |
| MCP | — |
| Scopes | `comm:read` |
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
    "channels": {
      "type": "object",
      "properties": {
        "share.proposed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "share.ended": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "class.posted": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "enrol.joined": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.published": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.graded": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.resubmit": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.peer_review": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tutor.report": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tutor.reminder": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.announcement": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.message": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.booked": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.cancelled": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.reminder": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "grades.report": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tdev.observation": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.escalated": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.contact": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.role": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "sso.sign_in_held": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "roster.attention": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.announcement_missed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "cred.issued": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "cred.revoked": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "integ.lti_platform": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        }
      },
      "additionalProperties": false
    },
    "quiet": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "to": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        }
      },
      "required": [
        "from",
        "to"
      ],
      "additionalProperties": false
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "type": "string",
      "pattern": "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$"
    }
  },
  "required": [
    "channels",
    "timeZone",
    "locale"
  ],
  "additionalProperties": false
}
```

Example (learner): My choices

```json
{}
```

## `comm.get_push_key`

The server's Web Push key (VAPID, base64url), for the browser's pushManager.subscribe(); available is false when push is not set up.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-push-key` |
| MCP | — |
| Scopes | `comm:read` |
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
    "available": {
      "type": "boolean"
    },
    "publicKey": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{86,88}$"
    }
  },
  "required": [
    "available"
  ],
  "additionalProperties": false
}
```

Example (learner): The key

```json
{}
```

## `comm.get_push_state`

Whether this device gets pushes (its endpoint is subscribed on the server) and whether it gets them for you, not for another account that signed in on it before. The tenant names the screen asking; pushes are per person and device.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/get-push-state` |
| MCP | — |
| Scopes | `comm:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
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
    "endpoint": {
      "type": "string",
      "minLength": 9,
      "maxLength": 1000
    }
  },
  "required": [
    "endpoint"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "subscribed": {
      "type": "boolean"
    },
    "accountMatches": {
      "type": "boolean"
    }
  },
  "required": [
    "subscribed",
    "accountMatches"
  ],
  "additionalProperties": false
}
```

Example (learner): Is this browser mine?

```json
{"endpoint":"https://fcm.googleapis.com/fcm/send/abc123"}
```

## `comm.list_announcements`

Announcements, newest first, in pages: those that reached you (received), and those you may manage — yours, your unit’s, your class’s, all of them for a manager — in every state (managed). Without a choice, both.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/list-announcements` |
| MCP | — |
| Scopes | `comm:read` |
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
    "received": {
      "type": "boolean"
    },
    "managed": {
      "type": "boolean"
    },
    "cursor": {
      "type": "string",
      "maxLength": 120
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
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
    "announcements": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "scope": {
            "enum": [
              "school",
              "unit",
              "class"
            ]
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "audience": {
            "type": "array",
            "items": {
              "enum": [
                "staff",
                "learners",
                "guardians"
              ]
            },
            "minItems": 1,
            "maxItems": 3
          },
          "title": {
            "type": "string"
          },
          "body": {
            "type": "string"
          },
          "status": {
            "enum": [
              "scheduled",
              "published",
              "cancelled",
              "failed"
            ]
          },
          "sendAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "cancelledAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "recipients": {
            "type": "integer",
            "minimum": 0
          },
          "createdBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "editable": {
            "type": "boolean"
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "scope",
          "audience",
          "title",
          "body",
          "status",
          "sendAt",
          "recipients",
          "createdBy",
          "createdAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "maxLength": 120
    }
  },
  "required": [
    "announcements"
  ],
  "additionalProperties": false
}
```

Example (guardian): What the school said

```json
{"tenantId":"tn_abc123","received":true}
```

## `comm.list_bookings`

Bookings of office hours you may read that overlap a span (at most 92 days): yours as the member of the staff, the person it is for or the one who booked, and — as a guardian — your ward’s, unless you opted out of reading their conversations. A manager reads a staff member’s (staffId).

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/list-bookings` |
| MCP | — |
| Scopes | `comm:read` |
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
    },
    "staffId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "cancelled": {
      "type": "boolean"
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
    "bookings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "staffId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "attendeeId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "bookedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "watching": {
            "type": "boolean"
          },
          "startsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "endsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "capacity": {
            "type": "integer",
            "minimum": 1
          },
          "place": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "room",
                  "video"
                ]
              },
              "resourceId": {
                "type": "string",
                "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
              },
              "roomName": {
                "type": "string"
              },
              "url": {
                "type": "string",
                "maxLength": 2000
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          },
          "note": {
            "type": "string"
          },
          "status": {
            "enum": [
              "confirmed",
              "cancelled"
            ]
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
          "cause": {
            "enum": [
              "cancelled",
              "rescheduled",
              "withdrawn"
            ]
          },
          "reason": {
            "type": "string"
          },
          "rescheduledFrom": {
            "type": "string",
            "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
          },
          "rescheduledTo": {
            "type": "string",
            "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "staffId",
          "attendeeId",
          "bookedBy",
          "watching",
          "startsAt",
          "endsAt",
          "capacity",
          "place",
          "status",
          "bookedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "bookings"
  ],
  "additionalProperties": false
}
```

Example (teacher): My week

```json
{"tenantId":"tn_abc123","from":"2027-01-11T00:00:00Z","to":"2027-01-18T00:00:00Z"}
```

## `comm.list_conversations`

Your conversations in the school, newest message first, in pages: each with the other person, how many messages you have not read and the rule in force (shown on top of it). A guardian also sees their ward’s conversations with staff (watching), unless they opted out.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/list-conversations` |
| MCP | — |
| Scopes | `comm:read` |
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
    "cursor": {
      "type": "string",
      "maxLength": 120
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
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
    "conversations": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "with": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "parties": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "minItems": 2,
            "maxItems": 2
          },
          "watching": {
            "type": "boolean"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "lastMessageAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "unread": {
            "type": "integer",
            "minimum": 0
          },
          "rule": {
            "type": "object",
            "properties": {
              "code": {
                "enum": [
                  "staff",
                  "adult",
                  "minor",
                  "guardian",
                  "peers",
                  "none"
                ]
              },
              "allowed": {
                "type": "boolean"
              },
              "rule": {
                "enum": [
                  "self",
                  "not_member",
                  "no_relation",
                  "learners_may_not_start",
                  "peers_off",
                  "minor_peers_off",
                  "minor_teachers_only",
                  "minor_no_staff",
                  "rate",
                  "empty",
                  "observer",
                  "scope_unit",
                  "scope_class",
                  "unit_unknown",
                  "class_unknown",
                  "no_audience",
                  "no_recipients",
                  "too_many_recipients",
                  "send_at_past",
                  "send_at_far",
                  "not_scheduled",
                  "erasing"
                ]
              },
              "contact": {
                "enum": [
                  "teachers",
                  "staff",
                  "none"
                ]
              },
              "by": {
                "enum": [
                  "school",
                  "guardian"
                ]
              },
              "guardianSees": {
                "type": "boolean"
              },
              "observers": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              },
              "outsideSchoolHours": {
                "enum": [
                  "allowed"
                ]
              }
            },
            "required": [
              "code",
              "allowed",
              "guardianSees",
              "observers",
              "outsideSchoolHours"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "id",
          "tenantId",
          "with",
          "parties",
          "watching",
          "lastMessageAt",
          "unread",
          "rule"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "maxLength": 120
    }
  },
  "required": [
    "conversations"
  ],
  "additionalProperties": false
}
```

Example (teacher): My messages

```json
{"tenantId":"tn_abc123"}
```

## `comm.mark_conversation_read`

Mark a conversation read up to now (a mark only moves forward).

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/mark-conversation-read` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `ConversationRead` |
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
    "conversationId": {
      "type": "string",
      "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "conversationId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "conversationId": {
      "type": "string",
      "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
    },
    "readAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "conversationId",
    "readAt"
  ],
  "additionalProperties": false
}
```

Example (learner): Read

```json
{"tenantId":"tn_abc123","conversationId":"cn_abc12345"}
```

## `comm.mark_read`

Mark your notifications read: those named, or all of them.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/mark-read` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `NotificationsRead` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "ids": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^nt_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 100
    },
    "all": {
      "type": "boolean"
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
    "read": {
      "type": "integer",
      "minimum": 0
    },
    "unread": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "read",
    "unread"
  ],
  "additionalProperties": false
}
```

Example (learner): All read

```json
{"all":true}
```

## `comm.publish_office_hours`

Publish your office hours (a member of the staff): weekly windows on your clock, each cut into slots of a length for a number of people, in a room of the school or behind a link to a video call in an outside app; days off; the notice you want and how far ahead people may book. The school’s calendar holds (no slot on holidays, on days that are not school days, or outside its terms). A booking whose slot is gone is cancelled and its people told. Replaces what you published (give the revision you read).

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/publish-office-hours` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `OfficeHoursPublished`, `SlotCancelled` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "windows": {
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
          },
          "slotMinutes": {
            "type": "integer",
            "minimum": 5,
            "maximum": 240
          },
          "capacity": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50
          },
          "place": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "room",
                  "video"
                ]
              },
              "resourceId": {
                "type": "string",
                "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
              },
              "url": {
                "type": "string",
                "minLength": 8,
                "maxLength": 2000
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "day",
          "start",
          "end",
          "slotMinutes",
          "place"
        ],
        "additionalProperties": false
      },
      "maxItems": 40
    },
    "exceptions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "on": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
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
          "on"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    },
    "noticeHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 336
    },
    "horizonDays": {
      "type": "integer",
      "minimum": 1,
      "maximum": 180
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "windows"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "officeHours": {
      "type": "object",
      "properties": {
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "staffId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "timeZone": {
          "type": "string"
        },
        "windows": {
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
              },
              "slotMinutes": {
                "type": "integer",
                "minimum": 5,
                "maximum": 240
              },
              "capacity": {
                "type": "integer",
                "minimum": 1,
                "maximum": 50
              },
              "place": {
                "type": "object",
                "properties": {
                  "kind": {
                    "enum": [
                      "room",
                      "video"
                    ]
                  },
                  "resourceId": {
                    "type": "string",
                    "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
                  },
                  "roomName": {
                    "type": "string"
                  },
                  "url": {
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
            "required": [
              "day",
              "start",
              "end",
              "slotMinutes",
              "capacity",
              "place"
            ],
            "additionalProperties": false
          }
        },
        "exceptions": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "on": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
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
              "on"
            ],
            "additionalProperties": false
          }
        },
        "noticeHours": {
          "type": "integer",
          "minimum": 0
        },
        "horizonDays": {
          "type": "integer",
          "minimum": 1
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
        "staffId",
        "timeZone",
        "windows",
        "exceptions",
        "noticeHours",
        "horizonDays",
        "publishedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "withdrawn": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "officeHours",
    "withdrawn"
  ],
  "additionalProperties": false
}
```

Example (teacher): Tuesday afternoons in room 12, 15 minutes each

```json
{"tenantId":"tn_abc123","timeZone":"Europe/Athens","windows":[{"day":2,"start":"14:00","end":"16:00","slotMinutes":15,"capacity":1,"place":{"kind":"room","resourceId":"rs_room012"}}],"noticeHours":12}
```

## `comm.reschedule_slot`

Move a booking to another slot of the same office hours, in one step: the new slot is booked and the old one given back, or nothing changes.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/reschedule-slot` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `SlotRescheduled` |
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
      "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
    },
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
    "tenantId",
    "bookingId",
    "startsAt",
    "endsAt"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "booking": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "staffId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "attendeeId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "bookedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "watching": {
          "type": "boolean"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "endsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "capacity": {
          "type": "integer",
          "minimum": 1
        },
        "place": {
          "type": "object",
          "properties": {
            "kind": {
              "enum": [
                "room",
                "video"
              ]
            },
            "resourceId": {
              "type": "string",
              "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
            },
            "roomName": {
              "type": "string"
            },
            "url": {
              "type": "string",
              "maxLength": 2000
            }
          },
          "required": [
            "kind"
          ],
          "additionalProperties": false
        },
        "note": {
          "type": "string"
        },
        "status": {
          "enum": [
            "confirmed",
            "cancelled"
          ]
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
        "cause": {
          "enum": [
            "cancelled",
            "rescheduled",
            "withdrawn"
          ]
        },
        "reason": {
          "type": "string"
        },
        "rescheduledFrom": {
          "type": "string",
          "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
        },
        "rescheduledTo": {
          "type": "string",
          "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "staffId",
        "attendeeId",
        "bookedBy",
        "watching",
        "startsAt",
        "endsAt",
        "capacity",
        "place",
        "status",
        "bookedAt"
      ],
      "additionalProperties": false
    },
    "replaced": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "staffId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "attendeeId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "bookedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "watching": {
          "type": "boolean"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "endsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "capacity": {
          "type": "integer",
          "minimum": 1
        },
        "place": {
          "type": "object",
          "properties": {
            "kind": {
              "enum": [
                "room",
                "video"
              ]
            },
            "resourceId": {
              "type": "string",
              "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
            },
            "roomName": {
              "type": "string"
            },
            "url": {
              "type": "string",
              "maxLength": 2000
            }
          },
          "required": [
            "kind"
          ],
          "additionalProperties": false
        },
        "note": {
          "type": "string"
        },
        "status": {
          "enum": [
            "confirmed",
            "cancelled"
          ]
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
        "cause": {
          "enum": [
            "cancelled",
            "rescheduled",
            "withdrawn"
          ]
        },
        "reason": {
          "type": "string"
        },
        "rescheduledFrom": {
          "type": "string",
          "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
        },
        "rescheduledTo": {
          "type": "string",
          "pattern": "^ob_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "staffId",
        "attendeeId",
        "bookedBy",
        "watching",
        "startsAt",
        "endsAt",
        "capacity",
        "place",
        "status",
        "bookedAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "booking",
    "replaced"
  ],
  "additionalProperties": false
}
```

Example (learner): Half an hour later

```json
{"tenantId":"tn_abc123","bookingId":"ob_abc12345","startsAt":"2027-01-12T14:30:00+02:00","endsAt":"2027-01-12T14:45:00+02:00"}
```

## `comm.schedule_announcement`

Schedule an announcement for a time to come (at least a minute ahead, at most a year), or change one that is still scheduled (with its revision): its time, recipients, title or text. It goes by itself when its time comes; until then it can be changed or cancelled. An agent’s call waits until a person approves that very call (human oversight): nothing an AI writes reaches people without a person’s approval.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/schedule-announcement` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `AnnouncementScheduled` |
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
    "scope": {
      "enum": [
        "school",
        "unit",
        "class"
      ]
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "audience": {
      "type": "array",
      "items": {
        "enum": [
          "staff",
          "learners",
          "guardians"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "body": {
      "type": "string",
      "minLength": 1,
      "maxLength": 4000,
      "pattern": "\\S"
    },
    "announcementId": {
      "type": "string",
      "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "sendAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "sendAt"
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
      "pattern": "^an_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "scope": {
      "enum": [
        "school",
        "unit",
        "class"
      ]
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "audience": {
      "type": "array",
      "items": {
        "enum": [
          "staff",
          "learners",
          "guardians"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "title": {
      "type": "string"
    },
    "body": {
      "type": "string"
    },
    "status": {
      "enum": [
        "scheduled",
        "published",
        "cancelled",
        "failed"
      ]
    },
    "sendAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "recipients": {
      "type": "integer",
      "minimum": 0
    },
    "createdBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "editable": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "scope",
    "audience",
    "title",
    "body",
    "status",
    "sendAt",
    "recipients",
    "createdBy",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): A reminder to 2B’s families on Monday morning

```json
{"tenantId":"tn_abc123","scope":"class","classId":"cl_2b000001","audience":["guardians"],"title":"Museum visit","body":"Please sign the form for Wednesday’s visit.","sendAt":"2027-03-01T08:00:00+02:00"}
```

## `comm.send_message`

Write to a person of the school: in a conversation of yours, or to someone (the conversation of the two of you is started the first time). The school’s rules and, for a learner under 18, their guardians’ decide who may write to whom; the rule in force comes back with the conversation, and a refusal names it. At most 4000 characters, 30 messages a minute; any hour of the day. An agent’s call waits until a person approves that very call (human oversight): nothing an AI writes reaches people without a person’s approval.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/send-message` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `MessageSent` |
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
    "conversationId": {
      "type": "string",
      "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
    },
    "to": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "body": {
      "type": "string",
      "minLength": 1,
      "maxLength": 4000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "body"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "conversation": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "with": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "parties": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "minItems": 2,
          "maxItems": 2
        },
        "watching": {
          "type": "boolean"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "lastMessageAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "unread": {
          "type": "integer",
          "minimum": 0
        },
        "rule": {
          "type": "object",
          "properties": {
            "code": {
              "enum": [
                "staff",
                "adult",
                "minor",
                "guardian",
                "peers",
                "none"
              ]
            },
            "allowed": {
              "type": "boolean"
            },
            "rule": {
              "enum": [
                "self",
                "not_member",
                "no_relation",
                "learners_may_not_start",
                "peers_off",
                "minor_peers_off",
                "minor_teachers_only",
                "minor_no_staff",
                "rate",
                "empty",
                "observer",
                "scope_unit",
                "scope_class",
                "unit_unknown",
                "class_unknown",
                "no_audience",
                "no_recipients",
                "too_many_recipients",
                "send_at_past",
                "send_at_far",
                "not_scheduled",
                "erasing"
              ]
            },
            "contact": {
              "enum": [
                "teachers",
                "staff",
                "none"
              ]
            },
            "by": {
              "enum": [
                "school",
                "guardian"
              ]
            },
            "guardianSees": {
              "type": "boolean"
            },
            "observers": {
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "outsideSchoolHours": {
              "enum": [
                "allowed"
              ]
            }
          },
          "required": [
            "code",
            "allowed",
            "guardianSees",
            "observers",
            "outsideSchoolHours"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "with",
        "parties",
        "watching",
        "lastMessageAt",
        "unread",
        "rule"
      ],
      "additionalProperties": false
    },
    "message": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ms_[A-Za-z0-9_-]{6,64}$"
        },
        "conversationId": {
          "type": "string",
          "pattern": "^cn_[A-Za-z0-9_-]{6,64}$"
        },
        "authorId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "body": {
          "type": "string"
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "mine": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "conversationId",
        "authorId",
        "body",
        "createdAt",
        "mine"
      ],
      "additionalProperties": false
    },
    "started": {
      "type": "boolean"
    }
  },
  "required": [
    "conversation",
    "message",
    "started"
  ],
  "additionalProperties": false
}
```

Example (guardian): A question to the maths teacher

```json
{"tenantId":"tn_abc123","to":"p_teacher1","body":"Could we talk about the test on Thursday?"}
```

## `comm.set_guardian_rules`

As a guardian, set your rules for a ward under 18: who on the staff may converse with them (as the school says, their teachers only, or nobody — then staff write to you), whether they may converse with other learners, and whether you see their conversations with staff (on by default). They only ever narrow the school’s rules. What you leave out stays as it was.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/set-guardian-rules` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `GuardianMessagingRulesSet` |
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
    "wardId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "staffContact": {
      "enum": [
        "school",
        "teachers",
        "none"
      ]
    },
    "peers": {
      "type": "boolean"
    },
    "sees": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "wardId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "wardId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "staffContact": {
      "enum": [
        "school",
        "teachers",
        "none"
      ]
    },
    "peers": {
      "type": "boolean"
    },
    "sees": {
      "type": "boolean"
    }
  },
  "required": [
    "wardId",
    "staffContact",
    "peers",
    "sees"
  ],
  "additionalProperties": false
}
```

Example (guardian): I do not need to read them

```json
{"tenantId":"tn_abc123","wardId":"p_child1","sees":false}
```

## `comm.set_messaging_rules`

Set the school’s rules for conversations (a manager): whether learners may write to other learners of their classes, whether learners may start a conversation with staff (they may always answer), and who on the staff may converse with a learner under 18 (their teachers, or any staff; a guardian may narrow it). What you leave out stays as it was.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/set-messaging-rules` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `MessagingRulesSet` |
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
    "learnersMayMessageLearners": {
      "type": "boolean"
    },
    "learnersMayStart": {
      "type": "boolean"
    },
    "minorContact": {
      "enum": [
        "teachers",
        "staff"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 0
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
    "learnersMayMessageLearners": {
      "type": "boolean"
    },
    "learnersMayStart": {
      "type": "boolean"
    },
    "minorContact": {
      "enum": [
        "teachers",
        "staff"
      ]
    },
    "outsideSchoolHours": {
      "enum": [
        "allowed"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "learnersMayMessageLearners",
    "learnersMayStart",
    "minorContact",
    "outsideSchoolHours",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Any staff may write to minors

```json
{"tenantId":"tn_abc123","minorContact":"staff"}
```

## `comm.set_preferences`

Choose, per kind, the channels besides the app (every notification reaches the app), quiet hours in your time zone (e-mail and push wait until they end) and the language of your e-mails. What you leave out stays as it was.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/set-preferences` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `NotificationPreferencesSet` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "channels": {
      "type": "object",
      "properties": {
        "share.proposed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "share.ended": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "class.posted": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "enrol.joined": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.published": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.graded": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.resubmit": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.peer_review": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tutor.report": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tutor.reminder": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.announcement": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.message": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.booked": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.cancelled": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.reminder": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "grades.report": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tdev.observation": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.escalated": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.contact": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.role": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "sso.sign_in_held": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "roster.attention": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.announcement_missed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "cred.issued": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "cred.revoked": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "integ.lti_platform": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        }
      },
      "additionalProperties": false
    },
    "quiet": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "to": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        }
      },
      "required": [
        "from",
        "to"
      ],
      "additionalProperties": false
    },
    "noQuiet": {
      "type": "boolean"
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "type": "string",
      "pattern": "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$"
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
    "channels": {
      "type": "object",
      "properties": {
        "share.proposed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "share.ended": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "class.posted": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "enrol.joined": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.published": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.graded": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.resubmit": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "assign.peer_review": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tutor.report": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tutor.reminder": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.announcement": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.message": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.booked": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.cancelled": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "office.reminder": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "grades.report": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "tdev.observation": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.escalated": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.contact": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "wellbeing.role": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "sso.sign_in_held": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "roster.attention": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "comm.announcement_missed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "cred.issued": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "cred.revoked": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "integ.lti_platform": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        }
      },
      "additionalProperties": false
    },
    "quiet": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "to": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        }
      },
      "required": [
        "from",
        "to"
      ],
      "additionalProperties": false
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "type": "string",
      "pattern": "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$"
    }
  },
  "required": [
    "channels",
    "timeZone",
    "locale"
  ],
  "additionalProperties": false
}
```

Example (learner): Quiet at night, in Athens

```json
{"quiet":{"from":"22:00","to":"07:00"},"timeZone":"Europe/Athens","channels":{"class.posted":["email"]}}
```

## `comm.subscribe_push`

Get your notifications as pushes on this device too (the browser's push subscription: its endpoint and keys). You keep your 10 newest devices; push goes only where your choices name it.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/subscribe-push` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `PushSubscribed` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "endpoint": {
      "type": "string",
      "minLength": 9,
      "maxLength": 1000,
      "pattern": "^https://"
    },
    "keys": {
      "type": "object",
      "properties": {
        "p256dh": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_-]{86,88}={0,2}$"
        },
        "auth": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_-]{21,24}={0,2}$"
        }
      },
      "required": [
        "p256dh",
        "auth"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "endpoint",
    "keys"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "devices": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "devices"
  ],
  "additionalProperties": false
}
```

Example (learner): This browser

```json
{"endpoint":"https://fcm.googleapis.com/fcm/send/abc123","keys":{"p256dh":"BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM","auth":"tBHItJI5svbpez7KI4CCXg"}}
```

## `comm.unsubscribe_push`

Stop pushes to one of your devices (its endpoint).

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/unsubscribe-push` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `PushUnsubscribed` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "endpoint": {
      "type": "string",
      "minLength": 9,
      "maxLength": 1000
    }
  },
  "required": [
    "endpoint"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "removed": {
      "type": "boolean"
    },
    "devices": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "removed",
    "devices"
  ],
  "additionalProperties": false
}
```

Example (learner): Not on this browser

```json
{"endpoint":"https://fcm.googleapis.com/fcm/send/abc123"}
```
