# report

Generated from the operation registry. Do not edit.

## `report.add_portfolio_piece`

Add a piece to your portfolio (a learner): work of an assignment you were set (refId), an exam you sat (refId), or a project or evidence of your own (in a class you are in, or none) — a title, your note, an https link, the goals it shows, a date, and who reads it: you only (the default), the school too, or the family too.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/add-portfolio-piece` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `PortfolioPieceAdded` |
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
    "kind": {
      "enum": [
        "work",
        "exam",
        "project",
        "evidence"
      ]
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "note": {
      "type": "string",
      "maxLength": 2000
    },
    "url": {
      "type": [
        "string",
        "null"
      ],
      "pattern": "^https://",
      "maxLength": 2000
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
    "visibility": {
      "enum": [
        "self",
        "school",
        "family"
      ]
    },
    "starred": {
      "type": "boolean"
    },
    "refId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "kind",
    "title"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "description": "A portfolio piece: id, learnerId, kind, classId, refId (the assignment or exam), title, note, url, outcomes, takenAt, visibility, starred, revision, comments [{id, authorId, body, createdAt}]. An exam piece carries result {total, max} once the exam’s result is released, where you may read it."
}
```

Example (learner): My bridge model

```json
{"tenantId":"tn_abc123","kind":"project","title":"Bridge model","url":"https://example.org/bridge","outcomes":["design"],"visibility":"school"}
```

## `report.close_evaluation`

Close an evaluation before its window ends; its results are shown from then on, if at least five learners answered.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/close-evaluation` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `EvaluationClosed` |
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
    "evaluationId": {
      "type": "string",
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "evaluationId"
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
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    },
    "formId": {
      "type": "string",
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "maxLength": 120
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "opensAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "closesAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "state": {
      "enum": [
        "scheduled",
        "open",
        "closed"
      ]
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "teacherIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "done": {
      "type": "boolean"
    },
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "kind": {
            "enum": [
              "likert",
              "choice",
              "text"
            ]
          },
          "prompt": {
            "type": "string",
            "minLength": 1,
            "maxLength": 400
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "maxItems": 10
          },
          "multiple": {
            "type": "boolean"
          },
          "required": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "kind",
          "prompt",
          "options",
          "multiple",
          "required"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "id",
    "formId",
    "title",
    "classId",
    "opensAt",
    "closesAt",
    "state"
  ],
  "additionalProperties": false
}
```

Example (admin): Close it now

```json
{"tenantId":"tn_abc123","evaluationId":"ev_abc12345"}
```

## `report.comment_portfolio_piece`

Comment on a piece of a learner’s portfolio shown to the school (a person who may see the learner: a teacher of a class they are in, a role allowing it, a manager). Comments are never changed; the learner reads them.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/comment-portfolio-piece` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `PortfolioCommented` |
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
    "pieceId": {
      "type": "string",
      "pattern": "^pf_[A-Za-z0-9_-]{6,64}$"
    },
    "body": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "pieceId",
    "body"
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
    "pieceId": {
      "type": "string",
      "pattern": "^pf_[A-Za-z0-9_-]{6,64}$"
    },
    "authorId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "body": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "pieceId",
    "authorId",
    "body",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Well argued

```json
{"tenantId":"tn_abc123","pieceId":"pf_abc12345","body":"Well argued; cite your sources next time."}
```

## `report.export_portfolio`

Take a portfolio as data (the learner theirs; a guardian what is shown to the family): every piece with its comments.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/export-portfolio` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `PortfolioExportRequested` |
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
    "exportedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "format": {
      "enum": [
        "noema.portfolio.v1"
      ]
    },
    "pieces": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "A portfolio piece: id, learnerId, kind, classId, refId (the assignment or exam), title, note, url, outcomes, takenAt, visibility, starred, revision, comments [{id, authorId, body, createdAt}]. An exam piece carries result {total, max} once the exam’s result is released, where you may read it."
      }
    }
  },
  "required": [
    "learnerId",
    "exportedAt",
    "format",
    "pieces"
  ],
  "additionalProperties": false
}
```

Example (learner): My portfolio to keep

```json
{"tenantId":"tn_abc123"}
```

## `report.export_qa_pack`

Export a programme’s quality-assurance pack: checked and audited now, made by the worker as the person who asked. The job’s result (jobs.get) is its receipt and its files — manifest.json (every other file with its size and sha-256, the gap check, the counts), data.json, fields.csv and gaps.csv — the same bytes for the same request on the same data; the receipt keeps the manifest’s sha-256 (the pack’s checksum), never the content; integ.get_export makes it again and says whether it came out the same. The institution’s managers (who read every source whole, so a pack is the same whoever of them makes it).

| | |
|---|---|
| Kind | job |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/export-qa-pack` |
| MCP | `noema_report_export_qa_pack` |
| Scopes | `report:write` |
| Emits | `QaPackExportRequested` |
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
    "templateId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$"
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "termIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 12
    },
    "asOf": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    }
  },
  "required": [
    "tenantId",
    "templateId",
    "programmeId",
    "termIds",
    "asOf"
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
    "state": {
      "enum": [
        "queued",
        "running",
        "done",
        "failed"
      ]
    }
  },
  "required": [
    "id",
    "state"
  ],
  "additionalProperties": false
}
```

Example (admin): The pack for the panel

```json
{"tenantId":"tn_abc123","templateId":"hahe-programme@1","programmeId":"pg_phys0001","termIds":["cp_autumn26","cp_spring27"],"asOf":"2027-06-30"}
```

## `report.get_class_insight`

The class picture from what its learners share with it: what the class knows (items most got right last, subjects), where it gets stuck (and the wrong answer most give), each share with its 95 % range, who needs help (by id, never ranked), and which wrong answers enough learners still give to teach again, with the lessons planned. A cell counted over fewer than 5 learners is held back (hidden). Exercises the content-quality analysis voided for the class (a wrong key) count for nothing. For the class’s teachers and the tenant’s managers.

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

Which wrong answers the class picks, per exercise and option (how many learners, how often), and, with the options’ tags from the pack, per misconception and per failure subtype of the error ontology. A cell counted over fewer than 5 learners is held back (hidden). A misconception names only the options whose own cells are shown and counts the others (hiddenOptions). For the class’s teachers and the tenant’s managers.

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
          },
          "hiddenOptions": {
            "type": "integer",
            "minimum": 0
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

## `report.get_dashboard`

A dashboard per role, worked out when asked from the gradebook and the pending-work board: for each class the person learns in, their final grade, outcomes mastered and work; the same for each ward, for a guardian; for each class they teach (every class, for a manager), its learners, mean final grade, share passing, each outcome’s share mastered and the work waiting; for a manager, the tenant in all. Every tile names the operation and input that show the records behind its number, the formula and how many records it counts; a number about fewer than 5 learners is left out (missing: small_cell). Grades and shares are basis points. A ward’s classes come with their titles.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-dashboard` |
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
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "own": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "maxLength": 200
          },
          "tiles": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
                },
                "value": {
                  "type": "integer",
                  "minimum": 0
                },
                "unit": {
                  "enum": [
                    "bp",
                    "count"
                  ]
                },
                "missing": {
                  "enum": [
                    "small_cell",
                    "no_data"
                  ]
                },
                "of": {
                  "type": "integer",
                  "minimum": 0
                },
                "source": {
                  "type": "object",
                  "properties": {
                    "op": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "input": {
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
                        "tenantId"
                      ],
                      "additionalProperties": false
                    },
                    "formula": {
                      "enum": [
                        "count",
                        "mean",
                        "share",
                        "final_grade",
                        "mastered_of"
                      ]
                    },
                    "records": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "op",
                    "input",
                    "formula",
                    "records"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "key",
                "unit",
                "source"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "tiles"
        ],
        "additionalProperties": false
      }
    },
    "wards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "classes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string",
                  "maxLength": 200
                },
                "tiles": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "key": {
                        "type": "string",
                        "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
                      },
                      "value": {
                        "type": "integer",
                        "minimum": 0
                      },
                      "unit": {
                        "enum": [
                          "bp",
                          "count"
                        ]
                      },
                      "missing": {
                        "enum": [
                          "small_cell",
                          "no_data"
                        ]
                      },
                      "of": {
                        "type": "integer",
                        "minimum": 0
                      },
                      "source": {
                        "type": "object",
                        "properties": {
                          "op": {
                            "type": "string",
                            "minLength": 1,
                            "maxLength": 80
                          },
                          "input": {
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
                              "tenantId"
                            ],
                            "additionalProperties": false
                          },
                          "formula": {
                            "enum": [
                              "count",
                              "mean",
                              "share",
                              "final_grade",
                              "mastered_of"
                            ]
                          },
                          "records": {
                            "type": "integer",
                            "minimum": 0
                          }
                        },
                        "required": [
                          "op",
                          "input",
                          "formula",
                          "records"
                        ],
                        "additionalProperties": false
                      }
                    },
                    "required": [
                      "key",
                      "unit",
                      "source"
                    ],
                    "additionalProperties": false
                  }
                }
              },
              "required": [
                "classId",
                "tiles"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "classes"
        ],
        "additionalProperties": false
      }
    },
    "teaching": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "maxLength": 200
          },
          "tiles": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
                },
                "value": {
                  "type": "integer",
                  "minimum": 0
                },
                "unit": {
                  "enum": [
                    "bp",
                    "count"
                  ]
                },
                "missing": {
                  "enum": [
                    "small_cell",
                    "no_data"
                  ]
                },
                "of": {
                  "type": "integer",
                  "minimum": 0
                },
                "source": {
                  "type": "object",
                  "properties": {
                    "op": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "input": {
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
                        "tenantId"
                      ],
                      "additionalProperties": false
                    },
                    "formula": {
                      "enum": [
                        "count",
                        "mean",
                        "share",
                        "final_grade",
                        "mastered_of"
                      ]
                    },
                    "records": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "op",
                    "input",
                    "formula",
                    "records"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "key",
                "unit",
                "source"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "tiles"
        ],
        "additionalProperties": false
      }
    },
    "tenant": {
      "type": "object",
      "properties": {
        "tiles": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "key": {
                "type": "string",
                "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
              },
              "value": {
                "type": "integer",
                "minimum": 0
              },
              "unit": {
                "enum": [
                  "bp",
                  "count"
                ]
              },
              "missing": {
                "enum": [
                  "small_cell",
                  "no_data"
                ]
              },
              "of": {
                "type": "integer",
                "minimum": 0
              },
              "source": {
                "type": "object",
                "properties": {
                  "op": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 80
                  },
                  "input": {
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
                      "tenantId"
                    ],
                    "additionalProperties": false
                  },
                  "formula": {
                    "enum": [
                      "count",
                      "mean",
                      "share",
                      "final_grade",
                      "mastered_of"
                    ]
                  },
                  "records": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "op",
                  "input",
                  "formula",
                  "records"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "key",
              "unit",
              "source"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "tiles"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "at",
    "own",
    "wards",
    "teaching"
  ],
  "additionalProperties": false
}
```

Example (learner): My dashboard

```json
{"tenantId":"tn_abc123"}
```

Example (teacher): One class

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `report.get_evaluation`

An evaluation with its questions (the learner’s form to answer).

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-evaluation` |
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
    "evaluationId": {
      "type": "string",
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "evaluationId"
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
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    },
    "formId": {
      "type": "string",
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "maxLength": 120
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "opensAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "closesAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "state": {
      "enum": [
        "scheduled",
        "open",
        "closed"
      ]
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "teacherIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "done": {
      "type": "boolean"
    },
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "kind": {
            "enum": [
              "likert",
              "choice",
              "text"
            ]
          },
          "prompt": {
            "type": "string",
            "minLength": 1,
            "maxLength": 400
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "maxItems": 10
          },
          "multiple": {
            "type": "boolean"
          },
          "required": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "kind",
          "prompt",
          "options",
          "multiple",
          "required"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "id",
    "formId",
    "title",
    "classId",
    "opensAt",
    "closesAt",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): The form

