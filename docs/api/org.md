# Organisations

Generated from the operation registry. Do not edit.

## `org.add_resource`

Add a room, lab, hall or piece of equipment, kept by a unit or by the whole tenant, with its capacity and its place: campus, building, floor, the floor plan’s picture and its point on it (x, y from 0 to 1, from the top left), so it can be picked on a map. Whoever may keep rooms in that unit (the whole tenant’s: a manager).

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/add-resource` |
| MCP | `noema_org_add_resource` |
| Scopes | `org:write` |
| Emits | `ResourceAdded` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "room",
        "lab",
        "hall",
        "equipment",
        "other"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "capacity": {
      "type": "integer",
      "minimum": 1,
      "maximum": 10000
    },
    "place": {
      "type": "object",
      "properties": {
        "campus": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "\\S"
        },
        "building": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "\\S"
        },
        "floor": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "\\S"
        },
        "plan": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "^(https://|vault:)\\S+$"
        },
        "x": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "y": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "kind",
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
      "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "room",
        "lab",
        "hall",
        "equipment",
        "other"
      ]
    },
    "name": {
      "type": "string"
    },
    "capacity": {
      "type": "integer",
      "minimum": 1
    },
    "place": {
      "type": "object",
      "properties": {
        "campus": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "\\S"
        },
        "building": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "\\S"
        },
        "floor": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "\\S"
        },
        "plan": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "^(https://|vault:)\\S+$"
        },
        "x": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "y": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        }
      },
      "additionalProperties": false
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "kind",
    "name",
    "place",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Room 12 on the first floor

```json
{"tenantId":"tn_abc123","kind":"room","name":"Room 12","capacity":28,"place":{"campus":"Main","building":"A","floor":"1","plan":"vault:plans/a1.png","x":0.42,"y":0.18}}
```

## `org.archive_unit`

Archive a unit: it leaves the tree’s everyday view and nothing new goes into it; its data, roles and calendar stay. Only once every unit below it is archived; never the root. Refused when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/archive-unit` |
| MCP | `noema_org_archive_unit` |
| Scopes | `org:write` |
| Emits | `OrgUnitArchived` |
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
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "unitId",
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
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "parentId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "school",
        "section",
        "department",
        "other",
        "class"
      ]
    },
    "name": {
      "type": "string"
    },
    "code": {
      "type": "string"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "active",
        "archived"
      ]
    },
    "depth": {
      "type": "integer",
      "minimum": 0
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "archivedAt": {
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
    "kind",
    "name",
    "status",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Last year’s 3A

```json
{"tenantId":"tn_abc123","unitId":"ou_3a2026x","revision":2}
```

## `org.cancel_reservation`

Cancel an active reservation: the room is free again at that time. The person who reserved it, a manager, or whoever keeps the room’s unit. Cancelling twice changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/cancel-reservation` |
| MCP | `noema_org_cancel_reservation` |
| Scopes | `org:write` |
| Emits | `ReservationCancelled` |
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
    "reservationId": {
      "type": "string",
      "pattern": "^rv_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "reservationId"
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
      "pattern": "^rv_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "resourceId": {
      "type": "string",
      "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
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
      "type": "string"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reservedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "reservedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "status": {
      "enum": [
        "active",
        "cancelled"
      ]
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "resourceId",
    "from",
    "to",
    "title",
    "reservedBy",
    "reservedAt",
    "status"
  ],
  "additionalProperties": false
}
```

Example (teacher): The test moved

```json
{"tenantId":"tn_abc123","reservationId":"rv_abc12345"}
```

## `org.close_term`

Close an open term: it stays in the calendar as closed and is never opened again. Whoever may keep the calendar there.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/close-term` |
| MCP | `noema_org_close_term` |
| Scopes | `org:write` |
| Emits | `TermClosed` |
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
    "periodId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "periodId"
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
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "term",
        "holiday",
        "exam_period",
        "event"
      ]
    },
    "name": {
      "type": "string"
    },
    "startsOn": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "endsOn": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "colour": {
      "type": "string",
      "pattern": "^#[0-9a-fA-F]{6}$"
    },
    "status": {
      "enum": [
        "planned",
        "open",
        "closed"
      ]
    },
    "inherited": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "unitId",
    "kind",
    "name",
    "startsOn",
    "endsOn",
    "colour",
    "inherited"
  ],
  "additionalProperties": false
}
```

Example (admin): The first term ends

```json
{"tenantId":"tn_abc123","periodId":"cp_term0001"}
```

## `org.create_tenant`

Create a tenant (a tutor’s practice, a centre, a school or a university) with its kind’s defaults; the caller becomes its owner. A person may create a tutor’s practice (up to 30 people); the other kinds are created by the platform. The platform’s service names the person who owns the new tenant (ownerId) and never becomes a member itself.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/create-tenant` |
| MCP | `noema_org_create_tenant` |
| Scopes | `org:write` |
| Emits | `TenantCreated` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Za-z]{2}$"
    },
    "ownerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "kind",
    "name",
    "country"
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
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Z]{2}$"
    },
    "status": {
      "enum": [
        "active",
        "suspended"
      ]
    },
    "enabled": {
      "type": "boolean"
    },
    "maxMembers": {
      "type": "integer",
      "minimum": 1
    },
    "structure": {
      "enum": [
        "single",
        "units"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "kind",
    "name",
    "country",
    "status",
    "enabled",
    "maxMembers",
    "structure",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): A private tutor sets up their practice

```json
{"kind":"tutor","name":"Maria’s Greek lessons","country":"GR"}
```

Example (teacher): A school needs the platform

```json
{"kind":"school","name":"Lyceum","country":"GR"}
```

Example (service): The platform opens a school for its head teacher

```json
{"kind":"school","name":"Lyceum","country":"GR","ownerId":"p_head"}
```

## `org.create_unit`

Add a unit to a school’s tree: first its root (kind school, no parent; a manager), then sections, departments and other units below an active unit, and class units as leaves, each linked to one class space (classId). Whoever may manage units at the parent (a manager, or a role given there or above) adds it. At most 12 below the root; a tenant of one level has no units.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/create-unit` |
| MCP | `noema_org_create_unit` |
| Scopes | `org:write` |
| Emits | `OrgUnitCreated` |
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
    "parentId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "school",
        "section",
        "department",
        "other",
        "class"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "code": {
      "type": "string",
      "minLength": 1,
      "maxLength": 32,
      "pattern": "\\S"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "kind",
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
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "parentId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "school",
        "section",
        "department",
        "other",
        "class"
      ]
    },
    "name": {
      "type": "string"
    },
    "code": {
      "type": "string"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "active",
        "archived"
      ]
    },
    "depth": {
      "type": "integer",
      "minimum": 0
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "archivedAt": {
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
    "kind",
    "name",
    "status",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): The school itself

```json
{"tenantId":"tn_abc123","kind":"school","name":"Lyceum of Athens"}
```

Example (admin): The upper section

```json
{"tenantId":"tn_abc123","parentId":"ou_root001","kind":"section","name":"Upper section"}
```

Example (teacher): Class 2B in the maths department

```json
{"tenantId":"tn_abc123","parentId":"ou_maths01","kind":"class","name":"2B","classId":"cl_abc123"}
```

## `org.define_calendar`

Save a unit’s own calendar as a whole: its school days of the week and the list of its periods (a period with its id keeps it, one without is new, one left out goes; an open term is never left out). Each period has a kind, a name, its first and last day and a colour (left out: a random colour not in use yet is suggested). Periods may overlap; a new term starts planned. Whoever may keep the calendar there. Refused when the revision moved on (0: the first save).

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/define-calendar` |
| MCP | `noema_org_define_calendar` |
| Scopes | `org:write` |
| Emits | `CalendarDefined` |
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
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "schoolDays": {
      "type": "array",
      "items": {
        "type": "integer",
        "minimum": 1,
        "maximum": 7
      },
      "minItems": 1,
      "maxItems": 7
    },
    "periods": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "term",
              "holiday",
              "exam_period",
              "event"
            ]
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120,
            "pattern": "\\S"
          },
          "startsOn": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "endsOn": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "colour": {
            "type": "string",
            "pattern": "^#[0-9a-fA-F]{6}$"
          }
        },
        "required": [
          "kind",
          "name",
          "startsOn",
          "endsOn"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "revision",
    "periods"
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "timeZone": {
      "type": "string"
    },
    "today": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "schoolDays": {
      "type": "array",
      "items": {
        "type": "integer",
        "minimum": 1,
        "maximum": 7
      }
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "periods": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "term",
              "holiday",
              "exam_period",
              "event"
            ]
          },
          "name": {
            "type": "string"
          },
          "startsOn": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "endsOn": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "colour": {
            "type": "string",
            "pattern": "^#[0-9a-fA-F]{6}$"
          },
          "status": {
            "enum": [
              "planned",
              "open",
              "closed"
            ]
          },
          "inherited": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "unitId",
          "kind",
          "name",
          "startsOn",
          "endsOn",
          "colour",
          "inherited"
        ],
        "additionalProperties": false
      }
    },
    "currentTerm": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "days": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "weekday": {
            "type": "integer",
            "minimum": 1,
            "maximum": 7
          },
          "schoolDay": {
            "type": "boolean"
          },
          "inTerm": {
            "type": "boolean"
          },
          "holiday": {
            "type": "boolean"
          },
          "examPeriod": {
            "type": "boolean"
          },
          "periods": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
            }
          }
        },
        "required": [
          "day",
          "weekday",
          "schoolDay",
          "inTerm",
          "holiday",
          "examPeriod",
          "periods"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "timeZone",
    "today",
    "schoolDays",
    "revision",
    "periods"
  ],
  "additionalProperties": false
}
```

Example (admin): The first term, Christmas and the January exams

```json
{"tenantId":"tn_abc123","unitId":"ou_root001","revision":0,"periods":[{"kind":"term","name":"First term","startsOn":"2026-09-11","endsOn":"2027-01-31","colour":"#1f6feb"},{"kind":"holiday","name":"Christmas","startsOn":"2026-12-24","endsOn":"2027-01-07"},{"kind":"exam_period","name":"January exams","startsOn":"2027-01-15","endsOn":"2027-01-31"}]}
```

## `org.find_free_resource`

The rooms and resources free for the whole of a span (at most 31 days), by name, optionally of one unit, kind, campus or building, or with room for at least so many. Any member asks.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/find-free-resource` |
| MCP | `noema_org_find_free_resource` |
| Scopes | `org:read` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "room",
        "lab",
        "hall",
        "equipment",
        "other"
      ]
    },
    "campus": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
    },
    "building": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
    },
    "minCapacity": {
      "type": "integer",
      "minimum": 1,
      "maximum": 10000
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
    "resources": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "room",
              "lab",
              "hall",
              "equipment",
              "other"
            ]
          },
          "name": {
            "type": "string"
          },
          "capacity": {
            "type": "integer",
            "minimum": 1
          },
          "place": {
            "type": "object",
            "properties": {
              "campus": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "\\S"
              },
              "building": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "\\S"
              },
              "floor": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "\\S"
              },
              "plan": {
                "type": "string",
                "minLength": 1,
                "maxLength": 500,
                "pattern": "^(https://|vault:)\\S+$"
              },
              "x": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "y": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              }
            },
            "additionalProperties": false
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "kind",
          "name",
          "place",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "resources"
  ],
  "additionalProperties": false
}
```

Example (teacher): A room for 25 on Monday morning

```json
{"tenantId":"tn_abc123","from":"2027-03-01T08:00:00+02:00","to":"2027-03-01T10:00:00+02:00","minCapacity":25}
```

## `org.get_calendar`

A unit’s academic calendar in the tenant’s time zone: its school days of the week and the periods of its own calendar and of every unit above it (terms with their state, holidays, exam periods, events; each with its colour; they may overlap), today and the open term. With from and to (at most 62 days), each day: is it a school day, in a term, a holiday, in an exam period, and which periods hold it. No unit: the root’s. Any member reads it.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-calendar` |
| MCP | `noema_org_get_calendar` |
| Scopes | `org:read` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "timeZone": {
      "type": "string"
    },
    "today": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "schoolDays": {
      "type": "array",
      "items": {
        "type": "integer",
        "minimum": 1,
        "maximum": 7
      }
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "periods": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "term",
              "holiday",
              "exam_period",
              "event"
            ]
          },
          "name": {
            "type": "string"
          },
          "startsOn": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "endsOn": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "colour": {
            "type": "string",
            "pattern": "^#[0-9a-fA-F]{6}$"
          },
          "status": {
            "enum": [
              "planned",
              "open",
              "closed"
            ]
          },
          "inherited": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "unitId",
          "kind",
          "name",
          "startsOn",
          "endsOn",
          "colour",
          "inherited"
        ],
        "additionalProperties": false
      }
    },
    "currentTerm": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "days": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "weekday": {
            "type": "integer",
            "minimum": 1,
            "maximum": 7
          },
          "schoolDay": {
            "type": "boolean"
          },
          "inTerm": {
            "type": "boolean"
          },
          "holiday": {
            "type": "boolean"
          },
          "examPeriod": {
            "type": "boolean"
          },
          "periods": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
            }
          }
        },
        "required": [
          "day",
          "weekday",
          "schoolDay",
          "inTerm",
          "holiday",
          "examPeriod",
          "periods"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "timeZone",
    "today",
    "schoolDays",
    "revision",
    "periods"
  ],
  "additionalProperties": false
}
```

Example (teacher): This school year

```json
{"tenantId":"tn_abc123"}
```

Example (learner): Is there school next week?

```json
{"tenantId":"tn_abc123","from":"2027-03-01","to":"2027-03-07"}
```

## `org.get_features`

Which of the tenant’s features are on — teacher development (tdev), lesson planning (plan), the pedagogy policy at run time (pedagogy) and a school’s structure (school: units, roles per unit, calendar, branding, rooms) — each the setting <feature>.enabled: off when the platform’s operator switched it off for every tenant (level platform; it wins over the tenant’s switch), else the tenant’s switch when a manager set one (level tenant; tenantSwitch), else the platform’s level (the operator’s, or the default). Each names the operations its switch governs. Any member reads them.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-features` |
| MCP | `noema_org_get_features` |
| Scopes | `org:read` |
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
    "features": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "feature": {
            "enum": [
              "tdev",
              "plan",
              "pedagogy",
              "school",
              "enrolment",
              "library",
              "sso",
              "schedule",
              "lessons",
              "comm",
              "calendar",
              "workload",
              "oral_checks",
              "exams",
              "office",
              "exam_diagnosis",
              "early_warning",
              "progress_reports",
              "normalisation",
              "portfolio",
              "lti",
              "programmes",
              "school_reports",
              "course_evaluation",
              "report_exports",
              "programme_learning",
              "lrs",
              "wellbeing_alerts",
              "graduation",
              "credentials",
              "qa_exports"
            ]
          },
          "enabled": {
            "type": "boolean"
          },
          "level": {
            "enum": [
              "platform",
              "tenant"
            ]
          },
          "tenantSwitch": {
            "type": "boolean"
          },
          "setAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "operations": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z]+\\.[a-z_]+$"
            }
          }
        },
        "required": [
          "feature",
          "enabled",
          "level",
          "operations"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "features"
  ],
  "additionalProperties": false
}
```

Example (teacher): Is lesson planning on?

```json
{"tenantId":"tn_abc123"}
```

## `org.get_settings`

A tenant’s settings: its time zone, the language its messages default to, its currency, its usual lesson, its free-cancellation notice, the day its week starts and what it teaches. Until a manager saves them, they are the country’s defaults (saved: false, revision 0). Any member reads them. The words it renamed for itself come as terms (each a term of the app, a language and its word; empty: the words of its kind).

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-settings` |
| MCP | `noema_org_get_settings` |
| Scopes | `org:read` |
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
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Za-z]{3}$"
    },
    "lessonMinutes": {
      "type": "integer",
      "minimum": 15,
      "maximum": 240
    },
    "freeCancelHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 168
    },
    "weekStart": {
      "enum": [
        1,
        7
      ]
    },
    "subjects": {
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 200
      },
      "maxItems": 50
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "enum": [
              "class",
              "classes",
              "learner",
              "learners",
              "teacher",
              "teachers",
              "unit",
              "units",
              "period",
              "periods",
              "assignment",
              "assignments",
              "client",
              "clients",
              "lesson",
              "lessons",
              "programme",
              "programmes",
              "course",
              "courses"
            ]
          },
          "locale": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "word": {
            "type": "string",
            "minLength": 1,
            "maxLength": 60,
            "pattern": "^[^\\u0000-\\u001f\\u007f-\\u009f]*\\S[^\\u0000-\\u001f\\u007f-\\u009f]*$"
          }
        },
        "required": [
          "term",
          "locale",
          "word"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    },
    "saved": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "tenantId",
    "timeZone",
    "locale",
    "currency",
    "lessonMinutes",
    "freeCancelHours",
    "weekStart",
    "subjects",
    "terms",
    "saved",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Read my practice’s settings

```json
{"tenantId":"tn_abc123"}
```

## `org.get_setup`

How far a tenant is set up, step by step — settings saved, the DPA signed, an invitation out, learners in — with the next step, the learners and the seats left. Only its owner or an admin.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-setup` |
| MCP | `noema_org_get_setup` |
| Scopes | `org:read` |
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
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "step": {
            "enum": [
              "settings",
              "dpa",
              "invite",
              "learners"
            ]
          },
          "done": {
            "type": "boolean"
          }
        },
        "required": [
          "step",
          "done"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "enum": [
        "settings",
        "dpa",
        "invite",
        "learners"
      ]
    },
    "done": {
      "type": "boolean"
    },
    "learners": {
      "type": "integer",
      "minimum": 0
    },
    "seatsLeft": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "steps",
    "done",
    "learners",
    "seatsLeft"
  ],
  "additionalProperties": false
}
```

Example (teacher): What is left to set up?

```json
{"tenantId":"tn_abc123"}
```

## `org.get_tenant`

One tenant the caller belongs to; any other tenant answers as not found.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-tenant` |
| MCP | `noema_org_get_tenant` |
| Scopes | `org:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "id"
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
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Z]{2}$"
    },
    "status": {
      "enum": [
        "active",
        "suspended"
      ]
    },
    "enabled": {
      "type": "boolean"
    },
    "maxMembers": {
      "type": "integer",
      "minimum": 1
    },
    "structure": {
      "enum": [
        "single",
        "units"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "kind",
    "name",
    "country",
    "status",
    "enabled",
    "maxMembers",
    "structure",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Read my practice

```json
{"id":"tn_abc123"}
```

## `org.get_tree`

A school’s unit tree: every unit (the school itself, its sections, departments and classes), parents before children, each with its depth below the root. Archived units only with archived: true. Any member reads it.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-tree` |
| MCP | `noema_org_get_tree` |
| Scopes | `org:read` |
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
    "archived": {
      "type": "boolean"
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
    "rootId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "units": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "parentId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "school",
              "section",
              "department",
              "other",
              "class"
            ]
          },
          "name": {
            "type": "string"
          },
          "code": {
            "type": "string"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "status": {
            "enum": [
              "active",
              "archived"
            ]
          },
          "depth": {
            "type": "integer",
            "minimum": 0
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "archivedAt": {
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
          "kind",
          "name",
          "status",
          "createdAt",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "units"
  ],
  "additionalProperties": false
}
```

Example (admin): The school’s structure

```json
{"tenantId":"tn_abc123"}
```

## `org.get_unit`

One unit with its path from the root (a breadcrumb), the units right below it, the roles given in it and the roles given above it that hold in it too (inherited). A person sees the roles given to them; whoever may give roles there, and the managers, see them all.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-unit` |
| MCP | `noema_org_get_unit` |
| Scopes | `org:read` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "unitId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "unit": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "parentId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "school",
            "section",
            "department",
            "other",
            "class"
          ]
        },
        "name": {
          "type": "string"
        },
        "code": {
          "type": "string"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "depth": {
          "type": "integer",
          "minimum": 0
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "archivedAt": {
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
        "kind",
        "name",
        "status",
        "createdAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "path": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "name": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "school",
              "section",
              "department",
              "other",
              "class"
            ]
          }
        },
        "required": [
          "id",
          "name",
          "kind"
        ],
        "additionalProperties": false
      }
    },
    "children": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "parentId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "school",
              "section",
              "department",
              "other",
              "class"
            ]
          },
          "name": {
            "type": "string"
          },
          "code": {
            "type": "string"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "status": {
            "enum": [
              "active",
              "archived"
            ]
          },
          "depth": {
            "type": "integer",
            "minimum": 0
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "archivedAt": {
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
          "kind",
          "name",
          "status",
          "createdAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "roles": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ur_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "role": {
            "type": "string",
            "pattern": "^(admin|teacher|staff|counsellor|wellbeing_reviewer|rl_[A-Za-z0-9_-]{6,64})$"
          },
          "roleName": {
            "type": "string"
          },
          "actions": {
            "type": "array",
            "items": {
              "enum": [
                "unit.manage",
                "role.assign",
                "calendar.manage",
                "resource.manage",
                "resource.reserve",
                "class.staff",
                "learner.view",
                "learner.assess",
                "enrolment.manage",
                "record.support",
                "library.approve",
                "announcement.publish",
                "learning.overview",
                "wellbeing.review",
                "wellbeing.counsel"
              ]
            }
          },
          "grantedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "grantedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "revokedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "unitId",
          "personId",
          "role",
          "actions",
          "grantedAt"
        ],
        "additionalProperties": false
      }
    },
    "inherited": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ur_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "role": {
            "type": "string",
            "pattern": "^(admin|teacher|staff|counsellor|wellbeing_reviewer|rl_[A-Za-z0-9_-]{6,64})$"
          },
          "roleName": {
            "type": "string"
          },
          "actions": {
            "type": "array",
            "items": {
              "enum": [
                "unit.manage",
                "role.assign",
                "calendar.manage",
                "resource.manage",
                "resource.reserve",
                "class.staff",
                "learner.view",
                "learner.assess",
                "enrolment.manage",
                "record.support",
                "library.approve",
                "announcement.publish",
                "learning.overview",
                "wellbeing.review",
                "wellbeing.counsel"
              ]
            }
          },
          "grantedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "grantedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "revokedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "unitId",
          "personId",
          "role",
          "actions",
          "grantedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "unit",
    "path",
    "children",
    "roles",
    "inherited"
  ],
  "additionalProperties": false
}
```

Example (admin): The upper section

```json
{"tenantId":"tn_abc123","unitId":"ou_upper01"}
```

## `org.list_reservations`

The active reservations of up to 50 rooms or resources in a span (at most 31 days), by start: one room’s week, or several rooms side by side. Any member sees when a room is taken.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/list-reservations` |
| MCP | `noema_org_list_reservations` |
| Scopes | `org:read` |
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
    "resourceIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 50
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
    "resourceIds",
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
    "reservations": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rv_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "resourceId": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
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
            "type": "string"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "reservedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "reservedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "status": {
            "enum": [
              "active",
              "cancelled"
            ]
          },
          "cancelledAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "resourceId",
          "from",
          "to",
          "title",
          "reservedBy",
          "reservedAt",
          "status"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "reservations"
  ],
  "additionalProperties": false
}
```

Example (teacher): Room 12 this week

```json
{"tenantId":"tn_abc123","resourceIds":["rs_room0012"],"from":"2027-03-01T00:00:00+02:00","to":"2027-03-08T00:00:00+02:00"}
```

## `org.list_resources`

A tenant’s rooms and resources, by name, optionally of one unit (with the whole tenant’s), kind, campus or building; with the floor plans they sit on (campus, building, floor, picture), for picking a room from a list or on a map. Any member reads them.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/list-resources` |
| MCP | `noema_org_list_resources` |
| Scopes | `org:read` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "room",
        "lab",
        "hall",
        "equipment",
        "other"
      ]
    },
    "campus": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
    },
    "building": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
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
    "resources": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "room",
              "lab",
              "hall",
              "equipment",
              "other"
            ]
          },
          "name": {
            "type": "string"
          },
          "capacity": {
            "type": "integer",
            "minimum": 1
          },
          "place": {
            "type": "object",
            "properties": {
              "campus": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "\\S"
              },
              "building": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "\\S"
              },
              "floor": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "\\S"
              },
              "plan": {
                "type": "string",
                "minLength": 1,
                "maxLength": 500,
                "pattern": "^(https://|vault:)\\S+$"
              },
              "x": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "y": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              }
            },
            "additionalProperties": false
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "kind",
          "name",
          "place",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "plans": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "campus": {
            "type": "string"
          },
          "building": {
            "type": "string"
          },
          "floor": {
            "type": "string"
          },
          "plan": {
            "type": "string"
          }
        },
        "required": [
          "plan"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "resources",
    "plans"
  ],
  "additionalProperties": false
}
```

Example (teacher): The rooms of building A

```json
{"tenantId":"tn_abc123","building":"A"}
```

## `org.move_unit`

Move a unit, with everything below it, under another active unit; its id, its roles and its calendar stay, and the roles given above it now come from its new place. Never below itself, never the root. The caller manages units where it is and where it goes. Refused when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/move-unit` |
| MCP | `noema_org_move_unit` |
| Scopes | `org:write` |
| Emits | `OrgUnitMoved` |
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
    "parentId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "parentId",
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
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "parentId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "school",
        "section",
        "department",
        "other",
        "class"
      ]
    },
    "name": {
      "type": "string"
    },
    "code": {
      "type": "string"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "active",
        "archived"
      ]
    },
    "depth": {
      "type": "integer",
      "minimum": 0
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "archivedAt": {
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
    "kind",
    "name",
    "status",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): The physics department moves to the upper section

```json
{"tenantId":"tn_abc123","unitId":"ou_phys001","parentId":"ou_upper01","revision":1}
```

## `org.open_term`

Open a planned term of a unit’s calendar: the term work happens in. One term of a calendar is open at a time (close the other first). Whoever may keep the calendar there.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/open-term` |
| MCP | `noema_org_open_term` |
| Scopes | `org:write` |
| Emits | `TermOpened` |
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
    "periodId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "periodId"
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
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "term",
        "holiday",
        "exam_period",
        "event"
      ]
    },
    "name": {
      "type": "string"
    },
    "startsOn": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "endsOn": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "colour": {
      "type": "string",
      "pattern": "^#[0-9a-fA-F]{6}$"
    },
    "status": {
      "enum": [
        "planned",
        "open",
        "closed"
      ]
    },
    "inherited": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "unitId",
    "kind",
    "name",
    "startsOn",
    "endsOn",
    "colour",
    "inherited"
  ],
  "additionalProperties": false
}
```

Example (admin): The first term begins

```json
{"tenantId":"tn_abc123","periodId":"cp_term0001"}
```

## `org.reserve_resource`

Reserve a room or resource for a span (at most a day, not in the past), with a title and the class it is for. A teacher, staff member or manager, or a role in the room’s unit that allows reserving. The same room is never booked twice at one moment (the database refuses it too): an overlap is refused with the rule double_booking.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/reserve-resource` |
| MCP | `noema_org_reserve_resource` |
| Scopes | `org:write` |
| Emits | `ResourceReserved` |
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
    "resourceId": {
      "type": "string",
      "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200,
      "pattern": "\\S"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "resourceId",
    "from",
    "to",
    "title"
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
      "pattern": "^rv_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "resourceId": {
      "type": "string",
      "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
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
      "type": "string"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reservedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "reservedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "status": {
      "enum": [
        "active",
        "cancelled"
      ]
    },
    "cancelledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "resourceId",
    "from",
    "to",
    "title",
    "reservedBy",
    "reservedAt",
    "status"
  ],
  "additionalProperties": false
}
```

Example (teacher): Room 12 for 2B’s test

```json
{"tenantId":"tn_abc123","resourceId":"rs_room0012","from":"2027-03-01T08:00:00+02:00","to":"2027-03-01T09:30:00+02:00","title":"2B test"}
```

## `org.set_feature`

Switch one of the tenant’s features on or off (the setting <feature>.enabled at the tenant’s level): tdev, plan, pedagogy or school. Off hides the feature from everyone — its operations are refused with the reason switched_off — and keeps every row of it; on again, it is all there. A tenant’s on does not override the platform’s off (org.get_features says which level decides). Set to the value it has, nothing changes (reason noop, no event). For the tenant’s owner and admins.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/set-feature` |
| MCP | — |
| Scopes | `org:write` |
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
    "feature": {
      "enum": [
        "tdev",
        "plan",
        "pedagogy",
        "school",
        "enrolment",
        "library",
        "sso",
        "schedule",
        "lessons",
        "comm",
        "calendar",
        "workload",
        "oral_checks",
        "exams",
        "office",
        "exam_diagnosis",
        "early_warning",
        "progress_reports",
        "normalisation",
        "portfolio",
        "lti",
        "programmes",
        "school_reports",
        "course_evaluation",
        "report_exports",
        "programme_learning",
        "lrs",
        "wellbeing_alerts",
        "graduation",
        "credentials",
        "qa_exports"
      ]
    },
    "enabled": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "feature",
    "enabled"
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
    "feature": {
      "enum": [
        "tdev",
        "plan",
        "pedagogy",
        "school",
        "enrolment",
        "library",
        "sso",
        "schedule",
        "lessons",
        "comm",
        "calendar",
        "workload",
        "oral_checks",
        "exams",
        "office",
        "exam_diagnosis",
        "early_warning",
        "progress_reports",
        "normalisation",
        "portfolio",
        "lti",
        "programmes",
        "school_reports",
        "course_evaluation",
        "report_exports",
        "programme_learning",
        "lrs",
        "wellbeing_alerts",
        "graduation",
        "credentials",
        "qa_exports"
      ]
    },
    "enabled": {
      "type": "boolean"
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "feature",
    "enabled",
    "setAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Lesson planning off for now

```json
{"tenantId":"tn_abc123","feature":"plan","enabled":false}
```

## `org.update_settings`

Change a tenant’s settings; every field left out keeps its value (the first save starts from the country’s defaults, at revision 0). Only its owner or an admin. Refused when the revision moved on, for a time zone or currency the platform does not know, or for more than 20 subjects. The renamed words (terms, at most 200) replace the whole list, an empty list gives back the words of the tenant’s kind, and a term renamed twice in one language is refused.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/update-settings` |
| MCP | `noema_org_update_settings` |
| Scopes | `org:write` |
| Emits | `OrgSettingsChanged` |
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
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Za-z]{3}$"
    },
    "lessonMinutes": {
      "type": "integer",
      "minimum": 15,
      "maximum": 240
    },
    "freeCancelHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 168
    },
    "weekStart": {
      "enum": [
        1,
        7
      ]
    },
    "subjects": {
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 200
      },
      "maxItems": 50
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "enum": [
              "class",
              "classes",
              "learner",
              "learners",
              "teacher",
              "teachers",
              "unit",
              "units",
              "period",
              "periods",
              "assignment",
              "assignments",
              "client",
              "clients",
              "lesson",
              "lessons",
              "programme",
              "programmes",
              "course",
              "courses"
            ]
          },
          "locale": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "word": {
            "type": "string",
            "minLength": 1,
            "maxLength": 60,
            "pattern": "^[^\\u0000-\\u001f\\u007f-\\u009f]*\\S[^\\u0000-\\u001f\\u007f-\\u009f]*$"
          }
        },
        "required": [
          "term",
          "locale",
          "word"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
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
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Za-z]{3}$"
    },
    "lessonMinutes": {
      "type": "integer",
      "minimum": 15,
      "maximum": 240
    },
    "freeCancelHours": {
      "type": "integer",
      "minimum": 0,
      "maximum": 168
    },
    "weekStart": {
      "enum": [
        1,
        7
      ]
    },
    "subjects": {
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 200
      },
      "maxItems": 50
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "enum": [
              "class",
              "classes",
              "learner",
              "learners",
              "teacher",
              "teachers",
              "unit",
              "units",
              "period",
              "periods",
              "assignment",
              "assignments",
              "client",
              "clients",
              "lesson",
              "lessons",
              "programme",
              "programmes",
              "course",
              "courses"
            ]
          },
          "locale": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "word": {
            "type": "string",
            "minLength": 1,
            "maxLength": 60,
            "pattern": "^[^\\u0000-\\u001f\\u007f-\\u009f]*\\S[^\\u0000-\\u001f\\u007f-\\u009f]*$"
          }
        },
        "required": [
          "term",
          "locale",
          "word"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    },
    "saved": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "tenantId",
    "timeZone",
    "locale",
    "currency",
    "lessonMinutes",
    "freeCancelHours",
    "weekStart",
    "subjects",
    "terms",
    "saved",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): A tutor sets up their practice

