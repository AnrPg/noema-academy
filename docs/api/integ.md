# integ

Generated from the operation registry. Do not edit.

## `integ.apply_roster_import`

Apply a previewed run, exactly as it was shown: give its digest. Refused when what it would change now differs (another import came first: preview again) or the preview is older than a week. Accounts are made for new people (Supabase Auth; a child without an address gets one that never receives mail), memberships, class spaces (and class units under the source’s unit), enrolments and guardians follow; people and enrolments the source no longer has end. Applying it twice changes nothing more. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/apply-roster-import` |
| MCP | `noema_integ_apply_roster_import` |
| Scopes | `integ:write` |
| Emits | `RosterImported` |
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
    "runId": {
      "type": "string",
      "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
    },
    "digest": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    }
  },
  "required": [
    "tenantId",
    "runId",
    "digest"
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
      "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "trigger": {
      "enum": [
        "upload",
        "sync",
        "scim"
      ]
    },
    "status": {
      "enum": [
        "previewed",
        "held",
        "applied",
        "discarded",
        "failed"
      ]
    },
    "digest": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "counts": {
      "type": "object",
      "properties": {
        "add": {
          "type": "integer",
          "minimum": 0
        },
        "update": {
          "type": "integer",
          "minimum": 0
        },
        "remove": {
          "type": "integer",
          "minimum": 0
        },
        "restore": {
          "type": "integer",
          "minimum": 0
        },
        "held": {
          "type": "integer",
          "minimum": 0
        },
        "unchanged": {
          "type": "integer",
          "minimum": 0
        },
        "problems": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "add",
        "update",
        "remove",
        "restore",
        "held",
        "unchanged",
        "problems"
      ],
      "additionalProperties": false
    },
    "problems": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "string"
          },
          "code": {
            "type": "string"
          },
          "field": {
            "type": "string"
          }
        },
        "required": [
          "at",
          "code"
        ],
        "additionalProperties": false
      }
    },
    "heldFor": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "appliedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "person",
              "class",
              "enrolment",
              "guardian"
            ]
          },
          "action": {
            "enum": [
              "add",
              "update",
              "remove",
              "restore",
              "held"
            ]
          },
          "externalId": {
            "type": "string"
          },
          "internalId": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "fields": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "object",
              "properties": {
                "from": {
                  "type": [
                    "string",
                    "null"
                  ]
                },
                "to": {
                  "type": [
                    "string",
                    "null"
                  ]
                }
              },
              "additionalProperties": false
            }
          }
        },
        "required": [
          "kind",
          "action",
          "externalId",
          "label"
        ],
        "additionalProperties": false
      }
    },
    "nextOffset": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "id",
    "tenantId",
    "sourceId",
    "trigger",
    "status",
    "digest",
    "counts",
    "problems",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Apply what I saw

```json
{"tenantId":"tn_abc123","runId":"rrun_abc123","digest":"0000000000000000000000000000000000000000000000000000000000000000"}
```

## `integ.configure_lrs`

Connect the school’s learning record store, or change it (a manager): its xAPI address (https, a public name), the version it speaks (1.0.3 or 2.0.0), its key and secret (sealed, never shown back; needed the first time, else only to change them), who the actor of a statement is (a pseudonym per school by default, or the learner’s id in the school’s roster), which statements go (handed in and attended by default; scored only when chosen), on what basis (the school’s task, or only learners whose consent to learning data is in force), and rotatePseudonyms to give every learner a new pseudonym. No name or e-mail ever goes.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/configure-lrs` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LrsConfigured` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.stale_revision` |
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
    "endpoint": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "version": {
      "enum": [
        "1.0.3",
        "2.0.0"
      ]
    },
    "key": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "^[^:\\s]+$"
    },
    "secret": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "actor": {
      "enum": [
        "pseudonym",
        "roster_id"
      ]
    },
    "homePage": {
      "type": "string",
      "maxLength": 200
    },
    "kinds": {
      "type": "array",
      "items": {
        "enum": [
          "submitted",
          "attended",
          "scored"
        ]
      },
      "maxItems": 3
    },
    "basis": {
      "enum": [
        "school",
        "consent"
      ]
    },
    "rotatePseudonyms": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "endpoint",
    "version",
    "revision"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "config": {
      "type": "object",
      "properties": {
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "endpoint": {
          "type": "string",
          "maxLength": 500
        },
        "version": {
          "enum": [
            "1.0.3",
            "2.0.0"
          ]
        },
        "actor": {
          "enum": [
            "pseudonym",
            "roster_id"
          ]
        },
        "homePage": {
          "type": "string",
          "maxLength": 200
        },
        "kinds": {
          "type": "array",
          "items": {
            "enum": [
              "submitted",
              "attended",
              "scored"
            ]
          },
          "maxItems": 3
        },
        "basis": {
          "enum": [
            "school",
            "consent"
          ]
        },
        "status": {
          "enum": [
            "active",
            "paused"
          ]
        },
        "keyHint": {
          "type": "string",
          "maxLength": 8
        },
        "updatedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "lastSentAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "lastError": {
          "type": "string",
          "maxLength": 200
        },
        "lastErrorAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "tenantId",
        "endpoint",
        "version",
        "actor",
        "homePage",
        "kinds",
        "basis",
        "status",
        "keyHint",
        "updatedBy",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "pseudonymsRotated": {
      "type": "boolean"
    }
  },
  "required": [
    "config",
    "pseudonymsRotated"
  ],
  "additionalProperties": false
}
```

Example (admin): Connect the school’s LRS

```json
{"tenantId":"tn_abc123","endpoint":"https://lrs.example.org/xapi","version":"2.0.0","key":"noema","secret":"a-long-secret","revision":0}
```

## `integ.connect_calendar`

Make the signed-in person’s calendar feed in a tenant, or change it: a secret address (url, webcalUrl) to subscribe to in a calendar app (Google, Apple, Outlook), which keeps their lessons, the days of their syllabus, when content opens, due times and the school’s calendar up to date — as they may read them; a guardian’s holds their wards’ lessons, due times and school calendar too. kinds chooses what it holds (all by default). reset: a new address, and the old one stops working at once. A disconnected feed comes back with a new address. The address is a secret: keep it like a password.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/connect-calendar` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `CalendarConnected` |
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
    "kinds": {
      "type": "array",
      "items": {
        "enum": [
          "lessons",
          "syllabus",
          "releases",
          "assignments",
          "school_calendar",
          "exams",
          "office_hours"
        ]
      },
      "minItems": 1,
      "maxItems": 7
    },
    "reset": {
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "state": {
      "enum": [
        "none",
        "connected",
        "disconnected",
        "key_changed"
      ]
    },
    "feedId": {
      "type": "string",
      "pattern": "^cf_[A-Za-z0-9_-]{6,64}$"
    },
    "url": {
      "type": "string",
      "pattern": "^https?://\\S+\\.ics$"
    },
    "webcalUrl": {
      "type": "string",
      "pattern": "^webcal://\\S+\\.ics$"
    },
    "kinds": {
      "type": "array",
      "items": {
        "enum": [
          "lessons",
          "syllabus",
          "releases",
          "assignments",
          "school_calendar",
          "exams",
          "office_hours"
        ]
      },
      "minItems": 1,
      "maxItems": 7
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lastReadAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "disconnectedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): My calendar in my phone

```json
{"tenantId":"tn_abc123"}
```

Example (teacher): Lessons and due dates only

```json
{"tenantId":"tn_abc123","kinds":["lessons","assignments"]}
```

Example (guardian): Someone saw my address: a new one

```json
{"tenantId":"tn_abc123","reset":true}
```

## `integ.connect_roster_source`

Connect a roster source of the school, or change one: a CSV of its own, OneRoster 1.2 CSV files, OneRoster 1.2 REST (base URL, token URL, client id and secret), Google Classroom (a service account’s key with domain-wide delegation), or Microsoft School Data Sync (an Entra app’s directory, client id and secret). A secret is kept sealed and never shown again. A remote source keeps in sync every few hours when everyHours is set; autoApply lets a sync apply by itself (one that removes too much still waits). New classes go under parentUnitId in the school’s tree. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/connect-roster-source` |
| MCP | `noema_integ_connect_roster_source` |
| Scopes | `integ:write` |
| Emits | `RosterSourceConnected` |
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
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "kind": {
      "enum": [
        "csv",
        "oneroster_csv",
        "oneroster_rest",
        "google_classroom",
        "ms_sds"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "status": {
      "enum": [
        "active",
        "paused"
      ]
    },
    "baseUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https://\\S+$"
    },
    "tokenUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https://\\S+$"
    },
    "clientId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\S"
    },
    "directoryTenant": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100,
      "pattern": "^[A-Za-z0-9.-]+$"
    },
    "domain": {
      "type": "string",
      "minLength": 4,
      "maxLength": 253
    },
    "secret": {
      "type": "string",
      "minLength": 1,
      "maxLength": 10000
    },
    "parentUnitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "everyHours": {
      "type": "integer",
      "minimum": 1,
      "maximum": 168
    },
    "autoApply": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "kind",
    "name"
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
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "csv",
        "oneroster_csv",
        "oneroster_rest",
        "google_classroom",
        "ms_sds",
        "scim"
      ]
    },
    "name": {
      "type": "string"
    },
    "status": {
      "enum": [
        "active",
        "paused"
      ]
    },
    "baseUrl": {
      "type": "string"
    },
    "tokenUrl": {
      "type": "string"
    },
    "clientId": {
      "type": "string"
    },
    "directoryTenant": {
      "type": "string"
    },
    "domain": {
      "type": "string"
    },
    "connectionId": {
      "type": "string"
    },
    "secretKept": {
      "type": "boolean"
    },
    "parentUnitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "everyHours": {
      "type": "integer"
    },
    "autoApply": {
      "type": "boolean"
    },
    "lastSyncAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lastTriedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "nextSyncAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lastError": {
      "type": "string"
    },
    "pausedBy": {
      "type": "string",
      "enum": [
        "manager",
        "failures"
      ]
    },
    "failures": {
      "type": "integer",
      "minimum": 0
    },
    "lastRun": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "sourceId": {
          "type": "string",
          "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
        },
        "trigger": {
          "enum": [
            "upload",
            "sync",
            "scim"
          ]
        },
        "status": {
          "enum": [
            "previewed",
            "held",
            "applied",
            "discarded",
            "failed"
          ]
        },
        "digest": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "counts": {
          "type": "object",
          "properties": {
            "add": {
              "type": "integer",
              "minimum": 0
            },
            "update": {
              "type": "integer",
              "minimum": 0
            },
            "remove": {
              "type": "integer",
              "minimum": 0
            },
            "restore": {
              "type": "integer",
              "minimum": 0
            },
            "held": {
              "type": "integer",
              "minimum": 0
            },
            "unchanged": {
              "type": "integer",
              "minimum": 0
            },
            "problems": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "add",
            "update",
            "remove",
            "restore",
            "held",
            "unchanged",
            "problems"
          ],
          "additionalProperties": false
        },
        "problems": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "at": {
                "type": "string"
              },
              "code": {
                "type": "string"
              },
              "field": {
                "type": "string"
              }
            },
            "required": [
              "at",
              "code"
            ],
            "additionalProperties": false
          }
        },
        "heldFor": {
          "type": "string"
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "appliedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "expiresAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "changes": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "kind": {
                "enum": [
                  "person",
                  "class",
                  "enrolment",
                  "guardian"
                ]
              },
              "action": {
                "enum": [
                  "add",
                  "update",
                  "remove",
                  "restore",
                  "held"
                ]
              },
              "externalId": {
                "type": "string"
              },
              "internalId": {
                "type": "string"
              },
              "label": {
                "type": "string"
              },
              "fields": {
                "type": "object",
                "properties": {},
                "additionalProperties": {
                  "type": "object",
                  "properties": {
                    "from": {
                      "type": [
                        "string",
                        "null"
                      ]
                    },
                    "to": {
                      "type": [
                        "string",
                        "null"
                      ]
                    }
                  },
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "kind",
              "action",
              "externalId",
              "label"
            ],
            "additionalProperties": false
          }
        },
        "nextOffset": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "id",
        "tenantId",
        "sourceId",
        "trigger",
        "status",
        "digest",
        "counts",
        "problems",
        "createdAt"
      ],
      "additionalProperties": false
    },
    "waiting": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "sourceId": {
            "type": "string",
            "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
          },
          "trigger": {
            "enum": [
              "upload",
              "sync",
              "scim"
            ]
          },
          "status": {
            "enum": [
              "previewed",
              "held",
              "applied",
              "discarded",
              "failed"
            ]
          },
          "digest": {
            "type": "string",
            "pattern": "^[0-9a-f]{64}$"
          },
          "counts": {
            "type": "object",
            "properties": {
              "add": {
                "type": "integer",
                "minimum": 0
              },
              "update": {
                "type": "integer",
                "minimum": 0
              },
              "remove": {
                "type": "integer",
                "minimum": 0
              },
              "restore": {
                "type": "integer",
                "minimum": 0
              },
              "held": {
                "type": "integer",
                "minimum": 0
              },
              "unchanged": {
                "type": "integer",
                "minimum": 0
              },
              "problems": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "add",
              "update",
              "remove",
              "restore",
              "held",
              "unchanged",
              "problems"
            ],
            "additionalProperties": false
          },
          "problems": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "at": {
                  "type": "string"
                },
                "code": {
                  "type": "string"
                },
                "field": {
                  "type": "string"
                }
              },
              "required": [
                "at",
                "code"
              ],
              "additionalProperties": false
            }
          },
          "heldFor": {
            "type": "string"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "appliedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "expiresAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "changes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "kind": {
                  "enum": [
                    "person",
                    "class",
                    "enrolment",
                    "guardian"
                  ]
                },
                "action": {
                  "enum": [
                    "add",
                    "update",
                    "remove",
                    "restore",
                    "held"
                  ]
                },
                "externalId": {
                  "type": "string"
                },
                "internalId": {
                  "type": "string"
                },
                "label": {
                  "type": "string"
                },
                "fields": {
                  "type": "object",
                  "properties": {},
                  "additionalProperties": {
                    "type": "object",
                    "properties": {
                      "from": {
                        "type": [
                          "string",
                          "null"
                        ]
                      },
                      "to": {
                        "type": [
                          "string",
                          "null"
                        ]
                      }
                    },
                    "additionalProperties": false
                  }
                }
              },
              "required": [
                "kind",
                "action",
                "externalId",
                "label"
              ],
              "additionalProperties": false
            }
          },
          "nextOffset": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "id",
          "tenantId",
          "sourceId",
          "trigger",
          "status",
          "digest",
          "counts",
          "problems",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "kind",
    "name",
    "status",
    "secretKept",
    "autoApply",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): The secretary’s CSV

```json
{"tenantId":"tn_abc123","kind":"csv","name":"Office CSV"}
```

Example (admin): OneRoster from our SIS, every night

```json
{"tenantId":"tn_abc123","kind":"oneroster_rest","name":"SIS","baseUrl":"https://sis.example.edu","tokenUrl":"https://sis.example.edu/oauth/token","clientId":"noema","secret":"…","everyHours":24,"autoApply":true}
```

## `integ.disconnect_calendar`

Stop the signed-in person’s calendar feed in a tenant: its address answers nothing from now on (a calendar app that subscribed keeps what it had, and gets nothing new). integ.connect_calendar makes a new address.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/disconnect-calendar` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `CalendarDisconnected` |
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
    "state": {
      "enum": [
        "none",
        "connected",
        "disconnected",
        "key_changed"
      ]
    },
    "feedId": {
      "type": "string",
      "pattern": "^cf_[A-Za-z0-9_-]{6,64}$"
    },
    "url": {
      "type": "string",
      "pattern": "^https?://\\S+\\.ics$"
    },
    "webcalUrl": {
      "type": "string",
      "pattern": "^webcal://\\S+\\.ics$"
    },
    "kinds": {
      "type": "array",
      "items": {
        "enum": [
          "lessons",
          "syllabus",
          "releases",
          "assignments",
          "school_calendar",
          "exams",
          "office_hours"
        ]
      },
      "minItems": 1,
      "maxItems": 7
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lastReadAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "disconnectedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): No more calendar feed

```json
{"tenantId":"tn_abc123"}
```

## `integ.export_oneroster_results`

Export a class’s standing grades as OneRoster 1.2 CSV (categories.csv, lineItems.csv, results.csv): sourcedIds (the roster source’s, when sourceId names one that brought the class and its learners), scores in percent and dates — no name, e-mail or comment. Audited, with a receipt. A manager.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/export-oneroster-results` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `OneRosterExportRequested` |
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
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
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
    "receipt": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xp_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "report_csv",
            "report_sheet",
            "oneroster_results",
            "xapi",
            "qa_pack"
          ]
        },
        "params": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          }
        },
        "snapshotId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
        },
        "rows": {
          "type": "integer",
          "minimum": 0
        },
        "sha256": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "requestedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "requestedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "kind",
        "params",
        "snapshotId",
        "rows",
        "sha256",
        "requestedBy",
        "requestedAt"
      ],
      "additionalProperties": false
    },
    "same": {
      "type": "boolean"
    },
    "content": {
      "type": "string"
    },
    "sheet": {
      "type": "object",
      "description": "noema.sheet.v1: typed columns and rows per sheet, ready for an XLSX file"
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 60
          },
          "content": {
            "type": "string"
          },
          "mediaType": {
            "enum": [
              "text/csv",
              "application/json"
            ]
          }
        },
        "required": [
          "name",
          "content"
        ],
        "additionalProperties": false
      }
    },
    "mediaType": {
      "enum": [
        "text/csv",
        "application/json"
      ]
    }
  },
  "required": [
    "receipt"
  ],
  "additionalProperties": false
}
```

Example (admin): Results to the SIS

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `integ.export_report`

Export a tab of the school’s reports (its kept snapshot when there is one) as CSV, or as rows ready for a spreadsheet (format sheet: noema.sheet.v1, turned into XLSX by a screen): numbers past the minimum group only, no learner named. Audited; a receipt keeps what was asked, its rows and a sha-256 of the content, never the content. Who may read the report.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/export-report` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `ReportExportRequested` |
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
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "termId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    },
    "report": {
      "enum": [
        "attendance",
        "results",
        "homework",
        "exams",
        "workload",
        "programme_learning"
      ]
    },
    "format": {
      "enum": [
        "csv",
        "sheet"
      ]
    }
  },
  "required": [
    "tenantId",
    "report",
    "termId",
    "format"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "receipt": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xp_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "report_csv",
            "report_sheet",
            "oneroster_results",
            "xapi",
            "qa_pack"
          ]
        },
        "params": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          }
        },
        "snapshotId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
        },
        "rows": {
          "type": "integer",
          "minimum": 0
        },
        "sha256": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "requestedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "requestedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "kind",
        "params",
        "snapshotId",
        "rows",
        "sha256",
        "requestedBy",
        "requestedAt"
      ],
      "additionalProperties": false
    },
    "same": {
      "type": "boolean"
    },
    "content": {
      "type": "string"
    },
    "sheet": {
      "type": "object",
      "description": "noema.sheet.v1: typed columns and rows per sheet, ready for an XLSX file"
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 60
          },
          "content": {
            "type": "string"
          },
          "mediaType": {
            "enum": [
              "text/csv",
              "application/json"
            ]
          }
        },
        "required": [
          "name",
          "content"
        ],
        "additionalProperties": false
      }
    },
    "mediaType": {
      "enum": [
        "text/csv",
        "application/json"
      ]
    }
  },
  "required": [
    "receipt"
  ],
  "additionalProperties": false
}
```

Example (admin): Attendance as CSV

```json
{"tenantId":"tn_abc123","report":"attendance","termId":"cp_term0001","format":"csv"}
```

## `integ.export_xapi`

Export a class’s learning over a term of the school’s calendar as xAPI statements (JSON), made as the school’s learning record store sends them: its actor (a pseudonym per school, or the learner’s id in the roster: a learner without one is left out and counted), the kinds of statement it chose, no learner whose erasure is under way and, on the basis of consent, only learners who gave it; no name or e-mail. Audited, with a receipt (rows, sha-256), never the content; integ.get_export makes it again. A manager, a person; needs the switches report_exports and lrs and a connected LRS.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/export-xapi` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `XapiExportRequested` |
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
    "termId": {
      "type": "string",
      "pattern": "^cp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "termId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "receipt": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xp_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "report_csv",
            "report_sheet",
            "oneroster_results",
            "xapi",
            "qa_pack"
          ]
        },
        "params": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          }
        },
        "snapshotId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
        },
        "rows": {
          "type": "integer",
          "minimum": 0
        },
        "sha256": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "requestedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "requestedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "kind",
        "params",
        "snapshotId",
        "rows",
        "sha256",
        "requestedBy",
        "requestedAt"
      ],
      "additionalProperties": false
    },
    "content": {
      "type": "string"
    },
    "mediaType": {
      "enum": [
        "application/json"
      ]
    },
    "statements": {
      "type": "integer",
      "minimum": 0
    },
    "withoutRosterId": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "receipt",
    "content",
    "mediaType",
    "statements",
    "withoutRosterId"
  ],
  "additionalProperties": false
}
```

Example (admin): A class’s term as xAPI

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","termId":"cp_term0001"}
```

## `integ.get_export`

An export by its receipt, worked out again from what it was made of (same: whether it came out identical to the hash on the receipt). Audited, as the export was. Who made it, or a manager — and only while they may still read its source.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/get-export` |
| MCP | — |
| Scopes | `integ:read` |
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
    "exportId": {
      "type": "string",
      "pattern": "^xp_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "exportId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "receipt": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^xp_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "report_csv",
            "report_sheet",
            "oneroster_results",
            "xapi",
            "qa_pack"
          ]
        },
        "params": {
          "type": "object",
          "additionalProperties": {
            "type": "string"
          }
        },
        "snapshotId": {
          "type": [
            "string",
            "null"
          ],
          "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
        },
        "rows": {
          "type": "integer",
          "minimum": 0
        },
        "sha256": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "requestedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "requestedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "kind",
        "params",
        "snapshotId",
        "rows",
        "sha256",
        "requestedBy",
        "requestedAt"
      ],
      "additionalProperties": false
    },
    "same": {
      "type": "boolean"
    },
    "content": {
      "type": "string"
    },
    "sheet": {
      "type": "object",
      "description": "noema.sheet.v1: typed columns and rows per sheet, ready for an XLSX file"
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "maxLength": 60
          },
          "content": {
            "type": "string"
          },
          "mediaType": {
            "enum": [
              "text/csv",
              "application/json"
            ]
          }
        },
        "required": [
          "name",
          "content"
        ],
        "additionalProperties": false
      }
    },
    "mediaType": {
      "enum": [
        "text/csv",
        "application/json"
      ]
    }
  },
  "required": [
    "receipt"
  ],
  "additionalProperties": false
}
```

Example (admin): Again

```json
{"tenantId":"tn_abc123","exportId":"xp_abc12345"}
```

## `integ.get_feed_url`

The signed-in person’s calendar feed in a tenant: whether it is connected, its address (url, webcalUrl) to subscribe to, what it holds and when a calendar app last fetched it (null: not set up in one yet). state none: never made; disconnected; key_changed: the server’s key changed and the address no longer works (integ.connect_calendar makes a new one).

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/get-feed-url` |
| MCP | — |
| Scopes | `integ:read` |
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "state": {
      "enum": [
        "none",
        "connected",
        "disconnected",
        "key_changed"
      ]
    },
    "feedId": {
      "type": "string",
      "pattern": "^cf_[A-Za-z0-9_-]{6,64}$"
    },
    "url": {
      "type": "string",
      "pattern": "^https?://\\S+\\.ics$"
    },
    "webcalUrl": {
      "type": "string",
      "pattern": "^webcal://\\S+\\.ics$"
    },
    "kinds": {
      "type": "array",
      "items": {
        "enum": [
          "lessons",
          "syllabus",
          "releases",
          "assignments",
          "school_calendar",
          "exams",
          "office_hours"
        ]
      },
      "minItems": 1,
      "maxItems": 7
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lastReadAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "disconnectedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): My calendar address

```json
{"tenantId":"tn_abc123"}
```

## `integ.get_import_report`

A run’s report: its state, counts, the lines that could not be read, and a page of its changes (each with the fields that change, from → to). An owner or admin.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/get-import-report` |
| MCP | `noema_integ_get_import_report` |
| Scopes | `integ:read` |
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
    "runId": {
      "type": "string",
      "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
    },
    "offset": {
      "type": "integer",
      "minimum": 0
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    }
  },
  "required": [
    "tenantId",
    "runId"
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
      "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "trigger": {
      "enum": [
        "upload",
        "sync",
        "scim"
      ]
    },
    "status": {
      "enum": [
        "previewed",
        "held",
        "applied",
        "discarded",
        "failed"
      ]
    },
    "digest": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "counts": {
      "type": "object",
      "properties": {
        "add": {
          "type": "integer",
          "minimum": 0
        },
        "update": {
          "type": "integer",
          "minimum": 0
        },
        "remove": {
          "type": "integer",
          "minimum": 0
        },
        "restore": {
          "type": "integer",
          "minimum": 0
        },
        "held": {
          "type": "integer",
          "minimum": 0
        },
        "unchanged": {
          "type": "integer",
          "minimum": 0
        },
        "problems": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "add",
        "update",
        "remove",
        "restore",
        "held",
        "unchanged",
        "problems"
      ],
      "additionalProperties": false
    },
    "problems": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "string"
          },
          "code": {
            "type": "string"
          },
          "field": {
            "type": "string"
          }
        },
        "required": [
          "at",
          "code"
        ],
        "additionalProperties": false
      }
    },
    "heldFor": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "appliedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "person",
              "class",
              "enrolment",
              "guardian"
            ]
          },
          "action": {
            "enum": [
              "add",
              "update",
              "remove",
              "restore",
              "held"
            ]
          },
          "externalId": {
            "type": "string"
          },
          "internalId": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "fields": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "object",
              "properties": {
                "from": {
                  "type": [
                    "string",
                    "null"
                  ]
                },
                "to": {
                  "type": [
                    "string",
                    "null"
                  ]
                }
              },
              "additionalProperties": false
            }
          }
        },
        "required": [
          "kind",
          "action",
          "externalId",
          "label"
        ],
        "additionalProperties": false
      }
    },
    "nextOffset": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "id",
    "tenantId",
    "sourceId",
    "trigger",
    "status",
    "digest",
    "counts",
    "problems",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): What did last night’s sync do?

```json
{"tenantId":"tn_abc123","runId":"rrun_abc123"}
```

## `integ.get_lrs_status`

The school’s learning record store as its card shows it (a manager): whether one is connected, its settings without the secret (the first characters of the key only), sending or paused, the last statements accepted and the last failure, and the counts of the last 30 days (waiting, sent, failed, cancelled).

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/get-lrs-status` |
| MCP | — |
| Scopes | `integ:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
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
    "configured": {
      "type": "boolean"
    },
    "config": {
      "type": "object",
      "properties": {
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "endpoint": {
          "type": "string",
          "maxLength": 500
        },
        "version": {
          "enum": [
            "1.0.3",
            "2.0.0"
          ]
        },
        "actor": {
          "enum": [
            "pseudonym",
            "roster_id"
          ]
        },
        "homePage": {
          "type": "string",
          "maxLength": 200
        },
        "kinds": {
          "type": "array",
          "items": {
            "enum": [
              "submitted",
              "attended",
              "scored"
            ]
          },
          "maxItems": 3
        },
        "basis": {
          "enum": [
            "school",
            "consent"
          ]
        },
        "status": {
          "enum": [
            "active",
            "paused"
          ]
        },
        "keyHint": {
          "type": "string",
          "maxLength": 8
        },
        "updatedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "lastSentAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "lastError": {
          "type": "string",
          "maxLength": 200
        },
        "lastErrorAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "tenantId",
        "endpoint",
        "version",
        "actor",
        "homePage",
        "kinds",
        "basis",
        "status",
        "keyHint",
        "updatedBy",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    },
    "counts": {
      "type": "object",
      "properties": {
        "pending": {
          "type": "integer",
          "minimum": 0
        },
        "sent": {
          "type": "integer",
          "minimum": 0
        },
        "failed": {
          "type": "integer",
          "minimum": 0
        },
        "cancelled": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "pending",
        "sent",
        "failed",
        "cancelled"
      ],
      "additionalProperties": false
    },
    "since": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "configured",
    "counts",
    "since",
    "at"
  ],
  "additionalProperties": false
}
```

Example (admin): The LRS card

```json
{"tenantId":"tn_abc123"}
```

## `integ.get_sync_status`

Every roster source of the school: its kind, whether it keeps in sync and when next, its last sync and run, a failure if the last one failed, and the runs that wait for a person (previews, and syncs held because they would remove too much). An owner or admin.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/get-sync-status` |
| MCP | `noema_integ_get_sync_status` |
| Scopes | `integ:read` |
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "sources": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "csv",
              "oneroster_csv",
              "oneroster_rest",
              "google_classroom",
              "ms_sds",
              "scim"
            ]
          },
          "name": {
            "type": "string"
          },
          "status": {
            "enum": [
              "active",
              "paused"
            ]
          },
          "baseUrl": {
            "type": "string"
          },
          "tokenUrl": {
            "type": "string"
          },
          "clientId": {
            "type": "string"
          },
          "directoryTenant": {
            "type": "string"
          },
          "domain": {
            "type": "string"
          },
          "connectionId": {
            "type": "string"
          },
          "secretKept": {
            "type": "boolean"
          },
          "parentUnitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "everyHours": {
            "type": "integer"
          },
          "autoApply": {
            "type": "boolean"
          },
          "lastSyncAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "lastTriedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "nextSyncAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "lastError": {
            "type": "string"
          },
          "pausedBy": {
            "type": "string",
            "enum": [
              "manager",
              "failures"
            ]
          },
          "failures": {
            "type": "integer",
            "minimum": 0
          },
          "lastRun": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
              },
              "tenantId": {
                "type": "string",
                "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
              },
              "sourceId": {
                "type": "string",
                "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
              },
              "trigger": {
                "enum": [
                  "upload",
                  "sync",
                  "scim"
                ]
              },
              "status": {
                "enum": [
                  "previewed",
                  "held",
                  "applied",
                  "discarded",
                  "failed"
                ]
              },
              "digest": {
                "type": "string",
                "pattern": "^[0-9a-f]{64}$"
              },
              "counts": {
                "type": "object",
                "properties": {
                  "add": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "update": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "remove": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "restore": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "held": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "unchanged": {
                    "type": "integer",
                    "minimum": 0
                  },
                  "problems": {
                    "type": "integer",
                    "minimum": 0
                  }
                },
                "required": [
                  "add",
                  "update",
                  "remove",
                  "restore",
                  "held",
                  "unchanged",
                  "problems"
                ],
                "additionalProperties": false
              },
              "problems": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "at": {
                      "type": "string"
                    },
                    "code": {
                      "type": "string"
                    },
                    "field": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "at",
                    "code"
                  ],
                  "additionalProperties": false
                }
              },
              "heldFor": {
                "type": "string"
              },
              "createdAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "appliedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "expiresAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "changes": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "kind": {
                      "enum": [
                        "person",
                        "class",
                        "enrolment",
                        "guardian"
                      ]
                    },
                    "action": {
                      "enum": [
                        "add",
                        "update",
                        "remove",
                        "restore",
                        "held"
                      ]
                    },
                    "externalId": {
                      "type": "string"
                    },
                    "internalId": {
                      "type": "string"
                    },
                    "label": {
                      "type": "string"
                    },
                    "fields": {
                      "type": "object",
                      "properties": {},
                      "additionalProperties": {
                        "type": "object",
                        "properties": {
                          "from": {
                            "type": [
                              "string",
                              "null"
                            ]
                          },
                          "to": {
                            "type": [
                              "string",
                              "null"
                            ]
                          }
                        },
                        "additionalProperties": false
                      }
                    }
                  },
                  "required": [
                    "kind",
                    "action",
                    "externalId",
                    "label"
                  ],
                  "additionalProperties": false
                }
              },
              "nextOffset": {
                "type": "integer",
                "minimum": 0
              }
            },
            "required": [
              "id",
              "tenantId",
              "sourceId",
              "trigger",
              "status",
              "digest",
              "counts",
              "problems",
              "createdAt"
            ],
            "additionalProperties": false
          },
          "waiting": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
                },
                "tenantId": {
                  "type": "string",
                  "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
                },
                "sourceId": {
                  "type": "string",
                  "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
                },
                "trigger": {
                  "enum": [
                    "upload",
                    "sync",
                    "scim"
                  ]
                },
                "status": {
                  "enum": [
                    "previewed",
                    "held",
                    "applied",
                    "discarded",
                    "failed"
                  ]
                },
                "digest": {
                  "type": "string",
                  "pattern": "^[0-9a-f]{64}$"
                },
                "counts": {
                  "type": "object",
                  "properties": {
                    "add": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "update": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "remove": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "restore": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "held": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "unchanged": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "problems": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "add",
                    "update",
                    "remove",
                    "restore",
                    "held",
                    "unchanged",
                    "problems"
                  ],
                  "additionalProperties": false
                },
                "problems": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "at": {
                        "type": "string"
                      },
                      "code": {
                        "type": "string"
                      },
                      "field": {
                        "type": "string"
                      }
                    },
                    "required": [
                      "at",
                      "code"
                    ],
                    "additionalProperties": false
                  }
                },
                "heldFor": {
                  "type": "string"
                },
                "createdAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "appliedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "expiresAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "changes": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "kind": {
                        "enum": [
                          "person",
                          "class",
                          "enrolment",
                          "guardian"
                        ]
                      },
                      "action": {
                        "enum": [
                          "add",
                          "update",
                          "remove",
                          "restore",
                          "held"
                        ]
                      },
                      "externalId": {
                        "type": "string"
                      },
                      "internalId": {
                        "type": "string"
                      },
                      "label": {
                        "type": "string"
                      },
                      "fields": {
                        "type": "object",
                        "properties": {},
                        "additionalProperties": {
                          "type": "object",
                          "properties": {
                            "from": {
                              "type": [
                                "string",
                                "null"
                              ]
                            },
                            "to": {
                              "type": [
                                "string",
                                "null"
                              ]
                            }
                          },
                          "additionalProperties": false
                        }
                      }
                    },
                    "required": [
                      "kind",
                      "action",
                      "externalId",
                      "label"
                    ],
                    "additionalProperties": false
                  }
                },
                "nextOffset": {
                  "type": "integer",
                  "minimum": 0
                }
              },
              "required": [
                "id",
                "tenantId",
                "sourceId",
                "trigger",
                "status",
                "digest",
                "counts",
                "problems",
                "createdAt"
              ],
              "additionalProperties": false
            }
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "id",
          "tenantId",
          "kind",
          "name",
          "status",
          "secretKept",
          "autoApply",
          "revision"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "sources"
  ],
  "additionalProperties": false
}
```

Example (admin): Are our sources in sync?

```json
{"tenantId":"tn_abc123"}
```

## `integ.list_exports`

The receipts of exports: one’s own; a manager’s, everyone’s. Newest first.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/list-exports` |
| MCP | — |
| Scopes | `integ:read` |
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
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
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
    "exports": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^xp_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "report_csv",
              "report_sheet",
              "oneroster_results",
              "xapi",
              "qa_pack"
            ]
          },
          "params": {
            "type": "object",
            "additionalProperties": {
              "type": "string"
            }
          },
          "snapshotId": {
            "type": [
              "string",
              "null"
            ],
            "pattern": "^sn_[A-Za-z0-9_-]{6,64}$"
          },
          "rows": {
            "type": "integer",
            "minimum": 0
          },
          "sha256": {
            "type": "string",
            "pattern": "^[0-9a-f]{64}$"
          },
          "requestedBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "requestedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "kind",
          "params",
          "snapshotId",
          "rows",
          "sha256",
          "requestedBy",
          "requestedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "exports"
  ],
  "additionalProperties": false
}
```

Example (admin): Our exports

```json
{"tenantId":"tn_abc123"}
```

## `integ.list_lrs_statements`

The record of what was sent to the school’s learning record store, newest first (a manager): each statement’s id, kind, activity, status, tries, the LRS’s last answer and when it went — never the learner’s name.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/list-lrs-statements` |
| MCP | — |
| Scopes | `integ:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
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
    "status": {
      "enum": [
        "pending",
        "sending",
        "sent",
        "failed",
        "cancelled"
      ]
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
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
    "statements": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
          },
          "kind": {
            "enum": [
              "submitted",
              "attended",
              "scored"
            ]
          },
          "object": {
            "enum": [
              "assignment",
              "lesson",
              "grade"
            ]
          },
          "objectId": {
            "type": "string",
            "maxLength": 200
          },
          "status": {
            "enum": [
              "pending",
              "sending",
              "sent",
              "failed",
              "cancelled"
            ]
          },
          "attempts": {
            "type": "integer",
            "minimum": 0
          },
          "occurredAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "dueAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "sentAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "lastStatus": {
            "type": "integer"
          },
          "lastError": {
            "type": "string",
            "maxLength": 200
          }
        },
        "required": [
          "id",
          "kind",
          "object",
          "objectId",
          "status",
          "attempts",
          "occurredAt",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "statements"
  ],
  "additionalProperties": false
}
```

Example (admin): What failed

```json
{"tenantId":"tn_abc123","status":"failed"}
```

## `integ.list_lti_platforms`

The learning platforms the tenant registered, each with its deployments, what its administrator types in for the tool, and how it is doing: people who launched in the last 7 days and the last launch, linked courses (with a gradebook and with a class-list service, and those whose class list follows the platform, with the last sync and its error), deep-linking requests answered in the last day, gradebook columns, and the grades sent, waiting (the oldest) and failed. A tenant’s owner or admin.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/list-lti-platforms` |
| MCP | — |
| Scopes | `integ:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "keysReady": {
      "type": "boolean"
    },
    "tool": {
      "type": "object",
      "properties": {
        "loginUrl": {
          "type": "string"
        },
        "launchUrl": {
          "type": "string"
        },
        "deepLinkUrl": {
          "type": "string"
        },
        "jwksUrl": {
          "type": "string"
        },
        "redirectUris": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "keysReady": {
          "type": "boolean"
        }
      },
      "required": [
        "loginUrl",
        "launchUrl",
        "deepLinkUrl",
        "jwksUrl",
        "redirectUris",
        "keysReady"
      ],
      "additionalProperties": false
    },
    "platforms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "platformId": {
            "type": "string",
            "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "issuer": {
            "type": "string"
          },
          "clientId": {
            "type": "string"
          },
          "authLoginUrl": {
            "type": "string"
          },
          "authTokenUrl": {
            "type": "string"
          },
          "jwksUrl": {
            "type": "string"
          },
          "tokenAudience": {
            "type": "string"
          },
          "deploymentIds": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "status": {
            "enum": [
              "active",
              "disabled"
            ]
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "tool": {
            "type": "object",
            "properties": {
              "loginUrl": {
                "type": "string"
              },
              "launchUrl": {
                "type": "string"
              },
              "deepLinkUrl": {
                "type": "string"
              },
              "jwksUrl": {
                "type": "string"
              },
              "redirectUris": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "keysReady": {
                "type": "boolean"
              }
            },
            "required": [
              "loginUrl",
              "launchUrl",
              "deepLinkUrl",
              "jwksUrl",
              "redirectUris",
              "keysReady"
            ],
            "additionalProperties": false
          },
          "registrarActive": {
            "type": "boolean"
          },
          "health": {
            "type": "object",
            "properties": {
              "people": {
                "type": "integer",
                "minimum": 0
              },
              "lastLaunchAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "courses": {
                "type": "integer",
                "minimum": 0
              },
              "gradeCourses": {
                "type": "integer",
                "minimum": 0
              },
              "rosterCourses": {
                "type": "integer",
                "minimum": 0
              },
              "rosterSyncing": {
                "type": "integer",
                "minimum": 0
              },
              "lastRosterAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "lastRosterError": {
                "type": "string",
                "maxLength": 80
              },
              "picks": {
                "type": "integer",
                "minimum": 0
              },
              "lineItems": {
                "type": "integer",
                "minimum": 0
              },
              "pending": {
                "type": "integer",
                "minimum": 0
              },
              "failed": {
                "type": "integer",
                "minimum": 0
              },
              "sent": {
                "type": "integer",
                "minimum": 0
              },
              "oldestPendingAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "lastSentAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "gradeClasses": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "classId": {
                      "type": "string",
                      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
                    },
                    "title": {
                      "type": "string",
                      "maxLength": 200
                    },
                    "failed": {
                      "type": "integer",
                      "minimum": 0
                    },
                    "pending": {
                      "type": "integer",
                      "minimum": 0
                    }
                  },
                  "required": [
                    "classId",
                    "title",
                    "failed",
                    "pending"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "people",
              "courses",
              "gradeCourses",
              "rosterCourses",
              "rosterSyncing",
              "picks",
              "lineItems",
              "pending",
              "failed",
              "sent",
              "gradeClasses"
            ],
            "additionalProperties": false
          }
        },
        "required": [
          "platformId",
          "tenantId",
          "issuer",
          "clientId",
          "deploymentIds",
          "status",
          "revision",
          "tool",
          "registrarActive",
          "health"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "keysReady",
    "tool",
    "platforms"
  ],
  "additionalProperties": false
}
```

