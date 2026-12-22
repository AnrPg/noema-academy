# Learning

Generated from the operation registry. Do not edit.

## `learn.answer_probe`

Answer a discriminating probe the diagnosis chose: an answer that counts as diagnostic evidence, never as a grade.

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/answer-probe` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `ProbeAnswered` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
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
    "item": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "ok": {
      "type": "boolean"
    },
    "conf": {
      "enum": [
        "sure",
        "think",
        "guess"
      ]
    },
    "option": {
      "type": "integer",
      "minimum": 0
    },
    "answer": {
      "type": "string",
      "maxLength": 100
    },
    "ms": {
      "type": "integer",
      "minimum": 0,
      "maximum": 86400000
    }
  },
  "required": [
    "subject",
    "item",
    "ok"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): The probe that separates two hypotheses

```json
{"subject":"dna","item":"ch2-q9","ok":true,"option":0,"conf":"think"}
```

## `learn.answer_what_happened`

The learner’s own answer to “what happened?” after a wrong answer (one tap): it weighs on the diagnosis, never decides it.

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/answer-what-happened` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `ErrorCauseReported` |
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
    "item": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "cause": {
      "enum": [
        "didnt_know",
        "confused",
        "not_noticed",
        "thought_other",
        "interface",
        "other"
      ]
    },
    "answer": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9._:-]{7,99}$",
      "description": "the wrong answer’s event id"
    },
    "with": {
      "type": "string",
      "maxLength": 120,
      "description": "what it was confused with (an id)"
    }
  },
  "required": [
    "subject",
    "item",
    "cause"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): Confused two neighbours

```json
{"subject":"dna","item":"ch2-q4","cause":"confused","with":"L-transcription"}
```

## `learn.choose_study_method`

The study method of the next session (metacognition stage 3): one of the practice modes the app has; its outcome is measured.

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/choose-study-method` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `StudyMethodChosen` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "method": {
      "enum": [
        "round",
        "boss",
        "lightning",
        "mixed",
        "mistakes",
        "review",
        "cards",
        "reading",
        "exam"
      ]
    },
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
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
    "event": {
      "type": "string"
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): Mixed practice today

```json
{"method":"mixed"}
```

## `learn.explain_hypothesis`

One hypothesis explained: the observation and the next step first, then the evidence for and against (i18n keys, the learner’s language).

| | |
|---|---|
| Kind | query |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/explain-hypothesis` |
| MCP | `noema_learn_explain_hypothesis` |
| Scopes | `learn:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 3,
      "maxLength": 300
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
    "hypothesis": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string"
        },
        "subject": {
          "type": "string"
        },
        "learnable": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "gap",
            "misconception",
            "interference",
            "prerequisite",
            "slip"
          ]
        },
        "target": {
          "type": "string"
        },
        "state": {
          "enum": [
            "investigating",
            "supported",
            "remediating",
            "rechecking",
            "resolved",
            "rejected",
            "invalidated"
          ]
        },
        "support": {
          "enum": [
            "weak",
            "moderate",
            "strong"
          ]
        },
        "evidence": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "against": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "since": {
          "type": "string"
        },
        "last": {
          "type": "string"
        },
        "relapses": {
          "type": "integer"
        },
        "recheckDue": {
          "type": "string"
        },
        "disputed": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "subject",
        "learnable",
        "kind",
        "target",
        "state",
        "support",
        "evidence",
        "against",
        "since",
        "last",
        "relapses",
        "disputed"
      ],
      "additionalProperties": false
    },
    "next": {
      "type": "object",
      "properties": {
        "intervention": {
          "type": "string"
        },
        "card": {
          "type": "string"
        },
        "technique": {
          "type": "string"
        },
        "material": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "type": "string"
              },
              "ref": {
                "type": "string"
              }
            },
            "required": [
              "kind",
              "ref"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "intervention"
      ],
      "additionalProperties": false
    },
    "explanation": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string"
          },
          "params": {
            "type": "object",
            "description": "the line’s params (a value starting with \"@\" is itself a key)"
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
    "hypothesis",
    "next",
    "explanation"
  ],
  "additionalProperties": false
}
```

Example (learner): Why the app thinks so

