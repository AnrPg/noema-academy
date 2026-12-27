/**
 * Office hours on the operation bus (plan S1-OFF, docs/adr/088): comm.publish_office_hours, get_office_hours,
 * find_slots (the week grid), book_slot, cancel_slot, reschedule_slot and list_bookings; and `officeBookingsOf`, the
 * use case L4-ICS calls to put a person's bookings into their calendar feed. Every call runs as the signed-in person in
 * one unit of work, so row-level security applies and a change commits with its event (ADR 013) and its notifications.
 *
 *  · The tenant's switch `office` (docs/adr/016): off, every one of these is refused with the reason switched_off; the
 *    data stays and no reminder goes.
 *  · The school's calendar holds (S1-HIER, ../domain/office.ts): no slot on holidays, on days that are not school days, or
 *    outside the terms; a staff member's private lessons (T1-TUT) take the slots they overlap.
 *  · Who may book whom follows the rules of the school's conversations (TH1-COMM: ../domain/messaging.ts ruleInForce,
 *    with the booking as an answer to the staff member's offer): what may not be written may not be booked. A guardian
 *    books for a ward of theirs; a booking of a learner under 18 is read by their guardians unless they opted out.
 *  · Each side is told through the notifications of TH1-NOT (kinds office.booked, office.cancelled; the worker's
 *    office.reminder the day before). A refusal is input.constraint with params.rule (OFFICE_RULES; words
 *    inst.comm.office.problem.<rule>, i18n/inst-comm), audited with its rule.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { defaultMessagingRules, type PairFacts } from '../../../contracts/messaging.ts';
import {
  OFFICE_LIMITS as L,
  type OfficeBooking,
  type OfficeException,
  type OfficeHours,
  type OfficePlace,
  type OfficeRule,
  type OfficeWindow,
} from '../../../contracts/office.ts';
import { defaultOrgSettings } from '../../../contracts/org.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { videoAddress } from '../../classroom/domain/live.ts';
import { isTimeZone } from '../../tutoring/domain/zone.ts';
import { minorOfPair, ruleInForce } from '../domain/messaging.ts';
import {
  calendarFacts,
  clashes,
  exceptionsProblem,
  localDate,
  slotAt,
  slotsOfDates,
  slotState,
  stateRule,
  takenIn,
  weekOf,
  windowsProblem,
  type CalendarFacts,
} from '../domain/office.ts';
import { tell } from './notify.ts';

export interface OfficeDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const DAY = 86_400_000;
const STAFF_ROLES = ['owner', 'admin', 'staff', 'teacher'];
const MANAGERS = ['owner', 'admin'];
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '').padEnd(6, '0')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
export const officeRule = (r: OfficeRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });
const invalid = (field: string, why: string): NoemaError => new NoemaError('input.invalid', why, { params: { field } });
const forbidden = (op: string, reason: string): NoemaError =>
  new NoemaError('auth.forbidden', `${op} refused (${reason})`, { params: { action: op, reason } });

/** a change the store refused after another went in: the unit of work is undone, the answer stays */
class Undo extends Error {
  readonly answer: Result<never>;
  constructor(answer: Result<never>) {
    super('undone');
    this.answer = answer;
  }
}

/**
 * The bookings of office hours a person is in (as the staff member, the one who comes, or the one who booked) that
 * overlap [from, to), as the person asking may read them: the extension point of L4-ICS (a person's calendar feed).
 */
export const officeBookingsOf = (
  tx: TenancyTx,
  tenantId: string,
  personId: string,
  from: number,
  to: number,
): Promise<readonly OfficeBooking[]> => tx.office.bookings(tenantId, { from, to, personId });

