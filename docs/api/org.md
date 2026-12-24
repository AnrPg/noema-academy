# Organisations

Generated from the operation registry. Do not edit.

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

## `org.get_features`

Which of the tenant’s features are on — teacher development (tdev), lesson planning (plan) and the pedagogy policy at run time (pedagogy) — each the setting <feature>.enabled: off when the platform’s operator switched it off for every tenant (level platform; it wins over the tenant’s switch), else the tenant’s switch when a manager set one (level tenant; tenantSwitch), else the platform’s level (the operator’s, or the default). Each names the operations its switch governs. Any member reads them.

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
              "pedagogy"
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
              "lessons"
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

## `org.set_feature`

Switch one of the tenant’s features on or off (the setting <feature>.enabled at the tenant’s level): tdev, plan or pedagogy. Off hides the feature from everyone — its operations are refused with the reason switched_off — and keeps every row of it; on again, it is all there. A tenant’s on does not override the platform’s off (org.get_features says which level decides). Set to the value it has, nothing changes (reason noop, no event). For the tenant’s owner and admins.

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
        "pedagogy"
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
        "pedagogy"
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
              "lessons"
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
              "lessons"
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
