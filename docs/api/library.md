# Content library

Generated from the operation registry. Do not edit.

## `library.approve`

Approve a version sent for approval, as someone who may approve in the item’s unit (the unit action library.approve, held there or in a unit above it; a manager everywhere) and never one’s own (four eyes). An optional note goes with it. A person’s decision: an agent may not approve.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/approve` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryItemApproved` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "note": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "itemId",
    "version"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "item": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "unitName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "lesson_plan",
            "assignment",
            "roadmap",
            "course"
          ]
        },
        "title": {
          "type": "string"
        },
        "summary": {
          "type": "string"
        },
        "subject": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "publishedVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "inherited": {
          "type": "boolean"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "kind",
        "title",
        "status",
        "createdBy",
        "createdAt",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "version": {
      "type": "object",
      "properties": {
        "itemId": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "status": {
          "enum": [
            "draft",
            "submitted",
            "returned",
            "approved",
            "published",
            "superseded"
          ]
        },
        "note": {
          "type": "string"
        },
        "madeBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "madeAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "submittedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "decisionNote": {
          "type": "string"
        },
        "publishedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "publishedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        },
        "content": {
          "type": "object",
          "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
        }
      },
      "required": [
        "itemId",
        "version",
        "status",
        "madeBy",
        "madeAt",
        "counts"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "item",
    "version"
  ],
  "additionalProperties": false
}
```

Example (admin): Approve

```json
{"tenantId":"tn_abc123","itemId":"li_abc123","version":1}
```

## `library.archive_item`

Take an item out of the library, by its maker or someone who may approve in its unit, at the revision read. It leaves the searches and takes no new version; its versions stay readable, and what was already made from it stays in its classes.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/archive-item` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryItemArchived` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "itemId",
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
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "unitName": {
      "type": "string"
    },
    "kind": {
      "enum": [
        "lesson_plan",
        "assignment",
        "roadmap",
        "course"
      ]
    },
    "title": {
      "type": "string"
    },
    "summary": {
      "type": "string"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "status": {
      "enum": [
        "active",
        "archived"
      ]
    },
    "publishedVersion": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "inherited": {
      "type": "boolean"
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
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "counts": {
      "type": "object",
      "properties": {
        "plans": {
          "type": "integer",
          "minimum": 0
        },
        "assignments": {
          "type": "integer",
          "minimum": 0
        },
        "roadmaps": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "plans",
        "assignments",
        "roadmaps"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "tenantId",
    "kind",
    "title",
    "status",
    "createdBy",
    "createdAt",
    "updatedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Archive

```json
{"tenantId":"tn_abc123","itemId":"li_abc123","revision":2}
```

## `library.create_item`

Put something the school already has into its library, shared in a unit and every unit below it (no unit: the whole institution): a lesson plan, an assignment with its rubric, a Roadmap a class follows, or a class’s whole course as a course template (its plans, Roadmaps and assignments, each due time kept as a day of its term). Its first version is a draft of the caller’s; nothing of the learners is taken (who is in the class, their variants, extensions, groups, submissions, grades), nor a reteaching lesson, nor Claude’s draft not yet published by a person. A person’s act.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/create-item` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryItemCreated` |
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
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "summary": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "note": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    },
    "from": {
      "type": "object",
      "properties": {
        "planId": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "assignmentId": {
          "type": "string",
          "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "roadmapId": {
          "type": "string",
          "pattern": "^c[a-z0-9]{2,30}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "additionalProperties": false,
      "description": "Exactly one source: planId (a lesson plan → lesson_plan), assignmentId (an assignment with its rubric → assignment), classId with roadmapId (a Roadmap the class follows → roadmap), or classId alone (the class’s whole course → course; termId: the term it ran in, by default the term of its first assignment’s due day)."
    }
  },
  "required": [
    "tenantId",
    "title",
    "from"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "item": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "unitName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "lesson_plan",
            "assignment",
            "roadmap",
            "course"
          ]
        },
        "title": {
          "type": "string"
        },
        "summary": {
          "type": "string"
        },
        "subject": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "publishedVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "inherited": {
          "type": "boolean"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "kind",
        "title",
        "status",
        "createdBy",
        "createdAt",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "version": {
      "type": "object",
      "properties": {
        "itemId": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "status": {
          "enum": [
            "draft",
            "submitted",
            "returned",
            "approved",
            "published",
            "superseded"
          ]
        },
        "note": {
          "type": "string"
        },
        "madeBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "madeAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "submittedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "decisionNote": {
          "type": "string"
        },
        "publishedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "publishedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        },
        "content": {
          "type": "object",
          "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
        }
      },
      "required": [
        "itemId",
        "version",
        "status",
        "madeBy",
        "madeAt",
        "counts"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "item",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): Share a lesson plan with the science department

```json
{"tenantId":"tn_abc123","unitId":"ou_science1","title":"Falling bodies","from":{"planId":"lp_abc123"}}
```

## `library.get_distractor_stats`

The statistics of a class’s exercises (or, for a manager, the whole tenant’s) from the answers its learners share: per exercise the learners, the share right (p), how well it tells the stronger from the weaker (D), and per option who chose it; flags for a person to check: unused, chosen_by_best (its answers then stop counting and the rest are worked out again), negative_discrimination, leak_suspect, help_first. Shares in basis points. Without a subject, the subjects analysed.

| | |
|---|---|
| Kind | query |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `GET /v1/library/get-distractor-stats` |
| MCP | — |
| Scopes | `library:read` |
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
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "item": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,200}$"
    },
    "flaggedOnly": {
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "learners": {
      "type": "integer",
      "minimum": 0
    },
    "answers": {
      "type": "integer",
      "minimum": 0
    },
    "hidden": {
      "type": "integer",
      "minimum": 0
    },
    "rounds": {
      "type": "integer",
      "minimum": 0
    },
    "computedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,200}$"
          },
          "n": {
            "type": "integer",
            "minimum": 0
          },
          "p": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "d": {
            "type": "integer",
            "minimum": -10000,
            "maximum": 10000
          },
          "medianMs": {
            "type": "integer",
            "minimum": 0
          },
          "helped": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "options": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "option": {
                  "type": "string",
                  "maxLength": 100
                },
                "key": {
                  "type": "boolean"
                },
                "n": {
                  "type": "integer",
                  "minimum": 0
                },
                "share": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "upper": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "lower": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "flags": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "unused",
                      "chosen_by_best",
                      "negative_discrimination",
                      "leak_suspect",
                      "help_first"
                    ]
                  }
                }
              },
              "required": [
                "option",
                "key",
                "n",
                "share",
                "upper",
                "lower",
                "flags"
              ],
              "additionalProperties": false
            }
          },
          "flags": {
            "type": "array",
            "items": {
              "enum": [
                "unused",
                "chosen_by_best",
                "negative_discrimination",
                "leak_suspect",
                "help_first"
              ]
            }
          },
          "voided": {
            "type": "boolean"
          }
        },
        "required": [
          "item",
          "n",
          "p",
          "d",
          "helped",
          "options",
          "flags",
          "voided"
        ],
        "additionalProperties": false
      }
    },
    "subjects": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "learners": {
            "type": "integer",
            "minimum": 0
          },
          "answers": {
            "type": "integer",
            "minimum": 0
          },
          "hidden": {
            "type": "integer",
            "minimum": 0
          },
          "rounds": {
            "type": "integer",
            "minimum": 0
          },
          "computedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "subject",
          "learners",
          "answers",
          "hidden",
          "rounds",
          "computedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId"
  ],
  "additionalProperties": false
}
```