Example (admin): Is Moodle working?

```json
{"tenantId":"tn_abc123"}
```

## `integ.lti_apply_members`

Bring a class’s list in line with its learning platform course (LTI NRPS): members active there who launched once join with the role the platform gives them; people linked to the platform whom it lists as inactive or deleted, or no more, leave (their enrolment ends with its history; people added here are never touched); members who have not launched yet wait for their first launch. dryRun: the plan only, nothing changes; its planDigest fingerprints the joins and leaves. kept: those in both, who stay. expectedPlan: apply only that plan — when the platform’s list has moved since the preview nothing changes and the refusal plan_changed carries the new digest (preview again). Each sync is kept in the course’s log. A teacher of the class or a manager; it acts as the manager the platform’s launches act for.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/lti-apply-members` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LtiRosterSynced` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "dryRun": {
      "type": "boolean"
    },
    "expectedPlan": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "status": {
      "enum": [
        "preview",
        "applied"
      ]
    },
    "joined": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "role": {
            "enum": [
              "teacher",
              "learner"
            ]
          }
        },
        "required": [
          "personId",
          "role"
        ],
        "additionalProperties": false
      }
    },
    "left": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "role": {
            "enum": [
              "teacher",
              "learner"
            ]
          }
        },
        "required": [
          "personId",
          "role"
        ],
        "additionalProperties": false
      }
    },
    "kept": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "role": {
            "enum": [
              "teacher",
              "learner"
            ]
          }
        },
        "required": [
          "personId",
          "role"
        ],
        "additionalProperties": false
      }
    },
    "same": {
      "type": "integer",
      "minimum": 0
    },
    "waiting": {
      "type": "integer",
      "minimum": 0
    },
    "complete": {
      "type": "boolean"
    },
    "planDigest": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "status",
    "joined",
    "left",
    "kept",
    "same",
    "waiting",
    "complete",
    "planDigest"
  ],
  "additionalProperties": false
}
```

Example (teacher): What would change

```json
{"tenantId":"tn_abc123","classId":"cl_maths01","dryRun":true}
```

## `integ.lti_class_status`

What a class’s link to a learning platform course carries: whether it is linked (and to which platform and course), its gradebook and class-list services, whether its class list follows the platform and the log of its last syncs, its gradebook columns, and the latest grade sent of each learner for each column (sent, waiting with its next try, or failed with what the platform answered). A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/lti-class-status` |
| MCP | — |
| Scopes | `integ:read` |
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "linked": {
      "type": "boolean"
    },
    "platformId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "issuer": {
      "type": "string"
    },
    "contextId": {
      "type": "string",
      "pattern": "^[\\x21-\\x7e]{1,255}$"
    },
    "grades": {
      "type": "boolean"
    },
    "roster": {
      "type": "boolean"
    },
    "rosterSync": {
      "type": "boolean"
    },
    "rosterLog": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "trigger": {
            "enum": [
              "manual",
              "auto",
              "launch"
            ]
          },
          "joined": {
            "type": "integer",
            "minimum": 0
          },
          "left": {
            "type": "integer",
            "minimum": 0
          },
          "same": {
            "type": "integer",
            "minimum": 0
          },
          "waiting": {
            "type": "integer",
            "minimum": 0
          },
          "error": {
            "type": "string"
          }
        },
        "required": [
          "at",
          "trigger",
          "joined",
          "left",
          "same",
          "waiting"
        ],
        "additionalProperties": false
      }
    },
    "lineItems": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "lineItemId": {
            "type": "string",
            "pattern": "^lli_[A-Za-z0-9_-]{6,64}$"
          },
          "assignmentId": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
          },
          "label": {
            "type": "string"
          },
          "scoreMaximum": {
            "type": "integer",
            "minimum": 1
          },
          "made": {
            "type": "boolean"
          }
        },
        "required": [
          "lineItemId",
          "assignmentId",
          "label",
          "scoreMaximum",
          "made"
        ],
        "additionalProperties": false
      }
    },
    "scores": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "assignmentId": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
          },
          "status": {
            "enum": [
              "pending",
              "sending",
              "sent",
              "failed"
            ]
          },
          "score": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "attempts": {
            "type": "integer",
            "minimum": 0
          },
          "nextAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "httpStatus": {
            "type": "integer"
          },
          "error": {
            "type": "string"
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "learnerId",
          "assignmentId",
          "status",
          "score",
          "attempts",
          "updatedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tenantId",
    "classId",
    "linked"
  ],
  "additionalProperties": false
}
```

Example (teacher): Grades on their way to Moodle

```json
{"tenantId":"tn_abc123","classId":"cl_maths01"}
```

## `integ.lti_deep_link`

Answer a teacher’s deep-linking request from a learning platform with what to place in the course: the class itself, or assignments of it (each may ask the platform for a gradebook column, scoreMaximum points). The answer is the response signed with the tool’s key (jwt) and the platform’s return URL it is posted to (returnUrl; formUrl posts it for the app). Once per request, within an hour.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/lti-deep-link` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LtiDeepLinkCreated` |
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
    "launchId": {
      "type": "string",
      "pattern": "^ll_[A-Za-z0-9_-]{6,64}$"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "class",
              "assignment"
            ]
          },
          "assignmentId": {
            "type": "string",
            "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "pattern": "\\S"
          },
          "lineItem": {
            "type": "boolean"
          },
          "scoreMaximum": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100000
          },
          "newTab": {
            "type": "boolean"
          }
        },
        "required": [
          "kind"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 20
    }
  },
  "required": [
    "tenantId",
    "launchId",
    "items"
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
    "launchId": {
      "type": "string",
      "pattern": "^ll_[A-Za-z0-9_-]{6,64}$"
    },
    "returnUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https?://\\S+$"
    },
    "formUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https?://\\S+$"
    },
    "jwt": {
      "type": "string"
    },
    "items": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "launchId",
    "returnUrl",
    "formUrl",
    "jwt",
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): Link the essay

```json
{"tenantId":"tn_abc123","launchId":"ll_abcdef12","items":[{"kind":"assignment","assignmentId":"as_essay01","lineItem":true}]}
```

## `integ.lti_launch`

Take a launch from a learning platform, as the person it signed in (the launch page of /lti/v1/launch gives its launchId with their session): they join the class linked to the platform’s course (made the first time) with the role the platform gives them (teacher or learner, never a manager), the course’s grade and roster services are noted, and the answer says where to go — the class, one of its assignments, or, for a teacher’s deep-linking request, the choice of what to link (integ.lti_deep_link). A launch is taken once, within 10 minutes.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/lti-launch` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LtiLaunched` |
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
    "launchId": {
      "type": "string",
      "pattern": "^ll_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "launchId"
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
    "launchId": {
      "type": "string",
      "pattern": "^ll_[A-Za-z0-9_-]{6,64}$"
    },
    "messageType": {
      "enum": [
        "LtiResourceLinkRequest",
        "LtiDeepLinkingRequest"
      ]
    },
    "role": {
      "enum": [
        "teacher",
        "learner"
      ]
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "target": {
      "type": "object",
      "properties": {
        "kind": {
          "enum": [
            "class",
            "assignment",
            "home"
          ]
        },
        "classId": {
          "type": "string",
          "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
        },
        "assignmentId": {
          "type": "string",
          "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
        }
      },
      "required": [
        "kind"
      ],
      "additionalProperties": false
    },
    "firstTime": {
      "type": "boolean"
    },
    "presentation": {
      "enum": [
        "window",
        "iframe"
      ]
    },
    "deepLinking": {
      "type": "object",
      "properties": {
        "acceptTypes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "acceptMultiple": {
          "type": "boolean"
        },
        "deadline": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "acceptTypes",
        "acceptMultiple",
        "deadline"
      ],
      "additionalProperties": false
    },
    "returnUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https?://\\S+$"
    },
    "issuer": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https?://\\S+$"
    },
    "gradesBack": {
      "type": "boolean"
    },
    "shared": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "pattern": "\\S"
        },
        "email": {
          "type": "string",
          "minLength": 1,
          "maxLength": 320,
          "pattern": "\\S"
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "tenantId",
    "launchId",
    "messageType",
    "role",
    "target",
    "firstTime",
    "presentation",
    "issuer",
    "gradesBack"
  ],
  "additionalProperties": false
}
```

