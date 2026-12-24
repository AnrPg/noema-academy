# plan

Generated from the operation registry. Do not edit.

## `plan.add_reteach`

Plan a lesson to teach something again (a subject, an exercise and its wrong answer, a misconception or a failure subtype) for a group of the class’s learners, or the whole class. By a teacher of the class or a manager; never changed.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/add-reteach` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `ReteachAdded` |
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
    }
  },
  "required": [
    "tenantId",
    "classId",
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
```

Example (teacher): Five learners who still pick option 1

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Heat is not a substance","subject":"phys","item":"ch3-q2","choice":"1","learners":["u_a","u_b","u_c","u_d","u_e"],"plannedFor":"2027-02-08T09:00:00Z"}
```

## `plan.list_class_predictions`

A teacher’s own predictions, newest first, each compared with what the class’s shared answers since its lesson show (waiting while fewer than 5 learners answered), and their calibration: mean gap and bias. Only the teacher who predicted reads them.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/list-class-predictions` |
| MCP | — |
| Scopes | `plan:read` |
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
          "prediction": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
              },
              "tenantId": {
                "type": "string",
                "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
              },
              "classId": {
                "type": "string",
                "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
              },
              "lessonRef": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "subject": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "item": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "predictedBp": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "from": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "recordedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "id",
              "tenantId",
              "classId",
              "subject",
              "predictedBp",
              "from",
              "recordedAt"
            ],
            "additionalProperties": false
          },
          "outcome": {
            "type": "object",
            "properties": {
              "status": {
                "enum": [
                  "waiting",
                  "compared"
                ]
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              },
              "actualBp": {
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
              "gapBp": {
                "type": "integer",
                "minimum": -10000,
                "maximum": 10000
              },
              "close": {
                "type": "boolean"
              }
            },
            "required": [
              "status",
              "learners"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "prediction",
          "outcome"
        ],
        "additionalProperties": false
      }
    },
    "calibration": {
      "type": "object",
      "properties": {
        "compared": {
          "type": "integer",
          "minimum": 0
        },
        "meanGapBp": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "biasBp": {
          "type": "integer",
          "minimum": -10000,
          "maximum": 10000
        },
        "close": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "compared",
        "meanGapBp",
        "biasBp",
        "close"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): How close I was this month

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `plan.record_class_prediction`

Before a lesson, a teacher of the class predicts how many of the class will get a subject or an exercise (basis points). After it, plan.list_class_predictions compares the prediction with the class’s shared answers. Private: only that teacher reads it, never a manager; never a grade.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/record-class-prediction` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `ClassPredictionRecorded` |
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
    "lessonRef": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "item": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "predictedBp": {
      "type": "integer",
      "minimum": 0,
      "maximum": 10000
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "subject",
    "predictedBp"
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
      "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonRef": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "item": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "predictedBp": {
      "type": "integer",
      "minimum": 0,
      "maximum": 10000
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "recordedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "subject",
    "predictedBp",
    "from",
    "recordedAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Six in ten will get the second exercise

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","lessonRef":"lp_week1","subject":"phys-s01","item":"q2","predictedBp":6000,"from":"2027-02-08T09:00:00Z"}
```
