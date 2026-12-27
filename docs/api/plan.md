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

## `plan.apply_template`

Follow a template in a draft plan: its locked axes get its terms, its restricted axes keep only the terms it allows (the others are named in the answer), open axes stay. The variants of the template followed before go with it.

| | |
|---|---|
| Kind | command |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/apply-template` |
| MCP | `noema_plan_apply_template` |
| Scopes | `plan:write` |
| Emits | `PedagogyTemplateApplied` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "templateId": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    }
  },
  "required": [
    "tenantId",
    "planId",
    "revision",
    "templateId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "plan": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "reteachId": {
          "type": "string",
          "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
        "release": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "minutes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "phases": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "minutes": {
                "type": "integer",
                "minimum": 1,
                "maximum": 600
              },
              "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 50
              },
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
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "dims": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "dimension": {
                            "type": "string",
                            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                            "maxLength": 80
                          },
                          "values": {
                            "type": "array",
                            "items": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "minItems": 1,
                            "maxItems": 8
                          }
                        },
                        "required": [
                          "dimension",
                          "values"
                        ],
                        "additionalProperties": false
                      },
                      "maxItems": 30
                    }
                  },
                  "required": [
                    "subject",
                    "item",
                    "dims"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "required": [
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "pedagogy": {
          "type": "object",
          "properties": {
            "terms": {
              "type": "object",
              "properties": {
                "learning-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "subject-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "principle": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-factor": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "myth": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "approach": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "planning-model": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "reference-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "syllabus-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "lesson-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "delivery-mode": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "teacher-role": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "instructional-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "technique": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "assessment-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "activity-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "interaction-pattern": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "engagement-element": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "material-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                }
              },
              "additionalProperties": false
            },
            "template": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "variants": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "axis": {
                    "enum": [
                      "learning-theory",
                      "subject-theory",
                      "principle",
                      "learner-factor",
                      "myth",
                      "approach",
                      "planning-model",
                      "reference-framework",
                      "syllabus-type",
                      "lesson-framework",
                      "delivery-mode",
                      "teacher-role",
                      "instructional-strategy",
                      "technique",
                      "assessment-type",
                      "activity-type",
                      "interaction-pattern",
                      "learner-strategy",
                      "engagement-element",
                      "material-type"
                    ]
                  },
                  "terms": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 1000
                  },
                  "declaredAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "axis",
                  "terms",
                  "reason",
                  "declaredAt"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            }
          },
          "required": [
            "terms",
            "variants"
          ],
          "additionalProperties": false
        },
        "status": {
          "enum": [
            "draft",
            "published",
            "discarded"
          ]
        },
        "aiDrafted": {
          "type": "boolean"
        },
        "aiRejected": {
          "type": "boolean"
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
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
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
        "archivedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "release",
        "minutes",
        "outcomes",
        "phases",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "set": {
      "type": "array",
      "items": {
        "enum": [
          "learning-theory",
          "subject-theory",
          "principle",
          "learner-factor",
          "myth",
          "approach",
          "planning-model",
          "reference-framework",
          "syllabus-type",
          "lesson-framework",
          "delivery-mode",
          "teacher-role",
          "instructional-strategy",
          "technique",
          "assessment-type",
          "activity-type",
          "interaction-pattern",
          "learner-strategy",
          "engagement-element",
          "material-type"
        ]
      }
    },
    "dropped": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          }
        },
        "required": [
          "axis",
          "term"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "plan",
    "set",
    "dropped"
  ],
  "additionalProperties": false
}
```

Example (teacher): noema self-study

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","revision":1,"templateId":"noema-self-study"}
```

## `plan.archive_lesson_plan`

Put a draft or a published plan aside: it leaves the teachers’ and managers’ lists of plans and their counts, and shows under the list’s Archived filter; an archived draft leaves the outcomes’ coverage. Nothing else about it changes: a published plan stays published, its learners still read and list it, and it still covers its outcomes (it was taught); an archived draft changes only once unarchived. Claude’s draft is not archived before a person decides on it (publish, discard or delete it: rule ai_draft_unpublished), so its review never waits unseen. By whoever may change it.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.1.0 |
| HTTP | `POST /v1/plan/archive-lesson-plan` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `LessonPlanArchived` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "planId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "plan": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "reteachId": {
          "type": "string",
          "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
        "release": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "minutes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "phases": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "minutes": {
                "type": "integer",
                "minimum": 1,
                "maximum": 600
              },
              "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 50
              },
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
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "dims": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "dimension": {
                            "type": "string",
                            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                            "maxLength": 80
                          },
                          "values": {
                            "type": "array",
                            "items": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "minItems": 1,
                            "maxItems": 8
                          }
                        },
                        "required": [
                          "dimension",
                          "values"
                        ],
                        "additionalProperties": false
                      },
                      "maxItems": 30
                    }
                  },
                  "required": [
                    "subject",
                    "item",
                    "dims"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "required": [
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "pedagogy": {
          "type": "object",
          "properties": {
            "terms": {
              "type": "object",
              "properties": {
                "learning-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "subject-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "principle": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-factor": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "myth": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "approach": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "planning-model": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "reference-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "syllabus-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "lesson-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "delivery-mode": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "teacher-role": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "instructional-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "technique": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "assessment-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "activity-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "interaction-pattern": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "engagement-element": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "material-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                }
              },
              "additionalProperties": false
            },
            "template": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "variants": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "axis": {
                    "enum": [
                      "learning-theory",
                      "subject-theory",
                      "principle",
                      "learner-factor",
                      "myth",
                      "approach",
                      "planning-model",
                      "reference-framework",
                      "syllabus-type",
                      "lesson-framework",
                      "delivery-mode",
                      "teacher-role",
                      "instructional-strategy",
                      "technique",
                      "assessment-type",
                      "activity-type",
                      "interaction-pattern",
                      "learner-strategy",
                      "engagement-element",
                      "material-type"
                    ]
                  },
                  "terms": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 1000
                  },
                  "declaredAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "axis",
                  "terms",
                  "reason",
                  "declaredAt"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            }
          },
          "required": [
            "terms",
            "variants"
          ],
          "additionalProperties": false
        },
        "status": {
          "enum": [
            "draft",
            "published",
            "discarded"
          ]
        },
        "aiDrafted": {
          "type": "boolean"
        },
        "aiRejected": {
          "type": "boolean"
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
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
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
        "archivedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "release",
        "minutes",
        "outcomes",
        "phases",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "plan",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): Last term’s plan

```json
{"tenantId":"tn_abc123","planId":"lp_abc123"}
```

## `plan.attach_roadmap`

Make a Roadmap attached to a class (class.attach_roadmap) the class’s syllabus, with its steps in the Roadmap’s order (their ids and titles, as the Roadmap names them). Called again when the Roadmap changed, it keeps the days of the steps it still has. A teacher of the class or a manager. Refused when the revision moved on (0: the first time).

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/attach-roadmap` |
| MCP | `noema_plan_attach_roadmap` |
| Scopes | `plan:write` |
| Emits | `PlanRoadmapAttached` |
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
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          }
        },
        "required": [
          "id",
          "title"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 500
    }
  },
  "required": [
    "tenantId",
    "classId",
    "roadmapId",
    "revision",
    "steps"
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
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "title": {
      "type": "string"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "opensAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "open": {
      "type": "boolean"
    },
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "stepId": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
          },
          "title": {
            "type": "string"
          },
          "position": {
            "type": "integer",
            "minimum": 1
          },
          "on": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "opensAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "open": {
            "type": "boolean"
          }
        },
        "required": [
          "stepId",
          "title",
          "position",
          "open"
        ],
        "additionalProperties": false
      }
    },
    "dated": {
      "type": "integer",
      "minimum": 0
    },
    "left": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "classId",
    "roadmapId",
    "title",
    "revision",
    "open",
    "steps"
  ],
  "additionalProperties": false
}
```

Example (teacher): Our maths Roadmap is the plan of the year

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","roadmapId":"cmaths01","revision":0,"steps":[{"id":"fractions","title":"Fractions"},{"id":"decimals","title":"Decimals"}]}
```

## `plan.check_dimensions`

