# tdev

Generated from the operation registry. Do not edit.

## `tdev.act`

Take one action in a running simulation: a teaching move of the beat (dialogue@1), an exercise of the bank asked as a probe (diagnosis@1), a move of the virtual class’s menu for the segment, with its target after `--` when it has one (classroom@1: `cold-call--s07`, `proximity--t3`), or a week’s plan for the three learners (practicum@1: content n r s x, feedback e c v o, question 0–9, per learner, joined by `-`: `ne1-rc0-xo0`). Answers the next view, with what happened.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/act` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `SimulationActionTaken` |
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
    "simulationId": {
      "type": "string",
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "choice": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]{0,40}$"
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 1
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "simulationId",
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
    "id": {
      "type": "string",
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "rehearsalId": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "scenarioId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{2,60}$"
    },
    "scenarioVersion": {
      "type": "string",
      "pattern": "^\\d+\\.\\d+\\.\\d+$"
    },
    "engine": {
      "type": "string",
      "enum": [
        "dialogue@1",
        "diagnosis@1",
        "classroom@1",
        "practicum@1"
      ]
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9][a-z0-9-]{0,40}$"
      },
      "maxItems": 40
    },
    "status": {
      "type": "string",
      "enum": [
        "running",
        "completed"
      ]
    },
    "result": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "object",
          "description": "criterion → 0 … 10 000"
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "criteria",
        "total"
      ],
      "additionalProperties": false
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "completedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "view": {
      "type": "object",
      "description": "The run now, as its engine shows it in the language asked: dialogue@1 a situation and its moves; diagnosis@1 the probes, the learner’s answers and what the diagnosis asks; classroom@1 the room (seats on or off task, hands up, answers shown after a check, the noise), the segment and the menu of moves; practicum@1 the week, the three learners with their histories, what was found by asking and each week’s log, the questions and what a plan costs."
    },
    "debrief": {
      "type": "object",
      "description": "Once the run is over: each step, what was best and why; for a diagnosis the hidden misconception and what each probe told apart; for a virtual class every learner’s hidden traits, each segment’s effects with their catalogue terms, the exit ticket and the criteria against the reference plays; for a practicum each learner’s model, hidden information (found when, used or not), units remembered at the end and every week."
    }
  },
  "required": [
    "id",
    "tenantId",
    "scenarioId",
    "scenarioVersion",
    "engine",
    "seed",
    "actions",
    "status",
    "startedAt",
    "revision",
    "view"
  ],
  "additionalProperties": false
}
```

Example (teacher): Wait a little longer

```json
{"tenantId":"tn_abc123","simulationId":"sim_abc123","choice":"wait"}
```

## `tdev.complete_episode`

End a simulation whose last step is played — a dialogue’s last beat, a virtual class’s last segment, a practicum’s twelfth week: its criteria are scored (0 … 10 000; a dialogue from the moves chosen, a virtual class and a practicum against the engine’s reference plays of the same seed) and it gets its debrief. A diagnosis ends with tdev.submit_diagnosis instead.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/complete-episode` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `SimulationCompleted`, `RehearsalCompleted`, `CredentialIssued` |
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
    "simulationId": {
      "type": "string",
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "simulationId"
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
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "rehearsalId": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "scenarioId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{2,60}$"
    },
    "scenarioVersion": {
      "type": "string",
      "pattern": "^\\d+\\.\\d+\\.\\d+$"
    },
    "engine": {
      "type": "string",
      "enum": [
        "dialogue@1",
        "diagnosis@1",
        "classroom@1",
        "practicum@1"
      ]
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9][a-z0-9-]{0,40}$"
      },
      "maxItems": 40
    },
    "status": {
      "type": "string",
      "enum": [
        "running",
        "completed"
      ]
    },
    "result": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "object",
          "description": "criterion → 0 … 10 000"
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "criteria",
        "total"
      ],
      "additionalProperties": false
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "completedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "view": {
      "type": "object",
      "description": "The run now, as its engine shows it in the language asked: dialogue@1 a situation and its moves; diagnosis@1 the probes, the learner’s answers and what the diagnosis asks; classroom@1 the room (seats on or off task, hands up, answers shown after a check, the noise), the segment and the menu of moves; practicum@1 the week, the three learners with their histories, what was found by asking and each week’s log, the questions and what a plan costs."
    },
    "debrief": {
      "type": "object",
      "description": "Once the run is over: each step, what was best and why; for a diagnosis the hidden misconception and what each probe told apart; for a virtual class every learner’s hidden traits, each segment’s effects with their catalogue terms, the exit ticket and the criteria against the reference plays; for a practicum each learner’s model, hidden information (found when, used or not), units remembered at the end and every week."
    }
  },
  "required": [
    "id",
    "tenantId",
    "scenarioId",
    "scenarioVersion",
    "engine",
    "seed",
    "actions",
    "status",
    "startedAt",
    "revision",
    "view"
  ],
  "additionalProperties": false
}
```

Example (teacher): Done

```json
{"tenantId":"tn_abc123","simulationId":"sim_abc123"}
```

## `tdev.find_colleagues`

Colleagues of the tenant’s teaching staff (owners, admins, teachers) whose name holds the text asked, to ask one of them to observe a lesson: their names only, nothing of their training; you are left out.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/find-colleagues` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "q": {
      "type": "string",
      "minLength": 2,
      "maxLength": 80
    }
  },
  "required": [
    "tenantId",
    "q"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "colleagues": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "displayName": {
            "type": "string"
          }
        },
        "required": [
          "personId"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    }
  },
  "required": [
    "colleagues"
  ],
  "additionalProperties": false
}
```

Example (teacher): Find Maria

```json
{"tenantId":"tn_abc123","q":"maria"}
```

## `tdev.get_diagnostic_profile`

Your diagnostic competence over the diagnoses you made: per criterion (accuracy, probing, reconstruction, assessment) the mean, the mean of the latest three and the latest, and the weakest. Only you read it; nobody else can ask for it.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/get-diagnostic-profile` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "diagnoses": {
      "type": "integer",
      "minimum": 0
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "enum": [
              "accuracy",
              "probing",
              "reconstruction",
              "assessment"
            ]
          },
          "mean": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "recent": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "latest": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          }
        },
        "required": [
          "criterion"
        ],
        "additionalProperties": false
      }
    },
    "weakest": {
      "type": "string",
      "enum": [
        "accuracy",
        "probing",
        "reconstruction",
        "assessment"
      ]
    },
    "last": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "object",
          "properties": {
            "accuracy": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            },
            "probing": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            },
            "reconstruction": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            },
            "assessment": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            }
          },
          "additionalProperties": false
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "total"
      ],
      "additionalProperties": false,
      "description": "Each criterion of the scenario 0 … 10 000, and their mean."
    }
  },
  "required": [
    "diagnoses",
    "criteria"
  ],
  "additionalProperties": false
}
```

Example (teacher): How do I diagnose?

```json
{"tenantId":"tn_abc123"}
```

## `tdev.get_insights`