Example (learner): Opened from the LMS

```json
{"tenantId":"tn_abc123","launchId":"ll_abcdef12"}
```

## `integ.lti_members`

Who the learning platform says is in the course linked to a class (LTI NRPS): each member’s platform id, roles mapped to teacher or learner (none: a mentor such as a parent, a content developer or an administrator of the course, who has no place in the class), their status there, and whether they are linked to someone here (personId) and enrolled in the class. Names and addresses stay on the platform. A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/integ/lti-members` |
| MCP | — |
| Scopes | `integ:read` |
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "platformId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "contextId": {
      "type": "string",
      "pattern": "^[\\x21-\\x7e]{1,255}$"
    },
    "members": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "userId": {
            "type": "string"
          },
          "role": {
            "enum": [
              "teacher",
              "learner",
              "none"
            ]
          },
          "status": {
            "enum": [
              "Active",
              "Inactive",
              "Deleted"
            ]
          },
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "enrolled": {
            "type": "boolean"
          }
        },
        "required": [
          "userId",
          "role",
          "status",
          "enrolled"
        ],
        "additionalProperties": false
      }
    },
    "complete": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "platformId",
    "contextId",
    "members",
    "complete"
  ],
  "additionalProperties": false
}
```

Example (teacher): Who is in the Moodle course

