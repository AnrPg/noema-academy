# assign

Generated from the operation registry. Do not edit.

## `assign.create_from_bank`

A draft assignment for a class from items of a bank, to the whole class or some of its learners, due at a time. A teacher of the class or a manager; publish it with assign.publish.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/create-from-bank` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentCreated` |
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
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 500
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "items": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "classId",
    "title",
    "dueAt",
    "items"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Five questions for two learners

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Catch-up set","items":["bank:q1","bank:q2","bank:q3","bank:q4","bank:q5"],"learners":["u_ana","u_ben"],"dueAt":"2027-01-20T18:00:00Z","latePolicy":{"kind":"penalty","perDay":10,"max":50}}
```

## `assign.create_from_pack`

A draft assignment for a class from a study pack: the whole pack, a chapter, a section of it or chosen exercises; to the whole class or some of its learners, due at a time, with a late policy (accept by default). A teacher of the class or a manager; publish it with assign.publish.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/create-from-pack` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentCreated` |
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
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 500
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "packId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "chapter": {
      "type": "integer",
      "minimum": 1,
      "maximum": 999
    },
    "section": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.-]{1,80}$"
    },
    "exercises": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "classId",
    "title",
    "dueAt",
    "packId"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Chapter 3 for Friday

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Newton’s laws: practice","packId":"phys-mechanics","chapter":3,"dueAt":"2027-01-15T18:00:00Z"}
```

## `assign.get_due_for`

What a learner has to hand in, in the tenant, the soonest due first: published assignments addressed to them in classes they are in, with their own due time, items and phase (closed ones only with includeClosed). The learner themselves; a teacher for the classes they run; a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-due-for` |
| MCP | `noema_assign_get_due_for` |
| Scopes | `assign:read` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "includeClosed": {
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "assignments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "instructions": {
            "type": "string",
            "maxLength": 10000
          },
          "source": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "pack",
                  "bank"
                ]
              },
              "packId": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "chapter": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1
              },
              "section": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            },
            "required": [
              "kind",
              "items"
            ],
            "additionalProperties": false
          },
          "learners": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "classDueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "latePolicy": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "accept",
                  "penalty",
                  "closed"
                ]
              },
              "perDay": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              },
              "max": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          },
          "points": {
            "type": "integer",
            "minimum": 1,
            "maximum": 1000
          },
          "status": {
            "enum": [
              "draft",
              "published"
            ]
          },
          "phase": {
            "enum": [
              "draft",
              "open",
              "late",
              "closed"
            ]
          },
          "adjusted": {
            "type": "boolean"
          },
          "createdBy": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "classId",
          "title",
          "instructions",
          "source",
          "dueAt",
          "latePolicy",
          "status",
          "createdBy",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "learnerId",
    "assignments"
  ],
  "additionalProperties": false
}
```

Example (learner): What is due

```json
{"tenantId":"tn_abc123"}
```

## `assign.grant_extension`

A later due time for one learner (later than their current one); a newer extension replaces an earlier one. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/grant-extension` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `ExtensionGranted` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "learnerId",
    "dueAt"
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
    "id": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "learnerId",
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Until Monday

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana","dueAt":"2027-01-18T18:00:00Z"}
```

## `assign.list_assignees`

Who an assignment goes to: the class’s current learners it is addressed to, each with their own due time and phase, whether they have a variant, and an extension. A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/list-assignees` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "assignees": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "phase": {
            "enum": [
              "draft",
              "open",
              "late",
              "closed"
            ]
          },
          "variant": {
            "type": "boolean"
          },
          "extendedTo": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "learnerId",
          "dueAt",
          "phase",
          "variant"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "assignmentId",
    "assignees"
  ],
  "additionalProperties": false
}
```

Example (teacher): Who has it

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.list_for_class`

A class’s assignments, the newest due first: all of them (drafts too) for its teachers and the tenant’s managers; for a learner, those published to them, with their own due time and phase.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/list-for-class` |
| MCP | `noema_assign_list_for_class` |
| Scopes | `assign:read` |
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
    "assignments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "instructions": {
            "type": "string",
            "maxLength": 10000
          },
          "source": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "pack",
                  "bank"
                ]
              },
              "packId": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "chapter": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1
              },
              "section": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            },
            "required": [
              "kind",
              "items"
            ],
            "additionalProperties": false
          },
          "learners": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "classDueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "latePolicy": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "accept",
                  "penalty",
                  "closed"
                ]
              },
              "perDay": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              },
              "max": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          },
          "points": {
            "type": "integer",
            "minimum": 1,
            "maximum": 1000
          },
          "status": {
            "enum": [
              "draft",
              "published"
            ]
          },
          "phase": {
            "enum": [
              "draft",
              "open",
              "late",
              "closed"
            ]
          },
          "adjusted": {
            "type": "boolean"
          },
          "createdBy": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "classId",
          "title",
          "instructions",
          "source",
          "dueAt",
          "latePolicy",
          "status",
          "createdBy",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "assignments"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class’s work

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `assign.preview`

An assignment as a learner will see it: as the class gets it, or as one learner gets it (their variant and extension). A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/preview` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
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
    "id": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): As Ana sees it

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana"}
```

## `assign.publish`

Publish a draft: the learners it goes to see it and are told (in the app, and by e-mail or push as they chose). Publishing again changes nothing. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/publish` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentPublished` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "already": {
      "type": "boolean"
    },
    "recipients": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): Send it

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.set_late_policy`

What a submission after the due time gets: accept (taken as is), penalty (the grade loses perDay percent for each day or part of one, at most max percent) or closed (refused). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/set-late-policy` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `LatePolicySet` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "policy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "policy"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): 10% a day, at most 30%

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","policy":{"kind":"penalty","perDay":10,"max":30}}
```

## `assign.set_variant_for`

A learner’s own version of an assignment: other items, and up to 60 extra days. Only what changes is kept, never why. Setting it again replaces it. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/set-variant-for` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentVariantSet` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "items": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
      },
      "minItems": 1,
      "maxItems": 200
    },
    "extraDays": {
      "type": "integer",
      "minimum": 0,
      "maximum": 60
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "learnerId"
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
    "id": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "learnerId",
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two more days and easier items

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana","items":["bank:q1e","bank:q2e"],"extraDays":2}
```
