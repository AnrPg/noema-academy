# report

Generated from the operation registry. Do not edit.

## `report.get_class_insight`

The class picture from what its learners share with it: what the class knows (items most got right last, subjects), where it gets stuck (and the wrong answer most give), each share with its 95 % range, who needs help (by id, never ranked), and which wrong answers enough learners still give to teach again, with the lessons planned. A cell counted over fewer than 5 learners is held back (hidden). For the class’s teachers and the tenant’s managers.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-class-insight` |
| MCP | — |
| Scopes | `report:read` |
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
    "from": {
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
    "learners": {
      "type": "integer",
      "minimum": 0
    },
    "sharing": {
      "type": "integer",
      "minimum": 0
    },
    "knows": {
      "type": "object",
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "subject": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "item": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              },
              "right": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "range": {
                "type": "array",
                "items": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "minItems": 2,
                "maxItems": 2
              }
            },
            "required": [
              "subject",
              "item",
              "learners",
              "right",
              "range"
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
              "right": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "range": {
                "type": "array",
                "items": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "minItems": 2,
                "maxItems": 2
              }
            },
            "required": [
              "subject",
              "learners",
              "answers",
              "right",
              "range"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "items",
        "subjects"
      ],
      "additionalProperties": false
    },
    "stuck": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "learners": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "range": {
            "type": "array",
            "items": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            },
            "minItems": 2,
            "maxItems": 2
          },
          "commonWrong": {
            "type": "object",
            "properties": {
              "choice": {
                "type": "string",
                "pattern": "^[^\\u0000-\\u001f]{1,100}$"
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "choice",
              "learners"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "subject",
          "item",
          "learners",
          "right",
          "range"
        ],
        "additionalProperties": false
      }
    },
    "needHelp": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "basis": {
            "type": "string",
            "enum": [
              "items",
              "answers"
            ]
          },
          "n": {
            "type": "integer",
            "minimum": 0
          },
          "right": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          }
        },
        "required": [
          "learnerId",
          "basis",
          "n",
          "right"
        ],
        "additionalProperties": false
      }
    },
    "reteach": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "choice": {
            "type": "string",
            "pattern": "^[^\\u0000-\\u001f]{1,100}$"
          },
          "learners": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          }
        },
        "required": [
          "subject",
          "item",
          "choice",
          "learners"
        ],
        "additionalProperties": false
      }
    },
    "planned": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
            "maxLength": 120
          },
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "choice": {
            "type": "string",
            "pattern": "^[^\\u0000-\\u001f]{1,100}$"
          },
          "misconception": {
            "type": "string",
            "pattern": "^[^\\u0000-\\u001f]{1,120}$"
          },
          "failure": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          },
          "learners": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "maxItems": 200
          },
          "plannedFor": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "madeBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "madeAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "classId",
          "title",
          "learners",
          "madeBy",
          "madeAt"
        ],
        "additionalProperties": false
      }
    },
    "hidden": {
      "type": "integer",
      "minimum": 0
    },
    "cut": {
      "type": "string",
      "enum": [
        "oldest"
      ]
    }
  },
  "required": [
    "learners",
    "sharing",
    "knows",
    "stuck",
    "needHelp",
    "reteach",
    "planned",
    "hidden"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class this month

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","from":"2027-02-01T00:00:00Z"}
```

## `report.get_class_misconception_map`

Which wrong answers the class picks, per exercise and option (how many learners, how often), and, with the options’ tags from the pack, per misconception and per failure subtype of the error ontology. A cell counted over fewer than 5 learners is held back (hidden). For the class’s teachers and the tenant’s managers.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-class-misconception-map` |
| MCP | — |
| Scopes | `report:read` |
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
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "choice": {
            "type": "string",
            "pattern": "^[^\\u0000-\\u001f]{1,100}$"
          },
          "misconception": {
            "type": "string",
            "pattern": "^[^\\u0000-\\u001f]{1,120}$"
          },
          "failure": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "item",
          "choice"
        ],
        "additionalProperties": false
      },
      "maxItems": 2000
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "item": {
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
          "wrong": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "choice": {
                  "type": "string",
                  "pattern": "^[^\\u0000-\\u001f]{1,100}$"
                },
                "learners": {
                  "type": "integer",
                  "minimum": 0
                },
                "answers": {
                  "type": "integer",
                  "minimum": 0
                },
                "misconception": {
                  "type": "string",
                  "pattern": "^[^\\u0000-\\u001f]{1,120}$"
                },
                "failure": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9_]{0,63}$"
                }
              },
              "required": [
                "choice",
                "learners",
                "answers"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "subject",
          "item",
          "learners",
          "answers",
          "wrong"
        ],
        "additionalProperties": false
      }
    },
    "misconceptions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "misconception": {
            "type": "string",
            "pattern": "^[^\\u0000-\\u001f]{1,120}$"
          },
          "learners": {
            "type": "integer",
            "minimum": 0
          },
          "answers": {
            "type": "integer",
            "minimum": 0
          },
          "options": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "subject": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
                },
                "item": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
                },
                "choice": {
                  "type": "string",
                  "pattern": "^[^\\u0000-\\u001f]{1,100}$"
                }
              },
              "required": [
                "subject",
                "item",
                "choice"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "misconception",
          "learners",
          "answers",
          "options"
        ],
        "additionalProperties": false
      }
    },
    "failures": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "failure": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          },
          "learners": {
            "type": "integer",
            "minimum": 0
          },
          "answers": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "failure",
          "learners",
          "answers"
        ],
        "additionalProperties": false
      }
    },
    "hidden": {
      "type": "integer",
      "minimum": 0
    },
    "cut": {
      "type": "string",
      "enum": [
        "oldest"
      ]
    }
  },
  "required": [
    "items",
    "misconceptions",
    "failures",
    "hidden"
  ],
  "additionalProperties": false
}
```

Example (teacher): With the pack’s tags

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","subject":"phys","tags":[{"item":"ch3-q2","choice":"1","misconception":"heat-is-a-substance","failure":"near_neighbor_swap"}]}
```

## `report.get_outcome_progress`

Progress on the learning outcomes the grades of a class are tagged with: per learner and outcome, how many entries, their mean in basis points, and whether it is mastered (at or above the class’s threshold). Read as the gradebook is.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-outcome-progress` |
| MCP | — |
| Scopes | `report:read` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "mastery": {
      "type": "integer",
      "minimum": 7500,
      "maximum": 9500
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
          "outcomes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "outcome": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
                },
                "entries": {
                  "type": "integer",
                  "minimum": 0
                },
                "mean": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "mastered": {
                  "type": "boolean"
                }
              },
              "required": [
                "outcome",
                "entries",
                "mean",
                "mastered"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "outcomes"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "mastery",
    "learners"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class’s outcomes

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```
