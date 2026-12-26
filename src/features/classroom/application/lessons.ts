/**
 * A class at work on the operation bus (plan S1-CLS, docs/adr/081): its standing groups (class.list_groups, auto_group,
 * create_group, update_group), its video links (class.attach_video_link, list_video_links, remove_video_link), its live
 * lessons (class.start_live, get_join_info, join_live, push_question, close_question, submit_live_answer,
 * get_live_board, end_live) and its attendance (class.record_attendance, open_check_in, get_check_in_code, check_in_qr,
 * excuse_absence, get_attendance). Every call runs as the signed-in person in one unit of work, so row-level security
 * applies, and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · Who: a class's teachers and the tenant's managers run it (src/features/classroom/domain/space.ts mayRunClass); its
 *    learners join, answer and check in; whoever may `learner.view` in the class's unit or above (a head of a
 *    department, a unit's admin: inst.person_oversees_class) reads it as its teachers do, and changes nothing; a guardian
 *    excuses their child's absences and reads their child's attendance. A class the person may not see is not found.
 *  · The tenant's switch `lessons` (docs/adr/016): off, every one of these is refused with the reason switched_off; the
 *    data stays.
 *  · Nobody writes in their own name while their data in the tenant is being erased (rule erasing).
 *  · A refusal by a rule is input.constraint with params.rule (one of LESSON_RULES; its words in i18n/inst-class,
 *    inst.class.problem.<rule>); it is audited.
 *  · Live lessons keep one shared state in the database with a version every change moves on: each device asks for the
 *    board with the version it has and hears `unchanged` until something moves (docs/adr/081: polling, as the app's
 *    other live screens; no socket is held open per device).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { ClassSpace } from '../../../contracts/classroom.ts';
import { DEFAULT_MASTERY } from '../../../contracts/gradebook.ts';
import {
  LESSON_LIMITS as L,
  LIVE_POLL_MS,
  MAX_LIVE_DEVICES,
  QR_WINDOW_MS,
  type AbsenceExcuse,
  type AttendanceLesson,
  type AttendanceMark,
  type AttendanceRecord,
  type ClassGroup,
  type ExcuseKind,
  type GroupReason,
  type GroupStrategy,
  type LessonRule,
  type LiveQuestion,
  type LiveQuestionKind,
  type LiveSession,
  type VideoLink,
} from '../../../contracts/lessons.ts';
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayRunClass } from '../domain/space.ts';
import { groupsProblem, proposeGroups, type ProposedGroup } from '../domain/groups.ts';
import {
  board,
  canonicalAnswer,
  joinCode,
  mayMove,
  meetingProblem,
  numberText,
  questionProblem,
  videoAddress,
  type BoardReader,
} from '../domain/live.ts';
import {
  checkInMark,
  checkInOpen,
  excuseFor,
  excuseSpanProblem,
  qrAccepts,
  qrCode,
  qrWindow,
  statusOf,
  summarise,
  type HmacHex,
} from '../domain/attendance.ts';

export interface LessonDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** random bytes (a join code, a lesson's QR key, a proposal's seed) */
  readonly random: (n: number) => Uint8Array;
  /** HMAC-SHA-256 (the QR codes) */
  readonly hmac: HmacHex;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const hex = (b: Uint8Array): string => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const lessonRule = (r: LessonRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const forbidden = (action: string, reason: string): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const DAY = 86_400_000;
const cleanText = (s: string): string => s.trim().replace(/\s+/g, ' ');

// ── views ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const reasonView = (r: GroupReason): Record<string, unknown> => ({ ...r });
const groupView = (g: ClassGroup): Record<string, unknown> => ({
  id: g.id,
  classId: g.classId,
  number: g.number,
  ...(g.name !== null ? { name: g.name } : {}),
  members: g.members,
  origin: g.origin,
  ...(g.reason ? { reason: reasonView(g.reason) } : {}),
  status: g.status,
  formedBy: g.formedBy,
  formedAt: iso(g.formedAt),
  updatedAt: iso(g.updatedAt),
  ...(g.dissolvedAt !== null ? { dissolvedAt: iso(g.dissolvedAt) } : {}),
  revision: g.revision,
});
const linkView = (v: VideoLink): Record<string, unknown> => ({
  id: v.id,
  classId: v.classId,
  url: v.url,
  provider: v.provider,
  ...(v.title !== null ? { title: v.title } : {}),
  ...(v.startsAt !== null ? { from: iso(v.startsAt) } : {}),
  ...(v.endsAt !== null ? { to: iso(v.endsAt) } : {}),
  standing: v.startsAt === null,
  status: v.status,
  addedBy: v.addedBy,
  addedAt: iso(v.addedAt),
  ...(v.removedAt !== null ? { removedAt: iso(v.removedAt) } : {}),
});
const lessonView = (l: AttendanceLesson): Record<string, unknown> => ({
  id: l.id,
  classId: l.classId,
  startsAt: iso(l.startsAt),
  ...(l.title !== null ? { title: l.title } : {}),
  lateAfterMinutes: l.lateAfterMinutes,
  ...(l.checkInUntil !== null ? { checkInUntil: iso(l.checkInUntil) } : {}),
  revision: l.revision,
});
const markView = (r: AttendanceRecord, excuses: readonly AbsenceExcuse[]): Record<string, unknown> => {
  const x = r.mark === 'absent' ? excuseFor(excuses, r.learnerId, r.lessonAt) : undefined;
  return {
    learnerId: r.learnerId,
    lessonId: r.lessonId,
    lessonAt: iso(r.lessonAt),
    mark: r.mark,
    status: statusOf(r, excuses),
    ...(r.minutesLate !== null ? { minutesLate: r.minutesLate } : {}),
    ...(r.note !== null ? { note: r.note } : {}),
    source: r.source,
    markedAt: iso(r.markedAt),
    ...(x ? { excuseId: x.id } : {}),
  };
};
const excuseView = (x: AbsenceExcuse): Record<string, unknown> => ({
  id: x.id,
  classId: x.classId,
  learnerId: x.learnerId,
  from: iso(x.from),
  to: iso(x.to),
  kind: x.kind,
  ...(x.note !== null ? { note: x.note } : {}),
  givenBy: x.givenBy,
  givenAt: iso(x.givenAt),
});
const proposalView = (p: ProposedGroup): Record<string, unknown> => ({ members: p.members, reason: reasonView(p.reason) });

/** Where the person stands in a class: they run it (a teacher, a manager), oversee it (read as staff), or learn in it. */
interface Seat {
  readonly tenant: Tenant;
  readonly membership: Membership;
  readonly space: ClassSpace;
  readonly runs: boolean;
  /** reads as its teachers do (runs it, or oversees it) */
  readonly staff: boolean;
  /** a learner of the class (a member who does not teach it) */
  readonly learner: boolean;
}

export function handleLessonOperations(bus: OperationBus, d: LessonDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/class',
    type: `noema.class.${type}.v1`,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const emit = async (tx: TenancyTx, es: readonly CloudEvent[]): Promise<string[]> => {
    if (es.length) await tx.outbox.append([...es]);
    return es.map(e => e.id);
  };
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    target: string | null,
    r: LessonRule,
    extra = {},
  ) => {
    await denied(tx, ctx, tenantId, op, target, r);
    return err(lessonRule(r, extra));
  };

  /** the tenant and the person's membership, the switch: the gate before a class is looked at */
  const enter = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
  ): Promise<Result<{ tenant: Tenant; m: Membership }>> => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    if (!tenant || !m || m.status !== 'active' || m.personId !== ctx.principal.id) return err(notFound('tenant', tenantId));
    if (!tenant.enabled && !holds(m, MANAGERS)) return err(forbidden(op, 'tenant_suspended'));
    if (!(await featureOn(tx, tenantId, 'lessons'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    return ok({ tenant, m });
  };

  /**
   * The gate of a class: the person sees it (as a member, a manager or an overseer), and for `run` teaches it or manages
   * the tenant; a writer is not being erased.
   */
  const seat = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    classId: string,
    need: 'read' | 'run' | 'learn',
    write = false,
  ): Promise<Result<Seat>> => {
    const e = await enter(tx, ctx, op, tenantId);
    if (!e.ok) return e;
    const space = await tx.classroom.space(classId);
    if (!space || space.tenantId !== tenantId) {
      await denied(tx, ctx, tenantId, op, classId, 'not_found');
      return err(notFound('class', classId));
    }
    const standing = await tx.classroom.standing(tenantId, classId);
    const runs = mayRunClass(ctx.principal.id, e.value.tenant, e.value.m, standing) === null;
    const manager = holds(e.value.m, MANAGERS);
    const s: Seat = {
      tenant: e.value.tenant,
      membership: e.value.m,
      space,
      runs,
      staff: runs || manager || !standing.member,
      learner: standing.member && !standing.teacher,
    };
    if (need === 'run' && !runs) {
      await denied(tx, ctx, tenantId, op, classId, 'not_allowed');
      return err(forbidden(op, 'not_allowed'));
    }
    if (need === 'learn' && !s.learner) return refuse(tx, ctx, tenantId, op, classId, 'not_learner');
    if (write && !(await tx.classroom.writable(tenantId))) return refuse(tx, ctx, tenantId, op, classId, 'erasing');
    return ok(s);
  };

  /** the class's current learners (as the person may see them: all of them for staff) */
  const learnersOf = async (tx: TenancyTx, classId: string): Promise<string[]> =>
    [...new Set((await tx.classroom.members(classId)).filter(e => e.role === 'learner' && e.until === null).map(e => e.personId))].sort();

  // ── groups ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const activeGroups = async (tx: TenancyTx, classId: string) =>
    (await tx.lessons.groups(classId, false)).filter(g => g.status === 'active');
  const nextNumber = async (tx: TenancyTx, classId: string) =>
    Math.max(0, ...(await tx.lessons.groups(classId, true)).map(g => g.number)) + 1;

  bus.handle('class.list_groups', async (input: { tenantId: string; classId: string; dissolved?: boolean }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const s = await seat(tx, ctx, 'class.list_groups', input.tenantId, input.classId, 'read');
      if (!s.ok) return s;
      const groups = await tx.lessons.groups(input.classId, input.dissolved === true);
      const grouped = new Set(groups.filter(g => g.status === 'active').flatMap(g => g.members));
      return ok({
        data: {
          classId: input.classId,
          groups: groups.map(groupView),
          ...(s.value.staff ? { ungrouped: (await learnersOf(tx, input.classId)).filter(l => !grouped.has(l)) } : {}),
        },
      });
    }),
  );

  /** why these members cannot form a new group beside the active ones (null: they can) */
  const membersProblem = (
    members: readonly string[],
    learners: readonly string[],
    active: readonly ClassGroup[],
    except?: string,
  ): LessonRule | null => {
    const p = groupsProblem([members], learners);
    if (p === 'not_addressed') return 'not_learner';
    if (p) return p === 'duplicate_member' ? 'group_overlap' : 'group_size';
    return active.some(g => g.id !== except && g.members.some(m => members.includes(m))) ? 'group_overlap' : null;
  };

  bus.handle('class.create_group', async (input: { tenantId: string; classId: string; members: string[]; name?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const op = 'class.create_group';
    return d.transact(person, async tx => {
      const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', true);
      if (!s.ok) return s;
      const [learners, active] = await Promise.all([learnersOf(tx, input.classId), activeGroups(tx, input.classId)]);
      if (active.length >= L.maxGroups) return refuse(tx, ctx, input.tenantId, op, input.classId, 'too_many_groups');
      const no = membersProblem(input.members, learners, active);
      if (no) return refuse(tx, ctx, input.tenantId, op, input.classId, no);
      const g: ClassGroup = {
        id: safeId('cg_', d.newId()),
        tenantId: input.tenantId,
        classId: input.classId,
        number: await nextNumber(tx, input.classId),
        name: input.name !== undefined ? cleanText(input.name) : null,
        members: [...input.members],
        origin: 'teacher',
        reason: null,
        status: 'active',
        formedBy: person,
        formedAt: now,
        updatedBy: person,
        updatedAt: now,
        dissolvedAt: null,
        revision: 1,
      };
      await tx.lessons.addGroups([g]);
      await audited(tx, ctx, now, g.tenantId, op, g.id, [g.classId]);
      const events = await emit(tx, [
        event(ctx, 'GroupFormed', g.id, g.tenantId, { tenantId: g.tenantId, classId: g.classId, groupId: g.id }),
      ]);
      return ok({ data: groupView(g), events });
    });
  });

  bus.handle(
    'class.auto_group',
    async (
      input: {
        tenantId: string;
        classId: string;
        strategy: GroupStrategy;
        size: number;
        outcome?: string;
        seed?: string;
        preview?: boolean;
        replace?: boolean;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.auto_group';
      return d.transact(person, async tx => {
        const preview = input.preview !== false;
        const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', !preview);
        if (!s.ok) return s;
        const [learners, book, entries] = await Promise.all([
          learnersOf(tx, input.classId),
          tx.gradebook.book(input.tenantId, input.classId),
          tx.gradebook.entries(input.classId, null),
        ]);
        const seed = input.seed ?? hex(d.random(8));
        const proposal = proposeGroups({
          strategy: input.strategy,
          learners,
          entries,
          categories: book?.categories ?? null,
          mastery: book?.mastery ?? DEFAULT_MASTERY,
          size: input.size,
          seed,
          ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
        });
        if (preview) return ok({ data: { classId: input.classId, seed, preview: true, proposal: proposal.map(proposalView) }, noop: true });
        if (!proposal.length) return refuse(tx, ctx, input.tenantId, op, input.classId, 'group_size');
        const active = await activeGroups(tx, input.classId);
        const taken = new Set(active.flatMap(g => g.members));
        if (!input.replace && learners.some(l => taken.has(l))) return refuse(tx, ctx, input.tenantId, op, input.classId, 'group_overlap');
        const kept = input.replace ? [] : active;
        if (kept.length + proposal.length > L.maxGroups) return refuse(tx, ctx, input.tenantId, op, input.classId, 'too_many_groups');
        const out: CloudEvent[] = [];
        const dissolved: string[] = [];
        if (input.replace)
          for (const g of active) {
            const next: ClassGroup = {
              ...g,
              status: 'dissolved',
              dissolvedAt: now,
              updatedBy: person,
              updatedAt: now,
              revision: g.revision + 1,
            };
            if (!(await tx.lessons.saveGroup(next, g.revision))) return err(stale(g.revision));
            dissolved.push(g.id);
            out.push(event(ctx, 'GroupDissolved', g.id, g.tenantId, { tenantId: g.tenantId, classId: g.classId, groupId: g.id }));
          }
        let number = await nextNumber(tx, input.classId);
        const groups: ClassGroup[] = proposal.map(p => ({
          id: safeId('cg_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          number: number++,
          name: null,
          members: [...p.members],
          origin: 'proposal',
          reason: p.reason,
          status: 'active',
          formedBy: person,
          formedAt: now,
          updatedBy: person,
          updatedAt: now,
          dissolvedAt: null,
          revision: 1,
        }));
        await tx.lessons.addGroups(groups);
        await audited(tx, ctx, now, input.tenantId, op, input.classId, [input.strategy, String(groups.length)]);
        for (const g of groups)
          out.push(event(ctx, 'GroupFormed', g.id, g.tenantId, { tenantId: g.tenantId, classId: g.classId, groupId: g.id }));
        const events = await emit(tx, out);
        return ok({
          data: {
            classId: input.classId,
            seed,
            preview: false,
            proposal: proposal.map(proposalView),
            groups: groups.map(groupView),
            dissolved,
          },
          events,
        });
      });
    },
  );

  bus.handle(
    'class.update_group',
    async (
      input: {
        tenantId: string;
        classId: string;
        groupId: string;
        revision: number;
        name?: string;
        members?: string[];
        status?: 'dissolved';
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.update_group';
      return d.transact(person, async tx => {
        const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', true);
        if (!s.ok) return s;
        const g = await tx.lessons.group(input.groupId);
        if (!g || g.classId !== input.classId) return err(notFound('group', input.groupId));
        if (g.status === 'dissolved') return refuse(tx, ctx, input.tenantId, op, g.id, 'group_dissolved');
        if (g.revision !== input.revision) return err(stale(g.revision));
        let next: ClassGroup;
        if (input.status === 'dissolved')
          next = { ...g, status: 'dissolved', dissolvedAt: now, updatedBy: person, updatedAt: now, revision: g.revision + 1 };
        else {
          const members = input.members ?? g.members;
          if (input.members) {
            const [learners, active] = await Promise.all([learnersOf(tx, input.classId), activeGroups(tx, input.classId)]);
            const no = membersProblem(members, learners, active, g.id);
            if (no) return refuse(tx, ctx, input.tenantId, op, g.id, no);
          }
          const name = input.name === undefined ? g.name : cleanText(input.name) || null;
          if (name === g.name && members.length === g.members.length && members.every((m, i) => m === g.members[i]))
            return ok({ data: groupView(g), noop: true });
          next = { ...g, name, members: [...members], updatedBy: person, updatedAt: now, revision: g.revision + 1 };
        }
        if (!(await tx.lessons.saveGroup(next, g.revision))) return err(stale(g.revision));
        await audited(tx, ctx, now, g.tenantId, op, g.id, [next.status]);
        const type = next.status === 'dissolved' ? 'GroupDissolved' : 'GroupChanged';
        const events = await emit(tx, [event(ctx, type, g.id, g.tenantId, { tenantId: g.tenantId, classId: g.classId, groupId: g.id })]);
        return ok({ data: groupView(next), events });
      });
    },
  );

  // ── video links ────────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle(
    'class.attach_video_link',
    async (input: { tenantId: string; classId: string; url: string; title?: string; from?: string; to?: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.attach_video_link';
      return d.transact(person, async tx => {
        const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', true);
        if (!s.ok) return s;
        const address = videoAddress(input.url);
        if (!address) return refuse(tx, ctx, input.tenantId, op, input.classId, 'video_url');
        const startsAt = input.from !== undefined ? Date.parse(input.from) : null;
        const endsAt = input.to !== undefined ? Date.parse(input.to) : null;
        const span = meetingProblem(startsAt, endsAt);
        if (span) return refuse(tx, ctx, input.tenantId, op, input.classId, span);
        const v: VideoLink = {
          id: safeId('vl_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          url: address.url,
          provider: address.provider,
          title: input.title !== undefined ? cleanText(input.title) : null,
          startsAt,
          endsAt,
          status: 'active',
          addedBy: person,
          addedAt: now,
          removedAt: null,
        };
        if (startsAt === null && (await tx.lessons.videoLinks(input.classId, false)).some(x => x.startsAt === null))
          return refuse(tx, ctx, input.tenantId, op, input.classId, 'video_standing');
        await tx.lessons.addVideoLink(v);
        await audited(tx, ctx, now, v.tenantId, op, v.id, [v.classId, v.provider]);
        const events = await emit(tx, [
          event(ctx, 'VideoLinkAttached', v.id, v.tenantId, {
            tenantId: v.tenantId,
            classId: v.classId,
            linkId: v.id,
            provider: v.provider,
          }),
        ]);
        return ok({ data: linkView(v), events });
      });
    },
  );

  bus.handle('class.list_video_links', async (input: { tenantId: string; classId: string; removed?: boolean }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const s = await seat(tx, ctx, 'class.list_video_links', input.tenantId, input.classId, 'read');
      if (!s.ok) return s;
      const links = await tx.lessons.videoLinks(input.classId, input.removed === true);
      return ok({ data: { classId: input.classId, links: links.map(linkView) } });
    }),
  );

  bus.handle('class.remove_video_link', async (input: { tenantId: string; classId: string; linkId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const op = 'class.remove_video_link';
    return d.transact(person, async tx => {
      const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', true);
      if (!s.ok) return s;
      const v = await tx.lessons.videoLink(input.linkId);
      if (!v || v.classId !== input.classId) return err(notFound('video link', input.linkId));
      if (v.status === 'removed') return ok({ data: linkView(v), noop: true });
      await tx.lessons.removeVideoLink(v.id, now);
      const gone: VideoLink = { ...v, status: 'removed', removedAt: now };
      await audited(tx, ctx, now, v.tenantId, op, v.id, [v.classId]);
      const events = await emit(tx, [
        event(ctx, 'VideoLinkRemoved', v.id, v.tenantId, { tenantId: v.tenantId, classId: v.classId, linkId: v.id }),
      ]);
      return ok({ data: linkView(gone), events });
    });
  });

  // ── live lessons ───────────────────────────────────────────────────────────────────────────────────────────────────
  const sessionView = (s: LiveSession): Record<string, unknown> => ({
    sessionId: s.id,
    classId: s.classId,
    status: s.status,
    joinCode: s.joinCode,
    ...(s.videoLinkId !== null ? { videoLinkId: s.videoLinkId } : {}),
    startedAt: iso(s.startedAt),
    ...(s.endedAt !== null ? { endedAt: iso(s.endedAt) } : {}),
    version: s.version,
    maxDevices: MAX_LIVE_DEVICES,
  });

  /** a live session the person may see, and their seat in its class */
  const liveSeat = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    tenantId: string,
    sessionId: string,
    need: 'read' | 'run' | 'learn',
    write = false,
  ) => {
    const e = await enter(tx, ctx, op, tenantId);
    if (!e.ok) return e;
    const live = await tx.lessons.live(sessionId);
    if (!live || live.tenantId !== tenantId) {
      await denied(tx, ctx, tenantId, op, sessionId, 'not_found');
      return err(notFound('live session', sessionId));
    }
    const s = await seat(tx, ctx, op, tenantId, live.classId, need, write);
    return s.ok ? ok({ ...s.value, live }) : s;
  };

  const pollMs = (live: LiveSession, questions: readonly LiveQuestion[]): number =>
    live.status === 'ended' ? 0 : questions.some(q => q.state === 'open') ? LIVE_POLL_MS.open : LIVE_POLL_MS.idle;

  /** the board as this person reads it now (after a change: their own view of the new state) */
  const readBoard = async (tx: TenancyTx, s: Seat & { live: LiveSession }, person: string, since?: number) => {
    const live = (await tx.lessons.live(s.live.id)) ?? s.live;
    const questions = await tx.lessons.questions(live.id);
    if (since !== undefined && since === live.version)
      return {
        sessionId: live.id,
        classId: live.classId,
        status: live.status,
        version: live.version,
        unchanged: true,
        pollMs: pollMs(live, questions),
      };
    const current = [...questions].sort((a, b) => b.number - a.number)[0];
    const reader: BoardReader = s.staff ? { kind: 'staff' } : { kind: 'learner', id: person };
    const [participants, answers, tally, learners] = await Promise.all([
      tx.lessons.participants(live.id),
      tx.lessons.answers(live.id),
      current && (s.staff || current.state === 'revealed') ? tx.lessons.tally(current.id) : Promise.resolve(null),
      s.staff ? learnersOf(tx, live.classId) : Promise.resolve([]),
    ]);
    // a learner sees how many devices joined, not who
    const devices = s.staff
      ? participants
      : participants.map((p, i) => ({ ...p, learnerId: p.learnerId === person ? person : `#${String(i)}` }));
    return {
      ...board({ session: live, questions, participants: devices, answers, tally, reader, iso, learners }),
      maxDevices: MAX_LIVE_DEVICES,
      pollMs: pollMs(live, questions),
    };
  };

  bus.handle('class.start_live', async (input: { tenantId: string; classId: string; videoLinkId?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const op = 'class.start_live';
    return d.transact(person, async tx => {
      const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', true);
      if (!s.ok) return s;
      if (await tx.lessons.openLive(input.classId)) return refuse(tx, ctx, input.tenantId, op, input.classId, 'live_running');
      if (input.videoLinkId !== undefined) {
        const v = await tx.lessons.videoLink(input.videoLinkId);
        if (!v || v.classId !== input.classId || v.status !== 'active') return err(notFound('video link', input.videoLinkId));
      }
      const live: LiveSession = {
        id: safeId('lv_', d.newId()),
        tenantId: input.tenantId,
        classId: input.classId,
        joinCode: joinCode(d.random(4)),
        status: 'open',
        videoLinkId: input.videoLinkId ?? null,
        startedBy: person,
        startedAt: now,
        endedAt: null,
        version: 1,
      };
      await tx.lessons.startLive(live);
      await audited(tx, ctx, now, live.tenantId, op, live.id, [live.classId]);
      const events = await emit(tx, [
        event(ctx, 'LiveSessionStarted', live.id, live.tenantId, { tenantId: live.tenantId, classId: live.classId, sessionId: live.id }),
      ]);
      return ok({ data: sessionView(live), events });
    });
  });

  bus.handle('class.get_join_info', async (input: { tenantId: string; classId?: string; code?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'class.get_join_info';
      const e = await enter(tx, ctx, op, input.tenantId);
      if (!e.ok) return e;
      if ((input.classId === undefined) === (input.code === undefined))
        return err(new NoemaError('input.invalid', 'give the class or the join code', { params: { path: '/classId' } }));
      let live: LiveSession | null;
      if (input.classId !== undefined) {
        const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'read');
        if (!s.ok) return s;
        live = await tx.lessons.openLive(input.classId);
      } else live = await tx.lessons.liveByCode(input.tenantId, input.code ?? '');
      if (!live) return ok({ data: { live: false } });
      const s = await seat(tx, ctx, op, input.tenantId, live.classId, 'read');
      if (!s.ok) return s;
      const [participants, links] = await Promise.all([tx.lessons.participants(live.id), tx.lessons.videoLinks(live.classId, false)]);
      const video = live.videoLinkId !== null ? links.find(v => v.id === live.videoLinkId) : links.find(v => v.startsAt === null);
      return ok({
        data: {
          live: true,
          sessionId: live.id,
          classId: live.classId,
          classTitle: s.value.space.title,
          joinCode: live.joinCode,
          devices: participants.length,
          maxDevices: MAX_LIVE_DEVICES,
          joined: participants.some(p => p.learnerId === ctx.principal.id),
          ...(video ? { video: linkView(video) } : {}),
        },
      });
    }),
  );

  bus.handle('class.join_live', async (input: { tenantId: string; sessionId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const op = 'class.join_live';
    return d.transact(person, async tx => {
      const s = await liveSeat(tx, ctx, op, input.tenantId, input.sessionId, 'learn', true);
      if (!s.ok) return s;
      const live = s.value.live;
      if (live.status !== 'open') return refuse(tx, ctx, input.tenantId, op, live.id, 'live_ended');
      const joined = await tx.lessons.participants(live.id);
      if (joined.some(p => p.learnerId === person)) return ok({ data: await readBoard(tx, s.value, person), noop: true });
      if (joined.length >= MAX_LIVE_DEVICES) return refuse(tx, ctx, input.tenantId, op, live.id, 'live_full');
      await tx.lessons.join({ sessionId: live.id, tenantId: live.tenantId, classId: live.classId, learnerId: person, joinedAt: now });
      await audited(tx, ctx, now, live.tenantId, op, live.id);
      const events = await emit(tx, [
        event(ctx, 'LiveDeviceJoined', live.id, live.tenantId, { tenantId: live.tenantId, classId: live.classId, sessionId: live.id }),
      ]);
      return ok({ data: await readBoard(tx, s.value, person), events });
    });
  });

  bus.handle(
    'class.push_question',
    async (
      input: {
        tenantId: string;
        sessionId: string;
        kind: LiveQuestionKind;
        prompt: string;
        options?: string[];
        correct?: number;
        tolerance?: number;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.push_question';
      return d.transact(person, async tx => {
        const s = await liveSeat(tx, ctx, op, input.tenantId, input.sessionId, 'run', true);
        if (!s.ok) return s;
        const live = s.value.live;
        if (live.status !== 'open') return refuse(tx, ctx, input.tenantId, op, live.id, 'live_ended');
        const no = questionProblem(input);
        if (no) return refuse(tx, ctx, input.tenantId, op, live.id, no);
        const questions = await tx.lessons.questions(live.id);
        if (questions.length >= L.maxQuestions) return refuse(tx, ctx, input.tenantId, op, live.id, 'too_many_questions');
        const out: CloudEvent[] = [];
        // the next question closes the open one
        for (const q of questions.filter(x => x.state === 'open')) {
          await tx.lessons.setQuestionState(q.id, 'closed', now);
          out.push(
            event(ctx, 'LiveQuestionClosed', q.id, q.tenantId, {
              tenantId: q.tenantId,
              sessionId: live.id,
              questionId: q.id,
              state: 'closed',
            }),
          );
        }
        const q: LiveQuestion = {
          id: safeId('lq_', d.newId()),
          tenantId: live.tenantId,
          classId: live.classId,
          sessionId: live.id,
          number: Math.max(0, ...questions.map(x => x.number)) + 1,
          kind: input.kind,
          prompt: input.prompt.trim(),
          options: (input.options ?? []).map(o => o.trim()),
          correct: input.correct === undefined ? null : input.kind === 'choice' ? String(input.correct) : numberText(input.correct),
          tolerance: input.tolerance ?? null,
          state: 'open',
          askedBy: person,
          askedAt: now,
          closedAt: null,
        };
        await tx.lessons.addQuestion(q);
        await audited(tx, ctx, now, q.tenantId, op, q.id, [live.id, q.kind]);
        out.push(event(ctx, 'LiveQuestionPushed', q.id, q.tenantId, { tenantId: q.tenantId, sessionId: live.id, questionId: q.id }));
        const events = await emit(tx, out);
        return ok({ data: await readBoard(tx, s.value, person), events });
      });
    },
  );

  bus.handle(
    'class.close_question',
    async (input: { tenantId: string; sessionId: string; questionId: string; state: 'closed' | 'revealed' }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.close_question';
      return d.transact(person, async tx => {
        const s = await liveSeat(tx, ctx, op, input.tenantId, input.sessionId, 'run', true);
        if (!s.ok) return s;
        const q = await tx.lessons.question(input.questionId);
        if (!q || q.sessionId !== input.sessionId) return err(notFound('question', input.questionId));
        if (q.state === input.state || (q.state === 'revealed' && input.state === 'closed'))
          return ok({ data: await readBoard(tx, s.value, person), noop: true });
        if (!mayMove(q.state, input.state)) return refuse(tx, ctx, input.tenantId, op, q.id, 'question_closed');
        await tx.lessons.setQuestionState(q.id, input.state, now);
        await audited(tx, ctx, now, q.tenantId, op, q.id, [input.state]);
        const events = await emit(tx, [
          event(ctx, 'LiveQuestionClosed', q.id, q.tenantId, {
            tenantId: q.tenantId,
            sessionId: q.sessionId,
            questionId: q.id,
            state: input.state,
          }),
        ]);
        return ok({ data: await readBoard(tx, s.value, person), events });
      });
    },
  );

  bus.handle(
    'class.submit_live_answer',
    async (input: { tenantId: string; sessionId: string; questionId: string; answer: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.submit_live_answer';
      return d.transact(person, async tx => {
        const s = await liveSeat(tx, ctx, op, input.tenantId, input.sessionId, 'learn', true);
        if (!s.ok) return s;
        const q = await tx.lessons.question(input.questionId);
        if (!q || q.sessionId !== input.sessionId) return err(notFound('question', input.questionId));
        if (s.value.live.status !== 'open') return refuse(tx, ctx, input.tenantId, op, q.id, 'live_ended');
        if (q.state !== 'open') return refuse(tx, ctx, input.tenantId, op, q.id, 'question_closed');
        if (!(await tx.lessons.participants(q.sessionId)).some(p => p.learnerId === person))
          return refuse(tx, ctx, input.tenantId, op, q.id, 'live_not_joined');
        const answer = canonicalAnswer(q, input.answer);
        if (answer === null) return refuse(tx, ctx, input.tenantId, op, q.id, 'answer_kind');
        await tx.lessons.answer({
          questionId: q.id,
          sessionId: q.sessionId,
          tenantId: q.tenantId,
          classId: q.classId,
          learnerId: person,
          answer,
          answeredAt: now,
        });
        const events = await emit(tx, [
          event(ctx, 'LiveAnswerSubmitted', q.id, q.tenantId, { tenantId: q.tenantId, sessionId: q.sessionId, questionId: q.id }),
        ]);
        return ok({ data: await readBoard(tx, s.value, person), events });
      });
    },
  );

  bus.handle('class.get_live_board', async (input: { tenantId: string; sessionId: string; since?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const s = await liveSeat(tx, ctx, 'class.get_live_board', input.tenantId, input.sessionId, 'read');
      if (!s.ok) return s;
      return ok({ data: await readBoard(tx, s.value, ctx.principal.id, input.since) });
    }),
  );

  bus.handle('class.end_live', async (input: { tenantId: string; sessionId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const op = 'class.end_live';
    return d.transact(person, async tx => {
      const s = await liveSeat(tx, ctx, op, input.tenantId, input.sessionId, 'run', true);
      if (!s.ok) return s;
      const live = s.value.live;
      if (live.status === 'ended') return ok({ data: await readBoard(tx, s.value, person), noop: true });
      await tx.lessons.endLive(live.id, now);
      await audited(tx, ctx, now, live.tenantId, op, live.id, [live.classId]);
      const events = await emit(tx, [
        event(ctx, 'LiveSessionEnded', live.id, live.tenantId, { tenantId: live.tenantId, classId: live.classId, sessionId: live.id }),
      ]);
      return ok({ data: await readBoard(tx, s.value, person), events });
    });
  });

  // ── attendance ─────────────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * The lesson a call names: by its id (of this class), or by when it starts (its sheet is opened when `open`). Null:
   * not found; a rule: a time that cannot be a lesson's.
   */
  const lessonOf = async (
    tx: TenancyTx,
    person: string,
    input: { tenantId: string; classId: string; lessonId?: string; startsAt?: string; title?: string; lateAfterMinutes?: number },
    open: boolean,
  ): Promise<{ lesson: AttendanceLesson; opened: boolean } | LessonRule | null> => {
    if (input.lessonId !== undefined) {
      const l = await tx.lessons.lesson(input.lessonId);
      return l && l.classId === input.classId ? { lesson: l, opened: false } : null;
    }
    if (input.startsAt === undefined) return null;
    const at = Date.parse(input.startsAt);
    const now = d.now();
    if (!Number.isFinite(at) || Math.abs(at - now) > 400 * DAY) return 'lesson_time';
    const there = await tx.lessons.lessonAt(input.classId, at);
    if (there) return { lesson: there, opened: false };
    if (!open) return null;
    const l: AttendanceLesson = {
      id: safeId('al_', d.newId()),
      tenantId: input.tenantId,
      classId: input.classId,
      startsAt: at,
      title: input.title !== undefined ? cleanText(input.title) : null,
      lateAfterMinutes: input.lateAfterMinutes ?? L.lateAfterMinutes,
      checkInUntil: null,
      qrSecret: hex(d.random(32)),
      openedBy: person,
      openedAt: now,
      revision: 1,
    };
    await tx.lessons.openLesson(l);
    return { lesson: l, opened: true };
  };

  /** one lesson's sheet: every current learner of the class (as the person may see them) with their mark or none */
  const sheet = async (tx: TenancyTx, l: AttendanceLesson, staff: boolean, only: string | null) => {
    const [records, excuses] = await Promise.all([
      tx.lessons.records(l.classId, l.startsAt, l.startsAt + 1, only),
      tx.lessons.excuses(l.classId, l.startsAt, l.startsAt + 1, only),
    ]);
    const learners = staff ? await learnersOf(tx, l.classId) : only ? [only] : [];
    const ids = [...new Set([...learners, ...records.map(r => r.learnerId)])].sort();
    const marks = ids.map(id => {
      const r = records.find(x => x.learnerId === id && x.lessonId === l.id);
      return r ? markView(r, excuses) : { learnerId: id, lessonId: l.id, lessonAt: iso(l.startsAt), status: 'unmarked' };
    });
    const statuses = records.filter(r => r.lessonId === l.id).map(r => statusOf(r, excuses));
    return { marks, summary: summarise(statuses), excuses };
  };

  bus.handle(
    'class.record_attendance',
    async (
      input: {
        tenantId: string;
        classId: string;
        lessonId?: string;
        startsAt?: string;
        title?: string;
        lateAfterMinutes?: number;
        marks: { learnerId: string; mark: AttendanceMark; minutesLate?: number; note?: string }[];
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.record_attendance';
      return d.transact(person, async tx => {
        const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', true);
        if (!s.ok) return s;
        const learners = new Set(await learnersOf(tx, input.classId));
        const bad = input.marks.find(m => !learners.has(m.learnerId));
        if (bad) return refuse(tx, ctx, input.tenantId, op, input.classId, 'mark_learner', { learnerId: bad.learnerId });
        if (new Set(input.marks.map(m => m.learnerId)).size !== input.marks.length)
          return refuse(tx, ctx, input.tenantId, op, input.classId, 'mark_learner');
        const found = await lessonOf(tx, person, input, true);
        if (found === null) return err(notFound('lesson', input.lessonId));
        if (typeof found === 'string') return refuse(tx, ctx, input.tenantId, op, input.classId, found);
        const l = found.lesson;
        for (const m of input.marks)
          await tx.lessons.mark({
            lessonId: l.id,
            tenantId: l.tenantId,
            classId: l.classId,
            learnerId: m.learnerId,
            mark: m.mark,
            minutesLate: m.mark === 'late' ? (m.minutesLate ?? null) : null,
            note: m.note !== undefined ? cleanText(m.note) : null,
            source: 'teacher',
            markedBy: person,
            markedAt: now,
          });
        const out = await sheet(tx, l, true, null);
        if (!input.marks.length && !found.opened)
          return ok({ data: { lesson: lessonView(l), marks: out.marks, summary: out.summary }, noop: true });
        await audited(tx, ctx, now, l.tenantId, op, l.id, [l.classId, String(input.marks.length)]);
        const events = await emit(tx, [
          event(ctx, 'AttendanceRecorded', l.id, l.tenantId, {
            tenantId: l.tenantId,
            classId: l.classId,
            lessonId: l.id,
            learners: input.marks.length,
            source: 'teacher',
          }),
        ]);
        return ok({ data: { lesson: lessonView(l), marks: out.marks, summary: out.summary }, events });
      });
    },
  );

  const codeView = async (l: AttendanceLesson, now: number) => {
    const window = qrWindow(now);
    const code = await qrCode(d.hmac, l, window);
    return { code, payload: `noema-checkin:${l.tenantId}:${l.classId}:${l.id}:${code}`, changesAt: iso((window + 1) * QR_WINDOW_MS) };
  };

  bus.handle(
    'class.open_check_in',
    async (
      input: {
        tenantId: string;
        classId: string;
        lessonId?: string;
        startsAt?: string;
        minutes: number;
        title?: string;
        lateAfterMinutes?: number;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.open_check_in';
      return d.transact(person, async tx => {
        const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run', true);
        if (!s.ok) return s;
        if (input.minutes > L.maxCheckInMinutes) return refuse(tx, ctx, input.tenantId, op, input.classId, 'check_in_minutes');
        const found = await lessonOf(tx, person, input, true);
        if (found === null) return err(notFound('lesson', input.lessonId));
        if (typeof found === 'string') return refuse(tx, ctx, input.tenantId, op, input.classId, found);
        const l = found.lesson;
        const next: AttendanceLesson = {
          ...l,
          checkInUntil: input.minutes > 0 ? now + input.minutes * 60_000 : null,
          revision: l.revision + 1,
        };
        if (!(await tx.lessons.saveLesson(next, l.revision))) return err(stale(l.revision));
        await audited(tx, ctx, now, l.tenantId, op, l.id, [String(input.minutes)]);
        const events = await emit(tx, [
          event(ctx, 'CheckInOpened', l.id, l.tenantId, {
            tenantId: l.tenantId,
            classId: l.classId,
            lessonId: l.id,
            minutes: input.minutes,
          }),
        ]);
        return ok({ data: { lesson: lessonView(next), ...(next.checkInUntil !== null ? await codeView(next, now) : {}) }, events });
      });
    },
  );

  bus.handle('class.get_check_in_code', async (input: { tenantId: string; classId: string; lessonId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const s = await seat(tx, ctx, 'class.get_check_in_code', input.tenantId, input.classId, 'run');
      if (!s.ok) return s;
      const l = await tx.lessons.lesson(input.lessonId);
      if (!l || l.classId !== input.classId) return err(notFound('lesson', input.lessonId));
      const now = d.now();
      const open = checkInOpen(l, now);
      return ok({
        data: {
          lessonId: l.id,
          open,
          ...(open ? await codeView(l, now) : {}),
          ...(l.checkInUntil !== null ? { checkInUntil: iso(l.checkInUntil) } : {}),
        },
      });
    }),
  );

  bus.handle('class.check_in_qr', async (input: { tenantId: string; classId: string; lessonId: string; code: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const op = 'class.check_in_qr';
    return d.transact(person, async tx => {
      const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'learn', true);
      if (!s.ok) return s;
      const l = await tx.lessons.lesson(input.lessonId);
      if (!l || l.classId !== input.classId) return err(notFound('lesson', input.lessonId));
      if (!checkInOpen(l, now)) return refuse(tx, ctx, input.tenantId, op, l.id, 'check_in_closed');
      if (!(await qrAccepts(d.hmac, l, input.code, now))) return refuse(tx, ctx, input.tenantId, op, l.id, 'qr_code');
      const [mine, excuses] = await Promise.all([
        tx.lessons.records(l.classId, l.startsAt, l.startsAt + 1, person),
        tx.lessons.excuses(l.classId, l.startsAt, l.startsAt + 1, person),
      ]);
      const had = mine.find(r => r.lessonId === l.id);
      // never over a teacher's present or late, and once is enough
      if (had && had.mark !== 'absent') return ok({ data: markView(had, excuses), noop: true });
      const m = checkInMark(l, now);
      const r: AttendanceRecord = {
        lessonId: l.id,
        tenantId: l.tenantId,
        classId: l.classId,
        learnerId: person,
        lessonAt: l.startsAt,
        mark: m.mark,
        minutesLate: m.minutesLate,
        note: null,
        source: 'qr',
        markedBy: person,
        markedAt: now,
      };
      await tx.lessons.mark(r);
      await audited(tx, ctx, now, l.tenantId, op, l.id, [m.mark]);
      const events = await emit(tx, [
        event(ctx, 'AttendanceRecorded', l.id, l.tenantId, {
          tenantId: l.tenantId,
          classId: l.classId,
          lessonId: l.id,
          learners: 1,
          source: 'qr',
        }),
      ]);
      return ok({ data: markView(r, excuses), events });
    });
  });

  /** whether the person is a guardian of the learner in the tenant */
  const guardianOf = async (tx: TenancyTx, tenantId: string, person: string, learnerId: string): Promise<boolean> =>
    (await tx.access.relations(tenantId)).some(r => r.subjectId === person && r.relation === 'guardian_of' && r.objectId === learnerId);

  bus.handle(
    'class.excuse_absence',
    async (
      input: { tenantId: string; classId: string; learnerId: string; from: string; to: string; kind: ExcuseKind; note?: string },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const now = d.now();
      const op = 'class.excuse_absence';
      return d.transact(person, async tx => {
        const e = await enter(tx, ctx, op, input.tenantId);
        if (!e.ok) return e;
        if (!(await guardianOf(tx, input.tenantId, person, input.learnerId))) {
          // not a guardian: a teacher of the class or a manager
          const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'run');
          if (!s.ok) return s;
        }
        if (!(await tx.classroom.writable(input.tenantId))) return refuse(tx, ctx, input.tenantId, op, input.classId, 'erasing');
        const from = Date.parse(input.from);
        const to = Date.parse(input.to);
        const span = excuseSpanProblem(from, to);
        if (span) return refuse(tx, ctx, input.tenantId, op, input.classId, span);
        const x: AbsenceExcuse = {
          id: safeId('ax_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          learnerId: input.learnerId,
          from,
          to,
          kind: input.kind,
          note: input.note !== undefined ? cleanText(input.note) : null,
          givenBy: person,
          givenAt: now,
        };
        await tx.lessons.addExcuses([x]);
        const excused = (await tx.lessons.records(input.classId, from, to, input.learnerId)).filter(r => r.mark === 'absent').length;
        await audited(tx, ctx, now, x.tenantId, op, x.id, [x.classId, x.kind]);
        const events = await emit(tx, [
          event(ctx, 'AbsenceExcused', x.id, x.tenantId, {
            tenantId: x.tenantId,
            classId: x.classId,
            learnerId: x.learnerId,
            excuseId: x.id,
          }),
        ]);
        return ok({ data: { excuse: excuseView(x), excused }, events });
      });
    },
  );

  bus.handle(
    'class.get_attendance',
    async (input: { tenantId: string; classId: string; lessonId?: string; learnerId?: string; from?: string; to?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const op = 'class.get_attendance';
        const person = ctx.principal.id;
        const e = await enter(tx, ctx, op, input.tenantId);
        if (!e.ok) return e;
        // who reads: staff (everyone's), a learner (their own), a guardian (their child's)
        let only: string | null;
        let staff = false;
        const space = await tx.classroom.space(input.classId);
        if (space && space.tenantId === input.tenantId) {
          const s = await seat(tx, ctx, op, input.tenantId, input.classId, 'read');
          if (!s.ok) return s;
          staff = s.value.staff;
          only = staff ? (input.learnerId ?? null) : input.learnerId !== undefined && input.learnerId !== person ? null : person;
          if (!staff && only === null) {
            if (!(input.learnerId && (await guardianOf(tx, input.tenantId, person, input.learnerId))))
              return err(notFound('learner', input.learnerId));
            only = input.learnerId;
          }
        } else if (input.learnerId !== undefined && (await guardianOf(tx, input.tenantId, person, input.learnerId))) only = input.learnerId;
        else {
          await denied(tx, ctx, input.tenantId, op, input.classId, 'not_found');
          return err(notFound('class', input.classId));
        }
        if (input.lessonId !== undefined) {
          const l = await tx.lessons.lesson(input.lessonId);
          if (!l || l.classId !== input.classId) {
            // a guardian reads their child's mark of the lesson without the class's lessons
            const rs = (await tx.lessons.records(input.classId, 0, Number.MAX_SAFE_INTEGER, only)).filter(
              r => r.lessonId === input.lessonId,
            );
            if (!rs.length || staff) return err(notFound('lesson', input.lessonId));
            const xs = await tx.lessons.excuses(input.classId, rs[0]?.lessonAt ?? 0, (rs[0]?.lessonAt ?? 0) + 1, only);
            return ok({
              data: { classId: input.classId, marks: rs.map(r => markView(r, xs)), summary: summarise(rs.map(r => statusOf(r, xs))) },
            });
          }
          const out = await sheet(tx, l, staff, only);
          return ok({
            data: {
              classId: input.classId,
              lesson: lessonView(l),
              marks: out.marks,
              summary: out.summary,
              excuses: out.excuses.map(excuseView),
            },
          });
        }
        const to = input.to !== undefined ? Date.parse(input.to) : d.now() + DAY;
        const from = input.from !== undefined ? Date.parse(input.from) : to - 31 * DAY;
        if (!(Number.isFinite(from) && Number.isFinite(to)) || to <= from || to - from > 400 * DAY) return err(lessonRule('lesson_time'));
        const [lessons, records, excuses] = await Promise.all([
          space ? tx.lessons.lessons(input.classId, from, to) : Promise.resolve([]),
          tx.lessons.records(input.classId, from, to, only),
          tx.lessons.excuses(input.classId, from, to, only),
        ]);
        const shown = lessons.slice(-L.maxLessons);
        const learners = [
          ...new Set([
            ...(staff && only === null ? await learnersOf(tx, input.classId) : []),
            ...records.map(r => r.learnerId),
            ...(only ? [only] : []),
          ]),
        ].sort();
        return ok({
          data: {
            classId: input.classId,
            from: iso(from),
            to: iso(to),
            lessons: shown.map(lessonView),
            marks: records.map(r => markView(r, excuses)),
            learners: learners.map(id => ({
              learnerId: id,
              summary: summarise(records.filter(r => r.learnerId === id).map(r => statusOf(r, excuses))),
            })),
            summary: summarise(records.map(r => statusOf(r, excuses))),
            excuses: excuses.map(excuseView),
          },
        });
      }),
  );
}
