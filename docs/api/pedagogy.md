# pedagogy

Generated from the operation registry. Do not edit.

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
          }
        },
        "required": [
          "id",
          "axis",
          "name",
          "field"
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

## `pedagogy.search_terms`

Search the pedagogy catalogue’s terms by name or alias in any language (accents and case ignored), optionally on one axis or for one field of teaching; best first.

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
  "required": [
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
    }
  },
  "required": [
    "release",
    "hits"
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
| Version | 1.0.0 |
| HTTP | `GET /v1/pedagogy/suggest-from-class-data` |
| MCP | `noema_pedagogy_suggest_from_class_data` |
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
