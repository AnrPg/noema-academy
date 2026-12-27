# cred

Generated from the operation registry. Do not edit.

## `cred.award_micro`

Award a micro-credential: to learners named (who meet every criterion, weighed now; up to 100), or by a sweep over its candidates (100 learners a call, then `next`; the worker also sweeps every automatic one daily and for a learner whose grades change) — in review mode each who meets them waits for a person, in auto mode each is issued — or confirm or decline awards waiting for review (with a note). An award issues the credential in the micro-credential's formats, signed with the institution's key, and tells the learner. The office, or a role that manages enrolments in its unit.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/award-micro` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `CredentialIssued`, `MicroCredentialAwarded` |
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
    "microId": {
      "type": "string",
      "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
    },
    "action": {
      "enum": [
        "award",
        "sweep",
        "confirm",
        "decline"
      ]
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
    "awardIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^aw_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 100
    },
    "note": {
      "type": "string",
      "maxLength": 500
    },
    "after": {
      "type": "string",
      "pattern": "^\\d{1,16}~.{1,200}$"
    }
  },
  "required": [
    "tenantId",
    "microId",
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
    "awards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^aw_[A-Za-z0-9_-]{6,64}$"
          },
          "microId": {
            "type": "string",
            "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "name": {
            "type": "string"
          },
          "state": {
            "enum": [
              "held",
              "issued",
              "declined"
            ]
          },
          "by": {
            "enum": [
              "person",
              "auto"
            ]
          },
          "results": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "index": {
                  "type": "integer",
                  "minimum": 0
                },
                "criterion": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "outcome",
                        "course"
                      ]
                    },
                    "outcomeId": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "min": {
                      "enum": [
                        "mastered",
                        "developing"
                      ]
                    },
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "minGrade": {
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
                    "kind"
                  ],
                  "additionalProperties": false
                },
                "met": {
                  "type": "boolean"
                },
                "state": {
                  "enum": [
                    "mastered",
                    "developing",
                    "not_yet",
                    "no_evidence"
                  ]
                },
                "evidence": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                  }
                }
              },
              "required": [
                "index",
                "criterion",
                "met",
                "state",
                "evidence"
              ],
              "additionalProperties": false
            }
          },
          "credentialId": {
            "type": "string",
            "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
          },
          "note": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "decidedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "decidedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "microId",
          "personId",
          "state",
          "by",
          "results",
          "createdAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "credentials": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "institution": {
            "type": "string"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "holderName": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "certificate",
              "micro"
            ]
          },
          "achievement": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string"
              },
              "description": {
                "type": "string"
              },
              "criteria": {
                "type": "string"
              },
              "type": {
                "enum": [
                  "Certificate",
                  "MicroCredential",
                  "Course",
                  "Degree",
                  "Achievement"
                ]
              },
              "ects": {
                "type": "number"
              },
              "eqfLevel": {
                "type": "integer"
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "code": {
                      "type": "string"
                    },
                    "text": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "id",
                    "text"
                  ],
                  "additionalProperties": false
                }
              },
              "microId": {
                "type": "string",
                "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
              },
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "programmeId": {
                "type": "string",
                "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
              }
            },
            "required": [
              "name",
              "type"
            ],
            "additionalProperties": false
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
          "formats": {
            "type": "array",
            "items": {
              "enum": [
                "pdf",
                "ob3",
                "edc"
              ]
            },
            "minItems": 1,
            "maxItems": 3
          },
          "validFrom": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "validUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
          "status": {
            "enum": [
              "valid",
              "revoked",
              "expired"
            ]
          },
          "revoked": {
            "type": "object",
            "properties": {
              "at": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "reason": {
                "enum": [
                  "issued_in_error",
                  "misconduct",
                  "replaced",
                  "withdrawn",
                  "other"
                ]
              },
              "note": {
                "type": "string"
              }
            },
            "required": [
              "at",
              "reason"
            ],
            "additionalProperties": false
          },
          "checkUrl": {
            "type": "string"
          },
          "kid": {
            "type": "string"
          },
          "vc": {
            "type": "object",
            "description": "the OpenBadgeCredential (W3C VC 2.0) with its DataIntegrityProof"
          },
          "jwt": {
            "type": "string"
          },
          "edc": {
            "type": "object",
            "description": "the ELM 3 EuropeanDigitalCredential mapping"
          },
          "pdf": {
            "type": "string",
            "description": "the PDF, base64"
          },
          "pdfDigest": {
            "type": "string"
          },
          "signatureValid": {
            "type": "boolean"
          },
          "reproduced": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "tenantId",
          "personId",
          "kind",
          "achievement",
          "language",
          "formats",
          "validFrom",
          "issuedAt",
          "status",
          "checkUrl"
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
          "awardId": {
            "type": "string",
            "pattern": "^aw_[A-Za-z0-9_-]{6,64}$"
          },
          "rule": {
            "type": "string"
          },
          "results": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "index": {
                  "type": "integer",
                  "minimum": 0
                },
                "criterion": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "outcome",
                        "course"
                      ]
                    },
                    "outcomeId": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "min": {
                      "enum": [
                        "mastered",
                        "developing"
                      ]
                    },
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "minGrade": {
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
                    "kind"
                  ],
                  "additionalProperties": false
                },
                "met": {
                  "type": "boolean"
                },
                "state": {
                  "enum": [
                    "mastered",
                    "developing",
                    "not_yet",
                    "no_evidence"
                  ]
                },
                "evidence": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                  }
                }
              },
              "required": [
                "index",
                "criterion",
                "met",
                "state",
                "evidence"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "rule"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "pattern": "^\\d{1,16}~.{1,200}$"
    }
  },
  "required": [
    "awards",
    "credentials",
    "skipped"
  ],
  "additionalProperties": false
}
```

Example (admin): Hold everyone who meets it for review

