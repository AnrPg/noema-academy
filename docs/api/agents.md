# Agents

Generated from the operation registry. Do not edit.

## `agents.acknowledge_warning`

Review a learner’s early warning (a person of the class’s staff): name the signals you saw (refused if the warning changed since), and decide — act (saying what you will do: talk with the learner, contact the family, refer to support, adjust the teaching, other), seen, or not a concern — with a note of your own. Nothing is sent or changed by it; you do what you decided. The review is kept; the learner and the family never see it.

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/acknowledge-warning` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `EarlyWarningReviewed` |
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
    "seen": {
      "type": "array",
      "items": {
        "enum": [
          "attendance_rate",
          "absences",
          "late_arrivals",
          "missing_work",
          "late_work",
          "grade_drop"
        ]
      },
      "minItems": 1,
      "maxItems": 6
    },
    "decision": {
      "enum": [
        "act",
        "seen",
        "not_a_concern"
      ]
    },
    "action": {
      "enum": [
        "talk_with_learner",
        "contact_family",
        "refer_support",
        "adjust_teaching",
        "other"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 1000
    }
  },
  "required": [
    "tenantId",
    "classId",
    "learnerId",
    "seen",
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
      "type": "string"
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
    "signals": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "attendance_rate",
              "absences",
              "late_arrivals",
              "missing_work",
              "late_work",
              "grade_drop"
            ]
          },
          "key": {
            "type": "string"
          },
          "params": {
            "type": "object",
            "description": "what was measured and the threshold it crossed"
          },
          "refs": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "kind",
          "key",
          "params",
          "refs"
        ],
        "additionalProperties": false
      }
    },
    "decision": {
      "enum": [
        "act",
        "seen",
        "not_a_concern"
      ]
    },
    "action": {
      "enum": [
        "talk_with_learner",
        "contact_family",
        "refer_support",
        "adjust_teaching",
        "other"
      ]
    },
    "note": {
      "type": "string"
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
    "id",
    "classId",
    "learnerId",
    "signals",
    "decision",
    "reviewedBy",
    "reviewedAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): I’ll talk with them tomorrow

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","learnerId":"p_learner1","seen":["missing_work","absences"],"decision":"act","action":"talk_with_learner"}
```

## `agents.choose_alternative`

The learner takes one of the alternatives instead of the proposed step: kept as an override on the decision’s record and in the learning log. Only a step with a record (an agent’s decision) is a decision to override: a step without one (a daily habit, a fallback) has nothing to override, and the app just opens the alternative.

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/choose-alternative` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `AlternativeChosen` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid`, `records.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "decision": {
      "type": "string",
      "pattern": "^dr_[0-9]{17}_[0-9a-f]{12}$"
    },
    "chose": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_.-]{0,60}$"
    },
    "target": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "description": "the alternative’s target, when it has one"
    }
  },
  "required": [
    "decision",
    "chose"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "record": {
      "type": "object",
      "description": "the DecisionRecord with the override"
    },
    "event": {
      "type": "string"
    }
  },
  "required": [
    "record",
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): Another angle instead

```json
{"decision":"dr_20261222080000000_0a1b2c3d4e5f","chose":"change_representation"}
```

## `agents.compare_interventions`

The interventions compared on their declared measure (applied ones only), by action and card, with a 95 % interval.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/compare-interventions` |
| MCP | — |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "action": {
      "type": "string",
      "maxLength": 60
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
    "interventions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "action": {
            "type": "string"
          },
          "detail": {
            "type": "string"
          },
          "n": {
            "type": "integer"
          },
          "mean": {
            "type": "number"
          },
          "low": {
            "type": "number"
          },
          "high": {
            "type": "number"
          }
        },
        "required": [
          "action",
          "detail",
          "n"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "interventions"
  ],
  "additionalProperties": false
}
```

Example (teacher): Which repairs worked

```json
{"action":"remediate"}
```

## `agents.decide_proposal`

A person decides a proposal that was only observed or put off: apply it now, or turn it down (recorded as an override).

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/decide-proposal` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `ProposalDecided` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `records.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 1
    },
    "decision": {
      "enum": [
        "apply",
        "reject"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "id",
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
    "record": {
      "type": "object",
      "description": "the DecisionRecord with the override"
    }
  },
  "required": [
    "record"
  ],
  "additionalProperties": false
}
```

