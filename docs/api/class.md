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

## `class.attach_video_link`

Attach a link to a meeting in an outside app (Zoom, Meet, Teams, Webex, Jitsi, BigBlueButton, Whereby or another, an https address): the class’s standing link (one at a time) or, with from and to (12 hours at most), one lesson’s. The app only links to it; it hosts, records and streams nothing. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/attach-video-link` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `VideoLinkAttached` |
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
    "url": {
      "type": "string",
      "minLength": 9,
      "maxLength": 2000
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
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
    "classId",
    "url"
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
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "url": {
      "type": "string"
    },
    "provider": {
      "enum": [
        "zoom",
        "meet",
        "teams",
        "webex",
        "jitsi",
        "bigbluebutton",
        "whereby",
        "other"
      ]
    },
    "title": {
      "type": "string"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "standing": {
      "type": "boolean"
    },
    "status": {
      "enum": [
        "active",
        "removed"
      ]
    },
    "addedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "addedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "removedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "classId",
    "url",
    "provider",
    "standing",
    "status",
    "addedAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class’s Meet room

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","url":"https://meet.google.com/abc-defg-hij"}
```

## `class.auto_group`

Groups the app proposes from what the class's learners know (its gradebook), each with its reason: mixed (each group spans the levels; with an outcome, each has someone who masters it), same_gap (those weakest in the same outcome together; no gap and no grades yet apart) or random. About size learners a group (2 to 10). With preview (the default) nothing changes: it answers the proposal and its seed. Without it, the proposal of that seed is formed — refused (group_overlap) when a learner is in an active group already, unless replace dissolves the class's active groups first. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/auto-group` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `GroupFormed`, `GroupDissolved` |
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
    "strategy": {
      "enum": [
        "mixed",
        "same_gap",
        "random"
      ]
    },
    "size": {
      "type": "integer",
      "minimum": 2,
      "maximum": 10
    },
    "outcome": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "seed": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{1,64}$"
    },
    "preview": {
      "type": "boolean"
    },
    "replace": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "strategy",
    "size"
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
    "seed": {
      "type": "string"
    },
    "preview": {
      "type": "boolean"
    },
    "proposal": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "members": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "reason": {
            "type": "object",
            "properties": {
              "strategy": {
                "enum": [
                  "mixed",
                  "same_gap",
                  "random"
                ]
              },
              "code": {
                "enum": [
                  "mixed",
                  "mixed_outcome",
                  "same_gap",
                  "no_gap",
                  "no_data",
                  "random"
                ]
              },
              "outcome": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "low": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "high": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              }
            },
            "required": [
              "strategy",
              "code"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "members",
          "reason"
        ],
        "additionalProperties": false
      }
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cg_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "number": {
            "type": "integer",
            "minimum": 1
          },
          "name": {
            "type": "string"
          },
          "members": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "origin": {
            "enum": [
              "teacher",
              "proposal"
            ]
          },
          "reason": {
            "type": "object",
            "properties": {
              "strategy": {
                "enum": [
                  "mixed",
                  "same_gap",
                  "random"
                ]
              },
              "code": {
                "enum": [
                  "mixed",
                  "mixed_outcome",
                  "same_gap",
                  "no_gap",
                  "no_data",
                  "random"
                ]
              },
              "outcome": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "low": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "high": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              }
            },
            "required": [
              "strategy",
              "code"
            ],
            "additionalProperties": false
          },
          "status": {
            "enum": [
              "active",
              "dissolved"
            ]
          },
          "formedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "formedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "dissolvedAt": {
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
          "classId",
          "number",
          "members",
          "origin",
          "status",
          "formedAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "dissolved": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^cg_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "classId",
    "seed",
    "preview"
  ],
  "additionalProperties": false
}
```

Example (teacher): Propose mixed groups of four

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","strategy":"mixed","size":4}
```

## `class.check_in_qr`

A learner checks in with the code of the QR on the board (the one shown now or just before): present, or late after the lesson’s threshold; it never overrides a teacher’s present or late. Checking in again changes nothing. A learner of the class.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/check-in-qr` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `AttendanceRecorded` |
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
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[0-9a-f]{8}$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "lessonId",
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "mark": {
      "enum": [
        "present",
        "late",
        "absent"
      ]
    },
    "status": {
      "enum": [
        "present",
        "late",
        "absent",
        "excused",
        "unmarked"
      ]
    },
    "minutesLate": {
      "type": "integer"
    },
    "note": {
      "type": "string"
    },
    "source": {
      "enum": [
        "teacher",
        "qr"
      ]
    },
    "markedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "excuseId": {
      "type": "string",
      "pattern": "^ax_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "learnerId",
    "status"
  ],
  "additionalProperties": false
}
```

Example (learner): Scan the board

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","lessonId":"al_abc123","code":"9f86d081"}
```

