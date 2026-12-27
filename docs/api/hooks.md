# hooks

Generated from the operation registry. Do not edit.

## `hooks.list`

The tenant's webhook subscriptions, newest first, each with its latest deliveries (what was sent, when, the endpoint's answer), and the event kinds a subscription may name.

| | |
|---|---|
| Kind | query |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `GET /v1/hooks/list` |
| MCP | — |
| Scopes | `hooks:read` |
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
      "minLength": 1,
      "maxLength": 64
    },
    "deliveries": {
      "type": "integer",
      "minimum": 0,
      "maximum": 50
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
    "subscriptions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "subscription": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "pattern": "^wh_[A-Za-z0-9_-]{6,64}$"
              },
              "tenantId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 64
              },
              "url": {
                "type": "string",
                "minLength": 9,
                "maxLength": 2000,
                "pattern": "^https://"
              },
              "events": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "description": {
                "type": "string",
                "maxLength": 200
              },
              "status": {
                "enum": [
                  "active",
                  "disabled"
                ]
              },
              "disabledReason": {
                "enum": [
                  "unsubscribed",
                  "gone",
                  "failing"
                ]
              },
              "createdBy": {
                "type": "string"
              },
              "createdAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              },
              "disabledAt": {
                "type": "string",
                "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
              }
            },
            "required": [
              "id",
              "tenantId",
              "url",
              "events",
              "description",
              "status",
              "createdBy",
              "createdAt"
            ],
            "additionalProperties": false
          },
          "deliveries": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string"
                },
                "eventId": {
                  "type": "string"
                },
                "eventType": {
                  "type": "string"
                },
                "replay": {
                  "type": "boolean"
                },
                "status": {
                  "enum": [
                    "pending",
                    "sending",
                    "sent",
                    "failed",
                    "cancelled"
                  ]
                },
                "attempts": {
                  "type": "integer",
                  "minimum": 0
                },
                "dueAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "sentAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                },
                "lastStatus": {
                  "type": "integer",
                  "minimum": 100,
                  "maximum": 599
                },
                "createdAt": {
                  "type": "string",
                  "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
                }
              },
              "required": [
                "id",
                "eventId",
                "eventType",
                "replay",
                "status",
                "attempts",
                "dueAt",
                "createdAt"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "subscription",
          "deliveries"
        ],
        "additionalProperties": false
      }
    },
    "events": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "subscriptions",
    "events"
  ],
  "additionalProperties": false
}
```

Example (admin): Our webhooks

```json
{"tenantId":"tn_school1"}
```

## `hooks.replay`

Send events again to a subscription, with the same webhook-id (so your endpoint knows them): those named, or all since a time (only the failed ones, if you ask), at most 1000.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/hooks/replay` |
| MCP | — |
| Scopes | `hooks:write` |
| Emits | `WebhookReplayed` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "tenantId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "subscriptionId": {
      "type": "string",
      "pattern": "^wh_[A-Za-z0-9_-]{6,64}$"
    },
    "eventIds": {
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200
      },
      "minItems": 1,
      "maxItems": 100
    },
    "since": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "failedOnly": {
      "type": "boolean"
    }
  },
  "required": [
    "tenantId",
    "subscriptionId"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "replayed": {
      "type": "integer",
      "minimum": 0
    }
  },
  "required": [
    "replayed"
  ],
  "additionalProperties": false
}
```

Example (admin): What failed since Monday

```json
{"tenantId":"tn_school1","subscriptionId":"wh_abcdef12","since":"2026-12-21T00:00:00Z","failedOnly":true}
```

## `hooks.subscribe`

Send the tenant's events of the kinds named to an https endpoint of yours, signed by Standard Webhooks. The signing secret is shown here once: keep it to check the signatures.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/hooks/subscribe` |
| MCP | — |
| Scopes | `hooks:write` |
| Emits | `WebhookSubscribed` |
| Errors | `auth.forbidden`, `input.constraint`, `input.invalid` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "tenantId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "url": {
      "type": "string",
      "minLength": 9,
      "maxLength": 2000,
      "pattern": "^https://"
    },
    "events": {
      "type": "array",
      "items": {
        "enum": [
          "AnnouncementCancelled",
          "AnnouncementPublished",
          "AnnouncementScheduled",
          "ApplicationDecided",
          "ApplicationSubmitted",
          "AssessmentCreated",
          "AssessmentScheduled",
          "AssignmentCreated",
          "AssignmentDrafted",
          "AssignmentEstimateSet",
          "AssignmentPublished",
          "AssignmentPublishedOverLimit",
          "AssistantAdded",
          "AttendanceRecorded",
          "AutoGradeProduced",
          "BlueprintDefined",
          "BookingCancelled",
          "BookingConfirmed",
          "BrandingChanged",
          "CalendarConnected",
          "CalendarDefined",
          "CalendarDisconnected",
          "ChargeRecorded",
          "CheckInOpened",
          "ClassPostCreated",
          "ClassRoadmapAttached",
          "ClassSpaceCreated",
          "ClientAdded",
          "ClientNoteAdded",
          "ContentReleaseScheduled",
          "CorrectionProposed",
          "CoteacherAdded",
          "CourseCopied",
          "CourseDefined",
          "CredentialRuleDefined",
          "DeliveryConfigured",
          "DiagnosisMapSet",
          "DistractorFlagged",
          "DomainVerified",
          "DraftProduced",
          "EnrolmentActivated",
          "EnrolmentArchived",
          "EnrolmentChanged",
          "EnrolmentDropped",
          "EnrolmentSuspended",
          "EnrolmentTransferred",
          "EnrolmentWithdrawn",
          "EvaluationClosed",
          "EvaluationCommentModerated",
          "EvaluationFormSaved",
          "EvaluationOpened",
          "ExamDiagnosed",
          "FrameworkImported",
          "GradeCategoriesDefined",
          "GradeRulesSet",
          "GradeScaleDefined",
          "GradesLocked",
          "GrantIssued",
          "GrantRevoked",
          "GroupChanged",
          "GroupDissolved",
          "GroupFormed",
          "GroupsFormed",
          "IdentitiesRevealed",
          "InlineCommentAdded",
          "IntakeSet",
          "InvitationAccepted",
          "InvitationCreated",
          "InvitationRevoked",
          "ItemAnalysisComputed",
          "ItemFlagReviewed",
          "ItemsAdded",
          "ItemsShared",
          "JobCancelled",
          "LatePolicySet",
          "LessonPlanArchived",
          "LessonPlanCreated",
          "LessonPlanDeleted",
          "LessonPlanDiscarded",
          "LessonPlanDuplicated",
          "LessonPlanPublished",
          "LessonPlanUnarchived",
          "LessonPlanUpdated",
          "LibraryItemApproved",
          "LibraryItemArchived",
          "LibraryItemCreated",
          "LibraryItemPublished",
          "LibraryItemRejected",
          "LibraryItemSubmitted",
          "LibraryItemUsed",
          "LibraryVersionSaved",
          "LiveDeviceJoined",
          "LiveQuestionClosed",
          "LiveQuestionPushed",
          "LiveSessionEnded",
          "LiveSessionStarted",
          "LoadLimitsCleared",
          "LoadLimitsSet",
          "LrsConfigured",
          "LrsRemoved",
          "LrsSendingSet",
          "LrsStatementsRetried",
          "LtiDeepLinkCreated",
          "LtiPlatformRegistered",
          "MarkersAssigned",
          "MarksReconciled",
          "MembershipChanged",
          "MessagingRulesSet",
          "NormalisationApplied",
          "NormalisationReverted",
          "OfficeHoursPublished",
          "OneRosterExportRequested",
          "OneRosterSynced",
          "OralCheckCancelled",
          "OralCheckRecorded",
          "OralCheckRequested",
          "OralCheckScheduled",
          "OrgSettingsChanged",
          "OrgUnitArchived",
          "OrgUnitCreated",
          "OrgUnitMoved",
          "OutcomeDefined",
          "OutcomeMapped",
          "PartUploaded",
          "PaymentPending",
          "PaymentRecorded",
          "PedagogyBindingSaved",
          "PedagogyCatalogReleased",
          "PedagogyPolicyPublished",
          "PedagogySet",
          "PedagogyTemplateApplied",
          "PedagogyVariantDeclared",
          "PeerReviewSubmitted",
          "PeerReviewsAssigned",
          "PlanRoadmapAttached",
          "PortfolioCommented",
          "PortfolioPieceAdded",
          "PortfolioPieceChanged",
          "ProfilePublished",
          "ProgrammeAdmitted",
          "ProgrammeDefined",
          "ProgrammeLearningRefreshed",
          "RefundRecorded",
          "RegistrationSettingSet",
          "RegistrationWaitlisted",
          "ReportExportRequested",
          "ReportRefreshed",
          "ReservationCancelled",
          "ResourceAdded",
          "ResourceReserved",
          "ResponseMarked",
          "ResponsesRecorded",
          "ResubmissionRequested",
          "ResultsReleased",
          "ReteachAdded",
          "RoleAssigned",
          "RoleDefined",
          "RoleRevoked",
          "RosterImported",
          "RosterPreviewed",
          "RosterSourceConnected",
          "RosterSynced",
          "RubricSet",
          "RuleVersionPublished",
          "ScorePosted",
          "SectionOffered",
          "ServicePrincipalCreated",
          "ServicePrincipalDisabled",
          "SettingChanged",
          "SlotCancelled",
          "SlotRescheduled",
          "SsoConfigured",
          "SsoTested",
          "StepsScheduled",
          "StudentGraduated",
          "SubmissionGraded",
          "SubmissionReceived",
          "SubmissionStarted",
          "TenantCreated",
          "TenantUpdated",
          "TermClosed",
          "TermOpened",
          "TimetableChanged",
          "TutorAvailabilitySet",
          "VariantsGenerated",
          "VideoLinkAttached",
          "VideoLinkRemoved",
          "WaitlistPromoted",
          "WebhookReplayed",
          "WebhookSubscribed",
          "WebhookUnsubscribed",
          "XapiExportRequested"
        ]
      },
      "minItems": 1,
      "maxItems": 192
    },
    "description": {
      "type": "string",
      "maxLength": 200
    }
  },
  "required": [
    "tenantId",
    "url",
    "events"
  ],
  "additionalProperties": false
}
```

Output:

```json
{
  "type": "object",
  "properties": {
    "subscription": {
      "type": "object",
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^wh_[A-Za-z0-9_-]{6,64}$"
        },
        "tenantId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "url": {
          "type": "string",
          "minLength": 9,
          "maxLength": 2000,
          "pattern": "^https://"
        },
        "events": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "description": {
          "type": "string",
          "maxLength": 200
        },
        "status": {
          "enum": [
            "active",
            "disabled"
          ]
        },
        "disabledReason": {
          "enum": [
            "unsubscribed",
            "gone",
            "failing"
          ]
        },
        "createdBy": {
          "type": "string"
        },
        "createdAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        },
        "disabledAt": {
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
        }
      },
      "required": [
        "id",
        "tenantId",
        "url",
        "events",
        "description",
        "status",
        "createdBy",
        "createdAt"
      ],
      "additionalProperties": false
    },
    "secret": {
      "type": "string",
      "pattern": "^whsec_"
    }
  },
  "required": [
    "subscription",
    "secret"
  ],
  "additionalProperties": false
}
```

Example (admin): New members to our student system

```json
{"tenantId":"tn_school1","url":"https://sis.example.org/noema","events":["InvitationAccepted","EnrolmentWithdrawn"]}
```

## `hooks.unsubscribe`

Stop a subscription: nothing more is sent to it, and what waits is not sent. Its history stays.

| | |
|---|---|
| Kind | command |
| Context | C20 |
| Version | 1.0.0 |
| HTTP | `POST /v1/hooks/unsubscribe` |
| MCP | — |
| Scopes | `hooks:write` |
| Emits | `WebhookUnsubscribed` |
| Errors | `auth.forbidden`, `input.invalid`, `state.not_found` |
| Runs | server |

Input:

```json
{
  "type": "object",
  "properties": {
    "tenantId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "subscriptionId": {
      "type": "string",
      "pattern": "^wh_[A-Za-z0-9_-]{6,64}$"
    }
  },
  "required": [
    "tenantId",
    "subscriptionId"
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
      "pattern": "^wh_[A-Za-z0-9_-]{6,64}$"
    },
    "tenantId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "url": {
      "type": "string",
      "minLength": 9,
      "maxLength": 2000,
      "pattern": "^https://"
    },
    "events": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "description": {
      "type": "string",
      "maxLength": 200
    },
    "status": {
      "enum": [
        "active",
        "disabled"
      ]
    },
    "disabledReason": {
      "enum": [
        "unsubscribed",
        "gone",
        "failing"
      ]
    },
    "createdBy": {
      "type": "string"
    },
    "createdAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    },
    "disabledAt": {
      "type": "string",
      "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$"
    }
  },
  "required": [
    "id",
    "tenantId",
    "url",
    "events",
    "description",
    "status",
    "createdBy",
    "createdAt"
  ],
  "additionalProperties": false
}
```

Example (admin): Stop it

```json
{"tenantId":"tn_school1","subscriptionId":"wh_abcdef12"}
```