Example (teacher): A wrong option the strongest choose

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","subject":"physics","flaggedOnly":true}
```

Example (admin): The subjects analysed in the whole tenant

```json
{"tenantId":"tn_abc123"}
```

Example (teacher): A learner asks for the class’s statistics

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","subject":"physics"}
```

## `library.get_item`

A library item with the versions the caller may read: the published and superseded ones for the staff; a draft or returned one for its maker and those who may approve in the item’s unit, who also see those sent and approved; with its unit’s path.

| | |
|---|---|
| Kind | query |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `GET /v1/library/get-item` |
| MCP | `noema_library_get_item` |
| Scopes | `library:read` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "itemId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "item": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "unitName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "lesson_plan",
            "assignment",
            "roadmap",
            "course"
          ]
        },
        "title": {
          "type": "string"
        },
        "summary": {
          "type": "string"
        },
        "subject": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "publishedVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "inherited": {
          "type": "boolean"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "kind",
        "title",
        "status",
        "createdBy",
        "createdAt",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "versions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "status": {
            "enum": [
              "draft",
              "submitted",
              "returned",
              "approved",
              "published",
              "superseded"
            ]
          },
          "note": {
            "type": "string"
          },
          "madeBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "madeAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "submittedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
          "decisionNote": {
            "type": "string"
          },
          "publishedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "counts": {
            "type": "object",
            "properties": {
              "plans": {
                "type": "integer",
                "minimum": 0
              },
              "assignments": {
                "type": "integer",
                "minimum": 0
              },
              "roadmaps": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "plans",
              "assignments",
              "roadmaps"
            ],
            "additionalProperties": false
          },
          "content": {
            "type": "object",
            "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
          }
        },
        "required": [
          "itemId",
          "version",
          "status",
          "madeBy",
          "madeAt",
          "counts"
        ],
        "additionalProperties": false
      }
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
          }
        },
        "required": [
          "id",
          "name"
        ],
        "additionalProperties": false
      }
    },
    "mayApprove": {
      "type": "boolean"
    }
  },
  "required": [
    "item",
    "versions",
    "path",
    "mayApprove"
  ],
  "additionalProperties": false
}
```

Example (teacher): An item

```json
{"tenantId":"tn_abc123","itemId":"li_abc123"}
```

## `library.list_reviews`

The versions waiting for the caller: those sent for approval in units where they may approve (never their own), the oldest first, and the approved ones not yet published.

| | |
|---|---|
| Kind | query |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `GET /v1/library/list-reviews` |
| MCP | — |
| Scopes | `library:read` |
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
    "reviews": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "item": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
              },
              "tenantId": {
                "type": "string",
                "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
              },
              "unitId": {
                "type": "string",
                "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
              },
              "unitName": {
                "type": "string"
              },
              "kind": {
                "enum": [
                  "lesson_plan",
                  "assignment",
                  "roadmap",
                  "course"
                ]
              },
              "title": {
                "type": "string"
              },
              "summary": {
                "type": "string"
              },
              "subject": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "status": {
                "enum": [
                  "active",
                  "archived"
                ]
              },
              "publishedVersion": {
                "type": "integer",
                "minimum": 1,
                "maximum": 200
              },
              "inherited": {
                "type": "boolean"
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
              "revision": {
                "type": "integer",
                "minimum": 1
              },
              "counts": {
                "type": "object",
                "properties": {
                  "plans": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "assignments": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "roadmaps": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "plans",
                  "assignments",
                  "roadmaps"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "id",
              "tenantId",
              "kind",
              "title",
              "status",
              "createdBy",
              "createdAt",
              "updatedAt",
              "revision"
            ],
            "additionalProperties": false
          },
          "version": {
            "type": "object",
            "properties": {
              "itemId": {
                "type": "string",
                "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
              },
              "version": {
                "type": "integer",
                "minimum": 1,
                "maximum": 200
              },
              "status": {
                "enum": [
                  "draft",
                  "submitted",
                  "returned",
                  "approved",
                  "published",
                  "superseded"
                ]
              },
              "note": {
                "type": "string"
              },
              "madeBy": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "madeAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "submittedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
              "decisionNote": {
                "type": "string"
              },
              "publishedBy": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "publishedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "counts": {
                "type": "object",
                "properties": {
                  "plans": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "assignments": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "roadmaps": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "plans",
                  "assignments",
                  "roadmaps"
                ],
                "additionalProperties": false
              },
              "content": {
                "type": "object",
                "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
              }
            },
            "required": [
              "itemId",
              "version",
              "status",
              "madeBy",
              "madeAt",
              "counts"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "item",
          "version"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "reviews"
  ],
  "additionalProperties": false
}
```

