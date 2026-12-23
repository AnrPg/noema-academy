# plan

Generated from the operation registry. Do not edit.

## `plan.add_reteach`

Plan a lesson to teach something again (a subject, an exercise and its wrong answer, a misconception or a failure subtype) for a group of the class’s learners, or the whole class. By a teacher of the class or a manager; never changed.

| | |
|---|---|
| Kind | command |
| Context | C5 |
| Version | 1.0.0 |
| HTTP | `POST /v1/plan/add-reteach` |
| MCP | — |
| Scopes | `plan:write` |
| Emits | `ReteachAdded` |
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
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "item": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "choice": {
      "type": "string",
      "pattern": "^[^\\u0000-\\u001f]{1,100}$"
    },
    "misconception": {
      "type": "string",
      "pattern": "^[^\\u0000-\\u001f]{1,120}$"
    },
    "failure": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]{0,63}$"
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "maxItems": 200
    },
    "plannedFor": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "tenantId",
    "classId",
    "title"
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
      "pattern": "^rt_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "pattern": "^tn_[A-Za-z0-9_-]{6,64}$"
    },
    "classId": {
      "type": "string",
      "pattern": "^cl_[A-Za-z0-9_-]{6,64}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "subject": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "item": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,120}$"
    },
    "choice": {
      "type": "string",
      "pattern": "^[^\\u0000-\\u001f]{1,100}$"
    },
    "misconception": {
      "type": "string",
      "pattern": "^[^\\u0000-\\u001f]{1,120}$"
    },
    "failure": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]{0,63}$"
    },
    "learners": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "maxItems": 200
    },
    "plannedFor": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "madeBy": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "madeAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "classId",
    "title",
    "learners",
    "madeBy",
    "madeAt"
  ],
  "additionalProperties": false
}
```

Example (teacher): Five learners who still pick option 1

```json
{"tenantId":"tn_abc123","classId":"cl_abc123","title":"Heat is not a substance","subject":"phys","item":"ch3-q2","choice":"1","learners":["u_a","u_b","u_c","u_d","u_e"],"plannedFor":"2027-02-08T09:00:00Z"}
```