```json
{"tenantId":"tn_abc123","classId":"cl_maths01"}
```

## `integ.lti_post_score`

Send an assignment’s released grades to the learning platform’s gradebook (LTI AGS scores): for each learner of the class who came from the platform (or those named), their latest grade of the assignment in the gradebook goes out; the platform’s column is the one deep linking made, or one made for it. The worker sends them and tries again when the platform does not answer. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/lti-post-score` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `ScorePosted` |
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
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 1000
    }
  },
  "required": [
    "tenantId",
    "classId",
    "assignmentId"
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "assignmentId": {
      "type": "string",
      "pattern": "^as_[A-Za-z0-9_-]{6,64}$"
    },
    "lineItemId": {
      "type": "string",
      "pattern": "^lli_[A-Za-z0-9_-]{6,64}$"
    },
    "queued": {
      "type": "integer",
      "minimum": 0
    },
    "skipped": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "classId",
    "assignmentId",
    "lineItemId",
    "queued",
    "skipped"
  ],
  "additionalProperties": false
}
```

Example (teacher): Grades of the essay to Moodle

```json
{"tenantId":"tn_abc123","classId":"cl_maths01","assignmentId":"as_essay01"}
```

## `integ.preview_roster_import`

See what an import would change before it does: read the source (a CSV given here, OneRoster CSV files given here, or a remote source read now), compare it with what this source brought before (the ExternalIdMap), and keep the plan as a run — people, classes, enrolments and guardians to add, update, remove or bring back, the lines that could not be read, and the plan’s digest. Nothing changes until integ.apply_roster_import. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/preview-roster-import` |
| MCP | `noema_integ_preview_roster_import` |
| Scopes | `integ:write` |
| Emits | `RosterPreviewed` |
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
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "csv": {
      "type": "string",
      "maxLength": 8388608
    },
    "files": {
      "type": "object",
      "properties": {},
      "additionalProperties": {
        "type": "string",
        "maxLength": 8388608
      }
    }
  },
  "required": [
    "tenantId",
    "sourceId"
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
      "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "trigger": {
      "enum": [
        "upload",
        "sync",
        "scim"
      ]
    },
    "status": {
      "enum": [
        "previewed",
        "held",
        "applied",
        "discarded",
        "failed"
      ]
    },
    "digest": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "counts": {
      "type": "object",
      "properties": {
        "add": {
          "type": "integer",
          "minimum": 0
        },
        "update": {
          "type": "integer",
          "minimum": 0
        },
        "remove": {
          "type": "integer",
          "minimum": 0
        },
        "restore": {
          "type": "integer",
          "minimum": 0
        },
        "held": {
          "type": "integer",
          "minimum": 0
        },
        "unchanged": {
          "type": "integer",
          "minimum": 0
        },
        "problems": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "add",
        "update",
        "remove",
        "restore",
        "held",
        "unchanged",
        "problems"
      ],
      "additionalProperties": false
    },
    "problems": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "string"
          },
          "code": {
            "type": "string"
          },
          "field": {
            "type": "string"
          }
        },
        "required": [
          "at",
          "code"
        ],
        "additionalProperties": false
      }
    },
    "heldFor": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "appliedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "person",
              "class",
              "enrolment",
              "guardian"
            ]
          },
          "action": {
            "enum": [
              "add",
              "update",
              "remove",
              "restore",
              "held"
            ]
          },
          "externalId": {
            "type": "string"
          },
          "internalId": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "fields": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "object",
              "properties": {
                "from": {
                  "type": [
                    "string",
                    "null"
                  ]
                },
                "to": {
                  "type": [
                    "string",
                    "null"
                  ]
                }
              },
              "additionalProperties": false
            }
          }
        },
        "required": [
          "kind",
          "action",
          "externalId",
          "label"
        ],
        "additionalProperties": false
      }
    },
    "nextOffset": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "id",
    "tenantId",
    "sourceId",
    "trigger",
    "status",
    "digest",
    "counts",
    "problems",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): This year’s list from the office

```json
{"tenantId":"tn_abc123","sourceId":"rsrc_abc123","csv":"id,role,given_name,family_name,email,class_id,class\ns1,learner,Lena,K,,c1,1A\nt1,teacher,Maria,P,maria@lyceum.edu.gr,c1,1A"}
```

## `integ.readmit_roster_person`

Readmit a person the school took out (their data erased, or their membership ended by hand), whom a source still lists: their add shows as held in the import report, never carried out by itself. Give the source and the external id the report shows; the next import, sync or SCIM push of that source adds them like anyone new. readmitted false: the source holds no one by that id. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/readmit-roster-person` |
| MCP | `noema_integ_readmit_roster_person` |
| Scopes | `integ:write` |
| Emits | `RosterPersonReadmitted` |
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
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "externalId": {
      "type": "string",
      "pattern": "^[^\\s\\u0000-\\u001f|]{1,200}$"
    }
  },
  "required": [
    "tenantId",
    "sourceId",
    "externalId"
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
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "readmitted": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "sourceId",
    "readmitted"
  ],
  "additionalProperties": false
}
```

Example (admin): She is back at the school

```json
{"tenantId":"tn_abc123","sourceId":"rsrc_abc123","externalId":"s-1042"}
```

## `integ.register_lti_platform`

Register a learning platform (an LMS such as Moodle, Canvas, Blackboard or Brightspace) that launches Noema Academy as an LTI 1.3 tool, or change one: its issuer and our client id there, its OIDC authorisation endpoint, its OAuth 2.0 token endpoint, its JWKS and the deployment ids this tenant answers for. The answer gives what the platform’s administrator types in for the tool (login URL, launch and redirect URLs, the tool’s JWKS). Launches act for the owner who registers it last (people, classes and enrolments the launches make); a token’s address stands only for an account made by this tenant’s launches or by its own SSO, never for one with a password or another sign-in. The other owners are notified. disabled: no launch is taken, the links stay. A tenant’s owner (an admin who is no owner is refused: not_owner).

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/register-lti-platform` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LtiPlatformRegistered` |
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
    "platformId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "issuer": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    },
    "clientId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 255,
      "pattern": "\\S"
    },
    "authLoginUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https://\\S+$"
    },
    "authTokenUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https://\\S+$"
    },
    "jwksUrl": {
      "type": "string",
      "maxLength": 2000,
      "pattern": "^https://\\S+$"
    },
    "tokenAudience": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000,
      "pattern": "\\S"
    },
    "deploymentIds": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[\\x21-\\x7e]{1,255}$"
      },
      "minItems": 1,
      "maxItems": 50
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "issuer",
    "clientId",
    "authLoginUrl",
    "authTokenUrl",
    "jwksUrl",
    "deploymentIds"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "platformId": {
      "type": "string",
      "pattern": "^lp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "issuer": {
      "type": "string"
    },
    "clientId": {
      "type": "string"
    },
    "authLoginUrl": {
      "type": "string"
    },
    "authTokenUrl": {
      "type": "string"
    },
    "jwksUrl": {
      "type": "string"
    },
    "tokenAudience": {
      "type": "string"
    },
    "deploymentIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "tool": {
      "type": "object",
      "properties": {
        "loginUrl": {
          "type": "string"
        },
        "launchUrl": {
          "type": "string"
        },
        "deepLinkUrl": {
          "type": "string"
        },
        "jwksUrl": {
          "type": "string"
        },
        "redirectUris": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "keysReady": {
          "type": "boolean"
        }
      },
      "required": [
        "loginUrl",
        "launchUrl",
        "deepLinkUrl",
        "jwksUrl",
        "redirectUris",
        "keysReady"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "platformId",
    "tenantId",
    "issuer",
    "clientId",
    "deploymentIds",
    "status",
    "revision",
    "tool"
  ],
  "additionalProperties": false
}
```

