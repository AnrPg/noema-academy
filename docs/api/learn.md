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

## `learn.check_tool_task`

Check a tool task in the learner’s own account (AWS, Databricks, Fabric, Foundry): observe the tool with the learner’s key and grade the task’s assertions.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/check-tool-task` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `ToolTaskChecked` |
| Errors | `auth.forbidden`, `dependency.timeout`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `plugin.unknown`, `rate.limited`, `tool.credential_missing`, `tool.denied`, `tool.unreachable`, `workspace.probe` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "activityId": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]{1,60}$"
    },
    "subject": {
      "type": "string",
      "maxLength": 200
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$",
      "description": "the institution the task was given in (its audit log records the check)"
    },
    "tool": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{0,30}@[1-9][0-9]{0,2}$"
    },
    "environment": {
      "enum": [
        "real",
        "free-account",
        "workspace",
        "companion"
      ]
    },
    "region": {
      "type": "string",
      "pattern": "^[a-z]{2}(-[a-z]+)+-\\d{1,2}$"
    },
    "host": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9.-]{2,252}$",
      "description": "the learner’s own host, for a tool whose hosts differ per learner (a Databricks workspace, a Foundry stack): one of the tool’s apiHosts, never an address"
    },
    "scope": {
      "type": "string",
      "maxLength": 120,
      "description": "where inside the tool to look (a Foundry folder or project RID; the learner’s own workspace id for terminal@1)"
    },
    "queries": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,40}$"
          },
          "sql": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "rows": {
            "type": "integer",
            "minimum": 1,
            "maximum": 50
          }
        },
        "required": [
          "id",
          "sql"
        ],
        "additionalProperties": false
      },
      "maxItems": 5,
      "description": "the task’s fixed read-only SELECT statements (Databricks), as the pack declares them; refused unless each is one read-only SELECT"
    },
    "publisher": {
      "type": "string",
      "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
      "description": "the publisher of the public pack the task comes from: with subject, the server grades with the published task’s checks"
    },
    "packVersion": {
      "type": "string",
      "maxLength": 64,
      "description": "the version of the device’s copy of the pack (its \"version\"): the answer’s pack.differs says when the published one is another"
    },
    "assertions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{0,40}$"
          },
          "label": {
            "type": "string",
            "maxLength": 64
          },
          "weight": {
            "type": "number",
            "minimum": 0
          },
          "path": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "op": {
            "enum": [
              "exists",
              "absent",
              "equals",
              "matches",
              "range",
              "count",
              "includes"
            ]
          },
          "value": {
            "description": "equals, includes: a JSON value"
          },
          "pattern": {
            "type": "string",
            "maxLength": 200
          },
          "min": {
            "type": "number"
          },
          "max": {
            "type": "number"
          },
          "quantifier": {
            "enum": [
              "all",
              "any"
            ]
          }
        },
        "required": [
          "id",
          "path",
          "op"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 40
    },
    "hintsUsed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "pass": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "probe": {
      "type": "boolean",
      "description": "a link test (Linked tools): one assertion, only the part of the tool it names is read; no event and no audit entry, and never with tenantId or publisher"
    },
    "probeLine": {
      "type": "string",
      "maxLength": 1048576,
      "description": "environment companion (docs/adr/083): the probe’s output the Companion gave the learner’s device (one line NOEMA-PROBE <nonce> <json>), unparsed; the server parses it with the tool’s own parser"
    },
    "nonce": {
      "type": "string",
      "pattern": "^[0-9a-f]{32}$",
      "description": "environment companion: the nonce learn.tool_nonce issued for this person and activity (single-use, 5 minutes)"
    }
  },
  "required": [
    "activityId",
    "tool",
    "environment",
    "assertions",
    "hintsUsed"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "score": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "passed": {
      "type": "boolean"
    },
    "detail": {
      "type": "string",
      "maxLength": 500
    },
    "results": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "label": {
            "type": [
              "string",
              "null"
            ]
          },
          "ok": {
            "type": "boolean"
          },
          "weight": {
            "type": "number"
          },
          "found": {
            "type": "integer",
            "minimum": 0
          },
          "got": {
            "type": "string",
            "maxLength": 200
          }
        },
        "required": [
          "id",
          "label",
          "ok",
          "weight",
          "found"
        ],
        "additionalProperties": false
      }
    },
    "observedAt": {
      "type": "string"
    },
    "partial": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string"
          },
          "code": {
            "type": "string"
          }
        },
        "required": [
          "key",
          "code"
        ],
        "additionalProperties": false
      }
    },
    "observedOn": {
      "enum": [
        "learner-device"
      ],
      "description": "environment companion: the snapshot was taken on the learner’s own computer (by the Companion) and sent by their device; graded here with the published checks"
    },
    "assertionsFrom": {
      "enum": [
        "published",
        "device"
      ],
      "description": "where the checks graded came from: the published pack, or (a learner’s own unpublished or local pack) the device — a device grade proves nothing to anyone else and never reaches an audit log"
    },
    "probe": {
      "type": "boolean",
      "description": "the answer of a link test: nothing was recorded"
    },
    "pack": {
      "type": "object",
      "properties": {
        "sha256": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "version": {
          "type": "string",
          "maxLength": 64
        },
        "differs": {
          "type": "boolean",
          "description": "the device’s copy of the course (packVersion, or its checks without their labels) is not the published pack: ask the learner to update the course"
        }
      },
      "required": [
        "sha256",
        "differs"
      ],
      "additionalProperties": false,
      "description": "a published grade: the pack its checks were read from"
    },
    "saved": {
      "type": "object",
      "properties": {
        "file": {
          "type": "string",
          "maxLength": 256,
          "description": "the home-relative path of the learner’s work among the task’s probe targets: the first that is not a starting file (a Wireshark export), else the first (a .blend)"
        },
        "at": {
          "type": "string",
          "description": "when that file was saved (ISO 8601), as its probe read it"
        },
        "problem": {
          "enum": [
            "missing",
            "unreadable",
            "too-big",
            "not-read"
          ],
          "description": "the file could not be read: missing (not saved yet), unreadable (not a file of the program, or one that crashed its probe), too-big, not-read (the probe ran out of time or bytes before it: check again)"
        },
        "others": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "file": {
                "type": "string",
                "maxLength": 256
              },
              "problem": {
                "enum": [
                  "missing",
                  "unreadable",
                  "too-big",
                  "not-read"
                ]
              }
            },
            "required": [
              "file",
              "problem"
            ],
            "additionalProperties": false
          },
          "maxItems": 7,
          "description": "the task’s other probe targets that could not be read, and why"
        }
      },
      "required": [
        "file"
      ],
      "additionalProperties": false,
      "description": "a Blender or Wireshark task (blender@1, wireshark@1): the saved file its image’s probe read, so the device can say “Checked <file> as saved at <time>” (the live program is never read)"
    }
  },
  "required": [
    "score",
    "passed",
    "detail",
    "results",
    "observedAt"
  ],
  "additionalProperties": false
}
```

