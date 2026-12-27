/**
 * A linked course's class list from its learning platform (LTI NRPS 2.0; docs/adr/092, the phase-5 screens docs/adr/103):
 * the platform's members are compared with the class's enrolments and the differences applied, as the manager the
 * platform's launches act for (the links, classes and enrolments of LTI are made in their name, docs/adr/079):
 *
 *  · joins: a member the platform lists as Active, linked to a person here (they launched once), not enrolled in the class
 *    with the role the platform's roles map to — enrolled (the membership of the tenant made or widened);
 *  · leaves: a person linked to the platform, enrolled in the class, whom the platform lists as Inactive or Deleted, or no
 *    more (a complete list only), or lists with no class role (a mentor) or with another role (a teacher made a learner:
 *    their teacher enrolment ends; review 2 S1-R2-09) — their enrolment ends with its line of history (the reason
 *    roster_sync, sealed with the records' key; no key: refused, no_key). People added here, not linked to the platform,
 *    are never touched;
 *  · waiting: Active members who have not launched yet (nobody here to enrol: they join at their first launch).
 *
 * A dry run gives the plan and changes nothing. Each sync is kept in the course's log (newest first, at most
 * LTI_LIMITS.maxRosterLog), a failed one with why. The worker syncs the courses whose class list follows the platform
 * (rosterSync) once a day; a launch into such a course syncs it when its last sync is older than an hour.
 */
import type { NoemaError } from '../../../../kernel/errors.ts';
import { sha256Hex } from '../../../../kernel/bytes.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import { LTI_LIMITS as L, roleOfLti, type RosterSyncEntry, type RosterTrigger } from '../../../../contracts/lti.ts';
import type { FieldCipher } from '../../../../ports/field-cipher.ts';
import type { LtiAdvantage, LtiRosterDue } from '../../../../ports/lti.ts';
import type { TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { featureOn } from '../../../org/application/features.ts';
import { endForPlatform, ensureMember, ltiRule, registrarHolds, safeId } from './shared.ts';

export interface RosterSyncDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly advantage: LtiAdvantage | null;
  /** seals the reason of an enrolment a sync ends (null: a sync that would end one is refused, no_key) */
  readonly cipher: FieldCipher | null;
}

export interface RosterPlan {
  readonly joined: readonly { readonly personId: string; readonly role: 'teacher' | 'learner' }[];
  readonly left: readonly { readonly personId: string; readonly role: 'teacher' | 'learner' }[];
  /** who is in the class and on the course already, and stays (the `same` of them, named: the People view, review 2 S2-R2-17) */
  readonly kept: readonly { readonly personId: string; readonly role: 'teacher' | 'learner' }[];
  readonly same: number;
  readonly waiting: number;
  /** the platform gave its whole list (an absent member counts as gone only then) */
  readonly complete: boolean;
  /** SHA-256 of the joins and leaves (sorted): apply with it refuses a plan that is not the one previewed (S1-20) */
  readonly digest: string;
}

/** the plan's fingerprint: its joins and leaves, sorted (phase-5 review S1-20) */
export const planDigest = (joined: RosterPlan['joined'], left: RosterPlan['left']): string =>
  sha256Hex(JSON.stringify([joined.map(x => `${x.personId}|${x.role}`).sort(), left.map(x => `${x.personId}|${x.role}`).sort()]));

export interface RosterSyncRun {
  readonly tenantId: string;
  readonly classId: string;
  /** the manager the platform's launches act for */
  readonly registeredBy: string;
  readonly trigger: RosterTrigger;
  readonly dryRun: boolean;
  /** the digest of the plan the person approved: anything else is not applied (`plan_changed`, S1-20) */
  readonly expectedPlan?: string;
  readonly correlationId?: string | null;
}

const errorOf = (e: NoemaError): string => String(e.params['rule'] ?? e.code).slice(0, 80);

