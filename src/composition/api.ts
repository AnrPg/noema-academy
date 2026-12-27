/**
 * The composition root of noema-api (docs/adr/029): the registry, the operation bus with the operations the server runs,
 * sign-in (Supabase Auth: JWKS, or the project's HS256 secret), rate limits and OpenTelemetry, behind one
 * fetch(Request) → Response that routes POST /mcp to the MCP endpoint and everything else to the HTTP API.
 * Node runs it with src/composition/api-node.ts; the operations of later phases are wired here as they land.
 */
import { defaultRegistry } from '../contracts/operations/index.ts';
import type { OperationRegistry } from '../contracts/operations/registry.ts';
import { createOperationBus, type OperationBus } from '../features/platform/application/operation-bus.ts';
import { handleRegistryOperations } from '../features/platform/application/registry-operations.ts';
import { handleJobOperations } from '../features/platform/application/jobs.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';
import { handleOrgSettingsOperations } from '../features/org/application/settings.ts';
import { handleFeatureSwitchOperations } from '../features/org/application/features.ts';
import { handleAccessOperations } from '../features/identity/application/access.ts';
import { handleUnitRoleOperations } from '../features/identity/application/unit-roles.ts';
import { handleSchoolOperations } from '../features/org/application/school.ts';
import { handleSchoolLibraryOperations } from '../features/library/application/school-library.ts';
import { handleScheduleOperations } from '../features/planning/application/schedule.ts';
import { nodeDns } from '../adapters/dns/node-dns.ts';
import { handleSsoOperations } from '../features/identity/application/sso.ts';
import { handleRosterOperations } from '../features/integrations/application/roster.ts';
import { scimEndpoint, SCIM_MAX_BODY, SCIM_PREFIX } from '../features/integrations/application/roster-scim.ts';
import { calendarFeedEndpoint, handleCalendarOperations, type CalendarDeps } from '../features/integrations/application/calendar.ts';
import { CALENDAR_FEED_PREFIX, CALENDAR_LIMITS } from '../contracts/calendar.ts';
import { handleLtiOperations, type LtiDeps } from '../features/integrations/application/lti/lti.ts';
import { ltiEndpoints, ltiRefusal, ltiRoute } from '../features/integrations/application/lti/endpoints.ts';
import { LTI_LIMITS, LTI_PREFIX } from '../contracts/lti.ts';
import { PERSON_SCOPES, SERVICE_SCOPES } from '../contracts/scopes.ts';
import { filesFrom, otlpHeaders } from './settings.ts';
import { ephemeralLtiKeys, lazyLtiToolKeys, parseLtiKeys } from '../adapters/lti/keys.ts';
import { ltiAdvantage } from '../adapters/lti/advantage.ts';
import type { LtiToolKeys } from '../ports/lti.ts';
import type { Catalogs } from '../features/communication/application/deliver.ts';
import { loadEmailCatalogs } from './email-catalogs.ts';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { gotrueAdmin } from '../adapters/supabase/auth-admin.ts';
import { memoryAuthAdmin } from '../adapters/memory/auth-admin.ts';
import { secretBoxFrom } from '../adapters/crypto/secret-box.ts';
import { rosterConnector } from '../adapters/roster/index.ts';
import { metadataReader } from '../adapters/sso/metadata.ts';
import type { AuthAdmin, SecretBox } from '../ports/sso.ts';
import type { RosterConnector } from '../ports/roster.ts';
import type { DnsTxt } from '../ports/dns.ts';
import { handleMemberOperations } from '../features/identity/application/members.ts';
import { handleAuditOperations, handleOversightOperations, oversightGuard } from '../features/compliance/application/audit.ts';
import { handleDpaOperations } from '../features/compliance/application/dpa.ts';
import { handleRetentionOperations } from '../features/compliance/application/retention.ts';
import { handleInvitationOperations } from '../features/enrolment/application/invitations.ts';
import { handleClassroomOperations } from '../features/classroom/application/spaces.ts';
import { handleLessonOperations } from '../features/classroom/application/lessons.ts';
import { handleShareOperations } from '../features/enrolment/application/share.ts';
import { handleEnrolmentLifeOperations } from '../features/enrolment/application/life.ts';
import { handleProgrammeOperations } from '../features/enrolment/application/programmes.ts';
import { handleGraduationOperations } from '../features/credentials/application/rules/rules.ts';
import { handleCredentialOperations } from '../features/credentials/application/vc/credentials.ts';
import { CRED_ROUTES, credRoute, credentialEndpoints } from '../features/credentials/application/vc/endpoints.ts';
import { nodeVcCrypto } from '../adapters/vc/node-vc.ts';
import { ephemeralSigningKeys, lazySigner, parseSigningKeys } from '../adapters/signer/ed25519.ts';
import { pdfPrinter, readTrueType, type TrueType } from '../adapters/pdf/pdf.ts';
import type { Signer } from '../ports/signer.ts';
import { handleExamOperations } from '../features/assessment/application/exams.ts';
import { handleMarkingOperations } from '../features/assessment/application/marking.ts';
import { handleExamDiagnosisOperations } from '../features/assessment/application/postfinal/diagnosis.ts';
import { examFinalResults } from '../adapters/exam-results/final-results.ts';
import { markedResponses, markingExtension } from '../adapters/exam-results/marking.ts';
import { aesGcmCipher, ephemeralCipher, parseKeyRing } from '../adapters/crypto/aes-gcm-cipher.ts';
import type { FieldCipher } from '../ports/field-cipher.ts';
import { handleNotifyOperations } from '../features/communication/application/notify.ts';
import { handleMessagingOperations } from '../features/communication/application/messaging.ts';
import { handleOfficeOperations } from '../features/communication/application/office.ts';
import { handleAssignmentOperations } from '../features/assignments/application/assignments.ts';
import { handleSubmissionOperations } from '../features/assignments/application/submissions.ts';
import { handleWorkloadOperations } from '../features/assignments/application/workload.ts';
import { handleOralCheckOperations } from '../features/assignments/application/oral-checks.ts';
import { handleFeedbackOperations } from '../features/assignments/application/feedback.ts';
import { handleGroupOperations } from '../features/assignments/application/groups.ts';
import { handleTutoringOperations } from '../features/tutoring/application/tutoring.ts';
import { handleProfileOperations } from '../features/tutoring/application/profile.ts';
import { handlePaymentOperations } from '../features/tutoring/application/payments.ts';
import { handleReportOperations } from '../features/tutoring/application/reports.ts';
import { handleGradebookOperations } from '../features/gradebook/application/gradebook.ts';
import { handleGradesOperations } from '../features/gradebook/application/grades.ts';
import { handleLrsOperations } from '../features/integrations/application/lrs/operations.ts';
import { handleXapiExportOperations, xapiRegenerate } from '../features/integrations/application/lrs/export.ts';
import { handleWellbeingOperations } from '../features/agents/application/wellbeing/operations.ts';
import { combinedResponses, examSheetResponses } from '../features/gradebook/application/item-responses.ts';
import { handlePortfolioOperations } from '../features/analytics/application/portfolio.ts';
import { handleSchoolReportOperations } from '../features/analytics/application/school-reports.ts';
import { handleEvaluationOperations } from '../features/analytics/application/evaluations.ts';
import { handleExportOperations } from '../features/integrations/application/exports.ts';
import { handleQaOperations, qaRegenerate } from '../features/analytics/application/qa/qa-exports.ts';
import { qaTemplateCatalog } from '../plugins/qa/catalog.ts';
import { handlePendingOperations } from '../features/analytics/application/pending.ts';
import { handleInsightOperations } from '../features/analytics/application/insight.ts';
import { handleProgrammeLearningOperations } from '../features/analytics/application/programme.ts';
import { handleQualityOperations } from '../features/content/application/quality.ts';
import { handleDashboardOperations } from '../features/analytics/application/dashboard.ts';
import { catalogReader, handlePedagogyOperations } from '../features/pedagogy/application/catalog.ts';
import { handlePlanDraftOperations } from '../features/planning/application/draft.ts';
import { handleLessonPlanOperations } from '../features/planning/application/lesson.ts';
import { handlePolicyOperations } from '../features/planning/application/policy/policy.ts';
import { handlePredictionOperations } from '../features/planning/application/policy/predictions.ts';
import { handleToolTaskOperations } from '../features/tool-tasks/application/check.ts';
import { createToolNonces } from '../features/tool-tasks/application/nonce.ts';
import { handleTrainingOperations } from '../features/teacher-dev/application/training.ts';
import { handleReflectionOperations } from '../features/teacher-dev/application/reflection.ts';
import { handleProgressOperations } from '../features/teacher-dev/application/progress.ts';
import { handleObservationOperations } from '../features/teacher-dev/application/observation.ts';
import { handlePracticeGroupOperations } from '../features/teacher-dev/application/groups.ts';
import { handleCodeRunOperations } from '../features/code-runner/application/ops.ts';
import { runnerHttp } from '../adapters/runner-http/runner-http.ts';
import { MIN_SECRET_CHARS } from '../adapters/runner-http/signature.ts';
import type { CodeRunner } from '../ports/code-runner.ts';
import type { WorkspaceRunner } from '../ports/workspaces.ts';
import { workspacesHttp } from '../adapters/runner-http/workspaces-http.ts';
import { handleWorkspaceOperations } from '../features/code-runner/application/workspace-ops.ts';
import { createTickets, type Tickets } from '../features/code-runner/application/ticket.ts';
import { turnFrom } from '../adapters/turn/rest.ts';
import type { TurnCredentials } from '../ports/turn.ts';
import { ownerKey, ownerKeyer } from '../contracts/workspaces.ts';
import { desktopPolicy } from '../contracts/desktops.ts';
import { teachingEngines } from '../engines/teaching/index.ts';
import { createToolRegistry } from './tool-tasks.ts';
import { pinnedFetch } from '../adapters/tool-http/pinned-fetch.ts';
import type { ToolFetch } from '../adapters/tool-http/rest.ts';
import { publicToolTasks } from '../adapters/storage/public-tool-tasks.ts';
import { publicToolFiles } from '../adapters/storage/public-tool-files.ts';
import type { ToolFiles } from '../ports/tool-files.ts';
import type { ToolTaskSource } from '../ports/tool.ts';
import { memoryPedagogyCatalog, memoryPedagogyTx } from '../adapters/memory/pedagogy.ts';
import { pgPedagogyTx } from '../adapters/postgres/pedagogy.ts';
import type { PedagogyUnitOfWork } from '../ports/pedagogy.ts';
import { manualProvider, paymentProviders } from '../adapters/payments/manual.ts';
import type { FileStore } from '../ports/files.ts';
import { handleHookOperations } from '../features/integrations/application/webhooks.ts';
import { newWebhookSecret } from '../adapters/webhooks/standard.ts';
import { handleConsentOperations } from '../features/identity/application/consent.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { pgTenancyTx } from '../adapters/postgres/tenancy.ts';
import type { TenancyUnitOfWork } from '../ports/tenancy.ts';
import { memoryJobStore, memoryOutbox, memoryPlatformTx } from '../adapters/memory/dispatch.ts';
import { pgClient } from '../adapters/postgres/client.ts';
import { pgJobStore, pgOutbox, pgPlatformTx } from '../adapters/postgres/dispatch.ts';
import type { ServerOutbox } from '../ports/dispatch.ts';
import type { JobStore } from '../ports/jobs.ts';
import { jwtVerifier } from '../adapters/jwt/verifier.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { createTracer, discardTracer } from '../adapters/otel/tracer.ts';
import { otlpSink } from '../adapters/otel/otlp.ts';
import type { TokenVerifier, VerifiedToken } from '../ports/auth.ts';
import type { RateLimiter } from '../ports/rate-limit.ts';
import type { Tracer } from '../ports/telemetry.ts';
import { bodyBudgetOf, bodyLimitsOf, readBody } from '../interfaces/body.ts';
import { behindUndeclaredProxy, clientAddress, clientKey, proxyHopsOf } from '../interfaces/client-address.ts';
import { guardPublic } from '../interfaces/public-body.ts';
import { createHttpApi, type HttpApi } from '../interfaces/http/api.ts';
import { createMcpServer, type McpServer } from '../interfaces/mcp/server.ts';
import { errorAttributes, isInternal, type ServerDeps } from '../interfaces/invoke.ts';
import { NoemaError } from '../kernel/errors.ts';
import type { Principal } from '../features/platform/application/operation-bus.ts';
import { AsyncLocalStorage } from 'node:async_hooks';

