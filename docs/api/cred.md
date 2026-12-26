# cred

Generated from the operation registry. Do not edit.

## `cred.check_progress`

The degree audit: for each programme of the learner with a rule, the version of their intake year evaluated over their completed courses and gradebook grades — met or not, the progress, every requirement as an explanation tree (what it has, needs, the courses that count) and what is missing, the same answer the final check gives; and their courses with the requirements each counts in. For oneself; a guardian, the office and whoever may see the learner for them.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/check-progress` |
| MCP | `noema_cred_check_progress` |
| Scopes | `cred:read` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "audits": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "programmeId": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "ruleId": {
            "type": "string",
            "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "intakeYear": {
            "type": "integer",
            "minimum": 1950,
            "maximum": 2200
          },
          "evaluator": {
            "type": "integer",
            "minimum": 1
          },
          "met": {
            "type": "boolean"
          },
          "progress": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "tree": {
            "type": "object",
            "description": "the explanation tree: each node {id, kind, label?, met, measure, have, need, progress (basis points), shown?, counted (course ids), missing, children?}"
          },
          "missing": {
            "type": "array",
            "items": {
              "type": "object",
              "description": "what is missing: {kind: course|grade|ects|over|average|programme|choose, node, …}"
            }
          },
          "ectsLeft": {
            "type": "number"
          },
          "unavailable": {
            "enum": [
              "no_rule",
              "no_version"
            ]
          }
        },
        "required": [
          "programmeId",
          "met",
          "progress"
        ],
        "additionalProperties": false
      }
    },
    "courses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string"
          },
          "title": {
            "type": "string"
          },
          "ects": {
            "type": "number"
          },
          "termId": {
            "type": "string"
          },
          "state": {
            "type": "string"
          },
          "completed": {
            "type": "boolean"
          },
          "grade": {
            "type": "string"
          },
          "scale": {
            "type": "string"
          },
          "hypothetical": {
            "type": "boolean"
          },
          "countedIn": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "courseId",
          "code",
          "ects",
          "completed",
          "countedIn"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "personId",
    "audits",
    "courses"
  ],
  "additionalProperties": false
}
```

Example (learner): What am I missing?

```json
{"tenantId":"tn_abc123"}
```

## `cred.define_rule`

Define a programme's graduation rule as a tree, or change its draft from the revision read: all of, any of, at least n of; a course passed, a course with a minimum grade (in a scale), every course of a set passed, at least or at most so many ECTS from a set (overall, a group, a level by the code's first digit, a unit, a programme's compulsory or electives; with caps), a minimum average in a scale (ECTS-weighted or plain), admitted to a programme (a specialisation). Up to 300 nodes, 10 levels; a node without a key gets one. One rule per programme. Published versions never change: publish the draft as a new version. The office, or a role that manages enrolments in the programme's unit.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/define-rule` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `CredentialRuleDefined` |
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
    "ruleId": {
      "type": "string",
      "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "tree": {
      "type": "object",
      "description": "a rule tree: a node {kind, id?, label?, …} of all_of/any_of {children}, at_least {n, children}, course_passed {courseId}, course_grade {courseId, min, scale}, all_passed {from}, min_ects {min, from?, caps?: [{from, max}]}, max_ects {max, from}, min_average {min, scale, from?, weighting: ects|plain}, in_programme {programmeId}; a set of courses {courses?, programmeId?, kind?, unitId?, codePrefixes?, level?}"
    }
  },
  "required": [
    "tenantId",
    "programmeId",
    "name",
    "tree"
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
      "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string"
    },
    "draft": {
      "type": "object",
      "description": "a rule tree: a node {kind, id?, label?, …} of all_of/any_of {children}, at_least {n, children}, course_passed {courseId}, course_grade {courseId, min, scale}, all_passed {from}, min_ects {min, from?, caps?: [{from, max}]}, max_ects {max, from}, min_average {min, scale, from?, weighting: ects|plain}, in_programme {programmeId}; a set of courses {courses?, programmeId?, kind?, unitId?, codePrefixes?, level?}"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "draftChanged": {
      "type": "boolean"
    },
    "versions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "intakeYear": {
            "type": "integer",
            "minimum": 1950,
            "maximum": 2200
          },
          "evaluator": {
            "type": "integer",
            "minimum": 1
          },
          "digest": {
            "type": "string"
          },
          "note": {
            "type": "string"
          },
          "publishedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "publishedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "learners": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "version",
          "intakeYear",
          "evaluator",
          "digest",
          "publishedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "id",
    "tenantId",
    "programmeId",
    "name",
    "draft",
    "revision",
    "versions"
  ],
  "additionalProperties": false
}
```