```json
{"id":"h:dna|L-force|misconception|heat-fluid"}
```

## `learn.get_evidence`

The evidence behind the learner’s state, each piece with its observation condition (independent, supported, invalid …).

| | |
|---|---|
| Kind | query |
| Context | C14 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-evidence` |
| MCP | — |
| Scopes | `learn:read` |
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
    "item": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "learnable": {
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
    "evidence": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          },
          "item": {
            "type": "string"
          },
          "learnable": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "answer",
              "activity",
              "card",
              "tutor"
            ]
          },
          "at": {
            "type": "integer"
          },
          "day": {
            "type": "string"
          },
          "ok": {
            "type": "boolean"
          },
          "condition": {
            "enum": [
              "independent",
              "supported",
              "after_reveal",
              "repeat",
              "diagnostic",
              "graded",
              "self_report",
              "invalid"
            ]
          },
          "help": {
            "type": "integer"
          },
          "family": {
            "type": "string"
          },
          "counted": {
            "type": "boolean"
          },
          "w": {
            "type": "number"
          },
          "invalid": {
            "enum": [
              "item_defect",
              "interface_barrier"
            ]
          }
        },
        "required": [
          "id",
          "subject",
          "item",
          "learnable",
          "kind",
          "at",
          "day",
          "ok",
          "condition",
          "help",
          "family",
          "counted",
          "w"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "evidence"
  ],
  "additionalProperties": false
}
```

Example (learner): The evidence of one exercise

```json
{"subject":"dna","item":"ch2-q4"}
```

## `learn.get_failure_trace`

Why an exercise keeps going wrong: its evidence with conditions, how each wrong answer reads in the error ontology, its learnable’s state.

