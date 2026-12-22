# org

Generated from the operation registry. Do not edit.

## `org.create_tenant`

Create a tenant (a tutor’s practice, a centre, a school or a university) with its kind’s defaults; the caller becomes its owner. A person may create a tutor’s practice (up to 30 people); the other kinds are created by the platform.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/create-tenant` |
| MCP | `noema_org_create_tenant` |
| Scopes | `org:write` |
| Emits | `TenantCreated` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Za-z]{2}$"
    }
  },
  "required": [
    "kind",
    "name",
    "country"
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
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Z]{2}$"
    },
    "status": {
      "enum": [
        "active",
        "suspended"
      ]
    },
    "enabled": {
      "type": "boolean"
    },
    "maxMembers": {
      "type": "integer",
      "minimum": 1
    },
    "structure": {
      "enum": [
        "single",
        "units"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "kind",
    "name",
    "country",
    "status",
    "enabled",
    "maxMembers",
    "structure",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): A private tutor sets up their practice

```json
{"kind":"tutor","name":"Maria’s Greek lessons","country":"GR"}
```

Example (teacher): A school needs the platform

```json
{"kind":"school","name":"Lyceum","country":"GR"}
```

## `org.get_tenant`

One tenant the caller belongs to; any other tenant answers as not found.

| | |
|---|---|
| Kind | query |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `GET /v1/org/get-tenant` |
| MCP | `noema_org_get_tenant` |
| Scopes | `org:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "id"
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
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Z]{2}$"
    },
    "status": {
      "enum": [
        "active",
        "suspended"
      ]
    },
    "enabled": {
      "type": "boolean"
    },
    "maxMembers": {
      "type": "integer",
      "minimum": 1
    },
    "structure": {
      "enum": [
        "single",
        "units"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "kind",
    "name",
    "country",
    "status",
    "enabled",
    "maxMembers",
    "structure",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Read my practice

```json
{"id":"tn_abc123"}
```

## `org.update_tenant`

Change a tenant’s name, country, status or switch (enabled: false hides its institution features; the data stays). Only its owner or an admin; refused when the revision moved on.

| | |
|---|---|
| Kind | command |
| Context | C2 |
| Version | 1.0.0 |
| HTTP | `POST /v1/org/update-tenant` |
| MCP | `noema_org_update_tenant` |
| Scopes | `org:write` |
| Emits | `TenantUpdated` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found`, `state.stale_revision` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Za-z]{2}$"
    },
    "enabled": {
      "type": "boolean"
    },
    "status": {
      "enum": [
        "active",
        "suspended"
      ]
    }
  },
  "required": [
    "id",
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
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "kind": {
      "enum": [
        "tutor",
        "centre",
        "school",
        "university"
      ]
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120,
      "pattern": "\\S"
    },
    "country": {
      "type": "string",
      "pattern": "^[A-Z]{2}$"
    },
    "status": {
      "enum": [
        "active",
        "suspended"
      ]
    },
    "enabled": {
      "type": "boolean"
    },
    "maxMembers": {
      "type": "integer",
      "minimum": 1
    },
    "structure": {
      "enum": [
        "single",
        "units"
      ]
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "createdAt": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "id",
    "kind",
    "name",
    "country",
    "status",
    "enabled",
    "maxMembers",
    "structure",
    "revision"
  ],
  "additionalProperties": false
}
```

Example (teacher): Rename the practice

```json
{"id":"tn_abc123","revision":1,"name":"Greek with Maria"}
```