```json
{"tenantId":"tn_abc123","evaluationId":"ev_abc12345"}
```

## `report.get_evaluation_results`

Results of an evaluation (evaluationId) for its course’s teachers, a manager or whoever may manage its unit: shown once it is closed and at least five learners answered (else shown: false with the reason), per question the spread and the Likert mean; a question fewer than five answered shows no numbers; free text only as approved by a person, and never to an agent. Or the pooled results of a questionnaire (formId) over a unit’s subtree (absent: the whole school), for whoever runs evaluations there: only evaluations shown on their own count; no free text; never course beside course.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-evaluation-results` |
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
    "evaluationId": {
      "type": "string",
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    },
    "formId": {
      "type": "string",
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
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
    "evaluationId": {
      "type": "string",
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    },
    "formId": {
      "type": "string",
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": [
        "string",
        "null"
      ],
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "maxLength": 120
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "evaluations": {
      "type": "integer",
      "minimum": 0
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "minGroup": {
      "type": "integer",
      "minimum": 1
    },
    "shown": {
      "type": "boolean"
    },
    "reason": {
      "enum": [
        "not_closed",
        "too_few_answers"
      ]
    },
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "kind": {
            "enum": [
              "likert",
              "choice",
              "text"
            ]
          },
          "prompt": {
            "type": "string",
            "minLength": 1,
            "maxLength": 400
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "maxItems": 10
          },
          "multiple": {
            "type": "boolean"
          },
          "required": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "kind",
          "prompt",
          "options",
          "multiple",
          "required"
        ],
        "additionalProperties": false
      }
    },
    "results": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "questionId": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "kind": {
            "enum": [
              "likert",
              "choice",
              "text"
            ]
          },
          "answered": {
            "type": "integer",
            "minimum": 0
          },
          "suppressed": {
            "type": "boolean"
          },
          "counts": {
            "type": "array",
            "items": {
              "type": "integer",
              "minimum": 0
            }
          },
          "mean": {
            "type": "integer",
            "minimum": 100,
            "maximum": 500
          },
          "texts": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 2000
            }
          }
        },
        "required": [
          "questionId",
          "kind",
          "answered",
          "suppressed"
        ],
        "additionalProperties": false
      }
    },
    "textsWithheld": {
      "type": "boolean"
    }
  },
  "required": [
    "answered",
    "shown"
  ],
  "additionalProperties": false
}
```

Example (teacher): My course’s results

```json
{"tenantId":"tn_abc123","evaluationId":"ev_abc12345"}
```

Example (admin): The school in all

```json
{"tenantId":"tn_abc123","formId":"evf_abc12345"}
```

## `report.get_institution_report`

