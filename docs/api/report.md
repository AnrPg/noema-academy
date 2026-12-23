# report

Generated from the operation registry. Do not edit.

## `report.get_dashboard`

A dashboard per role, worked out when asked from the gradebook and the pending-work board: for each class the person learns in, their final grade, outcomes mastered and work; the same for each ward, for a guardian; for each class they teach (every class, for a manager), its learners, mean final grade, share passing, each outcome’s share mastered and the work waiting; for a manager, the tenant in all. Every tile names the operation and input that show the records behind its number, the formula and how many records it counts; a number about fewer than 5 learners is left out (missing: small_cell). Grades and shares are basis points.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-dashboard` |
| MCP | — |
| Scopes | `report:read` |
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "own": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "tiles": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
                },
                "value": {
                  "type": "integer",
                  "minimum": 0
                },
                "unit": {
                  "enum": [
                    "bp",
                    "count"
                  ]
                },
                "missing": {
                  "enum": [
                    "small_cell",
                    "no_data"
                  ]
                },
                "of": {
                  "type": "integer",
                  "minimum": 0
                },
                "source": {
                  "type": "object",
                  "properties": {
                    "op": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "input": {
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
                        }
                      },
                      "required": [
                        "tenantId"
                      ],
                      "additionalProperties": false
                    },
                    "formula": {
                      "enum": [
                        "count",
                        "mean",
                        "share",
                        "final_grade",
                        "mastered_of"
                      ]
                    },
                    "records": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "op",
                    "input",
                    "formula",
                    "records"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "key",
                "unit",
                "source"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "tiles"
        ],
        "additionalProperties": false
      }
    },
    "wards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "classes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "tiles": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "key": {
                        "type": "string",
                        "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
                      },
                      "value": {
                        "type": "integer",
                        "minimum": 0
                      },
                      "unit": {
                        "enum": [
                          "bp",
                          "count"
                        ]
                      },
                      "missing": {
                        "enum": [
                          "small_cell",
                          "no_data"
                        ]
                      },
                      "of": {
                        "type": "integer",
                        "minimum": 0
                      },
                      "source": {
                        "type": "object",
                        "properties": {
                          "op": {
                            "type": "string",
                            "minLength": 1,
                            "maxLength": 80
                          },
                          "input": {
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
                              }
                            },
                            "required": [
                              "tenantId"
                            ],
                            "additionalProperties": false
                          },
                          "formula": {
                            "enum": [
                              "count",
                              "mean",
                              "share",
                              "final_grade",
                              "mastered_of"
                            ]
                          },
                          "records": {
                            "type": "integer",
                            "minimum": 0
                          }
                        },
                        "required": [
                          "op",
                          "input",
                          "formula",
                          "records"
                        ],
                        "additionalProperties": false
                      }
                    },
                    "required": [
                      "key",
                      "unit",
                      "source"
                    ],
                    "additionalProperties": false
                  }
                }
              },
              "required": [
                "classId",
                "tiles"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "classes"
        ],
        "additionalProperties": false
      }
    },
    "teaching": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "tiles": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
                },
                "value": {
                  "type": "integer",
                  "minimum": 0
                },
                "unit": {
                  "enum": [
                    "bp",
                    "count"
                  ]
                },
                "missing": {
                  "enum": [
                    "small_cell",
                    "no_data"
                  ]
                },
                "of": {
                  "type": "integer",
                  "minimum": 0
                },
                "source": {
                  "type": "object",
                  "properties": {
                    "op": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 80
                    },
                    "input": {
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
                        }
                      },
                      "required": [
                        "tenantId"
                      ],
                      "additionalProperties": false
                    },
                    "formula": {
                      "enum": [
                        "count",
                        "mean",
                        "share",
                        "final_grade",
                        "mastered_of"
                      ]
                    },
                    "records": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "op",
                    "input",
                    "formula",
                    "records"
                  ],
                  "additionalProperties": false
                }
              },
              "required": [
                "key",
                "unit",
                "source"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "tiles"
        ],
        "additionalProperties": false
      }
    },
    "tenant": {
      "type": "object",
      "properties": {
        "tiles": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "key": {
                "type": "string",
                "pattern": "^[a-z_]+(:[A-Za-z0-9_.:-]{1,80})?$"
              },
              "value": {
                "type": "integer",
                "minimum": 0
              },
              "unit": {
                "enum": [
                  "bp",
                  "count"
                ]
              },
              "missing": {
                "enum": [
                  "small_cell",
                  "no_data"
                ]
              },
              "of": {
                "type": "integer",
                "minimum": 0
              },
              "source": {
                "type": "object",
                "properties": {
                  "op": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 80
                  },
                  "input": {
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
                      }
                    },
                    "required": [
                      "tenantId"
                    ],
                    "additionalProperties": false
                  },
                  "formula": {
                    "enum": [
                      "count",
                      "mean",
                      "share",
                      "final_grade",
                      "mastered_of"
                    ]
                  },
                  "records": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "op",
                  "input",
                  "formula",
                  "records"
                ],
                "additionalProperties": false
              }
            },
            "required": [
              "key",
              "unit",
              "source"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "tiles"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "at",
    "own",
    "wards",
    "teaching"
  ],
  "additionalProperties": false
}
```

Example (learner): My dashboard

```json
{"tenantId":"tn_abc123"}
```

Example (teacher): One class

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `report.get_outcome_progress`