The dimension check: the item schema the chosen terms produce (what each term needs from every item) and every item against it, with each finding’s stable code and i18n key. For a plan, or for terms and items given (an assignment, a bank).

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/check-dimensions` |
| MCP | `noema_plan_check_dimensions` |
| Scopes | `plan:read` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
        "maxLength": 80
      },
      "maxItems": 100
    },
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
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "dims": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "dimension": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "values": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "minItems": 1,
                  "maxItems": 8
                }
              },
              "required": [
                "dimension",
                "values"
              ],
              "additionalProperties": false
            },
            "maxItems": 30
          }
        },
        "required": [
          "subject",
          "item",
          "dims"
        ],
        "additionalProperties": false
      },
      "maxItems": 1000
    }
  },
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "schema": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "dimension": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "values": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            }
          },
          "required": {
            "type": "boolean"
          },
          "coverage": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "term": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "rule": {
                  "enum": [
                    "every_item",
                    "each_value",
                    "any_item"
                  ]
                },
                "min": {
                  "type": "integer",
                  "minimum": 1
                },
                "required": {
                  "type": "boolean"
                }
              },
              "required": [
                "term",
                "rule",
                "min",
                "required"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "dimension",
          "values",
          "required",
          "coverage"
        ],
        "additionalProperties": false
      }
    },
    "findings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "enum": [
              "unknown_term",
              "dimension_conflict",
              "dimension_no_items",
              "dimension_missing",
              "dimension_value_uncovered",
              "dimension_too_few",
              "dimension_value_not_allowed",
              "dimension_unknown",
              "term_wrong_axis",
              "term_myth",
              "template_locked",
              "template_restricted",
              "template_variant",
              "axis_open",
              "time_over",
              "time_under",
              "no_phases",
              "outcome_unknown",
              "outcome_unserved",
              "outcome_taxonomy_not_chosen",
              "release_old"
            ]
          },
          "severity": {
            "enum": [
              "error",
              "warning",
              "info"
            ]
          },
          "key": {
            "type": "string",
            "pattern": "^inst\\.plan\\.check\\.[a-z_]+$"
          },
          "params": {
            "type": "object",
            "description": "the values the message names (ids, English names, counts)"
          },
          "path": {
            "type": "string",
            "maxLength": 200
          }
        },
        "required": [
          "code",
          "severity",
          "key",
          "params"
        ],
        "additionalProperties": false
      }
    },
    "covered": {
      "type": "boolean"
    }
  },
  "required": [
    "release",
    "schema",
    "findings",
    "covered"
  ],
  "additionalProperties": false
}
```

Example (teacher): A plan’s items

```json
{"tenantId":"tn_abc123","planId":"lp_abc123"}
```

## `plan.check_lesson_plan`

The lesson plan check: the dimension check, the template’s rules (or the declared variants), time, outcomes, the release; errors first. A plan is published only without errors.

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/check-lesson-plan` |
| MCP | `noema_plan_check_lesson_plan` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "planId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "findings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "enum": [
              "unknown_term",
              "dimension_conflict",
              "dimension_no_items",
              "dimension_missing",
              "dimension_value_uncovered",
              "dimension_too_few",
              "dimension_value_not_allowed",
              "dimension_unknown",
              "term_wrong_axis",
              "term_myth",
              "template_locked",
              "template_restricted",
              "template_variant",
              "axis_open",
              "time_over",
              "time_under",
              "no_phases",
              "outcome_unknown",
              "outcome_unserved",
              "outcome_taxonomy_not_chosen",
              "release_old"
            ]
          },
          "severity": {
            "enum": [
              "error",
              "warning",
              "info"
            ]
          },
          "key": {
            "type": "string",
            "pattern": "^inst\\.plan\\.check\\.[a-z_]+$"
          },
          "params": {
            "type": "object",
            "description": "the values the message names (ids, English names, counts)"
          },
          "path": {
            "type": "string",
            "maxLength": 200
          }
        },
        "required": [
          "code",
          "severity",
          "key",
          "params"
        ],
        "additionalProperties": false
      }
    },
    "publishable": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "findings",
    "publishable",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Before publishing

```json
{"tenantId":"tn_abc123","planId":"lp_abc123"}
```

## `plan.copy_course_to_term`

Copy a course (a class the caller teaches, or a published course template of the library) into a class the caller teaches for a term of its calendar, as plan.preview_copy shows: plans and assignments as drafts, Roadmaps attached, due times moved to the new term, rubrics with their assignments. Nothing about learners ever copies. One copy per source, class and term (rule already_copied). A person’s act; nothing reaches learners until they publish.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/copy-course-to-term` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `CourseCopied` |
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
    "fromClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "fromTermId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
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
    "toClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "toTermId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "parts": {
      "type": "array",
      "items": {
        "enum": [
          "plans",
          "roadmaps",
          "assignments"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    }
  },
  "required": [
    "tenantId",
    "toClassId",
    "toTermId"
  ],
  "additionalProperties": false,
  "description": "The source is a class (fromClassId; fromTermId: the term it ran in, by default the term of its first assignment’s due day) or a published course template of the library (itemId, version: by default the published one). parts: only these parts of the course (its plans, its Roadmaps, its assignments with their rubrics); all of them when absent."
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "copyId": {
      "type": "string",
      "pattern": "^cc_[A-Za-z0-9_-]{6,64}$"
    },
    "toClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "toTermId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "plans": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "assignments": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
      }
    },
    "roadmaps": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^c[a-z0-9]{2,30}$"
      }
    },
    "rubrics": {
      "type": "integer",
      "minimum": 0
    },
    "moved": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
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
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "adjusted": {
            "enum": [
              "after_term",
              "before_term",
              "not_school_day"
            ]
          }
        },
        "required": [
          "title",
          "to",
          "dueAt"
        ],
        "additionalProperties": false
      }
    },
    "never": {
      "type": "array",
      "items": {
        "enum": [
          "enrolments",
          "guardians",
          "posts",
          "submissions",
          "grades",
          "feedback",
          "variants",
          "extensions",
          "groups",
          "peer_reviews",
          "reteaching",
          "predictions",
          "class_picture"
        ]
      }
    },
    "learners": {
      "type": "integer",
      "minimum": 0,
      "maximum": 0
    }
  },
  "required": [
    "copyId",
    "toClassId",
    "toTermId",
    "plans",
    "assignments",
    "roadmaps",
    "rubrics",
    "moved",
    "never",
    "learners"
  ],
  "additionalProperties": false
}
```

Example (teacher): Copy into next autumn

```json
{"tenantId":"tn_abc123","fromClassId":"cl_abc123","toClassId":"cl_def456","toTermId":"cp_autumn27"}
```

## `plan.create_lesson_plan`

Make a lesson plan (a draft): its minutes, phases with their items, the outcomes it serves, for a class or not yet, optionally working out a reteaching lesson of the class picture, read in a catalogue release (the newest when none is named). By a teacher of the class or a manager, in their own name.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/create-lesson-plan` |
| MCP | `noema_plan_create_lesson_plan` |
| Scopes | `plan:write` |
| Emits | `LessonPlanCreated` |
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
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    }
  },
  "required": [
    "tenantId",
    "title",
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
    "id": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "pedagogy": {
      "type": "object",
      "properties": {
        "terms": {
          "type": "object",
          "properties": {
            "learning-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "subject-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "principle": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-factor": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "myth": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "approach": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "planning-model": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "reference-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "syllabus-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "lesson-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "delivery-mode": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "teacher-role": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "instructional-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "technique": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "assessment-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "activity-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "interaction-pattern": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "engagement-element": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "material-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            }
          },
          "additionalProperties": false
        },
        "template": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "variants": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "maxItems": 12
              },
              "reason": {
                "type": "string",
                "minLength": 1,
                "maxLength": 1000
              },
              "declaredAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "axis",
              "terms",
              "reason",
              "declaredAt"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "terms",
        "variants"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "draft",
        "published",
        "discarded"
      ]
    },
    "aiDrafted": {
      "type": "boolean"
    },
    "aiRejected": {
      "type": "boolean"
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
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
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
    "archivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "release",
    "minutes",
    "outcomes",
    "phases",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): A lesson on falling bodies

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Falling bodies","subject":"phys","minutes":45,"phases":[{"title":"Predict","minutes":10,"items":[{"subject":"phys","item":"ch3-q2","dims":[{"dimension":"poe-phase","values":["predict"]}]}]},{"title":"Observe and explain","minutes":30,"items":[{"subject":"phys","item":"ch3-q3","dims":[{"dimension":"poe-phase","values":["observe","explain"]}]}]}]}
```

## `plan.declare_variant`

Depart from the template’s rule on one axis of a draft plan, with the reason: the axis takes these terms, and the check names the variant instead of a fault.

| | |
|---|---|
| Kind | command |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/declare-variant` |
| MCP | `noema_plan_declare_variant` |
| Scopes | `plan:write` |
| Emits | `PedagogyVariantDeclared` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "axis": {
      "enum": [
        "learning-theory",
        "subject-theory",
        "principle",
        "learner-factor",
        "myth",
        "approach",
        "planning-model",
        "reference-framework",
        "syllabus-type",
        "lesson-framework",
        "delivery-mode",
        "teacher-role",
        "instructional-strategy",
        "technique",
        "assessment-type",
        "activity-type",
        "interaction-pattern",
        "learner-strategy",
        "engagement-element",
        "material-type"
      ]
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
        "maxLength": 80
      },
      "maxItems": 12
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000
    }
  },
  "required": [
    "tenantId",
    "planId",
    "revision",
    "axis",
    "terms",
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
    "id": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "pedagogy": {
      "type": "object",
      "properties": {
        "terms": {
          "type": "object",
          "properties": {
            "learning-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "subject-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "principle": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-factor": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "myth": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "approach": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "planning-model": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "reference-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "syllabus-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "lesson-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "delivery-mode": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "teacher-role": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "instructional-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "technique": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "assessment-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "activity-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "interaction-pattern": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "engagement-element": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "material-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            }
          },
          "additionalProperties": false
        },
        "template": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "variants": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "maxItems": 12
              },
              "reason": {
                "type": "string",
                "minLength": 1,
                "maxLength": 1000
              },
              "declaredAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "axis",
              "terms",
              "reason",
              "declaredAt"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "terms",
        "variants"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "draft",
        "published",
        "discarded"
      ]
    },
    "aiDrafted": {
      "type": "boolean"
    },
    "aiRejected": {
      "type": "boolean"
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
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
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
    "archivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "release",
    "minutes",
    "outcomes",
    "phases",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Pair work in a template that locks whole-class teaching

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","revision":3,"axis":"interaction-pattern","terms":["pair-work"],"reason":"The class is small and works in pairs well"}
```

## `plan.define_outcome`

Define a learning outcome of the tenant, optionally on an objective taxonomy (revised Bloom, SOLO, Webb’s DOK, Fink, Marzano) with a level along each dimension it declares. By a teacher or a manager, in their own name; never changed.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/define-outcome` |
| MCP | `noema_plan_define_outcome` |
| Scopes | `plan:write` |
| Emits | `OutcomeDefined` |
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
    "code": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$"
    },
    "text": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000
    },
    "lang": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "taxonomy": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "levels": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "dimension": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "value": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          }
        },
        "required": [
          "dimension",
          "value"
        ],
        "additionalProperties": false
      },
      "maxItems": 8
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    }
  },
  "required": [
    "tenantId",
    "text"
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
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "frameworkId": {
      "type": "string",
      "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$"
    },
    "text": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000
    },
    "lang": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "taxonomy": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "levels": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "dimension": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "value": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          }
        },
        "required": [
          "dimension",
          "value"
        ],
        "additionalProperties": false
      },
      "maxItems": 8
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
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
    "text",
    "levels",
    "madeBy",
    "madeAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Understand why bodies fall together