A tab of the school’s reports — attendance, results (final grades and their distribution), homework load or exam calendar coverage — for a unit’s subtree (absent: the whole school, a manager’s) and a term: a row for the top, each unit and each class, in the tree’s order. A number about fewer than five learners is suppressed (null, named in suppressed; a second one beside a lone one), small bins of a distribution merged. Complements are suppressed at every level of the tree, so no hidden cell can be worked out by differencing; in results and attendance a row of one teacher’s classes alone (a class, as a rule) shows no learners’ numbers, so no teacher is compared by their learners’ results (hidden: few_learners, one_teacher, differencing). The kept snapshot when there is one (fresh: work it out again, keeping nothing). A manager, or a role allowing learner.view in the unit or above.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-institution-report` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "termId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "attendance",
        "results",
        "homework",
        "exams"
      ]
    },
    "fresh": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "kind",
    "termId"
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
        "kind": {
          "enum": [
            "attendance",
            "results",
            "homework",
            "exams",
            "workload",
            "programme_learning"
          ]
        },
        "unitId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "to": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "minGroup": {
          "type": "integer",
          "minimum": 1
        },
        "over": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$",
          "description": "the top of the tree the suppression was worked out over (null: the whole school), the same for every scope under it"
        },
        "columns": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "key": {
                "type": "string",
                "maxLength": 40
              },
              "unit": {
                "enum": [
                  "count",
                  "bp",
                  "minutes",
                  "day"
                ]
              },
              "learners": {
                "type": "boolean"
              }
            },
            "required": [
              "key",
              "unit",
              "learners"
            ],
            "additionalProperties": false
          }
        },
        "rows": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "level": {
                "enum": [
                  "school",
                  "unit",
                  "class",
                  "staff"
                ]
              },
              "id": {
                "type": [
                  "string",
                  "null"
                ],
                "minLength": 1,
                "maxLength": 200
              },
              "parentId": {
                "type": [
                  "string",
                  "null"
                ],
                "minLength": 1,
                "maxLength": 200
              },
              "label": {
                "type": "string",
                "maxLength": 200
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              },
              "cells": {
                "type": "object",
                "additionalProperties": {
                  "description": "an integer, a day (YYYY-MM-DD) or null"
                }
              },
              "suppressed": {
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 40
                }
              },
              "hidden": {
                "enum": [
                  "few_learners",
                  "one_teacher",
                  "differencing"
                ]
              },
              "distribution": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "from": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "to": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "count": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "from",
                    "to",
                    "count"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "level",
              "id",
              "parentId",
              "label",
              "learners",
              "cells",
              "suppressed"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "kind",
        "unitId",
        "termId",
        "from",
        "to",
        "minGroup",
        "columns",
        "rows"
      ],
      "additionalProperties": false
    },
    "snapshot": {
      "type": [
        "object",
        "null"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
        },
        "refreshedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "refreshedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "refreshedBy",
        "refreshedAt"
      ],
      "additionalProperties": false
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "report",
    "snapshot"
  ],
  "additionalProperties": false
}
```

Example (admin): Attendance this term

```json
{"tenantId":"tn_abc123","kind":"attendance","termId":"cp_term0001"}
```

Example (admin): Results of year 7

