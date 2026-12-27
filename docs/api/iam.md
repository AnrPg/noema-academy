# Identity and access

Generated from the operation registry. Do not edit.

## `iam.add_relation`

Link two members of a tenant: a guardian to their learner (guardian_of), a teacher to a learner they teach (teacher_of) or a teacher to a colleague they co-teach with (co_teacher). An owner or admin; both must be active members with the fitting roles.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/add-relation` |
| MCP | `noema_iam_add_relation` |
| Scopes | `iam:write` |
| Emits | `RelationAdded` |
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
    "kind": {
      "enum": [
        "teacher_of",
        "guardian_of",
        "co_teacher"
      ]
    },
    "from": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "to": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "kind",
    "from",
    "to"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "kind": {
      "enum": [
        "teacher_of",
        "guardian_of",
        "co_teacher"
      ]
    },
    "from": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "to": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "since": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "kind",
    "from",
    "to",
    "since"
  ],
  "additionalProperties": false
}
```

Example (admin): Eleni is Ana’s mother

```json
{"tenantId":"tn_abc123","kind":"guardian_of","from":"p_eleni","to":"p_ana"}
```

## `iam.assign_role`

Give a member a role in a unit: a built-in unit role (admin, teacher, staff) or one of the tenant’s roles. It holds in that unit and every unit below it, never above it or beside it. Whoever may give roles there (a manager, or a role given there or above), and only a role allowing no more than they may do there themselves. Giving it again changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/assign-role` |
| MCP | `noema_iam_assign_role` |
| Scopes | `iam:write` |
| Emits | `RoleAssigned` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "role": {
      "type": "string",
      "pattern": "^(admin|teacher|staff|counsellor|wellbeing_reviewer|rl_[A-Za-z0-9_-]{6,64})$"
    }
  },
  "required": [
    "tenantId",
    "unitId",
    "personId",
    "role"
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
      "pattern": "^ur_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "role": {
      "type": "string",
      "pattern": "^(admin|teacher|staff|counsellor|wellbeing_reviewer|rl_[A-Za-z0-9_-]{6,64})$"
    },
    "roleName": {
      "type": "string"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "unit.manage",
          "role.assign",
          "calendar.manage",
          "resource.manage",
          "resource.reserve",
          "class.staff",
          "learner.view",
          "learner.assess",
          "enrolment.manage",
          "record.support",
          "library.approve",
          "announcement.publish",
          "learning.overview",
          "wellbeing.review",
          "wellbeing.counsel"
        ]
      }
    },
    "grantedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "grantedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revokedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "unitId",
    "personId",
    "role",
    "actions",
    "grantedAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Maria heads the maths department

```json
{"tenantId":"tn_abc123","unitId":"ou_maths01","personId":"p_maria","role":"rl_head0001"}
```

## `iam.child_sign_in`

A child signs in without a password: on the class’s page with their card and picture code, or by showing their QR card. Five wrong codes in a row lock the card (15 minutes, doubling); thirty wrong tries in ten minutes pause the class’s page. The answer is a Supabase Auth session for the child.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/child-sign-in` |
| MCP | — |
| Scopes |  |
| Emits | `ChildSignedIn` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "code": {
      "type": "string",
      "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
    },
    "card": {
      "type": "string",
      "pattern": "^[0-9a-f]{16}$"
    },
    "pictures": {
      "type": "array",
      "items": {
        "enum": [
          "apple",
          "ball",
          "bird",
          "boat",
          "car",
          "cat",
          "dog",
          "fish",
          "flower",
          "hat",
          "house",
          "kite",
          "moon",
          "star",
          "sun",
          "tree"
        ]
      },
      "minItems": 3,
      "maxItems": 6
    },
    "qr": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{22}$"
    }
  },
  "required": [
    "code"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "accessToken": {
      "type": "string"
    },
    "refreshToken": {
      "type": "string"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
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
    "accessToken",
    "refreshToken",
    "expiresAt",
    "tenantId",
    "classId"
  ],
  "additionalProperties": false
}
```

Example (public): Lena’s pictures

```json
{"code":"K7M4Q2XH","card":"0123456789abcdef","pictures":["cat","sun","boat","tree"]}
```

## `iam.child_sign_in_page`

A class’s sign-in page by its code, before anyone is signed in: the class’s name, the children’s cards (a reference and the name on the card, and whether it is locked now), the pictures to choose from, and whether the page is paused after many wrong tries.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/child-sign-in-page` |
| MCP | — |
| Scopes |  |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "code": {
      "type": "string",
      "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
    }
  },
  "required": [
    "code"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "classTitle": {
      "type": "string"
    },
    "pausedUntil": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "cards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "card": {
            "type": "string",
            "pattern": "^[0-9a-f]{16}$"
          },
          "cardName": {
            "type": "string"
          },
          "locked": {
            "type": "boolean"
          }
        },
        "required": [
          "card",
          "cardName",
          "locked"
        ],
        "additionalProperties": false
      }
    },
    "pictures": {
      "type": "array",
      "items": {
        "enum": [
          "apple",
          "ball",
          "bird",
          "boat",
          "car",
          "cat",
          "dog",
          "fish",
          "flower",
          "hat",
          "house",
          "kite",
          "moon",
          "star",
          "sun",
          "tree"
        ]
      }
    }
  },
  "required": [
    "classTitle",
    "cards",
    "pictures"
  ],
  "additionalProperties": false
}
```

Example (public): The poster on 1A’s wall

```json
{"code":"K7M4Q2XH"}
```

## `iam.configure_sso`

Add or change a single sign-on connection of a school: Google, Microsoft (Entra ID), SAML 2.0 (its metadata URL or document) or OpenID Connect (issuer, client id, a client secret kept sealed). It names the e-mail domains the school owns (each proved by a DNS TXT record, checked by iam.test_sso; never a public mail service) and the role a person it brings gets. scim issue gives a SCIM 2.0 token once (shown only now) for provisioning from the identity provider; scim revoke ends them. An owner or admin; refused when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/configure-sso` |
| MCP | `noema_iam_configure_sso` |
| Scopes | `iam:write` |
| Emits | `SsoConfigured` |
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
    "connectionId": {
      "type": "string",
      "pattern": "^sso_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "kind": {
      "enum": [
        "google",
        "microsoft",
        "saml",
        "oidc"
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
        "disabled"
      ]
    },
    "domains": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 4,
        "maxLength": 253
      },
      "maxItems": 20
    },
    "defaultRole": {
      "enum": [
        "learner",
        "teacher",
        "staff"
      ]
    },
    "saml": {
      "type": "object",
      "properties": {
        "metadataUrl": {
          "type": "string",
          "maxLength": 2000,
          "pattern": "^https://\\S+$"
        },
        "metadataXml": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200000
        }
      },
      "additionalProperties": false
    },
    "oidc": {
      "type": "object",
      "properties": {
        "issuer": {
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
        "clientSecret": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        }
      },
      "required": [
        "issuer",
        "clientId"
      ],
      "additionalProperties": false
    },
    "google": {
      "type": "object",
      "properties": {
        "hostedDomain": {
          "type": "string",
          "minLength": 4,
          "maxLength": 253
        }
      },
      "additionalProperties": false
    },
    "microsoft": {
      "type": "object",
      "properties": {
        "directoryTenant": {
          "type": "string",
          "minLength": 1,
          "maxLength": 100,
          "pattern": "^[A-Za-z0-9.-]+$"
        }
      },
      "additionalProperties": false
    },
    "scim": {
      "enum": [
        "issue",
        "revoke"
      ]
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
      "pattern": "^sso_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "google",
        "microsoft",
        "saml",
        "oidc"
      ]
    },
    "name": {
      "type": "string"
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "domains": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "domain": {
            "type": "string"
          },
          "verified": {
            "type": "boolean"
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
          "verifiedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "domain",
          "verified",
          "record"
        ],
        "additionalProperties": false
      }
    },
    "defaultRole": {
      "enum": [
        "learner",
        "teacher",
        "staff"
      ]
    },
    "provider": {
      "type": "string"
    },
    "providerId": {
      "type": "string"
    },
    "providerOn": {
      "type": "boolean"
    },
    "saml": {
      "type": "object",
      "properties": {
        "metadataUrl": {
          "type": "string"
        },
        "metadataGiven": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "oidc": {
      "type": "object",
      "properties": {
        "issuer": {
          "type": "string"
        },
        "clientId": {
          "type": "string"
        },
        "secretKept": {
          "type": "boolean"
        }
      },
      "required": [
        "issuer",
        "clientId",
        "secretKept"
      ],
      "additionalProperties": false
    },
    "hostedDomain": {
      "type": "string"
    },
    "directoryTenant": {
      "type": "string"
    },
    "lastTest": {
      "type": "object",
      "properties": {
        "at": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "ok": {
          "type": "boolean"
        },
        "checks": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "code": {
                "type": "string"
              },
              "status": {
                "enum": [
                  "ok",
                  "warning",
                  "failed"
                ]
              },
              "params": {
                "type": "object",
                "properties": {},
                "additionalProperties": {
                  "type": "string"
                }
              }
            },
            "required": [
              "code",
              "status"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "at",
        "ok",
        "checks"
      ],
      "additionalProperties": false
    },
    "scim": {
      "type": "object",
      "properties": {
        "url": {
          "type": "string"
        },
        "tokens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "prefix": {
                "type": "string"
              },
              "createdAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "lastUsedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "revokedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "prefix",
              "createdAt"
            ],
            "additionalProperties": false
          }
        },
        "token": {
          "type": "string"
        }
      },
      "required": [
        "url",
        "tokens"
      ],
      "additionalProperties": false
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
    "domains",
    "defaultRole",
    "provider",
    "providerOn",
    "scim",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Microsoft for the school’s domain

