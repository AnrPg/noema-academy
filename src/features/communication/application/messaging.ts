/**
 * A school's announcements and conversations on the operation bus (plan TH1-COMM, docs/adr/082): comm.announce,
 * schedule_announcement, cancel_announcement, list_announcements, get_announcement; comm.send_message,
 * list_conversations, get_conversation, mark_conversation_read; comm.get_messaging_rules, set_messaging_rules,
 * set_guardian_rules; and `publishDueAnnouncements`, the worker's sweep of the scheduled announcements that are due.
 * Every call runs as the signed-in person in one unit of work, so row-level security applies and a change commits with
 * its event (ADR 013) and its notifications.
 *
 *  · The tenant's switch `comm` (docs/adr/016): off, every one of these is refused with the reason switched_off; the data
 *    stays, and a scheduled announcement waits until the switch is on again.
 *  · An announcement is delivered through the notifications of TH1-NOT (kind comm.announcement): the app always, e-mail
 *    and push as each person chose, after their quiet hours. Who it reached is kept when it goes.
 *  · A message keeps the rules of docs/SOCIAL.md (src/features/social/domain/rules.ts) and the institution's
 *    (../domain/messaging.ts); a refusal is input.constraint with params.rule (COMM_RULES; words inst.comm.problem.<rule>,
 *    i18n/inst-comm) and the rule in force. The other person is told (kind comm.message).
 *  · Nobody writes in their own name while their data in the tenant is being erased (rule erasing).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  ANNOUNCE_LATE_MS,
  ANNOUNCE_MAX_ATTEMPTS,
  ANNOUNCE_RETRY_MS,
  COMM_LIMITS,
  DEFAULT_GUARDIAN_RULES,
  defaultMessagingRules,
  type Announcement,
  type AnnounceAudience,
  type AnnounceScope,
  type AnnounceTarget,
  type CommRule,
  type Conversation,
  type GuardianContact,
  type GuardianRules,
  type Message,
  type MessagingRules,
  type MinorContact,
  type RuleInForce,
} from '../../../contracts/messaging.ts';
import type { DueAnnouncements } from '../../../ports/messaging.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { answers, messageBody, withinRate } from '../../social/domain/rules.ts';
import { cleanAudience, cleanText, minorOfPair, pairOf, ruleInForce, sendAtProblem } from '../domain/messaging.ts';
import { tell } from './notify.ts';

export interface MessagingDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const day = (t: number): string => iso(t).slice(0, 10);
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '').padEnd(6, '0')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const commRule = (r: CommRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const invalid = (field: string, why: string): NoemaError => new NoemaError('input.invalid', why, { params: { field } });
const forbidden = (op: string): NoemaError =>
  new NoemaError('auth.forbidden', `${op} refused (no_permission)`, { params: { action: 'announcement.publish' } });
const MANAGERS = ['owner', 'admin'];

/** a cursor "<ms>~<id>" (null: none; undefined: not a cursor) */
function cursorOf(raw: string | undefined): { at: number; id: string } | null | undefined {
  if (raw === undefined) return null;
  const sep = raw.indexOf('~');
  const at = Number(raw.slice(0, sep));
  return sep > 0 && Number.isSafeInteger(at) && at >= 0 ? { at, id: raw.slice(sep + 1) } : undefined;
}

export const announcementView = (a: Announcement, editable: boolean): Record<string, unknown> => ({
  id: a.id,
  tenantId: a.tenantId,
  scope: a.scope,
  ...(a.unitId !== null && a.scope !== 'school' ? { unitId: a.unitId } : {}),
  ...(a.classId !== null ? { classId: a.classId } : {}),
  audience: a.audience,
  title: a.title,
  body: a.body,
  status: a.status,
  sendAt: iso(a.sendAt),
  ...(a.publishedAt !== null ? { publishedAt: iso(a.publishedAt) } : {}),
  ...(a.cancelledAt !== null ? { cancelledAt: iso(a.cancelledAt) } : {}),
  recipients: a.recipients,
  createdBy: a.createdBy,
  createdAt: iso(a.createdAt),
  updatedAt: iso(a.updatedAt),
  editable,
  revision: a.revision,
});

const ruleView = (r: RuleInForce): Record<string, unknown> => ({
  code: r.code,
  allowed: r.allowed,
  ...(r.rule ? { rule: r.rule } : {}),
  ...(r.contact ? { contact: r.contact } : {}),
  ...(r.by ? { by: r.by } : {}),
  guardianSees: r.guardianSees,
  observers: r.observers,
  outsideSchoolHours: r.outsideSchoolHours,
});