```json
{"tenantId":"tn_abc123","kind":"results","unitId":"ou_year0007","termId":"cp_term0001"}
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

## `report.get_pending_work`

The pending-work board, read when asked: for each class the person teaches (every class, for a manager) what waits for a grade, who is late and whose work is missing; their own open, late and missing work and the peer reviews to write; and where each ward’s work stands, for a guardian (never the work itself). Counts are whole; each list holds at most 200 items. Each ward comes with the classes they are enrolled in and their titles. Work due more than 60 days ago and never handed in, and work the teacher excused, is no longer pending; work waiting for a grade stays until it is graded. Excused work is listed with excused: true (its kind says where it would stand) and counted only under excused.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-pending-work` |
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
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "teaching": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "counts": {
            "type": "object",
            "properties": {
              "toGrade": {
                "type": "integer",
                "minimum": 0
              },
              "open": {
                "type": "integer",
                "minimum": 0
              },
              "late": {
                "type": "integer",
                "minimum": 0
              },
              "missing": {
                "type": "integer",
                "minimum": 0
              },
              "excused": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "toGrade",
              "open",
              "late",
              "missing",
              "excused"
            ],
            "additionalProperties": false
          },
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "to_grade",
                    "open",
                    "late",
                    "missing"
                  ]
                },
                "excused": {
                  "type": "boolean"
                },
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "assignmentId": {
                  "type": "string",
                  "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string",
                  "maxLength": 200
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
                "submissionId": {
                  "type": "string",
                  "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
                },
                "groupId": {
                  "type": "string",
                  "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
                },
                "started": {
                  "type": "boolean"
                },
                "version": {
                  "type": "integer",
                  "minimum": 1
                },
                "submittedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "late": {
                  "type": "boolean"
                }
              },
              "required": [
                "kind",
                "excused",
                "classId",
                "assignmentId",
                "title",
                "started"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "counts",
          "items"
        ],
        "additionalProperties": false
      }
    },
    "own": {
      "type": "object",
      "properties": {
        "counts": {
          "type": "object",
          "properties": {
            "toGrade": {
              "type": "integer",
              "minimum": 0
            },
            "open": {
              "type": "integer",
              "minimum": 0
            },
            "late": {
              "type": "integer",
              "minimum": 0
            },
            "missing": {
              "type": "integer",
              "minimum": 0
            },
            "excused": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "toGrade",
            "open",
            "late",
            "missing",
            "excused"
          ],
          "additionalProperties": false
        },
        "items": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "to_grade",
                  "open",
                  "late",
                  "missing"
                ]
              },
              "excused": {
                "type": "boolean"
              },
              "classId": {
                "type": "string",
                "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
              },
              "assignmentId": {
                "type": "string",
                "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
              },
              "title": {
                "type": "string",
                "maxLength": 200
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
              "submissionId": {
                "type": "string",
                "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
              },
              "groupId": {
                "type": "string",
                "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
              },
              "started": {
                "type": "boolean"
              },
              "version": {
                "type": "integer",
                "minimum": 1
              },
              "submittedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "late": {
                "type": "boolean"
              }
            },
            "required": [
              "kind",
              "excused",
              "classId",
              "assignmentId",
              "title",
              "started"
            ],
            "additionalProperties": false
          }
        },
        "reviews": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "reviewId": {
                "type": "string",
                "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
              },
              "classId": {
                "type": "string",
                "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
              },
              "assignmentId": {
                "type": "string",
                "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
              },
              "title": {
                "type": "string",
                "maxLength": 200
              },
              "assignedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "reviewId",
              "classId",
              "assignmentId",
              "title",
              "assignedAt"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "counts",
        "items",
        "reviews"
      ],
      "additionalProperties": false
    },
    "wards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "classes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string",
                  "maxLength": 200
                }
              },
              "required": [
                "classId",
                "title"
              ],
              "additionalProperties": false
            }
          },
          "counts": {
            "type": "object",
            "properties": {
              "toGrade": {
                "type": "integer",
                "minimum": 0
              },
              "open": {
                "type": "integer",
                "minimum": 0
              },
              "late": {
                "type": "integer",
                "minimum": 0
              },
              "missing": {
                "type": "integer",
                "minimum": 0
              },
              "excused": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "toGrade",
              "open",
              "late",
              "missing",
              "excused"
            ],
            "additionalProperties": false
          },
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "to_grade",
                    "open",
                    "late",
                    "missing"
                  ]
                },
                "excused": {
                  "type": "boolean"
                },
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "assignmentId": {
                  "type": "string",
                  "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string",
                  "maxLength": 200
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
                "submissionId": {
                  "type": "string",
                  "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
                },
                "groupId": {
                  "type": "string",
                  "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
                },
                "started": {
                  "type": "boolean"
                },
                "version": {
                  "type": "integer",
                  "minimum": 1
                },
                "submittedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "late": {
                  "type": "boolean"
                }
              },
              "required": [
                "kind",
                "excused",
                "classId",
                "assignmentId",
                "title",
                "started"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "classes",
          "counts",
          "items"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "at",
    "teaching",
    "own",
    "wards"
  ],
  "additionalProperties": false
}
```

Example (teacher): What waits in my classes

```json
{"tenantId":"tn_abc123"}
```

Example (teacher): One class

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `report.get_portfolio`

A learner’s portfolio (yours without learnerId): as a timeline, newest first, narrowed by kind (work, exam, project, evidence), class, goal, span or starred; or grouped by goal, with the gradebook’s progress on each where you may read it. The learner reads every piece of theirs; the staff who may see the learner those shown to the school or the family; a guardian those shown to the family. With the staff’s comments.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-portfolio` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "view": {
      "enum": [
        "timeline",
        "goals"
      ]
    },
    "kind": {
      "enum": [
        "work",
        "exam",
        "project",
        "evidence"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "outcome": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "to": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "starred": {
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
    "view": {
      "enum": [
        "timeline",
        "goals"
      ]
    },
    "pieces": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "A portfolio piece: id, learnerId, kind, classId, refId (the assignment or exam), title, note, url, outcomes, takenAt, visibility, starred, revision, comments [{id, authorId, body, createdAt}]. An exam piece carries result {total, max} once the exam’s result is released, where you may read it."
      }
    },
    "kinds": {
      "type": "array",
      "items": {
        "enum": [
          "work",
          "exam",
          "project",
          "evidence"
        ]
      }
    },
    "goals": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcome": {
            "type": [
              "string",
              "null"
            ],
            "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
          },
          "progress": {
            "type": "object",
            "properties": {
              "mean": {
                "type": "integer"
              },
              "mastered": {
                "type": "boolean"
              },
              "entries": {
                "type": "integer"
              }
            },
            "required": [
              "mean",
              "mastered",
              "entries"
            ],
            "additionalProperties": false
          },
          "pieces": {
            "type": "array",
            "items": {
              "type": "object",
              "description": "A portfolio piece: id, learnerId, kind, classId, refId (the assignment or exam), title, note, url, outcomes, takenAt, visibility, starred, revision, comments [{id, authorId, body, createdAt}]. An exam piece carries result {total, max} once the exam’s result is released, where you may read it."
            }
          }
        },
        "required": [
          "outcome",
          "pieces"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "learnerId",
    "view"
  ],
  "additionalProperties": false
}
```

Example (learner): My projects

```json
{"tenantId":"tn_abc123","kind":"project"}
```

Example (teacher): By goal

```json
{"tenantId":"tn_abc123","learnerId":"p_learner1","view":"goals"}
```

## `report.get_programme_learning`

The school’s learning aggregates for a unit (default: the whole school), worked out by the worker once a day. view coverage (A, the default): per learning outcome, how many of the unit’s classes teach it (syllabus, lesson plans), set work on it (assignments) and examine it (exam blueprints), where the unit’s learners stand on it at the end of the window (mastered, developing, not yet: person-approved exam diagnoses first, else the answers learners share) and its gaps; with outcomeId, the classes one by one (coverage only). view heatmap (B): the unit and the units right below it × a page of outcomes, the share mastered and the share of classes teaching it. view trend (C): week by week over the term, every outcome together and, with outcomeId, one outcome, for one fixed group of learners. view misconceptions: the codes staff tagged the distractors chosen with (approved exam diagnoses of the window), the unit’s classes where each was seen of those diagnosed, the learners who showed it and those whose latest diagnosis still shows it, the most widely seen first. view policies: the pedagogy policies in force week by week (the last published, else catalogue-defaults) and the unit’s share mastered (every outcome together) at the first and last week of each one’s stretch — a change while it was in force, not a cause. Counts only, never a learner; results never per class or teacher, in a fixed order (never ranked); a cell under 5 learners, of one teacher’s classes alone, or that would give a small group away by subtraction is held back with its reason. For the tenant’s managers and whoever’s role in the unit or above it allows learning.overview. Of a misconception, the learners who still show it are counted only when none or at least 5 do (else stillFew). A policy’s stretch is measured from the end of the week before it (the window’s opening for the first) to the end of its last week, the last week ending with the window.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.1.0 |
| HTTP | `GET /v1/report/get-programme-learning` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "view": {
      "type": "string",
      "enum": [
        "coverage",
        "heatmap",
        "trend",
        "misconceptions",
        "policies"
      ]
    },
    "frameworkId": {
      "type": "string",
      "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
    },
    "outcomeId": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    },
    "after": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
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
    "view": {
      "type": "string",
      "enum": [
        "coverage",
        "heatmap",
        "trend",
        "misconceptions",
        "policies"
      ]
    },
    "unit": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "kind": {
          "type": "string",
          "enum": [
            "school",
            "section",
            "department",
            "other",
            "class"
          ]
        },
        "code": {
          "type": "string"
        }
      },
      "required": [
        "id",
        "name",
        "kind"
      ],
      "additionalProperties": false
    },
    "run": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "to": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "weeks": {
          "type": "integer",
          "minimum": 1
        },
        "term": {
          "type": "boolean"
        },
        "timeZone": {
          "type": "string"
        },
        "computedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "stale": {
          "type": "boolean"
        },
        "cut": {
          "type": "boolean"
        },
        "refreshAsked": {
          "type": "boolean"
        }
      },
      "required": [
        "from",
        "to",
        "weeks",
        "term",
        "timeZone",
        "computedAt",
        "stale",
        "cut",
        "refreshAsked"
      ],
      "additionalProperties": false
    },
    "pending": {
      "type": "boolean"
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcome": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
              },
              "code": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$"
              },
              "frameworkId": {
                "type": "string",
                "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
              },
              "text": {
                "type": "string",
                "maxLength": 1000
              }
            },
            "required": [
              "id",
              "text"
            ],
            "additionalProperties": false
          },
          "classes": {
            "type": "integer",
            "minimum": 0
          },
          "syllabus": {
            "type": "integer",
            "minimum": 0
          },
          "planned": {
            "type": "integer",
            "minimum": 0
          },
          "taught": {
            "type": "integer",
            "minimum": 0
          },
          "assigned": {
            "type": "integer",
            "minimum": 0
          },
          "examined": {
            "type": "integer",
            "minimum": 0
          },
          "result": {
            "type": "object",
            "properties": {
              "n": {
                "type": "integer",
                "minimum": 0
              },
              "counted": {
                "type": "integer",
                "minimum": 0
              },
              "mastered": {
                "type": "integer",
                "minimum": 0
              },
              "developing": {
                "type": "integer",
                "minimum": 0
              },
              "notYet": {
                "type": "integer",
                "minimum": 0
              },
              "shares": {
                "type": "object",
                "properties": {
                  "mastered": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 10000
                  },
                  "developing": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 10000
                  },
                  "notYet": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 10000
                  }
                },
                "required": [
                  "mastered",
                  "developing",
                  "notYet"
                ],
                "additionalProperties": false
              },
              "fromExams": {
                "type": "integer",
                "minimum": 0
              },
              "fromPractice": {
                "type": "integer",
                "minimum": 0
              },
              "hidden": {
                "type": "string",
                "enum": [
                  "few_learners",
                  "one_teacher",
                  "differencing"
                ]
              }
            },
            "additionalProperties": false
          },
          "gaps": {
            "type": "array",
            "items": {
              "type": "string",
              "enum": [
                "not_taught",
                "not_assessed",
                "no_evidence",
                "low_mastery"
              ]
            }
          }
        },
        "required": [
          "outcome",
          "classes",
          "syllabus",
          "planned",
          "taught",
          "assigned",
          "examined",
          "gaps"
        ],
        "additionalProperties": false
      }
    },
    "byClass": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "unit": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
              },
              "name": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120
              },
              "kind": {
                "type": "string",
                "enum": [
                  "school",
                  "section",
                  "department",
                  "other",
                  "class"
                ]
              },
              "code": {
                "type": "string"
              }
            },
            "required": [
              "id",
              "name",
              "kind"
            ],
            "additionalProperties": false
          },
          "classes": {
            "type": "integer",
            "minimum": 0
          },
          "syllabus": {
            "type": "integer",
            "minimum": 0
          },
          "planned": {
            "type": "integer",
            "minimum": 0
          },
          "taught": {
            "type": "integer",
            "minimum": 0
          },
          "assigned": {
            "type": "integer",
            "minimum": 0
          },
          "examined": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "unit",
          "classes",
          "syllabus",
          "planned",
          "taught",
          "assigned",
          "examined"
        ],
        "additionalProperties": false
      }
    },
    "all": {
      "type": "object",
      "properties": {
        "n": {
          "type": "integer",
          "minimum": 0
        },
        "counted": {
          "type": "integer",
          "minimum": 0
        },
        "mastered": {
          "type": "integer",
          "minimum": 0
        },
        "developing": {
          "type": "integer",
          "minimum": 0
        },
        "notYet": {
          "type": "integer",
          "minimum": 0
        },
        "shares": {
          "type": "object",
          "properties": {
            "mastered": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            },
            "developing": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            },
            "notYet": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            }
          },
          "required": [
            "mastered",
            "developing",
            "notYet"
          ],
          "additionalProperties": false
        },
        "fromExams": {
          "type": "integer",
          "minimum": 0
        },
        "fromPractice": {
          "type": "integer",
          "minimum": 0
        },
        "hidden": {
          "type": "string",
          "enum": [
            "few_learners",
            "one_teacher",
            "differencing"
          ]
        }
      },
      "additionalProperties": false
    },
    "units": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "kind": {
            "type": "string",
            "enum": [
              "school",
              "section",
              "department",
              "other",
              "class"
            ]
          },
          "code": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "name",
          "kind"
        ],
        "additionalProperties": false
      }
    },
    "columns": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$"
          },
          "frameworkId": {
            "type": "string",
            "pattern": "^fw_[A-Za-z0-9_-]{6,64}$"
          },
          "text": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "id",
          "text"
        ],
        "additionalProperties": false
      }
    },
    "cells": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "outcomeId": {
            "type": "string",
            "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
          },
          "classes": {
            "type": "integer",
            "minimum": 0
          },
          "taught": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "mastered": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "n": {
            "type": "integer",
            "minimum": 0
          },
          "hidden": {
            "type": "string",
            "enum": [
              "few_learners",
              "one_teacher",
              "differencing"
            ]
          }
        },
        "required": [
          "unitId",
          "outcomeId",
          "classes",
          "taught"
        ],
        "additionalProperties": false
      }
    },
    "series": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "outcomeId": {
            "type": "string"
          },
          "n": {
            "type": "integer",
            "minimum": 0
          },
          "counted": {
            "type": "integer",
            "minimum": 0
          },
          "hidden": {
            "type": "string",
            "enum": [
              "few_learners",
              "one_teacher",
              "differencing"
            ]
          },
          "weeks": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "week": {
                  "type": "integer",
                  "minimum": 1
                },
                "from": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                },
                "mastered": {
                  "type": "integer",
                  "minimum": 0
                },
                "developing": {
                  "type": "integer",
                  "minimum": 0
                },
                "notYet": {
                  "type": "integer",
                  "minimum": 0
                },
                "none": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "week",
                "from",
                "mastered",
                "developing",
                "notYet",
                "none"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "outcomeId",
          "weeks"
        ],
        "additionalProperties": false
      }
    },
    "misconceptions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string",
            "pattern": "^[a-z0-9][a-z0-9_.-]{0,39}$"
          },
          "classes": {
            "type": "integer",
            "minimum": 0
          },
          "ofClasses": {
            "type": "integer",
            "minimum": 0
          },
          "counted": {
            "type": "integer",
            "minimum": 0
          },
          "seen": {
            "type": "integer",
            "minimum": 0
          },
          "still": {
            "type": "integer",
            "minimum": 0
          },
          "stillShare": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "stillFew": {
            "type": "boolean",
            "description": "fewer than five still show it: no count is given (review S2-R2-09)"
          },
          "hidden": {
            "type": "string",
            "enum": [
              "few_learners",
              "one_teacher",
              "differencing"
            ]
          }
        },
        "required": [
          "code"
        ],
        "additionalProperties": false
      }
    },
    "policies": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "policy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "weeks": {
            "type": "integer",
            "minimum": 1
          },
          "startBp": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "endBp": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "change": {
            "type": "integer",
            "minimum": -10000,
            "maximum": 10000
          },
          "hidden": {
            "type": "string",
            "enum": [
              "few_learners",
              "one_teacher",
              "differencing"
            ]
          }
        },
        "required": [
          "policy",
          "from",
          "weeks"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "pattern": "^lo_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "view",
    "unit",
    "pending"
  ],
  "additionalProperties": false
}
```

