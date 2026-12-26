# assign

Generated from the operation registry. Do not edit.

## `assign.assign_peer_reviews`

Ask the learners who handed in work to review each other's: 1 to 5 reviews of each piece of handed-in work, in a shuffled ring, never of their own or their group's. Anonymous to the authors unless you say otherwise (you always see who wrote them). The reviewers are told. Once per assignment. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/assign-peer-reviews` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `PeerReviewsAssigned` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "perWork": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    },
    "anonymous": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "perWork"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "reviews": {
      "type": "integer",
      "minimum": 0
    },
    "perWork": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    },
    "anonymous": {
      "type": "boolean"
    }
  },
  "required": [
    "assignmentId",
    "reviews",
    "perWork",
    "anonymous"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two reviews each, anonymous

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","perWork":2}
```

## `assign.cancel_oral_check`

Call off an open oral check (flagged or scheduled). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/cancel-oral-check` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `OralCheckCancelled` |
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
    "oralCheckId": {
      "type": "string",
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "oralCheckId"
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
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "state": {
      "enum": [
        "flagged",
        "scheduled",
        "done",
        "cancelled"
      ]
    },
    "reason": {
      "type": "string",
      "maxLength": 1000
    },
    "requestedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "requestedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "scheduledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 5,
      "maximum": 30
    },
    "place": {
      "type": "string",
      "maxLength": 120
    },
    "notes": {
      "type": "string",
      "maxLength": 4000
    },
    "outcome": {
      "enum": [
        "explained",
        "partly",
        "not_explained"
      ]
    },
    "outcomeReason": {
      "type": "string",
      "maxLength": 1000
    },
    "recordedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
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
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "state",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Not needed

```json
{"tenantId":"tn_abc123","oralCheckId":"oc_abc123"}
```

## `assign.check_workload`

Before publishing: what a piece of work does to the homework load of each learner it goes to, across all their classes — on their own due day and in its week, with their limits — and every learner and day it takes over a limit. Over a limit, assign.publish takes acknowledgeOverLimit: true. A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/check-workload` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "timeZone": {
      "type": "string"
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "unestimated": {
      "type": "boolean"
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "weighed": {
      "type": "integer",
      "minimum": 0
    },
    "overLimit": {
      "type": "boolean"
    },
    "learnersOver": {
      "type": "integer",
      "minimum": 0
    },
    "days": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
      }
    },
    "measures": {
      "type": "array",
      "items": {
        "enum": [
          "minutesPerDay",
          "minutesPerWeek",
          "testsPerDay",
          "testsPerWeek"
        ]
      }
    },
    "conflicts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "measure": {
            "enum": [
              "minutesPerDay",
              "minutesPerWeek",
              "testsPerDay",
              "testsPerWeek"
            ]
          },
          "value": {
            "type": "integer",
            "minimum": 0
          },
          "limit": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "learnerId",
          "day",
          "measure",
          "value",
          "limit"
        ],
        "additionalProperties": false
      },
      "maxItems": 500
    },
    "conflictCount": {
      "type": "integer",
      "minimum": 0
    },
    "needsAcknowledgement": {
      "type": "boolean"
    }
  },
  "required": [
    "assignmentId",
    "timeZone",
    "workKind",
    "weighed",
    "overLimit",
    "learnersOver",
    "days",
    "measures",
    "conflicts",
    "conflictCount"
  ],
  "additionalProperties": false
}
```

Example (teacher): Is Friday too much?

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.clear_load_limits`

Take a unit’s limits of one scope away (what is above it holds again). The same people as assign.set_load_limits.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/clear-load-limits` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `LoadLimitsCleared` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "scope": {
      "enum": [
        "school",
        "unit"
      ]
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "scope"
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
    "own": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "scope": {
            "enum": [
              "school",
              "unit"
            ]
          },
          "limits": {
            "type": "object",
            "properties": {
              "minutesPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1440
              },
              "minutesPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10080
              },
              "testsPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 20
              },
              "testsPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 50
              }
            },
            "additionalProperties": false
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
          "scope",
          "limits",
          "setBy",
          "setAt"
        ],
        "additionalProperties": false
      }
    },
    "above": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "scope": {
            "enum": [
              "school",
              "unit"
            ]
          },
          "limits": {
            "type": "object",
            "properties": {
              "minutesPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1440
              },
              "minutesPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10080
              },
              "testsPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 20
              },
              "testsPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 50
              }
            },
            "additionalProperties": false
          }
        },
        "required": [
          "unitId",
          "scope",
          "limits"
        ],
        "additionalProperties": false
      }
    },
    "effective": {
      "type": "object",
      "properties": {
        "minutesPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1440
        },
        "minutesPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10080
        },
        "testsPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 20
        },
        "testsPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 50
        }
      },
      "additionalProperties": false
    },
    "from": {
      "type": "object",
      "properties": {
        "minutesPerDay": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "minutesPerWeek": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "testsPerDay": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "testsPerWeek": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "own",
    "above",
    "effective",
    "from"
  ],
  "additionalProperties": false
}
```

Example (admin): Back to the school’s

```json
{"tenantId":"tn_abc123","unitId":"ou_2bclass1","scope":"unit"}
```

## `assign.comment_inline`

A comment in a learner’s work, anchored to a stretch of its text (characters start to end), a region of a photo or a page (fractions of its width and height), or a moment of a recording; on the version handed in last, or an earlier one named. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/comment-inline` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `InlineCommentAdded` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "anchor": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "text",
            "region",
            "time"
          ]
        },
        "start": {
          "type": "integer",
          "minimum": 0
        },
        "end": {
          "type": "integer",
          "minimum": 1
        },
        "partId": {
          "type": "string",
          "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
        },
        "page": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "x": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "y": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "w": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "h": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "startMs": {
          "type": "integer",
          "minimum": 0
        },
        "endMs": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "body": {
      "type": "string",
      "minLength": 1,
      "maxLength": 5000
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "learnerId",
    "anchor",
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
      "type": "string",
      "pattern": "^cm_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "anchor": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "text",
            "region",
            "time"
          ]
        },
        "start": {
          "type": "integer",
          "minimum": 0
        },
        "end": {
          "type": "integer",
          "minimum": 1
        },
        "partId": {
          "type": "string",
          "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
        },
        "page": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "x": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "y": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "w": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "h": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "startMs": {
          "type": "integer",
          "minimum": 0
        },
        "endMs": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "body": {
      "type": "string"
    },
    "by": {
      "type": "string"
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20
    }
  },
  "required": [
    "id",
    "submissionId",
    "anchor",
    "body",
    "by",
    "at",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): On the second line of a photo

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana","anchor":{"kind":"region","partId":"sp_abc123","page":null,"x":0.1,"y":0.2,"w":0.6,"h":0.08},"body":"The sign flips here."}
```

## `assign.create_from_bank`

A draft assignment for a class from items of a bank, to the whole class or some of its learners, due at a time. A teacher of the class or a manager; publish it with assign.publish.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/create-from-bank` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentCreated` |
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 500
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "items": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "classId",
    "title",
    "dueAt",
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
    "id": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Five questions for two learners

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Catch-up set","items":["bank:q1","bank:q2","bank:q3","bank:q4","bank:q5"],"learners":["u_ana","u_ben"],"dueAt":"2027-01-20T18:00:00Z","latePolicy":{"kind":"penalty","perDay":10,"max":50}}
```

## `assign.create_from_pack`

A draft assignment for a class from a study pack: the whole pack, a chapter, a section of it or chosen exercises; to the whole class or some of its learners, due at a time, with a late policy (accept by default). A teacher of the class or a manager; publish it with assign.publish.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/create-from-pack` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentCreated` |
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 500
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "packId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "chapter": {
      "type": "integer",
      "minimum": 1,
      "maximum": 999
    },
    "section": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.-]{1,80}$"
    },
    "exercises": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "classId",
    "title",
    "dueAt",
    "packId"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Chapter 3 for Friday

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Newton’s laws: practice","packId":"phys-mechanics","chapter":3,"dueAt":"2027-01-15T18:00:00Z"}
```