Example (admin): The university’s Moodle

```json
{"tenantId":"tn_abc123","issuer":"https://moodle.uni.example","clientId":"Xy12abCD","authLoginUrl":"https://moodle.uni.example/mod/lti/auth.php","authTokenUrl":"https://moodle.uni.example/mod/lti/token.php","jwksUrl":"https://moodle.uni.example/mod/lti/certs.php","deploymentIds":["1"]}
```

## `integ.remove_lrs`

Disconnect the school’s learning record store (a manager): its address, credentials and pseudonym key are deleted and what waits is cancelled; the record of what was sent stays until its retention period ends.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/remove-lrs` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LrsRemoved` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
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
    "removed": {
      "type": "boolean"
    },
    "cancelled": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "removed",
    "cancelled"
  ],
  "additionalProperties": false
}
```

Example (admin): Disconnect the LRS

```json
{"tenantId":"tn_abc123"}
```

## `integ.retry_lrs_statements`

Put the statements that failed for good back in the send queue (a manager; with cancelled, also those cancelled), for example once the LRS’s credentials are fixed.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/retry-lrs-statements` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LrsStatementsRetried` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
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
    "cancelled": {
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
    "retried": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "retried"
  ],
  "additionalProperties": false
}
```

Example (admin): Try the failed ones again