```json
{"tenantId":"tn_abc123","microId":"mc_data01","action":"sweep"}
```

Example (admin): Confirm two awards

```json
{"tenantId":"tn_abc123","microId":"mc_data01","action":"confirm","awardIds":["aw_000001","aw_000002"]}
```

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

## `cred.define_micro`

Define a micro-credential, or change one from the revision read: its criteria from learning outcomes (mastered, or at least developing), from a module (a course completed, with a minimum grade, and its outcomes) or from a Roadmap's subjects; up to 40 criteria; how it is awarded (manual; review: who meets them waits for a person; auto: issued once met); ECTS, EQF level, language and formats (the digital credential always; the PDF and the EDC mapping when named). Retire one to stop awarding it. The office, or a role that manages enrolments in its unit.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/define-micro` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `MicroCredentialDefined` |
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
    "microId": {
      "type": "string",
      "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "unitId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "description": {
      "type": "string",
      "maxLength": 2000
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "outcomes",
            "course",
            "roadmap"
          ]
        },
        "courseId": {
          "type": "string",
          "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
        },
        "roadmapId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "subjects": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "maxItems": 20
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "outcome",
              "course"
            ]
          },
          "outcomeId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "min": {
            "enum": [
              "mastered",
              "developing"
            ]
          },
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "minGrade": {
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
          "kind"
        ],
        "additionalProperties": false
      },
      "maxItems": 40
    },
    "awardMode": {
      "enum": [
        "manual",
        "review",
        "auto"
      ]
    },
    "ects": {
      "type": "number",
      "minimum": 0.1,
      "maximum": 720
    },
    "eqfLevel": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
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
    "formats": {
      "type": "array",
      "items": {
        "enum": [
          "pdf",
          "ob3",
          "edc"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    }
  },
  "required": [
    "tenantId",
    "name",
    "source",
    "criteria",
    "awardMode",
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
    "id": {
      "type": "string",
      "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    },
    "description": {
      "type": "string"
    },
    "source": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "outcomes",
            "course",
            "roadmap"
          ]
        },
        "courseId": {
          "type": "string",
          "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
        },
        "roadmapId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "subjects": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "maxItems": 20
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "outcome",
              "course"
            ]
          },
          "outcomeId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "min": {
            "enum": [
              "mastered",
              "developing"
            ]
          },
          "courseId": {
            "type": "string",
            "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
          },
          "minGrade": {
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
          "kind"
        ],
        "additionalProperties": false
      }
    },
    "awardMode": {
      "enum": [
        "manual",
        "review",
        "auto"
      ]
    },
    "ects": {
      "type": "number"
    },
    "eqfLevel": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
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
    "formats": {
      "type": "array",
      "items": {
        "enum": [
          "pdf",
          "ob3",
          "edc"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "outcomes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "code": {
            "type": "string"
          },
          "text": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "text"
        ],
        "additionalProperties": false
      }
    },
    "issued": {
      "type": "integer",
      "minimum": 0
    },
    "held": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "id",
    "tenantId",
    "name",
    "source",
    "criteria",
    "awardMode",
    "language",
    "formats",
    "status",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Data analysis, from two outcomes, held for review

```json
{"tenantId":"tn_abc123","name":"Data analysis with Python","source":{"kind":"outcomes"},"criteria":[{"kind":"outcome","outcomeId":"lo_stats1","min":"mastered"},{"kind":"outcome","outcomeId":"lo_py2","min":"developing"}],"awardMode":"review","ects":2,"eqfLevel":6,"language":"en","formats":["ob3","pdf"]}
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

## `cred.get_credential_offer`

Where a wallet offer stands — offered, taken by a wallet (token), or issued to it (and to which key) — or a credential’s offers, newest first. The holder and the office.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/get-credential-offer` |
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
    "offerId": {
      "type": "string",
      "pattern": "^of_[A-Za-z0-9_-]{16,64}$"
    },
    "credentialId": {
      "type": "string",
      "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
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
    "offers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "offerId": {
            "type": "string",
            "pattern": "^of_[A-Za-z0-9_-]{16,64}$"
          },
          "credentialId": {
            "type": "string",
            "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
          },
          "state": {
            "enum": [
              "offered",
              "token",
              "issued"
            ]
          },
          "configurations": {
            "type": "array",
            "items": {
              "enum": [
                "OpenBadgeCredential_ldp_vc",
                "OpenBadgeCredential_jwt_vc_json"
              ]
            }
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "expiresAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "expired": {
            "type": "boolean"
          },
          "issuedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "holder": {
            "type": "string"
          }
        },
        "required": [
          "offerId",
          "credentialId",
          "state",
          "createdAt",
          "expiresAt",
          "expired"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "offers"
  ],
  "additionalProperties": false
}
```

Example (learner): Did my wallet take it?

```json
{"tenantId":"tn_abc123","offerId":"of_abcdefghijklmnop"}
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

## `cred.issue_certificate`

