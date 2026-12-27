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

## `platform.get_branding`

A tenant’s branding: its logo, its accent colour with its contrast (with white text on it, and on the white page), and its own domain with the DNS record that verifies it and its state. Branding never replaces a person’s own character or theme (keepsOwnTheme). Any member reads it.

| | |
|---|---|
| Kind | query |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `GET /v1/platform/get-branding` |
| MCP | `noema_platform_get_branding` |
| Scopes | `platform:read` |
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
    "logo": {
      "type": "string"
    },
    "logoUrl": {
      "type": "string"
    },
    "accent": {
      "type": "string",
      "pattern": "^#[0-9a-fA-F]{6}$"
    },
    "contrast": {
      "type": "object",
      "properties": {
        "withWhiteText": {
          "type": "number"
        },
        "onWhitePage": {
          "type": "number"
        }
      },
      "required": [
        "withWhiteText",
        "onWhitePage"
      ],
      "additionalProperties": false
    },
    "domain": {
      "type": "string"
    },
    "domainStatus": {
      "enum": [
        "none",
        "pending",
        "verified"
      ]
    },
    "record": {
      "type": "object",
      "properties": {
        "type": {
          "enum": [
            "TXT"
          ]
        },
        "name": {
          "type": "string"
        },
        "value": {
          "type": "string"
        }
      },
      "required": [
        "type",
        "name",
        "value"
      ],
      "additionalProperties": false
    },
    "domainVerifiedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "keepsOwnTheme": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "domainStatus",
    "keepsOwnTheme",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Our logo and colour

```json
{"tenantId":"tn_abc123"}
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

## `platform.set_branding`

Set a tenant’s logo (a vault file or an https URL), its accent colour and its own domain; a field left out keeps its value, clear empties the fields it names. An accent that does not keep a contrast of 4.5:1 with white text and with the white page is refused, with a darker one that does (suggestion). A new domain waits for its TXT record (platform.verify_domain); ask the school’s IT or the Noema Academy team to add it. An owner or admin. Refused when the revision moved on (0: the first save).

| | |
|---|---|
| Kind | command |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `POST /v1/platform/set-branding` |
| MCP | `noema_platform_set_branding` |
| Scopes | `platform:write` |
| Emits | `BrandingChanged` |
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
    "revision": {
      "type": "integer",
      "minimum": 0
    },
    "logo": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "^(https://|vault:)\\S+$"
    },
    "accent": {
      "type": "string",
      "pattern": "^#[0-9a-fA-F]{6}$"
    },
    "domain": {
      "type": "string",
      "minLength": 4,
      "maxLength": 253
    },
    "clear": {
      "type": "array",
      "items": {
        "enum": [
          "logo",
          "accent",
          "domain"
        ]
      },
      "maxItems": 3
    }
  },
  "required": [
    "tenantId",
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
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "logo": {
      "type": "string"
    },
    "logoUrl": {
      "type": "string"
    },
    "accent": {
      "type": "string",
      "pattern": "^#[0-9a-fA-F]{6}$"
    },
    "contrast": {
      "type": "object",
      "properties": {
        "withWhiteText": {
          "type": "number"
        },
        "onWhitePage": {
          "type": "number"
        }
      },
      "required": [
        "withWhiteText",
        "onWhitePage"
      ],
      "additionalProperties": false
    },
    "domain": {
      "type": "string"
    },
    "domainStatus": {
      "enum": [
        "none",
        "pending",
        "verified"
      ]
    },
    "record": {
      "type": "object",
      "properties": {
        "type": {
          "enum": [
            "TXT"
          ]
        },
        "name": {
          "type": "string"
        },
        "value": {
          "type": "string"
        }
      },
      "required": [
        "type",
        "name",
        "value"
      ],
      "additionalProperties": false
    },
    "domainVerifiedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "keepsOwnTheme": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "domainStatus",
    "keepsOwnTheme",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Our blue

```json
{"tenantId":"tn_abc123","revision":0,"accent":"#1f4e9a","logo":"vault:brand/logo.svg"}
```

Example (admin): A yellow too light to read

```json
{"tenantId":"tn_abc123","revision":1,"accent":"#ffe066"}
```

Example (admin): Our own address

```json
{"tenantId":"tn_abc123","revision":1,"domain":"learn.lyceum.example"}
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

## `platform.upload_logo`

Get a signed, resumable (TUS) upload for the tenant’s logo, a PNG, JPEG or WebP picture of at most 512 KB, to send straight to the file store within two hours (chunks of chunkSize bytes to endpoint, the token in the x-signature header); then save the logo it names with platform.set_branding, which checks that the picture arrived. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `POST /v1/platform/upload-logo` |
| MCP | — |
| Scopes | `platform:write` |
| Emits | `LogoUploadStarted` |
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
    "mime": {
      "enum": [
        "image/png",
        "image/jpeg",
        "image/webp"
      ]
    },
    "size": {
      "type": "integer",
      "minimum": 1,
      "maximum": 512000
    }
  },
  "required": [
    "tenantId",
    "mime",
    "size"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "logo": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500,
      "pattern": "^(https://|vault:)\\S+$"
    },
    "upload": {
      "type": "object",
      "properties": {
        "endpoint": {
          "type": "string"
        },
        "bucket": {
          "type": "string"
        },
        "path": {
          "type": "string"
        },
        "token": {
          "type": "string"
        },
        "expiresAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "chunkSize": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "endpoint",
        "bucket",
        "path",
        "token",
        "expiresAt",
        "chunkSize"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "logo",
    "upload"
  ],
  "additionalProperties": false
}
```

Example (admin): Our logo as a picture

```json
{"tenantId":"tn_abc123","mime":"image/png","size":48000}
```

## `platform.verify_domain`

Check the tenant’s own domain: when its TXT record (_noema-verify.<domain>) says the token platform.get_branding shows, the domain is verified and serves this tenant; otherwise it stays pending (rule domain_unverified). A domain another tenant verified is refused. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `POST /v1/platform/verify-domain` |
| MCP | `noema_platform_verify_domain` |
| Scopes | `platform:write` |
| Emits | `DomainVerified` |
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
    "logo": {
      "type": "string"
    },
    "logoUrl": {
      "type": "string"
    },
    "accent": {
      "type": "string",
      "pattern": "^#[0-9a-fA-F]{6}$"
    },
    "contrast": {
      "type": "object",
      "properties": {
        "withWhiteText": {
          "type": "number"
        },
        "onWhitePage": {
          "type": "number"
        }
      },
      "required": [
        "withWhiteText",
        "onWhitePage"
      ],
      "additionalProperties": false
    },
    "domain": {
      "type": "string"
    },
    "domainStatus": {
      "enum": [
        "none",
        "pending",
        "verified"
      ]
    },
    "record": {
      "type": "object",
      "properties": {
        "type": {
          "enum": [
            "TXT"
          ]
        },
        "name": {
          "type": "string"
        },
        "value": {
          "type": "string"
        }
      },
      "required": [
        "type",
        "name",
        "value"
      ],
      "additionalProperties": false
    },
    "domainVerifiedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "keepsOwnTheme": {
      "type": "boolean"
    },
    "revision": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "tenantId",
    "domainStatus",
    "keepsOwnTheme",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Is our record there yet?

```json
{"tenantId":"tn_abc123"}
```
