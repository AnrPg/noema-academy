# assess

Generated from the operation registry. Do not edit.

## `assess.add_items`

Add items to the bank of a unit (or the whole school), or a new version of items already there (itemId: the item at its current version). Each is tagged with the tenant’s learning outcomes and its level along the taxonomy (cognitive-process → apply), a difficulty from 1 to 5, an isomorph family, and for a parametric item its parameters ({{name}} in its stem). Staff of the tenant; people only, never an agent. A variant keeps the version it used.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/add-items` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ItemsAdded` |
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "family": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,64}$"
          },
          "retire": {
            "type": "boolean"
          },
          "kind": {
            "enum": [
              "choice",
              "short",
              "open",
              "task"
            ]
          },
          "stem": {
            "type": "string",
            "minLength": 1,
            "maxLength": 10000,
            "pattern": "\\S"
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 1000,
              "pattern": "\\S"
            },
            "maxItems": 10
          },
          "key": {
            "type": "string",
            "maxLength": 2000
          },
          "points": {
            "type": "number",
            "minimum": 0.5,
            "maximum": 100
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "minItems": 1,
            "maxItems": 10
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "dimension": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                },
                "value": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                }
              },
              "required": [
                "dimension",
                "value"
              ],
              "additionalProperties": false
            },
            "minItems": 1,
            "maxItems": 6
          },
          "difficulty": {
            "type": "integer",
            "minimum": 1,
            "maximum": 5
          },
          "params": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9_]{0,23}$"
                },
                "min": {
                  "type": "integer"
                },
                "max": {
                  "type": "integer"
                },
                "step": {
                  "type": "integer",
                  "minimum": 1
                }
              },
              "required": [
                "name",
                "min",
                "max"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
            },
            "maxItems": 20
          }
        },
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 100
    }
  },
  "required": [
    "tenantId",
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "sharedWith": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "family": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,64}$"
          },
          "status": {
            "enum": [
              "active",
              "retired"
            ]
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "kind": {
            "enum": [
              "choice",
              "short",
              "open",
              "task"
            ]
          },
          "stem": {
            "type": "string",
            "minLength": 1,
            "maxLength": 10000,
            "pattern": "\\S"
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 1000,
              "pattern": "\\S"
            },
            "maxItems": 10
          },
          "key": {
            "type": "string",
            "maxLength": 2000
          },
          "points": {
            "type": "number",
            "minimum": 0.5,
            "maximum": 100
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "minItems": 1,
            "maxItems": 10
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "dimension": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                },
                "value": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                }
              },
              "required": [
                "dimension",
                "value"
              ],
              "additionalProperties": false
            },
            "minItems": 1,
            "maxItems": 6
          },
          "difficulty": {
            "type": "integer",
            "minimum": 1,
            "maximum": 5
          },
          "params": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9_]{0,23}$"
                },
                "min": {
                  "type": "integer"
                },
                "max": {
                  "type": "integer"
                },
                "step": {
                  "type": "integer",
                  "minimum": 1
                }
              },
              "required": [
                "name",
                "min",
                "max"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
            },
            "maxItems": 20
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "sharedWith",
          "status",
          "version",
          "kind",
          "stem",
          "points",
          "outcomes",
          "levels",
          "difficulty"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two items on adding fractions

```json
{"tenantId":"tn_abc123","unitId":"ou_maths01","items":[{"kind":"short","stem":"Work out {{a}}/7 + 2/7.","key":"({{a}}+2)/7","points":2,"outcomes":["lo_frac0001"],"levels":[{"dimension":"cognitive-process","value":"apply"}],"difficulty":2,"family":"frac-add-same","params":[{"name":"a","min":1,"max":4,"step":1}]},{"kind":"open","stem":"Explain why 1/2 + 1/3 is not 2/5.","key":"Common denominator; adding parts of different wholes.","points":4,"outcomes":["lo_frac0001"],"levels":[{"dimension":"cognitive-process","value":"understand"}],"difficulty":3}]}
```

## `assess.apply_accommodations`

Apply the learners’ accommodations to an exam, read from their student records (S1-ENR) as they hold on its day: extra time and rest breaks lengthen their minutes, a separate room is theirs (roomId, reserved), a reader, a scribe, larger text… An accommodation that changes nothing the exam measures is applied at once; one that does (a reader in a reading test) waits for a person: decisions apply it — and the result is flagged not comparable — or decline it. The exam’s staff, who may read the learners’ accommodations (a teacher of their class, support staff, a manager).

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/apply-accommodations` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `AccommodationApplied` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "maxItems": 500
    },
    "decisions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "accommodationId": {
            "type": "string",
            "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
          },
          "decision": {
            "enum": [
              "apply",
              "decline"
            ]
          },
          "roomId": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "required": [
          "learnerId",
          "accommodationId",
          "decision"
        ],
        "additionalProperties": false
      },
      "maxItems": 500
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "sittings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "examId": {
            "type": "string",
            "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
          },
          "examTitle": {
            "type": "string"
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "minutes": {
            "type": "integer",
            "minimum": 1
          },
          "roomId": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          },
          "accommodated": {
            "type": "boolean"
          },
          "comparable": {
            "type": "boolean"
          },
          "pending": {
            "type": "boolean"
          },
          "accommodations": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "accommodationId": {
                  "type": "string",
                  "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
                },
                "kind": {
                  "enum": [
                    "extra_time",
                    "larger_text",
                    "reader",
                    "scribe",
                    "separate_room",
                    "rest_breaks",
                    "assistive_technology",
                    "alternative_format",
                    "other"
                  ]
                },
                "extraTimePercent": {
                  "type": "integer"
                },
                "textScalePercent": {
                  "type": "integer"
                },
                "breakMinutesPerHour": {
                  "type": "integer"
                },
                "constructs": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "reading",
                      "writing",
                      "spelling",
                      "calculation",
                      "speaking",
                      "listening",
                      "speed"
                    ]
                  }
                },
                "changesWhatIsMeasured": {
                  "type": "boolean"
                },
                "decision": {
                  "enum": [
                    "applied",
                    "pending",
                    "declined"
                  ]
                },
                "decidedBy": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "decidedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "accommodationId",
                "kind",
                "constructs",
                "changesWhatIsMeasured",
                "decision"
              ],
              "additionalProperties": false
            }
          },
          "recorded": {
            "type": "boolean"
          }
        },
        "required": [
          "examId",
          "learnerId",
          "minutes",
          "accommodated",
          "comparable",
          "pending",
          "accommodations"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "examId",
    "sittings"
  ],
  "additionalProperties": false
}
```

Example (teacher): Apply what the records say

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

Example (teacher): Maria’s reader in the reading test: yes, flagged

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","decisions":[{"learnerId":"p_maria","accommodationId":"ac_abc123","decision":"apply"}]}
```

## `assess.approve_diagnosis`

Approve learners’ diagnoses, each with a note for them if wanted: only then do the learner and their guardians see the report (without the staff’s suggestions), and the learner’s learning log takes its graded evidence where their share contract allows. Refused for a diagnosis made before the scores were finalised again. A person of the exam’s staff, never an agent.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/approve-diagnosis` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ExamDiagnosisApproved` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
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
          "note": {
            "type": "string",
            "maxLength": 2000
          }
        },
        "required": [
          "learnerId"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 500
    }
  },
  "required": [
    "tenantId",
    "examId",
    "learners"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "round": {
      "type": "integer",
      "minimum": 1
    },
    "approved": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    }
  },
  "required": [
    "examId",
    "round",
    "approved"
  ],
  "additionalProperties": false
}
```

Example (teacher): Maria’s report, with a word

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","learners":[{"learnerId":"p_maria","note":"Well done on ratios."}]}
```

## `assess.assign_markers`

Set up the marking of a written exam: blind (markers see anonymous codes, never learners, until the identities are revealed) or not; who marks — by question (a cell of the blueprint to its markers, the rest to the pool) or by paper (whole scripts dealt in turns); a second marking of a sample with the difference that sends a response to a moderator; rubrics for items; the appeal window. Every learner’s script gets its anonymous code. Markers are members of staff; the exam’s staff set it up, until the marks are finalised. revision: the setup’s, once there is one.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/assign-markers` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `MarkersAssigned` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "blind": {
      "type": "boolean"
    },
    "allocation": {
      "enum": [
        "question",
        "paper"
      ]
    },
    "markers": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 50
    },
    "rules": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "level": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "markers": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "minItems": 1,
            "maxItems": 50
          }
        },
        "required": [
          "outcomeId",
          "level",
          "markers"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    },
    "rubrics": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "criteria": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "title": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200,
                  "pattern": "\\S"
                },
                "levels": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "id": {
                        "type": "string",
                        "pattern": "^[A-Za-z0-9_-]{1,40}$"
                      },
                      "label": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 200,
                        "pattern": "\\S"
                      },
                      "points": {
                        "type": "number",
                        "minimum": 0,
                        "maximum": 1000
                      },
                      "description": {
                        "type": "string",
                        "maxLength": 1000
                      }
                    },
                    "required": [
                      "id",
                      "label",
                      "points"
                    ],
                    "additionalProperties": false
                  },
                  "minItems": 2,
                  "maxItems": 10
                }
              },
              "required": [
                "id",
                "title",
                "levels"
              ],
              "additionalProperties": false
            },
            "minItems": 1,
            "maxItems": 30
          }
        },
        "required": [
          "itemId",
          "criteria"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    },
    "second": {
      "type": [
        "object",
        "null"
      ],
      "properties": {
        "percent": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "threshold": {
          "type": "number",
          "minimum": 0,
          "maximum": 100
        }
      },
      "required": [
        "percent",
        "threshold"
      ],
      "additionalProperties": false
    },
    "appealDays": {
      "type": "integer",
      "minimum": 1,
      "maximum": 60
    }
  },
  "required": [
    "tenantId",
    "examId",
    "markers"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "setup": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "blind": {
          "type": "boolean"
        },
        "allocation": {
          "enum": [
            "question",
            "paper"
          ]
        },
        "markers": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "rules": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "markers": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              }
            },
            "required": [
              "outcomeId",
              "level",
              "markers"
            ],
            "additionalProperties": false
          }
        },
        "rubrics": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "itemId": {
                "type": "string",
                "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
              },
              "criteria": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200,
                      "pattern": "\\S"
                    },
                    "levels": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "id": {
                            "type": "string",
                            "pattern": "^[A-Za-z0-9_-]{1,40}$"
                          },
                          "label": {
                            "type": "string",
                            "minLength": 1,
                            "maxLength": 200,
                            "pattern": "\\S"
                          },
                          "points": {
                            "type": "number",
                            "minimum": 0,
                            "maximum": 1000
                          },
                          "description": {
                            "type": "string",
                            "maxLength": 1000
                          }
                        },
                        "required": [
                          "id",
                          "label",
                          "points"
                        ],
                        "additionalProperties": false
                      },
                      "minItems": 2,
                      "maxItems": 10
                    }
                  },
                  "required": [
                    "id",
                    "title",
                    "levels"
                  ],
                  "additionalProperties": false
                },
                "minItems": 1,
                "maxItems": 30
              }
            },
            "required": [
              "itemId",
              "criteria"
            ],
            "additionalProperties": false
          }
        },
        "second": {
          "type": "object",
          "properties": {
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "threshold": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            }
          },
          "required": [
            "percent",
            "threshold"
          ],
          "additionalProperties": false
        },
        "appealDays": {
          "type": "integer",
          "minimum": 1
        },
        "status": {
          "enum": [
            "marking",
            "finalised",
            "released"
          ]
        },
        "revealed": {
          "type": "boolean"
        },
        "revealedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revealedEarly": {
          "type": "boolean"
        },
        "finalisedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "releasedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "category": {
          "type": "string"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "examId",
        "blind",
        "allocation",
        "status",
        "revealed",
        "revision"
      ],
      "additionalProperties": false
    },
    "scripts": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "setup",
    "scripts"
  ],
  "additionalProperties": false
}
```

Example (teacher): Blind, by question, a tenth marked twice

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","markers":["p_anna","p_nikos"],"allocation":"question","second":{"percent":10,"threshold":1}}
```

## `assess.auto_grade`

Mark by the key what needs no judgement: a choice item (right only with exactly its right options), a short answer that reads as one of its key’s answers (separated by |, case and spaces aside), and an item left unanswered (no points). Anything else waits for a marker. Not an AI: the key decides, and a person can mark it again with a reason. The exam’s staff, until the marks are finalised.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/auto-grade` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `AutoGradeProduced` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "marked": {
      "type": "integer",
      "minimum": 0
    },
    "left": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "marked",
    "left"
  ],
  "additionalProperties": false
}
```