For the lessons you reflected on in the classes you teach (the last 26 weeks): each pedagogy term of their plans against what happened afterwards in the class — retention at about 7 days (the share right of each learner’s first answer to the lesson’s items 5 to 10 days later), errors (the share wrong of the first answers on the lesson’s day; with the pack’s option tags, their failure subtypes) and engagement (the share of the class’s learners who answered in the week after) — the lessons with the term against those without, each side with its sample and 95 % interval and the difference with its interval. An indication, not a cause: nothing is shown when a side has fewer than 2 lessons counted over at least 5 learners (heldBack says why). With your own taps alongside. Worked out when you ask; never stored; only you read it.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/get-insights` |
| MCP | — |
| Scopes | `tdev:read` |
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
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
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
    "notice": {
      "type": "string",
      "description": "the i18n key of the words every indication carries: an indication, not a cause"
    },
    "classes": {
      "type": "integer",
      "minimum": 0
    },
    "lessons": {
      "type": "integer",
      "minimum": 0
    },
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cut": {
      "type": "boolean",
      "description": "a class had more answers than one read takes: the newest were kept"
    },
    "indications": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "measure": {
            "type": "string",
            "enum": [
              "retention_7d",
              "errors",
              "engagement"
            ]
          },
          "comparison": {
            "type": "string",
            "enum": [
              "with_vs_without"
            ]
          },
          "shown": {
            "type": "boolean"
          },
          "with": {
            "type": "object",
            "properties": {
              "lessons": {
                "type": "integer",
                "minimum": 0
              },
              "counted": {
                "type": "integer",
                "minimum": 0
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              },
              "n": {
                "type": "integer",
                "minimum": 0
              },
              "rate": {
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
                "maxItems": 2,
                "description": "95 % interval, basis points"
              }
            },
            "required": [
              "lessons",
              "counted",
              "learners",
              "n"
            ],
            "additionalProperties": false,
            "description": "One side of the comparison: its lessons (and those counted, over at least 5 learners), learner-lessons, answers or learners (n), the share and its 95 % Wilson interval."
          },
          "without": {
            "type": "object",
            "properties": {
              "lessons": {
                "type": "integer",
                "minimum": 0
              },
              "counted": {
                "type": "integer",
                "minimum": 0
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              },
              "n": {
                "type": "integer",
                "minimum": 0
              },
              "rate": {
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
                "maxItems": 2,
                "description": "95 % interval, basis points"
              }
            },
            "required": [
              "lessons",
              "counted",
              "learners",
              "n"
            ],
            "additionalProperties": false,
            "description": "One side of the comparison: its lessons (and those counted, over at least 5 learners), learner-lessons, answers or learners (n), the share and its 95 % Wilson interval."
          },
          "difference": {
            "type": "integer",
            "minimum": -10000,
            "maximum": 10000
          },
          "differenceRange": {
            "type": "array",
            "items": {
              "type": "integer",
              "minimum": -10000,
              "maximum": 10000
            },
            "minItems": 2,
            "maxItems": 2
          },
          "heldBack": {
            "type": "string",
            "enum": [
              "too_few_lessons",
              "too_few_learners",
              "no_comparison"
            ]
          },
          "notice": {
            "type": "string"
          }
        },
        "required": [
          "term",
          "measure",
          "comparison",
          "shown",
          "with",
          "without",
          "notice"
        ],
        "additionalProperties": false
      }
    },
    "errorTags": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "failure": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          },
          "family": {
            "type": "string"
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
    "hiddenTags": {
      "type": "integer",
      "minimum": 0
    },
    "reflections": {
      "type": "object",
      "properties": {
        "taps": {
          "type": "object",
          "properties": {
            "lessons": {
              "type": "integer",
              "minimum": 0
            },
            "went": {
              "type": "object",
              "properties": {
                "as_planned": {
                  "type": "integer",
                  "minimum": 0
                },
                "partly": {
                  "type": "integer",
                  "minimum": 0
                },
                "not_as_planned": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "as_planned",
                "partly",
                "not_as_planned"
              ],
              "additionalProperties": false
            },
            "next": {
              "type": "object",
              "properties": {
                "keep": {
                  "type": "integer",
                  "minimum": 0
                },
                "adjust": {
                  "type": "integer",
                  "minimum": 0
                },
                "change": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "keep",
                "adjust",
                "change"
              ],
              "additionalProperties": false
            }
          },
          "required": [
            "lessons",
            "went",
            "next"
          ],
          "additionalProperties": false,
          "description": "your taps: how many lessons, how they went, what you will do next time"
        },
        "byTerm": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "term": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "lessons": {
                "type": "integer",
                "minimum": 0
              },
              "went": {
                "type": "object",
                "properties": {
                  "as_planned": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "partly": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "not_as_planned": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "as_planned",
                  "partly",
                  "not_as_planned"
                ],
                "additionalProperties": false
              },
              "next": {
                "type": "object",
                "properties": {
                  "keep": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "adjust": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "change": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "keep",
                  "adjust",
                  "change"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "term",
              "lessons",
              "went",
              "next"
            ],
            "additionalProperties": false
          }
        },
        "recent": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^rf_[A-Za-z0-9_-]{6,64}$"
              },
              "tenantId": {
                "type": "string",
                "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
              },
              "classId": {
                "type": "string",
                "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
              },
              "lessonId": {
                "type": "string",
                "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
              },
              "planId": {
                "type": "string",
                "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
              },
              "taughtAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "subject": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                }
              },
              "went": {
                "type": "string",
                "enum": [
                  "as_planned",
                  "partly",
                  "not_as_planned"
                ]
              },
              "next": {
                "type": "string",
                "enum": [
                  "keep",
                  "adjust",
                  "change"
                ]
              },
              "note": {
                "type": "string",
                "minLength": 1,
                "maxLength": 500,
                "description": "your private note: yours alone"
              },
              "createdAt": {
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
              }
            },
            "required": [
              "id",
              "tenantId",
              "taughtAt",
              "terms",
              "went",
              "next",
              "createdAt",
              "updatedAt",
              "revision"
            ],
            "additionalProperties": false
          },
          "maxItems": 10
        }
      },
      "required": [
        "taps",
        "byTerm",
        "recent"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "notice",
    "classes",
    "lessons",
    "from",
    "cut",
    "indications",
    "errorTags",
    "hiddenTags",
    "reflections"
  ],
  "additionalProperties": false
}
```

Example (teacher): What did my choices go with?

```json
{"tenantId":"tn_abc123"}
```

## `tdev.get_progress`

Your progress in training as derived records: per training unit (a term of the pedagogy catalogue) whether you learned it, how many counted simulations practised it, how many of your published lesson plans apply it and its spaced review (1, 3, 7, 16 and 35 days), with the units due for review; the overall progress of your simulations; your badges. Each record says the engine version that computed it, when, and the runs, plans and study entries it came from; records are recomputed when the engine changes or new data exists, the earlier ones kept as history (`unit` asks for one unit’s). Never a score of you, no ranking; only you read it.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/get-progress` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "unit": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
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
    "engine": {
      "type": "string"
    },
    "refreshedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "overall": {
      "type": "object",
      "properties": {
        "recordId": {
          "type": "string",
          "pattern": "^tpr_[A-Za-z0-9_-]{6,64}$"
        },
        "engine": {
          "type": "string",
          "description": "the engine version that computed the record"
        },
        "computedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "through": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "completed": {
          "type": "integer",
          "minimum": 0
        },
        "minutes": {
          "type": "integer",
          "minimum": 0
        },
        "terms": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          }
        },
        "scenarios": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "scenarioId": {
                "type": "string",
                "pattern": "^[a-z][a-z0-9-]{2,60}$"
              },
              "runs": {
                "type": "integer",
                "minimum": 0
              },
              "completed": {
                "type": "integer",
                "minimum": 0
              },
              "best": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "last": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "lastAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "scenarioId",
              "runs",
              "completed"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "recordId",
        "engine",
        "computedAt",
        "through",
        "completed",
        "minutes",
        "terms",
        "scenarios"
      ],
      "additionalProperties": false
    },
    "units": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "unit": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "name": {
            "type": "string",
            "description": "the term’s name in the language asked (its id when the catalogue has none)"
          },
          "learnedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "practised": {
            "type": "integer",
            "minimum": 0
          },
          "applied": {
            "type": "integer",
            "minimum": 0
          },
          "reviewed": {
            "type": "integer",
            "minimum": 0,
            "maximum": 5
          },
          "steps": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "step": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 5
                },
                "day": {
                  "type": "integer",
                  "enum": [
                    1,
                    3,
                    7,
                    16,
                    35
                  ]
                },
                "dueAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "doneAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "step",
                "day"
              ],
              "additionalProperties": false,
              "description": "A step of the spaced review: due at the start of its UTC day; absent dueAt while an earlier step is open."
            },
            "maxItems": 5
          },
          "nextReviewAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "due": {
            "type": "boolean",
            "description": "its next review is due now"
          },
          "badgeId": {
            "type": "string",
            "pattern": "^tbg_[A-Za-z0-9_-]{6,64}$"
          },
          "recordId": {
            "type": "string",
            "pattern": "^tpr_[A-Za-z0-9_-]{6,64}$"
          },
          "engine": {
            "type": "string",
            "description": "the engine version that computed the record"
          },
          "computedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "through": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "sources": {
            "type": "object",
            "properties": {
              "runs": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
                },
                "description": "counted runs (each scenario and seed once) of scenarios that name the unit"
              },
              "plans": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
                },
                "description": "your published lesson plans that name it"
              },
              "studies": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^tst_[A-Za-z0-9_-]{6,64}$"
                },
                "description": "your study entries of it (learned, reviewed)"
              }
            },
            "required": [
              "runs",
              "plans",
              "studies"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "unit",
          "name",
          "practised",
          "applied",
          "reviewed",
          "steps",
          "due",
          "recordId",
          "engine",
          "computedAt",
          "through",
          "sources"
        ],
        "additionalProperties": false,
        "description": "A training unit (a catalogue term) as a derived record: counts and dates, never a score."
      }
    },
    "due": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "unit": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "name": {
            "type": "string"
          },
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "unit",
          "name",
          "dueAt"
        ],
        "additionalProperties": false
      },
      "description": "the units due for review now, the earliest first"
    },
    "badges": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^tbg_[A-Za-z0-9_-]{6,64}$"
          },
          "unit": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "name": {
            "type": "string"
          },
          "criteria": {
            "type": "string",
            "description": "the version of the badge’s criteria"
          },
          "issuedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "credential": {
            "type": "object",
            "description": "The unsigned Open Badges 3.0 AchievementCredential (C1-CRED signs and offers it)."
          }
        },
        "required": [
          "id",
          "unit",
          "name",
          "criteria",
          "issuedAt",
          "credential"
        ],
        "additionalProperties": false
      }
    },
    "history": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "recordId": {
            "type": "string",
            "pattern": "^tpr_[A-Za-z0-9_-]{6,64}$"
          },
          "engine": {
            "type": "string",
            "description": "the engine version that computed the record"
          },
          "computedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "through": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "state": {
            "type": "object",
            "description": "the record’s state: counts, dates and the review steps"
          },
          "sources": {
            "type": "object",
            "properties": {
              "runs": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
                },
                "description": "counted runs (each scenario and seed once) of scenarios that name the unit"
              },
              "plans": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
                },
                "description": "your published lesson plans that name it"
              },
              "studies": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^tst_[A-Za-z0-9_-]{6,64}$"
                },
                "description": "your study entries of it (learned, reviewed)"
              }
            },
            "required": [
              "runs",
              "plans",
              "studies"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "recordId",
          "engine",
          "computedAt",
          "through",
          "state",
          "sources"
        ],
        "additionalProperties": false
      },
      "description": "with `unit`: its records, the newest first"
    }
  },
  "required": [
    "engine",
    "refreshedAt",
    "overall",
    "units",
    "due",
    "badges"
  ],
  "additionalProperties": false
}
```