## `class.close_question`

Move the live question on: closed (no more answers) or revealed (every device sees the counts and the right answer). Never back. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/close-question` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `LiveQuestionClosed` |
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
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "questionId": {
      "type": "string",
      "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
    },
    "state": {
      "enum": [
        "closed",
        "revealed"
      ]
    }
  },
  "required": [
    "tenantId",
    "sessionId",
    "questionId",
    "state"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "ended"
      ]
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "unchanged": {
      "type": "boolean"
    },
    "pollMs": {
      "type": "integer",
      "minimum": 0
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "devices": {
      "type": "integer",
      "minimum": 0,
      "maximum": 30
    },
    "maxDevices": {
      "type": "integer"
    },
    "joined": {
      "type": "boolean"
    },
    "questions": {
      "type": "integer",
      "minimum": 0
    },
    "question": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "kind": {
          "enum": [
            "choice",
            "number",
            "text"
          ]
        },
        "prompt": {
          "type": "string"
        },
        "options": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "state": {
          "enum": [
            "open",
            "closed",
            "revealed"
          ]
        },
        "correct": {
          "type": "string"
        },
        "tolerance": {
          "type": "number"
        },
        "askedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "closedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "number",
        "kind",
        "prompt",
        "state",
        "askedAt"
      ],
      "additionalProperties": false
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "counts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "answer": {
            "type": "string"
          },
          "count": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "count"
        ],
        "additionalProperties": false
      }
    },
    "myAnswer": {
      "type": "object",
      "properties": {
        "answer": {
          "type": "string"
        },
        "answeredAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "right": {
          "type": "boolean"
        }
      },
      "required": [
        "answer",
        "answeredAt"
      ],
      "additionalProperties": false
    },
    "answers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "answer": {
            "type": "string"
          },
          "answeredAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "answer",
          "answeredAt"
        ],
        "additionalProperties": false
      }
    },
    "waiting": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "notJoined": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "sessionId",
    "classId",
    "status",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): Show the answers

```json
{"tenantId":"tn_abc123","sessionId":"lv_abc123","questionId":"lq_abc123","state":"revealed"}
```

## `class.create_group`

Form a class's standing group by hand: 1 to 10 of its learners, a name if you like; each learner in one active group of the class (group_overlap). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/create-group` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `GroupFormed` |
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
    "members": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 10
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "members"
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
      "pattern": "^cg_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "number": {
      "type": "integer",
      "minimum": 1
    },
    "name": {
      "type": "string"
    },
    "members": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "origin": {
      "enum": [
        "teacher",
        "proposal"
      ]
    },
    "reason": {
      "type": "object",
      "properties": {
        "strategy": {
          "enum": [
            "mixed",
            "same_gap",
            "random"
          ]
        },
        "code": {
          "enum": [
            "mixed",
            "mixed_outcome",
            "same_gap",
            "no_gap",
            "no_data",
            "random"
          ]
        },
        "outcome": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "low": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "high": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "strategy",
        "code"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "active",
        "dissolved"
      ]
    },
    "formedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "formedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "dissolvedAt": {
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
    "classId",
    "number",
    "members",
    "origin",
    "status",
    "formedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Anna, Babis and Chloe

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","members":["p_anna","p_babis","p_chloe"],"name":"Table 1"}
```

## `class.create_space`

Make a class space in the tenant: a stream, its material (Roadmaps) and a vault folder. Its maker is its first teacher; people join it through an invitation that names it (enrol.create_invitation). A manager or a teacher of the tenant. In a school with units, unitId places it in the tree: its own unit (of kind class) goes under that unit, as org.create_unit would put it there (the switch school on, a role there or above that allows managing units).

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/create-space` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `ClassSpaceCreated`, `OrgUnitCreated` |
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

## `class.end_live`

End the live lesson: its open question closes, no device joins or answers after; what was asked and answered stays. Ending it again changes nothing. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/end-live` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `LiveSessionEnded` |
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
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "sessionId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "ended"
      ]
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "unchanged": {
      "type": "boolean"
    },
    "pollMs": {
      "type": "integer",
      "minimum": 0
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "devices": {
      "type": "integer",
      "minimum": 0,
      "maximum": 30
    },
    "maxDevices": {
      "type": "integer"
    },
    "joined": {
      "type": "boolean"
    },
    "questions": {
      "type": "integer",
      "minimum": 0
    },
    "question": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "kind": {
          "enum": [
            "choice",
            "number",
            "text"
          ]
        },
        "prompt": {
          "type": "string"
        },
        "options": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "state": {
          "enum": [
            "open",
            "closed",
            "revealed"
          ]
        },
        "correct": {
          "type": "string"
        },
        "tolerance": {
          "type": "number"
        },
        "askedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "closedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "number",
        "kind",
        "prompt",
        "state",
        "askedAt"
      ],
      "additionalProperties": false
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "counts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "answer": {
            "type": "string"
          },
          "count": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "count"
        ],
        "additionalProperties": false
      }
    },
    "myAnswer": {
      "type": "object",
      "properties": {
        "answer": {
          "type": "string"
        },
        "answeredAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "right": {
          "type": "boolean"
        }
      },
      "required": [
        "answer",
        "answeredAt"
      ],
      "additionalProperties": false
    },
    "answers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "answer": {
            "type": "string"
          },
          "answeredAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "answer",
          "answeredAt"
        ],
        "additionalProperties": false
      }
    },
    "waiting": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "notJoined": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "sessionId",
    "classId",
    "status",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): End it

```json
{"tenantId":"tn_abc123","sessionId":"lv_abc123"}
```

## `class.excuse_absence`

Excuse a learner's absences from a class from one moment to another (31 days at most): illness, an appointment, family or other, with a note if you like. Every absence in that span reads as excused, marked before or after; the marks themselves stay. A guardian of the learner, a teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/excuse-absence` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `AbsenceExcused` |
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
    "learnerId": {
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
    },
    "kind": {
      "enum": [
        "illness",
        "appointment",
        "family",
        "other"
      ]
    },
    "note": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "learnerId",
    "from",
    "to",
    "kind"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "excuse": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ax_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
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
        },
        "kind": {
          "enum": [
            "illness",
            "appointment",
            "family",
            "other"
          ]
        },
        "note": {
          "type": "string"
        },
        "givenBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "givenAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "classId",
        "learnerId",
        "from",
        "to",
        "kind",
        "givenBy",
        "givenAt"
      ],
      "additionalProperties": false
    },
    "excused": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "excuse",
    "excused"
  ],
  "additionalProperties": false
}
```

Example (guardian): Ill on Monday

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","learnerId":"p_babis","from":"2027-01-11T00:00:00Z","to":"2027-01-12T00:00:00Z","kind":"illness"}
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

## `class.get_attendance`

Attendance: with lessonId, one lesson’s sheet (every learner of the class, marked or not); otherwise the class’s lessons from from to to (the last 30 days unless given) with a summary per learner and for the class (present, late, absent, excused, the share present). Its teachers, the managers and whoever oversees the class read it all; a learner their own; a guardian their child’s (with learnerId).

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/get-attendance` |
| MCP | `noema_class_get_attendance` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lesson": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "title": {
          "type": "string"
        },
        "lateAfterMinutes": {
          "type": "integer",
          "minimum": 0
        },
        "checkInUntil": {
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
        "classId",
        "startsAt",
        "lateAfterMinutes",
        "revision"
      ],
      "additionalProperties": false
    },
    "lessons": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "startsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "title": {
            "type": "string"
          },
          "lateAfterMinutes": {
            "type": "integer",
            "minimum": 0
          },
          "checkInUntil": {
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
          "classId",
          "startsAt",
          "lateAfterMinutes",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "lessonId": {
            "type": "string",
            "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
          },
          "lessonAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "mark": {
            "enum": [
              "present",
              "late",
              "absent"
            ]
          },
          "status": {
            "enum": [
              "present",
              "late",
              "absent",
              "excused",
              "unmarked"
            ]
          },
          "minutesLate": {
            "type": "integer"
          },
          "note": {
            "type": "string"
          },
          "source": {
            "enum": [
              "teacher",
              "qr"
            ]
          },
          "markedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "excuseId": {
            "type": "string",
            "pattern": "^ax_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "required": [
          "learnerId",
          "status"
        ],
        "additionalProperties": false
      }
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "summary": {
            "type": "object",
            "properties": {
              "lessons": {
                "type": "integer",
                "minimum": 0
              },
              "present": {
                "type": "integer",
                "minimum": 0
              },
              "late": {
                "type": "integer",
                "minimum": 0
              },
              "absent": {
                "type": "integer",
                "minimum": 0
              },
              "excused": {
                "type": "integer",
                "minimum": 0
              },
              "rate": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              }
            },
            "required": [
              "lessons",
              "present",
              "late",
              "absent",
              "excused"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "learnerId",
          "summary"
        ],
        "additionalProperties": false
      }
    },
    "summary": {
      "type": "object",
      "properties": {
        "lessons": {
          "type": "integer",
          "minimum": 0
        },
        "present": {
          "type": "integer",
          "minimum": 0
        },
        "late": {
          "type": "integer",
          "minimum": 0
        },
        "absent": {
          "type": "integer",
          "minimum": 0
        },
        "excused": {
          "type": "integer",
          "minimum": 0
        },
        "rate": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "lessons",
        "present",
        "late",
        "absent",
        "excused"
      ],
      "additionalProperties": false
    },
    "excuses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ax_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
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
          },
          "kind": {
            "enum": [
              "illness",
              "appointment",
              "family",
              "other"
            ]
          },
          "note": {
            "type": "string"
          },
          "givenBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "givenAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "classId",
          "learnerId",
          "from",
          "to",
          "kind",
          "givenBy",
          "givenAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "classId",
    "marks",
    "summary"
  ],
  "additionalProperties": false
}
```

Example (teacher): This month in 2B

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `class.get_check_in_code`

The QR check-in code the board shows now, what the QR holds (payload), and when it changes; while the check-in is open. A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/get-check-in-code` |
| MCP | — |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "lessonId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "open": {
      "type": "boolean"
    },
    "code": {
      "type": "string",
      "pattern": "^[0-9a-f]{8}$"
    },
    "payload": {
      "type": "string"
    },
    "changesAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "checkInUntil": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "lessonId",
    "open"
  ],
  "additionalProperties": false
}
```

Example (teacher): The code now

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","lessonId":"al_abc123"}
```