/** Compare the platform's class list with the class's, and apply the differences unless a dry run. */
export async function syncLtiRoster(d: RosterSyncDeps, run: RosterSyncRun): Promise<Result<{ plan: RosterPlan; events: string[] }>> {
  const { tenantId, classId } = run;
  // 1. as the platform's manager: the course's link and the platform
  const first = await d.transact(run.registeredBy, async tx => {
    if (!(await featureOn(tx, tenantId, 'lti'))) return err(ltiRule('not_linked'));
    if (!(await registrarHolds(tx, tenantId))) return err(ltiRule('registrar_gone'));
    const context = await tx.lti.contextOfClass(tenantId, classId);
    if (!context) return err(ltiRule('not_linked'));
    const platform = await tx.lti.platform(tenantId, context.platformId);
    if (!platform || platform.registeredBy !== run.registeredBy) return err(ltiRule('not_linked'));
    return ok({ context, platform });
  });
  if (!first.ok) return first;
  const { context, platform } = first.value;
  /** a failed sync is kept in the log (not a dry run), then refused */
  const failed = async (e: NoemaError): Promise<Result<never>> => {
    if (!run.dryRun)
      await d
        .transact(run.registeredBy, async tx => {
          const c = await tx.lti.contextOfClass(tenantId, classId);
          if (c) await tx.lti.logRoster(c.platformId, c.contextId, entry(d.now(), run.trigger, null, errorOf(e)), d.now());
        })
        .catch(() => undefined);
    return err(e);
  };
  if (!context.membershipsUrl) return failed(ltiRule('no_members_service'));
  if (!d.advantage) return failed(ltiRule('keys_unset'));
  // 2. the platform's list (outside any unit of work: the network)
  const read = await d.advantage.forPlatform(platform).members(context.membershipsUrl, L.maxMemberPages);
  if (!read.ok) return failed(read.error);
  const { members, complete } = read.value;
  // 3. as the platform's manager: the plan, then the changes
  const r = await d.transact(run.registeredBy, async tx => {
    // one course's launches and syncs one at a time: nobody is enrolled twice (review S1-03)
    await tx.lti.lockContext(context.platformId, context.contextId);
    const now = d.now();
    const users = await tx.lti.usersOf(tenantId, platform.id, null);
    const personOf = new Map(users.map(u => [u.sub, u.personId]));
    const linkedPeople = new Set(users.map(u => u.personId));
    const running = (await tx.classroom.members(classId)).filter(e => e.until === null);
    const listed = new Map(members.map(m => [m.userId, m]));
    const joined: { personId: string; role: 'teacher' | 'learner' }[] = [];
    const kept: { personId: string; role: 'teacher' | 'learner' }[] = [];
    let same = 0;
    let waiting = 0;
    const keep = new Set<string>();
    const noRole = new Set<string>();
    // listed Active with a role: an enrolment of another role is no longer the platform's (review 2 S1-R2-09: a teaching
    // assistant made a learner in the LMS stops teaching here)
    const listedWithRole = new Set<string>();
    for (const m of members) {
      if (m.status !== 'Active') continue;
      const personId = personOf.get(m.userId);
      if (!personId) {
        waiting++;
        continue;
      }
      const role = m.roles.length ? roleOfLti(m.roles) : 'learner';
      // a mentor (a parent) is no one in the class: never joined, and leaves if a role was given before (review S1-02)
      if (role === null) {
        noRole.add(personId);
        continue;
      }
      listedWithRole.add(personId);
      keep.add(`${personId}|${role}`);
      if (running.some(e => e.personId === personId && e.role === role)) {
        same++;
        kept.push({ personId, role });
      } else joined.push({ personId, role });
    }
    const goneSubs = new Set(
      users
        .filter(u => {
          const m = listed.get(u.sub);
          return m ? m.status !== 'Active' : complete;
        })
        .map(u => u.personId),
    );
    const leaving = running.filter(
      e =>
        linkedPeople.has(e.personId) &&
        (e.role === 'teacher' || e.role === 'learner') &&
        !keep.has(`${e.personId}|${e.role}`) &&
        (goneSubs.has(e.personId) || noRole.has(e.personId) || listedWithRole.has(e.personId)),
    );
    const left = leaving.map(e => ({ personId: e.personId, role: e.role as 'teacher' | 'learner' }));
    const plan: RosterPlan = { joined, left, kept, same, waiting, complete, digest: planDigest(joined, left) };
    if (run.dryRun) return ok({ plan, events: [] as string[] });
    // not the plan the person saw: nothing changes, and they are shown the new one (S1-20)
    if (run.expectedPlan !== undefined && run.expectedPlan !== plan.digest) return ok({ plan, events: [] as string[], changed: true });
    if (leaving.length && !d.cipher) return err(ltiRule('no_key'));
    for (const j of joined) {
      await ensureMember(tx, tenantId, j.personId, j.role, now);
      await tx.roster.enrol({
        id: safeId('en_', d.newId()),
        tenantId,
        personId: j.personId,
        invitationId: null,
        role: j.role,
        classId,
        from: now,
        until: null,
        state: 'active',
        unitId: null,
        applicationId: null,
        previousId: null,
        suspendedUntil: null,
        revision: 1,
        updatedAt: now,
      });
    }
    for (const e of leaving)
      await endForPlatform(tx, d.cipher as FieldCipher, d.newId, { tenantId, enrolmentId: e.id, by: run.registeredBy, now });
    await tx.lti.logRoster(context.platformId, context.contextId, entry(now, run.trigger, plan, null), now);
    const ev: CloudEvent = {
      specversion: '1.0',
      id: d.newId(),
      source: '/noema/integ',
      type: 'noema.integ.LtiRosterSynced.v1',
      subject: classId,
      time: new Date(now).toISOString(),
      datacontenttype: 'application/json',
      tenantid: tenantId,
      ...(run.correlationId ? { correlationid: run.correlationId } : {}),
      data: {
        tenantId,
        classId,
        platformId: platform.id,
        trigger: run.trigger,
        joined: joined.length,
        left: left.length,
        same,
        waiting,
      },
    };
    await tx.outbox.append([ev]);
    return ok({ plan, events: [ev.id] });
  });
  if (!r.ok) return failed(r.error);
  if ('changed' in r.value)
    return err(
      ltiRule('plan_changed', {
        planDigest: r.value.plan.digest,
        joined: r.value.plan.joined.length,
        left: r.value.plan.left.length,
      }),
    );
  return ok({ plan: r.value.plan, events: r.value.events });
}

const entry = (at: number, trigger: RosterTrigger, plan: RosterPlan | null, error: string | null): RosterSyncEntry => ({
  at,
  trigger,
  joined: plan?.joined.length ?? 0,
  left: plan?.left.length ?? 0,
  same: plan?.same ?? 0,
  waiting: plan?.waiting ?? 0,
  error,
});

/** The worker's pass: every course due a sync of its class list, as its platform's manager; how many synced. */
export async function syncDueLtiRosters(d: RosterSyncDeps, due: LtiRosterDue, limit = 50): Promise<number> {
  let n = 0;
  for (const c of await due.due(d.now(), L.rosterEveryMs, limit)) {
    const r = await syncLtiRoster(d, { ...c, trigger: 'auto', dryRun: false }).catch(() => null);
    if (r?.ok) n++;
  }
  return n;
}