Example (learner): A versioned bucket in the learner’s own account

```json
{"activityId":"s3-versioning","tool":"aws@1","environment":"real","region":"eu-central-1","assertions":[{"id":"versioned","path":"s3.buckets[name=noema-logs].versioning","op":"equals","value":"Enabled"}],"hintsUsed":0}
```

Example (learner): No key in the header

```json
{"activityId":"s3-versioning","tool":"aws@1","environment":"real","assertions":[{"id":"b","path":"s3.buckets","op":"exists"}],"hintsUsed":0}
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

## `learn.get_share_contract`

Share contracts with where each stands and what its readers see (how many events of each kind, the last one): a learner’s own (what my teacher sees), or an enrolment’s for its teachers and the tenant’s managers.

| | |
|---|---|
| Kind | query |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-share-contract` |
| MCP | — |
| Scopes | `learn:read` |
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
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{1,64}$"
    },
    "contractId": {
      "type": "string",
      "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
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
    "contracts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "enrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{1,64}$"
          },
          "personId": {
            "type": "string"
          },
          "classId": {
            "type": "string"
          },
          "subjects": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "types": {
            "type": "array",
            "items": {
              "enum": [
                "activity.attempted",
                "answer.given",
                "boss.won",
                "card.reviewed",
                "chapter.finished",
                "chapter.opened",
                "day.active",
                "drill.scored",
                "exercise.flagged",
                "exercise.unflagged",
                "external.studied",
                "hint.used",
                "playbook.reviewed",
                "roadmap.level.reached",
                "roadmap.level.tested",
                "roadmap.restructured",
                "section.opened",
                "section.read",
                "source.seen",
                "streak.frozen",
                "subject.finished",
                "subject.reset",
                "tutor.exercise_graded",
                "xp.earned"
              ]
            }
          },
          "detail": {
            "enum": [
              "raw",
              "aggregate"
            ]
          },
          "from": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "until": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "state": {
            "enum": [
              "proposed",
              "active",
              "paused",
              "declined",
              "ended"
            ]
          },
          "proposedBy": {
            "type": "string"
          },
          "proposedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "acceptedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "endedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "seen": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "type": {
                  "enum": [
                    "activity.attempted",
                    "answer.given",
                    "boss.won",
                    "card.reviewed",
                    "chapter.finished",
                    "chapter.opened",
                    "day.active",
                    "drill.scored",
                    "exercise.flagged",
                    "exercise.unflagged",
                    "external.studied",
                    "hint.used",
                    "playbook.reviewed",
                    "roadmap.level.reached",
                    "roadmap.level.tested",
                    "roadmap.restructured",
                    "section.opened",
                    "section.read",
                    "source.seen",
                    "streak.frozen",
                    "subject.finished",
                    "subject.reset",
                    "tutor.exercise_graded",
                    "xp.earned"
                  ]
                },
                "count": {
                  "type": "integer",
                  "minimum": 0
                },
                "lastAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "type",
                "count",
                "lastAt"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "tenantId",
          "enrolmentId",
          "personId",
          "subjects",
          "types",
          "detail",
          "from",
          "state",
          "proposedBy",
          "proposedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "contracts"
  ],
  "additionalProperties": false
}
```

Example (learner): What my teacher sees

```json
{"tenantId":"tn_abc123"}
```

## `learn.get_shared_events`

The events a contract let through, in time order, in pages: the learner, their guardian, the class’s teachers and the tenant’s managers read the same.

| | |
|---|---|
| Kind | query |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `GET /v1/learn/get-shared-events` |
| MCP | — |
| Scopes | `learn:read` |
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
    "contractId": {
      "type": "string",
      "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
    },
    "cursor": {
      "type": "string",
      "maxLength": 300
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    }
  },
  "required": [
    "tenantId",
    "contractId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "events": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "contractId": {
            "type": "string",
            "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
          },
          "enrolmentId": {
            "type": "string",
            "pattern": "^en_[A-Za-z0-9_-]{1,64}$"
          },
          "eventId": {
            "type": "string"
          },
          "type": {
            "enum": [
              "activity.attempted",
              "answer.given",
              "boss.won",
              "card.reviewed",
              "chapter.finished",
              "chapter.opened",
              "day.active",
              "drill.scored",
              "exercise.flagged",
              "exercise.unflagged",
              "external.studied",
              "hint.used",
              "playbook.reviewed",
              "roadmap.level.reached",
              "roadmap.level.tested",
              "roadmap.restructured",
              "section.opened",
              "section.read",
              "source.seen",
              "streak.frozen",
              "subject.finished",
              "subject.reset",
              "tutor.exercise_graded",
              "xp.earned"
            ]
          },
          "subject": {
            "type": "string"
          },
          "item": {
            "type": "string"
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "hlc": {
            "type": "string"
          },
          "detail": {
            "enum": [
              "raw",
              "aggregate"
            ]
          },
          "data": {
            "type": "object",
            "description": "as sent"
          },
          "receivedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "contractId",
          "enrolmentId",
          "eventId",
          "type",
          "day",
          "hlc",
          "detail",
          "data",
          "receivedAt"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "maxLength": 300
    }
  },
  "required": [
    "events"
  ],
  "additionalProperties": false
}
```