```json
{"tenantId":"tn_abc123","kind":"microsoft","name":"Microsoft 365","domains":["lyceum.edu.gr"],"defaultRole":"learner"}
```

Example (admin): A SAML provider with SCIM provisioning

```json
{"tenantId":"tn_abc123","kind":"saml","name":"Our SAML IdP","domains":["lyceum.edu.gr"],"saml":{"metadataUrl":"https://idp.lyceum.edu.gr/metadata.xml"},"scim":"issue"}
```

## `iam.create_service_principal`

Create a service principal for a tenant (an identity for a scheduled job or an agent of the institution). Only an owner or admin, who becomes its sponsor; it may do nothing until granted.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/create-service-principal` |
| MCP | `noema_iam_create_service_principal` |
| Scopes | `iam:write` |
| Emits | `ServicePrincipalCreated` |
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
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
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
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "sponsorId": {
      "type": "string"
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "name",
    "sponsorId",
    "status",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): An identity for the nightly class report

```json
{"tenantId":"tn_abc123","name":"Nightly class report"}
```

## `iam.define_role`

Define a role of the tenant (a name and the unit actions it allows: manage units, give roles, keep the calendar, keep or reserve rooms, add class staff, see or assess the unit’s learners), or change one (roleId with its revision): every unit where it is given follows at once. An owner or admin; a name is used once.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/define-role` |
| MCP | `noema_iam_define_role` |
| Scopes | `iam:write` |
| Emits | `RoleDefined` |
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
    "roleId": {
      "type": "string",
      "pattern": "^rl_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "unit.manage",
          "role.assign",
          "calendar.manage",
          "resource.manage",
          "resource.reserve",
          "class.staff",
          "learner.view",
          "learner.assess",
          "enrolment.manage",
          "record.support",
          "library.approve",
          "announcement.publish",
          "learning.overview",
          "wellbeing.review",
          "wellbeing.counsel"
        ]
      },
      "minItems": 1,
      "maxItems": 15
    }
  },
  "required": [
    "tenantId",
    "name",
    "actions"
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
    "name": {
      "type": "string"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "unit.manage",
          "role.assign",
          "calendar.manage",
          "resource.manage",
          "resource.reserve",
          "class.staff",
          "learner.view",
          "learner.assess",
          "enrolment.manage",
          "record.support",
          "library.approve",
          "announcement.publish",
          "learning.overview",
          "wellbeing.review",
          "wellbeing.counsel"
        ]
      }
    },
    "updatedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "name",
    "actions",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Head of department

```json
{"tenantId":"tn_abc123","name":"Head of department","actions":["unit.manage","role.assign","learner.view"]}
```

## `iam.disable_service_principal`