Example (learner): Yes, show me that recheck

```json
{"id":"dr_20261222080000000_0a1b2c3d4e5f","decision":"apply"}
```

## `agents.explain_decision`

Why a learning helper did what it did, as the learner reads it: what happened, each reason, what held it back, and how to change it (i18n keys).

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/explain-decision` |
| MCP | `noema_agents_explain_decision` |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `records.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 1
    }
  },
  "required": [
    "id"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "agent": {
      "type": "string"
    },
    "action": {
      "type": "string"
    },
    "status": {
      "enum": [
        "applied",
        "observed",
        "deferred",
        "rejected"
      ]
    },
    "lines": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string"
          },
          "params": {
            "type": "object",
            "description": "the line’s params"
          }
        },
        "required": [
          "key",
          "params"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "agent",
    "status",
    "lines"
  ],
  "additionalProperties": false
}
```

Example (learner): Why this exercise

```json
{"id":"dr_20261222080000000_0a1b2c3d4e5f"}
```

## `agents.get_blackboard`

What the learning agents read now: the state of the last session, the metacognition stage, open hypotheses, the model’s plan, and every proposal.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-blackboard` |
| MCP | `noema_agents_get_blackboard` |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "day": {
      "type": "string"
    },
    "state": {
      "type": "object",
      "description": "the cognitive state of the last session and its indicators"
    },
    "stage": {
      "type": "integer"
    },
    "hypotheses": {
      "type": "integer"
    },
    "plan": {
      "type": "object",
      "description": "the learner model’s L4 plan: check, independent, remediate"
    },
    "proposals": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "a Proposal: agent, action, target, subject, reasons, detail (no score: it carries the model’s probabilities)"
      }
    }
  },
  "required": [
    "day",
    "state",
    "stage",
    "hypotheses",
    "plan",
    "proposals"
  ],
  "additionalProperties": false
}
```

Example (learner): What the helpers see

```json
{}
```

## `agents.get_decision_record`

One agent decision's record: inputs, versions, candidates, checks, reasons, outcome and overrides (AI Act art. 12).

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-decision-record` |
| MCP | `noema_agents_get_decision_record` |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `records.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 1
    }
  },
  "required": [
    "id"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "record": {
      "type": "object",
      "description": "a DecisionRecord (src/features/compliance/domain/decision-record.ts)"
    }
  },
  "required": [
    "record"
  ],
  "additionalProperties": false
}
```

Example (learner): Why was this exercise chosen

```json
{"id":"dr_0001"}
```

## `agents.get_next_activity`

The next activity of today’s session (Today › Continue): the first step not done yet, why it comes now, 2–3 alternatives, and the context (placement, back after an absence, stage).

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-next-activity` |
| MCP | `noema_agents_get_next_activity` |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "minutes": {
      "enum": [
        5,
        10,
        15,
        25,
        40
      ]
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
    "step": {
      "type": [
        "object",
        "null"
      ],
      "description": "a Step of the blueprint (kind, target, subject, why, params, term, record), or null when the session is done"
    },
    "phase": {
      "type": "string"
    },
    "why": {
      "type": "object",
      "properties": {
        "code": {
          "type": "string"
        },
        "key": {
          "type": "string"
        },
        "params": {
          "type": "object",
          "description": "the reason’s params (its text’s placeholders)"
        }
      },
      "required": [
        "code",
        "key"
      ],
      "additionalProperties": false
    },
    "alternatives": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "type": "string"
          },
          "target": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          },
          "why": {
            "type": "object",
            "properties": {
              "code": {
                "type": "string"
              },
              "key": {
                "type": "string"
              },
              "params": {
                "type": "object",
                "description": "the reason’s params (its text’s placeholders)"
              }
            },
            "required": [
              "code",
              "key"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "kind",
          "why"
        ],
        "additionalProperties": false
      }
    },
    "done": {
      "type": "integer"
    },
    "total": {
      "type": "integer"
    },
    "context": {
      "type": "object",
      "properties": {
        "stage": {
          "type": "integer"
        },
        "state": {
          "type": "string"
        },
        "absentDays": {
          "type": "integer"
        },
        "placement": {
          "type": "boolean"
        }
      },
      "required": [
        "stage",
        "state",
        "placement"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "why",
    "alternatives",
    "done",
    "total",
    "context"
  ],
  "additionalProperties": false
}
```