```json
{"tenantId":"tn_abc123","text":"Explain why a heavier body does not fall faster","subject":"phys","taxonomy":"revised-bloom-taxonomy","levels":[{"dimension":"cognitive-process","value":"understand"},{"dimension":"knowledge-type","value":"conceptual"}]}
```

## `plan.delete_draft`

Delete a draft lesson plan that was never published, from the revision read: its phases, outcomes and pedagogy are gone for good. A published plan is never deleted (archive it). An AI draft’s pending review item is settled as rejected by the person who deletes it. Its author or a manager; a person’s decision: an agent’s or a service’s call is refused. Sent again once the draft is gone (a retry after a lost answer), it answers already: true and changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.1.0 |
| HTTP | `POST /v1/plan/delete-draft` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `LessonPlanDeleted` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "planId",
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "deleted": {
      "const": true
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "planId",
    "deleted",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): A draft made by mistake

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","revision":1}
```

## `plan.discard_draft`

Discard a draft lesson plan from the revision read: it is never published and leaves the lists of plans (it stays as a record). An AI draft’s pending review item is settled as rejected by the person who discards it. Its author or a manager; a person’s decision: an agent’s or a service’s call is refused. Sent again from the same revision, it answers the first discard (already: true).

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.1.0 |
| HTTP | `POST /v1/plan/discard-draft` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `LessonPlanDiscarded` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "planId",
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
    "plan": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "reteachId": {
          "type": "string",
          "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
        "release": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "minutes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "phases": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "minutes": {
                "type": "integer",
                "minimum": 1,
                "maximum": 600
              },
              "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 50
              },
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
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "dims": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "dimension": {
                            "type": "string",
                            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                            "maxLength": 80
                          },
                          "values": {
                            "type": "array",
                            "items": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "minItems": 1,
                            "maxItems": 8
                          }
                        },
                        "required": [
                          "dimension",
                          "values"
                        ],
                        "additionalProperties": false
                      },
                      "maxItems": 30
                    }
                  },
                  "required": [
                    "subject",
                    "item",
                    "dims"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "required": [
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "pedagogy": {
          "type": "object",
          "properties": {
            "terms": {
              "type": "object",
              "properties": {
                "learning-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "subject-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "principle": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-factor": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "myth": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "approach": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "planning-model": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "reference-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "syllabus-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "lesson-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "delivery-mode": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "teacher-role": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "instructional-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "technique": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "assessment-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "activity-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "interaction-pattern": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "engagement-element": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "material-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                }
              },
              "additionalProperties": false
            },
            "template": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "variants": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "axis": {
                    "enum": [
                      "learning-theory",
                      "subject-theory",
                      "principle",
                      "learner-factor",
                      "myth",
                      "approach",
                      "planning-model",
                      "reference-framework",
                      "syllabus-type",
                      "lesson-framework",
                      "delivery-mode",
                      "teacher-role",
                      "instructional-strategy",
                      "technique",
                      "assessment-type",
                      "activity-type",
                      "interaction-pattern",
                      "learner-strategy",
                      "engagement-element",
                      "material-type"
                    ]
                  },
                  "terms": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 1000
                  },
                  "declaredAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "axis",
                  "terms",
                  "reason",
                  "declaredAt"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            }
          },
          "required": [
            "terms",
            "variants"
          ],
          "additionalProperties": false
        },
        "status": {
          "enum": [
            "draft",
            "published",
            "discarded"
          ]
        },
        "aiDrafted": {
          "type": "boolean"
        },
        "aiRejected": {
          "type": "boolean"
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
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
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
        "archivedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "release",
        "minutes",
        "outcomes",
        "phases",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "plan",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): An abandoned draft

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","revision":2}
```

## `plan.draft_with_ai`

Claude drafts a lesson plan for a teacher: the texts it wrote (title, phases and their texts), the items, outcomes and catalogue terms it proposes, optionally under a template. The server checks the structure (the lesson plan check, as plan.check_lesson_plan) and keeps it as a draft marked as Claude’s, in the oversight queue for review; the class’s learners see nothing of it. Only a person publishes it (plan.publish_lesson_plan), which is their approval. Run as a teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/draft-with-ai` |
| MCP | `noema_plan_draft_with_ai` |
| Scopes | `plan:write` |
| Emits | `DraftProduced` |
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
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 20
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "template": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "pedagogy": {
      "type": "object",
      "properties": {
        "learning-theory": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "subject-theory": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "principle": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "learner-factor": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "myth": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "approach": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "planning-model": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "reference-framework": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "syllabus-type": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "lesson-framework": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "delivery-mode": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "teacher-role": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "instructional-strategy": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "technique": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "assessment-type": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "activity-type": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "interaction-pattern": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "learner-strategy": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "engagement-element": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        },
        "material-type": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 12
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "title",
    "minutes",
    "phases"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "plan": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "reteachId": {
          "type": "string",
          "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
        "release": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "minutes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "phases": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "minutes": {
                "type": "integer",
                "minimum": 1,
                "maximum": 600
              },
              "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 50
              },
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
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "dims": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "dimension": {
                            "type": "string",
                            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                            "maxLength": 80
                          },
                          "values": {
                            "type": "array",
                            "items": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "minItems": 1,
                            "maxItems": 8
                          }
                        },
                        "required": [
                          "dimension",
                          "values"
                        ],
                        "additionalProperties": false
                      },
                      "maxItems": 30
                    }
                  },
                  "required": [
                    "subject",
                    "item",
                    "dims"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "required": [
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "pedagogy": {
          "type": "object",
          "properties": {
            "terms": {
              "type": "object",
              "properties": {
                "learning-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "subject-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "principle": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-factor": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "myth": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "approach": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "planning-model": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "reference-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "syllabus-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "lesson-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "delivery-mode": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "teacher-role": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "instructional-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "technique": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "assessment-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "activity-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "interaction-pattern": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "engagement-element": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "material-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                }
              },
              "additionalProperties": false
            },
            "template": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "variants": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "axis": {
                    "enum": [
                      "learning-theory",
                      "subject-theory",
                      "principle",
                      "learner-factor",
                      "myth",
                      "approach",
                      "planning-model",
                      "reference-framework",
                      "syllabus-type",
                      "lesson-framework",
                      "delivery-mode",
                      "teacher-role",
                      "instructional-strategy",
                      "technique",
                      "assessment-type",
                      "activity-type",
                      "interaction-pattern",
                      "learner-strategy",
                      "engagement-element",
                      "material-type"
                    ]
                  },
                  "terms": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 1000
                  },
                  "declaredAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "axis",
                  "terms",
                  "reason",
                  "declaredAt"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            }
          },
          "required": [
            "terms",
            "variants"
          ],
          "additionalProperties": false
        },
        "status": {
          "enum": [
            "draft",
            "published",
            "discarded"
          ]
        },
        "aiDrafted": {
          "type": "boolean"
        },
        "aiRejected": {
          "type": "boolean"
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
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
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
        "archivedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "release",
        "minutes",
        "outcomes",
        "phases",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "findings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "enum": [
              "unknown_term",
              "dimension_conflict",
              "dimension_no_items",
              "dimension_missing",
              "dimension_value_uncovered",
              "dimension_too_few",
              "dimension_value_not_allowed",
              "dimension_unknown",
              "term_wrong_axis",
              "term_myth",
              "template_locked",
              "template_restricted",
              "template_variant",
              "axis_open",
              "time_over",
              "time_under",
              "no_phases",
              "outcome_unknown",
              "outcome_unserved",
              "outcome_taxonomy_not_chosen",
              "release_old"
            ]
          },
          "severity": {
            "enum": [
              "error",
              "warning",
              "info"
            ]
          },
          "key": {
            "type": "string",
            "pattern": "^inst\\.plan\\.check\\.[a-z_]+$"
          },
          "params": {
            "type": "object",
            "description": "the values the message names (ids, English names, counts)"
          },
          "path": {
            "type": "string",
            "maxLength": 200
          }
        },
        "required": [
          "code",
          "severity",
          "key",
          "params"
        ],
        "additionalProperties": false
      }
    },
    "review": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "status": {
          "enum": [
            "awaiting_approval",
            "approved",
            "rejected",
            "discarded"
          ]
        },
        "queueItem": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "approvedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref",
        "status"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "plan",
    "findings",
    "review"
  ],
  "additionalProperties": false
}
```