```json
{"tenantId":"tn_abc123"}
```

## `integ.set_lrs_sending`

Stop sending to the school’s learning record store, or start again (a manager). Paused, nothing new is queued and nothing is sent; what waits goes once sending starts again.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/set-lrs-sending` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LrsSendingSet` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.stale_revision` |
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
    "sending": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "tenantId",
    "sending",
    "revision"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "config": {
      "type": "object",
      "properties": {
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "endpoint": {
          "type": "string",
          "maxLength": 500
        },
        "version": {
          "enum": [
            "1.0.3",
            "2.0.0"
          ]
        },
        "actor": {
          "enum": [
            "pseudonym",
            "roster_id"
          ]
        },
        "homePage": {
          "type": "string",
          "maxLength": 200
        },
        "kinds": {
          "type": "array",
          "items": {
            "enum": [
              "submitted",
              "attended",
              "scored"
            ]
          },
          "maxItems": 3
        },
        "basis": {
          "enum": [
            "school",
            "consent"
          ]
        },
        "status": {
          "enum": [
            "active",
            "paused"
          ]
        },
        "keyHint": {
          "type": "string",
          "maxLength": 8
        },
        "updatedBy": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "lastSentAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "lastError": {
          "type": "string",
          "maxLength": 200
        },
        "lastErrorAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "tenantId",
        "endpoint",
        "version",
        "actor",
        "homePage",
        "kinds",
        "basis",
        "status",
        "keyHint",
        "updatedBy",
        "updatedAt",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "config"
  ],
  "additionalProperties": false
}
```