## `assign.draft_from_lesson`

Claude drafts an assignment for a class from a lesson of a study pack (its chapter, a section of it, chosen exercises) with instructions it wrote. It stays a draft and waits in the oversight queue: only a teacher of the class or a manager publishes it (assign.publish), which approves it; Claude cannot. Run as a teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/draft-from-lesson` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentDrafted` |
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 500
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "packId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "chapter": {
      "type": "integer",
      "minimum": 1,
      "maximum": 999
    },
    "section": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.-]{1,80}$"
    },
    "exercises": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "tenantId",
    "classId",
    "title",
    "dueAt",
    "packId",
    "chapter"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (agent): Homework from today’s lesson

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Practice: Newton’s second law","instructions":"Work through the five exercises; show each step.","packId":"phys-mechanics","chapter":3,"exercises":["e3.1","e3.4","e3.7","e3.9","e3.12"],"dueAt":"2027-01-15T18:00:00Z"}
```

## `assign.form_groups`

Form an assignment's groups of the learners it is for: by hand (each learner in one group, 1 to 10 a group, a name if you like) or at random of about a size. A group hands in one submission, which every member reads, and its grade goes to every member; learners in no group work on their own. Forming them again replaces them, an empty list ends group work, until work on it has started. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/form-groups` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `GroupsFormed` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          },
          "members": {
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "minItems": 1,
            "maxItems": 10
          }
        },
        "required": [
          "members"
        ],
        "additionalProperties": false
      },
      "maxItems": 250
    },
    "size": {
      "type": "integer",
      "minimum": 1,
      "maximum": 10
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
          },
          "number": {
            "type": "integer",
            "minimum": 1,
            "maximum": 250
          },
          "name": {
            "type": "string"
          },
          "members": {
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
          "members"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "assignmentId",
    "groups"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two by hand

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","groups":[{"name":"Lab A","members":["u_ana","u_ben"]},{"members":["u_cleo","u_dan","u_eve"]}]}
```

Example (teacher): At random, in threes

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","size":3}
```

## `assign.get_class_load`

A class’s load calendar: for each of its learners, the days of a span (1 to 42) with work due across all their classes — minutes, tests, pieces not estimated, the limits it goes over and each piece (another class’s by its class, minutes and kind only) — their weeks and their limits. Its teachers, the managers, and whoever may see the learners of its unit.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-class-load` |
| MCP | — |
| Scopes | `assign:read` |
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
    "days": {
      "type": "integer",
      "minimum": 1,
      "maximum": 42
    }
  },
  "required": [
    "tenantId",
    "classId",
    "from",
    "days"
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "dayCount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 42
    },
    "timeZone": {
      "type": "string"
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
          "limits": {
            "type": "object",
            "properties": {
              "minutesPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1440
              },
              "minutesPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10080
              },
              "testsPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 20
              },
              "testsPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 50
              }
            },
            "additionalProperties": false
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
                "minutes": {
                  "type": "integer",
                  "minimum": 0
                },
                "tests": {
                  "type": "integer",
                  "minimum": 0
                },
                "unestimated": {
                  "type": "integer",
                  "minimum": 1
                },
                "over": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "minutesPerDay",
                      "minutesPerWeek",
                      "testsPerDay",
                      "testsPerWeek"
                    ]
                  }
                },
                "items": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "classId": {
                        "type": "string",
                        "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                      },
                      "minutes": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 600
                      },
                      "kind": {
                        "enum": [
                          "homework",
                          "test"
                        ]
                      },
                      "assignmentId": {
                        "type": "string",
                        "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
                      },
                      "title": {
                        "type": "string"
                      }
                    },
                    "required": [
                      "classId",
                      "kind"
                    ],
                    "additionalProperties": false
                  }
                }
              },
              "required": [
                "day",
                "minutes",
                "tests",
                "over",
                "items"
              ],
              "additionalProperties": false
            }
          },
          "weeks": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "week": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                },
                "minutes": {
                  "type": "integer",
                  "minimum": 0
                },
                "tests": {
                  "type": "integer",
                  "minimum": 0
                },
                "over": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "minutesPerDay",
                      "minutesPerWeek",
                      "testsPerDay",
                      "testsPerWeek"
                    ]
                  }
                }
              },
              "required": [
                "week",
                "minutes",
                "tests",
                "over"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "limits",
          "days",
          "weeks"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "classId",
    "from",
    "dayCount",
    "timeZone",
    "learners"
  ],
  "additionalProperties": false
}
```

Example (teacher): This week

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","from":"2027-01-11","days":7}
```

## `assign.get_due_for`

What a learner has to hand in, in the tenant, the soonest due first: published assignments addressed to them in classes they are in, with their own due time, items and phase (closed ones only with includeClosed). The learner themselves; a teacher for the classes they run; a manager. Work due more than 60 days ago is left out, as on the pending-work board; with includeClosed, the 500 newest.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-due-for` |
| MCP | `noema_assign_get_due_for` |
| Scopes | `assign:read` |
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
    "includeClosed": {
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
    "assignments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
            "maxLength": 200
          },
          "instructions": {
            "type": "string",
            "maxLength": 10000
          },
          "source": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "pack",
                  "bank"
                ]
              },
              "packId": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "chapter": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1
              },
              "section": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            },
            "required": [
              "kind",
              "items"
            ],
            "additionalProperties": false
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
          "classDueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "latePolicy": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "accept",
                  "penalty",
                  "closed"
                ]
              },
              "perDay": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              },
              "max": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          },
          "points": {
            "type": "integer",
            "minimum": 1,
            "maximum": 1000
          },
          "estimatedMinutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "workKind": {
            "enum": [
              "homework",
              "test"
            ]
          },
          "status": {
            "enum": [
              "draft",
              "published"
            ]
          },
          "phase": {
            "enum": [
              "draft",
              "open",
              "late",
              "closed"
            ]
          },
          "adjusted": {
            "type": "boolean"
          },
          "excused": {
            "type": "boolean"
          },
          "createdBy": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "aiDraft": {
            "type": "object",
            "properties": {
              "ref": {
                "type": "string"
              },
              "approvedBy": {
                "type": "string"
              },
              "approvedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "ref"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "id",
          "tenantId",
          "classId",
          "title",
          "instructions",
          "source",
          "dueAt",
          "latePolicy",
          "status",
          "createdBy",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "learnerId",
    "assignments"
  ],
  "additionalProperties": false
}
```

Example (learner): What is due

```json
{"tenantId":"tn_abc123"}
```

## `assign.get_feedback`

The feedback on a piece of work: the rubric, the grade that counts (each criterion’s level and comment, the points, the late penalty, the points on the assignment’s scale) and the comments in the work. Your own, or a learner’s for a teacher of the class or a manager (who also see earlier grades). A learner reading their own also gets the grade as an event for their learning log (tutor.exercise_graded) when their share contract with the class names that kind and covers the pack.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-feedback` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "rubric": {
      "type": "object",
      "properties": {
        "assignmentId": {
          "type": "string",
          "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
                "maxLength": 200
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
                      "maxLength": 200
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
        },
        "maxPoints": {
          "type": "number",
          "minimum": 0
        },
        "setBy": {
          "type": "string"
        },
        "setAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "assignmentId",
        "criteria",
        "maxPoints",
        "setBy",
        "setAt"
      ],
      "additionalProperties": false
    },
    "grade": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^gr_[A-Za-z0-9_-]{6,64}$"
        },
        "submissionId": {
          "type": "string",
          "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "choices": {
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
              "title": {
                "type": "string"
              },
              "label": {
                "type": "string"
              },
              "points": {
                "type": "number"
              },
              "comment": {
                "type": "string"
              }
            },
            "required": [
              "criterion",
              "level"
            ],
            "additionalProperties": false
          }
        },
        "comment": {
          "type": "string",
          "maxLength": 10000
        },
        "points": {
          "type": "number",
          "minimum": 0
        },
        "maxPoints": {
          "type": "number",
          "minimum": 0
        },
        "penalty": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100
        },
        "final": {
          "type": "number",
          "minimum": 0
        },
        "scaled": {
          "type": "number",
          "minimum": 0
        },
        "outOf": {
          "type": "integer",
          "minimum": 1,
          "maximum": 1000
        },
        "gradedBy": {
          "type": "string"
        },
        "gradedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 20
        }
      },
      "required": [
        "id",
        "submissionId",
        "learnerId",
        "choices",
        "comment",
        "points",
        "maxPoints",
        "penalty",
        "final",
        "gradedBy",
        "gradedAt",
        "version"
      ],
      "additionalProperties": false
    },
    "history": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^gr_[A-Za-z0-9_-]{6,64}$"
          },
          "submissionId": {
            "type": "string",
            "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "choices": {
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
                "title": {
                  "type": "string"
                },
                "label": {
                  "type": "string"
                },
                "points": {
                  "type": "number"
                },
                "comment": {
                  "type": "string"
                }
              },
              "required": [
                "criterion",
                "level"
              ],
              "additionalProperties": false
            }
          },
          "comment": {
            "type": "string",
            "maxLength": 10000
          },
          "points": {
            "type": "number",
            "minimum": 0
          },
          "maxPoints": {
            "type": "number",
            "minimum": 0
          },
          "penalty": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100
          },
          "final": {
            "type": "number",
            "minimum": 0
          },
          "scaled": {
            "type": "number",
            "minimum": 0
          },
          "outOf": {
            "type": "integer",
            "minimum": 1,
            "maximum": 1000
          },
          "gradedBy": {
            "type": "string"
          },
          "gradedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "version": {
            "type": "integer",
            "minimum": 1,
            "maximum": 20
          }
        },
        "required": [
          "id",
          "submissionId",
          "learnerId",
          "choices",
          "comment",
          "points",
          "maxPoints",
          "penalty",
          "final",
          "gradedBy",
          "gradedAt",
          "version"
        ],
        "additionalProperties": false
      }
    },
    "comments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cm_[A-Za-z0-9_-]{6,64}$"
          },
          "submissionId": {
            "type": "string",
            "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
          },
          "anchor": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "text",
                  "region",
                  "time"
                ]
              },
              "start": {
                "type": "integer",
                "minimum": 0
              },
              "end": {
                "type": "integer",
                "minimum": 1
              },
              "partId": {
                "type": "string",
                "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
              },
              "page": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1
              },
              "x": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "y": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "w": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "h": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "startMs": {
                "type": "integer",
                "minimum": 0
              },
              "endMs": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          },
          "body": {
            "type": "string"
          },
          "by": {
            "type": "string"
          },
          "at": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "version": {
            "type": "integer",
            "minimum": 1,
            "maximum": 20
          }
        },
        "required": [
          "id",
          "submissionId",
          "anchor",
          "body",
          "by",
          "at",
          "version"
        ],
        "additionalProperties": false
      }
    },
    "logEvent": {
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
  },
  "required": [
    "assignmentId",
    "submissionId",
    "learnerId",
    "comments"
  ],
  "additionalProperties": false
}
```

Example (learner): My feedback

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.get_learner_load`