Example (teacher): My progress

```json
{"tenantId":"tn_abc123"}
```

Example (teacher): How wait time came along

```json
{"tenantId":"tn_abc123","unit":"wait-time","locale":"el"}
```

## `tdev.get_rehearsal`

One of your rehearsals with the state of each of its simulations, or (without an id) your latest rehearsals; with your progress in training (runs completed, rehearsals, minutes, terms practised, best and last score per scenario), your runs not yet over (the latest first) and the scenarios there are. Only you read it.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/get-rehearsal` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "rehearsalId": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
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
    "rehearsal": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "planId": {
          "type": "string",
          "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
        },
        "terms": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "maxItems": 20
        },
        "scenarios": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "scenarioId": {
                "type": "string",
                "pattern": "^[a-z][a-z0-9-]{2,60}$"
              },
              "title": {
                "type": "string"
              },
              "engine": {
                "type": "string",
                "enum": [
                  "dialogue@1",
                  "diagnosis@1",
                  "classroom@1",
                  "practicum@1"
                ]
              },
              "minutes": {
                "type": "integer",
                "minimum": 0
              },
              "simulationId": {
                "type": "string",
                "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
              },
              "status": {
                "type": "string",
                "enum": [
                  "open",
                  "running",
                  "completed"
                ]
              },
              "total": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              }
            },
            "required": [
              "scenarioId",
              "title",
              "engine",
              "minutes",
              "status"
            ],
            "additionalProperties": false
          },
          "maxItems": 4
        },
        "seed": {
          "type": "integer",
          "minimum": 0,
          "maximum": 4294967295
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "completed": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "tenantId",
        "title",
        "terms",
        "scenarios",
        "seed",
        "createdAt",
        "completed"
      ],
      "additionalProperties": false
    },
    "rehearsals": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "planId": {
            "type": "string",
            "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
          },
          "terms": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "maxItems": 20
          },
          "scenarios": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "scenarioId": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9-]{2,60}$"
                },
                "title": {
                  "type": "string"
                },
                "engine": {
                  "type": "string",
                  "enum": [
                    "dialogue@1",
                    "diagnosis@1",
                    "classroom@1",
                    "practicum@1"
                  ]
                },
                "minutes": {
                  "type": "integer",
                  "minimum": 0
                },
                "simulationId": {
                  "type": "string",
                  "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
                },
                "status": {
                  "type": "string",
                  "enum": [
                    "open",
                    "running",
                    "completed"
                  ]
                },
                "total": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                }
              },
              "required": [
                "scenarioId",
                "title",
                "engine",
                "minutes",
                "status"
              ],
              "additionalProperties": false
            },
            "maxItems": 4
          },
          "seed": {
            "type": "integer",
            "minimum": 0,
            "maximum": 4294967295
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "completed": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "tenantId",
          "title",
          "terms",
          "scenarios",
          "seed",
          "createdAt",
          "completed"
        ],
        "additionalProperties": false
      }
    },
    "progress": {
      "type": "object",
      "properties": {
        "completed": {
          "type": "integer",
          "minimum": 0
        },
        "rehearsals": {
          "type": "integer",
          "minimum": 0
        },
        "minutes": {
          "type": "integer",
          "minimum": 0
        },
        "terms": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          }
        },
        "scenarios": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "scenarioId": {
                "type": "string",
                "pattern": "^[a-z][a-z0-9-]{2,60}$"
              },
              "runs": {
                "type": "integer",
                "minimum": 0
              },
              "completed": {
                "type": "integer",
                "minimum": 0
              },
              "best": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "last": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "lastAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "scenarioId",
              "runs",
              "completed"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "completed",
        "rehearsals",
        "minutes",
        "terms",
        "scenarios"
      ],
      "additionalProperties": false
    },
    "unfinished": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "simulationId": {
            "type": "string",
            "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
          },
          "scenarioId": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{2,60}$"
          },
          "title": {
            "type": "string"
          },
          "engine": {
            "type": "string",
            "enum": [
              "dialogue@1",
              "diagnosis@1",
              "classroom@1",
              "practicum@1"
            ]
          },
          "step": {
            "type": "integer",
            "minimum": 0
          },
          "rehearsalId": {
            "type": "string",
            "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "simulationId",
          "scenarioId",
          "title",
          "engine",
          "step",
          "updatedAt"
        ],
        "additionalProperties": false,
        "description": "A run not yet over, to continue."
      }
    },
    "scenarios": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{2,60}$"
          },
          "version": {
            "type": "string"
          },
          "engine": {
            "type": "string",
            "enum": [
              "dialogue@1",
              "diagnosis@1",
              "classroom@1",
              "practicum@1"
            ]
          },
          "title": {
            "type": "string"
          },
          "summary": {
            "type": "string"
          },
          "terms": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            }
          },
          "minutes": {
            "type": "integer",
            "minimum": 0
          },
          "audience": {
            "type": "string",
            "enum": [
              "class",
              "tutor",
              "any"
            ],
            "description": "Whom it fits: class (a class teacher: the virtual class), tutor (the practicum), any."
          },
          "partner": {
            "type": "string",
            "enum": [
              "parent",
              "learner",
              "colleague"
            ],
            "description": "A difficult conversation (a dialogue@1 scenario): whom it is with. Absent: not a conversation."
          }
        },
        "required": [
          "id",
          "version",
          "engine",
          "title",
          "summary",
          "terms",
          "minutes",
          "audience"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "progress",
    "unfinished",
    "scenarios"
  ],
  "additionalProperties": false
}
```

Example (teacher): My training

```json
{"tenantId":"tn_abc123"}
```

## `tdev.get_simulation_view`