Example (admin): BSc: every compulsory course, 240 ECTS, average 5 of 10

```json
{"tenantId":"tn_abc123","programmeId":"pg_bscmath","name":"BSc Mathematics","tree":{"kind":"all_of","children":[{"kind":"all_passed","id":"compulsory","from":{"programmeId":"pg_bscmath","kind":"compulsory"}},{"kind":"min_ects","id":"total","min":240},{"kind":"min_average","id":"average","min":"5","scale":"gr10","weighting":"ects"}]}}
```

## `cred.get_rule`

A graduation rule with its draft and every published version (its intake year, evaluator, digest and, for the office, how many learners are bound to it); a version’s tree; and the changes between two of them (the draft or version numbers: "compare with last year"). Without a rule or programme: the institution’s rules. Any member reads them.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/get-rule` |
| MCP | `noema_cred_get_rule` |
| Scopes | `cred:read` |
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
    "ruleId": {
      "type": "string",
      "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "compareFrom": {
      "type": "integer",
      "minimum": 0
    },
    "compareTo": {
      "type": "integer",
      "minimum": 0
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
    "rules": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
          },
          "programmeId": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "name": {
            "type": "string"
          },
          "versions": {
            "type": "integer",
            "minimum": 0
          },
          "revision": {
            "type": "integer"
          }
        },
        "required": [
          "id",
          "programmeId",
          "name"
        ],
        "additionalProperties": false
      }
    },
    "rule": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "programmeId": {
          "type": "string",
          "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string"
        },
        "draft": {
          "type": "object",
          "description": "a rule tree: a node {kind, id?, label?, …} of all_of/any_of {children}, at_least {n, children}, course_passed {courseId}, course_grade {courseId, min, scale}, all_passed {from}, min_ects {min, from?, caps?: [{from, max}]}, max_ects {max, from}, min_average {min, scale, from?, weighting: ects|plain}, in_programme {programmeId}; a set of courses {courses?, programmeId?, kind?, unitId?, codePrefixes?, level?}"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "draftChanged": {
          "type": "boolean"
        },
        "versions": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "version": {
                "type": "integer",
                "minimum": 1
              },
              "intakeYear": {
                "type": "integer",
                "minimum": 1950,
                "maximum": 2200
              },
              "evaluator": {
                "type": "integer",
                "minimum": 1
              },
              "digest": {
                "type": "string"
              },
              "note": {
                "type": "string"
              },
              "publishedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "publishedBy": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "learners": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "version",
              "intakeYear",
              "evaluator",
              "digest",
              "publishedAt"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "id",
        "tenantId",
        "programmeId",
        "name",
        "draft",
        "revision",
        "versions"
      ],
      "additionalProperties": false
    },
    "version": {
      "type": "object",
      "properties": {
        "version": {
          "type": "integer",
          "minimum": 1
        },
        "intakeYear": {
          "type": "integer",
          "minimum": 1950,
          "maximum": 2200
        },
        "evaluator": {
          "type": "integer"
        },
        "tree": {
          "type": "object",
          "description": "a rule tree: a node {kind, id?, label?, …} of all_of/any_of {children}, at_least {n, children}, course_passed {courseId}, course_grade {courseId, min, scale}, all_passed {from}, min_ects {min, from?, caps?: [{from, max}]}, max_ects {max, from}, min_average {min, scale, from?, weighting: ects|plain}, in_programme {programmeId}; a set of courses {courses?, programmeId?, kind?, unitId?, codePrefixes?, level?}"
        }
      },
      "required": [
        "version",
        "intakeYear",
        "evaluator",
        "tree"
      ],
      "additionalProperties": false
    },
    "compare": {
      "type": "object",
      "properties": {
        "from": {
          "type": "integer",
          "minimum": 0
        },
        "to": {
          "type": "integer",
          "minimum": 0
        },
        "changes": {
          "type": "array",
          "items": {
            "type": "object",
            "description": "a change between two trees: {change: added|removed|changed|moved, id, …}"
          }
        }
      },
      "required": [
        "from",
        "to",
        "changes"
      ],
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

Example (learner): The rules of my programme

```json
{"tenantId":"tn_abc123","programmeId":"pg_bscmath"}
```

Example (admin): Compare 2027’s draft with version 2

```json
{"tenantId":"tn_abc123","ruleId":"rl_bscmath","compareFrom":2,"compareTo":0}
```

## `cred.issue_transcript`

Issue signed transcripts of records for one learner or a batch (up to 100): each a snapshot of the record now in a language, signed with the institution's key (Ed25519) and printed as a PDF the same snapshot always gives byte for byte; with onlyMet, a learner whose audit is not met is skipped with the reason. The office, or a role that manages enrolments in the programme's unit.

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/issue-transcript` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `TranscriptIssued` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found`, `state.stale_revision` |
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
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "personIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 100
    },
    "language": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "scale": {
      "type": "string",
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    },
    "onlyMet": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "programmeId",
    "personIds",
    "language"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "transcripts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "programmeId": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "language": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "digest": {
            "type": "string"
          },
          "pdfDigest": {
            "type": "string"
          },
          "kid": {
            "type": "string"
          },
          "issuedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "issuedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "pdf": {
            "type": "string",
            "description": "the signed PDF, base64 (one learner only)"
          }
        },
        "required": [
          "id",
          "personId",
          "digest",
          "pdfDigest"
        ],
        "additionalProperties": false
      }
    },
    "skipped": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "rule": {
            "type": "string"
          }
        },
        "required": [
          "personId",
          "rule"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "transcripts",
    "skipped"
  ],
  "additionalProperties": false
}
```