Example (teacher): Mark the multiple choice

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.check_blueprint`

The grid view of an exam’s blueprint against the bank it draws on: for each cell the items needed, those available and their isomorph families, and how many short; `variants` (default: one per learner or seat) asks for enough families that variants differ. The exam’s staff. Every variant is drawn to one marks plan: each cell’s share of it (`points`: how many places take items of each points value) and the `total` every variant carries.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/check-blueprint` |
| MCP | `noema_assess_check_blueprint` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "variants": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "levels": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 80,
        "pattern": "^[A-Za-z0-9_.:-]+$"
      }
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string"
          },
          "text": {
            "type": "string"
          }
        },
        "required": [
          "id"
        ],
        "additionalProperties": false
      }
    },
    "cells": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "level": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "count": {
            "type": "integer"
          },
          "available": {
            "type": "integer",
            "minimum": 0
          },
          "families": {
            "type": "integer",
            "minimum": 0
          },
          "needed": {
            "type": "integer",
            "minimum": 0
          },
          "short": {
            "type": "integer",
            "minimum": 0
          },
          "unfilled": {
            "type": "integer",
            "minimum": 0,
            "description": "places no variant can fill: the families it could use are needed by other cells"
          },
          "points": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "points": {
                  "type": "number"
                },
                "count": {
                  "type": "integer",
                  "minimum": 1
                },
                "families": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "points",
                "count",
                "families"
              ],
              "additionalProperties": false
            },
            "description": "the cell’s share of the marks every variant carries: how many places take items of each points value"
          }
        },
        "required": [
          "outcomeId",
          "level",
          "count",
          "available",
          "families",
          "needed",
          "short",
          "unfilled",
          "points"
        ],
        "additionalProperties": false
      }
    },
    "complete": {
      "type": "boolean"
    },
    "distinct": {
      "type": "boolean"
    },
    "total": {
      "type": "number",
      "minimum": 0,
      "description": "the marks every variant carries (absent while the bank cannot fill the blueprint)"
    },
    "variants": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "examId",
    "levels",
    "outcomes",
    "cells",
    "complete",
    "distinct",
    "variants"
  ],
  "additionalProperties": false
}
```

Example (teacher): Is the bank big enough?

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.compare_variants`

Two variants side by side, cell by cell of the blueprint: the items each puts in a cell, their difficulties and points, and the difference of their mean difficulties against the tolerance. The exam’s staff only.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/compare-variants` |
| MCP | `noema_assess_compare_variants` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "a": {
      "type": "string",
      "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
    },
    "b": {
      "type": "string",
      "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "examId",
    "a",
    "b"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "a": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "generation": {
          "type": "integer",
          "minimum": 1
        },
        "items": {
          "type": "integer",
          "minimum": 0
        },
        "difficulty": {
          "type": "integer"
        },
        "points": {
          "type": "number"
        },
        "cellsMatch": {
          "type": "boolean"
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
        "id",
        "number",
        "generation",
        "items",
        "difficulty",
        "points",
        "cellsMatch"
      ],
      "additionalProperties": false
    },
    "b": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "generation": {
          "type": "integer",
          "minimum": 1
        },
        "items": {
          "type": "integer",
          "minimum": 0
        },
        "difficulty": {
          "type": "integer"
        },
        "points": {
          "type": "number"
        },
        "cellsMatch": {
          "type": "boolean"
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
        "id",
        "number",
        "generation",
        "items",
        "difficulty",
        "points",
        "cellsMatch"
      ],
      "additionalProperties": false
    },
    "cells": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "level": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "a": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "position": {
                  "type": "integer",
                  "minimum": 1
                },
                "itemId": {
                  "type": "string",
                  "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
                },
                "version": {
                  "type": "integer",
                  "minimum": 1
                },
                "outcomeId": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "level": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                },
                "difficulty": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 5
                },
                "points": {
                  "type": "number"
                },
                "family": {
                  "type": "string"
                },
                "stem": {
                  "type": "string"
                },
                "options": {
                  "type": "array",
                  "items": {
                    "type": "string"
                  }
                },
                "key": {
                  "type": "string"
                },
                "kind": {
                  "enum": [
                    "choice",
                    "short",
                    "open",
                    "task"
                  ]
                },
                "values": {
                  "type": "object",
                  "description": "a parametric item’s values: name → whole number"
                }
              },
              "required": [
                "position",
                "itemId",
                "version",
                "outcomeId",
                "level",
                "difficulty",
                "points"
              ],
              "additionalProperties": false
            }
          },
          "b": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "position": {
                  "type": "integer",
                  "minimum": 1
                },
                "itemId": {
                  "type": "string",
                  "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
                },
                "version": {
                  "type": "integer",
                  "minimum": 1
                },
                "outcomeId": {
                  "type": "string",
                  "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                },
                "level": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                },
                "difficulty": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 5
                },
                "points": {
                  "type": "number"
                },
                "family": {
                  "type": "string"
                },
                "stem": {
                  "type": "string"
                },
                "options": {
                  "type": "array",
                  "items": {
                    "type": "string"
                  }
                },
                "key": {
                  "type": "string"
                },
                "kind": {
                  "enum": [
                    "choice",
                    "short",
                    "open",
                    "task"
                  ]
                },
                "values": {
                  "type": "object",
                  "description": "a parametric item’s values: name → whole number"
                }
              },
              "required": [
                "position",
                "itemId",
                "version",
                "outcomeId",
                "level",
                "difficulty",
                "points"
              ],
              "additionalProperties": false
            }
          },
          "same": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "outcomeId",
          "level",
          "a",
          "b",
          "same"
        ],
        "additionalProperties": false
      }
    },
    "difference": {
      "type": "integer",
      "minimum": 0
    },
    "tolerance": {
      "type": "integer",
      "minimum": 0
    },
    "comparable": {
      "type": "boolean"
    }
  },
  "required": [
    "examId",
    "a",
    "b",
    "cells",
    "difference",
    "tolerance",
    "comparable"
  ],
  "additionalProperties": false
}
```

Example (teacher): Variant 1 against variant 2

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","a":"xv_abc123","b":"xv_abc124"}
```

## `assess.compute_item_analysis`

Analyse the items of a finalised exam: each item’s difficulty (p-value), discrimination (point-biserial with the rest of the paper; upper 27 % − lower 27 %), a choice item’s options (chosen overall, by the upper and lower groups), flags (too easy, too hard, negative or low discrimination, an option nobody chose) raised on the item’s version for the bank — never a change to the item — and the variants compared. Figures in thousandths; none for a group under 5. The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/compute-item-analysis` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ItemAnalysisComputed` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "examId"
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
      "type": "integer",
      "minimum": 1
    },
    "scripts": {
      "type": "integer",
      "minimum": 0
    },
    "suppressed": {
      "type": "boolean"
    },
    "flags": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "run",
    "scripts",
    "suppressed",
    "flags"
  ],
  "additionalProperties": false
}
```

Example (teacher): How did the items do?

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.configure_delivery`

How an exam is delivered: variants by selection from the bank or with parametric items’ own values, one per learner or per seat, the tolerance of their difficulties (hundredths of a step), shuffling of items and options, the tools allowed, and the short oral check that stands in for proctoring (its minutes, how many learners in a hundred, its rubric). Results are released only after a person approves them. The exam’s staff; a change drops the variants drawn so far (generate them again); refused once the exam has begun or when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/configure-delivery` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `DeliveryConfigured` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "delivery": {
      "type": "object",
      "properties": {
        "mode": {
          "enum": [
            "selection",
            "parametric"
          ]
        },
        "per": {
          "enum": [
            "learner",
            "seat"
          ]
        },
        "seats": {
          "type": "integer",
          "minimum": 1,
          "maximum": 500
        },
        "tolerance": {
          "type": "integer",
          "minimum": 0,
          "maximum": 400
        },
        "shuffleItems": {
          "type": "boolean"
        },
        "shuffleOptions": {
          "type": "boolean"
        },
        "tools": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "\\S"
          },
          "maxItems": 10
        },
        "oralCheck": {
          "type": "object",
          "properties": {
            "minutes": {
              "type": "integer",
              "minimum": 1,
              "maximum": 60
            },
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "criteria": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "id": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_-]{1,40}$"
                  },
                  "title": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200,
                    "pattern": "\\S"
                  },
                  "levels": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "id": {
                          "type": "string",
                          "pattern": "^[A-Za-z0-9_-]{1,40}$"
                        },
                        "label": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200,
                          "pattern": "\\S"
                        },
                        "points": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 1000
                        },
                        "description": {
                          "type": "string",
                          "maxLength": 1000
                        }
                      },
                      "required": [
                        "id",
                        "label",
                        "points"
                      ],
                      "additionalProperties": false
                    },
                    "minItems": 2,
                    "maxItems": 10
                  }
                },
                "required": [
                  "id",
                  "title",
                  "levels"
                ],
                "additionalProperties": false
              },
              "maxItems": 30
            }
          },
          "required": [
            "minutes",
            "percent"
          ],
          "additionalProperties": false
        },
        "releaseAfterApproval": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "examId",
    "revision",
    "delivery"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "delivery": {
      "type": "object",
      "properties": {
        "mode": {
          "enum": [
            "selection",
            "parametric"
          ]
        },
        "per": {
          "enum": [
            "learner",
            "seat"
          ]
        },
        "seats": {
          "type": "integer",
          "minimum": 1,
          "maximum": 500
        },
        "tolerance": {
          "type": "integer",
          "minimum": 0,
          "maximum": 400
        },
        "shuffleItems": {
          "type": "boolean"
        },
        "shuffleOptions": {
          "type": "boolean"
        },
        "tools": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "\\S"
          },
          "maxItems": 10
        },
        "oralCheck": {
          "type": "object",
          "properties": {
            "minutes": {
              "type": "integer",
              "minimum": 1,
              "maximum": 60
            },
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "criteria": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "id": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_-]{1,40}$"
                  },
                  "title": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200,
                    "pattern": "\\S"
                  },
                  "levels": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "id": {
                          "type": "string",
                          "pattern": "^[A-Za-z0-9_-]{1,40}$"
                        },
                        "label": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200,
                          "pattern": "\\S"
                        },
                        "points": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 1000
                        },
                        "description": {
                          "type": "string",
                          "maxLength": 1000
                        }
                      },
                      "required": [
                        "id",
                        "label",
                        "points"
                      ],
                      "additionalProperties": false
                    },
                    "minItems": 2,
                    "maxItems": 10
                  }
                },
                "required": [
                  "id",
                  "title",
                  "levels"
                ],
                "additionalProperties": false
              },
              "maxItems": 30
            }
          },
          "required": [
            "minutes",
            "percent"
          ],
          "additionalProperties": false
        },
        "releaseAfterApproval": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "examId",
    "delivery",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): One variant each, a five-minute oral check for a fifth of the class

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","revision":2,"delivery":{"mode":"parametric","per":"learner","tolerance":50,"oralCheck":{"minutes":5,"percent":20,"criteria":[{"id":"explains","title":"Explains their own answer","levels":[{"id":"no","label":"Not yet","points":0},{"id":"yes","label":"Yes","points":2}]}]}}}
```

## `assess.create`

Set an exam of a term of the school’s calendar: written, oral or practical, for a class (or every class below a unit), what it measures (reading, writing, calculation… — an accommodation that alters one of these waits for a person’s decision), its duration and, for an oral or practical exam, its rubric (criteria × levels). A teacher of the class, a role allowing learner.assess in the unit, or a manager. It is a draft until it is scheduled.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/create` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `AssessmentCreated` |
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
    "termId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "kind": {
      "enum": [
        "written",
        "oral",
        "practical"
      ]
    },
    "measures": {
      "type": "array",
      "items": {
        "enum": [
          "reading",
          "writing",
          "spelling",
          "calculation",
          "speaking",
          "listening",
          "speed"
        ]
      },
      "maxItems": 7
    },
    "minutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "rubric": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "label": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200,
                  "pattern": "\\S"
                },
                "points": {
                  "type": "number",
                  "minimum": 0,
                  "maximum": 1000
                },
                "description": {
                  "type": "string",
                  "maxLength": 1000
                }
              },
              "required": [
                "id",
                "label",
                "points"
              ],
              "additionalProperties": false
            },
            "minItems": 2,
            "maxItems": 10
          }
        },
        "required": [
          "id",
          "title",
          "levels"
        ],
        "additionalProperties": false
      },
      "maxItems": 30
    }
  },
  "required": [
    "tenantId",
    "termId",
    "title",
    "kind",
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
    "exam": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "title": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "written",
            "oral",
            "practical"
          ]
        },
        "measures": {
          "type": "array",
          "items": {
            "enum": [
              "reading",
              "writing",
              "spelling",
              "calculation",
              "speaking",
              "listening",
              "speed"
            ]
          }
        },
        "minutes": {
          "type": "integer",
          "minimum": 1
        },
        "day": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "starts": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "endsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "timeZone": {
          "type": "string"
        },
        "rooms": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "status": {
          "enum": [
            "draft",
            "scheduled",
            "cancelled"
          ]
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "termId",
        "title",
        "kind",
        "measures",
        "minutes",
        "rooms",
        "status",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "exam"
  ],
  "additionalProperties": false
}
```

Example (teacher): The maths test of the spring term

```json
{"tenantId":"tn_abc123","termId":"cp_spring27","classId":"cl_abc123","title":"Fractions test","kind":"written","measures":["calculation"],"minutes":45}
```

## `assess.decide_appeal`

Decide an appeal under review, with a reason: uphold (the item’s new mark, points or rubric levels; the old mark stays in its history, the result is worked out again and, once released, the gradebook entry is corrected) or reject. The reviewer, or a manager.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/decide-appeal` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `AppealResolved`, `GradeRecorded` |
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
    "appealId": {
      "type": "string",
      "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "decision": {
      "enum": [
        "uphold",
        "reject"
      ]
    },
    "points": {
      "type": "number",
      "minimum": 0,
      "maximum": 1000
    },
    "levels": {
      "type": "object",
      "description": "by rubric: criterion id → level id (each a key of the rubric)"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "appealId",
    "revision",
    "decision",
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
    "appeal": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
        },
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "position": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "reason": {
          "type": "string"
        },
        "filedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "filedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "status": {
          "enum": [
            "submitted",
            "under_review",
            "upheld",
            "rejected"
          ]
        },
        "reviewerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "sameMarker": {
          "type": "boolean"
        },
        "before": {
          "type": "number"
        },
        "after": {
          "type": "number"
        },
        "decision": {
          "type": "string"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "examId",
        "learnerId",
        "position",
        "reason",
        "filedAt",
        "status",
        "before",
        "revision"
      ],
      "additionalProperties": false
    },
    "result": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "examTitle": {
          "type": "string"
        },
        "code": {
          "type": "string",
          "pattern": "^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "status": {
          "enum": [
            "marking",
            "final",
            "released"
          ]
        },
        "total": {
          "type": "number"
        },
        "max": {
          "type": "number"
        },
        "comparable": {
          "type": "boolean"
        },
        "items": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "position": {
                "type": "integer",
                "minimum": 1,
                "maximum": 200
              },
              "itemId": {
                "type": "string",
                "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
              },
              "version": {
                "type": "integer"
              },
              "points": {
                "type": "number"
              },
              "max": {
                "type": "number"
              }
            },
            "required": [
              "position",
              "points",
              "max"
            ],
            "additionalProperties": false
          }
        },
        "released": {
          "type": "boolean"
        }
      },
      "required": [
        "examId",
        "status",
        "comparable",
        "released"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "appeal"
  ],
  "additionalProperties": false
}
```

Example (teacher): Upheld: full marks

```json
{"tenantId":"tn_abc123","appealId":"xa_abc123","revision":2,"decision":"uphold","points":2,"reason":"An equivalent fraction is right."}
```

## `assess.define_blueprint`

Define an exam’s blueprint: a grid of the tenant’s learning outcomes × levels of a taxonomy dimension (cognitive-process unless named), each cell with the number of items it needs. Every variant fills every cell. The exam’s staff; a change drops the variants drawn so far (generate them again); refused once the exam has begun or when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/define-blueprint` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `BlueprintDefined` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "blueprint": {
      "type": "object",
      "properties": {
        "dimension": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "^[A-Za-z0-9_.:-]+$"
        },
        "levels": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "minItems": 1,
          "maxItems": 20
        },
        "cells": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "count": {
                "type": "integer",
                "minimum": 1,
                "maximum": 50
              }
            },
            "required": [
              "outcomeId",
              "level",
              "count"
            ],
            "additionalProperties": false
          },
          "minItems": 1,
          "maxItems": 200
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "required": [
        "levels",
        "cells"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "examId",
    "revision",
    "blueprint"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "blueprint": {
      "type": "object",
      "properties": {
        "dimension": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "^[A-Za-z0-9_.:-]+$"
        },
        "levels": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "minItems": 1,
          "maxItems": 20
        },
        "cells": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "count": {
                "type": "integer",
                "minimum": 1,
                "maximum": 50
              }
            },
            "required": [
              "outcomeId",
              "level",
              "count"
            ],
            "additionalProperties": false
          },
          "minItems": 1,
          "maxItems": 200
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "required": [
        "levels",
        "cells"
      ],
      "additionalProperties": false
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "examId",
    "blueprint",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two items applying fractions, one explaining them

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","revision":1,"blueprint":{"levels":["understand","apply"],"cells":[{"outcomeId":"lo_frac0001","level":"apply","count":2},{"outcomeId":"lo_frac0001","level":"understand","count":1}]}}
```

## `assess.diagnose`

Work out each learner’s diagnosis from their final results, once the exam’s scores are final (refused before: rule not_final): per learning outcome the independent and the supported performance apart, its state, the misconceptions the distractors chosen point to and the next step; the rubric’s criteria at their top and low levels. Rules, not an AI model; it never changes a mark. A draft only the staff read until a person approves it; run again after a regrade, a changed diagnosis is a draft again. The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/diagnose` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ExamDiagnosed` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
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
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "round": {
      "type": "integer",
      "minimum": 1
    },
    "finalisedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "diagnosed": {
      "type": "integer",
      "minimum": 0
    },
    "unchanged": {
      "type": "integer",
      "minimum": 0
    },
    "withdrawn": {
      "type": "integer",
      "minimum": 0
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
          "status": {
            "enum": [
              "draft",
              "approved"
            ]
          }
        },
        "required": [
          "learnerId",
          "status"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "examId",
    "round",
    "finalisedAt",
    "diagnosed",
    "unchanged",
    "withdrawn",
    "learners"
  ],
  "additionalProperties": false
}
```

