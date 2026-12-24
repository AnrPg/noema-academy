# pedagogy

Generated from the operation registry. Do not edit.

## `pedagogy.explain_decision`

Why the selector applied or rejected one term or one move of a plan: the entries that name it, with their level, the term that led to it and every reason code; a chosen term whose every move was removed is kept_without_moves (it stays in the plan as a label). The same input as pedagogy.preview_plan, and the term or rule asked about.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.1.0 |
| HTTP | `GET /v1/pedagogy/explain-decision` |
| MCP | — |
| Scopes | `pedagogy:read` |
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
    "policy": {
      "type": "string",
      "pattern": "^(draft|catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "plan": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "choices": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "mode": {
            "enum": [
              "locked",
              "restricted",
              "open"
            ]
          },
          "terms": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "maxItems": 100
          },
          "chosen": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "maxItems": 100
          }
        },
        "required": [
          "axis",
          "mode",
          "terms"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "constraints": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "level": {
            "enum": [
              "law",
              "accommodation",
              "assessment"
            ]
          },
          "forbid": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9_]{0,79}$"
            },
            "minItems": 1,
            "maxItems": 50
          }
        },
        "required": [
          "level",
          "forbid"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "suggestions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "source": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "term"
        ],
        "additionalProperties": false
      },
      "maxItems": 50
    },
    "preferences": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "source": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "term"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "term": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "rule": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]{0,79}$"
    }
  },
  "required": [
    "tenantId",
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
    "policy": {
      "type": "string",
      "pattern": "^(draft|catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "about": {
      "type": "object",
      "properties": {
        "term": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "rule": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9_]{0,79}$"
        }
      },
      "additionalProperties": false
    },
    "decision": {
      "enum": [
        "applied",
        "partly",
        "kept_without_moves",
        "rejected",
        "absent"
      ]
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "level": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "by": {
            "enum": [
              "teacher",
              "selector"
            ]
          },
          "source": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "axis",
          "term",
          "level",
          "by"
        ],
        "additionalProperties": false
      }
    },
    "moves": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "rule": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,79}$"
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "level": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "priority": {
            "type": "integer",
            "minimum": 1,
            "maximum": 999
          },
          "coverage": {
            "enum": [
              "executable",
              "constraint",
              "rationale",
              "counterexample",
              "pending"
            ]
          },
          "alsoFrom": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            }
          }
        },
        "required": [
          "rule",
          "term",
          "level",
          "priority",
          "coverage"
        ],
        "additionalProperties": false
      }
    },
    "rejected": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "what": {
            "enum": [
              "term",
              "move",
              "constraint"
            ]
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "rule": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,79}$"
          },
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "from": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "by": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "code": {
            "enum": [
              "myth",
              "unknown_term",
              "wrong_axis",
              "law",
              "accommodation",
              "assessment",
              "teacher_locked",
              "teacher_choice",
              "outside_restricted",
              "lower_priority"
            ]
          },
          "teacher": {
            "type": "boolean"
          },
          "alsoFrom": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            }
          }
        },
        "required": [
          "what",
          "from",
          "code",
          "teacher"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "policy",
    "release",
    "about",
    "decision",
    "terms",
    "moves",
    "rejected"
  ],
  "additionalProperties": false
}
```

Example (teacher): Why no time pressure

```json
{"tenantId":"tn_abc123","choices":[{"axis":"principle","mode":"open","terms":[]}],"constraints":[{"level":"accommodation","forbid":["timed_challenge"]}],"rule":"timed_challenge"}
```

## `pedagogy.get_axis`

One of the 20 axes of the pedagogy catalogue: its question, family, whether a lesson chooses it, its sub-axes, and its terms (in the latest release, or the one named).

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/get-axis` |
| MCP | — |
| Scopes | `pedagogy:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "axis": {
      "enum": [
        "learning-theory",
        "subject-theory",
        "principle",
        "learner-factor",
        "myth",
        "approach",
        "planning-model",
        "reference-framework",
        "syllabus-type",
        "lesson-framework",
        "delivery-mode",
        "teacher-role",
        "instructional-strategy",
        "technique",
        "assessment-type",
        "activity-type",
        "interaction-pattern",
        "learner-strategy",
        "engagement-element",
        "material-type"
      ]
    },
    "subAxis": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    }
  },
  "required": [
    "axis"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "release": {
      "type": "object",
      "properties": {
        "version": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "hash": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        }
      },
      "required": [
        "version",
        "hash"
      ],
      "additionalProperties": false
    },
    "axis": {
      "type": "object",
      "properties": {
        "id": {
          "enum": [
            "learning-theory",
            "subject-theory",
            "principle",
            "learner-factor",
            "myth",
            "approach",
            "planning-model",
            "reference-framework",
            "syllabus-type",
            "lesson-framework",
            "delivery-mode",
            "teacher-role",
            "instructional-strategy",
            "technique",
            "assessment-type",
            "activity-type",
            "interaction-pattern",
            "learner-strategy",
            "engagement-element",
            "material-type"
          ]
        },
        "number": {
          "type": "integer",
          "minimum": 1,
          "maximum": 20
        },
        "family": {
          "enum": [
            "foundations",
            "design",
            "teacher",
            "learner"
          ]
        },
        "selection": {
          "enum": [
            "required",
            "derived",
            "never"
          ]
        },
        "name": {
          "type": "object",
          "properties": {
            "en": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "el": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "ru": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "de": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "fr": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "required": [
            "en"
          ],
          "additionalProperties": false
        },
        "question": {
          "type": "object",
          "properties": {
            "en": {
              "type": "string",
              "minLength": 1,
              "maxLength": 300
            },
            "el": {
              "type": "string",
              "minLength": 1,
              "maxLength": 300
            },
            "ru": {
              "type": "string",
              "minLength": 1,
              "maxLength": 300
            },
            "de": {
              "type": "string",
              "minLength": 1,
              "maxLength": 300
            },
            "fr": {
              "type": "string",
              "minLength": 1,
              "maxLength": 300
            }
          },
          "required": [
            "en"
          ],
          "additionalProperties": false
        },
        "summary": {
          "type": "object",
          "properties": {
            "en": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "el": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "ru": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "de": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "fr": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            }
          },
          "additionalProperties": false
        },
        "subAxes": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "name": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              },
              "question": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "id",
              "name"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "id",
        "number",
        "family",
        "selection",
        "name",
        "question",
        "subAxes"
      ],
      "additionalProperties": false
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "subAxis": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "name": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "required": [
              "en"
            ],
            "additionalProperties": false
          },
          "field": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
            "maxLength": 120
          },
          "evidence": {
            "enum": [
              "strong",
              "moderate",
              "weak",
              "refuted"
            ]
          },
          "activityKind": {
            "enum": [
              "task",
              "exercise"
            ]
          },
          "line": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "additionalProperties": false
          },
          "needs": {
            "type": "integer",
            "minimum": 0,
            "maximum": 20
          }
        },
        "required": [
          "id",
          "axis",
          "name",
          "field",
          "needs"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "release",
    "axis",
    "terms"
  ],
  "additionalProperties": false
}
```

