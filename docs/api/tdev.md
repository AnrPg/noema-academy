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
              "first_steps"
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
          "classes": {
            "type": "integer",
            "minimum": 0
          },
          "cells": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "code",
          "scenarios",
          "terms",
          "classes",
          "cells"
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