Example (admin): The school’s goal coverage table

```json
{"tenantId":"tn_abc123"}
```

Example (admin): A department’s heat map

```json
{"tenantId":"tn_abc123","unitId":"ou_maths01","view":"heatmap"}
```

Example (admin): One outcome over the term

```json
{"tenantId":"tn_abc123","unitId":"ou_maths01","view":"trend","outcomeId":"lo_fracs001"}
```

Example (admin): The misconceptions that persist

```json
{"tenantId":"tn_abc123","view":"misconceptions"}
```

Example (admin): The policies in force and the change while each was

```json
{"tenantId":"tn_abc123","view":"policies"}
```

## `report.get_teacher_workload`

The staff’s workload as a fact sheet for a unit’s subtree (absent: the whole school) and a term: per person, the classes they teach there, minutes taught and still to teach (the timetable’s meetings), exam responses waiting for their mark, office hours a week and their bookings — listed by person, never ranked, never beside their learners’ results. A manager, or a role allowing unit.manage in the unit or above; a member of the staff reads their own row (personId: themselves).

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-teacher-workload` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "termId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "fresh": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "termId"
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
        "kind": {
          "enum": [
            "attendance",
            "results",
            "homework",
            "exams",
            "workload",
            "programme_learning"
          ]
        },
        "unitId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "to": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "minGroup": {
          "type": "integer",
          "minimum": 1
        },
        "over": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$",
          "description": "the top of the tree the suppression was worked out over (null: the whole school), the same for every scope under it"
        },
        "columns": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "key": {
                "type": "string",
                "maxLength": 40
              },
              "unit": {
                "enum": [
                  "count",
                  "bp",
                  "minutes",
                  "day"
                ]
              },
              "learners": {
                "type": "boolean"
              }
            },
            "required": [
              "key",
              "unit",
              "learners"
            ],
            "additionalProperties": false
          }
        },
        "rows": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "level": {
                "enum": [
                  "school",
                  "unit",
                  "class",
                  "staff"
                ]
              },
              "id": {
                "type": [
                  "string",
                  "null"
                ],
                "minLength": 1,
                "maxLength": 200
              },
              "parentId": {
                "type": [
                  "string",
                  "null"
                ],
                "minLength": 1,
                "maxLength": 200
              },
              "label": {
                "type": "string",
                "maxLength": 200
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              },
              "cells": {
                "type": "object",
                "additionalProperties": {
                  "description": "an integer, a day (YYYY-MM-DD) or null"
                }
              },
              "suppressed": {
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 40
                }
              },
              "hidden": {
                "enum": [
                  "few_learners",
                  "one_teacher",
                  "differencing"
                ]
              },
              "distribution": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "from": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "to": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "count": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "from",
                    "to",
                    "count"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "level",
              "id",
              "parentId",
              "label",
              "learners",
              "cells",
              "suppressed"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "kind",
        "unitId",
        "termId",
        "from",
        "to",
        "minGroup",
        "columns",
        "rows"
      ],
      "additionalProperties": false
    },
    "snapshot": {
      "type": [
        "object",
        "null"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
        },
        "refreshedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "refreshedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "refreshedBy",
        "refreshedAt"
      ],
      "additionalProperties": false
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "report",
    "snapshot"
  ],
  "additionalProperties": false
}
```

Example (admin): The staff this term

```json
{"tenantId":"tn_abc123","termId":"cp_term0001"}
```

Example (teacher): My own sheet

```json
{"tenantId":"tn_abc123","termId":"cp_term0001","personId":"u_me"}
```

## `report.list_evaluation_comments`

Free text waiting for review, for a manager or whoever may manage the class’s unit — never a teacher of that course. A person reads them (never an agent).

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/list-evaluation-comments` |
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
    "evaluationId": {
      "type": "string",
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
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
    "comments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^evc_[A-Za-z0-9_-]{6,64}$"
          },
          "evaluationId": {
            "type": "string",
            "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "questionId": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "body": {
            "type": "string",
            "maxLength": 2000
          }
        },
        "required": [
          "id",
          "evaluationId",
          "classId",
          "questionId",
          "body"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "comments"
  ],
  "additionalProperties": false
}
```

Example (admin): To review

```json
{"tenantId":"tn_abc123"}
```

## `report.list_evaluation_forms`

