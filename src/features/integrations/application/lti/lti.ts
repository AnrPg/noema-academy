/**
 * LTI 1.3 Advantage (plan U1-LTI, docs/adr/092): integ.register_lti_platform, lti_launch, lti_deep_link, lti_post_score
 * and lti_members on the operation bus. The wire (the OIDC login, the launch's form post, the tool's JWKS and the deep-link
 * return page) is ./endpoints.ts; the worker's sending of scores is ./scores.ts.
 *
 *  · A platform is a tenant manager's: registering it (or again) makes them the one its launches act for — the links,
 *    classes and enrolments a launch makes are made in their name, under the database's own rules, as a roster's are
 *    (docs/adr/079). A platform whose manager is gone takes no launch (registrar_gone) until a manager registers it again.
 *  · integ.lti_launch is the signed-in person's (the launch page signed them in): it takes their verified launch once,
 *    within 10 minutes — joins them to the class of the platform's course (made the first time, as a roster's class is),
 *    with the role the platform's roles map to (never a manager), notes the course's AGS and NRPS endpoints and the line
 *    item of a resource link, and says where to go.
 *  · integ.lti_deep_link answers a teacher's deep-linking request with the class or its published assignments, signed
 *    with the tool's key (Deep Linking 2.0); each assignment may ask the platform for a gradebook column.
 *  · integ.lti_post_score queues the assignment's released grades — each learner's latest gradebook entry for it — for the
 *    learners who came from the platform; the worker sends them (AGS 2.0) and tries again. A line item is the one the
 *    platform gave for the resource link, else one the worker makes through the course's line items service.
 *  · integ.lti_members reads the course's roster on the platform (NRPS 2.0) and says who is linked and enrolled here.
 *  · People's own operations: an agent or a service is refused (not_a_person). The tenant's switch `lti`.
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import type { Assignment } from '../../../../contracts/assignments.ts';
import type { GradeEntry } from '../../../../contracts/gradebook.ts';
import {
  LTI,
  LTI_LIMITS as L,
  LTI_PATHS,
  type LaunchTarget,
  type LtiLineItem,
  type LtiPlatform,
  type LtiScore,
  roleOfLti as roleOf,
} from '../../../../contracts/lti.ts';
import { MANAGERS, holds } from '../../../../contracts/tenancy.ts';
import type { AuthAdmin } from '../../../../ports/sso.ts';
import type { FieldCipher } from '../../../../ports/field-cipher.ts';
import type { LtiAdvantage, LtiToolKeys } from '../../../../ports/lti.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { audited, check } from '../../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import { mayRunAssignments } from '../../../assignments/domain/assignment.ts';
import { deepLinkResponse, type DeepLinkItem } from '../../domain/lti/messages.ts';
import { tell } from '../../../communication/application/notify.ts';
import { endForPlatform, ensureMember, ltiRule, REGISTRARS, registrarHolds, safeId } from './shared.ts';
import { syncLtiRoster } from './roster.ts';

/** what a platform shared about the person (its name and e-mail claims), as the launch's answer gives it to the welcome */
function shared(name: string | null, email: string | null): { shared?: { name?: string; email?: string } } {
  const n = name?.trim().slice(0, 200) ?? '';
  const e = email?.trim().slice(0, 320) ?? '';
  return n || e ? { shared: { ...(n ? { name: n } : {}), ...(e ? { email: e } : {}) } } : {};
}

export { ensureMember, ltiRule, registrarHolds, safeId };

export interface LtiDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the tool's keys (null: none configured, a production server without NOEMA_LTI_KEYS: LTI answers keys_unset) */
  readonly keys: LtiToolKeys | null;
  /** the platforms' services (null with no keys) */
  readonly advantage: LtiAdvantage | null;
  /** Supabase Auth's admin API: the accounts of the platforms' users and their sessions (S1-SSO) */
  readonly auth: AuthAdmin;
  /** noema-api's public address (the tool's endpoints are under it) */
  readonly apiBase: string;
  /** the app's address (a launch goes on there) */
  readonly appUrl: string;
  /** seals the reason of an enrolment a class list's sync ends (null: such a sync is refused, no_key) */
  readonly cipher: FieldCipher | null;
}

const iso = (t: number): string => new Date(t).toISOString();
const notFound = (what: string, id: string): NoemaError =>
  new NoemaError('state.not_found', `no such ${what}`, { params: { resource: what, id } });
