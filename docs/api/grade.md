# grade

Generated from the operation registry. Do not edit.

## `grade.convert`

A grade written in one scale, in another (17 out of 20 is 85 percent, B in A–F, B in ECTS): through basis points; a label stands for the middle of its band. With a tenant, its own scales too.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/grade/convert` |
| MCP | — |
| Scopes | `grade:read` |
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
    "value": {
      "type": "string",
      "minLength": 1,
      "maxLength": 40
    },
    "from": {
      "type": "string",
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    },
    "to": {
      "type": "string",
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    }
  },
  "required": [
    "value",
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
    "value": {
      "type": "string"
    },
    "score": {
      "type": "integer",
      "minimum": 0,
      "maximum": 10000
    },
    "passes": {
      "type": "boolean"
    }
  },
  "required": [
    "value",
    "score",
    "passes"
  ],
  "additionalProperties": false
}
```

Example (teacher): 17/20 as a letter

```json
{"value":"17","from":"gr20","to":"letter_af"}
```

## `grade.define_categories`

Set a class’s gradebook, as one of its teachers or a manager: its categories with relative weights (homework 30, tests 70), the scale its grades are read in (gr20, gr10, percent, letter_af, ects or one of the tenant’s own), and the mastery threshold of its learning outcomes in basis points (7 500–9 500, 8 500 unless set). Replaces the earlier one; the final grade is always worked out again from the entries.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/define-categories` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `GradeCategoriesDefined` |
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
    "categories": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string",
            "pattern": "^[a-z0-9_-]{1,40}$"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "weight": {
            "type": "integer",
            "minimum": 0,
            "maximum": 1000
          }
        },
        "required": [
          "key",
          "name",
          "weight"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 20
    },
    "scale": {
      "type": "string",
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    },
    "mastery": {
      "type": "integer",
      "minimum": 7500,
      "maximum": 9500
    }
  },
  "required": [
    "tenantId",
    "classId",
    "categories"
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
    "categories": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string",
            "pattern": "^[a-z0-9_-]{1,40}$"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "weight": {
            "type": "integer",
            "minimum": 0,
            "maximum": 1000
          }
        },
        "required": [
          "key",
          "name",
          "weight"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 20
    },
    "scale": {
      "type": "string",
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    },
    "mastery": {
      "type": "integer",
      "minimum": 7500,
      "maximum": 9500
    },
    "lockedUntil": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "setBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "categories",
    "scale",
    "mastery",
    "setBy",
    "setAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Homework 30, tests 70, out of 20

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","categories":[{"key":"homework","name":"Homework","weight":30},{"key":"tests","name":"Tests","weight":70}],"scale":"gr20"}
```

## `grade.define_scale`

A grading scale of the tenant’s own, as a teacher or a manager: bands of labels, each from its lowest basis points (the lowest band from 0), with the label that passes; or numbers from a minimum to a maximum with the number that passes and the decimals shown.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/define-scale` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `GradeScaleDefined` |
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
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "def": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "bands",
            "numeric"
          ]
        },
        "bands": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "label": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40
              },
              "min": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              }
            },
            "required": [
              "label",
              "min"
            ],
            "additionalProperties": false
          },
          "minItems": 2,
          "maxItems": 20
        },
        "pass": {
          "description": "bands: the label that passes (a string); numbers: the number that passes"
        },
        "min": {
          "type": "integer",
          "minimum": -1000,
          "maximum": 1000
        },
        "max": {
          "type": "integer",
          "minimum": -1000,
          "maximum": 1000
        },
        "decimals": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2
        }
      },
      "required": [
        "kind",
        "pass"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "name",
    "def"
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
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "def": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "bands",
            "numeric"
          ]
        },
        "bands": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "label": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40
              },
              "min": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              }
            },
            "required": [
              "label",
              "min"
            ],
            "additionalProperties": false
          },
          "minItems": 2,
          "maxItems": 20
        },
        "pass": {
          "description": "bands: the label that passes (a string); numbers: the number that passes"
        },
        "min": {
          "type": "integer",
          "minimum": -1000,
          "maximum": 1000
        },
        "max": {
          "type": "integer",
          "minimum": -1000,
          "maximum": 1000
        },
        "decimals": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2
        }
      },
      "required": [
        "kind",
        "pass"
      ],
      "additionalProperties": false
    },
    "builtin": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "name",
    "def",
    "builtin"
  ],
  "additionalProperties": false
}
```

Example (admin): Excellent to fail

```json
{"tenantId":"tn_abc123","name":"Words","def":{"kind":"bands","pass":"Good","bands":[{"label":"Excellent","min":8500},{"label":"Very good","min":6500},{"label":"Good","min":5000},{"label":"Fail","min":0}]}}
```

## `grade.get_gradebook`