Example (agent): A lesson on falling bodies, drafted

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Falling bodies","subject":"phys","minutes":40,"phases":[{"title":"Predict","minutes":10,"items":[{"subject":"phys","item":"ch3-q2","dims":[{"dimension":"poe-phase","values":["predict"]}]}]},{"title":"Observe and explain","minutes":30,"items":[{"subject":"phys","item":"ch3-q3","dims":[{"dimension":"poe-phase","values":["observe","explain"]}]}]}],"pedagogy":{"technique":["predict-observe-explain"]}}
```

## `plan.duplicate_lesson_plan`

Copy a plan (a draft, a published or an archived one) into a new draft with the title given, for the same class or another the caller teaches (a manager: any): its minutes, phases, outcomes and pedagogy, in the source’s release, never its review items nor its reteaching lesson. Claude’s draft is copied only once a person published it, which approved it: one pending review is refused (rule ai_draft_unpublished: publish it first, a copy is no way around the review), one discarded or rejected is never copied (rule ai_draft_discarded, or ai_draft_rejected). A person’s copy is a plain plan of theirs; an agent’s copy is marked as AI-written and waits for review.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.2.0 |
| HTTP | `POST /v1/plan/duplicate-lesson-plan` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `LessonPlanDuplicated` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "planId",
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
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "pedagogy": {
      "type": "object",
      "properties": {
        "terms": {
          "type": "object",
          "properties": {
            "learning-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "subject-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "principle": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-factor": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "myth": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "approach": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "planning-model": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "reference-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "syllabus-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "lesson-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "delivery-mode": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "teacher-role": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "instructional-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "technique": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "assessment-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "activity-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "interaction-pattern": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "engagement-element": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "material-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            }
          },
          "additionalProperties": false
        },
        "template": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "variants": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "maxItems": 12
              },
              "reason": {
                "type": "string",
                "minLength": 1,
                "maxLength": 1000
              },
              "declaredAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "axis",
              "terms",
              "reason",
              "declaredAt"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "terms",
        "variants"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "draft",
        "published",
        "discarded"
      ]
    },
    "aiDrafted": {
      "type": "boolean"
    },
    "aiRejected": {
      "type": "boolean"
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
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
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
    "archivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "release",
    "minutes",
    "outcomes",
    "phases",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Next term’s lesson

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","title":"Falling bodies (copy)","classId":"cl_abc123"}
```

## `plan.get_draft`

