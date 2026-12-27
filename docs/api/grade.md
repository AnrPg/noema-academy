# grade

Generated from the operation registry. Do not edit.

## `grade.apply_normalisation`

Apply a normalisation you previewed (as a person the school’s grade rules allow): the run is kept with its method, settings and statistics, and each adjusted grade beside its raw one, which never changes. A grade adjusted by a run in force is refused (revert that run first). The gradebook then shows both.

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/apply-normalisation` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `NormalisationApplied` |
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
      "type": "object",
      "properties": {
        "classIds": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "minItems": 1,
          "maxItems": 20
        },
        "category": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9_]{0,39}$"
        },
        "assignmentId": {
          "type": "string",
          "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
        "classIds",
        "category"
      ],
      "additionalProperties": false
    },
    "method": {
      "enum": [
        "z",
        "t",
        "percentile",
        "curve",
        "irt"
      ]
    },
    "params": {
      "type": "object",
      "properties": {
        "mean": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "spread": {
          "type": "integer",
          "minimum": 1,
          "maximum": 5000
        },
        "curve": {
          "enum": [
            "add",
            "top",
            "root"
          ]
        },
        "points": {
          "type": "integer",
          "minimum": 1,
          "maximum": 10000
        },
        "top": {
          "type": "integer",
          "minimum": 1,
          "maximum": 10000
        },
        "model": {
          "enum": [
            "rasch",
            "2pl"
          ]
        },
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "scope",
    "method"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "run": {
      "type": "object",
      "description": "A normalisation run: id, scope, method, params, summary, status (active, reverted), who applied it and when, who reverted it, when and why."
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "An entry’s raw and adjusted grade: entryId, learnerId, classId, raw, adjusted (basis points), value (z, T, percentile or θ), their labels in the class’s scale."
      }
    }
  },
  "required": [
    "run",
    "marks"
  ],
  "additionalProperties": false
}
```

Example (teacher): Apply the Rasch adjustment of the final exam

```json
{"tenantId":"tn_abc123","scope":{"classIds":["cl_abc123"],"category":"exams","from":"2027-06-01T00:00:00Z","to":"2027-06-15T00:00:00Z"},"method":"irt","params":{"model":"rasch","examId":"ex_final001"}}
```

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

## `grade.create_progress_report`

Make a period’s progress reports of a class (a teacher of it or a manager): one draft per learner (or those named), its facts taken from the gradebook, the attendance and the work of the period. A learner who has one for the period keeps it (existing).

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/create-progress-report` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `ProgressReportCreated` |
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
    "period": {
      "type": "object",
      "properties": {
        "label": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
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
        "label",
        "from",
        "to"
      ],
      "additionalProperties": false
    },
    "learnerIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 500
    }
  },
  "required": [
    "tenantId",
    "classId",
    "period"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "created": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "existing": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "created",
    "existing"
  ],
  "additionalProperties": false
}
```

Example (teacher): The autumn term’s reports

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","period":{"label":"Autumn term","from":"2026-09-01T00:00:00Z","to":"2026-12-23T00:00:00Z"}}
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

## `grade.draft_report_text`

Draft a report’s comment from its facts (Claude, for a teacher of the class or a manager): the report stays a draft, marked as drafted by AI, until a person edits and approves it; an agent never approves or sends a report. Write from the report’s facts only, in the school’s language, about learning (no diagnosis, no guess at feelings or character).

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/draft-report-text` |
| MCP | `noema_grade_draft_report_text` |
| Scopes | `grade:write` |
| Emits | `ReportTextDrafted` |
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
    "reportId": {
      "type": "string",
      "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "comment": {
      "type": "string",
      "minLength": 1,
      "maxLength": 4000
    },
    "refresh": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "reportId",
    "revision",
    "comment"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "description": "A progress report: id, classId, learnerId, period {label, from, to}, facts (the gradebook, attendance and work of the period), comment, and for the staff aiDrafted, status, recipients, who made, approved and sent it, revision."
}
```

Example (agent): A draft for the teacher to edit

```json
{"tenantId":"tn_abc123","reportId":"pr_abc12345","revision":1,"comment":"Handed in all work this term; grades in tests rose from 14 to 16."}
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

## `grade.get_normalisation`

A normalisation run with each grade raw and adjusted, or the runs of a class, newest first (the class’s staff).

| | |
|---|---|
| Kind | query |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `GET /v1/grade/get-normalisation` |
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
    "runId": {
      "type": "string",
      "pattern": "^nr_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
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
    "run": {
      "type": "object",
      "description": "A normalisation run: id, scope, method, params, summary, status (active, reverted), who applied it and when, who reverted it, when and why."
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "An entry’s raw and adjusted grade: entryId, learnerId, classId, raw, adjusted (basis points), value (z, T, percentile or θ), their labels in the class’s scale."
      }
    },
    "runs": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "A normalisation run: id, scope, method, params, summary, status (active, reverted), who applied it and when, who reverted it, when and why."
      }
    }
  },
  "additionalProperties": false
}
```