Issue certificates — the PDF with its QR code and the digital credential (Open Badges 3.0, signed; the EDC mapping when asked) together — to one learner or a batch (up to 100): for a course completed, a programme whose degree audit is met, a micro-credential met, or an achievement named with its criteria. Each gets its own code, its place in the institution's status list and a check address; a learner who does not qualify is skipped with the reason. Preview first with cred.verify_certificate (draft). The office, or a role that manages enrolments in the unit.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/issue-certificate` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `CredentialIssued` |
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
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "microId": {
      "type": "string",
      "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "description": {
      "type": "string",
      "maxLength": 2000
    },
    "criteria": {
      "type": "string",
      "maxLength": 2000
    },
    "ects": {
      "type": "number",
      "minimum": 0.1,
      "maximum": 720
    },
    "eqfLevel": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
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
    "validUntil": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "formats": {
      "type": "array",
      "items": {
        "enum": [
          "pdf",
          "ob3",
          "edc"
        ]
      },
      "minItems": 1,
      "maxItems": 3
    }
  },
  "required": [
    "tenantId",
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
    "credentials": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "institution": {
            "type": "string"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "holderName": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "certificate",
              "micro"
            ]
          },
          "achievement": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string"
              },
              "description": {
                "type": "string"
              },
              "criteria": {
                "type": "string"
              },
              "type": {
                "enum": [
                  "Certificate",
                  "MicroCredential",
                  "Course",
                  "Degree",
                  "Achievement"
                ]
              },
              "ects": {
                "type": "number"
              },
              "eqfLevel": {
                "type": "integer"
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "code": {
                      "type": "string"
                    },
                    "text": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "id",
                    "text"
                  ],
                  "additionalProperties": false
                }
              },
              "microId": {
                "type": "string",
                "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
              },
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "programmeId": {
                "type": "string",
                "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
              }
            },
            "required": [
              "name",
              "type"
            ],
            "additionalProperties": false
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
          "formats": {
            "type": "array",
            "items": {
              "enum": [
                "pdf",
                "ob3",
                "edc"
              ]
            },
            "minItems": 1,
            "maxItems": 3
          },
          "validFrom": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "validUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
          "status": {
            "enum": [
              "valid",
              "revoked",
              "expired"
            ]
          },
          "revoked": {
            "type": "object",
            "properties": {
              "at": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "reason": {
                "enum": [
                  "issued_in_error",
                  "misconduct",
                  "replaced",
                  "withdrawn",
                  "other"
                ]
              },
              "note": {
                "type": "string"
              }
            },
            "required": [
              "at",
              "reason"
            ],
            "additionalProperties": false
          },
          "checkUrl": {
            "type": "string"
          },
          "kid": {
            "type": "string"
          },
          "vc": {
            "type": "object",
            "description": "the OpenBadgeCredential (W3C VC 2.0) with its DataIntegrityProof"
          },
          "jwt": {
            "type": "string"
          },
          "edc": {
            "type": "object",
            "description": "the ELM 3 EuropeanDigitalCredential mapping"
          },
          "pdf": {
            "type": "string",
            "description": "the PDF, base64"
          },
          "pdfDigest": {
            "type": "string"
          },
          "signatureValid": {
            "type": "boolean"
          },
          "reproduced": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "tenantId",
          "personId",
          "kind",
          "achievement",
          "language",
          "formats",
          "validFrom",
          "issuedAt",
          "status",
          "checkUrl"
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
          },
          "results": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "index": {
                  "type": "integer",
                  "minimum": 0
                },
                "criterion": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "outcome",
                        "course"
                      ]
                    },
                    "outcomeId": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "min": {
                      "enum": [
                        "mastered",
                        "developing"
                      ]
                    },
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "minGrade": {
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
                    "kind"
                  ],
                  "additionalProperties": false
                },
                "met": {
                  "type": "boolean"
                },
                "state": {
                  "enum": [
                    "mastered",
                    "developing",
                    "not_yet",
                    "no_evidence"
                  ]
                },
                "evidence": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                  }
                }
              },
              "required": [
                "index",
                "criterion",
                "met",
                "state",
                "evidence"
              ],
              "additionalProperties": false
            }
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
    "credentials",
    "skipped"
  ],
  "additionalProperties": false
}
```

Example (admin): Certificates for CS101, in Greek

```json
{"tenantId":"tn_abc123","personIds":["p_42","p_43"],"courseId":"co_cs101a","language":"el"}
```

## `cred.issue_transcript`

Issue signed transcripts of records for one learner or a batch (up to 100): each a snapshot of the record now in a language, signed with the institution's key (Ed25519) and printed as a PDF the same snapshot always gives byte for byte; with onlyMet, a learner whose audit is not met is skipped with the reason. The office, its staff included (owner, admin, staff).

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
          "revokedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "revokeReason": {
            "enum": [
              "issued_in_error",
              "misconduct",
              "replaced",
              "withdrawn",
              "other"
            ]
          },
          "supersededBy": {
            "type": "string",
            "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "institution": {
            "type": "string"
          },
          "programmeName": {
            "type": "string"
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

## `cred.issue_vc`

Issue the digital credential only — Open Badges 3.0 as a W3C Verifiable Credential 2.0, with a Data Integrity proof (eddsa-jcs-2022) and as a VC-JWT, and the EDC mapping when asked — to one learner or a batch (up to 100), for what cred.issue_certificate issues for (no PDF). The office, or a role that manages enrolments in the unit.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/issue-vc` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `CredentialIssued` |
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
    "courseId": {
      "type": "string",
      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
    },
    "programmeId": {
      "type": "string",
      "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
    },
    "microId": {
      "type": "string",
      "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "description": {
      "type": "string",
      "maxLength": 2000
    },
    "criteria": {
      "type": "string",
      "maxLength": 2000
    },
    "ects": {
      "type": "number",
      "minimum": 0.1,
      "maximum": 720
    },
    "eqfLevel": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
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
    "validUntil": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "edc": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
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
    "credentials": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "institution": {
            "type": "string"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "holderName": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "certificate",
              "micro"
            ]
          },
          "achievement": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string"
              },
              "description": {
                "type": "string"
              },
              "criteria": {
                "type": "string"
              },
              "type": {
                "enum": [
                  "Certificate",
                  "MicroCredential",
                  "Course",
                  "Degree",
                  "Achievement"
                ]
              },
              "ects": {
                "type": "number"
              },
              "eqfLevel": {
                "type": "integer"
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "code": {
                      "type": "string"
                    },
                    "text": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "id",
                    "text"
                  ],
                  "additionalProperties": false
                }
              },
              "microId": {
                "type": "string",
                "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
              },
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "programmeId": {
                "type": "string",
                "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
              }
            },
            "required": [
              "name",
              "type"
            ],
            "additionalProperties": false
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
          "formats": {
            "type": "array",
            "items": {
              "enum": [
                "pdf",
                "ob3",
                "edc"
              ]
            },
            "minItems": 1,
            "maxItems": 3
          },
          "validFrom": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "validUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
          "status": {
            "enum": [
              "valid",
              "revoked",
              "expired"
            ]
          },
          "revoked": {
            "type": "object",
            "properties": {
              "at": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "reason": {
                "enum": [
                  "issued_in_error",
                  "misconduct",
                  "replaced",
                  "withdrawn",
                  "other"
                ]
              },
              "note": {
                "type": "string"
              }
            },
            "required": [
              "at",
              "reason"
            ],
            "additionalProperties": false
          },
          "checkUrl": {
            "type": "string"
          },
          "kid": {
            "type": "string"
          },
          "vc": {
            "type": "object",
            "description": "the OpenBadgeCredential (W3C VC 2.0) with its DataIntegrityProof"
          },
          "jwt": {
            "type": "string"
          },
          "edc": {
            "type": "object",
            "description": "the ELM 3 EuropeanDigitalCredential mapping"
          },
          "pdf": {
            "type": "string",
            "description": "the PDF, base64"
          },
          "pdfDigest": {
            "type": "string"
          },
          "signatureValid": {
            "type": "boolean"
          },
          "reproduced": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "tenantId",
          "personId",
          "kind",
          "achievement",
          "language",
          "formats",
          "validFrom",
          "issuedAt",
          "status",
          "checkUrl"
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
          },
          "results": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "index": {
                  "type": "integer",
                  "minimum": 0
                },
                "criterion": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "outcome",
                        "course"
                      ]
                    },
                    "outcomeId": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "min": {
                      "enum": [
                        "mastered",
                        "developing"
                      ]
                    },
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "minGrade": {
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
                    "kind"
                  ],
                  "additionalProperties": false
                },
                "met": {
                  "type": "boolean"
                },
                "state": {
                  "enum": [
                    "mastered",
                    "developing",
                    "not_yet",
                    "no_evidence"
                  ]
                },
                "evidence": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                  }
                }
              },
              "required": [
                "index",
                "criterion",
                "met",
                "state",
                "evidence"
              ],
              "additionalProperties": false
            }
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
    "credentials",
    "skipped"
  ],
  "additionalProperties": false
}
```

Example (admin): A digital badge for a workshop

```json
{"tenantId":"tn_abc123","personIds":["p_42"],"name":"Lab safety workshop","criteria":"Attended the four-hour workshop and passed its check.","language":"en"}
```

## `cred.list_micro`

The micro-credentials (with how many were issued and wait for review); one of them with, for the office, its candidates — who meets the criteria, who nearly does, each with the evidence per criterion — and its awards waiting for review; one learner’s evidence against it; or (suggest) the criteria a module or a Roadmap’s subjects would give, with their outcomes, to start a definition from. Every member reads the definitions; candidates and evidence: the office, a learner their own.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/list-micro` |
| MCP | `noema_cred_list_micro` |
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
    "microId": {
      "type": "string",
      "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "active",
        "retired"
      ]
    },
    "candidates": {
      "type": "boolean"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "suggest": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "outcomes",
            "course",
            "roadmap"
          ]
        },
        "courseId": {
          "type": "string",
          "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
        },
        "roadmapId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "subjects": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "maxItems": 20
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "after": {
      "type": "string",
      "pattern": "^\\d{1,16}~.{1,200}$"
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
    "micros": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "unitId": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "description": {
            "type": "string"
          },
          "source": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "outcomes",
                  "course",
                  "roadmap"
                ]
              },
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "roadmapId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              },
              "subjects": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80
                },
                "maxItems": 20
              }
            },
            "required": [
              "kind"
            ],
            "additionalProperties": false
          },
          "criteria": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "outcome",
                    "course"
                  ]
                },
                "outcomeId": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80
                },
                "min": {
                  "enum": [
                    "mastered",
                    "developing"
                  ]
                },
                "courseId": {
                  "type": "string",
                  "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                },
                "minGrade": {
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
                "kind"
              ],
              "additionalProperties": false
            }
          },
          "awardMode": {
            "enum": [
              "manual",
              "review",
              "auto"
            ]
          },
          "ects": {
            "type": "number"
          },
          "eqfLevel": {
            "type": "integer",
            "minimum": 1,
            "maximum": 8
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
          "formats": {
            "type": "array",
            "items": {
              "enum": [
                "pdf",
                "ob3",
                "edc"
              ]
            },
            "minItems": 1,
            "maxItems": 3
          },
          "status": {
            "enum": [
              "active",
              "retired"
            ]
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80
                },
                "code": {
                  "type": "string"
                },
                "text": {
                  "type": "string"
                },
                "subject": {
                  "type": "string"
                }
              },
              "required": [
                "id",
                "text"
              ],
              "additionalProperties": false
            }
          },
          "issued": {
            "type": "integer",
            "minimum": 0
          },
          "held": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "id",
          "tenantId",
          "name",
          "source",
          "criteria",
          "awardMode",
          "language",
          "formats",
          "status",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "candidates": {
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
          "nearly": {
            "type": "boolean"
          },
          "metCount": {
            "type": "integer",
            "minimum": 0
          },
          "results": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "index": {
                  "type": "integer",
                  "minimum": 0
                },
                "criterion": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "outcome",
                        "course"
                      ]
                    },
                    "outcomeId": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "min": {
                      "enum": [
                        "mastered",
                        "developing"
                      ]
                    },
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "minGrade": {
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
                    "kind"
                  ],
                  "additionalProperties": false
                },
                "met": {
                  "type": "boolean"
                },
                "state": {
                  "enum": [
                    "mastered",
                    "developing",
                    "not_yet",
                    "no_evidence"
                  ]
                },
                "evidence": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                  }
                }
              },
              "required": [
                "index",
                "criterion",
                "met",
                "state",
                "evidence"
              ],
              "additionalProperties": false
            }
          },
          "award": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^aw_[A-Za-z0-9_-]{6,64}$"
              },
              "microId": {
                "type": "string",
                "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
              },
              "personId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "name": {
                "type": "string"
              },
              "state": {
                "enum": [
                  "held",
                  "issued",
                  "declined"
                ]
              },
              "by": {
                "enum": [
                  "person",
                  "auto"
                ]
              },
              "results": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "index": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "criterion": {
                      "type": "object",
                      "properties": {
                        "kind": {
                          "enum": [
                            "outcome",
                            "course"
                          ]
                        },
                        "outcomeId": {
                          "type": "string",
                          "minLength": 1,
                          "maxLength": 80
                        },
                        "min": {
                          "enum": [
                            "mastered",
                            "developing"
                          ]
                        },
                        "courseId": {
                          "type": "string",
                          "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                        },
                        "minGrade": {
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
                        "kind"
                      ],
                      "additionalProperties": false
                    },
                    "met": {
                      "type": "boolean"
                    },
                    "state": {
                      "enum": [
                        "mastered",
                        "developing",
                        "not_yet",
                        "no_evidence"
                      ]
                    },
                    "evidence": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                      }
                    }
                  },
                  "required": [
                    "index",
                    "criterion",
                    "met",
                    "state",
                    "evidence"
                  ],
                  "additionalProperties": false
                }
              },
              "credentialId": {
                "type": "string",
                "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
              },
              "note": {
                "type": "string"
              },
              "createdAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "decidedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "decidedBy": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "revision": {
                "type": "integer",
                "minimum": 1
              }
            },
            "required": [
              "id",
              "microId",
              "personId",
              "state",
              "by",
              "results",
              "createdAt",
              "revision"
            ],
            "additionalProperties": false
          },
          "rule": {
            "enum": [
              "grades_unreadable"
            ]
          }
        },
        "required": [
          "personId",
          "met",
          "nearly",
          "metCount",
          "results"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string",
      "pattern": "^\\d{1,16}~.{1,200}$"
    },
    "awards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^aw_[A-Za-z0-9_-]{6,64}$"
          },
          "microId": {
            "type": "string",
            "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "name": {
            "type": "string"
          },
          "state": {
            "enum": [
              "held",
              "issued",
              "declined"
            ]
          },
          "by": {
            "enum": [
              "person",
              "auto"
            ]
          },
          "results": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "index": {
                  "type": "integer",
                  "minimum": 0
                },
                "criterion": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "outcome",
                        "course"
                      ]
                    },
                    "outcomeId": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "min": {
                      "enum": [
                        "mastered",
                        "developing"
                      ]
                    },
                    "courseId": {
                      "type": "string",
                      "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                    },
                    "minGrade": {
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
                    "kind"
                  ],
                  "additionalProperties": false
                },
                "met": {
                  "type": "boolean"
                },
                "state": {
                  "enum": [
                    "mastered",
                    "developing",
                    "not_yet",
                    "no_evidence"
                  ]
                },
                "evidence": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                  }
                }
              },
              "required": [
                "index",
                "criterion",
                "met",
                "state",
                "evidence"
              ],
              "additionalProperties": false
            }
          },
          "credentialId": {
            "type": "string",
            "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
          },
          "note": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "decidedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "decidedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "microId",
          "personId",
          "state",
          "by",
          "results",
          "createdAt",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "evidence": {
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
        "nearly": {
          "type": "boolean"
        },
        "metCount": {
          "type": "integer",
          "minimum": 0
        },
        "results": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "index": {
                "type": "integer",
                "minimum": 0
              },
              "criterion": {
                "type": "object",
                "properties": {
                  "kind": {
                    "enum": [
                      "outcome",
                      "course"
                    ]
                  },
                  "outcomeId": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 80
                  },
                  "min": {
                    "enum": [
                      "mastered",
                      "developing"
                    ]
                  },
                  "courseId": {
                    "type": "string",
                    "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                  },
                  "minGrade": {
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
                  "kind"
                ],
                "additionalProperties": false
              },
              "met": {
                "type": "boolean"
              },
              "state": {
                "enum": [
                  "mastered",
                  "developing",
                  "not_yet",
                  "no_evidence"
                ]
              },
              "evidence": {
                "type": "array",
                "items": {
                  "type": "object",
                  "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                }
              }
            },
            "required": [
              "index",
              "criterion",
              "met",
              "state",
              "evidence"
            ],
            "additionalProperties": false
          }
        },
        "award": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string",
              "pattern": "^aw_[A-Za-z0-9_-]{6,64}$"
            },
            "microId": {
              "type": "string",
              "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
            },
            "personId": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "name": {
              "type": "string"
            },
            "state": {
              "enum": [
                "held",
                "issued",
                "declined"
              ]
            },
            "by": {
              "enum": [
                "person",
                "auto"
              ]
            },
            "results": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "index": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "criterion": {
                    "type": "object",
                    "properties": {
                      "kind": {
                        "enum": [
                          "outcome",
                          "course"
                        ]
                      },
                      "outcomeId": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 80
                      },
                      "min": {
                        "enum": [
                          "mastered",
                          "developing"
                        ]
                      },
                      "courseId": {
                        "type": "string",
                        "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
                      },
                      "minGrade": {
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
                      "kind"
                    ],
                    "additionalProperties": false
                  },
                  "met": {
                    "type": "boolean"
                  },
                  "state": {
                    "enum": [
                      "mastered",
                      "developing",
                      "not_yet",
                      "no_evidence"
                    ]
                  },
                  "evidence": {
                    "type": "array",
                    "items": {
                      "type": "object",
                      "description": "what a criterion found: {source: gradebook, classId, entries, mean, mastery} | {source: exam, examId, state} | {source: course, completed, grade, scale}"
                    }
                  }
                },
                "required": [
                  "index",
                  "criterion",
                  "met",
                  "state",
                  "evidence"
                ],
                "additionalProperties": false
              }
            },
            "credentialId": {
              "type": "string",
              "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
            },
            "note": {
              "type": "string"
            },
            "createdAt": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            },
            "decidedAt": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            },
            "decidedBy": {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            "revision": {
              "type": "integer",
              "minimum": 1
            }
          },
          "required": [
            "id",
            "microId",
            "personId",
            "state",
            "by",
            "results",
            "createdAt",
            "revision"
          ],
          "additionalProperties": false
        },
        "rule": {
          "enum": [
            "grades_unreadable"
          ]
        }
      },
      "required": [
        "personId",
        "met",
        "nearly",
        "metCount",
        "results"
      ],
      "additionalProperties": false
    },
    "suggestion": {
      "type": "object",
      "properties": {
        "criteria": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "outcome",
                  "course"
                ]
              },
              "outcomeId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              },
              "min": {
                "enum": [
                  "mastered",
                  "developing"
                ]
              },
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "minGrade": {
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
              "kind"
            ],
            "additionalProperties": false
          }
        },
        "outcomes": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              },
              "code": {
                "type": "string"
              },
              "text": {
                "type": "string"
              },
              "subject": {
                "type": "string"
              }
            },
            "required": [
              "id",
              "text"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "criteria",
        "outcomes"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "micros"
  ],
  "additionalProperties": false
}
```

Example (admin): Who meets "Data analysis"?

```json
{"tenantId":"tn_abc123","microId":"mc_data01","candidates":true}
```

Example (admin): Criteria from the module CS101

```json
{"tenantId":"tn_abc123","suggest":{"kind":"course","courseId":"co_cs101a"}}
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