Disable a service principal: from now on every action it tries is refused. Only an owner or admin of its tenant.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/disable-service-principal` |
| MCP | `noema_iam_disable_service_principal` |
| Scopes | `iam:write` |
| Emits | `ServicePrincipalDisabled` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found`, `state.stale_revision` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "servicePrincipalId",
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
    "id": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "sponsorId": {
      "type": "string"
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    }
  },
  "required": [
    "id",
    "tenantId",
    "name",
    "sponsorId",
    "status",
    "createdAt",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (admin): Stop the nightly report

```json
{"servicePrincipalId":"sp_abc123","revision":1}
```

## `iam.explain_access`

Why the caller may or may not do an action in a tenant (towards a person, with a purpose; in a unit of a school): the decision, its reasons, the caller’s roles and the relations they hold there. In a unit, the roles given there or above count (a reason unit_role names the role and the unit it was given in, inherited down), and a role given below or beside is named as not reaching (role_elsewhere); the unit’s path from the root comes with it, so the answer can be said in plain words. With subjectId, an owner or admin asks the same about another member.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/explain-access` |
| MCP | `noema_iam_explain_access` |
| Scopes | `iam:read` |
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
    "action": {
      "enum": [
        "tenant.read",
        "tenant.update",
        "member.list",
        "member.manage",
        "relation.manage",
        "role.list",
        "service_principal.manage",
        "grant.issue",
        "learner.view",
        "learner.assess",
        "audit.read",
        "oversight.decide",
        "consent.manage",
        "dpa.sign",
        "retention.manage",
        "erasure.request",
        "webhook.manage",
        "unit.manage",
        "role.assign",
        "calendar.manage",
        "resource.manage",
        "resource.reserve",
        "class.staff",
        "enrolment.manage",
        "record.support",
        "library.approve",
        "announcement.publish",
        "learning.overview",
        "wellbeing.review",
        "wellbeing.counsel"
      ]
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "purpose": {
      "enum": [
        "teaching",
        "assessment",
        "care",
        "support",
        "self"
      ]
    },
    "subjectId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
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
    "allow": {
      "type": "boolean"
    },
    "action": {
      "enum": [
        "tenant.read",
        "tenant.update",
        "member.list",
        "member.manage",
        "relation.manage",
        "role.list",
        "service_principal.manage",
        "grant.issue",
        "learner.view",
        "learner.assess",
        "audit.read",
        "oversight.decide",
        "consent.manage",
        "dpa.sign",
        "retention.manage",
        "erasure.request",
        "webhook.manage",
        "unit.manage",
        "role.assign",
        "calendar.manage",
        "resource.manage",
        "resource.reserve",
        "class.staff",
        "enrolment.manage",
        "record.support",
        "library.approve",
        "announcement.publish",
        "learning.overview",
        "wellbeing.review",
        "wellbeing.counsel"
      ]
    },
    "reasons": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string"
          },
          "role": {
            "enum": [
              "owner",
              "admin",
              "teacher",
              "staff",
              "learner",
              "guardian"
            ]
          },
          "path": {
            "type": "array",
            "items": {
              "enum": [
                "teacher_of",
                "guardian_of",
                "co_teacher"
              ]
            }
          },
          "unitRole": {
            "type": "string"
          },
          "unitRoleName": {
            "type": "string"
          },
          "fromUnitId": {
            "type": "string",
            "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
          },
          "fromUnitName": {
            "type": "string"
          },
          "depth": {
            "type": "integer",
            "minimum": 0
          }
        },
        "required": [
          "code"
        ],
        "additionalProperties": false
      }
    },
    "roles": {
      "type": "array",
      "items": {
        "enum": [
          "owner",
          "admin",
          "teacher",
          "staff",
          "learner",
          "guardian"
        ]
      }
    },
    "relations": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "teacher_of",
              "guardian_of",
              "co_teacher"
            ]
          },
          "to": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "kind",
          "to"
        ],
        "additionalProperties": false
      }
    },
    "unit": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
        },
        "path": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
              },
              "name": {
                "type": "string"
              }
            },
            "required": [
              "id",
              "name"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "id",
        "path"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "allow",
    "action",
    "reasons",
    "roles",
    "relations"
  ],
  "additionalProperties": false
}
```

Example (teacher): May I see Ana’s work?

```json
{"tenantId":"tn_abc123","action":"learner.view","personId":"p_ana","purpose":"teaching"}
```

Example (teacher): May I keep the physics department’s calendar?

```json
{"tenantId":"tn_abc123","action":"calendar.manage","unitId":"ou_phys001"}
```

## `iam.find_sso`

Which sign-in an e-mail address uses, before anyone is signed in: the provider of the school that verified its domain (google, azure, a SAML provider’s id, oidc), or none (a password or Google as before). It names no school.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/find-sso` |
| MCP | — |
| Scopes |  |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "email": {
      "type": "string",
      "minLength": 3,
      "maxLength": 320,
      "pattern": "^[^\\s@]+@[^\\s@]+$"
    }
  },
  "required": [
    "email"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "found": {
      "type": "boolean"
    },
    "kind": {
      "enum": [
        "google",
        "microsoft",
        "saml",
        "oidc"
      ]
    },
    "provider": {
      "type": "string"
    },
    "providerId": {
      "type": "string"
    },
    "domain": {
      "type": "string"
    }
  },
  "required": [
    "found"
  ],
  "additionalProperties": false
}
```

Example (public): A teacher of a school with Microsoft

```json
{"email":"m.papadopoulou@lyceum.edu.gr"}
```

## `iam.get_consents`

A learner’s consents: the one in force for each purpose, the history, whether they are under the age of consent and the requests to guardians. The learner, a guardian of theirs, or a manager of the tenant.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/get-consents` |
| MCP | `noema_iam_get_consents` |
| Scopes | `iam:read` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    }
  },
  "required": [
    "tenantId",
    "learnerId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "underAge": {
      "type": "boolean"
    },
    "adultOn": {
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "inForce": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
          },
          "purpose": {
            "enum": [
              "learning_data",
              "ai_features",
              "communications",
              "media",
              "research"
            ]
          },
          "textVersion": {
            "type": "string",
            "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
          },
          "basis": {
            "enum": [
              "self",
              "guardian"
            ]
          },
          "givenBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          },
          "status": {
            "enum": [
              "given",
              "withdrawn"
            ]
          },
          "givenAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "withdrawnAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "purpose",
          "textVersion",
          "basis",
          "givenBy",
          "status",
          "givenAt"
        ],
        "additionalProperties": false
      }
    },
    "history": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
          },
          "purpose": {
            "enum": [
              "learning_data",
              "ai_features",
              "communications",
              "media",
              "research"
            ]
          },
          "textVersion": {
            "type": "string",
            "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
          },
          "basis": {
            "enum": [
              "self",
              "guardian"
            ]
          },
          "givenBy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          },
          "status": {
            "enum": [
              "given",
              "withdrawn"
            ]
          },
          "givenAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "withdrawnAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "purpose",
          "textVersion",
          "basis",
          "givenBy",
          "status",
          "givenAt"
        ],
        "additionalProperties": false
      }
    },
    "requests": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "guardianId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          },
          "purposes": {
            "type": "array",
            "items": {
              "enum": [
                "learning_data",
                "ai_features",
                "communications",
                "media",
                "research"
              ]
            }
          },
          "requestedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "id",
          "guardianId",
          "purposes",
          "requestedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "learnerId",
    "underAge",
    "inForce",
    "history",
    "requests"
  ],
  "additionalProperties": false
}
```

Example (learner): What did I agree to?

```json
{"tenantId":"tn_abc123","learnerId":"p_learner"}
```

## `iam.get_people`

The names of up to 50 people of a tenant, by id: only of those the caller may already see there (themselves, everyone for its managers and staff, the members of the classes they teach, their own teachers, the people they stand in a relation to and the teachers of their wards, their private tutor and a tutor’s own clients, the members of their groups, and who reviewed their work without hiding). Anyone else, and anyone without a name, is left out.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/get-people` |
| MCP | `noema_iam_get_people` |
| Scopes | `iam:read` |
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
    "personIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 50
    }
  },
  "required": [
    "tenantId",
    "personIds"
  ],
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
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "displayName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "\\S"
          }
        },
        "required": [
          "personId",
          "displayName"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (teacher): Names for my gradebook

```json
{"tenantId":"tn_abc123","personIds":["p_ana","p_ben"]}
```

## `iam.get_sso_status`

A school’s sign-in: each SSO connection with its domains (verified or the DNS record still to add), whether the server has its provider switched on, its last test, and its SCIM address and tokens (their first characters only). An owner or admin.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/get-sso-status` |
| MCP | `noema_iam_get_sso_status` |
| Scopes | `iam:read` |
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
    "connections": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "pattern": "^sso_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "kind": {
            "enum": [
              "google",
              "microsoft",
              "saml",
              "oidc"
            ]
          },
          "name": {
            "type": "string"
          },
          "status": {
            "enum": [
              "active",
              "disabled"
            ]
          },
          "domains": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "domain": {
                  "type": "string"
                },
                "verified": {
                  "type": "boolean"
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
                "verifiedAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "domain",
                "verified",
                "record"
              ],
              "additionalProperties": false
            }
          },
          "defaultRole": {
            "enum": [
              "learner",
              "teacher",
              "staff"
            ]
          },
          "provider": {
            "type": "string"
          },
          "providerId": {
            "type": "string"
          },
          "providerOn": {
            "type": "boolean"
          },
          "saml": {
            "type": "object",
            "properties": {
              "metadataUrl": {
                "type": "string"
              },
              "metadataGiven": {
                "type": "boolean"
              }
            },
            "additionalProperties": false
          },
          "oidc": {
            "type": "object",
            "properties": {
              "issuer": {
                "type": "string"
              },
              "clientId": {
                "type": "string"
              },
              "secretKept": {
                "type": "boolean"
              }
            },
            "required": [
              "issuer",
              "clientId",
              "secretKept"
            ],
            "additionalProperties": false
          },
          "hostedDomain": {
            "type": "string"
          },
          "directoryTenant": {
            "type": "string"
          },
          "lastTest": {
            "type": "object",
            "properties": {
              "at": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "ok": {
                "type": "boolean"
              },
              "checks": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "code": {
                      "type": "string"
                    },
                    "status": {
                      "enum": [
                        "ok",
                        "warning",
                        "failed"
                      ]
                    },
                    "params": {
                      "type": "object",
                      "properties": {},
                      "additionalProperties": {
                        "type": "string"
                      }
                    }
                  },
                  "required": [
                    "code",
                    "status"
                  ],
                  "additionalProperties": false
                }
              }
            },
            "required": [
              "at",
              "ok",
              "checks"
            ],
            "additionalProperties": false
          },
          "scim": {
            "type": "object",
            "properties": {
              "url": {
                "type": "string"
              },
              "tokens": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "prefix": {
                      "type": "string"
                    },
                    "createdAt": {
                      "type": "string",
                      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                    },
                    "lastUsedAt": {
                      "type": "string",
                      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                    },
                    "revokedAt": {
                      "type": "string",
                      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                    }
                  },
                  "required": [
                    "prefix",
                    "createdAt"
                  ],
                  "additionalProperties": false
                }
              },
              "token": {
                "type": "string"
              }
            },
            "required": [
              "url",
              "tokens"
            ],
            "additionalProperties": false
          },
          "updatedAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
          "domains",
          "defaultRole",
          "provider",
          "providerOn",
          "scim",
          "revision"
        ],
        "additionalProperties": false
      }
    },
    "providersOn": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "tenantId",
    "connections",
    "providersOn"
  ],
  "additionalProperties": false
}
```

Example (admin): How do our people sign in?

```json
{"tenantId":"tn_abc123"}
```

## `iam.issue_child_credentials`

Give the learners of a class their sign-in cards: a picture code (a few pictures in order, 4 of 16 by default) and a QR card each, and the class its sign-in page (a code for its poster). Learners who have a card keep it; the name on a card is a first name and an initial (from the roster or the member’s name, or given). A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/issue-child-credentials` |
| MCP | `noema_iam_issue_child_credentials` |
| Scopes | `iam:write` |
| Emits | `ChildCredentialsIssued` |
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
    "personIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 60
    },
    "pictures": {
      "type": "integer",
      "minimum": 3,
      "maximum": 6
    },
    "names": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "cardName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 40,
            "pattern": "\\S"
          }
        },
        "required": [
          "personId",
          "cardName"
        ],
        "additionalProperties": false
      },
      "maxItems": 60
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "code": {
      "type": "string",
      "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
    },
    "issued": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "cardName": {
            "type": "string"
          },
          "pictures": {
            "type": "array",
            "items": {
              "enum": [
                "apple",
                "ball",
                "bird",
                "boat",
                "car",
                "cat",
                "dog",
                "fish",
                "flower",
                "hat",
                "house",
                "kite",
                "moon",
                "star",
                "sun",
                "tree"
              ]
            }
          },
          "qrPath": {
            "type": "string"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "locked": {
            "type": "boolean"
          },
          "lockedUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "lastSignInAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "personId",
          "cardName",
          "version"
        ],
        "additionalProperties": false
      }
    },
    "kept": {
      "type": "integer",
      "minimum": 0
    },
    "signInPath": {
      "type": "string"
    }
  },
  "required": [
    "classId",
    "code",
    "issued",
    "kept",
    "signInPath"
  ],
  "additionalProperties": false
}
```

Example (teacher): Cards for class 1A

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `iam.issue_grant`

Allow a service principal some actions in its tenant, until a time. Only an owner or admin, and only actions the issuer may do themselves.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/issue-grant` |
| MCP | `noema_iam_issue_grant` |
| Scopes | `iam:write` |
| Emits | `GrantIssued` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "tenant.read",
          "tenant.update",
          "member.list",
          "member.manage",
          "relation.manage",
          "role.list",
          "service_principal.manage",
          "grant.issue",
          "learner.view",
          "learner.assess",
          "audit.read",
          "oversight.decide",
          "consent.manage",
          "dpa.sign",
          "retention.manage",
          "erasure.request",
          "webhook.manage",
          "unit.manage",
          "role.assign",
          "calendar.manage",
          "resource.manage",
          "resource.reserve",
          "class.staff",
          "enrolment.manage",
          "record.support",
          "library.approve",
          "announcement.publish",
          "learning.overview",
          "wellbeing.review",
          "wellbeing.counsel"
        ]
      },
      "minItems": 1,
      "maxItems": 30
    },
    "expiresAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "servicePrincipalId",
    "actions"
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
      "pattern": "^gr_[A-Za-z0-9_-]{6,64}$"
    },
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "tenant.read",
          "tenant.update",
          "member.list",
          "member.manage",
          "relation.manage",
          "role.list",
          "service_principal.manage",
          "grant.issue",
          "learner.view",
          "learner.assess",
          "audit.read",
          "oversight.decide",
          "consent.manage",
          "dpa.sign",
          "retention.manage",
          "erasure.request",
          "webhook.manage",
          "unit.manage",
          "role.assign",
          "calendar.manage",
          "resource.manage",
          "resource.reserve",
          "class.staff",
          "enrolment.manage",
          "record.support",
          "library.approve",
          "announcement.publish",
          "learning.overview",
          "wellbeing.review",
          "wellbeing.counsel"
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
    }
  },
  "required": [
    "id",
    "servicePrincipalId",
    "actions",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Let the report read the tenant

```json
{"servicePrincipalId":"sp_abc123","actions":["tenant.read"],"expiresAt":"2027-06-30T00:00:00Z"}
```

## `iam.list_members`

The members of a tenant with their names and roles, a page at a time (oldest first). An owner, admin or staff member lists everyone; a teacher lists the members of the classes they teach; anyone else only themselves. With q, only those whose name holds that text (any case).

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/list-members` |
| MCP | `noema_iam_list_members` |
| Scopes | `iam:read` |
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
    "role": {
      "enum": [
        "owner",
        "admin",
        "teacher",
        "staff",
        "learner",
        "guardian"
      ]
    },
    "q": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "cursor": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "displayName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "\\S"
          },
          "roles": {
            "type": "array",
            "items": {
              "enum": [
                "owner",
                "admin",
                "teacher",
                "staff",
                "learner",
                "guardian"
              ]
            }
          },
          "status": {
            "enum": [
              "active",
              "invited",
              "suspended",
              "ended"
            ]
          },
          "since": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "personId",
          "roles",
          "status",
          "since"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string"
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (admin): Who teaches in my school?

```json
{"tenantId":"tn_abc123","role":"teacher"}
```

## `iam.list_my_memberships`

The caller’s memberships in every tenant, with their roles, and which one is active.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/list-my-memberships` |
| MCP | `noema_iam_list_my_memberships` |
| Scopes | `iam:read` |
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
    "memberships": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "tenantId": {
            "type": "string",
            "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
          },
          "tenantName": {
            "type": "string"
          },
          "tenantKind": {
            "enum": [
              "tutor",
              "centre",
              "school",
              "university"
            ]
          },
          "roles": {
            "type": "array",
            "items": {
              "enum": [
                "owner",
                "admin",
                "teacher",
                "staff",
                "learner",
                "guardian"
              ]
            },
            "minItems": 1
          },
          "status": {
            "enum": [
              "active",
              "invited",
              "suspended",
              "ended"
            ]
          },
          "active": {
            "type": "boolean"
          }
        },
        "required": [
          "tenantId",
          "roles",
          "status",
          "active"
        ],
        "additionalProperties": false
      }
    },
    "active": {
      "type": "string"
    }
  },
  "required": [
    "memberships"
  ],
  "additionalProperties": false
}
```

Example (learner): Where do I belong?

```json
{}
```

## `iam.list_relations`

The links between members of a tenant: all of them for its owners and admins, otherwise those the caller is part of. With personId, only the links of that person. A page at a time (next: the cursor of the next page).

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/list-relations` |
| MCP | `noema_iam_list_relations` |
| Scopes | `iam:read` |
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
    "cursor": {
      "type": "string",
      "minLength": 1,
      "maxLength": 700
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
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
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "enum": [
              "teacher_of",
              "guardian_of",
              "co_teacher"
            ]
          },
          "from": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "to": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "since": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "kind",
          "from",
          "to",
          "since"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string"
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

