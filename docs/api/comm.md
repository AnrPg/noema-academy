# comm

Generated from the operation registry. Do not edit.

## `comm.get_notifications`

Your notifications, newest first, in pages, with how many are unread and what became of their e-mails: each names its kind and the ids it is about; the app says it in your language.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-notifications` |
| MCP | — |
| Scopes | `comm:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "unreadOnly": {
      "type": "boolean"
    },
    "cursor": {
      "type": "string",
      "maxLength": 120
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
    "notifications": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^nt_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "share.proposed",
              "share.ended",
              "class.posted",
              "enrol.joined"
            ]
          },
          "params": {
            "type": "object",
            "description": "the ids the notification is about (a contract, a class and a post, an invitation)"
          },
          "createdAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "readAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "deliveries": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "channel": {
                  "enum": [
                    "email",
                    "push"
                  ]
                },
                "status": {
                  "enum": [
                    "pending",
                    "sending",
                    "sent",
                    "failed",
                    "skipped"
                  ]
                },
                "dueAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "sentAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "channel",
                "status",
                "dueAt"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "tenantId",
          "kind",
          "params",
          "createdAt"
        ],
        "additionalProperties": false
      }
    },
    "unread": {
      "type": "integer",
      "minimum": 0
    },
    "next": {
      "type": "string",
      "maxLength": 120
    }
  },
  "required": [
    "notifications",
    "unread"
  ],
  "additionalProperties": false
}
```

Example (learner): What is new

```json
{"unreadOnly":true}
```

## `comm.get_preferences`

Your choices: per kind, the channels besides the app; your quiet hours and time zone; the language of your e-mails.

| | |
|---|---|
| Kind | query |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `GET /v1/comm/get-preferences` |
| MCP | — |
| Scopes | `comm:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {},
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "channels": {
      "type": "object",
      "properties": {
        "share.proposed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "share.ended": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "class.posted": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "enrol.joined": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        }
      },
      "additionalProperties": false
    },
    "quiet": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "to": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        }
      },
      "required": [
        "from",
        "to"
      ],
      "additionalProperties": false
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "type": "string",
      "pattern": "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$"
    }
  },
  "required": [
    "channels",
    "timeZone",
    "locale"
  ],
  "additionalProperties": false
}
```

Example (learner): My choices

```json
{}
```

## `comm.mark_read`

Mark your notifications read: those named, or all of them.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/mark-read` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `NotificationsRead` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "ids": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^nt_[A-Za-z0-9_-]{6,64}$"
      },
      "minItems": 1,
      "maxItems": 100
    },
    "all": {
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
    "read": {
      "type": "integer",
      "minimum": 0
    },
    "unread": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "read",
    "unread"
  ],
  "additionalProperties": false
}
```

Example (learner): All read

```json
{"all":true}
```

## `comm.set_preferences`

Choose, per kind, the channels besides the app (every notification reaches the app), quiet hours in your time zone (e-mail and push wait until they end) and the language of your e-mails. What you leave out stays as it was.

| | |
|---|---|
| Kind | command |
| Context | C11 |
| Version | 1.0.0 |
| HTTP | `POST /v1/comm/set-preferences` |
| MCP | — |
| Scopes | `comm:write` |
| Emits | `NotificationPreferencesSet` |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "channels": {
      "type": "object",
      "properties": {
        "share.proposed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "share.ended": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "class.posted": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "enrol.joined": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        }
      },
      "additionalProperties": false
    },
    "quiet": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "to": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        }
      },
      "required": [
        "from",
        "to"
      ],
      "additionalProperties": false
    },
    "noQuiet": {
      "type": "boolean"
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "type": "string",
      "pattern": "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$"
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
    "channels": {
      "type": "object",
      "properties": {
        "share.proposed": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "share.ended": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "class.posted": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        },
        "enrol.joined": {
          "type": "array",
          "items": {
            "enum": [
              "email",
              "push"
            ]
          },
          "maxItems": 2
        }
      },
      "additionalProperties": false
    },
    "quiet": {
      "type": "object",
      "properties": {
        "from": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        },
        "to": {
          "type": "string",
          "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
        }
      },
      "required": [
        "from",
        "to"
      ],
      "additionalProperties": false
    },
    "timeZone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "locale": {
      "type": "string",
      "pattern": "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$"
    }
  },
  "required": [
    "channels",
    "timeZone",
    "locale"
  ],
  "additionalProperties": false
}
```

Example (learner): Quiet at night, in Athens

```json
{"quiet":{"from":"22:00","to":"07:00"},"timeZone":"Europe/Athens","channels":{"class.posted":["email"]}}
```