const messageView = (m: Message, me: string): Record<string, unknown> => ({
  id: m.id,
  conversationId: m.conversationId,
  authorId: m.authorId,
  body: m.body,
  createdAt: iso(m.createdAt),
  mine: m.authorId === me,
});

/** what a guardian who watches a ward's conversation reads on top: they read it, they do not write in it */
const watchingRule = (me: string): RuleInForce => ({
  code: 'minor',
  allowed: false,
  rule: 'observer',
  guardianSees: true,
  observers: [me],
  outsideSchoolHours: 'allowed',
});

/** The school's rules as they are now (the defaults when a manager set none). */
const rulesOf = async (tx: TenancyTx, tenantId: string): Promise<MessagingRules> =>
  (await tx.messaging.rules(tenantId)) ?? defaultMessagingRules(tenantId);

/** The rule in force between the person and the other one of a conversation (or a person), as the person sees it. */
async function ruleBetween(tx: TenancyTx, tenantId: string, me: string, other: string, c: Conversation | null, at: number) {
  const facts = await tx.messaging.pairFacts(tenantId, other, day(at));
  const school = await rulesOf(tx, tenantId);
  const answering = c ? answers(me, await tx.messaging.authors(tenantId, c.id)) : false;
  return { rule: ruleInForce({ me, other, facts, school, answering }), facts };
}

const otherOf = (c: Conversation, me: string): string | null => (c.partyA === me ? c.partyB : c.partyB === me ? c.partyA : null);

/**
 * Publish an announcement now, in the caller's unit of work, as the caller (its author, or whoever sends it now): who it
 * reaches is worked out and kept, each is told, and AnnouncementPublished goes. A refusal of the audience (the caller may
 * no longer announce there) is answered as auth.forbidden, so the worker tells it from a passing error (S1-13).
 */
async function publish(
  tx: TenancyTx,
  a: Announcement,
  by: string,
  at: number,
  newId: () => string,
): Promise<Result<{ announcement: Announcement; recipients: readonly string[] }>> {
  const target: AnnounceTarget = { tenantId: a.tenantId, scope: a.scope, unitId: a.unitId, classId: a.classId, audience: a.audience };
  let aud: Awaited<ReturnType<TenancyTx['messaging']['audience']>>;
  try {
    aud = await tx.messaging.audience(target, COMM_LIMITS.maxRecipients);
  } catch {
    return err(forbidden('comm.announce'));
  }
  const to = [...new Set([...aud.staff, ...aud.learners, ...aud.guardians])].filter(p => p !== by);
  if (to.length > COMM_LIMITS.maxRecipients) return err(commRule('too_many_recipients', { max: COMM_LIMITS.maxRecipients }));
  await tx.messaging.addRecipients(a.tenantId, a.id, to, by);
  await tell(tx, {
    tenantId: a.tenantId,
    kind: 'comm.announcement',
    params: { announcementId: a.id },
    source: a.id,
    by,
    at,
    to,
    newId,
  });
  return ok({
    announcement: { ...a, status: 'published', publishedAt: at, sendAt: a.status === 'scheduled' ? a.sendAt : at, recipients: to.length },
    recipients: to,
  });
}

