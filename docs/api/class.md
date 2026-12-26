# class

Generated from the operation registry. Do not edit.

## `class.add_assistant`

Add an assistant to a class: they are one of its members and help (they see the class), they do not run or grade it. A teacher, staff member, admin or owner of the tenant. Its teachers, a manager, or a role in the class’s unit that allows adding class staff. Adding them again changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/add-assistant` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `AssistantAdded` |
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
    "classId",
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "role": {
      "enum": [
        "maker",
        "teacher",
        "coteacher",
        "assistant"
      ]
    },
    "since": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "personId",
    "role",
    "since"
  ],
  "additionalProperties": false
}
```

Example (teacher): Eva assists in 2B

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","personId":"p_eva"}
```

## `class.add_coteacher`

Add a co-teacher to a class: they teach it with its teachers (they see and run it as a teacher does). A teacher, admin or owner of the tenant. Its teachers, a manager, or a role in the class’s unit that allows adding class staff. Adding them again changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/add-coteacher` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `CoteacherAdded` |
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
    "classId",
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "role": {
      "enum": [
        "maker",
        "teacher",
        "coteacher",
        "assistant"
      ]
    },
    "since": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "personId",
    "role",
    "since"
  ],
  "additionalProperties": false
}
```

Example (teacher): Nikos co-teaches 2B

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","personId":"p_nikos"}
```

## `class.attach_roadmap`

Attach a shared Roadmap to a class as its material: each member’s app adds it to their library. Attaching it again changes nothing. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/attach-roadmap` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `ClassRoadmapAttached` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "classId",
    "roadmapId",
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "roadmap": {
      "type": "object",
      "properties": {
        "roadmapId": {
          "type": "string",
          "pattern": "^c[a-z0-9]{2,30}$"
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "attachedBy": {
          "type": "string"
        },
        "attachedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "roadmapId",
        "title",
        "attachedBy",
        "attachedAt"
      ],
      "additionalProperties": false
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "classId",
    "roadmap",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): The term’s Roadmap

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","roadmapId":"cphys2","title":"Mechanics"}
```

## `class.create_space`

Make a class space in the tenant: a stream, its material (Roadmaps) and a vault folder. Its maker is its first teacher; people join it through an invitation that names it (enrol.create_invitation). A manager or a teacher of the tenant.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/create-space` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `ClassSpaceCreated` |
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
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "unitId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{1,64}$"
    }
  },
  "required": [
    "tenantId",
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
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "unitId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{1,64}$"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "vaultFolder": {
      "type": "string"
    },
    "teacher": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "createdBy",
    "createdAt",
    "vaultFolder",
    "teacher"
  ],
  "additionalProperties": false
}
```

Example (teacher): A class for Year 2

```json
{"tenantId":"tn_abc123","title":"Physics, Year 2"}
```

## `class.export_ics`

The same lessons as class.get_timetable as an iCalendar file (RFC 5545, times in UTC) to import into a calendar app once. A calendar that stays up to date is a feed of its own (integ.get_feed_url).

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/export-ics` |
| MCP | `noema_class_export_ics` |
| Scopes | `class:read` |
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
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "teacherId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "resourceId": {
      "type": "string",
      "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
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
    "filename": {
      "type": "string"
    },
    "contentType": {
      "enum": [
        "text/calendar"
      ]
    },
    "ics": {
      "type": "string"
    },
    "count": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "filename",
    "contentType",
    "ics",
    "count"
  ],
  "additionalProperties": false
}
```

Example (teacher): My lessons into my calendar

```json
{"tenantId":"tn_abc123","from":"2027-01-11","to":"2027-02-28"}
```

## `class.get_space`

A class: its title, its vault folder, the Roadmaps attached to it (each member’s app adds them to their library) and its members (the caller alone, unless a teacher of it or a manager).

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/get-space` |
| MCP | `noema_class_get_space` |
| Scopes | `class:read` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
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
    "space": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "unitId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_-]{1,64}$"
        },
        "createdBy": {
          "type": "string"
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "vaultFolder": {
          "type": "string"
        },
        "teacher": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "createdBy",
        "createdAt",
        "vaultFolder",
        "teacher"
      ],
      "additionalProperties": false
    },
    "roadmaps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "roadmapId": {
            "type": "string",
            "pattern": "^c[a-z0-9]{2,30}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "attachedBy": {
            "type": "string"
          },
          "attachedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "roadmapId",
          "title",
          "attachedBy",
          "attachedAt"
        ],
        "additionalProperties": false
      }
    },
    "members": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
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
          "since": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "personId",
          "role",
          "since"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "space",
    "roadmaps",
    "members"
  ],
  "additionalProperties": false
}
```