## `cred.offer_to_wallet`

Offer a credential to the holder's digital wallet over OpenID for Verifiable Credential Issuance 1.0 (pre-authorized code): the offer (openid-credential-offer://…, to show as a QR code) and a transaction code to type in the wallet, both good for 10 minutes; the wallet gets a copy bound to its key, in the format it asks (ldp_vc or jwt_vc_json). The holder, or the office for them.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/offer-to-wallet` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `CredentialOfferedToWallet` |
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
    "credentialId": {
      "type": "string",
      "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
    },
    "configurations": {
      "type": "array",
      "items": {
        "enum": [
          "OpenBadgeCredential_ldp_vc",
          "OpenBadgeCredential_jwt_vc_json"
        ]
      },
      "minItems": 1,
      "maxItems": 2
    },
    "txCode": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "credentialId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "offerId": {
      "type": "string",
      "pattern": "^of_[A-Za-z0-9_-]{16,64}$"
    },
    "offerUri": {
      "type": "string"
    },
    "credentialOffer": {
      "type": "object",
      "description": "the Credential Offer object (OID4VCI 1.0 §4.1.1)"
    },
    "txCode": {
      "type": "string",
      "description": "the transaction code, shown once"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "offerId",
    "offerUri",
    "credentialOffer",
    "expiresAt"
  ],
  "additionalProperties": false
}
```

Example (learner): To my wallet

```json
{"tenantId":"tn_abc123","credentialId":"cr_abcdefghijklmnop"}
```

## `cred.preview_transcript`

A transcript of records: as it will print for a learner and programme now (the snapshot and, with pdf, the PDF marked as a preview), an issued one (its snapshot and signed PDF again, the same bytes as issued), the transcripts issued to a learner, the person’s own (mine: every institution’s, also those left, for life; one of them with its PDF), or (batch, the office) the programme’s learners each ready or not by their audit. The learner, their guardian and the office, its staff included (a preview of any learner’s, the batch).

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
    },
    "mine": {
      "type": "boolean"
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
          },
          "revokedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "revokeReason": {
            "enum": [
              "issued_in_error",
              "misconduct",
              "replaced",
              "withdrawn",
              "other"
            ]
          },
          "supersededBy": {
            "type": "string",
            "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "institution": {
            "type": "string"
          },
          "programmeName": {
            "type": "string"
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

Example (learner): My transcripts, of every institution

```json
{"mine":true}
```

Example (admin): Graduates of the BSc, ready or not

```json
{"tenantId":"tn_abc123","programmeId":"pg_bscmath","batch":true}
```

## `cred.public_verify`

The public check of a certificate, credential or transcript, for anyone: by its code (the QR on the PDF), or by its file (the credential’s JSON or VC-JWT, or the PDF, base64). The answer first — valid, revoked (when and why), expired, not found, or not genuine — then the institution, what it is for and when, and only the holder’s initials (with `name`, whether a name given matches). The signature is checked again against the institution’s published key.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/public-verify` |
| MCP | `noema_cred_public_verify` |
| Scopes |  |
| Emits | — |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "code": {
      "type": "string",
      "minLength": 6,
      "maxLength": 80
    },
    "credential": {
      "type": "string",
      "minLength": 2,
      "maxLength": 700000
    },
    "pdf": {
      "type": "string",
      "minLength": 4,
      "maxLength": 933338
    },
    "name": {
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
    "status": {
      "enum": [
        "valid",
        "revoked",
        "expired",
        "not_found",
        "invalid"
      ]
    },
    "kind": {
      "enum": [
        "credential",
        "transcript"
      ]
    },
    "id": {
      "type": "string"
    },
    "issuer": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "holderInitials": {
      "type": "string"
    },
    "nameMatches": {
      "type": "boolean"
    },
    "issuedOn": {
      "type": "string"
    },
    "validUntil": {
      "type": "string"
    },
    "revokedOn": {
      "type": "string"
    },
    "revokeReason": {
      "enum": [
        "issued_in_error",
        "misconduct",
        "replaced",
        "withdrawn",
        "other"
      ]
    },
    "supersededBy": {
      "type": "string",
      "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
    },
    "signatureValid": {
      "type": "boolean"
    },
    "matchesIssued": {
      "type": "boolean"
    },
    "checkedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "status",
    "checkedAt"
  ],
  "additionalProperties": false
}
```

Example (public): The QR on a certificate

```json
{"code":"cr_abcdefghijklmnop"}
```

Example (public): Is it Anna’s?

```json
{"code":"cr_abcdefghijklmnop","name":"Anna Papadopoulou"}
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