Example (admin): Whose guardian is Eleni?

```json
{"tenantId":"tn_abc123","personId":"p_eleni"}
```

## `iam.list_roles`

The built-in roles and what each may do: everywhere in the tenant, or only towards the people it stands in a relation to (teacher_of, guardian_of, co_teacher). With tenantId, also the roles that may be given in a unit of that school — the built-in unit roles and the tenant’s own (iam.define_role) — with the unit actions each allows there and below.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/list-roles` |
| MCP | `noema_iam_list_roles` |
| Scopes | `iam:read` |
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
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "roles": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "role": {
            "enum": [
              "owner",
              "admin",
              "teacher",
              "staff",
              "learner",
              "guardian"
            ]
          },
          "summary": {
            "type": "string"
          },
          "permissions": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "action": {
                  "enum": [
                    "tenant.read",
                    "tenant.update",
                    "member.list",
                    "member.manage",
                    "relation.manage",
                    "role.list",
                    "service_principal.manage",
                    "grant.issue",
                    "learner.view",
                    "learner.assess",
                    "audit.read",
                    "oversight.decide",
                    "consent.manage",
                    "dpa.sign",
                    "retention.manage",
                    "erasure.request",
                    "webhook.manage",
                    "unit.manage",
                    "role.assign",
                    "calendar.manage",
                    "resource.manage",
                    "resource.reserve",
                    "class.staff",
                    "enrolment.manage",
                    "record.support",
                    "library.approve",
                    "announcement.publish",
                    "learning.overview",
                    "wellbeing.review",
                    "wellbeing.counsel"
                  ]
                },
                "via": {
                  "type": "array",
                  "items": {
                    "enum": [
                      "teacher_of",
                      "guardian_of",
                      "co_teacher"
                    ]
                  }
                }
              },
              "required": [
                "action"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "role",
          "summary",
          "permissions"
        ],
        "additionalProperties": false
      }
    },
    "unitRoles": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "role": {
            "type": "string",
            "pattern": "^(admin|teacher|staff|rl_[A-Za-z0-9_-]{6,64})$"
          },
          "name": {
            "type": "string"
          },
          "builtin": {
            "type": "boolean"
          },
          "actions": {
            "type": "array",
            "items": {
              "enum": [
                "unit.manage",
                "role.assign",
                "calendar.manage",
                "resource.manage",
                "resource.reserve",
                "class.staff",
                "learner.view",
                "learner.assess",
                "enrolment.manage",
                "record.support",
                "library.approve",
                "announcement.publish",
                "learning.overview",
                "wellbeing.review",
                "wellbeing.counsel"
              ]
            }
          },
          "revision": {
            "type": "integer",
            "minimum": 1
          }
        },
        "required": [
          "role",
          "name",
          "builtin",
          "actions"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "roles"
  ],
  "additionalProperties": false
}
```