## `class.get_join_info`

How to join a class’s open live lesson: by the class, or by the join code a learner types. The session, its class and title, its join code and the video link for those at home. A member of the class, a manager or whoever oversees it.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/get-join-info` |
| MCP | `noema_class_get_join_info` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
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
    "live": {
      "type": "boolean"
    },
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "classTitle": {
      "type": "string"
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "devices": {
      "type": "integer",
      "minimum": 0
    },
    "maxDevices": {
      "type": "integer"
    },
    "joined": {
      "type": "boolean"
    },
    "video": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "url": {
          "type": "string"
        },
        "provider": {
          "enum": [
            "zoom",
            "meet",
            "teams",
            "webex",
            "jitsi",
            "bigbluebutton",
            "whereby",
            "other"
          ]
        },
        "title": {
          "type": "string"
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "to": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "standing": {
          "type": "boolean"
        },
        "status": {
          "enum": [
            "active",
            "removed"
          ]
        },
        "addedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "addedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "removedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "classId",
        "url",
        "provider",
        "standing",
        "status",
        "addedAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "live"
  ],
  "additionalProperties": false
}
```

Example (learner): Join with the code on the board

```json
{"tenantId":"tn_abc123","code":"482913"}
```

## `class.get_live_board`

The live lesson’s shared state, as every device reads it: the current question, how many answered, the counts (the teacher always; every device once revealed), a learner’s own answer; the teacher also sees each answer and who has not answered or joined. With since (the version a device has): unchanged and nothing more while nothing moved. pollMs says when to ask again.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/get-live-board` |
| MCP | `noema_class_get_live_board` |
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
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "since": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "sessionId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "ended"
      ]
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "unchanged": {
      "type": "boolean"
    },
    "pollMs": {
      "type": "integer",
      "minimum": 0
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "devices": {
      "type": "integer",
      "minimum": 0,
      "maximum": 30
    },
    "maxDevices": {
      "type": "integer"
    },
    "joined": {
      "type": "boolean"
    },
    "questions": {
      "type": "integer",
      "minimum": 0
    },
    "question": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "kind": {
          "enum": [
            "choice",
            "number",
            "text"
          ]
        },
        "prompt": {
          "type": "string"
        },
        "options": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "state": {
          "enum": [
            "open",
            "closed",
            "revealed"
          ]
        },
        "correct": {
          "type": "string"
        },
        "tolerance": {
          "type": "number"
        },
        "askedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "closedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "number",
        "kind",
        "prompt",
        "state",
        "askedAt"
      ],
      "additionalProperties": false
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "counts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "answer": {
            "type": "string"
          },
          "count": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "count"
        ],
        "additionalProperties": false
      }
    },
    "myAnswer": {
      "type": "object",
      "properties": {
        "answer": {
          "type": "string"
        },
        "answeredAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "right": {
          "type": "boolean"
        }
      },
      "required": [
        "answer",
        "answeredAt"
      ],
      "additionalProperties": false
    },
    "answers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "answer": {
            "type": "string"
          },
          "answeredAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "answer",
          "answeredAt"
        ],
        "additionalProperties": false
      }
    },
    "waiting": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "notJoined": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "sessionId",
    "classId",
    "status",
    "version"
  ],
  "additionalProperties": false
}
```