Example (teacher): The objective taxonomies of the planning model

```json
{"axis":"planning-model","subAxis":"objective-taxonomy"}
```

## `pedagogy.get_coverage`

Coverage per term: which terms change what the app does (executable, constraint), which only explain (rationale) or show what a thing is not (counterexample), which are pending (with the reason), which are only a design label (no binding) and which are myths (never). Counts for the whole catalogue; the bound terms, or every term of one axis.

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/get-coverage` |
| MCP | — |
| Scopes | `pedagogy:read` |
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
    "policy": {
      "type": "string",
      "pattern": "^(catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "axis": {
      "enum": [
        "learning-theory",
        "subject-theory",
        "principle",
        "learner-factor",
        "myth",
        "approach",
        "planning-model",
        "reference-framework",
        "syllabus-type",
        "lesson-framework",
        "delivery-mode",
        "teacher-role",
        "instructional-strategy",
        "technique",
        "assessment-type",
        "activity-type",
        "interaction-pattern",
        "learner-strategy",
        "engagement-element",
        "material-type"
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
    "policy": {
      "type": "string",
      "pattern": "^(draft|catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "counts": {
      "type": "object",
      "properties": {
        "executable": {
          "type": "integer",
          "minimum": 0
        },
        "constraint": {
          "type": "integer",
          "minimum": 0
        },
        "rationale": {
          "type": "integer",
          "minimum": 0
        },
        "counterexample": {
          "type": "integer",
          "minimum": 0
        },
        "pending": {
          "type": "integer",
          "minimum": 0
        },
        "label": {
          "type": "integer",
          "minimum": 0
        },
        "myth": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "executable",
        "constraint",
        "rationale",
        "counterexample",
        "pending",
        "label",
        "myth"
      ],
      "additionalProperties": false
    },
    "complete": {
      "type": "boolean"
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "standing": {
            "enum": [
              "executable",
              "constraint",
              "rationale",
              "counterexample",
              "pending",
              "label",
              "myth"
            ]
          },
          "rules": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9_]{0,79}$"
            }
          },
          "priority": {
            "type": "integer",
            "minimum": 1,
            "maximum": 999
          },
          "pendingReason": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          }
        },
        "required": [
          "term",
          "axis",
          "standing"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "policy",
    "release",
    "counts",
    "complete",
    "terms"
  ],
  "additionalProperties": false
}
```

Example (teacher): What the techniques do

```json
{"tenantId":"tn_abc123","axis":"technique"}
```

## `pedagogy.get_term`

