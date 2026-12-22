# Operation registry

Generated from the operation registry. Do not edit.

## `ops.describe`

The full descriptor of one operation: input and output schemas, errors, events, examples.

| | |
|---|---|
| Kind | query |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `GET /v1/ops/describe` |
| MCP | `noema_ops_describe` |
| Scopes | `ops:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `ops.unknown` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "name": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9]*\\.[a-z][a-z0-9_]*$"
    }
  },
  "required": [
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
    "descriptor": {
      "type": "object",
      "description": "an OperationDescriptor"
    }
  },
  "required": [
    "descriptor"
  ],
  "additionalProperties": false
}
```

Example (agent): Describe a query

```json
{"name":"platform.get_effective_setting"}
```

## `ops.search`

Find operations by words, context, kind or audience, without loading the whole registry.

| | |
|---|---|
| Kind | query |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `GET /v1/ops/search` |
| MCP | `noema_ops_search` |
| Scopes | `ops:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "q": {
      "type": "string",
      "maxLength": 200
    },
    "context": {
      "type": "string",
      "pattern": "^C[0-9]{1,2}$"
    },
    "kind": {
      "enum": [
        "query",
        "command",
        "job"
      ]
    },
    "audience": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 50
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
    "operations": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string"
          },
          "kind": {
            "enum": [
              "query",
              "command",
              "job"
            ]
          },
          "context": {
            "type": "string"
          },
          "summary": {
            "type": "string"
          }
        },
        "required": [
          "name",
          "kind",
          "context",
          "summary"
        ],
        "additionalProperties": false
      }
    },
    "total": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "operations",
    "total"
  ],
  "additionalProperties": false
}
```

Example (agent): Settings operations

```json
{"q":"setting"}
```