export function handleMessagingOperations(bus: OperationBus, d: MessagingDeps): void {
  const event = (ctx: CallContext | null, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/comm',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx?.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, e: CloudEvent): Promise<string[]> => {
    await tx.outbox.append([e]);
    return [e.id];
  };
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, r: CommRule, extra = {}) => {
    await denied(tx, ctx, tenantId, op, target, r);
    return err(commRule(r, extra));
  };

  /** the caller belongs to the tenant (else not found), the feature is on (else switched_off), a writer is not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<readonly string[]>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'comm'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) return refuse(tx, ctx, tenantId, op, null, 'erasing');
    return ok(member.value.membership?.roles ?? []);
  };

  /** the target of an announcement as given: the unit (a school-wide one names the root in a tenant with units) */
  const targetOf = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    i: { tenantId: string; scope: AnnounceScope; unitId?: string; classId?: string; audience: readonly string[] },
  ): Promise<Result<AnnounceTarget>> => {
    const audience = cleanAudience(i.audience);
    if (!audience) return refuse(tx, ctx, i.tenantId, op, null, 'no_audience');
    if (i.scope === 'unit') {
      if (!i.unitId) return refuse(tx, ctx, i.tenantId, op, null, 'scope_unit');
      const u = await tx.school.unit(i.tenantId, i.unitId);
      if (!u || u.status !== 'active') return refuse(tx, ctx, i.tenantId, op, i.unitId, 'unit_unknown');
      return ok({ tenantId: i.tenantId, scope: 'unit', unitId: u.id, classId: null, audience });
    }
    if (i.scope === 'class') {
      if (!i.classId) return refuse(tx, ctx, i.tenantId, op, null, 'scope_class');
      return ok({ tenantId: i.tenantId, scope: 'class', unitId: null, classId: i.classId, audience });
    }
    const root = (await tx.school.units(i.tenantId, { archived: false })).find(u => u.parentId === null) ?? null;
    return ok({ tenantId: i.tenantId, scope: 'school', unitId: root?.id ?? null, classId: null, audience });
  };
  /** whether the caller may announce to the target (the database answers: inst.comm_audience); audited when not */
  /** … and how many it would reach now (the caller left out) */
  const mayAnnounce = async (tx: TenancyTx, ctx: CallContext, op: string, t: AnnounceTarget): Promise<Result<number>> => {
    try {
      const a = await tx.messaging.audience(t, COMM_LIMITS.maxRecipients);
      const to = new Set([...a.staff, ...a.learners, ...a.guardians]);
      to.delete(ctx.principal.id);
      return ok(to.size);
    } catch {
      await denied(tx, ctx, t.tenantId, op, t.unitId ?? t.classId, 'no_permission');
      return err(forbidden(op));
    }
  };
  const isManager = (roles: readonly string[]): boolean => roles.some(r => MANAGERS.includes(r));
  const editable = (a: Announcement, me: string, roles: readonly string[]): boolean =>
    a.status === 'scheduled' && (a.createdBy === me || isManager(roles));

  // ── announcements ──────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle(
    'comm.announce',
    async (
      input: {
        tenantId: string;
        scope: AnnounceScope;
        unitId?: string;
        classId?: string;
        audience: AnnounceAudience[];
        title: string;
        body: string;
      },
      ctx,
    ) => {
      const me = ctx.principal.id;
      const op = 'comm.announce';
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const title = cleanText(input.title, COMM_LIMITS.maxTitle);
        const body = cleanText(input.body, COMM_LIMITS.maxBody);
        if (!title) return err(invalid('title', 'a title of 1 to 200 characters'));
        if (!body) return err(invalid('body', 'a text of 1 to 4000 characters'));
        const t = await targetOf(tx, ctx, op, input);
        if (!t.ok) return t;
        const n = await mayAnnounce(tx, ctx, op, t.value);
        if (!n.ok) return n;
        if (n.value === 0) return refuse(tx, ctx, input.tenantId, op, null, 'no_recipients');
        const at = d.now();
        const a: Announcement = {
          id: safeId('an_', d.newId()),
          ...t.value,
          title,
          body,
          status: 'published',
          sendAt: at,
          publishedAt: at,
          recipients: 0,
          createdBy: me,
          createdAt: at,
          updatedBy: me,
          updatedAt: at,
          cancelledAt: null,
          revision: 1,
        };
        await tx.messaging.addAnnouncement(a);
        const p = await publish(tx, a, me, at, d.newId);
        if (!p.ok) return p;
        await tx.messaging.saveAnnouncement({ ...p.value.announcement, revision: 2 }, 1);
        const done = { ...p.value.announcement, revision: 2 };
        await audited(tx, ctx, at, input.tenantId, op, a.id);
        const events = await emit(
          tx,
          event(ctx, 'noema.comm.AnnouncementPublished.v1', a.id, input.tenantId, {
            announcementId: a.id,
            tenantId: input.tenantId,
            scope: a.scope,
            recipients: done.recipients,
          }),
        );
        return ok({ data: announcementView(done, false), events });
      });
    },
  );

  bus.handle(
    'comm.schedule_announcement',
    async (
      input: {
        tenantId: string;
        announcementId?: string;
        revision?: number;
        scope?: AnnounceScope;
        unitId?: string;
        classId?: string;
        audience?: AnnounceAudience[];
        title?: string;
        body?: string;
        sendAt: string;
      },
      ctx,
    ) => {
      const me = ctx.principal.id;
      const op = 'comm.schedule_announcement';
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const at = d.now();
        const sendAt = Date.parse(input.sendAt);
        if (!Number.isFinite(sendAt)) return err(invalid('sendAt', 'not a time'));
        const late = sendAtProblem(sendAt, at);
        if (late) return refuse(tx, ctx, input.tenantId, op, input.announcementId ?? null, late);
        let was: Announcement | null = null;
        if (input.announcementId !== undefined) {
          if (input.revision === undefined) return err(invalid('revision', 'a change names the revision it was read at'));
          was = await tx.messaging.announcement(input.tenantId, input.announcementId);
          if (!was) return err(notFound('announcement', input.announcementId));
          if (was.status !== 'scheduled') return refuse(tx, ctx, input.tenantId, op, was.id, 'not_scheduled', { status: was.status });
          if (was.revision !== input.revision) return err(stale(was.revision));
        } else if (!input.scope || !input.audience || input.title === undefined || input.body === undefined) {
          return err(invalid('scope', 'a new announcement names its scope, audience, title and text'));
        }
        const title = input.title !== undefined ? cleanText(input.title, COMM_LIMITS.maxTitle) : (was?.title ?? null);
        const body = input.body !== undefined ? cleanText(input.body, COMM_LIMITS.maxBody) : (was?.body ?? null);
        if (!title) return err(invalid('title', 'a title of 1 to 200 characters'));
        if (!body) return err(invalid('body', 'a text of 1 to 4000 characters'));
        const scope = input.scope ?? was?.scope ?? 'school';
        const t = await targetOf(tx, ctx, op, {
          tenantId: input.tenantId,
          scope,
          ...((input.unitId ?? (input.scope ? undefined : was?.unitId)) ? { unitId: input.unitId ?? (was?.unitId as string) } : {}),
          ...((input.classId ?? (input.scope ? undefined : was?.classId)) ? { classId: input.classId ?? (was?.classId as string) } : {}),
          audience: input.audience ?? was?.audience ?? [],
        });
        if (!t.ok) return t;
        const n = await mayAnnounce(tx, ctx, op, t.value);
        if (!n.ok) return n;
        const next: Announcement = {
          id: was?.id ?? safeId('an_', d.newId()),
          ...t.value,
          title,
          body,
          status: 'scheduled',
          sendAt,
          publishedAt: null,
          recipients: 0,
          createdBy: was?.createdBy ?? me,
          createdAt: was?.createdAt ?? at,
          updatedBy: me,
          updatedAt: at,
          cancelledAt: null,
          revision: (was?.revision ?? 0) + 1,
        };
        if (was) {
          if (!(await tx.messaging.saveAnnouncement(next, was.revision))) {
            const now = await tx.messaging.announcement(input.tenantId, was.id);
            return err(stale(now?.revision ?? was.revision));
          }
        } else await tx.messaging.addAnnouncement(next);
        await audited(tx, ctx, at, input.tenantId, op, next.id);
        const events = await emit(
          tx,
          event(ctx, 'noema.comm.AnnouncementScheduled.v1', next.id, input.tenantId, {
            announcementId: next.id,
            tenantId: input.tenantId,
            sendAt: iso(sendAt),
            changed: was !== null,
          }),
        );
        return ok({ data: announcementView(next, true), events });
      });
    },
  );

  bus.handle('comm.cancel_announcement', async (input: { tenantId: string; announcementId: string }, ctx) => {
    const me = ctx.principal.id;
    const op = 'comm.cancel_announcement';
    return d.transact(me, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const a = await tx.messaging.announcement(input.tenantId, input.announcementId);
      if (!a) return err(notFound('announcement', input.announcementId));
      if (a.status === 'cancelled') return ok({ data: announcementView(a, false) });
      if (a.status !== 'scheduled') return refuse(tx, ctx, input.tenantId, op, a.id, 'not_scheduled', { status: a.status });
      const at = d.now();
      const next: Announcement = { ...a, status: 'cancelled', cancelledAt: at, updatedBy: me, updatedAt: at, revision: a.revision + 1 };
      if (!(await tx.messaging.saveAnnouncement(next, a.revision))) {
        await denied(tx, ctx, input.tenantId, op, a.id, 'no_permission');
        return err(forbidden(op));
      }
      await audited(tx, ctx, at, input.tenantId, op, a.id);
      const events = await emit(
        tx,
        event(ctx, 'noema.comm.AnnouncementCancelled.v1', a.id, input.tenantId, { announcementId: a.id, tenantId: input.tenantId }),
      );
      return ok({ data: announcementView(next, false), events });
    });
  });

  bus.handle(
    'comm.list_announcements',
    async (input: { tenantId: string; received?: boolean; managed?: boolean; cursor?: string; limit?: number }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, 'comm.list_announcements', input.tenantId);
        if (!g.ok) return g;
        const before = cursorOf(input.cursor);
        if (before === undefined) return err(invalid('cursor', 'unknown cursor'));
        const limit = Math.min(input.limit ?? 30, 100);
        const page = await tx.messaging.announcements(input.tenantId, {
          ...(input.received !== undefined ? { received: input.received } : {}),
          ...(input.managed !== undefined ? { managed: input.managed } : {}),
          ...(before ? { before } : {}),
          limit: limit + 1,
        });
        const shown = page.slice(0, limit);
        const last = shown.at(-1);
        return ok({
          data: {
            announcements: shown.map(a => announcementView(a, editable(a, ctx.principal.id, g.value))),
            ...(page.length > limit && last ? { next: `${String(last.sendAt)}~${last.id}` } : {}),
          },
        });
      }),
  );

  bus.handle('comm.get_announcement', async (input: { tenantId: string; announcementId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'comm.get_announcement', input.tenantId);
      if (!g.ok) return g;
      const a = await tx.messaging.announcement(input.tenantId, input.announcementId);
      if (!a) return err(notFound('announcement', input.announcementId));
      return ok({ data: announcementView(a, editable(a, ctx.principal.id, g.value)) });
    }),
  );

  // ── conversations ──────────────────────────────────────────────────────────────────────────────────────────────────
  /** a conversation as the person sees it: the other person, watching or not, unread, the rule in force */
  const conversationView = async (tx: TenancyTx, c: Conversation, me: string, unread: number, at: number) => {
    const other = otherOf(c, me);
    const rule = other ? (await ruleBetween(tx, c.tenantId, me, other, c, at)).rule : watchingRule(me);
    return {
      id: c.id,
      tenantId: c.tenantId,
      // a watching guardian reads it with the staff member, for their ward
      with: other ?? (c.minorId === c.partyA ? c.partyB : c.partyA),
      parties: [c.partyA, c.partyB],
      watching: other === null,
      ...(c.classId !== null ? { classId: c.classId } : {}),
      lastMessageAt: iso(c.lastMessageAt),
      unread,
      rule: ruleView(rule),
    };
  };

  bus.handle(
    'comm.send_message',
    async (input: { tenantId: string; conversationId?: string; to?: string; classId?: string; body: string }, ctx) => {
      const me = ctx.principal.id;
      const op = 'comm.send_message';
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const at = d.now();
        let c: Conversation | null = null;
        let other: string;
        if (input.conversationId !== undefined) {
          c = await tx.messaging.conversation(input.tenantId, input.conversationId);
          if (!c) return err(notFound('conversation', input.conversationId));
          const o = otherOf(c, me);
          if (o === null) return refuse(tx, ctx, input.tenantId, op, c.id, 'observer');
          if (input.to !== undefined && input.to !== o) return err(invalid('to', 'not the other person of that conversation'));
          other = o;
        } else {
          if (input.to === undefined) return err(invalid('to', 'name the conversation or the person'));
          other = input.to;
          if (other === me) return refuse(tx, ctx, input.tenantId, op, null, 'self');
          c = await tx.messaging.conversationOf(input.tenantId, me, other);
        }
        const body = messageBody(input.body);
        if (!body) return refuse(tx, ctx, input.tenantId, op, c?.id ?? null, 'empty');
        if (!withinRate(await tx.messaging.sentSince(input.tenantId, at - 60_000)))
          return refuse(tx, ctx, input.tenantId, op, c?.id ?? null, 'rate', { max: COMM_LIMITS.messagesPerMinute });
        const { rule, facts } = await ruleBetween(tx, input.tenantId, me, other, c, at);
        if (!rule.allowed) {
          await denied(tx, ctx, input.tenantId, op, other, rule.rule ?? 'no_relation');
          return err(
            commRule(rule.rule ?? 'no_relation', {
              code: rule.code,
              ...(rule.contact ? { contact: rule.contact } : {}),
              ...(rule.by ? { by: rule.by } : {}),
            }),
          );
        }
        const minorId = minorOfPair(me, other, facts);
        let started = false;
        if (!c) {
          const [a, b] = pairOf(me, other);
          const fresh: Conversation = {
            id: safeId('cn_', d.newId()),
            tenantId: input.tenantId,
            partyA: a,
            partyB: b,
            minorId,
            classId: input.classId ?? null,
            createdBy: me,
            createdAt: at,
            lastMessageAt: at,
            revision: 1,
          };
          if (await tx.messaging.addConversation(fresh)) {
            c = fresh;
            started = true;
          } else c = await tx.messaging.conversationOf(input.tenantId, me, other);
          if (!c) return err(notFound('conversation'));
        }
        if (!started) {
          const next: Conversation = { ...c, lastMessageAt: at, minorId, revision: c.revision + 1 };
          if (!(await tx.messaging.saveConversation(next, c.revision))) return err(stale(c.revision));
          c = next;
        }
        const m: Message = {
          id: safeId('ms_', d.newId()),
          tenantId: input.tenantId,
          conversationId: c.id,
          authorId: me,
          body,
          createdAt: at,
        };
        await tx.messaging.addMessage(m);
        await tx.messaging.markRead(input.tenantId, c.id, at);
        await tell(tx, {
          tenantId: input.tenantId,
          kind: 'comm.message',
          params: { conversationId: c.id },
          source: m.id,
          by: me,
          at,
          to: [other],
          newId: d.newId,
        });
        const events = await emit(
          tx,
          event(ctx, 'noema.comm.MessageSent.v1', m.id, input.tenantId, {
            messageId: m.id,
            conversationId: c.id,
            tenantId: input.tenantId,
            authorId: me,
            started,
          }),
        );
        return ok({
          data: {
            conversation: { ...(await conversationView(tx, c, me, 0, at)), rule: ruleView(rule) },
            message: messageView(m, me),
            started,
          },
          events,
        });
      });
    },
  );

  bus.handle('comm.list_conversations', async (input: { tenantId: string; cursor?: string; limit?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'comm.list_conversations', input.tenantId);
      if (!g.ok) return g;
      const me = ctx.principal.id;
      const before = cursorOf(input.cursor);
      if (before === undefined) return err(invalid('cursor', 'unknown cursor'));
      const limit = Math.min(input.limit ?? 30, 100);
      const page = await tx.messaging.conversations(input.tenantId, { ...(before ? { before } : {}), limit: limit + 1 });
      const shown = page.slice(0, limit);
      const unread = await tx.messaging.unread(
        input.tenantId,
        shown.map(c => c.id),
      );
      const at = d.now();
      const conversations = [];
      for (const c of shown) conversations.push(await conversationView(tx, c, me, unread.get(c.id) ?? 0, at));
      const last = shown.at(-1);
      return ok({
        data: { conversations, ...(page.length > limit && last ? { next: `${String(last.lastMessageAt)}~${last.id}` } : {}) },
      });
    }),
  );

  bus.handle(
    'comm.get_conversation',
    async (input: { tenantId: string; conversationId?: string; with?: string; cursor?: string; limit?: number }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, 'comm.get_conversation', input.tenantId);
        if (!g.ok) return g;
        const me = ctx.principal.id;
        const at = d.now();
        const before = cursorOf(input.cursor);
        if (before === undefined) return err(invalid('cursor', 'unknown cursor'));
        let c: Conversation | null;
        if (input.conversationId !== undefined) {
          c = await tx.messaging.conversation(input.tenantId, input.conversationId);
          if (!c) return err(notFound('conversation', input.conversationId));
        } else if (input.with !== undefined) {
          c = await tx.messaging.conversationOf(input.tenantId, me, input.with);
          if (!c) {
            const { rule } = await ruleBetween(tx, input.tenantId, me, input.with, null, at);
            return ok({ data: { rule: ruleView(rule), messages: [] } });
          }
        } else return err(invalid('conversationId', 'name the conversation or the person'));
        const limit = Math.min(input.limit ?? 50, 100);
        const page = await tx.messaging.messages(input.tenantId, c.id, { ...(before ? { before } : {}), limit: limit + 1 });
        const shown = page.slice(0, limit);
        const unread = (await tx.messaging.unread(input.tenantId, [c.id])).get(c.id) ?? 0;
        const view = await conversationView(tx, c, me, unread, at);
        const last = shown.at(-1);
        return ok({
          data: {
            conversation: view,
            rule: view.rule,
            messages: shown.map(m => messageView(m, me)),
            ...(page.length > limit && last ? { next: `${String(last.createdAt)}~${last.id}` } : {}),
          },
        });
      }),
  );

  bus.handle('comm.mark_conversation_read', async (input: { tenantId: string; conversationId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'comm.mark_conversation_read', input.tenantId);
      if (!g.ok) return g;
      const c = await tx.messaging.conversation(input.tenantId, input.conversationId);
      if (!c) return err(notFound('conversation', input.conversationId));
      const at = d.now();
      await tx.messaging.markRead(input.tenantId, c.id, at);
      const events = await emit(
        tx,
        event(ctx, 'noema.comm.ConversationRead.v1', c.id, input.tenantId, {
          conversationId: c.id,
          tenantId: input.tenantId,
          personId: ctx.principal.id,
        }),
      );
      return ok({ data: { conversationId: c.id, readAt: iso(at) }, events });
    }),
  );

  // ── rules ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const schoolView = (r: MessagingRules): Record<string, unknown> => ({
    tenantId: r.tenantId,
    learnersMayMessageLearners: r.learnersMayMessageLearners,
    learnersMayStart: r.learnersMayStart,
    minorContact: r.minorContact,
    outsideSchoolHours: 'allowed',
    revision: r.revision,
  });
  const guardianView = (r: Pick<GuardianRules, 'wardId' | 'staffContact' | 'peers' | 'sees'>): Record<string, unknown> => ({
    wardId: r.wardId,
    staffContact: r.staffContact,
    peers: r.peers,
    sees: r.sees,
  });
  /** the wards of the person in the tenant (their guardian_of relations) */
  const wardsOf = async (tx: TenancyTx, tenantId: string, me: string): Promise<string[]> =>
    (await tx.access.relations(tenantId)).filter(r => r.subjectId === me && r.relation === 'guardian_of').map(r => r.objectId);

  bus.handle('comm.get_messaging_rules', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'comm.get_messaging_rules', input.tenantId);
      if (!g.ok) return g;
      const me = ctx.principal.id;
      const saved = new Map((await tx.messaging.guardianRules(input.tenantId)).map(r => [r.wardId, r]));
      const wards = (await wardsOf(tx, input.tenantId, me)).sort();
      return ok({
        data: {
          school: schoolView(await rulesOf(tx, input.tenantId)),
          wards: wards.map(w => guardianView(saved.get(w) ?? { wardId: w, ...DEFAULT_GUARDIAN_RULES })),
        },
      });
    }),
  );

  bus.handle(
    'comm.set_messaging_rules',
    async (
      input: {
        tenantId: string;
        learnersMayMessageLearners?: boolean;
        learnersMayStart?: boolean;
        minorContact?: MinorContact;
        revision?: number;
      },
      ctx,
    ) => {
      const me = ctx.principal.id;
      const op = 'comm.set_messaging_rules';
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const allowed = await check(tx, me, 'tenant.update', { tenantId: input.tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
        if (!allowed.ok) return allowed;
        const was = await rulesOf(tx, input.tenantId);
        if (input.revision !== undefined && input.revision !== was.revision) return err(stale(was.revision));
        const at = d.now();
        const next: MessagingRules = {
          tenantId: input.tenantId,
          learnersMayMessageLearners: input.learnersMayMessageLearners ?? was.learnersMayMessageLearners,
          learnersMayStart: input.learnersMayStart ?? was.learnersMayStart,
          minorContact: input.minorContact ?? was.minorContact,
          updatedBy: me,
          updatedAt: at,
          revision: was.revision + 1,
        };
        if (!(await tx.messaging.saveRules(next, was.revision))) return err(stale(was.revision));
        await audited(tx, ctx, at, input.tenantId, op, null);
        const events = await emit(
          tx,
          event(ctx, 'noema.comm.MessagingRulesSet.v1', input.tenantId, input.tenantId, {
            tenantId: input.tenantId,
            revision: next.revision,
          }),
        );
        return ok({ data: schoolView(next), events });
      });
    },
  );

  bus.handle(
    'comm.set_guardian_rules',
    async (input: { tenantId: string; wardId: string; staffContact?: GuardianContact; peers?: boolean; sees?: boolean }, ctx) => {
      const me = ctx.principal.id;
      const op = 'comm.set_guardian_rules';
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (!(await wardsOf(tx, input.tenantId, me)).includes(input.wardId)) {
          await denied(tx, ctx, input.tenantId, op, input.wardId, 'no_relation');
          return err(notFound('ward', input.wardId));
        }
        const was = (await tx.messaging.guardianRules(input.tenantId)).find(r => r.wardId === input.wardId);
        const at = d.now();
        const next: GuardianRules = {
          tenantId: input.tenantId,
          guardianId: me,
          wardId: input.wardId,
          staffContact: input.staffContact ?? was?.staffContact ?? DEFAULT_GUARDIAN_RULES.staffContact,
          peers: input.peers ?? was?.peers ?? DEFAULT_GUARDIAN_RULES.peers,
          sees: input.sees ?? was?.sees ?? DEFAULT_GUARDIAN_RULES.sees,
          updatedAt: at,
        };
        await tx.messaging.setGuardianRules(next);
        await audited(tx, ctx, at, input.tenantId, op, input.wardId);
        const events = await emit(
          tx,
          event(ctx, 'noema.comm.GuardianMessagingRulesSet.v1', input.wardId, input.tenantId, {
            tenantId: input.tenantId,
            guardianId: me,
            wardId: input.wardId,
          }),
        );
        return ok({ data: guardianView(next), events });
      });
    },
  );
}

