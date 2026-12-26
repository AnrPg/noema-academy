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
| Emits | `SimulationCompleted`, `RehearsalCompleted` |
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
    "advisor"
  ],
  "additionalProperties": false
}
```

Example (teacher): This week’s technique

```json
{"tenantId":"tn_abc123","locale":"el"}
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
| Emits | `DiagnosisSubmitted`, `RehearsalCompleted` |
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