## `cred.revoke`

Revoke a credential, for good, with a reason (issued in error, misconduct, replaced, withdrawn, other) and a note: its bit is set in the institution's status list, so every copy — the PDF's check page, wallets, verifiers — shows it revoked within 5 minutes; the holder is told. The office, or a role that manages enrolments in the unit.

| | |
|---|---|
| Kind | command |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/revoke` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `CredentialRevoked` |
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
    "credentialId": {
      "type": "string",
      "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
    },
    "reason": {
      "enum": [
        "issued_in_error",
        "misconduct",
        "replaced",
        "withdrawn",
        "other"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "tenantId",
    "credentialId",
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
    "credentialId": {
      "type": "string",
      "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
    },
    "revokedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "reason": {
      "enum": [
        "issued_in_error",
        "misconduct",
        "replaced",
        "withdrawn",
        "other"
      ]
    },
    "visibleBy": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "credentialId",
    "revokedAt",
    "reason",
    "visibleBy"
  ],
  "additionalProperties": false
}
```

Example (admin): Issued to the wrong learner

```json
{"tenantId":"tn_abc123","credentialId":"cr_abcdefghijklmnop","reason":"issued_in_error","note":"Wrong person"}
```

## `cred.revoke_transcript`

Revoke an issued transcript, for good, with a reason (issued in error, misconduct, replaced, withdrawn, other), a note and, when it is replaced, the later transcript of the same learner and programme that replaces it: its bit is set in the institution's status list (shared with the credentials), so its check page and every verifier show it revoked (and replaced) within 5 minutes; the learner is told. The office's managers (owner, admin): its staff issue but do not revoke.