Example (learner): Open a class

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `class.get_stream`

A class’s stream, newest first, at most 50 posts a page (next: the cursor of the next page), with its pinned posts on the first page. Its members and the tenant’s managers.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/get-stream` |
| MCP | `noema_class_get_stream` |
| Scopes | `class:read` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "cursor": {
      "type": "string",
      "pattern": "^[0-9]{1,18}$"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 50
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
    "pinned": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "authorId": {
            "type": "string"
          },
          "body": {
            "type": "string",
            "minLength": 1,
            "maxLength": 10000
          },
          "attachments": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "pack",
                    "roadmap",
                    "vault",
                    "link"
                  ]
                },
                "ref": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 2000
                },
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              },
              "required": [
                "kind",
                "ref",
                "title"
              ],
              "additionalProperties": false
            },
            "maxItems": 10
          },
          "pinned": {
            "type": "boolean"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "classId",
          "authorId",
          "body",
          "attachments",
          "pinned",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "posts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "authorId": {
            "type": "string"
          },
          "body": {
            "type": "string",
            "minLength": 1,
            "maxLength": 10000
          },
          "attachments": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "pack",
                    "roadmap",
                    "vault",
                    "link"
                  ]
                },
                "ref": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 2000
                },
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              },
              "required": [
                "kind",
                "ref",
                "title"
              ],
              "additionalProperties": false
            },
            "maxItems": 10
          },
          "pinned": {
            "type": "boolean"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "classId",
          "authorId",
          "body",
          "attachments",
          "pinned",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "pattern": "^[0-9]{1,18}$"
    }
  },
  "required": [
    "posts"
  ],
  "additionalProperties": false
}
```

Example (learner): What is new in my class

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `class.get_timetable`

A week (or any span up to 62 days) of lessons: the caller’s own (the classes they learn or teach in and the lessons they teach) by default; a class’s (its members and the managers; with its timetable), a teacher’s (themselves and the tenant’s staff) or a room’s (any member). Each lesson with its day and times in the tenant’s time zone, the exact instants, its teacher and its room.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/get-timetable` |
| MCP | `noema_class_get_timetable` |
| Scopes | `class:read` |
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
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "teacherId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "resourceId": {
      "type": "string",
      "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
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
    "view": {
      "enum": [
        "me",
        "class",
        "teacher",
        "room"
      ]
    },
    "timeZone": {
      "type": "string"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "meetings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^mt_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "classTitle": {
            "type": "string"
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "starts": {
            "type": "string",
            "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
          },
          "ends": {
            "type": "string",
            "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "to": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "teacherId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "resourceId": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          },
          "room": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "classId",
          "day",
          "starts",
          "ends",
          "from",
          "to",
          "teacherId"
        ],
        "additionalProperties": false
      }
    },
    "timetable": {
      "type": "object",
      "properties": {
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "timeZone": {
          "type": "string"
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "until": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "revision": {
          "type": "integer",
          "minimum": 0
        },
        "slots": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^ts_[A-Za-z0-9_-]{6,64}$"
              },
              "weekday": {
                "type": "integer",
                "minimum": 1,
                "maximum": 7
              },
              "starts": {
                "type": "string",
                "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
              },
              "ends": {
                "type": "string",
                "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
              },
              "teacherId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "resourceId": {
                "type": "string",
                "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
              }
            },
            "required": [
              "id",
              "weekday",
              "starts",
              "ends",
              "teacherId"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "classId",
        "timeZone",
        "revision",
        "slots"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "view",
    "timeZone",
    "from",
    "to",
    "meetings"
  ],
  "additionalProperties": false
}
```

Example (learner): My week

```json
{"tenantId":"tn_abc123","from":"2027-01-11","to":"2027-01-17"}
```

Example (admin): Room 12 this week

```json
{"tenantId":"tn_abc123","from":"2027-01-11","to":"2027-01-17","resourceId":"rs_room012"}
```

## `class.list_spaces`

The classes of a tenant the caller belongs to: a learner’s, a guardian’s or a teacher’s own; every class for a manager. Newest first.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/list-spaces` |
| MCP | `noema_class_list_spaces` |
| Scopes | `class:read` |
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
    "spaces": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "unitId": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,64}$"
          },
          "createdBy": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "vaultFolder": {
            "type": "string"
          },
          "teacher": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "tenantId",
          "title",
          "createdBy",
          "createdAt",
          "vaultFolder",
          "teacher"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "spaces"
  ],
  "additionalProperties": false
}
```