Example (admin): Issue Anna’s transcript in English

```json
{"tenantId":"tn_abc123","programmeId":"pg_bscmath","personIds":["p_42"],"language":"en"}
```

## `cred.list_scenarios`

A learner’s saved what-if scenarios, newest first; with evaluate, each with its audit in short (met, progress, ECTS left) to compare them as cards. Who may read the audit.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/list-scenarios` |
| MCP | — |
| Scopes | `cred:read` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "evaluate": {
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "scenarios": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^ws_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "name": {
            "type": "string"
          },
          "changes": {
            "type": "object",
            "properties": {
              "programmeId": {
                "type": "string",
                "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
              },
              "addProgrammes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 10
              },
              "removeProgrammes": {
                "type": "array",
                "items": {
                  "type": "string",
                  "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
                },
                "maxItems": 10
              },
              "planned": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "grade": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 40,
                      "pattern": "\\S"
                    },
                    "scale": {
                      "type": "string",
                      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
                    }
                  },
                  "required": [
                    "courseId"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              },
              "grades": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "grade": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 40,
                      "pattern": "\\S"
                    },
                    "scale": {
                      "type": "string",
                      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
                    }
                  },
                  "required": [
                    "courseId",
                    "grade",
                    "scale"
                  ],
                  "additionalProperties": false
                },
                "maxItems": 60
              }
            },
            "additionalProperties": false
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "result": {
            "type": "object",
            "properties": {
              "met": {
                "type": "boolean"
              },
              "progress": {
                "type": "integer",
                "minimum": 0,
                "maximum": 10000
              },
              "ectsLeft": {
                "type": "number"
              }
            },
            "required": [
              "met",
              "progress",
              "ectsLeft"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "id",
          "personId",
          "name",
          "changes",
          "revision",
          "updatedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "personId",
    "scenarios"
  ],
  "additionalProperties": false
}
```

