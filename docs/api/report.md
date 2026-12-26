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

The school’s learning aggregates for a unit (default: the whole school), worked out by the worker once a day. view coverage (A, the default): per learning outcome, how many of the unit’s classes teach it (syllabus, lesson plans), set work on it (assignments) and examine it (exam blueprints), where the unit’s learners stand on it at the end of the window (mastered, developing, not yet: person-approved exam diagnoses first, else the answers learners share) and its gaps; with outcomeId, the classes one by one (coverage only). view heatmap (B): the unit and the units right below it × a page of outcomes, the share mastered and the share of classes teaching it. view trend (C): week by week over the term, every outcome together and, with outcomeId, one outcome, for one fixed group of learners. Counts only, never a learner; results never per class or teacher, in a fixed order (never ranked); a cell under 5 learners, of one teacher’s classes alone, or that would give a small group away by subtraction is held back with its reason. For the tenant’s managers and whoever’s role in the unit or above it allows learning.overview.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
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
        "trend"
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
        "trend"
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