/** The calendar that holds for a person's office hours: their unit's (the root's when none) and every unit's above it. */
async function calendarOf(tx: TenancyTx, tenantId: string, unitId: string | null): Promise<CalendarFacts> {
  const unit = unitId ?? (await tx.school.units(tenantId, { archived: false })).find(u => u.parentId === null)?.id ?? null;
  if (!unit) return calendarFacts([]);
  const steps = await tx.school.ancestors(tenantId, unit);
  const cals = await tx.school.calendars(
    tenantId,
    steps.map(s => s.unitId),
  );
  const depth = new Map(steps.map(s => [s.unitId, s.depth]));
  return calendarFacts([...cals].sort((a, b) => (depth.get(a.calendar.unitId) ?? 0) - (depth.get(b.calendar.unitId) ?? 0)));
}

export function handleOfficeOperations(bus: OperationBus, d: OfficeDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/comm',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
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
    r: OfficeRule,
    extra = {},
  ) => {
    await denied(tx, ctx, tenantId, op, target, r);
    return err(officeRule(r, extra));
  };

  /** the caller belongs to the tenant (else not found), the switch is on (else switched_off), a writer is not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<readonly string[]>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'office'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) return refuse(tx, ctx, tenantId, op, null, 'erasing');
    return ok(member.value.membership?.roles ?? []);
  };
  const settingsOf = async (tx: TenancyTx, tenantId: string) => {
    const [s, tenant] = await Promise.all([tx.org.settings(tenantId), tx.tenancy.getTenant(tenantId)]);
    return s ?? defaultOrgSettings(tenantId, tenant?.country ?? '');
  };

  /** a place as shown: the room's name; the call's address only to the staff member and to those who booked it */
  const placeView = async (tx: TenancyTx, tenantId: string, p: OfficePlace, withUrl: boolean): Promise<Record<string, unknown>> => {
    if (p.kind === 'room' && p.resourceId) {
      const room = await tx.school.resource(tenantId, p.resourceId);
      return { kind: 'room', resourceId: p.resourceId, ...(room ? { roomName: room.name } : {}) };
    }
    return { kind: p.kind, ...(withUrl && p.url ? { url: p.url } : {}) };
  };
  const hoursView = async (tx: TenancyTx, h: OfficeHours, me: string): Promise<Record<string, unknown>> => {
    const windows = [];
    for (const w of h.windows)
      windows.push({
        day: w.day,
        start: w.start,
        end: w.end,
        slotMinutes: w.slotMinutes,
        capacity: w.capacity,
        place: await placeView(tx, h.tenantId, w.place, me === h.staffId),
      });
    return {
      tenantId: h.tenantId,
      staffId: h.staffId,
      ...(h.unitId !== null ? { unitId: h.unitId } : {}),
      timeZone: h.timeZone,
      windows,
      exceptions: h.exceptions.map(x => ({ on: x.on, ...(x.start !== null && x.end !== null ? { start: x.start, end: x.end } : {}) })),
      noticeHours: h.noticeHours,
      horizonDays: h.horizonDays,
      publishedAt: iso(h.publishedAt),
      revision: h.revision,
    };
  };
  const bookingView = async (tx: TenancyTx, b: OfficeBooking, me: string): Promise<Record<string, unknown>> => ({
    id: b.id,
    tenantId: b.tenantId,
    staffId: b.staffId,
    attendeeId: b.attendeeId,
    bookedBy: b.bookedBy,
    watching: ![b.staffId, b.attendeeId, b.bookedBy].includes(me),
    startsAt: iso(b.startsAt),
    endsAt: iso(b.endsAt),
    capacity: b.capacity,
    place: await placeView(tx, b.tenantId, b.place, true),
    ...(b.note ? { note: b.note } : {}),
    status: b.status,
    bookedAt: iso(b.bookedAt),
    ...(b.cancelledBy !== null ? { cancelledBy: b.cancelledBy } : {}),
    ...(b.cancelledAt !== null ? { cancelledAt: iso(b.cancelledAt) } : {}),
    ...(b.cause !== null ? { cause: b.cause } : {}),
    ...(b.reason ? { reason: b.reason } : {}),
    ...(b.rescheduledFrom !== null ? { rescheduledFrom: b.rescheduledFrom } : {}),
    ...(b.rescheduledTo !== null ? { rescheduledTo: b.rescheduledTo } : {}),
  });
  /**
   * When the staff member is busy: their private lessons (T1-TUT) and the class meetings the school's timetable gives them
   * (D1-SYL, review S2-17), so nobody books an office hour while they teach.
   */
  const busyOf = async (tx: TenancyTx, tenantId: string, staffId: string, from: number, to: number) => {
    const [lessons, meetings] = await Promise.all([
      tx.tutoring.busy(tenantId, staffId, from, to),
      tx.schedule.meetings(tenantId, { teacherId: staffId }, from, to),
    ]);
    return [...lessons, ...meetings.map(m => ({ startsAt: m.startsAt, endsAt: m.endsAt }))];
  };
  /** the slot of a staff member's office hours at [startsAt, endsAt), how many it holds, and the state for the person */
  const slotFor = async (tx: TenancyTx, h: OfficeHours, startsAt: number, endsAt: number, leaving: OfficeBooking | null) => {
    const cal = await calendarOf(tx, h.tenantId, h.unitId);
    const s = slotAt(h, cal, startsAt, endsAt);
    if (!s) return null;
    const loads = await tx.office.load(h.tenantId, h.staffId, s.startsAt, s.endsAt);
    const lessons = await busyOf(tx, h.tenantId, h.staffId, s.startsAt, s.endsAt);
    const taken = takenIn(loads, s) - (leaving && leaving.startsAt < s.endsAt && leaving.endsAt > s.startsAt ? 1 : 0);
    const state = clashes(lessons, s) ? 'full' : slotState(s, h, taken, false, d.now());
    return { slot: s, taken, state };
  };

  // ── office hours ───────────────────────────────────────────────────────────────────────────────────────────────────
  bus.handle(
    'comm.publish_office_hours',
    async (
      input: {
        tenantId: string;
        unitId?: string;
        timeZone?: string;
        windows: {
          day: number;
          start: string;
          end: string;
          slotMinutes: number;
          capacity?: number;
          place: { kind: 'room' | 'video'; resourceId?: string; url?: string };
        }[];
        exceptions?: { on: string; start?: string; end?: string }[];
        noticeHours?: number;
        horizonDays?: number;
        revision?: number;
      },
      ctx,
    ) => {
      const me = ctx.principal.id;
      const op = 'comm.publish_office_hours';
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (!g.value.some(r => STAFF_ROLES.includes(r))) return refuse(tx, ctx, input.tenantId, op, null, 'not_staff');
        const was = await tx.office.officeHours(input.tenantId, me);
        if (was && input.revision === undefined) return err(invalid('revision', 'a change names the revision it was read at'));
        if (was && input.revision !== was.revision) return err(stale(was.revision));
        const timeZone = input.timeZone ?? was?.timeZone ?? (await settingsOf(tx, input.tenantId)).timeZone;
        if (!isTimeZone(timeZone)) return refuse(tx, ctx, input.tenantId, op, null, 'time_zone');
        const unitId = input.unitId ?? was?.unitId ?? null;
        if (unitId !== null) {
          const u = await tx.school.unit(input.tenantId, unitId);
          if (!u || u.status !== 'active') return refuse(tx, ctx, input.tenantId, op, unitId, 'unit_unknown');
        }
        const windows: OfficeWindow[] = [];
        for (const w of input.windows) {
          let place: OfficePlace;
          if (w.place.kind === 'room') {
            const room = w.place.resourceId ? await tx.school.resource(input.tenantId, w.place.resourceId) : null;
            if (!room) return refuse(tx, ctx, input.tenantId, op, w.place.resourceId ?? null, 'place_room');
            place = { kind: 'room', resourceId: room.id, url: null };
          } else {
            const address = w.place.url ? videoAddress(w.place.url) : null;
            if (!address) return refuse(tx, ctx, input.tenantId, op, null, 'place_video');
            place = { kind: 'video', resourceId: null, url: address.url };
          }
          windows.push({ day: w.day, start: w.start, end: w.end, slotMinutes: w.slotMinutes, capacity: w.capacity ?? 1, place });
        }
        const exceptions: OfficeException[] = (input.exceptions ?? was?.exceptions ?? []).map(x => ({
          on: x.on,
          start: x.start ?? null,
          end: x.end ?? null,
        }));
        const problem = windowsProblem(windows) ?? exceptionsProblem(exceptions);
        if (problem) return refuse(tx, ctx, input.tenantId, op, null, problem);
        const at = d.now();
        const h: OfficeHours = {
          tenantId: input.tenantId,
          staffId: me,
          unitId,
          timeZone,
          windows,
          exceptions,
          noticeHours: input.noticeHours ?? was?.noticeHours ?? 0,
          horizonDays: input.horizonDays ?? was?.horizonDays ?? 60,
          publishedAt: at,
          revision: (was?.revision ?? 0) + 1,
        };
        if (!(await tx.office.saveOfficeHours(h, was?.revision ?? 0))) {
          const now = await tx.office.officeHours(input.tenantId, me);
          return err(stale(now?.revision ?? 0));
        }
        await audited(tx, ctx, at, input.tenantId, op, me);
        const events = [
          event(ctx, 'noema.comm.OfficeHoursPublished.v1', me, input.tenantId, {
            tenantId: input.tenantId,
            staffId: me,
            windows: windows.length,
            revision: h.revision,
          }),
        ];
        // a booking whose slot is gone (a window changed, a day taken off) is cancelled, and its people told
        const cal = await calendarOf(tx, input.tenantId, unitId);
        const ahead = await tx.office.bookings(input.tenantId, { from: at, to: at + (L.maxHorizonDays + 2) * DAY, staffId: me });
        const withdrawn: string[] = [];
        for (const b of ahead) {
          if (b.staffId !== me || b.startsAt <= at || slotAt(h, cal, b.startsAt, b.endsAt)) continue;
          const gone = await tx.office.cancel(input.tenantId, b.id, { at, cause: 'withdrawn', reason: '', rescheduledTo: null });
          if (!gone) continue;
          withdrawn.push(b.id);
          await tell(tx, {
            tenantId: input.tenantId,
            kind: 'office.cancelled',
            params: { bookingId: b.id },
            source: `${b.id}:cancelled`,
            by: me,
            at,
            to: [b.attendeeId, b.bookedBy],
            newId: d.newId,
          });
          events.push(
            event(ctx, 'noema.comm.SlotCancelled.v1', b.id, input.tenantId, {
              bookingId: b.id,
              tenantId: input.tenantId,
              cause: 'withdrawn',
            }),
          );
        }
        await tx.outbox.append(events);
        return ok({ data: { officeHours: await hoursView(tx, h, me), withdrawn }, events: events.map(e => e.id) });
      });
    },
  );

  bus.handle('comm.get_office_hours', async (input: { tenantId: string; staffId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'comm.get_office_hours', input.tenantId);
      if (!g.ok) return g;
      const staffId = input.staffId ?? ctx.principal.id;
      const h = await tx.office.officeHours(input.tenantId, staffId);
      if (!h) return err(notFound('office_hours', staffId));
      return ok({ data: await hoursView(tx, h, ctx.principal.id) });
    }),
  );

  bus.handle('comm.find_slots', async (input: { tenantId: string; staffId: string; date?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const me = ctx.principal.id;
      const g = await gate(tx, ctx, 'comm.find_slots', input.tenantId);
      if (!g.ok) return g;
      const h = await tx.office.officeHours(input.tenantId, input.staffId);
      if (!h) return err(notFound('office_hours', input.staffId));
      const now = d.now();
      const settings = await settingsOf(tx, input.tenantId);
      const first = weekOf(input.date ?? localDate(now, h.timeZone), settings.weekStart);
      if (!first) return refuse(tx, ctx, input.tenantId, 'comm.find_slots', null, 'span');
      const cal = await calendarOf(tx, input.tenantId, h.unitId);
      const days = slotsOfDates(h, cal, first, 7);
      const all = days.flatMap(x => x.slots);
      const from = Math.min(...all.map(s => s.startsAt), Date.parse(first));
      const to = Math.max(...all.map(s => s.endsAt), Date.parse(first) + 8 * DAY);
      const [loads, mine, lessons] = await Promise.all([
        tx.office.load(input.tenantId, h.staffId, from, to),
        tx.office.bookings(input.tenantId, { from, to, staffId: h.staffId, personId: me }),
        busyOf(tx, input.tenantId, h.staffId, from, to),
      ]);
      const out = [];
      for (const day of days) {
        const slots = [];
        for (const s of day.slots) {
          const taken = takenIn(loads, s);
          const own = mine.find(b => b.startsAt === s.startsAt && b.endsAt === s.endsAt && (b.attendeeId === me || b.bookedBy === me));
          const state = own ? 'mine' : clashes(lessons, s) ? 'full' : slotState(s, h, taken, false, now);
          slots.push({
            startsAt: iso(s.startsAt),
            endsAt: iso(s.endsAt),
            capacity: s.capacity,
            taken,
            left: Math.max(0, s.capacity - taken),
            state,
            place: await placeView(tx, input.tenantId, s.place, me === h.staffId),
            ...(own ? { bookingId: own.id } : {}),
          });
        }
        out.push({ date: day.date, weekday: day.weekday, ...(day.closed ? { closed: day.closed } : {}), slots });
      }
      return ok({ data: { staffId: h.staffId, timeZone: h.timeZone, weekStart: first, days: out } });
    }),
  );

  // ── bookings ───────────────────────────────────────────────────────────────────────────────────────────────────────
  /** may `attendee` meet `staffId` by the rules of the school's conversations (an answer to the staff member's offer)? */
  const contact = async (tx: TenancyTx, tenantId: string, me: string, attendee: string, staffId: string) => {
    const today = new Date(d.now()).toISOString().slice(0, 10);
    const facts: PairFacts =
      attendee === me
        ? await tx.messaging.pairFacts(tenantId, staffId, today)
        : await tx.office.wardFacts(tenantId, attendee, staffId, today);
    const school = (await tx.messaging.rules(tenantId)) ?? defaultMessagingRules(tenantId);
    const rule = ruleInForce({ me: attendee, other: staffId, facts, school, answering: true });
    return { rule, minorId: minorOfPair(attendee, staffId, facts) };
  };
  const guardianOf = async (tx: TenancyTx, tenantId: string, me: string, ward: string): Promise<boolean> =>
    (await tx.access.relations(tenantId)).some(r => r.subjectId === me && r.relation === 'guardian_of' && r.objectId === ward);

  bus.handle(
    'comm.book_slot',
    async (input: { tenantId: string; staffId: string; startsAt: string; endsAt: string; forId?: string; note?: string }, ctx) => {
      const me = ctx.principal.id;
      const op = 'comm.book_slot';
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const attendee = input.forId ?? me;
        if (attendee !== me && !(await guardianOf(tx, input.tenantId, me, attendee)))
          return refuse(tx, ctx, input.tenantId, op, attendee, 'not_guardian');
        const h = await tx.office.officeHours(input.tenantId, input.staffId);
        if (!h || !h.windows.length) return refuse(tx, ctx, input.tenantId, op, input.staffId, 'no_office_hours');
        const [startsAt, endsAt] = [Date.parse(input.startsAt), Date.parse(input.endsAt)];
        if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return err(invalid('startsAt', 'not a time'));
        const found = await slotFor(tx, h, startsAt, endsAt, null);
        if (!found) return refuse(tx, ctx, input.tenantId, op, input.staffId, 'not_offered');
        const why = stateRule(found.state);
        if (why) return refuse(tx, ctx, input.tenantId, op, input.staffId, why);
        const { rule, minorId } = await contact(tx, input.tenantId, me, attendee, input.staffId);
        if (!rule.allowed)
          return refuse(tx, ctx, input.tenantId, op, input.staffId, 'contact', {
            commRule: rule.rule ?? 'no_relation',
            code: rule.code,
            ...(rule.by ? { by: rule.by } : {}),
          });
        const at = d.now();
        const b: OfficeBooking = {
          id: safeId('ob_', d.newId()),
          tenantId: input.tenantId,
          staffId: h.staffId,
          attendeeId: attendee,
          bookedBy: me,
          minorId,
          startsAt,
          endsAt,
          capacity: found.slot.capacity,
          place: found.slot.place,
          note: (input.note ?? '').trim().slice(0, L.maxNote),
          status: 'confirmed',
          bookedAt: at,
          cancelledBy: null,
          cancelledAt: null,
          cause: null,
          reason: '',
          rescheduledFrom: null,
          rescheduledTo: null,
        };
        const outcome = await tx.office.book(b);
        if (outcome !== 'booked') return refuse(tx, ctx, input.tenantId, op, input.staffId, outcome);
        await audited(tx, ctx, at, input.tenantId, op, b.id, attendee !== me ? ['for_ward'] : []);
        await tell(tx, {
          tenantId: input.tenantId,
          kind: 'office.booked',
          params: { bookingId: b.id },
          source: b.id,
          by: me,
          at,
          to: [b.staffId, attendee],
          newId: d.newId,
        });
        const e = event(ctx, 'noema.comm.SlotBooked.v1', b.id, input.tenantId, {
          bookingId: b.id,
          tenantId: input.tenantId,
          staffId: b.staffId,
          forWard: attendee !== me,
        });
        await tx.outbox.append([e]);
        return ok({ data: await bookingView(tx, b, me), events: [e.id] });
      });
    },
  );

  bus.handle('comm.cancel_slot', async (input: { tenantId: string; bookingId: string; reason?: string }, ctx) => {
    const me = ctx.principal.id;
    const op = 'comm.cancel_slot';
    return d.transact(me, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const b = await tx.office.booking(input.tenantId, input.bookingId);
      if (!b) return err(notFound('booking', input.bookingId));
      if (b.status !== 'confirmed') return refuse(tx, ctx, input.tenantId, op, b.id, 'not_confirmed');
      const at = d.now();
      if (me !== b.staffId && at >= b.startsAt) return refuse(tx, ctx, input.tenantId, op, b.id, 'started');
      const reason = (input.reason ?? '').trim().slice(0, L.maxReason);
      const done = await tx.office.cancel(input.tenantId, b.id, { at, cause: 'cancelled', reason, rescheduledTo: null });
      if (!done) {
        await denied(tx, ctx, input.tenantId, op, b.id, 'not_allowed');
        return err(forbidden(op, 'not_allowed'));
      }
      await audited(tx, ctx, at, input.tenantId, op, b.id);
      await tell(tx, {
        tenantId: input.tenantId,
        kind: 'office.cancelled',
        params: { bookingId: b.id },
        source: `${b.id}:cancelled`,
        by: me,
        at,
        to: [b.staffId, b.attendeeId, b.bookedBy],
        newId: d.newId,
      });
      const e = event(ctx, 'noema.comm.SlotCancelled.v1', b.id, input.tenantId, {
        bookingId: b.id,
        tenantId: input.tenantId,
        cause: 'cancelled',
      });
      await tx.outbox.append([e]);
      return ok({ data: await bookingView(tx, done, me), events: [e.id] });
    });
  });

  bus.handle('comm.reschedule_slot', async (input: { tenantId: string; bookingId: string; startsAt: string; endsAt: string }, ctx) => {
    const me = ctx.principal.id;
    const op = 'comm.reschedule_slot';
    try {
      return await d.transact(me, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        const b = await tx.office.booking(input.tenantId, input.bookingId);
        if (!b) return err(notFound('booking', input.bookingId));
        if (b.status !== 'confirmed') return refuse(tx, ctx, input.tenantId, op, b.id, 'not_confirmed');
        // the side that booked moves it (the staff member cancels, and the other side books again)
        if (b.attendeeId !== me && b.bookedBy !== me && !(await guardianOf(tx, input.tenantId, me, b.attendeeId))) {
          await denied(tx, ctx, input.tenantId, op, b.id, 'not_allowed');
          return err(forbidden(op, 'not_allowed'));
        }
        const at = d.now();
        if (at >= b.startsAt) return refuse(tx, ctx, input.tenantId, op, b.id, 'started');
        const h = await tx.office.officeHours(input.tenantId, b.staffId);
        if (!h) return refuse(tx, ctx, input.tenantId, op, b.staffId, 'no_office_hours');
        const [startsAt, endsAt] = [Date.parse(input.startsAt), Date.parse(input.endsAt)];
        if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return err(invalid('startsAt', 'not a time'));
        const found = await slotFor(tx, h, startsAt, endsAt, b);
        if (!found) return refuse(tx, ctx, input.tenantId, op, b.staffId, 'not_offered');
        const why = stateRule(found.state);
        if (why) return refuse(tx, ctx, input.tenantId, op, b.staffId, why);
        const next: OfficeBooking = {
          ...b,
          id: safeId('ob_', d.newId()),
          bookedBy: me,
          startsAt,
          endsAt,
          capacity: found.slot.capacity,
          place: found.slot.place,
          bookedAt: at,
          rescheduledFrom: b.id,
          rescheduledTo: null,
        };
        const old = await tx.office.cancel(input.tenantId, b.id, { at, cause: 'rescheduled', reason: '', rescheduledTo: next.id });
        if (!old) return err(forbidden(op, 'not_allowed'));
        const outcome = await tx.office.book(next);
        // the old one is given back only with the new one: a refusal undoes both (and is audited on its own)
        if (outcome !== 'booked') throw new Undo(err(officeRule(outcome)));
        await audited(tx, ctx, at, input.tenantId, op, next.id, [b.id]);
        await tell(tx, {
          tenantId: input.tenantId,
          kind: 'office.booked',
          params: { bookingId: next.id },
          source: next.id,
          by: me,
          at,
          to: [b.staffId, b.attendeeId, b.bookedBy],
          newId: d.newId,
        });
        const e = event(ctx, 'noema.comm.SlotRescheduled.v1', next.id, input.tenantId, {
          bookingId: next.id,
          replaced: b.id,
          tenantId: input.tenantId,
        });
        await tx.outbox.append([e]);
        return ok({ data: { booking: await bookingView(tx, next, me), replaced: await bookingView(tx, old, me) }, events: [e.id] });
      });
    } catch (e) {
      if (!(e instanceof Undo)) throw e;
      await d.transact(me, tx =>
        denied(tx, ctx, input.tenantId, op, input.bookingId, String(e.answer.ok ? '' : e.answer.error.params['rule'])),
      );
      return e.answer;
    }
  });

  bus.handle(
    'comm.list_bookings',
    async (input: { tenantId: string; from: string; to: string; staffId?: string; cancelled?: boolean }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, 'comm.list_bookings', input.tenantId);
        if (!g.ok) return g;
        const [from, to] = [Date.parse(input.from), Date.parse(input.to)];
        if (!(to > from) || to - from > L.maxRangeDays * DAY) return refuse(tx, ctx, input.tenantId, 'comm.list_bookings', null, 'span');
        if (input.staffId !== undefined && input.staffId !== ctx.principal.id && !g.value.some(r => MANAGERS.includes(r)))
          return err(forbidden('comm.list_bookings', 'not_manager'));
        const list = await tx.office.bookings(input.tenantId, {
          from,
          to,
          ...(input.staffId !== undefined ? { staffId: input.staffId } : {}),
          ...(input.cancelled !== undefined ? { cancelled: input.cancelled } : {}),
        });
        const bookings = [];
        for (const b of list) bookings.push(await bookingView(tx, b, ctx.principal.id));
        return ok({ data: { bookings } });
      }),
  );
}