Example (teacher): Diagnose the whole class

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.file_appeal`

Ask for an item of a released result to be marked again, saying why, within the exam’s appeal window. The learner, or a guardian of a learner under the age of consent; one open appeal per item.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/file-appeal` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `AppealFiled` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "position": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "examId",
    "position",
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
    "appeal": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
        },
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "position": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "reason": {
          "type": "string"
        },
        "filedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "filedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "status": {
          "enum": [
            "submitted",
            "under_review",
            "upheld",
            "rejected"
          ]
        },
        "reviewerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "sameMarker": {
          "type": "boolean"
        },
        "before": {
          "type": "number"
        },
        "after": {
          "type": "number"
        },
        "decision": {
          "type": "string"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "examId",
        "learnerId",
        "position",
        "reason",
        "filedAt",
        "status",
        "before",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "appeal"
  ],
  "additionalProperties": false
}
```

Example (learner): My answer to 4 is the same fraction

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","position":4,"reason":"6/8 is 3/4 written another way."}
```

## `assess.finalise_marks`

Lock the marks: every response marked (none waiting for a second mark or in disagreement), each learner’s result worked out from the marks that stand, with the comparability flag of their sitting; an oral or practical exam’s results from its sheets. After this no mark changes except through an appeal. Nothing reaches a learner yet: a person releases the results. The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/finalise-marks` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ScoreFinalised` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "setup": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "blind": {
          "type": "boolean"
        },
        "allocation": {
          "enum": [
            "question",
            "paper"
          ]
        },
        "markers": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "rules": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "markers": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              }
            },
            "required": [
              "outcomeId",
              "level",
              "markers"
            ],
            "additionalProperties": false
          }
        },
        "rubrics": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "itemId": {
                "type": "string",
                "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
              },
              "criteria": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200,
                      "pattern": "\\S"
                    },
                    "levels": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "id": {
                            "type": "string",
                            "pattern": "^[A-Za-z0-9_-]{1,40}$"
                          },
                          "label": {
                            "type": "string",
                            "minLength": 1,
                            "maxLength": 200,
                            "pattern": "\\S"
                          },
                          "points": {
                            "type": "number",
                            "minimum": 0,
                            "maximum": 1000
                          },
                          "description": {
                            "type": "string",
                            "maxLength": 1000
                          }
                        },
                        "required": [
                          "id",
                          "label",
                          "points"
                        ],
                        "additionalProperties": false
                      },
                      "minItems": 2,
                      "maxItems": 10
                    }
                  },
                  "required": [
                    "id",
                    "title",
                    "levels"
                  ],
                  "additionalProperties": false
                },
                "minItems": 1,
                "maxItems": 30
              }
            },
            "required": [
              "itemId",
              "criteria"
            ],
            "additionalProperties": false
          }
        },
        "second": {
          "type": "object",
          "properties": {
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "threshold": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            }
          },
          "required": [
            "percent",
            "threshold"
          ],
          "additionalProperties": false
        },
        "appealDays": {
          "type": "integer",
          "minimum": 1
        },
        "status": {
          "enum": [
            "marking",
            "finalised",
            "released"
          ]
        },
        "revealed": {
          "type": "boolean"
        },
        "revealedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revealedEarly": {
          "type": "boolean"
        },
        "finalisedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "releasedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "category": {
          "type": "string"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "examId",
        "blind",
        "allocation",
        "status",
        "revealed",
        "revision"
      ],
      "additionalProperties": false
    },
    "scripts": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "setup",
    "scripts"
  ],
  "additionalProperties": false
}
```

Example (teacher): Lock the marks

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","revision":4}
```

## `assess.generate_variants`

Draw the exam’s variants from its blueprint and the bank: one per learner (or seat), each from the exam’s seed and the learner, so the same seed always gives the same variant; every variant fills every cell with items of different families, and the draw keeps each variant’s mean difficulty nearest the bank’s. Refused (not_comparable) when the variants would differ by more than the tolerance; bank_short names the cells the bank cannot fill. Each learner gets a sitting; the oral check’s learners are chosen by the seed. The exam’s staff; before the exam starts. Each draw is a matching of cells to families, so the variants are drawn whenever the bank can fill the blueprint; every variant also carries the same total points, or the generation is refused (points_unequal). Every variant is drawn to one marks plan (the check’s `points` per cell), so the totals are equal whenever the bank can fill the blueprint.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/generate-variants` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `VariantsGenerated` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "examId",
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
    "report": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "generation": {
          "type": "integer",
          "minimum": 0
        },
        "variants": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
              },
              "number": {
                "type": "integer",
                "minimum": 1
              },
              "generation": {
                "type": "integer",
                "minimum": 1
              },
              "items": {
                "type": "integer",
                "minimum": 0
              },
              "difficulty": {
                "type": "integer"
              },
              "points": {
                "type": "number"
              },
              "cellsMatch": {
                "type": "boolean"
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
              "id",
              "number",
              "generation",
              "items",
              "difficulty",
              "points",
              "cellsMatch"
            ],
            "additionalProperties": false
          }
        },
        "bankDifficulty": {
          "type": "integer"
        },
        "spread": {
          "type": "integer",
          "minimum": 0
        },
        "pointsSpread": {
          "type": "number",
          "minimum": 0,
          "description": "how far apart the variants’ total points are (0: all carry the same marks)"
        },
        "tolerance": {
          "type": "integer",
          "minimum": 0
        },
        "cellsMatch": {
          "type": "boolean"
        },
        "comparable": {
          "type": "boolean"
        },
        "distinct": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "examId",
        "generation",
        "variants",
        "spread",
        "pointsSpread",
        "tolerance",
        "cellsMatch",
        "comparable",
        "distinct"
      ],
      "additionalProperties": false
    },
    "sittings": {
      "type": "integer",
      "minimum": 0
    },
    "oralChecks": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "report",
    "sittings",
    "oralChecks"
  ],
  "additionalProperties": false
}
```