Example (learner): What was shared

```json
{"tenantId":"tn_abc123","contractId":"sc_abc123"}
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

## `learn.set_share_contract`

The share contract of an enrolment, step by step: a teacher of the class (or a manager) proposes the terms (subjects, kinds of events, raw or per day, from when and for how long); the learner accepts or declines; the learner, a teacher or a manager ends it. Accepting needs the learner’s consent to learning_data. Personal records (reflections, predictions, metacognition…) are never shared, whatever the terms.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/set-share-contract` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `ShareContractChanged` |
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
    "action": {
      "enum": [
        "propose",
        "accept",
        "decline",
        "end"
      ]
    },
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{1,64}$"
    },
    "contractId": {
      "type": "string",
      "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
    },
    "terms": {
      "type": "object",
      "properties": {
        "subjects": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "minItems": 1,
          "maxItems": 50
        },
        "types": {
          "type": "array",
          "items": {
            "enum": [
              "activity.attempted",
              "answer.given",
              "boss.won",
              "card.reviewed",
              "chapter.finished",
              "chapter.opened",
              "day.active",
              "drill.scored",
              "exercise.flagged",
              "exercise.unflagged",
              "external.studied",
              "hint.used",
              "playbook.reviewed",
              "roadmap.level.reached",
              "roadmap.level.tested",
              "roadmap.restructured",
              "section.opened",
              "section.read",
              "source.seen",
              "streak.frozen",
              "subject.finished",
              "subject.reset",
              "tutor.exercise_graded",
              "xp.earned"
            ]
          },
          "minItems": 1,
          "maxItems": 24
        },
        "detail": {
          "enum": [
            "raw",
            "aggregate"
          ]
        },
        "from": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "days": {
          "type": "integer",
          "minimum": 1,
          "maximum": 400
        }
      },
      "required": [
        "subjects",
        "types",
        "detail"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "action"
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
      "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "enrolmentId": {
      "type": "string",
      "pattern": "^en_[A-Za-z0-9_-]{1,64}$"
    },
    "personId": {
      "type": "string"
    },
    "classId": {
      "type": "string"
    },
    "subjects": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "types": {
      "type": "array",
      "items": {
        "enum": [
          "activity.attempted",
          "answer.given",
          "boss.won",
          "card.reviewed",
          "chapter.finished",
          "chapter.opened",
          "day.active",
          "drill.scored",
          "exercise.flagged",
          "exercise.unflagged",
          "external.studied",
          "hint.used",
          "playbook.reviewed",
          "roadmap.level.reached",
          "roadmap.level.tested",
          "roadmap.restructured",
          "section.opened",
          "section.read",
          "source.seen",
          "streak.frozen",
          "subject.finished",
          "subject.reset",
          "tutor.exercise_graded",
          "xp.earned"
        ]
      }
    },
    "detail": {
      "enum": [
        "raw",
        "aggregate"
      ]
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "until": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "state": {
      "enum": [
        "proposed",
        "active",
        "paused",
        "declined",
        "ended"
      ]
    },
    "proposedBy": {
      "type": "string"
    },
    "proposedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "acceptedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "endedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "seen": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "enum": [
              "activity.attempted",
              "answer.given",
              "boss.won",
              "card.reviewed",
              "chapter.finished",
              "chapter.opened",
              "day.active",
              "drill.scored",
              "exercise.flagged",
              "exercise.unflagged",
              "external.studied",
              "hint.used",
              "playbook.reviewed",
              "roadmap.level.reached",
              "roadmap.level.tested",
              "roadmap.restructured",
              "section.opened",
              "section.read",
              "source.seen",
              "streak.frozen",
              "subject.finished",
              "subject.reset",
              "tutor.exercise_graded",
              "xp.earned"
            ]
          },
          "count": {
            "type": "integer",
            "minimum": 0
          },
          "lastAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "type",
          "count",
          "lastAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "id",
    "tenantId",
    "enrolmentId",
    "personId",
    "subjects",
    "types",
    "detail",
    "from",
    "state",
    "proposedBy",
    "proposedAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Propose: answers and finished chapters of Mechanics, per day, for a term