Example (admin): Pause sending

```json
{"tenantId":"tn_abc123","sending":false,"revision":1}
```

## `integ.set_lti_roster_sync`

Let a class’s list follow its learning platform course by itself (on): the worker syncs it each night, and a launch into the course syncs it when its last sync is older than an hour; each sync is kept in the course’s log (integ.lti_class_status). off: only by hand (integ.lti_apply_members). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/set-lti-roster-sync` |
| MCP | — |
| Scopes | `integ:write` |
| Emits | `LtiRosterSyncSet` |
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
    "on": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "classId",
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "rosterSync": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "rosterSync"
  ],
  "additionalProperties": false
}
```

Example (teacher): Follow Moodle

```json
{"tenantId":"tn_abc123","classId":"cl_maths01","on":true}
```

## `integ.sync_oneroster`

Sync a OneRoster 1.2 source: over REST it is read now; as CSV the files of the SIS’s export are given here. Then as integ.sync_roster: applied by itself when the source allows it and the plan does not remove too much, else a run that waits for a person. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/sync-oneroster` |
| MCP | `noema_integ_sync_oneroster` |
| Scopes | `integ:write` |
| Emits | `OneRosterSynced` |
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
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "files": {
      "type": "object",
      "properties": {},
      "additionalProperties": {
        "type": "string",
        "maxLength": 8388608
      }
    }
  },
  "required": [
    "tenantId",
    "sourceId"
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
      "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "trigger": {
      "enum": [
        "upload",
        "sync",
        "scim"
      ]
    },
    "status": {
      "enum": [
        "previewed",
        "held",
        "applied",
        "discarded",
        "failed"
      ]
    },
    "digest": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "counts": {
      "type": "object",
      "properties": {
        "add": {
          "type": "integer",
          "minimum": 0
        },
        "update": {
          "type": "integer",
          "minimum": 0
        },
        "remove": {
          "type": "integer",
          "minimum": 0
        },
        "restore": {
          "type": "integer",
          "minimum": 0
        },
        "held": {
          "type": "integer",
          "minimum": 0
        },
        "unchanged": {
          "type": "integer",
          "minimum": 0
        },
        "problems": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "add",
        "update",
        "remove",
        "restore",
        "held",
        "unchanged",
        "problems"
      ],
      "additionalProperties": false
    },
    "problems": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "string"
          },
          "code": {
            "type": "string"
          },
          "field": {
            "type": "string"
          }
        },
        "required": [
          "at",
          "code"
        ],
        "additionalProperties": false
      }
    },
    "heldFor": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "appliedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "person",
              "class",
              "enrolment",
              "guardian"
            ]
          },
          "action": {
            "enum": [
              "add",
              "update",
              "remove",
              "restore",
              "held"
            ]
          },
          "externalId": {
            "type": "string"
          },
          "internalId": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "fields": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "object",
              "properties": {
                "from": {
                  "type": [
                    "string",
                    "null"
                  ]
                },
                "to": {
                  "type": [
                    "string",
                    "null"
                  ]
                }
              },
              "additionalProperties": false
            }
          }
        },
        "required": [
          "kind",
          "action",
          "externalId",
          "label"
        ],
        "additionalProperties": false
      }
    },
    "nextOffset": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "id",
    "tenantId",
    "sourceId",
    "trigger",
    "status",
    "digest",
    "counts",
    "problems",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Tonight’s OneRoster export

```json
{"tenantId":"tn_abc123","sourceId":"rsrc_abc123"}
```

## `integ.sync_roster`

Sync a remote source now (Google Classroom, Microsoft School Data Sync, OneRoster REST), as the worker does on its schedule: read it, plan, and apply by itself when the source allows it and the plan removes no more than a tenth of what it brought (at most 50); otherwise the run waits as a preview. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/integ/sync-roster` |
| MCP | `noema_integ_sync_roster` |
| Scopes | `integ:write` |
| Emits | `RosterSynced` |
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
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "sourceId"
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
      "pattern": "^rrun_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "sourceId": {
      "type": "string",
      "pattern": "^rsrc_[A-Za-z0-9_-]{6,64}$"
    },
    "trigger": {
      "enum": [
        "upload",
        "sync",
        "scim"
      ]
    },
    "status": {
      "enum": [
        "previewed",
        "held",
        "applied",
        "discarded",
        "failed"
      ]
    },
    "digest": {
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "counts": {
      "type": "object",
      "properties": {
        "add": {
          "type": "integer",
          "minimum": 0
        },
        "update": {
          "type": "integer",
          "minimum": 0
        },
        "remove": {
          "type": "integer",
          "minimum": 0
        },
        "restore": {
          "type": "integer",
          "minimum": 0
        },
        "held": {
          "type": "integer",
          "minimum": 0
        },
        "unchanged": {
          "type": "integer",
          "minimum": 0
        },
        "problems": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "add",
        "update",
        "remove",
        "restore",
        "held",
        "unchanged",
        "problems"
      ],
      "additionalProperties": false
    },
    "problems": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "string"
          },
          "code": {
            "type": "string"
          },
          "field": {
            "type": "string"
          }
        },
        "required": [
          "at",
          "code"
        ],
        "additionalProperties": false
      }
    },
    "heldFor": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "appliedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "person",
              "class",
              "enrolment",
              "guardian"
            ]
          },
          "action": {
            "enum": [
              "add",
              "update",
              "remove",
              "restore",
              "held"
            ]
          },
          "externalId": {
            "type": "string"
          },
          "internalId": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "fields": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "object",
              "properties": {
                "from": {
                  "type": [
                    "string",
                    "null"
                  ]
                },
                "to": {
                  "type": [
                    "string",
                    "null"
                  ]
                }
              },
              "additionalProperties": false
            }
          }
        },
        "required": [
          "kind",
          "action",
          "externalId",
          "label"
        ],
        "additionalProperties": false
      }
    },
    "nextOffset": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "id",
    "tenantId",
    "sourceId",
    "trigger",
    "status",
    "digest",
    "counts",
    "problems",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Sync Classroom now

```json
{"tenantId":"tn_abc123","sourceId":"rsrc_abc123"}
```
