# Platform

Generated from the operation registry. Do not edit.

## `platform.enable_plugin`

Enable or disable a plugin for a scope (its manifest and sandbox are checked first).

| | |
|---|---|
| Kind | command |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `POST /v1/platform/enable-plugin` |
| MCP | — |
| Scopes | `platform:write` |
| Emits | `PluginEnabled` |
| Errors | `auth.forbidden`, `input.invalid`, `plugin.sandbox`, `plugin.unknown` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]{0,39}@[1-9][0-9]{0,3}$"
    },
    "enabled": {
      "type": "boolean"
    },
    "level": {
      "enum": [
        "platform",
        "tenant",
        "unit",
        "programme",
        "section",
        "group",
        "person"
      ]
    }
  },
  "required": [
    "id",
    "enabled"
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
      "type": "string"
    },
    "enabled": {
      "type": "boolean"
    }
  },
  "required": [
    "id",
    "enabled"
  ],
  "additionalProperties": false
}
```

Example (learner): Turn a detector off

```json
{"id":"pace@1","enabled":false}
```

## `platform.get_effective_setting`

The effective value of a setting for a scope, with its provenance (which level, by whom, when, what was ignored).

| | |
|---|---|
| Kind | query |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `GET /v1/platform/get-effective-setting` |
| MCP | `noema_platform_get_effective_setting` |
| Scopes | `platform:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `settings.unknown` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "key": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "scope": {
      "type": "object",
      "properties": {
        "tenant": {
          "type": "string"
        },
        "unit": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "programme": {
          "type": "string"
        },
        "section": {
          "type": "string"
        },
        "group": {
          "type": "string"
        },
        "person": {
          "type": "string"
        }
      },
      "additionalProperties": false
    }
  },
  "required": [
    "key"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "key": {
      "type": "string"
    },
    "value": {
      "description": "the effective value (its type is the setting schema)"
    },
    "level": {
      "enum": [
        "platform",
        "tenant",
        "unit",
        "programme",
        "section",
        "group",
        "person"
      ]
    },
    "setBy": {
      "type": "string"
    },
    "setAt": {
      "type": "string"
    },
    "locked": {
      "type": "boolean"
    },
    "ignored": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "level": {
            "enum": [
              "platform",
              "tenant",
              "unit",
              "programme",
              "section",
              "group",
              "person"
            ]
          },
          "reason": {
            "enum": [
              "level",
              "locked",
              "out_of_range",
              "not_allowed",
              "direction",
              "invalid"
            ]
          }
        },
        "required": [
          "level",
          "reason"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "key",
    "value",
    "level",
    "locked",
    "ignored"
  ],
  "additionalProperties": false
}
```

Example (learner): The mastery threshold of a learner

```json
{"key":"learning.mastery.autonomous_threshold"}
```

Example (agent): An unknown key

```json
{"key":"nope"}
```

## `platform.list_plugins`

The plugins this app knows, with their kind, version, permissions, origin and whether they are enabled.

| | |
|---|---|
| Kind | query |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `GET /v1/platform/list-plugins` |
| MCP | — |
| Scopes | `platform:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "kind": {
      "type": "string"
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
    "plugins": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "kind": {
            "type": "string"
          },
          "version": {
            "type": "string"
          },
          "origin": {
            "enum": [
              "first-party",
              "third-party"
            ]
          },
          "permissions": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "enabled": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "kind",
          "version",
          "origin",
          "permissions",
          "enabled"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "plugins"
  ],
  "additionalProperties": false
}
```

Example (admin): The signal detectors

```json
{"kind":"signal-detector"}
```

## `platform.set_flag`

Set the rollout mode of a feature flag (disabled, observe_only, soft_block, hard_block) at one level.

| | |
|---|---|
| Kind | command |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `POST /v1/platform/set-flag` |
| MCP | — |
| Scopes | `platform:write` |
| Emits | `FlagChanged` |
| Errors | `auth.forbidden`, `input.invalid`, `settings.level`, `settings.locked`, `settings.out_of_range`, `settings.unknown` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "key": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "level": {
      "enum": [
        "platform",
        "tenant",
        "unit",
        "programme",
        "section",
        "group",
        "person"
      ]
    },
    "target": {
      "type": "string"
    },
    "mode": {
      "enum": [
        "disabled",
        "observe_only",
        "soft_block",
        "hard_block"
      ]
    }
  },
  "required": [
    "key",
    "level",
    "mode"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "key": {
      "type": "string"
    },
    "value": {
      "description": "the effective value (its type is the setting schema)"
    },
    "level": {
      "enum": [
        "platform",
        "tenant",
        "unit",
        "programme",
        "section",
        "group",
        "person"
      ]
    },
    "setBy": {
      "type": "string"
    },
    "setAt": {
      "type": "string"
    },
    "locked": {
      "type": "boolean"
    },
    "ignored": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "level": {
            "enum": [
              "platform",
              "tenant",
              "unit",
              "programme",
              "section",
              "group",
              "person"
            ]
          },
          "reason": {
            "enum": [
              "level",
              "locked",
              "out_of_range",
              "not_allowed",
              "direction",
              "invalid"
            ]
          }
        },
        "required": [
          "level",
          "reason"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "key",
    "value",
    "level",
    "locked",
    "ignored"
  ],
  "additionalProperties": false
}
```

Example (admin): Run the wellbeing agent in the shadow

```json
{"key":"agents.wellbeing.rollout","level":"tenant","mode":"observe_only"}
```

## `platform.set_setting`

Set (or clear, with value null) a setting at one level; refused when the level is not allowed, locked above, or out of range.

| | |
|---|---|
| Kind | command |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `POST /v1/platform/set-setting` |
| MCP | — |
| Scopes | `platform:write` |
| Emits | `SettingChanged` |
| Errors | `auth.forbidden`, `input.invalid`, `settings.invalid`, `settings.level`, `settings.locked`, `settings.out_of_range`, `settings.unknown` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "key": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "level": {
      "enum": [
        "platform",
        "tenant",
        "unit",
        "programme",
        "section",
        "group",
        "person"
      ]
    },
    "target": {
      "type": "string"
    },
    "value": {
      "description": "the new value, or null to clear it"
    },
    "lock": {
      "type": "boolean"
    }
  },
  "required": [
    "key",
    "level",
    "value"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "key": {
      "type": "string"
    },
    "value": {
      "description": "the effective value (its type is the setting schema)"
    },
    "level": {
      "enum": [
        "platform",
        "tenant",
        "unit",
        "programme",
        "section",
        "group",
        "person"
      ]
    },
    "setBy": {
      "type": "string"
    },
    "setAt": {
      "type": "string"
    },
    "locked": {
      "type": "boolean"
    },
    "ignored": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "level": {
            "enum": [
              "platform",
              "tenant",
              "unit",
              "programme",
              "section",
              "group",
              "person"
            ]
          },
          "reason": {
            "enum": [
              "level",
              "locked",
              "out_of_range",
              "not_allowed",
              "direction",
              "invalid"
            ]
          }
        },
        "required": [
          "level",
          "reason"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "key",
    "value",
    "level",
    "locked",
    "ignored"
  ],
  "additionalProperties": false
}
```

Example (learner): A learner picks a 25-minute session

```json
{"key":"learning.session.default_minutes","level":"person","value":25}
```