One of your simulations as it stands, in the language asked; once it is over, with its result and its debrief. Only you read it.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/get-simulation-view` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "simulationId": {
      "type": "string",
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "simulationId"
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
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "rehearsalId": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "scenarioId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{2,60}$"
    },
    "scenarioVersion": {
      "type": "string",
      "pattern": "^\\d+\\.\\d+\\.\\d+$"
    },
    "engine": {
      "type": "string",
      "enum": [
        "dialogue@1",
        "diagnosis@1",
        "classroom@1",
        "practicum@1"
      ]
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9][a-z0-9-]{0,40}$"
      },
      "maxItems": 40
    },
    "status": {
      "type": "string",
      "enum": [
        "running",
        "completed"
      ]
    },
    "result": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "object",
          "description": "criterion → 0 … 10 000"
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "criteria",
        "total"
      ],
      "additionalProperties": false
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "completedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "view": {
      "type": "object",
      "description": "The run now, as its engine shows it in the language asked: dialogue@1 a situation and its moves; diagnosis@1 the probes, the learner’s answers and what the diagnosis asks; classroom@1 the room (seats on or off task, hands up, answers shown after a check, the noise), the segment and the menu of moves; practicum@1 the week, the three learners with their histories, what was found by asking and each week’s log, the questions and what a plan costs."
    },
    "debrief": {
      "type": "object",
      "description": "Once the run is over: each step, what was best and why; for a diagnosis the hidden misconception and what each probe told apart; for a virtual class every learner’s hidden traits, each segment’s effects with their catalogue terms, the exit ticket and the criteria against the reference plays; for a practicum each learner’s model, hidden information (found when, used or not), units remembered at the end and every week."
    }
  },
  "required": [
    "id",
    "tenantId",
    "scenarioId",
    "scenarioVersion",
    "engine",
    "seed",
    "actions",
    "status",
    "startedAt",
    "revision",
    "view"
  ],
  "additionalProperties": false
}
```

Example (teacher): Where was I?

```json
{"tenantId":"tn_abc123","simulationId":"sim_abc123","locale":"el"}
```

## `tdev.get_training_suggestions`

Private suggestions for your own training, from patterns in the classes you teach (the class picture as you may read it, cells under five learners held back) and from your own training: each names the pattern by its code, how many of your classes and cells show it, and scenarios and catalogue terms to practise. Worked out for you alone when you ask; never stored, never shown to anyone else (no head teacher, no manager).

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/get-training-suggestions` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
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
    "suggestions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string",
            "enum": [
              "misconceptions_in_class",
              "stuck_items",
              "learners_need_help",
              "diagnostic_accuracy",
              "diagnostic_probing",
              "diagnostic_reconstruction",
              "diagnostic_assessment",
              "first_steps",
              "misconception_after_reteach",
              "plans_without_retrieval",
              "unused_distractors",
              "feedback_self_level",
              "predictions_off",
              "lessons_off_plan"
            ]
          },
          "scenarios": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9-]{2,60}$"
                },
                "title": {
                  "type": "string"
                }
              },
              "required": [
                "id",
                "title"
              ],
              "additionalProperties": false
            }
          },
          "terms": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            }
          },
          "technique": {
            "type": "object",
            "properties": {
              "term": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "unit": {
                "type": "object",
                "properties": {
                  "axis": {
                    "type": "string",
                    "pattern": "^[a-z][a-z0-9-]{1,79}$"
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
            },
            "required": [
              "term",
              "unit"
            ],
            "additionalProperties": false
          },
          "classes": {
            "type": "integer",
            "minimum": 0
          },
          "cells": {
            "type": "integer",
            "minimum": 0
          },
          "evidence": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "code",
          "scenarios",
          "terms",
          "classes",
          "cells",
          "evidence"
        ],
        "additionalProperties": false
      }
    },
    "classes": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "suggestions",
    "classes"
  ],
  "additionalProperties": false
}
```

Example (teacher): What should I practise?

```json
{"tenantId":"tn_abc123"}
```

## `tdev.get_weekly_suggestion`

Your advisor’s one technique for this ISO week (Monday to Sunday in your tenant’s time zone, UTC when it has none): the pattern in your own data that led to it and how much evidence shows it, the catalogue term and the unit that teaches it, and a scenario to practise it. The same all week: it is kept once made, from data up to the week’s start. The advisor proposes and never grades you: no score, rank or grade, and it changes nothing (it runs observe-only). With how often its earlier suggestions were taken up — a measure of the advisor, not of you. Only you read it.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/get-weekly-suggestion` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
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
    "week": {
      "type": "string",
      "pattern": "^\\d{4}-W(0[1-9]|[1-4]\\d|5[0-3])$"
    },
    "timeZone": {
      "type": "string"
    },
    "weekStart": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "weekEnd": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "suggestion": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^adv_[A-Za-z0-9_-]{6,64}$"
        },
        "pattern": {
          "type": "string",
          "enum": [
            "misconceptions_in_class",
            "stuck_items",
            "learners_need_help",
            "diagnostic_accuracy",
            "diagnostic_probing",
            "diagnostic_reconstruction",
            "diagnostic_assessment",
            "first_steps",
            "misconception_after_reteach",
            "plans_without_retrieval",
            "unused_distractors",
            "feedback_self_level",
            "predictions_off",
            "lessons_off_plan"
          ]
        },
        "reason": {
          "type": "object",
          "properties": {
            "code": {
              "type": "string",
              "enum": [
                "misconceptions_in_class",
                "stuck_items",
                "learners_need_help",
                "diagnostic_accuracy",
                "diagnostic_probing",
                "diagnostic_reconstruction",
                "diagnostic_assessment",
                "first_steps",
                "misconception_after_reteach",
                "plans_without_retrieval",
                "unused_distractors",
                "feedback_self_level",
                "predictions_off",
                "lessons_off_plan"
              ]
            },
            "key": {
              "type": "string"
            },
            "evidence": {
              "type": "object",
              "properties": {
                "size": {
                  "type": "integer",
                  "minimum": 1
                },
                "classes": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "size",
                "classes"
              ],
              "additionalProperties": false
            }
          },
          "required": [
            "code",
            "key",
            "evidence"
          ],
          "additionalProperties": false
        },
        "technique": {
          "type": "object",
          "properties": {
            "term": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "unit": {
              "type": "object",
              "properties": {
                "axis": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9-]{1,79}$"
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
          },
          "required": [
            "term",
            "unit"
          ],
          "additionalProperties": false
        },
        "scenario": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9-]{2,60}$"
            },
            "title": {
              "type": "string"
            },
            "minutes": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "id",
            "title",
            "minutes"
          ],
          "additionalProperties": false
        },
        "evidenceIds": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^[a-z]{2,4}_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 50
        },
        "engineVersion": {
          "type": "string",
          "pattern": "^advisor@\\d+\\.\\d+\\.\\d+$"
        },
        "decision": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string"
            },
            "agent": {
              "type": "string"
            },
            "version": {
              "type": "string"
            },
            "rollout": {
              "type": "string",
              "enum": [
                "observe_only",
                "soft_block",
                "hard_block"
              ]
            },
            "status": {
              "type": "string",
              "enum": [
                "applied",
                "observed",
                "deferred",
                "rejected"
              ]
            },
            "outcome": {
              "type": "object",
              "properties": {
                "measure": {
                  "type": "string"
                },
                "due": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
                }
              },
              "required": [
                "measure",
                "due"
              ],
              "additionalProperties": false
            }
          },
          "required": [
            "id",
            "agent",
            "version",
            "rollout",
            "status",
            "outcome"
          ],
          "additionalProperties": false
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "pattern",
        "reason",
        "technique",
        "scenario",
        "evidenceIds",
        "engineVersion",
        "decision",
        "createdAt"
      ],
      "additionalProperties": false
    },
    "none": {
      "type": "string",
      "enum": [
        "no_pattern"
      ],
      "description": "why there is no suggestion this week"
    },
    "history": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "week": {
            "type": "string",
            "pattern": "^\\d{4}-W(0[1-9]|[1-4]\\d|5[0-3])$"
          },
          "weekStart": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "pattern": {
            "type": "string",
            "enum": [
              "misconceptions_in_class",
              "stuck_items",
              "learners_need_help",
              "diagnostic_accuracy",
              "diagnostic_probing",
              "diagnostic_reconstruction",
              "diagnostic_assessment",
              "first_steps",
              "misconception_after_reteach",
              "plans_without_retrieval",
              "unused_distractors",
              "feedback_self_level",
              "predictions_off",
              "lessons_off_plan"
            ]
          },
          "technique": {
            "type": "object",
            "properties": {
              "term": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "unit": {
                "type": "object",
                "properties": {
                  "axis": {
                    "type": "string",
                    "pattern": "^[a-z][a-z0-9-]{1,79}$"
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
            },
            "required": [
              "term",
              "unit"
            ],
            "additionalProperties": false
          },
          "scenario": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z][a-z0-9-]{2,60}$"
              },
              "title": {
                "type": "string"
              },
              "minutes": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "id",
              "title",
              "minutes"
            ],
            "additionalProperties": false
          },
          "outcome": {
            "type": "string",
            "enum": [
              "taken_up",
              "not_taken_up",
              "open"
            ],
            "description": "whether the technique was practised or planned within 14 days of its week; open until then"
          },
          "due": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
            "description": "the day the outcome is measured"
          }
        },
        "required": [
          "week",
          "weekStart",
          "pattern",
          "technique",
          "scenario",
          "outcome",
          "due"
        ],
        "additionalProperties": false
      },
      "maxItems": 12,
      "description": "the earlier weeks’ suggestions, the newest first (this week’s is `suggestion`)"
    },
    "advisor": {
      "type": "object",
      "properties": {
        "agent": {
          "type": "string"
        },
        "version": {
          "type": "string"
        },
        "rollout": {
          "type": "string"
        },
        "measured": {
          "type": "integer",
          "minimum": 0
        },
        "followed": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "agent",
        "version",
        "rollout",
        "measured",
        "followed"
      ],
      "additionalProperties": false,
      "description": "The outcome loop: of the advisor’s suggestions measured, how many were followed by practice or planning with the term within 14 days."
    }
  },
  "required": [
    "week",
    "timeZone",
    "weekStart",
    "weekEnd",
    "history",
    "advisor"
  ],
  "additionalProperties": false
}
```