/** The server's settings, from the environment (docs/API_SERVER.md). */
/** calls a minute one client may make to the wallets' OID4VCI exchange (S1-01; the LTI login counts per platform, S1-R2-02) */
export const WALLET_CALLS_PER_MINUTE = 60;

export interface ApiEnv {
  /** proxies in front of the API whose X-Forwarded-For entries name the client (0: the socket's peer; at most 5) */
  readonly NOEMA_TRUSTED_PROXY_HOPS?: string;
  readonly NOEMA_API_VERSION?: string;
  readonly NOEMA_ENVIRONMENT?: string;
  /** Node's own: `production` is a production server too (as NOEMA_ENVIRONMENT=production) */
  readonly NODE_ENV?: string;
  /** comma-separated origins allowed from a browser */
  readonly NOEMA_API_ORIGINS?: string;
  /** https://<supabase>/auth/v1/.well-known/jwks.json */
  readonly SUPABASE_JWKS_URL?: string;
  /** the legacy HS256 secret of a self-hosted Supabase (JWT_SECRET) */
  readonly SUPABASE_JWT_SECRET?: string;
  /** the SHA-256 digests (hex, comma-separated) of the project's opaque secret keys, `sb_secret_…` (review S1-03) */
  readonly NOEMA_SERVICE_KEY_SHA256?: string;
  readonly SUPABASE_JWT_ISSUER?: string;
  readonly SUPABASE_JWT_AUDIENCE?: string;
  /** the OTLP/HTTP endpoint (Grafana Cloud's gateway) — none: telemetry is filtered and discarded */
  readonly OTEL_EXPORTER_OTLP_ENDPOINT?: string;
  /** "Authorization=Basic <base64 instance:token>" (Grafana Cloud's OTLP gateway), comma-separated key=value pairs */
  readonly OTEL_EXPORTER_OTLP_HEADERS?: string;
  /** calls per minute per principal (default 600) */
  readonly NOEMA_RATE_LIMIT?: string;
  /** the most bytes a body may carry (src/interfaces/body.ts): a caller with no token (default 1 MiB), any signed-in caller
      on an operation without bulk data (1 MiB), on a bulk operation a person (250 MiB) and the platform's service
      (500 MiB), and "name=bytes,…" for a service-only operation's own limit */
  readonly NOEMA_MAX_ANONYMOUS_BODY_BYTES?: string;
  readonly NOEMA_MAX_SMALL_BODY_BYTES?: string;
  readonly NOEMA_MAX_BODY_BYTES?: string;
  readonly NOEMA_MAX_SERVICE_BODY_BYTES?: string;
  readonly NOEMA_OPERATION_BODY_BYTES?: string;
  /** the bytes of request bodies the process holds at once (default 1 GiB, keep it above 512 MiB); past it, or past a
   *  caller's quarter of it: 503, Retry-After; a body larger than all of it: 413 (docs/adr/029, R4-01, R4-14) */
  readonly NOEMA_BODY_BUDGET_BYTES?: string;
  /** the keys that seal learners' records (docs/adr/083): `id:base64,…` of 32-byte keys, the first seals, every one opens;
      unset with a database: applications and records answer dependency.unavailable; unset without one: a key of this process */
  readonly NOEMA_RECORD_KEYS?: string;
  /** postgres://… the server's database (schema inst, cloud/sql/institutions); none: jobs live in memory */
  readonly NOEMA_DATABASE_URL?: string;
  /** how many connections the API keeps to it at most (default 5) */
  readonly NOEMA_DATABASE_POOL_MAX?: string;
  /** the Web Push (VAPID) public key, base64url; unset: comm.get_push_key answers that push is not available */
  readonly NOEMA_VAPID_PUBLIC_KEY?: string;
  /** Supabase Storage as the server reaches it (inside the cluster); unset: no parts can be sent with a submission */
  readonly NOEMA_STORAGE_URL?: string;
  /** Supabase Storage as devices reach it (default: NOEMA_STORAGE_URL) */
  readonly NOEMA_STORAGE_PUBLIC_URL?: string;
  /** the Supabase service key Storage takes (never sent to a device) */
  readonly NOEMA_STORAGE_SERVICE_KEY?: string;
  /** comma-separated OAuth client ids of agents (MCP clients): their tokens are agents' on HTTP too (docs/adr/024) */
  readonly NOEMA_AGENT_CLIENTS?: string;
  /** comma-separated OAuth client ids of the app's own clients; a token of any other client is an agent's (R2-S1-16) */
  readonly NOEMA_PERSON_CLIENTS?: string;
  /** since when every audit entry must be anchored (ISO time; R2-S1-04): audit.verify_chain reports an entry anchored late */
  readonly NOEMA_AUDIT_ANCHORED_SINCE?: string;
  /** the key the worker signs the audit chains' anchors with; the API checks them with it (S1-09, docs/adr/023) */
  readonly NOEMA_AUDIT_ANCHOR_KEY?: string;
  /** the public bucket of published packs (https://<project>.supabase.co/storage/v1/object/public/noema-public): the server
      grades a published tool task with its pack's checks (docs/adr/057); unset: with the device's list, marked so */
  readonly NOEMA_PACKS_URL?: string;
  /** the server runner inside the cluster (http://noema-runner:8790): code.run_server runs there (docs/adr/072); unset:
      code.run_server answers runner.unavailable */
  readonly NOEMA_RUNNER_URL?: string;
  /** the key the API signs its calls to the runner with (the runner's NOEMA_RUNNER_SECRET; at least 32 characters) */
  readonly NOEMA_RUNNER_SECRET?: string;
  /** the key of learn.tool_nonce's nonces (at least 32 characters), the same on every replica: a nonce one replica issued
      is taken on another (phase 6 review 1, C12); unset: NOEMA_RUNNER_SECRET, else a key of this process (one replica only) */
  readonly NOEMA_TOOL_NONCE_SECRET?: string;
  /** the TURN server's static auth secret (coturn use-auth-secret; at least 32 characters): the WebRTC stream of desktops */
  readonly NOEMA_TURN_SECRET?: string;
  /** the TURN URLs a browser is given, comma-separated (turn:host:3478?transport=udp,turns:host:443?transport=tcp) */
  readonly NOEMA_TURN_URLS?: string;
  /** which desktops code.open_workspace opens (review R7): published (default: a published pack's task only), all (a local
      pack's too), off (none, Test my connection included) */
  readonly NOEMA_RUNNER_DESKTOPS?: string;
  /** Supabase Auth's address as noema-api reaches it (http://supabase-auth:9999 or https://<project>/auth/v1): accounts for
   *  a roster, children's sessions, SAML providers (docs/adr/079); unset: accounts live in memory (development only) */
  readonly NOEMA_AUTH_URL?: string;
  /** Supabase Auth's service key (the service_role JWT or an sb_secret_… key); noema-api alone holds it */
  readonly NOEMA_AUTH_SERVICE_KEY?: string;
  /** 32 bytes, base64: seals the secrets tenants give (an OIDC client secret, a roster source's key); unset: none is kept */
  readonly NOEMA_SECRETS_KEY?: string;
  /** the address identity providers and devices reach noema-api at (the SCIM endpoint's address) */
  readonly NOEMA_API_PUBLIC_URL?: string;
  /**
   * 32 bytes, base64: the key each person's calendar feed address is signed with (docs/adr/085); a new key makes every
   * address stop working. Unset: a key of this process (the addresses change at every start; development only)
   */
  readonly NOEMA_CALENDAR_KEY?: string;
  /**
   * How many trusted proxies (load balancers that append the address they saw to X-Forwarded-For) stand in front of the
   * API: 0 to 10, default 0 (the socket's peer is the client). The client's address limits the calendar feeds per client
   * (phase-4 review S1-11).
   */
  readonly NOEMA_PROXY_HOPS?: string;
  /** the reviewed words of the calendar feeds (default: i18n/inst-calendar beside src/) */
  readonly NOEMA_CALENDAR_I18N_DIR?: string;
  /**
   * The LTI tool's private keys (docs/adr/092): `kid:base64,…` of PKCS #8 RSA keys of at least 2048 bits (tools/lti-key.mjs
   * makes one); the first signs, every one is published at /lti/v1/jwks (a new key goes second, then first once the
   * platforms read it). Unset: a production server takes no launch (keys_unset); a development one a key of this process.
   */
  readonly NOEMA_LTI_KEYS?: string;
  /** the app's address (a launch from a learning platform goes on there signed in; default https://noema-academy.com) */
  readonly NOEMA_SITE_URL?: string;
  /** the reviewed words of the LTI launch pages (default: i18n/inst-lti beside src/) */
  readonly NOEMA_LTI_I18N_DIR?: string;
  /**
   * The keys that sign transcripts (docs/adr/102): `scope:kid:base64,…` of PKCS #8 Ed25519 keys, scope `*` or a tenant's
   * id (tools/signing-key.mjs makes one); a tenant's own keys sign before `*`, every one verifies. Unset: a production
   * server issues no transcript (no_signing_key); a development one signs with a key of this process.
   */
  readonly NOEMA_SIGNING_KEYS?: string;
  /** a TrueType font (.ttf) the PDF documents embed, for Greek and Cyrillic (unset: the PDF standard font, Latin only) */
  readonly NOEMA_PDF_FONT?: string;
  /** the reviewed words of transcripts (default: i18n/inst-cred beside src/) */
  readonly NOEMA_CRED_I18N_DIR?: string;
}