A lesson plan Claude drafted, for its review: the plan, its lesson plan check, and whether a person has approved it (by publishing it) or it still waits. Its author, the teachers of its class and the managers; never a learner.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.1.0 |
| HTTP | `GET /v1/plan/get-draft` |
| MCP | `noema_plan_get_draft` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "planId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "plan": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "reteachId": {
          "type": "string",
          "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
        "release": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "minutes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "phases": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "minutes": {
                "type": "integer",
                "minimum": 1,
                "maximum": 600
              },
              "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 50
              },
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
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "dims": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "dimension": {
                            "type": "string",
                            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                            "maxLength": 80
                          },
                          "values": {
                            "type": "array",
                            "items": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "minItems": 1,
                            "maxItems": 8
                          }
                        },
                        "required": [
                          "dimension",
                          "values"
                        ],
                        "additionalProperties": false
                      },
                      "maxItems": 30
                    }
                  },
                  "required": [
                    "subject",
                    "item",
                    "dims"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "required": [
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "pedagogy": {
          "type": "object",
          "properties": {
            "terms": {
              "type": "object",
              "properties": {
                "learning-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "subject-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "principle": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-factor": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "myth": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "approach": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "planning-model": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "reference-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "syllabus-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "lesson-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "delivery-mode": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "teacher-role": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "instructional-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "technique": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "assessment-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "activity-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "interaction-pattern": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "engagement-element": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "material-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                }
              },
              "additionalProperties": false
            },
            "template": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "variants": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "axis": {
                    "enum": [
                      "learning-theory",
                      "subject-theory",
                      "principle",
                      "learner-factor",
                      "myth",
                      "approach",
                      "planning-model",
                      "reference-framework",
                      "syllabus-type",
                      "lesson-framework",
                      "delivery-mode",
                      "teacher-role",
                      "instructional-strategy",
                      "technique",
                      "assessment-type",
                      "activity-type",
                      "interaction-pattern",
                      "learner-strategy",
                      "engagement-element",
                      "material-type"
                    ]
                  },
                  "terms": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 1000
                  },
                  "declaredAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "axis",
                  "terms",
                  "reason",
                  "declaredAt"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            }
          },
          "required": [
            "terms",
            "variants"
          ],
          "additionalProperties": false
        },
        "status": {
          "enum": [
            "draft",
            "published",
            "discarded"
          ]
        },
        "aiDrafted": {
          "type": "boolean"
        },
        "aiRejected": {
          "type": "boolean"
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
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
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
        "archivedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "release",
        "minutes",
        "outcomes",
        "phases",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "findings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "enum": [
              "unknown_term",
              "dimension_conflict",
              "dimension_no_items",
              "dimension_missing",
              "dimension_value_uncovered",
              "dimension_too_few",
              "dimension_value_not_allowed",
              "dimension_unknown",
              "term_wrong_axis",
              "term_myth",
              "template_locked",
              "template_restricted",
              "template_variant",
              "axis_open",
              "time_over",
              "time_under",
              "no_phases",
              "outcome_unknown",
              "outcome_unserved",
              "outcome_taxonomy_not_chosen",
              "release_old"
            ]
          },
          "severity": {
            "enum": [
              "error",
              "warning",
              "info"
            ]
          },
          "key": {
            "type": "string",
            "pattern": "^inst\\.plan\\.check\\.[a-z_]+$"
          },
          "params": {
            "type": "object",
            "description": "the values the message names (ids, English names, counts)"
          },
          "path": {
            "type": "string",
            "maxLength": 200
          }
        },
        "required": [
          "code",
          "severity",
          "key",
          "params"
        ],
        "additionalProperties": false
      }
    },
    "review": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "status": {
          "enum": [
            "awaiting_approval",
            "approved",
            "rejected",
            "discarded"
          ]
        },
        "queueItem": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "approvedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref",
        "status"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "plan",
    "findings",
    "review"
  ],
  "additionalProperties": false
}
```

Example (teacher): Claude’s draft

```json
{"tenantId":"tn_abc123","planId":"lp_abc123"}
```

## `plan.get_lesson_plan`

A lesson plan: its author, the teachers of its class and the managers read it; the class’s learners read it once it is published.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.2.0 |
| HTTP | `GET /v1/plan/get-lesson-plan` |
| MCP | `noema_plan_get_lesson_plan` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "planId"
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
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "pedagogy": {
      "type": "object",
      "properties": {
        "terms": {
          "type": "object",
          "properties": {
            "learning-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "subject-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "principle": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-factor": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "myth": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "approach": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "planning-model": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "reference-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "syllabus-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "lesson-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "delivery-mode": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "teacher-role": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "instructional-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "technique": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "assessment-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "activity-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "interaction-pattern": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "engagement-element": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "material-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            }
          },
          "additionalProperties": false
        },
        "template": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "variants": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "maxItems": 12
              },
              "reason": {
                "type": "string",
                "minLength": 1,
                "maxLength": 1000
              },
              "declaredAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "axis",
              "terms",
              "reason",
              "declaredAt"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "terms",
        "variants"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "draft",
        "published",
        "discarded"
      ]
    },
    "aiDrafted": {
      "type": "boolean"
    },
    "aiRejected": {
      "type": "boolean"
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
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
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
    "archivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "release",
    "minutes",
    "outcomes",
    "phases",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): A plan

```json
{"tenantId":"tn_abc123","planId":"lp_abc123"}
```

## `plan.get_outcome_coverage`

Which learning outcomes the published lesson plans and the mapped items serve, and which none does yet (a framework’s, a subject’s, or the tenant’s; optionally counting one class’s plans).

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/get-outcome-coverage` |
| MCP | `noema_plan_get_outcome_coverage` |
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
    "frameworkId": {
      "type": "string",
      "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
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
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcome": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$"
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 1000
          },
          "published": {
            "type": "integer",
            "minimum": 0
          },
          "drafts": {
            "type": "integer",
            "minimum": 0
          },
          "items": {
            "type": "integer",
            "minimum": 0
          },
          "placed": {
            "type": "integer",
            "minimum": 0
          },
          "aligned": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "covered": {
            "type": "boolean"
          }
        },
        "required": [
          "outcome",
          "text",
          "published",
          "drafts",
          "items",
          "placed",
          "aligned",
          "covered"
        ],
        "additionalProperties": false
      }
    },
    "covered": {
      "type": "integer",
      "minimum": 0
    },
    "uncovered": {
      "type": "integer",
      "minimum": 0
    },
    "cut": {
      "type": "boolean"
    }
  },
  "required": [
    "outcomes",
    "covered",
    "uncovered"
  ],
  "additionalProperties": false
}
```

Example (teacher): A framework’s coverage

```json
{"tenantId":"tn_abc123","frameworkId":"fw_abc123"}
```

## `plan.get_release_schedule`

When a class’s content opens: every release of its syllabus in the order they open, with the day and time in the tenant’s time zone, the exact instant and whether it is open now; from and to (days) narrow it. The class’s members and the tenant’s managers read it.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/get-release-schedule` |
| MCP | `noema_plan_get_release_schedule` |
| Scopes | `plan:read` |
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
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
    "timeZone": {
      "type": "string"
    },
    "today": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "releases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "roadmapId": {
            "type": "string",
            "pattern": "^c[a-z0-9]{2,30}$"
          },
          "stepId": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
          },
          "on": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "at": {
            "type": "string",
            "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
          },
          "timeZone": {
            "type": "string"
          },
          "opensAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "open": {
            "type": "boolean"
          },
          "cleared": {
            "type": "boolean"
          }
        },
        "required": [
          "classId",
          "roadmapId"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "classId",
    "timeZone",
    "today",
    "releases"
  ],
  "additionalProperties": false
}
```

Example (teacher): What opens next?

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `plan.get_syllabus`

A class’s syllabus: each Roadmap of it with its steps in order, the day each is taught, and when it opens to the learners (open: from that exact instant on). The class’s members and the tenant’s managers read it.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/get-syllabus` |
| MCP | `noema_plan_get_syllabus` |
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
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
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
    "timeZone": {
      "type": "string"
    },
    "today": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "syllabi": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "roadmapId": {
            "type": "string",
            "pattern": "^c[a-z0-9]{2,30}$"
          },
          "title": {
            "type": "string"
          },
          "revision": {
            "type": "integer",
            "minimum": 0
          },
          "opensAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "open": {
            "type": "boolean"
          },
          "steps": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "stepId": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
                },
                "title": {
                  "type": "string"
                },
                "position": {
                  "type": "integer",
                  "minimum": 1
                },
                "on": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                },
                "opensAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "open": {
                  "type": "boolean"
                }
              },
              "required": [
                "stepId",
                "title",
                "position",
                "open"
              ],
              "additionalProperties": false
            }
          },
          "dated": {
            "type": "integer",
            "minimum": 0
          },
          "left": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "classId",
          "roadmapId",
          "title",
          "revision",
          "open",
          "steps"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "classId",
    "timeZone",
    "today",
    "syllabi"
  ],
  "additionalProperties": false
}
```

Example (learner): What do we learn when?

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `plan.import_case_framework`

Import a CASE 1.1 framework package (1EdTech Competencies and Academic Standards Exchange: its CFDocument, CFItems and CFAssociations, as the JSON binding gives them) as a framework of learning outcomes: each CFItem an outcome (its fullStatement, its humanCodingScheme as the code when it fits), the CASE identifiers kept, isChildOf as each item’s parent, and the associations that align two statements (exactMatchOf, isRelatedTo, isPeerOf, isPartOf, isTranslationOf, replacedBy) as outcome maps where both ends are outcomes here. The same package again changes nothing; other content under a version already kept is refused. dryRun: nothing is written; the answer says, item by item, what is new, changed or the same against the newest framework the same CASE document became, and what is gone (the screens’ preview, docs/adr/103). By a manager.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/import-case-framework` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `FrameworkImported` |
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
    "package": {
      "type": "object",
      "description": "a CASE 1.1 CFPackage"
    },
    "dryRun": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "package"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "framework": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "version": {
          "type": "string",
          "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$"
        },
        "source": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        },
        "hash": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "outcomes": {
          "type": "integer",
          "minimum": 0
        },
        "importedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "importedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "name",
        "version",
        "hash",
        "outcomes",
        "importedBy",
        "importedAt"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "created",
        "unchanged",
        "preview"
      ]
    },
    "outcomes": {
      "type": "integer",
      "minimum": 0
    },
    "associations": {
      "type": "integer",
      "minimum": 0
    },
    "mapped": {
      "type": "integer",
      "minimum": 0
    },
    "preview": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "version": {
          "type": "string"
        },
        "outcome": {
          "enum": [
            "new",
            "update",
            "unchanged",
            "version_taken"
          ]
        },
        "previous": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string",
              "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
            },
            "version": {
              "type": "string"
            }
          },
          "required": [
            "id",
            "version"
          ],
          "additionalProperties": false
        },
        "items": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "caseId": {
                "type": "string"
              },
              "code": {
                "type": "string"
              },
              "text": {
                "type": "string"
              },
              "change": {
                "enum": [
                  "new",
                  "changed",
                  "same"
                ]
              },
              "before": {
                "type": "object",
                "properties": {
                  "code": {
                    "type": "string"
                  },
                  "text": {
                    "type": "string"
                  }
                },
                "required": [
                  "code",
                  "text"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "caseId",
              "code",
              "text",
              "change"
            ],
            "additionalProperties": false
          }
        },
        "gone": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "caseId": {
                "type": "string"
              },
              "code": {
                "type": "string"
              },
              "text": {
                "type": "string"
              }
            },
            "required": [
              "caseId",
              "code",
              "text"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "name",
        "version",
        "outcome",
        "items",
        "gone"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "status",
    "outcomes",
    "associations"
  ],
  "additionalProperties": false
}
```

Example (admin): A CASE framework with one item

```json
{"tenantId":"tn_abc123","package":{"CFDocument":{"identifier":"9b2f1c3e-0000-4000-8000-000000000001","uri":"https://case.example.org/uri/9b2f1c3e-0000-4000-8000-000000000001","creator":"Ministry","title":"Mathematics, upper secondary","lastChangeDateTime":"2026-06-01T00:00:00+00:00","version":"2026"},"CFItems":[{"identifier":"9b2f1c3e-0000-4000-8000-000000000002","uri":"https://case.example.org/uri/9b2f1c3e-0000-4000-8000-000000000002","fullStatement":"Solve linear equations in one unknown","humanCodingScheme":"M.1.1","lastChangeDateTime":"2026-06-01T00:00:00+00:00"}],"CFAssociations":[]}}
```

## `plan.import_framework`

Import a framework of learning outcomes (a curriculum, a standard) whole: once per name and version; the same framework again changes nothing, other content under a version already kept is refused. By a manager.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/import-framework` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `FrameworkImported` |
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
      "maxLength": 120
    },
    "version": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$"
    },
    "source": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$"
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 1000
          },
          "lang": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "taxonomy": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "dimension": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "value": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                }
              },
              "required": [
                "dimension",
                "value"
              ],
              "additionalProperties": false
            },
            "maxItems": 8
          }
        },
        "required": [
          "code",
          "text"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 2000
    }
  },
  "required": [
    "tenantId",
    "name",
    "version",
    "outcomes"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "framework": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "version": {
          "type": "string",
          "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$"
        },
        "source": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        },
        "hash": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "outcomes": {
          "type": "integer",
          "minimum": 0
        },
        "importedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "importedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "name",
        "version",
        "hash",
        "outcomes",
        "importedBy",
        "importedAt"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "created",
        "unchanged"
      ]
    },
    "outcomes": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "framework",
    "status",
    "outcomes"
  ],
  "additionalProperties": false
}
```

Example (admin): Two outcomes of a physics curriculum

```json
{"tenantId":"tn_abc123","name":"Physics, lower secondary","version":"2024","outcomes":[{"code":"P.1","text":"Describe motion with distance and time"},{"code":"P.2","text":"Explain why bodies fall together","taxonomy":"solo-taxonomy","levels":[{"dimension":"solo-level","value":"relational"}]}]}
```

## `plan.list_class_predictions`

A teacher’s own predictions, newest first, each compared with what the class’s shared answers in its window [from, to) show (waiting while fewer than 5 learners answered; final once the window has ended), and their calibration: mean gap and bias. Only the teacher who predicted reads them; optionally one class’s, one lesson’s.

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
    "lessonRef": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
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
              "to": {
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
              "to",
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
              },
              "cut": {
                "type": "boolean"
              },
              "final": {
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

## `plan.list_frameworks`

The frameworks of learning outcomes the tenant imported (name, version, how many outcomes), the newest import first. Any member reads them.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/list-frameworks` |
| MCP | `noema_plan_list_frameworks` |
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
    "frameworks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "version": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$"
          },
          "source": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500
          },
          "hash": {
            "type": "string",
            "pattern": "^[0-9a-f]{64}$"
          },
          "outcomes": {
            "type": "integer",
            "minimum": 0
          },
          "importedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "importedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "name",
          "version",
          "hash",
          "outcomes",
          "importedBy",
          "importedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "frameworks"
  ],
  "additionalProperties": false
}
```

Example (teacher): The tenant’s frameworks

```json
{"tenantId":"tn_abc123"}
```

## `plan.list_lesson_plans`

The lesson plans the caller may read in the tenant, the newest change first; optionally one class’s, drafts or published only.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.3.0 |
| HTTP | `GET /v1/plan/list-lesson-plans` |
| MCP | `noema_plan_list_lesson_plans` |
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
    "status": {
      "enum": [
        "draft",
        "published",
        "discarded"
      ]
    },
    "archived": {
      "type": "boolean"
    },
    "mine": {
      "type": "boolean"
    },
    "cursor": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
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
    "plans": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "reteachId": {
            "type": "string",
            "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
          "release": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
          "phases": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 120
                },
                "minutes": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 600
                },
                "text": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 4000
                },
                "outcomes": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                  },
                  "maxItems": 50
                },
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
                      "title": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 200
                      },
                      "dims": {
                        "type": "array",
                        "items": {
                          "type": "object",
                          "properties": {
                            "dimension": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "values": {
                              "type": "array",
                              "items": {
                                "type": "string",
                                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                                "maxLength": 80
                              },
                              "minItems": 1,
                              "maxItems": 8
                            }
                          },
                          "required": [
                            "dimension",
                            "values"
                          ],
                          "additionalProperties": false
                        },
                        "maxItems": 30
                      }
                    },
                    "required": [
                      "subject",
                      "item",
                      "dims"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 60
                }
              },
              "required": [
                "title",
                "minutes"
              ],
              "additionalProperties": false
            },
            "maxItems": 20
          },
          "pedagogy": {
            "type": "object",
            "properties": {
              "terms": {
                "type": "object",
                "properties": {
                  "learning-theory": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "subject-theory": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "principle": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "learner-factor": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "myth": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "approach": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "planning-model": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reference-framework": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "syllabus-type": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "lesson-framework": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "delivery-mode": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "teacher-role": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "instructional-strategy": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "technique": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "assessment-type": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "activity-type": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "interaction-pattern": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "learner-strategy": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "engagement-element": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "material-type": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  }
                },
                "additionalProperties": false
              },
              "template": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "variants": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "axis": {
                      "enum": [
                        "learning-theory",
                        "subject-theory",
                        "principle",
                        "learner-factor",
                        "myth",
                        "approach",
                        "planning-model",
                        "reference-framework",
                        "syllabus-type",
                        "lesson-framework",
                        "delivery-mode",
                        "teacher-role",
                        "instructional-strategy",
                        "technique",
                        "assessment-type",
                        "activity-type",
                        "interaction-pattern",
                        "learner-strategy",
                        "engagement-element",
                        "material-type"
                      ]
                    },
                    "terms": {
                      "type": "array",
                      "items": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "maxItems": 12
                    },
                    "reason": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 1000
                    },
                    "declaredAt": {
                      "type": "string",
                      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                    }
                  },
                  "required": [
                    "axis",
                    "terms",
                    "reason",
                    "declaredAt"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 20
              }
            },
            "required": [
              "terms",
              "variants"
            ],
            "additionalProperties": false
          },
          "status": {
            "enum": [
              "draft",
              "published",
              "discarded"
            ]
          },
          "aiDrafted": {
            "type": "boolean"
          },
          "aiRejected": {
            "type": "boolean"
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
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "revision": {
            "type": "integer",
            "minimum": 1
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
          "archivedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "tenantId",
          "title",
          "release",
          "minutes",
          "outcomes",
          "phases",
          "status",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    }
  },
  "required": [
    "plans"
  ],
  "additionalProperties": false
}
```

