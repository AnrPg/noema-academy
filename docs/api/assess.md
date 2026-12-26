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

## `assess.check_blueprint`

The grid view of an exam’s blueprint against the bank it draws on: for each cell the items needed, those available and their isomorph families, and how many short; `variants` (default: one per learner or seat) asks for enough families that variants differ. The exam’s staff.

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
          }
        },
        "required": [
          "outcomeId",
          "level",
          "count",
          "available",
          "families",
          "needed",
          "short"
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

## `assess.generate_variants`

Draw the exam’s variants from its blueprint and the bank: one per learner (or seat), each from the exam’s seed and the learner, so the same seed always gives the same variant; every variant fills every cell with items of different families, and the draw keeps each variant’s mean difficulty nearest the bank’s. Refused (not_comparable) when the variants would differ by more than the tolerance; bank_short names the cells the bank cannot fill. Each learner gets a sitting; the oral check’s learners are chosen by the seed. The exam’s staff; before the exam starts.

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

One variant as it is printed: its items in order with their stems (a parametric item’s values filled in), options in the variant’s order, the answer key, points, outcome, level and difficulty. The exam’s staff only.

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
