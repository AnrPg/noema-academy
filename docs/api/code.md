# code

Generated from the operation registry. Do not edit.

## `code.close_workspace`

Close the learner’s workspace: it is removed with its files (Restart workspace closes it and opens a new one).

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/code/close-workspace` |
| MCP | — |
| Scopes | `code:write` |
| Emits | `WorkspaceClosed` |
| Errors | `auth.forbidden`, `input.invalid`, `runner.unavailable` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "workspaceId": {
      "type": "string",
      "pattern": "^[a-z0-9]{20}$"
    }
  },
  "required": [
    "workspaceId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "closed": {
      "type": "boolean"
    }
  },
  "required": [
    "closed"
  ],
  "additionalProperties": false
}
```

Example (learner): Close

```json
{"workspaceId":"k3j9x0q2m8w1v7c5b4n6"}
```

## `code.open_workspace`

Open the learner’s terminal workspace for a tool task (or get the open one back) and a one-time ticket for its terminal.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/code/open-workspace` |
| MCP | — |
| Scopes | `code:write` |
| Emits | `WorkspaceOpened` |
| Errors | `auth.forbidden`, `dependency.unavailable`, `input.constraint`, `input.invalid`, `rate.limited`, `runner.busy`, `runner.unavailable`, `sandbox.failed`, `workspace.closed` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "activityId": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]{1,60}$"
    },
    "publisher": {
      "type": "string",
      "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
      "description": "the published pack the task comes from (its publisher), with subject"
    },
    "subject": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]{1,60}$",
      "description": "the published pack’s id, with publisher"
    },
    "kind": {
      "enum": [
        "terminal",
        "desktop"
      ],
      "description": "when given, the image must be of this kind (desktop: default image desktop)"
    },
    "workspaceId": {
      "type": "string",
      "pattern": "^[a-z0-9]{20}$",
      "description": "reconnect to this workspace only (Reconnect)"
    },
    "image": {
      "enum": [
        "workspace",
        "bash",
        "desktop",
        "blender",
        "wireshark"
      ],
      "description": "the workspace image the task names (default workspace; a desktop task: desktop)"
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "path": {
            "type": "string",
            "pattern": "^(?!\\.noema(?:\\/|$))(?!.*(?:^|\\/)\\.\\.?(?:\\/|$))[A-Za-z0-9._+-]+(?:\\/[A-Za-z0-9._+-]+)*$",
            "maxLength": 200
          },
          "text": {
            "type": "string",
            "maxLength": 262144
          }
        },
        "required": [
          "path",
          "text"
        ],
        "additionalProperties": false
      },
      "maxItems": 64,
      "description": "the task’s starting files (at most 256 KB in all)"
    },
    "cwd": {
      "type": "string",
      "pattern": "^(?:[A-Za-z0-9._+-]+(?:\\/[A-Za-z0-9._+-]+)*)?$",
      "maxLength": 200,
      "description": "where the terminal starts, under the home"
    }
  },
  "required": [
    "activityId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "workspace": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z0-9]{20}$"
        },
        "status": {
          "enum": [
            "starting",
            "on",
            "idle",
            "closed"
          ],
          "description": "idle: no typing for 13 min, it closes in 2 min"
        },
        "image": {
          "enum": [
            "workspace",
            "bash",
            "desktop",
            "blender",
            "wireshark"
          ]
        },
        "activity": {
          "type": "string"
        },
        "startedAt": {
          "type": "integer",
          "minimum": 0
        },
        "lastActiveAt": {
          "type": "integer",
          "minimum": 0
        },
        "idleAt": {
          "type": "integer",
          "minimum": 0,
          "description": "when it closes if nobody types (epoch ms)"
        },
        "closesAt": {
          "type": "integer",
          "minimum": 0,
          "description": "when it closes in any case, 2 h after it opened (epoch ms)"
        },
        "end": {
          "enum": [
            "idle",
            "cap",
            "closed",
            "replaced",
            "failed"
          ]
        },
        "kind": {
          "enum": [
            "terminal",
            "desktop"
          ],
          "description": "left out: terminal"
        },
        "streams": {
          "type": "array",
          "items": {
            "enum": [
              "selkies",
              "kasmvnc"
            ]
          },
          "description": "a desktop: the streams it serves, the preferred first"
        }
      },
      "required": [
        "id",
        "status",
        "image",
        "activity",
        "startedAt",
        "lastActiveAt",
        "idleAt",
        "closesAt"
      ],
      "additionalProperties": false
    },
    "workspaceId": {
      "type": "string",
      "pattern": "^[a-z0-9]{20}$"
    },
    "reused": {
      "type": "boolean",
      "description": "the workspace was open already (its files are as the learner left them)"
    },
    "ticket": {
      "type": "string",
      "description": "a terminal’s (a desktop gets a ticket per stream: code.stream_ticket)"
    },
    "path": {
      "type": "string",
      "description": "the terminal WebSocket’s path on the API, with the ticket"
    },
    "expiresAt": {
      "type": "integer",
      "minimum": 0,
      "description": "the ticket is good until then (epoch ms)"
    },
    "streams": {
      "type": "array",
      "items": {
        "enum": [
          "selkies",
          "kasmvnc"
        ]
      },
      "description": "a desktop: the streams it serves here (selkies only where the API has a TURN server)"
    }
  },
  "required": [
    "workspace",
    "workspaceId",
    "reused"
  ],
  "additionalProperties": false
}
```

Example (learner): A Git task

```json
{"activityId":"git-first-commit","image":"workspace","files":[{"path":"project/README.md","text":"# My project\n"}],"cwd":"project"}
```