The school’s questionnaires, for its staff.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/list-evaluation-forms` |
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
    "forms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": [
              "string",
              "null"
            ],
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "maxLength": 120
          },
          "questions": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^q[0-9]{1,3}$"
                },
                "kind": {
                  "enum": [
                    "likert",
                    "choice",
                    "text"
                  ]
                },
                "prompt": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 400
                },
                "options": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 120
                  },
                  "maxItems": 10
                },
                "multiple": {
                  "type": "boolean"
                },
                "required": {
                  "type": "boolean"
                }
              },
              "required": [
                "id",
                "kind",
                "prompt",
                "options",
                "multiple",
                "required"
              ],
              "additionalProperties": false
            }
          },
          "status": {
            "enum": [
              "active",
              "retired"
            ]
          },
          "updatedAt": {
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
          "unitId",
          "title",
          "questions",
          "status",
          "updatedAt",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "forms"
  ],
  "additionalProperties": false
}
```

Example (admin): Our questionnaires

```json
{"tenantId":"tn_abc123"}
```

## `report.list_evaluations`

Evaluations: for a learner, those of their classes that opened, with whether they answered (done); for the staff, those of the classes they teach, oversee or run, with how many answered — never who.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/list-evaluations` |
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
    "toAnswer": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
          },
          "formId": {
            "type": "string",
            "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "maxLength": 120
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "opensAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "closesAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "state": {
            "enum": [
              "scheduled",
              "open",
              "closed"
            ]
          },
          "answered": {
            "type": "integer",
            "minimum": 0
          },
          "teacherIds": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "done": {
            "type": "boolean"
          },
          "questions": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^q[0-9]{1,3}$"
                },
                "kind": {
                  "enum": [
                    "likert",
                    "choice",
                    "text"
                  ]
                },
                "prompt": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 400
                },
                "options": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 120
                  },
                  "maxItems": 10
                },
                "multiple": {
                  "type": "boolean"
                },
                "required": {
                  "type": "boolean"
                }
              },
              "required": [
                "id",
                "kind",
                "prompt",
                "options",
                "multiple",
                "required"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "formId",
          "title",
          "classId",
          "opensAt",
          "closesAt",
          "state"
        ],
        "additionalProperties": false
      }
    },
    "staff": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
          },
          "formId": {
            "type": "string",
            "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "maxLength": 120
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "opensAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "closesAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "state": {
            "enum": [
              "scheduled",
              "open",
              "closed"
            ]
          },
          "answered": {
            "type": "integer",
            "minimum": 0
          },
          "teacherIds": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "done": {
            "type": "boolean"
          },
          "questions": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^q[0-9]{1,3}$"
                },
                "kind": {
                  "enum": [
                    "likert",
                    "choice",
                    "text"
                  ]
                },
                "prompt": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 400
                },
                "options": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 120
                  },
                  "maxItems": 10
                },
                "multiple": {
                  "type": "boolean"
                },
                "required": {
                  "type": "boolean"
                }
              },
              "required": [
                "id",
                "kind",
                "prompt",
                "options",
                "multiple",
                "required"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "formId",
          "title",
          "classId",
          "opensAt",
          "closesAt",
          "state"
        ],
        "additionalProperties": false
      }
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "toAnswer",
    "staff",
    "at"
  ],
  "additionalProperties": false
}
```

Example (learner): What I can answer

```json
{"tenantId":"tn_abc123"}
```

## `report.list_qa_exports`

The history of quality-assurance packs, newest first (of one programme when given): what each was made of (template, programme, terms, as-of day), how many fields, its checksum (the manifest’s sha-256), who and when. The institution’s managers.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/list-qa-exports` |
| MCP | `noema_report_list_qa_exports` |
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
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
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
    "exports": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^xp_[A-Za-z0-9_-]{6,64}$"
          },
          "templateId": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$"
          },
          "programmeId": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "termIds": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "asOf": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "fields": {
            "type": "integer",
            "minimum": 0
          },
          "checksum": {
            "type": "string",
            "pattern": "^[0-9a-f]{64}$"
          },
          "requestedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "requestedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "templateId",
          "programmeId",
          "termIds",
          "asOf",
          "fields",
          "checksum",
          "requestedBy",
          "requestedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "exports"
  ],
  "additionalProperties": false
}
```

Example (admin): Our packs

```json
{"tenantId":"tn_abc123","programmeId":"pg_phys0001"}
```

## `report.list_qa_templates`

The quality-assurance templates the institution can export to — each a plugin (ESG 2015, the Greek HAHE’s for an undergraduate programme; a deployment may add more): the standard it follows, its sections in its own words, and every field with the measure it holds and where that comes from (its source), whether it is about learners (suppressed below five) and whether the standard requires it. With the sources available in the tenant (a source whose feature is switched off gives gaps).

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/list-qa-templates` |
| MCP | `noema_report_list_qa_templates` |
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
    "templates": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$"
          },
          "version": {
            "type": "string",
            "maxLength": 20
          },
          "standard": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "maxLength": 60
              },
              "version": {
                "type": "string",
                "maxLength": 40
              },
              "url": {
                "type": "string",
                "maxLength": 400
              }
            },
            "required": [
              "name",
              "version",
              "url"
            ],
            "additionalProperties": false
          },
          "title": {
            "type": "object",
            "additionalProperties": {
              "type": "string",
              "maxLength": 300
            },
            "description": "words per locale (en always)"
          },
          "locales": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 12
            }
          },
          "sections": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,15}$"
                },
                "title": {
                  "type": "object",
                  "additionalProperties": {
                    "type": "string",
                    "maxLength": 300
                  },
                  "description": "words per locale (en always)"
                }
              },
              "required": [
                "id",
                "title"
              ],
              "additionalProperties": false
            }
          },
          "fields": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9_.]{0,63}$"
                },
                "section": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,15}$"
                },
                "measure": {
                  "enum": [
                    "ects_required",
                    "max_term_ects",
                    "courses_compulsory",
                    "courses_elective",
                    "ects_compulsory",
                    "ects_elective",
                    "learners_active",
                    "learners_admitted",
                    "learners_left",
                    "sections_offered",
                    "course_registrations",
                    "course_completion_rate",
                    "ects_earned_per_learner",
                    "final_grades",
                    "pass_rate",
                    "grade_mean",
                    "grade_distribution",
                    "lessons_held",
                    "attendance_rate",
                    "teaching_staff",
                    "learners_per_teacher",
                    "evaluations_held",
                    "evaluations_shown",
                    "evaluation_answers",
                    "evaluation_likert_mean",
                    "graduates",
                    "time_to_degree_months",
                    "graduation_rule_published",
                    "graduation_rule_versions",
                    "manual"
                  ]
                },
                "source": {
                  "enum": [
                    "programme.structure",
                    "programme.cohort",
                    "programme.registrations",
                    "report.results",
                    "report.attendance",
                    "staff.teaching",
                    "evaluation.results",
                    "graduation.graduates",
                    "graduation.rules",
                    "manual"
                  ]
                },
                "unit": {
                  "enum": [
                    "count",
                    "bp",
                    "ects",
                    "months",
                    "ratio_x100",
                    "likert_x100",
                    "flag",
                    "bins",
                    "text"
                  ]
                },
                "learners": {
                  "type": "boolean"
                },
                "required": {
                  "type": "boolean"
                }
              },
              "required": [
                "key",
                "section",
                "measure",
                "source",
                "unit",
                "learners",
                "required"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "version",
          "standard",
          "title",
          "locales",
          "sections",
          "fields"
        ],
        "additionalProperties": false
      }
    },
    "sources": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "source": {
            "enum": [
              "programme.structure",
              "programme.cohort",
              "programme.registrations",
              "report.results",
              "report.attendance",
              "staff.teaching",
              "evaluation.results",
              "graduation.graduates",
              "graduation.rules",
              "manual"
            ]
          },
          "available": {
            "type": "boolean"
          }
        },
        "required": [
          "source",
          "available"
        ],
        "additionalProperties": false
      }
    },
    "minGroup": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "templates",
    "sources",
    "minGroup"
  ],
  "additionalProperties": false
}
```