Example (learner): Anything new?

```json
{"tenantId":"tn_abc123","sessionId":"lv_abc123","since":7}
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

## `class.join_live`

A learner's device joins the class's open live lesson (once; joining again changes nothing); at most 30 devices (live_full). A learner of the class.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/join-live` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `LiveDeviceJoined` |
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
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "sessionId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "ended"
      ]
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "unchanged": {
      "type": "boolean"
    },
    "pollMs": {
      "type": "integer",
      "minimum": 0
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "devices": {
      "type": "integer",
      "minimum": 0,
      "maximum": 30
    },
    "maxDevices": {
      "type": "integer"
    },
    "joined": {
      "type": "boolean"
    },
    "questions": {
      "type": "integer",
      "minimum": 0
    },
    "question": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "kind": {
          "enum": [
            "choice",
            "number",
            "text"
          ]
        },
        "prompt": {
          "type": "string"
        },
        "options": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "state": {
          "enum": [
            "open",
            "closed",
            "revealed"
          ]
        },
        "correct": {
          "type": "string"
        },
        "tolerance": {
          "type": "number"
        },
        "askedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "closedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "number",
        "kind",
        "prompt",
        "state",
        "askedAt"
      ],
      "additionalProperties": false
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "counts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "answer": {
            "type": "string"
          },
          "count": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "count"
        ],
        "additionalProperties": false
      }
    },
    "myAnswer": {
      "type": "object",
      "properties": {
        "answer": {
          "type": "string"
        },
        "answeredAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "right": {
          "type": "boolean"
        }
      },
      "required": [
        "answer",
        "answeredAt"
      ],
      "additionalProperties": false
    },
    "answers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "answer": {
            "type": "string"
          },
          "answeredAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "answer",
          "answeredAt"
        ],
        "additionalProperties": false
      }
    },
    "waiting": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "notJoined": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "sessionId",
    "classId",
    "status",
    "version"
  ],
  "additionalProperties": false
}
```

Example (learner): Join

```json
{"tenantId":"tn_abc123","sessionId":"lv_abc123"}
```

## `class.list_groups`

A class’s standing groups, by number, each with how it was formed (by the teacher, or from the app’s proposal with its reason). Its teachers, the managers and whoever oversees the class see them all; a learner sees the group they are in. With dissolved: the dissolved ones too.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/list-groups` |
| MCP | `noema_class_list_groups` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "dissolved": {
      "type": "boolean"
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
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cg_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "number": {
            "type": "integer",
            "minimum": 1
          },
          "name": {
            "type": "string"
          },
          "members": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "origin": {
            "enum": [
              "teacher",
              "proposal"
            ]
          },
          "reason": {
            "type": "object",
            "properties": {
              "strategy": {
                "enum": [
                  "mixed",
                  "same_gap",
                  "random"
                ]
              },
              "code": {
                "enum": [
                  "mixed",
                  "mixed_outcome",
                  "same_gap",
                  "no_gap",
                  "no_data",
                  "random"
                ]
              },
              "outcome": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "low": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "high": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              }
            },
            "required": [
              "strategy",
              "code"
            ],
            "additionalProperties": false
          },
          "status": {
            "enum": [
              "active",
              "dissolved"
            ]
          },
          "formedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "formedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "dissolvedAt": {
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
          "classId",
          "number",
          "members",
          "origin",
          "status",
          "formedAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "ungrouped": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "classId",
    "groups"
  ],
  "additionalProperties": false
}
```

Example (teacher): The groups of 2B

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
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

## `class.list_video_links`

A class’s video links: its standing link first, then the dated ones by start (with removed: the removed ones too). Its members, the managers and whoever oversees the class.

| | |
|---|---|
| Kind | query |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `GET /v1/class/list-video-links` |
| MCP | `noema_class_list_video_links` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "removed": {
      "type": "boolean"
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
    "links": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "url": {
            "type": "string"
          },
          "provider": {
            "enum": [
              "zoom",
              "meet",
              "teams",
              "webex",
              "jitsi",
              "bigbluebutton",
              "whereby",
              "other"
            ]
          },
          "title": {
            "type": "string"
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "to": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "standing": {
            "type": "boolean"
          },
          "status": {
            "enum": [
              "active",
              "removed"
            ]
          },
          "addedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "addedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "removedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "classId",
          "url",
          "provider",
          "standing",
          "status",
          "addedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "classId",
    "links"
  ],
  "additionalProperties": false
}
```

