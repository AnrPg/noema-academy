/**
 * LtiStore and LtiScoreQueue in memory, as cloud/sql/institutions/056_lti.sql (plan U1-LTI, docs/adr/092): the generated
 * row rules (policyOf), one platform per issuer and client id, one launch per platform's nonce, one line item per class's
 * assignment; inst.lti_platform_find for a caller who is nobody yet, and the worker's inst.lti_score_claim and
 * inst.lti_score_finish. Its tables live in the memory tenancy's, so a unit of work's rollback undoes them.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import {
  LTI_LIMITS,
  type DueRoster,
  type LtiContext,
  type LtiDeployment,
  type LtiLaunch,
  type LtiLineItem,
  type LtiPlatform,
  type LtiScore,
  type LtiUser,
  type ScoreWork,
} from '../../contracts/lti.ts';
import type { Membership, Tenant } from '../../contracts/tenancy.ts';
import type { LtiRosterDue, LtiScoreQueue, LtiStore } from '../../ports/lti.ts';
import { featureKey, type FeatureTables } from './features.ts';

export interface LtiTables {
  /** key: platform id */
  ltiPlatforms: Map<string, LtiPlatform>;
  ltiDeployments: LtiDeployment[];
  /** key: platform \u0000 sub */
  ltiUsers: Map<string, LtiUser>;
  /** key: platform \u0000 context */
  ltiContexts: Map<string, LtiContext>;
  /** key: id */
  ltiLineItems: Map<string, LtiLineItem>;
  /** key: id */
  ltiLaunches: Map<string, LtiLaunch>;
  /** key: id */
  ltiScores: Map<string, LtiScore>;
}

export const emptyLtiTables = (): LtiTables => ({
  ltiPlatforms: new Map(),
  ltiDeployments: [],
  ltiUsers: new Map(),
  ltiContexts: new Map(),
  ltiLineItems: new Map(),
  ltiLaunches: new Map(),
  ltiScores: new Map(),
});
export const copyLtiTables = (t: LtiTables): LtiTables => ({
  ltiPlatforms: new Map(t.ltiPlatforms),
  ltiDeployments: [...t.ltiDeployments],
  ltiUsers: new Map(t.ltiUsers),
  ltiContexts: new Map(t.ltiContexts),
  ltiLineItems: new Map(t.ltiLineItems),
  ltiLaunches: new Map(t.ltiLaunches),
  ltiScores: new Map(t.ltiScores),
});

type Db = { t: LtiTables & FeatureTables & { members: Map<string, Membership>; tenants: Map<string, Tenant> } };
const k2 = (a: string, b: string): string => `${a}\u0000${b}`;
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
/** launches older than this go when a new one comes (a deep-linking request is answered within an hour) */
const LAUNCH_KEEP_MS = 86_400_000;

/** inst.lti_on: the platform's and the tenant's switch `lti`, and an active tenant */
const ltiOn = (db: Db, tenantId: string): boolean => {
  const t = db.t.tenants.get(tenantId);
  return (
    db.t.platformSettings.get('lti.enabled') !== false &&
    db.t.featureSwitches.get(featureKey(tenantId, 'lti'))?.enabled !== false &&
    !!t &&
    t.status === 'active' &&
    t.enabled
  );
};