Example (admin): My queue

```json
{"tenantId":"tn_abc123"}
```

## `library.publish`

Publish an approved version, by its maker or someone who may approve in the item’s unit: it becomes the item’s content that every class of the unit and below finds, and the version published before is superseded.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/publish` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryItemPublished` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    }
  },
  "required": [
    "tenantId",
    "itemId",
    "version"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "item": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "unitName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "lesson_plan",
            "assignment",
            "roadmap",
            "course"
          ]
        },
        "title": {
          "type": "string"
        },
        "summary": {
          "type": "string"
        },
        "subject": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "publishedVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "inherited": {
          "type": "boolean"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "kind",
        "title",
        "status",
        "createdBy",
        "createdAt",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "version": {
      "type": "object",
      "properties": {
        "itemId": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "status": {
          "enum": [
            "draft",
            "submitted",
            "returned",
            "approved",
            "published",
            "superseded"
          ]
        },
        "note": {
          "type": "string"
        },
        "madeBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "madeAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "submittedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "decisionNote": {
          "type": "string"
        },
        "publishedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "publishedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        },
        "content": {
          "type": "object",
          "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
        }
      },
      "required": [
        "itemId",
        "version",
        "status",
        "madeBy",
        "madeAt",
        "counts"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "item",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): Publish version 1