/** the published packs' tool tasks from their public bucket: streamed with a byte cap and cached a few minutes by
    publisher/subject + ETag (review T6) */
function packsFrom(baseUrl: string): ToolTaskSource {
  return publicToolTasks({
    baseUrl,
    fetch: async (u, init) => {
      const r = await fetch(u, {
        ...(init.signal ? { signal: init.signal } : {}),
        ...(init.headers ? { headers: init.headers } : {}),
        redirect: 'error',
      });
      return { status: r.status, header: (n: string) => r.headers.get(n), body: r.body, text: () => r.text() };
    },
  });
}

/** the published tool files (phase 5: a desktop task's workspace.blobs) from the same public bucket: content-addressed,
    streamed with the size the pack names as a cap, hash-checked and kept in an LRU of 512 MB */
function toolFilesFrom(baseUrl: string): ToolFiles {
  return publicToolFiles({
    baseUrl,
    fetch: async (u, init) => {
      const r = await fetch(u, { ...(init.signal ? { signal: init.signal } : {}), redirect: 'error' });
      return { status: r.status, header: (n: string) => r.headers.get(n), body: r.body, text: () => r.text() };
    },
  });
}

/** the server runner from the environment, or none (both settings, and a secret long enough) */
/** a production server: NOEMA_ENVIRONMENT=production or NODE_ENV=production (docs/API_SERVER.md) */
export const productionEnv = (env: Pick<ApiEnv, 'NOEMA_ENVIRONMENT' | 'NODE_ENV'>): boolean =>
  env.NOEMA_ENVIRONMENT === 'production' || env.NODE_ENV === 'production';

export function codeRunnerFrom(env: Pick<ApiEnv, 'NOEMA_RUNNER_URL' | 'NOEMA_RUNNER_SECRET'>, now: () => number): CodeRunner | null {
  if (!env.NOEMA_RUNNER_URL || !env.NOEMA_RUNNER_SECRET || env.NOEMA_RUNNER_SECRET.length < MIN_SECRET_CHARS) return null;
  return runnerHttp({ url: env.NOEMA_RUNNER_URL, secret: env.NOEMA_RUNNER_SECRET, now });
}

/** the runner's workspaces from the environment, or none (the same two settings as the code runner) */
export function workspaceRunnerFrom(
  env: Pick<ApiEnv, 'NOEMA_RUNNER_URL' | 'NOEMA_RUNNER_SECRET'>,
  now: () => number,
): WorkspaceRunner | null {
  if (!env.NOEMA_RUNNER_URL || !env.NOEMA_RUNNER_SECRET || env.NOEMA_RUNNER_SECRET.length < MIN_SECRET_CHARS) return null;
  return workspacesHttp({ url: env.NOEMA_RUNNER_URL, secret: env.NOEMA_RUNNER_SECRET, now });
}

/** HMAC-SHA-256 of a message under a hex key, as hex (a lesson's QR check-in codes, S1-CLS) */
const hmacHex = async (keyHex: string, message: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(keyHex.match(/../g) ?? [], h => parseInt(h, 16)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
  return [...mac].map(b => b.toString(16).padStart(2, '0')).join('');
};
/** HMAC-SHA-256 of a message under a raw key, as base64url (the calendar feeds' addresses, docs/adr/085) */
const hmacBase64Url = async (key: Uint8Array<ArrayBuffer>, message: string): Promise<string> => {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(message)));
  return Buffer.from(mac).toString('base64url');
};
/** the calendar feeds' and the LTI pages' words, as the worker's e-mail words are read (reviewed catalogues only); none found: English keys */
const reviewedWordsFrom = (dir: string): Catalogs => {
  try {
    return loadEmailCatalogs(dir);
  } catch {
    return {};
  }
};
const randomFill = (buf: Uint8Array): Uint8Array => {
  crypto.getRandomValues(new Uint8Array(buf.buffer as ArrayBuffer, buf.byteOffset, buf.length));
  return buf;
};

export const defaultScopes = (t: VerifiedToken): readonly string[] => (t.role === 'service_role' ? SERVICE_SCOPES : PERSON_SCOPES);

