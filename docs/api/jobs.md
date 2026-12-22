# Jobs

Generated from the operation registry. Do not edit.

## `jobs.cancel`

Cancel a queued or running job; a finished job is left as it is.

| | |
|---|---|
| Kind | command |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `POST /v1/jobs/cancel` |
| MCP | — |
| Scopes | `jobs:write` |
| Emits | `JobCancelled` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 1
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
      "type": "string"
    },
    "state": {
      "enum": [
        "cancelled",
        "done",
        "failed"
      ]
    }
  },
  "required": [
    "id",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): Cancel a rebuild

```json
{"id":"job_1"}
```

## `jobs.get`

The state, progress and result of a job (an operation of kind job returns its handle).

| | |
|---|---|
| Kind | query |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `GET /v1/jobs/get` |
| MCP | — |
| Scopes | `jobs:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "minLength": 1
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
      "type": "string"
    },
    "operation": {
      "type": "string"
    },
    "state": {
      "enum": [
        "queued",
        "running",
        "done",
        "failed",
        "cancelled"
      ]
    },
    "progress": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "result": {
      "type": "object",
      "description": "the operation result when done"
    },
    "error": {
      "type": "object",
      "description": "problem details when failed"
    }
  },
  "required": [
    "id",
    "operation",
    "state"
  ],
  "additionalProperties": false
}
```

Example (learner): A running rebuild

```json
{"id":"job_1"}
```

## `jobs.list`

The jobs of the caller, newest first.

| | |
|---|---|
| Kind | query |
| Context | C22 |
| Version | 1.0.0 |
| HTTP | `GET /v1/jobs/list` |
| MCP | — |
| Scopes | `jobs:read` |
| Emits | — |
| Errors | `auth.forbidden`, `input.invalid` |
| Runs | both |

Input:

```json
{
  "type": "object",
  "properties": {
    "state": {
      "enum": [
        "queued",
        "running",
        "done",
        "failed",
        "cancelled"
      ]
    },
    "cursor": {
      "type": "string"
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
    "jobs": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string"
          },
          "operation": {
            "type": "string"
          },
          "state": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "operation",
          "state"
        ],
        "additionalProperties": false
      }
    },
    "next": {
      "type": "string"
    }
  },
  "required": [
    "jobs"
  ],
  "additionalProperties": false
}
```

Example (learner): Running jobs

```json
{"state":"running"}
```