Example (guardian): What may a guardian see?

```json
{}
```

## `iam.print_login_cards`

A class’s sign-in cards to print: per child the name, the pictures of the code in order and the QR card’s address (the app draws the QR), with the class’s code and page. Reading them is audited. A teacher of the class or a manager.

| | |
|---|---|
| Kind | query |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `GET /v1/iam/print-login-cards` |
| MCP | `noema_iam_print_login_cards` |
| Scopes | `iam:read` |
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
    "personIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 60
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
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "classTitle": {
      "type": "string"
    },
    "code": {
      "type": "string",
      "pattern": "^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$"
    },
    "signInPath": {
      "type": "string"
    },
    "cards": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "personId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "cardName": {
            "type": "string"
          },
          "pictures": {
            "type": "array",
            "items": {
              "enum": [
                "apple",
                "ball",
                "bird",
                "boat",
                "car",
                "cat",
                "dog",
                "fish",
                "flower",
                "hat",
                "house",
                "kite",
                "moon",
                "star",
                "sun",
                "tree"
              ]
            }
          },
          "qrPath": {
            "type": "string"
          },
          "version": {
            "type": "integer",
            "minimum": 1
          },
          "locked": {
            "type": "boolean"
          },
          "lockedUntil": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          },
          "lastSignInAt": {
            "type": "string",
            "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
          }
        },
        "required": [
          "personId",
          "cardName",
          "version"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "classId",
    "classTitle",
    "code",
    "signInPath",
    "cards"
  ],
  "additionalProperties": false
}
```

Example (teacher): Print 1A’s cards

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```