Example (teacher): A variant for each learner

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","revision":3}
```

## `assess.get`

An exam: its header (every member of the tenant reads when and where); for its staff also its blueprint, delivery, rubric, the variants’ comparability and each learner’s sitting (variant, minutes, room, whether accommodated and comparable). A learner gets their own sitting.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get` |
| MCP | `noema_assess_get` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "exam": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "title": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "written",
            "oral",
            "practical"
          ]
        },
        "measures": {
          "type": "array",
          "items": {
            "enum": [
              "reading",
              "writing",
              "spelling",
              "calculation",
              "speaking",
              "listening",
              "speed"
            ]
          }
        },
        "minutes": {
          "type": "integer",
          "minimum": 1
        },
        "day": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "starts": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "endsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "timeZone": {
          "type": "string"
        },
        "rooms": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "status": {
          "enum": [
            "draft",
            "scheduled",
            "cancelled"
          ]
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "termId",
        "title",
        "kind",
        "measures",
        "minutes",
        "rooms",
        "status",
        "revision"
      ],
      "additionalProperties": false
    },
    "staff": {
      "type": "boolean"
    },
    "blueprint": {
      "type": "object",
      "properties": {
        "dimension": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": "^[A-Za-z0-9_.:-]+$"
        },
        "levels": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "minItems": 1,
          "maxItems": 20
        },
        "cells": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "count": {
                "type": "integer",
                "minimum": 1,
                "maximum": 50
              }
            },
            "required": [
              "outcomeId",
              "level",
              "count"
            ],
            "additionalProperties": false
          },
          "minItems": 1,
          "maxItems": 200
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "required": [
        "levels",
        "cells"
      ],
      "additionalProperties": false
    },
    "delivery": {
      "type": "object",
      "properties": {
        "mode": {
          "enum": [
            "selection",
            "parametric"
          ]
        },
        "per": {
          "enum": [
            "learner",
            "seat"
          ]
        },
        "seats": {
          "type": "integer",
          "minimum": 1,
          "maximum": 500
        },
        "tolerance": {
          "type": "integer",
          "minimum": 0,
          "maximum": 400
        },
        "shuffleItems": {
          "type": "boolean"
        },
        "shuffleOptions": {
          "type": "boolean"
        },
        "tools": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "\\S"
          },
          "maxItems": 10
        },
        "oralCheck": {
          "type": "object",
          "properties": {
            "minutes": {
              "type": "integer",
              "minimum": 1,
              "maximum": 60
            },
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "criteria": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "id": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_-]{1,40}$"
                  },
                  "title": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200,
                    "pattern": "\\S"
                  },
                  "levels": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "id": {
                          "type": "string",
                          "pattern": "^[A-Za-z0-9_-]{1,40}$"
                        },
                        "label": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200,
                          "pattern": "\\S"
                        },
                        "points": {
                          "type": "number",
                          "minimum": 0,
                          "maximum": 1000
                        },
                        "description": {
                          "type": "string",
                          "maxLength": 1000
                        }
                      },
                      "required": [
                        "id",
                        "label",
                        "points"
                      ],
                      "additionalProperties": false
                    },
                    "minItems": 2,
                    "maxItems": 10
                  }
                },
                "required": [
                  "id",
                  "title",
                  "levels"
                ],
                "additionalProperties": false
              },
              "maxItems": 30
            }
          },
          "required": [
            "minutes",
            "percent"
          ],
          "additionalProperties": false
        },
        "releaseAfterApproval": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "rubric": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "label": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200,
                  "pattern": "\\S"
                },
                "points": {
                  "type": "number",
                  "minimum": 0,
                  "maximum": 1000
                },
                "description": {
                  "type": "string",
                  "maxLength": 1000
                }
              },
              "required": [
                "id",
                "label",
                "points"
              ],
              "additionalProperties": false
            },
            "minItems": 2,
            "maxItems": 10
          }
        },
        "required": [
          "id",
          "title",
          "levels"
        ],
        "additionalProperties": false
      },
      "maxItems": 30
    },
    "planRevision": {
      "type": "integer",
      "minimum": 1
    },
    "generation": {
      "type": "integer",
      "minimum": 0
    },
    "sittings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "variantId": {
            "type": "string",
            "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
          },
          "variantNumber": {
            "type": "integer",
            "minimum": 1
          },
          "minutes": {
            "type": "integer",
            "minimum": 1
          },
          "roomId": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          },
          "accommodated": {
            "type": "boolean"
          },
          "comparable": {
            "type": "boolean"
          },
          "pending": {
            "type": "boolean"
          },
          "oralCheck": {
            "type": "boolean"
          },
          "status": {
            "enum": [
              "planned",
              "started",
              "done",
              "absent"
            ]
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "learnerId",
          "minutes",
          "accommodated",
          "comparable",
          "pending",
          "oralCheck",
          "status",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "exam",
    "staff",
    "sittings"
  ],
  "additionalProperties": false
}
```

Example (teacher): The fractions test

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.get_appeal_history`

An appeal and the history of its item’s marks: every mark given, in order, with its round (automatic, first, second, agreed, appeal), who gave it, its reason and which stands — none is ever overwritten. The exam’s staff and the reviewer; a learner and their guardians see the appeal with the mark before and after.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-appeal-history` |
| MCP | — |
| Scopes | `assess:read` |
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
    "appealId": {
      "type": "string",
      "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "appealId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "appeal": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
        },
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "position": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "reason": {
          "type": "string"
        },
        "filedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "filedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "status": {
          "enum": [
            "submitted",
            "under_review",
            "upheld",
            "rejected"
          ]
        },
        "reviewerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "sameMarker": {
          "type": "boolean"
        },
        "before": {
          "type": "number"
        },
        "after": {
          "type": "number"
        },
        "decision": {
          "type": "string"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "examId",
        "learnerId",
        "position",
        "reason",
        "filedAt",
        "status",
        "before",
        "revision"
      ],
      "additionalProperties": false
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "round": {
            "enum": [
              "auto",
              "first",
              "second",
              "moderation",
              "appeal"
            ]
          },
          "points": {
            "type": "number"
          },
          "levels": {
            "type": "object",
            "description": "by rubric: criterion id → level id (each a key of the rubric)"
          },
          "note": {
            "type": "string"
          },
          "reason": {
            "type": "string"
          },
          "replaces": {
            "type": "string"
          },
          "current": {
            "type": "boolean"
          },
          "markedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "markedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "round",
          "points",
          "current",
          "markedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "appeal",
    "marks"
  ],
  "additionalProperties": false
}
```

Example (teacher): What happened to item 4

```json
{"tenantId":"tn_abc123","appealId":"xa_abc123"}
```

## `assess.get_calendar`

The exams of a calendar view: day by day (up to 400 days) in the tenant’s zone, each with its start, end, rooms and kind; the caller’s own (the classes they learn or teach in) by default, or a class’s, a unit’s (and below), a room’s.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-calendar` |
| MCP | `noema_assess_get_calendar` |
| Scopes | `assess:read` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "roomId": {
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
    "days": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "exams": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
                },
                "tenantId": {
                  "type": "string",
                  "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
                },
                "termId": {
                  "type": "string",
                  "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
                },
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "unitId": {
                  "type": "string",
                  "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string"
                },
                "kind": {
                  "enum": [
                    "written",
                    "oral",
                    "practical"
                  ]
                },
                "measures": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "reading",
                      "writing",
                      "spelling",
                      "calculation",
                      "speaking",
                      "listening",
                      "speed"
                    ]
                  }
                },
                "minutes": {
                  "type": "integer",
                  "minimum": 1
                },
                "day": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                },
                "starts": {
                  "type": "string",
                  "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
                },
                "startsAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "endsAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "timeZone": {
                  "type": "string"
                },
                "rooms": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
                  }
                },
                "status": {
                  "enum": [
                    "draft",
                    "scheduled",
                    "cancelled"
                  ]
                },
                "revision": {
                  "type": "integer",
                  "minimum": 1
                }
              },
              "required": [
                "id",
                "tenantId",
                "termId",
                "title",
                "kind",
                "measures",
                "minutes",
                "rooms",
                "status",
                "revision"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "day",
          "exams"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "timeZone",
    "from",
    "to",
    "days"
  ],
  "additionalProperties": false
}
```

Example (learner): My exams this term

```json
{"tenantId":"tn_abc123","from":"2027-01-11","to":"2027-06-15"}
```

## `assess.get_diagnosis`

The diagnosis after the score is final. view learner (A): one learner’s report in two columns, strengths and next steps, independent and supported performance apart; view class (B): each outcome’s states and misconceptions across the class and each learner’s states; view outcome (C): one outcome across the class with who needs which next step. The staff get suggestions of next work (items mapped to the outcome, lesson plans of the library) and drafts; a learner and their guardians read only their own approved report (view learner), and the learner’s own read carries the events their learning log takes.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-diagnosis` |
| MCP | `noema_assess_get_diagnosis` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "view": {
      "enum": [
        "learner",
        "class",
        "outcome"
      ]
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "outcomeId": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "examId"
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
        "learner",
        "class",
        "outcome"
      ]
    },
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "round": {
      "type": "integer",
      "minimum": 1
    },
    "finalisedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "report": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "status": {
          "enum": [
            "draft",
            "approved"
          ]
        },
        "round": {
          "type": "integer",
          "minimum": 1
        },
        "finalisedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "comparable": {
          "type": "boolean"
        },
        "strengths": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcome": {
                "type": "object",
                "properties": {
                  "outcomeId": {
                    "type": "string",
                    "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                  },
                  "state": {
                    "enum": [
                      "mastered",
                      "developing",
                      "not_yet",
                      "no_evidence"
                    ]
                  },
                  "independent": {
                    "type": "object",
                    "properties": {
                      "points": {
                        "type": "number",
                        "minimum": 0
                      },
                      "max": {
                        "type": "number",
                        "minimum": 0
                      },
                      "pieces": {
                        "type": "integer",
                        "minimum": 0
                      }
                    },
                    "required": [
                      "points",
                      "max",
                      "pieces"
                    ],
                    "additionalProperties": false
                  },
                  "supported": {
                    "type": "object",
                    "properties": {
                      "points": {
                        "type": "number",
                        "minimum": 0
                      },
                      "max": {
                        "type": "number",
                        "minimum": 0
                      },
                      "pieces": {
                        "type": "integer",
                        "minimum": 0
                      }
                    },
                    "required": [
                      "points",
                      "max",
                      "pieces"
                    ],
                    "additionalProperties": false
                  },
                  "misconceptions": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "misconception": {
                          "type": "string",
                          "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
                        },
                        "subtype": {
                          "type": "string",
                          "pattern": "^[a-z][a-z0-9_]{0,63}$"
                        },
                        "support": {
                          "enum": [
                            "weak",
                            "moderate",
                            "strong"
                          ]
                        },
                        "families": {
                          "type": "integer",
                          "minimum": 1
                        },
                        "positions": {
                          "type": "array",
                          "items": {
                            "type": "integer",
                            "minimum": 1
                          }
                        }
                      },
                      "required": [
                        "misconception",
                        "support",
                        "families"
                      ],
                      "additionalProperties": false
                    }
                  },
                  "nextStep": {
                    "enum": [
                      "replace_misconception",
                      "teach_again",
                      "practise",
                      "check_again"
                    ]
                  }
                },
                "required": [
                  "outcomeId",
                  "state",
                  "misconceptions"
                ],
                "additionalProperties": false
              },
              "criterion": {
                "type": "object",
                "properties": {
                  "criterion": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_-]{1,40}$"
                  },
                  "title": {
                    "type": "string"
                  },
                  "level": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_-]{1,40}$"
                  },
                  "levelLabel": {
                    "type": "string"
                  },
                  "points": {
                    "type": "number"
                  },
                  "maxPoints": {
                    "type": "number"
                  },
                  "outcomes": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                    }
                  },
                  "supported": {
                    "type": "boolean"
                  },
                  "strength": {
                    "type": "boolean"
                  },
                  "nextStep": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "criterion"
                ],
                "additionalProperties": false
              }
            },
            "additionalProperties": false
          }
        },
        "nextSteps": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcome": {
                "type": "object",
                "properties": {
                  "outcomeId": {
                    "type": "string",
                    "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                  },
                  "state": {
                    "enum": [
                      "mastered",
                      "developing",
                      "not_yet",
                      "no_evidence"
                    ]
                  },
                  "independent": {
                    "type": "object",
                    "properties": {
                      "points": {
                        "type": "number",
                        "minimum": 0
                      },
                      "max": {
                        "type": "number",
                        "minimum": 0
                      },
                      "pieces": {
                        "type": "integer",
                        "minimum": 0
                      }
                    },
                    "required": [
                      "points",
                      "max",
                      "pieces"
                    ],
                    "additionalProperties": false
                  },
                  "supported": {
                    "type": "object",
                    "properties": {
                      "points": {
                        "type": "number",
                        "minimum": 0
                      },
                      "max": {
                        "type": "number",
                        "minimum": 0
                      },
                      "pieces": {
                        "type": "integer",
                        "minimum": 0
                      }
                    },
                    "required": [
                      "points",
                      "max",
                      "pieces"
                    ],
                    "additionalProperties": false
                  },
                  "misconceptions": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "properties": {
                        "misconception": {
                          "type": "string",
                          "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
                        },
                        "subtype": {
                          "type": "string",
                          "pattern": "^[a-z][a-z0-9_]{0,63}$"
                        },
                        "support": {
                          "enum": [
                            "weak",
                            "moderate",
                            "strong"
                          ]
                        },
                        "families": {
                          "type": "integer",
                          "minimum": 1
                        },
                        "positions": {
                          "type": "array",
                          "items": {
                            "type": "integer",
                            "minimum": 1
                          }
                        }
                      },
                      "required": [
                        "misconception",
                        "support",
                        "families"
                      ],
                      "additionalProperties": false
                    }
                  },
                  "nextStep": {
                    "enum": [
                      "replace_misconception",
                      "teach_again",
                      "practise",
                      "check_again"
                    ]
                  }
                },
                "required": [
                  "outcomeId",
                  "state",
                  "misconceptions"
                ],
                "additionalProperties": false
              },
              "criterion": {
                "type": "object",
                "properties": {
                  "criterion": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_-]{1,40}$"
                  },
                  "title": {
                    "type": "string"
                  },
                  "level": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9_-]{1,40}$"
                  },
                  "levelLabel": {
                    "type": "string"
                  },
                  "points": {
                    "type": "number"
                  },
                  "maxPoints": {
                    "type": "number"
                  },
                  "outcomes": {
                    "type": "array",
                    "items": {
                      "type": "string",
                      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
                    }
                  },
                  "supported": {
                    "type": "boolean"
                  },
                  "strength": {
                    "type": "boolean"
                  },
                  "nextStep": {
                    "type": "boolean"
                  }
                },
                "required": [
                  "criterion"
                ],
                "additionalProperties": false
              }
            },
            "additionalProperties": false
          }
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "state": {
                "enum": [
                  "mastered",
                  "developing",
                  "not_yet",
                  "no_evidence"
                ]
              },
              "independent": {
                "type": "object",
                "properties": {
                  "points": {
                    "type": "number",
                    "minimum": 0
                  },
                  "max": {
                    "type": "number",
                    "minimum": 0
                  },
                  "pieces": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "points",
                  "max",
                  "pieces"
                ],
                "additionalProperties": false
              },
              "supported": {
                "type": "object",
                "properties": {
                  "points": {
                    "type": "number",
                    "minimum": 0
                  },
                  "max": {
                    "type": "number",
                    "minimum": 0
                  },
                  "pieces": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "points",
                  "max",
                  "pieces"
                ],
                "additionalProperties": false
              },
              "misconceptions": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "misconception": {
                      "type": "string",
                      "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
                    },
                    "subtype": {
                      "type": "string",
                      "pattern": "^[a-z][a-z0-9_]{0,63}$"
                    },
                    "support": {
                      "enum": [
                        "weak",
                        "moderate",
                        "strong"
                      ]
                    },
                    "families": {
                      "type": "integer",
                      "minimum": 1
                    },
                    "positions": {
                      "type": "array",
                      "items": {
                        "type": "integer",
                        "minimum": 1
                      }
                    }
                  },
                  "required": [
                    "misconception",
                    "support",
                    "families"
                  ],
                  "additionalProperties": false
                }
              },
              "nextStep": {
                "enum": [
                  "replace_misconception",
                  "teach_again",
                  "practise",
                  "check_again"
                ]
              }
            },
            "required": [
              "outcomeId",
              "state",
              "misconceptions"
            ],
            "additionalProperties": false
          }
        },
        "note": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "approvedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "computedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "stale": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "examId",
        "learnerId",
        "status",
        "round",
        "finalisedAt",
        "comparable",
        "strengths",
        "nextSteps",
        "outcomes",
        "revision"
      ],
      "additionalProperties": false
    },
    "outcome": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
        },
        "code": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "subject": {
          "type": "string"
        }
      },
      "required": [
        "id",
        "text"
      ],
      "additionalProperties": false
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string"
          },
          "text": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "text"
        ],
        "additionalProperties": false
      }
    },
    "summary": {
      "type": "object",
      "properties": {
        "outcomeId": {
          "type": "string",
          "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
        },
        "states": {
          "type": "object",
          "properties": {
            "mastered": {
              "type": "integer",
              "minimum": 0
            },
            "developing": {
              "type": "integer",
              "minimum": 0
            },
            "not_yet": {
              "type": "integer",
              "minimum": 0
            },
            "no_evidence": {
              "type": "integer",
              "minimum": 0
            }
          },
          "additionalProperties": false
        },
        "nextSteps": {
          "type": "object",
          "properties": {
            "replace_misconception": {
              "type": "integer",
              "minimum": 0
            },
            "teach_again": {
              "type": "integer",
              "minimum": 0
            },
            "practise": {
              "type": "integer",
              "minimum": 0
            },
            "check_again": {
              "type": "integer",
              "minimum": 0
            }
          },
          "additionalProperties": false
        },
        "misconceptions": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "misconception": {
                "type": "string",
                "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
              },
              "learners": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              },
              "supported": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              }
            },
            "required": [
              "misconception",
              "learners",
              "supported"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "outcomeId",
        "states",
        "nextSteps",
        "misconceptions"
      ],
      "additionalProperties": false
    },
    "summaries": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "states": {
            "type": "object",
            "properties": {
              "mastered": {
                "type": "integer",
                "minimum": 0
              },
              "developing": {
                "type": "integer",
                "minimum": 0
              },
              "not_yet": {
                "type": "integer",
                "minimum": 0
              },
              "no_evidence": {
                "type": "integer",
                "minimum": 0
              }
            },
            "additionalProperties": false
          },
          "nextSteps": {
            "type": "object",
            "properties": {
              "replace_misconception": {
                "type": "integer",
                "minimum": 0
              },
              "teach_again": {
                "type": "integer",
                "minimum": 0
              },
              "practise": {
                "type": "integer",
                "minimum": 0
              },
              "check_again": {
                "type": "integer",
                "minimum": 0
              }
            },
            "additionalProperties": false
          },
          "misconceptions": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "misconception": {
                  "type": "string",
                  "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
                },
                "learners": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "supported": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                }
              },
              "required": [
                "misconception",
                "learners",
                "supported"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "outcomeId",
          "states",
          "nextSteps",
          "misconceptions"
        ],
        "additionalProperties": false
      }
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "a learner’s row: their states per outcome (class), or the outcome’s diagnosis (outcome)"
      }
    },
    "suggestions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "practice_item",
              "library_plan"
            ]
          },
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "subject": {
            "type": "string"
          },
          "item": {
            "type": "string"
          },
          "libraryItemId": {
            "type": "string",
            "pattern": "^li_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string"
          }
        },
        "required": [
          "kind",
          "outcomeId"
        ],
        "additionalProperties": false
      }
    },
    "logEvents": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "enum": [
              "tutor.exercise_graded"
            ]
          },
          "id": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          },
          "item": {
            "type": "string"
          },
          "hlc": {
            "type": "string"
          },
          "data": {
            "type": "object",
            "properties": {
              "ok": {
                "type": "boolean"
              },
              "score": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              }
            },
            "required": [
              "ok",
              "score"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "type",
          "id",
          "subject",
          "item",
          "hlc",
          "data"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "view"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class at a glance

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","view":"class"}
```