Example (learner): A desktop (a streamed program)

```json
{"activityId":"blender-first-cube","kind":"desktop","image":"desktop"}
```

Example (learner): Reconnect to a workspace that closed

```json
{"activityId":"git-first-commit","workspaceId":"k3j9x0q2m8w1v7c5b4n6"}
```

Example (learner): No runner in this deployment

```json
{"activityId":"git-first-commit"}
```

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

## `code.stream_ice`

The ICE servers of a desktop’s WebRTC stream (Selkies): our TURN server with credentials good while the desktop is open.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/code/stream-ice` |
| MCP | — |
| Scopes | `code:write` |
| Emits | `TurnCredentialsIssued` |
| Errors | `auth.forbidden`, `input.invalid`, `rate.limited`, `runner.unavailable`, `workspace.closed` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "workspaceId": {
      "type": "string",
      "pattern": "^[a-z0-9]{20}$",
      "description": "the desktop the stream is of"
    }
  },
  "required": [
    "workspaceId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "iceServers": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "urls": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "username": {
            "type": "string"
          },
          "credential": {
            "type": "string",
            "description": "the TURN REST scheme’s: good until expiresAt"
          }
        },
        "required": [
          "urls"
        ],
        "additionalProperties": false
      }
    },
    "iceTransportPolicy": {
      "enum": [
        "relay",
        "all"
      ]
    },
    "expiresAt": {
      "type": "integer",
      "minimum": 0,
      "description": "the credentials are good until then (epoch ms)"
    }
  },
  "required": [
    "iceServers",
    "iceTransportPolicy",
    "expiresAt"
  ],
  "additionalProperties": false
}
```

Example (learner): TURN over UDP and over TLS on 443

```json
{"workspaceId":"d3j9x0q2m8w1v7c5b4n6"}
```

## `code.stream_test`

Test my connection: a stream of a small test desktop of the learner’s own, and a one-time ticket for it.

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/code/stream-test` |
| MCP | — |
| Scopes | `code:write` |
| Emits | `WorkspaceOpened`, `StreamTicketIssued` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `rate.limited`, `runner.busy`, `runner.unavailable`, `sandbox.failed` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "purpose": {
      "enum": [
        "selkies",
        "kasmvnc"
      ],
      "description": "selkies (WebRTC) or kasmvnc (RFB over a WebSocket)"
    }
  },
  "required": [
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
    "path": {
      "type": "string",
      "description": "the stream WebSocket’s path on the API, with the ticket (/v1/workspaces/stream/<kind>?ticket=…)"
    },
    "ticket": {
      "type": "string"
    },
    "expiresAt": {
      "type": "integer",
      "minimum": 0,
      "description": "the ticket is good until then (epoch ms), once"
    },
    "purpose": {
      "enum": [
        "selkies",
        "kasmvnc"
      ],
      "description": "selkies (WebRTC) or kasmvnc (RFB over a WebSocket)"
    },
    "workspaceId": {
      "type": "string",
      "pattern": "^[a-z0-9]{20}$"
    },
    "streams": {
      "type": "array",
      "items": {
        "enum": [
          "selkies",
          "kasmvnc"
        ]
      }
    }
  },
  "required": [
    "path",
    "ticket",
    "expiresAt",
    "purpose",
    "workspaceId",
    "streams"
  ],
  "additionalProperties": false
}
```

Example (learner): KasmVNC

```json
{"purpose":"kasmvnc"}
```

Example (learner): No runner in this deployment

```json
{"purpose":"kasmvnc"}
```

## `code.stream_ticket`

A one-time ticket for one stream of the learner’s desktop workspace (Selkies’ signalling or KasmVNC’s WebSocket).

| | |
|---|---|
| Kind | command |
| Context | C13 |
| Version | 1.0.0 |
| HTTP | `POST /v1/code/stream-ticket` |
| MCP | — |
| Scopes | `code:write` |
| Emits | `StreamTicketIssued` |
| Errors | `auth.forbidden`, `input.invalid`, `rate.limited`, `runner.unavailable`, `workspace.closed` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "workspaceId": {
      "type": "string",
      "pattern": "^[a-z0-9]{20}$"
    },
    "purpose": {
      "enum": [
        "selkies",
        "kasmvnc"
      ],
      "description": "selkies (WebRTC) or kasmvnc (RFB over a WebSocket)"
    }
  },
  "required": [
    "workspaceId",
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
    "path": {
      "type": "string",
      "description": "the stream WebSocket’s path on the API, with the ticket (/v1/workspaces/stream/<kind>?ticket=…)"
    },
    "ticket": {
      "type": "string"
    },
    "expiresAt": {
      "type": "integer",
      "minimum": 0,
      "description": "the ticket is good until then (epoch ms), once"
    },
    "purpose": {
      "enum": [
        "selkies",
        "kasmvnc"
      ],
      "description": "selkies (WebRTC) or kasmvnc (RFB over a WebSocket)"
    },
    "workspaceId": {
      "type": "string",
      "pattern": "^[a-z0-9]{20}$"
    }
  },
  "required": [
    "path",
    "ticket",
    "expiresAt",
    "purpose",
    "workspaceId"
  ],
  "additionalProperties": false
}
```

Example (learner): KasmVNC

```json
{"workspaceId":"d3j9x0q2m8w1v7c5b4n6","purpose":"kasmvnc"}
```

Example (learner): A workspace that closed

```json
{"workspaceId":"d3j9x0q2m8w1v7c5b4n6","purpose":"selkies"}
```
