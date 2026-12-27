/**
 * LtiStore and LtiScoreQueue over cloud/sql/institutions/056_lti.sql (plan U1-LTI, docs/adr/092). The store runs in the
 * tenancy transaction, where row-level security names the person; a login's platform comes from inst.lti_platform_find
 * and an issuer's clash from inst.lti_issuer_taken (security definer); a launch's nonce is unique per platform (a replay
 * inserts nothing). The queue is the worker's: inst.lti_score_claim and inst.lti_score_finish. Statements are
 * parameterised; a launch's facts travel as jsonb, AGS scopes as text[].
 */
import { NoemaError } from '../../kernel/errors.ts';
import {
  LTI_LIMITS,
  type LaunchFacts,
  type LtiContext,
  type LtiLaunch,
  type LtiLineItem,
  type LtiPlatform,
  type LtiScore,
  type LtiUser,
  type PlatformStatus,
  type RosterSyncEntry,
  type RosterTrigger,
  type ScoreStatus,
} from '../../contracts/lti.ts';
import type { LtiRosterDue, LtiScoreQueue, LtiStore } from '../../ports/lti.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
/** a jsonb value as the driver gives it (parsed, or its text) */
const json = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);
const n = (v: Num): number => Number(v);
const nn = (v: Num | null): number | null => (v === null ? null : Number(v));

interface PlatformRow {
  id: string;
  tenant_id: string;
  issuer: string;
  client_id: string;
  auth_login_url: string;
  auth_token_url: string;
  jwks_url: string;
  token_audience: string | null;
  registered_by: string;
  status: string;
  revision: Num;
  created_at: Num;
  updated_at: Num;
}
const PLATFORM =
  'id, tenant_id, issuer, client_id, auth_login_url, auth_token_url, jwks_url, token_audience, registered_by, status, revision, created_at, updated_at';
export const platformOf = (r: PlatformRow): LtiPlatform =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    issuer: r.issuer,
    clientId: r.client_id,
    authLoginUrl: r.auth_login_url,
    authTokenUrl: r.auth_token_url,
    jwksUrl: r.jwks_url,
    tokenAudience: r.token_audience,
    registeredBy: r.registered_by,
    status: r.status as PlatformStatus,
    revision: n(r.revision),
    createdAt: n(r.created_at),
    updatedAt: n(r.updated_at),
  });

interface UserRow {
  tenant_id: string;
  platform_id: string;
  sub: string;
  person_id: string;
  created_at: Num;
  last_launch_at: Num;
}
const USER = 'tenant_id, platform_id, sub, person_id, created_at, last_launch_at';
const userOf = (r: UserRow): LtiUser =>
  Object.freeze({
    tenantId: r.tenant_id,
    platformId: r.platform_id,
    sub: r.sub,
    personId: r.person_id,
    createdAt: n(r.created_at),
    lastLaunchAt: n(r.last_launch_at),
  });

interface ContextRow {
  tenant_id: string;
  platform_id: string;
  context_id: string;
  class_id: string;
  memberships_url: string | null;
  line_items_url: string | null;
  ags_scopes: string[];
  roster_sync: boolean;
  roster_log: unknown;
  created_at: Num;
  updated_at: Num;
}
const CONTEXT =
  'tenant_id, platform_id, context_id, class_id, memberships_url, line_items_url, ags_scopes, roster_sync, roster_log, created_at, updated_at';
interface LogRow {
  at: Num;
  trigger: RosterTrigger;
  joined: number;
  left: number;
  same: number;
  waiting: number;
  error: string | null;
}
const logOf = (raw: unknown): readonly RosterSyncEntry[] =>
  Object.freeze(
    (json(raw) as LogRow[]).map(e =>
      Object.freeze({ at: n(e.at), trigger: e.trigger, joined: e.joined, left: e.left, same: e.same, waiting: e.waiting, error: e.error }),
    ),
  );
const contextOf = (r: ContextRow): LtiContext =>
  Object.freeze({
    tenantId: r.tenant_id,
    platformId: r.platform_id,
    contextId: r.context_id,
    classId: r.class_id,
    membershipsUrl: r.memberships_url,
    lineItemsUrl: r.line_items_url,
    agsScopes: Object.freeze([...r.ags_scopes]),
    rosterSync: r.roster_sync,
    rosterLog: logOf(r.roster_log),
    createdAt: n(r.created_at),
    updatedAt: n(r.updated_at),
  });