Example (learner): Where 2B meets online

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `class.open_check_in`

Open a lesson's QR check-in for some minutes (1 to 120; 0 closes it): the board shows a code that changes every 30 seconds, and learners scan it to mark themselves present (late after the lesson's threshold). The lesson by its id or by when it starts (its sheet opens). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/open-check-in` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `CheckInOpened` |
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
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "startsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 0,
      "maximum": 120
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "lateAfterMinutes": {
      "type": "integer",
      "minimum": 0,
      "maximum": 240
    }
  },
  "required": [
    "tenantId",
    "classId",
    "minutes"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "lesson": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "title": {
          "type": "string"
        },
        "lateAfterMinutes": {
          "type": "integer",
          "minimum": 0
        },
        "checkInUntil": {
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
        "classId",
        "startsAt",
        "lateAfterMinutes",
        "revision"
      ],
      "additionalProperties": false
    },
    "code": {
      "type": "string",
      "pattern": "^[0-9a-f]{8}$"
    },
    "payload": {
      "type": "string"
    },
    "changesAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "lesson"
  ],
  "additionalProperties": false
}
```

Example (teacher): Check-in for ten minutes

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","lessonId":"al_abc123","minutes":10}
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

## `class.push_question`

Send a question to every device of the live lesson: one option of 2 to 8, a number (with a tolerance) or a short text; the right answer if you like (never for a text). An open question before it closes. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/push-question` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `LiveQuestionPushed`, `LiveQuestionClosed` |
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
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "choice",
        "number",
        "text"
      ]
    },
    "prompt": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    },
    "options": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 120,
        "pattern": "\\S"
      },
      "maxItems": 8
    },
    "correct": {
      "type": "number"
    },
    "tolerance": {
      "type": "number",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "sessionId",
    "kind",
    "prompt"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "ended"
      ]
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "unchanged": {
      "type": "boolean"
    },
    "pollMs": {
      "type": "integer",
      "minimum": 0
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "devices": {
      "type": "integer",
      "minimum": 0,
      "maximum": 30
    },
    "maxDevices": {
      "type": "integer"
    },
    "joined": {
      "type": "boolean"
    },
    "questions": {
      "type": "integer",
      "minimum": 0
    },
    "question": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "kind": {
          "enum": [
            "choice",
            "number",
            "text"
          ]
        },
        "prompt": {
          "type": "string"
        },
        "options": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "state": {
          "enum": [
            "open",
            "closed",
            "revealed"
          ]
        },
        "correct": {
          "type": "string"
        },
        "tolerance": {
          "type": "number"
        },
        "askedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "closedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "number",
        "kind",
        "prompt",
        "state",
        "askedAt"
      ],
      "additionalProperties": false
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "counts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "answer": {
            "type": "string"
          },
          "count": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "count"
        ],
        "additionalProperties": false
      }
    },
    "myAnswer": {
      "type": "object",
      "properties": {
        "answer": {
          "type": "string"
        },
        "answeredAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "right": {
          "type": "boolean"
        }
      },
      "required": [
        "answer",
        "answeredAt"
      ],
      "additionalProperties": false
    },
    "answers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "answer": {
            "type": "string"
          },
          "answeredAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "answer",
          "answeredAt"
        ],
        "additionalProperties": false
      }
    },
    "waiting": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "notJoined": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "sessionId",
    "classId",
    "status",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): Which is a prime?

```json
{"tenantId":"tn_abc123","sessionId":"lv_abc123","kind":"choice","prompt":"Which is a prime?","options":["9","11","15"],"correct":1}
```

## `class.record_attendance`

Mark who is present, late (with the minutes) or absent at a lesson of the class; the lesson by its id, or by when it starts (its sheet opens with the first marks, with a title and after how many minutes a check-in is late). A new mark replaces the learner’s earlier one. An absence a guardian excused reads as excused. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/record-attendance` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `AttendanceRecorded` |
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
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "startsAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "lateAfterMinutes": {
      "type": "integer",
      "minimum": 0,
      "maximum": 240
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "mark": {
            "enum": [
              "present",
              "late",
              "absent"
            ]
          },
          "minutesLate": {
            "type": "integer",
            "minimum": 0,
            "maximum": 600
          },
          "note": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          }
        },
        "required": [
          "learnerId",
          "mark"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "classId",
    "marks"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "lesson": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "title": {
          "type": "string"
        },
        "lateAfterMinutes": {
          "type": "integer",
          "minimum": 0
        },
        "checkInUntil": {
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
        "classId",
        "startsAt",
        "lateAfterMinutes",
        "revision"
      ],
      "additionalProperties": false
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "lessonId": {
            "type": "string",
            "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
          },
          "lessonAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "mark": {
            "enum": [
              "present",
              "late",
              "absent"
            ]
          },
          "status": {
            "enum": [
              "present",
              "late",
              "absent",
              "excused",
              "unmarked"
            ]
          },
          "minutesLate": {
            "type": "integer"
          },
          "note": {
            "type": "string"
          },
          "source": {
            "enum": [
              "teacher",
              "qr"
            ]
          },
          "markedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "excuseId": {
            "type": "string",
            "pattern": "^ax_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "required": [
          "learnerId",
          "status"
        ],
        "additionalProperties": false
      }
    },
    "summary": {
      "type": "object",
      "properties": {
        "lessons": {
          "type": "integer",
          "minimum": 0
        },
        "present": {
          "type": "integer",
          "minimum": 0
        },
        "late": {
          "type": "integer",
          "minimum": 0
        },
        "absent": {
          "type": "integer",
          "minimum": 0
        },
        "excused": {
          "type": "integer",
          "minimum": 0
        },
        "rate": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "lessons",
        "present",
        "late",
        "absent",
        "excused"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "lesson",
    "marks",
    "summary"
  ],
  "additionalProperties": false
}
```

Example (teacher): Babis is absent

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","startsAt":"2027-01-11T08:15:00Z","marks":[{"learnerId":"p_babis","mark":"absent"}]}
```

