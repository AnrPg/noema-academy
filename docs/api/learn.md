# Learning

Generated from the operation registry. Do not edit.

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
| MCP | — |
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