| | |
|---|---|
| Kind | command |
| Context | C9 |
| Version | 1.0.0 |
| HTTP | `POST /v1/cred/revoke-transcript` |
| MCP | — |
| Scopes | `cred:write` |
| Emits | `TranscriptRevoked` |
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
    "transcriptId": {
      "type": "string",
      "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
    },
    "reason": {
      "enum": [
        "issued_in_error",
        "misconduct",
        "replaced",
        "withdrawn",
        "other"
      ]
    },
    "note": {
      "type": "string",
      "maxLength": 500
    },
    "supersededBy": {
      "type": "string",
      "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "transcriptId",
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
    "transcriptId": {
      "type": "string",
      "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
    },
    "revokedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "reason": {
      "enum": [
        "issued_in_error",
        "misconduct",
        "replaced",
        "withdrawn",
        "other"
      ]
    },
    "supersededBy": {
      "type": "string",
      "pattern": "^tr_[A-Za-z0-9_-]{6,64}$"
    },
    "visibleBy": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "transcriptId",
    "revokedAt",
    "reason",
    "visibleBy"
  ],
  "additionalProperties": false
}
```

Example (admin): Replace Anna’s transcript after a grade was corrected

```json
{"tenantId":"tn_abc123","transcriptId":"tr_abcdefgh","reason":"replaced","supersededBy":"tr_ijklmnop"}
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

