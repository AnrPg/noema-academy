# Content library

Generated from the operation registry. Do not edit.

## `library.tag_distractor`

Propose an error tag for a wrong option (a failure subtype and/or a misconception); a person approves it before the pack changes.

| | |
|---|---|
| Kind | command |
| Context | C6 |
| Version | 1.0.0 |
| HTTP | `POST /v1/library/tag-distractor` |
| MCP | — |
| Scopes | `library:write` |
| Emits | `DistractorTagged` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found` |
| Runs | device |

Input:

```json
{
  "type": "object",
  "properties": {
    "subject": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "exercise": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "option": {
      "type": "integer",
      "minimum": 0
    },
    "failure": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]*$"
    },
    "misconception": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "why": {
      "type": "string",
      "maxLength": 1000
    }
  },
  "required": [
    "subject",
    "exercise",
    "option"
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
    "status": {
      "enum": [
        "proposed",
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
}
```

Example (agent): The Quality agent proposes a tag

```json
{"subject":"dna","exercise":"ch2-q4","option":2,"failure":"near_neighbor_swap"}
```

Example (agent): A tag naming nothing

```json
{"subject":"dna","exercise":"ch2-q4","option":2}
```