Example (learner): My report

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.get_effective_accommodations`

The accommodations in effect, per exam (examId: every learner’s sitting) or per learner (learnerId: each of their exams of a span): the minutes, the room, each accommodation with what it changes of what is measured and its decision, and whether the result is comparable. The exam’s staff who may read accommodations; a learner and their guardians their own.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-effective-accommodations` |
| MCP | — |
| Scopes | `assess:read` |
| Emits | — |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "view": {
      "enum": [
        "exam",
        "learner"
      ]
    },
    "sittings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "examId": {
            "type": "string",
            "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
          },
          "examTitle": {
            "type": "string"
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "minutes": {
            "type": "integer",
            "minimum": 1
          },
          "roomId": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          },
          "accommodated": {
            "type": "boolean"
          },
          "comparable": {
            "type": "boolean"
          },
          "pending": {
            "type": "boolean"
          },
          "accommodations": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "accommodationId": {
                  "type": "string",
                  "pattern": "^ac_[A-Za-z0-9_-]{6,64}$"
                },
                "kind": {
                  "enum": [
                    "extra_time",
                    "larger_text",
                    "reader",
                    "scribe",
                    "separate_room",
                    "rest_breaks",
                    "assistive_technology",
                    "alternative_format",
                    "other"
                  ]
                },
                "extraTimePercent": {
                  "type": "integer"
                },
                "textScalePercent": {
                  "type": "integer"
                },
                "breakMinutesPerHour": {
                  "type": "integer"
                },
                "constructs": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "reading",
                      "writing",
                      "spelling",
                      "calculation",
                      "speaking",
                      "listening",
                      "speed"
                    ]
                  }
                },
                "changesWhatIsMeasured": {
                  "type": "boolean"
                },
                "decision": {
                  "enum": [
                    "applied",
                    "pending",
                    "declined"
                  ]
                },
                "decidedBy": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "decidedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "accommodationId",
                "kind",
                "constructs",
                "changesWhatIsMeasured",
                "decision"
              ],
              "additionalProperties": false
            }
          },
          "recorded": {
            "type": "boolean"
          }
        },
        "required": [
          "examId",
          "learnerId",
          "minutes",
          "accommodated",
          "comparable",
          "pending",
          "accommodations"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "view",
    "sittings"
  ],
  "additionalProperties": false
}
```

Example (teacher): Who has what in Thursday’s test

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

Example (teacher): Maria’s exams this term

```json
{"tenantId":"tn_abc123","learnerId":"p_maria","from":"2027-01-11","to":"2027-06-15"}
```

## `assess.get_item_analysis`

The latest item analysis: table (every item with its figures and flags; flagged only, sorted by position on the blueprint, p or discrimination), item (one item with its options) or variants (each variant’s mean against its drawn difficulty). Each flag with what a person made of it. The exam’s staff.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-item-analysis` |
| MCP | `noema_assess_get_item_analysis` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "view": {
      "enum": [
        "table",
        "item",
        "variants"
      ]
    },
    "itemId": {
      "type": "string",
      "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
    },
    "flagged": {
      "type": "boolean"
    },
    "sort": {
      "enum": [
        "blueprint",
        "p",
        "discrimination"
      ]
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "run": {
      "type": "integer",
      "minimum": 1
    },
    "computedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "scripts": {
      "type": "integer",
      "minimum": 0
    },
    "suppressed": {
      "type": "boolean"
    },
    "minGroup": {
      "type": "integer"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "kind": {
            "enum": [
              "choice",
              "short",
              "open",
              "task"
            ]
          },
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "level": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "difficulty": {
            "type": "integer",
            "minimum": 1,
            "maximum": 5
          },
          "n": {
            "type": "integer",
            "minimum": 0
          },
          "suppressed": {
            "type": "boolean"
          },
          "p": {
            "type": "integer"
          },
          "pointBiserial": {
            "type": "integer"
          },
          "upperLower": {
            "type": "integer"
          },
          "options": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "option": {
                  "type": "integer",
                  "minimum": 0
                },
                "key": {
                  "type": "boolean"
                },
                "chosen": {
                  "type": "integer"
                },
                "upper": {
                  "type": "integer"
                },
                "lower": {
                  "type": "integer"
                }
              },
              "required": [
                "option",
                "key",
                "chosen",
                "upper",
                "lower"
              ],
              "additionalProperties": false
            }
          },
          "flags": {
            "type": "array",
            "items": {
              "enum": [
                "too_easy",
                "too_hard",
                "negative_discrimination",
                "low_discrimination",
                "distractor_unused"
              ]
            }
          },
          "review": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "flag": {
                  "enum": [
                    "too_easy",
                    "too_hard",
                    "negative_discrimination",
                    "low_discrimination",
                    "distractor_unused"
                  ]
                },
                "status": {
                  "enum": [
                    "open",
                    "accepted",
                    "dismissed",
                    "cleared"
                  ]
                }
              },
              "required": [
                "flag",
                "status"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "itemId",
          "version",
          "kind",
          "n",
          "suppressed",
          "flags"
        ],
        "additionalProperties": false
      }
    },
    "variants": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "variantId": {
            "type": "string"
          },
          "number": {
            "type": "integer",
            "minimum": 1
          },
          "n": {
            "type": "integer",
            "minimum": 0
          },
          "suppressed": {
            "type": "boolean"
          },
          "mean": {
            "type": "integer"
          },
          "difficulty": {
            "type": "integer"
          }
        },
        "required": [
          "variantId",
          "number",
          "n",
          "suppressed",
          "difficulty"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "examId",
    "run",
    "scripts",
    "suppressed",
    "minGroup"
  ],
  "additionalProperties": false
}
```

Example (teacher): The flagged items

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","flagged":true,"sort":"discrimination"}
```

