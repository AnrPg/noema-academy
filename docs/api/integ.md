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
              "restore"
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
    "nextSyncAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lastError": {
      "type": "string"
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
                  "restore"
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
                    "restore"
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
              "restore"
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
          "nextSyncAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "lastError": {
            "type": "string"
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
                        "restore"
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
                          "restore"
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
              "restore"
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
              "restore"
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
              "restore"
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