A class’s gradebook worked out from its entries: per learner, each category’s mean, the final grade (the weighted mean of the categories with entries) in basis points and in the class’s scale, whether it passes, and the entries that count. A class’s teachers and the tenant’s managers read every learner; a learner their own; a guardian their child’s. Each learner comes with the published assignments of the class the teacher excused them from (excusedFrom), and the book with the class’s title.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/grade/get-gradebook` |
| MCP | — |
| Scopes | `grade:read` |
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
    "classTitle": {
      "type": "string",
      "maxLength": 200
    },
    "gradebook": {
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
        "categories": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "key": {
                "type": "string",
                "pattern": "^[a-z0-9_-]{1,40}$"
              },
              "name": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              },
              "weight": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1000
              }
            },
            "required": [
              "key",
              "name",
              "weight"
            ],
            "additionalProperties": false
          },
          "minItems": 1,
          "maxItems": 20
        },
        "scale": {
          "type": "string",
          "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
        },
        "mastery": {
          "type": "integer",
          "minimum": 7500,
          "maximum": 9500
        },
        "lockedUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "setBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "setAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "tenantId",
        "classId",
        "categories",
        "scale",
        "mastery",
        "setBy",
        "setAt"
      ],
      "additionalProperties": false
    },
    "scale": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "def": {
          "type": "object",
          "properties": {
            "kind": {
              "enum": [
                "bands",
                "numeric"
              ]
            },
            "bands": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "label": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 40
                  },
                  "min": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 10000
                  }
                },
                "required": [
                  "label",
                  "min"
                ],
                "additionalProperties": false
              },
              "minItems": 2,
              "maxItems": 20
            },
            "pass": {
              "description": "bands: the label that passes (a string); numbers: the number that passes"
            },
            "min": {
              "type": "integer",
              "minimum": -1000,
              "maximum": 1000
            },
            "max": {
              "type": "integer",
              "minimum": -1000,
              "maximum": 1000
            },
            "decimals": {
              "type": "integer",
              "minimum": 0,
              "maximum": 2
            }
          },
          "required": [
            "kind",
            "pass"
          ],
          "additionalProperties": false
        },
        "builtin": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "name",
        "def",
        "builtin"
      ],
      "additionalProperties": false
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
          "categories": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[a-z0-9_-]{1,40}$"
                },
                "weight": {
                  "type": "integer"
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
                "label": {
                  "type": "string"
                }
              },
              "required": [
                "key",
                "weight",
                "entries"
              ],
              "additionalProperties": false
            }
          },
          "final": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "finalLabel": {
            "type": "string"
          },
          "passes": {
            "type": "boolean"
          },
          "entries": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^ge_[A-Za-z0-9_-]{6,64}$"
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
                "category": {
                  "type": "string",
                  "pattern": "^[a-z0-9_-]{1,40}$"
                },
                "score": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "raw": {
                  "type": "string",
                  "maxLength": 40
                },
                "outcomes": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
                  },
                  "maxItems": 20
                },
                "assignmentId": {
                  "type": "string",
                  "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
                },
                "takenAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "replaces": {
                  "type": "string",
                  "pattern": "^ge_[A-Za-z0-9_-]{6,64}$"
                },
                "reason": {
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
                "classId",
                "learnerId",
                "category",
                "score",
                "raw",
                "outcomes",
                "takenAt",
                "recordedBy",
                "recordedAt"
              ],
              "additionalProperties": false
            }
          },
          "excusedFrom": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
            }
          }
        },
        "required": [
          "learnerId",
          "categories",
          "entries",
          "excusedFrom"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "learners"
  ],
  "additionalProperties": false
}
```

Example (learner): My grades

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `grade.lock_period`

Lock a class’s grades of work done before a time, as one of its teachers or a manager: afterwards they are corrected, and late ones added, only with a reason, which the audit keeps. A lock never moves back.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/lock-period` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `GradesLocked` |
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
    "until": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "until"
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
    "categories": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string",
            "pattern": "^[a-z0-9_-]{1,40}$"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "weight": {
            "type": "integer",
            "minimum": 0,
            "maximum": 1000
          }
        },
        "required": [
          "key",
          "name",
          "weight"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 20
    },
    "scale": {
      "type": "string",
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    },
    "mastery": {
      "type": "integer",
      "minimum": 7500,
      "maximum": 9500
    },
    "lockedUntil": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "setBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "categories",
    "scale",
    "mastery",
    "setBy",
    "setAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): End of term

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","until":"2027-02-01T00:00:00Z"}
```

## `grade.record`

Record a learner’s grade in a category of a class’s gradebook, as one of its teachers or a manager: written in the class’s scale, or taken from the learner’s newest grade on an assignment of the class; tagged with the learning outcomes it shows. Never changed: to correct one, record a new one that replaces it, with a reason. Work dated before the period’s lock needs a reason too.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/record` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `GradeRecorded` |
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
    "category": {
      "type": "string",
      "pattern": "^[a-z0-9_-]{1,40}$"
    },
    "value": {
      "type": "string",
      "minLength": 1,
      "maxLength": 40
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
      },
      "maxItems": 20
    },
    "takenAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "replaces": {
      "type": "string",
      "pattern": "^ge_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "tenantId",
    "classId",
    "learnerId",
    "category"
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
      "pattern": "^ge_[A-Za-z0-9_-]{6,64}$"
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
    "category": {
      "type": "string",
      "pattern": "^[a-z0-9_-]{1,40}$"
    },
    "score": {
      "type": "integer",
      "minimum": 0,
      "maximum": 10000
    },
    "raw": {
      "type": "string",
      "maxLength": 40
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
      },
      "maxItems": 20
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "takenAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "replaces": {
      "type": "string",
      "pattern": "^ge_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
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
    "classId",
    "learnerId",
    "category",
    "score",
    "raw",
    "outcomes",
    "takenAt",
    "recordedBy",
    "recordedAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): 17 in the March test

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","learnerId":"u_ana","category":"tests","value":"17","outcomes":["fractions"]}
```