interface LineRow {
  id: string;
  tenant_id: string;
  platform_id: string;
  class_id: string;
  context_id: string;
  assignment_id: string;
  line_item_url: string | null;
  label: string;
  score_maximum: Num;
  created_at: Num;
  updated_at: Num;
}
const LINE = 'id, tenant_id, platform_id, class_id, context_id, assignment_id, line_item_url, label, score_maximum, created_at, updated_at';
export const lineOf = (r: LineRow): LtiLineItem =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    platformId: r.platform_id,
    classId: r.class_id,
    contextId: r.context_id,
    assignmentId: r.assignment_id,
    lineItemUrl: r.line_item_url,
    label: r.label,
    scoreMaximum: n(r.score_maximum),
    createdAt: n(r.created_at),
    updatedAt: n(r.updated_at),
  });

interface LaunchRow {
  id: string;
  tenant_id: string;
  platform_id: string;
  nonce: string;
  person_id: string | null;
  facts: LaunchFacts;
  created_at: Num;
  expires_at: Num;
  used_at: Num | null;
  class_id: string | null;
  answered_at: Num | null;
}
const LAUNCH = 'id, tenant_id, platform_id, nonce, person_id, facts, created_at, expires_at, used_at, class_id, answered_at';
const launchOf = (r: LaunchRow): LtiLaunch =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    platformId: r.platform_id,
    nonce: r.nonce,
    personId: r.person_id,
    facts: json(r.facts) as LaunchFacts,
    createdAt: n(r.created_at),
    expiresAt: n(r.expires_at),
    usedAt: nn(r.used_at),
    classId: r.class_id,
    answeredAt: nn(r.answered_at),
  });

interface ScoreRow {
  id: string;
  tenant_id: string;
  platform_id: string;
  line_item_id: string;
  class_id: string;
  learner_id: string;
  user_sub: string;
  score: Num;
  entry_id: string;
  status: string;
  attempts: Num;
  next_at: Num;
  http_status: Num | null;
  error: string | null;
  requested_by: string;
  created_at: Num;
  updated_at: Num;
}
const SCORE =
  'id, tenant_id, platform_id, line_item_id, class_id, learner_id, user_sub, score, entry_id, status, attempts, next_at, http_status, error, requested_by, created_at, updated_at';
export const scoreOf = (r: ScoreRow): LtiScore =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    platformId: r.platform_id,
    lineItemId: r.line_item_id,
    classId: r.class_id,
    learnerId: r.learner_id,
    userSub: r.user_sub,
    score: n(r.score),
    entryId: r.entry_id,
    status: r.status as ScoreStatus,
    attempts: n(r.attempts),
    nextAt: n(r.next_at),
    httpStatus: nn(r.http_status),
    error: r.error,
    requestedBy: r.requested_by,
    createdAt: n(r.created_at),
    updatedAt: n(r.updated_at),
  });

/** launches older than this go when a new one comes in the tenant */
const LAUNCH_KEEP_MS = 86_400_000;