Example (teacher): One item’s options

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","view":"item","itemId":"xi_abc123"}
```

## `assess.get_marking_queue`

The marking queue, by question or by paper: questions (each item of the exam with how many of its responses are unmarked, waiting for a second mark, in disagreement, marked, and how many are the caller’s), question (one item’s responses to mark one after another: the stem with the learner’s values, the options in their order, the key or marking guide, the rubric, the answer, its state and the caller’s own mark — never another marker’s while a second mark is due), papers (each script by its code) and paper (one script’s responses). Blind: codes only, until the identities are revealed (then the exam’s staff see the learners). state and mine narrow it. A marker sees what is given to them; the exam’s staff everything.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-marking-queue` |
| MCP | — |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "view": {
      "enum": [
        "questions",
        "question",
        "papers",
        "paper"
      ]
    },
    "itemId": {
      "type": "string",
      "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$"
    },
    "state": {
      "enum": [
        "unmarked",
        "awaiting_second",
        "disagreement",
        "marked"
      ]
    },
    "mine": {
      "type": "boolean"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    }
  },
  "required": [
    "tenantId",
    "examId",
    "view"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "setup": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "blind": {
          "type": "boolean"
        },
        "allocation": {
          "enum": [
            "question",
            "paper"
          ]
        },
        "markers": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "rules": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "markers": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              }
            },
            "required": [
              "outcomeId",
              "level",
              "markers"
            ],
            "additionalProperties": false
          }
        },
        "rubrics": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "itemId": {
                "type": "string",
                "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
              },
              "criteria": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200,
                      "pattern": "\\S"
                    },
                    "levels": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "id": {
                            "type": "string",
                            "pattern": "^[A-Za-z0-9_-]{1,40}$"
                          },
                          "label": {
                            "type": "string",
                            "minLength": 1,
                            "maxLength": 200,
                            "pattern": "\\S"
                          },
                          "points": {
                            "type": "number",
                            "minimum": 0,
                            "maximum": 1000
                          },
                          "description": {
                            "type": "string",
                            "maxLength": 1000
                          }
                        },
                        "required": [
                          "id",
                          "label",
                          "points"
                        ],
                        "additionalProperties": false
                      },
                      "minItems": 2,
                      "maxItems": 10
                    }
                  },
                  "required": [
                    "id",
                    "title",
                    "levels"
                  ],
                  "additionalProperties": false
                },
                "minItems": 1,
                "maxItems": 30
              }
            },
            "required": [
              "itemId",
              "criteria"
            ],
            "additionalProperties": false
          }
        },
        "second": {
          "type": "object",
          "properties": {
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "threshold": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            }
          },
          "required": [
            "percent",
            "threshold"
          ],
          "additionalProperties": false
        },
        "appealDays": {
          "type": "integer",
          "minimum": 1
        },
        "status": {
          "enum": [
            "marking",
            "finalised",
            "released"
          ]
        },
        "revealed": {
          "type": "boolean"
        },
        "revealedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revealedEarly": {
          "type": "boolean"
        },
        "finalisedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "releasedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "category": {
          "type": "string"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "examId",
        "blind",
        "allocation",
        "status",
        "revealed",
        "revision"
      ],
      "additionalProperties": false
    },
    "staff": {
      "type": "boolean"
    },
    "progress": {
      "type": "object",
      "properties": {
        "responses": {
          "type": "integer",
          "minimum": 0
        },
        "unmarked": {
          "type": "integer",
          "minimum": 0
        },
        "awaitingSecond": {
          "type": "integer",
          "minimum": 0
        },
        "disagreements": {
          "type": "integer",
          "minimum": 0
        },
        "marked": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "responses",
        "unmarked",
        "awaitingSecond",
        "disagreements",
        "marked"
      ],
      "additionalProperties": false
    },
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "an item: itemId, outcomeId, level, kind, max, and its progress (responses, unmarked, awaitingSecond, disagreements, marked, mine)"
      }
    },
    "papers": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "a script: code (learnerId once revealed, to the staff), and its progress"
      }
    },
    "responses": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "a response: code, position, itemId, version, kind, max, stem, options, key, rubric, answer, state, points (the staff), mine (the caller’s own score), scores (the staff)"
      }
    }
  },
  "required": [
    "setup",
    "staff",
    "progress"
  ],
  "additionalProperties": false
}
```

Example (teacher): What is left to mark, by question

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","view":"questions"}
```

Example (teacher): My next answers of question 3

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","view":"question","itemId":"xi_abc123","state":"unmarked","mine":true}
```

Example (teacher): The disagreements to moderate

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","view":"papers","state":"disagreement"}
```

## `assess.get_oral_sheet`

The rubric table of an oral or practical exam (or the oral check): criteria × levels, and for each learner (or one) the level and note given per criterion, their points and whether every criterion is marked. The exam’s staff; a learner and their guardians their own.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-oral-sheet` |
| MCP | `noema_assess_get_oral_sheet` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "sheet": {
      "enum": [
        "exam",
        "check"
      ]
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "sheet": {
      "enum": [
        "exam",
        "check"
      ]
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "label": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200,
                  "pattern": "\\S"
                },
                "points": {
                  "type": "number",
                  "minimum": 0,
                  "maximum": 1000
                },
                "description": {
                  "type": "string",
                  "maxLength": 1000
                }
              },
              "required": [
                "id",
                "label",
                "points"
              ],
              "additionalProperties": false
            },
            "minItems": 2,
            "maxItems": 10
          }
        },
        "required": [
          "id",
          "title",
          "levels"
        ],
        "additionalProperties": false
      },
      "maxItems": 30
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
          "started": {
            "type": "boolean"
          },
          "startedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "marks": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "criterion": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "level": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "points": {
                  "type": "number"
                },
                "note": {
                  "type": "string"
                },
                "markedBy": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "markedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "criterion",
                "level",
                "points",
                "note",
                "markedAt"
              ],
              "additionalProperties": false
            }
          },
          "points": {
            "type": "number"
          },
          "complete": {
            "type": "boolean"
          },
          "comparable": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "started",
          "marks",
          "points",
          "complete",
          "comparable"
        ],
        "additionalProperties": false
      }
    },
    "maxPoints": {
      "type": "number"
    }
  },
  "required": [
    "examId",
    "sheet",
    "criteria",
    "learners",
    "maxPoints"
  ],
  "additionalProperties": false
}
```

Example (teacher): The oral’s sheet

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.get_results`

Results: of an exam (examId: the exam’s staff see every script — by code until the identities are revealed, then by learner — with each item’s points; a learner or guardian only their own, once released), or of a learner (learnerId: their released results). Each with whether it is comparable (an accommodation changed what was measured: not). While a blind marking’s names are hidden, the staff’s results carry no codes and no learner’s results are given (blind_marking).

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-results` |
| MCP | — |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "view": {
      "enum": [
        "exam",
        "learner"
      ]
    },
    "results": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "examId": {
            "type": "string",
            "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
          },
          "examTitle": {
            "type": "string"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "status": {
            "enum": [
              "marking",
              "final",
              "released"
            ]
          },
          "total": {
            "type": "number"
          },
          "max": {
            "type": "number"
          },
          "comparable": {
            "type": "boolean"
          },
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "position": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 200
                },
                "itemId": {
                  "type": "string",
                  "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
                },
                "version": {
                  "type": "integer"
                },
                "points": {
                  "type": "number"
                },
                "max": {
                  "type": "number"
                }
              },
              "required": [
                "position",
                "points",
                "max"
              ],
              "additionalProperties": false
            }
          },
          "released": {
            "type": "boolean"
          }
        },
        "required": [
          "examId",
          "status",
          "comparable",
          "released"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "view",
    "results"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class’s results

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

Example (learner): My results

```json
{"tenantId":"tn_abc123","learnerId":"p_maria"}
```

## `assess.get_variant_report`

The comparability report of an exam’s variants: each variant’s items, mean difficulty and points and whether it fills every cell; how far apart they are (spread) against the tolerance, and how many differ. The exam’s staff only.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/get-variant-report` |
| MCP | `noema_assess_get_variant_report` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "generation": {
      "type": "integer",
      "minimum": 0
    },
    "variants": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
          },
          "number": {
            "type": "integer",
            "minimum": 1
          },
          "generation": {
            "type": "integer",
            "minimum": 1
          },
          "items": {
            "type": "integer",
            "minimum": 0
          },
          "difficulty": {
            "type": "integer"
          },
          "points": {
            "type": "number"
          },
          "cellsMatch": {
            "type": "boolean"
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
          "id",
          "number",
          "generation",
          "items",
          "difficulty",
          "points",
          "cellsMatch"
        ],
        "additionalProperties": false
      }
    },
    "bankDifficulty": {
      "type": "integer"
    },
    "spread": {
      "type": "integer",
      "minimum": 0
    },
    "pointsSpread": {
      "type": "number",
      "minimum": 0,
      "description": "how far apart the variants’ total points are (0: all carry the same marks)"
    },
    "tolerance": {
      "type": "integer",
      "minimum": 0
    },
    "cellsMatch": {
      "type": "boolean"
    },
    "comparable": {
      "type": "boolean"
    },
    "distinct": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "examId",
    "generation",
    "variants",
    "spread",
    "pointsSpread",
    "tolerance",
    "cellsMatch",
    "comparable",
    "distinct"
  ],
  "additionalProperties": false
}
```

Example (admin): Are the variants fair?

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

## `assess.list`

The exams of a list view: of a term, a class or a unit (and every unit below it), of a kind, scheduled in a span of days; by start, the unscheduled last. Every member reads the headers; a learner sees their classes’ exams.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/list` |
| MCP | `noema_assess_list` |
| Scopes | `assess:read` |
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
    "termId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "written",
        "oral",
        "practical"
      ]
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
    "timeZone": {
      "type": "string"
    },
    "exams": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "termId": {
            "type": "string",
            "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "written",
              "oral",
              "practical"
            ]
          },
          "measures": {
            "type": "array",
            "items": {
              "enum": [
                "reading",
                "writing",
                "spelling",
                "calculation",
                "speaking",
                "listening",
                "speed"
              ]
            }
          },
          "minutes": {
            "type": "integer",
            "minimum": 1
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "starts": {
            "type": "string",
            "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
          },
          "startsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "endsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "timeZone": {
            "type": "string"
          },
          "rooms": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "status": {
            "enum": [
              "draft",
              "scheduled",
              "cancelled"
            ]
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "termId",
          "title",
          "kind",
          "measures",
          "minutes",
          "rooms",
          "status",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "timeZone",
    "exams"
  ],
  "additionalProperties": false
}
```

Example (admin): The exams of the spring term

```json
{"tenantId":"tn_abc123","termId":"cp_spring27"}
```

## `assess.list_appeals`

The appeals as a status list — submitted, under review, upheld, rejected — of an exam or a learner, newest first, with the count in each status. The exam’s staff and the reviewers; a learner and their guardians their own.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/list-appeals` |
| MCP | — |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "status": {
      "enum": [
        "submitted",
        "under_review",
        "upheld",
        "rejected"
      ]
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
    "appeals": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
          },
          "examId": {
            "type": "string",
            "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "position": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "reason": {
            "type": "string"
          },
          "filedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "filedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "status": {
            "enum": [
              "submitted",
              "under_review",
              "upheld",
              "rejected"
            ]
          },
          "reviewerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "sameMarker": {
            "type": "boolean"
          },
          "before": {
            "type": "number"
          },
          "after": {
            "type": "number"
          },
          "decision": {
            "type": "string"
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
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "examId",
          "learnerId",
          "position",
          "reason",
          "filedAt",
          "status",
          "before",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "counts": {
      "type": "object",
      "properties": {
        "submitted": {
          "type": "integer",
          "minimum": 0
        },
        "under_review": {
          "type": "integer",
          "minimum": 0
        },
        "upheld": {
          "type": "integer",
          "minimum": 0
        },
        "rejected": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "submitted",
        "under_review",
        "upheld",
        "rejected"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "appeals",
    "counts"
  ],
  "additionalProperties": false
}
```

Example (teacher): Open appeals of the test

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","status":"submitted"}
```

Example (learner): My appeals

```json
{"tenantId":"tn_abc123","learnerId":"p_maria"}
```

## `assess.list_item_flags`

The flags item analyses raised on the bank’s items, by item and version: what the figure was, in which exam, and what a person made of it (open, accepted, dismissed; cleared when a later analysis no longer raises it). The tenant’s staff.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/list-item-flags` |
| MCP | — |
| Scopes | `assess:read` |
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
    "itemId": {
      "type": "string",
      "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
    },
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "open",
        "accepted",
        "dismissed",
        "cleared"
      ]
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
    "flags": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "examId": {
            "type": "string",
            "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
          },
          "flag": {
            "enum": [
              "too_easy",
              "too_hard",
              "negative_discrimination",
              "low_discrimination",
              "distractor_unused"
            ]
          },
          "value": {
            "type": "integer"
          },
          "status": {
            "enum": [
              "open",
              "accepted",
              "dismissed",
              "cleared"
            ]
          },
          "note": {
            "type": "string"
          },
          "raisedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "reviewedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "reviewedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "itemId",
          "version",
          "examId",
          "flag",
          "value",
          "status",
          "raisedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "flags"
  ],
  "additionalProperties": false
}
```

Example (teacher): What is still open

```json
{"tenantId":"tn_abc123","status":"open"}
```

## `assess.list_items`

The bank as seen from a class or a unit: the items its unit and every unit above it keep, and those shared with any of them, with their current version; filtered by outcome, level, family or tag. Staff only (learners never read an item).

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/list-items` |
| MCP | `noema_assess_list_items` |
| Scopes | `assess:read` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "outcomeId": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    },
    "level": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "^[A-Za-z0-9_.:-]+$"
    },
    "family": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,64}$"
    },
    "tag": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
    },
    "retired": {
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "sharedWith": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "family": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,64}$"
          },
          "status": {
            "enum": [
              "active",
              "retired"
            ]
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "kind": {
            "enum": [
              "choice",
              "short",
              "open",
              "task"
            ]
          },
          "stem": {
            "type": "string",
            "minLength": 1,
            "maxLength": 10000,
            "pattern": "\\S"
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 1000,
              "pattern": "\\S"
            },
            "maxItems": 10
          },
          "key": {
            "type": "string",
            "maxLength": 2000
          },
          "points": {
            "type": "number",
            "minimum": 0.5,
            "maximum": 100
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "minItems": 1,
            "maxItems": 10
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "dimension": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                },
                "value": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                }
              },
              "required": [
                "dimension",
                "value"
              ],
              "additionalProperties": false
            },
            "minItems": 1,
            "maxItems": 6
          },
          "difficulty": {
            "type": "integer",
            "minimum": 1,
            "maximum": 5
          },
          "params": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9_]{0,23}$"
                },
                "min": {
                  "type": "integer"
                },
                "max": {
                  "type": "integer"
                },
                "step": {
                  "type": "integer",
                  "minimum": 1
                }
              },
              "required": [
                "name",
                "min",
                "max"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
            },
            "maxItems": 20
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "sharedWith",
          "status",
          "version",
          "kind",
          "stem",
          "points",
          "outcomes",
          "levels",
          "difficulty"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): What we have on fractions

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","outcomeId":"lo_frac0001"}
```

## `assess.mark`

Mark responses: points (in halves, up to the item’s) or levels of the item’s rubric, with a note. The first mark, or the second of a script in the sample by another marker; marking again a response that has a mark replaces it with a reason, and the earlier mark stays in its history. A marker the response was given to, or the exam’s staff, until the marks are finalised.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/mark` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ResponseMarked` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string",
            "pattern": "^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$"
          },
          "position": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "points": {
            "type": "number",
            "minimum": 0,
            "maximum": 1000
          },
          "levels": {
            "type": "object",
            "description": "by rubric: criterion id → level id (each a key of the rubric)"
          },
          "note": {
            "type": "string",
            "maxLength": 2000
          },
          "reason": {
            "type": "string",
            "maxLength": 2000
          }
        },
        "required": [
          "code",
          "position"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "examId",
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
    "marked": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string",
            "pattern": "^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$"
          },
          "position": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "round": {
            "enum": [
              "auto",
              "first",
              "second",
              "moderation",
              "appeal"
            ]
          },
          "state": {
            "enum": [
              "unmarked",
              "awaiting_second",
              "disagreement",
              "marked"
            ]
          }
        },
        "required": [
          "code",
          "position",
          "round",
          "state"
        ],
        "additionalProperties": false
      }
    },
    "progress": {
      "type": "object",
      "properties": {
        "responses": {
          "type": "integer",
          "minimum": 0
        },
        "unmarked": {
          "type": "integer",
          "minimum": 0
        },
        "awaitingSecond": {
          "type": "integer",
          "minimum": 0
        },
        "disagreements": {
          "type": "integer",
          "minimum": 0
        },
        "marked": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "responses",
        "unmarked",
        "awaitingSecond",
        "disagreements",
        "marked"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "marked",
    "progress"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two of three, with a note

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","marks":[{"code":"K7QM-3F2A","position":4,"points":2,"note":"Method right, slip at the end"}]}
```