Example (learner): What next

```json
{}
```

## `agents.get_outcomes`

Per agent, the measured outcome of what it applied against its shadow (what it only observed), and whether a promotion would be allowed.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-outcomes` |
| MCP | — |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "agent": {
      "enum": [
        "memory",
        "errors",
        "diagnosis",
        "planner",
        "metacog",
        "wellbeing",
        "feedback",
        "quality",
        "pedagogy",
        "outcomes"
      ]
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
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "agent": {
            "type": "string"
          },
          "applied": {
            "type": "object",
            "properties": {
              "n": {
                "type": "integer"
              },
              "mean": {
                "type": "number"
              }
            },
            "required": [
              "n"
            ],
            "additionalProperties": false
          },
          "observed": {
            "type": "object",
            "properties": {
              "n": {
                "type": "integer"
              },
              "mean": {
                "type": "number"
              }
            },
            "required": [
              "n"
            ],
            "additionalProperties": false
          },
          "lift": {
            "type": "number"
          }
        },
        "required": [
          "agent",
          "applied",
          "observed"
        ],
        "additionalProperties": false
      }
    },
    "measured": {
      "type": "integer"
    }
  },
  "required": [
    "outcomes",
    "measured"
  ],
  "additionalProperties": false
}
```

Example (learner): Does the memory helper help

```json
{"agent":"memory"}
```

## `agents.get_session_blueprint`

Today’s session blueprint from the decisions already recorded (phases, lanes, each step with its reason and pedagogy term).

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-session-blueprint` |
| MCP | `noema_agents_get_session_blueprint` |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "minutes": {
      "enum": [
        5,
        10,
        15,
        25,
        40
      ]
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
    "blueprint": {
      "type": "object",
      "description": "a Blueprint (src/features/agents/domain/session.ts): day, minutes, lanes, phases with their steps"
    },
    "planned": {
      "type": "string",
      "description": "when today’s plan was made, or empty"
    }
  },
  "required": [
    "blueprint",
    "planned"
  ],
  "additionalProperties": false
}
```

Example (learner): What today’s session looks like

```json
{}
```

## `agents.get_wellbeing_alert`