export interface ApiParts {
  readonly registry?: OperationRegistry;
  readonly bus?: OperationBus;
  readonly verifier?: TokenVerifier | null;
  readonly tracer?: Tracer;
  readonly limiter?: RateLimiter;
  readonly now?: () => number;
  readonly newId?: () => string;
  readonly ready?: () => Promise<boolean>;
  readonly jobs?: JobStore;
  readonly outbox?: ServerOutbox;
  readonly tenancy?: TenancyUnitOfWork;
  /** the pedagogy catalogue's store (default: Postgres with a database, memory otherwise) */
  readonly pedagogy?: PedagogyUnitOfWork;
  /** the file store of submissions' parts (default: from the environment) */
  readonly files?: FileStore | null;
  /** the tools' fetch (default: pinnedFetch, public addresses only) */
  readonly toolFetch?: ToolFetch;
  /** the published tool tasks (default: from NOEMA_PACKS_URL, or none) */
  readonly toolTasks?: ToolTaskSource;
  /** the published tool files (default: from NOEMA_PACKS_URL, or none) */
  readonly toolFiles?: ToolFiles;
  /** the server runner (default: from NOEMA_RUNNER_URL and NOEMA_RUNNER_SECRET, or none) */
  readonly codeRunner?: CodeRunner | null;
  /** the runner's terminal workspaces (default: from the same settings, or none) */
  readonly workspaceRunner?: WorkspaceRunner | null;
  /** the terminal tickets' nonces (tests) */
  readonly ticketNonce?: () => string;
  /** the TURN credentials of desktops' WebRTC (default: from NOEMA_TURN_SECRET and NOEMA_TURN_URLS, or none) */
  readonly turn?: TurnCredentials | null;
  /** the DNS a tenant's own domain is verified in (default: the system's resolver) */
  readonly dns?: DnsTxt;
  /** what seals learners' records (default: from NOEMA_RECORD_KEYS; none and no database: a key of this process) */
  readonly cipher?: FieldCipher | null;
  /** the calendar feeds' words (default: the reviewed catalogues of i18n/inst-calendar) */
  readonly calendarWords?: Catalogs;
  /** Supabase Auth's admin API (default: from NOEMA_AUTH_URL and NOEMA_AUTH_SERVICE_KEY, else in memory) */
  readonly authAdmin?: AuthAdmin;
  /** the LTI tool's keys (default: from NOEMA_LTI_KEYS; none in production, a key of this process in development) */
  readonly ltiKeys?: LtiToolKeys | null;
  /** the LTI launch pages' words (default: the reviewed catalogues of i18n/inst-lti) */
  readonly ltiWords?: Catalogs;
  /** what signs transcripts (default: from NOEMA_SIGNING_KEYS; none in production, a key of this process in development) */
  readonly signer?: Signer | null;
  /** the transcripts' words (default: the reviewed catalogues of i18n/inst-cred) */
  readonly credWords?: Catalogs;
  /** the sealing of tenants' secrets (default: from NOEMA_SECRETS_KEY, or none) */
  readonly secrets?: SecretBox | null;
  /** the roster sources' connectors (default: the standards' anti-corruption layers over the pinned fetch) */
  readonly rosterConnector?: RosterConnector;
}

/** Supabase Auth's admin API from the environment; in memory without NOEMA_AUTH_URL (a development server keeps nothing). */
export function authAdminFrom(env: Pick<ApiEnv, 'NOEMA_AUTH_URL' | 'NOEMA_AUTH_SERVICE_KEY'>, now: () => number): AuthAdmin {
  if (env.NOEMA_AUTH_URL && env.NOEMA_AUTH_SERVICE_KEY)
    return gotrueAdmin({ url: env.NOEMA_AUTH_URL, serviceKey: env.NOEMA_AUTH_SERVICE_KEY, fetch: (u, i) => fetch(u, i), now });
  return memoryAuthAdmin({ now });
}

export interface Api {
  fetch(req: Request): Promise<Response>;
  /** the terminal tickets (code.open_workspace issues them, the Node server's WebSocket takes them); null without a runner */
  readonly tickets: Tickets | null;
  /** From now on /readyz answers 503, so the Service sends no new request while the pod drains (SIGTERM, S1-24). */
  drain(): void;
  readonly http: HttpApi;
  readonly mcp: McpServer;
  readonly tracer: Tracer;
}

const INSTRUCTIONS =
  'noema-api: every tool is an operation of the noema-academy registry. Call noema_ops_search to find one and noema_ops_describe ' +
  'for its schemas; each answer carries data, reasons, nextActions and a receipt.';

/** The erasure's platform step over a memory job store (Postgres runs it in inst.erase_step). */
export const forgetOf = (jobs: JobStore): ((tenant: string, subject: string, apply: boolean) => number) | undefined =>
  'forget' in jobs && typeof jobs.forget === 'function'
    ? (jobs.forget as (tenant: string, subject: string, apply: boolean) => number)
    : undefined;