Example (learner): My scenarios

```json
{"tenantId":"tn_abc123","evaluate":true}
```

## `cred.preview_transcript`

A transcript of records: as it will print for a learner and programme now (the snapshot and, with pdf, the PDF marked as a preview), an issued one (its snapshot and signed PDF again, the same bytes as issued), the transcripts issued to a learner, or (batch, the office) the programme’s learners each ready or not by their audit. The learner, their guardian and the office.

| | |
|---|---|
| Kind | query |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/preview-transcript` |
| MCP | — |
| Scopes | `cred:read` |
| Emits | — |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "transcriptId": {
      "type": "string",
      "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
    },
    "language": {
      "enum": [
        "en",
        "el",
        "ru",
        "de",
        "fr"
      ]
    },
    "scale": {
      "type": "string",
      "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
    },
    "pdf": {
      "type": "boolean"
    },
    "batch": {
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
    "transcript": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
        },
        "snapshot": {
          "type": "object",
          "description": "what the transcript says: {format, institution, learnerName, programme, intakeYear, language, lines: [{courseId, code, title, ects, termId, grade, completedOn}], totals: {ects, average, scale}, audit, issuedOn, words}"
        },
        "digest": {
          "type": "string"
        },
        "pdf": {
          "type": "string",
          "description": "the PDF, base64"
        },
        "pdfDigest": {
          "type": "string"
        },
        "reproduced": {
          "type": "boolean"
        },
        "signatureValid": {
          "type": "boolean"
        },
        "preview": {
          "type": "boolean"
        }
      },
      "required": [
        "snapshot",
        "digest",
        "preview"
      ],
      "additionalProperties": false
    },
    "issued": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "programmeId": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "language": {
            "enum": [
              "en",
              "el",
              "ru",
              "de",
              "fr"
            ]
          },
          "digest": {
            "type": "string"
          },
          "pdfDigest": {
            "type": "string"
          },
          "kid": {
            "type": "string"
          },
          "issuedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "issuedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "id",
          "personId",
          "programmeId",
          "language",
          "digest",
          "pdfDigest",
          "kid",
          "issuedAt"
        ],
        "additionalProperties": false
      }
    },
    "batch": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "name": {
            "type": "string"
          },
          "met": {
            "type": "boolean"
          },
          "ectsEarned": {
            "type": "number"
          },
          "ectsLeft": {
            "type": "number"
          },
          "unavailable": {
            "enum": [
              "no_rule",
              "no_version"
            ]
          },
          "lastIssued": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "personId",
          "met",
          "ectsEarned"
        ],
        "additionalProperties": false
      }
    }
  },
  "additionalProperties": false
}
```

Example (learner): My transcript

```json
{"tenantId":"tn_abc123","pdf":true}
```

Example (admin): Graduates of the BSc, ready or not

```json
{"tenantId":"tn_abc123","programmeId":"pg_bscmath","batch":true}
```

## `cred.publish_rule_version`