## `assess.mark_criterion`

Record levels of the rubric for a learner, criterion by criterion, with a note: each with the time it was given on the device (markedAt), so marks taken without a network are sent later and the latest of each criterion wins (an older one is reported as superseded). The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/mark-criterion` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `CriterionMarked` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "sheet": {
      "enum": [
        "exam",
        "check"
      ]
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "level": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "note": {
            "type": "string",
            "maxLength": 2000
          },
          "markedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "criterion",
          "level"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 60
    }
  },
  "required": [
    "tenantId",
    "examId",
    "learnerId",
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
    "sheet": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "sheet": {
          "enum": [
            "exam",
            "check"
          ]
        },
        "criteria": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_-]{1,40}$"
              },
              "title": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200,
                "pattern": "\\S"
              },
              "levels": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "label": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200,
                      "pattern": "\\S"
                    },
                    "points": {
                      "type": "number",
                      "minimum": 0,
                      "maximum": 1000
                    },
                    "description": {
                      "type": "string",
                      "maxLength": 1000
                    }
                  },
                  "required": [
                    "id",
                    "label",
                    "points"
                  ],
                  "additionalProperties": false
                },
                "minItems": 2,
                "maxItems": 10
              }
            },
            "required": [
              "id",
              "title",
              "levels"
            ],
            "additionalProperties": false
          },
          "maxItems": 30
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
              "started": {
                "type": "boolean"
              },
              "startedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "marks": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "criterion": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "level": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "points": {
                      "type": "number"
                    },
                    "note": {
                      "type": "string"
                    },
                    "markedBy": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "markedAt": {
                      "type": "string",
                      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                    }
                  },
                  "required": [
                    "criterion",
                    "level",
                    "points",
                    "note",
                    "markedAt"
                  ],
                  "additionalProperties": false
                }
              },
              "points": {
                "type": "number"
              },
              "complete": {
                "type": "boolean"
              },
              "comparable": {
                "type": "boolean"
              }
            },
            "required": [
              "learnerId",
              "started",
              "marks",
              "points",
              "complete",
              "comparable"
            ],
            "additionalProperties": false
          }
        },
        "maxPoints": {
          "type": "number"
        }
      },
      "required": [
        "examId",
        "sheet",
        "criteria",
        "learners",
        "maxPoints"
      ],
      "additionalProperties": false
    },
    "kept": {
      "type": "integer",
      "minimum": 0
    },
    "superseded": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_-]{1,40}$"
      }
    }
  },
  "required": [
    "sheet",
    "kept",
    "superseded"
  ],
  "additionalProperties": false
}
```

Example (teacher): Fluent, with a note

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","learnerId":"p_maria","marks":[{"criterion":"fluency","level":"good","note":"Hesitated on the past tense","markedAt":"2027-03-18T09:12:00Z"}]}
```

## `assess.preview_variant`

One variant as it is printed: its items in order with their stems (a parametric item’s values filled in), options in the variant’s order, the answer key, points, outcome, level and difficulty. The exam’s staff only. While a blind marking of the exam is open, its markers read no link between a learner and a variant: no paper by learner (blind_marking), no learners of a variant.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assess/preview-variant` |
| MCP | `noema_assess_preview_variant` |
| Scopes | `assess:read` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "variantId": {
      "type": "string",
      "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "variant": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xv_[A-Za-z0-9_-]{6,64}$"
        },
        "number": {
          "type": "integer",
          "minimum": 1
        },
        "generation": {
          "type": "integer",
          "minimum": 1
        },
        "items": {
          "type": "integer",
          "minimum": 0
        },
        "difficulty": {
          "type": "integer"
        },
        "points": {
          "type": "number"
        },
        "cellsMatch": {
          "type": "boolean"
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
        "id",
        "number",
        "generation",
        "items",
        "difficulty",
        "points",
        "cellsMatch"
      ],
      "additionalProperties": false
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "position": {
            "type": "integer",
            "minimum": 1
          },
          "itemId": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "level": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^[A-Za-z0-9_.:-]+$"
          },
          "difficulty": {
            "type": "integer",
            "minimum": 1,
            "maximum": 5
          },
          "points": {
            "type": "number"
          },
          "family": {
            "type": "string"
          },
          "stem": {
            "type": "string"
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "key": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "choice",
              "short",
              "open",
              "task"
            ]
          },
          "values": {
            "type": "object",
            "description": "a parametric item’s values: name → whole number"
          }
        },
        "required": [
          "position",
          "itemId",
          "version",
          "outcomeId",
          "level",
          "difficulty",
          "points"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "examId",
    "variant",
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): Maria’s paper

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","learnerId":"p_maria"}
```

## `assess.reconcile_marks`

Moderate: for a response whose two marks differ by more than the threshold, give the agreed mark (points or rubric levels) with a reason; both markers’ marks stay in its history. The exam’s staff, until the marks are finalised.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/reconcile-marks` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `MarksReconciled` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "marks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string",
            "pattern": "^[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4}$"
          },
          "position": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "points": {
            "type": "number",
            "minimum": 0,
            "maximum": 1000
          },
          "levels": {
            "type": "object",
            "description": "by rubric: criterion id → level id (each a key of the rubric)"
          },
          "reason": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2000,
            "pattern": "\\S"
          }
        },
        "required": [
          "code",
          "position",
          "reason"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "examId",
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
    "reconciled": {
      "type": "integer",
      "minimum": 0
    },
    "progress": {
      "type": "object",
      "properties": {
        "responses": {
          "type": "integer",
          "minimum": 0
        },
        "unmarked": {
          "type": "integer",
          "minimum": 0
        },
        "awaitingSecond": {
          "type": "integer",
          "minimum": 0
        },
        "disagreements": {
          "type": "integer",
          "minimum": 0
        },
        "marked": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "responses",
        "unmarked",
        "awaitingSecond",
        "disagreements",
        "marked"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "reconciled",
    "progress"
  ],
  "additionalProperties": false
}
```

Example (teacher): The agreed mark

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","marks":[{"code":"K7QM-3F2A","position":4,"points":1.5,"reason":"Second step only partly shown"}]}
```

## `assess.record_responses`

Record learners’ answers to the items of their variants (from the paper scripts or an exam delivery): a choice item’s options as positions in the learner’s order (from 0), any other as a text; null for an item left unanswered. Each goes under the learner’s anonymous code, never their name, to the markers of its question or paper. An answer already marked stays as it is. The exam’s staff, until the marks are finalised.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/record-responses` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ResponsesRecorded` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "responses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "position": {
            "type": "integer",
            "minimum": 1,
            "maximum": 200
          },
          "answer": {
            "type": [
              "object",
              "null"
            ],
            "properties": {
              "choices": {
                "type": "array",
                "items": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 9
                },
                "maxItems": 10
              },
              "text": {
                "type": "string",
                "maxLength": 8000
              }
            },
            "additionalProperties": false
          }
        },
        "required": [
          "learnerId",
          "position"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 100
    }
  },
  "required": [
    "tenantId",
    "examId",
    "responses"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "recorded": {
      "type": "integer",
      "minimum": 0
    },
    "scripts": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "recorded",
    "scripts"
  ],
  "additionalProperties": false
}
```

Example (teacher): Maria’s first two answers

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","responses":[{"learnerId":"p_maria","position":1,"answer":{"choices":[2]}},{"learnerId":"p_maria","position":2,"answer":{"text":"3/4"}}]}
```

## `assess.release_results`

Release the finalised results to the learners and their families — only ever by this person’s action — and write each into the gradebook of their class, in the category named (the score as a share of the paper’s points, in the class’s scale). A period of the gradebook locked before the exam needs a reason. The identities are revealed with it. A teacher of every class concerned, or a manager.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/release-results` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ResultsReleased`, `GradeRecorded` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "category": {
      "type": "string",
      "pattern": "^[a-z0-9_-]{1,40}$"
    },
    "reason": {
      "type": "string",
      "maxLength": 2000
    }
  },
  "required": [
    "tenantId",
    "examId",
    "revision",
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
    "setup": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "blind": {
          "type": "boolean"
        },
        "allocation": {
          "enum": [
            "question",
            "paper"
          ]
        },
        "markers": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "rules": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "markers": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              }
            },
            "required": [
              "outcomeId",
              "level",
              "markers"
            ],
            "additionalProperties": false
          }
        },
        "rubrics": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "itemId": {
                "type": "string",
                "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
              },
              "criteria": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200,
                      "pattern": "\\S"
                    },
                    "levels": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "id": {
                            "type": "string",
                            "pattern": "^[A-Za-z0-9_-]{1,40}$"
                          },
                          "label": {
                            "type": "string",
                            "minLength": 1,
                            "maxLength": 200,
                            "pattern": "\\S"
                          },
                          "points": {
                            "type": "number",
                            "minimum": 0,
                            "maximum": 1000
                          },
                          "description": {
                            "type": "string",
                            "maxLength": 1000
                          }
                        },
                        "required": [
                          "id",
                          "label",
                          "points"
                        ],
                        "additionalProperties": false
                      },
                      "minItems": 2,
                      "maxItems": 10
                    }
                  },
                  "required": [
                    "id",
                    "title",
                    "levels"
                  ],
                  "additionalProperties": false
                },
                "minItems": 1,
                "maxItems": 30
              }
            },
            "required": [
              "itemId",
              "criteria"
            ],
            "additionalProperties": false
          }
        },
        "second": {
          "type": "object",
          "properties": {
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "threshold": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            }
          },
          "required": [
            "percent",
            "threshold"
          ],
          "additionalProperties": false
        },
        "appealDays": {
          "type": "integer",
          "minimum": 1
        },
        "status": {
          "enum": [
            "marking",
            "finalised",
            "released"
          ]
        },
        "revealed": {
          "type": "boolean"
        },
        "revealedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revealedEarly": {
          "type": "boolean"
        },
        "finalisedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "releasedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "category": {
          "type": "string"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "examId",
        "blind",
        "allocation",
        "status",
        "revealed",
        "revision"
      ],
      "additionalProperties": false
    },
    "released": {
      "type": "integer",
      "minimum": 0
    },
    "entries": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "setup",
    "released",
    "entries"
  ],
  "additionalProperties": false
}
```

Example (teacher): Release into “tests”

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","revision":5,"category":"tests"}
```

## `assess.reveal_identities`