One wellbeing alert explained (a counsellor or a wellbeing alert reviewer whose role reaches the learner): each signal with what was measured, the school’s threshold and the hand-ins or lessons it rests on; what it does not say (nothing about feelings, nothing read of what the learner wrote); its history of reviews and notes; and what you may do next.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-wellbeing-alert` |
| MCP | — |
| Scopes | `agents:read` |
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
    "alertId": {
      "type": "string",
      "pattern": "^wa_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "alertId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "alert": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^wa_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "status": {
          "enum": [
            "new",
            "acknowledged",
            "escalated",
            "contacted",
            "dismissed"
          ]
        },
        "origin": {
          "enum": [
            "scan",
            "agent"
          ]
        },
        "signals": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "activity_drop",
                  "attendance_drop",
                  "late_nights"
                ]
              },
              "key": {
                "type": "string"
              },
              "params": {
                "type": "object",
                "additionalProperties": {
                  "type": "number"
                }
              },
              "refs": {
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 100
                },
                "maxItems": 50
              }
            },
            "required": [
              "kind",
              "key",
              "params",
              "refs"
            ],
            "additionalProperties": false
          }
        },
        "raisedAt": {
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
        "reviewed": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "learnerId",
        "status",
        "origin",
        "signals",
        "raisedAt",
        "updatedAt",
        "revision",
        "reviewed"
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
            "pattern": "^wv_[A-Za-z0-9_-]{6,64}$"
          },
          "action": {
            "enum": [
              "acknowledge",
              "dismiss",
              "note",
              "escalate",
              "contact"
            ]
          },
          "routedTo": {
            "enum": [
              "counsellor",
              "learner",
              "guardians",
              "teachers"
            ]
          },
          "recipients": {
            "type": "integer",
            "minimum": 0
          },
          "note": {
            "type": "string",
            "maxLength": 2000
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
          "id",
          "action",
          "recipients",
          "note",
          "reviewedBy",
          "reviewedAt"
        ],
        "additionalProperties": false
      }
    },
    "thresholds": {
      "type": "object",
      "properties": {
        "windowDays": {
          "type": "integer",
          "minimum": 14,
          "maximum": 90
        },
        "activityDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minActivity": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "attendanceDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minLessons": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "lateNights": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 100
        },
        "nightFrom": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "nightTo": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "minSignals": {
          "type": "integer",
          "minimum": 1,
          "maximum": 3
        }
      },
      "required": [
        "windowDays",
        "activityDrop",
        "minActivity",
        "attendanceDrop",
        "minLessons",
        "lateNights",
        "nightFrom",
        "nightTo",
        "minSignals"
      ],
      "additionalProperties": false
    },
    "explanation": {
      "type": "object",
      "properties": {
        "key": {
          "type": "string"
        },
        "not": {
          "type": "string"
        }
      },
      "required": [
        "key",
        "not"
      ],
      "additionalProperties": false
    },
    "youMay": {
      "type": "object",
      "properties": {
        "review": {
          "type": "boolean"
        },
        "escalate": {
          "type": "boolean"
        },
        "contact": {
          "type": "boolean"
        }
      },
      "required": [
        "review",
        "escalate",
        "contact"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "alert",
    "history",
    "thresholds",
    "explanation",
    "youMay"
  ],
  "additionalProperties": false
}
```

Example (teacher): Why this alert

```json
{"tenantId":"tn_abc123","alertId":"wa_abc12345"}
```

## `agents.get_wellbeing_rules`