const notAPerson = (action: string): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (not_a_person)`, { params: { action, reason: 'not_a_person' } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });

/** the tool's addresses a platform's administrator types in */
export const toolConfig = (apiBase: string, keysReady: boolean) => {
  const base = apiBase.replace(/\/+$/, '');
  const launchUrl = `${base}${LTI_PATHS.launch}`;
  return {
    loginUrl: `${base}${LTI_PATHS.login}`,
    launchUrl,
    deepLinkUrl: launchUrl,
    jwksUrl: `${base}${LTI_PATHS.jwks}`,
    redirectUris: [launchUrl],
    keysReady,
  };
};

/** the latest grade of each learner for an assignment (entries replaced by a correction left out) */
export function latestGrades(entries: readonly GradeEntry[], assignmentId: string): Map<string, GradeEntry> {
  const replaced = new Set(entries.map(e => e.replaces).filter((x): x is string => x !== null));
  const out = new Map<string, GradeEntry>();
  for (const e of entries) {
    if (e.assignmentId !== assignmentId || replaced.has(e.id)) continue;
    const was = out.get(e.learnerId);
    if (!was || e.recordedAt > was.recordedAt || (e.recordedAt === was.recordedAt && e.id > was.id)) out.set(e.learnerId, e);
  }
  return out;
}

export function handleLtiOperations(bus: OperationBus, d: LtiDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/integ',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target: null, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  /** a person (never an agent or a service), the switch on; a writer is not being erased */
  const personGate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write: boolean): Promise<Result<true>> => {
    if (ctx.principal.kind === 'agent' || ctx.principal.kind === 'service') {
      await denied(tx, ctx, tenantId, op, 'not_a_person');
      return err(notAPerson(op));
    }
    if (!(await featureOn(tx, tenantId, 'lti'))) {
      await denied(tx, ctx, tenantId, op, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, 'erasing');
      return err(ltiRule('erasing'));
    }
    return ok(true);
  };
  /** a class's teacher or a manager (as the assignments' and the gradebook's rule) */
  const classGate = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    classId: string,
    write: boolean,
  ): Promise<Result<true>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    const space = await tx.classroom.space(classId);
    if (!space || space.tenantId !== tenantId) return err(notFound('class', classId));
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    const no = mayRunAssignments(ctx.principal.id, tenant, m, await tx.classroom.standing(tenantId, classId));
    if (no) {
      await denied(tx, ctx, tenantId, op, no);
      return err(new NoemaError('auth.forbidden', `${op} refused (${no})`, { params: { action: op, reason: no } }));
    }
    return personGate(tx, ctx, op, tenantId, write);
  };

  const view = (p: LtiPlatform, deploymentIds: readonly string[]) => ({
    platformId: p.id,
    tenantId: p.tenantId,
    issuer: p.issuer,
    clientId: p.clientId,
    authLoginUrl: p.authLoginUrl,
    authTokenUrl: p.authTokenUrl,
    jwksUrl: p.jwksUrl,
    ...(p.tokenAudience !== null ? { tokenAudience: p.tokenAudience } : {}),
    deploymentIds: [...deploymentIds],
    status: p.status,
    revision: p.revision,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    tool: toolConfig(d.apiBase, d.keys !== null),
  });

  /* ── integ.register_lti_platform ────────────────────────────────────────────────────────────────────────────── */
  interface RegisterInput {
    tenantId: string;
    platformId?: string;
    issuer: string;
    clientId: string;
    authLoginUrl: string;
    authTokenUrl: string;
    jwksUrl: string;
    tokenAudience?: string;
    deploymentIds: string[];
    status?: 'active' | 'disabled';
    revision?: number;
  }
  bus.handle('integ.register_lti_platform', async (input: RegisterInput, ctx) => {
    const op = 'integ.register_lti_platform';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'tenant.update', { tenantId: input.tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const g = await personGate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      // an owner alone: a platform's launches sign people in (phase-5 review S1-13)
      if (!holds(await tx.tenancy.myMembership(input.tenantId), REGISTRARS)) {
        await denied(tx, ctx, input.tenantId, op, 'not_owner');
        return err(new NoemaError('auth.forbidden', `${op} refused (not_owner)`, { params: { action: op, reason: 'not_owner' } }));
      }
      const now = d.now();
      const was = input.platformId !== undefined ? await tx.lti.platform(input.tenantId, input.platformId) : null;
      if (input.platformId !== undefined && !was) return err(notFound('lti_platform', input.platformId));
      if (was && input.revision !== undefined && input.revision !== was.revision) return err(stale(was.revision));
      const ids = [...new Set(input.deploymentIds)];
      if (!ids.length) return err(ltiRule('no_deployments'));
      const issuer = input.issuer.trim();
      const p: LtiPlatform = {
        id: was?.id ?? safeId('lp_', d.newId()),
        tenantId: input.tenantId,
        issuer,
        clientId: input.clientId.trim(),
        authLoginUrl: input.authLoginUrl,
        authTokenUrl: input.authTokenUrl,
        jwksUrl: input.jwksUrl,
        tokenAudience: input.tokenAudience?.trim() || null,
        registeredBy: person,
        status: input.status ?? was?.status ?? 'active',
        revision: (was?.revision ?? 0) + 1,
        createdAt: was?.createdAt ?? now,
        updatedAt: now,
      };
      try {
        if (!(await tx.lti.savePlatform(p, was?.revision ?? 0))) return err(stale(was?.revision ?? 0));
      } catch (e) {
        const n = NoemaError.from(e);
        if (n.params['rule'] === 'issuer_taken') return err(ltiRule('issuer_taken'));
        throw e;
      }
      await tx.lti.setDeployments(p.tenantId, p.id, ids, now);
      await audited(tx, ctx, now, p.tenantId, op, p.id, [was ? 'changed' : 'registered']);
      const ev = event(ctx, 'noema.integ.LtiPlatformRegistered.v1', p.id, p.tenantId, {
        tenantId: p.tenantId,
        platformId: p.id,
        revision: p.revision,
        status: p.status,
        deployments: ids.length,
      });
      await tx.outbox.append([ev]);
      // every other owner is told: a platform added or changed is a way in (S1-13)
      const owners = await tx.tenancy.members(p.tenantId, { role: 'owner', limit: 100 });
      await tell(tx, {
        tenantId: p.tenantId,
        kind: 'integ.lti_platform',
        params: { platformId: p.id, change: was ? 'changed' : 'registered' },
        source: `lti_platform:${p.id}:${String(p.revision)}`,
        by: person,
        at: now,
        to: owners.filter(m => m.status === 'active').map(m => m.personId),
        newId: d.newId,
      });
      return ok({ data: view(p, [...ids].sort()), events: [ev.id] });
    });
  });

  /* ── integ.lti_launch ───────────────────────────────────────────────────────────────────────────────────────── */
  bus.handle('integ.lti_launch', async (input: { tenantId: string; launchId: string }, ctx) => {
    const op = 'integ.lti_launch';
    const person = ctx.principal.id;
    const now = d.now();
    // 1. as the person: their launch, untaken and in time, and the platform it came from
    const first = await d.transact(person, async tx => {
      const g = await personGate(tx, ctx, op, input.tenantId, false);
      if (!g.ok) return g;
      const l = await tx.lti.launch(input.tenantId, input.launchId);
      if (!l || l.personId !== person) return err(notFound('lti_launch', input.launchId));
      if (l.usedAt !== null) return err(ltiRule('launch_used'));
      if (l.expiresAt < now) return err(ltiRule('launch_expired'));
      const found = await tx.lti.findPlatform(l.facts.issuer, l.facts.clientId);
      if (!found || found.platform.id !== l.platformId) return err(notFound('lti_launch', input.launchId));
      return ok({ launch: l, platform: found.platform });
    });
    if (!first.ok) return first;
    const { launch: l, platform } = first.value;
    const f = l.facts;
    // 2. as the platform's manager: the class, the enrolment, the line item, the launch taken (once)
    const r = await d.transact(platform.registeredBy, async tx => {
      if (!(await registrarHolds(tx, l.tenantId))) return err(ltiRule('registrar_gone'));
      // the launch is taken first: a second take writes nothing (a returned error commits what was written, review S1-03)
      if (!(await tx.lti.saveLaunch({ ...l, usedAt: now }, { usedAt: null, answeredAt: l.answeredAt }))) return err(ltiRule('launch_used'));
      await ensureMember(tx, l.tenantId, person, f.role, now);
      let classId: string | null = null;
      let firstTime = false;
      let syncRoster = false;
      if (f.context) {
        // one course's first launches make one class, and a person is enrolled once (review S1-03): the course's launches
        // and syncs wait for each other, and the link is the arbiter — a class is made only by the launch that links it
        await tx.lti.lockContext(platform.id, f.context.id);
        // the course's services as the launch gives them; a teacher's launch, which carries every service the platform
        // offers the course, also clears one it no longer offers (review 2 S1-R2-14: no sync or grade sent to a service
        // that is gone); a learner's adds and updates only (a platform may give learners fewer)
        const services =
          f.role === 'teacher'
            ? { membershipsUrl: f.nrps?.membershipsUrl ?? null, lineItemsUrl: f.ags?.lineItemsUrl ?? null, agsScopes: f.ags?.scopes ?? [] }
            : {
                ...(f.nrps?.membershipsUrl ? { membershipsUrl: f.nrps.membershipsUrl } : {}),
                ...(f.ags?.lineItemsUrl ? { lineItemsUrl: f.ags.lineItemsUrl } : {}),
                ...(f.ags ? { agsScopes: f.ags.scopes } : {}),
              };
        const fresh = safeId('cl_', d.newId());
        const had = await tx.lti.context(platform.id, f.context.id);
        const linked =
          had ??
          (await tx.lti.linkContext({
            tenantId: l.tenantId,
            platformId: platform.id,
            contextId: f.context.id,
            classId: fresh,
            membershipsUrl: f.nrps?.membershipsUrl ?? null,
            lineItemsUrl: f.ags?.lineItemsUrl ?? null,
            agsScopes: f.ags?.scopes ?? [],
            rosterSync: false,
            rosterLog: [],
            createdAt: now,
            updatedAt: now,
          }));
        const space = linked.classId === fresh ? null : await tx.classroom.space(linked.classId);
        classId = space ? space.id : fresh;
        if (!space) {
          await tx.classroom.createSpace({
            id: classId,
            tenantId: l.tenantId,
            title: f.context.title.slice(0, 120),
            unitId: null,
            createdBy: platform.registeredBy,
            createdAt: now,
          });
          // the course's class was deleted: the link moves to the new one
          if (linked.classId !== fresh) await tx.lti.updateContext(platform.id, f.context.id, { classId, updatedAt: now });
        }
        if (had) await tx.lti.updateContext(platform.id, f.context.id, { ...services, updatedAt: now });
        const mine = (await tx.classroom.members(classId)).filter(e => e.personId === person);
        // the first time in this course: never enrolled in its class before (the launch page's welcome)
        firstTime = mine.length === 0;
        const lastSync = had?.rosterLog[0]?.at ?? 0;
        syncRoster = !!had?.rosterSync && f.nrps !== null && lastSync < now - L.rosterAtLaunchMs;
        const enrolled = mine.some(e => e.until === null && e.role === f.role);
        // a learner's launch ends a teacher enrolment of theirs in the class: the platform made them a learner, and their
        // signed launch says so (review 2 S1-R2-09: a teaching assistant made a learner stops reading and grading the class)
        if (f.role === 'learner') {
          const teaching = mine.filter(e => e.until === null && e.role === 'teacher');
          if (teaching.length && !d.cipher) return err(ltiRule('no_key'));
          for (const e of teaching)
            await endForPlatform(tx, d.cipher as FieldCipher, d.newId, {
              tenantId: l.tenantId,
              enrolmentId: e.id,
              by: platform.registeredBy,
              now,
            });
        }
        if (!enrolled)
          await tx.roster.enrol({
            id: safeId('en_', d.newId()),
            tenantId: l.tenantId,
            personId: person,
            invitationId: null,
            role: f.role,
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
      // where it goes: our own deep-linked item names it; an assignment must be a published one of this class
      let target: LaunchTarget = classId ? { kind: 'class', classId } : { kind: 'home' };
      let assignment: Assignment | null = null;
      if (classId && f.target?.startsWith('assignment:')) {
        const a = await tx.assign.get(f.target.slice('assignment:'.length));
        if (a && a.classId === classId && a.tenantId === l.tenantId && a.status === 'published') {
          assignment = a;
          target = { kind: 'assignment', classId, assignmentId: a.id };
        }
      }
      // the resource link's line item (the platform made it from our deep-linked item): kept for the assignment
      if (assignment && classId && f.context && f.ags?.lineItemUrl) {
        const had = await tx.lti.lineItem(l.tenantId, classId, assignment.id);
        if (!had || had.lineItemUrl !== f.ags.lineItemUrl)
          await tx.lti.saveLineItem({
            id: had?.id ?? safeId('lli_', d.newId()),
            tenantId: l.tenantId,
            platformId: platform.id,
            classId,
            contextId: f.context.id,
            assignmentId: assignment.id,
            lineItemUrl: f.ags.lineItemUrl,
            label: had?.label ?? assignment.title.slice(0, 200),
            scoreMaximum: had?.scoreMaximum ?? assignment.points ?? L.defaultScoreMaximum,
            createdAt: had?.createdAt ?? now,
            updatedAt: now,
          });
      }
      const user = await tx.lti.user(platform.id, f.sub);
      if (!f.context) firstTime = !user || user.lastLaunchAt <= user.createdAt;
      if (user) await tx.lti.saveUser({ ...user, lastLaunchAt: now });
      if (classId && !(await tx.lti.saveLaunch({ ...l, usedAt: now, classId }, { usedAt: now, answeredAt: l.answeredAt })))
        return err(ltiRule('launch_used'));
      const ev = event(ctx, 'noema.integ.LtiLaunched.v1', l.id, l.tenantId, {
        tenantId: l.tenantId,
        platformId: platform.id,
        launchId: l.id,
        personId: person,
        messageType: f.messageType,
        role: f.role,
        ...(classId ? { classId } : {}),
        target: target.kind,
      });
      await tx.outbox.append([ev]);
      return ok({ classId, target, firstTime, syncRoster, events: [ev.id] });
    });
    if (!r.ok) return r;
    await d.transact(person, tx => audited(tx, ctx, now, l.tenantId, op, l.id, [f.messageType]));
    // a course whose class list follows the platform syncs at a launch, at most once an hour; a failure is in its log
    if (r.value.syncRoster && r.value.classId)
      await syncLtiRoster(d, {
        tenantId: l.tenantId,
        classId: r.value.classId,
        registeredBy: platform.registeredBy,
        trigger: 'launch',
        dryRun: false,
        correlationId: ctx.correlationId ?? null,
      }).catch(() => undefined);
    const dl = f.deepLinking;
    return ok({
      data: {
        tenantId: l.tenantId,
        launchId: l.id,
        messageType: f.messageType,
        role: f.role,
        ...(r.value.classId ? { classId: r.value.classId } : {}),
        target: r.value.target,
        firstTime: r.value.firstTime,
        presentation: f.presentation ?? 'iframe',
        ...(dl
          ? {
              deepLinking: {
                acceptTypes: [...dl.acceptTypes],
                acceptMultiple: dl.acceptMultiple,
                deadline: iso(l.createdAt + L.deepLinkMs),
              },
            }
          : {}),
        ...(f.returnUrl ? { returnUrl: f.returnUrl } : {}),
        issuer: platform.issuer,
        gradesBack: !!f.ags?.scopes.includes(LTI.scope.score),
        ...shared(f.name, f.email),
      },
      events: r.value.events,
    });
  });

  /* ── integ.lti_deep_link ────────────────────────────────────────────────────────────────────────────────────── */
  interface ItemInput {
    kind: 'class' | 'assignment';
    assignmentId?: string;
    title?: string;
    lineItem?: boolean;
    scoreMaximum?: number;
    newTab?: boolean;
  }
  bus.handle('integ.lti_deep_link', async (input: { tenantId: string; launchId: string; items: ItemInput[] }, ctx) => {
    const op = 'integ.lti_deep_link';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await personGate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const now = d.now();
      const l = await tx.lti.launch(input.tenantId, input.launchId);
      if (!l || l.personId !== person) return err(notFound('lti_launch', input.launchId));
      const f = l.facts;
      const dl = f.deepLinking;
      if (!dl || f.messageType !== LTI.message.deepLinkingRequest) return err(ltiRule('not_deep_linking'));
      if (f.role !== 'teacher') return err(ltiRule('not_instructor'));
      if (l.answeredAt !== null) return err(ltiRule('already_answered'));
      if (l.usedAt === null || l.createdAt + L.deepLinkMs < now) return err(ltiRule('launch_expired'));
      if (!d.keys) return err(ltiRule('keys_unset'));
      if (!dl.acceptTypes.includes('ltiResourceLink')) return err(ltiRule('no_items'));
      const items: DeepLinkItem[] = [];
      for (const i of dl.acceptMultiple ? input.items : input.items.slice(0, 1)) {
        if (l.classId === null) return err(ltiRule('not_in_class'));
        const space = await tx.classroom.space(l.classId);
        if (!space) return err(ltiRule('not_in_class'));
        if (i.kind === 'class') {
          items.push({ title: (i.title ?? space.title).slice(0, L.maxTitle), target: 'class', lineItem: null, newTab: i.newTab === true });
          continue;
        }
        const a = i.assignmentId ? await tx.assign.get(i.assignmentId) : null;
        if (!a || a.classId !== l.classId || a.status !== 'published')
          return err(ltiRule('not_in_class', { assignmentId: i.assignmentId ?? '' }));
        const title = (i.title ?? a.title).slice(0, L.maxTitle);
        items.push({
          title,
          target: `assignment:${a.id}`,
          lineItem: i.lineItem
            ? { label: title, scoreMaximum: i.scoreMaximum ?? a.points ?? L.defaultScoreMaximum, resourceId: a.id }
            : null,
          newTab: i.newTab === true,
        });
      }
      if (!items.length) return err(ltiRule('no_items'));
      const claims = deepLinkResponse({
        facts: f,
        items,
        launchUrl: toolConfig(d.apiBase, true).launchUrl,
        now,
        nonce: sha256Hex(`${l.id}|${d.newId()}`).slice(0, 32),
      });
      const jwt = await d.keys.sign(claims);
      if (!(await tx.lti.saveLaunch({ ...l, answeredAt: now }, { usedAt: l.usedAt, answeredAt: null })))
        return err(ltiRule('already_answered'));
      await audited(tx, ctx, now, l.tenantId, op, l.id, [`items:${String(items.length)}`]);
      const ev = event(ctx, 'noema.integ.LtiDeepLinkCreated.v1', l.id, l.tenantId, {
        tenantId: l.tenantId,
        platformId: l.platformId,
        launchId: l.id,
        ...(l.classId ? { classId: l.classId } : {}),
        items: items.length,
        lineItems: items.filter(i => i.lineItem).length,
      });
      await tx.outbox.append([ev]);
      return ok({
        data: {
          tenantId: l.tenantId,
          launchId: l.id,
          returnUrl: dl.returnUrl,
          formUrl: `${d.apiBase.replace(/\/+$/, '')}${LTI_PATHS.deepLinkReturn}`,
          jwt,
          items: items.length,
        },
        events: [ev.id],
      });
    });
  });

  /* ── integ.lti_post_score ───────────────────────────────────────────────────────────────────────────────────── */
  bus.handle(
    'integ.lti_post_score',
    async (input: { tenantId: string; classId: string; assignmentId: string; learnerIds?: string[] }, ctx) => {
      const op = 'integ.lti_post_score';
      const person = ctx.principal.id;
      return d.transact(person, async tx => {
        const g = await classGate(tx, ctx, op, input.tenantId, input.classId, true);
        if (!g.ok) return g;
        const now = d.now();
        const a = await tx.assign.get(input.assignmentId);
        if (!a || a.classId !== input.classId || a.tenantId !== input.tenantId) return err(notFound('assignment', input.assignmentId));
        const context = await tx.lti.contextOfClass(input.tenantId, input.classId);
        if (!context) return err(ltiRule('not_linked'));
        let line: LtiLineItem | null = await tx.lti.lineItem(input.tenantId, input.classId, a.id);
        if (!line) {
          if (context.lineItemsUrl === null) return err(ltiRule('no_line_item_service'));
          line = {
            id: safeId('lli_', d.newId()),
            tenantId: input.tenantId,
            platformId: context.platformId,
            classId: input.classId,
            contextId: context.contextId,
            assignmentId: a.id,
            lineItemUrl: null,
            label: a.title.slice(0, 200),
            scoreMaximum: a.points ?? L.defaultScoreMaximum,
            createdAt: now,
            updatedAt: now,
          };
          await tx.lti.saveLineItem(line);
        }
        const grades = latestGrades(await tx.gradebook.entries(input.classId, null), a.id);
        const wanted = input.learnerIds ? [...new Set(input.learnerIds)] : [...grades.keys()];
        const users = new Map((await tx.lti.usersOf(input.tenantId, line.platformId, wanted)).map(u => [u.personId, u]));
        const scores: LtiScore[] = [];
        for (const learnerId of wanted) {
          const e = grades.get(learnerId);
          const u = users.get(learnerId);
          if (!e || !u) continue;
          scores.push({
            id: safeId('lsc_', d.newId()),
            tenantId: input.tenantId,
            platformId: line.platformId,
            lineItemId: line.id,
            classId: input.classId,
            learnerId,
            userSub: u.sub,
            score: e.score,
            entryId: e.id,
            status: 'pending',
            attempts: 0,
            nextAt: now,
            httpStatus: null,
            error: null,
            requestedBy: person,
            createdAt: now,
            updatedAt: now,
          });
        }
        if (!scores.length) return err(ltiRule('no_grades'));
        await tx.lti.addScores(scores);
        await audited(tx, ctx, now, input.tenantId, op, line.id, [`queued:${String(scores.length)}`]);
        const ev = event(ctx, 'noema.integ.ScorePosted.v1', line.id, input.tenantId, {
          tenantId: input.tenantId,
          classId: input.classId,
          assignmentId: a.id,
          lineItemId: line.id,
          platformId: line.platformId,
          queued: scores.length,
          skipped: wanted.length - scores.length,
        });
        await tx.outbox.append([ev]);
        return ok({
          data: {
            tenantId: input.tenantId,
            classId: input.classId,
            assignmentId: a.id,
            lineItemId: line.id,
            queued: scores.length,
            skipped: wanted.length - scores.length,
          },
          events: [ev.id],
        });
      });
    },
  );

  /* ── integ.lti_members ──────────────────────────────────────────────────────────────────────────────────────── */
  bus.handle('integ.lti_members', async (input: { tenantId: string; classId: string }, ctx) => {
    const op = 'integ.lti_members';
    const person = ctx.principal.id;
    const first = await d.transact(person, async tx => {
      const g = await classGate(tx, ctx, op, input.tenantId, input.classId, false);
      if (!g.ok) return g;
      const context = await tx.lti.contextOfClass(input.tenantId, input.classId);
      if (!context) return err(ltiRule('not_linked'));
      if (!context.membershipsUrl) return err(ltiRule('no_members_service'));
      const platform = await tx.lti.platform(input.tenantId, context.platformId);
      if (!platform) return err(ltiRule('not_linked'));
      const users = await tx.lti.usersOf(input.tenantId, platform.id, null);
      const enrolled = new Set((await tx.classroom.members(input.classId)).filter(e => e.until === null).map(e => e.personId));
      return ok({ context, platform, users, enrolled });
    });
    if (!first.ok) return first;
    const { context, platform, users, enrolled } = first.value;
    if (!d.advantage) return err(ltiRule('keys_unset'));
    const r = await d.advantage.forPlatform(platform).members(context.membershipsUrl as string, L.maxMemberPages);
    if (!r.ok) return r;
    const linked = new Map(users.map(u => [u.sub, u.personId]));
    return ok({
      data: {
        tenantId: input.tenantId,
        classId: input.classId,
        platformId: platform.id,
        contextId: context.contextId,
        members: r.value.members.map(m => {
          const personId = linked.get(m.userId);
          return {
            userId: m.userId,
            role: m.roles.length ? (roleOf(m.roles) ?? 'none') : 'learner',
            status: m.status,
            ...(personId ? { personId } : {}),
            enrolled: personId !== undefined && enrolled.has(personId),
          };
        }),
        complete: r.value.complete,
      },
    });
  });

  /* ── integ.list_lti_platforms ───────────────────────────────────────────────────────────────────────────────── */
  bus.handle('integ.list_lti_platforms', async (input: { tenantId: string }, ctx) => {
    const op = 'integ.list_lti_platforms';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'tenant.update', { tenantId: input.tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const g = await personGate(tx, ctx, op, input.tenantId, false);
      if (!g.ok) return g;
      const now = d.now();
      const platforms = [];
      for (const p of await tx.lti.platforms(input.tenantId)) {
        const deployments = (await tx.lti.deployments(input.tenantId, p.id)).map(x => x.deploymentId);
        const h = await tx.lti.health(input.tenantId, p.id, now - L.healthWindowMs, now - 86_400_000);
        platforms.push({
          ...view(p, deployments),
          // the manager its launches act for still manages the tenant (else no launch is taken: registrar_gone)
          registrarActive: holds(await tx.tenancy.member(input.tenantId, p.registeredBy), MANAGERS),
          health: {
            people: h.people,
            ...(h.lastLaunchAt !== null ? { lastLaunchAt: iso(h.lastLaunchAt) } : {}),
            courses: h.courses,
            gradeCourses: h.gradeCourses,
            rosterCourses: h.rosterCourses,
            rosterSyncing: h.rosterSyncing,
            ...(h.lastRosterAt !== null ? { lastRosterAt: iso(h.lastRosterAt) } : {}),
            ...(h.lastRosterError !== null ? { lastRosterError: h.lastRosterError } : {}),
            picks: h.picks,
            lineItems: h.lineItems,
            pending: h.pending,
            failed: h.failed,
            sent: h.sent,
            ...(h.oldestPendingAt !== null ? { oldestPendingAt: iso(h.oldestPendingAt) } : {}),
            ...(h.lastSentAt !== null ? { lastSentAt: iso(h.lastSentAt) } : {}),
            gradeClasses: await Promise.all(
              h.gradeClasses.map(async g => ({ ...g, title: (await tx.classroom.space(g.classId))?.title ?? '' })),
            ),
          },
        });
      }
      return ok({
        data: { tenantId: input.tenantId, keysReady: d.keys !== null, tool: toolConfig(d.apiBase, d.keys !== null), platforms },
      });
    });
  });

  /* ── integ.lti_class_status ─────────────────────────────────────────────────────────────────────────────────── */
  bus.handle('integ.lti_class_status', async (input: { tenantId: string; classId: string }, ctx) => {
    const op = 'integ.lti_class_status';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await classGate(tx, ctx, op, input.tenantId, input.classId, false);
      if (!g.ok) return g;
      const context = await tx.lti.contextOfClass(input.tenantId, input.classId);
      if (!context) return ok({ data: { tenantId: input.tenantId, classId: input.classId, linked: false } });
      const platform = await tx.lti.platform(input.tenantId, context.platformId);
      const lines = await tx.lti.lineItemsOfClass(input.tenantId, input.classId);
      const byLine = new Map(lines.map(x => [x.id, x]));
      // the latest score of each learner for each line item (newest first from the store)
      const seen = new Set<string>();
      const scores = [];
      for (const sc of await tx.lti.scoresOfClass(input.tenantId, input.classId)) {
        const line = byLine.get(sc.lineItemId);
        const key = `${sc.lineItemId}|${sc.learnerId}`;
        if (!line || seen.has(key)) continue;
        seen.add(key);
        scores.push({
          learnerId: sc.learnerId,
          assignmentId: line.assignmentId,
          status: sc.status,
          score: sc.score,
          attempts: sc.attempts,
          ...(sc.status === 'pending' ? { nextAt: iso(sc.nextAt) } : {}),
          ...(sc.httpStatus !== null ? { httpStatus: sc.httpStatus } : {}),
          ...(sc.error !== null ? { error: sc.error } : {}),
          updatedAt: iso(sc.updatedAt),
        });
      }
      return ok({
        data: {
          tenantId: input.tenantId,
          classId: input.classId,
          linked: true,
          platformId: context.platformId,
          ...(platform ? { issuer: platform.issuer } : {}),
          contextId: context.contextId,
          grades: context.lineItemsUrl !== null,
          roster: context.membershipsUrl !== null,
          rosterSync: context.rosterSync,
          rosterLog: context.rosterLog.map(e => ({
            at: iso(e.at),
            trigger: e.trigger,
            joined: e.joined,
            left: e.left,
            same: e.same,
            waiting: e.waiting,
            ...(e.error !== null ? { error: e.error } : {}),
          })),
          lineItems: lines.map(x => ({
            lineItemId: x.id,
            assignmentId: x.assignmentId,
            label: x.label,
            scoreMaximum: x.scoreMaximum,
            made: x.lineItemUrl !== null,
          })),
          scores,
        },
      });
    });
  });

  /** a class's teacher or a manager asks; the platform's manager acts (the course's link is theirs) */
  const registrarOf = async (ctx: CallContext, op: string, tenantId: string, classId: string, write: boolean) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await classGate(tx, ctx, op, tenantId, classId, write);
      if (!g.ok) return g;
      const context = await tx.lti.contextOfClass(tenantId, classId);
      if (!context) return err(ltiRule('not_linked'));
      const platform = await tx.lti.platform(tenantId, context.platformId);
      if (!platform) return err(ltiRule('not_linked'));
      return ok({ context, platform });
    });

  /* ── integ.lti_apply_members ────────────────────────────────────────────────────────────────────────────────── */
  bus.handle(
    'integ.lti_apply_members',
    async (input: { tenantId: string; classId: string; dryRun?: boolean; expectedPlan?: string }, ctx) => {
      const op = 'integ.lti_apply_members';
      const dryRun = input.dryRun === true;
      const first = await registrarOf(ctx, op, input.tenantId, input.classId, !dryRun);
      if (!first.ok) return first;
      const r = await syncLtiRoster(d, {
        tenantId: input.tenantId,
        classId: input.classId,
        registeredBy: first.value.platform.registeredBy,
        trigger: 'manual',
        dryRun,
        ...(input.expectedPlan !== undefined ? { expectedPlan: input.expectedPlan } : {}),
        correlationId: ctx.correlationId ?? null,
      });
      if (!r.ok) return r;
      const now = d.now();
      if (!dryRun) await d.transact(ctx.principal.id, tx => audited(tx, ctx, now, input.tenantId, op, input.classId, ['applied']));
      const p = r.value.plan;
      const data = {
        tenantId: input.tenantId,
        classId: input.classId,
        status: dryRun ? 'preview' : 'applied',
        joined: p.joined.map(x => ({ ...x })),
        left: p.left.map(x => ({ ...x })),
        kept: p.kept.map(x => ({ ...x })),
        same: p.same,
        waiting: p.waiting,
        complete: p.complete,
        planDigest: p.digest,
      };
      return dryRun ? ok({ data, noop: true }) : ok({ data, events: r.value.events });
    },
  );

  /* ── integ.set_lti_roster_sync ──────────────────────────────────────────────────────────────────────────────── */
  bus.handle('integ.set_lti_roster_sync', async (input: { tenantId: string; classId: string; on: boolean }, ctx) => {
    const op = 'integ.set_lti_roster_sync';
    const first = await registrarOf(ctx, op, input.tenantId, input.classId, true);
    if (!first.ok) return first;
    const { platform } = first.value;
    const now = d.now();
    const r = await d.transact(platform.registeredBy, async tx => {
      if (!(await registrarHolds(tx, input.tenantId))) return err(ltiRule('registrar_gone'));
      const c = await tx.lti.contextOfClass(input.tenantId, input.classId);
      if (!c) return err(ltiRule('not_linked'));
      if (input.on && !c.membershipsUrl) return err(ltiRule('no_members_service'));
      if (c.rosterSync === input.on) return ok({ events: [] as string[] });
      await tx.lti.updateContext(c.platformId, c.contextId, { rosterSync: input.on, updatedAt: now });
      const ev = event(ctx, 'noema.integ.LtiRosterSyncSet.v1', input.classId, input.tenantId, {
        tenantId: input.tenantId,
        classId: input.classId,
        platformId: c.platformId,
        on: input.on,
      });
      await tx.outbox.append([ev]);
      return ok({ events: [ev.id] });
    });
    if (!r.ok) return r;
    const data = { tenantId: input.tenantId, classId: input.classId, rosterSync: input.on };
    if (!r.value.events.length) return ok({ data, noop: true });
    await d.transact(ctx.principal.id, tx => audited(tx, ctx, now, input.tenantId, op, input.classId, [input.on ? 'on' : 'off']));
    return ok({ data, events: r.value.events });
  });
}