export function pgLtiStore(tx: SqlClient): LtiStore {
  return {
    async platforms(tenantId) {
      return (
        await tx.query<PlatformRow>(`select ${PLATFORM} from inst.lti_platforms where tenant_id = $1 order by created_at, id`, [tenantId])
      ).map(platformOf);
    },
    async platform(tenantId, id) {
      const rows = await tx.query<PlatformRow>(`select ${PLATFORM} from inst.lti_platforms where tenant_id = $1 and id = $2`, [
        tenantId,
        id,
      ]);
      return rows[0] ? platformOf(rows[0]) : null;
    },
    async savePlatform(p, expected) {
      const taken = await tx.query<{ t: boolean }>('select inst.lti_issuer_taken($1, $2, $3) as t', [p.issuer, p.clientId, p.id]);
      if (taken[0]?.t) throw new NoemaError('input.constraint', 'refused: issuer_taken', { params: { rule: 'issuer_taken' } });
      const values = [
        p.id,
        p.tenantId,
        p.issuer,
        p.clientId,
        p.authLoginUrl,
        p.authTokenUrl,
        p.jwksUrl,
        p.tokenAudience,
        p.registeredBy,
        p.status,
        p.revision,
        p.createdAt,
        p.updatedAt,
      ];
      if (expected === 0) {
        const rows = await tx.query<{ id: string }>(
          `insert into inst.lti_platforms (${PLATFORM}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           on conflict do nothing returning id`,
          values,
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ id: string }>(
        `update inst.lti_platforms set issuer = $3, client_id = $4, auth_login_url = $5, auth_token_url = $6, jwks_url = $7,
                token_audience = $8, registered_by = $9, status = $10, revision = $11, updated_at = $12
          where id = $1 and tenant_id = $2 and revision = $13 returning id`,
        [...values.slice(0, 11), p.updatedAt, expected],
      );
      return rows.length === 1;
    },
    async deployments(tenantId, platformId) {
      const rows = await tx.query<{ tenant_id: string; platform_id: string; deployment_id: string; created_at: Num }>(
        'select tenant_id, platform_id, deployment_id, created_at from inst.lti_deployments where tenant_id = $1 and platform_id = $2 order by deployment_id',
        [tenantId, platformId],
      );
      return rows.map(r =>
        Object.freeze({ tenantId: r.tenant_id, platformId: r.platform_id, deploymentId: r.deployment_id, createdAt: n(r.created_at) }),
      );
    },
    async setDeployments(tenantId, platformId, ids, at) {
      await tx.query(
        'delete from inst.lti_deployments where tenant_id = $1 and platform_id = $2 and not (deployment_id = any ($3::text[]))',
        [tenantId, platformId, [...ids]],
      );
      await tx.query(
        `insert into inst.lti_deployments (tenant_id, platform_id, deployment_id, created_at)
         select $1, $2, d, $4 from unnest($3::text[]) as d on conflict do nothing`,
        [tenantId, platformId, [...ids], at],
      );
    },
    async findPlatform(issuer, clientId) {
      const rows = await tx.query<{ f: { platform: PlatformRow; deployments: string[] } | null }>(
        'select inst.lti_platform_find($1, $2) as f',
        [issuer, clientId],
      );
      const f = json(rows[0]?.f ?? null) as { platform: PlatformRow; deployments: string[] } | null;
      return f ? { platform: platformOf(f.platform), deploymentIds: Object.freeze([...f.deployments]) } : null;
    },
    async health(tenantId, platformId, since, picksSince) {
      // each count under the person's row rules, as a read of the table would be
      const rows = await tx.query<{
        people: Num;
        last_launch_at: Num | null;
        courses: Num;
        grade_courses: Num;
        roster_courses: Num;
        roster_syncing: Num;
        last_roster: unknown;
        picks: Num;
        line_items: Num;
        pending: Num;
        failed: Num;
        sent: Num;
        oldest_pending_at: Num | null;
        last_sent_at: Num | null;
        grade_classes: unknown;
      }>(
        `select
           (select count(*) from inst.lti_users u where u.tenant_id = $1 and u.platform_id = $2 and u.last_launch_at >= $3) as people,
           (select max(u.last_launch_at) from inst.lti_users u where u.tenant_id = $1 and u.platform_id = $2) as last_launch_at,
           (select count(*) from inst.lti_contexts c where c.tenant_id = $1 and c.platform_id = $2) as courses,
           (select count(*) from inst.lti_contexts c where c.tenant_id = $1 and c.platform_id = $2 and c.line_items_url is not null) as grade_courses,
           (select count(*) from inst.lti_contexts c where c.tenant_id = $1 and c.platform_id = $2 and c.memberships_url is not null) as roster_courses,
           (select count(*) from inst.lti_contexts c where c.tenant_id = $1 and c.platform_id = $2 and c.roster_sync) as roster_syncing,
           (select c.roster_log -> 0 from inst.lti_contexts c where c.tenant_id = $1 and c.platform_id = $2 and jsonb_array_length(c.roster_log) > 0
             order by (c.roster_log -> 0 ->> 'at')::bigint desc limit 1) as last_roster,
           (select count(*) from inst.lti_launches l where l.tenant_id = $1 and l.platform_id = $2 and l.answered_at >= $4) as picks,
           (select count(*) from inst.lti_line_items l where l.tenant_id = $1 and l.platform_id = $2) as line_items,
           (select count(*) from inst.lti_scores s where s.tenant_id = $1 and s.platform_id = $2 and s.status in ('pending', 'sending')) as pending,
           (select count(*) from inst.lti_scores s where s.tenant_id = $1 and s.platform_id = $2 and s.status = 'failed') as failed,
           (select count(*) from inst.lti_scores s where s.tenant_id = $1 and s.platform_id = $2 and s.status = 'sent') as sent,
           (select min(s.created_at) from inst.lti_scores s where s.tenant_id = $1 and s.platform_id = $2 and s.status in ('pending', 'sending')) as oldest_pending_at,
           (select max(s.updated_at) from inst.lti_scores s where s.tenant_id = $1 and s.platform_id = $2 and s.status = 'sent') as last_sent_at,
           (select coalesce(jsonb_agg(jsonb_build_object('classId', x.class_id, 'failed', x.failed, 'pending', x.pending)), '[]'::jsonb)
              from (select s.class_id, count(*) filter (where s.status = 'failed') as failed,
                           count(*) filter (where s.status in ('pending', 'sending')) as pending
                      from inst.lti_scores s
                     where s.tenant_id = $1 and s.platform_id = $2 and s.status in ('pending', 'sending', 'failed')
                     group by s.class_id order by 2 desc, 3 desc, s.class_id limit $5) x) as grade_classes`,
        [tenantId, platformId, since, picksSince, LTI_LIMITS.healthClasses],
      );
      const r = rows[0];
      const last = r?.last_roster ? (json(r.last_roster) as LogRow) : null;
      return {
        people: n(r?.people ?? 0),
        lastLaunchAt: nn(r?.last_launch_at ?? null),
        courses: n(r?.courses ?? 0),
        gradeCourses: n(r?.grade_courses ?? 0),
        rosterCourses: n(r?.roster_courses ?? 0),
        rosterSyncing: n(r?.roster_syncing ?? 0),
        lastRosterAt: last ? n(last.at) : null,
        lastRosterError: last?.error ?? null,
        picks: n(r?.picks ?? 0),
        lineItems: n(r?.line_items ?? 0),
        pending: n(r?.pending ?? 0),
        failed: n(r?.failed ?? 0),
        sent: n(r?.sent ?? 0),
        oldestPendingAt: nn(r?.oldest_pending_at ?? null),
        lastSentAt: nn(r?.last_sent_at ?? null),
        gradeClasses: ((json(r?.grade_classes ?? []) ?? []) as { classId: string; failed: Num; pending: Num }[]).map(x => ({
          classId: x.classId,
          failed: n(x.failed),
          pending: n(x.pending),
        })),
      };
    },

    async user(platformId, sub) {
      const rows = await tx.query<UserRow>(`select ${USER} from inst.lti_users where platform_id = $1 and sub = $2`, [platformId, sub]);
      return rows[0] ? userOf(rows[0]) : null;
    },
    async usersOf(tenantId, platformId, people) {
      const rows = await tx.query<UserRow>(
        `select ${USER} from inst.lti_users where tenant_id = $1 and platform_id = $2 and ($3::text[] is null or person_id = any ($3::text[]))`,
        [tenantId, platformId, people === null ? null : [...people]],
      );
      return rows.map(userOf);
    },
    async saveUser(u) {
      await tx.query(
        `insert into inst.lti_users (${USER}) values ($1, $2, $3, $4, $5, $6)
         on conflict (platform_id, sub) do update set last_launch_at = excluded.last_launch_at
          where inst.lti_users.tenant_id = excluded.tenant_id and inst.lti_users.person_id = excluded.person_id`,
        [u.tenantId, u.platformId, u.sub, u.personId, u.createdAt, u.lastLaunchAt],
      );
    },
    async context(platformId, contextId) {
      const rows = await tx.query<ContextRow>(`select ${CONTEXT} from inst.lti_contexts where platform_id = $1 and context_id = $2`, [
        platformId,
        contextId,
      ]);
      return rows[0] ? contextOf(rows[0]) : null;
    },
    async contextOfClass(tenantId, classId) {
      const rows = await tx.query<ContextRow>(
        `select ${CONTEXT} from inst.lti_contexts where tenant_id = $1 and class_id = $2 order by updated_at desc limit 1`,
        [tenantId, classId],
      );
      return rows[0] ? contextOf(rows[0]) : null;
    },
    async lockContext(platformId, contextId) {
      await tx.query("select pg_advisory_xact_lock(hashtextextended('inst.lti_contexts:' || $1 || ':' || $2, 0))", [platformId, contextId]);
    },
    async linkContext(c) {
      const made = await tx.query<ContextRow>(
        `insert into inst.lti_contexts (${CONTEXT}) values ($1, $2, $3, $4, $5, $6, $7, $8, ($9::text)::jsonb, $10, $11)
         on conflict (platform_id, context_id) do nothing returning ${CONTEXT}`,
        [
          c.tenantId,
          c.platformId,
          c.contextId,
          c.classId,
          c.membershipsUrl,
          c.lineItemsUrl,
          [...c.agsScopes],
          c.rosterSync,
          JSON.stringify(c.rosterLog.slice(0, LTI_LIMITS.maxRosterLog)),
          c.createdAt,
          c.updatedAt,
        ],
      );
      if (made[0]) return contextOf(made[0]);
      const had = await tx.query<ContextRow>(`select ${CONTEXT} from inst.lti_contexts where platform_id = $1 and context_id = $2`, [
        c.platformId,
        c.contextId,
      ]);
      if (!had[0] || had[0].tenant_id !== c.tenantId) throw new Error('lti_contexts: the course is linked elsewhere');
      return contextOf(had[0]);
    },
    async updateContext(platformId, contextId, p) {
      const rows = await tx.query<{ context_id: string }>(
        `update inst.lti_contexts set class_id = coalesce($3, class_id),
           memberships_url = case when $9 then $4 else memberships_url end,
           line_items_url = case when $10 then $5 else line_items_url end, ags_scopes = coalesce($6::text[], ags_scopes),
           roster_sync = coalesce($7, roster_sync), updated_at = $8
          where platform_id = $1 and context_id = $2 returning context_id`,
        [
          platformId,
          contextId,
          p.classId ?? null,
          p.membershipsUrl ?? null,
          p.lineItemsUrl ?? null,
          p.agsScopes ? [...p.agsScopes] : null,
          p.rosterSync ?? null,
          p.updatedAt,
          p.membershipsUrl !== undefined,
          p.lineItemsUrl !== undefined,
        ],
      );
      return rows.length > 0;
    },
    async logRoster(platformId, contextId, entry, at) {
      // the entry first, the oldest beyond the limit dropped, in one statement: a launch beside it loses nothing
      await tx.query(
        `update inst.lti_contexts set updated_at = greatest(updated_at, $4),
           roster_log = (select coalesce(jsonb_agg(e.value order by e.n), '[]'::jsonb)
                           from jsonb_array_elements(($3::text)::jsonb || roster_log) with ordinality as e(value, n)
                          where e.n <= $5)
          where platform_id = $1 and context_id = $2`,
        [platformId, contextId, JSON.stringify([entry]), at, LTI_LIMITS.maxRosterLog],
      );
    },

    async lineItem(tenantId, classId, assignmentId) {
      const rows = await tx.query<LineRow>(
        `select ${LINE} from inst.lti_line_items where tenant_id = $1 and class_id = $2 and assignment_id = $3`,
        [tenantId, classId, assignmentId],
      );
      return rows[0] ? lineOf(rows[0]) : null;
    },
    async lineItemsOfClass(tenantId, classId) {
      return (
        await tx.query<LineRow>(`select ${LINE} from inst.lti_line_items where tenant_id = $1 and class_id = $2 order by created_at, id`, [
          tenantId,
          classId,
        ])
      ).map(lineOf);
    },
    async saveLineItem(l) {
      await tx.query(
        `insert into inst.lti_line_items (${LINE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         on conflict (id) do update set line_item_url = excluded.line_item_url, label = excluded.label,
           score_maximum = excluded.score_maximum, context_id = excluded.context_id, platform_id = excluded.platform_id,
           updated_at = excluded.updated_at
          where inst.lti_line_items.tenant_id = excluded.tenant_id and inst.lti_line_items.class_id = excluded.class_id`,
        [
          l.id,
          l.tenantId,
          l.platformId,
          l.classId,
          l.contextId,
          l.assignmentId,
          l.lineItemUrl,
          l.label,
          l.scoreMaximum,
          l.createdAt,
          l.updatedAt,
        ],
      );
    },

    async addLaunch(l) {
      await tx.query('delete from inst.lti_launches where tenant_id = $1 and created_at < $2', [l.tenantId, l.createdAt - LAUNCH_KEEP_MS]);
      const rows = await tx.query<{ id: string }>(
        `insert into inst.lti_launches (${LAUNCH}) values ($1, $2, $3, $4, $5, ($6::text)::jsonb, $7, $8, $9, $10, $11)
         on conflict (platform_id, nonce) do nothing returning id`,
        [
          l.id,
          l.tenantId,
          l.platformId,
          l.nonce,
          l.personId,
          JSON.stringify(l.facts),
          l.createdAt,
          l.expiresAt,
          l.usedAt,
          l.classId,
          l.answeredAt,
        ],
      );
      return rows.length === 1;
    },
    async launch(tenantId, id) {
      const rows = await tx.query<LaunchRow>(`select ${LAUNCH} from inst.lti_launches where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? launchOf(rows[0]) : null;
    },
    async saveLaunch(l, was) {
      const rows = await tx.query<{ id: string }>(
        `update inst.lti_launches set used_at = $3, class_id = $4, answered_at = $5
          where tenant_id = $1 and id = $2 and used_at is not distinct from $6 and answered_at is not distinct from $7 returning id`,
        [l.tenantId, l.id, l.usedAt, l.classId, l.answeredAt, was.usedAt, was.answeredAt],
      );
      return rows.length === 1;
    },

    async addScores(list) {
      for (const s of list)
        await tx.query(
          `insert into inst.lti_scores (${SCORE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            s.id,
            s.tenantId,
            s.platformId,
            s.lineItemId,
            s.classId,
            s.learnerId,
            s.userSub,
            s.score,
            s.entryId,
            s.status,
            s.attempts,
            s.nextAt,
            s.httpStatus,
            s.error,
            s.requestedBy,
            s.createdAt,
            s.updatedAt,
          ],
        );
    },
    async scores(tenantId, lineItemId) {
      return (
        await tx.query<ScoreRow>(
          `select ${SCORE} from inst.lti_scores where tenant_id = $1 and line_item_id = $2 order by created_at desc, id desc`,
          [tenantId, lineItemId],
        )
      ).map(scoreOf);
    },
    async scoresOfClass(tenantId, classId) {
      return (
        await tx.query<ScoreRow>(
          `select ${SCORE} from inst.lti_scores where tenant_id = $1 and class_id = $2 order by created_at desc, id desc`,
          [tenantId, classId],
        )
      ).map(scoreOf);
    },
  };
}

/** The worker's courses due a sync of their class list (inst.lti_roster_due). */
export function pgLtiRosterDue(db: SqlClient): LtiRosterDue {
  return {
    async due(now, every, limit) {
      const rows = await db.query<{ tenant_id: string; class_id: string; registered_by: string }>(
        'select tenant_id, class_id, registered_by from inst.lti_roster_due($1, $2, $3)',
        [now, every, limit],
      );
      return rows.map(r => ({ tenantId: r.tenant_id, classId: r.class_id, registeredBy: r.registered_by }));
    },
  };
}

/** The worker's queue of scores (inst.lti_score_claim, inst.lti_score_finish). */
export function pgLtiScoreQueue(db: SqlClient): LtiScoreQueue {
  return {
    async claim(now, limit, perPlatform, platformId = null) {
      const rows = await db.query<{
        w: { score: ScoreRow; platform: PlatformRow; line_item: LineRow; line_items_url: string | null };
      }>('select w from inst.lti_score_claim($1, $2, $3, $4) as w', [now, limit, perPlatform, platformId]);
      return rows
        .map(row => json(row.w) as typeof row.w)
        .map(w => ({
          score: scoreOf(w.score),
          platform: platformOf(w.platform),
          lineItem: lineOf(w.line_item),
          lineItemsUrl: w.line_items_url,
        }));
    },
    async finish(id, attempt, o) {
      const rows = await db.query<{ ok: boolean }>('select inst.lti_score_finish($1, $2, $3, $4, $5, $6, $7, $8) as ok', [
        id,
        attempt,
        o.status,
        o.at,
        o.retryAt,
        o.httpStatus,
        o.error,
        o.lineItemUrl,
      ]);
      return rows[0]?.ok === true;
    },
    async release(id, attempt, at, retryAt) {
      const rows = await db.query<{ ok: boolean }>('select inst.lti_score_release($1, $2, $3, $4) as ok', [id, attempt, at, retryAt]);
      return rows[0]?.ok === true;
    },
  };
}