export function ltiFor(db: Db, f: RowFacts): LtiStore {
  const P = {
    platform: policyOf('lti_platforms'),
    deployment: policyOf('lti_deployments'),
    user: policyOf('lti_users'),
    context: policyOf('lti_contexts'),
    line: policyOf('lti_line_items'),
    launch: policyOf('lti_launches'),
    score: policyOf('lti_scores'),
  };
  const platformRow = (p: LtiPlatform) => ({ tenant_id: p.tenantId, registered_by: p.registeredBy });
  const tenantRow = (x: { tenantId: string }) => ({ tenant_id: x.tenantId });
  const personRow = (x: { tenantId: string; personId: string | null }) => ({ tenant_id: x.tenantId, person_id: x.personId });
  const classRow = (x: { tenantId: string; classId: string }) => ({ tenant_id: x.tenantId, class_id: x.classId });
  const scoreRow = (x: LtiScore) => ({ tenant_id: x.tenantId, class_id: x.classId, requested_by: x.requestedBy });
  return {
    platforms(tenantId) {
      return Promise.resolve(
        [...db.t.ltiPlatforms.values()]
          .filter(p => p.tenantId === tenantId && rowAllowed(P.platform.select, platformRow(p), f))
          .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
      );
    },
    platform(tenantId, id) {
      const p = db.t.ltiPlatforms.get(id);
      return Promise.resolve(p && p.tenantId === tenantId && rowAllowed(P.platform.select, platformRow(p), f) ? p : null);
    },
    savePlatform(p, expected) {
      const was = db.t.ltiPlatforms.get(p.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.platform.insert, platformRow(p), f)) return refused('this platform');
      } else {
        if (!was || was.revision !== expected || was.tenantId !== p.tenantId) return Promise.resolve(false);
        if (!P.platform.update || !rowAllowed(P.platform.update, platformRow(was), f)) return Promise.resolve(false);
        if (!rowAllowed(P.platform.updateCheck ?? P.platform.update, platformRow(p), f)) return refused('this platform');
      }
      if ([...db.t.ltiPlatforms.values()].some(o => o.id !== p.id && o.issuer === p.issuer && o.clientId === p.clientId))
        return Promise.reject(new NoemaError('input.constraint', 'refused: issuer_taken', { params: { rule: 'issuer_taken' } }));
      db.t.ltiPlatforms.set(p.id, Object.freeze({ ...p }));
      return Promise.resolve(true);
    },
    deployments(tenantId, platformId) {
      return Promise.resolve(
        db.t.ltiDeployments
          .filter(d => d.tenantId === tenantId && d.platformId === platformId && rowAllowed(P.deployment.select, tenantRow(d), f))
          .sort((a, b) => a.deploymentId.localeCompare(b.deploymentId)),
      );
    },
    setDeployments(tenantId, platformId, ids, at) {
      const p = db.t.ltiPlatforms.get(platformId);
      if (!p || p.tenantId !== tenantId) return refused('these deployments');
      const row = { tenant_id: tenantId };
      const mine = db.t.ltiDeployments.filter(d => d.platformId === platformId);
      const gone = mine.filter(d => !ids.includes(d.deploymentId));
      const added = ids.filter(id => !mine.some(d => d.deploymentId === id));
      if (
        (gone.length && !(P.deployment.delete && rowAllowed(P.deployment.delete, row, f))) ||
        (added.length && !rowAllowed(P.deployment.insert, row, f))
      )
        return refused('these deployments');
      db.t.ltiDeployments = [
        ...db.t.ltiDeployments.filter(d => d.platformId !== platformId || ids.includes(d.deploymentId)),
        ...added.map(deploymentId => Object.freeze({ tenantId, platformId, deploymentId, createdAt: at })),
      ];
      return Promise.resolve();
    },
    findPlatform(issuer, clientId) {
      const found = [...db.t.ltiPlatforms.values()].filter(
        x => x.issuer === issuer && (clientId === null || x.clientId === clientId) && x.status === 'active' && ltiOn(db, x.tenantId),
      );
      const p = found.length === 1 ? found[0] : undefined;
      if (!p) return Promise.resolve(null);
      const deploymentIds = db.t.ltiDeployments
        .filter(d => d.platformId === p.id)
        .map(d => d.deploymentId)
        .sort();
      return Promise.resolve({ platform: p, deploymentIds });
    },
    health(tenantId, platformId, since, picksSince) {
      const mine = <T extends { tenantId: string; platformId: string }>(xs: Iterable<T>): T[] =>
        [...xs].filter(x => x.tenantId === tenantId && x.platformId === platformId);
      const users = mine(db.t.ltiUsers.values()).filter(u => rowAllowed(P.user.select, personRow(u), f));
      const contexts = mine(db.t.ltiContexts.values()).filter(c => rowAllowed(P.context.select, classRow(c), f));
      const lines = mine(db.t.ltiLineItems.values()).filter(l => rowAllowed(P.line.select, classRow(l), f));
      const launches = mine(db.t.ltiLaunches.values()).filter(l => rowAllowed(P.launch.select, personRow(l), f));
      const scores = mine(db.t.ltiScores.values()).filter(x => rowAllowed(P.score.select, scoreRow(x), f));
      const max = (xs: number[]): number | null => (xs.length ? Math.max(...xs) : null);
      const min = (xs: number[]): number | null => (xs.length ? Math.min(...xs) : null);
      const lastSyncs = contexts.map(c => c.rosterLog[0]).filter((e): e is NonNullable<typeof e> => e !== undefined);
      const lastRoster = lastSyncs.sort((a, b) => b.at - a.at)[0];
      const waiting = scores.filter(x => x.status === 'pending' || x.status === 'sending');
      const sent = scores.filter(x => x.status === 'sent');
      return Promise.resolve({
        people: users.filter(u => u.lastLaunchAt >= since).length,
        lastLaunchAt: max(users.map(u => u.lastLaunchAt)),
        courses: contexts.length,
        gradeCourses: contexts.filter(c => c.lineItemsUrl !== null).length,
        rosterCourses: contexts.filter(c => c.membershipsUrl !== null).length,
        rosterSyncing: contexts.filter(c => c.rosterSync).length,
        lastRosterAt: lastRoster?.at ?? null,
        lastRosterError: lastRoster?.error ?? null,
        picks: launches.filter(l => l.answeredAt !== null && l.answeredAt >= picksSince).length,
        lineItems: lines.length,
        pending: waiting.length,
        failed: scores.filter(x => x.status === 'failed').length,
        sent: sent.length,
        oldestPendingAt: min(waiting.map(x => x.createdAt)),
        lastSentAt: max(sent.map(x => x.updatedAt)),
        gradeClasses: [...new Set([...waiting, ...scores.filter(x => x.status === 'failed')].map(x => x.classId))]
          .map(classId => ({
            classId,
            failed: scores.filter(x => x.classId === classId && x.status === 'failed').length,
            pending: waiting.filter(x => x.classId === classId).length,
          }))
          .sort((a, b) => b.failed - a.failed || b.pending - a.pending || a.classId.localeCompare(b.classId))
          .slice(0, LTI_LIMITS.healthClasses),
      });
    },

    user(platformId, sub) {
      const u = db.t.ltiUsers.get(k2(platformId, sub));
      return Promise.resolve(u && rowAllowed(P.user.select, personRow(u), f) ? u : null);
    },
    usersOf(tenantId, platformId, people) {
      return Promise.resolve(
        [...db.t.ltiUsers.values()].filter(
          u =>
            u.tenantId === tenantId &&
            u.platformId === platformId &&
            (people === null || people.includes(u.personId)) &&
            rowAllowed(P.user.select, personRow(u), f),
        ),
      );
    },
    saveUser(u) {
      const key = k2(u.platformId, u.sub);
      const was = db.t.ltiUsers.get(key);
      const rule = was ? P.user.update : P.user.insert;
      if (!rule || !rowAllowed(rule, personRow(u), f) || (was && (was.tenantId !== u.tenantId || was.personId !== u.personId)))
        return refused('this link');
      db.t.ltiUsers.set(key, Object.freeze({ ...u }));
      return Promise.resolve();
    },
    context(platformId, contextId) {
      const c = db.t.ltiContexts.get(k2(platformId, contextId));
      return Promise.resolve(c && rowAllowed(P.context.select, classRow(c), f) ? c : null);
    },
    contextOfClass(tenantId, classId) {
      const c = [...db.t.ltiContexts.values()]
        .filter(x => x.tenantId === tenantId && x.classId === classId && rowAllowed(P.context.select, classRow(x), f))
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      return Promise.resolve(c ?? null);
    },
    lockContext() {
      // one unit of work at a time already (memoryTenancy): nothing to wait for
      return Promise.resolve();
    },
    linkContext(c) {
      const key = k2(c.platformId, c.contextId);
      const was = db.t.ltiContexts.get(key);
      if (was) return was.tenantId === c.tenantId ? Promise.resolve(was) : refused('this course link');
      if (!rowAllowed(P.context.insert, classRow(c), f)) return refused('this course link');
      const kept: LtiContext = Object.freeze({
        ...c,
        agsScopes: Object.freeze([...c.agsScopes]),
        rosterLog: Object.freeze(c.rosterLog.slice(0, LTI_LIMITS.maxRosterLog).map(e => Object.freeze({ ...e }))),
      });
      db.t.ltiContexts.set(key, kept);
      return Promise.resolve(kept);
    },
    updateContext(platformId, contextId, p) {
      const key = k2(platformId, contextId);
      const was = db.t.ltiContexts.get(key);
      const rule = P.context.update;
      if (!was || !rule || !rowAllowed(rule, classRow(was), f)) return Promise.resolve(false);
      const next: LtiContext = Object.freeze({
        ...was,
        classId: p.classId ?? was.classId,
        membershipsUrl: p.membershipsUrl !== undefined ? p.membershipsUrl : was.membershipsUrl,
        lineItemsUrl: p.lineItemsUrl !== undefined ? p.lineItemsUrl : was.lineItemsUrl,
        agsScopes: Object.freeze([...(p.agsScopes ?? was.agsScopes)]),
        rosterSync: p.rosterSync ?? was.rosterSync,
        updatedAt: p.updatedAt,
      });
      if (!rowAllowed(P.context.updateCheck ?? rule, classRow(next), f)) return refused('this course link');
      db.t.ltiContexts.set(key, next);
      return Promise.resolve(true);
    },
    logRoster(platformId, contextId, entry, at) {
      const key = k2(platformId, contextId);
      const was = db.t.ltiContexts.get(key);
      const rule = P.context.update;
      if (!was || !rule || !rowAllowed(rule, classRow(was), f)) return Promise.resolve();
      db.t.ltiContexts.set(
        key,
        Object.freeze({
          ...was,
          updatedAt: Math.max(was.updatedAt, at),
          rosterLog: Object.freeze([Object.freeze({ ...entry }), ...was.rosterLog].slice(0, LTI_LIMITS.maxRosterLog)),
        }),
      );
      return Promise.resolve();
    },

    lineItem(tenantId, classId, assignmentId) {
      const l = [...db.t.ltiLineItems.values()].find(
        x => x.tenantId === tenantId && x.classId === classId && x.assignmentId === assignmentId,
      );
      return Promise.resolve(l && rowAllowed(P.line.select, classRow(l), f) ? l : null);
    },
    lineItemsOfClass(tenantId, classId) {
      return Promise.resolve(
        [...db.t.ltiLineItems.values()]
          .filter(x => x.tenantId === tenantId && x.classId === classId && rowAllowed(P.line.select, classRow(x), f))
          .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
      );
    },
    saveLineItem(l) {
      const was = db.t.ltiLineItems.get(l.id);
      const rule = was ? P.line.update : P.line.insert;
      if (!rule || !rowAllowed(rule, classRow(l), f) || (was && (was.tenantId !== l.tenantId || was.classId !== l.classId)))
        return refused('this line item');
      if (
        !was &&
        [...db.t.ltiLineItems.values()].some(x => x.tenantId === l.tenantId && x.classId === l.classId && x.assignmentId === l.assignmentId)
      )
        return Promise.reject(new Error('lti_line_items: the assignment has a line item'));
      db.t.ltiLineItems.set(l.id, Object.freeze({ ...l }));
      return Promise.resolve();
    },

    addLaunch(l) {
      if (!rowAllowed(P.launch.insert, personRow(l), f)) return refused('this launch');
      for (const [id, x] of db.t.ltiLaunches)
        if (x.tenantId === l.tenantId && x.createdAt < l.createdAt - LAUNCH_KEEP_MS) db.t.ltiLaunches.delete(id);
      if ([...db.t.ltiLaunches.values()].some(x => x.platformId === l.platformId && x.nonce === l.nonce)) return Promise.resolve(false);
      db.t.ltiLaunches.set(l.id, Object.freeze({ ...l }));
      return Promise.resolve(true);
    },
    launch(tenantId, id) {
      const l = db.t.ltiLaunches.get(id);
      return Promise.resolve(l && l.tenantId === tenantId && rowAllowed(P.launch.select, personRow(l), f) ? l : null);
    },
    saveLaunch(l, was) {
      const cur = db.t.ltiLaunches.get(l.id);
      if (!cur || cur.tenantId !== l.tenantId || cur.usedAt !== was.usedAt || cur.answeredAt !== was.answeredAt)
        return Promise.resolve(false);
      if (!P.launch.update || !rowAllowed(P.launch.update, personRow(cur), f)) return Promise.resolve(false);
      if (!rowAllowed(P.launch.updateCheck ?? P.launch.update, personRow(cur), f)) return refused('this launch');
      // 056's grants and trigger: only used_at, class_id and answered_at change; only a manager takes a launch (S1-18)
      const manages = rowAllowed({ member: { tenant: 'tenant_id', roles: ['owner', 'admin'] } }, personRow(cur), f);
      if (!manages && (l.usedAt !== cur.usedAt || l.classId !== cur.classId)) return refused('taking this launch');
      db.t.ltiLaunches.set(l.id, Object.freeze({ ...cur, usedAt: l.usedAt, classId: l.classId, answeredAt: l.answeredAt }));
      return Promise.resolve(true);
    },

    addScores(list) {
      for (const s of list) if (!rowAllowed(P.score.insert, scoreRow(s), f)) return refused('this score');
      for (const s of list) {
        const l = db.t.ltiLineItems.get(s.lineItemId);
        if (!l || l.tenantId !== s.tenantId) return Promise.reject(new Error('lti_scores: no such line item'));
      }
      for (const s of list) db.t.ltiScores.set(s.id, Object.freeze({ ...s }));
      return Promise.resolve();
    },
    scores(tenantId, lineItemId) {
      return Promise.resolve(
        [...db.t.ltiScores.values()]
          .filter(s => s.tenantId === tenantId && s.lineItemId === lineItemId && rowAllowed(P.score.select, scoreRow(s), f))
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)),
      );
    },
    scoresOfClass(tenantId, classId) {
      return Promise.resolve(
        [...db.t.ltiScores.values()]
          .filter(s => s.tenantId === tenantId && s.classId === classId && rowAllowed(P.score.select, scoreRow(s), f))
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)),
      );
    },
  };
}

