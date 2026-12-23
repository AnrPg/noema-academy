# report

Generated from the operation registry. Do not edit.

## `report.get_outcome_progress`

Progress on the learning outcomes the grades of a class are tagged with: per learner and outcome, how many entries, their mean in basis points, and whether it is mastered (at or above the class’s threshold). Read as the gradebook is.

| | |
|---|---|
| Kind | query |
| Context | C8 |
| Version | 1.0.0 |
| HTTP | `GET /v1/report/get-outcome-progress` |
| MCP | — |
| Scopes | `report:read` |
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
    "learnerId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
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
    "mastery": {
      "type": "integer",
      "minimum": 7500,
      "maximum": 9500
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "learnerId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "outcomes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "outcome": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9_.:-]{1,80}$"
                },
                "entries": {
                  "type": "integer",
                  "minimum": 0
                },
                "mean": {
                  "type": "integer",
                  "minimum": 0,
                  "maximum": 10000
                },
                "mastered": {
                  "type": "boolean"
                }
              },
              "required": [
                "outcome",
                "entries",
                "mean",
                "mastered"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "learnerId",
          "outcomes"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "mastery",
    "learners"
  ],
  "additionalProperties": false
}
```

Example (teacher): The class’s outcomes

```json
{"tenantId":"tn_abc123","classId":"cl_abc123"}
```