Reveal which learner wrote which script. After the marks are finalised, as a step of its own; before that only with a reason, recorded as an early reveal in the audit and the event. The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/reveal-identities` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `IdentitiesRevealed` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "maxLength": 2000
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "setup": {
      "type": "object",
      "properties": {
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "blind": {
          "type": "boolean"
        },
        "allocation": {
          "enum": [
            "question",
            "paper"
          ]
        },
        "markers": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "rules": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outcomeId": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "level": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "pattern": "^[A-Za-z0-9_.:-]+$"
              },
              "markers": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              }
            },
            "required": [
              "outcomeId",
              "level",
              "markers"
            ],
            "additionalProperties": false
          }
        },
        "rubrics": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "itemId": {
                "type": "string",
                "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
              },
              "criteria": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_-]{1,40}$"
                    },
                    "title": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200,
                      "pattern": "\\S"
                    },
                    "levels": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "id": {
                            "type": "string",
                            "pattern": "^[A-Za-z0-9_-]{1,40}$"
                          },
                          "label": {
                            "type": "string",
                            "minLength": 1,
                            "maxLength": 200,
                            "pattern": "\\S"
                          },
                          "points": {
                            "type": "number",
                            "minimum": 0,
                            "maximum": 1000
                          },
                          "description": {
                            "type": "string",
                            "maxLength": 1000
                          }
                        },
                        "required": [
                          "id",
                          "label",
                          "points"
                        ],
                        "additionalProperties": false
                      },
                      "minItems": 2,
                      "maxItems": 10
                    }
                  },
                  "required": [
                    "id",
                    "title",
                    "levels"
                  ],
                  "additionalProperties": false
                },
                "minItems": 1,
                "maxItems": 30
              }
            },
            "required": [
              "itemId",
              "criteria"
            ],
            "additionalProperties": false
          }
        },
        "second": {
          "type": "object",
          "properties": {
            "percent": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            "threshold": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            }
          },
          "required": [
            "percent",
            "threshold"
          ],
          "additionalProperties": false
        },
        "appealDays": {
          "type": "integer",
          "minimum": 1
        },
        "status": {
          "enum": [
            "marking",
            "finalised",
            "released"
          ]
        },
        "revealed": {
          "type": "boolean"
        },
        "revealedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revealedEarly": {
          "type": "boolean"
        },
        "finalisedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "releasedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "category": {
          "type": "string"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "examId",
        "blind",
        "allocation",
        "status",
        "revealed",
        "revision"
      ],
      "additionalProperties": false
    },
    "early": {
      "type": "boolean"
    }
  },
  "required": [
    "setup",
    "early"
  ],
  "additionalProperties": false
}
```

Example (teacher): After the lock

```json
{"tenantId":"tn_abc123","examId":"ex_abc123"}
```

Example (admin): Early, for a suspected copy

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","reason":"Two scripts identical: the oral check needs the names"}
```

## `assess.review_appeal`

Take an appeal under review, by a reviewer who did not mark the item — the caller, or the member of the exam’s staff named. Only when nobody else can, one who marked it reviews, and the appeal says so. The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/review-appeal` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `AppealUnderReview` |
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
    "appealId": {
      "type": "string",
      "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "reviewerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "appealId",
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
    "appeal": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xa_[A-Za-z0-9_-]{6,64}$"
        },
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "position": {
          "type": "integer",
          "minimum": 1,
          "maximum": 200
        },
        "reason": {
          "type": "string"
        },
        "filedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "filedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "status": {
          "enum": [
            "submitted",
            "under_review",
            "upheld",
            "rejected"
          ]
        },
        "reviewerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "sameMarker": {
          "type": "boolean"
        },
        "before": {
          "type": "number"
        },
        "after": {
          "type": "number"
        },
        "decision": {
          "type": "string"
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
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "examId",
        "learnerId",
        "position",
        "reason",
        "filedAt",
        "status",
        "before",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "appeal"
  ],
  "additionalProperties": false
}
```

Example (teacher): Nikos reviews it

```json
{"tenantId":"tn_abc123","appealId":"xa_abc123","revision":1,"reviewerId":"p_nikos"}
```

## `assess.review_item_flag`

Say what a flag on an item’s version means: accepted (the item needs a new version or retiring — made in the bank with assess.add_items, never by itself) or dismissed, with a note. A member of staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/review-item-flag` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ItemFlagReviewed` |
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
      "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "flag": {
      "enum": [
        "too_easy",
        "too_hard",
        "negative_discrimination",
        "low_discrimination",
        "distractor_unused"
      ]
    },
    "decision": {
      "enum": [
        "accepted",
        "dismissed"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 2000
    }
  },
  "required": [
    "tenantId",
    "itemId",
    "version",
    "examId",
    "flag",
    "decision"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "flag": {
      "type": "object",
      "properties": {
        "itemId": {
          "type": "string",
          "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1
        },
        "examId": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "flag": {
          "enum": [
            "too_easy",
            "too_hard",
            "negative_discrimination",
            "low_discrimination",
            "distractor_unused"
          ]
        },
        "value": {
          "type": "integer"
        },
        "status": {
          "enum": [
            "open",
            "accepted",
            "dismissed",
            "cleared"
          ]
        },
        "note": {
          "type": "string"
        },
        "raisedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "reviewedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "reviewedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "itemId",
        "version",
        "examId",
        "flag",
        "value",
        "status",
        "raisedAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "flag"
  ],
  "additionalProperties": false
}
```

Example (teacher): A warm-up item: meant to be easy

```json
{"tenantId":"tn_abc123","itemId":"xi_abc123","version":2,"examId":"ex_abc123","flag":"too_easy","decision":"dismissed","note":"Warm-up"}
```

## `assess.schedule`

Give an exam its day and start (a wall-clock time of the tenant’s zone, inside its term, on a school day) and its rooms, which are reserved for the exam with the longest extra time of its learners (no room is double-booked: room_clash names the clash). Again: the new day and rooms, the old reservations given back; cancel: the exam is called off and gives its rooms back. Refused when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/schedule` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `AssessmentScheduled` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "day": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "starts": {
      "type": "string",
      "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
    },
    "rooms": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 20
    },
    "cancel": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "examId",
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
    "exam": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "unitId": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "title": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "written",
            "oral",
            "practical"
          ]
        },
        "measures": {
          "type": "array",
          "items": {
            "enum": [
              "reading",
              "writing",
              "spelling",
              "calculation",
              "speaking",
              "listening",
              "speed"
            ]
          }
        },
        "minutes": {
          "type": "integer",
          "minimum": 1
        },
        "day": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "starts": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "startsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "endsAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "timeZone": {
          "type": "string"
        },
        "rooms": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^rs_[A-Za-z0-9_-]{6,64}$"
          }
        },
        "status": {
          "enum": [
            "draft",
            "scheduled",
            "cancelled"
          ]
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "id",
        "tenantId",
        "termId",
        "title",
        "kind",
        "measures",
        "minutes",
        "rooms",
        "status",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "exam"
  ],
  "additionalProperties": false
}
```

Example (teacher): Thursday at nine in room 12

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","revision":1,"day":"2027-03-18","starts":"09:00","rooms":["rs_room012"]}
```

## `assess.set_diagnosis_map`

Set what reads an exam’s results as a diagnosis: the wrong options of its choice items tagged with the misconception choosing them shows (the same code on two items: the same wrong model; optionally a learner’s error subtype of the ontology), and its rubric’s criteria linked to the learning outcomes they show. Given parts replace the map’s; any time, before or after the exam. The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/set-diagnosis-map` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `DiagnosisMapSet` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "distractors": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "option": {
            "type": "integer",
            "minimum": 0,
            "maximum": 9
          },
          "misconception": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
          },
          "subtype": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "itemId",
          "version",
          "option",
          "misconception"
        ],
        "additionalProperties": false
      },
      "maxItems": 500
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "minItems": 1,
            "maxItems": 10
          }
        },
        "required": [
          "criterion",
          "outcomes"
        ],
        "additionalProperties": false
      },
      "maxItems": 100
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "examId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "distractors": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "option": {
            "type": "integer",
            "minimum": 0,
            "maximum": 9
          },
          "misconception": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
          },
          "subtype": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "itemId",
          "version",
          "option",
          "misconception"
        ],
        "additionalProperties": false
      }
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "minItems": 1,
            "maxItems": 10
          }
        },
        "required": [
          "criterion",
          "outcomes"
        ],
        "additionalProperties": false
      }
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "examId",
    "distractors",
    "criteria",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two distractors that add the denominators

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","distractors":[{"itemId":"xi_frac001","version":1,"option":2,"misconception":"adds-denominators","subtype":"surface_feature_anchoring"},{"itemId":"xi_frac002","version":1,"option":0,"misconception":"adds-denominators"}]}
```

## `assess.share_items`

Share items of the bank with other units (each reaches every class below it), or stop sharing them. Whoever made the item, a role allowing learner.assess in its unit, or a manager; the units shared with are the caller’s to assess in.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/share-items` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `ItemsShared` |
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
    "itemIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 100
    },
    "add": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    },
    "remove": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 50
    }
  },
  "required": [
    "tenantId",
    "itemIds"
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
            "pattern": "^xi_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "sharedWith": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "family": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,64}$"
          },
          "status": {
            "enum": [
              "active",
              "retired"
            ]
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "kind": {
            "enum": [
              "choice",
              "short",
              "open",
              "task"
            ]
          },
          "stem": {
            "type": "string",
            "minLength": 1,
            "maxLength": 10000,
            "pattern": "\\S"
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 1000,
              "pattern": "\\S"
            },
            "maxItems": 10
          },
          "key": {
            "type": "string",
            "maxLength": 2000
          },
          "points": {
            "type": "number",
            "minimum": 0.5,
            "maximum": 100
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
            },
            "minItems": 1,
            "maxItems": 10
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "dimension": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                },
                "value": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80,
                  "pattern": "^[A-Za-z0-9_.:-]+$"
                }
              },
              "required": [
                "dimension",
                "value"
              ],
              "additionalProperties": false
            },
            "minItems": 1,
            "maxItems": 6
          },
          "difficulty": {
            "type": "integer",
            "minimum": 1,
            "maximum": 5
          },
          "params": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9_]{0,23}$"
                },
                "min": {
                  "type": "integer"
                },
                "max": {
                  "type": "integer"
                },
                "step": {
                  "type": "integer",
                  "minimum": 1
                }
              },
              "required": [
                "name",
                "min",
                "max"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
            },
            "maxItems": 20
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "sharedWith",
          "status",
          "version",
          "kind",
          "stem",
          "points",
          "outcomes",
          "levels",
          "difficulty"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): Our fractions items for the other year group

```json
{"tenantId":"tn_abc123","itemIds":["xi_abc123"],"add":["ou_year02"]}
```

## `assess.start_oral`

Start a learner’s oral or practical exam (sheet exam), or the short oral check of a written one (sheet check): the sheet opens with the rubric, and the learner’s sitting is under way. The exam’s staff.

| | |
|---|---|
| Kind | command |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assess/start-oral` |
| MCP | — |
| Scopes | `assess:write` |
| Emits | `OralStarted` |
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "sheet": {
      "enum": [
        "exam",
        "check"
      ]
    }
  },
  "required": [
    "tenantId",
    "examId",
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
    "examId": {
      "type": "string",
      "pattern": "^ex_[A-Za-z0-9_-]{6,64}$"
    },
    "sheet": {
      "enum": [
        "exam",
        "check"
      ]
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_-]{1,40}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          },
          "levels": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "label": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200,
                  "pattern": "\\S"
                },
                "points": {
                  "type": "number",
                  "minimum": 0,
                  "maximum": 1000
                },
                "description": {
                  "type": "string",
                  "maxLength": 1000
                }
              },
              "required": [
                "id",
                "label",
                "points"
              ],
              "additionalProperties": false
            },
            "minItems": 2,
            "maxItems": 10
          }
        },
        "required": [
          "id",
          "title",
          "levels"
        ],
        "additionalProperties": false
      },
      "maxItems": 30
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
          "started": {
            "type": "boolean"
          },
          "startedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "marks": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "criterion": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "level": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_-]{1,40}$"
                },
                "points": {
                  "type": "number"
                },
                "note": {
                  "type": "string"
                },
                "markedBy": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "markedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "criterion",
                "level",
                "points",
                "note",
                "markedAt"
              ],
              "additionalProperties": false
            }
          },
          "points": {
            "type": "number"
          },
          "complete": {
            "type": "boolean"
          },
          "comparable": {
            "type": "boolean"
          }
        },
        "required": [
          "learnerId",
          "started",
          "marks",
          "points",
          "complete",
          "comparable"
        ],
        "additionalProperties": false
      }
    },
    "maxPoints": {
      "type": "number"
    }
  },
  "required": [
    "examId",
    "sheet",
    "criteria",
    "learners",
    "maxPoints"
  ],
  "additionalProperties": false
}
```

Example (teacher): Maria’s oral now

```json
{"tenantId":"tn_abc123","examId":"ex_abc123","learnerId":"p_maria"}
```