| | |
|---|---|
| Kind | query |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-failure-trace` |
| MCP | `noema_learn_get_failure_trace` |
| Scopes | `learn:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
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
    "item": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "subject",
    "item"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "subject": {
      "type": "string"
    },
    "item": {
      "type": "string"
    },
    "learnable": {
      "type": "string"
    },
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "one piece of evidence and how it reads"
      }
    },
    "state": {
      "type": "object",
      "description": "the learnable’s mastery"
    }
  },
  "required": [
    "subject",
    "item",
    "learnable",
    "steps"
  ],
  "additionalProperties": false
}
```

Example (learner): An exercise never answered

```json
{"subject":"dna","item":"ch9-q1"}
```

## `learn.get_learner_model`

The learner model, layer by layer (L1 signals, L2 evidence and mastery, L3 errors and misconceptions, L4 proposals).

| | |
|---|---|
| Kind | query |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-learner-model` |
| MCP | `noema_learn_get_learner_model` |
| Scopes | `learn:read` |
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
    "format": {
      "type": "string"
    },
    "versions": {
      "type": "object",
      "description": "the version of each layer"
    },
    "through": {
      "type": "string"
    },
    "layers": {
      "type": "object",
      "description": "L1–L4 of the learner model"
    }
  },
  "required": [
    "format",
    "versions",
    "through"
  ],
  "additionalProperties": false
}
```

Example (learner): The model of one subject

```json
{"subject":"dna"}
```

## `learn.get_metacog_profile`

The learner’s metacognition: stage and where it comes from, calibration (Brier, ECE, bias, resolution), JOL, help seeking, study methods, micro-lessons, timeline.

| | |
|---|---|
| Kind | query |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-metacog-profile` |
| MCP | `noema_learn_get_metacog_profile` |
| Scopes | `learn:read` |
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
    "profile": {
      "type": "object",
      "description": "a MetacogProfile (src/features/study/domain/learner/l3/metacog.ts)"
    },
    "lessons": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "lesson": {
            "type": "string"
          },
          "why": {
            "type": "string"
          }
        },
        "required": [
          "lesson",
          "why"
        ],
        "additionalProperties": false
      }
    },
    "timeline": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "a TimelineWeek"
      }
    }
  },
  "required": [
    "profile",
    "lessons",
    "timeline"
  ],
  "additionalProperties": false
}
```

Example (learner): How well do I know what I know

```json
{}
```

## `learn.get_misconception_map`

The misconceptions the learner’s wrong answers point at (tagged distractors and exam traps), most frequent first.

| | |
|---|---|
| Kind | query |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-misconception-map` |
| MCP | — |
| Scopes | `learn:read` |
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
    "misconceptions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "misconception": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          },
          "n": {
            "type": "integer"
          },
          "items": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "learnables": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "first": {
            "type": "string"
          },
          "last": {
            "type": "string"
          }
        },
        "required": [
          "misconception",
          "subject",
          "n",
          "items",
          "learnables",
          "first",
          "last"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "misconceptions"
  ],
  "additionalProperties": false
}
```

Example (learner): One misconception, seen twice

```json
{"subject":"physics"}
```

## `learn.get_progress`

The learner’s progress (Progress tabs): each learnable’s state (mastered, learning, needs a check, not started), open mistakes by kind, retention, this week against last, and whether a level test is due.

| | |
|---|---|
| Kind | query |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-progress` |
| MCP | `noema_learn_get_progress` |
| Scopes | `learn:read` |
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
    "skills": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "subject": {
            "type": "string"
          },
          "learnable": {
            "type": "string"
          },
          "chapter": {
            "type": "string"
          },
          "status": {
            "enum": [
              "mastered",
              "learning",
              "needs_check",
              "not_started"
            ]
          },
          "label": {
            "type": "string"
          },
          "n": {
            "type": "integer"
          }
        },
        "required": [
          "subject",
          "learnable",
          "status",
          "n"
        ],
        "additionalProperties": false
      }
    },
    "mistakes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "type": "string"
          },
          "open": {
            "type": "integer"
          }
        },
        "required": [
          "kind",
          "open"
        ],
        "additionalProperties": false
      }
    },
    "retention": {
      "type": "object",
      "properties": {
        "learnt": {
          "type": "integer"
        },
        "held": {
          "type": "integer"
        },
        "share": {
          "type": "number"
        }
      },
      "required": [
        "learnt",
        "held"
      ],
      "additionalProperties": false
    },
    "week": {
      "type": "object",
      "description": "this week and last: answers, right, days with study"
    },
    "mastery": {
      "type": "object",
      "properties": {
        "mastered": {
          "type": "integer"
        },
        "total": {
          "type": "integer"
        },
        "levelTest": {
          "type": "boolean"
        }
      },
      "required": [
        "mastered",
        "total",
        "levelTest"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "skills",
    "mistakes",
    "retention",
    "week",
    "mastery"
  ],
  "additionalProperties": false
}
```

Example (learner): How am I doing in this subject

```json
{"subject":"dna"}
```

## `learn.get_signals`

The learner’s signals (retention, pace, kind of errors, gaps, calibration, fatigue, boredom), rebuilt from the log.

| | |
|---|---|
| Kind | query |
| Context | C14 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-signals` |
| MCP | — |
| Scopes | `learn:read` |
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
    "signals": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "signal": {
            "type": "string"
          },
          "version": {
            "type": "integer"
          },
          "scope": {
            "type": "string"
          },
          "value": {
            "type": "number"
          },
          "level": {
            "enum": [
              "low",
              "typical",
              "high",
              "unknown"
            ]
          },
          "n": {
            "type": "integer"
          },
          "through": {
            "type": "string"
          }
        },
        "required": [
          "signal",
          "version",
          "scope",
          "value",
          "level",
          "n",
          "through"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "signals"
  ],
  "additionalProperties": false
}
```

Example (learner): Signals of one subject

```json
{"subject":"dna"}
```

## `learn.list_hypotheses`

The hypotheses about the causes of the learner’s errors (gap, misconception, interference, prerequisite, slip) and their state.

| | |
|---|---|
| Kind | query |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/list-hypotheses` |
| MCP | `noema_learn_list_hypotheses` |
| Scopes | `learn:read` |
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
    "open": {
      "type": "boolean",
      "description": "only those still open (default: all)"
    },
    "state": {
      "enum": [
        "investigating",
        "supported",
        "remediating",
        "rechecking",
        "resolved",
        "rejected",
        "invalidated"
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
    "hypotheses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          },
          "learnable": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "gap",
              "misconception",
              "interference",
              "prerequisite",
              "slip"
            ]
          },
          "target": {
            "type": "string"
          },
          "state": {
            "enum": [
              "investigating",
              "supported",
              "remediating",
              "rechecking",
              "resolved",
              "rejected",
              "invalidated"
            ]
          },
          "support": {
            "enum": [
              "weak",
              "moderate",
              "strong"
            ]
          },
          "evidence": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "against": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "since": {
            "type": "string"
          },
          "last": {
            "type": "string"
          },
          "relapses": {
            "type": "integer"
          },
          "recheckDue": {
            "type": "string"
          },
          "disputed": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "subject",
          "learnable",
          "kind",
          "target",
          "state",
          "support",
          "evidence",
          "against",
          "since",
          "last",
          "relapses",
          "disputed"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "hypotheses"
  ],
  "additionalProperties": false
}
```

Example (learner): What is still open in a subject

```json
{"subject":"dna","open":true}
```

## `learn.rebuild_projection`

Rebuild the learner model from the learning log (after a rule or a detector changed); the log stays the source.

| | |
|---|---|
| Kind | job |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/rebuild-projection` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `ProjectionRebuilt` |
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
    },
    "through": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "state"
  ],
  "additionalProperties": false
}
```

Example (agent): Rebuild everything

```json
{}
```

## `learn.record_attempt`

Record an answer to an exercise with attempt v2: the option chosen, the time, the hints, the changes, the mode, a probe.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/record-attempt` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `AttemptRecorded` |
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
    "item": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "ok": {
      "type": "boolean"
    },
    "firstTry": {
      "type": "boolean"
    },
    "conf": {
      "enum": [
        "sure",
        "think",
        "guess"
      ]
    },
    "option": {
      "type": "integer",
      "minimum": 0,
      "description": "the option chosen (its index)"
    },
    "answer": {
      "type": "string",
      "maxLength": 100,
      "description": "the answer typed, for an open exercise"
    },
    "ms": {
      "type": "integer",
      "minimum": 0,
      "maximum": 86400000
    },
    "hints": {
      "type": "integer",
      "minimum": 0,
      "maximum": 5
    },
    "changes": {
      "type": "integer",
      "minimum": 0,
      "maximum": 1000
    },
    "mode": {
      "enum": [
        "round",
        "boss",
        "lightning",
        "mixed",
        "mistakes",
        "exam",
        "review",
        "search"
      ]
    },
    "probe": {
      "type": "boolean"
    }
  },
  "required": [
    "subject",
    "item",
    "ok"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): A wrong answer, given sure and fast