/** an announcement whose revision moved on while the worker sent it (S1-R2-11): its unit of work rolls back */
class RevisionMoved extends Error {}

/**
 * The worker's sweep (every minute): each scheduled announcement whose time has come goes, as its author, in their unit of
 * work (row-level security and their right to announce there hold as they are now). While the tenant's switch `comm` is
 * off it waits (and is not even due: it holds up nobody else's, phase-4 review S1-03). When its author can no longer send
 * it (they left the tenant, or lost the right to announce there) it is marked failed and goes to nobody. A passing error
 * (a dropped connection, a serialisation failure: anything thrown) leaves it scheduled and tries it again later
 * (ANNOUNCE_RETRY_MS), and only after ANNOUNCE_MAX_ATTEMPTS tries is it marked failed (S1-13). Returns how many went (counted
 * once committed), how many failed and how many wait for another try.
 *
 * Phase-4 review, round 2: an announcement changed by a person while the worker sent it (the revision moved on) is no
 * failure: nothing of the send is kept and it is due again as it now is (S1-R2-11). One found due more than
 * ANNOUNCE_LATE_MS after its time (the switch `comm` was off meanwhile) is not sent with its old words: it is marked failed
 * and its author is told (comm.announcement_missed, S1-R2-14).
 */
export async function publishDueAnnouncements(
  d: MessagingDeps & { readonly due: DueAnnouncements },
  limit = 100,
): Promise<{ readonly published: number; readonly failed: number; readonly retried: number }> {
  let published = 0;
  let failed = 0;
  let retried = 0;
  const now = d.now();
  for (const x of await d.due.due(now, limit)) {
    let outcome: 'sent' | 'refused' | 'waits';
    try {
      outcome = await d.transact(x.createdBy, async (tx): Promise<'sent' | 'refused' | 'waits'> => {
        const member = await tx.tenancy.myMembership(x.tenantId);
        if (member?.status !== 'active') return 'refused';
        // switched off meanwhile: it waits, scheduled, until the switch is on again
        if (!(await featureOn(tx, x.tenantId, 'comm'))) return 'waits';
        const a = await tx.messaging.announcement(x.tenantId, x.id);
        if (a?.status !== 'scheduled') return 'waits';
        const at = d.now();
        // too late to go with its old words: its author is told, and it is marked failed (S1-R2-14)
        if (at - a.sendAt > ANNOUNCE_LATE_MS) {
          await tx.notify.tell([
            {
              id: safeId('nt_', d.newId()),
              personId: x.createdBy,
              tenantId: x.tenantId,
              kind: 'comm.announcement_missed',
              params: { announcementId: a.id, sendAt: iso(a.sendAt) },
              source: `comm:missed:${a.id}`,
              createdBy: x.createdBy,
              createdAt: at,
              readAt: null,
            },
          ]);
          await tx.audit.append(
            {
              tenantId: x.tenantId,
              action: 'comm.schedule_announcement',
              target: a.id,
              outcome: 'denied',
              reasons: ['late'],
              correlationId: null,
            },
            at,
          );
          return 'refused';
        }
        const p = await publish(tx, a, x.createdBy, at, d.newId);
        if (!p.ok) return 'refused';
        // a person changed it meanwhile: nothing of this send is kept, and it is due again as it now is (S1-R2-11)
        if (!(await tx.messaging.saveAnnouncement({ ...p.value.announcement, publishedAt: at, revision: a.revision + 1 }, a.revision)))
          throw new RevisionMoved();
        await tx.audit.append(
          {
            tenantId: x.tenantId,
            action: 'comm.schedule_announcement',
            target: a.id,
            outcome: 'ok',
            reasons: ['sent'],
            correlationId: null,
          },
          at,
        );
        await tx.outbox.append([
          {
            specversion: '1.0',
            id: d.newId(),
            source: '/noema/comm',
            type: 'noema.comm.AnnouncementPublished.v1',
            subject: a.id,
            time: iso(at),
            datacontenttype: 'application/json',
            tenantid: x.tenantId,
            data: { announcementId: a.id, tenantId: x.tenantId, scope: a.scope, recipients: p.value.recipients.length, scheduled: true },
          },
        ]);
        return 'sent';
      });
    } catch (e) {
      if (e instanceof RevisionMoved) continue;
      // a passing error: tried again later, failed only after the last try
      if (x.attempts + 1 >= ANNOUNCE_MAX_ATTEMPTS) {
        await d.due.failed(x.tenantId, x.id, now);
        failed++;
      } else {
        await d.due.retry(x.tenantId, x.id, now, now + (ANNOUNCE_RETRY_MS[x.attempts] ?? ANNOUNCE_RETRY_MS.at(-1) ?? 60_000));
        retried++;
      }
      continue;
    }
    if (outcome === 'sent') published++;
    else if (outcome === 'refused') {
      await d.due.failed(x.tenantId, x.id, now);
      failed++;
    }
  }
  return { published, failed, retried };
}