Example (teacher): The history of 3B’s runs

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `grade.get_report`

A progress report. The staff read it whole, or preview it as the learner or a guardian will see it (as); the learner and the guardians it went to read it once sent.

| | |
|---|---|
| Kind | query |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `GET /v1/grade/get-report` |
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
    "reportId": {
      "type": "string",
      "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
    },
    "as": {
      "enum": [
        "learner",
        "guardian"
      ]
    }
  },
  "required": [
    "tenantId",
    "reportId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "report": {
      "type": "object",
      "description": "A progress report: id, classId, learnerId, period {label, from, to}, facts (the gradebook, attendance and work of the period), comment, and for the staff aiDrafted, status, recipients, who made, approved and sent it, revision."
    },
    "preview": {
      "enum": [
        "learner",
        "guardian"
      ]
    }
  },
  "required": [
    "report"
  ],
  "additionalProperties": false
}
```

Example (teacher): What the family will see

```json
{"tenantId":"tn_abc123","reportId":"pr_abc12345","as":"guardian"}
```

## `grade.get_rules`

The school’s grade rules, each unit’s own, and the rules in force for a class (the staff).

| | |
|---|---|
| Kind | query |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `GET /v1/grade/get-rules` |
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
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "warnings": {
          "type": "object",
          "properties": {
            "windowDays": {
              "type": "integer",
              "minimum": 7,
              "maximum": 120
            },
            "attendanceRate": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 10000
            },
            "absences": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "lateArrivals": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "missingWork": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "lateWork": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "gradeDrop": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 10000
            },
            "minSignals": {
              "type": "integer",
              "minimum": 1,
              "maximum": 6
            }
          },
          "additionalProperties": false
        },
        "normalisers": {
          "enum": [
            "managers",
            "assessors",
            "teachers"
          ]
        },
        "setBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "setAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer"
        }
      },
      "required": [
        "tenantId",
        "warnings",
        "normalisers",
        "setBy",
        "setAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "units": {
      "type": "array",
      "items": {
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
          "warnings": {
            "type": "object",
            "properties": {
              "windowDays": {
                "type": "integer",
                "minimum": 7,
                "maximum": 120
              },
              "attendanceRate": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1,
                "maximum": 10000
              },
              "absences": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1,
                "maximum": 50
              },
              "lateArrivals": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1,
                "maximum": 50
              },
              "missingWork": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1,
                "maximum": 50
              },
              "lateWork": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1,
                "maximum": 50
              },
              "gradeDrop": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1,
                "maximum": 10000
              },
              "minSignals": {
                "type": "integer",
                "minimum": 1,
                "maximum": 6
              }
            },
            "additionalProperties": false
          },
          "normalisers": {
            "enum": [
              "managers",
              "assessors",
              "teachers"
            ]
          },
          "setBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "setAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "revision": {
            "type": "integer"
          }
        },
        "required": [
          "tenantId",
          "warnings",
          "normalisers",
          "setBy",
          "setAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "inForce": {
      "type": "object",
      "properties": {
        "unitId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "warnings": {
          "type": "object",
          "properties": {
            "windowDays": {
              "type": "integer",
              "minimum": 7,
              "maximum": 120
            },
            "attendanceRate": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 10000
            },
            "absences": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "lateArrivals": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "missingWork": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "lateWork": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 50
            },
            "gradeDrop": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 1,
              "maximum": 10000
            },
            "minSignals": {
              "type": "integer",
              "minimum": 1,
              "maximum": 6
            }
          },
          "additionalProperties": false
        },
        "normalisers": {
          "enum": [
            "managers",
            "assessors",
            "teachers"
          ]
        }
      },
      "required": [
        "unitId",
        "warnings",
        "normalisers"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "units",
    "inForce"
  ],
  "additionalProperties": false
}
```

Example (teacher): What our thresholds are

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `grade.list_reports`

The progress reports of a class with their status (draft, in review, approved, sent), whether a comment is missing and whether an AI drafted it, and how many are in each status (its teachers, whoever oversees it, a manager).