The school’s wellbeing thresholds (any member: they say nothing about anyone): the days looked back on, the drop of handed-in work and of attendance between the earlier and the recent half that counts, how many hand-ins at night (and when the night is, in the school’s time), and how many signals make an alert. Defaults until someone sets them.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/get-wellbeing-rules` |
| MCP | — |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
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
    "thresholds": {
      "type": "object",
      "properties": {
        "windowDays": {
          "type": "integer",
          "minimum": 14,
          "maximum": 90
        },
        "activityDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minActivity": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "attendanceDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minLessons": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "lateNights": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 100
        },
        "nightFrom": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "nightTo": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "minSignals": {
          "type": "integer",
          "minimum": 1,
          "maximum": 3
        }
      },
      "required": [
        "windowDays",
        "activityDrop",
        "minActivity",
        "attendanceDrop",
        "minLessons",
        "lateNights",
        "nightFrom",
        "nightTo",
        "minSignals"
      ],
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
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "thresholds",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): The thresholds in force

```json
{"tenantId":"tn_abc123"}
```

## `agents.list_proposals`

The agents’ decisions on the device, newest first: what each proposed, what the governor did with it, and why.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/list-proposals` |
| MCP | `noema_agents_list_proposals` |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "agent": {
      "enum": [
        "memory",
        "errors",
        "diagnosis",
        "planner",
        "metacog",
        "wellbeing",
        "feedback",
        "quality",
        "pedagogy",
        "outcomes"
      ]
    },
    "status": {
      "enum": [
        "applied",
        "observed",
        "deferred",
        "rejected"
      ]
    },
    "since": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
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
    "proposals": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "at": {
            "type": "string"
          },
          "agent": {
            "type": "string"
          },
          "action": {
            "type": "string"
          },
          "target": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          },
          "status": {
            "enum": [
              "applied",
              "observed",
              "deferred",
              "rejected"
            ]
          },
          "reasons": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "code": {
                  "type": "string"
                },
                "key": {
                  "type": "string"
                },
                "params": {
                  "type": "object",
                  "description": "the reason’s params"
                },
                "refs": {
                  "type": "array",
                  "items": {
                    "type": "string"
                  }
                }
              },
              "required": [
                "code",
                "key"
              ],
              "additionalProperties": false
            }
          },
          "overridden": {
            "type": "integer"
          }
        },
        "required": [
          "id",
          "at",
          "agent",
          "action",
          "status",
          "reasons",
          "overridden"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "proposals"
  ],
  "additionalProperties": false
}
```

Example (learner): What was put off today

```json
{"status":"deferred"}
```

## `agents.list_warnings`

Early warnings, as suggestions to the staff only (never shown to the learner or the family): for a class (its teachers, whoever oversees it, a manager), each learner’s warning — new or reviewed — with its explainable signals (attendance, missing or late work, a drop of the grades, each with what was measured, the school’s threshold and the records it rests on); without a class, the weekly digest: how many suggestions each class you teach has (a manager: every class), counts only. No emotion, camera or voice is read. A person decides what to do (agents.acknowledge_warning).

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/list-warnings` |
| MCP | — |
| Scopes | `agents:read` |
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
            "type": "string"
          },
          "suggestions": {
            "type": "integer",
            "minimum": 0
          },
          "new": {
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
                "warning": {
                  "type": [
                    "object",
                    "null"
                  ],
                  "properties": {
                    "status": {
                      "enum": [
                        "new",
                        "reviewed"
                      ]
                    },
                    "signals": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "kind": {
                            "enum": [
                              "attendance_rate",
                              "absences",
                              "late_arrivals",
                              "missing_work",
                              "late_work",
                              "grade_drop"
                            ]
                          },
                          "key": {
                            "type": "string"
                          },
                          "params": {
                            "type": "object",
                            "description": "what was measured and the threshold it crossed"
                          },
                          "refs": {
                            "type": "array",
                            "items": {
                              "type": "string"
                            }
                          }
                        },
                        "required": [
                          "kind",
                          "key",
                          "params",
                          "refs"
                        ],
                        "additionalProperties": false
                      }
                    },
                    "review": {
                      "type": "object",
                      "properties": {
                        "id": {
                          "type": "string"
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
                        "signals": {
                          "type": "array",
                          "items": {
                            "type": "object",
                            "properties": {
                              "kind": {
                                "enum": [
                                  "attendance_rate",
                                  "absences",
                                  "late_arrivals",
                                  "missing_work",
                                  "late_work",
                                  "grade_drop"
                                ]
                              },
                              "key": {
                                "type": "string"
                              },
                              "params": {
                                "type": "object",
                                "description": "what was measured and the threshold it crossed"
                              },
                              "refs": {
                                "type": "array",
                                "items": {
                                  "type": "string"
                                }
                              }
                            },
                            "required": [
                              "kind",
                              "key",
                              "params",
                              "refs"
                            ],
                            "additionalProperties": false
                          }
                        },
                        "decision": {
                          "enum": [
                            "act",
                            "seen",
                            "not_a_concern"
                          ]
                        },
                        "action": {
                          "enum": [
                            "talk_with_learner",
                            "contact_family",
                            "refer_support",
                            "adjust_teaching",
                            "other"
                          ]
                        },
                        "note": {
                          "type": "string"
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
                        "id",
                        "classId",
                        "learnerId",
                        "signals",
                        "decision",
                        "reviewedBy",
                        "reviewedAt"
                      ],
                      "additionalProperties": false
                    }
                  },
                  "required": [
                    "status",
                    "signals"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "learnerId",
                "warning"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "title",
          "suggestions",
          "new"
        ],
        "additionalProperties": false
      }
    },
    "thresholds": {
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
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "classes",
    "at"
  ],
  "additionalProperties": false
}
```

Example (teacher): Who needs a look in 3B

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

Example (admin): This week’s digest

```json
{"tenantId":"tn_abc123"}
```

## `agents.list_wellbeing_alerts`

The wellbeing alerts of the learners your role reaches, newest change first (a counsellor or a wellbeing alert reviewer only; open ones unless statuses or open: false say otherwise), each with its signals and status, and the counts per status. Nobody else sees them.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/agents/list-wellbeing-alerts` |
| MCP | — |
| Scopes | `agents:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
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
    "statuses": {
      "type": "array",
      "items": {
        "enum": [
          "new",
          "acknowledged",
          "escalated",
          "contacted",
          "dismissed"
        ]
      },
      "minItems": 1,
      "maxItems": 5
    },
    "open": {
      "type": "boolean"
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
    "alerts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^wa_[A-Za-z0-9_-]{6,64}$"
          },
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "status": {
            "enum": [
              "new",
              "acknowledged",
              "escalated",
              "contacted",
              "dismissed"
            ]
          },
          "origin": {
            "enum": [
              "scan",
              "agent"
            ]
          },
          "signals": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "activity_drop",
                    "attendance_drop",
                    "late_nights"
                  ]
                },
                "key": {
                  "type": "string"
                },
                "params": {
                  "type": "object",
                  "additionalProperties": {
                    "type": "number"
                  }
                },
                "refs": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "maxLength": 100
                  },
                  "maxItems": 50
                }
              },
              "required": [
                "kind",
                "key",
                "params",
                "refs"
              ],
              "additionalProperties": false
            }
          },
          "raisedAt": {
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
          "reviewed": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "learnerId",
          "status",
          "origin",
          "signals",
          "raisedAt",
          "updatedAt",
          "revision",
          "reviewed"
        ],
        "additionalProperties": false
      }
    },
    "counts": {
      "type": "object",
      "additionalProperties": {
        "type": "integer"
      }
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "alerts",
    "counts",
    "at"
  ],
  "additionalProperties": false
}
```