```json
{"tenantId":"tn_abc123","itemId":"li_abc123","version":1}
```

## `library.reject`

Return a version sent for approval to its maker with a note that says why, as someone who may approve in the item’s unit and never on one’s own version. A returned version stays as it was; its maker saves a new version.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/reject` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryItemRejected` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "note": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "itemId",
    "version",
    "note"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "item": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "unitName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "lesson_plan",
            "assignment",
            "roadmap",
            "course"
          ]
        },
        "title": {
          "type": "string"
        },
        "summary": {
          "type": "string"
        },
        "subject": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "publishedVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "inherited": {
          "type": "boolean"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "kind",
        "title",
        "status",
        "createdBy",
        "createdAt",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "version": {
      "type": "object",
      "properties": {
        "itemId": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "status": {
          "enum": [
            "draft",
            "submitted",
            "returned",
            "approved",
            "published",
            "superseded"
          ]
        },
        "note": {
          "type": "string"
        },
        "madeBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "madeAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "submittedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "decisionNote": {
          "type": "string"
        },
        "publishedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "publishedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        },
        "content": {
          "type": "object",
          "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
        }
      },
      "required": [
        "itemId",
        "version",
        "status",
        "madeBy",
        "madeAt",
        "counts"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "item",
    "version"
  ],
  "additionalProperties": false
}
```

Example (admin): Return with a note

```json
{"tenantId":"tn_abc123","itemId":"li_abc123","version":1,"note":"Add the outcomes of unit 3."}
```

## `library.save_version`

A new content of a library item, from a source of its kind (as library.create_item): the caller’s draft is replaced, or, when the item has no version on its way, a new draft version follows the last one. One version is on its way at a time (rule version_open); an archived item takes none. A person’s act.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/save-version` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryVersionSaved` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "note": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    },
    "from": {
      "type": "object",
      "properties": {
        "planId": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "assignmentId": {
          "type": "string",
          "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "roadmapId": {
          "type": "string",
          "pattern": "^c[a-z0-9]{2,30}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "additionalProperties": false,
      "description": "Exactly one source: planId (a lesson plan → lesson_plan), assignmentId (an assignment with its rubric → assignment), classId with roadmapId (a Roadmap the class follows → roadmap), or classId alone (the class’s whole course → course; termId: the term it ran in, by default the term of its first assignment’s due day)."
    }
  },
  "required": [
    "tenantId",
    "itemId",
    "from"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "item": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "unitName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "lesson_plan",
            "assignment",
            "roadmap",
            "course"
          ]
        },
        "title": {
          "type": "string"
        },
        "summary": {
          "type": "string"
        },
        "subject": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "publishedVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "inherited": {
          "type": "boolean"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "kind",
        "title",
        "status",
        "createdBy",
        "createdAt",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "version": {
      "type": "object",
      "properties": {
        "itemId": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "status": {
          "enum": [
            "draft",
            "submitted",
            "returned",
            "approved",
            "published",
            "superseded"
          ]
        },
        "note": {
          "type": "string"
        },
        "madeBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "madeAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "submittedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "decisionNote": {
          "type": "string"
        },
        "publishedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "publishedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        },
        "content": {
          "type": "object",
          "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
        }
      },
      "required": [
        "itemId",
        "version",
        "status",
        "madeBy",
        "madeAt",
        "counts"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "item",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): The improved plan

```json
{"tenantId":"tn_abc123","itemId":"li_abc123","note":"A shorter warm-up","from":{"planId":"lp_def456"}}
```

## `library.search`

The library’s published items the caller may use, newest change first, a page at a time: with a unit (or a class), those shared there and in every unit above it and the whole institution’s (inherited: shared above); with words, those whose title or summary holds them; by kind and subject. mine: the caller’s own items, published or not. For the institution’s staff; learners and guardians never see the library. With misconception (a code the exams’ diagnosis maps tag wrong options with): the published lesson plans that teach the outcomes of the items so tagged, in the exams whose map the caller may read, one page, no cursor.

| | |
|---|---|
| Kind | query |
| Context | C6 |
| Version | 1.1.0 |
| HTTP | `GET /v1/library/search` |
| MCP | `noema_library_search` |
| Scopes | `library:read` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "q": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "kind": {
      "enum": [
        "lesson_plan",
        "assignment",
        "roadmap",
        "course"
      ]
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "mine": {
      "type": "boolean"
    },
    "archived": {
      "type": "boolean"
    },
    "misconception": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
    },
    "cursor": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "unitName": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "lesson_plan",
              "assignment",
              "roadmap",
              "course"
            ]
          },
          "title": {
            "type": "string"
          },
          "summary": {
            "type": "string"
          },
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "status": {
            "enum": [
              "active",
              "archived"
            ]
          },
          "publishedVersion": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "inherited": {
            "type": "boolean"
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
          "revision": {
            "type": "integer",
            "minimum": 1
          },
          "counts": {
            "type": "object",
            "properties": {
              "plans": {
                "type": "integer",
                "minimum": 0
              },
              "assignments": {
                "type": "integer",
                "minimum": 0
              },
              "roadmaps": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "plans",
              "assignments",
              "roadmaps"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "id",
          "tenantId",
          "kind",
          "title",
          "status",
          "createdBy",
          "createdAt",
          "updatedAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string"
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): Science plans for a class

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","kind":"lesson_plan"}
```