Example (teacher): This week’s technique

```json
{"tenantId":"tn_abc123","locale":"el"}
```

## `tdev.join_practice_group`

Join the tenant’s practice group for a subject (one of the tenant’s subjects, or your own label; the same subject written another way is the same group, made by its first member). Its members see who is in it, never anything of each other’s training.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/join-practice-group` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `PracticeGroupJoined` |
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
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    }
  },
  "required": [
    "tenantId",
    "subject"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "group": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^tpg_[A-Za-z0-9_-]{6,64}$"
        },
        "subject": {
          "type": "string",
          "maxLength": 80
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "mine": {
          "type": "boolean",
          "description": "you are in it"
        },
        "members": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "personId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "displayName": {
                "type": "string"
              },
              "joinedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "personId",
              "joinedAt"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "id",
        "subject",
        "createdAt",
        "mine",
        "members"
      ],
      "additionalProperties": false,
      "description": "A practice group: who is in it, nothing of their training."
    },
    "joined": {
      "type": "boolean",
      "description": "false: you were in it already"
    }
  },
  "required": [
    "group",
    "joined"
  ],
  "additionalProperties": false
}
```

Example (teacher): Physics teachers

```json
{"tenantId":"tn_abc123","subject":"Physics"}
```

## `tdev.leave_practice_group`

Leave a practice group. The group stays for its other members.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/leave-practice-group` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `PracticeGroupLeft` |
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
    "groupId": {
      "type": "string",
      "pattern": "^tpg_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "groupId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "groupId": {
      "type": "string",
      "pattern": "^tpg_[A-Za-z0-9_-]{6,64}$"
    },
    "left": {
      "type": "boolean",
      "description": "false: you were not in it"
    }
  },
  "required": [
    "groupId",
    "left"
  ],
  "additionalProperties": false
}
```

Example (teacher): Leave

```json
{"tenantId":"tn_abc123","groupId":"tpg_abc123"}
```

## `tdev.list_observations`

The observations you asked for and those asked of you (the latest first), the common rubric in your language, and colleagues from your practice groups to ask. Only the two people of an observation read it; nobody else, no manager.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/list-observations` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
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
    "asked": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^tob_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "role": {
            "type": "string",
            "enum": [
              "observed",
              "observer"
            ],
            "description": "what the reader is in it"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "personName": {
            "type": "string"
          },
          "observerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "observerName": {
            "type": "string"
          },
          "kind": {
            "type": "string",
            "enum": [
              "peer",
              "mentor"
            ]
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "lessonAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "classTitle": {
            "type": "string",
            "description": "the class’s title, copied when asked"
          },
          "planId": {
            "type": "string",
            "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
          },
          "planTitle": {
            "type": "string",
            "description": "the plan’s title, copied when asked"
          },
          "focus": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "criterion": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9-]{1,40}$"
                },
                "label": {
                  "type": "string"
                },
                "summary": {
                  "type": "string"
                }
              },
              "required": [
                "criterion",
                "label",
                "summary"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "rubric": {
            "type": "string"
          },
          "rubricVersion": {
            "type": "string"
          },
          "status": {
            "type": "string",
            "enum": [
              "requested",
              "declined",
              "submitted"
            ]
          },
          "notes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "criterion": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9-]{1,40}$"
                },
                "label": {
                  "type": "string"
                },
                "level": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 4
                },
                "levelName": {
                  "type": "string"
                },
                "descriptor": {
                  "type": "string",
                  "description": "the rubric’s descriptor of that level (absent when the rubric moved to another version)"
                },
                "evidence": {
                  "type": "string",
                  "maxLength": 1000
                }
              },
              "required": [
                "criterion",
                "label",
                "level",
                "levelName",
                "evidence"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "comment": {
            "type": "string",
            "maxLength": 2000
          },
          "requestedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "answeredAt": {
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
          "role",
          "personId",
          "observerId",
          "kind",
          "focus",
          "rubric",
          "rubricVersion",
          "status",
          "requestedAt",
          "revision"
        ],
        "additionalProperties": false,
        "description": "A peer observation, read only by the teacher observed and the observer. No overall score."
      }
    },
    "askedOfMe": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^tob_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "role": {
            "type": "string",
            "enum": [
              "observed",
              "observer"
            ],
            "description": "what the reader is in it"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "personName": {
            "type": "string"
          },
          "observerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "observerName": {
            "type": "string"
          },
          "kind": {
            "type": "string",
            "enum": [
              "peer",
              "mentor"
            ]
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "lessonAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "classTitle": {
            "type": "string",
            "description": "the class’s title, copied when asked"
          },
          "planId": {
            "type": "string",
            "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
          },
          "planTitle": {
            "type": "string",
            "description": "the plan’s title, copied when asked"
          },
          "focus": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "criterion": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9-]{1,40}$"
                },
                "label": {
                  "type": "string"
                },
                "summary": {
                  "type": "string"
                }
              },
              "required": [
                "criterion",
                "label",
                "summary"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "rubric": {
            "type": "string"
          },
          "rubricVersion": {
            "type": "string"
          },
          "status": {
            "type": "string",
            "enum": [
              "requested",
              "declined",
              "submitted"
            ]
          },
          "notes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "criterion": {
                  "type": "string",
                  "pattern": "^[a-z][a-z0-9-]{1,40}$"
                },
                "label": {
                  "type": "string"
                },
                "level": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 4
                },
                "levelName": {
                  "type": "string"
                },
                "descriptor": {
                  "type": "string",
                  "description": "the rubric’s descriptor of that level (absent when the rubric moved to another version)"
                },
                "evidence": {
                  "type": "string",
                  "maxLength": 1000
                }
              },
              "required": [
                "criterion",
                "label",
                "level",
                "levelName",
                "evidence"
              ],
              "additionalProperties": false
            },
            "maxItems": 6
          },
          "comment": {
            "type": "string",
            "maxLength": 2000
          },
          "requestedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "answeredAt": {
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
          "role",
          "personId",
          "observerId",
          "kind",
          "focus",
          "rubric",
          "rubricVersion",
          "status",
          "requestedAt",
          "revision"
        ],
        "additionalProperties": false,
        "description": "A peer observation, read only by the teacher observed and the observer. No overall score."
      }
    },
    "rubric": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string"
        },
        "version": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "levels": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "minItems": 4,
          "maxItems": 4
        },
        "criteria": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z][a-z0-9-]{1,40}$"
              },
              "label": {
                "type": "string"
              },
              "summary": {
                "type": "string"
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                }
              },
              "levels": {
                "type": "array",
                "items": {
                  "type": "string"
                },
                "minItems": 4,
                "maxItems": 4
              }
            },
            "required": [
              "id",
              "label",
              "summary",
              "terms",
              "levels"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "id",
        "version",
        "title",
        "levels",
        "criteria"
      ],
      "additionalProperties": false,
      "description": "The common rubric in the language asked: four descriptive levels per criterion."
    },
    "suggested": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "displayName": {
            "type": "string"
          }
        },
        "required": [
          "personId"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "asked",
    "askedOfMe",
    "rubric",
    "suggested"
  ],
  "additionalProperties": false
}
```

