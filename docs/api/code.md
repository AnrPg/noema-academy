# code

Generated from the operation registry. Do not edit.

## `code.run_server`

Run a program in a language the browser cannot run (Go, Rust, Java, C/C++ …) on the server runner and answer what it printed.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/code/run-server` |
| MCP | — |
| Scopes | `code:write` |
| Emits | `CodeRanOnServer` |
| Errors | `auth.forbidden`, `dependency.timeout`, `input.constraint`, `input.invalid`, `rate.limited`, `runner.busy`, `runner.unavailable`, `sandbox.failed` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "language": {
      "enum": [
        "go",
        "rust",
        "java",
        "c",
        "cpp",
        "csharp",
        "kotlin",
        "ruby",
        "php",
        "r",
        "bash",
        "python-ml"
      ]
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string",
            "pattern": "^(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\\/){0,4}[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$",
            "maxLength": 200
          },
          "text": {
            "type": "string",
            "maxLength": 921600
          }
        },
        "required": [
          "path",
          "text"
        ],
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 64
    },
    "entry": {
      "type": "string",
      "pattern": "^(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\\/){0,4}[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$",
      "maxLength": 200,
      "description": "the file to run (default: the language’s entry, main.go, Main.java …)"
    },
    "stdin": {
      "type": "string",
      "maxLength": 65536
    },
    "args": {
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 256
      },
      "maxItems": 32
    },
    "limits": {
      "type": "object",
      "properties": {
        "wallMs": {
          "type": "integer",
          "minimum": 100,
          "maximum": 60000
        },
        "compileMs": {
          "type": "integer",
          "minimum": 0,
          "maximum": 120000
        },
        "memoryMb": {
          "type": "integer",
          "minimum": 16,
          "maximum": 4096
        },
        "outputKb": {
          "type": "integer",
          "minimum": 1,
          "maximum": 256
        }
      },
      "additionalProperties": false,
      "description": "less than the language allows; more is lowered to its limit"
    },
    "activityId": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]{1,60}$",
      "description": "the coding activity the run belongs to, for the event"
    }
  },
  "required": [
    "language",
    "files"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "phase": {
      "enum": [
        "compile",
        "run"
      ],
      "description": "the step the run ended in: a compile error ends in compile"
    },
    "exitCode": {
      "type": [
        "integer",
        "null"
      ],
      "description": "null: killed before it said (time, memory)"
    },
    "signal": {
      "type": "string",
      "description": "the signal that killed it (SIGKILL)"
    },
    "stdout": {
      "type": "string"
    },
    "stderr": {
      "type": "string"
    },
    "truncated": {
      "type": "boolean",
      "description": "stdout or stderr was cut at the output limit"
    },
    "timedOut": {
      "type": "boolean"
    },
    "oom": {
      "type": "boolean",
      "description": "it ran out of memory"
    },
    "wallMs": {
      "type": "integer",
      "minimum": 0
    },
    "compileMs": {
      "type": "integer",
      "minimum": 0
    },
    "runMs": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "phase",
    "exitCode",
    "stdout",
    "stderr",
    "truncated",
    "timedOut",
    "oom",
    "wallMs"
  ],
  "additionalProperties": false
}
```

Example (learner): Hello in Go

```json
{"language":"go","files":[{"path":"main.go","text":"package main\n\nimport \"fmt\"\n\nfunc main() { fmt.Println(\"hello\") }\n"}]}
```

Example (learner): No runner in this deployment

```json
{"language":"rust","files":[{"path":"main.rs","text":"fn main() {}\n"}]}
```