## `cred.verify_certificate`

A credential in full — its PDF made again (the same bytes as issued), its signed Open Badges credential and VC-JWT, its EDC mapping, its status, its signature checked again; a learner’s credentials (mine: every institution’s, also those left, for life); a tenant’s (the office: of a learner, of a micro-credential); or a draft certificate previewed (a PDF marked as a preview, nothing written). The holder, their guardian and the office.

| | |
|---|---|
| Kind | query |
| Context | C10 |
| Version | 1.0.0 |
| HTTP | `GET /v1/cred/verify-certificate` |
| MCP | `noema_cred_verify_certificate` |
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
    "credentialId": {
      "type": "string",
      "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "microId": {
      "type": "string",
      "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
    },
    "mine": {
      "type": "boolean"
    },
    "pdf": {
      "type": "boolean"
    },
    "draft": {
      "type": "object",
      "properties": {
        "courseId": {
          "type": "string",
          "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
        },
        "programmeId": {
          "type": "string",
          "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
        },
        "microId": {
          "type": "string",
          "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "pattern": "\\S"
        },
        "description": {
          "type": "string",
          "maxLength": 2000
        },
        "criteria": {
          "type": "string",
          "maxLength": 2000
        },
        "ects": {
          "type": "number",
          "minimum": 0.1,
          "maximum": 720
        },
        "eqfLevel": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8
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
        "validUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        }
      },
      "required": [
        "personId",
        "language"
      ],
      "additionalProperties": false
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
    "credential": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "institution": {
          "type": "string"
        },
        "personId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "holderName": {
          "type": "string"
        },
        "kind": {
          "enum": [
            "certificate",
            "micro"
          ]
        },
        "achievement": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string"
            },
            "description": {
              "type": "string"
            },
            "criteria": {
              "type": "string"
            },
            "type": {
              "enum": [
                "Certificate",
                "MicroCredential",
                "Course",
                "Degree",
                "Achievement"
              ]
            },
            "ects": {
              "type": "number"
            },
            "eqfLevel": {
              "type": "integer"
            },
            "outcomes": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "id": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 80
                  },
                  "code": {
                    "type": "string"
                  },
                  "text": {
                    "type": "string"
                  }
                },
                "required": [
                  "id",
                  "text"
                ],
                "additionalProperties": false
              }
            },
            "microId": {
              "type": "string",
              "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
            },
            "courseId": {
              "type": "string",
              "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
            },
            "programmeId": {
              "type": "string",
              "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "required": [
            "name",
            "type"
          ],
          "additionalProperties": false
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
        "formats": {
          "type": "array",
          "items": {
            "enum": [
              "pdf",
              "ob3",
              "edc"
            ]
          },
          "minItems": 1,
          "maxItems": 3
        },
        "validFrom": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "validUntil": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "status": {
          "enum": [
            "valid",
            "revoked",
            "expired"
          ]
        },
        "revoked": {
          "type": "object",
          "properties": {
            "at": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            },
            "reason": {
              "enum": [
                "issued_in_error",
                "misconduct",
                "replaced",
                "withdrawn",
                "other"
              ]
            },
            "note": {
              "type": "string"
            }
          },
          "required": [
            "at",
            "reason"
          ],
          "additionalProperties": false
        },
        "checkUrl": {
          "type": "string"
        },
        "kid": {
          "type": "string"
        },
        "vc": {
          "type": "object",
          "description": "the OpenBadgeCredential (W3C VC 2.0) with its DataIntegrityProof"
        },
        "jwt": {
          "type": "string"
        },
        "edc": {
          "type": "object",
          "description": "the ELM 3 EuropeanDigitalCredential mapping"
        },
        "pdf": {
          "type": "string",
          "description": "the PDF, base64"
        },
        "pdfDigest": {
          "type": "string"
        },
        "signatureValid": {
          "type": "boolean"
        },
        "reproduced": {
          "type": "boolean"
        }
      },
      "required": [
        "id",
        "tenantId",
        "personId",
        "kind",
        "achievement",
        "language",
        "formats",
        "validFrom",
        "issuedAt",
        "status",
        "checkUrl"
      ],
      "additionalProperties": false
    },
    "credentials": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cr_[A-Za-z0-9_-]{16,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "institution": {
            "type": "string"
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "holderName": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "certificate",
              "micro"
            ]
          },
          "achievement": {
            "type": "object",
            "properties": {
              "name": {
                "type": "string"
              },
              "description": {
                "type": "string"
              },
              "criteria": {
                "type": "string"
              },
              "type": {
                "enum": [
                  "Certificate",
                  "MicroCredential",
                  "Course",
                  "Degree",
                  "Achievement"
                ]
              },
              "ects": {
                "type": "number"
              },
              "eqfLevel": {
                "type": "integer"
              },
              "outcomes": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "code": {
                      "type": "string"
                    },
                    "text": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "id",
                    "text"
                  ],
                  "additionalProperties": false
                }
              },
              "microId": {
                "type": "string",
                "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
              },
              "courseId": {
                "type": "string",
                "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
              },
              "programmeId": {
                "type": "string",
                "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
              }
            },
            "required": [
              "name",
              "type"
            ],
            "additionalProperties": false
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
          "formats": {
            "type": "array",
            "items": {
              "enum": [
                "pdf",
                "ob3",
                "edc"
              ]
            },
            "minItems": 1,
            "maxItems": 3
          },
          "validFrom": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "validUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
          "status": {
            "enum": [
              "valid",
              "revoked",
              "expired"
            ]
          },
          "revoked": {
            "type": "object",
            "properties": {
              "at": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "reason": {
                "enum": [
                  "issued_in_error",
                  "misconduct",
                  "replaced",
                  "withdrawn",
                  "other"
                ]
              },
              "note": {
                "type": "string"
              }
            },
            "required": [
              "at",
              "reason"
            ],
            "additionalProperties": false
          },
          "checkUrl": {
            "type": "string"
          },
          "kid": {
            "type": "string"
          },
          "vc": {
            "type": "object",
            "description": "the OpenBadgeCredential (W3C VC 2.0) with its DataIntegrityProof"
          },
          "jwt": {
            "type": "string"
          },
          "edc": {
            "type": "object",
            "description": "the ELM 3 EuropeanDigitalCredential mapping"
          },
          "pdf": {
            "type": "string",
            "description": "the PDF, base64"
          },
          "pdfDigest": {
            "type": "string"
          },
          "signatureValid": {
            "type": "boolean"
          },
          "reproduced": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "tenantId",
          "personId",
          "kind",
          "achievement",
          "language",
          "formats",
          "validFrom",
          "issuedAt",
          "status",
          "checkUrl"
        ],
        "additionalProperties": false
      }
    },
    "preview": {
      "type": "object",
      "properties": {
        "pdf": {
          "type": "string"
        },
        "holderName": {
          "type": "string"
        },
        "achievement": {
          "type": "object",
          "properties": {
            "name": {
              "type": "string"
            },
            "description": {
              "type": "string"
            },
            "criteria": {
              "type": "string"
            },
            "type": {
              "enum": [
                "Certificate",
                "MicroCredential",
                "Course",
                "Degree",
                "Achievement"
              ]
            },
            "ects": {
              "type": "number"
            },
            "eqfLevel": {
              "type": "integer"
            },
            "outcomes": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "id": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 80
                  },
                  "code": {
                    "type": "string"
                  },
                  "text": {
                    "type": "string"
                  }
                },
                "required": [
                  "id",
                  "text"
                ],
                "additionalProperties": false
              }
            },
            "microId": {
              "type": "string",
              "pattern": "^mc_[A-Za-z0-9_-]{6,64}$"
            },
            "courseId": {
              "type": "string",
              "pattern": "^co_[A-Za-z0-9_-]{6,64}$"
            },
            "programmeId": {
              "type": "string",
              "pattern": "^pg_[A-Za-z0-9_-]{6,64}$"
            }
          },
          "required": [
            "name",
            "type"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "pdf"
      ],
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

Example (learner): My credentials

```json
{"mine":true}
```

Example (learner): One credential with its PDF

```json
{"tenantId":"tn_abc123","credentialId":"cr_abcdefghijklmnop","pdf":true}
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