One learner’s load calendar across all their classes (your own when no learner is named): the days of a span with work due, their weeks and their limits. The learner, a manager, or a teacher of one of their classes.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-learner-load` |
| MCP | — |
| Scopes | `assign:read` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "days": {
      "type": "integer",
      "minimum": 1,
      "maximum": 42
    }
  },
  "required": [
    "tenantId",
    "from",
    "days"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "dayCount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 42
    },
    "timeZone": {
      "type": "string"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "limits": {
      "type": "object",
      "properties": {
        "minutesPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1440
        },
        "minutesPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10080
        },
        "testsPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 20
        },
        "testsPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 50
        }
      },
      "additionalProperties": false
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
          "minutes": {
            "type": "integer",
            "minimum": 0
          },
          "tests": {
            "type": "integer",
            "minimum": 0
          },
          "unestimated": {
            "type": "integer",
            "minimum": 1
          },
          "over": {
            "type": "array",
            "items": {
              "enum": [
                "minutesPerDay",
                "minutesPerWeek",
                "testsPerDay",
                "testsPerWeek"
              ]
            }
          },
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "minutes": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 600
                },
                "kind": {
                  "enum": [
                    "homework",
                    "test"
                  ]
                },
                "assignmentId": {
                  "type": "string",
                  "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string"
                }
              },
              "required": [
                "classId",
                "kind"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "day",
          "minutes",
          "tests",
          "over",
          "items"
        ],
        "additionalProperties": false
      }
    },
    "weeks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "week": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "minutes": {
            "type": "integer",
            "minimum": 0
          },
          "tests": {
            "type": "integer",
            "minimum": 0
          },
          "over": {
            "type": "array",
            "items": {
              "enum": [
                "minutesPerDay",
                "minutesPerWeek",
                "testsPerDay",
                "testsPerWeek"
              ]
            }
          }
        },
        "required": [
          "week",
          "minutes",
          "tests",
          "over"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "from",
    "dayCount",
    "timeZone",
    "learnerId",
    "limits",
    "days",
    "weeks"
  ],
  "additionalProperties": false
}
```

Example (learner): My next two weeks

```json
{"tenantId":"tn_abc123","from":"2027-01-11","days":14}
```

## `assign.get_load_limits`

The homework load limits of a unit of the school (minutes and tests per day and per week): its own (the school’s defaults and the unit’s own), those of the units above it, and what holds there — the lowest of each — with where each comes from. Any member.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-load-limits` |
| MCP | — |
| Scopes | `assign:read` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "unitId"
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
    "own": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "scope": {
            "enum": [
              "school",
              "unit"
            ]
          },
          "limits": {
            "type": "object",
            "properties": {
              "minutesPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1440
              },
              "minutesPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10080
              },
              "testsPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 20
              },
              "testsPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 50
              }
            },
            "additionalProperties": false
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
          "scope",
          "limits",
          "setBy",
          "setAt"
        ],
        "additionalProperties": false
      }
    },
    "above": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "scope": {
            "enum": [
              "school",
              "unit"
            ]
          },
          "limits": {
            "type": "object",
            "properties": {
              "minutesPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1440
              },
              "minutesPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10080
              },
              "testsPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 20
              },
              "testsPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 50
              }
            },
            "additionalProperties": false
          }
        },
        "required": [
          "unitId",
          "scope",
          "limits"
        ],
        "additionalProperties": false
      }
    },
    "effective": {
      "type": "object",
      "properties": {
        "minutesPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1440
        },
        "minutesPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10080
        },
        "testsPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 20
        },
        "testsPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 50
        }
      },
      "additionalProperties": false
    },
    "from": {
      "type": "object",
      "properties": {
        "minutesPerDay": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "minutesPerWeek": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "testsPerDay": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "testsPerWeek": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "own",
    "above",
    "effective",
    "from"
  ],
  "additionalProperties": false
}
```

Example (admin): Year 2

```json
{"tenantId":"tn_abc123","unitId":"ou_year2abc"}
```