One term of the pedagogy catalogue: names in every language it has, aliases, field, evidence, the item dimensions it needs from every item, what it makes the app do, and the templates that lock or restrict it.

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/get-term` |
| MCP | — |
| Scopes | `pedagogy:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "term": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    }
  },
  "required": [
    "term"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "release": {
      "type": "object",
      "properties": {
        "version": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "hash": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        }
      },
      "required": [
        "version",
        "hash"
      ],
      "additionalProperties": false
    },
    "term": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "axis": {
          "enum": [
            "learning-theory",
            "subject-theory",
            "principle",
            "learner-factor",
            "myth",
            "approach",
            "planning-model",
            "reference-framework",
            "syllabus-type",
            "lesson-framework",
            "delivery-mode",
            "teacher-role",
            "instructional-strategy",
            "technique",
            "assessment-type",
            "activity-type",
            "interaction-pattern",
            "learner-strategy",
            "engagement-element",
            "material-type"
          ]
        },
        "subAxis": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "name": {
          "type": "object",
          "properties": {
            "en": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "el": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "ru": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "de": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "fr": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            }
          },
          "required": [
            "en"
          ],
          "additionalProperties": false
        },
        "aliases": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "maxItems": 60
        },
        "field": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
          "maxLength": 120
        },
        "group": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        },
        "summary": {
          "type": "object",
          "properties": {
            "en": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "el": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "ru": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "de": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            },
            "fr": {
              "type": "string",
              "minLength": 1,
              "maxLength": 4000
            }
          },
          "additionalProperties": false
        },
        "evidence": {
          "enum": [
            "strong",
            "moderate",
            "weak",
            "refuted"
          ]
        },
        "activityKind": {
          "enum": [
            "task",
            "exercise"
          ]
        },
        "itemDimensions": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "dimension": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "required": {
                "type": "boolean"
              },
              "values": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "minItems": 1,
                "maxItems": 40
              },
              "coverage": {
                "type": "object",
                "properties": {
                  "rule": {
                    "enum": [
                      "every_item",
                      "each_value",
                      "any_item"
                    ]
                  },
                  "min": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 100
                  }
                },
                "required": [
                  "rule"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "dimension",
              "required",
              "coverage"
            ],
            "additionalProperties": false
          },
          "maxItems": 20
        }
      },
      "required": [
        "id",
        "axis",
        "name",
        "aliases",
        "field",
        "itemDimensions"
      ],
      "additionalProperties": false
    },
    "dimensions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "name": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "required": [
              "en"
            ],
            "additionalProperties": false
          },
          "summary": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 4000
              }
            },
            "additionalProperties": false
          },
          "ordered": {
            "type": "boolean"
          },
          "values": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "name": {
                  "type": "object",
                  "properties": {
                    "en": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "el": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "ru": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "de": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "fr": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    }
                  },
                  "required": [
                    "en"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "id",
                "name"
              ],
              "additionalProperties": false
            },
            "minItems": 2,
            "maxItems": 40
          }
        },
        "required": [
          "id",
          "name",
          "ordered",
          "values"
        ],
        "additionalProperties": false
      }
    },
    "binding": {
      "type": "object",
      "properties": {
        "rules": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "coverage": {
          "enum": [
            "executable",
            "constraint",
            "rationale"
          ]
        }
      },
      "required": [
        "rules",
        "coverage"
      ],
      "additionalProperties": false
    },
    "templates": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "name": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "required": [
              "en"
            ],
            "additionalProperties": false
          },
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "mode": {
            "enum": [
              "locked",
              "restricted"
            ]
          }
        },
        "required": [
          "id",
          "name",
          "axis",
          "mode"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "release",
    "term",
    "dimensions",
    "templates"
  ],
  "additionalProperties": false
}
```

Example (teacher): What revised Bloom needs from every item

```json
{"term":"revised-bloom-taxonomy"}
```

## `pedagogy.import_release`

Import a release of the pedagogy catalogue (made by tools/pedagogy_import): checked, kept under its version for good, announced once. The same release again changes nothing and announces nothing; other content under a version already kept is refused (input.constraint, rule version_taken).

| | |
|---|---|
| Kind | command |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `POST /v1/pedagogy/import-release` |
| MCP | — |
| Scopes | `pedagogy:import` |
| Emits | `PedagogyCatalogReleased` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "release": {
      "type": "object",
      "properties": {
        "format": {
          "enum": [
            "noema.pedagogy-catalog/1"
          ]
        },
        "version": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "source": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300
        },
        "fields": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
                "maxLength": 120
              },
              "parent": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
                "maxLength": 120
              },
              "name": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "id",
              "name"
            ],
            "additionalProperties": false
          },
          "maxItems": 200
        },
        "axes": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "number": {
                "type": "integer",
                "minimum": 1,
                "maximum": 20
              },
              "family": {
                "enum": [
                  "foundations",
                  "design",
                  "teacher",
                  "learner"
                ]
              },
              "selection": {
                "enum": [
                  "required",
                  "derived",
                  "never"
                ]
              },
              "name": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              },
              "question": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 300
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              },
              "summary": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  }
                },
                "additionalProperties": false
              },
              "subAxes": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "name": {
                      "type": "object",
                      "properties": {
                        "en": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "el": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "ru": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "de": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "fr": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        }
                      },
                      "required": [
                        "en"
                      ],
                      "additionalProperties": false
                    },
                    "question": {
                      "type": "object",
                      "properties": {
                        "en": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 300
                        },
                        "el": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 300
                        },
                        "ru": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 300
                        },
                        "de": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 300
                        },
                        "fr": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 300
                        }
                      },
                      "required": [
                        "en"
                      ],
                      "additionalProperties": false
                    }
                  },
                  "required": [
                    "id",
                    "name"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 20
              }
            },
            "required": [
              "id",
              "number",
              "family",
              "selection",
              "name",
              "question",
              "subAxes"
            ],
            "additionalProperties": false
          },
          "minItems": 20,
          "maxItems": 20
        },
        "dimensions": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "name": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              },
              "summary": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  }
                },
                "additionalProperties": false
              },
              "ordered": {
                "type": "boolean"
              },
              "values": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "name": {
                      "type": "object",
                      "properties": {
                        "en": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "el": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "ru": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "de": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        },
                        "fr": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 200
                        }
                      },
                      "required": [
                        "en"
                      ],
                      "additionalProperties": false
                    }
                  },
                  "required": [
                    "id",
                    "name"
                  ],
                  "additionalProperties": false
                },
                "minItems": 2,
                "maxItems": 40
              }
            },
            "required": [
              "id",
              "name",
              "ordered",
              "values"
            ],
            "additionalProperties": false
          },
          "maxItems": 200
        },
        "terms": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "subAxis": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "name": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              },
              "aliases": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "maxItems": 60
              },
              "field": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
                "maxLength": 120
              },
              "group": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "summary": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  }
                },
                "additionalProperties": false
              },
              "evidence": {
                "enum": [
                  "strong",
                  "moderate",
                  "weak",
                  "refuted"
                ]
              },
              "activityKind": {
                "enum": [
                  "task",
                  "exercise"
                ]
              },
              "itemDimensions": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "dimension": {
                      "type": "string",
                      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                      "maxLength": 80
                    },
                    "required": {
                      "type": "boolean"
                    },
                    "values": {
                      "type": "array",
                      "items": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "minItems": 1,
                      "maxItems": 40
                    },
                    "coverage": {
                      "type": "object",
                      "properties": {
                        "rule": {
                          "enum": [
                            "every_item",
                            "each_value",
                            "any_item"
                          ]
                        },
                        "min": {
                          "type": "integer",
                          "minimum": 1,
                          "maximum": 100
                        }
                      },
                      "required": [
                        "rule"
                      ],
                      "additionalProperties": false
                    }
                  },
                  "required": [
                    "dimension",
                    "required",
                    "coverage"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 20
              }
            },
            "required": [
              "id",
              "axis",
              "name",
              "aliases",
              "field",
              "itemDimensions"
            ],
            "additionalProperties": false
          },
          "maxItems": 5000
        },
        "templates": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "name": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              },
              "aliases": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                },
                "maxItems": 60
              },
              "family": {
                "enum": [
                  "behavioural",
                  "information-processing",
                  "social",
                  "personal",
                  "hybrid",
                  "andragogical",
                  "organisational",
                  "planning",
                  "language-method"
                ]
              },
              "field": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
                "maxLength": 120
              },
              "summary": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 4000
                  }
                },
                "additionalProperties": false
              },
              "people": {
                "type": "string",
                "minLength": 1,
                "maxLength": 300
              },
              "evidence": {
                "enum": [
                  "strong",
                  "moderate",
                  "weak",
                  "refuted"
                ]
              },
              "rules": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "axis": {
                      "enum": [
                        "learning-theory",
                        "subject-theory",
                        "principle",
                        "learner-factor",
                        "myth",
                        "approach",
                        "planning-model",
                        "reference-framework",
                        "syllabus-type",
                        "lesson-framework",
                        "delivery-mode",
                        "teacher-role",
                        "instructional-strategy",
                        "technique",
                        "assessment-type",
                        "activity-type",
                        "interaction-pattern",
                        "learner-strategy",
                        "engagement-element",
                        "material-type"
                      ]
                    },
                    "mode": {
                      "enum": [
                        "locked",
                        "restricted"
                      ]
                    },
                    "terms": {
                      "type": "array",
                      "items": {
                        "type": "string",
                        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                        "maxLength": 80
                      },
                      "minItems": 1,
                      "maxItems": 100
                    }
                  },
                  "required": [
                    "axis",
                    "mode",
                    "terms"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 20
              }
            },
            "required": [
              "id",
              "name",
              "aliases",
              "family",
              "field",
              "rules"
            ],
            "additionalProperties": false
          },
          "maxItems": 500
        },
        "bindings": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "term": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "rules": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^[a-z0-9_]{1,80}$"
                },
                "minItems": 1,
                "maxItems": 20
              },
              "coverage": {
                "enum": [
                  "executable",
                  "constraint",
                  "rationale"
                ]
              }
            },
            "required": [
              "term",
              "rules",
              "coverage"
            ],
            "additionalProperties": false
          },
          "maxItems": 500
        }
      },
      "required": [
        "format",
        "version",
        "source",
        "fields",
        "axes",
        "dimensions",
        "terms",
        "templates",
        "bindings"
      ],
      "additionalProperties": false
    },
    "decisions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pc_[A-Za-z0-9_-]{6,64}$"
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
      },
      "maxItems": 500
    }
  },
  "required": [
    "release"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "version": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "hash": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "status": {
      "enum": [
        "released",
        "unchanged"
      ]
    },
    "counts": {
      "type": "object",
      "properties": {
        "axes": {
          "type": "integer",
          "minimum": 0
        },
        "terms": {
          "type": "integer",
          "minimum": 0
        },
        "templates": {
          "type": "integer",
          "minimum": 0
        },
        "dimensions": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "axes",
        "terms",
        "templates",
        "dimensions"
      ],
      "additionalProperties": false
    },
    "decided": {
      "type": "integer",
      "minimum": 0,
      "maximum": 500
    }
  },
  "required": [
    "version",
    "hash",
    "status",
    "counts",
    "decided"
  ],
  "additionalProperties": false
}
```