Example (teacher): My observations

```json
{"tenantId":"tn_abc123"}
```

## `tdev.list_practice_groups`

The tenant’s practice groups by subject, who is in each and whether you are, and the tenant’s subjects (its settings) to start one. Nothing of anyone’s training.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/list-practice-groups` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^tpg_[A-Za-z0-9_-]{6,64}$"
          },
          "subject": {
            "type": "string",
            "maxLength": 80
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "mine": {
            "type": "boolean",
            "description": "you are in it"
          },
          "members": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "personId": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "displayName": {
                  "type": "string"
                },
                "joinedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "personId",
                "joinedAt"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "subject",
          "createdAt",
          "mine",
          "members"
        ],
        "additionalProperties": false,
        "description": "A practice group: who is in it, nothing of their training."
      }
    },
    "subjects": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "groups",
    "subjects"
  ],
  "additionalProperties": false
}
```

Example (teacher): Practice groups

```json
{"tenantId":"tn_abc123"}
```

## `tdev.list_taught_lessons`

The lessons you taught lately, to reflect on: the lessons of the classes you teach (their attendance lessons) that started in the last days (14 unless given, at most 31) and before now, the newest first, each with its class and, once you reflected on it, your reflection. Only lessons of classes you teach; only you read your reflections.

| | |
|---|---|
| Kind | query |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `GET /v1/tdev/list-taught-lessons` |
| MCP | — |
| Scopes | `tdev:read` |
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
    "days": {
      "type": "integer",
      "minimum": 1,
      "maximum": 31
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
    "from": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lessons": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "lessonId": {
            "type": "string",
            "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
          },
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "classTitle": {
            "type": "string"
          },
          "title": {
            "type": "string"
          },
          "startsAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "reflection": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^rf_[A-Za-z0-9_-]{6,64}$"
              },
              "tenantId": {
                "type": "string",
                "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
              },
              "classId": {
                "type": "string",
                "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
              },
              "lessonId": {
                "type": "string",
                "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
              },
              "planId": {
                "type": "string",
                "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
              },
              "taughtAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "subject": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
              },
              "terms": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                }
              },
              "went": {
                "type": "string",
                "enum": [
                  "as_planned",
                  "partly",
                  "not_as_planned"
                ]
              },
              "next": {
                "type": "string",
                "enum": [
                  "keep",
                  "adjust",
                  "change"
                ]
              },
              "note": {
                "type": "string",
                "minLength": 1,
                "maxLength": 500,
                "description": "your private note: yours alone"
              },
              "createdAt": {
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
              }
            },
            "required": [
              "id",
              "tenantId",
              "taughtAt",
              "terms",
              "went",
              "next",
              "createdAt",
              "updatedAt",
              "revision"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "lessonId",
          "classId",
          "classTitle",
          "startsAt"
        ],
        "additionalProperties": false
      },
      "maxItems": 60
    }
  },
  "required": [
    "from",
    "lessons"
  ],
  "additionalProperties": false
}
```

Example (teacher): What can I reflect on?

```json
{"tenantId":"tn_abc123","days":1}
```

## `tdev.record_reflection`

After a lesson, two taps — how it went (as planned, partly, not as planned) and what you will do next time (keep, adjust, change) — and an optional private note (up to 500 characters; yours alone, never in an event, an audit entry or a log). On a lesson of a class you teach (its attendance lesson), on a lesson plan you made or one of a class you teach, or both; the plan’s pedagogy terms and subject are kept with it. One per lesson: recording again replaces yours (its revision moves on; give expectedRevision to be sure you replace the one you read). Only you read it.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/record-reflection` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `ReflectionRecorded` |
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
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "taughtAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "went": {
      "type": "string",
      "enum": [
        "as_planned",
        "partly",
        "not_as_planned"
      ]
    },
    "next": {
      "type": "string",
      "enum": [
        "keep",
        "adjust",
        "change"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 500,
      "description": "empty: no note"
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "went",
    "next"
  ],
  "additionalProperties": false,
  "description": "A lessonId, a planId or both; taughtAt only without a lesson (default: now)."
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^rf_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonId": {
      "type": "string",
      "pattern": "^al_[A-Za-z0-9_-]{6,64}$"
    },
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "taughtAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
        "maxLength": 80
      }
    },
    "went": {
      "type": "string",
      "enum": [
        "as_planned",
        "partly",
        "not_as_planned"
      ]
    },
    "next": {
      "type": "string",
      "enum": [
        "keep",
        "adjust",
        "change"
      ]
    },
    "note": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "description": "your private note: yours alone"
    },
    "createdAt": {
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
    }
  },
  "required": [
    "id",
    "tenantId",
    "taughtAt",
    "terms",
    "went",
    "next",
    "createdAt",
    "updatedAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Partly; adjust next time

```json
{"tenantId":"tn_abc123","lessonId":"al_abc123","planId":"lp_abc123","went":"partly","next":"adjust","note":"The warm-up ran long."}
```

## `tdev.record_study`

Record that you studied a training unit (a term of the pedagogy catalogue: `learned`) or reviewed it (`reviewed`). A review done when its step is due moves the spaced review on (1, 3, 7, 16, 35 days after learning). When the unit’s badge criteria are met (learned, practised in at least two counted simulations, the first review done) its badge is issued. Answers the unit’s record. Only you read it.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/record-study` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `TrainingUnitStudied`, `CredentialIssued` |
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
    "unit": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "kind": {
      "type": "string",
      "enum": [
        "learned",
        "reviewed"
      ]
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "unit",
    "kind"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "studyId": {
      "type": "string",
      "pattern": "^tst_[A-Za-z0-9_-]{6,64}$"
    },
    "unit": {
      "type": "object",
      "properties": {
        "unit": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "name": {
          "type": "string",
          "description": "the term’s name in the language asked (its id when the catalogue has none)"
        },
        "learnedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "practised": {
          "type": "integer",
          "minimum": 0
        },
        "applied": {
          "type": "integer",
          "minimum": 0
        },
        "reviewed": {
          "type": "integer",
          "minimum": 0,
          "maximum": 5
        },
        "steps": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "step": {
                "type": "integer",
                "minimum": 1,
                "maximum": 5
              },
              "day": {
                "type": "integer",
                "enum": [
                  1,
                  3,
                  7,
                  16,
                  35
                ]
              },
              "dueAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "doneAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "step",
              "day"
            ],
            "additionalProperties": false,
            "description": "A step of the spaced review: due at the start of its UTC day; absent dueAt while an earlier step is open."
          },
          "maxItems": 5
        },
        "nextReviewAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "due": {
          "type": "boolean",
          "description": "its next review is due now"
        },
        "badgeId": {
          "type": "string",
          "pattern": "^tbg_[A-Za-z0-9_-]{6,64}$"
        },
        "recordId": {
          "type": "string",
          "pattern": "^tpr_[A-Za-z0-9_-]{6,64}$"
        },
        "engine": {
          "type": "string",
          "description": "the engine version that computed the record"
        },
        "computedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "through": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "sources": {
          "type": "object",
          "properties": {
            "runs": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
              },
              "description": "counted runs (each scenario and seed once) of scenarios that name the unit"
            },
            "plans": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
              },
              "description": "your published lesson plans that name it"
            },
            "studies": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^tst_[A-Za-z0-9_-]{6,64}$"
              },
              "description": "your study entries of it (learned, reviewed)"
            }
          },
          "required": [
            "runs",
            "plans",
            "studies"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "unit",
        "name",
        "practised",
        "applied",
        "reviewed",
        "steps",
        "due",
        "recordId",
        "engine",
        "computedAt",
        "through",
        "sources"
      ],
      "additionalProperties": false,
      "description": "A training unit (a catalogue term) as a derived record: counts and dates, never a score."
    },
    "badge": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^tbg_[A-Za-z0-9_-]{6,64}$"
        },
        "unit": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "name": {
          "type": "string"
        },
        "criteria": {
          "type": "string",
          "description": "the version of the badge’s criteria"
        },
        "issuedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "credential": {
          "type": "object",
          "description": "The unsigned Open Badges 3.0 AchievementCredential (C1-CRED signs and offers it)."
        }
      },
      "required": [
        "id",
        "unit",
        "name",
        "criteria",
        "issuedAt",
        "credential"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "studyId",
    "unit"
  ],
  "additionalProperties": false
}
```

Example (teacher): I studied wait time

```json
{"tenantId":"tn_abc123","unit":"wait-time","kind":"learned"}
```

Example (teacher): I reviewed it

```json
{"tenantId":"tn_abc123","unit":"wait-time","kind":"reviewed"}
```

## `tdev.replay`

Play one of your simulations again from its seed and its actions, step by step, and check that it gives the same views and the same result (deterministic replay). Changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/replay` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `SimulationReplayed` |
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
    "simulationId": {
      "type": "string",
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "simulationId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "simulationId": {
      "type": "string",
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "steps": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "the view after each action, the first before any"
      },
      "maxItems": 41
    },
    "result": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "object",
          "description": "criterion → 0 … 10 000"
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "criteria",
        "total"
      ],
      "additionalProperties": false
    },
    "same": {
      "type": "boolean",
      "description": "the replay gives the stored result"
    }
  },
  "required": [
    "simulationId",
    "seed",
    "steps",
    "same"
  ],
  "additionalProperties": false
}
```

Example (teacher): Watch it again

```json
{"tenantId":"tn_abc123","simulationId":"sim_abc123"}
```

## `tdev.request_observation`

Ask a colleague (a teacher, admin or owner of the tenant; `peer`) or a mentor (`mentor`) to observe one of your lessons with the common rubric: optionally a lesson of a class you teach (`classId` and when it starts, `lessonAt`: a meeting of its timetable, or any time within 400 days of today) or a lesson plan (one you made or of a class you teach; not a discarded one; of the lesson’s class when a lesson is named too), and the rubric’s criteria to look at (all of them when none are named). The class’s and the plan’s titles are copied for the observer. The observer is told. Only the two of you read the observation.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/request-observation` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `ObservationRequested` |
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
    "observerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "kind": {
      "type": "string",
      "enum": [
        "peer",
        "mentor"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "focus": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z][a-z0-9-]{1,40}$"
      },
      "maxItems": 6
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "observerId",
    "kind"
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
      "pattern": "^tob_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "role": {
      "type": "string",
      "enum": [
        "observed",
        "observer"
      ],
      "description": "what the reader is in it"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "personName": {
      "type": "string"
    },
    "observerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "observerName": {
      "type": "string"
    },
    "kind": {
      "type": "string",
      "enum": [
        "peer",
        "mentor"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classTitle": {
      "type": "string",
      "description": "the class’s title, copied when asked"
    },
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "planTitle": {
      "type": "string",
      "description": "the plan’s title, copied when asked"
    },
    "focus": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{1,40}$"
          },
          "label": {
            "type": "string"
          },
          "summary": {
            "type": "string"
          }
        },
        "required": [
          "criterion",
          "label",
          "summary"
        ],
        "additionalProperties": false
      },
      "maxItems": 6
    },
    "rubric": {
      "type": "string"
    },
    "rubricVersion": {
      "type": "string"
    },
    "status": {
      "type": "string",
      "enum": [
        "requested",
        "declined",
        "submitted"
      ]
    },
    "notes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{1,40}$"
          },
          "label": {
            "type": "string"
          },
          "level": {
            "type": "integer",
            "minimum": 1,
            "maximum": 4
          },
          "levelName": {
            "type": "string"
          },
          "descriptor": {
            "type": "string",
            "description": "the rubric’s descriptor of that level (absent when the rubric moved to another version)"
          },
          "evidence": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "criterion",
          "label",
          "level",
          "levelName",
          "evidence"
        ],
        "additionalProperties": false
      },
      "maxItems": 6
    },
    "comment": {
      "type": "string",
      "maxLength": 2000
    },
    "requestedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "answeredAt": {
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
    "role",
    "personId",
    "observerId",
    "kind",
    "focus",
    "rubric",
    "rubricVersion",
    "status",
    "requestedAt",
    "revision"
  ],
  "additionalProperties": false,
  "description": "A peer observation, read only by the teacher observed and the observer. No overall score."
}
```

Example (teacher): Watch my feedback and my class’s climate

```json
{"tenantId":"tn_abc123","observerId":"p_colleague","kind":"peer","focus":["feedback","climate"]}
```

## `tdev.start_rehearsal`

Rehearse a lesson before teaching it: one of the lesson plans you may read (its title and its pedagogy’s terms are taken from it, and you walk through its phases), or a lesson named by its title and the pedagogy catalogue’s terms it uses; get up to four short simulations that practise them (dialogues and diagnoses; with no term shared, one of each kind; a virtual class’s lesson and a practicum are played on their own). For the teacher alone.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/start-rehearsal` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `RehearsalStarted` |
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
    "terms": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
        "maxLength": 80
      },
      "maxItems": 20
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId"
  ],
  "additionalProperties": false,
  "description": "A planId, or a title (with the terms); with both, the title and terms given replace the plan’s."
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
        "maxLength": 80
      },
      "maxItems": 20
    },
    "scenarios": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "scenarioId": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{2,60}$"
          },
          "title": {
            "type": "string"
          },
          "engine": {
            "type": "string",
            "enum": [
              "dialogue@1",
              "diagnosis@1",
              "classroom@1",
              "practicum@1"
            ]
          },
          "minutes": {
            "type": "integer",
            "minimum": 0
          },
          "simulationId": {
            "type": "string",
            "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
          },
          "status": {
            "type": "string",
            "enum": [
              "open",
              "running",
              "completed"
            ]
          },
          "total": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          }
        },
        "required": [
          "scenarioId",
          "title",
          "engine",
          "minutes",
          "status"
        ],
        "additionalProperties": false
      },
      "maxItems": 4
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "completed": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "tenantId",
    "title",
    "terms",
    "scenarios",
    "seed",
    "createdAt",
    "completed"
  ],
  "additionalProperties": false
}
```

Example (teacher): A lesson with a warm-up and a prediction

```json
{"tenantId":"tn_abc123","title":"Falling bodies","terms":["retrieval-warm-up","predict-observe-explain"]}
```

Example (teacher): Rehearse my lesson plan

```json
{"tenantId":"tn_abc123","planId":"lp_abc123"}
```

## `tdev.start_simulation`

Start a short simulation of a scenario, from a seed (given, or drawn): the same seed and the same actions always give the same run. Optionally as part of one of your rehearsals. Answers the first view in the language asked.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/start-simulation` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `SimulationStarted` |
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
    "scenarioId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{2,60}$"
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "rehearsalId": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "scenarioId"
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
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "rehearsalId": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "scenarioId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{2,60}$"
    },
    "scenarioVersion": {
      "type": "string",
      "pattern": "^\\d+\\.\\d+\\.\\d+$"
    },
    "engine": {
      "type": "string",
      "enum": [
        "dialogue@1",
        "diagnosis@1",
        "classroom@1",
        "practicum@1"
      ]
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9][a-z0-9-]{0,40}$"
      },
      "maxItems": 40
    },
    "status": {
      "type": "string",
      "enum": [
        "running",
        "completed"
      ]
    },
    "result": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "object",
          "description": "criterion → 0 … 10 000"
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "criteria",
        "total"
      ],
      "additionalProperties": false
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "completedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "view": {
      "type": "object",
      "description": "The run now, as its engine shows it in the language asked: dialogue@1 a situation and its moves; diagnosis@1 the probes, the learner’s answers and what the diagnosis asks; classroom@1 the room (seats on or off task, hands up, answers shown after a check, the noise), the segment and the menu of moves; practicum@1 the week, the three learners with their histories, what was found by asking and each week’s log, the questions and what a plan costs."
    },
    "debrief": {
      "type": "object",
      "description": "Once the run is over: each step, what was best and why; for a diagnosis the hidden misconception and what each probe told apart; for a virtual class every learner’s hidden traits, each segment’s effects with their catalogue terms, the exit ticket and the criteria against the reference plays; for a practicum each learner’s model, hidden information (found when, used or not), units remembered at the end and every week."
    }
  },
  "required": [
    "id",
    "tenantId",
    "scenarioId",
    "scenarioVersion",
    "engine",
    "seed",
    "actions",
    "status",
    "startedAt",
    "revision",
    "view"
  ],
  "additionalProperties": false
}
```

Example (teacher): Silence after a question, seed 7

```json
{"tenantId":"tn_abc123","scenarioId":"wait-time","seed":7}
```

## `tdev.submit_diagnosis`

End a diagnosis of a virtual learner: your hypothesis (a misconception of the library, or none), the error reconstructed (what the learner would answer on the exercises kept back, and optionally the failure subtype of the error ontology behind it) and your judgements of which exercises tell which hypotheses apart. Graded by the four criteria of diagnostic competence — accuracy, probing (what your probes discriminate, so any good probe earns it), reconstruction and assessment of assessment — each 0 … 10 000, with the debrief. Only you see it.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/submit-diagnosis` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `DiagnosisSubmitted`, `RehearsalCompleted`, `CredentialIssued` |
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
    "simulationId": {
      "type": "string",
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "hypothesis": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]{0,40}$"
    },
    "predictions": {
      "type": "array",
      "items": {
        "type": "integer",
        "minimum": 0,
        "maximum": 20
      },
      "maxItems": 20
    },
    "failure": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]{0,63}$"
    },
    "judgements": {
      "type": "array",
      "items": {
        "type": "boolean"
      },
      "maxItems": 20
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "simulationId",
    "hypothesis",
    "predictions",
    "judgements"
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
      "pattern": "^sim_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "rehearsalId": {
      "type": "string",
      "pattern": "^rh_[A-Za-z0-9_-]{6,64}$"
    },
    "scenarioId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{2,60}$"
    },
    "scenarioVersion": {
      "type": "string",
      "pattern": "^\\d+\\.\\d+\\.\\d+$"
    },
    "engine": {
      "type": "string",
      "enum": [
        "dialogue@1",
        "diagnosis@1",
        "classroom@1",
        "practicum@1"
      ]
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9][a-z0-9-]{0,40}$"
      },
      "maxItems": 40
    },
    "status": {
      "type": "string",
      "enum": [
        "running",
        "completed"
      ]
    },
    "result": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "object",
          "description": "criterion → 0 … 10 000"
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      },
      "required": [
        "criteria",
        "total"
      ],
      "additionalProperties": false
    },
    "startedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "completedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "view": {
      "type": "object",
      "description": "The run now, as its engine shows it in the language asked: dialogue@1 a situation and its moves; diagnosis@1 the probes, the learner’s answers and what the diagnosis asks; classroom@1 the room (seats on or off task, hands up, answers shown after a check, the noise), the segment and the menu of moves; practicum@1 the week, the three learners with their histories, what was found by asking and each week’s log, the questions and what a plan costs."
    },
    "debrief": {
      "type": "object",
      "description": "Once the run is over: each step, what was best and why; for a diagnosis the hidden misconception and what each probe told apart; for a virtual class every learner’s hidden traits, each segment’s effects with their catalogue terms, the exit ticket and the criteria against the reference plays; for a practicum each learner’s model, hidden information (found when, used or not), units remembered at the end and every week."
    }
  },
  "required": [
    "id",
    "tenantId",
    "scenarioId",
    "scenarioVersion",
    "engine",
    "seed",
    "actions",
    "status",
    "startedAt",
    "revision",
    "view"
  ],
  "additionalProperties": false
}
```

Example (teacher): Longer is larger

```json
{"tenantId":"tn_abc123","simulationId":"sim_abc123","hypothesis":"longer-is-larger","predictions":[1,0],"failure":"proactive_interference","judgements":[true,false,true]}
```

## `tdev.submit_observation`

As the observer, answer an observation asked of you: per criterion of its focus a level of the common rubric (1 … 4, each with its descriptor) and what you saw, and a free comment; or decline it (`decline`). Once. No overall score. Only you and the teacher observed read it; they are told.

| | |
|---|---|
| Kind | command |
| Context | C18 |
| Version | 1.0.0 |
| HTTP | `POST /v1/tdev/submit-observation` |
| MCP | — |
| Scopes | `tdev:write` |
| Emits | `ObservationSubmitted`, `ObservationDeclined` |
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
    "observationId": {
      "type": "string",
      "pattern": "^tob_[A-Za-z0-9_-]{6,64}$"
    },
    "decline": {
      "type": "boolean"
    },
    "notes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{1,40}$"
          },
          "level": {
            "type": "integer",
            "minimum": 1,
            "maximum": 4
          },
          "evidence": {
            "type": "string",
            "minLength": 1,
            "maxLength": 1000
          }
        },
        "required": [
          "criterion",
          "level",
          "evidence"
        ],
        "additionalProperties": false
      },
      "maxItems": 6
    },
    "comment": {
      "type": "string",
      "maxLength": 2000
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 1
    },
    "locale": {
      "type": "string",
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    }
  },
  "required": [
    "tenantId",
    "observationId"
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
      "pattern": "^tob_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "role": {
      "type": "string",
      "enum": [
        "observed",
        "observer"
      ],
      "description": "what the reader is in it"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "personName": {
      "type": "string"
    },
    "observerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "observerName": {
      "type": "string"
    },
    "kind": {
      "type": "string",
      "enum": [
        "peer",
        "mentor"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "lessonAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "classTitle": {
      "type": "string",
      "description": "the class’s title, copied when asked"
    },
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "planTitle": {
      "type": "string",
      "description": "the plan’s title, copied when asked"
    },
    "focus": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{1,40}$"
          },
          "label": {
            "type": "string"
          },
          "summary": {
            "type": "string"
          }
        },
        "required": [
          "criterion",
          "label",
          "summary"
        ],
        "additionalProperties": false
      },
      "maxItems": 6
    },
    "rubric": {
      "type": "string"
    },
    "rubricVersion": {
      "type": "string"
    },
    "status": {
      "type": "string",
      "enum": [
        "requested",
        "declined",
        "submitted"
      ]
    },
    "notes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "criterion": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9-]{1,40}$"
          },
          "label": {
            "type": "string"
          },
          "level": {
            "type": "integer",
            "minimum": 1,
            "maximum": 4
          },
          "levelName": {
            "type": "string"
          },
          "descriptor": {
            "type": "string",
            "description": "the rubric’s descriptor of that level (absent when the rubric moved to another version)"
          },
          "evidence": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "criterion",
          "label",
          "level",
          "levelName",
          "evidence"
        ],
        "additionalProperties": false
      },
      "maxItems": 6
    },
    "comment": {
      "type": "string",
      "maxLength": 2000
    },
    "requestedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "answeredAt": {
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
    "role",
    "personId",
    "observerId",
    "kind",
    "focus",
    "rubric",
    "rubricVersion",
    "status",
    "requestedAt",
    "revision"
  ],
  "additionalProperties": false,
  "description": "A peer observation, read only by the teacher observed and the observer. No overall score."
}
```

Example (teacher): What I saw

```json
{"tenantId":"tn_abc123","observationId":"tob_abc123","notes":[{"criterion":"feedback","level":3,"evidence":"Each pair heard what to fix next."}],"comment":"Thank you for having me."}
```

Example (teacher): I cannot this time

```json
{"tenantId":"tn_abc123","observationId":"tob_abc123","decline":true}
```