```json
{"tenantId":"tn_abc123","revision":0,"lessonMinutes":45,"freeCancelHours":12,"subjects":["Mathematics","Physics"]}
```

Example (teacher): A time zone that does not exist

```json
{"tenantId":"tn_abc123","revision":1,"timeZone":"Mars/Olympus"}
```

Example (teacher): A centre says “group” for a class in Greek

```json
{"tenantId":"tn_abc123","revision":1,"terms":[{"term":"class","locale":"el","word":"ομάδα"},{"term":"classes","locale":"el","word":"ομάδες"}]}
```

Example (teacher): The same term renamed twice in one language

```json
{"tenantId":"tn_abc123","revision":1,"terms":[{"term":"class","locale":"el","word":"ομάδα"},{"term":"class","locale":"el","word":"τμήμα"}]}
```

## `org.update_tenant`

Change a tenant’s name, country or switch (enabled: false hides its institution features; the data stays). Only its owner or an admin; its status is the platform’s. Refused when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/update-tenant` |
| MCP | `noema_org_update_tenant` |
| Scopes | `org:write` |
| Emits | `TenantUpdated` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found`, `state.stale_revision` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Za-z]{2}$"
    },
    "enabled": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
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
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Z]{2}$"
    },
    "status": {
      "enum": [
        "active",
        "suspended"
      ]
    },
    "enabled": {
      "type": "boolean"
    },
    "maxMembers": {
      "type": "integer",
      "minimum": 1
    },
    "structure": {
      "enum": [
        "single",
        "units"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "kind",
    "name",
    "country",
    "status",
    "enabled",
    "maxMembers",
    "structure",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Rename the practice

```json
{"id":"tn_abc123","revision":1,"name":"Greek with Maria"}
```