Example (service): A release with one term

```json
{"release":{"format":"noema.pedagogy-catalog/1","version":"1.0.0","source":"example","fields":[{"id":"general","name":{"en":"General"}}],"axes":[{"id":"planning-model","number":7,"family":"design","selection":"required","name":{"en":"Planning model"},"question":{"en":"How do I plan goals, activities and assessment?"},"subAxes":[{"id":"objective-taxonomy","name":{"en":"Objective taxonomy"}}]}],"dimensions":[],"terms":[],"templates":[],"bindings":[]}}
```

## `pedagogy.list_axes`

The pedagogy catalogue at a glance: the release, its counts, the 20 axes in their order (family, question, sub-axes, how many terms each) and the fields of teaching (in the latest release, or the one named).

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/list-axes` |
| MCP | — |
| Scopes | `pedagogy:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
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
    "release": {
      "type": "object",
      "properties": {
        "version": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "hash": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        }
      },
      "required": [
        "version",
        "hash"
      ],
      "additionalProperties": false
    },
    "counts": {
      "type": "object",
      "properties": {
        "axes": {
          "type": "integer",
          "minimum": 0
        },
        "terms": {
          "type": "integer",
          "minimum": 0
        },
        "templates": {
          "type": "integer",
          "minimum": 0
        },
        "dimensions": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "axes",
        "terms",
        "templates",
        "dimensions"
      ],
      "additionalProperties": false
    },
    "axes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "number": {
            "type": "integer",
            "minimum": 1,
            "maximum": 20
          },
          "family": {
            "enum": [
              "foundations",
              "design",
              "teacher",
              "learner"
            ]
          },
          "selection": {
            "enum": [
              "required",
              "derived",
              "never"
            ]
          },
          "name": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "required": [
              "en"
            ],
            "additionalProperties": false
          },
          "question": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 300
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 300
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 300
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 300
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 300
              }
            },
            "required": [
              "en"
            ],
            "additionalProperties": false
          },
          "subAxes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                  "maxLength": 80
                },
                "name": {
                  "type": "object",
                  "properties": {
                    "en": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "el": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "ru": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "de": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    },
                    "fr": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 200
                    }
                  },
                  "required": [
                    "en"
                  ],
                  "additionalProperties": false
                },
                "question": {
                  "type": "object",
                  "properties": {
                    "en": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 300
                    },
                    "el": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 300
                    },
                    "ru": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 300
                    },
                    "de": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 300
                    },
                    "fr": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 300
                    }
                  },
                  "required": [
                    "en"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "id",
                "name"
              ],
              "additionalProperties": false
            },
            "maxItems": 20
          },
          "terms": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "id",
          "number",
          "family",
          "selection",
          "name",
          "question",
          "subAxes",
          "terms"
        ],
        "additionalProperties": false
      },
      "minItems": 20,
      "maxItems": 20
    },
    "fields": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
            "maxLength": 120
          },
          "parent": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
            "maxLength": 120
          },
          "name": {
            "type": "object",
            "properties": {
              "en": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "el": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "ru": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "de": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "fr": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              }
            },
            "required": [
              "en"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "id",
          "name"
        ],
        "additionalProperties": false
      },
      "maxItems": 200
    }
  },
  "required": [
    "release",
    "counts",
    "axes",
    "fields"
  ],
  "additionalProperties": false
}
```

Example (teacher): The axes of the latest release

```json
{}
```

## `pedagogy.list_bindings`

The bindings a tenant runs on: what each term of the pedagogy catalogue makes the app do (rule codes), its priority (lower first) and coverage. Without policy, the tenant’s draft: the defaults of «noema self-study» with the tenant’s own bindings over them (origin); with policy, a published one. Also lists the tenant’s published policies and names the one in force (inForce).

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/list-bindings` |
| MCP | — |
| Scopes | `pedagogy:read` |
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
    "policy": {
      "type": "string",
      "pattern": "^(catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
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
    "policy": {
      "type": "string",
      "pattern": "^(draft|catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "inForce": {
      "type": "string",
      "pattern": "^(catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "base": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "bindings": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "rules": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9_]{0,79}$"
            },
            "maxItems": 20
          },
          "priority": {
            "type": "integer",
            "minimum": 1,
            "maximum": 999
          },
          "coverage": {
            "enum": [
              "executable",
              "constraint",
              "rationale",
              "counterexample",
              "pending"
            ]
          },
          "pendingReason": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          },
          "origin": {
            "enum": [
              "default",
              "tenant"
            ]
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          },
          "savedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "term",
          "rules",
          "priority",
          "coverage"
        ],
        "additionalProperties": false
      },
      "maxItems": 500
    },
    "published": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$",
            "maxLength": 120
          },
          "release": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
          },
          "coverage": {
            "type": "object",
            "properties": {
              "executable": {
                "type": "integer",
                "minimum": 0
              },
              "constraint": {
                "type": "integer",
                "minimum": 0
              },
              "rationale": {
                "type": "integer",
                "minimum": 0
              },
              "counterexample": {
                "type": "integer",
                "minimum": 0
              },
              "pending": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "executable",
              "constraint",
              "rationale",
              "counterexample",
              "pending"
            ],
            "additionalProperties": false
          },
          "complete": {
            "type": "boolean"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "release",
          "coverage",
          "complete",
          "publishedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "policy",
    "inForce",
    "base",
    "release",
    "bindings",
    "published"
  ],
  "additionalProperties": false
}
```

Example (admin): The draft of a school

```json
{"tenantId":"tn_abc123"}
```

## `pedagogy.list_my_corrections`

The corrections the person proposed, newest first, with where each stands: proposed, approved into a release, or rejected. Nobody reads another person’s proposals here.

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/list-my-corrections` |
| MCP | — |
| Scopes | `pedagogy:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "status": {
      "enum": [
        "proposed",
        "approved",
        "rejected"
      ]
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^pc_[A-Za-z0-9_-]{6,64}$"
          },
          "release": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
          },
          "target": {
            "enum": [
              "axis",
              "term",
              "template",
              "dimension"
            ]
          },
          "targetId": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "field": {
            "enum": [
              "name",
              "question",
              "summary",
              "aliases",
              "axis",
              "sub_axis",
              "field",
              "evidence",
              "item_dimensions",
              "rules",
              "values",
              "other"
            ]
          },
          "proposed": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2000
          },
          "reason": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2000
          },
          "lang": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "proposedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "status": {
            "enum": [
              "proposed",
              "approved",
              "rejected"
            ]
          },
          "decidedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "release",
          "target",
          "targetId",
          "field",
          "proposed",
          "reason",
          "proposedAt",
          "status"
        ],
        "additionalProperties": false
      },
      "maxItems": 100
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): My open proposals

```json
{"status":"proposed"}
```

## `pedagogy.preview_plan`

What the automatic selector makes of a plan’s pedagogy: the terms per axis (the teacher’s, kept as they are, and those the policy or the learner fill in where the teacher left room), the moves (rule codes) with the term and level that led to each, and every rejection with its reason code. Seven levels, the first wins: law, accommodation, locked, assessment, restricted, policy, learner_preference. It never changes a teacher’s choice silently.

| | |
|---|---|
| Kind | query |
| Context | C16 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/preview-plan` |
| MCP | — |
| Scopes | `pedagogy:read` |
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
    "policy": {
      "type": "string",
      "pattern": "^(draft|catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "plan": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "choices": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "mode": {
            "enum": [
              "locked",
              "restricted",
              "open"
            ]
          },
          "terms": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "maxItems": 100
          },
          "chosen": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            },
            "maxItems": 100
          }
        },
        "required": [
          "axis",
          "mode",
          "terms"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "constraints": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "level": {
            "enum": [
              "law",
              "accommodation",
              "assessment"
            ]
          },
          "forbid": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9_]{0,79}$"
            },
            "minItems": 1,
            "maxItems": 50
          }
        },
        "required": [
          "level",
          "forbid"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    },
    "suggestions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "source": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "term"
        ],
        "additionalProperties": false
      },
      "maxItems": 50
    },
    "preferences": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "source": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "term"
        ],
        "additionalProperties": false
      },
      "maxItems": 20
    }
  },
  "required": [
    "tenantId",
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
    "policy": {
      "type": "string",
      "pattern": "^(draft|catalogue-defaults|[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3}))$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "plan": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "level": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "by": {
            "enum": [
              "teacher",
              "selector"
            ]
          },
          "source": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,63}$"
          }
        },
        "required": [
          "axis",
          "term",
          "level",
          "by"
        ],
        "additionalProperties": false
      }
    },
    "moves": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "rule": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,79}$"
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "level": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "priority": {
            "type": "integer",
            "minimum": 1,
            "maximum": 999
          },
          "coverage": {
            "enum": [
              "executable",
              "constraint",
              "rationale",
              "counterexample",
              "pending"
            ]
          },
          "alsoFrom": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            }
          }
        },
        "required": [
          "rule",
          "term",
          "level",
          "priority",
          "coverage"
        ],
        "additionalProperties": false
      }
    },
    "rejected": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "what": {
            "enum": [
              "term",
              "move",
              "constraint"
            ]
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "rule": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_]{0,79}$"
          },
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "from": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "by": {
            "enum": [
              "law",
              "accommodation",
              "locked",
              "assessment",
              "restricted",
              "policy",
              "learner_preference"
            ]
          },
          "code": {
            "enum": [
              "myth",
              "unknown_term",
              "wrong_axis",
              "law",
              "accommodation",
              "assessment",
              "teacher_locked",
              "teacher_choice",
              "outside_restricted",
              "lower_priority"
            ]
          },
          "teacher": {
            "type": "boolean"
          },
          "alsoFrom": {
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
              "maxLength": 80
            }
          }
        },
        "required": [
          "what",
          "from",
          "code",
          "teacher"
        ],
        "additionalProperties": false
      }
    },
    "labels": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
        "maxLength": 80
      }
    },
    "undecided": {
      "type": "array",
      "items": {
        "enum": [
          "learning-theory",
          "subject-theory",
          "principle",
          "learner-factor",
          "myth",
          "approach",
          "planning-model",
          "reference-framework",
          "syllabus-type",
          "lesson-framework",
          "delivery-mode",
          "teacher-role",
          "instructional-strategy",
          "technique",
          "assessment-type",
          "activity-type",
          "interaction-pattern",
          "learner-strategy",
          "engagement-element",
          "material-type"
        ]
      }
    },
    "teacherChoicesKept": {
      "type": "boolean"
    }
  },
  "required": [
    "policy",
    "release",
    "terms",
    "moves",
    "rejected",
    "labels",
    "undecided",
    "teacherChoicesKept"
  ],
  "additionalProperties": false
}
```

Example (teacher): A locked technique and a learner who prefers learning styles

```json
{"tenantId":"tn_abc123","plan":"lp_week1","choices":[{"axis":"technique","mode":"locked","terms":["socratic-questioning"]}],"constraints":[{"level":"accommodation","forbid":["timed_challenge"]}],"preferences":[{"term":"learning-styles"}]}
```

## `pedagogy.propose_correction`

Propose a correction of the pedagogy catalogue (a name, a summary, the axis a term belongs to …) with the reason. It changes nothing: a person reviews it, and an approved one comes in the next release.

| | |
|---|---|
| Kind | command |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `POST /v1/pedagogy/propose-correction` |
| MCP | — |
| Scopes | `pedagogy:write` |
| Emits | `CorrectionProposed` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "target": {
      "enum": [
        "axis",
        "term",
        "template",
        "dimension"
      ]
    },
    "id": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "field": {
      "enum": [
        "name",
        "question",
        "summary",
        "aliases",
        "axis",
        "sub_axis",
        "field",
        "evidence",
        "item_dimensions",
        "rules",
        "values",
        "other"
      ]
    },
    "proposed": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "lang": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    }
  },
  "required": [
    "target",
    "id",
    "field",
    "proposed",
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
      "pattern": "^pc_[A-Za-z0-9_-]{6,64}$"
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "target": {
      "enum": [
        "axis",
        "term",
        "template",
        "dimension"
      ]
    },
    "targetId": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "field": {
      "enum": [
        "name",
        "question",
        "summary",
        "aliases",
        "axis",
        "sub_axis",
        "field",
        "evidence",
        "item_dimensions",
        "rules",
        "values",
        "other"
      ]
    },
    "status": {
      "enum": [
        "proposed"
      ]
    }
  },
  "required": [
    "id",
    "release",
    "target",
    "targetId",
    "field",
    "status"
  ],
  "additionalProperties": false
}
```