## `iam.record_consent`

Give consent for one purpose, to one version of its text: the learner for themselves, or a guardian for a learner under the age of consent.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/record-consent` |
| MCP | — |
| Scopes | `iam:write` |
| Emits | `ConsentRecorded` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    },
    "textVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    }
  },
  "required": [
    "tenantId",
    "learnerId",
    "purpose",
    "textVersion"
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
      "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
    },
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    },
    "textVersion": {
      "type": "string",
      "pattern": "^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "basis": {
      "enum": [
        "self",
        "guardian"
      ]
    },
    "givenBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "status": {
      "enum": [
        "given",
        "withdrawn"
      ]
    },
    "givenAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "withdrawnAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "purpose",
    "textVersion",
    "basis",
    "givenBy",
    "status",
    "givenAt"
  ],
  "additionalProperties": false
}
```

Example (learner): Consent to learning data

```json
{"tenantId":"tn_abc123","learnerId":"p_learner","purpose":"learning_data","textVersion":"learning_data@2026-12-23"}
```

## `iam.remove_member`

End a membership: the person no longer reads or does anything in the tenant, and their relations there go. An owner or admin; only an owner removes an owner, and never the last one.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/remove-member` |
| MCP | `noema_iam_remove_member` |
| Scopes | `iam:write` |
| Emits | `MembershipChanged` |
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
    }
  },
  "required": [
    "tenantId",
    "personId"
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "status": {
      "enum": [
        "ended"
      ]
    }
  },
  "required": [
    "tenantId",
    "personId",
    "status"
  ],
  "additionalProperties": false
}
```

Example (admin): Maria left the school

```json
{"tenantId":"tn_abc123","personId":"p_maria"}
```

## `iam.remove_relation`

Remove a link between two members of a tenant (a guardian’s or a teacher’s access to a learner ends with it). An owner or admin; an agent’s removal waits for a person’s approval. A link that is not there changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/remove-relation` |
| MCP | `noema_iam_remove_relation` |
| Scopes | `iam:write` |
| Emits | `RelationRemoved` |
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
    "kind": {
      "enum": [
        "teacher_of",
        "guardian_of",
        "co_teacher"
      ]
    },
    "from": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "to": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "kind",
    "from",
    "to"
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
    "kind": {
      "enum": [
        "teacher_of",
        "guardian_of",
        "co_teacher"
      ]
    },
    "from": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "to": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "removed": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "kind",
    "from",
    "to",
    "removed"
  ],
  "additionalProperties": false
}
```

Example (admin): Not Ana’s teacher any more

```json
{"tenantId":"tn_abc123","kind":"teacher_of","from":"p_t","to":"p_ana"}
```

## `iam.request_guardian_consent`

Mark a learner as under the age of consent (until a day, when given) and ask one of their guardians to consent for them. A manager of the tenant, or the learner themselves.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/request-guardian-consent` |
| MCP | — |
| Scopes | `iam:write` |
| Emits | `GuardianConsentRequested` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purposes": {
      "type": "array",
      "items": {
        "enum": [
          "learning_data",
          "ai_features",
          "communications",
          "media",
          "research"
        ]
      },
      "minItems": 1,
      "maxItems": 5
    },
    "adultOn": {
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    }
  },
  "required": [
    "tenantId",
    "learnerId",
    "guardianId",
    "purposes"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "requestId": {
      "type": "string",
      "pattern": "^gq_[A-Za-z0-9_-]{6,64}$"
    },
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "guardianId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purposes": {
      "type": "array",
      "items": {
        "enum": [
          "learning_data",
          "ai_features",
          "communications",
          "media",
          "research"
        ]
      }
    },
    "adultOn": {
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    }
  },
  "required": [
    "requestId",
    "learnerId",
    "guardianId",
    "purposes"
  ],
  "additionalProperties": false
}
```