Example (teacher): A class’s plans

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `plan.list_outcomes`

The tenant’s learning outcomes, by framework and code; optionally one framework’s or one subject’s. Any member reads them.

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.1.0 |
| HTTP | `GET /v1/plan/list-outcomes` |
| MCP | `noema_plan_list_outcomes` |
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
    "frameworkId": {
      "type": "string",
      "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "cursor": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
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
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "frameworkId": {
            "type": "string",
            "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$"
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 1000
          },
          "lang": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "taxonomy": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "dimension": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "value": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                }
              },
              "required": [
                "dimension",
                "value"
              ],
              "additionalProperties": false
            },
            "maxItems": 8
          },
          "release": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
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
          "text",
          "levels",
          "madeBy",
          "madeAt"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    }
  },
  "required": [
    "outcomes"
  ],
  "additionalProperties": false
}
```

Example (teacher): A framework’s outcomes

```json
{"tenantId":"tn_abc123","frameworkId":"fw_abc123"}
```

## `plan.list_templates`

The templates a lesson plan may follow: «Αυτομελέτη noema» (the self-study policy as a template) and the catalogue’s, each a rule per axis (locked or restricted terms; every other axis open).

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/list-templates` |
| MCP | `noema_plan_list_templates` |
| Scopes | `plan:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "field": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
      "maxLength": 120
    }
  },
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "templates": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "name": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "required": [
              "en"
            ],
            "additionalProperties": false
          },
          "family": {
            "enum": [
              "behavioural",
              "information-processing",
              "social",
              "personal",
              "hybrid",
              "andragogical",
              "organisational",
              "planning",
              "language-method"
            ]
          },
          "field": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
            "maxLength": 120
          },
          "rules": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "axis": {
                  "enum": [
                    "learning-theory",
                    "subject-theory",
                    "principle",
                    "learner-factor",
                    "myth",
                    "approach",
                    "planning-model",
                    "reference-framework",
                    "syllabus-type",
                    "lesson-framework",
                    "delivery-mode",
                    "teacher-role",
                    "instructional-strategy",
                    "technique",
                    "assessment-type",
                    "activity-type",
                    "interaction-pattern",
                    "learner-strategy",
                    "engagement-element",
                    "material-type"
                  ]
                },
                "mode": {
                  "enum": [
                    "locked",
                    "restricted"
                  ]
                },
                "terms": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  }
                }
              },
              "required": [
                "axis",
                "mode",
                "terms"
              ],
              "additionalProperties": false
            }
          },
          "origin": {
            "enum": [
              "catalogue",
              "noema"
            ]
          }
        },
        "required": [
          "id",
          "name",
          "family",
          "field",
          "rules",
          "origin"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "release",
    "templates"
  ],
  "additionalProperties": false
}
```

Example (teacher): Every template

```json
{}
```

## `plan.map_outcome`