## `assign.get_oral_check`

One oral check: staff see why it was asked, the talk, the notes and the judgement; the learner only when and where.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-oral-check` |
| MCP | — |
| Scopes | `assign:read` |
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
    "oralCheckId": {
      "type": "string",
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "oralCheckId"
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
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "state": {
      "enum": [
        "flagged",
        "scheduled",
        "done",
        "cancelled"
      ]
    },
    "reason": {
      "type": "string",
      "maxLength": 1000
    },
    "requestedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "requestedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "scheduledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 5,
      "maximum": 30
    },
    "place": {
      "type": "string",
      "maxLength": 120
    },
    "notes": {
      "type": "string",
      "maxLength": 4000
    },
    "outcome": {
      "enum": [
        "explained",
        "partly",
        "not_explained"
      ]
    },
    "outcomeReason": {
      "type": "string",
      "maxLength": 1000
    },
    "recordedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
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
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "state",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): The talk

```json
{"tenantId":"tn_abc123","oralCheckId":"oc_abc123"}
```

## `assign.get_peer_feedback`

Peer review of an assignment: the reviews submitted on your work (without who wrote them when anonymous), and the work you were asked to review, with your reviews of it (links to its parts valid for 10 minutes). A teacher of the class or a manager reads a learner’s, every review with who wrote it.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-peer-feedback` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "rubric": {
      "type": "object",
      "properties": {
        "assignmentId": {
          "type": "string",
          "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
                "maxLength": 200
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
                      "maxLength": 200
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
        },
        "maxPoints": {
          "type": "number",
          "minimum": 0
        },
        "setBy": {
          "type": "string"
        },
        "setAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "assignmentId",
        "criteria",
        "maxPoints",
        "setBy",
        "setAt"
      ],
      "additionalProperties": false
    },
    "received": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
          },
          "submissionId": {
            "type": "string",
            "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
          },
          "status": {
            "enum": [
              "assigned",
              "submitted"
            ]
          },
          "anonymous": {
            "type": "boolean"
          },
          "reviewerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "choices": {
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
                "title": {
                  "type": "string"
                },
                "label": {
                  "type": "string"
                },
                "points": {
                  "type": "number"
                },
                "comment": {
                  "type": "string"
                }
              },
              "required": [
                "criterion",
                "level"
              ],
              "additionalProperties": false
            }
          },
          "comment": {
            "type": "string",
            "maxLength": 5000
          },
          "submittedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "submissionId",
          "status",
          "anonymous",
          "choices",
          "comment"
        ],
        "additionalProperties": false
      }
    },
    "toReview": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
          },
          "submissionId": {
            "type": "string",
            "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
          },
          "status": {
            "enum": [
              "assigned",
              "submitted"
            ]
          },
          "anonymous": {
            "type": "boolean"
          },
          "reviewerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "choices": {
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
                "title": {
                  "type": "string"
                },
                "label": {
                  "type": "string"
                },
                "points": {
                  "type": "number"
                },
                "comment": {
                  "type": "string"
                }
              },
              "required": [
                "criterion",
                "level"
              ],
              "additionalProperties": false
            }
          },
          "comment": {
            "type": "string",
            "maxLength": 5000
          },
          "submittedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "work": {
            "type": "object",
            "properties": {
              "text": {
                "type": "string",
                "maxLength": 50000
              },
              "results": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "item": {
                      "type": "string",
                      "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
                    },
                    "correct": {
                      "type": "boolean"
                    }
                  },
                  "required": [
                    "item",
                    "correct"
                  ],
                  "additionalProperties": false
                }
              },
              "parts": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
                    },
                    "kind": {
                      "enum": [
                        "file",
                        "photo",
                        "audio"
                      ]
                    },
                    "name": {
                      "type": "string"
                    },
                    "mime": {
                      "type": "string"
                    },
                    "size": {
                      "type": "integer",
                      "minimum": 1
                    },
                    "url": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "id",
                    "kind",
                    "name",
                    "mime",
                    "size"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "text",
              "results",
              "parts"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "id",
          "submissionId",
          "status",
          "anonymous",
          "choices",
          "comment"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "assignmentId",
    "learnerId",
    "received",
    "toReview"
  ],
  "additionalProperties": false
}
```

Example (learner): What my classmates said

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.get_rubric`

An assignment’s rubric, so a learner sees how their work will be graded: for a learner it was published to, a teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-rubric` |
| MCP | `noema_assign_get_rubric` |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
            "maxLength": 200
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
                  "maxLength": 200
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
    },
    "maxPoints": {
      "type": "number",
      "minimum": 0
    },
    "setBy": {
      "type": "string"
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "assignmentId",
    "criteria",
    "maxPoints",
    "setBy",
    "setAt"
  ],
  "additionalProperties": false
}
```

Example (learner): How it is graded

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.get_submission`

A submission with its parts and links to read the uploaded ones (valid for 10 minutes), and the versions handed in before the work was asked for again: your own, or a learner’s for a teacher of the class or a manager (on record in the audit log).

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-submission` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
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
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "status": {
      "enum": [
        "started",
        "submitted"
      ]
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "text": {
      "type": "string",
      "maxLength": 50000
    },
    "results": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
          },
          "correct": {
            "type": "boolean"
          }
        },
        "required": [
          "item",
          "correct"
        ],
        "additionalProperties": false
      }
    },
    "parts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "file",
              "photo",
              "audio"
            ]
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "mime": {
            "type": "string"
          },
          "size": {
            "type": "integer",
            "minimum": 1,
            "maximum": 262144000
          },
          "status": {
            "enum": [
              "pending",
              "uploaded"
            ]
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "uploadedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "url": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "kind",
          "name",
          "mime",
          "size",
          "status",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "receivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "deviceAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "submittedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "timeSource": {
      "enum": [
        "device",
        "server"
      ]
    },
    "offline": {
      "type": "boolean"
    },
    "late": {
      "type": "boolean"
    },
    "penalty": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "groupId": {
      "type": "string",
      "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
    },
    "members": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 10
    },
    "versions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "version": {
            "type": "integer",
            "minimum": 1,
            "maximum": 20
          },
          "text": {
            "type": "string",
            "maxLength": 50000
          },
          "results": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "item": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
                },
                "correct": {
                  "type": "boolean"
                }
              },
              "required": [
                "item",
                "correct"
              ],
              "additionalProperties": false
            }
          },
          "parts": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
                },
                "kind": {
                  "enum": [
                    "file",
                    "photo",
                    "audio"
                  ]
                },
                "name": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "mime": {
                  "type": "string"
                },
                "size": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 262144000
                },
                "status": {
                  "enum": [
                    "pending",
                    "uploaded"
                  ]
                },
                "createdAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "uploadedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "url": {
                  "type": "string"
                }
              },
              "required": [
                "id",
                "kind",
                "name",
                "mime",
                "size",
                "status",
                "createdAt"
              ],
              "additionalProperties": false
            }
          },
          "receivedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "submittedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "timeSource": {
            "enum": [
              "device",
              "server"
            ]
          },
          "offline": {
            "type": "boolean"
          },
          "late": {
            "type": "boolean"
          },
          "penalty": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100
          },
          "reopenedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "reason": {
            "type": "string",
            "maxLength": 2000
          }
        },
        "required": [
          "version",
          "text",
          "results",
          "parts",
          "offline",
          "late",
          "penalty",
          "reopenedAt",
          "reason"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "status",
    "startedAt",
    "text",
    "results",
    "parts",
    "offline",
    "late",
    "penalty",
    "version",
    "versions"
  ],
  "additionalProperties": false
}
```

Example (teacher): Ana’s work

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana"}
```

## `assign.get_unit_load`