Example (teacher): A better English name

```json
{"target":"term","id":"revised-bloom-taxonomy","field":"name","lang":"en","proposed":"Bloom’s taxonomy (revised, 2001)","reason":"Teachers know it by the year of the revision."}
```

## `pedagogy.publish_policy`

Publish the tenant’s draft as a policy name@version, checked against the catalogue (no myth, no unknown term, no rule of the law) and never changed after; its version must come after the tenant’s earlier ones of that name. It says whether its coverage is complete (no binding pending). Once published it is the tenant’s policy in force (derived from the tenant’s published policies, its last one; event PedagogyPolicyPublished, no setting is written): pedagogy.preview_plan and pedagogy.explain_decision run on it unless a call names another policy or the draft.

| | |
|---|---|
| Kind | command |
| Context | C17 |
| Version | 1.2.0 |
| HTTP | `POST /v1/pedagogy/publish-policy` |
| MCP | — |
| Scopes | `pedagogy:write` |
| Emits | `PedagogyPolicyPublished` |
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
    "name": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "version": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    }
  },
  "required": [
    "tenantId",
    "name",
    "version"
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
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*@(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$",
      "maxLength": 120
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "coverage": {
      "type": "object",
      "properties": {
        "executable": {
          "type": "integer",
          "minimum": 0
        },
        "constraint": {
          "type": "integer",
          "minimum": 0
        },
        "rationale": {
          "type": "integer",
          "minimum": 0
        },
        "counterexample": {
          "type": "integer",
          "minimum": 0
        },
        "pending": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "executable",
        "constraint",
        "rationale",
        "counterexample",
        "pending"
      ],
      "additionalProperties": false
    },
    "complete": {
      "type": "boolean"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "already": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "release",
    "coverage",
    "complete",
    "publishedAt"
  ],
  "additionalProperties": false
}
```

Example (admin): The school’s first policy

```json
{"tenantId":"tn_abc123","name":"school","version":"1.0.0"}
```

## `pedagogy.save_binding`

Save one binding in the tenant’s draft: a term of the catalogue, the rule codes it makes the app follow, its priority and coverage (a pending one says why). By the tenant’s owner or admins. A myth is never bound (input.constraint, rule myth); the law’s rules never run (rule law); an unknown term is refused (rule unknown_term).

| | |
|---|---|
| Kind | command |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `POST /v1/pedagogy/save-binding` |
| MCP | — |
| Scopes | `pedagogy:write` |
| Emits | `PedagogyBindingSaved` |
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
    "term": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "rules": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z][a-z0-9_]{0,79}$"
      },
      "maxItems": 20
    },
    "priority": {
      "type": "integer",
      "minimum": 1,
      "maximum": 999
    },
    "coverage": {
      "enum": [
        "executable",
        "constraint",
        "rationale",
        "counterexample",
        "pending"
      ]
    },
    "pendingReason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "expectedRevision": {
      "type": "integer",
      "minimum": 0
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    }
  },
  "required": [
    "tenantId",
    "term",
    "rules",
    "priority",
    "coverage",
    "expectedRevision"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "term": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
      "maxLength": 80
    },
    "rules": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z][a-z0-9_]{0,79}$"
      },
      "maxItems": 20
    },
    "priority": {
      "type": "integer",
      "minimum": 1,
      "maximum": 999
    },
    "coverage": {
      "enum": [
        "executable",
        "constraint",
        "rationale",
        "counterexample",
        "pending"
      ]
    },
    "pendingReason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "origin": {
      "enum": [
        "default",
        "tenant"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "savedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "term",
    "rules",
    "priority",
    "coverage"
  ],
  "additionalProperties": false
}
```

Example (admin): Retrieval first, before every other move

```json
{"tenantId":"tn_abc123","term":"retrieval-based-learning","rules":["question_before_reveal","warm_up_with_recall"],"priority":5,"coverage":"executable","expectedRevision":0}
```

Example (admin): Learning styles: a myth, refused

```json
{"tenantId":"tn_abc123","term":"learning-styles","rules":["match_style"],"priority":30,"coverage":"executable","expectedRevision":0}
```

## `pedagogy.search_terms`

Search the pedagogy catalogue’s terms by name or alias in any language (accents and case ignored), optionally on one axis, in one family of axes, of one evidence (or none rated) or for one field of teaching; best first, with how many matched in all. Without q, every term the filters let through, in the axes’ order.

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/search-terms` |
| MCP | — |
| Scopes | `pedagogy:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "q": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "axis": {
      "enum": [
        "learning-theory",
        "subject-theory",
        "principle",
        "learner-factor",
        "myth",
        "approach",
        "planning-model",
        "reference-framework",
        "syllabus-type",
        "lesson-framework",
        "delivery-mode",
        "teacher-role",
        "instructional-strategy",
        "technique",
        "assessment-type",
        "activity-type",
        "interaction-pattern",
        "learner-strategy",
        "engagement-element",
        "material-type"
      ]
    },
    "family": {
      "enum": [
        "foundations",
        "design",
        "teacher",
        "learner"
      ]
    },
    "evidence": {
      "enum": [
        "strong",
        "moderate",
        "weak",
        "refuted",
        "unrated"
      ]
    },
    "field": {
      "type": "string",
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
      "maxLength": 120
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 50
    },
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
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
    "release": {
      "type": "object",
      "properties": {
        "version": {
          "type": "string",
          "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
        },
        "hash": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        }
      },
      "required": [
        "version",
        "hash"
      ],
      "additionalProperties": false
    },
    "hits": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "term": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "axis": {
                "enum": [
                  "learning-theory",
                  "subject-theory",
                  "principle",
                  "learner-factor",
                  "myth",
                  "approach",
                  "planning-model",
                  "reference-framework",
                  "syllabus-type",
                  "lesson-framework",
                  "delivery-mode",
                  "teacher-role",
                  "instructional-strategy",
                  "technique",
                  "assessment-type",
                  "activity-type",
                  "interaction-pattern",
                  "learner-strategy",
                  "engagement-element",
                  "material-type"
                ]
              },
              "subAxis": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
                "maxLength": 80
              },
              "name": {
                "type": "object",
                "properties": {
                  "en": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "el": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "ru": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "de": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  },
                  "fr": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "required": [
                  "en"
                ],
                "additionalProperties": false
              },
              "field": {
                "type": "string",
                "pattern": "^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$",
                "maxLength": 120
              },
              "evidence": {
                "enum": [
                  "strong",
                  "moderate",
                  "weak",
                  "refuted"
                ]
              },
              "activityKind": {
                "enum": [
                  "task",
                  "exercise"
                ]
              }
            },
            "required": [
              "id",
              "axis",
              "name",
              "field"
            ],
            "additionalProperties": false
          },
          "score": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100
          }
        },
        "required": [
          "term",
          "score"
        ],
        "additionalProperties": false
      }
    },
    "total": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "release",
    "hits",
    "total"
  ],
  "additionalProperties": false
}
```

Example (teacher): Bloom, typed in Greek

```json
{"q":"ταξινομια bloom"}
```

## `pedagogy.suggest_from_class_data`

Catalogue terms suggested by the class picture (a wrong answer many still give, items the class is stuck on, learners who need help, what it knows): fixed rules over the cells the picture shows (5 learners or more). Suggestions only: nothing is applied; the teacher chooses with plan.set_pedagogy. A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C17 |
| Version | 1.1.0 |
| HTTP | `GET /v1/pedagogy/suggest-from-class-data` |
| MCP | `noema_pedagogy_suggest_from_class_data` |
| Scopes | `pedagogy:read` |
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
    "planId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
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
    "release": {
      "type": "string",
      "pattern": "^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$"
    },
    "suggestions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "axis": {
            "enum": [
              "learning-theory",
              "subject-theory",
              "principle",
              "learner-factor",
              "myth",
              "approach",
              "planning-model",
              "reference-framework",
              "syllabus-type",
              "lesson-framework",
              "delivery-mode",
              "teacher-role",
              "instructional-strategy",
              "technique",
              "assessment-type",
              "activity-type",
              "interaction-pattern",
              "learner-strategy",
              "engagement-element",
              "material-type"
            ]
          },
          "term": {
            "type": "string",
            "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
            "maxLength": 80
          },
          "termName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "reason": {
            "enum": [
              "common_wrong_answer",
              "stuck",
              "teach_again",
              "needs_help",
              "knows_most"
            ]
          },
          "key": {
            "type": "string",
            "pattern": "^inst\\.plan\\.suggest\\.[a-z_]+$"
          },
          "params": {
            "type": "object",
            "description": "the counts of the picture that led to it"
          },
          "chosen": {
            "type": "boolean"
          }
        },
        "required": [
          "axis",
          "term",
          "termName",
          "reason",
          "key",
          "params",
          "chosen"
        ],
        "additionalProperties": false
      }
    },
    "applied": {
      "const": false
    },
    "basis": {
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
        "hidden": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "learners",
        "sharing",
        "hidden"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "release",
    "suggestions",
    "applied",
    "basis"
  ],
  "additionalProperties": false
}
```

Example (teacher): What the picture suggests

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","subject":"phys"}
```