Map a learning outcome to an item that serves it, or align it to another outcome (of another framework). By a teacher or a manager; never changed, once each.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/map-outcome` |
| MCP | `noema_plan_map_outcome` |
| Scopes | `plan:write` |
| Emits | `OutcomeMapped` |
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
    "outcomeId": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "item": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "target": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "outcomeId"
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
      "pattern": "^om_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "outcomeId": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "item",
        "outcome"
      ]
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "item": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "target": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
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
    "outcomeId",
    "kind",
    "madeBy",
    "madeAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): An exercise that serves an outcome

```json
{"tenantId":"tn_abc123","outcomeId":"lo_abc123","subject":"phys","item":"ch3-q2"}
```

## `plan.preview_copy`

What copying a course into a class for a term would make, before anything is made: the plans (as drafts), the Roadmaps (and whether the class follows one already), the assignments (as drafts) with each due day moved to the same day of the new term — the next school day when that one is not, the term’s last school day when past its end — and the rubrics. It names what never copies: everything about learners (learners: always 0).

| | |
|---|---|
| Kind | query |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `GET /v1/plan/preview-copy` |
| MCP | `noema_plan_preview_copy` |
| Scopes | `plan:read` |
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
    "fromClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "fromTermId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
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
    "toClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "toTermId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "parts": {
      "type": "array",
      "items": {
        "enum": [
          "plans",
          "roadmaps",
          "assignments"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    }
  },
  "required": [
    "tenantId",
    "toClassId",
    "toTermId"
  ],
  "additionalProperties": false,
  "description": "The source is a class (fromClassId; fromTermId: the term it ran in, by default the term of its first assignment’s due day) or a published course template of the library (itemId, version: by default the published one). parts: only these parts of the course (its plans, its Roadmaps, its assignments with their rubrics); all of them when absent."
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "toClassId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "toTerm": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string"
        },
        "startsOn": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "endsOn": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "id",
        "name",
        "startsOn",
        "endsOn"
      ],
      "additionalProperties": false
    },
    "fromTerm": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string"
        },
        "startsOn": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "endsOn": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "id",
        "name",
        "startsOn",
        "endsOn"
      ],
      "additionalProperties": false
    },
    "timeZone": {
      "type": "string"
    },
    "plans": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string"
          },
          "minutes": {
            "type": "integer"
          }
        },
        "required": [
          "title"
        ],
        "additionalProperties": false
      }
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
            "type": "string"
          },
          "attached": {
            "type": "boolean"
          }
        },
        "required": [
          "roadmapId",
          "title"
        ],
        "additionalProperties": false
      }
    },
    "assignments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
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
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "adjusted": {
            "enum": [
              "after_term",
              "before_term",
              "not_school_day"
            ]
          }
        },
        "required": [
          "title",
          "to",
          "dueAt"
        ],
        "additionalProperties": false
      }
    },
    "rubrics": {
      "type": "integer",
      "minimum": 0
    },
    "never": {
      "type": "array",
      "items": {
        "enum": [
          "enrolments",
          "guardians",
          "posts",
          "submissions",
          "grades",
          "feedback",
          "variants",
          "extensions",
          "groups",
          "peer_reviews",
          "reteaching",
          "predictions",
          "class_picture"
        ]
      }
    },
    "learners": {
      "type": "integer",
      "minimum": 0,
      "maximum": 0
    },
    "copiedBefore": {
      "type": "boolean"
    }
  },
  "required": [
    "toClassId",
    "toTerm",
    "timeZone",
    "plans",
    "roadmaps",
    "assignments",
    "never",
    "learners"
  ],
  "additionalProperties": false
}
```

Example (teacher): Physics A of last spring into next autumn

```json
{"tenantId":"tn_abc123","fromClassId":"cl_abc123","toClassId":"cl_def456","toTermId":"cp_autumn27"}
```

## `plan.publish_lesson_plan`

Publish a draft lesson plan from the revision read, once it passes the lesson plan check: the class’s learners read it from then on, and it never changes. A person’s decision: an agent’s or a service’s call is refused.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.2.0 |
| HTTP | `POST /v1/plan/publish-lesson-plan` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `LessonPlanPublished` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "planId",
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
    "plan": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "reteachId": {
          "type": "string",
          "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
        "release": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "minutes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "phases": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "minutes": {
                "type": "integer",
                "minimum": 1,
                "maximum": 600
              },
              "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 50
              },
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
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "dims": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "dimension": {
                            "type": "string",
                            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                            "maxLength": 80
                          },
                          "values": {
                            "type": "array",
                            "items": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "minItems": 1,
                            "maxItems": 8
                          }
                        },
                        "required": [
                          "dimension",
                          "values"
                        ],
                        "additionalProperties": false
                      },
                      "maxItems": 30
                    }
                  },
                  "required": [
                    "subject",
                    "item",
                    "dims"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "required": [
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "pedagogy": {
          "type": "object",
          "properties": {
            "terms": {
              "type": "object",
              "properties": {
                "learning-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "subject-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "principle": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-factor": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "myth": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "approach": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "planning-model": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "reference-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "syllabus-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "lesson-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "delivery-mode": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "teacher-role": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "instructional-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "technique": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "assessment-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "activity-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "interaction-pattern": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "engagement-element": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "material-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                }
              },
              "additionalProperties": false
            },
            "template": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "variants": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "axis": {
                    "enum": [
                      "learning-theory",
                      "subject-theory",
                      "principle",
                      "learner-factor",
                      "myth",
                      "approach",
                      "planning-model",
                      "reference-framework",
                      "syllabus-type",
                      "lesson-framework",
                      "delivery-mode",
                      "teacher-role",
                      "instructional-strategy",
                      "technique",
                      "assessment-type",
                      "activity-type",
                      "interaction-pattern",
                      "learner-strategy",
                      "engagement-element",
                      "material-type"
                    ]
                  },
                  "terms": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 1000
                  },
                  "declaredAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "axis",
                  "terms",
                  "reason",
                  "declaredAt"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            }
          },
          "required": [
            "terms",
            "variants"
          ],
          "additionalProperties": false
        },
        "status": {
          "enum": [
            "draft",
            "published",
            "discarded"
          ]
        },
        "aiDrafted": {
          "type": "boolean"
        },
        "aiRejected": {
          "type": "boolean"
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
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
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
        "archivedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "release",
        "minutes",
        "outcomes",
        "phases",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "plan",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): Publish

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","revision":4}
```

## `plan.record_class_prediction`

Before a lesson, a teacher of the class predicts how many of the class will get a subject or an exercise (basis points): a set of one to five questions of the lesson at once, each once (a question of the lesson already predicted is refused, rule predicted). After it, plan.list_class_predictions compares each prediction with the class’s shared answers. Private: only that teacher reads it, never a manager; never a grade.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 2.0.0 |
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "predictions": {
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
          "predictedBp": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          }
        },
        "required": [
          "subject",
          "predictedBp"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 5
    }
  },
  "required": [
    "tenantId",
    "classId",
    "predictions"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "predictions": {
      "type": "array",
      "items": {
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
          "to": {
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
          "to",
          "recordedAt"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 5
    }
  },
  "required": [
    "predictions"
  ],
  "additionalProperties": false
}
```

Example (teacher): Six in ten will get the second exercise, eight in ten the third

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","lessonRef":"lp_week1","from":"2027-02-08T09:00:00Z","predictions":[{"subject":"phys-s01","item":"q2","predictedBp":6000},{"subject":"phys-s01","item":"q3","predictedBp":8000}]}
```

## `plan.schedule_release`

Hold a Roadmap of a class’s syllabus, or one of its steps, back until a day and a time of the tenant’s time zone: it opens to the class’s learners at exactly that moment (a time the clock skips that day opens when the clock jumps over it; one it passes twice, the first time). Again for the same Roadmap and step: the new time; clear: never held back. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/schedule-release` |
| MCP | `noema_plan_schedule_release` |
| Scopes | `plan:write` |
| Emits | `ContentReleaseScheduled` |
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
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "stepId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
    },
    "on": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "at": {
      "type": "string",
      "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
    },
    "clear": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "roadmapId"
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
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "stepId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
    },
    "on": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "at": {
      "type": "string",
      "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
    },
    "timeZone": {
      "type": "string"
    },
    "opensAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "open": {
      "type": "boolean"
    },
    "cleared": {
      "type": "boolean"
    }
  },
  "required": [
    "classId",
    "roadmapId"
  ],
  "additionalProperties": false
}
```

Example (teacher): Decimals open on Monday at eight

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","roadmapId":"cmaths01","stepId":"decimals","on":"2027-01-18","at":"08:00"}
```

