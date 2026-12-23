# Content library

Generated from the operation registry. Do not edit.

## `library.get_distractor_stats`

The statistics of a class’s exercises (or, for a manager, the whole tenant’s) from the answers its learners share: per exercise the learners, the share right (p), how well it tells the stronger from the weaker (D), and per option who chose it; flags for a person to check: unused, chosen_by_best (its answers then stop counting and the rest are worked out again), negative_discrimination, leak_suspect, help_first. Shares in basis points. Without a subject, the subjects analysed.

|         |                                                      |
| ------- | ---------------------------------------------------- |
| Kind    | query                                                |
| Context | C6                                                   |
| Version | 1.0.0                                                |
| HTTP    | `GET /v1/library/get-distractor-stats`               |
| MCP     | —                                                    |
| Scopes  | `library:read`                                       |
| Emits   | —                                                    |
| Errors  | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs    | server                                               |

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
  "required": ["tenantId"],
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
                    "enum": ["unused", "chosen_by_best", "negative_discrimination", "leak_suspect", "help_first"]
                  }
                }
              },
              "required": ["option", "key", "n", "share", "upper", "lower", "flags"],
              "additionalProperties": false
            }
          },
          "flags": {
            "type": "array",
            "items": {
              "enum": ["unused", "chosen_by_best", "negative_discrimination", "leak_suspect", "help_first"]
            }
          },
          "voided": {
            "type": "boolean"
          }
        },
        "required": ["item", "n", "p", "d", "helped", "options", "flags", "voided"],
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
        "required": ["subject", "learners", "answers", "hidden", "rounds", "computedAt"],
        "additionalProperties": false
      }
    }
  },
  "required": ["tenantId"],
  "additionalProperties": false
}
```

Example (teacher): A wrong option the strongest choose

```json
{ "tenantId": "tn_abc123", "classId": "cl_abc123", "subject": "physics", "flaggedOnly": true }
```

Example (admin): The subjects analysed in the whole tenant

```json
{ "tenantId": "tn_abc123" }
```

Example (teacher): A learner asks for the class’s statistics

```json
{ "tenantId": "tn_abc123", "classId": "cl_abc123", "subject": "physics" }
```

## `library.tag_distractor`

Propose an error tag for a wrong option (a failure subtype and/or a misconception); a person approves it before the pack changes.

|         |                                                                          |
| ------- | ------------------------------------------------------------------------ |
| Kind    | command                                                                  |
| Context | C6                                                                       |
| Version | 1.0.0                                                                    |
| HTTP    | `POST /v1/library/tag-distractor`                                        |
| MCP     | —                                                                        |
| Scopes  | `library:write`                                                          |
| Emits   | `DistractorTagged`                                                       |
| Errors  | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found` |
| Runs    | device                                                                   |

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
  "required": ["subject", "exercise", "option"],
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
      "enum": ["proposed", "approved", "rejected"]
    }
  },
  "required": ["id", "status"],
  "additionalProperties": false
}
```

Example (agent): The Quality agent proposes a tag

```json
{ "subject": "dna", "exercise": "ch2-q4", "option": 2, "failure": "near_neighbor_swap" }
```

Example (agent): A tag naming nothing

```json
{ "subject": "dna", "exercise": "ch2-q4", "option": 2 }
```