```json
{"tenantId":"tn_abc123","action":"propose","enrolmentId":"en_abc123","terms":{"subjects":["cmech1"],"types":["answer.given","chapter.finished"],"detail":"aggregate","days":120}}
```

Example (learner): Accept it

```json
{"tenantId":"tn_abc123","action":"accept","contractId":"sc_abc123"}
```

## `learn.share_events`

The learner’s device sends what an active contract covers (at most 500 events a call), filtered on the device; the server checks each again and keeps it once (by its id). A call with anything the contract does not cover is refused whole.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/share-events` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | `LearningEventsShared` |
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
    "contractId": {
      "type": "string",
      "pattern": "^sc_[A-Za-z0-9_-]{6,64}$"
    },
    "events": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "eventId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "type": {
            "enum": [
              "activity.attempted",
              "answer.given",
              "boss.won",
              "card.reviewed",
              "chapter.finished",
              "chapter.opened",
              "day.active",
              "drill.scored",
              "exercise.flagged",
              "exercise.unflagged",
              "external.studied",
              "hint.used",
              "playbook.reviewed",
              "roadmap.level.reached",
              "roadmap.level.tested",
              "roadmap.restructured",
              "section.opened",
              "section.read",
              "source.seen",
              "streak.frozen",
              "subject.finished",
              "subject.reset",
              "tutor.exercise_graded",
              "xp.earned"
            ]
          },
          "subject": {
            "type": "string",
            "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
          },
          "item": {
            "type": "string",
            "maxLength": 200
          },
          "day": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
          },
          "hlc": {
            "type": "string",
            "pattern": "^\\d{15}-\\d{5}-[A-Za-z0-9_-]{1,64}$"
          },
          "data": {
            "type": "object",
            "description": "the event’s data (raw), or {count, correct} (aggregate)"
          }
        },
        "required": [
          "eventId",
          "type",
          "day",
          "hlc",
          "data"
        ],
        "additionalProperties": false
      },
      "maxItems": 500
    }
  },
  "required": [
    "tenantId",
    "contractId",
    "events"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "kept": {
      "type": "integer",
      "minimum": 0
    },
    "already": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "kept",
    "already"
  ],
  "additionalProperties": false
}
```