| | |
|---|---|
| Kind | query |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `GET /v1/grade/list-reports` |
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
    "periodFrom": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "periodTo": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "status": {
      "enum": [
        "draft",
        "in_review",
        "approved",
        "sent"
      ]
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
    "reports": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "period": {
            "type": "object",
            "properties": {
              "label": {
                "type": "string"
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
              "label",
              "from",
              "to"
            ],
            "additionalProperties": false
          },
          "status": {
            "enum": [
              "draft",
              "in_review",
              "approved",
              "sent"
            ]
          },
          "commentMissing": {
            "type": "boolean"
          },
          "aiDrafted": {
            "type": "boolean"
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "revision": {
            "type": "integer"
          }
        },
        "required": [
          "id",
          "learnerId",
          "period",
          "status",
          "commentMissing",
          "aiDrafted",
          "updatedAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "counts": {
      "type": "object",
      "properties": {
        "draft": {
          "type": "integer",
          "minimum": 0
        },
        "in_review": {
          "type": "integer",
          "minimum": 0
        },
        "approved": {
          "type": "integer",
          "minimum": 0
        },
        "sent": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "draft",
        "in_review",
        "approved",
        "sent"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "reports",
    "counts"
  ],
  "additionalProperties": false
}
```

Example (teacher): Where 3B’s reports stand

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

## `grade.preview_normalisation`

Preview a normalisation of one assessment (the standing grades of one category of up to 20 classes, of an assignment or dated in a span, one per learner, at least 5 learners): z or T score (a mean and spread), percentile rank, a curve (add points, scale the best to a top, the root curve) or IRT over an exam’s item responses (Rasch’s partial credit model by JML, or 2PL by marginal maximum likelihood) — each grade raw and adjusted, the group’s statistics before and after, IRT’s items and warnings. Nothing is kept. Who may: the school’s grade rules. IRT adjusts only the grades that exam’s own results wrote (irt_exam_scope); Rasch’s JML estimates carry Wright’s (L−1)/L correction for their bias.

| | |
|---|---|
| Kind | query |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `GET /v1/grade/preview-normalisation` |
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
    "scope": {
      "type": "object",
      "properties": {
        "classIds": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "minItems": 1,
          "maxItems": 20
        },
        "category": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9_]{0,39}$"
        },
        "assignmentId": {
          "type": "string",
          "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
        "classIds",
        "category"
      ],
      "additionalProperties": false
    },
    "method": {
      "enum": [
        "z",
        "t",
        "percentile",
        "curve",
        "irt"
      ]
    },
    "params": {
      "type": "object",
      "properties": {
        "mean": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "spread": {
          "type": "integer",
          "minimum": 1,
          "maximum": 5000
        },
        "curve": {
          "enum": [
            "add",
            "top",
            "root"
          ]
        },
        "points": {
          "type": "integer",
          "minimum": 1,
          "maximum": 10000
        },
        "top": {
          "type": "integer",
          "minimum": 1,
          "maximum": 10000
        },
        "model": {
          "enum": [
            "rasch",
            "2pl"
          ]
        },
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "scope",
    "method"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "method": {
      "enum": [
        "z",
        "t",
        "percentile",
        "curve",
        "irt"
      ]
    },
    "params": {
      "type": "object",
      "description": "the method’s settings"
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "An entry’s raw and adjusted grade: entryId, learnerId, classId, raw, adjusted (basis points), value (z, T, percentile or θ), their labels in the class’s scale."
      }
    },
    "summary": {
      "type": "object",
      "description": "The group’s statistics before and after (n, mean, sd, adjustedMean, adjustedSd), IRT’s estimation (model, iterations, converged, items, excluded, skipped) and warnings. adjustedN counts the grades adjusted (IRT leaves the learners it did not measure raw); clipped counts the adjusted grades held at 0 or full marks (warning clipped)."
    },
    "alreadyNormalised": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "method",
    "params",
    "marks",
    "summary",
    "alreadyNormalised"
  ],
  "additionalProperties": false
}
```

Example (teacher): T scores for the mid-term test of both sections

```json
{"tenantId":"tn_abc123","scope":{"classIds":["cl_abc123","cl_abc124"],"category":"tests","assignmentId":"as_midterm1"},"method":"t"}
```

## `grade.publish_report`

Send approved reports (named, or every approved one of a class and period), as a person: each goes to its learner and the guardians who receive reports (the school’s guardian links), each told by a notification. Once sent a report never changes.

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/publish-report` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `ProgressReportPublished` |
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
    "reportIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 500
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "periodFrom": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "periodTo": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
    "sent": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "recipients": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "id",
          "learnerId",
          "recipients"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "sent"
  ],
  "additionalProperties": false
}
```

Example (teacher): Send 3B’s approved reports

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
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

## `grade.revert_normalisation`

Undo a normalisation run in force, with a reason (as a person the school’s grade rules allow): every grade it adjusted is read raw again; the run stays in the history as reverted.

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/revert-normalisation` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `NormalisationReverted` |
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
    "runId": {
      "type": "string",
      "pattern": "^nr_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "runId",
    "reason"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "run": {
      "type": "object",
      "description": "A normalisation run: id, scope, method, params, summary, status (active, reverted), who applied it and when, who reverted it, when and why."
    }
  },
  "required": [
    "run"
  ],
  "additionalProperties": false
}
```

Example (teacher): Undo it

```json
{"tenantId":"tn_abc123","runId":"nr_abc12345","reason":"Wrong group"}
```

## `grade.review_report`

Move a report on, as a person of the class’s staff: submit (a draft for review), approve (a draft or one in review; it needs a comment), return (back to draft).

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/review-report` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `ProgressReportReviewed` |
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
    "reportId": {
      "type": "string",
      "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "step": {
      "enum": [
        "submit",
        "approve",
        "return"
      ]
    }
  },
  "required": [
    "tenantId",
    "reportId",
    "revision",
    "step"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "description": "A progress report: id, classId, learnerId, period {label, from, to}, facts (the gradebook, attendance and work of the period), comment, and for the staff aiDrafted, status, recipients, who made, approved and sent it, revision."
}
```

Example (teacher): Approve it

```json
{"tenantId":"tn_abc123","reportId":"pr_abc12345","revision":2,"step":"approve"}
```

## `grade.set_rules`

Set the school’s grade rules (a manager), or a unit’s own (also whoever may manage the unit): the thresholds of the early warnings (the days looked back on; attendance below a rate; absences, late arrivals, missing and late work from a count; a drop of the grades) — a null switches a signal off — how many signals make a warning, and who may normalise grades (managers; also whoever may assess in the unit; also the class’s teachers). The nearest unit up the tree with its own rules wins, else the school’s. Give the revision you read (0: none yet).

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/set-rules` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `GradeRulesSet` |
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
    "warnings": {
      "type": "object",
      "properties": {
        "windowDays": {
          "type": "integer",
          "minimum": 7,
          "maximum": 120
        },
        "attendanceRate": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "absences": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "lateArrivals": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "missingWork": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "lateWork": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "gradeDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minSignals": {
          "type": "integer",
          "minimum": 1,
          "maximum": 6
        }
      },
      "additionalProperties": false
    },
    "normalisers": {
      "enum": [
        "managers",
        "assessors",
        "teachers"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 0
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "warnings": {
      "type": "object",
      "properties": {
        "windowDays": {
          "type": "integer",
          "minimum": 7,
          "maximum": 120
        },
        "attendanceRate": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "absences": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "lateArrivals": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "missingWork": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "lateWork": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 50
        },
        "gradeDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minSignals": {
          "type": "integer",
          "minimum": 1,
          "maximum": 6
        }
      },
      "additionalProperties": false
    },
    "normalisers": {
      "enum": [
        "managers",
        "assessors",
        "teachers"
      ]
    },
    "setBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "tenantId",
    "warnings",
    "normalisers",
    "setBy",
    "setAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Warn on two missing pieces of work or attendance under 80%

```json
{"tenantId":"tn_abc123","warnings":{"missingWork":2,"attendanceRate":8000},"normalisers":"assessors","revision":0}
```

## `grade.update_report`

Write a report’s comment, or take its facts again (refresh), as a person of the class’s staff. An approved report goes back to draft; a sent one never changes. A comment an AI drafted stays marked so.

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/grade/update-report` |
| MCP | — |
| Scopes | `grade:write` |
| Emits | `ProgressReportUpdated` |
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
    "reportId": {
      "type": "string",
      "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "comment": {
      "type": "string",
      "maxLength": 4000
    },
    "refresh": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "reportId",
    "revision"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "description": "A progress report: id, classId, learnerId, period {label, from, to}, facts (the gradebook, attendance and work of the period), comment, and for the staff aiDrafted, status, recipients, who made, approved and sent it, revision."
}
```

Example (teacher): The comment

```json
{"tenantId":"tn_abc123","reportId":"pr_abc12345","revision":1,"comment":"Steady progress in algebra; keep practising proofs."}
```