A heat map of a unit (a year group, a section): for each class below it and each day of the span, how many learners go over a limit, the most and the median minutes and the most tests — counts only, nobody named — and the work published over a limit there. A manager, or whoever may see the learners of the unit.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-unit-load` |
| MCP | — |
| Scopes | `assign:read` |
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "days": {
      "type": "integer",
      "minimum": 1,
      "maximum": 42
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "from",
    "days"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    },
    "dayCount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 42
    },
    "timeZone": {
      "type": "string"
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
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "name": {
            "type": "string"
          },
          "learners": {
            "type": "integer",
            "minimum": 0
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
                "learnersOver": {
                  "type": "integer",
                  "minimum": 0
                },
                "maxMinutes": {
                  "type": "integer",
                  "minimum": 0
                },
                "medianMinutes": {
                  "type": "number",
                  "minimum": 0
                },
                "maxTests": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "day",
                "learnersOver",
                "maxMinutes",
                "medianMinutes",
                "maxTests"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "unitId",
          "name",
          "learners",
          "days"
        ],
        "additionalProperties": false
      }
    },
    "overrides": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "assignmentId": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "learners": {
            "type": "integer",
            "minimum": 1
          },
          "days": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
            }
          },
          "measures": {
            "type": "array",
            "items": {
              "enum": [
                "minutesPerDay",
                "minutesPerWeek",
                "testsPerDay",
                "testsPerWeek"
              ]
            }
          }
        },
        "required": [
          "assignmentId",
          "classId",
          "publishedAt",
          "learners",
          "days",
          "measures"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "unitId",
    "from",
    "dayCount",
    "timeZone",
    "classes",
    "overrides"
  ],
  "additionalProperties": false
}
```

Example (admin): Year 2 this month

```json
{"tenantId":"tn_abc123","unitId":"ou_year2abc","from":"2027-01-04","days":28}
```

## `assign.get_writing_history`

How a piece of work came in, in order: started, each file added and uploaded, each hand-in (the time that counted, the device’s time, offline, late, how many characters and items) and each time it was asked for again. Facts only — no score, no verdict, no AI detection. The learner, a teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/get-writing-history` |
| MCP | — |
| Scopes | `assign:read` |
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
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "submissionId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
    "status": {
      "enum": [
        "started",
        "submitted"
      ]
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "events": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "kind": {
            "enum": [
              "started",
              "file_added",
              "file_uploaded",
              "handed_in",
              "asked_again"
            ]
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "partId": {
            "type": "string"
          },
          "partKind": {
            "enum": [
              "file",
              "photo",
              "audio"
            ]
          },
          "size": {
            "type": "integer",
            "minimum": 1
          },
          "counted": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "deviceAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "offline": {
            "type": "boolean"
          },
          "late": {
            "type": "boolean"
          },
          "characters": {
            "type": "integer",
            "minimum": 0
          },
          "items": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "at",
          "kind",
          "version"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "submissionId",
    "assignmentId",
    "classId",
    "learnerId",
    "status",
    "version",
    "events"
  ],
  "additionalProperties": false
}
```

Example (teacher): Before the talk

```json
{"tenantId":"tn_abc123","submissionId":"sb_abc123"}
```

## `assign.grade_with_rubric`

Grade a learner’s handed-in work with the assignment’s rubric: one level for every criterion, a comment on each if you like, and one on the whole. The points, the late penalty and what is left are worked out from the rubric, never typed in. Grading again adds a grade; the newest counts. The learner is told once. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/grade-with-rubric` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `SubmissionGraded` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "choices": {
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
          "comment": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "criterion",
          "level"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 30
    },
    "comment": {
      "type": "string",
      "maxLength": 10000
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "learnerId",
    "choices"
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
      "pattern": "^gr_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "choices": {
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
          "title": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "points": {
            "type": "number"
          },
          "comment": {
            "type": "string"
          }
        },
        "required": [
          "criterion",
          "level"
        ],
        "additionalProperties": false
      }
    },
    "comment": {
      "type": "string",
      "maxLength": 10000
    },
    "points": {
      "type": "number",
      "minimum": 0
    },
    "maxPoints": {
      "type": "number",
      "minimum": 0
    },
    "penalty": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "final": {
      "type": "number",
      "minimum": 0
    },
    "scaled": {
      "type": "number",
      "minimum": 0
    },
    "outOf": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "gradedBy": {
      "type": "string"
    },
    "gradedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20
    },
    "regraded": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "submissionId",
    "learnerId",
    "choices",
    "comment",
    "points",
    "maxPoints",
    "penalty",
    "final",
    "gradedBy",
    "gradedAt",
    "version",
    "regraded"
  ],
  "additionalProperties": false
}
```

Example (teacher): Good reasoning, units missing

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana","choices":[{"criterion":"reasoning","level":"full"},{"criterion":"units","level":"wrong","comment":"Newtons, not kilograms."}],"comment":"Clear steps throughout."}
```

## `assign.grant_extension`

A later due time for one learner (later than their current one); a newer extension replaces an earlier one. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/grant-extension` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `ExtensionGranted` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "learnerId",
    "dueAt"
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
    "id": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "learnerId",
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Until Monday

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana","dueAt":"2027-01-18T18:00:00Z"}
```

## `assign.list_assignees`

Who an assignment goes to: the class’s current learners it is addressed to, each with their own due time and phase, whether they have a variant, and an extension. A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/list-assignees` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "assignees": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "phase": {
            "enum": [
              "draft",
              "open",
              "late",
              "closed"
            ]
          },
          "variant": {
            "type": "boolean"
          },
          "extendedTo": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "learnerId",
          "dueAt",
          "phase",
          "variant"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "assignmentId",
    "assignees"
  ],
  "additionalProperties": false
}
```

Example (teacher): Who has it

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.list_for_class`