## `library.submit_for_approval`

Send one’s own draft version for approval. From then on its content never changes; whoever may approve in the item’s unit (a manager, or a role given there or above that allows library.approve) finds it in library.list_reviews.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/submit-for-approval` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryItemSubmitted` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    }
  },
  "required": [
    "tenantId",
    "itemId",
    "version"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "item": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "unitName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "lesson_plan",
            "assignment",
            "roadmap",
            "course"
          ]
        },
        "title": {
          "type": "string"
        },
        "summary": {
          "type": "string"
        },
        "subject": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "status": {
          "enum": [
            "active",
            "archived"
          ]
        },
        "publishedVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "inherited": {
          "type": "boolean"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "tenantId",
        "kind",
        "title",
        "status",
        "createdBy",
        "createdAt",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "version": {
      "type": "object",
      "properties": {
        "itemId": {
          "type": "string",
          "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "status": {
          "enum": [
            "draft",
            "submitted",
            "returned",
            "approved",
            "published",
            "superseded"
          ]
        },
        "note": {
          "type": "string"
        },
        "madeBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "madeAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "submittedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "decisionNote": {
          "type": "string"
        },
        "publishedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "publishedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "counts": {
          "type": "object",
          "properties": {
            "plans": {
              "type": "integer",
              "minimum": 0
            },
            "assignments": {
              "type": "integer",
              "minimum": 0
            },
            "roadmaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "plans",
            "assignments",
            "roadmaps"
          ],
          "additionalProperties": false
        },
        "content": {
          "type": "object",
          "description": "The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}"
        }
      },
      "required": [
        "itemId",
        "version",
        "status",
        "madeBy",
        "madeAt",
        "counts"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "item",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): Send version 1

```json
{"tenantId":"tn_abc123","itemId":"li_abc123","version":1}
```

## `library.tag_distractor`

Propose an error tag for a wrong option (a failure subtype and/or a misconception); a person approves it before the pack changes.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/tag-distractor` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `DistractorTagged` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "exercise": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "option": {
      "type": "integer",
      "minimum": 0
    },
    "failure": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]*$"
    },
    "misconception": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "why": {
      "type": "string",
      "maxLength": 1000
    }
  },
  "required": [
    "subject",
    "exercise",
    "option"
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
    "status": {
      "enum": [
        "proposed",
        "approved",
        "rejected"
      ]
    }
  },
  "required": [
    "id",
    "status"
  ],
  "additionalProperties": false
}
```

Example (agent): The Quality agent proposes a tag

```json
{"subject":"dna","exercise":"ch2-q4","option":2,"failure":"near_neighbor_swap"}
```

Example (agent): A tag naming nothing

```json
{"subject":"dna","exercise":"ch2-q4","option":2}
```

## `library.use_item`

Use a published library item in a class the caller teaches (a manager: any): a lesson plan becomes a draft plan of the class, an assignment a draft assignment due at dueAt (with its rubric), a Roadmap is attached to the class. A course is copied with plan.copy_course_to_term (rule use_copy). Nothing is published to learners by this.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/use-item` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `LibraryItemUsed` |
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "itemId",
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
    "itemId": {
      "type": "string",
      "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "attached": {
      "type": "boolean"
    }
  },
  "required": [
    "itemId",
    "version",
    "classId"
  ],
  "additionalProperties": false
}
```

Example (teacher): Use a plan in my class

```json
{"tenantId":"tn_abc123","itemId":"li_abc123","classId":"cl_abc123"}
```