Publish a rule’s draft (at the revision read) as a new version for the learners admitted from an intake year on, read by today’s evaluator for ever. A version never moves a learner already bound: its year comes after every published one (or before every one, for intakes that had none). The office, or a role that manages enrolments in the programme’s unit.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/publish-rule-version` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `RuleVersionPublished` |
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
    "ruleId": {
      "type": "string",
      "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "intakeYear": {
      "type": "integer",
      "minimum": 1950,
      "maximum": 2200
    },
    "note": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "ruleId",
    "revision",
    "intakeYear"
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
      "type": "integer",
      "minimum": 1
    },
    "intakeYear": {
      "type": "integer",
      "minimum": 1950,
      "maximum": 2200
    },
    "evaluator": {
      "type": "integer",
      "minimum": 1
    },
    "digest": {
      "type": "string"
    },
    "note": {
      "type": "string"
    },
    "publishedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "publishedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "learners": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "version",
    "intakeYear",
    "evaluator",
    "digest",
    "publishedAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Publish the rules for the 2027 intake

```json
{"tenantId":"tn_abc123","ruleId":"rl_bscmath","revision":3,"intakeYear":2027,"note":"Electives A from 24 to 30 ECTS"}
```

## `cred.save_scenario`

Keep a what-if scenario to compare later (up to 20 a learner), change one from the revision read, or delete it. For oneself; whoever may see the learner (an adviser) for them.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/save-scenario` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `WhatIfScenarioSaved` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "scenarioId": {
      "type": "string",
      "pattern": "^ws_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "changes": {
      "type": "object",
      "properties": {
        "programmeId": {
          "type": "string",
          "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
        },
        "addProgrammes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 10
        },
        "removeProgrammes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 10
        },
        "planned": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "grade": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40,
                "pattern": "\\S"
              },
              "scale": {
                "type": "string",
                "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
              }
            },
            "required": [
              "courseId"
            ],
            "additionalProperties": false
          },
          "maxItems": 60
        },
        "grades": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "grade": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40,
                "pattern": "\\S"
              },
              "scale": {
                "type": "string",
                "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
              }
            },
            "required": [
              "courseId",
              "grade",
              "scale"
            ],
            "additionalProperties": false
          },
          "maxItems": 60
        }
      },
      "additionalProperties": false
    },
    "delete": {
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
    "scenario": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ws_[A-Za-z0-9_-]{6,64}$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "name": {
          "type": "string"
        },
        "changes": {
          "type": "object",
          "properties": {
            "programmeId": {
              "type": "string",
              "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
            },
            "addProgrammes": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
              },
              "maxItems": 10
            },
            "removeProgrammes": {
              "type": "array",
              "items": {
                "type": "string",
                "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
              },
              "maxItems": 10
            },
            "planned": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "courseId": {
                    "type": "string",
                    "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                  },
                  "grade": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 40,
                    "pattern": "\\S"
                  },
                  "scale": {
                    "type": "string",
                    "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
                  }
                },
                "required": [
                  "courseId"
                ],
                "additionalProperties": false
              },
              "maxItems": 60
            },
            "grades": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "courseId": {
                    "type": "string",
                    "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                  },
                  "grade": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 40,
                    "pattern": "\\S"
                  },
                  "scale": {
                    "type": "string",
                    "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
                  }
                },
                "required": [
                  "courseId",
                  "grade",
                  "scale"
                ],
                "additionalProperties": false
              },
              "maxItems": 60
            }
          },
          "additionalProperties": false
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "result": {
          "type": "object",
          "properties": {
            "met": {
              "type": "boolean"
            },
            "progress": {
              "type": "integer",
              "minimum": 0,
              "maximum": 10000
            },
            "ectsLeft": {
              "type": "number"
            }
          },
          "required": [
            "met",
            "progress",
            "ectsLeft"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "id",
        "personId",
        "name",
        "changes",
        "revision",
        "updatedAt"
      ],
      "additionalProperties": false
    },
    "deleted": {
      "type": "boolean"
    }
  },
  "required": [
    "deleted"
  ],
  "additionalProperties": false
}
```

Example (learner): Keep "Security"

```json
{"tenantId":"tn_abc123","name":"Security","changes":{"addProgrammes":["pg_bscsec"]}}
```

## `cred.what_if`

What if: the audit now and after a change tried — another programme or specialisation, courses planned (with a grade assumed or none), grades assumed — side by side, requirement by requirement. Writes nothing. A saved scenario is named by its id. Who may read the audit.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/what-if` |
| MCP | `noema_cred_what_if` |
| Scopes | `cred:read` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "scenarioId": {
      "type": "string",
      "pattern": "^ws_[A-Za-z0-9_-]{6,64}$"
    },
    "changes": {
      "type": "object",
      "properties": {
        "programmeId": {
          "type": "string",
          "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
        },
        "addProgrammes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 10
        },
        "removeProgrammes": {
          "type": "array",
          "items": {
            "type": "string",
            "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
          },
          "maxItems": 10
        },
        "planned": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "grade": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40,
                "pattern": "\\S"
              },
              "scale": {
                "type": "string",
                "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
              }
            },
            "required": [
              "courseId"
            ],
            "additionalProperties": false
          },
          "maxItems": 60
        },
        "grades": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "grade": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40,
                "pattern": "\\S"
              },
              "scale": {
                "type": "string",
                "pattern": "^(gs_[A-Za-z0-9_-]{6,64}|gr20|gr10|percent|letter_af|ects)$"
              }
            },
            "required": [
              "courseId",
              "grade",
              "scale"
            ],
            "additionalProperties": false
          },
          "maxItems": 60
        }
      },
      "additionalProperties": false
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "now": {
      "type": "object",
      "properties": {
        "programmeId": {
          "type": "string",
          "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
        },
        "ruleId": {
          "type": "string",
          "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1
        },
        "intakeYear": {
          "type": "integer",
          "minimum": 1950,
          "maximum": 2200
        },
        "evaluator": {
          "type": "integer",
          "minimum": 1
        },
        "met": {
          "type": "boolean"
        },
        "progress": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "tree": {
          "type": "object",
          "description": "the explanation tree: each node {id, kind, label?, met, measure, have, need, progress (basis points), shown?, counted (course ids), missing, children?}"
        },
        "missing": {
          "type": "array",
          "items": {
            "type": "object",
            "description": "what is missing: {kind: course|grade|ects|over|average|programme|choose, node, …}"
          }
        },
        "ectsLeft": {
          "type": "number"
        },
        "unavailable": {
          "enum": [
            "no_rule",
            "no_version"
          ]
        }
      },
      "required": [
        "programmeId",
        "met",
        "progress"
      ],
      "additionalProperties": false
    },
    "after": {
      "type": "object",
      "properties": {
        "programmeId": {
          "type": "string",
          "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
        },
        "ruleId": {
          "type": "string",
          "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
        },
        "version": {
          "type": "integer",
          "minimum": 1
        },
        "intakeYear": {
          "type": "integer",
          "minimum": 1950,
          "maximum": 2200
        },
        "evaluator": {
          "type": "integer",
          "minimum": 1
        },
        "met": {
          "type": "boolean"
        },
        "progress": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "tree": {
          "type": "object",
          "description": "the explanation tree: each node {id, kind, label?, met, measure, have, need, progress (basis points), shown?, counted (course ids), missing, children?}"
        },
        "missing": {
          "type": "array",
          "items": {
            "type": "object",
            "description": "what is missing: {kind: course|grade|ects|over|average|programme|choose, node, …}"
          }
        },
        "ectsLeft": {
          "type": "number"
        },
        "unavailable": {
          "enum": [
            "no_rule",
            "no_version"
          ]
        }
      },
      "required": [
        "programmeId",
        "met",
        "progress"
      ],
      "additionalProperties": false
    },
    "compare": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "now": {
            "type": "object",
            "description": "met, have, need, progress"
          },
          "after": {
            "type": "object",
            "description": "met, have, need, progress"
          },
          "changed": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "changed"
        ],
        "additionalProperties": false
      }
    },
    "courses": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "code": {
            "type": "string"
          },
          "title": {
            "type": "string"
          },
          "ects": {
            "type": "number"
          },
          "termId": {
            "type": "string"
          },
          "state": {
            "type": "string"
          },
          "completed": {
            "type": "boolean"
          },
          "grade": {
            "type": "string"
          },
          "scale": {
            "type": "string"
          },
          "hypothetical": {
            "type": "boolean"
          },
          "countedIn": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "courseId",
          "code",
          "ects",
          "completed",
          "countedIn"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "personId",
    "now",
    "after",
    "compare",
    "courses"
  ],
  "additionalProperties": false
}
```

Example (learner): With the Security specialisation and CS330

```json
{"tenantId":"tn_abc123","changes":{"addProgrammes":["pg_bscsec"],"planned":[{"courseId":"co_cs330a"}]}}
```