Example (admin): Ask a parent

```json
{"tenantId":"tn_abc123","learnerId":"p_learner","guardianId":"p_parent","purposes":["learning_data"],"adultOn":"2029-09-01"}
```

## `iam.reset_child_credential`

A lost card or a code someone saw: a new picture code, a new QR card, or both (the default). The old one no longer signs in, the card’s lock is lifted, and its version grows by one. Or `unlock`: the same codes, the card’s lock and every device’s count of wrong codes on it lifted, the version unchanged. Either way the class’s sign-in page resumes if it was paused. A teacher of the class or a manager.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/reset-child-credential` |
| MCP | `noema_iam_reset_child_credential` |
| Scopes | `iam:write` |
| Emits | `ChildCredentialReset` |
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "what": {
      "enum": [
        "picture",
        "qr",
        "both",
        "unlock"
      ]
    }
  },
  "required": [
    "tenantId",
    "classId",
    "personId"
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
    "cardName": {
      "type": "string"
    },
    "pictures": {
      "type": "array",
      "items": {
        "enum": [
          "apple",
          "ball",
          "bird",
          "boat",
          "car",
          "cat",
          "dog",
          "fish",
          "flower",
          "hat",
          "house",
          "kite",
          "moon",
          "star",
          "sun",
          "tree"
        ]
      }
    },
    "qrPath": {
      "type": "string"
    },
    "version": {
      "type": "integer",
      "minimum": 1
    },
    "locked": {
      "type": "boolean"
    },
    "lockedUntil": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "lastSignInAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "personId",
    "cardName",
    "version"
  ],
  "additionalProperties": false
}
```

Example (teacher): A lost QR card

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","personId":"p-123","what":"qr"}
```

## `iam.revoke_grant`

Take back a grant of a service principal at once: from now on it no longer allows its actions. Only an owner or admin of its tenant; revoking twice changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/revoke-grant` |
| MCP | `noema_iam_revoke_grant` |
| Scopes | `iam:write` |
| Emits | `GrantRevoked` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "grantId": {
      "type": "string",
      "pattern": "^gr_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "servicePrincipalId",
    "grantId"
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
      "pattern": "^gr_[A-Za-z0-9_-]{6,64}$"
    },
    "servicePrincipalId": {
      "type": "string",
      "pattern": "^sp_[A-Za-z0-9_-]{6,64}$"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "tenant.read",
          "tenant.update",
          "member.list",
          "member.manage",
          "relation.manage",
          "role.list",
          "service_principal.manage",
          "grant.issue",
          "learner.view",
          "learner.assess",
          "audit.read",
          "oversight.decide",
          "consent.manage",
          "dpa.sign",
          "retention.manage",
          "erasure.request",
          "webhook.manage",
          "unit.manage",
          "role.assign",
          "calendar.manage",
          "resource.manage",
          "resource.reserve",
          "class.staff",
          "enrolment.manage",
          "record.support",
          "library.approve",
          "announcement.publish",
          "learning.overview",
          "wellbeing.review",
          "wellbeing.counsel"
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
    "revokedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "servicePrincipalId",
    "actions",
    "createdAt",
    "revokedAt"
  ],
  "additionalProperties": false
}
```

Example (admin): The report may no longer read the tenant

```json
{"servicePrincipalId":"sp_abc123","grantId":"gr_abc123"}
```

## `iam.revoke_role`

End a role given in a unit: from now on it allows nothing, there or below. Whoever may give roles in that unit; ending it twice changes nothing.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/revoke-role` |
| MCP | `noema_iam_revoke_role` |
| Scopes | `iam:write` |
| Emits | `RoleRevoked` |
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
    "unitRoleId": {
      "type": "string",
      "pattern": "^ur_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "unitRoleId"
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
      "pattern": "^ur_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "unitId": {
      "type": "string",
      "pattern": "^ou_[A-Za-z0-9_-]{6,64}$"
    },
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "role": {
      "type": "string",
      "pattern": "^(admin|teacher|staff|counsellor|wellbeing_reviewer|rl_[A-Za-z0-9_-]{6,64})$"
    },
    "roleName": {
      "type": "string"
    },
    "actions": {
      "type": "array",
      "items": {
        "enum": [
          "unit.manage",
          "role.assign",
          "calendar.manage",
          "resource.manage",
          "resource.reserve",
          "class.staff",
          "learner.view",
          "learner.assess",
          "enrolment.manage",
          "record.support",
          "library.approve",
          "announcement.publish",
          "learning.overview",
          "wellbeing.review",
          "wellbeing.counsel"
        ]
      }
    },
    "grantedBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "grantedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "revokedAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "unitId",
    "personId",
    "role",
    "actions",
    "grantedAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Maria no longer heads maths

```json
{"tenantId":"tn_abc123","unitRoleId":"ur_abc12345"}
```

## `iam.set_display_name`

Set the name the caller is shown by in a tenant (1–80 characters). Only the member themselves; it goes with their account when they are erased.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/set-display-name` |
| MCP | `noema_iam_set_display_name` |
| Scopes | `iam:write` |
| Emits | `MembershipChanged` |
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
    "displayName": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "displayName"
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
    "displayName": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80,
      "pattern": "\\S"
    }
  },
  "required": [
    "tenantId",
    "displayName"
  ],
  "additionalProperties": false
}
```

Example (learner): Call me Ana P.

```json
{"tenantId":"tn_abc123","displayName":"Ana P."}
```

## `iam.set_member_role`

Give a member of a tenant their roles (all of them, replacing the old). An owner or admin; only an owner gives or takes the role owner (handing the tenant over), and the last owner keeps it.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/set-member-role` |
| MCP | `noema_iam_set_member_role` |
| Scopes | `iam:write` |
| Emits | `MembershipChanged` |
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
    "roles": {
      "type": "array",
      "items": {
        "enum": [
          "owner",
          "admin",
          "teacher",
          "staff",
          "learner",
          "guardian"
        ]
      },
      "minItems": 1,
      "maxItems": 6
    }
  },
  "required": [
    "tenantId",
    "personId",
    "roles"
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
    "personId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "roles": {
      "type": "array",
      "items": {
        "enum": [
          "owner",
          "admin",
          "teacher",
          "staff",
          "learner",
          "guardian"
        ]
      }
    }
  },
  "required": [
    "tenantId",
    "personId",
    "roles"
  ],
  "additionalProperties": false
}
```