A class’s assignments, the newest due first: all of them (drafts too) for its teachers and the tenant’s managers; for a learner, those published to them, with their own due time and phase.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/list-for-class` |
| MCP | `noema_assign_list_for_class` |
| Scopes | `assign:read` |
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
    "assignments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
            "maxLength": 200
          },
          "instructions": {
            "type": "string",
            "maxLength": 10000
          },
          "source": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "pack",
                  "bank"
                ]
              },
              "packId": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "chapter": {
                "type": [
                  "integer",
                  "null"
                ],
                "minimum": 1
              },
              "section": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            },
            "required": [
              "kind",
              "items"
            ],
            "additionalProperties": false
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
          "classDueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "latePolicy": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "accept",
                  "penalty",
                  "closed"
                ]
              },
              "perDay": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              },
              "max": {
                "type": "integer",
                "minimum": 1,
                "maximum": 100
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          },
          "points": {
            "type": "integer",
            "minimum": 1,
            "maximum": 1000
          },
          "estimatedMinutes": {
            "type": "integer",
            "minimum": 1,
            "maximum": 600
          },
          "workKind": {
            "enum": [
              "homework",
              "test"
            ]
          },
          "status": {
            "enum": [
              "draft",
              "published"
            ]
          },
          "phase": {
            "enum": [
              "draft",
              "open",
              "late",
              "closed"
            ]
          },
          "adjusted": {
            "type": "boolean"
          },
          "excused": {
            "type": "boolean"
          },
          "createdBy": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "aiDraft": {
            "type": "object",
            "properties": {
              "ref": {
                "type": "string"
              },
              "approvedBy": {
                "type": "string"
              },
              "approvedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "ref"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "id",
          "tenantId",
          "classId",
          "title",
          "instructions",
          "source",
          "dueAt",
          "latePolicy",
          "status",
          "createdBy",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "assignments"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class’s work

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `assign.list_oral_checks`

Oral checks with their state, the newest first: the open ones (flagged, scheduled) unless open is false or states are named; of a class or a learner. Staff see those of the classes they teach or oversee (or all, a manager); a learner sees their own scheduled talks — when and where only.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/list-oral-checks` |
| MCP | — |
| Scopes | `assign:read` |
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
    },
    "states": {
      "type": "array",
      "items": {
        "enum": [
          "flagged",
          "scheduled",
          "done",
          "cancelled"
        ]
      },
      "minItems": 1,
      "maxItems": 4
    },
    "open": {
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
    "oralChecks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "assignmentId": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
          },
          "submissionId": {
            "type": "string",
            "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "state": {
            "enum": [
              "flagged",
              "scheduled",
              "done",
              "cancelled"
            ]
          },
          "reason": {
            "type": "string",
            "maxLength": 1000
          },
          "requestedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "requestedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "scheduledAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "minutes": {
            "type": "integer",
            "minimum": 5,
            "maximum": 30
          },
          "place": {
            "type": "string",
            "maxLength": 120
          },
          "notes": {
            "type": "string",
            "maxLength": 4000
          },
          "outcome": {
            "enum": [
              "explained",
              "partly",
              "not_explained"
            ]
          },
          "outcomeReason": {
            "type": "string",
            "maxLength": 1000
          },
          "recordedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "cancelledAt": {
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
          "tenantId",
          "classId",
          "assignmentId",
          "learnerId",
          "state",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "oralChecks"
  ],
  "additionalProperties": false
}
```

Example (teacher): Open checks of 2B

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `assign.list_submissions`

Where each learner of an assignment stands: no work, started or handed in, with the time that counted and which clock gave it, offline, late and the penalty. A teacher of the class or a manager. excused: the teacher excused the learner from it.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/list-submissions` |
| MCP | `noema_assign_list_submissions` |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissions": {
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
              "none",
              "started",
              "submitted"
            ]
          },
          "excused": {
            "type": "boolean"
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
          "version": {
            "type": "integer",
            "minimum": 1,
            "maximum": 20
          },
          "parts": {
            "type": "integer",
            "minimum": 0
          },
          "submittedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "timeSource": {
            "enum": [
              "device",
              "server"
            ]
          },
          "offline": {
            "type": "boolean"
          },
          "late": {
            "type": "boolean"
          },
          "penalty": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100
          }
        },
        "required": [
          "learnerId",
          "status",
          "excused"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "assignmentId",
    "submissions"
  ],
  "additionalProperties": false
}
```

Example (teacher): Who handed in

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.preview`

An assignment as a learner will see it: as the class gets it, or as one learner gets it (their variant and extension). A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `GET /v1/assign/preview` |
| MCP | — |
| Scopes | `assign:read` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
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
    "id": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): As Ana sees it

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana"}
```

## `assign.publish`

Publish a draft: the learners it goes to see it and are told (in the app, and by e-mail or push as they chose). Publishing again changes nothing. A teacher of the class or a manager; a draft Claude made is published only by a person, which approves it. Work that takes a learner over a homework load limit (assign.check_workload) is published only with acknowledgeOverLimit: true, and that is recorded (input.constraint, rule over_load_limit, otherwise).

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/publish` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentPublished`, `AssignmentPublishedOverLimit` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "acknowledgeOverLimit": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    },
    "already": {
      "type": "boolean"
    },
    "recipients": {
      "type": "integer",
      "minimum": 0
    },
    "overLimit": {
      "type": "object",
      "properties": {
        "learners": {
          "type": "integer",
          "minimum": 1
        },
        "days": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          }
        },
        "measures": {
          "type": "array",
          "items": {
            "enum": [
              "minutesPerDay",
              "minutesPerWeek",
              "testsPerDay",
              "testsPerWeek"
            ]
          }
        }
      },
      "required": [
        "learners",
        "days",
        "measures"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt",
    "already"
  ],
  "additionalProperties": false
}
```

Example (teacher): Send it

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.record_oral_check`

After the talk: your notes and your judgement — explained (the learner explained the work as their own), partly, or not_explained — with its reason. A person’s judgement, never a machine’s; nothing goes to the learner’s family. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/record-oral-check` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `OralCheckRecorded` |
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
    "oralCheckId": {
      "type": "string",
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 1
    },
    "notes": {
      "type": "string",
      "minLength": 1,
      "maxLength": 4000
    },
    "outcome": {
      "enum": [
        "explained",
        "partly",
        "not_explained"
      ]
    },
    "outcomeReason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000
    }
  },
  "required": [
    "tenantId",
    "oralCheckId",
    "notes",
    "outcome",
    "outcomeReason"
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
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "state": {
      "enum": [
        "flagged",
        "scheduled",
        "done",
        "cancelled"
      ]
    },
    "reason": {
      "type": "string",
      "maxLength": 1000
    },
    "requestedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "requestedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "scheduledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 5,
      "maximum": 30
    },
    "place": {
      "type": "string",
      "maxLength": 120
    },
    "notes": {
      "type": "string",
      "maxLength": 4000
    },
    "outcome": {
      "enum": [
        "explained",
        "partly",
        "not_explained"
      ]
    },
    "outcomeReason": {
      "type": "string",
      "maxLength": 1000
    },
    "recordedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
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
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "state",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Explained well

```json
{"tenantId":"tn_abc123","oralCheckId":"oc_abc123","notes":"Walked me through the sources and the second argument; rewrote a paragraph on the spot.","outcome":"explained","outcomeReason":"Knew the work in depth and could extend it."}
```

## `assign.request_oral_check`

Flag a piece of handed-in work for a short oral check (a talk about the work, instead of proctoring), saying why — staff only see it until the talk is scheduled. One open check per piece of work. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/request-oral-check` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `OralCheckRequested` |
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
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000
    }
  },
  "required": [
    "tenantId",
    "submissionId",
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
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "state": {
      "enum": [
        "flagged",
        "scheduled",
        "done",
        "cancelled"
      ]
    },
    "reason": {
      "type": "string",
      "maxLength": 1000
    },
    "requestedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "requestedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "scheduledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 5,
      "maximum": 30
    },
    "place": {
      "type": "string",
      "maxLength": 120
    },
    "notes": {
      "type": "string",
      "maxLength": 4000
    },
    "outcome": {
      "enum": [
        "explained",
        "partly",
        "not_explained"
      ]
    },
    "outcomeReason": {
      "type": "string",
      "maxLength": 1000
    },
    "recordedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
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
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "state",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Talk about the essay

```json
{"tenantId":"tn_abc123","submissionId":"sb_abc123","reason":"Much beyond the drafts we saw in class; ask how the argument was built."}
```

## `assign.request_resubmission`

Ask a learner to hand in their work again: what they handed in stays as an earlier version, with its grades and comments, and they work on the next one, with its own parts, due when you say (or with no due time: never late). The learner is told. At most 20 versions. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/request-resubmission` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `ResubmissionRequested` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "reason": {
      "type": "string",
      "maxLength": 2000
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20
    },
    "reason": {
      "type": "string"
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "assignmentId",
    "submissionId",
    "learnerId",
    "version",
    "reason"
  ],
  "additionalProperties": false
}
```

Example (teacher): Units again, by Friday

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana","reason":"Redo questions 2 and 3 with units.","dueAt":"2026-03-06T16:00:00.000Z"}
```

## `assign.schedule_oral_check`