/** The worker's courses due a sync of their class list (inst.lti_roster_due). */
export function memoryLtiRosterDue(db: Db): LtiRosterDue {
  return {
    due(now, every, limit) {
      const out: (DueRoster & { last: number })[] = [];
      for (const c of db.t.ltiContexts.values()) {
        const p = db.t.ltiPlatforms.get(c.platformId);
        const last = c.rosterLog[0]?.at ?? 0;
        if (!c.rosterSync || p?.status !== 'active' || !ltiOn(db, c.tenantId) || last > now - every) continue;
        out.push({ tenantId: c.tenantId, classId: c.classId, registeredBy: p.registeredBy, last });
      }
      return Promise.resolve(
        out
          .sort((a, b) => a.last - b.last || a.classId.localeCompare(b.classId))
          .slice(0, Math.max(0, Math.min(limit, 200)))
          .map(({ tenantId, classId, registeredBy }) => ({ tenantId, classId, registeredBy })),
      );
    },
  };
}

/** The worker's queue of scores over the memory tenancy's tables (inst.lti_score_claim, inst.lti_score_finish). */
export function memoryLtiScoreQueue(db: Db): LtiScoreQueue {
  return {
    claim(now, limit, perPlatform, platformId = null) {
      const per = new Map<string, number>();
      const due = [...db.t.ltiScores.values()]
        .filter(s => {
          const p = db.t.ltiPlatforms.get(s.platformId);
          return (
            p?.status === 'active' &&
            (platformId === null || s.platformId === platformId) &&
            ltiOn(db, s.tenantId) &&
            ((s.status === 'pending' && s.nextAt <= now) || (s.status === 'sending' && s.updatedAt <= now - 600_000))
          );
        })
        .sort((a, b) => a.nextAt - b.nextAt || a.id.localeCompare(b.id))
        .filter(s => {
          const n = (per.get(s.platformId) ?? 0) + 1;
          per.set(s.platformId, n);
          return n <= Math.max(0, perPlatform);
        })
        .slice(0, Math.max(0, Math.min(limit, 500)));
      const out: ScoreWork[] = [];
      for (const s of due) {
        const claimed: LtiScore = Object.freeze({ ...s, status: 'sending', attempts: s.attempts + 1, updatedAt: now });
        db.t.ltiScores.set(s.id, claimed);
        const platform = db.t.ltiPlatforms.get(s.platformId);
        const lineItem = db.t.ltiLineItems.get(s.lineItemId);
        if (!platform || !lineItem) continue;
        const ctx = db.t.ltiContexts.get(k2(lineItem.platformId, lineItem.contextId));
        out.push({ score: claimed, platform, lineItem, lineItemsUrl: ctx?.lineItemsUrl ?? null });
      }
      return Promise.resolve(out);
    },
    finish(id, attempt, o) {
      const s = db.t.ltiScores.get(id);
      if (!s || s.status !== 'sending' || s.attempts !== attempt || (o.status === 'pending') !== (o.retryAt !== null))
        return Promise.resolve(false);
      db.t.ltiScores.set(
        id,
        Object.freeze({
          ...s,
          status: o.status,
          nextAt: o.retryAt ?? s.nextAt,
          httpStatus: o.httpStatus,
          error: o.error === null ? null : o.error.slice(0, 500),
          updatedAt: o.at,
        }),
      );
      const l = db.t.ltiLineItems.get(s.lineItemId);
      if (o.lineItemUrl && /^https:\/\//.test(o.lineItemUrl) && l && l.lineItemUrl === null)
        db.t.ltiLineItems.set(l.id, Object.freeze({ ...l, lineItemUrl: o.lineItemUrl, updatedAt: o.at }));
      return Promise.resolve(true);
    },
    release(id, attempt, at, retryAt) {
      const s = db.t.ltiScores.get(id);
      if (!s || s.status !== 'sending' || s.attempts !== attempt) return Promise.resolve(false);
      db.t.ltiScores.set(id, Object.freeze({ ...s, status: 'pending', attempts: s.attempts - 1, nextAt: retryAt, updatedAt: at }));
      return Promise.resolve(true);
    },
  };
}

/** The erasure of a person in a tenant (006_retention.sql's LTI part): their links, launches and queued scores go; what
 *  they registered or asked for stays, anonymised. */
export function eraseLti(
  db: { t: LtiTables },
  tenantId: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const drop = <V>(m: Map<string, V>, gone: (v: V) => boolean): number => {
    let n = 0;
    for (const [key, v] of m)
      if (gone(v)) {
        m.delete(key);
        n++;
      }
    return n;
  };
  const erased = {
    lti_users: drop(db.t.ltiUsers, u => u.tenantId === tenantId && u.personId === who),
    lti_launches: drop(db.t.ltiLaunches, l => l.tenantId === tenantId && l.personId === who),
    lti_scores: drop(db.t.ltiScores, s => s.tenantId === tenantId && s.learnerId === who),
  };
  let platforms = 0;
  for (const [id, p] of db.t.ltiPlatforms)
    if (p.tenantId === tenantId && p.registeredBy === who) {
      db.t.ltiPlatforms.set(id, Object.freeze({ ...p, registeredBy: anon }));
      platforms++;
    }
  let scores = 0;
  for (const [id, s] of db.t.ltiScores)
    if (s.tenantId === tenantId && s.requestedBy === who) {
      db.t.ltiScores.set(id, Object.freeze({ ...s, requestedBy: anon }));
      scores++;
    }
  return { erased, anonymised: { lti_platforms_registered_by: platforms, lti_scores_requested_by: scores } };
}

/** inst.export_parts for these tables: the person's links to platforms (never the launches' facts, gone within a day). */
export function exportLti(db: { t: LtiTables }, tenantId: string, s: string): Record<'lti_accounts', Record<string, unknown>[]> {
  return {
    lti_accounts: [...db.t.ltiUsers.values()]
      .filter(u => u.tenantId === tenantId && u.personId === s)
      .map(u => ({ platform_id: u.platformId, sub: u.sub, created_at: u.createdAt, last_launch_at: u.lastLaunchAt })),
  };
}