Example (admin): Make Maria a teacher

```json
{"tenantId":"tn_abc123","personId":"p_maria","roles":["teacher"]}
```

## `iam.switch_membership`

Make one of the caller’s active memberships the one they work in.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/switch-membership` |
| MCP | `noema_iam_switch_membership` |
| Scopes | `iam:write` |
| Emits | `MembershipChanged` |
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
    "tenantName": {
      "type": "string"
    },
    "tenantKind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "roles": {
      "type": "array",
      "items": {
        "enum": [
          "owner",
          "admin",
          "teacher",
          "staff",
          "learner",
          "guardian"
        ]
      },
      "minItems": 1
    },
    "status": {
      "enum": [
        "active",
        "invited",
        "suspended",
        "ended"
      ]
    },
    "active": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "roles",
    "status",
    "active"
  ],
  "additionalProperties": false
}
```

Example (teacher): Switch to my school

```json
{"tenantId":"tn_abc123"}
```

## `iam.test_sso`

Test a connection before people rely on it: the server has its provider switched on; a SAML provider’s metadata answers with an entity id, an https sign-in address and a signing certificate that has not ended (a warning 30 days before); an OpenID provider’s discovery names the same issuer and https endpoints; each domain’s TXT record is there (a domain found is verified from now on). A SAML provider is registered with Supabase Auth when it passes. An owner or admin.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/test-sso` |
| MCP | `noema_iam_test_sso` |
| Scopes | `iam:write` |
| Emits | `SsoTested` |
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
    "connectionId": {
      "type": "string",
      "pattern": "^sso_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "connectionId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "connectionId": {
      "type": "string",
      "pattern": "^sso_[A-Za-z0-9_-]{6,64}$"
    },
    "ok": {
      "type": "boolean"
    },
    "at": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "checks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "code": {
            "type": "string"
          },
          "status": {
            "enum": [
              "ok",
              "warning",
              "failed"
            ]
          },
          "params": {
            "type": "object",
            "properties": {},
            "additionalProperties": {
              "type": "string"
            }
          }
        },
        "required": [
          "code",
          "status"
        ],
        "additionalProperties": false
      }
    },
    "connection": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^sso_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
        },
        "kind": {
          "enum": [
            "google",
            "microsoft",
            "saml",
            "oidc"
          ]
        },
        "name": {
          "type": "string"
        },
        "status": {
          "enum": [
            "active",
            "disabled"
          ]
        },
        "domains": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "domain": {
                "type": "string"
              },
              "verified": {
                "type": "boolean"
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
              "verifiedAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "domain",
              "verified",
              "record"
            ],
            "additionalProperties": false
          }
        },
        "defaultRole": {
          "enum": [
            "learner",
            "teacher",
            "staff"
          ]
        },
        "provider": {
          "type": "string"
        },
        "providerId": {
          "type": "string"
        },
        "providerOn": {
          "type": "boolean"
        },
        "saml": {
          "type": "object",
          "properties": {
            "metadataUrl": {
              "type": "string"
            },
            "metadataGiven": {
              "type": "boolean"
            }
          },
          "additionalProperties": false
        },
        "oidc": {
          "type": "object",
          "properties": {
            "issuer": {
              "type": "string"
            },
            "clientId": {
              "type": "string"
            },
            "secretKept": {
              "type": "boolean"
            }
          },
          "required": [
            "issuer",
            "clientId",
            "secretKept"
          ],
          "additionalProperties": false
        },
        "hostedDomain": {
          "type": "string"
        },
        "directoryTenant": {
          "type": "string"
        },
        "lastTest": {
          "type": "object",
          "properties": {
            "at": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
            },
            "ok": {
              "type": "boolean"
            },
            "checks": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "code": {
                    "type": "string"
                  },
                  "status": {
                    "enum": [
                      "ok",
                      "warning",
                      "failed"
                    ]
                  },
                  "params": {
                    "type": "object",
                    "properties": {},
                    "additionalProperties": {
                      "type": "string"
                    }
                  }
                },
                "required": [
                  "code",
                  "status"
                ],
                "additionalProperties": false
              }
            }
          },
          "required": [
            "at",
            "ok",
            "checks"
          ],
          "additionalProperties": false
        },
        "scim": {
          "type": "object",
          "properties": {
            "url": {
              "type": "string"
            },
            "tokens": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "prefix": {
                    "type": "string"
                  },
                  "createdAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  },
                  "lastUsedAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  },
                  "revokedAt": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                  }
                },
                "required": [
                  "prefix",
                  "createdAt"
                ],
                "additionalProperties": false
              }
            },
            "token": {
              "type": "string"
            }
          },
          "required": [
            "url",
            "tokens"
          ],
          "additionalProperties": false
        },
        "updatedAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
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
        "domains",
        "defaultRole",
        "provider",
        "providerOn",
        "scim",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "connectionId",
    "ok",
    "at",
    "checks"
  ],
  "additionalProperties": false
}
```

Example (admin): Does our SAML sign-in work?

```json
{"tenantId":"tn_abc123","connectionId":"sso_abc123"}
```

## `iam.withdraw_consent`

Withdraw consent for one purpose: from the next event on, nothing is processed for it. The learner or a guardian of theirs, at any time.

| | |
|---|---|
| Kind | command |
| Context | C1 |
| Version | 1.0.0 |
| HTTP | `POST /v1/iam/withdraw-consent` |
| MCP | — |
| Scopes | `iam:write` |
| Emits | `ConsentWithdrawn` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128
    },
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    }
  },
  "required": [
    "tenantId",
    "learnerId",
    "purpose"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "purpose": {
      "enum": [
        "learning_data",
        "ai_features",
        "communications",
        "media",
        "research"
      ]
    },
    "withdrawn": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^cs_[A-Za-z0-9_-]{6,64}$"
      }
    }
  },
  "required": [
    "purpose",
    "withdrawn"
  ],
  "additionalProperties": false
}
```

Example (guardian): Stop AI features

```json
{"tenantId":"tn_abc123","learnerId":"p_learner","purpose":"ai_features"}
```