When and where the talk is (5 to 30 minutes); it may be moved while scheduled. The learner then sees when and where (never why); the app sends nothing — you tell them. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/schedule-oral-check` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `OralCheckScheduled` |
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
    "oralCheckId": {
      "type": "string",
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 1
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 5,
      "maximum": 30
    },
    "place": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    }
  },
  "required": [
    "tenantId",
    "oralCheckId",
    "at",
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
      "pattern": "^oc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "state": {
      "enum": [
        "flagged",
        "scheduled",
        "done",
        "cancelled"
      ]
    },
    "reason": {
      "type": "string",
      "maxLength": 1000
    },
    "requestedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "requestedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "scheduledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "minutes": {
      "type": "integer",
      "minimum": 5,
      "maximum": 30
    },
    "place": {
      "type": "string",
      "maxLength": 120
    },
    "notes": {
      "type": "string",
      "maxLength": 4000
    },
    "outcome": {
      "enum": [
        "explained",
        "partly",
        "not_explained"
      ]
    },
    "outcomeReason": {
      "type": "string",
      "maxLength": 1000
    },
    "recordedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cancelledAt": {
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
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "state",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Tuesday after class

```json
{"tenantId":"tn_abc123","oralCheckId":"oc_abc123","at":"2027-01-12T13:00:00Z","minutes":10,"place":"Room 12"}
```

## `assign.set_estimate`

How long a piece of work is expected to take, in minutes (null: not estimated; it counts no minutes), and whether it is homework or a test: what the homework load counts. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/set-estimate` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentEstimateSet` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "estimatedMinutes": {
      "type": [
        "integer",
        "null"
      ],
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "estimatedMinutes"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    }
  },
  "required": [
    "assignmentId",
    "workKind"
  ],
  "additionalProperties": false
}
```

Example (teacher): A 40-minute test

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","estimatedMinutes":40,"workKind":"test"}
```

## `assign.set_late_policy`

What a submission after the due time gets: accept (taken as is), penalty (the grade loses perDay percent for each day or part of one, at most max percent) or closed (refused). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/set-late-policy` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `LatePolicySet` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "policy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "policy"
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
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): 10% a day, at most 30%

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","policy":{"kind":"penalty","perDay":10,"max":30}}
```

## `assign.set_load_limits`

Set a unit’s homework load limits (null or absent: none of that measure here): scope school — the school’s defaults, usually on a year group, a manager only; scope unit — the unit’s own, also whoever may manage the unit, only lower. No limit may be above one higher up (input.constraint, rule limit_raises). Setting it again replaces it.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/set-load-limits` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `LoadLimitsSet` |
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
    "scope": {
      "enum": [
        "school",
        "unit"
      ]
    },
    "minutesPerDay": {
      "type": [
        "integer",
        "null"
      ],
      "minimum": 0,
      "maximum": 1440
    },
    "minutesPerWeek": {
      "type": [
        "integer",
        "null"
      ],
      "minimum": 0,
      "maximum": 10080
    },
    "testsPerDay": {
      "type": [
        "integer",
        "null"
      ],
      "minimum": 0,
      "maximum": 20
    },
    "testsPerWeek": {
      "type": [
        "integer",
        "null"
      ],
      "minimum": 0,
      "maximum": 50
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "scope"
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
    "own": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "scope": {
            "enum": [
              "school",
              "unit"
            ]
          },
          "limits": {
            "type": "object",
            "properties": {
              "minutesPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1440
              },
              "minutesPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10080
              },
              "testsPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 20
              },
              "testsPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 50
              }
            },
            "additionalProperties": false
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
          "scope",
          "limits",
          "setBy",
          "setAt"
        ],
        "additionalProperties": false
      }
    },
    "above": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "unitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "scope": {
            "enum": [
              "school",
              "unit"
            ]
          },
          "limits": {
            "type": "object",
            "properties": {
              "minutesPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 1440
              },
              "minutesPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10080
              },
              "testsPerDay": {
                "type": "integer",
                "minimum": 0,
                "maximum": 20
              },
              "testsPerWeek": {
                "type": "integer",
                "minimum": 0,
                "maximum": 50
              }
            },
            "additionalProperties": false
          }
        },
        "required": [
          "unitId",
          "scope",
          "limits"
        ],
        "additionalProperties": false
      }
    },
    "effective": {
      "type": "object",
      "properties": {
        "minutesPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1440
        },
        "minutesPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10080
        },
        "testsPerDay": {
          "type": "integer",
          "minimum": 0,
          "maximum": 20
        },
        "testsPerWeek": {
          "type": "integer",
          "minimum": 0,
          "maximum": 50
        }
      },
      "additionalProperties": false
    },
    "from": {
      "type": "object",
      "properties": {
        "minutesPerDay": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "minutesPerWeek": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "testsPerDay": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        },
        "testsPerWeek": {
          "type": "object",
          "properties": {
            "unitId": {
              "type": "string",
              "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
            },
            "scope": {
              "enum": [
                "school",
                "unit"
              ]
            }
          },
          "required": [
            "unitId",
            "scope"
          ],
          "additionalProperties": false
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "own",
    "above",
    "effective",
    "from"
  ],
  "additionalProperties": false
}
```

Example (admin): Year 2: 90 minutes a day, 2 tests a week

```json
{"tenantId":"tn_abc123","unitId":"ou_year2abc","scope":"school","minutesPerDay":90,"testsPerWeek":2}
```

## `assign.set_rubric`

An assignment’s rubric: up to 30 criteria, each with 2 to 10 levels worth points (in halves). It may be set again until work is graded with it; then it stays as it is. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/set-rubric` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `RubricSet` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
            "maxLength": 200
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
                  "maxLength": 200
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
    "tenantId",
    "assignmentId",
    "criteria"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
            "maxLength": 200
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
                  "maxLength": 200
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
    },
    "maxPoints": {
      "type": "number",
      "minimum": 0
    },
    "setBy": {
      "type": "string"
    },
    "setAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "assignmentId",
    "criteria",
    "maxPoints",
    "setBy",
    "setAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two criteria

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","criteria":[{"id":"reasoning","title":"Reasoning","levels":[{"id":"missing","label":"Missing","points":0},{"id":"partial","label":"Partial","points":2},{"id":"full","label":"Full","points":4}]},{"id":"units","title":"Units","levels":[{"id":"wrong","label":"Wrong","points":0},{"id":"right","label":"Right","points":1}]}]}
```

## `assign.set_variant_for`

A learner’s own version of an assignment: other items, and up to 60 extra days. Only what changes is kept, never why. Setting it again replaces it. A teacher of the class or a manager. Excused: the assignment is not required of this learner, so it leaves their pending work (not late, not missing).

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/set-variant-for` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `AssignmentVariantSet` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "items": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
      },
      "minItems": 1,
      "maxItems": 200
    },
    "extraDays": {
      "type": "integer",
      "minimum": 0,
      "maximum": 60
    },
    "excused": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "id": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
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
      "maxLength": 200
    },
    "instructions": {
      "type": "string",
      "maxLength": 10000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "pack",
            "bank"
          ]
        },
        "packId": {
          "type": "string",
          "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
        },
        "chapter": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1
        },
        "section": {
          "type": [
            "string",
            "null"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "kind",
        "items"
      ],
      "additionalProperties": false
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
    "classDueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "latePolicy": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "accept",
            "penalty",
            "closed"
          ]
        },
        "perDay": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "max": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "points": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    },
    "estimatedMinutes": {
      "type": "integer",
      "minimum": 1,
      "maximum": 600
    },
    "workKind": {
      "enum": [
        "homework",
        "test"
      ]
    },
    "status": {
      "enum": [
        "draft",
        "published"
      ]
    },
    "phase": {
      "enum": [
        "draft",
        "open",
        "late",
        "closed"
      ]
    },
    "adjusted": {
      "type": "boolean"
    },
    "excused": {
      "type": "boolean"
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "aiDraft": {
      "type": "object",
      "properties": {
        "ref": {
          "type": "string"
        },
        "approvedBy": {
          "type": "string"
        },
        "approvedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "ref"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "learnerId",
    "id",
    "tenantId",
    "classId",
    "title",
    "instructions",
    "source",
    "dueAt",
    "latePolicy",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Two more days and easier items

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","learnerId":"u_ana","items":["bank:q1e","bank:q2e"],"extraDays":2}
```

## `assign.start_submission`

Start your work on an assignment published to you (sending a part or handing in starts it too). Starting again answers with the work as it is. Refused once the assignment no longer takes work.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/start-submission` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `SubmissionStarted` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "assignmentId"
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
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "status": {
      "enum": [
        "started",
        "submitted"
      ]
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "text": {
      "type": "string",
      "maxLength": 50000
    },
    "results": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
          },
          "correct": {
            "type": "boolean"
          }
        },
        "required": [
          "item",
          "correct"
        ],
        "additionalProperties": false
      }
    },
    "parts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "file",
              "photo",
              "audio"
            ]
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "mime": {
            "type": "string"
          },
          "size": {
            "type": "integer",
            "minimum": 1,
            "maximum": 262144000
          },
          "status": {
            "enum": [
              "pending",
              "uploaded"
            ]
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "uploadedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "url": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "kind",
          "name",
          "mime",
          "size",
          "status",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "receivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "deviceAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "submittedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "timeSource": {
      "enum": [
        "device",
        "server"
      ]
    },
    "offline": {
      "type": "boolean"
    },
    "late": {
      "type": "boolean"
    },
    "penalty": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "groupId": {
      "type": "string",
      "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
    },
    "members": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 10
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "status",
    "startedAt",
    "text",
    "results",
    "parts",
    "offline",
    "late",
    "penalty",
    "version",
    "already"
  ],
  "additionalProperties": false
}
```

Example (learner): Start

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123"}
```