## `class.remove_video_link`

Remove a class’s video link (it stays in the class’s history as removed). Removing it again changes nothing. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/remove-video-link` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `VideoLinkRemoved` |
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
    "linkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "linkId"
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
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "url": {
      "type": "string"
    },
    "provider": {
      "enum": [
        "zoom",
        "meet",
        "teams",
        "webex",
        "jitsi",
        "bigbluebutton",
        "whereby",
        "other"
      ]
    },
    "title": {
      "type": "string"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "standing": {
      "type": "boolean"
    },
    "status": {
      "enum": [
        "active",
        "removed"
      ]
    },
    "addedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "addedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "removedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "classId",
    "url",
    "provider",
    "standing",
    "status",
    "addedAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Remove the old room

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","linkId":"vl_abc123"}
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

## `class.start_live`

Start a live lesson in a class: a six-digit join code for the devices in the room (up to 30), and the class's video link for those at home if you name one. One open live lesson a class (live_running). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/start-live` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `LiveSessionStarted` |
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
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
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
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "ended"
      ]
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "maxDevices": {
      "type": "integer"
    }
  },
  "required": [
    "sessionId",
    "classId",
    "status",
    "startedAt",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): Go live in 2B

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `class.submit_live_answer`

Answer the live question from a joined device: an option's index, a number, or a short text (140 characters at most). It may change while the question is open. A learner of the class.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/submit-live-answer` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `LiveAnswerSubmitted` |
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
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "questionId": {
      "type": "string",
      "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
    },
    "answer": {
      "type": "string",
      "minLength": 1,
      "maxLength": 140
    }
  },
  "required": [
    "tenantId",
    "sessionId",
    "questionId",
    "answer"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "sessionId": {
      "type": "string",
      "pattern": "^lv_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "ended"
      ]
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "unchanged": {
      "type": "boolean"
    },
    "pollMs": {
      "type": "integer",
      "minimum": 0
    },
    "joinCode": {
      "type": "string",
      "pattern": "^[0-9]{6}$"
    },
    "videoLinkId": {
      "type": "string",
      "pattern": "^vl_[A-Za-z0-9_-]{6,64}$"
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "devices": {
      "type": "integer",
      "minimum": 0,
      "maximum": 30
    },
    "maxDevices": {
      "type": "integer"
    },
    "joined": {
      "type": "boolean"
    },
    "questions": {
      "type": "integer",
      "minimum": 0
    },
    "question": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lq_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "kind": {
          "enum": [
            "choice",
            "number",
            "text"
          ]
        },
        "prompt": {
          "type": "string"
        },
        "options": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "state": {
          "enum": [
            "open",
            "closed",
            "revealed"
          ]
        },
        "correct": {
          "type": "string"
        },
        "tolerance": {
          "type": "number"
        },
        "askedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "closedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "number",
        "kind",
        "prompt",
        "state",
        "askedAt"
      ],
      "additionalProperties": false
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "counts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "answer": {
            "type": "string"
          },
          "count": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "count"
        ],
        "additionalProperties": false
      }
    },
    "myAnswer": {
      "type": "object",
      "properties": {
        "answer": {
          "type": "string"
        },
        "answeredAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "right": {
          "type": "boolean"
        }
      },
      "required": [
        "answer",
        "answeredAt"
      ],
      "additionalProperties": false
    },
    "answers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "answer": {
            "type": "string"
          },
          "answeredAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "right": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "answer",
          "answeredAt"
        ],
        "additionalProperties": false
      }
    },
    "waiting": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "notJoined": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "sessionId",
    "classId",
    "status",
    "version"
  ],
  "additionalProperties": false
}
```

Example (learner): The second option

```json
{"tenantId":"tn_abc123","sessionId":"lv_abc123","questionId":"lq_abc123","answer":"1"}
```

## `class.update_group`

Change a standing group (its name, its members) or dissolve it (status dissolved; nothing changes after). At its revision. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C4 |
| Version | 1.0.0 |
| HTTP | `POST /v1/class/update-group` |
| MCP | — |
| Scopes | `class:write` |
| Emits | `GroupChanged`, `GroupDissolved` |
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
    "groupId": {
      "type": "string",
      "pattern": "^cg_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "name": {
      "type": "string",
      "maxLength": 100
    },
    "members": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 10
    },
    "status": {
      "enum": [
        "dissolved"
      ]
    }
  },
  "required": [
    "tenantId",
    "classId",
    "groupId",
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
      "pattern": "^cg_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "number": {
      "type": "integer",
      "minimum": 1
    },
    "name": {
      "type": "string"
    },
    "members": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "origin": {
      "enum": [
        "teacher",
        "proposal"
      ]
    },
    "reason": {
      "type": "object",
      "properties": {
        "strategy": {
          "enum": [
            "mixed",
            "same_gap",
            "random"
          ]
        },
        "code": {
          "enum": [
            "mixed",
            "mixed_outcome",
            "same_gap",
            "no_gap",
            "no_data",
            "random"
          ]
        },
        "outcome": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "low": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "high": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "strategy",
        "code"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "active",
        "dissolved"
      ]
    },
    "formedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "formedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "dissolvedAt": {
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
    "classId",
    "number",
    "members",
    "origin",
    "status",
    "formedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Dissolve table 1

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","groupId":"cg_abc123","revision":1,"status":"dissolved"}
```