/** The server from its environment; `parts` replaces a piece (tests wire their own bus, clock and tracer). */
export function createApi(env: ApiEnv, parts: ApiParts = {}): Api {
  const now = parts.now ?? Date.now;
  const newId = parts.newId ?? ((): string => crypto.randomUUID());
  const registry = parts.registry ?? defaultRegistry();
  const version = env.NOEMA_API_VERSION ?? '0.0.0';
  const poolMax = Number(env.NOEMA_DATABASE_POOL_MAX);
  const db =
    !parts.jobs && env.NOEMA_DATABASE_URL
      ? pgClient(env.NOEMA_DATABASE_URL, {
          application: 'noema-api',
          ...(Number.isInteger(poolMax) && poolMax > 0 ? { max: poolMax } : {}),
        })
      : null;
  const jobs = parts.jobs ?? (db ? pgJobStore(db) : memoryJobStore());
  const outbox = parts.outbox ?? (db ? pgOutbox(db) : memoryOutbox(now));
  // ready: not draining, and the database and its queue answer (S1-24; the answer is kept 5 s, so probes cost little)
  const draining = { on: false };
  // one budget of bytes in flight for the process, shared by HTTP, MCP and SCIM (docs/adr/029 "Body limits")
  const bodyBudget = bodyBudgetOf(env);
  // where the transports beside HTTP and MCP (SCIM, the calendar feeds) log an error they answer 500 (set once the
  // tracer is made, below: phase-4 review S1-10)
  const sideFailures: { log: (transport: string, e: NoemaError) => void } = { log: () => undefined };
  // the client a limiter counts (S1-R2-02): by NOEMA_PROXY_HOPS, or one hop when a request was forwarded and it is unset,
  // which the API logs as an error the first time (set below, once the tracer is made)
  const proxyHops = proxyHopsOf(env.NOEMA_PROXY_HOPS);
  const undeclaredProxy = { said: false, say: (): void => undefined };
  const clientOf = (req: Request): string => {
    if (!undeclaredProxy.said && behindUndeclaredProxy(req.headers, proxyHops)) {
      undeclaredProxy.said = true;
      undeclaredProxy.say();
    }
    return clientKey(clientAddress(req.headers, proxyHops));
  };
  const probe =
    parts.ready ??
    (db
      ? (): Promise<boolean> =>
          // the database answers and holds the queue's extension (no pgmq privilege needed for the probe)
          db.query<{ ok: boolean }>("select exists (select 1 from pg_extension where extname = 'pgmq') as ok").then(
            rows => rows[0]?.ok === true,
            () => false,
          )
      : undefined);
  let lastProbe: { at: number; ok: Promise<boolean> } | null = null;
  const ready = (): Promise<boolean> => {
    if (draining.on) return Promise.resolve(false);
    if (!probe) return Promise.resolve(true);
    if (!lastProbe || now() - lastProbe.at > 5000) lastProbe = { at: now(), ok: probe() };
    return lastProbe.ok;
  };
  // the kind of the caller of the operation running now, for the audit log's actor kind (S1-08)
  const callers = new AsyncLocalStorage<Principal['kind']>();
  // (a service's own calls say service: R2-S1-12)
  const via = (): 'person' | 'agent' | 'service' => {
    const kind = callers.getStore();
    return kind === 'agent' || kind === 'service' ? kind : 'person';
  };
  let bus = parts.bus;
  /** the SCIM endpoint (S1-SSO): null when the caller wired its own bus */
  let scim: ((req: Request) => Promise<Response>) | null = null;
  /** the server checks tool tasks but cannot read published packs: every check of a course from Explore is refused (U5) */
  let packsUnread = false;
  /** the calendar feeds (L4-ICS): null when the caller wired its own bus */
  let calendarFeed: ((req: Request) => Promise<Response>) | null = null;
  /** no NOEMA_CALENDAR_KEY: the feeds' addresses last as long as this process */
  let calendarKeyUnset = false;
  /** the LTI tool's endpoints (U1-LTI): null when the caller wired its own bus */
  let lti: ((req: Request) => Promise<Response>) | null = null;
  let ltiWords: Catalogs | null = null;
  const ltiRandom = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));
  let credEndpoints: ((req: Request) => Promise<Response>) | null = null;
  /** no NOEMA_LTI_KEYS: production takes no launch; development signs with a key of this process */
  let ltiKeysUnset = false;
  /** no NOEMA_SIGNING_KEYS: production issues no transcript; development signs with a key of this process */
  let signingKeysUnset = false;
  /** no NOEMA_PDF_FONT (or not a TrueType font): documents print with the standard font, Latin only */
  let pdfFontUnset: string | null = null;
  /** no server runner configured: code.run_server answers runner.unavailable */
  let runnerUnset = false;
  /** learn.tool_nonce's key, shared by the replicas (review C12): NOEMA_TOOL_NONCE_SECRET, else the runner's; null: this
      process's own key (one replica only), said once at start */
  const nonceSecret = [env.NOEMA_TOOL_NONCE_SECRET, env.NOEMA_RUNNER_SECRET].find(
    (x): x is string => typeof x === 'string' && x.length >= MIN_SECRET_CHARS,
  );
  // the runner's terminal workspaces and their one-time tickets (docs/adr/072 "Phase 4b"): the same settings as the runs
  const workspaces = parts.workspaceRunner !== undefined ? parts.workspaceRunner : workspaceRunnerFrom(env, now);
  const tickets: Tickets | null =
    workspaces && env.NOEMA_RUNNER_SECRET
      ? createTickets({
          secret: env.NOEMA_RUNNER_SECRET,
          now,
          nonce: parts.ticketNonce ?? ((): string => crypto.randomUUID().replace(/-/g, '')),
        })
      : workspaces
        ? // a runner given by the caller (tests) without the setting: a key of this process only
          createTickets({
            secret: crypto.randomUUID() + crypto.randomUUID(),
            now,
            nonce: parts.ticketNonce ?? ((): string => crypto.randomUUID()),
          })
        : null;
  if (!bus) {
    // tenants and memberships (I1-TEN): row-level security in Postgres, the same rules in memory
    const tenancy =
      parts.tenancy ??
      (!parts.outbox && db ? pgTenancyTx(db, { via }) : memoryTenancy(outbox, { forgetJobs: forgetOf(jobs), via }).transact);
    // every call passes human oversight once it is valid and new (approve: agents wait for a person)
    bus = createOperationBus({ registry, clock: { now }, newId, guard: oversightGuard({ transact: tenancy, now, newId }) });
    // the registry is served for every operation the server answers, never for the device's own
    const own = bus;
    const transact = !parts.jobs && !parts.outbox && db ? pgPlatformTx(db) : memoryPlatformTx(jobs, outbox);
    handleJobOperations(own, { store: jobs, transact, now, newId });
    handleTenancyOperations(own, { transact: tenancy, now, newId });
    // a single-level organisation's settings and setup (O1-ORG)
    handleOrgSettingsOperations(own, { transact: tenancy, now, newId });
    // the tenant's feature switches: teacher development, lesson planning, the pedagogy policy (docs/adr/016)
    handleFeatureSwitchOperations(own, { transact: tenancy, now, newId });
    // roles, service principals and grants (I1-AUTHZ), in the same units of work
    handleAccessOperations(own, { transact: tenancy, now, newId });
    // members, their roles, relations and names (S1-04, S3-02)
    handleMemberOperations(own, { transact: tenancy, now, newId });
    // a school's structure: units, roles per unit, calendar, branding, rooms, class staff (S1-HIER)
    handleUnitRoleOperations(own, { transact: tenancy, now, newId });
    handleSchoolOperations(own, {
      transact: tenancy,
      now,
      newId,
      random: n => crypto.getRandomValues(new Uint8Array(n)),
      dns: parts.dns ?? nodeDns(),
      // an uploaded logo (phase-4 review S3-19)
      files: parts.files !== undefined ? parts.files : filesFrom(env),
    });
    // the institution's library, course templates and course copies (S1-LIB)
    handleSchoolLibraryOperations(own, { transact: tenancy, now, newId });
    // the key that seals learners' records and the reasons of enrolment changes (S1-ENR, docs/adr/077): the lifecycle's and
    // a roster's (an enrolment a source ends keeps its line of history); S1-ASM opens accommodations with it and seals what an
    // exam applies
    const recordCipher: FieldCipher | null =
      parts.cipher !== undefined
        ? parts.cipher
        : env.NOEMA_RECORD_KEYS
          ? aesGcmCipher(parseKeyRing(env.NOEMA_RECORD_KEYS))
          : db
            ? null
            : ephemeralCipher();
    // a school's sign-in and roster (S1-SSO, docs/adr/079): SSO connections, SCIM, children's cards, roster import and sync
    const authAdmin = parts.authAdmin ?? authAdminFrom(env, now);
    const secrets = parts.secrets !== undefined ? parts.secrets : secretBoxFrom(env.NOEMA_SECRETS_KEY);
    const ssoFetch = parts.toolFetch ?? pinnedFetch();
    handleSsoOperations(own, {
      transact: tenancy,
      now,
      newId,
      random: n => crypto.getRandomValues(new Uint8Array(n)),
      dns: parts.dns ?? nodeDns(),
      auth: authAdmin,
      secrets,
      metadata: metadataReader(ssoFetch),
      scimUrl: `${(env.NOEMA_API_PUBLIC_URL ?? 'https://api.noema-academy.com').replace(/\/+$/, '')}${SCIM_PREFIX}`,
    });
    const rosters = handleRosterOperations(own, {
      transact: tenancy,
      now,
      newId,
      connector: parts.rosterConnector ?? rosterConnector({ fetch: ssoFetch, now }),
      auth: authAdmin,
      secrets,
      cipher: recordCipher,
    });
    scim = scimEndpoint({
      transact: tenancy,
      now,
      newId,
      service: rosters,
      readBody: req => readBody(req, SCIM_MAX_BODY, bodyBudget, `scim:${clientOf(req)}`),
      failed: e => {
        sideFailures.log('scim', e);
      },
    });
    // a class's schedule: the dated syllabus, the publication schedule, the timetable and its meetings (D1-SYL)
    handleScheduleOperations(own, { transact: tenancy, now, newId });
    // each person's calendar feed (L4-ICS, docs/adr/085): its operations, and the feeds calendar apps fetch
    const calendarKey = env.NOEMA_CALENDAR_KEY ? Uint8Array.from(Buffer.from(env.NOEMA_CALENDAR_KEY, 'base64')) : null;
    if (!calendarKey || calendarKey.length < 32) calendarKeyUnset = true;
    // production makes no address with a key of this process: it would break on another replica and at the next start
    // (phase-4 review S1-12); development does
    const feedKey =
      calendarKey && calendarKey.length >= 32 ? calendarKey : productionEnv(env) ? null : crypto.getRandomValues(new Uint8Array(32));
    const calendarDeps: CalendarDeps = {
      transact: tenancy,
      now,
      newId,
      sign: feedKey ? message => hmacBase64Url(feedKey, message) : null,
      feedBase: `${(env.NOEMA_API_PUBLIC_URL ?? 'https://api.noema-academy.com').replace(/\/+$/, '')}${CALENDAR_FEED_PREFIX}`,
      words:
        parts.calendarWords ??
        reviewedWordsFrom(
          env.NOEMA_CALENDAR_I18N_DIR ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'i18n', 'inst-calendar'),
        ),
      limiter: memoryRateLimiter(
        { name: 'calendar_feeds', limit: CALENDAR_LIMITS.fetchesPerHour, windowSec: 3600, maxKeys: CALENDAR_LIMITS.limiterKeys },
        now,
      ),
      clientLimiter: memoryRateLimiter(
        { name: 'calendar_clients', limit: CALENDAR_LIMITS.fetchesPerClientHour, windowSec: 3600, maxKeys: CALENDAR_LIMITS.limiterKeys },
        now,
      ),
      missLimiter: memoryRateLimiter(
        { name: 'calendar_misses', limit: CALENDAR_LIMITS.missesPerClientHour, windowSec: 3600, maxKeys: CALENDAR_LIMITS.limiterKeys },
        now,
      ),
      allMisses: memoryRateLimiter({ name: 'calendar_all_misses', limit: CALENDAR_LIMITS.missesPerHour, windowSec: 3600, maxKeys: 1 }, now),
      clientOf,
    };
    handleCalendarOperations(own, calendarDeps);
    calendarFeed = calendarFeedEndpoint(calendarDeps);
    // LTI 1.3 Advantage (U1-LTI, docs/adr/092): learning platforms launch the app, take deep links, receive scores and
    // share their members; the tool's keys from NOEMA_LTI_KEYS, the platforms' services over the pinned fetch
    const ltiKeys: LtiToolKeys | null =
      parts.ltiKeys !== undefined
        ? parts.ltiKeys
        : env.NOEMA_LTI_KEYS
          ? lazyLtiToolKeys(() => parseLtiKeys(env.NOEMA_LTI_KEYS ?? ''))
          : productionEnv(env)
            ? null
            : lazyLtiToolKeys(ephemeralLtiKeys);
    ltiKeysUnset = parts.ltiKeys === undefined && !env.NOEMA_LTI_KEYS;
    const ltiDeps: LtiDeps = {
      transact: tenancy,
      now,
      newId,
      keys: ltiKeys,
      advantage: ltiKeys ? ltiAdvantage({ fetch: ssoFetch, keys: ltiKeys, now, newId }) : null,
      auth: authAdmin,
      apiBase: env.NOEMA_API_PUBLIC_URL ?? 'https://api.noema-academy.com',
      appUrl: env.NOEMA_SITE_URL ?? 'https://noema-academy.com',
      cipher: recordCipher,
    };
    handleLtiOperations(own, ltiDeps);
    ltiWords =
      parts.ltiWords ??
      reviewedWordsFrom(env.NOEMA_LTI_I18N_DIR ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'i18n', 'inst-lti'));
    lti = ltiEndpoints({
      ...ltiDeps,
      random: ltiRandom,
      words: ltiWords,
      // the logins of one platform a minute, per process, never per address (phase-5 review 2 S1-R2-02)
      loginLimiter: memoryRateLimiter({ name: 'lti_logins', limit: LTI_LIMITS.loginsPerPlatformMinute, windowSec: 60 }, now),
    });
    // a class at work: groups, video links, live lessons, attendance (S1-CLS)
    handleLessonOperations(own, {
      transact: tenancy,
      now,
      newId,
      random: n => crypto.getRandomValues(new Uint8Array(n)),
      hmac: hmacHex,
    });
    // the audit log (X1-AUD)
    const anchoredSince = env.NOEMA_AUDIT_ANCHORED_SINCE ? Date.parse(env.NOEMA_AUDIT_ANCHORED_SINCE) : Number.NaN;
    handleAuditOperations(own, {
      transact: tenancy,
      now,
      anchorKey: env.NOEMA_AUDIT_ANCHOR_KEY || null,
      anchoredSince: Number.isFinite(anchoredSince) ? anchoredSince : null,
    });
    // the oversight queue for the screens (UI-2)
    handleOversightOperations(own, { transact: tenancy, now, newId });
    // consents and the DPA (I1-CONS)
    handleConsentOperations(own, { transact: tenancy, now, newId });
    handleDpaOperations(own, { transact: tenancy, now, newId });
    // retention, erasure and export (M2-RET); the saga and the export job run in the worker
    handleRetentionOperations(own, { transact: tenancy, platform: transact, now, newId });
    // invitations and enrolment (E1-INV): at most 10 unknown codes per person in 15 minutes
    handleInvitationOperations(own, {
      transact: tenancy,
      now,
      newId,
      random: n => crypto.getRandomValues(new Uint8Array(n)),
      attempts: memoryRateLimiter({ name: 'invite_codes', limit: 10, windowSec: 900 }, now),
    });
    // applications and the waitlist, the enrolment lifecycle, the student record (S1-ENR)
    handleEnrolmentLifeOperations(own, {
      transact: tenancy,
      now,
      newId,
      random: n => crypto.getRandomValues(new Uint8Array(n)),
      cipher: recordCipher,
    });
    // programmes, ECTS and course registration in a window (U1-PROG, docs/adr/093)
    handleProgrammeOperations(own, { transact: tenancy, now, newId, cipher: recordCipher });
    // graduation rules, the degree audit, what-if and signed transcripts (U1-GRAD, docs/adr/101, 102)
    const signer: Signer | null =
      parts.signer !== undefined
        ? parts.signer
        : env.NOEMA_SIGNING_KEYS
          ? lazySigner(() => parseSigningKeys(env.NOEMA_SIGNING_KEYS ?? ''))
          : productionEnv(env)
            ? null
            : lazySigner(ephemeralSigningKeys);
    signingKeysUnset = parts.signer === undefined && !env.NOEMA_SIGNING_KEYS;
    let font: TrueType | undefined;
    if (env.NOEMA_PDF_FONT)
      try {
        font = readTrueType(new Uint8Array(readFileSync(env.NOEMA_PDF_FONT)));
      } catch {
        pdfFontUnset = 'pdf_font_unreadable';
      }
    else pdfFontUnset = 'pdf_font_unset';
    const credWords =
      parts.credWords ??
      reviewedWordsFrom(env.NOEMA_CRED_I18N_DIR ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'i18n', 'inst-cred'));
    const checkBase = `${(env.NOEMA_SITE_URL ?? 'https://noema-academy.com').replace(/\/+$/, '')}/#/check/`;
    const printer = pdfPrinter(font ? { font } : {});
    const credApiBase = env.NOEMA_API_PUBLIC_URL ?? 'https://api.noema-academy.com';
    handleGraduationOperations(own, { transact: tenancy, now, newId, signer, printer, words: credWords, checkBase, apiBase: credApiBase });
    // certificates, verifiable credentials (Open Badges 3.0), micro-credentials, wallet offers (OID4VCI 1.0) and revocation
    // (Bitstring Status List) with the same key (C1-CRED, docs/adr/104, 105)
    const credDeps = {
      transact: tenancy,
      now,
      random: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
      signer,
      vc: nodeVcCrypto(),
      apiBase: credApiBase,
    };
    handleCredentialOperations(own, { ...credDeps, newId, printer, words: credWords, checkBase });
    credEndpoints = credentialEndpoints(credDeps);
    // a school's exams: the item bank, blueprints, variants, accommodations, oral sheets (S1-ASM, docs/adr/087)
    handleExamOperations(own, {
      transact: tenancy,
      now,
      newId,
      random: n => crypto.getRandomValues(new Uint8Array(n)),
      cipher: recordCipher,
    });
    // marking a school's exams: blind marking, moderation, release, appeals, item analysis (S1-MARK, docs/adr/089)
    handleMarkingOperations(own, { transact: tenancy, now, newId, random: n => crypto.getRandomValues(new Uint8Array(n)) });
    // the diagnosis after an exam's score is final (LX-EXAM, docs/adr/090): S1-ASM's sittings and sheets; S1-MARK's release
    // and written responses plug in as the MarkingExtension (docs/adr/089)
    handleExamDiagnosisOperations(own, { transact: tenancy, now, newId, results: examFinalResults(markingExtension) });
    // class spaces (C4-SPACE)
    handleClassroomOperations(own, { transact: tenancy, now, newId });
    // the share contract per enrolment (E1-SHARE)
    handleShareOperations(own, { transact: tenancy, now, newId });
    // notifications and their choices (TH1-NOT)
    handleNotifyOperations(own, { transact: tenancy, now, newId, vapidPublicKey: env.NOEMA_VAPID_PUBLIC_KEY ?? null });
    // a school's announcements and conversations (TH1-COMM, docs/adr/082)
    handleMessagingOperations(own, { transact: tenancy, now, newId });
    handleOfficeOperations(own, { transact: tenancy, now, newId });
    handleProfileOperations(own, { transact: tenancy, now, newId });
    handleAssignmentOperations(own, { transact: tenancy, now, newId });
    // the homework load across classes and the oral check of authenticity (S1-ASG, docs/adr/086)
    handleWorkloadOperations(own, { transact: tenancy, now, newId });
    handleOralCheckOperations(own, { transact: tenancy, now, newId });
    // submissions (A1-ASG part 2): parts go straight to the file store
    handleSubmissionOperations(own, { transact: tenancy, now, newId, files: parts.files !== undefined ? parts.files : filesFrom(env) });
    // rubrics, grades and comments (A1-ASG part 3)
    handleFeedbackOperations(own, { transact: tenancy, now, newId, files: parts.files !== undefined ? parts.files : filesFrom(env) });
    handleGroupOperations(own, { transact: tenancy, now, newId });
    handleTutoringOperations(own, { transact: tenancy, now, newId });
    // a tutor's ledger; payments through the provider registry (only `manual` until a vendor, TD-15)
    handlePaymentOperations(own, { transact: tenancy, now, newId, providers: paymentProviders(manualProvider) });
    // progress reports and calendars (docs/adr/044)
    handleReportOperations(own, { transact: tenancy, now, newId });
    // the gradebook (docs/adr/045)
    handleGradebookOperations(own, { transact: tenancy, now, newId });
    // early warnings, progress reports, normalisation (docs/adr/091); IRT reads the exams' oral and practical sheets and
    // S1-MARK's released item scores (docs/adr/089)
    handleGradesOperations(own, { transact: tenancy, now, newId, itemResponses: combinedResponses(examSheetResponses, markedResponses) });
    // each learner's portfolio (docs/adr/091)
    handlePortfolioOperations(own, { transact: tenancy, now, newId });
    // the school's reports and its staff's workload, the anonymous course evaluation, the exports (docs/adr/095);
    // S1-LRS adds its xAPI export kind with `regenerate` (and keepExport) of the exports
    handleSchoolReportOperations(own, { transact: tenancy, now, newId });
    handleEvaluationOperations(own, { transact: tenancy, now, newId });
    const xapiDeps = { transact: tenancy, now, newId, secrets, hmac: hmacHex };
    // quality-assurance packs of a programme (U1-QA, docs/adr/106): templates as plugins, the preview and gap check, the
    // export as a job (the worker makes it: noema-worker-node.ts), its history; a pack is made again by integ.get_export
    const qaDeps = { transact: tenancy, now, newId, templates: qaTemplateCatalog() };
    handleQaOperations(own, { ...qaDeps, platform: transact });
    handleExportOperations(own, {
      transact: tenancy,
      now,
      newId,
      regenerate: { xapi: xapiRegenerate(xapiDeps), qa_pack: qaRegenerate(qaDeps) },
    });
    // the xAPI export of a class (S1-LRS, docs/adr/097): the LRS's statements as a file, a receipt among the exports
    handleXapiExportOperations(own, xapiDeps);
    // a school's learning record store (S1-LRS, docs/adr/097): its credentials sealed with NOEMA_SECRETS_KEY
    handleLrsOperations(own, { transact: tenancy, now, newId, secrets, random: n => crypto.getRandomValues(new Uint8Array(n)) });
    // wellbeing alerts for the counsellor and the wellbeing alert reviewer only (docs/adr/097)
    handleWellbeingOperations(own, { transact: tenancy, now, newId });
    // the pending-work board (docs/adr/046)
    handlePendingOperations(own, { transact: tenancy, now });
    // the class picture and reteaching lessons (docs/adr/047)
    handleInsightOperations(own, { transact: tenancy, now, newId });
    // the school's learning aggregates the worker works out (docs/adr/096)
    handleProgrammeLearningOperations(own, { transact: tenancy, now });
    // content quality from mistakes: the statistics the worker keeps (docs/adr/048)
    handleQualityOperations(own, { transact: tenancy, now });
    // the dashboards per role (docs/adr/051)
    handleDashboardOperations(own, { transact: tenancy, now });
    // the pedagogy catalogue: releases and proposed corrections, platform-wide (docs/adr/055)
    const pedagogy = parts.pedagogy ?? (!parts.outbox && db ? pgPedagogyTx(db) : memoryPedagogyTx(memoryPedagogyCatalog(), outbox));
    const catalog = catalogReader();
    handlePedagogyOperations(own, { transact: pedagogy, now, newId }, catalog);
    // lesson plans with their pedagogy, learning outcomes and the dimension check (docs/adr/060)
    handlePlanDraftOperations(own, handleLessonPlanOperations(own, { transact: tenancy, catalog: pedagogy, reader: catalog, now, newId }));
    // teacher development: rehearsals, simulations on the teaching engines (plugins of kind simulation), diagnoses of
    // virtual learners and private training suggestions (docs/adr/062, 063)
    handleTrainingOperations(own, { transact: tenancy, now, newId, engines: teachingEngines(), catalog: pedagogy, reader: catalog });
    // reflection with data and the teacher's advisor: reflections, insights and one technique a week (docs/adr/099)
    handleReflectionOperations(own, { transact: tenancy, now, newId });
    // the teacher's progress as derived records, badges, peer observation and practice groups (docs/adr/100)
    handleProgressOperations(own, { transact: tenancy, catalog: pedagogy, reader: catalog, now, newId });
    handleObservationOperations(own, { transact: tenancy, now, newId });
    handlePracticeGroupOperations(own, { transact: tenancy, now, newId });
    // pedagogy at run time with the teacher, and a teacher's private predictions (docs/adr/064)
    handlePolicyOperations(own, { transact: tenancy, catalog: pedagogy, reader: catalog, now, newId });
    handlePredictionOperations(own, { transact: tenancy, now, newId });
    // a tool task checked in the learner's own account (docs/adr/057): the tools' own hosts only (a learner's workspace or stack
    // must be of the vendor's domains and resolve to a public address: pinnedFetch), no redirect, the key for that call only;
    // the checks of a published task come from its public pack where the deployment can read packs (NOEMA_PACKS_URL)
    // a production server never grades with a key of its own process: behind a load balancer a nonce issued by one replica
    // would be refused at random by another (phase 6 review 2, C12). Without the shared key it still starts (the image sets
    // NODE_ENV=production on every deployment, and one missing setting must not take the whole API down): only checks on
    // the learner's computer answer dependency.unavailable, and the start logs it. A development server keeps its own key.
    const nonceKey = nonceSecret ?? (productionEnv(env) ? null : crypto.randomUUID() + crypto.randomUUID());
    packsUnread = !parts.toolTasks && !env.NOEMA_PACKS_URL;
    const published = parts.toolTasks ?? (env.NOEMA_PACKS_URL ? packsFrom(env.NOEMA_PACKS_URL) : undefined);
    // the owner key of a person on the runner, the tickets and terminal@1's check: keyed with the runner's secret (review R15)
    const owners =
      env.NOEMA_RUNNER_SECRET && env.NOEMA_RUNNER_SECRET.length >= MIN_SECRET_CHARS ? ownerKeyer(env.NOEMA_RUNNER_SECRET) : ownerKey;
    handleToolTaskOperations(own, {
      transact: tenancy,
      now,
      newId,
      tools: createToolRegistry({ fetch: parts.toolFetch ?? pinnedFetch(), now, workspaces }),
      deadline: () => AbortSignal.timeout(25_000),
      deadlineMs: 25_000,
      // a check fans out to many vendor calls: a rate of its own per person, beside the global one (review T29)
      limiter: memoryRateLimiter({ name: 'tool_checks', limit: 30, windowSec: 60 }, now),
      ...(published ? { published } : {}),
      ownerKey: owners,
      // the single-use nonces of checks on the learner's own computer (docs/adr/083): keyed with a secret every replica
      // shares (NOEMA_TOOL_NONCE_SECRET, else the runner's), so a nonce one replica issued is taken on another; else a key
      // of this process (a development server, one replica), said once at start (review C12)
      ...(nonceKey
        ? {
            nonces: createToolNonces({
              secret: nonceKey,
              now,
              random: () => crypto.randomUUID().replace(/-/g, '').slice(0, 8),
            }),
          }
        : {}),
    });
    // the server runner (docs/adr/072): a learner's program in a language the browser cannot run, through the runner
    // service (signed HTTP); 30 runs in 10 minutes and two at a time per person, beside the global rate
    runnerUnset = parts.codeRunner === undefined && !codeRunnerFrom(env, now);
    handleCodeRunOperations(own, {
      runner: parts.codeRunner !== undefined ? parts.codeRunner : codeRunnerFrom(env, now),
      transact: tenancy,
      now,
      newId,
      limiter: memoryRateLimiter({ name: 'code_runs', limit: 30, windowSec: 600 }, now),
      concurrent: 2,
    });
    // terminal workspaces (docs/adr/072 "Phase 4b"): 10 new workspaces in 10 minutes and 30 tickets a minute per person
    handleWorkspaceOperations(own, {
      runner: workspaces,
      tickets,
      transact: tenancy,
      now,
      newId,
      openLimiter: memoryRateLimiter({ name: 'workspace_opens', limit: 10, windowSec: 600 }, now),
      ticketLimiter: memoryRateLimiter({ name: 'workspace_tickets', limit: 30, windowSec: 60 }, now),
      // desktops' WebRTC (phase 4c): TURN credentials of the REST scheme, or none (KasmVNC only)
      turn: parts.turn !== undefined ? parts.turn : turnFrom(env),
      // who may open what (review R7): a published task as its pack names it; desktops per NOEMA_RUNNER_DESKTOPS, 6 an hour
      ...(published ? { published } : {}),
      // phase 5: a published desktop task's starting files, read from the same bucket and uploaded after the open
      ...(parts.toolFiles ? { toolFiles: parts.toolFiles } : env.NOEMA_PACKS_URL ? { toolFiles: toolFilesFrom(env.NOEMA_PACKS_URL) } : {}),
      sleep: ms => new Promise<void>(r => setTimeout(r, ms)),
      desktops: desktopPolicy(env.NOEMA_RUNNER_DESKTOPS),
      desktopLimiter: memoryRateLimiter({ name: 'workspace_desktops', limit: 6, windowSec: 3600 }, now),
      ownerKey: owners,
    });
    // webhooks (P0-HOOK); the worker sends them
    handleHookOperations(own, { transact: tenancy, now, newId, newSecret: () => newWebhookSecret() });
    handleRegistryOperations(own, registry, name => name.startsWith('ops.') || own.handled().includes(name));
  }
  const verifier =
    parts.verifier !== undefined
      ? parts.verifier
      : env.SUPABASE_JWKS_URL || env.SUPABASE_JWT_SECRET || env.NOEMA_SERVICE_KEY_SHA256
        ? jwtVerifier({
            ...(env.SUPABASE_JWKS_URL ? { jwksUrl: env.SUPABASE_JWKS_URL } : {}),
            ...(env.NOEMA_SERVICE_KEY_SHA256 ? { serviceKeyDigests: env.NOEMA_SERVICE_KEY_SHA256.split(',') } : {}),
            ...(env.SUPABASE_JWT_SECRET ? { hsSecret: env.SUPABASE_JWT_SECRET } : {}),
            ...(env.SUPABASE_JWT_ISSUER ? { issuer: env.SUPABASE_JWT_ISSUER } : {}),
            ...(env.SUPABASE_JWT_AUDIENCE ? { audience: env.SUPABASE_JWT_AUDIENCE } : {}),
            fetch: (input, init) => fetch(input, init),
            now,
            subtle: crypto.subtle,
          })
        : null;
  const tracer =
    parts.tracer ??
    (env.OTEL_EXPORTER_OTLP_ENDPOINT
      ? createTracer({
          sink: otlpSink({
            endpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
            resource: { service: 'noema-api', version, environment: env.NOEMA_ENVIRONMENT ?? 'development' },
            fetch: (input, init) => fetch(input, init),
            headers: otlpHeaders(env.OTEL_EXPORTER_OTLP_HEADERS),
          }),
          now,
          random: randomFill,
        })
      : discardTracer(now, randomFill));
  // said once at start (review U5): without NOEMA_PACKS_URL, a check of a published course's tool task is refused
  // (input.constraint, rule tool.published, reason no-source); only a learner's own local pack can be checked
  if (packsUnread) tracer.log('warn', 'noema.api.tool_tasks', { 'error.type': 'packs_url_unset' });
  if (calendarKeyUnset)
    tracer.log(productionEnv(env) ? 'error' : 'warn', 'noema.api.calendar', {
      'error.type': productionEnv(env) ? 'calendar_key_unset_feeds_off' : 'calendar_key_unset',
    });
  // NOEMA_PROXY_HOPS (S1-R2-02): unset in production is an error at start; a forwarded request while it is unset, an error
  // once (the client is then taken one hop in, which is right only behind exactly one proxy)
  if (proxyHops === null && productionEnv(env))
    tracer.log('error', 'noema.api.proxy_hops', { 'error.type': env.NOEMA_PROXY_HOPS?.trim() ? 'proxy_hops_invalid' : 'proxy_hops_unset' });
  undeclaredProxy.say = () => {
    tracer.log('error', 'noema.api.proxy_hops', { 'error.type': 'proxy_hops_unset_behind_proxy' });
  };
  sideFailures.log = (transport, e) => {
    tracer.log(isInternal(e) ? 'error' : 'warn', `noema.${transport}.failed`, { 'noema.transport': transport, ...errorAttributes(e) });
  };
  if (ltiKeysUnset) tracer.log('warn', 'noema.api.lti', { 'error.type': productionEnv(env) ? 'lti_keys_unset' : 'lti_keys_ephemeral' });
  if (signingKeysUnset)
    tracer.log('warn', 'noema.api.transcripts', { 'error.type': productionEnv(env) ? 'signing_keys_unset' : 'signing_keys_ephemeral' });
  if (pdfFontUnset) tracer.log('info', 'noema.api.pdf', { 'error.type': pdfFontUnset });
  if (runnerUnset) tracer.log('info', 'noema.api.code_runner', { 'error.type': 'runner_url_unset' });
  // a nonce issued by one replica is "forged" on another unless they share a key (review C12)
  if (!nonceSecret)
    tracer.log(productionEnv(env) ? 'error' : 'warn', 'noema.api.tool_nonce', {
      'error.type': productionEnv(env) ? 'nonce_secret_unset_checks_off' : 'nonce_secret_unset',
    });
  const limit = Number(env.NOEMA_RATE_LIMIT ?? '600');
  const limiter =
    parts.limiter ?? memoryRateLimiter({ name: 'person', limit: Number.isFinite(limit) && limit > 0 ? limit : 600, windowSec: 60 }, now);
  const agentClients = new Set(
    (env.NOEMA_AGENT_CLIENTS ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  );
  const personClients = new Set(
    (env.NOEMA_PERSON_CLIENTS ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  );
  const deps: ServerDeps = {
    registry,
    bus,
    verifier,
    tracer,
    limiter,
    now,
    newId,
    defaultScopes,
    version,
    agentClients,
    personClients,
    asCaller: (kind, run) => callers.run(kind, run),
  };
  const allowedOrigins = (env.NOEMA_API_ORIGINS ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const bodyLimits = bodyLimitsOf(env);
  const http = createHttpApi(deps, { allowedOrigins, ready, bodyLimits, bodyBudget, clientOf });
  // the public LTI and credential endpoints a stranger posts to: small caps under the same budget
  // (phase-5 review S1-01, docs/adr/029 "Public endpoints")
  // each guard its own limiter: the wallets' exchange per client address; the LTI paths none here (the login counts per
  // platform inside, and a refusal is the localized launch page the LMS's frame shows; phase-5 review 2 S1-R2-02)
  const walletLimiter = memoryRateLimiter({ name: 'wallet_endpoints', limit: WALLET_CALLS_PER_MINUTE, windowSec: 60 }, now);
  const trustedHops = Math.max(0, Math.min(5, Number.parseInt(env.NOEMA_TRUSTED_PROXY_HOPS ?? '0', 10) || 0));
  if (trustedHops === 0 && productionEnv(env)) tracer.log('warn', 'noema.api.public', { 'error.type': 'trusted_proxy_hops_unset' });
  const ltiPage = ltiWords ? ltiRefusal(ltiWords, ltiRandom) : null;
  const ltiGuarded = lti
    ? guardPublic(lti, {
        route: ltiRoute,
        budget: bodyBudget,
        limiter: null,
        trustedHops,
        refuse: (req, status, code, headers) =>
          ltiPage
            ? ltiPage(req, code === 'input.too_large' ? 'too_large' : code === 'rate.busy' ? 'unavailable' : 'busy', status, null, headers)
            : new Response(null, { status, headers }),
      })
    : null;
  const credGuarded = credEndpoints
    ? guardPublic(credEndpoints, { route: credRoute, budget: bodyBudget, limiter: walletLimiter, trustedHops })
    : null;
  const mcp = createMcpServer(deps, { allowedOrigins, instructions: INSTRUCTIONS, bodyLimits, bodyBudget });
  /**
   * a transport beside HTTP and MCP (S1-10): a server span continuing the caller's trace, the duration as a metric, a log
   * line for an answer of 500 or more (and the error, by sideFailures), and 503 while draining when it takes changes
   */
  const beside = async (
    transport: 'scim' | 'calendar',
    req: Request,
    handle: (req: Request) => Promise<Response>,
    refuseWhileDraining: boolean,
  ): Promise<Response> => {
    const started = now();
    const traceparent = req.headers.get('traceparent');
    const span = tracer.start(`${transport} ${req.method}`, {
      kind: 'server',
      ...(traceparent ? { parent: traceparent } : {}),
      attributes: { 'noema.transport': transport },
    });
    let status = 500;
    try {
      if (refuseWhileDraining && draining.on) {
        status = 503;
        return new Response(null, { status, headers: { 'retry-after': '5', 'cache-control': 'no-store' } });
      }
      const res = await handle(req);
      status = res.status;
      return res;
    } catch (thrown) {
      sideFailures.log(transport, NoemaError.from(thrown));
      return new Response(null, { status: 500, headers: { 'cache-control': 'no-store' } });
    } finally {
      span.set({ 'http.status_code': status });
      if (status >= 500) {
        span.fail(`http_${String(status)}`);
        tracer.log(status === 503 ? 'warn' : 'error', `noema.${transport}.answered`, { 'http.status_code': status }, span);
      }
      span.end();
      tracer.metric('noema.transport.duration', now() - started, {
        kind: 'histogram',
        unit: 'ms',
        attributes: { 'noema.transport': transport, 'http.status_code': status },
      });
    }
  };
  return {
    http,
    mcp,
    tracer,
    tickets,
    drain: () => {
      draining.on = true;
    },
    fetch: req => {
      const path = new URL(req.url).pathname.replace(/\/+$/, '');
      if (path === '/mcp') return mcp.handle(req);
      // SCIM 2.0 for identity providers (docs/adr/079): its own protocol, its own bearer (a SCIM token); it takes no change
      // while the replica drains (S1-10)
      if (scim && (path === SCIM_PREFIX || path.startsWith(`${SCIM_PREFIX}/`))) return beside('scim', req, scim, true);
      // a person's calendar feed (docs/adr/085): iCalendar for calendar apps, the address itself the secret (read while
      // draining: a calendar app takes a 503 for a broken subscription)
      if (calendarFeed && path.startsWith(`${CALENDAR_FEED_PREFIX}/`)) return beside('calendar', req, calendarFeed, false);
      // LTI 1.3 (docs/adr/092): the login, the launch, the tool's JWKS and the deep-linking return page
      if (ltiGuarded && path.startsWith(`${LTI_PREFIX}/`)) return ltiGuarded(req);
      // verifiable credentials (docs/adr/104, 105): the issuer, its keys, its status lists and a wallet's OID4VCI exchange
      if (credGuarded && CRED_ROUTES.some(p => path.startsWith(p))) return credGuarded(req);
      return http.handle(req);
    },
  };
}