## `assign.submit`

Hand in your work, once: text, the results of the items scored on your device, and the parts you sent (each must have arrived, no larger than announced). Work done offline is handed in when back online with deviceAt, the time you pressed hand in; it counts when believable (not after the arrival, at most 72 hours before it, not before the assignment was published), otherwise the arrival counts. Sending it again with the same clientKey answers as the first time. The late policy decides: late with a penalty, or refused once closed.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/submit` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `SubmissionStarted`, `SubmissionReceived` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "clientKey": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{8,64}$"
    },
    "deviceAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "text": {
      "type": "string",
      "maxLength": 50000
    },
    "results": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
          },
          "correct": {
            "type": "boolean"
          }
        },
        "required": [
          "item",
          "correct"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    },
    "partIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
      },
      "maxItems": 20
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "clientKey"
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
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "status": {
      "enum": [
        "started",
        "submitted"
      ]
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "text": {
      "type": "string",
      "maxLength": 50000
    },
    "results": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "item": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:#/-]{1,200}$"
          },
          "correct": {
            "type": "boolean"
          }
        },
        "required": [
          "item",
          "correct"
        ],
        "additionalProperties": false
      }
    },
    "parts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "file",
              "photo",
              "audio"
            ]
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "mime": {
            "type": "string"
          },
          "size": {
            "type": "integer",
            "minimum": 1,
            "maximum": 262144000
          },
          "status": {
            "enum": [
              "pending",
              "uploaded"
            ]
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "uploadedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "url": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "kind",
          "name",
          "mime",
          "size",
          "status",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "receivedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "deviceAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "submittedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "timeSource": {
      "enum": [
        "device",
        "server"
      ]
    },
    "offline": {
      "type": "boolean"
    },
    "late": {
      "type": "boolean"
    },
    "penalty": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "version": {
      "type": "integer",
      "minimum": 1,
      "maximum": 20
    },
    "dueAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "groupId": {
      "type": "string",
      "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
    },
    "members": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 10
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "assignmentId",
    "learnerId",
    "status",
    "startedAt",
    "text",
    "results",
    "parts",
    "offline",
    "late",
    "penalty",
    "version",
    "already"
  ],
  "additionalProperties": false
}
```

Example (learner): Handed in on the train

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","clientKey":"k7Hq2mXr9pLw","deviceAt":"2027-01-15T17:40:00Z","results":[{"item":"e1","correct":true},{"item":"e2","correct":false}],"partIds":["sp_abc123"]}
```

## `assign.submit_peer_review`

Submit your review of a classmate’s work you were asked to review: one level of the assignment’s rubric for every criterion (when it has one, with a comment on each if you like) and a comment on the whole. Once. It is your opinion, never a grade.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/submit-peer-review` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `PeerReviewSubmitted` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "reviewId": {
      "type": "string",
      "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
    },
    "choices": {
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
          "comment": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "criterion",
          "level"
        ],
        "additionalProperties": false
      },
      "maxItems": 30
    },
    "comment": {
      "type": "string",
      "maxLength": 5000
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "reviewId"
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
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "assigned",
        "submitted"
      ]
    },
    "anonymous": {
      "type": "boolean"
    },
    "reviewerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "choices": {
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
          "title": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "points": {
            "type": "number"
          },
          "comment": {
            "type": "string"
          }
        },
        "required": [
          "criterion",
          "level"
        ],
        "additionalProperties": false
      }
    },
    "comment": {
      "type": "string",
      "maxLength": 5000
    },
    "submittedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "submissionId",
    "status",
    "anonymous",
    "choices",
    "comment"
  ],
  "additionalProperties": false
}
```

Example (learner): Clear, units missing

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","reviewId":"pr_abc123","choices":[{"criterion":"reasoning","level":"full"},{"criterion":"units","level":"wrong"}],"comment":"Easy to follow; add the units."}
```

## `assign.upload_part`

Announce a part of your work (a file, a photo or a recording, up to 250 MB, at most 20) and get a signed, resumable (TUS) upload to send it straight to the file store within two hours: chunks of chunkSize bytes to endpoint, with the token in the x-signature header. Name the part in assign.submit once it is sent.

| | |
|---|---|
| Kind | command |
| Context | C7 |
| Version | 1.0.0 |
| HTTP | `POST /v1/assign/upload-part` |
| MCP | — |
| Scopes | `assign:write` |
| Emits | `PartUploaded` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "file",
        "photo",
        "audio"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "mime": {
      "type": "string",
      "pattern": "^[a-z0-9.+-]+/[a-z0-9.+-]+$",
      "maxLength": 120
    },
    "size": {
      "type": "integer",
      "minimum": 1,
      "maximum": 262144000
    }
  },
  "required": [
    "tenantId",
    "assignmentId",
    "kind",
    "name",
    "mime",
    "size"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "submissionId": {
      "type": "string",
      "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
    },
    "part": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "file",
            "photo",
            "audio"
          ]
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "mime": {
          "type": "string"
        },
        "size": {
          "type": "integer",
          "minimum": 1,
          "maximum": 262144000
        },
        "status": {
          "enum": [
            "pending",
            "uploaded"
          ]
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "uploadedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "url": {
          "type": "string"
        }
      },
      "required": [
        "id",
        "kind",
        "name",
        "mime",
        "size",
        "status",
        "createdAt"
      ],
      "additionalProperties": false
    },
    "upload": {
      "type": "object",
      "properties": {
        "endpoint": {
          "type": "string"
        },
        "bucket": {
          "type": "string"
        },
        "path": {
          "type": "string"
        },
        "token": {
          "type": "string"
        },
        "expiresAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "chunkSize": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "endpoint",
        "bucket",
        "path",
        "token",
        "expiresAt",
        "chunkSize"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "submissionId",
    "part",
    "upload"
  ],
  "additionalProperties": false
}
```

Example (learner): A photo of the worksheet

```json
{"tenantId":"tn_abc123","assignmentId":"as_abc123","kind":"photo","name":"page1.jpg","mime":"image/jpeg","size":2400000}
```