```json
{"subject":"dna","item":"ch2-q4","ok":false,"firstTry":true,"conf":"sure","option":2,"ms":3100,"mode":"round"}
```

## `learn.record_mood`

How the learner says they feel (mood 1–5, energy 1–5): self-report only, never inferred from a camera or a voice.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/record-mood` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `MoodRecorded` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "mood": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    },
    "energy": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    }
  },
  "required": [
    "mood"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): A good day

```json
{"mood":4,"energy":4}
```

## `learn.record_prediction`

A prediction before a session or an item (score %, confidence, time in seconds), compared later with what happened.

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/record-prediction` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `PredictionRecorded` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "kind": {
      "enum": [
        "score",
        "sure",
        "time"
      ]
    },
    "value": {
      "type": "number",
      "minimum": 0,
      "maximum": 100000
    },
    "of": {
      "type": "string",
      "maxLength": 120
    },
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "kind",
    "value"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): I think I will get 70 %

```json
{"kind":"score","value":70}
```

## `learn.record_reflection`

A reflection after a session, a chapter or a week: tags chosen from a list, mood and energy 1–5 (no free text in the log).

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/record-reflection` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `LearnerReflectionRecorded` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "at": {
      "enum": [
        "session_end",
        "chapter_end",
        "week"
      ]
    },
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "mood": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    },
    "energy": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z][a-z0-9_.-]{0,60}$"
      },
      "maxItems": 10
    }
  },
  "required": [
    "at"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): The week in two tags

```json
{"at":"week","tags":["spaced_well","m5_interleaving"]}
```

## `learn.record_session`

Close a study session with the learner’s reflection (all optional: mood and energy 1–5, tags from a list, a note).

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/record-session` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `SessionEnded` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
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
    "mood": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    },
    "energy": {
      "type": "integer",
      "minimum": 1,
      "maximum": 5
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z][a-z0-9_.-]{0,60}$"
      },
      "maxItems": 10
    },
    "note": {
      "type": "string",
      "maxLength": 1000,
      "description": "the learner’s own words: kept on the device, never in the log"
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
    "event": {
      "type": "string"
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): Tired after a long session

```json
{"energy":2,"tags":["too_long"]}
```

## `learn.request_hint`

The next hint of an exercise, one level at a time (notice, element, principle, worked example, solution), after time to think.

| | |
|---|---|
| Kind | command |
| Context | C14 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/request-hint` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `HintUsed` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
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
    "item": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "current": {
      "type": "integer",
      "minimum": 0,
      "maximum": 5,
      "description": "the hint level shown so far (0: none)"
    },
    "thinkingMs": {
      "type": "integer",
      "minimum": 0,
      "maximum": 86400000,
      "description": "time since the exercise was shown"
    },
    "mode": {
      "enum": [
        "round",
        "boss",
        "lightning",
        "mixed",
        "mistakes",
        "exam",
        "review",
        "search"
      ]
    }
  },
  "required": [
    "subject",
    "item",
    "current",
    "thinkingMs"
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
    "level": {
      "type": "integer"
    },
    "form": {
      "enum": [
        "notice",
        "element",
        "principle",
        "worked_example",
        "solution"
      ]
    }
  },
  "required": [
    "event",
    "level",
    "form"
  ],
  "additionalProperties": false
}
```

Example (learner): A first hint after thinking

```json
{"subject":"dna","item":"ch2-q4","current":0,"thinkingMs":20000}
```

Example (learner): Too soon: think first

```json
{"subject":"dna","item":"ch2-q4","current":0,"thinkingMs":2000}
```

## `learn.set_metacog_stage`

The learner moves their metacognition stage (0–5) forward or back; a teacher’s minimum still holds.

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/set-metacog-stage` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `MetacogStageChanged` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "stage": {
      "type": "integer",
      "minimum": 0,
      "maximum": 5
    }
  },
  "required": [
    "stage"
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
    "stage": {
      "type": "integer"
    },
    "stageFrom": {
      "enum": [
        "auto",
        "learner",
        "minimum"
      ]
    }
  },
  "required": [
    "event",
    "stage",
    "stageFrom"
  ],
  "additionalProperties": false
}
```

Example (learner): Ask me for predictions

```json
{"stage":2}
```

## `learn.set_quiet_mode`

Quiet mode on or off: the helpers keep watching but suggest nothing until it is off (wellbeing.quiet_mode).

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/set-quiet-mode` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `QuietModeSet` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "on": {
      "type": "boolean"
    }
  },
  "required": [
    "on"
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
    "on": {
      "type": "boolean"
    }
  },
  "required": [
    "event",
    "on"
  ],
  "additionalProperties": false
}
```

Example (learner): Leave me alone today

```json
{"on":true}
```

## `learn.submit_self_explanation`

A self-explanation given without typing (a reason or causes chosen, tiles, a ranking …): its choice and whether it held.

| | |
|---|---|
| Kind | command |
| Context | C14 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/submit-self-explanation` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `SelfExplanationGiven` |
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
    "item": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "choice": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_.-]{0,60}$"
    },
    "ok": {
      "type": "boolean"
    }
  },
  "required": [
    "subject",
    "item",
    "choice"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): The reason behind a lucky right answer

```json
{"subject":"dna","item":"ch2-q4","choice":"rule_applies","ok":true}
```

## `learn.use_streak_freeze`

Freeze one day of the streak that was missed (one a week, within the last 7 days): the streak goes on, with no guilt.

| | |
|---|---|
| Kind | command |
| Context | C15 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/use-streak-freeze` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `StreakFrozen` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "day": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
    }
  },
  "required": [
    "day"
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
    }
  },
  "required": [
    "event"
  ],
  "additionalProperties": false
}
```

Example (learner): Freeze yesterday

```json
{"day":"2026-12-21"}
```