Example (teacher): Open it now

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","roadmapId":"cmaths01","stepId":"decimals","clear":true}
```

## `plan.schedule_steps`

Date the steps of a class’s syllabus: by hand (steps: each step with its day, or null to undate it), or spread over the class’s lessons from a day on (spread: so many steps a lesson, from a step on), on the days of its timetable — or, with no timetable, its school days — so holidays and days outside a term are skipped. Steps beyond the last lesson found are left undated (left). A teacher of the class or a manager. Refused when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/schedule-steps` |
| MCP | `noema_plan_schedule_steps` |
| Scopes | `plan:write` |
| Emits | `StepsScheduled` |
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
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "stepId": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
          },
          "on": {
            "type": [
              "string",
              "null"
            ],
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          }
        },
        "required": [
          "stepId",
          "on"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 500
    },
    "spread": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "perLesson": {
          "type": "integer",
          "minimum": 1,
          "maximum": 10
        },
        "startAt": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
        }
      },
      "required": [
        "from"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "classId",
    "roadmapId",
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "roadmapId": {
      "type": "string",
      "pattern": "^c[a-z0-9]{2,30}$"
    },
    "title": {
      "type": "string"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "opensAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "open": {
      "type": "boolean"
    },
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "stepId": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
          },
          "title": {
            "type": "string"
          },
          "position": {
            "type": "integer",
            "minimum": 1
          },
          "on": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "opensAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "open": {
            "type": "boolean"
          }
        },
        "required": [
          "stepId",
          "title",
          "position",
          "open"
        ],
        "additionalProperties": false
      }
    },
    "dated": {
      "type": "integer",
      "minimum": 0
    },
    "left": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "classId",
    "roadmapId",
    "title",
    "revision",
    "open",
    "steps"
  ],
  "additionalProperties": false
}
```

Example (teacher): One step a lesson from Monday

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","roadmapId":"cmaths01","revision":1,"spread":{"from":"2027-01-11","perLesson":1}}
```

Example (teacher): Decimals after the holiday

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","roadmapId":"cmaths01","revision":2,"steps":[{"stepId":"decimals","on":"2027-01-18"}]}
```

## `plan.set_pedagogy`

Choose the catalogue terms of one axis of a draft plan (an empty list leaves the axis open). A term is on that axis and never a myth; an axis the template locks is not chosen (declare a variant), and on a restricted axis only its terms.

| | |
|---|---|
| Kind | command |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/set-pedagogy` |
| MCP | `noema_plan_set_pedagogy` |
| Scopes | `plan:write` |
| Emits | `PedagogySet` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "axis": {
      "enum": [
        "learning-theory",
        "subject-theory",
        "principle",
        "learner-factor",
        "myth",
        "approach",
        "planning-model",
        "reference-framework",
        "syllabus-type",
        "lesson-framework",
        "delivery-mode",
        "teacher-role",
        "instructional-strategy",
        "technique",
        "assessment-type",
        "activity-type",
        "interaction-pattern",
        "learner-strategy",
        "engagement-element",
        "material-type"
      ]
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
        "maxLength": 80
      },
      "maxItems": 12
    }
  },
  "required": [
    "tenantId",
    "planId",
    "revision",
    "axis",
    "terms"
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
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "pedagogy": {
      "type": "object",
      "properties": {
        "terms": {
          "type": "object",
          "properties": {
            "learning-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "subject-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "principle": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-factor": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "myth": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "approach": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "planning-model": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "reference-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "syllabus-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "lesson-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "delivery-mode": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "teacher-role": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "instructional-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "technique": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "assessment-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "activity-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "interaction-pattern": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "engagement-element": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "material-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            }
          },
          "additionalProperties": false
        },
        "template": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "variants": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "maxItems": 12
              },
              "reason": {
                "type": "string",
                "minLength": 1,
                "maxLength": 1000
              },
              "declaredAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "axis",
              "terms",
              "reason",
              "declaredAt"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "terms",
        "variants"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "draft",
        "published",
        "discarded"
      ]
    },
    "aiDrafted": {
      "type": "boolean"
    },
    "aiRejected": {
      "type": "boolean"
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
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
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
    "archivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "release",
    "minutes",
    "outcomes",
    "phases",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Predict, observe, explain

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","revision":1,"axis":"technique","terms":["predict-observe-explain"]}
```

## `plan.unarchive_lesson_plan`

Bring an archived plan back into the lists of plans and their counts (a draft: into the coverage too), as it was. By whoever may change it.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/unarchive-lesson-plan` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `LessonPlanUnarchived` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "planId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "plan": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "reteachId": {
          "type": "string",
          "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
        "release": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "minutes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 600
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "phases": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "minutes": {
                "type": "integer",
                "minimum": 1,
                "maximum": 600
              },
              "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 50
              },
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
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "dims": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "dimension": {
                            "type": "string",
                            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                            "maxLength": 80
                          },
                          "values": {
                            "type": "array",
                            "items": {
                              "type": "string",
                              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                              "maxLength": 80
                            },
                            "minItems": 1,
                            "maxItems": 8
                          }
                        },
                        "required": [
                          "dimension",
                          "values"
                        ],
                        "additionalProperties": false
                      },
                      "maxItems": 30
                    }
                  },
                  "required": [
                    "subject",
                    "item",
                    "dims"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "required": [
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        },
        "pedagogy": {
          "type": "object",
          "properties": {
            "terms": {
              "type": "object",
              "properties": {
                "learning-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "subject-theory": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "principle": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-factor": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "myth": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "approach": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "planning-model": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "reference-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "syllabus-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "lesson-framework": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "delivery-mode": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "teacher-role": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "instructional-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "technique": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "assessment-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "activity-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "interaction-pattern": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "learner-strategy": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "engagement-element": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                },
                "material-type": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                    "maxLength": 80
                  },
                  "maxItems": 12
                }
              },
              "additionalProperties": false
            },
            "template": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "variants": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "axis": {
                    "enum": [
                      "learning-theory",
                      "subject-theory",
                      "principle",
                      "learner-factor",
                      "myth",
                      "approach",
                      "planning-model",
                      "reference-framework",
                      "syllabus-type",
                      "lesson-framework",
                      "delivery-mode",
                      "teacher-role",
                      "instructional-strategy",
                      "technique",
                      "assessment-type",
                      "activity-type",
                      "interaction-pattern",
                      "learner-strategy",
                      "engagement-element",
                      "material-type"
                    ]
                  },
                  "terms": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "maxItems": 12
                  },
                  "reason": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 1000
                  },
                  "declaredAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "axis",
                  "terms",
                  "reason",
                  "declaredAt"
                ],
                "additionalProperties": false
              },
              "maxItems": 20
            }
          },
          "required": [
            "terms",
            "variants"
          ],
          "additionalProperties": false
        },
        "status": {
          "enum": [
            "draft",
            "published",
            "discarded"
          ]
        },
        "aiDrafted": {
          "type": "boolean"
        },
        "aiRejected": {
          "type": "boolean"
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
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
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
        "archivedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "release",
        "minutes",
        "outcomes",
        "phases",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "plan",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): Back to the list

```json
{"tenantId":"tn_abc123","planId":"lp_abc123"}
```

## `plan.update_lesson_plan`

Change a draft lesson plan from the revision read: its title, subject, minutes, outcomes or phases (its pedagogy changes with plan.set_pedagogy, plan.apply_template and plan.declare_variant). A published plan never changes.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/update-lesson-plan` |
| MCP | `noema_plan_update_lesson_plan` |
| Scopes | `plan:write` |
| Emits | `LessonPlanUpdated` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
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
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    }
  },
  "required": [
    "tenantId",
    "planId",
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
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "reteachId": {
      "type": "string",
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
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
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "phases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "minutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "maxItems": 50
          },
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
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "dims": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "dimension": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "values": {
                        "type": "array",
                        "items": {
                          "type": "string",
                          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                          "maxLength": 80
                        },
                        "minItems": 1,
                        "maxItems": 8
                      }
                    },
                    "required": [
                      "dimension",
                      "values"
                    ],
                    "additionalProperties": false
                  },
                  "maxItems": 30
                }
              },
              "required": [
                "subject",
                "item",
                "dims"
              ],
              "additionalProperties": false
            },
            "maxItems": 60
          }
        },
        "required": [
          "title",
          "minutes"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "pedagogy": {
      "type": "object",
      "properties": {
        "terms": {
          "type": "object",
          "properties": {
            "learning-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "subject-theory": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "principle": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-factor": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "myth": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "approach": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "planning-model": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "reference-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "syllabus-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "lesson-framework": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "delivery-mode": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "teacher-role": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "instructional-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "technique": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "assessment-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "activity-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "interaction-pattern": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "learner-strategy": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "engagement-element": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            },
            "material-type": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "maxItems": 12
            }
          },
          "additionalProperties": false
        },
        "template": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "variants": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "maxItems": 12
              },
              "reason": {
                "type": "string",
                "minLength": 1,
                "maxLength": 1000
              },
              "declaredAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "axis",
              "terms",
              "reason",
              "declaredAt"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "terms",
        "variants"
      ],
      "additionalProperties": false
    },
    "status": {
      "enum": [
        "draft",
        "published",
        "discarded"
      ]
    },
    "aiDrafted": {
      "type": "boolean"
    },
    "aiRejected": {
      "type": "boolean"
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
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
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
    "archivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "release",
    "minutes",
    "outcomes",
    "phases",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Ten more minutes

```json
{"tenantId":"tn_abc123","planId":"lp_abc123","revision":2,"minutes":55}
```