Example (admin): Which templates?

```json
{"tenantId":"tn_abc123"}
```

## `report.moderate_evaluation_comment`

Approve a free-text answer (the course’s teachers then read it with the results) or reject it (nobody else reads it). Once; a person, never a teacher of that course.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/moderate-evaluation-comment` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `EvaluationCommentModerated` |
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
    "commentId": {
      "type": "string",
      "pattern": "^evc_[A-Za-z0-9_-]{6,64}$"
    },
    "decision": {
      "enum": [
        "approve",
        "reject"
      ]
    }
  },
  "required": [
    "tenantId",
    "commentId",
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
    "id": {
      "type": "string",
      "pattern": "^evc_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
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

Example (admin): Approve

```json
{"tenantId":"tn_abc123","commentId":"evc_abc12345","decision":"approve"}
```

## `report.open_evaluation`

Open a questionnaire for a class for a window (from opensAt, default now, to closesAt; at most 60 days): its learners answer it anonymously; the class’s teachers then are whose course it evaluates. A manager, or whoever may manage the class’s unit.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/open-evaluation` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `EvaluationOpened` |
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
    "formId": {
      "type": "string",
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "opensAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "closesAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "formId",
    "classId",
    "closesAt"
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
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    },
    "formId": {
      "type": "string",
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "maxLength": 120
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "opensAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "closesAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "state": {
      "enum": [
        "scheduled",
        "open",
        "closed"
      ]
    },
    "answered": {
      "type": "integer",
      "minimum": 0
    },
    "teacherIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      }
    },
    "done": {
      "type": "boolean"
    },
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "kind": {
            "enum": [
              "likert",
              "choice",
              "text"
            ]
          },
          "prompt": {
            "type": "string",
            "minLength": 1,
            "maxLength": 400
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "maxItems": 10
          },
          "multiple": {
            "type": "boolean"
          },
          "required": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "kind",
          "prompt",
          "options",
          "multiple",
          "required"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "id",
    "formId",
    "title",
    "classId",
    "opensAt",
    "closesAt",
    "state"
  ],
  "additionalProperties": false
}
```

Example (admin): Open for two weeks

```json
{"tenantId":"tn_abc123","formId":"evf_abc12345","classId":"cl_abc123","closesAt":"2027-02-15T18:00:00Z"}
```

## `report.preview_qa_pack`

The pack a template gives for a programme, its terms and an as-of day, without keeping it: every field with its value, suppressed (about fewer than five learners: no number, marked min_group) or a gap (no_data, switched_off, manual), the gap check in the manifest and the checksum the export will have on the same data. Nothing after the as-of day counts; the as-of day may not be in the future. The institution’s managers (who read every source whole, so a pack is the same whoever of them makes it).

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/preview-qa-pack` |
| MCP | `noema_report_preview_qa_pack` |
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
    "templateId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$"
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "termIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 12
    },
    "asOf": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    }
  },
  "required": [
    "tenantId",
    "templateId",
    "programmeId",
    "termIds",
    "asOf"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "checksum": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "manifest": {
      "type": "object",
      "properties": {
        "format": {
          "enum": [
            "noema.qa-pack.v1"
          ]
        },
        "template": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$"
            },
            "version": {
              "type": "string",
              "maxLength": 20
            },
            "standard": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string",
                  "maxLength": 60
                },
                "version": {
                  "type": "string",
                  "maxLength": 40
                },
                "url": {
                  "type": "string",
                  "maxLength": 400
                }
              },
              "required": [
                "name",
                "version",
                "url"
              ],
              "additionalProperties": false
            }
          },
          "required": [
            "id",
            "version",
            "standard"
          ],
          "additionalProperties": false
        },
        "scope": {
          "type": "object",
          "properties": {
            "tenantId": {
              "type": "string",
              "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
            },
            "programmeId": {
              "type": "string",
              "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
            },
            "programmeCode": {
              "type": "string",
              "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$"
            },
            "unitId": {
              "type": [
                "string",
                "null"
              ],
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "termIds": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
              }
            },
            "from": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "asOf": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            },
            "until": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            },
            "timeZone": {
              "type": "string",
              "maxLength": 64
            }
          },
          "required": [
            "tenantId",
            "programmeId",
            "programmeCode",
            "unitId",
            "termIds",
            "from",
            "asOf",
            "until",
            "timeZone"
          ],
          "additionalProperties": false
        },
        "minGroup": {
          "type": "integer",
          "minimum": 1
        },
        "counts": {
          "type": "object",
          "properties": {
            "fields": {
              "type": "integer",
              "minimum": 0
            },
            "ok": {
              "type": "integer",
              "minimum": 0
            },
            "suppressed": {
              "type": "integer",
              "minimum": 0
            },
            "gaps": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "fields",
            "ok",
            "suppressed",
            "gaps"
          ],
          "additionalProperties": false
        },
        "gaps": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "key": {
                "type": "string",
                "pattern": "^[a-z][a-z0-9_.]{0,63}$"
              },
              "section": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,15}$"
              },
              "source": {
                "enum": [
                  "programme.structure",
                  "programme.cohort",
                  "programme.registrations",
                  "report.results",
                  "report.attendance",
                  "staff.teaching",
                  "evaluation.results",
                  "graduation.graduates",
                  "graduation.rules",
                  "manual"
                ]
              },
              "required": {
                "type": "boolean"
              },
              "reason": {
                "enum": [
                  "no_data",
                  "switched_off",
                  "manual",
                  "min_group"
                ]
              }
            },
            "required": [
              "key",
              "section",
              "source",
              "required",
              "reason"
            ],
            "additionalProperties": false
          }
        },
        "files": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string",
                "maxLength": 60
              },
              "mediaType": {
                "enum": [
                  "application/json",
                  "text/csv"
                ]
              },
              "bytes": {
                "type": "integer",
                "minimum": 0
              },
              "sha256": {
                "type": "string",
                "pattern": "^[0-9a-f]{64}$"
              }
            },
            "required": [
              "name",
              "mediaType",
              "bytes",
              "sha256"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "format",
        "template",
        "scope",
        "minGroup",
        "counts",
        "gaps",
        "files"
      ],
      "additionalProperties": false
    },
    "fields": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_.]{0,63}$"
          },
          "section": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,15}$"
          },
          "measure": {
            "enum": [
              "ects_required",
              "max_term_ects",
              "courses_compulsory",
              "courses_elective",
              "ects_compulsory",
              "ects_elective",
              "learners_active",
              "learners_admitted",
              "learners_left",
              "sections_offered",
              "course_registrations",
              "course_completion_rate",
              "ects_earned_per_learner",
              "final_grades",
              "pass_rate",
              "grade_mean",
              "grade_distribution",
              "lessons_held",
              "attendance_rate",
              "teaching_staff",
              "learners_per_teacher",
              "evaluations_held",
              "evaluations_shown",
              "evaluation_answers",
              "evaluation_likert_mean",
              "graduates",
              "time_to_degree_months",
              "graduation_rule_published",
              "graduation_rule_versions",
              "manual"
            ]
          },
          "source": {
            "enum": [
              "programme.structure",
              "programme.cohort",
              "programme.registrations",
              "report.results",
              "report.attendance",
              "staff.teaching",
              "evaluation.results",
              "graduation.graduates",
              "graduation.rules",
              "manual"
            ]
          },
          "unit": {
            "enum": [
              "count",
              "bp",
              "ects",
              "months",
              "ratio_x100",
              "likert_x100",
              "flag",
              "bins",
              "text"
            ]
          },
          "learners": {
            "type": "boolean"
          },
          "required": {
            "type": "boolean"
          },
          "status": {
            "enum": [
              "ok",
              "suppressed",
              "gap"
            ]
          },
          "reason": {
            "enum": [
              "no_data",
              "switched_off",
              "manual",
              "min_group",
              null
            ]
          },
          "value": {
            "type": [
              "number",
              "null"
            ],
            "description": "null unless status ok; a flag is 1 or 0; null for a distribution (see bins)"
          },
          "bins": {
            "type": [
              "array",
              "null"
            ],
            "items": {
              "type": "object",
              "properties": {
                "from": {
                  "type": "integer",
                  "minimum": 0
                },
                "to": {
                  "type": "integer",
                  "minimum": 0
                },
                "count": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "from",
                "to",
                "count"
              ],
              "additionalProperties": false
            },
            "description": "a distribution’s bins, small ones merged: null unless status ok and unit bins"
          }
        },
        "required": [
          "key",
          "section",
          "measure",
          "source",
          "unit",
          "learners",
          "required",
          "status",
          "reason",
          "value",
          "bins"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "checksum",
    "manifest",
    "fields"
  ],
  "additionalProperties": false
}
```

Example (admin): Check the gaps first

```json
{"tenantId":"tn_abc123","templateId":"hahe-programme@1","programmeId":"pg_phys0001","termIds":["cp_autumn26","cp_spring27"],"asOf":"2027-06-30"}
```

## `report.refresh`

Work a report out again and keep it (the read model), replacing the last of its kind, unit and term; the tabs and the exports then read it, so an export can be made again the same. Who may read the report.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/refresh` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `ReportRefreshed` |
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
    "termId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "attendance",
        "results",
        "homework",
        "exams",
        "workload",
        "programme_learning"
      ]
    }
  },
  "required": [
    "tenantId",
    "kind",
    "termId"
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
        "kind": {
          "enum": [
            "attendance",
            "results",
            "homework",
            "exams",
            "workload",
            "programme_learning"
          ]
        },
        "unitId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "termId": {
          "type": "string",
          "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "to": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "minGroup": {
          "type": "integer",
          "minimum": 1
        },
        "over": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$",
          "description": "the top of the tree the suppression was worked out over (null: the whole school), the same for every scope under it"
        },
        "columns": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "key": {
                "type": "string",
                "maxLength": 40
              },
              "unit": {
                "enum": [
                  "count",
                  "bp",
                  "minutes",
                  "day"
                ]
              },
              "learners": {
                "type": "boolean"
              }
            },
            "required": [
              "key",
              "unit",
              "learners"
            ],
            "additionalProperties": false
          }
        },
        "rows": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "level": {
                "enum": [
                  "school",
                  "unit",
                  "class",
                  "staff"
                ]
              },
              "id": {
                "type": [
                  "string",
                  "null"
                ],
                "minLength": 1,
                "maxLength": 200
              },
              "parentId": {
                "type": [
                  "string",
                  "null"
                ],
                "minLength": 1,
                "maxLength": 200
              },
              "label": {
                "type": "string",
                "maxLength": 200
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              },
              "cells": {
                "type": "object",
                "additionalProperties": {
                  "description": "an integer, a day (YYYY-MM-DD) or null"
                }
              },
              "suppressed": {
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 40
                }
              },
              "hidden": {
                "enum": [
                  "few_learners",
                  "one_teacher",
                  "differencing"
                ]
              },
              "distribution": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "from": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "to": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "count": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "from",
                    "to",
                    "count"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "level",
              "id",
              "parentId",
              "label",
              "learners",
              "cells",
              "suppressed"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "kind",
        "unitId",
        "termId",
        "from",
        "to",
        "minGroup",
        "columns",
        "rows"
      ],
      "additionalProperties": false
    },
    "snapshot": {
      "type": [
        "object",
        "null"
      ],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
        },
        "refreshedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "refreshedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "refreshedBy",
        "refreshedAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "report",
    "snapshot"
  ],
  "additionalProperties": false
}
```

Example (admin): Refresh attendance

```json
{"tenantId":"tn_abc123","kind":"attendance","termId":"cp_term0001"}
```

## `report.save_evaluation_form`

Write a questionnaire of the school (a manager) or of a unit (also whoever may manage it): Likert (1–5), choice (2–10 options, one or several) and free-text questions, 1 to 30. Without formId a new one (revision 0); with it, a change at its revision, or retire it. An evaluation already opened keeps the questions it opened with.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/save-evaluation-form` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `EvaluationFormSaved` |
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
    "formId": {
      "type": "string",
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "kind": {
            "enum": [
              "likert",
              "choice",
              "text"
            ]
          },
          "prompt": {
            "type": "string",
            "minLength": 1,
            "maxLength": 400
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "maxItems": 10
          },
          "multiple": {
            "type": "boolean"
          },
          "required": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "kind",
          "prompt",
          "options",
          "multiple",
          "required"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 30
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "title",
    "questions",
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
      "pattern": "^evf_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": [
        "string",
        "null"
      ],
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "maxLength": 120
    },
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^q[0-9]{1,3}$"
          },
          "kind": {
            "enum": [
              "likert",
              "choice",
              "text"
            ]
          },
          "prompt": {
            "type": "string",
            "minLength": 1,
            "maxLength": 400
          },
          "options": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "maxItems": 10
          },
          "multiple": {
            "type": "boolean"
          },
          "required": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "kind",
          "prompt",
          "options",
          "multiple",
          "required"
        ],
        "additionalProperties": false
      }
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    },
    "updatedAt": {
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
    "unitId",
    "title",
    "questions",
    "status",
    "updatedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): End of term

```json
{"tenantId":"tn_abc123","title":"End of term","questions":[{"id":"q1","kind":"likert","prompt":"The lessons were clear","options":[],"multiple":false,"required":true},{"id":"q2","kind":"text","prompt":"What would you change?","options":[],"multiple":false,"required":false}],"revision":0}
```

## `report.submit_evaluation`

Answer an open evaluation of one’s class, once, anonymously: the answer keeps no name, time or link to who answered (a separate ledger keeps only that one answered); free text goes to a person to review before the teacher reads it. A Likert answer is 1–5, a choice the index of an option (several: a list), free text up to 2000 characters. A learner themselves, never an agent.

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/submit-evaluation` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `EvaluationSubmitted` |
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
    "evaluationId": {
      "type": "string",
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    },
    "answers": {
      "type": "object",
      "additionalProperties": {
        "description": "a Likert point (1–5), an option’s index (0–9), a list of indexes or a text"
      }
    }
  },
  "required": [
    "tenantId",
    "evaluationId",
    "answers"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "evaluationId": {
      "type": "string",
      "pattern": "^ev_[A-Za-z0-9_-]{6,64}$"
    },
    "done": {
      "type": "boolean"
    }
  },
  "required": [
    "evaluationId",
    "done"
  ],
  "additionalProperties": false
}
```

Example (learner): My answers

```json
{"tenantId":"tn_abc123","evaluationId":"ev_abc12345","answers":{"q1":4,"q2":"More worked examples, please."}}
```

## `report.update_portfolio_piece`

Change a piece of your portfolio — its words, link, goals, date, who reads it, the star — or remove it with its comments (remove).

| | |
|---|---|
| Kind | command |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `POST /v1/report/update-portfolio-piece` |
| MCP | — |
| Scopes | `report:write` |
| Emits | `PortfolioPieceChanged` |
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
    "pieceId": {
      "type": "string",
      "pattern": "^pf_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "kind": {
      "enum": [
        "work",
        "exam",
        "project",
        "evidence"
      ]
    },
    "remove": {
      "type": "boolean"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "note": {
      "type": "string",
      "maxLength": 2000
    },
    "url": {
      "type": [
        "string",
        "null"
      ],
      "pattern": "^https://",
      "maxLength": 2000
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
    "visibility": {
      "enum": [
        "self",
        "school",
        "family"
      ]
    },
    "starred": {
      "type": "boolean"
    },
    "refId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "pieceId",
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
    "pieceId": {
      "type": "string",
      "pattern": "^pf_[A-Za-z0-9_-]{6,64}$"
    },
    "removed": {
      "type": "boolean"
    }
  },
  "additionalProperties": true
}
```

Example (learner): Show it to my family

```json
{"tenantId":"tn_abc123","pieceId":"pf_abc12345","revision":1,"visibility":"family"}
```