Progress on the learning outcomes the grades of a class are tagged with: per learner and outcome, how many entries, their mean in basis points, and whether it is mastered (at or above the class’s threshold). Read as the gradebook is.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-outcome-progress` |
| MCP | — |
| Scopes | `report:read` |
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
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "mastery": {
      "type": "integer",
      "minimum": 7500,
      "maximum": 9500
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
          "outcomes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "outcome": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
                },
                "entries": {
                  "type": "integer",
                  "minimum": 0
                },
                "mean": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "mastered": {
                  "type": "boolean"
                }
              },
              "required": [
                "outcome",
                "entries",
                "mean",
                "mastered"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "outcomes"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "mastery",
    "learners"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class’s outcomes

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `report.get_pending_work`

The pending-work board, read when asked: for each class the person teaches (every class, for a manager) what waits for a grade, who is late and whose work is missing; their own open, late and missing work and the peer reviews to write; and where each ward’s work stands, for a guardian (never the work itself). Counts are whole; each list holds at most 200 items.

| | |
|---|---|
| Kind | query |
| Context | C19 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-pending-work` |
| MCP | — |
| Scopes | `report:read` |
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "teaching": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "classId": {
            "type": "string",
            "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
          },
          "counts": {
            "type": "object",
            "properties": {
              "toGrade": {
                "type": "integer",
                "minimum": 0
              },
              "open": {
                "type": "integer",
                "minimum": 0
              },
              "late": {
                "type": "integer",
                "minimum": 0
              },
              "missing": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "toGrade",
              "open",
              "late",
              "missing"
            ],
            "additionalProperties": false
          },
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "to_grade",
                    "open",
                    "late",
                    "missing"
                  ]
                },
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "assignmentId": {
                  "type": "string",
                  "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string",
                  "maxLength": 200
                },
                "learners": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "dueAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "submissionId": {
                  "type": "string",
                  "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
                },
                "groupId": {
                  "type": "string",
                  "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
                },
                "started": {
                  "type": "boolean"
                },
                "version": {
                  "type": "integer",
                  "minimum": 1
                },
                "submittedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "late": {
                  "type": "boolean"
                }
              },
              "required": [
                "kind",
                "classId",
                "assignmentId",
                "title",
                "started"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "classId",
          "counts",
          "items"
        ],
        "additionalProperties": false
      }
    },
    "own": {
      "type": "object",
      "properties": {
        "counts": {
          "type": "object",
          "properties": {
            "toGrade": {
              "type": "integer",
              "minimum": 0
            },
            "open": {
              "type": "integer",
              "minimum": 0
            },
            "late": {
              "type": "integer",
              "minimum": 0
            },
            "missing": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "toGrade",
            "open",
            "late",
            "missing"
          ],
          "additionalProperties": false
        },
        "items": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "to_grade",
                  "open",
                  "late",
                  "missing"
                ]
              },
              "classId": {
                "type": "string",
                "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
              },
              "assignmentId": {
                "type": "string",
                "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
              },
              "title": {
                "type": "string",
                "maxLength": 200
              },
              "learners": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 200
                }
              },
              "dueAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "submissionId": {
                "type": "string",
                "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
              },
              "groupId": {
                "type": "string",
                "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
              },
              "started": {
                "type": "boolean"
              },
              "version": {
                "type": "integer",
                "minimum": 1
              },
              "submittedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "late": {
                "type": "boolean"
              }
            },
            "required": [
              "kind",
              "classId",
              "assignmentId",
              "title",
              "started"
            ],
            "additionalProperties": false
          }
        },
        "reviews": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "reviewId": {
                "type": "string",
                "pattern": "^pr_[A-Za-z0-9_-]{6,64}$"
              },
              "classId": {
                "type": "string",
                "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
              },
              "assignmentId": {
                "type": "string",
                "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
              },
              "title": {
                "type": "string",
                "maxLength": 200
              },
              "assignedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "reviewId",
              "classId",
              "assignmentId",
              "title",
              "assignedAt"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "counts",
        "items",
        "reviews"
      ],
      "additionalProperties": false
    },
    "wards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "counts": {
            "type": "object",
            "properties": {
              "toGrade": {
                "type": "integer",
                "minimum": 0
              },
              "open": {
                "type": "integer",
                "minimum": 0
              },
              "late": {
                "type": "integer",
                "minimum": 0
              },
              "missing": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "toGrade",
              "open",
              "late",
              "missing"
            ],
            "additionalProperties": false
          },
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "to_grade",
                    "open",
                    "late",
                    "missing"
                  ]
                },
                "classId": {
                  "type": "string",
                  "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                },
                "assignmentId": {
                  "type": "string",
                  "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
                },
                "title": {
                  "type": "string",
                  "maxLength": 200
                },
                "learners": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 200
                  }
                },
                "dueAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "submissionId": {
                  "type": "string",
                  "pattern": "^sb_[A-Za-z0-9_-]{6,64}$"
                },
                "groupId": {
                  "type": "string",
                  "pattern": "^gp_[A-Za-z0-9_-]{6,64}$"
                },
                "started": {
                  "type": "boolean"
                },
                "version": {
                  "type": "integer",
                  "minimum": 1
                },
                "submittedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "late": {
                  "type": "boolean"
                }
              },
              "required": [
                "kind",
                "classId",
                "assignmentId",
                "title",
                "started"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "counts",
          "items"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "at",
    "teaching",
    "own",
    "wards"
  ],
  "additionalProperties": false
}
```

Example (teacher): What waits in my classes

```json
{"tenantId":"tn_abc123"}
```

Example (teacher): One class

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```