Example (teacher): The review cards

```json
{"tenantId":"tn_abc123"}
```

## `agents.override`

A person changes an agent’s decision (another action, or none); the record keeps the decision and the override (AI Act art. 14).

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/override` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `AgentDecisionOverridden` |
| Errors | `auth.forbidden`, `input.invalid`, `records.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 1
    },
    "to": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "note": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "id",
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
    "record": {
      "type": "object",
      "description": "the DecisionRecord with the override"
    }
  },
  "required": [
    "record"
  ],
  "additionalProperties": false
}
```

Example (learner): Not this today

```json
{"id":"dr_20261222080000000_0a1b2c3d4e5f","to":"none"}
```

## `agents.plan_session`

Plan today’s session: every agent proposes, the governor decides (limits, budget, quiet mode, rollout) and records each decision; the blueprint follows.

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/plan-session` |
| MCP | `noema_agents_plan_session` |
| Scopes | `agents:write` |
| Emits | `SessionPlanned` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "minutes": {
      "enum": [
        5,
        10,
        15,
        25,
        40
      ]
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
    "blueprint": {
      "type": "object",
      "description": "a Blueprint (src/features/agents/domain/session.ts): day, minutes, lanes, phases with their steps"
    },
    "records": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "counts": {
      "type": "object",
      "properties": {
        "applied": {
          "type": "integer"
        },
        "observed": {
          "type": "integer"
        },
        "deferred": {
          "type": "integer"
        },
        "rejected": {
          "type": "integer"
        }
      },
      "required": [
        "applied",
        "observed",
        "deferred",
        "rejected"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "blueprint",
    "records",
    "counts"
  ],
  "additionalProperties": false
}
```

Example (learner): A 15-minute session

```json
{"minutes":15}
```

## `agents.review_wellbeing_alert`

Review a wellbeing alert (a counsellor or a wellbeing alert reviewer, a person): acknowledge it (seen; watch), dismiss it (not a concern), or add a note. The review and the note stay in the alert’s history, seen only by the two roles; nothing is sent.

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/review-wellbeing-alert` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `WellbeingAlertReviewed` |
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
    "alertId": {
      "type": "string",
      "pattern": "^wa_[A-Za-z0-9_-]{6,64}$"
    },
    "decision": {
      "enum": [
        "acknowledge",
        "dismiss",
        "note"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 2000
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "alertId",
    "decision",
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
    "alert": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^wa_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "status": {
          "enum": [
            "new",
            "acknowledged",
            "escalated",
            "contacted",
            "dismissed"
          ]
        },
        "origin": {
          "enum": [
            "scan",
            "agent"
          ]
        },
        "signals": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "activity_drop",
                  "attendance_drop",
                  "late_nights"
                ]
              },
              "key": {
                "type": "string"
              },
              "params": {
                "type": "object",
                "additionalProperties": {
                  "type": "number"
                }
              },
              "refs": {
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 100
                },
                "maxItems": 50
              }
            },
            "required": [
              "kind",
              "key",
              "params",
              "refs"
            ],
            "additionalProperties": false
          }
        },
        "raisedAt": {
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
        "reviewed": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "learnerId",
        "status",
        "origin",
        "signals",
        "raisedAt",
        "updatedAt",
        "revision",
        "reviewed"
      ],
      "additionalProperties": false
    },
    "review": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^wv_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "acknowledge",
            "dismiss",
            "note",
            "escalate",
            "contact"
          ]
        },
        "routedTo": {
          "enum": [
            "counsellor",
            "learner",
            "guardians",
            "teachers"
          ]
        },
        "recipients": {
          "type": "integer",
          "minimum": 0
        },
        "note": {
          "type": "string",
          "maxLength": 2000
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
        "id",
        "action",
        "recipients",
        "note",
        "reviewedBy",
        "reviewedAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "alert",
    "review"
  ],
  "additionalProperties": false
}
```

Example (teacher): Seen; I’ll keep an eye on it

```json
{"tenantId":"tn_abc123","alertId":"wa_abc12345","decision":"acknowledge","note":"Exams week.","revision":1}
```

## `agents.route_wellbeing_alert`

Take a wellbeing alert further (a person): to the counsellors whose role reaches the learner (escalate: they are told and see the alert), or — a counsellor only, after the alert was reviewed, with the reason written down — invite the learner, their guardians or their teachers to talk. The invitation says only who would like to talk and about whom: never a signal, a note or that there was an alert.

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/route-wellbeing-alert` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `WellbeingAlertRouted` |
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
    "alertId": {
      "type": "string",
      "pattern": "^wa_[A-Za-z0-9_-]{6,64}$"
    },
    "to": {
      "enum": [
        "counsellor",
        "learner",
        "guardians",
        "teachers"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 2000
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "alertId",
    "to",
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
    "alert": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^wa_[A-Za-z0-9_-]{6,64}$"
        },
        "learnerId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "status": {
          "enum": [
            "new",
            "acknowledged",
            "escalated",
            "contacted",
            "dismissed"
          ]
        },
        "origin": {
          "enum": [
            "scan",
            "agent"
          ]
        },
        "signals": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "activity_drop",
                  "attendance_drop",
                  "late_nights"
                ]
              },
              "key": {
                "type": "string"
              },
              "params": {
                "type": "object",
                "additionalProperties": {
                  "type": "number"
                }
              },
              "refs": {
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 100
                },
                "maxItems": 50
              }
            },
            "required": [
              "kind",
              "key",
              "params",
              "refs"
            ],
            "additionalProperties": false
          }
        },
        "raisedAt": {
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
        "reviewed": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "learnerId",
        "status",
        "origin",
        "signals",
        "raisedAt",
        "updatedAt",
        "revision",
        "reviewed"
      ],
      "additionalProperties": false
    },
    "review": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^wv_[A-Za-z0-9_-]{6,64}$"
        },
        "action": {
          "enum": [
            "acknowledge",
            "dismiss",
            "note",
            "escalate",
            "contact"
          ]
        },
        "routedTo": {
          "enum": [
            "counsellor",
            "learner",
            "guardians",
            "teachers"
          ]
        },
        "recipients": {
          "type": "integer",
          "minimum": 0
        },
        "note": {
          "type": "string",
          "maxLength": 2000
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
        "id",
        "action",
        "recipients",
        "note",
        "reviewedBy",
        "reviewedAt"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "alert",
    "review"
  ],
  "additionalProperties": false
}
```

Example (teacher): Hand it to the counsellor

```json
{"tenantId":"tn_abc123","alertId":"wa_abc12345","to":"counsellor","revision":2}
```

## `agents.scan_wellbeing`

Look for wellbeing signals among the learners your wellbeing role reaches (a counsellor or a wellbeing alert reviewer, or an agent for them): from the times of hand-ins and the marks of attendance only, against the school’s thresholds. A learner with signals gets a new alert — a draft until a person reviews it, marked as an agent’s when an agent scanned — or their open alert is updated. Answers counts only. No emotion, camera, voice or text is read.

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/scan-wellbeing` |
| MCP | `noema_agents_scan_wellbeing` |
| Scopes | `agents:write` |
| Emits | `WellbeingScanned` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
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
    "learners": {
      "type": "integer",
      "minimum": 0
    },
    "raised": {
      "type": "integer",
      "minimum": 0
    },
    "updated": {
      "type": "integer",
      "minimum": 0
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "learners",
    "raised",
    "updated",
    "at"
  ],
  "additionalProperties": false
}
```

Example (agent): This week’s scan

```json
{"tenantId":"tn_abc123"}
```

## `agents.set_rollout_mode`

The rollout mode of one learning agent for this learner: off, only watching, or suggesting (soft or hard).

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/set-rollout-mode` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `RolloutModeSet` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid`, `settings.locked`, `settings.out_of_range` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "agent": {
      "enum": [
        "memory",
        "errors",
        "diagnosis",
        "planner",
        "metacog",
        "wellbeing",
        "feedback",
        "quality",
        "pedagogy",
        "outcomes"
      ]
    },
    "mode": {
      "enum": [
        "disabled",
        "observe_only",
        "soft_block",
        "hard_block"
      ]
    }
  },
  "required": [
    "agent",
    "mode"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "event": {
      "type": "string"
    },
    "agent": {
      "type": "string"
    },
    "mode": {
      "enum": [
        "disabled",
        "observe_only",
        "soft_block",
        "hard_block"
      ]
    }
  },
  "required": [
    "event",
    "agent",
    "mode"
  ],
  "additionalProperties": false
}
```