Example (learner): Yesterday, per day

```json
{"tenantId":"tn_abc123","contractId":"sc_abc123","events":[{"eventId":"agg:2026-12-22:cmech1-s01:answer.given","type":"answer.given","subject":"cmech1-s01","day":"2026-12-22","hlc":"001766400000000-00000-dev1","data":{"count":12,"correct":9}}]}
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

## `learn.tool_nonce`

A single-use nonce for one check of a published tool task on the learner’s own computer (the Noema Companion’s probe).

| | |
|---|---|
| Kind | query |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/learn/tool-nonce` |
| MCP | — |
| Scopes | `learn:write` |
| Emits | — |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.invalid`, `rate.limited` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "activityId": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]{1,60}$"
    },
    "publisher": {
      "type": "string",
      "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
    },
    "subject": {
      "type": "string",
      "maxLength": 200
    }
  },
  "required": [
    "activityId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "nonce": {
      "type": "string",
      "pattern": "^[0-9a-f]{32}$"
    },
    "expiresAt": {
      "type": "integer",
      "minimum": 0,
      "description": "it is good until then (epoch ms), once"
    }
  },
  "required": [
    "nonce",
    "expiresAt"
  ],
  "additionalProperties": false
}
```

Example (learner): Before Fusion’s check

```json
{"activityId":"fusion-first-bracket","publisher":"0f8fad5b-d9cb-469f-a165-70867728950e","subject":"fusion"}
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