Example (learner): My classes

```json
{"tenantId":"tn_abc123"}
```

## `class.list_staff`

Who teaches and helps in a class: the person who made it, the teachers who joined it, its co-teachers and its assistants, each once (the strongest place first). The class’s members and the managers read it.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/list-staff` |
| MCP | `noema_class_list_staff` |
| Scopes | `class:read` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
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
    "staff": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "role": {
            "enum": [
              "maker",
              "teacher",
              "coteacher",
              "assistant"
            ]
          },
          "since": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "personId",
          "role",
          "since"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "classId",
    "staff"
  ],
  "additionalProperties": false
}
```

Example (learner): Who teaches 2B?

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `class.post`

Post in a class’s stream: text (at most 10000 characters), up to 10 attachments (a pack, a Roadmap, a file of the class’s vault folder, a web page), pinned or not. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/post` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `ClassPostCreated` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "body": {
      "type": "string",
      "minLength": 1,
      "maxLength": 10000
    },
    "attachments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "pack",
              "roadmap",
              "vault",
              "link"
            ]
          },
          "ref": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2000
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "kind",
          "ref",
          "title"
        ],
        "additionalProperties": false
      },
      "maxItems": 10
    },
    "pinned": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "classId",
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
      "type": "string"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "authorId": {
      "type": "string"
    },
    "body": {
      "type": "string",
      "minLength": 1,
      "maxLength": 10000
    },
    "attachments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "pack",
              "roadmap",
              "vault",
              "link"
            ]
          },
          "ref": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2000
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "kind",
          "ref",
          "title"
        ],
        "additionalProperties": false
      },
      "maxItems": 10
    },
    "pinned": {
      "type": "boolean"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "classId",
    "authorId",
    "body",
    "attachments",
    "pinned",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Announce the next topic

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","body":"Next week: Newton’s laws. Read chapter 3 first.","pinned":true}
```

## `class.set_timetable`

Set a class’s weekly timetable from a day until a day: its slots (a weekday, a start and an end in the tenant’s time zone, the teacher — one of the class’s teachers, the caller by default — and the room). It gives a lesson for each slot on every school day of the class’s calendar (holidays and days outside a term are skipped); each lesson with a room reserves it. Lessons that already began stay; later ones of the old timetable go and give their rooms back. Refused when a teacher teaches elsewhere then (teacher_clash) or a room is taken (room_clash), naming the first clash. A teacher of the class or a manager. Refused when the revision moved on (0: the first).

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/set-timetable` |
| MCP | `noema_class_set_timetable` |
| Scopes | `class:write` |
| Emits | `TimetableChanged` |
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
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "until": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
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
            "type": "string",
            "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
          },
          "ends": {
            "type": "string",
            "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
          },
          "teacherId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "resourceId": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "required": [
          "weekday",
          "starts",
          "ends"
        ],
        "additionalProperties": false
      },
      "maxItems": 40
    }
  },
  "required": [
    "tenantId",
    "classId",
    "revision",
    "from",
    "until",
    "slots"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "timetable": {
      "type": "object",
      "properties": {
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "timeZone": {
          "type": "string"
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "until": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "revision": {
          "type": "integer",
          "minimum": 0
        },
        "slots": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^ts_[A-Za-z0-9_-]{6,64}$"
              },
              "weekday": {
                "type": "integer",
                "minimum": 1,
                "maximum": 7
              },
              "starts": {
                "type": "string",
                "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
              },
              "ends": {
                "type": "string",
                "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
              },
              "teacherId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "resourceId": {
                "type": "string",
                "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
              }
            },
            "required": [
              "id",
              "weekday",
              "starts",
              "ends",
              "teacherId"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "classId",
        "timeZone",
        "revision",
        "slots"
      ],
      "additionalProperties": false
    },
    "meetings": {
      "type": "integer",
      "minimum": 0
    },
    "replaced": {
      "type": "integer",
      "minimum": 0
    },
    "skippedDays": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "timetable",
    "meetings",
    "replaced",
    "skippedDays"
  ],
  "additionalProperties": false
}
```

Example (teacher): Maths on Monday and Thursday mornings in room 12

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","revision":0,"from":"2027-01-11","until":"2027-06-15","slots":[{"weekday":1,"starts":"08:15","ends":"09:00","resourceId":"rs_room012"},{"weekday":4,"starts":"10:10","ends":"10:55","resourceId":"rs_room012"}]}
```