Example (learner): Let the memory helper suggest

```json
{"agent":"memory","mode":"soft_block"}
```

## `agents.set_wellbeing_rules`

Set the school’s wellbeing thresholds (the counsellor of the whole school, or a manager): what is not given keeps its value; null switches a signal off.

| | |
|---|---|
| Kind | command |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `POST /v1/agents/set-wellbeing-rules` |
| MCP | — |
| Scopes | `agents:write` |
| Emits | `WellbeingRulesSet` |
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
    "thresholds": {
      "type": "object",
      "properties": {
        "windowDays": {
          "type": "integer",
          "minimum": 14,
          "maximum": 90
        },
        "activityDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minActivity": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "attendanceDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minLessons": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "lateNights": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 100
        },
        "nightFrom": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "nightTo": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "minSignals": {
          "type": "integer",
          "minimum": 1,
          "maximum": 3
        }
      },
      "additionalProperties": false
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "thresholds",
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
    "thresholds": {
      "type": "object",
      "properties": {
        "windowDays": {
          "type": "integer",
          "minimum": 14,
          "maximum": 90
        },
        "activityDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minActivity": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "attendanceDrop": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 10000
        },
        "minLessons": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "lateNights": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 1,
          "maximum": 100
        },
        "nightFrom": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "nightTo": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1439
        },
        "minSignals": {
          "type": "integer",
          "minimum": 1,
          "maximum": 3
        }
      },
      "required": [
        "windowDays",
        "activityDrop",
        "minActivity",
        "attendanceDrop",
        "minLessons",
        "lateNights",
        "nightFrom",
        "nightTo",
        "minSignals"
      ],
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
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "thresholds",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Three late nights are enough

```json
{"tenantId":"tn_abc123","thresholds":{"lateNights":3},"revision":0}
```
